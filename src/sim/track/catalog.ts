import { catalogIdOwner } from '../core/catalog-ids';
import { LEGACY_PIECE_IDS, LEGACY_PIECES } from './pieces/legacy';
import { COASTER_PIECE_IDS, COASTER_PIECES } from './pieces/coasters';
import { WATER_TRANSPORT_PIECE_IDS, WATER_TRANSPORT_PIECES } from './pieces/water-transport';
import { DIAGONAL_PIECE_IDS, DIAGONAL_PIECES } from './pieces/diagonals';
import type { PieceSpec } from './pieces/spec';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../core/constants';
import { QUARTER_K } from './geometry';
import { Bank, PieceFlag, Slope } from './track-types';
import type { FootprintCell, PieceShape, TrackPieceDef } from './track-types';
import {
  arcCurve,
  corkscrewCurve,
  diagonalStraightCurve,
  eighthTurnCurve,
  helixCurve,
  loopCurve,
  mirroredCubics,
  planarCurve,
  reversedCubics,
  rollCurve,
  sBendCurve,
  smoothBank,
  straightCurve,
  withProfile,
  type Curve,
  type PlanarCubic,
} from './geometry';

/** Roll angle of a banked piece, in degrees. Left banks are negative. */
export const BANK_DEG = 60;
/** Fixed-point scale of the tangent vectors stored in SAMPLES. */
export const TANGENT_ONE = 1024;
/** Target distance between consecutive centre-line points, in TILE_UNITS. */
export const SAMPLE_SPACING = 32;

const HALF = TILE_UNITS / 2;
/**
 * Rise per unit of horizontal run for each slope class. With Z_STEP = TILE_UNITS / 4 these match
 * RCT2, where a 25-degree piece climbs one land step per tile and a 60-degree piece four.
 */
const GRADE: Record<number, number> = {
  [Slope.Down60]: -1,
  [Slope.Down25]: -0.25,
  [Slope.Flat]: 0,
  [Slope.Up25]: 0.25,
  [Slope.Up60]: 1,
};
/**
 * Rise in track steps of a one-tile straight from its entry to its exit slope class, keyed by the
 * absolute slope classes, from RCT2's track coordinate table (OpenRCT2 src/openrct2/ride/TrackData.cpp):
 * flat to 25 degrees half a land step, 25 degrees one, 25 to 60 degrees two, 60 degrees four.
 */
const STRAIGHT_RISE: Record<string, number> = {
  '0>0': 0,
  '0>1': 1,
  '1>0': 1,
  '1>1': 2,
  '1>2': 4,
  '2>1': 4,
  '2>2': 8,
};
/**
 * Rise in track steps of a 25-degree quarter turn by radius: RCT2's 3-tile and 5-tile sloped
 * quarter turns climb two and four land steps; the large turn matches OpenRCT2's pair of 25-degree
 * eighth turns (three land steps each).
 */
const SLOPED_TURN_RISE: Record<number, number> = { 1.5: 4, 2.5: 8, 3.5: 12 };
const BANK_ANGLE: Record<number, number> = {
  [Bank.None]: 0,
  [Bank.Left]: -BANK_DEG,
  [Bank.Right]: BANK_DEG,
  [Bank.UpsideDown]: 180,
};

/**
 * Vertical track, in the vertical plane of the entry direction. Rises follow RCT2's track
 * coordinates (OpenRCT2 src/openrct2/ride/TrackData.cpp): a 60-to-90-degree transition climbs 56
 * small units, seven track steps, in one tile; a vertical piece climbs four steps and stays on the
 * tile edge it entered by.
 */
const VERTICAL_TRANSITION_RISE = 7 * TRACK_Z_STEP;
const VERTICAL_RISE = 4 * TRACK_Z_STEP;
const UP60_TO_UP90: PlanarCubic[] = [
  [0, 0, 128, 128, TILE_UNITS, 128, TILE_UNITS, VERTICAL_TRANSITION_RISE],
];
const UP90: PlanarCubic[] = [
  [0, 0, 0, VERTICAL_RISE / 3, 0, (2 * VERTICAL_RISE) / 3, 0, VERTICAL_RISE],
];
const UP90_TO_UP60: PlanarCubic[] = [
  [
    0,
    0,
    0,
    96,
    TILE_UNITS - 128,
    VERTICAL_TRANSITION_RISE - 128,
    TILE_UNITS,
    VERTICAL_TRANSITION_RISE,
  ],
];

