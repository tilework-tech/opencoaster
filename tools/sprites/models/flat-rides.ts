import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  orientedBox,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateX,
  rotateY,
  rotateZ,
  translateMesh,
} from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';

/**
 * Compact low-poly rounded orb/bulb (8 tris for small bulbs/rivets, 24 tris for larger domes/orbs).
 * Visually identical to a 144-tri sphere at isometric sprite resolution while running ~10x faster.
 */
function bead(center: Vec3, radius: number, height: number, m: Material): Mesh {
  const [x, y, z] = center;
  if (radius <= 0.06 && height <= 0.065) {
    // 8-triangle octahedron — crisp faceted highlight for fairground lightbulbs and small finials
    const top: Vec3 = [x, y, z + height];
    const bot: Vec3 = [x, y, z - height];
    const p0: Vec3 = [x + radius, y, z];
    const p1: Vec3 = [x, y + radius, z];
    const p2: Vec3 = [x - radius, y, z];
    const p3: Vec3 = [x, y - radius, z];
    return [
      ...polygon([p0, p1, top], m),
      ...polygon([p1, p2, top], m),
      ...polygon([p2, p3, top], m),
      ...polygon([p3, p0, top], m),
      ...polygon([p1, p0, bot], m),
      ...polygon([p2, p1, bot], m),
      ...polygon([p3, p2, bot], m),
      ...polygon([p0, p3, bot], m),
    ];
  }
  // 24-triangle 6-sided sculpted orb for larger medallions, beacons, and organic forms
  const rMid = radius * 0.72;
  const hMid = height * 0.68;
  return [
    ...cylinder(x, y, z - height, z - hMid, 0.002, rMid, 6, m, { capTop: false }),
    ...cylinder(x, y, z - hMid, z + hMid, rMid, rMid, 6, m, { capTop: false }),
    ...cylinder(x, y, z + hMid, z + height, rMid, 0.002, 6, m, { capTop: false }),
  ];
}

/**
 * Flat-ride models at their real footprint size, in physical tile units (one tile is 1 x 1; a
 * seated guest is about 0.3 tall, a standing one ~0.38–0.56). Each model is centred on the centre
 * of its footprint's bounding box at the origin and stands on z = 0.
 *
 * Frames: the idle pose is `frame = -1` where a ride has one that differs; operating poses are
 * `frame = 0..7` (or `0..SHIP_SWING_DEGREES.length - 1` for the Swinging Ship).
 */

const mat = (name: string, options: Partial<Material> = {}): Material =>
  material(ramp(name), options);

const WHITE = mat('white');
const IVORY = mat('white', { finish: 'paint' });
const CREAM = mat('animal-ivory', { finish: 'paint' });
const RED = mat('red');
const CRIMSON = mat('red', { finish: 'paint', levelBias: -0.35 });
const BLUE = mat('blue');
const NAVY = mat('blue', { finish: 'metal', levelBias: -0.45 });
const YELLOW = mat('yellow');
const GOLD = mat('yellow', { finish: 'metal' });
const BRASS = mat('animal-gold', { finish: 'metal' });
const GREEN = mat('green');
const ORANGE = mat('orange');
const PURPLE = mat('purple');
const STEEL = mat('steel', { finish: 'metal' });
const IRON = mat('steel', { finish: 'metal', levelBias: -0.75 });
const CHROME = mat('white', { finish: 'metal' });
const MAHOGANY = mat('wood', { finish: 'wood', levelBias: -0.45 });
const TIMBER = mat('timber', { finish: 'wood' });
const CHESTNUT = mat('animal-chestnut', { finish: 'paint' });
const PALOMINO = mat('animal-gold', { finish: 'paint' });
const DAPPLE = mat('animal-slate', { finish: 'paint' });
const GLASS = mat('glass', { finish: 'glass' });
const MIRROR = mat('glass', { finish: 'metal', levelBias: 0.45 });
const STONE = mat('stone', { finish: 'masonry' });
const PAVING = mat('paving', { finish: 'masonry' });
const GLOOM = mat('gloom');
const LAMP = mat('yellow', { fixedLevel: 4 });
const WATER_POOL = mat('signal', { finish: 'glass' });
const PHANTOM = mat('foam', { fixedLevel: 4 });

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** 24-bit weathered painted/metallic architectural miniature material (PR #340 standard). */
function archMat(
  rampName: string,
  base: Rgb,
  options: { finish?: Material['finish']; grain?: number; seed?: number; levelBias?: number } = {},
): Material {
  const gAmt = options.grain ?? 14;
  const seed = options.seed ?? 37;
  return material(ramp(rampName), {
    ...(options.finish ? { finish: options.finish } : {}),
    ...(options.levelBias !== undefined ? { levelBias: options.levelBias } : {}),
    rgbShader: ([x, y, z]) => {
      const gx = Math.floor((x + 4) * 34);
      const gy = Math.floor((y + 4) * 34);
      const gz = Math.floor((z / PHYSICAL_Z + 2) * 34);
      const n = (hash2(gx * 19 + gz, gy * 23 - gz, seed) - 0.5) * gAmt;
      return [clampByte(base[0] + n), clampByte(base[1] + n * 0.97), clampByte(base[2] + n * 0.92)];
    },
  });
}

/** 24-bit harmonized architectural & fairground miniature palette for the upgraded flagship rides. */
const F_IRON = archMat('steel', [62, 70, 82], { finish: 'metal', grain: 14, seed: 11 });
const F_MARITIME_STEEL = archMat('steel', [84, 96, 112], { finish: 'metal', grain: 16, seed: 12 });
const F_STEEL = archMat('steel', [132, 142, 156], { finish: 'metal', grain: 16, seed: 13 });
const F_CHROME = archMat('white', [194, 198, 202], { finish: 'metal', grain: 10, seed: 17 });
const F_BRASS = archMat('animal-gold', [194, 156, 74], { finish: 'metal', grain: 14, seed: 19 });
const F_COPPER = archMat('orange', [174, 104, 64], { finish: 'metal', grain: 16, seed: 23 });
const F_CREAM = archMat('animal-ivory', [208, 198, 176], { finish: 'paint', grain: 12, seed: 29 });
const F_CRIMSON = archMat('red', [164, 60, 52], { finish: 'paint', grain: 14, seed: 31 });
const F_BURGUNDY = archMat('red', [116, 44, 48], { finish: 'paint', grain: 14, seed: 37 });
const F_NAVY = archMat('blue', [58, 80, 110], { finish: 'paint', grain: 14, seed: 41 });
const F_SLATE_BLUE = archMat('blue', [84, 110, 142], { finish: 'paint', grain: 14, seed: 43 });
const F_FOREST = archMat('green', [66, 112, 70], { finish: 'paint', grain: 14, seed: 47 });
const F_TEAL = archMat('signal', [70, 130, 124], { finish: 'paint', grain: 14, seed: 53 });
const F_OCHRE = archMat('animal-gold', [206, 162, 74], { finish: 'paint', grain: 14, seed: 59 });
const F_CORAL = archMat('orange', [186, 104, 66], { finish: 'paint', grain: 14, seed: 61 });
const F_PLUM = archMat('purple', [106, 78, 118], { finish: 'paint', grain: 14, seed: 67 });
const F_WALNUT = archMat('wood', [94, 62, 42], { finish: 'wood', grain: 18, seed: 71 });
const F_OAK = archMat('wood', [136, 94, 58], { finish: 'wood', grain: 18, seed: 73 });
const F_STONE = archMat('stone', [156, 152, 142], { finish: 'masonry', grain: 22, seed: 79 });
const F_STONE_DARK = archMat('stone', [110, 108, 104], { finish: 'masonry', grain: 20, seed: 83 });
const F_LIMESTONE = archMat('animal-ivory', [192, 182, 160], {
  finish: 'masonry',
  grain: 18,
  seed: 89,
});
const F_BRICK = archMat('brick', [152, 78, 60], { finish: 'masonry', grain: 22, seed: 97 });

/** Weathered clinker-planked timber hull for Swinging Ship. */
const SHIP_PLANK_HULL = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const strake = (z / PHYSICAL_Z + 2) * 14;
    const row = Math.floor(strake);
    const fz = strake - row;
    const seam = fz < 0.14 ? -32 : fz > 0.84 ? 14 : 0;
    const grain =
      (hash2(Math.floor((y + 4) * 26), row * 3 + Math.floor((x + 2) * 8), 41) - 0.5) * 16;
    const boardVar = (hash2(row, Math.floor((y + 4) * 2.4), 43) - 0.5) * 18;
    const d = seam + grain + boardVar;
    return [clampByte(142 + d), clampByte(92 + d * 0.82), clampByte(54 + d * 0.68)];
  },
});

const SHIP_KEEL_DARK = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const strake = (z / PHYSICAL_Z + 2) * 14;
    const row = Math.floor(strake);
    const fz = strake - row;
    const seam = fz < 0.14 ? -24 : 0;
    const grain =
      (hash2(Math.floor((y + 4) * 24), row * 3 + Math.floor((x + 2) * 8), 47) - 0.5) * 14;
    const d = seam + grain;
    return [clampByte(96 + d), clampByte(62 + d * 0.8), clampByte(42 + d * 0.68)];
  },
});

/** Weathered boardwalk pier planking for Swinging Ship & Ferris Wheel decks. */
const DOCK_PLANKS = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y]) => {
    const plank = (y + 4) * 12;
    const row = Math.floor(plank);
    const fy = plank - row;
    const joint = ((x + 4) * 2.5 + (row & 1) * 0.5) % 1;
    const seam = fy < 0.14 || joint < 0.05 ? -30 : fy > 0.84 ? 10 : 0;
    const grain = (hash2(Math.floor((x + 4) * 32), Math.floor(plank * 2), 53) - 0.5) * 16;
    const boardVar = (hash2(row, Math.floor((x + 4) * 2.5), 59) - 0.5) * 18;
    const d = seam + grain + boardVar;
    return [clampByte(142 + d), clampByte(108 + d * 0.88), clampByte(74 + d * 0.72)];
  },
});

/** Radial weathered stone & warm timber fairground turntable deck (Twist). */
const FAIR_DECK_PAVERS = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x) + Math.PI;
    const ring = Math.floor(r * 5.2);
    const fr = r * 5.2 - ring;
    const seg = Math.floor((a / (Math.PI * 2)) * 16 + (ring & 1) * 0.5);
    const fa = (a / (Math.PI * 2)) * 16 + (ring & 1) * 0.5 - seg;
    const joint = fr < 0.1 || fa < 0.08;
    const tileVar = (hash2(seg, ring, 61) - 0.5) * 22;
    const grit = (hash2(Math.floor((x + 4) * 36), Math.floor((y + 4) * 36), 67) - 0.5) * 12;
    const d = joint ? -26 : tileVar + grit;
    return [clampByte(146 + d), clampByte(138 + d * 0.96), clampByte(120 + d * 0.9)];
  },
});

/** Moody weathered Victorian dark-aubergine clapboard siding (Haunted House — zero neon purple!). */
const MANOR_CLAPBOARD = material(ramp('purple'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z + 2) * 18;
    const row = Math.floor(course);
    const frac = course - row;
    const grain = (hash2(Math.floor((x + y + 4) * 24), row * 3, 71) - 0.5) * 12;
    const plankVar = (hash2(row, Math.floor((x + y + 4) * 2), 73) - 0.5) * 14;
    const lap = frac < 0.18 ? -26 : frac > 0.82 ? 10 : 0;
    const d = grain + plankVar + lap;
    return [clampByte(76 + d), clampByte(62 + d * 0.94), clampByte(86 + d * 1.04)];
  },
});

/** Overlapping weathered charcoal-blue slate shingles with subtle moss flecks (Haunted House roof). */
const MANOR_SLATE_SHINGLES = material(ramp('animal-slate'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z + 2) * 19;
    const row = Math.floor(course);
    const fz = course - row;
    const across = (x + y + 4) * 9.5 + (row & 1) * 0.5;
    const col = Math.floor(across);
    const fx = across - col;
    const seam = fz < 0.16 || fx < 0.11;
    const tileVar = (hash2(col, row, 79) - 0.5) * 22;
    const moss = hash2(col, row, 83) > 0.84 ? 1 : 0;
    const lip = seam ? -28 : fz > 0.82 ? 12 : 0;
    return [
      clampByte(86 + tileVar + lip - moss * 12),
      clampByte(96 + tileVar * 0.96 + lip + moss * 14),
      clampByte(108 + tileVar * 0.92 + lip - moss * 10),
    ];
  },
});

/** Mossy weathered ashlar foundation & courtyard cobblestones (Haunted House). */
const MANOR_STONE = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z + 2) * 14;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y + 4) * 5.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    if (fz < 0.14 || fx < 0.1) return [78, 80, 82];
    const tone = (hash2(col, row, 89) - 0.5) * 24;
    const damp = z / PHYSICAL_Z < 0.16 ? -16 : 0;
    const moss = z / PHYSICAL_Z < 0.22 && hash2(col, row, 97) > 0.68 ? 1 : 0;
    return [
      clampByte(138 + tone + damp - moss * 16),
      clampByte(136 + tone + damp + moss * 12),
      clampByte(126 + tone + damp - moss * 12),
    ];
  },
});

const MANOR_COBBLES = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 4) * 8);
    const fy = (y + 4) * 8 - row;
    const col = Math.floor((x + 4) * 7 + (row & 1) * 0.5);
    const fx = (x + 4) * 7 + (row & 1) * 0.5 - col;
    const joint = fy < 0.15 || fx < 0.12;
    const tone = (hash2(col, row, 101) - 0.5) * 26;
    const moss = joint && hash2(col, row, 103) > 0.62 ? 1 : 0;
    if (joint)
      return [clampByte(68 - moss * 10), clampByte(72 + moss * 14), clampByte(70 - moss * 10)];
    return [clampByte(116 + tone), clampByte(112 + tone * 0.96), clampByte(104 + tone * 0.92)];
  },
});

/** Leaded flickering candlelit & spectral-mist Gothic manor windows. */
const EERIE_CANDLE = material(ramp('orange'), {
  fixedLevel: 3,
  rgbShader: ([x, y, z]) => {
    const lz = (z / PHYSICAL_Z + 2) * 14;
    const diag = Math.abs((((x + y + 4) * 14 + lz) % 2) - 1);
    const lead = diag < 0.12 ? -64 : 0;
    const glow = Math.max(0, Math.min(1, 0.5 + 0.5 * Math.sin(lz * 1.4)));
    return [
      clampByte(188 + glow * 30 + lead),
      clampByte(124 + glow * 26 + lead * 0.9),
      clampByte(54 + glow * 14 + lead * 0.6),
    ];
  },
});

const EERIE_MIST = material(ramp('signal'), {
  fixedLevel: 3,
  rgbShader: ([x, y, z]) => {
    const lz = (z / PHYSICAL_Z + 2) * 14;
    const diag = Math.abs((((x + y + 4) * 14 + lz) % 2) - 1);
    const lead = diag < 0.12 ? -56 : 0;
    return [clampByte(88 + lead), clampByte(148 + lead), clampByte(126 + lead)];
  },
});

/** Overlapping painted clapboard courses for the Spiral Slide lighthouse tower. */
const SLIDE_CLAPBOARD_CREAM = material(ramp('animal-ivory'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z + 2) * 18;
    const row = Math.floor(course);
    const frac = course - row;
    const lap = frac < 0.17 ? -28 : frac > 0.82 ? 12 : 0;
    const grain = (hash2(Math.floor((x + y + 4) * 24), row * 3, 107) - 0.5) * 12;
    const d = lap + grain;
    return [clampByte(192 + d), clampByte(182 + d * 0.96), clampByte(160 + d * 0.9)];
  },
});

const SLIDE_CLAPBOARD_CRIMSON = material(ramp('red'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z + 2) * 18;
    const row = Math.floor(course);
    const frac = course - row;
    const lap = frac < 0.17 ? -28 : frac > 0.82 ? 10 : 0;
    const grain = (hash2(Math.floor((x + y + 4) * 24), row * 3, 109) - 0.5) * 12;
    const d = lap + grain;
    return [clampByte(144 + d), clampByte(56 + d * 0.8), clampByte(50 + d * 0.75)];
  },
});

/** Burnished golden-honey enamel slide chute (replaces harsh neon yellow). */
const SLIDE_CHUTE_POLISHED = archMat('animal-gold', [212, 168, 76], {
  finish: 'metal',
  grain: 12,
  seed: 113,
});

/** Woven vintage fairground canvas tent fabric for canopies (Spiral Slide, Ferris Wheel). */
function wovenCanvas(rampName: string, base: Rgb, seed: number): Material {
  return material(ramp(rampName), {
    rgbShader: ([x, y, z]) => {
      const weave =
        (hash2(Math.floor((x + 4) * 48), Math.floor((y + z / PHYSICAL_Z + 4) * 48), seed) - 0.5) *
        14;
      const crease = Math.sin((x + y) * 18) * 7;
      const d = weave + crease;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.96), clampByte(base[2] + d * 0.92)];
    },
  });
}

const CANVAS_CRIMSON = wovenCanvas('red', [146, 56, 50], 127);
const CANVAS_CREAM = wovenCanvas('animal-ivory', [194, 184, 160], 131);

/** Deep tinted architectural observation glass with warm sunlit diagonal sky reflection. */
const PANORAMIC_GLASS = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = ((x + y + 4) * 4.6 + (z / PHYSICAL_Z) * 4.2) % 1;
    const glint = diag > 0.18 && diag < 0.36 ? 48 : diag > 0.42 && diag < 0.48 ? 22 : 0;
    return [clampByte(62 + glint), clampByte(94 + glint * 1.08), clampByte(118 + glint * 1.15)];
  },
});

const TAU = Math.PI * 2;

/** Cone or truncated cone whose side panels alternate between two materials. */
export function stripedCone(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r0: number,
  r1: number,
  segments: number,
  a: Material,
  b: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    out.push(
      ...quad(
        [
          [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, z0],
          [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0, z0],
          [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1, z1],
          [cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1, z1],
        ],
        i % 2 === 0 ? a : b,
      ),
    );
  }
  return out;
}

