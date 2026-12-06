import type { World } from '../core/world';
import { isFreeMoneyMode } from '../core/cheats';
import { TRACK_Z_STEP, Z_STEP } from '../core/constants';
import { charge, earn } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { ElementType, isWallElement, MAX_ELEMENT_BASE, Surface } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { SCENERY_BY_ID, sceneryFollowsTerrain, sceneryTileSupportLevel } from '../map/scenery';
import {
  BOARDING_CLEARANCE_WORLD,
  PARK_ENTRANCE_CLEARANCE_WORLD,
  RIDE_CLEARANCE_WORLD,
} from '../map/occupancy-constants';
import { trackClearanceForRide } from '../map/occupancy';
import { markPathsChanged } from '../pathfinding/graph';
import { exceedsHeightCap } from '../scenario/restrictions';
import { PIECES_BY_ID } from '../track/catalog';
import { rotateTile } from '../track/construction';
import { defaultRideHeight, isModularTowerRide } from './observation-tower';
import { setBoardingFront } from './ride-boarding';
import { rideFootprintContains, rideFootprintTiles } from './ride-footprint';
import { RideResult } from './ride-results';
import { RIDE_CATALOG, RideType } from './ride-types';
import { liftLandingLevel } from './special-courses';
import { stallFloorLevel } from './stall-front';
import {
  DEFAULT_MAZE_WALL_STYLE,
  isMazeWallScenery,
  isValidMazeWallStyle,
  MAZE_TILE_COST_CENTS,
  MAX_MAZE_TILES,
  mazeSceneryItemForStyle,
  type MazeLayout,
  type MazeWallStyle,
} from './maze-store';

/**
 * Interactive per-tile editable Hedge Maze.
 *
 * Each Maze ride owns an arbitrary set of map tiles stored in `world.mazes` with a 4-bit edge
 * wall mask per tile (0 = +x, 1 = +y, 2 = -x, 3 = -y) and a selectable wall style (Hedges,
 * Brick, Ice, Wood). Synchronized `rideOnly` wall scenery elements on `world.map` render each
 * wall edge in both WebGL2 and Canvas2D with full isometric depth sorting.
 */

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

/** Ticks a guest takes to walk one maze tile, including stops to look around. */
export const MAZE_TICKS_PER_TILE = 48;
/** Extra ticks each dead end on the way adds: guests explore some wrong turns. */
export const MAZE_TICKS_PER_DEAD_END = 96;
/** Ticks spent in the maze before the first step and after the last. */
export const MAZE_BASE_TICKS = 160;
const MAX_RUN_TICKS = 0xffff;

/** Excitement gained per tile of the walk beyond the first, and per dead end, in hundredths. */
const EXCITEMENT_PER_TILE = 6;
const EXCITEMENT_PER_DEAD_END = 10;
const MAX_EXCITEMENT = 360;
const INTENSITY_PER_TILE = 4;
const MAX_INTENSITY = 250;

export interface MazeRoute {
  /** Cells of the shortest walk from start to goal, both included, as `x + y * width`. */
  cells: number[];
  /** Cells reachable from the start, other than the start and goal, with only one way out. */
  deadEnds: number;
}

/**
 * Shortest walk between two cells of a `width` x `height` grid, where `blocked(cell, dir)` says
 * whether the edge on side `dir` of `cell` has a wall. Null when the goal cannot be reached.
 */
export function mazeRoute(
  width: number,
  height: number,
  blocked: (cell: number, dir: number) => boolean,
  start: number,
  goal: number,
  allowed?: (cell: number) => boolean,
): MazeRoute | null {
  const count = width * height;
  if (start < 0 || goal < 0 || start >= count || goal >= count) return null;
  if (allowed && (!allowed(start) || !allowed(goal))) return null;
  const previous = new Int32Array(count).fill(-1);
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  const exits = (cell: number): number[] => {
    const x = cell % width;
    const y = (cell / width) | 0;
    const out: number[] = [];
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DX[dir]!;
      const ny = y + DY[dir]!;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || blocked(cell, dir)) continue;
      const next = nx + ny * width;
      if (allowed && !allowed(next)) continue;
      out.push(next);
    }
    return out;
  };
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const cell = queue[head++]!;
    for (const next of exits(cell)) {
      if (seen[next]) continue;
      seen[next] = 1;
      previous[next] = cell;
      queue[tail++] = next;
    }
  }
  if (!seen[goal]) return null;
  const cells: number[] = [];
  for (let cell = goal; cell >= 0; cell = cell === start ? -1 : previous[cell]!) cells.push(cell);
  cells.reverse();
  let deadEnds = 0;
  for (let i = 0; i < tail; i++) {
    const cell = queue[i]!;
    if (cell !== start && cell !== goal && exits(cell).length === 1) deadEnds++;
  }
  return { cells, deadEnds };
}

