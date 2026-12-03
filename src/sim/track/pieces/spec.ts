import type { Bank, Slope } from '../track-types';

type Horizontal =
  | { kind: 'straight' }
  | { kind: 'arc'; radiusTiles: number; side: 1 | -1 }
  | { kind: 'loop'; side: 1 | -1 }
  | { kind: 'sBend'; side: 1 | -1 }
  | { kind: 'corkscrew'; side: 1 | -1 }
  /** A full turn; `rise` in track steps (RCT2 half helices climb one land step per half turn). */
  | { kind: 'helix'; radiusTiles: number; driftTiles: number; side: 1 | -1; rise: number };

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
