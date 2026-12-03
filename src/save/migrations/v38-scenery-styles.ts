import type { SaveMigration } from './types';

/** Older rides have no style override and retain their ride family's station art. */
export const sceneryStylesMigration: SaveMigration = {
  version: 38,
  appendedColumns: { rides: 1 },
  after: 'stores',
  apply(world) {
    world.rides.cols.stationStyle.fill(0);
  },
};