/** Slim vertical post. */
function post(
  x: number,
  y: number,
  z0: number,
  z1: number,
  radius: number,
  m: Material,
  segments = 6,
): Mesh {
  return cylinder(x, y, z0, z1, radius, radius, segments, m);
}

/** Circular hoop built from connected beams (for moldings, handrails, and compression rings). */
function ringHoop(
  cx: number,
  cy: number,
  z: number,
  radius: number,
  segments: number,
  width: number,
  m: Material,
  depth = width,
  phase = 0,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const a0 = phase + (i / segments) * TAU;
    const a1 = phase + ((i + 1) / segments) * TAU;
    out.push(
      ...beam(
        [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, z],
        [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius, z],
        width,
        m,
        depth,
      ),
    );
  }
  return out;
}

/** Ring of glowing fairground lightbulbs with optional animated chasing twinkle. */
function bulbRing(
  cx: number,
  cy: number,
  z: number,
  radius: number,
  count: number,
  bulbSize: number,
  frame: number,
  phase = 0,
  stride = 3,
): Mesh {
  const out: Mesh = [];
  const f = Math.max(frame, 0);
  for (let i = 0; i < count; i++) {
    const a = phase + (i / count) * TAU;
    const bx = cx + Math.cos(a) * radius;
    const by = cy + Math.sin(a) * radius;
    const bright = frame < 0 ? i % 2 === 0 : (i + f) % stride !== 0;
    out.push(...bead([bx, by, z], bulbSize, bulbSize * 0.9, bright ? LAMP : GOLD));
  }
  return out;
}

/** Smooth turned solid of revolution (finials, urns, domes, turret caps). */
function lathe(
  cx: number,
  cy: number,
  profile: ReadonlyArray<readonly [radius: number, z: number]>,
  segments: number,
  m: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, z0] = profile[i]!;
    const [r1, z1] = profile[i + 1]!;
    out.push(
      ...cylinder(cx, cy, z0, z1, r0, r1, segments, m, {
        capTop: i + 2 === profile.length && r1 > 0.005,
        capBottom: i === 0 && r0 > 0.005,
      }),
    );
  }
  return out;
}

/** Line of chasing fairground bulbs between two 3D endpoints. */
function bulbLine(
  from: Vec3,
  to: Vec3,
  count: number,
  bulbSize: number,
  frame: number,
  stride = 3,
): Mesh {
  const out: Mesh = [];
  const f = Math.max(frame, 0);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const p: Vec3 = [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
      from[2] + (to[2] - from[2]) * t,
    ];
    const lit = frame < 0 ? i % 2 === 0 : (i + f) % stride !== 0;
    out.push(...bead(p, bulbSize, bulbSize * 0.9, lit ? LAMP : GOLD));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 1. Merry-Go-Round, 3 x 3 — Ornate Victorian Carousel

const MGR_RADIUS = 1.43;
const MGR_DECK = 0.135;
const MGR_SOFFIT_Z = 0.87;
const MGR_CANOPY_RADIUS = 1.32;

/** Sculpted prancing carousel horse facing +x in local coordinates, centred on its brass pole. */
function carouselHorse(
  x: number,
  y: number,
  z: number,
  heading: number,
  coat: Material,
  mane: Material,
  saddle: Material,
  strideSign: number,
): Mesh {
  const parts: Mesh = [
    // Muscular barrel torso: chest, midsection, rounded croup (bold, readable carousel silhouette)
    ...beam([-0.17, 0, 0.175], [0.17, 0, 0.21], 0.138, coat, 0.158),
    ...bead([0.13, 0, 0.212], 0.08, 0.086, coat),
    ...bead([-0.138, 0, 0.19], 0.078, 0.082, coat),
    // Gracefully arched swan neck (two angled segments)
    ...beam([0.125, 0, 0.232], [0.225, 0, 0.365], 0.098, coat, 0.108),
    ...beam([0.205, 0, 0.35], [0.258, 0, 0.435], 0.082, coat, 0.092),
    // Sculpted head & tapered muzzle tilted proudly forward
    ...beam([0.235, 0, 0.42], [0.365, 0, 0.37], 0.086, coat, 0.082),
    ...beam([0.32, 0, 0.382], [0.39, 0, 0.342], 0.06, coat, 0.058),
    // Carved flowing mane crest along the neck arch
    ...beam([0.098, 0, 0.262], [0.192, 0, 0.41], 0.054, mane, 0.076),
    ...beam([0.18, 0, 0.395], [0.238, 0, 0.455], 0.046, mane, 0.062),
    // Flowing S-curved carved tail
    ...beam([-0.195, 0, 0.21], [-0.285, 0, 0.165], 0.052, mane, 0.06),
    ...beam([-0.275, 0, 0.168], [-0.312, 0, 0.072], 0.044, mane, 0.05),
    // Golden bridle, breastplate strap & reins
    ...beam([0.32, -0.048, 0.378], [0.32, 0.048, 0.378], 0.026, GOLD),
    ...beam([0.16, -0.064, 0.22], [0.16, 0.064, 0.22], 0.028, GOLD),
    // Ornate jewel-toned Victorian saddle blanket, cantle & golden trim
    ...box([-0.1, -0.094, 0.168], [0.095, 0.094, 0.255], saddle),
    ...box([-0.105, -0.098, 0.25], [0.098, 0.098, 0.276], GOLD),
    ...box([-0.096, -0.078, 0.27], [-0.032, 0.078, 0.316], saddle),
    ...box([0.048, -0.072, 0.27], [0.094, 0.072, 0.305], GOLD),
  ];

  // Ears and dynamic prancing / galloping legs
  for (const side of [-1, 1]) {
    const sy = side * 0.048;
    const frontLift = side * strideSign > 0 ? 0.08 : 0.018;
    const frontReach = side * strideSign > 0 ? 0.285 : 0.195;
    parts.push(
      // Pointed upright ears
      ...beam([0.248, sy * 0.8, 0.43], [0.232, sy * 0.9, 0.495], 0.026, coat),
      // Front upper leg -> bent knee -> prancing lower shin & dark hoof
      ...beam([0.125, sy, 0.172], [0.205, sy, 0.105 + frontLift], 0.048, coat),
      ...beam(
        [0.205, sy, 0.105 + frontLift],
        [frontReach, sy, 0.028 + frontLift * 0.72],
        0.042,
        coat,
      ),
      ...box(
        [frontReach - 0.024, sy - 0.022, 0.012 + frontLift * 0.72],
        [frontReach + 0.026, sy + 0.022, 0.042 + frontLift * 0.72],
        MAHOGANY,
      ),
      // Extended hind leg -> angled hock -> lower cannon & hoof
      ...beam([-0.138, sy, 0.168], [-0.21, sy, 0.088], 0.048, coat),
      ...beam([-0.21, sy, 0.088], [-0.26, sy, 0.02], 0.042, coat),
      ...box([-0.28, sy - 0.022, 0.005], [-0.232, sy + 0.022, 0.036], MAHOGANY),
    );
  }
  return translateMesh(rotateZ(parts, heading), x, y, z);
}

/** Merry-go-round; `frame` 0..7 turns the carousel and bobs the horses. */
export function merryGoRound(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);
  const turn = (f * Math.PI) / 24;

  // --- Stepped Mahogany, Crimson & Brass Victorian Platform (rich dark contrast so horses pop!) ---
  mesh.push(
    // Broad carved dark-stone & mahogany outer step plinth
    ...cylinder(0, 0, 0, 0.048, MGR_RADIUS, MGR_RADIUS, 24, MAHOGANY, { capBottom: true }),
    // Deep crimson carved skirting drum with dark iron toe-kick
    ...cylinder(
      0,
      0,
      0.048,
      MGR_DECK - 0.018,
      MGR_RADIUS - 0.055,
      MGR_RADIUS - 0.055,
      24,
      CRIMSON,
      {
        capBottom: true,
      },
    ),
    // Warm inlaid planked timber riding floor with dark mahogany inlay border
    ...cylinder(
      0,
      0,
      MGR_DECK - 0.018,
      MGR_DECK,
      MGR_RADIUS - 0.07,
      MGR_RADIUS - 0.07,
      24,
      TIMBER,
      {
        capBottom: true,
      },
    ),
    // Crisp mahogany & brass concentric floor inlay rings
    ...ringHoop(0, 0, 0.05, MGR_RADIUS - 0.035, 24, 0.022, GOLD),
    ...ringHoop(0, 0, MGR_DECK - 0.006, MGR_RADIUS - 0.065, 24, 0.028, MAHOGANY),
    ...ringHoop(0, 0, MGR_DECK + 0.004, 1.07, 24, 0.02, MAHOGANY, 0.01),
    ...ringHoop(0, 0, MGR_DECK + 0.004, 0.7, 16, 0.018, GOLD, 0.01),
  );
  // Spaced turned brass perimeter stanchion posts & crimson velvet barrier ropes (with wide boarding gaps)
  const stanchions = 12;
  for (let i = 0; i < stanchions; i++) {
    const a = (i / stanchions) * TAU;
    const aNext = ((i + 1) / stanchions) * TAU;
    const px = Math.cos(a) * 1.33;
    const py = Math.sin(a) * 1.33;
    mesh.push(
      ...post(px, py, MGR_DECK, MGR_DECK + 0.135, 0.022, GOLD, 5),
      ...bead([px, py, MGR_DECK + 0.15], 0.03, 0.03, BRASS),
    );
    // Swagged crimson velvet rope between alternating posts, leaving 4 grand entryways open
    if (i % 3 !== 0) {
      const mx = Math.cos((a + aNext) * 0.5) * 1.32;
      const my = Math.sin((a + aNext) * 0.5) * 1.32;
      mesh.push(
        ...beam([px, py, MGR_DECK + 0.11], [mx, my, MGR_DECK + 0.075], 0.022, CRIMSON),
        ...beam(
          [mx, my, MGR_DECK + 0.075],
          [Math.cos(aNext) * 1.33, Math.sin(aNext) * 1.33, MGR_DECK + 0.11],
          0.022,
          CRIMSON,
        ),
      );
    }
  }

  // --- Radiant Richly Panelled Center Band Organ Drum (wider & brighter so visible between horses!) ---
  mesh.push(
    // Carved mahogany wainscot pedestal & brass baseboard
    ...cylinder(0, 0, MGR_DECK, MGR_DECK + 0.1, 0.5, 0.47, 12, MAHOGANY),
    ...ringHoop(0, 0, MGR_DECK + 0.1, 0.48, 12, 0.032, GOLD, 0.028, turn),
    // Core cream & crimson panelled organ drum
    ...cylinder(0, 0, MGR_DECK + 0.1, MGR_SOFFIT_Z - 0.06, 0.455, 0.455, 12, CREAM, {
      phase: turn,
    }),
    // Carved crown entablature & warm glowing cornice
    ...cylinder(0, 0, MGR_SOFFIT_Z - 0.065, MGR_SOFFIT_Z, 0.495, 0.515, 12, CRIMSON, {
      phase: turn,
    }),
    ...ringHoop(0, 0, MGR_SOFFIT_Z - 0.065, 0.49, 12, 0.032, GOLD, 0.028, turn),
  );
  // 12 rotating faces: alternating gleaming mirrored alcoves & gilded organ-pipe scenic plaques
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + turn;
    const faceAngle = a + Math.PI / 12;
    const fx = Math.cos(faceAngle) * 0.445;
    const fy = Math.sin(faceAngle) * 0.445;
    mesh.push(
      ...post(
        Math.cos(a) * 0.472,
        Math.sin(a) * 0.472,
        MGR_DECK + 0.1,
        MGR_SOFFIT_Z - 0.06,
        0.024,
        GOLD,
        5,
      ),
    );

    if (i % 2 === 0) {
      mesh.push(
        ...orientedBox(fx, fy, MGR_DECK + 0.12, 0.038, 0.185, 0.52, faceAngle, GOLD),
        ...orientedBox(
          Math.cos(faceAngle) * 0.46,
          Math.sin(faceAngle) * 0.46,
          MGR_DECK + 0.15,
          0.026,
          0.142,
          0.45,
          faceAngle,
          MIRROR,
        ),
        ...bead(
          [Math.cos(faceAngle) * 0.485, Math.sin(faceAngle) * 0.485, MGR_SOFFIT_Z - 0.035],
          0.032,
          0.03,
          LAMP,
        ),
      );
    } else {
      const plaqueMat = i % 4 === 1 ? CRIMSON : NAVY;
      mesh.push(
        ...orientedBox(fx, fy, MGR_DECK + 0.12, 0.04, 0.185, 0.52, faceAngle, GOLD),
        ...orientedBox(
          Math.cos(faceAngle) * 0.462,
          Math.sin(faceAngle) * 0.462,
          MGR_DECK + 0.15,
          0.028,
          0.144,
          0.45,
          faceAngle,
          plaqueMat,
        ),
      );
      for (const pIdx of [-1, 0, 1]) {
        const pipeA = faceAngle + pIdx * 0.1;
        const pipeTop = MGR_DECK + (pIdx === 0 ? 0.57 : 0.49);
        mesh.push(
          ...post(
            Math.cos(pipeA) * 0.48,
            Math.sin(pipeA) * 0.48,
            MGR_DECK + 0.19,
            pipeTop,
            0.018,
            GOLD,
            4,
          ),
        );
      }
    }
  }

  // --- Two Concentric Rings of Distinctly Sculpted Galloping Carousel Horses ---
  const horseStyles: ReadonlyArray<readonly [coat: Material, mane: Material, saddle: Material]> = [
    [IVORY, GOLD, CRIMSON],
    [CHESTNUT, CREAM, BLUE],
    [PALOMINO, IVORY, GREEN],
    [DAPPLE, WHITE, PURPLE],
    [WHITE, GOLD, NAVY],
    [CHESTNUT, GOLD, CRIMSON],
  ];
  const rings: ReadonlyArray<{ count: number; radius: number }> = [
    { count: 12, radius: 1.07 },
    { count: 6, radius: 0.72 },
  ];
  rings.forEach(({ count, radius }, ring) => {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + turn + ring * 0.26;
      const cx = Math.cos(angle) * radius;
      const cy = Math.sin(angle) * radius;
      // Distinct alternating bobbing heights across animation frames
      const bob = 0.03 + 0.155 * (1 + Math.sin(i * 1.9 + f * 0.8 + ring * 1.4)) * 0.5;
      const [coat, mane, saddle] = horseStyles[(i + ring * 2) % horseStyles.length]!;
      mesh.push(...post(cx, cy, MGR_DECK, MGR_SOFFIT_Z, 0.024, GOLD, 5));
      mesh.push(
        ...carouselHorse(
          cx,
          cy,
          MGR_DECK + 0.03 + bob,
          angle + Math.PI / 2,
          coat,
          mane,
          saddle,
          i % 2 === 0 ? 1 : -1,
        ),
      );
    }
  });

  // --- Grand Tall Victorian Scalloped Rounding-Board Fascia & Ogee Striped Tent Canopy ---
  const lip = MGR_CANOPY_RADIUS;
  const friezeTop = MGR_SOFFIT_Z + 0.165;
  mesh.push(
    // Warm slatted timber interior canopy soffit
    ...cylinder(
      0,
      0,
      MGR_SOFFIT_Z - 0.02,
      MGR_SOFFIT_Z + 0.01,
      lip - 0.03,
      lip - 0.03,
      24,
      TIMBER,
      {
        capBottom: true,
      },
    ),
    // Tall rich royal-crimson & deep-navy Victorian rounding-board frieze drum (0.165 tall!)
    ...stripedCone(0, 0, MGR_SOFFIT_Z, friezeTop, lip, lip + 0.025, 24, CRIMSON, NAVY),
    // Bold protruding upper & lower turned gold crown moldings framing the dark frieze
    ...ringHoop(0, 0, friezeTop + 0.005, lip + 0.032, 24, 0.04, GOLD),
    ...ringHoop(0, 0, MGR_SOFFIT_Z + 0.005, lip + 0.022, 24, 0.034, GOLD),
    // Graceful 3-tier ogee-bell crimson & ivory striped tent canopy
    ...stripedCone(0, 0, friezeTop, friezeTop + 0.105, lip + 0.005, 0.92, 24, RED, IVORY),
    ...stripedCone(0, 0, friezeTop + 0.105, friezeTop + 0.21, 0.92, 0.48, 24, RED, IVORY),
    ...stripedCone(0, 0, friezeTop + 0.21, friezeTop + 0.295, 0.48, 0.16, 24, RED, IVORY),
    // Bold 3-tier Victorian royal-crimson & gold crown cupola finial at the apex (z up to 1.49 <= 1.50)
    ...lathe(
      0,
      0,
      [
        [0.21, friezeTop + 0.285],
        [0.185, friezeTop + 0.325],
        [0.135, friezeTop + 0.34],
        [0.155, friezeTop + 0.39],
        [0.095, friezeTop + 0.415],
        [0.028, friezeTop + 0.455],
      ],
      12,
      GOLD,
    ),
    ...cylinder(0, 0, friezeTop + 0.33, friezeTop + 0.382, 0.142, 0.142, 12, CRIMSON),
    ...ringHoop(0, 0, friezeTop + 0.325, 0.195, 12, 0.026, LAMP),
    // Fluttering red-and-gold pennant flag at the crown spire
    ...polygon(
      [
        [0, 0, friezeTop + 0.455],
        [0.24, 0.04, friezeTop + 0.422],
        [0, 0, friezeTop + 0.388],
      ],
      RED,
    ),
    ...polygon(
      [
        [0, 0, friezeTop + 0.436],
        [0.18, 0.03, friezeTop + 0.422],
        [0, 0, friezeTop + 0.408],
      ],
      GOLD,
    ),
  );

  // 16 ornate Victorian rounding-board crests, baroque upper cartouches, scallops & glowing bulbs
  const scallops = 16;
  for (let i = 0; i < scallops; i++) {
    const a = (i / scallops) * TAU;
    const rim = (t: number, z: number, radius = lip + 0.028): Vec3 => [
      Math.cos(a + (t / (scallops * 2)) * TAU) * radius,
      Math.sin(a + (t / (scallops * 2)) * TAU) * radius,
      z,
    ];
    mesh.push(
      // Protruding ornate baroque crest cartouche rising ABOVE the cornice eaves!
      ...polygon(
        [
          rim(-0.72, friezeTop - 0.01, lip + 0.034),
          rim(0.72, friezeTop - 0.01, lip + 0.034),
          rim(0.42, friezeTop + 0.068, lip + 0.028),
          rim(0, friezeTop + 0.088, lip + 0.024),
          rim(-0.42, friezeTop + 0.068, lip + 0.028),
        ],
        GOLD,
      ),
      ...polygon(
        [
          rim(-0.46, friezeTop + 0.005, lip + 0.04),
          rim(0.46, friezeTop + 0.005, lip + 0.04),
          rim(0, friezeTop + 0.062, lip + 0.034),
        ],
        i % 2 === 0 ? CRIMSON : NAVY,
      ),
      // Carved gold scrollwork diamond plaque set against the deep crimson/navy frieze
      ...polygon(
        [
          rim(-0.55, MGR_SOFFIT_Z + 0.085, lip + 0.036),
          rim(0, MGR_SOFFIT_Z + 0.14, lip + 0.038),
          rim(0.55, MGR_SOFFIT_Z + 0.085, lip + 0.036),
          rim(0, MGR_SOFFIT_Z + 0.03, lip + 0.036),
        ],
        GOLD,
      ),
      // Hanging scalloped gold valance fringe with dark crimson/navy inner medallion
      ...polygon(
        [
          rim(-1, MGR_SOFFIT_Z + 0.015),
          rim(1, MGR_SOFFIT_Z + 0.015),
          rim(0.84, MGR_SOFFIT_Z - 0.04),
          rim(0.42, MGR_SOFFIT_Z - 0.078),
          rim(0, MGR_SOFFIT_Z - 0.09),
          rim(-0.42, MGR_SOFFIT_Z - 0.078),
          rim(-0.84, MGR_SOFFIT_Z - 0.04),
        ],
        GOLD,
      ),
      ...polygon(
        [
          rim(-0.72, MGR_SOFFIT_Z + 0.004, lip + 0.036),
          rim(0.72, MGR_SOFFIT_Z + 0.004, lip + 0.036),
          rim(0.46, MGR_SOFFIT_Z - 0.048, lip + 0.036),
          rim(0, MGR_SOFFIT_Z - 0.064, lip + 0.036),
          rim(-0.46, MGR_SOFFIT_Z - 0.048, lip + 0.036),
        ],
        i % 2 === 0 ? NAVY : CRIMSON,
      ),
      ...bead(rim(1, MGR_SOFFIT_Z - 0.042, lip + 0.032), 0.024, 0.028, GOLD),
    );
    // Raised golden structural roof ribs radiating from eaves to the crown cupola
    if (i % 2 === 0) {
      mesh.push(
        ...beam(
          rim(-1, friezeTop + 0.008, lip + 0.01),
          rim(-1, friezeTop + 0.11, 0.925),
          0.024,
          GOLD,
        ),
        ...beam(rim(-1, friezeTop + 0.11, 0.925), rim(-1, friezeTop + 0.215, 0.485), 0.022, GOLD),
        ...beam(rim(-1, friezeTop + 0.215, 0.485), rim(-1, friezeTop + 0.3, 0.165), 0.02, GOLD),
      );
    }
  }
  // Dual rings of bright glowing warm fairground lightbulbs popping against the dark rounding board!
  mesh.push(
    ...bulbRing(0, 0, MGR_SOFFIT_Z + 0.088, lip + 0.052, 16, 0.038, frame, 0, 4),
    ...bulbRing(0, 0, MGR_SOFFIT_Z - 0.035, lip + 0.048, 16, 0.03, frame + 1, Math.PI / 16, 3),
  );

  return mesh;
}

