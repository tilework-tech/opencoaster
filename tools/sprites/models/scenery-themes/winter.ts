import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  polygon,
  quad,
  rotateX,
  rotateY,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { ellipsoid, line, turn } from './landmark-mesh';

type Rgb = readonly [number, number, number];

/** Unit vector toward upper-left warm sun (matches tools/sprites/raster.ts LIGHT). */
const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;

/** Unit vector toward the dimetric camera (looks along -1, -1, -2) and Blinn-Phong half vector. */
const INV_SQRT6 = 1 / Math.sqrt(6);
const HALF_LEN = Math.hypot(LIGHT_X + INV_SQRT6, LIGHT_Y + INV_SQRT6, LIGHT_Z + 2 * INV_SQRT6);
const HALF_X = (LIGHT_X + INV_SQRT6) / HALF_LEN;
const HALF_Y = (LIGHT_Y + INV_SQRT6) / HALF_LEN;
const HALF_Z = (LIGHT_Z + 2 * INV_SQRT6) / HALF_LEN;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Smooth 3D value noise in [-1, 1] for snow micro-relief, glacial refraction, and wood grain. */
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

function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampXY(mesh: Mesh, width = 1, depth = 1): Mesh {
  const minX = -0.495;
  const maxX = width - 0.505;
  const minY = -0.495;
  const maxY = depth - 0.505;
  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(minX, Math.min(maxX, x)),
    Math.max(minY, Math.min(maxY, y)),
    Math.max(0, z),
  ]);
}

function norm3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function frameBasis(dir: Vec3): [Vec3, Vec3] {
  const ref: Vec3 = Math.abs(dir[2]) > 0.92 ? [1, 0, 0] : [0, 0, 1];
  const u = norm3(cross3(dir, ref));
  const v = norm3(cross3(dir, u));
  return [u, v];
}

// ---------------------------------------------------------------------------
// Custom 24-bit Winter Miniature Materials (ZERO neon-cyan glass stripes!)
// ---------------------------------------------------------------------------

