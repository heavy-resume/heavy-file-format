import { EXPANDABLE_MODAL_HOST_ID } from './editor/components/expandable/expandable-modal';
import type { ReaderExpandableModalEntry } from './types';
import type { VisualBlock, VisualSection } from './editor/types';
import { state, getActiveStateRuntime, runWithStateRuntime } from './state';
import { getSectionId } from './section-ops';
import { resolveBaseComponent } from './component-defs';
import { createBlankDocument } from './document-factory';
import { getRefreshReaderBlock, getRefreshReaderPanels, getRefreshReaderSection, getRenderApp, type ReaderPanelRefreshSurface } from './state';
import { clearChatConversation } from './chat/chat';
import { serializeDocument } from './serialization';
import { getElementCssZoom, getLocalBoundingClientRect } from './css-zoom';
import { saveSessionState } from './state-persistence';
import { createDefaultSearchState } from './search/state';
import { restoreVirtualizedBlock, restoreVirtualizedSection } from './section-virtualizer';
import type { VisualDocument } from './types';
import { resetReferenceDocumentDirtyBaseline } from './reference-document-dirty';
import { setCurrentSearchMatch } from './search/current-match';
import { endScriptingSession } from './plugins/scripting/scripting-session';

const READER_SECTION_EXPANDED_STATE_PREFIX = 'reader-section-expanded:';

function getReaderSectionExpanded(section: VisualSection): boolean {
  return state.readerContainerState[`${READER_SECTION_EXPANDED_STATE_PREFIX}${section.key}`] ?? section.expanded;
}

function setReaderSectionExpanded(section: VisualSection, expanded: boolean): void {
  const key = `${READER_SECTION_EXPANDED_STATE_PREFIX}${section.key}`;
  if (expanded === section.expanded) {
    delete state.readerContainerState[key];
    return;
  }
  state.readerContainerState[key] = expanded;
}

export function getReaderSectionExpandedOverride(
  section: VisualSection,
  readerContainerState: Record<string, boolean> = state.readerContainerState,
): boolean | undefined {
  return readerContainerState[`${READER_SECTION_EXPANDED_STATE_PREFIX}${section.key}`];
}

/**
 * Directly update the sidebar open/closed state on the DOM without a full re-render,
 * so CSS transitions play. Also keeps `state.viewerSidebarOpen` in sync.
 */
