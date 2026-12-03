import { expect, test } from './support/test';
import { serialize } from '../src/save/save';
import { World } from '../src/sim/core/world';
import { OWNED, Surface } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { tileScreenPoint, toolbarTool } from './footpath-helpers';
import { importWorld, startStarterPark } from './support/park';

test('new attraction tabs offer W5 rides and the builder tests a shore dock without a circuit', async ({
  page,
}) => {
  const world = new World({ seed: 11, width: 48, height: 48 });
  world.map.fillFlat(3);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 5_000_000;
  for (const type of [RideType.HarborBoatHire, RideType.TerraceLift, RideType.PocketPutt])
    world.research.unlocked.add(type);
  for (let x = 25; x <= 26; x++) {
    const tile = world.map.index(x, 24);
    world.map.waterLevel[tile] = 3;
    world.map.heights[tile] = 2;
    world.map.surface[tile] = Surface.Water;
  }

  await startStarterPark(page);
  await importWorld(page, serialize(world));
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Gentle rides' }).click();
  await expect(page.getByRole('button', { name: /^Pocket Putt/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Transport rides' }).click();
  await expect(page.getByRole('button', { name: /^Terrace Lift/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Water rides' }).click();
  await page.getByRole('button', { name: /^Harbor Boat Hire/ }).click();

  const [x, y] = await tileScreenPoint(page, world, { x: 24, y: 24 });
  await page.mouse.click(x, y);
  const construction = page.locator('[data-panel="construction"]');
  await expect(construction).toBeVisible();
  await construction.getByLabel('Special elements').selectOption({ label: 'Station' });
  await page.mouse.move(x, y);
  await construction.getByRole('button', { name: 'Build piece' }).click();
  await expect(construction.locator('.coaster-info')).toContainText('Dock ready');
  await expect(construction.locator('.coaster-info')).toContainText('Track 1 pieces');
  await construction.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(construction.locator('.coaster-info')).toContainText('Excitement', {
    timeout: 40_000,
  });
});
