import {
  beam,
  box,
  cylinder,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** 24-bit weathered architectural/fairground material with micro-grain (PR #340 miniature standard). */
export function weatheredMaterial(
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

/** 24-bit standing-seam corrugated/ribbed architectural metal roof material. */
export function ribbedMetalMaterial(
  rampName: string,
  base: Rgb,
  ribAxis: 'x' | 'y' = 'x',
  seed = 71,
): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      const coord = ribAxis === 'x' ? x : y;
      const rib = (coord + 4) * 7.5;
      const col = Math.floor(rib);
      const f = rib - col;
      const seam = f < 0.14 ? -28 : f < 0.26 ? 16 : f > 0.88 ? -10 : 0;
      const panelVar = (hash2(col, Math.floor((z / PHYSICAL_Z + 2) * 3), seed) - 0.5) * 14;
      const grit = (hash2(Math.floor((x + 4) * 40), Math.floor((y + 4) * 40), seed + 9) - 0.5) * 10;
      const d = seam + panelVar + grit;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.98), clampByte(base[2] + d * 0.95)];
    },
  });
}

/** Harmonized 24-bit miniature fairground & industrial materials (zero plastic neon primaries). */
export const ARCH = {
  concrete: weatheredMaterial('stone', [140, 136, 128], { finish: 'masonry', grain: 22, seed: 11 }),
  concreteDark: weatheredMaterial('stone', [98, 96, 94], {
    finish: 'masonry',
    grain: 20,
    seed: 13,
  }),
  asphalt: weatheredMaterial('asphalt', [84, 86, 92], { finish: 'masonry', grain: 20, seed: 17 }),
  parquet: weatheredMaterial('timber', [154, 122, 86], { finish: 'wood', grain: 18, seed: 19 }),
  steelPlate: weatheredMaterial('steel', [128, 138, 152], { finish: 'metal', grain: 16, seed: 23 }),
  gunmetal: weatheredMaterial('steel', [62, 70, 82], { finish: 'metal', grain: 14, seed: 29 }),
  chrome: weatheredMaterial('white', [194, 198, 202], { finish: 'metal', grain: 10, seed: 31 }),
  antiqueBrass: weatheredMaterial('animal-gold', [192, 154, 74], {
    finish: 'metal',
    grain: 14,
    seed: 37,
  }),
  copper: weatheredMaterial('orange', [174, 104, 64], { finish: 'metal', grain: 16, seed: 41 }),
  cream: weatheredMaterial('animal-ivory', [206, 196, 174], {
    finish: 'paint',
    grain: 12,
    seed: 43,
  }),
  crimson: weatheredMaterial('red', [166, 62, 54], { finish: 'paint', grain: 14, seed: 47 }),
  burgundy: weatheredMaterial('red', [118, 46, 48], { finish: 'paint', grain: 14, seed: 53 }),
  navy: weatheredMaterial('blue', [58, 80, 110], { finish: 'paint', grain: 14, seed: 59 }),
  slateBlue: weatheredMaterial('blue', [82, 110, 142], { finish: 'metal', grain: 14, seed: 61 }),
  teal: weatheredMaterial('signal', [70, 128, 122], { finish: 'metal', grain: 14, seed: 67 }),
  forest: weatheredMaterial('green', [68, 114, 72], { finish: 'paint', grain: 14, seed: 71 }),
  ochre: weatheredMaterial('animal-gold', [204, 162, 74], { finish: 'paint', grain: 14, seed: 73 }),
  plum: weatheredMaterial('purple', [106, 78, 118], { finish: 'paint', grain: 14, seed: 79 }),
  coral: weatheredMaterial('orange', [186, 108, 68], { finish: 'paint', grain: 14, seed: 83 }),
  darkWood: weatheredMaterial('wood', [92, 60, 42], { finish: 'wood', grain: 16, seed: 89 }),
  rubber: weatheredMaterial('gloom', [40, 40, 48], { finish: 'masonry', grain: 10, seed: 97 }),
  tintedGlass: material(ramp('glass'), {
    finish: 'glass',
    rgbShader: ([x, y, z]) => {
      const diag = ((x + y + 4) * 4.8 + (z / PHYSICAL_Z) * 4.2) % 1;
      const glint = diag > 0.2 && diag < 0.34 ? 36 : diag > 0.4 && diag < 0.46 ? 16 : 0;
      return [clampByte(52 + glint), clampByte(76 + glint * 1.08), clampByte(98 + glint * 1.15)];
    },
  }),
  canopySlate: ribbedMetalMaterial('blue', [64, 84, 110], 'x', 101),
  canopySteel: ribbedMetalMaterial('steel', [124, 130, 136], 'x', 103),
  canopyBurgundy: ribbedMetalMaterial('red', [128, 52, 48], 'x', 107),
} as const;

