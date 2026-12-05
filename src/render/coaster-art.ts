import type { DISTRICT_RIDES } from './ride-modules/district-tracks';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { PIECES, PIECES_BY_ID, SAMPLES } from '../sim/track/catalog';
import { rulesAllowPiece } from '../sim/track/piece-rules';
import { PieceFlag, PieceMode } from '../sim/track/track-types';
import type { TrackPieceDef } from '../sim/track/track-types';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { COASTERS } from './ride-modules/coasters';
import type { WATER_RIDES } from './ride-modules/water';
import type { TRANSPORT_RIDES } from './ride-modules/transport';
import { trackArtByFamily, trackArtByRide } from './ride-modules';
import type { TrackRideArt } from './ride-modules/types';
import { rotateDirection, rotateOffset } from './projection';
import type { Rotation } from './projection';
import type { CarPose } from '../worker/car-poses';

/** Art families of the track rides; each has its own track, supports and cars. */
export type CoasterFamily = (typeof COASTERS)[number]['family'];
export type WaterRideFamily = (typeof WATER_RIDES)[number]['family'];
export type TrackRideFamily = CoasterFamily | WaterRideFamily;
export type TransportFamily =
  (typeof TRANSPORT_RIDES)[number]['family'] | (typeof DISTRICT_RIDES)[number]['family'];
export const COASTER_FAMILIES = COASTERS.map(({ family }) => family);

/** Animation frames of a chain lift, and ticks each is shown for. */
export const CHAIN_FRAMES = 2;
export const TICKS_PER_CHAIN_FRAME = 4;

const PITCH_NAMES = ['down90', 'down60', 'down25', 'flat', 'up25', 'up60', 'up90'] as const;
const BANK_NAMES = ['level', 'left', 'right', 'inverted'] as const;
/** Tilt of each baked car pose, in degrees. */
export const CAR_PITCH_DEGREES = [-90, -63.4, -26.6, 0, 26.6, 63.4, 90] as const;
export const CAR_BANK_DEGREES = [0, -55, 55, 180] as const;
export const SWING_PIVOT = 0.26;

export interface SuspendedCabin {
  length: number;
  width: number;
  rows: number;
  swinging?: true;
}

export const SUSPENDED_CABINS: ReadonlyMap<string, SuspendedCabin> = new Map([
  ['night-talon', { length: 0.2, width: 0.25, rows: 2 }],
  ['canopy-swing', { length: 0.22, width: 0.22, rows: 2, swinging: true }],
  ['lantern-gliders', { length: 0.17, width: 0.18, rows: 1, swinging: true }],
  ['crosswind', { length: 0.18, width: 0.24, rows: 2 }],
  ['kite-switchback', { length: 0.16, width: 0.18, rows: 1 }],
  ['rail-pulse', { length: 0.2, width: 0.22, rows: 2 }],
]);

export function carBankDegrees(bank: number, swinging: boolean): number {
  return CAR_BANK_DEGREES[bank] * (swinging ? 32 / 55 : 1);
}

export function suspendedRiderKey(
  heading: number,
  pitch: number,
  bank: number,
  swinging: boolean,
): string {
  const sway = swinging && bank !== 0 ? '-swing' : '';
  return `people/rider-hanging${sway}/${PITCH_NAMES[pitch + 3]}/${BANK_NAMES[bank]}#${heading}`;
}

/** Rider seat anchor in the same world pose as the car, including the raised swing pivot. */
export function suspendedSeatOffset(
  cabin: SuspendedCabin,
  pose: CarPose,
  seat: number,
): [number, number, number] {
  const x = -cabin.length / 2 + (cabin.length * (seat >>> 1)) / cabin.rows + 0.039;
  const y = (seat & 1 ? 1 : -1) * cabin.width * 0.24;
  const pivot = cabin.swinging ? SWING_PIVOT : 0;
  const roll = (-carBankDegrees(pose.bank, Boolean(cabin.swinging)) * Math.PI) / 180;
  const pitch = (CAR_PITCH_DEGREES[pose.pitch + 3] * Math.PI) / 180;
  const heading = (pose.heading * Math.PI) / 4;
  const seatZ = 0.072 - pivot;
  const rolledY = y * Math.cos(roll) - seatZ * Math.sin(roll);
  const rolledZ = y * Math.sin(roll) + seatZ * Math.cos(roll) + pivot;
  const pitchedX = x * Math.cos(pitch) - rolledZ * Math.sin(pitch);
  const pitchedZ = x * Math.sin(pitch) + rolledZ * Math.cos(pitch);
  return [
    (pitchedX * Math.cos(heading) - rolledY * Math.sin(heading)) * TILE_UNITS,
    (pitchedX * Math.sin(heading) + rolledY * Math.cos(heading)) * TILE_UNITS,
    pitchedZ * TILE_UNITS,
  ];
}

export const CAR_PITCH_NAMES = PITCH_NAMES;
export const CAR_BANK_NAMES = BANK_NAMES;

