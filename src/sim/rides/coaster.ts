import type { World } from '../core/world';
import { invalidateStationSyncRatings } from './station-sync';
import { BreakdownReason } from './breakdown-reasons';
import { circuitStatus } from '../track/construction';
import { removeRideTrains, rideTrainSlots, spawnRideTrain } from '../vehicles/ride-trains';
import { VehicleState } from '../vehicles/vehicle-store';
import { RidePhase, RideState } from './ride-store';
import { RideMode } from './ride-modes';
import { RIDE_CATALOG } from './ride-types';
import type { RideType } from './ride-types';
import { RideResult } from './ride-results';
import { rideCourse } from './special-courses';

export function isTrackRide(world: World, rideId: number): boolean {
  if (!world.rides.isAlive(rideId)) return false;
  const typeId = world.rides.cols.typeId[world.rides.idToSlot[rideId]] as RideType;
  return RIDE_CATALOG[typeId]?.usesTrack === true;
}

/**
 * Open-ended Shuttle coasters with at least 2 track pieces beyond the station may be opened
 * without a passing test run so players can purposely launch trains off unfinished ramps.
 */
export function canOpenUntestedOpenShuttle(
  world: World,
  rideId: number,
  status = circuitStatus(world, rideId),
): boolean {
  if (!world.rides.isAlive(rideId)) return false;
  const slot = world.rides.idToSlot[rideId];
  return (
    status.complete &&
    !status.closed &&
    world.rides.cols.mode[slot] === RideMode.Shuttle &&
    status.pieces - status.stations >= 2
  );
}

function inActiveCycle(phase: number): boolean {
  return (
    phase === RidePhase.Loading || phase === RidePhase.Running || phase === RidePhase.Unloading
  );
}

/** Trips currently out with riders aboard, one per loaded train. */
export function loadedTrips(world: World, rideId: number): number {
  let trips = 0;
  for (const train of rideTrainSlots(world, rideId)) {
    if (world.vehicles.cols.passengers[train] > 0) trips++;
  }
  return trips;
}

/**
 * Ends the current cycle without trains coming home (track edited, train lost, ride reset):
 * riders still get off because every outstanding trip is marked completed, but no wear or
 * breakdown roll happens. Call it before the ride's trains are removed so loaded trips are seen.
 */
export function abortCycle(world: World, slot: number): void {
  const ride = world.rides.cols;
  const trips = loadedTrips(world, world.rides.slotToId[slot]);
  if (trips > 0 || inActiveCycle(ride.phase[slot])) {
    ride.cyclesCompleted[slot] += Math.max(1, trips);
    ride.guestsServed[slot] += ride.boarded[slot];
  }
  ride.boarded[slot] = 0;
  ride.waitTicks[slot] = 0;
  ride.phaseTicks[slot] = 0;
  ride.phase[slot] = ride.state[slot] === RideState.Broken ? RidePhase.Broken : RidePhase.Closed;
}

/** Takes the ride out of service because its train stalled, crashed or never came back. */
export function breakDownRide(world: World, slot: number, reason = BreakdownReason.None): void {
  const ride = world.rides.cols;
  ride.breakdownReason[slot] = reason;
  ride.lastBreakdownReason[slot] = reason;
  ride.state[slot] = RideState.Broken;
  abortCycle(world, slot);
  removeRideTrains(world, world.rides.slotToId[slot]);
  ride.breakdownCounter[slot]++;
}

/**
 * Stops a coaster whose restraints or doors are locked shut. Every train freezes where it is with
 * its riders still aboard, and stays that way until `releaseHeldTrains` after a repair.
 */
export function holdRideTrains(world: World, slot: number): void {
  const ride = world.rides.cols;
  ride.state[slot] = RideState.Broken;
  for (const train of rideTrainSlots(world, world.rides.slotToId[slot])) {
    world.vehicles.cols.state[train] = VehicleState.Stalled;
  }
  ride.breakdownCounter[slot]++;
}

/** Lets off the riders held by `holdRideTrains` and removes the trains so the ride can restart. */
export function releaseHeldTrains(world: World, slot: number): void {
  const rideId = world.rides.slotToId[slot];
  world.rides.cols.state[slot] = RideState.Closed;
  abortCycle(world, slot);
  removeRideTrains(world, rideId);
}

/**
 * Called when a ride's track changes: the earlier test no longer describes the layout, so the
 * ride closes, loses its trains and must be tested again before it can reopen.
 */
export function invalidateRideTest(world: World, rideId: number): void {
  if (!isTrackRide(world, rideId)) return;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  if (ride.state[slot] !== RideState.Broken) ride.state[slot] = RideState.Closed;
  abortCycle(world, slot);
  removeRideTrains(world, rideId);
  ride.tested[slot] = 0;
  invalidateStationSyncRatings(world);
}

/** Sends a test train around the closed circuit; the coaster system collects the result. */
export function startRideTest(world: World, rideId: number): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  if (!isTrackRide(world, rideId)) return RideResult.NotTrackRide;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  if (ride.state[slot] === RideState.Broken) return RideResult.Broken;
  if (
    ride.state[slot] === RideState.Open ||
    ride.state[slot] === RideState.Testing ||
    ride.phase[slot] === RidePhase.Running
  ) {
    return RideResult.Busy;
  }
  const incomplete =
    rideCourse(world, rideId) === 'hire' ? RideResult.DockNeedsWater : RideResult.TrackIncomplete;
  if (!circuitStatus(world, rideId).complete) return incomplete;
  removeRideTrains(world, rideId);
  if (spawnRideTrain(world, rideId, VehicleState.Testing, ride.capacity[slot]) < 0) {
    return incomplete;
  }
  ride.tested[slot] = 0;
  invalidateStationSyncRatings(world);
  ride.state[slot] = RideState.Testing;
  ride.phase[slot] = RidePhase.Running;
  return RideResult.Ok;
}

/** Ends a test run early (or discards a finished train) and returns the ride to Closed. */
export function abortRideTest(world: World, rideId: number): void {
  if (!world.rides.isAlive(rideId)) return;
  const slot = world.rides.idToSlot[rideId];
  removeRideTrains(world, rideId);
  world.rides.cols.state[slot] = RideState.Closed;
  world.rides.cols.phase[slot] = RidePhase.Closed;
}