/** Shortest walk across an arbitrary tile set (keyed by map `tileIndex = y * mapWidth + x`). */
export function arbitraryMazeRoute(
  mapWidth: number,
  mapHeight: number,
  tiles: ReadonlyMap<number, number>,
  startTile: number,
  goalTile: number,
): MazeRoute | null {
  if (!tiles.has(startTile) || !tiles.has(goalTile)) return null;
  const previous = new Map<number, number>();
  const queue: number[] = [startTile];
  previous.set(startTile, -1);

  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head]!;
    const mask = tiles.get(tile) ?? 0xf;
    const x = tile % mapWidth;
    const y = (tile / mapWidth) | 0;
    for (let dir = 0; dir < 4; dir++) {
      if (mask & (1 << dir)) continue;
      const nx = x + DX[dir]!;
      const ny = y + DY[dir]!;
      if (nx < 0 || ny < 0 || nx >= mapWidth || ny >= mapHeight) continue;
      const next = ny * mapWidth + nx;
      if (previous.has(next)) continue;
      const nextMask = tiles.get(next);
      if (nextMask === undefined || (nextMask & (1 << ((dir + 2) & 3))) !== 0) continue;
      previous.set(next, tile);
      queue.push(next);
    }
  }
  if (!previous.has(goalTile)) return null;
  const cells: number[] = [];
  for (let t = goalTile; t >= 0; t = previous.get(t) ?? -1) cells.push(t);
  cells.reverse();
  let deadEnds = 0;
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i]!;
    if (tile === startTile || tile === goalTile) continue;
    const mask = tiles.get(tile) ?? 0xf;
    const x = tile % mapWidth;
    const y = (tile / mapWidth) | 0;
    let openCount = 0;
    for (let dir = 0; dir < 4; dir++) {
      if (mask & (1 << dir)) continue;
      const nx = x + DX[dir]!;
      const ny = y + DY[dir]!;
      if (nx < 0 || ny < 0 || nx >= mapWidth || ny >= mapHeight) continue;
      const nextMask = tiles.get(ny * mapWidth + nx);
      if (nextMask !== undefined && (nextMask & (1 << ((dir + 2) & 3))) === 0) {
        openCount++;
        if (openCount > 1) break;
      }
    }
    if (openCount === 1) deadEnds++;
  }
  return { cells, deadEnds };
}

function mazeWallElement(map: TileMap, x: number, y: number, edge: number): number {
  if (!map.inBounds(x, y)) return -1;
  const tile = map.index(x, y);
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e))
    if (
      map.elType[e] === ElementType.SmallScenery &&
      isMazeWallScenery(map.elData[e]!) &&
      map.elFlags[e] === edge
    )
      return e;
  return -1;
}

/** Whether any maze wall stands on edge `edge` of tile (x, y), stored on either side of the edge. */
export function hasMazeHedge(map: TileMap, x: number, y: number, edge: number): boolean {
  return (
    mazeWallElement(map, x, y, edge) >= 0 ||
    mazeWallElement(map, x + DX[edge]!, y + DY[edge]!, (edge + 2) & 3) >= 0
  );
}

/** Removes every maze wall element stored on this tile's edge `edge`. */
function clearOwnWallElement(map: TileMap, x: number, y: number, edge: number): boolean {
  if (!map.inBounds(x, y)) return false;
  const tile = map.index(x, y);
  let removed = false;
  for (let e = map.firstElement(tile); e >= 0;) {
    const next = map.nextElement(e);
    if (
      map.elType[e] === ElementType.SmallScenery &&
      isMazeWallScenery(map.elData[e]!) &&
      map.elFlags[e] === edge
    ) {
      map.removeElement(tile, e);
      removed = true;
    }
    e = next;
  }
  return removed;
}

/** Sets or clears a styled maze wall on this tile's own side of `edge`. */
function setOwnWallElement(
  map: TileMap,
  x: number,
  y: number,
  edge: number,
  on: boolean,
  item: number,
  baseLevel?: number,
): boolean {
  if (!map.inBounds(x, y)) return false;
  const tile = map.index(x, y);
  const existing = mazeWallElement(map, x, y, edge);
  if (!on) {
    if (existing < 0) return true;
    clearOwnWallElement(map, x, y, edge);
    markPathsChanged(map);
    return true;
  }
  if (existing >= 0) {
    if (map.elData[existing] === item) return true;
    map.elData[existing] = item;
    markPathsChanged(map);
    return true;
  }
  const base = baseLevel ?? map.heights[tile]! + (map.slope[tile] ? 1 : 0);
  const clear = Math.min(MAX_ELEMENT_BASE, base + (SCENERY_BY_ID[item]?.height ?? 2));
  if (map.addElement(tile, ElementType.SmallScenery, base, clear, edge, item) < 0) return false;
  markPathsChanged(map);
  return true;
}

export function isMaze(world: World, slot: number): boolean {
  return world.rides.cols.typeId[slot] === RideType.Maze;
}

