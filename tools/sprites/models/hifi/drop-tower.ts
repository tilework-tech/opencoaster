/**
 * Roto-Drop, 3 x 3 footprint, built from separately rendered parts that the runtime stacks: the
 * station base (with the lowest mast level), a one-level mast section repeated up the tower, the
 * crown, and the rotating seat ring. Modelled on gyro drop towers (a painted tubular steel mast
 * in bolted flanged sections with four box-section guide rails on stand-off brackets, copper
 * eddy-current brake fins over the lowest levels, hydraulic buffers at the foot, a ring carriage
 * with guide-wheel bogies and outward-facing floorless seats with over-the-shoulder restraints,
 * and a crown carrying the hoist house, cable sheaves, a railed service platform and aircraft
 * warning beacons) and on their stations: a fenced concrete pad, entry and exit gates, a raised
 * loading ring, an operator booth and a shade canopy over the queue.
 */
import { PHYSICAL_Z, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bakeAo } from './ao';
import type { AoOptions } from './ao';
import { bevelBox, block, ellipsoid, extrude, lathe, merge, rod, TAU, torus, tube } from './geom';
import { bolt, bulb, iBeam, part, railing } from './kit';
import {
  brass,
  canvas,
  concrete,
  corrugated,
  glass,
  lamp,
  metal,
  paint,
  plain,
  rubber,
} from './textures';
import type { Rgb } from './textures';

export const DROP_BASE_Z = 0.14;
export const DROP_LEVEL_Z = 1 / PHYSICAL_Z;
const SEATS = 16;
const MAST_R = 0.2;
const RAIL_R = 0.265;
const RING_INNER = 0.33;
const RING_OUTER = 0.66;

const MAST = paint([182, 188, 192], {
  seed: 1,
  wear: 0.03,
  under: [120, 124, 130],
  grime: 0.3,
  grimeHeight: 1.2,
});
const MAST_BAND = paint([150, 72, 58], { seed: 2, wear: 0.04, under: [120, 124, 130] });
const RAIL = metal([150, 156, 162], { seed: 3 });
const BRACKET = paint([136, 142, 148], { seed: 4, wear: 0.05 });
const BOLT = metal([128, 130, 134], { seed: 5 });
const COPPER = metal([176, 110, 72], { seed: 6, rust: 0.08 });
const PAD = concrete([166, 162, 152], { joint: 0.46 });
const PAD_DARK = concrete([128, 124, 118], { joint: 0.3, seed: 7 });
const NAVY = paint([82, 104, 128], { seed: 8, wear: 0.05, under: [130, 132, 136] });
const SHELL = paint([58, 60, 66], { seed: 9, wear: 0.03, grime: 0.1 });
const PAD_RUBBER = rubber([44, 44, 48], 10);
const RESTRAINT = paint([196, 162, 74], { seed: 11, wear: 0.06, under: [90, 90, 96] });
const OCHRE_BUFFER = paint([186, 120, 60], { seed: 12, wear: 0.06 });
const CHROME = metal([196, 200, 204], { seed: 13 });
const BOOTH = paint([212, 206, 192], { seed: 14, wear: 0.03, grime: 0.3, grimeHeight: 0.25 });
const WINDOW = glass([60, 82, 104], 15);
const FENCE = paint([70, 84, 104], { seed: 16, wear: 0.05 });
const GOLD = brass([186, 150, 72], 17);
const CLADDING = corrugated([150, 156, 160], { seed: 18, pitch: 0.025, rust: 0.05 });
const SHADE_A = canvas(() => [150, 58, 52], 19);
const SHADE_B = canvas(() => [222, 212, 190], 20);
const BEACON_RED = lamp([255, 86, 64]);
const BEACON_OFF = plain([120, 52, 48], 'glass', 21, 'red');
const BEACON_WHITE = lamp([255, 244, 214]);
const BULB_ON = lamp([255, 226, 150]);
const BULB_OFF = plain([150, 136, 104], 'glass', 22, 'yellow');
const SKIN = plain([214, 160, 122], 'paint', 23, 'skin');
const DENIM = plain([62, 76, 104], 'paint', 24, 'blue');
const SHIRTS: Material[] = (
  [
    [150, 60, 54],
    [214, 206, 188],
    [70, 104, 92],
    [196, 156, 70],
    [92, 84, 120],
  ] as Rgb[]
).map((c, i) => plain(c, 'paint', 30 + i));
const HAIR: Material[] = (
  [
    [52, 40, 32],
    [120, 82, 50],
    [30, 28, 30],
    [180, 150, 100],
  ] as Rgb[]
).map((c, i) => plain(c, 'paint', 40 + i));

