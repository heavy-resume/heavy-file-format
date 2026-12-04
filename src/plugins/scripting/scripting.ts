import type {
  HvyDocumentHookContext,
  HvyPlugin,
  HvyPluginContext,
  HvyPluginFactory,
  HvyPluginInstance,
} from '../types';
import { createBuiltInPluginMetadata, SCRIPTING_PLUGIN_ID } from '../registry';
import { getActiveStateRuntime, type StateRuntime } from '../../state';
import { visitBlocksInList } from '../../section-ops';
import type { JsonObject } from '../../hvy/types';
import { deserializeDocument } from '../../serialization';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import python from 'highlight.js/lib/languages/python';
import { openScriptingHelpModal } from './help-modal';
import { SCRIPTING_LIBRARY_OPTIONS, type ScriptingLibraryName } from './python-program';
import { runUserScript } from './wrapper';
import { getScriptingPluginMaxLines, getScriptingPluginVersion, SCRIPTING_PLUGIN_VERSION } from './version';
import { getDatabaseChangesSince, getDatabaseChangeRevision } from '../../database-change-tracker';
import scriptingDocumentation from './about-scripting.txt?raw';
import { captureScriptingComponentFingerprints, type PreviousScriptingComponents, type ScriptingComponentFingerprints } from './updated-components';

import './scripting.css';

interface EditorHandles {
  textarea: HTMLTextAreaElement;
  highlightedCode: HTMLElement;
  status: HTMLDivElement;
  logDetail: HTMLPreElement;
}

hljs.registerLanguage('python', python);

function highlightPython(source: string): string {
  if (source.length === 0) {
    return '';
  }
  return DOMPurify.sanitize(hljs.highlight(source, { language: 'python' }).value);
}

function refreshHighlightedSource(textarea: HTMLTextAreaElement, highlightedCode: HTMLElement): void {
  highlightedCode.innerHTML = highlightPython(textarea.value);
  // A final line break does not otherwise occupy a line in a <code> element.
  if (textarea.value.endsWith('\n')) {
    highlightedCode.appendChild(document.createTextNode('\u200b'));
  }
  const style = getComputedStyle(textarea);
  const measuringCanvas = document.createElement('canvas');
  const measuringContext = measuringCanvas.getContext('2d');
  if (measuringContext) {
    measuringContext.font = style.font;
    const longestLineWidth = textarea.value.split('\n').reduce(
      (width, line) => Math.max(width, measuringContext.measureText(line).width),
      0
    );
    const horizontalPadding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
    const editorWidth = Math.ceil(longestLineWidth + horizontalPadding + 32);
    textarea.style.width = `max(100%, ${editorWidth}px)`;
    highlightedCode.parentElement?.style.setProperty('width', `max(100%, ${editorWidth}px)`);
  }
  highlightedCode.style.transform = `translateY(${-textarea.scrollTop}px)`;
}

function scrollScriptingSourceHorizontally(
  event: WheelEvent,
  sourceEditor: HTMLDivElement,
  textarea: HTMLTextAreaElement
): void {
  const rawHorizontalDelta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
  if (rawHorizontalDelta === 0) {
    return;
  }
  const deltaScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? Number.parseFloat(getComputedStyle(textarea).lineHeight) || 16
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? sourceEditor.clientWidth
      : 1;
  const previousScrollLeft = sourceEditor.scrollLeft;
  sourceEditor.scrollLeft += rawHorizontalDelta * deltaScale;
  if (sourceEditor.scrollLeft === previousScrollLeft) {
    return;
  }
  if (!event.shiftKey && event.deltaY !== 0) {
    textarea.scrollTop += event.deltaY * deltaScale;
  }
  event.preventDefault();
}

interface ReaderHandles {
  shell: HTMLDivElement;
  summary: HTMLDivElement;
  detail: HTMLPreElement;
}