/** Soft crystalline alpine snow: warm sunlit creamy-white crests -> periwinkle-blue shadows. */
function makeSnowMaterial(
  fallbackRamp: string,
  options: { seed: number; shadowRgb?: Rgb; midRgb?: Rgb; sunRgb?: Rgb; levelBias?: number },
): Material {
  const shadowRgb: Rgb = options.shadowRgb ?? [154, 178, 214];
  const midRgb: Rgb = options.midRgb ?? [226, 236, 248];
  const sunRgb: Rgb = options.sunRgb ?? [253, 251, 245];
  const seed = options.seed;
  return material(ramp(fallbackRamp), {
    levelBias: options.levelBias ?? 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal, ndotl) => {
      const drift =
        noise3(x * 6.5, y * 6.5, z * 4.5, seed) * 0.08 +
        noise3(x * 16, y * 16, z * 11, seed + 17) * 0.04;
      const wrap = clamp01((ndotl + 0.55) / 1.55);
      const sky = Math.max(0, normal[2]) * 0.22;
      const under = normal[2] < 0 ? normal[2] * 0.25 : 0;
      const t = clamp01(0.18 + wrap * 0.66 + sky + under + drift);
      let rgb =
        t < 0.52 ? mixRgb(shadowRgb, midRgb, t / 0.52) : mixRgb(midRgb, sunRgb, (t - 0.52) / 0.48);
      // Delicate sunlit ice-crystal glitter specks
      const glint = hash2(Math.floor(x * 84 + z * 37), Math.floor(y * 84 - z * 41), seed + 53);
      if (glint > 0.955 && t > 0.55) {
        rgb = mixRgb(rgb, [255, 255, 255], 0.72);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const snowMat = makeSnowMaterial('white', { seed: 711, levelBias: 1 });
const snowDriftMat = makeSnowMaterial('foam', {
  seed: 713,
  shadowRgb: [144, 172, 212],
  midRgb: [220, 234, 248],
  sunRgb: [250, 252, 255],
  levelBias: 1,
});
const boughSnowUnderMat = makeSnowMaterial('foam', {
  seed: 717,
  shadowRgb: [132, 160, 200],
  midRgb: [194, 214, 236],
  sunRgb: [232, 240, 250],
  levelBias: 0,
});

/** Smooth analytic spherical snow shader for plump, zero-facet Buttoncap Snowman snowballs! */
function smoothSnowballMaterial(
  fallbackRamp: string,
  czLevel: number,
  rxy: number,
  rzLevel: number,
  seed: number,
): Material {
  const shadowRgb: Rgb = [148, 174, 212];
  const midRgb: Rgb = [226, 236, 248];
  const sunRgb: Rgb = [254, 252, 246];
  return material(ramp(fallbackRamp), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      // Exact analytic sphere normal centered on (0, 0, czLevel) — invariant under 90-degree turns!
      const sx = x / rxy;
      const sy = y / rxy;
      const sz = (z - czLevel) / rzLevel;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      const nx = (sx / sLen) * 0.85 + normal[0] * 0.15;
      const ny = (sy / sLen) * 0.85 + normal[1] * 0.15;
      const nz = (sz / sLen) * 0.85 + normal[2] * 0.15;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const ux = nx / nLen;
      const uy = ny / nLen;
      const uz = nz / nLen;

      const sDot = ux * LIGHT_X + uy * LIGHT_Y + uz * LIGHT_Z;
      const wrap = clamp01((sDot + 0.48) / 1.48);
      const sky = Math.max(0, uz) * 0.2;
      const bounce = uz < -0.15 ? (uz + 0.15) * 0.22 : 0;
      const powder =
        noise3(x * 12, y * 12, z * 9, seed) * 0.055 +
        (hash2(Math.floor(x * 76 + z * 29), Math.floor(y * 76 - z * 31), seed + 19) - 0.5) * 0.04;
      const t = clamp01(0.14 + wrap * 0.72 + sky + bounce + powder);
      let rgb =
        t < 0.5 ? mixRgb(shadowRgb, midRgb, t / 0.5) : mixRgb(midRgb, sunRgb, (t - 0.5) / 0.5);
      // Soft ambient rim bounce on sunlit cheek + crisp snow-grain sparkle
      const glint = hash2(Math.floor(x * 92 + z * 43), Math.floor(y * 92 - z * 37), seed + 41);
      if (glint > 0.96 && t > 0.58) {
        rgb = mixRgb(rgb, [255, 255, 255], 0.75);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/**
 * Translucent crystalline glacial ice (pale-cerulean / glacier-blue / frost-white facets
 * with subtle internal crystal shimmer & Fresnel frost rim — NEVER neon-cyan zebra stripes!).
 */
function makeGlacialIceMaterial(
  fallbackRamp: string,
  deepRgb: Rgb,
  midRgb: Rgb,
  frostRgb: Rgb,
  seed: number,
  levelBias = 0,
): Material {
  return material(ramp(fallbackRamp), {
    levelBias,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal, ndotl) => {
      const vdot = Math.max(0, (normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6);
      const fresnel = (1 - vdot) * (1 - vdot);
      const hdot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
      const spec = hdot ** 14 * 0.42;

      // Subtle internal crystalline refraction & frost veining (no harsh diagonal stripes!)
      const crystal =
        noise3(x * 5.2, y * 5.2, z * 3.4, seed) * 0.14 +
        noise3(x * 13.5, y * 13.5, z * 9.5, seed + 31) * 0.07;
      const facet = clamp01((ndotl + 0.45) / 1.45);
      const topFrost = Math.max(0, normal[2]) * 0.24;
      const t = clamp01(0.16 + facet * 0.56 + topFrost + crystal + fresnel * 0.22);

      let rgb =
        t < 0.54 ? mixRgb(deepRgb, midRgb, t / 0.54) : mixRgb(midRgb, frostRgb, (t - 0.54) / 0.46);
      rgb = mixRgb(rgb, [242, 250, 255], clamp01(spec + fresnel * 0.26));

      // Delicate crystalline micro-sparkle
      const sparkle = hash2(Math.floor(x * 88 + z * 31), Math.floor(y * 88 - z * 47), seed + 67);
      if (sparkle > 0.965 && facet > 0.45) {
        rgb = mixRgb(rgb, [252, 254, 255], 0.7);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const glacialIceMat = makeGlacialIceMaterial(
  'glass',
  [104, 158, 204],
  [164, 212, 238],
  [234, 247, 255],
  721,
  1,
);

const deepGlacialIceMat = makeGlacialIceMaterial(
  'blue',
  [68, 118, 172],
  [114, 174, 218],
  [202, 234, 252],
  723,
  0,
);

const icicleMat = makeGlacialIceMaterial(
  'foam',
  [124, 184, 224],
  [190, 228, 248],
  [246, 252, 255],
  729,
  0,
);

/** Mirror-smooth frozen glacial fountain pool with delicate pale frost cracks. */
const frozenPoolMat = material(ramp('signal'), {
  levelBias: 0,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal, ndotl) => {
    const r = Math.hypot(x, y);
    const depthMix = clamp01(r / 0.38);
    let rgb = mixRgb([86, 154, 198], [142, 198, 230], depthMix * 0.7 + clamp01(ndotl) * 0.3);
    // Subtle spiderweb frost fracture veins
    const ridge1 = Math.abs(noise3(x * 11, y * 11, z * 4, 733));
    const ridge2 = Math.abs(noise3(x * 22 + 3, y * 22 - 2, z * 6, 739));
    if (ridge1 < 0.065 || (ridge2 < 0.05 && r > 0.14)) {
      rgb = mixRgb(rgb, [232, 246, 255], 0.68);
    }
    const hdot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
    rgb = mixRgb(rgb, [248, 253, 255], clamp01(hdot ** 10 * 0.45));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Coursed blue-grey alpine river-stone masonry with subtle frosted mortar seams. */
const alpineStoneMat = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const isVert = Math.abs(normal[2]) < 0.62;
    let base: Rgb;
    if (isVert) {
      const course = z * 5.2;
      const row = Math.floor(course);
      const rFrac = course - row;
      const along = (x + y) * 4.4 + (row & 1 ? 0.5 : 0);
      const col = Math.floor(along);
      const cFrac = along - col;
      if (rFrac < 0.13 || cFrac < 0.09) {
        base = [84, 94, 110];
      } else {
        const block = hash2(col, row, 743);
        const grain = noise3(x * 18, y * 18, z * 14, 745) * 12;
        base = mixRgb([106, 118, 136], [164, 172, 182], block);
        base = [base[0] + grain, base[1] + grain, base[2] + grain];
        // Slight rime frost catch on upper stone bevels
        if (rFrac > 0.86) base = mixRgb(base, [224, 236, 248], 0.32);
      }
    } else {
      const n = noise3(x * 10, y * 10, z * 8, 751) * 0.5 + 0.5;
      base = mixRgb([118, 130, 146], [176, 186, 198], n);
      if (normal[2] > 0.7 && n > 0.55) {
        base = mixRgb(base, [232, 240, 250], (n - 0.55) * 1.1);
      }
    }
    return [clampByte(base[0]), clampByte(base[1]), clampByte(base[2])];
  },
});

/** Warm peeled alpine cedar logs with rich longitudinal wood fiber & subtle top frost dusting. */
const cedarLogMat = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const grain = noise3(x * 14, y * 14, z * 22, 761) * 0.5 + 0.5;
    const fine = (hash2(Math.floor((x + y) * 38), Math.floor(z * 54), 763) - 0.5) * 0.18;
    const t = clamp01(grain + fine);
    let rgb = mixRgb([118, 72, 42], [176, 118, 68], t);
    if (normal[2] > 0.72) {
      const rime = clamp01((normal[2] - 0.72) * 2.4) * (0.35 + grain * 0.35);
      rgb = mixRgb(rgb, [232, 240, 248], rime * 0.55);
    }
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Pale golden heartwood end-grain with concentric annual growth rings for notched log ends. */
const cutEndWoodMat = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const rings = Math.sin(Math.hypot(x * 26, y * 26, z * 26) * 2.8) * 0.5 + 0.5;
    const n = noise3(x * 20, y * 20, z * 20, 769) * 0.25;
    const rgb = mixRgb([158, 114, 68], [216, 174, 118], clamp01(rings * 0.7 + n + 0.2));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Deep weathered alpine chalet timber for eaves rafters, bargeboards, shutters, and mullions. */
const darkTimberMat = material(ramp('animal-chestnut'), {
  finish: 'wood',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const grain = noise3(x * 16, y * 16, z * 20, 773) * 0.5 + 0.5;
    const rgb = mixRgb([68, 42, 28], [110, 72, 46], grain);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Warm honey-oak floorboards for the Victorian sleigh deck. */
const oakPlankMat = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const plank = Math.floor((y + 1) * 14);
    const pFrac = (y + 1) * 14 - plank;
    const pTone = hash2(plank, Math.floor(x * 3), 779);
    let rgb = mixRgb([138, 92, 52], [186, 134, 80], pTone);
    if (pFrac < 0.12) rgb = mixRgb(rgb, [74, 46, 26], 0.72);
    const grain = noise3(x * 26, y * 12, z * 12, 781) * 10;
    return [clampByte(rgb[0] + grain), clampByte(rgb[1] + grain), clampByte(rgb[2] + grain)];
  },
});

/** Burnished antique Victorian brass for sleigh runners, bells, lantern trim, and gauge pointer. */
const brassMat = material(ramp('animal-gold'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z], normal) => {
    const hdot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
    const sheen = hdot ** 12 * 0.55;
    const patina = noise3(x * 16, y * 16, z * 16, 787) * 0.12;
    let rgb = mixRgb([168, 126, 52], [228, 186, 94], clamp01(0.55 + patina));
    rgb = mixRgb(rgb, [255, 242, 188], clamp01(sheen));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Forged dark wrought iron for lantern scroll collars, hinges, and sleigh stanchions. */
const wroughtIronMat = material(ramp('steel'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 18, y * 18, z * 18, 797) * 0.5 + 0.5;
    const rgb = mixRgb([44, 50, 62], [82, 90, 106], n);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Cozy golden-amber glowing hearth / lantern panes (warm candlelit center -> rich honey edge). */
const warmGlowMat = material(ramp('orange'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const flicker = noise3(x * 12, y * 12, z * 10, 809) * 0.5 + 0.5;
    const rgb = mixRgb([238, 158, 56], [255, 224, 128], clamp01(0.35 + flicker * 0.65));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Bright golden lantern core glass for the Peppermint Lantern. */
const lanternGlowMat = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const glowGrad = clamp01(0.45 + noise3(x * 14, y * 14, z * 12, 811) * 0.35);
    const rgb = mixRgb([246, 176, 62], [255, 238, 152], glowGrad);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Crisp helical diagonal peppermint candy-cane lacquered post (smooth cylindrical shading!). */
const peppermintPostMat = material(ramp('red'), {
  levelBias: 1,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const r = Math.hypot(x, y) || 1;
    const nx = (x / r) * 0.85 + normal[0] * 0.15;
    const ny = (y / r) * 0.85 + normal[1] * 0.15;
    const nz = normal[2] * 0.25;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const ux = nx / nLen;
    const uy = ny / nLen;
    const uz = nz / nLen;

    const ang = Math.atan2(y, x);
    const spiral = z * 2.15 + (ang / (Math.PI * 2)) * 2.0;
    const frac = spiral - Math.floor(spiral);

    let base: Rgb;
    if (frac < 0.44) {
      base = [206, 32, 46]; // glossy cranberry peppermint red
    } else if (frac < 0.48 || frac > 0.96) {
      base = [232, 186, 108]; // fine gilded candy pinstripe edge
    } else {
      base = [248, 243, 234]; // warm cream lacquer
    }

    const sDot = ux * LIGHT_X + uy * LIGHT_Y + uz * LIGHT_Z;
    const hDot = Math.max(0, ux * HALF_X + uy * HALF_Y + uz * HALF_Z);
    const light = 0.48 + clamp01((sDot + 0.35) / 1.35) * 0.62;
    const spec = hDot ** 18 * 58;
    return [
      clampByte(base[0] * light + spec),
      clampByte(base[1] * light + spec * 0.95),
      clampByte(base[2] * light + spec * 0.9),
    ];
  },
});

/** Glossy deep cranberry-red lacquered Victorian sleigh wood with subtle gold-leaf trim accent. */
const cranberryLacquerMat = material(ramp('red'), {
  levelBias: 0,
  rgbShader: ([x, y, z], normal) => {
    const hDot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
    const sheen = hDot ** 16 * 0.48;
    const depth = noise3(x * 10, y * 10, z * 10, 821) * 0.12;
    let rgb = mixRgb([144, 20, 32], [198, 36, 48], clamp01(0.56 + depth));
    // Fine gold-leaf pinstripe along lower sleigh scroll molding
    if (z > 0.62 && z < 0.72) {
      rgb = mixRgb(rgb, [236, 194, 98], 0.78);
    }
    rgb = mixRgb(rgb, [255, 224, 220], clamp01(sheen));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Cozy ribbed cranberry-red knit wool scarf shader. */
const cranberryKnitMat = material(ramp('red'), {
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin((x - y) * 52 + z * 14) * 0.5 + 0.5;
    const stitch = (hash2(Math.floor(x * 72), Math.floor(z * 72), 827) - 0.5) * 0.16;
    const rgb = mixRgb([146, 24, 38], [212, 48, 60], clamp01(rib * 0.65 + 0.25 + stitch));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Plush charcoal-velvet top hat with subtle soft nap sheen. */
const velvetHatMat = material(ramp('animal-slate'), {
  levelBias: -1,
  rgbShader: ([x, y, z], normal) => {
    const vdot = Math.max(0, (normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6);
    const nap = (1 - vdot) * 0.28 + noise3(x * 24, y * 24, z * 20, 829) * 0.08;
    const rgb = mixRgb([36, 38, 48], [76, 80, 96], clamp01(0.32 + nap));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Glossy jet-black coal for snowman eyes, pebble smile, and coat buttons. */
const coalMat = material(ramp('gloom'), {
  finish: 'metal',
  rgbShader: (_p, normal) => {
    const hDot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
    const spec = hDot ** 14 * 78;
    return [clampByte(28 + spec), clampByte(30 + spec), clampByte(38 + spec * 1.05)];
  },
});

/** Vibrant 3D conical orange carrot nose with delicate horizontal root rings. */
const carrotMat = material(ramp('orange'), {
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const ring = Math.sin(y * 74) * 0.5 + 0.5;
    const grain = noise3(x * 22, y * 22, z * 22, 839) * 0.15;
    const rgb = mixRgb([204, 86, 20], [244, 134, 38], clamp01(0.45 + ring * 0.4 + grain));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Glossy scarlet winter holly berries. */
const hollyBerryMat = material(ramp('red'), {
  levelBias: 1,
  finish: 'metal',
  rgbShader: (_p, normal) => {
    const hDot = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z);
    const spec = hDot ** 12 * 85;
    return [clampByte(208 + spec), clampByte(26 + spec * 0.7), clampByte(38 + spec * 0.7)];
  },
});

/** Plush deep evergreen-velvet sleigh seat cushion. */
const velvetGreenMat = material(ramp('green'), {
  levelBias: 0,
  rgbShader: ([x, y, z], normal) => {
    const vdot = Math.max(0, (normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6);
    const plush = (1 - vdot) * 0.35 + noise3(x * 22, y * 22, z * 18, 853) * 0.1;
    const rgb = mixRgb([24, 68, 44], [54, 118, 76], clamp01(0.35 + plush));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Cozy cream-and-cranberry-and-pine woven tartan wool lap blanket for the sleigh. */
const tartanBlanketMat = material(ramp('animal-ivory'), {
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const u = (x * 16 + y * 16) % 1;
    const v = (x * 16 - y * 16 + z * 6) % 1;
    const fu = u < 0 ? u + 1 : u;
    const fv = v < 0 ? v + 1 : v;
    const redBand = (fu > 0.15 && fu < 0.32) || (fv > 0.15 && fv < 0.32);
    const pineBand = (fu > 0.62 && fu < 0.76) || (fv > 0.62 && fv < 0.76);
    const goldThread = Math.abs(fu - 0.235) < 0.03 || Math.abs(fv - 0.235) < 0.03;
    let rgb: Rgb = [238, 228, 206]; // warm cream wool
    if (redBand && pineBand) rgb = [84, 34, 38];
    else if (redBand) rgb = [184, 38, 48];
    else if (pineBand) rgb = [38, 82, 54];
    if (goldThread) rgb = mixRgb(rgb, [224, 182, 86], 0.65);
    const weave = (hash2(Math.floor(x * 84), Math.floor(y * 84), 857) - 0.5) * 14;
    return [clampByte(rgb[0] + weave), clampByte(rgb[1] + weave), clampByte(rgb[2] + weave)];
  },
});

// Shared botanical materials from PR #340's botanical-trees.ts!
const spruceBarkMat = botanicalBarkMaterial('wood', [48, 30, 22], [78, 50, 34], [104, 68, 46], {
  seed: 701,
});

const birchTwigBarkMat = botanicalBarkMaterial(
  'white',
  [48, 40, 36],
  [184, 178, 168],
  [218, 212, 202],
  { seed: 702, birchLenticels: true },
);

const pineConeMat = material(ramp('timber'), {
  finish: 'wood',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const scale = Math.sin(z * 48 + Math.atan2(y, x) * 6) * 0.5 + 0.5;
    const rgb = mixRgb([76, 46, 26], [136, 88, 52], scale);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

function makeHollyFoliage(zMin: number, zMax: number, canopyR: number, seed: number): Material {
  return botanicalFoliageMaterial('green', [14, 38, 22], [28, 72, 38], [58, 118, 60], {
    seed,
    zMin,
    zMax,
    freq: 22,
    canopyR,
    fringe: 0.45,
    needleAspect: 1.25,
  });
}

// ---------------------------------------------------------------------------
// Shared Architectural & Sculpting Helpers
// ---------------------------------------------------------------------------

/** Tapered crystalline icicle hanging down from `top` by `length`. */
function icicle(
  x: number,
  y: number,
  top: number,
  length: number,
  radius: number,
  mat: Material = icicleMat,
): Mesh {
  const safeLen = Math.min(Math.max(0.015, length), Math.max(0.015, top - 0.004));
  return cylinder(x, y, top - safeLen, top, 0.002, radius, 5, mat, { capTop: false });
}

/** Faceted hexagonal glacial crystal shard shooting from `base` to sharp `tip`. */
function crystalShard(
  base: Vec3,
  tip: Vec3,
  radius: number,
  mainMat: Material = glacialIceMat,
  deepMat: Material = deepGlacialIceMat,
): Mesh {
  const dir = norm3([tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]]);
  const [u, v] = frameBasis(dir);
  const sides = 6;
  const ring = (t: number, r: number): Vec3[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i * Math.PI * 2) / sides;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      return [
        base[0] + (tip[0] - base[0]) * t + u[0] * c + v[0] * s,
        base[1] + (tip[1] - base[1]) * t + u[1] * c + v[1] * s,
        base[2] + (tip[2] - base[2]) * t + u[2] * c + v[2] * s,
      ];
    });
  const bottom = ring(0, radius * 0.9);
  const shoulder = ring(0.72, radius * 0.82);
  const out: Mesh = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const mat = i % 2 === 0 ? mainMat : deepMat;
    out.push(...quad([bottom[i]!, bottom[j]!, shoulder[j]!, shoulder[i]!], mat));
    out.push(...polygon([shoulder[i]!, shoulder[j]!, tip], i % 2 === 0 ? icicleMat : mainMat));
  }
  return out;
}

/** Smooth high-band sphere/ellipsoid for organic snowballs and snow pillows. */
function smoothSphere(
  [x, y, z]: Vec3,
  [rx, ry, rz]: Vec3,
  mat: Material,
  segments = 14,
  bands = 8,
): Mesh {
  const profile = Array.from({ length: bands + 1 }, (_, band) => {
    const angle = (band / bands) * Math.PI;
    return [z - Math.cos(angle) * rz, Math.sin(angle), mat] as const;
  });
  return mapMesh(turn(0, 0, profile, segments), ([px, py, pz]) => [x + px * rx, y + py * ry, pz]);
}

/** Genuine round horizontal peeled-cedar log running from `a` to `b` with warm end-grain caps. */
function horizontalLog(
  a: Vec3,
  b: Vec3,
  radius: number,
  segments: number,
  bodyMat: Material = cedarLogMat,
  endMat: Material = cutEndWoodMat,
): Mesh {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: Vec3 = [dx / len, dy / len, dz / len];
  const [u, v] = frameBasis(dir);
  const ring = (p: Vec3, r: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const ang = (i / segments) * Math.PI * 2;
      const c = Math.cos(ang) * r;
      const s = Math.sin(ang) * r;
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s];
    });
  const rA = ring(a, radius);
  const rB = ring(b, radius);
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(...quad([rA[i]!, rA[j]!, rB[j]!, rB[i]!], bodyMat));
  }
  out.push(...polygon(rA, endMat), ...polygon(rB, endMat));
  return out;
}

/** Tapered curved botanical trunk tube through stations. */
function trunkTube(
  stations: readonly { at: Vec3; r: number }[],
  segments: number,
  mat: Material,
): Mesh {
  const ring = (s: { at: Vec3; r: number }): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return [s.at[0] + Math.cos(a) * s.r, s.at[1] + Math.sin(a) * s.r, s.at[2]];
    });
  const out: Mesh = [];
  for (let k = 0; k + 1 < stations.length; k++) {
    const lo = ring(stations[k]!);
    const hi = ring(stations[k + 1]!);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  return out;
}

/**
 * Festive botanical evergreen holly wreath with `leafCluster` foliage, scarlet berries, and bow.
 * `plane`: 'vertical-y' faces +y (for cabin door), 'horizontal' wraps a post collar (for lantern).
 */
function hollyWreath(
  center: Vec3,
  radius: number,
  plane: 'vertical-y' | 'horizontal',
  foliageMat: Material,
  seed: number,
): Mesh {
  const [cx, cy, cz] = center;
  const out: Mesh = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pos: Vec3 =
      plane === 'vertical-y'
        ? [cx + ca * radius, cy, cz + sa * radius]
        : [cx + ca * radius, cy + sa * radius, cz];
    const r = radius * 0.42;
    out.push(
      ...leafCluster(
        pos,
        plane === 'vertical-y' ? [r, r * 0.55, r] : [r, r, r * 0.72],
        foliageMat,
        foliageMat,
        seed + i * 7,
        5,
      ),
    );
    if (i % 2 === 0) {
      const bPos: Vec3 =
        plane === 'vertical-y'
          ? [cx + ca * radius * 0.94, cy + r * 0.58, cz + sa * radius * 0.94]
          : [cx + ca * (radius + r * 0.52), cy + sa * (radius + r * 0.52), cz + 0.01];
      out.push(...ellipsoid(bPos, [r * 0.34, r * 0.34, r * 0.34], hollyBerryMat, 5));
    }
  }
  // Festive cranberry-red ribbon bow with twin tails
  if (plane === 'vertical-y') {
    const bowZ = cz - radius * 0.92;
    out.push(
      ...ellipsoid(
        [cx, cy + radius * 0.28, bowZ],
        [radius * 0.22, radius * 0.16, radius * 0.2],
        cranberryKnitMat,
        6,
      ),
      ...beam(
        [cx, cy + radius * 0.26, bowZ],
        [cx - radius * 0.42, cy + radius * 0.24, bowZ + radius * 0.22],
        radius * 0.16,
        cranberryKnitMat,
      ),
      ...beam(
        [cx, cy + radius * 0.26, bowZ],
        [cx + radius * 0.42, cy + radius * 0.24, bowZ + radius * 0.22],
        radius * 0.16,
        cranberryKnitMat,
      ),
      ...beam(
        [cx - radius * 0.06, cy + radius * 0.26, bowZ],
        [cx - radius * 0.24, cy + radius * 0.24, bowZ - radius * 0.45],
        radius * 0.13,
        cranberryKnitMat,
      ),
      ...beam(
        [cx + radius * 0.06, cy + radius * 0.26, bowZ],
        [cx + radius * 0.24, cy + radius * 0.24, bowZ - radius * 0.45],
        radius * 0.13,
        cranberryKnitMat,
      ),
    );
  } else {
    const bowY = cy + radius * 1.12;
    out.push(
      ...ellipsoid(
        [cx, bowY, cz],
        [radius * 0.28, radius * 0.18, radius * 0.24],
        cranberryKnitMat,
        6,
      ),
      ...beam(
        [cx, bowY, cz],
        [cx - radius * 0.46, bowY + 0.01, cz + radius * 0.18],
        radius * 0.18,
        cranberryKnitMat,
      ),
      ...beam(
        [cx, bowY, cz],
        [cx + radius * 0.46, bowY + 0.01, cz + radius * 0.18],
        radius * 0.18,
        cranberryKnitMat,
      ),
      ...beam(
        [cx - radius * 0.08, bowY, cz],
        [cx - radius * 0.22, bowY + 0.02, cz - radius * 0.56],
        radius * 0.14,
        cranberryKnitMat,
      ),
      ...beam(
        [cx + radius * 0.08, bowY, cz],
        [cx + radius * 0.22, bowY + 0.02, cz - radius * 0.56],
        radius * 0.14,
        cranberryKnitMat,
      ),
    );
  }
  return out;
}

/**
 * Thick pillowy sculpted snow-blanketed alpine chalet gable roof (ZERO cyan zebra stripes!).
 * Includes smooth scalloped snow slopes, rounded snow ridge bolster, dark timber rafters,
 * carved cedar bargeboards, gable timber infill, and shimmering crystal icicles along both eaves.
 */
function alpineSnowRoof(
  cx: number,
  cy: number,
  eave: number,
  rw: number,
  rl: number,
  rise: number,
  options: { icicleCount?: number; rafterCount?: number; snowDepth?: number } = {},
): Mesh {
  const snowDepth = options.snowDepth ?? 0.068;
  const icicleCount = options.icicleCount ?? 8;
  const rafterCount = options.rafterCount ?? 5;
  const out: Mesh = [];

  // Smoothly arched snow-blanket cross-section lofted along Y (subtle pillowy snow undulation!)
  const stations = 7;
  const snowProfile = (py: number, i: number): Vec3[] => {
    const ripple = Math.sin(i * 1.45) * 0.008;
    const edgeLip = snowDepth * 0.72;
    return [
      [cx - rw - 0.015, py, eave - 0.02 + ripple],
      [cx - rw * 0.92, py, eave + edgeLip + ripple],
      [cx - rw * 0.46, py, eave + rise * 0.54 + snowDepth + ripple],
      [cx, py, eave + rise + snowDepth * 1.15 + ripple * 0.5],
      [cx + rw * 0.46, py, eave + rise * 0.54 + snowDepth - ripple],
      [cx + rw * 0.92, py, eave + edgeLip - ripple],
      [cx + rw + 0.015, py, eave - 0.02 - ripple],
    ];
  };

  for (let i = 0; i < stations; i++) {
    const y0 = cy - rl + (i / stations) * (2 * rl);
    const y1 = cy - rl + ((i + 1) / stations) * (2 * rl);
    out.push(...loft(snowProfile(y0, i), snowProfile(y1, i + 1), snowMat));
  }

  // Front & back gable timber infill + snow-lip thickness caps + carved cedar bargeboards
  for (const s of [-1, 1]) {
    const py = cy + s * rl;
    // Timber gable triangle
    out.push(
      ...polygon(
        [
          [cx - rw * 0.92, py - s * 0.02, eave - 0.01],
          [cx + rw * 0.92, py - s * 0.02, eave - 0.01],
          [cx, py - s * 0.02, eave + rise + 0.01],
        ],
        cedarLogMat,
      ),
      // Gable timber king-post & collar tie truss
      ...beam([cx, py, eave - 0.005], [cx, py, eave + rise], 0.028, darkTimberMat),
      ...beam(
        [cx - rw * 0.48, py, eave + rise * 0.48],
        [cx + rw * 0.48, py, eave + rise * 0.48],
        0.024,
        darkTimberMat,
      ),
      // Carved dark-timber bargeboards tucked cleanly under the snow overhang
      ...beam(
        [cx - rw * 0.96, py - s * 0.012, eave - 0.032],
        [cx, py - s * 0.012, eave + rise - 0.015],
        0.032,
        darkTimberMat,
      ),
      ...beam(
        [cx + rw * 0.96, py - s * 0.012, eave - 0.032],
        [cx, py - s * 0.012, eave + rise - 0.015],
        0.032,
        darkTimberMat,
      ),
      // Thick scalloped snow overhang lip on gable ends
      ...line(
        [
          [cx - rw - 0.01, py + s * 0.012, eave + 0.018],
          [cx - rw * 0.48, py + s * 0.012, eave + rise * 0.54 + snowDepth * 0.8],
          [cx, py + s * 0.012, eave + rise + snowDepth * 0.95],
          [cx + rw * 0.48, py + s * 0.012, eave + rise * 0.54 + snowDepth * 0.8],
          [cx + rw + 0.01, py + s * 0.012, eave + 0.018],
        ],
        snowDepth * 0.72,
        snowDriftMat,
      ),
    );
  }

  // Dark weathered eaves fascia beams, projecting timber rafters, and crystal icicles
  for (const s of [-1, 1]) {
    const ex = cx + s * rw * 0.94;
    out.push(
      ...beam([ex, cy - rl, eave - 0.036], [ex, cy + rl, eave - 0.036], 0.034, darkTimberMat),
    );
    for (let r = 0; r < rafterCount; r++) {
      const py = cy - rl * 0.86 + (r / Math.max(1, rafterCount - 1)) * (rl * 1.72);
      out.push(
        ...beam(
          [cx + s * rw * 0.7, py, eave + rise * 0.14],
          [cx + s * (rw + 0.01), py, eave - 0.052],
          0.022,
          darkTimberMat,
        ),
      );
    }
    for (let i = 0; i < icicleCount; i++) {
      const py = cy - rl * 0.9 + (i / Math.max(1, icicleCount - 1)) * (rl * 1.8);
      const len = 0.055 + ((i * 5 + (s > 0 ? 1 : 0)) % 3) * 0.042;
      out.push(...icicle(cx + s * (rw + 0.005), py, eave - 0.012, len, 0.014));
    }
  }

  return out;
}

/** Pointed gothic crystalline arch along X, facing +Y. */
function pointedGothicArch(
  cx: number,
  y: number,
  z0: number,
  halfW: number,
  height: number,
  depth: number,
  mainMat: Material,
  trimMat: Material,
): Mesh {
  const out: Mesh = [];
  const halfSteps = 5;
  const thick = halfW * 0.24;
  for (const side of [-1, 1]) {
    for (let i = 0; i < halfSteps; i++) {
      const t0 = i / halfSteps;
      const t1 = (i + 1) / halfSteps;
      const pt = (t: number, rOff: number, dy: number): Vec3 => {
        const ang = t * (Math.PI * 0.48);
        const px = cx + side * ((halfW + rOff) * Math.cos(ang));
        const pz = z0 + (height + rOff * 0.75) * Math.sin(ang);
        return [px, y + dy, pz];
      };
      const a0 = pt(t0, 0, -depth / 2);
      const a1 = pt(t0, thick, -depth / 2);
      const a2 = pt(t0, thick, depth / 2);
      const a3 = pt(t0, 0, depth / 2);
      const b0 = pt(t1, 0, -depth / 2);
      const b1 = pt(t1, thick, -depth / 2);
      const b2 = pt(t1, thick, depth / 2);
      const b3 = pt(t1, 0, depth / 2);
      const mat = i === halfSteps - 1 ? trimMat : i % 2 === 0 ? mainMat : deepGlacialIceMat;
      out.push(...loft([a0, a1, a2, a3, a0], [b0, b1, b2, b3, b0], mat));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Ice Gauge (`winter-weir-small`, 1x1, height 2)
// ---------------------------------------------------------------------------
function gauge(): Mesh {
  const out: Mesh = [
    // Carved alpine river-stone octagonal plinth with chamfered collar
    ...turn(
      0,
      0,
      [
        [0, 0.34, alpineStoneMat],
        [0.095, 0.32, alpineStoneMat],
        [0.145, 0.285, alpineStoneMat],
      ],
      10,
    ),
    // Soft sculpted undulating snowdrift draped asymmetrically over & around plinth
    ...cylinder(0, 0, 0.135, 0.178, 0.29, 0.255, 10, snowMat),
    ...ellipsoid([-0.14, 0.16, 0.085], [0.22, 0.18, 0.09], snowDriftMat, 8),
    ...ellipsoid([0.17, -0.11, 0.07], [0.18, 0.15, 0.075], snowMat, 8),
    ...ellipsoid([0.04, 0.22, 0.155], [0.16, 0.11, 0.055], snowMat, 8),

    // Frosted peeled-cedar gauge post with chamfered dark-timber corner trim
    ...box([-0.085, -0.078, 0.14], [0.085, 0.078, 0.675], cedarLogMat),
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].flatMap((sy) =>
        beam([sx * 0.085, sy * 0.078, 0.15], [sx * 0.085, sy * 0.078, 0.67], 0.022, darkTimberMat),
      ),
    ),

    // Gleaming crystalline glacial-ice depth scale face framed in dark timber on +y
    ...box([-0.078, 0.076, 0.185], [0.078, 0.092, 0.635], darkTimberMat),
    ...box([-0.066, 0.086, 0.198], [0.066, 0.1, 0.622], glacialIceMat),

    // Crisp dark-navy/iron graduation tick bars along the icy scale
    ...Array.from({ length: 8 }, (_, i) => {
      const z = 0.225 + i * 0.052;
      const major = i % 2 === 0;
      return box(
        [-0.052, 0.098, z],
        [major ? 0.046 : 0.01, 0.11, z + 0.013],
        major ? wroughtIronMat : deepGlacialIceMat,
      );
    }).flat(),

    // Gleaming burnished-brass sliding depth indicator pointer & side crank bolt (asymmetric!)
    ...box([0.055, 0.082, 0.42], [0.135, 0.114, 0.452], brassMat),
    ...polygon(
      [
        [0.055, 0.112, 0.414],
        [0.055, 0.112, 0.458],
        [-0.004, 0.115, 0.436],
      ],
      brassMat,
    ),
    ...cylinder(0.115, 0, 0.415, 0.455, 0.024, 0.024, 6, brassMat),
    // Brass corner base collar bolts
    ...[-0.06, 0.06].flatMap((x) =>
      box([x - 0.014, 0.084, 0.185], [x + 0.014, 0.106, 0.205], brassMat),
    ),

    // Timber cap overhang + puffy rounded snow cap + delicate hanging crystal icicles
    ...box([-0.125, -0.115, 0.66], [0.125, 0.115, 0.69], darkTimberMat),
    ...smoothSphere([0, 0.01, 0.692], [0.158, 0.148, 0.068], snowMat, 10, 6),
    ...ellipsoid([-0.045, 0.04, 0.71], [0.095, 0.088, 0.045], snowDriftMat, 8),
    ...icicle(-0.11, 0.098, 0.675, 0.095, 0.015),
    ...icicle(-0.02, 0.115, 0.672, 0.128, 0.017),
    ...icicle(0.08, 0.102, 0.675, 0.082, 0.014),
    ...icicle(0.112, -0.04, 0.672, 0.09, 0.014),
  ];
  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 2. Winter Spillgate (`winter-weir-large`, 2x1 passThrough, height 3)
// ---------------------------------------------------------------------------
function spillgate(): Mesh {
  const out: Mesh = [];
  // Twin alpine log-framed timber gate towers flanking the open passage at x = 0.5
  for (const tx of [-0.27, 1.27]) {
    const innerDir = tx < 0.5 ? 1 : -1;
    out.push(
      // Stepped alpine stone foundation plinth
      ...box([tx - 0.2, -0.37, 0], [tx + 0.2, 0.37, 0.11], alpineStoneMat),
      ...box([tx - 0.18, -0.34, 0.105], [tx + 0.18, 0.34, 0.195], alpineStoneMat),
      // Banked snowdrifts against the stone footing
      ...ellipsoid([tx - innerDir * 0.12, 0.32, 0.08], [0.14, 0.11, 0.085], snowMat, 7),
      ...ellipsoid([tx + innerDir * 0.06, -0.32, 0.075], [0.13, 0.1, 0.075], snowDriftMat, 7),

      // Timber tower body + heavy corner cedar posts + X-bracing
      ...box([tx - 0.145, -0.285, 0.19], [tx + 0.145, 0.285, 0.86], cedarLogMat),
      ...[-0.145, 0.145].flatMap((dx) =>
        [-0.285, 0.285].flatMap((dy) =>
          beam([tx + dx, dy, 0.19], [tx + dx, dy, 0.87], 0.036, darkTimberMat),
        ),
      ),
      // Horizontal mid-tier timber belt & diagonal knee brace
      ...box([tx - 0.16, -0.3, 0.47], [tx + 0.16, 0.3, 0.505], darkTimberMat),

      // Glowing warm-amber mullioned front window (+y) with snow-dusted sill
      ...box([tx - 0.082, 0.278, 0.55], [tx + 0.082, 0.302, 0.74], darkTimberMat),
      ...box([tx - 0.066, 0.296, 0.568], [tx + 0.066, 0.312, 0.724], warmGlowMat),
      ...beam([tx, 0.314, 0.564], [tx, 0.314, 0.728], 0.016, darkTimberMat),
      ...beam([tx - 0.068, 0.314, 0.646], [tx + 0.068, 0.314, 0.646], 0.016, darkTimberMat),
      ...box([tx - 0.095, 0.28, 0.53], [tx + 0.095, 0.326, 0.556], snowMat),

      // Narrow glowing amber outer side slit window for rich 4-angle readability
      ...box(
        [tx - innerDir * 0.142, -0.055, 0.57],
        [tx - innerDir * 0.162, 0.055, 0.715],
        warmGlowMat,
      ),
      ...beam(
        [tx - innerDir * 0.164, 0, 0.57],
        [tx - innerDir * 0.164, 0, 0.715],
        0.015,
        darkTimberMat,
      ),

      // Steep snow-blanketed gable roof dripping with crystal icicles
      ...alpineSnowRoof(tx, 0, 0.855, 0.195, 0.36, 0.245, {
        icicleCount: 5,
        rafterCount: 3,
        snowDepth: 0.048,
      }),
    );
  }

  // Heavy timber bridge crossbeam & diagonal knee-braces spanning high over the passage
  out.push(
    ...beam([-0.14, 0, 0.81], [1.14, 0, 0.81], 0.072, cedarLogMat),
    ...beam([-0.14, 0.155, 0.82], [1.14, 0.155, 0.82], 0.044, darkTimberMat),
    ...beam([-0.14, -0.155, 0.82], [1.14, -0.155, 0.82], 0.044, darkTimberMat),
    // Angled knee braces supporting the aqueduct overhead
    ...beam([-0.13, 0.12, 0.64], [0.06, 0.12, 0.81], 0.036, darkTimberMat),
    ...beam([1.13, 0.12, 0.64], [0.94, 0.12, 0.81], 0.036, darkTimberMat),
    ...beam([-0.13, -0.12, 0.64], [0.06, -0.12, 0.81], 0.036, darkTimberMat),
    ...beam([1.13, -0.12, 0.64], [0.94, -0.12, 0.81], 0.036, darkTimberMat),

    // Frozen glacial aqueduct weir trough spanning overhead
    ...box([-0.13, -0.17, 0.84], [1.13, 0.17, 0.945], deepGlacialIceMat),
    ...box([-0.11, -0.13, 0.925], [1.11, 0.13, 0.975], glacialIceMat),
    // Sculpted soft snow caps along the weir trough lips
    ...box([-0.14, 0.12, 0.94], [1.14, 0.19, 0.995], snowMat),
    ...box([-0.14, -0.19, 0.94], [1.14, -0.12, 0.995], snowDriftMat),

    // Decorative brass spillway sluice emblem & wheel on the front (+y) center
    ...box([0.41, 0.165, 0.835], [0.59, 0.195, 0.96], darkTimberMat),
    ...cylinder(0.5, 0.2, 0.855, 0.94, 0.045, 0.045, 8, brassMat),

    // Sparkling chandelier fringe of 9 tapered crystal icicles hanging from the frozen weir trough
    ...Array.from({ length: 9 }, (_, i) => {
      const ix = -0.02 + i * 0.13;
      const len = 0.085 + ((i * 3 + 1) % 3) * 0.042;
      return icicle(ix, 0.175, 0.835, len, 0.02);
    }).flat(),
  );

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 3. Snowmelt Dam / Chalet Log Wall (`winter-weir-wall`, 1x1 edgeWall, height 3)
// ---------------------------------------------------------------------------
function chaletWall(): Mesh {
  const out: Mesh = [
    // Coursed blue-grey alpine river-stone foundation along +x edge
    ...box([0.345, -0.485, 0], [0.478, 0.485, 0.18], alpineStoneMat),
    // Subtle snow cushions tucked at the base of the stonework
    ...ellipsoid([0.44, -0.26, 0.055], [0.065, 0.17, 0.055], snowDriftMat, 7),
    ...ellipsoid([0.44, 0.22, 0.05], [0.06, 0.19, 0.05], snowMat, 7),
  ];

  // 6 stacked genuine round peeled-cedar horizontal logs with protruding carved saddle-notches
  for (let i = 0; i < 6; i++) {
    const z = 0.235 + i * 0.122;
    const halfLen = 0.46 + (i % 2 === 0 ? 0.026 : -0.008);
    const r = 0.062 + (i % 2) * 0.004;
    out.push(
      ...horizontalLog([0.41, -halfLen, z], [0.41, halfLen, z], r, 8, cedarLogMat, cutEndWoodMat),
    );
  }

  // Vertical dark-timber end brace cleats & forged wrought-iron wall straps
  for (const y of [-0.36, 0.36]) {
    out.push(
      ...beam([0.362, y, 0.18], [0.362, y, 0.94], 0.032, darkTimberMat),
      ...box([0.455, y - 0.022, 0.44], [0.482, y + 0.022, 0.56], wroughtIronMat),
    );
  }

  // Thick sculpted undulating snowdrift cap (soft overhanging periwinkle underside + sparkling crest)
  const snowSegs = 6;
  const capSection = (py: number, i: number): Vec3[] => {
    const wave = Math.sin(i * 1.2 + 0.4) * 0.024;
    return [
      [0.325, py, 0.92 + wave * 0.4],
      [0.34, py, 1.03 + wave],
      [0.415, py, 1.11 + wave * 1.1],
      [0.478, py, 1.04 + wave * 0.8],
      [0.492, py, 0.935 + wave * 0.3],
    ];
  };
  for (let i = 0; i < snowSegs; i++) {
    const y0 = -0.485 + (i / snowSegs) * 0.97;
    const y1 = -0.485 + ((i + 1) / snowSegs) * 0.97;
    out.push(...loft(capSection(y0, i), capSection(y1, i + 1), snowMat));
  }
  // Rounded snow end caps on the wall ends
  out.push(
    ...ellipsoid([0.41, -0.45, 0.99], [0.08, 0.045, 0.08], snowDriftMat, 7),
    ...ellipsoid([0.41, 0.45, 0.99], [0.08, 0.045, 0.08], snowDriftMat, 7),
  );

  // 7 varied glistening crystal icicles hanging along the snowy overhang lip
  const icicleYs = [-0.4, -0.26, -0.11, 0.03, 0.16, 0.3, 0.41];
  icicleYs.forEach((y, i) => {
    out.push(...icicle(0.476, y, 0.94, 0.095 + ((i * 5) % 3) * 0.052, 0.019));
  });

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4. Snowmelt Ridge Roof (`winter-weir-roof`, 1x1 roof, height 2)
// ---------------------------------------------------------------------------
function chaletRoof(): Mesh {
  const out: Mesh = [
    ...alpineSnowRoof(0, 0, 0.15, 0.445, 0.46, 0.51, {
      icicleCount: 8,
      rafterCount: 5,
      snowDepth: 0.068,
    }),
    // Cozy stone ridge vent / miniature snow-rimmed chimney accent on one slope (adds 90° asymmetry!)
    ...box([0.11, 0.12, 0.36], [0.27, 0.28, 0.68], alpineStoneMat),
    ...box([0.09, 0.1, 0.66], [0.29, 0.3, 0.72], snowDriftMat),
    // Small brass ridge weathervane finial at front gable peak
    ...cylinder(0, 0.42, 0.68, 0.745, 0.016, 0.008, 6, brassMat),
    ...ellipsoid([0, 0.42, 0.745], [0.024, 0.024, 0.024], brassMat, 6),
  ];
  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. Frostspire Glacial Ice Palace (`winter-weir-palace`, 3x2, height 8)
// ---------------------------------------------------------------------------
function palace(): Mesh {
  const iceTurret = (x: number, y: number, r: number, h: number, baseZ = 0.2): Mesh => {
    const spireBase = h * 0.64;
    const out: Mesh = [
      ...turn(
        x,
        y,
        [
          [baseZ, r * 1.15, deepGlacialIceMat],
          [baseZ + 0.14, r * 0.96, snowMat],
          [spireBase - 0.08, r * 0.86, glacialIceMat],
          [spireBase, r * 1.06, snowDriftMat],
          [spireBase + 0.08, r * 0.82, deepGlacialIceMat],
          [h * 0.86, r * 0.34, glacialIceMat],
          [h, 0.015, icicleMat],
        ],
        8,
      ),
      // Slender crystal crown spirelets ringing the turret gallery
      ...Array.from({ length: 6 }, (_, i) => {
        const a = (i * Math.PI) / 3 + 0.25;
        const px = x + Math.cos(a) * r * 0.92;
        const py = y + Math.sin(a) * r * 0.92;
        return cylinder(
          px,
          py,
          spireBase - 0.02,
          spireBase + r * 0.78,
          r * 0.16,
          0.008,
          5,
          i % 2 === 0 ? icicleMat : deepGlacialIceMat,
        );
      }).flat(),
      // Warm glowing narrow lancet slit on the front of the turret
      ...box(
        [x - r * 0.16, y + r * 0.84, baseZ + 0.38],
        [x + r * 0.16, y + r * 0.94, spireBase - 0.24],
        warmGlowMat,
      ),
    ];
    return out;
  };

  const out: Mesh = [
    // Tiered frosted-ice & alpine frost-stone courtyard plinth
    ...box([-0.46, -0.45, 0], [2.46, 1.45, 0.11], alpineStoneMat),
    ...box([-0.4, -0.39, 0.105], [2.4, 1.39, 0.21], deepGlacialIceMat),
    ...box([-0.36, -0.35, 0.205], [2.36, 1.35, 0.255], snowMat),

    // Grand front ice steps ascending toward the palace entrance (+y)
    ...box([0.62, 1.24, 0], [1.38, 1.47, 0.085], glacialIceMat),
    ...box([0.68, 1.2, 0.08], [1.32, 1.4, 0.165], snowMat),
    ...box([0.74, 1.16, 0.16], [1.26, 1.33, 0.24], glacialIceMat),

    // Multifaceted translucent glacial-ice main keep hall
    ...box([0.04, -0.18, 0.24], [1.96, 1.16, 1.12], glacialIceMat),
    // Chamfered deep-ice wall pilasters along front facade
    ...[0.12, 0.56, 1.44, 1.88].flatMap((px) =>
      box([px - 0.06, 1.13, 0.24], [px + 0.06, 1.21, 1.15], deepGlacialIceMat),
    ),
    // Snow-blanketed lower keep cornice ledge & crystal battlements
    ...box([-0.01, -0.23, 1.11], [2.01, 1.21, 1.18], snowMat),
    ...[0.14, 0.36, 0.58, 1.42, 1.64, 1.86].flatMap((mx) =>
      box([mx - 0.055, 1.13, 1.17], [mx + 0.055, 1.21, 1.29], glacialIceMat),
    ),

    // Upper tiered royal crystal keep
    ...box([0.44, 0.06, 1.14], [1.56, 0.94, 1.72], deepGlacialIceMat),
    ...box([0.4, 0.02, 1.7], [1.6, 0.98, 1.77], snowDriftMat),
    // Crystal parapet merlons on upper keep
    ...[0.52, 0.76, 1.0, 1.24, 1.48].flatMap((mx) =>
      cylinder(mx, 0.94, 1.76, 1.94, 0.045, 0.008, 5, icicleMat),
    ),

    // Soaring central octagonal crystalline Frostspire (peaks cleanly at z = 3.18!)
    ...iceTurret(1.0, 0.48, 0.42, 3.12, 1.15),
    // Gleaming burnished-gold star finial crowning the central spire
    ...cylinder(1.0, 0.48, 3.04, 3.18, 0.032, 0.008, 6, brassMat),
    ...ellipsoid([1.0, 0.48, 3.11], [0.055, 0.055, 0.055], brassMat, 6),

    // 4 slender corner ice turrets (front pair taller than rear pair for dramatic silhouette!)
    ...iceTurret(-0.14, 1.12, 0.27, 2.18, 0.2),
    ...iceTurret(2.14, 1.12, 0.27, 2.18, 0.2),
    ...iceTurret(-0.14, -0.14, 0.24, 1.88, 0.2),
    ...iceTurret(2.14, -0.14, 0.24, 1.88, 0.2),

    // Sculpted flying buttresses arcing from outer turrets into the upper royal keep
    ...[-1, 1].flatMap((s) => {
      const outerX = 1.0 + s * 1.06;
      const midX = 1.0 + s * 0.78;
      const innerX = 1.0 + s * 0.54;
      return [
        ...line(
          [
            [outerX, 0.96, 1.16],
            [midX, 0.82, 1.54],
            [innerX, 0.72, 1.72],
          ],
          0.055,
          glacialIceMat,
        ),
        ...line(
          [
            [outerX, 0.04, 1.06],
            [midX, 0.16, 1.44],
            [innerX, 0.24, 1.62],
          ],
          0.05,
          deepGlacialIceMat,
        ),
      ];
    }),

    // Grand pointed arched palace doorway (+y center) with warm golden interior glow!
    ...box([0.74, 1.14, 0.24], [1.26, 1.2, 0.76], warmGlowMat),
    ...beam([1.0, 1.205, 0.24], [1.0, 1.205, 0.88], 0.025, wroughtIronMat),
    ...beam([0.76, 1.205, 0.54], [1.24, 1.205, 0.54], 0.02, brassMat),
    ...pointedGothicArch(1.0, 1.2, 0.64, 0.28, 0.36, 0.11, glacialIceMat, snowMat),
    // Twin miniature golden crystal portal finials flanking the palace steps
    ...[0.64, 1.36].flatMap((lx) => [
      ...cylinder(lx, 1.26, 0.22, 0.48, 0.045, 0.032, 6, deepGlacialIceMat),
      ...ellipsoid([lx, 1.26, 0.52], [0.042, 0.042, 0.05], lanternGlowMat, 6),
    ]),

    // Arched gothic crystal lancet windows flanking the portal & on upper keep + sides
    ...[0.34, 1.66].flatMap((wx) => [
      ...box([wx - 0.09, 1.14, 0.42], [wx + 0.09, 1.19, 0.86], warmGlowMat),
      ...pointedGothicArch(wx, 1.18, 0.8, 0.11, 0.17, 0.06, deepGlacialIceMat, snowMat),
      ...beam([wx, 1.195, 0.42], [wx, 1.195, 0.94], 0.016, deepGlacialIceMat),
    ]),
    // Upper central rose/lancet window
    ...box([0.9, 0.92, 1.28], [1.1, 0.97, 1.56], warmGlowMat),
    ...pointedGothicArch(1.0, 0.96, 1.5, 0.12, 0.16, 0.06, glacialIceMat, snowMat),
    // Side lancet windows on +x and -x keep walls
    ...[-1, 1].flatMap((s) => {
      const wx = 1.0 + s * 0.965;
      return [
        ...box([wx - 0.025, 0.36, 0.44], [wx + 0.025, 0.64, 0.9], warmGlowMat),
        ...beam([wx + s * 0.025, 0.5, 0.44], [wx + s * 0.025, 0.5, 0.9], 0.02, deepGlacialIceMat),
      ];
    }),

    // Gleaming icicle cornices hanging along the palace front eaves
    ...[0.24, 0.46, 0.68, 1.32, 1.54, 1.76].flatMap((ix, i) =>
      icicle(ix, 1.21, 1.12, 0.15 + (i % 3) * 0.05, 0.028),
    ),

    // Sculpted flanking glacial crystal shards at courtyard corners
    ...crystalShard([-0.36, 1.28, 0.2], [-0.46, 1.38, 0.64], 0.075),
    ...crystalShard([2.36, 1.28, 0.2], [2.46, 1.38, 0.6], 0.072),
  ];

  return clampXY(out, 3, 2);
}

// ---------------------------------------------------------------------------
// 6. Buttoncap Snowman (`winter-weir-snowman`, 1x1, height 4)
// ---------------------------------------------------------------------------
function snowman(): Mesh {
  // Height 4 -> zLevel runs 0..3.8. Top of tilted top hat reaches zPhys = 1.55.
  const TOP_Z = 1.55;
  const Z_TO_LEVEL = 3.8 / TOP_Z;

  // 3 plump smoothly shaded snowballs centered on (0, 0, cz) so analytic smooth sphere normals
  // stay 100% exact across all 4 quarter-turns — ZERO polygon facet bands!
  const botBallMat = smoothSnowballMaterial(
    'white',
    0.34 * Z_TO_LEVEL,
    0.335,
    0.295 * Z_TO_LEVEL,
    861,
  );
  const midBallMat = smoothSnowballMaterial(
    'foam',
    0.74 * Z_TO_LEVEL,
    0.25,
    0.23 * Z_TO_LEVEL,
    863,
  );
  const headBallMat = smoothSnowballMaterial(
    'white',
    1.075 * Z_TO_LEVEL,
    0.19,
    0.18 * Z_TO_LEVEL,
    869,
  );
  const hatHollyMat = makeHollyFoliage(2.6, 3.7, 0.55, 871);

  // Tapered 3D conical orange carrot nose (genuine 8-seg 3D cone rotated to point along +y!)
  const carrotCone = translateMesh(
    rotateX(
      cylinder(0, 0, 0, 0.22, 0.042, 0.005, 8, carrotMat, { capBottom: true }),
      -Math.PI / 2,
      0,
      0,
    ),
    0,
    0.165,
    1.08,
  );

  // Jaunty tilted charcoal-velvet top hat with cranberry ribbon & botanical holly sprig
  const topHat = rotateY(
    [
      ...turn(
        0,
        0,
        [
          [1.21, 0.245, velvetHatMat],
          [1.245, 0.245, velvetHatMat],
          [1.252, 0.145, cranberryKnitMat],
          [1.315, 0.15, cranberryKnitMat],
          [1.525, 0.162, velvetHatMat],
        ],
        14,
      ),
      // Soft fresh snow puff resting on the tilted brim & crown
      ...ellipsoid([-0.08, 0.02, 1.525], [0.095, 0.095, 0.032], snowMat, 8),
      // Botanical holly sprig & 3 scarlet berries tucked into the cranberry hatband
      ...leafCluster([0.11, 0.13, 1.29], [0.068, 0.055, 0.052], hatHollyMat, hatHollyMat, 873, 6),
      ...ellipsoid([0.13, 0.165, 1.295], [0.022, 0.022, 0.022], hollyBerryMat, 5),
      ...ellipsoid([0.095, 0.175, 1.28], [0.02, 0.02, 0.02], hollyBerryMat, 5),
      ...ellipsoid([0.14, 0.155, 1.268], [0.019, 0.019, 0.019], hollyBerryMat, 5),
    ],
    -0.19,
    0,
    1.25,
  );

  const out: Mesh = [
    // Soft sculpted undulating snowdrift base anchoring the snowman
    ...smoothSphere([0, 0, 0.08], [0.43, 0.41, 0.09], snowDriftMat, 14, 6),
    ...ellipsoid([-0.16, 0.18, 0.065], [0.22, 0.18, 0.065], snowMat, 8),
    ...ellipsoid([0.2, -0.14, 0.06], [0.2, 0.17, 0.06], snowMat, 8),

    // 3 plump smoothly shaded snowballs
    ...smoothSphere([0, 0, 0.34], [0.335, 0.335, 0.295], botBallMat, 14, 8),
    ...smoothSphere([0, 0, 0.74], [0.25, 0.25, 0.23], midBallMat, 14, 8),
    ...smoothSphere([0, 0, 1.075], [0.19, 0.19, 0.18], headBallMat, 14, 8),

    // Cozy ribbed cranberry-red knit scarf collar + knot + fluttering fringed tail
    ...turn(
      0,
      0,
      [
        [0.9, 0.215, cranberryKnitMat],
        [0.945, 0.228, cranberryKnitMat],
        [0.99, 0.205, cranberryKnitMat],
      ],
      14,
    ),
    ...ellipsoid([0.105, 0.195, 0.935], [0.068, 0.056, 0.062], cranberryKnitMat, 7),
    // Curved fluttering knit scarf tail with golden fringe tassels
    ...line(
      [
        [0.105, 0.205, 0.925],
        [0.145, 0.245, 0.805],
        [0.185, 0.265, 0.68],
        [0.225, 0.245, 0.595],
      ],
      0.062,
      cranberryKnitMat,
    ),
    ...[-0.024, 0, 0.024].flatMap((dx) =>
      beam([0.225 + dx, 0.245, 0.59], [0.235 + dx, 0.25, 0.54], 0.014, brassMat),
    ),

    // Top hat with holly sprig
    ...topHat,

    // 3D tapered conical carrot nose
    ...carrotCone,

    // Glossy coal eyes & cheerful 5-pebble coal smile
    ...[-1, 1].flatMap((s) =>
      ellipsoid([s * 0.072, 0.175, 1.135], [0.028, 0.024, 0.03], coalMat, 7),
    ),
    ...[-2, -1, 0, 1, 2].flatMap((k) => {
      const ang = k * 0.28;
      const sx = Math.sin(ang) * 0.11;
      const sy = 0.168 + Math.cos(ang) * 0.024;
      const sz = 1.008 + k * k * 0.0085;
      return ellipsoid([sx, sy, sz], [0.017, 0.016, 0.018], coalMat, 6);
    }),

    // 3 glossy coal coat buttons down the chest & belly
    ...ellipsoid([0, 0.25, 0.785], [0.032, 0.028, 0.034], coalMat, 7),
    ...ellipsoid([0, 0.245, 0.635], [0.034, 0.028, 0.035], coalMat, 7),
    ...ellipsoid([0, 0.325, 0.44], [0.036, 0.03, 0.038], coalMat, 7),

    // Forked snowy birch-twig arms (`botanicalBarkMaterial`!) — asymmetric cheerful pose!
    ...line(
      [
        [-0.21, 0.01, 0.76],
        [-0.33, 0.04, 0.87],
        [-0.455, 0.06, 1.01],
      ],
      0.032,
      birchTwigBarkMat,
    ),
    ...beam([-0.36, 0.045, 0.905], [-0.425, 0.03, 1.055], 0.02, birchTwigBarkMat),
    ...beam([-0.39, 0.052, 0.945], [-0.475, 0.08, 0.96], 0.018, birchTwigBarkMat),
    ...line(
      [
        [0.21, -0.01, 0.75],
        [0.34, 0.03, 0.84],
        [0.465, 0.07, 0.945],
      ],
      0.032,
      birchTwigBarkMat,
    ),
    ...beam([0.365, 0.042, 0.865], [0.43, 0.05, 1.005], 0.02, birchTwigBarkMat),
    ...beam([0.395, 0.055, 0.89], [0.475, 0.03, 0.88], 0.018, birchTwigBarkMat),
    // Tiny resting snow flecks on the outstretched twig elbows
    ...ellipsoid([-0.33, 0.04, 0.895], [0.036, 0.028, 0.02], snowMat, 6),
    ...ellipsoid([0.34, 0.03, 0.865], [0.034, 0.026, 0.02], snowMat, 6),
  ];

  // Clamp peak strictly to TOP_Z so our analytic smooth-sphere Z_TO_LEVEL stays exact!
  const capped = mapMesh(out, ([x, y, z]) => [x, y, Math.min(TOP_Z, z)]);
  return clampXY(capped, 1, 1);
}

// ---------------------------------------------------------------------------
// 7. Rimebranch Fir (`winter-weir-fir`, 1x1, height 5) — PR #340 Botanical Upgrade!
// ---------------------------------------------------------------------------
function evergreen(): Mesh {
  // Height 5 -> zLevel runs 0..4.8 inside rgbShader!
  // Deep alpine spruce foliage calibrated directly in height-level Z (0.85..4.8) with needleAspect 1.5!
  const spruceCore = botanicalFoliageMaterial('green', [12, 26, 18], [22, 44, 28], [38, 70, 44], {
    seed: 901,
    zMin: 0.85,
    zMax: 4.8,
    freq: 19.0,
    canopyR: 0.56,
    fringe: 0,
    shadeShift: -0.26,
    needleAspect: 1.5,
  });
  const spruceUnder = botanicalFoliageMaterial('green', [16, 34, 23], [32, 60, 38], [58, 94, 56], {
    seed: 902,
    zMin: 0.85,
    zMax: 4.8,
    freq: 19.2,
    canopyR: 0.58,
    fringe: 0.48,
    shadeShift: -0.14,
    needleAspect: 1.5,
  });
  const spruceMain = botanicalFoliageMaterial('grass', [20, 42, 28], [46, 82, 50], [88, 134, 78], {
    seed: 902,
    zMin: 0.88,
    zMax: 4.8,
    freq: 19.5,
    canopyR: 0.58,
    fringe: 0.54,
    needleAspect: 1.5,
  });

  const out: Mesh = [
    // Soft winter snowdrift mound at base with subtle root-collar dip
    ...cylinder(0, 0, 0, 0.048, 0.34, 0.25, 10, snowDriftMat, { capBottom: true }),
    ...ellipsoid([-0.14, 0.14, 0.048], [0.18, 0.16, 0.05], snowMat, 7),
    // Visible warm reddish-brown furrowed alpine spruce trunk (`botanicalBarkMaterial`)
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.098 },
        { at: [0.008, -0.006, 0.44], r: 0.076 },
        { at: [0.005, 0.008, 1.0], r: 0.052 },
        { at: [-0.006, 0.01, 1.54], r: 0.028 },
        { at: [0, 0.008, 1.88], r: 0.012 },
      ],
      8,
      spruceBarkMat,
    ),
  ];

  // Grounded root spurs flaring from the visible trunk base into the snow mound
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.25;
    out.push(
      ...beam(
        [Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.19],
        [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.025],
        0.032,
        spruceBarkMat,
      ),
    );
  }

  // 6 lush overlapping drooping evergreen spruce bough whorls topped with organically sculpted snowdrifts!
  const tiers: readonly [
    z: number,
    reach: number,
    boughs: number,
    droop: number,
    tuftR: number,
    snowBlankets: number,
  ][] = [
    [0.54, 0.38, 7, 0.11, 0.145, 4],
    [0.8, 0.34, 7, 0.1, 0.136, 4],
    [1.06, 0.29, 6, 0.09, 0.125, 3],
    [1.3, 0.24, 5, 0.075, 0.112, 3],
    [1.52, 0.18, 4, 0.06, 0.098, 2],
    [1.72, 0.115, 3, 0.045, 0.082, 1],
  ];

  const next = prng(915);
  tiers.forEach(([z, reach, boughs, droop, tuftR, snowBlankets], tierIdx) => {
    // Deep shadowed inner evergreen core so gaps between snowy boughs read rich and dark
    if (tierIdx < 5) {
      out.push(
        ...leafCluster(
          [0, 0.005 * tierIdx, z - droop * 0.15],
          [reach * 0.72, reach * 0.72, tuftR * 1.15],
          spruceCore,
          spruceCore,
          920 + tierIdx,
          6,
        ),
      );
    }

    const phase = tierIdx * 0.74;
    for (let i = 0; i < boughs; i++) {
      const a = phase + (i / boughs) * Math.PI * 2 + (next() - 0.5) * 0.22;
      const len = reach * (0.86 + next() * 0.24);
      const ax = Math.cos(a);
      const ay = Math.sin(a);
      const bx = ax * len;
      const by = ay * len + 0.006 * tierIdx;
      const bz = z - droop * 0.78 + (next() - 0.5) * 0.025;

      // Rich feathery alpine spruce bough puff (`botanicalFoliageMaterial` + `leafCluster`)
      out.push(
        ...leafCluster(
          [bx, by, bz],
          [tuftR * 1.16, tuftR * 1.08, tuftR * 0.74],
          spruceMain,
          spruceUnder,
          930 + tierIdx * 19 + i,
          6,
        ),
      );

      // Tiny warm pine cones peeking under a few lower boughs
      if (tierIdx === 0 && i % 2 === 0) {
        out.push(
          ...ellipsoid(
            [ax * len * 0.78, ay * len * 0.78, bz - tuftR * 0.52],
            [0.022, 0.022, 0.035],
            pineConeMat,
            5,
          ),
        );
      }
    }

    // Organically sculpted wind-draped snow blankets hugging the upper sunlit surfaces
    // of each drooping bough tier so rich dark-green spruce needles peek vividly underneath!
    for (let s = 0; s < snowBlankets; s++) {
      const a = phase + 0.28 + (s / snowBlankets) * Math.PI * 2 + (next() - 0.5) * 0.24;
      const dist = reach * (0.56 + next() * 0.22);
      const sx = Math.cos(a) * dist;
      const sy = Math.sin(a) * dist + 0.006 * tierIdx;
      const sz = z - droop * 0.34 + tuftR * 0.26;
      out.push(
        ...leafCluster(
          [sx, sy, sz],
          [tuftR * 1.04, tuftR * 0.95, tuftR * 0.3],
          snowMat,
          boughSnowUnderMat,
          980 + tierIdx * 13 + s,
          tierIdx < 3 ? 6 : 5,
        ),
      );
    }
  });

  // Tapered feathery evergreen spruce leader spire crowned with a delicate snowy tuft
  out.push(
    ...leafCluster([0, 0.01, 1.84], [0.088, 0.088, 0.115], spruceMain, spruceUnder, 991, 6),
    ...leafCluster([-0.01, 0.015, 1.91], [0.068, 0.068, 0.055], snowMat, boughSnowUnderMat, 992, 6),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 8. Peppermint Lantern (`winter-weir-lantern`, 1x1, height 3)
// ---------------------------------------------------------------------------
function candyLamp(): Mesh {
  const collarHollyMat = makeHollyFoliage(1.5, 2.5, 0.55, 881);
  const out: Mesh = [
    // Snow-dusted carved octagonal alpine river-stone plinth
    ...turn(
      0,
      0,
      [
        [0, 0.245, alpineStoneMat],
        [0.085, 0.225, alpineStoneMat],
        [0.145, 0.17, alpineStoneMat],
      ],
      10,
    ),
    // Scalloped snowdrift collar around the stone base
    ...ellipsoid([-0.09, 0.12, 0.06], [0.15, 0.13, 0.06], snowDriftMat, 7),
    ...ellipsoid([0.11, -0.09, 0.055], [0.13, 0.12, 0.055], snowMat, 7),
    // Burnished brass post socket collar
    ...cylinder(0, 0, 0.14, 0.185, 0.098, 0.075, 12, brassMat),

    // Smooth 16-segment lacquered helical peppermint candy post (`peppermintPostMat`)
    ...cylinder(0, 0, 0.18, 0.77, 0.056, 0.05, 16, peppermintPostMat, { capTop: false }),

    // Ornate dark-wrought-iron scroll collar + asymmetric side scroll hanger bracket (directional!)
    ...cylinder(0, 0, 0.74, 0.79, 0.088, 0.075, 12, wroughtIronMat),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [s * 0.052, 0, 0.64],
          [s * 0.135, 0, 0.705],
          [s * 0.125, 0, 0.775],
          [s * 0.075, 0, 0.795],
        ],
        0.02,
        wroughtIronMat,
      ),
    ),
    // Charming brass scroll arm & miniature hanging holiday bell on +x side (strong 90° asymmetry!)
    ...line(
      [
        [0.055, 0, 0.66],
        [0.19, 0.02, 0.72],
        [0.24, 0.02, 0.675],
      ],
      0.018,
      wroughtIronMat,
    ),
    ...cylinder(0.24, 0.02, 0.59, 0.665, 0.042, 0.016, 8, brassMat),

    // Festive botanical evergreen holly wreath wrapped around the iron collar (`botanicalFoliageMaterial`)
    ...hollyWreath([0, 0, 0.755], 0.098, 'horizontal', collarHollyMat, 883),

    // Warm glowing golden-amber beveled glass lantern with timber/brass hood
    ...turn(
      0,
      0,
      [
        [0.785, 0.085, brassMat],
        [0.825, 0.128, brassMat],
        [0.848, 0.112, darkTimberMat],
        [1.025, 0.122, lanternGlowMat],
        [1.045, 0.148, darkTimberMat],
        [1.11, 0.068, darkTimberMat],
        [1.135, 0.022, brassMat],
      ],
      8,
    ),
    // 4 beveled dark-iron corner mullions framing the glowing golden lantern glass
    ...Array.from({ length: 4 }, (_, i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      return beam(
        [Math.cos(a) * 0.118, Math.sin(a) * 0.118, 0.84],
        [Math.cos(a) * 0.126, Math.sin(a) * 0.126, 1.04],
        0.019,
        wroughtIronMat,
      );
    }).flat(),

    // Puffy dollop of fresh snow atop the lantern hood + 4 tiny shimmering crystal icicles
    ...smoothSphere([0, 0.008, 1.115], [0.118, 0.114, 0.048], snowMat, 10, 5),
    ...Array.from({ length: 4 }, (_, i) => {
      const a = (i * Math.PI) / 2 + 0.35;
      return icicle(Math.cos(a) * 0.135, Math.sin(a) * 0.135, 1.04, 0.055 + (i % 2) * 0.028, 0.011);
    }).flat(),
  ];

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 9. Bluefall Icicle Arch (`winter-weir-arch`, 2x1 passThrough, height 5)
// ---------------------------------------------------------------------------
function iceArch(): Mesh {
  const out: Mesh = [];

  // Twin faceted translucent glacial crystal obelisk piers flanking open passage at x = 0.5
  for (const px of [-0.27, 1.27]) {
    const outDir = px < 0.5 ? -1 : 1;
    out.push(
      // Stepped alpine stone & snowdrift plinth
      ...box([px - 0.21, -0.32, 0], [px + 0.21, 0.32, 0.12], alpineStoneMat),
      ...box([px - 0.185, -0.285, 0.115], [px + 0.185, 0.285, 0.22], deepGlacialIceMat),
      ...ellipsoid([px + outDir * 0.09, 0.25, 0.085], [0.16, 0.12, 0.085], snowMat, 7),
      ...ellipsoid([px - outDir * 0.05, -0.24, 0.075], [0.14, 0.11, 0.075], snowDriftMat, 7),

      // Tapered octagonal faceted glacial crystal obelisk shaft
      ...turn(
        px,
        0,
        [
          [0.21, 0.175, deepGlacialIceMat],
          [0.34, 0.155, glacialIceMat],
          [0.98, 0.135, glacialIceMat],
          [1.06, 0.17, snowMat],
          [1.14, 0.13, deepGlacialIceMat],
          [1.46, 0.02, icicleMat],
        ],
        8,
      ),

      // Dramatic jutting side glacial crystal shards sprouting from each pier!
      ...crystalShard(
        [px + outDir * 0.08, 0.06, 0.24],
        [px + outDir * 0.21, 0.18, 0.92],
        0.075,
        glacialIceMat,
        deepGlacialIceMat,
      ),
      ...crystalShard(
        [px + outDir * 0.07, -0.09, 0.22],
        [px + outDir * 0.19, -0.22, 0.72],
        0.062,
        deepGlacialIceMat,
        glacialIceMat,
      ),
      ...crystalShard(
        [px + outDir * 0.05, 0.02, 0.96],
        [px + outDir * 0.22, 0.09, 1.56],
        0.058,
        icicleMat,
        glacialIceMat,
      ),

      // Warm glowing alpine frost-lantern sconce mounted on the front (+y) pier face
      ...box([px - 0.045, 0.15, 0.56], [px + 0.045, 0.21, 0.69], brassMat),
      ...box([px - 0.032, 0.165, 0.58], [px + 0.032, 0.22, 0.67], warmGlowMat),
    );
  }

  // Gracefully curved 13-voussoir sculpted glacial ice-block arch spanning x = -0.27..1.27
  const cx = 0.5;
  const springZ = 1.04;
  const innerR = 0.65;
  const thickness = 0.185;
  const depth = 0.34;
  const count = 13;
  for (let i = 0; i < count; i++) {
    const a0 = ((i + 0.03) / count) * Math.PI;
    const a1 = ((i + 0.97) / count) * Math.PI;
    const isKey = i === Math.floor(count / 2);
    const outerR = innerR + thickness + (isKey ? 0.055 : 0);
    const section = (a: number): Vec3[] => {
      const pt = (r: number, dy: number): Vec3 => [
        cx + Math.cos(a) * r,
        dy,
        springZ + Math.sin(a) * r,
      ];
      return [
        pt(innerR, -depth / 2),
        pt(outerR, -depth / 2),
        pt(outerR, depth / 2),
        pt(innerR, depth / 2),
        pt(innerR, -depth / 2),
      ];
    };
    const s0 = section(a0);
    const s1 = section(a1);
    const mat = isKey ? icicleMat : i % 2 === 0 ? glacialIceMat : deepGlacialIceMat;
    out.push(
      ...loft(s0, s1, mat),
      ...polygon(s0.slice(0, 4), mat),
      ...polygon(s1.slice(0, 4), mat),
    );
  }

  // Soft sculpted undulating snow crest draping cleanly over the arch shoulders & crown
  const snowSteps = 10;
  const snowRidge = (t: number): Vec3[] => {
    const a = 0.14 * Math.PI + t * 0.72 * Math.PI;
    const baseR = innerR + thickness + 0.005 + Math.sin(t * Math.PI) * 0.03;
    const crestR = baseR + 0.068;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    return [
      [cx + ca * baseR, -depth * 0.48, springZ + sa * baseR],
      [cx + ca * crestR, -depth * 0.24, springZ + sa * crestR],
      [cx + ca * (crestR + 0.025), 0.01, springZ + sa * (crestR + 0.025)],
      [cx + ca * crestR, depth * 0.24, springZ + sa * crestR],
      [cx + ca * baseR, depth * 0.48, springZ + sa * baseR],
    ];
  };
  for (let i = 0; i < snowSteps; i++) {
    out.push(...loft(snowRidge(i / snowSteps), snowRidge((i + 1) / snowSteps), snowMat));
  }

  // Proud crystalline crown spire shard rising from the keystone
  out.push(
    ...crystalShard([0.5, 0.02, 1.84], [0.5, 0.04, 1.96], 0.062, icicleMat, glacialIceMat),
    ...crystalShard(
      [0.41, 0.03, 1.82],
      [0.34, 0.05, 1.93],
      0.045,
      glacialIceMat,
      deepGlacialIceMat,
    ),
    ...crystalShard(
      [0.59, 0.01, 1.82],
      [0.66, 0.03, 1.92],
      0.042,
      glacialIceMat,
      deepGlacialIceMat,
    ),
  );

  // Sparkling chandelier fringe of 11 tapered translucent crystal icicles hanging from the soffit
  for (let i = 0; i < 11; i++) {
    const frac = i / 10;
    const ix = -0.06 + frac * 1.12;
    const underZ = springZ + Math.sqrt(Math.max(0.02, innerR * innerR - (ix - cx) * (ix - cx)));
    // Longer theatrical icicles near shoulders, gracefully shorter in the middle for clearance
    const edgeFactor = Math.abs(frac - 0.5) * 2;
    const len = 0.105 + edgeFactor * 0.095 + ((i * 5) % 3) * 0.035;
    out.push(...icicle(ix, 0.145, underZ + 0.02, len, 0.024));
    if (i % 2 === 1) {
      out.push(...icicle(ix, -0.125, underZ + 0.02, len * 0.82, 0.02));
    }
  }

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 10. Snowdrift Alpine Chalet (`winter-weir-cabin`, 2x2, height 5)
// ---------------------------------------------------------------------------
function cabin(): Mesh {
  const doorHollyMat = makeHollyFoliage(1.0, 2.5, 1.6, 891);
  const out: Mesh = [
    // Dressed alpine river-stone foundation with front entry stone step
    ...box([-0.34, -0.28, 0], [1.34, 1.28, 0.13], alpineStoneMat),
    ...box([-0.28, -0.22, 0.125], [1.28, 1.22, 0.24], alpineStoneMat),
    // Front stone threshold steps (+y)
    ...box([0.28, 1.22, 0], [0.72, 1.44, 0.11], alpineStoneMat),
    ...box([0.33, 1.2, 0.105], [0.67, 1.36, 0.2], snowDriftMat),

    // Soft snowdrift apron banking naturally around the stone foundation
    ...ellipsoid([-0.24, 1.26, 0.09], [0.22, 0.17, 0.095], snowMat, 7),
    ...ellipsoid([1.22, 1.25, 0.085], [0.23, 0.18, 0.09], snowDriftMat, 7),
    ...ellipsoid([-0.32, 0.35, 0.085], [0.16, 0.28, 0.09], snowMat, 7),
    ...ellipsoid([1.32, 0.42, 0.08], [0.15, 0.26, 0.085], snowDriftMat, 7),

    // Solid inner cedar core (prevents light leaks between stacked round logs)
    ...box([-0.22, -0.16, 0.23], [1.22, 1.16, 1.13], cedarLogMat),
  ];

  // 7 courses of stacked round interlocking saddle-notched cedar logs with protruding corner ends!
  for (let i = 0; i < 7; i++) {
    const z = 0.28 + i * 0.124;
    const zCross = z + 0.052;
    const r = 0.064;
    // Front & back X-running logs projecting past the corners
    out.push(
      ...horizontalLog([-0.33, 1.16, z], [1.33, 1.16, z], r, 7, cedarLogMat, cutEndWoodMat),
      ...horizontalLog([-0.33, -0.16, z], [1.33, -0.16, z], r, 7, cedarLogMat, cutEndWoodMat),
      // Left & right Y-running interlocking logs offset by half a course!
      ...horizontalLog(
        [-0.22, -0.27, zCross],
        [-0.22, 1.27, zCross],
        r,
        7,
        cedarLogMat,
        cutEndWoodMat,
      ),
      ...horizontalLog(
        [1.22, -0.27, zCross],
        [1.22, 1.27, zCross],
        r,
        7,
        cedarLogMat,
        cutEndWoodMat,
      ),
    );
  }

  // Steep overhanging snow-blanketed alpine gable roof (ZERO cyan stripes!)
  out.push(
    ...alpineSnowRoof(0.5, 0.5, 1.12, 0.91, 0.9, 0.72, {
      icicleCount: 9,
      rafterCount: 6,
      snowDepth: 0.075,
    }),

    // Dressed alpine stone chimney rising cleanly through the roof slope with snow-rimmed cap
    ...box([0.84, 0.64, 1.32], [1.1, 0.9, 1.88], alpineStoneMat),
    ...box([0.81, 0.61, 1.85], [1.13, 0.93, 1.925], alpineStoneMat),
    ...box([0.8, 0.6, 1.915], [1.14, 0.94, 1.96], snowMat),
    ...cylinder(0.97, 0.77, 1.92, 1.96, 0.055, 0.05, 8, wroughtIronMat),

    // Recessed plank front door (+y center) with heavy timber frame, iron hinges & brass knob
    ...box([0.33, 1.16, 0.23], [0.67, 1.235, 0.95], darkTimberMat),
    ...box([0.375, 1.21, 0.24], [0.625, 1.25, 0.9], cedarLogMat),
    // Wrought-iron strap hinges & burnished brass doorknob
    ...box([0.38, 1.246, 0.74], [0.49, 1.262, 0.775], wroughtIronMat),
    ...box([0.38, 1.246, 0.37], [0.49, 1.262, 0.405], wroughtIronMat),
    ...ellipsoid([0.58, 1.262, 0.56], [0.022, 0.022, 0.022], brassMat, 6),
    // Small snow-topped timber porch canopy brow over the door
    ...box([0.28, 1.22, 0.94], [0.72, 1.36, 0.98], darkTimberMat),
    ...box([0.27, 1.22, 0.975], [0.73, 1.37, 1.02], snowMat),
    // Festive botanical evergreen wreath & cranberry bow hung on the front door!
    ...hollyWreath([0.5, 1.258, 0.69], 0.088, 'vertical-y', doorHollyMat, 893),
  );

  // Cozy glowing warm-amber mullioned front windows (+y) with timber shutters & snow-dusted sills
  for (const wx of [0.02, 0.98]) {
    out.push(
      ...box([wx - 0.145, 1.18, 0.52], [wx + 0.145, 1.235, 0.85], darkTimberMat),
      ...box([wx - 0.115, 1.225, 0.55], [wx + 0.115, 1.248, 0.82], warmGlowMat),
      ...beam([wx, 1.25, 0.548], [wx, 1.25, 0.822], 0.02, darkTimberMat),
      ...beam([wx - 0.116, 1.25, 0.685], [wx + 0.116, 1.25, 0.685], 0.02, darkTimberMat),
      // Hinged forest-green timber shutters flanking each window
      ...box([wx - 0.215, 1.21, 0.54], [wx - 0.148, 1.245, 0.835], velvetGreenMat),
      ...box([wx + 0.148, 1.21, 0.54], [wx + 0.215, 1.245, 0.835], velvetGreenMat),
      // Plump snow-dusted window sill
      ...box([wx - 0.165, 1.21, 0.49], [wx + 0.165, 1.275, 0.53], snowMat),
    );
  }

  // Cozy side glowing mullioned windows on +x and -x walls (warm light from every angle!)
  for (const s of [-1, 1]) {
    const sx = 0.5 + s * 0.745;
    out.push(
      ...box([sx - 0.03, 0.34, 0.54], [sx + 0.03, 0.66, 0.84], darkTimberMat),
      ...box([sx + s * 0.015, 0.37, 0.57], [sx + s * 0.04, 0.63, 0.81], warmGlowMat),
      ...beam([sx + s * 0.042, 0.5, 0.57], [sx + s * 0.042, 0.5, 0.81], 0.02, darkTimberMat),
      ...beam([sx + s * 0.042, 0.37, 0.69], [sx + s * 0.042, 0.63, 0.69], 0.02, darkTimberMat),
      ...box([sx - 0.03, 0.32, 0.5], [sx + s * 0.065, 0.68, 0.545], snowMat),
    );
  }

  // Neat stack of split cedar firewood logs tucked beside the +x foundation
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3 - r; c++) {
      const ly = -0.02 + c * 0.085 + r * 0.042;
      const lz = 0.275 + r * 0.072;
      out.push(
        ...horizontalLog([1.25, ly, lz], [1.41, ly, lz], 0.038, 6, cedarLogMat, cutEndWoodMat),
      );
    }
  }

  return clampXY(out, 2, 2);
}

// ---------------------------------------------------------------------------
// 11. Stillwater Frozen Ice Fountain (`winter-weir-fountain`, 1x1, height 3)
// ---------------------------------------------------------------------------
function frozenFountain(): Mesh {
  const out: Mesh = [
    // Fluted alpine river-stone & snow-rimmed scalloped basin (18-seg smooth revolution!)
    ...turn(
      0,
      0,
      [
        [0, 0.355, alpineStoneMat],
        [0.085, 0.385, alpineStoneMat],
        [0.195, 0.445, alpineStoneMat],
        [0.245, 0.455, snowMat],
        [0.275, 0.42, snowDriftMat],
        [0.265, 0.37, glacialIceMat],
      ],
      18,
    ),
    // 9 carved stone exterior ribs/flutes around the scalloped basin wall
    ...Array.from({ length: 9 }, (_, i) => {
      const a = (i * Math.PI * 2) / 9;
      return beam(
        [Math.cos(a) * 0.37, Math.sin(a) * 0.37, 0.05],
        [Math.cos(a) * 0.445, Math.sin(a) * 0.445, 0.225],
        0.036,
        alpineStoneMat,
      );
    }).flat(),
    // Asymmetric sculpted snowdrift mound resting on one rim shoulder (reinforces 90° asymmetry!)
    ...ellipsoid([-0.26, 0.28, 0.26], [0.14, 0.13, 0.055], snowMat, 7),
    ...ellipsoid([0.34, -0.14, 0.055], [0.13, 0.12, 0.06], snowDriftMat, 7),

    // Mirror-smooth frozen glacial-blue ice pool with delicate pale frost cracks
    ...cylinder(0, 0, 0.225, 0.25, 0.375, 0.375, 18, frozenPoolMat),

    // Carved ice-encrusted central alpine pedestal with mid splash tier & brass nozzle crown
    ...turn(
      0,
      0,
      [
        [0.24, 0.145, alpineStoneMat],
        [0.34, 0.115, deepGlacialIceMat],
        [0.54, 0.082, glacialIceMat],
        [0.585, 0.165, snowMat],
        [0.625, 0.15, glacialIceMat],
        [0.66, 0.072, deepGlacialIceMat],
        [0.88, 0.052, glacialIceMat],
        [0.92, 0.068, brassMat],
        [0.96, 0.035, brassMat],
      ],
      12,
    ),
    // Frozen crystalline apex spire jet leaping vertically from the brass nozzle
    ...crystalShard([0, 0, 0.95], [0, 0, 1.14], 0.044, icicleMat, glacialIceMat),
  ];

  // 7 graceful sweeping parabolic frozen arcs of translucent crystalline ice water jets
  // + hanging icicle stalactites (7-fold symmetry ensures clear asymmetry on every 90° turn!)
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7 + 0.18;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = (r: number, z: number): Vec3 => [r * ca, r * sa, z];
    const jetMat = i % 2 === 0 ? glacialIceMat : icicleMat;
    out.push(
      ...line(
        [p(0.035, 0.93), p(0.11, 1.03), p(0.205, 0.93), p(0.285, 0.65), p(0.325, 0.25)],
        0.042,
        jetMat,
      ),
      // Hanging crystal icicle stalactite dripping from the mid splash bowl & jet arc
      ...icicle(0.155 * ca, 0.155 * sa, 0.59, 0.14 + (i % 3) * 0.04, 0.022),
      ...icicle(0.255 * ca, 0.255 * sa, 0.8, 0.15 + ((i + 1) % 3) * 0.045, 0.02),
      // Frozen crystal splash droplet where the jet strikes the ice pool
      ...ellipsoid([0.325 * ca, 0.325 * sa, 0.265], [0.035, 0.035, 0.032], snowDriftMat, 6),
    );
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 12. Victorian Cranberry Sleigh (`winter-weir-sleigh`, 1x1, height 2)
// ---------------------------------------------------------------------------
function sleigh(): Mesh {
  const sideRail = (y: number): Vec3[] => [
    [-0.38, y, 0.23],
    [-0.41, y, 0.66],
    [-0.31, y, 0.69],
    [-0.19, y, 0.54],
    [0.02, y, 0.37],
    [0.26, y, 0.41],
    [0.39, y, 0.58],
    [0.43, y, 0.55],
    [0.36, y, 0.23],
  ];

  const out: Mesh = [
    // Subtle fresh snow-track ski cushions grounding the brass runners
    ...[-0.245, 0.245].flatMap((y) => [
      ...box([-0.41, y - 0.045, 0], [0.38, y + 0.045, 0.032], snowDriftMat),
      // Sweeping burnished-brass scroll runners curling up into tight Victorian swan-neck front scrolls!
      ...line(
        [
          [-0.44, y, 0.085],
          [-0.38, y, 0.042],
          [0.24, y, 0.042],
          [0.39, y, 0.095],
          [0.46, y, 0.205],
          [0.445, y, 0.32],
          [0.37, y, 0.355],
          [0.33, y, 0.295],
        ],
        0.04,
        brassMat,
      ),
      // Curved wrought-iron scroll stanchions supporting the sleigh carriage
      ...line(
        [
          [-0.25, y, 0.055],
          [-0.28, y, 0.14],
          [-0.22, y, 0.235],
        ],
        0.036,
        wroughtIronMat,
      ),
      ...line(
        [
          [0.18, y, 0.055],
          [0.22, y, 0.14],
          [0.16, y, 0.235],
        ],
        0.036,
        wroughtIronMat,
      ),

      // Glossy cranberry-red lacquered wooden side panel (outer + inner surface thickness!)
      ...polygon(sideRail(y), cranberryLacquerMat),
      ...polygon(sideRail(y * 0.9), cranberryLacquerMat),
      // Gleaming burnished-brass S-curve top-rail trim beading tracing the entire silhouette
      ...line(sideRail(y).slice(1, 8), 0.042, brassMat),
    ]),

    // Brass runner cross-bars tying left & right runners together
    ...beam([-0.25, -0.245, 0.052], [-0.25, 0.245, 0.052], 0.03, brassMat),
    ...beam([0.18, -0.245, 0.052], [0.18, 0.245, 0.052], 0.03, brassMat),

    // High curved scrolled backrest & sweeping curved front dashboard in glossy cranberry lacquer
    ...loft(sideRail(-0.245).slice(0, 3), sideRail(0.245).slice(0, 3), cranberryLacquerMat),
    ...loft(sideRail(-0.22).slice(0, 3), sideRail(0.22).slice(0, 3), cranberryLacquerMat),
    ...beam([-0.31, -0.245, 0.69], [-0.31, 0.245, 0.69], 0.044, brassMat),
    ...loft(sideRail(-0.245).slice(5, 9), sideRail(0.245).slice(5, 9), cranberryLacquerMat),
    ...beam([0.39, -0.245, 0.58], [0.39, 0.245, 0.58], 0.042, brassMat),

    // Warm planked oak floorboard & footrest cleat
    ...box([-0.36, -0.23, 0.205], [0.36, 0.23, 0.27], oakPlankMat),
    ...box([0.18, -0.21, 0.265], [0.24, 0.21, 0.305], darkTimberMat),

    // Plush evergreen-velvet tufted seat cushion & backrest pad
    ...box([-0.31, -0.215, 0.265], [-0.04, 0.215, 0.385], velvetGreenMat),
    ...ellipsoid([-0.175, 0, 0.385], [0.135, 0.21, 0.042], velvetGreenMat, 10),
    ...rotateY(
      box([-0.365, -0.205, 0.37], [-0.29, 0.205, 0.625], velvetGreenMat),
      -0.14,
      -0.33,
      0.48,
    ),

    // Folded cream-and-tartan wool lap blanket draped casually across seat & over +y rail!
    ...loft(
      [
        [-0.24, -0.1, 0.43],
        [-0.02, -0.1, 0.435],
        [0.14, -0.09, 0.335],
        [0.2, -0.08, 0.275],
      ],
      [
        [-0.24, 0.22, 0.425],
        [-0.02, 0.235, 0.43],
        [0.14, 0.21, 0.33],
        [0.2, 0.19, 0.275],
      ],
      tartanBlanketMat,
    ),
    // Draped blanket cuff hanging softly over the +y side rail
    ...quad(
      [
        [-0.19, 0.235, 0.43],
        [0.05, 0.235, 0.415],
        [0.04, 0.268, 0.275],
        [-0.18, 0.268, 0.295],
      ],
      tartanBlanketMat,
    ),

    // Gleaming burnished-brass sleigh bells strung along the curved front dashboard!
    ...[-0.18, -0.09, 0, 0.09, 0.18].flatMap((by) =>
      ellipsoid([0.425, by, 0.545], [0.026, 0.026, 0.028], brassMat, 6),
    ),
    ...beam([0.41, -0.21, 0.555], [0.41, 0.21, 0.555], 0.016, cranberryKnitMat),
  ];

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// Exported Winter (`winter-weir`) Scenery Model Registry
// ---------------------------------------------------------------------------
export const WINTER_MODELS: Readonly<Record<string, () => Mesh>> = {
  'winter-weir-small': gauge,
  'winter-weir-large': spillgate,
  'winter-weir-wall': chaletWall,
  'winter-weir-roof': chaletRoof,
  'winter-weir-palace': palace,
  'winter-weir-snowman': snowman,
  'winter-weir-fir': evergreen,
  'winter-weir-lantern': candyLamp,
  'winter-weir-arch': iceArch,
  'winter-weir-cabin': cabin,
  'winter-weir-fountain': frozenFountain,
  'winter-weir-sleigh': sleigh,
};
