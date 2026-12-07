import { beam, box, material, PHYSICAL_Z, translateMesh } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

const WOOD = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = Math.sin((x + y) * 34 + Math.sin(z * 48) * 1.4) * 10;
    const speck =
      (hash2(Math.floor(x * 36), Math.floor(y * 36) + Math.floor(z * 44), 17) - 0.5) * 16;
    return [
      clampByte(178 + grain + speck),
      clampByte(126 + grain * 0.8 + speck * 0.8),
      clampByte(78 + grain * 0.55 + speck * 0.6),
    ];
  },
});
const TIMBER = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = Math.sin((x + y) * 28 + z * 18) * 9;
    const speck =
      (hash2(Math.floor(x * 32), Math.floor(y * 32) + Math.floor(z * 40), 29) - 0.5) * 16;
    return [
      clampByte(150 + grain + speck),
      clampByte(106 + grain * 0.8 + speck * 0.8),
      clampByte(68 + grain * 0.55 + speck * 0.6),
    ];
  },
});
const LEAF = ramp('green');
const SUNLIT_LEAF = ramp('grass');
const BLOCKS = ramp('stone');
const MORTAR = ramp('asphalt');
const CAPSTONE_LIGHT = material(BLOCKS, {
  levelBias: 1,
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const speck =
      (hash2(Math.floor(x * 36), Math.floor(y * 36) + Math.floor(z * 44), 43) - 0.5) * 16;
    return [clampByte(218 + speck), clampByte(214 + speck), clampByte(200 + speck * 0.9)];
  },
});

/** Physical heights (tile units); a guest stands about 0.37 tall, so a hedge reaches the waist. */
export const HEDGE_HEIGHT = 0.24;
export const STONE_WALL_HEIGHT = 0.17;
export const STONE_PILLAR_HEIGHT = 0.28;
export const WOODEN_FENCE_HEIGHT = 0.23;
/** The park boundary: a low rail-and-post fence along the edge of owned land. */
export const PARK_FENCE_HEIGHT = 0.3;

const HEDGE_SEGMENTS = 16;
const STONE_SEGMENTS = 8;
const FOLIAGE_CELLS = 22;
const FOLIAGE_Z_CELLS = 36;

function edgeEnds(
  edge: number,
  slopeMask: number,
): [[number, number, number], [number, number, number]] {
  const heights = [0, 1, 2, 3].map((corner) => ((slopeMask >> corner) & 1) / PHYSICAL_Z);
  switch (edge & 3) {
    case 0:
      return [
        [0.46, -0.5, heights[1]!],
        [0.46, 0.5, heights[2]!],
      ];
    case 1:
      return [
        [-0.5, 0.46, heights[3]!],
        [0.5, 0.46, heights[2]!],
      ];
    case 2:
      return [
        [-0.46, -0.5, heights[0]!],
        [-0.46, 0.5, heights[3]!],
      ];
    default:
      return [
        [-0.5, -0.46, heights[0]!],
        [0.5, -0.46, heights[1]!],
      ];
  }
}

type Point = [number, number, number];

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Clipped-foliage pixels: clumped light and dark leaves, hashed on a grid that repeats per tile. */
function foliage(seed: number): Material {
  return material(LEAF, {
    levelBias: -1,
    rgbShader: ([x, y, z], normal, ndotl) => {
      const cx = Math.floor(x * FOLIAGE_CELLS);
      const cy = Math.floor(y * FOLIAGE_CELLS);
      const cz = Math.floor(z * FOLIAGE_Z_CELLS);
      const r = hash2(cx * 31 + cz, cy * 17 - cz, seed);
      const clump = hash2(cx >> 1, (cy >> 1) + (cz >> 1) * 7, seed + 5);
      const t = Math.max(
        0,
        Math.min(1, 0.28 + normal[2] * 0.22 + ndotl * 0.2 + (r - 0.5) * 0.38 + (clump - 0.5) * 0.3),
      );
      const cr = Math.round(22 + t * 82);
      const cg = Math.round(52 + t * 94);
      const cb = Math.round(24 + t * 32);
      return [cr, cg, cb];
    },
    shader: (p: Vec3, level: number) => {
      const cx = Math.floor(p[0] * FOLIAGE_CELLS);
      const cy = Math.floor(p[1] * FOLIAGE_CELLS);
      const cz = Math.floor(p[2] * FOLIAGE_Z_CELLS);
      const r = hash2(cx * 31 + cz, cy * 17 - cz, seed);
      const clump = hash2(cx >> 1, (cy >> 1) + (cz >> 1) * 7, seed + 5);
      const shifted = level + (r < 0.2 ? -1 : r > 0.8 ? 1 : 0) + (clump > 0.7 ? 1 : 0);
      const lit = Math.max(0, Math.min(4, shifted));
      if (lit >= 3 && r > 0.55) return SUNLIT_LEAF[Math.min(4, lit)]!;
      return LEAF[lit]!;
    },
  });
}

