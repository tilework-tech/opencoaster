import { GUEST_ZOO_SCHEMA } from '../../sim/guests/guest-store';
import type { SaveMigration } from './types';

/** Older guests have no pending visit, viewing history, or education. */
export const guestViewingMigration: SaveMigration = {
  version: 45,
  after: 'stores',
  appendedColumns: { guests: Object.keys(GUEST_ZOO_SCHEMA).length },
  apply: () => undefined,
};
