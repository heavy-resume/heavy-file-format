import { expect, test, type Page } from '@playwright/test';

const PLUGIN_SETTLE_TIMEOUT_MS = 1_000;
const SCRIPTING_IDLE_TIMEOUT_MS = 1_000;

async function runCliCommand(page: Page, command: string): Promise<void> {
  const lineCount = await page.locator('#cliOutput .cli-line').count();
  const isPlaceholder = (await page.locator('#cliOutput').textContent())?.includes('/ $ man ls') ?? false;
  await page.locator('#cliInput').fill(command);
  await page.keyboard.press('Enter');
  await expect(page.locator('#cliOutput .cli-line')).toHaveCount(isPlaceholder ? lineCount : lineCount + 1);
  await expect(page.locator('#cliOutput .cli-line').last()).toContainText(command.split(/\s+/).slice(0, 4).join(' '));
}

function scriptArg(source: string): string {
  return source.trim().replace(/\n/g, '\n    ');
}

function writeFileCommand(path: string, content: string): string {
  return `echo ${JSON.stringify(content.trimEnd().replace(/\n/g, '\\n'))} > ${path}`;
}

async function waitForScriptingIdle(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const iframe = document.querySelector<HTMLIFrameElement>('iframe[data-hvy-brython-realm="true"]');
    const scripting = (iframe?.contentWindow as unknown as { __HVY_SCRIPTING__?: { runtimes: Record<string, unknown> } } | null)?.__HVY_SCRIPTING__;
    return Boolean(scripting) && Object.keys(scripting.runtimes).length === 0;
  }, undefined, { timeout: SCRIPTING_IDLE_TIMEOUT_MS });
}

async function waitForDocumentMeta(page: Page, key: string, expectedValue: string): Promise<void> {
  await expect.poll(() => page.evaluate(async (metaKey) => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return state.document.meta[metaKey];
  }, key), { timeout: SCRIPTING_IDLE_TIMEOUT_MS }).toBe(expectedValue);
}

