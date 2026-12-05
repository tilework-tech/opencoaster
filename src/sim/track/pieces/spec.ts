import type { Bank, Slope } from '../track-types';

type Horizontal =
  | {
      kind: 'straight';
      /** Length in tiles; one when absent. */
      lengthTiles?: number;
    }
  | { kind: 'diagonalStraight'; rise: number }
  | { kind: 'eighthTurn'; side: 1 | -1; diagonalEntry: boolean }
  | { kind: 'arc'; radiusTiles: number; side: 1 | -1 }
  | { kind: 'loop'; side: 1 | -1 }
  | { kind: 'sBend'; side: 1 | -1 }
  | { kind: 'corkscrew'; side: 1 | -1 }
  /** A full turn; `rise` in track steps (RCT2 half helices climb one land step per half turn). */
  | { kind: 'helix'; radiusTiles: number; driftTiles: number; side: 1 | -1; rise: number }
  /**
   * Straight track that is vertical at one or both ends: a 90-degree piece, or a transition between
   * 60 and 90 degrees. The vertical column stands on the tile edge.
   */
  | { kind: 'vertical' }
  /** Half of a vertical loop: climbs from 25 degrees over the top and leaves upside down, reversed. */
  | { kind: 'halfLoop'; up: boolean }
  /** A quarter of a loop between vertical and upside-down level track, reversing the heading. */
  | { kind: 'quarterLoop'; up: boolean }
  /**
   * The track rolls about a heartline `heartline` units above the rail while running straight;
   * the entry and exit roll come from the bank classes and `turns` (a half or a whole turn).
   */
  | { kind: 'roll'; side: 1 | -1; lengthTiles: number; heartline: number; turns: 0.5 | 1 };

export interface PieceSpec {
  name: string;
  horizontal: Horizontal;
  entrySlope?: Slope;
  exitSlope?: Slope;
  entryBank?: Bank;
  exitBank?: Bank;
  flags?: number;
  cost: number;
}
