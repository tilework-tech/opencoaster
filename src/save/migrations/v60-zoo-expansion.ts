import type { SaveMigration } from './types';

/** Save version 60 adds Walk-Through Gates, Keeper Talk podium schedules/stats, and Conservation Release counts. */
export const ZOO_EXPANSION_SAVE_VERSION = 60;

export const zooExpansionMigration: SaveMigration = {
  version: ZOO_EXPANSION_SAVE_VERSION,
  after: 'stores',
  apply() {
    // Older v59 and earlier saves have no Keeper Talk podium state or Conservation Release counts;
    // their defaults (empty talks map, 0 releases) are already initialized on World construction.
  },
};