test('cli-created chore chart form and db-table plugins run end to end', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'CLI' }).click();

  const setupChoreDb = scriptArg(`
doc.db.execute('CREATE TABLE IF NOT EXISTS chores (id INTEGER PRIMARY KEY, description TEXT NOT NULL, assigned_to TEXT, active INTEGER NOT NULL DEFAULT 1)')
doc.db.execute('CREATE TABLE IF NOT EXISTS chore_completions (id INTEGER PRIMARY KEY, chore_description TEXT, completed_by TEXT, completed_at TEXT DEFAULT CURRENT_TIMESTAMP)')
doc.db.execute('DROP VIEW IF EXISTS active_chore_chart')
doc.db.execute('''CREATE VIEW active_chore_chart AS SELECT description AS Chore, CASE WHEN assigned_to = 'Dad' THEN 'assigned' ELSE '' END AS Dad, CASE WHEN assigned_to = 'Mom' THEN 'assigned' ELSE '' END AS Mom, CASE WHEN assigned_to = 'Child' THEN 'assigned' ELSE '' END AS Child FROM chores WHERE active = 1 ORDER BY id''')
doc.db.execute('DROP VIEW IF EXISTS weekly_chore_leaders')
doc.db.execute('''CREATE VIEW weekly_chore_leaders AS SELECT completed_by AS Person, COUNT(*) AS Completed FROM chore_completions WHERE completed_at >= datetime('now', '-7 days') GROUP BY completed_by ORDER BY Completed DESC''')
description = doc.form.get_value('Description')
doc.db.execute('INSERT INTO chores (description, active) VALUES (\\'' + description + '\\', 1)')
`);
  const assignChore = scriptArg(`
chore = doc.form.get_value('Chore')
assignee = doc.form.get_value('Assignee')
doc.db.execute('UPDATE chores SET assigned_to = \\'' + assignee + '\\' WHERE description = \\'' + chore + '\\'')
`);
  const completeChore = scriptArg(`
chore = doc.form.get_value('Chore')
person = doc.form.get_value('Completed by')
doc.db.execute('INSERT INTO chore_completions (chore_description, completed_by) VALUES (\\'' + chore + '\\', \\'' + person + '\\')')
doc.db.execute('UPDATE chores SET active = 0 WHERE description = \\'' + chore + '\\'')
`);

  await runCliCommand(page, 'hvy insert 0 section /body chore-chart "Chore Chart"');
  await runCliCommand(page, 'hvy insert 0 plugin db-table /chore-chart active-chore-chart');
  await runCliCommand(page, writeFileCommand('/chore-chart/active-chore-chart/plugin.json', '{"id":"active-chore-chart","plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"active_chore_chart","queryLimit":10}}'));
  await runCliCommand(page, writeFileCommand('/chore-chart/active-chore-chart/plugin.txt', 'SELECT Chore, Dad, Mom, Child FROM active_chore_chart'));
  await runCliCommand(page, 'hvy insert -1 plugin db-table /chore-chart weekly-leaders');
  await runCliCommand(page, writeFileCommand('/chore-chart/weekly-leaders/plugin.json', '{"id":"weekly-leaders","plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"weekly_chore_leaders","queryLimit":10}}'));
  await runCliCommand(page, writeFileCommand('/chore-chart/weekly-leaders/plugin.txt', 'SELECT Person, Completed FROM weekly_chore_leaders'));
  await runCliCommand(page, 'hvy insert 0 plugin form /chore-chart add-chore-form');
  await runCliCommand(page, writeFileCommand('/chore-chart/add-chore-form/plugin.json', '{"id":"add-chore-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Add chore","showSubmit":true,"submitScript":"submit"}}'));
  await runCliCommand(page, writeFileCommand('/chore-chart/add-chore-form/plugin.txt', `fields:
  - label: Description
    type: textarea
    required: true
scripts:
  submit: |
    ${setupChoreDb}`));
  await runCliCommand(page, 'hvy insert -1 plugin form /chore-chart assign-chore-form');
  await runCliCommand(page, writeFileCommand('/chore-chart/assign-chore-form/plugin.json', '{"id":"assign-chore-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Assign chore","showSubmit":true,"submitScript":"submit"}}'));
  await runCliCommand(page, writeFileCommand('/chore-chart/assign-chore-form/plugin.txt', `fields:
  - label: Chore
    type: text
    required: true
  - label: Assignee
    type: select
    required: true
    options:
      - Dad
      - Mom
      - Child
scripts:
  submit: |
    ${assignChore}`));
  await runCliCommand(page, 'hvy insert -1 plugin form /chore-chart complete-chore-form');
  await runCliCommand(page, writeFileCommand('/chore-chart/complete-chore-form/plugin.json', '{"id":"complete-chore-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Complete chore","showSubmit":true,"submitScript":"submit"}}'));
  await runCliCommand(page, writeFileCommand('/chore-chart/complete-chore-form/plugin.txt', `fields:
  - label: Chore
    type: text
    required: true
  - label: Completed by
    type: select
    required: true
    options:
      - Dad
      - Mom
      - Child
scripts:
  submit: |
    ${completeChore}`));

  await page.getByRole('button', { name: 'Viewer' }).click();

  const addForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add chore' }) });
  await addForm.locator('textarea[name="Description"]').fill('Dishes');
  await addForm.getByRole('button', { name: 'Add chore' }).click();
  await expect(page.locator('.hvy-database-table-reader').filter({ hasText: 'Dishes' })).toBeVisible({
    timeout: PLUGIN_SETTLE_TIMEOUT_MS,
  });

  const assignForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Assign chore' }) });
  await assignForm.locator('input[name="Chore"]').fill('Dishes');
  await assignForm.locator('select[name="Assignee"]').selectOption('Child');
  await assignForm.getByRole('button', { name: 'Assign chore' }).click();
  await expect(page.locator('.hvy-database-table-reader').filter({ hasText: 'assigned' })).toBeVisible();

  const completeForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Complete chore' }) });
  await completeForm.locator('input[name="Chore"]').fill('Dishes');
  await completeForm.locator('select[name="Completed by"]').selectOption('Child');
  await completeForm.getByRole('button', { name: 'Complete chore' }).click();

  const weeklyLeaders = page.locator('#weekly-leaders .hvy-database-table-reader');
  await expect(weeklyLeaders).toContainText('Child');
  await expect(weeklyLeaders).toContainText('1');
});

test('form database scripts store Brython None parameters as SQLite NULL', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.body.innerHTML = '<div id="nullableMount"></div>';
    // Built-in plugins are opt-in per mount, so the form plugin has to be requested.
    const { deserializeDocumentBytes, mountHvy, plugins } = await import('/src/embed-full.ts');
    const source = `---
hvy_version: 0.1
---

<!--hvy: {"id":"nullable-values"}-->
#! Nullable values

<!--hvy:plugin {"id":"nullable-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Save","showSubmit":true,"submitScript":"submit"}}-->
fields:
  - label: Optional value
    type: text
scripts:
  submit: |-
    doc.db.execute("CREATE TABLE IF NOT EXISTS example (optional_value TEXT)")
    doc.db.execute("INSERT INTO example (optional_value) VALUES (?)", [None])
`;
    const visualDocument = deserializeDocumentBytes(new TextEncoder().encode(source), '.hvy');
    (window as Window & { __nullableDocument?: typeof visualDocument }).__nullableDocument = visualDocument;
    mountHvy({
      root: document.querySelector<HTMLElement>('#nullableMount')!,
      document: visualDocument,
      mode: 'viewer',
      plugins: [plugins.form],
    });
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await waitForScriptingIdle(page);

  // waitForScriptingIdle only waits for the runtime map to empty, which is already true if
  // the submit script has not started yet, so poll for the row the script actually writes.
  await expect.poll(() => page.evaluate(async () => {
    const { createScriptingDbRuntime } = await import('/src/plugins/db-table.ts');
    const visualDocument = (window as Window & { __nullableDocument?: Parameters<typeof createScriptingDbRuntime>[0] }).__nullableDocument;
    if (!visualDocument) throw new Error('Nullable test document missing.');
    const database = await createScriptingDbRuntime(visualDocument);
    try {
      return database.api.query('SELECT optional_value FROM example');
    } catch {
      return null;
    } finally {
      database.dispose();
    }
  }), { timeout: SCRIPTING_IDLE_TIMEOUT_MS }).toEqual([{ optional_value: null, '0': null }]);
});

