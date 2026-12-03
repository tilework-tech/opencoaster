import type { World } from '../core/world';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';

/** Happiness target a toilet visit adds. */
const TOILET_HAPPINESS = 8;
/** A guest this nauseous heads for First Aid. */
export const FIRST_AID_SEEK_NAUSEA = 200;
/** Happiness, and happiness target, a First Aid visit adds. */
const FIRST_AID_HAPPINESS = 30;

/** A guest with less cash than this heads for a Cash Machine when it would withdraw there. */
export const CASH_MACHINE_SEEK_CENTS = 900;
const CASH_MACHINE_SEEK_HAPPINESS = 105;
/** A guest withdraws only with at most this much cash and at least this much energy. */
const CASH_MACHINE_MAX_CENTS = 2000;
const CASH_MACHINE_MIN_ENERGY = 80;
/** The urge to withdraw needs `rand(0..127) + this <= happiness`, the same roll as a souvenir. */
const CASH_MACHINE_HAPPINESS_BASE = 115;
const CASH_MACHINE_ROLLS = 128;
/** The roll changes every 2,048 ticks, so an unlucky guest may try again later. */
const CASH_MACHINE_ROLL_EPOCH_SHIFT = 11;
export const CASH_MACHINE_WITHDRAWAL_CENTS = 5000;

const MAX_NEED = 255;

function canWithdraw(world: World, slot: number): boolean {
  const g = world.guests.cols;
  return g.cash[slot] <= CASH_MACHINE_MAX_CENTS && g.energy[slot] >= CASH_MACHINE_MIN_ENERGY;
}

/** The guest's 0-127 draw for the withdrawal urge: a stable hash, so it leaves the shared PRNG alone. */
function cashMachineRoll(world: World, slot: number): number {
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x9e3779b1) ^
    Math.imul((world.tick >> CASH_MACHINE_ROLL_EPOCH_SHIFT) + 1, 0x85ebca77);
  return (Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d) >>> 8) % CASH_MACHINE_ROLLS;
}

/**
 * Whether a wandering guest short of money looks for a Cash Machine at this step. The happiness
 * roll is made here rather than at the machine, so a guest only walks to one it will use.
 */
export function wantsCashMachine(world: World, slot: number): boolean {
  const g = world.guests.cols;
  return (
    g.cash[slot] < CASH_MACHINE_SEEK_CENTS &&
    g.happiness[slot] >= CASH_MACHINE_SEEK_HAPPINESS &&
    canWithdraw(world, slot) &&
    cashMachineRoll(world, slot) + CASH_MACHINE_HAPPINESS_BASE <= g.happiness[slot]
  );
}

/** Applies what a facility that sells no items does for the guest who has just used it. */
export function useFacility(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  switch (RIDE_CATALOG[world.rides.cols.typeId[ride] as RideType].service) {
    case 'toilet':
      g.toilet[slot] = 0;
      g.happinessTarget[slot] = Math.min(MAX_NEED, g.happinessTarget[slot] + TOILET_HAPPINESS);
      break;
    case 'first-aid':
      g.nausea[slot] = 0;
      g.happinessTarget[slot] = Math.min(MAX_NEED, g.happinessTarget[slot] + FIRST_AID_HAPPINESS);
      g.happiness[slot] = Math.min(MAX_NEED, g.happiness[slot] + FIRST_AID_HAPPINESS);
      break;
    case 'cash-machine':
      if (canWithdraw(world, slot)) g.cash[slot] += CASH_MACHINE_WITHDRAWAL_CENTS;
      break;
  }
}
