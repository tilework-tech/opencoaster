import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { RideMode } from './ride-modes';
import { RideType } from './ride-types/ids';
import type { VehicleTrack } from '../vehicles/vehicle-track';

/** Configurable lap limits for Go-Karts Race Mode. */
export const MIN_RACE_LAPS = 1;
export const MAX_RACE_LAPS = 10;
export const DEFAULT_RACE_LAPS = 2;

/** Racing grid size bounds (2-lane starting grid along the station platform). */
export const MIN_GO_KARTS = 6;
export const MAX_GO_KARTS = 16;

/** Base racing cruise speed in Q8 world units per tick (~36 km/h). */
export const GO_KART_BASE_SPEED_Q8 = 1280;

/** Distinct sculpted kart livery variants rendered in the atlas. */
export const GO_KART_LIVERIES = 6;

/** Lateral offset stored in `vehicles.cols.swing` for the left (-) and right (+) racing lanes. */
export const GO_KART_LANE_SWING = 96;

/** Maximum lateral displacement from track centerline in world units (~0.13 tile, inside ±0.285 roadway). */
export const GO_KART_LATERAL_WORLD = 32;

/** Longitudinal spacing between starting grid rows in Q8 world units (0.50 tile per row). */
const GRID_ROW_SPACING_Q8 = 128 * 256;
/** Offset of the front row behind the start/finish gantry at the end of the station. */
const GRID_FRONT_OFFSET_Q8 = 72 * 256;

export function isValidRaceLaps(laps: number): boolean {
  return Number.isInteger(laps) && laps >= MIN_RACE_LAPS && laps <= MAX_RACE_LAPS;
}

export function effectiveRaceLaps(rawLaps: number): number {
  return rawLaps >= MIN_RACE_LAPS && rawLaps <= MAX_RACE_LAPS ? rawLaps : DEFAULT_RACE_LAPS;
}

export function isGoKartsType(typeId: number): boolean {
  return typeId === RideType.GoKarts;
}

export function isGoKartsRaceMode(world: World, rideSlot: number): boolean {
  const rides = world.rides.cols;
  return rides.typeId[rideSlot] === RideType.GoKarts && rides.mode[rideSlot] === RideMode.Race;
}

/** Deterministic 32-bit unsigned hash (no world.rng on hot paths). */
export function goKartHash(a: number, b: number, c: number): number {
  let h =
    (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35)) >>>
    0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Natural number of karts for a Go-Karts track from its station length (2 karts per station tile
 * on the 2-lane starting grid, clamped to [6, 16]). Also capped so the whole grid fits on the loop.
 */
export function goKartGridCapacity(track: VehicleTrack | undefined): number {
  if (!track || track.stationSegment < 0 || track.stationEndQ8 < 0) return 8;
  const platformQ8 = Math.max(
    TILE_UNITS * 256,
    track.stationEndQ8 - track.cumulativeLengthsQ8[track.stationSegment],
  );
  const stationTiles = Math.max(1, Math.round(platformQ8 / (TILE_UNITS * 256)));
  const byStation = Math.max(MIN_GO_KARTS, Math.min(MAX_GO_KARTS, stationTiles * 2));
  const maxByTrack = Math.max(
    MIN_GO_KARTS,
    Math.min(MAX_GO_KARTS, Math.floor(track.totalLengthQ8 / (GRID_ROW_SPACING_Q8 * 0.75)) * 2),
  );
  return Math.min(byStation, maxByTrack);
}

/** Active kart count for a Go-Karts ride (operator override if set, else automatic grid size). */
export function goKartTargetCount(
  world: World,
  rideSlot: number,
  track: VehicleTrack | undefined,
): number {
  const maxKarts = MAX_GO_KARTS;
  const requested = world.rides.cols.trainCount[rideSlot];
  if (requested > 0) return Math.max(1, Math.min(maxKarts, requested));
  return goKartGridCapacity(track);
}

/**
 * Staggered 2-lane starting grid position along the track (in Q8 arclength) and lane swing
 * (`-GO_KART_LANE_SWING` for left lane, `+GO_KART_LANE_SWING` for right lane) for kart `index`.
 */
export function goKartGridPlacement(
  track: VehicleTrack,
  index: number,
): { trackPosQ8: number; laneSwing: number } {
  const row = index >> 1;
  const rightLane = (index & 1) === 1;
  const stagger = rightLane ? 48 * 256 : 0;
  const anchor = track.stationEndQ8 >= 0 ? track.stationEndQ8 : track.totalLengthQ8;
  const raw = anchor - GRID_FRONT_OFFSET_Q8 - row * GRID_ROW_SPACING_Q8 - stagger;
  const total = track.totalLengthQ8;
  const trackPosQ8 = track.loop ? ((raw % total) + total) % total : Math.max(0, raw);
  return {
    trackPosQ8,
    laneSwing: rightLane ? GO_KART_LANE_SWING : -GO_KART_LANE_SWING,
  };
}

/**
 * Deterministic per-kart target racing speed in Q8 world units. Combines a per-race driver skill
 * factor (±10% around base speed) with subtle segment-by-segment pace variation, slope effect, and
 * slight cornering scrub so karts naturally battle side-by-side and overtake cleanly.
 */
export function goKartTargetSpeedQ8(
  baseSpeedQ8: number,
  rideId: number,
  kartIndex: number,
  raceCycle: number,
  segment: number,
  slopeAccel: number,
  lateralCurvatureQ8: number,
): number {
  const skillHash = goKartHash(rideId + 1, kartIndex + 1, raceCycle + 17);
  // Skill spread: -100 .. +140 Q8 around base speed (~±10%)
  const skillDelta = (skillHash % 241) - 100;
  // Local pace surge/dip every few segments so mid-pack battles stay lively
  const section = segment >> 2;
  const paceHash = goKartHash(rideId + 31, kartIndex * 13 + 5, raceCycle * 97 + section);
  const paceDelta = (paceHash % 111) - 55;
  // Gentle hill influence (uphill slows slightly, downhill gives a modest boost)
  const hillDelta = Math.trunc(slopeAccel * 8);
  // Slight corner scrub on tight unbanked 90-degree turns
  const cornerScrub = Math.abs(lateralCurvatureQ8) > 8 ? -120 : 0;
  return Math.max(760, baseSpeedQ8 + skillDelta + paceDelta + hillDelta + cornerScrub);
}
