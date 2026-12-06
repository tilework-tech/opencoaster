import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { PIECES_BY_ID, SAMPLES, TANGENT_ONE } from '../sim/track/catalog';
import { LEGACY_PIECE_IDS } from '../sim/track/pieces/legacy';
import { PieceFlag } from '../sim/track/track-types';
import { speedQ8ToKmh } from '../sim/vehicles/speed-units';
import type { VehicleTrack } from '../sim/vehicles/vehicle-track';
import { decodeCarPose } from '../worker/car-poses';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE, TRACK_LINK_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { trackDirection, trackPieceType } from '../worker/track-metadata';
import { trackArtByRide } from './ride-modules';

/** Right-handed 3D vector in Y-up tile units: X = worldX/256, Y = worldZ/256, Z = worldY/256. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type PovTrackStyle =
  | 'steel'
  | 'wood'
  | 'junior'
  | 'single-rail'
  | 'suspended'
  | 'trough'
  | 'water'
  | 'transport'
  | 'road';

export interface PovTrackSpline {
  rideId: number;
  rideType: RideType;
  rideName: string;
  style: PovTrackStyle;
  trackColourIndex: number;
  vehicleColourIndex: number;
  /** Rail vertical offset above car centerline in 3D tile units (positive for suspended coasters). */
  railRiseTiles: number;
  /** Base vertical deck clearance (in 3D tile units) above the tile datum so ground-level tracks clear terrain. */
  deckOffsetTiles: number;
  closed: boolean;
  count: number;
  totalLength: number;
  /** Interleaved xyz positions in Y-up tile units (including per-sample vertical deck/bank clearance), length = count * 3. */
  pos: Float32Array;
  /** Per-sample vertical clearance lift (in 3D tile units) applied to `pos[i*3 + 1]` above raw sim datum, length = count. */
  liftY: Float32Array;
  /** Interleaved unit forward tangents, length = count * 3. */
  forward: Float32Array;
  /** Interleaved unit up vectors (gimbal-lock-free), length = count * 3. */
  up: Float32Array;
  /** Interleaved unit right vectors (forward × up), length = count * 3. */
  right: Float32Array;
  /** Interleaved unit quaternions (x, y, z, w) for basis [right, up, -forward], length = count * 4. */
  quat: Float32Array;
  /** Cumulative 3D arc length in tile units, length = count. */
  s: Float32Array;
  /** Track bank angle in degrees at each sample. */
  bankDeg: Float32Array;
  /** PieceMode at each sample. */
  mode: Uint8Array;
  /** Piece type ID at each sample. */
  pieceType: Uint16Array;
  /** Piece flags at each sample. */
  pieceFlags: Uint16Array;
  /** Piece index (chain order) at each sample, used to prevent seam bank snaps. */
  pieceIndex: Int32Array;
  /** Signed vertical curvature (1 / tileUnit) for Vertical G telemetry. */
  vertCurvature: Float32Array;
  /** Signed lateral curvature (1 / tileUnit) for Lateral G telemetry. */
  latCurvature: Float32Array;
}

export interface PovCameraFrame {
  /** Track centerline position in 3D Y-up tile units. */
  position: Vec3;
  /** Seated rider eye position in 3D Y-up tile units. */
  eye: Vec3;
  /** Car forward unit vector. */
  forward: Vec3;
  /** Car right unit vector. */
  right: Vec3;
  /** Car up unit vector. */
  up: Vec3;
  /** Camera forward unit vector after head-look composition. */
  camForward: Vec3;
  /** Camera right unit vector after head-look composition. */
  camRight: Vec3;
  /** Camera up unit vector after head-look composition. */
  camUp: Vec3;
  /** Car pitch in degrees (-90..+90). */
  pitchDeg: number;
  /** Car roll in degrees (-180..+180). */
  rollDeg: number;
  /** Instantaneous estimated vertical G-force in rider seat. */
  verticalG: number;
  /** Instantaneous estimated lateral G-force in rider seat. */
  lateralG: number;
  /** Current speed in km/h. */
  speedKmh: number;
  /** Height in meters above sea level (1 land level = 1.5 m). */
  heightM: number;
  /** Normalized progress along the track [0, 1). */
  progress: number;
  /** Current arc length along the spline (tile units). */
  arcLength: number;
  /** PieceMode at current position. */
  mode: number;
  /** Whether the car is facing backwards (shuttle return leg or reverser). */
  backwards: boolean;
}

export interface PovHeadLook {
  /** Yaw in radians relative to car heading, clamped to ±135°. */
  yaw: number;
  /** Pitch in radians relative to car pitch, clamped to [-45°, +80°]. */
  pitch: number;
}

export const MAX_LOOK_YAW_RAD = (135 * Math.PI) / 180;
export const MIN_LOOK_PITCH_RAD = (-45 * Math.PI) / 180;
export const MAX_LOOK_PITCH_RAD = (80 * Math.PI) / 180;

/** Seated rider eye height above track deck in 3D tile units (~1.4m). */
export const SEATED_EYE_HEIGHT_TILES = 0.235;
/** Suspended rider eye offset below rail centerline in 3D tile units. */
export const SUSPENDED_EYE_OFFSET_TILES = -0.02;
/** Meters per terrain height level (classic RCT scale: 1 level = 1.5 m). */
export const METERS_PER_LEVEL = 1.5;

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const EPS = 1e-6;

export function clampHeadLook(yaw: number, pitch: number): PovHeadLook {
  return {
    yaw: Math.max(-MAX_LOOK_YAW_RAD, Math.min(MAX_LOOK_YAW_RAD, Number.isFinite(yaw) ? yaw : 0)),
    pitch: Math.max(
      MIN_LOOK_PITCH_RAD,
      Math.min(MAX_LOOK_PITCH_RAD, Number.isFinite(pitch) ? pitch : 0),
    ),
  };
}

/** Converts OpenCoaster world fixed-point (x, y, z) to Y-up 3D tile units. */
export function worldToPov3D(wx: number, wy: number, wz: number): Vec3 {
  return {
    x: wx / TILE_UNITS,
    y: wz / TILE_UNITS,
    z: wy / TILE_UNITS,
  };
}

/** Converts Y-up 3D tile units back to OpenCoaster world fixed-point (x, y, z). */
export function pov3DToWorld(p: Vec3): [number, number, number] {
  return [p.x * TILE_UNITS, p.z * TILE_UNITS, p.y * TILE_UNITS];
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < EPS) return { x: 1, y: 0, z: 0 };
  const inv = 1 / len;
  return { x: x * inv, y: y * inv, z: z * inv };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Shortest signed angle delta in degrees (-180..+180]. */
function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  let d = ((toDeg - fromDeg + 540) % 360) - 180;
  if (d <= -180) d += 360;
  return d;
}

/** Minimal-angle unit quaternion rotating unit vector `from` onto unit vector `to`. */
export function quatFromUnitVectors(from: Vec3, to: Vec3): Quat {
  const d = dot3(from, to);
  if (d >= 1 - 1e-7) return { x: 0, y: 0, z: 0, w: 1 };
  if (d <= -1 + 1e-7) {
    // 180° flip: pick any axis orthogonal to `from`
    let axis = cross3({ x: 0, y: 1, z: 0 }, from);
    if (Math.hypot(axis.x, axis.y, axis.z) < 1e-4) axis = cross3({ x: 1, y: 0, z: 0 }, from);
    const n = normalize3(axis.x, axis.y, axis.z);
    return { x: n.x, y: n.y, z: n.z, w: 0 };
  }
  const c = cross3(from, to);
  const w = 1 + d;
  const inv = 1 / Math.hypot(c.x, c.y, c.z, w);
  return { x: c.x * inv, y: c.y * inv, z: c.z * inv, w: w * inv };
}

