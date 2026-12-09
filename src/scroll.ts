import { state } from './state';
import { toLocalCssPx } from './css-zoom';
import type { PaneScrollState } from './types';

export interface ElementScrollAnchor {
  elementSelector: string;
  scrollContainerSelector: string;
  viewportTop: number;
}

export function captureElementScrollAnchor(
  root: HTMLElement,
  element: HTMLElement,
  elementSelector: string,
): ElementScrollAnchor | null {
  const scrollContainer = element.closest<HTMLElement>('.editor-sidebar-panel, .editor-shell .editor-tree');
  if (!scrollContainer || !root.contains(scrollContainer)) return null;
  return {
    elementSelector,
    scrollContainerSelector: scrollContainer.classList.contains('editor-sidebar-panel')
      ? '.editor-sidebar-panel'
      : '.editor-shell .editor-tree',
    viewportTop: element.getBoundingClientRect().top,
  };
}

export function restoreElementScrollAnchor(root: HTMLElement, anchor: ElementScrollAnchor | null): void {
  if (!anchor) return;
  const restore = (): void => {
    const element = root.querySelector<HTMLElement>(anchor.elementSelector);
    const scrollContainer = root.querySelector<HTMLElement>(anchor.scrollContainerSelector);
    if (!element || !scrollContainer) return;
    scrollContainer.scrollTop += toLocalCssPx(element.getBoundingClientRect().top - anchor.viewportTop, scrollContainer);
  };
  restore();
  window.requestAnimationFrame(() => {
    restore();
    window.requestAnimationFrame(restore);
  });
}

export function capturePaneScroll(previous: PaneScrollState, app: HTMLElement): PaneScrollState {
  const fullPane = app.querySelector<HTMLDivElement>('.full-pane');
  const documentMeta = app.querySelector<HTMLDivElement>('.document-meta-scroll');
  const editorTree = app.querySelector<HTMLDivElement>('.editor-shell .editor-tree');
  const editorSidebarPanel = app.querySelector<HTMLDivElement>('.editor-sidebar-panel');
  const viewerSidebarPanel = app.querySelector<HTMLDivElement>('.viewer-sidebar-panel');
  const readerPane =
    app.querySelector<HTMLDivElement>('.viewer-shell .reader-document') ??
    app.querySelector<HTMLDivElement>('.reader-pane');
  return {
    fullPaneTop: fullPane?.scrollTop ?? previous.fullPaneTop,
    documentMetaTop: documentMeta?.scrollTop ?? previous.documentMetaTop,
    editorTop: editorTree?.scrollTop ?? previous.editorTop,
    editorSidebarTop: editorSidebarPanel?.scrollTop ?? previous.editorSidebarTop,
    viewerSidebarTop: viewerSidebarPanel?.scrollTop ?? previous.viewerSidebarTop,
    readerTop: readerPane?.scrollTop ?? previous.readerTop,
    windowLeft: window.scrollX,
    windowTop: window.scrollY,
  };
}

export function restorePaneScroll(scroll: PaneScrollState | null, app: HTMLElement): void {
  if (!scroll) {
    return;
  }
  const restore = (): void => {
    const editorTree = app.querySelector<HTMLDivElement>('.editor-shell .editor-tree');
    const editorSidebarPanel = app.querySelector<HTMLDivElement>('.editor-sidebar-panel');
    const viewerSidebarPanel = app.querySelector<HTMLDivElement>('.viewer-sidebar-panel');
    const fullPane = app.querySelector<HTMLDivElement>('.full-pane');
    const documentMeta = app.querySelector<HTMLDivElement>('.document-meta-scroll');
    const readerPane =
      app.querySelector<HTMLDivElement>('.viewer-shell .reader-document') ??
      app.querySelector<HTMLDivElement>('.reader-pane');
    if (fullPane) {
      fullPane.scrollTop = scroll.fullPaneTop;
    }
    if (documentMeta) {
      documentMeta.scrollTop = scroll.documentMetaTop;
    }
    if (editorTree) {
      preserveEditorScrollTop(editorTree, scroll.editorTop);
    }
    if (editorSidebarPanel) {
      editorSidebarPanel.scrollTop = scroll.editorSidebarTop;
    }
    if (viewerSidebarPanel) {
      viewerSidebarPanel.scrollTop = scroll.viewerSidebarTop;
    }
    if (readerPane) {
      readerPane.scrollTop = scroll.readerTop;
    }
    window.scrollTo({ top: scroll.windowTop, left: scroll.windowLeft, behavior: 'auto' });
  };
  restore();
  window.requestAnimationFrame(() => {
    restore();
    window.requestAnimationFrame(restore);
  });
}

