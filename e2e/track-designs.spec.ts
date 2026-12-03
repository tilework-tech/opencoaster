import { expect, test } from './support/test';
import { World } from '../src/sim/core/world';
import { OWNED } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { serialize } from '../src/save/save';
import { centerCameraOn, startStarterPark, tileScreenPoint, toolbarTool } from './footpath-helpers';

test('a built-in design is placed from the Designs tab and can be saved back as a design', async ({
  page,
}) => {
  const world = new World({ seed: 5, width: 48, height: 48 });
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.research.unlocked.add(RideType.WoodenCoaster);
  world.economy.cash = 5_000_000;
  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'flat-park.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await centerCameraOn(page, world, { x: 20, y: 20 }, 1);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  // Steel designs need a ride type this park has not researched.
  await expect(page.getByRole('button', { name: /^Build Sky Sprint/ })).toBeHidden();
  const design = page.getByRole('button', { name: /^Build Garden Loop/ });
  await expect(design.locator('svg')).toBeVisible();
  for (const stat of ['Excitement', 'Intensity', 'Nausea']) {
    await expect(design.getByText(stat, { exact: true })).toBeVisible();
  }
  await expect(design).toContainText(/\d+ × \d+ tiles/);
  await expect(design).toContainText(/≈\s*\$/);
  await expect(design).toHaveAttribute('aria-pressed', 'false');
  await design.focus();
  await design.press('Enter');
  await expect(design).toHaveAttribute('aria-pressed', 'true');
  const rotate = page.getByRole('button', { name: 'Rotate design', exact: true });
  await rotate.click();
  await expect(page.locator('.tool-status')).toContainText('Garden Loop turned');
  const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
  await page.mouse.click(x, y);

  await toolbarTool(page, 'Rides');
  const row = page.locator('[data-panel="ride-list"] .list-row').filter({ hasText: 'Wooden' });
  await expect(row).toHaveCount(1);
  await row.click();
  const win = page.locator('[data-panel^="ride-"]').filter({ hasText: 'Wooden' }).last();
  await expect(win.getByText(/Testing|Open/).first()).toBeVisible();

  const download = page.waitForEvent('download');
  await win.getByRole('button', { name: 'Save design' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ocdesign$/);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(1);
});