/** Returns the MazeLayout for a maze slot, initializing from legacy footprint if absent. */
export function ensureMazeLayout(world: World, slot: number): MazeLayout {
  const rideId = world.rides.slotToId[slot]!;
  let layout = world.mazes.get(rideId);
  if (layout && layout.tiles.size > 0) return layout;
  const ride = world.rides.cols;
  const tiles = new Map<number, number>();
  const coords = rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    ride.rideX[slot]!,
    ride.rideY[slot]!,
    ride.dir[slot]!,
    ride.mazeSize[slot]!,
  );
  const coordSet = new Set<number>();
  for (const [x, y] of coords) {
    if (world.map.inBounds(x, y)) coordSet.add(world.map.index(x, y));
  }
  for (const tile of coordSet) {
    const x = tile % world.map.width;
    const y = (tile / world.map.width) | 0;
    let mask = 0;
    for (let edge = 0; edge < 4; edge++) {
      const nx = x + DX[edge]!;
      const ny = y + DY[edge]!;
      const inside = world.map.inBounds(nx, ny) && coordSet.has(world.map.index(nx, ny));
      if (!inside || hasMazeHedge(world.map, x, y, edge)) mask |= 1 << edge;
    }
    tiles.set(tile, mask);
  }
  layout = { style: DEFAULT_MAZE_WALL_STYLE, tiles };
  world.mazes.set(rideId, layout);
  return layout;
}

/** Initializes a newly created Maze ride's editable layout from its starter footprint. */
export function initMazeLayout(
  world: World,
  slot: number,
  style: MazeWallStyle = DEFAULT_MAZE_WALL_STYLE,
): MazeLayout {
  const rideId = world.rides.slotToId[slot]!;
  const ride = world.rides.cols;
  const tiles = new Map<number, number>();
  const coords = rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    ride.rideX[slot]!,
    ride.rideY[slot]!,
    ride.dir[slot]!,
    ride.mazeSize[slot]!,
  );
  const coordSet = new Set<number>();
  for (const [x, y] of coords) {
    if (world.map.inBounds(x, y)) coordSet.add(world.map.index(x, y));
  }
  for (const tile of coordSet) {
    const x = tile % world.map.width;
    const y = (tile / world.map.width) | 0;
    let mask = 0;
    for (let edge = 0; edge < 4; edge++) {
      const nx = x + DX[edge]!;
      const ny = y + DY[edge]!;
      const inside = world.map.inBounds(nx, ny) && coordSet.has(world.map.index(nx, ny));
      if (!inside) mask |= 1 << edge;
    }
    tiles.set(tile, mask);
  }
  const layout: MazeLayout = { style, tiles };
  world.mazes.set(rideId, layout);
  return layout;
}

/** Occupied map tiles of a maze, sorted by tile index for determinism. */
export function mazeOccupiedTiles(world: World, slot: number): Array<[number, number]> {
  const rideId = world.rides.slotToId[slot]!;
  const layout = world.mazes.get(rideId);
  if (layout && layout.tiles.size > 0) {
    const w = world.map.width;
    return Array.from(layout.tiles.keys())
      .sort((a, b) => a - b)
      .map((t) => [t % w, (t / w) | 0]);
  }
  const ride = world.rides.cols;
  return rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    ride.rideX[slot]!,
    ride.rideY[slot]!,
    ride.dir[slot]!,
    ride.mazeSize[slot]!,
  );
}

/** Whether `(x, y)` is occupied by the maze in `slot`. */
export function mazeContainsTile(world: World, slot: number, x: number, y: number): boolean {
  if (!world.map.inBounds(x, y)) return false;
  const rideId = world.rides.slotToId[slot]!;
  const layout = world.mazes.get(rideId);
  if (layout && layout.tiles.size > 0) return layout.tiles.has(world.map.index(x, y));
  return mazeOccupiedTiles(world, slot).some(([tx, ty]) => tx === x && ty === y);
}

/** Bounding box of the maze's occupied tiles. */
export function mazeGrid(
  world: World,
  slot: number,
): { x0: number; y0: number; width: number; height: number } {
  const tiles = mazeOccupiedTiles(world, slot);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of tiles) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Whether edge `edge` of maze tile (x, y) lies inside the maze, between two of its own tiles. */
export function isInteriorMazeEdge(
  world: World,
  slot: number,
  x: number,
  y: number,
  edge: number,
): boolean {
  return (
    mazeContainsTile(world, slot, x, y) &&
    mazeContainsTile(world, slot, x + DX[edge]!, y + DY[edge]!)
  );
}

function accessTile(world: World, layout: MazeLayout, x: number, y: number): number {
  const map = world.map;
  for (let dir = 0; dir < 4; dir++) {
    const mx = x + DX[dir]!;
    const my = y + DY[dir]!;
    if (!map.inBounds(mx, my)) continue;
    const tile = map.index(mx, my);
    if (layout.tiles.has(tile)) return tile;
  }
  return -1;
}

