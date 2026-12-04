import { loadBrython, getBrython, getBrythonWindow } from './brython-loader';
import { instrumentPythonSource, stripPythonImports, wrapPythonSourceInFunction } from './python-source';
import {
  buildPythonProgram,
  getScriptingTraceLabel,
  SCRIPTING_LIBRARY_OPTIONS,
  type ScriptingLibraryName,
} from './python-program';
import { createScriptingRegexBridge, type HvyScriptingRegexBridge } from './regex-bridge';
import { loadScriptingHashlibBridge, type HvyScriptingHashlibBridge } from './hashlib-bridge';
import { cleanScriptingErrorDetail, summarizeScriptingError } from './script-error-text';
import { checkScriptSourcePolicy } from './script-source-policy';
import { createScriptingRuntime, type ScriptingDbApi, type ScriptingFormApi, type ScriptingRuntime } from './runtime';
import { createScriptingPluginsApi } from './plugin-apis';
import type { HvyPdfExportRuleRecorder } from '../../pdf-export/types';
import type { VisualDocument } from '../../types';
import type { HvyPluginHookChangeReason } from '../types';
import {
  buildScriptingVersionMismatchMessage,
  comparePluginVersions,
  getScriptingPluginVersion,
  SCRIPTING_PLUGIN_VERSION,
} from './version';
import { hasDocumentDatabaseTables } from '../database-table-targets';
import { notifyDocumentMayHaveChanged } from '../../document-change';
import { runPluginDocumentHooks } from '../hooks';
import { getActiveStateRuntime, runWithStateRuntime, type StateRuntime } from '../../state';
import { beginScriptHistoryRun, noteScriptHistoryChange } from '../../script-history-step';
import {
  beginScriptCycleExecution,
  createScriptInvocationIdentity,
  type ScriptCycleExecution,
} from './cycle-coordinator';
import type { DatabaseChangeSnapshot } from '../../database-change-tracker';
import type { PreviousScriptingComponents } from './updated-components';
import {
  HvyDisposedCallbackError,
  isScriptingCallbackRuntimeDisposed,
  registerScriptingCallbackCleanup,
  replaceScriptingCallbackCleanups,
  type HvyDisposedCallbackReason,
} from './callback-lifecycle';
import {
  normalizeBrythonHostArguments,
  normalizeBrythonHostValue,
} from './brython-host-values';

// Counter for unique runtime ids — each script run gets its own slot on the
// shared __HVY_SCRIPTING__ global so concurrent runs don't collide.
let runtimeCounter = 0;
let compiledProgramCounter = 0;
const programSources = new Map<string, string>();

type HvyScriptingValueKind = 'array' | 'object' | 'bytes' | 'function' | 'other';

// Lets the Python argument helpers classify JavaScript-backed values a script
// holds (rows, plugin results, attachment bytes), which Python cannot inspect.
function getScriptingValueKind(value: unknown): HvyScriptingValueKind {
  if (typeof value === 'function') return 'function';
  if (!value || typeof value !== 'object') return 'other';
  if (Array.isArray(value)) return 'array';
  const realmWindow = getBrythonWindow();
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof realmWindow.ArrayBuffer) return 'bytes';
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === realmWindow.Object.prototype || prototype === null ? 'object' : 'other';
}

interface HvyScriptingGlobal {
  runtimes: Record<string, ScriptingRuntime>;
  sources: Record<string, string>;
  instrumentedSources: Record<string, string>;
  errors: Record<string, string | null>;
  results: Record<string, unknown>;
  callbacks: Record<string, () => void>;
  regex: HvyScriptingRegexBridge;
  /** Set once a program enabling the checked `hashlib` library first runs. */
  hashlib?: HvyScriptingHashlibBridge;
  sourcePolicyError(source: string): string | null;
  valueKind(value: unknown): HvyScriptingValueKind;
  traceFilenames: Record<string, string>;
  injectedGlobals: Record<string, Array<[string, ScriptingInjectedValue]>>;
  /** Runtime id of the program about to execute; the program reads it first. */
  startingRuntimeId: string | null;
  compiledCode: Map<string, unknown>;
  getCompiledCode(key: string): unknown;
  rememberCompiledCode(key: string, code: unknown): void;
  compiledPrograms: Map<string, { source: string; scriptId: string; execute: () => unknown }>;
}

type ScriptingInjectedValue = string | number | boolean | null;

