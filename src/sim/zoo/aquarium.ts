import type { World } from '../core/world';
import { isSceneryAnchor, SceneryItem } from '../map/scenery';
import { ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { barrierDefinition, isWatertightBarrierData } from './barriers';
import { SPECIES_BY_ID } from './species';

export type AquariumFiltrationStatus = 'optimal' | 'needs-service' | 'unfiltered' | 'low';

export interface AquariumMetrics {
  readonly waterTiles: number;
  readonly maxDepthLevels: number;
  readonly avgDepthLevels: number;
  readonly waterVolume: number;
  readonly clarity: number;
  readonly filterCount: number;
  readonly filterMaintenance: number;
  readonly filtrationStatus: AquariumFiltrationStatus;
  readonly hasAquariumGlass: boolean;
}

export const AQUARIUM_CLARITY_INTERVAL = 64;
export const AQUARIUM_CLEAR_THRESHOLD = 80;
export const AQUARIUM_MURKY_THRESHOLD = 50;
export const AQUARIUM_SERVICE_MAINTENANCE_THRESHOLD = 82;
export const AQUARIUM_SERVICE_CLARITY_THRESHOLD = 88;
const MIN_UNFILTERED_CLARITY = 12;

/** True when an intact Aquarium Glass wall sits on `(tile, edge)` or its opposite neighbor edge. */
export function edgeHasAquariumGlass(map: TileMap, tile: number, edge: number): boolean {
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.Wall &&
      (map.elFlags[e] & 3) === edge &&
      isWatertightBarrierData(map.elData[e]!)
    )
      return true;
  }
  const neighbor = map.neighbor(tile, edge);
  if (neighbor < 0) return false;
  const opp = edge ^ 2;
  for (let e = map.firstElement(neighbor); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.Wall &&
      (map.elFlags[e] & 3) === opp &&
      isWatertightBarrierData(map.elData[e]!)
    )
      return true;
  }
  return false;
}

/**
 * True when an intact watertight Aquarium Glass wall between `tile` and its neighbor in `edge`
 * holds back water up to `level` (so deep water fills the tank without spilling onto lower paths).
 */
export function edgeHoldsWater(map: TileMap, tile: number, edge: number, level: number): boolean {
  const check = (owner: number, dir: number): boolean => {
    for (let e = map.firstElement(owner); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] !== ElementType.Wall || (map.elFlags[e] & 3) !== dir) continue;
      if (!isWatertightBarrierData(map.elData[e]!)) continue;
      if (map.elClear[e]! >= level) return true;
    }
    return false;
  };
  if (check(tile, edge)) return true;
  const neighbor = map.neighbor(tile, edge);
  return neighbor >= 0 && check(neighbor, edge ^ 2);
}

/** True when a tile hosts a placed Aquarium Water Filter unit. */
export function tileHasWaterFilter(map: TileMap, tile: number): boolean {
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      isSceneryAnchor(map.elType[e]!, map.elFlags[e]!) &&
      map.elData[e] === SceneryItem.WaterFilter
    )
      return true;
  }
  return false;
}

/**
 * Finds all Water Filter tiles attached to an exhibit (either inside the exhibit or orthogonally /
 * diagonally adjacent within 1 tile of any exhibit tile).
 */
export function exhibitWaterFilterTiles(world: World, exhibitId: number): number[] {
  const tiles = world.exhibits.tiles?.(exhibitId);
  if (!tiles || tiles.length === 0) return [];
  const { map } = world;
  const width = map.width;
  const height = map.height;
  const found = new Set<number>();
  for (const tile of tiles) {
    const x = tile % width;
    const y = (tile / width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const candidate = ny * width + nx;
        if (found.has(candidate)) continue;
        if (tileHasWaterFilter(map, candidate)) found.add(candidate);
      }
    }
  }
  return [...found].sort((a, b) => a - b);
}

