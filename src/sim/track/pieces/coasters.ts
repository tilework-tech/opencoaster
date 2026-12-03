import { Bank, PieceFlag, Slope } from '../track-types';
import type { PieceSpec } from './spec';

/** W2 coaster track vocabulary: steep and vertical track, inversions and special sections. */
export const COASTER_PIECE_IDS = {
  Up60ToUp90: 100,
  Up90: 101,
  Up90ToUp60: 102,
  Down60ToDown90: 103,
  Down90: 104,
  Down90ToDown60: 105,
  HalfLoopUp: 110,
  HalfLoopDown: 111,
  QuarterLoopUp: 112,
  QuarterLoopDown: 113,
  InvertedFlat: 120,
  TwistLeftToInverted: 121,
  TwistRightToInverted: 122,
  TwistLeftFromInverted: 123,
  TwistRightFromInverted: 124,
  BarrelRollLeftToInverted: 125,
  BarrelRollRightToInverted: 126,
  BarrelRollLeftFromInverted: 127,
  BarrelRollRightFromInverted: 128,
  HeartlineRollLeft: 130,
  HeartlineRollRight: 131,
  OnRidePhoto: 140,
  Reverser: 150,
} as const;

const vertical = (name: string, entrySlope: Slope, exitSlope: Slope, cost: number): PieceSpec => ({
  name,
  horizontal: { kind: 'vertical' },
  entrySlope,
  exitSlope,
  flags: PieceFlag.TunnelOk,
  cost,
});

/**
 * A half roll between upright and upside-down level track. Only the roll that turns the rider over
 * counts as an inversion, so a half loop or a twist and its way back count once.
 */
const halfRoll = (
  name: string,
  side: 1 | -1,
  toInverted: boolean,
  heartline: number,
  cost: number,
): PieceSpec => ({
  name,
  horizontal: { kind: 'roll', side, lengthTiles: 3, heartline, turns: 0.5 },
  entryBank: toInverted ? Bank.None : Bank.UpsideDown,
  exitBank: toInverted ? Bank.UpsideDown : Bank.None,
  flags: toInverted ? PieceFlag.Inverted : 0,
  cost,
});

const TWIST_HEARTLINE = 32;
const BARREL_ROLL_HEARTLINE = 64;
const HEARTLINE_ROLL_HEARTLINE = 32;

