import { catalogIdOwner } from '../core/catalog-ids';
import type { TrackRules } from '../rides/ride-types/shared';
import { Bank, PieceFlag, PieceMode, Slope, TrackResult } from './track-types';
import type { TrackPieceDef } from './track-types';

/** Whether either end of the piece is at 60 degrees or steeper. */
export function isSteepPiece(piece: TrackPieceDef): boolean {
  return (
    Math.abs(piece.entrySlope) >= Math.abs(Slope.Up60) ||
    Math.abs(piece.exitSlope) >= Math.abs(Slope.Up60)
  );
}

/** Whether either end of the piece is vertical. */
export function isVerticalPiece(piece: TrackPieceDef): boolean {
  return (
    Math.abs(piece.entrySlope) === Math.abs(Slope.Up90) ||
    Math.abs(piece.exitSlope) === Math.abs(Slope.Up90)
  );
}

/** Whether the piece turns riders over or carries them upside down. */
export function isInvertingPiece(piece: TrackPieceDef): boolean {
  return (
    (piece.flags & PieceFlag.Inverted) !== 0 ||
    piece.entryBank === Bank.UpsideDown ||
    piece.exitBank === Bank.UpsideDown
  );
}

/** Whether a ride type's track rules offer the piece at all, whatever its drive mode. */
export function rulesAllowPiece(rules: TrackRules | undefined, piece: TrackPieceDef): boolean {
  // W5 guideway pieces belong only to the rides that list them.
  if (catalogIdOwner('track', piece.id) === 'W5' && !rules?.allowedPieces?.includes(piece.id))
    return false;
  if (piece.diagonalEntry || piece.eighthTurn) {
    if (!rules?.diagonal) return false;
  } else if (rules?.allowedPieces && !rules.allowedPieces.includes(piece.id)) {
    return false;
  }
  if (!rules) return true;
  if (isSteepPiece(piece) && !rules.steepSlopes) return false;
  if (isVerticalPiece(piece) && !rules.verticalSlopes) return false;
  if (isInvertingPiece(piece) && !rules.inversions) return false;
  return !(piece.flags & PieceFlag.Reverser && !rules.reverser);
}

/**
 * The ride-type refusal for placing `piece` in drive `mode`, ignoring height: `Ok`,
 * `PieceNotAllowed` or `BadMode`.
 */
export function trackRulesRefusal(
  rules: TrackRules,
  piece: TrackPieceDef,
  mode: PieceMode,
  waterRide: boolean,
): TrackResult {
  if (!rulesAllowPiece(rules, piece)) return TrackResult.PieceNotAllowed;
  if (mode === PieceMode.Launch && !rules.launch) return TrackResult.PieceNotAllowed;
  const climbs = piece.entrySlope > 0 || piece.exitSlope > 0;
  if (mode === PieceMode.WaterLift && (!waterRide || !climbs)) return TrackResult.BadMode;
  if ((mode === PieceMode.ChainLift || mode === PieceMode.HoldingBrake) && waterRide)
    return TrackResult.BadMode;
  if (mode === PieceMode.CableLift && (!rules.cableLift || !climbs || waterRide))
    return TrackResult.BadMode;
  if (!(piece.flags & PieceFlag.LiftOk) && mode === PieceMode.CableLift) return TrackResult.BadMode;
  return TrackResult.Ok;
}
