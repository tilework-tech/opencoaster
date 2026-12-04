import { GUEST_CONSUMPTION_SCHEMA } from '../../sim/guests/guest-store';
import type { SaveMigration } from './types';

/** Earlier saves already applied the full relief for every recorded food or drink sale. */
export const guestConsumptionMigration: SaveMigration = {
  version: 48,
  appendedColumns: { guests: Object.keys(GUEST_CONSUMPTION_SCHEMA).length },
  after: 'stores',
  apply: () => {},
};
