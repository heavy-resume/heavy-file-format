import type { CanvasBrushItem, CanvasDash, CanvasDrawing, CanvasFillItem, CanvasImageItem, CanvasItem, CanvasLayerFilter, CanvasPoint, CanvasShapeItem, CanvasTextItem } from './canvas-drawing-format';
import { canvasTextAlign, canvasTextAnchorFraction } from './canvas-drawing-format';
import { itemRotation, rotationCenter, type CanvasRotatableItem } from './canvas-rotation';
import { frameCenter, frameHandles, frameRotateHandles, itemBounds, type CanvasBounds, type CanvasSelectionFrame } from './canvas-selection';
import { CANVAS_TEXT_LINE_HEIGHT, lineEndStrokes, linePath, shapeBounds, shapeHandles, textBounds } from './canvas-shapes';
import { runsToLines, textItemRuns, wrapTextRunLine } from './canvas-text-runs';

// Painting shared by the live surface and static image export. Callers set
// the context transform so drawing happens in logical canvas units.

export type CanvasImageResolver = (attachmentId: string) => CanvasImageSource | null;

export type CanvasHandleMode = 'resize' | 'rotate';

export interface CanvasOverlay {
  // Selected items; each gets an outline.
  selected: CanvasItem[];
  // A single selected line shows its end and curve handles instead of a box.
  selectedLine: CanvasShapeItem | null;
  // The box the selection is adjusted by, when the selection is not a single line in resize mode.
  selectionFrame: CanvasSelectionFrame | null;
  // Whether the frame's handles resize the selection or turn it.
  handleMode: CanvasHandleMode;
  hovered: CanvasItem | null;
  marquee: CanvasBounds | null;
  guides: { x: number | null; y: number | null };
  snapPoint: CanvasPoint | null;
  accentColor: string;
  surfaceColor: string;
  // Logical units per CSS pixel, so handles keep a constant on-screen size.
  unitsPerPixel: number;
  canvasWidth: number;
  canvasHeight: number;
}

// Hidden layers are skipped. `hiddenItemId` hides one item while it is edited
// elsewhere (the text editor overlay). `clear` is false when the caller has
// already painted a background (the editor's artboard and grid).
export function paintCanvasDrawing(
  context: CanvasRenderingContext2D,
  drawing: CanvasDrawing,
  canvasWidth: number,
  canvasHeight: number,
  hiddenItemId: string | null = null,
  clear = true,
  resolveImage?: CanvasImageResolver,
): void {
  if (clear) context.clearRect(0, 0, canvasWidth, canvasHeight);
  for (const layer of drawing.layers) {
    if (!layer.visible) continue;
    const items = hiddenItemId ? layer.items.filter((item) => !('id' in item) || item.id !== hiddenItemId) : layer.items;
    paintCanvasLayerItems(context, items, layer.filter, canvasWidth, canvasHeight, resolveImage);
  }
}

// Paints items as part of a layer, through the layer's filter if it has one.
// Also used for an item still being drawn, so it looks as it will once added.
export function paintCanvasLayerItems(
  context: CanvasRenderingContext2D,
  items: readonly CanvasItem[],
  filter: CanvasLayerFilter | undefined,
  canvasWidth: number,
  canvasHeight: number,
  resolveImage?: CanvasImageResolver,
): void {
  const paintItems = (target: CanvasRenderingContext2D) => {
    for (const item of items) paintCanvasItem(target, item, canvasWidth, canvasHeight, resolveImage);
  };
  if (filter) paintFilteredLayer(context, filter, paintItems);
  else paintItems(context);
}

// Scratch canvases for filtered layers, reused across paints.
let filterLayerCanvas: HTMLCanvasElement | null = null;
let filterMaskCanvas: HTMLCanvasElement | null = null;