export function preserveEditorScrollTop(scrollContainer: HTMLElement, scrollTop: number): void {
  const maximumScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
  if (maximumScrollTop < scrollTop) {
    let tail = scrollContainer.querySelector<HTMLElement>(':scope > .editor-document-tail');
    if (!tail) {
      tail = scrollContainer.ownerDocument.createElement('div');
      tail.className = 'editor-document-tail';
      tail.setAttribute('aria-hidden', 'true');
      scrollContainer.appendChild(tail);
    }
    const currentHeight = toLocalCssPx(tail.getBoundingClientRect().height, scrollContainer);
    tail.style.height = `${Math.ceil(currentHeight + scrollTop - maximumScrollTop + 1)}px`;
  }
  scrollContainer.scrollTop = scrollTop;
}

export function centerPendingEditorSection(app: HTMLElement): void {
  const sectionKey = state.pendingEditorCenterSectionKey;
  if (!sectionKey) {
    return;
  }
  state.pendingEditorCenterSectionKey = null;
  window.setTimeout(() => {
    const sectionEl = app.querySelector<HTMLElement>(`[data-editor-section="${sectionKey}"]`);
    if (!sectionEl) {
      return;
    }
    sectionEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 5);
}

export function focusPendingSectionTitleEditor(app: HTMLElement): void {
  const sectionKey = state.activeEditorSectionTitleKey;
  if (!sectionKey) {
    return;
  }
  window.requestAnimationFrame(() => {
    const input = app.querySelector<HTMLInputElement>(
      `.section-title-input[data-section-key="${CSS.escape(sectionKey)}"]`
    );
    if (!input) {
      return;
    }
    input.focus();
    if (state.clearSectionTitleOnFocusKey === sectionKey) {
      input.select();
      state.clearSectionTitleOnFocusKey = null;
      return;
    }
    const valueLength = input.value.length;
    input.setSelectionRange(valueLength, valueLength);
  });
}

export function scrollPendingEditorActivation(app: HTMLElement): void {
  restorePendingHistoryFocus(app);
  const pending = state.pendingEditorActivation;
  if (!pending) {
    return;
  }
  if (pending.suppressFocus) {
    recordEditorActivationScrollTop(app, pending);
    state.pendingEditorActivation = null;
    return;
  }
  if (pending.immediateFocus) {
    focusPendingEditorActivation(app, pending);
    return;
  }
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      const current = state.pendingEditorActivation;
      if (!current || current.sectionKey !== pending.sectionKey || current.blockId !== pending.blockId) {
        return;
      }
      focusPendingEditorActivation(app, pending);
    });
  });
}

function restorePendingHistoryFocus(app: HTMLElement): void {
  const preferred = state.pendingHistoryFocus;
  if (!preferred) {
    return;
  }
  const matches = app.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(preferred.field)}"]`);
  const target = matches.item(preferred.fieldIndex ?? 0);
  state.pendingHistoryFocus = null;
  if (!target) {
    return;
  }
  focusEditorActivationTarget(target);
  restorePreferredEditorSelection(target, preferred);
}

