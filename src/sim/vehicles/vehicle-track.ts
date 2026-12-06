import type { World } from '../core/world';
import { Z_STEP } from '../core/constants';
import { PIECES_BY_ID, TANGENT_ONE } from '../track/catalog';
import { isGolfHolePiece } from '../track/pieces/water-transport';
import { getTrackPath } from '../track/track-path';
import { MAX_TRACK_RIDES } from '../track/track-store';
import { PieceFlag, PieceMode } from '../track/track-types';
import type { TrackPath } from '../track/track-path';
import { RideMode } from '../rides/ride-modes';
import { RIDE_CATALOG } from '../rides/ride-types';
import { RideType } from '../rides/ride-types';
import { getHireLakeNav, hireBoatSpeed, hireCourseIsWet } from '../rides/boat-hire';
import { liftRiseLevels, liftRoute, rideCourse } from '../rides/special-courses';
import { golfHoleBallPath } from './golf-putting';
import type { GolfHoleStop } from './golf-putting';
import { CREST_CRASH_SPEED_Q8, DROP_CRASH_SPEED_Q8 } from './speed-units';
import { measureTrackElements, NO_TRACK_ELEMENTS } from './track-elements';
import { VehicleKind } from './vehicle-kind';
import { waterSplashSegments } from './water-splash';
import type { TrackElementStats } from './vehicle-ratings';

export const enum VehicleSegmentFlag {
  ChainLift = 1 << 0,
  Launch = 1 << 1,
  Brake = 1 << 2,
  Block = 1 << 3,
  Station = 1 << 4,
  DropStart = 1 << 5,
  Crest = 1 << 6,
  Inversion = 1 << 7,
  /** Every segment of a station piece; the drive that moves a dispatched train out. */
  StationDrive = 1 << 8,
  WaterLift = 1 << 9,
  WaterCurrent = 1 << 10,
  Putting = 1 << 11,
  /** A cable hauls the train up at speed. */
  CableLift = 1 << 12,
  /** The train stops at the end of the run and is held, then released. */
  HoldingBrake = 1 << 13,
  /** Cars slow to turn round on a turntable bogie. */
  Reverser = 1 << 14,
  /** The end of a shuttle track: the train stops dead here and rolls back. */
  Buffer = 1 << 15,
}

export interface VehicleTrackInput {
  rideId: number;
  /** World-space integer x/y/z triples; one line segment connects each adjacent pair. */
  points: Int32Array;
  segmentFlags: Uint16Array;
  /**
   * Extra fractional bits of the curvature arrays below: a value is `curvature * 256 * 2^shift`.
   * Path-built tracks use finer curvature so gentle curves are not rounded to zero.
   */
  curvatureShift?: number;
  /** Signed Q8 curvature (1 / world unit) for force estimation. */
  lateralCurvatureQ8?: Int16Array;
  verticalCurvatureQ8?: Int16Array;
  /** Q8 sine/cosine of track bank angle; defaults to level track. */
  bankSinQ8?: Int16Array;
  bankCosQ8?: Int16Array;
  /** Nonzero while the track's up direction is inverted, independent of event markers. */
  invertedSegments?: Uint8Array;
  /** A zero marks a block section that currently cannot accept a train. */
  blockOpen?: Uint8Array;
  loop?: boolean;
  /**
   * Block brakes and the station split the loop into block sections that hold one train each.
   * Without it trains share the loop and keep their distance; defaults to true.
   */
  blockSectioned?: boolean;
  /** Crest, drop-start and train-collision crashes apply; defaults to true. */
  crashable?: boolean;
  /** Turn, helix and shelter counts for the rating terms; defaults to none. */
  elements?: TrackElementStats;
  /** Q8 speed limits for rides whose cars can detach at the respective transition. */
  crestCrashSpeedQ8?: number;
  dropCrashSpeedQ8?: number;
  sourceVersion?: number;
  /** Segments whose traversal photographs the train. */
  photoSegments?: readonly number[];
  /** World-space trough crossings for splash presentation, derived from the track path. */
  splashSegments?: readonly number[];
  /** Limit for driven rides. A zero preserves gravity and existing control flags. */
  driveSpeedQ8?: number;
  /** A generated dock or lift loop uses one vehicle. */
  serviceLoop?: 'hire' | 'lift' | null;
  /** How the cars hang from the track; seated cars by default. */
  vehicle?: VehicleKind;
  /** Nonzero where the cars face against the direction of travel (after a reverser). */
  reversedSegments?: Uint8Array;
  /**
   * The loop is a shuttle's open layout run out and back; trains that stop on a climb roll back
   * along the other leg (see `shuttleMirrorQ8`).
   */
  shuttle?: boolean;
  /** Where the shuttle loop starts on the unfolded out-and-back path, in Q8 arclength. */
  shuttleOffsetQ8?: number;
  /** Precomputed Mini Golf hole tee stops and ball paths along the course. */
  golfHoleSpecs?: readonly {
    startSegment: number;
    pieceType: number;
    ballPath: Int32Array;
  }[];
  /** Stable track piece id per segment (derived from TrackPath; -1 when synthetic). */
  pieceIds?: Int32Array;
}