export function setSidebarOpen(app: HTMLElement, open: boolean): void {
  state.viewerSidebarOpen = open;
  const shell = app.querySelector<HTMLElement>('.viewer-shell');
  if (!shell) {
    return;
  }
  shell.classList.toggle('is-sidebar-open', open);
  shell.classList.toggle('is-sidebar-closed', !open);
  const tab = shell.querySelector<HTMLButtonElement>('.viewer-sidebar-tab');
  if (tab) {
    tab.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  window.dispatchEvent(new CustomEvent('hvy:viewer-sidebar-open-changed'));
}

export function setEditorSidebarOpen(app: HTMLElement, open: boolean): void {
  state.editorSidebarOpen = open;
  const shell = app.querySelector<HTMLElement>('.editor-shell');
  if (!shell) {
    return;
  }
  shell.classList.toggle('is-sidebar-open', open);
  shell.classList.toggle('is-sidebar-closed', !open);
  const tab = shell.querySelector<HTMLButtonElement>('.editor-sidebar-tab');
  if (tab) {
    tab.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

export function closeActiveSidebar(app: HTMLElement): boolean {
  if (state.currentView === 'editor') {
    if (!state.editorSidebarOpen) {
      return false;
    }
    setEditorSidebarOpen(app, false);
    return true;
  }
  if (!state.viewerSidebarOpen) {
    return false;
  }
  setSidebarOpen(app, false);
  return true;
}

export function navigateToSection(sectionId: string, app: HTMLElement): void {
  if (!sectionId) {
    return;
  }
  navigateToReaderTarget({ targetId: sectionId }, app);
}

export function navigateToReaderTarget(
  target: { targetId?: string; sectionKey?: string; blockId?: string; matchText?: string; matchOrdinal?: number },
  app: HTMLElement,
  onRevealed?: (error?: Error) => void,
  signal?: AbortSignal
): void {
  if (signal?.aborted) return;
  const targetId = target.targetId?.trim() ?? '';
  if (!targetId && !target.sectionKey && !target.blockId) {
    return;
  }
  closeModal();

  let requiresFullRender = false;

  if (state.currentView === 'editor') {
    state.currentView = 'viewer';
    requiresFullRender = true;
  }

  if (targetId === 'readerNav' || targetId === 'navigation') {
    if (requiresFullRender) {
      state.viewerSidebarOpen = true;
      getRenderApp()();
    } else {
      setSidebarOpen(app, true);
    }
    return;
  }

  const sectionByIdRes = targetId ? expandSectionPathById(state.document.sections, targetId) : emptyExpandResult();
  const blockBySchemaRes = targetId ? expandBlockPathBySchemaId(state.document.sections, targetId) : emptyExpandResult();
  const sectionByKeyRes = target.sectionKey ? expandSectionPathByKey(state.document.sections, target.sectionKey) : emptyExpandResult();
  const blockByBlockIdRes = target.blockId
    ? expandBlockPathByBlockId(state.document.sections, target.blockId, target.sectionKey)
    : emptyExpandResult();

  const loc =
    sectionByIdRes.found ? sectionByIdRes.location
    : blockBySchemaRes.found ? blockBySchemaRes.location
    : blockByBlockIdRes.found ? blockByBlockIdRes.location
    : sectionByKeyRes.found ? sectionByKeyRes.location
    : null;
  const expandChanged = sectionByIdRes.changed || blockBySchemaRes.changed || sectionByKeyRes.changed || blockByBlockIdRes.changed;
  const expandableModalsChanged = loc !== null && setNavigationExpandableModals(
    blockBySchemaRes.found ? blockBySchemaRes.expandableModals : blockByBlockIdRes.expandableModals
  );

  if (loc === 'sidebar' && !state.viewerSidebarOpen) {
    if (requiresFullRender) {
      state.viewerSidebarOpen = true;
    } else {
      setSidebarOpen(app, true);
    }
  } else if (loc === 'main' && state.viewerSidebarOpen) {
    if (requiresFullRender) {
      state.viewerSidebarOpen = false;
    } else {
      setSidebarOpen(app, false);
    }
  }

  // Only refresh when expand state actually changed. Staying in viewer mode can
  // update reader/sidebar panels without rebuilding the entire app shell.
  if (requiresFullRender) {
    getRenderApp()();
  } else if (expandChanged) {
    const surface: ReaderPanelRefreshSurface = loc === 'sidebar' ? 'sidebar' : loc === 'main' ? 'reader' : 'all';
    getRefreshReaderPanels()({ runVisibilityScripts: false, surface });
  }
  if (!requiresFullRender && expandableModalsChanged) {
    getRefreshReaderPanels()({ surface: 'expandable-modals' });
  }

  requestTargetHighlight(app, target, {
    sectionFound: sectionByIdRes.found || sectionByKeyRes.found,
    blockFound: blockBySchemaRes.found || blockByBlockIdRes.found,
    sectionKey:
      sectionByIdRes.sectionKey
      ?? blockBySchemaRes.sectionKey
      ?? blockByBlockIdRes.sectionKey
      ?? sectionByKeyRes.sectionKey
      ?? target.sectionKey,
  }, 0, onRevealed, signal);
}

export function getReaderTargetIds(app: HTMLElement): string[] {
  return [...app.querySelectorAll<HTMLElement>('#readerDocument [id], #readerSidebarSections [id]')].map((element) => element.id);
}

function requestTargetHighlight(
  app: HTMLElement,
  target: { targetId?: string; sectionKey?: string; blockId?: string; matchText?: string; matchOrdinal?: number },
  context: { sectionFound: boolean; blockFound: boolean; sectionKey?: string },
  attempt = 0,
  onRevealed?: (error?: Error) => void,
  signal?: AbortSignal
): void {
  const runtime = getActiveStateRuntime();
  const run = () => runWithStateRuntime(runtime, () => {
    if (signal?.aborted) return;
    if (context.sectionKey) {
      const placeholder = app.querySelector<HTMLElement>(
        `.hvy-section-virtual-placeholder[data-hvy-virtual-kind="reader"][data-section-key="${CSS.escape(context.sectionKey)}"]`
      );
      if (placeholder && !getRefreshReaderSection()(app, context.sectionKey, { runVisibilityScripts: false })) {
        restoreVirtualizedSection(app, context.sectionKey);
      }
      if (target.blockId) {
        const directBlockPlaceholder = app.querySelector<HTMLElement>(
          `.hvy-section-virtual-placeholder[data-hvy-virtual-kind="reader-block"][data-section-key="${CSS.escape(context.sectionKey)}"][data-block-id="${CSS.escape(target.blockId)}"]`
        );
        const rangeBlockPlaceholder = Array.from(app.querySelectorAll<HTMLElement>(
          `.hvy-section-virtual-placeholder[data-hvy-virtual-kind="reader-block-range"][data-section-key="${CSS.escape(context.sectionKey)}"]`
        )).find((candidate) => candidate.dataset.blockIds?.split(' ').includes(target.blockId ?? ''));
        const refreshedDirectBlock = directBlockPlaceholder
          ? getRefreshReaderBlock()(app, context.sectionKey, target.blockId, { runVisibilityScripts: false })
          : false;
        if ((directBlockPlaceholder || rangeBlockPlaceholder) && !refreshedDirectBlock) {
          restoreVirtualizedBlock(app, context.sectionKey, target.blockId);
        }
      }
    }
    const element = findReaderTargetElement(app, target, Boolean(onRevealed));
    if (!element) {
      if (attempt < 3) {
        requestTargetHighlight(app, target, context, attempt + 1, onRevealed, signal);
        return;
      }
      onRevealed?.(new Error('Unable to reveal the requested document target.'));
      console.error('[hvy:navigation] Unable to find reader target for internal link.', {
        targetId: target.targetId ?? '',
        sectionKey: target.sectionKey ?? '',
        blockId: target.blockId ?? '',
        sectionFound: context.sectionFound,
        blockFound: context.blockFound,
        availableReaderIds: getReaderTargetIds(app),
      });
      return;
    }

    alignSidebarToResolvedTarget(app, element);
    const wantsSearchMarker = state.search.submittedQuery.trim().length > 0 && Boolean(target.matchText?.trim());
    const marker = findSearchMarkerInTarget(element, target.matchText, target.matchOrdinal);
    if (wantsSearchMarker && !marker && attempt < 8) {
      requestTargetHighlight(app, target, context, attempt + 1, onRevealed, signal);
      return;
    }

    const scrollTarget = marker ?? element;
    setCurrentSearchMatch(app, marker);
    if (!marker) {
      element.classList.add('is-temp-highlighted');
    }
    revealReaderAncestors(scrollTarget);
    scrollReaderTargetIntoView(scrollTarget, onRevealed, signal);
    if (!marker) {
      window.setTimeout(() => {
        element.classList.remove('is-temp-highlighted');
      }, 1400);
    }
  });
  if (attempt === 0) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(run);
    });
    return;
  }
  window.setTimeout(run, 60);
}

