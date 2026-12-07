import {
  PHYSICAL_Z,
  beam,
  box,
  cylinder,
  mapMesh,
  material,
  polygon,
  quad,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';
import { arch, flower, lantern, leaf } from './park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 24-bit weathered coursed stone / masonry shader with block tone variation, mortar seams & mineral grain. */
function stoneShader(
  fallbackRamp: string,
  base: Rgb,
  mortarRgb: Rgb,
  options: {
    seed: number;
    courseScale?: number;
    blockScale?: number;
    variance?: number;
    mossLow?: boolean;
  },
): Material {
  const cScale = options.courseScale ?? 5.5;
  const bScale = options.blockScale ?? 4.2;
  const variance = options.variance ?? 22;
  const s = options.seed;
  return material(ramp(fallbackRamp), {
    finish: 'masonry',
    rgbShader: ([x, y, z], normal) => {
      const fine =
        (hash2(Math.floor(x * 38 + z * 19), Math.floor(y * 38 - z * 17), s + 7) - 0.5) * 18;
      let rgb: Rgb;
      if (Math.abs(normal[2]) < 0.62) {
        const course = z * cScale;
        const row = Math.floor(course);
        const cf = course - row;
        const along = (x + y) * bScale + (row & 1 ? 0.5 : 0);
        const col = Math.floor(along);
        const bf = along - col;
        if (cf < 0.12 || bf < 0.08) {
          rgb = mortarRgb;
        } else {
          const tone = (hash2(col, row, s) - 0.5) * variance;
          const bevel = cf > 0.86 ? 9 : 0;
          rgb = [
            base[0] + tone + bevel + fine * 0.7,
            base[1] + tone * 0.96 + bevel + fine * 0.7,
            base[2] + tone * 0.88 + bevel * 0.7 + fine * 0.6,
          ];
        }
      } else {
        const slab = (hash2(Math.floor(x * 5), Math.floor(y * 5), s + 3) - 0.5) * (variance * 0.75);
        rgb = [
          base[0] + slab + fine,
          base[1] + slab * 0.96 + fine,
          base[2] + slab * 0.9 + fine * 0.85,
        ];
      }
      if (options.mossLow && z < 0.34) {
        const mossN = hash2(Math.floor(x * 14), Math.floor(y * 14 + z * 16), s + 29);
        const amt = Math.max(0, (0.34 - z) / 0.34) * (mossN > 0.45 ? 0.55 : 0.18);
        rgb = mixRgb(rgb, [54, 82, 42], amt);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit veined carved marble shader with warm ivory sheen & subtle cool-grey mineral veins. */
function veinedMarbleShader(base: Rgb, vein: Rgb, seed: number, levelBias = 0): Material {
  return material(ramp('white'), {
    finish: 'masonry',
    levelBias,
    rgbShader: ([x, y, z]) => {
      const wave = Math.sin(x * 9.5 + y * 7.2 + z * 11.4 + Math.sin(x * 4 - y * 5 + z * 3) * 1.6);
      const veinAmt = wave > 0.82 ? (wave - 0.82) / 0.18 : 0;
      const grain = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 36), seed) - 0.5) * 12;
      const rgb = mixRgb(base, vein, veinAmt * 0.55);
      return [
        clampByte(rgb[0] + grain),
        clampByte(rgb[1] + grain),
        clampByte(rgb[2] + grain * 0.95),
      ];
    },
  });
}

/** 24-bit patinated metal (bronze, copper, verdigris, gold, dark wrought iron). */
function metalShader(
  fallbackRamp: string,
  base: Rgb,
  patina: Rgb,
  seed: number,
  options: { patinaStrength?: number; levelBias?: number } = {},
): Material {
  const pat = options.patinaStrength ?? 0.32;
  return material(ramp(fallbackRamp), {
    finish: 'metal',
    levelBias: options.levelBias ?? 0,
    rgbShader: ([x, y, z]) => {
      const streak = Math.sin(x * 12 - y * 10 + z * 5) * 0.5 + 0.5;
      const speck = hash2(Math.floor(x * 36 + z * 22), Math.floor(y * 36 - z * 18), seed);
      const rgb = mixRgb(base, patina, streak * pat * (0.4 + speck * 0.6));
      const d = (speck - 0.5) * 18;
      return [clampByte(rgb[0] + d), clampByte(rgb[1] + d * 0.95), clampByte(rgb[2] + d * 0.85)];
    },
  });
}

/** 24-bit PR #340-harmonized fountain/lagoon water shader (calm rich slate-turquoise with soft sunlit ripples). */
function waterPoolShader(cx: number, cy: number, seed: number): Material {
  return material(ramp('signal'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const r = Math.hypot(x - cx, y - cy);
      const ripple = Math.sin(r * 28 - z * 8) * 0.5 + 0.5;
      const glint = hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 24), seed);
      const deep: Rgb = [42, 92, 102];
      const mid: Rgb = [58, 126, 134];
      const bright: Rgb = [118, 186, 190];
      let rgb = mixRgb(deep, mid, 0.35 + ripple * 0.55);
      if (glint > 0.86 || (ripple > 0.88 && glint > 0.55)) {
        rgb = mixRgb(rgb, bright, 0.68);
      }
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const k = 0.84 + sun * 0.24;
      return [clampByte(rgb[0] * k), clampByte(rgb[1] * k), clampByte(rgb[2] * k)];
    },
  });
}

/** 24-bit airy cascading waterfall / spray foam shader (cool pale-sky shadows to warm sunlit mist crests). */
function foamWaterShader(seed: number): Material {
  return material(ramp('foam'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const streak = Math.sin(x * 26 + y * 22 + z * 18) * 0.5 + 0.5;
      const speck = hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 34), seed);
      const coolMist: Rgb = [144, 194, 206];
      const foamWhite: Rgb = [234, 246, 248];
      const t = Math.min(1, 0.22 + sun * 0.52 + streak * 0.22 + (speck - 0.5) * 0.22);
      const rgb = mixRgb(coolMist, foamWhite, t);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit stratified weathered volcanic basalt / canyon rock shader. */
function stratifiedRockShader(
  fallbackRamp: string,
  dark: Rgb,
  mid: Rgb,
  light: Rgb,
  seed: number,
  wetBelowZ = -1,
): Material {
  return material(ramp(fallbackRamp), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const warp = Math.sin(x * 4.5 + y * 3.8) * 0.14;
      const strata = Math.sin((z + warp) * 17.0) * 0.5 + 0.5;
      const crack = Math.sin(x * 13 - y * 11 + z * 4);
      const grain = (hash2(Math.floor(x * 36 + z * 24), Math.floor(y * 36), seed) - 0.5) * 0.28;
      const t = Math.max(0, Math.min(1, 0.22 + strata * 0.56 + (crack > 0.85 ? -0.28 : 0) + grain));
      let rgb = t < 0.5 ? mixRgb(dark, mid, t * 2) : mixRgb(mid, light, (t - 0.5) * 2);
      if (wetBelowZ > 0 && z < wetBelowZ) {
        const wet = Math.max(0, Math.min(1, (wetBelowZ - z) / wetBelowZ));
        rgb = mixRgb(rgb, [24, 34, 42], wet * 0.45);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit aged fossilized ivory bone shader with porous mineral grain & soil weathering. */
function fossilBoneShader(base: Rgb, crevice: Rgb, seed: number): Material {
  return material(ramp('animal-ivory'), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const pore = (hash2(Math.floor(x * 42 + z * 28), Math.floor(y * 42), seed) - 0.5) * 26;
      const stain = Math.max(0, 1 - z / 0.55) * 0.35;
      const grain = Math.sin((x + y) * 16 + z * 12) * 0.5 + 0.5;
      const rgb = mixRgb(base, crevice, stain + (1 - grain) * 0.18);
      return [
        clampByte(rgb[0] + pore),
        clampByte(rgb[1] + pore * 0.92),
        clampByte(rgb[2] + pore * 0.8),
      ];
    },
  });
}

/** 24-bit Victorian conservatory glasshouse shader (subtle sky-tinted translucent sheen, zero neon!). */
function conservatoryGlassShader(seed: number, pale = false): Material {
  return material(ramp('glass'), {
    finish: 'glass',
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const diag = ((x - y) * 2.6 + z * 2.1) % 1;
      const d = diag < 0 ? diag + 1 : diag;
      const glint = d > 0.22 && d < 0.31 ? 0.55 : d > 0.36 && d < 0.4 ? 0.25 : 0;
      const speck = (hash2(Math.floor(x * 32), Math.floor(y * 32 + z * 24), seed) - 0.5) * 12;
      const base: Rgb = pale ? [146, 178, 184] : [114, 152, 162];
      const hi: Rgb = [212, 228, 232];
      const rgb = mixRgb(base, hi, Math.min(1, sun * 0.35 + glint * 0.75));
      return [clampByte(rgb[0] + speck), clampByte(rgb[1] + speck), clampByte(rgb[2] + speck)];
    },
  });
}

/** 24-bit glazed jade pagoda ceramic roof tile shader (deep celadon-jade barrel tiles, zero neon). */
function jadeRoofTileShader(seed: number): Material {
  return material(ramp('green'), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const rib = Math.sin((Math.abs(x - 0.5) > Math.abs(y - 0.5) ? y : x) * 34) * 0.5 + 0.5;
      const course = (z * 14) % 1;
      const shadowLip = course < 0.16 ? -24 : course > 0.84 ? 10 : 0;
      const grain = (hash2(Math.floor(x * 32), Math.floor(y * 32 + z * 28), seed) - 0.5) * 16;
      const darkJade: Rgb = [32, 74, 62];
      const brightJade: Rgb = [68, 128, 104];
      const rgb = mixRgb(darkJade, brightJade, 0.25 + rib * 0.65);
      return [
        clampByte(rgb[0] + shadowLip + grain),
        clampByte(rgb[1] + shadowLip + grain),
        clampByte(rgb[2] + shadowLip * 0.8 + grain * 0.85),
      ];
    },
  });
}

/** 24-bit slate roof shingle shader (cool deep slate-blue overlapped shingles). */
function slateRoofShader(seed: number): Material {
  return material(ramp('blue'), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const row = Math.floor(z * 14);
      const rf = z * 14 - row;
      const col = Math.floor((x + y) * 12 + (row & 1 ? 0.5 : 0));
      const tone = (hash2(col, row, seed) - 0.5) * 26;
      const lip = rf < 0.16 ? -20 : rf > 0.86 ? 8 : 0;
      return [
        clampByte(68 + tone * 0.8 + lip),
        clampByte(88 + tone * 0.9 + lip),
        clampByte(124 + tone + lip * 0.8),
      ];
    },
  });
}

/** 24-bit heritage fabric / awning / banner shader with subtle weave & soft folds. */
function heritageFabricShader(fallbackRamp: string, dark: Rgb, light: Rgb, seed: number): Material {
  return material(ramp(fallbackRamp), {
    rgbShader: ([x, y, z]) => {
      const fold = Math.sin((x + y) * 18 + z * 6) * 0.5 + 0.5;
      const weave = (hash2(Math.floor(x * 46 + z * 28), Math.floor(y * 46), seed) - 0.5) * 14;
      const rgb = mixRgb(dark, light, 0.28 + fold * 0.58);
      return [
        clampByte(rgb[0] + weave),
        clampByte(rgb[1] + weave * 0.9),
        clampByte(rgb[2] + weave * 0.85),
      ];
    },
  });
}

