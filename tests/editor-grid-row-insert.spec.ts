import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
});

test('expected result: hovering grid row gutters inserts full rows above, between, and below existing rows', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"grid-row-insert-section"}-->
#! Grid row insert

 <!--hvy:grid {"id":"fake-grid","gridColumns":2}-->
  <!--hvy:grid:0 {"id":"cell-a"}-->
   <!--hvy:text {"id":"text-a"}-->
    Alpha
  <!--hvy:grid:1 {"id":"cell-b"}-->
   <!--hvy:text {"id":"text-b"}-->
    Beta
  <!--hvy:grid:2 {"id":"cell-c"}-->
   <!--hvy:text {"id":"text-c"}-->
    Gamma
  <!--hvy:grid:3 {"id":"cell-d"}-->
   <!--hvy:text {"id":"text-d"}-->
    Delta
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();

  const betweenGutter = page.locator('.editor-grid-passive-preview > .grid-row-insert-gutter[data-grid-row-insert-index="2"]');
  const betweenButton = betweenGutter.locator('.grid-row-insert-button');
  await expect(betweenButton).toHaveCSS('opacity', '0');
  await betweenGutter.hover();
  await expect(betweenButton).toHaveCSS('opacity', '1');
  await betweenButton.click();

  const afterMiddleInsert = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return grid.schema.gridItems.map((item) => ({
      kind: item.block.schema.kind,
      text: item.block.text,
      children: item.block.schema.kind === 'container' ? item.block.schema.containerBlocks.length : null,
    }));
  });
  expect(afterMiddleInsert).toEqual([
    { kind: 'text', text: 'Alpha', children: null },
    { kind: 'text', text: 'Beta', children: null },
    { kind: 'container', text: '', children: 0 },
    { kind: 'container', text: '', children: 0 },
    { kind: 'text', text: 'Gamma', children: null },
    { kind: 'text', text: 'Delta', children: null },
  ]);

  const aboveGutter = page.locator('.grid-fields > .grid-row-insert-gutter[data-grid-row-insert-index="0"]');
  await aboveGutter.hover();
  await aboveGutter.locator('.grid-row-insert-button').click();

  const afterTopInsert = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return grid.schema.gridItems.map((item) => (item.block.schema.kind === 'container' ? 'container' : item.block.text));
  });
  expect(afterTopInsert).toEqual(['container', 'container', 'Alpha', 'Beta', 'container', 'container', 'Gamma', 'Delta']);

  const belowGutter = page.locator('.grid-fields > .grid-row-insert-gutter[data-grid-row-insert-index="8"]');
  await belowGutter.hover();
  await belowGutter.locator('.grid-row-insert-button').click();

  const afterBottomInsert = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return grid.schema.gridItems.map((item) => (item.block.schema.kind === 'container' ? 'container' : item.block.text));
  });
  expect(afterBottomInsert).toEqual(['container', 'container', 'Alpha', 'Beta', 'container', 'container', 'Gamma', 'Delta', 'container', 'container']);
});

test('expected result: active grid editor inserts a 3-column row and locked grid hides row-insert gutters', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"grid-active-section"}-->
#! Grid active

 <!--hvy:grid {"id":"open-grid","gridColumns":3}-->
  <!--hvy:grid:0 {"id":"c1"}-->
   <!--hvy:text {"id":"t1"}-->
    One
  <!--hvy:grid:1 {"id":"c2"}-->
   <!--hvy:text {"id":"t2"}-->
    Two
  <!--hvy:grid:2 {"id":"c3"}-->
   <!--hvy:text {"id":"t3"}-->
    Three

 <!--hvy:grid {"id":"locked-grid","gridColumns":2,"lock":true}-->
  <!--hvy:grid:0 {"id":"l1"}-->
   <!--hvy:text {"id":"lt1"}-->
    Locked One
  <!--hvy:grid:1 {"id":"l2"}-->
   <!--hvy:text {"id":"lt2"}-->
    Locked Two
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Advanced' }).click();

  const lockedGrid = page.locator('.editor-block-passive', { hasText: 'Locked One' }).first();
  await expect(lockedGrid.locator('.grid-row-insert-gutter')).toHaveCount(0);

  const openGridPassive = page.locator('.editor-block-passive', { hasText: 'One' }).first();
  await openGridPassive.click();

  const gridFields = page.locator('.grid-fields');
  const belowGutter = gridFields.locator('> .grid-row-insert-gutter[data-grid-row-insert-index="3"]');
  await belowGutter.hover();
  await belowGutter.locator('.grid-row-insert-button').click();

  const expectedResult = await page.evaluate(async () => {
    const { state } = await import('/src/state.ts');
    const grid = state.document.sections[0]!.blocks[0]!;
    return grid.schema.gridItems.map((item) => (item.block.schema.kind === 'container' ? 'container' : item.block.text));
  });
  expect(expectedResult).toEqual(['One', 'Two', 'Three', 'container', 'container', 'container']);
});
