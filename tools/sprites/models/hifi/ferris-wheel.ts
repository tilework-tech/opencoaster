/**
 * Ferris wheel, 1 x 4 footprint, wheel in the y-z plane. Modelled on portable fairground wheels of
 * the classic American type (twin A-frame towers of laced lattice legs, a heavy axle in pillow-block
 * bearings, two rolled rims tied by cross-members, tension-rod spokes from bolted hub flanges, and
 * free-hanging seats with a hood) and on the bulb-lined spokes of seaside pier wheels.
 */
import { rotateX, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import {
  add,
  bevelBox,
  block,
  circlePoints,
  ellipsoid,
  lathe,
  merge,
  modelDetail,
  rod,
  TAU,
  torus,
  tube,
} from './geom';
import { bolt, boltRow, bulb, finish, iBeam, part, railing, stairs, memoModel } from './kit';
import {
  brass,
  canvas,
  concrete,
  glass,
  lamp,
  metal,
  paint,
  plain,
  rubber,
  wood,
} from './textures';
import type { Rgb } from './textures';

export const WHEEL_HUB_Z = 1.92;
export const WHEEL_RADIUS = 1.54;
export const WHEEL_SEATS = 12;
const RIM_X = 0.2;
const SPOKES = 16;

const CREAM: Rgb = [214, 204, 178];
const STEEL_FRAME = paint(CREAM, {
  seed: 3,
  wear: 0.05,
  under: [120, 116, 108],
  grime: 0.35,
  grimeHeight: 0.8,
});
const TOWER = paint([196, 188, 166], {
  seed: 4,
  wear: 0.06,
  under: [110, 104, 96],
  grime: 0.4,
  grimeHeight: 0.9,
});
const LACING = paint([150, 58, 52], { seed: 5, wear: 0.04, grime: 0.2 });
const NAVY = paint([52, 70, 98], { seed: 6, wear: 0.05, under: [96, 98, 104] });
const SPOKE = paint([168, 164, 150], { seed: 16, wear: 0.03, grime: 0.15 });
const IRON = metal([88, 92, 98], { seed: 7, rust: 0.12 });
const AXLE = metal([150, 154, 160], { seed: 8 });
const BRASS = brass();
const BOLT = metal([120, 122, 126], { seed: 9 });
const PAD = concrete([164, 160, 150], { joint: 0.48 });
const DECK = wood([150, 112, 76], { board: 0.055, axis: 'x', seed: 12, weather: 0.25 });
const TREAD = wood([138, 102, 70], { board: 0.04, axis: 'x', seed: 13, weather: 0.3 });
const BOOTH = wood([120, 54, 48], {
  verticalBoards: true,
  board: 0.03,
  painted: [128, 58, 50],
  seed: 14,
});
const BOOTH_TRIM = plain([214, 204, 178]);
const WINDOW = glass();
const BULB_ON = lamp([255, 230, 160]);
const BULB_OFF = plain([168, 150, 110], 'glass', 15, 'yellow');
const RUBBER = rubber();
const SEAT_COLOURS: Rgb[] = [
  [142, 52, 46],
  [46, 92, 98],
  [196, 150, 62],
  [58, 76, 116],
];
const SEAT_PAINT = SEAT_COLOURS.map((c, i) =>
  paint(c, { seed: 20 + i, wear: 0.05, under: [150, 146, 136] }),
);
const SEAT_INNER = SEAT_COLOURS.map((c, i) =>
  plain([c[0] * 0.6, c[1] * 0.6, c[2] * 0.6], 'paint', 30 + i),
);
const HOOD = SEAT_COLOURS.map((c, i) =>
  canvas((p) => {
    const a = Math.atan2(p[1], p[0]);
    return Math.floor(((a + Math.PI) / TAU) * 12) & 1 ? CREAM : c;
  }, 40 + i),
);

/** One A-frame lattice leg: two chords with zig-zag lacing, from `foot` to `head`. */
function latticeLeg(foot: Vec3, head: Vec3, spread: number): Mesh {
  const out: Mesh = [];
  // Chords sit either side of the leg's centre line, spaced across the tower (x direction) and
  // converging at the head into the bearing block.
  const off = (t: number): Vec3 => [spread * (1 - t * 0.7), 0, 0];
  const chord = (s: number): Vec3[] =>
    [0, 0.25, 0.5, 0.75, 1].map((t) =>
      add(add(foot, [(head[0] - foot[0]) * t, (head[1] - foot[1]) * t, (head[2] - foot[2]) * t]), [
        off(t)[0] * s,
        0,
        0,
      ]),
    );
  const a = chord(-1);
  const b = chord(1);
  out.push(...tube(a, 0.026, TOWER, { sides: 8 }), ...tube(b, 0.026, TOWER, { sides: 8 }));
  const bays = 9;
  for (let i = 0; i < bays; i++) {
    const t0 = i / bays;
    const t1 = (i + 1) / bays;
    const p = (t: number, s: number): Vec3 =>
      add(add(foot, [(head[0] - foot[0]) * t, (head[1] - foot[1]) * t, (head[2] - foot[2]) * t]), [
        off(t)[0] * s,
        0,
        0,
      ]);
    out.push(...rod(p(t0, i & 1 ? 1 : -1), p(t1, i & 1 ? -1 : 1), 0.011, LACING, 4));
    out.push(...rod(p(t1, -1), p(t1, 1), 0.01, LACING, 4));
  }
  return out;
}

function tower(x: number): Mesh {
  const s = Math.sign(x);
  const head: Vec3 = [x, 0, WHEEL_HUB_Z - 0.06];
  const out: Mesh = [];
  for (const y of [-1.3, 1.3]) {
    const foot: Vec3 = [x, y, 0.1];
    out.push(...latticeLeg(foot, head, 0.075));
    // Base shoe: steel plate on a plinth with four anchor bolts.
    out.push(...block(x, y, 0.06, 0.2, 0.26, 0.1, 0.008, IRON));
    out.push(...block(x, y, 0.1, 0.12, 0.16, 0.16, 0.01, TOWER));
    for (const dx of [-0.07, 0.07])
      for (const dy of [-0.1, 0.1]) out.push(...bolt([x + dx, y + dy, 0.1], BOLT, 0.011));
  }
  // Horizontal tie between the legs and a diagonal brace in the tower plane.
  out.push(...iBeam([x, -0.86, 0.72], [x, 0.86, 0.72], 0.07, 0.05, NAVY));
  out.push(...iBeam([x, -0.48, 1.34], [x, 0.48, 1.34], 0.06, 0.045, NAVY));
  out.push(
    ...boltRow(
      [x + s * 0.03, -0.8, 0.72],
      [x + s * 0.03, 0.8, 0.72],
      6,
      BOLT,
      0.007,
      s > 0 ? 'x' : '-x',
    ),
  );
  // Pillow-block bearing at the head.
  out.push(...block(x, 0, WHEEL_HUB_Z - 0.16, 0.12, 0.24, WHEEL_HUB_Z - 0.08, 0.012, IRON));
  return out;
}

/** Lathe built around z, turned to run along x and moved to `c`. */
function alongX(mesh: Mesh, c: Vec3): Mesh {
  return translateMesh(
    mesh.map((t) => ({
      ...t,
      v: t.v.map((p) => [p[2], p[0], p[1]] as Vec3) as unknown as typeof t.v,
      ...(t.n ? { n: t.n.map((p) => [p[2], p[0], p[1]] as Vec3) as unknown as typeof t.n } : {}),
    })),
    c[0],
    c[1],
    c[2],
  );
}

function hubAndAxle(): Mesh {
  const out: Mesh = [];
  // Axle through both bearings with collars.
  out.push(
    ...alongX(
      lathe(
        [
          [0.05, -0.48],
          [0.05, 0.48],
        ],
        AXLE,
        { segments: 16, capBottom: true },
      ),
      [0, 0, WHEEL_HUB_Z],
    ),
  );
  for (const x of [-0.42, 0.42]) {
    // Bearing housing around the axle.
    out.push(
      ...alongX(
        lathe(
          [
            [0.09, -0.05],
            [0.1, -0.035],
            [0.1, 0.035],
            [0.09, 0.05],
          ],
          IRON,
          { segments: 18, capBottom: true },
        ),
        [x, 0, WHEEL_HUB_Z],
      ),
    );
    out.push(
      ...alongX(
        lathe(
          [
            [0.065, 0.05],
            [0.065, 0.075],
            [0.04, 0.085],
          ],
          BRASS,
          { segments: 16 },
        ),
        [x + Math.sign(x) * 0.0, 0, WHEEL_HUB_Z],
      ),
    );
  }
  return out;
}

/** The rotating wheel at `angle` (radians) with chase-light phase `phase` (-1 = idle). */
function wheel(angle: number, phase: number): Mesh {
  const out: Mesh = [];
  const c = (x: number): Vec3 => [x, 0, WHEEL_HUB_Z];
  const U: Vec3 = [0, 1, 0];
  const V: Vec3 = [0, 0, 1];
  const pt = (a: number, x: number, r: number): Vec3 => [
    x,
    Math.cos(a) * r,
    WHEEL_HUB_Z + Math.sin(a) * r,
  ];
  for (const x of [-RIM_X, RIM_X]) {
    // Hub flange disc with bolt circle.
    out.push(
      ...alongX(
        lathe(
          [
            [0.04, -0.025],
            [0.17, -0.02],
            [0.18, 0],
            [0.17, 0.02],
            [0.04, 0.025],
          ],
          STEEL_FRAME,
          { segments: 24 },
        ),
        c(x),
      ),
    );
    for (const p of circlePoints(c(x + Math.sign(x) * 0.022), U, V, 0.13, 10))
      out.push(...bolt(p, BOLT, 0.009, x > 0 ? 'x' : '-x'));
    // Outer rim (rolled channel) and inner lacing ring with a zig-zag truss between them.
    out.push(...torus(c(x), U, V, WHEEL_RADIUS, 0.028, STEEL_FRAME, 56, 7));
    out.push(...torus(c(x), U, V, WHEEL_RADIUS * 0.86, 0.017, STEEL_FRAME, 56, 5));
    // Real-time views keep the rims, spokes and seats and drop the fine lacing and bulbs.
    const lace = modelDetail() < 1 ? 0 : 48;
    for (let i = 0; i < lace; i++) {
      const a0 = (i / lace) * TAU;
      const a1 = ((i + 1) / lace) * TAU;
      out.push(
        ...rod(
          pt(a0, x, WHEEL_RADIUS * (i & 1 ? 0.86 : 1)),
          pt(a1, x, WHEEL_RADIUS * (i & 1 ? 1 : 0.86)),
          0.007,
          LACING,
          4,
        ),
      );
    }
    // Tension-rod spokes and a mid ring.
    for (let i = 0; i < SPOKES; i++) {
      const a = (i / SPOKES) * TAU;
      out.push(...rod(pt(a, x, 0.17), pt(a, x, WHEEL_RADIUS * 0.86), 0.012, SPOKE, 5));
    }
    out.push(...torus(c(x), U, V, 0.62, 0.012, SPOKE, 40, 5));
  }
  // Cross-ties between the rims at every seat and between seats.
  for (let i = 0; i < WHEEL_SEATS * 2; i++) {
    const a = (i / (WHEEL_SEATS * 2)) * TAU;
    out.push(
      ...rod(
        pt(a, -RIM_X, WHEEL_RADIUS),
        pt(a, RIM_X, WHEEL_RADIUS),
        i & 1 ? 0.01 : 0.016,
        i & 1 ? NAVY : AXLE,
        6,
      ),
    );
    out.push(
      ...rod(pt(a, -RIM_X, WHEEL_RADIUS * 0.86), pt(a, RIM_X, WHEEL_RADIUS * 0.86), 0.008, NAVY, 4),
    );
  }
  // Bulbs on the rim and along every second spoke.
  if (modelDetail() < 1) return rotateX(part(out), angle, 0, WHEEL_HUB_Z);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const lit = phase < 0 ? i % 2 === 0 : (i + phase) % 3 !== 0;
    for (const x of [-RIM_X - 0.036, RIM_X + 0.036])
      out.push(...bulb(pt(a, x, WHEEL_RADIUS), 0.014, lit ? BULB_ON : BULB_OFF));
  }
  for (let i = 0; i < SPOKES; i += 2) {
    const a = (i / SPOKES) * TAU;
    for (let k = 1; k <= 5; k++) {
      const r = 0.17 + ((WHEEL_RADIUS * 0.86 - 0.17) * k) / 6;
      const lit = phase < 0 || (k + phase) % 2 === 0;
      for (const x of [-RIM_X - 0.022, RIM_X + 0.022])
        out.push(...bulb(pt(a, x, r), 0.011, lit ? BULB_ON : BULB_OFF));
    }
  }
  return rotateX(part(out), angle, 0, WHEEL_HUB_Z);
}

