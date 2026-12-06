import type { World } from '../core/world';
import { getTrackPath } from '../track/track-path';
import { RideMode } from '../rides/ride-modes';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import { VehicleKind } from './vehicle-kind';
import {
  createVehicleTrackFromPath,
  shuttleMirrorQ8,
  VehicleSegmentFlag,
  type VehicleTrack,
} from './vehicle-track';

/** Stride of `RideTrackTelemetry.segments`: x1, y1, z1, x2, y2, z2, speedQ8, verticalGQ8, lateralGQ8. */
export const TRACK_TELEMETRY_SEGMENT_STRIDE = 9;

export interface TrackPieceTelemetry {
  readonly pieceId: number;
  /** Peak speed recorded on this piece, in Q8 world units per tick. */
  readonly maxSpeedQ8: number;
  /** Representative (average) speed on this piece, in Q8 world units per tick. */
  readonly avgSpeedQ8: number;
  /** Peak positive vertical G on this piece, in Q8 G (256 = 1.0 G). */
  readonly maxVerticalGQ8: number;
  /** Most negative (lowest) vertical G on this piece, in Q8 G. */
  readonly minVerticalGQ8: number;
  /** Dominant vertical G for piece-level coloring (picks negative airtime if below 0 G, else peak positive). */
  readonly verticalGQ8: number;
  /** Peak absolute lateral G on this piece, in Q8 G. */
  readonly maxLateralGQ8: number;
}

export interface RideTrackTelemetry {
  readonly rideId: number;
  readonly trackVersion: number;
  readonly source: 'live-test' | 'simulated';
  /** One entry per unique track pieceId along the circuit. */
  readonly pieces: readonly TrackPieceTelemetry[];
  /**
   * Stride-9 Int32Array of sub-segments along the circuit:
   * `[x1, y1, z1, x2, y2, z2, speedQ8, verticalGQ8, lateralGQ8]`.
   */
  readonly segments: Int32Array;
  /** Stable track pieceId for each sub-segment in `segments`. */
  readonly pieceIds: Int32Array;
  readonly minSpeedQ8: number;
  readonly maxSpeedQ8: number;
  readonly minVerticalGQ8: number;
  readonly maxVerticalGQ8: number;
  readonly maxLateralGQ8: number;
}

const Q8 = 256;
const GRAVITY_Q8 = 32;
const FRICTION_SCALE = 4;
const ROLLING_FRICTION_Q10_AT_1024 = 16;
const CAR_LENGTH_Q8 = 48 * Q8;
const CAR_MASS = 1800;
const RIDERS_PER_CAR = 4;
const MAX_CARS = 5;
const DRAG_DIVISOR = 1 << 22;
const LIFT_SPEED_Q8 = 1280;
const CABLE_LIFT_SPEED_Q8 = 3 * LIFT_SPEED_Q8;
const WATER_CURRENT_SPEED_Q8 = 768;
const LAUNCH_SPEED_Q8 = 4096;
const LAUNCH_ACCEL_Q8 = 96;
const BRAKE_SPEED_Q8 = 512;
const STATION_DRIVE_Q8 = 512;
const BRAKE_DECEL_Q8 = 160;
const OPEN_BLOCK_SPEED_Q8 = 4 * Q8;
const REVERSER_SPEED_Q8 = 768;
const HOLD_TICKS = 90;
const MAX_SIM_TICKS = 12_000;
const STALL_LIMIT_TICKS = 120;

function integerSqrt(value: number): number {
  if (value <= 0) return 0;
  let x = value;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(value / x)) / 2);
  }
  return x;
}