/** Seats of the merry-go-round riders for operating frame `frame` (0..7). */
export function merryGoRoundSeats(frame: number): Vec3[] {
  const turn = (frame * Math.PI) / 24;
  return Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * TAU + turn;
    const bob = 0.03 + 0.155 * (1 + Math.sin(i * 1.9 + frame * 0.8)) * 0.5;
    return [Math.cos(angle) * 1.07, Math.sin(angle) * 1.07, MGR_DECK + 0.03 + bob + 0.22] as Vec3;
  });
}

// ---------------------------------------------------------------------------------------------
// 2. Swinging Ship, 1 x 5 (long axis y) — Sculpted Pirate Galleon & Truss Trestles

export const SHIP_AXLE_Z = 3.4;
const SHIP_ARM = 1.9;
export const SHIP_MAX_SWING_DEGREES = 60;

/** Frames in a swing between two extremes and in the start-up and wind-down swings. */
const SHIP_SWING_FRAMES = 12;
const SHIP_ENDPOINT_SWING_FRAMES = 6;

function swingingShipProfile(): number[] {
  const extremes = [
    0,
    20,
    -32,
    44,
    -54,
    SHIP_MAX_SWING_DEGREES,
    -SHIP_MAX_SWING_DEGREES,
    SHIP_MAX_SWING_DEGREES,
    -SHIP_MAX_SWING_DEGREES,
    52,
    -36,
    18,
    0,
  ];
  const angles = [0];
  for (let i = 1; i < extremes.length; i++) {
    const from = extremes[i - 1]!;
    const to = extremes[i]!;
    const frames =
      i === 1 || i === extremes.length - 1 ? SHIP_ENDPOINT_SWING_FRAMES : SHIP_SWING_FRAMES;
    for (let step = 1; step <= frames; step++) {
      angles.push(from + ((to - from) * (1 - Math.cos((step / frames) * Math.PI))) / 2);
    }
  }
  return angles;
}

export const SHIP_SWING_DEGREES = swingingShipProfile();

function shipHull(): Mesh {
  const mesh: Mesh = [];
  const stations = 16;
  const length = 1.78;
  // Every vertex strictly inside abs(x) <= 0.340 for swinging-ship.test.ts clearance!
  const section = (t: number): Vec3[] => {
    const y = t * length;
    const endCurve = Math.abs(t) ** 3;
    const rise = endCurve * 0.62;
    const width = 0.315 * (1 - 0.52 * endCurve);
    const sideTop = 0.42 + rise;
    const waistZ = 0.2 + rise * 0.4;
    return [
      [-width, y, sideTop],
      [-width * 0.94, y, waistZ],
      [-width * 0.7, y, 0.055],
      [width * 0.7, y, 0.055],
      [width * 0.94, y, waistZ],
      [width, y, sideTop],
    ];
  };
  for (let i = 0; i < stations; i++) {
    const t0 = (i / stations) * 2 - 1;
    const t1 = ((i + 1) / stations) * 2 - 1;
    const a = section(t0);
    const b = section(t1);
    // Clinker-planked weathered oak & dark mahogany lower keel strakes (24-bit wood grain)
    mesh.push(
      ...loft(a.slice(0, 2), b.slice(0, 2), SHIP_PLANK_HULL),
      ...loft(a.slice(1, 5), b.slice(1, 5), i % 2 === 0 ? SHIP_KEEL_DARK : SHIP_PLANK_HULL),
      ...loft(a.slice(4, 6), b.slice(4, 6), SHIP_PLANK_HULL),
    );
    // Burnished antique-brass gunwale rail, deep burgundy waist band, and brass portholes
    for (const [topIdx, midIdx, side] of [
      [0, 1, -1],
      [5, 4, 1],
    ] as const) {
      const gunwale = ([x, y, z]: Vec3): Vec3 => [x - side * 0.015, y, z + 0.015];
      mesh.push(
        ...beam(gunwale(a[topIdx]!), gunwale(b[topIdx]!), 0.036, F_BRASS),
        ...quad(
          [
            [a[topIdx]![0] + side * 0.004, a[topIdx]![1], a[topIdx]![2] - 0.06],
            [b[topIdx]![0] + side * 0.004, b[topIdx]![1], b[topIdx]![2] - 0.06],
            [b[midIdx]![0] + side * 0.004, b[midIdx]![1], b[midIdx]![2] + 0.04],
            [a[midIdx]![0] + side * 0.004, a[midIdx]![1], a[midIdx]![2] + 0.04],
          ],
          F_BURGUNDY,
        ),
      );
      if (i >= 3 && i <= 12 && i % 2 === 0) {
        const px = (a[midIdx]![0] + b[midIdx]![0]) * 0.5 + side * 0.008;
        const py = (a[midIdx]![1] + b[midIdx]![1]) * 0.5;
        const pz = (a[midIdx]![2] + b[midIdx]![2]) * 0.5 + 0.07;
        mesh.push(
          ...box(
            [px - 0.012, py - 0.048, pz - 0.042],
            [px + 0.012, py + 0.048, pz + 0.042],
            F_BRASS,
          ),
          ...box([px - 0.015, py - 0.032, pz - 0.028], [px + 0.015, py + 0.032, pz + 0.028], GLOOM),
        );
      }
    }
  }
  // Weathered planked deck & elevated forecastle/stern-castle balconies at both ends
  mesh.push(...box([-0.26, -1.5, 0.1], [0.26, 1.5, 0.16], DOCK_PLANKS));
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? 1.24 : -1.68;
    const y1 = s > 0 ? 1.68 : -1.24;
    mesh.push(
      ...box([-0.22, y0, 0.42], [0.22, y1, 0.49], F_WALNUT),
      // Carved timber forecastle railing & antique-brass corner balusters
      ...beam([-0.22, s * 1.26, 0.56], [0.22, s * 1.26, 0.56], 0.022, F_BRASS),
      ...post(-0.2, s * 1.26, 0.48, 0.57, 0.018, F_WALNUT, 4),
      ...post(0.2, s * 1.26, 0.48, 0.57, 0.018, F_WALNUT, 4),
      // Carved soaring gilded dragon/serpent figurehead + glowing amber prow lantern
      ...beam([0, s * 1.56, 0.56], [0, s * 1.76, 0.96], 0.082, F_BRASS),
      ...beam([0, s * 1.74, 0.94], [0, s * 1.85, 1.07], 0.058, F_BRASS),
      ...bead([0, s * 1.83, 1.1], 0.054, 0.062, F_BRASS),
      ...bead([0, s * 1.64, 0.86], 0.038, 0.044, LAMP),
    );
  }
  // Central ship mast, wooden crow's nest, twin yardarms with furled weathered canvas sails & rigging
  mesh.push(
    ...beam([0, 0, 0.16], [0, 0, 1.32], 0.058, F_WALNUT),
    ...cylinder(0, 0, 0.92, 1.04, 0.095, 0.115, 8, F_OAK),
    ...ringHoop(0, 0, 1.04, 0.115, 8, 0.02, F_BRASS),
    // Lower & upper yardarms with furled cream canvas sails (strictly within abs(x) <= 0.30!)
    ...beam([-0.28, 0, 0.88], [0.28, 0, 0.88], 0.034, F_OAK),
    ...beam([-0.24, 0.03, 0.84], [0.24, 0.03, 0.84], 0.058, CANVAS_CREAM, 0.048),
    ...beam([-0.22, 0, 1.12], [0.22, 0, 1.12], 0.028, F_OAK),
    ...beam([-0.18, 0.025, 1.09], [0.18, 0.025, 1.09], 0.044, CANVAS_CREAM, 0.038),
    // Taut hemp stay rigging lines fore, aft & shrouds
    ...beam([0, -1.52, 0.72], [0, 0, 1.24], 0.02, F_CREAM),
    ...beam([0, 1.52, 0.72], [0, 0, 1.24], 0.02, F_CREAM),
    ...beam([-0.24, -0.42, 0.42], [0, 0, 0.96], 0.018, F_CREAM),
    ...beam([0.24, -0.42, 0.42], [0, 0, 0.96], 0.018, F_CREAM),
    ...beam([-0.24, 0.42, 0.42], [0, 0, 0.96], 0.018, F_CREAM),
    ...beam([0.24, 0.42, 0.42], [0, 0, 0.96], 0.018, F_CREAM),
    // Fluttering deep-crimson swallowtail pennant at the masthead
    ...polygon(
      [
        [0, 0, 1.32],
        [0.27, 0.04, 1.25],
        [0, 0, 1.13],
      ],
      F_CRIMSON,
    ),
  );
  // Tiered weathered oak & dark leather passenger benches with antique-brass safety lap bars
  for (let i = -3; i <= 3; i++) {
    const by = i * 0.38;
    mesh.push(
      ...box([-0.25, by - 0.045, 0.16], [0.25, by + 0.045, 0.35], F_WALNUT),
      ...box([-0.24, by - 0.035, 0.33], [0.24, by + 0.035, 0.365], F_BURGUNDY),
      ...beam([-0.24, by + 0.08, 0.31], [0.24, by + 0.08, 0.31], 0.022, F_BRASS),
    );
  }
  return mesh;
}

function rotateShipPoint(point: Vec3, swing: number): Vec3 {
  const [x, y, z] = point;
  const dy = y;
  const dz = z - SHIP_AXLE_Z;
  return [
    x,
    dy * Math.cos(swing) - dz * Math.sin(swing),
    SHIP_AXLE_Z + dy * Math.sin(swing) + dz * Math.cos(swing),
  ];
}

/** Hull mesh after rotation around the crosswise axle. */
export function swingingShipHull(frame: number): Mesh {
  const swing = ((SHIP_SWING_DEGREES[frame] ?? 0) * Math.PI) / 180;
  const hullTop = SHIP_AXLE_Z - SHIP_ARM;
  return rotateX(translateMesh(shipHull(), 0, 0, hullTop - 0.04), swing, 0, SHIP_AXLE_Z);
}

/** Axle and hull attachment points for the two rigid pendulum arms. */
export function swingingShipArmEndpoints(frame: number): Array<readonly [Vec3, Vec3]> {
  const swing = ((SHIP_SWING_DEGREES[frame] ?? 0) * Math.PI) / 180;
  const hullTop = SHIP_AXLE_Z - SHIP_ARM;
  return [-0.25, 0.25].map(
    (x) =>
      [
        rotateShipPoint([x, 0, SHIP_AXLE_Z], swing),
        rotateShipPoint([x, 0, hullTop + 0.36], swing),
      ] as const,
  );
}

/** Swinging ship; `frame` indexes `SHIP_SWING_DEGREES`, negative is the idle pose. */
export function swingingShip(frame: number): Mesh {
  const mesh: Mesh = [];
  // Stepped nautical dressed-stone & weathered timber plank dock pier with mahogany fender skirt
  mesh.push(
    ...box([-0.49, -2.44, 0], [0.49, 2.44, 0.048], F_STONE_DARK),
    ...box([-0.46, -2.38, 0.048], [0.46, 2.38, 0.07], DOCK_PLANKS),
    ...beam([-0.48, -2.4, 0.046], [-0.48, 2.4, 0.046], 0.032, F_WALNUT),
    ...beam([0.48, -2.4, 0.046], [0.48, 2.4, 0.046], 0.032, F_WALNUT),
    // Midship cobblestone harbour dock apron with weathered timber walkways & brass mooring cleats
    ...box([-0.46, -0.78, 0.07], [0.46, 0.78, 0.098], MANOR_COBBLES),
    ...box([-0.46, -0.78, 0.098], [-0.3, 0.78, 0.112], DOCK_PLANKS),
    ...box([0.3, -0.78, 0.098], [0.46, 0.78, 0.112], DOCK_PLANKS),
    ...beam([-0.46, -0.78, 0.11], [0.46, -0.78, 0.11], 0.024, F_BRASS),
    ...beam([-0.46, 0.78, 0.11], [0.46, 0.78, 0.11], 0.024, F_BRASS),
    ...beam([-0.3, -0.78, 0.114], [-0.3, 0.78, 0.114], 0.018, F_WALNUT),
    ...beam([0.3, -0.78, 0.114], [0.3, 0.78, 0.114], 0.018, F_WALNUT),
    // Brass harbour mooring cleats & midship lantern stanchions
    ...post(-0.42, -0.68, 0.11, 0.24, 0.024, F_WALNUT),
    ...post(0.42, -0.68, 0.11, 0.24, 0.024, F_WALNUT),
    ...post(-0.42, 0.68, 0.11, 0.24, 0.024, F_WALNUT),
    ...post(0.42, 0.68, 0.11, 0.24, 0.024, F_WALNUT),
    ...bead([-0.42, -0.68, 0.25], 0.026, 0.024, F_BRASS),
    ...bead([0.42, -0.68, 0.25], 0.026, 0.024, F_BRASS),
    ...bead([-0.42, 0.68, 0.25], 0.026, 0.024, F_BRASS),
    ...bead([0.42, 0.68, 0.25], 0.026, 0.024, F_BRASS),
  );
  // Four corner dockside wrought-iron bollard lanterns with warm amber globes + timber pier fender posts
  for (const x of [-0.43, 0.43]) {
    for (const y of [-2.3, 2.3]) {
      mesh.push(...post(x, y, 0.07, 0.34, 0.03, F_IRON), ...bead([x, y, 0.37], 0.038, 0.042, LAMP));
    }
    for (const y of [-1.95, 1.95]) {
      mesh.push(...post(x, y, 0.07, 0.22, 0.028, F_WALNUT));
    }
    mesh.push(
      ...beam([x, -2.3, 0.22], [x, -1.95, 0.22], 0.018, F_CREAM),
      ...beam([x, 1.95, 0.22], [x, 2.3, 0.22], 0.018, F_CREAM),
    );
  }
  // Monumental riveted maritime slate-steel & weathered-timber A-frame truss trestles
  for (const x of [-0.44, 0.44]) {
    for (const side of [-1, 1]) {
      const foot: Vec3 = [x, side * 1.52, 0.07];
      const mid: Vec3 = [x, side * 0.94, 1.68];
      const crown: Vec3 = [x, 0, SHIP_AXLE_Z];
      mesh.push(
        ...beam(foot, mid, 0.074, F_MARITIME_STEEL, 0.11),
        ...beam(mid, crown, 0.07, F_MARITIME_STEEL, 0.105),
        // Riveted brass splice collar bands on trestle mid-joints
        ...box(
          [x - 0.055, side * 0.94 - 0.075, 1.62],
          [x + 0.055, side * 0.94 + 0.075, 1.74],
          F_BRASS,
        ),
        // Inner timber/steel truss chord & antique-brass diagonal web bracing
        ...beam([x, side * 0.92, 0.12], mid, 0.046, F_OAK),
        ...beam([x, side * 1.24, 0.82], [x, side * 0.52, 1.68], 0.032, F_BRASS),
        ...beam([x, side * 0.52, 1.68], [x, side * 0.32, 2.58], 0.032, F_BRASS),
        ...beam([x, 0, 1.68], mid, 0.048, F_STEEL),
        ...beam([x, 0, 2.58], [x, side * 0.46, 2.58], 0.042, F_STEEL),
        // Delicate warm harbor bulbs ascending the trestle legs
        ...bulbLine(foot, crown, 6, 0.024, frame + (side > 0 ? 1 : 0), 3),
      );
    }
    // Riveted iron & stone footing pedestals
    mesh.push(
      ...box([x - 0.07, -1.66, 0.07], [x + 0.07, -1.36, 0.22], F_IRON),
      ...box([x - 0.07, 1.36, 0.07], [x + 0.07, 1.66, 0.22], F_IRON),
      ...box([x - 0.08, -1.68, 0.2], [x + 0.08, -1.34, 0.236], F_BRASS),
      ...box([x - 0.08, 1.34, 0.2], [x + 0.08, 1.68, 0.236], F_BRASS),
      // Horizontal lower tie-beam
      ...beam([x, -1.5, 0.78], [x, 1.5, 0.78], 0.054, F_STEEL),
      // Decorative burgundy & antique-brass crown axle bearing housing
      ...box(
        [x - 0.06, -0.14, SHIP_AXLE_Z - 0.14],
        [x + 0.06, 0.14, SHIP_AXLE_Z + 0.16],
        F_BURGUNDY,
      ),
      ...bead([x + (x > 0 ? 0.05 : -0.05), 0, SHIP_AXLE_Z], 0.092, 0.092, F_BRASS),
    );
  }
  // Heavy overhead riveted steel axle gantry & twin pendulum suspension arms
  mesh.push(...beam([-0.5, 0, SHIP_AXLE_Z], [0.5, 0, SHIP_AXLE_Z], 0.115, F_STEEL));
  for (const [pivot, attachment] of swingingShipArmEndpoints(frame)) {
    mesh.push(
      ...beam(pivot, attachment, 0.074, F_STEEL),
      ...beam(
        [pivot[0], pivot[1], pivot[2]],
        [
          (pivot[0] + attachment[0]) * 0.5,
          (pivot[1] + attachment[1]) * 0.5,
          (pivot[2] + attachment[2]) * 0.5,
        ],
        0.04,
        F_BRASS,
      ),
    );
  }
  mesh.push(...swingingShipHull(frame));
  return mesh;
}