/** Harmonized vintage lacquer car colors for Dodgems & drop-tower seats. */
export const VINTAGE_CAR_COLOURS: readonly Material[] = [
  ARCH.crimson,
  ARCH.slateBlue,
  ARCH.ochre,
  ARCH.forest,
  ARCH.coral,
  ARCH.plum,
  ARCH.teal,
];

const mat = (name: string, finish?: Material['finish'], levelBias?: number): Material =>
  material(ramp(name), {
    ...(finish ? { finish } : {}),
    ...(levelBias !== undefined ? { levelBias } : {}),
  });

/** Shared materials for the flat-ride models in this folder. */
export const M = {
  white: mat('white'),
  ivory: mat('animal-ivory'),
  red: mat('red'),
  crimson: mat('red', 'paint', -1),
  blue: mat('blue'),
  navy: mat('blue', 'metal', -1),
  yellow: mat('yellow'),
  gold: mat('yellow', 'metal'),
  green: mat('green'),
  emerald: mat('green', 'paint', -1),
  leaf: mat('grass'),
  orange: mat('orange'),
  copper: mat('orange', 'metal'),
  pink: mat('pink'),
  purple: mat('purple'),
  royalPurple: mat('purple', 'paint', -1),
  steel: mat('steel', 'metal'),
  darkSteel: mat('steel', 'metal', -1),
  chrome: mat('white', 'metal'),
  slate: mat('animal-slate', 'masonry'),
  wood: mat('wood', 'wood'),
  darkWood: mat('wood', 'wood', -1),
  timber: mat('timber', 'wood'),
  glass: mat('glass', 'glass'),
  foam: mat('foam', 'glass'),
  stone: mat('stone', 'masonry'),
  stoneDark: mat('stone', 'masonry', -1),
  brick: mat('brick', 'masonry'),
  paving: mat('paving', 'masonry'),
  dirt: mat('dirt', 'masonry'),
  asphalt: mat('asphalt', 'masonry'),
  gloom: mat('gloom'),
  skin: mat('skin'),
  chestnut: mat('animal-chestnut', 'wood'),
  lit: material(ramp('yellow'), { fixedLevel: 4 }),
  warmGlow: material(ramp('orange'), { fixedLevel: 4 }),
  redGlow: material(ramp('red'), { fixedLevel: 4 }),
  cyanGlow: material(ramp('signal'), { fixedLevel: 4 }),
  teal: mat('signal', 'metal'),
} as const;

export const TAU = Math.PI * 2;

/** Colours handed out to cars and seats in turn. */
export const CAR_COLOURS: readonly Material[] = [
  M.red,
  M.blue,
  M.yellow,
  M.green,
  M.orange,
  M.purple,
  M.pink,
];

/** Clipped topiary foliage with organic clumped leaf shading (isotropic across views). */
export function foliageMaterial(seed = 1): Material {
  const leaf = ramp('green');
  const sunlit = ramp('grass');
  return material(leaf, {
    levelBias: -1,
    shader: (p: Vec3, level: number) => {
      const cx = Math.floor(p[0] * 24);
      const cy = Math.floor(p[1] * 24);
      const cz = Math.floor(p[2] * 32);
      const r = hash2(cx * 31 + cz, cy * 17 - cz, seed);
      const clump = hash2(cx >> 1, (cy >> 1) + (cz >> 1) * 7, seed + 5);
      const shifted = level + (r < 0.22 ? -1 : r > 0.78 ? 1 : 0) + (clump > 0.68 ? 1 : 0);
      const lit = Math.max(0, Math.min(4, shifted));
      if (lit >= 3 && r > 0.5) return sunlit[Math.min(4, lit)]!;
      return leaf[lit]!;
    },
  });
}

