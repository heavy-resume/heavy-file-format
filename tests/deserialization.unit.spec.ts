import { expect, test } from 'vitest';

import { deserializeDocument, deserializeDocumentBytes, deserializeDocumentWithDiagnostics, getHvyDiagnosticUsageHint, getHvyResponseDiagnostics } from '../src/serialization';
import { createEmptyBlock } from '../src/document-factory';
import { resolveBaseComponentFromMeta } from '../src/component-defs';
import { parseFormSpec } from '../src/plugins/form-spec/form-spec';
import { visitBlocks } from '../src/section-ops';
import { state } from '../src/state';
import { registerSerializationTestState } from './serialization-test-helpers';

registerSerializationTestState();

test('deserializes nested expandable slot children', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {"css":"margin-bottom: 0;"}-->
    ## Summary

  <!--hvy:expandable:content {}-->

   <!--hvy:text {"css":"margin: 0;"}-->
    Expanded detail
`;

  const document = deserializeDocument(input, '.hvy');
  const block = document.sections[0]?.blocks[0];

  expect(block.schema.component).toBe('expandable');
  expect(block.schema.expandableStubBlocks.lock).toBe(false);
  expect(block.schema.expandableStubBlocks.children).toHaveLength(1);
  expect(block.schema.expandableStubBlocks.children[0]?.schema.component).toBe('text');
  expect(block.schema.expandableStubBlocks.children[0]?.text).toBe('## Summary');
  expect(block.schema.expandableContentBlocks.children).toHaveLength(1);
  expect(block.schema.expandableContentBlocks.children[0]?.text).toBe('Expanded detail');
});

test('PHVY diagnostics reject PDF-incompatible components', () => {
  const expectedResult = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {"id":"intro"}-->
Intro

<!--hvy:expandable {"id":"details"}-->
`, '.phvy');

  expect(expectedResult.document.extension).toBe('.phvy');
  expect(expectedResult.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({
      severity: 'error',
      code: 'phvy_component_not_supported',
      message: expect.stringContaining('expandable'),
    }),
  ]));
});

test('PHVY diagnostics reject sidebar sections', () => {
  const expectedResult = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"notes","location":"sidebar"}-->
#! Notes

<!--hvy:text {"id":"note"}-->
Sidebar note
`, '.phvy');

  expect(expectedResult.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({
      severity: 'error',
      code: 'phvy_sidebar_not_supported',
      message: expect.stringContaining('sidebar sections'),
    }),
  ]));
});

test('drops fields that do not belong to the deserialized component schema', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: fake-text-card
    baseType: text
    schema:
      css: "margin: 0;"
      tableRows:
        - cells: ["Wrong"]
      pluginConfig:
        table: wrong
---

<!--hvy: {"id":"mixed"}-->
#! Mixed

<!--hvy:text {"id":"plain","tableRows":[{"cells":["Wrong"]}],"pluginConfig":{"table":"wrong"},"imageFile":"wrong.png","containerBlocks":[{"text":"Wrong","schema":{"component":"text"}}]}-->
Plain text

<!--hvy:fake-text-card {"id":"custom","tableRows":[{"cells":["Wrong"]}],"pluginConfig":{"table":"wrong"}}-->
Custom text
`, '.hvy');

  const textSchema = document.sections[0]?.blocks[0]?.schema as unknown as Record<string, unknown>;
  const customSchema = document.sections[0]?.blocks[1]?.schema as unknown as Record<string, unknown>;
  const componentDefSchema = document.meta.component_defs?.[0]?.schema as unknown as Record<string, unknown>;

  expect(textSchema.kind).toBe('text');
  expect(textSchema.tableRows).toBeUndefined();
  expect(textSchema.pluginConfig).toBeUndefined();
  expect(textSchema.imageFile).toBeUndefined();
  expect(textSchema.containerBlocks).toBeUndefined();
  expect(customSchema.kind).toBe('text');
  expect(customSchema.component).toBe('fake-text-card');
  expect(customSchema.tableRows).toBeUndefined();
  expect(customSchema.pluginConfig).toBeUndefined();
  expect(componentDefSchema.kind).toBe('text');
  expect(componentDefSchema.tableRows).toBeUndefined();
  expect(componentDefSchema.pluginConfig).toBeUndefined();
});

