/**
 * Merry-go-round, 3 x 3 footprint. Modelled on Edwardian park carousels of the Dentzel, Carmel
 * and Savage type: a stepped round platform with a painted skirting board and brass nosing, an
 * outer row of carved galloping "jumper" horses on twisted brass poles (arched necks, carved
 * manes and horsehair tails, tooled saddles with cantle and pommel, bridles and breast collars),
 * an inner row of standers and two chariot benches, a mirrored centre column, a fluted rounding
 * board with framed oval mirrors and bulbs over a scalloped valance, and a striped canvas canopy
 * with a gilt crown and finial.
 */
import { mapMesh, material, rotateY, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';
import { ellipsoid, extrude, lathe, merge, rod, TAU, torus, tube } from './geom';
import { bulb, finish, part } from './kit';
import {
  brass,
  canvas,
  concrete,
  glass,
  lamp,
  paint,
  plain,
  rubber,
  tone,
  vnoise,
} from './textures';
import type { Rgb } from './textures';

export const CAROUSEL_DECK = 0.135;
export const CAROUSEL_HORSE_RADIUS = 1.07;
export const CAROUSEL_HORSES = 12;
const BOARD_LOW = 0.78;
const BOARD_HIGH = 1.02;
const POLE_TOP = 0.82;
/** Horses are carved at 1.2x the base sculpt so they read against the deck. */
const HORSE_SCALE = 1.2;
const SADDLE_Z = 0.22 * HORSE_SCALE;
const INNER_RADIUS = 0.68;

const CREAM: Rgb = [224, 212, 186];
const OXBLOOD: Rgb = [128, 50, 46];
const TEAL: Rgb = [58, 100, 98];

const GILT = brass([204, 164, 84], 5);
const BRASS = brass([196, 156, 76], 6);
const STEP = concrete([158, 152, 140], { joint: 0.6 });
/** Radial deck boards: wedge planks laid from the centre out, with staggered butt joints. */
const DECK = material(ramp('wood'), {
  finish: 'wood',
  objectSpace: true,
  rgbShader: (p) => {
    const r = Math.hypot(p[0], p[1]);
    const a = (Math.atan2(p[1], p[0]) + Math.PI) / TAU;
    const boards = 72;
    const b = a * boards;
    const row = Math.floor(b);
    const f = b - row;
    const joint = (r + (row % 3) * 0.23) / 0.46;
    const jf = joint - Math.floor(joint);
    let k = 1 + (vnoise(row, Math.floor(joint), 0, 4) - 0.5) * 0.22;
    k += (vnoise(r * 40, b * 3, row, 5) - 0.5) * 0.16;
    if (f < 0.1) k -= 0.32;
    if (jf < 0.03) k -= 0.25;
    return tone([140, 104, 72], k);
  },
});
const PANEL_RED = paint(OXBLOOD, { seed: 7, wear: 0.04, grime: 0.15, grimeHeight: 0.2 });
const PANEL_TEAL = paint(TEAL, { seed: 8, wear: 0.04, grime: 0.15, grimeHeight: 0.2 });
const PANEL_CREAM = paint(CREAM, { seed: 9, wear: 0.03, grime: 0.1 });
const MIRROR = glass([120, 140, 150], 3);
const BULB_ON = lamp([255, 228, 156]);
const BULB_OFF = plain([176, 156, 112], 'glass', 12, 'yellow');
const IRON = paint([60, 58, 60], { seed: 13, wear: 0.02 });
const HOOF = rubber([54, 46, 42]);
const CANVAS_CREAM = canvas(() => CREAM, 14);
const CANVAS_RED = canvas(() => OXBLOOD, 15);
const JEWEL_RED = plain([150, 40, 52], 'glass', 16, 'red');
const JEWEL_BLUE = plain([56, 84, 150], 'glass', 17, 'blue');

/** Glossy painted coat; `dapple` adds the soft round spots of a dapple-grey. */
function coat(base: Rgb, seed: number, dapple = false): Material {
  return material(ramp('white'), {
    finish: 'paint',
    objectSpace: true,
    rgbShader: (p) => {
      let k = 1 + (vnoise(p[0] * 22, p[1] * 22, p[2] * 22, seed) - 0.5) * 0.06;
      if (dapple) {
        const d = vnoise(p[0] * 60, p[1] * 60, p[2] * 60, seed + 3);
        if (d > 0.62) k *= 1.12;
        else if (d < 0.3) k *= 0.9;
      }
      return tone(base, k);
    },
  });
}

interface HorseStyle {
  coat: Material;
  mane: Material;
  saddle: Material;
  blanket: Material;
  jewel: Material;
}

export const STYLES: HorseStyle[] = [
  {
    coat: coat([226, 220, 206], 21),
    mane: GILT,
    saddle: PANEL_RED,
    blanket: PANEL_TEAL,
    jewel: JEWEL_RED,
  },
  {
    coat: coat([170, 170, 168], 22, true),
    mane: coat([82, 80, 82], 23),
    saddle: PANEL_TEAL,
    blanket: PANEL_RED,
    jewel: JEWEL_BLUE,
  },
  {
    coat: coat([132, 80, 52], 24),
    mane: coat([52, 38, 32], 25),
    saddle: PANEL_CREAM,
    blanket: PANEL_TEAL,
    jewel: JEWEL_RED,
  },
  {
    coat: coat([62, 58, 60], 26),
    mane: GILT,
    saddle: PANEL_RED,
    blanket: PANEL_CREAM,
    jewel: JEWEL_BLUE,
  },
];

/**
 * Carved carousel horse facing +x, origin on its pole axis at hoof level; the saddle top sits at
 * z = 0.22 (before `HORSE_SCALE`) where the rider is seated. `gallop` 0..1 sweeps the jumper's legs; standers use -1.
 */
export function horse(style: HorseStyle, gallop: number): Mesh {
  const c = style.coat;
  const out: Mesh = [];
  const stander = gallop < 0;
  const g = stander ? 0 : gallop;
  // Barrel, chest and croup as overlapping smooth volumes.
  out.push(...ellipsoid([0, 0, 0.152], 0.13, 0.05, 0.056, c, 12, 7));
  out.push(...ellipsoid([0.085, 0, 0.16], 0.068, 0.052, 0.064, c, 10, 6));
  out.push(...ellipsoid([-0.09, 0, 0.158], 0.07, 0.056, 0.06, c, 10, 6));
  // Arched neck rising forward to a proudly carried head.
  const neck: Vec3[] = [
    [0.1, 0, 0.18],
    [0.145, 0, 0.235],
    [0.17, 0, 0.29],
    [0.185, 0, 0.325],
  ];
  out.push(...tube(neck, (i) => [0.044, 0.038, 0.031, 0.027][i]!, c, { sides: 10 }));
  const head = translateMesh(
    rotateY(
      merge(
        ellipsoid([0, 0, 0], 0.052, 0.027, 0.03, c, 12, 7),
        ellipsoid([0.045, 0, -0.008], 0.03, 0.022, 0.022, c, 10, 6),
        // Nostril and eye recesses.
        ellipsoid([0.07, 0.012, -0.004], 0.006, 0.006, 0.006, IRON, 5, 3),
        ellipsoid([0.07, -0.012, -0.004], 0.006, 0.006, 0.006, IRON, 5, 3),
        ellipsoid([0.005, 0.024, 0.01], 0.007, 0.005, 0.007, IRON, 5, 3),
        ellipsoid([0.005, -0.024, 0.01], 0.007, 0.005, 0.007, IRON, 5, 3),
      ),
      0.55,
      0,
      0,
    ),
    0.215,
    0,
    0.33,
  );
  out.push(...head);
  // Ears.
  for (const s of [-1, 1])
    out.push(
      ...lathe(
        [
          [0.008, 0],
          [0.006, 0.014],
          [0, 0.026],
        ],
        c,
        { cx: 0.19, cy: s * 0.013, segments: 5, capTop: false },
      ).map((t) => ({
        ...t,
        v: t.v.map((p) => [p[0], p[1], p[2] + 0.35] as Vec3) as unknown as typeof t.v,
      })),
    );
  // Carved mane: a row of flowing locks along the crest, plus a forelock.
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const p = neck[0]!;
    const q = neck[3]!;
    const x = p[0] + (q[0] - p[0]) * t - 0.018;
    const z = p[2] + (q[2] - p[2]) * t + 0.03;
    for (const s of [-1, 1])
      out.push(...ellipsoid([x, s * 0.014, z], 0.026, 0.013, 0.028 - t * 0.006, style.mane, 6, 4));
  }
  out.push(...ellipsoid([0.205, 0, 0.362], 0.016, 0.012, 0.01, style.mane, 6, 4));
  // Legs: jumpers gallop (forelegs tucked, hind legs reaching back); standers plant three hooves.
  for (const s of [-1, 1]) {
    const y = s * 0.03;
    const lift = stander ? 0 : 0.03 + 0.03 * Math.sin(g * TAU + (s > 0 ? 0 : 1.2));
    const front: Vec3[] = stander
      ? [
          [0.1, y, 0.13],
          [0.11, y, 0.075],
          [s > 0 ? 0.17 : 0.11, y, s > 0 ? 0.07 : 0.025],
          [s > 0 ? 0.2 : 0.112, y, s > 0 ? 0.04 : 0.006],
        ]
      : [
          [0.1, y, 0.13],
          [0.16, y, 0.09 + lift],
          [0.13, y, 0.045 + lift],
          [0.15, y, 0.02 + lift],
        ];
    const hind: Vec3[] = stander
      ? [
          [-0.1, y, 0.13],
          [-0.13, y, 0.08],
          [-0.11, y, 0.03],
          [-0.112, y, 0.006],
        ]
      : [
          [-0.1, y, 0.13],
          [-0.16, y, 0.09 + lift * 0.5],
          [-0.2, y, 0.05 + lift * 0.4],
          [-0.24, y, 0.03 + lift * 0.4],
        ];
    out.push(...tube(front, (i) => [0.022, 0.016, 0.012, 0.011][i]!, c, { sides: 7 }));
    out.push(...tube(hind, (i) => [0.026, 0.017, 0.012, 0.011][i]!, c, { sides: 7 }));
    for (const leg of [front, hind]) {
      const h = leg[3]!;
      out.push(...ellipsoid([h[0], h[1], h[2] - 0.004], 0.014, 0.013, 0.01, HOOF, 6, 4));
    }
  }
  // Horsehair tail sweeping down and back.
  out.push(
    ...tube(
      [
        [-0.15, 0, 0.18],
        [-0.2, 0, 0.17],
        [-0.235, 0, 0.12],
        [-0.25, 0, 0.06],
      ],
      (i) => [0.016, 0.02, 0.016, 0.006][i]!,
      style.mane,
      { sides: 7 },
    ),
  );
  // Saddle blanket flaps, tooled saddle with pommel and cantle, stirrups.
  for (const s of [-1, 1]) {
    out.push(
      ...extrude(
        [
          [-0.05, 0.15],
          [-0.03, 0.135],
          [0.03, 0.135],
          [0.05, 0.15],
          [0.052, 0.2],
          [-0.055, 0.2],
        ],
        [0, s * 0.054, 0],
        [1, 0, 0],
        [0, 0, 1],
        s * -0.005,
        style.blanket,
      ),
    );
    out.push(
      ...tube(
        [
          [-0.065, s * 0.057, 0.132],
          [0.06, s * 0.057, 0.132],
        ],
        0.004,
        GILT,
        { sides: 3 },
      ),
    );
    out.push(...ellipsoid([0.01, s * 0.064, 0.108], 0.012, 0.004, 0.006, BRASS, 6, 3));
    out.push(
      ...tube(
        [
          [0.01, s * 0.06, 0.2],
          [0.01, s * 0.064, 0.117],
        ],
        0.003,
        IRON,
        { sides: 3 },
      ),
    );
  }
  out.push(...ellipsoid([0, 0, 0.205], 0.06, 0.052, 0.018, style.saddle, 12, 6));
  out.push(...ellipsoid([-0.055, 0, 0.222], 0.014, 0.04, 0.022, style.saddle, 8, 5));
  out.push(...ellipsoid([0.052, 0, 0.222], 0.012, 0.022, 0.02, style.saddle, 8, 5));
  out.push(...torus([0, 0, 0.213], [1, 0, 0], [0, 0.85, 0], 0.06, 0.004, GILT, 12, 3));
  // Breast collar with a jewelled medallion, bridle and reins.
  const collar: Vec3[] = Array.from({ length: 7 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 6) * Math.PI;
    return [0.11 + Math.cos(a) * 0.035, Math.sin(a) * 0.055, 0.18 - Math.cos(a) * 0.02] as Vec3;
  });
  out.push(...tube(collar, 0.006, GILT, { sides: 4 }));
  out.push(...ellipsoid([0.15, 0, 0.165], 0.008, 0.012, 0.012, style.jewel, 6, 4));
  out.push(...torus([0.245, 0, 0.312], [0, 1, 0], [0.3, 0, 0.95], 0.026, 0.004, GILT, 8, 3));
  return part(out).map((t) => ({
    ...t,
    v: t.v.map(
      (p) => [p[0] * HORSE_SCALE, p[1] * HORSE_SCALE, p[2] * HORSE_SCALE] as Vec3,
    ) as unknown as typeof t.v,
  }));
}

