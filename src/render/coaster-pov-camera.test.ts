import { describe, expect, it } from 'vitest';
import { createVehicleTrack } from '../sim/vehicles/vehicle-track';
import { PIECES_BY_ID, SAMPLES, TANGENT_ONE } from '../sim/track/catalog';
import { LEGACY_PIECE_IDS } from '../sim/track/pieces/legacy';
import { COASTER_PIECE_IDS } from '../sim/track/pieces/coasters';
import { pieceExit } from '../sim/track/construction';
import { TILE_UNITS, TRACK_Z_STEP } from '../sim/core/constants';
import { RideType } from '../sim/rides/ride-types';
import {
  buildPovSplineFromRawSamples,
  buildPovSplineFromVehicleTrack,
  clampHeadLook,
  composeHeadLook,
  isSplashCapableRide,
  isWaterChannelRide,
  MAX_LOOK_PITCH_RAD,
  MAX_LOOK_YAW_RAD,
  MIN_LOOK_PITCH_RAD,
  povTrackBankLift,
  povTrackDeckOffset,
  PovWaterSplashDetector,
  projectPointOntoSpline,
  samplePovSpline,
} from './coaster-pov-camera';
import type { PovTrackStyle } from './coaster-pov-camera';

/** Assembles a chain of catalog track pieces into RawTrackSamples for testing. */
function chainPieces(
  pieceIds: readonly number[],
  closed = false,
  rideType: RideType = RideType.SteelLoopingCoaster,
) {
  let x = 10;
  let y = 10;
  let z = 12;
  let dir = 0;

  const placed: Array<{ pieceType: number; x: number; y: number; z: number; dir: number }> = [];
  let totalSamples = 1;
  for (const pieceType of pieceIds) {
    placed.push({ pieceType, x, y, z, dir });
    const def = PIECES_BY_ID[pieceType]!;
    totalSamples += def.sampleCount - 1;
    const next = pieceExit(pieceType, x, y, z, dir);
    x = next.x;
    y = next.y;
    z = next.z;
    dir = next.dir;
  }

  const pos = new Float32Array(totalSamples * 3);
  const tangent = new Float32Array(totalSamples * 3);
  const bankDeg = new Float32Array(totalSamples);
  const mode = new Uint8Array(totalSamples);
  const pieceTypeArr = new Uint16Array(totalSamples);
  const pieceFlagsArr = new Uint16Array(totalSamples);
  const pieceIndexArr = new Int32Array(totalSamples);

  const half = TILE_UNITS / 2;
  let n = 0;
  for (let pi = 0; pi < placed.length; pi++) {
    const row = placed[pi]!;
    const def = PIECES_BY_ID[row.pieceType]!;
    const ox = row.x * TILE_UNITS;
    const oy = row.y * TILE_UNITS;
    const oz = row.z * TRACK_Z_STEP;
    const last = !closed && pi === placed.length - 1;
    const end = def.sampleStart + (last ? def.sampleCount : def.sampleCount - 1);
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
      const o = n * 3;
      pos[o] = (ox + half + px) / TILE_UNITS;
      pos[o + 1] = (oz + SAMPLES.z[k]!) / TILE_UNITS;
      pos[o + 2] = (oy + half + py) / TILE_UNITS;
      tangent[o] = qx / TANGENT_ONE;
      tangent[o + 1] = SAMPLES.tz[k]! / TANGENT_ONE;
      tangent[o + 2] = qy / TANGENT_ONE;
      bankDeg[n] = SAMPLES.bank[k]!;
      pieceTypeArr[n] = row.pieceType;
      pieceFlagsArr[n] = def.flags;
      pieceIndexArr[n] = pi;
    }
  }

  return buildPovSplineFromRawSamples({
    rideId: 0,
    rideType,
    rideName: 'Test Coaster',
    trackColourIndex: 0,
    vehicleColourIndex: 0,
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
}

function expectValidContinuousSpline(
  spline: ReturnType<typeof buildPovSplineFromRawSamples>,
  steps = 240,
) {
  let prevUp: { x: number; y: number; z: number } | null = null;
  let prevFwd: { x: number; y: number; z: number } | null = null;
  for (let i = 0; i <= steps; i++) {
    const s = (i / steps) * spline.totalLength;
    const frame = samplePovSpline(spline, s, { speedKmh: 72 });
    // Zero NaN anywhere
    for (const v of [
      frame.position.x,
      frame.position.y,
      frame.position.z,
      frame.eye.x,
      frame.eye.y,
      frame.eye.z,
      frame.forward.x,
      frame.forward.y,
      frame.forward.z,
      frame.right.x,
      frame.right.y,
      frame.right.z,
      frame.up.x,
      frame.up.y,
      frame.up.z,
      frame.pitchDeg,
      frame.rollDeg,
      frame.verticalG,
      frame.heightM,
    ]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    // Orthonormal right-handed basis
    expect(Math.hypot(frame.forward.x, frame.forward.y, frame.forward.z)).toBeCloseTo(1, 3);
    expect(Math.hypot(frame.right.x, frame.right.y, frame.right.z)).toBeCloseTo(1, 3);
    expect(Math.hypot(frame.up.x, frame.up.y, frame.up.z)).toBeCloseTo(1, 3);
    const dotFR =
      frame.forward.x * frame.right.x +
      frame.forward.y * frame.right.y +
      frame.forward.z * frame.right.z;
    const dotFU =
      frame.forward.x * frame.up.x + frame.forward.y * frame.up.y + frame.forward.z * frame.up.z;
    const dotRU =
      frame.right.x * frame.up.x + frame.right.y * frame.up.y + frame.right.z * frame.up.z;
    expect(Math.abs(dotFR)).toBeLessThan(1e-3);
    expect(Math.abs(dotFU)).toBeLessThan(1e-3);
    expect(Math.abs(dotRU)).toBeLessThan(1e-3);

    // Continuity: no sudden flip between adjacent samples
    if (prevUp && prevFwd) {
      const upDot = prevUp.x * frame.up.x + prevUp.y * frame.up.y + prevUp.z * frame.up.z;
      const fwdDot =
        prevFwd.x * frame.forward.x + prevFwd.y * frame.forward.y + prevFwd.z * frame.forward.z;
      expect(upDot).toBeGreaterThan(0.7);
      expect(fwdDot).toBeGreaterThan(0.7);
    }
    prevUp = frame.up;
    prevFwd = frame.forward;
  }
}

describe('coaster-pov-camera', () => {
  it('handles 90° vertical climbs and 90° vertical drops without gimbal flip or NaN', () => {
    const spline = chainPieces([
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToUp25,
      LEGACY_PIECE_IDS.Up25ToUp60,
      COASTER_PIECE_IDS.Up60ToUp90,
      COASTER_PIECE_IDS.Up90,
      COASTER_PIECE_IDS.Up90ToUp60,
      LEGACY_PIECE_IDS.Up60ToUp25,
      LEGACY_PIECE_IDS.Up25ToFlat,
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToDown25,
      LEGACY_PIECE_IDS.Down25ToDown60,
      COASTER_PIECE_IDS.Down60ToDown90,
      COASTER_PIECE_IDS.Down90,
      COASTER_PIECE_IDS.Down90ToDown60,
      LEGACY_PIECE_IDS.Down60ToDown25,
      LEGACY_PIECE_IDS.Down25ToFlat,
      LEGACY_PIECE_IDS.Flat,
    ]);

    expectValidContinuousSpline(spline, 300);

    let maxPitch = -90;
    let minPitch = 90;
    for (let i = 0; i <= 300; i++) {
      const f = samplePovSpline(spline, (i / 300) * spline.totalLength);
      maxPitch = Math.max(maxPitch, f.pitchDeg);
      minPitch = Math.min(minPitch, f.pitchDeg);
    }
    expect(maxPitch).toBeGreaterThan(85);
    expect(minPitch).toBeLessThan(-85);

    // Ends completely upright on level track
    const endFrame = samplePovSpline(spline, spline.totalLength);
    expect(endFrame.up.y).toBeGreaterThan(0.98);
    expect(Math.abs(endFrame.rollDeg)).toBeLessThan(3);
  });

  it('maintains smooth 360° pitch continuity through a full vertical loop', () => {
    const spline = chainPieces([
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.VerticalLoopLeft,
      LEGACY_PIECE_IDS.Flat,
    ]);

    expectValidContinuousSpline(spline, 200);

    let minUpY = 1;
    for (let i = 0; i <= 200; i++) {
      const f = samplePovSpline(spline, (i / 200) * spline.totalLength);
      minUpY = Math.min(minUpY, f.up.y);
    }
    // Rider is genuinely upside-down at the top of the loop
    expect(minUpY).toBeLessThan(-0.9);
    // Exits upright
    const exit = samplePovSpline(spline, spline.totalLength);
    expect(exit.up.y).toBeGreaterThan(0.98);
  });

  it('transitions smoothly across HalfLoopUp -> InvertedFlat -> TwistLeftFromInverted', () => {
    const spline = chainPieces([
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToUp25,
      COASTER_PIECE_IDS.HalfLoopUp,
      COASTER_PIECE_IDS.InvertedFlat,
      COASTER_PIECE_IDS.TwistLeftFromInverted,
      LEGACY_PIECE_IDS.Flat,
    ]);

    expectValidContinuousSpline(spline, 240);

    const mid = samplePovSpline(spline, spline.totalLength * 0.5);
    expect(mid.up.y).toBeLessThan(-0.8);
    const end = samplePovSpline(spline, spline.totalLength);
    expect(end.up.y).toBeGreaterThan(0.98);
  });

  it('smoothly banks through banked turns and helices and returns level', () => {
    const spline = chainPieces([
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToRightBank,
      LEGACY_PIECE_IDS.MediumRightBanked,
      LEGACY_PIECE_IDS.MediumRightBanked,
      LEGACY_PIECE_IDS.RightBankToFlat,
      LEGACY_PIECE_IDS.Flat,
    ]);

    expectValidContinuousSpline(spline, 200);

    let maxRoll = 0;
    for (let i = 0; i <= 200; i++) {
      const f = samplePovSpline(spline, (i / 200) * spline.totalLength);
      maxRoll = Math.max(maxRoll, f.rollDeg);
    }
    expect(maxRoll).toBeGreaterThan(40);
    const end = samplePovSpline(spline, spline.totalLength);
    expect(Math.abs(end.rollDeg)).toBeLessThan(3);
  });

  it('maintains smooth roll and zero gimbal flip through corkscrews and helices', () => {
    const spline = chainPieces([
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.CorkscrewLeft,
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToLeftBank,
      LEGACY_PIECE_IDS.LargeHelixLeftUp,
      LEGACY_PIECE_IDS.LeftBankToFlat,
      LEGACY_PIECE_IDS.Flat,
    ]);

    expectValidContinuousSpline(spline, 280);
    const end = samplePovSpline(spline, spline.totalLength);
    expect(end.up.y).toBeGreaterThan(0.95);
  });

  it('builds a spline from a sim VehicleTrack and projects points accurately', () => {
    // Square closed loop
    const points = new Int32Array([
      0, 0, 128, 1024, 0, 128, 1024, 1024, 128, 0, 1024, 128, 0, 0, 128,
    ]);
    const track = createVehicleTrack({
      rideId: 3,
      points,
      segmentFlags: new Uint16Array(4),
      loop: true,
    });
    const spline = buildPovSplineFromVehicleTrack(track);
    expect(spline.closed).toBe(true);
    expect(spline.totalLength).toBeCloseTo(16, 1);

    const projected = projectPointOntoSpline(spline, { x: 2, y: 0.5, z: 0 });
    expect(projected).toBeCloseTo(2, 2);
  });

  it('clamps head-look and composes cleanly onto any car attitude', () => {
    const clamped = clampHeadLook(Math.PI * 2, -Math.PI);
    expect(clamped.yaw).toBeCloseTo(MAX_LOOK_YAW_RAD, 5);
    expect(clamped.pitch).toBeCloseTo(MIN_LOOK_PITCH_RAD, 5);

    const upClamped = clampHeadLook(-Math.PI, Math.PI);
    expect(upClamped.yaw).toBeCloseTo(-MAX_LOOK_YAW_RAD, 5);
    expect(upClamped.pitch).toBeCloseTo(MAX_LOOK_PITCH_RAD, 5);

    // Car diving vertically straight down: forward=(0,-1,0), up=(1,0,0), right=(0,0,1)
    const composed = composeHeadLook(
      { x: 0, y: -1, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 1, y: 0, z: 0 },
      Math.PI / 2,
      Math.PI / 4,
    );
    expect(
      Math.hypot(composed.camForward.x, composed.camForward.y, composed.camForward.z),
    ).toBeCloseTo(1, 5);
    expect(Math.hypot(composed.camRight.x, composed.camRight.y, composed.camRight.z)).toBeCloseTo(
      1,
      5,
    );
    expect(Math.hypot(composed.camUp.x, composed.camUp.y, composed.camUp.z)).toBeCloseTo(1, 5);
    // Turning 90° right while diving straight down faces along right (z) and pitched up toward car up (x)
    expect(composed.camForward.z).toBeCloseTo(Math.SQRT1_2, 4);
    expect(composed.camForward.x).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it('applies bounded ground clearance offsets and smooth bank lift while keeping telemetry and raw projection exact', () => {
    const styles: PovTrackStyle[] = [
      'steel',
      'wood',
      'junior',
      'single-rail',
      'suspended',
      'trough',
      'water',
      'transport',
      'road',
    ];
    for (const style of styles) {
      const offset = povTrackDeckOffset(style);
      // Strictly above ground datum and strictly below 1 land level (0.25) so tunnels stay underground
      expect(offset).toBeGreaterThan(0.02);
      expect(offset).toBeLessThan(0.25);
      // Bank lift is 0 on flat upright track and 0 when inverted
      expect(povTrackBankLift(style, 0, 1)).toBeCloseTo(0, 6);
      expect(povTrackBankLift(style, 0.866, -0.5)).toBe(0);
    }

    // 60° banked upright turn receives positive smooth clearance for bankable coaster styles
    expect(povTrackBankLift('steel', Math.sin(Math.PI / 3), Math.cos(Math.PI / 3))).toBeGreaterThan(
      0.06,
    );
    expect(povTrackBankLift('wood', Math.sin(Math.PI / 3), Math.cos(Math.PI / 3))).toBeGreaterThan(
      0.1,
    );
    expect(
      povTrackBankLift('trough', Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)),
    ).toBeGreaterThan(0.14);

    // Height telemetry reports the unshifted simulation altitude (z=12 track steps = 6 land levels = 9.0 m)
    const flatSpline = chainPieces([LEGACY_PIECE_IDS.Flat, LEGACY_PIECE_IDS.Flat]);
    const frame = samplePovSpline(flatSpline, flatSpline.totalLength * 0.5);
    expect(frame.position.y).toBeCloseTo(1.5 + povTrackDeckOffset('steel'), 4);
    expect(frame.heightM).toBeCloseTo(9.0, 2);

    // Raw world point projection matches the lower vs upper deck of a stacked crossing accurately
    const points = new Int32Array([0, 0, 256, 1024, 0, 256, 1024, 0, 320, 0, 0, 320]);
    const stackedTrack = createVehicleTrack({
      rideId: 7,
      points,
      segmentFlags: new Uint16Array(3),
      loop: false,
    });
    const stackedSpline = buildPovSplineFromVehicleTrack(stackedTrack);
    const lowerArc = projectPointOntoSpline(stackedSpline, { x: 2, y: 1.0, z: 0 });
    const upperArc = projectPointOntoSpline(stackedSpline, { x: 2, y: 1.25, z: 0 });
    expect(lowerArc).toBeCloseTo(2, 2);
    expect(upperArc).toBeCloseTo(6.25, 2);
  });

  it('triggers water splashdowns on water rides & water coasters with cooldown, and never on dry coasters', () => {
    const dropPieces = [
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.WaterSplashDrop,
      LEGACY_PIECE_IDS.Down25,
      LEGACY_PIECE_IDS.Down25,
      LEGACY_PIECE_IDS.Down25ToFlat,
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.Flat,
    ];
    const dryDropPieces = [
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.FlatToDown25,
      LEGACY_PIECE_IDS.Down25,
      LEGACY_PIECE_IDS.Down25,
      LEGACY_PIECE_IDS.Down25ToFlat,
      LEGACY_PIECE_IDS.Flat,
      LEGACY_PIECE_IDS.Flat,
    ];

    const runSplashPass = (rideType: RideType, pieces: readonly number[]) => {
      const spline = chainPieces(pieces, false, rideType);
      const detector = new PovWaterSplashDetector();
      const hits: number[] = [];
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        const s = (i / steps) * spline.totalLength;
        const frame = samplePovSpline(spline, s, { speedKmh: 36 });
        const trigger = detector.update(spline, frame, i * 0.03);
        if (trigger) hits.push(trigger.intensity);
      }
      return { spline, hits };
    };

    // Water channel rides (Log Flume, River Rapids, Breakwater Splash Boats) trigger cleanly once per drop
    for (const waterRide of [
      RideType.LogFlume,
      RideType.RiverRapids,
      RideType.BreakwaterSplashBoats,
    ]) {
      const { spline, hits } = runSplashPass(waterRide, dropPieces);
      expect(isWaterChannelRide(spline)).toBe(true);
      expect(isSplashCapableRide(spline)).toBe(true);
      expect(hits.length).toBe(1);
      expect(hits[0]!).toBeGreaterThanOrEqual(0.52);
      expect(hits[0]!).toBeLessThanOrEqual(1.0);
    }

    // Standard Log Flume drop (without explicit WaterSplashDrop piece) still splashes on bottom-out
    const unflaggedFlume = runSplashPass(RideType.LogFlume, dryDropPieces);
    expect(unflaggedFlume.hits.length).toBe(1);

    // Water Coaster (Estuary Run) triggers splashdown on WaterSplashDrop pieces
    const estuary = runSplashPass(RideType.EstuaryRun, dropPieces);
    expect(isWaterChannelRide(estuary.spline)).toBe(false);
    expect(isSplashCapableRide(estuary.spline)).toBe(true);
    expect(estuary.hits.length).toBe(1);

    // Dry coasters, bobsled troughs, suspended coasters, and road rides NEVER trigger water splashes!
    for (const dryRide of [
      RideType.SteelLoopingCoaster,
      RideType.IronVortex,
      RideType.WoodenCoaster,
      RideType.NightTalon,
      RideType.AlpineSled,
      RideType.GoKarts,
    ]) {
      const { spline, hits } = runSplashPass(dryRide, dryDropPieces);
      expect(isWaterChannelRide(spline)).toBe(false);
      expect(isSplashCapableRide(spline)).toBe(false);
      expect(hits).toEqual([]);
    }
  });
});
