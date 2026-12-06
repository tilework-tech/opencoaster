import { DEFAULT_MAZE_SIZE, isValidMazeSize, rideFootprintOffsets } from './maze-size';
import type { World } from '../core/world';
import { exceedsHeightCap } from '../scenario/restrictions';
import { Z_STEP } from '../core/constants';
import type { TileMap } from '../map/tile-map';
import { Surface } from '../map/tile-map';
import { rotateTile } from '../track/construction';
import { RideResult } from './ride-results';
import { DEFAULT_SUPPORT_LEVELS, RIDE_CATALOG } from './ride-types';
import { defaultRideHeight, isValidRideHeight, isVariableHeightRide } from './observation-tower';
import { RideType } from './ride-types';
import type { RideTypeDef } from './ride-types';
import {
  firstOccupancyBlocker,
  ridePlacementOccupancies,
  worldOccupancies,
} from '../map/occupancy';
import type { OccupancyVolume } from '../map/occupancy';

/** Tiles a ride of this type covers when anchored at (`x`, `y`) and turned `dir` quarter turns. */
export function rideFootprintTiles(
  def: RideTypeDef,
  x: number,
  y: number,
  dir: number,
  mazeSize = DEFAULT_MAZE_SIZE,
): Array<[number, number]> {
  return rideFootprintOffsets(def, mazeSize).map(([dx, dy]) => {
    const [rx, ry] = rotateTile(dx, dy, dir);
    return [x + rx, y + ry];
  });
}

/** True when (`tx`, `ty`) is one of the tiles the ride covers. */
export function rideFootprintContains(
  def: RideTypeDef,
  x: number,
  y: number,
  dir: number,
  tx: number,
  ty: number,
  mazeSize = DEFAULT_MAZE_SIZE,
): boolean {
  for (const [dx, dy] of rideFootprintOffsets(def, mazeSize)) {
    const [rx, ry] = rotateTile(dx, dy, dir);
    if (x + rx === tx && y + ry === ty) return true;
  }
  return false;
}

/** Occupied map tiles of a placed non-track ride, honoring editable Hedge Maze footprints. */
export function rideOccupiedTiles(world: World, slot: number): Array<[number, number]> {
  const ride = world.rides.cols;
  const type = ride.typeId[slot] as RideType;
  const def = RIDE_CATALOG[type];
  if (!def) return [];
  if (type === RideType.Maze) {
    const rideId = world.rides.slotToId[slot]!;
    const layout = world.mazes.get(rideId);
    if (layout && layout.tiles.size > 0) {
      const w = world.map.width;
      return Array.from(layout.tiles.keys())
        .sort((a, b) => a - b)
        .map((tile) => [tile % w, (tile / w) | 0]);
    }
  }
  return rideFootprintTiles(
    def,
    ride.rideX[slot]!,
    ride.rideY[slot]!,
    ride.dir[slot]!,
    ride.mazeSize[slot]!,
  );
}

/** True when (`tx`, `ty`) is covered by the ride in `slot`. */
export function rideCoversTile(world: World, slot: number, tx: number, ty: number): boolean {
  const ride = world.rides.cols;
  const type = ride.typeId[slot] as RideType;
  if (type === RideType.Maze) {
    const rideId = world.rides.slotToId[slot]!;
    const layout = world.mazes.get(rideId);
    if (layout && layout.tiles.size > 0) {
      return world.map.inBounds(tx, ty) && layout.tiles.has(world.map.index(tx, ty));
    }
  }
  const def = RIDE_CATALOG[type];
  return (
    def !== undefined &&
    rideFootprintContains(
      def,
      ride.rideX[slot],
      ride.rideY[slot],
      ride.dir[slot],
      tx,
      ty,
      ride.mazeSize[slot],
    )
  );
}

