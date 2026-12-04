import { serialize } from '../src/save/save';
import { TICKS_PER_MONTH } from '../src/sim/economy/calendar';
import { economySystem } from '../src/sim/economy/economy-system';
import { LedgerCategory, post } from '../src/sim/economy/ledger';
import { GuestThought, recordThought, spawnGuest } from '../src/sim/guests/guest-store';
import { formatMoney } from '../src/ui/format';
import { expect, importWorld, starterWorld, startStarterPark, toolbarAction } from './support/park';
import { test } from './support/test';
import type { Locator, TestInfo } from './support/test';

async function capture(window: Locator, name: string, testInfo: TestInfo): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await window.screenshot({ path, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('park management charts show saved months and guest thoughts open the matching roster', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const world = starterWorld();
  world.economy.annualInterestBps = 0;
  const thoughtSets = [
    [GuestThought.SawAnimalPlay, GuestThought.RideEnjoyed, GuestThought.EnjoyedAnimals],
    [GuestThought.SawAnimalPlay, GuestThought.FrightenedByAnimal],
    [GuestThought.RideEnjoyed, GuestThought.SawAnimalPlay],
    [GuestThought.ConcernedForAnimals],
  ];
  const guestIds = thoughtSets.map((thoughts) => {
    if (!spawnGuest(world)) throw new Error('Could not spawn a guest in Starter Park');
    const slot = world.guests.count - 1;
    for (const thought of thoughts) recordThought(world, slot, thought);
    return world.guests.slotToId[slot];
  });
  for (let month = 1; month <= 5; month++) {
    post(world.economy, LedgerCategory.RideTickets, month * 7_500);
    post(world.economy, LedgerCategory.FoodDrinkSales, month * 3_500);
    post(world.economy, LedgerCategory.ShopSales, month * 1_500);
    post(world.economy, LedgerCategory.Donations, month * 2_500);
    if (month === 5) post(world.economy, LedgerCategory.RideConstruction, -100_000);
    world.tick = month * TICKS_PER_MONTH;
    economySystem.update(world);
  }
  world.tick += 1;

  await startStarterPark(page);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));
  await toolbarAction(page, 'Finances');
  const finance = page.getByRole('group', { name: 'Finances', exact: true });
  const { cash, parkValue, parkRating, loan } = world.economy;

  for (const [tab, file, values] of [
    ['Cash graph', 'cash-history', [`Cash ${formatMoney(cash)}`]],
    [
      'Park value',
      'valuation-history',
      [
        `Park value ${formatMoney(parkValue)}`,
        `Company value ${formatMoney(parkValue + cash - loan)}`,
      ],
    ],
    ['Monthly profit', 'profit-history', ['Profit -$250.00']],
    [
      'Revenue',
      'revenue-history',
      ['Ride tickets $375.00', 'Stalls $250.00', 'Zoo donations $125.00'],
    ],
  ] as const) {
    await finance.getByRole('tab', { name: tab, exact: true }).click();
    const month = finance.getByRole('tabpanel').getByLabel('July, Year 1', { exact: true });
    await month.hover();
    const tooltip = finance.getByRole('tooltip');
    await expect(tooltip).toContainText('July, Year 1');
    for (const value of values) await expect(tooltip).toContainText(value);
    await expect(finance.getByRole('tabpanel').getByRole('figure')).toBeInViewport({ ratio: 1 });
    await capture(finance, file, testInfo);
  }
  await page.mouse.move(0, 0);
  await finance.getByRole('tabpanel').getByLabel('July, Year 1', { exact: true }).focus();
  await expect(finance.getByRole('tooltip')).toContainText('July, Year 1');
  await page.keyboard.press('Escape');
  await expect(finance.getByRole('tooltip')).toBeHidden();
  await finance.getByRole('button', { name: 'Close Finances' }).click();

  await toolbarAction(page, 'Park');
  const park = page.getByRole('group', { name: 'Park', exact: true });
  for (const [tab, file, value] of [
    ['Park rating', 'rating-history', `Park rating ${parkRating}`],
    ['Guests', 'attendance-history', `Guests in park ${world.guests.count}`],
  ]) {
    await park.getByRole('tab', { name: tab, exact: true }).click();
    await park.getByRole('tabpanel').getByLabel('July, Year 1', { exact: true }).hover();
    await expect(park.getByRole('tooltip')).toContainText(value);
    await capture(park, file, testInfo);
  }
  await park.getByRole('button', { name: 'Close Park' }).click();

  await toolbarAction(page, 'Guests');
  const guests = page.getByRole('group', { name: 'Guests', exact: true });
  await guests.getByRole('tab', { name: 'Thoughts Summary' }).click();
  const summary = guests.getByRole('list', { name: 'Guest thought summary' });
  await expect(summary.getByRole('button').nth(0)).toContainText(
    /I loved watching the animals play!\s*3/,
  );
  await expect(summary.getByRole('button').nth(1)).toContainText(/Ride enjoyed\s*2/);
  await expect(
    summary.getByRole('button', { name: /The animals look well cared for/ }),
  ).toBeVisible();
  await expect(summary.getByRole('button', { name: /That animal scared me/ })).toBeVisible();
  await capture(guests, 'guest-thought-summary', testInfo);

  await summary.getByRole('button', { name: /I loved watching the animals play/ }).click();
  const roster = guests.getByRole('list', { name: 'Matching guests' });
  await expect(roster.getByRole('button')).toHaveCount(3);
  for (const guestId of guestIds.slice(0, 3))
    await expect(
      roster.getByRole('button', { name: new RegExp(`^Guest ${guestId} ·`) }),
    ).toBeVisible();
  await capture(guests, 'guest-thought-filter', testInfo);
  await guests.getByRole('button', { name: 'All thoughts' }).click();
  await expect(summary).toBeVisible();
});
