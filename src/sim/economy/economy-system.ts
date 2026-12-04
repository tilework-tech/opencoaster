import type { System } from '../core/system';
import type { World } from '../core/world';
import {
  RATING_REFRESH_TICKS,
  TICKS_PER_FORTNIGHT,
  TICKS_PER_MONTH,
  TICKS_PER_WEEK,
  isBoundary,
} from './calendar';
import { LedgerCategory, post, rollMonth } from './ledger';
import { companyValue, weeklyInterestCents } from './finance';
import { chargeCampaignWeek } from './marketing';
import { parkValueOf, worldParkRating } from './park-rating';
import { evaluateMonthlyAward } from './awards';
import { refreshGuestGeneration } from './guest-generation';
import { STAFF_WAGE_CENTS_PER_WEEK, StaffKind } from '../staff/staff-store';

/**
 * Order at a shared boundary: weekly charges, then fortnightly upkeep, then the monthly
 * rollover (so the boundary's charges land in the month that just ended), then rating refresh
 * and award assessment from the refreshed park state.
 */
export const economySystem: System = {
  name: 'economy',
  update(world: World) {
    const t = world.tick;
    const l = world.economy;
    if (isBoundary(t, TICKS_PER_WEEK)) {
      const wages = l.inputs.wageBillPerWeek;
      let keeperWages = 0;
      if (world.scenario.zoo?.enabled) {
        for (let slot = 0; slot < world.staff.count; slot++) {
          if (world.staff.cols.kind[slot] === StaffKind.Zookeeper)
            keeperWages += STAFF_WAGE_CENTS_PER_WEEK[StaffKind.Zookeeper];
        }
      }
      if (keeperWages > 0) post(l, LedgerCategory.KeeperWages, -keeperWages);
      if (wages > keeperWages) post(l, LedgerCategory.Wages, keeperWages - wages);
      const interest = weeklyInterestCents(l);
      if (interest > 0) post(l, LedgerCategory.Interest, -interest);
      chargeCampaignWeek(l);
    }
    if (isBoundary(t, TICKS_PER_FORTNIGHT)) {
      const upkeep = l.inputs.rideUpkeepPerFortnight;
      if (upkeep > 0) post(l, LedgerCategory.RideRunning, -upkeep);
    }
    const monthBoundary = isBoundary(t, TICKS_PER_MONTH);
    if (monthBoundary) {
      rollMonth(l);
      l.inputs.drowningCasualtyPenalty = Math.floor((l.inputs.drowningCasualtyPenalty * 90) / 100);
      l.inputs.fatalRideCrashPenalty = Math.floor((l.inputs.fatalRideCrashPenalty * 90) / 100);
    }
    if (isBoundary(t, RATING_REFRESH_TICKS)) {
      const guests = world.guests.count;
      l.parkValue = parkValueOf(guests, l.inputs);
      l.parkRating = worldParkRating(world).total;
      refreshGuestGeneration(world);
    }
    if (monthBoundary) {
      l.parkHistory[l.historyHead] = {
        cash: l.cash,
        parkValue: l.parkValue,
        companyValue: companyValue(l),
        rating: l.parkRating,
        guests: world.guests.count,
      };
      evaluateMonthlyAward(world, t);
    }
  },
};
