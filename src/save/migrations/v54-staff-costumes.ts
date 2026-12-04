import type { SaveMigration } from './types';

/** Staff from earlier saves wear their classic uniforms. */
export const staffCostumeMigration: SaveMigration = {
  version: 54,
  after: 'stores',
  appendedColumns: { staff: 1 },
  apply() {},
};
