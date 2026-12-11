import { expect, test } from 'vitest';

import { createEditorRenderer } from '../src/editor/render';
import { renderContainerEditor } from '../src/editor/components/container/container';
import { defaultBlockSchema } from '../src/document-factory';
import type { ComponentRenderHelpers, ReaderBlockRenderOptions } from '../src/editor/component-helpers';
import type { VisualBlock, VisualSection } from '../src/editor/types';

function createSection(blocks: VisualBlock[]): VisualSection {
  return {
    key: 'section-tools',
    customId: 'tools',
    contained: true,
    editorOnly: false,
    lock: false,
    idEditorOpen: false,
    isGhost: false,
    title: 'Tools',
    expanded: true,
    highlight: false,
    css: '',
    tags: '',
    description: '',
    location: 'main',
    blocks,
  };
}

test('passive editor fallback renders plain reader content without re-entering AI editor delegation', () => {
  const block = {
    id: 'block-tool',
    text: 'TypeScript',
    schemaMode: false,
    schema: {
      ...defaultBlockSchema('tool-tech-record'),
      id: 'tool-typescript',
    },
  } satisfies VisualBlock;
  const section = createSection([block]);
  let expectedOptions: ReaderBlockRenderOptions | undefined;
  const helpers = {} as ComponentRenderHelpers;
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    editorSidebarHelpDismissed: true,
    currentView: 'ai',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: (_section, _block, options) => {
      expectedOptions = options;
      return '<article>Plain reader card</article>';
    },
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => false,
  });

  const expectedResult = renderer.renderPassiveEditorBlock(section.key, block, [section]);

  expect(expectedResult).toContain('Plain reader card');
  // Editing surfaces render from the document, never from ephemeral viewer session state.
  expect(expectedOptions).toEqual({ suppressAiEditorDelegation: true, ignoreReaderSessionState: true, textPlaceholders: [] });
});

test('expected result: passive editor grid cells do not apply document slot CSS', () => {
  const child = {
    id: 'block-photo',
    text: 'Photo',
    schemaMode: false,
    schema: defaultBlockSchema('text'),
  } satisfies VisualBlock;
  const block = {
    id: 'block-grid',
    text: '',
    schemaMode: false,
    schema: {
      ...defaultBlockSchema('grid'),
      gridItems: [{ id: 'photo', css: 'display: none; max-md:order: -1;', block: child }],
    },
  } satisfies VisualBlock;
  const section = createSection([block]);
  const helpers = {} as ComponentRenderHelpers;
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    editorSidebarHelpDismissed: true,
    currentView: 'editor',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: () => '<article>Photo</article>',
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => true,
  });

  const expectedResult = renderer.renderPassiveEditorBlock(section.key, block, [section]);

  expect(expectedResult).toContain('class="reader-grid-cell is-passive-grid-cell"');
  expect(expectedResult).toContain('grid-column: 1 / span 1;');
  expect(expectedResult).not.toContain('display: none');
  expect(expectedResult).not.toContain('order: -1');
  expect(expectedResult).not.toContain('@container hvy-surface');
  expect(expectedResult).not.toContain('grid-item-passive-');
});

test('block meta fields include grid stack width for grid components', () => {
  const block = {
    id: 'block-grid',
    text: '',
    schemaMode: false,
    schema: {
      ...defaultBlockSchema('grid'),
      id: 'layout-grid',
      gridStackWidth: '30rem',
    },
  } satisfies VisualBlock;
  const section = createSection([block]);
  const helpers = {} as ComponentRenderHelpers;
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    editorSidebarHelpDismissed: true,
    currentView: 'editor',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: () => '',
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => false,
  });

  const expectedResult = renderer.renderBlockMetaFields(section.key, block);

  expect(expectedResult).toContain('Stack Width');
  expect(expectedResult).toContain('The minimum width before grid elements are displayed vertically.');
  expect(expectedResult).toContain('data-field="block-grid-stack-width"');
  expect(expectedResult).toContain('value="30rem"');
  expect(expectedResult).toContain('<span>Never</span>');
  expect(expectedResult).not.toContain('Never Stack');
});

test('block meta fields render hidden marker as a checkbox', () => {
  const block = {
    id: 'block-detail',
    text: '',
    schemaMode: false,
    schema: {
      ...defaultBlockSchema('text'),
      id: 'optional-detail',
      hideIfYes: 'yes',
    },
  } satisfies VisualBlock;
  const section = createSection([block]);
  const helpers = {} as ComponentRenderHelpers;
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    editorSidebarHelpDismissed: true,
    currentView: 'editor',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: () => '',
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => false,
  });

  const expectedResult = renderer.renderBlockMetaFields(section.key, block);

  expect(expectedResult).toContain('<span>Hidden</span>');
  expect(expectedResult).toContain('data-field="block-hide-if-yes"');
  expect(expectedResult).toContain('type="checkbox"');
  expect(expectedResult).toContain('checked');
  expect(expectedResult).not.toContain('Hide If Yes');
  expect(expectedResult).not.toContain('placeholder="yes"');
});