/** Dressed stone: staggered courses of beveled ashlar blocks separated by deep mortar joints. */
function blockwork(base: number, courseHeight: number, seed: number): Material {
  const courseLevels = courseHeight * PHYSICAL_Z;
  return material(BLOCKS, {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = Math.floor((z - base) / courseLevels + 1e-6);
      const along = (x + y) * 4 + (course & 1 ? 0.5 : 0);
      const block = Math.floor(along);
      const inCourse = (z - base) / courseLevels - course;
      const inBlock = along - block;
      const isMortar = inCourse < 0.12 || inBlock < 0.08;
      const r = hash2(block, course, seed);
      const grain =
        (hash2(Math.floor(x * 38), Math.floor(y * 38) + Math.floor(z * 48), seed + 13) - 0.5) * 14;
      if (isMortar) {
        return [
          clampByte(116 + grain * 0.5),
          clampByte(114 + grain * 0.5),
          clampByte(108 + grain * 0.5),
        ];
      }
      const tone = (r - 0.5) * 28;
      const bevel = inCourse > 0.84 ? 14 : inCourse < 0.22 ? -10 : 0;
      const warm = (hash2(block + 5, course * 3, seed + 3) - 0.5) * 10;
      return [
        clampByte(196 + tone + bevel + warm + grain),
        clampByte(192 + tone + bevel + grain),
        clampByte(178 + tone * 0.9 + bevel - warm * 0.5 + grain),
      ];
    },
    shader: (p: Vec3, level: number) => {
      const course = Math.floor((p[2] - base) / courseLevels + 1e-6);
      const along = (p[0] + p[1]) * 4 + (course & 1 ? 0.5 : 0);
      const block = Math.floor(along);
      const inCourse = (p[2] - base) / courseLevels - course;
      if (inCourse < 0.1 || along - block < 0.07) return MORTAR[Math.min(2, level)]!;
      const r = hash2(block, course, seed);
      return BLOCKS[Math.max(0, Math.min(4, level + (r < 0.25 ? -1 : r > 0.8 ? 1 : 0)))]!;
    },
  });
}

/** Overhang past the run's ends, as a fraction of the tile, so perpendicular hedges meet at corners. */
const END_OVERHANG = 0.08;

/** Axis-aligned box centred on the edge line covering the stretch p0..p1, `half` wide across it. */
function segmentBox(
  edge: number,
  p0: Point,
  p1: Point,
  half: number,
  height: number,
  mat: Material,
): Mesh {
  const along = edge % 2 === 0 ? 1 : 0; // edges 0 and 2 run along y
  const min: Point = [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.min(p0[2], p1[2])];
  const max: Point = [Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1]), Math.max(p0[2], p1[2])];
  min[1 - along] -= half;
  max[1 - along] += half;
  return box(min, [max[0], max[1], min[2] + height], mat);
}