test('deserializes reusable section definitions and section template keys', () => {
  const input = `---
hvy_version: 0.1
section_defs:
  - name: Projects
    key: resume-projects
    template:
      id: projects
      title: Projects
      excludeFromImport: true
      protectFromImport: true
      tags: reciprocal-xref-source
      blocks:
        - text: "# Projects"
          schema:
            component: text
            css: "margin: 0.5rem 0;"
      children: []
  - name: Resume Section
    key: resume-section
    repeatable: true
    templateVariables:
      section_title:
        label: Section title
    template:
      title: Resume Section
      blocks: []
      children: []
---

<!--hvy: {"id":"projects","templateKey":"resume-projects","excludeFromImport":true,"protectFromImport":true}-->
#! Projects
`;

  const document = deserializeDocument(input, '.hvy');

  expect(document.sections[0]?.templateKey).toBe('resume-projects');
  expect(document.sections[0]?.excludeFromImport).toBe(true);
  expect(document.sections[0]?.protectFromImport).toBe(true);
  expect(document.meta.section_defs?.[0]?.key).toBe('resume-projects');
  expect(document.meta.section_defs?.[0]?.template.customId).toBe('projects');
  expect(document.meta.section_defs?.[0]?.template.excludeFromImport).toBe(true);
  expect(document.meta.section_defs?.[0]?.template.protectFromImport).toBe(true);
  expect(document.meta.section_defs?.[0]?.template.blocks[0]?.text).toBe('# Projects');
  expect(document.meta.section_defs?.[1]?.repeatable).toBe(true);
  expect(document.meta.section_defs?.[1]?.templateVariables?.section_title?.label).toBe('Section title');
});

test('ignores expandable slot lock metadata', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false}-->

  <!--hvy:expandable:stub {"lock":true}-->

   <!--hvy:text {}-->
    ## Summary

  <!--hvy:expandable:content {"lock":true}-->

   <!--hvy:text {}-->
    Expanded detail
`;

  const document = deserializeDocument(input, '.hvy');
  const block = document.sections[0]?.blocks[0];

  expect(block.schema.expandableStubBlocks.lock).toBe(false);
  expect(block.schema.expandableContentBlocks.lock).toBe(false);
});

test('deserializes grid text without preserving structural indentation as code indentation', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"experience"}-->
#! Experience

 <!--hvy:grid {"gridColumns":2}-->

  <!--hvy:grid:0 {"id":"location"}-->

   <!--hvy:text {}-->
   Seattle, WA

  <!--hvy:grid:1 {"id":"date-range"}-->

   <!--hvy:text {}-->
   05/2024 - present
`;

  const document = deserializeDocument(input, '.hvy');
  const grid = document.sections[0]?.blocks[0];

  expect(grid?.schema.gridItems[0]?.block.text).toBe('Seattle, WA');
  expect(grid?.schema.gridItems[1]?.block.text).toBe('05/2024 - present');
});

test('empty grids do not automatically create text items', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"layout"}-->
#! Layout

 <!--hvy:grid {"gridColumns":2}-->
`;

  const document = deserializeDocument(input, '.hvy');
  const grid = document.sections[0]?.blocks[0];

  expect(grid?.schema.component).toBe('grid');
  expect(grid?.schema.gridItems).toHaveLength(0);
});

test('deserializes fenced code while removing outer structural indentation', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"snippet"}-->
#! Snippet

 <!--hvy:text {}-->
  \`\`\`ts
    const answer = 42;
  \`\`\`
`;

  const document = deserializeDocument(input, '.hvy');

  expect(document.sections[0]?.blocks[0]?.text).toBe('```ts\n  const answer = 42;\n```');
});

