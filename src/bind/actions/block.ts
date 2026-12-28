import { state, getRenderApp } from '../../state';
import { blockContainsBlockId, findBlockByIds, resolveBlockContext, setActiveEditorBlock, clearActiveEditorBlock, markActiveEditorBlockAsNew, moveBlockByOffset, removeBlockFromList, findBlockInList, refreshReaderPanelsOutsideActiveEditor } from '../../block-ops';
import { syncSortValuesForDocument } from '../../sort-values';
import { findBlockContainerById, findBlockContainerInList, findSectionByKey, insertBlockAtSectionInsertionBoundary, removeBlockFromSectionRenderSequence } from '../../section-ops';
import { cloneReusableBlock, createEmptyBlock, coerceAlign, getReusableTemplateByName } from '../../document-factory';
import { recordHistory } from '../../history';
import { syncReusableTemplateForBlock, findReusableOwner } from '../../reusable';
import { applyImagePreset, deleteCurrentImageAttachment, deleteUnusedImageAttachment, handleImageUpload, openImageAltTextModal, openImageAttachmentPickerModal, openImageCameraCapture, useExistingImageAttachment } from '../../editor/components/image/image';
import { getImageAttachment } from '../../attachments';
import { configurePluginBlock } from '../../plugins/plugin-block';
import { downloadAttachmentFile, makeId } from '../../utils';
import { openReusableTemplateModalIfNeeded } from './reusable-template';
import { prepareTextFillIn, removeTextFillInMarkers } from '../../text-fill-in';
import { isPdfAllowedComponentInstance, isPdfDocument } from '../../pdf-document-capabilities';
import { capturePaneScroll } from '../../scroll';
import {
  cloneComponentClipboardEntry,
  collectBlockAttachments,
  copyComponentToEditorClipboard,
  installEditorClipboardAttachments,
  installEditorClipboardComponentDefinitions,
  prepareBlockForDocumentPasteWithResult,
} from '../../editor-clipboard';
import { showTransientNotice } from '../../transient-notice';
import { getComponentDefsFromMeta, isReusableDefinitionSectionKey, resolveBaseComponent } from '../../component-defs';
import { openPhvyPasteConfirmationPopover } from '../handlers/phvy-paste-confirmation-popover';
import { emptySectionHeadingLevelToNumber, getEmptySectionHeadingLevel, rememberEmptySectionHeadingLevel } from '../../section-heading-memory';
import { normalizeTextCaption, updateTextCaptionAlign } from '../../caption';
import { decryptComponentInDocument } from '../../encrypted-components';
import type { ActionHandler } from './types';
import type { GridItem, VisualBlock } from '../../editor/types';
import { readSectionInsertionBoundary } from '../../editor/section-insertion';

type ComponentPlacementContainer = 'section' | 'grid' | 'container' | 'component-list' | 'expandable-stub' | 'expandable-content';

const addBlock: ActionHandler = ({ app, actionButton, section }) => {
  const sectionBoundary = readSectionInsertionBoundary(actionButton);
  const insertPlacement = actionButton.dataset.insertPlacement === 'before' || actionButton.dataset.insertPlacement === 'after'
    ? actionButton.dataset.insertPlacement
    : null;
  const targetBlockId = actionButton.dataset.targetBlockId ?? '';
  if (!section || (sectionBoundary && section.lock) || (section.lock && (!insertPlacement || !targetBlockId))) {
    return;
  }
  const component = (actionButton.dataset.component ?? state.addComponentBySection[section.key] ?? 'text').trim() || 'text';
  if (isPdfDocument(state.document) && !isPdfAllowedComponentInstance(component, state.document.meta, actionButton.dataset.pluginId)) {
    return;
  }
  if (openReusableTemplateModalIfNeeded(component, { kind: 'section', sectionKey: section.key })) {
    return;
  }
  const scrollBeforeAdd = typeof app?.querySelector === 'function'
    ? capturePaneScroll(state.paneScroll, app)
    : state.paneScroll;
  const renderAddedBlock = (): void => {
    state.pendingPaneScrollRestore = scrollBeforeAdd;
    getRenderApp()();
  };
  recordHistory();
  const newBlock = createEmptyBlock(component);
  if (component === 'plugin' && actionButton.dataset.pluginId) {
    configurePluginBlock(newBlock, actionButton.dataset.pluginId);
  }
  if (sectionBoundary) {
    if (insertBlockAtSectionInsertionBoundary(section, newBlock, sectionBoundary)) {
      setActiveEditorBlock(section.key, newBlock.id);
      markActiveEditorBlockAsNew(newBlock.id);
      renderAddedBlock();
    }
    return;
  }
  if (insertPlacement && targetBlockId && insertBlockRelativeToTarget(section.blocks, targetBlockId, newBlock, insertPlacement, !section.lock)) {
    setActiveEditorBlock(section.key, newBlock.id);
    markActiveEditorBlockAsNew(newBlock.id);
    renderAddedBlock();
    return;
  }
  if (insertPlacement || targetBlockId) {
    if (section.lock) {
      return;
    }
  }
  section.blocks.push(newBlock);
  setActiveEditorBlock(section.key, newBlock.id);
  markActiveEditorBlockAsNew(newBlock.id);
  renderAddedBlock();
};

