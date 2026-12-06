import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { arbitraryMazeRoute, mazeRoute } from '../../sim/rides/maze';
import { isMazeWallScenery } from '../../sim/rides/maze-store';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { rideFootprintTiles } from '../../sim/rides/ride-footprint';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { RideInfo, snapshotMazeLayout } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { rotateTile } from '../projection';
import { mazeWalkerSpriteKey, rideCellSpriteKey } from '../world-art';
import type { RendererMapDimensions, RideCellRenderer } from './types';

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;
/** Base walkers drawn through an open maze, scaled smoothly for sprawling custom labyrinths. */
const MIN_WALKERS = 4;
const MAX_WALKERS = 24;
/** Default share of the route (in permille) between walkers on compact mazes. */
const WALKER_SPACING = 125;
const PROGRESS_MAX = 1000;

interface SolvedMaze {
  /** World tile coordinates `[x, y]` of each step from entrance cell to exit cell. */
  steps: Array<[number, number]>;
}

interface RouteCacheEntry {
  elements: Int32Array | undefined;
  count: number;
  headerKey: string;
  tilesRef: readonly number[] | undefined;
  tilesLen: number;
  tilesHash: number;
  route: SolvedMaze | null;
}

/** Last solved route per maze; reused until the map's scenery, tiles, or gates change. */
const routeCache = new Map<number, RouteCacheEntry>();

function hashMazeTiles(tiles: readonly number[]): number {
  let h = 2166136261 ^ tiles.length;
  for (let i = 0; i < tiles.length; i++) {
    h = Math.imul(h ^ tiles[i]!, 16777619);
  }
  return h >>> 0;
}

function cachedRoute(
  snapshot: Snapshot,
  offset: number,
  map: RendererMapDimensions,
): SolvedMaze | null {
  const info = snapshot.rideInfo;
  const rideId = info[offset + RideInfo.Id]!;
  const custom = snapshotMazeLayout(snapshot, rideId);
  const headerKey = `${info[offset + RideInfo.RideX]}|${info[offset + RideInfo.RideY]}|${info[offset + RideInfo.Dir]}|${info[offset + RideInfo.MazeSize]}|${info[offset + RideInfo.EntranceX]}|${info[offset + RideInfo.EntranceY]}|${info[offset + RideInfo.ExitX]}|${info[offset + RideInfo.ExitY]}|${custom ? custom.style : -1}`;
  const cached = routeCache.get(rideId);
  const sameMeta =
    cached &&
    cached.elements === map.sceneryElements &&
    cached.count === (map.sceneryCount ?? 0) &&
    cached.headerKey === headerKey;
  if (sameMeta && cached.tilesRef === custom?.tiles) return cached.route;
  const tilesLen = custom?.tiles.length ?? 0;
  const tilesHash = custom ? hashMazeTiles(custom.tiles) : 0;
  if (sameMeta && cached.tilesLen === tilesLen && cached.tilesHash === tilesHash) {
    cached.tilesRef = custom?.tiles;
    return cached.route;
  }
  const route = solve(snapshot, offset, map);
  routeCache.set(rideId, {
    elements: map.sceneryElements,
    count: map.sceneryCount ?? 0,
    headerKey,
    tilesRef: custom?.tiles,
    tilesLen,
    tilesHash,
    route,
  });
  return route;
}

function solve(snapshot: Snapshot, offset: number, map: RendererMapDimensions): SolvedMaze | null {
  const info = snapshot.rideInfo;
  const rideId = info[offset + RideInfo.Id]!;
  const custom = snapshotMazeLayout(snapshot, rideId);
  const entX = info[offset + RideInfo.EntranceX]!;
  const entY = info[offset + RideInfo.EntranceY]!;
  const extX = info[offset + RideInfo.ExitX]!;
  const extY = info[offset + RideInfo.ExitY]!;

  if (custom && custom.tiles.length >= 3) {
    const tileMap = new Map<number, number>();
    for (let i = 0; i + 2 < custom.tiles.length; i += 3) {
      const tx = custom.tiles[i]!;
      const ty = custom.tiles[i + 1]!;
      const mask = custom.tiles[i + 2]!;
      if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) {
        tileMap.set(ty * map.width + tx, mask);
      }
    }
    const access = (gx: number, gy: number): number => {
      for (let d = 0; d < 4; d++) {
        const mx = gx + DX[d]!;
        const my = gy + DY[d]!;
        if (mx < 0 || my < 0 || mx >= map.width || my >= map.height) continue;
        const idx = my * map.width + mx;
        if (tileMap.has(idx)) return idx;
      }
      return -1;
    };
    const start = access(entX, entY);
    const goal = access(extX, extY);
    if (start < 0 || goal < 0) return null;
    const route = arbitraryMazeRoute(map.width, map.height, tileMap, start, goal);
    if (!route) return null;
    return {
      steps: route.cells.map((tile) => [tile % map.width, (tile / map.width) | 0]),
    };
  }

  // Legacy fallback for rectangular snapshots without `mazeLayouts` (e.g. unit test fixtures).
  const tiles = rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    info[offset + RideInfo.RideX]!,
    info[offset + RideInfo.RideY]!,
    info[offset + RideInfo.Dir]!,
    info[offset + RideInfo.MazeSize]!,
  );
  const x0 = Math.min(...tiles.map(([x]) => x));
  const y0 = Math.min(...tiles.map(([, y]) => y));
  const width = Math.max(...tiles.map(([x]) => x)) - x0 + 1;
  const height = Math.max(...tiles.map(([, y]) => y)) - y0 + 1;
  const inside = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + width && y < y0 + height;
  const access = (x: number, y: number): number => {
    for (let dir = 0; dir < 4; dir++)
      if (inside(x + DX[dir]!, y + DY[dir]!))
        return x + DX[dir]! - x0 + (y + DY[dir]! - y0) * width;
    return -1;
  };
  const start = access(entX, entY);
  const goal = access(extX, extY);
  if (start < 0 || goal < 0) return null;

  const hedges = new Set<number>();
  const elements = map.sceneryElements;
  for (let i = 0; elements && i < (map.sceneryCount ?? 0); i++) {
    const o = i * 5;
    if (!isMazeWallScenery(elements[o + 4]!)) continue;
    const x = elements[o]!;
    const y = elements[o + 1]!;
    const edge = elements[o + 3]! & 3;
    if (!inside(x, y) && !inside(x + DX[edge]!, y + DY[edge]!)) continue;
    hedges.add((y * map.width + x) * 4 + edge);
    const nx = x + DX[edge]!;
    const ny = y + DY[edge]!;
    if (nx >= 0 && ny >= 0 && nx < map.width && ny < map.height)
      hedges.add((ny * map.width + nx) * 4 + ((edge + 2) & 3));
  }
  const route = mazeRoute(
    width,
    height,
    (cell, dir) =>
      hedges.has(((y0 + ((cell / width) | 0)) * map.width + x0 + (cell % width)) * 4 + dir),
    start,
    goal,
  );
  return route
    ? { steps: route.cells.map((cell) => [x0 + (cell % width), y0 + ((cell / width) | 0)]) }
    : null;
}

