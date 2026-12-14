import { downloadAttachmentFile } from '../../utils';
import type { HvyPluginAttachmentsApi } from '../types';
import type { CanvasDrawing } from './canvas-drawing-format';
import { loadCanvasImagesForExport } from './canvas-images';
import { openCanvasModal } from './canvas-modal';
import { renderCanvasDrawingPngBytes } from './canvas-paint';

export interface CanvasExportModalOptions {
  invoker: HTMLElement;
  drawingName: string;
  drawing: CanvasDrawing;
  attachments: HvyPluginAttachmentsApi;
  width: number;
  height: number;
  onSaveImageAttachment?(filename: string, bytes: Uint8Array): void;
}

export function normalizeCanvasExportFilename(input: string, fallback: string): string {
  const cleaned = input.trim().replace(/\.png$/i, '').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '');
  const base = cleaned || fallback.trim().replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'canvas';
  return `${base}.png`;
}

function makeSegmentedOptionRow<T extends string | number>(
  caption: string,
  options: Array<{ value: T; label: string }>,
  initial: T,
  onChange: (value: T) => void,
): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'hvy-canvas-control hvy-canvas-modal-field';
  const label = document.createElement('span');
  label.textContent = caption;
  const segmented = document.createElement('div');
  segmented.className = 'hvy-canvas-segmented hvy-canvas-export-segmented';
  let current = initial;
  const buttons = options.map((option) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost hvy-canvas-segment hvy-canvas-export-choice';
    button.textContent = option.label;
    button.addEventListener('click', () => {
      current = option.value;
      sync();
      onChange(option.value);
    });
    return button;
  });
  const sync = () => {
    buttons.forEach((button, index) => {
      const active = options[index]!.value === current;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  };
  sync();
  segmented.append(...buttons);
  wrapper.append(label, segmented);
  return wrapper;
}

export function openCanvasExportModal(options: CanvasExportModalOptions): void {
  let scale = 2;
  let busy = false;

  const filenameWrapper = document.createElement('label');
  filenameWrapper.className = 'hvy-canvas-control hvy-canvas-modal-field';
  const filenameCaption = document.createElement('span');
  filenameCaption.textContent = 'Filename';
  const filenameInput = document.createElement('input');
  filenameInput.type = 'text';
  filenameInput.className = 'hvy-canvas-export-filename';
  filenameInput.value = normalizeCanvasExportFilename(options.drawingName, 'canvas');
  filenameWrapper.append(filenameCaption, filenameInput);

  const dimensions = document.createElement('div');
  dimensions.className = 'hvy-canvas-export-dimensions';

  const actions = document.createElement('div');
  actions.className = 'hvy-canvas-modal-actions';

  const downloadButton = document.createElement('button');
  downloadButton.type = 'button';
  downloadButton.className = 'secondary hvy-canvas-export-download';
  downloadButton.textContent = 'Download PNG';
  actions.appendChild(downloadButton);

  let saveButton: HTMLButtonElement | null = null;
  if (options.onSaveImageAttachment) {
    saveButton = document.createElement('button');
    saveButton.type = 'button';
    saveButton.className = 'ghost hvy-canvas-export-save';
    saveButton.textContent = 'Save as image attachment';
    actions.appendChild(saveButton);
  }

  const syncDimensions = () => {
    dimensions.textContent = `${Math.round(options.width * scale)} × ${Math.round(options.height * scale)} px`;
  };

  const scaleRow = makeSegmentedOptionRow('Resolution', [
    { value: 1, label: '1x' },
    { value: 2, label: '2x' },
    { value: 3, label: '3x' },
  ], scale, (next) => {
    scale = next;
    syncDimensions();
  });

  syncDimensions();

  const modal = openCanvasModal({
    title: 'Download image',
    invoker: options.invoker,
    body: [filenameWrapper, scaleRow, dimensions, actions],
  });

  const runExport = async (mode: 'download' | 'attachment') => {
    if (busy) return;
    busy = true;
    downloadButton.disabled = true;
    if (saveButton) saveButton.disabled = true;
    const loaded = await loadCanvasImagesForExport(options.drawing, options.attachments);
    try {
      const filename = normalizeCanvasExportFilename(filenameInput.value, options.drawingName);
      const bytes = await renderCanvasDrawingPngBytes(options.drawing, options.width, options.height, scale, loaded.resolve);
      if (mode === 'attachment') {
        options.onSaveImageAttachment?.(filename, bytes);
      } else {
        const target = downloadButton.isConnected ? downloadButton : options.invoker;
        downloadAttachmentFile(filename, bytes, 'image/png', target);
      }
      modal.dismiss();
    } finally {
      loaded.dispose();
      busy = false;
      downloadButton.disabled = false;
      if (saveButton) saveButton.disabled = false;
    }
  };

  downloadButton.addEventListener('click', () => { void runExport('download'); });
  saveButton?.addEventListener('click', () => { void runExport('attachment'); });
}
