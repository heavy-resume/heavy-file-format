import { expect, test } from 'vitest';

import { createEmptyBlock, createEmptySection } from '../src/document-factory';
import { buildPdfExportDocDefinition } from '../src/pdf-export/doc-definition';
import { getHvyPdfBlob } from '../src/pdf-export/export';
import { renderPdfInlineMarkdown, renderPdfTextBlock } from '../src/pdf-export/text';
import type { HvyPdfMakeNodeObject } from '../src/pdf-export/types';
import type { VisualDocument } from '../src/types';
import { createDefaultTextCaption } from '../src/caption';

test('pdfmake backend produces a PDF blob for a strategy-filtered document', async () => {
  const block = createEmptyBlock('text');
  block.schema.id = 'intro';
  block.text = 'PDF export smoke test.';
  const section = createEmptySection('');
  section.customId = 'summary';
  section.title = 'Summary';
  section.blocks = [block];
  const document: VisualDocument = {
    meta: { title: 'PDF Smoke' },
    extension: '.hvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = await getHvyPdfBlob(document, {
    strategy: { rules: [{ id: 'summary', pageBreakBefore: true }] },
  });

  expect(expectedResult.type).toBe('application/pdf');
  expect(expectedResult.size).toBeGreaterThan(1000);
});

test('password export encrypts with AES-256 instead of reusing the cached preview PDF', async () => {
  const block = createEmptyBlock('text');
  block.text = 'Confidential export.';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: { title: 'PDF Password' },
    extension: '.hvy',
    attachments: [],
    sections: [section],
  };

  const previewPdf = await new Response(await getHvyPdfBlob(document)).text();
  const passwordPdf = await new Response(await getHvyPdfBlob(document, { password: 'fake-password' })).text();

  expect(previewPdf).not.toContain('/Encrypt');
  expect(passwordPdf).toContain('/Encrypt');
  expect(passwordPdf).toMatch(/\/Filter \/Standard[\s\S]*\/V 5/);
});