/**
 * Draws an editable Hedge Maze: clean stone-curbed garden paving tiles on every occupied tile
 * of the custom footprint, then guests visibly walking the actual carved corridors from entrance
 * to exit while the maze runs. Walls are styled `edgeWall` scenery drawn with the map.
 */
export const renderMaze: RideCellRenderer = (snapshot, offset, map, rotation, append) => {
  const info = snapshot.rideInfo;
  const rideId = info[offset + RideInfo.Id]!;
  const dir = info[offset + RideInfo.Dir]!;
  const base = info[offset + RideInfo.BaseLevel]!;
  const custom = snapshotMazeLayout(snapshot, rideId);

  const anchorX = info[offset + RideInfo.RideX]!;
  const anchorY = info[offset + RideInfo.RideY]!;

  const drawFloorTile = (tx: number, ty: number, fixedCell?: number): void => {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return;
    const [rx, ry] = rotateTile(tx, ty, map.width, map.height, rotation);
    // Cell 13 is clean stone-curbed garden paving; cell 12 puts a single sundial medallion at the anchor.
    const cell = fixedCell ?? (tx === anchorX && ty === anchorY ? 12 : 13);
    append(
      rideCellSpriteKey(RideType.Maze, cell, dir, rotation, 0),
      tx * TILE_UNITS + TILE_UNITS / 2,
      ty * TILE_UNITS + TILE_UNITS / 2,
      base * Z_STEP,
      2 * (rx + ry + 1) - base,
    );
  };

  if (custom && custom.tiles.length >= 3) {
    for (let i = 0; i + 2 < custom.tiles.length; i += 3) {
      drawFloorTile(custom.tiles[i]!, custom.tiles[i + 1]!);
    }
  } else {
    const tiles = rideFootprintTiles(
      RIDE_CATALOG[RideType.Maze],
      info[offset + RideInfo.RideX]!,
      info[offset + RideInfo.RideY]!,
      dir,
      info[offset + RideInfo.MazeSize]!,
    );
    const useLegacySlices = tiles.length === RIDE_CATALOG[RideType.Maze].footprint.length;
    tiles.forEach(([tx, ty], i) => drawFloorTile(tx, ty, useLegacySlices ? i : undefined));
  }

  if (info[offset + RideInfo.State] !== RideState.Open) return;
  if (info[offset + RideInfo.Phase] !== RidePhase.Running) return;
  const route = cachedRoute(snapshot, offset, map);
  if (!route || route.steps.length === 0) return;

  const steps = route.steps;
  const progress = info[offset + RideInfo.PhaseProgress]!;
  const walkerCount = Math.min(MAX_WALKERS, Math.max(MIN_WALKERS, Math.floor(steps.length / 2)));
  const spacing = walkerCount > 8 ? Math.floor(PROGRESS_MAX / walkerCount) : WALKER_SPACING;
  for (let walker = 0; walker < walkerCount; walker++) {
    const share = progress - walker * spacing;
    if (share < 0) break;
    const along = (Math.min(share, PROGRESS_MAX) / PROGRESS_MAX) * Math.max(0, steps.length - 1);
    const step = Math.min(Math.max(0, steps.length - 2), Math.floor(along));
    const from = steps[Math.max(0, step)]!;
    const to = steps[Math.min(steps.length - 1, step + 1)]!;
    const t = steps.length < 2 ? 0 : along - step;
    const fx = from[0];
    const fy = from[1];
    const tx = to[0];
    const ty = to[1];
    const cx = fx + (tx - fx) * t + 0.5;
    const cy = fy + (ty - fy) * t + 0.5;
    const heading = tx > fx ? 0 : ty > fy ? 1 : tx < fx ? 2 : 3;
    const [rx, ry] = rotateTile(Math.floor(cx), Math.floor(cy), map.width, map.height, rotation);
    append(
      mazeWalkerSpriteKey(heading, rotation),
      Math.round(cx * TILE_UNITS),
      Math.round(cy * TILE_UNITS),
      base * Z_STEP,
      2 * (rx + ry + 1) - base,
    );
  }
};