export interface VehicleTrack extends Required<VehicleTrackInput> {
  segmentLengths: Uint32Array;
  cumulativeLengthsQ8: Uint32Array;
  totalLengthQ8: number;
  dropHeights: Uint16Array;
  /** Train occupying each block segment, or -1 when the section is empty. */
  blockOccupiedBy: Int32Array;
  /** Start index shared by adjacent segments that make up the same block section. */
  blockSectionStart: Uint32Array;
  /** First segment carrying the `Station` flag, or -1. */
  stationSegment: number;
  /** End of the contiguous station drive segments, in Q8 arclength; -1 without a station. */
  stationEndQ8: number;
  /** Segment index just past the station, or -1. */
  stationEndSegment: number;
  /** Ascending ends of the holding-brake runs, in Q8 arclength. */
  holdEndsQ8: Int32Array;
  /** Ascending tee-off stops for Mini Golf holes along the course. */
  golfHoles: readonly GolfHoleStop[];
  /**
   * Block-section boundaries of a loop, ascending Q8 arclength: the end of the station and of each
   * block-brake run. Zone k spans (boundary k-1, boundary k]; a zone holds one train at a time.
   */
  boundariesQ8: Int32Array;
}

/** Whether the ride's trains are kept apart by block sections rather than by distance. */
export function rideIsBlockSectioned(world: World, rideId: number): boolean {
  const slot = world.rides.idToSlot[rideId];
  return slot >= 0 && world.rides.cols.mode[slot] === RideMode.ContinuousCircuitBlockSectioned;
}

/** Whether the ride runs its open track out and back from the station. */
export function rideIsShuttle(world: World, rideId: number): boolean {
  const slot = world.rides.idToSlot[rideId];
  return slot >= 0 && world.rides.cols.mode[slot] === RideMode.Shuttle;
}

/** Unit heading of each piece direction on the tile grid. */
const DIRECTION_X = [1, 0, -1, 0, 1, -1, -1, 1];
const DIRECTION_Y = [0, 1, 0, -1, 1, 1, -1, -1];

const PATH_CURVATURE_SHIFT = 6;
const CURVATURE_SCALE = 256 << PATH_CURVATURE_SHIFT;

function boundedQ8(value: number): number {
  return Math.max(-0x8000, Math.min(0x7fff, value));
}

/** Speed no train reaches: crest and drop checks of rides whose cars are attached never fire. */
const NO_CRASH_SPEED_Q8 = 0x7fffffff;

function rideCrashRules(world: World, rideId: number) {
  const slot = world.rides.idToSlot[rideId];
  const rules =
    slot >= 0 ? RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType]?.trackRules : undefined;
  const unattached = rules?.unattachedCars ?? true;
  return {
    vehicle: rules?.vehicle ?? VehicleKind.Standard,
    crashable: rules?.crashable ?? true,
    crestCrashSpeedQ8: unattached ? CREST_CRASH_SPEED_Q8 : NO_CRASH_SPEED_Q8,
    dropCrashSpeedQ8: unattached ? DROP_CRASH_SPEED_Q8 : NO_CRASH_SPEED_Q8,
  };
}

