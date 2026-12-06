import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import type { Page } from './support/test';

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

/** Interactive controls on screen that are smaller than the 44px touch minimum. */
async function undersizedTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const small: string[] = [];
    for (const node of document.querySelectorAll<HTMLElement>(
      '.game-toolbar button, .ui-window button, .ui-window select, .ui-window input, .ui-window .check-row',
    )) {
      if (node.closest('.collapsed') || node.closest('[hidden]')) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const parent = node.closest('.ui-pane');
      if (parent && !parent.classList.contains('active')) continue;
      if (node instanceof HTMLInputElement && node.type === 'checkbox') continue;
      if (rect.width < 44 || rect.height < 44)
        small.push(
          `${node.tagName} ${node.getAttribute('aria-label') ?? node.textContent} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
    }
    return small;
  });
}

test('is playable on a phone: scrollable toolbar, single bottom sheet, auto-collapse, 44px targets, tap to build', async ({
  page,
}, testInfo) => {
  const screenshot = async (name: string) => {
    const path = testInfo.outputPath(`${name}.png`);
    await mkdir(dirname(path), { recursive: true });
    await testInfo.attach(name, {
      path: (await page.screenshot({ path })) && path,
      contentType: 'image/png',
    });
  };
  await page.goto('/');
  await page.getByRole('button', { name: 'New game' }).click();
  await page
    .locator('.scenario-card')
    .filter({ hasText: 'Starter Park' })
    .getByRole('button', { name: 'Start', exact: true })
    .click();
  const toolbar = page.locator('.game-toolbar');
  await expect(page.locator('[data-panel="park"]')).toBeVisible();
  await screenshot('m1-park-sheet');
  expect(await undersizedTargets(page)).toEqual([]);

  const action = async (name: string) => {
    const btn = toolbar.getByRole('button', { name, exact: true });
    await btn.scrollIntoViewIfNeeded();
    await btn.tap();
  };

  await action('Finances');
  await expect(page.locator('[data-panel="finance"]')).toBeVisible();
  await expect(page.locator('[data-panel="park"]')).toHaveCount(0);
  expect(await undersizedTargets(page)).toEqual([]);
  await page.locator('[data-panel="finance"]').getByRole('tab', { name: 'Research' }).tap();
  expect(await undersizedTargets(page)).toEqual([]);
  await screenshot('m2-finance-sheet');

  await action('Footpaths');
  await page.locator('#game').tap({ position: { x: 190, y: 200 } });
  await expect(page.locator('.tool-status')).toContainText('Laid footpath at');
  const paths = page.locator('[data-panel="paths"]');
  await expect(paths).toHaveClass(/collapsed/);
  await paths.getByRole('button', { name: 'Expand Footpaths' }).tap();
  await expect(paths).not.toHaveClass(/collapsed/);
  await paths.getByRole('button', { name: 'Collapse Footpaths' }).tap();
  await expect(paths).toHaveClass(/collapsed/);
  await paths.getByRole('button', { name: 'Close Footpaths' }).tap();
  await expect(paths).toHaveCount(0);

  await action('New ride');
  await page.getByRole('tab', { name: 'Shops & Stalls' }).tap();
  expect(await undersizedTargets(page)).toEqual([]);
  await screenshot('m3-ride-select');
  await page
    .locator('[data-panel="ride-select"] .ui-pane.active .ride-card:not([hidden])')
    .first()
    .tap();
  await expect(page.locator('[data-panel="ride-select"]')).toHaveClass(/collapsed/);
});

test('guest and footpath controls stay reachable on a phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox' }).click();

  const toolbar = page.locator('.game-toolbar');
  const tapAction = async (name: string) => {
    const btn = toolbar.getByRole('button', { name, exact: true });
    await btn.scrollIntoViewIfNeeded();
    await btn.tap();
  };
  await tapAction('Guests');
  const guests = page.locator('[data-panel="guests"]');
  const locationTab = guests.getByRole('tab', { name: 'By location' });
  await locationTab.tap();
  await expect(locationTab).toHaveAttribute('aria-selected', 'true');
  const locationFilter = guests.getByLabel('Filter guests by location');
  await expect(locationFilter).toBeVisible();
  const location = await locationFilter.locator('option').nth(1).getAttribute('value');
  expect(location).toBeTruthy();
  await locationFilter.selectOption(location!);
  await expect(guests.locator('.ui-pane.active > .ui-help')).toContainText(/^\d+ guests?$/);
  await guests.getByRole('tab', { name: 'Guests' }).tap();
  await expect(guests.locator('.guest-entry').first()).toBeVisible();
  await guests.locator('.guest-entry').first().tap();
  await expect(page.locator('[data-panel^="guest-"]')).toBeVisible();
  expect(await undersizedTargets(page)).toEqual([]);

  await tapAction('Footpaths');
  const paths = page.locator('[data-panel="paths"]');
  await expect(paths.getByRole('button', { name: 'Queue line' })).toBeVisible();
  await expect(paths.getByRole('button', { name: 'Remove footpath' })).toBeVisible();
  const queue = paths.getByRole('button', { name: 'Queue line' });
  await queue.tap();
  await expect(queue).toHaveAttribute('aria-pressed', 'true');
  const remove = paths.getByRole('button', { name: 'Remove footpath' });
  await remove.tap();
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  expect(await undersizedTargets(page)).toEqual([]);
  // Picking a footpath surface swatch auto-collapses the sheet on mobile so the park is clear.
  await paths.getByRole('button', { name: 'Tarmac' }).tap();
  await expect(paths).toHaveClass(/\bcollapsed\b/);
  await paths.getByRole('button', { name: 'Expand Footpaths' }).tap();
  await expect(paths).not.toHaveClass(/\bcollapsed\b/);
});
