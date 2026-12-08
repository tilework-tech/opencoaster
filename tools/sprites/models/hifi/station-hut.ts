/**
 * Coaster station entrance / exit hut, one tile, walk-through along y. Modelled on the timber
 * queue houses of classic wooden-coaster parks: a fieldstone footing, a plank floor, two framed
 * side bays of painted board-and-batten with corner posts, sill and top plates, a four-light sash
 * window in each outer wall, knee-braced headers over the open portals, a cedar-shingle gable roof
 * with exposed rafter tails, bargeboards and a rounded ridge roll, a painted gable signboard with
 * raised IN / OUT letters, carriage lanterns, and a cast turnstile (entrance) or swing gates (exit).
 */
import { rotateZ } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { bevelBox, block, lathe, merge, rod, TAU, tube } from './geom';
import { finish, part, memoModel } from './kit';
import { brass, glass, lamp, masonry, metal, paint, plain, shingles, wood } from './textures';
import type { Rgb } from './textures';
import { carriageLantern, faceTo, lettering, slab, timber, windowUnit } from './building';

const EAVE_Z = 0.5;
const RIDGE_Z = 0.84;
const EAVE_X = 0.44;
const ROOF_Y = 0.4;

const CREAM: Rgb = [208, 198, 172];
const FOOTING = masonry([150, 142, 128], {
  course: 0.03,
  length: 0.055,
  variation: 0.22,
  rough: 0.16,
  damp: 0.6,
  seed: 201,
});
const FLOOR = wood([146, 108, 72], { board: 0.045, axis: 'x', weather: 0.35, seed: 202 });
const SIDING = wood(CREAM, { verticalBoards: true, board: 0.035, painted: CREAM, seed: 203 });
const ROOF = shingles([112, 76, 54], { row: 0.03, width: 0.04, variation: 0.16, seed: 204 });
const RAFTER = wood([108, 72, 46], { board: 0.02, seed: 205 });
const GLASS = glass([78, 96, 112]);
const IRON = metal([62, 64, 68], { seed: 206, rust: 0.08 });
const BRASS = brass();
const BULB = lamp([255, 224, 150]);
const LETTER = plain([238, 228, 198], 'paint', 207);

interface HutColours {
  trim: Rgb;
  board: Rgb;
}

const COLOURS: Record<'entrance' | 'exit', HutColours> = {
  entrance: { trim: [56, 90, 68], board: [44, 68, 52] },
  exit: { trim: [132, 52, 44], board: [104, 40, 36] },
};

/** One side bay (x from `xi` to `xo`, sign of xo gives side). */
function sideBay(xi: number, xo: number, trimMat: ReturnType<typeof paint>): Mesh {
  const out: Mesh = [];
  const s = Math.sign(xo);
  const x0 = Math.min(xi, xo);
  const x1 = Math.max(xi, xo);
  const y0 = -0.33;
  const y1 = 0.33;
  const zb = 0.065;
  // Board-and-batten infill.
  out.push(
    ...bevelBox([x0 + 0.01, y0 + 0.01, zb], [x1 - 0.01, y1 - 0.01, EAVE_Z - 0.03], 0.004, SIDING),
  );
  // Battens on the outer and inner faces.
  for (let y = y0 + 0.06; y < y1 - 0.03; y += 0.07) {
    for (const x of [x1 - 0.004, x0 + 0.004])
      out.push(
        ...bevelBox(
          [x - 0.008, y - 0.006, zb + 0.04],
          [x + 0.008, y + 0.006, EAVE_Z - 0.06],
          0.002,
          SIDING,
        ),
      );
  }
  // Corner posts, sill plate and top plate in trim colour.
  for (const x of [x0 + 0.02, x1 - 0.02])
    for (const y of [y0 + 0.02, y1 - 0.02])
      out.push(...block(x, y, zb, 0.045, 0.045, EAVE_Z, 0.007, trimMat));
  out.push(...bevelBox([x0, y0, zb], [x1, y1, zb + 0.04], 0.006, trimMat));
  out.push(
    ...bevelBox(
      [x0 - 0.005, y0 - 0.005, EAVE_Z - 0.035],
      [x1 + 0.005, y1 + 0.005, EAVE_Z],
      0.006,
      trimMat,
    ),
  );
  // Outer-wall sash window with interior glow.
  const win = windowUnit(0.24, 0.16, 0.3, {
    frame: trimMat,
    glass: GLASS,
    sill: trimMat,
    cols: 2,
    rows: 2,
  });
  const placed = faceTo(win, s > 0 ? '+x' : '-x').map((t) => ({
    ...t,
    v: t.v.map((p) => [p[0] + (s > 0 ? x1 : x0), p[1], p[2]] as Vec3) as unknown as typeof t.v,
  }));
  out.push(...placed);
  return out;
}

