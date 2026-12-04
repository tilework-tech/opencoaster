import type { SaveMigration } from './types';

export const rideOperationsMigration: SaveMigration = {
  version: 53,
  appendedColumns: { rides: 3 },
  after: 'stores',
  apply({ rides }) {
    // Earlier saves only know the cause of a breakdown still awaiting repair.
    rides.cols.lastBreakdownReason.set(rides.cols.breakdownReason.subarray(0, rides.count));
  },
};