/** Collects live aquarium tank geometry, filtration, and clarity metrics for an exhibit. */
export function collectAquariumMetrics(
  world: World,
  exhibitId: number,
): AquariumMetrics | undefined {
  const tiles = world.exhibits.tiles?.(exhibitId);
  if (!tiles || tiles.length === 0) return undefined;
  const { map, exhibits } = world;
  let waterTiles = 0;
  let maxDepthLevels = 0;
  let waterVolume = 0;
  let hasAquariumGlass = false;
  for (const tile of tiles) {
    const depth = map.waterLevel[tile]! - map.heights[tile]!;
    if (depth > 0) {
      waterTiles++;
      waterVolume += depth;
      if (depth > maxDepthLevels) maxDepthLevels = depth;
    }
    if (!hasAquariumGlass) {
      for (let dir = 0; dir < 4; dir++) {
        const outside = map.neighbor(tile, dir);
        if (outside >= 0 && exhibits.exhibitOf(outside) === exhibitId) continue;
        if (edgeHasAquariumGlass(map, tile, dir)) {
          hasAquariumGlass = true;
          break;
        }
      }
    }
  }
  let hasMarineResidents = false;
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] === exhibitId && SPECIES_BY_ID[cols.species[slot]]?.marine) {
      hasMarineResidents = true;
      break;
    }
  }
  const mostlyWater = waterTiles > 0 && waterTiles * 2 >= tiles.length;
  if (!hasAquariumGlass && !hasMarineResidents && !mostlyWater) return undefined;
  const filters = exhibitWaterFilterTiles(world, exhibitId);
  const metadata = world.exhibitMetadata.get(exhibitId);
  const clarity = clampPct(metadata?.waterClarity ?? 100);
  const filterMaintenance = clampPct(metadata?.filterMaintenance ?? 100);
  let filtrationStatus: AquariumFiltrationStatus;
  if (filters.length === 0) {
    filtrationStatus = 'unfiltered';
  } else if (filterMaintenance <= 40) {
    filtrationStatus = 'needs-service';
  } else if (clarity < AQUARIUM_CLEAR_THRESHOLD) {
    filtrationStatus = 'low';
  } else {
    filtrationStatus = 'optimal';
  }
  return {
    waterTiles,
    maxDepthLevels,
    avgDepthLevels: waterTiles > 0 ? Math.round((waterVolume / waterTiles) * 10) / 10 : 0,
    waterVolume,
    clarity,
    filterCount: filters.length,
    filterMaintenance,
    filtrationStatus,
    hasAquariumGlass,
  };
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Returns the current clarity (0..100) for an exhibit, defaulting to 100 when unset. */
export function exhibitWaterClarity(world: World, exhibitId: number): number {
  return clampPct(world.exhibitMetadata.get(exhibitId)?.waterClarity ?? 100);
}

/**
 * Updates water clarity and filter maintenance for all aquarium exhibits on a fixed cadence.
 * Crystal-clear with an active, maintained Water Filter; turns visibly murky when unfiltered
 * or neglected.
 */
export function updateAquariumClarity(world: World): void {
  if (!world.scenario.zoo?.enabled || world.exhibitMetadata.size === 0) return;
  if (world.tick % AQUARIUM_CLARITY_INTERVAL !== 0) return;
  const marineCounts = new Map<number, number>();
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    const exhibitId = cols.exhibit[slot]!;
    if (!exhibitId) continue;
    if (SPECIES_BY_ID[cols.species[slot]]?.marine) {
      marineCounts.set(exhibitId, (marineCounts.get(exhibitId) ?? 0) + 1);
    }
  }
  for (const [exhibitId, metadata] of world.exhibitMetadata) {
    const metrics = collectAquariumMetrics(world, exhibitId);
    if (!metrics || metrics.waterTiles === 0) continue;
    const residents = marineCounts.get(exhibitId) ?? 0;
    const clarity = metadata.waterClarity ?? 100;
    const maintenance = metadata.filterMaintenance ?? 100;
    if (metrics.filterCount > 0) {
      // Filters slowly accumulate bio-load when housing marine animals; keepers backwash them.
      const wearTick = world.tick % (AQUARIUM_CLARITY_INTERVAL * 4) === 0;
      const wear = wearTick && residents > 0 ? Math.max(1, Math.ceil(residents / 2)) : 0;
      const nextMaint = clampPct(maintenance - wear);
      const targetClarity = nextMaint > 40 ? 100 : 45 + Math.floor((nextMaint * 55) / 40);
      const recovery = Math.min(8, 3 + metrics.filterCount * 2);
      const nextClarity =
        clarity < targetClarity
          ? Math.min(targetClarity, clarity + recovery)
          : clarity > targetClarity
            ? Math.max(targetClarity, clarity - 2)
            : clarity;
      metadata.filterMaintenance = nextMaint;
      metadata.waterClarity = clampPct(nextClarity);
    } else {
      // Unfiltered tanks degrade smoothly toward murky algae-teal water.
      const drop = 2 + Math.min(4, residents);
      metadata.waterClarity = Math.max(MIN_UNFILTERED_CLARITY, clampPct(clarity - drop));
      if (metadata.filterMaintenance === undefined) metadata.filterMaintenance = 100;
    }
  }
}