/** Rectangular plinth `width` x `length`, centred on the origin, `height` tall. */
export function plinth(width: number, length: number, height: number, m: Material = M.stone): Mesh {
  return box([-width / 2, -length / 2, 0], [width / 2, length / 2, height], m);
}

/** Stepped architectural plinth with a bevelled lower apron and trimmed upper deck. */
export function steppedPlinth(
  width: number,
  length: number,
  height: number,
  apronMat: Material = M.stoneDark,
  deckMat: Material = M.paving,
  borderMat?: Material,
): Mesh {
  const mid = height * 0.45;
  const inset = 0.04;
  const mesh: Mesh = [
    ...box([-width / 2, -length / 2, 0], [width / 2, length / 2, mid], apronMat),
    ...box(
      [-width / 2 + inset, -length / 2 + inset, mid],
      [width / 2 - inset, length / 2 - inset, height],
      deckMat,
    ),
  ];
  if (borderMat) {
    const bw = width / 2 - inset;
    const bl = length / 2 - inset;
    const t = 0.045;
    mesh.push(
      ...box([-bw, -bl, height - 0.015], [bw, -bl + t, height + 0.012], borderMat),
      ...box([-bw, bl - t, height - 0.015], [bw, bl, height + 0.012], borderMat),
      ...box([-bw, -bl, height - 0.015], [-bw + t, bl, height + 0.012], borderMat),
      ...box([bw - t, -bl, height - 0.015], [bw, bl, height + 0.012], borderMat),
    );
  }
  return mesh;
}

/** Checkered tiled floor inset flush on top of a plinth. */
export function checkeredFloor(
  width: number,
  length: number,
  z: number,
  cols: number,
  rows: number,
  matA: Material,
  matB: Material,
  thickness = 0.012,
): Mesh {
  const out: Mesh = [];
  const dx = width / cols;
  const dy = length / rows;
  const x0 = -width / 2;
  const y0 = -length / 2;
  for (let ix = 0; ix < cols; ix++) {
    for (let iy = 0; iy < rows; iy++) {
      const m = (ix + iy) % 2 === 0 ? matA : matB;
      out.push(
        ...box(
          [x0 + ix * dx, y0 + iy * dy, z],
          [x0 + (ix + 1) * dx, y0 + (iy + 1) * dy, z + thickness],
          m,
        ),
      );
    }
  }
  return out;
}

/** A row of bulbs along a line; bulb `i` is lit when `(i + frame) % period === 0` and frame >= 0. */
export function bulbs(
  from: Vec3,
  to: Vec3,
  count: number,
  frame: number,
  period = 8,
  size = 0.05,
  litMat: Material = M.lit,
  offMat: Material = M.ivory,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    const z = from[2] + (to[2] - from[2]) * t;
    const on = frame >= 0 && (i + frame) % period === 0;
    out.push(
      ...box(
        [x - size / 2, y - size / 2, z - size / 2],
        [x + size / 2, y + size / 2, z + size / 2],
        on ? litMat : offMat,
      ),
    );
  }
  return out;
}

/** Vertical cylinder wall whose panels alternate between two materials. */
export function stripedWall(
  r: number,
  z0: number,
  z1: number,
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
          [Math.cos(a0) * r, Math.sin(a0) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z1],
          [Math.cos(a0) * r, Math.sin(a0) * r, z1],
        ],
        i % 2 === 0 ? a : b,
      ),
    );
  }
  return out;
}

/** Slim vertical post. */
export function post(
  x: number,
  y: number,
  z0: number,
  z1: number,
  radius: number,
  m: Material,
): Mesh {
  return cylinder(x, y, z0, z1, radius, radius, 6, m);
}

