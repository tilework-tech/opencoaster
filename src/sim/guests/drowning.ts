import { TILE_SHIFT, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { recordDrowningCasualty } from '../economy/api';
import { worldParkRating } from '../economy/park-rating';
import { clearViewingGoal } from '../zoo/guest-viewing';
import { releaseSeat } from './benches';
import { GUEST_UPDATE_STRIDE, GuestState, HEADING_NONE } from './guest-store';
import { releaseBoardingPlace } from './ride-lines';

/** Ticks a guest flails at the water surface before going under (~4 seconds at 40 Hz). */
export const DROWNING_COUNTDOWN_TICKS = 160;
/** Interval between periodic splashing bursts while a guest is drowning. */
export const DROWNING_SPLASH_INTERVAL = 20;
/** Base awardId for drowning news items (above award IDs, non-negative so animal-news ignores them). */
export const DROWNING_NEWS_AWARD_BASE = 10_000;
const PARK_NEWS_LIMIT = 32;

function emitDrownAudio(world: World, x: number, y: number, z: number, intensity: number): void {
  world.audioEvents.push({
    id: ++world.audioEventSequence,
    type: 'drown',
    x,
    y,
    z,
    intensity,
  });
}

/** Places a guest into the drowning state at `waterZ` and triggers the initial plunge splash. */
export function startDrowning(world: World, slot: number, waterZ: number): void {
  const g = world.guests.cols;
  releaseBoardingPlace(world, slot);
  releaseSeat(world, slot);
  clearViewingGoal(world, slot);
  g.benchGoal[slot] = 0;
  g.targetRide[slot] = -1;
  g.heading[slot] = HEADING_NONE;
  g.navGoal[slot] = 0;
  g.pathCursor[slot] = 0;
  g.pathHistory0[slot] = 0;
  g.pathHistory1[slot] = 0;
  g.pathHistory2[slot] = 0;
  g.pathHistory3[slot] = 0;
  g.navSteps[slot] = 0;
  g.lostTicks[slot] = 0;
  g.lostCountdown[slot] = 0;
  g.wanderSteps[slot] = 0;
  g.z[slot] = waterZ;
  g.state[slot] = GuestState.Drowning;
  g.activityTicks[slot] = DROWNING_COUNTDOWN_TICKS;
  g.happiness[slot] = Math.max(0, g.happiness[slot] - 48);
  g.happinessTarget[slot] = Math.max(0, g.happinessTarget[slot] - 48);

  const x = g.x[slot];
  const y = g.y[slot];
  world.visualEvents.emit(world.tick, 'splash', x, y, waterZ);
  emitDrownAudio(world, x, y, waterZ, 95);
}

/**
 * Advances a drowning guest by `GUEST_UPDATE_STRIDE` ticks.
 * Returns `true` when the guest has drowned and should be despawned.
 */
export function updateDrowningGuest(world: World, slot: number): boolean {
  const g = world.guests.cols;
  const map = world.map;
  const x = g.x[slot];
  const y = g.y[slot];
  const tx = x >> TILE_SHIFT;
  const ty = y >> TILE_SHIFT;
  const tile = map.inBounds(tx, ty) ? map.index(tx, ty) : -1;
  const waterLevel = tile >= 0 ? map.waterLevel[tile]! : 0;
  const groundLevel = tile >= 0 ? map.heights[tile]! : 0;

  // If the water was drained or land raised under them, they safely stand back up.
  if (tile < 0 || waterLevel <= groundLevel) {
    g.z[slot] = map.heightAt(x, y);
    g.state[slot] = GuestState.Wandering;
    g.activityTicks[slot] = 0;
    return false;
  }

  const waterZ = waterLevel * Z_STEP;
  g.z[slot] = waterZ;
  g.targetX[slot] = tx;
  g.targetY[slot] = ty;

  const remaining = Math.max(0, g.activityTicks[slot] - GUEST_UPDATE_STRIDE);
  g.activityTicks[slot] = remaining;

  if (remaining > 0) {
    if (remaining % DROWNING_SPLASH_INTERVAL === 0) {
      world.visualEvents.emit(world.tick, 'splash', x, y, waterZ);
      if (remaining === 120 || remaining === 60) {
        emitDrownAudio(world, x, y, waterZ, 80);
      }
    }
    return false;
  }

  // Final splash burst and submerge SFX before despawn.
  world.visualEvents.emit(world.tick, 'splash', x, y, waterZ, 1);
  emitDrownAudio(world, x, y, waterZ, 100);

  const guestId = world.guests.slotToId[slot];
  releaseBoardingPlace(world, slot);
  releaseSeat(world, slot);
  clearViewingGoal(world, slot);
  world.umbrellas[guestId] = 0;

  recordDrowningCasualty(world);
  world.economy.parkRating = worldParkRating(world).total;

  const items = world.economy.parkNews;
  items.push({
    tick: world.tick,
    awardId: DROWNING_NEWS_AWARD_BASE + guestId,
    text: `Guest ${guestId} has drowned!`,
    positive: false,
  });
  if (items.length > PARK_NEWS_LIMIT) items.splice(0, items.length - PARK_NEWS_LIMIT);
  return true;
}