function portalFrame(
  ySign: number,
  trimMat: ReturnType<typeof paint>,
  boardMat: ReturnType<typeof paint>,
  part: 'entrance' | 'exit',
): Mesh {
  const out: Mesh = [];
  const y = ySign * 0.33;
  // Header beam across the opening and knee braces.
  out.push(
    ...bevelBox([-0.22, y - 0.025, EAVE_Z - 0.07], [0.22, y + 0.025, EAVE_Z], 0.006, trimMat),
  );
  for (const sx of [-1, 1]) {
    out.push(
      ...timber([sx * 0.2, y, EAVE_Z - 0.2], [sx * 0.1, y, EAVE_Z - 0.07], 0.022, 0.022, trimMat),
    );
  }
  // Gable infill boards and a king post.
  const gableTop = RIDGE_Z - 0.03;
  const gy = ySign * 0.335;
  for (let i = 0; i < 12; i++) {
    const x0 = -0.4 + i * (0.8 / 12);
    const x1 = x0 + 0.8 / 12 - 0.004;
    const h0 = EAVE_Z + (gableTop - EAVE_Z) * (1 - Math.abs(x0) / 0.4);
    const h1 = EAVE_Z + (gableTop - EAVE_Z) * (1 - Math.abs(x1) / 0.4);
    const top = Math.min(h0, h1);
    out.push(
      ...bevelBox(
        [x0, gy - 0.012, EAVE_Z],
        [x1, gy + 0.012, Math.max(EAVE_Z + 0.004, top)],
        0.002,
        SIDING,
      ),
    );
  }
  // Signboard on the gable with raised letters and a brass edge.
  const zMid = 0.565;
  const board = merge(
    bevelBox([-0.19, 0, zMid - 0.07], [0.19, 0.018, zMid + 0.07], 0.008, boardMat),
    bevelBox([-0.2, -0.002, zMid - 0.08], [0.2, 0.012, zMid - 0.07], 0.003, BRASS),
    bevelBox([-0.2, -0.002, zMid + 0.07], [0.2, 0.012, zMid + 0.08], 0.003, BRASS),
    lettering(part === 'entrance' ? 'IN' : 'OUT', zMid, 0.025, 0.008, LETTER).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1] + 0.016, p[2]] as Vec3) as unknown as typeof t.v,
    })),
  );
  const facing = faceTo(board, ySign > 0 ? '+y' : '-y').map((t) => ({
    ...t,
    v: t.v.map((p) => [p[0], p[1] + ySign * 0.345, p[2]] as Vec3) as unknown as typeof t.v,
  }));
  out.push(...facing);
  // Lanterns either side of the portal.
  for (const sx of [-1, 1]) {
    const lantern = carriageLantern(
      [sx * 0.27, ySign > 0 ? 0.405 : -0.405, 0.36],
      0.05,
      IRON,
      BULB,
      1.1,
    );
    out.push(...(ySign > 0 ? lantern : rotateZ(lantern, Math.PI)));
  }
  return out;
}

function roof(trimMat: ReturnType<typeof paint>): Mesh {
  const out: Mesh = [];
  for (const s of [-1, 1]) {
    out.push(
      ...slab(
        [
          [s * EAVE_X, -ROOF_Y, EAVE_Z],
          [s * EAVE_X, ROOF_Y, EAVE_Z],
          [0, ROOF_Y, RIDGE_Z],
          [0, -ROOF_Y, RIDGE_Z],
        ],
        0.022,
        ROOF,
        RAFTER,
      ),
    );
    // Fascia board along the eave and exposed rafter tails beneath it.
    out.push(
      ...timber(
        [s * (EAVE_X + 0.004), -ROOF_Y, EAVE_Z - 0.03],
        [s * (EAVE_X + 0.004), ROOF_Y, EAVE_Z - 0.03],
        0.014,
        0.03,
        trimMat,
      ),
    );
    for (let y = -ROOF_Y + 0.04; y <= ROOF_Y - 0.03; y += 0.085) {
      const slope = (RIDGE_Z - EAVE_Z) / EAVE_X;
      const xIn = s * 0.34;
      const zIn = RIDGE_Z - slope * 0.34 - 0.028;
      out.push(
        ...timber([xIn, y, zIn], [s * (EAVE_X - 0.005), y, EAVE_Z - 0.026], 0.018, 0.026, RAFTER),
      );
    }
    // Bargeboards on both gable ends.
    for (const y of [-ROOF_Y - 0.008, ROOF_Y + 0.008])
      out.push(
        ...timber(
          [s * (EAVE_X + 0.01), y, EAVE_Z - 0.012],
          [0, y, RIDGE_Z + 0.004],
          0.016,
          0.04,
          trimMat,
        ),
      );
  }
  // Rounded ridge roll with finials.
  out.push(
    ...tube(
      [
        [0, -ROOF_Y - 0.02, RIDGE_Z + 0.006],
        [0, ROOF_Y + 0.02, RIDGE_Z + 0.006],
      ],
      0.016,
      trimMat,
      { sides: 8 },
    ),
  );
  for (const y of [-ROOF_Y - 0.02, ROOF_Y + 0.02])
    out.push(
      ...lathe(
        [
          [0.016, RIDGE_Z],
          [0.016, RIDGE_Z + 0.02],
          [0.008, RIDGE_Z + 0.03],
          [0.012, RIDGE_Z + 0.042],
          [0, RIDGE_Z + 0.058],
        ],
        BRASS,
        { cx: 0, cy: y, segments: 8 },
      ),
    );
  return out;
}