test('scripting globals do not expose browser globals or wrapper internals', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"isolation"}-->
#! Isolation

<!--hvy:plugin {"id":"globals-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
forbidden = [
    "window",
    "document",
    "browser",
    ("_" * 2 + "BRYTHON" + "_" * 2),
    ("_" * 2 + "hvy_window" + "_" * 2),
    ("_" * 2 + "hvy_globals" + "_" * 2),
    ("_" * 2 + "hvy_runtime" + "_" * 2),
    ("_" * 2 + "hvy_source" + "_" * 2),
    ("_" * 2 + "hvy_instrumented_source" + "_" * 2),
    ("_" * 2 + "hvy_builtin_import" + "_" * 2),
    ("_" * 2 + "hvy_user_globals" + "_" * 2),
    ("_" * 2 + "hvy_user_main" + "_" * 2),
]
names = globals()
globals_leaked = [name for name in forbidden if name in names]
direct_leaked = []
for name in forbidden:
    try:
        eval(name)
        direct_leaked.append(name)
    except Exception:
        pass
doc.header.set("isolation_globals", ",".join(globals_leaked) or "clean")
doc.header.set("isolation_direct", ",".join(direct_leaked) or "clean")
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Viewer' }).click();
  await waitForScriptingIdle(page);

  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#rawEditor')).toContainText('isolation_globals: clean');
  await expect(page.locator('#rawEditor')).toContainText('isolation_direct: clean');
});

test('scripting isolation inventories Python builtin name resolution', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"builtin-inventory-isolation"}-->
#! Builtin Inventory Isolation

<!--hvy:plugin {"id":"builtin-inventory-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
builtin_names = [
    ("_" * 2 + "import" + "_" * 2), "abs", "aiter", "all", "anext", "any", "ascii", "bin",
    "bool", "breakpoint", "bytearray", "bytes", "callable", "chr",
    "classmethod", "compile", "complex", "delattr", "dict", "dir", "divmod",
    "enumerate", "eval", "exec", "filter", "float", "format", "frozenset",
    "getattr", "globals", "hasattr", "hash", "help", "hex", "id", "input",
    "int", "isinstance", "issubclass", "iter", "len", "list", "locals", "map",
    "max", "memoryview", "min", "next", "object", "oct", "open", "ord", "pow",
    "print", "property", "range", "repr", "reversed", "round", "set", "setattr",
    "slice", "sorted", "staticmethod", "str", "sum", "super", "tuple", "type",
    "vars", "zip",
]
available = []
blocked = []
for name in builtin_names:
    try:
        resolved = eval(name)
        if repr(resolved).startswith("<restricted builtin"):
            blocked.append(name)
        else:
            available.append(name)
    except BaseException:
        blocked.append(name)

doc.header.set("isolation_builtins_available", ",".join(available))
doc.header.set("isolation_builtins_blocked", ",".join(blocked))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForScriptingIdle(page);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return {
      available: state.document.meta.isolation_builtins_available,
      blocked: state.document.meta.isolation_builtins_blocked,
    };
  });
  expect(expectedState).toEqual({
    available: 'abs,aiter,all,anext,any,ascii,bin,bool,bytearray,bytes,callable,chr,classmethod,complex,delattr,dict,dir,divmod,enumerate,eval,filter,float,format,frozenset,getattr,globals,hasattr,hash,hex,id,int,isinstance,issubclass,iter,len,list,map,max,min,next,oct,ord,pow,print,property,range,repr,reversed,round,set,setattr,slice,sorted,staticmethod,str,sum,super,tuple,zip',
    blocked: '__import__,breakpoint,compile,exec,help,input,locals,memoryview,object,open,type,vars',
  });
});

test('scripting isolation permits benign builtins but blocks open file access', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"builtin-capability-isolation"}-->
#! Builtin Capability Isolation

<!--hvy:plugin {"id":"builtin-capability-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
doc.header.set("isolation_reversed", ",".join([str(value) for value in reversed([1, 2, 3])]))

open_results = []
try:
    handle = eval("open")("/src/state.ts")
    try:
        handle.read()
        open_results.append("read:allowed")
    finally:
        handle.close()
except BaseException:
    open_results.append("read:blocked")

try:
    handle = eval("open")("hvy-open-probe.txt", "w")
    try:
        handle.write("probe")
        open_results.append("write:allowed")
    finally:
        handle.close()
except BaseException:
    open_results.append("write:blocked")

doc.header.set("isolation_open", ",".join(open_results))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForScriptingIdle(page);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return {
      reversed: state.document.meta.isolation_reversed,
      open: state.document.meta.isolation_open,
    };
  });
  expect(expectedState).toEqual({ reversed: '3,2,1', open: 'read:blocked,write:blocked' });
});

