/**
 * Food stall, one tile, serving side facing +y. Modelled on fairground concession kiosks: a timber
 * booth on a concrete pad with painted board-and-batten walls over a red wainscot, a wide serving
 * hatch with a plank counter on knee brackets, a striped canvas awning on iron arms with a
 * scalloped valance and rope ties, a standing-seam metal roof, a framed roof sign with raised
 * letters and marquee bulbs, a griddle and hood inside, a vent stack puffing steam, a chalk menu
 * board, condiment bottles on the counter and a gas bottle chained to the back corner.
 */
import type { Mesh, Vec3 } from '../../mesh';
import { bevelBox, block, ellipsoid, lathe, merge, rod, tube } from './geom';
import { bulb, finish, part, memoModel } from './kit';
import { carriageLantern, faceTo, lettering, slab, timber } from './building';
import {
  brass,
  canvas,
  concrete,
  corrugated,
  glow,
  lamp,
  metal,
  paint,
  plain,
  wood,
} from './textures';
import type { Rgb } from './textures';

const CREAM: Rgb = [214, 202, 174];
const RED: Rgb = [150, 54, 46];
const MUSTARD: Rgb = [204, 160, 66];

const PAD = concrete([158, 154, 144], { joint: 0.3, seed: 301 });
const PANELS = wood(CREAM, { verticalBoards: true, board: 0.04, painted: CREAM, seed: 302 });
const WAINSCOT = wood(RED, { verticalBoards: true, board: 0.03, painted: RED, seed: 303 });
const TRIM = paint([62, 84, 68], { seed: 304, wear: 0.08, under: [140, 120, 96], grime: 0.3 });
const COUNTER = wood([150, 108, 70], { board: 0.04, axis: 'x', seed: 305 });
const INTERIOR = wood([98, 70, 50], { verticalBoards: true, board: 0.05, seed: 306 });
const ROOF = corrugated([128, 136, 132], { pitch: 0.035, rust: 0.12, seed: 307 });
const SIGN_BOARD = paint([118, 42, 38], { seed: 308, wear: 0.03 });
const LETTER = plain([240, 228, 196], 'paint', 309);
const BRASS = brass();
const STEEL = metal([150, 154, 158], { seed: 310 });
const IRON = metal([64, 66, 70], { seed: 311, rust: 0.1 });
const BULB = lamp([255, 226, 150]);
const WARM = glow([236, 168, 96]);
const CHALK = paint([44, 56, 50], { seed: 312, wear: 0, grime: 0 });
const CHALK_LINE = plain([214, 214, 200], 'paint', 313);
const KETCHUP = paint([168, 40, 34], { seed: 314, wear: 0, grime: 0, finish: 'glass' });
const MUSTARD_BOTTLE = paint(MUSTARD, { seed: 315, wear: 0, grime: 0, finish: 'glass' });
const GAS = paint([132, 62, 52], { seed: 316, wear: 0.12, under: [120, 120, 120], grime: 0.4 });
const STEAM = plain([204, 208, 210], 'paint', 317);
const BINDING = plain([112, 40, 36], 'paint', 319);
const AWNING = canvas((p) => (Math.floor((p[0] + 1) / 0.085) & 1 ? CREAM : RED), 318);

const BODY = { x0: -0.34, x1: 0.34, y0: -0.32, y1: 0.2, z0: 0.025, eave: 0.5 };

