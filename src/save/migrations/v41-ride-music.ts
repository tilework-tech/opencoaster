import { RIDE_COLUMNS_ADDED_IN_V41 } from '../../sim/rides/ride-store';
import type { SaveMigration } from './types';

/** Rides saved before version 41 load with Automatic music, the category default they played. */
export const rideMusicMigration: SaveMigration = {
  version: 41,
  appendedColumns: { rides: RIDE_COLUMNS_ADDED_IN_V41.length },
  after: 'stores',
  apply(world) {
    world.rides.cols.musicStyle.fill(0);
  },
};
