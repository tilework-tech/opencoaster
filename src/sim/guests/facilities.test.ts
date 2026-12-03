import { describe, expect, it } from 'vitest';
import { LedgerCategory } from '../economy/ledger';
import { flatWorld, guestAt, layPath, openRide, row } from '../integration/fixtures';
import { RideType } from '../rides/ride-types';
import { rideSystem } from '../rides/ride-system';
import { rideQueueSystem } from '../rides/queue-system';
import type { World } from '../core/world';
import { guestSystem } from './guest-system';

function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    rideSystem.update(w);
    rideQueueSystem.update(w);
    guestSystem.update(w);
    w.tick++;
  }
}

function runUntil(w: World, done: () => boolean, limit = 1200): void {
  for (let i = 0; i < limit && !done(); i++) run(w, 1);
  expect(done()).toBe(true);
}

/** A path with one open facility whose entrance is at (9, 5). */
function facilityWorld(type: RideType): { w: World; ride: number } {
  const w = flatWorld();
  layPath(w, row(5, 2, 20));
  const ride = openRide(w, type, [9, 4], [9, 5], [10, 4]);
  w.weather.temperature = 17;
  w.weather.ticksUntilChange = 1_000_000;
  w.tick = 130;
  return { w, ride };
}

/** A content guest a few tiles from the facility with every need met. */
function settledGuest(w: World): number {
  const slot = guestAt(w, 4, 5);
  const g = w.guests.cols;
  g.cash[slot] = 5000;
  g.happiness[slot] = 255;
  g.happinessTarget[slot] = 255;
  g.hunger[slot] = 200;
  g.thirst[slot] = 200;
  g.toilet[slot] = 0;
  g.nausea[slot] = 0;
  g.energy[slot] = 128;
  return slot;
}

function moneyEarned(w: World): number {
  return w.economy.monthlyTotals.reduce((sum, value) => sum + Math.max(0, value), 0);
}

describe('First Aid', () => {
  it('takes in a very sick guest and settles their stomach for free', () => {
    const { w, ride } = facilityWorld(RideType.FirstAid);
    const slot = settledGuest(w);
    w.guests.cols.nausea[slot] = 220;
    runUntil(w, () => w.rides.cols.guestsServed[ride] === 1);
    expect(w.guests.cols.nausea[slot]).toBe(0);
    expect(w.guests.cols.cash[slot]).toBe(5000);
  });

  it('cheers a patient up without pulling their mood down to its target', () => {
    const { w, ride } = facilityWorld(RideType.FirstAid);
    const slot = settledGuest(w);
    w.guests.cols.nausea[slot] = 220;
    w.guests.cols.happiness[slot] = 200;
    w.guests.cols.happinessTarget[slot] = 100;
    runUntil(w, () => w.rides.cols.guestsServed[ride] === 1);
    expect(w.guests.cols.happiness[slot]).toBeGreaterThan(200);
  });

  it('is ignored by a guest who only feels a little queasy', () => {
    const { w, ride } = facilityWorld(RideType.FirstAid);
    const slot = settledGuest(w);
    w.guests.cols.nausea[slot] = 100;
    run(w, 400);
    expect(w.rides.cols.guestsServed[ride]).toBe(0);
  });
});

describe('Cash Machine', () => {
  it('lets a guest running out of money withdraw $50, which the park does not earn', () => {
    const { w, ride } = facilityWorld(RideType.CashMachine);
    const slot = settledGuest(w);
    w.guests.cols.cash[slot] = 800;
    runUntil(w, () => w.rides.cols.guestsServed[ride] === 1);
    expect(w.guests.cols.cash[slot]).toBe(5800);
    expect(moneyEarned(w)).toBe(0);
    expect(w.economy.monthlyTotals[LedgerCategory.ShopSales]).toBe(0);
  });

  it('is ignored by a guest with money to spend', () => {
    const { w, ride } = facilityWorld(RideType.CashMachine);
    const slot = settledGuest(w);
    run(w, 400);
    expect(w.rides.cols.guestsServed[ride]).toBe(0);
    expect(w.guests.cols.cash[slot]).toBe(5000);
  });

  it('is ignored by a guest too tired to withdraw', () => {
    const { w, ride } = facilityWorld(RideType.CashMachine);
    const slot = settledGuest(w);
    w.guests.cols.cash[slot] = 800;
    w.guests.cols.energy[slot] = 75;
    run(w, 400);
    expect(w.rides.cols.guestsServed[ride]).toBe(0);
  });

  it('is never visited by a guest not happy enough to pass the withdrawal roll', () => {
    const { w, ride } = facilityWorld(RideType.CashMachine);
    const slot = settledGuest(w);
    w.guests.cols.cash[slot] = 800;
    w.guests.cols.happiness[slot] = 110;
    w.guests.cols.happinessTarget[slot] = 110;
    run(w, 1200);
    expect(w.rides.cols.guestsServed[ride]).toBe(0);
  });

  it('is ignored by a guest too unhappy to bother', () => {
    const { w, ride } = facilityWorld(RideType.CashMachine);
    const slot = settledGuest(w);
    w.guests.cols.cash[slot] = 800;
    w.guests.cols.happiness[slot] = 90;
    w.guests.cols.happinessTarget[slot] = 90;
    run(w, 400);
    expect(w.rides.cols.guestsServed[ride]).toBe(0);
  });
});
