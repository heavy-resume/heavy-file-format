import { expect, test } from '@playwright/test';

test('narrow nested component editors use stacked modal contexts with fixed actions', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"main"}-->
#! Main

 <!--hvy:grid {"id":"outer-grid","gridColumns":3,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"outer-first"}-->
   <!--hvy:grid {"id":"inner-grid","gridColumns":3,"gridStackWidth":"never"}-->
    <!--hvy:grid:0 {"id":"inner-first"}-->
     <!--hvy:text {"id":"nested-text"}-->
      Nested expected result

    <!--hvy:grid:1 {"id":"inner-second"}-->
     <!--hvy:text {}-->
      Second

    <!--hvy:grid:2 {"id":"inner-third"}-->
     <!--hvy:text {}-->
      Third

  <!--hvy:grid:1 {"id":"outer-second"}-->
   <!--hvy:text {}-->
    Outer second

  <!--hvy:grid:2 {"id":"outer-third"}-->
   <!--hvy:text {}-->
    Outer third
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.getByRole('button', { name: 'Phone 390' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Nested expected result' }).last().click();
  await page.locator('.editor-block-passive', { hasText: 'Outer second' }).last().dispatchEvent('click');

  const innerEdit = page.getByRole('button', { name: 'Edit grid' });
  await expect(innerEdit).toBeVisible();
  const preview = await innerEdit.locator('..').evaluate((gate) => {
    const content = gate.querySelector<HTMLElement>(':scope > .component-editor-inline-content');
    if (!content) return null;
    return {
      gateWidth: gate.getBoundingClientRect().width,
      gateCenterX: gate.getBoundingClientRect().left + (gate.getBoundingClientRect().width / 2),
      gateCenterY: gate.getBoundingClientRect().top + (gate.getBoundingClientRect().height / 2),
      contentWidth: content.getBoundingClientRect().width,
      contentCenterX: content.getBoundingClientRect().left + (content.getBoundingClientRect().width / 2),
      contentCenterY: content.getBoundingClientRect().top + (content.getBoundingClientRect().height / 2),
      contentDisplay: getComputedStyle(content).display,
      inert: content.hasAttribute('inert'),
      ariaHidden: content.getAttribute('aria-hidden'),
    };
  });
  expect(preview).not.toBeNull();
  expect(preview!.gateWidth).toBeLessThan(300);
  expect(preview!.contentWidth).toBeGreaterThanOrEqual(299);
  expect(Math.abs(preview!.contentCenterX - preview!.gateCenterX)).toBeLessThan(1);
  expect(Math.abs(preview!.contentCenterY - preview!.gateCenterY)).toBeLessThan(1);
  expect(preview!.contentDisplay).toBe('block');
  expect(preview!.inert).toBe(true);
  expect(preview!.ariaHidden).toBe('true');
  await innerEdit.click();

  const modal = page.getByRole('dialog', { name: 'Edit grid' });
  await expect(modal).toBeVisible();
  await expect(modal.locator('.component-editor-modal-actions').getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(modal.locator('.component-editor-modal-actions').getByRole('button', { name: 'Done' })).toBeVisible();
  await expect(modal.getByText('Grid Columns', { exact: true })).toBeVisible();
  await expect(modal.getByRole('spinbutton', { name: 'Grid Columns' })).toBeVisible();
  await expect(modal.locator('.grid-item-component-label')).toHaveCount(0);

  await page.evaluate(async () => {
    const { getRenderApp } = await import('/src/state.ts');
    getRenderApp()();
  });
  await expect(page.getByRole('dialog', { name: 'Edit grid' })).toBeVisible();

  const nestedEdit = page.getByRole('dialog', { name: 'Edit grid' }).getByRole('button', { name: 'Edit text' });
  await expect(nestedEdit).toBeVisible();
  await nestedEdit.click();

  await expect(page.getByRole('dialog', { name: 'Edit text' })).toBeVisible();
  const contexts = page.locator('.component-editor-modal-context-item');
  await expect(contexts).toHaveCount(1);
  await expect(contexts.nth(0)).toHaveText(/grid/);
  await contexts.nth(0).click();
  await expect(page.getByRole('dialog', { name: 'Edit grid' })).toBeVisible();
  await page.locator('.component-editor-modal-actions').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.component-editor-modal-root')).toHaveCount(0);
  const reopenedGrid = page.getByRole('button', { name: 'Edit grid' });
  await expect(reopenedGrid).toBeVisible();
  await expect(reopenedGrid.locator('xpath=ancestor::*[@data-active-editor-block="true"][1]')).toHaveCount(1);
});

test('short component editor modals fit their content in the phone preview', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-main"}-->
#! Fake Main

 <!--hvy:grid {"id":"fake-grid","gridColumns":3,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"fake-first"}-->
   <!--hvy:text {"id":"fake-short-text"}-->
    Short expected result

  <!--hvy:grid:1 {"id":"fake-second"}-->
   <!--hvy:text {}-->
    Second

  <!--hvy:grid:2 {"id":"fake-third"}-->
   <!--hvy:text {}-->
    Third
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.getByRole('button', { name: 'Phone 390' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Short expected result' }).last().click();
  await page.getByRole('button', { name: 'Edit text', exact: true }).click();

  const modal = page.getByRole('dialog', { name: 'Edit text' });
  const expectedResult = await modal.locator('.component-editor-modal-body').evaluate((body) => {
    const style = getComputedStyle(body);
    return {
      unusedHeight: body.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
        - body.querySelector('.component-editor-modal-layer')!.getBoundingClientRect().height,
      scrollable: body.scrollHeight > body.clientHeight,
    };
  });
  expect(Math.abs(expectedResult.unusedHeight)).toBeLessThanOrEqual(1);
  expect(expectedResult.scrollable).toBe(false);
  await expect(modal.locator('.component-editor-modal-actions').getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(modal.locator('.component-editor-modal-actions').getByRole('button', { name: 'Done' })).toBeVisible();
});

test('component editor modal body scrolls while Cancel and Done remain outside it', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"main"}-->
#! Main

 <!--hvy:grid {"id":"long-grid","gridColumns":2,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"long-cell"}-->
   <!--hvy:text {"id":"long-text"}-->
${Array.from({ length: 80 }, (_, index) => `    Expected result line ${index + 1}`).join('\n\n')}

  <!--hvy:grid:1 {"id":"short-cell"}-->
   <!--hvy:text {}-->
    Short
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.getByRole('button', { name: 'Phone 390' }).click();
  await page.locator('.reader-grid-cell > .editor-block-passive', { hasText: 'Expected result line 1' }).last().click();
  await page.getByRole('button', { name: 'Edit text' }).click();

  const modal = page.getByRole('dialog', { name: 'Edit text' });
  const result = await modal.evaluate((panel) => {
    const body = panel.querySelector<HTMLElement>('.component-editor-modal-body');
    const actions = panel.querySelector<HTMLElement>('.component-editor-modal-actions');
    if (!body || !actions) return null;
    body.scrollTop = body.scrollHeight;
    return {
      bodyScrollable: body.scrollHeight > body.clientHeight,
      bodyScrollTop: body.scrollTop,
      actionsVisible: actions.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom,
      actionsInsideBody: body.contains(actions),
    };
  });
  expect(result).toEqual({
    bodyScrollable: true,
    bodyScrollTop: expect.any(Number),
    actionsVisible: true,
    actionsInsideBody: false,
  });
  expect(result!.bodyScrollTop).toBeGreaterThan(0);
  const editorTree = page.locator('#editorTree');
  await editorTree.evaluate((element) => {
    element.scrollTop = Math.min(element.scrollHeight - element.clientHeight, element.scrollTop + 120);
  });
  const scrollTopBeforeCancel = await editorTree.evaluate((element) => element.scrollTop);
  await modal.locator('.component-editor-modal-actions').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.component-editor-modal-root')).toHaveCount(0);
  const reopenedText = page.getByRole('button', { name: 'Edit text' });
  await expect(reopenedText).toBeVisible();
  await expect(reopenedText.locator('xpath=ancestor::*[@data-active-editor-block="true"][1]')).toHaveCount(1);
  await expect.poll(async () => Math.abs(
    await editorTree.evaluate((element) => element.scrollTop) - scrollTopBeforeCancel
  )).toBeLessThanOrEqual(2);
});

test('narrow component editors open from a three-column template grid', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
component_defs:
  - name: Fake Three Column
    baseType: grid
    template:
      id: fake-three-column
      schema:
        component: grid
        gridColumns: 3
        gridStackWidth: never
        gridItems:
          - id: first
            block:
              id: first-text
              text: First
              schema:
                component: text
          - id: second
            block:
              id: action-marker
              schema:
                component: location-marker
                locationMarkerName: actions
          - id: third
            block:
              id: third-text
              text: Third
              schema:
                component: text
---

<!--hvy: {"id":"summary"}-->
#! Summary
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  await page.getByRole('button', { name: 'Document Meta', exact: true }).click();
  await page.locator('.component-def', { hasText: 'Fake Three Column' }).getByRole('button', { name: 'Edit Template' }).click();

  const builder = page.locator('.reusable-definition-modal');
  await builder.locator('.editor-block-passive[data-block-id="first-text"]').click();
  await builder.getByRole('button', { name: 'Edit text' }).click();
  const textEditor = page.getByRole('dialog', { name: 'Edit text' });
  await expect(textEditor).toBeVisible();
  const textEditorLayout = await textEditor.evaluate((panel) => {
    const toolbar = panel.querySelector<HTMLElement>('.rich-toolbar');
    const editable = panel.querySelector<HTMLElement>('[contenteditable="true"]');
    const builderPanel = document.querySelector<HTMLElement>('.reusable-definition-modal');
    if (!toolbar || !editable || !builderPanel) return null;
    return {
      toolbarBottom: toolbar.getBoundingClientRect().bottom,
      editableTop: editable.getBoundingClientRect().top,
      modalFontFamily: getComputedStyle(panel).fontFamily,
      builderFontFamily: getComputedStyle(builderPanel).fontFamily,
    };
  });
  expect(textEditorLayout).not.toBeNull();
  expect(textEditorLayout!.toolbarBottom).toBeLessThanOrEqual(textEditorLayout!.editableTop);
  expect(textEditorLayout!.modalFontFamily).toBe(textEditorLayout!.builderFontFamily);
  await textEditor.getByRole('button', { name: 'Close' }).click();
  await expect(builder).toBeVisible();

  await builder.locator('.editor-block-passive[data-block-id="action-marker"]').click();
  await builder.getByRole('button', { name: 'Edit location-marker' }).click();
  const markerEditor = page.getByRole('dialog', { name: 'Edit location-marker' });
  await expect(markerEditor).toBeVisible();
  await expect(markerEditor.getByRole('textbox', { name: 'Marker name' })).toBeVisible();
  await markerEditor.locator('[data-field="block-location-marker-name"]').fill('primary-actions');
  await markerEditor.getByRole('button', { name: 'Close' }).click();
  await expect(builder.locator('[data-field="block-location-marker-name"]')).toHaveValue('primary-actions');
});

