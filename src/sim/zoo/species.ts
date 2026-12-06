import { TICKS_PER_MONTH } from '../economy/calendar';
import { LandMaterial } from '../map/styles';
import { ANIMAL_PRESENTATION_BY_ID } from './animal-presentation';
import { Biome } from './biomes';
import type { HabitatRequirements } from './habitat';

export type AnimalNeed =
  'hunger' | 'thirst' | 'rest' | 'social' | 'space' | 'privacy' | 'enrichment' | 'health';

export type AvianMode = 'flier' | 'ground-bird';

/** Numeric catalog indices are append-only. Keys identify entries in scenario JSON. */
export interface SpeciesDef {
  readonly id: number;
  readonly key: string;
  readonly name: string;
  readonly size: 'small' | 'medium' | 'large';
  readonly diet: 'herbivore' | 'omnivore' | 'carnivore';
  readonly predation: 'hunter' | 'prey' | 'none';
  /** True for non-predator species that tolerate walk-through footpaths and guests inside their exhibit. */
  readonly walkThroughSafe: boolean;
  /** Avian locomotion profile: fliers soar overhead and require an Aviary Mesh Canopy roof; ground birds strut & display. */
  readonly avian?: AvianMode;
  readonly needsDecay: Readonly<Record<AnimalNeed, number>>;
  readonly habitat: HabitatRequirements;
  readonly swims: boolean;
  /** Strictly aquatic species that live inside deep water-filled Aquarium tanks. */
  readonly marine?: boolean;
  /** Minimum tank water depth (in map height levels) for optimal marine welfare. */
  readonly minDepthLevels?: number;
  readonly power: number;
  readonly groupSize: readonly [min: number, max: number];
  readonly barrier: {
    readonly strength: number;
    readonly height: number;
    readonly climbProof: boolean;
  };
  /** Legacy lower-31-bit compatibility mask (for IDs 0..30). Prefer `speciesCompatibleWith`. */
  readonly compatibilityMask: number;
  /** Authoritative list of compatible species IDs (including self), safe for species IDs >= 32. */
  readonly compatibleIds: readonly number[];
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

type Compatibility = Pick<SpeciesDef, 'id' | 'compatibilityMask' | 'predation'> & {
  readonly compatibleIds?: readonly number[];
};

export function speciesCompatibleWith(
  species: Pick<SpeciesDef, 'id' | 'compatibilityMask'> & {
    readonly compatibleIds?: readonly number[];
  },
  otherId: number,
): boolean {
  if (species.compatibleIds) return species.compatibleIds.includes(otherId);
  return otherId >= 0 && otherId < 31 && (species.compatibilityMask & (1 << otherId)) !== 0;
}

export function speciesPairing(
  first: Compatibility,
  second: Compatibility,
): 'safe' | 'predation' | 'incompatible' {
  if (
    (first.predation === 'hunter' && second.predation === 'prey') ||
    (second.predation === 'hunter' && first.predation === 'prey')
  )
    return 'predation';
  return speciesCompatibleWith(first, second.id) && speciesCompatibleWith(second, first.id)
    ? 'safe'
    : 'incompatible';
}

const decayByDiet = {
  herbivore: {
    hunger: 5,
    thirst: 6,
    rest: 4,
    social: 4,
    space: 4,
    privacy: 4,
    enrichment: 4,
    health: 8,
  },
  omnivore: {
    hunger: 5,
    thirst: 5,
    rest: 4,
    social: 4,
    space: 4,
    privacy: 4,
    enrichment: 5,
    health: 8,
  },
  carnivore: {
    hunger: 6,
    thirst: 5,
    rest: 5,
    social: 4,
    space: 4,
    privacy: 5,
    enrichment: 5,
    health: 9,
  },
} satisfies Record<SpeciesDef['diet'], SpeciesDef['needsDecay']>;

type SpeciesTuning = Omit<
  SpeciesDef,
  | 'id'
  | 'key'
  | 'name'
  | 'spriteKey'
  | 'callVoice'
  | 'needsDecay'
  | 'compatibilityMask'
  | 'compatibleIds'
  | 'gestationTicks'
  | 'lifespanDays'
  | 'maturityAgeDays'
  | 'researchCategory'
  | 'walkThroughSafe'
> & {
  name?: string;
  walkThroughSafe?: boolean;
  compatibleWith?: readonly number[];
  gestationMonths: number;
  lifespanYears: number;
  maturityYears: number;
};

function species(id: number, tuning: SpeciesTuning): SpeciesDef {
  const {
    compatibleWith = [],
    gestationMonths,
    lifespanYears,
    maturityYears,
    walkThroughSafe,
    ...traits
  } = tuning;
  const presentation = ANIMAL_PRESENTATION_BY_ID[id];
  if (!presentation) throw new Error(`Missing animal presentation for species ID ${id}`);
  const compatibleIds = Array.from(new Set([id, ...compatibleWith]));
  let compatibilityMask = id < 31 ? 1 << id : 0;
  for (const other of compatibleWith) {
    if (other >= 0 && other < 31) compatibilityMask |= 1 << other;
  }
  return {
    id,
    key: presentation.spriteKey,
    name: tuning.name ?? presentation.name,
    spriteKey: presentation.spriteKey,
    callVoice: presentation.callVoice,
    walkThroughSafe:
      walkThroughSafe ?? (traits.predation !== 'hunter' && presentation.spriteKey !== 'red-fox'),
    ...traits,
    needsDecay: decayByDiet[traits.diet],
    compatibilityMask,
    compatibleIds,
    gestationTicks: gestationMonths * TICKS_PER_MONTH,
    lifespanDays: Math.round(lifespanYears * 365),
    maturityAgeDays: Math.round(maturityYears * 365),
    researchCategory: 0,
  };
}

function habitat(
  tilesPerAnimal: number,
  terrain: HabitatRequirements['terrain'],
  foliage: HabitatRequirements['foliage'],
  water: HabitatRequirements['water'],
  rocksMin = 0,
): HabitatRequirements {
  return { tilesPerAnimal, terrain, foliage, water, rocksMin, shelterPerAnimal: 1 };
}

function marineHabitat(tilesPerAnimal: number): HabitatRequirements {
  return { tilesPerAnimal, water: [850, 1000] };
}

/** Catalog order follows the published animal art and audio IDs. */
export const SPECIES_CATALOG: readonly SpeciesDef[] = [
  species(0, {
    size: 'large',
    diet: 'carnivore',
    predation: 'hunter',
    swims: false,
    power: 115,
    popularity: 92,
    habitat: habitat(
      15,
      { [LandMaterial.SavannaGrass]: [500, 900] },
      { [Biome.Savanna]: [100, 350] },
      [20, 160],
      2,
    ),
    groupSize: [2, 7],
    barrier: { strength: 150, height: 3, climbProof: true },
    lifespanYears: 18,
    maturityYears: 3,
    gestationMonths: 4,
    litterSize: [1, 4],
    price: 125_000,
    monthlyFoodCost: 3500,
  }),
  species(1, {
    name: 'Plains zebra',
    size: 'medium',
    diet: 'herbivore',
    predation: 'prey',
    swims: false,
    power: 65,
    popularity: 62,
    habitat: habitat(
      10,
      { [LandMaterial.SavannaGrass]: [550, 950] },
      { [Biome.Savanna]: [50, 300] },
      [20, 140],
    ),
    groupSize: [2, 10],
    barrier: { strength: 95, height: 2, climbProof: false },
    compatibleWith: [3, 10, 15],
    lifespanYears: 23,
    maturityYears: 3,
    gestationMonths: 12,
    litterSize: [1, 1],
    price: 55_000,
    monthlyFoodCost: 1900,
  }),
  species(2, {
    name: 'African savanna elephant',
    size: 'large',
    diet: 'herbivore',
    predation: 'prey',
    swims: true,
    power: 210,
    popularity: 100,
    habitat: habitat(
      28,
      { [LandMaterial.SavannaGrass]: [400, 850] },
      { [Biome.Savanna]: [80, 400] },
      [80, 280],
    ),
    groupSize: [2, 6],
    barrier: { strength: 240, height: 3, climbProof: false },
    lifespanYears: 63,
    maturityYears: 12,
    gestationMonths: 22,
    litterSize: [1, 1],
    price: 210_000,
    monthlyFoodCost: 6500,
  }),
  species(3, {
    size: 'large',
    diet: 'herbivore',
    predation: 'prey',
    swims: false,
    power: 100,
    popularity: 86,
    habitat: habitat(
      18,
      { [LandMaterial.SavannaGrass]: [500, 900] },
      { [Biome.Savanna]: [160, 480] },
      [20, 130],
    ),
    groupSize: [2, 8],
    barrier: { strength: 125, height: 3, climbProof: false },
    compatibleWith: [1, 10, 15],
    lifespanYears: 25,
    maturityYears: 4,
    gestationMonths: 15,
    litterSize: [1, 1],
    price: 105_000,
    monthlyFoodCost: 3900,
  }),
  species(4, {
    name: 'American bison',
    size: 'large',
    diet: 'herbivore',
    predation: 'prey',
    swims: false,
    power: 145,
    popularity: 70,
    habitat: habitat(
      16,
      { [LandMaterial.Grass]: [350, 950] },
      { [Biome.Tundra]: [0, 220] },
      [20, 120],
    ),
    groupSize: [2, 12],
    barrier: { strength: 175, height: 2, climbProof: false },
    lifespanYears: 22,
    maturityYears: 3,
    gestationMonths: 9,
    litterSize: [1, 1],
    price: 77_000,
    monthlyFoodCost: 3300,
  }),
  species(5, {
    size: 'large',
    diet: 'herbivore',
    predation: 'prey',
    swims: true,
    power: 125,
    popularity: 67,
    habitat: habitat(
      18,
      { [LandMaterial.WetlandMud]: [180, 600] },
      { [Biome.Wetland]: [150, 650] },
      [130, 400],
    ),
    groupSize: [1, 3],
    barrier: { strength: 155, height: 2, climbProof: false },
    lifespanYears: 18,
    maturityYears: 2,
    gestationMonths: 8,
    litterSize: [1, 2],
    price: 80_000,
    monthlyFoodCost: 3200,
  }),
  species(6, {
    size: 'large',
    diet: 'omnivore',
    predation: 'hunter',
    swims: true,
    power: 160,
    popularity: 88,
    habitat: habitat(
      22,
      { [LandMaterial.WetlandMud]: [120, 550] },
      { [Biome.Wetland]: [180, 680] },
      [70, 250],
      3,
    ),
    groupSize: [1, 4],
    barrier: { strength: 200, height: 3, climbProof: true },
    lifespanYears: 25,
    maturityYears: 5,
    gestationMonths: 7,
    litterSize: [1, 3],
    price: 120_000,
    monthlyFoodCost: 4200,
  }),
  species(7, {
    size: 'medium',
    diet: 'carnivore',
    predation: 'hunter',
    swims: true,
    power: 85,
    popularity: 76,
    habitat: habitat(
      10,
      { [LandMaterial.RainforestFloor]: [250, 750] },
      { [Biome.Wetland]: [120, 450] },
      [30, 180],
      2,
    ),
    groupSize: [2, 9],
    barrier: { strength: 115, height: 2, climbProof: true },
    lifespanYears: 15,
    maturityYears: 2,
    gestationMonths: 2,
    litterSize: [2, 5],
    price: 65_000,
    monthlyFoodCost: 2100,
  }),
  species(8, {
    size: 'small',
    diet: 'omnivore',
    predation: 'none',
    swims: false,
    power: 45,
    popularity: 48,
    habitat: habitat(
      6,
      { [LandMaterial.RainforestFloor]: [220, 780] },
      { [Biome.Rainforest]: [140, 520] },
      [20, 180],
      1,
    ),
    groupSize: [1, 6],
    barrier: { strength: 70, height: 2, climbProof: false },
    lifespanYears: 12,
    maturityYears: 1,
    gestationMonths: 2,
    litterSize: [2, 4],
    price: 29_000,
    monthlyFoodCost: 1000,
  }),
  species(9, {
    size: 'medium',
    diet: 'carnivore',
    predation: 'hunter',
    swims: false,
    power: 100,
    popularity: 95,
    habitat: habitat(
      17,
      { [LandMaterial.TundraSnow]: [430, 900] },
      { [Biome.Tundra]: [0, 200] },
      [20, 130],
      5,
    ),
    groupSize: [1, 4],
    barrier: { strength: 145, height: 4, climbProof: true },
    lifespanYears: 19,
    maturityYears: 3,
    gestationMonths: 3,
    litterSize: [1, 3],
    price: 150_000,
    monthlyFoodCost: 3000,
  }),
  species(10, {
    name: 'Common ostrich',
    size: 'medium',
    diet: 'omnivore',
    predation: 'prey',
    swims: false,
    power: 70,
    popularity: 56,
    habitat: habitat(
      11,
      { [LandMaterial.DesertSand]: [280, 780] },
      { [Biome.Desert]: [40, 250] },
      [20, 140],
    ),
    groupSize: [2, 10],
    barrier: { strength: 95, height: 2, climbProof: false },
    compatibleWith: [1, 3, 15],
    lifespanYears: 40,
    maturityYears: 3,
    gestationMonths: 2,
    litterSize: [1, 4],
    price: 43_000,
    monthlyFoodCost: 1500,
  }),
  species(11, {
    name: 'Adélie penguin',
    size: 'small',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    power: 25,
    popularity: 82,
    habitat: habitat(
      5,
      { [LandMaterial.TundraSnow]: [220, 650] },
      { [Biome.Tundra]: [0, 130] },
      [260, 650],
      3,
    ),
    groupSize: [3, 16],
    barrier: { strength: 45, height: 1, climbProof: false },
    lifespanYears: 18,
    maturityYears: 4,
    gestationMonths: 1,
    litterSize: [1, 2],
    price: 41_000,
    monthlyFoodCost: 1550,
  }),
  species(12, {
    size: 'large',
    diet: 'carnivore',
    predation: 'hunter',
    swims: true,
    power: 135,
    popularity: 96,
    habitat: habitat(
      18,
      { [LandMaterial.RainforestFloor]: [400, 880] },
      { [Biome.Rainforest]: [160, 520] },
      [60, 220],
      2,
    ),
    groupSize: [1, 3],
    barrier: { strength: 175, height: 3, climbProof: true },
    lifespanYears: 20,
    maturityYears: 4,
    gestationMonths: 4,
    litterSize: [1, 4],
    price: 165_000,
    monthlyFoodCost: 4100,
  }),
  species(13, {
    size: 'large',
    diet: 'carnivore',
    predation: 'hunter',
    swims: true,
    power: 185,
    popularity: 97,
    habitat: habitat(
      24,
      { [LandMaterial.TundraSnow]: [360, 820] },
      { [Biome.Tundra]: [0, 180] },
      [180, 480],
      3,
    ),
    groupSize: [1, 3],
    barrier: { strength: 215, height: 3, climbProof: true },
    lifespanYears: 28,
    maturityYears: 5,
    gestationMonths: 8,
    litterSize: [1, 3],
    price: 185_000,
    monthlyFoodCost: 4800,
  }),
  species(14, {
    size: 'large',
    diet: 'herbivore',
    predation: 'none',
    swims: true,
    power: 200,
    popularity: 93,
    habitat: habitat(
      22,
      { [LandMaterial.WetlandMud]: [240, 680] },
      { [Biome.Wetland]: [80, 380] },
      [260, 620],
      2,
    ),
    groupSize: [2, 8],
    barrier: { strength: 210, height: 2, climbProof: false },
    compatibleWith: [17],
    lifespanYears: 45,
    maturityYears: 6,
    gestationMonths: 8,
    litterSize: [1, 1],
    price: 155_000,
    monthlyFoodCost: 4600,
  }),
  species(15, {
    size: 'large',
    diet: 'herbivore',
    predation: 'none',
    swims: false,
    power: 220,
    popularity: 94,
    habitat: habitat(
      22,
      { [LandMaterial.SavannaGrass]: [420, 880] },
      { [Biome.Savanna]: [60, 320] },
      [30, 160],
      3,
    ),
    groupSize: [1, 3],
    barrier: { strength: 235, height: 3, climbProof: false },
    compatibleWith: [1, 3, 10],
    lifespanYears: 40,
    maturityYears: 6,
    gestationMonths: 15,
    litterSize: [1, 1],
    price: 175_000,
    monthlyFoodCost: 4400,
  }),
  species(16, {
    size: 'medium',
    diet: 'herbivore',
    predation: 'none',
    swims: false,
    power: 85,
    popularity: 99,
    habitat: habitat(
      14,
      { [LandMaterial.RainforestFloor]: [360, 860] },
      { [Biome.Rainforest]: [220, 620] },
      [40, 180],
      2,
    ),
    groupSize: [1, 4],
    barrier: { strength: 90, height: 2, climbProof: false },
    lifespanYears: 26,
    maturityYears: 5,
    gestationMonths: 5,
    litterSize: [1, 2],
    price: 195_000,
    monthlyFoodCost: 3800,
  }),
  species(17, {
    size: 'small',
    diet: 'omnivore',
    predation: 'prey',
    swims: true,
    power: 20,
    popularity: 78,
    habitat: habitat(
      4,
      { [LandMaterial.WetlandMud]: [160, 560] },
      { [Biome.Wetland]: [60, 320] },
      [260, 680],
      1,
    ),
    groupSize: [4, 20],
    barrier: { strength: 45, height: 1, climbProof: false },
    compatibleWith: [14, 32, 33],
    lifespanYears: 35,
    maturityYears: 3,
    gestationMonths: 1,
    litterSize: [1, 1],
    price: 36_000,
    monthlyFoodCost: 1100,
  }),
  species(18, {
    size: 'large',
    diet: 'herbivore',
    predation: 'none',
    swims: false,
    power: 170,
    popularity: 96,
    habitat: habitat(
      16,
      { [LandMaterial.RainforestFloor]: [440, 900] },
      { [Biome.Rainforest]: [240, 640] },
      [30, 150],
      3,
    ),
    groupSize: [2, 8],
    barrier: { strength: 180, height: 3, climbProof: true },
    lifespanYears: 40,
    maturityYears: 9,
    gestationMonths: 9,
    litterSize: [1, 1],
    price: 180_000,
    monthlyFoodCost: 4200,
  }),
  species(19, {
    size: 'large',
    diet: 'carnivore',
    predation: 'hunter',
    swims: true,
    power: 155,
    popularity: 89,
    habitat: habitat(
      14,
      { [LandMaterial.WetlandMud]: [240, 680] },
      { [Biome.Wetland]: [80, 360] },
      [280, 660],
      2,
    ),
    groupSize: [1, 5],
    barrier: { strength: 175, height: 3, climbProof: true },
    lifespanYears: 55,
    maturityYears: 10,
    gestationMonths: 3,
    litterSize: [2, 5],
    price: 135_000,
    monthlyFoodCost: 3400,
  }),
  // Marine Aquarium species (IDs 20–27).
  species(20, {
    name: 'Bottlenose dolphin',
    size: 'medium',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 2,
    power: 140,
    popularity: 94,
    habitat: marineHabitat(6),
    groupSize: [1, 8],
    barrier: { strength: 180, height: 3, climbProof: true },
    compatibleWith: [21, 22, 23, 24, 25, 26, 27],
    lifespanYears: 40,
    maturityYears: 6,
    gestationMonths: 12,
    litterSize: [1, 1],
    price: 135_000,
    monthlyFoodCost: 3400,
  }),
  species(21, {
    name: 'Orca',
    size: 'large',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 3,
    power: 225,
    popularity: 100,
    habitat: marineHabitat(8),
    groupSize: [1, 6],
    barrier: { strength: 220, height: 4, climbProof: true },
    compatibleWith: [20, 22, 23, 24, 25, 26, 27],
    lifespanYears: 55,
    maturityYears: 10,
    gestationMonths: 17,
    litterSize: [1, 1],
    price: 245_000,
    monthlyFoodCost: 6200,
  }),
  species(22, {
    name: 'Great white shark',
    size: 'large',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 3,
    power: 210,
    popularity: 96,
    habitat: marineHabitat(8),
    groupSize: [1, 5],
    barrier: { strength: 210, height: 4, climbProof: true },
    compatibleWith: [20, 21, 23, 24, 25, 26, 27],
    lifespanYears: 45,
    maturityYears: 12,
    gestationMonths: 11,
    litterSize: [1, 2],
    price: 195_000,
    monthlyFoodCost: 4800,
  }),
  species(23, {
    name: 'Manta ray',
    size: 'large',
    diet: 'omnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 2,
    power: 90,
    popularity: 88,
    habitat: marineHabitat(6),
    groupSize: [1, 8],
    barrier: { strength: 160, height: 3, climbProof: true },
    compatibleWith: [20, 21, 22, 24, 25, 26, 27],
    lifespanYears: 38,
    maturityYears: 8,
    gestationMonths: 12,
    litterSize: [1, 1],
    price: 115_000,
    monthlyFoodCost: 2600,
  }),
  species(24, {
    name: 'Green sea turtle',
    size: 'medium',
    diet: 'herbivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 2,
    power: 75,
    popularity: 89,
    habitat: marineHabitat(5),
    groupSize: [1, 8],
    barrier: { strength: 140, height: 2, climbProof: true },
    compatibleWith: [20, 21, 22, 23, 25, 26, 27],
    lifespanYears: 75,
    maturityYears: 15,
    gestationMonths: 3,
    litterSize: [1, 3],
    price: 88_000,
    monthlyFoodCost: 1800,
  }),
  species(25, {
    name: 'Giant Pacific octopus',
    size: 'medium',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 2,
    power: 95,
    popularity: 92,
    habitat: marineHabitat(5),
    groupSize: [1, 4],
    barrier: { strength: 165, height: 3, climbProof: true },
    compatibleWith: [20, 21, 22, 23, 24, 26, 27],
    lifespanYears: 5,
    maturityYears: 2,
    gestationMonths: 6,
    litterSize: [1, 2],
    price: 110_000,
    monthlyFoodCost: 2400,
  }),
  species(26, {
    name: 'Beluga whale',
    size: 'large',
    diet: 'carnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 3,
    power: 180,
    popularity: 98,
    habitat: marineHabitat(7),
    groupSize: [1, 8],
    barrier: { strength: 200, height: 4, climbProof: true },
    compatibleWith: [20, 21, 22, 23, 24, 25, 27],
    lifespanYears: 45,
    maturityYears: 8,
    gestationMonths: 14,
    litterSize: [1, 1],
    price: 215_000,
    monthlyFoodCost: 5200,
  }),
  species(27, {
    name: 'Tropical coral reef fish school',
    size: 'small',
    diet: 'omnivore',
    predation: 'none',
    swims: true,
    marine: true,
    minDepthLevels: 2,
    power: 20,
    popularity: 85,
    habitat: marineHabitat(3),
    groupSize: [1, 12],
    barrier: { strength: 120, height: 2, climbProof: true },
    compatibleWith: [20, 21, 22, 23, 24, 25, 26],
    lifespanYears: 12,
    maturityYears: 1,
    gestationMonths: 2,
    litterSize: [1, 3],
    price: 42_000,
    monthlyFoodCost: 900,
  }),
  // Aviary exotic bird species (IDs 28–33).
  species(28, {
    size: 'small',
    diet: 'herbivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'flier',
    swims: false,
    power: 28,
    popularity: 88,
    habitat: habitat(
      4,
      { [LandMaterial.RainforestFloor]: [300, 880] },
      { [Biome.Rainforest]: [160, 620] },
      [20, 220],
    ),
    groupSize: [2, 10],
    barrier: { strength: 60, height: 2, climbProof: false },
    compatibleWith: [29, 30, 31, 32, 33],
    lifespanYears: 48,
    maturityYears: 4,
    gestationMonths: 1,
    litterSize: [1, 3],
    price: 48_000,
    monthlyFoodCost: 1100,
  }),
  species(29, {
    size: 'small',
    diet: 'omnivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'flier',
    swims: false,
    power: 24,
    popularity: 85,
    habitat: habitat(
      4,
      { [LandMaterial.RainforestFloor]: [300, 880] },
      { [Biome.Rainforest]: [160, 620] },
      [20, 220],
    ),
    groupSize: [2, 8],
    barrier: { strength: 60, height: 2, climbProof: false },
    compatibleWith: [28, 30, 31, 32, 33],
    lifespanYears: 20,
    maturityYears: 3,
    gestationMonths: 1,
    litterSize: [1, 3],
    price: 44_000,
    monthlyFoodCost: 1050,
  }),
  species(30, {
    size: 'small',
    diet: 'carnivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'flier',
    swims: false,
    power: 42,
    popularity: 91,
    habitat: habitat(
      5,
      { [LandMaterial.TundraSnow]: [320, 900] },
      { [Biome.Tundra]: [0, 260] },
      [20, 180],
      2,
    ),
    groupSize: [1, 4],
    barrier: { strength: 80, height: 2, climbProof: false },
    compatibleWith: [28, 29, 31, 32, 33],
    lifespanYears: 24,
    maturityYears: 2,
    gestationMonths: 1,
    litterSize: [2, 4],
    price: 78_000,
    monthlyFoodCost: 1650,
  }),
  species(31, {
    size: 'medium',
    diet: 'carnivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'flier',
    swims: false,
    power: 68,
    popularity: 95,
    habitat: habitat(
      6,
      { [LandMaterial.Grass]: [260, 900] },
      { [Biome.Tundra]: [60, 360] },
      [40, 260],
      2,
    ),
    groupSize: [1, 4],
    barrier: { strength: 90, height: 3, climbProof: false },
    compatibleWith: [28, 29, 30, 32, 33],
    lifespanYears: 32,
    maturityYears: 5,
    gestationMonths: 1,
    litterSize: [1, 2],
    price: 115_000,
    monthlyFoodCost: 2200,
  }),
  species(32, {
    size: 'small',
    diet: 'omnivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'ground-bird',
    swims: false,
    power: 22,
    popularity: 86,
    habitat: habitat(
      4,
      { [LandMaterial.RainforestFloor]: [240, 860] },
      { [Biome.Rainforest]: [100, 520] },
      [20, 180],
    ),
    groupSize: [2, 10],
    barrier: { strength: 45, height: 2, climbProof: false },
    compatibleWith: [17, 28, 29, 30, 31, 33],
    lifespanYears: 20,
    maturityYears: 2,
    gestationMonths: 1,
    litterSize: [2, 4],
    price: 38_000,
    monthlyFoodCost: 950,
  }),
  species(33, {
    size: 'medium',
    diet: 'omnivore',
    predation: 'none',
    walkThroughSafe: true,
    avian: 'ground-bird',
    swims: true,
    power: 32,
    popularity: 84,
    habitat: habitat(
      5,
      { [LandMaterial.WetlandMud]: [200, 680] },
      { [Biome.Wetland]: [80, 420] },
      [160, 540],
    ),
    groupSize: [2, 10],
    barrier: { strength: 50, height: 2, climbProof: false },
    compatibleWith: [17, 28, 29, 30, 31, 32],
    lifespanYears: 26,
    maturityYears: 3,
    gestationMonths: 1,
    litterSize: [1, 3],
    price: 42_000,
    monthlyFoodCost: 1000,
  }),
];

export const SPECIES_BY_ID: Readonly<Partial<Record<number, SpeciesDef>>> = Object.fromEntries(
  SPECIES_CATALOG.map((entry) => [entry.id, entry]),
);
