import type { HvyPluginAttachmentsApi } from '../types';
import {
  collectCanvasImageAttachmentIds,
  type CanvasDrawing,
  type CanvasPoint,
} from './canvas-drawing-format';
import { openCanvasModal } from './canvas-modal';
import type { CanvasImageResolver } from './canvas-paint';

const MIN_CANVAS_DIM = 100;
const MAX_CANVAS_DIM = 4096;

export interface DecodedCanvasImageFile {
  bytes: Uint8Array;
  mediaType: string;
  width: number;
  height: number;
}

export interface CanvasImageCache {
  resolve: CanvasImageResolver;
  dispose(): void;
}

// Decodes canvas-image:* attachments into cached HTMLImageElements for live
// painting, calling `onLoaded` once an image finishes decoding.
export function createCanvasImageCache(
  attachments: HvyPluginAttachmentsApi,
  onLoaded: () => void,
): CanvasImageCache {
  const entries = new Map<string, { bytes: Uint8Array; image: HTMLImageElement; url: string; loaded: boolean }>();
  let disposed = false;

  const resolve: CanvasImageResolver = (attachmentId) => {
    const attachment = attachments.get(attachmentId);
    if (!attachment || attachment.bytes.length === 0) return null;
    const existing = entries.get(attachmentId);
    if (existing && existing.bytes === attachment.bytes) {
      return existing.loaded ? existing.image : null;
    }
    if (existing) URL.revokeObjectURL(existing.url);
    const mediaType = typeof attachment.meta.mediaType === 'string' && attachment.meta.mediaType.trim()
      ? attachment.meta.mediaType.trim()
      : 'image/png';
    const url = URL.createObjectURL(new Blob([Uint8Array.from(attachment.bytes)], { type: mediaType }));
    const image = new Image();
    const entry = { bytes: attachment.bytes, image, url, loaded: false };
    entries.set(attachmentId, entry);
    image.onload = () => {
      if (disposed || entries.get(attachmentId) !== entry) return;
      entry.loaded = true;
      onLoaded();
    };
    image.src = url;
    return null;
  };

  return {
    resolve,
    dispose() {
      disposed = true;
      for (const entry of entries.values()) URL.revokeObjectURL(entry.url);
      entries.clear();
    },
  };
}

// Preloads every image attachment referenced by `drawing` so offscreen PNG and
// PDF exports paint all images synchronously.
export async function loadCanvasImagesForExport(
  drawing: CanvasDrawing,
  attachments: HvyPluginAttachmentsApi,
): Promise<{ resolve: CanvasImageResolver; dispose(): void }> {
  const ids = collectCanvasImageAttachmentIds(drawing);
  const loaded = new Map<string, HTMLImageElement>();
  const urls: string[] = [];

  await Promise.all(ids.map(async (id) => {
    const attachment = attachments.get(id);
    if (!attachment || attachment.bytes.length === 0) return;
    const mediaType = typeof attachment.meta.mediaType === 'string' && attachment.meta.mediaType.trim()
      ? attachment.meta.mediaType.trim()
      : 'image/png';
    const url = URL.createObjectURL(new Blob([Uint8Array.from(attachment.bytes)], { type: mediaType }));
    urls.push(url);
    const image = await decodeImageUrl(url);
    if (image) loaded.set(id, image);
  }));

  return {
    resolve: (id) => loaded.get(id) ?? null,
    dispose: () => urls.forEach((url) => URL.revokeObjectURL(url)),
  };
}

function decodeImageUrl(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export async function decodeCanvasImageFile(file: File): Promise<DecodedCanvasImageFile | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) return null;
  const mediaType = file.type && file.type.startsWith('image/') ? file.type : 'image/png';
  const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
  try {
    const image = await decodeImageUrl(url);
    if (!image || !(image.naturalWidth > 0) || !(image.naturalHeight > 0)) return null;
    return { bytes, mediaType, width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Fits an image centered within the current canvas without upscaling smaller images.
export function fitImageInCanvas(
  imageWidth: number,
  imageHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): { from: CanvasPoint; to: CanvasPoint } {
  const scale = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight, 1);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const left = (canvasWidth - width) / 2;
  const top = (canvasHeight - height) / 2;
  return { from: { x: left, y: top }, to: { x: left + width, y: top + height } };
}

// Clamps a target canvas size to safe canvas bounds while preserving aspect ratio
// when scaling down from images larger than MAX_CANVAS_DIM.
export function resizedCanvasSizeForImage(imageWidth: number, imageHeight: number): { width: number; height: number } {
  let width = imageWidth;
  let height = imageHeight;
  if (width > MAX_CANVAS_DIM || height > MAX_CANVAS_DIM) {
    const scale = Math.min(MAX_CANVAS_DIM / width, MAX_CANVAS_DIM / height);
    width *= scale;
    height *= scale;
  }
  return {
    width: Math.min(MAX_CANVAS_DIM, Math.max(MIN_CANVAS_DIM, Math.round(width))),
    height: Math.min(MAX_CANVAS_DIM, Math.max(MIN_CANVAS_DIM, Math.round(height))),
  };
}

export interface CanvasImagePlacementModalOptions {
  invoker: HTMLElement;
  imageWidth: number;
  imageHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  onChoose(choice: 'fit' | 'resize'): void;
}

// Asks whether to fit the incoming image to the current artboard or resize the
// artboard to match the image, showing the exact before → after canvas dimensions.
export function openCanvasImagePlacementModal(options: CanvasImagePlacementModalOptions): void {
  const resized = resizedCanvasSizeForImage(options.imageWidth, options.imageHeight);
  const summary = document.createElement('p');
  summary.className = 'hvy-canvas-image-placement-summary';
  summary.textContent = `Image is ${Math.round(options.imageWidth)} × ${Math.round(options.imageHeight)} px. Current canvas is ${Math.round(options.canvasWidth)} × ${Math.round(options.canvasHeight)} px.`;

  const resizeNote = document.createElement('div');
  resizeNote.className = 'hvy-canvas-image-resize-preview';
  resizeNote.textContent = `Resize canvas: ${Math.round(options.canvasWidth)} × ${Math.round(options.canvasHeight)} px → ${resized.width} × ${resized.height} px`;

  const actions = document.createElement('div');
  actions.className = 'hvy-canvas-modal-actions';

  const fitButton = document.createElement('button');
  fitButton.type = 'button';
  fitButton.className = 'secondary';
  fitButton.textContent = 'Fit to canvas';

  const resizeButton = document.createElement('button');
  resizeButton.type = 'button';
  resizeButton.className = 'ghost';
  resizeButton.textContent = 'Resize canvas';

  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'ghost';
  cancelButton.textContent = 'Cancel';

  actions.append(fitButton, resizeButton, cancelButton);

  const modal = openCanvasModal({
    title: 'Add image to canvas',
    invoker: options.invoker,
    body: [summary, resizeNote, actions],
  });

  fitButton.addEventListener('click', () => {
    modal.dismiss();
    options.onChoose('fit');
  });
  resizeButton.addEventListener('click', () => {
    modal.dismiss();
    options.onChoose('resize');
  });
  cancelButton.addEventListener('click', () => {
    modal.dismiss();
  });
}
