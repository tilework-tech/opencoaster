import { TILE_UNITS, TRACK_Z_STEP } from '../core/constants';
import { WATER_TRANSPORT_PIECE_IDS } from '../track/pieces/water-transport';

/** Packed car-pose action codes for Pocket Putt golfers and their rolling golf ball. */
export const GOLF_ACTION_WALK = 0;
export const GOLF_ACTION_SWING = 1;
export const GOLF_ACTION_WATCH = 2;
export const GOLF_ACTION_CELEBRATE = 3;
export const GOLF_ACTION_BALL = 4;

/** Precomputed tee-off stop and 3D ball trajectory for one golf hole piece along a course. */
export interface GolfHoleStop {
  /** Q8 track arclength where the golfer pauses to putt from the tee mat. */
  teePosQ8: number;
  /** Track piece catalog ID (302..306). */
  pieceType: number;
  /** Zero-based index of this hole along the course. */
  holeIndex: number;
  /** World-space polyline triples [x0, y0, z0, ...] from tee mat to cup. */
  ballPath: Int32Array;
}

export interface GolfPuttingFrame {
  golferAction: typeof GOLF_ACTION_SWING | typeof GOLF_ACTION_WATCH | typeof GOLF_ACTION_CELEBRATE;
  ballVisible: boolean;
  /** Normalized progress along `ballPath` in [0, 1]. */
  ballProgress: number;
}

/**
 * Deterministic stroke count (1 or 2 putts) per golfer, circuit lap, and hole.
 * Uses a pure 32-bit integer hash so it never touches `world.rng` on hot paths.
 */
export function golfPuttsForHole(
  rideId: number,
  vehicleId: number,
  completedCircuits: number,
  holeIndex: number,
): 1 | 2 {
  let h = Math.imul(rideId + 1, 0x9e3779b1) ^ Math.imul(vehicleId + 1, 0x85ebca6b);
  h ^= Math.imul(completedCircuits * 31 + holeIndex + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2d);
  h ^= h >>> 15;
  return (h >>> 0) % 100 < 35 ? 1 : 2;
}

/** Total pause ticks spent playing a hole: 100 ticks for a hole-in-one, 160 for a two-putt. */
export function golfDwellTicks(putts: 1 | 2): number {
  return putts === 1 ? 100 : 160;
}

function easeOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c);
}

/**
 * Evaluates golfer animation pose and golf ball progress at `holdTick` within a putting pause.
 * Smoothly transitions Swing -> Watch (ball rolling tee-to-cup) -> Celebrate.
 */
export function golfPuttingState(holdTick: number, putts: 1 | 2): GolfPuttingFrame {
  if (putts === 1) {
    if (holdTick < 20) {
      return { golferAction: GOLF_ACTION_SWING, ballVisible: true, ballProgress: 0 };
    }
    if (holdTick < 75) {
      return {
        golferAction: GOLF_ACTION_WATCH,
        ballVisible: true,
        ballProgress: easeOutQuad((holdTick - 20) / 55),
      };
    }
    return { golferAction: GOLF_ACTION_CELEBRATE, ballVisible: false, ballProgress: 1 };
  }

  // Two-putt: stroke 1 rolls ~68% down the green, brief second stroke sinks it into the cup.
  if (holdTick < 20) {
    return { golferAction: GOLF_ACTION_SWING, ballVisible: true, ballProgress: 0 };
  }
  if (holdTick < 70) {
    return {
      golferAction: GOLF_ACTION_WATCH,
      ballVisible: true,
      ballProgress: 0.68 * easeOutQuad((holdTick - 20) / 50),
    };
  }
  if (holdTick < 90) {
    return { golferAction: GOLF_ACTION_SWING, ballVisible: true, ballProgress: 0.68 };
  }
  if (holdTick < 135) {
    return {
      golferAction: GOLF_ACTION_WATCH,
      ballVisible: true,
      ballProgress: 0.68 + 0.32 * easeOutQuad((holdTick - 90) / 45),
    };
  }
  return { golferAction: GOLF_ACTION_CELEBRATE, ballVisible: false, ballProgress: 1 };
}

type LocalWaypoint = readonly [lx: number, ly: number, lz: number];