function body(): Mesh {
  const { x0, x1, y0, y1, z0, eave } = BODY;
  const t = 0.025;
  const out: Mesh = [];
  // Back and side walls: red wainscot below a cream panelled upper wall.
  const wall = (a: Vec3, b: Vec3): void => {
    out.push(...bevelBox([a[0], a[1], z0], [b[0], b[1], 0.2], 0.004, WAINSCOT));
    out.push(...bevelBox([a[0], a[1], 0.2], [b[0], b[1], eave], 0.004, PANELS));
  };
  wall([x0, y0, 0], [x1, y0 + t, 0]);
  wall([x0, y0, 0], [x0 + t, y1, 0]);
  wall([x1 - t, y0, 0], [x1, y1, 0]);
  // Front: wainscot under the counter, jambs and a header over the hatch.
  out.push(...bevelBox([x0, y1 - t, z0], [x1, y1, 0.21], 0.004, WAINSCOT));
  out.push(...bevelBox([x0, y1 - t, 0.44], [x1, y1, eave], 0.004, PANELS));
  for (const x of [x0, x1 - 0.06])
    out.push(...bevelBox([x, y1 - t, 0.2], [x + 0.06, y1, 0.44], 0.004, PANELS));
  // Corner boards, chair rail and fascia in green trim.
  for (const x of [x0 - 0.004, x1 + 0.004])
    for (const y of [y0 - 0.004, y1 + 0.004])
      out.push(...block(x, y, z0, 0.03, 0.03, eave, 0.005, TRIM));
  out.push(
    ...bevelBox([x0 - 0.008, y0 - 0.008, 0.195], [x1 + 0.008, y1 + 0.008, 0.215], 0.004, TRIM),
  );
  // Hatch surround.
  out.push(
    ...bevelBox([x0 + 0.055, y1 - 0.004, 0.425], [x1 - 0.055, y1 + 0.012, 0.445], 0.003, TRIM),
  );
  for (const x of [x0 + 0.055, x1 - 0.075])
    out.push(...bevelBox([x, y1 - 0.004, 0.24], [x + 0.02, y1 + 0.012, 0.445], 0.003, TRIM));
  // Interior: dark board lining, floor, a shelf of jars and a griddle under a steel hood.
  out.push(...bevelBox([x0 + t, y0 + t, z0], [x1 - t, y0 + t + 0.005, eave - 0.01], 0, INTERIOR));
  out.push(...bevelBox([x0 + t, y0 + t, 0.44], [x1 - t, y1 - t, 0.45], 0, INTERIOR));
  out.push(...bevelBox([x0 + t, y0 + t, 0.34], [x1 - t, y0 + t + 0.05, 0.35], 0.002, COUNTER));
  for (let i = 0; i < 6; i++) {
    const x = x0 + 0.07 + i * 0.1;
    out.push(
      ...lathe(
        [
          [0.016, 0.35],
          [0.018, 0.385],
          [0.012, 0.392],
          [0.012, 0.4],
        ],
        i % 2 ? MUSTARD_BOTTLE : KETCHUP,
        { cx: x, cy: y0 + t + 0.025, segments: 6 },
      ),
    );
  }
  out.push(...block(-0.12, -0.2, z0, 0.3, 0.14, 0.24, 0.006, STEEL));
  out.push(...block(-0.12, -0.2, 0.24, 0.28, 0.12, 0.25, 0.002, IRON));
  out.push(...block(-0.12, -0.22, 0.38, 0.3, 0.12, 0.42, 0.008, STEEL));
  out.push(...bevelBox([-0.25, -0.27, 0.25], [0.02, -0.24, 0.3], 0.002, WARM));
  return out;
}