function buildEditorDom(ctx: HvyPluginContext): { root: HTMLDivElement; handles: EditorHandles } {
  const root = document.createElement('div');
  root.className = 'hvy-scripting-editor code-editor-shell';

  const head = document.createElement('div');
  head.className = 'hvy-scripting-head code-editor-head';

  const title = document.createElement('strong');
  title.className = 'hvy-scripting-title';
  title.textContent = 'Python';

  const helpButton = document.createElement('button');
  helpButton.type = 'button';
  helpButton.className = 'ghost hvy-scripting-help-button';
  helpButton.textContent = 'Help';
  helpButton.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openScriptingHelpModal(helpButton);
  });

  const headActions = document.createElement('div');
  headActions.className = 'hvy-scripting-head-actions';
  if (ctx.block.schema.editorOnly) {
    const editorScriptLabel = document.createElement('span');
    editorScriptLabel.className = 'hvy-scripting-editor-script-label';
    editorScriptLabel.textContent = 'editor script';
    headActions.appendChild(editorScriptLabel);
  }
  headActions.appendChild(helpButton);

  head.appendChild(title);
  head.appendChild(headActions);

  const sourceEditor = document.createElement('div');
  sourceEditor.className = 'hvy-scripting-source-editor reader-code-block';

  const highlightedSource = document.createElement('pre');
  highlightedSource.className = 'hvy-scripting-highlight';
  highlightedSource.setAttribute('aria-hidden', 'true');

  const highlightedCode = document.createElement('code');
  highlightedCode.className = 'hljs language-python';
  highlightedSource.appendChild(highlightedCode);

  const textarea = document.createElement('textarea');
  textarea.className = 'code-editor hvy-scripting-textarea';
  textarea.dataset.field = 'block-code';
  textarea.dataset.sectionKey = ctx.sectionKey;
  textarea.dataset.blockId = ctx.block.id;
  textarea.spellcheck = false;
  textarea.placeholder = '# Python — runs on document load. Press Help for the API.';
  textarea.setAttribute('aria-label', 'Python script');
  textarea.addEventListener('input', () => refreshHighlightedSource(textarea, highlightedCode));
  textarea.addEventListener('scroll', () => {
    highlightedCode.style.transform = `translateY(${-textarea.scrollTop}px)`;
  });
  // The textarea owns vertical scrolling, but its transparent overlay must hand
  // horizontal gestures to the shared source scroller beneath it.
  textarea.addEventListener('wheel', (event) => {
    scrollScriptingSourceHorizontally(event, sourceEditor, textarea);
  }, { passive: false });

  sourceEditor.appendChild(highlightedSource);
  sourceEditor.appendChild(textarea);

  const status = document.createElement('div');
  status.className = 'hvy-scripting-status';

  const logDetail = document.createElement('pre');
  logDetail.className = 'hvy-scripting-log-detail';

  root.appendChild(head);
  root.appendChild(sourceEditor);
  root.appendChild(status);
  root.appendChild(logDetail);

  return { root, handles: { textarea, highlightedCode, status, logDetail } };
}

function buildReaderDom(): { root: HTMLDivElement; handles: ReaderHandles } {
  const root = document.createElement('div');
  root.className = 'hvy-scripting-reader-shell';

  const summary = document.createElement('div');
  summary.className = 'hvy-scripting-reader-summary';

  const detail = document.createElement('pre');
  detail.className = 'hvy-scripting-error-detail';

  root.appendChild(summary);
  root.appendChild(detail);

  return {
    root,
    handles: {
      shell: root,
      summary,
      detail,
    },
  };
}

interface ScriptingState {
  lastResult: { ok: boolean; error?: string; errorDetail?: string; stepsExecuted: number; stepBudget: number; linesExecuted?: number; toolCalls: number; logs?: string[] } | null;
  sourceSignature: string;
}

const scriptingState = new WeakMap<HTMLElement, ScriptingState>();
const scriptingResultCaches = new WeakMap<HvyPluginContext['rawDocument'], Map<string, ScriptingState>>();

function getScriptingResultCacheKey(sectionKey: string, blockId: string): string {
  return `${sectionKey}|${blockId}`;
}

function getScriptingResultCache(rawDocument: HvyPluginContext['rawDocument']): Map<string, ScriptingState> {
  let cache = scriptingResultCaches.get(rawDocument);
  if (!cache) {
    cache = new Map();
    scriptingResultCaches.set(rawDocument, cache);
  }
  return cache;
}

