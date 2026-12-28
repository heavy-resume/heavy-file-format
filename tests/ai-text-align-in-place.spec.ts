import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 1100 } });

test('before, AI-view text align near a loaded image, after: the reader keeps its DOM and scroll position', async ({ page }) => {
  test.setTimeout(5000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-screens"}-->
#! Fake screens

${Array.from({ length: 12 }, (_, index) => ` <!--hvy:text {}-->
  Fake spacer ${index + 1}: ${'Lorem filler text '.repeat(8)}
`).join('\n')}
 <!--hvy:image {"imageFile":"fake-screenshot.svg"}-->

<!--hvy: {"id":"fake-notes"}-->
#! Fake notes

 <!--hvy:text {"id":"fake-tips","align":"center"}-->
  ## Fake tips
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.evaluate(async () => {
    const [{ state }, { setImageAttachment }] = await Promise.all([
      import('/src/state.ts'),
      import('/src/attachments.ts'),
    ]);
    setImageAttachment(
      state.document,
      'fake-screenshot.svg',
      'image/svg+xml',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300" viewBox="0 0 800 300"><rect width="800" height="300" fill="#3b82f6"/></svg>')
    );
  });
  await page.getByRole('button', { name: 'AI', exact: true }).click();

  const reader = page.locator('#aiReaderDocument');
  const scrollReaderToBottom = () => reader.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await scrollReaderToBottom();
  await page.locator('#aiReaderDocument').getByText('Fake tips', { exact: true }).click({ button: 'right' });
  await page.getByRole('button', { name: 'Edit component', exact: true }).click();
  await page.locator('#aiReaderDocument [data-field="block-rich"]', { hasText: 'Fake tips' }).click();
  await page.locator('#aiReaderDocument').getByRole('button', { name: 'Show all text controls' }).first().click();
  await scrollReaderToBottom();
  await expect.poll(() => page.locator('#aiReaderDocument img[data-image-filename="fake-screenshot.svg"]')
    .evaluate((image: HTMLImageElement) => image.complete && image.naturalHeight > 0)).toBe(true);
  await page.locator('#aiReaderDocument img[data-image-filename="fake-screenshot.svg"]').evaluate((image) => {
    image.dataset.expectedImageIdentity = 'loaded-before-align';
  });
  const alignLeftButton = page.locator('#aiReaderDocument [data-action="set-block-align"][data-align-value="left"]');
  await expect(alignLeftButton).toBeInViewport({ ratio: 1 });
  const before = await reader.evaluate((element) => ({ scrollTop: element.scrollTop, scrollHeight: element.scrollHeight }));

  await alignLeftButton.click();

  await expect(page.locator('#aiReaderDocument [data-field="block-rich"]', { hasText: 'Fake tips' })).toHaveCSS('text-align', 'left');
  const after = await reader.evaluate((element) => ({
    scrollTop: element.scrollTop,
    scrollHeight: element.scrollHeight,
    imageIdentity: element.querySelector<HTMLElement>('img[data-image-filename="fake-screenshot.svg"]')?.dataset.expectedImageIdentity,
    focusedText: document.activeElement?.textContent?.trim(),
  }));
  expect(after.imageIdentity).toBe('loaded-before-align');
  expect(after.focusedText).toBe('Fake tips');
  expect(after.scrollHeight).toBe(before.scrollHeight);
  expect(Math.abs(after.scrollTop - before.scrollTop)).toBeLessThanOrEqual(2);
});