/** Whether the piece in `slot` continues a platform: the piece before it is also a station piece. */
function followsStationPiece(world: World, slot: number): boolean {
  const pieces = world.track.pieces;
  const before = pieces.cols.prev[slot];
  if (before < 0 || !pieces.isAlive(before)) return false;
  return (
    (PIECES_BY_ID[pieces.cols.pieceType[pieces.idToSlot[before]]].flags & PieceFlag.Station) !== 0
  );
}

/**
 * Where a shuttle train whose head is at `positionQ8` and whose length is `lengthQ8` is after it
 * stops and runs back: the same stretch of track on the other leg, with its rear car now in front.
 */
export function shuttleMirrorQ8(track: VehicleTrack, positionQ8: number, lengthQ8: number): number {
  const total = track.totalLengthQ8;
  const wrap = (value: number): number => ((value % total) + total) % total;
  const rear = wrap(positionQ8 - lengthQ8 + track.shuttleOffsetQ8);
  return wrap(total - rear - track.shuttleOffsetQ8);
}

/** Converts the track subsystem's cached polyline into the vehicle system's compact tick input. */
export function createVehicleTrackFromPath(world: World, path: TrackPath): VehicleTrack {
  const segmentCount = path.count - 1;
  const points = new Int32Array(path.count * 3);
  for (let point = 0; point < path.count; point++) {
    const offset = point * 3;
    points[offset] = path.x[point];
    points[offset + 1] = path.y[point];
    points[offset + 2] = path.z[point];
  }

  const segmentFlags = new Uint16Array(segmentCount);
  const pieceIds = new Int32Array(segmentCount);
  const lateralCurvatureQ8 = new Int16Array(segmentCount);
  const verticalCurvatureQ8 = new Int16Array(segmentCount);
  const bankSinQ8 = new Int16Array(segmentCount);
  const bankCosQ8 = new Int16Array(segmentCount);
  const invertedSegments = new Uint8Array(segmentCount);
  const pieceCols = world.track.pieces.cols;
  let currentPiece = -1;
  const photoSegments: number[] = [];
  const rideType = world.rides.cols.typeId[world.rides.idToSlot[path.rideId]];
  const blockSectioned = rideIsBlockSectioned(world, path.rideId);
  const rules = RIDE_CATALOG[rideType as RideType]?.trackRules;
  const waterRide = rules?.waterCurrent;
  const splashChannel =
    rideType === RideType.LogFlume ||
    rideType === RideType.RiverRapids ||
    rideType === RideType.BreakwaterSplashBoats;
  const markedSplash = new Set<number>();
  const reversedSegments = new Uint8Array(segmentCount);
  const golfHoleSpecs: { startSegment: number; pieceType: number; ballPath: Int32Array }[] = [];
  let facing = 0;
  for (let segment = 0; segment < segmentCount; segment++) {
    const pieceId = path.piece[segment];
    pieceIds[segment] = pieceId;
    const pieceSlot = world.track.pieces.idToSlot[pieceId];
    const pieceDef = PIECES_BY_ID[pieceCols.pieceType[pieceSlot]];
    const firstPieceSegment = pieceId !== currentPiece;
    if (waterRide) segmentFlags[segment] |= VehicleSegmentFlag.WaterCurrent;
    if (pieceDef.flags & PieceFlag.WaterSplash) markedSplash.add(segment);
    if (isGolfHolePiece(pieceDef.id)) {
      segmentFlags[segment] |= VehicleSegmentFlag.Putting;
      if (firstPieceSegment) {
        golfHoleSpecs.push({
          startSegment: segment,
          pieceType: pieceDef.id,
          ballPath: golfHoleBallPath(
            pieceDef.id,
            pieceCols.x[pieceSlot],
            pieceCols.y[pieceSlot],
            pieceCols.z[pieceSlot],
            pieceCols.dir[pieceSlot],
          ),
        });
      }
    }
    const mode = pieceCols.mode[pieceSlot];
    if (firstPieceSegment) currentPiece = pieceId;
    if (mode === PieceMode.ChainLift) segmentFlags[segment] |= VehicleSegmentFlag.ChainLift;
    if (mode === PieceMode.WaterLift) segmentFlags[segment] |= VehicleSegmentFlag.WaterLift;
    if (mode === PieceMode.Brake) segmentFlags[segment] |= VehicleSegmentFlag.Brake;
    if (mode === PieceMode.BlockBrake)
      segmentFlags[segment] |= blockSectioned ? VehicleSegmentFlag.Block : VehicleSegmentFlag.Brake;
    if (mode === PieceMode.Launch) segmentFlags[segment] |= VehicleSegmentFlag.Launch;
    if (pieceDef.flags & PieceFlag.Station)
      segmentFlags[segment] |= VehicleSegmentFlag.StationDrive;
    if (firstPieceSegment) {
      if (pieceDef.flags & PieceFlag.OnRidePhoto) photoSegments.push(segment);
      if (pieceDef.flags & PieceFlag.Station && !followsStationPiece(world, pieceSlot))
        segmentFlags[segment] |= VehicleSegmentFlag.Station;
      if (pieceDef.flags & PieceFlag.Crest) segmentFlags[segment] |= VehicleSegmentFlag.Crest;
      if (pieceDef.flags & PieceFlag.DropStart)
        segmentFlags[segment] |= VehicleSegmentFlag.DropStart;
      if (pieceDef.flags & PieceFlag.Inverted)
        segmentFlags[segment] |= VehicleSegmentFlag.Inversion;
    }
    // Through a loop the rider turns over while the track does not roll: past the top the train
    // heads back against the piece's direction, upside down relative to the sampled bank.
    const dir = pieceCols.dir[pieceSlot];
    const along = path.tx[segment] * DIRECTION_X[dir] + path.ty[segment] * DIRECTION_Y[dir];
    invertedSegments[segment] =
      pieceDef.flags & (PieceFlag.Inverted | PieceFlag.Looping) && along < 0 ? 1 : 0;
    if (firstPieceSegment && pieceDef.flags & PieceFlag.Reverser) facing ^= 1;
    reversedSegments[segment] = facing;
    if (mode === PieceMode.CableLift) segmentFlags[segment] |= VehicleSegmentFlag.CableLift;
    if (mode === PieceMode.HoldingBrake) segmentFlags[segment] |= VehicleSegmentFlag.HoldingBrake;
    if (pieceDef.flags & PieceFlag.Reverser) segmentFlags[segment] |= VehicleSegmentFlag.Reverser;

    const bankRadians = (path.bank[segment] * Math.PI) / 180;
    bankSinQ8[segment] = boundedQ8(Math.round(Math.sin(bankRadians) * 256));
    bankCosQ8[segment] = boundedQ8(Math.round(Math.cos(bankRadians) * 256));

    const distance = Math.max(1, path.s[segment + 1] - path.s[segment]);
    const tangentOffset = segment + 1;
    const horizontalCross =
      path.tx[segment] * path.ty[tangentOffset] - path.ty[segment] * path.tx[tangentOffset];
    lateralCurvatureQ8[segment] = boundedQ8(
      Math.trunc((horizontalCross * CURVATURE_SCALE) / (TANGENT_ONE * TANGENT_ONE * distance)),
    );
    const horizontalStart = Math.round(Math.hypot(path.tx[segment], path.ty[segment]));
    const horizontalEnd = Math.round(Math.hypot(path.tx[tangentOffset], path.ty[tangentOffset]));
    const verticalCross =
      horizontalStart * path.tz[tangentOffset] - path.tz[segment] * horizontalEnd;
    verticalCurvatureQ8[segment] = boundedQ8(
      Math.trunc((verticalCross * CURVATURE_SCALE) / (TANGENT_ONE * TANGENT_ONE * distance)),
    );
  }

  const rideSlot = world.rides.idToSlot[path.rideId];
  const driveSpeedQ8 =
    rules?.course === 'hire' && rideSlot >= 0
      ? hireBoatSpeed(world.rides.cols.mode[rideSlot])
      : rules?.driveSpeedQ8;
  const input: VehicleTrackInput = {
    rideId: path.rideId,
    points,
    segmentFlags,
    lateralCurvatureQ8,
    verticalCurvatureQ8,
    bankSinQ8,
    bankCosQ8,
    invertedSegments,
    reversedSegments,
    curvatureShift: PATH_CURVATURE_SHIFT,
    loop: path.closed,
    blockSectioned,
    ...rideCrashRules(world, path.rideId),
    elements: measureTrackElements(world, path),
    driveSpeedQ8,
    serviceLoop: rules?.course === 'hire' && !path.closed ? 'hire' : null,
    sourceVersion: path.version,
    photoSegments,
    golfHoleSpecs,
    pieceIds,
  };
  const route = !path.closed && rideIsShuttle(world, path.rideId) ? unfoldShuttle(input) : input;
  // Splash pieces belong to water circuits. Open dry shuttles have no marked water track.
  route.splashSegments = waterSplashSegments(
    route.points,
    route.loop ?? false,
    splashChannel,
    markedSplash,
  );
  return createVehicleTrack(route);
}