/**
 * Half loop: a 25-degree climb that bends up to vertical, then a quarter circle over the top that
 * ends upside down over the entry edge, heading back. RCT2's half loop climbs 152 small units
 * (19 track steps).
 */
const HALF_LOOP_RISE = 19 * TRACK_Z_STEP;
const HALF_LOOP_RADIUS = 224;
const HALF_LOOP_LEAD = 160;
const UP25_DIR = 1 / Math.sqrt(1 + 0.25 * 0.25);
const HALF_LOOP_UP: PlanarCubic[] = [
  [
    0,
    0,
    HALF_LOOP_LEAD * UP25_DIR,
    HALF_LOOP_LEAD * 0.25 * UP25_DIR,
    HALF_LOOP_RADIUS,
    HALF_LOOP_RISE - HALF_LOOP_RADIUS - HALF_LOOP_LEAD,
    HALF_LOOP_RADIUS,
    HALF_LOOP_RISE - HALF_LOOP_RADIUS,
  ],
  [
    HALF_LOOP_RADIUS,
    HALF_LOOP_RISE - HALF_LOOP_RADIUS,
    HALF_LOOP_RADIUS,
    HALF_LOOP_RISE - HALF_LOOP_RADIUS + QUARTER_K * HALF_LOOP_RADIUS,
    QUARTER_K * HALF_LOOP_RADIUS,
    HALF_LOOP_RISE,
    0,
    HALF_LOOP_RISE,
  ],
];

/** Quarter loop: a vertical tile's climb, then a one-tile quarter circle back over the top. */
const QUARTER_LOOP_RISE = 16 * TRACK_Z_STEP;
const QUARTER_LOOP_RADIUS = TILE_UNITS;
const QUARTER_LOOP_CLIMB = QUARTER_LOOP_RISE - QUARTER_LOOP_RADIUS;
const QUARTER_LOOP_UP: PlanarCubic[] = [
  [0, 0, 0, QUARTER_LOOP_CLIMB / 3, 0, (2 * QUARTER_LOOP_CLIMB) / 3, 0, QUARTER_LOOP_CLIMB],
  [
    0,
    QUARTER_LOOP_CLIMB,
    0,
    QUARTER_LOOP_CLIMB + QUARTER_K * QUARTER_LOOP_RADIUS,
    -QUARTER_LOOP_RADIUS + QUARTER_K * QUARTER_LOOP_RADIUS,
    QUARTER_LOOP_RISE,
    -QUARTER_LOOP_RADIUS,
    QUARTER_LOOP_RISE,
  ],
];

function cubicsRise(cubics: readonly PlanarCubic[]): number {
  return cubics[cubics.length - 1][7] / TRACK_Z_STEP;
}

function verticalCubics(entry: Slope, exit: Slope): PlanarCubic[] {
  const down = entry < 0 || exit < 0;
  const a = Math.abs(entry);
  const b = Math.abs(exit);
  const up =
    a === 2 && b === 3
      ? UP60_TO_UP90
      : a === 3 && b === 3
        ? UP90
        : a === 3 && b === 2
          ? UP90_TO_UP60
          : null;
  if (!up) throw new Error(`no vertical piece from slope ${entry} to ${exit}`);
  return down ? mirroredCubics(up) : up;
}

const S_BEND_LENGTH = 5 * TILE_UNITS;
const CORKSCREW_LENGTH = 5 * TILE_UNITS;
const CORKSCREW_RADIUS = 64;

const LOOP_RADIUS = 160;
const LOOP_DRIFT = TILE_UNITS;
const LOOP_LATERAL = TILE_UNITS;
/** Free height above the highest centre-line point of a tile that other track may not enter. */
export const CLEARANCE_UNITS = 3 * Z_STEP;

