import { hasIndependentMotion } from './car-motion';
import { VehicleKind } from './vehicle-kind';
import { hireLakeBoatLimit, resetHireBoatMotion } from '../rides/boat-hire';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import type { World } from '../core/world';
import { RideState } from '../rides/ride-store';
import {
  GO_KART_LANE_SWING,
  MAX_GO_KARTS,
  goKartGridPlacement,
  isGoKartsType,
} from '../rides/go-karts';
import { spawnTrain, VehicleState } from './vehicle-store';
import { syncVehicleTracks, VehicleTrackRegistry } from './vehicle-track';
import type { VehicleTrack } from './vehicle-track';
import { CAR_LENGTH_Q8 } from './vehicle-system';
import { MAX_TRAINS_PER_RIDE, trainLimit } from './train-limit';

export { MAX_TRAINS_PER_RIDE };

/** Dispatch is driven by the ride's own operating rules, so the train never self-dispatches. */
const RIDE_MANAGED_MIN_WAIT = 0xffff;
/** Empty mass of one car; riders add `PASSENGER_MASS` each, so loaded trains run more freely. */
export const CAR_MASS = 1800;
export const RIDERS_PER_CAR = 4;
/** Most cars a train can have, before the station length limits it further. */
export const MAX_CARS = 5;

export function carsForCapacity(capacity: number): number {
  return Math.max(1, Math.min(MAX_CARS, Math.ceil(capacity / RIDERS_PER_CAR)));
}

/** Slot of the first train belonging to the ride, or -1. */
export function findRideTrain(world: World, rideId: number): number {
  const cols = world.vehicles.cols;
  for (let slot = 0; slot < world.vehicles.count; slot++) {
    if (cols.rideId[slot] === rideId) return slot;
  }
  return -1;
}

/** Slots of every train belonging to the ride, in slot order. */
export function rideTrainSlots(world: World, rideId: number): number[] {
  const out: number[] = [];
  const cols = world.vehicles.cols;
  for (let slot = 0; slot < world.vehicles.count; slot++) {
    if (cols.rideId[slot] === rideId) out.push(slot);
  }
  return out;
}

function positionTrainAtStation(
  world: World,
  track: VehicleTrack,
  slot: number,
  state: VehicleState.Waiting | VehicleState.Testing,
): void {
  const waiting = state === VehicleState.Waiting && track.stationEndSegment >= 0;
  const wrapsToStart = waiting && track.stationEndSegment >= track.segmentLengths.length;
  const atEnd = waiting && !wrapsToStart;
  const segment = atEnd ? track.stationEndSegment : wrapsToStart ? 0 : track.stationSegment;
  const point = segment * 3;
  const cols = world.vehicles.cols;
  cols.trackPos[slot] = track.cumulativeLengthsQ8[segment];
  cols.x[slot] = track.points[point];
  cols.y[slot] = track.points[point + 1];
  cols.z[slot] = track.points[point + 2];
  cols.lastSegment[slot] = atEnd ? segment - 1 : wrapsToStart ? 0xffff : segment;
  if (track.serviceLoop === 'hire') resetHireBoatMotion(cols, slot);
}

