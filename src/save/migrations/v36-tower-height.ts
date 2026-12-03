import type { World } from '../../sim/core/world';
import {
  DEFAULT_TOWER_HEIGHT,
  LEGACY_TOWER_LOAD_TICKS,
  TOWER_CABIN_REST_MILLI,
  TOWER_LOAD_TICKS,
  TOWER_UNLOAD_TICKS,
  observationTowerRunTicks,
} from '../../sim/rides/observation-tower';
import { RidePhase } from '../../sim/rides/ride-store';
import { RideType } from '../../sim/rides/ride-types';
import type { SaveMigration } from './types';

/**
 * Towers saved before v36 keep their historical height. They adopt the distance-based cycle, so a
 * trip in progress continues at the same fraction of the (longer) run and a stranded cabin rests
 * at the station.
 */
function migrateObservationTowerHeights(world: World): void {
  const rides = world.rides.cols;
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (rides.typeId[slot] !== RideType.ObservationTower) continue;
    const previousRunTicks = rides.runTicks[slot];
    const previousRemainingTicks = rides.phaseTicks[slot];
    rides.towerHeight[slot] = DEFAULT_TOWER_HEIGHT;
    rides.runTicks[slot] = observationTowerRunTicks(DEFAULT_TOWER_HEIGHT);
    if (rides.loadTicks[slot] === LEGACY_TOWER_LOAD_TICKS) {
      rides.loadTicks[slot] = TOWER_LOAD_TICKS;
      if (rides.minWaitTicks[slot] === LEGACY_TOWER_LOAD_TICKS)
        rides.minWaitTicks[slot] = TOWER_LOAD_TICKS;
      if (rides.maxWaitTicks[slot] === LEGACY_TOWER_LOAD_TICKS * 4)
        rides.maxWaitTicks[slot] = TOWER_LOAD_TICKS * 4;
    }
    if (rides.unloadTicks[slot] === LEGACY_TOWER_LOAD_TICKS)
      rides.unloadTicks[slot] = TOWER_UNLOAD_TICKS;
    if (rides.phase[slot] === RidePhase.Running && previousRunTicks > 0) {
      rides.phaseTicks[slot] = Math.max(
        1,
        Math.round((rides.runTicks[slot] * previousRemainingTicks) / previousRunTicks),
      );
    } else if (rides.phase[slot] === RidePhase.Broken) {
      rides.phaseTicks[slot] = TOWER_CABIN_REST_MILLI;
    }
  }
}

export const towerHeightMigration: SaveMigration = {
  version: 36,
  appendedColumns: { rides: 1 },
  after: 'seatOwners',
  apply: migrateObservationTowerHeights,
};
