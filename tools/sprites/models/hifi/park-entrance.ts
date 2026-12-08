/**
 * Park entrance gate, one tile, guests pass through along y. Modelled on Victorian and Edwardian
 * amusement-park and pleasure-garden gate lodges: two brick ticket lodges on ashlar plinths with
 * long-and-short stone quoins, a string course and a moulded cornice, arched ticket windows with
 * brass grilles and a deal counter, verdigris copper hip roofs with ball finials; between them a
 * round stone arch of dressed voussoirs and a keystone in a brick spandrel, a raised-letter name
 * board, a balustraded parapet and a clock cupola with a copper ogee cap; wrought-iron gates
 * standing open against the jambs, carriage lanterns and a stone-sett floor.
 */
import { rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bevelBox, block, ellipsoid, lathe, merge, rod, TAU, torus, tube } from './geom';
import { bolt, finish, part, memoModel } from './kit';
import { carriageLantern, faceTo, hipRoof, lettering, windowUnit } from './building';
import { brass, glass, lamp, masonry, metal, paint, plain, shingles, wood } from './textures';

const BRICK = masonry([150, 74, 56], {
  course: 0.048,
  length: 0.11,
  mortar: [158, 144, 124],
  variation: 0.12,
  rough: 0.04,
  damp: 0.12,
  seed: 401,
});
const ASHLAR = masonry([196, 186, 162], {
  course: 0.06,
  length: 0.12,
  mortar: [150, 142, 126],
  variation: 0.08,
  rough: 0.08,
  seed: 402,
});
const PLINTH = masonry([170, 162, 144], {
  course: 0.035,
  length: 0.09,
  mortar: [120, 114, 102],
  variation: 0.12,
  rough: 0.12,
  damp: 0.6,
  seed: 403,
});
const SETTS = masonry([128, 124, 116], {
  course: 0.045,
  length: 0.06,
  mortar: [92, 88, 82],
  variation: 0.2,
  rough: 0.12,
  seed: 404,
});
const COPPER = shingles([96, 140, 120], {
  row: 0.024,
  width: 0.032,
  variation: 0.14,
  scallop: true,
  seed: 405,
});
const COPPER_TRIM = metal([84, 128, 110], { seed: 406 });
const IRON = paint([40, 42, 46], {
  seed: 407,
  wear: 0.05,
  under: [110, 76, 54],
  grime: 0.1,
  finish: 'metal',
});
const BRASS = brass();
const GLASS = glass([70, 88, 104]);
const BULB = lamp([255, 224, 150]);
const SIGN = paint([44, 62, 52], { seed: 408, wear: 0.03 });
const LETTER = brass([214, 176, 92], 409);
const COUNTER = wood([132, 92, 60], { board: 0.03, seed: 410 });
const CLOCK_FACE = plain([236, 228, 206], 'paint', 411);
const HAND = plain([30, 30, 34], 'metal', 412);

const SPRING_Z = 0.44;
const ARCH_R = 0.19;
const ARCH_OUT = 0.26;
const ARCH_Y = 0.15;
const PIER_X = 0.27;
const TOP_Z = 0.86;

/** Long-and-short stone quoins up a vertical corner at (x, y), stepping into the wall. */
function quoins(x: number, y: number, sx: number, sy: number, z0: number, z1: number): Mesh {
  const out: Mesh = [];
  const h = 0.05;
  for (let i = 0, z = z0; z + h <= z1 + 1e-6; i++, z += h) {
    const long = i % 2 === 0;
    const lx = long ? 0.07 : 0.04;
    const ly = long ? 0.04 : 0.07;
    out.push(
      ...bevelBox(
        [Math.min(x, x - sx * lx) - 0.004, Math.min(y, y - sy * ly) - 0.004, z + 0.003],
        [Math.max(x, x - sx * lx) + 0.004, Math.max(y, y - sy * ly) + 0.004, z + h - 0.003],
        0.006,
        ASHLAR,
      ),
    );
  }
  return out;
}