/** The shortest walk from the entrance to the exit across the maze's tiles, or null if cut off. */
export function currentMazeRoute(world: World, slot: number): MazeRoute | null {
  const ride = world.rides.cols;
  if (!ride.entrancePlaced[slot] || !ride.exitPlaced[slot]) return null;
  const layout = ensureMazeLayout(world, slot);
  const start = accessTile(world, layout, ride.entranceX[slot]!, ride.entranceY[slot]!);
  const goal = accessTile(world, layout, ride.exitX[slot]!, ride.exitY[slot]!);
  if (start < 0 || goal < 0) return null;
  return arbitraryMazeRoute(world.map.width, world.map.height, layout.tiles, start, goal);
}

/**
 * Synchronizes wall elements for a subset of maze tiles on `world.map` from `layout`.
 * Outer walls are stored on the maze's own tile (open at entrance/exit); shared interior walls
 * between two adjacent maze tiles are strictly deduplicated onto the canonical side (`edge === 0`
 * or `edge === 1`) so each interior edge consumes 1 map element instead of 2.
 */
function syncMazeTileEdges(
  world: World,
  slot: number,
  layout: MazeLayout,
  tilesToSync: Iterable<number>,
): boolean {
  const ride = world.rides.cols;
  const map = world.map;
  const item = mazeSceneryItemForStyle(layout.style);
  const entPlaced = ride.entrancePlaced[slot] === 1;
  const entX = ride.entranceX[slot]!;
  const entY = ride.entranceY[slot]!;
  const extPlaced = ride.exitPlaced[slot] === 1;
  const extX = ride.exitX[slot]!;
  const extY = ride.exitY[slot]!;
  const isGate = (x: number, y: number): boolean =>
    (entPlaced && entX === x && entY === y) || (extPlaced && extX === x && extY === y);

  const baseLevel = ride.baseLevel[slot]!;
  let ok = true;
  for (const tile of tilesToSync) {
    const rawMask = layout.tiles.get(tile);
    if (rawMask === undefined) continue;
    const x = tile % map.width;
    const y = (tile / map.width) | 0;
    let mask = rawMask & 0xf;
    for (let edge = 0; edge < 4; edge++) {
      const nx = x + DX[edge]!;
      const ny = y + DY[edge]!;
      const neighborTile = map.inBounds(nx, ny) ? map.index(nx, ny) : -1;
      const neighborMask = neighborTile >= 0 ? layout.tiles.get(neighborTile) : undefined;
      if (neighborMask === undefined) {
        const walled = !isGate(nx, ny);
        if (walled) mask |= 1 << edge;
        else mask &= ~(1 << edge);
        if (!setOwnWallElement(map, x, y, edge, walled, item, baseLevel)) ok = false;
      } else {
        const opp = (edge + 2) & 3;
        const walled = (mask & (1 << edge)) !== 0 || (neighborMask & (1 << opp)) !== 0;
        if (walled) mask |= 1 << edge;
        else mask &= ~(1 << edge);
        // Canonical interior side: edges 0 (+x) and 1 (+y) hold the single map wall element.
        if (edge === 0 || edge === 1) {
          if (!setOwnWallElement(map, x, y, edge, walled, item, baseLevel)) ok = false;
        } else {
          // Remove any redundant opposite-side element so shared walls use 1 map element.
          if (clearOwnWallElement(map, x, y, edge)) markPathsChanged(map);
        }
      }
    }
    layout.tiles.set(tile, mask);
  }
  return ok;
}

/**
 * Synchronizes both outer perimeter walls (open at entrance/exit) and styled interior wall
 * elements on `world.map` from `world.mazes`. Outer walls are stored on the maze's own tile;
 * interior walls are stored on the canonical side (`edge === 0` or `edge === 1`) to avoid
 * duplicate overlapping sprites.
 */
export function syncMazePerimeter(world: World, slot: number): boolean {
  const layout = ensureMazeLayout(world, slot);
  return syncMazeTileEdges(world, slot, layout, layout.tiles.keys());
}

/** O(1) boarding orientation refresh for a maze's entrance and exit gates. */
function faceMazeBoardingAway(world: World, slot: number, layout: MazeLayout): void {
  const ride = world.rides.cols;
  if (!ride.entrancePlaced[slot] && !ride.exitPlaced[slot]) return;
  const map = world.map;
  const covers = (tx: number, ty: number): boolean =>
    map.inBounds(tx, ty) && layout.tiles.has(map.index(tx, ty));
  const frontAway = (x: number, y: number): number => {
    let back = -1;
    let fallback = -1;
    for (let d = 0; d < 4; d++) {
      if (covers(x + DX[d]!, y + DY[d]!)) {
        if (back < 0 && !covers(x - DX[d]!, y - DY[d]!)) back = d;
      } else if (fallback < 0) fallback = d;
    }
    return back >= 0 ? (back + 2) & 3 : fallback;
  };
  if (ride.entrancePlaced[slot]) {
    const x = ride.entranceX[slot]!;
    const y = ride.entranceY[slot]!;
    setBoardingFront(world, x, y, frontAway(x, y));
  }
  if (ride.exitPlaced[slot]) {
    const x = ride.exitX[slot]!;
    const y = ride.exitY[slot]!;
    setBoardingFront(world, x, y, frontAway(x, y));
  }
}

