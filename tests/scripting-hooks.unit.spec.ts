import { expect, test, vi } from 'vitest';

import { deserializeDocument, serializeDocument } from '../src/serialization';
import { initState, state } from '../src/state';
import { resetPluginDocumentHookState, runPluginDocumentHooks } from '../src/plugins/hooks';
import { setHostPlugins } from '../src/plugins/registry';
import { scriptingPlugin } from '../src/plugins/scripting/scripting';
import { getUpdatedScriptingComponentHandles } from '../src/plugins/scripting/updated-components';
import { runUserScript } from '../src/plugins/scripting/wrapper';
import type { HvyDocumentHookContext, HvyPluginHookHandler } from '../src/plugins/types';
import type { AppState } from '../src/types';

vi.mock('../src/plugins/scripting/wrapper', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/plugins/scripting/wrapper')>();
  return {
    ...original,
    runUserScript: vi.fn(async () => ({
      ok: true,
      stepsExecuted: 1,
      stepBudget: 100_000,
      linesExecuted: 1,
      toolCalls: 0,
    })),
  };
});

function createScriptingDocument() {
  return deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"scripts"}-->
#! Scripts

<!--hvy:plugin {"id":"editor-script","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
print("editor")

<!--hvy:plugin {"id":"document-script","plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
print("document")
`, '.hvy');
}

function getScriptingLoadHook(): HvyPluginHookHandler {
  const hook = scriptingPlugin.hooks?.documentLoad;
  if (!hook || Array.isArray(hook)) {
    throw new Error('Expected scripting documentLoad hook');
  }
  return hook;
}

test('scripting document hook runs editor-only scripts in editor view', async () => {
  const document = createScriptingDocument();
  const runUserScriptMock = vi.mocked(runUserScript);
  runUserScriptMock.mockClear();

  await getScriptingLoadHook().run({
    document,
    view: 'editor',
    changeReason: 'load',
    serializedDocument: '',
    onSettled: vi.fn(),
    refreshPlugins: vi.fn(),
    requestRerender: vi.fn(),
    isCurrentDocument: () => true,
  } satisfies HvyDocumentHookContext);

  expect(runUserScriptMock).toHaveBeenCalledTimes(1);
  expect(runUserScriptMock.mock.calls[0]?.[0].source).toContain('print("editor")');
  expect(runUserScriptMock.mock.calls[0]?.[0].changeReason).toBe('load');
});

test('scripting document hook runs editor and viewer scripts in AI view', async () => {
  const document = createScriptingDocument();
  const runUserScriptMock = vi.mocked(runUserScript);
  runUserScriptMock.mockClear();

  await getScriptingLoadHook().run({
    document,
    view: 'ai',
    changeReason: 'load',
    serializedDocument: '',
    onSettled: vi.fn(),
    refreshPlugins: vi.fn(),
    requestRerender: vi.fn(),
    isCurrentDocument: () => true,
  } satisfies HvyDocumentHookContext);

  expect(runUserScriptMock.mock.calls.map((call) => call[0].source)).toEqual([
    expect.stringContaining('print("editor")'),
    expect.stringContaining('print("document")'),
  ]);
});

test('scripting document hook skips editor-only scripts in viewer view', async () => {
  const document = createScriptingDocument();
  const runUserScriptMock = vi.mocked(runUserScript);
  runUserScriptMock.mockClear();

  await getScriptingLoadHook().run({
    document,
    view: 'viewer',
    changeReason: 'load',
    serializedDocument: '',
    onSettled: vi.fn(),
    refreshPlugins: vi.fn(),
    requestRerender: vi.fn(),
    isCurrentDocument: () => true,
  } satisfies HvyDocumentHookContext);

  expect(runUserScriptMock).toHaveBeenCalledTimes(1);
  expect(runUserScriptMock.mock.calls[0]?.[0].source).toContain('print("document")');
});

test('scripting document hook preserves get_updated_components diff for external edits made mid-run', async () => {
  const hvy = `---
hvy_version: 0.1
---

<!--hvy: {"id":"main"}-->
#! Main

<!--hvy:text {"id":"comp_a"}-->
initial a

<!--hvy:text {"id":"comp_b"}-->
initial b

<!--hvy:plugin {"id":"watcher","plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
changed = doc.tool.get_updated_components()
`;
  const doc = deserializeDocument(hvy, '.hvy');
  initState({ document: doc, currentView: 'viewer' } as unknown as AppState);
  setHostPlugins([scriptingPlugin]);
  resetPluginDocumentHookState();

  const updatedIdsByRun: string[][] = [];
  let finishFirstChange: (() => void) | null = null;
  let changeRuns = 0;
  const runUserScriptMock = vi.mocked(runUserScript);
  runUserScriptMock.mockImplementation(async (options) => {
    expect(options.fromDocumentHook).toBe(true);
    if (options.changeReason !== 'load') {
      changeRuns += 1;
      const updated = getUpdatedScriptingComponentHandles(
        options.document,
        options.previousComponents ?? null,
        '',
        () => {},
        () => {}
      ).map((handle) => handle.id);
      updatedIdsByRun.push(updated);
      if (changeRuns === 1) {
        await new Promise<void>((resolve) => { finishFirstChange = resolve; });
      }
    }
    return {
      ok: true,
      stepsExecuted: 1,
      stepBudget: 100_000,
      linesExecuted: 1,
      toolCalls: 0,
    };
  });

  await runPluginDocumentHooks('load');

  const blocks = state.document.sections[0]?.blocks ?? [];
  const blockA = blocks.find((block) => block.schema.id === 'comp_a');
  const blockB = blocks.find((block) => block.schema.id === 'comp_b');
  if (!blockA || !blockB) {
    throw new Error('Expected comp_a and comp_b blocks');
  }

  blockA.text = 'updated a';
  const firstRun = runPluginDocumentHooks('script-edit', { serializedDocument: serializeDocument(state.document) });
  await Promise.resolve();

  blockB.text = 'updated b';
  const secondRun = runPluginDocumentHooks('script-edit', { serializedDocument: serializeDocument(state.document) });
  finishFirstChange?.();

  await firstRun;
  await secondRun;

  expect(updatedIdsByRun).toHaveLength(2);
  expect(updatedIdsByRun[0]).toContain('comp_a');
  expect(updatedIdsByRun[1]).toContain('comp_b');
});
