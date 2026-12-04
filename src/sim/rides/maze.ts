import type { World } from '../core/world';
import { ElementType, MAX_ELEMENT_BASE } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { SCENERY_BY_ID, SceneryItem } from '../map/scenery';
import { markPathsChanged } from '../pathfinding/graph';
import { rideFootprintTiles } from './ride-footprint';
import { RIDE_CATALOG, RideType } from './ride-types';

/**
 * Hedge Maze. The ride occupies a square of tiles; its walls are `SceneryItem.MazeHedge` wall
 * elements on the tiles' edges (`elFlags` holds the edge: 0 = +x, 1 = +y, 2 = -x, 3 = -y). The
 * outer ring is hedged except where the entrance and exit meet it; the player toggles interior
 * edges with the maze tool. The layout sets the ride's run time and ratings from the shortest
 * walk between the entrance and the exit (see docs.md, "Hedge Maze").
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
 * whether the edge on side `dir` of `cell` has a hedge. Null when the goal cannot be reached.
 */
export function mazeRoute(
  width: number,
  height: number,
  blocked: (cell: number, dir: number) => boolean,
  start: number,
  goal: number,
): MazeRoute | null {
  const count = width * height;
  const previous = new Int32Array(count).fill(-1);
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  const exits = (cell: number): number[] => {
    const x = cell % width;
    const y = (cell / width) | 0;
    const out: number[] = [];
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || blocked(cell, dir)) continue;
      out.push(nx + ny * width);
    }
    return out;
  };
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const cell = queue[head++];
    for (const next of exits(cell)) {
      if (seen[next]) continue;
      seen[next] = 1;
      previous[next] = cell;
      queue[tail++] = next;
    }
  }
  if (!seen[goal]) return null;
  const cells: number[] = [];
  for (let cell = goal; cell >= 0; cell = cell === start ? -1 : previous[cell]) cells.push(cell);
  cells.reverse();
  let deadEnds = 0;
  for (let i = 0; i < tail; i++) {
    const cell = queue[i];
    if (cell !== start && cell !== goal && exits(cell).length === 1) deadEnds++;
  }
  return { cells, deadEnds };
}

function hedgeElement(map: TileMap, x: number, y: number, edge: number): number {
  if (!map.inBounds(x, y)) return -1;
  const tile = map.index(x, y);
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e))
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elData[e] === SceneryItem.MazeHedge &&
      map.elFlags[e] === edge
    )
      return e;
  return -1;
}

/** Whether a maze hedge stands on edge `edge` of tile (x, y), stored on either side of the edge. */
export function hasMazeHedge(map: TileMap, x: number, y: number, edge: number): boolean {
  return (
    hedgeElement(map, x, y, edge) >= 0 ||
    hedgeElement(map, x + DX[edge], y + DY[edge], (edge + 2) & 3) >= 0
  );
}

/** Sets a hedge edge, returning false if the map cannot store it. */
function setHedge(map: TileMap, x: number, y: number, edge: number, on: boolean): boolean {
  if (on === hasMazeHedge(map, x, y, edge)) return true;
  if (on) {
    const tile = map.index(x, y);
    const base = map.heights[tile] + (map.slope[tile] ? 1 : 0);
    const clear = Math.min(MAX_ELEMENT_BASE, base + SCENERY_BY_ID[SceneryItem.MazeHedge]!.height);
    if (
      map.addElement(tile, ElementType.SmallScenery, base, clear, edge, SceneryItem.MazeHedge) < 0
    )
      return false;
  } else {
    for (const [tx, ty, te] of [
      [x, y, edge],
      [x + DX[edge], y + DY[edge], (edge + 2) & 3],
    ] as const) {
      const element = hedgeElement(map, tx, ty, te);
      if (element >= 0) map.removeElement(map.index(tx, ty), element);
    }
  }
  markPathsChanged(map);
  return true;
}

/** Adds or removes the hedge stored on this tile's own side of an edge, leaving a neighbour's alone. */
function setOwnHedge(map: TileMap, x: number, y: number, edge: number, on: boolean): void {
  const element = hedgeElement(map, x, y, edge);
  if (on === element >= 0) return;
  const tile = map.index(x, y);
  if (on) {
    const base = map.heights[tile] + (map.slope[tile] ? 1 : 0);
    const clear = Math.min(MAX_ELEMENT_BASE, base + SCENERY_BY_ID[SceneryItem.MazeHedge]!.height);
    map.addElement(tile, ElementType.SmallScenery, base, clear, edge, SceneryItem.MazeHedge);
  } else map.removeElement(tile, element);
  markPathsChanged(map);
}