// Shared weathered 24-bit architectural & natural materials.
const granite = stoneShader('stone', [152, 150, 144], [94, 96, 102], { seed: 2001, mossLow: true });
const darkStone = stoneShader('stone', [114, 114, 116], [70, 72, 80], {
  seed: 2002,
  mossLow: true,
});
const mortar = stoneShader('stone', [96, 94, 96], [62, 62, 68], { seed: 2003 });
const limestone = stoneShader('animal-ivory', [196, 186, 166], [134, 126, 112], {
  seed: 2004,
  courseScale: 4.8,
  variance: 18,
});
const travertine = stoneShader('paving', [182, 168, 142], [122, 110, 92], {
  seed: 2005,
  courseScale: 4.4,
  variance: 20,
});
const marble = veinedMarbleShader([224, 220, 210], [164, 168, 174], 2006, 0.1);
const marbleTrim = veinedMarbleShader([198, 194, 186], [142, 146, 154], 2007, -0.1);
const gravel = stoneShader('paving', [196, 184, 156], [156, 144, 120], {
  seed: 2008,
  courseScale: 16,
  blockScale: 16,
  variance: 26,
});
const brick = stoneShader('brick', [144, 68, 52], [96, 88, 82], {
  seed: 2009,
  courseScale: 8.5,
  blockScale: 6.2,
  variance: 26,
});
const brickDark = stoneShader('brick', [112, 52, 42], [78, 72, 70], {
  seed: 2010,
  courseScale: 8.5,
  blockScale: 6.2,
  variance: 22,
});
const basalt = stratifiedRockShader(
  'animal-slate',
  [36, 40, 48],
  [62, 68, 78],
  [94, 100, 110],
  2011,
  0.38,
);
const slateRock = stratifiedRockShader(
  'animal-slate',
  [48, 52, 62],
  [78, 84, 94],
  [112, 116, 124],
  2012,
  0.34,
);
const sandstone = stratifiedRockShader(
  'paving',
  [106, 90, 72],
  [148, 128, 102],
  [186, 166, 134],
  2013,
);

const oak = botanicalBarkMaterial('wood', [48, 34, 24], [82, 58, 38], [108, 78, 52], {
  seed: 2014,
});
const timber = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const plank = Math.floor((x + y) * 9);
    const grain = (hash2(Math.floor(x * 36), Math.floor(y * 36 + z * 20), 2015) - 0.5) * 20;
    const tone = (hash2(plank, 3, 2016) - 0.5) * 18;
    return [
      clampByte(158 + tone + grain),
      clampByte(118 + tone * 0.85 + grain * 0.85),
      clampByte(74 + tone * 0.7 + grain * 0.65),
    ];
  },
});
const soil = material(ramp('dirt'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 34), Math.floor(y * 34), 2017) - 0.5;
    return [clampByte(72 + n * 24), clampByte(54 + n * 20), clampByte(38 + n * 16)];
  },
});
const mossGround = botanicalFoliageMaterial('green', [20, 34, 19], [46, 72, 39], [82, 116, 62], {
  seed: 2018,
  zMin: 0.0,
  zMax: 0.4,
  freq: 16.0,
  canopyR: 1.0,
  fringe: 0,
});

const slateRoof = slateRoofShader(2019);
const bannerBlue = heritageFabricShader('blue', [40, 68, 128], [72, 108, 174], 2020);
const heritageCrimson = heritageFabricShader('red', [124, 34, 34], [174, 56, 48], 2021);
const lacquer = heritageFabricShader('red', [104, 28, 26], [148, 42, 36], 2022);
const heritageCream = heritageFabricShader('animal-ivory', [196, 186, 166], [234, 226, 208], 2023);
const jadeTile = jadeRoofTileShader(2024);
const gold = metalShader('yellow', [196, 152, 54], [232, 198, 96], 2025, {
  patinaStrength: 0.45,
  levelBias: 0.25,
});
const bronze = metalShader('orange', [124, 84, 46], [76, 112, 92], 2026, { patinaStrength: 0.35 });
const copper = metalShader('signal', [72, 124, 106], [116, 164, 142], 2027, {
  patinaStrength: 0.55,
});
const verdigris = metalShader('green', [56, 108, 92], [104, 154, 134], 2028, {
  patinaStrength: 0.6,
});
const darkIron = metalShader('animal-slate', [42, 46, 54], [68, 74, 84], 2029, {
  patinaStrength: 0.3,
});
const iron = metalShader('steel', [64, 72, 84], [98, 106, 118], 2030, { patinaStrength: 0.3 });
const whitePaint = veinedMarbleShader([226, 222, 212], [192, 188, 178], 2031, 0.1);
const cream = stoneShader('animal-ivory', [218, 208, 188], [166, 156, 138], {
  seed: 2032,
  courseScale: 7,
  variance: 14,
});
const shadow = paint('gloom');
const pink = heritageFabricShader('pink', [168, 92, 112], [218, 146, 164], 2033);
const purple = heritageFabricShader('purple', [108, 82, 146], [156, 124, 194], 2034);
const warmGoldBloom = heritageFabricShader('yellow', [188, 142, 46], [232, 190, 82], 2035);

const glass = conservatoryGlassShader(2036, false);
const paleGlass = conservatoryGlassShader(2037, true);
const foam = foamWaterShader(2038);
const bone = fossilBoneShader([212, 198, 170], [136, 122, 98], 2039);
const oldBone = fossilBoneShader([184, 168, 138], [112, 98, 78], 2040);
const lanternGlow = glow('yellow');

const clockDialMat = material(ramp('animal-ivory'), {
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    // Cream-porcelain illuminated Victorian clock face with subtle radial hour-tick rim ring
    const rx = x - 0.5;
    const ry = y - 0.5;
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(rx) > Math.abs(ry) ? ry : rx;
    const dz = pz - 1.48;
    const r = Math.hypot(along, dz);
    const ang = Math.atan2(dz, along);
    const tick = r > 0.135 && r < 0.195 && Math.abs(Math.sin(ang * 6)) < 0.22;
    const ring = Math.abs(r - 0.195) < 0.012;
    if (tick || ring) return [64, 54, 42];
    const warm: Rgb = [244, 236, 208];
    const edge: Rgb = [218, 202, 162];
    const rgb = mixRgb(warm, edge, Math.min(1, r * 3.8));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Uncapped lathe turn (for open fountain basins where shimmering water sits inside the rim!). */
function openTurn(
  x: number,
  y: number,
  profile: readonly (readonly [z: number, radius: number, paint: Material])[],
  segments = 14,
): Mesh {
  return profile.slice(1).flatMap(([high, radius, mat], index) => {
    const [low, previousRadius] = profile[index]!;
    return cylinder(x, y, low, high, previousRadius, radius, segments, mat, { capTop: false });
  });
}

/** Flat annular coping ring around an open circular basin rim. */
function rimAnnulus(
  cx: number,
  cy: number,
  z: number,
  rInner: number,
  rOuter: number,
  segments: number,
  mat: Material,
): Mesh {
  const pt = (r: number, i: number): Vec3 => {
    const a = (i / segments) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
  };
  return Array.from({ length: segments }, (_, i) =>
    quad([pt(rInner, i), pt(rInner, i + 1), pt(rOuter, i + 1), pt(rOuter, i)], mat),
  ).flat();
}

function fitHeight(mesh: Mesh, height: number): Mesh {
  const top = Math.max(...mesh.flatMap((tri) => tri.v.map((p) => p[2])));
  const scale = (height - 0.12) / (top * PHYSICAL_Z);
  return mapMesh(mesh, ([x, y, z]) => [x, y, z * scale]);
}

function clampXY(mesh: Mesh, minX: number, maxX: number, minY: number, maxY: number): Mesh {
  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(minX, Math.min(maxX, x)),
    Math.max(minY, Math.min(maxY, y)),
    Math.max(0, z),
  ]);
}

/** Smooth tapered curved tube through 3D points (no boxy beam planks!). */
function curvedTube(
  points: readonly Vec3[],
  radii: readonly number[],
  segments: number,
  mat: Material,
): Mesh {
  const rings: Vec3[][] = [];
  for (let k = 0; k < points.length; k++) {
    const p = points[k]!;
    const prev = points[Math.max(0, k - 1)]!;
    const next = points[Math.min(points.length - 1, k + 1)]!;
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    let tz = next[2] - prev[2];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
    const ref: Vec3 = Math.abs(tz) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    let ux = ty * ref[2] - tz * ref[1];
    let uy = tz * ref[0] - tx * ref[2];
    let uz = tx * ref[1] - ty * ref[0];
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;
    const r = radii[k]!;
    rings.push(
      Array.from({ length: segments }, (_, i) => {
        const a = (i / segments) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        return [p[0] + ux * ca + vx * sa, p[1] + uy * ca + vy * sa, p[2] + uz * ca + vz * sa];
      }),
    );
  }
  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k]!;
    const b = rings[k + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([a[i]!, a[j]!, b[j]!, b[i]!], mat));
    }
  }
  return out;
}

/** Organic sculpted stratified boulder dome (replaces low-poly pyramids & ellipsoids). */
function organicRock(
  cx: number,
  cy: number,
  z0: number,
  rx: number,
  ry: number,
  h: number,
  mat: Material,
  seed: number,
  segs = 8,
): Mesh {
  const next = prng(seed);
  const profile: readonly [number, number][] = [
    [0.0, 0.96],
    [0.34, 1.02],
    [0.68, 0.76],
    [0.9, 0.4],
  ];
  const rings = profile.map(([t, s], lvl) =>
    Array.from({ length: segs }, (_, i): Vec3 => {
      const a = ((i + lvl * 0.25) / segs) * Math.PI * 2;
      const jit = 0.84 + next() * 0.32;
      return [
        cx + Math.cos(a) * rx * s * jit,
        cy + Math.sin(a) * ry * s * jit,
        z0 + h * t * (lvl === 0 ? 1 : 0.92 + next() * 0.16),
      ];
    }),
  );
  const apex: Vec3 = [cx + (next() - 0.5) * rx * 0.18, cy + (next() - 0.5) * ry * 0.18, z0 + h];
  const out: Mesh = [];
  for (let l = 0; l + 1 < rings.length; l++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      out.push(...quad([rings[l]![i]!, rings[l]![j]!, rings[l + 1]![j]!, rings[l + 1]![i]!], mat));
    }
  }
  const top = rings[rings.length - 1]!;
  for (let i = 0; i < segs; i++) {
    out.push({ v: [top[i]!, top[(i + 1) % segs]!, apex], material: mat });
  }
  return out;
}