test('narrow component editors stay inline when the modal would not give them more room', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"main"}-->
#! Main

 <!--hvy:grid {"id":"stacked-grid","gridColumns":2}-->
  <!--hvy:grid:0 {"id":"stacked-first"}-->
   <!--hvy:container {"id":"outer-container"}-->
    <!--hvy:container {"id":"inner-container"}-->
     <!--hvy:text {"id":"deep-text"}-->
      Deep expected result

  <!--hvy:grid:1 {"id":"stacked-second"}-->
   <!--hvy:text {}-->
    Second
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.getByRole('button', { name: 'Phone 390' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Deep expected result' }).last().click();
  const deepTextGate = await page.locator('[data-hvy-component-editor-gate="true"][data-component-label="text"]', { hasText: 'Deep expected result' }).last().evaluate((gate) => ({
    width: gate.getBoundingClientRect().width,
    tooNarrow: gate.classList.contains('is-component-editor-too-narrow'),
  }));
  expect(deepTextGate.width).toBeLessThan(300);
  expect(deepTextGate.tooNarrow).toBe(false);
  await expect(page.locator('.component-editor-compact-button:visible')).toHaveCount(0);
  await expect(page.locator('.component-editor-modal-probe')).toHaveCount(0);
});

test('xref card editors stay inline in a column the shared minimum would have gated', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
component_defs:
  - name: fake-skill-xref-card
    baseType: xref-card
---

<!--hvy: {"id":"fake-main"}-->
#! Fake Main

 <!--hvy:text {"id":"fake-target-topic"}-->
  ### Fake Target Topic

 <!--hvy:grid {"id":"fake-grid","gridColumns":3,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"fake-first"}-->
   <!--hvy:fake-skill-xref-card {"id":"fake-xref","xrefTitle":"Fake Target","xrefTarget":"fake-target-topic"}-->

  <!--hvy:grid:1 {"id":"fake-second"}-->
   <!--hvy:text {}-->
    Second

  <!--hvy:grid:2 {"id":"fake-third"}-->
   <!--hvy:text {}-->
    Third
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.locator('.editor-block-passive', { hasText: 'Fake Target' }).last().click();

  const expectedResult = await page.locator('[data-hvy-component-editor-gate="true"][data-component-label="fake-skill-xref-card"]').last().evaluate((gate) => ({
    width: gate.getBoundingClientRect().width,
    declaredMinimum: gate.style.getPropertyValue('--hvy-component-editor-minimum-width'),
    tooNarrow: gate.classList.contains('is-component-editor-too-narrow'),
  }));
  expect(expectedResult.width).toBeLessThan(300);
  expect(expectedResult.declaredMinimum).toBe('180px');
  expect(expectedResult.tooNarrow).toBe(false);
  await expect(page.locator('.component-editor-compact-button:visible')).toHaveCount(0);
  await expect(page.locator('[data-field="block-xref-target"]')).toBeVisible();
});