function hedgeMesh(edge: number, a: Point, b: Point): Mesh {
  const mesh: Mesh = [];
  const body = foliage(1);
  const crown = foliage(2);
  const lastSeg = HEDGE_SEGMENTS - 1;
  for (let step = 0; step < HEDGE_SEGMENTS; step++) {
    const p0 = lerp(a, b, step / HEDGE_SEGMENTS);
    const p1 = lerp(a, b, (step + 1) / HEDGE_SEGMENTS);
    // Heights depend only on position within the tile and repeat every tile, so runs join exactly.
    const s = (step + 0.5) / HEDGE_SEGMENTS;
    const wobble =
      0.011 * Math.sin(2 * Math.PI * 3 * s + 0.6) +
      0.007 * Math.sin(2 * Math.PI * 5 * s + 2.1) +
      (hash2(step, 11, 3) - 0.5) * 0.012;
    const q0 = step === 0 ? lerp(a, b, -END_OVERHANG) : p0;
    const q1 = step === lastSeg ? lerp(a, b, 1 + END_OVERHANG) : p1;
    mesh.push(...segmentBox(edge, q0, q1, 0.105, HEDGE_HEIGHT * 0.62, body));
    mesh.push(...segmentBox(edge, q0, q1, 0.088, HEDGE_HEIGHT * 0.9 + wobble * 1.2, crown));
  }
  return mesh;
}

function stoneMesh(edge: number, a: Point, b: Point): Mesh {
  const mesh: Mesh = [];
  for (let step = 0; step < STONE_SEGMENTS; step++) {
    const p0 = lerp(a, b, step / STONE_SEGMENTS);
    const p1 = lerp(a, b, (step + 1) / STONE_SEGMENTS);
    const base = Math.min(p0[2], p1[2]);
    mesh.push(
      ...segmentBox(
        edge,
        p0,
        p1,
        0.04,
        STONE_WALL_HEIGHT - 0.02,
        blockwork(base * PHYSICAL_Z, 0.043, 7),
      ),
      ...translateMesh(
        segmentBox(edge, p0, p1, 0.054, 0.022, CAPSTONE_LIGHT),
        0,
        0,
        STONE_WALL_HEIGHT - 0.022,
      ),
    );
  }
  for (const end of [a, b]) {
    const [x, y, z] = end;
    const shaft = 0.06;
    mesh.push(
      ...box(
        [x - shaft, y - shaft, z],
        [x + shaft, y + shaft, z + STONE_PILLAR_HEIGHT - 0.036],
        blockwork(z * PHYSICAL_Z, 0.043, 9),
      ),
      ...box(
        [x - 0.078, y - 0.078, z + STONE_PILLAR_HEIGHT - 0.036],
        [x + 0.078, y + 0.078, z + STONE_PILLAR_HEIGHT - 0.012],
        CAPSTONE_LIGHT,
      ),
      ...box(
        [x - 0.048, y - 0.048, z + STONE_PILLAR_HEIGHT - 0.012],
        [x + 0.048, y + 0.048, z + STONE_PILLAR_HEIGHT],
        blockwork(z * PHYSICAL_Z, 0.043, 15),
      ),
    );
  }
  return mesh;
}