/** One hanging seat, authored around its pivot at the origin (hangs below it). */
function seat(index: number): Mesh {
  const body = SEAT_PAINT[index % SEAT_PAINT.length]!;
  const inner = SEAT_INNER[index % SEAT_INNER.length]!;
  const hood = HOOD[index % HOOD.length]!;
  const out: Mesh = [];
  // Pivot sleeve and hanger straps.
  out.push(
    ...alongX(
      lathe(
        [
          [0.022, -0.19],
          [0.022, 0.19],
        ],
        AXLE,
        { segments: 10, capBottom: true },
      ),
      [0, 0, 0],
    ),
  );
  for (const x of [-0.15, 0.15]) {
    out.push(
      ...tube(
        [
          [x, 0, 0],
          [x, 0, -0.08],
          [x * 1.02, 0, -0.2],
        ],
        0.011,
        IRON,
        { sides: 5 },
      ),
    );
    out.push(...bolt([x + Math.sign(x) * 0.012, 0, -0.2], BOLT, 0.008, x > 0 ? 'x' : '-x'));
  }
  // Rounded tub: an oval lathe (wider across the wheel), rolled lip and inner well.
  const tubMesh = lathe(
    [
      [0.0, -0.42],
      [0.1, -0.415],
      [0.135, -0.39],
      [0.15, -0.34],
      [0.152, -0.25],
      [0.148, -0.21],
    ],
    body,
    { segments: 20, crease: 60 },
  ).map((t) => ({
    ...t,
    v: t.v.map((p) => [p[0], p[1] * 0.78, p[2]] as Vec3) as unknown as typeof t.v,
    ...(t.n
      ? { n: t.n.map((p) => [p[0], p[1] / 0.78, p[2]] as Vec3) as unknown as typeof t.n }
      : {}),
  }));
  out.push(...tubMesh);
  if (modelDetail() < 1) {
    out.push(
      ...lathe(
        [
          [0.19, -0.075],
          [0.04, -0.035],
          [0.0, -0.03],
        ],
        hood,
        { cy: -0.02, segments: 12, capTop: false },
      ),
    );
    out.push(...rod([0, -0.07, -0.3], [0, -0.07, -0.04], 0.008, IRON, 4));
    return part(out);
  }
  out.push(...torus([0, 0, -0.208], [1, 0, 0], [0, 0.78, 0], 0.148, 0.009, BRASS, 24, 5));
  out.push(...bevelBox([-0.12, -0.085, -0.34], [0.12, 0.085, -0.335], 0.003, inner));
  // Bench and backrest (riders sit facing +y).
  out.push(...block(0, -0.02, -0.33, 0.24, 0.07, -0.3, 0.006, inner));
  out.push(...block(0, -0.075, -0.33, 0.24, 0.02, -0.19, 0.006, body));
  out.push(...rod([-0.12, 0.08, -0.25], [0.12, 0.08, -0.25], 0.008, AXLE, 6));
  // Hood: a shallow striped umbrella on a central mast just under the pivot.
  out.push(...rod([0, -0.07, -0.33], [0, -0.07, -0.04], 0.007, IRON, 5));
  out.push(
    ...lathe(
      [
        [0.19, -0.075],
        [0.13, -0.052],
        [0.04, -0.035],
        [0.0, -0.03],
      ],
      hood,
      { cx: 0, cy: -0.02, segments: 24, capTop: false },
    ),
  );
  out.push(...torus([0, -0.02, -0.075], [1, 0, 0], [0, 1, 0], 0.19, 0.006, BRASS, 24, 4));
  out.push(...ellipsoid([0, -0.02, -0.022], 0.012, 0.012, 0.014, BRASS, 6, 4));
  // Rubber bump stops on the tub sides.
  for (const x of [-0.152, 0.152])
    out.push(...ellipsoid([x, 0, -0.3], 0.012, 0.03, 0.02, RUBBER, 6, 4));
  return part(out);
}

