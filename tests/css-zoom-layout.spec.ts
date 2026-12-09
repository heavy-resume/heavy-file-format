import { expect, test } from '@playwright/test';

const BODY_ZOOM = 1.2;
const ROOT_ZOOM = 1.25;
const TOTAL_ZOOM = BODY_ZOOM * ROOT_ZOOM; // 1.5

test('text toolbar aligns over active text block under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:600px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Zoom Section\n\n Sample paragraph for toolbar alignment.\n'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const block = root.querySelector<HTMLElement>('[data-action="activate-block"]')!;
    block.click();
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const shell = root.querySelector<HTMLElement>('.text-editor-shell')!;
    const toolbar = root.querySelector<HTMLElement>('.text-editor-toolbar-slot')!;
    const shellRect = shell.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    const expectedCenterX = shellRect.left + shellRect.width / 2;
    const actualCenterX = toolbarRect.left + toolbarRect.width / 2;
    const visualGap = shellRect.top - toolbarRect.bottom;

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      centerError: Math.abs(actualCenterX - expectedCenterX),
      visualGap,
      expectedGap: 8 * (bodyZoom * rootZoom),
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.centerError).toBeLessThanOrEqual(2);
  expect(Math.abs(result.visualGap - result.expectedGap)).toBeLessThanOrEqual(2);
});

test('radial component picker stays circular and submenus stay in bounds under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:420px;height:560px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Zoom Picker\n\n Sample paragraph.\n'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const trigger = root.querySelector<HTMLButtonElement>('.compact-add-component-ghost .component-picker-trigger')!;
    trigger.click();
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const popover = root.querySelector<HTMLElement>('.compact-add-component-ghost .component-picker-popover')!;
    const radialRect = popover.getBoundingClientRect();

    const imagesBtn = Array.from(popover.querySelectorAll<HTMLButtonElement>('.component-picker-row-category'))
      .find((b) => b.textContent?.includes('Images'))!;
    imagesBtn.click();
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const submenuRect = popover.getBoundingClientRect();
    const surfaceRect = popover.closest<HTMLElement>('.editor-tree')!.getBoundingClientRect();

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      radialAspectDelta: Math.abs(radialRect.width - radialRect.height),
      submenuLeft: submenuRect.left,
      submenuRight: submenuRect.right,
      surfaceLeft: surfaceRect.left,
      surfaceRight: surfaceRect.right,
      submenuOverflowsRight: submenuRect.right > surfaceRect.right + 1,
      submenuOverflowsLeft: submenuRect.left < surfaceRect.left - 1,
      horizontalScrollOverflow: popover.scrollWidth > popover.clientWidth,
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.radialAspectDelta).toBeLessThanOrEqual(2);
  expect(result.submenuOverflowsLeft).toBe(false);
  expect(result.submenuOverflowsRight).toBe(false);
  expect(result.horizontalScrollOverflow).toBe(false);
});

test('sidebar help balloon stays anchored to sidebar tab under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:500px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Sample body\n\n Sample content.\n\n<!--hvy: {"id":"sample-sidebar","location":"sidebar"}-->\n#! Sample sidebar\n\n Sample side content.'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const balloon = root.querySelector<HTMLElement>('.editor-sidebar-help-balloon')!;
    const tab = root.querySelector<HTMLElement>('.editor-sidebar-tab')!;
    const balloonRect = balloon.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      gap: balloonRect.left - tabRect.right,
      expectedGap: 10 * (bodyZoom * rootZoom),
      verticalCenterError: Math.abs(
        (balloonRect.top + balloonRect.height / 2) - (tabRect.top + tabRect.height / 2)
      ),
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(Math.abs(result.gap - result.expectedGap)).toBeLessThanOrEqual(2);
  expect(result.verticalCenterError).toBeLessThanOrEqual(2);
});

test('context menu opens at pointer location under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:600px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Context Menu Zoom\n\n Sample paragraph.\n'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const block = root.querySelector<HTMLElement>('.editor-block-passive')!;
    const blockRect = block.getBoundingClientRect();
    const clickX = Math.round(blockRect.left + 80);
    const clickY = Math.round(blockRect.top + 12);
    block.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: clickX, clientY: clickY }));
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const popover = root.querySelector<HTMLElement>('.hvy-context-popover')!;
    const popoverRect = popover.getBoundingClientRect();

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      dx: Math.abs(popoverRect.left - clickX),
      dy: Math.abs(popoverRect.top - clickY),
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.dx).toBeLessThanOrEqual(3);
  expect(result.dy).toBeLessThanOrEqual(3);
});