function segmentAt(track: VehicleTrack, positionQ8: number): number {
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

function carSegment(track: VehicleTrack, positionQ8: number, offsetQ8: number): number {
  let at = positionQ8 - offsetQ8;
  if (at < 0) at = track.loop ? at + track.totalLengthQ8 : 0;
  return segmentAt(track, Math.min(at, track.totalLengthQ8 - 1));
}

function slopeAcceleration(track: VehicleTrack, segment: number): number {
  const point = segment * 3;
  const dz = track.points[point + 5] - track.points[point + 2];
  return Math.trunc((-dz * GRAVITY_Q8) / track.segmentLengths[segment]);
}

function curveGQ8(speedQ8: number, curvatureQ8: number, shift: number): number {
  return Math.trunc((speedQ8 * speedQ8 * curvatureQ8) / (Q8 * GRAVITY_Q8 * (1 << shift)));
}

function verticalGravityGQ8(track: VehicleTrack, segment: number): number {
  const point = segment * 3;
  const dx = track.points[point + 3] - track.points[point];
  const dy = track.points[point + 4] - track.points[point + 1];
  const horizontalLength = integerSqrt(dx * dx + dy * dy);
  return Math.trunc((horizontalLength * Q8) / track.segmentLengths[segment]);
}

/**
 * Computes rider-frame vertical and absolute lateral specific forces in Q8 G (256 = 1.0 G),
 * matching `vehicle-system.ts` bit-for-bit.
 */
export function computeTrackSegmentForces(
  track: VehicleTrack,
  segment: number,
  speedQ8: number,
  swingQ8 = 0,
): { verticalGQ8: number; lateralGQ8: number } {
  const orientationSign = track.invertedSegments[segment] ? -1 : 1;
  const sinB = track.bankSinQ8[segment];
  const cosB = track.bankCosQ8[segment];
  const normalG =
    verticalGravityGQ8(track, segment) +
    curveGQ8(speedQ8, track.verticalCurvatureQ8[segment], track.curvatureShift);
  const sideG = curveGQ8(speedQ8, track.lateralCurvatureQ8[segment], track.curvatureShift);
  const verticalG =
    (Math.trunc((normalG * cosB) / Q8) + Math.trunc((sideG * sinB) / Q8)) * orientationSign;
  const signedLateralG = Math.trunc((sideG * cosB) / Q8) - Math.trunc((normalG * sinB) / Q8);
  const lateralG = Math.abs(
    track.vehicle === VehicleKind.Swinging ? signedLateralG - swingQ8 : signedLateralG,
  );
  return {
    verticalGQ8: Math.max(-0x8000, Math.min(0x7fff, verticalG)),
    lateralGQ8: Math.min(0xffff, lateralG),
  };
}

function controlSpeed(flags: number, speed: number, timeQ8: number): number {
  if (flags & VehicleSegmentFlag.WaterCurrent && !(flags & VehicleSegmentFlag.StationDrive))
    speed = Math.max(speed, WATER_CURRENT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.StationDrive) return Math.max(speed, STATION_DRIVE_Q8);
  if (flags & VehicleSegmentFlag.CableLift) return Math.max(speed, CABLE_LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.ChainLift) return Math.max(speed, LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.WaterLift) return Math.max(speed, LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.Launch) {
    return Math.min(LAUNCH_SPEED_Q8, speed + Math.trunc((LAUNCH_ACCEL_Q8 * timeQ8) / Q8));
  }
  if (flags & VehicleSegmentFlag.Brake) {
    return Math.min(
      speed,
      Math.max(BRAKE_SPEED_Q8, speed - Math.trunc((BRAKE_DECEL_Q8 * timeQ8) / Q8)),
    );
  }
  if (flags & VehicleSegmentFlag.Reverser) {
    return Math.min(
      speed,
      Math.max(REVERSER_SPEED_Q8, speed - Math.trunc((BRAKE_DECEL_Q8 * timeQ8) / Q8)),
    );
  }
  if (flags & VehicleSegmentFlag.Block) return Math.min(speed, OPEN_BLOCK_SPEED_Q8);
  return speed;
}

function speedChange(driving: number, rollingFriction: number, timeQ8: number): number {
  const friction = Math.trunc((rollingFriction * timeQ8) / (Q8 * FRICTION_SCALE));
  return Math.trunc((driving * timeQ8) / Q8) - friction;
}

function trainFlags(
  track: VehicleTrack,
  cars: number,
  positionQ8: number,
  headSegment: number,
): number {
  let flags = track.segmentFlags[headSegment];
  for (let car = 1; car < cars; car++) {
    flags |= track.segmentFlags[carSegment(track, positionQ8, car * CAR_LENGTH_Q8)];
  }
  return flags;
}

function trainSlopeAcceleration(
  track: VehicleTrack,
  cars: number,
  positionQ8: number,
  headSegment: number,
): number {
  let total = slopeAcceleration(track, headSegment);
  for (let car = 1; car < cars; car++) {
    total += slopeAcceleration(track, carSegment(track, positionQ8, car * CAR_LENGTH_Q8));
  }
  return cars > 1 ? Math.trunc(total / cars) : total;
}

interface PendingLiveRecording {
  trackVersion: number;
  segmentCount: number;
  points: Int32Array;
  pieceIds: Int32Array;
  speedQ8: Int32Array;
  verticalGQ8: Int32Array;
  lateralGQ8: Int32Array;
  sampled: Uint8Array;
}

interface WorldTelemetryCache {
  pending: Map<number, PendingLiveRecording>;
  finalized: Map<number, RideTrackTelemetry>;
}

const telemetryByWorld = new WeakMap<World, WorldTelemetryCache>();

function worldCache(world: World): WorldTelemetryCache {
  let cache = telemetryByWorld.get(world);
  if (!cache) {
    cache = { pending: new Map(), finalized: new Map() };
    telemetryByWorld.set(world, cache);
  }
  return cache;
}

/** Builds a `RideTrackTelemetry` summary from per-segment arrays. */
function buildTelemetryResult(
  rideId: number,
  trackVersion: number,
  source: 'live-test' | 'simulated',
  points: Int32Array,
  pieceIds: Int32Array,
  segSpeedQ8: Int32Array,
  segVertGQ8: Int32Array,
  segLatGQ8: Int32Array,
  sampled: Uint8Array,
): RideTrackTelemetry {
  const segCount = segSpeedQ8.length;
  // Backfill any skipped segments from nearest sampled neighbour so the ribbon is continuous.
  let lastSpeed = STATION_DRIVE_Q8;
  let lastVert = Q8;
  let lastLat = 0;
  for (let i = 0; i < segCount; i++) {
    if (sampled[i]) {
      lastSpeed = segSpeedQ8[i];
      lastVert = segVertGQ8[i];
      lastLat = segLatGQ8[i];
    } else {
      segSpeedQ8[i] = lastSpeed;
      segVertGQ8[i] = lastVert;
      segLatGQ8[i] = lastLat;
    }
  }

  const segments = new Int32Array(segCount * TRACK_TELEMETRY_SEGMENT_STRIDE);
  const pieceMap = new Map<
    number,
    {
      speedSum: number;
      count: number;
      maxSpeedQ8: number;
      maxVerticalGQ8: number;
      minVerticalGQ8: number;
      maxLateralGQ8: number;
    }
  >();

  let minSpeedQ8 = Infinity;
  let maxSpeedQ8 = 0;
  let minVerticalGQ8 = Infinity;
  let maxVerticalGQ8 = -Infinity;
  let maxLateralGQ8 = 0;

  for (let i = 0; i < segCount; i++) {
    const p = i * 3;
    const o = i * TRACK_TELEMETRY_SEGMENT_STRIDE;
    const speed = segSpeedQ8[i];
    const vert = segVertGQ8[i];
    const lat = segLatGQ8[i];
    segments[o] = points[p];
    segments[o + 1] = points[p + 1];
    segments[o + 2] = points[p + 2];
    segments[o + 3] = points[p + 3];
    segments[o + 4] = points[p + 4];
    segments[o + 5] = points[p + 5];
    segments[o + 6] = speed;
    segments[o + 7] = vert;
    segments[o + 8] = lat;

    if (speed < minSpeedQ8) minSpeedQ8 = speed;
    if (speed > maxSpeedQ8) maxSpeedQ8 = speed;
    if (vert < minVerticalGQ8) minVerticalGQ8 = vert;
    if (vert > maxVerticalGQ8) maxVerticalGQ8 = vert;
    if (lat > maxLateralGQ8) maxLateralGQ8 = lat;

    const pieceId = pieceIds[i];
    if (pieceId < 0) continue;
    let agg = pieceMap.get(pieceId);
    if (!agg) {
      agg = {
        speedSum: 0,
        count: 0,
        maxSpeedQ8: 0,
        maxVerticalGQ8: -Infinity,
        minVerticalGQ8: Infinity,
        maxLateralGQ8: 0,
      };
      pieceMap.set(pieceId, agg);
    }
    agg.speedSum += speed;
    agg.count++;
    if (speed > agg.maxSpeedQ8) agg.maxSpeedQ8 = speed;
    if (vert > agg.maxVerticalGQ8) agg.maxVerticalGQ8 = vert;
    if (vert < agg.minVerticalGQ8) agg.minVerticalGQ8 = vert;
    if (lat > agg.maxLateralGQ8) agg.maxLateralGQ8 = lat;
  }

  const pieces: TrackPieceTelemetry[] = [];
  for (const [pieceId, agg] of pieceMap) {
    // Choose the most notable vertical G for piece tinting: strong airtime (< -0.15G) stands out
    // unless the same piece also pulls heavy positive G (> 2.5G).
    const verticalGQ8 =
      agg.minVerticalGQ8 < -38 && agg.maxVerticalGQ8 < 640
        ? agg.minVerticalGQ8
        : agg.maxVerticalGQ8;
    pieces.push({
      pieceId,
      maxSpeedQ8: agg.maxSpeedQ8,
      avgSpeedQ8: Math.round(agg.speedSum / Math.max(1, agg.count)),
      maxVerticalGQ8: agg.maxVerticalGQ8,
      minVerticalGQ8: agg.minVerticalGQ8,
      verticalGQ8,
      maxLateralGQ8: agg.maxLateralGQ8,
    });
  }

  return {
    rideId,
    trackVersion,
    source,
    pieces,
    segments,
    pieceIds: pieceIds.slice(),
    minSpeedQ8: Number.isFinite(minSpeedQ8) ? minSpeedQ8 : 0,
    maxSpeedQ8,
    minVerticalGQ8: Number.isFinite(minVerticalGQ8) ? minVerticalGQ8 : Q8,
    maxVerticalGQ8: Number.isFinite(maxVerticalGQ8) ? maxVerticalGQ8 : Q8,
    maxLateralGQ8,
  };
}

/** Records a live sample from `vehicle-system.ts` while a coaster test train traverses a segment. */
export function recordLiveTestTelemetrySample(
  world: World,
  track: VehicleTrack,
  segment: number,
  speedQ8: number,
  verticalGQ8: number,
  lateralGQ8: number,
): void {
  const segCount = track.segmentLengths.length;
  if (segment < 0 || segment >= segCount) return;
  const cache = worldCache(world);
  let rec = cache.pending.get(track.rideId);
  if (!rec || rec.trackVersion !== track.sourceVersion || rec.segmentCount !== segCount) {
    rec = {
      trackVersion: track.sourceVersion,
      segmentCount: segCount,
      points: track.points.slice(),
      pieceIds: track.pieceIds.slice(),
      speedQ8: new Int32Array(segCount),
      verticalGQ8: new Int32Array(segCount),
      lateralGQ8: new Int32Array(segCount),
      sampled: new Uint8Array(segCount),
    };
    cache.pending.set(track.rideId, rec);
  }
  if (!rec.sampled[segment]) {
    rec.speedQ8[segment] = speedQ8;
    rec.verticalGQ8[segment] = verticalGQ8;
    rec.lateralGQ8[segment] = lateralGQ8;
    rec.sampled[segment] = 1;
  } else {
    // On shuttle return legs or multi-tick crossings, keep the highest speed and most extreme G.
    if (speedQ8 > rec.speedQ8[segment]) rec.speedQ8[segment] = speedQ8;
    if (Math.abs(verticalGQ8 - Q8) > Math.abs(rec.verticalGQ8[segment] - Q8))
      rec.verticalGQ8[segment] = verticalGQ8;
    if (lateralGQ8 > rec.lateralGQ8[segment]) rec.lateralGQ8[segment] = lateralGQ8;
  }
}

/** Commits recorded live test telemetry for `rideId` when its test run passes. */
export function finalizeLiveTestTelemetry(world: World, rideId: number): void {
  const cache = telemetryByWorld.get(world);
  if (!cache) return;
  const rec = cache.pending.get(rideId);
  if (!rec) return;
  cache.pending.delete(rideId);
  const telemetry = buildTelemetryResult(
    rideId,
    rec.trackVersion,
    'live-test',
    rec.points,
    rec.pieceIds,
    rec.speedQ8,
    rec.verticalGQ8,
    rec.lateralGQ8,
    rec.sampled,
  );
  cache.finalized.set(rideId, telemetry);
}

/** Clears cached telemetry for a ride (e.g. when a test starts fresh or fails). */
export function resetLiveTestTelemetry(world: World, rideId: number): void {
  telemetryByWorld.get(world)?.pending.delete(rideId);
}

function buildReadOnlyTrack(world: World, rideId: number): VehicleTrack | null {
  const slot = world.rides.idToSlot[rideId];
  if (slot < 0 || !world.rides.isAlive(rideId)) return null;
  const typeId = world.rides.cols.typeId[slot] as RideType;
  const def = RIDE_CATALOG[typeId];
  if (!def?.usesTrack) return null;
  const isShuttle = world.rides.cols.mode[slot] === RideMode.Shuttle;
  const isClosed = world.track.closed[rideId] === 1;
  if (!isClosed && !isShuttle) return null;
  const path = getTrackPath(world, rideId);
  if (!path || path.x.length < 2) return null;
  const existing = world.vehicleTracks?.get(rideId);
  if (
    existing &&
    existing.sourceVersion === path.version &&
    existing.pieceIds.length === existing.segmentLengths.length
  ) {
    return existing;
  }
  return createVehicleTrackFromPath(world, path);
}

/**
 * Deterministically simulates a single test train around the ride's circuit using the exact
 * vehicle-system physics equations so prebuilt coasters and Save v59 parks display accurate
 * speed and G-force heatmaps immediately without needing a save format change.
 */
export function simulateRideTrackTelemetry(
  world: World,
  rideId: number,
): RideTrackTelemetry | null {
  const slot = world.rides.idToSlot[rideId];
  if (slot < 0 || !world.rides.isAlive(rideId)) return null;
  const track = buildReadOnlyTrack(world, rideId);
  if (!track || track.segmentLengths.length === 0) return null;

  const segCount = track.segmentLengths.length;
  const segSpeedQ8 = new Int32Array(segCount);
  const segVertGQ8 = new Int32Array(segCount);
  const segLatGQ8 = new Int32Array(segCount);
  const sampled = new Uint8Array(segCount);

  const rideCols = world.rides.cols;
  const requestedCars = rideCols.carsPerTrain[slot];
  const cars =
    requestedCars > 0
      ? Math.min(MAX_CARS, requestedCars)
      : Math.max(1, Math.min(MAX_CARS, Math.ceil(rideCols.capacity[slot] / RIDERS_PER_CAR)));
  const mass = Math.max(64, cars * CAR_MASS);
  const rollingFriction = Math.max(1, Math.trunc((ROLLING_FRICTION_Q10_AT_1024 * 1024) / mass));

  const startSegment = track.stationSegment >= 0 ? track.stationSegment : 0;
  let position = track.cumulativeLengthsQ8[startSegment];
  let segment = startSegment;
  let speed = 0;
  let lastSegment = startSegment;
  let holdTicks = 0;
  let stallTicks = 0;
  let leftStation = false;

  const recordSeg = (seg: number, spd: number): void => {
    const forces = computeTrackSegmentForces(track, seg, spd, 0);
    if (!sampled[seg]) {
      segSpeedQ8[seg] = spd;
      segVertGQ8[seg] = forces.verticalGQ8;
      segLatGQ8[seg] = forces.lateralGQ8;
      sampled[seg] = 1;
    } else {
      if (spd > segSpeedQ8[seg]) segSpeedQ8[seg] = spd;
      if (Math.abs(forces.verticalGQ8 - Q8) > Math.abs(segVertGQ8[seg] - Q8))
        segVertGQ8[seg] = forces.verticalGQ8;
      if (forces.lateralGQ8 > segLatGQ8[seg]) segLatGQ8[seg] = forces.lateralGQ8;
    }
  };

  recordSeg(segment, STATION_DRIVE_Q8);

  for (let tick = 0; tick < MAX_SIM_TICKS; tick++) {
    let timeRemaining = Q8;
    let guard = 0;
    let currentSpeed = speed;
    let nextPosition = position;

    // Holding brake pause
    if (track.holdEndsQ8.length > 0) {
      const behind =
        nextPosition > 0 ? nextPosition - 1 : track.loop ? track.totalLengthQ8 - 1 : -1;
      const onBrake =
        behind >= 0 &&
        (track.segmentFlags[segmentAt(track, behind)] & VehicleSegmentFlag.HoldingBrake) !== 0;
      if (!onBrake) holdTicks = 0;
      else if (currentSpeed === 0 && holdTicks < HOLD_TICKS && ++holdTicks === HOLD_TICKS) {
        currentSpeed = OPEN_BLOCK_SPEED_Q8;
      }
    }

    let finished = false;
    while (timeRemaining > 0 && nextPosition < track.totalLengthQ8 && guard++ < segCount) {
      const speedDrag = Math.trunc((currentSpeed * currentSpeed) / DRAG_DIVISOR);
      const flags = trainFlags(track, cars, nextPosition, segment);
      const driving = trainSlopeAcceleration(track, cars, nextPosition, segment) - speedDrag;
      let segEndSpeed = Math.max(
        0,
        currentSpeed + speedChange(driving, rollingFriction, timeRemaining),
      );
      segEndSpeed =
        track.driveSpeedQ8 && !(flags & (VehicleSegmentFlag.Brake | VehicleSegmentFlag.Block))
          ? track.driveSpeedQ8
          : controlSpeed(flags, segEndSpeed, timeRemaining);

      const averageSpeed = Math.trunc((currentSpeed + segEndSpeed) / 2);
      const availableDistance = Math.trunc((averageSpeed * timeRemaining) / Q8);
      const boundary = track.cumulativeLengthsQ8[segment + 1];
      const distanceToBoundary = boundary - nextPosition;

      if (availableDistance < distanceToBoundary) {
        nextPosition += availableDistance;
        currentSpeed = segEndSpeed;
        recordSeg(segment, currentSpeed);
        break;
      }

      const timeToBoundary = Math.min(
        timeRemaining,
        Math.max(1, Math.ceil((distanceToBoundary * Q8) / Math.max(averageSpeed, 1))),
      );
      const exitSpeed = Math.max(
        0,
        currentSpeed + speedChange(driving, rollingFriction, timeToBoundary),
      );
      currentSpeed =
        track.driveSpeedQ8 && !(flags & (VehicleSegmentFlag.Brake | VehicleSegmentFlag.Block))
          ? track.driveSpeedQ8
          : controlSpeed(flags, exitSpeed, timeToBoundary);
      nextPosition = boundary;
      timeRemaining -= timeToBoundary;
      recordSeg(segment, currentSpeed);

      if (nextPosition >= track.totalLengthQ8) {
        if (track.loop) {
          nextPosition = 0;
          segment = 0;
        } else {
          finished = true;
          break;
        }
      } else {
        segment = segment + 1;
      }

      const enteredFlags = track.segmentFlags[segment];
      if (!(enteredFlags & VehicleSegmentFlag.StationDrive)) leftStation = true;
      if (
        leftStation &&
        enteredFlags & VehicleSegmentFlag.Station &&
        track.loop &&
        lastSegment !== segment
      ) {
        finished = true;
        break;
      }
      if (track.shuttle && enteredFlags & VehicleSegmentFlag.Buffer) {
        nextPosition = shuttleMirrorQ8(track, nextPosition, cars * CAR_LENGTH_Q8);
        segment = segmentAt(track, Math.min(nextPosition, track.totalLengthQ8 - 1));
        currentSpeed = 0;
        break;
      }
      lastSegment = segment;
    }

    if (finished) break;

    if (currentSpeed === 0) {
      if (track.shuttle && slopeAcceleration(track, segment) < 0) {
        nextPosition = shuttleMirrorQ8(track, nextPosition, cars * CAR_LENGTH_Q8);
        segment = segmentAt(track, Math.min(nextPosition, track.totalLengthQ8 - 1));
      } else if (++stallTicks > STALL_LIMIT_TICKS) {
        break;
      }
    } else {
      stallTicks = 0;
    }

    position = nextPosition;
    speed = currentSpeed;
  }

  return buildTelemetryResult(
    rideId,
    track.sourceVersion,
    'simulated',
    track.points,
    track.pieceIds,
    segSpeedQ8,
    segVertGQ8,
    segLatGQ8,
    sampled,
  );
}

/**
 * Returns per-segment and per-piece telemetry for `rideId`, preferring a completed live test
 * run for the current track version and falling back to deterministic physics simulation.
 */
export function getRideTrackTelemetry(world: World, rideId: number): RideTrackTelemetry | null {
  const slot = world.rides.idToSlot[rideId];
  if (slot < 0 || !world.rides.isAlive(rideId)) return null;
  const currentVersion = world.track.version[rideId];
  const cache = worldCache(world);
  const cached = cache.finalized.get(rideId);
  if (cached && cached.trackVersion === currentVersion) return cached;
  const simulated = simulateRideTrackTelemetry(world, rideId);
  if (simulated) cache.finalized.set(rideId, simulated);
  else cache.finalized.delete(rideId);
  return simulated;
}