export const PieceId = {
  ...LEGACY_PIECE_IDS,
  ...COASTER_PIECE_IDS,
  ...DIAGONAL_PIECE_IDS,
  ...WATER_TRANSPORT_PIECE_IDS,
} as const;

const PIECE_GROUPS: readonly [owner: 'existing' | 'W2' | 'W5', specs: Record<number, PieceSpec>][] =
  [
    ['existing', LEGACY_PIECES],
    ['W2', COASTER_PIECES],
    ['W2', DIAGONAL_PIECES],
    ['W5', WATER_TRANSPORT_PIECES],
  ];

/** Shared centre-line point table, struct-of-arrays over every piece's samples. */
export interface SampleTable {
  /** Position relative to the origin tile's corner (x, y) and the entry height (z), TILE_UNITS. */
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  /** Unit tangent in the local frame, scaled by TANGENT_ONE. */
  tx: Int16Array;
  ty: Int16Array;
  tz: Int16Array;
  /** Roll in degrees (positive rolls right). */
  bank: Int16Array;
}

function buildCurve(spec: PieceSpec): { curve: Curve; dz: number; headingDelta: number } {
  const g0 = GRADE[spec.entrySlope ?? Slope.Flat];
  const g1 = GRADE[spec.exitSlope ?? Slope.Flat];
  const h = spec.horizontal;
  if (h.kind === 'diagonalStraight') {
    const curve = withProfile(diagonalStraightCurve(TILE_UNITS), h.rise * TRACK_Z_STEP, g0, g1);
    return { curve, dz: h.rise, headingDelta: 0 };
  }
  if (h.kind === 'eighthTurn') {
    return {
      curve: eighthTurnCurve(TILE_UNITS, h.side, h.diagonalEntry),
      dz: 0,
      headingDelta: h.diagonalEntry && h.side === 1 ? 1 : 0,
    };
  }
  if (h.kind === 'vertical') {
    const cubics = verticalCubics(spec.entrySlope ?? Slope.Flat, spec.exitSlope ?? Slope.Flat);
    return { curve: planarCurve(cubics, HALF), dz: cubicsRise(cubics), headingDelta: 0 };
  }
  if (h.kind === 'halfLoop' || h.kind === 'quarterLoop') {
    const up = h.kind === 'halfLoop' ? HALF_LOOP_UP : QUARTER_LOOP_UP;
    const cubics = h.up ? up : reversedCubics(up);
    return {
      curve: planarCurve(cubics, HALF, h.up ? 0 : 180),
      dz: cubicsRise(cubics),
      headingDelta: 2,
    };
  }
  if (h.kind === 'roll') {
    const b0 = BANK_ANGLE[spec.entryBank ?? Bank.None];
    const b1 = b0 + h.side * 360 * h.turns;
    const curve = rollCurve(h.lengthTiles * TILE_UNITS, h.heartline, b0, b1, HALF);
    return { curve, dz: Math.round(curve.pos(1).z / TRACK_Z_STEP), headingDelta: 0 };
  }
  if (h.kind === 'loop') {
    return {
      curve: loopCurve(LOOP_RADIUS, LOOP_DRIFT, h.side * LOOP_LATERAL, HALF),
      dz: 0,
      headingDelta: 0,
    };
  }
  if (h.kind === 'sBend') {
    return {
      curve: sBendCurve(S_BEND_LENGTH, h.side * TILE_UNITS, HALF),
      dz: 0,
      headingDelta: 0,
    };
  }
  if (h.kind === 'corkscrew') {
    return {
      curve: corkscrewCurve(CORKSCREW_LENGTH, CORKSCREW_RADIUS, h.side, HALF),
      dz: 0,
      headingDelta: 0,
    };
  }
  if (h.kind === 'helix') {
    const base = helixCurve(h.radiusTiles * TILE_UNITS, h.driftTiles * TILE_UNITS, h.side, HALF);
    return { curve: withProfile(base, h.rise * TRACK_Z_STEP, 0, 0), dz: h.rise, headingDelta: 0 };
  }
  if (h.kind === 'arc') {
    const base = arcCurve(h.radiusTiles * TILE_UNITS, h.side, HALF);
    if (g0 !== 0 || g1 !== 0) {
      const rise = SLOPED_TURN_RISE[h.radiusTiles];
      if (rise === undefined || g0 !== g1)
        throw new Error(`piece ${spec.name}: no RCT2 rise for this sloped turn`);
      const dz = Math.sign(g0) * rise;
      return {
        curve: withProfile(base, dz * TRACK_Z_STEP, g0, g1),
        dz,
        headingDelta: h.side === 1 ? 1 : 3,
      };
    }
    return {
      curve: base,
      dz: 0,
      headingDelta: h.side === 1 ? 1 : 3,
    };
  }
  const entry = spec.entrySlope ?? Slope.Flat;
  const exit = spec.exitSlope ?? Slope.Flat;
  if (h.lengthTiles !== undefined && h.lengthTiles !== 1) {
    if (entry !== Slope.Flat || exit !== Slope.Flat)
      throw new Error(`piece ${spec.name}: long straights are level`);
    return { curve: straightCurve(h.lengthTiles * TILE_UNITS, HALF), dz: 0, headingDelta: 0 };
  }
  const steps = STRAIGHT_RISE[`${Math.abs(entry)}>${Math.abs(exit)}`];
  if (steps === undefined || (entry > 0 && exit < 0) || (entry < 0 && exit > 0))
    throw new Error(`piece ${spec.name}: no RCT2 rise for this slope pair`);
  const dz = (entry < 0 || exit < 0 ? -1 : 1) * steps;
  return {
    curve: withProfile(straightCurve(TILE_UNITS, HALF), dz * TRACK_Z_STEP, g0, g1),
    dz,
    headingDelta: 0,
  };
}

