import { Z_STEP } from '../../core/constants';
import { PieceFlag } from '../track-types';
import type { PieceSpec } from './spec';

export const WATER_TRANSPORT_PIECE_IDS = {
  harborDock: 300,
  liftPlatform: 301,
  puttingGreen: 302,
  golfHoleB: 303,
  golfHoleC: 304,
  golfHoleD: 305,
  golfHoleE: 306,
} as const;

/** All playable Mini Golf hole piece IDs (Hole A = legacy puttingGreen 302, plus Holes B–E). */
export const GOLF_HOLE_PIECE_IDS = [
  WATER_TRANSPORT_PIECE_IDS.puttingGreen,
  WATER_TRANSPORT_PIECE_IDS.golfHoleB,
  WATER_TRANSPORT_PIECE_IDS.golfHoleC,
  WATER_TRANSPORT_PIECE_IDS.golfHoleD,
  WATER_TRANSPORT_PIECE_IDS.golfHoleE,
] as const;

export function isGolfHolePiece(pieceId: number): boolean {
  return (
    pieceId === WATER_TRANSPORT_PIECE_IDS.puttingGreen ||
    pieceId === WATER_TRANSPORT_PIECE_IDS.golfHoleB ||
    pieceId === WATER_TRANSPORT_PIECE_IDS.golfHoleC ||
    pieceId === WATER_TRANSPORT_PIECE_IDS.golfHoleD ||
    pieceId === WATER_TRANSPORT_PIECE_IDS.golfHoleE
  );
}

export const LIFT_RISE_LEVELS = 6;
export const LIFT_RISE_WORLD = LIFT_RISE_LEVELS * Z_STEP;

export const WATER_TRANSPORT_PIECES = {
  [WATER_TRANSPORT_PIECE_IDS.harborDock]: {
    name: 'harborDock',
    horizontal: { kind: 'straight' },
    cost: 8200,
    flags: PieceFlag.Station,
  },
  [WATER_TRANSPORT_PIECE_IDS.liftPlatform]: {
    name: 'liftPlatform',
    horizontal: { kind: 'straight' },
    cost: 12_000,
    flags: PieceFlag.Station,
  },
  [WATER_TRANSPORT_PIECE_IDS.puttingGreen]: {
    name: 'puttingGreen',
    horizontal: { kind: 'straight' },
    cost: 800,
  },
  [WATER_TRANSPORT_PIECE_IDS.golfHoleB]: {
    name: 'golfHoleB',
    horizontal: { kind: 'arc', radiusTiles: 1.5, side: 1 },
    cost: 1400,
  },
  [WATER_TRANSPORT_PIECE_IDS.golfHoleC]: {
    name: 'golfHoleC',
    horizontal: { kind: 'straight', lengthTiles: 2 },
    cost: 1200,
  },
  [WATER_TRANSPORT_PIECE_IDS.golfHoleD]: {
    name: 'golfHoleD',
    horizontal: { kind: 'straight', lengthTiles: 2 },
    cost: 1500,
  },
  [WATER_TRANSPORT_PIECE_IDS.golfHoleE]: {
    name: 'golfHoleE',
    horizontal: { kind: 'straight', lengthTiles: 2 },
    cost: 1600,
  },
} satisfies Record<
  (typeof WATER_TRANSPORT_PIECE_IDS)[keyof typeof WATER_TRANSPORT_PIECE_IDS],
  PieceSpec
>;
