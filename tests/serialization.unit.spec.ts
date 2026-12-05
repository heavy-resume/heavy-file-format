import { expect, test } from 'vitest';

import { deserializeDocument, deserializeDocumentBytes, deserializeDocumentWithDiagnostics, HVY_TAIL_SENTINEL, serializeBlockFragment, serializeDocument, serializeDocumentBytes, wrapHvyFragmentAsDocument } from '../src/serialization';
import { serializeDocumentBytesAsync } from '../src/document-byte-serialization';
import { ensureDocumentAttachmentStore, getAttachmentDescriptors } from '../src/attachment-store';
import { markdownToReaderHtml } from '../src/markdown';
import { getTextLineStylesFromMeta } from '../src/text-line-styles';
import {
  normalizeSerialized,
  registerSerializationTestState,
  serializeWithState,
} from './serialization-test-helpers';

registerSerializationTestState();

test('preserves responsive grid slot CSS through deserialize and serialize', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
responsive_breakpoints:
  md: 46rem
---

<!--hvy: {"id":"profile"}-->
#! Profile

 <!--hvy:grid {"id":"profile-layout","gridColumns":2}-->

  <!--hvy:grid:0 {"id":"details","css":"max-md:order: 2;"}-->

   <!--hvy:text {}-->
    Details

  <!--hvy:grid:1 {"id":"photo","css":"max-md:order: 1;"}-->

   <!--hvy:text {}-->
    Photo
`, '.hvy');

  expect(document.meta.responsive_breakpoints).toEqual({ md: '46rem' });
  expect(document.sections[0]?.blocks[0]?.schema.gridItems[0]?.css).toBe('max-md:order: 2;');
  expect(serializeDocument(document)).toContain(
    '<!--hvy:grid:1 {"id":"photo","css":"max-md:order: 1;"}-->'
  );
});

test('does not serialize generated section ids into directives', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {}-->
#! AI Features
`, '.hvy');

  expect(document.sections[0]?.customId).toBe('ai-features');
  expect(serializeDocument(document)).toContain('<!--hvy: {"lock":false,"expanded":true,"highlight":false}-->');
  expect(serializeDocument(document)).not.toContain('"id":"ai-features"');
  expect(serializeDocument(document)).not.toContain('"id":"section-');
});

test('serializes authored section ids into directives', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"ai-features"}-->
#! AI Features
`, '.hvy');

  expect(serializeDocument(document)).toContain('<!--hvy: {"id":"ai-features","lock":false,"expanded":true,"highlight":false}-->');
});

test('round-trips flat sections with nested containers', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-section"}-->
#! Fake Section

 <!--hvy:container {"id":"fake-group","containerTitle":"Fake Group"}-->
  <!--hvy:container {"id":"fake-nested-group"}-->
   <!--hvy:text {"id":"fake-leaf"}-->
    Fake content

<!--hvy: {"id":"fake-peer"}-->
#! Fake Peer
`, '.hvy');

  const serialized = serializeDocument(document);
  const expectedResult = deserializeDocument(serialized, '.hvy');
  expect(expectedResult.sections.map(section => section.customId)).toEqual(['fake-section', 'fake-peer']);
  expect(expectedResult.sections[0]).not.toHaveProperty('children');
  expect(expectedResult.sections[0]).not.toHaveProperty('level');
  expect(expectedResult.sections[0].blocks[0].schema.containerBlocks[0].schema.containerBlocks[0].text).toBe('Fake content');
  expect(serialized).not.toContain('hvy:subsection');
});

test('round-trips sort value annotations in text content', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: skill-record
    baseType: text
    sortValueDefs:
      Strength:
        type: enum
        options:
          - label: Expert
            value: 100
---

<!--hvy: {"id":"skills"}-->
#! Skills

 <!--hvy:component-list {"componentListComponent":"skill-record"}-->

  <!--hvy:component-list:0 {}>

   <!--hvy:skill-record {"sortKeys":{"Strength":100}}-->
    Strength: <!--hvy:sort-value {"key":"Strength"}-->Expert<!--/hvy:sort-value-->
`, '.hvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain('sortValueDefs:');
  expect(expectedResult).toContain('<!--hvy:sort-value {"key":"Strength"}-->Expert<!--/hvy:sort-value-->');
  expect(expectedResult).toContain('"sortKeys":{"Strength":100}');
});

test('round-trips source-backed sort key metadata and plugin declarations', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: skill-record
    baseType: expandable
    sortValueDefs:
      Strength:
        type: number
---

<!--hvy: {"id":"skills"}-->
#! Skills

 <!--hvy:component-list {"componentListComponent":"skill-record"}-->

  <!--hvy:component-list:0 {}-->

   <!--hvy:skill-record {"sortKeys":{"Strength":4},"derivedSortKeyNames":["Strength"]}-->

    <!--hvy:expandable:content {}-->

     <!--hvy:plugin {"plugin":"example.skill-rating","pluginSortValues":{"Strength":4}}-->
`, '.hvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain('"derivedSortKeyNames":["Strength"]');
  expect(expectedResult).toContain('"pluginSortValues":{"Strength":4}');
});

test('serializes a single block fragment without document wrappers', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {}-->
    Short summary

  <!--hvy:expandable:content {}-->

   <!--hvy:xref-card {"xrefTitle":"Details","xrefTarget":"summary-details"}-->
`, '.hvy');

  const block = document.sections[0]?.blocks[0];
  expect(block).toBeTruthy();
  const fragment = serializeBlockFragment(block!);

  expect(fragment).toMatch(/^<!--hvy:expandable /);
  expect(fragment).toContain('<!--hvy:expandable:stub {}-->');
  expect(fragment).toContain('<!--hvy:expandable:content {}-->');
  expect(fragment).not.toContain('#! Summary');
  expect(fragment).not.toContain('hvy_version:');
});

test('round-trips a modal expandable presentation', () => {
  const source = `---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-section"}-->
#! Fake Section

 <!--hvy:expandable {"id":"fake-modal","expandablePresentation":"modal"}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {}-->
    Fake stub

  <!--hvy:expandable:content {}-->

   <!--hvy:text {}-->
    Fake detail
`;

  const document = deserializeDocument(source, '.hvy');

  expect(document.sections[0]?.blocks[0]?.schema.expandablePresentation).toBe('modal');
  expect(serializeWithState(document)).toContain('"expandablePresentation":"modal"');
});

test('omits the default inline expandable presentation and treats unknown values as inline', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-section"}-->
#! Fake Section

 <!--hvy:expandable {"id":"fake-unknown","expandablePresentation":"fake-unknown-value"}-->

  <!--hvy:expandable:content {}-->

   <!--hvy:text {}-->
    Fake detail
`, '.hvy');

  expect(document.sections[0]?.blocks[0]?.schema.expandablePresentation).toBe('inline');
  expect(serializeWithState(document)).not.toContain('expandablePresentation');
});