/** Segment events that belong to riding the layout forwards only. */
const FORWARD_EVENTS =
  VehicleSegmentFlag.Station | VehicleSegmentFlag.Crest | VehicleSegmentFlag.DropStart;

/**
 * Turns an open layout into the loop a shuttle train runs: out along the track, back along the same
 * track in reverse, starting at the station. Running backwards a segment keeps its vertical
 * curvature and lifts, brakes and launches, mirrors its sideways curvature and roll, and has the
 * cars facing the other way. Both ends of the layout are buffers.
 */
function unfoldShuttle(input: VehicleTrackInput): VehicleTrackInput {
  const n = input.segmentFlags.length;
  const total = 2 * n;
  const rotateBy = Math.max(
    0,
    input.segmentFlags.findIndex((flags) => (flags & VehicleSegmentFlag.Station) !== 0),
  );
  /** Index on the unfolded path of segment `k` of the loop, and whether it is on the return leg. */
  const source = (k: number): { segment: number; back: boolean } => {
    const unfolded = (k + rotateBy) % total;
    return unfolded < n
      ? { segment: unfolded, back: false }
      : { segment: total - 1 - unfolded, back: true };
  };
  const points = new Int32Array((total + 1) * 3);
  const pointOf = (unfolded: number): number => (unfolded <= n ? unfolded : total - unfolded);
  for (let k = 0; k <= total; k++) {
    const from = pointOf((k + rotateBy) % total) * 3;
    points.set(input.points.subarray(from, from + 3), k * 3);
  }
  const segmentFlags = new Uint16Array(total);
  const pieceIds = new Int32Array(total).fill(-1);
  const lateral = new Int16Array(total);
  const vertical = new Int16Array(total);
  const sin = new Int16Array(total);
  const cos = new Int16Array(total);
  const inverted = new Uint8Array(total);
  const reversed = new Uint8Array(total);
  const photoSegments: number[] = [];
  const sourcePhotos = new Set(input.photoSegments);
  for (let k = 0; k < total; k++) {
    const { segment, back } = source(k);
    pieceIds[k] = input.pieceIds?.[segment] ?? -1;
    const flags = input.segmentFlags[segment];
    if (sourcePhotos.has(segment)) photoSegments.push(k);
    const sign = back ? -1 : 1;
    segmentFlags[k] = back ? flags & ~FORWARD_EVENTS : flags;
    lateral[k] = sign * (input.lateralCurvatureQ8?.[segment] ?? 0);
    vertical[k] = input.verticalCurvatureQ8?.[segment] ?? 0;
    sin[k] = sign * (input.bankSinQ8?.[segment] ?? 0);
    cos[k] = input.bankCosQ8?.[segment] ?? 256;
    inverted[k] = input.invertedSegments?.[segment] ?? 0;
    reversed[k] = (input.reversedSegments?.[segment] ?? 0) ^ (back ? 1 : 0);
    const unfolded = (k + rotateBy) % total;
    if (unfolded === 0 || unfolded === n) segmentFlags[k] |= VehicleSegmentFlag.Buffer;
  }
  let offset = 0;
  for (let k = 0; k < rotateBy; k++) {
    const a = k * 3;
    const dx = input.points[a + 3] - input.points[a];
    const dy = input.points[a + 4] - input.points[a + 1];
    const dz = input.points[a + 5] - input.points[a + 2];
    offset += integerSqrt(dx * dx + dy * dy + dz * dz) << 8;
  }
  return {
    ...input,
    points,
    segmentFlags,
    lateralCurvatureQ8: lateral,
    verticalCurvatureQ8: vertical,
    bankSinQ8: sin,
    bankCosQ8: cos,
    invertedSegments: inverted,
    reversedSegments: reversed,
    loop: true,
    blockSectioned: false,
    photoSegments,
    shuttle: true,
    shuttleOffsetQ8: offset,
    pieceIds,
  };
}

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