test('expected result: clicking Done on a text component inside the component editor modal commits and closes that text editor', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"modal-inner-done"}-->
#! Modal inner done

 <!--hvy:grid {"id":"outer-grid","gridColumns":3,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"outer-first"}-->
   <!--hvy:grid {"id":"inner-grid","gridColumns":2,"gridStackWidth":"never"}-->
    <!--hvy:grid:0 {"id":"inner-first"}-->
     <!--hvy:text {"id":"cell-text"}-->
      Initial text
    <!--hvy:grid:1 {"id":"inner-second"}-->
     <!--hvy:text {}-->
      Sibling
  <!--hvy:grid:1 {"id":"outer-second"}-->
   <!--hvy:text {}-->
    Outer second
  <!--hvy:grid:2 {"id":"outer-third"}-->
   <!--hvy:text {}-->
    Outer third
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.getByRole('button', { name: 'Phone 390' }).click();
  await page.locator('.editor-block-passive', { hasText: 'Initial text' }).last().click();
  await page.locator('.editor-block-passive', { hasText: 'Outer second' }).last().dispatchEvent('click');

  await page.getByRole('button', { name: 'Edit grid' }).click();
  const modal = page.getByRole('dialog', { name: 'Edit grid' });
  await expect(modal).toBeVisible();

  const innerTextBlock = modal.locator('.editor-block[data-active-editor-block="true"]');
  await expect(innerTextBlock).toBeVisible();
  const innerDoneButton = innerTextBlock.locator('.editor-block-done-button');
  await expect(innerDoneButton).toBeVisible();

  await innerDoneButton.click();

  await expect(modal).toBeVisible();
  await expect(modal.locator('.editor-block[data-active-editor-block="true"]')).toHaveCount(0);
  await expect(modal.locator('.editor-block-passive', { hasText: 'Initial text' })).toBeVisible();
});