test('round-trips reusable section metadata and template keys', () => {
  const document = deserializeDocument(`---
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
    template:
      title: Resume Section
      blocks: []
      children: []
---

<!--hvy: {"id":"projects","templateKey":"resume-projects","excludeFromImport":true,"protectFromImport":true}-->
#! Projects
`, '.hvy');

  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('key: resume-projects');
  expect(expectedResult).toContain('excludeFromImport: true');
  expect(expectedResult).toContain('protectFromImport: true');
  expect(expectedResult).toContain('repeatable: true');
  expect(expectedResult).toContain('"excludeFromImport":true,"protectFromImport":true,"templateKey":"resume-projects"');
  expect(expectedResult).not.toContain('idEditorOpen');
});

test('serializes slot markers without child component payloads', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"layout"}-->
#! Layout

 <!--hvy:grid {"gridColumns":2}-->

  <!--hvy:grid:0 {"id":"skills"}-->

   <!--hvy:component-list {"componentListComponent":"text"}-->
    ## Skills

  <!--hvy:grid:1 {"id":"details"}-->

   <!--hvy:container {}-->

    <!--hvy:text {}-->
     Detail body
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect(output).toMatch(/<!--hvy:grid:0 {"id":"skills"}-->/);
  expect(output).toMatch(/<!--hvy:grid:1 {"id":"details"}-->/);
  expect(output).toMatch(/\n\s*<!--hvy:component-list \{\}-->/);
  expect(output).toMatch(/\n\s*<!--hvy:container \{\}-->/);
  expect(output).not.toMatch(/<!--hvy:grid:\d+\s+\{[^\n>]*"component"/);
  expect(output).not.toMatch(/<!--hvy:grid:\d+\s+\{[^\n>]*"column"/);
  expect(output).not.toMatch(/<!--hvy:container:\d+\s+\{[^\n>]*"component"/);
  expect(output).not.toMatch(/<!--hvy:component-list:\d+\s+\{[^\n>]*"component"/);
});

test('serializes grid stack width when it differs from the default', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"layout"}-->
#! Layout

 <!--hvy:grid {"gridColumns":2,"gridStackWidth":"30rem"}-->

  <!--hvy:grid:0 {"id":"skills"}-->

   <!--hvy:text {}-->
    Skills
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:grid {"gridStackWidth":"30rem"}-->');
});

test('does not serialize default grid stack width', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"layout"}-->
#! Layout

 <!--hvy:grid {"gridColumns":2,"gridStackWidth":"50rem"}-->

  <!--hvy:grid:0 {"id":"skills"}-->

   <!--hvy:text {}-->
    Skills
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:grid {}-->');
  expect(output).not.toContain('gridStackWidth');
});

test('round-trips component-list display defaults, sort keys, and container collapse fields', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"skills"}-->
#! Skills

<!--hvy:component-list {"componentListComponent":"text","componentListDefaultSortKey":"Job Match","componentListDefaultSortDirection":"desc","componentListDefaultGroupKey":"Category","componentListGroupsExpanded":true,"componentListGroupCollapsedPreviewRem":4}-->

 <!--hvy:component-list:0 {}>

  <!--hvy:text {"sortKeys":{"Job Match":92},"groupKeys":{"Category":"Database"}}-->
   PostgreSQL

<!--hvy:container {"containerTitle":"Details","containerExpanded":false,"containerCollapsedPreviewRem":2.5}-->

 <!--hvy:text {}-->
  Detail
`;

  const document = deserializeDocument(input, '.hvy');
  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('"componentListDefaultSortKey":"Job Match"');
  expect(expectedResult).toContain('"componentListDefaultSortDirection":"desc"');
  expect(expectedResult).toContain('"componentListDefaultGroupKey":"Category"');
  expect(expectedResult).toContain('"componentListGroupsExpanded":true');
  expect(expectedResult).toContain('"componentListGroupCollapsedPreviewRem":4');
  expect(expectedResult).toContain('"sortKeys":{"Job Match":92}');
  expect(expectedResult).toContain('"groupKeys":{"Category":"Database"}');
  expect(expectedResult).toContain('"containerTitle":"Details"');
  expect(expectedResult).toContain('"containerExpanded":false');
  expect(expectedResult).toContain('"containerCollapsedPreviewRem":2.5');
});

test('serializes a noSave container as an empty container', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"feed"}-->
#! Feed

 <!--hvy:container {"id":"fake-feed","noSave":true}-->

  <!--hvy:text {}-->
   Fake runtime row

 <!--hvy:text {}-->
  After the feed
`, '.hvy');

  expect(document.sections[0]?.blocks[0]?.schema.noSave).toBe(true);
  expect(document.sections[0]?.blocks[0]?.schema.containerBlocks.map((block) => block.text)).toEqual(['Fake runtime row']);

  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('<!--hvy:container {"id":"fake-feed","noSave":true}-->');
  expect(expectedResult).not.toContain('Fake runtime row');
  expect(expectedResult).toContain('After the feed');
  expect(deserializeDocument(expectedResult, '.hvy').sections[0]?.blocks.map((block) => block.schema.component)).toEqual(['container', 'text']);
});

test('round-trips reusable xref-card target tag filters', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: skill-xref-card
    baseType: xref-card
    schema:
      xrefTargetTagFilter: skill
---

<!--hvy: {"id":"featured"}-->
#! Featured

 <!--hvy:component-list {"componentListComponent":"skill-xref-card"}-->

  <!--hvy:component-list:0 {}-->

   <!--hvy:skill-xref-card {"xrefTitle":"TypeScript","xrefTarget":"skill-typescript","xrefTargetTagFilter":"skill"}-->
`;

  const document = deserializeDocument(input, '.hvy');
  const expectedResult = serializeWithState(document);

  expect(document.meta.component_defs?.[0]?.schema).toMatchObject({ xrefTargetTagFilter: 'skill' });
  expect(document.sections[0]?.blocks[0]?.schema.componentListComponent).toBe('skill-xref-card');
  expect(document.sections[0]?.blocks[0]?.schema.componentListBlocks[0]?.schema.xrefTargetTagFilter).toBe('skill');
  expect(expectedResult).toContain('xrefTargetTagFilter: skill');
  expect(expectedResult).toContain('<!--hvy:skill-xref-card {"xrefTitle":"TypeScript","xrefTarget":"skill-typescript"}-->');
});

test('round-trips xref display fields on referenceable non-xref blocks', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: skill-record
    baseType: expandable
    schema:
      tags: skill
      xrefTitle: "{% skill %}"
      xrefDetail: "{% detail %}"
---

<!--hvy: {"id":"skills"}-->
#! Skills

 <!--hvy:text {"id":"tool-typescript","tags":"tool","xrefTitle":"TypeScript","xrefDetail":"Primary language"}-->
  TypeScript

 <!--hvy:skill-record {"id":"skill-platform","tags":"skill","xrefTitle":"Platform Engineering","xrefDetail":"Core capability"}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {}-->
    Platform Engineering

  <!--hvy:expandable:content {}-->

   <!--hvy:text {}-->
    Builds shared systems.
`;

  const document = deserializeDocument(input, '.hvy');
  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('<!--hvy:text {"id":"tool-typescript","tags":"tool","xrefTitle":"TypeScript","xrefDetail":"Primary language"}-->');
  expect(expectedResult).toContain('<!--hvy:skill-record {"id":"skill-platform","xrefTitle":"Platform Engineering","xrefDetail":"Core capability"}-->');
});

