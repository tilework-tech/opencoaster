import type { World } from '../../sim/core/world';
import {
  DEFAULT_DROP_TOWER_HEIGHT,
  DEFAULT_LIFT_RISE_LEVELS,
  isDropTowerRide,
  towerRestMilli,
  towerRunTicks,
} from '../../sim/rides/observation-tower';
import type { RideMode } from '../../sim/rides/ride-modes';
import { applyRideModeRatings } from '../../sim/rides/ride-operations';
import { RidePhase } from '../../sim/rides/ride-store';
import { RideType } from '../../sim/rides/ride-types';
import type { SaveMigration } from './types';

/**
 * Backfills legacy drop towers (Launched Freefall, Roto-Drop -> 14 levels) and Terrace Lifts
 * (-> LIFT_RISE_LEVELS = 6 levels) into the existing `rides.towerHeight` column so legacy saves
 * load at their historical heights and become height-editable.
 */
function migrateVariableHeightTowersAndLifts(world: World): void {
  const rides = world.rides.cols;
  for (let slot = 0; slot < world.rides.count; slot++) {
    const type = rides.typeId[slot] as RideType;
    if (isDropTowerRide(type)) {
      if (rides.towerHeight[slot] === 0) {
        const previousRunTicks = rides.runTicks[slot];
        const previousRemainingTicks = rides.phaseTicks[slot];
        rides.towerHeight[slot] = DEFAULT_DROP_TOWER_HEIGHT;
        rides.runTicks[slot] = towerRunTicks(
          type,
          DEFAULT_DROP_TOWER_HEIGHT,
          rides.mode[slot] as RideMode,
        );
        if (rides.phase[slot] === RidePhase.Running && previousRunTicks > 0) {
          rides.phaseTicks[slot] = Math.max(
            1,
            Math.round((rides.runTicks[slot] * previousRemainingTicks) / previousRunTicks),
          );
        } else if (rides.phase[slot] === RidePhase.Broken) {
          rides.phaseTicks[slot] = towerRestMilli(type);
        }
        applyRideModeRatings(world, slot);
      }
    } else if (type === RideType.TerraceLift) {
      if (rides.towerHeight[slot] === 0) {
        rides.towerHeight[slot] = DEFAULT_LIFT_RISE_LEVELS;
      }
    }
  }
}

export const variableHeightTowersMigration: SaveMigration = {
  version: 58,
  after: 'stores',
  apply: migrateVariableHeightTowersAndLifts,
};