const CURVE_SIZE: Record<number, string> = { 1.5: 'small', 2.5: 'medium', 3.5: 'large' };

function shapeOf(spec: PieceSpec): PieceShape {
  if (spec.name === 'waterSplashDrop') return 'waterSplashDrop';
  if (
    spec.name === 'puttingGreen' ||
    spec.name === 'golfHoleB' ||
    spec.name === 'golfHoleC' ||
    spec.name === 'golfHoleD' ||
    spec.name === 'golfHoleE'
  ) {
    return spec.name;
  }
  const h = spec.horizontal;
  const side = ('side' in h && h.side === 1 ? 'Right' : 'Left') as 'Left' | 'Right';
  const flags = spec.flags ?? 0;
  switch (h.kind) {
    case 'straight':
      if (flags & PieceFlag.Station) return 'station';
      if (flags & PieceFlag.OnRidePhoto) return 'onRidePhoto';
      if (flags & PieceFlag.Reverser) return 'reverser';
      return 'straight';
    case 'vertical':
    case 'diagonalStraight':
      return 'straight';
    case 'eighthTurn':
      return `eighth${side}`;
    case 'halfLoop':
      return h.up ? 'halfLoopUp' : 'halfLoopDown';
    case 'quarterLoop':
      return h.up ? 'quarterLoopUp' : 'quarterLoopDown';
    case 'roll': {
      const family = spec.name.startsWith('barrelRoll')
        ? 'barrelRoll'
        : spec.name.startsWith('heartlineRoll')
          ? 'heartlineRoll'
          : 'twist';
      return `${family}${side}`;
    }
    case 'arc':
      return `${CURVE_SIZE[h.radiusTiles]}${side}` as PieceShape;
    case 'loop':
      return `loop${side}`;
    case 'sBend':
      return `sBend${side}`;
    case 'corkscrew':
      return `corkscrew${side}`;
    case 'helix':
      return `${h.radiusTiles < 2 ? 'small' : 'large'}Helix${side}${h.rise > 0 ? 'Up' : 'Down'}` as PieceShape;
  }
}