function lodge(side: number): Mesh {
  const out: Mesh = [];
  const xi = side * PIER_X;
  const xo = side * 0.46;
  const x0 = Math.min(xi, xo);
  const x1 = Math.max(xi, xo);
  const y0 = -0.24;
  const y1 = 0.24;
  const cx = (x0 + x1) / 2;
  out.push(...bevelBox([x0 - 0.02, y0 - 0.02, 0], [x1 + 0.02, y1 + 0.02, 0.1], 0.01, PLINTH));
  out.push(...bevelBox([x0, y0, 0.1], [x1, y1, 0.58], 0.004, BRICK));
  // Quoins at the four corners, string course and cornice.
  for (const [qx, sx] of [
    [x0, -1],
    [x1, 1],
  ] as const)
    for (const [qy, sy] of [
      [y0, -1],
      [y1, 1],
    ] as const)
      out.push(...quoins(qx, qy, sx, sy, 0.1, 0.58));
  out.push(
    ...bevelBox([x0 - 0.012, y0 - 0.012, 0.36], [x1 + 0.012, y1 + 0.012, 0.385], 0.006, ASHLAR),
  );
  out.push(
    ...bevelBox([x0 - 0.016, y0 - 0.016, 0.575], [x1 + 0.016, y1 + 0.016, 0.6], 0.006, ASHLAR),
  );
  out.push(...bevelBox([x0 - 0.03, y0 - 0.03, 0.6], [x1 + 0.03, y1 + 0.03, 0.625], 0.01, ASHLAR));
  // Ticket windows on both approach faces: arched sash, brass grille, counter.
  for (const fy of [1, -1]) {
    const win = merge(
      windowUnit(0.1, 0.12, 0.23, { frame: IRON, glass: GLASS, cols: 2, rows: 1, arched: true }),
      bevelBox([-0.07, -0.004, 0.15], [0.07, 0.05, 0.165], 0.004, COUNTER),
      bevelBox([-0.065, -0.012, 0.135], [0.065, 0.006, 0.152], 0.004, ASHLAR),
    );
    for (let k = 0; k < 6; k++) {
      const x = -0.045 + k * 0.018;
      win.push(
        ...rod(
          [x, 0.012, 0.17],
          [x, 0.012, 0.29 + Math.cos((x / 0.05) * 1.2) * 0.03],
          0.003,
          BRASS,
          4,
        ),
      );
    }
    win.push(
      ...tube(
        [
          [-0.05, 0.012, 0.2],
          [0.05, 0.012, 0.2],
        ],
        0.003,
        BRASS,
        { sides: 4 },
      ),
    );
    const placed = faceTo(win, fy > 0 ? '+y' : '-y');
    out.push(...translateMesh(placed, cx, fy * y1, 0));
  }
  // Round window on the outer wall.
  const oculus = merge(
    torus([0, 0.008, 0.46], [1, 0, 0], [0, 0, 1], 0.05, 0.012, ASHLAR, 16, 5),
    lathe(
      [
        [0.042, 0],
        [0.042, 0.004],
      ],
      GLASS,
      { segments: 14 },
    ).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], -p[2], p[1] + 0.46] as Vec3) as unknown as typeof t.v,
    })),
  );
  out.push(...translateMesh(faceTo(oculus, side > 0 ? '+x' : '-x'), side > 0 ? x1 : x0, 0, 0));
  // Copper hip roof, ridge roll and ball finial.
  out.push(
    ...hipRoof(
      x0 - 0.045,
      x1 + 0.045,
      y0 - 0.045,
      y1 + 0.045,
      0.62,
      0.84,
      0.12,
      COPPER,
      COPPER_TRIM,
      0.016,
    ),
  );
  out.push(
    ...tube(
      [
        [cx, -0.06, 0.84],
        [cx, 0.06, 0.84],
      ],
      0.01,
      COPPER_TRIM,
      { sides: 6 },
    ),
  );
  for (const fy of [-0.06, 0.06]) {
    out.push(
      ...lathe(
        [
          [0.012, 0.835],
          [0.01, 0.86],
          [0.0, 0.9],
        ],
        COPPER_TRIM,
        { cx, cy: fy, segments: 8 },
      ),
      ...ellipsoid([cx, fy, 0.9], 0.016, 0.016, 0.016, BRASS, 8, 5),
      ...rod([cx, fy, 0.915], [cx, fy, 0.95], 0.003, BRASS, 4),
    );
  }
  // Lanterns flanking the arch on both faces.
  for (const fy of [1, -1]) {
    const lantern = carriageLantern([side * 0.31, 0.3, 0.42], 0.055, IRON, BULB, 1.1);
    out.push(...(fy > 0 ? lantern : rotateZ(lantern, Math.PI)));
  }
  return out;
}