/** 1. Ancient Giant Sequoia (2600, 2×2, height 7) — monumental furrowed redwood with lush botanical needle boughs! */
function giantSequoia(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Deeply furrowed cinnamon-mahogany redwood bark with subtle forest moss creeping up the root flares.
  const redwoodBark = material(ramp('wood'), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const lx = x - cx;
      const ly = y - cy;
      const ang = Math.atan2(ly, lx);
      // Deep vertical redwood bark flutes + fibrous cinnamon striations
      const furrow = Math.sin(ang * 14 + Math.sin(z * 4.2 + lx * 5) * 1.1);
      const fine = hash2(Math.floor(ang * 24), Math.floor(z * 32), 2101) * 2 - 1;
      const t = Math.max(0, Math.min(1, 0.48 + furrow * 0.36 + fine * 0.16));
      const darkBark: Rgb = [54, 24, 18];
      const midBark: Rgb = [104, 48, 30];
      const sunBark: Rgb = [146, 76, 46];
      let rgb =
        t < 0.5 ? mixRgb(darkBark, midBark, t * 2) : mixRgb(midBark, sunBark, (t - 0.5) * 2);
      if (z < 0.42) {
        const mNoise = hash2(Math.floor(x * 16), Math.floor(y * 16 + z * 18), 2102);
        const mossAmt = Math.max(0, (0.42 - z) / 0.42) * (mNoise > 0.4 ? 0.52 : 0.18);
        rgb = mixRgb(rgb, [44, 70, 34], mossAmt);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });

  // PR #340-harmonized deep alpine redwood needle materials (rich cool-forest shadows -> warm sunlit tips!).
  const needleCore = botanicalFoliageMaterial('green', [12, 23, 15], [22, 39, 24], [38, 63, 37], {
    seed: 2110,
    zMin: 0.92,
    zMax: 2.95,
    freq: 17.0,
    canopyR: 0.92,
    fringe: 0,
    shadeShift: -0.28,
    needleAspect: 1.45,
  });
  const needleUnder = botanicalFoliageMaterial('green', [16, 30, 19], [32, 54, 32], [58, 88, 49], {
    seed: 2111,
    zMin: 0.92,
    zMax: 2.95,
    freq: 17.5,
    canopyR: 0.96,
    fringe: 0.48,
    shadeShift: -0.15,
    needleAspect: 1.45,
  });
  const needleMain = botanicalFoliageMaterial('green', [20, 37, 22], [48, 78, 44], [92, 132, 72], {
    seed: 2111,
    zMin: 0.96,
    zMax: 2.98,
    freq: 18.2,
    canopyR: 0.96,
    fringe: 0.52,
    needleAspect: 1.45,
  });

  // Undulating mossy forest floor mound (organic moss cushions blending seamlessly into grass, zero hard brown rim!)
  out.push(
    ...cylinder(cx, cy, 0, 0.045, 0.86, 0.78, 12, mossGround, { capBottom: true }),
    ...cylinder(cx, cy, 0.035, 0.1, 0.76, 0.58, 12, mossGround),
  );
  const rootRocks: readonly [number, number, number, number, number][] = [
    [cx - 0.66, cy + 0.5, 0.19, 0.15, 2120],
    [cx + 0.7, cy + 0.44, 0.21, 0.16, 2121],
    [cx - 0.56, cy - 0.6, 0.18, 0.13, 2122],
    [cx + 0.62, cy - 0.52, 0.17, 0.13, 2123],
  ];
  for (const [rx, ry, rw, rh, rSeed] of rootRocks) {
    out.push(...organicRock(rx, ry, 0.01, rw, rw * 0.85, rh, darkStone, rSeed, 7));
  }
  // Soft mossy root-base woodland fern sprays softening the tree base into the park meadow
  for (let f = 0; f < 6; f++) {
    const fa = (f / 6) * Math.PI * 2 + 0.55;
    const ca = Math.cos(fa);
    const sa = Math.sin(fa);
    out.push(
      ...leaf(
        [cx + ca * 0.52, cy + sa * 0.52, 0.05],
        [cx + ca * 0.74, cy + sa * 0.74, 0.18],
        [cx + ca * 0.88, cy + sa * 0.88, 0.04],
        0.075,
        needleMain,
        needleUnder,
      ),
    );
  }

  // Monumental 12-sided deeply fluted redwood trunk tapering gracefully up into the crown
  const trunkSegs = 12;
  const trunkStations: readonly [z: number, r: number, flute: number][] = [
    [0.02, 0.48, 0.08],
    [0.24, 0.41, 0.075],
    [0.58, 0.35, 0.065],
    [1.04, 0.3, 0.055],
    [1.56, 0.24, 0.045],
    [2.12, 0.16, 0.035],
    [2.64, 0.07, 0.02],
  ];
  const trunkRings: Vec3[][] = trunkStations.map(([z, r, flute]) =>
    Array.from({ length: trunkSegs }, (_, i) => {
      const a = (i / trunkSegs) * Math.PI * 2;
      const rad = r * (1 + Math.cos(a * 6) * flute);
      return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, z];
    }),
  );
  for (let k = 0; k + 1 < trunkRings.length; k++) {
    const lo = trunkRings[k]!;
    const hi = trunkRings[k + 1]!;
    for (let i = 0; i < trunkSegs; i++) {
      const j = (i + 1) % trunkSegs;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], redwoodBark));
    }
  }

  // 8 sweeping organic tapered buttress roots curving gracefully into the mossy forest floor
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.22;
    const reach = i % 2 === 0 ? 0.84 : 0.74;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    out.push(
      ...curvedTube(
        [
          [cx + cos * 0.31, cy + sin * 0.31, 0.68 + (i % 2) * 0.1],
          [cx + cos * (reach * 0.58), cy + sin * (reach * 0.58), 0.32],
          [cx + cos * (reach * 0.84), cy + sin * (reach * 0.84), 0.12],
          [cx + cos * reach, cy + sin * reach, 0.02],
        ],
        [0.12, 0.105, 0.075, 0.035],
        6,
        redwoodBark,
      ),
    );
  }

  // 6 lush cascading evergreen redwood bough whorls using PR #340 `leafCluster` (ZERO origami cones!)
  const next = prng(2150);
  const tiers: readonly [z: number, reach: number, count: number, padR: number, droop: number][] = [
    [1.1, 0.82, 8, 0.3, 0.14],
    [1.42, 0.78, 7, 0.29, 0.13],
    [1.72, 0.71, 7, 0.27, 0.12],
    [2.0, 0.62, 6, 0.25, 0.1],
    [2.26, 0.5, 5, 0.23, 0.09],
    [2.5, 0.36, 4, 0.21, 0.07],
  ];
  tiers.forEach(([tz, reach, count, padR, droop], tierIdx) => {
    // Deep cool shadowed interior foliage core
    out.push(
      ...leafCluster(
        [cx, cy, tz + 0.02],
        [reach * 0.66, reach * 0.66, padR * 0.85],
        needleCore,
        needleCore,
        2160 + tierIdx,
        6,
      ),
    );
    const phase = tierIdx * 0.62;
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2 + (next() - 0.5) * 0.22;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const len = reach * (0.86 + next() * 0.22);
      // Heavy cinnamon-redwood bough visible peeking beneath the lower/mid whorls
      if (tierIdx < 3 && i % 2 === 0) {
        out.push(
          ...beam(
            [cx + cos * 0.16, cy + sin * 0.16, tz - 0.04],
            [cx + cos * (len * 0.64), cy + sin * (len * 0.64), tz - droop * 0.85],
            0.046,
            redwoodBark,
          ),
        );
      }
      const bx = cx + cos * (len * 0.72);
      const by = cy + sin * (len * 0.72);
      const r = padR * (0.9 + next() * 0.22);
      out.push(
        ...leafCluster(
          [bx, by, tz - droop * 0.35 + (next() - 0.5) * 0.05],
          [r * 1.15, r * 1.07, r * 0.8],
          needleMain,
          needleUnder,
          2200 + tierIdx * 19 + i,
          6,
        ),
      );
    }
  });

  // Towering ancient rounded redwood cathedral crown apex
  out.push(
    ...leafCluster(
      [cx - 0.14, cy + 0.12, 2.68],
      [0.23, 0.21, 0.19],
      needleMain,
      needleUnder,
      2390,
      6,
    ),
    ...leafCluster(
      [cx + 0.15, cy - 0.08, 2.66],
      [0.22, 0.21, 0.19],
      needleMain,
      needleUnder,
      2391,
      6,
    ),
    ...leafCluster([cx, cy, 2.76], [0.25, 0.24, 0.23], needleMain, needleUnder, 2392, 7),
    ...leafCluster(
      [cx - 0.02, cy + 0.02, 2.94],
      [0.15, 0.15, 0.16],
      needleMain,
      needleMain,
      2393,
      6,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 2. Grand Marble Tiered Fountain (2601, 3×3, height 4) — classical carved veined-marble plaza centerpiece. */
function grandMarbleFountain(): Mesh {
  const cx = 1.0;
  const cy = 1.0;
  const out: Mesh = [];
  const poolWater = waterPoolShader(cx, cy, 2401);

  // Sweeping 16-sided stepped travertine & veined-limestone plaza apron
  out.push(
    ...cylinder(cx, cy, 0, 0.065, 1.47, 1.45, 16, travertine),
    ...cylinder(cx, cy, 0.065, 0.125, 1.38, 1.36, 16, limestone),
  );

  // 8 sculpted classical corner bollards with molded marble caps & patinated bronze finials
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = cx + Math.cos(a) * 1.31;
    const py = cy + Math.sin(a) * 1.31;
    out.push(
      ...turn(
        px,
        py,
        [
          [0.08, 0.105, marbleTrim],
          [0.14, 0.082, marble],
          [0.29, 0.076, marble],
          [0.33, 0.098, marbleTrim],
          [0.36, 0.055, bronze],
          [0.41, 0.062, gold],
          [0.45, 0.015, gold],
        ],
        8,
      ),
    );
  }

  // Outer carved veined-marble OPEN basin with bullnose coping rim & wide shimmering turquoise-teal pool!
  out.push(
    ...openTurn(
      cx,
      cy,
      [
        [0.12, 1.24, marbleTrim],
        [0.18, 1.19, marble],
        [0.34, 1.17, marble],
        [0.4, 1.24, marbleTrim],
        [0.44, 1.22, marble],
      ],
      18,
    ),
    ...rimAnnulus(cx, cy, 0.44, 1.12, 1.22, 18, marble),
    ...cylinder(cx, cy, 0.39, 0.44, 1.12, 1.12, 18, marbleTrim, { capTop: false }),
    ...cylinder(cx, cy, 0.39, 0.412, 1.125, 1.125, 18, poolWater, { capTop: true }),
    // Soft white splash ring where Tier 1 cascades enter the outer pool
    ...rimAnnulus(cx, cy, 0.416, 0.84, 0.99, 16, foam),
  );

  // Tier 1 sculpted fluted lower marble pedestal & OPEN turquoise pool basin
  out.push(
    ...openTurn(
      cx,
      cy,
      [
        [0.4, 0.56, marbleTrim],
        [0.52, 0.42, marble],
        [0.62, 0.72, marbleTrim],
        [0.71, 0.83, marble],
        [0.76, 0.81, marble],
      ],
      16,
    ),
    ...rimAnnulus(cx, cy, 0.76, 0.73, 0.81, 16, marble),
    ...cylinder(cx, cy, 0.73, 0.76, 0.73, 0.73, 16, marbleTrim, { capTop: false }),
    ...cylinder(cx, cy, 0.72, 0.742, 0.735, 0.735, 16, poolWater, { capTop: true }),
    ...rimAnnulus(cx, cy, 0.746, 0.55, 0.66, 14, foam),
  );

  // Tier 2 carved middle marble OPEN shell bowl & shimmering water surface
  out.push(
    ...openTurn(
      cx,
      cy,
      [
        [0.74, 0.34, marbleTrim],
        [0.92, 0.24, marble],
        [1.02, 0.48, marbleTrim],
        [1.1, 0.55, marble],
        [1.14, 0.53, marble],
      ],
      14,
    ),
    ...rimAnnulus(cx, cy, 1.14, 0.46, 0.53, 14, marble),
    ...cylinder(cx, cy, 1.11, 1.128, 0.465, 0.465, 14, poolWater, { capTop: true }),
  );

  // Tier 3 upper classical bowl & sculpted patinated bronze/gold finial
  out.push(
    ...turn(
      cx,
      cy,
      [
        [1.11, 0.21, marbleTrim],
        [1.25, 0.14, marble],
        [1.33, 0.3, marble],
        [1.38, 0.29, marbleTrim],
        [1.41, 0.13, bronze],
        [1.52, 0.08, gold],
        [1.59, 0.11, gold],
        [1.68, 0.018, gold],
      ],
      12,
    ),
  );

  // 8 smooth curved tubular parabolic water jets + airy mist cascades & splash plumes
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // Curved parabolic outer jet leaping from rim toward Tier 1
    out.push(
      ...curvedTube(
        [
          [cx + cos * 1.11, cy + sin * 1.11, 0.42],
          [cx + cos * 0.99, cy + sin * 0.99, 0.78],
          [cx + cos * 0.84, cy + sin * 0.84, 0.94],
          [cx + cos * 0.71, cy + sin * 0.71, 0.88],
          [cx + cos * 0.62, cy + sin * 0.62, 0.74],
        ],
        [0.022, 0.02, 0.018, 0.02, 0.024],
        5,
        i % 2 === 0 ? foam : poolWater,
      ),
    );
    // Gracefully curved spilling water curtain from Tier 2 -> Tier 1 -> outer pool
    out.push(
      ...curvedTube(
        [
          [cx + cos * 0.51, cy + sin * 0.51, 1.13],
          [cx + cos * 0.58, cy + sin * 0.58, 0.96],
          [cx + cos * 0.63, cy + sin * 0.63, 0.74],
        ],
        [0.026, 0.022, 0.03],
        5,
        foam,
      ),
      ...curvedTube(
        [
          [cx + cos * 0.79, cy + sin * 0.79, 0.75],
          [cx + cos * 0.88, cy + sin * 0.88, 0.58],
          [cx + cos * 0.94, cy + sin * 0.94, 0.4],
        ],
        [0.03, 0.026, 0.036],
        5,
        foam,
      ),
    );
    if (i % 2 === 0) {
      out.push(
        ...curvedTube(
          [
            [cx + cos * 0.1, cy + sin * 0.1, 1.4],
            [cx + cos * 0.22, cy + sin * 0.22, 1.58],
            [cx + cos * 0.34, cy + sin * 0.34, 1.44],
            [cx + cos * 0.41, cy + sin * 0.41, 1.13],
          ],
          [0.018, 0.016, 0.018, 0.024],
          5,
          foam,
        ),
      );
    }
  }

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 4);
}