/** Twisted brass pole: a plain core with a helical rib, from `z0` to `z1` at (x, y). */
function pole(x: number, y: number, z0: number, z1: number): Mesh {
  const out: Mesh = [];
  out.push(
    ...lathe(
      [
        [0.013, z0],
        [0.013, z1],
      ],
      BRASS,
      { cx: x, cy: y, segments: 8, capTop: false },
    ),
  );
  const turns = 5;
  const steps = 20;
  const helix: Vec3[] = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const a = t * turns * TAU;
    return [x + Math.cos(a) * 0.012, y + Math.sin(a) * 0.012, z0 + (z1 - z0) * t] as Vec3;
  });
  out.push(...tube(helix, 0.005, BRASS, { sides: 3 }));
  // Ceiling rose and deck collar.
  out.push(
    ...lathe(
      [
        [0.024, z1 - 0.025],
        [0.02, z1],
      ],
      GILT,
      { cx: x, cy: y, segments: 8 },
    ),
  );
  out.push(
    ...lathe(
      [
        [0.022, z0],
        [0.016, z0 + 0.02],
      ],
      GILT,
      { cx: x, cy: y, segments: 8 },
    ),
  );
  return out;
}

/** Chariot bench (swan-sided carved bench) facing +x, origin at its centre on the deck. */
function chariot(): Mesh {
  const out: Mesh = [];
  for (const s of [-1, 1]) {
    // Carved side panel: a raised scroll at the front, a tall back.
    out.push(
      ...extrude(
        [
          [-0.1, 0],
          [0.11, 0],
          [0.13, 0.08],
          [0.09, 0.13],
          [-0.02, 0.12],
          [-0.1, 0.2],
        ],
        [0, s * 0.085, 0],
        [1, 0, 0],
        [0, 0, 1],
        s * -0.014,
        PANEL_TEAL,
        GILT,
      ),
    );
    out.push(...ellipsoid([0.1, s * 0.078, 0.12], 0.028, 0.012, 0.028, GILT, 8, 5));
  }
  out.push(
    ...extrude(
      [
        [-0.1, 0],
        [0.1, 0],
        [0.1, 0.07],
        [-0.1, 0.07],
      ],
      [0, 0.071, 0.04],
      [1, 0, 0],
      [0, -1, 0],
      0.03,
      PANEL_RED,
    ),
  );
  out.push(
    ...extrude(
      [
        [-0.075, 0.07],
        [0.075, 0.07],
        [0.075, 0.2],
        [-0.075, 0.2],
      ],
      [-0.1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      -0.02,
      PANEL_RED,
      GILT,
    ),
  );
  out.push(...ellipsoid([-0.105, 0, 0.17], 0.01, 0.03, 0.03, GILT, 6, 4));
  return part(out);
}

/** Horse bob for horse `i` in operating frame `frame` (matches `carouselSeats`). */
function bob(i: number, frame: number): number {
  return 0.03 + 0.155 * (1 + Math.sin(i * 1.9 + frame * 0.8)) * 0.5;
}

function platform(): Mesh {
  const out: Mesh = [];
  const skirtMat = (segment: number, row: number): Material => {
    if (row <= 1) return STEP;
    if (row === 2 || row === 4) return GILT;
    if (row === 5) return BRASS;
    return Math.floor(segment / 3) & 1 ? PANEL_TEAL : PANEL_RED;
  };
  out.push(
    ...lathe(
      [
        [1.44, 0],
        [1.44, 0.04],
        [1.39, 0.045],
        [1.39, 0.06],
        [1.39, 0.12],
        [1.39, 0.13],
        [1.37, 0.135],
      ],
      skirtMat,
      { segments: 48, crease: 30, capTop: false },
    ),
  );
  out.push(
    ...lathe(
      [
        [1.37, CAROUSEL_DECK],
        [0, CAROUSEL_DECK],
      ],
      DECK,
      { segments: 32 },
    ),
  );
  out.push(...torus([0, 0, CAROUSEL_DECK], [1, 0, 0], [0, 1, 0], 1.375, 0.008, BRASS, 64, 5));
  // Approach step on the entrance side.
  return part(out);
}

function centreColumn(): Mesh {
  const mat = (segment: number, row: number): Material => {
    if (row === 0 || row === 1) return PANEL_RED;
    if (row === 2 || row === 4) return GILT;
    if (row === 3) return segment & 1 ? MIRROR : PANEL_CREAM;
    return GILT;
  };
  return part(
    lathe(
      [
        [0.36, CAROUSEL_DECK],
        [0.36, 0.2],
        [0.31, 0.22],
        [0.31, 0.24],
        [0.31, 0.74],
        [0.33, 0.76],
        [0.36, POLE_TOP + 0.02],
      ],
      mat,
      { segments: 16, crease: 30 },
    ),
  );
}

function roundingBoard(): Mesh {
  const out: Mesh = [];
  const segments = 48;
  const boardMat = (segment: number, row: number): Material => {
    if (row !== 3) return GILT;
    if (segment % 4 === 0) return GILT;
    return Math.floor(segment / 4) & 1 ? PANEL_TEAL : PANEL_RED;
  };
  out.push(
    ...lathe(
      [
        [1.37, BOARD_LOW],
        [1.405, BOARD_LOW + 0.012],
        [1.405, BOARD_LOW + 0.03],
        [1.395, BOARD_LOW + 0.035],
        [1.395, BOARD_HIGH - 0.04],
        [1.41, BOARD_HIGH - 0.03],
        [1.425, BOARD_HIGH],
      ],
      boardMat,
      { segments, crease: 35, capTop: false },
    ),
  );
  // Inner face of the board and the soffit ring the sweeps rest on.
  out.push(
    ...lathe(
      [
        [1.36, BOARD_HIGH],
        [1.36, BOARD_LOW],
      ],
      PANEL_CREAM,
      { segments: 32, capTop: false },
    ),
  );
  out.push(
    ...lathe(
      [
        [1.37, BOARD_LOW],
        [0.35, POLE_TOP + 0.02],
      ],
      PANEL_CREAM,
      { segments: 32, capTop: false },
    ),
  );
  // Framed oval mirrors centred on each panel.
  for (let i = 0; i < 12; i++) {
    const a = ((i * 4 + 2) / segments) * TAU;
    const m = merge(
      ellipsoid([0, 0, 0], 0.012, 0.045, 0.034, GILT, 10, 5),
      ellipsoid([0.006, 0, 0], 0.01, 0.036, 0.026, MIRROR, 10, 5),
    );
    out.push(
      ...translateMesh(
        rotateZ(m, a),
        Math.cos(a) * 1.398,
        Math.sin(a) * 1.398,
        (BOARD_LOW + BOARD_HIGH) / 2,
      ),
    );
  }
  // Scalloped canvas valance under the board.
  const tabs = 36;
  for (let i = 0; i < tabs; i++) {
    const a = ((i + 0.5) / tabs) * TAU;
    const u: Vec3 = [-Math.sin(a), Math.cos(a), 0];
    const half = (Math.PI * 1.38) / tabs;
    const outline = Array.from({ length: 7 }, (_, k) => {
      const t = Math.PI * (k / 6);
      return [-Math.cos(t) * half, -Math.sin(t) * 0.05] as const;
    });
    out.push(
      ...extrude(
        outline,
        [Math.cos(a) * 1.383, Math.sin(a) * 1.383, BOARD_LOW],
        u,
        [0, 0, 1],
        0.006,
        i & 1 ? CANVAS_RED : CANVAS_CREAM,
      ),
    );
  }
  // Cresting: a carved gilt shield standing above the board at every panel.
  for (let i = 0; i < 12; i++) {
    const a = ((i * 4 + 2) / segments) * TAU;
    const u: Vec3 = [-Math.sin(a), Math.cos(a), 0];
    out.push(
      ...extrude(
        [
          [-0.07, 0],
          [0.07, 0],
          [0.05, 0.035],
          [0.0, 0.06],
          [-0.05, 0.035],
        ],
        [Math.cos(a) * 1.418, Math.sin(a) * 1.418, BOARD_HIGH - 0.005],
        u,
        [0, 0, 1],
        -0.008,
        GILT,
      ),
    );
    out.push(
      ...ellipsoid(
        [Math.cos(a) * 1.42, Math.sin(a) * 1.42, BOARD_HIGH + 0.024],
        0.008,
        0.018,
        0.016,
        i & 1 ? PANEL_TEAL : PANEL_RED,
        6,
        4,
      ),
    );
  }
  // Sweeps from the column to the board.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    out.push(
      ...rod(
        [Math.cos(a) * 0.36, Math.sin(a) * 0.36, POLE_TOP + 0.03],
        [Math.cos(a) * 1.36, Math.sin(a) * 1.36, BOARD_LOW + 0.01],
        0.012,
        PANEL_CREAM,
        4,
      ),
    );
  }
  return part(out);
}