/** One dressed voussoir wedge between angles a0..a1 (0 = springing on the +x side). */
function voussoir(a0: number, a1: number, rIn: number, rOut: number, y: number): Mesh {
  const p = (a: number, r: number, yy: number): Vec3 => [
    Math.cos(a) * r,
    yy,
    SPRING_Z + Math.sin(a) * r,
  ];
  const g = 0.003;
  const b0 = a0 + g;
  const b1 = a1 - g;
  const f = [p(b0, rIn, y), p(b1, rIn, y), p(b1, rOut, y), p(b0, rOut, y)];
  const k = [p(b0, rIn, -y), p(b1, rIn, -y), p(b1, rOut, -y), p(b0, rOut, -y)];
  const out: Mesh = [];
  const q = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): void => {
    out.push({ v: [a, b, c], material: ASHLAR }, { v: [a, c, d], material: ASHLAR });
  };
  q(f[0]!, f[1]!, f[2]!, f[3]!);
  q(k[0]!, k[1]!, k[2]!, k[3]!);
  q(f[0]!, f[1]!, k[1]!, k[0]!);
  q(f[3]!, f[2]!, k[2]!, k[3]!);
  q(f[0]!, f[3]!, k[3]!, k[0]!);
  q(f[1]!, f[2]!, k[2]!, k[1]!);
  return out;
}