function turnstile(): Mesh {
  const out: Mesh = [];
  const cx = -0.13;
  const cy = 0.12;
  // Cast pedestal with a fluted housing and brass head.
  out.push(
    ...lathe(
      [
        [0.036, 0.065],
        [0.036, 0.08],
        [0.026, 0.09],
        [0.024, 0.19],
        [0.034, 0.2],
        [0.034, 0.235],
        [0.02, 0.245],
      ],
      IRON,
      { cx, cy, segments: 12, crease: 35 },
    ),
    ...lathe(
      [
        [0.022, 0.245],
        [0.022, 0.26],
        [0.0, 0.268],
      ],
      BRASS,
      { cx, cy, segments: 10 },
    ),
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.3;
    out.push(
      ...rod(
        [cx, cy, 0.21],
        [cx + Math.cos(a) * 0.12, cy + Math.sin(a) * 0.12, 0.205 - (i === 1 ? 0.06 : 0)],
        0.009,
        BRASS,
        6,
      ),
    );
  }
  // Guide rail from the pedestal to the opposite jamb.
  out.push(
    ...tube(
      [
        [cx + 0.03, cy, 0.2],
        [0.17, cy, 0.2],
      ],
      0.008,
      IRON,
      { sides: 6 },
    ),
  );
  out.push(...rod([0.17, cy, 0.065], [0.17, cy, 0.21], 0.01, IRON, 6));
  return out;
}

function swingGates(): Mesh {
  const out: Mesh = [];
  const y = 0.12;
  for (const s of [-1, 1]) {
    const hinge = s * 0.175;
    const tip = s * 0.025;
    out.push(...rod([hinge, y, 0.065], [hinge, y, 0.25], 0.009, IRON, 6));
    out.push(
      ...tube(
        [
          [hinge, y, 0.24],
          [tip, y, 0.24],
        ],
        0.007,
        BRASS,
        { sides: 5 },
      ),
    );
    out.push(
      ...tube(
        [
          [hinge, y, 0.11],
          [tip, y, 0.11],
        ],
        0.006,
        IRON,
        { sides: 5 },
      ),
    );
    for (let k = 1; k <= 5; k++) {
      const x = hinge + ((tip - hinge) * k) / 5;
      out.push(...rod([x, y, 0.11], [x, y, 0.24], 0.0045, IRON, 4));
    }
  }
  return out;
}

/** Detailed coaster station hut for one tile, walk-through along y. */
function buildCoasterStationHut(partName: 'entrance' | 'exit'): Mesh {
  const colours = COLOURS[partName];
  const trimMat = paint(colours.trim, {
    seed: partName === 'entrance' ? 210 : 211,
    wear: 0.07,
    under: [150, 130, 104],
    grime: 0.3,
  });
  const boardMat = paint(colours.board, { seed: 212, wear: 0.04 });
  const mesh = merge(
    // Fieldstone footing, step stones at each portal and plank floor.
    bevelBox([-0.4, -0.38, 0], [0.4, 0.38, 0.05], 0.01, FOOTING),
    bevelBox([-0.2, -0.42, 0], [0.2, -0.36, 0.03], 0.008, FOOTING),
    bevelBox([-0.2, 0.36, 0], [0.2, 0.42, 0.03], 0.008, FOOTING),
    bevelBox([-0.36, -0.35, 0.05], [0.36, 0.35, 0.065], 0.003, FLOOR),
    sideBay(0.19, 0.37, trimMat),
    sideBay(-0.19, -0.37, trimMat),
    // Ceiling boards over the passage (in shadow under the roof).
    bevelBox([-0.19, -0.33, EAVE_Z - 0.01], [0.19, 0.33, EAVE_Z], 0, RAFTER),
    portalFrame(1, trimMat, boardMat, partName),
    portalFrame(-1, trimMat, boardMat, partName),
    roof(trimMat),
    partName === 'entrance' ? turnstile() : swingGates(),
  );
  return finish(part(mesh), { cell: 0.02, maxEdge: 0.08, reach: 0.3 });
}

/** Memoised per partName and bake setting (see `memoModel`). */
export function coasterStationHut(partName: 'entrance' | 'exit'): Mesh {
  return memoModel(`coasterStationHut:${partName}`, () => buildCoasterStationHut(partName));
}