test('deserializes escaped fenced code markers as Markdown fences', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"snippet"}-->
#! Snippet

 <!--hvy:text {"id":"import-example-result","css":"margin: 0.5rem 0;"}-->
  \\\`\`\`json

  {"id":"import-example-result","css":"margin: 0.5rem 0;"}

  \\\`\`\`
`;

  const document = deserializeDocument(input, '.hvy');

  expect(document.sections[0]?.blocks[0]?.text).toBe(
    '```json\n\n{"id":"import-example-result","css":"margin: 0.5rem 0;"}\n\n```'
  );
});

test('does not treat hvy directive examples inside fenced code as components', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"snippet"}-->
#! Snippet

 <!--hvy:text {"id":"example"}-->
  \`\`\`hvy
  <!--hvy:text {"id":"import-example-result"}-->
   Import example result: pending
  \`\`\`

  This is:
  Import example result: pending
`;

  const document = deserializeDocument(input, '.hvy');

  expect(document.sections[0]?.blocks).toHaveLength(1);
  expect(document.sections[0]?.blocks[0]?.schema.id).toBe('example');
  expect(document.sections[0]?.blocks[0]?.text).toContain('<!--hvy:text {"id":"import-example-result"}-->');
  expect(document.sections[0]?.blocks[0]?.text).toContain('This is:\nImport example result: pending');
});

test('deserializes reader_max_width from document front matter', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
reader_max_width: 60rem
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  expect(document.meta.reader_max_width).toBe('60rem');
});

test('defaults reader_max_width for imported HVY without an explicit value', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  expect(document.meta.reader_max_width).toBe('60rem');
  expect(document.meta.sidebar_max_width).toBe('40rem');
  expect(document.meta.section_defaults).toEqual({
    css: 'margin: 0 0 0.5rem;',
  });
});

test('deserializes sidebar_max_width from document front matter', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
sidebar_max_width: 28rem
---

<!--hvy: {"id":"main"}-->
#! Main
`, '.hvy');

  expect(document.meta.sidebar_max_width).toBe('28rem');
});

test('uses document section contained default when section metadata omits contained', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
section_defaults:
  contained: false
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  expect(document.sections[0]?.contained).toBe(false);
});

test('deserializes plugin blocks with plugin identity and config', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - name: hvy.db-table
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
`, '.hvy');

  const block = document.sections[0]?.blocks[0];

  expect(block?.schema.component).toBe('plugin');
  expect(block?.schema.plugin).toBe('hvy.db-table');
  expect(block?.schema.pluginConfig).toEqual({
    source: 'with-file',
    table: 'work_items',
  });
});

test('deserializes a binary SQLite attachment tail from HVY bytes', () => {
  const prefix = `---
hvy_version: 0.1
plugins:
  - name: hvy.db-table
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
<!--hvy:tail {"id":"db","plugin":"hvy.db-table","mediaType":"application/vnd.sqlite3","encoding":"gzip","length":7}-->
--HVY-TAIL--
`;
  const prefixBytes = new TextEncoder().encode(prefix);
  const tailBytes = new Uint8Array([31, 139, 8, 0, 83, 81, 76]);
  const bytes = new Uint8Array(prefixBytes.length + tailBytes.length);
  bytes.set(prefixBytes, 0);
  bytes.set(tailBytes, prefixBytes.length);

  const document = deserializeDocumentBytes(bytes, '.hvy');

  expect(document.attachments).toHaveLength(1);
  expect(document.attachments[0]?.id).toBe('db');
  expect(document.attachments[0]?.meta).toEqual({
    plugin: 'hvy.db-table',
    mediaType: 'application/vnd.sqlite3',
    encoding: 'gzip',
  });
  expect(Array.from(document.attachments[0]?.bytes ?? [])).toEqual([31, 139, 8, 0, 83, 81, 76]);
});

test('deserializes section_defaults from document front matter', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
section_defaults:
  css: "margin: 0.5rem 0;"
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  expect(document.meta.section_defaults).toEqual({
    css: 'margin: 0.5rem 0;',
  });
});