function alignSidebarToResolvedTarget(app: HTMLElement, element: HTMLElement): void {
  if (state.currentView !== 'viewer') {
    return;
  }
  if (element.closest('#readerSidebarSections')) {
    if (!state.viewerSidebarOpen) {
      setSidebarOpen(app, true);
    }
    return;
  }
  if (element.closest('#readerDocument') && state.viewerSidebarOpen) {
    setSidebarOpen(app, false);
  }
}

function scrollReaderTargetIntoView(target: HTMLElement, onRevealed?: (error?: Error) => void, signal?: AbortSignal): void {
  const scroll = () => {
    const container = findScrollableReaderAncestor(target);
    if (container) {
      const targetRect = target.getBoundingClientRect();
      if (container === document.scrollingElement || container === document.documentElement || container === document.body) {
        window.scrollTo({
          top: Math.max(0, window.scrollY + targetRect.top - window.innerHeight / 2),
          behavior: onRevealed ? 'instant' : 'smooth',
        });
        return;
      }
      const zoom = getElementCssZoom(container);
      const localTargetRect = getLocalBoundingClientRect(target, zoom);
      const containerRect = getLocalBoundingClientRect(container, zoom);
      const containerCenter = containerRect.top + containerRect.height / 2;
      container.scrollTo({
        top: Math.max(0, container.scrollTop + localTargetRect.top - containerCenter),
        behavior: onRevealed ? 'instant' : 'smooth',
      });
      return;
    }
    const targetRect = target.getBoundingClientRect();
    window.scrollTo({
      top: Math.max(0, window.scrollY + targetRect.top - window.innerHeight / 2),
      behavior: onRevealed ? 'instant' : 'smooth',
    });
  };
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (signal?.aborted) return;
      scroll();
      onRevealed?.();
    });
  });
}