function counter(): Mesh {
  const y1 = BODY.y1;
  const out: Mesh = [];
  out.push(...bevelBox([-0.31, y1 - 0.06, 0.215], [0.31, y1 + 0.1, 0.24], 0.006, COUNTER));
  for (const x of [-0.24, 0, 0.24]) {
    out.push(...timber([x, y1 + 0.002, 0.13], [x, y1 + 0.08, 0.214], 0.018, 0.018, TRIM));
    out.push(...timber([x, y1 + 0.002, 0.212], [x, y1 + 0.085, 0.212], 0.018, 0.012, TRIM));
  }
  // Condiments, napkin box and a stack of paper trays.
  const bottle = (x: number, m: typeof KETCHUP): Mesh =>
    lathe(
      [
        [0.016, 0.24],
        [0.017, 0.29],
        [0.01, 0.305],
        [0.005, 0.32],
        [0.0, 0.325],
      ],
      m,
      { cx: x, cy: y1 + 0.05, segments: 8, crease: 50 },
    );
  out.push(...bottle(0.17, KETCHUP), ...bottle(0.21, MUSTARD_BOTTLE));
  out.push(...block(0.255, y1 + 0.05, 0.24, 0.035, 0.03, 0.285, 0.004, STEEL));
  for (let i = 0; i < 4; i++)
    out.push(
      ...block(
        -0.2,
        y1 + 0.04,
        0.24 + i * 0.008,
        0.07,
        0.05,
        0.246 + i * 0.008,
        0.002,
        plain([226, 216, 190], 'paint', 320 + i),
      ),
    );
  return out;
}

function awning(): Mesh {
  const y1 = BODY.y1;
  const yFront = 0.4;
  const zBack = 0.495;
  const zFront = 0.44;
  const out: Mesh = [];
  out.push(
    ...slab(
      [
        [-0.36, y1, zBack],
        [0.36, y1, zBack],
        [0.36, yFront, zFront],
        [-0.36, yFront, zFront],
      ],
      0.006,
      AWNING,
      AWNING,
    ),
  );
  // Scalloped valance: a strip of half-round tabs following the stripes.
  for (let i = 0; i < 17; i++) {
    const x0 = -0.36 + i * 0.0425;
    const x1 = x0 + 0.0425;
    const xm = (x0 + x1) / 2;
    const tab: Mesh = [];
    const pts: Vec3[] = [
      [x0, yFront, zFront],
      [x1, yFront, zFront],
      [x1, yFront, zFront - 0.025],
    ];
    const arc: Vec3[] = [[x1, yFront + 0.003, zFront - 0.025]];
    for (let k = 1; k < 6; k++) {
      const a = (k / 6) * Math.PI;
      const p: Vec3 = [xm + Math.cos(a) * 0.02125, yFront, zFront - 0.025 - Math.sin(a) * 0.03];
      pts.push(p);
      arc.push([p[0], yFront + 0.003, p[2]]);
    }
    pts.push([x0, yFront, zFront - 0.025]);
    arc.push([x0, yFront + 0.003, zFront - 0.025]);
    for (let k = 1; k + 1 < pts.length; k++)
      tab.push({ v: [pts[0]!, pts[k]!, pts[k + 1]!], material: AWNING });
    out.push(...tab, ...tube(arc, 0.0035, BINDING, { sides: 4 }));
  }
  // Iron arms and diagonal braces, rope ties at each end.
  for (const x of [-0.35, 0.35]) {
    out.push(
      ...tube(
        [
          [x, y1, zBack - 0.008],
          [x, yFront, zFront - 0.008],
        ],
        0.007,
        IRON,
        { sides: 5 },
      ),
    );
    out.push(
      ...tube(
        [
          [x, y1, 0.32],
          [x, y1 + 0.15, zBack - 0.035],
        ],
        0.006,
        IRON,
        { sides: 5 },
      ),
    );
    out.push(
      ...tube(
        [
          [x, yFront, zFront - 0.03],
          [x * 1.02, yFront + 0.01, zFront - 0.1],
          [x * 1.02, y1 + 0.06, 0.24],
        ],
        0.0035,
        plain([196, 176, 132], 'paint', 330),
        { sides: 4 },
      ),
    );
  }
  // Roller tube along the top edge.
  out.push(
    ...tube(
      [
        [-0.36, y1 + 0.01, zBack + 0.004],
        [0.36, y1 + 0.01, zBack + 0.004],
      ],
      0.012,
      TRIM,
      { sides: 8 },
    ),
  );
  return out;
}

