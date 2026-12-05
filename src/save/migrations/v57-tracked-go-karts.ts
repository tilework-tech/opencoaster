import { GuestState } from '../../sim/guests/guest-store';
import { DEFAULT_RACE_LAPS } from '../../sim/rides/go-karts';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { RideType } from '../../sim/rides/ride-types';
import type { SaveMigration } from './types';

/**
 * Save version 57 converts Go-Karts from a 1x1 flat ride to a piece-by-piece tracked racing ride
 * and appends `raceLaps` to the ride store.
 *
 * Legacy flat Go-Karts rides (which have no track pieces) are safely closed and reset so saves load
 * cleanly without crashing, allowing players to lay a custom track or demolish the old site.
 */
export const trackedGoKartsMigration: SaveMigration = {
  version: 57,
  appendedColumns: { rides: 1 },
  after: 'stores',
  apply(world) {
    const rides = world.rides.cols;
    const trackedRideIds = new Set<number>();
    const pieces = world.track.pieces;
    for (let slot = 0; slot < pieces.count; slot++) {
      trackedRideIds.add(pieces.cols.rideId[slot]);
    }

    const legacyFlatGoKarts = new Set<number>();
    for (let slot = 0; slot < world.rides.count; slot++) {
      if (rides.typeId[slot] !== RideType.GoKarts) continue;
      if (rides.raceLaps[slot] === 0) rides.raceLaps[slot] = DEFAULT_RACE_LAPS;
      const rideId = world.rides.slotToId[slot];
      if (trackedRideIds.has(rideId)) continue;

      legacyFlatGoKarts.add(rideId);
      rides.state[slot] = RideState.Closed;
      rides.phase[slot] = RidePhase.Closed;
      rides.entrancePlaced[slot] = 0;
      rides.exitPlaced[slot] = 0;
      rides.queueConnected[slot] = 0;
      rides.queueLineTiles[slot] = 0;
      rides.queueLength[slot] = 0;
      rides.boarded[slot] = 0;
      rides.tested[slot] = 0;
      rides.excitement[slot] = 0;
      rides.intensity[slot] = 0;
      rides.nausea[slot] = 0;
      rides.testMaxSpeed[slot] = 0;
      rides.testMaxPositiveG[slot] = 0;
      rides.testMaxNegativeG[slot] = 0;
      rides.testMaxLateralG[slot] = 0;
      rides.testDropCount[slot] = 0;
      rides.testHighestDrop[slot] = 0;
      rides.testInversionCount[slot] = 0;
      rides.testDurationTicks[slot] = 0;
      rides.testAverageSpeed[slot] = 0;
      rides.testRideLength[slot] = 0;
      rides.testAirtimeTicks[slot] = 0;
    }

    if (legacyFlatGoKarts.size > 0) {
      const guests = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        if (!legacyFlatGoKarts.has(guests.targetRide[slot])) continue;
        guests.targetRide[slot] = -1;
        guests.state[slot] = GuestState.Wandering;
      }
    }
  },
};
