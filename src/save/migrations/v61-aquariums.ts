import type { SaveMigration } from './types';

/**
 * Save version 61 adds Aquariums (deep-water AquariumGlass walls, WaterFilter facilities,
 * marine species IDs 20–23, and optional exhibit waterClarity / filterMaintenance fields).
 * Older saves default smoothly without data loss.
 */
export const aquariumsMigration: SaveMigration = {
  version: 61,
  after: 'stores',
  apply() {
    // Optional aquarium metadata fields default to 100% clarity / maintenance on demand.
  },
};
