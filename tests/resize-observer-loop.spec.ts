import { expect, test } from '@playwright/test';

for (const zoomConfig of [
  { label: '100% zoom', bodyZoom: 1, rootZoom: 1 },
  { label: 'nested CSS zoom', bodyZoom: 1.2, rootZoom: 1.25 },
]) {
  test(`typing in active text block and moving section up does not trigger ResizeObserver loop (${zoomConfig.label})`, async ({ page }) => {
    test.setTimeout(5_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/');

    const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
      const windowErrors: string[] = [];
      const onError = (event: ErrorEvent) => {
        windowErrors.push(event.message || String(event.error));
      };
      window.addEventListener('error', onError);

      const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
      if (bodyZoom !== 1) document.body.style.zoom = String(bodyZoom);
      const root = document.createElement('div');
      root.style.cssText = `position:fixed;top:0;left:0;width:520px;height:520px;${rootZoom !== 1 ? `zoom:${rootZoom};` : ''}background:#222;z-index:99999;`;
      document.body.append(root);

      const sections = [
        '#! First Section\n\n ' + 'Filler paragraph line. '.repeat(25),
        '#! Second Section\n\n Second paragraph to edit and move up.',
        '#! Third Section\n\n ' + 'Below paragraph line. '.repeat(25),
      ];
      const doc = deserializeDocumentBytes(new TextEncoder().encode([
        '---',
        'hvy_version: 0.1',
        '---',
        '',
        ...sections,
        '',
      ].join('\n\n')), '.hvy');

      const mount = mountHvy({ root, mode: 'editor', showAdvancedEditor: true, document: doc });
      await mount.setMode('editor');
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      const tree = root.querySelector<HTMLElement>('.editor-tree')!;
      const secondSection = root.querySelectorAll<HTMLElement>('.editor-section-card')[1]!;
      const passiveText = secondSection.querySelector<HTMLElement>('[data-action="activate-block"]')!;
      passiveText.click();
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      // Expand the text toolbar so its width depends on --text-editor-toolbar-max-inline-size
      root.querySelector<HTMLButtonElement>('[data-text-toolbar-expand]')?.click();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));

      // Scroll so the active text block sits right at the top of the scrollport,
      // forcing toolbar placement to flip between above and below across re-renders.
      const shell = root.querySelector<HTMLElement>('.text-editor-shell')!;
      tree.scrollTop += shell.getBoundingClientRect().top - tree.getBoundingClientRect().top;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      // Type inside the active rich text editor
      const editable = root.querySelector<HTMLElement>('.editor-block[data-active-editor-block="true"] .rich-editor')!;
      editable.focus();
      editable.textContent = 'Edited second paragraph text';
      editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Edited second paragraph text' }));
      await new Promise<void>((r) => requestAnimationFrame(() => r()));

      // Click "Move section up" on the active text block's section
      const moveUpButton = root.querySelectorAll<HTMLElement>('.editor-section-card')[1]!
        .querySelector<HTMLButtonElement>('[data-action="move-section-up"]')!;
      moveUpButton.click();

      // Trigger a resize while the active text toolbar is open so --text-editor-toolbar-max-inline-size
      // shrinks toolbarSlot inside the ResizeObserver callback.
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      root.querySelector<HTMLButtonElement>('[data-text-toolbar-expand]')?.click();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      root.style.width = '220px';

      // Let several animation frames settle for ResizeObserver deliveries
      for (let i = 0; i < 6; i += 1) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }

      const sectionCount = root.querySelectorAll('.editor-section-card').length;
      const firstTitle = root.querySelector<HTMLElement>('.editor-section-card')?.textContent ?? '';
      const hasAddSection = Boolean(root.querySelector('.top-level-section-insert-button, .compact-add-section-ghost'));

      window.removeEventListener('error', onError);
      mount.destroy();
      root.remove();
      document.body.style.zoom = '';
      return { windowErrors, sectionCount, hasMovedText: firstTitle.includes('Edited second paragraph text'), hasAddSection };
    }, zoomConfig);

    expect(errors).toEqual([]);
    expect(result.windowErrors).toEqual([]);
    expect(result.sectionCount).toBe(3);
    expect(result.hasMovedText).toBe(true);
    expect(result.hasAddSection).toBe(true);
  });
}

test('toolbar resize that flips is-text-toolbar-below and splits action row does not trigger ResizeObserver loop', async ({ page }) => {
  test.setTimeout(5_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');

  const windowErrors = await page.evaluate(async () => {
    const captured: string[] = [];
    const onError = (event: ErrorEvent) => {
      captured.push(event.message || String(event.error));
    };
    window.addEventListener('error', onError);

    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;top:0;left:0;width:700px;height:360px;background:#222;z-index:99999;';
    document.body.append(root);

    const filler = Array.from({ length: 8 }, (_, i) => `#! Filler ${i + 1}\n\n Paragraph ${i + 1}.`).join('\n\n');
    const doc = deserializeDocumentBytes(new TextEncoder().encode([
      '---',
      'hvy_version: 0.1',
      '---',
      '',
      '#! First Section',
      '',
      ' Short paragraph.',
      '',
      filler,
      '',
    ].join('\n')), '.hvy');

    const mount = mountHvy({ root, mode: 'editor', showAdvancedEditor: true, document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    // Activate text block in second section so it has room above AND can scroll to the threshold.
    root.querySelectorAll<HTMLElement>('.editor-section-card')[1]!
      .querySelector<HTMLElement>('[data-action="activate-block"]')!.click();
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const tree = root.querySelector<HTMLElement>('.editor-tree')!;
    const shell = root.querySelector<HTMLElement>('.text-editor-shell')!;
    const toolbarSlot = root.querySelector<HTMLElement>('.text-editor-toolbar-slot')!;
    const toolbarHeight = toolbarSlot.getBoundingClientRect().height;
    const roomAbove = shell.getBoundingClientRect().top - tree.getBoundingClientRect().top;
    // Scroll so compact toolbar fits above by ~2px.
    tree.scrollTop += roomAbove - (toolbarHeight + 10);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const beforeBelow = shell.classList.contains('is-text-toolbar-below');
    const beforeHeight = root.querySelector<HTMLElement>('.editor-tree-body')!.getBoundingClientRect().height;

    // Grow toolbarSlot content height by 16px so ResizeObserver fires on toolbarSlot,
    // defaultToolbarTop crosses visibleTop, flipping is-text-toolbar-below and splitting
    // the action row (changing .editor-tree-body height at a shallower DOM depth).
    toolbarSlot.style.minHeight = `${Math.ceil(toolbarHeight + 16)}px`;

    for (let i = 0; i < 6; i += 1) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    const afterBelow = shell.classList.contains('is-text-toolbar-below');
    const afterSplit = Boolean(root.querySelector('.editor-block-text-done-row.is-split-around-text-toolbar'));
    const afterHeight = root.querySelector<HTMLElement>('.editor-tree-body')!.getBoundingClientRect().height;

    window.removeEventListener('error', onError);
    mount.destroy();
    root.remove();
    return { captured, beforeBelow, afterBelow, afterSplit, heightChanged: beforeHeight !== afterHeight };
  });

  expect(windowErrors.beforeBelow).toBe(false);
  expect(windowErrors.afterBelow).toBe(true);
  expect(windowErrors.afterSplit).toBe(true);
  expect(errors).toEqual([]);
  expect(windowErrors.captured).toEqual([]);
});