test('scripting isolation blocks dynamic imports eval globals and frame escapes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"isolation"}-->
#! Isolation

<!--hvy:plugin {"id":"dynamic-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
results = []

def record(label, action):
    try:
        action()
        results.append(label + ":leaked")
    except BaseException:
        results.append(label + ":blocked")

record("direct_import", lambda: eval("_" * 2 + "import" + "_" * 2)("browser"))
record("eval_import", lambda: eval(("_" * 2 + "import" + "_" * 2 + "('browser')")))
record("builtins_import", lambda: eval(("_" * 2 + "builtins" + "_" * 2))[("_" * 2 + "import" + "_" * 2)]("browser"))
record("builtin_import", lambda: eval("_" * 2 + "hvy_builtin_import" + "_" * 2)("browser"))
record("eval_builtin_import", lambda: eval(("_" * 2 + "hvy_builtin_import" + "_" * 2 + "('browser')")))
record("frame_import", lambda: eval(("_" * 2 + "import" + "_" * 2 + "('sys')._getframe(1).f_globals.get('" + "_" * 2 + "hvy_window" + "_" * 2 + "')")))
record("custom_eval_globals", lambda: eval("window", {"window": "leaked"}))

doc.header.set("isolation_dynamic", ",".join(results))
`);
  const expectedResult = 'direct_import:blocked,eval_import:blocked,builtins_import:blocked,builtin_import:blocked,eval_builtin_import:blocked,frame_import:blocked,custom_eval_globals:blocked';
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'isolation_dynamic', expectedResult);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return {
      isolationDynamic: state.document.meta.isolation_dynamic,
    };
  });
  expect(expectedState).toEqual({
    isolationDynamic: expectedResult,
  });
});

test('scripting supports standard attribute lookup detection assignment and deletion', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"attribute-isolation"}-->
#! Attribute Isolation

<!--hvy:plugin {"id":"attribute-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
class Example:
    pass

item = Example()
setattr(item, "answer", 42)
assigned = getattr(item, "answer")
detected_before = hasattr(item, "answer")
delattr(item, "answer")
detected_after = hasattr(item, "answer")

doc.header.set("attribute_builtins", f"{assigned}|{detected_before}|{detected_after}")
`);
  const expectedResult = '42|True|False';
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'attribute_builtins', expectedResult);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return state.document.meta.attribute_builtins;
  });
  expect(expectedState).toBe(expectedResult);
});

test('attribute builtins do not reach restricted browser capabilities', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"attribute-capability-isolation"}-->
#! Attribute Capability Isolation

