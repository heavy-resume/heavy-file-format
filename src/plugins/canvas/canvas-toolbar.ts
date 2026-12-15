import type { JsonObject } from '../../hvy/types';
import { downloadIcon, settingsIcon } from '../../icons';
import { canvasTextAlign, type CanvasDash, type CanvasLineEnd, type CanvasTextAlign } from './canvas-drawing-format';
import {
  canvasArrowIcon,
  canvasBrushIcon,
  canvasEllipseIcon,
  canvasEraserIcon,
  canvasFillIcon,
  canvasNoFillIcon,
  canvasLineBodyIcon,
  canvasLineHeadIcon,
  canvasRectIcon,
  canvasHandIcon,
  canvasSelectIcon,
  canvasTextAlignIcon,
  canvasTextIcon,
  canvasImageIcon,
} from './canvas-icons';
import { makeCanvasFontSizeControl, type CanvasFontSizeControl } from './canvas-font-size-control';
import type { CanvasSelectableItem } from './canvas-selection';
import { CANVAS_TEXT_EDITOR_KEEP_OPEN_ATTRIBUTE } from './canvas-text-editor';

export type CanvasTool = 'select' | 'hand' | 'brush' | 'eraser' | 'fill' | 'rect' | 'ellipse' | 'arrow' | 'text';

// null is a plain line end.
export interface CanvasLineStyle {
  startHead: CanvasLineEnd | null;
  endHead: CanvasLineEnd | null;
  dash: CanvasDash;
}

export interface CanvasSelectionStylePatch {
  color?: string;
  // null removes the interior fill from rectangles and ellipses.
  fillColor?: string | null;
  width?: number;
  size?: number;
  align?: CanvasTextAlign;
  dash?: CanvasDash;
  // null removes the end marker.
  startHead?: CanvasLineEnd | null;
  endHead?: CanvasLineEnd | null;
}

export interface CanvasToolbarModel {
  viewerDrawing: boolean;
  viewerDrawingDisabled: boolean;
  allowDownload: boolean;
  color: string;
  // Active fill color for new rectangles and ellipses; null means unfilled.
  fillColor: string | null;
  // Last chosen fill color, shown in the picker and restored when toggling fill on.
  lastFillColor: string;
  strokeWidth: number;
  tool: CanvasTool;
  lineStyle: CanvasLineStyle;
  textSize: number;
  // The alignment new text uses.
  textAlign: CanvasTextAlign;
  // Current selection; when non-empty, style controls edit it.
  selection: CanvasSelectableItem[];
}

export interface CanvasToolbarActions {
  setTool(tool: CanvasTool): void;
  setConfig(patch: JsonObject): void;
  // Opens the canvas settings dialog (artboard size, grid).
  openSettings(invoker: HTMLElement): void;
  // Opens the export dialog (PNG download / save as image attachment).
  openExport(invoker: HTMLElement): void;
  // Opens the image file picker to insert an image onto the active layer.
  addImage(invoker: HTMLElement): void;
  setFillColor(color: string | null): void;
  setLineStyle(style: CanvasLineStyle): void;
  // Applies to the text being edited, else the selection, else new text.
  setFontSize(size: number): void;
  // Applies to the text being edited, else the selected text, and becomes the alignment for new text.
  setTextAlign(align: CanvasTextAlign): void;
  // Applies to every selected item it fits, as one undo step.
  styleSelected(patch: CanvasSelectionStylePatch): void;
}

const BRUSH_SIZES = [2, 4, 8, 16, 32];
// Tools whose strokes use the Size control.
const SIZED_TOOLS: CanvasTool[] = ['brush', 'eraser', 'rect', 'ellipse', 'arrow'];
const DASH_ORDER: CanvasDash[] = ['solid', 'dashed', 'dotted'];
const LINE_END_ORDER: Array<CanvasLineEnd | null> = [null, 'arrow', 'round'];
const TEXT_ALIGN_ORDER: CanvasTextAlign[] = ['left', 'center', 'right'];
const LINE_END_LABELS: Record<CanvasLineEnd | 'none', string> = { none: 'none', arrow: 'arrow', round: 'round' };

// Controls the host updates in place, without rebuilding the toolbar.
export interface CanvasToolbarHandles {
  fontSize: CanvasFontSizeControl | null;
  textAlign: CanvasTextAlignControl | null;
}