// Compiled user code is keyed by trace filename + source, so editing a script
// keeps adding entries; drop the least recently used ones past this size.
const COMPILED_CODE_LIMIT = 256;

// The step budget stops runaway execution, not long-lived callbacks: one that has
// been quiet this long starts its next call with a full budget.
const CALLBACK_BUDGET_RESET_GAP_MS = 3_000;

function getCompiledCode(cache: Map<string, unknown>, key: string): unknown {
  const code = cache.get(key);
  if (code === undefined) {
    return null;
  }
  cache.delete(key);
  cache.set(key, code);
  return code;
}

function rememberCompiledCode(cache: Map<string, unknown>, key: string, code: unknown): void {
  cache.set(key, code);
  while (cache.size > COMPILED_CODE_LIMIT) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    cache.delete(oldestKey);
  }
}

function toScriptingInjectedValue(value: unknown): ScriptingInjectedValue {
  if (value === null || typeof value === 'undefined') {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return String(value);
}

interface LoadedScriptingDbRuntime {
  api: ScriptingDbApi;
  settleUnfinishedTransaction(outcome: 'commit' | 'rollback'): boolean;
  dispose(): void;
}

declare global {
  interface Window {
    __HVY_SCRIPTING__?: HvyScriptingGlobal;
  }
}

function getScriptingGlobal(): HvyScriptingGlobal {
  const realmWindow = getBrythonWindow() as Window & { __HVY_SCRIPTING__?: HvyScriptingGlobal };
  if (!realmWindow.__HVY_SCRIPTING__) {
    realmWindow.__HVY_SCRIPTING__ = {
      runtimes: {},
      sources: {},
      instrumentedSources: {},
      errors: {},
      results: {},
      callbacks: {},
      regex: createScriptingRegexBridge(),
      sourcePolicyError: (source) => checkScriptSourcePolicy(source)?.message ?? null,
      valueKind: getScriptingValueKind,
      traceFilenames: {},
      injectedGlobals: {},
      startingRuntimeId: null,
      compiledCode: new Map(),
      getCompiledCode: (key) => getCompiledCode(realmWindow.__HVY_SCRIPTING__!.compiledCode, key),
      rememberCompiledCode: (key, code) => rememberCompiledCode(realmWindow.__HVY_SCRIPTING__!.compiledCode, key, code),
      compiledPrograms: new Map(),
    };
  }
  if (!realmWindow.__HVY_SCRIPTING__.callbacks) {
    realmWindow.__HVY_SCRIPTING__.callbacks = {};
  }
  if (!realmWindow.__HVY_SCRIPTING__.instrumentedSources) {
    realmWindow.__HVY_SCRIPTING__.instrumentedSources = {};
  }
  if (!realmWindow.__HVY_SCRIPTING__.results) {
    realmWindow.__HVY_SCRIPTING__.results = {};
  }
  if (!realmWindow.__HVY_SCRIPTING__.regex) {
    realmWindow.__HVY_SCRIPTING__.regex = createScriptingRegexBridge();
  }
  if (!realmWindow.__HVY_SCRIPTING__.valueKind) {
    realmWindow.__HVY_SCRIPTING__.valueKind = getScriptingValueKind;
  }
  if (!realmWindow.__HVY_SCRIPTING__.traceFilenames) {
    realmWindow.__HVY_SCRIPTING__.traceFilenames = {};
  }
  if (!realmWindow.__HVY_SCRIPTING__.injectedGlobals) {
    realmWindow.__HVY_SCRIPTING__.injectedGlobals = {};
  }
  if (!realmWindow.__HVY_SCRIPTING__.compiledCode) {
    realmWindow.__HVY_SCRIPTING__.compiledCode = new Map();
    realmWindow.__HVY_SCRIPTING__.getCompiledCode = (key) => getCompiledCode(realmWindow.__HVY_SCRIPTING__!.compiledCode, key);
    realmWindow.__HVY_SCRIPTING__.rememberCompiledCode = (key, code) => rememberCompiledCode(realmWindow.__HVY_SCRIPTING__!.compiledCode, key, code);
  }
  if (!realmWindow.__HVY_SCRIPTING__.compiledPrograms) {
    realmWindow.__HVY_SCRIPTING__.compiledPrograms = new Map();
  }
  return realmWindow.__HVY_SCRIPTING__;
}


function shouldSuppressBrythonConsoleNoise(args: unknown[]): boolean {
  const first = args[0];
  return typeof first === 'string' && first.startsWith('method from func w-o $infos');
}

function withSuppressedBrythonConsoleNoise(run: () => void): void {
  const realmConsole = getBrythonWindow().console;
  const targets = realmConsole && realmConsole !== console ? [console, realmConsole] : [console];
  const originals = targets.map((target) => ({
    target,
    log: target.log,
    warn: target.warn,
    error: target.error,
  }));

  for (const { target, log, warn, error } of originals) {
    target.log = (...args: unknown[]) => {
      if (!shouldSuppressBrythonConsoleNoise(args)) {
        log.apply(target, args);
      }
    };
    target.warn = (...args: unknown[]) => {
      if (!shouldSuppressBrythonConsoleNoise(args)) {
        warn.apply(target, args);
      }
    };
    target.error = (...args: unknown[]) => {
      if (!shouldSuppressBrythonConsoleNoise(args)) {
        error.apply(target, args);
      }
    };
  }

  try {
    run();
  } finally {
    for (const { target, log, warn, error } of originals) {
      target.log = log;
      target.warn = warn;
      target.error = error;
    }
  }
}

function shouldInitializeScriptingDb(document: VisualDocument, source: string): boolean {
  if (hasDocumentDatabaseTables(document)) {
    return true;
  }
  return /\bdoc\s*\.\s*db\b|\bdb\b/u.test(source);
}


// Translating the wrapper program to JavaScript dominates a short run, so each
// library set's program is translated once. Every execution binds a fresh
// module dict, so callbacks from earlier runs keep their own wrapper globals.
function executeCachedPythonProgram(
  scripting: HvyScriptingGlobal,
  libraries: readonly ScriptingLibraryName[],
  runtimeId: string,
): void {
  const cacheKey = libraries.join(',');
  let source = programSources.get(cacheKey);
  if (source === undefined) {
    source = buildPythonProgram(libraries);
    programSources.set(cacheKey, source);
  }
  // The shared global outlives this module (hot reloads, several bundles), so
  // a program translated from other wrapper source is translated again.
  let cached = scripting.compiledPrograms.get(cacheKey);
  if (!cached || cached.source !== source) {
    const brython = getBrython();
    if (typeof brython.python_to_js !== 'function') {
      throw new Error('Brython Python-to-JavaScript compiler API unavailable.');
    }
    const scriptId = `hvy_script_program_${++compiledProgramCounter}`;
    const translated = brython.python_to_js(source, scriptId);
    const realmWindow = getBrythonWindow();
    cached = {
      source,
      scriptId,
      execute: new realmWindow.Function(`return ${translated}`) as () => unknown,
    };
    scripting.compiledPrograms.set(cacheKey, cached);
  }
  const previousStartingRuntimeId = scripting.startingRuntimeId;
  scripting.startingRuntimeId = runtimeId;
  try {
    getBrython().imported[cached.scriptId] = {};
    cached.execute();
  } finally {
    scripting.startingRuntimeId = previousStartingRuntimeId;
  }
}


export interface ScriptingRunResult {
  ok: boolean;
  error?: string;
  errorDetail?: string;
  stepsExecuted: number;
  stepBudget: number;
  /** @deprecated Use stepsExecuted. */
  linesExecuted: number;
  toolCalls: number;
  logs?: string[];
  returnValue?: unknown;
}

export interface RunUserScriptOptions {
  document: VisualDocument;
  previousComponents?: PreviousScriptingComponents | null;
  source: string;
  componentId?: string;
  pluginVersion?: string;
  maxLines?: number;
  changeReason?: HvyPluginHookChangeReason;
  /** False when the caller renders after this run; callbacks firing after the run still render. */
  renderOnMutation?: boolean;
  /** True when a trusted user event started this run; see beginScriptCycleExecution. */
  startedByUser?: boolean;
  /** True when this script run is executing as part of an active document hook. */
  fromDocumentHook?: boolean;
  form?: ScriptingFormApi;
  exportRuleRecorder?: HvyPdfExportRuleRecorder;
  injectedGlobals?: Record<string, unknown>;
  libraries?: readonly string[];
  databaseChanges?: DatabaseChangeSnapshot;
  onCallbackError?: (result: ScriptingRunResult) => void;
  stateRuntime?: StateRuntime | null;
  callbackOwnerKey?: string;
}

export async function runUserScript(options: RunUserScriptOptions): Promise<ScriptingRunResult> {
  let stateRuntime: StateRuntime | null = options.stateRuntime ?? null;
  if (!stateRuntime) {
    try {
      const activeStateRuntime = getActiveStateRuntime();
      if (activeStateRuntime.state.document === options.document) {
        stateRuntime = activeStateRuntime;
      }
    } catch {
      // Standalone scripting tests and pre-bootstrap runs do not have an active state runtime.
    }
  }
  const runInOwnerRuntime = <T>(action: () => T): T => (
    stateRuntime ? runWithStateRuntime(stateRuntime, action) : action()
  );

  if (options.source.trim().length === 0) {
    return { ok: true, stepsExecuted: 0, stepBudget: options.maxLines ?? 100_000, linesExecuted: 0, toolCalls: 0 };
  }

  const policyIssue = checkScriptSourcePolicy(options.source);
  if (policyIssue) {
    const error = `${policyIssue.message} (line ${policyIssue.line}, column ${policyIssue.column})`;
    return {
      ok: false,
      error,
      errorDetail: error,
      stepsExecuted: 0,
      stepBudget: options.maxLines ?? 100_000,
      linesExecuted: 0,
      toolCalls: 0,
    };
  }

  const requestedVersion = getScriptingPluginVersion(options.pluginVersion ? { version: options.pluginVersion } : undefined);
  if (comparePluginVersions(requestedVersion, SCRIPTING_PLUGIN_VERSION) > 0) {
    const error = buildScriptingVersionMismatchMessage(requestedVersion);
    return {
      ok: false,
      error,
      errorDetail: error,
      stepsExecuted: 0,
      stepBudget: options.maxLines ?? 100_000,
      linesExecuted: 0,
      toolCalls: 0,
    };
  }

  const requestedLibraries = options.libraries ?? [];
  const libraries = SCRIPTING_LIBRARY_OPTIONS.filter((name) => requestedLibraries.includes(name));
  try {
    await loadBrython();
    if (libraries.includes('hashlib')) {
      getScriptingGlobal().hashlib ??= await loadScriptingHashlibBridge();
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load Brython.',
      errorDetail: error instanceof Error ? error.stack ?? error.message : 'Failed to load Brython.',
      stepsExecuted: 0,
      stepBudget: options.maxLines ?? 100_000,
      linesExecuted: 0,
      toolCalls: 0,
    };
  }

  let dbMutated = false;
  let runtime: ScriptingRuntime | null = null;
  let scriptingDb: LoadedScriptingDbRuntime | null = null;
  if (shouldInitializeScriptingDb(options.document, options.source)) {
    try {
      const { createScriptingDbRuntime } = await import('../db-table');
      scriptingDb = await createScriptingDbRuntime(options.document, () => {
        dbMutated = true;
        runtime?.markDatabaseMutated();
      }, options.databaseChanges);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to initialize document database.',
        errorDetail: error instanceof Error ? error.stack ?? error.message : 'Failed to initialize document database.',
        stepsExecuted: 0,
        stepBudget: options.maxLines ?? 100_000,
        linesExecuted: 0,
        toolCalls: 0,
      };
    }
  }
  let cycleExecution: ScriptCycleExecution | null = null;
  if (stateRuntime) {
    cycleExecution = beginScriptCycleExecution(
      stateRuntime,
      options.document,
      createScriptInvocationIdentity(options.componentId ?? 'hvy-script', options.source),
      { startedByUser: options.startedByUser }
    );
    runWithStateRuntime(stateRuntime, () => beginScriptHistoryRun({ startedByUser: options.startedByUser }));
  }
  let renderCycleExecution = cycleExecution;
  let initialExecutionActive = true;
  let initialFlushActive = true;
  let initialHookRun = null as Promise<unknown> | null;
  let hasPluginCallbacks = false;
  let callbackResourcesActive = true;
  let disposedCallbackReason: HvyDisposedCallbackReason | null = null;
  const callbackIdentity = createScriptInvocationIdentity(
    options.componentId ?? 'hvy-script',
    options.source
  );
  const releaseCallbackResources = (reason: HvyDisposedCallbackReason = 'disposed') => {
    if (!callbackResourcesActive) return;
    callbackResourcesActive = false;
    disposedCallbackReason = reason;
    scriptingDb?.dispose();
  };
  let lastExecutionEndedAt = 0;
  let runningCallbacks = 0;
  let callbackErrorReported = false;
  const reportCallbackError = (error: string) => {
    callbackErrorReported = true;
    options.onCallbackError?.({
      ok: false,
      error: summarizeScriptingError(error),
      errorDetail: cleanScriptingErrorDetail(error),
      stepsExecuted: runtime?.stats.stepsExecuted ?? 0,
      stepBudget: runtime?.stats.stepBudget ?? (options.maxLines ?? 100_000),
      linesExecuted: runtime?.stats.linesExecuted ?? 0,
      toolCalls: runtime?.stats.toolCalls ?? 0,
      logs: [...(runtime?.stats.logs ?? [])],
    });
  };
  runtime = runInOwnerRuntime(() => createScriptingRuntime({
    document: options.document,
    previousComponents: options.previousComponents,
    maxLines: options.maxLines,
    changeReason: options.changeReason,
    renderOnMutation: options.renderOnMutation,
    form: options.form,
    db: scriptingDb?.api,
    stateRuntime,
    plugins: createScriptingPluginsApi(options.document, {
      allowAsync: false,
      requireDocumentPermission: true,
      onMutation: () => runtime?.markMutated(),
      wrapCallback: (callback) => {
        hasPluginCallbacks = true;
        return (...args) => {
          if (!callbackResourcesActive) {
            throw new HvyDisposedCallbackError(disposedCallbackReason ?? 'disposed');
          }
          if (stateRuntime) {
            if (isScriptingCallbackRuntimeDisposed(stateRuntime)) {
              releaseCallbackResources('disposed');
              throw new HvyDisposedCallbackError('disposed');
            }
            if (stateRuntime.state.document !== options.document) {
              releaseCallbackResources('document-changed');
              throw new HvyDisposedCallbackError('document-changed');
            }
          }
          const invokeCallback = () => {
            callbackErrorReported = false;
            let returned = false;
            if (
              runtime
              && !initialExecutionActive
              && runningCallbacks === 0
              && performance.now() - lastExecutionEndedAt >= CALLBACK_BUDGET_RESET_GAP_MS
            ) {
              runtime.stats.stepsExecuted = 0;
              runtime.stats.linesExecuted = 0;
            }
            runningCallbacks += 1;
            try {
              const result = normalizeBrythonHostValue(callback(...normalizeBrythonHostArguments(args)));
              returned = true;
              return result;
            } finally {
              runningCallbacks -= 1;
              lastExecutionEndedAt = performance.now();
              // A sandboxed callback is synchronous, so a transaction it leaves open can never
              // finish later: keep it when the callback succeeded, discard it when it failed.
              if (!initialExecutionActive) {
                try {
                  scriptingDb?.settleUnfinishedTransaction(returned && !callbackErrorReported ? 'commit' : 'rollback');
                } catch (error) {
                  reportCallbackError(error instanceof Error ? error.message : String(error));
                }
              }
            }
          };
          if (initialExecutionActive || !stateRuntime) {
            const result = invokeCallback();
            runtime?.doc.rerender();
            return result;
          }
          const callbackCycle = beginScriptCycleExecution(
            stateRuntime,
            options.document,
            callbackIdentity,
            { startedByPlugin: true }
          );
          const previousRenderCycle = renderCycleExecution;
          renderCycleExecution = callbackCycle;
          try {
            return runWithStateRuntime(stateRuntime, () => {
              beginScriptHistoryRun();
              const result = invokeCallback();
              runtime?.doc.rerender();
              return result;
            });
          } finally {
            renderCycleExecution = previousRenderCycle;
            callbackCycle.complete();
          }
        };
      },
    }),
    exportRuleRecorder: options.exportRuleRecorder,
    onMutationFlushed: ({ rendersAfter, serializedDocument }) => {
      if (!stateRuntime) {
        return;
      }
      return runWithStateRuntime(stateRuntime, () => {
        noteScriptHistoryChange();
        notifyDocumentMayHaveChanged(`script:${options.changeReason ?? 'run'}`, 'script', { authoritative: true });
        // The mutation render waits for these hooks, so scripts they rerun share it.
        const hookRun = runPluginDocumentHooks('script-edit', {
          hostRendersAfter: rendersAfter,
          serializedDocument,
          fromDocumentHook: options.fromDocumentHook === true && initialFlushActive,
        });
        if (initialFlushActive) {
          initialHookRun = hookRun;
        }
        return hookRun;
      });
    },
    beforeMutationRender: () => renderCycleExecution?.beforeMutationRender(),
    onCallbackError: reportCallbackError,
  }));
  const runtimeId = `r${++runtimeCounter}`;
  const scripting = getScriptingGlobal();
  const sanitizedSource = stripPythonImports(options.source, libraries);
  scripting.runtimes[runtimeId] = runtime;
  scripting.sources[runtimeId] = wrapPythonSourceInFunction(sanitizedSource);
  scripting.instrumentedSources[runtimeId] = wrapPythonSourceInFunction(instrumentPythonSource(sanitizedSource));
  scripting.traceFilenames[runtimeId] = `<${getScriptingTraceLabel(options.componentId)}>`;
  scripting.injectedGlobals[runtimeId] = Object.entries(options.injectedGlobals ?? {})
    .filter(([name]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    .map(([name, value]) => [name, toScriptingInjectedValue(value)]);
  scripting.errors[runtimeId] = null;
  scripting.results[runtimeId] = undefined;

  let result: ScriptingRunResult;
  try {
    result = await new Promise<ScriptingRunResult>((resolve) => {
      scripting.callbacks[runtimeId] = () => {
        initialExecutionActive = false;
        lastExecutionEndedAt = performance.now();
        try {
          scriptingDb?.settleUnfinishedTransaction(scripting.errors[runtimeId] ? 'rollback' : 'commit');
        } catch (error) {
          scripting.errors[runtimeId] = error instanceof Error ? error.message : String(error);
        }
        const error = scripting.errors[runtimeId];
        const result: ScriptingRunResult = error
          ? {
              ok: false,
              error: summarizeScriptingError(error),
              errorDetail: cleanScriptingErrorDetail(error),
              stepsExecuted: runtime.stats.stepsExecuted,
              stepBudget: runtime.stats.stepBudget,
              linesExecuted: runtime.stats.linesExecuted,
              toolCalls: runtime.stats.toolCalls,
              logs: [...runtime.stats.logs],
            }
          : {
              ok: true,
              stepsExecuted: runtime.stats.stepsExecuted,
              stepBudget: runtime.stats.stepBudget,
              linesExecuted: runtime.stats.linesExecuted,
              toolCalls: runtime.stats.toolCalls,
              returnValue: scripting.results[runtimeId],
              logs: [...runtime.stats.logs],
            };

        delete scripting.runtimes[runtimeId];
        delete scripting.sources[runtimeId];
        delete scripting.instrumentedSources[runtimeId];
        delete scripting.traceFilenames[runtimeId];
        delete scripting.injectedGlobals[runtimeId];
        delete scripting.errors[runtimeId];
        delete scripting.results[runtimeId];
        delete scripting.callbacks[runtimeId];
        if (stateRuntime && options.callbackOwnerKey) {
          if (hasPluginCallbacks) {
            replaceScriptingCallbackCleanups(stateRuntime, options.callbackOwnerKey);
          } else {
            replaceScriptingCallbackCleanups(stateRuntime, options.callbackOwnerKey, {
              onlyIfSourceChangedFrom: options.source,
            });
          }
        }
        if (hasPluginCallbacks && stateRuntime) {
          registerScriptingCallbackCleanup(stateRuntime, releaseCallbackResources, {
            ownerKey: options.callbackOwnerKey,
            source: options.source,
          });
        } else {
          releaseCallbackResources();
        }
        if (dbMutated) {
          runtime.doc.rerender();
        }
        initialFlushActive = false;
        // A caller that renders after this run covers only the run itself.
        // Callbacks that fire later (plugin results, timers) render their own edits.
        runtime.setRenderOnMutation(true);

        resolve(result);
      };

      try {
        runInOwnerRuntime(() => {
          withSuppressedBrythonConsoleNoise(() => {
            executeCachedPythonProgram(scripting, libraries, runtimeId);
          });
        });
      } catch (error) {
        let message = String(error);
        try {
          const brython = getBrython() as unknown as { error_trace?: (e: unknown) => string };
          const realmWindow = getBrythonWindow();
          if (typeof brython.error_trace === 'function' && error && typeof error === 'object' && '__class__' in error) {
            message = brython.error_trace(error);
          } else if (error instanceof Error || error instanceof realmWindow.Error) {
            message = error.message;
          }
        } catch (_) {
          // fallback to original error string
        }
        scripting.errors[runtimeId] = message;
        scripting.callbacks[runtimeId]();
      }
    });
  } finally {
    cycleExecution?.complete();
  }
  if (initialHookRun && !options.fromDocumentHook) {
    await initialHookRun.catch(() => undefined);
  }
  return result;
}