function getScriptingVisualDescription(
  document: HvyPluginContext['rawDocument'],
  block: HvyPluginContext['block']
): string {
  const sectionKey = findSectionKeyForScriptingBlock(document.sections, block);
  if (!sectionKey) {
    return '';
  }
  const cached = scriptingResultCaches.get(document)?.get(getScriptingResultCacheKey(sectionKey, block.id));
  const result = cached?.sourceSignature === block.text ? cached.lastResult : null;
  if (!result || result.ok) {
    return '';
  }
  const logs = result.logs ?? [];
  return [
    `Script error: ${result.error ?? 'unknown error'}`,
    ...(logs.length > 0 ? ['Logs:', ...logs.map((entry, index) => `${index + 1}: ${entry}`)] : []),
    ...(result.errorDetail && result.errorDetail !== result.error ? [`Details: ${result.errorDetail}`] : []),
  ].join('\n');
}

function findSectionKeyForScriptingBlock(
  sections: HvyPluginContext['rawDocument']['sections'],
  target: HvyPluginContext['block']
): string {
  for (const section of sections) {
    let found = false;
    visitBlocksInList(section.blocks, (candidate) => {
      if (candidate === target) {
        found = true;
      }
    });
    if (found) {
      return section.key;
    }
  }
  return '';
}

export function storeScriptingResult(
  rawDocument: HvyPluginContext['rawDocument'],
  sectionKey: string,
  blockId: string,
  result: { ok: boolean; error?: string; errorDetail?: string; stepsExecuted: number; stepBudget: number; linesExecuted?: number; toolCalls: number; logs?: string[] },
  sourceSignature = ''
): void {
  getScriptingResultCache(rawDocument).set(getScriptingResultCacheKey(sectionKey, blockId), { lastResult: result, sourceSignature });
}

export function clearScriptingResults(rawDocument: HvyPluginContext['rawDocument']): void {
  scriptingResultCaches.delete(rawDocument);
}

export function setScriptingResult(
  rawDocument: HvyPluginContext['rawDocument'],
  element: HTMLElement,
  result: { ok: boolean; error?: string; errorDetail?: string; stepsExecuted: number; stepBudget: number; linesExecuted?: number; toolCalls: number; logs?: string[] },
  sourceSignature = element.dataset.scriptingSourceSignature ?? ''
): void {
  scriptingState.set(element, { lastResult: result, sourceSignature });
  const sectionKey = element.dataset.scriptingSectionKey;
  const blockId = element.dataset.scriptingBlockId;
  if (sectionKey && blockId) {
    getScriptingResultCache(rawDocument).set(getScriptingResultCacheKey(sectionKey, blockId), { lastResult: result, sourceSignature });
  }
  const status = element.querySelector<HTMLDivElement>('.hvy-scripting-status');
  const logs = result.logs ?? [];
  if (status) {
    if (result.ok) {
      const logSuffix = logs.length > 0 ? `, ${logs.length} log${logs.length === 1 ? '' : 's'}` : '';
      const toolSuffix = result.toolCalls > 0 ? ` with ${result.toolCalls} tool call${result.toolCalls === 1 ? '' : 's'}` : '';
      status.textContent = `Script ran ${result.stepsExecuted.toLocaleString()}/${result.stepBudget.toLocaleString()} steps${toolSuffix}${logSuffix}.`;
      status.classList.remove('hvy-scripting-status-error');
      status.classList.add('hvy-scripting-status-ok');
    } else {
      status.textContent = `Error: ${result.error ?? 'unknown error'}`;
      status.classList.remove('hvy-scripting-status-ok');
      status.classList.add('hvy-scripting-status-error');
    }
  }
  const logDetail = element.querySelector<HTMLPreElement>('.hvy-scripting-log-detail');
  if (logDetail) {
    if (logs.length > 0) {
      logDetail.textContent = logs.map((entry, index) => `${index + 1}: ${entry}`).join('\n');
      logDetail.classList.add('is-visible');
    } else {
      logDetail.textContent = '';
      logDetail.classList.remove('is-visible');
    }
  }

  const readerShell = element.querySelector<HTMLDivElement>('.hvy-scripting-reader-shell');
  const readerSummary = element.querySelector<HTMLDivElement>('.hvy-scripting-reader-summary');
  const readerDetail = element.querySelector<HTMLPreElement>('.hvy-scripting-error-detail');
  if (readerShell && readerSummary && readerDetail) {
    if (result.ok) {
      readerShell.classList.remove('is-visible');
      readerSummary.textContent = '';
      readerDetail.textContent = '';
    } else {
      readerShell.classList.add('is-visible');
      readerSummary.textContent = `Script error: ${result.error ?? 'unknown error'}`;
      const logText = logs.length > 0 ? `Logs:\n${logs.map((entry, index) => `${index + 1}: ${entry}`).join('\n')}\n\n` : '';
      readerDetail.textContent = `${logText}${result.errorDetail ?? result.error ?? 'unknown error'}`;
    }
  }
}

