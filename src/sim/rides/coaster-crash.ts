import { TILE_SHIFT, TILE_UNITS } from '../core/constants';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import type { World } from '../core/world';
import { recordFatalRideCrash } from '../economy/api';
import { worldParkRating } from '../economy/park-rating';
import { releaseSeat } from '../guests/benches';
import { GuestState } from '../guests/guest-store';
import { releaseBoardingPlace } from '../guests/ride-lines';
import { VehicleState } from '../vehicles/vehicle-store';
import { clearViewingGoal } from '../zoo/guest-viewing';
import { breakDownRide } from './coaster';
import { RideResult } from './ride-results';
import { RIDE_CATALOG } from './ride-types';
import type { RideType } from './ride-types';

/** Sentinel in `holdTicks` marking that a crashed train's explosion VFX/SFX were already emitted. */
export const CRASH_VFX_EMITTED_SENTINEL = 0xffff;
/** Base awardId for coaster crash news items (non-negative so animal-news ignores them). */
export const CRASH_NEWS_AWARD_BASE = 20_000;
const CRASH_WITNESS_RADIUS = 6 * TILE_UNITS;
const PARK_NEWS_LIMIT = 32;

function isOverWater(world: World, x: number, y: number): boolean {
  const tx = x >> TILE_SHIFT;
  const ty = y >> TILE_SHIFT;
  if (!world.map.inBounds(tx, ty)) return false;
  const tile = world.map.index(tx, ty);
  return world.map.waterLevel[tile]! > world.map.heights[tile]!;
}

/** Emits explosion VFX + SFX (plus big water geyser if over water, and screams if riders aboard). */
export function emitCrashVfxAndAudio(
  world: World,
  x: number,
  y: number,
  z: number,
  hasRiders: boolean,
): void {
  const hitWater = isOverWater(world, x, y);
  world.visualEvents.emit(world.tick, 'explosion', x, y, z, hitWater ? 1 : 0);
  world.audioEvents.push({
    id: ++world.audioEventSequence,
    type: 'explosion',
    x,
    y,
    z,
    intensity: 100,
  });
  if (hitWater) {
    world.visualEvents.emit(world.tick, 'splash', x, y, z, 1);
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'splash',
      x,
      y,
      z,
      intensity: 100,
    });
  }
  if (hasRiders) {
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'scream',
      x,
      y,
      z,
      intensity: 100,
    });
  }
}

function startleNearbyGuests(world: World, x: number, y: number): void {
  const g = world.guests.cols;
  for (let slot = 0; slot < world.guests.count; slot++) {
    const state = g.state[slot];
    if (state === GuestState.Riding || state === GuestState.Drowning) continue;
    const dx = Math.abs(g.x[slot] - x);
    const dy = Math.abs(g.y[slot] - y);
    if (dx + dy > CRASH_WITNESS_RADIUS) continue;
    g.happinessTarget[slot] = Math.min(95, Math.max(0, g.happinessTarget[slot] - 70));
    g.happiness[slot] = Math.min(g.happiness[slot], g.happinessTarget[slot]);
  }
}

function despawnCrashRiders(world: World, rideId: number, maxRiders: number): number {
  if (maxRiders <= 0) return 0;
  const g = world.guests.cols;
  const matching: number[] = [];
  for (let slot = 0; slot < world.guests.count; slot++) {
    if (g.state[slot] === GuestState.Riding && g.targetRide[slot] === rideId) {
      matching.push(world.guests.slotToId[slot]);
    }
  }
  // Prefer earliest-dispatched riders (lowest activityTicks tag) when only some trains crashed.
  matching.sort((idA, idB) => {
    const slotA = world.guests.idToSlot[idA];
    const slotB = world.guests.idToSlot[idB];
    return g.activityTicks[slotA] - g.activityTicks[slotB] || idA - idB;
  });
  const count = Math.min(maxRiders, matching.length);
  let casualties = 0;
  for (let i = 0; i < count; i++) {
    const guestId = matching[i]!;
    const slot = world.guests.idToSlot[guestId];
    if (slot < 0) continue;
    releaseBoardingPlace(world, slot);
    releaseSeat(world, slot);
    clearViewingGoal(world, slot);
    world.umbrellas[guestId] = 0;
    world.guests.despawnSlot(slot);
    casualties++;
  }
  return casualties;
}

/**
 * Handles all aftermath when one or more trains on a tracked ride enter `VehicleState.Crashed`:
 * explosion VFX/SFX (if not yet emitted), startled nearby guests, rider casualties, park rating
 * drop, emergency park news, and transitioning the ride cleanly to `RideState.Broken`.
 */
export function handleCoasterCrash(
  world: World,
  rideSlot: number,
  rideId: number,
  isTestRun: boolean,
): void {
  const v = world.vehicles.cols;
  let crashedPassengers = 0;
  let crashX = world.rides.cols.rideX[rideSlot] * TILE_UNITS + (TILE_UNITS >> 1);
  let crashY = world.rides.cols.rideY[rideSlot] * TILE_UNITS + (TILE_UNITS >> 1);
  let foundCrash = false;

  for (let slot = 0; slot < world.vehicles.count; slot++) {
    if (v.rideId[slot] !== rideId || v.state[slot] !== VehicleState.Crashed) continue;
    const x = v.x[slot];
    const y = v.y[slot];
    const z = v.z[slot];
    if (!foundCrash) {
      crashX = x;
      crashY = y;
      foundCrash = true;
    }
    const riders = v.passengers[slot];
    crashedPassengers += riders;
    if (v.holdTicks[slot] !== CRASH_VFX_EMITTED_SENTINEL) {
      v.holdTicks[slot] = CRASH_VFX_EMITTED_SENTINEL;
      emitCrashVfxAndAudio(world, x, y, z, riders > 0);
    }
    // Zero crashed train passengers so abortCycle doesn't count casualties as guestsServed.
    v.passengers[slot] = 0;
  }

  startleNearbyGuests(world, crashX, crashY);

  const casualties = isTestRun ? 0 : despawnCrashRiders(world, rideId, crashedPassengers);
  const ride = world.rides.cols;
  if (casualties > 0) {
    ride.boarded[rideSlot] = Math.max(0, ride.boarded[rideSlot] - casualties);
    recordFatalRideCrash(world);
    world.economy.parkRating = worldParkRating(world).total;
  }

  breakDownRide(world, rideSlot);

  const def = RIDE_CATALOG[ride.typeId[rideSlot] as RideType];
  const rideName = `${def?.name ?? 'Ride'} ${rideId + 1}`;
  const text =
    casualties > 0
      ? casualties === 1
        ? `1 guest has died in an accident on ${rideName}!`
        : `${casualties} guests have died in an accident on ${rideName}!`
      : `A train on ${rideName} has crashed!`;
  const items = world.economy.parkNews;
  items.push({
    tick: world.tick,
    awardId: CRASH_NEWS_AWARD_BASE + rideId,
    text,
    positive: false,
  });
  if (items.length > PARK_NEWS_LIMIT) items.splice(0, items.length - PARK_NEWS_LIMIT);

  if (isTestRun) {
    reportFeedback(world.feedback, FeedbackDomain.Ride, RideResult.TestFailed, rideId);
  }
}
