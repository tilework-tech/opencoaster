import { Bank, PieceFlag, Slope } from '../track-types';
import type { PieceSpec } from './spec';

export const DIAGONAL_PIECE_IDS = {
  EighthLeft: 160,
  EighthRight: 161,
  DiagonalEighthLeft: 162,
  DiagonalEighthRight: 163,
  EighthLeftBanked: 164,
  EighthRightBanked: 165,
  DiagonalEighthLeftBanked: 166,
  DiagonalEighthRightBanked: 167,
  DiagonalFlat: 168,
  DiagonalFlatToUp25: 169,
  DiagonalUp25: 170,
  DiagonalUp25ToFlat: 171,
  DiagonalFlatToDown25: 172,
  DiagonalDown25: 173,
  DiagonalDown25ToFlat: 174,
  DiagonalUp25ToUp60: 175,
  DiagonalUp60: 176,
  DiagonalUp60ToUp25: 177,
  DiagonalDown25ToDown60: 178,
  DiagonalDown60: 179,
  DiagonalDown60ToDown25: 180,
  DiagonalFlatToLeftBank: 181,
  DiagonalLeftBank: 182,
  DiagonalLeftBankToFlat: 183,
  DiagonalFlatToRightBank: 184,
  DiagonalRightBank: 185,
  DiagonalRightBankToFlat: 186,
} as const;

const d = DIAGONAL_PIECE_IDS;

function turn(name: string, side: 1 | -1, diagonalEntry: boolean, bank = Bank.None): PieceSpec {
  return {
    name,
    horizontal: { kind: 'eighthTurn', diagonalEntry, side },
    entryBank: bank,
    exitBank: bank,
    cost: 4500,
  };
}

function straight(
  name: string,
  entrySlope = Slope.Flat,
  exitSlope = Slope.Flat,
  rise = 0,
  entryBank = Bank.None,
  exitBank = Bank.None,
): PieceSpec {
  let flags = 0;
  if (rise > 0) flags |= PieceFlag.LiftOk;
  if (entrySlope === Slope.Flat && exitSlope === Slope.Down25) flags |= PieceFlag.DropStart;
  if (entrySlope === Slope.Up25 && exitSlope === Slope.Flat) flags |= PieceFlag.Crest;
  if (rise === 0 && entryBank === Bank.None && exitBank === Bank.None)
    flags |= PieceFlag.BrakeOk | PieceFlag.LiftOk;
  return {
    name,
    horizontal: { kind: 'diagonalStraight', rise },
    entrySlope,
    exitSlope,
    entryBank,
    exitBank,
    flags,
    cost: 1500 + 40 * Math.abs(rise),
  };
}

export const DIAGONAL_PIECES: Record<number, PieceSpec> = {
  [d.EighthLeft]: turn('eighthLeft', -1, false),
  [d.EighthRight]: turn('eighthRight', 1, false),
  [d.DiagonalEighthLeft]: turn('diagonalEighthLeft', -1, true),
  [d.DiagonalEighthRight]: turn('diagonalEighthRight', 1, true),
  [d.EighthLeftBanked]: turn('eighthLeftBanked', -1, false, Bank.Left),
  [d.EighthRightBanked]: turn('eighthRightBanked', 1, false, Bank.Right),
  [d.DiagonalEighthLeftBanked]: turn('diagonalEighthLeftBanked', -1, true, Bank.Left),
  [d.DiagonalEighthRightBanked]: turn('diagonalEighthRightBanked', 1, true, Bank.Right),
  [d.DiagonalFlat]: straight('diagonalFlat'),
  [d.DiagonalFlatToUp25]: straight('diagonalFlatToUp25', Slope.Flat, Slope.Up25, 2),
  [d.DiagonalUp25]: straight('diagonalUp25', Slope.Up25, Slope.Up25, 3),
  [d.DiagonalUp25ToFlat]: straight('diagonalUp25ToFlat', Slope.Up25, Slope.Flat, 2),
  [d.DiagonalFlatToDown25]: straight('diagonalFlatToDown25', Slope.Flat, Slope.Down25, -2),
  [d.DiagonalDown25]: straight('diagonalDown25', Slope.Down25, Slope.Down25, -3),
  [d.DiagonalDown25ToFlat]: straight('diagonalDown25ToFlat', Slope.Down25, Slope.Flat, -2),
  [d.DiagonalUp25ToUp60]: straight('diagonalUp25ToUp60', Slope.Up25, Slope.Up60, 7),
  [d.DiagonalUp60]: straight('diagonalUp60', Slope.Up60, Slope.Up60, 11),
  [d.DiagonalUp60ToUp25]: straight('diagonalUp60ToUp25', Slope.Up60, Slope.Up25, 7),
  [d.DiagonalDown25ToDown60]: straight('diagonalDown25ToDown60', Slope.Down25, Slope.Down60, -7),
  [d.DiagonalDown60]: straight('diagonalDown60', Slope.Down60, Slope.Down60, -11),
  [d.DiagonalDown60ToDown25]: straight('diagonalDown60ToDown25', Slope.Down60, Slope.Down25, -7),
  [d.DiagonalFlatToLeftBank]: straight('diagonalFlatToLeftBank', 0, 0, 0, Bank.None, Bank.Left),
  [d.DiagonalLeftBank]: straight('diagonalLeftBank', 0, 0, 0, Bank.Left, Bank.Left),
  [d.DiagonalLeftBankToFlat]: straight('diagonalLeftBankToFlat', 0, 0, 0, Bank.Left),
  [d.DiagonalFlatToRightBank]: straight('diagonalFlatToRightBank', 0, 0, 0, Bank.None, Bank.Right),
  [d.DiagonalRightBank]: straight('diagonalRightBank', 0, 0, 0, Bank.Right, Bank.Right),
  [d.DiagonalRightBankToFlat]: straight('diagonalRightBankToFlat', 0, 0, 0, Bank.Right),
};