// Paints a layer on its own canvas, applies the filter there with blend modes
// (restoring the layer's own transparency after each), and composites it with
// the filter's alpha.
function paintFilteredLayer(context: CanvasRenderingContext2D, filter: CanvasLayerFilter, paintItems: (target: CanvasRenderingContext2D) => void): void {
  const { width, height } = context.canvas;
  filterLayerCanvas ??= document.createElement('canvas');
  filterMaskCanvas ??= document.createElement('canvas');
  for (const scratch of [filterLayerCanvas, filterMaskCanvas]) {
    if (scratch.width !== width || scratch.height !== height) {
      scratch.width = width;
      scratch.height = height;
    }
  }
  const layer = filterLayerCanvas.getContext('2d');
  const mask = filterMaskCanvas.getContext('2d');
  if (!layer || !mask) return;
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.globalCompositeOperation = 'source-over';
  layer.clearRect(0, 0, width, height);
  layer.setTransform(context.getTransform());
  paintItems(layer);
  layer.setTransform(1, 0, 0, 1, 0, 0);
  mask.setTransform(1, 0, 0, 1, 0, 0);
  mask.globalCompositeOperation = 'copy';
  mask.drawImage(filterLayerCanvas, 0, 0);
  const blendAndRestoreAlpha = (operation: GlobalCompositeOperation, color: string) => {
    layer.globalCompositeOperation = operation;
    layer.fillStyle = color;
    layer.fillRect(0, 0, width, height);
    layer.globalCompositeOperation = 'destination-in';
    layer.drawImage(filterMaskCanvas!, 0, 0);
  };
  if (filter.invert) blendAndRestoreAlpha('difference', '#ffffff');
  const multiply = filter.multiply;
  if (multiply && (multiply.r !== 255 || multiply.g !== 255 || multiply.b !== 255)) {
    blendAndRestoreAlpha('multiply', `rgb(${multiply.r}, ${multiply.g}, ${multiply.b})`);
  }
  layer.globalCompositeOperation = 'source-over';
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha *= multiply?.a ?? 1;
  context.drawImage(filterLayerCanvas, 0, 0);
  context.restore();
}

export function paintCanvasItem(
  context: CanvasRenderingContext2D,
  item: CanvasItem,
  canvasWidth: number,
  canvasHeight: number,
  resolveImage?: CanvasImageResolver,
): void {
  if (item.kind === 'fill') drawFill(context, item, canvasWidth, canvasHeight);
  else if (item.kind === 'brush') drawBrush(context, item);
  else if (item.kind === 'shape') drawShape(context, item);
  else if (item.kind === 'image') drawImage(context, item, resolveImage);
  else drawText(context, item);
}

function drawImage(context: CanvasRenderingContext2D, item: CanvasImageItem, resolveImage?: CanvasImageResolver): void {
  const source = resolveImage?.(item.attachmentId);
  if (!source) return;
  const { left, top, right, bottom } = shapeBounds(item);
  const width = right - left;
  const height = bottom - top;
  if (!(width > 0) || !(height > 0)) return;
  context.save();
  applyItemRotation(context, item);
  context.drawImage(source, left, top, width, height);
  context.restore();
}

function applyStrokeStyle(context: CanvasRenderingContext2D, color: string, width: number, dash: CanvasDash | undefined): void {
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = width;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.setLineDash(dash === 'dashed' ? [width * 3, width * 2.4] : dash === 'dotted' ? [0.01, width * 2] : []);
}

function strokePolyline(context: CanvasRenderingContext2D, points: CanvasPoint[]): void {
  const first = points[0];
  if (!first) return;
  context.beginPath();
  context.moveTo(first.x, first.y);
  for (const point of points.slice(1)) context.lineTo(point.x, point.y);
  context.stroke();
}

function drawBrush(context: CanvasRenderingContext2D, stroke: CanvasBrushItem): void {
  const first = stroke.points[0]!;
  context.save();
  applyStrokeStyle(context, stroke.color, stroke.width, stroke.dash);
  if (stroke.points.length === 1) {
    context.beginPath();
    context.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    strokePolyline(context, stroke.points);
  }
  context.restore();
}

// Turns the context around the item's center by its rotation; callers restore.
function applyItemRotation(context: CanvasRenderingContext2D, item: CanvasItem): void {
  const rotation = itemRotation(item);
  if (rotation === 0) return;
  const center = rotationCenter(item as CanvasRotatableItem);
  context.translate(center.x, center.y);
  context.rotate((rotation * Math.PI) / 180);
  context.translate(-center.x, -center.y);
}