/** 3. Royal Castle Gatehouse (2602, 3×1, height 6, directional, passThrough) — weathered medieval ashlar fortress arch. */
function royalCastleGatehouse(): Mesh {
  const out: Mesh = [];
  const ivyMat = botanicalFoliageMaterial('green', [18, 32, 18], [42, 68, 38], [76, 110, 58], {
    seed: 2501,
    zMin: 0.05,
    zMax: 1.0,
    freq: 17.5,
    canopyR: 0.35,
    fringe: 0.42,
  });

  // Twin battered ashlar-granite flanking towers (open passage x = 0.48..1.52)
  for (const tx of [-0.02, 2.02]) {
    out.push(
      ...box([tx - 0.44, -0.44, 0], [tx + 0.44, 0.44, 0.16], mortar),
      ...square(tx, 0, 0.14, 0.44, 0.43, 0.37, darkStone),
      ...box([tx - 0.36, -0.36, 0.4], [tx + 0.36, 0.36, 1.62], granite),
      // Carved limestone stringcourses & machicolation corbel cornice
      ...box([tx - 0.385, -0.385, 0.9], [tx + 0.385, 0.385, 0.96], limestone),
      ...box([tx - 0.41, -0.41, 1.54], [tx + 0.41, 0.41, 1.64], limestone),
      ...box([tx - 0.43, -0.43, 1.64], [tx + 0.43, 0.43, 1.78], granite),
    );

    // Recessed arrow-slit loopholes on front (+y) and back (-y)
    for (const sz of [0.56, 1.12]) {
      out.push(
        ...box([tx - 0.04, 0.35, sz], [tx + 0.04, 0.385, sz + 0.26], shadow),
        ...box([tx - 0.085, 0.345, sz + 0.1], [tx + 0.085, 0.38, sz + 0.145], shadow),
        ...box([tx - 0.04, -0.385, sz], [tx + 0.04, -0.35, sz + 0.26], shadow),
      );
    }

    // Beveled battlement merlons with limestone coping caps
    for (const mx of [-0.32, 0, 0.32]) {
      for (const my of [-0.32, 0.32]) {
        out.push(
          ...box([tx + mx - 0.085, my - 0.085, 1.78], [tx + mx + 0.085, my + 0.085, 1.93], granite),
          ...box(
            [tx + mx - 0.095, my - 0.095, 1.93],
            [tx + mx + 0.095, my + 0.095, 1.965],
            limestone,
          ),
        );
      }
    }
    for (const mx of [-0.32, 0.32]) {
      out.push(
        ...box([tx + mx - 0.085, -0.085, 1.78], [tx + mx + 0.085, 0.085, 1.93], granite),
        ...box([tx + mx - 0.095, -0.095, 1.93], [tx + mx + 0.095, 0.095, 1.965], limestone),
      );
    }

    // 14-segment concave slate-shingled turret roof + gilded finial & rippling swallowtail pennant
    out.push(
      ...turn(
        tx,
        0,
        [
          [1.82, 0.37, slateRoof],
          [2.02, 0.27, slateRoof],
          [2.26, 0.14, slateRoof],
          [2.46, 0.045, slateRoof],
          [2.52, 0.055, gold],
          [2.68, 0.015, gold],
        ],
        14,
      ),
      ...polygon(
        [
          [tx, 0, 2.66],
          [tx + 0.34, 0.1, 2.6],
          [tx + 0.22, 0.06, 2.54],
          [tx + 0.32, 0.09, 2.48],
          [tx, 0, 2.5],
        ],
        bannerBlue,
      ),
    );

    // Royal heraldic banner draped on +y front facade + warm iron wall sconce
    out.push(
      ...beam([tx - 0.18, 0.4, 1.48], [tx + 0.18, 0.4, 1.48], 0.032, bronze),
      ...polygon(
        [
          [tx - 0.15, 0.4, 1.47],
          [tx + 0.15, 0.4, 1.47],
          [tx + 0.15, 0.42, 0.74],
          [tx, 0.43, 0.56],
          [tx - 0.15, 0.42, 0.74],
        ],
        bannerBlue,
      ),
      ...box([tx - 0.035, 0.415, 0.84], [tx + 0.035, 0.435, 1.34], gold),
      ...box([tx - 0.095, 0.415, 1.13], [tx + 0.095, 0.435, 1.195], gold),
      // Climbing botanical ivy hugging tower bases
      ...leafCluster(
        [tx + (tx < 1 ? -0.35 : 0.35), 0.3, 0.28],
        [0.14, 0.12, 0.18],
        ivyMat,
        ivyMat,
        2510 + (tx > 1 ? 5 : 0),
        6,
      ),
      ...leafCluster(
        [tx + (tx < 1 ? -0.32 : 0.32), 0.32, 0.52],
        [0.11, 0.1, 0.14],
        ivyMat,
        ivyMat,
        2511 + (tx > 1 ? 5 : 0),
        6,
      ),
    );
  }

  // Open vaulted ashlar stone archway bridge (clear passage y ∈ [-0.44, +0.44])
  out.push(
    ...box([0.34, -0.34, 0], [0.49, 0.34, 0.88], darkStone),
    ...box([1.51, -0.34, 0], [1.66, 0.34, 0.88], darkStone),
    ...arch(1.0, 0, 0.72, 0.52, 0.18, 0.66, granite, limestone),
    ...box([0.36, -0.32, 1.24], [1.64, 0.32, 1.72], granite),
    ...box([0.36, -0.36, 1.64], [1.64, 0.36, 1.74], limestone),
  );

  // Bridge parapet merlons with limestone caps
  for (const bx of [0.54, 0.84, 1.16, 1.46]) {
    for (const by of [-0.28, 0.28]) {
      out.push(
        ...box([bx - 0.085, by - 0.07, 1.74], [bx + 0.085, by + 0.07, 1.89], granite),
        ...box([bx - 0.095, by - 0.078, 1.89], [bx + 0.095, by + 0.078, 1.92], limestone),
      );
    }
  }

  // Raised wrought-iron portcullis grid with forged spear teeth
  for (const px of [0.62, 0.77, 0.92, 1.08, 1.23, 1.38]) {
    out.push(
      ...beam([px, 0.04, 0.88], [px, 0.04, 1.26], 0.03, darkIron),
      ...polygon(
        [
          [px - 0.03, 0.04, 0.9],
          [px + 0.03, 0.04, 0.9],
          [px, 0.04, 0.75],
        ],
        iron,
      ),
    );
  }
  for (const pz of [0.96, 1.14]) {
    out.push(...beam([0.52, 0.04, pz], [1.48, 0.04, pz], 0.03, darkIron));
  }

  // Royal heraldic shield & glowing flanking gate lanterns on +y bridge facade
  out.push(
    ...polygon(
      [
        [0.82, 0.36, 1.62],
        [1.18, 0.36, 1.62],
        [1.16, 0.37, 1.42],
        [1.0, 0.38, 1.29],
        [0.84, 0.37, 1.42],
      ],
      bannerBlue,
    ),
    ...box([0.95, 0.37, 1.36], [1.05, 0.39, 1.59], gold),
    ...box([0.86, 0.37, 1.47], [1.14, 0.39, 1.53], gold),
    ...lantern(0.46, 0.39, 0.96, 0.055, darkIron, lanternGlow),
    ...lantern(1.54, 0.39, 0.96, 0.055, darkIron, lanternGlow),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 0.47), 6);
}

/** 4. Triumphal Park Arch (2603, 3×1, height 5, directional, passThrough) — neoclassical carved limestone victory arch. */
function triumphalParkArch(): Mesh {
  const out: Mesh = [];

  for (const [x0, x1] of [
    [-0.44, 0.52],
    [1.48, 2.44],
  ] as const) {
    const mid = (x0 + x1) / 2;
    out.push(
      ...box([x0, -0.43, 0], [x1, 0.43, 0.14], travertine),
      ...box([x0 + 0.04, -0.39, 0.14], [x1 - 0.04, 0.39, 0.28], limestone),
      ...box([x0 + 0.07, -0.34, 0.28], [x1 - 0.07, 0.34, 1.36], limestone),
      ...box([x0 + 0.02, -0.39, 0.86], [x1 - 0.02, 0.39, 0.95], marble),
    );

    // Paired 10-sided fluted engaged marble pilasters + carved niche holding bronze urn
    for (const side of [-1, 1]) {
      for (const dx of [-0.3, 0.3]) {
        const px = mid + dx;
        const py = side * 0.35;
        out.push(
          ...cylinder(px, py, 0.26, 1.32, 0.085, 0.072, 10, marble),
          ...box([px - 0.105, py - 0.075, 0.24], [px + 0.105, py + 0.075, 0.33], travertine),
          ...box([px - 0.11, py - 0.08, 1.28], [px + 0.11, py + 0.08, 1.37], gold),
        );
      }
      out.push(
        ...box([mid - 0.16, side * 0.33, 0.4], [mid + 0.16, side * 0.36, 0.84], darkStone),
        // Sculpted bronze niche urn
        ...turn(
          mid,
          side * 0.36,
          [
            [0.42, 0.07, bronze],
            [0.52, 0.045, bronze],
            [0.64, 0.095, bronze],
            [0.74, 0.055, gold],
          ],
          8,
        ),
        ...cylinder(mid, side * 0.36, 1.04, 1.2, 0.11, 0.11, 8, bronze),
      );
    }
  }

  // Grand central vaulted stone arch with gilded keystone
  out.push(
    ...arch(1.0, 0, 0.86, 0.48, 0.19, 0.68, limestone, marble),
    ...box([0.92, -0.39, 1.31], [1.08, 0.39, 1.54], gold),
    ...box([0.46, -0.32, 1.18], [0.68, 0.32, 1.44], limestone),
    ...box([1.32, -0.32, 1.18], [1.54, 0.32, 1.44], limestone),
  );

  // Projecting classical entablature, frieze & molded cornice
  out.push(
    ...box([-0.42, -0.4, 1.36], [2.42, 0.4, 1.48], marble),
    ...box([-0.38, -0.37, 1.48], [2.38, 0.37, 1.62], travertine),
    ...box([-0.45, -0.44, 1.62], [2.45, 0.44, 1.72], marble),
  );

  // Carved bronze frieze medallions along the +y front entablature
  for (let i = 0; i < 7; i++) {
    const fx = -0.2 + i * 0.4;
    out.push(...ellipsoid([fx, 0.39, 1.55], [0.068, 0.028, 0.052], gold, 6));
  }

  // Stepped classical attic story + inscribed bronze/gold victory tablet (+y directional)
  out.push(
    ...box([-0.24, -0.32, 1.72], [2.24, 0.32, 1.96], limestone),
    ...box([-0.28, -0.35, 1.95], [2.28, 0.35, 2.03], marble),
    ...box([0.36, 0.31, 1.76], [1.64, 0.35, 1.92], travertine),
    ...box([0.44, 0.34, 1.8], [1.56, 0.365, 1.88], bronze),
    ...box([0.48, 0.355, 1.825], [1.52, 0.372, 1.855], gold),
  );

  // Crowning patinated bronze roof urns & sculpted winged bronze-and-gold victory crest
  for (const ax of [-0.08, 2.08]) {
    out.push(
      ...turn(
        ax,
        0,
        [
          [2.02, 0.13, marbleTrim],
          [2.08, 0.08, bronze],
          [2.18, 0.115, bronze],
          [2.26, 0.06, gold],
          [2.32, 0.02, gold],
        ],
        8,
      ),
    );
  }
  out.push(
    ...box([0.66, -0.2, 2.03], [1.34, 0.2, 2.15], marble),
    ...turn(
      1.0,
      0.03,
      [
        [2.15, 0.17, bronze],
        [2.26, 0.13, bronze],
        [2.36, 0.15, bronze],
        [2.46, 0.09, gold],
        [2.54, 0.03, gold],
      ],
      10,
    ),
    ...polygon(
      [
        [0.95, 0.05, 2.36],
        [0.54, 0.18, 2.55],
        [0.64, 0.14, 2.38],
        [0.72, 0.11, 2.26],
      ],
      gold,
    ),
    ...polygon(
      [
        [1.05, 0.05, 2.36],
        [1.46, 0.18, 2.55],
        [1.36, 0.14, 2.38],
        [1.28, 0.11, 2.26],
      ],
      gold,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 0.47), 5);
}