function build(ctx: HvyPluginContext): HvyPluginInstance {
  const root = document.createElement('div');
  root.className = `hvy-scripting hvy-scripting-${ctx.mode}`;
  root.dataset.scriptingMount = 'true';
  root.dataset.scriptingSectionKey = ctx.sectionKey;
  root.dataset.scriptingBlockId = ctx.block.id;
  root.dataset.scriptingSourceSignature = ctx.block.text;

  if (ctx.mode === 'reader') {
    const { root: readerRoot } = buildReaderDom();
    root.appendChild(readerRoot);
    return {
      element: root,
      refresh: () => {
        const cached = getFreshScriptingResult(ctx.rawDocument, root, ctx.sectionKey, ctx.block.id, ctx.block.text);
        if (cached?.lastResult) {
          setScriptingResult(ctx.rawDocument, root, cached.lastResult);
        }
      },
    };
  }

  const { root: editorRoot, handles } = buildEditorDom(ctx);
  root.appendChild(editorRoot);

  const sync = () => {
    root.dataset.scriptingSourceSignature = ctx.block.text;
    const active = document.activeElement;
    if (handles.textarea !== active && handles.textarea.value !== ctx.block.text) {
      handles.textarea.value = ctx.block.text;
    }
    refreshHighlightedSource(handles.textarea, handles.highlightedCode);
    const cached = getFreshScriptingResult(ctx.rawDocument, root, ctx.sectionKey, ctx.block.id, ctx.block.text);
    if (cached?.lastResult) {
      setScriptingResult(ctx.rawDocument, root, cached.lastResult);
    }
  };

  sync();

  // Plugin factories run before their element replaces the mount placeholder,
  // so repeat the font-dependent width measurement once styles are available.
  const mountWindow = root.ownerDocument.defaultView;
  let postMountFrame = mountWindow?.requestAnimationFrame(() => {
    postMountFrame = undefined;
    sync();
  });

  return {
    element: root,
    refresh: sync,
    unmount: () => {
      if (postMountFrame !== undefined) {
        mountWindow?.cancelAnimationFrame(postMountFrame);
      }
    },
  };
}

export const scriptingPluginFactory: HvyPluginFactory = build;

interface ScriptingTarget {
  sectionKey: string;
  blockId: string;
  source: string;
  editorOnly: boolean;
  pluginVersion: string;
  maxLines?: number;
  componentId: string;
  libraries: ScriptingLibraryName[];
}

interface ScriptedDocumentState {
  signature: string;
  snapshot: string;
  componentFingerprints: ScriptingComponentFingerprints | null;
  databaseRevision: number;
}

// Keyed by document rather than held at module level so a remount (or a second
// mount) gets a fresh run instead of inheriting another mount's dedupe state.
const scriptedDocumentStates = new WeakMap<HvyDocumentHookContext['document'], ScriptedDocumentState>();

function getScriptingPluginLibraries(pluginConfig: JsonObject | null | undefined): ScriptingLibraryName[] {
  const raw = Array.isArray(pluginConfig?.libraries) ? pluginConfig.libraries : [];
  const allowed = new Set(SCRIPTING_LIBRARY_OPTIONS);
  return raw.filter((item): item is ScriptingLibraryName => typeof item === 'string' && allowed.has(item as ScriptingLibraryName));
}

