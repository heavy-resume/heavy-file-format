import { getImageAttachmentId } from '../../attachments';
import { getElementCssZoom, toLocalCssPx } from '../../css-zoom';
import type { VisualBlock } from '../../editor/types';
import { invertCssColor } from '../../theme';
import { writePluginStaticImageBlock } from '../plugin-static-image-block';
import { CANVAS_PLUGIN_ID, createBuiltInPluginMetadata } from '../registry';
import type { HvyPlugin, HvyPluginContext, HvyPluginFactory, HvyPluginInstance, HvyPluginPdfStaticRenderContext } from '../types';
import canvasDocumentation from './about-canvas.txt?raw';
import { attachCanvasClipboardAndImageIo } from './canvas-clipboard-io';
import {
  CANVAS_DRAWING_MEDIA_TYPE,
  canvasPluginAttachments,
  claimCanvasUiState,
  isCanvasViewerDrawingDisabled,
  readCanvasConfig,
  readCanvasDrawingAttachment,
} from './canvas-config';
import {
  createCanvasExpandedController,
  openCanvasLayerSettingsDialog,
  openCanvasSettingsDialog,
} from './canvas-dialogs';
import {
  CANVAS_DEFAULT_FONT,
  CANVAS_MAX_ERASER_WIDTH,
  canvasTextAlign,
  cloneDrawing,
  createCanvasDrawingName,
  createCanvasLayer,
  findCanvasLayer,
  finiteNumber,
  getCanvasDrawingAttachmentId,
  normalizeCanvasDrawing,
  normalizeCanvasItem,
  normalizePoint,
  serializeCanvasDrawing,
  withCanvasLayerItems,
  withCanvasTextAlign,
  type CanvasDrawing,
  type CanvasItem,
  type CanvasLayer,
  type CanvasPoint,
  type CanvasTextAlign,
  type CanvasTextItem,
} from './canvas-drawing-format';
import { eraseCanvasDrawing } from './canvas-erase';
import { openCanvasExportModal } from './canvas-export';
import { NO_GUIDE_LINES } from './canvas-guides';
import { createCanvasHistoryData, restoreCanvasHistory } from './canvas-history';
import { createCanvasImageCache, loadCanvasImagesForExport } from './canvas-images';
import { renderCanvasLayersPanel } from './canvas-layers-panel';
import {
  measureCanvasTextWidth,
  paintArtboardBackground,
  paintCanvasDrawing,
  paintCanvasLayerItems,
  paintCanvasOverlay,
  renderCanvasDrawingPngBytes,
  type CanvasHandleMode,
} from './canvas-paint';
import { attachCanvasPointer, type CanvasOverlayState } from './canvas-pointer';
import { withItemRotation } from './canvas-rotation';
import { isSelectableItem, selectionFrame, type CanvasSelectableItem } from './canvas-selection';
import { realignText } from './canvas-shapes';
import { createCanvasTextEditor } from './canvas-text-editor';
import { runsToTextFields, textItemRuns } from './canvas-text-runs';
import {
  renderCanvasToolbar,
  type CanvasLineStyle,
  type CanvasSelectionStylePatch,
  type CanvasTool,
  type CanvasToolbarHandles,
} from './canvas-toolbar';
import {
  attachCanvasViewport,
  clampView,
  fitView,
  initialView,
  logicalToView,
  viewToLogical,
  type CanvasView,
} from './canvas-viewport';
import './canvas.css';

export { isCanvasViewerDrawingDisabled, readCanvasConfig };

// Script-facing API. Script changes are saved but are not undo steps.
export interface HvyCanvasApi {
  canvas: HTMLCanvasElement;
  getDrawing(): CanvasDrawing;
  setDrawing(drawing: CanvasDrawing): void;
  // Adds an item to the given layer, or to the active layer.
  addItem(item: CanvasItem, layerId?: string): void;
  erase(path: CanvasPoint[], width: number, layerId?: string): void;
  // Removes every item from the given layer, or from the active layer.
  clear(layerId?: string): void;
  // Removes the newest item from the active layer.
  undo(): void;
  redraw(): void;
  toDataURL(type?: string, quality?: number): string;
  // Page (client) coordinates of a logical canvas point at the current view.
  toClientPoint(point: CanvasPoint): CanvasPoint;
}

declare global {
  interface HTMLElement {
    hvyCanvas?: HvyCanvasApi;
  }
}

// Static PDF output rasterizes logical canvas units at this multiple so print
// output stays sharp when the image is fit to the page width.
const CANVAS_STATIC_PDF_SCALE = 3;

function themeValue(root: HTMLElement, name: string, fallback: string): string {
  return getComputedStyle(root).getPropertyValue(name).trim() || fallback;
}