/** Smooth 3D torus/ring in the XY, XZ, or YZ plane using beam segments. */
export function torusRing(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  tube: number,
  segments: number,
  plane: 'xy' | 'xz' | 'yz',
  matMain: Material,
  accentMat?: Material,
  accentEvery = 4,
): Mesh {
  const out: Mesh = [];
  const pt = (angle: number): Vec3 => {
    const c = Math.cos(angle) * radius;
    const s = Math.sin(angle) * radius;
    if (plane === 'xy') return [cx + c, cy + s, cz];
    if (plane === 'xz') return [cx + c, cy, cz + s];
    return [cx, cy + c, cz + s];
  };
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    const m = accentMat && i % accentEvery === 0 ? accentMat : matMain;
    out.push(...beam(pt(a0), pt(a1), tube, m));
  }
  return out;
}

/** Curved semicircular or elliptical arch built from beam segments. */
export function archCurve(
  cx: number,
  cy: number,
  zBase: number,
  radius: number,
  rise: number,
  thickness: number,
  axis: 'x' | 'y',
  segments: number,
  matMain: Material,
  depth = thickness,
): Mesh {
  const out: Mesh = [];
  const pt = (t: number): Vec3 => {
    const a = t * Math.PI;
    const span = Math.cos(a) * radius;
    const z = zBase + Math.sin(a) * rise;
    return axis === 'x' ? [cx + span, cy, z] : [cx, cy + span, z];
  };
  for (let i = 0; i < segments; i++) {
    out.push(...beam(pt(i / segments), pt((i + 1) / segments), thickness, matMain, depth));
  }
  return out;
}

/** Hanging scalloped drapery valance around a circle of radius `r`. */
export function scallopedValance(
  r: number,
  zTop: number,
  zBot: number,
  count: number,
  matA: Material,
  matB: Material,
  trimMat?: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const a0 = (i / count) * TAU;
    const a1 = ((i + 1) / count) * TAU;
    const am = (a0 + a1) / 2;
    const aL = a0 + (a1 - a0) * 0.22;
    const aR = a0 + (a1 - a0) * 0.78;
    const m = i % 2 === 0 ? matA : matB;
    const p0: Vec3 = [Math.cos(a0) * r, Math.sin(a0) * r, zTop];
    const p1: Vec3 = [Math.cos(a1) * r, Math.sin(a1) * r, zTop];
    const pL: Vec3 = [Math.cos(aL) * (r + 0.015), Math.sin(aL) * (r + 0.015), zBot + 0.025];
    const pM: Vec3 = [Math.cos(am) * (r + 0.02), Math.sin(am) * (r + 0.02), zBot];
    const pR: Vec3 = [Math.cos(aR) * (r + 0.015), Math.sin(aR) * (r + 0.015), zBot + 0.025];
    out.push(...polygon([p0, pL, pM, pR, p1], m));
    if (trimMat) {
      out.push(
        ...beam(p0, pL, 0.014, trimMat),
        ...beam(pL, pM, 0.014, trimMat),
        ...beam(pM, pR, 0.014, trimMat),
        ...beam(pR, p1, 0.014, trimMat),
      );
    }
  }
  return out;
}

/** Sculpted dome or orb made from stacked latitude bands. */
export function dome(
  cx: number,
  cy: number,
  zBase: number,
  radius: number,
  height: number,
  rings: number,
  segments: number,
  matMain: Material,
  options: { startAngle?: number; endAngle?: number; capBottom?: boolean; phase?: number } = {},
): Mesh {
  const start = options.startAngle ?? 0;
  const end = options.endAngle ?? Math.PI / 2;
  const out: Mesh = [];
  for (let i = 0; i < rings; i++) {
    const a0 = start + (i / rings) * (end - start);
    const a1 = start + ((i + 1) / rings) * (end - start);
    const r0 = Math.max(0.001, Math.cos(a0) * radius);
    const r1 = Math.max(0, Math.cos(a1) * radius);
    const z0 = zBase + Math.sin(a0) * height;
    const z1 = zBase + Math.sin(a1) * height;
    out.push(
      ...cylinder(cx, cy, z0, z1, r0, r1, segments, matMain, {
        capTop: r1 > 0.005 && i === rings - 1,
        capBottom: Boolean(options.capBottom && i === 0),
        phase: options.phase,
      }),
    );
  }
  return out;
}

