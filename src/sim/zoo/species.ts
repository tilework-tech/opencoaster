import type { HabitatRequirements } from './habitat';

export type AnimalNeed =
  'hunger' | 'thirst' | 'rest' | 'social' | 'space' | 'privacy' | 'enrichment' | 'health';

/** Numeric catalog indices are append-only. Keys identify entries in scenario JSON. */
export interface SpeciesDef {
  readonly id: number;
  readonly key: string;
  readonly name: string;
  readonly size: 'small' | 'medium' | 'large';
  readonly diet: 'herbivore' | 'omnivore' | 'carnivore';
  readonly needsDecay: Readonly<Record<AnimalNeed, number>>;
  readonly habitat: HabitatRequirements;
  readonly groupSize: readonly [min: number, max: number];
  readonly barrier: {
    readonly strength: number;
    readonly height: number;
    readonly climbProof: boolean;
  };
  readonly compatibilityMask: number;
  readonly popularity: number;
  readonly lifespanDays: number;
  readonly maturityAgeDays: number;
  readonly gestationTicks: number;
  readonly litterSize: readonly [min: number, max: number];
  readonly price: number;
  readonly monthlyFoodCost: number;
  readonly researchCategory: number;
  readonly spriteKey: string;
  readonly callVoice: string;
}
