import type { CanvasBrushItem, CanvasDrawing, CanvasImageItem, CanvasItem, CanvasPoint, CanvasShapeItem, CanvasTextItem } from './canvas-drawing-format';
import { canvasTextAlign, canvasTextAnchorFraction, normalizeCanvasItem } from './canvas-drawing-format';
import { fromItemFrame, isRotatableItem, itemRotation, rotatePoint, rotationCenter, withItemRotation } from './canvas-rotation';
import { distanceToSegment, hitBoxBody, hitShapeBody, hitTextBody, linePath, shapeBounds, textBounds, type CanvasHandle } from './canvas-shapes';

// Pure geometry for selecting existing items: hit testing, bounds, box
// handles, and scaling a selection by dragging its box. Coordinates are
// logical canvas units.

export interface CanvasBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Items that can be selected carry an id: brush strokes, shapes, images, and text.
export type CanvasSelectableItem = (CanvasBrushItem & { id: string }) | CanvasShapeItem | CanvasTextItem | CanvasImageItem;

export function isSelectableItem(item: CanvasItem): item is CanvasSelectableItem {
  return item.kind !== 'fill' && typeof item.id === 'string' && item.id.length > 0;
}

// The axis-aligned box around the item as drawn, rotation included.
export function itemBounds(item: CanvasItem): CanvasBounds | null {
  if (item.kind === 'fill') return null;
  if (isRotatableItem(item)) {
    const box = item.kind === 'text' ? textBounds(item) : shapeBounds(item);
    return itemRotation(item) === 0 ? box : pointBounds(fromItemFrame(item, boxCorners(box)));
  }
  return pointBounds(item.kind === 'brush' ? item.points : linePath(item));
}

function boxCorners({ left, top, right, bottom }: CanvasBounds): CanvasPoint[] {
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

function pointBounds(points: CanvasPoint[]): CanvasBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    if (point.x < left) left = point.x;
    if (point.x > right) right = point.x;
    if (point.y < top) top = point.y;
    if (point.y > bottom) bottom = point.y;
  }
  return { left, top, right, bottom };
}

export function unionBounds(items: CanvasItem[]): CanvasBounds | null {
  let union: CanvasBounds | null = null;
  for (const item of items) {
    const bounds = itemBounds(item);
    if (!bounds) continue;
    union = union
      ? { left: Math.min(union.left, bounds.left), top: Math.min(union.top, bounds.top), right: Math.max(union.right, bounds.right), bottom: Math.max(union.bottom, bounds.bottom) }
      : bounds;
  }
  return union;
}

export function hitItem(item: CanvasItem, point: CanvasPoint, tolerance: number): boolean {
  if (item.kind === 'fill') return false;
  if (item.kind === 'text') return hitTextBody(item, point, tolerance);
  if (item.kind === 'image') return hitBoxBody(item, point, tolerance);
  if (item.kind === 'shape') return hitShapeBody(item, point, tolerance);
  const reach = tolerance + item.width / 2;
  if (item.points.length === 1) return Math.hypot(point.x - item.points[0]!.x, point.y - item.points[0]!.y) <= reach;
  for (let index = 1; index < item.points.length; index += 1) {
    if (distanceToSegment(point, item.points[index - 1]!, item.points[index]!) <= reach) return true;
  }
  return false;
}

// The topmost selectable item under the point, searching the given layers from
// the top of the stack down, and each layer's items newest first.
export function findTopmostItem(
  drawing: CanvasDrawing,
  layerIds: ReadonlySet<string>,
  point: CanvasPoint,
  tolerance: number,
): { layerId: string; item: CanvasSelectableItem } | null {
  for (let layerIndex = drawing.layers.length - 1; layerIndex >= 0; layerIndex -= 1) {
    const layer = drawing.layers[layerIndex]!;
    if (!layerIds.has(layer.id) || !layer.visible || layer.locked) continue;
    for (let index = layer.items.length - 1; index >= 0; index -= 1) {
      const item = layer.items[index]!;
      if (isSelectableItem(item) && hitItem(item, point, tolerance)) return { layerId: layer.id, item };
    }
  }
  return null;
}

// Selectable items entirely inside the box, from the given layers.
export function findItemsInBox(drawing: CanvasDrawing, layerIds: ReadonlySet<string>, box: CanvasBounds): string[] {
  const ids: string[] = [];
  for (const layer of drawing.layers) {
    if (!layerIds.has(layer.id) || !layer.visible || layer.locked) continue;
    for (const item of layer.items) {
      if (!isSelectableItem(item)) continue;
      const bounds = itemBounds(item);
      if (bounds && bounds.left >= box.left && bounds.right <= box.right && bounds.top >= box.top && bounds.bottom <= box.bottom) ids.push(item.id);
    }
  }
  return ids;
}

