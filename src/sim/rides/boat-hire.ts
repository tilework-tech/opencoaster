import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { DIR_DX, DIR_DY } from '../pathfinding/directions';
import { RideMode } from './ride-modes';

const MAX_OUTBOUND_TILES = 12;
const HIRE_SPEEDS_Q8 = [760, 710, 820, 875, 670, 970] as const;

interface Route {
  trackVersion: number;
  mapRevision: number;
  mode: number;
  trip: number;
  points: Int32Array | null;
}

const routes = new WeakMap<World, Map<number, Route>>();

export function hireBoatVariant(mode: number): number {
  return Math.max(0, Math.min(HIRE_SPEEDS_Q8.length - 1, mode - RideMode.HireRowboat));
}

export function hireBoatSpeed(mode: number): number {
  return HIRE_SPEEDS_Q8[hireBoatVariant(mode)];
}

/** Finds a rail-free out-and-back trip through the dock's connected, same-height water. */
function buildHireRoute(
  world: World,
  rideId: number,
  mode: number,
  trip: number,
): Int32Array | null {
  const { map, track } = world;
  const slot = track.pieces.idToSlot[track.head[rideId]];
  const p = track.pieces.cols;
  const dir = p.dir[slot];
  const dockX = p.x[slot];
  const dockY = p.y[slot];
  const dockZ = p.z[slot] * TRACK_Z_STEP;
  const startX = dockX + DIR_DX[dir];
  const startY = dockY + DIR_DY[dir];
  if (!map.inBounds(startX, startY)) return null;
  const start = map.index(startX, startY);
  const water = map.waterLevel[start];
  if (Math.abs(water * Z_STEP - dockZ) > Z_STEP) return null;

  const navigable = (cell: number): boolean =>
    map.waterLevel[cell] === water && water > map.heights[cell] && map.canBuild(cell);

  if (!navigable(start)) return null;
  const tiles = [start];
  const depth = [1];
  const parent = new Map<number, number>([[start, -1]]);
  const turn = (rideId + hireBoatVariant(mode) + trip) & 3;
  for (let cursor = 0; cursor < tiles.length; cursor++) {
    if (depth[cursor] === MAX_OUTBOUND_TILES) break;
    const at = tiles[cursor];
    const x = at % map.width;
    const y = Math.floor(at / map.width);
    for (let i = 0; i < 4; i++) {
      const d = (turn + i) & 3;
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!map.inBounds(nx, ny)) continue;
      const next = map.index(nx, ny);
      if (parent.has(next) || !navigable(next)) continue;
      parent.set(next, at);
      tiles.push(next);
      depth.push(depth[cursor] + 1);
    }
  }

  const outbound: number[] = [];
  for (let at = tiles[tiles.length - 1]; at !== -1; at = parent.get(at)!) outbound.push(at);
  outbound.reverse();
  const center = (tile: number): number => tile * TILE_UNITS + TILE_UNITS / 2;
  const dock = [center(dockX), center(dockY), dockZ];
  const slip = [
    dock[0] + DIR_DX[dir] * (TILE_UNITS / 2),
    dock[1] + DIR_DY[dir] * (TILE_UNITS / 2),
    water * Z_STEP,
  ];
  const points = [...dock, ...slip];
  const append = (tile: number) =>
    points.push(center(tile % map.width), center(Math.floor(tile / map.width)), water * Z_STEP);
  for (const tile of outbound) append(tile);
  for (let i = outbound.length - 2; i >= 0; i--) append(outbound[i]);
  points.push(...slip, ...dock);
  return Int32Array.from(points);
}

export function getHireRoute(world: World, rideId: number): Int32Array | null {
  const { track, map, rides } = world;
  if (track.count[rideId] !== 1 || track.head[rideId] < 0) return null;
  let byRide = routes.get(world);
  if (!byRide) routes.set(world, (byRide = new Map()));
  const slot = rides.idToSlot[rideId];
  const mode = rides.cols.mode[slot];
  const trip = rides.cols.cyclesCompleted[slot];
  const version = track.version[rideId];
  const current = byRide.get(rideId);
  if (
    current &&
    current.trackVersion === version &&
    current.mapRevision === map.revision &&
    current.mode === mode &&
    current.trip === trip
  )
    return current.points;
  const points = buildHireRoute(world, rideId, mode, trip);
  const unchanged =
    current?.points &&
    points &&
    points.length === current.points.length &&
    points.every((value, index) => value === current.points![index]);
  const route = unchanged ? current.points : points;
  byRide.set(rideId, {
    trackVersion: version,
    mapRevision: map.revision,
    mode,
    trip,
    points: route,
  });
  return route;
}