export function captureEditorDeactivationAnchor(
  app: HTMLElement,
  sectionKey: string,
  blockId: string,
  sourceBlock?: HTMLElement | null
): NonNullable<typeof state.pendingEditorDeactivation> | null {
  const block = sourceBlock?.matches(
    `.editor-block[data-active-editor-block="true"][data-active-block-id="${CSS.escape(blockId)}"]`
  )
    ? sourceBlock
    : app.querySelector<HTMLElement>(
        `.editor-block[data-active-editor-block="true"][data-active-block-id="${CSS.escape(blockId)}"]`
      );
  const scrollContainer = block?.closest<HTMLElement>(
    '.editor-shell .editor-tree, .editor-sidebar-panel, .reader-document, .viewer-sidebar-panel'
  );
  const scrollSurface = getEditorScrollSurface(scrollContainer);
  if (!block || !scrollContainer || !scrollSurface) {
    return null;
  }
  const userScrollDirection = scrollContainer.dataset.activeEditorUserScrollDirection;
  const userScrollStartTop = Number(scrollContainer.dataset.activeEditorUserScrollStartTop);
  const passiveHeight = Number(block.dataset.passiveBlockHeight);
  const blockRect = block.getBoundingClientRect();
  const activeTextEditor = block.querySelector<HTMLElement>(
    '.rich-editor[data-field="block-rich"], .rich-editor.text-fill-in-editor'
  );
  const scrollRect = scrollContainer.getBoundingClientRect();
  const visibleTop = scrollRect.top + scrollContainer.clientTop;
  const visibleBottom = visibleTop + scrollContainer.clientHeight;
  const elementAnchor = activeTextEditor
    ? null
    : findVisibleEditorDeactivationAnchor(block, visibleTop, visibleBottom);
  const anchorKind = activeTextEditor ? 'text' : elementAnchor ? 'element' : 'block';
  const anchorTop = activeTextEditor?.getBoundingClientRect().top
    ?? elementAnchor?.getBoundingClientRect().top
    ?? blockRect.top;
  const editorIsClipped = blockRect.top < visibleTop || blockRect.bottom > visibleBottom;
  const expandedHeight = Number.isFinite(passiveHeight)
    ? Math.max(0, blockRect.height - passiveHeight)
    : 0;
  return {
    sectionKey,
    blockId,
    anchorKind,
    anchorTop,
    elementAnchor: elementAnchor?.dataset.editorDeactivationAnchor,
    scrollSurface,
    scrollTopBeforeClose: scrollContainer.scrollTop,
    scrollAdjustment: !elementAnchor && editorIsClipped
      && userScrollDirection === 'down'
      && Number.isFinite(userScrollStartTop)
      && Number.isFinite(passiveHeight)
      ? Math.min(
          Math.max(0, scrollContainer.scrollTop - userScrollStartTop),
          expandedHeight
        )
      : 0,
  };
}

function findVisibleEditorDeactivationAnchor(
  block: HTMLElement,
  visibleTop: number,
  visibleBottom: number
): HTMLElement | null {
  const viewportCenter = (visibleTop + visibleBottom) / 2;
  return Array.from(block.querySelectorAll<HTMLElement>('[data-editor-deactivation-anchor]'))
    .filter((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return rect.bottom >= visibleTop && rect.top <= visibleBottom;
    })
    .sort((left, right) => (
      Math.abs(left.getBoundingClientRect().top - viewportCenter)
      - Math.abs(right.getBoundingClientRect().top - viewportCenter)
    ))[0] ?? null;
}

export function scrollPendingEditorDeactivation(app: HTMLElement): void {
  const pending = state.pendingEditorDeactivation;
  if (!pending) {
    return;
  }
  applyPendingEditorDeactivationScroll(app, pending);
  window.requestAnimationFrame(() => {
    if (state.pendingEditorDeactivation !== pending) {
      return;
    }
    applyPendingEditorDeactivationScroll(app, pending);
    window.requestAnimationFrame(() => {
      if (state.pendingEditorDeactivation !== pending) {
        return;
      }
      applyPendingEditorDeactivationScroll(app, pending);
      state.pendingEditorDeactivation = null;
    });
  });
}

export function restoreCapturedEditorDeactivationScrollTop(
  app: HTMLElement,
  captured: NonNullable<typeof state.pendingEditorDeactivation>
): void {
  const scrollTop = captured.resolvedScrollTop ?? captured.scrollTopBeforeClose;
  const restore = (): void => {
    const scrollContainer = app.querySelector<HTMLElement>(getEditorScrollSurfaceSelector(captured.scrollSurface));
    if (scrollContainer) {
      scrollContainer.scrollTop = scrollTop;
    }
  };
  restore();
  window.requestAnimationFrame(() => {
    restore();
    window.requestAnimationFrame(restore);
  });
}

