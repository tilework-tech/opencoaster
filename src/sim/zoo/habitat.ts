import { isSceneryAnchor, SCENERY_BY_ID } from '../map/scenery';
import { terrainMaterial } from '../map/styles';
import type { TileMap } from '../map/tile-map';

export { Biome } from './biomes';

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

/** Collects a current histogram from the unique tile indices owned by the exhibit index. */
export function collectHabitatComposition(
  map: TileMap,
  tiles: Iterable<number>,
): HabitatComposition {
  const terrain: Record<number, number> = {};
  const foliage: Record<number, number> = {};
  let area = 0;
  let water = 0;
  let rocks = 0;
  let shelterCapacity = 0;
  let enrichment = 0;
  let minElevation = Infinity;
  let maxElevation = 0;
  for (const tile of tiles) {
    area++;
    const material = terrainMaterial(map.terrain[tile]!).id;
    terrain[material] = (terrain[material] ?? 0) + 1;
    const base = map.heights[tile]!;
    if (map.waterLevel[tile]! > base) water++;
    minElevation = Math.min(minElevation, base);
    maxElevation = Math.max(maxElevation, base + Number(map.slope[tile] !== 0));

    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (!isSceneryAnchor(map.elType[e]!, map.elFlags[e]!)) continue;
      const scenery = SCENERY_BY_ID[map.elData[e]!];
      switch (scenery?.habitat) {
        case 'foliage':
          for (
            let bits = (scenery.biome ?? 0) >>> 0;
            bits !== 0;
            bits = (bits & (bits - 1)) >>> 0
          ) {
            const biome = (bits & -bits) >>> 0;
            foliage[biome] = (foliage[biome] ?? 0) + 1;
          }
          break;
        case 'rock':
          rocks++;
          break;
        case 'shelter':
          shelterCapacity += scenery.shelterCapacity ?? 0;
          break;
        case 'enrichment':
          enrichment++;
          break;
      }
    }
  }
  return {
    area,
    terrain,
    water,
    foliage,
    rocks,
    shelterCapacity,
    enrichment,
    minElevation: area ? minElevation : 0,
    maxElevation,
  };
}

type BandFactor = {
  readonly kind: 'terrain' | 'water' | 'foliage';
  readonly id?: number;
  readonly current: number;
  readonly target: HabitatBand;
  readonly score: number;
};

type MinimumFactor = {
  readonly kind: 'rocks' | 'shelter' | 'area';
  readonly current: number;
  readonly target: readonly [min: number, max: null];
  readonly score: number;
};

export type HabitatFactor = BandFactor | MinimumFactor;

export interface HabitatSuitability {
  readonly score: number;
  readonly factors: readonly HabitatFactor[];
}

const FULL_SCORE = 1000;

function perMille(count: number, total: number): number {
  return total === 0 ? 0 : Math.min(FULL_SCORE, Math.floor((count * FULL_SCORE) / total));
}

/** Bands have equal weight. Absolute minimums score the fraction of their target that is met. */
export function scoreHabitat(
  composition: HabitatComposition,
  requirements: HabitatRequirements,
  animalCount: number,
): HabitatSuitability {
  const { area, terrain, water, foliage, rocks, shelterCapacity } = composition;
  const factors: HabitatFactor[] = [];
  const band = (kind: BandFactor['kind'], count: number, target: HabitatBand, id?: number) => {
    const current = perMille(count, area);
    const [min, max] = target;
    factors.push({
      kind,
      ...(id === undefined ? {} : { id }),
      current,
      target,
      score: FULL_SCORE - Math.max(0, min - current, current - max),
    });
  };
  const minimum = (kind: MinimumFactor['kind'], current: number, target: number) => {
    factors.push({
      kind,
      current,
      target: [target, null],
      score: target === 0 ? FULL_SCORE : perMille(current, target),
    });
  };
  for (const [key, target] of Object.entries(requirements.terrain ?? {}))
    if (target) band('terrain', terrain[Number(key)] ?? 0, target, Number(key));
  if (requirements.water) band('water', water, requirements.water);
  for (const [key, target] of Object.entries(requirements.foliage ?? {}))
    if (target) band('foliage', foliage[Number(key)] ?? 0, target, Number(key));

  // An empty exhibit can be previewed against the needs of its first animal.
  const population = Math.max(1, animalCount);
  if (requirements.rocksMin !== undefined) minimum('rocks', rocks, requirements.rocksMin);
  if (requirements.shelterPerAnimal !== undefined)
    minimum('shelter', shelterCapacity, requirements.shelterPerAnimal * population);
  minimum('area', area, requirements.tilesPerAnimal * population);

  const total = factors.reduce((sum, factor) => sum + factor.score, 0);
  return { score: area === 0 ? 0 : Math.floor(total / factors.length), factors };
}

export const HABITAT_REBUILD_TICKS = 40;

interface CompositionCacheEntry {
  revision: number;
  region: readonly number[];
  rebuilt: number;
  composition: HabitatComposition;
  scores: WeakMap<HabitatRequirements, { animalCount: number; suitability: HabitatSuitability }>;
}

/** Derived preview data. Gameplay can collect current state directly on its tick schedule. */
export class HabitatCache {
  private readonly exhibits = new Map<number, CompositionCacheEntry>();

  private map?: TileMap;

  private entry(
    map: TileMap,
    id: number,
    region: readonly number[],
    tick: number,
  ): CompositionCacheEntry {
    if (map !== this.map) {
      this.exhibits.clear();
      this.map = map;
    }
    const prior = this.exhibits.get(id);
    if (
      prior &&
      prior.region === region &&
      (map.revision === prior.revision || tick - prior.rebuilt < HABITAT_REBUILD_TICKS)
    )
      return prior;
    const next = {
      revision: map.revision,
      region,
      rebuilt: tick,
      composition: collectHabitatComposition(map, region),
      scores: new WeakMap(),
    };
    this.exhibits.set(id, next);
    return next;
  }

  composition(
    map: TileMap,
    id: number,
    region: readonly number[],
    tick: number,
  ): HabitatComposition {
    return this.entry(map, id, region, tick).composition;
  }

  suitability(
    map: TileMap,
    id: number,
    region: readonly number[],
    tick: number,
    requirements: HabitatRequirements,
    animalCount: number,
  ): HabitatSuitability {
    const entry = this.entry(map, id, region, tick);
    const prior = entry.scores.get(requirements);
    if (prior?.animalCount === animalCount) return prior.suitability;
    const suitability = scoreHabitat(entry.composition, requirements, animalCount);
    entry.scores.set(requirements, { animalCount, suitability });
    return suitability;
  }

  delete(id: number): void {
    this.exhibits.delete(id);
  }
}
