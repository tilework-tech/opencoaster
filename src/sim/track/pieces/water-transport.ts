import { Z_STEP } from '../../core/constants';
import { PieceFlag } from '../track-types';
import type { PieceSpec } from './spec';

export const WATER_TRANSPORT_PIECE_IDS = {
  harborDock: 300,
  liftPlatform: 301,
  puttingGreen: 302,
} as const;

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
} satisfies Record<
  (typeof WATER_TRANSPORT_PIECE_IDS)[keyof typeof WATER_TRANSPORT_PIECE_IDS],
  PieceSpec
>;