/** Sets an interior wall on both adjoining maze tiles and syncs only those two tiles on the map. */
export function setMazeHedge(
  world: World,
  slot: number,
  x: number,
  y: number,
  edge: number,
  on: boolean,
): boolean {
  const layout = ensureMazeLayout(world, slot);
  const map = world.map;
  const aTile = map.index(x, y);
  const nx = x + DX[edge]!;
  const ny = y + DY[edge]!;
  if (!map.inBounds(nx, ny)) return false;
  const bTile = map.index(nx, ny);
  if (!layout.tiles.has(aTile) || !layout.tiles.has(bTile)) return false;
  const opp = (edge + 2) & 3;
  const prevA = layout.tiles.get(aTile)!;
  const prevB = layout.tiles.get(bTile)!;
  const nextA = on ? prevA | (1 << edge) : prevA & ~(1 << edge);
  const nextB = on ? prevB | (1 << opp) : prevB & ~(1 << opp);
  layout.tiles.set(aTile, nextA);
  layout.tiles.set(bTile, nextB);
  const pair = [aTile, bTile];
  if (!syncMazeTileEdges(world, slot, layout, pair)) {
    layout.tiles.set(aTile, prevA);
    layout.tiles.set(bTile, prevB);
    syncMazeTileEdges(world, slot, layout, pair);
    return false;
  }
  refreshMaze(world, slot);
  return true;
}

/**
 * Single-tile occupancy check for expanding a maze onto `(x, y)` without allocating the full
 * `worldOccupancies` array on every tile painted (keeps 500–1,500+ tile mazes strictly O(1) per tile).
 */
function hasMazeTileBlocker(
  world: World,
  x: number,
  y: number,
  base: number,
  clearance: number,
): boolean {
  const map = world.map;
  const tile = map.index(x, y);
  const ground = map.heights[tile]!;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    const type = map.elType[e]!;
    const isScenery = type === ElementType.SmallScenery || type === ElementType.LargeScenery;
    const item = isScenery ? SCENERY_BY_ID[map.elData[e]!] : undefined;
    const wall = isWallElement(type, map.elData[e]!);
    const elBase = map.elBase[e]!;
    const hasPlinth =
      item &&
      !wall &&
      !sceneryFollowsTerrain(item) &&
      (!item.roof || elBase <= sceneryTileSupportLevel(item, ground, map.slope[tile]!, 0));
    const bBase = (hasPlinth ? Math.min(ground, elBase) : elBase) * Z_STEP;
    const bClear = map.elClear[e]! * Z_STEP;
    if (base < bClear && clearance > bBase) return true;
  }

  if (world.park.entranceX === x && world.park.entranceY === y) {
    const pBase = ground * Z_STEP;
    if (base < pBase + PARK_ENTRANCE_CLEARANCE_WORLD && clearance > pBase) return true;
  }

  const rides = world.rides;
  const rc = rides.cols;
  for (let s = 0; s < rides.count; s++) {
    const id = rides.slotToId[s]!;
    const type = rc.typeId[s] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;
    if (!def.usesTrack) {
      const height = isModularTowerRide(type)
        ? (rc.towerHeight[s] || defaultRideHeight(type)) * Z_STEP
        : (def.clearanceWorld ?? RIDE_CLEARANCE_WORLD);
      const mazeLayout = type === RideType.Maze ? world.mazes.get(id) : undefined;
      if (mazeLayout && mazeLayout.tiles.size > 0) {
        if (mazeLayout.tiles.has(tile)) {
          const rBase = ground * Z_STEP;
          if (base < rBase + height && clearance > rBase) return true;
        }
      } else if (
        rideFootprintContains(def, rc.rideX[s]!, rc.rideY[s]!, rc.dir[s]!, x, y, rc.mazeSize[s]!)
      ) {
        const anchorTile = map.inBounds(rc.rideX[s]!, rc.rideY[s]!)
          ? map.index(rc.rideX[s]!, rc.rideY[s]!)
          : -1;
        const rGround = map.heights[anchorTile] ?? 0;
        const facility = def.category === 'stall' || def.category === 'facility';
        const rFloor = facility ? stallFloorLevel(rGround, map.slope[anchorTile] ?? 0) : rGround;
        if (base < rFloor * Z_STEP + height && clearance > rGround * Z_STEP) return true;
      }
    }
    if (def.category === 'stall' || def.category === 'facility') continue;
    if (rc.entrancePlaced[s] && rc.entranceX[s] === x && rc.entranceY[s] === y) {
      const gBase = (liftLandingLevel(world, id, false) ?? ground) * Z_STEP;
      if (base < gBase + BOARDING_CLEARANCE_WORLD && clearance > gBase) return true;
    }
    if (rc.exitPlaced[s] && rc.exitX[s] === x && rc.exitY[s] === y) {
      const gBase = (liftLandingLevel(world, id, true) ?? ground) * Z_STEP;
      if (base < gBase + BOARDING_CLEARANCE_WORLD && clearance > gBase) return true;
    }
  }

  const track = world.track.pieces;
  const tc = track.cols;
  for (let s = 0; s < track.count; s++) {
    const def = PIECES_BY_ID[tc.pieceType[s]!];
    if (!def) continue;
    const dir = tc.dir[s]!;
    const tx = tc.x[s]!;
    const ty = tc.y[s]!;
    let trackClearance = -1;
    for (const cell of def.footprint) {
      const [dx, dy] = rotateTile(cell.i, cell.j, dir);
      if (tx + dx !== x || ty + dy !== y) continue;
      if (trackClearance < 0) trackClearance = trackClearanceForRide(world, tc.rideId[s]!);
      const tBase = tc.z[s]! * TRACK_Z_STEP + cell.zMin;
      const tClear = tc.z[s]! * TRACK_Z_STEP + cell.zMax + trackClearance;
      if (base < tClear && clearance > tBase) return true;
    }
  }
  return false;
}