test('round-trips trailing spaces in text block lines', () => {
  const input = [
    '---',
    'hvy_version: 0.1',
    '---',
    '',
    '<!--hvy: {"id":"locations"}-->',
    '#! Locations',
    '',
    ' <!--hvy:text {"css":"margin: 0.5rem 0; line-height: 1.5;","lock":true}-->',
    '  **Location:** ',
    '',
    '  **Target Location(s):** ',
    '',
  ].join('\n');

  const document = deserializeDocument(input, '.hvy');
  const block = document.sections[0]?.blocks[0];

  expect(block?.text).toBe('**Location:** \n\n**Target Location(s):** ');

  const expectedResult = serializeWithState(document);
  expect(expectedResult).toContain('  **Location:** \n');
  expect(expectedResult.endsWith('  **Target Location(s):** \n')).toBe(true);
});

test('serializes text block prose with natural 120-column wrapping', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:text {"id":"intro"}-->
  ${'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega '.repeat(2).trim()}
`, '.hvy');

  const expectedResult = serializeDocument(document);
  const textLines = expectedResult
    .split('\n')
    .filter((line) => line.includes('Alpha beta') || line.includes('omega'));

  expect(textLines.length).toBeGreaterThan(1);
  expect(textLines.every((line) => line.length <= 120)).toBe(true);
  expect(deserializeDocument(expectedResult, '.hvy').sections[0]?.blocks[0]?.text.replace(/\s+/g, ' ').trim()).toBe(
    document.sections[0]?.blocks[0]?.text.replace(/\s+/g, ' ').trim()
  );
});

test('serializes long markdown list items without wrapping them into artificial paragraphs', () => {
  const longBullet =
    '- Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega alpha beta gamma delta';
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:text {"id":"intro"}-->
  ${longBullet}
`, '.hvy');

  const expectedResult = serializeDocument(document);
  const textLines = expectedResult.split('\n').filter((line) => line.includes('Alpha beta'));

  expect(textLines).toEqual([`  ${longBullet}`]);
  expect(deserializeDocument(expectedResult, '.hvy').sections[0]?.blocks[0]?.text).toBe(longBullet);
});

test('serialization wrapping preserves code plugin and fenced text bodies', () => {
  const longCodeLine = 'const value = "' + 'x'.repeat(150) + '";';
  const longScriptLine = 'doc.header.set("long_value", "' + 'y'.repeat(150) + '")';
  const longFenceLine = 'fenced ' + 'z'.repeat(150);
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:code {"codeLanguage":"js"}-->
  ${longCodeLine}

 <!--hvy:plugin {"plugin":"hvy.scripting","pluginConfig":{"version":"0.1"}}-->
  ${longScriptLine}

 <!--hvy:text {"id":"fenced"}-->
  \`\`\`text
  ${longFenceLine}
  \`\`\`
`, '.hvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain(longCodeLine);
  expect(expectedResult).toContain(longScriptLine);
  expect(expectedResult).toContain(longFenceLine);
});

test('serializes expandable stub and content meta fields on the expandable slot markers', () => {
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
  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:expandable:stub {"css":"padding: 0.25rem 0;","description":"Collapsed summary row"}-->');
  expect(output).toContain('<!--hvy:expandable:content {"css":"margin-top: 0.5rem;","description":"Detailed body","title":"Fake detail title"}-->');
  expect(output).not.toContain('"expandableStubCss"');
  expect(output).not.toContain('"expandableContentCss"');
  expect(output).not.toContain('"expandableStubDescription"');
  expect(output).not.toContain('"expandableContentDescription"');
  expect(output).not.toContain('"expandableContentTitle"');
});

test('preserves reader_max_width in document front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
reader_max_width: 60rem
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('reader_max_width: 60rem');
});

test('preserves sidebar_max_width in document front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
sidebar_max_width: 28rem
---

<!--hvy: {"id":"main"}-->
#! Main
`, '.hvy');

  expect(serializeWithState(document)).toContain('sidebar_max_width: 28rem');
});

test('preserves PHVY PDF page settings in document front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
pdf_page:
  margins: [0.5in, 1in, 0.5in, 1in]
  debug: true
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.phvy');

  const output = serializeWithState(document);

  expect(output).toContain('pdf_page:');
  expect(output).toContain('margins:');
  expect(output).toContain('- 0.5in');
  expect(output).toContain('- 1in');
  expect(output).toContain('debug: true');
});

test('serializes reusable section template block schemas without runtime-only component defaults', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
section_defs:
  - name: publications-section
    template:
      id: publications
      title: Publications
      blocks:
        - text: "# Publications"
          schema:
            component: text
            css: "margin: 0.5rem 0;"
        - text: ""
          schema:
            component: table
            lock: true
            css: "margin: 0.5rem 0 0;"
            tags: table-header
            description: Publication table header
            tableColumns: ["PUBLICATION", "PUBLISHER", "DATE"]
        - text: ""
          schema:
            component: component-list
            css: "margin: 0;"
            componentListComponent: publication-record
            componentListItemLabel: publication
            tags: publication
      children: []
component_defs:
  - name: publication-record
    baseType: expandable
    schema:
      css: "margin: 0;"
      expandableContentBlocks:
        css: "padding: 0.5rem;"
        children:
          - text: ""
            schema:
              component: text
              placeholder: Publication details
---

<!--hvy: {"id":"root"}-->
#! Root
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('component: text');
  expect(output).toContain('component: table');
  expect(output).toContain('component: component-list');
  expect(output).toContain('tableColumns:');
  expect(output).toContain('componentListComponent: publication-record');
  expect(output).toContain('css: "padding: 0.5rem;"');
  expect(output).not.toContain('codeLanguage: ts');
  expect(output).not.toContain('containerBlocks: []');
  expect(output).not.toContain('expandableStubComponent: container');
  expect(output).not.toContain('buttonLabel: Generate');
  expect(output).not.toContain('carouselDurationMs: 3000');
  expect(output).not.toContain('carouselShowFrame: true');
});

test('serializes plugin blocks with plugin identity and config', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - name: hvy.db-table
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->');
  expect(output).not.toContain('"pluginUrl"');
});

test('adds declarations for used built-in plugins when serializing', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - id: example.preserved
    uuid: example-preserved-primary
---

<!--hvy: {"id":"plugins"}-->
#! Plugins

<!--hvy:grid {"gridColumns":1}-->

 <!--hvy:grid:0 {}-->

  <!--hvy:plugin {"plugin":"hvy.qr-code"}-->
  https://example.invalid/qr-code

<!--hvy:plugin {"plugin":"example.undeclared"}-->
`, '.phvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain('  - id: example.preserved');
  expect(expectedResult).toContain('  - id: hvy.qr-code');
  expect(expectedResult.match(/id: hvy\.qr-code/g)).toHaveLength(1);
  expect(expectedResult).not.toContain('  - id: example.undeclared');
});

