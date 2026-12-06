import { TILE_UNITS, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { releaseSeat } from '../guests/benches';
import { GuestState } from '../guests/guest-store';
import { releaseBoardingPlace } from '../guests/ride-lines';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { animalTile } from './animal-placement';
import { AnimalPoseState } from './animal-presentation';
import { animalDistance, huntableGuestTile, startleGuest } from './animal-safety';
import {
  AnimalFlag,
  MEAL_COOLDOWN_MAX,
  animalMealCooldown,
  withAnimalMealCooldown,
} from './animal-store';
import type { ExhibitGrid } from './exhibit-grid';
import { abortViewing } from './guest-viewing';
import { SPECIES_BY_ID } from './species';
import type { SpeciesDef } from './species';

const EXHIBIT_HUNT_HUNGER = 180;
const HUNT_RANGE = 12 * TILE_UNITS;
const BFS_FALLBACK_DISTANCE = 6 * TILE_UNITS;
const CATCH_RANGE = TILE_UNITS;
const WITNESS_RANGE = 3 * TILE_UNITS;
export const HUNT_CAUGHT = -2;

/** Greedy single-tile step toward `target` when a distant quarry sits beyond the BFS visit limit. */
export function greedyChaseStep(
  world: World,
  grid: ExhibitGrid,
  fromTile: number,
  targetTile: number,
): number {
  const w = world.map.width;
  const fx = fromTile % w;
  const fy = Math.floor(fromTile / w);
  const tx = targetTile % w;
  const ty = Math.floor(targetTile / w);
  const current = Math.abs(tx - fx) + Math.abs(ty - fy);
  const mask = grid.edgeMask(fromTile);
  let bestTile = -1;
  let bestDist = current;
  for (let dir = 0; dir < 4; dir++) {
    if (!(mask & (1 << dir))) continue;
    const next = grid.step(fromTile, dir);
    if (next < 0) continue;
    const dist = Math.abs(tx - (next % w)) + Math.abs(ty - Math.floor(next / w));
    if (dist < bestDist) {
      bestDist = dist;
      bestTile = next;
    }
  }
  return bestTile;
}

function headingToward(ax: number, ay: number, tx: number, ty: number, fallback: number): number {
  const dx = tx - ax;
  const dy = ty - ay;
  if (dx === 0 && dy === 0) return fallback;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
}

function canCatch(
  grid: ExhibitGrid,
  tile: number,
  targetTile: number,
  ax: number,
  ay: number,
  tx: number,
  ty: number,
): boolean {
  const dist = animalDistance(ax, ay, tx, ty);
  if (dist >= CATCH_RANGE) return false;
  if (targetTile === tile) return true;
  for (let dir = 0; dir < 4; dir++) {
    if (grid.canStep(tile, dir, targetTile)) return true;
  }
  // Allow catching across an open diagonal corner without ever reaching through a solid barrier.
  for (let dir = 0; dir < 4; dir++) {
    if (!(grid.edgeMask(tile) & (1 << dir))) continue;
    const mid = grid.step(tile, dir);
    for (let dir2 = 0; dir2 < 4; dir2++) {
      if (grid.canStep(mid, dir2, targetTile)) return true;
    }
  }
  return false;
}

/** Returns a pursuit tile, -1 if there is no quarry, or HUNT_CAUGHT after a meal. */
export function hunt(
  world: World,
  grid: ExhibitGrid,
  hunter: number,
  id: number,
  species: SpeciesDef,
  tile: number,
  quarryPos?: Int32Array,
): number {
  const { animals, guests } = world;
  const a = animals.cols;
  if (a.flags[hunter] & AnimalFlag.Juvenile) return -1;
  if (animalMealCooldown(a.stateTimer[hunter]) > 0) return -1;

  const exhibit = a.exhibit[hunter];
  // Predators aggressively hunt guests dropped inside their exhibit as well as park guests when escaped.
  const guestQuarry = nearestGuest(world, grid, hunter, tile, exhibit);
  if (guestQuarry >= 0) {
    const g = guests.cols;
    const targetTile = huntableGuestTile(world, guestQuarry, exhibit);
    const targetX = g.x[guestQuarry];
    const targetY = g.y[guestQuarry];
    const targetZ = g.z[guestQuarry];
    if (!canCatch(grid, tile, targetTile, a.x[hunter], a.y[hunter], targetX, targetY)) {
      if (quarryPos) {
        quarryPos[0] = targetX;
        quarryPos[1] = targetY;
      }
      return targetTile;
    }

    a.hunger[hunter] = 255;
    a.state[hunter] = AnimalPoseState.Eating;
    a.targetTile[hunter] = -1;
    a.heading[hunter] = headingToward(
      a.x[hunter],
      a.y[hunter],
      targetX,
      targetY,
      a.heading[hunter],
    );
    a.stateTimer[hunter] = withAnimalMealCooldown(a.stateTimer[hunter], MEAL_COOLDOWN_MAX);
    world.visualEvents.emit(world.tick, 'predation', targetX, targetY, targetZ, species.id);
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'predation',
      x: targetX,
      y: targetY,
      z: targetZ,
      intensity: 100,
    });
    startleWitnesses(world, exhibit, targetX, targetY, targetZ, guestQuarry);
    const guestId = guests.slotToId[guestQuarry];
    releaseBoardingPlace(world, guestQuarry);
    releaseSeat(world, guestQuarry);
    world.umbrellas[guestId] = 0;
    guests.despawnSlot(guestQuarry);
    reportAnimalNews(
      world,
      id,
      AnimalNews.GuestEaten,
      exhibit
        ? `Emergency! ${species.name} #${id + 1} ate Guest ${guestId}!`
        : `Emergency! An escaped ${species.name} #${id + 1} ate Guest ${guestId}!`,
    );
    return HUNT_CAUGHT;
  }

  if (!exhibit || a.hunger[hunter] > EXHIBIT_HUNT_HUNGER) return -1;
  const preyQuarry = nearestPrey(world, grid, hunter, tile, exhibit);
  if (preyQuarry < 0) return -1;
  const targetTile = animalTile(world, preyQuarry);
  const targetX = a.x[preyQuarry];
  const targetY = a.y[preyQuarry];
  const targetZ = a.z[preyQuarry];
  if (!canCatch(grid, tile, targetTile, a.x[hunter], a.y[hunter], targetX, targetY)) {
    if (quarryPos) {
      quarryPos[0] = targetX;
      quarryPos[1] = targetY;
    }
    return targetTile;
  }

  a.hunger[hunter] = 255;
  a.state[hunter] = AnimalPoseState.Eating;
  a.targetTile[hunter] = -1;
  a.heading[hunter] = headingToward(a.x[hunter], a.y[hunter], targetX, targetY, a.heading[hunter]);
  a.stateTimer[hunter] = withAnimalMealCooldown(a.stateTimer[hunter], MEAL_COOLDOWN_MAX);
  world.visualEvents.emit(world.tick, 'predation', targetX, targetY, targetZ, species.id);
  startleWitnesses(world, exhibit, targetX, targetY, targetZ, -1);
  const prey = SPECIES_BY_ID[a.species[preyQuarry]]!;
  reportAnimalNews(
    world,
    id,
    AnimalNews.PreyEaten,
    `${species.name} #${id + 1} ate a ${prey.name} in its exhibit.`,
  );
  animals.despawnSlot(preyQuarry);
  return HUNT_CAUGHT;
}