/**
 * Walkable regular footpath tiles from which a Zookeeper / Aquarist can service an aquarium
 * tank's Water Filter, feed its marine animals, and perform health checks without entering deep
 * water.
 */
export function aquariumServicePathTiles(world: World, exhibitId: number): number[] {
  const { map, exhibits } = world;
  const width = map.width;
  const height = map.height;
  const pathTiles = new Set<number>();
  const addWalkableNeighbors = (centerTile: number) => {
    const x = centerTile % width;
    const y = (centerTile / width) | 0;
    for (let dir = 0; dir < 4; dir++) {
      const nbr = map.neighbor(centerTile, dir);
      if (nbr < 0 || !map.isWalkable(nbr) || map.isQueue(nbr)) continue;
      if (exhibits.exhibitOf(nbr) === exhibitId) continue;
      pathTiles.add(nbr);
    }
    if (map.isWalkable(centerTile) && !map.isQueue(centerTile)) pathTiles.add(centerTile);
    // Also check diagonals of a filter so corner-placed filters beside a walkway are always reachable.
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const diag = ny * width + nx;
      if (map.isWalkable(diag) && !map.isQueue(diag) && exhibits.exhibitOf(diag) !== exhibitId) {
        pathTiles.add(diag);
      }
    }
  };
  const filters = exhibitWaterFilterTiles(world, exhibitId);
  for (const fTile of filters) addWalkableNeighbors(fTile);
  if (pathTiles.size === 0) {
    // Allow feeding/health check from any path tile right alongside the tank perimeter.
    for (const tile of exhibits.tiles?.(exhibitId) ?? []) {
      for (let dir = 0; dir < 4; dir++) {
        const nbr = map.neighbor(tile, dir);
        if (
          nbr >= 0 &&
          exhibits.exhibitOf(nbr) !== exhibitId &&
          map.isWalkable(nbr) &&
          !map.isQueue(nbr)
        ) {
          pathTiles.add(nbr);
        }
      }
    }
  }
  return [...pathTiles].sort((a, b) => a - b);
}

/**
 * When a watertight Aquarium Glass wall holding elevated water is demolished, drains any connected
 * water sheet that now spills over lower uncontained edges so floating water slabs are never left
 * behind.
 */
export function drainUncontainedTankWater(world: World, seedTiles: Iterable<number>): void {
  const m = world.map;
  const visited = new Uint8Array(m.width * m.height);
  for (const seed of seedTiles) {
    if (seed < 0 || seed >= visited.length || visited[seed]) continue;
    const level = m.waterLevel[seed]!;
    if (level <= m.heights[seed]!) continue;
    const body: number[] = [seed];
    visited[seed] = 1;
    let spills = false;
    for (let head = 0; head < body.length; head++) {
      const t = body[head]!;
      for (let dir = 0; dir < 4; dir++) {
        const o = m.neighbor(t, dir);
        if (o < 0) {
          spills = true;
          continue;
        }
        if (edgeHoldsWater(m, t, dir, level)) continue;
        if (m.heights[o]! >= level) continue;
        if (m.waterLevel[o]! === level && m.waterLevel[o]! > m.heights[o]!) {
          if (!visited[o]) {
            visited[o] = 1;
            body.push(o);
          }
        } else if (m.waterLevel[o]! < level) {
          spills = true;
        }
      }
    }
    if (!spills) continue;
    // Lower the uncontained body to the highest level still bounded by terrain/walls (or drain dry).
    let target = level - 1;
    while (target > 0) {
      let contained = true;
      for (const t of body) {
        if (m.heights[t]! >= target) continue;
        for (let dir = 0; dir < 4; dir++) {
          const o = m.neighbor(t, dir);
          if (o < 0) {
            contained = false;
            break;
          }
          if (edgeHoldsWater(m, t, dir, target)) continue;
          if (m.heights[o]! >= target) continue;
          if (visited[o] || (m.waterLevel[o]! >= target && m.waterLevel[o]! > m.heights[o]!))
            continue;
          contained = false;
          break;
        }
        if (!contained) break;
      }
      if (contained) break;
      target--;
    }
    for (const t of body) {
      const next = target > m.heights[t]! ? target : 0;
      if (m.waterLevel[t] !== next) {
        m.waterLevel[t] = next;
        m.refreshTileSurface(t);
      }
    }
  }
}

/** True when a wall element at `(tile, edge)` is a watertight barrier. */
export function isWatertightWallElement(map: TileMap, element: number): boolean {
  return (
    map.elType[element] === ElementType.Wall &&
    barrierDefinition(map.elData[element]!)?.watertight === true
  );
}
