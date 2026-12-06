import { TRACK_Z_STEP, Z_STEP } from '../../sim/core/constants';
import type { World } from '../../sim/core/world';
import { rideBaseLevel } from '../../sim/rides/ride-footprint';
import { isShopCategory } from '../../sim/rides/ride-operations';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { liftLandingLevel } from '../../sim/rides/special-courses';
import { stallFloorLevel } from '../../sim/rides/stall-front';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { PieceFlag } from '../../sim/track/track-types';
import type { SaveMigration } from './types';

function boardingTileLevel(
  world: World,
  rideId: number,
  x: number,
  y: number,
  exit: boolean,
): number {
  const lift = liftLandingLevel(world, rideId, exit);
  if (lift !== undefined) return lift;
  const map = world.map;
  if (!map.inBounds(x, y)) return 0;
  const tile = map.index(x, y);
  const path = map.pathElement(tile, -1);
  return path >= 0 ? map.elBase[path]! : map.heights[tile]!;
}

/**
 * Save version 59 persists `baseLevel`, `entranceBaseLevel`, and `exitBaseLevel` on every ride
 * so lowering land underneath flat rides, stalls, facilities, mazes, and boarding huts keeps them
 * standing at their placed elevation on automatic scaffolding.
 *
 * Legacy saves (< v59) backfill these three columns from the loaded map's ground, stall floor,
 * station, and path heights so every existing save loads identically.
 */
function migrateRideElevations(world: World): void {
  const rides = world.rides.cols;
  const map = world.map;
  const trackStationLevel = new Map<number, number>();
  const pieces = world.track.pieces;
  for (let s = 0; s < pieces.count; s++) {
    const rideId = pieces.cols.rideId[s]!;
    const piece = PIECES_BY_ID[pieces.cols.pieceType[s]!];
    const level = Math.floor((pieces.cols.z[s]! * TRACK_Z_STEP) / Z_STEP);
    if (piece && (piece.flags & PieceFlag.Station) !== 0) {
      if (!trackStationLevel.has(rideId)) trackStationLevel.set(rideId, level);
    }
  }

  for (let slot = 0; slot < world.rides.count; slot++) {
    const rideId = world.rides.slotToId[slot]!;
    const type = rides.typeId[slot] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;

    const rx = rides.rideX[slot]!;
    const ry = rides.rideY[slot]!;
    const isShop = isShopCategory(def.category);

    if (isShop) {
      if (map.inBounds(rx, ry)) {
        const tile = map.index(rx, ry);
        rides.baseLevel[slot] = stallFloorLevel(map.heights[tile]!, map.slope[tile]!);
      } else {
        rides.baseLevel[slot] = 0;
      }
      rides.entranceBaseLevel[slot] = 0;
      rides.exitBaseLevel[slot] = 0;
      continue;
    }

    if (def.usesTrack) {
      const station = trackStationLevel.get(rideId);
      if (station !== undefined) {
        rides.baseLevel[slot] = station;
      } else if (map.inBounds(rx, ry)) {
        rides.baseLevel[slot] = map.heights[map.index(rx, ry)]!;
      } else {
        rides.baseLevel[slot] = 0;
      }
    } else if (type === RideType.Maze) {
      const layout = world.mazes.get(rideId);
      if (layout && layout.tiles.size > 0) {
        let top = 0;
        for (const tile of layout.tiles.keys()) {
          const tx = tile % map.width;
          const ty = (tile / map.width) | 0;
          for (let c = 0; c < 4; c++) top = Math.max(top, map.cornerHeight(tx, ty, c));
        }
        rides.baseLevel[slot] = top;
      } else {
        rides.baseLevel[slot] = rideBaseLevel(
          map,
          def,
          rx,
          ry,
          rides.dir[slot]!,
          rides.mazeSize[slot]!,
        );
      }
    } else {
      rides.baseLevel[slot] = rideBaseLevel(
        map,
        def,
        rx,
        ry,
        rides.dir[slot]!,
        rides.mazeSize[slot]!,
      );
    }

    rides.entranceBaseLevel[slot] = rides.entrancePlaced[slot]
      ? boardingTileLevel(world, rideId, rides.entranceX[slot]!, rides.entranceY[slot]!, false)
      : 0;
    rides.exitBaseLevel[slot] = rides.exitPlaced[slot]
      ? boardingTileLevel(world, rideId, rides.exitX[slot]!, rides.exitY[slot]!, true)
      : 0;
  }
}

export const rideElevationMigration: SaveMigration = {
  version: 59,
  appendedColumns: { rides: 3 },
  after: 'stores',
  apply: migrateRideElevations,
};