function exitTile(ex: number, ey: number, heading: number): [number, number] {
  switch (heading) {
    case 0:
      return [ex / TILE_UNITS, Math.floor(ey / TILE_UNITS)];
    case 1:
      return [Math.floor(ex / TILE_UNITS), ey / TILE_UNITS];
    case 2:
      return [ex / TILE_UNITS - 1, Math.floor(ey / TILE_UNITS)];
    default:
      return [Math.floor(ex / TILE_UNITS), ey / TILE_UNITS - 1];
  }
}

interface Built {
  def: Omit<TrackPieceDef, 'id' | 'sampleStart'>;
  x: number[];
  y: number[];
  z: number[];
  tx: number[];
  ty: number[];
  tz: number[];
  bank: number[];
}

function build(spec: PieceSpec): Built {
  const { curve, dz, headingDelta } = buildCurve(spec);
  const b0 = BANK_ANGLE[spec.entryBank ?? Bank.None];
  const b1 = BANK_ANGLE[spec.exitBank ?? Bank.None];

  // Cumulative 3D arclength on a fine grid, inverted to place samples at equal spacing.
  const grid = 1024;
  const cum = new Array<number>(grid + 1);
  cum[0] = 0;
  let prev = curve.pos(0);
  for (let i = 1; i <= grid; i++) {
    const p = curve.pos(i / grid);
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const dzz = p.z - prev.z;
    cum[i] = cum[i - 1] + Math.sqrt(dx * dx + dy * dy + dzz * dzz);
    prev = p;
  }
  const total = cum[grid];
  const n = Math.max(2, Math.ceil(total / SAMPLE_SPACING));

  const out: Built = { def: null as never, x: [], y: [], z: [], tx: [], ty: [], tz: [], bank: [] };
  let cursor = 0;
  for (let i = 0; i <= n; i++) {
    let u: number;
    if (i === 0) u = 0;
    else if (i === n) u = 1;
    else {
      const target = (total * i) / n;
      while (cum[cursor + 1] < target) cursor++;
      const f = (target - cum[cursor]) / (cum[cursor + 1] - cum[cursor]);
      u = (cursor + f) / grid;
    }
    const p = curve.pos(u);
    const v = curve.vel(u);
    const m = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    out.x.push(Math.round(p.x));
    out.y.push(Math.round(p.y));
    out.z.push(Math.round(p.z));
    out.tx.push(Math.round((v.x / m) * TANGENT_ONE));
    out.ty.push(Math.round((v.y / m) * TANGENT_ONE));
    out.tz.push(Math.round((v.z / m) * TANGENT_ONE));
    out.bank.push(Math.round(curve.bank ? curve.bank(u) : smoothBank(b0, b1, u)));
  }

  let length = 0;
  for (let i = 0; i < n; i++) {
    length += Math.round(
      Math.sqrt(
        (out.x[i + 1] - out.x[i]) ** 2 +
          (out.y[i + 1] - out.y[i]) ** 2 +
          (out.z[i + 1] - out.z[i]) ** 2,
      ),
    );
  }

  const cells = new Map<number, FootprintCell>();
  for (let i = 0; i < n; i++) {
    const ci = Math.floor(out.x[i] / TILE_UNITS);
    const cj = Math.floor(out.y[i] / TILE_UNITS);
    const key = ci * 4096 + cj;
    const cell = cells.get(key);
    if (cell) {
      cell.zMin = Math.min(cell.zMin, out.z[i]);
      cell.zMax = Math.max(cell.zMax, out.z[i]);
    } else cells.set(key, { i: ci, j: cj, zMin: out.z[i], zMax: out.z[i] });
  }
  // The endpoint of a diagonal straight is on its exit corner. Its height also belongs to the
  // tile the rails just crossed, although the endpoint's coordinate falls in the next tile.
  if (spec.horizontal.kind === 'diagonalStraight') {
    const cell = cells.get(0)!;
    cell.zMin = Math.min(cell.zMin, out.z[n]);
    cell.zMax = Math.max(cell.zMax, out.z[n]);
  }
  const footprint = [...cells.values()].sort((a, b) => a.i - b.i || a.j - b.j);

  const h = spec.horizontal;
  const diagonalEntry =
    h.kind === 'diagonalStraight' || (h.kind === 'eighthTurn' && h.diagonalEntry);
  const diagonalExit =
    h.kind === 'diagonalStraight' || (h.kind === 'eighthTurn' && !h.diagonalEntry);
  const [tdx, tdy] = diagonalExit
    ? [
        out.x[n] / TILE_UNITS,
        out.y[n] / TILE_UNITS - Number(h.kind === 'eighthTurn' && h.side === -1),
      ]
    : exitTile(out.x[n], out.y[n], headingDelta);
  out.def = {
    name: spec.name,
    shape: shapeOf(spec),
    flags: spec.flags ?? 0,
    entrySlope: spec.entrySlope ?? Slope.Flat,
    exitSlope: spec.exitSlope ?? Slope.Flat,
    entryBank: spec.entryBank ?? Bank.None,
    exitBank: spec.exitBank ?? Bank.None,
    headingDelta: h.kind === 'eighthTurn' ? 0 : headingDelta,
    eighthTurn: h.kind === 'eighthTurn' ? h.side : 0,
    diagonalEntry,
    dx: tdx,
    dy: tdy,
    dz,
    cost: spec.cost,
    length,
    sampleCount: n + 1,
    footprint,
  };
  return out;
}

