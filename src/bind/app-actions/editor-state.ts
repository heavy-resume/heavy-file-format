import { listValueKindForElement, type ListValueKind } from '../../sort-values';
import { state, getRenderApp, getRefreshEditorBlock, getRefreshEditorSection, getRefreshReaderPanels, getRefreshReaderSection } from '../../state';
import { findSectionByKey, isDefaultUntitledSectionTitle } from '../../section-ops';
import { findBlockByIds, getEditorTopLevelBlockId, setActiveEditorBlock, setAiEditorHostBlock, deactivateEditorBlock, cancelEditorBlockEdit, commitInlineTableEdit, hasActiveEditorBlockChanges } from '../../block-ops';
import { splitTextParagraphsOnCommit } from '../../text-paragraph-split';
import { flushPendingInputHistory, recordHistory } from '../../history';
import { saveSessionState } from '../../state-persistence';
import { captureEditorDeactivationAnchor, capturePaneScroll, hasEditorViewportMovedSinceActivation, restoreCapturedEditorDeactivationScrollTop, restoreEditorActivationScrollTop, scrollPendingEditorActivation, scrollPendingEditorDeactivation } from '../../scroll';
import type { AppActionHandler } from './types';
import { buildBlockDescriptionParentTree, buildDescriptionRequest, generateDescription } from '../../descriptions/provider';
import { populateMissingDescriptions } from '../../descriptions/populate';
import { openRemoveConfirmationModal } from '../handlers/remove-confirmation-modal';
import { commitActiveTextFillIn } from '../../text-fill-in-commit';
import { runDocumentEditHooksAfterCommit } from '../../document-edit-hooks';
import { getSortValueDefsForBlock, syncSortValuesForDocument } from '../../sort-values';
import { showInvalidSortValues } from '../../sort-value-validation';

let descriptionPopulateAbortController: AbortController | null = null;

