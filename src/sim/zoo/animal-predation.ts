import { TILE_UNITS, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { releaseSeat } from '../guests/benches';
import { GuestState } from '../guests/guest-store';
import { releaseBoardingPlace } from '../guests/ride-lines';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { animalTile } from './animal-placement';
import { AnimalPoseState } from './animal-presentation';
import { animalDistance, exposedGuestTile, startleGuest } from './animal-safety';
import { AnimalFlag } from './animal-store';
import type { ExhibitGrid } from './exhibit-grid';
import { abortViewing } from './guest-viewing';
import { SPECIES_BY_ID } from './species';
import type { SpeciesDef } from './species';

const EXHIBIT_HUNT_HUNGER = 180;
const ESCAPE_HUNT_HUNGER = 225;
const HUNT_RANGE = 6 * TILE_UNITS;
const CATCH_RANGE = (TILE_UNITS * 3) / 4;
const WITNESS_RANGE = 3 * TILE_UNITS;
export const HUNT_CAUGHT = -2;

/** Returns a pursuit tile, -1 if there is no quarry, or HUNT_CAUGHT after a meal. */
export function hunt(
  world: World,
  grid: ExhibitGrid,
  hunter: number,
  id: number,
  species: SpeciesDef,
  tile: number,
): number {
  const { animals, guests } = world;
  const a = animals.cols;
  const exhibit = a.exhibit[hunter];
  if (
    a.flags[hunter] & AnimalFlag.Juvenile ||
    a.hunger[hunter] > (exhibit ? EXHIBIT_HUNT_HUNGER : ESCAPE_HUNT_HUNGER)
  )
    return -1;

  const quarry = exhibit
    ? nearestPrey(world, grid, hunter, tile, exhibit)
    : nearestGuest(world, grid, hunter, tile);
  if (quarry < 0) return -1;
  const g = guests.cols;
  const targetTile = exhibit ? animalTile(world, quarry) : exposedGuestTile(world, quarry);
  const targetX = exhibit ? a.x[quarry] : g.x[quarry];
  const targetY = exhibit ? a.y[quarry] : g.y[quarry];
  if (
    targetTile !== tile ||
    animalDistance(a.x[hunter], a.y[hunter], targetX, targetY) > CATCH_RANGE
  )
    return targetTile;

  a.hunger[hunter] = 255;
  a.state[hunter] = AnimalPoseState.Eating;
  startleWitnesses(
    world,
    exhibit,
    targetX,
    targetY,
    exhibit ? a.z[quarry] : g.z[quarry],
    exhibit ? -1 : quarry,
  );
  if (exhibit) {
    const prey = SPECIES_BY_ID[a.species[quarry]]!;
    reportAnimalNews(
      world,
      id,
      AnimalNews.PreyEaten,
      `${species.name} #${id + 1} ate a ${prey.name} in its exhibit.`,
    );
    animals.despawnSlot(quarry);
  } else {
    const guestId = guests.slotToId[quarry];
    releaseBoardingPlace(world, quarry);
    releaseSeat(world, quarry);
    world.umbrellas[guestId] = 0;
    guests.despawnSlot(quarry);
    reportAnimalNews(
      world,
      id,
      AnimalNews.GuestEaten,
      `Emergency! An escaped ${species.name} #${id + 1} ate Guest ${guestId}!`,
    );
  }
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
      grid.nextStep(tile, target) < 0
    ) {
      continue;
    }
    closest = slot;
    best = distance;
  }
  return closest;
}

function nearestGuest(world: World, grid: ExhibitGrid, hunter: number, tile: number): number {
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
    const target = exposedGuestTile(world, slot);
    if (target < 0 || grid.nextStep(tile, target) < 0) continue;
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
      (exhibit && (g.state[slot] !== GuestState.Viewing || g.viewingExhibit[slot] !== exhibit)) ||
      Math.abs(g.z[slot] - z) > Z_STEP ||
      animalDistance(x, y, g.x[slot], g.y[slot]) > WITNESS_RANGE
    )
      continue;
    if (g.viewingGoal[slot] > 0) abortViewing(world, slot);
    startleGuest(world, slot, exhibit ? 35 : 80);
  }
}
