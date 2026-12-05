import { PieceMode } from '../sim/track/track-types';
import type { DesignPiece } from './format';

const DRIVE_MODES: Readonly<Partial<Record<string, PieceMode>>> = {
  lift: PieceMode.ChainLift,
  brake: PieceMode.Brake,
  block: PieceMode.BlockBrake,
  launch: PieceMode.Launch,
  waterLift: PieceMode.WaterLift,
  cable: PieceMode.CableLift,
  hold: PieceMode.HoldingBrake,
};

/** Reads space-separated native track piece names with optional drive modes. */
export function circuit(text: string): DesignPiece[] {
  return text
    .trim()
    .split(/\s+/)
    .map((token) => {
      const [piece, mode] = token.split(':');
      if (mode === undefined) return { piece: piece!, mode: PieceMode.Normal };
      const drive = DRIVE_MODES[mode];
      if (drive === undefined) throw new Error(`Unknown built-in track drive mode: ${token}`);
      return { piece: piece!, mode: drive };
    });
}
