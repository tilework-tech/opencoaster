import type { SaveMigration } from './types';

/** Rides from older parks retain their original palettes. */
export const rideColoursMigration: SaveMigration = {
  version: 42,
  appendedColumns: { rides: 2 },
  after: 'stores',
  apply: () => {},
};
