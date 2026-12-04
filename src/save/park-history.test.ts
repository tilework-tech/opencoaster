import { describe, expect, it } from 'vitest';
import { TICKS_PER_MONTH } from '../sim/economy/calendar';
import { economySystem } from '../sim/economy/economy-system';
import { HISTORY_MONTHS, LedgerCategory, post } from '../sim/economy/ledger';
import { flatWorld, guestAt, layPath } from '../sim/integration/fixtures';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';
import { deserialize, serialize } from './save';

function readEconomy(world: ReturnType<typeof flatWorld>) {
  const snapshot = createSnapshot({ guests: 8, staff: 0, vehicles: 0, litter: 0 });
  writeSnapshot(world, snapshot);
  return snapshot.economy;
}

describe('monthly park history across saves', () => {
  it('retains the latest five month-end balances, valuations, ratings and guest counts', () => {
    const world = flatWorld();
    layPath(world, [[4, 5]]);
    world.economy.loan = 100_000;
    const monthlyValues = [];
    for (let month = 1; month <= HISTORY_MONTHS + 2; month++) {
      guestAt(world, 4, 5);
      post(world.economy, LedgerCategory.RideTickets, month * 100);
      world.tick = month * TICKS_PER_MONTH;
      const beforeRollover = world.rng.state.slice();
      economySystem.update(world);
      expect(world.rng.state.slice()).toEqual(beforeRollover);
      const { cash, parkValue, parkRating, loan } = world.economy;
      monthlyValues.push({
        cash,
        parkValue,
        companyValue: parkValue + cash - loan,
        rating: parkRating,
        guests: month,
      });
    }
    const restored = deserialize(serialize(world));
    expect(readEconomy(restored).pastParkMetrics).toEqual(
      monthlyValues.slice(-HISTORY_MONTHS).reverse(),
    );
    expect(
      readEconomy(restored).pastMonths.map((month) => month[LedgerCategory.RideTickets]),
    ).toEqual([700, 600, 500, 400, 300]);
  });

  it('preserves v49 revenue while leaving unrecorded park metrics missing', () => {
    const world = flatWorld();
    post(world.economy, LedgerCategory.Donations, 3456);
    world.tick = TICKS_PER_MONTH;
    economySystem.update(world);

    const restored = deserialize(withoutColumns(serialize(world), 49, allWorldViews(world), []));
    const originalMonth = readEconomy(restored);
    expect(originalMonth.pastMonths[0][LedgerCategory.Donations]).toBe(3456);
    expect(originalMonth.pastParkMetrics[0]).toBeNull();

    restored.tick += TICKS_PER_MONTH;
    economySystem.update(restored);
    const nextMonth = readEconomy(deserialize(serialize(restored)));
    expect(nextMonth.pastParkMetrics[0]?.cash).toBe(restored.economy.cash);
    expect(nextMonth.pastParkMetrics[1]).toBeNull();
    expect(nextMonth.pastMonths[1][LedgerCategory.Donations]).toBe(3456);
  });
});