/** Bakes occlusion clear of the ground plane (for parts that hang in the air or tile vertically). */
function bakeAloft(mesh: Mesh, options: AoOptions): Mesh {
  const lift = 50;
  return translateMesh(bakeAo(translateMesh(mesh, 0, 0, lift), options), 0, 0, -lift);
}

/** Positions of the four guide rails. */
function rails(): Array<readonly [number, number]> {
  return [0, 1, 2, 3].map((i) => {
    const a = (i / 4) * TAU + TAU / 8;
    return [Math.cos(a), Math.sin(a)] as const;
  });
}

/** Mast geometry between z0 and z1, with a bolted section flange at z0. */
function mastGeometry(z0: number, z1: number, flange: boolean): Mesh {
  const out: Mesh = [];
  out.push(
    ...lathe(
      [
        [MAST_R, z0],
        [MAST_R, z1],
      ],
      MAST,
      { segments: 20, capTop: false },
    ),
  );
  if (flange) {
    out.push(
      ...lathe(
        [
          [MAST_R, z0 + 0.0],
          [MAST_R + 0.03, z0 + 0.004],
          [MAST_R + 0.03, z0 + 0.03],
          [MAST_R, z0 + 0.034],
        ],
        MAST_BAND,
        { segments: 20, crease: 30, capTop: false },
      ),
    );
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + TAU / 32;
      out.push(
        ...bolt(
          [Math.cos(a) * (MAST_R + 0.018), Math.sin(a) * (MAST_R + 0.018), z0 + 0.03],
          BOLT,
          0.006,
        ),
      );
    }
  }
  for (const [c, s] of rails()) {
    // Box-section rail on a stand-off bracket at mid-height.
    const x = c * RAIL_R;
    const y = s * RAIL_R;
    const rail = rotateZ(
      bevelBox([-0.02, -0.028, z0], [0.02, 0.028, z1], 0.006, RAIL),
      Math.atan2(s, c),
    );
    out.push(...translateMesh(rail, x, y, 0));
    for (const z of [z0 + (z1 - z0) * 0.25, z0 + (z1 - z0) * 0.75]) {
      const b = rotateZ(
        bevelBox(
          [MAST_R - 0.01, -0.016, z - 0.025],
          [RAIL_R - 0.018, 0.016, z + 0.025],
          0.004,
          BRACKET,
        ),
        Math.atan2(s, c),
      );
      out.push(...b);
    }
  }
  // Service ladder and cable conduit on the back of the mast.
  const la = TAU * 0.5;
  const lx = Math.cos(la) * (MAST_R + 0.03);
  const ly = Math.sin(la) * (MAST_R + 0.03);
  for (const off of [-0.028, 0.028])
    out.push(...rod([lx, ly + off, z0], [lx, ly + off, z1], 0.005, BRACKET, 4));
  for (let k = 0; k < 6; k++) {
    const z = z0 + ((k + 0.5) / 6) * (z1 - z0);
    out.push(...rod([lx, ly - 0.028, z], [lx, ly + 0.028, z], 0.003, BRACKET, 3));
  }
  const ca = TAU * 0.25;
  out.push(
    ...rod(
      [Math.cos(ca) * (MAST_R + 0.015), Math.sin(ca) * (MAST_R + 0.015), z0],
      [Math.cos(ca) * (MAST_R + 0.015), Math.sin(ca) * (MAST_R + 0.015), z1],
      0.01,
      BOLT,
      6,
    ),
  );
  return out;
}

