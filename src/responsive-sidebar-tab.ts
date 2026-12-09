import { state } from './state';
import { getElementCssZoom, getLocalBoundingClientRect, toLocalCssPx } from './css-zoom';
import { shouldAutoDismissSidebarHelp, updateSidebarHelpPositions } from './sidebar-help';

type SidebarKind = 'editor' | 'viewer';

const COMPACT_SIDEBAR_SHELL_MAX_WIDTH = 768;
const SIDEBAR_TAB_REVEAL_DELAY_MS = 1500;
const responsiveShellResizeObservers = new WeakMap<HTMLElement, { observer: ResizeObserver; frame: number | null }>();

const sidebarTabTimers: Record<SidebarKind, { reveal: number | null; hide: number | null; lastTop: number }> = {
  editor: { reveal: null, hide: null, lastTop: 0 },
  viewer: { reveal: null, hide: null, lastTop: 0 },
};

export function bindResponsiveSidebarShells(app: HTMLElement): void {
  const previous = responsiveShellResizeObservers.get(app);
  if (previous) {
    previous.observer.disconnect();
    if (previous.frame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(previous.frame);
    }
  }
  const pendingShells = new Map<HTMLElement, number>();
  let observerRecord: { observer: ResizeObserver; frame: number | null } | null = null;
  const flushResize = (): void => {
    if (observerRecord) {
      observerRecord.frame = null;
    }
    if (!app.isConnected) {
      observerRecord?.observer.disconnect();
      responsiveShellResizeObservers.delete(app);
      pendingShells.clear();
      return;
    }
    pendingShells.forEach((width, shell) => {
      if (shell.isConnected) {
        updateResponsiveSidebarShellState(shell, width);
      }
    });
    pendingShells.clear();
    updateSidebarHelpPositions(app);
  };
  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.target instanceof HTMLElement) {
            pendingShells.set(entry.target, entry.contentRect.width);
          }
        });
        if (typeof requestAnimationFrame !== 'function') {
          flushResize();
          return;
        }
        if (observerRecord && observerRecord.frame === null) {
          observerRecord.frame = requestAnimationFrame(flushResize);
        }
      })
    : null;

  app.querySelectorAll<HTMLElement>('.editor-shell, .viewer-shell').forEach((shell) => {
    updateResponsiveSidebarShellState(shell);
    observer?.observe(shell);
  });

  // Run before paint, independently of asynchronously loaded editor event bindings.
  updateSidebarHelpPositions(app);

  if (observer) {
    observerRecord = { observer, frame: null };
    responsiveShellResizeObservers.set(app, observerRecord);
  } else {
    responsiveShellResizeObservers.delete(app);
  }
}

export function updateResponsiveSidebarShellState(shell: HTMLElement, measuredWidth = getLocalBoundingClientRect(shell).width): void {
  const compact = isResponsiveSidebarShellCompact(shell, measuredWidth);
  shell.classList.toggle('hvy-compact-sidebar-shell', compact);
  const viewerDocument = shell.querySelector<HTMLElement>('.viewer-document-scroll');
  if (viewerDocument) {
    const phoneOrTabletPreview = shell.classList.contains('hvy-preview-frame-phone')
      || shell.classList.contains('hvy-preview-frame-tablet');
    const sizedPreview = phoneOrTabletPreview || shell.classList.contains('hvy-preview-frame-desktop');
    viewerDocument.classList.toggle('viewer-document-preview', compact || sizedPreview);
    viewerDocument.classList.toggle('viewer-document-compact', compact || phoneOrTabletPreview);
  }
  if (!compact) {
    shell.classList.remove('is-sidebar-tab-visible');
    shell.classList.remove('is-sidebar-tab-hidden');
    shell.classList.remove('is-sidebar-tab-peeking');
  }
}