function archway(): Mesh {
  const out: Mesh = [];
  // Ashlar jambs from the floor to the springing.
  for (const s of [-1, 1]) {
    out.push(
      ...bevelBox(
        [Math.min(s * ARCH_R, s * PIER_X), -ARCH_Y, 0.02],
        [Math.max(s * ARCH_R, s * PIER_X), ARCH_Y, SPRING_Z],
        0.006,
        ASHLAR,
      ),
    );
    out.push(
      ...bevelBox(
        [Math.min(s * (ARCH_R - 0.01), s * (PIER_X + 0.005)), -ARCH_Y - 0.012, SPRING_Z - 0.03],
        [Math.max(s * (ARCH_R - 0.01), s * (PIER_X + 0.005)), ARCH_Y + 0.012, SPRING_Z],
        0.006,
        ASHLAR,
      ),
    );
  }
  // Voussoirs (eleven, the middle one a taller keystone).
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    const key = i === (n - 1) / 2;
    out.push(
      ...voussoir(a0, a1, ARCH_R, key ? ARCH_OUT + 0.04 : ARCH_OUT, ARCH_Y + (key ? 0.012 : 0.006)),
    );
  }
  // Brick spandrel: fill between the extrados and the rectangle up to TOP_Z on both faces.
  const segs = 22;
  for (const y of [ARCH_Y, -ARCH_Y]) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI;
      const a1 = ((i + 1) / segs) * Math.PI;
      const e = (a: number): Vec3 => [Math.cos(a) * ARCH_OUT, y, SPRING_Z + Math.sin(a) * ARCH_OUT];
      const rect = (a: number): Vec3 => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const tx = Math.abs(c) > 1e-6 ? PIER_X / Math.abs(c) : Infinity;
        const tz = s > 1e-6 ? (TOP_Z - SPRING_Z) / s : Infinity;
        const t = Math.min(tx, tz);
        return [c * t, y, SPRING_Z + s * t];
      };
      out.push(
        { v: [e(a0), rect(a0), rect(a1)], material: BRICK },
        { v: [e(a0), rect(a1), e(a1)], material: BRICK },
      );
      // Corner wedges where the rectangle turns.
      const r0 = rect(a0);
      const r1 = rect(a1);
      if (Math.abs(r0[0]) > PIER_X - 1e-6 !== Math.abs(r1[0]) > PIER_X - 1e-6) {
        const corner: Vec3 = [Math.sign(r0[0] + r1[0]) * PIER_X, y, TOP_Z];
        out.push({ v: [r0, corner, r1], material: BRICK });
      }
    }
  }
  // Name board, cornice and balustraded parapet.
  const zMid = 0.8;
  for (const fy of [1, -1]) {
    const board = merge(
      bevelBox([-0.26, 0, zMid - 0.085], [0.26, 0.016, zMid + 0.085], 0.008, SIGN),
      bevelBox([-0.27, -0.002, zMid - 0.095], [0.27, 0.012, zMid + 0.095], 0.004, BRASS),
      lettering('PARK', zMid, 0.031, 0.01, LETTER).map((t) => ({
        ...t,
        v: t.v.map((p) => [p[0], p[1] + 0.014, p[2]] as Vec3) as unknown as typeof t.v,
      })),
      bolt([-0.245, 0.016, zMid + 0.06], BRASS, 0.006, 'y'),
      bolt([0.245, 0.016, zMid + 0.06], BRASS, 0.006, 'y'),
      bolt([-0.245, 0.016, zMid - 0.06], BRASS, 0.006, 'y'),
      bolt([0.245, 0.016, zMid - 0.06], BRASS, 0.006, 'y'),
    );
    out.push(...translateMesh(faceTo(board, fy > 0 ? '+y' : '-y'), 0, fy * (ARCH_Y + 0.002), 0));
  }
  out.push(
    ...bevelBox(
      [-PIER_X - 0.01, -ARCH_Y - 0.01, TOP_Z],
      [PIER_X + 0.01, ARCH_Y + 0.01, TOP_Z + 0.025],
      0.006,
      ASHLAR,
    ),
  );
  out.push(
    ...bevelBox(
      [-PIER_X - 0.025, -ARCH_Y - 0.025, TOP_Z + 0.025],
      [PIER_X + 0.025, ARCH_Y + 0.025, TOP_Z + 0.045],
      0.008,
      ASHLAR,
    ),
  );
  for (const fy of [1, -1]) {
    const y = fy * (ARCH_Y + 0.005);
    for (let i = 0; i < 9; i++) {
      const x = -0.24 + i * 0.06;
      if (Math.abs(x) < 0.11) continue;
      out.push(
        ...lathe(
          [
            [0.012, TOP_Z + 0.045],
            [0.008, TOP_Z + 0.055],
            [0.013, TOP_Z + 0.075],
            [0.007, TOP_Z + 0.09],
            [0.01, TOP_Z + 0.095],
          ],
          ASHLAR,
          { cx: x, cy: y, segments: 8 },
        ),
      );
    }
    out.push(
      ...bevelBox(
        [-PIER_X, y - 0.02, TOP_Z + 0.095],
        [PIER_X, y + 0.02, TOP_Z + 0.11],
        0.005,
        ASHLAR,
      ),
    );
  }
  return out;
}

function clockFace(fy: number): Mesh {
  const z = 1.03;
  const face = merge(
    torus([0, 0.006, z], [1, 0, 0], [0, 0, 1], 0.052, 0.008, BRASS, 20, 5),
    lathe(
      [
        [0.05, 0],
        [0.05, 0.004],
      ],
      CLOCK_FACE,
      { segments: 20 },
    ).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[2], p[1] + z] as Vec3) as unknown as typeof t.v,
    })),
  );
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * TAU;
    face.push(
      ...bevelBox(
        [Math.cos(a) * 0.04 - 0.003, 0.004, z + Math.sin(a) * 0.04 - 0.003],
        [Math.cos(a) * 0.04 + 0.003, 0.007, z + Math.sin(a) * 0.04 + 0.003],
        0,
        HAND,
      ),
    );
  }
  face.push(...rod([0, 0.008, z], [-0.018, 0.008, z + 0.024], 0.004, HAND, 4));
  face.push(...rod([0, 0.008, z], [0.032, 0.008, z + 0.012], 0.003, HAND, 4));
  return translateMesh(faceTo(face, fy > 0 ? '+y' : '-y'), 0, fy * 0.09, 0);
}

