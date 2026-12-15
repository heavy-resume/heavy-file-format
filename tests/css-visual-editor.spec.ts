import { expect, test } from '@playwright/test';

const SAMPLE_DOC = `---
hvy_version: 0.1
---
<!--hvy: {"id":"fake-section"}-->
#! Fake Section

<!--hvy:text {"id":"fake-text"}-->
 Hello visual CSS editor
`;

test('section meta modal visual CSS editor updates spacing, colors, and border while keeping focus', async ({ page }) => {
  test.setTimeout(5_000);
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(SAMPLE_DOC);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();

  await page.locator('[data-action="focus-modal"]:visible').first().click();
  const modal = page.locator('#modalRoot .section-meta-modal');
  await expect(modal).toBeVisible();

  const trigger = modal.locator('[data-css-editor-action="toggle"]');
  const panel = modal.locator('[data-css-editor-panel="true"]');
  await expect(panel).toBeHidden();

  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  const marginTop = modal.locator('input[data-css-editor-prop="margin-top"]');
  const originalMarginTop = await marginTop.elementHandle();
  await marginTop.pressSequentially('1.25rem', { delay: 15 });
  await expect(marginTop).toBeFocused();
  expect(await originalMarginTop!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(modal.locator('#modalCssInput')).toHaveValue(/margin-top:\s*1\.25rem;/);

  await modal.locator('[data-css-editor-action="tab"][data-css-editor-category="colors"]').click();
  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="background-color"][data-css-editor-value="var(--hvy-surface-alt)"]').click();
  await expect(modal.locator('#modalCssInput')).toHaveValue(/background-color:\s*var\(--hvy-surface-alt\);/);

  await modal.locator('[data-css-editor-action="tab"][data-css-editor-category="border"]').click();
  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="border-style"][data-css-editor-value="solid"]').click();
  await expect(modal.locator('#modalCssInput')).toHaveValue(/border:\s*1px solid var\(--hvy-border\);/);

  // Editing raw CSS syncs back into the visual editor controls.
  await modal.locator('#modalCssInput').fill('padding: 0.5rem; border-radius: 12px;');
  await expect(modal.locator('input[data-css-editor-prop="border-radius"]')).toHaveValue('12px');
  await modal.locator('[data-css-editor-action="tab"][data-css-editor-category="spacing"]').click();
  await expect(modal.locator('input[data-css-editor-prop="padding-top"]')).toHaveValue('0.5rem');
});

test('component meta modal visual CSS editor updates block custom CSS while keeping focus', async ({ page }) => {
  test.setTimeout(5_000);
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(SAMPLE_DOC);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();

  await page.getByText('Hello visual CSS editor').click();
  await page.locator('[data-action="open-component-meta"]:visible').first().click();
  const modal = page.locator('#modalRoot .component-meta-modal');
  await expect(modal).toBeVisible();

  await modal.locator('[data-css-editor-action="toggle"]').click();
  await expect(modal.locator('[data-css-editor-panel="true"]')).toBeVisible();

  const paddingLeft = modal.locator('input[data-css-editor-prop="padding-left"]');
  await paddingLeft.pressSequentially('0.75rem', { delay: 15 });
  await expect(paddingLeft).toBeFocused();
  await expect(modal.locator('textarea[data-field="block-custom-css"]')).toHaveValue(/padding-left:\s*0\.75rem;/);

  await modal.locator('[data-css-editor-action="tab"][data-css-editor-category="layout"]').click();
  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="text-align"][data-css-editor-value="center"]').click();
  await expect(modal.locator('textarea[data-field="block-custom-css"]')).toHaveValue(/text-align:\s*center;/);

  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await expect(page.locator('#rawEditor')).toHaveValue(/padding-left: 0\.75rem; text-align: center;/);
});