/** Checks whether tile `(x, y)` can be added to the maze in `slot`. */
export function validateMazeTilePlacement(
  world: World,
  slot: number,
  x: number,
  y: number,
): RideResult {
  const map = world.map;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !map.inBounds(x, y))
    return RideResult.OutOfBounds;
  const layout = ensureMazeLayout(world, slot);
  const tile = map.index(x, y);
  if (layout.tiles.has(tile)) return RideResult.Ok;
  if (layout.tiles.size >= MAX_MAZE_TILES) return RideResult.Blocked;
  if (!map.canBuild(tile)) return RideResult.NotOwned;
  const surface = map.surface[tile]!;
  if (surface === Surface.Water || map.waterLevel[tile]! > map.heights[tile]!)
    return RideResult.Underwater;
  if ((surface === Surface.Path || surface === Surface.Queue) && map.pathElement(tile, -1) < 0)
    return RideResult.Blocked;
  if (map.slope[tile] !== 0) return RideResult.TooSteep;

  // Must match the maze's existing floor elevation and be adjacent to an existing tile.
  let hasAdjacent = layout.tiles.size === 0;
  let mazeHeight = map.heights[tile]!;
  if (layout.tiles.size > 0) {
    mazeHeight = world.rides.cols.baseLevel[slot]!;
    if (map.heights[tile]! !== mazeHeight) return RideResult.TooSteep;
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DX[dir]!;
      const ny = y + DY[dir]!;
      if (map.inBounds(nx, ny) && layout.tiles.has(map.index(nx, ny))) {
        hasAdjacent = true;
        break;
      }
    }
  }
  if (!hasAdjacent) return RideResult.NotAdjacentToStation;
  if (map.elementCount + 4 > map.elementCapacity) return RideResult.Blocked;

  const def = RIDE_CATALOG[RideType.Maze];
  const base = mazeHeight * Z_STEP;
  const clearance = base + (def.clearanceWorld ?? 2 * Z_STEP);
  if (exceedsHeightCap(world, tile, clearance)) return RideResult.HeightLimit;

  if (!world.cheats.zeroClearance && hasMazeTileBlocker(world, x, y, base, clearance))
    return RideResult.Blocked;
  return RideResult.Ok;
}

/**
 * Adds a custom tile `(x, y)` to a closed maze (auto-carving an opening to `carveFrom` or an
 * adjacent maze tile unless `solid` is true, in which case all walls stay closed), OR if `(x, y)`
 * is already part of the maze and `carveFrom` is adjacent, carves (`!solid`) or fills (`solid`)
 * the interior wall between them.
 */