function canopy(): Mesh {
  const out: Mesh = [];
  const segments = 32;
  // Canvas cone sagging between the ribs (zero sag on each rib), striped cream and oxblood.
  const sag = (p: Vec3): Vec3 => {
    const r = Math.hypot(p[0], p[1]);
    const t = Math.max(0, Math.min(1, (r - 0.27) / 1.15));
    const th = Math.atan2(p[1], p[0]);
    const w = Math.sin((th * segments) / 2) ** 2;
    return [p[0], p[1], p[2] - 0.045 * Math.sin(t * Math.PI * 0.9) * w];
  };
  out.push(
    ...mapMesh(
      lathe(
        [
          [1.425, BOARD_HIGH],
          [1.2, BOARD_HIGH + 0.07],
          [0.92, BOARD_HIGH + 0.15],
          [0.6, BOARD_HIGH + 0.235],
          [0.27, BOARD_HIGH + 0.3],
        ],
        (segment) => (Math.floor(segment / 4) & 1 ? CANVAS_RED : CANVAS_CREAM),
        { segments: segments * 4, capTop: false },
      ),
      sag,
    ),
  );
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * TAU;
    const pts: Vec3[] = (
      [
        [1.425, BOARD_HIGH + 0.006],
        [1.2, BOARD_HIGH + 0.076],
        [0.92, BOARD_HIGH + 0.156],
        [0.6, BOARD_HIGH + 0.241],
        [0.27, BOARD_HIGH + 0.306],
      ] as const
    ).map(([r, z]) => [Math.cos(a) * r!, Math.sin(a) * r!, z!] as Vec3);
    out.push(...tube(pts, 0.006, GILT, { sides: 4 }));
  }
  // Crown: painted drum with a gilt band, cupola, ball and finial with a pennant.
  out.push(
    ...lathe(
      [
        [0.29, BOARD_HIGH + 0.295],
        [0.27, BOARD_HIGH + 0.305],
        [0.27, BOARD_HIGH + 0.36],
        [0.29, BOARD_HIGH + 0.375],
        [0.24, BOARD_HIGH + 0.39],
        [0.17, BOARD_HIGH + 0.43],
        [0.08, BOARD_HIGH + 0.46],
        [0.03, BOARD_HIGH + 0.47],
      ],
      (segment, row) => (row === 1 ? (segment & 1 ? PANEL_TEAL : PANEL_RED) : GILT),
      { segments: 20, crease: 35 },
    ),
  );
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    out.push(
      ...ellipsoid(
        [Math.cos(a) * 0.273, Math.sin(a) * 0.273, BOARD_HIGH + 0.333],
        0.006,
        0.006,
        0.01,
        i & 1 ? JEWEL_RED : MIRROR,
        5,
        3,
      ),
    );
  }
  out.push(...ellipsoid([0, 0, BOARD_HIGH + 0.49], 0.022, 0.022, 0.022, GILT, 8, 5));
  out.push(...rod([0, 0, BOARD_HIGH + 0.5], [0, 0, BOARD_HIGH + 0.53], 0.004, GILT, 4));
  out.push(
    ...extrude(
      [
        [0, 0],
        [0.05, -0.012],
        [0, -0.024],
      ],
      [0.004, 0, BOARD_HIGH + 0.53],
      [1, 0, 0],
      [0, 0, 1],
      0.003,
      CANVAS_RED,
    ),
  );
  return part(out);
}

