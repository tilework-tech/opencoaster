import type { SaveMigration } from './types';

export const zooRecaptureMigration: SaveMigration = {
  version: 50,
  after: 'stores',
  appendedColumns: { animals: 1 },
  // Existing escapees have no known home and can still use explicit capture destinations.
  apply() {},
};
