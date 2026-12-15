import { state, getRefreshEditorBlock, getRefreshReaderPanels, getRenderApp } from '../../state';
import { findBlockByIds, getEditorTopLevelBlockId, markActiveEditorBlockAsNew, resolveBlockContext, setActiveEditorBlock } from '../../block-ops';
import { createEmptyBlock, ensureGridItems } from '../../document-factory';
import { createGridItem } from '../../grid-ops';
import { recordHistory } from '../../history';
import { getReusableNameFromSectionKey } from '../../component-defs';
import { syncReusableTemplateForBlock } from '../../reusable';
import { moveItem } from '../../utils';
import { configurePluginBlock } from '../../plugins/plugin-block';
import { openReusableTemplateModalIfNeeded } from './reusable-template';
import { isPdfAllowedComponentInstance, isPdfDocument } from '../../pdf-document-capabilities';
import type { ActionHandler } from './types';

const addGridItem: ActionHandler = ({ actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block || block.schema.lock) {
    return;
  }
  ensureGridItems(block.schema);
  const component = actionButton.dataset.component ?? state.gridAddComponentByBlock[blockId] ?? 'text';
  if (isPdfDocument(state.document) && !isPdfAllowedComponentInstance(component, state.document.meta, actionButton.dataset.pluginId)) {
    return;
  }
  if (openReusableTemplateModalIfNeeded(component, { kind: 'grid', sectionKey, blockId })) {
    return;
  }
  recordHistory();
  const item = createGridItem(block.schema.gridItems.length, block.schema.gridColumns, (c, _s) => createEmptyBlock(c, true));
  item.block = createEmptyBlock(component);
  if (item.block.schema.component === 'plugin' && actionButton.dataset.pluginId) {
    configurePluginBlock(item.block, actionButton.dataset.pluginId);
  }
  block.schema.gridItems.push(item);
  syncReusableTemplateForBlock(sectionKey, block.id);
  setActiveEditorBlock(sectionKey, item.block.id);
  markActiveEditorBlockAsNew(item.block.id);
  getRenderApp()();
};

const removeGridItem: ActionHandler = ({ actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const block = resolveBlockContext(actionButton)?.block ?? null;
  const gridItemId = actionButton.dataset.gridItemId;
  if (!block || !gridItemId) {
    return;
  }
  block.schema.gridItems = block.schema.gridItems.filter((item) => item.id !== gridItemId);
  syncReusableTemplateForBlock(sectionKey, block.id);
  ensureGridItems(block.schema);
  getRenderApp()();
};

const moveGridItem = (direction: -1 | 1): ActionHandler => ({ actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const block = resolveBlockContext(actionButton)?.block ?? null;
  const gridItemId = actionButton.dataset.gridItemId;
  if (!block || !gridItemId) {
    return;
  }
  const currentIndex = block.schema.gridItems.findIndex((item) => item.id === gridItemId);
  if (currentIndex < 0) {
    return;
  }
  const nextIndex = currentIndex + direction;
  if (nextIndex < 0 || nextIndex >= block.schema.gridItems.length) {
    return;
  }
  block.schema.gridItems = moveItem(block.schema.gridItems, currentIndex, nextIndex);
  syncReusableTemplateForBlock(sectionKey, block.id);
  getRenderApp()();
};

const adjustGridColumns: ActionHandler = ({ actionButton }) => {
  const field = actionButton.closest<HTMLElement>('.grid-columns-header-field');
  const input = field?.querySelector<HTMLInputElement>('.grid-columns-input');
  if (!field || !input) {
    return;
  }
  const delta = Number(actionButton.dataset.gridColumnsDelta);
  const minimum = Number(input.min) || 1;
  const maximum = Number(input.max) || 6;
  const current = Number(input.value);
  const next = Math.max(minimum, Math.min(maximum, (Number.isFinite(current) ? current : minimum) + delta));
  input.value = String(next);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
  field.querySelector<HTMLButtonElement>('[data-grid-columns-delta="1"]')?.toggleAttribute('disabled', next >= maximum);
  field.querySelector<HTMLButtonElement>('[data-grid-columns-delta="-1"]')?.toggleAttribute('disabled', next <= minimum);
};

const insertGridRow: ActionHandler = ({ actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = resolveBlockContext(actionButton)?.block ?? findBlockByIds(sectionKey, blockId);
  const isReusableDefinitionEditor = Boolean(getReusableNameFromSectionKey(sectionKey));
  if (!block || (block.schema.lock && !isReusableDefinitionEditor)) {
    return;
  }
  ensureGridItems(block.schema);
  const columns = Math.max(1, Math.min(6, block.schema.gridColumns || 1));
  const rawIndex = Number.parseInt(actionButton.dataset.gridRowInsertIndex ?? '', 10);
  const insertIndex = Number.isFinite(rawIndex)
    ? Math.max(0, Math.min(block.schema.gridItems.length, rawIndex))
    : block.schema.gridItems.length;
  recordHistory();
  const newItems = Array.from({ length: columns }, (_, offset) => {
    const item = createGridItem(insertIndex + offset, columns, (c, _s) => createEmptyBlock(c, true));
    item.block = createEmptyBlock('container', false, state.document.meta);
    return item;
  });
  block.schema.gridItems.splice(insertIndex, 0, ...newItems);
  syncReusableTemplateForBlock(sectionKey, block.id);
  const firstNewBlock = newItems[0]?.block;
  if (firstNewBlock) {
    setActiveEditorBlock(sectionKey, firstNewBlock.id);
  }
  getRefreshReaderPanels()();
  const refreshBlockId = getEditorTopLevelBlockId(sectionKey, block.id);
  if (!getRefreshEditorBlock()(sectionKey, refreshBlockId)) {
    getRenderApp()();
  }
};

export const gridActions: Record<string, ActionHandler> = {
  'add-grid-item': addGridItem,
  'insert-grid-row': insertGridRow,
  'remove-grid-item': removeGridItem,
  'move-grid-item-up': moveGridItem(-1),
  'move-grid-item-down': moveGridItem(1),
  'adjust-grid-columns': adjustGridColumns,
};
