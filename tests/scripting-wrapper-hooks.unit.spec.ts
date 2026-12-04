import { beforeEach, expect, test, vi } from 'vitest';

import { recordDatabaseTablesChanged } from '../src/database-change-tracker';
import { resetPluginDocumentHookState, runPluginDocumentHooks } from '../src/plugins/hooks';
import { setHostPlugins } from '../src/plugins/registry';
import { runUserScript } from '../src/plugins/scripting/wrapper';
import type { HvyPlugin } from '../src/plugins/types';
import { deserializeDocument } from '../src/serialization';
import { initCallbacks, initState, state } from '../src/state';
import type { AppState, VisualDocument } from '../src/types';

vi.mock('../src/plugins/scripting/brython-loader', () => ({
  loadBrython: vi.fn(async () => undefined),
  getBrythonWindow: () => globalThis,
  getBrython: () => ({
    imported: {} as Record<string, unknown>,
    python_to_js: () => `(function () {
      const scripting = globalThis.__HVY_SCRIPTING__;
      const id = scripting.startingRuntimeId;
      const runtime = scripting.runtimes[id];
      const source = scripting.sources[id];
      if (source.includes('MUTATE_HEADER')) {
        runtime.doc.header.set('status', 'updated');
        runtime.doc.rerender();
      }
      if (source.includes('MUTATE_DB')) {
        runtime.doc.db.execute('INSERT INTO items VALUES (1)', '[]');
      }
      scripting.callbacks[id]();
    })()`,
  }),
}));

vi.mock('../src/plugins/db-table', () => ({
  createScriptingDbRuntime: vi.fn(async (doc: VisualDocument, onMutate: () => void) => ({
    api: {
      query: () => [],
      execute: () => {
        recordDatabaseTablesChanged(doc, ['items']);
        onMutate();
        return { rowsAffected: 1 };
      },
      tables: () => ['items'],
      schema: () => '',
      getUpdatedTables: () => [],
      begin: () => undefined,
      commit: () => undefined,
      rollback: () => undefined,
    },
    settleUnfinishedTransaction: () => undefined,
    dispose: () => undefined,
  })),
}));

function createHookPlugin(id: string, hooks: NonNullable<HvyPlugin['hooks']>): HvyPlugin {
  return {
    id,
    version: '1.0.0',
    hvyApiVersion: '0.1',
    displayName: id,
    create: () => ({ element: {} as HTMLElement }),
    hooks,
  };
}

function bootstrap(): void {
  const doc = deserializeDocument('---\nhvy_version: 0.1\n---\n\n#! Main\n\nHello\n', '.hvy');
  initState({ document: doc, currentView: 'viewer', history: [], future: [] } as unknown as AppState);
  initCallbacks(() => {});
}

beforeEach(() => {
  setHostPlugins([]);
  resetPluginDocumentHookState();
  delete (globalThis as unknown as { __HVY_SCRIPTING__?: unknown }).__HVY_SCRIPTING__;
});

test('runUserScript awaits document hooks triggered by block/header mutations before resolving', async () => {
  let finishHook: () => void = () => undefined;
  const events: string[] = [];
  setHostPlugins([
    createHookPlugin('async-hook', {
      documentLoad: { run: () => undefined },
      documentChange: {
        run: async () => {
          events.push('hook:start');
          await new Promise<void>((resolve) => { finishHook = resolve; });
          events.push('hook:end');
        },
      },
    }),
  ]);
  bootstrap();
  await runPluginDocumentHooks('load');

  const scriptPromise = runUserScript({
    document: state.document,
    source: '# MUTATE_HEADER\npass',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  const stateBeforeHookFinishes = await Promise.race([
    scriptPromise.then(() => 'resolved'),
    Promise.resolve('pending'),
  ]);
  expect(stateBeforeHookFinishes).toBe('pending');

  finishHook();
  const result = await scriptPromise;
  events.push('script:resolved');

  expect(result.ok).toBe(true);
  expect(events).toEqual(['hook:start', 'hook:end', 'script:resolved']);
});

test('runUserScript awaits document hooks triggered by dbMutated flush before resolving', async () => {
  let finishHook: () => void = () => undefined;
  const events: string[] = [];
  setHostPlugins([
    createHookPlugin('async-db-hook', {
      documentLoad: { run: () => undefined },
      documentChange: {
        run: async () => {
          events.push('hook:start');
          await new Promise<void>((resolve) => { finishHook = resolve; });
          events.push('hook:end');
        },
      },
    }),
  ]);
  bootstrap();
  await runPluginDocumentHooks('load');

  const scriptPromise = runUserScript({
    document: state.document,
    source: '# MUTATE_DB\ndoc.db.execute("INSERT INTO items VALUES (1)")',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  const stateBeforeHookFinishes = await Promise.race([
    scriptPromise.then(() => 'resolved'),
    Promise.resolve('pending'),
  ]);
  expect(stateBeforeHookFinishes).toBe('pending');

  finishHook();
  const result = await scriptPromise;
  events.push('script:resolved');

  expect(result.ok).toBe(true);
  expect(events).toEqual(['hook:start', 'hook:end', 'script:resolved']);
});

test('hook-owned runUserScript dbMutated flush does not enqueue a recursive documentChange pass', async () => {
  const hookRuns: string[] = [];
  setHostPlugins([
    createHookPlugin('hook-db-writer', {
      documentLoad: {
        run: async (ctx) => {
          hookRuns.push('load');
          await runUserScript({
            document: ctx.document,
            source: '# MUTATE_DB\ndoc.db.execute("INSERT INTO items VALUES (1)")',
            fromDocumentHook: true,
          });
        },
      },
      documentChange: {
        run: () => {
          hookRuns.push('change');
        },
      },
    }),
  ]);
  bootstrap();

  await runPluginDocumentHooks('load');
  await runPluginDocumentHooks('unknown');

  expect(hookRuns).toEqual(['load']);
});