/** 5. Grand Civic Clock Tower (2604, 2×2, height 7, directional) — weathered red brick, limestone & patinated copper spire. */
function grandClockTower(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Broad stepped travertine & limestone plaza terrace
  out.push(
    ...box([cx - 0.94, cy - 0.94, 0], [cx + 0.94, cy + 0.94, 0.1], travertine),
    ...box([cx - 0.86, cy - 0.86, 0.1], [cx + 0.86, cy + 0.86, 0.19], limestone),
    ...box([cx - 0.63, cy - 0.63, 0.19], [cx + 0.63, cy + 0.63, 0.72], brick),
    ...box([cx - 0.67, cy - 0.67, 0.67], [cx + 0.67, cy + 0.67, 0.76], limestone),
  );

  // Grand arched civic entrance portico, oak door & twin glowing courtyard lanterns on +y front
  out.push(
    ...box([cx - 0.34, cy + 0.6, 0.19], [cx + 0.34, cy + 0.83, 0.74], limestone),
    ...box([cx - 0.18, cy + 0.74, 0.2], [cx + 0.18, cy + 0.84, 0.62], oak),
    ...box([cx - 0.38, cy + 0.58, 0.72], [cx + 0.38, cy + 0.87, 0.8], marble),
    ...box([cx - 0.32, cy + 0.78, 0.06], [cx + 0.32, cy + 0.93, 0.19], travertine),
    ...lantern(cx - 0.44, cy + 0.82, 0.19, 0.065, darkIron, lanternGlow),
    ...lantern(cx + 0.44, cy + 0.82, 0.19, 0.065, darkIron, lanternGlow),
  );

  // Weathered red-brick tower shaft with limestone stringcourses & corner quoins
  out.push(
    ...box([cx - 0.46, cy - 0.46, 0.75], [cx + 0.46, cy + 0.46, 1.92], brick),
    ...box([cx - 0.5, cy - 0.5, 1.32], [cx + 0.5, cy + 0.5, 1.39], limestone),
    ...box([cx - 0.53, cy - 0.53, 1.86], [cx + 0.53, cy + 0.53, 1.95], limestone),
  );

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      out.push(
        ...box(
          [cx + sx * 0.43 - 0.075, cy + sy * 0.43 - 0.075, 0.2],
          [cx + sx * 0.43 + 0.075, cy + sy * 0.43 + 0.075, 2.58],
          limestone,
        ),
        ...turn(
          cx + sx * 0.43,
          cy + sy * 0.43,
          [
            [2.58, 0.11, copper],
            [2.76, 0.06, verdigris],
            [2.92, 0.015, gold],
          ],
          8,
        ),
      );
    }
  }

  // Mullioned tall lancet windows with reflective dark glass on all 4 shaft faces
  for (let side = 0; side < 4; side++) {
    const win = rotateZ(
      [
        ...box([cx - 0.16, cy + 0.45, 0.88], [cx + 0.16, cy + 0.48, 1.24], glass),
        ...box([cx - 0.16, cy + 0.45, 1.46], [cx + 0.16, cy + 0.48, 1.8], glass),
        ...beam([cx, cy + 0.478, 0.88], [cx, cy + 0.478, 1.8], 0.032, limestone),
        ...beam([cx - 0.16, cy + 0.478, 1.06], [cx + 0.16, cy + 0.478, 1.06], 0.025, limestone),
        ...beam([cx - 0.16, cy + 0.478, 1.63], [cx + 0.16, cy + 0.478, 1.63], 0.025, limestone),
      ],
      (side * Math.PI) / 2,
      cx,
      cy,
    );
    out.push(...win);
  }

  // Illuminated Clock Housing (4 sculpted 14-segment golden-bezel clock faces!)
  out.push(
    ...box([cx - 0.49, cy - 0.49, 1.95], [cx + 0.49, cy + 0.49, 2.54], brickDark),
    ...box([cx - 0.54, cy - 0.54, 2.48], [cx + 0.54, cy + 0.54, 2.59], limestone),
  );
  const clockZ = 2.23;
  for (let side = 0; side < 4; side++) {
    const faceMesh: Mesh = [
      ...box(
        [cx - 0.34, cy + 0.48, clockZ - 0.28],
        [cx + 0.34, cy + 0.52, clockZ + 0.28],
        limestone,
      ),
      ...Array.from({ length: 14 }, (_, i) => {
        const a0 = (i / 14) * Math.PI * 2;
        const a1 = ((i + 1) / 14) * Math.PI * 2;
        const p = (a: number, r: number, dy: number): Vec3 => [
          cx + Math.cos(a) * r,
          cy + dy,
          clockZ + Math.sin(a) * r,
        ];
        return [
          ...polygon([[cx, cy + 0.54, clockZ], p(a0, 0.22, 0.54), p(a1, 0.22, 0.54)], clockDialMat),
          ...quad(
            [p(a0, 0.21, 0.535), p(a1, 0.21, 0.535), p(a1, 0.268, 0.535), p(a0, 0.268, 0.535)],
            gold,
          ),
        ];
      }).flat(),
      ...beam([cx, cy + 0.556, clockZ], [cx - 0.1, cy + 0.556, clockZ + 0.088], 0.028, darkIron),
      ...beam([cx, cy + 0.556, clockZ], [cx + 0.135, cy + 0.556, clockZ + 0.125], 0.022, darkIron),
    ];
    out.push(...rotateZ(faceMesh, (side * Math.PI) / 2, cx, cy));
  }

  // Open columned belfry lantern with visible hanging bronze bell + curved patinated verdigris-copper spire
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      out.push(...cylinder(cx + sx * 0.28, cy + sy * 0.28, 2.58, 2.86, 0.048, 0.042, 8, limestone));
    }
  }
  out.push(
    ...turn(
      cx,
      cy,
      [
        [2.64, 0.13, bronze],
        [2.72, 0.1, bronze],
        [2.82, 0.06, bronze],
      ],
      10,
    ),
    ...turn(
      cx,
      cy,
      [
        [2.84, 0.44, copper],
        [3.12, 0.3, verdigris],
        [3.42, 0.16, copper],
        [3.74, 0.045, verdigris],
        [3.84, 0.072, gold],
        [3.92, 0.05, gold],
        [4.12, 0.014, gold],
      ],
      12,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 6. Crystal Botanical Conservatory (2605, 3×2, height 5, directional) — Victorian wrought-iron glasshouse with lush botanical interior. */
function crystalConservatory(): Mesh {
  const cx = 1.0;
  const cy = 0.5;
  const out: Mesh = [];

  const tropicalLeaf = botanicalFoliageMaterial(
    'green',
    [18, 36, 20],
    [44, 78, 42],
    [86, 128, 66],
    {
      seed: 2601,
      zMin: 0.28,
      zMax: 1.45,
      freq: 16.0,
      canopyR: 1.0,
      fringe: 0.42,
    },
  );
  const tropicalDeep = botanicalFoliageMaterial('green', [14, 28, 16], [30, 56, 30], [58, 92, 48], {
    seed: 2602,
    zMin: 0.28,
    zMax: 1.45,
    freq: 16.0,
    canopyR: 1.0,
    fringe: 0.36,
    shadeShift: -0.16,
  });

  // Dressed travertine & limestone dwarf-wall foundation + interior lush greenhouse beds
  out.push(
    ...box([-0.44, -0.43, 0], [2.44, 1.43, 0.1], travertine),
    ...box([-0.4, -0.39, 0.1], [2.4, 1.39, 0.28], limestone),
    ...box([-0.36, -0.35, 0.26], [2.36, 1.35, 0.3], soil),
  );

  // Lush interior botanical foliage beds & 3 graceful interior palms glowing through the glass
  const interiorShrubs: readonly [number, number, number, number, Material][] = [
    [0.52, 0.84, 0.36, 0.24, pink],
    [1.48, 0.84, 0.36, 0.24, warmGoldBloom],
    [0.52, 0.18, 0.36, 0.24, heritageCrimson],
    [1.48, 0.18, 0.36, 0.24, purple],
    [1.0, 0.88, 0.38, 0.26, pink],
    [0.14, 0.72, 0.35, 0.22, warmGoldBloom],
    [1.86, 0.72, 0.35, 0.22, pink],
  ];
  interiorShrubs.forEach(([bx, by, bz, r, bMat], i) => {
    out.push(
      ...leafCluster([bx, by, bz], [r, r * 0.88, 0.15], tropicalLeaf, tropicalDeep, 2610 + i, 6),
      ...flower(bx, by, bz + 0.15, 0.085, bMat, gold),
    );
  });

  const palms: readonly [x: number, y: number, h: number, s: number][] = [
    [1.0, 0.5, 1.36, 0.6],
    [0.16, 0.48, 0.94, 0.44],
    [1.84, 0.48, 0.94, 0.44],
  ];
  for (const [px, py, ph, ps] of palms) {
    out.push(...cylinder(px, py, 0.28, ph, 0.068, 0.044, 7, oak));
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2 + 0.3;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      out.push(
        ...leaf(
          [px, py, ph],
          [px + cos * ps * 0.55, py + sin * ps * 0.55, ph + 0.18],
          [px + cos * ps, py + sin * ps, ph - 0.12],
          0.115,
          tropicalLeaf,
          tropicalDeep,
        ),
      );
    }
  }

  // Left & right Victorian barrel-vaulted glass wings with refined dark wrought-iron mullions
  for (const wx of [0.16, 1.84]) {
    for (const dx of [-0.52, -0.18, 0.18, 0.52]) {
      for (const side of [-1, 1]) {
        out.push(
          ...beam(
            [wx + dx, cy + side * 0.74, 0.28],
            [wx + dx, cy + side * 0.74, 0.92],
            0.036,
            darkIron,
          ),
        );
      }
    }
    out.push(
      ...box([wx - 0.52, cy - 0.74, 0.28], [wx + 0.52, cy - 0.7, 0.9], glass),
      ...beam([wx - 0.54, cy + 0.74, 0.91], [wx + 0.54, cy + 0.74, 0.91], 0.042, darkIron),
      ...beam([wx - 0.54, cy - 0.74, 0.91], [wx + 0.54, cy - 0.74, 0.91], 0.042, darkIron),
    );
    const wingX = [wx - 0.52, wx - 0.18, wx + 0.18, wx + 0.52];
    const vaultProfile = (x: number): Vec3[] =>
      Array.from({ length: 7 }, (_, i) => {
        const a = (i / 6) * Math.PI;
        return [x, cy - Math.cos(a) * 0.74, 0.91 + Math.sin(a) * 0.48];
      });
    for (const x of wingX) {
      out.push(...line(vaultProfile(x), 0.032, darkIron));
    }
    for (let i = 0; i < wingX.length - 1; i++) {
      const a = vaultProfile(wingX[i]!);
      const b = vaultProfile(wingX[i + 1]!);
      for (let j = 0; j < a.length - 1; j++) {
        out.push(
          ...quad([a[j]!, a[j + 1]!, b[j + 1]!, b[j]!], (i + j) % 2 === 0 ? paleGlass : glass),
        );
      }
    }
    out.push(...beam([wx - 0.54, cy, 1.42], [wx + 0.54, cy, 1.42], 0.036, bronze));
  }

  // Soaring central Victorian 16-segment ribbed glass dome + cupola lantern
  out.push(
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * 0.78;
      const py = cy + Math.sin(a) * 0.78;
      return beam([px, py, 0.28], [px, py, 1.24], 0.044, darkIron);
    }).flat(),
    ...cylinder(cx, cy, 1.2, 1.28, 0.82, 0.82, 16, darkIron),
    ...turn(
      cx,
      cy,
      [
        [1.26, 0.79, paleGlass],
        [1.46, 0.74, glass],
        [1.68, 0.58, paleGlass],
        [1.86, 0.34, glass],
        [1.98, 0.16, darkIron],
      ],
      16,
    ),
    ...cylinder(cx, cy, 1.98, 2.16, 0.17, 0.15, 10, paleGlass),
    ...turn(
      cx,
      cy,
      [
        [2.15, 0.2, darkIron],
        [2.28, 0.045, darkIron],
        [2.42, 0.014, gold],
      ],
      10,
    ),
  );
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pt = (r: number, z: number): Vec3 => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    out.push(
      ...line(
        [pt(0.8, 1.26), pt(0.75, 1.46), pt(0.59, 1.68), pt(0.35, 1.86), pt(0.17, 1.99)],
        0.026,
        darkIron,
      ),
    );
  }

  // Projecting Victorian arched entrance porch & blooming bronze urns on +y front
  out.push(
    ...box([cx - 0.34, 1.24, 0], [cx + 0.34, 1.46, 0.14], travertine),
    ...beam([cx - 0.28, 1.38, 0.14], [cx - 0.28, 1.38, 0.94], 0.044, darkIron),
    ...beam([cx + 0.28, 1.38, 0.14], [cx + 0.28, 1.38, 0.94], 0.044, darkIron),
    ...arch(cx, 1.34, 0.76, 0.27, 0.075, 0.18, darkIron, bronze),
    ...turn(
      cx - 0.44,
      1.38,
      [
        [0.1, 0.075, bronze],
        [0.22, 0.055, bronze],
        [0.33, 0.098, bronze],
      ],
      8,
    ),
    ...turn(
      cx + 0.44,
      1.38,
      [
        [0.1, 0.075, bronze],
        [0.22, 0.055, bronze],
        [0.33, 0.098, bronze],
      ],
      8,
    ),
    ...flower(cx - 0.44, 1.38, 0.37, 0.06, pink, gold),
    ...flower(cx + 0.44, 1.38, 0.37, 0.06, pink, gold),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 1.47), 5);
}

