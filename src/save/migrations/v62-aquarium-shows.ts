import type { SaveMigration } from './types';

export const AQUARIUM_SHOWS_SAVE_VERSION = 62;

/**
 * Save version 62 adds Aquariums Phase 2: Aquarium Bleachers / Splash Zone (`10085`),
 * Marine Show Podium (`10086`), and persisted scheduled Dolphin, Orca & Beluga Splash Shows
 * (`zoo.marineShows`). Older saves (v61 and earlier) load smoothly with empty show state.
 */
export const aquariumShowsMigration: SaveMigration = {
  version: AQUARIUM_SHOWS_SAVE_VERSION,
  after: 'stores',
  apply() {
    // Optional `zoo.marineShows` section defaults to empty on v61 and earlier saves.
  },
};
