import type { World } from './world';
import { FeedbackDomain, reportFeedback } from './feedback';
import { SCENERY_CATALOG } from '../map/scenery';
import { WORLD_THEMES } from '../map/scenery/themes/world';
import { sceneryThemeResearchId } from '../research/scenery-research';
import { barrierResearchId, habitatResearchId, speciesResearchId } from '../research/zoo-research';
import { RIDE_CATALOG } from '../rides/ride-types';
import { renewRideSlot, repairRideSlot } from '../rides/ride-maintenance';
import { RidePhase, RideState } from '../rides/ride-store';
import { baseTemperatureForMonth, WeatherKind, weatherTemperatureDelta } from '../weather/weather';
import { MONTHS_PER_YEAR, TICKS_PER_MONTH } from '../economy/calendar';
import { BARRIER_CATALOG } from '../zoo/barriers';
import { SPECIES_CATALOG } from '../zoo/species';

/** Creative / Cheats time-of-day freeze mode. */
export const enum TimeOfDayFreeze {
  None = 0,
  Day = 1,
  GoldenHour = 2,
  Night = 3,
}

/** Optional frozen lighting hour (0..24) for `atmosphereAt`, or `undefined` when auto-cycling. */
export function frozenHourForMode(mode: TimeOfDayFreeze): number | undefined {
  switch (mode) {
    case TimeOfDayFreeze.Day:
      return 12;
    case TimeOfDayFreeze.GoldenHour:
      return 18.25;
    case TimeOfDayFreeze.Night:
      return 23;
    default:
      return undefined;
  }
}

export interface CheatState {
  zeroClearance: boolean;
  noMoney: boolean;
  freezeWeather: boolean;
  timeOfDayFreeze: TimeOfDayFreeze;
}

export interface SavedCheats {
  zeroClearance?: boolean;
  noMoney?: boolean;
  freezeWeather?: boolean;
  timeOfDayFreeze?: number;
}

export function createCheats(): CheatState {
  return {
    zeroClearance: false,
    noMoney: false,
    freezeWeather: false,
    timeOfDayFreeze: TimeOfDayFreeze.None,
  };
}

export function hasActiveCheats(cheats: CheatState): boolean {
  return (
    cheats.zeroClearance ||
    cheats.noMoney ||
    cheats.freezeWeather ||
    cheats.timeOfDayFreeze !== TimeOfDayFreeze.None
  );
}

export function saveCheats(cheats: CheatState): SavedCheats | undefined {
  if (!hasActiveCheats(cheats)) return undefined;
  return {
    ...(cheats.zeroClearance ? { zeroClearance: true } : {}),
    ...(cheats.noMoney ? { noMoney: true } : {}),
    ...(cheats.freezeWeather ? { freezeWeather: true } : {}),
    ...(cheats.timeOfDayFreeze !== TimeOfDayFreeze.None
      ? { timeOfDayFreeze: cheats.timeOfDayFreeze }
      : {}),
  };
}

export function restoreCheats(target: CheatState, saved?: SavedCheats): void {
  target.zeroClearance = saved?.zeroClearance === true;
  target.noMoney = saved?.noMoney === true;
  target.freezeWeather = saved?.freezeWeather === true;
  const mode = saved?.timeOfDayFreeze;
  target.timeOfDayFreeze =
    mode === TimeOfDayFreeze.Day ||
    mode === TimeOfDayFreeze.GoldenHour ||
    mode === TimeOfDayFreeze.Night
      ? mode
      : TimeOfDayFreeze.None;
}

/** True when construction and purchases cost $0 (Scenario Editor or Creative No Money toggle). */
export function isFreeMoneyMode(world: World): boolean {
  return world.editorMode || world.cheats.noMoney;
}