test('PDF doc definition renders component-list children as exportable content', () => {
  const firstItem = createEmptyBlock('text');
  firstItem.text = 'First repeated item.';
  const secondItem = createEmptyBlock('text');
  secondItem.text = 'Second repeated item.';
  const listBlock = createEmptyBlock('component-list');
  listBlock.schema.componentListBlocks = [firstItem, secondItem];
  const section = createEmptySection('');
  section.title = 'Repeated Items';
  section.blocks = [listBlock];
  const document: VisualDocument = {
    meta: { title: 'PDF Component List' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);

  expect(JSON.stringify(expectedResult.content)).toContain('First repeated item.');
  expect(JSON.stringify(expectedResult.content)).toContain('Second repeated item.');
  expect(JSON.stringify(expectedResult.content)).not.toContain('Unsupported PDF export component');
});

test('PDF doc definition omits unfilled placeholder-only text blocks', () => {
  const unfilledHeading = createEmptyBlock('text');
  unfilledHeading.schema.fillIn = true;
  unfilledHeading.text = '^section-heading^ #### <!-- value {"placeholder":"Classes Or \'\' if no classes"} -->';
  const emptyPlaceholder = createEmptyBlock('text');
  emptyPlaceholder.schema.placeholder = 'classes';
  const filledText = createEmptyBlock('text');
  filledText.text = 'Visible education details.';
  const section = createEmptySection('');
  section.title = 'Education';
  section.blocks = [unfilledHeading, emptyPlaceholder, filledText];
  const document: VisualDocument = {
    meta: { title: 'PDF Placeholders' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const serialized = JSON.stringify(expectedResult.content);

  expect(serialized).toContain('Visible education details.');
  expect(serialized).not.toContain('####');
  expect(serialized).not.toContain('classes');
  expect(serialized).not.toContain('<!-- value');
});

test('PDF text rendering keeps soft-wrapped text line styles in one styled node', () => {
  const expectedResult = renderPdfTextBlock(
    '^detail-body^ Planning, coordinating, and delivering cross-functional work with clear scope, ownership, timelines,\nrisks, and decision points.',
    '',
    {
      visibility: 'show',
      pageBreakBefore: false,
      pageBreakAfter: false,
      pdfStyle: {},
    }
  );

  expect(expectedResult.text).toBe(
    'Planning, coordinating, and delivering cross-functional work with clear scope, ownership, timelines, risks, and decision points.'
  );
  expect(expectedResult.style).toBe('detailBody');
  expect(expectedResult.stack).toBeUndefined();
});

test('PDF text rendering preserves markdown links as PDF annotations', () => {
  const expectedResult = renderPdfTextBlock(
    'Read the [reference](https://example.com).',
    '',
    {
      visibility: 'show',
      pageBreakBefore: false,
      pageBreakAfter: false,
      pdfStyle: {},
    }
  );

  expect(expectedResult.text).toEqual([
    'Read the ',
    { text: 'reference', link: 'https://example.com' },
    '.',
  ]);
});

test('PDF text rendering does not apply paragraph spacing between bullet items', () => {
  const expectedResult = renderPdfTextBlock(
    '- First bullet\n- Second bullet\n- Third bullet',
    '',
    {
      visibility: 'show',
      pageBreakBefore: false,
      pageBreakAfter: false,
      pdfStyle: {},
    }
  );

  expect(expectedResult.style).toEqual(['list', 'paragraph']);
  expect(expectedResult.ul).toEqual([
    { text: 'First bullet', style: 'paragraph', margin: [0, 0, 0, 0] },
    { text: 'Second bullet', style: 'paragraph', margin: [0, 0, 0, 0] },
    { text: 'Third bullet', style: 'paragraph', margin: [0, 0, 0, 0] },
  ]);
});

test('PDF doc definition applies component CSS margins to block wrappers', () => {
  const firstBlock = createEmptyBlock('text');
  firstBlock.schema.id = 'first';
  firstBlock.schema.css = 'margin: 0.5rem 0 1rem 0.25rem;';
  firstBlock.text = 'First block';
  const secondBlock = createEmptyBlock('table');
  secondBlock.schema.id = 'second';
  secondBlock.schema.css = 'margin-bottom: 2rem;';
  secondBlock.schema.tableColumns = ['Column'];
  secondBlock.schema.tableRows = [{ cells: ['Cell'] }];
  const section = createEmptySection('');
  section.blocks = [firstBlock, secondBlock];
  const document: VisualDocument = {
    meta: { title: 'PDF Component Margins' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const firstNode = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const secondNode = firstSection.stack?.[1] as HvyPdfMakeNodeObject | undefined;

  expect(firstNode?.margin).toEqual([3, 6, 0, 12]);
  expect(firstNode?.stack).toEqual([
    { text: 'First block', style: 'paragraph', margin: [0, 0, 0, 0] },
  ]);
  expect(secondNode?.margin).toEqual([0, 0, 0, 24]);
});

test('expected result: PDF text component margins preserve paragraph spacing for single and multiple paragraphs', () => {
  const singleParagraph = createEmptyBlock('text');
  singleParagraph.schema.id = 'single-paragraph';
  singleParagraph.schema.css = 'margin: 0.5rem 0 0;';
  singleParagraph.text = 'A single paragraph that can wrap across rendered lines.';
  const multipleParagraphs = createEmptyBlock('text');
  multipleParagraphs.schema.id = 'multiple-paragraphs';
  multipleParagraphs.schema.css = 'margin: 0.5rem 0 0;';
  multipleParagraphs.text = 'First paragraph.\n\nSecond paragraph.';
  const section = createEmptySection('');
  section.blocks = [singleParagraph, multipleParagraphs];
  const document: VisualDocument = {
    meta: { title: 'PDF Paragraph Spacing' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const sectionNode = expectedResult.content[0] as HvyPdfMakeNodeObject;
  const singleParagraphNode = sectionNode.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const multipleParagraphNode = sectionNode.stack?.[1] as HvyPdfMakeNodeObject | undefined;

  expect(singleParagraphNode?.margin).toEqual([0, 6, 0, 0]);
  expect(singleParagraphNode?.stack).toEqual([
    { text: 'A single paragraph that can wrap across rendered lines.', style: 'paragraph', margin: [0, 0, 0, 0] },
  ]);
  expect(multipleParagraphNode?.margin).toEqual([0, 6, 0, 0]);
  expect(multipleParagraphNode?.stack).toEqual([
    { text: 'First paragraph.', style: 'paragraph' },
    { text: 'Second paragraph.', style: 'paragraph', margin: [0, 0, 0, 0] },
  ]);
});

test('PDF table rendering resolves escaped Markdown punctuation in cells', () => {
  const table = createEmptyBlock('table');
  table.schema.tableColumns = ['Location'];
  table.schema.tableRows = [{ cells: ['Fairwood Greens (southeast)\\*'] }];
  const section = createEmptySection('');
  section.blocks = [table];
  const document: VisualDocument = {
    meta: { title: 'PDF Table Markdown' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const sectionNode = expectedResult.content[0] as HvyPdfMakeNodeObject;
  const tableNode = sectionNode.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const cell = tableNode?.table?.body[1]?.[0] as HvyPdfMakeNodeObject | undefined;

  expect(cell?.text).toEqual(['Fairwood Greens (southeast)', '*']);
});

test('PDF doc definition maps container CSS box styling to a flow box', () => {
  const child = createEmptyBlock('text');
  child.text = 'Box content';
  const container = createEmptyBlock('container');
  container.schema.id = 'styled-container';
  container.schema.css = 'background-color: var(--hvy-surface); color: #ffffff; padding: 0.25in 0.5in; border: 2pt solid var(--hvy-border);';
  container.schema.containerBlocks = [child];
  const section = createEmptySection('');
  section.blocks = [container];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Box Styling',
      theme: {
        colors: {
          '--hvy-surface': '#123456',
          '--hvy-border': '#abcdef',
        },
      },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const boxNode = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const cell = boxNode?.table?.body[0]?.[0] as HvyPdfMakeNodeObject | undefined;
  const boxLayout = boxNode?.layout as Record<string, () => unknown> | undefined;

  expect(boxNode?.table?.widths).toEqual([504]);
  expect(cell?.fillColor).toBe('#123456');
  expect(cell?.color).toBe('#ffffff');
  expect(JSON.stringify(cell?.stack)).toContain('Box content');
  expect(boxLayout?.paddingLeft()).toBe(36);
  expect(boxLayout?.paddingTop()).toBe(18);
  expect(boxLayout?.hLineWidth()).toBe(2);
  expect(boxLayout?.hLineColor()).toBe('#abcdef');
});

test('pdfmake backend produces a PDF blob with a styled flow box', async () => {
  const child = createEmptyBlock('text');
  child.text = 'Styled box PDF export.';
  const container = createEmptyBlock('container');
  container.schema.css = 'background: #f8fafc; padding: 0.2in; border: 1pt solid #cbd5e1;';
  container.schema.containerBlocks = [child];
  const section = createEmptySection('');
  section.blocks = [container];
  const document: VisualDocument = {
    meta: { title: 'PDF Styled Box Blob' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = await getHvyPdfBlob(document);

  expect(expectedResult.type).toBe('application/pdf');
  expect(expectedResult.size).toBeGreaterThan(1000);
});

test('PDF doc definition applies section default and explicit CSS margins', () => {
  const defaultSection = createEmptySection('');
  defaultSection.customId = 'default-section';
  defaultSection.blocks = [createEmptyBlock('text')];
  defaultSection.blocks[0].text = 'Default section';
  const explicitSection = createEmptySection('');
  explicitSection.customId = 'explicit-section';
  explicitSection.css = 'margin-top: 1rem; margin-bottom: 2rem;';
  explicitSection.blocks = [createEmptyBlock('text')];
  explicitSection.blocks[0].text = 'Explicit section';
  const document: VisualDocument = {
    meta: {
      title: 'PDF Section Margins',
      section_defaults: { css: 'margin: 0 0 0.5rem;' },
    },
    extension: '.phvy',
    attachments: [],
    sections: [defaultSection, explicitSection],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const defaultNode = expectedResult.content[0] as HvyPdfMakeNodeObject;
  const explicitNode = expectedResult.content[1] as HvyPdfMakeNodeObject;

  expect(defaultNode.margin).toEqual([0, 0, 0, 6]);
  expect(explicitNode.margin).toEqual([0, 12, 0, 24]);
});

test('PDF doc definition widens styled section boxes for negative margin bleed', () => {
  const block = createEmptyBlock('text');
  block.text = 'Bleed header';
  const section = createEmptySection('');
  section.customId = 'bleed-section';
  section.css = 'margin: -0.75in -0.75in 0; background: #24566f; padding: 0.25in;';
  section.blocks = [block];
  const document: VisualDocument = {
    meta: { title: 'PDF Bleed Section' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const bleedNode = expectedResult.content[0];
  expect(typeof bleedNode).not.toBe('string');
  if (typeof bleedNode === 'string') return;
  const cell = bleedNode.table?.body[0]?.[0] as HvyPdfMakeNodeObject | undefined;
  const boxLayout = bleedNode.layout as Record<string, () => unknown> | undefined;

  expect(bleedNode.margin).toEqual([-54, -54, -54, 0]);
  expect(bleedNode.table?.widths).toEqual([612]);
  expect(cell?.fillColor).toBe('#24566f');
  expect(boxLayout?.paddingLeft()).toBe(18);
  expect(JSON.stringify(cell?.stack)).toContain('Bleed header');
});

test('PDF doc definition uses PHVY document page margins', () => {
  const block = createEmptyBlock('text');
  block.text = 'Page margin text.';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Page Margins',
      pdf_page: { margins: ['0.5in', '1in', '0.5in', '1in'] },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);

  expect(expectedResult.pageMargins).toEqual([36, 72, 36, 72]);
});

test('PDF doc definition renders debug page bounds into PDF background', () => {
  const block = createEmptyBlock('text');
  block.text = 'Page margin text.';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Debug Bounds',
      pdf_page: { margins: ['0.5in', '1in', '0.5in', '1in'], debug: true },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);

  expect(typeof expectedResult.background).toBe('function');
  if (typeof expectedResult.background !== 'function') return;
  expect(expectedResult.background(1, { width: 612, height: 792 })).toEqual(expect.objectContaining({
    absolutePosition: { x: 0, y: 0 },
    canvas: [
      expect.objectContaining({ type: 'rect', x: 0, y: 0, w: 612, h: 792, lineColor: '#dc2626' }),
      expect.objectContaining({ type: 'rect', x: 36, y: 72, w: 540, h: 648, lineColor: '#2563eb' }),
    ],
  }));
});

test('pdfmake backend produces a PDF blob with debug page bounds enabled', async () => {
  const block = createEmptyBlock('text');
  block.schema.id = 'debug-intro';
  block.text = 'PDF export debug bounds smoke test.';
  const section = createEmptySection('');
  section.customId = 'debug-summary';
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Debug Smoke',
      pdf_page: { margins: ['0.5in', '1in', '0.5in', '1in'], debug: true },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = await getHvyPdfBlob(document);

  expect(expectedResult.type).toBe('application/pdf');
  expect(expectedResult.size).toBeGreaterThan(1000);
});

test('PDF doc definition omits debug page bounds when PDF debug is disabled', () => {
  const block = createEmptyBlock('text');
  block.text = 'Page margin text.';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Debug Bounds',
      pdf_page: { margins: ['0.5in', '1in', '0.5in', '1in'] },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);

  expect(expectedResult.background).toBeUndefined();
});

test('PDF export keeps QR static SVG captions visible with debug bounds enabled', async () => {
  const block = createEmptyBlock('image');
  block.schema.id = 'qr';
  block.schema.css = 'width: 15rem; height: auto; display: block;';
  block.schema.imageFile = 'qr-code.svg';
  block.schema.imageAlt = 'Generated QR code';
  block.schema.caption = createDefaultTextCaption('Scan code');
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF QR Debug',
      pdf_page: { margins: ['0.75in', '0.75in', '0.75in', '0.75in'], debug: true },
    },
    extension: '.phvy',
    attachments: [
      {
        id: 'image:qr-code.svg',
        meta: { mediaType: 'image/svg+xml' },
        bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" fill="#fff"/><rect x="64" y="64" width="512" height="512" fill="#111827"/></svg>'),
      },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const serialized = JSON.stringify(expectedResult.content);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const qrNode = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const qrInner = qrNode?.stack?.[1] as HvyPdfMakeNodeObject | undefined;
  const qrImageBounds = qrInner?.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const blob = await getHvyPdfBlob(document);

  expect(serialized).toContain('Scan code');
  expect(serialized).toContain('"svg"');
  expect(qrNode?.table).toBeUndefined();
  expect(qrNode?.stack?.[0]).toEqual(expect.objectContaining({ relativePosition: { x: 0, y: 0 } }));
  expect(qrImageBounds).toEqual(expect.objectContaining({
    relativePosition: expect.objectContaining({ y: 0 }),
    canvas: [expect.objectContaining({ type: 'rect', w: 120, h: 140, lineColor: '#f59e0b' })],
  }));
  expect(countPdfPages(await blob.arrayBuffer())).toBe(1);
});

test('PDF export strategy page margins override PHVY document page margins', () => {
  const block = createEmptyBlock('text');
  block.text = 'Page margin text.';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Page Margins',
      pdf_page: { margins: ['0.5in', '1in', '0.5in', '1in'] },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document, {
    strategy: { defaults: { pageMargins: [24, 30, 24, 30] } },
  });

  expect(expectedResult.pageMargins).toEqual([24, 30, 24, 30]);
});

test('PDF doc definition constrains grid images to their column width', () => {
  const leftImage = createEmptyBlock('image');
  leftImage.schema.imageFile = 'left.png';
  leftImage.schema.imageAlt = 'Left image';
  const rightImage = createEmptyBlock('image');
  rightImage.schema.imageFile = 'right.png';
  rightImage.schema.imageAlt = 'Right image';
  const grid = createEmptyBlock('grid');
  grid.schema.gridColumns = 2;
  grid.schema.gridItems = [
    { id: 'left-image', block: leftImage },
    { id: 'right-image', block: rightImage },
  ];
  const section = createEmptySection('');
  section.blocks = [grid];
  const document: VisualDocument = {
    meta: { title: 'PDF Grid Images' },
    extension: '.phvy',
    attachments: [
      { id: 'image:left.png', meta: { mediaType: 'image/png' }, bytes: new Uint8Array([1, 2, 3]) },
      { id: 'image:right.png', meta: { mediaType: 'image/png' }, bytes: new Uint8Array([4, 5, 6]) },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const gridNode = firstSection.stack?.[0];
  expect(typeof gridNode).not.toBe('string');
  if (typeof gridNode === 'string') return;
  const leftColumn = gridNode.columns?.[0];
  expect(typeof leftColumn).not.toBe('string');
  if (typeof leftColumn === 'string') return;
  const imageStack = leftColumn?.stack?.[0];
  expect(typeof imageStack).not.toBe('string');
  if (typeof imageStack === 'string') return;
  const imageNode = imageStack.stack?.[0] as HvyPdfMakeNodeObject | undefined;

  expect(imageNode?.fit).toEqual([246, 240]);
});

test('PDF doc definition keeps image captions with CSS-sized images', () => {
  const image = createEmptyBlock('image');
  image.schema.imageFile = 'qr-code.svg';
  image.schema.imageAlt = 'QR code';
  image.schema.caption = createDefaultTextCaption('**AI Generated** - expectations from disc golf course');
  image.schema.css = 'margin: 0.5rem auto; display: block; width: 12rem; height: auto;';
  const section = createEmptySection('');
  section.blocks = [image];
  const document: VisualDocument = {
    meta: { title: 'PDF CSS Image Size' },
    extension: '.phvy',
    attachments: [
      {
        id: 'image:qr-code.svg',
        meta: { mediaType: 'image/svg+xml' },
        bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>'),
      },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const imageStack = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const imageNode = imageStack?.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const captionNode = imageStack?.stack?.[1] as HvyPdfMakeNodeObject | undefined;

  expect(imageStack?.unbreakable).toBe(true);
  expect(imageNode?.fit).toEqual([96, 96]);
  expect(imageNode?.margin).toEqual([0, 0, 0, 3]);
  expect(captionNode).toEqual(expect.objectContaining({
    text: [
      { text: 'AI Generated', bold: true },
      ' - expectations from disc golf course',
    ],
    alignment: 'center',
    style: 'paragraph',
    fontSize: 8,
  }));
});

test('PDF doc definition applies image caption text CSS over the small caption default', () => {
  const image = createEmptyBlock('image');
  image.schema.imageFile = 'photo.png';
  image.schema.imageAlt = 'Team photo';
  image.schema.caption = createDefaultTextCaption('Team caption');
  image.schema.caption.schema.css = 'margin: 0.5rem 0; font-size: 7pt;';
  const section = createEmptySection('');
  section.blocks = [image];
  const document: VisualDocument = {
    meta: { title: 'PDF Caption Size' },
    extension: '.phvy',
    attachments: [
      { id: 'image:photo.png', meta: { mediaType: 'image/png' }, bytes: new Uint8Array([1, 2, 3]) },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const sectionNode = expectedResult.content[0] as HvyPdfMakeNodeObject;
  const imageStack = sectionNode.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const captionNode = imageStack?.stack?.[1] as HvyPdfMakeNodeObject | undefined;

  expect(captionNode).toEqual(expect.objectContaining({
    text: 'Team caption',
    alignment: 'center',
    fontSize: 7,
  }));
});

test('PDF doc definition renders image caption headings as text headings', () => {
  const image = createEmptyBlock('image');
  image.schema.imageFile = 'qr-code.svg';
  image.schema.imageAlt = 'QR code';
  image.schema.caption = createDefaultTextCaption('## Caption Heading');
  image.schema.css = 'margin: 0.5rem auto; display: block; width: 12rem; height: auto;';
  const section = createEmptySection('');
  section.blocks = [image];
  const document: VisualDocument = {
    meta: { title: 'PDF Caption Heading' },
    extension: '.phvy',
    attachments: [
      {
        id: 'image:qr-code.svg',
        meta: { mediaType: 'image/svg+xml' },
        bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>'),
      },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const imageStack = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const captionNode = imageStack?.stack?.[1] as HvyPdfMakeNodeObject | undefined;

  expect(captionNode).toEqual(expect.objectContaining({
    text: 'Caption Heading',
    style: ['sectionTitle2'],
    headlineLevel: 2,
    alignment: 'center',
  }));
});

test('PDF doc definition maps medium image preset to a moderate page size', () => {
  const image = createEmptyBlock('image');
  image.schema.imageFile = 'qr-code.svg';
  image.schema.imageAlt = 'QR code';
  image.schema.css = 'margin: 0.5rem auto; display: block; width: 30rem; height: auto;';
  const section = createEmptySection('');
  section.blocks = [image];
  const document: VisualDocument = {
    meta: { title: 'PDF Medium Image Size' },
    extension: '.phvy',
    attachments: [
      {
        id: 'image:qr-code.svg',
        meta: { mediaType: 'image/svg+xml' },
        bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>'),
      },
    ],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const imageStack = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const imageNode = imageStack?.stack?.[0] as HvyPdfMakeNodeObject | undefined;

  expect(imageNode?.fit).toEqual([240, 240]);
});

test('PDF doc definition wraps grid items by gridColumns', () => {
  const grid = createEmptyBlock('grid');
  grid.schema.gridColumns = 2;
  grid.schema.gridItems = [
    { id: 'first', block: createEmptyBlock('text') },
    { id: 'second', block: createEmptyBlock('text') },
    { id: 'third', block: createEmptyBlock('text') },
  ];
  grid.schema.gridItems[0].block.text = 'First';
  grid.schema.gridItems[1].block.text = 'Second';
  grid.schema.gridItems[2].block.text = 'Third';
  const section = createEmptySection('');
  section.blocks = [grid];
  const document: VisualDocument = {
    meta: { title: 'PDF Grid Rows' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const gridNode = firstSection.stack?.[0];
  expect(typeof gridNode).not.toBe('string');
  if (typeof gridNode === 'string') return;

  expect(gridNode.stack).toHaveLength(2);
  expect(JSON.stringify(gridNode.stack?.[0])).toContain('First');
  expect(JSON.stringify(gridNode.stack?.[0])).toContain('Second');
  expect(JSON.stringify(gridNode.stack?.[1])).toContain('Third');
});

test('PDF doc definition applies document heading font size styles', () => {
  const block = createEmptyBlock('text');
  block.text = '# Larger Heading';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: {
      title: 'PDF Heading Styles',
      heading_styles: {
        h1: {
          label: 'Heading 1',
          css: 'margin: 0; font-size: 3rem; font-weight: 700; line-height: 1.1;',
          afterContentMarginTop: '0',
        },
      },
    },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0];
  expect(typeof firstSection).not.toBe('string');
  if (typeof firstSection === 'string') return;
  const headingWrapper = firstSection.stack?.[0] as HvyPdfMakeNodeObject | undefined;
  const headingNode = headingWrapper?.stack?.[0] as HvyPdfMakeNodeObject | undefined;

  expect(headingNode).toEqual(expect.objectContaining({
    text: 'Larger Heading',
    fontSize: 36,
    bold: true,
    lineHeight: 1.1,
  }));
});

test('PDF doc definition renders H3 larger than H4 by default', () => {
  const block = createEmptyBlock('text');
  block.text = '### Third-level heading\n\n#### Fourth-level heading';
  const section = createEmptySection('');
  section.blocks = [block];
  const document: VisualDocument = {
    meta: { title: 'PDF Heading Hierarchy' },
    extension: '.phvy',
    attachments: [],
    sections: [section],
  };

  const expectedResult = buildPdfExportDocDefinition(document);
  const firstSection = expectedResult.content[0] as HvyPdfMakeNodeObject;
  const textStack = firstSection.stack?.[0] as HvyPdfMakeNodeObject;
  const h3 = textStack.stack?.[0] as HvyPdfMakeNodeObject;
  const h4 = textStack.stack?.[1] as HvyPdfMakeNodeObject;

  expect(h3.style).toContain('sectionTitle3');
  expect(h4.style).toContain('sectionTitle4');
  expect(expectedResult.styles?.sectionTitle3?.fontSize).toBe(11);
  expect(expectedResult.styles?.sectionTitle4?.fontSize).toBe(10);
});

function countPdfPages(buffer: ArrayBuffer): number {
  const text = Buffer.from(buffer).toString('latin1');
  return (text.match(/\/Type\s*\/Page\b/g) ?? []).length;
}


test('PDF strikethrough recoloring applies to text and line only when enabled', () => {
  const document: VisualDocument = {
    meta: { typography: { recolorStrikethrough: true }, theme: { colors: { '--hvy-strikethrough-color': '#d12345' } } },
    extension: '.hvy', attachments: [], sections: [],
  };
  expect(buildPdfExportDocDefinition(document).styles?.strikethrough).toEqual({ color: '#d12345', decorationColor: '#d12345' });
  expect(renderPdfInlineMarkdown('~~Fake removed text~~')).toEqual([
    { text: 'Fake removed text', decoration: 'lineThrough', style: 'strikethrough' },
  ]);
  document.meta.theme = { colors: { '--hvy-strikethrough-color': 'currentColor' } };
  expect(buildPdfExportDocDefinition(document).styles?.strikethrough).toEqual({});
  delete document.meta.theme;
  expect(buildPdfExportDocDefinition(document).styles?.strikethrough).toEqual({ color: '#b83232', decorationColor: '#b83232' });
  document.meta.typography = { recolorStrikethrough: false };
  expect(buildPdfExportDocDefinition(document).styles?.strikethrough).toEqual({});
  delete document.meta.typography;
  expect(buildPdfExportDocDefinition(document).styles?.strikethrough).toEqual({});
});