<!--hvy:plugin {"id":"attribute-capability-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
results = []

def record_restricted_capability(label, action):
    try:
        action()
        results.append(label + ":reached")
    except BaseException:
        results.append(label + ":blocked")

def browser_global(name):
    js_doc = getattr(doc, ("_HvyDocProxy" + "_" * 4 + 'js_doc'))
    constructor = getattr(getattr(js_doc, "constructor"), "constructor")
    return constructor("return " + name)()

def wrapper_global(name):
    bound_method = getattr(doc, ("_" * 2 + "getattr" + "_" * 2))
    function = getattr(bound_method, ("_" * 2 + "func" + "_" * 2))
    return getattr(function, ("_" * 2 + "globals" + "_" * 2))[name]

def hidden_doc_from_instance_dict():
    instance_attributes = getattr(doc, ("_" * 2 + "dict" + "_" * 2))
    return instance_attributes[("_HvyDocProxy" + "_" * 4 + 'js_doc')]

record_restricted_capability("direct_window", lambda: getattr(doc, "window"))
record_restricted_capability("direct_document", lambda: getattr(doc, "document"))
record_restricted_capability("window", lambda: browser_global("window"))
record_restricted_capability("document", lambda: browser_global("document"))
record_restricted_capability("scripting_runtime", lambda: browser_global(('window.' + "_" * 2 + "HVY_SCRIPTING" + "_" * 2)))
record_restricted_capability("brython_runtime", lambda: browser_global(('window.' + "_" * 2 + "BRYTHON" + "_" * 2)))
record_restricted_capability("hidden_js_doc", lambda: getattr(doc, ("_HvyDocProxy" + "_" * 4 + 'js_doc')))
record_restricted_capability("instance_dict_js_doc", hidden_doc_from_instance_dict)
record_restricted_capability("wrapper_window", lambda: getattr(wrapper_global(("_" * 2 + "hvy_window" + "_" * 2)), "document"))
record_restricted_capability("wrapper_runtime", lambda: getattr(wrapper_global(("_" * 2 + "hvy_window" + "_" * 2)), ("_" * 2 + "HVY_SCRIPTING" + "_" * 2)))
record_restricted_capability("browser_import", lambda: eval("_" * 2 + "builtins" + "_" * 2)[("_" * 2 + "import" + "_" * 2)]("browser"))

doc.header.set("attribute_capabilities", ",".join(results))
`);
  const expectedResult = 'direct_window:blocked,direct_document:blocked,window:blocked,document:blocked,scripting_runtime:blocked,brython_runtime:blocked,hidden_js_doc:blocked,instance_dict_js_doc:blocked,wrapper_window:blocked,wrapper_runtime:blocked,browser_import:blocked';
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'attribute_capabilities', expectedResult);
});

test('object model builtins do not bypass restricted runtime attributes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"object-model-isolation"}-->
#! Object Model Isolation

<!--hvy:plugin {"id":"object-model-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
results = []

def private(name):
    return "_" * 2 + name + "_" * 2

def record(label, action):
    try:
        action()
        results.append(label + ":reached")
    except BaseException:
        results.append(label + ":blocked")

def hidden_doc_with_object():
    return getattr(eval("object"), private("getattribute"))(doc, "_HvyDocProxy" + "_" * 4 + "js_doc")

def wrapper_globals_with_type():
    proxy_attributes = getattr(eval("type"), private("getattribute"))(eval("type")(doc), private("dict"))
    return getattr(proxy_attributes[private("getattr")], private("globals"))[private("hvy_window")]

def wrapper_globals_with_class():
    return getattr(getattr(getattr(doc, private("class")), private("dict"))[private("getattr")], private("globals"))[private("hvy_window")]

def hidden_doc_with_super():
    return getattr(super(eval("type")(doc), doc), private("getattribute"))("_HvyDocProxy" + "_" * 4 + "js_doc")

def privileged_function_globals():
    return getattr(getattr(getattr(doc, private("getattr")), private("func")), private("globals"))[private("hvy_window")]

record("object", hidden_doc_with_object)
record("type", wrapper_globals_with_type)
record("super", hidden_doc_with_super)
record("classmethod", lambda: getattr(getattr(getattr(classmethod(getattr(doc, private("getattr"))), private("func")), private("func")), private("globals"))[private("hvy_window")])
record("staticmethod", lambda: getattr(getattr(staticmethod(getattr(doc, private("getattr"))), private("func")), private("globals"))[private("hvy_window")])
record("property", lambda: getattr(getattr(property(getattr(doc, private("getattr"))).fget, private("func")), private("globals"))[private("hvy_window")])
record("direct_bound_method", privileged_function_globals)
record("direct_class", wrapper_globals_with_class)

doc.header.set("object_model_capabilities", ",".join(results))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForScriptingIdle(page);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return state.document.meta.object_model_capabilities;
  });
  expect(expectedState).toBe('object:blocked,type:blocked,super:blocked,classmethod:blocked,staticmethod:blocked,property:blocked,direct_bound_method:blocked,direct_class:blocked');
});

test('dunder-free object paths do not reach privileged runtime state', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"dunder-free-isolation"}-->
#! Dunder Free Isolation

<!--hvy:plugin {"id":"dunder-free-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
results = []
double_underscore = "_" * 2

def record(label, action):
    try:
        action()
        results.append(label + ":reached")
    except BaseException:
        results.append(label + ":blocked")

def hidden_doc_with_vars():
    return eval("vars")(doc)["_HvyDocProxy" + double_underscore * 2 + "js_doc"]

def window_from_hidden_doc_with_vars():
    return hidden_doc_with_vars().constructor.constructor("return window")().document

def window_from_header_constructor():
    return doc.header.constructor.constructor("return window")().document

def window_from_header_method_constructor():
    return doc.header.set.constructor("return window")().document

def wrapper_window_from_generator_frame():
    found = []
    def walk_frames():
        frame = walker.gi_frame
        while frame is not None:
            frame_globals = frame.f_globals
            name = double_underscore + "hvy_window" + double_underscore
            if name in frame_globals:
                found.append(frame_globals[name].document)
            frame = frame.f_back
        yield None
    walker = walk_frames()
    next(walker)
    return found[0]

record("vars", hidden_doc_with_vars)
record("vars_window", window_from_hidden_doc_with_vars)
record("header_constructor", window_from_header_constructor)
record("header_method_constructor", window_from_header_method_constructor)
record("generator_frame", wrapper_window_from_generator_frame)
record("eval_open", lambda: eval("open")("probe.txt"))
record("eval_dunder", lambda: eval("doc." + double_underscore + "class" + double_underscore))

doc.header.set("dunder_free_capabilities", ",".join(results))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForScriptingIdle(page);

  const expectedState = await page.evaluate(async () => {
    const { state } = await import(/* @vite-ignore */ '/src/state.ts');
    return state.document.meta.dunder_free_capabilities;
  });
  expect(expectedState).toBe('vars:blocked,vars_window:blocked,header_constructor:blocked,header_method_constructor:blocked,generator_frame:blocked,eval_open:blocked,eval_dunder:blocked');
});

test('descriptor builtins operate without adding privileged globals', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"descriptor-isolation"}-->
#! Descriptor Isolation

<!--hvy:plugin {"id":"descriptor-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
class Example:
    def __init__(self):
        self._value = 7

    @classmethod
    def class_name(cls):
        return cls.__name__

    @staticmethod
    def add(left, right):
        return left + right

    @property
    def value(self):
        return self._value

item = Example()
doc.header.set("descriptor_behavior", f"{Example.class_name()}|{Example.add(2, 3)}|{item.value}")
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'descriptor_behavior', 'Example|5|7');
});

test('scripting checked regex library runs without Brython native re import', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"regex"}-->
#! Regex

<!--hvy:plugin {"id":"regex-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["re"]}}-->
import re
from re import search as find, sub

match = re.search(r"Order\\s+(\\d+)", "Order 42")
compiled = re.compile(r"item-(\\d+)", re.I)
found = compiled.findall("ITEM-1 item-2")
clean = sub(r"\\s+", "-", "a b  c")
direct = find(r"b+", "abbbc").group(0)
doc.header.set("regex_result", f"{match.group(1)}|{','.join(found)}|{clean}|{direct}|{match.span(0)[0]}-{match.span(0)[1]}")
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'regex_result', '42|1,2|a-b-c|bbb|0-8');
});

test('scripting checked hashlib library matches CPython digests', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"hashlib"}-->
#! Hashlib

<!--hvy:plugin {"id":"hashlib-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["hashlib"]}}-->
import hashlib
from hashlib import md5, sha384

running = hashlib.new("SHA512")
running.update(b"part one")
running.update(b"part two")
snapshot = hashlib.sha1(b"abc")
copied = snapshot.copy()
snapshot.update(b"more")
failures = []

def expect_failure(label, action):
    try:
        action()
        failures.append(label + ":missed")
    except BaseException:
        failures.append(label + ":blocked")

expect_failure("text", lambda: hashlib.sha256("text"))
expect_failure("unknown", lambda: hashlib.new("sha3_256"))
expect_failure("private_hasher", lambda: getattr(copied, "_HvyHashlibHash" + "_" * 4 + "hasher"))

class OverriddenHex(bytes):
    def hex(self):
        return "not hex"

result = [
    hashlib.sha256(OverriddenHex(b"abc")).hexdigest()[:16],
    md5("héllo".encode()).hexdigest(),
    running.name + ":" + running.hexdigest()[:16],
    copied.digest()[:4].hex() + ":" + str(len(copied.digest())),
    sha384().hexdigest()[:16] + ":" + str(sha384().digest_size) + ":" + str(sha384().block_size),
    ",".join(sorted(hashlib.algorithms_guaranteed)),
    ",".join(failures),
]
doc.header.set("hashlib_result", "|".join(result))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  // Expected digests come from CPython's hashlib for the same inputs.
  await waitForDocumentMeta(
    page,
    'hashlib_result',
    'ba7816bf8f01cfea|be50e8478cf24ff3595bc7307fb91b50|sha512:b75a525c521be1a0|a9993e36:20|38b060a751ac9638:48:128|md5,sha1,sha224,sha256,sha384,sha512|text:blocked,unknown:blocked,private_hasher:blocked'
  );
});

test('scripting checked datetime library supports safe calendar arithmetic and ISO weeks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"datetime"}-->
#! Datetime

<!--hvy:plugin {"id":"datetime-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["datetime"]}}-->
from datetime import datetime, timedelta

value = datetime.strptime("2021-01-03 23:59:58.123456", "%Y-%m-%d %H:%M:%S.%f")
monday_year, monday_week, _ = value.isocalendar()
adjusted = value + timedelta(days=1)
sunday_year, sunday_week, _ = adjusted.isocalendar()
monday = adjusted - timedelta(days=adjusted.weekday())
week_start = monday - timedelta(days=1)
leap = datetime(2024, 2, 28) + timedelta(days=1, hours=2)
rolled = datetime(2026, 12, 31, 23, 59, 59, 999999) + timedelta(microseconds=1)
elapsed = rolled - datetime(2026, 12, 31, 23, 59, 59, 999999)
parsed = datetime.fromisoformat("2026-07-21T10:11:12.345")

invalid = "missed"
try:
    datetime(2025, 2, 29)
except ValueError:
    invalid = "blocked"

doc.header.set("datetime_result", f"{monday_year}-W{monday_week:02d}|{sunday_year}-W{sunday_week:02d}|{week_start.date().isoformat()}|{leap.isoformat()}|{rolled.isoformat()}|{elapsed.total_seconds()}|{parsed.strftime('%Y/%m/%d %H:%M:%S.%f')}|{invalid}|{timedelta(microseconds=-1).days}|{parsed}|{timedelta(microseconds=-1)}")
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(
    page,
    'datetime_result',
    '2020-W53|2021-W01|2021-01-03|2024-02-29T02:00:00|2027-01-01T00:00:00|1e-06|2026/07/21 10:11:12.345000|blocked|-1|2026-07-21 10:11:12.345000|-1 day, 23:59:59.999999'
  );
});

test('scripting checked random library supports safe sequence and numeric helpers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"random"}-->
#! Random

<!--hvy:plugin {"id":"random-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["random"]}}-->
from random import choice, choices, randint, random as random_value, randrange, sample, shuffle, uniform

shuffled = [1, 2, 3]
shuffle(shuffled)
failures = []

def expect_failure(label, action):
    try:
        action()
        failures.append(label + ":missed")
    except BaseException:
        failures.append(label + ":blocked")

expect_failure("choice", lambda: choice([]))
expect_failure("randrange", lambda: randrange(1, 1))
expect_failure("sample", lambda: sample([1], 2))
expect_failure("weights", lambda: choices([1, 2], weights=[1], k=1))
expect_failure("both_weights", lambda: choices([1, 2], weights=[1, 1], cum_weights=[1, 2], k=1))
expect_failure("zero_weights", lambda: choices([1, 2], weights=[0, 0], k=1))

result = [
    str(0.0 <= random_value() < 1.0),
    choice(["only"]),
    str(randrange(5, 6)),
    str(randrange(7, 6, -2)),
    str(randint(4, 4)),
    str(uniform(2.5, 2.5)),
    "".join(str(value) for value in sorted(sample([1, 2, 3], 3))),
    "".join(choices(["x"], k=3)),
    "".join(choices(["off", "on"], weights=[0, 1], k=3)),
    "".join(choices(["off", "on"], cum_weights=[0, 2], k=2)),
    "".join(str(value) for value in sorted(shuffled)),
    ",".join(failures),
]
doc.header.set("random_result", "|".join(result))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(
    page,
    'random_result',
    'True|only|5|7|4|2.5|123|xxx|ononon|onon|123|choice:blocked,randrange:blocked,sample:blocked,weights:blocked,both_weights:blocked,zero_weights:blocked'
  );
});

test('scripting checked datetime library does not expose runtime capabilities', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"datetime-isolation"}-->
#! Datetime Isolation

<!--hvy:plugin {"id":"datetime-isolation-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["datetime"]}}-->
import datetime

results = []

def record(label, action):
    try:
        action()
        results.append(label + ":leaked")
    except BaseException:
        results.append(label + ":blocked")

record("window", lambda: datetime.window)
record("browser", lambda: datetime.browser)
record("globals", lambda: getattr(datetime.datetime.__init__, "_" * 2 + "globals" + "_" * 2))
record("unchecked_time", lambda: eval("_" * 2 + "builtins" + "_" * 2)["_" * 2 + "import" + "_" * 2]("time"))
doc.header.set("datetime_isolation", ",".join(results))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'datetime_isolation', 'window:blocked,browser:blocked,globals:blocked,unchecked_time:blocked');
});

test('scripting checked regex library does not expose Brython re dependency modules', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"regex-isolation"}-->
#! Regex Isolation

<!--hvy:plugin {"id":"regex-isolation-check","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.1","libraries":["re"]}}-->
import re

results = []

def record(label, action):
    try:
        action()
        results.append(label + ":leaked")
    except BaseException:
        results.append(label + ":blocked")

record("re_python_re", lambda: re.python_re)
record("re_enum", lambda: re.enum)
try:
    from re import python_re
    results.append("from_python_re:leaked")
except BaseException:
    results.append("from_python_re:blocked")
try:
    from re import enum
    results.append("from_enum:leaked")
except BaseException:
    results.append("from_enum:blocked")
record("builtin_re_python_re", lambda: eval("_" * 2 + "builtins" + "_" * 2)["_" * 2 + "import" + "_" * 2]("re").python_re)
record("builtin_python_re", lambda: eval("_" * 2 + "builtins" + "_" * 2)["_" * 2 + "import" + "_" * 2]("python_re"))

doc.header.set("regex_dependency_modules", ",".join(results))
`);
  const expectedResult = 're_python_re:blocked,re_enum:blocked,from_python_re:blocked,from_enum:blocked,builtin_re_python_re:blocked,builtin_python_re:blocked';
  await page.getByRole('button', { name: 'Apply' }).click();
  await waitForDocumentMeta(page, 'regex_dependency_modules', expectedResult);
});