/** Ornate glowing pedestal or hanging lantern. */
export function lantern(
  x: number,
  y: number,
  zBase: number,
  scale = 1,
  frameMat: Material = M.gold,
  glowMat: Material = M.warmGlow,
): Mesh {
  const s = scale;
  return [
    ...cylinder(x, y, zBase, zBase + 0.025 * s, 0.032 * s, 0.042 * s, 6, frameMat, {
      capBottom: true,
    }),
    ...cylinder(x, y, zBase + 0.025 * s, zBase + 0.095 * s, 0.036 * s, 0.044 * s, 6, glowMat),
    ...cylinder(x, y, zBase + 0.095 * s, zBase + 0.125 * s, 0.052 * s, 0.014 * s, 6, frameMat),
    ...cylinder(x, y, zBase + 0.125 * s, zBase + 0.145 * s, 0.016 * s, 0.004 * s, 6, frameMat),
  ];
}

/** Sculpted seated rider with distinct torso, shoulders, head, and hair/cap. */
export function sculptedRider(
  x: number,
  y: number,
  z: number,
  heading: number,
  shirtMat: Material,
  hairMat: Material = M.darkWood,
): Mesh {
  const local: Mesh = [
    // Legs / lap
    ...box([0.01, -0.045, 0], [0.085, 0.045, 0.048], M.darkSteel),
    // Torso
    ...box([-0.048, -0.056, 0.025], [0.038, 0.056, 0.155], shirtMat),
    // Arms reaching forward
    ...beam([0, -0.058, 0.13], [0.068, -0.045, 0.095], 0.026, shirtMat),
    ...beam([0, 0.058, 0.13], [0.068, 0.045, 0.095], 0.026, shirtMat),
    // Neck & head
    ...cylinder(-0.004, 0, 0.155, 0.232, 0.044, 0.042, 7, M.skin, { capBottom: true }),
    // Hair / cap crown
    ...cylinder(-0.008, 0, 0.212, 0.252, 0.046, 0.028, 7, hairMat),
  ];
  return translateMesh(rotateZ(local, heading), x, y, z);
}

/** Open structural 4-chord steel lattice bay with cross-bracing and horizontal ring. */
export function latticeBay(
  corners: readonly (readonly [number, number])[],
  z0: number,
  z1: number,
  braceMat: Material = M.steel,
  girtMat: Material = M.darkSteel,
  braceWidth = 0.028,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < corners.length; i++) {
    const [x0, y0] = corners[i]!;
    const [x1, y1] = corners[(i + 1) % corners.length]!;
    out.push(
      ...beam([x0, y0, z0], [x1, y1, z0], braceWidth * 1.15, girtMat),
      ...beam([x0, y0, z0], [x1, y1, z1], braceWidth, braceMat),
      ...beam([x1, y1, z0], [x0, y0, z1], braceWidth * 0.85, braceMat),
    );
  }
  return out;
}

/** Perimeter safety railing along a line with posts and double horizontal bars. */
export function railSegment(
  a: Vec3,
  b: Vec3,
  height: number,
  posts: number,
  postMat: Material = M.steel,
  barMat: Material = M.gold,
): Mesh {
  const out: Mesh = [];
  const topA: Vec3 = [a[0], a[1], a[2] + height];
  const topB: Vec3 = [b[0], b[1], b[2] + height];
  const midA: Vec3 = [a[0], a[1], a[2] + height * 0.52];
  const midB: Vec3 = [b[0], b[1], b[2] + height * 0.52];
  out.push(...beam(topA, topB, 0.024, barMat), ...beam(midA, midB, 0.016, postMat));
  for (let i = 0; i <= posts; i++) {
    const t = posts === 0 ? 0 : i / posts;
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    out.push(...post(x, y, a[2], a[2] + height, 0.016, postMat));
  }
  return out;
}