function revealReaderAncestors(target: HTMLElement): void {
  let ancestor = target.parentElement;
  while (ancestor) {
    if (!ancestor.classList.contains('is-collapsed-preview')) {
      ancestor = ancestor.parentElement;
      continue;
    }
    const containerKey = ancestor.dataset.containerKey;
    if (containerKey) {
      state.readerContainerState[containerKey] = true;
    }
    const viewCollapseKey = ancestor.dataset.readerViewCollapseKey;
    if (viewCollapseKey) {
      state.readerContainerState[viewCollapseKey] = true;
    }
    ancestor.classList.remove('is-collapsed-preview');
    ancestor.classList.add('is-expanded');
    ancestor.setAttribute('aria-expanded', 'true');
    ancestor.querySelector<HTMLElement>('.reader-section-preview')?.classList.remove('reader-section-preview');
    ancestor.querySelectorAll<HTMLElement>('[aria-expanded="false"]').forEach((child) => {
      if (child.dataset.containerKey === containerKey || child.dataset.readerViewCollapseKey === viewCollapseKey) {
        child.setAttribute('aria-expanded', 'true');
      }
    });
    ancestor = ancestor.parentElement;
  }
}

function findScrollableReaderAncestor(target: HTMLElement): HTMLElement | null {
  let element = target.parentElement;
  while (element) {
    const style = window.getComputedStyle(element);
    const canScroll = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight;
    if (canScroll) {
      return element;
    }
    element = element.parentElement;
  }
  return null;
}

function findReaderTargetElement(app: HTMLElement, target: { targetId?: string; sectionKey?: string; blockId?: string }, requireBlock = false): HTMLElement | null {
  const targetId = target.targetId?.trim() ?? '';
  const surfaces = getReaderSurfaces(app);
  if (target.sectionKey && target.blockId) {
    const blockSelector = `[data-section-key="${CSS.escape(target.sectionKey)}"][data-block-id="${CSS.escape(target.blockId)}"]`;
    const byBlock = surfaces.map((surface) => surface.querySelector<HTMLElement>(blockSelector)).find(Boolean) ?? null;
    if (byBlock) {
      return byBlock;
    }
  }
  if (targetId) {
    const idSelector = `#${CSS.escape(targetId)}`;
    const byId = surfaces.map((surface) => surface.querySelector<HTMLElement>(idSelector)).find(Boolean) ?? null;
    if (byId) {
      return byId;
    }
  }
  if (requireBlock && target.blockId) return null;
  if (target.sectionKey) {
    const selector = `[data-section-key="${CSS.escape(target.sectionKey)}"]`;
    if (selector) {
      return surfaces.map((surface) => surface.querySelector<HTMLElement>(selector)).find(Boolean) ?? app.querySelector<HTMLElement>(selector);
    }
  }
  return null;
}

function getReaderSurfaces(app: HTMLElement): HTMLElement[] {
  return [
    app.querySelector<HTMLElement>(`#${EXPANDABLE_MODAL_HOST_ID}`),
    app.querySelector<HTMLElement>('#readerDocument'),
    app.querySelector<HTMLElement>('#readerSidebarSections'),
    app.querySelector<HTMLElement>('#aiReaderDocument'),
    app.querySelector<HTMLElement>('#aiSidebarSections'),
  ].filter((surface): surface is HTMLElement => Boolean(surface));
}

function findSearchMarkerInTarget(element: HTMLElement, matchText?: string, matchOrdinal = 0): HTMLElement | null {
  const markers = [...element.querySelectorAll<HTMLElement>('.search-match-marker')];
  if (markers.length === 0) {
    return null;
  }
  const normalized = matchText?.trim().toLocaleLowerCase();
  if (!normalized) {
    return markers[matchOrdinal] ?? markers[0] ?? null;
  }
  const matchingMarkers = markers.filter((marker) => marker.textContent?.trim().toLocaleLowerCase() === normalized);
  return matchingMarkers[matchOrdinal] ?? matchingMarkers[0] ?? markers[0] ?? null;
}