function buildCatalog(): { pieces: TrackPieceDef[]; samples: SampleTable } {
  const built = PIECE_GROUPS.flatMap(([owner, specs]) =>
    Object.entries(specs).map(([key, spec]) => {
      const id = Number(key);
      if (catalogIdOwner('track', id) !== owner)
        throw new Error(`Track piece ${spec.name} has unallocated ID ${id} for ${owner}`);
      return { id, ...build(spec) };
    }),
  );
  const total = built.reduce((a, b) => a + b.x.length, 0);
  const samples: SampleTable = {
    x: new Int32Array(total),
    y: new Int32Array(total),
    z: new Int32Array(total),
    tx: new Int16Array(total),
    ty: new Int16Array(total),
    tz: new Int16Array(total),
    bank: new Int16Array(total),
  };
  const pieces: TrackPieceDef[] = [];
  let at = 0;
  built.forEach((b) => {
    pieces.push({ ...b.def, id: b.id, sampleStart: at });
    for (let i = 0; i < b.x.length; i++, at++) {
      samples.x[at] = b.x[i];
      samples.y[at] = b.y[i];
      samples.z[at] = b.z[i];
      samples.tx[at] = b.tx[i];
      samples.ty[at] = b.ty[i];
      samples.tz[at] = b.tz[i];
      samples.bank[at] = b.bank[i];
    }
  });
  return { pieces, samples };
}

const catalog = buildCatalog();
export const PIECES: readonly TrackPieceDef[] = catalog.pieces;
export const PIECES_BY_ID: Readonly<Record<number, TrackPieceDef>> = Object.fromEntries(
  PIECES.map((piece) => [piece.id, piece]),
);
export const SAMPLES: SampleTable = catalog.samples;

/** Track geometry supported by transport art, including the small turns used by normal circuits. */
const TRANSPORT_TURNS = new Set(['smallLeft', 'smallRight']);
export const TRANSPORT_PIECES: readonly TrackPieceDef[] = PIECES.filter(
  (piece) =>
    catalogIdOwner('track', piece.id) === 'existing' &&
    !(piece.flags & PieceFlag.Inverted) &&
    Math.abs(piece.entrySlope) < Math.abs(Slope.Up60) &&
    Math.abs(piece.exitSlope) < Math.abs(Slope.Up60) &&
    (piece.headingDelta === 0 || TRANSPORT_TURNS.has(piece.name)) &&
    piece.entryBank === Bank.None &&
    piece.exitBank === Bank.None,
);

const BY_NAME = new Map(PIECES.map((p) => [p.name, p]));
export function pieceByName(name: string): TrackPieceDef | undefined {
  return BY_NAME.get(name);
}