/** Seats of the ship's riders in operating frame `frame` (0..SHIP_SWING_DEGREES.length-1). */
export function swingingShipSeats(frame: number): Vec3[] {
  const swing = (SHIP_SWING_DEGREES[frame]! * Math.PI) / 180;
  const hullTop = SHIP_AXLE_Z - SHIP_ARM;
  const out: Vec3[] = [];
  for (let i = 0; i < 6; i++)
    for (const x of [-0.19, 0.19]) {
      const y = -0.95 + i * 0.38;
      const z = hullTop + 0.2;
      out.push(rotateShipPoint([x, y, z], swing));
    }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 3. Ferris Wheel, 1 x 4 (wheel in the y-z plane) — Victorian Fairground Wheel

export const WHEEL_HUB_Z = 1.92;
export const WHEEL_RADIUS = 1.54;
const WHEEL_SPOKES = 12;

/** Ferris wheel; `frame` 0..7 turns it and chases its rim lights, negative is the idle pose. */
export function ferrisWheel(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);
  const rotation = (f * Math.PI) / 16;

  // --- Ornate Weathered Timber Boardwalk Deck & Miniature Pitched Boarding Canopy ---
  mesh.push(
    ...box([-0.48, -1.68, 0], [0.48, 1.82, 0.055], F_STONE_DARK),
    ...box([-0.44, -1.62, 0.055], [0.44, 1.76, 0.085], DOCK_PLANKS),
    // Vintage burgundy & antique-brass base skirting fascia
    ...beam([-0.47, -1.64, 0.052], [-0.47, 1.78, 0.052], 0.032, F_BURGUNDY),
    ...beam([0.47, -1.64, 0.052], [0.47, 1.78, 0.052], 0.032, F_BURGUNDY),
    // Elevated stone loading platform & timber boarding steps at the +y end
    ...box([-0.38, 0.94, 0.085], [0.38, 1.72, 0.175], F_STONE),
    ...box([-0.4, 1.66, 0.085], [0.4, 1.8, 0.132], DOCK_PLANKS),
    // Miniature Victorian striped boarding canopy pavilion on 4 slender brass-capped posts
    ...post(-0.37, 1.22, 0.175, 0.58, 0.024, F_IRON),
    ...post(0.37, 1.22, 0.175, 0.58, 0.024, F_IRON),
    ...post(-0.37, 1.72, 0.14, 0.58, 0.024, F_IRON),
    ...post(0.37, 1.72, 0.14, 0.58, 0.024, F_IRON),
    ...beam([-0.37, 0.96, 0.34], [-0.37, 1.72, 0.34], 0.022, F_BRASS),
    ...beam([0.37, 0.96, 0.34], [0.37, 1.72, 0.34], 0.022, F_BRASS),
    ...beam([0, 1.18, 0.742], [0, 1.78, 0.742], 0.028, F_BRASS),
    ...beam([-0.42, 1.18, 0.575], [-0.42, 1.78, 0.575], 0.024, F_BRASS),
    ...beam([0.42, 1.18, 0.575], [0.42, 1.78, 0.575], 0.024, F_BRASS),
    ...bead([0, 1.76, 0.62], 0.036, 0.036, LAMP),
  );
  // 4-stripe crimson & cream Victorian pitched boarding awning with scalloped eaves valance
  for (let s = 0; s < 4; s++) {
    const y0 = 1.18 + (s / 4) * 0.6;
    const y1 = 1.18 + ((s + 1) / 4) * 0.6;
    const ym = (y0 + y1) * 0.5;
    const matStripe = s % 2 === 0 ? CANVAS_CRIMSON : CANVAS_CREAM;
    mesh.push(
      ...quad(
        [
          [-0.42, y0, 0.58],
          [-0.42, y1, 0.58],
          [0, y1, 0.74],
          [0, y0, 0.74],
        ],
        matStripe,
      ),
      ...quad(
        [
          [0.42, y0, 0.58],
          [0, y0, 0.74],
          [0, y1, 0.74],
          [0.42, y1, 0.58],
        ],
        s % 2 === 0 ? CANVAS_CREAM : CANVAS_CRIMSON,
      ),
      ...polygon(
        [
          [-0.42, y0, 0.575],
          [-0.42, ym, 0.525],
          [-0.42, y1, 0.575],
        ],
        matStripe,
      ),
      ...polygon(
        [
          [0.42, y0, 0.575],
          [0.42, y1, 0.575],
          [0.42, ym, 0.525],
        ],
        s % 2 === 0 ? CANVAS_CREAM : CANVAS_CRIMSON,
      ),
    );
  }

  // --- Twin Victorian Filigree Structural A-Frame Towers (warm cream enamel & heritage iron) ---
  for (const x of [-0.36, 0.36]) {
    const fNeg: Vec3 = [x, -1.32, 0.085];
    const fPos: Vec3 = [x, 1.32, 0.085];
    const hub: Vec3 = [x, 0, WHEEL_HUB_Z];
    mesh.push(
      ...beam(fNeg, hub, 0.115, F_CREAM),
      ...beam(fPos, hub, 0.115, F_CREAM),
      // Multi-bay heritage navy & antique-brass filigree lattice cross-bracing
      ...beam([x, -0.96, 0.58], [x, 0.96, 0.58], 0.056, F_NAVY),
      ...beam([x, -0.58, 1.12], [x, 0.58, 1.12], 0.052, F_NAVY),
      ...beam([x, -1.16, 0.28], [x, 0.94, 0.58], 0.034, F_BRASS),
      ...beam([x, 1.16, 0.28], [x, -0.94, 0.58], 0.034, F_BRASS),
      ...beam([x, -0.92, 0.6], [x, 0.56, 1.12], 0.032, F_BRASS),
      ...beam([x, 0.92, 0.6], [x, -0.56, 1.12], 0.032, F_BRASS),
      // Riveted wrought-iron anchor shoes with antique-brass cap plates
      ...box([x - 0.1, -1.46, 0.085], [x + 0.1, -1.16, 0.2], F_IRON),
      ...box([x - 0.1, 1.16, 0.085], [x + 0.1, 1.46, 0.2], F_IRON),
      ...box([x - 0.11, -1.48, 0.18], [x + 0.11, -1.14, 0.212], F_BRASS),
      ...box([x - 0.11, 1.14, 0.18], [x + 0.11, 1.48, 0.212], F_BRASS),
      // Warm fairground bulbs lining the A-frame legs
      ...bulbLine(fNeg, hub, 5, 0.024, f, 3),
      ...bulbLine(fPos, hub, 5, 0.024, f + 1, 3),
    );
  }

  // --- Central Axle & Ornate Victorian Sunburst Hub Medallion ---
  mesh.push(
    ...beam([-0.42, 0, WHEEL_HUB_Z], [0.42, 0, WHEEL_HUB_Z], 0.135, F_STEEL),
    ...beam([-0.46, 0, WHEEL_HUB_Z], [0.46, 0, WHEEL_HUB_Z], 0.23, F_BURGUNDY),
    ...bead([-0.47, 0, WHEEL_HUB_Z], 0.07, 0.13, F_BRASS),
    ...bead([0.47, 0, WHEEL_HUB_Z], 0.07, 0.13, F_BRASS),
    ...bead([-0.5, 0, WHEEL_HUB_Z], 0.034, 0.052, LAMP),
    ...bead([0.5, 0, WHEEL_HUB_Z], 0.034, 0.052, LAMP),
  );

  // --- Multi-Ring Filigree Spoked Victorian Wheel with Warm Chasing Rim Bulbs ---
  const wheelPt = (a: number, x: number, r = WHEEL_RADIUS): Vec3 => [
    x,
    Math.cos(a) * r,
    WHEEL_HUB_Z + Math.sin(a) * r,
  ];
  const cabins = [F_CRIMSON, F_NAVY, F_FOREST, F_CORAL];
  const segments = WHEEL_SPOKES * 2;
  for (let i = 0; i < segments; i++) {
    const a0 = rotation + (i / segments) * TAU;
    const a1 = rotation + ((i + 1) / segments) * TAU;
    for (const x of [-0.21, 0.21]) {
      mesh.push(
        ...beam(wheelPt(a0, x, WHEEL_RADIUS), wheelPt(a1, x, WHEEL_RADIUS), 0.064, F_CREAM),
        ...beam(
          wheelPt(a0, x, WHEEL_RADIUS * 0.72),
          wheelPt(a1, x, WHEEL_RADIUS * 0.72),
          0.036,
          F_BRASS,
        ),
      );
    }
    mesh.push(...beam(wheelPt(a0, -0.21), wheelPt(a1, 0.21), 0.032, F_NAVY));
    const lit = frame < 0 ? i % 2 === 0 : (i + f) % 3 !== 0;
    for (const x of [-0.245, 0.245]) {
      mesh.push(...bead(wheelPt(a0, x, WHEEL_RADIUS + 0.03), 0.025, 0.025, lit ? LAMP : F_BRASS));
    }
  }

  // 12 filigree radial spokes, inner star-web ring, and ornate Victorian lantern gondolas
  for (let i = 0; i < WHEEL_SPOKES; i++) {
    const a = rotation + (i / WHEEL_SPOKES) * TAU;
    const aNext = rotation + ((i + 1) / WHEEL_SPOKES) * TAU;
    for (const x of [-0.21, 0.21]) {
      mesh.push(
        ...beam([x, 0, WHEEL_HUB_Z], wheelPt(a, x, WHEEL_RADIUS), 0.044, F_NAVY),
        ...beam(wheelPt(a, x, 0.56), wheelPt(aNext, x, 0.56), 0.038, F_BURGUNDY),
        ...beam(wheelPt(a + 0.26, x, 0.56), wheelPt(a, x, WHEEL_RADIUS), 0.03, F_BRASS),
      );
    }
    const [, y, z] = wheelPt(a, 0, WHEEL_RADIUS);
    const color = cabins[i % cabins.length]!;
    mesh.push(
      // Pivot axle & twin forged iron hanger yokes
      ...beam([-0.22, y, z], [0.22, y, z], 0.052, F_BRASS),
      ...beam([-0.08, y, z], [-0.08, y, z - 0.085], 0.032, F_IRON),
      ...beam([0.08, y, z], [0.08, y, z - 0.085], 0.032, F_IRON),
      // Tapered Victorian lantern gondola lower tub + antique-brass waist belt
      ...box([-0.155, y - 0.12, z - 0.345], [0.155, y + 0.12, z - 0.295], F_BRASS),
      ...box([-0.195, y - 0.16, z - 0.295], [0.195, y + 0.16, z - 0.215], color),
      ...box([-0.205, y - 0.168, z - 0.222], [0.205, y + 0.168, z - 0.198], F_BRASS),
      // Shadowed interior cabin bench
      ...box([-0.155, y - 0.125, z - 0.22], [0.155, y + 0.125, z - 0.185], GLOOM),
      // Tiered Victorian pagoda lantern canopy + warm cream clerestory crown & finial
      ...box([-0.215, y - 0.175, z - 0.105], [0.215, y + 0.175, z - 0.072], color),
      ...box([-0.165, y - 0.135, z - 0.072], [0.165, y + 0.135, z - 0.044], F_CREAM),
      ...bead([0, y, z - 0.03], 0.034, 0.026, F_BRASS),
    );
    for (const gx of [-0.172, 0.172])
      for (const gy of [-0.142, 0.142])
        mesh.push(...beam([gx, y + gy, z - 0.21], [gx * 0.92, y + gy, z - 0.1], 0.024, F_BRASS));
  }
  return mesh;
}

/** Seats of the Ferris wheel riders in operating frame `frame` (0..7). */
export function ferrisWheelSeats(frame: number): Vec3[] {
  const rotation = (frame * Math.PI) / 16;
  return Array.from({ length: WHEEL_SPOKES }, (_, i) => {
    const a = rotation + (i / WHEEL_SPOKES) * TAU;
    return [0, Math.cos(a) * WHEEL_RADIUS, WHEEL_HUB_Z + Math.sin(a) * WHEEL_RADIUS - 0.32] as Vec3;
  });
}

// ---------------------------------------------------------------------------------------------
// 4. Twist / Scrambler, 3 x 3 — Sweeping Arched Arms, Mechanical Drive Hub & Retro Bucket Cars

const TWIST_ARM = 0.79;

/** Sculpted retro 1950s scrambler bucket car facing +x in local coordinates. */
function twistBucketCar(cx: number, cy: number, z: number, colour: Material, spin: number): Mesh {
  const car: Mesh = [
    // Swept aerodynamic vintage enamel tub & brushed chrome bumper belt
    ...orientedBox(cx + 0.02, cy, z, 0.44, 0.36, 0.19, 0, colour),
    ...cylinder(cx + 0.19, cy, z + 0.01, z + 0.19, 0.165, 0.145, 8, colour, { capBottom: true }),
    // Deep heritage navy racing stripe & burnished antique-brass upper trim
    ...orientedBox(cx + 0.02, cy, z + 0.015, 0.455, 0.375, 0.042, 0, F_NAVY),
    ...orientedBox(cx + 0.03, cy, z + 0.175, 0.455, 0.375, 0.028, 0, F_BRASS),
    // Brushed chrome nose medallion / retro headlight
    ...bead([cx + 0.34, cy, z + 0.115], 0.036, 0.04, F_CHROME),
    // Recessed dark leather passenger footwell
    ...orientedBox(cx + 0.03, cy, z + 0.12, 0.28, 0.25, 0.09, 0, GLOOM),
    // Curved high upholstered backrest & warm cream headrest bolster
    ...orientedBox(cx - 0.165, cy, z + 0.17, 0.085, 0.35, 0.22, 0, F_WALNUT),
    ...orientedBox(cx - 0.175, cy, z + 0.36, 0.095, 0.33, 0.062, 0, F_CREAM),
    // Side bolster armrests
    ...orientedBox(cx - 0.04, cy - 0.16, z + 0.19, 0.24, 0.048, 0.085, 0, F_CREAM),
    ...orientedBox(cx - 0.04, cy + 0.16, z + 0.19, 0.24, 0.048, 0.085, 0, F_CREAM),
    // Brushed chrome lap safety bar across the front of the bucket
    ...beam([cx + 0.13, cy - 0.155, z + 0.255], [cx + 0.13, cy + 0.155, z + 0.255], 0.03, F_CHROME),
    ...beam([cx + 0.13, cy - 0.155, z + 0.18], [cx + 0.13, cy - 0.155, z + 0.255], 0.02, F_CHROME),
    ...beam([cx + 0.13, cy + 0.155, z + 0.18], [cx + 0.13, cy + 0.155, z + 0.255], 0.02, F_CHROME),
  ];
  return rotateZ(car, spin, cx, cy);
}