/** Rotates vector `v` by unit quaternion `q`. */
export function rotateVecByQuat(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * Converts a right-handed orthonormal basis (right = +X, up = +Y, back = +Z = -forward)
 * into a unit quaternion.
 */
export function quatFromBasis(right: Vec3, up: Vec3, forward: Vec3): Quat {
  const m00 = right.x;
  const m01 = up.x;
  const m02 = -forward.x;
  const m10 = right.y;
  const m11 = up.y;
  const m12 = -forward.y;
  const m20 = right.z;
  const m21 = up.z;
  const m22 = -forward.z;

  const trace = m00 + m11 + m22;
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  const inv = 1 / (Math.hypot(x, y, z, w) || 1);
  return { x: x * inv, y: y * inv, z: z * inv, w: w * inv };
}

/** Extracts orthonormal `(right, up, forward)` from a unit quaternion representing `[right, up, -forward]`. */
export function basisFromQuat(q: Quat): { right: Vec3; up: Vec3; forward: Vec3 } {
  const xx = q.x * q.x;
  const yy = q.y * q.y;
  const zz = q.z * q.z;
  const xy = q.x * q.y;
  const xz = q.x * q.z;
  const yz = q.y * q.z;
  const wx = q.w * q.x;
  const wy = q.w * q.y;
  const wz = q.w * q.z;

  const right = normalize3(1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy));
  const up = normalize3(2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx));
  const forward = normalize3(-(2 * (xz + wy)), -(2 * (yz - wx)), -(1 - 2 * (xx + yy)));
  return { right, up, forward };
}

/** Spherical linear interpolation between two unit quaternions along the shortest arc. */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  let cosHalf = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (cosHalf < 0) {
    cosHalf = -cosHalf;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (cosHalf > 0.9995) {
    const x = a.x + (bx - a.x) * t;
    const y = a.y + (by - a.y) * t;
    const z = a.z + (bz - a.z) * t;
    const w = a.w + (bw - a.w) * t;
    const inv = 1 / (Math.hypot(x, y, z, w) || 1);
    return { x: x * inv, y: y * inv, z: z * inv, w: w * inv };
  }
  const halfAngle = Math.acos(Math.max(-1, Math.min(1, cosHalf)));
  const sinHalf = Math.sin(halfAngle);
  const wA = Math.sin((1 - t) * halfAngle) / sinHalf;
  const wB = Math.sin(t * halfAngle) / sinHalf;
  return {
    x: a.x * wA + bx * wB,
    y: a.y * wA + by * wB,
    z: a.z * wA + bz * wB,
    w: a.w * wA + bw * wB,
  };
}

/** Composes interactive head-look (yaw around car up, pitch around turned right) onto the car frame. */
export function composeHeadLook(
  forward: Vec3,
  right: Vec3,
  up: Vec3,
  yawRad: number,
  pitchRad: number,
): { camForward: Vec3; camRight: Vec3; camUp: Vec3 } {
  const clamped = clampHeadLook(yawRad, pitchRad);
  const cy = Math.cos(clamped.yaw);
  const sy = Math.sin(clamped.yaw);
  const f1: Vec3 = {
    x: forward.x * cy + right.x * sy,
    y: forward.y * cy + right.y * sy,
    z: forward.z * cy + right.z * sy,
  };
  const r1: Vec3 = {
    x: right.x * cy - forward.x * sy,
    y: right.y * cy - forward.y * sy,
    z: right.z * cy - forward.z * sy,
  };
  const cp = Math.cos(clamped.pitch);
  const sp = Math.sin(clamped.pitch);
  const camForward = normalize3(
    f1.x * cp + up.x * sp,
    f1.y * cp + up.y * sp,
    f1.z * cp + up.z * sp,
  );
  const camUp = normalize3(up.x * cp - f1.x * sp, up.y * cp - f1.y * sp, up.z * cp - f1.z * sp);
  const camRight = normalize3(r1.x, r1.y, r1.z);
  return { camForward, camRight, camUp };
}

/** Classifies a ride type's 3D track extrusion style. */
export function povTrackStyle(type: RideType): PovTrackStyle {
  if (type === RideType.GoKarts) return 'road';
  const art = trackArtByRide.get(type);
  if (art) {
    if (art.track.includes('/wood/')) return 'wood';
    if (art.track.includes('/junior/')) return 'junior';
    if (art.track.includes('/single-rail/')) return 'single-rail';
    if (art.track.includes('/suspended/')) return 'suspended';
    if (art.track.includes('/trough/')) return 'trough';
    if (art.track.includes('/steel/')) return 'steel';
  }
  const def = RIDE_CATALOG[type];
  if (def?.category === 'water') return 'water';
  if (def?.category === 'transport') return 'transport';
  return 'steel';
}

/**
 * Base vertical clearance (in Y-up 3D tile units) above the tile datum so that
 * ground-level track structures (central spine, crossties, timber beams, water troughs,
 * asphalt roadbed, station platforms, and hanging suspended cars) sit cleanly ON TOP of
 * terrain at ground level without sinking into or Z-fighting with grass.
 *
 * Because 1 land level = 0.25 tile units and roofed underground tunnels sit at least
 * 1 land level below terrain, these offsets stay strictly below 1 land level so genuine
 * underground tunnels remain below ground while keeping tracks, trains, cockpit, and
 * rider eye 100% locked to the same vertical elevation.
 */
export function povTrackDeckOffset(style: PovTrackStyle): number {
  switch (style) {
    case 'road':
      return 0.04;
    case 'water':
    case 'trough':
      return 0.105;
    case 'wood':
      return 0.115;
    case 'single-rail':
      return 0.105;
    case 'suspended':
      return 0.19;
    case 'steel':
    case 'junior':
    case 'transport':
    default:
      return 0.125;
  }
}

/**
 * Smooth extra vertical clearance for upright banked turns (`upY > 0`) so the lowered
 * inner rail, crosstie, timber beam, trough wall, or car underside stays strictly above
 * ground-level terrain even on 60° banked curves, while smoothly returning to 0 on flat
 * track, vertical climbs/drops, and inverted loop/corkscrew segments.
 */
export function povTrackBankLift(style: PovTrackStyle, rightY: number, upY: number): number {
  let scale: number;
  switch (style) {
    case 'road':
      return 0;
    case 'water':
    case 'trough':
      scale = 0.22;
      break;
    case 'wood':
      scale = 0.17;
      break;
    case 'single-rail':
    case 'suspended':
      scale = 0.08;
      break;
    case 'steel':
    case 'junior':
    case 'transport':
    default:
      scale = 0.1;
      break;
  }
  const t = Math.max(0, Math.min(1, upY * 2));
  if (t <= 0) return 0;
  const upright = t * t * (3 - 2 * t);
  const k = 0.12;
  const smoothSin = Math.sqrt(rightY * rightY + k * k) - k;
  return scale * smoothSin * upright;
}

interface RawTrackSamples {
  rideId: number;
  rideType: RideType;
  rideName: string;
  trackColourIndex: number;
  vehicleColourIndex: number;
  closed: boolean;
  count: number;
  pos: Float32Array;
  tangent: Float32Array;
  bankDeg: Float32Array;
  mode: Uint8Array;
  pieceType: Uint16Array;
  pieceFlags: Uint16Array;
  pieceIndex: Int32Array;
}

/**
 * Computes gimbal-lock-free parallel-transport + bank frames and unit quaternions
 * along an ordered 3D polyline. Handles 90° vertical climbs/drops, vertical loops,
 * half-loops into inverted track, corkscrews, barrel rolls, and banked helices
 * without NaN or sudden orientation flips.
 */