let shaftCache: Mesh | undefined;

/** One mast level (z 0..DROP_LEVEL_Z) that tiles seamlessly up the tower, occlusion included. */
export function dropTowerShaft(): Mesh {
  if (shaftCache) return shaftCache;
  // Bake three stacked levels and keep the middle one, so occlusion matches across seams.
  const L = DROP_LEVEL_Z;
  const stack = merge(
    ...[-1, 0, 1].map((k) => part(translateMesh(mastGeometry(0, L, true), 0, 0, k * L))),
  );
  // Stamp per level so the texture repeats with the level.
  const baked = bakeAloft(stack, { cell: 0.025, maxEdge: 0.12, reach: 0.25 });
  shaftCache = baked.filter((t) => {
    const cz = (t.v[0][2] + t.v[1][2] + t.v[2][2]) / 3;
    return cz >= 0 && cz < L;
  });
  return shaftCache;
}

let baseCache: Mesh | undefined;

/** Station base on the 3 x 3 pad, including the lowest mast level and the brake zone. */
export function dropTowerBase(): Mesh {
  if (baseCache) return baseCache;
  const B = DROP_BASE_Z;
  const out: Mesh = [];
  // Concrete pad with a darker kerb, and the raised round loading ring.
  out.push(...bevelBox([-1.38, -1.38, 0], [1.38, 1.38, B - 0.02], 0.02, PAD_DARK));
  out.push(...bevelBox([-1.34, -1.34, B - 0.02], [1.34, 1.34, B], 0.01, PAD));
  out.push(
    ...lathe(
      [
        [1.1, B],
        [1.1, B + 0.04],
        [1.08, B + 0.05],
        [0.9, B + 0.05],
        [0.72, B + 0.05],
        [0.56, B + 0.05],
        [0.4, B + 0.05],
      ],
      (_s, row) => (row === 1 ? GOLD : PAD),
      { segments: 40, crease: 30, capTop: false },
    ),
  );
  out.push(...torus([0, 0, B + 0.05], [1, 0, 0], [0, 1, 0], 1.085, 0.008, GOLD, 48, 4));
  // Mast foundation: tapered pedestal with a ring of anchor bolts, then the lowest mast level.
  out.push(
    ...lathe(
      [
        [0.42, B + 0.05],
        [0.42, B + 0.1],
        [0.34, B + 0.14],
        [0.28, B + 0.26],
        [MAST_R, B + 0.3],
      ],
      PAD_DARK,
      { segments: 24, crease: 30 },
    ),
  );
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    out.push(...bolt([Math.cos(a) * 0.38, Math.sin(a) * 0.38, B + 0.1], BOLT, 0.012));
  }
  out.push(...mastGeometry(B + 0.28, DROP_LEVEL_Z, false));
  // Copper eddy-current brake fins between the rails over the bottom of the tower.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const fin = bevelBox(
      [MAST_R - 0.005, -0.008, B + 0.3],
      [MAST_R + 0.085, 0.008, B + 1.48],
      0.003,
      COPPER,
    );
    out.push(...rotateZ(fin, a));
    for (let k = 0; k < 6; k++) {
      const z = B + 0.36 + k * 0.2;
      out.push(
        ...rotateZ(
          bevelBox([MAST_R - 0.005, -0.014, z], [MAST_R + 0.03, 0.014, z + 0.03], 0.003, BRACKET),
          a,
        ),
      );
    }
  }
  // Hydraulic buffers the ring rests on.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    const x = Math.cos(a) * 0.5;
    const y = Math.sin(a) * 0.5;
    out.push(
      ...lathe(
        [
          [0.05, B + 0.05],
          [0.05, B + 0.2],
          [0.04, B + 0.21],
        ],
        OCHRE_BUFFER,
        { cx: x, cy: y, segments: 12, crease: 30 },
      ),
    );
    out.push(
      ...lathe(
        [
          [0.025, B + 0.21],
          [0.025, B + 0.27],
          [0.045, B + 0.275],
          [0.045, B + 0.29],
        ],
        CHROME,
        { cx: x, cy: y, segments: 10, crease: 30 },
      ),
    );
    out.push(
      ...lathe(
        [
          [0.045, B + 0.29],
          [0.04, B + 0.305],
        ],
        PAD_RUBBER,
        { cx: x, cy: y, segments: 10 },
      ),
    );
  }
  // Perimeter fence with entry and exit gaps on the -y side.
  const H = 0.2;
  out.push(
    ...railing(
      [
        [-1.26, 1.26, B],
        [1.26, 1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  out.push(
    ...railing(
      [
        [-1.26, -1.26, B],
        [-1.26, 1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  out.push(
    ...railing(
      [
        [1.26, -1.26, B],
        [1.26, 1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  out.push(
    ...railing(
      [
        [-1.26, -1.26, B],
        [-0.62, -1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  out.push(
    ...railing(
      [
        [-0.32, -1.26, B],
        [0.3, -1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  out.push(
    ...railing(
      [
        [0.6, -1.26, B],
        [1.26, -1.26, B],
      ],
      H,
      FENCE,
      { spacing: 0.25 },
    ),
  );
  // Swing gates half open, with signal lamps on their posts.
  out.push(
    ...translateMesh(
      rotateZ(
        railing(
          [
            [0, 0, B],
            [0.27, 0, B],
          ],
          H * 0.9,
          GOLD,
          { spacing: 0.27 },
        ),
        -0.6,
      ),
      -0.62,
      -1.26,
      0,
    ),
  );
  out.push(
    ...translateMesh(
      rotateZ(
        railing(
          [
            [0, 0, B],
            [0.27, 0, B],
          ],
          H * 0.9,
          GOLD,
          { spacing: 0.27 },
        ),
        -0.6,
      ),
      0.3,
      -1.26,
      0,
    ),
  );
  for (const x of [-0.62, 0.3])
    out.push(...bulb([x, -1.26, B + H + 0.03], 0.016, x < 0 ? BULB_ON : BEACON_RED));
  // Operator booth: insulated panel walls, wraparound glazing, flat roof with overhang, console.
  const bx = 0.95;
  const by = 0.86;
  out.push(...block(bx, by, B, 0.42, 0.44, B + 0.2, 0.012, BOOTH));
  out.push(...block(bx, by, B + 0.2, 0.43, 0.45, B + 0.42, 0.012, WINDOW));
  for (const [dx, dy] of [
    [-0.21, -0.22],
    [0.21, -0.22],
    [-0.21, 0.22],
    [0.21, 0.22],
  ] as const)
    out.push(...block(bx + dx, by + dy, B + 0.2, 0.03, 0.03, B + 0.42, 0.006, BOOTH));
  out.push(...block(bx, by, B + 0.42, 0.5, 0.52, B + 0.46, 0.012, NAVY));
  out.push(...block(bx - 0.05, by - 0.12, B + 0.2, 0.26, 0.12, B + 0.24, 0.008, SHELL));
  out.push(...block(bx - 0.212, by + 0.08, B + 0.005, 0.012, 0.12, B + 0.34, 0.004, NAVY));
  out.push(...bolt([bx - 0.22, by + 0.04, B + 0.18], GOLD, 0.008, '-x'));
  out.push(...bulb([bx, by - 0.24, B + 0.4], 0.014, BULB_ON));
  // Queue shade canopy along the entrance on striped canvas over steel posts.
  const cy0 = -1.12;
  const cy1 = -0.74;
  for (const x of [-1.16, -0.14])
    for (const y of [cy0, cy1])
      out.push(...rod([x, y, B], [x, y, B + 0.56 + (y === cy0 ? -0.06 : 0)], 0.016, FENCE, 6));
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const x0 = -1.2 + (i / stripes) * 1.1;
    const x1 = -1.2 + ((i + 1) / stripes) * 1.1;
    out.push(
      ...extrude(
        [
          [x0, cy0 - 0.04],
          [x1, cy0 - 0.04],
          [x1, cy1 + 0.04],
          [x0, cy1 + 0.04],
        ],
        [0, 0, B + 0.5],
        [1, 0, 0],
        [0, 1, 0.16],
        0.008,
        i & 1 ? SHADE_B : SHADE_A,
      ),
    );
  }
  out.push(...iBeam([-1.2, cy1 + 0.04, B + 0.58], [-0.1, cy1 + 0.04, B + 0.58], 0.03, 0.02, FENCE));
  baseCache = bakeAo(part(out), { cell: 0.03, maxEdge: 0.16, reach: 0.3 });
  return baseCache;
}

const topCache = new Map<number, Mesh>();

/** Crown (origin at the top of the mast): service platform, hoist house, sheaves, beacons. */
export function dropTowerTop(frame: number): Mesh {
  const cached = topCache.get(frame);
  if (cached) return cached;
  const out: Mesh = [];
  // Cap flange and grated service platform with a guard rail.
  out.push(
    ...lathe(
      [
        [MAST_R, -0.05],
        [0.46, -0.04],
        [0.46, 0.0],
        [0.0, 0.0],
      ],
      NAVY,
      { segments: 28, crease: 30 },
    ),
  );
  out.push(
    ...railing(
      Array.from({ length: 25 }, (_, i) => {
        const a = (i / 24) * TAU;
        return [Math.cos(a) * 0.44, Math.sin(a) * 0.44, 0] as Vec3;
      }),
      0.12,
      FENCE,
      { spacing: 0.2 },
    ),
  );
  // Hoist house: clad box with a curved roof, door and vents.
  out.push(...block(0, 0, 0, 0.5, 0.36, 0.26, 0.012, CLADDING));
  out.push(
    ...lathe(
      [
        [0.19, 0],
        [0.19, 0.5],
        [0, 0.5],
      ],
      NAVY,
      { segments: 14, sweep: 0.5, capTop: false },
    ).map((t) => ({
      ...t,
      v: t.v.map(
        (p) => [p[2] - 0.25, p[0], 0.26 + Math.max(0, p[1]) * 0.45] as Vec3,
      ) as unknown as typeof t.v,
      ...(t.n
        ? { n: t.n.map((p) => [p[2], p[0], p[1] * 2] as Vec3) as unknown as typeof t.n }
        : {}),
    })),
  );
  out.push(...block(0.0, -0.185, 0.02, 0.12, 0.012, 0.2, 0.004, MAST_BAND));
  out.push(...block(0.16, 0.185, 0.12, 0.1, 0.012, 0.18, 0.004, WINDOW));
  // Cable sheaves either side, on pillow blocks.
  for (const s of [-1, 1]) {
    const x = s * 0.31;
    out.push(...block(x, 0, 0, 0.08, 0.14, 0.12, 0.008, BRACKET));
    out.push(...torus([x, 0, 0.18], [0, 1, 0], [0, 0, 1], 0.075, 0.014, CHROME, 20, 6));
    out.push(
      ...lathe(
        [
          [0.07, -0.008],
          [0.07, 0.008],
        ],
        RAIL,
        { segments: 16, capBottom: true },
      ).map((t) => ({
        ...t,
        v: t.v.map((p) => [x + p[2], p[0], 0.18 + p[1]] as Vec3) as unknown as typeof t.v,
        ...(t.n ? { n: t.n.map((p) => [p[2], p[0], p[1]] as Vec3) as unknown as typeof t.n } : {}),
      })),
    );
    out.push(...rod([x, 0, 0.18], [x, 0, -0.06], 0.006, RAIL, 4));
  }
  // Warning beacons on the roof corners and an antenna mast with a white strobe.
  const red = frame === 1 ? BEACON_RED : BEACON_OFF;
  for (const [x, y] of [
    [-0.22, -0.15],
    [0.22, 0.15],
  ] as const) {
    out.push(
      ...lathe(
        [
          [0.016, 0.26],
          [0.016, 0.28],
        ],
        BRACKET,
        { cx: x, cy: y, segments: 8 },
      ),
    );
    out.push(...ellipsoid([x, y, 0.3], 0.02, 0.02, 0.022, red, 8, 5));
  }
  out.push(...rod([0, 0, 0.48], [0, 0, 0.82], 0.008, CHROME, 5));
  out.push(...rod([0, 0, 0.82], [0, 0, 0.9], 0.003, CHROME, 4));
  out.push(
    ...ellipsoid(
      [0, 0, 0.8],
      0.022,
      0.022,
      0.026,
      frame === 2 ? BEACON_WHITE : frame === 1 ? BEACON_RED : BEACON_OFF,
      8,
      5,
    ),
  );
  const baked = bakeAloft(part(out), { cell: 0.02, maxEdge: 0.1, reach: 0.2 });
  topCache.set(frame, baked);
  return baked;
}

/** Seated rider facing +x with legs dangling below the seat, origin at the seat pan. */
function rider(index: number): Mesh {
  const shirt = SHIRTS[index % SHIRTS.length]!;
  const hair = HAIR[index % HAIR.length]!;
  return merge(
    ellipsoid([0.0, 0, 0.09], 0.032, 0.045, 0.07, shirt, 8, 6),
    ellipsoid([0.005, 0, 0.19], 0.026, 0.024, 0.03, SKIN, 8, 6),
    ellipsoid([-0.003, 0, 0.205], 0.026, 0.025, 0.02, hair, 8, 4),
    ...[-1, 1].flatMap((s) => [
      tube(
        [
          [0.0, s * 0.022, 0.02],
          [0.07, s * 0.024, 0.0],
          [0.08, s * 0.024, -0.1],
        ],
        0.017,
        DENIM,
        { sides: 6 },
      ),
      ellipsoid([0.09, s * 0.024, -0.11], 0.022, 0.012, 0.01, SHELL, 6, 4),
      tube(
        [
          [0.0, s * 0.05, 0.13],
          [0.03, s * 0.05, 0.08],
          [0.05, s * 0.035, 0.1],
        ],
        0.01,
        shirt,
        { sides: 5 },
      ),
    ]),
  );
}

/** Seat ring carriage (origin at the ring floor) with optional riders, occlusion baked. */
function ringCarriage(withRiders: boolean): Mesh {
  const out: Mesh = [];
  // Carriage collar around the mast with guide-wheel bogies on every rail.
  out.push(
    ...lathe(
      [
        [RING_INNER, -0.06],
        [RING_INNER, 0.46],
        [RING_INNER - 0.02, 0.48],
      ],
      NAVY,
      { segments: 24, crease: 30 },
    ),
  );
  out.push(
    ...lathe(
      [
        [RING_INNER - 0.02, 0.48],
        [MAST_R + 0.09, 0.5],
      ],
      NAVY,
      { segments: 24, capTop: false },
    ),
  );
  for (const [c, s] of rails())
    for (const z of [-0.02, 0.4]) {
      const x = c * (RAIL_R + 0.045);
      const y = s * (RAIL_R + 0.045);
      out.push(
        ...translateMesh(
          rotateZ(
            bevelBox([-0.03, -0.05, z], [0.03, 0.05, z + 0.07], 0.006, BRACKET),
            Math.atan2(s, c),
          ),
          x,
          y,
          0,
        ),
      );
      for (const side of [-1, 1]) {
        const tx = -s * side * 0.045;
        const ty = c * side * 0.045;
        out.push(
          ...ellipsoid(
            [x - c * 0.035 + tx, y - s * 0.035 + ty, z + 0.035],
            0.018,
            0.018,
            0.026,
            PAD_RUBBER,
            8,
            5,
          ),
        );
      }
    }
  // Annular floor ring with a fascia band and chaser bulbs.
  out.push(
    ...lathe(
      [
        [RING_INNER, -0.06],
        [RING_OUTER - 0.04, -0.06],
        [RING_OUTER, -0.04],
        [RING_OUTER, 0.06],
        [RING_OUTER - 0.02, 0.08],
        [RING_INNER, 0.08],
      ],
      (_s, row) => (row === 2 ? MAST_BAND : row === 3 ? GOLD : SHELL),
      { segments: 32, crease: 30, capTop: false },
    ),
  );
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) / 32) * TAU;
    out.push(
      ...bulb(
        [Math.cos(a) * (RING_OUTER + 0.006), Math.sin(a) * (RING_OUTER + 0.006), 0.01],
        0.011,
        i & 1 ? BULB_ON : BULB_OFF,
      ),
    );
  }
  // Diagonal struts from the collar to the seat ring.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    out.push(
      ...rod(
        [Math.cos(a) * RING_INNER, Math.sin(a) * RING_INNER, 0.42],
        [Math.cos(a) * (RING_OUTER - 0.12), Math.sin(a) * (RING_OUTER - 0.12), 0.1],
        0.012,
        NAVY,
        6,
      ),
    );
  }
  // Outward-facing seats: moulded shell, headrest, OTSR horseshoe restraint.
  for (let i = 0; i < SEATS; i++) {
    const a = (i / SEATS) * TAU;
    const seat: Mesh = [];
    const r = RING_OUTER;
    seat.push(...bevelBox([r - 0.03, -0.045, 0.08], [r + 0.05, 0.045, 0.11], 0.012, SHELL));
    seat.push(...bevelBox([r - 0.06, -0.048, 0.08], [r - 0.025, 0.048, 0.33], 0.014, SHELL));
    seat.push(...ellipsoid([r - 0.035, 0, 0.36], 0.022, 0.04, 0.035, PAD_RUBBER, 8, 5));
    seat.push(...bevelBox([r - 0.026, -0.04, 0.11], [r - 0.02, 0.04, 0.3], 0.004, PAD_RUBBER));
    // Restraint: pivots above the shoulders and comes down over the chest.
    for (const s of [-1, 1])
      seat.push(
        ...tube(
          [
            [r - 0.03, s * 0.045, 0.34],
            [r + 0.02, s * 0.05, 0.32],
            [r + 0.05, s * 0.04, 0.22],
            [r + 0.045, s * 0.02, 0.13],
          ],
          0.011,
          RESTRAINT,
          { sides: 6 },
        ),
      );
    seat.push(
      ...tube(
        [
          [r + 0.045, -0.02, 0.13],
          [r + 0.05, 0, 0.12],
          [r + 0.045, 0.02, 0.13],
        ],
        0.011,
        RESTRAINT,
        { sides: 6 },
      ),
    );
    seat.push(...bevelBox([r - 0.05, -0.03, 0.33], [r - 0.02, 0.03, 0.36], 0.006, RESTRAINT));
    if (withRiders) seat.push(...translateMesh(rider(i), r - 0.005, 0, 0.11));
    out.push(...rotateZ(part(seat), a));
  }
  return bakeAloft(part(out), { cell: 0.02, maxEdge: 0.1, reach: 0.2 });
}

let emptyRing: Mesh | undefined;
let fullRing: Mesh | undefined;

/** Frame 0: empty idle ring; frames 1..8: the loaded ring turning a quarter turn per loop. */
export function dropTowerRing(frame: number): Mesh {
  if (frame <= 0) return (emptyRing ??= ringCarriage(false));
  fullRing ??= ringCarriage(true);
  const angle = ((frame - 1) / 8) * (TAU / 4);
  return rotateZ(fullRing, angle);
}
