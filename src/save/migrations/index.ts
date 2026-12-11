import type { World } from '../../sim/core/world';
import { flattenWaterBodies } from '../../sim/map/area-tools';
import { migrateLegacyAmbientTrees } from '../../sim/map/ambient-trees';
import { migrateQueueLinks } from '../../sim/map/queue-link-migration';
import { migrateBoardingFronts } from '../../sim/rides/boarding-front';
import { migrateSingleTileRides } from '../../sim/rides/ride-footprint-migration';
import { migrateTrackHeights } from '../../sim/track/track-height-migration';
import {
  migrateBlockBrakeRides,
  migrateFlatWaterRides,
  migrateGuestHistory,
  migratePreReliabilityRides,
  migrateStaffStats,
  migrateVoucherlessGuests,
  migrateWallEdges,
} from './legacy';
import type { MigrationStage, SaveMigration, StoreName } from './types';
import { towerHeightMigration } from './v36-tower-height';
import { shopItemMigration } from './v37-shop-items';
import { sceneryStylesMigration } from './v38-scenery-styles';
import { testMetricsMigration } from './v39-test-metrics';
import { vehicleAttachmentMigration } from './v40-vehicle-attachments';
import { guestWayfindingMigration } from './v41-guest-wayfinding';
import { rideColoursMigration } from './v42-ride-colours';
import { rideMusicMigration } from './v43-ride-music';
import { guestViewingMigration } from './v45-guest-viewing';
import { KEEPER_MAINTENANCE_SAVE_VERSION } from './v46-keeper-maintenance';
import { ridePhotoMigration } from './v47-ride-photos';
import { guestConsumptionMigration } from './v48-guest-consumption';
import { mazeAndVehicleMotionMigration } from './v49-maze-and-vehicle-motion';
import { parkHistoryMigration } from './v50-park-history';
import { zooRecaptureMigration } from './v51-zoo-recapture';
import { marketingMigration } from './v52-marketing';
import { rideOperationsMigration } from './v53-ride-operations';
import { staffCostumeMigration } from './v54-staff-costumes';
import { editableMazeMigration } from './v56-editable-maze';
import { trackedGoKartsMigration } from './v57-tracked-go-karts';
import { variableHeightTowersMigration } from './v58-variable-height-towers';
import { rideElevationMigration } from './v59-ride-elevation';
import { zooExpansionMigration } from './v60-zoo-expansion';
import { aquariumsMigration } from './v61-aquariums';
import { aquariumShowsMigration } from './v62-aquarium-shows';
import { zooPathAmenitiesMigration } from './v63-zoo-path-amenities';

const stores = (version: number, apply: SaveMigration['apply']): SaveMigration => ({
  version,
  after: 'stores',
  apply,
});

/** Historical load order. Some older conversions depend on steps introduced by later versions. */
const migrations: readonly SaveMigration[] = [
  stores(29, ({ guests }) =>
    guests.cols.happinessTarget.set(guests.cols.happiness.subarray(0, guests.count)),
  ),
  stores(11, migratePreReliabilityRides),
  stores(12, (world) => migrateGuestHistory(world, world.guests.count)),
  stores(32, migrateStaffStats),
  shopItemMigration,
  stores(18, (world) => migrateVoucherlessGuests(world, world.guests.count)),
  stores(19, migrateFlatWaterRides),
  stores(21, (world) => flattenWaterBodies(world.map)),
  stores(22, migrateSingleTileRides),
  stores(24, migrateWallEdges),
  stores(25, migrateQueueLinks),
  stores(26, migrateTrackHeights),
  stores(27, migrateBlockBrakeRides),
  stores(28, migrateBoardingFronts),
  { version: 34, after: 'park', apply: migrateLegacyAmbientTrees },
  towerHeightMigration,
  sceneryStylesMigration,
  testMetricsMigration,
  vehicleAttachmentMigration,
  guestWayfindingMigration,
  rideColoursMigration,
  rideMusicMigration,
  guestViewingMigration,
  ridePhotoMigration,
  guestConsumptionMigration,
  mazeAndVehicleMotionMigration,
  parkHistoryMigration,
  zooRecaptureMigration,
  marketingMigration,
  rideOperationsMigration,
  staffCostumeMigration,
  editableMazeMigration,
  trackedGoKartsMigration,
  variableHeightTowersMigration,
  rideElevationMigration,
  zooExpansionMigration,
  aquariumsMigration,
  aquariumShowsMigration,
  zooPathAmenitiesMigration,
];

// v55 uses values 4–7 in the existing track direction byte. Cardinal saves need no conversion.
export const DIAGONAL_TRACK_SAVE_VERSION = 55;

export const SAVE_VERSION = Math.max(
  DIAGONAL_TRACK_SAVE_VERSION,
  KEEPER_MAINTENANCE_SAVE_VERSION,
  ...migrations.map(({ version }) => version),
);

/** Number of trailing columns the reader must leave at their defaults for an older save. */
export function appendedColumnsAbsent(version: number, store: StoreName): number {
  let count = 0;
  for (const migration of migrations) {
    if (version < migration.version) count += migration.appendedColumns?.[store] ?? 0;
  }
  return count;
}

export function runSaveMigrations(version: number, stage: MigrationStage, world: World): void {
  for (const migration of migrations) {
    if (version < migration.version && stage === migration.after) migration.apply(world);
  }
}