export type TrackArt = (typeof COASTERS)[number]['art'];
export const TRACK_ARTS = [...new Set(COASTERS.map(({ art }) => art))];

/** Track and station art a family draws with; Wild Mouse rides on timber track. */
export function trackArt(family: CoasterFamily): TrackArt {
  return COASTERS.find((entry) => entry.family === family)!.art;
}

/** Catalog pieces a family's ride type can build, which are the only ones it needs art for. */
export function familyPieces(family: CoasterFamily): TrackPieceDef[] {
  const rules = RIDE_CATALOG[trackArtByFamily.get(family)!.ride].trackRules;
  return PIECES.filter((piece) => rulesAllowPiece(rules, piece));
}

export function coasterFamily(type: RideType): CoasterFamily | undefined {
  const art = trackArtByRide.get(type);
  return art?.carFrames === 'bank' ? (art.family as CoasterFamily) : undefined;
}

export function trackedRideFamily(type: RideType): TrackRideFamily | undefined {
  const art = trackArtByRide.get(type);
  return art && art.carFrames !== 'heading' ? (art.family as TrackRideFamily) : undefined;
}

export function transportFamily(type: RideType): TransportFamily | undefined {
  const art = trackArtByRide.get(type);
  return art?.carFrames === 'heading' ? (art.family as TransportFamily) : undefined;
}

export function transportTrackCells(
  pieceType: number,
  dir: number,
  rotation: number,
  style: TransportFamily,
): TrackCellSprite[] {
  return rideTrackCells(trackArtByFamily.get(style)!, pieceType, dir, rotation, 0, 0);
}

export function transportCarSpriteKey(
  style: TransportFamily,
  heading: number,
  pitch: number,
  rotation: number,
  variant = 0,
): string {
  return rideCarKey(trackArtByFamily.get(style)!, heading, pitch, 0, rotation, 0, variant);
}

/** Key suffix of the art a piece shows in a drive mode; empty when the piece has only plain art. */
export function trackVariant(piece: TrackPieceDef, mode: number): string {
  if (
    (mode === PieceMode.ChainLift || mode === PieceMode.CableLift) &&
    piece.flags & PieceFlag.LiftOk
  )
    return '+chain';
  if (mode === PieceMode.WaterLift && piece.flags & PieceFlag.LiftOk) return '+water-lift';
  if (
    (mode === PieceMode.Brake || mode === PieceMode.HoldingBrake) &&
    piece.flags & PieceFlag.BrakeOk
  )
    return '+brake';
  if (mode === PieceMode.BlockBrake && piece.flags & PieceFlag.BrakeOk) return '+block';
  return '';
}

export interface TrackCellSprite {
  /** Atlas key of the cell's sprite; animated sprites end in `#frame`. */
  key: string;
  /** Tile offset of the cell from the piece's origin tile, in world coordinates. */
  dx: number;
  dy: number;
}

/** Per-tile sprites of a placed track piece for the piece direction and camera rotation. */
export function trackCellSprites(
  pieceType: number,
  dir: number,
  rotation: number,
  family: TrackRideFamily,
  mode: number,
  tick: number,
): TrackCellSprite[] {
  return rideTrackCells(trackArtByFamily.get(family)!, pieceType, dir, rotation, mode, tick);
}

export function rideTrackCells(
  art: TrackRideArt,
  pieceType: number,
  dir: number,
  rotation: number,
  mode: number,
  tick: number,
): TrackCellSprite[] {
  const piece = PIECES_BY_ID[pieceType];
  if (!piece) return [];
  const turns = ((dir % 4) + 4) % 4;
  const view = rotateDirection(turns, normalizeRotation(rotation));
  const variant = art.carFrames === 'heading' ? '' : trackVariant(piece, mode);
  const frame =
    variant === '+chain'
      ? `#${Math.floor(Math.max(0, tick) / TICKS_PER_CHAIN_FRAME) % CHAIN_FRAMES}`
      : '';
  return piece.footprint.map((cell, index) => {
    const [dx, dy] = rotateOffset(cell.i, cell.j, turns as Rotation);
    return {
      key: `${art.track}/${piece.name}${variant}/view-${view}/cell-${index}${frame}`,
      dx,
      dy,
    };
  });
}

/** Atlas key of a car; `heading` is the world eighth-turn heading, `pitch` runs -3..3. */
export function carSpriteKey(
  family: TrackRideFamily,
  heading: number,
  pitch: number,
  bank: number,
  rotation: number,
  passengers = 0,
  trailing = false,
): string {
  return rideCarKey(
    trackArtByFamily.get(family)!,
    heading,
    pitch,
    bank,
    rotation,
    passengers,
    0,
    trailing,
  );
}