export const COASTER_PIECES = {
  [COASTER_PIECE_IDS.Up60ToUp90]: vertical('up60ToUp90', Slope.Up60, Slope.Up90, 2800),
  [COASTER_PIECE_IDS.Up90]: vertical('up90', Slope.Up90, Slope.Up90, 2000),
  [COASTER_PIECE_IDS.Up90ToUp60]: vertical('up90ToUp60', Slope.Up90, Slope.Up60, 2800),
  [COASTER_PIECE_IDS.Down60ToDown90]: vertical('down60ToDown90', Slope.Down60, Slope.Down90, 2800),
  [COASTER_PIECE_IDS.Down90]: vertical('down90', Slope.Down90, Slope.Down90, 2000),
  [COASTER_PIECE_IDS.Down90ToDown60]: vertical('down90ToDown60', Slope.Down90, Slope.Down60, 2800),
  [COASTER_PIECE_IDS.HalfLoopUp]: {
    name: 'halfLoopUp',
    horizontal: { kind: 'halfLoop', up: true },
    entrySlope: Slope.Up25,
    exitBank: Bank.UpsideDown,
    flags: PieceFlag.Inverted | PieceFlag.Looping,
    cost: 6000,
  },
  [COASTER_PIECE_IDS.HalfLoopDown]: {
    name: 'halfLoopDown',
    horizontal: { kind: 'halfLoop', up: false },
    entryBank: Bank.UpsideDown,
    exitSlope: Slope.Down25,
    flags: PieceFlag.Looping,
    cost: 6000,
  },
  [COASTER_PIECE_IDS.QuarterLoopUp]: {
    name: 'quarterLoopUp',
    horizontal: { kind: 'quarterLoop', up: true },
    entrySlope: Slope.Up90,
    exitBank: Bank.UpsideDown,
    flags: PieceFlag.Inverted | PieceFlag.Looping,
    cost: 4500,
  },
  [COASTER_PIECE_IDS.QuarterLoopDown]: {
    name: 'quarterLoopDown',
    horizontal: { kind: 'quarterLoop', up: false },
    entryBank: Bank.UpsideDown,
    exitSlope: Slope.Down90,
    flags: PieceFlag.Looping,
    cost: 4500,
  },
  [COASTER_PIECE_IDS.InvertedFlat]: {
    name: 'invertedFlat',
    horizontal: { kind: 'straight' },
    entryBank: Bank.UpsideDown,
    exitBank: Bank.UpsideDown,
    flags: PieceFlag.TunnelOk,
    cost: 1400,
  },
  [COASTER_PIECE_IDS.TwistLeftToInverted]: halfRoll(
    'twistLeftToInverted',
    -1,
    true,
    TWIST_HEARTLINE,
    4000,
  ),
  [COASTER_PIECE_IDS.TwistRightToInverted]: halfRoll(
    'twistRightToInverted',
    1,
    true,
    TWIST_HEARTLINE,
    4000,
  ),
  [COASTER_PIECE_IDS.TwistLeftFromInverted]: halfRoll(
    'twistLeftFromInverted',
    -1,
    false,
    TWIST_HEARTLINE,
    4000,
  ),
  [COASTER_PIECE_IDS.TwistRightFromInverted]: halfRoll(
    'twistRightFromInverted',
    1,
    false,
    TWIST_HEARTLINE,
    4000,
  ),
  [COASTER_PIECE_IDS.BarrelRollLeftToInverted]: halfRoll(
    'barrelRollLeftToInverted',
    -1,
    true,
    BARREL_ROLL_HEARTLINE,
    4500,
  ),
  [COASTER_PIECE_IDS.BarrelRollRightToInverted]: halfRoll(
    'barrelRollRightToInverted',
    1,
    true,
    BARREL_ROLL_HEARTLINE,
    4500,
  ),
  [COASTER_PIECE_IDS.BarrelRollLeftFromInverted]: halfRoll(
    'barrelRollLeftFromInverted',
    -1,
    false,
    BARREL_ROLL_HEARTLINE,
    4500,
  ),
  [COASTER_PIECE_IDS.BarrelRollRightFromInverted]: halfRoll(
    'barrelRollRightFromInverted',
    1,
    false,
    BARREL_ROLL_HEARTLINE,
    4500,
  ),
  [COASTER_PIECE_IDS.HeartlineRollLeft]: {
    name: 'heartlineRollLeft',
    horizontal: {
      kind: 'roll',
      side: -1,
      lengthTiles: 6,
      heartline: HEARTLINE_ROLL_HEARTLINE,
      turns: 1,
    },
    flags: PieceFlag.Inverted,
    cost: 7000,
  },
  [COASTER_PIECE_IDS.HeartlineRollRight]: {
    name: 'heartlineRollRight',
    horizontal: {
      kind: 'roll',
      side: 1,
      lengthTiles: 6,
      heartline: HEARTLINE_ROLL_HEARTLINE,
      turns: 1,
    },
    flags: PieceFlag.Inverted,
    cost: 7000,
  },
  [COASTER_PIECE_IDS.OnRidePhoto]: {
    name: 'onRidePhoto',
    horizontal: { kind: 'straight' },
    flags: PieceFlag.TunnelOk | PieceFlag.OnRidePhoto,
    cost: 2500,
  },
  [COASTER_PIECE_IDS.Reverser]: {
    name: 'reverser',
    horizontal: { kind: 'straight', lengthTiles: 3 },
    flags: PieceFlag.Reverser,
    cost: 4000,
  },
} satisfies Record<(typeof COASTER_PIECE_IDS)[keyof typeof COASTER_PIECE_IDS], PieceSpec>;
