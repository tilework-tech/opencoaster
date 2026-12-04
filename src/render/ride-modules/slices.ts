import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { RideType } from '../../sim/rides/ride-types';
import { rideFootprintTiles } from '../../sim/rides/ride-footprint';
import { RideInfo } from '../../worker/snapshot';
import { rotateFootprint } from '../projection';
import { rideCellSpriteKey } from '../world-art';
import type { RideCellRenderer } from './types';

/** Appends one slice per footprint tile of a flat ride, each at its own tile centre and depth. */
export const appendRideSlices: RideCellRenderer = (snapshot, offset, map, rotation, append) => {
  const info = snapshot.rideInfo;
  const type = info[offset + RideInfo.Type] as RideType;
  const dir = info[offset + RideInfo.Dir];
  const mazeSize = info[offset + RideInfo.MazeSize];
  const base = info[offset + RideInfo.BaseLevel];
  const tiles = rideFootprintTiles(
    RIDE_CATALOG[type],
    info[offset + RideInfo.RideX],
    info[offset + RideInfo.RideY],
    dir,
    mazeSize,
  );
  const view = rotateFootprint(0, 0, tiles, map.width, map.height, rotation).cells;
  for (let cell = 0; cell < tiles.length; cell++) {
    const [tx, ty] = tiles[cell];
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    const [rx, ry] = view[cell];
    append(
      rideCellSpriteKey(type, cell, dir, rotation, mazeSize),
      tx * TILE_UNITS + TILE_UNITS / 2,
      ty * TILE_UNITS + TILE_UNITS / 2,
      base * Z_STEP,
      2 * (rx + ry + 1) - base,
    );
  }
};
