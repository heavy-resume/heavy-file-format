import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
});

test('expected result: new lines in an empty embedded text editor keep uniform paragraph spacing', async ({ page }) => {
  await page.goto('/examples/lightweight-viewer-text-editor.html');

  const editor = page.locator(
    '#lightweightViewerOnlyMount .hvy-editable-text-reader [data-field="hvy-plugin-text-editor"]'
  ).first();
  await expect(editor).toBeVisible();
  await editor.click();

  await page.keyboard.type('Candlewood Ridge remainder:');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Survey 1 - 50');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Survey 2 - 30');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Survey 3 - 30');

  const expectedResult = await editor.evaluate((node) => {
    const blocks = Array.from(node.children);
    const tops = blocks.map((block) => block.getBoundingClientRect().top);
    return {
      tags: blocks.map((block) => block.tagName),
      lineOffsets: tops.slice(1).map((top, index) => Number((top - tops[index]!).toFixed(2))),
    };
  });

  expect(expectedResult.tags).toEqual(['P', 'P', 'P', 'P']);
  expect(new Set(expectedResult.lineOffsets).size).toBe(1);
});

test('expected result: Done splits rich-text paragraphs and preserves configured blank-line spacing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
typography:
  paragraphSpacing: 0.6rem
---

<!--hvy: {"id":"paragraph-split"}-->
#! Paragraph split

<!--hvy:text {"id":"source-text"}-->
 First paragraph.
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'First paragraph.' }).click();

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]');
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.fill('');
  await editor.type('Thing a mjib');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Other hting');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('And another');
  await expect.poll(async () => page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    return state.document.sections[0]!.blocks.length;
  })).toBe(1);
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    return state.document.sections[0]!.blocks.map((block) => ({
      text: block.text,
      css: block.schema.css,
    }));
  });
  expect(expectedResult).toEqual([
    {
      text: 'Thing a mjib',
      css: 'margin: 0.5rem 0;',
    },
    {
      text: 'Other hting',
      css: 'margin-top: 0.7rem; margin-right: 0; margin-bottom: 0.5rem; margin-left: 0;',
    },
    {
      text: 'And another',
      css: 'margin-top: 0.7rem; margin-right: 0; margin-bottom: 0.5rem; margin-left: 0;',
    },
  ]);

  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Other hting' }).click();
  await page.locator('.editor-block[data-active-editor-block="true"]')
    .getByRole('button', { name: 'Meta' })
    .click();
  await expect(page.locator('.component-meta-modal [data-field="block-custom-css"]')).toHaveValue(
    'margin-top: 0.7rem; margin-right: 0; margin-bottom: 0.5rem; margin-left: 0;'
  );
  await page.locator('.component-meta-modal [data-modal-action="close"]').click();

  await page.getByRole('button', { name: 'Viewer' }).click();
  const renderedGaps = await page.locator('.reader-block').evaluateAll((blocks) => {
    return blocks.slice(1).map((block, index) => Number((
      block.getBoundingClientRect().top - blocks[index]!.getBoundingClientRect().bottom
    ).toFixed(1)));
  });
  expect(renderedGaps).toEqual([19.2, 19.2]);
});

test('expected result: paragraph spacing is editable as document configuration', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.getByRole('button', { name: 'Document Meta' }).click();

  const paragraphSpacing = page.getByRole('textbox', { name: 'Paragraph Spacing' });
  await expect(paragraphSpacing).toHaveValue('0.45rem');
  await paragraphSpacing.fill('0.7rem');

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    return {
      config: state.document.meta.typography,
      renderedValue: document.querySelector<HTMLElement>('.hvy-document')?.style
        .getPropertyValue('--hvy-document-paragraph-spacing'),
    };
  });
  expect(expectedResult).toEqual({
    config: { paragraphSpacing: '0.7rem' },
    renderedValue: '0.7rem',
  });
});

test('expected result: Done splits only at double newlines', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"newline-threshold"}-->
#! Newline threshold

<!--hvy:text {"id":"source-text"}-->
 Starting text
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Starting text' }).click();

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]');
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.fill('');
  await editor.type('First line');
  await editor.press('Enter');
  await editor.type('Second line');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Third line');
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    return state.document.sections[0]!.blocks.map((block) => block.text);
  });
  expect(expectedResult).toEqual(['First line\n\nSecond line', 'Third line']);
});

