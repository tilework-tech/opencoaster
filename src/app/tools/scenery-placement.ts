import type { MapData } from '../../render/renderer';
import { Z_STEP } from '../../sim/core/constants';
import { PATH_CLEARANCE } from '../../sim/map/paths';
import { RIDE_CLEARANCE_WORLD } from '../../sim/map/occupancy-constants';
import {
  SCENERY_BY_ID,
  SceneryItem,
  sceneryFootprint,
  sceneryTileSupportLevel,
} from '../../sim/map/scenery';
import { DIR_DX, DIR_DY, MAX_ELEMENT_BASE, PathFlag } from '../../sim/map/tile-map';
import { rideFootprintContains } from '../../sim/rides/ride-footprint';
import { RIDE_CATALOG, type RideType } from '../../sim/rides/ride-types';
import { barrierDefinition } from '../../sim/zoo/barriers';
import { RIDE_INFO_STRIDE, RideInfo, SNAPSHOT_STRIDE, type Snapshot } from '../../worker/snapshot';

/**
 * Resolves placement & ghost-preview rotation for scenery.
 * Aquarium Bleachers and Marine Show Podiums automatically orient to face an adjacent
 * water-filled Aquarium tank, while still honouring manual Z/R rotation offsets!
 */
export function resolveSceneryRotation(
  map: MapData | null,
  x: number,
  y: number,
  item: SceneryItem,
  manualRotation: number,
): number {
  const manual = ((manualRotation % 4) + 4) % 4;
  if (!map || (item !== SceneryItem.AquariumBleachers && item !== SceneryItem.MarineShowPodium)) {
    return manual;
  }
  for (let dir = 0; dir < 4; dir++) {
    const nx = x + DIR_DX[dir]!;
    const ny = y + DIR_DY[dir]!;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const nbr = ny * map.width + nx;
    if ((map.waterLevel?.[nbr] ?? 0) > (map.heights[nbr] ?? 0)) {
      return (dir + manual) & 3;
    }
  }
  return manual;
}

/** Support ground level across an item's full footprint on `map`. */
export function scenerySupportBase(
  map: MapData,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
): number {
  const definition = SCENERY_BY_ID[item];
  if (!definition) return map.heights[y * map.width + x] ?? 0;
  let base = 0;
  for (const [dx, dy] of sceneryFootprint(definition, rotation)) {
    const column = x + dx;
    const row = y + dy;
    if (column < 0 || row < 0 || column >= map.width || row >= map.height) continue;
    const tile = row * map.width + column;
    base = Math.max(
      base,
      sceneryTileSupportLevel(definition, map.heights[tile] ?? 0, map.slope[tile] ?? 0, rotation),
    );
  }
  return base;
}

function wallElementClearance(
  map: MapData,
  x: number,
  y: number,
  base: number,
  edge: number,
  rawId: number,
): number | null {
  if (rawId < 0) {
    const def = barrierDefinition(-1 - rawId);
    if (!def) return null;
    const tile = y * map.width + x;
    const slope = map.slope[tile] ?? 0;
    const first = (edge + 1) & 3;
    const second = (edge + 2) & 3;
    const edgeSloped = (slope & ((1 << first) | (1 << second))) !== 0;
    const ground = map.heights[tile] ?? 0;
    const topBase = base === ground && edgeSloped ? base + 1 : base;
    return topBase + Math.max(1, def.height);
  }
  const def = SCENERY_BY_ID[rawId as SceneryItem];
  if (!def?.edgeWall) return null;
  return base + Math.max(1, def.height);
}

/**
 * Finds the exact top (`max elClear`) of any existing wall stack on `(x, y)` edge `edge`,
 * checking both `(x, y, edge)` and the adjacent neighbor tile's shared opposite edge `(edge ^ 2)`.
 * Returns `null` when no wall exists on that edge.
 */
export function autoStackWallBase(
  map: MapData | null,
  x: number,
  y: number,
  edge: number,
): number | null {
  if (!map || !map.sceneryElements) return null;
  const rows = map.sceneryElements;
  const count = Math.min(map.sceneryCount ?? 0, Math.floor(rows.length / 5));
  if (count === 0) return null;
  const dir = edge & 3;
  const opp = dir ^ 2;
  const nx = x + DIR_DX[dir]!;
  const ny = y + DIR_DY[dir]!;
  let maxClear = -1;
  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const sx = rows[o]!;
    const sy = rows[o + 1]!;
    const sEdge = rows[o + 3]! & 3;
    if ((sx === x && sy === y && sEdge === dir) || (sx === nx && sy === ny && sEdge === opp)) {
      const clear = wallElementClearance(map, sx, sy, rows[o + 2]!, sEdge, rows[o + 4]!);
      if (clear !== null && clear > maxClear) maxClear = clear;
    }
  }
  return maxClear >= 0 ? Math.min(MAX_ELEMENT_BASE, maxClear) : null;
}

/**
 * Finds the exact top (`max elClear`) of all walls framing tile `(x, y)` (both walls placed on
 * `(x, y)` and neighbor-tile walls on shared borders), plus any footpath or stall/facility
 * clearance beneath `(x, y)` so roofs snap effortlessly onto walled buildings, covered walkways,
 * and stalls with zero false Blocked collisions.
 */