interface BlockExpandResult {
  found: boolean;
  changed: boolean;
  expandableModals: ReaderExpandableModalEntry[];
}

interface ExpandResult {
  found: boolean;
  changed: boolean;
  location: VisualSection['location'] | null;
  sectionKey: string | null;
  expandableModals: ReaderExpandableModalEntry[];
}

export function expandSectionPathById(sections: VisualSection[], sectionId: string): ExpandResult {
  for (const section of sections) {
    if (getSectionId(section) === sectionId) {
      const changed = !getReaderSectionExpanded(section);
      setReaderSectionExpanded(section, true);
      return { found: true, changed, location: section.location, sectionKey: section.key, expandableModals: [] };
    }
  }
  return emptyExpandResult();
}

export function expandSectionPathByKey(sections: VisualSection[], sectionKey: string): ExpandResult {
  for (const section of sections) {
    if (section.key === sectionKey) {
      const changed = !getReaderSectionExpanded(section);
      setReaderSectionExpanded(section, true);
      return { found: true, changed, location: section.location, sectionKey: section.key, expandableModals: [] };
    }
  }
  return emptyExpandResult();
}

export function expandBlockPathBySchemaId(sections: VisualSection[], schemaId: string): ExpandResult {
  for (const section of sections) {
    const blockRes = expandBlockPathInList(section.blocks, schemaId, section.key);
    if (blockRes.found) {
      const changed = blockRes.changed || !getReaderSectionExpanded(section);
      setReaderSectionExpanded(section, true);
      return { found: true, changed, location: section.location, sectionKey: section.key, expandableModals: blockRes.expandableModals };
    }
  }
  return emptyExpandResult();
}

export function expandBlockPathByBlockId(sections: VisualSection[], blockId: string, sectionKey?: string): ExpandResult {
  for (const section of sections) {
    if (sectionKey && section.key !== sectionKey && !sectionContainsBlock(section, blockId)) {
      continue;
    }
    const blockRes = expandBlockPathInList(section.blocks, blockId, section.key, 'block-id');
    if (blockRes.found) {
      const changed = blockRes.changed || !getReaderSectionExpanded(section);
      setReaderSectionExpanded(section, true);
      return { found: true, changed, location: section.location, sectionKey: section.key, expandableModals: blockRes.expandableModals };
    }
  }
  return emptyExpandResult();
}

function expandBlockPathInList(blocks: VisualBlock[], id: string, sectionKey: string, mode: 'schema-id' | 'block-id' = 'schema-id'): BlockExpandResult {
  for (const block of blocks) {
    const isTarget = mode === 'schema-id' ? block.schema.id === id : block.id === id;
    const isExpandable = resolveBaseComponent(block.schema.component) === 'expandable';
    const isModalExpandable = isExpandable && block.schema.expandablePresentation === 'modal';

    if (isTarget && isModalExpandable) {
      return { found: true, changed: false, expandableModals: [{ sectionKey, blockId: block.id }] };
    }
    if (isTarget && isExpandable) {
      const key = `${sectionKey}:${block.id}`;
      const changed = state.readerExpandableState[key] !== true;
      state.readerExpandableState[key] = true;
      return { found: true, changed, expandableModals: [] };
    }
    if (isTarget && resolveBaseComponent(block.schema.component) === 'container') {
      const key = `${sectionKey}:${block.id}`;
      const changed = state.readerContainerState[key] !== true;
      state.readerContainerState[key] = true;
      return { found: true, changed, expandableModals: [] };
    }

    let nestedRes = expandBlockPathInList(block.schema.containerBlocks ?? [], id, sectionKey, mode);
    if (!nestedRes.found) nestedRes = expandBlockPathInList(block.schema.componentListBlocks ?? [], id, sectionKey, mode);
    if (!nestedRes.found && block.schema.gridItems) {
      nestedRes = expandBlockPathInList(block.schema.gridItems.map((item) => item.block), id, sectionKey, mode);
    }
    if (!nestedRes.found) nestedRes = expandBlockPathInList(block.schema.expandableStubBlocks?.children ?? [], id, sectionKey, mode);
    const foundOutsideContent = nestedRes.found;
    if (!nestedRes.found) nestedRes = expandBlockPathInList(block.schema.expandableContentBlocks?.children ?? [], id, sectionKey, mode);
    if (nestedRes.found) {
      let changed = nestedRes.changed;
      let expandableModals = nestedRes.expandableModals;
      if (isModalExpandable) {
        // A modal's stub stays in the layout, so only its content needs the modal open.
        if (!foundOutsideContent) {
          expandableModals = [{ sectionKey, blockId: block.id }, ...expandableModals];
        }
      } else if (isExpandable) {
        const key = `${sectionKey}:${block.id}`;
        if (state.readerExpandableState[key] !== true) {
          state.readerExpandableState[key] = true;
          changed = true;
        }
      }
      if (resolveBaseComponent(block.schema.component) === 'container') {
        const key = `${sectionKey}:${block.id}`;
        if (state.readerContainerState[key] !== true) {
          state.readerContainerState[key] = true;
          changed = true;
        }
      }
      return { found: true, changed, expandableModals };
    }

    if (isTarget) {
      return { found: true, changed: false, expandableModals: [] };
    }
  }
  return { found: false, changed: false, expandableModals: [] };
}