function drawShape(context: CanvasRenderingContext2D, shape: CanvasShapeItem): void {
  context.save();
  applyItemRotation(context, shape);
  applyStrokeStyle(context, shape.color, shape.width, shape.dash);
  const { left, top, right, bottom } = shapeBounds(shape);
  context.beginPath();
  if (shape.shape === 'rect') {
    context.rect(left, top, right - left, bottom - top);
  } else if (shape.shape === 'ellipse') {
    context.ellipse((left + right) / 2, (top + bottom) / 2, (right - left) / 2, (bottom - top) / 2, 0, 0, Math.PI * 2);
  } else {
    context.moveTo(shape.from.x, shape.from.y);
    if (shape.control) context.quadraticCurveTo(shape.control.x, shape.control.y, shape.to.x, shape.to.y);
    else context.lineTo(shape.to.x, shape.to.y);
  }
  if (shape.shape !== 'line' && shape.fillColor) {
    context.fillStyle = shape.fillColor;
    context.fill();
  }
  context.stroke();
  context.restore();
  for (const end of lineEndStrokes(shape)) drawBrush(context, { kind: 'brush', ...end, color: shape.color });
}

interface CanvasTextLine {
  segments: Array<{ text: string; size: number; width: number }>;
  maxSize: number;
  width: number;
}

// Lines measured from their sized runs; each line is as tall as its largest size.
function layoutTextLines(context: CanvasRenderingContext2D, item: CanvasTextItem): CanvasTextLine[] {
  const measure = (text: string, size: number) => {
    context.font = `${size}px ${item.font}`;
    return context.measureText(text).width;
  };
  const logicalLines = runsToLines(textItemRuns(item));
  const visualLines = item.width
    ? logicalLines.flatMap((segments) => wrapTextRunLine(segments, item.width!, measure))
    : logicalLines;
  return visualLines.map((segments) => {
    const maxSize = segments.length > 0 ? Math.max(...segments.map((segment) => segment.size)) : item.size;
    const measured = segments.map((segment) => ({ ...segment, width: measure(segment.text, segment.size) }));
    return { segments: measured, maxSize, width: measured.reduce((total, segment) => total + segment.width, 0) };
  });
}

let measureContext: CanvasRenderingContext2D | null = null;

// The drawn width of the text block, its widest line.
export function measureCanvasTextWidth(item: CanvasTextItem): number {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) return 0;
  return Math.max(0, ...layoutTextLines(measureContext, item).map((line) => line.width));
}

// Each line lines up on `at` by the item's alignment (its left end, center,
// or right end), runs on a line share one baseline, and the block is centered
// vertically on `at`.
function drawText(context: CanvasRenderingContext2D, item: CanvasTextItem): void {
  const lines = layoutTextLines(context, item);
  const anchor = canvasTextAnchorFraction(canvasTextAlign(item));
  const totalHeight = lines.reduce((total, line) => total + line.maxSize * CANVAS_TEXT_LINE_HEIGHT, 0);
  context.save();
  applyItemRotation(context, item);
  context.fillStyle = item.color;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  let top = item.at.y - totalHeight / 2;
  for (const line of lines) {
    const lineHeight = line.maxSize * CANVAS_TEXT_LINE_HEIGHT;
    // Baseline sits so the line's largest glyphs are vertically centered in the line box.
    const baseline = top + (lineHeight - line.maxSize) / 2 + line.maxSize * 0.8;
    let x = item.at.x - line.width * anchor;
    for (const segment of line.segments) {
      context.font = `${segment.size}px ${item.font}`;
      context.fillText(segment.text, x, baseline);
      x += segment.width;
    }
    top += lineHeight;
  }
  context.restore();
}

// Reused across paints; fills with cutouts need a layer matching the target
// canvas's pixel size.
let fillLayerCanvas: HTMLCanvasElement | null = null;

