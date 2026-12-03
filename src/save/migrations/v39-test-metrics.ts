import { RIDE_COLUMNS_ADDED_IN_V39 } from '../../sim/rides/ride-store';
import type { SaveMigration } from './types';

/** Rides tested before v39 load with zero average speed, length and air time until retested. */
export const testMetricsMigration: SaveMigration = {
  version: 39,
  appendedColumns: { rides: RIDE_COLUMNS_ADDED_IN_V39 },
  after: 'stores',
  apply: () => undefined,
};
