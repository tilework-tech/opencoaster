import { VEHICLE_COLUMNS_ADDED_IN_V40 } from '../../sim/vehicles/vehicle-store';
import type { SaveMigration } from './types';

/** Before save version 40 trains had no swing, spin or holding-brake state; they start at rest. */
export const vehicleAttachmentMigration: SaveMigration = {
  version: 40,
  appendedColumns: { vehicles: VEHICLE_COLUMNS_ADDED_IN_V40.length },
  after: 'stores',
  apply: () => {},
};