test('does not duplicate an existing built-in plugin declaration when serializing', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - id: hvy.qr-code
---

<!--hvy: {"id":"plugins"}-->
#! Plugins

<!--hvy:plugin {"plugin":"hvy.qr-code"}-->
https://example.invalid/qr-code
`, '.phvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult.match(/id: hvy\.qr-code/g)).toHaveLength(1);
});

test('serializes only fields owned by the block component', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"mixed"}-->
#! Mixed

<!--hvy:text {"id":"plain","tableRows":[{"cells":["Wrong"]}],"plugin":"hvy.db-table","pluginConfig":{"table":"wrong"},"imageFile":"wrong.png","containerBlocks":[{"text":"Wrong","schema":{"component":"text"}}]}-->
Plain text

<!--hvy:table {"id":"facts","tableColumns":["Name"],"tableRows":[{"cells":["Ada"]}],"plugin":"hvy.db-table","imageFile":"wrong.png"}-->
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:text {"id":"plain"}-->');
  expect(output).toContain('<!--hvy:table {"id":"facts","tableColumns":["Name"]}-->');
  expect(output).toContain('| Ada |');
  expect(output).not.toContain('"plugin":"hvy.db-table"');
  expect(output).not.toContain('"pluginConfig"');
  expect(output).not.toContain('"imageFile":"wrong.png"');
  expect(output).not.toContain('"containerBlocks"');
  expect(output).not.toContain('"tableRows":[{"cells":["Wrong"]}]');
});

test('serializes custom component schemas using their resolved base type fields', () => {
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
  - name: fake-table-card
    baseType: table
    schema:
      tableColumns: ["Name"]
      tableRows:
        - cells: ["Ada"]
      imageFile: wrong.png
---

<!--hvy: {"id":"custom"}-->
#! Custom

<!--hvy:fake-text-card {"id":"plain","tableRows":[{"cells":["Wrong"]}],"pluginConfig":{"table":"wrong"}}-->
Custom text

<!--hvy:fake-table-card {"id":"facts","tableRows":[{"cells":["Grace"]}],"imageFile":"wrong.png"}-->
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('name: fake-text-card');
  expect(output).toContain('name: fake-table-card');
  expect(output).toContain('tableColumns:');
  expect(output).toContain('<!--hvy:fake-text-card {"id":"plain"}-->');
  expect(output).toContain('<!--hvy:fake-table-card {"id":"facts"}-->');
  expect(output).toContain('| Grace |');
  expect(output).not.toContain('pluginConfig:');
  expect(output).not.toContain('imageFile: wrong.png');
  expect(output).not.toContain('"pluginConfig"');
  expect(output).not.toContain('"imageFile"');
});

test('round-trips editor-only button fields', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"header","editorOnly":true}-->
#! Header Tools

<!--hvy:button {"id":"generate-pronunciation-button","editorOnly":true,"buttonLabel":"Generate","buttonAction":"ai-generate","buttonPositionTargetId":"resume-pronunciation","buttonCss":"position: absolute; top: 0.25rem; right: 0.25rem;","buttonInputCharLimit":120,"buttonOutputCharLimit":80,"buttonVisibleScript":"return True","buttonSourceScript":"return doc.component.get_text('resume-name')","buttonPrompt":"Return pronunciation only.","buttonTargetScript":"doc.component.set_text('resume-pronunciation', response)"}-->
`, '.hvy');

  const section = document.sections[0];
  const button = section?.blocks[0];

  expect(section?.editorOnly).toBe(true);
  expect(button?.schema.component).toBe('button');
  expect(button?.schema.editorOnly).toBe(true);
  expect(button?.schema.buttonLabel).toBe('Generate');
  expect(button?.schema.buttonAction).toBe('ai-generate');
  expect(button?.schema.buttonPositionTargetId).toBe('resume-pronunciation');

  const expectedResult = serializeWithState(document);
  expect(expectedResult).toContain('<!--hvy: {"id":"header","lock":false,"expanded":true,"highlight":false,"editorOnly":true}-->');
  expect(expectedResult).toContain('<!--hvy:button {"id":"generate-pronunciation-button","editorOnly":true');
  expect(expectedResult).toContain('"buttonVisibleScript":"return True"');
  expect(expectedResult).toContain('"buttonTargetScript":"doc.component.set_text');
});

test('round-trips named location markers', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"layout"}-->
#! Layout

<!--hvy:location-marker {"locationMarkerName":"primary-actions"}-->
`, '.hvy');

  const marker = document.sections[0]?.blocks[0];
  expect(marker?.schema.kind).toBe('location-marker');
  expect(marker?.schema.locationMarkerName).toBe('primary-actions');
  expect(serializeDocument(document)).toContain(
    '<!--hvy:location-marker {"locationMarkerName":"primary-actions"}-->'
  );
});

test('round-trips block visibility scripts', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"header"}-->
#! Header

<!--hvy:text {"id":"dependent","visibleScript":"return not doc.component.is_empty('name')"}-->
Dependent text
`, '.hvy');

  const block = document.sections[0]?.blocks[0];
  expect(block?.schema.visibleScript).toBe("return not doc.component.is_empty('name')");

  const expectedResult = serializeWithState(document);
  expect(expectedResult).toContain('"visibleScript":"return not doc.component.is_empty');
});

test('round-trips block hide-if-yes markers', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"header"}-->
#! Header

<!--hvy:text {"id":"optional-detail","hideIfYes":"yes"}-->
Optional detail
`, '.hvy');

  const block = document.sections[0]?.blocks[0];
  expect(block?.schema.hideIfYes).toBe('yes');

  const expectedResult = serializeWithState(document);
  expect(expectedResult).toContain('"hideIfYes":"yes"');
});

test('section priority round-trips as section metadata', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"header","priority":true}-->
#! Header
`, '.hvy');

  expect(document.sections[0]?.priority).toBe(true);

  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('"priority":true');
  expect(deserializeDocument(expectedResult, '.hvy').sections[0]?.priority).toBe(true);
});

test('serializes db-table query text in the plugin block body', () => {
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

  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->');
  expect(output).toContain('SELECT company, status');
  expect(output).toContain("WHERE status != 'Rejected'");
});

test('serializes db-table query window settings in plugin config', () => {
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

  const output = serializeWithState(document);

  expect(output).toContain('"queryDynamicWindow":false');
  expect(output).toContain('"queryLimit":25');
});

