import { beforeEach, expect, test } from 'vitest';

import { deserializeDocument } from '../src/serialization';
import { initState, state } from '../src/state';
import { resetPluginDocumentHookState, runPluginDocumentHooks } from '../src/plugins/hooks';
import { setHostPlugins } from '../src/plugins/registry';
import type { HvyPlugin } from '../src/plugins/types';
import type { AppState } from '../src/types';
import { recordDatabaseTablesChanged } from '../src/database-change-tracker';

function createHookPlugin(id: string, hooks: NonNullable<HvyPlugin['hooks']>): HvyPlugin {
  return {
    id,
    version: '1.0.0',
    hvyApiVersion: '0.1',
    displayName: id,
    create: () => ({ element: document.createElement('div') }),
    hooks,
  };
}

function bootstrap(hvy = '---\nhvy_version: 1.0\n---\n\n#! First\n\nText\n'): void {
  initState({ document: deserializeDocument(hvy, '.hvy') } as unknown as AppState);
}

beforeEach(() => {
  setHostPlugins([]);
  resetPluginDocumentHookState();
});

test('document hooks run higher priority first with stable tie ordering', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('first-plugin', {
      documentLoad: [
        { priority: 10, run: () => { expectedResult.push('first high'); } },
        { priority: 0, run: () => { expectedResult.push('first default'); } },
      ],
    }),
    createHookPlugin('second-plugin', {
      documentLoad: [
        { priority: 10, run: () => { expectedResult.push('second high'); } },
        { priority: 0, run: () => { expectedResult.push('second default'); } },
      ],
    }),
  ]);
  bootstrap();

  await runPluginDocumentHooks('load');

  expect(expectedResult).toEqual(['first high', 'second high', 'first default', 'second default']);
});

test('documentLoad runs for new document identity and documentChange runs for same-document edits', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('lifecycle-plugin', {
      documentLoad: { run: (ctx) => { expectedResult.push(`load:${ctx.changeReason}`); } },
      documentChange: { run: (ctx) => { expectedResult.push(`change:${ctx.changeReason}`); } },
    }),
  ]);
  bootstrap();

  await runPluginDocumentHooks('load');
  await runPluginDocumentHooks('unknown');
  expectedResult.push('before edit');
  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'Changed';
  await runPluginDocumentHooks('edit');
  bootstrap('---\nhvy_version: 1.0\n---\n\n#! Second\n\nText\n');
  await runPluginDocumentHooks('load');

  expect(expectedResult).toEqual(['load:load', 'before edit', 'change:edit', 'load:load']);
});

test('database table revisions participate in the document change lifecycle', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('database-lifecycle-plugin', {
      documentLoad: { run: () => { expectedResult.push('load'); } },
      documentChange: { run: () => { expectedResult.push('change'); } },
    }),
  ]);
  bootstrap();
  await runPluginDocumentHooks('load');

  recordDatabaseTablesChanged(state.document, ['contacts']);
  await runPluginDocumentHooks('edit');

  expect(expectedResult).toEqual(['load', 'change']);
});

test('document edits made during a hook do not enqueue a follow-up hook pass', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('script-like-plugin', {
      documentLoad: {
        run: async () => {
          expectedResult.push('load');
          const section = state.document.sections[0];
          if (!section) throw new Error('Expected section');
          section.title = 'Changed by hook';
          await runPluginDocumentHooks('plugin-edit');
        },
      },
      documentChange: {
        run: () => {
          expectedResult.push('change');
        },
      },
    }),
  ]);
  bootstrap();

  await runPluginDocumentHooks('load');
  await runPluginDocumentHooks('unknown');

  expect(expectedResult).toEqual(['load']);
});

test('document edits made by hooks update the lifecycle signature', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('script-like-plugin', {
      documentLoad: { run: () => { expectedResult.push('load'); } },
      documentChange: {
        run: () => {
          expectedResult.push('change');
          const section = state.document.sections[0];
          if (!section) throw new Error('Expected section');
          section.title = 'Changed by hook';
        },
      },
    }),
  ]);
  bootstrap();

  const loadResult = await runPluginDocumentHooks('load');
  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'Changed before hook';
  const changeResult = await runPluginDocumentHooks('edit');
  await runPluginDocumentHooks('unknown');

  expect(expectedResult).toEqual(['load', 'change']);
  expect(loadResult).toEqual({ ran: true, documentChanged: false });
  expect(changeResult).toEqual({ ran: true, documentChanged: true });
});

test('document hook context includes the current document view', async () => {
  const expectedResult: string[] = [];
  setHostPlugins([
    createHookPlugin('view-plugin', {
      documentLoad: { run: (ctx) => { expectedResult.push(ctx.view); } },
      documentChange: { run: (ctx) => { expectedResult.push(ctx.view); } },
    }),
  ]);
  bootstrap();

  state.currentView = 'ai';
  await runPluginDocumentHooks('load');
  state.currentView = 'viewer';
  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'Changed';
  await runPluginDocumentHooks('edit');

  expect(expectedResult).toEqual(['ai', 'viewer']);
});

