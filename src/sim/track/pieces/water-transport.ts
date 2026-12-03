import type { PieceSpec } from './spec';

export const WATER_TRANSPORT_PIECE_IDS = {} as const;
export const WATER_TRANSPORT_PIECES = {} satisfies Record<
  (typeof WATER_TRANSPORT_PIECE_IDS)[keyof typeof WATER_TRANSPORT_PIECE_IDS],
  PieceSpec
>;