export function isResponsiveSidebarShellCompact(shell: HTMLElement, measuredWidth = getLocalBoundingClientRect(shell).width): boolean {
  return shell.classList.contains('hvy-preview-frame-phone')
    || shell.classList.contains('hvy-preview-frame-tablet')
    || measuredWidth <= COMPACT_SIDEBAR_SHELL_MAX_WIDTH;
}

export function revealHiddenSidebarTabFromCorner(target: HTMLElement | null, event: PointerEvent): void {
  const shell = getCompactSidebarShell(target, event);
  if (!shell || !isResponsiveSidebarShellCompact(shell) || shell.classList.contains('is-sidebar-open')) {
    return;
  }
  const zoom = getElementCssZoom(shell);
  const box = getLocalBoundingClientRect(shell, zoom);
  const clientX = toLocalCssPx(event.clientX, zoom);
  const clientY = toLocalCssPx(event.clientY, zoom);
  const inTopLeftCorner =
    clientX >= box.left
    && clientX <= box.left + 88
    && clientY >= box.top
    && clientY <= box.top + 88;
  if (!inTopLeftCorner) {
    return;
  }
  revealSidebarTab(shell.classList.contains('editor-shell') ? 'editor' : 'viewer', shell);
}

export function peekHiddenSidebarTabFromCorner(target: HTMLElement | null, event: PointerEvent): void {
  if (event.pointerType && event.pointerType !== 'mouse') {
    return;
  }
  const shell = getCompactSidebarShell(target, event);
  if (!shell || !isResponsiveSidebarShellCompact(shell) || shell.classList.contains('is-sidebar-open')) {
    return;
  }
  const kind = shell.classList.contains('editor-shell') ? 'editor' : 'viewer';
  const zoom = getElementCssZoom(shell);
  const box = getLocalBoundingClientRect(shell, zoom);
  const clientX = toLocalCssPx(event.clientX, zoom);
  const clientY = toLocalCssPx(event.clientY, zoom);
  const inTopLeftCorner =
    clientX >= box.left
    && clientX <= box.left + 96
    && clientY >= box.top
    && clientY <= box.top + 96;
  if (!inTopLeftCorner) {
    shell.classList.remove('is-sidebar-tab-peeking');
    return;
  }
  peekSidebarTab(kind, shell);
  scheduleSidebarTabHide(kind, shell, 1800);
}

export function handleResponsiveSidebarTabScroll(target: HTMLElement | null): void {
  const editorTree = target?.closest<HTMLElement>('.editor-tree');
  if (editorTree) {
    handleSidebarScrollable('editor', editorTree, editorTree.closest<HTMLElement>('.editor-shell'));
    return;
  }

  const readerDocument = target?.closest<HTMLElement>('.reader-document');
  if (readerDocument) {
    handleSidebarScrollable('viewer', readerDocument, readerDocument.closest<HTMLElement>('.viewer-shell'));
  }
}

function handleSidebarScrollable(kind: SidebarKind, scrollable: HTMLElement, shell: HTMLElement | null): void {
  if (!shell || !isResponsiveSidebarShellCompact(shell) || shell.classList.contains('is-sidebar-open')) {
    return;
  }
  const timerState = sidebarTabTimers[kind];
  const currentTop = scrollable.scrollTop;
  const delta = currentTop - timerState.lastTop;
  timerState.lastTop = currentTop;

  if (delta < -2) {
    revealSidebarTab(kind, shell);
    scheduleSidebarTabHide(kind, shell, 5000);
    return;
  }

  if (delta > 2) {
    if (shouldAutoDismissSidebarHelp(shell, kind)) {
      dismissSidebarHelp(kind, shell);
    }
    hideSidebarTab(kind, shell);
    scheduleSidebarTabReveal(kind, shell);
    return;
  }

  scheduleSidebarTabReveal(kind, shell);
}

