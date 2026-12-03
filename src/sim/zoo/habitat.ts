export type HabitatRole = 'foliage' | 'rock' | 'shelter' | 'enrichment' | 'feeder' | 'water';

/** Histogram keys are terrain material and biome bits. Values are integer counts. */
export interface HabitatComposition {
  readonly area: number;
  readonly terrain: Readonly<Partial<Record<number, number>>>;
  readonly water: number;
  readonly foliage: Readonly<Partial<Record<number, number>>>;
  readonly rocks: number;
  readonly shelterCapacity: number;
  readonly enrichment: number;
  readonly minElevation: number;
  readonly maxElevation: number;
}

/** Inclusive minimum and maximum, expressed in thousandths. */
export type HabitatBand = readonly [min: number, max: number];

export interface HabitatRequirements {
  readonly terrain?: Readonly<Partial<Record<number, HabitatBand>>>;
  readonly water?: HabitatBand;
  readonly foliage?: Readonly<Partial<Record<number, HabitatBand>>>;
  readonly rocksMin?: number;
  readonly shelterPerAnimal?: number;
  readonly tilesPerAnimal: number;
}