export function buildMazeTile(
  world: World,
  slot: number,
  x: number,
  y: number,
  carveFromX?: number,
  carveFromY?: number,
  solid = false,
): RideResult {
  const map = world.map;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !map.inBounds(x, y))
    return RideResult.OutOfBounds;
  const layout = ensureMazeLayout(world, slot);
  const tile = map.index(x, y);

  // Determine optional adjacent source direction (from tile -> carveFrom).
  let carveDir = -1;
  if (
    carveFromX !== undefined &&
    carveFromY !== undefined &&
    Number.isInteger(carveFromX) &&
    Number.isInteger(carveFromY) &&
    map.inBounds(carveFromX, carveFromY)
  ) {
    const fromTile = map.index(carveFromX, carveFromY);
    if (layout.tiles.has(fromTile)) {
      for (let d = 0; d < 4; d++) {
        if (x + DX[d]! === carveFromX && y + DY[d]! === carveFromY) {
          carveDir = d;
          break;
        }
      }
    }
  }

  if (layout.tiles.has(tile)) {
    if (carveDir >= 0) {
      return setMazeHedge(world, slot, x, y, carveDir, solid) ? RideResult.Ok : RideResult.Blocked;
    }
    return RideResult.Ok;
  }

  const check = validateMazeTilePlacement(world, slot, x, y);
  if (check !== RideResult.Ok) return check;
  if (!isFreeMoneyMode(world) && world.economy.cash < MAZE_TILE_COST_CENTS)
    return RideResult.InsufficientFunds;

  // Insert tile with all 4 walls initially closed.
  let newMask = 0xf;
  const affected: number[] = [tile];
  for (let d = 0; d < 4; d++) {
    const nx = x + DX[d]!;
    const ny = y + DY[d]!;
    if (!map.inBounds(nx, ny)) continue;
    const neighborTile = map.index(nx, ny);
    const neighborMask = layout.tiles.get(neighborTile);
    if (neighborMask === undefined) continue;
    affected.push(neighborTile);
    // Keep facing side walled initially; Build mode opens one chosen connection below.
    const opp = (d + 2) & 3;
    layout.tiles.set(neighborTile, neighborMask | (1 << opp));
    if (!solid && carveDir < 0) carveDir = d;
  }

  if (!solid && carveDir >= 0) {
    const nx = x + DX[carveDir]!;
    const ny = y + DY[carveDir]!;
    const neighborTile = map.index(nx, ny);
    const opp = (carveDir + 2) & 3;
    newMask &= ~(1 << carveDir);
    layout.tiles.set(neighborTile, layout.tiles.get(neighborTile)! & ~(1 << opp));
  }
  layout.tiles.set(tile, newMask);
  charge(world, LedgerCategory.RideConstruction, MAZE_TILE_COST_CENTS);
  syncMazeTileEdges(world, slot, layout, affected);
  faceMazeBoardingAway(world, slot, layout);
  refreshMaze(world, slot);
  return RideResult.Ok;
}

/** Removes a custom tile from a closed maze, refunding its cost and cleaning orphaned gates. */
export function removeMazeTile(world: World, slot: number, x: number, y: number): RideResult {
  const map = world.map;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !map.inBounds(x, y))
    return RideResult.OutOfBounds;
  const layout = ensureMazeLayout(world, slot);
  const tile = map.index(x, y);
  if (!layout.tiles.has(tile)) return RideResult.Blocked;
  // Keep at least one tile so the ride remains anchored; use Demolish Ride to remove entirely.
  if (layout.tiles.size <= 1) return RideResult.Blocked;

  // Clear all maze walls stored on this tile and collect adjacent remaining neighbors to re-sync.
  const neighbors: number[] = [];
  for (let edge = 0; edge < 4; edge++) {
    if (clearOwnWallElement(map, x, y, edge)) markPathsChanged(map);
    const nx = x + DX[edge]!;
    const ny = y + DY[edge]!;
    if (map.inBounds(nx, ny)) {
      const neighborTile = map.index(nx, ny);
      if (layout.tiles.has(neighborTile)) {
        neighbors.push(neighborTile);
        const opp = (edge + 2) & 3;
        if (clearOwnWallElement(map, nx, ny, opp)) markPathsChanged(map);
      }
    }
  }
  layout.tiles.delete(tile);

  const ride = world.rides.cols;
  const refund =
    ride.guestsServed[slot] === 0
      ? MAZE_TILE_COST_CENTS
      : Math.floor((MAZE_TILE_COST_CENTS * 70) / 100);
  earn(world, LedgerCategory.RideConstruction, refund);

  // Move ride anchor if the anchor tile was removed (loop avoids call-stack limits on huge mazes).
  if (ride.rideX[slot] === x && ride.rideY[slot] === y) {
    let first = Infinity;
    for (const key of layout.tiles.keys()) {
      if (key < first) first = key;
    }
    ride.rideX[slot] = first % map.width;
    ride.rideY[slot] = (first / map.width) | 0;
  }

  // Detach entrance or exit if it is no longer adjacent to any remaining maze tile.
  const beside = (gx: number, gy: number): boolean => {
    for (let d = 0; d < 4; d++) {
      const mx = gx + DX[d]!;
      const my = gy + DY[d]!;
      if (map.inBounds(mx, my) && layout.tiles.has(map.index(mx, my))) return true;
    }
    return false;
  };
  if (ride.entrancePlaced[slot] && !beside(ride.entranceX[slot]!, ride.entranceY[slot]!)) {
    setBoardingFront(world, ride.entranceX[slot]!, ride.entranceY[slot]!, -1);
    ride.entrancePlaced[slot] = 0;
    ride.queueConnected[slot] = 0;
    ride.queueLineTiles[slot] = 0;
  }
  if (ride.exitPlaced[slot] && !beside(ride.exitX[slot]!, ride.exitY[slot]!)) {
    setBoardingFront(world, ride.exitX[slot]!, ride.exitY[slot]!, -1);
    ride.exitPlaced[slot] = 0;
  }

  faceMazeBoardingAway(world, slot, layout);
  syncMazeTileEdges(world, slot, layout, neighbors);
  refreshMaze(world, slot);
  return RideResult.Ok;
}