// Cutouts only remove this fill's paint, so the fill is painted on its own
// layer, the cutout paths are cut from that layer, and the layer is composited.
function drawFill(context: CanvasRenderingContext2D, fill: CanvasFillItem, canvasWidth: number, canvasHeight: number): void {
  const cutouts = fill.cutouts ?? [];
  if (cutouts.length === 0) {
    context.save();
    context.fillStyle = fill.color;
    context.fillRect(0, 0, canvasWidth, canvasHeight);
    context.restore();
    return;
  }
  fillLayerCanvas ??= document.createElement('canvas');
  if (fillLayerCanvas.width !== context.canvas.width || fillLayerCanvas.height !== context.canvas.height) {
    fillLayerCanvas.width = context.canvas.width;
    fillLayerCanvas.height = context.canvas.height;
  }
  const layer = fillLayerCanvas.getContext('2d');
  if (!layer) return;
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, fillLayerCanvas.width, fillLayerCanvas.height);
  layer.setTransform(context.getTransform());
  layer.fillStyle = fill.color;
  layer.fillRect(0, 0, canvasWidth, canvasHeight);
  layer.globalCompositeOperation = 'destination-out';
  layer.strokeStyle = '#000000';
  layer.fillStyle = '#000000';
  layer.lineCap = 'round';
  layer.lineJoin = 'round';
  for (const cutout of cutouts) {
    const first = cutout.points[0]!;
    layer.beginPath();
    if (cutout.points.length === 1) {
      layer.arc(first.x, first.y, cutout.width / 2, 0, Math.PI * 2);
      layer.fill();
      continue;
    }
    layer.lineWidth = cutout.width;
    layer.moveTo(first.x, first.y);
    for (const point of cutout.points.slice(1)) layer.lineTo(point.x, point.y);
    layer.stroke();
  }
  layer.globalCompositeOperation = 'source-over';
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(fillLayerCanvas, 0, 0);
  context.restore();
}

export function paintCanvasOverlay(context: CanvasRenderingContext2D, overlay: CanvasOverlay): void {
  const unit = overlay.unitsPerPixel;
  context.save();
  context.strokeStyle = overlay.accentColor;
  context.lineWidth = 1.5 * unit;
  if (overlay.hovered && !overlay.selected.includes(overlay.hovered)) {
    context.globalAlpha = 0.45;
    outlineItem(context, overlay.hovered, unit);
    context.globalAlpha = 1;
  }
  context.setLineDash([5 * unit, 4 * unit]);
  for (const item of overlay.selected) outlineItem(context, item, unit);
  const frame = overlay.selectionFrame;
  if (frame && overlay.selected.length > 1) {
    const { box } = frame;
    context.strokeRect(box.left - 6 * unit, box.top - 6 * unit, box.right - box.left + 12 * unit, box.bottom - box.top + 12 * unit);
  }
  context.setLineDash([]);
  if (frame && overlay.handleMode === 'rotate') {
    for (const { point } of frameRotateHandles(frame)) paintRotateHandle(context, point, frameCenter(frame), overlay, unit);
  } else {
    const handles = overlay.selectedLine ? shapeHandles(overlay.selectedLine) : frame ? frameHandles(frame) : [];
    for (const { handle, point } of handles) {
      context.beginPath();
      context.arc(point.x, point.y, (handle === 'control' ? 5 : 4.5) * unit, 0, Math.PI * 2);
      context.fillStyle = handle === 'control' ? overlay.accentColor : overlay.surfaceColor;
      context.fill();
      context.stroke();
    }
  }
  if (overlay.marquee) {
    const { left, top, right, bottom } = overlay.marquee;
    context.fillStyle = overlay.accentColor;
    context.globalAlpha = 0.08;
    context.fillRect(left, top, right - left, bottom - top);
    context.globalAlpha = 1;
    context.setLineDash([4 * unit, 3 * unit]);
    context.strokeRect(left, top, right - left, bottom - top);
    context.setLineDash([]);
  }
  context.setLineDash([3 * unit, 3 * unit]);
  context.lineWidth = unit;
  if (overlay.guides.x !== null) strokePolyline(context, [{ x: overlay.guides.x, y: 0 }, { x: overlay.guides.x, y: overlay.canvasHeight }]);
  if (overlay.guides.y !== null) strokePolyline(context, [{ x: 0, y: overlay.guides.y }, { x: overlay.canvasWidth, y: overlay.guides.y }]);
  context.setLineDash([]);
  if (overlay.snapPoint) {
    context.beginPath();
    context.arc(overlay.snapPoint.x, overlay.snapPoint.y, 7 * unit, 0, Math.PI * 2);
    context.lineWidth = 2 * unit;
    context.stroke();
  }
  context.restore();
}