test('passive editor skips collapsed expandable content and rebuilds it on expansion', () => {
  const block: VisualBlock = {
    id: 'fake-expandable', text: '', schemaMode: false,
    schema: {
      ...defaultBlockSchema('expandable'),
      expandableStubBlocks: { lock: false, children: [
        { id: 'fake-stub', text: 'Fake stub', schemaMode: false, schema: defaultBlockSchema('xref-card') },
      ] },
      expandableContentBlocks: { lock: false, children: [
        { id: 'fake-content', text: 'Fake content', schemaMode: false, schema: defaultBlockSchema('xref-card') },
      ] },
    },
  };
  const section = createSection([block]);
  const helpers = {} as ComponentRenderHelpers;
  const renderedIds: string[] = [];
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    searchRevealedAncestors: {},
    editorSidebarHelpDismissed: true,
    currentView: 'editor',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: (_section, child) => {
      renderedIds.push(child.id);
      return `<article>${child.text}</article>`;
    },
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => false,
  });

  const collapsedHtml = renderer.renderPassiveEditorBlock(section.key, block, [section]);
  expect(collapsedHtml).toContain('Fake stub');
  expect(collapsedHtml).not.toContain('Fake content');
  expect(renderedIds).toEqual(['fake-stub']);

  renderedIds.length = 0;
  block.schema.expandableExpanded = true;
  const expandedHtml = renderer.renderPassiveEditorBlock(section.key, block, [section]);
  expect(expandedHtml).toContain('Fake stub');
  expect(expandedHtml).toContain('Fake content');
  expect(renderedIds).toEqual(['fake-stub', 'fake-content']);

  renderedIds.length = 0;
  block.schema.expandableExpanded = false;
  block.schema.expandableStubBlocks.children = [];
  const previewHtml = renderer.renderPassiveEditorBlock(section.key, block, [section]);
  expect(previewHtml).toContain('Fake content');
  expect(renderedIds).toEqual(['fake-content']);
});

test('container renders noSave toggle in block meta fields rather than inline editor', () => {
  const block = {
    id: 'block-container',
    text: '',
    schemaMode: false,
    schema: {
      ...defaultBlockSchema('container'),
      id: 'fake-runtime-container',
      noSave: true,
    },
  } satisfies VisualBlock;
  const section = createSection([block]);
  const helpers = {
    escapeAttr: escapeHtml,
    escapeHtml,
    ensureContainerBlocks: () => {},
    renderEditorNestedBlocks: () => '',
    renderAddComponentPicker: () => '',
  } as unknown as ComponentRenderHelpers;
  const renderer = createEditorRenderer({
    documentExtension: '.hvy',
    documentMeta: {},
    documentSections: [section],
    showAdvancedEditor: false,
    addComponentBySection: {},
    activeEditorBlock: null,
    aiEditorHostBlock: null,
    aiEditorHostSectionKey: null,
    componentPlacement: null,
    pendingEditorActivation: null,
    expandableEditorPanels: {},
    readerExpandableState: {},
    editorSidebarHelpDismissed: true,
    currentView: 'editor',
    responsivePreview: 'full',
    mobileAdjustmentMode: false,
    openTemplateDefinitionKeys: [],
    openTextLineStyleName: null,
    paragraphStyleRecentNames: [],
    pdfStylePresets: [],
    pdfStylePresetId: null,
  }, {
    escapeAttr: escapeHtml,
    escapeHtml,
    flattenSections: (sections) => sections,
    renderReaderBlock: () => '',
    renderReusableSectionOptions: () => '',
    renderOption: () => '',
    resolveBaseComponent: (componentName) => componentName,
    ensureContainerBlocks: () => {},
    ensureComponentListBlocks: () => {},
    ensureExpandableBlocks: () => {},
    ensureGridItems: () => {},
    isActiveEditorSectionTitle: () => false,
    isActiveEditorBlock: () => false,
    isDefaultUntitledSectionTitle: () => false,
    formatSectionTitle: (title) => title,
    findSectionByKey: () => section,
    buildSectionRenderSequence: (targetSection) => targetSection.blocks.map((targetBlock) => ({ kind: 'block' as const, block: targetBlock })),
    getComponentDefs: () => [],
    getSectionDefs: () => [],
    getThemeConfig: () => ({ colors: {} }),
    getComponentRenderHelpers: () => helpers,
    isBuiltinComponent: () => false,
  });

  const expectedMetaHtml = renderer.renderBlockMetaFields(section.key, block);
  expect(expectedMetaHtml).toContain("<span>Don't save contents</span>");
  expect(expectedMetaHtml).toContain('data-field="block-container-no-save"');
  expect(expectedMetaHtml).toContain('checked');

  const expectedInlineHtml = renderContainerEditor(section.key, block, helpers);
  expect(expectedInlineHtml).not.toContain('block-container-no-save');
  expect(expectedInlineHtml).not.toContain("Don't save contents");
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
