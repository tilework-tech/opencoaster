import type { SaveMigration } from './types';

/** Zero keeps the original maze footprint and starts cars with no independent motion. */
export const mazeAndVehicleMotionMigration: SaveMigration = {
  version: 49,
  appendedColumns: { rides: 1, vehicles: 5 },
  after: 'stores',
  apply: () => {},
};