const activateBlock: AppActionHandler = ({ app, event, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  event.stopPropagation();
  const targetElement = event.target as HTMLElement | null;
  const clickedSortValueKey = targetElement?.closest<HTMLElement>('[data-hvy-sort-value="true"]')?.dataset.sortValueKey?.trim() ?? '';
  const textEditorMode = targetElement?.closest('[data-field="text-fill-in-value"]') ? 'fill-in' : 'rich';
  const passiveBlock = targetElement?.closest<HTMLElement>('.editor-block-passive');
  const passiveContent = targetElement?.closest<HTMLElement>('.reader-block') ?? passiveBlock?.querySelector<HTMLElement>('.reader-block');
  const anchor = passiveBlock ? getPassiveTextAnchor(passiveContent, targetElement) : undefined;
  const preferredEditorTarget = capturePreferredEditorActivationTarget(targetElement);
  const aiPlaceholderActivation = state.currentView === 'ai' && Boolean(targetElement?.closest('.editor-passive-empty-text.has-placeholder'));
  state.activeEditorBlockReturnScroll = capturePaneScroll(state.paneScroll, app);
  if (aiPlaceholderActivation) {
    state.aiModeTipDismissed = true;
  }
  setActiveEditorBlock(sectionKey, blockId, { targetOnly: aiPlaceholderActivation, textEditorMode });
  const refreshBlockId = state.activeEditorBlockPath[0]?.blockId ?? blockId;
  if (state.currentView === 'ai') {
    setAiEditorHostBlock(sectionKey, blockId);
  }
  if (state.pendingEditorActivation) {
    state.pendingEditorActivation = {
      ...state.pendingEditorActivation,
      ...(typeof anchor?.top === 'number' ? { anchorTop: anchor.top } : {}),
      passiveHeight: passiveBlock?.getBoundingClientRect().height,
      contentTop: passiveBlock?.querySelector<HTMLElement>('.editor-block-content')?.getBoundingClientRect().top,
      clientX: event.clientX,
      clientY: event.clientY,
      preferTextFocus: true,
      immediateFocus: aiPlaceholderActivation ? true : state.pendingEditorActivation.immediateFocus,
      suppressFocus: clickedSortValueKey ? true : state.pendingEditorActivation.suppressFocus,
      ...(preferredEditorTarget ? { preferredEditorTarget } : {}),
    };
  }
  if (!getRefreshEditorBlock()(sectionKey, refreshBlockId) && !getRefreshEditorSection()(sectionKey)) {
    getRenderApp()();
  } else {
    scrollPendingEditorActivation(app);
  }
  if (clickedSortValueKey) {
    openActivatedEnumSortValue(app, sectionKey, blockId, clickedSortValueKey, targetElement ? listValueKindForElement(targetElement) : 'sort');
  }
};

function capturePreferredEditorActivationTarget(
  targetElement: HTMLElement | null
): NonNullable<typeof state.pendingEditorActivation>['preferredEditorTarget'] | null {
  const tableCell = targetElement?.closest<HTMLTableCellElement>('.reader-table .table-main-row > td');
  const tableRow = tableCell?.closest<HTMLTableRowElement>('.table-main-row');
  const tableBody = tableRow?.parentElement;
  if (tableCell && tableRow && tableBody) {
    const rowIndex = Array.from(tableBody.querySelectorAll<HTMLTableRowElement>(':scope > .table-main-row')).indexOf(tableRow);
    if (rowIndex >= 0) {
      return {
        field: 'table-cell',
        rowIndex,
        cellIndex: tableCell.cellIndex,
      };
    }
  }
  const tableColumn = targetElement?.closest<HTMLTableCellElement>('.reader-table thead > tr > th');
  return tableColumn
    ? {
        field: 'table-column',
        columnIndex: tableColumn.cellIndex,
      }
    : null;
}

function openActivatedEnumSortValue(app: HTMLElement, sectionKey: string, blockId: string, key: string, kind: ListValueKind): void {
  const activeBlock = [...app.querySelectorAll<HTMLElement>('.editor-block[data-active-editor-block="true"]')]
    .find((candidate) => candidate.dataset.sectionKey === sectionKey && candidate.dataset.blockId === blockId);
  const select = [...(activeBlock?.querySelectorAll<HTMLSelectElement>('[data-field="sort-value-enum"]') ?? [])]
    .find((candidate) => candidate.dataset.sortValueKey === key && listValueKindForElement(candidate) === kind);
  if (!select) {
    return;
  }
  select.focus({ preventScroll: true });
  try {
    select.showPicker();
  } catch {
    // Focusing still leaves the enum ready for keyboard interaction when the
    // browser does not permit a programmatically opened native picker.
  }
}

type PassiveTextAnchor = {
  top: number;
  parentTag: string | null;
  parentClass: string | null;
  textPreview: string;
};

function getPassiveTextAnchor(passiveContent: HTMLElement | null | undefined, targetElement: HTMLElement | null): PassiveTextAnchor | undefined {
  if (!passiveContent) {
    return targetElement ? getFirstTextAnchor(targetElement) : undefined;
  }
  if (targetElement && targetElement !== passiveContent && passiveContent.contains(targetElement)) {
    return getFirstTextAnchor(targetElement);
  }
  return getFirstTextAnchor(passiveContent);
}

function getFirstTextAnchor(root: HTMLElement): PassiveTextAnchor | undefined {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? '';
    const firstTextIndex = text.search(/\S/);
    if (firstTextIndex >= 0) {
      const range = document.createRange();
      range.setStart(node, firstTextIndex);
      range.setEnd(node, text.length);
      const rect = range.getClientRects()[0];
      range.detach();
      if (rect) {
        const parent = node.parentElement;
        return {
          top: rect.top,
          parentTag: parent?.tagName.toLowerCase() ?? null,
          parentClass: parent?.className ?? null,
          textPreview: text.slice(firstTextIndex).replace(/\s+/g, ' ').trim().slice(0, 80),
        };
      }
    }
    node = walker.nextNode();
  }
  return undefined;
}