/** 7. Volcanic Waterfall Peak (2606, 3×3, height 7, directional) — stratified basalt crags, shimmering falls & botanical alpine moss. */
function volcanicWaterfallPeak(): Mesh {
  const out: Mesh = [];
  const lagoonWater = waterPoolShader(1.05, 1.68, 2701);
  const alpineMoss = botanicalFoliageMaterial('green', [16, 30, 18], [40, 68, 38], [76, 112, 58], {
    seed: 2702,
    zMin: 0.2,
    zMax: 1.9,
    freq: 17.5,
    canopyR: 0.7,
    fringe: 0.46,
  });
  const alpineUnder = botanicalFoliageMaterial('green', [12, 24, 15], [28, 48, 28], [52, 82, 44], {
    seed: 2703,
    zMin: 0.2,
    zMax: 1.9,
    freq: 17.5,
    canopyR: 0.7,
    fringe: 0.4,
    shadeShift: -0.18,
  });

  // Stratified basalt plateau & natural turquoise-teal rocky lagoon on +y front
  out.push(
    ...cylinder(1.0, 1.0, 0, 0.12, 1.46, 1.39, 16, basalt),
    ...cylinder(1.05, 1.68, 0.11, 0.17, 0.78, 0.75, 16, lagoonWater),
  );

  // Craggy stratified volcanic peak builder (10-seg multi-ledge terraced basalt!)
  const crag = (
    px: number,
    py: number,
    z0: number,
    h: number,
    rx: number,
    ry: number,
    matA: Material,
    matB: Material,
    seed: number,
  ): Mesh => {
    const next = prng(seed);
    const segs = 10;
    const rings: Vec3[][] = [
      [0.0, 1.0],
      [0.26, 0.84],
      [0.52, 0.62],
      [0.76, 0.38],
      [0.92, 0.16],
    ].map(([t, s], lvl) =>
      Array.from({ length: segs }, (_, i): Vec3 => {
        const a = ((i + lvl * 0.24) / segs) * Math.PI * 2;
        const jit = 0.82 + next() * 0.34;
        return [px + Math.cos(a) * rx * s * jit, py + Math.sin(a) * ry * s * jit, z0 + h * t];
      }),
    );
    const apex: Vec3 = [px + (next() - 0.5) * rx * 0.12, py + (next() - 0.5) * ry * 0.12, z0 + h];
    const m: Mesh = [];
    for (let l = 0; l < rings.length - 1; l++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        m.push(
          ...quad(
            [rings[l]![i]!, rings[l]![j]!, rings[l + 1]![j]!, rings[l + 1]![i]!],
            (i + l) % 3 === 0 ? matB : matA,
          ),
        );
      }
    }
    const topRing = rings[rings.length - 1]!;
    for (let i = 0; i < segs; i++) {
      m.push({ v: [topRing[i]!, topRing[(i + 1) % segs]!, apex], material: i % 2 ? matA : matB });
    }
    return m;
  };

  out.push(
    ...crag(0.88, 0.42, 0.06, 2.86, 0.98, 0.88, basalt, slateRock, 2710),
    ...crag(1.76, 0.56, 0.06, 2.18, 0.7, 0.72, slateRock, basalt, 2711),
    ...crag(0.14, 0.76, 0.06, 1.88, 0.64, 0.68, basalt, slateRock, 2712),
    ...crag(1.94, 1.38, 0.06, 1.18, 0.52, 0.56, slateRock, basalt, 2713),
    ...crag(0.08, 1.56, 0.06, 1.06, 0.52, 0.52, basalt, slateRock, 2714),
    ...crag(1.04, 1.16, 0.08, 0.96, 0.56, 0.42, slateRock, basalt, 2715),
  );

  // Curved cascading two-tier waterfall ribbons with frothy mist plumes (PR #340 natural water palette!)
  const curvedFall = (
    pts: readonly [y: number, z: number, halfW: number][],
    cxFall: number,
    mat: Material,
  ): Mesh => {
    const m: Mesh = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [y0, z0, w0] = pts[i]!;
      const [y1, z1, w1] = pts[i + 1]!;
      m.push(
        ...quad(
          [
            [cxFall - w0, y0, z0],
            [cxFall + w0, y0, z0],
            [cxFall + w1, y1, z1],
            [cxFall - w1, y1, z1],
          ],
          mat,
        ),
      );
    }
    return m;
  };

  out.push(
    ...cylinder(1.04, 0.92, 1.62, 1.72, 0.28, 0.26, 10, lagoonWater),
    ...curvedFall(
      [
        [1.04, 1.7, 0.21],
        [1.16, 1.48, 0.22],
        [1.26, 1.22, 0.24],
        [1.34, 0.98, 0.26],
      ],
      1.05,
      lagoonWater,
    ),
    ...curvedFall(
      [
        [1.06, 1.71, 0.09],
        [1.18, 1.49, 0.1],
        [1.28, 1.23, 0.11],
        [1.36, 0.99, 0.13],
      ],
      1.05,
      foam,
    ),
    ...organicRock(1.05, 1.36, 0.9, 0.28, 0.15, 0.16, foam, 2720, 7),
    ...curvedFall(
      [
        [1.38, 0.96, 0.28],
        [1.48, 0.72, 0.3],
        [1.56, 0.45, 0.32],
        [1.64, 0.18, 0.35],
      ],
      1.05,
      lagoonWater,
    ),
    ...curvedFall(
      [
        [1.4, 0.97, 0.14],
        [1.5, 0.73, 0.15],
        [1.59, 0.46, 0.16],
        [1.67, 0.19, 0.19],
      ],
      1.05,
      foam,
    ),
    // Secondary ribbon cascade
    ...curvedFall(
      [
        [1.18, 1.12, 0.075],
        [1.34, 0.8, 0.08],
        [1.46, 0.48, 0.085],
        [1.54, 0.19, 0.095],
      ],
      1.46,
      lagoonWater,
    ),
    // Layered misty splash foam clouds at lagoon impact
    ...organicRock(1.05, 1.66, 0.14, 0.38, 0.24, 0.18, foam, 2721, 8),
    ...organicRock(0.82, 1.78, 0.13, 0.2, 0.15, 0.12, foam, 2722, 7),
    ...organicRock(1.28, 1.74, 0.13, 0.22, 0.15, 0.12, foam, 2723, 7),
  );

  // Sculpted stratified basalt shore boulders + lush botanical alpine moss & cliff evergreens
  const shoreRocks: readonly [number, number, number, number, number][] = [
    [0.44, 2.08, 0.26, 0.24, 2730],
    [1.68, 2.04, 0.28, 0.26, 2731],
    [0.98, 2.32, 0.24, 0.18, 2732],
    [0.34, 1.72, 0.22, 0.22, 2733],
    [1.76, 1.68, 0.24, 0.24, 2734],
  ];
  for (const [rx, ry, rw, rh, rSeed] of shoreRocks) {
    out.push(...organicRock(rx, ry, 0.04, rw, rw * 0.85, rh, basalt, rSeed, 7));
  }
  const mossPads: readonly [number, number, number, number][] = [
    [0.24, 1.05, 0.98, 0.26],
    [1.66, 0.95, 1.14, 0.28],
    [0.52, 0.86, 1.48, 0.22],
    [0.46, 2.08, 0.3, 0.19],
    [1.68, 2.04, 0.33, 0.21],
    [1.36, 0.72, 1.72, 0.2],
  ];
  mossPads.forEach(([mx, my, mz, mr], i) => {
    out.push(
      ...leafCluster([mx, my, mz], [mr, mr * 0.9, 0.14], alpineMoss, alpineUnder, 2740 + i, 7),
    );
  });

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 7);
}