function setNavigationExpandableModals(expandableModals: ReaderExpandableModalEntry[]): boolean {
  // The hide filter already reveals every match inline.
  const next = state.search.filterEnabled && state.search.filterMode === 'hide' ? [] : expandableModals;
  const changed = JSON.stringify(next) !== JSON.stringify(state.readerExpandableModals);
  state.readerExpandableModals = next;
  return changed;
}

function sectionContainsBlock(section: VisualSection, blockId: string): boolean {
  return section.blocks.some((block) => findBlockInSectionById(block, blockId));
}

function emptyExpandResult(): ExpandResult {
  return { found: false, changed: false, location: null, sectionKey: null, expandableModals: [] };
}

export function closeModal(): void {
  if (state.reusableDefinitionEditModal?.flavorManager) {
    state.reusableDefinitionEditModal.flavorManager = null;
    return;
  }
  if (state.reusableDefinitionEditModal && state.componentMetaModal) {
    state.componentMetaModal = null;
    return;
  }
  if (state.reusableDefinitionEditModal && state.modalSectionKey) {
    state.modalSectionKey = null;
    return;
  }
  const dbTableRowComponentModal = state.dbTableRowComponentModal;
  if (
    dbTableRowComponentModal
    && state.activeEditorBlock?.sectionKey === dbTableRowComponentModal.sectionKey
    && dbTableRowComponentModal.blocks.some((block) => findBlockInSectionById(block, state.activeEditorBlock?.blockId ?? ''))
  ) {
    state.activeEditorBlock = dbTableRowComponentModal.previousActiveEditorBlock;
  }
  state.captionTextModal = null;
  state.modalSectionKey = null;
  state.newDocumentModalOpen = false;
  state.componentMetaModal = null;
  state.encryptionModal = null;
  state.dbTableRowComponentModal = null;
  state.dbTableQueryModal = null;
  state.pdfExportPlanModal = null;
  state.pdfTemplateImportModal = null;
  state.reusableSaveModal = null;
  state.reusableTemplateModal?.onComplete?.({ status: 'cancelled' });
  state.reusableTemplateModal = null;
  state.reusableDefinitionEditModal = null;
  state.sectionTemplateFlavorModal = null;
  state.themeModalOpen = false;
}

export function closeModalIfTarget(sectionKey: string): void {
  if (state.modalSectionKey === sectionKey) {
    closeModal();
  }
  if (state.componentMetaModal?.sectionKey === sectionKey) {
    state.componentMetaModal = null;
  }
  if (state.encryptionModal?.sectionKey === sectionKey) {
    state.encryptionModal = null;
  }
  if (state.captionTextModal?.target.sectionKey === sectionKey) {
    state.captionTextModal = null;
  }
  if (state.dbTableRowComponentModal?.sectionKey === sectionKey) {
    closeModal();
  }
  if (state.dbTableQueryModal?.sectionKey === sectionKey) {
    closeModal();
  }
  if (state.reusableSaveModal?.sectionKey === sectionKey) {
    state.reusableSaveModal = null;
  }
  if (state.reusableTemplateModal?.target.sectionKey === sectionKey) {
    state.reusableTemplateModal?.onComplete?.({ status: 'cancelled' });
    state.reusableTemplateModal = null;
  }
}

