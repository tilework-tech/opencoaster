import { RideMode } from '../sim/rides/ride-modes';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { pieceByName } from '../sim/track/catalog';
import { modeAllowed } from '../sim/track/construction';
import { MAX_PIECES_PER_RIDE } from '../sim/track/track-store';
import { PieceFlag } from '../sim/track/track-types';
import type { PieceMode } from '../sim/track/track-types';
import { MAX_RATING } from '../sim/vehicles/vehicle-ratings';
import type { TrackedRideRatings } from '../sim/vehicles/vehicle-ratings';

/** File extension of a saved track design. */
export const DESIGN_EXTENSION = '.ocdesign';
const FORMAT = 'ocdesign';
const VERSION = 1;
const MAX_NAME_LENGTH = 48;
const HIGHEST_MODE = 7;

/** One track piece of a design, by its stable catalog name, with its drive mode. */
export interface DesignPiece {
  readonly piece: string;
  readonly mode: PieceMode;
}

/**
 * A complete circuit (or open shuttle layout when `rideMode` is `RideMode.Shuttle`) anchored at
 * its station. Positions are not stored: every piece follows from the one before it, so a design
 * can be placed anywhere and facing any way.
 */
export interface TrackDesign {
  readonly name: string;
  readonly rideType: RideType;
  readonly rideMode?: RideMode;
  readonly pieces: readonly DesignPiece[];
  readonly ratings?: Readonly<TrackedRideRatings>;
}

function refuse(message: string): never {
  throw new Error(`Track design: ${message}`);
}

function readRatings(value: unknown): TrackedRideRatings | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { excitement, intensity, nausea } = value as Record<string, unknown>;
  const valid = (rating: unknown): rating is number =>
    typeof rating === 'number' && Number.isInteger(rating) && rating >= 0 && rating <= MAX_RATING;
  if (valid(excitement) && valid(intensity) && valid(nausea))
    return { excitement, intensity, nausea };
  return undefined;
}

/** Reads a design from `.ocdesign` text or its parsed JSON; throws a readable error when invalid. */
export function parseDesign(input: unknown): TrackDesign {
  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      refuse('the file is not valid JSON');
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) refuse('expected a JSON object');
  const doc = raw as Record<string, unknown>;
  if (doc.format !== FORMAT) refuse(`unknown format ${String(doc.format)}`);
  if (doc.version !== VERSION) refuse(`unsupported version ${String(doc.version)}`);
  const name = typeof doc.name === 'string' ? doc.name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH)
    refuse(`name must be 1 to ${MAX_NAME_LENGTH} characters`);
  const ride = RIDE_CATALOG[doc.rideType as RideType];
  if (!ride || !ride.usesTrack) refuse(`ride type ${String(doc.rideType)} does not build track`);
  let rideMode: RideMode | undefined;
  if (doc.rideMode !== undefined) {
    if (
      typeof doc.rideMode !== 'number' ||
      !Number.isInteger(doc.rideMode) ||
      !ride.modes.some((entry) => entry.mode === doc.rideMode)
    ) {
      refuse(`ride mode ${String(doc.rideMode)} is not supported by ${ride.name}`);
    }
    rideMode = doc.rideMode as RideMode;
  }
  if (!Array.isArray(doc.pieces) || doc.pieces.length === 0) refuse('it has no pieces');
  if (doc.pieces.length > MAX_PIECES_PER_RIDE)
    refuse(`a ride holds at most ${MAX_PIECES_PER_RIDE} pieces`);
  const pieces = doc.pieces.map((entry: unknown, index): DesignPiece => {
    if (!Array.isArray(entry) || entry.length !== 2) refuse(`piece ${index} must be [name, mode]`);
    const [pieceName, mode] = entry as [unknown, unknown];
    const def = typeof pieceName === 'string' ? pieceByName(pieceName) : undefined;
    if (!def) refuse(`piece ${index} is unknown: ${String(pieceName)}`);
    if (!Number.isInteger(mode) || (mode as number) < 0 || (mode as number) > HIGHEST_MODE)
      refuse(`piece ${index} has an unknown mode ${String(mode)}`);
    if (!modeAllowed(def.flags, mode as number))
      refuse(`piece ${index} (${def.name}) cannot run in mode ${String(mode)}`);
    return { piece: def.name, mode: mode as PieceMode };
  });
  if (rideMode === RideMode.Shuttle) {
    if (!pieces.some((p) => (pieceByName(p.piece)!.flags & PieceFlag.Station) !== 0))
      refuse('a shuttle layout must include a station piece');
  } else if (!(pieceByName(pieces[0]!.piece)!.flags & PieceFlag.Station)) {
    refuse('the circuit must start with a station piece');
  }
  const ratings = readRatings(doc.ratings);
  return {
    name,
    rideType: ride.id as RideType,
    ...(rideMode !== undefined ? { rideMode } : {}),
    pieces,
    ...(ratings ? { ratings } : {}),
  };
}

/** `.ocdesign` text for a design. */
export function serializeDesign(design: TrackDesign): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    name: design.name,
    rideType: design.rideType,
    ...(design.rideMode !== undefined ? { rideMode: design.rideMode } : {}),
    pieces: design.pieces.map((p) => [p.piece, p.mode]),
    ratings: design.ratings,
  });
}