test('serializes a document tail preamble and binary bytes for attached SQLite payloads', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
`, '.hvy');

  document.attachments = [
    {
      id: 'db',
      meta: {
        plugin: 'hvy.db-table',
        mediaType: 'application/vnd.sqlite3',
        encoding: 'gzip',
      },
      bytes: new Uint8Array([31, 139, 8, 0, 72, 86, 89]),
    },
  ];

  const serializedText = serializeWithState(document);
  const serializedBytes = serializeDocumentBytes(document);
  const tailLength = document.attachments[0].bytes.length;
  const serializedPrefix = new TextDecoder().decode(serializedBytes.slice(0, serializedBytes.length - tailLength));

  expect(serializedText).toContain('<!--hvy:tail {"id":"db","plugin":"hvy.db-table","mediaType":"application/vnd.sqlite3","encoding":"gzip","length":7}-->');
  expect(serializedText).toContain(HVY_TAIL_SENTINEL);
  expect(serializedPrefix).toContain(HVY_TAIL_SENTINEL);
  expect(Array.from(serializedBytes.slice(-tailLength))).toEqual([31, 139, 8, 0, 72, 86, 89]);
});

test('preserves section_defaults in document front matter on round-trip', () => {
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

  const output = serializeWithState(document);

  expect(output).toContain('section_defaults:');
  expect(output).toContain('css: "margin: 0.5rem 0;"');
});

test('preserves document paragraph spacing in front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
typography:
  paragraphSpacing: 0.7rem
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 Hello
`, '.hvy');

  expect(document.meta.typography).toEqual({ paragraphSpacing: '0.7rem' });
  expect(serializeWithState(document)).toContain('paragraphSpacing: 0.7rem');
});

test('preserves application metadata in document front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
metadata:
  com.example.records:
    record_id: abc123
    revision: 7
---

<!--hvy: {"id":"summary"}-->
#! Summary
`, '.hvy');

  const expectedResult = serializeWithState(document);

  expect(expectedResult).toContain('metadata:');
  expect(expectedResult).toContain('com.example.records:');
  expect(expectedResult).toContain('record_id: abc123');
  expect(expectedResult).toContain('revision: 7');
});

test('rejects application metadata deeper than two object levels', () => {
  const expectedResult = deserializeDocumentWithDiagnostics(`---
hvy_version: 0.1
metadata:
  com.example.records:
    sync:
      revision: 7
---

<!--hvy: {"id":"summary"}-->
#! Summary
`, '.hvy');

  expect(expectedResult.diagnostics).toContainEqual({
    severity: 'error',
    code: 'invalid_document_metadata',
    message: 'metadata.com.example.records.sync exceeds the two-object-level nesting limit.',
  });
});

test('preserves text_line_styles in document front matter on round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
text_line_styles:
  role:
    label: Role heading
    css: "font-weight: 700;"
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 ^role^ #### Foo
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('text_line_styles:');
  expect(output).toContain('role:');
  expect(output).toContain('label: Role heading');
  expect(output).toContain('^role^ #### Foo');
});

test('renders serialized soft-wrapped text_line_styles as one styled paragraph after round-trip', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
text_line_styles:
  detail-body:
    label: Detail body
    css: "margin-left: 0.5rem;"
---

<!--hvy: {"id":"summary"}-->
#! Summary

<!--hvy:text {}-->
 ^detail-body^ Planning, coordinating, and delivering cross-functional work with clear scope, ownership, timelines, risks, and decision points.
`, '.hvy');

  const output = serializeWithState(document);
  const roundTripped = deserializeDocument(output, '.hvy');
  const text = roundTripped.sections[0]?.blocks[0]?.text ?? '';
  const html = markdownToReaderHtml(text, {
    textLineStyles: getTextLineStylesFromMeta(roundTripped.meta),
  });

  expect(output).toContain('^detail-body^ Planning, coordinating, and delivering cross-functional work');
  expect(output).toMatch(/\n\s+risks, and decision points\./);
  expect(html.match(/data-hvy-text-line-style="detail-body"/g)).toHaveLength(1);
  expect(html).not.toContain('</div><p>risks');
});

test('wrapHvyFragmentAsDocument includes optional front matter metadata', () => {
  const wrapped = wrapHvyFragmentAsDocument('<!--hvy:text {}-->\n Hello', {
    meta: {
      component_defaults: {
        'xref-card': {
          css: 'padding: 0.5rem;',
        },
      },
    },
  });

  expect(wrapped).toContain('hvy_version: 0.1');
  expect(wrapped).toContain('reader_max_width: 60rem');
  expect(wrapped).toContain('component_defaults:');
  expect(wrapped).toContain('xref-card:');
  expect(wrapped).toContain('css: "padding: 0.5rem;"');
});

test('keeps sibling blocks under a single expandable stub slot on round-trip', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:expandable {"expandableAlwaysShowStub":true,"expandableExpanded":false}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:table {}-->

   <!--hvy:container {}-->
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect((output.match(/<!--hvy:expandable:stub \{\}-->/g) ?? []).length).toBe(1);
  expect(output).toMatch(/<!--hvy:expandable:stub \{\}-->[\s\S]*<!--hvy:table \{\}-->[\s\S]*<!--hvy:container \{\}-->/);
});

test('custom grid components use direct grid slots without an extra grid wrapper', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: skills-and-tools-tech-list
    baseType: grid
    schema:
      css: "margin: 0.5rem 0 0;"
      gridColumns: 2
      gridItems:
        - id: relevant-skills
          block:
            text: ""
            schema:
              component: component-list
              componentListComponent: xref-card
              css: "margin: 0;"
        - id: tools-technologies
          block:
            text: ""
            schema:
              component: component-list
              componentListComponent: xref-card
              css: "margin: 0;"
---

<!--hvy: {"id":"layout"}-->
#! Layout

 <!--hvy:skills-and-tools-tech-list {}-->

  <!--hvy:grid:0 {"id":"history-skills"}-->

   <!--hvy:component-list {"componentListComponent":"xref-card","css":"margin: 0;"}-->

    <!--hvy:component-list:0 {}-->

     <!--hvy:text {}-->
      #### Skills

  <!--hvy:grid:1 {"id":"history-tools-technologies"}-->

   <!--hvy:component-list {"componentListComponent":"xref-card","css":"margin: 0;"}-->

    <!--hvy:component-list:0 {}-->

     <!--hvy:text {}-->
      #### Tools
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect(output).toContain('<!--hvy:skills-and-tools-tech-list {}-->');
  expect(output).toMatch(/<!--hvy:grid:0 {"id":"history-skills"}-->/);
  expect(output).toMatch(/<!--hvy:grid:1 {"id":"history-tools-technologies"}-->/);
  expect(output).not.toMatch(/<!--hvy:grid:\d+\s+\{[^\n>]*"column"/);
  expect(output).not.toMatch(/<!--hvy:skills-and-tools-tech-list \{[^]*?<!--hvy:grid \{\}-->/);
});

test('inline grid items without authored ids do not gain serialized random ids', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: resume-header
    baseType: grid
    schema:
      gridColumns: 2
      gridItems:
        - block:
            text: <!-- value {"placeholder":"Location"} -->
            schema:
              component: text
              css: "margin: 0;"
              fillIn: true
        - id: dates
          block:
            text: <!-- value {"placeholder":"Dates"} -->
            schema:
              component: text
              css: "margin: 0; text-align: right;"
              fillIn: true
---

<!--hvy: {"id":"header"}-->
#! Header
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('gridItems:\n        - block:');
  expect(output).not.toMatch(/id: griditem-[a-z0-9]+/);
  expect(output).toContain('id: dates');
});

