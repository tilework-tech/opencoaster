import { serialize } from '../src/save/save';
import { addRideIncome, createRide, setRideOpen } from '../src/sim/rides/ride-operations';
import { RideType } from '../src/sim/rides/ride-types';
import { expect, importWorld, starterWorld, startStarterPark, toolbarAction } from './support/park';
import { test } from './support/test';

test('launches overlapping campaigns and manages sorted rides', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const world = starterWorld();
  const carousel = createRide(world, RideType.MerryGoRound, 16, 16);
  const wheel = createRide(world, RideType.FerrisWheel, 28, 28);
  const food = createRide(world, RideType.FoodStall, 36, 36);
  expect([carousel, wheel, food]).toEqual([0, 1, 2]);
  expect(setRideOpen(world, food, true)).toBe(true);
  addRideIncome(world, world.rides.idToSlot[carousel], 2_500);
  addRideIncome(world, world.rides.idToSlot[wheel], 1_000);
  await startStarterPark(page);
  await importWorld(page, serialize(world));

  await toolbarAction(page, 'Finances');
  const finance = page.getByRole('group', { name: 'Finances', exact: true });
  await finance.getByRole('tab', { name: 'Marketing' }).click();
  await finance.getByLabel('Length').selectOption('6');
  const parkAd = finance.getByRole('button', { name: /Park advertising/ });
  await expect(parkAd).toContainText('$350.00/wk');
  await parkAd.click();
  await finance.getByLabel('Length').selectOption('1');
  await finance.getByRole('button', { name: /Half-price ride voucher/ }).click();
  const active = finance.getByRole('list', { name: 'Active campaigns' });
  await expect(active.getByText(/Park advertising.*6 weeks left/)).toBeVisible();
  await expect(active.getByText(/Half-price ride voucher.*1 week left/)).toBeVisible();
  await active.scrollIntoViewIfNeeded();
  await expect(active).toBeInViewport({ ratio: 1 });
  const campaignProof = testInfo.outputPath('active-campaigns.png');
  await finance.screenshot({ path: campaignProof });
  await testInfo.attach('Active campaigns', { path: campaignProof, contentType: 'image/png' });
  await finance.getByRole('button', { name: 'Close Finances' }).click();

  await toolbarAction(page, 'Rides');
  const roster = page.getByRole('group', { name: 'Rides and attractions', exact: true });
  const rides = roster.getByRole('table', { name: 'Rides', exact: true });
  const names = rides.getByRole('rowheader');
  await expect(names).toHaveText([/Ferris Wheel/, /Merry-Go-Round/]);
  const sort = rides.getByRole('columnheader', { name: 'Name' });
  await sort.getByRole('button').click();
  await expect(sort).toHaveAttribute('aria-sort', 'descending');
  await expect(names).toHaveText([/Merry-Go-Round/, /Ferris Wheel/]);
  const profit = rides.getByRole('columnheader', { name: 'Profit' });
  await profit.getByRole('button').click();
  await expect(profit).toHaveAttribute('aria-sort', 'descending');
  await expect(names).toHaveText([/Merry-Go-Round/, /Ferris Wheel/]);
  await profit.getByRole('button').click();
  await expect(names).toHaveText([/Ferris Wheel/, /Merry-Go-Round/]);
  const camera = () =>
    page.evaluate(() => {
      const { x, y } = (window as unknown as { __camera: { x: number; y: number } }).__camera;
      return { x, y };
    });
  const previousCamera = await camera();
  await rides.getByRole('button', { name: 'Locate Ferris Wheel 2' }).click();
  await expect.poll(camera).not.toEqual(previousCamera);
  await expect(rides).toBeInViewport({ ratio: 1 });
  const rideProof = testInfo.outputPath('sorted-ride-list.png');
  await roster.screenshot({ path: rideProof });
  await testInfo.attach('Sorted ride list', { path: rideProof, contentType: 'image/png' });

  await roster.getByRole('tab', { name: 'Shops and stalls' }).click();
  const shop = roster.getByRole('row', { name: /Food Stall/ });
  await shop.getByRole('button', { name: 'Close Food Stall 3' }).click();
  await expect(shop.getByRole('cell', { name: 'Closed', exact: true })).toBeVisible();
  await shop.getByRole('button', { name: 'Open Food Stall 3' }).click();
  await expect(shop.getByRole('cell', { name: 'Open', exact: true })).toBeVisible();
});
