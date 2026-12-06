import { TILE_SHIFT, TILE_UNITS, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { GuestState, GuestThought, recordThought } from '../guests/guest-store';
import { animalTile } from './animal-placement';
import { MAX_ANIMALS } from './animal-store';

const PANIC_DISTANCE = 3 * TILE_UNITS;

export function animalDistance(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function exposedGuestTile(world: World, slot: number): number {
  return huntableGuestTile(world, slot, 0);
}

/** Ground-level non-riding guest tile matching `exhibit` (0 = outside exhibits, >0 = dropped inside exhibit). */
export function huntableGuestTile(world: World, slot: number, exhibit: number): number {
  const g = world.guests.cols;
  const x = g.x[slot];
  const y = g.y[slot];
  if (
    g.state[slot] === GuestState.Riding ||
    g.state[slot] === GuestState.Drowning ||
    !world.map.inBounds(x >> TILE_SHIFT, y >> TILE_SHIFT) ||
    Math.abs(g.z[slot] - world.map.terrainHeightAt(x, y)) > Z_STEP / 2
  ) {
    return -1;
  }
  const tile = world.map.index(x >> TILE_SHIFT, y >> TILE_SHIFT);
  return world.exhibits.exhibitOf(tile) === exhibit ? tile : -1;
}

export class EscapedAnimals {
  private readonly slots = new Int32Array(MAX_ANIMALS);
  count = 0;

  refresh(world: World): void {
    this.count = 0;
    if (!world.scenario.zoo?.enabled) return;
    const { animals } = world;
    for (let slot = 0; slot < animals.count; slot++) {
      if (animals.cols.exhibit[slot] !== 0) continue;
      const tile = animalTile(world, slot);
      if (tile >= 0 && world.exhibits.exhibitOf(tile) === 0) this.slots[this.count++] = slot;
    }
  }

  /** Nearest escaped animal a ground-level guest can see. */
  nearby(world: World, guest: number): number {
    const { animals, guests } = world;
    const { cols } = animals;
    const g = guests.cols;
    let nearest = -1;
    let best = PANIC_DISTANCE;
    for (let i = 0; i < this.count; i++) {
      const slot = this.slots[i];
      const distance = animalDistance(g.x[guest], g.y[guest], cols.x[slot], cols.y[slot]);
      if (
        distance > best ||
        (distance === best && nearest >= 0 && animals.slotToId[nearest] < animals.slotToId[slot]) ||
        Math.abs(g.z[guest] - cols.z[slot]) > Z_STEP
      )
        continue;
      nearest = slot;
      best = distance;
    }
    return nearest >= 0 && exposedGuestTile(world, guest) >= 0 ? nearest : -1;
  }
}

export function startleGuest(world: World, slot: number, loss = 0): void {
  const g = world.guests.cols;
  g.happinessTarget[slot] = Math.min(115, Math.max(0, g.happinessTarget[slot] - loss));
  g.happiness[slot] = Math.min(g.happiness[slot], g.happinessTarget[slot]);
  recordThought(world, slot, GuestThought.FrightenedByAnimal);
}