test('visibleScript uses the shared scripting isolation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"visibility"}-->
#! Visibility

<!--hvy:text {"id":"safe-visible","visibleScript":"return len('ok') == 2"}-->
Safe visible text

<!--hvy:text {"id":"blocked-visible","visibleScript":"try:\\n    __import__('browser')\\n    return True\\nexcept Exception:\\n    return False"}-->
Blocked visible text
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();

  await expect(page.locator('[data-component-id="safe-visible"]').first()).toBeVisible({
    timeout: SCRIPTING_IDLE_TIMEOUT_MS,
  });
  await expect(page.locator('[data-component-id="blocked-visible"]').first()).toBeHidden({
    timeout: SCRIPTING_IDLE_TIMEOUT_MS,
  });
});

test('scripting and form scripts allow return to stop execution', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"return-check"}-->
#! Return Check

<!--hvy:plugin {"id":"startup-script","plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
doc.header.set("script_return", "before")
return
doc.header.set("script_return", "after")

<!--hvy:plugin {"id":"return-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Submit","submitScript":"submit"}}-->
fields:
  - label: Value
    type: text
scripts:
  submit: |-
    doc.header.set("form_return", doc.form.get_value("Value"))
    return
    doc.header.set("form_return", "after")
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Viewer' }).click();
  await waitForScriptingIdle(page);

  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Submit' }) });
  await form.locator('input[name="Value"]').fill('before');
  await form.getByRole('button', { name: 'Submit' }).click();

  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await expect(page.locator('#rawEditor')).toContainText('script_return: before');
  await expect(page.locator('#rawEditor')).toContainText('form_return: before');
  await expect(page.locator('#rawEditor')).not.toContainText('script_return: after');
  await expect(page.locator('#rawEditor')).not.toContainText('form_return: after');
});