export function isMaze(world: World, slot: number): boolean {
  return world.rides.cols.typeId[slot] === RideType.Maze;
}

/** The maze's tiles as a grid: its bounding box origin and size. */
export function mazeGrid(
  world: World,
  slot: number,
): { x0: number; y0: number; width: number; height: number } {
  const ride = world.rides.cols;
  const tiles = rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    ride.rideX[slot],
    ride.rideY[slot],
    ride.dir[slot],
    ride.mazeSize[slot],
  );
  const xs = tiles.map(([x]) => x);
  const ys = tiles.map(([, y]) => y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x0, y0, width: Math.max(...xs) - x0 + 1, height: Math.max(...ys) - y0 + 1 };
}

function inGrid(grid: ReturnType<typeof mazeGrid>, x: number, y: number): boolean {
  return x >= grid.x0 && y >= grid.y0 && x < grid.x0 + grid.width && y < grid.y0 + grid.height;
}

/** Whether edge `edge` of maze tile (x, y) lies inside the maze, between two of its tiles. */
export function isInteriorMazeEdge(
  world: World,
  slot: number,
  x: number,
  y: number,
  edge: number,
): boolean {
  const grid = mazeGrid(world, slot);
  return inGrid(grid, x, y) && inGrid(grid, x + DX[edge], y + DY[edge]);
}

function accessCell(grid: ReturnType<typeof mazeGrid>, x: number, y: number): number {
  for (let dir = 0; dir < 4; dir++) {
    const mx = x + DX[dir];
    const my = y + DY[dir];
    if (inGrid(grid, mx, my)) return mx - grid.x0 + (my - grid.y0) * grid.width;
  }
  return -1;
}

/** The shortest walk from the entrance to the exit, or null when either is missing or cut off. */
export function currentMazeRoute(world: World, slot: number): MazeRoute | null {
  const ride = world.rides.cols;
  if (!ride.entrancePlaced[slot] || !ride.exitPlaced[slot]) return null;
  const grid = mazeGrid(world, slot);
  const start = accessCell(grid, ride.entranceX[slot], ride.entranceY[slot]);
  const goal = accessCell(grid, ride.exitX[slot], ride.exitY[slot]);
  if (start < 0 || goal < 0) return null;
  return mazeRoute(
    grid.width,
    grid.height,
    (cell, dir) =>
      hasMazeHedge(
        world.map,
        grid.x0 + (cell % grid.width),
        grid.y0 + ((cell / grid.width) | 0),
        dir,
      ),
    start,
    goal,
  );
}

/** Hedges every outer edge except those facing the entrance or the exit. */
export function syncMazePerimeter(world: World, slot: number): void {
  const ride = world.rides.cols;
  const grid = mazeGrid(world, slot);
  const isGate = (x: number, y: number): boolean =>
    (ride.entrancePlaced[slot] === 1 && ride.entranceX[slot] === x && ride.entranceY[slot] === y) ||
    (ride.exitPlaced[slot] === 1 && ride.exitX[slot] === x && ride.exitY[slot] === y);
  for (let y = grid.y0; y < grid.y0 + grid.height; y++)
    for (let x = grid.x0; x < grid.x0 + grid.width; x++)
      for (let edge = 0; edge < 4; edge++) {
        const nx = x + DX[edge];
        const ny = y + DY[edge];
        if (inGrid(grid, nx, ny)) continue;
        setOwnHedge(world.map, x, y, edge, !isGate(nx, ny));
      }
}

/** Sets an interior hedge; the caller has checked the ride is a closed maze and the edge interior. */
export function setMazeHedge(
  world: World,
  slot: number,
  x: number,
  y: number,
  edge: number,
  on: boolean,
): boolean {
  if (!setHedge(world.map, x, y, edge, on)) return false;
  refreshMaze(world, slot);
  return true;
}

/** Removes every hedge stored on the maze's own tiles; a neighbouring maze keeps its outer hedge. */
export function clearMazeHedges(world: World, slot: number): void {
  const grid = mazeGrid(world, slot);
  for (let y = grid.y0; y < grid.y0 + grid.height; y++)
    for (let x = grid.x0; x < grid.x0 + grid.width; x++)
      for (let edge = 0; edge < 4; edge++) setOwnHedge(world.map, x, y, edge, false);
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