test('database changes recorded by another source while a hook is in flight run a later hook pass', async () => {
  const expectedResult: string[] = [];
  let finishInFlightScript: () => void = () => undefined;
  setHostPlugins([
    createHookPlugin('slow-script-plugin', {
      documentLoad: {
        run: async () => {
          expectedResult.push('load started');
          await new Promise<void>((resolve) => { finishInFlightScript = resolve; });
          expectedResult.push('load finished');
        },
      },
      documentChange: { run: () => { expectedResult.push('change'); } },
    }),
  ]);
  bootstrap();
  const loadPass = runPluginDocumentHooks('load');
  await Promise.resolve();

  // A network-backed plugin receives its response and writes rows while the hook is still awaiting.
  recordDatabaseTablesChanged(state.document, ['fake_rows']);
  const midRunPass = runPluginDocumentHooks('unknown');
  const midRunState = await Promise.race([
    midRunPass,
    Promise.resolve('still pending'),
  ]);
  finishInFlightScript();
  await loadPass;
  const followUpResult = await midRunPass;

  expect(midRunState).toBe('still pending');
  expect(followUpResult).toEqual({ ran: true, documentChanged: false });
  expect(expectedResult).toEqual(['load started', 'load finished', 'change']);
});

test('external document edit during an awaiting documentChange hook triggers a follow-up hook pass', async () => {
  const observedRuns: Array<{ reason: string; title: string }> = [];
  const settledFlags: boolean[] = [];
  let finishFirstChange: () => void = () => undefined;
  setHostPlugins([
    createHookPlugin('async-change-plugin', {
      documentLoad: { run: () => undefined },
      documentChange: {
        run: async (ctx) => {
          ctx.onSettled((_text, info) => { settledFlags.push(info.settledCleanly); });
          observedRuns.push({ reason: ctx.changeReason, title: ctx.document.sections[0]?.title ?? '' });
          if (observedRuns.length === 1) {
            await new Promise<void>((resolve) => { finishFirstChange = resolve; });
          }
        },
      },
    }),
  ]);
  bootstrap();
  await runPluginDocumentHooks('load');

  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'Edit A';
  const firstRun = runPluginDocumentHooks('script-edit');
  await Promise.resolve();

  section.title = 'Edit B';
  const secondRun = runPluginDocumentHooks('script-edit');
  finishFirstChange();

  await firstRun;
  const secondResult = await secondRun;

  expect(secondResult).toEqual({ ran: true, documentChanged: false });
  expect(observedRuns).toEqual([
    { reason: 'script-edit', title: 'Edit A' },
    { reason: 'script-edit', title: 'Edit B' },
  ]);
  expect(settledFlags).toEqual([false, true]);
});

test('multiple external edits during an in-flight hook run coalesce into one follow-up pass', async () => {
  const observedRuns: Array<{ reason: string; title: string }> = [];
  let finishLoad: () => void = () => undefined;
  setHostPlugins([
    createHookPlugin('coalesce-plugin', {
      documentLoad: {
        run: async () => {
          await new Promise<void>((resolve) => { finishLoad = resolve; });
        },
      },
      documentChange: {
        run: (ctx) => {
          observedRuns.push({ reason: ctx.changeReason, title: ctx.document.sections[0]?.title ?? '' });
        },
      },
    }),
  ]);
  bootstrap();
  const loadPass = runPluginDocumentHooks('load');
  await Promise.resolve();

  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'First external edit';
  const firstExternal = runPluginDocumentHooks('script-edit');
  section.title = 'Second external edit';
  const secondExternal = runPluginDocumentHooks('unknown');
  finishLoad();

  await loadPass;
  const [firstResult, secondResult] = await Promise.all([firstExternal, secondExternal]);

  expect(firstResult).toEqual({ ran: true, documentChanged: false });
  expect(secondResult).toEqual({ ran: true, documentChanged: false });
  expect(observedRuns).toEqual([
    { reason: 'script-edit', title: 'Second external edit' },
  ]);
});

test('hook-owned async edits skip as nested without canceling a queued external follow-up', async () => {
  const observedRuns: string[] = [];
  let finishLoad: () => void = () => undefined;
  setHostPlugins([
    createHookPlugin('mixed-edits-plugin', {
      documentLoad: {
        run: async () => {
          observedRuns.push('load');
          await new Promise<void>((resolve) => { finishLoad = resolve; });
          const section = state.document.sections[0];
          if (!section) throw new Error('Expected section');
          section.title = 'Hook own edit';
          await runPluginDocumentHooks('script-edit', { fromDocumentHook: true });
        },
      },
      documentChange: {
        run: (ctx) => {
          observedRuns.push(`change:${ctx.changeReason}`);
        },
      },
    }),
  ]);
  bootstrap();
  const loadPass = runPluginDocumentHooks('load');
  await Promise.resolve();

  const section = state.document.sections[0];
  if (!section) throw new Error('Expected section');
  section.title = 'External edit';
  const externalPass = runPluginDocumentHooks('script-edit');
  finishLoad();

  await loadPass;
  await externalPass;

  expect(observedRuns).toEqual(['load', 'change:script-edit']);
});