export function buildPovSplineFromRawSamples(raw: RawTrackSamples): PovTrackSpline {
  const n = raw.count;
  const pos = new Float32Array(raw.pos);
  const forward = new Float32Array(n * 3);
  const up = new Float32Array(n * 3);
  const right = new Float32Array(n * 3);
  const quat = new Float32Array(n * 4);
  const s = new Float32Array(n);
  const liftY = new Float32Array(n);
  const vertCurvature = new Float32Array(n);
  const latCurvature = new Float32Array(n);

  // 1. Normalize tangents and compute cumulative 3D arc length
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const f = normalize3(raw.tangent[o]!, raw.tangent[o + 1]!, raw.tangent[o + 2]!);
    forward[o] = f.x;
    forward[o + 1] = f.y;
    forward[o + 2] = f.z;
    if (i > 0) {
      const p = (i - 1) * 3;
      const ds = Math.hypot(
        pos[o]! - pos[p]!,
        pos[o + 1]! - pos[p + 1]!,
        pos[o + 2]! - pos[p + 2]!,
      );
      s[i] = s[i - 1]! + ds;
    }
  }

  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };

  // Helper: horizon-referenced up/right rolled by bankDeg (valid when tangent is non-vertical)
  const horizonRolledFrame = (f: Vec3, bankDegrees: number): { u: Vec3; r: Vec3 } => {
    const proj = f.y; // dot(worldUp, f)
    const uH = normalize3(-proj * f.x, 1 - proj * f.y, -proj * f.z);
    const rH = normalize3(
      f.y * uH.z - f.z * uH.y,
      f.z * uH.x - f.x * uH.z,
      f.x * uH.y - f.y * uH.x,
    );
    const rad = bankDegrees * DEG_TO_RAD;
    const cb = Math.cos(rad);
    const sb = Math.sin(rad);
    const u = normalize3(uH.x * cb + rH.x * sb, uH.y * cb + rH.y * sb, uH.z * cb + rH.z * sb);
    const r = normalize3(f.y * u.z - f.z * u.y, f.z * u.x - f.x * u.z, f.x * u.y - f.y * u.x);
    return { u, r };
  };

  // 2. Initialize sample 0 frame
  let prevF: Vec3 = { x: forward[0]!, y: forward[1]!, z: forward[2]! };
  let curU: Vec3;
  let curR: Vec3;
  if (Math.hypot(prevF.x, prevF.z) > 0.05) {
    const init = horizonRolledFrame(prevF, raw.bankDeg[0]!);
    curU = init.u;
    curR = init.r;
  } else {
    curR = { x: 0, y: 0, z: 1 };
    curU = normalize3(
      curR.y * prevF.z - curR.z * prevF.y,
      curR.z * prevF.x - curR.x * prevF.z,
      curR.x * prevF.y - curR.y * prevF.x,
    );
  }
  up[0] = curU.x;
  up[1] = curU.y;
  up[2] = curU.z;
  right[0] = curR.x;
  right[1] = curR.y;
  right[2] = curR.z;

  // 3. Parallel transport with incremental within-piece bank + non-vertical holonomy stabilization
  let activeLoopPieceIndex = -1;
  let loopRightAxis: Vec3 = curR;
  for (let i = 1; i < n; i++) {
    const o = i * 3;
    const curF: Vec3 = { x: forward[o]!, y: forward[o + 1]!, z: forward[o + 2]! };
    const pType = raw.pieceType[i]!;
    const isVerticalLoop =
      pType === LEGACY_PIECE_IDS.VerticalLoopLeft || pType === LEGACY_PIECE_IDS.VerticalLoopRight;
    if (isVerticalLoop && raw.pieceIndex[i] !== activeLoopPieceIndex) {
      activeLoopPieceIndex = raw.pieceIndex[i]!;
      loopRightAxis = curR;
    } else if (!isVerticalLoop) {
      activeLoopPieceIndex = -1;
    }

    let nextU: Vec3;
    let nextR: Vec3;
    if (isVerticalLoop) {
      // Keep cross-ties parallel to the loop's horizontal side axis so the rider stays
      // squarely centered toward the loop axis and strictly upside-down at the apex.
      const projR = dot3(loopRightAxis, curF);
      nextR = normalize3(
        loopRightAxis.x - projR * curF.x,
        loopRightAxis.y - projR * curF.y,
        loopRightAxis.z - projR * curF.z,
      );
      nextU = cross3(nextR, curF);
      nextU = normalize3(nextU.x, nextU.y, nextU.z);
    } else {
      const dq = quatFromUnitVectors(prevF, curF);
      nextU = rotateVecByQuat(curU, dq);
      // Re-orthogonalize against curF
      const uDotF = dot3(nextU, curF);
      nextU = normalize3(
        nextU.x - uDotF * curF.x,
        nextU.y - uDotF * curF.y,
        nextU.z - uDotF * curF.z,
      );
      nextR = cross3(curF, nextU);
      nextR = normalize3(nextR.x, nextR.y, nextR.z);

      // Apply incremental bank twist only within the same piece so HalfLoop -> InvertedFlat
      // seams never introduce a spurious 180° roll jump.
      if (raw.pieceIndex[i] === raw.pieceIndex[i - 1]) {
        const dBankDeg = shortestAngleDeltaDeg(raw.bankDeg[i - 1]!, raw.bankDeg[i]!);
        if (Math.abs(dBankDeg) > 1e-4) {
          const rad = dBankDeg * DEG_TO_RAD;
          const cb = Math.cos(rad);
          const sb = Math.sin(rad);
          const rolledU = normalize3(
            nextU.x * cb + nextR.x * sb,
            nextU.y * cb + nextR.y * sb,
            nextU.z * cb + nextR.z * sb,
          );
          const rolledR = normalize3(
            nextR.x * cb - nextU.x * sb,
            nextR.y * cb - nextU.y * sb,
            nextR.z * cb - nextU.z * sb,
          );
          nextU = rolledU;
          nextR = rolledR;
        }
      }

      // Drift stabilization on non-vertical segments where parallel transport agrees
      // with the horizon-referenced bank target (prevents holonomy twist accumulation
      // while leaving vertical loops and inversions completely untouched).
      const horizLen = Math.hypot(curF.x, curF.z);
      const isLoopPiece = (raw.pieceFlags[i]! & PieceFlag.Looping) !== 0;
      if (horizLen > 0.35 && !isLoopPiece) {
        const target = horizonRolledFrame(curF, raw.bankDeg[i]!);
        if (dot3(nextU, target.u) > 0.72) {
          const blend = 0.28;
          nextU = normalize3(
            nextU.x + (target.u.x - nextU.x) * blend,
            nextU.y + (target.u.y - nextU.y) * blend,
            nextU.z + (target.u.z - nextU.z) * blend,
          );
          const proj = dot3(nextU, curF);
          nextU = normalize3(
            nextU.x - proj * curF.x,
            nextU.y - proj * curF.y,
            nextU.z - proj * curF.z,
          );
          nextR = cross3(curF, nextU);
          nextR = normalize3(nextR.x, nextR.y, nextR.z);
        }
      }
    }

    up[o] = nextU.x;
    up[o + 1] = nextU.y;
    up[o + 2] = nextU.z;
    right[o] = nextR.x;
    right[o + 1] = nextR.y;
    right[o + 2] = nextR.z;
    prevF = curF;
    curU = nextU;
    curR = nextR;
  }

  // 4. Close loop cleanly if the track is closed
  if (raw.closed && n > 2) {
    const last = (n - 1) * 3;
    const f0: Vec3 = { x: forward[0]!, y: forward[1]!, z: forward[2]! };
    const u0: Vec3 = { x: up[0]!, y: up[1]!, z: up[2]! };
    const uLast: Vec3 = { x: up[last]!, y: up[last + 1]!, z: up[last + 2]! };
    const r0: Vec3 = { x: right[0]!, y: right[1]!, z: right[2]! };
    const cosErr = Math.max(-1, Math.min(1, dot3(uLast, u0)));
    const sinErr = dot3(uLast, r0);
    const twistErr = Math.atan2(sinErr, cosErr);
    // Distribute tiny residual holonomy error smoothly across the loop
    if (Math.abs(twistErr) > 1e-4 && Math.abs(twistErr) < 0.7 && s[n - 1]! > EPS) {
      const total = s[n - 1]!;
      for (let i = 1; i < n; i++) {
        const o = i * 3;
        const corr = -twistErr * (s[i]! / total);
        const cb = Math.cos(corr);
        const sb = Math.sin(corr);
        const ux = up[o]!;
        const uy = up[o + 1]!;
        const uz = up[o + 2]!;
        const rx = right[o]!;
        const ry = right[o + 1]!;
        const rz = right[o + 2]!;
        const nu = normalize3(ux * cb + rx * sb, uy * cb + ry * sb, uz * cb + rz * sb);
        const nr = normalize3(rx * cb - ux * sb, ry * cb - uy * sb, rz * cb - uz * sb);
        up[o] = nu.x;
        up[o + 1] = nu.y;
        up[o + 2] = nu.z;
        right[o] = nr.x;
        right[o + 1] = nr.y;
        right[o + 2] = nr.z;
      }
    }
    // Pin final sample strictly to sample 0 for exact seam continuity
    forward[last] = f0.x;
    forward[last + 1] = f0.y;
    forward[last + 2] = f0.z;
    up[last] = u0.x;
    up[last + 1] = u0.y;
    up[last + 2] = u0.z;
    right[last] = r0.x;
    right[last + 1] = r0.y;
    right[last + 2] = r0.z;
  }

  // 5. Convert frames to hemisphere-continuous unit quaternions and estimate curvatures
  let prevQ: Quat | null = null;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const f: Vec3 = { x: forward[o]!, y: forward[o + 1]!, z: forward[o + 2]! };
    const u: Vec3 = { x: up[o]!, y: up[o + 1]!, z: up[o + 2]! };
    const r: Vec3 = { x: right[o]!, y: right[o + 1]!, z: right[o + 2]! };
    let q = quatFromBasis(r, u, f);
    if (prevQ && q.x * prevQ.x + q.y * prevQ.y + q.z * prevQ.z + q.w * prevQ.w < 0) {
      q = { x: -q.x, y: -q.y, z: -q.z, w: -q.w };
    }
    const qo = i * 4;
    quat[qo] = q.x;
    quat[qo + 1] = q.y;
    quat[qo + 2] = q.z;
    quat[qo + 3] = q.w;
    prevQ = q;

    // Curvature estimate for G-force telemetry (dT/ds projected onto car's up & right axes)
    const iPrev = i > 0 ? i - 1 : raw.closed ? Math.max(0, n - 2) : 0;
    const iNext = i + 1 < n ? i + 1 : raw.closed ? Math.min(n - 1, 1) : n - 1;
    let ds = s[iNext]! - s[iPrev]!;
    if (ds <= 0 && raw.closed) ds += s[n - 1]!;
    if (ds > EPS) {
      const pO = iPrev * 3;
      const nO = iNext * 3;
      const dtx = (forward[nO]! - forward[pO]!) / ds;
      const dty = (forward[nO + 1]! - forward[pO + 1]!) / ds;
      const dtz = (forward[nO + 2]! - forward[pO + 2]!) / ds;
      // Positive vertical curvature = concave up (pulls rider into seat -> +G)
      vertCurvature[i] = dtx * u.x + dty * u.y + dtz * u.z;
      latCurvature[i] = dtx * r.x + dty * r.y + dtz * r.z;
    }
  }

  // Silence unused warning if worldUp only conceptually referenced
  void worldUp;

  const style = povTrackStyle(raw.rideType);
  const deckOffsetTiles = povTrackDeckOffset(style);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const lift = deckOffsetTiles + povTrackBankLift(style, right[o + 1]!, up[o + 1]!);
    liftY[i] = lift;
    pos[o + 1] = pos[o + 1]! + lift;
  }

  const art = trackArtByRide.get(raw.rideType);
  return {
    rideId: raw.rideId,
    rideType: raw.rideType,
    rideName: raw.rideName,
    style,
    trackColourIndex: raw.trackColourIndex,
    vehicleColourIndex: raw.vehicleColourIndex,
    railRiseTiles: (art?.railRise ?? 0) / TILE_UNITS,
    deckOffsetTiles,
    closed: raw.closed,
    count: n,
    totalLength: s[n - 1] ?? 0,
    pos,
    liftY,
    forward,
    up,
    right,
    quat,
    s,
    bankDeg: raw.bankDeg,
    mode: raw.mode,
    pieceType: raw.pieceType,
    pieceFlags: raw.pieceFlags,
    pieceIndex: raw.pieceIndex,
    vertCurvature,
    latCurvature,
  };
}