export function boundsFromPoints(a: CanvasPoint, b: CanvasPoint): CanvasBounds {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

export function boxHandles(bounds: CanvasBounds): Array<{ handle: CanvasHandle; point: CanvasPoint }> {
  const { left, top, right, bottom } = bounds;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  return [
    { handle: 'nw', point: { x: left, y: top } },
    { handle: 'n', point: { x: cx, y: top } },
    { handle: 'ne', point: { x: right, y: top } },
    { handle: 'e', point: { x: right, y: cy } },
    { handle: 'se', point: { x: right, y: bottom } },
    { handle: 's', point: { x: cx, y: bottom } },
    { handle: 'sw', point: { x: left, y: bottom } },
    { handle: 'w', point: { x: left, y: cy } },
  ];
}

// Dragging a box handle to `point` gives the new box. The opposite side stays
// put; Shift (`uniform`) keeps proportions for corner handles. The box never
// shrinks below `minimum` or flips.
export function resizeBounds(bounds: CanvasBounds, handle: CanvasHandle, point: CanvasPoint, uniform: boolean, minimum: number): CanvasBounds {
  let { left, top, right, bottom } = bounds;
  if (handle.includes('w')) left = Math.min(point.x, right - minimum);
  if (handle.includes('e')) right = Math.max(point.x, left + minimum);
  if (handle.includes('n')) top = Math.min(point.y, bottom - minimum);
  if (handle.includes('s')) bottom = Math.max(point.y, top + minimum);
  if (uniform && handle.length === 2) {
    const width = bounds.right - bounds.left || 1;
    const height = bounds.bottom - bounds.top || 1;
    const scale = Math.max((right - left) / width, (bottom - top) / height);
    if (handle.includes('w')) left = right - width * scale;
    else right = left + width * scale;
    if (handle.includes('n')) top = bottom - height * scale;
    else bottom = top + height * scale;
  }
  return { left, top, right, bottom };
}

// Maps an item from one box to another. Stroke widths stay the same; text
// scales its font size by the average of the two scale factors. A rotated
// rectangle or ellipse keeps its rotation: its center maps, and its own width
// and height scale by how much the box stretches along each of its axes.
export function transformItem<T extends CanvasItem>(item: T, from: CanvasBounds, to: CanvasBounds): T {
  const scaleX = (to.right - to.left) / Math.max(1e-9, from.right - from.left);
  const scaleY = (to.bottom - to.top) / Math.max(1e-9, from.bottom - from.top);
  const map = (point: CanvasPoint): CanvasPoint => ({ x: to.left + (point.x - from.left) * scaleX, y: to.top + (point.y - from.top) * scaleY });
  if (item.kind === 'brush') return { ...item, points: item.points.map(map) };
  if (item.kind === 'text') {
    const factor = (scaleX + scaleY) / 2;
    const scale = (size: number) => Math.min(512, Math.max(1, size * factor));
    const width = item.width ? Math.min(4096, Math.max(16, item.width * scaleX)) : undefined;
    return {
      ...item,
      at: map(item.at),
      size: scale(item.size),
      ...(item.sizes ? { sizes: item.sizes.map((range) => ({ ...range, size: scale(range.size) })) } : {}),
      ...(width ? { width } : {}),
    };
  }
  if ((item.kind === 'shape' || item.kind === 'image') && isRotatableItem(item) && itemRotation(item) !== 0) {
    const radians = (itemRotation(item) * Math.PI) / 180;
    const stretch = (x: number, y: number) => Math.hypot(x * scaleX, y * scaleY);
    const box = shapeBounds(item);
    const halfWidth = ((box.right - box.left) / 2) * stretch(Math.cos(radians), Math.sin(radians));
    const halfHeight = ((box.bottom - box.top) / 2) * stretch(-Math.sin(radians), Math.cos(radians));
    const center = map(rotationCenter(item));
    return { ...item, from: { x: center.x - halfWidth, y: center.y - halfHeight }, to: { x: center.x + halfWidth, y: center.y + halfHeight } };
  }
  if (item.kind === 'image') return { ...item, from: map(item.from), to: map(item.to) };
  if (item.kind === 'shape') return { ...item, from: map(item.from), to: map(item.to), ...(item.control ? { control: map(item.control) } : {}) };
  return item;
}

// The box a selection is adjusted by: a single text, rectangle, or ellipse
// uses its own box and rotation, so its handles follow it; anything else uses
// the upright box around every item.
export interface CanvasSelectionFrame {
  // Unrotated box, turned by `rotation` degrees around `origin`: the item's
  // own rotation center (text turns around its anchor), or the box center.
  box: CanvasBounds;
  rotation: number;
  origin: CanvasPoint;
}

export function selectionFrame(items: CanvasItem[]): CanvasSelectionFrame | null {
  const single = items.length === 1 ? items[0]! : null;
  if (single && isRotatableItem(single)) {
    return { box: single.kind === 'text' ? textBounds(single) : shapeBounds(single), rotation: itemRotation(single), origin: rotationCenter(single) };
  }
  const box = unionBounds(items);
  return box ? { box, rotation: 0, origin: boxCenter(box) } : null;
}

function boxCenter(box: CanvasBounds): CanvasPoint {
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
}

// The middle of the frame as drawn, which the selection turns around.
export function frameCenter(frame: CanvasSelectionFrame): CanvasPoint {
  return rotatePoint(boxCenter(frame.box), frame.origin, frame.rotation);
}

// A world point in the frame's unrotated coordinates.
export function toFrame(frame: CanvasSelectionFrame, point: CanvasPoint): CanvasPoint {
  return rotatePoint(point, frame.origin, -frame.rotation);
}

export function frameHandles(frame: CanvasSelectionFrame): Array<{ handle: CanvasHandle; point: CanvasPoint }> {
  return boxHandles(frame.box).map((entry) => ({ ...entry, point: rotatePoint(entry.point, frame.origin, frame.rotation) }));
}

// Corner handles turn the selection while it is in rotate mode.
export function frameRotateHandles(frame: CanvasSelectionFrame): Array<{ handle: CanvasHandle; point: CanvasPoint }> {
  return frameHandles(frame).filter((entry) => entry.handle.length === 2);
}

// Resizes items from the frame's box to `to`, both in frame coordinates. The
// frame's own rotation is kept, so a rotated item stretches along its axes.
export function transformInFrame<T extends CanvasSelectableItem>(item: T, frame: CanvasSelectionFrame, to: CanvasBounds): T {
  if (frame.rotation === 0 || !isRotatableItem(item)) return transformItem(item, frame.box, to);
  const scaled = transformItem(withItemRotation(item, 0), frame.box, to);
  const localCenter = rotationCenter(scaled);
  const center = rotatePoint(localCenter, frame.origin, frame.rotation);
  return withItemRotation(translateItem(scaled, center.x - localCenter.x, center.y - localCenter.y), frame.rotation) as T;
}

// Resizes a single text item's wrapping box width (left/right edge handles)
// without changing its font size, keeping its anchor aligned to the new box.
export function resizeTextWidthInFrame(item: CanvasTextItem, frame: CanvasSelectionFrame, to: CanvasBounds): CanvasTextItem {
  const width = Math.min(4096, Math.max(16, to.right - to.left));
  const anchor = canvasTextAnchorFraction(canvasTextAlign(item));
  const localAt = { x: to.left + width * anchor, y: (to.top + to.bottom) / 2 };
  const at = frame.rotation === 0 ? localAt : rotatePoint(localAt, frame.origin, frame.rotation);
  return { ...item, at, width };
}

export function translateItem<T extends CanvasItem>(item: T, dx: number, dy: number): T {
  const shift = (point: CanvasPoint): CanvasPoint => ({ x: point.x + dx, y: point.y + dy });
  if (item.kind === 'brush') return { ...item, points: item.points.map(shift) };
  if (item.kind === 'text') return { ...item, at: shift(item.at) };
  if (item.kind === 'image') return { ...item, from: shift(item.from), to: shift(item.to) };
  if (item.kind === 'shape') return { ...item, from: shift(item.from), to: shift(item.to), ...(item.control ? { control: shift(item.control) } : {}) };
  return item;
}

export const CANVAS_PASTE_OFFSET = 16;

// Deep-clones copied items with fresh ids and shifts them by `offset` so pasted
// copies sit visibly beside the originals and stay independent.
export function cloneItemsForPaste(
  items: readonly CanvasSelectableItem[],
  offset: number,
  nextId: (prefix: string) => string,
): CanvasSelectableItem[] {
  return items.flatMap((item) => {
    const cloned = normalizeCanvasItem(item);
    if (!cloned || !isSelectableItem(cloned)) return [];
    return [translateItem({ ...cloned, id: nextId(cloned.kind) }, offset, offset)];
  });
}
