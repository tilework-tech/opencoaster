import { EntityStore } from '../core/entity-store';

export const MAX_ANIMALS = 1024;

export const enum AnimalSex {
  Female,
  Male,
}

export const enum AnimalFlag {
  Sick = 1 << 0,
  Juvenile = 1 << 1,
  Adopted = 1 << 2,
}

export function animalHealthStatus(flags: number, health: number): 'Sick' | 'Injured' | undefined {
  if (flags & AnimalFlag.Sick) return 'Sick';
  if (health < 120) return 'Injured';
  return undefined;
}

export const ANIMAL_SCHEMA = {
  species: Uint8Array,
  sex: Uint8Array,
  ageDays: Uint16Array,
  parentA: Int32Array,
  parentB: Int32Array,
  x: Int32Array,
  y: Int32Array,
  z: Int32Array,
  heading: Uint8Array,
  state: Uint8Array,
  stateTimer: Uint16Array, // During gestation, the sire’s ID plus one (zero means unknown).
  targetTile: Int32Array,
  exhibit: Uint16Array,
  hunger: Uint8Array,
  thirst: Uint8Array,
  rest: Uint8Array,
  social: Uint8Array,
  space: Uint8Array,
  privacy: Uint8Array,
  enrichment: Uint8Array,
  health: Uint8Array,
  happiness: Uint8Array,
  happinessTarget: Uint8Array,
  stress: Uint8Array,
  pregnancyTicks: Uint16Array, // Remaining eight-tick animal updates.
  flags: Uint8Array,
  escapeExhibit: Uint16Array, // Last exhibit of an escapee; zero when unknown.
};

export class AnimalStore extends EntityStore<typeof ANIMAL_SCHEMA> {
  constructor() {
    super(ANIMAL_SCHEMA, MAX_ANIMALS);
  }

  override spawn(): number {
    const slot = super.spawn();
    if (slot >= 0) {
      this.cols.parentA[slot] = -1;
      this.cols.parentB[slot] = -1;
      this.cols.targetTile[slot] = -1;
    }
    return slot;
  }

  override despawnSlot(slot: number): void {
    const id = this.slotToId[slot];
    super.despawnSlot(slot);
    // The allocator can immediately reuse this ID. Clear links before it identifies a new animal.
    const { parentA, parentB, pregnancyTicks, stateTimer } = this.cols;
    for (let other = 0; other < this.count; other++) {
      if (parentA[other] === id) parentA[other] = -1;
      if (parentB[other] === id) parentB[other] = -1;
      if (pregnancyTicks[other] && stateTimer[other] === id + 1) stateTimer[other] = 0;
    }
  }
}