export function renderCanvasToolbar(toolbar: HTMLElement, model: CanvasToolbarModel, actions: CanvasToolbarActions): CanvasToolbarHandles {
  toolbar.replaceChildren();
  const handles: CanvasToolbarHandles = { fontSize: null, textAlign: null };
  const selection = model.selection;
  const hasSelection = selection.length > 0;
  // With a selection, controls show its first item's values and edit every
  // item they apply to.
  const firstText = selection.find((item) => item.kind === 'text');
  const firstStroked = selection.find((item) => item.kind === 'brush' || item.kind === 'shape');
  const firstColored = selection.find((item) => item.kind !== 'image');
  const firstLine = selection.find((item) => item.kind === 'shape' && item.shape === 'line');
  const firstFillable = selection.find((item) => item.kind === 'shape' && item.shape !== 'line');
  const textContext = hasSelection ? Boolean(firstText) && !firstStroked : model.tool === 'text';
  const lineContext = hasSelection ? Boolean(firstLine) : model.tool === 'arrow';
  const outlineContext = hasSelection ? Boolean(firstStroked) && !firstLine : model.tool === 'rect' || model.tool === 'ellipse';
  const fillContext = hasSelection ? Boolean(firstFillable) : model.tool === 'rect' || model.tool === 'ellipse';
  const selected = hasSelection;

  const color = firstColored?.color ?? model.color;
  const activeFill = firstFillable?.kind === 'shape' ? firstFillable.fillColor ?? null : model.fillColor;
  const swatchFill = activeFill ?? model.lastFillColor;
  const lineStyle: CanvasLineStyle = firstStroked
    ? {
      startHead: firstLine?.kind === 'shape' ? firstLine.startHead ?? null : null,
      endHead: firstLine?.kind === 'shape' ? firstLine.endHead ?? null : null,
      dash: firstStroked.dash ?? 'solid',
    }
    : model.lineStyle;

  // One wrapping row: tools, color, the controls the current tool or selection
  // uses, then Viewer drawing and settings at the far end. The host defers
  // rebuilding it during a drag, so a re-wrap can't shift the canvas mid-gesture.
  const row = document.createElement('div');
  row.className = 'hvy-canvas-toolbar-row';
  toolbar.append(row);

  const sizeContext = hasSelection ? Boolean(firstStroked) : SIZED_TOOLS.includes(model.tool);
  const addImage = makeActionButton('Add image', canvasImageIcon(), () => actions.addImage(addImage));
  const toolPicker = makeToolPicker(model.tool, actions.setTool);
  toolPicker.querySelector('.hvy-canvas-tool-picker')?.appendChild(addImage);
  row.append(
    toolPicker,
    makeColorControl(color, (next) => (selected ? actions.styleSelected({ color: next }) : actions.setConfig({ strokeColor: next }))),
  );
  if (fillContext) {
    row.append(makeFillColorControl(activeFill, swatchFill, (next) => (
      selected ? actions.styleSelected({ fillColor: next }) : actions.setFillColor(next)
    )));
  }
  if (textContext) {
    const size = firstText?.kind === 'text' ? firstText.size : model.textSize;
    handles.fontSize = makeCanvasFontSizeControl(size, actions.setFontSize);
    handles.textAlign = makeTextAlignControl(firstText?.kind === 'text' ? canvasTextAlign(firstText) : model.textAlign, actions.setTextAlign);
    row.append(handles.fontSize.element, handles.textAlign.element);
  } else if (sizeContext) {
    const width = firstStroked ? firstStroked.width : model.strokeWidth;
    row.append(makeChoicePicker('Size', BRUSH_SIZES, width, (next) => `Brush size ${next}`, (next) => (
      selected ? actions.styleSelected({ width: next }) : actions.setConfig({ strokeWidth: next })
    ), brushSizeSwatch));
  }
  if (lineContext || outlineContext) {
    row.append(makeLineStylePicker(lineStyle, lineContext, (next) => (
      selected ? actions.styleSelected(next) : actions.setLineStyle({ ...lineStyle, ...next })
    )));
  }
  const settings = makeActionButton('Canvas settings', settingsIcon(), () => actions.openSettings(settings));
  settings.classList.add('hvy-canvas-settings-button');
  const trailing: HTMLElement[] = [
    makeToggleControl(
      'Viewer drawing',
      !model.viewerDrawingDisabled && model.viewerDrawing,
      (viewerDrawing) => actions.setConfig({ viewerDrawing }),
      model.viewerDrawingDisabled ? 'PDF documents never allow drawing outside the editor.' : ''
    ),
  ];
  if (model.allowDownload) {
    const download = makeActionButton('Download image', downloadIcon(), () => actions.openExport(download));
    trailing.push(download);
  }
  trailing.push(settings);
  row.append(...trailing);
  return handles;
}

