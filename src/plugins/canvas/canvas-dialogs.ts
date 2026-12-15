import type { JsonObject } from '../../hvy/types';
import {
  findCanvasLayer,
  normalizeLayerFilter,
  type CanvasDrawing,
  type CanvasLayer,
  type CanvasLayerFilter,
} from './canvas-drawing-format';
import {
  canvasModalColorField,
  canvasModalNumberField,
  canvasModalPercentField,
  canvasModalToggleField,
  openCanvasModal,
  type CanvasModalHandle,
} from './canvas-modal';

export function openCanvasSettingsDialog(options: {
  width: number;
  height: number;
  gridSize: number;
  allowDownload: boolean;
  invoker: HTMLElement;
  setConfig(patch: JsonObject): void;
}): void {
  openCanvasModal({
    title: 'Canvas settings',
    invoker: options.invoker,
    body: [
      canvasModalNumberField('Width', options.width, 100, 4096, (next) => options.setConfig({ width: next }), 'Artboard width in pixels at 100% zoom.'),
      canvasModalNumberField('Height', options.height, 100, 4096, (next) => options.setConfig({ height: next }), 'Artboard height in pixels at 100% zoom.'),
      canvasModalNumberField('Grid size', options.gridSize, 0, 400, (next) => options.setConfig({ gridSize: next }), 'Grid spacing in pixels; 0 hides the grid. Editor only.'),
      canvasModalToggleField('Allow download', options.allowDownload, (allowDownload) => options.setConfig({ allowDownload })),
    ],
  });
}

// Per-layer filter dialog: invert, a color multiply, and opacity. Every change
// is one undo step.
export function openCanvasLayerSettingsDialog(options: {
  layerId: string;
  invoker: HTMLElement;
  getDrawing(): CanvasDrawing;
  editLayers(label: string, update: (layers: CanvasLayer[]) => CanvasLayer[]): void;
  setFilterPreview(preview: CanvasDrawing | null): void;
}): void {
  const drawing = options.getDrawing();
  const layer = findCanvasLayer(drawing, options.layerId);
  if (!layer) return;

  const withFilter = (update: (filter: CanvasLayerFilter) => CanvasLayerFilter) => (layers: CanvasLayer[]) => layers.map((candidate) => {
    if (candidate.id !== options.layerId) return candidate;
    const { filter: previous, ...rest } = candidate;
    const next = normalizeLayerFilter(update(previous ?? {}));
    return next ? { ...rest, filter: next } : rest;
  });

  const setFilter = (update: (filter: CanvasLayerFilter) => CanvasLayerFilter) => {
    options.setFilterPreview(null);
    options.editLayers('Layer filter', withFilter(update));
  };

  const previewFilter = (update: (filter: CanvasLayerFilter) => CanvasLayerFilter) => {
    const current = options.getDrawing();
    options.setFilterPreview({ ...current, layers: withFilter(update)(current.layers) });
  };

  const multiply = () => findCanvasLayer(options.getDrawing(), options.layerId)?.filter?.multiply ?? { r: 255, g: 255, b: 255, a: 1 };
  const withColor = (value: string) => (filter: CanvasLayerFilter): CanvasLayerFilter => ({
    ...filter,
    multiply: { ...multiply(), r: parseInt(value.slice(1, 3), 16), g: parseInt(value.slice(3, 5), 16), b: parseInt(value.slice(5, 7), 16) },
  });
  const withOpacity = (percent: number) => (filter: CanvasLayerFilter): CanvasLayerFilter => ({ ...filter, multiply: { ...multiply(), a: percent / 100 } });
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  const current = layer.filter;
  const color = current?.multiply ? `#${hex(current.multiply.r)}${hex(current.multiply.g)}${hex(current.multiply.b)}` : '#ffffff';

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'ghost hvy-canvas-modal-reset';
  remove.textContent = 'Remove filter';
  remove.addEventListener('click', () => {
    setFilter(() => ({}));
    openCanvasLayerSettingsDialog(options);
  });

  openCanvasModal({
    title: `${layer.name} settings`,
    invoker: options.invoker,
    body: [
      canvasModalToggleField('Invert colors', current?.invert === true, (invert) => setFilter((filter) => ({ ...filter, invert }))),
      canvasModalColorField('Color filter (multiply)', color, (value) => setFilter(withColor(value)), (value) => previewFilter(withColor(value))),
      canvasModalPercentField('Opacity', (current?.multiply?.a ?? 1) * 100, (percent) => setFilter(withOpacity(percent)), (percent) => previewFilter(withOpacity(percent))),
      remove,
    ],
    onClose: () => {
      options.setFilterPreview(null);
    },
  });
}

export interface CanvasExpandedController {
  isExpanded(): boolean;
  toggle(): void;
  reopenWhenAttached(): void;
  restoreAfterHostRender(): void;
  unmount(): void;
}

// Expanded view: moves the same canvas element into a large panel over the
// editor (inside the preview frame), keeping its tool, selection, and view. A
// placeholder holds its space in the page so nothing below shifts.
export function createCanvasExpandedController(options: {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  onStateChange(): void;
}): CanvasExpandedController {
  let expandedView: { handle: CanvasModalHandle; placeholder: HTMLElement } | null = null;

  function collapse(): void {
    if (!expandedView) return;
    const { placeholder } = expandedView;
    expandedView = null;
    options.root.classList.remove('is-expanded');
    if (placeholder.isConnected) placeholder.replaceWith(options.root);
    options.onStateChange();
  }

  function expand(): void {
    if (expandedView || !options.root.isConnected) return;
    const placeholder = document.createElement('div');
    placeholder.className = 'hvy-canvas-expanded-placeholder';
    placeholder.style.height = `${options.root.offsetHeight}px`;
    placeholder.textContent = 'Editing in the expanded canvas view.';
    options.root.replaceWith(placeholder);
    options.root.classList.add('is-expanded');
    const handle = openCanvasModal({
      title: 'Canvas',
      invoker: placeholder,
      body: [options.root],
      kind: 'expanded',
      panelClassName: 'hvy-canvas-expanded-panel',
      // Escape belongs to the canvas (deselect, close the text editor), and
      // drawing near the edge must not close the view.
      closeOnEscape: false,
      closeOnOverlay: false,
      initialFocus: options.canvas,
      onClose: collapse,
    });
    expandedView = { handle, placeholder };
    options.onStateChange();
  }

  // Opens the expanded view once the host has attached this instance's element.
  function reopenWhenAttached(): void {
    let attempts = 0;
    const reopen = () => {
      if (options.root.isConnected) expand();
      else if (attempts++ < 10) requestAnimationFrame(reopen);
    };
    reopen();
  }

  // A full editor render rebuilds the shell (removing the expanded panel) and
  // puts this same element back in the block. If the canvas still believes it
  // is expanded but is no longer in its panel, it reopens from where it is.
  function restoreAfterHostRender(): void {
    if (!expandedView || options.root.closest('.hvy-canvas-expanded-panel')) return;
    const stale = expandedView;
    expandedView = null;
    options.root.classList.remove('is-expanded');
    stale.handle.dismiss();
    reopenWhenAttached();
  }

  return {
    isExpanded: () => expandedView !== null,
    toggle: () => (expandedView ? expandedView.handle.dismiss() : expand()),
    reopenWhenAttached,
    restoreAfterHostRender,
    unmount() {
      // Unmounting keeps the remembered expanded state, so a re-rendered block reopens expanded.
      const open = expandedView;
      expandedView = null;
      open?.handle.dismiss();
    },
  };
}