/**
 * Builds a `PovTrackSpline` directly from a sim `VehicleTrack` (ideal for unit tests
 * and direct sim validation).
 */
export function buildPovSplineFromVehicleTrack(
  track: VehicleTrack,
  options: { rideType?: RideType; rideName?: string } = {},
): PovTrackSpline {
  const count = track.points.length / 3;
  const pos = new Float32Array(count * 3);
  const tangent = new Float32Array(count * 3);
  const bankDeg = new Float32Array(count);
  const mode = new Uint8Array(count);
  const pieceType = new Uint16Array(count);
  const pieceFlags = new Uint16Array(count);
  const pieceIndex = new Int32Array(count);

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const p = worldToPov3D(track.points[o]!, track.points[o + 1]!, track.points[o + 2]!);
    pos[o] = p.x;
    pos[o + 1] = p.y;
    pos[o + 2] = p.z;
  }

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const prevIdx = i > 0 ? i - 1 : track.loop ? Math.max(0, count - 2) : 0;
    const nextIdx = i + 1 < count ? i + 1 : track.loop ? Math.min(count - 1, 1) : count - 1;
    const pO = prevIdx * 3;
    const nO = nextIdx * 3;
    const dx = pos[nO]! - pos[pO]!;
    const dy = pos[nO + 1]! - pos[pO + 1]!;
    const dz = pos[nO + 2]! - pos[pO + 2]!;
    const t = normalize3(dx, dy, dz);
    tangent[o] = t.x;
    tangent[o + 1] = t.y;
    tangent[o + 2] = t.z;

    const seg = Math.min(i, Math.max(0, count - 2));
    const sinB = track.bankSinQ8[seg]! / 256;
    const cosB = track.bankCosQ8[seg]! / 256;
    bankDeg[i] = Math.atan2(sinB, cosB) * RAD_TO_DEG;
    if (track.invertedSegments[seg]) {
      pieceFlags[i] = PieceFlag.Looping;
    }
    pieceIndex[i] = 0;
  }

  const rideType = options.rideType ?? RideType.SteelLoopingCoaster;
  return buildPovSplineFromRawSamples({
    rideId: track.rideId,
    rideType,
    rideName: options.rideName ?? RIDE_CATALOG[rideType]?.name ?? `Ride ${track.rideId + 1}`,
    trackColourIndex: 0,
    vehicleColourIndex: 0,
    closed: track.loop,
    count,
    pos,
    tangent,
    bankDeg,
    mode,
    pieceType,
    pieceFlags,
    pieceIndex,
  });
}