function build(ctx: HvyPluginContext): HvyPluginInstance {
  const root = document.createElement('div');
  root.className = `hvy-canvas-plugin hvy-canvas-plugin-${ctx.mode}`;
  root.dataset.hvyCanvasId = ctx.block.schema.id || ctx.block.id;
  // Used when the canvas has no drawing name yet; written to pluginConfig on
  // the first save so later saves and reloads find the same attachment.
  let unsavedDrawingName: string | null = null;
  const drawingName = () => readCanvasConfig(ctx.block.schema.pluginConfig).drawing || (unsavedDrawingName ??= createCanvasDrawingName());
  const drawingAttachmentMeta = () => ({ plugin: CANVAS_PLUGIN_ID, mediaType: CANVAS_DRAWING_MEDIA_TYPE });

  // Settings controls are not the editing surface, so activating the block
  // must not move focus into them.
  const toolbar = document.createElement('div');
  toolbar.className = 'hvy-canvas-toolbar';
  toolbar.setAttribute('data-editor-activation-autofocus', 'false');
  const layersPanel = document.createElement('div');
  layersPanel.className = 'hvy-canvas-layers';
  layersPanel.setAttribute('data-editor-activation-autofocus', 'false');

  const canvasFrame = document.createElement('div');
  canvasFrame.className = 'hvy-canvas-frame';
  const canvas = document.createElement('canvas');
  canvas.className = 'hvy-canvas-surface';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Drawable canvas');
  // A named field lets editor history remember the surface as the focused
  // target and restore focus to it after undo/redo, like any input.
  canvas.dataset.field = 'canvas-surface';
  const cursorPreview = document.createElement('div');
  cursorPreview.className = 'hvy-canvas-cursor-preview';
  cursorPreview.setAttribute('aria-hidden', 'true');
  canvasFrame.append(canvas, cursorPreview);
  const workspace = document.createElement('div');
  workspace.className = 'hvy-canvas-workspace';
  workspace.append(canvasFrame, layersPanel);
  root.append(toolbar, workspace);
  const textEditor = createCanvasTextEditor(canvasFrame);

  let drawing = readCanvasDrawingAttachment(ctx.attachments, drawingName());
  const uiStateKey = readCanvasConfig(ctx.block.schema.pluginConfig).drawing || ctx.block.id;
  const uiState = claimCanvasUiState(ctx.hostRoot, uiStateKey);
  const savedUiState = uiState.saved;
  let activeLayerId = savedUiState && findCanvasLayer(drawing, savedUiState.activeLayerId)
    ? savedUiState.activeLayerId
    : drawing.layers[drawing.layers.length - 1]!.id;
  // The editor starts on the hand tool, so a stray click or drag pans instead of drawing.
  let activeTool: CanvasTool = savedUiState?.tool ?? 'hand';
  let fillColor: string | null = savedUiState?.fillColor ?? null;
  let lastFillColor: string = savedUiState?.lastFillColor ?? '#2563eb';
  let lineStyle: CanvasLineStyle = savedUiState?.lineStyle ?? { startHead: null, endHead: 'arrow', dash: 'solid' };
  let textSize = savedUiState?.textSize ?? 24;
  // The last alignment picked, used for new text.
  let textAlign: CanvasTextAlign = savedUiState?.textAlign ?? 'center';
  // Item selection, in any selected layer; the draw layer is always selected.
  let selectedIds: string[] = [];
  // Double-clicking the selection switches its handles between resizing and
  // turning it; a different selection starts out resizing.
  let handleMode: CanvasHandleMode = 'resize';
  let selectedLayerIds = new Set<string>([activeLayerId, ...(savedUiState?.selectedLayerIds ?? [])]);
  let preview: CanvasItem | null = null;
  let overlayState: CanvasOverlayState = { snapPoint: null, guides: NO_GUIDE_LINES, marquee: null, hoverId: null };
  let toolbarHandles: CanvasToolbarHandles = { fontSize: null, textAlign: null };
  let toolbarStale = false;
  // True while a pointer is pressed inside the toolbar: deferring rebuilds
  // keeps the clicked button alive so its `click` event fires (e.g. when
  // closing the text editor on pointerdown).
  let toolbarPointerDown = false;
  let gestureInProgress = () => false;
  let editingTextId: string | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const config = () => readCanvasConfig(ctx.block.schema.pluginConfig);
  const viewerDrawingDisabled = isCanvasViewerDrawingDisabled(ctx.rawDocument);
  const isEditorView = () => ctx.view === 'editor';
  const isDrawingAllowed = () => isEditorView() || (!viewerDrawingDisabled && config().viewerDrawing);
  const activeLayer = (): CanvasLayer => findCanvasLayer(drawing, activeLayerId) ?? drawing.layers[drawing.layers.length - 1]!;
  const canDrawOnActiveLayer = () => isDrawingAllowed() && activeLayer().visible && !activeLayer().locked;
  const selectionLayerIds = (): Set<string> => new Set([activeLayer().id, ...[...selectedLayerIds].filter((id) => findCanvasLayer(drawing, id))]);
  // Viewers only get the brush; the other tools live in the editor toolbar.
  const currentTool = (): CanvasTool => (isEditorView() ? activeTool : 'brush');
  // The picked color, as the author sees it.
  const currentColor = () => config().strokeColor || themeValue(root, '--hvy-text', '#1f2937');
  // Layers with an invert filter store the inverse of the picked color, so it
  // appears on screen as picked. The same mapping converts stored colors back
  // for display in the toolbar and text editor.
  const layerInverts = (layerId: string) => findCanvasLayer(drawing, layerId)?.filter?.invert === true;
  const layerIdOfItem = (itemId: string) => drawing.layers.find((layer) => layer.items.some((item) => item.kind !== 'fill' && item.id === itemId))?.id ?? activeLayer().id;
  const toStoredColor = (color: string, layerId: string) => (layerInverts(layerId) ? invertCssColor(color) : color);
  const mapItemColorsForLayer = (item: CanvasSelectableItem, layerId: string): CanvasSelectableItem => (
    item.kind === 'image'
      ? item
      : item.kind === 'shape' && item.fillColor
        ? { ...item, color: toStoredColor(item.color, layerId), fillColor: toStoredColor(item.fillColor, layerId) }
        : { ...item, color: toStoredColor(item.color, layerId) }
  );
  const drawColor = () => toStoredColor(currentColor(), activeLayer().id);
  const drawFillColor = () => (fillColor ? toStoredColor(fillColor, activeLayer().id) : null);
  const unitsPerPixel = () => 1 / view.zoom;
  const selectedItems = (): CanvasSelectableItem[] => {
    if (selectedIds.length === 0) return [];
    const wanted = new Set(selectedIds);
    const layers = selectionLayerIds();
    return drawing.layers.flatMap((layer) => (layers.has(layer.id) ? layer.items : []))
      .filter((item): item is CanvasSelectableItem => isSelectableItem(item) && wanted.has(item.id));
  };
  const findItem = (id: string | null): CanvasItem | null => {
    if (!id) return null;
    for (const layer of drawing.layers) {
      const item = layer.items.find((candidate) => candidate.kind !== 'fill' && candidate.id === id);
      if (item) return item;
    }
    return null;
  };
  const newItemId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

  // The committed drawing is painted once into this offscreen canvas and
  // reused until the drawing, view, pixel size, or hidden item changes.
  const baseLayer = document.createElement('canvas');
  let baseLayerKey: { drawing: CanvasDrawing; view: CanvasView; width: number; height: number; hiddenItemId: string | null; colors: typeof overlayColors } | null = null;
  const imageCache = createCanvasImageCache(ctx.attachments, () => {
    baseLayerKey = null;
    redraw();
  });
  let overlayColors = { accent: '#2563eb', surface: '#ffffff', grid: '#d4d4d8' };

  let view: CanvasView = savedUiState?.view ?? { zoom: 1, panX: 0, panY: 0 };
  let viewAutomatic = savedUiState?.viewAutomatic ?? true;
  let viewWindow = { width: 0, height: 0 };
  let filterPreview: CanvasDrawing | null = null;
  let viewArtboard = { width: 0, height: 0 };

  const expanded = createCanvasExpandedController({
    root,
    canvas,
    onStateChange: () => {
      rebuildControls();
      viewport.refreshControls();
      redraw();
    },
  });

  const saveUiState = () => {
    uiState.save({
      tool: activeTool,
      fillColor,
      lastFillColor,
      lineStyle,
      textSize,
      textAlign,
      view,
      viewAutomatic,
      activeLayerId,
      selectedLayerIds: [...selectedLayerIds],
      expanded: expanded.isExpanded(),
    });
  };

  const paintBaseLayer = (transform: DOMMatrix, width: number, height: number, editorBackground: boolean) => {
    const painted = filterPreview ?? drawing;
    if (
      baseLayerKey?.drawing === painted
      && baseLayerKey.view === view
      && baseLayerKey.width === canvas.width
      && baseLayerKey.height === canvas.height
      && baseLayerKey.hiddenItemId === editingTextId
      && baseLayerKey.colors === overlayColors
    ) return;
    baseLayer.width = canvas.width;
    baseLayer.height = canvas.height;
    const baseContext = baseLayer.getContext('2d');
    if (!baseContext) return;
    baseContext.setTransform(1, 0, 0, 1, 0, 0);
    baseContext.clearRect(0, 0, baseLayer.width, baseLayer.height);
    baseContext.setTransform(transform);
    baseContext.save();
    baseContext.beginPath();
    baseContext.rect(0, 0, width, height);
    baseContext.clip();
    if (editorBackground) paintArtboardBackground(baseContext, width, height, config().gridSize, overlayColors, 1 / view.zoom);
    paintCanvasDrawing(baseContext, painted, width, height, editingTextId, !editorBackground, imageCache.resolve);
    baseContext.restore();
    baseLayerKey = { drawing: painted, view, width: canvas.width, height: canvas.height, hiddenItemId: editingTextId, colors: overlayColors };
  };

  const layoutWindow = () => {
    const { width, height } = config();
    if (isEditorView()) {
      canvasFrame.classList.add('is-viewport');
      canvas.style.height = expanded.isExpanded() ? '100%' : `min(${height}px, 70vh)`;
      canvas.style.aspectRatio = '';
    } else {
      canvasFrame.classList.remove('is-viewport');
      canvas.style.height = '';
      canvas.style.aspectRatio = `${width} / ${height}`;
    }
  };

  const setView = (next: CanvasView, automatic: boolean) => {
    const { width, height } = config();
    view = clampView(next, width, height, viewWindow.width || width, viewWindow.height || height);
    viewAutomatic = automatic;
    viewport.refreshControls();
    saveUiState();
    redraw();
  };

  const redraw = () => {
    const { width, height } = config();
    layoutWindow();
    const cssWidth = Math.max(1, canvas.clientWidth || width);
    const cssHeight = isEditorView() ? Math.max(1, canvas.clientHeight || height) : cssWidth * height / width;
    if (!isEditorView()) {
      view = { zoom: cssWidth / width, panX: 0, panY: 0 };
    } else if (viewAutomatic && (cssWidth !== viewWindow.width || cssHeight !== viewWindow.height || width !== viewArtboard.width || height !== viewArtboard.height)) {
      view = initialView(width, height, cssWidth, cssHeight);
    }
    viewArtboard = { width, height };
    if (cssWidth !== viewWindow.width || cssHeight !== viewWindow.height) {
      if (isEditorView() && !viewAutomatic && viewWindow.width > 0) {
        view = {
          zoom: view.zoom,
          panX: view.panX + (viewWindow.width - cssWidth) / (2 * view.zoom),
          panY: view.panY + (viewWindow.height - cssHeight) / (2 * view.zoom),
        };
      }
      viewWindow = { width: cssWidth, height: cssHeight };
      viewport.refreshControls();
    }
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    const scale = dpr * view.zoom;
    const transform = new DOMMatrix([scale, 0, 0, scale, -view.panX * scale, -view.panY * scale]);
    paintBaseLayer(transform, width, height, isEditorView());
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(baseLayer, 0, 0);
    context.setTransform(transform);
    if (preview) paintCanvasLayerItems(context, [preview], activeLayer().filter, width, height, imageCache.resolve);
    const selection = editingTextId ? [] : selectedItems();
    const single = selection.length === 1 ? selection[0]! : null;
    const selectedLine = handleMode === 'resize' && single?.kind === 'shape' && single.shape === 'line' ? single : null;
    paintCanvasOverlay(context, {
      selected: selection,
      selectedLine,
      selectionFrame: selectedLine ? null : selectionFrame(selection),
      handleMode,
      hovered: findItem(overlayState.hoverId),
      marquee: overlayState.marquee,
      guides: overlayState.guides,
      snapPoint: overlayState.snapPoint,
      accentColor: overlayColors.accent,
      surfaceColor: overlayColors.surface,
      unitsPerPixel: unitsPerPixel(),
      canvasWidth: width,
      canvasHeight: height,
    });
    root.dispatchEvent(new CustomEvent('hvy:canvas:render', {
      bubbles: true,
      detail: { api, context, width, height },
    }));
  };

  const persist = () => {
    const name = drawingName();
    ctx.attachments.set(getCanvasDrawingAttachmentId(name), drawingAttachmentMeta(), new TextEncoder().encode(serializeCanvasDrawing(drawing)));
    if (!config().drawing) ctx.setConfig({ drawing: name });
    root.dispatchEvent(new CustomEvent('hvy:canvas:change', {
      bubbles: true,
      detail: { api, drawing: cloneDrawing(drawing) },
    }));
  };

  const commit = (label: string, before: CanvasDrawing) => {
    const data = createCanvasHistoryData(getCanvasDrawingAttachmentId(drawingName()), drawingAttachmentMeta(), before, drawing);
    if (data) ctx.history.record({ label, data, apply: persist });
    rebuildControls();
  };

  const showDrawing = (next: CanvasDrawing) => {
    drawing = next;
    redraw();
  };

  const select = (itemIds: string[]) => {
    const next = [...new Set(itemIds)];
    if (next.length !== selectedIds.length || next.some((id) => !selectedIds.includes(id))) handleMode = 'resize';
    selectedIds = next;
    overlayState = { ...overlayState, snapPoint: null };
    rebuildControls();
    redraw();
  };

  const styleSelected = (patch: CanvasSelectionStylePatch) => {
    const selection = selectedItems();
    if (selection.length === 0) return;
    if (patch.fillColor) lastFillColor = patch.fillColor;
    const restyled = new Map(selection.map((item): [string, CanvasItem] => {
      if (item.kind === 'image') return [item.id, item];
      const layerId = layerIdOfItem(item.id);
      const storedColor = patch.color ? toStoredColor(patch.color, layerId) : undefined;
      if (item.kind === 'text') {
        const { sizes, ...rest } = item;
        const restyledText: CanvasTextItem = { ...rest, ...(storedColor ? { color: storedColor } : {}), ...(patch.size ? { size: patch.size } : sizes ? { sizes } : {}) };
        return [item.id, patch.align ? realignText(restyledText, patch.align, measureCanvasTextWidth(restyledText)) : restyledText];
      }
      const next = { ...item, ...(storedColor ? { color: storedColor } : {}), ...(patch.width ? { width: patch.width } : {}), ...(patch.dash ? { dash: patch.dash } : {}) };
      if (next.kind === 'shape' && next.shape !== 'line') {
        if (patch.fillColor === null) delete next.fillColor;
        else if (patch.fillColor) next.fillColor = toStoredColor(patch.fillColor, layerId);
      }
      if (next.kind === 'shape' && next.shape === 'line') {
        for (const end of ['startHead', 'endHead'] as const) {
          const value = patch[end];
          if (value === null) delete next[end];
          else if (value) next[end] = value;
        }
      }
      return [item.id, next];
    }));
    const before = cloneDrawing(drawing);
    showDrawing({
      version: 2,
      layers: drawing.layers.map((layer) => ({
        ...layer,
        items: layer.items.map((item) => (item.kind !== 'fill' && item.id && restyled.has(item.id) ? restyled.get(item.id)! : item)),
      })),
    });
    commit('Restyle', before);
  };

  const selectLayer = (layerId: string, additive: boolean) => {
    textEditor.close();
    const wasSelected = selectionLayerIds().has(layerId);
    if (additive && !wasSelected) {
      selectedLayerIds = new Set([...selectionLayerIds(), layerId]);
    } else {
      activeLayerId = layerId;
      if (!wasSelected || additive) selectedLayerIds = new Set([layerId]);
    }
    select(selectedItems().map((item) => item.id));
  };

  const editLayers = (label: string, update: (layers: CanvasLayer[]) => CanvasLayer[]) => {
    const before = cloneDrawing(drawing);
    showDrawing({ version: 2, layers: update(drawing.layers) });
    commit(label, before);
  };

  const editText = (existing: CanvasTextItem | null, at: CanvasPoint, rotation: number) => {
    const scale = view.zoom;
    const baseSize = existing?.size ?? textSize;
    const color = drawColor();
    const displayColor = existing ? toStoredColor(existing.color, layerIdOfItem(existing.id)) : currentColor();
    const font = existing?.font ?? (getComputedStyle(root).fontFamily || CANVAS_DEFAULT_FONT);
    editingTextId = existing?.id ?? null;
    selectedIds = existing ? [existing.id] : [];
    redraw();
    const openedAnchor = { x: canvas.offsetLeft + logicalToView(view, at).x, y: canvas.offsetTop + logicalToView(view, at).y };
    textEditor.open({
      runs: existing ? textItemRuns(existing) : [],
      baseSize,
      anchor: openedAnchor,
      align: existing ? canvasTextAlign(existing) : textAlign,
      scale,
      rotation: existing?.rotation ?? rotation,
      keepAnchorOnAlign: existing === null,
      boxWidth: existing?.width,
      color: displayColor,
      font,
      onSelectionSize: (size) => toolbarHandles.fontSize?.setValue(size),
      onClose: ({ runs, align, anchor }) => {
        editingTextId = null;
        const before = cloneDrawing(drawing);
        const fields = runs.length > 0 ? runsToTextFields(runs) : null;
        const placed = { x: at.x + (anchor.x - openedAnchor.x) / scale, y: at.y + (anchor.y - openedAnchor.y) / scale };
        const withFields = (item: CanvasTextItem): CanvasTextItem => {
          const { sizes: _previous, ...rest } = item;
          return withCanvasTextAlign({ ...rest, at: placed, text: fields!.text, size: fields!.size, ...(fields!.sizes ? { sizes: fields!.sizes } : {}) }, align);
        };
        if (existing) {
          const layer = drawing.layers.find((candidate) => candidate.items.some((item) => item.kind === 'text' && item.id === existing.id)) ?? activeLayer();
          const items = layer.items.flatMap((item) => (item.kind === 'text' && item.id === existing.id ? (fields ? [withFields(existing)] : []) : [item]));
          showDrawing(withCanvasLayerItems(drawing, layer.id, items));
          commit(fields ? 'Edit text' : 'Delete text', before);
          select(fields ? [existing.id] : []);
          return;
        }
        const layer = activeLayer();
        if (!fields) {
          redraw();
          return;
        }
        const item = withFields(withItemRotation({ kind: 'text', id: newItemId('text'), text: '', at, size: baseSize, color, font }, rotation));
        showDrawing(withCanvasLayerItems(drawing, layer.id, [...layer.items, item]));
        commit('Add text', before);
        select([item.id]);
      },
    });
  };

  const clipboardIo = attachCanvasClipboardAndImageIo({
    root,
    canvasFrame,
    canvas,
    attachments: ctx.attachments,
    isDrawingAllowed,
    canDrawOnActiveLayer,
    getConfig: config,
    setConfig: (patch) => ctx.setConfig(patch),
    getDrawing: () => drawing,
    activeLayer,
    selectedItems,
    layerIdOfItem,
    mapItemColorsForLayer,
    newItemId,
    showDrawing,
    commit,
    select,
    activateSelectAndResetView: (width, height) => {
      activeTool = 'select';
      setView(initialView(width, height, viewWindow.width || width, viewWindow.height || height), true);
    },
  });

  const rebuildControls = () => {
    saveUiState();
    overlayColors = {
      accent: themeValue(root, '--hvy-accent-1', '#2563eb'),
      surface: themeValue(root, '--hvy-surface', '#ffffff'),
      grid: themeValue(root, '--hvy-border', '#d4d4d8'),
    };
    const drawingAllowed = isDrawingAllowed();
    canvas.classList.toggle('is-enabled', canDrawOnActiveLayer());
    canvas.classList.toggle('is-shape-tool', !['brush', 'eraser', 'select', 'hand'].includes(currentTool()));
    canvas.classList.toggle('is-select-tool', currentTool() === 'select');
    canvas.classList.toggle('is-text-tool', currentTool() === 'text');
    canvas.classList.toggle('is-hand-tool', currentTool() === 'hand');
    canvasFrame.classList.toggle('is-readonly', !drawingAllowed);
    if (drawingAllowed) canvas.tabIndex = 0;
    else canvas.removeAttribute('tabindex');
    if (!isEditorView()) {
      toolbar.hidden = true;
      layersPanel.hidden = true;
      return;
    }
    toolbar.hidden = false;
    layersPanel.hidden = false;
    const { viewerDrawing, strokeWidth, allowDownload } = config();
    const focused = document.activeElement;
    const editingToolbarField = focused instanceof HTMLInputElement && toolbar.contains(focused);
    toolbarStale = gestureInProgress() || toolbarPointerDown;
    if (!editingToolbarField && !toolbarStale) toolbarHandles = renderCanvasToolbar(toolbar, {
      viewerDrawing,
      viewerDrawingDisabled,
      allowDownload,
      color: currentColor(),
      fillColor,
      lastFillColor,
      strokeWidth,
      tool: activeTool,
      lineStyle,
      textSize,
      textAlign,
      selection: selectedItems().map((item) => mapItemColorsForLayer(item, layerIdOfItem(item.id))),
    }, {
      setTool: (tool) => {
        textEditor.close();
        activeTool = tool;
        select(tool === 'select' ? selectedIds : []);
      },
      setConfig: (patch) => ctx.setConfig(patch),
      openSettings: (invoker) => {
        const { width, height, gridSize, allowDownload: downloadEnabled } = config();
        openCanvasSettingsDialog({ width, height, gridSize, allowDownload: downloadEnabled, invoker, setConfig: (patch) => ctx.setConfig(patch) });
      },
      openExport: (invoker) => {
        const { width, height } = config();
        openCanvasExportModal({
          invoker,
          drawingName: drawingName(),
          drawing: cloneDrawing(drawing),
          attachments: ctx.attachments,
          width,
          height,
          onSaveImageAttachment: (filename, bytes) => {
            ctx.attachments.set(getImageAttachmentId(filename), { mediaType: 'image/png' }, bytes);
          },
        });
      },
      addImage: (invoker) => clipboardIo.triggerImagePicker(invoker),
      setFillColor: (next) => {
        fillColor = next;
        if (next) lastFillColor = next;
        rebuildControls();
      },
      setLineStyle: (style) => {
        lineStyle = style;
        rebuildControls();
      },
      setFontSize: (size) => {
        if (textEditor.isOpen()) {
          textSize = size;
          textEditor.applySize(size);
        } else if (selectedItems().some((item) => item.kind === 'text')) {
          styleSelected({ size });
        } else {
          textSize = size;
        }
        saveUiState();
      },
      setTextAlign: (align) => {
        textAlign = align;
        if (textEditor.isOpen()) textEditor.applyAlign(align);
        else if (selectedItems().some((item) => item.kind === 'text')) styleSelected({ align });
        toolbarHandles.textAlign?.setValue(align);
        saveUiState();
      },
      styleSelected,
    });
    renderCanvasLayersPanel(layersPanel, drawing.layers, activeLayer().id, selectionLayerIds(), {
      select: selectLayer,
      add: () => {
        const ids = new Set(drawing.layers.map((layer) => layer.id));
        let number = drawing.layers.length + 1;
        while (ids.has(`layer-${number}`)) number += 1;
        const layer = createCanvasLayer(`layer-${number}`, `Layer ${number}`);
        const activeIndex = drawing.layers.findIndex((candidate) => candidate.id === activeLayer().id);
        activeLayerId = layer.id;
        selectedLayerIds = new Set([layer.id]);
        selectedIds = [];
        editLayers('Add layer', (layers) => [...layers.slice(0, activeIndex + 1), layer, ...layers.slice(activeIndex + 1)]);
      },
      remove: (layerId) => {
        if (drawing.layers.length <= 1) return;
        const index = drawing.layers.findIndex((layer) => layer.id === layerId);
        if (layerId === activeLayer().id) {
          activeLayerId = (drawing.layers[index - 1] ?? drawing.layers[index + 1])!.id;
        }
        selectedLayerIds.delete(layerId);
        selectedIds = [];
        editLayers('Delete layer', (layers) => layers.filter((layer) => layer.id !== layerId));
      },
      moveTo: (layerId, index) => editLayers('Move layer', (layers) => {
        const moving = layers.find((layer) => layer.id === layerId);
        if (!moving) return layers;
        const rest = layers.filter((layer) => layer !== moving);
        return [...rest.slice(0, index), moving, ...rest.slice(index)];
      }),
      openSettings: (layerId, invoker) => openCanvasLayerSettingsDialog({
        layerId,
        invoker,
        getDrawing: () => drawing,
        editLayers,
        setFilterPreview: (next) => {
          filterPreview = next;
          redraw();
        },
      }),
      setVisible: (layerId, visible) => editLayers(visible ? 'Show layer' : 'Hide layer', (layers) => layers.map((layer) => (layer.id === layerId ? { ...layer, visible } : layer))),
      setLocked: (layerId, locked) => editLayers(locked ? 'Lock layer' : 'Unlock layer', (layers) => layers.map((layer) => (layer.id === layerId ? { ...layer, locked } : layer))),
      rename: (layerId, name) => editLayers('Rename layer', (layers) => layers.map((layer) => (layer.id === layerId ? { ...layer, name } : layer))),
    });
  };

  const api: HvyCanvasApi = {
    canvas,
    getDrawing: () => cloneDrawing(drawing),
    setDrawing(next) {
      showDrawing(normalizeCanvasDrawing(next));
      persist();
      refreshAfterExternalChange();
    },
    addItem(item, layerId) {
      const withId = item && typeof item === 'object' && item.kind !== 'fill' && !item.id ? { ...item, id: newItemId(item.kind) } : item;
      const normalized = normalizeCanvasItem(withId);
      const layer = findCanvasLayer(drawing, layerId ?? activeLayer().id);
      if (!normalized || !layer) return;
      showDrawing(withCanvasLayerItems(drawing, layer.id, [...layer.items, normalized]));
      persist();
    },
    erase(path, width, layerId) {
      const points = (Array.isArray(path) ? path : []).map(normalizePoint).filter((point): point is CanvasPoint => point !== null);
      const next = eraseCanvasDrawing(drawing, layerId ?? activeLayer().id, points, finiteNumber(width, 0, 0, CANVAS_MAX_ERASER_WIDTH));
      if (next === drawing) return;
      showDrawing(next);
      persist();
    },
    clear(layerId) {
      const layer = findCanvasLayer(drawing, layerId ?? activeLayer().id);
      if (!layer || layer.items.length === 0) return;
      showDrawing(withCanvasLayerItems(drawing, layer.id, []));
      persist();
    },
    undo() {
      const layer = activeLayer();
      if (layer.items.length === 0) return;
      showDrawing(withCanvasLayerItems(drawing, layer.id, layer.items.slice(0, -1)));
      persist();
    },
    redraw,
    toDataURL: (type, quality) => canvas.toDataURL(type, quality),
    toClientPoint(point) {
      const bounds = canvas.getBoundingClientRect();
      const cssZoom = getElementCssZoom(canvas);
      const local = logicalToView(view, point);
      return { x: bounds.left + local.x * cssZoom, y: bounds.top + local.y * cssZoom };
    },
  };
  root.hvyCanvas = api;

  const pointer = attachCanvasPointer({
    canvas,
    canDrawOnActiveLayer,
    canSelect: isDrawingAllowed,
    tool: currentTool,
    activeLayerId: () => activeLayer().id,
    selectionLayerIds,
    getDrawing: () => drawing,
    showDrawing,
    commit,
    selectedItems,
    select,
    setPreview: (item) => {
      preview = item;
      redraw();
    },
    setOverlay: (patch) => {
      overlayState = { ...overlayState, ...patch };
      redraw();
    },
    pointFromEvent: (event) => {
      const bounds = canvas.getBoundingClientRect();
      const cssZoom = getElementCssZoom(canvas);
      return viewToLogical(view, {
        x: toLocalCssPx(event.clientX - bounds.left, cssZoom),
        y: toLocalCssPx(event.clientY - bounds.top, cssZoom),
      });
    },
    unitsPerPixel,
    color: drawColor,
    fillColor: drawFillColor,
    strokeWidth: () => config().strokeWidth,
    lineStyle: () => lineStyle,
    textSize: () => textSize,
    textAlign: () => textAlign,
    editText,
    isEditingText: () => textEditor.isOpen(),
    handleMode: () => handleMode,
    toggleHandleMode: () => {
      handleMode = handleMode === 'resize' ? 'rotate' : 'resize';
      redraw();
    },
    stopEditingText: () => textEditor.close(),
    newItemId,
  });

  gestureInProgress = () => pointer.isInteracting();
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, () => {
      if (toolbarStale) rebuildControls();
    });
  }
  const startToolbarPointer = (event: PointerEvent) => {
    if (event.target instanceof Node && toolbar.contains(event.target)) toolbarPointerDown = true;
  };
  const endToolbarPointer = () => {
    if (!toolbarPointerDown) return;
    toolbarPointerDown = false;
    window.setTimeout(() => {
      if (!toolbarPointerDown && toolbarStale) rebuildControls();
    }, 0);
  };
  window.addEventListener('pointerdown', startToolbarPointer, true);
  window.addEventListener('pointerup', endToolbarPointer, true);
  window.addEventListener('pointercancel', endToolbarPointer, true);

  const viewport = attachCanvasViewport({
    surface: canvas,
    frame: canvasFrame,
    enabled: isEditorView,
    view: () => view,
    setView: (next, automatic) => setView(next, automatic),
    fit: () => setView(fitView(config().width, config().height, viewWindow.width, viewWindow.height), false),
    cancelGesture: () => pointer.cancel(),
    isHandTool: () => currentTool() === 'hand',
    isExpanded: () => expanded.isExpanded(),
    toggleExpanded: () => expanded.toggle(),
  });

  canvas.addEventListener('click', (event) => {
    if (isDrawingAllowed()) event.stopPropagation();
  });
  for (const controls of [toolbar, layersPanel]) {
    controls.addEventListener('click', (event) => {
      if ((event.target as HTMLElement | null)?.closest('button, input, select, textarea, label, [role="option"]')) event.stopPropagation();
    });
  }

  const updateCursorPreview = (event: PointerEvent) => {
    const tool = currentTool();
    if (!canDrawOnActiveLayer() || (tool !== 'brush' && tool !== 'eraser')) {
      cursorPreview.hidden = true;
      return;
    }
    const { strokeWidth } = config();
    const bounds = canvas.getBoundingClientRect();
    const cssZoom = getElementCssZoom(canvas);
    const diameter = Math.max(2, strokeWidth * view.zoom);
    cursorPreview.hidden = false;
    cursorPreview.style.width = `${diameter}px`;
    cursorPreview.style.height = `${diameter}px`;
    cursorPreview.style.transform = `translate(${toLocalCssPx(event.clientX - bounds.left, cssZoom) - diameter / 2}px, ${toLocalCssPx(event.clientY - bounds.top, cssZoom) - diameter / 2}px)`;
    cursorPreview.classList.toggle('is-eraser', tool === 'eraser');
  };
  canvas.addEventListener('pointerenter', updateCursorPreview);
  canvas.addEventListener('pointermove', updateCursorPreview);
  canvas.addEventListener('pointerleave', () => {
    cursorPreview.hidden = true;
  });

  const refreshAfterExternalChange = () => {
    if (!findCanvasLayer(drawing, activeLayerId)) activeLayerId = drawing.layers[drawing.layers.length - 1]!.id;
    selectedLayerIds = selectionLayerIds();
    const remaining = new Set(selectedItems().map((item) => item.id));
    selectedIds = selectedIds.filter((id) => remaining.has(id));
    rebuildControls();
    redraw();
  };

  const refresh = () => {
    expanded.restoreAfterHostRender();
    const stored = readCanvasDrawingAttachment(ctx.attachments, drawingName());
    if (!pointer.isInteracting() && !textEditor.isOpen() && serializeCanvasDrawing(stored) !== serializeCanvasDrawing(drawing)) {
      drawing = stored;
    }
    refreshAfterExternalChange();
  };

  resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(redraw);
  resizeObserver?.observe(canvasFrame);
  refresh();
  queueMicrotask(() => {
    redraw();
    root.dispatchEvent(new CustomEvent('hvy:canvas:ready', { bubbles: true, detail: { api } }));
    if (savedUiState?.expanded && isEditorView()) expanded.reopenWhenAttached();
  });

  return {
    element: root,
    refresh,
    unmount() {
      expanded.unmount();
      textEditor.close();
      imageCache.dispose();
      window.removeEventListener('pointerdown', startToolbarPointer, true);
      window.removeEventListener('pointerup', endToolbarPointer, true);
      window.removeEventListener('pointercancel', endToolbarPointer, true);
      resizeObserver?.disconnect();
      delete root.hvyCanvas;
    },
  };
}

