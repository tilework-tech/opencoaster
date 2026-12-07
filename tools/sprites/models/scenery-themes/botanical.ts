import { beam, box, cylinder, loft, mapMesh, material, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, line, turn } from './landmark-mesh';
import { leaf } from './park-mesh';

type Rgb = readonly [number, number, number];

/** Unit vector toward upper-left warm sun (matches tools/sprites/raster.ts LIGHT). */
const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;

/** Unit vector toward the dimetric camera (looks along -1, -1, -2). */
const INV_SQRT6 = 1 / Math.sqrt(6);

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Smooth 3D value noise in [-1, 1] for weathered patina, glass depth, and stone grain. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (dx: number, dy: number, dz: number) =>
    hash2((ix + dx) * 37 + (iz + dz) * 17, (iy + dy) * 29 - (iz + dz) * 13, seed);
  const c00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const c10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const c01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const c11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const c0 = c00 + (c10 - c00) * uy;
  const c1 = c01 + (c11 - c01) * uy;
  return (c0 + (c1 - c0) * uz) * 2 - 1;
}

/** Hard safety clamp keeping every vertex strictly inside the tile placement envelope and z >= 0. */
function clampXY(mesh: Mesh, width = 1, depth = 1): Mesh {
  const maxX = width - 0.505;
  const maxY = depth - 0.505;
  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(-0.495, Math.min(maxX, x)),
    Math.max(-0.495, Math.min(maxY, y)),
    Math.max(0, z),
  ]);
}

// ---------------------------------------------------------------------------
// Custom 24-bit Pre-Rendered 3D Miniature Materials (Kew Gardens Victorian Pack)
// ---------------------------------------------------------------------------

/** Dressed warm cream limestone with subtle ashlar joints, flagstone coping, and fine mineral grain. */
const limestone: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const isVert = Math.abs(normal[2]) < 0.55;
    let joint = 0;
    let blockTone: number;
    if (isVert) {
      const course = z * 3.8;
      const row = Math.floor(course);
      const cf = course - row;
      const along = (x + y) * 3.6 + (row & 1 ? 0.5 : 0);
      const col = Math.floor(along);
      const bf = along - col;
      if (cf < 0.11 || bf < 0.08) joint = -28;
      else if (cf > 0.88) joint = 8;
      blockTone = (hash2(col, row, 211) - 0.5) * 18;
    } else {
      const fx = Math.floor((x + 2) * 3.5);
      const fy = Math.floor((y + 2) * 3.5);
      const gx = ((x + 2) * 3.5) % 1;
      const gy = ((y + 2) * 3.5) % 1;
      if (gx < 0.07 || gy < 0.07) joint = -22;
      blockTone = (hash2(fx, fy, 217) - 0.5) * 16;
    }
    const fine = (hash2(Math.floor(x * 48 + z * 18), Math.floor(y * 48 - z * 14), 223) - 0.5) * 14;
    const damp = z < 0.22 ? -14 * (1 - z / 0.22) : 0;
    const d = joint + blockTone + fine + damp;
    return [clampByte(218 + d), clampByte(206 + d * 0.96), clampByte(184 + d * 0.88)];
  },
});

/** Warmer buff limestone trim / inlaid courtyard stone mosaic border. */
const limestoneTrim: Material = material(ramp('paving'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const tile = (hash2(Math.floor((x + 2) * 6), Math.floor((y + 2) * 6), 229) - 0.5) * 18;
    const fine = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 24), 233) - 0.5) * 14;
    const d = tile + fine;
    return [clampByte(192 + d), clampByte(176 + d * 0.94), clampByte(150 + d * 0.85)];
  },
});

/** Weathered Victorian kiln-fired terracotta brick & fluted planter clay. */
const terracotta: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const isVert = Math.abs(normal[2]) < 0.55;
    let mortar = 0;
    let kiln: number;
    if (isVert) {
      const course = z * 5.2;
      const row = Math.floor(course);
      const cf = course - row;
      const along = (x - y + Math.atan2(y, x) * 0.35) * 4.5 + (row & 1 ? 0.5 : 0);
      const col = Math.floor(along);
      const bf = along - col;
      if (cf < 0.1 || bf < 0.08) mortar = -24;
      kiln = (hash2(col, row, 241) - 0.5) * 22;
    } else {
      kiln = (hash2(Math.floor(x * 10), Math.floor(y * 10), 247) - 0.5) * 16;
    }
    const grain = (hash2(Math.floor(x * 52 + z * 20), Math.floor(y * 52), 251) - 0.5) * 14;
    const mottle = noise3(x * 4.5, y * 4.5, z * 3.5, 257) * 12;
    const damp = z < 0.2 ? -16 * (1 - z / 0.2) : 0;
    const d = mortar + kiln + grain + mottle + damp;
    return [clampByte(184 + d), clampByte(96 + d * 0.62), clampByte(66 + d * 0.48)];
  },
});

/** Deeper glazed terracotta clay for planter moldings, rims, and recessed rings. */
const terracottaDeep: Material = material(ramp('brick'), {
  levelBias: -1,
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 46 + z * 18), Math.floor(y * 46), 263) - 0.5) * 16;
    const mottle = noise3(x * 5, y * 5, z * 4, 269) * 10;
    const d = grain + mottle;
    return [clampByte(150 + d), clampByte(74 + d * 0.58), clampByte(50 + d * 0.44)];
  },
});

/** Rich dark botanical potting loam soil. */
const soil: Material = material(ramp('dirt'), {
  rgbShader: ([x, y, z]) => {
    const gx = Math.floor((x + 2) * 46);
    const gy = Math.floor((y + 2) * 46);
    const grain = (hash2(gx, gy, 271) - 0.5) * 22;
    const clod = (hash2(gx >> 1, gy >> 1, 277) - 0.5) * 16;
    const d = grain + clod + (z > 0.4 ? 4 : 0);
    return [clampByte(62 + d), clampByte(45 + d * 0.8), clampByte(31 + d * 0.65)];
  },
});

/** Dark Victorian conservatory wrought-iron with hammered sheen and subtle forest-charcoal undertone. */
const iron: Material = material(ramp('asphalt'), {
  levelBias: -1,
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 58 + z * 24), Math.floor(y * 58), 281) - 0.5) * 12;
    const brush = noise3(x * 8, y * 8, z * 6, 283) * 8;
    const d = grain + brush;
    return [clampByte(38 + d * 0.8), clampByte(48 + d * 0.9), clampByte(46 + d * 0.85)];
  },
});

/** Aged verdigris patinated bronze with powdery seafoam patina mottling over dark antique bronze. */
const verdigris: Material = material(ramp('signal'), {
  levelBias: -1,
  finish: 'metal',
  rgbShader: ([x, y, z], normal) => {
    const patina = 0.5 + noise3(x * 5.2, y * 5.2, z * 4.2, 293) * 0.5;
    const grain = (hash2(Math.floor(x * 52 + z * 26), Math.floor(y * 52), 307) - 0.5) * 14;
    const upPatina = Math.max(0, normal[2]) * 0.28;
    const t = Math.max(0, Math.min(1, patina * 0.72 + upPatina));
    const rgb = mixRgb([44, 88, 82], [96, 158, 138], t);
    return [
      clampByte(rgb[0] + grain * 0.7),
      clampByte(rgb[1] + grain),
      clampByte(rgb[2] + grain * 0.85),
    ];
  },
});

/** Standing-seam verdigris copper cupola roofing with subtle weathered seam grooves and highlights. */
const verdigrisRoof: Material = material(ramp('signal'), {
  finish: 'metal',
  rgbShader: ([x, y, z], normal) => {
    const ang = Math.atan2(y, x - 0.5);
    const seamWave = Math.abs(Math.sin(ang * 12));
    const seam = seamWave < 0.1 ? -24 : seamWave < 0.2 ? 12 : 0;
    const streak = noise3(x * 4.8, y * 4.8, z * 2.2, 311) * 0.5 + 0.5;
    const fine = (hash2(Math.floor(x * 48 + z * 20), Math.floor(y * 48), 313) - 0.5) * 12;
    const rgb = mixRgb(
      [52, 108, 96],
      [108, 174, 152],
      streak * 0.75 + Math.max(0, normal[2]) * 0.25,
    );
    return [
      clampByte(rgb[0] + seam * 0.7 + fine * 0.6),
      clampByte(rgb[1] + seam + fine * 0.8),
      clampByte(rgb[2] + seam * 0.9 + fine * 0.75),
    ];
  },
});

/** Burnished Victorian antique brass for finials, medallions, capitals, and rim bands. */
const brass: Material = material(ramp('yellow'), {
  levelBias: 1,
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = noise3(x * 9, y * 9, z * 7, 317) * 0.5 + 0.5;
    const fine = (hash2(Math.floor(x * 60 + z * 24), Math.floor(y * 60), 331) - 0.5) * 14;
    const rgb = mixRgb([164, 124, 48], [224, 186, 94], brush);
    return [
      clampByte(rgb[0] + fine),
      clampByte(rgb[1] + fine * 0.85),
      clampByte(rgb[2] + fine * 0.5),
    ];
  },
});

/** Warm hammered rose-copper for butterfly ornaments and lantern cap trim. */
const copper: Material = material(ramp('orange'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const mottle = noise3(x * 8, y * 8, z * 8, 337) * 0.5 + 0.5;
    const fine = (hash2(Math.floor(x * 56 + z * 20), Math.floor(y * 56), 347) - 0.5) * 14;
    const rgb = mixRgb([152, 82, 52], [218, 136, 86], mottle);
    return [
      clampByte(rgb[0] + fine),
      clampByte(rgb[1] + fine * 0.75),
      clampByte(rgb[2] + fine * 0.55),
    ];
  },
});

/**
 * Smooth Victorian conservatory glass (`selfLitRgb: true` -> silky curved reflection without
 * polygon banding or harsh cyan/white zebra stripes). Uses Fresnel-inspired sky reflections
 * along grazing angles and optional translucent hints of lush dark-emerald conservatory plants
 * visible inside when looking squarely through the panes.
 */
function makeConservatoryGlass(options: {
  zMin: number;
  zMax: number;
  interiorGreens: boolean;
  bloomHints?: boolean;
  fallback?: string;
  seed: number;
}): Material {
  const zSpan = Math.max(0.25, options.zMax - options.zMin);
  const s0 = options.seed;
  return material(ramp(options.fallback ?? 'glass'), {
    finish: 'glass',
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal, ndotl) => {
      const vdot = Math.max(
        0,
        Math.min(1, Math.abs((normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6)),
      );
      const fresnel = (1 - vdot) * (1 - vdot);
      const heightT = Math.max(0, Math.min(1, (z - options.zMin) / zSpan));
      const sunWrap = Math.max(0, (ndotl + 0.45) / 1.45);

      // Smooth cool-sage glass core transitioning into soft sky-blue & ivory daylight reflections.
      const deepSky: Rgb = [98, 142, 156];
      const midSky: Rgb = [154, 198, 210];
      const warmSky: Rgb = [220, 238, 242];
      const baseT = Math.max(
        0,
        Math.min(1, sunWrap * 0.62 + heightT * 0.24 + Math.max(0, normal[2]) * 0.24),
      );
      let rgb =
        baseT < 0.55
          ? mixRgb(deepSky, midSky, baseT / 0.55)
          : mixRgb(midSky, warmSky, (baseT - 0.55) / 0.45);

      // Translucent interior botanical foliage shadows peeking softly through the glass center!
      if (options.interiorGreens) {
        const frond =
          noise3(x * 5.6, y * 5.6, z * 4.4, s0) * 0.6 +
          noise3(x * 11.5, y * 11.5, z * 9.0, s0 + 19) * 0.4;
        const lowerMask = Math.max(0, 1 - Math.max(0, heightT - 0.12) / 0.74);
        const through = (1 - fresnel * 0.78) * lowerMask;
        const leafPresence = Math.max(0, Math.min(1, (frond + 0.28) * 1.15)) * through * 0.72;
        const leafHue: Rgb = frond > 0.16 ? [54, 108, 64] : [26, 64, 42];
        rgb = mixRgb(rgb, leafHue, leafPresence);

        if (options.bloomHints && heightT < 0.58) {
          const spot = noise3(x * 10.5, y * 10.5, z * 9.5, s0 + 47);
          if (spot > 0.46) {
            const k = Math.min(0.55, (spot - 0.46) * 1.6) * (1 - fresnel * 0.7);
            rgb = mixRgb(rgb, [212, 128, 152], k);
          }
        }
      }

      // Delicate smooth diagonal sky-glint sheen (soft Gaussian, never harsh hard-edged stripes!).
      const diagCoord = (x - y) * 1.35 + z * 0.82;
      const frac = diagCoord - Math.floor(diagCoord) - 0.36;
      const sheen = Math.exp(-frac * frac * 34) * (0.32 + sunWrap * 0.36);
      rgb = mixRgb(rgb, [242, 248, 250], sheen * 0.52);

      // Subtle cool Fresnel rim catch + fine crown-glass shimmer.
      rgb = mixRgb(rgb, [224, 240, 246], fresnel * 0.38);
      const micro = (hash2(Math.floor(x * 50 + z * 22), Math.floor(y * 50), s0 + 71) - 0.5) * 6;
      return [clampByte(rgb[0] + micro), clampByte(rgb[1] + micro), clampByte(rgb[2] + micro)];
    },
  });
}

