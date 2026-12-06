import { EntityStore } from '../core/entity-store';

export const MAX_ANIMALS = 1024;
/** Low 11 bits of `stateTimer` store `sireId + 1` during gestation (MAX_ANIMALS = 1024). */
export const ANIMAL_SIRE_MASK = 0x07ff;
const MEAL_COOLDOWN_SHIFT = 11;
/** 31 eight-tick animal updates = 248 ticks (~6.2s at 40 Hz). */
export const MEAL_COOLDOWN_MAX = 31;
/** First 7 eight-tick updates (~1.4s) hold the predator in Eating pose after a kill. */
export const MEAL_EATING_HOLD = 7;

export function animalMealCooldown(stateTimer: number): number {
  return (stateTimer >>> MEAL_COOLDOWN_SHIFT) & 0x1f;
}

export function withAnimalMealCooldown(stateTimer: number, updates: number): number {
  const clamped = Math.max(0, Math.min(MEAL_COOLDOWN_MAX, updates));
  return (stateTimer & ANIMAL_SIRE_MASK) | ((clamped & 0x1f) << MEAL_COOLDOWN_SHIFT);
}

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
      if (pregnancyTicks[other] && (stateTimer[other] & ANIMAL_SIRE_MASK) === id + 1) {
        stateTimer[other] &= ~ANIMAL_SIRE_MASK;
      }
    }
  }
}
