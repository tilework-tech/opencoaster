import { forceCanvas2D, startStarterPark, toolbarAction } from './support/park';
import { expect, test } from './support/test';
import type { Page } from './support/test';

test.use({ serviceWorkers: 'block' });

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function enablePerfHud(page: Page): Promise<void> {
  await toolbarAction(page, 'Game options');
  await page.getByRole('tab', { name: 'Display' }).click();
  const overlay = page.getByRole('checkbox', { name: 'Performance overlay' });
  if (!(await overlay.isChecked())) await overlay.check();
  await page.getByRole('button', { name: 'Close Options' }).click();
}

for (const renderer of ['webgl2', 'canvas2d'] as const) {
  test(`validates tactile theme-park chrome & cross-feature controls in ${renderer} (1280x800 & 960x720)`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    if (renderer === 'canvas2d') await forceCanvas2D(page);

    // 1. Title screen & Scenario Editor round-trip
    await page.goto('/');
    await expect(page.locator('.title-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Scenario Editor' }).click();
    await expect(page.locator('.iso-editor-bar')).toBeVisible();
    await page
      .getByRole('button', { name: /Exit|Back/i })
      .first()
      .click();
    await expect(page.locator('.title-panel')).toBeVisible();

    // 2. Start Starter Park and verify renderer in HUD
    await startStarterPark(page);
    await enablePerfHud(page);
    await expect(page.locator('.hud')).toContainText(
      renderer === 'webgl2' ? /WebGL2/i : /Canvas2D/i,
    );

    // 3. Verify distinct color-coded toolbar categories (Land vs Water vs Rides vs Zoo vs Park vs Cheats)
    const toolbarColors = await page.evaluate(() => {
      const actions = ['land', 'water', 'paths', 'ride-select', 'zoo', 'park', 'view', 'cheats'];
      return actions.map((a) => {
        const el = document.querySelector<HTMLElement>(`.toolbar-button[data-action="${a}"]`)!;
        return getComputedStyle(el).backgroundImage;
      });
    });
    expect(new Set(toolbarColors).size).toBeGreaterThanOrEqual(7);

    // 4. Verify semantic status bar tones (Cash positive & Rating gauge)
    await expect(page.locator('.status-cash')).toHaveAttribute('data-tone', 'positive');
    await expect(page.locator('.status-rating .gauge-row')).toBeVisible();

    // 5. Cross-feature interactions: View Options (Cut-Away + See-Through) + Creative/Cheats (8x/16x + Zero Clearance)
    await toolbarAction(page, 'View options');
    const viewWin = page.locator('[data-panel="view"]');
    await expect(viewWin).toBeVisible();
    await viewWin.getByRole('button', { name: /Cut-Away View/i }).click();
    await viewWin.getByLabel('See-Through Rides').check();
    await expect(page.locator('.view-filter-hud')).toBeVisible();
    await expect(page.locator('.toolbar-button[data-action="view"]')).toHaveAttribute(
      'data-badge-count',
      '2',
    );
    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await expect(page.locator('.view-filter-hud')).toBeHidden();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    await toolbarAction(page, 'Creative & Cheats');
    const cheatsWin = page.locator('[data-panel="cheats"]');
    await expect(cheatsWin).toBeVisible();
    await cheatsWin.getByLabel(/Zero Clearance/i).check();
    await expect(page.locator('.zero-clearance-badge')).toBeVisible();
    await page.locator('.toolbar-speed-hyper', { hasText: '8×' }).click();
    await expect(page.locator('.toolbar-speed-hyper', { hasText: '8×' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('.toolbar-speed-button', { hasText: '1×' }).click();
    await cheatsWin.getByLabel(/Zero Clearance/i).uncheck();
    await expect(page.locator('.zero-clearance-badge')).toBeHidden();
    await cheatsWin.getByRole('button', { name: 'Close Creative & Cheats' }).click();

    // 6. Scenery -> Area Blueprints + Undo/Redo shortcut toast
    await toolbarAction(page, 'Scenery');
    const sceneryWin = page.locator('[data-panel="scenery"]');
    await expect(sceneryWin).toBeVisible();
    await sceneryWin.getByRole('button', { name: 'Area Blueprints' }).click();
    const bpWin = page.locator('[data-panel="area-blueprints"]');
    await expect(bpWin).toBeVisible();
    await bpWin.getByRole('button', { name: 'Close Area Blueprints' }).click();
    await sceneryWin.getByRole('button', { name: 'Close Scenery' }).click();

    // Trigger Ctrl+Z and verify undo toast renders cleanly
    await page.keyboard.press('Control+z');
    await expect(page.locator('.undo-toast')).toBeVisible();

    // 7. Compact 960x720: 4 floating windows open simultaneously clear the two-row toolbar
    await page.setViewportSize({ width: 960, height: 720 });
    await toolbarAction(page, 'Staff');
    await toolbarAction(page, 'Rides');
    await toolbarAction(page, 'Zoo tools');
    await expect(page.locator('.ui-window')).toHaveCount(4);

    const clearance = await page.evaluate(() => {
      const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
      return {
        toolbarHeight: tb.height,
        windows: [...document.querySelectorAll<HTMLElement>('.ui-window')].map((w) => ({
          panel: w.dataset.panel,
          headerTop: w.querySelector('.ui-titlebar')!.getBoundingClientRect().top,
          toolbarBottom: tb.bottom,
        })),
      };
    });
    expect(clearance.toolbarHeight).toBeGreaterThanOrEqual(80);
    for (const w of clearance.windows) {
      expect(w.headerTop, `${w.panel} clears two-row toolbar`).toBeGreaterThanOrEqual(
        w.toolbarBottom - 1,
      );
    }

    // Drag one floating window smoothly
    const zooHeader = page.locator('[data-panel="zoo"] .ui-titlebar');
    const before = await zooHeader.boundingBox();
    expect(before).not.toBeNull();
    await page.mouse.move(before!.x + 40, before!.y + 12);
    await page.mouse.down();
    await page.mouse.move(before!.x + 120, before!.y + 60, { steps: 5 });
    await page.mouse.up();
    const after = await zooHeader.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.x - before!.x)).toBeGreaterThan(40);

    expect(errors).toEqual([]);
  });
}