/** Chaser bulbs on the rounding board; self-lit, so they need no occlusion. */
function boardBulbs(phase: number): Mesh {
  const out: Mesh = [];
  // Bulbs along the top and bottom mouldings.
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * TAU;
    const lit = phase < 0 ? true : (i + phase) % 4 !== 0;
    out.push(
      ...bulb(
        [Math.cos(a) * 1.43, Math.sin(a) * 1.43, BOARD_HIGH - 0.014],
        0.016,
        lit ? BULB_ON : BULB_OFF,
      ),
    );
    out.push(
      ...bulb(
        [Math.cos(a) * 1.412, Math.sin(a) * 1.412, BOARD_LOW + 0.022],
        0.014,
        lit ? BULB_ON : BULB_OFF,
      ),
    );
  }
  return part(out);
}

/** Rotates about the vertical axis exactly (positions and normals), keeping vertex attributes. */
function spinZ(mesh: Mesh, angle: number, dx = 0, dy = 0, dz = 0): Mesh {
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  const rot = (p: Vec3): Vec3 => [p[0] * c - p[1] * sn + dx, p[0] * sn + p[1] * c + dy, p[2] + dz];
  const rotN = (p: Vec3): Vec3 => [p[0] * c - p[1] * sn, p[0] * sn + p[1] * c, p[2]];
  return mesh.map((t) => ({
    ...t,
    v: [rot(t.v[0]), rot(t.v[1]), rot(t.v[2])],
    ...(t.n ? { n: [rotN(t.n[0]), rotN(t.n[1]), rotN(t.n[2])] as const } : {}),
  }));
}

