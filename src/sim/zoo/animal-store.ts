import { EntityStore } from '../core/entity-store';

export const MAX_ANIMALS = 1024;

export const enum AnimalFlag {
  Sick = 1 << 0,
  Juvenile = 1 << 1,
  Adopted = 1 << 2,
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
  stateTimer: Uint16Array,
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
  pregnancyTicks: Uint16Array,
  flags: Uint8Array,
};

export class AnimalStore extends EntityStore<typeof ANIMAL_SCHEMA> {
  constructor() {
    super(ANIMAL_SCHEMA, MAX_ANIMALS);
  }
}