const addEmptySectionHeading: ActionHandler = ({ section }) => {
  if (!section || section.lock || section.blocks.length > 0 || section.title.trim().length === 0) {
    return;
  }
  recordHistory();
  const headingLevel = emptySectionHeadingLevelToNumber(rememberEmptySectionHeadingLevel(section.key, getEmptySectionHeadingLevel(section.key)));
  const newBlock = createEmptyBlock('text');
  newBlock.text = `${'#'.repeat(headingLevel)} ${section.title.trim()}`;
  section.blocks.push(newBlock);
  setActiveEditorBlock(section.key, newBlock.id);
  markActiveEditorBlockAsNew(newBlock.id);
  getRenderApp()();
};

const toggleSchema: ActionHandler = ({ actionButton, blockId }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block) {
    return;
  }
  block.schemaMode = !block.schemaMode;
  getRenderApp()();
};

const imagePreset: ActionHandler = ({ actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const preset = actionButton.dataset.imagePreset ?? '';
  applyImagePreset(sectionKey, blockId, preset);
};

const imageUseExisting: ActionHandler = ({ app, actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const attachmentModal = actionButton.closest<HTMLElement>('.image-attachment-modal-root');
  useExistingImageAttachment(sectionKey, blockId, actionButton.dataset.imageFilename ?? '');
  attachmentModal?.remove();
  app.querySelector<HTMLButtonElement>(
    `[data-action="open-image-attachment-modal"][data-section-key="${CSS.escape(sectionKey)}"][data-block-id="${CSS.escape(blockId)}"]`
  )?.focus();
};

const openImageAttachmentModal: ActionHandler = ({ app, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  openImageAttachmentPickerModal(app, sectionKey, blockId);
};

const imageDeleteUnused: ActionHandler = ({ actionButton }) => {
  deleteUnusedImageAttachment(actionButton.dataset.imageFilename ?? '');
};

const imageDeleteCurrent: ActionHandler = ({ actionButton, sectionKey, blockId }) => {
  deleteCurrentImageAttachment(sectionKey, blockId, actionButton.dataset.imageFilename ?? '');
};

const imageTakePhoto: ActionHandler = ({ app, actionButton, blockId }) => {
  if (!blockId) {
    return;
  }
  openImageCameraCapture(app, {
    title: 'Take photo',
    filenamePrefix: 'photo',
    onCapture: (file) => handleImageUpload(actionButton, file),
  });
};

const openImageCaptionModal: ActionHandler = ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = findBlockByIds(sectionKey, blockId);
  if (!block || block.schema.kind !== 'image') {
    return;
  }
  state.captionTextModal = {
    target: { kind: 'image', sectionKey, blockId },
    title: 'Image Caption',
  };
  getRenderApp()();
};

const openImageAltModal: ActionHandler = ({ app, actionButton, sectionKey, blockId }) => {
  if (blockId) {
    openImageAltTextModal(app, sectionKey, blockId, actionButton);
  }
};

const downloadImage: ActionHandler = ({ actionButton }) => {
  const url = actionButton.dataset.imageDownloadUrl ?? '';
  const filename = actionButton.dataset.imageDownloadFilename ?? '';
  if (!filename) {
    return;
  }
  const attachment = getImageAttachment(state.document, filename);
  if (attachment && attachment.bytes.length > 0) {
    const mediaType = typeof attachment.meta.mediaType === 'string' ? attachment.meta.mediaType : 'application/octet-stream';
    downloadAttachmentFile(filename, attachment.bytes, mediaType, actionButton);
    return;
  }
  if (!url) {
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
};

const setBlockAlign: ActionHandler = ({ app, actionButton, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block) {
    return;
  }
  const align = coerceAlign(actionButton.dataset.alignValue ?? 'left');
  const richField = actionButton.dataset.richField ?? 'block-rich';
  if (richField === 'caption-rich') {
    if (block.schema.kind === 'image') {
      block.schema.caption = updateTextCaptionAlign(block.schema.caption, align);
    } else if (state.captionTextModal?.target.kind === 'plugin-config') {
      const key = state.captionTextModal.target.configKey;
      state.captionTextModal.onChange?.(updateTextCaptionAlign(normalizeTextCaption(block.schema.pluginConfig[key]), align));
    } else {
      return;
    }
  } else {
    block.schema.align = align;
  }
  if (richField !== 'caption-rich' || block.schema.kind === 'image') {
    syncReusableTemplateForBlock(sectionKey, block.id);
    if (richField !== 'caption-rich') refreshReaderPanelsOutsideActiveEditor(actionButton);
  }
  const selector = `[data-section-key="${sectionKey}"][data-block-id="${block.id}"][data-field="${richField}"]`;
  const editable = app.querySelector<HTMLElement>(selector);
  if (editable) {
    editable.style.textAlign = align;
    editable.focus();
    const captionPreview = editable.closest('.caption-text-modal')?.querySelector<HTMLElement>('.caption-text-modal-preview .image-caption');
    if (captionPreview) {
      captionPreview.style.textAlign = align;
    }
  }
  actionButton
    .closest('.rich-toolbar')
    ?.querySelectorAll<HTMLButtonElement>('[data-align-value]')
    .forEach((button) => {
      const selected = button.dataset.alignValue === align;
      button.classList.toggle('secondary', selected);
      button.classList.toggle('is-selected', selected);
      button.classList.toggle('ghost', !selected);
    });
};

const setTextFillIn: ActionHandler = ({ actionButton, sectionKey }) => {
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block) {
    return;
  }
  recordHistory(`text:${block.id}:fill-in:set`);
  const prepared = prepareTextFillIn(block.text);
  block.text = prepared.text;
  block.schema.fillIn = true;
  state.activeTextEditorMode = { sectionKey, blockId: block.id, mode: 'fill-in' };
  syncReusableTemplateForBlock(sectionKey, block.id);
  getRenderApp()();
};

const removeTextFillIn: ActionHandler = ({ actionButton, sectionKey }) => {
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block) {
    return;
  }
  recordHistory(`text:${block.id}:fill-in:remove`);
  block.text = removeTextFillInMarkers(block.text);
  block.schema.fillIn = false;
  state.activeTextEditorMode = { sectionKey, blockId: block.id, mode: 'rich' };
  syncReusableTemplateForBlock(sectionKey, block.id);
  getRenderApp()();
};

const addBlockDisplayKey: ActionHandler = ({ actionButton, sectionKey }) => {
  const block = resolveBlockContext(actionButton)?.block ?? null;
  if (!block) {
    return;
  }
  const kind = actionButton.dataset.displayKeyKind === 'group' ? 'group' : 'sort';
  const keyMap = kind === 'group' ? block.schema.groupKeys : block.schema.sortKeys;
  const name = getNextDisplayKeyName(keyMap, kind === 'group' ? 'Grouping Key' : 'Sort Key');
  recordHistory(`display-key:${block.id}:add`);
  keyMap[name] = kind === 'group' ? '' : 0;
  syncReusableTemplateForBlock(sectionKey, block.id);
  getRenderApp()();
};

const removeBlockDisplayKey: ActionHandler = ({ actionButton, sectionKey }) => {
  const block = resolveBlockContext(actionButton)?.block ?? null;
  const name = actionButton.dataset.sortKeyName ?? '';
  const keyMap = actionButton.dataset.displayKeyKind === 'group' ? block?.schema.groupKeys : block?.schema.sortKeys;
  if (!block || !keyMap || !name || !Object.prototype.hasOwnProperty.call(keyMap, name)) {
    return;
  }
  recordHistory(`display-key:${block.id}:remove`);
  delete keyMap[name];
  syncReusableTemplateForBlock(sectionKey, block.id);
  getRenderApp()();
};

const removeBlock: ActionHandler = ({ app, section, sectionKey, blockId, reusableName }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const scrollBeforeDelete = capturePaneScroll(state.paneScroll, app);
  if (reusableName && state.reusableDefinitionEditModal?.kind === 'component') {
    const modal = state.reusableDefinitionEditModal;
    const definition = getComponentDefsFromMeta(state.document.meta)[modal.index];
    const flavor = modal.activeFlavorIndex == null ? null : definition?.flavors?.[modal.activeFlavorIndex] ?? null;
    const template = flavor?.template ?? definition?.template;
    if (definition && template?.id === blockId) {
      if (flavor) {
        flavor.template = undefined;
        flavor.schema = undefined;
      } else {
        definition.template = undefined;
        definition.schema = undefined;
        definition.baseType = 'text';
      }
      clearActiveEditorBlock(blockId);
      getRenderApp()();
      return;
    }
  }
  const rowComponentModal = state.dbTableRowComponentModal;
  if (rowComponentModal?.sectionKey === sectionKey) {
    const activeBlockId = state.activeEditorBlock?.sectionKey === sectionKey
      ? (state.activeEditorBlock?.blockId ?? null)
      : null;
    const removedBlock = activeBlockId ? findBlockByIds(sectionKey, blockId) : null;
    const activeIsAffected = activeBlockId !== null && (
      activeBlockId === blockId ||
      (removedBlock !== null && findBlockInList([removedBlock], activeBlockId) !== null)
    );
    const parentId = activeIsAffected
      ? findBlockContainerInList(rowComponentModal.blocks, blockId, null)?.ownerBlockId ?? null
      : null;
    removeBlockFromList(rowComponentModal.blocks, blockId);
    if (activeIsAffected && activeBlockId) {
      clearActiveEditorBlock(activeBlockId);
    }
    if (parentId && isActiveEditorPathStillOpen(sectionKey, parentId)) {
      setActiveEditorBlock(sectionKey, parentId);
      state.pendingEditorActivation = null;
    }
    state.dbTableRowComponentModal = {
      ...rowComponentModal,
      blocks: [...rowComponentModal.blocks],
      error: null,
    };
    state.pendingPaneScrollRestore = scrollBeforeDelete;
    getRenderApp()();
    return;
  }
  const reusableOwnerId = findReusableOwner(sectionKey, blockId)?.id ?? null;
  const activeBlockId = state.activeEditorBlock?.sectionKey === sectionKey
    ? (state.activeEditorBlock?.blockId ?? null)
    : null;
  const removedBlock = activeBlockId ? findBlockByIds(sectionKey, blockId) : null;
  const activeIsAffected = activeBlockId !== null && (
    activeBlockId === blockId ||
    (removedBlock !== null && findBlockInList([removedBlock], activeBlockId) !== null)
  );
  const parentId = activeIsAffected
    ? findBlockContainerById(state.document.sections, sectionKey, blockId)?.ownerBlockId ?? null
    : null;
  if (section) {
    removeBlockFromList(section.blocks, blockId);
  } else {
    const template = reusableName ? getReusableTemplateByName(reusableName) : null;
    if (template) {
      removeBlockFromList([template], blockId);
    }
  }
  syncReusableTemplateForBlock(sectionKey, reusableOwnerId ?? blockId);
  syncSortValuesForDocument(state.document);
  if (activeIsAffected && activeBlockId) {
    clearActiveEditorBlock(activeBlockId);
  }
  if (parentId && isActiveEditorPathStillOpen(sectionKey, parentId)) {
    setActiveEditorBlock(sectionKey, parentId);
    state.pendingEditorActivation = null;
  }
  state.pendingPaneScrollRestore = scrollBeforeDelete;
  getRenderApp()();
};

function isActiveEditorPathStillOpen(sectionKey: string, blockId: string): boolean {
  return state.activeEditorBlockPath.some((active) => active.sectionKey === sectionKey && active.blockId === blockId);
}

const moveBlock = (offset: -1 | 1): ActionHandler => ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  recordHistory();
  const rowComponentModal = state.dbTableRowComponentModal;
  if (rowComponentModal?.sectionKey === sectionKey) {
    const location = findBlockContainerInList(rowComponentModal.blocks, blockId, null);
    if (!location) {
      return;
    }
    const targetIndex = location.index + offset;
    if (targetIndex < 0 || targetIndex >= location.container.length) {
      return;
    }
    const [movedBlock] = location.container.splice(location.index, 1);
    if (!movedBlock) {
      return;
    }
    location.container.splice(targetIndex, 0, movedBlock);
    state.dbTableRowComponentModal = {
      ...rowComponentModal,
      blocks: [...rowComponentModal.blocks],
    };
    getRenderApp()();
    return;
  }
  if (moveBlockByOffset(sectionKey, blockId, offset)) {
    syncSortValuesForDocument(state.document);
    getRenderApp()();
  }
};