interface SnapshotPieceRow {
  pieceId: number;
  prevId: number;
  nextId: number;
  x: number;
  y: number;
  z: number;
  pieceType: number;
  dir: number;
  mode: number;
}

/**
 * Reconstructs continuous 3D splines for EVERY tracked ride present in a `Snapshot`
 * using the exact piece sample tables (`PIECES_BY_ID`, `SAMPLES`).
 */
export function buildAllPovTracksFromSnapshot(snapshot: Snapshot): Map<number, PovTrackSpline> {
  const byRide = new Map<number, Map<number, SnapshotPieceRow>>();
  const data = snapshot.tracks.data;
  const links = snapshot.trackLinks;

  for (let i = 0; i < snapshot.tracks.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const lo = i * TRACK_LINK_STRIDE;
    const word = data[o + 3]!;
    const rideId = word >>> 16;
    const pieceType = trackPieceType(word);
    if (!PIECES_BY_ID[pieceType]) continue;
    const dir = trackDirection(word);
    const mode = (word >>> 10) & 7;
    const pieceId = links[lo]!;
    const prevId = links[lo + 1]!;
    const nextId = links[lo + 2]!;
    let map = byRide.get(rideId);
    if (!map) {
      map = new Map();
      byRide.set(rideId, map);
    }
    map.set(pieceId, {
      pieceId,
      prevId,
      nextId,
      // Snapshot track rows store tile center (x * 256 + 128); recover tile origin.
      x: Math.floor(data[o]! / TILE_UNITS),
      y: Math.floor(data[o + 1]! / TILE_UNITS),
      z: Math.round(data[o + 2]! / TRACK_Z_STEP),
      pieceType,
      dir,
      mode,
    });
  }

  // Index ride metadata from snapshot.rideInfo
  const rideMeta = new Map<
    number,
    { type: RideType; name: string; trackColour: number; vehicleColour: number }
  >();
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    const id = snapshot.rideInfo[o + RideInfo.Id]!;
    const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
    const def = RIDE_CATALOG[type];
    rideMeta.set(id, {
      type,
      name: `${def?.name ?? 'Ride'} ${id + 1}`,
      trackColour: snapshot.rideInfo[o + RideInfo.TrackColour] ?? 0,
      vehicleColour: snapshot.rideInfo[o + RideInfo.VehicleColour] ?? 0,
    });
  }

  const result = new Map<number, PovTrackSpline>();
  const half = TILE_UNITS / 2;

  for (const [rideId, pieces] of byRide) {
    if (pieces.size === 0) continue;
    // Choose chain start: prefer an open head (prevId < 0 or missing), else a station piece, else first piece.
    let head: SnapshotPieceRow | undefined;
    for (const row of pieces.values()) {
      if (row.prevId < 0 || !pieces.has(row.prevId)) {
        head = row;
        break;
      }
    }
    if (!head) {
      for (const row of pieces.values()) {
        if ((PIECES_BY_ID[row.pieceType]!.flags & PieceFlag.Station) !== 0) {
          head = row;
          break;
        }
      }
    }
    if (!head) head = pieces.values().next().value;
    if (!head) continue;

    // Walk ordered piece chain
    const ordered: SnapshotPieceRow[] = [];
    const visited = new Set<number>();
    let cur: SnapshotPieceRow | undefined = head;
    let closed = false;
    while (cur && !visited.has(cur.pieceId)) {
      visited.add(cur.pieceId);
      ordered.push(cur);
      if (cur.nextId === head.pieceId && ordered.length > 1) {
        closed = true;
        break;
      }
      cur = cur.nextId >= 0 ? pieces.get(cur.nextId) : undefined;
    }

    if (ordered.length === 0) continue;

    // Count total samples
    let totalSamples = 1;
    for (const row of ordered) {
      totalSamples += PIECES_BY_ID[row.pieceType]!.sampleCount - 1;
    }
    if (totalSamples < 2) continue;

    const pos = new Float32Array(totalSamples * 3);
    const tangent = new Float32Array(totalSamples * 3);
    const bankDeg = new Float32Array(totalSamples);
    const mode = new Uint8Array(totalSamples);
    const pieceTypeArr = new Uint16Array(totalSamples);
    const pieceFlagsArr = new Uint16Array(totalSamples);
    const pieceIndexArr = new Int32Array(totalSamples);

    let n = 0;
    for (let pi = 0; pi < ordered.length; pi++) {
      const row = ordered[pi]!;
      const def = PIECES_BY_ID[row.pieceType]!;
      const ox = row.x * TILE_UNITS;
      const oy = row.y * TILE_UNITS;
      const oz = row.z * TRACK_Z_STEP;
      const lastOpen = !closed && pi === ordered.length - 1;
      const end = def.sampleStart + (lastOpen ? def.sampleCount : def.sampleCount - 1);
      for (let k = def.sampleStart; k < end; k++, n++) {
        const lx = SAMPLES.x[k]! - half;
        const ly = SAMPLES.y[k]! - half;
        const ltx = SAMPLES.tx[k]!;
        const lty = SAMPLES.ty[k]!;
        let px: number;
        let py: number;
        let qx: number;
        let qy: number;
        switch (row.dir & 3) {
          case 0:
            px = lx;
            py = ly;
            qx = ltx;
            qy = lty;
            break;
          case 1:
            px = -ly;
            py = lx;
            qx = -lty;
            qy = ltx;
            break;
          case 2:
            px = -lx;
            py = -ly;
            qx = -ltx;
            qy = -lty;
            break;
          default:
            px = ly;
            py = -lx;
            qx = lty;
            qy = -ltx;
            break;
        }
        const wx = ox + half + px;
        const wy = oy + half + py;
        const wz = oz + SAMPLES.z[k]!;
        const o = n * 3;
        pos[o] = wx / TILE_UNITS;
        pos[o + 1] = wz / TILE_UNITS;
        pos[o + 2] = wy / TILE_UNITS;
        tangent[o] = qx / TANGENT_ONE;
        tangent[o + 1] = SAMPLES.tz[k]! / TANGENT_ONE;
        tangent[o + 2] = qy / TANGENT_ONE;
        bankDeg[n] = SAMPLES.bank[k]!;
        mode[n] = row.mode;
        pieceTypeArr[n] = row.pieceType;
        pieceFlagsArr[n] = def.flags;
        pieceIndexArr[n] = pi;
      }
    }

    if (closed && n < totalSamples) {
      const o = n * 3;
      pos[o] = pos[0]!;
      pos[o + 1] = pos[1]!;
      pos[o + 2] = pos[2]!;
      tangent[o] = tangent[0]!;
      tangent[o + 1] = tangent[1]!;
      tangent[o + 2] = tangent[2]!;
      bankDeg[n] = bankDeg[0]!;
      mode[n] = mode[n - 1]!;
      pieceTypeArr[n] = pieceTypeArr[n - 1]!;
      pieceFlagsArr[n] = pieceFlagsArr[n - 1]!;
      pieceIndexArr[n] = pieceIndexArr[n - 1]!;
      n++;
    }

    const meta = rideMeta.get(rideId);
    const spline = buildPovSplineFromRawSamples({
      rideId,
      rideType: meta?.type ?? RideType.SteelLoopingCoaster,
      rideName: meta?.name ?? `Ride ${rideId + 1}`,
      trackColourIndex: meta?.trackColour ?? 0,
      vehicleColourIndex: meta?.vehicleColour ?? 0,
      closed,
      count: n,
      pos: pos.subarray(0, n * 3),
      tangent: tangent.subarray(0, n * 3),
      bankDeg: bankDeg.subarray(0, n),
      mode: mode.subarray(0, n),
      pieceType: pieceTypeArr.subarray(0, n),
      pieceFlags: pieceFlagsArr.subarray(0, n),
      pieceIndex: pieceIndexArr.subarray(0, n),
    });
    result.set(rideId, spline);
  }

  return result;
}

