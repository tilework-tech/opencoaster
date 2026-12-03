import type { PieceSpec } from './spec';

export const COASTER_PIECE_IDS = {} as const;
export const COASTER_PIECES = {} satisfies Record<
  (typeof COASTER_PIECE_IDS)[keyof typeof COASTER_PIECE_IDS],
  PieceSpec
>;