function roof(frame: number): Mesh {
  const { x0, x1, y0, y1, eave } = BODY;
  const ridge = 0.585;
  const out: Mesh = [];
  // Front slope from the ridge down over the hatch.
  out.push(
    ...slab(
      [
        [x0 - 0.04, 0, ridge],
        [x1 + 0.04, 0, ridge],
        [x1 + 0.04, y1 + 0.03, eave],
        [x0 - 0.04, y1 + 0.03, eave],
      ],
      0.014,
      ROOF,
      TRIM,
    ),
  );
  // Back slope from the ridge down to the rear eave.
  out.push(
    ...slab(
      [
        [x0 - 0.04, y0 - 0.04, eave],
        [x1 + 0.04, y0 - 0.04, eave],
        [x1 + 0.04, 0, ridge],
        [x0 - 0.04, 0, ridge],
      ],
      0.014,
      ROOF,
      TRIM,
    ),
  );
  // Gable infill on both ends.
  for (const x of [x0, x1]) {
    out.push({
      v: [
        [x, y0, eave],
        [x, y1, eave],
        [x, 0, ridge - 0.012],
      ],
      material: PANELS,
    });
  }
  // Roof sign: framed board on two posts with raised letters and marquee bulbs.
  const signY = 0.08;
  const zMid = 0.72;
  out.push(...rod([-0.2, signY - 0.03, ridge - 0.02], [-0.2, signY - 0.03, zMid], 0.012, IRON, 6));
  out.push(...rod([0.2, signY - 0.03, ridge - 0.02], [0.2, signY - 0.03, zMid], 0.012, IRON, 6));
  const sign = merge(
    bevelBox([-0.3, 0, zMid - 0.085], [0.3, 0.025, zMid + 0.085], 0.01, SIGN_BOARD),
    bevelBox([-0.31, -0.004, zMid - 0.098], [0.31, 0.02, zMid - 0.085], 0.004, BRASS),
    bevelBox([-0.31, -0.004, zMid + 0.085], [0.31, 0.02, zMid + 0.098], 0.004, BRASS),
    bevelBox([-0.312, -0.004, zMid - 0.098], [-0.298, 0.02, zMid + 0.098], 0.004, BRASS),
    bevelBox([0.298, -0.004, zMid - 0.098], [0.312, 0.02, zMid + 0.098], 0.004, BRASS),
    lettering('FOOD', zMid, 0.026, 0.01, LETTER).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1] + 0.024, p[2]] as Vec3) as unknown as typeof t.v,
    })),
  );
  out.push(
    ...sign.map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1] + signY, p[2]] as Vec3) as unknown as typeof t.v,
    })),
  );
  for (let i = 0; i < 9; i++) {
    const x = -0.28 + i * 0.07;
    const lit = (i + frame) % 2 === 0;
    for (const z of [zMid - 0.098, zMid + 0.098])
      out.push(...bulb([x, signY + 0.028, z], 0.01, lit ? BULB : BRASS));
  }
  return out;
}

function ventAndSteam(frame: number): Mesh {
  const x = 0.22;
  const y = -0.17;
  const out: Mesh = [];
  out.push(
    ...lathe(
      [
        [0.03, 0.52],
        [0.03, 0.7],
        [0.034, 0.705],
        [0.034, 0.72],
      ],
      STEEL,
      { cx: x, cy: y, segments: 10, crease: 40 },
    ),
  );
  out.push(
    ...lathe(
      [
        [0.06, 0.74],
        [0.0, 0.79],
      ],
      IRON,
      { cx: x, cy: y, segments: 10, capTop: false },
    ),
  );
  for (const a of [0, 2.1, 4.2])
    out.push(
      ...rod(
        [x + Math.cos(a) * 0.03, y + Math.sin(a) * 0.03, 0.72],
        [x + Math.cos(a) * 0.05, y + Math.sin(a) * 0.05, 0.745],
        0.004,
        IRON,
        4,
      ),
    );
  for (let k = 0; k < 2; k++) {
    const t = (k + frame / 4) / 2;
    const r = 0.016 + t * 0.022;
    out.push(
      ...ellipsoid(
        [x + Math.sin(t * 5 + k) * 0.02, y + t * 0.04, 0.8 + t * 0.1],
        r * 1.3,
        r,
        r * 0.65,
        STEAM,
        8,
        5,
      ),
    );
  }
  return out;
}