let structureCache: Mesh | undefined;

/** Platform, column, rounding board, canopy, chariots and poles, occlusion baked once. */
function structure(): Mesh {
  if (structureCache) return structureCache;
  const mesh: Mesh = merge(platform(), centreColumn(), roundingBoard(), canopy());
  for (let i = 0; i < CAROUSEL_HORSES; i++) {
    const a = (i / CAROUSEL_HORSES) * TAU;
    mesh.push(
      ...pole(
        Math.cos(a) * CAROUSEL_HORSE_RADIUS,
        Math.sin(a) * CAROUSEL_HORSE_RADIUS,
        CAROUSEL_DECK,
        POLE_TOP,
      ),
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + TAU / 12;
    const x = Math.cos(a) * INNER_RADIUS;
    const y = Math.sin(a) * INNER_RADIUS;
    if (i % 3 === 1) mesh.push(...spinZ(chariot(), a + Math.PI / 2, x, y, CAROUSEL_DECK));
    else mesh.push(...pole(x, y, CAROUSEL_DECK, POLE_TOP));
  }
  structureCache = finish(mesh, { cell: 0.035, maxEdge: 0.22, reach: 0.32 });
  return structureCache;
}

const GALLOP_STEPS = 8;
const horseCache = new Map<string, Mesh>();

/** Baked horse of style `style` at gallop step `step` (-1 = stander). */
function bakedHorse(style: number, step: number): Mesh {
  const key = `${style}:${step}`;
  let mesh = horseCache.get(key);
  if (!mesh) {
    mesh = finish(horse(STYLES[style]!, step < 0 ? -1 : step / GALLOP_STEPS), {
      cell: 0.02,
      maxEdge: 0.1,
      reach: 0.18,
    });
    horseCache.set(key, mesh);
  }
  return mesh;
}

/** The rotating carousel for operating frame `frame` (negative = idle). */
export function carouselModel(frame: number): Mesh {
  const f = Math.max(frame, 0);
  const turn = (f * Math.PI) / 24;
  const mesh: Mesh = spinZ(merge(structure(), boardBulbs(frame < 0 ? -1 : f)), turn);
  // Horses are placed straight into the turned frame.
  const place = (horseMesh: Mesh, a: number, r: number, z: number): void => {
    const t = a + turn;
    for (const tri of spinZ(horseMesh, t + Math.PI / 2, Math.cos(t) * r, Math.sin(t) * r, z))
      mesh.push(tri);
  };
  // Outer jumpers.
  for (let i = 0; i < CAROUSEL_HORSES; i++) {
    const step = Math.round(((i * 0.37 + f * 0.125) % 1) * GALLOP_STEPS) % GALLOP_STEPS;
    place(
      bakedHorse(i % STYLES.length, step),
      (i / CAROUSEL_HORSES) * TAU,
      CAROUSEL_HORSE_RADIUS,
      CAROUSEL_DECK + 0.03 + bob(i, f),
    );
  }
  // Inner row of standers between the chariots.
  for (let i = 0; i < 6; i++) {
    if (i % 3 === 1) continue;
    place(
      bakedHorse((i + 1) % STYLES.length, -1),
      (i / 6) * TAU + TAU / 12,
      INNER_RADIUS,
      CAROUSEL_DECK + 0.02,
    );
  }
  return mesh;
}

/** Rider positions for operating frame `frame`, on the outer horses' saddles. */
export function carouselSeats(frame: number): Vec3[] {
  const turn = (frame * Math.PI) / 24;
  return Array.from({ length: CAROUSEL_HORSES }, (_, i) => {
    const angle = (i / CAROUSEL_HORSES) * TAU + turn;
    return [
      Math.cos(angle) * CAROUSEL_HORSE_RADIUS,
      Math.sin(angle) * CAROUSEL_HORSE_RADIUS,
      CAROUSEL_DECK + 0.03 + bob(i, frame) + SADDLE_Z,
    ] as Vec3;
  });
}