export function autoSnapRoofBase(
  map: MapData | null,
  x: number,
  y: number,
  item: SceneryItem,
  snapshot?: Snapshot | null,
): number | null {
  if (!map) return null;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  let maxClear = -1;

  // 1. All framing walls on (x, y) and on the 4 adjacent neighbors' shared opposite edges
  const rows = map.sceneryElements;
  const count = rows ? Math.min(map.sceneryCount ?? 0, Math.floor(rows.length / 5)) : 0;
  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const sx = rows![o]!;
    const sy = rows![o + 1]!;
    const sEdge = rows![o + 3]! & 3;
    let framesTile = sx === x && sy === y;
    if (!framesTile) {
      const dx = sx - x;
      const dy = sy - y;
      if (Math.abs(dx) + Math.abs(dy) === 1) {
        const dirToNeighbor = dx === 1 ? 0 : dy === 1 ? 1 : dx === -1 ? 2 : 3;
        if (sEdge === (dirToNeighbor ^ 2)) framesTile = true;
      }
    }
    if (!framesTile) continue;
    const clear = wallElementClearance(map, sx, sy, rows![o + 2]!, sEdge, rows![o + 4]!);
    if (clear !== null && clear > maxClear) maxClear = clear;
  }

  // 2. Footpaths & queues on (x, y)
  const paths = map.pathElements;
  const pathCount = paths ? Math.min(map.pathCount ?? 0, Math.floor(paths.length / 6)) : 0;
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    if (paths![o] !== x || paths![o + 1] !== y) continue;
    const base = paths![o + 2]!;
    const flags = paths![o + 3]!;
    const clear = base + PATH_CLEARANCE + ((flags & PathFlag.Sloped) !== 0 ? 1 : 0);
    if (clear > maxClear) maxClear = clear;
  }

  // 3. Stalls & facilities on (x, y)
  if (snapshot) {
    for (let i = 0; i < snapshot.rides.count; i++) {
      const ro = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[ro + RideInfo.Type] as RideType;
      const def = RIDE_CATALOG[type];
      if (!def || (def.category !== 'stall' && def.category !== 'facility')) continue;
      const rx = snapshot.rideInfo[ro + RideInfo.RideX]!;
      const ry = snapshot.rideInfo[ro + RideInfo.RideY]!;
      const dir = snapshot.rideInfo[ro + RideInfo.Dir]!;
      if (!rideFootprintContains(def, rx, ry, dir, x, y, 0)) continue;
      const worldZ = snapshot.rides.data[i * SNAPSHOT_STRIDE + 2] ?? 0;
      const base = Math.round(worldZ / Z_STEP);
      const clearLevels = Math.ceil((def.clearanceWorld ?? RIDE_CLEARANCE_WORLD) / Z_STEP);
      if (base + clearLevels > maxClear) maxClear = base + clearLevels;
    }
  }

  if (maxClear < 0) return null;
  if (item === SceneryItem.AviaryMeshCanopy) {
    const support = scenerySupportBase(map, x, y, item, 0);
    maxClear = Math.max(support + 3, maxClear);
  }
  return Math.min(MAX_ELEMENT_BASE, maxClear);
}

export interface ElevatedSceneryOptions {
  /** Whether walls & roofs auto-snap onto existing walls/paths/stalls when height is 0. Default true. */
  autoSnap?: boolean;
  /** Optional latest snapshot so roofs can also auto-clear stalls/facilities. */
  snapshot?: Snapshot | null;
}

/** Converts a relative height offset, explicit lock, or auto-stack height to an absolute base level. */
export function elevatedSceneryBase(
  map: MapData | null,
  x: number,
  y: number,
  item: SceneryItem,
  levels: number,
  facing = 0,
  lockedAbsoluteZ?: number | null,
  options?: ElevatedSceneryOptions,
): number | undefined {
  const definition = SCENERY_BY_ID[item];
  if (!map || !definition || definition.rideOnly) return;
  const support = scenerySupportBase(map, x, y, item, facing);
  if (lockedAbsoluteZ !== undefined && lockedAbsoluteZ !== null) {
    const clamped = Math.max(support, Math.min(MAX_ELEMENT_BASE, Math.round(lockedAbsoluteZ)));
    return clamped;
  }
  if (levels > 0) {
    return Math.min(MAX_ELEMENT_BASE, support + Math.floor(levels));
  }
  if (options?.autoSnap !== false) {
    if (definition.edgeWall) {
      const stacked = autoStackWallBase(map, x, y, facing);
      if (stacked !== null) return Math.max(support, Math.min(MAX_ELEMENT_BASE, stacked));
    } else if (definition.roof) {
      const snapped = autoSnapRoofBase(map, x, y, item, options?.snapshot);
      if (snapped !== null) return Math.max(support, Math.min(MAX_ELEMENT_BASE, snapped));
    }
  }
  return;
}

/** Base of the whole footprint for the preview. The worker validates that each cell is buildable. */
export function sceneryFootprintBase(
  map: MapData,
  x: number,
  y: number,
  item: SceneryItem,
  rotation: number,
): number | undefined {
  const definition = SCENERY_BY_ID[item];
  if (!definition?.footprint) return;
  return scenerySupportBase(map, x, y, item, rotation);
}