test('deserializes expandable stub and content meta fields', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false}-->

  <!--hvy:expandable:stub {"css":"padding: 0.25rem 0;","description":"Collapsed summary row"}-->

   <!--hvy:text {}-->
    Stub

  <!--hvy:expandable:content {"css":"margin-top: 0.5rem;","description":"Detailed body","title":"Fake detail title"}-->

   <!--hvy:text {}-->
    Content
`;

  const document = deserializeDocument(input, '.hvy');
  const block = document.sections[0]?.blocks[0];

  expect(block.schema.expandableStubCss).toBe('padding: 0.25rem 0;');
  expect(block.schema.expandableStubDescription).toBe('Collapsed summary row');
  expect(block.schema.expandableContentCss).toBe('margin-top: 0.5rem;');
  expect(block.schema.expandableContentDescription).toBe('Detailed body');
  expect(block.schema.expandableContentTitle).toBe('Fake detail title');
});

test('deserializes uncontained section metadata', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary","contained":false,"css":"padding: 0 0.35rem;"}-->
#! Summary

 <!--hvy:text {}-->
  Summary body
`;

  const document = deserializeDocument(input, '.hvy');
  const section = document.sections[0];

  expect(section?.contained).toBe(false);
  expect(section?.css).toBe('padding: 0 0.35rem;');
});

test('deserializes custom expandable components nested under component-list slots', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: skill-record
    baseType: expandable
    schema:
      css: "margin: 0;"
      expandableAlwaysShowStub: true
      expandableExpanded: false
      expandableStubBlocks:
        lock: false
        children: []
      expandableContentBlocks:
        lock: false
        children: []
---

<!--hvy: {"id":"skills"}-->
#! Skills

 <!--hvy:component-list {"componentListComponent":"skill-record"}-->

  <!--hvy:component-list:0 {}-->

   <!--hvy:skill-record {"id":"skill-se"}-->

    <!--hvy:expandable:stub {}-->

     <!--hvy:text {}-->
      Software Engineering

    <!--hvy:expandable:content {}-->

     <!--hvy:text {}-->
      Description body
`;

  const document = deserializeDocument(input, '.hvy');
  const listBlock = document.sections[0]?.blocks[0];
  const record = listBlock.schema.componentListBlocks[0];

  expect(listBlock.schema.component).toBe('component-list');
  expect(record.schema.component).toBe('skill-record');
  expect(record.schema.expandableStubBlocks.children).toHaveLength(1);
  expect(record.schema.expandableStubBlocks.children[0]?.text).toBe('Software Engineering');
  expect(record.schema.expandableContentBlocks.children).toHaveLength(1);
  expect(record.schema.expandableContentBlocks.children[0]?.text).toBe('Description body');
});

test('reusable expandable components inherit slot css from component defs', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: education-record
    baseType: expandable
    schema:
      css: "margin: 0;"
      expandableAlwaysShowStub: true
      expandableExpanded: false
      expandableStubBlocks:
        children:
          - text: ""
            schema:
              component: table
              css: "margin: 0; margin-top: -1px;"
      expandableContentBlocks:
        css: "padding: 0.5rem;"
        children:
          - text: ""
            schema:
              component: text
              placeholder: Description
---

<!--hvy: {"id":"education"}-->
#! Education
`;

  state.document = deserializeDocument(input, '.hvy');

  const record = createEmptyBlock('education-record');

  expect(record.schema.component).toBe('education-record');
  expect(record.schema.expandableContentCss).toBe('padding: 0.5rem;');
  expect(record.schema.expandableContentBlocks.children[0]?.schema.placeholder).toBe('Description');
});

test('deserializes component-list slot order separately from file order', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"ordered-list"}-->
#! Ordered List

 <!--hvy:component-list {"componentListComponent":"text"}-->

  <!--hvy:component-list:3 {}-->

   <!--hvy:text {}-->
    Three

  <!--hvy:component-list:0 {}-->

   <!--hvy:text {}-->
    Zero

  <!--hvy:component-list:2 {}-->

   <!--hvy:text {}-->
    Two