test('image alt text modal places and drags accurately under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:600px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Image Zoom\n\n <!--hvy:image {"id":"img-1","imageFile":"","imageAlt":"Initial"}-->\n'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    root.querySelector<HTMLElement>('[data-action="activate-block"]')!.click();
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const trigger = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Alt Text')!;
    trigger.click();
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const modal = root.querySelector<HTMLElement>('.image-alt-modal')!;
    const triggerRect = trigger.getBoundingClientRect();
    const beforeRect = modal.getBoundingClientRect();
    const rightAlignError = Math.abs(beforeRect.right - triggerRect.right);

    const dragDeltaX = -45;
    const dragDeltaY = 30;
    const startX = beforeRect.left + 20;
    const startY = beforeRect.top + 10;
    modal.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: startX, clientY: startY }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: startX + dragDeltaX, clientY: startY + dragDeltaY }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: startX + dragDeltaX, clientY: startY + dragDeltaY }));
    const afterRect = modal.getBoundingClientRect();

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      rightAlignError,
      actualMoveX: afterRect.left - beforeRect.left,
      actualMoveY: afterRect.top - beforeRect.top,
      dragDeltaX,
      dragDeltaY,
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.rightAlignError).toBeLessThanOrEqual(3);
  expect(Math.abs(result.actualMoveX - result.dragDeltaX)).toBeLessThanOrEqual(3);
  expect(Math.abs(result.actualMoveY - result.dragDeltaY)).toBeLessThanOrEqual(3);
});

test('table column resize and grabber insert menu stay accurate under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:600px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const doc = deserializeDocumentBytes(new TextEncoder().encode(
      '---\nhvy_version: 0.1\n---\n\n#! Table Zoom\n\n <!--hvy:table {"tableColumns":["Alpha","Beta"],"tableRows":[{"cells":["One","Two"]}]}-->\n'
    ), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    root.querySelector<HTMLElement>('[data-action="activate-block"]')!.click();
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    // 1. Table grabber insert popover position
    const grabber = root.querySelector<HTMLButtonElement>('[data-drag-handle="table-column"]')!;
    grabber.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const grabberRect = grabber.getBoundingClientRect();
    const grabberPopover = root.querySelector<HTMLElement>('.table-grabber-insert-menu.is-open .table-grabber-insert-popover')!;
    const popoverRect = grabberPopover.getBoundingClientRect();
    const grabberLeftError = Math.abs(popoverRect.left - grabberRect.left);
    const grabberGap = popoverRect.top - grabberRect.bottom;

    // 2. Column drag resize by +45 viewport px
    const resizeHandle = root.querySelector<HTMLElement>('.table-column-resize-handle')!;
    const header = resizeHandle.closest('th')!;
    const beforeWidth = header.getBoundingClientRect().width;
    const resizeDelta = 45;
    resizeHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 200 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 200 + resizeDelta }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 200 + resizeDelta }));
    const afterWidth = header.getBoundingClientRect().width;

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      grabberLeftError,
      grabberGap,
      expectedGap: 5 * (bodyZoom * rootZoom),
      actualWidthDelta: afterWidth - beforeWidth,
      resizeDelta,
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.grabberLeftError).toBeLessThanOrEqual(3);
  expect(Math.abs(result.grabberGap - result.expectedGap)).toBeLessThanOrEqual(3);
  expect(Math.abs(result.actualWidthDelta - result.resizeDelta)).toBeLessThanOrEqual(4);
});

test('scroll anchor restoration does not overscroll under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    const { captureElementScrollAnchor, restoreElementScrollAnchor } = await import('/src/scroll.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:400px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);
    const sections = Array.from({ length: 12 }, (_, i) => `#! Section ${i + 1}\n\n Paragraph ${i + 1} with some filler text.\n`).join('\n');
    const doc = deserializeDocumentBytes(new TextEncoder().encode(`---\nhvy_version: 0.1\n---\n\n${sections}`), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', document: doc });
    await mount.setMode('editor');

    const tree = root.querySelector<HTMLElement>('.editor-tree')!;
    tree.scrollTop = 250;
    const selector = '[data-editor-section]:nth-of-type(5)';
    const target = root.querySelector<HTMLElement>(selector)!;
    const beforeTop = target.getBoundingClientRect().top;
    const anchor = captureElementScrollAnchor(root, target, selector);
    // Simulate a layout shift above the target by changing scrollTop
    tree.scrollTop = 100;
    restoreElementScrollAnchor(root, anchor);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const afterTop = target.getBoundingClientRect().top;

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return {
      drift: Math.abs(afterTop - beforeTop),
      totalZoom: bodyZoom * rootZoom,
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.drift).toBeLessThanOrEqual(2);
  expect(result.totalZoom).toBe(TOTAL_ZOOM);
});

