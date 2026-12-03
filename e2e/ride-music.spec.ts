import { writeFile } from 'node:fs/promises';
import { expect, test } from './support/test';
import { serialize } from '../src/save/save';
import { createRide } from '../src/sim/rides/ride-operations';
import { RideType } from '../src/sim/rides/ride-types';
import { createStarterWorld, startStarterPark } from './footpath-helpers';

test('the ride window Mechanics tab keeps the chosen ride music', async ({ page }, testInfo) => {
  const world = createStarterWorld();
  expect(createRide(world, RideType.MerryGoRound, 23, 43)).toBeGreaterThanOrEqual(0);
  const savePath = testInfo.outputPath('ride-music.park');
  await writeFile(savePath, serialize(world));

  await startStarterPark(page);
  await page
    .locator('.game-toolbar')
    .getByRole('button', { name: 'Save / Load', exact: true })
    .click();
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles(savePath);
  await expect(page.locator('.hud')).toContainText('tick');

  await page.locator('.game-toolbar').getByRole('button', { name: 'Rides', exact: true }).click();
  await page
    .locator('[data-panel="ride-list"] .list-row')
    .filter({ hasText: 'Merry-Go-Round' })
    .click();

  const win = page.locator('[data-panel="ride-0"]');
  await win.getByRole('tab', { name: 'Mechanics', exact: true }).click();

  const music = win.getByLabel('Ride music');
  await expect(music).toHaveValue('0');
  await music.selectOption({ label: 'Lantern Garden' });
  await expect(music).toHaveValue('8');
  // Past the window in which the chosen value is held on screen, the simulation's value shows.
  await page.waitForTimeout(2_500);
  await expect(music).toHaveValue('8');
  await music.selectOption({ label: 'Automatic' });
  await page.waitForTimeout(2_500);
  await expect(music).toHaveValue('0');
});
