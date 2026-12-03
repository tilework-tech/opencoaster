import { expect, test } from './support/test';
import { World } from '../src/sim/core/world';
import { OWNED } from '../src/sim/map/tile-map';
import type { RideType } from '../src/sim/rides/ride-types';
import { serialize } from '../src/save/save';
import { centerCameraOn, startStarterPark, tileScreenPoint, toolbarTool } from './footpath-helpers';

const names = [
  'Copper Coil',
  'Quarry Runner',
  'Spiral Summit',
  'Saddle Sprint',
  'Skyline Flyer',
  'Timber Switchback',
  'Whirlpool Tubs',
  'Boardwalk Dipper',
  'Alpine Sled',
];

test('Sandbox offers the new coasters and the new ride tool builds an Alpine Sled station', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Roller Coasters' }).click();
  for (const name of names) {
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  }

  const world = new World({ seed: 5, width: 48, height: 48 });
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.research.unlocked.add(108 as RideType);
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
  await centerCameraOn(page, world, { x: 24, y: 24 }, 1);
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Roller Coasters' }).click();
  await page.getByRole('button', { name: /^Alpine Sled/ }).click();
  const [x, y] = await tileScreenPoint(page, world, { x: 24, y: 24 });
  await page.mouse.click(x, y);
  const construction = page.getByRole('group', { name: 'Ride construction', exact: true });
  await construction.getByLabel('Special elements').selectOption({ label: 'Station' });
  await page.mouse.move(x, y);
  await construction.getByRole('button', { name: 'Build piece' }).click();
  await expect(construction.getByText(/Track 1 pieces/)).toBeVisible();
});