function seats(angle: number): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < WHEEL_SEATS; i++) {
    const a = angle + (i / WHEEL_SEATS) * TAU;
    out.push(
      ...translateMesh(
        seat(i),
        0,
        Math.cos(a) * WHEEL_RADIUS,
        WHEEL_HUB_Z + Math.sin(a) * WHEEL_RADIUS,
      ),
    );
  }
  return out;
}

function base(phase: number): Mesh {
  const out: Mesh = [];
  // Concrete pad and steel skirt.
  out.push(...bevelBox([-0.48, -1.7, 0], [0.48, 1.84, 0.06], 0.012, PAD));
  // Boarding platform at the +y end: steel joists, plank deck, stairs and handrails.
  out.push(...iBeam([-0.36, 0.95, 0.1], [-0.36, 1.78, 0.1], 0.06, 0.04, NAVY));
  out.push(...iBeam([0.36, 0.95, 0.1], [0.36, 1.78, 0.1], 0.06, 0.04, NAVY));
  out.push(...bevelBox([-0.42, 0.92, 0.13], [0.42, 1.8, 0.16], 0.005, DECK));
  out.push(...stairs([-0.16, 1.8, 0.06], [0, 1, 0], 0.26, 0.0001, 0.1, 1, TREAD, NAVY));
  out.push(
    ...railing(
      [
        [-0.42, 0.92, 0.16],
        [-0.42, 1.8, 0.16],
      ],
      0.16,
      NAVY,
    ),
  );
  out.push(
    ...railing(
      [
        [0.42, 0.92, 0.16],
        [0.42, 1.8, 0.16],
      ],
      0.16,
      NAVY,
    ),
  );
  // Operator booth: painted board walls, glazed front, standing-seam roof, lamp.
  out.push(...block(0.27, 1.58, 0.16, 0.2, 0.22, 0.46, 0.006, BOOTH));
  out.push(...bevelBox([0.16, 1.46, 0.3], [0.38, 1.47, 0.42], 0.002, WINDOW));
  out.push(...block(0.27, 1.465, 0.42, 0.22, 0.012, 0.44, 0.003, BOOTH_TRIM));
  out.push(...block(0.27, 1.465, 0.28, 0.22, 0.012, 0.3, 0.003, BOOTH_TRIM));
  out.push(...block(0.27, 1.58, 0.46, 0.26, 0.28, 0.485, 0.008, NAVY));
  out.push(...bulb([0.27, 1.43, 0.47], 0.014, phase < 0 ? BULB_OFF : BULB_ON));
  // Queue rails along the platform front.
  out.push(
    ...railing(
      [
        [-0.4, 0.95, 0.16],
        [0.08, 0.95, 0.16],
      ],
      0.14,
      BRASS,
      { mid: false },
    ),
  );
  return out;
}

