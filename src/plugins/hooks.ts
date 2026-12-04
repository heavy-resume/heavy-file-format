import { getActiveStateRuntime, getRenderApp, runWithStateRuntime, runWithStateRuntimeAsync, state, type StateRuntime } from '../state';
import { serializeDocument } from '../serialization';
import type { VisualDocument } from '../types';
import { holdDocumentChangeFlush, notifyDocumentMayHaveChanged } from '../document-change';
import { elapsedMs, logPerfTrace, nowMs } from '../perf-trace';
import { refreshMountedPlugins } from './mount';
import { getHostPlugins } from './registry';
import { getDatabaseChangeRevision } from '../database-change-tracker';
import { beginReactiveScriptHistory, noteScriptHistoryChange } from '../script-history-step';
import type {
  HvyDocumentHookContext,
  HvyDocumentHookSettledInfo,
  HvyPlugin,
  HvyPluginHookChangeReason,
  HvyPluginHookHandler,
  HvyPluginHooks,
} from './types';

type DocumentHookName = keyof Pick<HvyPluginHooks, 'documentLoad' | 'documentChange'>;

interface OrderedHookHandler {
  handler: HvyPluginHookHandler;
  pluginOrder: number;
  handlerOrder: number;
}

interface PendingFollowUpRun {
  changeReason: HvyPluginHookChangeReason;
  hostRendersAfter: boolean;
  promise: Promise<PluginDocumentHookResult>;
  resolve: (result: PluginDocumentHookResult) => void;
  reject: (error: unknown) => void;
}

interface HookRuntimeState {
  lastHookDocument: VisualDocument | null;
  lastHookSignature: string;
  hookRun: Promise<void>;
  inFlightHookRuns: number;
  syncHookCallDepth: number;
  pendingFollowUp: PendingFollowUpRun | null;
}

export interface PluginDocumentHookResult {
  ran: boolean;
  documentChanged: boolean;
}

const fallbackHookState: HookRuntimeState = {
  lastHookDocument: null,
  lastHookSignature: '',
  hookRun: Promise.resolve(),
  inFlightHookRuns: 0,
  syncHookCallDepth: 0,
  pendingFollowUp: null,
};
const hookStateByRuntime = new WeakMap<StateRuntime, HookRuntimeState>();

function getHookState(): HookRuntimeState {
  try {
    const runtime = getActiveStateRuntime();
    let hookState = hookStateByRuntime.get(runtime);
    if (!hookState) {
      hookState = {
        lastHookDocument: null,
        lastHookSignature: '',
        hookRun: Promise.resolve(),
        inFlightHookRuns: 0,
        syncHookCallDepth: 0,
        pendingFollowUp: null,
      };
      hookStateByRuntime.set(runtime, hookState);
    }
    return hookState;
  } catch {
    return fallbackHookState;
  }
}

