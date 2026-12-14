import type { JsonObject } from '../../hvy/types';
import { CANVAS_PLUGIN_ID } from '../registry';
import type { HvyPluginAttachmentsApi } from '../types';
import {
  cloneDrawing,
  createCanvasImageAttachmentId,
  normalizeCanvasItem,
  withCanvasLayerItems,
  type CanvasDrawing,
  type CanvasImageItem,
  type CanvasLayer,
  type CanvasPoint,
} from './canvas-drawing-format';
import {
  decodeCanvasImageFile,
  fitImageInCanvas,
  openCanvasImagePlacementModal,
  resizedCanvasSizeForImage,
} from './canvas-images';
import {
  CANVAS_PASTE_OFFSET,
  cloneItemsForPaste,
  isSelectableItem,
  type CanvasSelectableItem,
} from './canvas-selection';

// Shared canvas item clipboard (items stored in visual/on-screen colors so
// pasting onto a layer with a different invert filter preserves appearance).
interface CanvasClipboardEntry {
  items: CanvasSelectableItem[];
  pasteCount: number;
}
let canvasClipboard: CanvasClipboardEntry | null = null;

export interface CanvasClipboardIoHost {
  root: HTMLElement;
  canvasFrame: HTMLElement;
  canvas: HTMLCanvasElement;
  attachments: HvyPluginAttachmentsApi;
  isDrawingAllowed(): boolean;
  canDrawOnActiveLayer(): boolean;
  getConfig(): { width: number; height: number };
  setConfig(patch: JsonObject): void;
  getDrawing(): CanvasDrawing;
  activeLayer(): CanvasLayer;
  selectedItems(): CanvasSelectableItem[];
  layerIdOfItem(itemId: string): string;
  mapItemColorsForLayer(item: CanvasSelectableItem, layerId: string): CanvasSelectableItem;
  newItemId(prefix: string): string;
  showDrawing(drawing: CanvasDrawing): void;
  commit(label: string, before: CanvasDrawing): void;
  select(itemIds: string[]): void;
  activateSelectAndResetView(width: number, height: number): void;
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (
    target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || target.isContentEditable
  );
}