`;

  const document = deserializeDocument(input, '.hvy');
  const listBlock = document.sections[0]?.blocks[0];

  expect(listBlock.schema.componentListBlocks.map((block) => block.text)).toEqual(['Zero', 'Two', 'Three']);
});

test('resume education record keeps C/C++ inside the education tools list', async () => {
  const fs = await import('node:fs/promises');
  const input = await fs.readFile('examples/resume.hvy', 'utf8');
  const document = deserializeDocument(input, '.hvy');
  const educationSection = document.sections.find((section) => section.customId === 'education');

  expect(educationSection).toBeTruthy();
  const educationList = educationSection!.blocks.find((block) => block.schema.component === 'component-list');
  expect(educationList).toBeTruthy();
  expect(educationList!.schema.component).toBe('component-list');

  const educationRecord = educationList!.schema.componentListBlocks[0];
  expect(educationRecord.schema.component).toBe('education-record');

  const skillsToolsBlock = educationRecord.schema.expandableContentBlocks.children.find(
    (block) => block.schema.component === 'skills-and-tools-tech-list'
  );
  expect(skillsToolsBlock).toBeTruthy();
  expect(skillsToolsBlock!.schema.gridItems).toHaveLength(2);

  const toolsContainer = skillsToolsBlock!.schema.gridItems[1]?.block;
  const toolsList = toolsContainer?.schema.containerBlocks?.find((block) => block.schema.component === 'component-list');
  expect(toolsList?.schema.component).toBe('component-list');

  const toolTitles = toolsList!.schema.componentListBlocks
    .filter((block) => resolveBaseComponentFromMeta(block.schema.component, document.meta) === 'xref-card')
    .map((block) => block.schema.xrefTitle);

  expect(toolTitles).toContain('Python');
  expect(toolTitles).toContain('C/C++');
});

test('resume example keeps filled tool records aligned with the resume template type', async () => {
  const fs = await import('node:fs/promises');
  const input = await fs.readFile('examples/resume.hvy', 'utf8');
  const document = deserializeDocument(input, '.hvy');
  const toolsSection = document.sections.find((section) => section.customId === 'tools-technologies');

  expect(toolsSection).toBeTruthy();
  const toolsList = toolsSection!.blocks.find((block) => resolveBaseComponentFromMeta(block.schema.component, document.meta) === 'component-list');

  expect(toolsList?.schema.componentListComponent).toBe('tool-tech-record');
  expect(toolsList?.schema.componentListItemLabel).toBe('tool / technology');
  expect(toolsList?.schema.componentListBlocks.map((block) => block.schema.component)).toEqual([
    'tool-tech-record',
    'tool-tech-record',
    'tool-tech-record',
    'tool-tech-record',
    'tool-tech-record',
    'tool-tech-record',
    'tool-tech-record',
  ]);
});

test('resume reciprocal xref script generates reusable source xref card types', async () => {
  const fs = await import('node:fs/promises');
  for (const path of ['examples/resume.hvy', 'examples/resume.thvy']) {
    const input = await fs.readFile(path, 'utf8');
    const document = deserializeDocument(input, path.endsWith('.thvy') ? '.thvy' : '.hvy');
    let script = '';
    visitBlocks(document.sections, (block) => {
      if (block.schema.id === 'sync-reciprocal-xrefs') {
        script = block.text;
      }
    });

    expect(script, path).toContain('TARGET_TAGS = ["skill", "tool"]');
    expect(script, path).toContain('record.has_tag(tag)');
    expect(script, path).not.toContain('TARGET_COMPONENTS');
    expect(script, path).toContain('source.component.endswith("-record")');
    expect(script, path).toContain('source.component[:-len("-record")] + "-xref-card"');
    expect(script, path).toContain('cards.set("componentListComponent", card_component)');
    expect(script, path).toContain('card = cards.append_child(card_component, None, "", "component-list")');
    expect(script, path).not.toContain('SOURCE_XREF_COMPONENTS');
    expect(script, path).not.toContain('safe_id');
    expect(script, path).not.toContain('card.set("id"');
    expect(script, path).not.toContain('cards.set("componentListComponent", "xref-card")');
  }
});

test('meeting minutes template uses reusable timestamped minute entries', async () => {
  const fs = await import('node:fs/promises');
  const input = await fs.readFile('examples/meeting-minutes.thvy', 'utf8');
  const document = deserializeDocument(input, '.thvy');

  const minuteEntry = document.meta.component_defs?.find((definition) => definition.name === 'minute-entry');
  const entries = document.sections[0]?.blocks.find((block) => block.schema.id === 'minute-entries');
  const form = document.sections[0]?.blocks.find((block) => block.schema.id === 'add-minute-entry');

  expect(minuteEntry?.baseType).toBe('container');
  expect(minuteEntry?.schema?.containerBlocks).toEqual([]);
  expect(entries?.schema.component).toBe('component-list');
  expect(entries?.schema.componentListComponent).toBe('minute-entry');
  expect(form?.schema.plugin).toBe('hvy.form');
  const parsed = parseFormSpec(form?.text ?? '', form?.schema.pluginConfig);
  expect(parsed.error).toBeNull();
  expect(parsed.spec.fields[0]?.rows).toBe(4);
  expect(parsed.spec.submitScript).toBe('add_entry');
  expect(parsed.spec.scripts.add_entry).toContain('def note_to_markdown(value):');
  expect(parsed.spec.scripts.add_entry).toContain('output.append(line + "  ")');
  expect(parsed.spec.scriptLibraries).toEqual(['datetime']);
  expect(parsed.spec.scripts.add_entry).toContain('now = datetime.now().astimezone()');
  expect(parsed.spec.scripts.add_entry).toContain('sort_id = int(now.timestamp() * 1000)');
  expect(parsed.spec.scripts.add_entry).toContain('display_time = now.strftime("%B %d, %Y at %H:%M %Z")');
  expect(parsed.spec.scripts.add_entry).toContain('hvy:sort-value');
  expect(parsed.spec.scripts.add_entry).toContain('\\"key\\":\\"Time\\"');
  expect(parsed.spec.scripts.add_entry).toContain('"id": "minute-entry-" + str(sort_id)');
  expect(parsed.spec.scripts.add_entry).not.toContain('"sortKeys": {"Time": sort_time}');
  expect(parsed.spec.scripts.add_entry).toContain('entry.append_child(');
  expect(parsed.spec.scripts.add_entry).toContain('display_time + "<!--/hvy:sort-value-->**"');
  expect(parsed.spec.scripts.add_entry).toContain('"css": "margin: 0;"');
  expect(parsed.spec.scripts.add_entry).toContain('note_to_markdown(note)');
  expect(parsed.spec.scripts.add_entry).toContain('"minute-entry-note"');
});

test('deserializes db-table query text from the plugin block body', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - name: hvy.db-table
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
 SELECT company, status
 FROM work_items
 WHERE status != 'Rejected'
`, '.hvy');

  const block = document.sections[0]?.blocks[0];

  expect(block?.schema.plugin).toBe('hvy.db-table');
  expect(block?.schema.pluginConfig).toEqual({
    source: 'with-file',
    table: 'work_items',
  });
  expect(block?.text).toBe("SELECT company, status\nFROM work_items\nWHERE status != 'Rejected'");
});

