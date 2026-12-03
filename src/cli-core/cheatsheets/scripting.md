# Scripting Cheatsheet

Create a scripting plugin:

```shell
hvy insert 0 plugin /demo-area widget-script hvy.scripting
echo "doc.header.set('fake_widget_status', 'ready')" > /body/demo-area/widget-script/script.py
```

Scripts are sandboxed Brython/Python with one injected global:

```python
doc
```

Useful APIs:

```python
doc.header.get("key")
doc.header.set("key", "value")
doc.db.query("SELECT * FROM fake_widgets")
doc.db.execute("INSERT INTO fake_widgets (label) VALUES (?)", ["Orbital Widget"])
doc.cli.run("hvy request_structure --collapse")
doc.cli.write("/id/example/text.txt", "Updated text")
doc.json.parse_array(response)
doc.tool.request_structure()
doc.disable_undo()
doc.enable_undo()
```

`doc.cli.run(COMMAND)` runs one synchronous virtual CLI command and returns stdout. It supports document/file commands such as `hvy insert`, `hvy remove`, `hvy request_structure`, `cat`, `rg`, `find`, and `sed`. It does not run pipes, shell chains, redirection, `ask`, `done`, or db-table SQL commands; use `doc.db.query` and `doc.db.execute` for SQL.

`doc.cli.write(PATH, CONTENT)` replaces one writable non-raw virtual file, such as generated component `.json`, `.css`, `.txt`, and table data files. In generated component `.json` files, removing a property resets that exposed field to its component default; use an explicit empty string when the intended value is empty. It intentionally refuses `raw.hvy`; use structured CLI commands for component creation and removal.

Component handles expose `handle.set_sort_value(key, value)` and `handle.set_group_value(key, value)`. These update matching source annotations in text and table cells, return the number replaced, and mark the document for key synchronization. The owning reusable list item must define that key in `sortValueDefs` or `groupValueDefs`. Pass the visible label for an enum; do not write derived key caches directly.

Checked libraries are opt-in through `pluginConfig.libraries`: `random`, `re`, `datetime`, `zoneinfo`, `tzlocal`, and `hashlib`. The `datetime` library follows CPython, including time zones; `zoneinfo` provides IANA zones and `tzlocal` provides the viewer's zone:

```python
from datetime import datetime, timedelta, timezone
from tzlocal import get_localzone
next_day = datetime.fromisoformat("2026-07-21") + timedelta(days=1)
utc_now = datetime.now(timezone.utc).isoformat()
viewer_time = datetime.fromisoformat("2026-07-21T18:00:00Z").astimezone(get_localzone()).strftime("%Y-%m-%d %H:%M %Z")
```

The older `doc.time` helpers are deprecated aliases; use `datetime` instead.

`hashlib` provides `md5`, `sha1`, `sha224`, `sha256`, `sha384`, `sha512`, and `new(name, data)`. Hash objects support `update()`, `digest()`, `hexdigest()`, and `copy()`, and take bytes, so encode text first: `hashlib.sha256("text".encode()).hexdigest()`.

Use tool help for exact `doc.tool` call shapes:

```shell
man hvy plugin scripting tool
man hvy plugin scripting tool request_structure
man hvy plugin scripting tool grep
man hvy plugin scripting tool view_component
man hvy plugin scripting tool patch_component
man hvy plugin scripting tool create_component
man hvy plugin scripting tool remove_component
man hvy plugin scripting tool create_section
man hvy plugin scripting tool execute_sql
```

Common `doc.tool` examples:

```python
summary = doc.tool.request_structure()
hits = doc.tool.grep(query="TODO", flags="i")
component = doc.tool.view_component(component_ref="C3")
doc.tool.patch_component(component_ref="C3", edits=[{"op": "replace", "start_line": 2, "end_line": 2, "text": " New text"}])
for xref in doc.tool.get_updated_components("xref"):
    source = xref.get_parent_by_tag("reciprocal-xref-source")
```

Parse structured LLM responses from AI form submit scripts with `doc.json`:

```python
items = doc.json.parse_array(response)
first_title = str(items[0].get("title", ""))
payload = doc.json.parse_object(response)
```

`get_updated_components` returns changed components plus removed component
handles with `removed = True`. It returns nothing during initial document load.
Use `doc.tool.get_components("xref")` only when the script intentionally needs a
full scan.

Form scripts also get:

```python
doc.form.get_value("Field label")
doc.form.set_value("Field label", "value")
doc.form.set_error("Field label", "Message")
doc.form.set_field_disabled("Field label", True)
doc.form.set_submit_disabled(True, "Reason shown under the button")
doc.form.set_submit_disabled(False)
```

Scripts are wrapped in a generated function before Brython runs them, so `return` can stop a script early.