function getCompactSidebarShell(target: HTMLElement | null, event: PointerEvent): HTMLElement | null {
  const targetShell =
    target?.closest<HTMLElement>('.editor-shell')
    ?? target?.closest<HTMLElement>('.viewer-shell');
  if (targetShell) {
    return targetShell;
  }
  return document.elementsFromPoint(event.clientX, event.clientY)
    .map((element) => element instanceof HTMLElement ? element.closest<HTMLElement>('.editor-shell, .viewer-shell') : null)
    .find((shell): shell is HTMLElement => Boolean(shell)) ?? null;
}

function revealSidebarTab(kind: SidebarKind, shell: HTMLElement): void {
  clearSidebarTabTimer(sidebarTabTimers[kind], 'reveal');
  shell.classList.add('is-sidebar-tab-visible');
  shell.classList.remove('is-sidebar-tab-hidden');
  shell.classList.remove('is-sidebar-tab-peeking');
}

function peekSidebarTab(kind: SidebarKind, shell: HTMLElement): void {
  clearSidebarTabTimer(sidebarTabTimers[kind], 'reveal');
  if (shell.classList.contains('is-sidebar-tab-visible') || shell.querySelector('.editor-sidebar-help-balloon, .viewer-sidebar-help-balloon')) {
    return;
  }
  shell.classList.add('is-sidebar-tab-peeking');
  shell.classList.remove('is-sidebar-tab-hidden');
}

function hideSidebarTab(kind: SidebarKind, shell: HTMLElement): void {
  clearSidebarTabTimer(sidebarTabTimers[kind], 'hide');
  if (shell.querySelector('.editor-sidebar-help-balloon, .viewer-sidebar-help-balloon')) {
    return;
  }
  shell.classList.add('is-sidebar-tab-hidden');
  shell.classList.remove('is-sidebar-tab-visible');
  shell.classList.remove('is-sidebar-tab-peeking');
}

function dismissSidebarHelp(kind: SidebarKind, shell: HTMLElement): void {
  const balloon = shell.querySelector<HTMLElement>('.editor-sidebar-help-balloon, .viewer-sidebar-help-balloon');
  if (!balloon) {
    return;
  }
  balloon.remove();
  if (kind === 'editor') {
    state.editorSidebarHelpDismissed = true;
  } else {
    state.viewerSidebarHelpDismissed = true;
  }
}

function scheduleSidebarTabReveal(kind: SidebarKind, shell: HTMLElement): void {
  const timerState = sidebarTabTimers[kind];
  clearSidebarTabTimer(timerState, 'reveal');
  if (shell.classList.contains('is-sidebar-tab-visible') || shell.classList.contains('is-sidebar-tab-peeking')) {
    return;
  }
  timerState.reveal = window.setTimeout(() => {
    timerState.reveal = null;
    if (!shell.isConnected || shell.classList.contains('is-sidebar-open')) {
      return;
    }
    revealSidebarTab(kind, shell);
  }, SIDEBAR_TAB_REVEAL_DELAY_MS);
}

function scheduleSidebarTabHide(kind: SidebarKind, shell: HTMLElement, delay: number): void {
  const timerState = sidebarTabTimers[kind];
  clearSidebarTabTimer(timerState, 'hide');
  timerState.hide = window.setTimeout(() => {
    timerState.hide = null;
    if (!shell.isConnected || shell.classList.contains('is-sidebar-open')) {
      return;
    }
    hideSidebarTab(kind, shell);
  }, delay);
}

function clearSidebarTabTimer(timerState: { reveal: number | null; hide: number | null }, key: 'reveal' | 'hide'): void {
  if (timerState[key] !== null) {
    window.clearTimeout(timerState[key]!);
    timerState[key] = null;
  }
}

export function resetResponsiveSidebarTabTimersForTests(): void {
  (['editor', 'viewer'] as SidebarKind[]).forEach((kind) => {
    clearSidebarTabTimer(sidebarTabTimers[kind], 'reveal');
    clearSidebarTabTimer(sidebarTabTimers[kind], 'hide');
    sidebarTabTimers[kind].lastTop = 0;
  });
}