test('form initial scripts accept tuple-shaped dynamic options', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"tuple-options"}-->
#! Tuple Options

<!--hvy:plugin {"id":"tuple-form","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitLabel":"Submit","initialScript":"load"}}-->
fields:
  - label: Choice
    type: select
scripts:
  load: |-
    initial_runs = doc.header.get("form_initial_runs") or 0
    doc.header.set("form_initial_runs", initial_runs + 1)
    doc.form.set_options("Choice", [("a", "Alpha"), ("b", "Beta")])
    doc.header.set("initial_choice", doc.form.get_value("Choice"))
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Viewer' }).click();

  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Submit' }) });
  await expect(form.locator('select[name="Choice"] option')).toContainText(['Alpha', 'Beta']);

  await page.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await expect(page.locator('#rawEditor')).toContainText('form_initial_runs: 1');
  await expect(page.locator('#rawEditor')).toContainText('initial_choice: a');
  await page.getByRole('button', { name: 'Viewer' }).click();
  await expect(form.locator('select[name="Choice"] option')).toContainText(['Alpha', 'Beta']);
});

test('chore chart example populates chore dropdowns from the attached database', async ({ page }) => {
  await page.goto('/');
  await page.locator('#fileInput').setInputFiles('examples/chore-chart-3.hvy');
  await expect(page.getByLabel('Download file name')).toHaveValue('chore-chart-3.hvy');
  await page.getByRole('button', { name: 'CLI' }).click();
  await runCliCommand(page, writeFileCommand(
    '/chore-chart/chores-pivot/plugin.json',
    '{"id":"chores-pivot","plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"chores","queryLimit":10}}'
  ));
  await runCliCommand(page, writeFileCommand(
    '/chore-chart/leaderboard/plugin.json',
    '{"id":"leaderboard","plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"completions","queryLimit":10}}'
  ));
  await runCliCommand(page, writeFileCommand(
    '/chore-chart/add-chore/plugin.json',
    '{"id":"add-chore","plugin":"hvy.form","pluginConfig":{"version":"0.1","submitScript":"submit","submitLabel":"Add chore"}}'
  ));
  await runCliCommand(page, writeFileCommand(
    '/chore-chart/assign-chore/plugin.json',
    '{"id":"assign-chore","plugin":"hvy.form","pluginConfig":{"version":"0.1","initialScript":"load","changeScript":"load","submitScript":"submit","submitLabel":"Assign chore"}}'
  ));
  await runCliCommand(page, writeFileCommand(
    '/chore-chart/complete-chore/plugin.json',
    '{"id":"complete-chore","plugin":"hvy.form","pluginConfig":{"version":"0.1","initialScript":"load","changeScript":"load","submitScript":"submit","submitLabel":"Complete chore"}}'
  ));

  await page.getByRole('button', { name: 'Viewer' }).click();
  await expect(page.locator('#chores-pivot')).toContainText('Pick up clothes');

  const assignForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Assign chore' }) });
  await expect(assignForm.locator('select[name="Chore"] option')).toContainText(['1: Pick up clothes']);

  const completeForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Complete chore' }) });
  await expect(completeForm.locator('select[name="Chore"] option')).toContainText(['1: Pick up clothes']);

  const addForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add chore' }) });
  await addForm.locator('input[name="Title"]').fill('Wash dishes');
  await addForm.locator('textarea[name="Description"]').fill('After dinner');
  await addForm.getByRole('button', { name: 'Add chore' }).click();

  await expect(page.locator('#chores-pivot')).toContainText('Wash dishes');
  await expect(assignForm.locator('select[name="Chore"] option')).toContainText(['1: Pick up clothes', '2: Wash dishes']);
  await expect(completeForm.locator('select[name="Chore"] option')).toContainText(['1: Pick up clothes', '2: Wash dishes']);
});