/** Warm incandescent amber-gold lantern core for the Victorian evening conservatory lamp. */
const lanternGlow: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const r = Math.hypot(x, y);
    const radial = Math.max(0, Math.min(1, 1 - r / 0.14));
    const coreH = Math.exp(-Math.pow((z - 2.18) * 3.1, 2));
    const hot = Math.max(0, Math.min(1, radial * 0.65 + coreH * 0.55));
    const shimmer = (hash2(Math.floor(x * 64 + z * 32), Math.floor(y * 64), 353) - 0.5) * 10;
    const rgb = mixRgb([216, 134, 42], [255, 246, 204], hot);
    return [
      clampByte(rgb[0] + shimmer),
      clampByte(rgb[1] + shimmer * 0.8),
      clampByte(rgb[2] + shimmer * 0.5),
    ];
  },
});

/** Smooth shimmering turquoise-blue fountain water with concentric ripples. */
const fountainWater: Material = material(ramp('blue'), {
  finish: 'glass',
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const rad = Math.hypot(x, y);
    const ripple = Math.sin(rad * 42 + noise3(x * 9, y * 9, z * 4, 359) * 1.6);
    const glint = ripple > 0.72 ? (ripple - 0.72) / 0.28 : 0;
    const sunGrad = Math.max(0, Math.min(1, 0.52 + (-x * 0.35 + y * 0.55) * 0.75 + ripple * 0.14));
    let rgb = mixRgb([44, 114, 134], [96, 184, 198], sunGrad);
    rgb = mixRgb(rgb, [224, 248, 252], glint * 0.58);
    // Subtle splash froth ring around impact radius (~0.30).
    const splashRing = Math.exp(-Math.pow((rad - 0.3) * 26, 2));
    rgb = mixRgb(rgb, [238, 250, 254], splashRing * 0.52);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Delicate translucent foam-white & pale-aqua arching fountain water stream. */
const waterStream: Material = material(ramp('foam'), {
  finish: 'glass',
  selfLitRgb: true,
  rgbShader: ([x, y, z], _normal, ndotl) => {
    const sparkle = hash2(Math.floor(x * 74 + z * 38), Math.floor(y * 74 - z * 28), 367);
    const mist = Math.max(0, Math.min(1, 0.55 + ndotl * 0.35 + (sparkle > 0.75 ? 0.28 : 0)));
    const rgb = mixRgb([168, 224, 236], [248, 254, 255], mist);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Grounded naturalistic cottage-garden blossom petal shader (matches flower-bed.ts standard). */
function petalMaterial(fallbackRamp: string, base: Rgb, seed: number, levelBias = 0): Material {
  return material(ramp(fallbackRamp), {
    levelBias,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * LIGHT_X + normal[1] * LIGHT_Y + normal[2] * LIGHT_Z);
      const n = (hash2(Math.floor(x * 58 + z * 26), Math.floor(y * 58), seed) - 0.5) * 18;
      const lit = 0.74 + sun * 0.38;
      return [
        clampByte((base[0] + n) * lit),
        clampByte((base[1] + n * 0.9) * lit),
        clampByte((base[2] + n * 0.85) * lit),
      ];
    },
  });
}

const rosePetal = petalMaterial('pink', [216, 118, 144], 401);
const blushPetal = petalMaterial('pink', [240, 188, 198], 409, 1);
const scarletPetal = petalMaterial('red', [198, 58, 64], 419);
const lilacPetal = petalMaterial('purple', [162, 120, 198], 421);
const wisteriaDeep = petalMaterial('purple', [120, 78, 166], 431, -1);
const ivoryPetal = petalMaterial('white', [244, 234, 214], 433);
const stamenGold = petalMaterial('yellow', [232, 186, 66], 439, 1);

/** Pair of top/under/core `botanicalFoliageMaterial` tuned to a model's height-level Z range. */
interface FoliageSet {
  top: Material;
  under: Material;
  core: Material;
}

function makeFoliage(
  zMin: number,
  zMax: number,
  seed: number,
  options: {
    canopyR?: number;
    freq?: number;
    fringe?: number;
    shadeShift?: number;
    tone?: 'emerald' | 'tropical' | 'boxwood' | 'wisteria';
  } = {},
): FoliageSet {
  const canopyR = options.canopyR ?? 0.58;
  const freq = options.freq ?? 18.5;
  const fringe = options.fringe ?? 0.42;
  const shift = options.shadeShift ?? 0;
  const tone = options.tone ?? 'emerald';

  const palettes: Record<
    typeof tone,
    { core: [Rgb, Rgb, Rgb]; under: [Rgb, Rgb, Rgb]; top: [Rgb, Rgb, Rgb] }
  > = {
    emerald: {
      core: [
        [14, 28, 16],
        [26, 48, 26],
        [46, 76, 40],
      ],
      under: [
        [18, 36, 20],
        [38, 68, 35],
        [68, 108, 54],
      ],
      top: [
        [24, 44, 24],
        [52, 88, 46],
        [98, 144, 74],
      ],
    },
    tropical: {
      core: [
        [12, 30, 18],
        [24, 54, 32],
        [44, 86, 48],
      ],
      under: [
        [16, 40, 24],
        [36, 78, 44],
        [66, 122, 66],
      ],
      top: [
        [22, 48, 28],
        [48, 98, 54],
        [94, 154, 82],
      ],
    },
    boxwood: {
      core: [
        [15, 30, 17],
        [28, 52, 28],
        [46, 80, 42],
      ],
      under: [
        [20, 38, 21],
        [40, 72, 37],
        [70, 110, 54],
      ],
      top: [
        [26, 46, 25],
        [54, 92, 48],
        [102, 148, 74],
      ],
    },
    wisteria: {
      core: [
        [16, 32, 18],
        [30, 56, 30],
        [50, 86, 44],
      ],
      under: [
        [20, 40, 22],
        [42, 76, 39],
        [74, 118, 58],
      ],
      top: [
        [26, 48, 26],
        [56, 96, 50],
        [108, 154, 78],
      ],
    },
  };
  const p = palettes[tone];

  return {
    core: botanicalFoliageMaterial('green', p.core[0], p.core[1], p.core[2], {
      seed,
      zMin,
      zMax,
      freq,
      canopyR,
      fringe: 0,
      shadeShift: shift - 0.22,
    }),
    under: botanicalFoliageMaterial('green', p.under[0], p.under[1], p.under[2], {
      seed: seed + 13,
      zMin,
      zMax,
      freq,
      canopyR,
      fringe: fringe * 0.9,
      shadeShift: shift - 0.1,
    }),
    top: botanicalFoliageMaterial('grass', p.top[0], p.top[1], p.top[2], {
      seed: seed + 13,
      zMin,
      zMax,
      freq: freq + 0.6,
      canopyR,
      fringe,
      shadeShift: shift,
    }),
  };
}

// ---------------------------------------------------------------------------
// Shared Sculpted Botanical Sub-Primitives
// ---------------------------------------------------------------------------

/**
 * Naturalistic cupped multi-petal rosette blossom (5 rounded diamond petals + golden eye = 14 tris).
 * Optional `tiltX`/`tiltY` tilts the bloom outward along sloped planters or vertical hedges.
 */
function rosetteBloom(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  petalMat: Material,
  eyeMat: Material = stamenGold,
  tiltX = 0,
  tiltY = 0,
  phase = 0,
): Mesh {
  const out: Mesh = [];
  const petals = 5;
  const throat: Vec3 = [cx, cy, cz];
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + phase;
    const aL = a - 0.46;
    const aR = a + 0.46;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const sideR = radius * 0.72;
    const tipR = radius * 1.04;
    const lift = radius * 0.42;
    const pt = (dx: number, dy: number, dz: number): Vec3 => [
      cx + dx + tiltX * dz,
      cy + dy + tiltY * dz,
      cz + dz + (dx * tiltX + dy * tiltY) * 0.55,
    ];
    out.push(
      ...polygon(
        [
          throat,
          pt(Math.cos(aL) * sideR, Math.sin(aL) * sideR, lift),
          pt(ca * tipR, sa * tipR, lift * 1.15),
          pt(Math.cos(aR) * sideR, Math.sin(aR) * sideR, lift),
        ],
        petalMat,
      ),
    );
  }
  const er = radius * 0.28;
  const apex: Vec3 = [cx + tiltX * radius * 0.45, cy + tiltY * radius * 0.45, cz + radius * 0.52];
  const e0: Vec3 = [cx - er, cy - er, cz + radius * 0.16];
  const e1: Vec3 = [cx + er, cy - er, cz + radius * 0.16];
  const e2: Vec3 = [cx + er, cy + er, cz + radius * 0.16];
  const e3: Vec3 = [cx - er, cy + er, cz + radius * 0.16];
  out.push(
    { v: [e0, e1, apex], material: eyeMat },
    { v: [e1, e2, apex], material: eyeMat },
    { v: [e2, e3, apex], material: eyeMat },
    { v: [e3, e0, apex], material: eyeMat },
  );
  return out;
}

/** Multi-stepped Victorian courtyard plinth (limestone base + terracotta riser + limestone coping). */
function dressedPlinth(cx: number, cy: number, rx: number, ry: number, height = 0.2): Mesh {
  const h1 = height * 0.44;
  const h2 = height * 0.82;
  return [
    ...box([cx - rx, cy - ry, 0], [cx + rx, cy + ry, h1], limestone),
    ...box([cx - rx * 0.94, cy - ry * 0.94, h1], [cx + rx * 0.94, cy + ry * 0.94, h2], terracotta),
    ...box(
      [cx - rx * 0.97, cy - ry * 0.97, h2],
      [cx + rx * 0.97, cy + ry * 0.97, height],
      limestone,
    ),
    ...box(
      [cx - rx * 0.84, cy - ry * 0.84, height - 0.002],
      [cx + rx * 0.84, cy + ry * 0.84, height + 0.005],
      limestoneTrim,
    ),
  ];
}

/** Miniature overflowing fluted terracotta urn with `leafCluster` foliage and sculpted blooms. */
function gardenUrn(
  cx: number,
  cy: number,
  z0: number,
  radius: number,
  foliage: FoliageSet,
  seed: number,
  blooms: readonly Material[],
): Mesh {
  const out: Mesh = [
    ...turn(
      cx,
      cy,
      [
        [z0, radius * 0.68, terracottaDeep],
        [z0 + 0.04, radius * 0.62, terracotta],
        [z0 + 0.14, radius * 0.88, terracotta],
        [z0 + 0.2, radius * 0.98, terracotta],
        [z0 + 0.23, radius * 1.06, terracottaDeep],
        [z0 + 0.26, radius * 0.92, soil],
      ],
      10,
    ),
    ...cylinder(cx, cy, z0 + 0.14, z0 + 0.165, radius * 0.92, radius * 0.94, 10, brass, {
      capTop: false,
    }),
    ...leafCluster(
      [cx, cy, z0 + 0.3],
      [radius * 1.05, radius * 1.05, radius * 0.72],
      foliage.top,
      foliage.under,
      seed,
      7,
    ),
    ...leafCluster(
      [cx + radius * 0.35, cy + radius * 0.2, z0 + 0.27],
      [radius * 0.62, radius * 0.62, radius * 0.48],
      foliage.top,
      foliage.under,
      seed + 11,
      6,
    ),
  ];
  for (let i = 0; i < blooms.length; i++) {
    const a = (i / blooms.length) * Math.PI * 2 + seed * 0.4;
    const bx = cx + Math.cos(a) * radius * 0.76;
    const by = cy + Math.sin(a) * radius * 0.76;
    out.push(
      ...rosetteBloom(
        bx,
        by,
        z0 + 0.31 + (i % 2) * 0.04,
        radius * 0.34,
        blooms[i]!,
        stamenGold,
        Math.cos(a) * 0.28,
        Math.sin(a) * 0.28,
        a,
      ),
    );
  }
  return out;
}

/** Sweeping curved tropical palm/fern frond built from two angled `leaf` segments (8 tris). */
function palmFrond(
  root: Vec3,
  angle: number,
  length: number,
  rise: number,
  droop: number,
  width: number,
  topMat: Material,
  underMat: Material,
): Mesh {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const p1: Vec3 = [root[0] + ca * length * 0.48, root[1] + sa * length * 0.48, root[2] + rise];
  const pMid1: Vec3 = [
    root[0] + ca * length * 0.25,
    root[1] + sa * length * 0.25,
    root[2] + rise * 0.62,
  ];
  const p2: Vec3 = [root[0] + ca * length, root[1] + sa * length, root[2] + rise - droop];
  const pMid2: Vec3 = [
    root[0] + ca * length * 0.76,
    root[1] + sa * length * 0.76,
    root[2] + rise * 0.85,
  ];
  return [
    ...leaf(root, pMid1, p1, width, topMat, underMat),
    ...leaf(p1, pMid2, p2, width * 0.82, topMat, underMat),
  ];
}

// ---------------------------------------------------------------------------
// 1. Propagation Bell (`glasshouse-row-small`, 1x1, height 2 -> z_level 0..1.8)
// ---------------------------------------------------------------------------
function cloche(): Mesh {
  const foliage = makeFoliage(0.45, 1.35, 1101, { canopyR: 0.4, freq: 19.5, fringe: 0.38 });
  const bellGlass = makeConservatoryGlass({
    zMin: 0.52,
    zMax: 1.62,
    interiorGreens: true,
    bloomHints: true,
    fallback: 'foam',
    seed: 1121,
  });

  const out: Mesh = [
    // Fluted & stamped terracotta planter (16-seg turned body + molded lip + soil bed).
    ...turn(
      0,
      0,
      [
        [0, 0.26, limestoneTrim],
        [0.035, 0.275, terracottaDeep],
        [0.065, 0.255, terracotta],
        [0.215, 0.345, terracotta],
        [0.235, 0.378, terracottaDeep],
        [0.272, 0.378, terracotta],
        [0.28, 0.34, soil],
      ],
      16,
    ),
    // Subtle decorative terracotta vertical ribs around planter belly.
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return beam(
        [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.07],
        [Math.cos(a) * 0.345, Math.sin(a) * 0.345, 0.22],
        0.022,
        terracottaDeep,
      );
    }).flat(),
    // Burnished antique brass strap band + front botanical maker's medallion (+y asymmetry!).
    ...cylinder(0, 0, 0.165, 0.195, 0.326, 0.342, 16, brass, { capTop: false }),
    ...box([-0.065, 0.315, 0.11], [0.065, 0.358, 0.21], brass),
    ...box([-0.042, 0.342, 0.132], [0.042, 0.365, 0.188], verdigris),

    // Lush overflowing botanical seedlings & foliage clusters spilling around the bell collar.
    ...leafCluster([0, 0, 0.32], [0.33, 0.33, 0.12], foliage.core, foliage.core, 1131, 8),
    ...leafCluster([0.21, 0.14, 0.32], [0.15, 0.14, 0.11], foliage.top, foliage.under, 1132, 7),
    ...leafCluster([-0.22, 0.15, 0.33], [0.15, 0.14, 0.11], foliage.top, foliage.under, 1133, 7),
    ...leafCluster([0.19, -0.17, 0.31], [0.14, 0.14, 0.1], foliage.top, foliage.under, 1134, 7),
    ...leafCluster([-0.18, -0.19, 0.32], [0.15, 0.14, 0.1], foliage.top, foliage.under, 1135, 7),
    ...leafCluster([0.02, 0.26, 0.34], [0.14, 0.11, 0.1], foliage.top, foliage.under, 1136, 6),

    // Sculpted pink, lilac & blush cottage blooms peeking around the rim (asymmetric!).
    ...rosetteBloom(0.24, 0.17, 0.36, 0.056, rosePetal, stamenGold, 0.32, 0.24, 0.2),
    ...rosetteBloom(-0.24, 0.14, 0.37, 0.058, lilacPetal, stamenGold, -0.3, 0.2, 1.1),
    ...rosetteBloom(0.06, 0.29, 0.38, 0.062, blushPetal, stamenGold, 0.1, 0.38, 0.5),
    ...rosetteBloom(-0.09, 0.27, 0.35, 0.052, rosePetal, stamenGold, -0.15, 0.35, 2.0),
    ...rosetteBloom(0.26, -0.1, 0.35, 0.052, lilacPetal, stamenGold, 0.35, -0.15, 0.8),
    ...rosetteBloom(-0.23, -0.17, 0.35, 0.054, blushPetal, stamenGold, -0.32, -0.22, 1.6),
    ...rosetteBloom(0.04, -0.28, 0.34, 0.05, rosePetal, stamenGold, 0.05, -0.35, 2.4),

    // Smooth 18-seg Victorian ribbed glass cloche dome + wrought-iron base ring + brass finial handle.
    ...turn(
      0,
      0,
      [
        [0.275, 0.222, iron],
        [0.312, 0.224, verdigris],
        [0.335, 0.216, bellGlass],
        [0.52, 0.214, bellGlass],
        [0.64, 0.186, bellGlass],
        [0.725, 0.132, bellGlass],
        [0.775, 0.068, bellGlass],
        [0.798, 0.042, verdigris],
        [0.822, 0.028, brass],
        [0.858, 0.052, brass],
        [0.892, 0.036, brass],
        [0.922, 0.012, brass],
      ],
      18,
    ),
  ];

  // 6 slender dark wrought-iron dome ribs hugging the bell glass.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...line(
        [
          [ca * 0.22, sa * 0.22, 0.31],
          [ca * 0.218, sa * 0.218, 0.52],
          [ca * 0.19, sa * 0.19, 0.64],
          [ca * 0.136, sa * 0.136, 0.725],
          [ca * 0.072, sa * 0.072, 0.78],
        ],
        0.015,
        iron,
      ),
    );
  }

  // Paired brass side lift-ring handles along X axis (enhances silhouette & 90° asymmetry).
  for (const s of [-1, 1] as const) {
    out.push(
      ...line(
        [
          [s * 0.22, -0.04, 0.31],
          [s * 0.27, -0.028, 0.335],
          [s * 0.27, 0.028, 0.335],
          [s * 0.22, 0.04, 0.31],
        ],
        0.016,
        brass,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 2. Palm Glasshouse (`glasshouse-row-large`, 2x2, height 4 -> z_level 0..3.8)
// ---------------------------------------------------------------------------
function conservatory(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const foliage = makeFoliage(0.45, 2.5, 1201, {
    canopyR: 1.25,
    freq: 17.5,
    fringe: 0.42,
    tone: 'tropical',
  });
  const wallGlass = makeConservatoryGlass({
    zMin: 0.78,
    zMax: 2.05,
    interiorGreens: true,
    bloomHints: true,
    fallback: 'glass',
    seed: 1211,
  });
  const domeGlass = makeConservatoryGlass({
    zMin: 2.0,
    zMax: 3.55,
    interiorGreens: true,
    fallback: 'foam',
    seed: 1223,
  });

  const out: Mesh = [
    // Stepped courtyard limestone & terracotta plinth with inlaid flagstone deck.
    ...dressedPlinth(cx, cy, 0.96, 0.96, 0.2),
    // Front entry steps on +y face.
    ...box([0.2, 1.35, 0], [0.8, 1.46, 0.08], limestone),
    ...box([0.24, 1.28, 0.08], [0.76, 1.41, 0.16], limestoneTrim),

    // Terracotta brick dwarf dado wall with dressed limestone coping sill.
    ...cylinder(cx, cy, 0.19, 0.37, 0.81, 0.8, 18, terracotta),
    ...cylinder(cx, cy, 0.365, 0.405, 0.835, 0.835, 18, limestone),
    // Recessed dark cast-iron ventilation grates around the brick dado.
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return box(
        [cx + Math.cos(a) * 0.805 - 0.045, cy + Math.sin(a) * 0.805 - 0.045, 0.24],
        [cx + Math.cos(a) * 0.805 + 0.045, cy + Math.sin(a) * 0.805 + 0.045, 0.325],
        iron,
      );
    }).flat(),

    // Lush interior tropical palms & ferns clearly visible through open arched casements & vestibule!
    ...leafCluster([cx, cy, 0.84], [0.54, 0.54, 0.42], foliage.core, foliage.core, 1231, 8),
    ...leafCluster(
      [cx - 0.24, cy + 0.26, 0.72],
      [0.28, 0.28, 0.28],
      foliage.top,
      foliage.under,
      1232,
      7,
    ),
    ...leafCluster(
      [cx + 0.26, cy + 0.24, 0.76],
      [0.28, 0.28, 0.3],
      foliage.top,
      foliage.under,
      1233,
      7,
    ),
    ...leafCluster(
      [cx + 0.3, cy - 0.18, 0.68],
      [0.26, 0.26, 0.25],
      foliage.top,
      foliage.under,
      1234,
      7,
    ),
    ...leafCluster(
      [cx - 0.28, cy - 0.2, 0.7],
      [0.26, 0.26, 0.26],
      foliage.top,
      foliage.under,
      1235,
      7,
    ),
    // Sweeping interior palm fronds fanning out visibly behind the conservatory arches.
    ...Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2 + 0.25;
      return palmFrond([cx, cy, 0.62], a, 0.68, 0.38, 0.16, 0.085, foliage.top, foliage.under);
    }).flat(),

    // Glazed drum wall: 12-bay conservatory ring (leaving 3 airy open garden ventilation arches
    // on front-left, front-right, and side so real 3D tropical palm fronds show right through!).
    ...Array.from({ length: 12 }, (_, i) => {
      const a0 = (i / 12) * Math.PI * 2;
      const a1 = ((i + 1) / 12) * Math.PI * 2;
      const aM = (a0 + a1) * 0.5;
      const rGlass = 0.755;
      const rIron = 0.785;
      const pt = (a: number, r: number, z: number): Vec3 => [
        cx + Math.cos(a) * r,
        cy + Math.sin(a) * r,
        z,
      ];
      // Leave lower-middle arched bays open at select sides so lush interior ferns peek vividly out.
      const isOpenBay = i === 1 || i === 4 || i === 10;
      const bayMesh: Mesh = [
        // Slender vertical wrought-iron mullion pier.
        ...beam(pt(a0, rIron, 0.39), pt(a0, rIron, 1.01), 0.032, iron),
        // Horizontal transom rail + arched top window header.
        ...beam(pt(a0, rIron, 0.78), pt(a1, rIron, 0.78), 0.022, verdigris),
        ...line([pt(a0, rIron, 0.84), pt(aM, rIron, 0.96), pt(a1, rIron, 0.84)], 0.02, verdigris),
      ];
      if (!isOpenBay) {
        bayMesh.push(
          ...quad(
            [pt(a0, rGlass, 0.4), pt(a1, rGlass, 0.4), pt(a1, rGlass, 0.99), pt(a0, rGlass, 0.99)],
            wallGlass,
          ),
        );
      } else {
        // Glazed fanlight transom above open casement bay!
        bayMesh.push(
          ...quad(
            [
              pt(a0, rGlass, 0.79),
              pt(a1, rGlass, 0.79),
              pt(a1, rGlass, 0.99),
              pt(a0, rGlass, 0.99),
            ],
            wallGlass,
          ),
        );
      }
      return bayMesh;
    }).flat(),

    // Molded verdigris & antique brass cornice entablature ring.
    ...cylinder(cx, cy, 0.97, 1.015, 0.815, 0.825, 18, verdigris, { capTop: false }),
    ...cylinder(cx, cy, 1.015, 1.045, 0.835, 0.81, 18, brass, { capTop: false }),

    // Smooth 18-seg ribbed Victorian Palm House glass dome.
    ...turn(
      cx,
      cy,
      [
        [1.02, 0.785, domeGlass],
        [1.18, 0.752, domeGlass],
        [1.34, 0.672, domeGlass],
        [1.48, 0.535, domeGlass],
        [1.59, 0.345, domeGlass],
        [1.645, 0.17, verdigris],
      ],
      18,
    ),
    // Horizontal dome purlin ring in verdigris iron.
    ...cylinder(cx, cy, 1.33, 1.355, 0.684, 0.676, 18, verdigris, { capTop: false }),

    // 12 slender curved wrought-iron dome ribs.
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      const pt = (r: number, z: number): Vec3 => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
      return line(
        [
          pt(0.792, 1.02),
          pt(0.76, 1.18),
          pt(0.68, 1.34),
          pt(0.543, 1.48),
          pt(0.354, 1.59),
          pt(0.175, 1.65),
        ],
        0.024,
        iron,
      );
    }).flat(),

    // Delicate glazed lantern cupola + verdigris crown + gilded brass finial spire.
    ...turn(
      cx,
      cy,
      [
        [1.635, 0.185, verdigris],
        [1.665, 0.165, iron],
        [1.775, 0.155, domeGlass],
        [1.795, 0.19, verdigris],
        [1.845, 0.095, verdigris],
        [1.88, 0.032, brass],
        [1.92, 0.052, brass],
        [1.98, 0.01, brass],
      ],
      10,
    ),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return beam(
        [cx + Math.cos(a) * 0.165, cy + Math.sin(a) * 0.165, 1.66],
        [cx + Math.cos(a) * 0.16, cy + Math.sin(a) * 0.16, 1.79],
        0.016,
        iron,
      );
    }).flat(),

    // Arched French double-door vestibule with pediment & transoms on +y face.
    ...box([0.23, 1.18, 0.2], [0.31, 1.35, 0.86], iron),
    ...box([0.69, 1.18, 0.2], [0.77, 1.35, 0.86], iron),
    ...box([0.21, 1.16, 0.84], [0.79, 1.37, 0.9], verdigris),
    // Glazed double French doors with delicate iron muntins & brass handles.
    ...box([0.31, 1.29, 0.21], [0.49, 1.33, 0.83], wallGlass),
    ...box([0.51, 1.29, 0.21], [0.69, 1.33, 0.83], wallGlass),
    ...beam([0.5, 1.335, 0.21], [0.5, 1.335, 0.84], 0.024, iron),
    ...beam([0.31, 1.335, 0.56], [0.69, 1.335, 0.56], 0.018, iron),
    ...box([0.455, 1.332, 0.46], [0.482, 1.352, 0.54], brass),
    ...box([0.518, 1.332, 0.46], [0.545, 1.352, 0.54], brass),
    // Arched glazed vestibule pediment & gilded botanical crest.
    ...polygon(
      [
        [0.21, 1.36, 0.89],
        [0.5, 1.36, 1.07],
        [0.79, 1.36, 0.89],
      ],
      domeGlass,
    ),
    ...line(
      [
        [0.21, 1.365, 0.89],
        [0.5, 1.365, 1.08],
        [0.79, 1.365, 0.89],
      ],
      0.03,
      verdigris,
    ),
    ...cylinder(0.5, 1.365, 1.06, 1.13, 0.024, 0.008, 6, brass),

    // Two lush overflowing terracotta urns flanking the vestibule entry!
    ...gardenUrn(-0.18, 1.16, 0.2, 0.185, foliage, 1251, [
      rosePetal,
      blushPetal,
      scarletPetal,
      ivoryPetal,
    ]),
    ...gardenUrn(1.18, 1.16, 0.2, 0.185, foliage, 1261, [
      lilacPetal,
      rosePetal,
      ivoryPetal,
      blushPetal,
    ]),
  ];

  return clampXY(out, 2, 2);
}