export function hasEditorViewportMovedSinceActivation(
  app: HTMLElement,
  captured: NonNullable<typeof state.pendingEditorDeactivation>
): boolean {
  const scrollContainer = app.querySelector<HTMLElement>(getEditorScrollSurfaceSelector(captured.scrollSurface));
  const activationScrollTop = scrollContainer?.dataset.activeEditorActivationScrollTop;
  if (!scrollContainer || activationScrollTop === undefined) {
    return true;
  }
  return Math.abs(scrollContainer.scrollTop - Number(activationScrollTop)) > 0.5;
}

export function restoreEditorActivationScrollTop(
  app: HTMLElement,
  captured: NonNullable<typeof state.pendingEditorDeactivation>,
  returnScroll: PaneScrollState
): void {
  const scrollTop = captured.scrollSurface === 'editor'
    ? returnScroll.editorTop
    : captured.scrollSurface === 'editor-sidebar'
      ? returnScroll.editorSidebarTop
      : captured.scrollSurface === 'reader'
        ? returnScroll.readerTop
        : returnScroll.viewerSidebarTop;
  const restore = (): void => {
    const scrollContainer = app.querySelector<HTMLElement>(getEditorScrollSurfaceSelector(captured.scrollSurface));
    if (scrollContainer) {
      scrollContainer.scrollTop = scrollTop;
    }
  };
  restore();
  window.requestAnimationFrame(() => {
    restore();
    window.requestAnimationFrame(restore);
  });
}

function applyPendingEditorDeactivationScroll(
  app: HTMLElement,
  pending: NonNullable<typeof state.pendingEditorDeactivation>
): void {
  const scrollContainer = app.querySelector<HTMLElement>(getEditorScrollSurfaceSelector(pending.scrollSurface));
  if (!scrollContainer) {
    return;
  }
  if (typeof pending.resolvedScrollTop !== 'number') {
    const passiveBlock = scrollContainer.querySelector<HTMLElement>(
      `.editor-block-passive[data-section-key="${CSS.escape(pending.sectionKey)}"][data-block-id="${CSS.escape(pending.blockId)}"]`
    );
    const passiveAnchorTop = passiveBlock
      ? pending.anchorKind === 'text'
        ? getFirstRenderedTextTop(passiveBlock.querySelector<HTMLElement>('.reader-block'))
        : pending.anchorKind === 'element' && pending.elementAnchor
          ? passiveBlock.querySelector<HTMLElement>(
            `[data-editor-deactivation-anchor="${CSS.escape(pending.elementAnchor)}"]`
          )?.getBoundingClientRect().top ?? null
          : passiveBlock.getBoundingClientRect().top
      : null;
    const anchorAdjustment = pending.scrollAdjustment === 0 && passiveAnchorTop !== null
      ? passiveAnchorTop - pending.anchorTop
      : 0;
    pending.resolvedScrollTop = Math.max(
      0,
      pending.scrollTopBeforeClose - pending.scrollAdjustment + anchorAdjustment
    );
  }
  scrollContainer.scrollTop = pending.resolvedScrollTop;
}

function getFirstRenderedTextTop(root: HTMLElement | null): number | null {
  if (!root) {
    return null;
  }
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
        return rect.top;
      }
    }
    node = walker.nextNode();
  }
  return null;
}

function getEditorScrollSurface(element: HTMLElement | null | undefined): NonNullable<typeof state.pendingEditorDeactivation>['scrollSurface'] | null {
  if (element?.matches('.editor-shell .editor-tree')) return 'editor';
  if (element?.matches('.editor-sidebar-panel')) return 'editor-sidebar';
  if (element?.matches('.reader-document')) return 'reader';
  if (element?.matches('.viewer-sidebar-panel')) return 'viewer-sidebar';
  return null;
}

function getEditorScrollSurfaceSelector(surface: NonNullable<typeof state.pendingEditorDeactivation>['scrollSurface']): string {
  if (surface === 'editor') return '.editor-shell .editor-tree';
  if (surface === 'editor-sidebar') return '.editor-sidebar-panel';
  if (surface === 'reader') return '.reader-document';
  return '.viewer-sidebar-panel';
}

