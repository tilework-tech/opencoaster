import { Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { SceneryItem } from '../map/scenery/definitions';
import { ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { AnimalPoseState } from './animal-presentation';
import { MIN_EXHIBIT_TILES } from './exhibits';
import type { SpeciesDef } from './species';

/** Minimum fraction of exhibit tiles covered by overhead Aviary Mesh Canopy to contain flying birds. */
export const AVIARY_CANOPY_MIN_COVERAGE = 0.75;

/** Default perch branch height (in Z levels above terrain) atop an Aviary Perch Tree. */
export const AVIARY_PERCH_Z_LEVELS = 1.45;

export interface AviaryCoverage {
  readonly covered: number;
  readonly total: number;
  readonly coveragePct: number;
  readonly roofed: boolean;
}

/** True when `tile` has an overhead Aviary Mesh Canopy roof panel clearing footpaths and animals. */
export function tileHasAviaryCanopy(map: TileMap, tile: number): boolean {
  if (tile < 0 || tile >= map.heights.length) return false;
  const minBase = map.heights[tile]! + (map.slope[tile]! !== 0 ? 1 : 0) + 2;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elData[e] === SceneryItem.AviaryMeshCanopy &&
      map.elBase[e]! >= minBase
    ) {
      return true;
    }
  }
  return false;
}

/** True when `tile` hosts a ground-level Aviary Perch Tree enrichment prop. */
export function tileHasAviaryPerch(map: TileMap, tile: number): boolean {
  if (tile < 0 || tile >= map.heights.length) return false;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elData[e] === SceneryItem.AviaryPerchTree
    ) {
      return true;
    }
  }
  return false;
}

/** Computes how much of an exhibit is covered by overhead Aviary Mesh Canopy roofs. */
export function exhibitAviaryCoverage(map: TileMap, tiles: readonly number[]): AviaryCoverage {
  const total = tiles.length;
  if (total === 0) return { covered: 0, total: 0, coveragePct: 0, roofed: false };
  let covered = 0;
  for (let i = 0; i < total; i++) {
    if (tileHasAviaryCanopy(map, tiles[i]!)) covered++;
  }
  const coveragePct = Math.round((covered * 100) / total);
  const roofed = covered >= MIN_EXHIBIT_TILES && covered / total >= AVIARY_CANOPY_MIN_COVERAGE;
  return { covered, total, coveragePct, roofed };
}

/** True when `exhibit` is an enclosed exhibit with sufficient Aviary Mesh Canopy overhead. */
export function exhibitIsAviaryRoofed(world: World, exhibit: number): boolean {
  if (exhibit <= 0) return false;
  const tiles = world.exhibits.tiles?.(exhibit);
  if (!tiles || tiles.length === 0) return false;
  return exhibitAviaryCoverage(world.map, tiles).roofed;
}

/** Finds an open dry outside tile bordering `exhibit` where an unroofed flying bird can fly out. */
export function findUnroofedEscapeTile(world: World, exhibit: number): number {
  const tiles = world.exhibits.tiles?.(exhibit);
  if (!tiles || tiles.length === 0) return -1;
  const { map, exhibits } = world;
  for (const tile of tiles) {
    for (let edge = 0; edge < 4; edge++) {
      const outside = map.neighbor(tile, edge);
      if (outside < 0 || exhibits.exhibitOf(outside) !== 0) continue;
      if (map.waterLevel[outside]! > map.heights[outside]!) continue;
      return outside;
    }
  }
  return -1;
}

/**
 * Computes deterministic vertical altitude offset (in sub-level Z units above terrain)
 * for avian species without adding any persisted columns (zero save schema bump).
 */
export function aviaryAltitudeOffset(
  world: World,
  slot: number,
  tile: number,
  species: SpeciesDef,
): number {
  if (!species.avian) return 0;
  const { cols, slotToId } = world.animals;
  const state = cols.state[slot]!;
  const id = slotToId[slot]!;
  const onPerch = tileHasAviaryPerch(world.map, tile);

  if (species.avian === 'flier') {
    // Perched high on Aviary Perch Tree branches when idle, preening/playing, or roosting.
    if (
      onPerch &&
      (state === AnimalPoseState.Idle ||
        state === AnimalPoseState.Playing ||
        state === AnimalPoseState.Sleeping)
    ) {
      return Math.round(AVIARY_PERCH_Z_LEVELS * Z_STEP);
    }
    // Graceful soaring/flapping flight arcs above exhibit floor & footpaths while moving/swooping.
    if (state === AnimalPoseState.Walking || state === AnimalPoseState.Stalking) {
      const phase = ((world.tick + id * 37) % 160) / 160;
      // Smooth sine-arch flight profile peaking ~1.35..2.15 levels above ground (right beneath +3 canopy).
      const arc = Math.sin(phase * Math.PI);
      const cruiseBase = state === AnimalPoseState.Stalking ? 1.55 : 1.25;
      const altitudeLevels = cruiseBase + arc * 0.85;
      return Math.round(altitudeLevels * Z_STEP);
    }
    // Playful short hover-flutter off the ground when celebrating.
    if (state === AnimalPoseState.Playing) {
      const hop = Math.abs(Math.sin(((world.tick + id * 19) % 32) * (Math.PI / 32)));
      return Math.round((0.35 + hop * 0.55) * Z_STEP);
    }
    return 0;
  }

  // Ground-displaying birds (Indian Peafowl, Crowned Crane): gentle dance flutter-hops in Play pose.
  if (state === AnimalPoseState.Playing && species.spriteKey === 'crowned-crane') {
    const hop = Math.max(0, Math.sin(((world.tick + id * 23) % 24) * (Math.PI / 24)));
    return Math.round(hop * 0.45 * Z_STEP);
  }
  return 0;
}