test('component def expandable slot css survives header serialization', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: education-record
    baseType: expandable
    schema:
      css: "margin: 0;"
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
`, '.hvy');

  const output = serializeWithState(document);

  expect(output).toContain('expandableContentBlocks:');
  expect(output).toContain('css: "padding: 0.5rem;"');
});

test('component-list numeric slot indexes control display order with file order breaking ties', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"ordered-list"}-->
#! Ordered List

 <!--hvy:component-list {"componentListComponent":"text"}-->

  <!--hvy:component-list:2 {}-->

   <!--hvy:text {}-->
    Third in file, index 2

  <!--hvy:component-list:1 {}-->

   <!--hvy:text {}-->
    First by index

  <!--hvy:component-list:1 {}-->

   <!--hvy:text {}-->
    Second by tie-break
`;

  const document = deserializeDocument(input, '.hvy');
  const listBlock = document.sections[0]?.blocks[0];
  const items = listBlock.schema.componentListBlocks.map((block) => block.text);

  expect(items).toEqual([
    'First by index',
    'Second by tie-break',
    'Third in file, index 2',
  ]);
});

test('component-list item labels round-trip through directives', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"skills"}-->
#! Skills

 <!--hvy:component-list {"componentListComponent":"skill-record","componentListItemLabel":"skill"}-->
`;

  const document = deserializeDocument(input, '.hvy');
  const listBlock = document.sections[0]?.blocks[0];
  const output = serializeWithState(document);

  expect(listBlock.schema.componentListItemLabel).toBe('skill');
  expect(output).toContain('<!--hvy:component-list {"componentListComponent":"skill-record","componentListItemLabel":"skill"}-->');
});

test('component template definitions preserve nested builtin component types', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: history-record
    baseType: expandable
    schema:
      component: history-record
      expandableStubBlocks:
        lock: false
        children:
          - text: ""
            schema:
              component: table
              tableColumns: ["YEAR", "ORGANIZATION", "TITLE"]
              tableRows:
                - cells:
                    - ""
                    - ""
                    - ""
      expandableContentBlocks:
        lock: false
        children: []
---

<!--hvy: {"id":"history"}-->
#! History
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect(output).not.toContain('component: history-record');
  expect(output).toContain('component: table');
  expect(output).toContain('tableColumns:\n                - YEAR\n                - ORGANIZATION\n                - TITLE');
});

test('component template definitions preserve template value tokens in schema strings', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: history-record
    baseType: expandable
    schema:
      description: "{% description | block %}"
      expandableStubBlocks:
        lock: false
        children:
          - text: ""
            schema:
              component: table
              tableColumns: ["YEAR", "ORGANIZATION", "TITLE"]
              tableRows:
                - cells: ["{% years %}", "{% organization | text %}", "{% role %}"]
---

<!--hvy: {"id":"history"}-->
#! History
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect(output).toContain('description: "{% description | block %}"');
  expect(output).toContain('- "{% years %}"');
  expect(output).toContain('- "{% organization | text %}"');
  expect(output).toContain('- "{% role %}"');
});

test('component template definitions preserve flavor schemas and descriptions', () => {
  const input = `---
hvy_version: 0.1
component_defs:
  - name: award-record
    baseType: expandable
    schema:
      component: award-record
      expandableStubBlocks:
        children:
          - text: "{% award %}"
            schema:
              component: text
    flavors:
      - name: detailed
        description: Use when the source has award details.
        schema:
          component: award-record
          expandableContentBlocks:
            children:
              - text: "{% details | block %}"
                schema:
                  component: text
---

<!--hvy: {"id":"summary"}-->
#! Summary
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);

  expect(output).toContain('flavors:');
  expect(output).toContain('name: detailed');
  expect(output).toContain('description: Use when the source has award details.');
  expect(output).not.toContain('component: award-record');
  expect(output).toContain('text: "{% details | block %}"');
});

test('serializes uncontained section metadata without changing section shape on round-trip', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary","contained":false,"css":"padding: 0 0.35rem;"}-->
#! Summary

 <!--hvy:text {}-->
  Summary body
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);
  const roundTripped = deserializeDocument(output, '.hvy');

  expect(output).toContain('<!--hvy: {"id":"summary","lock":false,"expanded":true,"highlight":false,"contained":false,"css":"padding: 0 0.35rem;"}-->');
  expect(roundTripped.sections[0]?.contained).toBe(false);
  expect(roundTripped.sections[0]?.css).toBe('padding: 0 0.35rem;');
});