function focusPendingEditorActivation(
  app: HTMLElement,
  pending: NonNullable<typeof state.pendingEditorActivation>
): void {
  const block = app.querySelector<HTMLElement>(
    `.editor-block[data-active-editor-block="true"][data-active-block-id="${CSS.escape(pending.blockId)}"]`
  );
  if (!block) {
    state.pendingEditorActivation = null;
    return;
  }
  const fallbackTarget = getPrimaryEditorActivationTarget(block) ?? block;
  const preferredTarget = resolvePreferredEditorActivationTarget(block, pending);
  const anchorTarget = preferredTarget ?? fallbackTarget;
  const scrollContainer = block.closest<HTMLElement>(
    '.editor-shell .editor-tree, .editor-sidebar-panel, .reader-document, .viewer-sidebar-panel'
  );
  // A block without an editable target (a canvas or other plugin, an image)
  // keeps its content where it was. The text anchor recorded at the click may
  // sit anywhere inside that content, so it can't be compared with the block edge.
  const activeContent = anchorTarget === block ? block.querySelector<HTMLElement>('.editor-block-content') : null;
  if (activeContent && typeof pending.contentTop === 'number') {
    const displacement = activeContent.getBoundingClientRect().top - pending.contentTop;
    if (scrollContainer && Math.abs(displacement) > 0.5) {
      scrollContainer.scrollTop += toLocalCssPx(displacement, scrollContainer);
    }
  } else if (typeof pending.anchorTop === 'number') {
    const editableTop = anchorTarget.isContentEditable
      ? getFirstRenderedTextTop(anchorTarget) ?? anchorTarget.getBoundingClientRect().top
      : anchorTarget.getBoundingClientRect().top;
    const displacement = editableTop - pending.anchorTop;
    if (scrollContainer && Math.abs(displacement) > 0.5) {
      scrollContainer.scrollTop += toLocalCssPx(displacement, scrollContainer);
    }
  }
  const target = preferredTarget ?? getEditorActivationTarget(block, fallbackTarget, pending.clientX, pending.clientY);
  focusEditorActivationTarget(target, pending.clientX, pending.clientY);
  restorePreferredEditorSelection(target, pending.preferredEditorTarget);
  recordEditorActivationScrollTop(app, pending);
  state.pendingEditorActivation = null;
}

function recordEditorActivationScrollTop(
  app: HTMLElement,
  pending: NonNullable<typeof state.pendingEditorActivation>
): void {
  const block = app.querySelector<HTMLElement>(
    `.editor-block[data-active-editor-block="true"][data-active-block-id="${CSS.escape(pending.blockId)}"]`
  );
  const scrollContainer = block?.closest<HTMLElement>(
    '.editor-shell .editor-tree, .editor-sidebar-panel, .reader-document, .viewer-sidebar-panel'
  );
  if (scrollContainer) {
    scrollContainer.dataset.activeEditorActivationScrollTop = String(scrollContainer.scrollTop);
  }
}

function resolvePreferredEditorActivationTarget(
  block: HTMLElement,
  pending: NonNullable<typeof state.pendingEditorActivation>
): HTMLElement | null {
  const preferred = pending.preferredEditorTarget;
  if (!preferred) {
    return null;
  }
  if (preferred.field === 'table-cell'
    && typeof preferred.rowIndex === 'number'
    && typeof preferred.cellIndex === 'number') {
    return block.querySelector<HTMLElement>(
      `[data-field="table-cell"][data-row-index="${preferred.rowIndex}"][data-cell-index="${preferred.cellIndex}"]`
    );
  }
  if (preferred.field === 'table-column' && typeof preferred.columnIndex === 'number') {
    return block.querySelector<HTMLElement>(
      `[data-field="table-column"][data-column-index="${preferred.columnIndex}"]`
    );
  }
  const matches = block.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(preferred.field)}"]`);
  return matches.item(preferred.fieldIndex ?? 0);
}