test('deserializes db-table query window settings from plugin config', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - name: hvy.db-table
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items","queryDynamicWindow":false,"queryLimit":25}}-->
 SELECT company FROM work_items
`, '.hvy');

  const block = document.sections[0]?.blocks[0];

  expect(block?.schema.pluginConfig).toEqual({
    source: 'with-file',
    table: 'work_items',
    queryDynamicWindow: false,
    queryLimit: 25,
  });
});

test('deserialization reports invalid block directive json as diagnostics with concise hints', () => {
 const result = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:text {"css":"margin: 0",}-->
  Broken
`, '.hvy');

  expect(result.document.sections[0]?.title).toBe('Summary');
  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        severity: 'error',
        code: 'invalid_block_directive_json',
      }),
    ])
  );
  expect(getHvyDiagnosticUsageHint(result.diagnostics[0]!)).toBe('Component directives must use JSON objects like `<!--hvy:text {}-->`.');
});

test('response diagnostics report orphaned expandable slots with minimal usage hints', () => {
  const diagnostics = getHvyResponseDiagnostics(`<!--hvy:expandable:stub {}-->

<!--hvy:text {}-->
Stub only`);

  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        severity: 'warning',
        code: 'expandable_slot_without_parent',
      }),
    ])
  );
  expect(getHvyDiagnosticUsageHint(diagnostics[0]!)).toBe(
    'Put expandable slots under `<!--hvy:expandable {}-->`, then add `stub` or `content`.'
  );
});