// A rotate handle: an accent disc with a curved arrow, at a frame corner.
// The arrow's arc faces away from the frame's center.
function paintRotateHandle(context: CanvasRenderingContext2D, point: CanvasPoint, center: CanvasPoint, overlay: CanvasOverlay, unit: number): void {
  const outward = Math.atan2(point.y - center.y, point.x - center.x);
  const radius = 3.2 * unit;
  const start = outward - Math.PI * 0.6;
  const end = outward + Math.PI * 0.6;
  context.save();
  context.beginPath();
  context.arc(point.x, point.y, 7 * unit, 0, Math.PI * 2);
  context.fillStyle = overlay.accentColor;
  context.fill();
  context.strokeStyle = overlay.surfaceColor;
  context.fillStyle = overlay.surfaceColor;
  context.lineWidth = 1.4 * unit;
  context.lineCap = 'round';
  context.beginPath();
  context.arc(point.x, point.y, radius, start, end);
  context.stroke();
  const tip = { x: point.x + Math.cos(end) * radius, y: point.y + Math.sin(end) * radius };
  const along = end + Math.PI / 2;
  const head = 2.2 * unit;
  context.beginPath();
  context.moveTo(tip.x + Math.cos(along) * head, tip.y + Math.sin(along) * head);
  context.lineTo(tip.x + Math.cos(along + 2.3) * head, tip.y + Math.sin(along + 2.3) * head);
  context.lineTo(tip.x + Math.cos(along - 2.3) * head, tip.y + Math.sin(along - 2.3) * head);
  context.closePath();
  context.fill();
  context.restore();
}

function outlineItem(context: CanvasRenderingContext2D, item: CanvasItem, unit: number): void {
  if (item.kind === 'shape' && item.shape === 'line') {
    strokePolyline(context, linePath(item));
    return;
  }
  const bounds = item.kind === 'text' ? textBounds(item) : item.kind === 'shape' || item.kind === 'image' ? shapeBounds(item) : itemBounds(item);
  if (!bounds) return;
  const pad = item.kind === 'shape' || item.kind === 'image' ? 0 : 4 * unit;
  context.save();
  applyItemRotation(context, item);
  context.strokeRect(bounds.left - pad, bounds.top - pad, bounds.right - bounds.left + 2 * pad, bounds.bottom - bounds.top + 2 * pad);
  context.restore();
}

// The editor's artboard: surface color with an optional grid, in logical units.
export function paintArtboardBackground(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  gridSize: number,
  colors: { surface: string; grid: string },
  unitsPerPixel: number,
): void {
  context.save();
  context.fillStyle = colors.surface;
  context.fillRect(0, 0, width, height);
  // Grid lines closer than 4 screen pixels would read as a solid tint.
  if (gridSize > 0 && gridSize / unitsPerPixel >= 4) {
    context.strokeStyle = colors.grid;
    context.globalAlpha = 0.45;
    context.lineWidth = unitsPerPixel;
    context.beginPath();
    for (let x = gridSize; x < width; x += gridSize) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (let y = gridSize; y < height; y += gridSize) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.stroke();
  }
  context.restore();
}

export async function renderCanvasDrawingPngBytes(
  drawing: CanvasDrawing,
  width: number,
  height: number,
  scale: number,
  resolveImage?: CanvasImageResolver,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas plugin could not create a 2D context for static export.');
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  paintCanvasDrawing(context, drawing, width, height, null, true, resolveImage);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Canvas plugin could not encode the drawing as PNG.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}