export function rideCarKey(
  art: TrackRideArt,
  heading: number,
  pitch: number,
  bank: number,
  rotation: number,
  passengers = 0,
  variant = 0,
  trailing = false,
): string {
  const view = rotateDirection(heading >>> 1, normalizeRotation(rotation)) * 2 + (heading & 1);
  if (art.carFrames === 'heading') {
    const pitchName = PITCH_NAMES[Math.max(1, Math.min(5, pitch + 3))];
    return `${art.car}${art.variants ? `/variant-${variant}` : ''}/${pitchName}/heading-${view}`;
  }
  const pitchName = PITCH_NAMES[pitch + 3];
  if (art.carFrames === 'passengers')
    return `${art.car}/${pitchName}/heading-${view}/passengers-${Math.min(7, passengers)}`;
  return `${art.car}/${pitchName}/${BANK_NAMES[bank]}/heading-${view}${art.family === 'quarry' && trailing ? '/trailing' : ''}`;
}

function normalizeRotation(rotation: number): Rotation {
  return (((rotation % 4) + 4) % 4) as Rotation;
}

/** Height levels between the track centre line and the underside of its bed. */
const BED_LEVELS = 0.25;

/**
 * Sample inside a footprint cell closest to the cell centre: where a support column stands, so it
 * is under the rails even where a turn runs along the tile edge.
 */
function supportSample(piece: TrackPieceDef, cell: number): number {
  const { i, j } = piece.footprint[cell] ?? { i: 0, j: 0 };
  let best = piece.sampleStart;
  let bestDistance = Infinity;
  for (let k = 0; k < piece.sampleCount; k++) {
    const at = piece.sampleStart + k;
    const dx = SAMPLES.x[at] / TILE_UNITS - 0.5 - i;
    const dy = SAMPLES.y[at] / TILE_UNITS - 0.5 - j;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) continue;
    const distance = dx * dx + dy * dy;
    // On a vertical column every sample is the same distance away: stand under the lowest.
    if (distance < bestDistance || (distance === bestDistance && SAMPLES.z[at] < SAMPLES.z[best])) {
      bestDistance = distance;
      best = at;
    }
  }
  return best;
}

/** Offset from the car path to the rail in a sampled cross-section. */
function raisedRailOffset(at: number, rise: number): [number, number, number] {
  const { tx, ty, tz, bank } = SAMPLES;
  const run = Math.hypot(tx[at], ty[at]);
  const length = Math.hypot(run, tz[at]);
  const forwardX = run ? tx[at] / run : 1;
  const forwardY = run ? ty[at] / run : 0;
  const roll = (bank[at] * Math.PI) / 180;
  const tilt = rise * Math.cos(roll);
  const sideways = rise * Math.sin(roll);
  const longitudinal = (-tz[at] / length) * tilt;
  return [
    forwardX * longitudinal - forwardY * sideways,
    forwardY * longitudinal + forwardX * sideways,
    (run / length) * tilt,
  ];
}

/**
 * Offset in world units from a cell's tile centre to its support column, for a piece placed with
 * `dir` quarter turns.
 */
export function supportOffset(
  pieceType: number,
  cell: number,
  dir: number,
  railRise = 0,
): [number, number] {
  const piece = PIECES_BY_ID[pieceType];
  const def = piece?.footprint[cell];
  if (!piece || !def) return [0, 0];
  const at = supportSample(piece, cell);
  const x = SAMPLES.x[at] - (def.i + 0.5) * TILE_UNITS;
  const y = SAMPLES.y[at] - (def.j + 0.5) * TILE_UNITS;
  if (!railRise) return rotateOffset(x, y, normalizeRotation(dir));
  const [railX, railY] = raisedRailOffset(at, railRise);
  return rotateOffset(x + railX, y + railY, normalizeRotation(dir));
}

export interface SupportStack {
  /** Whole height levels of column, from the ground up. */
  full: number;
  /** Quarter levels of the capping segment. */
  quarters: number;
}

/**
 * Column needed under a footprint cell of a piece whose entry is at `pieceLevel`, standing on
 * ground at `groundLevel` (both height levels).
 */
export function supportStack(
  pieceType: number,
  cell: number,
  groundLevel: number,
  pieceLevel: number,
  railRise = 0,
): SupportStack {
  const piece = PIECES_BY_ID[pieceType];
  const at = piece ? supportSample(piece, cell) : -1;
  const railZ = railRise && piece ? raisedRailOffset(at, railRise)[2] : 0;
  const underside = pieceLevel + ((SAMPLES.z[at] ?? 0) + railZ) / Z_STEP - BED_LEVELS;
  const quarters = Math.round((underside - groundLevel) * 4);
  if (quarters <= 0) return { full: 0, quarters: 0 };
  return { full: Math.floor(quarters / 4), quarters: quarters % 4 };
}

/** Pieces a track art needs sprites for: everything any family using it can build. */
export function artPieces(art: TrackArt): TrackPieceDef[] {
  const wanted = new Set<number>();
  for (const family of COASTER_FAMILIES)
    if (trackArt(family) === art) for (const piece of familyPieces(family)) wanted.add(piece.id);
  return PIECES.filter((piece) => wanted.has(piece.id));
}