const focusModal: ActionHandler = ({ sectionKey }) => {
  state.modalSectionKey = sectionKey;
  getRenderApp()();
};

const openComponentMeta: ActionHandler = ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  state.componentMetaModal = { sectionKey, blockId };
  getRenderApp()();
};

const openEncryptionModal: ActionHandler = ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = findBlockByIds(sectionKey, blockId);
  if (!block) {
    return;
  }
  state.encryptionModal = { sectionKey, blockId };
  getRenderApp()();
};

const decryptComponent: ActionHandler = ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  void (async () => {
    try {
      recordHistory(`component:${blockId}:decrypt`);
      await decryptComponentInDocument(state.document, sectionKey, blockId, state.encryption ?? null);
      getRenderApp()();
    } catch (error) {
      showTransientNotice(error instanceof Error ? error.message : 'Component could not be decrypted.');
    }
  })();
};

const copyComponent: ActionHandler = ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = findBlockByIds(sectionKey, blockId);
  if (!block) {
    return;
  }
  copyComponentToEditorClipboard(block, collectBlockAttachments(state.document, block), { sourceDocument: state.document });
  state.contextMenu = null;
  getRenderApp()();
};

const copyExpandablePane = (pane: 'stub' | 'content'): ActionHandler => ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  const block = findBlockByIds(sectionKey, blockId);
  if (!block || resolveBaseComponent(block.schema.component) !== 'expandable') {
    return;
  }
  const children = pane === 'stub'
    ? block.schema.expandableStubBlocks.children
    : block.schema.expandableContentBlocks.children;
  const wrapper = createEmptyBlock('container');
  wrapper.schema.containerBlocks = children.map((child) => cloneReusableBlock(child));
  copyComponentToEditorClipboard(wrapper, collectBlockAttachments(state.document, wrapper), {
    unwrapIntoEmptyContainer: true,
    sourceDocument: state.document,
  });
  state.contextMenu = null;
  state.componentPlacement = { mode: 'copy', sectionKey, blockId, source: 'clipboard', sourcePane: pane };
  setActiveEditorBlock(sectionKey, blockId);
  getRenderApp()();
  centerPlacementSourceAfterRender();
};