// Wires internal item copy/paste (Cmd/Ctrl+C, Cmd/Ctrl+V) and raster image
// import (file picker, drag-and-drop, OS clipboard paste).
export function attachCanvasClipboardAndImageIo(host: CanvasClipboardIoHost): {
  triggerImagePicker(invoker: HTMLElement): void;
} {
  const imageFileInput = document.createElement('input');
  imageFileInput.type = 'file';
  imageFileInput.accept = 'image/*';
  imageFileInput.hidden = true;
  imageFileInput.tabIndex = -1;
  host.root.appendChild(imageFileInput);
  let imageFileInputInvoker: HTMLElement = host.canvas;

  const copySelection = (): boolean => {
    if (!host.isDrawingAllowed()) return false;
    const selection = host.selectedItems();
    if (selection.length === 0) return false;
    const items = selection.flatMap((item) => {
      const cloned = normalizeCanvasItem(item);
      return cloned && isSelectableItem(cloned) ? [host.mapItemColorsForLayer(cloned, host.layerIdOfItem(item.id))] : [];
    });
    if (items.length === 0) return false;
    canvasClipboard = { items, pasteCount: 0 };
    return true;
  };

  const pasteSelection = (): boolean => {
    if (!host.canDrawOnActiveLayer() || !canvasClipboard || canvasClipboard.items.length === 0) return false;
    canvasClipboard.pasteCount += 1;
    const layer = host.activeLayer();
    const pasted = cloneItemsForPaste(canvasClipboard.items, CANVAS_PASTE_OFFSET * canvasClipboard.pasteCount, host.newItemId)
      .map((item) => host.mapItemColorsForLayer(item, layer.id));
    if (pasted.length === 0) return false;
    const before = cloneDrawing(host.getDrawing());
    host.showDrawing(withCanvasLayerItems(host.getDrawing(), layer.id, [...layer.items, ...pasted]));
    host.commit('Paste', before);
    host.select(pasted.map((item) => item.id));
    host.canvas.focus({ preventScroll: true });
    return true;
  };

  const placeDecodedImage = (
    decoded: { bytes: Uint8Array; mediaType: string; width: number; height: number },
    mode: 'fit' | 'resize',
  ) => {
    if (!host.canDrawOnActiveLayer()) return;
    const current = host.getConfig();
    let targetWidth = current.width;
    let targetHeight = current.height;
    let bounds: { from: CanvasPoint; to: CanvasPoint };
    if (mode === 'resize') {
      const resized = resizedCanvasSizeForImage(decoded.width, decoded.height);
      targetWidth = resized.width;
      targetHeight = resized.height;
      host.setConfig({ width: targetWidth, height: targetHeight });
      bounds = { from: { x: 0, y: 0 }, to: { x: targetWidth, y: targetHeight } };
    } else {
      bounds = fitImageInCanvas(decoded.width, decoded.height, targetWidth, targetHeight);
    }
    const attachmentId = createCanvasImageAttachmentId();
    host.attachments.set(attachmentId, { plugin: CANVAS_PLUGIN_ID, mediaType: decoded.mediaType }, decoded.bytes);
    const layer = host.activeLayer();
    const item: CanvasImageItem = { kind: 'image', id: host.newItemId('image'), attachmentId, from: bounds.from, to: bounds.to };
    const before = cloneDrawing(host.getDrawing());
    host.showDrawing(withCanvasLayerItems(host.getDrawing(), layer.id, [...layer.items, item]));
    host.commit('Add image', before);
    host.activateSelectAndResetView(targetWidth, targetHeight);
    host.select([item.id]);
    host.canvas.focus({ preventScroll: true });
  };

  const importImageFile = async (file: File, invoker: HTMLElement) => {
    if (!host.canDrawOnActiveLayer()) return;
    const decoded = await decodeCanvasImageFile(file);
    if (!decoded || !host.canDrawOnActiveLayer()) return;
    const current = host.getConfig();
    const resized = resizedCanvasSizeForImage(decoded.width, decoded.height);
    if (resized.width === current.width && resized.height === current.height) {
      placeDecodedImage(decoded, 'fit');
      return;
    }
    openCanvasImagePlacementModal({
      invoker,
      imageWidth: decoded.width,
      imageHeight: decoded.height,
      canvasWidth: current.width,
      canvasHeight: current.height,
      onChoose: (choice) => placeDecodedImage(decoded, choice),
    });
  };

  imageFileInput.addEventListener('change', () => {
    const file = imageFileInput.files?.[0];
    if (file) void importImageFile(file, imageFileInputInvoker);
  });

  host.canvasFrame.addEventListener('dragover', (event) => {
    if (!host.canDrawOnActiveLayer()) return;
    const hasImage = [...(event.dataTransfer?.items ?? [])].some((item) => item.kind === 'file' && item.type.startsWith('image/'));
    if (!hasImage) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });

  host.canvasFrame.addEventListener('drop', (event) => {
    if (!host.canDrawOnActiveLayer()) return;
    const file = [...(event.dataTransfer?.files ?? [])].find((candidate) => candidate.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    event.stopPropagation();
    void importImageFile(file, host.canvas);
  });

  host.root.addEventListener('paste', (event) => {
    if (!host.canDrawOnActiveLayer() || isEditableEventTarget(event.target)) return;
    const imageFile = [...(event.clipboardData?.items ?? [])]
      .find((item) => item.kind === 'file' && item.type.startsWith('image/'))
      ?.getAsFile();
    if (!imageFile) return;
    event.preventDefault();
    event.stopPropagation();
    void importImageFile(imageFile, host.canvas);
  });

  host.root.addEventListener('keydown', (event) => {
    const mod = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
    if (!mod || isEditableEventTarget(event.target)) return;
    const key = event.key.toLowerCase();
    const handled = key === 'c' ? copySelection() : key === 'v' ? pasteSelection() : false;
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    triggerImagePicker(invoker: HTMLElement) {
      if (!host.canDrawOnActiveLayer()) return;
      imageFileInputInvoker = invoker;
      imageFileInput.value = '';
      imageFileInput.click();
    },
  };
}