/** Twist / Scrambler; arms and star hubs turn counter-rotating with `frame` 0..7. */
export function twist(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);

  // --- Stepped Weathered Radial Fairground Deck & Wrought-Iron Perimeter Railings ---
  mesh.push(
    ...cylinder(0, 0, 0, 0.072, 1.44, 1.44, 24, F_STONE_DARK, { capBottom: true }),
    ...stripedCone(0, 0, 0.04, 0.105, 1.42, 1.42, 24, F_BURGUNDY, F_CREAM),
    ...cylinder(0, 0, 0.105, 0.135, 1.36, 1.36, 24, FAIR_DECK_PAVERS, { capBottom: true }),
    ...ringHoop(0, 0, 0.135, 1.37, 24, 0.028, F_BRASS),
    ...ringHoop(0, 0, 0.14, 0.88, 24, 0.022, F_BURGUNDY, 0.012),
  );
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const aNext = ((i + 1) / 12) * TAU;
    const px = Math.cos(a) * 1.38;
    const py = Math.sin(a) * 1.38;
    mesh.push(...post(px, py, 0.135, 0.3, 0.022, F_IRON));
    if (i % 3 === 0) mesh.push(...bead([px, py, 0.32], 0.03, 0.03, LAMP));
    if (i % 4 !== 0) {
      mesh.push(
        ...beam(
          [px, py, 0.26],
          [Math.cos(aNext) * 1.38, Math.sin(aNext) * 1.38, 0.26],
          0.018,
          F_BRASS,
        ),
      );
    }
  }

  // --- Ornate Fluted Art-Deco Central Mechanical Drive Hub, Scalloped Canopy & Striped Crown Cap ---
  const phase = (f * Math.PI) / 12;
  mesh.push(
    ...ringHoop(0, 0, 0.141, 0.58, 16, 0.02, F_BRASS, 0.01),
    ...cylinder(0, 0, 0.135, 0.28, 0.43, 0.39, 12, F_IRON),
    ...ringHoop(0, 0, 0.28, 0.4, 12, 0.032, F_BRASS),
    ...stripedCone(0, 0, 0.28, 0.74, 0.37, 0.31, 12, F_CRIMSON, F_CREAM),
    ...cylinder(0, 0, 0.74, 0.84, 0.38, 0.36, 12, F_BRASS, { phase }),
    ...cylinder(0, 0, 0.84, 0.96, 0.34, 0.26, 12, F_NAVY, { phase }),
    ...stripedCone(0, 0, 0.96, 1.26, 0.28, 0.04, 12, CANVAS_CRIMSON, CANVAS_CREAM),
    ...bead([0, 0, 1.31], 0.064, 0.064, LAMP),
    ...bulbRing(0, 0, 0.88, 0.375, 12, 0.026, f, phase, 3),
  );
  // Scalloped crimson & cream valance fringe around the central drive hub canopy
  for (let s = 0; s < 12; s++) {
    const a0 = phase + (s / 12) * TAU;
    const a1 = phase + ((s + 1) / 12) * TAU;
    const am = (a0 + a1) * 0.5;
    const r = 0.375;
    mesh.push(
      ...polygon(
        [
          [Math.cos(a0) * r, Math.sin(a0) * r, 0.76],
          [Math.cos(a1) * r, Math.sin(a1) * r, 0.76],
          [Math.cos(am) * (r + 0.01), Math.sin(am) * (r + 0.01), 0.69],
        ],
        s % 2 === 0 ? F_CRIMSON : F_CREAM,
      ),
    );
  }

  // --- 3 Sweeping Riveted Steel Arched Booms + Rotating 3-Spoke Star Spiders ---
  const colours = [
    F_CRIMSON,
    F_CORAL,
    F_TEAL,
    F_FOREST,
    F_PLUM,
    F_OCHRE,
    F_SLATE_BLUE,
    F_CRIMSON,
    F_TEAL,
  ];
  for (let arm = 0; arm < 3; arm++) {
    const a = phase + (arm / 3) * TAU;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const px = -uy;
    const py = ux;
    const ax = ux * TWIST_ARM;
    const ay = uy * TWIST_ARM;

    const p0: Vec3 = [ux * 0.24, uy * 0.24, 0.86];
    const pMid: Vec3 = [ux * (TWIST_ARM * 0.52), uy * (TWIST_ARM * 0.52), 1.15];
    const pEnd: Vec3 = [ax, ay, 0.88];
    mesh.push(
      ...beam(p0, pMid, 0.112, F_STEEL, 0.092),
      ...beam(pMid, pEnd, 0.108, F_STEEL, 0.092),
      ...beam(
        [p0[0], p0[1], p0[2] + 0.055],
        [pMid[0], pMid[1], pMid[2] + 0.055],
        0.052,
        F_BURGUNDY,
      ),
      ...beam(
        [pMid[0], pMid[1], pMid[2] + 0.055],
        [pEnd[0], pEnd[1], pEnd[2] + 0.055],
        0.052,
        F_BURGUNDY,
      ),
      ...beam([ux * 0.34, uy * 0.34, 0.56], [ax, ay, 0.78], 0.05, F_BRASS),
      ...beam(
        [p0[0] + px * 0.07, p0[1] + py * 0.07, 0.8],
        [pEnd[0] + px * 0.06, pEnd[1] + py * 0.06, 0.86],
        0.03,
        F_CREAM,
      ),
      ...beam(
        [p0[0] - px * 0.07, p0[1] - py * 0.07, 0.8],
        [pEnd[0] - px * 0.06, pEnd[1] - py * 0.06, 0.86],
        0.03,
        F_CREAM,
      ),
      ...bulbLine(
        [p0[0], p0[1], p0[2] + 0.085],
        [pMid[0], pMid[1], pMid[2] + 0.085],
        3,
        0.022,
        f + arm,
        2,
      ),
      ...bulbLine(
        [pMid[0], pMid[1], pMid[2] + 0.085],
        [pEnd[0], pEnd[1], pEnd[2] + 0.085],
        3,
        0.022,
        f + arm,
        2,
      ),
      ...cylinder(ax, ay, 0.78, 0.94, 0.125, 0.1, 10, F_NAVY),
      ...cylinder(ax, ay, 0.94, 1.0, 0.095, 0.04, 10, F_BRASS),
      ...post(ax, ay, 0.44, 0.79, 0.046, F_CHROME, 8),
      ...cylinder(ax, ay, 0.39, 0.48, 0.145, 0.12, 10, F_BURGUNDY, { capBottom: true }),
      ...cylinder(ax, ay, 0.48, 0.54, 0.11, 0.055, 10, F_BRASS),
    );

    const spin = -f * (Math.PI / 5) + a;
    for (let k = 0; k < 3; k++) {
      const b = spin + (k / 3) * TAU;
      const carX = ax + Math.cos(b) * 0.35;
      const carY = ay + Math.sin(b) * 0.35;
      mesh.push(
        ...beam([ax, ay, 0.44], [carX, carY, 0.44], 0.058, F_STEEL),
        ...beam([ax, ay, 0.48], [carX, carY, 0.48], 0.03, F_BRASS),
        ...post(carX, carY, 0.42, 0.5, 0.04, F_IRON),
        ...twistBucketCar(carX, carY, 0.47, colours[arm * 3 + k]!, b + Math.PI / 2),
      );
    }
  }
  return mesh;
}

