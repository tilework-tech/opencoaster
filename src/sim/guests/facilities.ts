import type { World } from '../core/world';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';

/** A guest this nauseous heads for First Aid. */
export const FIRST_AID_SEEK_NAUSEA = 200;
/** Happiness a First Aid visit restores, on top of the shop bump every facility gives. */
const FIRST_AID_HAPPINESS = 30;

/** A guest with less cash than this, and happy and energetic enough, heads for a Cash Machine. */
export const CASH_MACHINE_SEEK_CENTS = 900;
const CASH_MACHINE_SEEK_HAPPINESS = 105;
const CASH_MACHINE_SEEK_ENERGY = 70;
/** At the machine a guest withdraws only with at most this much cash and this much energy. */
const CASH_MACHINE_MAX_CENTS = 2000;
const CASH_MACHINE_MIN_ENERGY = 80;
/** The withdrawal needs `rand(0..127) + this <= happiness`, the same roll as a souvenir. */
const CASH_MACHINE_HAPPINESS_BASE = 115;
const CASH_MACHINE_ROLLS = 128;
export const CASH_MACHINE_WITHDRAWAL_CENTS = 5000;

const MAX_NEED = 255;

/** Whether a wandering guest is short enough of money, and content enough, to look for a Cash Machine. */
export function wantsCashMachine(world: World, slot: number): boolean {
  const g = world.guests.cols;
  return (
    g.cash[slot] < CASH_MACHINE_SEEK_CENTS &&
    g.happiness[slot] >= CASH_MACHINE_SEEK_HAPPINESS &&
    g.energy[slot] >= CASH_MACHINE_SEEK_ENERGY
  );
}

/** Applies what a facility that sells no items does for the guest who has just used it. */
export function useFacility(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  switch (RIDE_CATALOG[world.rides.cols.typeId[ride] as RideType].service) {
    case 'toilet':
      g.toilet[slot] = 0;
      break;
    case 'first-aid':
      g.nausea[slot] = 0;
      g.happinessTarget[slot] = Math.min(MAX_NEED, g.happinessTarget[slot] + FIRST_AID_HAPPINESS);
      g.happiness[slot] = g.happinessTarget[slot];
      break;
    case 'cash-machine':
      if (
        g.cash[slot] <= CASH_MACHINE_MAX_CENTS &&
        g.energy[slot] >= CASH_MACHINE_MIN_ENERGY &&
        world.rng.int(CASH_MACHINE_ROLLS) + CASH_MACHINE_HAPPINESS_BASE <= g.happiness[slot]
      )
        g.cash[slot] += CASH_MACHINE_WITHDRAWAL_CENTS;
      break;
  }
}