export function createVehicleTrack(input: VehicleTrackInput): VehicleTrack {
  if (input.points.length < 6 || input.points.length % 3 !== 0) {
    throw new Error('A vehicle track needs at least two xyz points');
  }
  const segmentCount = input.points.length / 3 - 1;
  if (input.segmentFlags.length !== segmentCount) {
    throw new Error('Track segment flags must match the number of line segments');
  }
  if (input.loop) {
    const last = input.points.length - 3;
    if (
      input.points[0] !== input.points[last] ||
      input.points[1] !== input.points[last + 1] ||
      input.points[2] !== input.points[last + 2]
    ) {
      throw new Error('Loop tracks must return to their starting point');
    }
  }
  const normalize = <T extends Int16Array | Uint8Array>(
    values: T | undefined,
    Ctor: { new (length: number): T },
  ): T => {
    if (values && values.length !== segmentCount) {
      throw new Error('Track segment metadata must match the number of line segments');
    }
    return values ?? new Ctor(segmentCount);
  };
  const blockOpen = input.blockOpen ?? new Uint8Array(segmentCount).fill(1);
  if (blockOpen.length !== segmentCount) {
    throw new Error('Track segment metadata must match the number of line segments');
  }
  const bankSinQ8 = normalize(input.bankSinQ8, Int16Array);
  const bankCosQ8 = input.bankCosQ8 ?? new Int16Array(segmentCount).fill(256);
  const invertedSegments = input.invertedSegments ?? new Uint8Array(segmentCount);
  if (bankCosQ8.length !== segmentCount || invertedSegments.length !== segmentCount) {
    throw new Error('Track segment metadata must match the number of line segments');
  }
  const segmentLengths = new Uint32Array(segmentCount);
  const cumulativeLengthsQ8 = new Uint32Array(segmentCount + 1);
  const dropHeights = new Uint16Array(segmentCount);
  const blockSectionStart = new Uint32Array(segmentCount);
  for (let segment = 0; segment < segmentCount; segment++) {
    const a = segment * 3;
    const dx = input.points[a + 3] - input.points[a];
    const dy = input.points[a + 4] - input.points[a + 1];
    const dz = input.points[a + 5] - input.points[a + 2];
    const length = integerSqrt(dx * dx + dy * dy + dz * dz);
    if (length === 0) throw new Error('Track segments must have non-zero length');
    segmentLengths[segment] = length;
    cumulativeLengthsQ8[segment + 1] = cumulativeLengthsQ8[segment] + (length << 8);
    blockSectionStart[segment] =
      input.segmentFlags[segment] & VehicleSegmentFlag.Block &&
      segment > 0 &&
      input.segmentFlags[segment - 1] & VehicleSegmentFlag.Block
        ? blockSectionStart[segment - 1]
        : segment;
  }
  for (let segment = 0; segment < segmentCount; segment++) {
    if (!(input.segmentFlags[segment] & VehicleSegmentFlag.DropStart)) continue;
    const start = segment * 3;
    let peakZ = input.points[start + 2];
    let crestPoint = segment;
    while (crestPoint > 0) {
      const previousZ = input.points[(crestPoint - 1) * 3 + 2];
      if (previousZ <= peakZ) break;
      peakZ = previousZ;
      crestPoint--;
    }
    const dropZ = input.points[start + 2];
    let lowZ = dropZ;
    for (let descent = segment; descent < segmentCount; descent++) {
      const point = descent * 3;
      const endZ = input.points[point + 5];
      const startZ = input.points[point + 2];
      // A drop that leaves level track can begin with a sample segment too shallow to lose height.
      if (endZ > startZ || (endZ === startZ && lowZ < dropZ)) break;
      lowZ = Math.min(lowZ, endZ);
    }
    dropHeights[segment] = Math.min(0xffff, Math.max(0, peakZ - lowZ));
  }
  const stationSegment = input.segmentFlags.findIndex(
    (flags) => (flags & VehicleSegmentFlag.Station) !== 0,
  );
  let stationEndSegment = -1;
  if (stationSegment >= 0) {
    stationEndSegment = stationSegment;
    while (
      stationEndSegment < segmentCount &&
      input.segmentFlags[stationEndSegment] & VehicleSegmentFlag.StationDrive
    ) {
      stationEndSegment++;
    }
  }
  const ends: number[] = [];
  const blockSectioned = input.blockSectioned ?? true;
  if (input.loop && blockSectioned) {
    if (stationEndSegment >= 0) ends.push(cumulativeLengthsQ8[stationEndSegment]);
    for (let segment = 0; segment < segmentCount; segment++) {
      if (!(input.segmentFlags[segment] & VehicleSegmentFlag.Block)) continue;
      const next = segment + 1;
      if (next < segmentCount && input.segmentFlags[next] & VehicleSegmentFlag.Block) continue;
      ends.push(cumulativeLengthsQ8[next]);
    }
  }
  const boundariesQ8 = Int32Array.from(ends);
  boundariesQ8.sort();
  const holdEnds: number[] = [];
  for (let segment = 0; segment < segmentCount; segment++) {
    const holding = input.segmentFlags[segment] & VehicleSegmentFlag.HoldingBrake;
    const nextHolding =
      segment + 1 < segmentCount &&
      input.segmentFlags[segment + 1] & VehicleSegmentFlag.HoldingBrake;
    if (holding && !nextHolding) holdEnds.push(cumulativeLengthsQ8[segment + 1]);
  }
  const totalLengthQ8 = cumulativeLengthsQ8[segmentCount];
  const golfHoles: GolfHoleStop[] = (input.golfHoleSpecs ?? [])
    .filter((spec) => spec.startSegment >= 0 && spec.startSegment < segmentCount)
    .map((spec, holeIndex) => ({
      teePosQ8: Math.min(totalLengthQ8 - 1, cumulativeLengthsQ8[spec.startSegment] + (72 << 8)),
      pieceType: spec.pieceType,
      holeIndex,
      ballPath: spec.ballPath,
    }))
    .sort((a, b) => a.teePosQ8 - b.teePosQ8);
  return {
    rideId: input.rideId,
    points: input.points,
    segmentFlags: input.segmentFlags,
    curvatureShift: input.curvatureShift ?? 0,
    lateralCurvatureQ8: normalize(input.lateralCurvatureQ8, Int16Array),
    verticalCurvatureQ8: normalize(input.verticalCurvatureQ8, Int16Array),
    bankSinQ8,
    bankCosQ8,
    invertedSegments,
    blockOpen,
    loop: input.loop ?? false,
    blockSectioned,
    crashable: input.crashable ?? true,
    elements: input.elements ?? NO_TRACK_ELEMENTS,
    crestCrashSpeedQ8: input.crestCrashSpeedQ8 ?? CREST_CRASH_SPEED_Q8,
    dropCrashSpeedQ8: input.dropCrashSpeedQ8 ?? DROP_CRASH_SPEED_Q8,
    sourceVersion: input.sourceVersion ?? -1,
    photoSegments: input.photoSegments ?? [],
    splashSegments: input.splashSegments ?? [],
    driveSpeedQ8: input.driveSpeedQ8 ?? 0,
    serviceLoop: input.serviceLoop ?? null,
    vehicle: input.vehicle ?? VehicleKind.Standard,
    reversedSegments: normalize(input.reversedSegments, Uint8Array),
    shuttle: input.shuttle ?? false,
    shuttleOffsetQ8: input.shuttleOffsetQ8 ?? 0,
    golfHoleSpecs: input.golfHoleSpecs ?? [],
    pieceIds:
      input.pieceIds && input.pieceIds.length === segmentCount
        ? input.pieceIds
        : new Int32Array(segmentCount).fill(-1),
    holdEndsQ8: Int32Array.from(holdEnds),
    golfHoles,
    segmentLengths,
    cumulativeLengthsQ8,
    totalLengthQ8,
    dropHeights,
    blockOccupiedBy: new Int32Array(segmentCount).fill(-1),
    blockSectionStart,
    stationSegment,
    stationEndQ8: stationEndSegment >= 0 ? cumulativeLengthsQ8[stationEndSegment] : -1,
    stationEndSegment,
    boundariesQ8,
  };
}