function visitBlocksInSection(
  section: { key: string; blocks: Array<{ id: string; text: string; schema: { id?: string; component: string; plugin: string; pluginConfig?: JsonObject } }> },
  sectionKey: string,
  out: ScriptingTarget[]
): void {
  visitBlocksInList(section.blocks as never, (block) => {
    if (block.schema.component === 'plugin' && block.schema.plugin === SCRIPTING_PLUGIN_ID) {
      out.push({
        sectionKey,
        blockId: block.id,
        source: block.text ?? '',
        editorOnly: block.schema.editorOnly === true,
        componentId: typeof block.schema.id === 'string' ? block.schema.id : '',
        pluginVersion: getScriptingPluginVersion(block.schema.pluginConfig),
        maxLines: getScriptingPluginMaxLines(block.schema.pluginConfig),
        libraries: getScriptingPluginLibraries(block.schema.pluginConfig),
      });
    }
  });
}

export function getRunnableScriptingTargetsForView(
  targets: ScriptingTarget[],
  view: HvyDocumentHookContext['view']
): ScriptingTarget[] {
  // AI is both a viewing and an editing surface, so it runs viewer and editor scripts.
  if (view === 'ai') {
    return targets;
  }
  if (view === 'editor') {
    return targets.filter((target) => target.editorOnly);
  }
  return targets.filter((target) => !target.editorOnly);
}

function createPreviousComponents(
  snapshot: string,
  fingerprints: ScriptingComponentFingerprints | null,
  extension: HvyDocumentHookContext['document']['extension']
): PreviousScriptingComponents {
  let loaded: HvyDocumentHookContext['document'] | null = null;
  return {
    fingerprints,
    loadDocument: () => (loaded ??= deserializeDocument(snapshot, extension)),
  };
}

async function runDocumentScriptingHooksForView(ctx: HvyDocumentHookContext): Promise<void> {
  let hookRuntime: StateRuntime | null = null;
  try {
    const active = getActiveStateRuntime();
    if (active.state.document === ctx.document) {
      hookRuntime = active;
    }
  } catch {
    // Standalone hook runs may not have an active state runtime.
  }
  const isLoad = ctx.changeReason === 'load';
  const previousState = isLoad ? null : scriptedDocumentStates.get(ctx.document) ?? null;
  const previousDatabaseRevision = isLoad
    ? getDatabaseChangeRevision(ctx.document)
    : previousState?.databaseRevision ?? 0;
  const databaseChanges = getDatabaseChangesSince(ctx.document, previousDatabaseRevision);
  if (isLoad) {
    clearScriptingResults(ctx.document);
    ctx.refreshPlugins(SCRIPTING_PLUGIN_ID);
  }
  const targets: ScriptingTarget[] = [];
  for (const section of ctx.document.sections) {
    visitBlocksInSection(section as never, section.key, targets);
  }
  const runnableTargets = getRunnableScriptingTargetsForView(targets, ctx.view);
  const scriptSignature = targets
    .map((target) => `${target.sectionKey}\u0000${target.blockId}\u0000${target.editorOnly ? 'editor' : 'document'}\u0000${target.pluginVersion}\u0000${target.libraries.join(',')}\u0000${target.source}`)
    .join('\u0001');
  const signature = `${ctx.view}\u0002${scriptSignature}\u0002${ctx.serializedDocument}\u0002database:${getDatabaseChangeRevision(ctx.document)}`;
  if (previousState?.signature === signature) {
    return;
  }
  const previousComponents = previousState?.snapshot
    ? createPreviousComponents(previousState.snapshot, previousState.componentFingerprints, ctx.document.extension)
    : null;
  const scriptedState: ScriptedDocumentState = {
    signature,
    snapshot: '',
    componentFingerprints: null,
    databaseRevision: previousState?.databaseRevision ?? previousDatabaseRevision,
  };
  scriptedDocumentStates.set(ctx.document, scriptedState);
  for (const target of runnableTargets) {
    if (!ctx.isCurrentDocument()) {
      return;
    }
    const result = await runUserScript({
      document: ctx.document,
      previousComponents,
      source: target.source,
      componentId: target.componentId,
      pluginVersion: target.pluginVersion,
      maxLines: target.maxLines,
      changeReason: ctx.changeReason,
      renderOnMutation: !ctx.hostRendersAfter,
      fromDocumentHook: true,
      libraries: target.libraries,
      databaseChanges,
      stateRuntime: hookRuntime,
      callbackOwnerKey: getScriptingResultCacheKey(target.sectionKey, target.blockId),
      onCallbackError: (callbackResult) => {
        if (!ctx.isCurrentDocument()) return;
        storeScriptingResult(
          ctx.document,
          target.sectionKey,
          target.blockId,
          callbackResult,
          target.source
        );
        ctx.refreshPlugins(SCRIPTING_PLUGIN_ID);
      },
    });
    console.debug('[hvy:scripting] script run', {
      changeReason: ctx.changeReason,
      sectionKey: target.sectionKey,
      blockId: target.blockId,
      componentId: target.componentId,
      pluginVersion: target.pluginVersion,
      ok: result.ok,
      stepsExecuted: result.stepsExecuted,
      stepBudget: result.stepBudget,
      toolCalls: result.toolCalls,
      error: result.error,
    });
    if (!ctx.isCurrentDocument()) {
      return;
    }
    storeScriptingResult(ctx.document, target.sectionKey, target.blockId, result, target.source);
  }
  if (ctx.isCurrentDocument()) {
    const tracksUpdatedComponents = runnableTargets.some((target) => target.source.includes('get_updated_components'));
    ctx.onSettled((serializedDocument, { settledCleanly }) => {
      if (!settledCleanly) {
        scriptedState.snapshot = previousState ? previousState.snapshot : ctx.serializedDocument;
        scriptedState.componentFingerprints = previousState ? previousState.componentFingerprints : null;
        return;
      }
      scriptedState.snapshot = serializedDocument;
      scriptedState.componentFingerprints = tracksUpdatedComponents
        ? captureScriptingComponentFingerprints(ctx.document)
        : null;
    });
    scriptedState.databaseRevision = databaseChanges.revision;
  }
  ctx.refreshPlugins(SCRIPTING_PLUGIN_ID);
}