const startComponentPlacement = (mode: 'move' | 'copy'): ActionHandler => ({ sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  if (mode === 'copy') {
    const block = findBlockByIds(sectionKey, blockId);
    if (block) {
      copyComponentToEditorClipboard(block, collectBlockAttachments(state.document, block), { sourceDocument: state.document });
    }
  }
  state.contextMenu = null;
  state.componentPlacement = { mode, sectionKey, blockId };
  setActiveEditorBlock(sectionKey, blockId);
  getRenderApp()();
  centerPlacementSourceAfterRender();
};

const cancelComponentPlacement: ActionHandler = () => {
  state.componentPlacement = null;
  getRenderApp()();
};

const placeComponent: ActionHandler = ({ app, actionButton, sectionKey, blockId }) => {
  const placement = state.componentPlacement;
  state.contextMenu = null;
  if (!sectionKey) {
    return;
  }
  const targetSection = findSectionByKey(state.document.sections, sectionKey);
  if (!targetSection) {
    return;
  }
  const clipboardEntry = !placement || placement.source === 'clipboard'
    ? cloneComponentClipboardEntry()
    : null;
  const sourceBlock = placement?.source === 'clipboard'
    ? clipboardEntry?.block ?? null
    : placement
      ? findBlockByIds(placement.sectionKey, placement.blockId)
      : clipboardEntry?.block ?? null;
  const unwrapIntoEmptyContainer = clipboardEntry?.unwrapIntoEmptyContainer === true;
  if (!sourceBlock) {
    state.componentPlacement = null;
    getRenderApp()();
    return;
  }
  const targetBlockId = actionButton.dataset.targetBlockId ?? '';
  const targetGridItemId = actionButton.dataset.targetGridItemId ?? '';
  const parentBlockId = actionButton.dataset.parentBlockId ?? '';
  const placementContainer = normalizePlacementContainer(actionButton.dataset.placementContainer);
  if (placementContainer === 'section' && targetSection.lock) {
    return;
  }
  const targetPlacement = actionButton.dataset.placement === 'before' || actionButton.dataset.placement === 'after'
    ? actionButton.dataset.placement
    : 'end';
  const sectionBoundary = placementContainer === 'section' ? readSectionInsertionBoundary(actionButton) : null;
  const gridBlock = placementContainer === 'grid' && parentBlockId ? findBlockByIds(sectionKey, parentBlockId) : null;
  if (placementContainer === 'grid' && (!gridBlock || gridBlock.schema.component !== 'grid')) {
    state.componentPlacement = null;
    getRenderApp()();
    return;
  }
  const targetBlockList = placementContainer === 'section'
    ? targetSection.blocks
    : placementContainer === 'grid'
      ? null
      : getPlacementBlockList(sectionKey, parentBlockId, placementContainer);
  if (placementContainer !== 'grid' && !targetBlockList) {
    state.componentPlacement = null;
    getRenderApp()();
    return;
  }

  if (
    placement &&
    placement.mode === 'move' &&
    placement.sectionKey === sectionKey &&
    (
      targetBlockId === placement.blockId ||
      (sectionBoundary?.beforeKind === 'block' && sectionBoundary.beforeId === placement.blockId) ||
      parentBlockId === placement.blockId ||
      (placementContainer === 'grid' && getGridItemBlockId(sectionKey, parentBlockId, targetGridItemId) === placement.blockId) ||
      (parentBlockId.length > 0 && blockContainsBlockId(sourceBlock, parentBlockId))
    )
  ) {
    state.componentPlacement = null;
    getRenderApp()();
    return;
  }

  const placementMode = placement?.mode ?? 'copy';
  let placedBlock = placementMode === 'copy' ? cloneBlockForPlacement(sourceBlock) : sourceBlock;
  let canUnwrapPlacedBlock = placementMode === 'copy'
    && unwrapIntoEmptyContainer
    && placedBlock.schema.component === 'container'
    && Array.isArray(placedBlock.schema.containerBlocks)
    && placedBlock.schema.containerBlocks.length > 0;
  let activePlacedBlockId = placedBlock.id;
  let syncBlockId = placedBlock.id;
  let placementHistoryRecorded = false;
  const recordPlacementHistory = (): void => {
    if (placementHistoryRecorded) {
      return;
    }
    placementHistoryRecorded = true;
    recordComponentPlacementHistory();
  };
  if (placementMode === 'copy') {
    const prepared = prepareBlockForDocumentPasteWithResult(state.document, placedBlock);
    if (
      prepared.removedCount > 0
      && shouldConfirmReusableDefinitionPhvyPaste(sectionKey, actionButton)
    ) {
      openPhvyPasteConfirmationPopover(
        () => {
          actionButton.dataset.phvyIncompatiblePasteConfirmed = 'true';
          placeComponent({ app, actionButton, sectionKey, blockId, section: targetSection, reusableName: null });
          delete actionButton.dataset.phvyIncompatiblePasteConfirmed;
        },
        () => {
          state.componentPlacement = null;
          getRenderApp()();
        },
        app
      );
      return;
    }
    if (!prepared.block) {
      state.componentPlacement = null;
      if (prepared.removedCount > 0) {
        showTransientNotice('Some components were altered for PHVY compatibility.');
      }
      getRenderApp()();
      return;
    }
    recordPlacementHistory();
    installEditorClipboardComponentDefinitions(state.document);
    installEditorClipboardAttachments(state.document, prepared.block);
    if (prepared.removedCount > 0) {
      showTransientNotice('Some components were altered for PHVY compatibility.');
    }
    placedBlock = prepared.block;
    activePlacedBlockId = placedBlock.id;
    syncBlockId = placedBlock.id;
    canUnwrapPlacedBlock = unwrapIntoEmptyContainer
      && placedBlock.schema.component === 'container'
      && Array.isArray(placedBlock.schema.containerBlocks)
      && placedBlock.schema.containerBlocks.length > 0;
  }

  if (placementMode === 'move') {
    recordPlacementHistory();
    if (!placement || !removeBlockForPlacement(placement.sectionKey, placement.blockId)) {
      state.componentPlacement = null;
      getRenderApp()();
      return;
    }
    syncReusableTemplateForBlock(placement.sectionKey, placement.blockId);
  } else {
    recordPlacementHistory();
  }

  if (placementContainer === 'section' && sectionBoundary) {
    if (!insertBlockAtSectionInsertionBoundary(targetSection, placedBlock, sectionBoundary)) {
      state.componentPlacement = null;
      getRenderApp()();
      return;
    }
  } else if (placementContainer === 'grid') {
    if (!gridBlock) {
      return;
    }
    const insertIndex = getGridPlacementInsertIndex(gridBlock.schema.gridItems, targetPlacement, targetGridItemId);
    gridBlock.schema.gridItems.splice(insertIndex, 0, { id: makeId('griditem'), idGenerated: true, block: placedBlock });
  } else if (targetBlockList) {
    const insertIndex = getPlacementInsertIndex(targetBlockList, targetPlacement, targetBlockId);
    if (
      canUnwrapPlacedBlock
      && targetBlockList.length === 0
      && (placementContainer === 'container' || placementContainer === 'expandable-stub' || placementContainer === 'expandable-content')
    ) {
      targetBlockList.splice(insertIndex, 0, ...placedBlock.schema.containerBlocks);
      activePlacedBlockId = targetBlockList[insertIndex]?.id ?? placedBlock.id;
      syncBlockId = parentBlockId || activePlacedBlockId;
    } else {
      targetBlockList.splice(insertIndex, 0, placedBlock);
    }
  }
  syncReusableTemplateForBlock(sectionKey, syncBlockId);
  syncSortValuesForDocument(state.document);
  state.componentPlacement = null;
  setActiveEditorBlock(sectionKey, activePlacedBlockId);
  state.pendingEditorActivation = null;
  if (placementMode === 'copy') {
    markActiveEditorBlockAsNew(activePlacedBlockId);
  }
  getRenderApp()();
};

function recordComponentPlacementHistory(): void {
  const placement = state.componentPlacement;
  state.componentPlacement = null;
  recordHistory();
  state.componentPlacement = placement;
}

function shouldConfirmReusableDefinitionPhvyPaste(sectionKey: string, actionButton: HTMLElement): boolean {
  if (
    !isPdfDocument(state.document)
    || !state.reusableDefinitionEditModal
    || actionButton.dataset.phvyIncompatiblePasteConfirmed === 'true'
  ) {
    return false;
  }
  return isReusableDefinitionSectionKey(sectionKey);
}

export const blockActions: Record<string, ActionHandler> = {
  'add-block': addBlock,
  'add-empty-section-heading': addEmptySectionHeading,
  'toggle-schema': toggleSchema,
  'image-preset': imagePreset,
  'open-image-attachment-modal': openImageAttachmentModal,
  'image-use-existing': imageUseExisting,
  'image-delete-unused': imageDeleteUnused,
  'image-delete-current': imageDeleteCurrent,
  'image-take-photo': imageTakePhoto,
  'open-image-caption-modal': openImageCaptionModal,
  'open-image-alt-modal': openImageAltModal,
  'download-image': downloadImage,
  'set-block-align': setBlockAlign,
  'set-text-fill-in': setTextFillIn,
  'remove-text-fill-in': removeTextFillIn,
  'add-block-display-key': addBlockDisplayKey,
  'remove-block-display-key': removeBlockDisplayKey,
  'remove-block': removeBlock,
  'move-block-up': moveBlock(-1),
  'move-block-down': moveBlock(1),
  'focus-modal': focusModal,
  'open-component-meta': openComponentMeta,
  'open-encryption-modal': openEncryptionModal,
  'decrypt-component': decryptComponent,
  'copy-component': copyComponent,
  'copy-expandable-stub-pane': copyExpandablePane('stub'),
  'copy-expandable-content-pane': copyExpandablePane('content'),
  'start-component-move': startComponentPlacement('move'),
  'start-component-copy': startComponentPlacement('copy'),
  'cancel-component-placement': cancelComponentPlacement,
  'place-component': placeComponent,
};

function getPlacementInsertIndex(blocks: VisualBlock[], placement: 'before' | 'after' | 'end', targetBlockId: string): number {
  if (placement === 'end' || targetBlockId.length === 0) {
    return blocks.length;
  }
  const targetIndex = blocks.findIndex((block) => block.id === targetBlockId);
  if (targetIndex < 0) {
    return blocks.length;
  }
  return placement === 'before' ? targetIndex : targetIndex + 1;
}

function normalizePlacementContainer(value: string | undefined): ComponentPlacementContainer {
  if (
    value === 'grid'
    || value === 'container'
    || value === 'component-list'
    || value === 'expandable-stub'
    || value === 'expandable-content'
  ) {
    return value;
  }
  return 'section';
}

function getPlacementBlockList(
  sectionKey: string,
  parentBlockId: string,
  placementContainer: Exclude<ComponentPlacementContainer, 'section' | 'grid'>
): VisualBlock[] | null {
  const parentBlock = parentBlockId ? findBlockByIds(sectionKey, parentBlockId) : null;
  if (!parentBlock || parentBlock.schema.lock) {
    return null;
  }
  if (placementContainer === 'container') {
    return parentBlock.schema.containerBlocks;
  }
  if (placementContainer === 'component-list') {
    return parentBlock.schema.componentListBlocks;
  }
  if (placementContainer === 'expandable-stub') {
    return parentBlock.schema.expandableStubBlocks.lock ? null : parentBlock.schema.expandableStubBlocks.children;
  }
  return parentBlock.schema.expandableContentBlocks.lock ? null : parentBlock.schema.expandableContentBlocks.children;
}

function getGridPlacementInsertIndex(items: GridItem[], placement: 'before' | 'after' | 'end', targetGridItemId: string): number {
  if (placement === 'end' || targetGridItemId.length === 0) {
    return items.length;
  }
  const targetIndex = items.findIndex((item) => item.id === targetGridItemId);
  if (targetIndex < 0) {
    return items.length;
  }
  return placement === 'before' ? targetIndex : targetIndex + 1;
}

function insertBlockRelativeToTarget(
  blocks: VisualBlock[],
  targetBlockId: string,
  newBlock: VisualBlock,
  placement: 'before' | 'after',
  canInsertInCurrentList = true
): boolean {
  const targetIndex = blocks.findIndex((block) => block.id === targetBlockId);
  if (targetIndex >= 0) {
    if (!canInsertInCurrentList) {
      return false;
    }
    blocks.splice(placement === 'before' ? targetIndex : targetIndex + 1, 0, newBlock);
    return true;
  }
  for (const block of blocks) {
    const blockAllowsChildren = block.schema.lock !== true;
    if (insertBlockRelativeToTarget(block.schema.containerBlocks ?? [], targetBlockId, newBlock, placement, blockAllowsChildren)) {
      return true;
    }
    if (insertBlockRelativeToTarget(block.schema.componentListBlocks ?? [], targetBlockId, newBlock, placement, blockAllowsChildren)) {
      return true;
    }
    if (insertBlockRelativeToTarget(
      block.schema.expandableStubBlocks?.children ?? [],
      targetBlockId,
      newBlock,
      placement,
      blockAllowsChildren && block.schema.expandableStubBlocks?.lock !== true
    )) {
      return true;
    }
    if (insertBlockRelativeToTarget(
      block.schema.expandableContentBlocks?.children ?? [],
      targetBlockId,
      newBlock,
      placement,
      blockAllowsChildren && block.schema.expandableContentBlocks?.lock !== true
    )) {
      return true;
    }
    const gridItems = block.schema.gridItems ?? [];
    const targetGridIndex = gridItems.findIndex((item) => item.block.id === targetBlockId);
    if (targetGridIndex >= 0) {
      if (!blockAllowsChildren) {
        return false;
      }
      gridItems.splice(placement === 'before' ? targetGridIndex : targetGridIndex + 1, 0, {
        id: makeId('griditem'),
        idGenerated: true,
        block: newBlock,
      });
      return true;
    }
    for (const item of gridItems) {
      if (insertBlockInsideBlock(item.block, targetBlockId, newBlock, placement)) {
        return true;
      }
    }
  }
  return false;
}

function insertBlockInsideBlock(
  block: VisualBlock,
  targetBlockId: string,
  newBlock: VisualBlock,
  placement: 'before' | 'after'
): boolean {
  const blockAllowsChildren = block.schema.lock !== true;
  return insertBlockRelativeToTarget(block.schema.containerBlocks ?? [], targetBlockId, newBlock, placement, blockAllowsChildren)
    || insertBlockRelativeToTarget(block.schema.componentListBlocks ?? [], targetBlockId, newBlock, placement, blockAllowsChildren)
    || insertBlockRelativeToTarget(
      block.schema.expandableStubBlocks?.children ?? [],
      targetBlockId,
      newBlock,
      placement,
      blockAllowsChildren && block.schema.expandableStubBlocks?.lock !== true
    )
    || insertBlockRelativeToTarget(
      block.schema.expandableContentBlocks?.children ?? [],
      targetBlockId,
      newBlock,
      placement,
      blockAllowsChildren && block.schema.expandableContentBlocks?.lock !== true
    )
    || (block.schema.gridItems ?? []).some((item) => insertBlockInsideBlock(item.block, targetBlockId, newBlock, placement));
}

function getGridItemBlockId(sectionKey: string, gridBlockId: string, gridItemId: string): string | null {
  const gridBlock = gridBlockId ? findBlockByIds(sectionKey, gridBlockId) : null;
  const item = gridBlock?.schema.gridItems?.find((candidate) => candidate.id === gridItemId);
  return item?.block.id ?? null;
}

function removeBlockForPlacement(sectionKey: string, blockId: string): boolean {
  const section = findSectionByKey(state.document.sections, sectionKey);
  if (!section) return false;
  return removeBlockFromSectionRenderSequence(section, blockId)
    || removeBlockForPlacementFromList(section.blocks, blockId);
}

function removeBlockForPlacementFromList(blocks: VisualBlock[], blockId: string): boolean {
  const index = blocks.findIndex((block) => block.id === blockId);
  if (index >= 0) {
    blocks.splice(index, 1);
    return true;
  }
  for (const block of blocks) {
    if (removeBlockForPlacementFromList(block.schema.containerBlocks ?? [], blockId)) {
      return true;
    }
    if (removeBlockForPlacementFromList(block.schema.componentListBlocks ?? [], blockId)) {
      return true;
    }
    if (removeBlockForPlacementFromList(block.schema.expandableStubBlocks?.children ?? [], blockId)) {
      return true;
    }
    if (removeBlockForPlacementFromList(block.schema.expandableContentBlocks?.children ?? [], blockId)) {
      return true;
    }
    const gridItems = block.schema.gridItems ?? [];
    const gridItemIndex = gridItems.findIndex((item) => item.block.id === blockId);
    if (gridItemIndex >= 0) {
      gridItems.splice(gridItemIndex, 1);
      return true;
    }
    for (const item of gridItems) {
      if (removeBlockForPlacementFromList([item.block], blockId)) {
        return true;
      }
    }
  }
  return false;
}

function cloneBlockForPlacement(block: VisualBlock): VisualBlock {
  const clone = JSON.parse(JSON.stringify(block)) as VisualBlock;
  reassignBlockIds(clone);
  return clone;
}

function reassignBlockIds(block: VisualBlock): void {
  block.id = makeId('block');
  block.schema.id = '';
  (block.schema.containerBlocks ?? []).forEach(reassignBlockIds);
  (block.schema.componentListBlocks ?? []).forEach(reassignBlockIds);
  (block.schema.expandableStubBlocks?.children ?? []).forEach(reassignBlockIds);
  (block.schema.expandableContentBlocks?.children ?? []).forEach(reassignBlockIds);
  (block.schema.gridItems ?? []).forEach((item) => {
    item.id = makeId('griditem');
    item.idGenerated = true;
    reassignBlockIds(item.block);
  });
}

function getNextDisplayKeyName(keyMap: Record<string, unknown>, baseName: string): string {
  if (!Object.prototype.hasOwnProperty.call(keyMap, baseName)) {
    return baseName;
  }
  let index = 2;
  while (Object.prototype.hasOwnProperty.call(keyMap, `${baseName} ${index}`)) {
    index += 1;
  }
  return `${baseName} ${index}`;
}

function centerPlacementSourceAfterRender(): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.editor-block.is-placement-source')?.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: 'smooth',
      });
    });
  });
}