// ---------------------------------------------------------------------------
// 3. Glazed Mullion Wall (`glasshouse-row-wall`, edgeWall, height 3 -> z_level 0..2.8)
// ---------------------------------------------------------------------------
function glassWall(): Mesh {
  const foliage = makeFoliage(0.15, 1.75, 1301, {
    canopyR: 0.72,
    freq: 19.5,
    fringe: 0.4,
    shadeShift: 0.08,
  });
  const paneGlass = makeConservatoryGlass({
    zMin: 0.55,
    zMax: 2.55,
    interiorGreens: true,
    fallback: 'glass',
    seed: 1311,
  });

  const out: Mesh = [
    // Dressed limestone footing, terracotta brick dwarf dado wall, and stone sill coping.
    ...box([0.355, -0.48, 0], [0.482, 0.48, 0.065], limestone),
    ...box([0.368, -0.475, 0.065], [0.472, 0.475, 0.235], terracotta),
    ...box([0.348, -0.484, 0.235], [0.486, 0.484, 0.285], limestone),

    // Smooth reflective greenhouse glass panes recessed cleanly inside iron frame.
    ...box([0.398, -0.445, 0.28], [0.44, 0.445, 1.01], paneGlass),

    // Horizontal iron transom rail & ornate top cornice beam.
    ...edge(-0.475, 0.475, 0.725, 0.76, iron),
    ...edge(-0.482, 0.482, 0.99, 1.045, iron),
    ...box([0.37, -0.484, 1.042], [0.484, 0.484, 1.068], verdigris),
  ];

  // 5 slender wrought-iron mullions with molded bases, brass finials, and scrolled verdigris brackets.
  const posts = [-0.445, -0.222, 0, 0.222, 0.445];
  for (const y of posts) {
    out.push(
      ...cylinder(0.422, y, 0.275, 1.05, 0.028, 0.024, 8, iron),
      ...cylinder(0.422, y, 1.05, 1.135, 0.024, 0.008, 7, brass),
      ...cylinder(0.422, y, 1.085, 1.105, 0.032, 0.032, 7, brass),
    );
  }

  // Victorian Gothic arched diamond-tracery transom lights & lower window muntins in all 4 bays.
  for (const y of [-0.334, -0.111, 0.111, 0.334]) {
    out.push(
      // Lower slender vertical muntin bar.
      ...beam([0.442, y, 0.285], [0.442, y, 0.735], 0.014, iron),
      // Upper pointed Gothic arch + diamond tracery in verdigris bronze.
      ...line(
        [
          [0.444, y - 0.095, 0.75],
          [0.444, y - 0.072, 0.89],
          [0.444, y, 0.975],
          [0.444, y + 0.072, 0.89],
          [0.444, y + 0.095, 0.75],
        ],
        0.017,
        verdigris,
      ),
      ...line(
        [
          [0.444, y - 0.068, 0.855],
          [0.444, y, 0.945],
          [0.444, y + 0.068, 0.855],
          [0.444, y, 0.765],
          [0.444, y - 0.068, 0.855],
        ],
        0.014,
        verdigris,
      ),
      // Scrolled cornice bracket under the top rail.
      ...line(
        [
          [0.452, y - 0.065, 0.985],
          [0.474, y - 0.025, 1.015],
          [0.474, y + 0.025, 1.015],
          [0.452, y + 0.065, 0.985],
        ],
        0.015,
        verdigris,
      ),
    );
  }

  // Lush trailing botanical ivy climbing asymmetrically along the stone coping and end mullions!
  const ivyPuffs: readonly [Vec3, Vec3][] = [
    [
      [0.44, -0.36, 0.31],
      [0.065, 0.12, 0.085],
    ],
    [
      [0.445, -0.22, 0.29],
      [0.06, 0.11, 0.075],
    ],
    [
      [0.44, -0.39, 0.46],
      [0.058, 0.085, 0.11],
    ],
    [
      [0.445, -0.41, 0.62],
      [0.052, 0.075, 0.095],
    ],
    [
      [0.445, 0.08, 0.28],
      [0.058, 0.11, 0.07],
    ],
    [
      [0.44, 0.32, 0.31],
      [0.062, 0.12, 0.085],
    ],
    [
      [0.445, 0.4, 0.47],
      [0.055, 0.078, 0.1],
    ],
  ];
  ivyPuffs.forEach(([pos, rad], i) => {
    out.push(...leafCluster(pos, rad, foliage.top, foliage.under, 1330 + i, 6));
  });
  out.push(
    ...rosetteBloom(0.47, -0.34, 0.36, 0.036, blushPetal, stamenGold, 0.45, 0, 0.3),
    ...rosetteBloom(0.47, -0.4, 0.56, 0.032, rosePetal, stamenGold, 0.45, 0, 1.4),
    ...rosetteBloom(0.47, 0.34, 0.35, 0.034, blushPetal, stamenGold, 0.45, 0, 2.2),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4. Greenhouse Barrel Roof (`glasshouse-row-roof`, roof, height 2 -> z_level 0..1.8)
// ---------------------------------------------------------------------------
function vault(): Mesh {
  const rx = 0.455;
  const ry = 0.465;
  const springZ = 0.12;
  const rise = 0.59;
  const bays = 5;
  const archSegs = 12;

  const vaultGlass = makeConservatoryGlass({
    zMin: 0.25,
    zMax: 1.65,
    interiorGreens: true,
    fallback: 'glass',
    seed: 1409,
  });

  const profile = (y: number, rOff = 0): Vec3[] =>
    Array.from({ length: archSegs + 1 }, (_, i) => {
      const a = (i * Math.PI) / archSegs;
      return [-Math.cos(a) * (rx + rOff), y, springZ + Math.sin(a) * (rise + rOff)];
    });
  const stations = Array.from({ length: bays + 1 }, (_, i) => -ry + (i * 2 * ry) / bays);

  const out: Mesh = [
    // Molded cast-iron eave gutters / wall plates along x = ±0.455.
    ...box([-0.482, -0.478, 0.03], [-0.422, 0.478, 0.135], iron),
    ...box([0.422, -0.478, 0.03], [0.482, 0.478, 0.135], iron),
    ...box([-0.486, -0.48, 0.118], [-0.418, 0.48, 0.145], verdigris),
    ...box([0.418, -0.48, 0.118], [0.486, 0.48, 0.145], verdigris),
  ];

  // Smooth curved Victorian barrel-vault glass panes + arched cast-iron structural ribs.
  for (const y of stations) {
    out.push(...line(profile(y, 0.008), 0.026, iron));
  }
  for (let i = 1; i < stations.length; i++) {
    const front = profile(stations[i]!);
    const back = profile(stations[i - 1]!);
    for (let j = 0; j < archSegs; j++) {
      out.push(...quad([front[j]!, front[j + 1]!, back[j + 1]!, back[j]!], vaultGlass));
    }
  }

  // 5 longitudinal verdigris purlins running cleanly across the vault bays.
  for (const j of [2, 4, 6, 8, 10]) {
    const a = (j * Math.PI) / archSegs;
    const px = -Math.cos(a) * (rx + 0.006);
    const pz = springZ + Math.sin(a) * (rise + 0.006);
    out.push(...beam([px, -ry, pz], [px, ry, pz], j === 6 ? 0.032 : 0.017, verdigris));
  }

  // Ornate verdigris ridge cresting filigree + tiny brass finials along the crown.
  const ridgeZ = springZ + rise;
  out.push(...beam([0, -ry, ridgeZ + 0.045], [0, ry, ridgeZ + 0.045], 0.016, verdigris));
  for (let i = 0; i < 5; i++) {
    const y0 = -0.44 + i * 0.22;
    const y1 = y0 + 0.22;
    const ym = (y0 + y1) * 0.5;
    out.push(
      ...line(
        [
          [0, y0, ridgeZ + 0.012],
          [0, ym, ridgeZ + 0.095],
          [0, y1, ridgeZ + 0.012],
        ],
        0.014,
        verdigris,
      ),
      ...cylinder(0, y0, ridgeZ + 0.035, ridgeZ + 0.115, 0.014, 0.005, 6, brass),
    );
  }
  out.push(...cylinder(0, 0.44, ridgeZ + 0.035, ridgeZ + 0.115, 0.014, 0.005, 6, brass));

  // End-arch glazed gables & radial fanlight muntins at y = -ry and y = +ry.
  for (const endY of [-ry, ry] as const) {
    const endArch = profile(endY);
    const hub: Vec3 = [0, endY, springZ + 0.02];
    for (let j = 0; j < archSegs; j++) {
      out.push({ v: [hub, endArch[j]!, endArch[j + 1]!], material: vaultGlass });
    }
    out.push(...beam([-rx, endY, springZ + 0.02], [rx, endY, springZ + 0.02], 0.026, iron));
    for (const j of [2, 4, 6, 8, 10]) {
      out.push(...beam(hub, endArch[j]!, 0.014, verdigris));
    }
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. Verdigris Gazebo (`glasshouse-row-gazebo`, 2x1, height 5 -> z_level 0..4.8)
// ---------------------------------------------------------------------------
function gazebo(): Mesh {
  const cx = 0.5;
  const foliage = makeFoliage(0.55, 3.2, 1501, { canopyR: 1.25, freq: 18.5, fringe: 0.42 });

  const out: Mesh = [
    // Stepped dressed limestone & terracotta base with decorative inlaid stone floor mosaic!
    ...dressedPlinth(cx, 0, 0.96, 0.45, 0.2),
    // Inlaid diamond floor mosaic on top of courtyard deck.
    ...polygon(
      [
        [cx, 0.26, 0.21],
        [cx + 0.56, 0, 0.21],
        [cx, -0.26, 0.21],
        [cx - 0.56, 0, 0.21],
      ],
      terracotta,
    ),
    ...polygon(
      [
        [cx, 0.17, 0.214],
        [cx + 0.36, 0, 0.214],
        [cx, -0.17, 0.214],
        [cx - 0.36, 0, 0.214],
      ],
      limestone,
    ),
    // Welcoming front entry steps on +y face.
    ...box([0.16, 0.39, 0], [0.84, 0.475, 0.09], limestone),
    ...box([0.21, 0.35, 0.09], [0.79, 0.445, 0.17], limestoneTrim),
  ];

  // 6 slender fluted wrought-iron columns with stone plinths, brass collars & scrolled verdigris capitals.
  const colXs = [-0.3, 0.5, 1.3];
  const colYs = [-0.33, 0.33];
  for (const x of colXs) {
    for (const y of colYs) {
      out.push(
        ...box([x - 0.055, y - 0.055, 0.19], [x + 0.055, y + 0.055, 0.27], limestone),
        ...cylinder(x, y, 0.265, 1.16, 0.036, 0.028, 10, iron),
        ...cylinder(x, y, 0.265, 0.31, 0.044, 0.038, 10, verdigris),
        ...cylinder(x, y, 1.09, 1.13, 0.044, 0.044, 10, brass),
        ...cylinder(x, y, 1.13, 1.175, 0.034, 0.054, 10, verdigris),
        // Scrolled verdigris capital brackets reaching into the eaves.
        ...line(
          [
            [x, y, 0.92],
            [x + 0.085, y, 1.05],
            [x + 0.12, y, 1.145],
          ],
          0.017,
          verdigris,
        ),
        ...line(
          [
            [x, y, 0.92],
            [x - 0.085, y, 1.05],
            [x - 0.12, y, 1.145],
          ],
          0.017,
          verdigris,
        ),
      );
    }
  }

  // Delicate wrought-iron Victorian balustrades / side railings (open at front center entrance!).
  const addRailing = (a: Vec3, b: Vec3, pickets: number): void => {
    out.push(
      ...beam([a[0], a[1], 0.26], [b[0], b[1], 0.26], 0.02, iron),
      ...beam([a[0], a[1], 0.52], [b[0], b[1], 0.52], 0.024, verdigris),
    );
    for (let i = 1; i < pickets; i++) {
      const t = i / pickets;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      out.push(...beam([px, py, 0.26], [px, py, 0.52], 0.013, iron));
    }
  };
  addRailing([-0.3, -0.33, 0], [-0.3, 0.33, 0], 5);
  addRailing([1.3, -0.33, 0], [1.3, 0.33, 0], 5);
  addRailing([-0.3, -0.33, 0], [0.5, -0.33, 0], 6);
  addRailing([0.5, -0.33, 0], [1.3, -0.33, 0], 6);

  // Molded cornice beam & scalloped eave valance tucked cleanly beneath the copper cupola eaves.
  out.push(
    ...beam([-0.33, -0.35, 1.16], [1.33, -0.35, 1.16], 0.044, iron),
    ...beam([-0.33, 0.35, 1.16], [1.33, 0.35, 1.16], 0.044, iron),
    ...beam([-0.33, -0.35, 1.16], [-0.33, 0.35, 1.16], 0.044, iron),
    ...beam([1.33, -0.35, 1.16], [1.33, 0.35, 1.16], 0.044, iron),
    ...beam([-0.35, 0.365, 1.135], [1.35, 0.365, 1.135], 0.025, brass),
    ...beam([-0.35, -0.365, 1.135], [1.35, -0.365, 1.135], 0.025, brass),
  );

  // Curved ogee standing-seam verdigris copper cupola roof (chamfered 2x1 octagonal ring stations!).
  const octRing = (rx: number, ry: number, z: number): Vec3[] => {
    const chX = rx * 0.72;
    const chY = ry * 0.62;
    return [
      [cx - chX, -ry, z],
      [cx + chX, -ry, z],
      [cx + rx, -chY, z],
      [cx + rx, chY, z],
      [cx + chX, ry, z],
      [cx - chX, ry, z],
      [cx - rx, chY, z],
      [cx - rx, -chY, z],
      [cx - chX, -ry, z],
    ];
  };
  const roofStations: readonly [number, number, number][] = [
    [0.96, 0.45, 1.165],
    [0.86, 0.4, 1.29],
    [0.74, 0.35, 1.43],
    [0.54, 0.25, 1.59],
    [0.34, 0.14, 1.71],
    [0.18, 0.07, 1.78],
  ];
  for (let i = 0; i + 1 < roofStations.length; i++) {
    const [rx0, ry0, z0] = roofStations[i]!;
    const [rx1, ry1, z1] = roofStations[i + 1]!;
    out.push(...loft(octRing(rx0, ry0, z0), octRing(rx1, ry1, z1), verdigrisRoof));
  }
  const crown = octRing(0.18, 0.07, 1.78).slice(0, 8);
  out.push(...polygon(crown, verdigris));

  // Gilded antique brass standing-seam hip ribs tracing the ogee roof corners!
  for (let corner = 0; corner < 8; corner++) {
    const ribPts = roofStations.map(([rx, ry, z]) => {
      const p = octRing(rx + 0.008, ry + 0.008, z + 0.005)[corner]!;
      return p;
    });
    out.push(...line(ribPts, 0.02, brass));
  }

  // Ornate brass cupola ridge cresting & turned spire finial.
  out.push(
    ...box([cx - 0.18, -0.055, 1.77], [cx + 0.18, 0.055, 1.825], brass),
    ...turn(
      cx,
      0,
      [
        [1.815, 0.068, verdigris],
        [1.855, 0.042, brass],
        [1.905, 0.062, brass],
        [1.96, 0.026, brass],
        [2.02, 0.008, brass],
      ],
      10,
    ),
  );

  // Lush climbing botanical vines & roses spiraling up the 4 corner columns!
  const corners: readonly [number, number][] = [
    [-0.3, 0.33],
    [1.3, 0.33],
    [-0.3, -0.33],
    [1.3, -0.33],
  ];
  corners.forEach(([x, y], idx) => {
    const dirX = x < cx ? -1 : 1;
    const dirY = y < 0 ? -1 : 1;
    out.push(
      ...line(
        [
          [x + dirX * 0.04, y + dirY * 0.03, 0.24],
          [x - dirX * 0.03, y + dirY * 0.05, 0.54],
          [x + dirX * 0.05, y - dirY * 0.03, 0.86],
          [x + dirX * 0.02, y + dirY * 0.04, 1.15],
        ],
        0.018,
        foliage.core,
      ),
      ...leafCluster(
        [x + dirX * 0.03, y + dirY * 0.04, 0.44],
        [0.09, 0.085, 0.14],
        foliage.top,
        foliage.under,
        1520 + idx * 5,
        6,
      ),
      ...leafCluster(
        [x - dirX * 0.02, y + dirY * 0.04, 0.78],
        [0.095, 0.09, 0.15],
        foliage.top,
        foliage.under,
        1521 + idx * 5,
        6,
      ),
      ...leafCluster(
        [x + dirX * 0.04, y + dirY * 0.03, 1.1],
        [0.11, 0.095, 0.12],
        foliage.top,
        foliage.under,
        1522 + idx * 5,
        6,
      ),
      ...rosetteBloom(
        x + dirX * 0.075,
        y + dirY * 0.06,
        0.52 + (idx % 2) * 0.12,
        0.048,
        idx % 2 === 0 ? rosePetal : blushPetal,
        stamenGold,
        dirX * 0.35,
        dirY * 0.35,
        idx,
      ),
      ...rosetteBloom(
        x + dirX * 0.06,
        y + dirY * 0.075,
        0.96,
        0.05,
        idx % 2 === 0 ? blushPetal : rosePetal,
        stamenGold,
        dirX * 0.3,
        dirY * 0.35,
        idx + 1.2,
      ),
    );
  });

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 6. Bloomglass Flower Pyramid (`glasshouse-row-pyramid`, 1x1, height 4 -> z_level 0..3.8)
// ---------------------------------------------------------------------------
function pyramid(): Mesh {
  const foliage = makeFoliage(0.55, 3.25, 1601, { canopyR: 0.46, freq: 20.0, fringe: 0.42 });
  const orbGlass = makeConservatoryGlass({
    zMin: 2.85,
    zMax: 3.65,
    interiorGreens: false,
    fallback: 'foam',
    seed: 1613,
  });

  const out: Mesh = [
    // Molded octagonal limestone & terracotta stepped plinth + front brass botanical crest (+y asymmetry!).
    ...cylinder(0, 0, 0, 0.085, 0.46, 0.45, 8, limestone, { phase: Math.PI / 8 }),
    ...cylinder(0, 0, 0.085, 0.165, 0.425, 0.415, 8, terracotta, { phase: Math.PI / 8 }),
    ...cylinder(0, 0, 0.165, 0.21, 0.44, 0.435, 8, limestone, { phase: Math.PI / 8 }),
    ...box([-0.075, 0.39, 0.07], [0.075, 0.445, 0.175], brass),
    ...box([-0.048, 0.428, 0.095], [0.048, 0.454, 0.152], verdigris),
  ];

  // 4 concentric scalloped terracotta planters with stone lips, overflowing leafCluster cushions,
  // and abundant sculpted multi-petal scarlet, lilac, rose & ivory-gold blossoms!
  const tiers: readonly {
    r: number;
    z: number;
    puffs: number;
    blooms: number;
    colors: readonly Material[];
  }[] = [
    { r: 0.375, z: 0.2, puffs: 7, blooms: 10, colors: [scarletPetal, rosePetal, blushPetal] },
    { r: 0.295, z: 0.465, puffs: 6, blooms: 8, colors: [lilacPetal, blushPetal, rosePetal] },
    { r: 0.215, z: 0.725, puffs: 5, blooms: 7, colors: [rosePetal, ivoryPetal, lilacPetal] },
    { r: 0.135, z: 0.98, puffs: 4, blooms: 5, colors: [ivoryPetal, scarletPetal, blushPetal] },
  ];

  tiers.forEach((tier, level) => {
    const { r, z } = tier;
    out.push(
      // Scalloped terracotta planter body + dressed limestone coping lip + dark potting loam.
      ...turn(
        0,
        0,
        [
          [z, r * 0.9, terracottaDeep],
          [z + 0.16, r * 0.99, terracotta],
          [z + 0.195, r * 1.055, limestone],
          [z + 0.225, r * 1.045, limestone],
          [z + 0.232, r * 0.94, soil],
        ],
        14,
      ),
      // Inner deep foliage core cushioning the planter bed.
      ...leafCluster(
        [0, 0, z + 0.25],
        [r * 0.88, r * 0.88, 0.095],
        foliage.core,
        foliage.core,
        1620 + level,
        7,
      ),
    );

    // Overflowing dense leafCluster cushions spilling lushly over EVERY tier lip!
    for (let i = 0; i < tier.puffs; i++) {
      const a = (i / tier.puffs) * Math.PI * 2 + level * 0.55;
      const pr = 0.088 - level * 0.009;
      out.push(
        ...leafCluster(
          [Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84, z + 0.265 + (i % 2) * 0.022],
          [pr * 1.12, pr * 1.12, pr * 0.92],
          foliage.top,
          foliage.under,
          1640 + level * 11 + i,
          6,
        ),
      );
    }

    // Abundant sculpted multi-petal blossoms tilted outward along the floral pyramid slope.
    for (let i = 0; i < tier.blooms; i++) {
      const a = (i / tier.blooms) * Math.PI * 2 + level * 0.42 + (i % 2) * 0.11;
      const dist = r * (0.86 + (i % 2) * 0.1);
      const bMat = tier.colors[(i + level) % tier.colors.length]!;
      const size = 0.056 - level * 0.005 + (i % 2) * 0.007;
      out.push(
        ...rosetteBloom(
          Math.cos(a) * dist,
          Math.sin(a) * dist,
          z + 0.295 + (i % 3) * 0.024,
          size,
          bMat,
          stamenGold,
          Math.cos(a) * 0.36,
          Math.sin(a) * 0.36,
          a + level,
        ),
      );
    }
  });

  // Miniature Victorian conservatory glass orb & turned antique brass finial crowning the pyramid!
  out.push(
    ...turn(
      0,
      0,
      [
        [1.21, 0.068, verdigris],
        [1.255, 0.044, brass],
        [1.305, 0.086, orbGlass],
        [1.365, 0.092, orbGlass],
        [1.415, 0.066, orbGlass],
        [1.445, 0.036, verdigris],
        [1.485, 0.024, brass],
        [1.56, 0.008, brass],
      ],
      12,
    ),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 7. Evening Conservatory Lamp (`glasshouse-row-lamp`, 1x1, height 3 -> z_level 0..2.8)
// ---------------------------------------------------------------------------
function lamp(): Mesh {
  const foliage = makeFoliage(0.28, 1.85, 1701, { canopyR: 0.34, freq: 20.5, fringe: 0.4 });

  const out: Mesh = [
    // Stepped octagonal dressed limestone footing + fluted cast-iron acanthus plinth + tapered shaft.
    ...cylinder(0, 0, 0, 0.07, 0.215, 0.205, 8, limestone, { phase: Math.PI / 8 }),
    ...cylinder(0, 0, 0.07, 0.11, 0.185, 0.175, 8, limestoneTrim, { phase: Math.PI / 8 }),
    ...turn(
      0,
      0,
      [
        [0.105, 0.158, iron],
        [0.175, 0.132, iron],
        [0.245, 0.102, verdigris],
        [0.315, 0.064, iron],
        [0.35, 0.072, brass],
        [0.375, 0.046, iron],
        [0.64, 0.038, iron],
        [0.665, 0.052, brass],
        [0.69, 0.035, iron],
        [0.92, 0.03, iron],
        [0.955, 0.076, brass],
        [0.985, 0.095, verdigris],
      ],
      12,
    ),
  ];

  // Sculpted vertical acanthus ribs clasping the cast-iron plinth.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    out.push(
      ...line(
        [
          [Math.cos(a) * 0.155, Math.sin(a) * 0.155, 0.11],
          [Math.cos(a) * 0.128, Math.sin(a) * 0.128, 0.21],
          [Math.cos(a) * 0.074, Math.sin(a) * 0.074, 0.31],
        ],
        0.022,
        verdigris,
      ),
    );
  }

  // Climbing botanical ivy sprig winding asymmetrically up the column (organic charm + 90° asymmetry!).
  out.push(
    ...line(
      [
        [0.14, 0.08, 0.1],
        [0.09, 0.08, 0.28],
        [0.01, 0.06, 0.48],
        [-0.055, 0.02, 0.68],
        [-0.02, -0.045, 0.84],
      ],
      0.014,
      foliage.core,
    ),
    ...leafCluster([0.12, 0.08, 0.18], [0.065, 0.065, 0.075], foliage.top, foliage.under, 1711, 6),
    ...leafCluster([0.055, 0.075, 0.38], [0.06, 0.058, 0.07], foliage.top, foliage.under, 1712, 6),
    ...leafCluster(
      [-0.045, 0.045, 0.58],
      [0.055, 0.055, 0.068],
      foliage.top,
      foliage.under,
      1713,
      6,
    ),
    ...leafCluster([-0.04, -0.045, 0.77], [0.05, 0.05, 0.062], foliage.top, foliage.under, 1714, 6),
    ...rosetteBloom(0.145, 0.095, 0.22, 0.032, rosePetal, stamenGold, 0.35, 0.25, 0.4),
    ...rosetteBloom(-0.065, 0.06, 0.61, 0.028, blushPetal, stamenGold, -0.35, 0.25, 1.8),
  );

  // Graceful S-scroll verdigris brackets along X axis supporting the hexagonal lantern gallery!
  for (const s of [-1, 1] as const) {
    out.push(
      ...line(
        [
          [s * 0.032, 0, 0.72],
          [s * 0.135, 0, 0.81],
          [s * 0.165, 0, 0.91],
          [s * 0.125, 0, 0.98],
          [s * 0.078, 0, 0.97],
        ],
        0.019,
        verdigris,
      ),
      ...line(
        [
          [s * 0.034, 0, 0.84],
          [s * 0.105, 0, 0.86],
          [s * 0.12, 0, 0.93],
        ],
        0.014,
        brass,
      ),
    );
  }

  // Beveled hexagonal Victorian conservatory glass lantern with warm glowing amber-gold core!
  out.push(
    ...turn(
      0,
      0,
      [
        [0.975, 0.088, iron],
        [1.01, 0.1, brass],
        [1.195, 0.138, lanternGlow],
        [1.215, 0.165, iron],
        [1.255, 0.132, verdigris],
        [1.305, 0.068, copper],
        [1.34, 0.028, brass],
        [1.375, 0.038, brass],
        [1.43, 0.008, brass],
      ],
      6,
    ),
  );
  // 6 crisp dark wrought-iron corner mullions framing the beveled lantern glass.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    out.push(
      ...beam(
        [Math.cos(a) * 0.102, Math.sin(a) * 0.102, 1.0],
        [Math.cos(a) * 0.144, Math.sin(a) * 0.144, 1.21],
        0.017,
        iron,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 8. Fernlight Glasshouse Arch (`glasshouse-row-arch`, 2x1 passThrough, height 5 -> z_level 0..4.8)
// ---------------------------------------------------------------------------
function glassArch(): Mesh {
  const cx = 0.5;
  const springZ = 1.12;
  const foliage = makeFoliage(0.75, 4.4, 1801, { canopyR: 1.25, freq: 18.5, fringe: 0.42 });
  const fanGlass = makeConservatoryGlass({
    zMin: 2.5,
    zMax: 4.55,
    interiorGreens: false,
    fallback: 'foam',
    seed: 1811,
  });

  const out: Mesh = [];

  // Twin dressed limestone & terracotta pedestals with miniature planted urns + paired iron columns.
  for (const x of [-0.32, 1.32] as const) {
    const inward = x < cx ? 1 : -1;
    out.push(
      ...dressedPlinth(x, 0, 0.165, 0.34, 0.22),
      ...box([x - 0.13, -0.26, 0.22], [x + 0.13, 0.26, 0.37], terracotta),
      ...box([x - 0.155, -0.29, 0.37], [x + 0.155, 0.29, 0.42], limestone),
      // Miniature planted terracotta urn on front (+y) cheek of each pedestal!
      ...gardenUrn(x, 0.29, 0.22, 0.1, foliage, x < cx ? 1821 : 1831, [
        rosePetal,
        blushPetal,
        ivoryPetal,
      ]),
    );
    // Paired slender wrought-iron columns with antique brass capitals & verdigris filigree between them.
    for (const y of [-0.145, 0.145] as const) {
      out.push(
        ...cylinder(x, y, 0.41, 1.12, 0.044, 0.036, 10, iron),
        ...cylinder(x, y, 0.41, 0.46, 0.056, 0.048, 10, verdigris),
        ...cylinder(x, y, 1.07, 1.13, 0.055, 0.062, 10, brass),
      );
    }
    // Delicate diamond wrought-iron filigree panel linking the paired columns.
    for (const zBase of [0.52, 0.72, 0.92]) {
      out.push(
        ...line(
          [
            [x, -0.12, zBase],
            [x, 0, zBase + 0.09],
            [x, 0.12, zBase],
            [x, 0, zBase - 0.09],
            [x, -0.12, zBase],
          ],
          0.015,
          verdigris,
        ),
      );
    }
    // Molded impost entablature block atop each column pair.
    out.push(
      ...box([x - 0.125, -0.21, 1.12], [x + 0.125, 0.21, 1.18], verdigris),
      ...box([x - 0.135, -0.22, 1.175], [x + 0.135, 0.22, 1.205], brass),
    );
    // Trailing botanical ivy & fern garlands climbing the inner piers and draping the arch haunches!
    out.push(
      ...leafCluster(
        [x + inward * 0.06, 0.12, 0.66],
        [0.085, 0.095, 0.15],
        foliage.top,
        foliage.under,
        1840 + (x < cx ? 0 : 10),
        6,
      ),
      ...leafCluster(
        [x + inward * 0.07, -0.06, 0.96],
        [0.095, 0.11, 0.14],
        foliage.top,
        foliage.under,
        1841 + (x < cx ? 0 : 10),
        6,
      ),
      ...leafCluster(
        [x + inward * 0.16, 0.08, 1.38],
        [0.11, 0.1, 0.12],
        foliage.top,
        foliage.under,
        1842 + (x < cx ? 0 : 10),
        6,
      ),
      ...rosetteBloom(
        x + inward * 0.11,
        0.15,
        0.98,
        0.044,
        blushPetal,
        stamenGold,
        inward * 0.3,
        0.3,
        x,
      ),
      ...rosetteBloom(
        x + inward * 0.18,
        0.14,
        1.4,
        0.046,
        rosePetal,
        stamenGold,
        inward * 0.25,
        0.35,
        x + 1,
      ),
    );
  }

  // Sweeping glazed radial fanlight arch (16 smooth segments) with curved iron muntins & verdigris scrollwork!
  const archSegs = 16;
  const rInner = 0.7;
  const rOuter = 0.89;
  const rCrest = 0.95;
  const arcPt = (a: number, r: number, y: number): Vec3 => [
    cx + Math.cos(a) * r,
    y,
    springZ + Math.sin(a) * r,
  ];

  const innerFront: Vec3[] = [];
  const innerBack: Vec3[] = [];
  const outerFront: Vec3[] = [];
  const outerBack: Vec3[] = [];
  for (let i = 0; i <= archSegs; i++) {
    const a = (i / archSegs) * Math.PI;
    innerFront.push(arcPt(a, rInner, 0.125));
    innerBack.push(arcPt(a, rInner, -0.125));
    outerFront.push(arcPt(a, rOuter, 0.08));
    outerBack.push(arcPt(a, rOuter, -0.08));
  }
  // Curved dark iron inner soffit arch & outer extrados band.
  out.push(
    ...loft(innerFront, innerBack, iron),
    ...line(innerFront, 0.036, iron),
    ...line(innerBack, 0.036, iron),
    ...line(outerFront, 0.034, iron),
    ...line(outerBack, 0.034, iron),
    ...loft(outerFront, outerBack, verdigris),
  );
  // Smooth translucent radial fanlight glass crescent (front & back faces).
  for (let i = 0; i < archSegs; i++) {
    const a0 = (i / archSegs) * Math.PI;
    const a1 = ((i + 1) / archSegs) * Math.PI;
    out.push(
      ...quad(
        [
          arcPt(a0, rInner, 0.045),
          arcPt(a1, rInner, 0.045),
          arcPt(a1, rOuter, 0.045),
          arcPt(a0, rOuter, 0.045),
        ],
        fanGlass,
      ),
      ...quad(
        [
          arcPt(a0, rInner, -0.045),
          arcPt(a0, rOuter, -0.045),
          arcPt(a1, rOuter, -0.045),
          arcPt(a1, rInner, -0.045),
        ],
        fanGlass,
      ),
    );
  }
  // 9 crisp radial iron muntin spokes + mid concentric fanlight ring + verdigris scrollwork cresting!
  for (let i = 1; i < archSegs; i += 2) {
    const a = (i / archSegs) * Math.PI;
    out.push(
      ...beam(arcPt(a, rInner, 0.055), arcPt(a, rOuter, 0.055), 0.017, iron),
      ...beam(arcPt(a, rInner, -0.055), arcPt(a, rOuter, -0.055), 0.017, iron),
    );
  }
  const midRingF = Array.from({ length: archSegs + 1 }, (_, i) =>
    arcPt((i / archSegs) * Math.PI, (rInner + rOuter) * 0.5, 0.058),
  );
  const midRingB = Array.from({ length: archSegs + 1 }, (_, i) =>
    arcPt((i / archSegs) * Math.PI, (rInner + rOuter) * 0.5, -0.058),
  );
  out.push(...line(midRingF, 0.016, verdigris), ...line(midRingB, 0.016, verdigris));

  // Delicate scalloped verdigris scrollwork cresting along the top arch rim.
  for (let i = 1; i < archSegs - 1; i += 2) {
    const a0 = (i / archSegs) * Math.PI;
    const aM = ((i + 0.5) / archSegs) * Math.PI;
    const a1 = ((i + 1) / archSegs) * Math.PI;
    out.push(
      ...line([arcPt(a0, rOuter, 0), arcPt(aM, rCrest, 0), arcPt(a1, rOuter, 0)], 0.018, verdigris),
    );
  }

  // Gilded antique brass botanical keystone medallion crowning the arch apex!
  out.push(
    ...box(
      [cx - 0.085, -0.095, springZ + rInner - 0.02],
      [cx + 0.085, 0.095, springZ + rOuter + 0.075],
      brass,
    ),
    ...rosetteBloom(
      cx,
      0.1,
      springZ + (rInner + rOuter) * 0.52,
      0.068,
      brass,
      verdigris,
      0,
      0.9,
      0.2,
    ),
    ...cylinder(cx, 0, springZ + rOuter + 0.06, springZ + rOuter + 0.19, 0.032, 0.008, 8, brass),
  );

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 9. Ribbon Topiary Wall (`glasshouse-row-hedge`, edgeWall, height 2 -> z_level 0..1.8)
// ---------------------------------------------------------------------------
function hedge(): Mesh {
  const foliage = makeFoliage(0.26, 1.78, 1901, {
    canopyR: 0.68,
    freq: 21.0,
    fringe: 0.36,
    shadeShift: 0.08,
    tone: 'boxwood',
  });

  const out: Mesh = [
    // Low weathered terracotta brick garden curb with dressed limestone coping & end piers.
    ...box([0.27, -0.482, 0], [0.484, 0.482, 0.132], terracotta),
    ...box([0.252, -0.488, 0.13], [0.488, 0.488, 0.175], limestone),
    ...box([0.248, -0.488, 0], [0.488, -0.41, 0.195], limestoneTrim),
    ...box([0.248, 0.41, 0], [0.488, 0.488, 0.195], limestoneTrim),
  ];

  // ZERO flat green box! Dense organically sculpted boxwood hedge built ENTIRELY from overlapping
  // leafCluster volumes (dark shadowed interior cores + lush undulating outer & crest foliage!).
  const coreYs = [-0.34, -0.17, 0, 0.17, 0.34];
  coreYs.forEach((y, i) => {
    out.push(
      ...leafCluster([0.37, y, 0.36], [0.115, 0.135, 0.2], foliage.core, foliage.core, 1910 + i, 7),
    );
  });

  // Lower & mid lush overlapping boxwood body clusters along the entire edge wall.
  const bodySpecs: readonly [number, number, number, number, number, number][] = [
    [0.375, -0.39, 0.28, 0.11, 0.105, 0.13],
    [0.365, -0.25, 0.31, 0.115, 0.12, 0.145],
    [0.38, -0.11, 0.29, 0.11, 0.12, 0.135],
    [0.368, 0.04, 0.31, 0.115, 0.12, 0.145],
    [0.38, 0.19, 0.29, 0.11, 0.12, 0.135],
    [0.37, 0.35, 0.3, 0.11, 0.115, 0.14],
    [0.372, -0.36, 0.48, 0.11, 0.115, 0.145],
    [0.368, -0.18, 0.5, 0.115, 0.12, 0.15],
    [0.376, 0.0, 0.49, 0.115, 0.12, 0.15],
    [0.368, 0.18, 0.5, 0.115, 0.12, 0.15],
    [0.374, 0.36, 0.48, 0.11, 0.115, 0.145],
  ];
  bodySpecs.forEach(([x, y, z, rx, ry, rz], i) => {
    out.push(...leafCluster([x, y, z], [rx, ry, rz], foliage.top, foliage.under, 1920 + i, 7));
  });

  // 4 undulating sculpted topiary domes crowning the ribbon hedge!
  const domes: readonly [number, number, number][] = [
    [-0.335, 0.65, 0.145],
    [-0.112, 0.71, 0.16],
    [0.112, 0.65, 0.145],
    [0.335, 0.71, 0.16],
  ];
  domes.forEach(([y, z, rz], i) => {
    out.push(
      ...leafCluster([0.372, y, z], [0.112, 0.13, rz], foliage.top, foliage.under, 1950 + i, 8),
    );
  });

  // Dainty sculpted pink & ivory-cream rose blooms nestled across the topiary hedge!
  const blooms: readonly [number, number, number, Material, number][] = [
    [0.468, -0.34, 0.58, rosePetal, 0.042],
    [0.465, -0.22, 0.39, ivoryPetal, 0.038],
    [0.468, -0.11, 0.67, blushPetal, 0.044],
    [0.465, 0.02, 0.46, rosePetal, 0.04],
    [0.468, 0.12, 0.59, ivoryPetal, 0.042],
    [0.465, 0.24, 0.38, blushPetal, 0.038],
    [0.468, 0.34, 0.67, rosePetal, 0.044],
    [0.275, -0.26, 0.52, blushPetal, 0.04],
    [0.275, 0.06, 0.54, rosePetal, 0.04],
    [0.275, 0.32, 0.58, ivoryPetal, 0.04],
  ];
  blooms.forEach(([x, y, z, mat, sz], i) => {
    const dir = x > 0.37 ? 0.42 : -0.42;
    out.push(...rosetteBloom(x, y, z, sz, mat, stamenGold, dir, 0, i * 0.9));
  });

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 10. Lilybell Fountain (`glasshouse-row-fountain`, 1x1, height 3 -> z_level 0..2.8)
// ---------------------------------------------------------------------------
function lilyFountain(): Mesh {
  const padFoliage = makeFoliage(0.42, 0.9, 2001, {
    canopyR: 0.45,
    freq: 18.0,
    fringe: 0.18,
    tone: 'tropical',
  });

  const out: Mesh = [
    // Molded fluted limestone & verdigris-bronze scalloped circular basin!
    ...turn(
      0,
      0,
      [
        [0, 0.445, limestone],
        [0.055, 0.455, limestone],
        [0.075, 0.415, terracotta],
        [0.185, 0.425, limestone],
        [0.225, 0.452, verdigris],
        [0.248, 0.438, verdigris],
        [0.232, 0.39, limestoneTrim],
      ],
      18,
    ),
    // Recessed shimmering turquoise-blue water disk with concentric ripples.
    ...cylinder(0, 0, 0.21, 0.224, 0.392, 0.392, 18, fountainWater),
    // Carved vertical scalloped flutes hugging the circular basin rim.
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.08],
        [Math.cos(a) * 0.445, Math.sin(a) * 0.445, 0.235],
        0.028,
        i % 2 === 0 ? limestone : verdigris,
      );
    }).flat(),
    // Decorative brass lion-mask / botanical spout medallion on +y basin front (clear 90° asymmetry!).
    ...box([-0.055, 0.42, 0.11], [0.055, 0.468, 0.2], brass),

    // Floating notched botanical lily pads on the basin water (asymmetric organic layout!).
    ...[
      [0.22, 0.18, 0.085, 0.3],
      [-0.24, 0.14, 0.078, 1.9],
      [-0.18, -0.22, 0.082, 3.4],
      [0.25, -0.16, 0.072, 4.8],
      [0.02, 0.27, 0.068, 1.1],
    ].flatMap(([px, py, rad, notchA]) => {
      const pts: Vec3[] = [[px, py, 0.234]];
      for (let k = 0; k <= 6; k++) {
        const a = notchA + 0.35 + (k / 6) * (Math.PI * 2 - 0.7);
        pts.push([px + Math.cos(a) * rad, py + Math.sin(a) * rad, 0.23]);
      }
      return polygon(pts, padFoliage.top);
    }),
    // Tiny floating pink water-lily bud nestled on the front-right pad!
    ...rosetteBloom(0.22, 0.18, 0.244, 0.045, rosePetal, stamenGold, 0.1, 0.15, 0.4),

    // Sculpted fluted verdigris-bronze baluster pedestal rising from basin center to bronze calyx cup.
    ...turn(
      0,
      0,
      [
        [0.21, 0.155, limestone],
        [0.27, 0.132, verdigris],
        [0.37, 0.082, verdigris],
        [0.44, 0.098, brass],
        [0.54, 0.062, verdigris],
        [0.61, 0.078, brass],
        [0.67, 0.138, verdigris],
      ],
      14,
    ),
  ];

  // Open 8-petal sculptural opalescent pink-and-cream calla/water-lily blossom!
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.12;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;
    const pMat = i % 2 === 0 ? blushPetal : ivoryPetal;
    const innerMat = i % 2 === 0 ? ivoryPetal : rosePetal;
    // Broad curved outer petal built in 2 graceful arching tiers.
    const baseL: Vec3 = [ca * 0.055 + px * 0.036, sa * 0.055 + py * 0.036, 0.645];
    const baseR: Vec3 = [ca * 0.055 - px * 0.036, sa * 0.055 - py * 0.036, 0.645];
    const midL: Vec3 = [ca * 0.165 + px * 0.072, sa * 0.165 + py * 0.072, 0.725];
    const midR: Vec3 = [ca * 0.165 - px * 0.072, sa * 0.165 - py * 0.072, 0.725];
    const midC: Vec3 = [ca * 0.175, sa * 0.175, 0.705];
    const tip: Vec3 = [ca * 0.285, sa * 0.285, 0.765];
    out.push(
      ...quad([baseL, midL, midC, [ca * 0.04, sa * 0.04, 0.635]], pMat),
      ...quad([[ca * 0.04, sa * 0.04, 0.635], midC, midR, baseR], pMat),
      { v: [midL, tip, midC], material: innerMat },
      { v: [midC, tip, midR], material: innerMat },
    );

    // Delicate parabolic translucent foam-white arching water stream from petal crown to basin!
    const streamPts: Vec3[] = Array.from({ length: 6 }, (_, k) => {
      const t = k / 5;
      const r = 0.075 + t * 0.235;
      const z = 0.89 + Math.sin(t * Math.PI * 0.85) * 0.13 - t * t * 0.67;
      return [ca * r, sa * r, z];
    });
    out.push(
      ...line(streamPts, 0.015, waterStream),
      // Crisp white splash ripple crown where each jet kisses the basin water!
      ...cylinder(ca * 0.31, sa * 0.31, 0.222, 0.244, 0.028, 0.014, 6, waterStream),
    );
  }

  // Inner upturned 6-petal opalescent chalice + golden antique-brass stamen crown + central plume!
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa * 0.045;
    const py = ca * 0.045;
    out.push(
      ...polygon(
        [
          [ca * 0.03, sa * 0.03, 0.69],
          [ca * 0.11 + px, sa * 0.11 + py, 0.79],
          [ca * 0.15, sa * 0.15, 0.875],
          [ca * 0.11 - px, sa * 0.11 - py, 0.79],
        ],
        i % 2 === 0 ? rosePetal : blushPetal,
      ),
    );
  }
  out.push(
    ...turn(
      0,
      0,
      [
        [0.69, 0.058, brass],
        [0.78, 0.074, stamenGold],
        [0.86, 0.056, brass],
        [0.91, 0.028, brass],
      ],
      10,
    ),
    // Effervescent central foam-white water plume rising cleanly from the stamen crown.
    ...turn(
      0,
      0,
      [
        [0.9, 0.022, waterStream],
        [1.04, 0.032, waterStream],
        [1.14, 0.044, waterStream],
        [1.19, 0.016, waterStream],
      ],
      8,
    ),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 11. Copperwing Pergola (`glasshouse-row-pergola`, 2x1 passThrough, height 4 -> z_level 0..3.8)
// ---------------------------------------------------------------------------
function pergola(): Mesh {
  const foliage = makeFoliage(0.45, 3.45, 2101, {
    canopyR: 1.25,
    freq: 18.5,
    fringe: 0.45,
    tone: 'wisteria',
  });

  const out: Mesh = [];

  // Dressed limestone & terracotta side piers + wrought-iron trellis columns wrapped in spiraling vines!
  for (const x of [-0.32, 1.32] as const) {
    out.push(...dressedPlinth(x, 0, 0.145, 0.44, 0.18));
    for (const y of [-0.295, 0.295] as const) {
      out.push(
        ...cylinder(x, y, 0.17, 1.18, 0.036, 0.03, 9, iron),
        ...cylinder(x, y, 0.17, 0.22, 0.048, 0.042, 9, verdigris),
        ...cylinder(x, y, 1.12, 1.17, 0.048, 0.044, 9, brass),
        // Spiraling woody vine stem wrapping up the trellis column.
        ...line(
          [
            [x + 0.03, y + 0.03, 0.21],
            [x - 0.04, y + 0.04, 0.48],
            [x - 0.03, y - 0.04, 0.76],
            [x + 0.04, y - 0.02, 1.02],
            [x, y, 1.16],
          ],
          0.018,
          foliage.core,
        ),
        ...leafCluster(
          [x + 0.02, y + 0.02, 0.48],
          [0.085, 0.085, 0.14],
          foliage.top,
          foliage.under,
          2110 + Math.round(x * 10 + y * 5),
          6,
        ),
        ...leafCluster(
          [x - 0.02, y - 0.02, 0.84],
          [0.09, 0.09, 0.15],
          foliage.top,
          foliage.under,
          2120 + Math.round(x * 10 + y * 5),
          6,
        ),
      );
    }
    // Delicate diagonal diamond wrought-iron trellis lattice linking the two columns on each pier!
    for (const zBase of [0.34, 0.62, 0.9]) {
      out.push(
        ...beam([x, -0.28, zBase], [x, 0.28, zBase + 0.24], 0.015, verdigris),
        ...beam([x, 0.28, zBase], [x, -0.28, zBase + 0.24], 0.015, verdigris),
      );
    }
  }

  // Molded longitudinal verdigris main beams + 9 dark wrought-iron cross-rafters!
  for (const y of [-0.305, 0, 0.305] as const) {
    out.push(...beam([-0.45, y, 1.14], [1.45, y, 1.14], 0.052, verdigris));
  }
  for (let i = 0; i < 9; i++) {
    const x = -0.38 + i * 0.22;
    out.push(...beam([x, -0.415, 1.195], [x, 0.415, 1.195], 0.034, iron));
  }

  // Lush trailing green botanical foliage canopy draped thickly across the overhead iron rafters!
  const canopyPuffs: readonly [number, number, number, number, number, number][] = [
    [-0.3, -0.18, 1.24, 0.18, 0.18, 0.11],
    [-0.22, 0.2, 1.25, 0.19, 0.18, 0.11],
    [0.05, -0.22, 1.26, 0.22, 0.18, 0.11],
    [0.14, 0.18, 1.27, 0.22, 0.19, 0.12],
    [0.44, -0.15, 1.28, 0.24, 0.2, 0.12],
    [0.58, 0.2, 1.27, 0.23, 0.19, 0.12],
    [0.86, -0.2, 1.26, 0.22, 0.18, 0.11],
    [0.96, 0.18, 1.26, 0.21, 0.18, 0.11],
    [1.24, -0.16, 1.25, 0.19, 0.18, 0.11],
    [1.3, 0.2, 1.24, 0.18, 0.18, 0.11],
  ];
  canopyPuffs.forEach(([x, y, z, rx, ry, rz], i) => {
    out.push(...leafCluster([x, y, z], [rx, ry, rz], foliage.top, foliage.under, 2140 + i, 6));
  });

  // Abundant cascading multi-tiered hanging wisteria blossom racemes (NOT flat pills!).
  // Each raceme hangs beneath the rafters as 3 tapered overlapping floral bell clusters!
  const racemes: readonly [number, number, number, Material, Material][] = [
    [-0.24, 0.28, 0.31, lilacPetal, wisteriaDeep],
    [-0.14, -0.26, 0.36, rosePetal, lilacPetal],
    [0.04, 0.26, 0.38, lilacPetal, blushPetal],
    [0.18, -0.28, 0.32, wisteriaDeep, lilacPetal],
    [0.32, 0.3, 0.36, rosePetal, blushPetal],
    [0.46, -0.24, 0.4, lilacPetal, wisteriaDeep],
    [0.58, 0.27, 0.37, blushPetal, rosePetal],
    [0.72, -0.29, 0.34, lilacPetal, wisteriaDeep],
    [0.86, 0.26, 0.38, rosePetal, lilacPetal],
    [1.02, -0.26, 0.35, wisteriaDeep, lilacPetal],
    [1.14, 0.28, 0.33, lilacPetal, blushPetal],
    [1.28, -0.24, 0.31, rosePetal, wisteriaDeep],
    // Inner mid-canopy trailing blooms for rich botanical depth from every angle
    [-0.04, 0.04, 0.34, wisteriaDeep, lilacPetal],
    [0.36, -0.02, 0.36, lilacPetal, blushPetal],
    [0.76, 0.04, 0.35, rosePetal, lilacPetal],
    [1.08, -0.03, 0.32, lilacPetal, wisteriaDeep],
  ];
  for (const [rx, ry, drop, topMat, tipMat] of racemes) {
    out.push(
      ...turn(
        rx,
        ry,
        [
          [1.15 - drop, 0.01, tipMat],
          [1.15 - drop * 0.74, 0.044, tipMat],
          [1.15 - drop * 0.56, 0.034, topMat],
          [1.15 - drop * 0.34, 0.066, topMat],
          [1.15 - drop * 0.14, 0.052, tipMat],
          [1.15, 0.072, topMat],
        ],
        7,
      ),
    );
  }

  // 3 sculpted hammered-copper & burnished-brass garden butterflies perched along the top lattice!
  const butterflies: readonly [number, number, number, number][] = [
    [-0.02, 0.04, 1.32, 0.18],
    [0.54, -0.02, 1.35, -0.14],
    [1.06, 0.03, 1.32, 0.22],
  ];
  for (const [bx, by, bz, yaw] of butterflies) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const rot = (dx: number, dy: number, dz: number): Vec3 => [
      bx + dx * cy - dy * sy,
      by + dx * sy + dy * cy,
      bz + dz,
    ];
    out.push(
      // Slim dark-iron thorax/abdomen body & antennae.
      ...beam(rot(-0.07, 0, -0.01), rot(0.07, 0, 0.02), 0.022, iron),
    );
    for (const s of [-1, 1] as const) {
      out.push(
        // Sweeping forewing in burnished brass & hammered copper.
        ...leaf(
          rot(0.01, 0, 0.01),
          rot(-0.02, s * 0.11, 0.11),
          rot(-0.11, s * 0.2, 0.18),
          0.068,
          brass,
          copper,
        ),
        // Delicate hindwing in warm hammered copper & gold.
        ...leaf(
          rot(-0.02, 0, 0.0),
          rot(0.06, s * 0.08, 0.06),
          rot(0.11, s * 0.14, 0.1),
          0.048,
          copper,
          brass,
        ),
      );
    }
  }

  return clampXY(out, 2, 1);
}

export const BOTANICAL_MODELS: Readonly<Record<string, () => Mesh>> = {
  'glasshouse-row-small': cloche,
  'glasshouse-row-large': conservatory,
  'glasshouse-row-wall': glassWall,
  'glasshouse-row-roof': vault,
  'glasshouse-row-gazebo': gazebo,
  'glasshouse-row-pyramid': pyramid,
  'glasshouse-row-lamp': lamp,
  'glasshouse-row-arch': glassArch,
  'glasshouse-row-hedge': hedge,
  'glasshouse-row-fountain': lilyFountain,
  'glasshouse-row-pergola': pergola,
};
