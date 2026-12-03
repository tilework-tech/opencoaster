import { expect, test } from './support/test';
import { World } from '../src/sim/core/world';
import { OWNED } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { serialize } from '../src/save/save';
import { centerCameraOn, tileScreenPoint, toolbarTool } from './footpath-helpers';

test('Sandbox offers W3 Batch 2 and the builder lays a cable lift', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Roller Coasters' }).click();
  for (const name of ['Horizon Giant', 'Canopy Swing', 'Axis Shift', 'Estuary Run', 'Echo Drop']) {
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  }

  const world = new World({ seed: 5, width: 48, height: 48 });
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.research.unlocked.add(RideType.HorizonGiant);
  world.economy.cash = 5_000_000;
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'flat-park.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  const site = { x: 24, y: 24 };
  await centerCameraOn(page, world, site, 1);
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Roller Coasters' }).click();
  await page.getByRole('button', { name: /^Horizon Giant/ }).click();
  const [x, y] = await tileScreenPoint(page, world, site);
  await page.mouse.click(x, y);
  const construction = page.getByRole('group', { name: 'Ride construction', exact: true });
  await construction.getByLabel('Special elements').selectOption({ label: 'Station' });
  await page.mouse.move(x, y);
  await construction.getByRole('button', { name: 'Build piece' }).click();
  await expect(construction.getByText(/Track 1 pieces/)).toBeVisible();
  await construction.getByRole('button', { name: 'Straight', exact: true }).click();
  await construction.getByRole('button', { name: 'Up', exact: true }).click();
  await construction.getByLabel('Drive').selectOption({ label: 'Cable lift' });
  await construction.getByRole('button', { name: 'Build piece' }).click();
  await expect(construction.getByText(/Track 2 pieces/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('horizon-giant-cable-lift.png') });
});