const scriptingDocumentHook = {
  priority: 0,
  run: runDocumentScriptingHooksForView,
};

export const scriptingPlugin: HvyPlugin = {
  ...createBuiltInPluginMetadata(SCRIPTING_PLUGIN_ID),
  displayName: 'Scripting',
  mount: { strategy: 'immediate' },
  advancedComponent: true,
  documentation: {
    filename: 'about-scripting.txt',
    text: scriptingDocumentation,
  },
  aiHint: 'Script-backed component. Executable source is exposed as script.py.',
  aiHelp: [
    `Use \`<!--hvy:plugin {"plugin":"${SCRIPTING_PLUGIN_ID}","pluginConfig":{"version":"${SCRIPTING_PLUGIN_VERSION}"}}-->\`.`,
    'Put executable script source in the component body.',
    'Scripts run as Python/Brython code wrapped in a generated function with a `doc` global, so `return` can stop the script early.',
    'Use `pluginConfig.libraries` to enable checked sandbox libraries such as `random`, `re`, and `datetime` before the script runs.',
    'The checked `random` subset provides `random`, `shuffle`, `choice`, `randrange`, `randint`, `uniform`, `sample`, and `choices`.',
    'Use `pluginConfig.maxSteps` to configure the runtime step budget.',
    'Use the `doc` API for host capabilities: document tools through `doc.tool.TOOL_NAME(**args)`, header helpers, attachment helpers, and plugin-provided APIs.',
    'Use this only when the user explicitly needs a script-backed component.',
  ].join(' '),
  visualDescription: {
    describe: ({ block, rawDocument }) => getScriptingVisualDescription(rawDocument, block),
  },
  create: scriptingPluginFactory,
  hooks: {
    documentLoad: scriptingDocumentHook,
    documentChange: scriptingDocumentHook,
  },
};

/** @deprecated Use scriptingPlugin. */
export const scriptingPluginRegistration = scriptingPlugin;

function getFreshScriptingResult(
  rawDocument: HvyPluginContext['rawDocument'],
  element: HTMLElement,
  sectionKey: string,
  blockId: string,
  sourceSignature: string
): ScriptingState | null {
  const existing = scriptingState.get(element)
    ?? scriptingResultCaches.get(rawDocument)?.get(getScriptingResultCacheKey(sectionKey, blockId))
    ?? null;
  if (!existing || existing.sourceSignature !== sourceSignature) {
    return null;
  }
  return existing;
}

export function findScriptingMounts(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-scripting-mount="true"]'));
}