function findBlockInSectionById(block: import('./editor/types').VisualBlock, blockId: string): boolean {
  if (block.id === blockId) {
    return true;
  }
  return (
    (block.schema.containerBlocks ?? []).some((child) => findBlockInSectionById(child, blockId))
    || (block.schema.componentListBlocks ?? []).some((child) => findBlockInSectionById(child, blockId))
    || (block.schema.gridItems ?? []).some((item) => findBlockInSectionById(item.block, blockId))
    || (block.schema.expandableStubBlocks?.children ?? []).some((child) => findBlockInSectionById(child, blockId))
    || (block.schema.expandableContentBlocks?.children ?? []).some((child) => findBlockInSectionById(child, blockId))
  );
}

export function resetTransientUiState(): void {
  state.activeEditorBlock = null;
  state.activeTextEditorMode = null;
  state.activeEditorBlockPath = [];
  state.activeEditorBlockSnapshot = null;
  state.activeEditorBlockSnapshots = [];
  state.activeEditorNewBlockIds.clear();
  state.aiEditorHostBlock = null;
  state.aiEditorHostSectionKey = null;
  state.componentPlacement = null;
  state.activeEditorSectionTitleKey = null;
  state.clearSectionTitleOnFocusKey = null;
  state.modalSectionKey = null;
  state.newDocumentModalOpen = false;
  state.reusableSaveModal = null;
  state.reusableTemplateModal?.onComplete?.({ status: 'cancelled' });
  state.reusableTemplateModal = null;
  state.reusableDefinitionEditModal = null;
  state.sectionTemplateFlavorModal = null;
  state.componentMetaModal = null;
  state.encryptionModal = null;
  state.dbTableRowComponentModal = null;
  state.dbTableQueryModal = null;
  state.themeModalOpen = false;
  state.tempHighlights = new Set<string>();
  delete state.readerNavigationTarget;
  state.addComponentBySection = {};
  state.metaPanelOpen = false;
  state.selectedReusableComponentName = null;
  state.templateValues = {};
  state.gridAddComponentByBlock = {};
  state.readerExpandableState = {};
  state.readerExpandableModals = [];
  state.readerContainerState = {};
  state.searchRevealedAncestors = {};
  state.readerDeferredSectionBodies = {};
  state.readerView = {};
  state.readerViewActivatedTargets = new Set<string>();
  state.search.abortController?.abort();
  state.search = createDefaultSearchState();
  state.componentListReaderViews = {};
  state.viewerSidebarHelpDismissed = false;
  state.editorSidebarHelpDismissed = false;
  state.lastHistoryGroup = null;
  state.lastHistoryAt = 0;
  state.pendingEditorCenterSectionKey = null;
  state.aiEdit = {
    sectionKey: null,
    blockId: null,
    draft: '',
    isSending: false,
    error: null,
    popupX: 0,
    popupY: 0,
    requestNonce: state.aiEdit.requestNonce + 1,
  };
  state.paneScroll = {
    fullPaneTop: 0,
    documentMetaTop: 0,
    editorTop: 0,
    editorSidebarTop: 0,
    viewerSidebarTop: 0,
    readerTop: 0,
    windowLeft: 0,
    windowTop: 0,
  };
}

export function resetToBlankDocument(extension: VisualDocument['extension'] = '.hvy'): void {
  const documentExtension = extension === '.phvy' || extension === '.thvy' ? extension : '.hvy';
  state.document = createBlankDocument(documentExtension);
  state.rawEditorText = serializeDocument(state.document);
  state.rawEditorError = null;
  state.rawEditorDiagnostics = [];
  state.filename = `untitled${documentExtension}`;
  state.selectedExample = 'blank';
  state.history = [];
  state.future = [];
  state.undoDisabled = false;
  endScriptingSession(state);
  clearChatConversation(state.chat);
  resetTransientUiState();
  saveSessionState(state);
  resetReferenceDocumentDirtyBaseline();
  getRenderApp()();
}
