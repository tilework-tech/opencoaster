import { migrateLegacyZooAmenities } from '../../sim/zoo/legacy-amenities';
import type { SaveMigration } from './types';

export const ZOO_PATH_AMENITIES_SAVE_VERSION = 63;

/**
 * Save version 63 makes the zoo Donation Box and Exhibit Info Sign path additions, stored in path
 * `elData` bits 16 and 17. Each standalone scenery item in an older save moves onto the best
 * neighbouring footpath; one with no free footpath beside it is removed and refunded. Runs after
 * the park and seat stages so the exhibit index can be built from the restored map.
 */
export const zooPathAmenitiesMigration: SaveMigration = {
  version: ZOO_PATH_AMENITIES_SAVE_VERSION,
  after: 'seatOwners',
  apply(world) {
    migrateLegacyZooAmenities(world);
  },
};