/** Seats of the Twist riders in operating frame `frame` (0..7). */
export function twistSeats(frame: number): Vec3[] {
  const phase = (frame * Math.PI) / 12;
  const out: Vec3[] = [];
  for (let arm = 0; arm < 3; arm++) {
    const a = phase + (arm / 3) * TAU;
    const spin = -frame * (Math.PI / 5) + a;
    for (let k = 0; k < 3; k++) {
      const b = spin + (k / 3) * TAU;
      out.push([
        Math.cos(a) * TWIST_ARM + Math.cos(b) * 0.35,
        Math.sin(a) * TWIST_ARM + Math.sin(b) * 0.35,
        0.47 + 0.16,
      ]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 5. Haunted House, 3 x 3 — Gothic Victorian Manor with Bay Windows, Dormers & Lantern Porch

/** Mullioned Gothic manor window placed flush on a wall face. */
function gothicWindow(
  cx: number,
  cy: number,
  cz: number,
  width: number,
  height: number,
  axis: 'x+' | 'x-' | 'y+' | 'y-',
  glow: Material,
): Mesh {
  const out: Mesh = [];
  const hw = width / 2;
  const hh = height / 2;
  const dir = axis === 'x+' || axis === 'y+' ? 1 : -1;
  if (axis === 'y+' || axis === 'y-') {
    const y0 = cy;
    const y1 = cy + dir * 0.032;
    const ym = Math.min(y0, y1);
    const yM = Math.max(y0, y1);
    const yOut = cy + dir * 0.042;
    out.push(
      ...box(
        [cx - hw - 0.035, ym, cz + hh],
        [cx + hw + 0.035, yM + dir * 0.015, cz + hh + 0.04],
        F_STONE,
      ),
      ...box(
        [cx - hw - 0.03, ym, cz - hh - 0.035],
        [cx + hw + 0.03, yM + dir * 0.018, cz - hh],
        F_STONE,
      ),
      ...box([cx - hw - 0.02, ym, cz - hh], [cx + hw + 0.02, yM, cz + hh], F_WALNUT),
      ...box(
        [cx - hw + 0.01, ym, cz - hh + 0.01],
        [cx + hw - 0.01, yM + (dir > 0 ? 0.008 : 0), cz + hh - 0.01],
        glow,
      ),
      ...beam([cx, yOut, cz - hh], [cx, yOut, cz + hh], 0.018, F_IRON),
      ...beam([cx - hw, yOut, cz + 0.02], [cx + hw, yOut, cz + 0.02], 0.018, F_IRON),
    );
  } else {
    const x0 = cx;
    const x1 = cx + dir * 0.032;
    const xm = Math.min(x0, x1);
    const xM = Math.max(x0, x1);
    const xOut = cx + dir * 0.042;
    out.push(
      ...box(
        [xm, cy - hw - 0.035, cz + hh],
        [xM + dir * 0.015, cy + hw + 0.035, cz + hh + 0.04],
        F_STONE,
      ),
      ...box(
        [xm, cy - hw - 0.03, cz - hh - 0.035],
        [xM + dir * 0.018, cy + hw + 0.03, cz - hh],
        F_STONE,
      ),
      ...box([xm, cy - hw - 0.02, cz - hh], [xM, cy + hw + 0.02, cz + hh], F_WALNUT),
      ...box(
        [xm, cy - hw + 0.01, cz - hh + 0.01],
        [xM + (dir > 0 ? 0.008 : 0), cy + hw - 0.01, cz + hh - 0.01],
        glow,
      ),
      ...beam([xOut, cy, cz - hh], [xOut, cy, cz + hh], 0.018, F_IRON),
      ...beam([xOut, cy - hw, cz + 0.02], [xOut, cy + hw, cz + 0.02], 0.018, F_IRON),
    );
  }
  return out;
}

/** Haunted house; moody weathered dark-aubergine clapboard Victorian manor with mossy stone & shingled slate roof. */
export function hauntedHouse(frame: number): Mesh {
  const mesh: Mesh = [];
  const flicker = frame < 0 ? 0 : frame + 1;
  const winGlow = (seed: number): Material => {
    const k = (flicker + seed) % 5;
    if (k === 0) return GLOOM;
    if (k === 1 || k === 3) return EERIE_CANDLE;
    if (k === 2) return EERIE_MIST;
    return EERIE_CANDLE;
  };

  // --- Weathered Cobblestone Manor Grounds & Mossy Ashlar Stone Foundation ---
  mesh.push(
    ...box([-1.44, -1.44, 0], [1.44, 1.44, 0.055], MANOR_COBBLES),
    ...box([-0.34, 1.05, 0.055], [0.22, 1.44, 0.072], MANOR_STONE),
    ...box([-1.24, -1.04, 0.055], [0.62, 0.92, 0.24], MANOR_STONE),
    ...box([-1.27, -1.07, 0.22], [0.65, 0.95, 0.27], F_STONE_DARK),
    ...box([-1.05, 0.91, 0.09], [-0.75, 0.94, 0.19], GLOOM),
    ...box([0.28, 0.91, 0.09], [0.52, 0.94, 0.19], GLOOM),
    ...box([-1.26, -0.3, 0.09], [-1.22, 0.08, 0.19], GLOOM),
  );

  // --- Main Two-Story Gothic Victorian Manor Body (weathered dark-aubergine clapboard & mossy stone quoins) ---
  const eave = 1.04;
  const ridge = 1.64;
  mesh.push(
    ...box([-1.2, -0.98, 0.27], [0.56, 0.88, eave], MANOR_CLAPBOARD),
    ...box([-1.23, -1.01, 0.62], [0.59, 0.91, 0.665], F_WALNUT),
    ...box([-1.23, 0.82, 0.27], [-1.14, 0.91, eave], MANOR_STONE),
    ...box([0.5, 0.82, 0.27], [0.59, 0.91, eave], MANOR_STONE),
    ...box([-1.23, -1.01, 0.27], [-1.14, -0.92, eave], MANOR_STONE),
    // Steeply pitched weathered charcoal slate shingled gable roof
    ...quad(
      [
        [-1.34, -1.08, eave - 0.05],
        [-0.32, -1.08, ridge],
        [-0.32, 0.98, ridge],
        [-1.34, 0.98, eave - 0.05],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...quad(
      [
        [0.7, -1.08, eave - 0.05],
        [-0.32, -1.08, ridge],
        [-0.32, 0.98, ridge],
        [0.7, 0.98, eave - 0.05],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...polygon(
      [
        [-1.2, 0.88, eave],
        [0.56, 0.88, eave],
        [-0.32, 0.88, ridge - 0.04],
      ],
      MANOR_CLAPBOARD,
    ),
    ...polygon(
      [
        [-1.2, -0.98, eave],
        [0.56, -0.98, eave],
        [-0.32, -0.98, ridge - 0.04],
      ],
      MANOR_CLAPBOARD,
    ),
    ...beam([-0.32, -1.1, ridge + 0.02], [-0.32, 1.0, ridge + 0.02], 0.055, F_IRON),
  );
  for (const gy of [-1.06, 0.96]) {
    mesh.push(
      ...beam([-1.34, gy, eave - 0.04], [-0.32, gy, ridge + 0.02], 0.055, F_WALNUT),
      ...beam([0.7, gy, eave - 0.04], [-0.32, gy, ridge + 0.02], 0.055, F_WALNUT),
      ...beam([-1.28, gy, eave - 0.02], [0.64, gy, eave - 0.02], 0.042, F_WALNUT),
      ...post(-0.32, gy, ridge, ridge + 0.22, 0.02, F_IRON, 4),
    );
    // Carved gothic gingerbread bargeboard teeth descending both gable rakes
    for (let g = 1; g <= 4; g++) {
      const t = g / 5;
      const lx = -1.34 + (-0.32 - -1.34) * t;
      const rx = 0.7 + (-0.32 - 0.7) * t;
      const gz = eave - 0.04 + (ridge + 0.02 - (eave - 0.04)) * t;
      mesh.push(
        ...polygon(
          [
            [lx - 0.05, gy, gz - 0.015],
            [lx + 0.05, gy, gz - 0.015],
            [lx, gy, gz - 0.085],
          ],
          F_WALNUT,
        ),
        ...polygon(
          [
            [rx - 0.05, gy, gz - 0.015],
            [rx + 0.05, gy, gz - 0.015],
            [rx, gy, gz - 0.085],
          ],
          F_WALNUT,
        ),
      );
    }
  }
  for (let i = 0; i < 7; i++) {
    const ry = -0.92 + i * 0.3;
    mesh.push(...post(-0.32, ry, ridge + 0.02, ridge + 0.14, 0.014, F_IRON, 4));
  }
  for (let i = 0; i < 6; i++) {
    const ry = -0.88 + i * 0.35;
    mesh.push(
      ...beam([-1.3, ry, eave - 0.02], [-0.32, ry, ridge + 0.015], 0.018, F_IRON),
      ...beam([0.66, ry, eave - 0.02], [-0.32, ry, ridge + 0.015], 0.018, F_IRON),
    );
  }

  // --- Projecting Octagonal Front Bay Window Wing ---
  const bx = -0.84;
  const by = 0.88;
  mesh.push(
    ...box([bx - 0.26, by, 0.055], [bx + 0.26, by + 0.24, 0.26], MANOR_STONE),
    ...box([bx - 0.24, by, 0.26], [bx + 0.24, by + 0.22, 0.84], MANOR_CLAPBOARD),
    ...box([bx - 0.3, by - 0.02, 0.84], [bx + 0.3, by + 0.28, 0.89], F_WALNUT),
    ...quad(
      [
        [bx - 0.3, by + 0.28, 0.88],
        [bx + 0.3, by + 0.28, 0.88],
        [bx + 0.18, by, 1.03],
        [bx - 0.18, by, 1.03],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...quad(
      [
        [bx - 0.3, by, 0.88],
        [bx - 0.3, by + 0.28, 0.88],
        [bx - 0.18, by, 1.03],
        [bx - 0.18, by, 1.03],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...quad(
      [
        [bx + 0.3, by + 0.28, 0.88],
        [bx + 0.3, by, 0.88],
        [bx + 0.18, by, 1.03],
        [bx + 0.18, by, 1.03],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...gothicWindow(bx, by + 0.22, 0.54, 0.24, 0.34, 'y+', winGlow(1)),
    ...gothicWindow(bx - 0.24, by + 0.11, 0.54, 0.13, 0.32, 'x-', winGlow(2)),
    ...gothicWindow(bx + 0.24, by + 0.11, 0.54, 0.13, 0.32, 'x+', winGlow(3)),
  );

  // --- Steep Gabled Roof Dormer Windows ---
  for (const [dx, side] of [
    [-0.95, -1],
    [0.24, 1],
  ] as const) {
    const dy = 0.28;
    const wallX = dx + side * 0.2;
    mesh.push(
      ...box([dx - 0.2, dy - 0.18, 1.05], [dx + 0.2, dy + 0.18, 1.38], MANOR_CLAPBOARD),
      ...quad(
        [
          [dx - 0.24, dy - 0.23, 1.35],
          [dx + 0.24, dy - 0.23, 1.35],
          [dx + 0.24, dy, 1.56],
          [dx - 0.24, dy, 1.56],
        ],
        MANOR_SLATE_SHINGLES,
      ),
      ...quad(
        [
          [dx - 0.24, dy + 0.23, 1.35],
          [dx + 0.24, dy + 0.23, 1.35],
          [dx + 0.24, dy, 1.56],
          [dx - 0.24, dy, 1.56],
        ],
        MANOR_SLATE_SHINGLES,
      ),
      ...polygon(
        [
          [wallX, dy - 0.18, 1.35],
          [wallX, dy + 0.18, 1.35],
          [wallX, dy, 1.54],
        ],
        MANOR_CLAPBOARD,
      ),
      ...post(wallX, dy, 1.54, 1.68, 0.016, F_IRON, 4),
      ...gothicWindow(wallX, dy, 1.24, 0.18, 0.22, side > 0 ? 'x+' : 'x-', winGlow(side + 4)),
    );
  }

  // --- Grand Covered Lantern Porch & Gothic Arched Front Door ---
  mesh.push(
    ...box([-0.36, 0.88, 0.055], [0.24, 1.32, 0.24], MANOR_STONE),
    ...box([-0.32, 1.32, 0.055], [0.2, 1.4, 0.17], MANOR_STONE),
    ...box([-0.3, 1.4, 0.055], [0.18, 1.46, 0.11], MANOR_STONE),
    ...box([-0.2, 0.86, 0.24], [0.08, 0.92, 0.72], GLOOM),
    ...box([-0.18, 0.87, 0.24], [0.06, 0.91, 0.68], F_WALNUT),
    ...beam([-0.06, 0.92, 0.24], [-0.06, 0.92, 0.68], 0.018, F_IRON),
    ...box([-0.14, 0.88, 0.64], [0.02, 0.92, 0.74], EERIE_CANDLE),
    ...box([-0.42, 0.86, 0.74], [0.3, 1.36, 0.8], F_WALNUT),
    ...quad(
      [
        [-0.44, 0.86, 0.79],
        [-0.06, 0.86, 0.98],
        [-0.06, 1.38, 0.98],
        [-0.44, 1.38, 0.79],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...quad(
      [
        [0.32, 0.86, 0.79],
        [-0.06, 0.86, 0.98],
        [-0.06, 1.38, 0.98],
        [0.32, 1.38, 0.79],
      ],
      MANOR_SLATE_SHINGLES,
    ),
    ...polygon(
      [
        [-0.38, 1.34, 0.79],
        [0.26, 1.34, 0.79],
        [-0.06, 1.34, 0.96],
      ],
      F_WALNUT,
    ),
  );
  for (const px of [-0.34, 0.22]) {
    mesh.push(
      ...post(px, 1.28, 0.24, 0.75, 0.032, F_CREAM),
      ...box([px - 0.042, 1.24, 0.24], [px + 0.042, 1.32, 0.3], MANOR_STONE),
      ...post(px, 1.28, 0.62, 0.74, 0.012, F_IRON, 4),
      ...bead([px, 1.3, 0.59], 0.036, 0.044, LAMP),
    );
  }

  mesh.push(
    ...gothicWindow(-0.32, 0.88, 1.3, 0.22, 0.28, 'y+', winGlow(0)),
    ...gothicWindow(0.36, 0.88, 0.54, 0.2, 0.32, 'y+', winGlow(2)),
    ...gothicWindow(0.36, 0.88, 0.86, 0.18, 0.22, 'y+', winGlow(4)),
    ...gothicWindow(-1.2, -0.42, 0.54, 0.22, 0.32, 'x-', winGlow(1)),
    ...gothicWindow(-1.2, 0.35, 0.54, 0.22, 0.32, 'x-', winGlow(3)),
    ...gothicWindow(0.56, 0.42, 0.54, 0.22, 0.32, 'x+', winGlow(5)),
    ...gothicWindow(-0.32, -0.98, 1.28, 0.22, 0.28, 'y-', winGlow(2)),
  );

  // --- Soaring Corner Octagonal Gothic Witch-Hat Turret ---
  const tx = 0.84;
  const ty = -0.78;
  mesh.push(
    ...cylinder(tx, ty, 0.055, 0.28, 0.52, 0.48, 8, MANOR_STONE),
    ...cylinder(tx, ty, 0.28, 1.44, 0.46, 0.44, 8, MANOR_CLAPBOARD),
    ...ringHoop(tx, ty, 0.86, 0.465, 8, 0.036, MANOR_STONE),
    ...cylinder(tx, ty, 1.42, 1.5, 0.44, 0.54, 8, F_WALNUT),
    ...cylinder(tx, ty, 1.5, 1.74, 0.58, 0.26, 8, MANOR_SLATE_SHINGLES),
    ...cylinder(tx, ty, 1.74, 2.04, 0.26, 0.025, 8, MANOR_SLATE_SHINGLES),
    ...post(tx, ty, 2.02, 2.18, 0.016, F_IRON, 4),
    ...beam([tx - 0.11, ty, 2.13], [tx + 0.11, ty, 2.13], 0.018, F_IRON),
    ...gothicWindow(tx, ty + 0.43, 1.12, 0.18, 0.34, 'y+', winGlow(1)),
    ...gothicWindow(tx + 0.43, ty, 1.12, 0.18, 0.34, 'x+', winGlow(3)),
    ...gothicWindow(tx, ty - 0.43, 1.12, 0.18, 0.34, 'y-', winGlow(2)),
    ...gothicWindow(tx - 0.43, ty, 1.12, 0.18, 0.34, 'x-', winGlow(4)),
  );

  // --- Slanted Crooked Brick Chimney with Stone Crown & Twin Pots ---
  mesh.push(
    ...mapMesh(box([-0.08, -0.78, 1.05], [0.22, -0.48, 1.88], F_BRICK), ([x, y, z]) => [
      x + (z - 1.05) * 0.14,
      y - (z - 1.05) * 0.04,
      z,
    ]),
    ...box([-0.02, -0.84, 1.84], [0.36, -0.48, 1.91], MANOR_STONE),
    ...cylinder(0.1, -0.68, 1.91, 2.02, 0.048, 0.036, 6, F_BRICK),
    ...cylinder(0.24, -0.64, 1.91, 2.0, 0.044, 0.034, 6, F_BRICK),
  );

  // --- Wrought-Iron Porch & Yard Perimeter Fence with Mossy Stone Gate Piers ---
  const gatePiers: ReadonlyArray<readonly [number, number]> = [
    [-1.4, 1.4],
    [-0.44, 1.4],
    [0.32, 1.4],
    [1.4, 1.4],
    [1.4, 0.2],
  ];
  for (const [px, py] of gatePiers) {
    mesh.push(
      ...box([px - 0.075, py - 0.075, 0.055], [px + 0.075, py + 0.075, 0.42], MANOR_STONE),
      ...box([px - 0.09, py - 0.09, 0.42], [px + 0.09, py + 0.09, 0.47], F_STONE_DARK),
    );
  }
  // Ornate wrought-iron arched entry gate spanning the two front stone courtyard gate piers
  mesh.push(
    ...beam([-0.44, 1.4, 0.46], [-0.24, 1.4, 0.62], 0.024, F_IRON),
    ...beam([-0.24, 1.4, 0.62], [0.12, 1.4, 0.62], 0.024, F_IRON),
    ...beam([0.12, 1.4, 0.62], [0.32, 1.4, 0.46], 0.024, F_IRON),
    ...beam([-0.38, 1.4, 0.51], [0.26, 1.4, 0.51], 0.016, F_IRON),
    ...post(-0.06, 1.4, 0.62, 0.72, 0.014, F_IRON, 4),
    ...bead([-0.44, 1.4, 0.5], 0.032, 0.036, LAMP),
    ...bead([0.32, 1.4, 0.5], 0.032, 0.036, LAMP),
  );
  const fenceSpans: ReadonlyArray<readonly [Vec3, Vec3, number]> = [
    [[-1.34, 1.4, 0.055], [-0.5, 1.4, 0.055], 6],
    [[0.38, 1.4, 0.055], [1.34, 1.4, 0.055], 7],
    [[1.4, 0.26, 0.055], [1.4, 1.34, 0.055], 7],
  ];
  for (const [a, b, pickets] of fenceSpans) {
    mesh.push(
      ...beam([a[0], a[1], 0.14], [b[0], b[1], 0.14], 0.022, F_IRON),
      ...beam([a[0], a[1], 0.34], [b[0], b[1], 0.34], 0.022, F_IRON),
    );
    for (let i = 1; i < pickets; i++) {
      const t = i / pickets;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      mesh.push(...post(x, y, 0.06, 0.39 + (i % 2) * 0.05, 0.015, F_IRON, 4));
    }
  }

  // --- Weathered Leaning Tombstones & Gnarled Dead Oak Tree ---
  for (const [gx, gy, h, tilt] of [
    [0.82, 1.05, 0.28, 0.14],
    [1.12, 0.72, 0.24, -0.18],
    [-1.12, 1.18, 0.22, 0.1],
  ] as const) {
    mesh.push(
      ...rotateY(
        box([gx - 0.08, gy - 0.03, 0.055], [gx + 0.08, gy + 0.03, 0.055 + h], MANOR_STONE),
        tilt,
        gx,
        0.055,
      ),
    );
  }
  mesh.push(
    ...cylinder(-1.18, -1.14, 0.055, 0.78, 0.085, 0.048, 6, F_WALNUT),
    ...beam([-1.18, -1.14, 0.56], [-0.92, -0.96, 1.08], 0.044, F_WALNUT),
    ...beam([-1.18, -1.14, 0.66], [-1.38, -1.28, 1.12], 0.042, F_WALNUT),
    ...beam([-1.18, -1.14, 0.74], [-1.08, -1.32, 1.24], 0.034, F_WALNUT),
    ...beam([-0.92, -0.96, 1.08], [-0.76, -1.04, 1.28], 0.024, F_WALNUT),
  );

  // --- Drifting Luminous Victorian Ghost (operating frames 0..7) ---
  if (frame >= 0) {
    const a = (frame / 8) * TAU;
    const gx = tx + Math.cos(a) * 0.54;
    const gy = ty + Math.sin(a) * 0.54;
    const gz = 1.15 + 0.18 * Math.sin(a * 2);
    mesh.push(
      ...cylinder(gx, gy, gz, gz + 0.28, 0.13, 0.045, 8, PHANTOM),
      ...bead([gx, gy, gz + 0.31], 0.085, 0.09, PHANTOM),
      ...beam([gx - 0.08, gy, gz + 0.21], [gx + 0.08, gy, gz + 0.24], 0.035, PHANTOM),
    );
  }
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// 6. Top Spin, 3 x 3 — HUSS Top Spin with Truss Towers, Splash Basin, Counterweight & 2-Row Gondola

export const TOPSPIN_AXLE_Z = 1.85;
const TOPSPIN_ARM = 0.98;

/** Top Spin; main arms sweep by `frame` * 45 degrees (0..7), negative is the idle pose. */
export function topSpin(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);

  // --- Ornate Fairground Deck, Fountain Splash Basin & Perimeter Safety Railings ---
  mesh.push(
    ...box([-1.44, -1.38, 0], [1.44, 1.38, 0.06], STONE),
    ...box([-1.36, -1.3, 0.06], [1.36, 1.3, 0.095], PAVING),
    // Crimson & gold decorative base skirting fascia
    ...beam([-1.42, -1.36, 0.055], [1.42, -1.36, 0.055], 0.036, CRIMSON),
    ...beam([-1.42, 1.36, 0.055], [1.42, 1.36, 0.055], 0.036, CRIMSON),
    ...beam([-1.42, -1.36, 0.055], [-1.42, 1.36, 0.055], 0.036, CRIMSON),
    ...beam([1.42, -1.36, 0.055], [1.42, 1.36, 0.055], 0.036, CRIMSON),
    // Recessed decorative fountain splash basin directly beneath the gondola
    ...box([-0.82, -0.78, 0.075], [0.82, 0.78, 0.12], STONE),
    ...box([-0.74, -0.7, 0.09], [0.74, 0.7, 0.126], WATER_POOL),
  );
  // Brass fountain nozzles along the center of the water basin
  for (let i = -2; i <= 2; i++) {
    mesh.push(
      ...post(0, i * 0.28, 0.115, 0.18, 0.024, GOLD, 5),
      ...(frame >= 0 && (i + f) % 2 === 0 ? bead([0, i * 0.28, 0.22], 0.035, 0.05, PHANTOM) : []),
    );
  }
  // Four corner lamp stanchions & decorative low perimeter guardrails
  for (const cx of [-1.36, 1.36]) {
    for (const cy of [-1.3, 1.3]) {
      mesh.push(
        ...post(cx, cy, 0.095, 0.34, 0.028, IRON),
        ...bead([cx, cy, 0.37], 0.042, 0.044, LAMP),
      );
    }
    mesh.push(...beam([cx, -1.28, 0.25], [cx, 1.28, 0.25], 0.022, GOLD));
  }

  // --- Heavy Structural A-Frame Truss Towers with Decorative Fascia & Lighting ---
  for (const y of [-1.06, 1.06]) {
    const legL: Vec3 = [-0.62, y, 0.095];
    const legR: Vec3 = [0.62, y, 0.095];
    const crown: Vec3 = [0, y, TOPSPIN_AXLE_Z];
    mesh.push(
      ...beam(legL, crown, 0.165, CRIMSON, 0.15),
      ...beam(legR, crown, 0.165, CRIMSON, 0.15),
      // Multi-bay steel & gold inner lattice cross-bracing
      ...beam([-0.46, y, 0.56], [0.46, y, 0.56], 0.075, STEEL),
      ...beam([-0.28, y, 1.1], [0.28, y, 1.1], 0.068, STEEL),
      ...beam([-0.54, y, 0.24], [0.44, y, 0.56], 0.045, GOLD),
      ...beam([0.54, y, 0.24], [-0.44, y, 0.56], 0.045, GOLD),
      ...beam([-0.42, y, 0.58], [0.26, y, 1.1], 0.042, GOLD),
      ...beam([0.42, y, 0.58], [-0.26, y, 1.1], 0.042, GOLD),
      // Decorative painted fairground tower crest panel at mid-tower
      ...box([-0.22, y - 0.095, 0.6], [0.22, y + 0.095, 1.04], NAVY),
      ...box([-0.16, y - 0.105, 0.68], [0.16, y + 0.105, 0.96], GOLD),
      // Bolted anchor plinths
      ...box([-0.78, y - 0.15, 0.095], [-0.44, y + 0.15, 0.23], IRON),
      ...box([0.44, y - 0.15, 0.095], [0.78, y + 0.15, 0.23], IRON),
      // Heavy circular upper motor bearing drum & crown finial lamp
      ...box([-0.2, y - 0.16, TOPSPIN_AXLE_Z - 0.18], [0.2, y + 0.16, TOPSPIN_AXLE_Z + 0.2], IRON),
      ...bead([0, y + (y > 0 ? 0.16 : -0.16), TOPSPIN_AXLE_Z], 0.14, 0.14, GOLD),
      ...bead([0, y, TOPSPIN_AXLE_Z + 0.25], 0.055, 0.06, LAMP),
      // Glowing fairground bulbs lining both A-frame legs
      ...bulbLine(legL, crown, 5, 0.03, f, 3),
      ...bulbLine(legR, crown, 5, 0.03, f + 1, 3),
    );
  }
  // Heavy main cross-axle shaft
  mesh.push(...beam([0, -1.2, TOPSPIN_AXLE_Z], [0, 1.2, TOPSPIN_AXLE_Z], 0.145, STEEL));

  // --- Articulated Dual Crank Arms + Sculpted Counterweight Drum + 2-Row Passenger Gondola ---
  const angle = (f * Math.PI) / 4;
  const arm: Mesh = [];
  // Twin heavy side crank arms with gold stiffening flanges & counterweight end
  for (const sy of [-0.88, 0.88]) {
    arm.push(
      ...beam([-0.82, sy, TOPSPIN_AXLE_Z], [TOPSPIN_ARM, sy, TOPSPIN_AXLE_Z], 0.14, STEEL, 0.22),
      ...beam(
        [-0.78, sy, TOPSPIN_AXLE_Z + 0.09],
        [TOPSPIN_ARM - 0.04, sy, TOPSPIN_AXLE_Z + 0.09],
        0.048,
        GOLD,
      ),
      ...bulbLine(
        [-0.7, sy + (sy > 0 ? 0.09 : -0.09), TOPSPIN_AXLE_Z],
        [TOPSPIN_ARM - 0.1, sy + (sy > 0 ? 0.09 : -0.09), TOPSPIN_AXLE_Z],
        4,
        0.026,
        f,
        2,
      ),
    );
  }
  // Massive sculpted painted steel counterweight drum on the -X end
  arm.push(
    ...box([-0.98, -0.82, TOPSPIN_AXLE_Z - 0.2], [-0.62, 0.82, TOPSPIN_AXLE_Z + 0.2], NAVY),
    ...box([-1.02, -0.78, TOPSPIN_AXLE_Z - 0.14], [-0.58, 0.78, TOPSPIN_AXLE_Z + 0.14], CRIMSON),
    ...box([-1.04, -0.72, TOPSPIN_AXLE_Z - 0.05], [-0.56, 0.72, TOPSPIN_AXLE_Z + 0.05], GOLD),
    ...box([-0.96, -0.92, TOPSPIN_AXLE_Z - 0.18], [-0.64, -0.82, TOPSPIN_AXLE_Z + 0.18], GOLD),
    ...box([-0.96, 0.82, TOPSPIN_AXLE_Z - 0.18], [-0.64, 0.92, TOPSPIN_AXLE_Z + 0.18], GOLD),
  );

  // Detailed 2-Row Back-to-Back Suspended Passenger Gondola on the +X end
  const gx = TOPSPIN_ARM;
  arm.push(
    // Gondola chassis floor beam & aerodynamic yellow/orange lower fairing
    ...box(
      [gx - 0.34, -0.78, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.34, 0.78, TOPSPIN_AXLE_Z - 0.03],
      ORANGE,
    ),
    ...box(
      [gx - 0.32, -0.82, TOPSPIN_AXLE_Z - 0.2],
      [gx + 0.32, 0.82, TOPSPIN_AXLE_Z - 0.15],
      IRON,
    ),
    ...box(
      [gx - 0.36, -0.76, TOPSPIN_AXLE_Z - 0.05],
      [gx + 0.36, 0.76, TOPSPIN_AXLE_Z + 0.01],
      GOLD,
    ),
    // Side yoke trunnions & illuminated overhead header bar
    ...box(
      [gx - 0.12, -0.84, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.12, -0.74, TOPSPIN_AXLE_Z + 0.36],
      NAVY,
    ),
    ...box(
      [gx - 0.12, 0.74, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.12, 0.84, TOPSPIN_AXLE_Z + 0.36],
      NAVY,
    ),
    ...beam([gx, -0.82, TOPSPIN_AXLE_Z + 0.35], [gx, 0.82, TOPSPIN_AXLE_Z + 0.35], 0.08, CRIMSON),
    ...bulbLine(
      [gx + 0.05, -0.68, TOPSPIN_AXLE_Z + 0.35],
      [gx + 0.05, 0.68, TOPSPIN_AXLE_Z + 0.35],
      5,
      0.026,
      f,
      2,
    ),
    // Central spine dividing the back-to-back rows
    ...box([gx - 0.055, -0.72, TOPSPIN_AXLE_Z], [gx + 0.055, 0.72, TOPSPIN_AXLE_Z + 0.28], BLUE),
  );
  // 8 individual sculpted ergonomic seats (2 back-to-back rows of 4) with OTSR harnesses!
  for (const rowSide of [-1, 1]) {
    const sx = gx + rowSide * 0.17;
    for (let seat = 0; seat < 4; seat++) {
      const sy = -0.51 + seat * 0.34;
      arm.push(
        // Seat pan & backrest cushion
        ...box(
          [sx - 0.1, sy - 0.1, TOPSPIN_AXLE_Z],
          [sx + 0.1, sy + 0.1, TOPSPIN_AXLE_Z + 0.07],
          YELLOW,
        ),
        // Over-the-shoulder restraint harness (OTSR) yoke bars
        ...beam(
          [gx + rowSide * 0.06, sy - 0.06, TOPSPIN_AXLE_Z + 0.25],
          [sx + rowSide * 0.09, sy - 0.06, TOPSPIN_AXLE_Z + 0.14],
          0.026,
          RED,
        ),
        ...beam(
          [gx + rowSide * 0.06, sy + 0.06, TOPSPIN_AXLE_Z + 0.25],
          [sx + rowSide * 0.09, sy + 0.06, TOPSPIN_AXLE_Z + 0.14],
          0.026,
          RED,
        ),
        ...beam(
          [sx + rowSide * 0.09, sy - 0.065, TOPSPIN_AXLE_Z + 0.14],
          [sx + rowSide * 0.09, sy + 0.065, TOPSPIN_AXLE_Z + 0.14],
          0.028,
          GOLD,
        ),
      );
    }
  }
  mesh.push(...rotateY(arm, angle, 0, TOPSPIN_AXLE_Z));
  return mesh;
}

/** Seats of the Top Spin riders in operating frame `frame` (0..7). */
export function topSpinSeats(frame: number): Vec3[] {
  const angle = (frame * Math.PI) / 4;
  const out: Vec3[] = [];
  for (const rowSide of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const dx = TOPSPIN_ARM + rowSide * 0.17;
      const y = -0.51 + k * 0.34;
      const dz = 0.07;
      out.push([
        dx * Math.cos(angle) + dz * Math.sin(angle),
        y,
        TOPSPIN_AXLE_Z - dx * Math.sin(angle) + dz * Math.cos(angle),
      ]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 7. Spiral Slide, 2 x 2 — Classic Fairground Helter-Skelter Lighthouse Tower

const SLIDE_TOP = 2.04;
const SLIDE_BOTTOM = 0.21;
const SLIDE_TURNS = 2.22;
const SLIDE_RADIUS = 0.67;
const SLIDE_START_ANGLE = -0.22;

/** Point on the slide's centre line, `t` from the top (0) to the bottom (1). */
export function slidePoint(t: number, radius = SLIDE_RADIUS): Vec3 {
  const a = t * SLIDE_TURNS * TAU + SLIDE_START_ANGLE;
  return [Math.cos(a) * radius, Math.sin(a) * radius, SLIDE_TOP - t * (SLIDE_TOP - SLIDE_BOTTOM)];
}

/** Spiral slide; classic weathered fairground helter-skelter lighthouse with clapboard walls, woven striped canopy & burnished enamel chute. */
export function spiralSlide(): Mesh {
  const mesh: Mesh = [];

  // --- Molded Stone Apron & Stepped Octagonal Lighthouse Base Plinth ---
  mesh.push(
    ...cylinder(0, 0, 0, 0.055, 0.96, 0.96, 16, F_STONE_DARK, { capBottom: true }),
    ...cylinder(0, 0, 0.055, 0.08, 0.92, 0.9, 16, F_STONE),
    ...ringHoop(0, 0, 0.075, 0.915, 16, 0.025, F_WALNUT),
    ...cylinder(0, 0, 0.08, 0.19, 0.56, 0.52, 12, F_STONE),
    ...cylinder(0, 0, 0.19, 0.25, 0.53, 0.49, 12, F_WALNUT),
  );

  // --- Substantial Tapered 24-bit Clapboard Lighthouse Tower ---
  const towerCourses = 8;
  const towerZ0 = 0.25;
  const towerZ1 = SLIDE_TOP + 0.04;
  const towerR0 = 0.475;
  const towerR1 = 0.375;
  for (let c = 0; c < towerCourses; c++) {
    const t0 = c / towerCourses;
    const t1 = (c + 1) / towerCourses;
    const z0 = towerZ0 + (towerZ1 - towerZ0) * t0;
    const z1 = towerZ0 + (towerZ1 - towerZ0) * t1;
    const r0 = towerR0 + (towerR1 - towerR0) * t0;
    const r1 = towerR0 + (towerR1 - towerR0) * t1;
    const courseMat = c === 2 || c === 5 ? SLIDE_CLAPBOARD_CRIMSON : SLIDE_CLAPBOARD_CREAM;
    mesh.push(...cylinder(0, 0, z0, z1, r0 + 0.008, r1, 16, courseMat));
    if (c === 2 || c === 5 || c === 7) {
      mesh.push(...ringHoop(0, 0, z1, r1 + 0.015, 16, 0.024, F_BRASS));
    }
  }

  // --- Arched Wooden Entrance Doorway at the Front-Right Base of the Lighthouse ---
  const doorA = 0.18;
  const dx = Math.cos(doorA);
  const dy = Math.sin(doorA);
  const doorR = 0.47;
  mesh.push(
    ...orientedBox(
      dx * (doorR + 0.03),
      dy * (doorR + 0.03),
      0.08,
      0.14,
      0.34,
      0.52,
      doorA,
      F_STONE,
    ),
    ...orientedBox(dx * (doorR + 0.06), dy * (doorR + 0.06), 0.08, 0.08, 0.24, 0.46, doorA, GLOOM),
    ...orientedBox(dx * (doorR + 0.05), dy * (doorR + 0.05), 0.09, 0.06, 0.2, 0.43, doorA, F_OAK),
    ...orientedBox(
      dx * (doorR + 0.045),
      dy * (doorR + 0.045),
      0.58,
      0.16,
      0.38,
      0.065,
      doorA,
      F_BURGUNDY,
    ),
    ...orientedBox(
      dx * (doorR + 0.065),
      dy * (doorR + 0.065),
      0.62,
      0.12,
      0.1,
      0.08,
      doorA,
      F_BRASS,
    ),
    ...orientedBox(dx * (doorR + 0.13), dy * (doorR + 0.13), 0.08, 0.1, 0.3, 0.055, doorA, F_STONE),
    ...bead(
      [dx * (doorR + 0.12) - dy * 0.16, dy * (doorR + 0.12) + dx * 0.16, 0.52],
      0.03,
      0.034,
      LAMP,
    ),
  );

  // --- Recessed Glazed Windows Spiraling Up the Lighthouse Tower ---
  for (let w = 0; w < 7; w++) {
    const frac = 0.18 + (w / 7) * 0.72;
    const wz = towerZ0 + (towerZ1 - towerZ0) * frac;
    const wr = towerR0 + (towerR1 - towerR0) * frac;
    const slideT = (SLIDE_TOP - wz) / (SLIDE_TOP - SLIDE_BOTTOM);
    const wa = slideT * SLIDE_TURNS * TAU + SLIDE_START_ANGLE + Math.PI * 0.92;
    const wx = Math.cos(wa) * wr;
    const wy = Math.sin(wa) * wr;
    mesh.push(
      ...orientedBox(wx, wy, wz - 0.095, 0.065, 0.17, 0.21, wa, F_CREAM),
      ...orientedBox(
        Math.cos(wa) * (wr + 0.02),
        Math.sin(wa) * (wr + 0.02),
        wz - 0.115,
        0.08,
        0.2,
        0.03,
        wa,
        F_WALNUT,
      ),
      ...orientedBox(
        Math.cos(wa) * (wr + 0.018),
        Math.sin(wa) * (wr + 0.018),
        wz - 0.072,
        0.05,
        0.12,
        0.16,
        wa,
        PANORAMIC_GLASS,
      ),
      ...orientedBox(
        Math.cos(wa) * (wr + 0.034),
        Math.sin(wa) * (wr + 0.034),
        wz - 0.005,
        0.02,
        0.13,
        0.02,
        wa,
        F_CREAM,
      ),
    );
  }

  // --- Decorative Upper Viewing Balcony, Corbels & Woven Striped Tent Pavilion Roof ---
  const balcZ = SLIDE_TOP + 0.04;
  const balcR = 0.56;
  mesh.push(
    ...cylinder(0, 0, balcZ, balcZ + 0.075, balcR, balcR, 16, F_OAK, { capBottom: true }),
    ...ringHoop(0, 0, balcZ + 0.075, balcR + 0.01, 16, 0.026, F_BRASS),
    ...cylinder(0, 0, balcZ + 0.075, balcZ + 0.29, 0.34, 0.34, 12, F_CREAM),
    ...stripedCone(
      0,
      0,
      balcZ + 0.25,
      balcZ + 0.34,
      balcR + 0.03,
      balcR + 0.05,
      16,
      F_BURGUNDY,
      F_BRASS,
    ),
    ...ringHoop(0, 0, balcZ + 0.34, balcR + 0.055, 16, 0.028, F_BRASS),
    ...stripedCone(
      0,
      0,
      balcZ + 0.34,
      balcZ + 0.58,
      balcR + 0.06,
      0.31,
      12,
      CANVAS_CRIMSON,
      CANVAS_CREAM,
    ),
    ...stripedCone(0, 0, balcZ + 0.58, balcZ + 0.78, 0.31, 0.035, 12, CANVAS_CRIMSON, CANVAS_CREAM),
    ...lathe(
      0,
      0,
      [
        [0.09, balcZ + 0.76],
        [0.065, balcZ + 0.81],
        [0.042, balcZ + 0.84],
      ],
      8,
      F_BRASS,
    ),
    ...post(0, 0, balcZ + 0.82, balcZ + 0.89, 0.016, F_CHROME, 5),
    ...polygon(
      [
        [0, 0, balcZ + 0.89],
        [0.24, 0.04, balcZ + 0.85],
        [0, 0, balcZ + 0.81],
      ],
      F_CRIMSON,
    ),
    ...bulbRing(0, 0, balcZ + 0.29, balcR + 0.06, 12, 0.022, 0, 0, 2),
  );
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const aNext = ((i + 1) / 12) * TAU;
    const aMid = (a + aNext) * 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const eaveR = balcR + 0.055;
    mesh.push(
      // Scalloped crimson & cream valance pendant hanging beneath the tent canopy eaves
      ...polygon(
        [
          [ca * eaveR, sa * eaveR, balcZ + 0.255],
          [Math.cos(aNext) * eaveR, Math.sin(aNext) * eaveR, balcZ + 0.255],
          [Math.cos(aMid) * (eaveR + 0.008), Math.sin(aMid) * (eaveR + 0.008), balcZ + 0.195],
        ],
        i % 2 === 0 ? CANVAS_CRIMSON : CANVAS_CREAM,
      ),
      ...beam(
        [ca * 0.37, sa * 0.37, balcZ - 0.14],
        [ca * (balcR - 0.02), sa * (balcR - 0.02), balcZ + 0.02],
        0.036,
        F_WALNUT,
      ),
      ...(Math.abs(((a - SLIDE_START_ANGLE + Math.PI) % TAU) - Math.PI) > 0.4
        ? [
            ...post(
              ca * (balcR - 0.04),
              sa * (balcR - 0.04),
              balcZ + 0.075,
              balcZ + 0.27,
              0.022,
              F_CREAM,
            ),
          ]
        : []),
      ...beam(
        [ca * (balcR + 0.06), sa * (balcR + 0.06), balcZ + 0.345],
        [ca * 0.31, sa * 0.31, balcZ + 0.585],
        0.018,
        F_BRASS,
      ),
      ...beam(
        [ca * 0.31, sa * 0.31, balcZ + 0.585],
        [ca * 0.035, sa * 0.035, balcZ + 0.785],
        0.016,
        F_BRASS,
      ),
    );
  }
  mesh.push(...ringHoop(0, 0, balcZ + 0.21, balcR - 0.04, 16, 0.022, F_BRASS));

  // --- Sculpted Outer Spiral Slide Trough with Burnished Brass-Enamel Bed & Carved Mahogany Fascia ---
  const profile = (t: number): Vec3[] =>
    (
      [
        [-0.175, 0.115],
        [-0.145, 0.13],
        [-0.11, 0.03],
        [-0.04, 0.0],
        [0.04, 0.0],
        [0.115, 0.032],
        [0.16, 0.165],
        [0.195, 0.145],
      ] as const
    ).map(([dr, dz]) => {
      const [x, y, z] = slidePoint(t, SLIDE_RADIUS + dr);
      return [x, y, z + dz];
    });
  const under = ([x, y, z]: Vec3): Vec3 => [x, y, z - 0.125];
  const steps = 72;
  let before = profile(0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const after = profile(t);
    mesh.push(
      ...loft(before.slice(0, 2), after.slice(0, 2), F_CREAM),
      ...loft(before.slice(1, 4), after.slice(1, 4), SLIDE_CHUTE_POLISHED),
      ...loft(before.slice(3, 5), after.slice(3, 5), i % 2 === 0 ? F_CRIMSON : F_CORAL),
      ...loft(before.slice(4, 7), after.slice(4, 7), SLIDE_CHUTE_POLISHED),
      ...loft(before.slice(6, 8), after.slice(6, 8), F_CREAM),
      ...quad([before[0]!, under(before[0]!), under(after[0]!), after[0]!], F_BURGUNDY),
      ...quad([before[7]!, under(before[7]!), under(after[7]!), after[7]!], F_BURGUNDY),
      ...quad([under(before[0]!), under(before[7]!), under(after[7]!), under(after[0]!)], F_WALNUT),
    );
    const [ox0, oy0, oz0] = before[7]!;
    const [ox1, oy1, oz1] = after[7]!;
    if (i % 2 === 0) {
      mesh.push(...beam([ox0, oy0, oz0 - 0.055], [ox1, oy1, oz1 - 0.055], 0.02, F_BRASS));
    }
    before = after;

    if (i % 5 === 3) {
      const [sx, sy, sz] = slidePoint(t, SLIDE_RADIUS + 0.13);
      const frac = Math.max(0, Math.min(1, (sz - towerZ0) / (towerZ1 - towerZ0)));
      const wr = towerR0 + (towerR1 - towerR0) * frac;
      const [ix, iy] = slidePoint(t, wr - 0.02);
      mesh.push(
        ...beam([ix, iy, sz - 0.2], [sx, sy, sz - 0.04], 0.048, F_WALNUT),
        ...beam([ix, iy, sz - 0.06], [sx, sy, sz - 0.04], 0.032, F_IRON),
      );
      if (t > 0.72) {
        mesh.push(...post(sx, sy, 0.08, sz - 0.06, 0.032, F_WALNUT));
      }
    }
  }

  // --- Top Starter Portal Archway Over Chute Entry ---
  const [ex, ey] = slidePoint(0);
  mesh.push(
    ...post(ex * 0.72, ey * 0.72, SLIDE_TOP - 0.06, SLIDE_TOP + 0.34, 0.034, F_WALNUT),
    ...post(ex * 1.24, ey * 1.24, SLIDE_TOP - 0.06, SLIDE_TOP + 0.34, 0.034, F_WALNUT),
    ...beam(
      [ex * 0.72, ey * 0.72, SLIDE_TOP + 0.34],
      [ex * 1.24, ey * 1.24, SLIDE_TOP + 0.34],
      0.068,
      F_BURGUNDY,
    ),
    ...beam(
      [ex * 0.72, ey * 0.72, SLIDE_TOP + 0.38],
      [ex * 1.24, ey * 1.24, SLIDE_TOP + 0.38],
      0.03,
      F_BRASS,
    ),
  );

  // --- Flared Run-Out Apron & Quilted Crimson-and-Ochre Landing Mat at Exit ---
  const [lx, ly, lz] = slidePoint(1);
  const exitHeading = Math.atan2(ly, lx) + Math.PI / 2;
  const tx = Math.cos(exitHeading);
  const ty = Math.sin(exitHeading);
  mesh.push(
    ...orientedBox(lx, ly, 0.08, 0.32, 0.42, lz - 0.06, exitHeading, F_WALNUT),
    ...orientedBox(lx + tx * 0.24, ly + ty * 0.24, 0.08, 0.42, 0.44, 0.085, exitHeading, F_NAVY),
    ...orientedBox(lx + tx * 0.26, ly + ty * 0.26, 0.14, 0.38, 0.4, 0.045, exitHeading, F_OCHRE),
    ...orientedBox(
      lx + tx * 0.26,
      ly + ty * 0.26,
      0.165,
      0.32,
      0.34,
      0.04,
      exitHeading,
      F_BURGUNDY,
    ),
    ...orientedBox(lx + tx * 0.43, ly + ty * 0.43, 0.08, 0.08, 0.42, 0.16, exitHeading, F_OCHRE),
  );

  return mesh;
}

/** Positions of the two riders sliding down in operating frame `frame` (0..7). */
export function spiralSlideSeats(frame: number): Vec3[] {
  const t = (frame + 1) / 10;
  const a = slidePoint(t);
  const b = slidePoint(Math.max(0.04, t - 0.42));
  return [
    [a[0], a[1], a[2] + 0.04],
    [b[0], b[1], b[2] + 0.04],
  ];
}

// ---------------------------------------------------------------------------------------------
// 8. Enterprise, 4 x 4 — Cantilevered Hydraulic Lift Boom, Turntable Base & 16 Swinging Gondolas

export const ENTERPRISE_HUB_Z = 1.46;
const ENTERPRISE_RADIUS = 1.42;
const ENTERPRISE_TILT = (42 * Math.PI) / 180;
const ENTERPRISE_AZIMUTH = (-26 * Math.PI) / 180;
const ENTERPRISE_CARS = 16;

function enterpriseRim(a: number, r = ENTERPRISE_RADIUS): Vec3 {
  const c = Math.cos(ENTERPRISE_TILT);
  const s = Math.sin(ENTERPRISE_TILT);
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const y0 = -z * s;
  const ca = Math.cos(ENTERPRISE_AZIMUTH);
  const sa = Math.sin(ENTERPRISE_AZIMUTH);
  return [x * ca - y0 * sa, x * sa + y0 * ca, ENTERPRISE_HUB_Z + z * c];
}

/** Enterprise; tilted 16-gondola spoked wheel turns by `frame` * pi/16 (0..7), negative is idle. */
export function enterprise(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);
  const spin = (f * Math.PI) / 16;

  // --- Stepped Circular Deck with Safety Curb Stripe (outer base below z = 0.11) ---
  mesh.push(
    ...cylinder(0, 0, 0, 0.075, 1.92, 1.92, 24, STONE, { capBottom: true }),
    ...stripedCone(0, 0, 0.05, 0.105, 1.88, 1.88, 24, CRIMSON, WHITE),
    ...cylinder(0, 0, 0.08, 0.11, 1.78, 1.78, 24, PAVING, { capBottom: true }),
    ...ringHoop(0, 0, 0.108, 1.66, 24, 0.025, GOLD, 0.012),
  );

  // --- Heavy Mechanical Turntable Base, Lift Boom & Rams (angled in 3/4 view!) ---
  const machine: Mesh = [
    // Bolted steel slewing-ring turntable drum
    ...cylinder(0, 0, 0.11, 0.24, 0.68, 0.64, 16, IRON),
    ...ringHoop(0, 0, 0.24, 0.65, 16, 0.036, GOLD),
    // Painted turntable machinery housing & rear counterweight ballast
    ...cylinder(0, 0, 0.24, 0.39, 0.56, 0.46, 16, NAVY),
    ...box([-0.34, 0.24, 0.12], [0.34, 0.72, 0.44], CRIMSON),
    ...box([-0.36, 0.52, 0.14], [0.36, 0.76, 0.4], GOLD),
    // Twin lateral hydraulic pump cabinets on the turntable flanks
    ...box([-0.58, -0.22, 0.12], [-0.36, 0.26, 0.36], STEEL),
    ...box([0.36, -0.22, 0.12], [0.58, 0.26, 0.36], STEEL),
    // Heavy pivot trunnion cheeks supporting the lift boom
    ...box([-0.24, 0.3, 0.34], [-0.14, 0.56, 0.6], IRON),
    ...box([0.14, 0.3, 0.34], [0.24, 0.56, 0.6], IRON),
    // Main inclined cantilevered box-girder lift boom from rear trunnion up to wheel hub
    ...beam([0, 0.46, 0.38], [0, 0, ENTERPRISE_HUB_Z], 0.22, STEEL, 0.26),
    ...beam([-0.11, 0.46, 0.42], [-0.09, 0, ENTERPRISE_HUB_Z - 0.04], 0.042, CRIMSON),
    ...beam([0.11, 0.46, 0.42], [0.09, 0, ENTERPRISE_HUB_Z - 0.04], 0.042, CRIMSON),
    ...beam([0, 0.46, 0.52], [0, 0, ENTERPRISE_HUB_Z + 0.06], 0.05, GOLD),
    // Twin gleaming chrome & red telescoping hydraulic lift rams pushing the boom from the front base!
    ...beam([-0.2, -0.28, 0.22], [-0.15, 0.14, 0.88], 0.078, CRIMSON),
    ...beam([0.2, -0.28, 0.22], [0.15, 0.14, 0.88], 0.078, CRIMSON),
    ...beam([-0.15, 0.14, 0.88], [-0.11, 0.06, 1.24], 0.048, CHROME),
    ...beam([0.15, 0.14, 0.88], [0.11, 0.06, 1.24], 0.048, CHROME),
  ];
  mesh.push(...rotateZ(machine, ENTERPRISE_AZIMUTH));

  // --- Tilted Central Spinner Hubcap & Spoked Steel Wheel Frame (16 Spokes!) ---
  const hub: Vec3 = [0, 0, ENTERPRISE_HUB_Z];
  const ca = Math.cos(ENTERPRISE_AZIMUTH);
  const sa = Math.sin(ENTERPRISE_AZIMUTH);
  const ny0 = Math.cos(ENTERPRISE_TILT);
  const nx = -ny0 * sa;
  const ny = ny0 * ca;
  const nz = Math.sin(ENTERPRISE_TILT);
  mesh.push(
    ...beam(
      [hub[0] - nx * 0.16, hub[1] - ny * 0.16, hub[2] - nz * 0.16],
      [hub[0] + nx * 0.14, hub[1] + ny * 0.14, hub[2] + nz * 0.14],
      0.34,
      NAVY,
      0.34,
    ),
    ...bead([hub[0] + nx * 0.16, hub[1] + ny * 0.16, hub[2] + nz * 0.16], 0.17, 0.15, GOLD),
    ...bead([hub[0] + nx * 0.23, hub[1] + ny * 0.23, hub[2] + nz * 0.23], 0.075, 0.075, LAMP),
  );

  const colours = [RED, BLUE, YELLOW, GREEN];
  const segments = ENTERPRISE_CARS * 2;
  for (let i = 0; i < segments; i++) {
    const a0 = spin + (i / segments) * TAU;
    const a1 = spin + ((i + 1) / segments) * TAU;
    // Dual outer steel wheel rim hoops + inner compression truss ring
    const o0 = enterpriseRim(a0, ENTERPRISE_RADIUS);
    const o1 = enterpriseRim(a1, ENTERPRISE_RADIUS);
    const m0 = enterpriseRim(a0, ENTERPRISE_RADIUS * 0.56);
    const m1 = enterpriseRim(a1, ENTERPRISE_RADIUS * 0.56);
    mesh.push(
      ...beam(o0, o1, 0.062, IVORY),
      ...beam(
        [o0[0] - nx * 0.07, o0[1] - ny * 0.07, o0[2] - nz * 0.07],
        [o1[0] - nx * 0.07, o1[1] - ny * 0.07, o1[2] - nz * 0.07],
        0.044,
        STEEL,
      ),
      ...beam(m0, m1, 0.042, GOLD),
    );
  }

  // 16 radial steel spokes, diagonal truss bracing, chasing bulbs & 16 distinct enclosed swinging gondolas
  for (let i = 0; i < ENTERPRISE_CARS; i++) {
    const a = spin + (i / ENTERPRISE_CARS) * TAU;
    const p = enterpriseRim(a, ENTERPRISE_RADIUS);
    const inner = enterpriseRim(a, ENTERPRISE_RADIUS * 0.56);
    const nextInner = enterpriseRim(a + TAU / ENTERPRISE_CARS, ENTERPRISE_RADIUS * 0.56);
    const col = colours[i % colours.length]!;
    const lit = frame < 0 ? i % 2 === 0 : (i + f) % 3 !== 0;

    mesh.push(
      // Main radial steel spoke & golden web cross-brace
      ...beam(hub, p, 0.052, NAVY),
      ...beam(inner, enterpriseRim(a + TAU / ENTERPRISE_CARS, ENTERPRISE_RADIUS), 0.03, GOLD),
      ...beam(nextInner, p, 0.026, STEEL),
      // Fairground rim light at each spoke junction
      ...bead(
        [p[0] + nx * 0.055, p[1] + ny * 0.055, p[2] + nz * 0.055],
        0.03,
        0.03,
        lit ? LAMP : GOLD,
      ),
    );

    // Distinct enclosed swinging Enterprise gondola pod (kept within r <= 0.145 so total reach <= 1.565 <= 1.70!)
    const tangent = a + Math.PI / 2 + ENTERPRISE_AZIMUTH;
    const gx = p[0];
    const gy = p[1];
    const gz = p[2];
    mesh.push(
      // Twin pivot hanger yoke arms suspending the enclosed pod from the rim
      ...beam([gx, gy, gz + 0.02], [gx, gy, gz - 0.07], 0.04, IRON),
      // Sleek tapered futuristic lower gondola fuselage + golden trim belt
      ...orientedBox(gx, gy, gz - 0.125, 0.25, 0.185, 0.105, tangent, col),
      ...orientedBox(gx, gy, gz - 0.035, 0.265, 0.195, 0.032, tangent, GOLD),
      // Wraparound tinted panoramic glass canopy dome + cockpit roll-cage arch
      ...orientedBox(gx, gy, gz - 0.005, 0.22, 0.165, 0.11, tangent, GLASS),
      ...orientedBox(gx, gy, gz + 0.095, 0.17, 0.145, 0.048, tangent, col),
      ...orientedBox(gx, gy, gz + 0.02, 0.045, 0.18, 0.115, tangent, CHROME),
    );
  }

  return mesh;
}

/** Seats of the Enterprise riders in operating frame `frame` (0..7). */
export function enterpriseSeats(frame: number): Vec3[] {
  const spin = (frame * Math.PI) / 16;
  return Array.from({ length: ENTERPRISE_CARS }, (_, i) => {
    const p = enterpriseRim(spin + (i / ENTERPRISE_CARS) * TAU);
    return [p[0], p[1], p[2] + 0.015] as Vec3;
  });
}

// ---------------------------------------------------------------------------------------------
// 9. Observation Tower, 1 x 1 — Art-Deco Base Station, Open Steel Lattice Mast & Panoramic Cabin

export const TOWER_CABIN_Z = [0.5, 0.9, 1.4, 2.0, 2.5, 2.2, 1.6, 1.0] as const;

/** Art-Deco warm limestone & antique-bronze base station (drawn at level 0). */
export function observationTowerBase(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.065, 0.46, 0.46, 8, F_STONE_DARK, { capBottom: true }),
    ...ringHoop(0, 0, 0.068, 0.445, 8, 0.02, F_BRASS),
    ...cylinder(0, 0, 0.065, 0.35, 0.38, 0.365, 8, PANORAMIC_GLASS),
    ...cylinder(0, 0, 0.065, 0.145, 0.4, 0.39, 8, F_LIMESTONE),
    ...cylinder(0, 0, 0.34, 0.39, 0.41, 0.38, 8, F_LIMESTONE),
    ...cylinder(0, 0, 0.39, 0.435, 0.34, 0.25, 8, F_NAVY),
    ...ringHoop(0, 0, 0.385, 0.395, 8, 0.024, F_BRASS),
    ...ringHoop(0, 0, 0.43, 0.255, 8, 0.022, F_BRASS),
    ...box([-0.15, 0.32, 0.065], [0.15, 0.44, 0.31], F_LIMESTONE),
    ...box([-0.1, 0.41, 0.065], [0.1, 0.455, 0.25], GLOOM),
    ...box([-0.18, 0.34, 0.29], [0.18, 0.48, 0.34], F_NAVY),
    ...box([-0.19, 0.35, 0.32], [0.19, 0.49, 0.345], F_BRASS),
    ...bead([-0.11, 0.495, 0.325], 0.02, 0.02, LAMP),
    ...bead([0, 0.495, 0.325], 0.02, 0.02, LAMP),
    ...bead([0.11, 0.495, 0.325], 0.02, 0.02, LAMP),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    const x = Math.cos(a) * 0.388;
    const y = Math.sin(a) * 0.388;
    mesh.push(
      ...post(x, y, 0.065, 0.37, 0.036, F_LIMESTONE, 4),
      ...post(Math.cos(a) * 0.405, Math.sin(a) * 0.405, 0.14, 0.34, 0.015, F_BRASS, 4),
    );
  }
  return mesh;
}

/** A repeatable one-level riveted steel lattice truss mast segment (exact physical height = 1 level). */
export function observationTowerShaftSection(): Mesh {
  const top = 1 / (39.19 / 16);
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, top, 0.034, 0.034, 8, F_IRON),
    ...post(0.048, 0, 0, top, 0.012, F_CHROME, 4),
    ...post(-0.048, 0, 0, top, 0.012, F_CHROME, 4),
  ];
  const corners = [
    [-0.094, -0.094],
    [0.094, -0.094],
    [0.094, 0.094],
    [-0.094, 0.094],
  ] as const;
  corners.forEach(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length]!;
    mesh.push(
      ...beam([x, y, 0], [x, y, top], 0.034, F_GUNMETAL_MAST),
      ...beam([x, y, 0.018], [nx, ny, 0.018], 0.02, F_IRON),
      ...beam([x, y, top - 0.018], [nx, ny, top - 0.018], 0.02, F_IRON),
      ...beam([x, y, 0.02], [nx, ny, top - 0.02], 0.02, F_STEEL),
      ...beam([x, y, top - 0.02], [nx, ny, 0.02], 0.018, F_BRASS),
    );
  });
  return mesh;
}

const F_GUNMETAL_MAST = archMat('steel', [72, 80, 92], { finish: 'metal', grain: 14, seed: 137 });

/** Art-Deco crown observation turret, heritage striped dome & glowing bronze beacon spire. */
export function observationTowerTop(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.08, 0.22, 0.34, 12, F_IRON, { capBottom: true }),
    ...cylinder(0, 0, 0.08, 0.13, 0.36, 0.36, 12, F_LIMESTONE),
    ...ringHoop(0, 0, 0.135, 0.365, 12, 0.022, F_BRASS),
    ...cylinder(0, 0, 0.13, 0.36, 0.31, 0.31, 12, PANORAMIC_GLASS),
    ...cylinder(0, 0, 0.36, 0.42, 0.37, 0.35, 12, F_NAVY),
    ...ringHoop(0, 0, 0.415, 0.365, 12, 0.024, F_BRASS),
    ...stripedCone(0, 0, 0.42, 0.68, 0.34, 0.1, 12, CANVAS_CRIMSON, CANVAS_CREAM),
    ...cylinder(0, 0, 0.68, 0.72, 0.12, 0.1, 8, F_BRASS),
    ...bead([0, 0, 0.77], 0.068, 0.064, LAMP),
    ...cylinder(0, 0, 0.82, 0.86, 0.09, 0.035, 8, F_BRASS),
    ...cylinder(0, 0, 0.85, 1.08, 0.022, 0.008, 6, F_CHROME),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    mesh.push(...post(Math.cos(a) * 0.325, Math.sin(a) * 0.325, 0.13, 0.37, 0.018, F_BRASS, 4));
  }
  return mesh;
}

/** Panoramic rotating tinted-glass & antique-brass Art-Deco cabin with burgundy interior seating ring. */
export function observationTowerCabin(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.075, 0.21, 0.36, 16, F_NAVY, { capBottom: true }),
    ...cylinder(0, 0, 0.075, 0.118, 0.38, 0.38, 16, F_BRASS),
    ...ringHoop(0, 0, 0.118, 0.385, 16, 0.02, F_COPPER),
    ...cylinder(0, 0, 0.118, 0.165, 0.368, 0.36, 16, PANORAMIC_GLASS),
    ...cylinder(0, 0, 0.268, 0.312, 0.344, 0.335, 16, PANORAMIC_GLASS),
    ...cylinder(0, 0, 0.12, 0.31, 0.24, 0.24, 12, GLOOM),
    ...cylinder(0, 0, 0.145, 0.235, 0.32, 0.31, 12, F_BURGUNDY),
    ...ringHoop(0, 0, 0.238, 0.315, 12, 0.022, F_CREAM),
    ...cylinder(0, 0, 0.12, 0.33, 0.16, 0.16, 12, F_BRASS),
    ...cylinder(0, 0, 0.31, 0.352, 0.38, 0.37, 16, F_BRASS),
    ...cylinder(0, 0, 0.352, 0.405, 0.355, 0.22, 16, F_NAVY),
    ...cylinder(0, 0, 0.405, 0.44, 0.19, 0.15, 12, F_STEEL),
    ...bulbRing(0, 0, 0.332, 0.39, 12, 0.02, 0, 0, 2),
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    mesh.push(
      ...beam([ca * 0.368, sa * 0.368, 0.115], [ca * 0.338, sa * 0.338, 0.315], 0.02, F_BRASS),
      ...(i % 3 === 0
        ? [...orientedBox(ca * 0.348, sa * 0.348, 0.165, 0.016, 0.12, 0.105, a, PANORAMIC_GLASS)]
        : []),
      ...beam([ca * 0.21, sa * 0.21, 0.005], [ca * 0.36, sa * 0.36, 0.075], 0.018, F_STEEL),
    );
  }
  return mesh;
}

/** Observation tower; the cabin climbs with `frame` 0..7, negative is the idle pose (at rest). */
export function observationTower(frame: number): Mesh {
  const cabinZ = frame < 0 ? 0.3 : TOWER_CABIN_Z[frame]!;
  const section = observationTowerShaftSection();
  const mesh = observationTowerBase();
  for (let i = 0; i < 8; i++) mesh.push(...translateMesh(section, 0, 0, 0.23 + i / (39.19 / 16)));
  mesh.push(...translateMesh(observationTowerTop(), 0, 0, 3.4));
  mesh.push(...translateMesh(observationTowerCabin(), 0, 0, cabinZ));
  return mesh;
}

/** Riders in the cabin in operating frame `frame` (0..7). */
export function observationTowerSeats(frame: number): Vec3[] {
  const cabinZ = TOWER_CABIN_Z[frame]!;
  return Array.from({ length: 4 }, (_, i) => {
    const a = (i / 4) * TAU + (frame * Math.PI) / 8;
    return [Math.cos(a) * 0.21, Math.sin(a) * 0.21, cabinZ + 0.09] as Vec3;
  });
}