test('scrolling down past virtualized sections does not bounce upward under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const result = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:900px;height:520px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);

    const para = 'Long filler text to make each section tall enough to trigger virtualization. '.repeat(22);
    const sections = Array.from({ length: 16 }, (_, i) => `#! Section ${i + 1}\n\n ${para}`).join('\n\n');
    const doc = deserializeDocumentBytes(new TextEncoder().encode(`---\nhvy_version: 0.1\n---\n\n${sections}\n`), '.hvy');
    const mount = mountHvy({ root, mode: 'editor', showAdvancedEditor: true, document: doc });
    await mount.setMode('editor');
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const tree = root.querySelector<HTMLElement>('.editor-tree')!;
    let backwardJumps = 0;
    let maxScrollTop = 0;
    // Scroll down in 120px steps past the 2400px top virtualization threshold.
    for (let step = 0; step < 35; step += 1) {
      const beforeScroll = tree.scrollTop;
      tree.scrollTop = beforeScroll + 120;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const afterScroll = tree.scrollTop;
      maxScrollTop = Math.max(maxScrollTop, afterScroll);
      if (afterScroll < beforeScroll) {
        backwardJumps += 1;
      }
    }

    mount.destroy();
    root.remove();
    document.body.style.zoom = '';
    return { backwardJumps, maxScrollTop };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  expect(result.backwardJumps).toBe(0);
  expect(result.maxScrollTop).toBeGreaterThan(3600);
});

test('graph plugin hover targets the bar under the cursor under nested CSS zoom', async ({ page }) => {
  test.setTimeout(5_000);
  await page.goto('/');
  const points = await page.evaluate(async ({ bodyZoom, rootZoom }) => {
    const { mountHvy, deserializeDocumentBytes } = await import('/src/embed.ts');
    const { graphPlugin } = await import('/src/plugins/graph.ts');
    document.body.style.zoom = String(bodyZoom);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;top:0;left:0;width:620px;height:420px;zoom:${rootZoom};background:#222;z-index:99999;`;
    document.body.append(root);

    const source = [
      '---',
      'hvy_version: 0.1',
      'plugins:',
      '  - id: hvy.graph',
      '---',
      '',
      '#! Graph Zoom',
      '',
      '<!--hvy:plugin {"id":"chart-1","plugin":"hvy.graph","pluginConfig":{"type":"bar","title":"Dates"}}-->',
      'Date,Value',
      'Oct 29,40',
      'Oct 30,50',
      'Nov 1,60',
      'Dec 1,70',
      'Dec 4,80',
      '',
    ].join('\n');

    const doc = deserializeDocumentBytes(new TextEncoder().encode(source), '.hvy');
    const mount = mountHvy({ root, mode: 'viewer', document: doc, plugins: [graphPlugin] });
    await mount.setMode('viewer');
    (window as unknown as { __zoomGraphCleanup?: () => void }).__zoomGraphCleanup = () => {
      mount.destroy();
      root.remove();
      document.body.style.zoom = '';
    };

    let canvas: HTMLCanvasElement | null = null;
    for (let i = 0; i < 40; i += 1) {
      canvas = root.querySelector<HTMLCanvasElement>('.hvy-graph-frame canvas');
      if (canvas && canvas.width > 0 && canvas.getBoundingClientRect().width > 0) break;
      await new Promise<void>((r) => setTimeout(r, 25));
    }
    const { Chart } = await (await import('/src/plugins/graph.ts')).loadChartModule();
    const chart = Chart.getChart(canvas!);
    const rect = canvas!.getBoundingClientRect();
    const meta = chart!.getDatasetMeta(0);
    const barPoint = (barIndex: number, offsetFraction = 0) => {
      const bar = meta.data[barIndex] as unknown as { x: number; y: number; width: number };
      const chartX = bar.x + bar.width * offsetFraction;
      const chartY = (bar.y + chart!.chartArea.bottom) / 2;
      return {
        x: rect.left + (chartX / chart!.width) * rect.width,
        y: rect.top + (chartY / chart!.height) * rect.height,
      };
    };
    return {
      dec1: barPoint(3, 0),
      oct29Right: barPoint(0, 0.38),
    };
  }, { bodyZoom: BODY_ZOOM, rootZoom: ROOT_ZOOM });

  const readHoveredLabel = async (pt: { x: number; y: number }) => {
    await page.mouse.move(pt.x, pt.y);
    return page.evaluate(async () => {
      const { Chart } = await (await import('/src/plugins/graph.ts')).loadChartModule();
      const canvas = document.querySelector<HTMLCanvasElement>('.hvy-graph-frame canvas')!;
      const chart = Chart.getChart(canvas)!;
      const active = chart.getActiveElements();
      return active.length > 0 ? String(chart.data.labels?.[active[0].index]) : null;
    });
  };

  const dec1Hovered = await readHoveredLabel(points.dec1);
  const oct29RightEdgeHovered = await readHoveredLabel(points.oct29Right);
  await page.evaluate(() => (window as unknown as { __zoomGraphCleanup?: () => void }).__zoomGraphCleanup?.());

  expect(dec1Hovered).toBe('Dec 1');
  expect(oct29RightEdgeHovered).toBe('Oct 29');
});