function segmentAtPosQ8(track: VehicleTrack, positionQ8: number): number {
  const cumulative = track.cumulativeLengthsQ8;
  let low = 0;
  let high = cumulative.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (positionQ8 >= cumulative[mid]) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Places a single racing kart onto its staggered 2-lane starting grid slot. */
export function positionGoKartOnGrid(
  world: World,
  track: VehicleTrack,
  slot: number,
  kartIndex: number,
): void {
  const { trackPosQ8, laneSwing } = goKartGridPlacement(track, kartIndex);
  const clamped = Math.min(Math.max(0, trackPosQ8), Math.max(0, track.totalLengthQ8 - 1));
  const segment = segmentAtPosQ8(track, clamped);
  const p = segment * 3;
  const segLenQ8 = Math.max(1, track.segmentLengths[segment] << 8);
  const localQ8 = Math.max(0, Math.min(segLenQ8, clamped - track.cumulativeLengthsQ8[segment]));
  const cols = world.vehicles.cols;
  cols.trackPos[slot] = clamped;
  cols.x[slot] =
    track.points[p] + Math.trunc(((track.points[p + 3] - track.points[p]) * localQ8) / segLenQ8);
  cols.y[slot] =
    track.points[p + 1] +
    Math.trunc(((track.points[p + 4] - track.points[p + 1]) * localQ8) / segLenQ8);
  cols.z[slot] =
    track.points[p + 2] +
    Math.trunc(((track.points[p + 5] - track.points[p + 2]) * localQ8) / segLenQ8);
  cols.speed[slot] = 0;
  cols.swing[slot] = laneSwing;
  cols.spin[slot] = kartIndex;
  cols.lastSegment[slot] = segment;
  cols.completedCircuits[slot] = 0;
  cols.distanceTravelled[slot] = 0;
  cols.dispatchTicks[slot] = 0;
}

/** Spawns a 2-lane starting grid of `count` independent racing karts for a Go-Karts ride. */
export function spawnGoKartGrid(world: World, rideId: number, count: number): number[] {
  const tracks = (world.vehicleTracks ??= new VehicleTrackRegistry());
  syncVehicleTracks(world, tracks);
  const track = tracks.get(rideId);
  if (!track || track.stationSegment < 0) return [];
  const slots: number[] = [];
  for (let i = 0; i < count; i++) {
    const slot = spawnTrain(world, {
      rideId,
      state: VehicleState.Waiting,
      capacity: 1,
      minWaitTicks: RIDE_MANAGED_MIN_WAIT,
      mass: CAR_MASS,
      carCount: 1,
    });
    if (slot < 0) break;
    positionGoKartOnGrid(world, track, slot, i);
    slots.push(slot);
  }
  return slots;
}

export function removeRideTrains(world: World, rideId: number): void {
  for (let slot = world.vehicles.count - 1; slot >= 0; slot--) {
    if (world.vehicles.cols.rideId[slot] === rideId) world.vehicles.despawnSlot(slot);
  }
}

/**
 * Puts a train in the ride's station: a `Waiting` train stands at the platform's far end ready to
 * load; a `Testing` train starts its lap at the platform's near end. Returns the vehicle slot, or
 * -1 when the ride has no station.
 */
export function spawnRideTrain(
  world: World,
  rideId: number,
  state: VehicleState.Waiting | VehicleState.Testing,
  capacity: number,
): number {
  const tracks = (world.vehicleTracks ??= new VehicleTrackRegistry());
  syncVehicleTracks(world, tracks);
  const track = tracks.get(rideId);
  if (!track || track.stationSegment < 0) return -1;
  const rideSlot = world.rides.idToSlot[rideId];
  const isGoKarts = rideSlot >= 0 && isGoKartsType(world.rides.cols.typeId[rideSlot]);
  const carCount = isGoKarts ? 1 : carsForCapacity(capacity > 0 ? capacity : 16);
  const slot = spawnTrain(world, {
    rideId,
    state,
    capacity: isGoKarts ? 1 : capacity,
    minWaitTicks: RIDE_MANAGED_MIN_WAIT,
    mass: carCount * CAR_MASS,
    carCount,
  });
  if (slot < 0) return -1;
  positionTrainAtStation(world, track, slot, state);
  if (isGoKarts) {
    world.vehicles.cols.swing[slot] = -GO_KART_LANE_SWING;
    world.vehicles.cols.spin[slot] = 0;
  }
  return slot;
}

function currentTrack(world: World, rideId: number): VehicleTrack | undefined {
  const tracks = (world.vehicleTracks ??= new VehicleTrackRegistry());
  syncVehicleTracks(world, tracks);
  return tracks.get(rideId);
}

/** Restores parked trains and test runs from saves without independent car motion. */
export function repairSavedRideTrains(world: World, resumeIndependentMotion: boolean): void {
  const vehicles = world.vehicles.cols;
  const rides = world.rides.cols;
  const parked: number[] = [];
  for (let slot = 0; slot < world.vehicles.count; slot++) {
    const rideSlot = world.rides.idToSlot[vehicles.rideId[slot]];
    if (rideSlot < 0) continue;
    const rideState = rides.state[rideSlot];
    if (resumeIndependentMotion && vehicles.state[slot] === VehicleState.Testing) {
      const kind = RIDE_CATALOG[rides.typeId[rideSlot] as RideType]?.trackRules?.vehicle;
      if (hasIndependentMotion(kind ?? VehicleKind.Standard)) continue;
    }
    if (
      (rideState === RideState.Closed ||
        rideState === RideState.Testing ||
        rideState === RideState.Open) &&
      (vehicles.state[slot] === VehicleState.Waiting ||
        vehicles.state[slot] === VehicleState.Testing)
    )
      parked.push(slot);
  }
  if (parked.length === 0) return;

  const tracks = (world.vehicleTracks ??= new VehicleTrackRegistry());
  syncVehicleTracks(world, tracks);
  for (const slot of parked) {
    const rideId = vehicles.rideId[slot];
    const state = vehicles.state[slot];
    const track = tracks.get(rideId);
    if (!track || track.stationSegment < 0) continue;

    if (track.vehicle === VehicleKind.GoKart && state === VehicleState.Waiting) {
      positionGoKartOnGrid(world, track, slot, vehicles.spin[slot]);
      continue;
    }
    positionTrainAtStation(world, track, slot, state);
    vehicles.speed[slot] = 0;
  }
}

/** Longest train the ride's station platform holds: the cars must all stand inside it. */
export function maxCarsForRide(world: World, rideId: number): number {
  const slot = world.rides.idToSlot[rideId];
  if (slot >= 0 && isGoKartsType(world.rides.cols.typeId[slot])) return 1;
  const track = currentTrack(world, rideId);
  if (!track || track.stationSegment < 0 || track.stationEndQ8 < 0) return MAX_CARS;
  const platform = track.stationEndQ8 - track.cumulativeLengthsQ8[track.stationSegment];
  return Math.max(1, Math.min(MAX_CARS, Math.floor(platform / CAR_LENGTH_Q8)));
}

/** Block sections of the ride's circuit; 0 unless it runs block-sectioned. */
export function blockSectionsForRide(world: World, rideId: number): number {
  return currentTrack(world, rideId)?.boundariesQ8.length ?? 0;
}

/**
 * Most trains the ride runs at once: its block sections in block-sectioned mode, else the track
 * length over the train length (see `trainLimit`).
 */
export function maxTrainsForRide(world: World, rideId: number): number {
  const track = currentTrack(world, rideId);
  if (!track || track.serviceLoop === 'lift') return 1;
  if (track.serviceLoop === 'hire') return hireLakeBoatLimit(world, rideId);
  const slot = world.rides.idToSlot[rideId];
  if (slot >= 0 && isGoKartsType(world.rides.cols.typeId[slot])) {
    return track.loop ? MAX_GO_KARTS : 1;
  }
  return trainLimit({
    blockSectioned: track.blockSectioned,
    sections: track.boundariesQ8.length,
    loop: track.loop && !track.shuttle,
    cars: carsForCapacity(world.rides.cols.capacity[slot]),
    trackLengthQ8: track.totalLengthQ8,
  });
}