test('visual CSS editor spacing box switches to mobile layout on narrow screens without squishing margin inputs', async ({ page }) => {
  test.setTimeout(5_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(SAMPLE_DOC);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();

  await page.locator('[data-action="focus-modal"]:visible').first().click();
  const modal = page.locator('#modalRoot .section-meta-modal');
  await expect(modal).toBeVisible();
  await modal.locator('[data-css-editor-action="toggle"]').click();
  await expect(modal.locator('[data-css-editor-panel="true"]')).toBeVisible();

  const marginLeftBox = await modal.locator('input[data-css-editor-prop="margin-left"]').boundingBox();
  const marginRightBox = await modal.locator('input[data-css-editor-prop="margin-right"]').boundingBox();
  expect(marginLeftBox?.width ?? 0).toBeGreaterThanOrEqual(60);
  expect(marginRightBox?.width ?? 0).toBeGreaterThanOrEqual(60);
});

test('expected result: grid cell meta and grid component meta visual CSS editors provide vertical alignment presets', async ({ page }) => {
  test.setTimeout(5_000);
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---
<!--hvy: {"id":"grid-align-section"}-->
#! Grid Align

 <!--hvy:grid {"id":"align-grid","gridColumns":2}-->
  <!--hvy:grid:0 {"id":"left-cell"}-->
   <!--hvy:text {"id":"left-text"}-->
    Short note
  <!--hvy:grid:1 {"id":"right-cell"}-->
   <!--hvy:text {"id":"right-text"}-->
    Taller sibling
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();

  await page.locator('.editor-block-passive', { has: page.locator('.editor-grid-passive-preview') }).click();
  const gridBlock = page.locator('.editor-block[data-active-editor-block="true"]', { has: page.locator('.grid-fields') });
  const firstCell = gridBlock.locator('.grid-field-row').first();

  await firstCell.locator('.grid-cell-meta-button').click();
  const cellMeta = firstCell.locator('.grid-cell-meta-body');
  await expect(cellMeta).toBeVisible();
  await cellMeta.locator('[data-css-editor-action="toggle"]').click();

  const cssModal = page.locator('.hvy-css-visual-modal');
  await expect(cssModal).toBeVisible();
  await expect(cssModal.locator('[data-css-editor-panel="true"]')).toBeVisible();
  const modalBox = await cssModal.boundingBox();
  expect(modalBox?.x ?? -1).toBeGreaterThanOrEqual(0);

  await cssModal.locator('[data-css-editor-action="preset"][data-css-editor-prop="align-self"][data-css-editor-value="center"]').click();
  await expect(cssModal.locator('textarea[data-field="block-grid-item-css"]')).toHaveValue(/align-self:\s*center;/);

  await cssModal.locator('[data-css-editor-modal-close="true"]').first().click();
  await expect(cssModal).toHaveCount(0);
  await expect(cellMeta.locator('textarea[data-field="block-grid-item-css"]')).toHaveValue(/align-self:\s*center;/);

  await gridBlock.locator('[data-action="open-component-meta"]').first().click();
  const modal = page.locator('#modalRoot .component-meta-modal');
  await expect(modal).toBeVisible();
  await modal.locator('[data-css-editor-action="toggle"]').click();
  await modal.locator('[data-css-editor-action="tab"][data-css-editor-category="layout"]').click();
  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="align-items"][data-css-editor-value="center"]').click();
  await expect(modal.locator('textarea[data-field="block-custom-css"]')).toHaveValue(/align-items:\s*center;/);

  const rowGapInput = modal.locator('input[data-css-editor-prop="row-gap"]');
  const colGapInput = modal.locator('input[data-css-editor-prop="column-gap"]');
  const rowGapBox = await rowGapInput.boundingBox();
  const colGapBox = await colGapInput.boundingBox();
  expect(Math.abs((rowGapBox?.y ?? 0) - (colGapBox?.y ?? 999))).toBeLessThan(4);

  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="row-gap"][data-css-editor-value="0.4rem"]').click();
  await modal.locator('[data-css-editor-action="preset"][data-css-editor-prop="column-gap"][data-css-editor-value="1.25rem"]').click();
  await expect(modal.locator('textarea[data-field="block-custom-css"]')).toHaveValue(/row-gap:\s*0\.4rem;\s*column-gap:\s*1\.25rem;/);
});

test('expected result: document meta Section Default CSS opens visual CSS editor modal and updates document meta', async ({ page }) => {
  test.setTimeout(5_000);
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  await page.getByRole('button', { name: 'Document Meta', exact: true }).click();

  const field = page.locator('.meta-panel [data-hvy-css-editor="true"]', { has: page.locator('[data-field="meta-section-default-css"]') });
  await field.locator('[data-css-editor-action="toggle"]').click();

  const cssModal = page.locator('.hvy-css-visual-modal');
  await expect(cssModal).toBeVisible();
  await cssModal.locator('[data-css-editor-action="tab"][data-css-editor-category="border"]').click();
  await cssModal.locator('[data-css-editor-action="preset"][data-css-editor-prop="border-radius"][data-css-editor-value="12px"]').click();

  await expect(cssModal.locator('textarea[data-field="meta-section-default-css"]')).toHaveValue(/border-radius:\s*12px;/);
  await cssModal.locator('[data-css-editor-modal-close="true"]').first().click();
  await expect(cssModal).toHaveCount(0);
  await expect(page.locator('textarea[data-field="meta-section-default-css"]')).toHaveValue(/border-radius:\s*12px;/);
});