function nearestPrey(
  world: World,
  grid: ExhibitGrid,
  hunter: number,
  tile: number,
  exhibit: number,
): number {
  const { cols, count, slotToId } = world.animals;
  let closest = -1;
  let best = HUNT_RANGE;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== exhibit || SPECIES_BY_ID[cols.species[slot]]?.predation !== 'prey')
      continue;
    const distance = animalDistance(cols.x[hunter], cols.y[hunter], cols.x[slot], cols.y[slot]);
    if (
      distance > best ||
      (distance === best && closest >= 0 && slotToId[closest] < slotToId[slot])
    )
      continue;
    const target = animalTile(world, slot);
    if (
      target < 0 ||
      world.exhibits.exhibitOf(target) !== exhibit ||
      (grid.nextStep(tile, target) < 0 &&
        (distance <= BFS_FALLBACK_DISTANCE || greedyChaseStep(world, grid, tile, target) < 0))
    ) {
      continue;
    }
    closest = slot;
    best = distance;
  }
  return closest;
}

function nearestGuest(
  world: World,
  grid: ExhibitGrid,
  hunter: number,
  tile: number,
  exhibit: number,
): number {
  const a = world.animals.cols;
  const { cols: g, count, slotToId } = world.guests;
  let closest = -1;
  let best = HUNT_RANGE;
  for (let slot = 0; slot < count; slot++) {
    const distance = animalDistance(a.x[hunter], a.y[hunter], g.x[slot], g.y[slot]);
    if (
      distance > best ||
      (distance === best && closest >= 0 && slotToId[closest] < slotToId[slot]) ||
      Math.abs(a.z[hunter] - g.z[slot]) > Z_STEP
    )
      continue;
    const target = huntableGuestTile(world, slot, exhibit);
    if (target < 0) continue;
    if (
      grid.nextStep(tile, target) < 0 &&
      (distance <= BFS_FALLBACK_DISTANCE || greedyChaseStep(world, grid, tile, target) < 0)
    )
      continue;
    closest = slot;
    best = distance;
  }
  return closest;
}

function startleWitnesses(
  world: World,
  exhibit: number,
  x: number,
  y: number,
  z: number,
  victim: number,
): void {
  const { cols: g, count } = world.guests;
  for (let slot = 0; slot < count; slot++) {
    if (
      slot === victim ||
      g.state[slot] === GuestState.Riding ||
      Math.abs(g.z[slot] - z) > Z_STEP ||
      animalDistance(x, y, g.x[slot], g.y[slot]) > WITNESS_RANGE
    )
      continue;
    if (exhibit) {
      const viewingExhibit =
        g.state[slot] === GuestState.Viewing && g.viewingExhibit[slot] === exhibit;
      const insideExhibit = huntableGuestTile(world, slot, exhibit) >= 0;
      if (!viewingExhibit && !insideExhibit) continue;
    }
    if (g.viewingGoal[slot] > 0) abortViewing(world, slot);
    startleGuest(world, slot, exhibit ? 35 : 80);
  }
}