test('keeps mobile 390x844 toolbar and bottom sheets compact, collapsible, and free of overflow', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = trackErrors(page);

  await startStarterPark(page);
  await toolbarAction(page, 'New ride');
  const win = page.locator('[data-panel="ride-select"]');
  await expect(win).toBeVisible();

  const layout = await page.evaluate(() => {
    const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
    const status = document.querySelector('.status-bar')!.getBoundingClientRect();
    const sheet = document.querySelector('[data-panel="ride-select"]')!.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      toolbarH: Math.round(tb.height),
      statusH: Math.round(status.height),
      sheetHeightRatio: sheet.height / window.innerHeight,
    };
  });
  expect(layout.overflow).toBe(false);
  expect(layout.toolbarH).toBeLessThanOrEqual(52);
  expect(layout.statusH).toBeLessThanOrEqual(38);
  expect(layout.sheetHeightRatio).toBeLessThanOrEqual(0.5);

  // Collapse into slim bottom pill and re-expand
  await win.locator('.ui-collapse-btn').click();
  await expect(win).toHaveClass(/collapsed/);
  const collapsedHeight = (await win.boundingBox())!.height;
  expect(collapsedHeight).toBeLessThanOrEqual(60);

  await win.locator('.ui-collapse-btn').click();
  await expect(win).not.toHaveClass(/collapsed/);
  await win.getByRole('button', { name: 'Close New attraction' }).click();
  await expect(win).toBeHidden();

  expect(errors).toEqual([]);
  await ctx.close();
});