/** 8. Colossal Five-Tier Pagoda (2607, 2×2, height 7, directional) — crimson timber & glazed jade-tile five-story pagoda. */
function colossalPagoda(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Two-tier dressed granite & limestone ceremonial terrace + front steps & stone lanterns
  out.push(
    ...box([cx - 0.94, cy - 0.94, 0], [cx + 0.94, cy + 0.94, 0.12], granite),
    ...box([cx - 0.82, cy - 0.82, 0.12], [cx + 0.82, cy + 0.82, 0.22], limestone),
    ...box([cx - 0.34, cy + 0.78, 0.0], [cx + 0.34, cy + 0.96, 0.08], granite),
    ...box([cx - 0.3, cy + 0.72, 0.08], [cx + 0.3, cy + 0.9, 0.16], limestone),
    ...box([cx - 0.26, cy + 0.66, 0.16], [cx + 0.26, cy + 0.84, 0.23], limestone),
    ...lantern(cx - 0.58, cy + 0.84, 0.12, 0.09, granite, lanternGlow),
    ...lantern(cx + 0.58, cy + 0.84, 0.12, 0.09, granite, lanternGlow),
  );

  // Gracefully concave upturned glazed-jade tile pagoda roof (rich natural celadon-jade shader, zero checkerboard!)
  const jadeRoof = (z: number, rOut: number, rTop: number, rise: number): Mesh => {
    const m: Mesh = [];
    const corners: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let f = 0; f < 4; f++) {
      const [x0, y0] = corners[f]!;
      const [x1, y1] = corners[(f + 1) % 4]!;
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const pt = (t: number, r: number, dz: number, flare: number): Vec3 => {
          const ux = x0 + (x1 - x0) * t;
          const uy = y0 + (y1 - y0) * t;
          const edgeUpturn = (2 * t - 1) ** 2 * flare;
          return [cx + ux * r, cy + uy * r, z + dz + edgeUpturn];
        };
        const a0 = pt(t0, rOut, 0.02, 0.09);
        const a1 = pt(t1, rOut, 0.02, 0.09);
        const m0 = pt(t0, (rOut + rTop) * 0.5, rise * 0.4, 0.03);
        const m1 = pt(t1, (rOut + rTop) * 0.5, rise * 0.4, 0.03);
        const b0 = pt(t0, rTop, rise, 0);
        const b1 = pt(t1, rTop, rise, 0);
        m.push(...quad([a0, a1, m1, m0], jadeTile), ...quad([m0, m1, b1, b0], jadeTile));
      }
      const cOut: Vec3 = [cx + x0 * rOut, cy + y0 * rOut, z + 0.11];
      const cTop: Vec3 = [cx + x0 * rTop, cy + y0 * rTop, z + rise + 0.01];
      m.push(
        ...beam(cOut, cTop, 0.032, bronze),
        ...beam(cOut, [cx + x0 * (rOut + 0.06), cy + y0 * (rOut + 0.06), z + 0.16], 0.028, gold),
      );
    }
    return m;
  };

  const stories: readonly [z: number, coreR: number, eaveR: number, h: number, roofH: number][] = [
    [0.22, 0.56, 0.9, 0.44, 0.25],
    [0.86, 0.49, 0.8, 0.39, 0.23],
    [1.44, 0.42, 0.7, 0.36, 0.21],
    [1.97, 0.35, 0.6, 0.33, 0.2],
    [2.46, 0.28, 0.5, 0.3, 0.24],
  ];

  stories.forEach(([sz, coreR, eaveR, sh, roofH], idx) => {
    const balconyR = coreR + 0.09;
    out.push(
      ...box(
        [cx - balconyR, cy - balconyR, sz],
        [cx + balconyR, cy + balconyR, sz + 0.05],
        lacquer,
      ),
      ...box([cx - coreR, cy - coreR, sz + 0.04], [cx + coreR, cy + coreR, sz + sh], cream),
      ...box(
        [cx - coreR - 0.055, cy - coreR - 0.055, sz + sh - 0.06],
        [cx + coreR + 0.055, cy + coreR + 0.055, sz + sh + 0.03],
        heritageCrimson,
      ),
    );
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push(
          ...cylinder(
            cx + sx * (coreR + 0.03),
            cy + sy * (coreR + 0.03),
            sz + 0.04,
            sz + sh,
            0.032,
            0.028,
            6,
            heritageCrimson,
          ),
        );
      }
      out.push(
        ...beam(
          [cx - balconyR, cy + sx * balconyR, sz + 0.15],
          [cx + balconyR, cy + sx * balconyR, sz + 0.15],
          0.026,
          heritageCrimson,
        ),
        ...beam(
          [cx + sx * balconyR, cy - balconyR, sz + 0.15],
          [cx + sx * balconyR, cy + balconyR, sz + 0.15],
          0.026,
          heritageCrimson,
        ),
      );
    }
    if (idx === 0) {
      out.push(
        ...box(
          [cx - 0.17, cy + coreR - 0.01, sz + 0.04],
          [cx + 0.17, cy + coreR + 0.03, sz + sh - 0.05],
          shadow,
        ),
        ...box(
          [cx - 0.21, cy + coreR, sz + sh - 0.1],
          [cx + 0.21, cy + coreR + 0.04, sz + sh - 0.03],
          gold,
        ),
      );
    } else {
      out.push(
        ...box(
          [cx - 0.11, cy + coreR - 0.01, sz + 0.09],
          [cx + 0.11, cy + coreR + 0.025, sz + sh - 0.09],
          lacquer,
        ),
      );
    }
    const topR = idx === stories.length - 1 ? 0.08 : stories[idx + 1]![1] * 0.9;
    out.push(...jadeRoof(sz + sh - 0.02, eaveR, topR, roofH));
  });

  // Smooth 10-segment turned golden sorin finial spire
  out.push(
    ...turn(
      cx,
      cy,
      [
        [2.94, 0.14, bronze],
        [3.04, 0.088, gold],
        [3.12, 0.118, bronze],
        [3.2, 0.068, gold],
        [3.28, 0.098, bronze],
        [3.38, 0.045, gold],
        [3.54, 0.014, gold],
      ],
      10,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 9. Grand Bandstand Gazebo (2608, 2×2, height 4) — ornate Victorian white-marble, timber & heritage crimson pavilion. */
function grandBandstand(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Raised octagonal dressed-travertine & veined-marble stage plinth + warm planked timber deck
  out.push(
    ...cylinder(cx, cy, 0, 0.1, 0.95, 0.93, 8, travertine, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.1, 0.34, 0.87, 0.87, 8, marble, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.34, 0.38, 0.9, 0.9, 8, bronze, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.38, 0.4, 0.82, 0.82, 8, timber, { phase: Math.PI / 8 }),
  );

  // Central lacquered conductor podium & brass music stand
  out.push(
    ...cylinder(cx, cy, 0.4, 0.48, 0.24, 0.22, 10, heritageCrimson),
    ...cylinder(cx, cy, 0.48, 0.72, 0.024, 0.018, 8, bronze),
    ...box([cx - 0.09, cy + 0.02, 0.71], [cx + 0.09, cy + 0.08, 0.79], gold),
  );

  // 8 fluted ivory columns, ornate turned balustrade railings & scalloped heritage bunting
  const buntColors = [heritageCrimson, gold, bannerBlue, heritageCream] as const;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const a1 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 0.79;
    const p0x = cx + Math.cos(a0) * r;
    const p0y = cy + Math.sin(a0) * r;
    const p1x = cx + Math.cos(a1) * r;
    const p1y = cy + Math.sin(a1) * r;

    out.push(
      ...turn(
        p0x,
        p0y,
        [
          [0.38, 0.068, bronze],
          [0.46, 0.048, whitePaint],
          [1.04, 0.043, whitePaint],
          [1.11, 0.072, gold],
        ],
        8,
      ),
    );

    if (i === 1) {
      const mx = (p0x + p1x) / 2;
      const my = (p0y + p1y) / 2;
      out.push(
        ...box([mx - 0.24, my - 0.06, 0.08], [mx + 0.24, my + 0.16, 0.2], travertine),
        ...box([mx - 0.22, my - 0.08, 0.2], [mx + 0.22, my + 0.1, 0.34], marble),
      );
    } else {
      out.push(
        ...beam([p0x, p0y, 0.62], [p1x, p1y, 0.62], 0.034, bronze),
        ...beam([p0x, p0y, 0.44], [p1x, p1y, 0.44], 0.028, marbleTrim),
      );
      for (const t of [0.25, 0.5, 0.75]) {
        const bx = p0x + (p1x - p0x) * t;
        const by = p0y + (p1y - p0y) * t;
        out.push(...beam([bx, by, 0.42], [bx, by, 0.62], 0.022, whitePaint));
      }
    }

    out.push(...beam([p0x, p0y, 1.11], [p1x, p1y, 1.11], 0.052, marble));
    for (let b = 0; b < 3; b++) {
      const t0 = 0.08 + b * 0.28;
      const t1 = t0 + 0.26;
      const tm = (t0 + t1) / 2;
      const v0: Vec3 = [p0x + (p1x - p0x) * t0, p0y + (p1y - p0y) * t0, 1.08];
      const v1: Vec3 = [p0x + (p1x - p0x) * t1, p0y + (p1y - p0y) * t1, 1.08];
      const tip: Vec3 = [p0x + (p1x - p0x) * tm, p0y + (p1y - p0y) * tm, 0.94];
      out.push(...polygon([v0, v1, tip], buntColors[(i + b) % buntColors.length]!));
    }
  }

  // Smooth 16-segment striped heritage crimson & cream ogee cupola roof with gilded ribs
  const domeRings: readonly [z: number, r: number][] = [
    [1.12, 0.94],
    [1.22, 0.83],
    [1.36, 0.64],
    [1.5, 0.4],
    [1.62, 0.19],
    [1.7, 0.075],
  ];
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2 + Math.PI / 8;
    const a1 = ((i + 1) / 16) * Math.PI * 2 + Math.PI / 8;
    const panelMat = Math.floor(i / 2) % 2 === 0 ? heritageCrimson : heritageCream;
    const pt = (a: number, r: number, z: number): Vec3 => [
      cx + Math.cos(a) * r,
      cy + Math.sin(a) * r,
      z,
    ];
    for (let k = 0; k < domeRings.length - 1; k++) {
      const [z0, r0] = domeRings[k]!;
      const [z1, r1] = domeRings[k + 1]!;
      out.push(...quad([pt(a0, r0, z0), pt(a1, r0, z0), pt(a1, r1, z1), pt(a0, r1, z1)], panelMat));
    }
    if (i % 2 === 0) {
      out.push(
        ...line(
          domeRings.map(([z, r]) => pt(a0, r + 0.015, z)),
          0.026,
          gold,
        ),
      );
    }
  }

  out.push(
    ...turn(
      cx,
      cy,
      [
        [1.69, 0.095, bronze],
        [1.76, 0.09, gold],
        [1.82, 0.045, gold],
        [1.99, 0.012, gold],
      ],
      10,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 4);
}

/** 10. Royal Parterre Garden (2609, 3×3, height 2) — manicured palace botanical boxwood parterres, floral drifts & bronze urn. */
function royalParterreGarden(): Mesh {
  const cx = 1.0;
  const cy = 1.0;
  const out: Mesh = [];

  const boxwoodDeep = botanicalFoliageMaterial('green', [16, 28, 17], [34, 56, 32], [58, 88, 48], {
    seed: 2801,
    zMin: 0.08,
    zMax: 0.68,
    freq: 18.5,
    canopyR: 0.55,
    fringe: 0,
    shadeShift: -0.1,
  });
  const boxwoodSun = botanicalFoliageMaterial('grass', [22, 38, 22], [48, 76, 42], [86, 122, 64], {
    seed: 2802,
    zMin: 0.08,
    zMax: 0.68,
    freq: 19.0,
    canopyR: 0.55,
    fringe: 0.16,
  });
  const floralDrift = (fallback: string, dark: Rgb, mid: Rgb, hi: Rgb, seed: number) =>
    botanicalFoliageMaterial(fallback, dark, mid, hi, {
      seed,
      zMin: 0.1,
      zMax: 0.3,
      freq: 22.0,
      canopyR: 0.35,
      fringe: 0,
    });
  const driftRose = floralDrift('pink', [124, 58, 74], [186, 106, 124], [234, 176, 190], 2803);
  const driftGold = floralDrift('yellow', [138, 92, 28], [202, 148, 48], [238, 202, 92], 2804);
  const driftLav = floralDrift('purple', [76, 54, 114], [128, 96, 172], [182, 152, 214], 2805);
  const driftCream = floralDrift('white', [156, 148, 134], [212, 204, 188], [242, 236, 224], 2806);
  const drifts = [driftRose, driftGold, driftLav, driftCream] as const;

  // Warm crushed-gravel & travertine palace courtyard with inlaid limestone cross-walks
  out.push(
    ...box([-0.46, -0.46, 0], [2.46, 2.46, 0.055], travertine),
    ...box([-0.4, -0.4, 0.045], [2.4, 2.4, 0.085], gravel),
    ...box([0.74, -0.4, 0.075], [1.26, 2.4, 0.095], limestone),
    ...box([-0.4, 0.74, 0.075], [2.4, 1.26, 0.095], limestone),
    ...cylinder(cx, cy, 0.07, 0.11, 0.58, 0.56, 18, limestone),
    ...cylinder(cx, cy, 0.11, 0.13, 0.47, 0.47, 18, travertine),
  );

  // Four symmetrical botanical boxwood & layered cottage-floral parterre quadrants
  let qIdx = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const qx = cx + sx * 0.86;
      const qy = cy + sy * 0.86;
      const cA = drifts[qIdx % 4]!;
      const cB = drifts[(qIdx + 1) % 4]!;
      qIdx++;

      // Lush botanical foliage bed carpet + stippled clipped boxwood hedges + overflowing floral drifts (ZERO bare dirt holes!)
      out.push(
        ...box([qx - 0.5, qy - 0.5, 0.08], [qx + 0.5, qy + 0.5, 0.13], boxwoodDeep),
        ...box([qx - 0.52, qy - 0.52, 0.08], [qx + 0.52, qy - 0.4, 0.24], boxwoodDeep),
        ...box([qx - 0.52, qy + 0.4, 0.08], [qx + 0.52, qy + 0.52, 0.24], boxwoodDeep),
        ...box([qx - 0.52, qy - 0.4, 0.08], [qx - 0.4, qy + 0.4, 0.24], boxwoodSun),
        ...box([qx + 0.4, qy - 0.4, 0.08], [qx + 0.52, qy + 0.4, 0.24], boxwoodSun),
        // Central clipped botanical knot cushion + 4 full overflowing flower cushions
        ...leafCluster(
          [qx, qy, 0.17],
          [0.22, 0.22, 0.1],
          boxwoodSun,
          boxwoodDeep,
          2810 + qIdx * 7,
          6,
        ),
        ...leafCluster(
          [qx - 0.24, qy - 0.24, 0.17],
          [0.18, 0.18, 0.085],
          cA,
          boxwoodDeep,
          2811 + qIdx * 7,
          6,
        ),
        ...leafCluster(
          [qx + 0.24, qy - 0.24, 0.17],
          [0.18, 0.18, 0.085],
          cB,
          boxwoodDeep,
          2812 + qIdx * 7,
          6,
        ),
        ...leafCluster(
          [qx - 0.24, qy + 0.24, 0.17],
          [0.18, 0.18, 0.085],
          cB,
          boxwoodDeep,
          2813 + qIdx * 7,
          6,
        ),
        ...leafCluster(
          [qx + 0.24, qy + 0.24, 0.17],
          [0.18, 0.18, 0.085],
          cA,
          boxwoodDeep,
          2814 + qIdx * 7,
          6,
        ),
        // Smooth manicured botanical cypress topiary in carved marble planter at outer corner
        ...turn(
          qx + sx * 0.42,
          qy + sy * 0.42,
          [
            [0.08, 0.12, marbleTrim],
            [0.2, 0.1, marble],
            [0.25, 0.14, marble],
            [0.27, 0.15, boxwoodDeep],
            [0.44, 0.14, boxwoodSun],
            [0.6, 0.06, boxwoodSun],
            [0.68, 0.015, boxwoodSun],
          ],
          10,
        ),
        // Sculpted smooth boxwood topiary orb flanking central plaza
        ...leafCluster(
          [cx + sx * 0.46, cy + sy * 0.46, 0.22],
          [0.14, 0.14, 0.13],
          boxwoodSun,
          boxwoodDeep,
          2850 + qIdx,
          7,
        ),
      );
    }
  }

  // Grand central veined-marble pedestal & 12-segment patinated bronze urn overflowing with roses
  out.push(
    ...box([cx - 0.27, cy - 0.27, 0.12], [cx + 0.27, cy + 0.27, 0.22], marbleTrim),
    ...box([cx - 0.2, cy - 0.2, 0.22], [cx + 0.2, cy + 0.2, 0.4], marble),
    ...box([cx - 0.25, cy - 0.25, 0.38], [cx + 0.25, cy + 0.25, 0.44], marbleTrim),
    ...turn(
      cx,
      cy,
      [
        [0.44, 0.145, bronze],
        [0.52, 0.088, bronze],
        [0.64, 0.235, bronze],
        [0.72, 0.19, copper],
        [0.77, 0.245, gold],
      ],
      12,
    ),
    ...leafCluster([cx, cy, 0.8], [0.2, 0.2, 0.1], boxwoodSun, boxwoodDeep, 2870, 7),
    ...flower(cx, cy, 0.89, 0.095, heritageCrimson, gold),
    ...flower(cx - 0.12, cy + 0.08, 0.84, 0.072, pink, gold),
    ...flower(cx + 0.12, cy - 0.06, 0.84, 0.072, warmGoldBloom, heritageCrimson),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 2);
}