/** Fast fingerprint of all track pieces + ride colours in a snapshot to detect rebuilds. */
export function trackLayoutFingerprint(snapshot: Snapshot): string {
  const count = snapshot.tracks.count;
  let hash = count * 2654435761;
  const data = snapshot.tracks.data;
  const links = snapshot.trackLinks;
  for (let i = 0; i < count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const lo = i * TRACK_LINK_STRIDE;
    hash = Math.imul(hash ^ data[o]!, 16777619);
    hash = Math.imul(hash ^ data[o + 1]!, 16777619);
    hash = Math.imul(hash ^ data[o + 2]!, 16777619);
    hash = Math.imul(hash ^ data[o + 3]!, 16777619);
    hash = Math.imul(hash ^ links[lo]!, 16777619);
    hash = Math.imul(hash ^ links[lo + 2]!, 16777619);
  }
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    hash = Math.imul(hash ^ snapshot.rideInfo[o + RideInfo.TrackColour]!, 16777619);
    hash = Math.imul(hash ^ snapshot.rideInfo[o + RideInfo.VehicleColour]!, 16777619);
  }
  return `${count}:${hash >>> 0}`;
}

function wrapArcLength(spline: PovTrackSpline, arc: number): number {
  const total = spline.totalLength;
  if (total <= EPS) return 0;
  if (spline.closed) {
    return ((arc % total) + total) % total;
  }
  return Math.max(0, Math.min(total, arc));
}

function segmentAtArcLength(spline: PovTrackSpline, arc: number): { index: number; t: number } {
  const n = spline.count;
  if (n < 2) return { index: 0, t: 0 };
  const clamped = wrapArcLength(spline, arc);
  const sArr = spline.s;
  let low = 0;
  let high = n - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (clamped >= sArr[mid]!) low = mid;
    else high = mid - 1;
  }
  const s0 = sArr[low]!;
  const s1 = sArr[low + 1]!;
  const span = s1 - s0;
  const t = span > EPS ? Math.max(0, Math.min(1, (clamped - s0) / span)) : 0;
  return { index: low, t };
}