/** Highest ground corner under the footprint: the level the ride floor sits at. */
export function rideBaseLevel(
  map: TileMap,
  def: RideTypeDef,
  x: number,
  y: number,
  dir: number,
  mazeSize = DEFAULT_MAZE_SIZE,
): number {
  let top = 0;
  for (const [dx, dy] of rideFootprintOffsets(def, mazeSize)) {
    const [rx, ry] = rotateTile(dx, dy, dir);
    const tx = x + rx;
    const ty = y + ry;
    if (!map.inBounds(tx, ty)) continue;
    for (let corner = 0; corner < 4; corner++)
      top = Math.max(top, map.cornerHeight(tx, ty, corner));
  }
  return top;
}

/** Whether any tile of a ride's planned volume rises above the scenario's height cap. */
export function occupanciesAboveCap(world: World, volumes: readonly OccupancyVolume[]): boolean {
  return volumes.some((v) =>
    exceedsHeightCap(world, world.map.index(v.tileX, v.tileY), v.clearance),
  );
}

/**
 * Whether a ride of `type` may be built with its anchor on (`x`, `y`) turned `dir` quarter turns.
 * Every footprint tile must lie on the map, be owned or have construction rights, be dry, free of
 * paths, scenery, track and other rides, and the ground beneath must not differ in height by more
 * than the ride's supports allow.
 */
export function validateRidePlacement(
  world: World,
  type: RideType,
  x: number,
  y: number,
  dir: number,
  towerHeight?: number,
  mazeSize = DEFAULT_MAZE_SIZE,
): RideResult {
  const def = RIDE_CATALOG[type];
  const map = world.map;
  if (!def || !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(dir))
    return RideResult.OutOfBounds;
  const resolvedHeight = towerHeight ?? defaultRideHeight(type);
  if (isVariableHeightRide(type) && !isValidRideHeight(type, resolvedHeight))
    return RideResult.Blocked;
  if (
    type === RideType.Maze &&
    (!isValidMazeSize(mazeSize) || map.elementCount + 4 * mazeSize > map.elType.length)
  )
    return RideResult.Blocked;
  let low = Infinity;
  let high = -Infinity;
  for (const [dx, dy] of rideFootprintOffsets(def, mazeSize)) {
    const [rx, ry] = rotateTile(dx, dy, dir);
    const tx = x + rx;
    const ty = y + ry;
    if (!map.inBounds(tx, ty)) return RideResult.OutOfBounds;
    const tile = map.index(tx, ty);
    if (!map.canBuild(tile)) return RideResult.NotOwned;
    const surface = map.surface[tile];
    if (surface === Surface.Water && !(def.usesTrack && def.allowsWater))
      return RideResult.Underwater;
    if ((surface === Surface.Path || surface === Surface.Queue) && map.pathElement(tile, -1) < 0)
      return RideResult.Blocked;
    for (let corner = 0; corner < 4; corner++) {
      const h = map.cornerHeight(tx, ty, corner);
      if (h < low) low = h;
      if (h > high) high = h;
    }
    if (def.usesTrack && def.allowsWater && map.waterLevel[tile] > high) {
      high = map.waterLevel[tile];
    }
  }
  if (high - low > (def.supportLevels ?? DEFAULT_SUPPORT_LEVELS)) return RideResult.TooSteep;

  const candidates = ridePlacementOccupancies(
    type,
    x,
    y,
    dir,
    high * Z_STEP,
    resolvedHeight,
    mazeSize,
  );
  if (def.category === 'stall' || def.category === 'facility') {
    // The stand and its masonry occupy the tile all the way down to the slope.
    for (const volume of candidates)
      volume.base = map.heights[map.index(volume.tileX, volume.tileY)] * Z_STEP;
  }
  if (occupanciesAboveCap(world, candidates)) return RideResult.HeightLimit;
  if (world.cheats.zeroClearance) return RideResult.Ok;
  return firstOccupancyBlocker(candidates, worldOccupancies(world))
    ? RideResult.Blocked
    : RideResult.Ok;
}
