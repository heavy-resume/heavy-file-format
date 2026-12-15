import { getAttachment } from '../../attachments';
import { isPdfDocument } from '../../pdf-document-rules';
import type { VisualDocument } from '../../types';
import { CANVAS_PLUGIN_ID } from '../registry';
import type { HvyPluginAttachmentsApi, HvyPluginAttachmentsCapability } from '../types';
import {
  collectCanvasImageAttachmentIds,
  createCanvasDrawingName,
  createCanvasImageAttachmentId,
  finiteNumber,
  getCanvasDrawingAttachmentId,
  parseCanvasDrawing,
  serializeCanvasDrawing,
  type CanvasDrawing,
  type CanvasTextAlign,
} from './canvas-drawing-format';
import type { CanvasLineStyle, CanvasTool } from './canvas-toolbar';
import type { CanvasView } from './canvas-viewport';

export interface CanvasConfig {
  width: number;
  height: number;
  viewerDrawing: boolean;
  strokeColor: string;
  strokeWidth: number;
  // Name of the drawing attachment; empty until the canvas first saves.
  drawing: string;
  // Editor grid spacing in logical units; 0 hides the grid.
  gridSize: number;
  // Whether the toolbar shows the Download image button. Defaults to true.
  allowDownload: boolean;
}

export const CANVAS_DRAWING_MEDIA_TYPE = 'application/vnd.hvy.canvas+json';

// PDF documents are viewed as their exported PDF, so their canvases are never
// drawable outside the editor (spec §7.13).
export function isCanvasViewerDrawingDisabled(document: Pick<VisualDocument, 'extension'>): boolean {
  return isPdfDocument(document);
}

export function readCanvasConfig(raw: Record<string, unknown>): CanvasConfig {
  return {
    width: Math.round(finiteNumber(raw.width, 800, 100, 4096)),
    height: Math.round(finiteNumber(raw.height, 450, 100, 4096)),
    viewerDrawing: raw.viewerDrawing === true,
    strokeColor: typeof raw.strokeColor === 'string' ? raw.strokeColor.trim() : '',
    strokeWidth: finiteNumber(raw.strokeWidth, 4, 1, 64),
    drawing: typeof raw.drawing === 'string' ? raw.drawing.trim() : '',
    gridSize: Math.round(finiteNumber(raw.gridSize, 20, 0, 400)),
    allowDownload: raw.allowDownload !== false,
  };
}

// A canvas without a drawing name has nothing stored yet.
export function readCanvasDrawingAttachment(attachments: HvyPluginAttachmentsApi, drawingName: string): CanvasDrawing {
  const bytes = drawingName ? attachments.get(getCanvasDrawingAttachmentId(drawingName))?.bytes : null;
  return parseCanvasDrawing(new TextDecoder().decode(bytes ?? new Uint8Array()));
}

// Per-canvas UI state (tool, styles, view, layer choices) kept across plugin
// remounts, so re-rendering the block (for example when it is activated) does
// not reset what the author was doing. Keyed by the editor's mount root (stable
// across re-renders), then by canvas. Saved on every change, because a
// re-render builds the new instance before the old one unmounts.
export interface CanvasUiState {
  tool: CanvasTool;
  fillColor: string | null;
  lastFillColor: string;
  lineStyle: CanvasLineStyle;
  textSize: number;
  textAlign: CanvasTextAlign;
  view: CanvasView;
  viewAutomatic: boolean;
  activeLayerId: string;
  selectedLayerIds: string[];
  expanded: boolean;
}

const canvasUiStates = new WeakMap<object, Map<string, CanvasUiState>>();
// The newest instance per canvas owns its saved state: an older instance still
// tearing down after a re-render must not overwrite it.
const canvasUiStateOwners = new WeakMap<object, Map<string, symbol>>();

function uiStateStore(mountRoot: object): Map<string, CanvasUiState> {
  let store = canvasUiStates.get(mountRoot);
  if (!store) {
    store = new Map();
    canvasUiStates.set(mountRoot, store);
  }
  return store;
}

export function claimCanvasUiState(mountRoot: object, key: string): {
  saved: CanvasUiState | undefined;
  save(state: CanvasUiState): void;
} {
  const owner = Symbol(key);
  let owners = canvasUiStateOwners.get(mountRoot);
  if (!owners) {
    owners = new Map();
    canvasUiStateOwners.set(mountRoot, owners);
  }
  owners.set(key, owner);
  const store = uiStateStore(mountRoot);
  return {
    saved: store.get(key),
    save(state) {
      if (canvasUiStateOwners.get(mountRoot)?.get(key) !== owner) return;
      store.set(key, state);
    },
  };
}

export const canvasPluginAttachments: HvyPluginAttachmentsCapability = {
  collectBlockAttachmentIds(block, document) {
    const drawingName = readCanvasConfig(block.schema.pluginConfig).drawing;
    if (!drawingName) return [];
    const drawingId = getCanvasDrawingAttachmentId(drawingName);
    const attachment = getAttachment(document, drawingId);
    if (!attachment) return [drawingId];
    const drawing = parseCanvasDrawing(new TextDecoder().decode(attachment.bytes));
    return [drawingId, ...collectCanvasImageAttachmentIds(drawing)];
  },
  forkBlockAttachments({ block, document, sourceAttachments, writeAttachment }) {
    const oldDrawingName = readCanvasConfig(block.schema.pluginConfig).drawing;
    const newDrawingName = createCanvasDrawingName();
    block.schema.pluginConfig = { ...block.schema.pluginConfig, drawing: newDrawingName };
    if (!oldDrawingName) return;
    const oldDrawingId = getCanvasDrawingAttachmentId(oldDrawingName);
    const sourceDrawing = sourceAttachments.get(oldDrawingId) ?? getAttachment(document, oldDrawingId);
    if (!sourceDrawing) return;
    const drawing = parseCanvasDrawing(new TextDecoder().decode(sourceDrawing.bytes));
    const remappedImageIds = new Map<string, string>();
    const forkedDrawing: CanvasDrawing = {
      version: 2,
      layers: drawing.layers.map((layer) => ({
        ...layer,
        items: layer.items.map((item) => {
          if (item.kind !== 'image') return item;
          let nextId = remappedImageIds.get(item.attachmentId);
          if (!nextId) {
            nextId = createCanvasImageAttachmentId();
            remappedImageIds.set(item.attachmentId, nextId);
            const sourceImage = sourceAttachments.get(item.attachmentId) ?? getAttachment(document, item.attachmentId);
            if (sourceImage) {
              writeAttachment(nextId, { ...sourceImage.meta }, Uint8Array.from(sourceImage.bytes));
            }
          }
          return { ...item, attachmentId: nextId };
        }),
      })),
    };
    writeAttachment(
      getCanvasDrawingAttachmentId(newDrawingName),
      { plugin: CANVAS_PLUGIN_ID, mediaType: CANVAS_DRAWING_MEDIA_TYPE, ...sourceDrawing.meta },
      new TextEncoder().encode(serializeCanvasDrawing(forkedDrawing)),
    );
    return [oldDrawingId, ...remappedImageIds.keys()];
  },
};