test('expected result: editing a grid image in the pop-out modal keeps it hydrated and applies fit-width, fit-height, and alignment', async ({ page }) => {
  test.setTimeout(5_000);
  page.setDefaultTimeout(1_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"fake-image-grid-section"}-->
#! Fake Image Grid

 <!--hvy:grid {"id":"fake-image-grid","gridColumns":3,"gridStackWidth":"never"}-->
  <!--hvy:grid:0 {"id":"fake-image-cell"}-->
   <!--hvy:image {"id":"fake-grid-image","imageFile":"fake-stamp.svg","imageAlt":"Fake stamp"}-->

  <!--hvy:grid:1 {"id":"fake-second-cell"}-->
   <!--hvy:text {}-->
    Second

  <!--hvy:grid:2 {"id":"fake-third-cell"}-->
   <!--hvy:text {}-->
    Third
`);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Basic', exact: true }).click();
  await page.evaluate(async () => {
    const [{ state, getRefreshEditorSection }, { setImageAttachment }] = await Promise.all([
      import('/src/state.ts'),
      import('/src/attachments.ts'),
    ]);
    setImageAttachment(
      state.document,
      'fake-stamp.svg',
      'image/svg+xml',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><rect width="120" height="80" fill="#10b981"/></svg>')
    );
    const section = state.document.sections[0];
    if (!section) throw new Error('Expected test section.');
    getRefreshEditorSection()(section.key);
  });

  await page.locator('.editor-block-passive', { has: page.locator('img[alt="Fake stamp"]') }).last().click();
  await page.getByRole('button', { name: 'Edit image' }).click();
  const modal = page.getByRole('dialog', { name: 'Edit image' });
  await expect(modal).toBeVisible();

  await modal.getByRole('button', { name: 'Fit Width', exact: true }).click();
  const fitWidth = await modal.evaluate((panel) => {
    const frame = panel.querySelector<HTMLElement>('.image-preview-frame');
    const img = panel.querySelector<HTMLImageElement>('.image-block-img');
    if (!frame || !img) return null;
    return {
      frameWidth: frame.getBoundingClientRect().width,
      imgWidth: img.getBoundingClientRect().width,
      naturalWidth: img.naturalWidth,
      hasSrc: Boolean(img.getAttribute('src')),
    };
  });
  expect(fitWidth).not.toBeNull();
  expect(fitWidth!.hasSrc).toBe(true);
  expect(fitWidth!.naturalWidth).toBe(120);
  expect(fitWidth!.imgWidth).toBeGreaterThan(fitWidth!.frameWidth - 24);

  await modal.getByRole('button', { name: 'Fit Height', exact: true }).click();
  const fitHeight = await modal.evaluate((panel) => {
    const frame = panel.querySelector<HTMLElement>('.image-preview-frame');
    const img = panel.querySelector<HTMLImageElement>('.image-block-img');
    if (!frame || !img) return null;
    const frameRect = frame.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    return {
      frameHeight: frameRect.height,
      imgWidth: imgRect.width,
      imgHeight: imgRect.height,
      naturalWidth: img.naturalWidth,
    };
  });
  expect(fitHeight).not.toBeNull();
  expect(fitHeight!.naturalWidth).toBe(120);
  expect(fitHeight!.imgHeight).toBeGreaterThan(200);
  expect(fitHeight!.imgHeight).toBeLessThanOrEqual(fitHeight!.frameHeight);
  expect(Math.abs((fitHeight!.imgWidth / fitHeight!.imgHeight) - 1.5)).toBeLessThan(0.05);

  await modal.getByRole('button', { name: 'Left', exact: true }).click();
  const leftX = await modal.locator('.image-block-img').evaluate((img) => img.getBoundingClientRect().left);
  await modal.getByRole('button', { name: 'Right', exact: true }).click();
  const rightX = await modal.locator('.image-block-img').evaluate((img) => img.getBoundingClientRect().left);
  expect(rightX).toBeGreaterThan(leftX + 100);

  // Full section refresh while modal is open must still re-hydrate the lazy image after re-portaling.
  await page.evaluate(async () => {
    const { state, getRefreshEditorSection } = await import('/src/state.ts');
    getRefreshEditorSection()(state.document.sections[0]!.key);
  });
  await expect.poll(
    () => modal.locator('.image-block-img').evaluate((img: HTMLImageElement) => img.naturalWidth),
    { timeout: 1_000 }
  ).toBe(120);
});