export function restorePreferredEditorSelection(
  target: HTMLElement,
  preferred: NonNullable<typeof state.pendingEditorActivation>['preferredEditorTarget'] | undefined
): void {
  if (!preferred) {
    return;
  }
  if (preferred.controlSelection && (target instanceof HTMLTextAreaElement || isTextSelectionInput(target))) {
    const length = target.value.length;
    target.setSelectionRange(
      Math.min(preferred.controlSelection.start, length),
      Math.min(preferred.controlSelection.end, length),
      preferred.controlSelection.direction
    );
    return;
  }
  if (!preferred.editableSelection || !target.isContentEditable) {
    return;
  }
  const anchor = resolveNodePath(target, preferred.editableSelection.anchorPath);
  const focus = resolveNodePath(target, preferred.editableSelection.focusPath);
  const selection = window.getSelection();
  if (!anchor || !focus || !selection) {
    return;
  }
  selection.setBaseAndExtent(
    anchor,
    clampNodeOffset(anchor, preferred.editableSelection.anchorOffset),
    focus,
    clampNodeOffset(focus, preferred.editableSelection.focusOffset)
  );
}

function resolveNodePath(root: Node, path: number[]): Node | null {
  let current: Node = root;
  for (const index of path) {
    const child = current.childNodes.item(index);
    if (!child) {
      return null;
    }
    current = child;
  }
  return current;
}

function clampNodeOffset(node: Node, offset: number): number {
  const length = node.nodeType === Node.TEXT_NODE
    ? node.textContent?.length ?? 0
    : node.childNodes.length;
  return Math.max(0, Math.min(offset, length));
}

function getEditorActivationTarget(
  block: HTMLElement,
  fallbackTarget: HTMLElement,
  clientX?: number,
  clientY?: number
): HTMLElement {
  if (typeof clientX !== 'number' || typeof clientY !== 'number') {
    return fallbackTarget;
  }
  const pointed = document.elementFromPoint(clientX, clientY);
  const pointedEditable = pointed instanceof HTMLElement
    ? pointed.closest<HTMLElement>('[contenteditable="true"], textarea, input:not([type="hidden"]), select')
    : null;
  return pointedEditable && block.contains(pointedEditable) && isUsableEditorActivationTarget(pointedEditable)
    ? pointedEditable
    : fallbackTarget;
}

function getPrimaryEditorActivationTarget(block: HTMLElement): HTMLElement | null {
  const selectors = [
    '.text-fill-in-editor [data-field="text-fill-in-value"]',
    '.rich-editor[data-field="block-rich"]',
    '.rich-editor.text-fill-in-editor',
    '[data-field="block-grid-rich"]',
    '[data-field="table-details-rich"]',
    '.rich-editor[contenteditable="true"]',
    '[contenteditable="true"]',
    'textarea',
    'input:not([type="hidden"])',
    'select',
  ];
  for (const selector of selectors) {
    const target = Array.from(block.querySelectorAll<HTMLElement>(selector)).find((candidate) =>
      !candidate.closest('[data-editor-activation-autofocus="false"]')
      && isUsableEditorActivationTarget(candidate)
    );
    if (target) {
      return target;
    }
  }
  return null;
}

function isUsableEditorActivationTarget(target: HTMLElement): boolean {
  if (target instanceof HTMLInputElement && (target.type === 'hidden' || target.disabled)) {
    return false;
  }
  if ((target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) && target.disabled) {
    return false;
  }
  const rect = target.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function focusEditorActivationTarget(target: HTMLElement, clientX?: number, clientY?: number): void {
  target.focus({ preventScroll: true });
  if (!target.isContentEditable) {
    if (target instanceof HTMLTextAreaElement || isTextSelectionInput(target)) {
      const length = target.value.length;
      target.setSelectionRange(length, length);
    }
    return;
  }
  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  if (typeof clientX === 'number' && typeof clientY === 'number') {
    const range = getCaretRangeFromPoint(clientX, clientY);
    if (range && target.contains(range.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
  }
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function isTextSelectionInput(target: HTMLElement): target is HTMLInputElement {
  if (!(target instanceof HTMLInputElement)) {
    return false;
  }
  return ['password', 'search', 'tel', 'text', 'url'].includes(target.type);
}

export function getCaretRangeFromPoint(clientX: number, clientY: number): Range | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(clientX, clientY);
    if (!position) {
      return null;
    }
    const range = document.createRange();
    range.setStart(position.offsetNode, position.offset);
    range.collapse(true);
    return range;
  }
  return doc.caretRangeFromPoint?.(clientX, clientY) ?? null;
}