function cupola(): Mesh {
  const out: Mesh = [];
  const z0 = TOP_Z + 0.045;
  out.push(...block(0, 0, z0, 0.2, 0.18, 1.1, 0.006, ASHLAR));
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      out.push(...block(sx * 0.095, sy * 0.085, z0, 0.03, 0.03, 1.1, 0.005, ASHLAR));
  out.push(...block(0, 0, 1.1, 0.23, 0.21, 1.12, 0.006, ASHLAR));
  out.push(...clockFace(1), ...clockFace(-1));
  // Copper ogee cap, ribs and a gilt finial with a weathervane arrow.
  const ogee: Array<readonly [number, number]> = [
    [0.125, 1.12],
    [0.12, 1.135],
    [0.09, 1.16],
    [0.05, 1.18],
    [0.03, 1.2],
    [0.026, 1.22],
    [0.0, 1.235],
  ];
  out.push(...lathe(ogee, COPPER, { segments: 4, phase: Math.PI / 4, crease: 89 }));
  out.push(
    ...lathe(
      [
        [0.008, 1.23],
        [0.006, 1.26],
      ],
      BRASS,
      { segments: 6 },
    ),
    ...ellipsoid([0, 0, 1.262], 0.012, 0.012, 0.012, BRASS, 6, 4),
  );
  out.push(
    ...rod([-0.035, 0, 1.28], [0.04, 0, 1.28], 0.003, BRASS, 4),
    ...rod([0, 0, 1.262], [0, 0, 1.29], 0.003, BRASS, 4),
  );
  return out;
}

/** One open wrought-iron gate leaf hinged at x = hx, folded back against the jamb. */
function gateLeaf(side: number): Mesh {
  const out: Mesh = [];
  const hx = side * (ARCH_R - 0.012);
  const len = 0.17;
  const y0 = -0.13;
  const pt = (t: number, z: number): Vec3 => [hx, y0 + t * len, z];
  out.push(...rod(pt(0, 0.02), pt(0, 0.4), 0.007, IRON, 6));
  out.push(...rod(pt(1, 0.02), pt(1, 0.38), 0.006, IRON, 6));
  for (const z of [0.06, 0.3, 0.36]) out.push(...rod(pt(0, z), pt(1, z), 0.005, IRON, 4));
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    const top = 0.36 + Math.sin(t * Math.PI) * 0.04;
    out.push(...rod(pt(t, 0.06), pt(t, top), 0.0032, IRON, 4));
    out.push(
      ...lathe(
        [
          [0.006, top],
          [0.0, top + 0.016],
        ],
        BRASS,
        { cx: hx, cy: y0 + t * len, segments: 4 },
      ),
    );
  }
  // Scroll in the top panel.
  const scroll: Vec3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * TAU * 0.9;
    const r = 0.025 * (1 - i / 16);
    scroll.push([hx, y0 + len / 2 + Math.cos(a) * r, 0.33 + Math.sin(a) * r * 0.9]);
  }
  out.push(...tube(scroll, 0.003, IRON, { sides: 4 }));
  return out;
}

/** Detailed park entrance gate; `frame` selects lit (even) or unlit lanterns. */
function buildParkEntranceModel(frame: number): Mesh {
  void frame;
  const mesh = merge(
    bevelBox([-ARCH_R, -0.3, 0], [ARCH_R, 0.3, 0.02], 0.004, SETTS),
    lodge(-1),
    lodge(1),
    archway(),
    cupola(),
    gateLeaf(-1),
    gateLeaf(1),
  );
  return finish(part(mesh), { cell: 0.022, maxEdge: 0.09, reach: 0.32 });
}

export type { Material };

/** Memoised per frame and bake setting (see `memoModel`). */
export function parkEntranceModel(frame: number): Mesh {
  return memoModel(`parkEntranceModel:${frame}`, () => buildParkEntranceModel(frame));
}