/** Local-frame ball waypoints (in tile units relative to origin tile centre) per hole type. */
function localBallWaypoints(pieceType: number): readonly LocalWaypoint[] {
  switch (pieceType) {
    case WATER_TRANSPORT_PIECE_IDS.golfHoleB:
      // Dogleg L-bend: tee -> 45-degree angled corner bank bumper -> corner cup
      return [
        [-0.2, 0, 0.056],
        [1.02, 0, 0.056],
        [1.0, 1.18, 0.056],
      ];
    case WATER_TRANSPORT_PIECE_IDS.golfHoleC:
      // Hill / Mound: tee -> climbs raised turf hump -> crests summit -> rolls down to cup
      return [
        [-0.2, 0, 0.056],
        [0.18, 0, 0.132],
        [0.48, 0, 0.214],
        [0.78, 0, 0.132],
        [1.26, 0, 0.056],
      ];
    case WATER_TRANSPORT_PIECE_IDS.golfHoleD:
      // Windmill / Arch: tee -> straight through the timber windmill archway -> cup
      return [
        [-0.2, 0, 0.056],
        [0.24, 0, 0.056],
        [1.24, 0, 0.056],
      ];
    case WATER_TRANSPORT_PIECE_IDS.golfHoleE:
      // Bridge / Water Hazard: tee -> up arched wooden footbridge over water pond -> island cup
      return [
        [-0.2, 0, 0.056],
        [0.14, 0, 0.09],
        [0.51, 0, 0.132],
        [0.88, 0, 0.09],
        [1.26, 0, 0.056],
      ];
    case WATER_TRANSPORT_PIECE_IDS.puttingGreen:
    default:
      // Hole A (Straight Green): tee mat -> cup
      return [
        [-0.2, 0, 0.056],
        [0.26, 0, 0.056],
      ];
  }
}

function rotateLocal(lx: number, ly: number, dir: number): [number, number] {
  switch (dir & 3) {
    case 1:
      return [-ly, lx];
    case 2:
      return [-lx, -ly];
    case 3:
      return [ly, -lx];
    default:
      return [lx, ly];
  }
}

/** Builds world-space [x, y, z, ...] ball trajectory for a placed golf hole piece. */
export function golfHoleBallPath(
  pieceType: number,
  originTileX: number,
  originTileY: number,
  originTrackZ: number,
  dir: number,
): Int32Array {
  const waypoints = localBallWaypoints(pieceType);
  const out = new Int32Array(waypoints.length * 3);
  const baseZ = originTrackZ * TRACK_Z_STEP;
  for (let i = 0; i < waypoints.length; i++) {
    const [lx, ly, lz] = waypoints[i]!;
    const [rx, ry] = rotateLocal(lx, ly, dir);
    out[i * 3] = Math.round((originTileX + 0.5 + rx) * TILE_UNITS);
    out[i * 3 + 1] = Math.round((originTileY + 0.5 + ry) * TILE_UNITS);
    out[i * 3 + 2] = Math.round(baseZ + lz * TILE_UNITS);
  }
  return out;
}

/** Interpolates world position `[x, y, z]` along a ball polyline at arclength fraction `progress`. */
export function sampleGolfBallPath(
  ballPath: Int32Array,
  progress: number,
): [number, number, number] {
  const count = Math.floor(ballPath.length / 3);
  if (count <= 0) return [0, 0, 0];
  if (count === 1 || progress <= 0) return [ballPath[0]!, ballPath[1]!, ballPath[2]!];
  if (progress >= 1) {
    const last = (count - 1) * 3;
    return [ballPath[last]!, ballPath[last + 1]!, ballPath[last + 2]!];
  }
  let total = 0;
  const segLengths = new Array<number>(count - 1);
  for (let i = 0; i < count - 1; i++) {
    const a = i * 3;
    const b = a + 3;
    const len = Math.hypot(
      ballPath[b]! - ballPath[a]!,
      ballPath[b + 1]! - ballPath[a + 1]!,
      ballPath[b + 2]! - ballPath[a + 2]!,
    );
    segLengths[i] = len;
    total += len;
  }
  if (total <= 0) return [ballPath[0]!, ballPath[1]!, ballPath[2]!];
  let target = progress * total;
  for (let i = 0; i < count - 1; i++) {
    const len = segLengths[i]!;
    if (target <= len || i === count - 2) {
      const t = len > 0 ? Math.max(0, Math.min(1, target / len)) : 0;
      const a = i * 3;
      const b = a + 3;
      return [
        Math.round(ballPath[a]! + (ballPath[b]! - ballPath[a]!) * t),
        Math.round(ballPath[a + 1]! + (ballPath[b + 1]! - ballPath[a + 1]!) * t),
        Math.round(ballPath[a + 2]! + (ballPath[b + 2]! - ballPath[a + 2]!) * t),
      ];
    }
    target -= len;
  }
  const last = (count - 1) * 3;
  return [ballPath[last]!, ballPath[last + 1]!, ballPath[last + 2]!];
}