function normalizeHandlers(value: HvyPluginHookHandler | HvyPluginHookHandler[] | undefined): HvyPluginHookHandler[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function getOrderedHandlers(hookName: DocumentHookName, plugins: HvyPlugin[]): OrderedHookHandler[] {
  return plugins
    .flatMap((plugin, pluginOrder) =>
      normalizeHandlers(plugin.hooks?.[hookName]).map((handler, handlerOrder) => ({
        handler,
        pluginOrder,
        handlerOrder,
      }))
    )
    .sort((left, right) => {
      const priorityDelta = (right.handler.priority ?? 0) - (left.handler.priority ?? 0);
      if (priorityDelta !== 0) {
        return priorityDelta;
      }
      const pluginDelta = left.pluginOrder - right.pluginOrder;
      if (pluginDelta !== 0) {
        return pluginDelta;
      }
      return left.handlerOrder - right.handlerOrder;
    });
}

function createHookContext(
  runtime: StateRuntime,
  hookState: HookRuntimeState,
  document: VisualDocument,
  changeReason: HvyPluginHookChangeReason,
  hostRendersAfter: boolean,
  serializedDocument: string,
  settledListeners: Array<(serializedDocument: string, info: HvyDocumentHookSettledInfo) => void>
): HvyDocumentHookContext {
  return {
    document,
    view: runtime.state.currentView,
    changeReason,
    hostRendersAfter,
    serializedDocument,
    onSettled: (listener) => settledListeners.push(listener),
    refreshPlugins: (pluginId) => runWithStateRuntime(runtime, () => refreshMountedPlugins(pluginId)),
    requestRerender: () => runWithStateRuntime(runtime, () => {
      hookState.syncHookCallDepth += 1;
      try {
        getRenderApp()();
      } finally {
        hookState.syncHookCallDepth = Math.max(0, hookState.syncHookCallDepth - 1);
      }
    }),
    isCurrentDocument: () => runtime.state.document === document,
  };
}

async function runHookHandlers(hookName: DocumentHookName, ctx: HvyDocumentHookContext, runtime: StateRuntime): Promise<void> {
  const { hookState, handlers } = runWithStateRuntime(runtime, () => ({
    hookState: getHookState(),
    handlers: getOrderedHandlers(hookName, getHostPlugins()),
  }));
  for (const { handler } of handlers) {
    if (!ctx.isCurrentDocument()) {
      return;
    }
    try {
      hookState.syncHookCallDepth += 1;
      let runResult: void | Promise<void>;
      try {
        runResult = runWithStateRuntime(runtime, () => handler.run(ctx));
      } finally {
        hookState.syncHookCallDepth = Math.max(0, hookState.syncHookCallDepth - 1);
      }
      await runWithStateRuntimeAsync(runtime, () => Promise.resolve(runResult));
    } catch {
      // A plugin hook should not prevent later document lifecycle handling.
    }
  }
}

function clearPendingFollowUp(hookState: HookRuntimeState): void {
  const pending = hookState.pendingFollowUp;
  if (!pending) {
    return;
  }
  hookState.pendingFollowUp = null;
  pending.resolve({ ran: false, documentChanged: false });
}

export function resetPluginDocumentHookState(): void {
  const hookState = getHookState();
  clearPendingFollowUp(hookState);
  hookState.lastHookDocument = null;
  hookState.lastHookSignature = '';
  hookState.hookRun = Promise.resolve();
  hookState.inFlightHookRuns = 0;
  hookState.syncHookCallDepth = 0;
}

// History restores (undo, redo, rollback) return the document to a state that
// already includes the output of the hooks that ran for it, so they adopt the
// restored document as current instead of reloading or rerunning hooks.
export function markPluginDocumentHooksCurrent(): void {
  const hookState = getHookState();
  clearPendingFollowUp(hookState);
  hookState.lastHookDocument = state.document;
  hookState.lastHookSignature = getHookSignature(state.document);
}

// The view is part of the signature because hooks receive it and may behave
// differently per view; entering another view must rerun them.
function getHookSignature(document: VisualDocument, serializedDocument = serializeDocument(document)): string {
  return `${state.currentView}\u0000${serializedDocument}\u0000database:${getDatabaseChangeRevision(document)}`;
}

function queueFollowUpRun(
  hookState: HookRuntimeState,
  changeReason: HvyPluginHookChangeReason,
  hostRendersAfter: boolean
): Promise<PluginDocumentHookResult> {
  if (hookState.pendingFollowUp) {
    if (changeReason !== 'unknown') {
      hookState.pendingFollowUp.changeReason = changeReason;
    }
    hookState.pendingFollowUp.hostRendersAfter =
      hookState.pendingFollowUp.hostRendersAfter || hostRendersAfter;
    return hookState.pendingFollowUp.promise;
  }
  let resolveFollowUp!: (result: PluginDocumentHookResult) => void;
  let rejectFollowUp!: (error: unknown) => void;
  const promise = new Promise<PluginDocumentHookResult>((resolve, reject) => {
    resolveFollowUp = resolve;
    rejectFollowUp = reject;
  });
  hookState.pendingFollowUp = {
    changeReason,
    hostRendersAfter,
    promise,
    resolve: resolveFollowUp,
    reject: rejectFollowUp,
  };
  return promise;
}

export interface PluginDocumentHookRunOptions {
  /** The caller renders once after the hooks settle; see HvyDocumentHookContext.hostRendersAfter. */
  hostRendersAfter?: boolean;
  /** The document's text, when the caller serialized it in the same synchronous step. */
  serializedDocument?: string;
  /** True when the edit originated from async work owned by an active document hook. */
  fromDocumentHook?: boolean;
}

export function runPluginDocumentHooks(
  changeReason: HvyPluginHookChangeReason = 'unknown',
  options: PluginDocumentHookRunOptions = {}
): Promise<PluginDocumentHookResult> {
  const runtime = getActiveStateRuntime();
  const hookState = getHookState();
  const document = state.document;
  const isHookOwned = hookState.syncHookCallDepth > 0 || options.fromDocumentHook === true;

  if (isHookOwned && hookState.inFlightHookRuns > 0) {
    // Advance the baseline for hook-owned edits when no external follow-up is queued,
    // so incidental UI rerenders mid-run do not mistake hook output for an external edit.
    if (!hookState.pendingFollowUp && hookState.lastHookDocument === document && options.serializedDocument !== undefined) {
      hookState.lastHookSignature = getHookSignature(document, options.serializedDocument);
    }
    logPerfTrace('plugin-document-hooks:skip', {
      changeReason,
      skipReason: 'nested-hook-run',
      signatureMs: 0,
    });
    return Promise.resolve({ ran: false, documentChanged: false });
  }

  const signatureStartedAt = nowMs();
  const serializedDocument = options.serializedDocument ?? serializeDocument(document);
  const signature = getHookSignature(document, serializedDocument);
  const signatureMs = elapsedMs(signatureStartedAt);
  const hookName: DocumentHookName | null = hookState.lastHookDocument !== document
    ? 'documentLoad'
    : hookState.lastHookSignature !== signature
      ? 'documentChange'
      : null;

  if (hookState.inFlightHookRuns > 0) {
    if (!hookName) {
      logPerfTrace('plugin-document-hooks:skip', {
        changeReason,
        skipReason: 'unchanged-document-signature',
        signatureMs,
      });
      const activeRun = hookState.pendingFollowUp ? hookState.pendingFollowUp.promise : hookState.hookRun;
      return activeRun.then(() => ({ ran: false, documentChanged: false }));
    }
    return queueFollowUpRun(hookState, changeReason, options.hostRendersAfter === true);
  }

  hookState.lastHookDocument = document;
  hookState.lastHookSignature = signature;

  if (!hookName) {
    logPerfTrace('plugin-document-hooks:skip', {
      changeReason,
      skipReason: 'unchanged-document-signature',
      signatureMs,
    });
    return hookState.hookRun.then(() => ({ ran: false, documentChanged: false }));
  }

  const settledListeners: Array<(serializedDocument: string, info: HvyDocumentHookSettledInfo) => void> = [];
  const ctx = createHookContext(
    runtime,
    hookState,
    document,
    hookName === 'documentLoad' ? 'load' : changeReason,
    options.hostRendersAfter === true,
    serializedDocument,
    settledListeners
  );
  const releaseChangeFlush = holdDocumentChangeFlush(runtime);
  let settledDocumentText: string | undefined;
  hookState.inFlightHookRuns += 1;
  const hookResult = hookState.hookRun.then(async (): Promise<PluginDocumentHookResult> => {
    const startedAt = nowMs();
    logPerfTrace('plugin-document-hooks:start', {
      hookName,
      changeReason,
      signatureMs,
    });
    try {
      runWithStateRuntime(runtime, () => {
        // Hook output joins the undo step of the change that triggered the hooks.
        beginReactiveScriptHistory();
      });
      await runHookHandlers(hookName, ctx, runtime);
      const hasPendingFollowUp = hookState.pendingFollowUp !== null;
      const result = runWithStateRuntime(runtime, (): PluginDocumentHookResult => {
        if (ctx.isCurrentDocument()) {
          const settledText = serializeDocument(document);
          settledDocumentText = settledText;
          settledListeners.forEach((listener) => listener(settledText, { settledCleanly: !hasPendingFollowUp }));
          const nextSignature = getHookSignature(document, settledDocumentText);
          if (!hasPendingFollowUp) {
            hookState.lastHookDocument = document;
            hookState.lastHookSignature = nextSignature;
          }
          const documentChanged = nextSignature !== signature;
          if (documentChanged) {
            noteScriptHistoryChange();
            notifyDocumentMayHaveChanged(`document-hook:${ctx.changeReason}`, 'script', { authoritative: true });
          }
          return { ran: true, documentChanged };
        }
        return { ran: true, documentChanged: true };
      });
      logPerfTrace('plugin-document-hooks:end', {
        hookName,
        changeReason,
        elapsedMs: elapsedMs(startedAt),
        signatureMs,
      });
      return result;
    } finally {
      hookState.inFlightHookRuns = Math.max(0, hookState.inFlightHookRuns - 1);
      if (hookState.inFlightHookRuns === 0 && hookState.pendingFollowUp) {
        const nextFollowUp = hookState.pendingFollowUp;
        hookState.pendingFollowUp = null;
        runWithStateRuntime(runtime, () =>
          runPluginDocumentHooks(nextFollowUp.changeReason, { hostRendersAfter: nextFollowUp.hostRendersAfter })
        ).then(nextFollowUp.resolve, nextFollowUp.reject);
      }
    }
  });
  hookState.hookRun = hookResult.then(() => undefined);
  void hookResult.finally(() => runWithStateRuntime(runtime, () => releaseChangeFlush(settledDocumentText)));
  return hookResult;
}