/** A cold lookup table populated when track layout changes, never during the tick loop. */
export class VehicleTrackRegistry {
  private readonly byRide = new Map<number, VehicleTrack>();
  private readonly trackList: VehicleTrack[] = [];

  constructor(tracks: readonly VehicleTrack[] = []) {
    for (const track of tracks) this.set(track);
  }

  set(track: VehicleTrack): void {
    const current = this.byRide.get(track.rideId);
    if (!current) this.trackList.push(track);
    else this.trackList[this.trackList.indexOf(current)] = track;
    this.byRide.set(track.rideId, track);
  }

  get(rideId: number): VehicleTrack | undefined {
    return this.byRide.get(rideId);
  }

  delete(rideId: number): void {
    const current = this.byRide.get(rideId);
    if (!current) return;
    this.byRide.delete(rideId);
    this.trackList.splice(this.trackList.indexOf(current), 1);
  }

  all(): readonly VehicleTrack[] {
    return this.trackList;
  }
}

/** Refreshes only changed paths; geometry work stays outside the vehicle tick loop. */
export function syncVehicleTracks(world: World, tracks: VehicleTrackRegistry): void {
  for (let rideId = 0; rideId < MAX_TRACK_RIDES; rideId++) {
    const path = getTrackPath(world, rideId);
    if (!path) {
      if (tracks.get(rideId)?.sourceVersion !== -1) tracks.delete(rideId);
      continue;
    }
    const current = tracks.get(rideId);
    const course = rideCourse(world, rideId);
    if (course === 'hire') {
      const slot = world.rides.idToSlot[rideId];
      const speed = hireBoatSpeed(world.rides.cols.mode[slot]);
      if (path.closed) {
        if (!hireCourseIsWet(world, rideId)) {
          tracks.delete(rideId);
          continue;
        }
        if (
          current?.sourceVersion === path.version &&
          current.driveSpeedQ8 === speed &&
          current.loop &&
          current.serviceLoop === null
        )
          continue;
        tracks.set(createVehicleTrackFromPath(world, path));
        continue;
      }
      if (!getHireLakeNav(world, rideId)) {
        tracks.delete(rideId);
        continue;
      }
      if (
        current?.sourceVersion === path.version &&
        current.driveSpeedQ8 === speed &&
        current.serviceLoop === 'hire'
      )
        continue;
      tracks.set(createVehicleTrackFromPath(world, path));
      continue;
    }
    if (course === 'lift') {
      const speed = 580;
      const liftMatches =
        current !== undefined &&
        current.points.length >= 9 &&
        current.points[8] - current.points[5] === liftRiseLevels(world, rideId) * Z_STEP;
      if (current?.sourceVersion === path.version && liftMatches) continue;
      const route = liftRoute(world, rideId);
      const flags = new Uint16Array(route.length / 3 - 1);
      flags[0] = VehicleSegmentFlag.Station | VehicleSegmentFlag.StationDrive;
      tracks.set(
        createVehicleTrack({
          rideId,
          points: route,
          segmentFlags: flags,
          loop: true,
          blockSectioned: false,
          crashable: false,
          driveSpeedQ8: speed,
          sourceVersion: path.version,
          serviceLoop: course,
        }),
      );
      continue;
    }
    if (
      current?.sourceVersion !== path.version ||
      current.blockSectioned !== rideIsBlockSectioned(world, rideId) ||
      current.shuttle !== (!path.closed && rideIsShuttle(world, rideId))
    ) {
      tracks.set(createVehicleTrackFromPath(world, path));
    }
  }
}