/** Switches the wall material style of a maze (Hedges, Brick, Ice, or Wooden Fence). */
export function setMazeWallStyle(world: World, slot: number, style: number): RideResult {
  if (!isValidMazeWallStyle(style)) return RideResult.Blocked;
  const layout = ensureMazeLayout(world, slot);
  layout.style = style;
  return syncMazePerimeter(world, slot) ? RideResult.Ok : RideResult.Blocked;
}

/** Deterministic local PRNG (mulberry32) so auto-carve never perturbs `world.rng`. */
function localRng(seed: number): () => number {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Auto-carves a solvable winding labyrinth across all currently placed tiles of a closed maze
 * using randomized depth-first backtracking (deterministic, never touching `world.rng`).
 */
export function autoCarveMazeLayout(world: World, slot: number, seed?: number): RideResult {
  const layout = ensureMazeLayout(world, slot);
  if (layout.tiles.size === 0) return RideResult.Blocked;
  const map = world.map;
  const ride = world.rides.cols;
  const rideId = world.rides.slotToId[slot]!;

  // Seal every edge initially.
  const allTiles = Array.from(layout.tiles.keys()).sort((a, b) => a - b);
  for (const tile of allTiles) layout.tiles.set(tile, 0xf);

  const nextRand = localRng(
    (world.seed ^
      Math.imul(rideId + 1, 2654435761) ^
      (seed ?? world.tick) ^
      (allTiles.length << 8)) >>>
      0,
  );
  const visited = new Set<number>();

  const carveFrom = (startTile: number): void => {
    const stack: number[] = [startTile];
    visited.add(startTile);
    while (stack.length > 0) {
      const current = stack[stack.length - 1]!;
      const x = current % map.width;
      const y = (current / map.width) | 0;
      const candidates: Array<{ dir: number; next: number }> = [];
      for (let dir = 0; dir < 4; dir++) {
        const nx = x + DX[dir]!;
        const ny = y + DY[dir]!;
        if (!map.inBounds(nx, ny)) continue;
        const next = map.index(nx, ny);
        if (layout.tiles.has(next) && !visited.has(next)) candidates.push({ dir, next });
      }
      if (candidates.length === 0) {
        stack.pop();
        continue;
      }
      const pick = candidates[Math.floor(nextRand() * candidates.length)]!;
      const opp = (pick.dir + 2) & 3;
      layout.tiles.set(current, layout.tiles.get(current)! & ~(1 << pick.dir));
      layout.tiles.set(pick.next, layout.tiles.get(pick.next)! & ~(1 << opp));
      visited.add(pick.next);
      stack.push(pick.next);
    }
  };

  // Start at the entrance tile if placed, then cover any remaining tiles.
  const entranceStart = ride.entrancePlaced[slot]
    ? accessTile(world, layout, ride.entranceX[slot]!, ride.entranceY[slot]!)
    : -1;
  if (entranceStart >= 0) carveFrom(entranceStart);
  for (const tile of allTiles) {
    if (!visited.has(tile)) carveFrom(tile);
  }

  syncMazePerimeter(world, slot);
  refreshMaze(world, slot);
  return RideResult.Ok;
}

/** Removes every maze wall stored on the maze's own tiles; a neighbouring maze keeps its outer wall. */
export function clearMazeHedges(world: World, slot: number): void {
  const rideId = world.rides.slotToId[slot]!;
  const tiles = mazeOccupiedTiles(world, slot);
  for (const [x, y] of tiles) {
    for (let edge = 0; edge < 4; edge++) {
      if (clearOwnWallElement(world.map, x, y, edge)) markPathsChanged(world.map);
    }
  }
  world.mazes.delete(rideId);
}

/** Recomputes the maze's run time and ratings from its layout. */
export function refreshMaze(world: World, slot: number): void {
  const ride = world.rides.cols;
  const def = RIDE_CATALOG[RideType.Maze];
  const route = currentMazeRoute(world, slot);
  if (!route) {
    ride.runTicks[slot] = def.runTicks;
    ride.excitement[slot] = def.baseExcitement;
    ride.intensity[slot] = def.baseIntensity;
    ride.nausea[slot] = def.baseNausea;
    return;
  }
  const steps = route.cells.length - 1;
  ride.runTicks[slot] = Math.min(
    MAX_RUN_TICKS,
    MAZE_BASE_TICKS +
      route.cells.length * MAZE_TICKS_PER_TILE +
      route.deadEnds * MAZE_TICKS_PER_DEAD_END,
  );
  ride.excitement[slot] = Math.min(
    MAX_EXCITEMENT,
    def.baseExcitement + steps * EXCITEMENT_PER_TILE + route.deadEnds * EXCITEMENT_PER_DEAD_END,
  );
  ride.intensity[slot] = Math.min(MAX_INTENSITY, def.baseIntensity + steps * INTENSITY_PER_TILE);
  ride.nausea[slot] = def.baseNausea;
}