const activateSectionTitle: AppActionHandler = ({ event, sectionKey }) => {
  if (!sectionKey) {
    return;
  }
  event.stopPropagation();
  state.activeEditorSectionTitleKey = sectionKey;
  const section = findSectionByKey(state.document.sections, sectionKey);
  state.clearSectionTitleOnFocusKey = section && isDefaultUntitledSectionTitle(section.title) ? sectionKey : null;
  getRenderApp()();
};

const deactivateBlock: AppActionHandler = ({ app, actionButton, event, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  event.stopPropagation();
  const block = findBlockByIds(sectionKey, blockId);
  const refreshBlockId = getEditorTopLevelBlockId(sectionKey, blockId);
  const editorBlock = actionButton.closest?.<HTMLElement>('.editor-block') ?? null;
  if (block && editorBlock && showInvalidSortValues(editorBlock, getSortValueDefsForBlock(state.document, block), getSortValueDefsForBlock(state.document, block, 'group'))) {
    return;
  }
  const deactivationAnchor = captureEditorDeactivationAnchor(app, sectionKey, blockId, editorBlock);
  commitActiveTextFillIn('deactivate-block');
  commitActiveInlineTableEdit(sectionKey, blockId);
  const richEditor = editorBlock?.querySelector<HTMLElement>('.rich-editor[data-field="block-rich"]') ?? null;
  const splitBlocks = richEditor
    ? splitTextParagraphsOnCommit(state.document, sectionKey, blockId, richEditor)
    : null;
  flushPendingInputHistory();
  const blockChanged = hasActiveEditorBlockChanges(sectionKey, blockId);
  const aiSectionHost = state.aiEditorHostSectionKey;
  const result = deactivateEditorBlock(sectionKey, blockId);
  const sortValuesChanged = state.currentView === 'ai' && (result === 'closed' || result === 'removed')
    ? syncSortValuesForDocument(state.document)
    : false;
  const runsDocumentEditHooks = (result === 'closed' || result === 'removed')
    && (blockChanged || result === 'removed' || sortValuesChanged);
  if (result === 'closed' || result === 'removed') {
    state.pendingEditorDeactivation = deactivationAnchor;
    state.activeEditorBlockReturnScroll = null;
  }
  if (splitBlocks || result === 'removed' || sortValuesChanged) {
    getRefreshReaderPanels()();
  }
  const refreshedEditorSurface = (aiSectionHost === sectionKey
    && state.aiEditorHostSectionKey !== aiSectionHost
    && getRefreshReaderSection()(app, sectionKey))
    || (result !== 'removed' && getRefreshEditorBlock()(sectionKey, refreshBlockId, {
      replacementBlocks: refreshBlockId === blockId ? (splitBlocks ?? undefined) : undefined,
    }))
    || getRefreshEditorSection()(sectionKey);
  if (!refreshedEditorSurface) {
    getRenderApp()();
  } else {
    scrollPendingEditorDeactivation(app);
  }
  if (runsDocumentEditHooks) {
    runDocumentEditHooksAfterCommit(capturePaneScroll(state.paneScroll, app), () => {
      if (deactivationAnchor) {
        restoreCapturedEditorDeactivationScrollTop(app, deactivationAnchor);
      }
    }, sectionKey, { callerRefreshedDocumentChange: true });
  }
  saveSessionState(state);
};

function commitActiveInlineTableEdit(sectionKey: string, blockId: string): void {
  const activeElement = document.activeElement;
  if (!(activeElement instanceof HTMLElement)) {
    return;
  }
  const field = activeElement.dataset.field;
  if (field !== 'table-cell' && field !== 'table-column') {
    return;
  }
  if (activeElement.dataset.sectionKey !== sectionKey || activeElement.dataset.blockId !== blockId) {
    return;
  }
  commitInlineTableEdit(activeElement);
}

const cancelBlockEdit: AppActionHandler = ({ app, actionButton, event, sectionKey, blockId }) => {
  if (!blockId) {
    return;
  }
  event.stopPropagation();
  const refreshBlockId = getEditorTopLevelBlockId(sectionKey, blockId);
  const deactivationAnchor = captureEditorDeactivationAnchor(
    app,
    sectionKey,
    blockId,
    actionButton.closest?.<HTMLElement>('.editor-block') ?? null
  );
  const activationReturnScroll = state.activeEditorBlockReturnScroll;
  const restoreActivationViewport = Boolean(
    activationReturnScroll
    && deactivationAnchor
    && !hasEditorViewportMovedSinceActivation(app, deactivationAnchor)
  );
  const aiSectionHost = state.aiEditorHostSectionKey;
  const refreshAfterCancel = (): void => {
    getRefreshReaderPanels()();
    const refreshedEditorSurface = (aiSectionHost === sectionKey
      && state.aiEditorHostSectionKey !== aiSectionHost
      && getRefreshReaderSection()(app, sectionKey))
      || getRefreshEditorBlock()(sectionKey, refreshBlockId)
      || getRefreshEditorSection()(sectionKey);
    if (!refreshedEditorSurface) {
      getRenderApp()();
      if (restoreActivationViewport && activationReturnScroll && deactivationAnchor) {
        restoreEditorActivationScrollTop(app, deactivationAnchor, activationReturnScroll);
      }
      return;
    }
    state.pendingEditorDeactivation = null;
    if (restoreActivationViewport && activationReturnScroll && deactivationAnchor) {
      restoreEditorActivationScrollTop(app, deactivationAnchor, activationReturnScroll);
    } else if (deactivationAnchor) {
      restoreCapturedEditorDeactivationScrollTop(app, deactivationAnchor);
    }
  };
  const result = cancelEditorBlockEdit(sectionKey, blockId);
  if (result === 'needs-confirmation') {
    openRemoveConfirmationModal(() => {
      const confirmedResult = cancelEditorBlockEdit(sectionKey, blockId, { confirmChangedNewBlock: true });
      if (confirmedResult === 'closed' || confirmedResult === 'removed') {
        state.pendingEditorDeactivation = restoreActivationViewport ? null : deactivationAnchor;
        state.activeEditorBlockReturnScroll = null;
      }
      refreshAfterCancel();
    }, app);
    return;
  }
  if (result === 'closed' || result === 'removed') {
    state.pendingEditorDeactivation = restoreActivationViewport ? null : deactivationAnchor;
    state.activeEditorBlockReturnScroll = null;
  }
  refreshAfterCancel();
};

const toggleEditorExpandable: AppActionHandler = ({ event, sectionKey, blockId }) => {
  if (!sectionKey || !blockId) {
    return;
  }
  event.stopPropagation();
  const block = findBlockByIds(sectionKey, blockId);
  if (!block) {
    return;
  }
  block.schema.expandableExpanded = !block.schema.expandableExpanded;
  getRefreshReaderPanels()();
  getRenderApp()();
};

const toggleExpandableEditorPanel: AppActionHandler = ({ event, actionButton, sectionKey, blockId }) => {
  if (!sectionKey || !blockId) {
    return;
  }
  event.stopPropagation();
  const panel = actionButton.dataset.expandablePanel === 'stub' ? 'stub' : 'expanded';
  const key = `${sectionKey}:${blockId}`;
  const current = state.expandableEditorPanels[key] ?? { stubOpen: false, expandedOpen: false };
  state.expandableEditorPanels[key] = {
    ...current,
    [panel === 'stub' ? 'stubOpen' : 'expandedOpen']: !current[panel === 'stub' ? 'stubOpen' : 'expandedOpen'],
  };
  getRenderApp()();
};

const focusSchemaComponent: AppActionHandler = ({ actionButton, target }) => {
  if (target.closest('select, input, button, textarea, label')) {
    return;
  }
  const select = actionButton.querySelector<HTMLSelectElement>('[data-field="block-component"]');
  select?.focus();
  select?.click();
};

const populateMissingDocumentDescriptions: AppActionHandler = () => {
  void populateMissingDocumentDescriptionsAsync();
};

async function populateMissingDocumentDescriptionsAsync(): Promise<void> {
  if (state.descriptionPopulate?.isRunning) {
    return;
  }
  descriptionPopulateAbortController = new AbortController();
  state.descriptionPopulate = {
    isRunning: true,
    status: 'Generating structural descriptions parent-first...',
    completed: 0,
    total: 0,
    current: 'Preparing descriptions...',
    skippedLeaves: 0,
    lastGenerated: '',
  };
  getRenderApp()();
  try {
    recordHistory('document:descriptions:populate-missing');
    const result = await populateMissingDescriptions(state.document, {
      signal: descriptionPopulateAbortController.signal,
      onProgress: (progress) => {
        state.descriptionPopulate = {
          isRunning: true,
          status: progress.total === 0
            ? 'No missing structural descriptions.'
            : `Generated ${progress.updated} of ${progress.total} structural description${progress.total === 1 ? '' : 's'}.`,
          completed: progress.completed,
          total: progress.total,
          current: progress.current,
          skippedLeaves: progress.skippedLeaves,
          lastGenerated: progress.lastGenerated,
        };
        getRenderApp()();
      },
    });
    descriptionPopulateAbortController = null;
    state.descriptionPopulate = {
      isRunning: false,
      status: result.updated === 0 ? 'No missing descriptions.' : `Generated ${result.updated} missing description${result.updated === 1 ? '' : 's'}.`,
      completed: result.completed,
      total: result.total,
      current: '',
      skippedLeaves: result.skippedLeaves,
      lastGenerated: result.lastGenerated,
    };
    getRefreshReaderPanels()();
    getRenderApp()();
  } catch (error) {
    const aborted = descriptionPopulateAbortController?.signal.aborted || error instanceof DOMException && error.name === 'AbortError';
    descriptionPopulateAbortController = null;
    state.descriptionPopulate = {
      isRunning: false,
      status: aborted
        ? 'Description generation stopped.'
        : error instanceof Error ? `Description generation failed: ${error.message}` : 'Description generation failed.',
      completed: state.descriptionPopulate?.completed ?? 0,
      total: state.descriptionPopulate?.total ?? 0,
      current: '',
      skippedLeaves: state.descriptionPopulate?.skippedLeaves ?? 0,
      lastGenerated: state.descriptionPopulate?.lastGenerated ?? '',
    };
    getRenderApp()();
  }
}

const stopPopulateMissingDescriptions: AppActionHandler = () => {
  descriptionPopulateAbortController?.abort();
};

const generateSectionDescription: AppActionHandler = ({ actionButton, sectionKey }) => {
  void generateSectionDescriptionAsync(actionButton, sectionKey);
};

async function generateSectionDescriptionAsync(actionButton: HTMLElement, sectionKey: string): Promise<void> {
  const section = findSectionByKey(state.document.sections, sectionKey);
  if (!section || section.description.trim()) {
    return;
  }
  setGenerateButtonBusy(actionButton, true);
  try {
    recordHistory(`section:${sectionKey}:description:generate`);
    section.description = await generateDescription(buildDescriptionRequest({
      document: state.document,
      section,
      kind: 'section',
    }));
    getRefreshReaderPanels()();
    updateDescriptionFieldDom(actionButton, section.description);
  } catch (error) {
    setGenerateButtonError(actionButton, error);
  }
}

const generateBlockDescription: AppActionHandler = ({ actionButton, sectionKey, blockId }) => {
  void generateBlockDescriptionAsync(actionButton, sectionKey, blockId);
};

async function generateBlockDescriptionAsync(actionButton: HTMLElement, sectionKey: string, blockId: string): Promise<void> {
  const section = findSectionByKey(state.document.sections, sectionKey);
  const block = findBlockByIds(sectionKey, blockId);
  if (!section || !block || block.schema.description.trim()) {
    return;
  }
  setGenerateButtonBusy(actionButton, true);
  try {
    recordHistory(`block:${blockId}:description:generate`);
    block.schema.description = await generateDescription(buildDescriptionRequest({
      document: state.document,
      section,
      block,
      kind: 'block',
      parentTrail: [section.title],
      parentTree: buildBlockDescriptionParentTree(section, block),
    }));
    getRefreshReaderPanels()();
    updateDescriptionFieldDom(actionButton, block.schema.description);
  } catch (error) {
    setGenerateButtonError(actionButton, error);
  }
}

const generateExpandablePaneDescription: AppActionHandler = ({ actionButton, sectionKey, blockId }) => {
  void generateExpandablePaneDescriptionAsync(actionButton, sectionKey, blockId);
};

async function generateExpandablePaneDescriptionAsync(actionButton: HTMLElement, sectionKey: string, blockId: string): Promise<void> {
  const section = findSectionByKey(state.document.sections, sectionKey);
  const block = findBlockByIds(sectionKey, blockId);
  const pane = actionButton.dataset.expandablePane === 'expanded' ? 'expanded' : 'stub';
  if (!section || !block) {
    return;
  }
  if (pane === 'stub' && block.schema.expandableStubDescription.trim()) {
    return;
  }
  if (pane === 'expanded' && block.schema.expandableContentDescription.trim()) {
    return;
  }
  setGenerateButtonBusy(actionButton, true);
  try {
    recordHistory(`block:${blockId}:expandable-${pane}:description:generate`);
    const description = await generateDescription(buildDescriptionRequest({
      document: state.document,
      section,
      block,
      kind: pane === 'stub' ? 'expandable-stub' : 'expandable-content',
      parentTrail: [section.title],
      parentTree: buildBlockDescriptionParentTree(section, block),
    }));
    if (pane === 'stub') {
      block.schema.expandableStubDescription = description;
    } else {
      block.schema.expandableContentDescription = description;
    }
    getRefreshReaderPanels()();
    updateDescriptionFieldDom(actionButton, description);
  } catch (error) {
    setGenerateButtonError(actionButton, error);
  }
}

function updateDescriptionFieldDom(actionButton: HTMLElement, description: string): void {
  const label = actionButton.closest('label');
  const textarea = label?.querySelector<HTMLTextAreaElement>('textarea');
  if (textarea) {
    textarea.value = description;
  }
  actionButton.remove();
}

function setGenerateButtonBusy(actionButton: HTMLElement, busy: boolean): void {
  actionButton.toggleAttribute('disabled', busy);
  actionButton.textContent = busy ? 'Generating...' : 'Generate';
  actionButton.removeAttribute('title');
}

function setGenerateButtonError(actionButton: HTMLElement, error: unknown): void {
  actionButton.toggleAttribute('disabled', false);
  actionButton.textContent = 'Generate failed';
  actionButton.title = error instanceof Error ? error.message : 'Description generation failed.';
}

export const editorStateActions: Record<string, AppActionHandler> = {
  'activate-block': activateBlock,
  'activate-section-title': activateSectionTitle,
  'deactivate-block': deactivateBlock,
  'cancel-block-edit': cancelBlockEdit,
  'toggle-editor-expandable': toggleEditorExpandable,
  'toggle-expandable-editor-panel': toggleExpandableEditorPanel,
  'focus-schema-component': focusSchemaComponent,
  'populate-missing-descriptions': populateMissingDocumentDescriptions,
  'stop-populate-missing-descriptions': stopPopulateMissingDescriptions,
  'generate-section-description': generateSectionDescription,
  'generate-block-description': generateBlockDescription,
  'generate-expandable-pane-description': generateExpandablePaneDescription,
};
