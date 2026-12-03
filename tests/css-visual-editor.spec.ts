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
