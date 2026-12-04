import type { SaveMigration } from './types';

/** Older saves have no photograph waiting for the riders of an in-progress trip. */
export const ridePhotoMigration: SaveMigration = {
  version: 47,
  appendedColumns: { vehicles: 1 },
  after: 'stores',
  apply: () => {},
};
