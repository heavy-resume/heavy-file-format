import { expect, test } from '@playwright/test';

test('before, full reader redraw with a loaded image scrolled past, after: the image keeps its height and the reader keeps its scroll', async ({ page }) => {
  test.setTimeout(5000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-gallery"}-->
#! Fake gallery

 <!--hvy:image {"imageFile":"fake-photo.svg"}-->

${Array.from({ length: 6 }, (_, index) => ` <!--hvy:text {}-->
  Fake spacer ${index + 1}: ${'Lorem filler text '.repeat(8)}
`).join('\n')}`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.evaluate(async () => {
    const [{ state }, { setImageAttachment }] = await Promise.all([
      import('/src/state.ts'),
      import('/src/attachments.ts'),
    ]);
    setImageAttachment(
      state.document,
      'fake-photo.svg',
      'image/svg+xml',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300" viewBox="0 0 800 300"><rect width="800" height="300" fill="#3b82f6"/></svg>')
    );
  });
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  const reader = page.locator('#readerDocument');
  await expect.poll(() => page.locator('#readerDocument img[data-image-filename="fake-photo.svg"]')
    .evaluate((image: HTMLImageElement) => image.complete && image.naturalHeight > 0)).toBe(true);
  await reader.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const before = await reader.evaluate((element) => ({
    scrollTop: element.scrollTop,
    imageHeight: element.querySelector('img[data-image-filename="fake-photo.svg"]')!.getBoundingClientRect().height,
  }));

  const afterRedrawSameTask = await page.evaluate(async () => {
    (await import('/src/state.ts')).getRefreshReaderPanels()();
    const element = document.querySelector<HTMLElement>('#readerDocument')!;
    const image = element.querySelector<HTMLImageElement>('img[data-image-filename="fake-photo.svg"]')!;
    return { scrollTop: element.scrollTop, imageHeight: image.getBoundingClientRect().height, complete: image.complete };
  });

  expect(before.imageHeight).toBeGreaterThan(100);
  expect(afterRedrawSameTask.complete).toBe(true);
  expect(afterRedrawSameTask.imageHeight).toBe(before.imageHeight);
  expect(afterRedrawSameTask.scrollTop).toBe(before.scrollTop);
});
