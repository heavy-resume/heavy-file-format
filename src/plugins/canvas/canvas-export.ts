import { downloadAttachmentFile } from '../../utils';
import type { CanvasDrawing } from './canvas-drawing-format';
import { openCanvasModal } from './canvas-modal';
import { renderCanvasDrawingPngBytes } from './canvas-paint';

export interface CanvasExportModalOptions {
  invoker: HTMLElement;
  drawingName: string;
  drawing: CanvasDrawing;
  width: number;
  height: number;
}

function exportBaseFilename(drawingName: string): string {
  const cleaned = drawingName.trim().replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'canvas';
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
  let downloading = false;

  const dimensions = document.createElement('div');
  dimensions.className = 'hvy-canvas-export-dimensions';

  const downloadButton = document.createElement('button');
  downloadButton.type = 'button';
  downloadButton.className = 'secondary hvy-canvas-export-download';
  downloadButton.textContent = 'Download PNG';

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
    body: [scaleRow, dimensions, downloadButton],
  });

  downloadButton.addEventListener('click', async () => {
    if (downloading) return;
    downloading = true;
    downloadButton.disabled = true;
    try {
      const base = exportBaseFilename(options.drawingName);
      const target = downloadButton.isConnected ? downloadButton : options.invoker;
      const bytes = await renderCanvasDrawingPngBytes(options.drawing, options.width, options.height, scale);
      downloadAttachmentFile(`${base}.png`, bytes, 'image/png', target);
      modal.dismiss();
    } finally {
      downloading = false;
      downloadButton.disabled = false;
    }
  });
}