function woodenMesh(a: Point, b: Point): Mesh {
  const [ax, ay, az] = a;
  const [bx, by, bz] = b;
  const post = (x: number, y: number, z: number): Mesh => [
    ...box([x - 0.03, y - 0.03, z], [x + 0.03, y + 0.03, z + WOODEN_FENCE_HEIGHT], WOOD),
    ...box(
      [x - 0.036, y - 0.036, z + WOODEN_FENCE_HEIGHT],
      [x + 0.036, y + 0.036, z + WOODEN_FENCE_HEIGHT + 0.015],
      TIMBER,
    ),
  ];
  return [
    ...post(ax, ay, az),
    ...post((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2),
    ...post(bx, by, bz),
    ...beam([ax, ay, az + 0.08], [bx, by, bz + 0.08], 0.03, TIMBER),
    ...beam([ax, ay, az + 0.17], [bx, by, bz + 0.17], 0.03, TIMBER),
  ];
}

function parkFenceMesh(a: Point, b: Point): Mesh {
  const [ax, ay, az] = a;
  const [bx, by, bz] = b;
  const post = (x: number, y: number, z: number): Mesh =>
    box([x - 0.025, y - 0.025, z], [x + 0.025, y + 0.025, z + PARK_FENCE_HEIGHT], TIMBER);
  return [
    ...post(ax, ay, az),
    ...post(bx, by, bz),
    ...beam([ax, ay, az + 0.07], [bx, by, bz + 0.07], 0.02, TIMBER),
    ...beam(
      [ax, ay, az + PARK_FENCE_HEIGHT - 0.02],
      [bx, by, bz + PARK_FENCE_HEIGHT - 0.02],
      0.025,
      WOOD,
    ),
  ];
}

export type WallStyle = 'hedge' | 'wooden-fence' | 'stone-fence' | 'park-fence';

export function wallMesh(style: WallStyle, edge: number, slopeMask: number): Mesh {
  const [a, b] = edgeEnds(edge, slopeMask);
  if (style === 'hedge') return hedgeMesh(edge, a, b);
  if (style === 'stone-fence') return stoneMesh(edge, a, b);
  if (style === 'park-fence') return parkFenceMesh(a, b);
  return woodenMesh(a, b);
}

const ZOO_STEEL = material(ramp('steel'));
const ZOO_ZINC = material(ramp('steel'), { levelBias: 1 });
const ZOO_IRON = material(ramp('animal-slate'), { levelBias: -1 });
const AQUARIUM_FRAME = material(ramp('steel'), { levelBias: 1 });
const AQUARIUM_BASE = material(ramp('animal-slate'));
const AQUARIUM_GLINT = material(ramp('foam'), { levelBias: 1 });
const GLASS_EDGE = material(ramp('foam'), { levelBias: 1 });
const INSULATOR = material(ramp('animal-ivory'), { levelBias: 1 });
const LATCH = material(ramp('animal-gold'), { levelBias: 1 });

/** Keeper gates share their post spacing with the barrier run. An open leaf swings inward. */
export function zooWallMesh(style: string, edge: number, slopeMask: number): Mesh {
  const [a, b] = edgeEnds(edge, slopeMask);
  const postA = lerp(a, b, 0.06);
  const postB = lerp(a, b, 0.94);
  const solid = style === 'barrier-concrete';
  const glass = style === 'barrier-glass';
  const aquarium = style === 'barrier-aquarium-glass';
  const chain = style === 'barrier-chain-link';
  const electric = style === 'barrier-electric';
  const wooden = style === 'barrier-wood';
  const decorative = style === 'barrier-decorative-rail';
  const walkThrough = style === 'barrier-walk-through-gate';
  const gate = style.startsWith('keeper-gate-');
  const broken = style === 'broken-barrier';
  const height = aquarium
    ? 4 / PHYSICAL_Z
    : solid || electric
      ? 0.55
      : walkThrough
        ? 0.5
        : gate || glass || chain
          ? 0.45
          : decorative || broken
            ? 0.19
            : 0.33;
  const posts = wooden || broken ? TIMBER : aquarium ? AQUARIUM_FRAME : ZOO_STEEL;
  const rails =
    wooden || broken ? WOOD : decorative ? ZOO_IRON : aquarium ? AQUARIUM_FRAME : ZOO_STEEL;
  const up = ([x, y, z]: Point, rise: number): Point => [x, y, z + rise];
  const mesh: Mesh = [];
  if (aquarium) {
    // Sleek reinforced Aquarium Glass Wall: heavy brushed marine-steel posts, sealed bottom curb,
    // thick stainless coping rail, and subtle acrylic edge glint (open interior so translucent
    // blue tank water + swimming marine animals show cleanly through the glass!).
    for (const post of [postA, postB]) {
      mesh.push(
        ...beam(post, up(post, height + 0.015), 0.066, AQUARIUM_FRAME),
        ...beam(post, up(post, 0.065), 0.098, AQUARIUM_BASE),
        ...beam(up(post, height - 0.012), up(post, height + 0.026), 0.088, ZOO_ZINC),
      );
    }
    // Reinforced watertight bottom curb & heavy brushed stainless top coping rail
    mesh.push(
      ...segmentBox(edge, a, b, 0.044, 0.068, AQUARIUM_BASE),
      ...beam(up(a, 0.072), up(b, 0.072), 0.036, AQUARIUM_FRAME),
      ...beam(up(a, height - 0.014), up(b, height - 0.014), 0.046, AQUARIUM_FRAME),
      ...beam(up(a, height + 0.012), up(b, height + 0.012), 0.034, ZOO_ZINC),
    );
    // Crisp acrylic vertical edge seams & subtle corner specular streaks
    for (const frac of [0.085, 0.915]) {
      const p = lerp(a, b, frac);
      mesh.push(...beam(up(p, 0.075), up(p, height - 0.025), 0.016, AQUARIUM_GLINT));
    }
    const gStart = lerp(a, b, 0.24);
    const gEnd = lerp(a, b, 0.36);
    mesh.push(...beam(up(gStart, height * 0.64), up(gEnd, height * 0.8), 0.012, AQUARIUM_GLINT));
    return mesh;
  }
  for (const post of [postA, postB]) {
    mesh.push(
      ...beam(post, up(post, height + 0.017), wooden ? 0.079 : walkThrough ? 0.068 : 0.055, posts),
      ...beam(post, up(post, 0.055), walkThrough ? 0.105 : 0.093, wooden ? WOOD : ZOO_IRON),
      ...beam(up(post, height), up(post, height + 0.03), 0.08, wooden ? WOOD : ZOO_ZINC),
    );
  }
  if (walkThrough) {
    const alongEdge = (fraction: number, rise: number): Point =>
      up(lerp(postA, postB, fraction), rise);
    const green = material(ramp('green'));
    // Overhead steel & warm-timber double-airlock arch lintel clearing guest height.
    mesh.push(
      ...beam(up(postA, height - 0.02), up(postB, height - 0.02), 0.062, TIMBER),
      ...beam(up(postA, height + 0.02), up(postB, height + 0.02), 0.044, ZOO_IRON),
      ...beam(alongEdge(0.18, height - 0.055), alongEdge(0.82, height - 0.055), 0.034, ZOO_ZINC),
      // Centered emerald & brass Walk-Through archway crest sign.
      ...beam(alongEdge(0.32, height + 0.042), alongEdge(0.68, height + 0.042), 0.056, green),
      ...beam(alongEdge(0.36, height + 0.048), alongEdge(0.64, height + 0.048), 0.028, LATCH),
    );
    // Flanking timber/steel jamb posts framing the central double-airlock doorway.
    for (const frac of [0.22, 0.78]) {
      const p = lerp(postA, postB, frac);
      mesh.push(
        ...beam(p, up(p, height - 0.02), 0.046, ZOO_STEEL),
        ...beam(p, up(p, 0.045), 0.066, ZOO_IRON),
      );
    }
    // Side infill panels (0..0.22 and 0.78..1.0) with timber lower kickplate and glass upper panes.
    for (const [f0, f1] of [
      [0.02, 0.22],
      [0.78, 0.98],
    ] as const) {
      mesh.push(
        ...beam(alongEdge(f0, 0.07), alongEdge(f1, 0.07), 0.045, WOOD),
        ...beam(alongEdge(f0, 0.16), alongEdge(f1, 0.16), 0.036, TIMBER),
        ...beam(alongEdge(f0, 0.34), alongEdge(f1, 0.34), 0.026, ZOO_STEEL),
        ...beam(alongEdge((f0 + f1) / 2, 0.18), alongEdge((f0 + f1) / 2, 0.33), 0.018, GLASS_EDGE),
      );
    }
    // Twin spring-hinged airlock saloon doors (leaving a crisp center seam) with brass push plates.
    for (const [f0, f1, latchF] of [
      [0.24, 0.48, 0.44],
      [0.52, 0.76, 0.56],
    ] as const) {
      mesh.push(
        ...beam(alongEdge(f0, 0.08), alongEdge(f1, 0.08), 0.038, TIMBER),
        ...beam(alongEdge(f0, 0.25), alongEdge(f1, 0.25), 0.034, WOOD),
        ...beam(alongEdge(f0, 0.08), alongEdge(f0, 0.27), 0.026, ZOO_IRON),
        ...beam(alongEdge(f1, 0.08), alongEdge(f1, 0.27), 0.026, ZOO_ZINC),
        ...beam(alongEdge((f0 + f1) / 2, 0.11), alongEdge((f0 + f1) / 2, 0.23), 0.02, GLASS_EDGE),
        ...beam(alongEdge(latchF, 0.16), alongEdge(latchF, 0.21), 0.032, LATCH),
      );
    }
    return mesh;
  }
  if (broken) {
    mesh.push(
      ...beam(up(postA, 0.09), lerp(a, b, 0.36), 0.04, rails),
      ...beam(up(postB, 0.07), lerp(b, a, 0.31), 0.036, rails),
      ...beam(up(postA, 0.145), up(lerp(a, b, 0.22), 0.095), 0.023, TIMBER),
    );
    return mesh;
  }
  if (solid) {
    for (let i = 0; i < STONE_SEGMENTS; i++) {
      const start = lerp(a, b, i / STONE_SEGMENTS);
      const end = lerp(a, b, (i + 1) / STONE_SEGMENTS);
      mesh.push(
        ...segmentBox(
          edge,
          start,
          end,
          0.048,
          height - 0.04,
          blockwork(Math.min(start[2], end[2]) * PHYSICAL_Z, 0.102, 7),
        ),
        ...translateMesh(
          segmentBox(edge, start, end, 0.064, 0.045, material(BLOCKS, { levelBias: 1 })),
          0,
          0,
          height - 0.047,
        ),
      );
    }
    return mesh;
  }
  const open = style === 'keeper-gate-open';
  const leafLength = Math.hypot(postB[0] - postA[0], postB[1] - postA[1]);
  const inward = (edge & 2) === 0 ? -leafLength : leafLength;
  const end: Point = open
    ? [postA[0] + (edge % 2 === 0 ? inward : 0), postA[1] + (edge % 2 === 1 ? inward : 0), postA[2]]
    : postB;
  const lower = glass ? 0.07 : height * 0.29;
  const upper = glass || chain ? height - 0.02 : height * 0.81;
  const along = (fraction: number, rise: number): Point => up(lerp(postA, end, fraction), rise);
  for (const z of [lower, upper])
    mesh.push(...beam(up(postA, z), up(end, z), wooden ? 0.049 : 0.032, rails));
  if (gate) {
    mesh.push(
      ...beam(up(postA, lower), up(end, upper), 0.033, ZOO_ZINC),
      ...beam(up(end, lower - 0.05), up(end, height), 0.039, ZOO_IRON),
      ...beam(along(0.85, upper - 0.055), along(1, upper - 0.055), 0.046, LATCH),
    );
    for (const rise of [lower, upper])
      mesh.push(...beam(up(postA, rise - 0.027), up(postA, rise + 0.027), 0.087, ZOO_IRON));
  } else if (chain) {
    const sections = 10;
    const middle = (lower + upper) / 2;
    // Staggered diagonals leave a readable open lattice behind the stronger frame.
    for (let i = 0; i < sections; i++) {
      const left = i / sections;
      const right = (i + 1) / sections;
      mesh.push(
        ...beam(along(left, lower), along(right, middle), 0.015, ZOO_ZINC),
        ...beam(along(right, lower), along(left, middle), 0.015, rails),
        ...beam(along(left, middle), along(right, upper), 0.015, rails),
        ...beam(along(right, middle), along(left, upper), 0.015, ZOO_ZINC),
      );
    }
  } else if (glass) {
    for (const segment of [0.022, 0.49, 0.51, 0.978])
      mesh.push(...beam(along(segment, lower), along(segment, upper), 0.019, GLASS_EDGE));
    for (const segment of [0.18, 0.66])
      mesh.push(
        ...beam(
          along(segment, upper - 0.14),
          along(segment + 0.13, upper - 0.049),
          0.016,
          GLASS_EDGE,
        ),
      );
  } else if (electric) {
    for (const rise of [0.105, 0.2, 0.31, 0.48]) {
      mesh.push(...beam(up(postA, rise), up(postB, rise), 0.018, ZOO_ZINC));
      for (const post of [postA, postB])
        mesh.push(...beam(up(post, rise - 0.015), up(post, rise + 0.015), 0.094, INSULATOR));
    }
    mesh.push(...beam(along(0.39, 0.37), along(0.6, 0.37), 0.073, LATCH));
  } else if (decorative) {
    for (let i = 1; i < 8; i++)
      mesh.push(...beam(along(i / 8, lower), along(i / 8, height), 0.022, rails));
  } else if (wooden) {
    mesh.push(...beam(along(0.5, 0.02), along(0.5, upper + 0.027), 0.06, posts));
    for (const segment of [0.045, 0.5, 0.955])
      mesh.push(
        ...beam(along(segment, upper - 0.025), along(segment, upper + 0.025), 0.085, LATCH),
      );
  }
  return mesh;
}