test('expandable missing content reports an error while allowing an empty stub', () => {
  const result = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {}-->
    Stub only
`, '.hvy');

  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        severity: 'error',
        code: 'expandable_missing_content',
      }),
    ])
  );
  expect(result.diagnostics).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: 'expandable_missing_stub',
      }),
    ])
  );
  const diagnostic = result.diagnostics.find((entry) => entry.code === 'expandable_missing_content');
  expect(getHvyDiagnosticUsageHint(diagnostic!)).toBe(
    'An expandable needs a content slot like `<!--hvy:expandable:content {}-->`.'
  );
});

test('deserialization discards structural hvy closing comments from LLM responses', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false,"id":"actual-main-points"}-->

  <!--hvy:expandable:stub {}-->
   <!--hvy:text {}-->
    **Summary of "Actual" (main points)**

  <!--hvy:expandable:content {}-->

   <!--hvy:text {}-->
    1. First point

<!--/hvy:expandable-->
`, '.hvy');

  const expandable = document.sections[0]?.blocks[0];
  expect(expandable?.schema.component).toBe('expandable');
  expect(expandable?.schema.expandableContentBlocks.children).toHaveLength(1);
  expect(expandable?.schema.expandableContentBlocks.children[0]?.text).toBe('1. First point');
  expect(document.sections[0]?.blocks).toHaveLength(1);
});

test('xref-card missing title is an error and missing target is a warning', () => {
  const result = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"links"}-->
#! Links

 <!--hvy:xref-card {"xrefDetail":"Detail only"}-->
`, '.hvy');

  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        severity: 'error',
        code: 'xref_card_missing_title',
      }),
      expect.objectContaining({
        severity: 'warning',
        code: 'xref_card_missing_target',
      }),
    ])
  );

  const titleDiagnostic = result.diagnostics.find((entry) => entry.code === 'xref_card_missing_title');
  const targetDiagnostic = result.diagnostics.find((entry) => entry.code === 'xref_card_missing_target');
  expect(getHvyDiagnosticUsageHint(titleDiagnostic!)).toBe(
    'An xref-card needs `xrefTitle`, for example `<!--hvy:xref-card {"xrefTitle":"Label"}-->`.'
  );
  expect(getHvyDiagnosticUsageHint(targetDiagnostic!)).toBe(
    'Add `xrefTarget`, for example `<!--hvy:xref-card {"xrefTarget":"section-id"}-->`.'
  );
});

test('xref-card URL scheme targets are invalid while workspace paths are valid', () => {
  const result = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
---

<!--hvy: {"id":"links"}-->
#! Links

 <!--hvy:xref-card {"xrefTitle":"Remote","xrefTarget":"https://example.com/doc.hvy"}-->
 <!--hvy:xref-card {"xrefTitle":"Relative","xrefTarget":"./other.hvy#summary"}-->
 <!--hvy:xref-card {"xrefTitle":"Root","xrefTarget":"/docs/other.hvy"}-->
`, '.hvy');

  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        severity: 'error',
        code: 'xref_card_invalid_target',
      }),
    ])
  );
  expect(result.diagnostics.filter((entry) => entry.code === 'xref_card_invalid_target')).toHaveLength(1);
  const diagnostic = result.diagnostics.find((entry) => entry.code === 'xref_card_invalid_target');
  expect(getHvyDiagnosticUsageHint(diagnostic!)).toBe(
    'Use a local id, `#id`, `./relative.hvy`, `../relative.hvy`, or `/workspace/path.hvy`; URL schemes are not valid xref targets.'
  );
});
