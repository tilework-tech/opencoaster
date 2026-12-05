/** Track direction. Codes 0–3 are the original cardinal directions, starting at +x.
 * Codes 4–7 start at +x/+y. In both sets the low two bits rotate the local geometry by quarter turns.
 */
export type Direction = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Pitch class at a piece boundary. Neighbouring pieces must agree on it. */
export const enum Slope {
  Down90 = -3,
  Down60 = -2,
  Down25 = -1,
  Flat = 0,
  Up25 = 1,
  Up60 = 2,
  Up90 = 3,
}

/** Roll class at a piece boundary. Left rolls the rider toward -bank, right toward +bank. */
export const enum Bank {
  None = 0,
  Left = 1,
  Right = 2,
  /** Rolled half a turn: the rider hangs head down on level track. */
  UpsideDown = 3,
}

/** Per-instance drive mode of a placed piece. */
export const enum PieceMode {
  Normal = 0,
  ChainLift = 1,
  Brake = 2,
  BlockBrake = 3,
  Launch = 4,
  WaterLift = 5,
  /** A fast cable that hauls the train up a climb. */
  CableLift = 6,
  /** Stops every train and releases it after a fixed hold. */
  HoldingBrake = 7,
}

/** Static per-piece-type capability flags. */
export const enum PieceFlag {
  Station = 1 << 0,
  LiftOk = 1 << 1,
  BrakeOk = 1 << 2,
  TunnelOk = 1 << 3,
  Inverted = 1 << 4,
  Crest = 1 << 5,
  DropStart = 1 << 6,
  LaunchOk = 1 << 7,
  WaterSplash = 1 << 8,
  /** A camera photographs riders; the ride can sell on-ride photos. */
  OnRidePhoto = 1 << 9,
  /** Cars turn round on a turntable bogie and carry on facing the other way. */
  Reverser = 1 << 10,
  /**
   * The centre line stays in the vertical plane through the entry direction while the train pitches
   * past vertical (loops, half and quarter loops): the rider turns over without the track rolling.
   */
  Looping = 1 << 11,
}

/** Outcome of validating or applying a track edit. */
export const enum TrackResult {
  Ok = 0,
  NoSuchRide = 1,
  NoSuchPiece = 2,
  OutOfBounds = 3,
  NotConnected = 4,
  Blocked = 5,
  BelowGround = 6,
  TooHigh = 7,
  BadMode = 8,
  TooManyPieces = 9,
  CircuitClosed = 10,
  StoreFull = 12,
  NotOwned = 13,
  InsufficientFunds = 14,
  PieceNotAllowed = 15,
  OverWater = 16,
  /** A tunnel section would pass under a ride, a footpath or water. */
  TunnelBlocked = 17,
  /** A tunnel would enter or leave the ground through a corner, a diagonal slope or mid-tile. */
  TunnelEntry = 18,
  /** The piece would rise above the scenario's construction height cap. */
  HeightLimit = 19,
  /** The ride is open, testing, or still has a train out or riders aboard. */
  RideBusy = 20,
  /** Water guideway pieces must be built in water (or submerged for submarines). */
  NeedsWater = 21,
  SinglePlatform = 22,
  /** Harbor Boat Hire dock must be placed at the water edge facing navigable water. */
  DockNeedsWater = 23,
}

/**
 * Non-blocking placement warnings. They share the track feedback domain with `TrackResult`, from a
 * code range above the results, and accompany a placement that still succeeded.
 */
export const enum TrackWarning {
  /** An inversion placed straight after a chain lift: the train can roll back if the lift is slow. */
  LiftIntoInversion = 100,
}

/** Successful track edits that are reported with their own wording, in the same code range. */
export const enum TrackNotice {
  /** A piece was demolished. */
  Removed = 101,
  CircuitCompleted = 102,
}

/** The horizontal shape of a piece in the vocabulary of the build controls. */
export type PieceShape =
  | 'station'
  | 'straight'
  | 'smallLeft'
  | 'smallRight'
  | 'mediumLeft'
  | 'mediumRight'
  | 'largeLeft'
  | 'largeRight'
  | 'eighthLeft'
  | 'eighthRight'
  | 'loopLeft'
  | 'loopRight'
  | 'sBendLeft'
  | 'sBendRight'
  | 'corkscrewLeft'
  | 'corkscrewRight'
  | 'smallHelixLeftDown'
  | 'smallHelixRightDown'
  | 'smallHelixLeftUp'
  | 'smallHelixRightUp'
  | 'largeHelixLeftDown'
  | 'largeHelixRightDown'
  | 'largeHelixLeftUp'
  | 'largeHelixRightUp'
  | 'waterSplashDrop'
  | 'puttingGreen'
  | 'golfHoleB'
  | 'golfHoleC'
  | 'golfHoleD'
  | 'golfHoleE'
  | 'halfLoopUp'
  | 'halfLoopDown'
  | 'quarterLoopUp'
  | 'quarterLoopDown'
  | 'twistLeft'
  | 'twistRight'
  | 'barrelRollLeft'
  | 'barrelRollRight'
  | 'heartlineRollLeft'
  | 'heartlineRollRight'
  | 'onRidePhoto'
  | 'reverser';

/** A placeable track piece type; geometry lives in the shared sample table (see catalog.ts). */
export interface TrackPieceDef {
  id: number;
  name: string;
  shape: PieceShape;
  flags: number;
  entrySlope: Slope;
  exitSlope: Slope;
  entryBank: Bank;
  exitBank: Bank;
  /** Quarter turns applied to the heading (0 straight, 1 right, 3 left). */
  headingDelta: number;
  /** Extra signed eighth-turn for a cardinal/diagonal transition. */
  eighthTurn: -1 | 0 | 1;
  /** Whether the local frame starts at a tile corner rather than an edge midpoint. */
  diagonalEntry: boolean;
  /** Tile offset from the origin tile to the tile the next piece starts in, in the local frame. */
  dx: number;
  dy: number;
  /** Height delta in track steps (TRACK_Z_STEP units, half a land level). */
  dz: number;
  /** Build cost in cents. */
  cost: number;
  /** Centre-line length in TILE_UNITS. */
  length: number;
  /** Range of this piece's points (inclusive of the end point) in SAMPLES. */
  sampleStart: number;
  sampleCount: number;
  /** Occupied local tiles with the z-range of the centre line inside each. */
  footprint: readonly FootprintCell[];
}

export interface FootprintCell {
  /** Tile offset from the origin tile, local frame. */
  i: number;
  j: number;
  /** Lowest/highest centre-line z inside the tile, in units relative to the entry height. */
  zMin: number;
  zMax: number;
}

export interface TrackPlacement {
  pieceId: number;
  x: number;
  y: number;
  z: number;
  dir: Direction;
}