test('serializes contained section override when document default is uncontained', () => {
  const input = `---
hvy_version: 0.1
section_defaults:
  contained: false
---

<!--hvy: {"id":"summary","contained":true}-->
#! Summary

 <!--hvy:text {}-->
  Summary body
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);
  const roundTripped = deserializeDocument(output, '.hvy');

  expect(output).toContain('<!--hvy: {"id":"summary","lock":false,"expanded":true,"highlight":false,"contained":true}-->');
  expect(roundTripped.sections[0]?.contained).toBe(true);
});

test('round-trips text showCopy metadata', () => {
  const input = `---
hvy_version: 0.1
---

<!--hvy: {"id":"summary"}-->
#! Summary

 <!--hvy:text {"id":"copyable","showCopy":true}-->
  Copy this text
`;

  const document = deserializeDocument(input, '.hvy');
  const output = serializeWithState(document);
  const roundTripped = deserializeDocument(output, '.hvy');

  expect(output).toContain('<!--hvy:text {"id":"copyable","showCopy":true}-->');
  expect(roundTripped.sections[0]?.blocks[0]?.schema.showCopy).toBe(true);
});

test('round-trips migrated example files without reintroducing slot-level component fields', async () => {
  const fs = await import('node:fs/promises');
  const files: Array<[string, '.hvy' | '.thvy' | '.phvy']> = [
    ['examples/resume.hvy', '.hvy'],
    ['examples/resume.thvy', '.thvy'],
    ['examples/pdf-template.phvy', '.phvy'],
    ['examples/example.hvy', '.hvy'],
    ['examples/study-tools.hvy', '.hvy'],
  ];

  for (const [path, extension] of files) {
    const input = await fs.readFile(path, 'utf8');
    const document = deserializeDocument(input, extension);
    const output = serializeWithState(document);

    expect(output, path).not.toMatch(
      /<!--hvy:(?:expandable:(?:stub|content)|grid:\d+|component-list:\d+|container:\d+)\s+\{[^\n>]*"component"/
    );
    expect(output, path).not.toMatch(/<!--hvy:skills-and-tools-tech-list \{[^]*?<!--hvy:grid \{\}-->/);
  }
});

test('resume template uses fill-in heading text for the default name', async () => {
  const fs = await import('node:fs/promises');
  const input = await fs.readFile('examples/resume.thvy', 'utf8');
  const document = deserializeDocument(input, '.thvy');
  const header = document.sections.find((section) => section.customId === 'header');
  const name = header?.blocks[0];
  const pronunciation = header?.blocks[1];

  expect(name?.text.trim()).toBe('# <!-- value {"placeholder":"Name"} -->');
  expect(name?.schema.placeholder).toBe('');
  expect(name?.schema.fillIn).toBe(true);
  expect(pronunciation?.schema.visibleScript).toContain('doc.component.get_text("resume-name")');
});

test('serialize -> deserialize -> serialize stays stable for migrated examples', async () => {
  const fs = await import('node:fs/promises');
  const files: Array<[string, '.hvy' | '.thvy' | '.phvy']> = [
    ['examples/resume.hvy', '.hvy'],
    ['examples/resume.thvy', '.thvy'],
    ['examples/pdf-template.phvy', '.phvy'],
    ['examples/example.hvy', '.hvy'],
    ['examples/study-tools.hvy', '.hvy'],
  ];

  for (const [path, extension] of files) {
    const input = await fs.readFile(path, 'utf8');
    const firstDocument = deserializeDocument(input, extension);
    const firstSerialized = serializeWithState(firstDocument);
    const secondDocument = deserializeDocument(firstSerialized, extension);
    const secondSerialized = serializeWithState(secondDocument);

    expect(normalizeSerialized(secondSerialized), `${path} should be stable after one round-trip`).toBe(
      normalizeSerialized(firstSerialized)
    );
  }
});

test('image component round-trips imageFile, imageAlt, and caption schema fields', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"cover"}-->
#! Cover

<!--hvy:image {"imageFile":"hero.png","imageAlt":"Cover photo","caption":{"text":"Hero caption","schema":{"kind":"text","component":"text","align":"center"}},"allowDocumentImageReuse":false,"css":"margin: 0.5rem auto; display: block;"}-->
`, '.hvy');

  const block = document.sections[0]?.blocks[0];
  expect(block?.schema.component).toBe('image');
  expect(block?.schema.imageFile).toBe('hero.png');
  expect(block?.schema.imageAlt).toBe('Cover photo');
  expect(block?.schema.caption?.text).toBe('Hero caption');
  expect(block?.schema.caption?.schema.align).toBe('center');
  expect(block?.schema.allowDocumentImageReuse).toBe(false);

  const output = serializeWithState(document);
  expect(output).toContain('<!--hvy:image {');
  expect(output).toContain('"imageFile":"hero.png"');
  expect(output).toContain('"imageAlt":"Cover photo"');
  expect(output).toContain('"caption":{"text":"Hero caption"');
  expect(output).toContain('"allowDocumentImageReuse":false');
});

test('image component migrates string captions to styled caption payloads', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"cover"}-->
#! Cover

<!--hvy:image {"imageFile":"hero.png","imageAlt":"Cover photo","caption":"Hero caption"}-->
`, '.hvy');

  const block = document.sections[0]?.blocks[0];
  expect(block?.schema.caption?.text).toBe('Hero caption');
  expect(block?.schema.caption?.schema.align).toBe('center');

  const output = serializeWithState(document);
  expect(output).toContain('"caption":{"text":"Hero caption"');
  expect(output).not.toContain('"caption":"Hero caption"');
});

test('serializes and parses multiple tail attachments with byte slicing', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"data"}-->
#! Data

<!--hvy:image {"imageFile":"a.png"}-->
`, '.hvy');

  document.attachments = [
    {
      id: 'db',
      meta: { plugin: 'hvy.db-table', mediaType: 'application/vnd.sqlite3', encoding: 'gzip' },
      bytes: new Uint8Array([1, 2, 3, 4]),
    },
    {
      id: 'image:a.png',
      meta: { mediaType: 'image/png' },
      bytes: new Uint8Array([10, 20, 30]),
    },
  ];

  const serializedBytes = serializeDocumentBytes(document);
  const serializedText = new TextDecoder().decode(serializedBytes);
  expect(serializedText).toContain('"id":"db"');
  expect(serializedText).toContain('"length":4');
  expect(serializedText).toContain('"id":"image:a.png"');
  expect(serializedText).toContain('"length":3');
  expect(serializedText).toContain(HVY_TAIL_SENTINEL);

  // Bytes after sentinel should equal concatenation of the two attachments.
  const sentinelMarker = `\n${HVY_TAIL_SENTINEL}\n`;
  const sentinelIndex = serializedText.lastIndexOf(sentinelMarker);
  const tailStart = new TextEncoder().encode(serializedText.slice(0, sentinelIndex + sentinelMarker.length)).length;
  expect(Array.from(serializedBytes.slice(tailStart))).toEqual([1, 2, 3, 4, 10, 20, 30]);
});

test('round-trips tail attachments in a THVY template', () => {
  const document = deserializeDocument('---\nhvy_version: 0.1\n---\n', '.thvy');
  document.attachments = [{
    id: 'db',
    meta: { plugin: 'hvy.db-table', mediaType: 'application/vnd.sqlite3' },
    bytes: new Uint8Array([1, 2, 3, 4]),
  }];

  const expectedResult = deserializeDocumentBytes(serializeDocumentBytes(document), '.thvy');

  expect(expectedResult.extension).toBe('.thvy');
  expect(expectedResult.attachments[0]?.id).toBe('db');
  expect(Array.from(expectedResult.attachments[0]?.bytes ?? [])).toEqual([1, 2, 3, 4]);
});