function extras(): Mesh {
  const out: Mesh = [];
  // Chalk menu board on the +x wall with written lines.
  const menu = merge(
    bevelBox([-0.11, 0, 0.24], [0.11, 0.01, 0.42], 0.004, CHALK),
    bevelBox([-0.12, -0.002, 0.23], [0.12, 0.014, 0.245], 0.003, COUNTER),
    bevelBox([-0.12, -0.002, 0.415], [0.12, 0.014, 0.43], 0.003, COUNTER),
    bevelBox([-0.12, -0.002, 0.23], [-0.105, 0.014, 0.43], 0.003, COUNTER),
    bevelBox([0.105, -0.002, 0.23], [0.12, 0.014, 0.43], 0.003, COUNTER),
  );
  for (let i = 0; i < 5; i++) {
    const z = 0.39 - i * 0.03;
    const w = i === 0 ? 0.12 : 0.07 + ((i * 37) % 5) * 0.006;
    menu.push(
      ...bevelBox([-0.085, 0.01, z - 0.004], [-0.085 + w, 0.013, z + 0.004], 0, CHALK_LINE),
    );
    if (i > 0)
      menu.push(...bevelBox([0.05, 0.01, z - 0.004], [0.085, 0.013, z + 0.004], 0, CHALK_LINE));
  }
  out.push(
    ...faceTo(menu, '+x').map((t) => ({
      ...t,
      v: t.v.map(
        (p) => [p[0] + BODY.x1 + 0.004, p[1] - 0.06, p[2]] as Vec3,
      ) as unknown as typeof t.v,
    })),
  );
  // Gas bottle chained to the -x back corner.
  const gx = -0.4;
  const gy = -0.24;
  out.push(
    ...lathe(
      [
        [0.0, 0.025],
        [0.032, 0.027],
        [0.037, 0.045],
        [0.037, 0.165],
        [0.029, 0.185],
        [0.012, 0.192],
      ],
      GAS,
      { cx: gx, cy: gy, segments: 14, crease: 50 },
    ),
    ...lathe(
      [
        [0.01, 0.19],
        [0.01, 0.21],
        [0.017, 0.214],
        [0.0, 0.22],
      ],
      BRASS,
      { cx: gx, cy: gy, segments: 8 },
    ),
    ...tube(
      [
        [gx, gy, 0.205],
        [gx + 0.03, gy, 0.24],
        [BODY.x0, gy + 0.02, 0.27],
      ],
      0.005,
      plain([40, 40, 42], 'paint', 340),
      { sides: 4 },
    ),
  );
  // Lantern over the hatch.
  out.push(...carriageLantern([0, BODY.y1 + 0.045, 0.37], 0.045, IRON, BULB, 0.9));
  return out;
}

/** Detailed food stall; `frame` 0..3 animates the steam and chases the sign bulbs. */
function buildFoodStallModel(frame: number): Mesh {
  const mesh = merge(
    bevelBox([-0.44, -0.4, 0], [0.44, 0.44, 0.025], 0.008, PAD),
    body(),
    counter(),
    awning(),
    roof(frame),
    ventAndSteam(frame),
    extras(),
  );
  return finish(part(mesh), { cell: 0.02, maxEdge: 0.08, reach: 0.3 });
}

/** Memoised per frame and bake setting (see `memoModel`). */
export function foodStallModel(frame: number): Mesh {
  return memoModel(`foodStallModel:${frame}`, () => buildFoodStallModel(frame));
}