function makeToolPicker(selected: CanvasTool, commit: (tool: CanvasTool) => void): HTMLDivElement {
  const tools: Array<[CanvasTool, string, string]> = [
    ['select', 'Select', canvasSelectIcon()],
    ['hand', 'Hand (pan)', canvasHandIcon()],
    ['brush', 'Brush', canvasBrushIcon()],
    ['eraser', 'Eraser', canvasEraserIcon()],
    ['fill', 'Fill canvas', canvasFillIcon()],
    ['rect', 'Rectangle', canvasRectIcon()],
    ['ellipse', 'Ellipse', canvasEllipseIcon()],
    ['arrow', 'Arrow', canvasArrowIcon()],
    ['text', 'Text', canvasTextIcon()],
  ];
  const choices = document.createElement('div');
  choices.className = 'hvy-canvas-tool-picker';
  for (const [tool, label, svg] of tools) {
    const button = makeActionButton(label, svg, () => commit(tool));
    button.classList.toggle('is-active', tool === selected);
    button.setAttribute('aria-pressed', String(tool === selected));
    choices.appendChild(button);
  }
  return wrapControl('Tool', choices);
}

function brushSizeSwatch(size: number): HTMLElement {
  const dot = document.createElement('span');
  dot.className = 'hvy-canvas-size-dot';
  dot.style.width = `${Math.max(3, Math.sqrt(size) * 2.2)}px`;
  dot.style.height = dot.style.width;
  return dot;
}


function makeChoicePicker(
  caption: string,
  values: number[],
  current: number,
  label: (value: number) => string,
  commit: (value: number) => void,
  swatch: (value: number) => HTMLElement,
): HTMLDivElement {
  const choices = document.createElement('div');
  choices.className = 'hvy-canvas-size-picker';
  for (const value of values) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost hvy-canvas-size-choice';
    button.title = label(value);
    button.setAttribute('aria-label', label(value));
    button.setAttribute('aria-pressed', String(value === current));
    button.classList.toggle('is-active', value === current);
    button.appendChild(swatch(value));
    button.addEventListener('click', () => commit(value));
    choices.appendChild(button);
  }
  return wrapControl(caption, choices);
}

// Three independently clickable segments, each cycling its own setting: start
// end (none, arrow, round), line body (dash style), end end. Outline shapes
// only show the body.
function makeLineStylePicker(
  style: CanvasLineStyle,
  withHeads: boolean,
  commit: (patch: Partial<CanvasLineStyle>) => void,
): HTMLDivElement {
  const segments = document.createElement('div');
  segments.className = 'hvy-canvas-segmented';
  const segment = (label: string, svg: string, pressed: boolean, run: () => void, part: string) => makeSegment(label, svg, pressed, run, part);
  const nextDash = DASH_ORDER[(DASH_ORDER.indexOf(style.dash) + 1) % DASH_ORDER.length]!;
  const nextEnd = (end: CanvasLineEnd | null) => LINE_END_ORDER[(LINE_END_ORDER.indexOf(end) + 1) % LINE_END_ORDER.length]!;
  const endSegment = (side: 'start' | 'end', end: CanvasLineEnd | null, run: () => void) => segment(
    `${side === 'start' ? 'Start' : 'End'} of line: ${LINE_END_LABELS[end ?? 'none']}`,
    canvasLineHeadIcon(side, end),
    end !== null,
    run,
    side,
  );
  if (withHeads) segments.append(endSegment('start', style.startHead, () => commit({ startHead: nextEnd(style.startHead) })));
  segments.append(segment(`Line style: ${style.dash}`, canvasLineBodyIcon(style.dash), style.dash !== 'solid', () => commit({ dash: nextDash }), 'body'));
  if (withHeads) segments.append(endSegment('end', style.endHead, () => commit({ endHead: nextEnd(style.endHead) })));
  return wrapControl('Line', segments);
}

function makeSegment(label: string, svg: string, pressed: boolean, run: () => void, part: string): HTMLButtonElement {
  const button = makeActionButton(label, svg, run);
  button.classList.add('hvy-canvas-segment', `is-${part}`);
  setSegmentPressed(button, pressed);
  return button;
}