// An empty drawing still exports a blank image at the configured size so the
// PDF layout matches the authored canvas.
export async function renderCanvasStaticBlock(ctx: HvyPluginPdfStaticRenderContext): Promise<VisualBlock> {
  const config = readCanvasConfig(ctx.block.schema.pluginConfig);
  const drawing = readCanvasDrawingAttachment(ctx.attachments, config.drawing);
  const loaded = await loadCanvasImagesForExport(drawing, ctx.attachments);
  try {
    return writePluginStaticImageBlock(ctx, {
      filenamePrefix: 'canvas',
      bytes: await renderCanvasDrawingPngBytes(drawing, config.width, config.height, CANVAS_STATIC_PDF_SCALE, loaded.resolve),
      mediaType: 'image/png',
      imageAlt: ctx.block.text.trim() || 'Canvas drawing',
    });
  } finally {
    loaded.dispose();
  }
}

export const canvasPluginFactory: HvyPluginFactory = build;

export const canvasPlugin: HvyPlugin = {
  ...createBuiltInPluginMetadata(CANVAS_PLUGIN_ID),
  displayName: 'Canvas',
  documentation: { filename: 'about-canvas.txt', text: canvasDocumentation },
  aiHint: 'Drawable canvas with layers, brush strokes, shapes, arrows, images, and text. Dimensions and viewerDrawing live in pluginConfig; vector drawing data lives in a tail attachment.',
  aiHelp: `Use \`<!--hvy:plugin {"plugin":"${CANVAS_PLUGIN_ID}","pluginConfig":{"width":800,"height":450,"viewerDrawing":false,"drawing":"canvas-example"}}-->\` with a drawing name unique in the document. Keep the body as a short description; the client stores vector drawing data in the canvas:<drawing> attachment.`,
  visualDescription: {
    describe: () => 'Drawable canvas with vector data stored in its HVY tail attachment.',
  },
  create: canvasPluginFactory,
  history: {
    undo: (ctx) => restoreCanvasHistory(ctx, 'undo'),
    redo: (ctx) => restoreCanvasHistory(ctx, 'redo'),
  },
  attachments: canvasPluginAttachments,
  pdf: {
    renderStatic: renderCanvasStaticBlock,
  },
};
