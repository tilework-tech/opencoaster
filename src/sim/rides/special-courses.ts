import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, TRACK_Z_STEP, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { DIR_DX, DIR_DY } from '../pathfinding/directions';
import { PIECES_BY_ID } from '../track/catalog';
import { rotateTile } from '../track/construction';
import { LIFT_RISE_LEVELS } from '../track/pieces/water-transport';
import type { TrackPieceDef } from '../track/track-types';
import type { TileMap } from '../map/tile-map';
import { RIDE_CATALOG, type RideType } from './ride-types';

export function rideCourse(world: World, rideId: number) {
  const slot = world.rides.idToSlot[rideId];
  return slot >= 0
    ? RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType]?.trackRules?.course
    : undefined;
}

/** Vertical rise of a Terrace Lift in land levels, defaulting legacy lifts to `LIFT_RISE_LEVELS`. */
export function liftRiseLevels(world: World, rideId: number): number {
  const slot = world.rides.idToSlot[rideId];
  if (slot < 0) return LIFT_RISE_LEVELS;
  return world.rides.cols.towerHeight[slot] || LIFT_RISE_LEVELS;
}

export function liftLandingLevel(world: World, rideId: number, upper: boolean): number | undefined {
  if (rideCourse(world, rideId) !== 'lift' || world.track.head[rideId] < 0) return undefined;
  const pieces = world.track.pieces;
  return (
    pieces.cols.z[pieces.idToSlot[world.track.head[rideId]]] / TRACK_STEPS_PER_LEVEL +
    (upper ? liftRiseLevels(world, rideId) : 0)
  );
}

/** The connected upper path riders can leave onto, even when lower paths cross below it. */
export function liftExitPath(world: World, rideId: number, slot: number): number {
  const {
    map,
    rides: { cols },
  } = world;
  const level = liftLandingLevel(world, rideId, true);
  if (level === undefined || !cols.exitPlaced[slot]) return -1;
  const x = cols.exitX[slot];
  const y = cols.exitY[slot];
  if (!map.inBounds(x, y)) return -1;
  const path = map.pathElement(map.index(x, y), level);
  return path >= 0 && map.pathEdgesOf(path) !== 0 ? path : -1;
}

export function liftRoute(world: World, rideId: number): Int32Array {
  const { track } = world;
  const { cols, idToSlot } = track.pieces;
  const slot = idToSlot[track.head[rideId]];
  const x = cols.x[slot] * TILE_UNITS + TILE_UNITS / 2;
  const y = cols.y[slot] * TILE_UNITS + TILE_UNITS / 2;
  const base = cols.z[slot] * TRACK_Z_STEP;
  const riseWorld = liftRiseLevels(world, rideId) * Z_STEP;
  const offsetX = DIR_DX[cols.dir[slot]] * 48;
  const offsetY = DIR_DY[cols.dir[slot]] * 48;
  // The short horizontal approach keeps the loading and returning cabin on the same platform.
  return Int32Array.of(
    x - offsetX,
    y - offsetY,
    base,
    x,
    y,
    base,
    x,
    y,
    base + riseWorld,
    x,
    y,
    base,
    x - offsetX,
    y - offsetY,
    base,
  );
}

export type SubmarineTerrain = Pick<
  TileMap,
  'width' | 'height' | 'waterLevel' | 'heights' | 'slope'
>;

export function submergedGuideway(
  map: SubmarineTerrain,
  piece: TrackPieceDef,
  x: number,
  y: number,
  z: number,
  dir: number,
): boolean {
  return piece.footprint.every((cell) => {
    const [dx, dy] = rotateTile(cell.i, cell.j, dir);
    const tx = x + dx;
    const ty = y + dy;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const tile = ty * map.width + tx;
    const deck = z * TRACK_Z_STEP;
    const water = map.waterLevel[tile] * Z_STEP;
    const ground = (map.heights[tile] + (map.slope[tile] !== 0 ? 1 : 0)) * Z_STEP;
    return deck + cell.zMin >= ground && deck + cell.zMax < water;
  });
}

export function submarineCourseIsWet(world: World, rideId: number): boolean {
  const { track, map } = world;
  const p = track.pieces;
  for (let id = track.head[rideId]; id >= 0;) {
    const slot = p.idToSlot[id];
    const v = p.cols;
    const piece = PIECES_BY_ID[v.pieceType[slot]];
    if (
      piece.shape !== 'station' &&
      !submergedGuideway(map, piece, v.x[slot], v.y[slot], v.z[slot], v.dir[slot])
    )
      return false;
    id = v.next[slot];
    if (id === track.head[rideId]) break;
  }
  return true;
}