test('round-trips multiple tail attachments through serialize -> bytes -> deserialize', async () => {
  const { deserializeDocumentBytesWithDiagnostics } = await import('../src/serialization');

  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"data"}-->
#! Data
`, '.hvy');

  document.attachments = [
    {
      id: 'db',
      meta: { mediaType: 'application/octet-stream' },
      bytes: new Uint8Array([1, 2, 3, 4]),
    },
    {
      id: 'image:a.png',
      meta: { mediaType: 'image/png' },
      bytes: new Uint8Array([10, 20, 30]),
    },
  ];

  const bytes = serializeDocumentBytes(document);
  const result = deserializeDocumentBytesWithDiagnostics(bytes, '.hvy');

  expect(result.document.attachments).toHaveLength(2);
  expect(result.document.attachments[0].id).toBe('db');
  expect(Array.from(result.document.attachments[0].bytes)).toEqual([1, 2, 3, 4]);
  expect(result.document.attachments[1].id).toBe('image:a.png');
  expect(Array.from(result.document.attachments[1].bytes)).toEqual([10, 20, 30]);
});

test('round-trips carousel component config with image tail attachments', async () => {
  const { deserializeDocumentBytesWithDiagnostics } = await import('../src/serialization');
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"gallery"}-->
#! Gallery

<!--hvy:carousel {"carouselDurationMs":2500,"carouselShowFrame":false,"allowDocumentImageReuse":false,"carouselImages":[{"imageFile":"a.png","caption":"A"},{"imageFile":"b.png","imageAlt":"B alt"}]}-->
`, '.hvy');
  document.attachments = [
    { id: 'image:a.png', meta: { mediaType: 'image/png' }, bytes: new Uint8Array([1, 2]) },
    { id: 'image:b.png', meta: { mediaType: 'image/png' }, bytes: new Uint8Array([3, 4]) },
  ];

  const bytes = serializeDocumentBytes(document);
  const expectedResult = deserializeDocumentBytesWithDiagnostics(bytes, '.hvy').document;
  const block = expectedResult.sections[0]?.blocks[0];

  expect(block?.schema.component).toBe('carousel');
  expect(block?.schema.carouselDurationMs).toBe(2500);
  expect(block?.schema.carouselShowFrame).toBe(false);
  expect(block?.schema.allowDocumentImageReuse).toBe(false);
  expect(block?.schema.carouselImages).toMatchObject([
      { imageFile: 'a.png', caption: 'A' },
      { imageFile: 'b.png', imageAlt: 'B alt' },
  ]);
  expect(expectedResult.attachments.map((attachment) => attachment.id)).toEqual(['image:a.png', 'image:b.png']);
  expect(Array.from(expectedResult.attachments[1]?.bytes ?? [])).toEqual([3, 4]);
});

test('expected result: byte deserialization indexes lazy tail attachments before materializing bytes', () => {
  const prefix = `---
hvy_version: 0.1
---

<!--hvy: {"id":"gallery"}-->
#! Gallery

<!--hvy:image {"imageFile":"photo.png"}-->
<!--hvy:tail {"id":"image:photo.png","mediaType":"image/png","length":4}-->
${HVY_TAIL_SENTINEL}
`;
  const prefixBytes = new TextEncoder().encode(prefix);
  const bytes = new Uint8Array(prefixBytes.length + 4);
  bytes.set(prefixBytes, 0);
  bytes.set([8, 9, 10, 11], prefixBytes.length);

  const document = deserializeDocumentBytes(bytes, '.hvy');
  const store = ensureDocumentAttachmentStore(document);

  expect(getAttachmentDescriptors(document)).toEqual([
    { id: 'image:photo.png', meta: { mediaType: 'image/png' }, length: 4 },
  ]);
  expect(store.getDescriptor('image:photo.png')?.length).toBe(4);
  expect(Array.from(store.get('image:photo.png')?.bytes ?? [])).toEqual([8, 9, 10, 11]);
});

test('expected result: attachment store overwrites ids and preserves declaration order', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"data"}-->
#! Data
`, '.hvy');
  const store = ensureDocumentAttachmentStore(document);

  store.set('image:first.png', { mediaType: 'image/png' }, new Uint8Array([1]));
  store.set('db', { mediaType: 'application/octet-stream' }, new Uint8Array([2]));
  store.set('image:first.png', { mediaType: 'image/png', updated: true }, new Uint8Array([3, 4]));

  expect(store.listDescriptors()).toEqual([
    { id: 'image:first.png', meta: { mediaType: 'image/png', updated: true }, length: 2 },
    { id: 'db', meta: { mediaType: 'application/octet-stream' }, length: 1 },
  ]);
  expect(Array.from(store.get('image:first.png')?.bytes ?? [])).toEqual([3, 4]);
});

test('expected result: async serializer receives text body, descriptors, and recall API', async () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
---

<!--hvy: {"id":"data"}-->
#! Data
`, '.hvy');
  document.attachments = [
    { id: 'db', meta: { mediaType: 'application/octet-stream' }, bytes: new Uint8Array([1, 2]) },
  ];

  const expectedResult = await serializeDocumentBytesAsync(document, {
    async serializeDocumentBytes(request) {
      expect(request.textBody).toContain(HVY_TAIL_SENTINEL);
      expect(request.tail).toEqual([{ id: 'db', meta: { mediaType: 'application/octet-stream' }, length: 2 }]);
      expect(Array.from(await request.recallAttachment('db') ?? [])).toEqual([1, 2]);
      return new TextEncoder().encode('native-result');
    },
  });

  expect(new TextDecoder().decode(expectedResult)).toBe('native-result');
});

test('expected result: component definitions and flavors preserve root text through serialization', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: fake-text-template
    baseType: text
    text: "Fake {% fake_label %}"
    schema:
      placeholder: Fake placeholder
    flavors:
      - name: fake-alternate
        text: Fake alternate text
        schema:
          css: "font-weight: bold;"
---
`, '.thvy');
  expect(document.meta.component_defs?.[0]?.template?.text).toBe('Fake {% fake_label %}');

  const expectedResult = deserializeDocument(serializeDocument(document), '.thvy');

  expect(expectedResult.meta.component_defs?.[0]?.text).toBe('Fake {% fake_label %}');
  expect(expectedResult.meta.component_defs?.[0]?.template?.text).toBe('Fake {% fake_label %}');
  expect(expectedResult.meta.component_defs?.[0]?.flavors?.[0]?.template?.text).toBe('Fake alternate text');
  expect(expectedResult.meta.component_defs?.[0]?.flavors?.[0]?.schema?.css).toBe('font-weight: bold;');
});

test('expected result: unmodified custom references in section definitions stay reusable shorthand', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
component_defs:
  - name: fake-reusable-text
    baseType: text
    text: Fake default
    schema:
      css: "font-weight: bold;"
section_defs:
  - name: Fake Section
    template:
      title: Fake Title
      blocks:
        - component: fake-reusable-text
---
`, '.thvy');
  expect(document.meta.section_defs?.[0]?.template?.blocks[0].text).toBe('Fake default');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain('blocks:\n        - component: fake-reusable-text');
});

test('keeps a reusable form template script as a literal block through serialization', () => {
  const document = deserializeDocument(`---
hvy_version: 0.1
plugins:
  - id: hvy.form
component_defs:
  - name: scored-form
    baseType: plugin
    schema:
      component: plugin
      plugin: hvy.form
    text: |
      fields: []
      scripts:
        grade: |
          total = int(doc.form.get("a") or 0) + int(doc.form.get("b") or 0) + int(doc.form.get("c"))
          if total > 10:
              doc.form.set("note", "big")
---

<!--hvy: {"id":"intro"}-->
#! Intro

 <!--hvy:text {}-->
  Body
`, '.hvy');

  const expectedResult = serializeDocument(document);

  expect(expectedResult).toContain('    text: |');
  expect(expectedResult).not.toContain('    text: >');
  expect(expectedResult).toContain('        total = int(doc.form.get("a") or 0) + int(doc.form.get("b") or 0) + int(doc.form.get("c"))');
  expect(deserializeDocument(expectedResult, '.hvy').meta.component_defs?.[0]?.text)
    .toBe(document.meta.component_defs?.[0]?.text);
});
