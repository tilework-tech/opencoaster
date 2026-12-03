import type { World } from '../../sim/core/world';
import { ElementType } from '../../sim/map/tile-map';
import { isWallScenery } from '../../sim/map/scenery';
import type { SceneryItem } from '../../sim/map/scenery';
import { RELIABILITY_MAX } from '../../sim/rides/ride-maintenance';
import { GuestState } from '../../sim/guests/guest-store';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { RideMode } from '../../sim/rides/ride-modes';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { MOW_TILE_DELAY, StaffKind, StaffOrder } from '../../sim/staff/staff-store';
import { PieceMode } from '../../sim/track/track-types';

/** Saves through version 10 stored reliability as a whole percent and had no ride modes. */
export function migratePreReliabilityRides(world: World): void {
  const rides = world.rides.cols;
  for (let slot = 0; slot < world.rides.count; slot++) {
    rides.reliabilityRaw[slot] = Math.min(RELIABILITY_MAX, rides.reliability[slot] * 256);
    rides.mode[slot] = RIDE_CATALOG[rides.typeId[slot] as RideType]?.modes[0].mode ?? 0;
  }
}

export function migrateGuestHistory(world: World, count: number): void {
  const guests = world.guests.cols;
  for (let slot = 0; slot < count; slot++) {
    guests.hunger[slot] = 255 - guests.hunger[slot];
    guests.thirst[slot] = 255 - guests.thirst[slot];
    const oldTolerance = Math.max(96, Math.min(255, guests.nauseaTolerance[slot]));
    const roll = Math.floor(((oldTolerance - 96) * 8) / 160);
    guests.nauseaTolerance[slot] = roll === 0 ? 0 : roll < 3 ? 1 : roll < 6 ? 2 : 3;
  }
  guests.visitTicks.fill(0, 0, count);
  guests.ridesTaken.fill(0, 0, count);
  guests.lastRide.fill(-1, 0, count);
  guests.litterMemory.fill(0, 0, count);
  guests.angriness.fill(0, 0, count);
}

/** Handymen who tended gardens before mowing was its own order keep mowing; hire dates start at park open. */
export function migrateStaffStats(world: World): void {
  const staff = world.staff.cols;
  for (let slot = 0; slot < world.staff.count; slot++) {
    if (
      staff.kind[slot] === StaffKind.Handyman &&
      (staff.orderFlags[slot] & (1 << StaffOrder.WaterGardens)) !== 0
    )
      staff.orderFlags[slot] |= 1 << StaffOrder.MowGrass;
    staff.mowTimeout[slot] = MOW_TILE_DELAY;
  }
}

export function migrateMissingApproachGap(world: World, count: number): void {
  world.guests.cols.approachGap.fill(0xffff, 0, count);
}

export function migrateVoucherlessGuests(world: World, count: number): void {
  world.guests.cols.voucherKind.fill(0, 0, count);
  world.guests.cols.voucherTarget.fill(-1, 0, count);
}

/** Rides with block brakes ran their trains by block section before the mode decided it. */
export function migrateBlockBrakeRides(world: World): void {
  const pieces = world.track.pieces;
  const rides = world.rides.cols;
  for (let slot = 0; slot < pieces.count; slot++) {
    if (pieces.cols.mode[slot] !== PieceMode.BlockBrake) continue;
    const rideSlot = world.rides.idToSlot[pieces.cols.rideId[slot]];
    if (rideSlot < 0) continue;
    const modes = RIDE_CATALOG[rides.typeId[rideSlot] as RideType]?.modes ?? [];
    if (modes.some((entry) => entry.mode === RideMode.ContinuousCircuitBlockSectioned))
      rides.mode[rideSlot] = RideMode.ContinuousCircuitBlockSectioned;
  }
}

export function migrateWallEdges(world: World): void {
  const map = world.map;
  for (let tile = 0; tile < map.width * map.height; tile++) {
    for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
      if (
        map.elType[element] === ElementType.SmallScenery &&
        isWallScenery(map.elData[element] as SceneryItem)
      )
        map.elFlags[element] = 0;
    }
  }
}

export function migrateFlatWaterRides(world: World): void {
  const rides = world.rides.cols;
  const waterRideIds = new Set<number>();
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (rides.typeId[slot] !== RideType.LogFlume && rides.typeId[slot] !== RideType.RiverRapids)
      continue;
    waterRideIds.add(world.rides.slotToId[slot]);
    rides.state[slot] = RideState.Closed;
    rides.phase[slot] = RidePhase.Closed;
    rides.entrancePlaced[slot] = 0;
    rides.exitPlaced[slot] = 0;
    rides.queueConnected[slot] = 0;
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
  const guests = world.guests.cols;
  for (let slot = 0; slot < world.guests.count; slot++) {
    if (!waterRideIds.has(guests.targetRide[slot])) continue;
    guests.targetRide[slot] = -1;
    guests.state[slot] = GuestState.Wandering;
  }
}