test('expected result: Done splits text inside a container', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"parent-section"}-->
#! Parent section

 <!--hvy:container {"id":"fake-group"}-->
  <!--hvy:text {"id":"nested-text"}-->
   Starting text
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Starting text' }).last().click();

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]').last();
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.click();
  await editor.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await editor.press('Backspace');
  await editor.type('First paragraph');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Second paragraph');
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  await expect(page.locator('.editor-block-passive', { hasText: 'First paragraph' }).last()).toBeVisible();
  await expect(page.locator('.editor-block-passive', { hasText: 'Second paragraph' }).last()).toBeVisible();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    return state.document.sections[0]!.blocks[0]!.schema.containerBlocks.map((block) => block.text);
  });
  expect(expectedResult).toEqual(['First paragraph', 'Second paragraph']);
});

test('expected result: Done splits text directly inside a grid cell without shifting other cells', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"grid-section"}-->
#! Grid section

 <!--hvy:grid {"id":"fake-grid","gridColumns":2}-->
  <!--hvy:grid:0 {"id":"left-cell"}-->
   <!--hvy:text {"id":"left-text"}-->
    Starting text
  <!--hvy:grid:1 {"id":"right-cell"}-->
   <!--hvy:text {"id":"right-text"}-->
    Right column
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Starting text' }).last().click();

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]').last();
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.click();
  await editor.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await editor.press('Backspace');
  await editor.type('First paragraph');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Second paragraph');
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  await expect(page.locator('.editor-block-passive', { hasText: 'First paragraph' }).last()).toBeVisible();
  await expect(page.locator('.editor-block-passive', { hasText: 'Second paragraph' }).last()).toBeVisible();
  await expect(page.locator('.editor-block-passive', { hasText: 'Right column' }).last()).toBeVisible();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return {
      cellCount: grid.schema.gridItems.length,
      leftCellKind: grid.schema.gridItems[0]!.block.schema.kind,
      leftCellTexts: grid.schema.gridItems[0]!.block.schema.containerBlocks?.map((block) => block.text) ?? [],
      rightCellText: grid.schema.gridItems[1]!.block.text,
    };
  });
  expect(expectedResult).toEqual({
    cellCount: 2,
    leftCellKind: 'container',
    leftCellTexts: ['First paragraph', 'Second paragraph'],
    rightCellText: 'Right column',
  });
});

test('expected result: Done splits text inside a container nested in a grid cell', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"grid-nested-section"}-->
#! Grid nested section

 <!--hvy:grid {"id":"fake-grid","gridColumns":2}-->
  <!--hvy:grid:0 {"id":"left-cell"}-->
   <!--hvy:container {"id":"left-container"}-->
    <!--hvy:text {"id":"left-text"}-->
     Starting text
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Starting text' }).last().click();

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]').last();
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.click();
  await editor.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await editor.press('Backspace');
  await editor.type('First paragraph');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Second paragraph');
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  await expect(page.locator('.editor-block-passive', { hasText: 'First paragraph' }).last()).toBeVisible();
  await expect(page.locator('.editor-block-passive', { hasText: 'Second paragraph' }).last()).toBeVisible();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return grid.schema.gridItems[0]!.block.schema.containerBlocks.map((block) => block.text);
  });
  expect(expectedResult).toEqual(['First paragraph', 'Second paragraph']);
});