/** Ferris wheel; `frame` 0..7 turns it and chases its lights, negative is the idle pose. */
function buildFerrisWheelModel(frame: number): Mesh {
  const f = Math.max(frame, 0);
  const angle = (f * Math.PI) / 16;
  const mesh = merge(
    part(base(frame < 0 ? -1 : f)),
    part(tower(-0.42)),
    part(tower(0.42)),
    part(hubAndAxle()),
    wheel(angle, frame < 0 ? -1 : f),
    seats(angle),
  );
  return finish(mesh, { cell: 0.03, maxEdge: 0.14, reach: 0.4 });
}

/** Seated rider positions for operating frame `frame`. */
export function ferrisWheelRiderSeats(frame: number): Vec3[] {
  const angle = (frame * Math.PI) / 16;
  return Array.from({ length: WHEEL_SEATS }, (_, i) => {
    const a = angle + (i / WHEEL_SEATS) * TAU;
    return [0, Math.cos(a) * WHEEL_RADIUS, WHEEL_HUB_Z + Math.sin(a) * WHEEL_RADIUS - 0.32] as Vec3;
  });
}

export type { Material };

/** Memoised per frame and bake setting (see `memoModel`). */
export function ferrisWheelModel(frame: number): Mesh {
  return memoModel(`ferrisWheelModel:${frame}`, () => buildFerrisWheelModel(frame));
}