function setSegmentPressed(button: HTMLElement, pressed: boolean): void {
  button.classList.toggle('is-active', pressed);
  button.setAttribute('aria-pressed', String(pressed));
}

export interface CanvasTextAlignControl {
  element: HTMLElement;
  // Shows a new value without rebuilding, so the text editor keeps focus.
  setValue(align: CanvasTextAlign): void;
}

// Left, center, and right as one pill. Usable while editing text: pressing a
// segment keeps the editor's focus and caret.
function makeTextAlignControl(current: CanvasTextAlign, commit: (align: CanvasTextAlign) => void): CanvasTextAlignControl {
  const segments = document.createElement('div');
  segments.className = 'hvy-canvas-segmented';
  const buttons = TEXT_ALIGN_ORDER.map((align) => {
    const button = makeSegment(`Align text ${align}`, canvasTextAlignIcon(align), align === current, () => commit(align), align);
    button.addEventListener('mousedown', (event) => event.preventDefault());
    return button;
  });
  segments.append(...buttons);
  const element = wrapControl('Align', segments);
  element.setAttribute(CANVAS_TEXT_EDITOR_KEEP_OPEN_ATTRIBUTE, '');
  return {
    element,
    setValue: (align) => buttons.forEach((button, index) => setSegmentPressed(button, TEXT_ALIGN_ORDER[index] === align)),
  };
}

function wrapControl(caption: string, content: HTMLElement): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'hvy-canvas-control';
  const label = document.createElement('span');
  label.textContent = caption;
  wrapper.append(label, content);
  return wrapper;
}


function makeColorControl(value: string, commit: (value: string) => void): HTMLLabelElement {
  const wrapper = document.createElement('label');
  wrapper.className = 'hvy-canvas-control hvy-canvas-color';
  const caption = document.createElement('span');
  caption.textContent = 'Color';
  const input = document.createElement('input');
  input.type = 'color';
  input.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#1f2937';
  input.addEventListener('change', () => commit(input.value));
  wrapper.append(caption, input);
  return wrapper;
}

// Joined pill: a "No fill" toggle beside the fill color input. Picking a color
// turns fill on; pressing "No fill" toggles between transparent and the last color.
function makeFillColorControl(value: string | null, swatchColor: string, commit: (value: string | null) => void): HTMLDivElement {
  const pill = document.createElement('div');
  pill.className = 'hvy-canvas-fill-picker';
  let current = value;
  let last = /^#[0-9a-f]{6}$/i.test(swatchColor) ? swatchColor : '#2563eb';
  const noneButton = makeActionButton('No fill', canvasNoFillIcon(), () => {
    current = current === null ? last : null;
    sync();
    commit(current);
  });
  noneButton.classList.add('hvy-canvas-fill-none');
  const input = document.createElement('input');
  input.type = 'color';
  input.className = 'hvy-canvas-fill-input';
  input.setAttribute('aria-label', 'Fill color');
  input.value = last;
  const sync = () => {
    const unfilled = current === null;
    noneButton.classList.toggle('is-active', unfilled);
    noneButton.setAttribute('aria-pressed', String(unfilled));
    input.classList.toggle('is-unfilled', unfilled);
    input.title = unfilled ? 'Pick fill color' : 'Fill color';
  };
  sync();
  input.addEventListener('change', () => {
    current = input.value;
    last = input.value;
    sync();
    commit(current);
  });
  pill.append(noneButton, input);
  return wrapControl('Fill', pill);
}

function makeToggleControl(label: string, checked: boolean, commit: (value: boolean) => void, lockedReason = ''): HTMLLabelElement {
  const wrapper = document.createElement('label');
  // checkbox-label opts out of the modal grid layout for labels (the expanded view is a modal).
  wrapper.className = 'checkbox-label hvy-canvas-toggle';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  if (lockedReason) {
    input.disabled = true;
    wrapper.classList.add('is-locked');
    wrapper.title = lockedReason;
  }
  const track = document.createElement('span');
  track.className = 'hvy-canvas-toggle-track';
  const caption = document.createElement('span');
  caption.textContent = label;
  input.addEventListener('change', () => commit(input.checked));
  wrapper.append(input, track, caption);
  return wrapper;
}

export function makeActionButton(label: string, icon: string, run: () => void, danger = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `ghost hvy-canvas-action${danger ? ' danger' : ''}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  button.addEventListener('click', run);
  return button;
}