test('expected result: inserting text and pressing Done preserve editor scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 560 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"long-section"}-->
#! Long section

${Array.from({ length: 24 }, (_item, index) => `<!--hvy:text {"id":"spacer-${index + 1}"}-->\n Spacer ${index + 1}`).join('\n\n')}
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();

  const editorTree = page.locator('#editorTree');
  const section = page.locator('.editor-section-card', { hasText: 'Long section' });
  const picker = section.locator('.compact-add-component-ghost .component-picker-trigger').last();
  await picker.scrollIntoViewIfNeeded();
  const beforeInsert = await editorTree.evaluate((node) => node.scrollTop);
  await picker.click();
  await section.locator('.component-picker[data-open="true"] .component-picker-row-direct[data-component="text"]').click();
  await expect.poll(() => editorTree.evaluate((node) => node.scrollTop)).toBeGreaterThanOrEqual(beforeInsert - 2);

  const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]');
  const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
  await editor.type('First paragraph');
  await editor.press('Enter');
  await editor.press('Enter');
  await editor.type('Second paragraph');
  const beforeDone = await editorTree.evaluate((node) => node.scrollTop);
  await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();

  const firstParagraph = section.locator('.editor-block-passive', { hasText: 'First paragraph' });
  await expect(firstParagraph).toBeVisible();
  await expect(section.locator('.editor-block-passive', { hasText: 'Second paragraph' })).toBeVisible();
  await expect.poll(() => editorTree.evaluate((node) => node.scrollTop)).toBeGreaterThanOrEqual(beforeDone - 2);
});

for (const content of [
  { name: 'heading', markdown: '# Fake heading\n\nBefore gap.' },
  { name: 'list', markdown: '- Fake first item\n- Fake second item\n\nBefore gap.' },
  { name: 'quote', markdown: '> Fake first paragraph.\n>\n> Fake second paragraph.\n\nBefore gap.' },
  { name: 'code', markdown: '```text\nFake first line\n\nFake second line\n```\n\nBefore gap.' },
  { name: 'checkbox controls', preserveComponent: true, markdown: '[ ] Fake choice\n\nBefore gap.' },
  { name: 'radio controls', preserveComponent: true, markdown: '( ) Fake first choice\n( ) Fake second choice\n\nBefore gap.' },
  { name: 'nested empty paragraphs', preserveComponent: true, noGap: true, markdown: '> Fake first paragraph.\n>\n> Fake second paragraph.\n\nBefore gap.' },
  { name: 'table', preserveComponent: true, markdown: '| Fake column |\n| --- |\n| Fake value |\n\nBefore gap.' },
]) {
  test(`expected result: ${content.preserveComponent ? 'Done preserves a component containing' : 'Done splits around a blank paragraph while preserving a'} ${content.name}`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Raw', exact: true }).click();
    await page.locator('#rawEditor').fill(`---\nhvy_version: 0.1\n---\n\n<!--hvy: {"id":"fake-section"}-->\n#! Fake section\n\n<!--hvy:text {"id":"fake-text"}-->\n${content.markdown.split('\n').map(line => ` ${line}`).join('\n')}\n\n After gap.\n`);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('button', { name: 'Basic', exact: true }).click();
    await page.locator('.editor-block-passive', { hasText: 'Before gap.' }).click();
    const activeBlock = page.locator('.editor-block[data-active-editor-block="true"]');
    const editor = activeBlock.locator('.rich-editor[data-field="block-rich"]');
    await editor.click();
    await editor.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents([...node.querySelectorAll('p')].find(p => p.textContent === 'Before gap.')!);
      range.collapse(false);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      (node as HTMLElement).focus();
    });
    if (!content.noGap) {
      await editor.press('Enter');
      await editor.press('Enter');
    }
    const expectedContent = await editor.evaluate(async (node, preserveComponent) => {
      const { getRichEditorSerializableHtml, turndown, normalizeMarkdownLists, normalizeEditorMarkdownWhitespace } = await import('/src/markdown.ts');
      const shell = node.cloneNode(true) as HTMLElement;
      if (!preserveComponent) shell.lastElementChild!.remove();
      return normalizeMarkdownLists(normalizeEditorMarkdownWhitespace(turndown.turndown(getRichEditorSerializableHtml(shell))));
    }, Boolean(content.preserveComponent));
    await activeBlock.getByRole('button', { name: 'Done', exact: true }).click();
    const expectedResult = await page.evaluate(async () => {
      const { state } = await import('/src/state.ts');
      return state.document.sections[0]!.blocks.map(block => block.text);
    });
    expect(expectedResult).toEqual(content.noGap
      ? [`${content.markdown}\n\nAfter gap.`]
      : content.preserveComponent ? [expectedContent] : [expectedContent, 'After gap.']);
  });
}