export type CheatAction =
  | { type: 'addCash'; cents: number }
  | { type: 'setCash'; cents: number }
  | { type: 'clearLoan' }
  | { type: 'setNoMoney'; enabled: boolean }
  | { type: 'unlockAll' }
  | { type: 'setZeroClearance'; enabled: boolean }
  | { type: 'fixAllRides' }
  | { type: 'renewAllRides' }
  | { type: 'clearAllLitter' }
  | { type: 'happyGuests' }
  | { type: 'fullEnergyGuests' }
  | { type: 'giveGuestsCash'; cents: number }
  | { type: 'setWeather'; kind: WeatherKind }
  | { type: 'setFreezeWeather'; enabled: boolean }
  | { type: 'setTimeOfDayFreeze'; mode: TimeOfDayFreeze };

const MAX_CHEAT_CASH_CENTS = 1_000_000_000; // $10,000,000
const MIN_CHEAT_CASH_CENTS = 0;

function clampCash(cents: number): number {
  return Math.max(MIN_CHEAT_CASH_CENTS, Math.min(MAX_CHEAT_CASH_CENTS, Math.trunc(cents)));
}

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function applyCheatCommand(world: World, action: CheatAction): void {
  switch (action.type) {
    case 'addCash': {
      if (!Number.isFinite(action.cents) || action.cents <= 0) return;
      const delta = Math.min(MAX_CHEAT_CASH_CENTS, Math.trunc(action.cents));
      world.economy.cash = Math.min(MAX_CHEAT_CASH_CENTS, world.economy.cash + delta);
      reportFeedback(world.feedback, FeedbackDomain.Cheat, 0, -1, `Added ${formatDollars(delta)}.`);
      break;
    }
    case 'setCash': {
      if (!Number.isFinite(action.cents)) return;
      const next = clampCash(action.cents);
      world.economy.cash = next;
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        -1,
        `Park cash set to ${formatDollars(next)}.`,
      );
      break;
    }
    case 'clearLoan': {
      world.economy.loan = 0;
      reportFeedback(world.feedback, FeedbackDomain.Cheat, 0, -1, 'Park loan cleared.');
      break;
    }
    case 'setNoMoney': {
      world.cheats.noMoney = Boolean(action.enabled);
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        -1,
        world.cheats.noMoney ? 'No Money mode enabled (free building).' : 'No Money mode disabled.',
      );
      break;
    }
    case 'unlockAll': {
      const unlocked = world.research.unlocked;
      for (const def of Object.values(RIDE_CATALOG)) unlocked.add(def.id);
      for (const theme of WORLD_THEMES) unlocked.add(sceneryThemeResearchId(theme));
      for (const species of SPECIES_CATALOG) unlocked.add(speciesResearchId(species.id));
      for (const barrier of BARRIER_CATALOG) unlocked.add(barrierResearchId(barrier.id));
      for (const item of SCENERY_CATALOG) {
        if (item.habitat) unlocked.add(habitatResearchId(item.id));
      }
      for (const inv of world.research.inventions) unlocked.add(inv.itemId);
      world.research.currentIndex = -1;
      world.research.progress = 0;
      if (world.scenario.restrictions.forbiddenRideTypeIds) {
        delete world.scenario.restrictions.forbiddenRideTypeIds;
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        -1,
        'Unlocked all rides, scenery themes, and zoo species.',
      );
      break;
    }
    case 'setZeroClearance': {
      world.cheats.zeroClearance = Boolean(action.enabled);
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        -1,
        world.cheats.zeroClearance
          ? 'Zero Clearance ON — placement collisions disabled.'
          : 'Zero Clearance OFF — normal clearance checks resumed.',
      );
      break;
    }
    case 'fixAllRides': {
      let fixed = 0;
      const rides = world.rides.cols;
      for (let slot = 0; slot < world.rides.count; slot++) {
        if (rides.state[slot] === RideState.Broken || rides.phase[slot] === RidePhase.Broken) {
          repairRideSlot(world, slot);
          fixed++;
        }
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        fixed,
        fixed > 0
          ? `Fixed ${fixed} broken ${fixed === 1 ? 'ride' : 'rides'}.`
          : 'No broken rides to fix.',
      );
      break;
    }
    case 'renewAllRides': {
      let renewed = 0;
      for (let slot = 0; slot < world.rides.count; slot++) {
        renewRideSlot(world, slot);
        renewed++;
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        renewed,
        renewed > 0
          ? `Renewed ${renewed} ${renewed === 1 ? 'ride' : 'rides'} to 100% reliability.`
          : 'No rides in park to renew.',
      );
      break;
    }
    case 'clearAllLitter': {
      const removed = world.litter.count;
      for (let slot = world.litter.count - 1; slot >= 0; slot--) {
        world.litter.despawnSlot(slot);
      }
      const g = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        g.litterMemory[slot] = 0;
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        removed,
        removed > 0
          ? `Cleared ${removed} litter & vomit ${removed === 1 ? 'piece' : 'pieces'}.`
          : 'Park paths are already spotless.',
      );
      break;
    }
    case 'happyGuests': {
      const g = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        g.happiness[slot] = 255;
        g.happinessTarget[slot] = 255;
        g.nausea[slot] = 0;
        g.hunger[slot] = 0;
        g.thirst[slot] = 0;
        g.toilet[slot] = 0;
        g.angriness[slot] = 0;
        g.lostTicks[slot] = 0;
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        world.guests.count,
        `Made ${world.guests.count} guests happy.`,
      );
      break;
    }
    case 'fullEnergyGuests': {
      const g = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        g.energy[slot] = 255;
        g.hunger[slot] = 0;
        g.thirst[slot] = 0;
        g.toilet[slot] = 0;
        g.nausea[slot] = 0;
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        world.guests.count,
        `Restored full energy for ${world.guests.count} guests.`,
      );
      break;
    }
    case 'giveGuestsCash': {
      if (!Number.isFinite(action.cents) || action.cents <= 0) return;
      const grant = Math.min(100_000, Math.trunc(action.cents));
      const g = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        g.cash[slot] = Math.min(1_000_000, g.cash[slot] + grant);
      }
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        world.guests.count,
        `Gave ${formatDollars(grant)} to ${world.guests.count} guests.`,
      );
      break;
    }
    case 'setWeather': {
      if (
        action.kind !== WeatherKind.Sunny &&
        action.kind !== WeatherKind.Cloudy &&
        action.kind !== WeatherKind.Rain &&
        action.kind !== WeatherKind.Storm
      ) {
        return;
      }
      world.weather.kind = action.kind;
      const month = Math.floor(world.tick / TICKS_PER_MONTH) % MONTHS_PER_YEAR;
      world.weather.temperature =
        baseTemperatureForMonth(world.weather.climate, month) +
        weatherTemperatureDelta(world.weather.kind);
      const label = ['Sunny', 'Cloudy', 'Rain', 'Storm'][action.kind] ?? 'Sunny';
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        action.kind,
        `Weather set to ${label}.`,
      );
      break;
    }
    case 'setFreezeWeather': {
      world.cheats.freezeWeather = Boolean(action.enabled);
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        -1,
        world.cheats.freezeWeather ? 'Weather frozen.' : 'Weather cycle resumed.',
      );
      break;
    }
    case 'setTimeOfDayFreeze': {
      if (
        action.mode !== TimeOfDayFreeze.None &&
        action.mode !== TimeOfDayFreeze.Day &&
        action.mode !== TimeOfDayFreeze.GoldenHour &&
        action.mode !== TimeOfDayFreeze.Night
      ) {
        return;
      }
      world.cheats.timeOfDayFreeze = action.mode;
      const labels = ['Auto Day/Night', 'Day', 'Golden Hour', 'Night'];
      reportFeedback(
        world.feedback,
        FeedbackDomain.Cheat,
        0,
        action.mode,
        `Time of day set to ${labels[action.mode]}.`,
      );
      break;
    }
  }
}