function sampleIndexWrapped(spline: PovTrackSpline, idx: number): number {
  const n = spline.count;
  if (spline.closed) {
    const ring = n - 1;
    return ((idx % ring) + ring) % ring;
  }
  return Math.max(0, Math.min(n - 1, idx));
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function rawQuatAtArcLength(spline: PovTrackSpline, arc: number): Quat {
  const { index, t } = segmentAtArcLength(spline, arc);
  const q0 = index * 4;
  const q1 = (index + 1) * 4;
  return slerpQuat(
    {
      x: spline.quat[q0]!,
      y: spline.quat[q0 + 1]!,
      z: spline.quat[q0 + 2]!,
      w: spline.quat[q0 + 3]!,
    },
    {
      x: spline.quat[q1]!,
      y: spline.quat[q1 + 1]!,
      z: spline.quat[q1 + 2]!,
      w: spline.quat[q1 + 3]!,
    },
    t,
  );
}

/**
 * Samples a smooth, gimbal-lock-free 3D camera frame at arc-length `arcLength`
 * along `spline`, with cubic Catmull-Rom position interpolation, quaternion-smoothed
 * orientation, seated eye offset, and composed head-look.
 */
export function samplePovSpline(
  spline: PovTrackSpline,
  arcLength: number,
  options: {
    yawRad?: number;
    pitchRad?: number;
    speedKmh?: number;
    backwards?: boolean;
    eyeHeightTiles?: number;
  } = {},
): PovCameraFrame {
  const clamped = wrapArcLength(spline, arcLength);
  const { index, t } = segmentAtArcLength(spline, clamped);

  // Cubic Catmull-Rom position smoothing
  const i0 = sampleIndexWrapped(spline, index - 1) * 3;
  const i1 = sampleIndexWrapped(spline, index) * 3;
  const i2 = sampleIndexWrapped(spline, index + 1) * 3;
  const i3 = sampleIndexWrapped(spline, index + 2) * 3;
  const position: Vec3 = {
    x: catmullRom1D(spline.pos[i0]!, spline.pos[i1]!, spline.pos[i2]!, spline.pos[i3]!, t),
    y: catmullRom1D(
      spline.pos[i0 + 1]!,
      spline.pos[i1 + 1]!,
      spline.pos[i2 + 1]!,
      spline.pos[i3 + 1]!,
      t,
    ),
    z: catmullRom1D(
      spline.pos[i0 + 2]!,
      spline.pos[i1 + 2]!,
      spline.pos[i2 + 2]!,
      spline.pos[i3 + 2]!,
      t,
    ),
  };

  // Smooth C1 quaternion filter across a compact arc window (0.12 tiles) to glide over piece joints
  const qCenter = rawQuatAtArcLength(spline, clamped);
  const smoothHalfWindow = Math.min(0.12, spline.totalLength * 0.02);
  let qSmooth = qCenter;
  if (smoothHalfWindow > 1e-4) {
    const qBack = rawQuatAtArcLength(spline, clamped - smoothHalfWindow);
    const qAhead = rawQuatAtArcLength(spline, clamped + smoothHalfWindow);
    const qAvg = slerpQuat(qBack, qAhead, 0.5);
    qSmooth = slerpQuat(qCenter, qAvg, 0.45);
  }

  const basis = basisFromQuat(qSmooth);
  const up = basis.up;
  let right = basis.right;
  let forward = basis.forward;
  const backwards = Boolean(options.backwards);
  if (backwards) {
    forward = { x: -forward.x, y: -forward.y, z: -forward.z };
    right = { x: -right.x, y: -right.y, z: -right.z };
  }

  const defaultEye =
    spline.style === 'suspended' ? SUSPENDED_EYE_OFFSET_TILES : SEATED_EYE_HEIGHT_TILES;
  const eyeOffset = options.eyeHeightTiles ?? defaultEye;
  const eye: Vec3 = {
    x: position.x + up.x * eyeOffset,
    y: position.y + up.y * eyeOffset,
    z: position.z + up.z * eyeOffset,
  };

  const { camForward, camRight, camUp } = composeHeadLook(
    forward,
    right,
    up,
    options.yawRad ?? 0,
    options.pitchRad ?? 0,
  );

  // Telemetry calculations
  const speedKmh = Math.max(0, options.speedKmh ?? 0);
  const speedTilesPerSec = speedKmh / (3.6 * 6.0); // 1 tile ≈ 6.0 m
  const kVert =
    spline.vertCurvature[index]! +
    (spline.vertCurvature[index + 1]! - spline.vertCurvature[index]!) * t;
  const kLat =
    spline.latCurvature[index]! +
    (spline.latCurvature[index + 1]! - spline.latCurvature[index]!) * t;
  // Rider seat specific force = gravity projection onto seat up + centripetal acceleration (v²*k / g)
  // Using 1 tile ≈ 6.0 m, g ≈ 9.81 m/s² -> g_tiles ≈ 1.635 tiles/s²
  const gTiles = 9.81 / 6.0;
  const verticalG = up.y + (speedTilesPerSec * speedTilesPerSec * kVert) / gTiles;
  const lateralG = right.y + (speedTilesPerSec * speedTilesPerSec * kLat) / gTiles;

  const horizForward = Math.hypot(forward.x, forward.z);
  const pitchDeg = Math.atan2(forward.y, horizForward) * RAD_TO_DEG;

  // Roll angle relative to horizon (well-defined whenever not strictly vertical)
  let rollDeg = 0;
  if (horizForward > 0.05) {
    const uH = normalize3(
      -forward.y * forward.x,
      1 - forward.y * forward.y,
      -forward.y * forward.z,
    );
    const rH = normalize3(
      forward.y * uH.z - forward.z * uH.y,
      forward.z * uH.x - forward.x * uH.z,
      forward.x * uH.y - forward.y * uH.x,
    );
    rollDeg = Math.atan2(dot3(up, rH), dot3(up, uH)) * RAD_TO_DEG;
  }

  const lift =
    (spline.liftY[index] ?? 0) +
    ((spline.liftY[index + 1] ?? spline.liftY[index] ?? 0) - (spline.liftY[index] ?? 0)) * t;
  const heightLevels = ((position.y - lift) * TILE_UNITS) / Z_STEP;
  const heightM = Math.max(0, heightLevels * METERS_PER_LEVEL);

  return {
    position,
    eye,
    forward,
    right,
    up,
    camForward,
    camRight,
    camUp,
    pitchDeg,
    rollDeg,
    verticalG,
    lateralG,
    speedKmh,
    heightM,
    progress: spline.totalLength > EPS ? clamped / spline.totalLength : 0,
    arcLength: clamped,
    mode: spline.mode[index] ?? 0,
    backwards,
  };
}

/**
 * Projects a 3D car position onto `spline` to find its closest arc-length `s`.
 * When `hintArc` is provided, biases toward continuity near the previous position
 * so self-crossing layouts (loops, figure-8s, stacked helices) never jump to the wrong level.
 */
export function projectPointOntoSpline(
  spline: PovTrackSpline,
  point: Vec3,
  hintArc?: number,
): number {
  const n = spline.count;
  if (n < 2) return 0;

  let bestArc = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  const total = spline.totalLength;

  for (let i = 0; i < n - 1; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    const ax = spline.pos[a]!;
    // Compare against the raw unlifted simulation datum so raw snapshot car positions
    // project accurately onto stacked crossings, helices, and loops.
    const ay = spline.pos[a + 1]! - (spline.liftY[i] ?? 0);
    const az = spline.pos[a + 2]!;
    const dx = spline.pos[b]! - ax;
    const dy = spline.pos[b + 1]! - (spline.liftY[i + 1] ?? 0) - ay;
    const dz = spline.pos[b + 2]! - az;
    const lenSq = dx * dx + dy * dy + dz * dz;
    let t = 0;
    if (lenSq > EPS) {
      t = ((point.x - ax) * dx + (point.y - ay) * dy + (point.z - az) * dz) / lenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    const distSq = (point.x - px) ** 2 + (point.y - py) ** 2 + (point.z - pz) ** 2;
    const candArc = spline.s[i]! + (spline.s[i + 1]! - spline.s[i]!) * t;

    let score = distSq;
    if (hintArc !== undefined && total > EPS) {
      let dArc = Math.abs(candArc - hintArc);
      if (spline.closed) dArc = Math.min(dArc, total - dArc);
      // Small continuity penalty prevents jumping to overlapping track at crossings/loops
      if (dArc > 1.5) score += 0.25 + dArc * 0.02;
    }
    if (score < bestScore) {
      bestScore = score;
      bestArc = candArc;
    }
  }
  return bestArc;
}

export interface LeadCarTarget {
  trainIndex: number;
  x: number;
  y: number;
  z: number;
  carRowIndex: number;
}

/** Lists all lead cars (front car of each train) belonging to `rideId` in a snapshot. */
export function findRideLeadCars(snapshot: Snapshot, rideId: number): LeadCarTarget[] {
  const leads: LeadCarTarget[] = [];
  const data = snapshot.cars.data;
  for (let i = 0; i < snapshot.cars.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const pose = decodeCarPose(data[o + 3]!);
    if (pose.rideId !== rideId || pose.trailing) continue;
    leads.push({
      trainIndex: leads.length,
      x: data[o]!,
      y: data[o + 1]!,
      z: data[o + 2]!,
      carRowIndex: i,
    });
  }
  return leads;
}

/**
 * Tracks a chosen train along a `PovTrackSpline` across 40 Hz snapshots and produces
 * butter-smooth 60 FPS interpolated arc-length & speed estimates.
 */
export class PovTrainTracker {
  private lastRideId = -1;
  private lastTrainIndex = -1;
  private lastTick = -1;
  private prevArc = 0;
  private currArc = 0;
  private prevTimeMs = 0;
  private currTimeMs = 0;
  private speedTilesPerSec = 0;
  private smoothSpeedKmh = 0;
  private backwards = false;
  private initialized = false;

  reset(): void {
    this.lastRideId = -1;
    this.lastTrainIndex = -1;
    this.lastTick = -1;
    this.initialized = false;
    this.speedTilesPerSec = 0;
    this.smoothSpeedKmh = 0;
    this.backwards = false;
  }

  /**
   * Updates tracking state from the latest snapshot and returns the smooth
   * interpolated `(arcLength, speedKmh, backwards, trainCount)` at `nowMs`.
   */
  sample(
    snapshot: Snapshot,
    spline: PovTrackSpline,
    requestedTrainIndex: number,
    nowMs: number,
  ): {
    arcLength: number;
    speedKmh: number;
    backwards: boolean;
    trainIndex: number;
    trainCount: number;
  } {
    const leads = findRideLeadCars(snapshot, spline.rideId);
    const trainCount = leads.length;
    if (trainCount === 0) {
      return {
        arcLength: this.initialized ? this.currArc : 0,
        speedKmh: 0,
        backwards: false,
        trainIndex: 0,
        trainCount: 0,
      };
    }
    const trainIndex = ((requestedTrainIndex % trainCount) + trainCount) % trainCount;
    const lead = leads[trainIndex]!;

    if (spline.rideId !== this.lastRideId || trainIndex !== this.lastTrainIndex) {
      this.reset();
      this.lastRideId = spline.rideId;
      this.lastTrainIndex = trainIndex;
    }

    if (!this.initialized || snapshot.tick !== this.lastTick) {
      const point = worldToPov3D(lead.x, lead.y, lead.z);
      const nextArc = projectPointOntoSpline(
        spline,
        point,
        this.initialized ? this.currArc : undefined,
      );
      if (!this.initialized) {
        this.prevArc = nextArc;
        this.currArc = nextArc;
        this.prevTimeMs = nowMs;
        this.currTimeMs = nowMs;
        this.lastTick = snapshot.tick;
        this.initialized = true;
      } else {
        const dtTicks = Math.max(1, snapshot.tick - this.lastTick);
        const dtMs = Math.max(4, nowMs - this.currTimeMs);
        let dArc = nextArc - this.currArc;
        if (spline.closed && spline.totalLength > EPS) {
          if (dArc > spline.totalLength * 0.5) dArc -= spline.totalLength;
          else if (dArc < -spline.totalLength * 0.5) dArc += spline.totalLength;
        }
        // Detect direction of travel (shuttle reverse vs forward)
        if (Math.abs(dArc) > 0.002) {
          this.backwards = dArc < 0;
        }
        const instTilesPerSec = dArc / (dtMs / 1000);
        // Clamp extreme teleports (e.g., save reload)
        if (Math.abs(dArc) < 6) {
          this.speedTilesPerSec = this.speedTilesPerSec * 0.35 + instTilesPerSec * 0.65;
        } else {
          this.speedTilesPerSec = 0;
        }
        // Derive km/h from simulation ticks using the exact sim speed scale (1 world unit/tick = 5.1 km/h)
        const worldUnitsPerTick = (Math.abs(dArc) * TILE_UNITS) / dtTicks;
        const rawKmh = speedQ8ToKmh(worldUnitsPerTick * 256);
        this.smoothSpeedKmh =
          Math.abs(dArc) < 6 ? this.smoothSpeedKmh * 0.5 + rawKmh * 0.5 : rawKmh;

        this.prevArc = this.currArc;
        this.currArc = nextArc;
        this.prevTimeMs = this.currTimeMs;
        this.currTimeMs = nowMs;
        this.lastTick = snapshot.tick;
      }
    }

    // Smooth sub-tick extrapolation (capped at 65ms so pausing stops cleanly)
    const elapsedSec = Math.max(0, Math.min(0.065, (nowMs - this.currTimeMs) / 1000));
    const extrapolated = wrapArcLength(spline, this.currArc + this.speedTilesPerSec * elapsedSec);
    // Keep unused field meaningful for diagnostics
    void this.prevArc;
    void this.prevTimeMs;

    return {
      arcLength: extrapolated,
      speedKmh: this.smoothSpeedKmh,
      backwards: this.backwards,
      trainIndex,
      trainCount,
    };
  }
}

/** True for rides that continuously travel along a water trough, rapids channel, or open lake. */
export function isWaterChannelRide(spline: PovTrackSpline): boolean {
  if (spline.style === 'water') return true;
  const def = RIDE_CATALOG[spline.rideType];
  return def?.category === 'water';
}

/** True for rides capable of water splashdowns (all water rides plus water-capable coasters). */
export function isSplashCapableRide(spline: PovTrackSpline): boolean {
  if (isWaterChannelRide(spline)) return true;
  const def = RIDE_CATALOG[spline.rideType];
  return Boolean(def?.allowsWater);
}

export interface PovSplashTrigger {
  /** Normalized splashdown intensity in [0.5, 1.0], scaled by drop height and impact speed. */
  intensity: number;
}

export interface PovWaterLookup {
  width: number;
  height: number;
  heights: Uint8Array;
  waterLevel?: Uint8Array;
}

/**
 * Stateful, zero-allocation water-ride splashdown detector driven by the active car's POV spline motion.
 * Fires once per drop bottom-out (with cooldown) on water rides and water-capable coasters, and never
 * triggers on dry coasters, bobsled troughs, or road rides.
 */
export class PovWaterSplashDetector {
  private lastRideId = -1;
  private descending = false;
  private descentDropTiles = 0;
  private peakDescentPitchDeg = 0;
  private passedWaterSplashPiece = false;
  private lastY = 0;
  private hasLastY = false;
  private cooldownUntilSec = -Infinity;

  reset(): void {
    this.lastRideId = -1;
    this.descending = false;
    this.descentDropTiles = 0;
    this.peakDescentPitchDeg = 0;
    this.passedWaterSplashPiece = false;
    this.lastY = 0;
    this.hasLastY = false;
    this.cooldownUntilSec = -Infinity;
  }

  /**
   * Advances splashdown detection for the current POV frame.
   * Returns a `PovSplashTrigger` on the exact frame a water-ride drop bottoms out, or `null`.
   */
  update(
    spline: PovTrackSpline | null,
    frame: PovCameraFrame,
    timeSec: number,
    map?: PovWaterLookup | null,
  ): PovSplashTrigger | null {
    if (!spline || !isSplashCapableRide(spline)) {
      if (this.lastRideId !== -1) this.reset();
      return null;
    }

    if (spline.rideId !== this.lastRideId) {
      this.reset();
      this.lastRideId = spline.rideId;
      this.lastY = frame.position.y;
      this.hasLastY = true;
    }

    const { index } = segmentAtArcLength(spline, frame.arcLength);
    const pFlags = spline.pieceFlags[index] ?? 0;
    const pType = spline.pieceType[index] ?? 0;
    const isWaterSplashPiece =
      (pFlags & PieceFlag.WaterSplash) !== 0 || pType === LEGACY_PIECE_IDS.WaterSplashDrop;
    const channelRide = isWaterChannelRide(spline);

    let overLake = false;
    if (map?.waterLevel) {
      const tx = Math.floor(frame.position.x);
      const tz = Math.floor(frame.position.z);
      if (tx >= 0 && tz >= 0 && tx < map.width && tz < map.height) {
        const tile = tz * map.width + tx;
        overLake = (map.waterLevel[tile] ?? 0) > (map.heights[tile] ?? 0);
      }
    }

    if (isWaterSplashPiece) {
      this.passedWaterSplashPiece = true;
    }

    const curY = frame.position.y;
    const dy = this.hasLastY ? this.lastY - curY : 0;
    this.lastY = curY;
    this.hasLastY = true;

    // Ignore giant teleport jumps (e.g. loop wrap or train switch)
    if (Math.abs(dy) > 2.5) {
      this.descending = false;
      this.descentDropTiles = 0;
      this.peakDescentPitchDeg = 0;
      this.passedWaterSplashPiece = false;
      return null;
    }

    // Track active downward chute / drop descent (in 3D world scale, Down25 is ~-14 deg)
    if (frame.pitchDeg < -6.0 || (isWaterSplashPiece && frame.pitchDeg <= -1.5)) {
      if (!this.descending) {
        this.descending = true;
        this.descentDropTiles = 0;
        this.peakDescentPitchDeg = frame.pitchDeg;
      }
      if (dy > 0) this.descentDropTiles += dy;
      if (frame.pitchDeg < this.peakDescentPitchDeg) {
        this.peakDescentPitchDeg = frame.pitchDeg;
      }
      return null;
    }

    // Continue accumulating vertical fall while leveling out near the bottom of the drop
    if (this.descending && dy > 0) {
      this.descentDropTiles += dy;
    }

    // Detect bottom-out impact as the bow levels out into the splash pool
    if (this.descending && frame.pitchDeg >= -6.0) {
      const qualifiesExplicit =
        this.passedWaterSplashPiece && this.descentDropTiles >= 0.14 && frame.speedKmh >= 10;
      const qualifiesChannelDrop =
        channelRide &&
        this.peakDescentPitchDeg <= -8.5 &&
        this.descentDropTiles >= 0.18 &&
        frame.speedKmh >= 14;
      const qualifiesLakeDrop =
        !channelRide &&
        overLake &&
        this.peakDescentPitchDeg <= -10 &&
        this.descentDropTiles >= 0.25 &&
        frame.speedKmh >= 20;

      const shouldFire =
        (qualifiesExplicit || qualifiesChannelDrop || qualifiesLakeDrop) &&
        timeSec >= this.cooldownUntilSec;

      if (shouldFire) {
        const dropFactor = Math.max(0, Math.min(1, (this.descentDropTiles - 0.14) / 0.65));
        const speedFactor = Math.max(0, Math.min(1, (frame.speedKmh - 14) / 30));
        const bonus = this.passedWaterSplashPiece ? 0.14 : 0;
        const intensity = Math.max(
          0.52,
          Math.min(1.0, 0.44 + 0.34 * dropFactor + 0.28 * speedFactor + bonus),
        );
        this.descending = false;
        this.descentDropTiles = 0;
        this.peakDescentPitchDeg = 0;
        this.passedWaterSplashPiece = false;
        this.cooldownUntilSec = timeSec + 1.4;
        return { intensity };
      }

      // Reset if we leveled completely out on a minor bump that didn't qualify
      if (frame.pitchDeg >= -3.5) {
        this.descending = false;
        this.descentDropTiles = 0;
        this.peakDescentPitchDeg = 0;
        this.passedWaterSplashPiece = false;
      }
    }

    return null;
  }
}