/** 11. Colossal Fossil Ribcage Arch (2610, 3×2, height 5, directional, passThrough) — sculpted tubular fossil ribs & sandstone canyon embankments. */
function fossilRibcageArch(): Mesh {
  const out: Mesh = [];
  const fernLeaf = botanicalFoliageMaterial('green', [18, 34, 18], [44, 72, 38], [82, 118, 60], {
    seed: 2901,
    zMin: 0.1,
    zMax: 0.8,
    freq: 17.5,
    canopyR: 0.55,
    fringe: 0.44,
  });
  const fernUnder = botanicalFoliageMaterial('green', [14, 26, 15], [30, 52, 28], [56, 86, 46], {
    seed: 2902,
    zMin: 0.1,
    zMax: 0.8,
    freq: 17.5,
    canopyR: 0.55,
    fringe: 0.36,
    shadeShift: -0.18,
  });

  // Stratified sandstone & dark-shale canyon embankments flanking the open path corridor
  const mounds: readonly [
    x: number,
    y: number,
    rx: number,
    ry: number,
    h: number,
    mat: Material,
    seed: number,
  ][] = [
    [-0.1, 0.0, 0.37, 0.44, 0.58, slateRock, 2910],
    [-0.12, 0.65, 0.38, 0.5, 0.7, sandstone, 2911],
    [-0.08, 1.15, 0.34, 0.32, 0.48, basalt, 2912],
    [2.1, 0.0, 0.37, 0.44, 0.56, sandstone, 2913],
    [2.12, 0.65, 0.38, 0.5, 0.68, slateRock, 2914],
    [2.08, 1.15, 0.34, 0.32, 0.46, basalt, 2915],
  ];
  for (const [mx, my, rx, ry, mh, mat, mSeed] of mounds) {
    out.push(...organicRock(mx, my, 0, rx, ry, mh, mat, mSeed, 8));
  }

  // 6 colossal pairs of smoothly curved tapered tubular ivory dinosaur ribs (ZERO boxy beams!)
  const spinePts: Vec3[] = [];
  const spineRadii: number[] = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const ry = -0.32 + t * 1.54;
    const apexZ = 1.68 + Math.sin(t * Math.PI) * 0.32;
    const span = 0.96 + Math.sin(t * Math.PI) * 0.16;
    const thick = 0.056 + Math.sin(t * Math.PI) * 0.015;
    spinePts.push([1.0, ry, apexZ]);
    spineRadii.push(0.085 + Math.sin(t * Math.PI) * 0.02);

    // Sculpted articulated dorsal vertebra & tapered neural crest fin
    out.push(
      ...organicRock(1.0, ry, apexZ - 0.08, 0.12, 0.1, 0.18, oldBone, 2920 + i, 6),
      ...polygon(
        [
          [1.0, ry - 0.075, apexZ + 0.05],
          [1.0, ry + 0.075, apexZ + 0.05],
          [1.0, ry + 0.02, apexZ + 0.28],
        ],
        bone,
      ),
    );

    // Sweeping smooth 7-segment curved tapered tubular ribs emerging from rock embankments
    for (const side of [-1, 1]) {
      const ribPts: readonly Vec3[] = [
        [1.0 + side * (span * 1.02), ry, 0.22],
        [1.0 + side * (span * 1.12), ry + 0.03, apexZ * 0.42],
        [1.0 + side * (span * 0.9), ry + 0.04, apexZ * 0.76],
        [1.0 + side * (span * 0.46), ry + 0.02, apexZ * 0.96],
        [1.0 + side * 0.06, ry, apexZ],
      ];
      const ribRadii: readonly number[] = [
        thick * 0.72,
        thick * 1.05,
        thick * 0.96,
        thick * 0.88,
        thick * 0.78,
      ];
      out.push(...curvedTube(ribPts, ribRadii, 6, i % 2 === 0 ? bone : oldBone));
    }
  }

  // Smooth tubular fossilized spinal column + trailing curved tailbone + front excavated skull/horn crest
  out.push(
    ...curvedTube(spinePts, spineRadii, 7, oldBone),
    ...curvedTube(
      [
        [0.04, 1.1, 0.34],
        [0.14, 1.32, 0.7],
        [0.32, 1.42, 0.94],
      ],
      [0.08, 0.058, 0.024],
      6,
      bone,
    ),
    ...organicRock(-0.02, 1.06, 0.3, 0.22, 0.2, 0.3, oldBone, 2940, 7),
    ...curvedTube(
      [
        [1.0, -0.32, 1.68],
        [0.86, -0.44, 1.28],
        [0.52, -0.45, 0.78],
        [0.18, -0.42, 0.34],
      ],
      [0.072, 0.06, 0.048, 0.032],
      6,
      oldBone,
    ),
  );

  // Lush prehistoric botanical ferns & woodland clusters erupting around the excavated sandstone bases
  const fernSpots: readonly [number, number, number][] = [
    [-0.18, 1.32, 0.3],
    [2.16, 1.28, 0.3],
    [2.24, 0.14, 0.34],
    [-0.22, 0.2, 0.34],
  ];
  fernSpots.forEach(([fx, fy, fz], fi) => {
    out.push(...leafCluster([fx, fy, fz], [0.22, 0.2, 0.14], fernLeaf, fernUnder, 2960 + fi, 6));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + fi * 0.4;
      out.push(
        ...leaf(
          [fx, fy, fz + 0.02],
          [fx + Math.cos(a) * 0.18, fy + Math.sin(a) * 0.18, fz + 0.18],
          [fx + Math.cos(a) * 0.32, fy + Math.sin(a) * 0.32, fz + 0.02],
          0.072,
          fernLeaf,
          fernUnder,
        ),
      );
    }
  });

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 1.47), 5);
}

export const GRAND_MODELS: Readonly<Record<string, () => Mesh>> = {
  'giant-sequoia': giantSequoia,
  'grand-marble-fountain': grandMarbleFountain,
  'royal-castle-gatehouse': royalCastleGatehouse,
  'triumphal-park-arch': triumphalParkArch,
  'grand-clock-tower': grandClockTower,
  'crystal-conservatory': crystalConservatory,
  'volcanic-waterfall-peak': volcanicWaterfallPeak,
  'colossal-pagoda': colossalPagoda,
  'grand-bandstand': grandBandstand,
  'royal-parterre-garden': royalParterreGarden,
  'fossil-ribcage-arch': fossilRibcageArch,
};
