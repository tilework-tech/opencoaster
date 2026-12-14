import { isSceneryAnchor, SCENERY_BY_ID, sceneryObjectCells } from '../map/scenery';
import { terrainMaterial } from '../map/styles';
import { ElementType, type TileMap } from '../map/tile-map';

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

/**
 * Membership IDs in anchor-first footprint order. Outside land (0) has no claim.
 * Equal shares go to the anchor, or the first enclosed cell if the anchor is outside.
 */
export function shelterExhibit(owners: readonly number[]): number {
  let winner = 0;
  let largest = 0;
  for (const id of owners) {
    if (!id) continue;
    let count = 0;
    for (const other of owners) if (other === id) count++;
    if (count > largest) {
      winner = id;
      largest = count;
    }
  }
  return winner;
}

/** Collects a current histogram from the unique tile indices owned by the exhibit index. */
export function collectHabitatComposition(
  map: TileMap,
  tiles: Iterable<number>,
  membership?: Uint16Array,
): HabitatComposition {
  const terrain: Record<number, number> = {};
  const foliage: Record<number, number> = {};
  let area = 0;
  let water = 0;
  let rocks = 0;
  let shelterCapacity = 0;
  let shelters: Set<number> | undefined;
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
      const type = map.elType[e];
      if (type !== ElementType.LargeScenery && type !== ElementType.SmallScenery) continue;
      const scenery = SCENERY_BY_ID[map.elData[e]!];
      if (scenery?.habitat !== 'shelter' && !isSceneryAnchor(type, map.elFlags[e])) continue;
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
          if (type === ElementType.LargeScenery) {
            const cells = sceneryObjectCells(map, tile, e);
            const anchor = cells[0]?.[1];
            if (anchor === undefined || shelters?.has(anchor)) break;
            (shelters ??= new Set()).add(anchor);
            if (
              membership &&
              shelterExhibit(cells.map(([t]) => membership[t])) !== membership[tile]
            )
              break;
          }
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
const MAX_ENRICHMENT_BONUS = 100;

function perMille(count: number, total: number): number {
  return total === 0 ? 0 : Math.min(FULL_SCORE, Math.floor((count * FULL_SCORE) / total));
}

function scoreBand(
  kind: BandFactor['kind'],
  count: number,
  area: number,
  target: HabitatBand,
  factors: HabitatFactor[] | undefined,
  id?: number,
): number {
  const current = perMille(count, area);
  const [min, max] = target;
  const score = FULL_SCORE - Math.max(0, min - current, current - max);
  if (factors) factors.push({ kind, ...(id === undefined ? {} : { id }), current, target, score });
  return score;
}

function scoreMinimum(
  kind: MinimumFactor['kind'],
  current: number,
  target: number,
  factors: HabitatFactor[] | undefined,
): number {
  const score = target === 0 ? FULL_SCORE : perMille(current, target);
  if (factors) factors.push({ kind, current, target: [target, null], score });
  return score;
}

function evaluateHabitat(
  composition: HabitatComposition,
  requirements: HabitatRequirements,
  animalCount: number,
  tilesRequired?: number,
  factors?: HabitatFactor[],
): number {
  const { area, terrain, water, foliage, rocks, shelterCapacity } = composition;
  let total = 0;
  let count = 0;
  for (const key in requirements.terrain) {
    const id = Number(key);
    const target = requirements.terrain[id];
    if (!target) continue;
    total += scoreBand('terrain', terrain[id] ?? 0, area, target, factors, id);
    count++;
  }
  if (requirements.water) {
    total += scoreBand('water', water, area, requirements.water, factors);
    count++;
  }
  for (const key in requirements.foliage) {
    const id = Number(key);
    const target = requirements.foliage[id];
    if (!target) continue;
    total += scoreBand('foliage', foliage[id] ?? 0, area, target, factors, id);
    count++;
  }

  // A vacant exhibit can be previewed against the needs of its first animal.
  const population = Math.max(1, animalCount);
  if (requirements.rocksMin !== undefined) {
    total += scoreMinimum('rocks', rocks, requirements.rocksMin, factors);
    count++;
  }
  if (requirements.shelterPerAnimal !== undefined) {
    total += scoreMinimum(
      'shelter',
      shelterCapacity,
      requirements.shelterPerAnimal * population,
      factors,
    );
    count++;
  }
  total += scoreMinimum(
    'area',
    area,
    tilesRequired ?? requirements.tilesPerAnimal * population,
    factors,
  );
  if (area === 0) return 0;
  const bonus = Math.floor(
    (Math.min(composition.enrichment, population) * MAX_ENRICHMENT_BONUS) / population,
  );
  return Math.min(FULL_SCORE, Math.floor(total / (count + 1)) + bonus);
}

/** Bands have equal weight. Absolute minimums score the fraction of their target that is met. */
export function scoreHabitat(
  composition: HabitatComposition,
  requirements: HabitatRequirements,
  animalCount: number,
  tilesRequired?: number,
): HabitatSuitability {
  const factors: HabitatFactor[] = [];
  const score = evaluateHabitat(composition, requirements, animalCount, tilesRequired, factors);
  return { score, factors };
}

/** Gameplay can score the current habitat without building preview rows. */
export function scoreHabitatValue(
  composition: HabitatComposition,
  requirements: HabitatRequirements,
  animalCount: number,
  tilesRequired?: number,
): number {
  return evaluateHabitat(composition, requirements, animalCount, tilesRequired);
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
