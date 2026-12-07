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
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { ellipsoid, line } from './landmark-mesh';

type Rgb = readonly [number, number, number];

/** Unit vector toward upper-left warm sun (matches tools/sprites/raster.ts LIGHT). */
const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;
const INV_SQRT6 = 1 / Math.sqrt(6);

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

function norm3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Smooth 3D Hermite value noise in [-1, 1] for geological strata, scales, ash clouds & bone grain. */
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

/** Clamps all mesh vertices strictly inside the placement footprint `[width, depth]` with `z >= 0`. */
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
// PR #340 Pre-Rendered 3D Miniature Procedural Materials (`amber-quarry`)
// Note: Inside `rgbShader([x, y, z], normal, ndotl)`, `z` is in HEIGHT LEVELS
// (`0` .. `item.height - 0.2`) and `(x, y)` rotates with camera quarter-turns.
// ---------------------------------------------------------------------------

/** Stratified dark volcanic shale with fractured slate bedding & optional mossy top ledges. */
function makeShaleMaterial(seed: number, mossy = true): Material {
  return material(ramp('animal-slate'), {
    levelBias: -1,
    finish: 'masonry',
    rgbShader: ([x, y, z], normal) => {
      const warp = noise3(x * 3.4, y * 3.4, z * 1.9, seed) * 0.42;
      const band = Math.sin((z * 5.2 + warp * 2.4) * Math.PI);
      const crack = Math.abs(noise3(x * 8.5, y * 8.5, z * 5.2, seed + 13));
      const grit = hash2(Math.floor(x * 48 + z * 19), Math.floor(y * 48 - z * 17), seed + 29) - 0.5;
      let t = clamp01(0.46 + band * 0.22 + grit * 0.16);
      if (crack < 0.09) t *= 0.55;
      let rgb =
        t < 0.5
          ? mixRgb([36, 40, 50], [64, 68, 78], t * 2)
          : mixRgb([64, 68, 78], [98, 96, 100], (t - 0.5) * 2);
      // Warm iron-mineral flecks inside cleavage planes
      const vein = noise3(x * 5.5, y * 5.5, z * 3.8, seed + 41);
      if (vein > 0.56) rgb = mixRgb(rgb, [112, 82, 56], (vein - 0.56) * 1.4);
      if (mossy && normal[2] > 0.55) {
        const mossPatch = noise3(x * 4.6, y * 4.6, z * 2.2, seed + 61);
        if (mossPatch > 0.05) {
          const m = clamp01((normal[2] - 0.55) * 2.4 * (mossPatch + 0.15));
          const mossTone = mixRgb([44, 76, 36], [88, 122, 54], clamp01(0.5 + grit * 1.8));
          rgb = mixRgb(rgb, mossTone, m * 0.72);
        }
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** Warm fossil-bearing quarry limestone with sedimentary strata & pitted grain. */
function makeLimestoneMaterial(seed: number, mossy = false): Material {
  return material(ramp('paving'), {
    finish: 'masonry',
    rgbShader: ([x, y, z], normal) => {
      const warp = noise3(x * 2.8, y * 2.8, z * 1.6, seed) * 0.35;
      const strata = Math.sin((z * 4.4 + warp * 2.2) * Math.PI);
      const pit = noise3(x * 11, y * 11, z * 6.5, seed + 17);
      const fine = hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 21), seed + 31) - 0.5;
      let t = clamp01(0.52 + strata * 0.2 + pit * 0.14 + fine * 0.14);
      if (Math.abs(pit) < 0.07) t *= 0.72;
      let rgb =
        t < 0.5
          ? mixRgb([122, 108, 86], [166, 150, 122], t * 2)
          : mixRgb([166, 150, 122], [206, 190, 158], (t - 0.5) * 2);
      if (mossy && normal[2] > 0.58) {
        const mp = noise3(x * 4.2, y * 4.2, z * 2.4, seed + 53);
        if (mp > 0.12) {
          rgb = mixRgb(rgb, [68, 102, 46], clamp01((mp - 0.12) * 1.5) * 0.6);
        }
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** Warm ochre quarry sandstone strata with cross-bedded amber-iron mineral bands. */
function makeSandstoneMaterial(seed: number): Material {
  return material(ramp('dirt'), {
    levelBias: 1,
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const warp = noise3(x * 3.1, y * 3.1, z * 2.0, seed) * 0.4;
      const band = Math.sin((z * 5.6 + warp * 2.5) * Math.PI);
      const fine = hash2(Math.floor(x * 46 + z * 13), Math.floor(y * 46), seed + 23) - 0.5;
      const t = clamp01(0.5 + band * 0.26 + fine * 0.14);
      const rgb =
        t < 0.5
          ? mixRgb([124, 78, 44], [176, 120, 66], t * 2)
          : mixRgb([176, 120, 66], [220, 168, 96], (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** Translucent golden-honey amber crystal with warm luminous subsurface depth & crisp facets. */
function makeAmberCrystalMaterial(seed: number, bright = false): Material {
  return material(ramp(bright ? 'yellow' : 'orange'), {
    levelBias: 1,
    finish: 'glass',
    rgbShader: ([x, y, z], normal, ndotl) => {
      const depthNoise = noise3(x * 6.5, y * 6.5, z * 4.2, seed);
      const bubble = hash2(Math.floor(x * 52 + z * 29), Math.floor(y * 52 - z * 23), seed + 19);
      const vdot = Math.abs((normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6);
      // Warm internal transmission: center facets glow honey-gold while grazing edges deepen to cognac
      const innerGlow = clamp01(0.28 + vdot * 0.46 + depthNoise * 0.2 + (bright ? 0.18 : 0));
      const sunCatch = clamp01(ndotl * 0.55 + normal[2] * 0.35);
      let rgb =
        innerGlow < 0.5
          ? mixRgb([146, 54, 12], [226, 126, 22], innerGlow * 2)
          : mixRgb([226, 126, 22], [255, 206, 72], (innerGlow - 0.5) * 2);
      rgb = mixRgb(rgb, [255, 236, 140], sunCatch * (bright ? 0.42 : 0.26));
      if (bubble > 0.94) rgb = mixRgb(rgb, [255, 246, 188], 0.55);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** Self-luminous glowing honey-amber core for exposed quarry veins & monolith crystal heart. */
const AMBER_HEART_MAT = material(ramp('yellow'), {
  levelBias: 1,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal, ndotl) => {
    const n = noise3(x * 6, y * 6, z * 4, 809);
    const wrap = clamp01((ndotl + 0.5) / 1.5);
    const t = clamp01(0.38 + wrap * 0.42 + n * 0.18 + Math.max(0, normal[2]) * 0.14);
    const rgb =
      t < 0.5
        ? mixRgb([214, 108, 18], [248, 174, 38], t * 2)
        : mixRgb([248, 174, 38], [255, 234, 122], (t - 0.5) * 2);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Museum-grade fossilized ivory-and-ochre bone with longitudinal fibrous grain & mineralized pores. */
function makeFossilBoneMaterial(seed: number, darkJoint = false): Material {
  return material(ramp(darkJoint ? 'animal-gold' : 'animal-ivory'), {
    levelBias: darkJoint ? 0 : 1,
    finish: 'paint',
    rgbShader: ([x, y, z]) => {
      const grain = noise3(x * 10, y * 10, z * 6.5, seed);
      const streak = noise3(x * 4.2, y * 16, z * 4.2, seed + 17);
      const pore = hash2(Math.floor(x * 58 + z * 23), Math.floor(y * 58 - z * 19), seed + 31);
      let t = clamp01(0.54 + grain * 0.22 + streak * 0.14 + (pore - 0.5) * 0.14);
      if (pore < 0.1) t *= 0.78;
      const rgb = darkJoint
        ? t < 0.5
          ? mixRgb([124, 96, 62], [174, 144, 100], t * 2)
          : mixRgb([174, 144, 100], [214, 186, 138], (t - 0.5) * 2)
        : t < 0.5
          ? mixRgb([166, 142, 104], [216, 198, 162], t * 2)
          : mixRgb([216, 198, 162], [244, 234, 208], (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const FOSSIL_BONE = makeFossilBoneMaterial(501, false);
const FOSSIL_JOINT = makeFossilBoneMaterial(509, true);

/** Glossy enameled ivory fossil teeth & claws. */
const FOSSIL_TOOTH = material(ramp('white'), {
  levelBias: 1,
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 16, y * 16, z * 12, 521);
    const rgb = mixRgb([224, 214, 188], [252, 248, 234], clamp01(0.55 + n * 0.35));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Dark wrought-iron museum armature & recessed orbital skull cavities. */
const IRON_ARMATURE = material(ramp('steel'), {
  levelBias: -1,
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 14, y * 14, z * 10, 533);
    const rgb = mixRgb([36, 40, 48], [68, 74, 86], clamp01(0.5 + n * 0.3));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Deep shadowed skull cavity for T-Rex orbital & antorbital fenestrae. */
const SKULL_CAVITY = material(ramp('gloom'), {
  fixedLevel: 0,
  rgbShader: () => [22, 19, 24],
});

/** Smooth 3D mottled olive-emerald-sage Brachiosaurus skin (`selfLitRgb: true` -> ZERO facets!). */
function makeSauropodSkinMaterial(belly = false): Material {
  return material(ramp(belly ? 'grass' : 'green'), {
    levelBias: belly ? 1 : 0,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal, ndotl) => {
      // Smoothly wrapped 3D directional lighting (rotation-invariant!) + fine pebbly reptilian scales
      const wrap = clamp01((ndotl + 0.48) / 1.48);
      const lambert = Math.max(0, ndotl);
      const scaleBump =
        noise3(x * 22, y * 22, z * 14, 601) * 0.55 + noise3(x * 42, y * 42, z * 26, 613) * 0.45;
      const mottle = noise3(x * 3.8, y * 3.8, z * 2.4, 629);
      const upFill = Math.max(0, normal[2]) * 0.24;
      const underBounce = Math.max(0, -normal[2]) * 0.14;
      const lightT = clamp01(
        0.18 + wrap * 0.44 + lambert * 0.32 + upFill + scaleBump * 0.08 - underBounce * 0.25,
      );

      if (belly) {
        let rgb =
          lightT < 0.5
            ? mixRgb([82, 96, 62], [148, 158, 108], lightT * 2)
            : mixRgb([148, 158, 108], [202, 206, 148], (lightT - 0.5) * 2);
        rgb = mixRgb(rgb, [118, 134, 84], clamp01(0.35 + mottle * 0.35) * 0.25);
        return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
      }

      // Rich mottled olive-emerald hide with darker botanical dorsal patches & warm sunlit ridges
      let rgb =
        lightT < 0.48
          ? mixRgb([26, 52, 34], [68, 108, 54], lightT / 0.48)
          : mixRgb([68, 108, 54], [134, 168, 84], (lightT - 0.48) / 0.52);

      // Organic darker botanical mottling along the upper back & flanks
      if (mottle > 0.06 && normal[2] > -0.2) {
        const patch = clamp01((mottle - 0.06) * 1.35) * 0.48;
        rgb = mixRgb(rgb, [34, 64, 34], patch);
      }
      // Subtle countershaded warm ochre-sage tint along lower belly transitions
      if (normal[2] < -0.15) {
        const bellyBlend = clamp01((-normal[2] - 0.15) * 1.4);
        rgb = mixRgb(rgb, [132, 144, 96], bellyBlend * 0.42);
      }
      // Subtle warm top-left sunlight catch on rounded dorsal ridges
      const sheen = lightT > 0.84 ? (lightT - 0.84) / 0.16 : 0;
      return [
        clampByte(rgb[0] + sheen * 16),
        clampByte(rgb[1] + sheen * 18),
        clampByte(rgb[2] + sheen * 8),
      ];
    },
  });
}

const SAUROPOD_SKIN = makeSauropodSkinMaterial(false);
const SAUROPOD_BELLY = makeSauropodSkinMaterial(true);
const SAUROPOD_EYE = material(ramp('yellow'), {
  levelBias: 1,
  selfLitRgb: true,
  rgbShader: (_p, _n, ndotl) => {
    const t = clamp01(0.45 + ndotl * 0.55);
    const rgb = mixRgb([196, 114, 24], [255, 224, 92], t);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Organic fluted volcanic basalt & scorched ash (ZERO bricks!) with rust mineral seams & hairline embers. */
const VOLCANO_BASALT = material(ramp('animal-slate'), {
  levelBias: -1,
  finish: 'paint',
  rgbShader: ([x, y, z], normal) => {
    const fluting = noise3(x * 7.5, y * 7.5, z * 1.4, 701);
    const ashLayer = noise3(x * 3.8, y * 3.8, z * 2.8, 719);
    const grit = hash2(Math.floor(x * 52 + z * 19), Math.floor(y * 52 - z * 17), 733) - 0.5;
    const t = clamp01(0.44 + fluting * 0.24 + ashLayer * 0.18 + grit * 0.15);
    let rgb =
      t < 0.5
        ? mixRgb([28, 28, 34], [54, 52, 58], t * 2)
        : mixRgb([54, 52, 58], [88, 80, 78], (t - 0.5) * 2);

    // Scorched iron-oxide / ochre volcanic mineral seams on slopes
    const scorch = noise3(x * 4.8, y * 4.8, z * 2.4, 751);
    if (scorch > 0.24) {
      rgb = mixRgb(rgb, [132, 66, 38], clamp01((scorch - 0.24) * 1.4) * 0.58);
    }
    // Hairline glowing magma cracks near the heated upper caldera & fracture crevices
    if (z > 1.8) {
      const crack = Math.abs(noise3(x * 9.5, y * 9.5, z * 4.5, 769));
      if (crack < 0.055 && normal[2] < 0.72) {
        const heat = clamp01((z - 1.8) / 2.2) * (1 - crack / 0.055);
        rgb = mixRgb(rgb, [242, 108, 24], heat * 0.75);
      }
    }
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Crisp Giant's-Causeway hexagonal columnar basalt with fractured slate grain & cooling joints. */
const HEX_BASALT = material(ramp('animal-slate'), {
  levelBias: -1,
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const colNoise = noise3(x * 9.0, y * 9.0, z * 2.5, 787);
    const joint = (((z * 3.1 + noise3(x * 4, y * 4, z * 2, 797) * 0.22) % 1) + 1) % 1;
    const fine = hash2(Math.floor(x * 54), Math.floor(y * 54 + z * 29), 811) - 0.5;
    let t = clamp01(0.46 + colNoise * 0.2 + fine * 0.16 + (normal[2] > 0.7 ? 0.16 : 0));
    if (joint < 0.09 && Math.abs(normal[2]) < 0.6) t *= 0.55;
    let rgb =
      t < 0.5
        ? mixRgb([28, 32, 42], [58, 64, 76], t * 2)
        : mixRgb([58, 64, 76], [96, 102, 112], (t - 0.5) * 2);
    // Faint warm ember bounce on lower faces near geothermal pool
    if (z < 1.1) {
      const glowAmt = clamp01((1.1 - z) / 1.1) * 0.24;
      rgb = mixRgb(rgb, [168, 56, 22], glowAmt);
    }
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Incandescent bubbling molten magma pool (`selfLitRgb: true` -> vibrant fiery glow!). */
const MAGMA_POOL = material(ramp('yellow'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const swirl =
      noise3(x * 8.5, y * 8.5, z * 4.5, 821) * 0.62 + noise3(x * 18, y * 18, z * 9, 829) * 0.38;
    const t = clamp01(0.56 + swirl * 0.55);
    const rgb =
      t < 0.35
        ? mixRgb([154, 28, 12], [228, 86, 18], t / 0.35)
        : t < 0.72
          ? mixRgb([228, 86, 18], [255, 178, 34], (t - 0.35) / 0.37)
          : mixRgb([255, 178, 34], [255, 246, 152], (t - 0.72) / 0.28);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Sinuous glowing molten lava rivers & geothermal fissures with bright core & hot crimson edges. */
const LAVA_RIVER = material(ramp('orange'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const flow =
      noise3(x * 11, y * 11, z * 5.5, 839) * 0.6 + noise3(x * 24, y * 24, z * 11, 853) * 0.4;
    const vdot = Math.abs((normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6);
    const t = clamp01(0.28 + vdot * 0.44 + flow * 0.36);
    const rgb =
      t < 0.45
        ? mixRgb([178, 34, 14], [244, 114, 22], t / 0.45)
        : mixRgb([244, 114, 22], [255, 224, 86], (t - 0.45) / 0.55);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/**
 * Volumetric billowing smooth-shaded volcanic ash plume (`selfLitRgb: true`, ZERO grey snowballs!).
 * Soft wispy outer alpha-fringe + 3D sun-bump billowing folds + fiery caldera orange underglow.
 */
const ASH_PLUME = material(ramp('asphalt'), {
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal, ndotl) => {
    const vdot = (normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6;
    const cloudField = (px: number, py: number, pz: number): number =>
      noise3(px * 6.5, py * 6.5, pz * 4.2, 863) * 0.55 +
      noise3(px * 13.5, py * 13.5, pz * 8.8, 877) * 0.3 +
      noise3(px * 24, py * 24, pz * 16, 887) * 0.15;

    // Wispy billowing cloud perimeter cutout on grazing silhouette pixels
    if (vdot < 0.48) {
      const wisp = cloudField(x, y, z);
      if (wisp < (0.48 - vdot) * 1.15 - 0.16) return null;
    }

    const eps = 0.045;
    const c0 = cloudField(x, y, z);
    const cL = cloudField(x + LIGHT_X * eps, y + LIGHT_Y * eps, z + LIGHT_Z * eps);
    const bump = (c0 - cL) * 3.4;
    const wrap = clamp01((ndotl + 0.55) / 1.55);
    const heightT = clamp01((z - 3.6) / 3.2);
    const lightT = clamp01(0.22 + wrap * 0.42 + heightT * 0.24 + bump * 0.35 + c0 * 0.18);

    let rgb =
      lightT < 0.5
        ? mixRgb([44, 42, 50], [90, 88, 96], lightT * 2)
        : mixRgb([90, 88, 96], [156, 150, 146], (lightT - 0.5) * 2);

    // Warm fiery caldera orange-amber underglow illuminating the lower ash billows!
    const calderaProximity = clamp01(1 - (z - 3.5) / 2.2);
    const underFacing = clamp01((0.45 - normal[2]) / 1.25);
    const underGlow = calderaProximity * (0.38 + underFacing * 0.62);
    if (underGlow > 0.04) {
      rgb = mixRgb(rgb, [232, 104, 34], clamp01(underGlow * 0.78));
    }
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Smooth porous cream-and-buff dinosaur eggshell with organic terracotta/umber speckles (`selfLitRgb: true`). */
function makeEggShellMaterial(seed: number, warmTint: number): Material {
  return material(ramp(warmTint > 0.5 ? 'animal-gold' : 'animal-ivory'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal, ndotl) => {
      const wrap = clamp01((ndotl + 0.46) / 1.46);
      const lambert = Math.max(0, ndotl);
      const pore =
        (hash2(Math.floor(x * 78 + z * 37), Math.floor(y * 78 - z * 31), seed + 5) - 0.5) * 0.08;
      const speckLarge = noise3(x * 16, y * 16, z * 11, seed + 17);
      const speckSmall = noise3(x * 32, y * 32, z * 22, seed + 41);

      const shadowBase: Rgb = mixRgb([138, 126, 104], [148, 122, 92], warmTint);
      const midBase: Rgb = mixRgb([214, 198, 168], [218, 190, 148], warmTint);
      const sunBase: Rgb = mixRgb([248, 238, 214], [250, 232, 196], warmTint);

      const lightT = clamp01(
        0.16 + wrap * 0.48 + lambert * 0.34 + Math.max(0, normal[2]) * 0.14 + pore,
      );
      let rgb =
        lightT < 0.5
          ? mixRgb(shadowBase, midBase, lightT * 2)
          : mixRgb(midBase, sunBase, (lightT - 0.5) * 2);

      // Organic terracotta & umber dinosaur-egg mottling speckles (smooth, never bumpy warts!)
      if (speckLarge > 0.38) {
        const sAmt = clamp01((speckLarge - 0.38) * 2.6);
        const spotCol = mixRgb([124, 68, 42], [164, 98, 62], lightT);
        rgb = mixRgb(rgb, spotCol, sAmt * 0.72);
      } else if (speckSmall > 0.46) {
        const sAmt = clamp01((speckSmall - 0.46) * 2.8);
        const dotCol = mixRgb([94, 56, 38], [136, 84, 54], lightT);
        rgb = mixRgb(rgb, dotCol, sAmt * 0.68);
      }
      // Gentle matte eggshell highlight
      const spec = lightT > 0.86 ? (lightT - 0.86) / 0.14 : 0;
      return [
        clampByte(rgb[0] + spec * 14),
        clampByte(rgb[1] + spec * 12),
        clampByte(rgb[2] + spec * 8),
      ];
    },
  });
}

/** Diamond-scaled bronze prehistoric cycad trunk bark. */
const CYCAD_ARMOR_TRUNK = material(ramp('animal-chestnut'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const ang = Math.atan2(y, x);
    // Overlapping diamond leaf-scar armor pattern characteristic of prehistoric cycads
    const u = ((ang / (Math.PI * 2)) * 9 + z * 3.6) % 1;
    const v = ((ang / (Math.PI * 2)) * 9 - z * 3.6) % 1;
    const uu = u < 0 ? u + 1 : u;
    const vv = v < 0 ? v + 1 : v;
    const seam = Math.min(uu, 1 - uu, vv, 1 - vv);
    const grain = noise3(x * 16, y * 16, z * 10, 911);
    let t = clamp01(0.52 + grain * 0.22);
    if (seam < 0.14) t *= 0.46;
    else if (seam > 0.36) t = Math.min(1, t + 0.16);
    const rgb =
      t < 0.5
        ? mixRgb([56, 36, 22], [104, 68, 38], t * 2)
        : mixRgb([104, 68, 38], [150, 106, 58], (t - 0.5) * 2);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Weathered barked cedar stakes, quarry shoring timbers & woven nest branches (reuses botanicalBarkMaterial!). */
const CEDAR_BARK = botanicalBarkMaterial('wood', [46, 31, 21], [82, 56, 36], [116, 82, 52], {
  seed: 719,
});

/** Braided hemp lashing rope for hut walls, excavation bracing & thatch ridge bindings. */
const HEMP_LASHING = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const twist = Math.sin((x + y) * 34 + z * 28);
    const t = clamp01(0.52 + twist * 0.24);
    const rgb = mixRgb([112, 86, 52], [184, 150, 96], t);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Prehistoric dark loam-and-shale soil mound. */
const QUARRY_EARTH = material(ramp('dirt'), {
  levelBias: -1,
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 9, y * 9, z * 6, 941);
    const fine = hash2(Math.floor(x * 48), Math.floor(y * 48), 947) - 0.5;
    const t = clamp01(0.46 + n * 0.26 + fine * 0.16);
    const rgb = mixRgb([52, 40, 30], [98, 76, 50], t);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Rugged split amber-ochre, warm terracotta & dark-shale roof slates with directional cleavage grain. */
function makeSplitSlateMaterial(
  fallback: string,
  darkRgb: Rgb,
  midRgb: Rgb,
  lightRgb: Rgb,
  seed: number,
): Material {
  return material(ramp(fallback), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const cleave = noise3(x * 16, y * 7, z * 12, seed);
      const streak = noise3(x * 28, y * 10, z * 20, seed + 17);
      const fine = hash2(Math.floor(x * 52 + z * 23), Math.floor(y * 42), seed + 31) - 0.5;
      const t = clamp01(0.48 + cleave * 0.24 + streak * 0.14 + fine * 0.14);
      const rgb =
        t < 0.5 ? mixRgb(darkRgb, midRgb, t * 2) : mixRgb(midRgb, lightRgb, (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const SLATE_AMBER = makeSplitSlateMaterial(
  'orange',
  [124, 68, 30],
  [174, 108, 46],
  [212, 146, 68],
  961,
);
const SLATE_TERRA = makeSplitSlateMaterial(
  'brick',
  [106, 48, 36],
  [150, 74, 52],
  [186, 104, 72],
  971,
);
const SLATE_SHALE = makeSplitSlateMaterial(
  'animal-slate',
  [44, 48, 58],
  [74, 78, 90],
  [108, 110, 118],
  983,
);

/** Rounded mottled river-flint fieldstones for prehistoric hut walls. */
function makeFlintCobbleMaterial(
  fallback: string,
  darkRgb: Rgb,
  lightRgb: Rgb,
  seed: number,
): Material {
  return material(ramp(fallback), {
    finish: 'paint',
    rgbShader: ([x, y, z]) => {
      const mottle = noise3(x * 12, y * 12, z * 9, seed);
      const speck = hash2(Math.floor(x * 56), Math.floor(y * 56 + z * 31), seed + 19) - 0.5;
      const t = clamp01(0.5 + mottle * 0.32 + speck * 0.16);
      const rgb = mixRgb(darkRgb, lightRgb, t);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const FLINT_GREY = makeFlintCobbleMaterial('stone', [72, 76, 84], [134, 136, 140], 1013);
const FLINT_TAN = makeFlintCobbleMaterial('paving', [118, 104, 84], [178, 160, 130], 1021);
const FLINT_OCHRE = makeFlintCobbleMaterial('animal-gold', [124, 92, 58], [182, 144, 96], 1031);

/** Thick bundled golden-ochre & weathered-brown prehistoric reed thatch with crisp fibrous striations. */
function makeReedThatchMaterial(fallback: string, warmBias: number, seed: number): Material {
  return material(ramp(fallback), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      // Longitudinal reed stalks flowing down the roof slope
      const stalk = Math.sin(y * 62 + noise3(x * 7, y * 16, z * 9, seed) * 2.4);
      const bundle = noise3(x * 8, y * 5.5, z * 6.5, seed + 13);
      const fine = hash2(Math.floor(x * 36 + z * 22), Math.floor(y * 68), seed + 29) - 0.5;
      const t = clamp01(0.48 + stalk * 0.22 + bundle * 0.2 + fine * 0.16 + warmBias * 0.12);
      const rgb =
        t < 0.48
          ? mixRgb([98, 68, 34], [166, 126, 58], t / 0.48)
          : mixRgb([166, 126, 58], [224, 184, 92], (t - 0.48) / 0.52);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const THATCH_GOLD = makeReedThatchMaterial('animal-gold', 0.25, 1051);
const THATCH_BRIGHT = makeReedThatchMaterial('yellow', 0.55, 1061);
const THATCH_DARK = makeReedThatchMaterial('timber', -0.25, 1069);

/** Fossilized amber-trapped prehistoric insect silhouette (deep obsidian-mahogany). */
const INSECT_FOSSIL = material(ramp('gloom'), {
  fixedLevel: 1,
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 26, y * 26, z * 26, 1091);
    const rgb = mixRgb([34, 16, 10], [72, 32, 16], clamp01(0.45 + n * 0.35));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

const SHALE_MOSSY = makeShaleMaterial(111, true);
const SHALE_DRY = makeShaleMaterial(127, false);
const LIMESTONE = makeLimestoneMaterial(139, false);
const LIMESTONE_MOSSY = makeLimestoneMaterial(151, true);
const SANDSTONE = makeSandstoneMaterial(163);
const AMBER_CRYSTAL = makeAmberCrystalMaterial(179, false);
const AMBER_BRIGHT = makeAmberCrystalMaterial(191, true);

/** Prehistoric lush fern foliage pair (reusing `botanicalFoliageMaterial`!). */
function makeFernMats(
  zMin: number,
  zMax: number,
  canopyR: number,
  seed: number,
): { top: Material; under: Material } {
  return {
    top: botanicalFoliageMaterial('green', [20, 42, 18], [52, 96, 40], [108, 158, 68], {
      seed,
      zMin,
      zMax,
      freq: 18.0,
      canopyR,
      fringe: 0.42,
      accentRgb: [138, 146, 56],
      accentStrength: 0.14,
    }),
    under: botanicalFoliageMaterial('grass', [14, 30, 14], [36, 68, 28], [72, 114, 48], {
      seed: seed + 7,
      zMin,
      zMax,
      freq: 17.5,
      canopyR,
      fringe: 0.38,
      shadeShift: -0.15,
    }),
  };
}

// ---------------------------------------------------------------------------
// Sculpting Geometry Primitives
// ---------------------------------------------------------------------------

interface TubeStation {
  readonly p: Vec3;
  readonly rx: number;
  readonly ry: number;
  readonly mat?: Material;
}

/**
 * Continuous smooth multi-station lofted elliptical tube along a 3D spine curve.
 * Uses parallel-transport framing so curves never kink or twist abruptly.
 */
function sculptTube(
  stations: readonly TubeStation[],
  segments: number,
  defaultMat: Material,
  options: { capStart?: boolean; capEnd?: boolean } = {},
): Mesh {
  if (stations.length < 2) return [];
  const rings: Vec3[][] = [];
  let prevU: Vec3 | null = null;
  let prevDir: Vec3 | null = null;

  for (let s = 0; s < stations.length; s++) {
    const curr = stations[s]!;
    const a = stations[Math.max(0, s - 1)]!.p;
    const b = stations[Math.min(stations.length - 1, s + 1)]!.p;
    const dir = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);

    let u: Vec3;
    if (!prevU || !prevDir) {
      const ref: Vec3 = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      u = norm3(cross3(dir, ref));
    } else {
      // Project previous lateral vector onto plane perpendicular to new tangent
      const dot = prevU[0] * dir[0] + prevU[1] * dir[1] + prevU[2] * dir[2];
      const proj: Vec3 = [
        prevU[0] - dir[0] * dot,
        prevU[1] - dir[1] * dot,
        prevU[2] - dir[2] * dot,
      ];
      const len = Math.hypot(proj[0], proj[1], proj[2]);
      if (len > 1e-4) {
        u = [proj[0] / len, proj[1] / len, proj[2] / len];
      } else {
        const ref: Vec3 = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
        u = norm3(cross3(dir, ref));
      }
    }
    const v = norm3(cross3(u, dir));
    prevU = u;
    prevDir = dir;

    const ring: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const ang = (i / segments) * Math.PI * 2;
      const cu = Math.cos(ang) * curr.rx;
      const sv = Math.sin(ang) * curr.ry;
      ring.push([
        curr.p[0] + u[0] * cu + v[0] * sv,
        curr.p[1] + u[1] * cu + v[1] * sv,
        curr.p[2] + u[2] * cu + v[2] * sv,
      ]);
    }
    rings.push(ring);
  }

  const out: Mesh = [];
  for (let s = 0; s + 1 < rings.length; s++) {
    const r0 = rings[s]!;
    const r1 = rings[s + 1]!;
    const mat = stations[s]!.mat ?? defaultMat;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([r0[i]!, r0[j]!, r1[j]!, r1[i]!], mat));
    }
  }
  if (options.capStart !== false) {
    out.push(...polygon([...rings[0]!].reverse(), stations[0]!.mat ?? defaultMat));
  }
  if (options.capEnd !== false) {
    out.push(
      ...polygon(rings[rings.length - 1]!, stations[stations.length - 1]!.mat ?? defaultMat),
    );
  }
  return out;
}

/** High-segment smooth ovoid/egg with optional asymmetric taper (narrower top pole for eggs!). */
function smoothOvoid(
  center: Vec3,
  radius: Vec3,
  mat: Material,
  segments = 14,
  bands = 8,
  topTaper = 0.24,
): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radius;
  const rings: Vec3[][] = [];
  for (let b = 1; b < bands; b++) {
    const phi = (b / bands) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    // cosP = +1 at bottom, -1 at top; narrow upper half when topTaper > 0
    const taper = 1 - topTaper * Math.max(0, -cosP);
    const ring: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      ring.push([
        cx + Math.cos(theta) * rx * sinP * taper,
        cy + Math.sin(theta) * ry * sinP * taper,
        cz - cosP * rz,
      ]);
    }
    rings.push(ring);
  }
  const bottomPole: Vec3 = [cx, cy, cz - rz];
  const topPole: Vec3 = [cx, cy, cz + rz];
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push({ v: [rings[0]![j]!, rings[0]![i]!, bottomPole], material: mat });
  }
  for (let b = 0; b + 1 < rings.length; b++) {
    const lo = rings[b]!;
    const hi = rings[b + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  const topRing = rings[rings.length - 1]!;
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push({ v: [topRing[i]!, topRing[j]!, topPole], material: mat });
  }
  return out;
}

/** Craggy irregular organic rock slab with beveled top table & stratified rocky sides. */
function rockSlab(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rx: number,
  ry: number,
  sides: number,
  mat: Material,
  seed: number,
  topScale = 0.82,
): Mesh {
  const ring = (z: number, sx: number, sy: number, jit: number): Vec3[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2 + (seed % 5) * 0.27;
      const w = 1 + (hash2(i, seed, 17) - 0.5) * jit;
      const dz = (hash2(i, seed, 31) - 0.5) * (z1 - z0) * 0.14;
      return [cx + Math.cos(a) * sx * w, cy + Math.sin(a) * sy * w, Math.max(0, z + dz)];
    });
  const lo = ring(z0, rx, ry, 0.24);
  const mid = ring(z0 + (z1 - z0) * 0.62, rx * 0.96, ry * 0.96, 0.28);
  const hi = ring(z1, rx * topScale, ry * topScale, 0.22);
  const out: Mesh = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    out.push(
      ...quad([lo[i]!, lo[j]!, mid[j]!, mid[i]!], mat),
      ...quad([mid[i]!, mid[j]!, hi[j]!, hi[i]!], mat),
    );
  }
  out.push(...polygon(hi, mat));
  return out;
}

/** Faceted translucent hexagonal golden-amber crystal spire with beveled shoulders & pointed tip. */
function amberCrystal(
  base: Vec3,
  tip: Vec3,
  radius: number,
  bodyMat: Material = AMBER_CRYSTAL,
  brightMat: Material = AMBER_BRIGHT,
  twist = 0,
): Mesh {
  const dir = norm3([tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]]);
  const ref: Vec3 = Math.abs(dir[2]) > 0.92 ? [1, 0, 0] : [0, 0, 1];
  const u = norm3(cross3(dir, ref));
  const v = norm3(cross3(dir, u));
  const sides = 6;
  const ring = (t: number, r: number): Vec3[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = twist + (i / sides) * Math.PI * 2;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      return [
        base[0] + (tip[0] - base[0]) * t + u[0] * c + v[0] * s,
        base[1] + (tip[1] - base[1]) * t + u[1] * c + v[1] * s,
        base[2] + (tip[2] - base[2]) * t + u[2] * c + v[2] * s,
      ];
    });
  const bot = ring(0, radius * 0.84);
  const waist = ring(0.42, radius * 1.04);
  const shoulder = ring(0.76, radius * 0.88);
  const out: Mesh = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const sideMat = i % 3 === 0 ? brightMat : bodyMat;
    const tipMat = i % 2 === 0 ? brightMat : bodyMat;
    out.push(
      ...quad([bot[i]!, bot[j]!, waist[j]!, waist[i]!], bodyMat),
      ...quad([waist[i]!, waist[j]!, shoulder[j]!, shoulder[i]!], sideMat),
      { v: [shoulder[i]!, shoulder[j]!, tip], material: tipMat },
    );
  }
  return out;
}

/** Lush arched prehistoric fern rosette using `botanicalFoliageMaterial` + `leafCluster` heart. */
function fernTuft(
  cx: number,
  cy: number,
  cz: number,
  size: number,
  mats: { top: Material; under: Material },
  seed: number,
  frondCount = 6,
): Mesh {
  const out: Mesh = [
    ...leafCluster(
      [cx, cy, cz + size * 0.14],
      [size * 0.36, size * 0.36, size * 0.24],
      mats.top,
      mats.under,
      seed,
      7,
    ),
  ];
  for (let i = 0; i < frondCount; i++) {
    const a = (i / frondCount) * Math.PI * 2 + (seed % 7) * 0.42;
    const len = size * (0.85 + (hash2(i, seed, 7) - 0.5) * 0.28);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;
    const pt = (along: number, across: number, up: number): Vec3 => [
      cx + ca * along * len + px * across * len,
      cy + sa * along * len + py * across * len,
      cz + up * len,
    ];
    // Sculpted arched double-tapered fern frond blade
    const p0 = pt(0.05, 0, 0.06);
    const p1L = pt(0.42, -0.17, 0.34);
    const p1R = pt(0.42, 0.17, 0.34);
    const p1M = pt(0.42, 0, 0.39);
    const p2L = pt(0.76, -0.11, 0.24);
    const p2R = pt(0.76, 0.11, 0.24);
    const p2M = pt(0.76, 0, 0.28);
    const tip = pt(1.0, 0, 0.03);
    const m = i % 2 === 0 ? mats.top : mats.under;
    out.push(
      ...quad([p0, p1M, p2M, p2L], m),
      ...quad([p0, p1L, p2L, p1M], m),
      ...quad([p0, p1M, p1R, p2R], mats.top),
      { v: [p2L, p2M, tip], material: m },
      { v: [p2M, p2R, tip], material: mats.top },
    );
  }
  return out;
}

/** Shared two-tier stratified quarry museum plinth for the 3×2 T-Rex & Sauropod exhibits. */
function museumPlinth(seed: number, fernMats: { top: Material; under: Material }): Mesh {
  const out: Mesh = [
    // Lower dark volcanic shale footing
    ...box([-0.47, -0.47, 0], [2.47, 1.47, 0.072], SHALE_MOSSY),
    // Upper fossil-limestone exhibition slab
    ...box([-0.43, -0.43, 0.072], [2.43, 1.43, 0.152], LIMESTONE_MOSSY),
    // Stepped ochre sandstone border trim strips
    ...box([-0.445, -0.445, 0.058], [2.445, -0.37, 0.095], SANDSTONE),
    ...box([-0.445, 1.37, 0.058], [2.445, 1.445, 0.095], SANDSTONE),
    ...box([-0.445, -0.445, 0.058], [-0.37, 1.445, 0.095], SANDSTONE),
    ...box([2.37, -0.445, 0.058], [2.445, 1.445, 0.095], SANDSTONE),
    // Embedded ammonite/fossil boulders & amber specimen accent on deck corners
    ...rockSlab(-0.28, 0.04, 0.145, 0.24, 0.15, 0.12, 7, LIMESTONE, seed + 1),
    ...rockSlab(2.22, 1.18, 0.145, 0.26, 0.16, 0.14, 7, SHALE_MOSSY, seed + 2),
    ...rockSlab(0.14, 1.24, 0.145, 0.22, 0.14, 0.12, 7, SANDSTONE, seed + 3),
    ...ellipsoid([0.14, 1.24, 0.23], [0.068, 0.058, 0.032], FOSSIL_JOINT, 8),
    ...amberCrystal(
      [2.24, 1.15, 0.22],
      [2.32, 1.22, 0.44],
      0.045,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.3,
    ),
    // Lush prehistoric fern clusters framing plinth corners
    ...fernTuft(-0.28, 1.2, 0.15, 0.24, fernMats, seed + 11, 5),
    ...fernTuft(2.24, -0.24, 0.15, 0.25, fernMats, seed + 23, 5),
    ...fernTuft(2.14, 1.24, 0.15, 0.21, fernMats, seed + 37, 5),
    ...leafCluster(
      [0.02, -0.3, 0.2],
      [0.16, 0.14, 0.09],
      fernMats.top,
      fernMats.under,
      seed + 41,
      7,
    ),
  ];
  return out;
}

// ---------------------------------------------------------------------------
// 1. amber-quarry-small (`outcrop`, 1×1, height 2 -> z_shader ∈ [0, 1.8])
// ---------------------------------------------------------------------------
function outcrop(): Mesh {
  const fernMats = makeFernMats(0.2, 1.1, 0.56, 1101);
  const out: Mesh = [
    // Stratified dark volcanic shale & mossy limestone outcrop layers
    ...rockSlab(-0.04, -0.02, 0, 0.18, 0.44, 0.4, 8, SHALE_MOSSY, 1111, 0.86),
    ...rockSlab(0.08, -0.08, 0.04, 0.24, 0.32, 0.29, 7, LIMESTONE_MOSSY, 1117, 0.8),
    ...rockSlab(-0.16, 0.12, 0.03, 0.22, 0.26, 0.24, 7, SHALE_DRY, 1123, 0.78),
    ...rockSlab(0.18, 0.18, 0.0, 0.15, 0.22, 0.19, 6, SANDSTONE, 1129, 0.76),
    // Bursting faceted translucent golden-honey & deep-amber crystal spires
    ...amberCrystal(
      [-0.12, -0.08, 0.14],
      [-0.18, -0.14, 0.735],
      0.145,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.2,
    ),
    ...amberCrystal(
      [0.14, -0.04, 0.16],
      [0.26, -0.1, 0.58],
      0.115,
      AMBER_BRIGHT,
      AMBER_HEART_MAT,
      -0.4,
    ),
    ...amberCrystal(
      [0.02, 0.16, 0.14],
      [0.06, 0.29, 0.49],
      0.105,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.65,
    ),
    ...amberCrystal(
      [-0.24, 0.08, 0.12],
      [-0.36, 0.16, 0.39],
      0.072,
      AMBER_BRIGHT,
      AMBER_HEART_MAT,
      0.1,
    ),
    ...amberCrystal(
      [0.04, -0.22, 0.12],
      [0.1, -0.34, 0.36],
      0.068,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      -0.8,
    ),
    // Lush prehistoric fern tufts & moss cushions tucked into the shale crevices
    ...fernTuft(0.24, 0.2, 0.12, 0.21, fernMats, 1141, 6),
    ...fernTuft(-0.24, -0.22, 0.11, 0.19, fernMats, 1151, 5),
    ...leafCluster([-0.06, 0.26, 0.17], [0.13, 0.11, 0.08], fernMats.top, fernMats.under, 1163, 7),
  ];
  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 2. amber-quarry-large (`quarry`, 2×1, height 4 -> z_shader ∈ [0, 3.8])
// ---------------------------------------------------------------------------
function quarry(): Mesh {
  const fernMats = makeFernMats(0.2, 3.6, 1.4, 1201);
  const out: Mesh = [
    // Broad stratified quarry floor & broken rock scree apron spanning full 2×1 footprint
    ...box([-0.48, -0.48, 0], [1.48, 0.48, 0.12], SHALE_MOSSY),
    ...rockSlab(-0.22, 0.31, 0.08, 0.26, 0.2, 0.14, 7, LIMESTONE, 1213),
    ...rockSlab(0.48, 0.34, 0.08, 0.24, 0.22, 0.12, 7, SANDSTONE, 1217),
    ...rockSlab(1.24, 0.28, 0.08, 0.27, 0.21, 0.15, 7, SHALE_DRY, 1223),
  ];

  // 5 dramatic stepped geological cliff strata rising toward the rear (-y)
  const tiers: readonly {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    z0: number;
    z1: number;
    mat: Material;
    vein?: boolean;
  }[] = [
    { x0: -0.47, x1: 1.45, y0: -0.47, y1: 0.28, z0: 0.11, z1: 0.36, mat: SHALE_DRY },
    { x0: -0.45, x1: 1.38, y0: -0.47, y1: 0.19, z0: 0.36, z1: 0.64, mat: LIMESTONE, vein: true },
    { x0: -0.42, x1: 1.26, y0: -0.47, y1: 0.1, z0: 0.64, z1: 0.94, mat: SANDSTONE },
    { x0: -0.36, x1: 1.12, y0: -0.47, y1: 0.0, z0: 0.94, z1: 1.24, mat: SHALE_MOSSY, vein: true },
    { x0: -0.28, x1: 0.92, y0: -0.47, y1: -0.1, z0: 1.24, z1: 1.54, mat: LIMESTONE_MOSSY },
  ];

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i]!;
    out.push(...box([t.x0, t.y0, t.z0], [t.x1, t.y1, t.z1], t.mat));
    // Fractured rock buttresses breaking up the straight cliff face
    const midX = t.x0 + 0.34 + i * 0.16;
    out.push(
      ...rockSlab(
        midX,
        t.y1 - 0.02,
        t.z0,
        t.z1 - 0.02,
        0.2,
        0.09,
        6,
        i % 2 ? SANDSTONE : SHALE_DRY,
        1230 + i,
      ),
      ...rockSlab(t.x1 - 0.18, t.y1 - 0.04, t.z0, t.z1 - 0.03, 0.16, 0.08, 6, LIMESTONE, 1240 + i),
    );
    // Exposed gleaming horizontal golden-amber veins running along quarry seams!
    if (t.vein) {
      out.push(
        ...line(
          [
            [t.x0 + 0.05, t.y1 + 0.015, t.z1 - 0.05],
            [(t.x0 + t.x1) * 0.45, t.y1 + 0.022, t.z1 - 0.02],
            [t.x1 - 0.06, t.y1 + 0.014, t.z1 - 0.06],
          ],
          0.052,
          AMBER_HEART_MAT,
        ),
      );
    }
  }

  // Jutting translucent golden-amber crystal clusters bursting out of the quarry cut
  out.push(
    ...amberCrystal(
      [0.82, 0.18, 0.52],
      [0.92, 0.34, 0.96],
      0.105,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.2,
    ),
    ...amberCrystal(
      [1.06, 0.22, 0.36],
      [1.2, 0.35, 0.72],
      0.09,
      AMBER_BRIGHT,
      AMBER_HEART_MAT,
      -0.35,
    ),
    ...amberCrystal(
      [-0.14, 0.08, 0.9],
      [-0.22, 0.24, 1.28],
      0.085,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.5,
    ),
    ...amberCrystal(
      [0.32, 0.02, 1.12],
      [0.38, 0.16, 1.44],
      0.075,
      AMBER_BRIGHT,
      AMBER_HEART_MAT,
      -0.15,
    ),
  );

  // Weathered timber excavation shoring struts & hemp lashings bracing the right cliff face
  out.push(
    ...cylinder(1.26, 0.32, 0.1, 1.02, 0.042, 0.036, 7, CEDAR_BARK),
    ...cylinder(0.64, 0.32, 0.1, 1.02, 0.042, 0.036, 7, CEDAR_BARK),
    ...beam([0.6, 0.32, 0.96], [1.3, 0.32, 0.96], 0.058, CEDAR_BARK),
    ...beam([0.64, 0.32, 0.92], [0.64, 0.02, 1.06], 0.048, CEDAR_BARK),
    ...beam([1.26, 0.32, 0.92], [1.14, 0.04, 1.04], 0.048, CEDAR_BARK),
    ...beam([0.64, 0.32, 0.18], [0.95, 0.32, 0.94], 0.036, CEDAR_BARK),
    ...beam([1.26, 0.32, 0.18], [0.95, 0.32, 0.94], 0.036, CEDAR_BARK),
    // Hemp cord lashings at strut junctions
    ...cylinder(0.64, 0.32, 0.91, 0.99, 0.052, 0.052, 7, HEMP_LASHING),
    ...cylinder(1.26, 0.32, 0.91, 0.99, 0.052, 0.052, 7, HEMP_LASHING),
  );

  // Lush prehistoric ferns sprouting along the quarry ledges and top crest
  out.push(
    ...fernTuft(-0.22, -0.26, 1.52, 0.24, fernMats, 1261, 6),
    ...fernTuft(0.64, -0.24, 1.52, 0.23, fernMats, 1271, 6),
    ...fernTuft(-0.34, 0.28, 0.13, 0.22, fernMats, 1283, 5),
    ...leafCluster([0.22, -0.28, 1.55], [0.22, 0.14, 0.1], fernMats.top, fernMats.under, 1291, 7),
    ...leafCluster([1.06, -0.14, 1.24], [0.16, 0.12, 0.09], fernMats.top, fernMats.under, 1297, 7),
  );

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 3. amber-quarry-wall (`quarryWall`, edgeWall 1×1, height 2 -> z_shader ∈ [0, 1.8])
// ---------------------------------------------------------------------------
function quarryWall(): Mesh {
  const fernMats = makeFernMats(0.05, 0.7, 0.55, 1301);
  const out: Mesh = [
    // Recessed dark volcanic shale mortar core
    ...box([0.394, -0.492, 0], [0.456, 0.492, 0.64], SHALE_DRY),
  ];

  // 4 staggered courses of individually sculpted rough-hewn limestone/sandstone/shale quarry blocks
  const blockMats: readonly Material[] = [LIMESTONE, LIMESTONE_MOSSY, SANDSTONE, SHALE_MOSSY];
  for (let row = 0; row < 4; row++) {
    const z0 = row * 0.156;
    const z1 = z0 + 0.141;
    const cols = row % 2 === 0 ? 4 : 5;
    for (let i = 0; i < cols; i++) {
      const span = 0.98 / cols;
      const y0 = Math.max(-0.492, -0.49 + i * span + (row % 2 === 0 ? 0 : -0.03));
      const y1 = Math.min(0.492, y0 + span - 0.018);
      if (y1 - y0 < 0.05) continue;
      const proud = 0.008 + ((row * 5 + i * 3) % 4) * 0.005;
      const mat = blockMats[(row * 3 + i * 2) % blockMats.length]!;
      out.push(...box([0.376 - proud, y0, z0], [0.474 + proud, y1, z1], mat));
    }
  }

  // Beveled projecting amber-sandstone coping cap in 3 dressed slabs along the wall top
  for (let i = 0; i < 3; i++) {
    const y0 = -0.492 + i * 0.33;
    const y1 = Math.min(0.492, y0 + 0.316);
    out.push(
      ...box([0.362, y0, 0.635], [0.486, y1, 0.695], SANDSTONE),
      ...box(
        [0.372, y0 + 0.008, 0.695],
        [0.476, y1 - 0.008, 0.735],
        i === 1 ? AMBER_CRYSTAL : SANDSTONE,
      ),
    );
  }

  // Subtle mossy fern tuft tucked into a footing crevice (asymmetric along Y)
  out.push(
    ...leafCluster([0.39, -0.32, 0.1], [0.06, 0.1, 0.07], fernMats.top, fernMats.under, 1319, 6),
    ...leafCluster([0.46, 0.24, 0.44], [0.04, 0.07, 0.04], fernMats.top, fernMats.under, 1327, 6),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4. amber-quarry-roof (`slateRoof`, roof 1×1, height 1 -> z_shader ∈ [0, 0.8])
// ---------------------------------------------------------------------------
function slateRoof(): Mesh {
  const out: Mesh = [
    // Weathered barked timber fascia, ridge beam & sloped bargeboards
    ...beam([-0.485, -0.49, 0.028], [-0.485, 0.49, 0.028], 0.036, CEDAR_BARK),
    ...beam([0.482, -0.49, 0.316], [0.482, 0.49, 0.316], 0.04, CEDAR_BARK),
    ...beam([-0.485, -0.485, 0.032], [0.482, -0.485, 0.312], 0.032, CEDAR_BARK),
    ...beam([-0.485, 0.485, 0.032], [0.482, 0.485, 0.312], 0.032, CEDAR_BARK),
    // Solid dark under-deck sheathing so zero gaps show between rugged split slates
    ...quad(
      [
        [-0.48, -0.48, 0.022],
        [0.48, -0.48, 0.302],
        [0.48, 0.48, 0.302],
        [-0.48, 0.48, 0.022],
      ],
      SHALE_DRY,
    ),
  ];

  // 6 overlapping pitched courses × 6 staggered rugged split stone slates with bevel shadow lips
  const slateMats: readonly Material[] = [
    SLATE_AMBER,
    SLATE_TERRA,
    SLATE_SHALE,
    SLATE_AMBER,
    SLATE_TERRA,
  ];
  for (let row = 0; row < 6; row++) {
    const x0 = -0.485 + row * 0.158;
    const x1 = Math.min(0.488, x0 + 0.172);
    const z0 = 0.034 + row * 0.045;
    const z1 = z0 + 0.056;
    const stagger = (row % 2) * 0.075;
    for (let i = 0; i < 6; i++) {
      const y0 = Math.max(-0.488, -0.488 + i * 0.164 - stagger * 0.5);
      const y1 = Math.min(0.488, y0 + 0.156);
      if (y1 - y0 < 0.04) continue;
      const mat = slateMats[(row * 4 + i * 3) % slateMats.length]!;
      const zTilt = ((row * 3 + i) % 3) * 0.003;
      // Top cleaved slate face + recessed course shadow lip along lower edge
      out.push(
        ...quad(
          [
            [x0, y0, z0 + zTilt],
            [x1, y0, z1 + zTilt],
            [x1, y1, z1 + zTilt],
            [x0, y1, z0 + zTilt],
          ],
          mat,
        ),
        ...quad(
          [
            [x0, y0, z0 - 0.014],
            [x0, y1, z0 - 0.014],
            [x0, y1, z0 + zTilt],
            [x0, y0, z0 + zTilt],
          ],
          SLATE_SHALE,
        ),
      );
    }
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. amber-quarry-rex (`tyrant`, 3×2, height 7 -> z_shader ∈ [0, 6.8])
// ---------------------------------------------------------------------------
function tyrant(): Mesh {
  const fernMats = makeFernMats(0.25, 1.35, 1.9, 1401);
  const out: Mesh = [...museumPlinth(1410, fernMats)];

  // Sweeping S-curved articulated vertebral spine from whip tail to muscular neck
  const spinePts: readonly { p: Vec3; rx: number; ry: number; dorsal: number; chevron?: number }[] =
    [
      { p: [-0.43, 0.36, 1.06], rx: 0.024, ry: 0.024, dorsal: 0.02 },
      { p: [-0.2, 0.42, 1.24], rx: 0.036, ry: 0.038, dorsal: 0.04, chevron: 0.04 },
      { p: [0.06, 0.47, 1.44], rx: 0.05, ry: 0.054, dorsal: 0.065, chevron: 0.07 },
      { p: [0.34, 0.51, 1.62], rx: 0.068, ry: 0.072, dorsal: 0.095, chevron: 0.09 },
      { p: [0.6, 0.54, 1.74], rx: 0.086, ry: 0.09, dorsal: 0.125, chevron: 0.07 },
      { p: [0.86, 0.55, 1.79], rx: 0.096, ry: 0.1, dorsal: 0.14 },
      { p: [1.08, 0.55, 1.81], rx: 0.092, ry: 0.096, dorsal: 0.145 },
      { p: [1.3, 0.55, 1.84], rx: 0.088, ry: 0.092, dorsal: 0.135 },
      { p: [1.5, 0.55, 1.93], rx: 0.082, ry: 0.088, dorsal: 0.11 },
      { p: [1.67, 0.56, 2.15], rx: 0.076, ry: 0.084, dorsal: 0.09 },
      { p: [1.82, 0.56, 2.42], rx: 0.074, ry: 0.08, dorsal: 0.07 },
    ];

  out.push(
    ...sculptTube(
      spinePts.map((s) => ({ p: s.p, rx: s.rx, ry: s.ry })),
      8,
      FOSSIL_BONE,
    ),
  );

  // Individual articulated neural dorsal spines & caudal chevrons
  for (let i = 1; i < spinePts.length - 1; i++) {
    const s = spinePts[i]!;
    out.push(
      ...beam(
        [s.p[0], s.p[1], s.p[2] + s.ry * 0.6],
        [s.p[0] - 0.04, s.p[1], s.p[2] + s.ry + s.dorsal],
        0.042,
        i % 2 ? FOSSIL_BONE : FOSSIL_JOINT,
      ),
    );
    if (s.chevron) {
      out.push(
        ...beam(
          [s.p[0], s.p[1], s.p[2] - s.ry * 0.6],
          [s.p[0] - 0.05, s.p[1], s.p[2] - s.ry - s.chevron],
          0.028,
          FOSSIL_JOINT,
        ),
      );
    }
  }

  // Slender dark-iron museum armature stands with bolted floor plates
  const stands: readonly [Vec3, Vec3][] = [
    [
      [0.86, 0.55, 0.15],
      [0.86, 0.55, 1.66],
    ],
    [
      [1.36, 0.55, 0.15],
      [1.36, 0.55, 1.24],
    ],
    [
      [0.06, 0.47, 0.15],
      [0.06, 0.47, 1.4],
    ],
  ];
  for (const [a, b] of stands) {
    out.push(
      ...cylinder(a[0], a[1], a[2], a[2] + 0.025, 0.095, 0.08, 8, IRON_ARMATURE),
      ...cylinder(a[0], a[1], a[2], b[2], 0.022, 0.018, 6, IRON_ARMATURE),
    );
  }

  // Sculpted pelvis: broad iliac blades, sweeping pubis with pubic boot, and rearward ischium
  out.push(
    ...box([0.64, 0.4, 1.66], [1.06, 0.7, 1.88], FOSSIL_JOINT),
    // Downward-forward pubis & expanded pubic boot
    ...beam([0.92, 0.55, 1.68], [1.05, 0.55, 1.18], 0.085, FOSSIL_JOINT),
    ...ellipsoid([1.07, 0.55, 1.16], [0.14, 0.09, 0.065], FOSSIL_BONE, 8),
    // Rearward-downward ischium strut
    ...beam([0.78, 0.55, 1.68], [0.5, 0.55, 1.32], 0.062, FOSSIL_JOINT),
  );

  // Bilateral anatomy: muscular striding hind legs, 9-pair curved ribcage, shoulder & tiny two-clawed arms
  for (const side of [-1, 1] as const) {
    const hipY = 0.55 + side * 0.25;
    const strideX = side === 1 ? 0.12 : -0.06;

    // Articulated muscular hind leg (femur -> tibia/fibula -> elevated metatarsal -> 3 clawed toes)
    const hip: Vec3 = [0.85, hipY, 1.67];
    const knee: Vec3 = [1.06 + strideX * 0.5, hipY + side * 0.04, 1.13];
    const ankle: Vec3 = [0.78 + strideX * 0.7, hipY + side * 0.06, 0.64];
    const footBall: Vec3 = [0.98 + strideX, hipY + side * 0.04, 0.22];

    out.push(
      ...sculptTube(
        [
          { p: hip, rx: 0.092, ry: 0.105, mat: FOSSIL_BONE },
          {
            p: [0.96 + strideX * 0.25, hipY + side * 0.02, 1.4],
            rx: 0.072,
            ry: 0.082,
            mat: FOSSIL_BONE,
          },
          { p: knee, rx: 0.084, ry: 0.09, mat: FOSSIL_JOINT },
          {
            p: [0.92 + strideX * 0.6, hipY + side * 0.05, 0.88],
            rx: 0.062,
            ry: 0.068,
            mat: FOSSIL_BONE,
          },
          { p: ankle, rx: 0.064, ry: 0.066, mat: FOSSIL_JOINT },
          { p: footBall, rx: 0.056, ry: 0.056, mat: FOSSIL_BONE },
        ],
        8,
        FOSSIL_BONE,
      ),
      // Slender fibula beside tibia
      ...beam(
        [knee[0] - 0.04, knee[1] + side * 0.04, knee[2]],
        [ankle[0] - 0.03, ankle[1] + side * 0.03, ankle[2]],
        0.026,
        FOSSIL_JOINT,
      ),
    );

    // Three splayed clawed toes + rear dewclaw gripping the limestone plinth
    const toes: readonly [dx: number, dy: number, len: number][] = [
      [0.34, -0.11, 0.046],
      [0.42, 0.0, 0.052],
      [0.33, 0.11, 0.046],
    ];
    for (const [dx, dy, w] of toes) {
      const knuckle: Vec3 = [footBall[0] + dx * 0.68, footBall[1] + dy * 0.72, 0.185];
      const clawTip: Vec3 = [footBall[0] + dx, footBall[1] + dy, 0.156];
      out.push(
        ...beam(footBall, knuckle, w, FOSSIL_BONE),
        ...beam(knuckle, clawTip, w * 0.62, FOSSIL_TOOTH),
      );
    }
    // Tiny rear hallux claw
    out.push(
      ...beam(
        [footBall[0] - 0.05, footBall[1] - side * 0.05, 0.28],
        [footBall[0] - 0.16, footBall[1] - side * 0.08, 0.21],
        0.026,
        FOSSIL_TOOTH,
      ),
    );

    // Deeply curved 9-pair articulated ribcage!
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const rx = 0.94 + t * 0.62;
      const topZ = 1.79 + t * 0.12;
      const barrel = 0.26 + Math.sin(t * Math.PI) * 0.18;
      const depth = 0.44 + Math.sin(t * Math.PI) * 0.26;
      const ribPts: readonly TubeStation[] = [
        { p: [rx, 0.55 + side * 0.05, topZ], rx: 0.028, ry: 0.024 },
        {
          p: [rx + 0.04, 0.55 + side * (barrel * 0.88), topZ - depth * 0.24],
          rx: 0.026,
          ry: 0.022,
        },
        { p: [rx + 0.01, 0.55 + side * barrel, topZ - depth * 0.64], rx: 0.023, ry: 0.02 },
        { p: [rx - 0.04, 0.55 + side * (barrel * 0.48), topZ - depth], rx: 0.016, ry: 0.016 },
      ];
      out.push(...sculptTube(ribPts, 5, i % 3 === 0 ? FOSSIL_JOINT : FOSSIL_BONE));
    }

    // Sweeping shoulder scapula + iconic tiny two-clawed T-Rex forelimb
    out.push(
      ...beam(
        [1.48, 0.55 + side * 0.18, 1.88],
        [1.56, 0.55 + side * 0.28, 1.48],
        0.052,
        FOSSIL_JOINT,
      ),
      ...sculptTube(
        [
          { p: [1.56, 0.55 + side * 0.28, 1.49], rx: 0.036, ry: 0.036 },
          { p: [1.58, 0.55 + side * 0.34, 1.32], rx: 0.028, ry: 0.028 },
          { p: [1.74, 0.55 + side * 0.35, 1.36], rx: 0.024, ry: 0.024 },
        ],
        6,
        FOSSIL_BONE,
      ),
      // Two tiny curved grasping finger claws
      ...beam(
        [1.74, 0.55 + side * 0.35, 1.36],
        [1.84, 0.55 + side * 0.33, 1.32],
        0.018,
        FOSSIL_TOOTH,
      ),
      ...beam(
        [1.74, 0.55 + side * 0.36, 1.34],
        [1.82, 0.55 + side * 0.38, 1.29],
        0.016,
        FOSSIL_TOOTH,
      ),
    );
  }

  // Gastralia (ventral belly ribs) linking the bottom of the ribcage
  out.push(
    ...line(
      [
        [1.08, 0.55, 1.18],
        [1.3, 0.55, 1.2],
        [1.5, 0.55, 1.34],
      ],
      0.036,
      FOSSIL_JOINT,
    ),
  );

  // --- UNMISTAKABLE FIERCE SCULPTED T-REX SKULL (`x ∈ [1.78, 2.47], z ∈ [2.04, 2.77]`) ---
  // Deep organically sculpted tyrannosaur braincase & cranium
  out.push(
    ...sculptTube(
      [
        { p: [1.77, 0.56, 2.54], rx: 0.195, ry: 0.175, mat: FOSSIL_BONE },
        { p: [1.92, 0.56, 2.57], rx: 0.205, ry: 0.195, mat: FOSSIL_BONE },
        { p: [2.04, 0.56, 2.58], rx: 0.18, ry: 0.18, mat: FOSSIL_BONE },
      ],
      10,
      FOSSIL_BONE,
    ),
    // Heavy upper snout & ridged nasal bridge tapering smoothly forward
    ...sculptTube(
      [
        { p: [1.98, 0.56, 2.58], rx: 0.165, ry: 0.165, mat: FOSSIL_BONE },
        { p: [2.22, 0.56, 2.57], rx: 0.145, ry: 0.14, mat: FOSSIL_BONE },
        { p: [2.42, 0.56, 2.52], rx: 0.115, ry: 0.115, mat: FOSSIL_BONE },
      ],
      10,
      FOSSIL_BONE,
    ),
    // Heavy textured nasal crest & brow ridge running along skull roof
    ...sculptTube(
      [
        { p: [1.94, 0.56, 2.72], rx: 0.048, ry: 0.075, mat: FOSSIL_JOINT },
        { p: [2.16, 0.56, 2.72], rx: 0.042, ry: 0.068, mat: FOSSIL_JOINT },
        { p: [2.36, 0.56, 2.66], rx: 0.032, ry: 0.052, mat: FOSSIL_JOINT },
      ],
      8,
      FOSSIL_JOINT,
    ),
  );

  for (const side of [-1, 1] as const) {
    const sy = 0.56 + side * 0.155;
    const ay = 0.56 + side * 0.136;
    const ny = 0.56 + side * 0.106;
    out.push(
      // Overhanging fierce lacrimal brow horn above eye socket
      ...beam([1.9, sy + side * 0.025, 2.74], [2.08, sy + side * 0.016, 2.71], 0.056, FOSSIL_JOINT),
      // Recessed dark orbital eye fenestra + antorbital fenestra + flush naris so skull reads unmistakably skeletal!
      ...box(
        [1.91, sy - (side > 0 ? 0.01 : 0.036), 2.52],
        [2.04, sy + (side > 0 ? 0.036 : 0.01), 2.66],
        SKULL_CAVITY,
      ),
      ...box(
        [2.1, ay - (side > 0 ? 0.01 : 0.026), 2.51],
        [2.25, ay + (side > 0 ? 0.026 : 0.01), 2.61],
        SKULL_CAVITY,
      ),
      // Flush nostril naris recess nestled cleanly inside tapered snout tip
      ...box(
        [2.33, ny - (side > 0 ? 0.012 : 0.018), 2.52],
        [2.39, ny + (side > 0 ? 0.018 : 0.012), 2.575],
        SKULL_CAVITY,
      ),
      // Cheekbone jugal bar framing bottom of eye socket
      ...beam([1.84, sy + side * 0.02, 2.42], [2.14, sy + side * 0.01, 2.44], 0.052, FOSSIL_BONE),
      // Open hinged muscular lower mandible (dentary + angular) angled fiercely downward
      ...sculptTube(
        [
          { p: [1.85, 0.56 + side * 0.15, 2.34], rx: 0.044, ry: 0.056, mat: FOSSIL_JOINT },
          { p: [2.04, 0.56 + side * 0.135, 2.18], rx: 0.04, ry: 0.052, mat: FOSSIL_BONE },
          { p: [2.36, 0.56 + side * 0.095, 2.1], rx: 0.036, ry: 0.045, mat: FOSSIL_BONE },
        ],
        6,
        FOSSIL_BONE,
      ),
    );

    // Gleaming rows of serrated conical upper & lower T-Rex fangs!
    for (let t = 0; t < 6; t++) {
      const tx = 2.02 + t * 0.072;
      const toothLen = t === 2 || t === 3 ? 0.105 : 0.082;
      const ty = 0.56 + side * (0.135 - t * 0.008);
      // Upper fang pointing fiercely down
      out.push(
        ...cylinder(tx, ty, 2.43 - toothLen, 2.44, 0.004, 0.022, 5, FOSSIL_TOOTH, {
          capBottom: true,
        }),
      );
      // Lower fang pointing up from open jaw
      const ltx = 2.04 + t * 0.06;
      const ltz = 2.19 - t * 0.015;
      const lty = 0.56 + side * (0.12 - t * 0.007);
      out.push(
        ...cylinder(ltx, lty, ltz, ltz + toothLen * 0.72, 0.019, 0.004, 5, FOSSIL_TOOTH, {
          capTop: true,
        }),
      );
    }
  }
  // Chin symphysis joining left & right lower jaws cleanly
  out.push(...ellipsoid([2.37, 0.56, 2.1], [0.055, 0.1, 0.048], FOSSIL_BONE, 7));

  return clampXY(out, 3, 2);
}

// ---------------------------------------------------------------------------
// 6. amber-quarry-sauropod (`longneck`, 3×2, height 8 -> z_shader ∈ [0, 7.8])
// ---------------------------------------------------------------------------
function miniCycad(
  cx: number,
  cy: number,
  z0: number,
  height: number,
  spread: number,
  mats: { top: Material; under: Material },
  seed: number,
): Mesh {
  return [
    ...sculptTube(
      [
        { p: [cx, cy, z0], rx: spread * 0.28, ry: spread * 0.28 },
        { p: [cx + 0.02, cy - 0.01, z0 + height * 0.55], rx: spread * 0.2, ry: spread * 0.2 },
        { p: [cx + 0.03, cy, z0 + height], rx: spread * 0.22, ry: spread * 0.22 },
      ],
      7,
      CYCAD_ARMOR_TRUNK,
    ),
    ...fernTuft(cx + 0.03, cy, z0 + height - 0.02, spread, mats, seed, 6),
  ];
}

function longneck(): Mesh {
  const fernMats = makeFernMats(0.25, 2.4, 2.0, 1501);
  const out: Mesh = [
    ...museumPlinth(1510, fernMats),
    // Ringed with miniature prehistoric cycads & lush fern undergrowth
    ...miniCycad(2.04, 1.12, 0.14, 0.44, 0.28, fernMats, 1521),
    ...miniCycad(-0.08, 1.06, 0.14, 0.34, 0.25, fernMats, 1531),
    ...miniCycad(1.88, -0.18, 0.14, 0.38, 0.24, fernMats, 1541),
  ];

  // Continuous smooth high-segment multi-station lofted Brachiosaurus body:
  // Long tapering counterbalance tail -> hip -> deep sloped barrel torso -> towering S-curved neck!
  const bodySpine: readonly TubeStation[] = [
    // Tapering counterbalance tail sweeping gracefully backward with slight lateral curve
    { p: [-0.45, 0.72, 0.86], rx: 0.026, ry: 0.026 },
    { p: [-0.24, 0.65, 0.92], rx: 0.056, ry: 0.058 },
    { p: [0.02, 0.59, 1.0], rx: 0.1, ry: 0.11 },
    { p: [0.28, 0.56, 1.09], rx: 0.165, ry: 0.185 },
    // Hip & muscular hindquarters (lower than Brachiosaurus shoulders!)
    { p: [0.54, 0.56, 1.17], rx: 0.27, ry: 0.3 },
    // Mid barrel torso
    { p: [0.84, 0.56, 1.24], rx: 0.36, ry: 0.4 },
    { p: [1.12, 0.56, 1.32], rx: 0.38, ry: 0.44 },
    // Tall powerful Brachiosaurus shoulders & deep chest
    { p: [1.34, 0.56, 1.44], rx: 0.33, ry: 0.41 },
    // Neck base curving smoothly upward
    { p: [1.47, 0.56, 1.66], rx: 0.23, ry: 0.27 },
    { p: [1.54, 0.56, 1.94], rx: 0.175, ry: 0.2 },
    { p: [1.62, 0.56, 2.24], rx: 0.145, ry: 0.165 },
    { p: [1.73, 0.56, 2.56], rx: 0.125, ry: 0.14 },
    { p: [1.85, 0.56, 2.84], rx: 0.108, ry: 0.12 },
    { p: [1.96, 0.56, 3.01], rx: 0.095, ry: 0.105 },
  ];

  out.push(...sculptTube(bodySpine, 14, SAUROPOD_SKIN));

  // Smooth pale countershaded underbelly contour tucked along chest & belly
  out.push(
    ...sculptTube(
      [
        { p: [0.58, 0.56, 0.96], rx: 0.17, ry: 0.1 },
        { p: [0.92, 0.56, 0.94], rx: 0.25, ry: 0.14 },
        { p: [1.26, 0.56, 1.06], rx: 0.23, ry: 0.14 },
        { p: [1.46, 0.56, 1.38], rx: 0.15, ry: 0.1 },
      ],
      10,
      SAUROPOD_BELLY,
    ),
  );

  // Four sturdy columnar pillar legs (tall front legs, slightly shorter rear legs — true Brachiosaurus!)
  const legs: readonly {
    hip: Vec3;
    knee: Vec3;
    ankle: Vec3;
    foot: Vec3;
    rTop: number;
    rBot: number;
  }[] = [
    // Rear legs (y = 0.56 ± 0.24)
    {
      hip: [0.54, 0.32, 1.12],
      knee: [0.52, 0.31, 0.68],
      ankle: [0.5, 0.31, 0.32],
      foot: [0.53, 0.31, 0.15],
      rTop: 0.145,
      rBot: 0.11,
    },
    {
      hip: [0.58, 0.8, 1.12],
      knee: [0.62, 0.81, 0.68],
      ankle: [0.64, 0.81, 0.32],
      foot: [0.67, 0.81, 0.15],
      rTop: 0.145,
      rBot: 0.11,
    },
    // Taller front columnar legs supporting elevated shoulders
    {
      hip: [1.26, 0.31, 1.3],
      knee: [1.29, 0.3, 0.78],
      ankle: [1.31, 0.3, 0.34],
      foot: [1.34, 0.3, 0.15],
      rTop: 0.15,
      rBot: 0.115,
    },
    {
      hip: [1.22, 0.81, 1.3],
      knee: [1.18, 0.82, 0.78],
      ankle: [1.17, 0.82, 0.34],
      foot: [1.2, 0.82, 0.15],
      rTop: 0.15,
      rBot: 0.115,
    },
  ];

  for (const leg of legs) {
    out.push(
      // Smooth sculpted muscular shoulder/haunch transition dome blending leg seamlessly into torso
      ...smoothOvoid(
        [leg.hip[0], leg.hip[1] * 0.82 + 0.56 * 0.18, leg.hip[2] + 0.06],
        [leg.rTop * 1.48, leg.rTop * 1.24, leg.rTop * 1.38],
        SAUROPOD_SKIN,
        10,
        6,
        0.1,
      ),
      ...sculptTube(
        [
          { p: leg.hip, rx: leg.rTop, ry: leg.rTop * 1.12 },
          { p: leg.knee, rx: leg.rTop * 0.82, ry: leg.rTop * 0.88 },
          { p: leg.ankle, rx: leg.rBot * 0.92, ry: leg.rBot * 0.96 },
          { p: leg.foot, rx: leg.rBot * 1.14, ry: leg.rBot * 1.1 },
        ],
        10,
        SAUROPOD_SKIN,
      ),
    );
    // 3 sculpted horn toenails wrapping the front rim of each elephantine foot
    for (const dy of [-0.06, 0, 0.06]) {
      out.push(
        ...ellipsoid(
          [leg.foot[0] + leg.rBot * 1.02, leg.foot[1] + dy, leg.foot[2] + 0.025],
          [0.032, 0.024, 0.026],
          FOSSIL_JOINT,
          6,
        ),
      );
    }
  }

  // Finely sculpted crested Brachiosaurus head with iconic high nasal dome, gentle snout & amber eyes
  out.push(
    // Cranium & high Brachiosaurus nasal crest dome
    ...smoothOvoid([2.03, 0.56, 3.04], [0.16, 0.115, 0.135], SAUROPOD_SKIN, 12, 7, 0.12),
    ...smoothOvoid([2.1, 0.56, 3.11], [0.095, 0.068, 0.075], SAUROPOD_SKIN, 10, 6, 0.18),
    // Gently tapered rounded snout & lower jaw
    ...sculptTube(
      [
        { p: [2.08, 0.56, 3.0], rx: 0.092, ry: 0.078 },
        { p: [2.24, 0.56, 2.97], rx: 0.078, ry: 0.062 },
        { p: [2.36, 0.56, 2.95], rx: 0.056, ry: 0.044 },
      ],
      10,
      SAUROPOD_SKIN,
    ),
    ...smoothOvoid([2.2, 0.56, 2.92], [0.13, 0.072, 0.038], SAUROPOD_BELLY, 10, 5, 0),
  );

  // Warm gleaming amber eyes with dark pupils
  for (const side of [-1, 1] as const) {
    out.push(
      ...ellipsoid([2.06, 0.56 + side * 0.105, 3.06], [0.03, 0.018, 0.028], SAUROPOD_EYE, 8),
      ...ellipsoid([2.075, 0.56 + side * 0.118, 3.06], [0.013, 0.01, 0.016], SKULL_CAVITY, 6),
    );
  }

  return clampXY(out, 3, 2);
}

// ---------------------------------------------------------------------------
// 7. amber-quarry-volcano (`volcano`, 2×2, height 7 -> z_shader ∈ [0, 6.8])
// ---------------------------------------------------------------------------
function volcano(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const segs = 24;

  // High-segment fluted irregular volcanic basalt cone with breached front-left caldera notch!
  const profile: readonly [z: number, r: number, fluteAmp: number][] = [
    [0.0, 0.96, 0.04],
    [0.18, 0.91, 0.06],
    [0.45, 0.76, 0.085],
    [0.76, 0.61, 0.095],
    [1.06, 0.48, 0.09],
    [1.34, 0.38, 0.08],
    [1.58, 0.31, 0.07], // jagged caldera rim crest
    [1.51, 0.25, 0.04], // inner caldera lip
    [1.34, 0.19, 0.02], // inner crater bowl wall
  ];

  // Deterministic fluted cone surface point
  const conePoint = (i: number, pIdx: number): Vec3 => {
    const [z, baseR, fluteAmp] = profile[pIdx]!;
    const idx = ((i % segs) + segs) % segs;
    const ang = (idx / segs) * Math.PI * 2;
    // Multi-harmonic volcanic gullies & rocky ridges
    const ridge =
      Math.sin(ang * 5 + 0.6) * 0.52 +
      Math.cos(ang * 8 - 1.1) * 0.31 +
      Math.sin(ang * 13 + 0.3) * 0.17;
    // Deep breached lava gully along front-left (`ang ≈ 1.15 rad`, toward +x/+y)
    const dNotch = Math.atan2(Math.sin(ang - 1.15), Math.cos(ang - 1.15));
    const notch = Math.exp(-(dNotch * dNotch) / 0.16);
    // Secondary smaller notch at `ang ≈ 0.35 rad`
    const dNotch2 = Math.atan2(Math.sin(ang - 0.35), Math.cos(ang - 0.35));
    const notch2 = Math.exp(-(dNotch2 * dNotch2) / 0.11);

    const r = baseR * (1 + ridge * fluteAmp - notch * 0.05);
    const rimJagged =
      pIdx >= 5 && pIdx <= 7
        ? Math.sin(ang * 4 + 0.4) * 0.055 + Math.cos(ang * 7) * 0.035 - notch * 0.17 - notch2 * 0.09
        : Math.sin(ang * 3 + 0.5) * z * 0.035;
    return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, Math.max(0, z + rimJagged)];
  };

  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    out.push(
      ...loft(
        profile.map((_, k) => conePoint(i, k)),
        profile.map((_, k) => conePoint(i + 1, k)),
        VOLCANO_BASALT,
      ),
    );
  }

  // Craggy basalt scree outcrops around the volcano apron
  const scree: readonly [number, number, number, number, number][] = [
    [-0.18, 0.22, 0.24, 0.22, 1601],
    [1.16, 0.16, 0.22, 0.2, 1607],
    [0.08, 1.18, 0.2, 0.19, 1613],
    [1.12, 1.12, 0.25, 0.21, 1619],
    [0.52, -0.22, 0.21, 0.18, 1627],
  ];
  for (const [sx, sy, sz, sr, seed] of scree) {
    out.push(...rockSlab(sx, sy, 0, sz, sr, sr * 0.85, 6, VOLCANO_BASALT, seed, 0.72));
  }

  // Incandescent bubbling molten caldera lava pool filling the crater
  out.push(
    ...cylinder(cx, cy, 1.32, 1.4, 0.22, 0.23, 14, MAGMA_POOL),
    ...ellipsoid([cx + 0.05, cy + 0.04, 1.42], [0.09, 0.08, 0.04], MAGMA_POOL, 8),
    ...ellipsoid([cx - 0.07, cy - 0.04, 1.41], [0.075, 0.065, 0.035], MAGMA_POOL, 8),
  );

  // Sinuous branching glowing lava rivers cascading through the breached notches down the gullies
  out.push(
    // Primary glowing lava cascade through main front-left breach to base lava pool
    ...sculptTube(
      [
        { p: [0.58, 0.68, 1.42], rx: 0.07, ry: 0.042 },
        { p: [0.64, 0.82, 1.24], rx: 0.064, ry: 0.036 },
        { p: [0.69, 0.94, 0.98], rx: 0.062, ry: 0.034 },
        { p: [0.64, 1.07, 0.68], rx: 0.066, ry: 0.034 },
        { p: [0.74, 1.22, 0.36], rx: 0.074, ry: 0.036 },
        { p: [0.84, 1.34, 0.14], rx: 0.088, ry: 0.038 },
        { p: [0.88, 1.41, 0.03], rx: 0.105, ry: 0.032 },
      ],
      8,
      LAVA_RIVER,
    ),
    // Branching left fork off primary lava river
    ...sculptTube(
      [
        { p: [0.64, 1.07, 0.68], rx: 0.044, ry: 0.026 },
        { p: [0.52, 1.18, 0.44], rx: 0.042, ry: 0.026 },
        { p: [0.46, 1.32, 0.18], rx: 0.048, ry: 0.026 },
        { p: [0.42, 1.4, 0.03], rx: 0.062, ry: 0.022 },
      ],
      6,
      LAVA_RIVER,
    ),
    // Secondary lava rivulet spilling from right-side notch
    ...sculptTube(
      [
        { p: [0.76, 0.58, 1.46], rx: 0.048, ry: 0.03 },
        { p: [0.89, 0.64, 1.2], rx: 0.044, ry: 0.028 },
        { p: [1.02, 0.74, 0.86], rx: 0.042, ry: 0.026 },
        { p: [1.14, 0.82, 0.5], rx: 0.044, ry: 0.026 },
        { p: [1.26, 0.9, 0.16], rx: 0.052, ry: 0.026 },
      ],
      6,
      LAVA_RIVER,
    ),
    // Glowing lava apron puddle at main flow foot
    ...cylinder(0.88, 1.38, 0.0, 0.032, 0.14, 0.12, 10, MAGMA_POOL),
  );

  // Richly layered billowing dark-ash smoke plume (`ASH_PLUME`, `selfLitRgb: true` with fiery underglow!)
  const puffs: readonly [
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    seed: number,
  ][] = [
    [0.5, 0.5, 1.56, 0.2, 0.19, 0.16, 1651],
    [0.46, 0.52, 1.74, 0.24, 0.22, 0.19, 1657],
    [0.54, 0.46, 1.82, 0.22, 0.21, 0.18, 1663],
    [0.48, 0.48, 1.98, 0.27, 0.25, 0.21, 1669],
    [0.58, 0.42, 2.1, 0.28, 0.26, 0.22, 1677],
    [0.44, 0.54, 2.16, 0.24, 0.23, 0.19, 1683],
    [0.66, 0.36, 2.28, 0.31, 0.27, 0.23, 1691],
    [0.54, 0.42, 2.38, 0.28, 0.26, 0.21, 1697],
    [0.78, 0.3, 2.48, 0.3, 0.26, 0.22, 1703],
    [0.68, 0.36, 2.58, 0.25, 0.23, 0.19, 1709],
    [0.88, 0.26, 2.66, 0.22, 0.19, 0.16, 1717],
  ];
  for (const [px, py, pz, rx, ry, rz, seed] of puffs) {
    out.push(...leafCluster([px, py, pz], [rx, ry, rz], ASH_PLUME, ASH_PLUME, seed, 10));
  }

  return clampXY(out, 2, 2);
}

// ---------------------------------------------------------------------------
// 8. amber-quarry-nest (`nest`, 1×1, height 2 -> z_shader ∈ [0, 1.8])
// ---------------------------------------------------------------------------
function nest(): Mesh {
  const fernMats = makeFernMats(0.1, 1.2, 0.55, 1801);
  const eggA = makeEggShellMaterial(1811, 0.15);
  const eggB = makeEggShellMaterial(1823, 0.45);
  const eggC = makeEggShellMaterial(1837, 0.72);

  const out: Mesh = [
    // Textured earthen-mud & shale nest mound base
    ...rockSlab(0, 0, 0, 0.13, 0.45, 0.44, 12, QUARRY_EARTH, 1841, 0.92),
    // Soft golden reed-bed cushion inside the bowl
    ...cylinder(0, 0, 0.09, 0.17, 0.35, 0.34, 12, THATCH_DARK),
  ];

  // Richly interwoven circular twig & golden reed nest rim (26 angled gnarled twigs!)
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r0 = 0.36 + (i % 3) * 0.032;
    const r1 = 0.34 + ((i + 1) % 3) * 0.03;
    const z0 = 0.04 + (i % 4) * 0.035;
    const z1 = 0.16 + ((i + 2) % 3) * 0.048;
    const mat = i % 3 === 0 ? THATCH_GOLD : CEDAR_BARK;
    out.push(
      ...beam(
        [Math.cos(a) * r0, Math.sin(a) * r0, z0],
        [Math.cos(a + 0.72) * r1, Math.sin(a + 0.72) * r1, z1],
        0.036,
        mat,
      ),
    );
  }

  // Lush prehistoric fern fronds peeking out around the woven nest rim
  out.push(
    ...fernTuft(-0.34, 0.24, 0.1, 0.22, fernMats, 1851, 5),
    ...fernTuft(0.32, -0.26, 0.1, 0.2, fernMats, 1861, 5),
    ...leafCluster([0.28, 0.28, 0.13], [0.12, 0.11, 0.08], fernMats.top, fernMats.under, 1871, 6),
  );

  // 3 smooth high-segment ovoid speckled dinosaur eggs nestled snugly at natural angles!
  const makeEgg = (
    cx: number,
    cy: number,
    cz: number,
    r: number,
    h: number,
    tiltX: number,
    tiltY: number,
    mat: Material,
  ): Mesh => {
    let e = smoothOvoid([0, 0, 0], [r, r * 0.94, h], mat, 14, 8, 0.26);
    e = rotateX(e, tiltX, 0, 0);
    e = rotateY(e, tiltY, 0, 0);
    return translateMesh(e, cx, cy, cz);
  };

  out.push(
    ...makeEgg(-0.15, -0.1, 0.38, 0.165, 0.275, 0.16, -0.18, eggA),
    ...makeEgg(0.155, -0.09, 0.37, 0.16, 0.265, 0.14, 0.2, eggB),
    ...makeEgg(0.01, 0.165, 0.42, 0.175, 0.3, -0.18, 0.06, eggC),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 9. amber-quarry-rib-arch (`ribArch`, 2×1 passThrough, height 5 -> z_shader ∈ [0, 4.8])
// ---------------------------------------------------------------------------
function ribArch(): Mesh {
  const fernMats = makeFernMats(0.15, 1.3, 1.3, 1901);
  const out: Mesh = [];

  // Twin mossy stratified fossil-limestone rock piers framing the open pass-through walkway
  for (const [px, seed] of [
    [-0.25, 1911],
    [1.25, 1923],
  ] as const) {
    out.push(
      ...rockSlab(px, 0, 0, 0.22, 0.24, 0.46, 8, SHALE_MOSSY, seed, 0.88),
      ...rockSlab(
        px + (px < 0 ? -0.03 : 0.03),
        -0.04,
        0.14,
        0.36,
        0.2,
        0.38,
        7,
        LIMESTONE_MOSSY,
        seed + 5,
        0.82,
      ),
      ...rockSlab(px, 0.12, 0.08, 0.28, 0.17, 0.24, 6, SANDSTONE, seed + 9, 0.78),
    );
  }
  // Small prehistoric ferns sprouting at the rocky arch footings
  out.push(
    ...fernTuft(-0.28, 0.32, 0.2, 0.22, fernMats, 1931, 5),
    ...fernTuft(1.28, -0.3, 0.2, 0.22, fernMats, 1941, 5),
    ...leafCluster([1.22, 0.32, 0.24], [0.13, 0.12, 0.09], fernMats.top, fernMats.under, 1951, 6),
  );

  // 4 sweeping pairs of smoothly curved tapered mammoth fossil ribs arching cleanly overhead
  const ys = [-0.3, -0.1, 0.11, 0.31] as const;
  const keystonePts: TubeStation[] = [];

  ys.forEach((y, i) => {
    const apexZ = 1.84 - Math.abs(i - 1.3) * 0.045;
    const apexY = y - 0.03;
    keystonePts.push({ p: [0.5, apexY, apexZ], rx: 0.1, ry: 0.09 });

    for (const side of [-1, 1] as const) {
      const ribStations: readonly TubeStation[] = [
        { p: [0.5 + side * 0.74, y, 0.22], rx: 0.072, ry: 0.056, mat: FOSSIL_JOINT },
        { p: [0.5 + side * 0.77, y, 0.62], rx: 0.068, ry: 0.052, mat: FOSSIL_BONE },
        { p: [0.5 + side * 0.67, y - 0.01, 1.08], rx: 0.062, ry: 0.048, mat: FOSSIL_BONE },
        { p: [0.5 + side * 0.48, y - 0.02, 1.48], rx: 0.054, ry: 0.042, mat: FOSSIL_BONE },
        { p: [0.5 + side * 0.24, y - 0.026, apexZ - 0.11], rx: 0.046, ry: 0.038, mat: FOSSIL_BONE },
        { p: [0.5, apexY, apexZ], rx: 0.044, ry: 0.038, mat: FOSSIL_JOINT },
      ];
      out.push(...sculptTube(ribStations, 8, FOSSIL_BONE));
    }

    // Articulated thoracic vertebra centrum & dorsal neural spine crowning each rib pair
    out.push(
      ...ellipsoid([0.5, apexY, apexZ], [0.11, 0.095, 0.088], FOSSIL_JOINT, 8),
      ...beam([0.5, apexY, apexZ + 0.05], [0.5, apexY - 0.04, apexZ + 0.19], 0.048, FOSSIL_BONE),
    );
  });

  // Continuous articulated thoracic spine beam joining the keystone vertebrae
  out.push(...sculptTube(keystonePts, 8, FOSSIL_JOINT));

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 10. amber-quarry-cycads (`cycads`, 1×1 tree, height 3 -> z_shader ∈ [0, 2.8])
// ---------------------------------------------------------------------------
function cycadTree(
  cx: number,
  cy: number,
  height: number,
  crownSpread: number,
  leanX: number,
  leanY: number,
  mats: { top: Material; under: Material },
  seed: number,
): Mesh {
  const topX = cx + leanX;
  const topY = cy + leanY;
  const rBase = crownSpread * 0.31;
  const rMid = crownSpread * 0.24;
  const rTop = crownSpread * 0.26;

  const out: Mesh = [
    // Armored curved bronze diamond-scaled cycad trunk
    ...sculptTube(
      [
        { p: [cx, cy, 0.04], rx: rBase, ry: rBase },
        { p: [cx + leanX * 0.35, cy + leanY * 0.35, height * 0.36], rx: rMid, ry: rMid },
        {
          p: [cx + leanX * 0.72, cy + leanY * 0.72, height * 0.72],
          rx: rMid * 0.96,
          ry: rMid * 0.96,
        },
        { p: [topX, topY, height], rx: rTop, ry: rTop },
      ],
      9,
      CYCAD_ARMOR_TRUNK,
    ),
    // Overlapping woody frond-scar rings hugging the upper trunk
    ...[0.35, 0.6, 0.84].flatMap((t) =>
      cylinder(
        cx + leanX * t,
        cy + leanY * t,
        height * t - 0.02,
        height * t + 0.035,
        rMid * 1.18,
        rMid * 1.08,
        8,
        CEDAR_BARK,
      ),
    ),
    // Golden-amber central cycad seed cone nestled in the crown heart!
    ...smoothOvoid(
      [topX, topY, height + crownSpread * 0.16],
      [crownSpread * 0.16, crownSpread * 0.16, crownSpread * 0.24],
      AMBER_BRIGHT,
      8,
      6,
      0.28,
    ),
    // Soft botanical crown heart volume (blends fronds smoothly with zero gaps!)
    ...leafCluster(
      [topX, topY, height + crownSpread * 0.12],
      [crownSpread * 0.5, crownSpread * 0.5, crownSpread * 0.28],
      mats.top,
      mats.under,
      seed,
      9,
    ),
  ];

  // Lush radiating umbrella of 9 arched feathery cycad fronds (botanicalFoliageMaterial!)
  const frondCount = 9;
  for (let i = 0; i < frondCount; i++) {
    const a = (i / frondCount) * Math.PI * 2 + (seed % 5) * 0.31;
    const len = crownSpread * (0.9 + (hash2(i, seed, 11) - 0.5) * 0.24);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;
    const at = (along: number, across: number, up: number): Vec3 => [
      topX + ca * along * len + px * across * len,
      topY + sa * along * len + py * across * len,
      height + up * len,
    ];

    // Arching frond stem + sculpted tapered feathery leaflet canopy
    const p0 = at(0.06, 0, 0.04);
    const p1 = at(0.42, 0, 0.36);
    const p2 = at(0.78, 0, 0.18);
    const p3 = at(1.04, 0, -0.14);
    const w1 = 0.19;
    const w2 = 0.15;
    out.push(
      ...quad([p0, at(0.38, -w1, 0.29), at(0.76, -w2, 0.12), p1], mats.under),
      ...quad([p0, p1, at(0.76, w2, 0.12), at(0.38, w1, 0.29)], mats.top),
      { v: [at(0.76, -w2, 0.12), p2, p3], material: mats.under },
      { v: [p2, at(0.76, w2, 0.12), p3], material: mats.top },
    );
    // Feathery outer leafCluster puff along every other bough for lush PR #340 silhouette
    if (i % 2 === 0) {
      out.push(
        ...leafCluster(
          at(0.68, 0, 0.16),
          [len * 0.26, len * 0.24, len * 0.16],
          mats.top,
          mats.under,
          seed + 20 + i,
          7,
        ),
      );
    }
  }

  return out;
}

function cycads(): Mesh {
  const cycadMats = makeFernMats(0.55, 2.8, 0.55, 2001);
  const underMats = makeFernMats(0.05, 1.0, 0.55, 2017);
  const out: Mesh = [
    // Mossy loam-and-shale earth mound base
    ...rockSlab(0, 0, 0, 0.1, 0.45, 0.44, 10, QUARRY_EARTH, 2029, 0.88),
    ...rockSlab(-0.22, -0.18, 0.03, 0.15, 0.18, 0.15, 6, SHALE_MOSSY, 2033, 0.8),
    // 3 varied-height armored bronze prehistoric cycad trees
    ...cycadTree(-0.08, -0.08, 0.9, 0.37, -0.05, -0.03, cycadMats, 2041),
    ...cycadTree(0.2, 0.14, 0.58, 0.26, 0.05, 0.04, cycadMats, 2053),
    ...cycadTree(-0.18, 0.2, 0.36, 0.24, -0.04, 0.05, cycadMats, 2063),
    // Lush prehistoric fern undergrowth hugging the earth mound
    ...leafCluster([0.08, -0.22, 0.14], [0.16, 0.14, 0.1], underMats.top, underMats.under, 2071, 7),
    ...leafCluster([-0.24, 0.04, 0.14], [0.14, 0.14, 0.1], underMats.top, underMats.under, 2081, 7),
    ...leafCluster([0.16, 0.26, 0.14], [0.14, 0.12, 0.09], underMats.top, underMats.under, 2089, 7),
  ];
  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 11. amber-quarry-basalt (`basaltPillar`, 1×1, height 4 -> z_shader ∈ [0, 3.8])
// ---------------------------------------------------------------------------
function hexColumn(cx: number, cy: number, z0: number, z1: number, r: number, phase = 0): Mesh {
  return [
    // Main crisp hexagonal columnar basalt prism
    ...cylinder(cx, cy, z0, z1 - 0.045, r, r * 0.96, 6, HEX_BASALT, { phase, capTop: false }),
    // Beveled fractured basalt column cap
    ...cylinder(cx, cy, z1 - 0.045, z1, r * 0.96, r * 0.82, 6, HEX_BASALT, { phase, capTop: true }),
  ];
}

function basaltPillar(): Mesh {
  const out: Mesh = [
    // Scorched dark-volcanic scree base & glowing geothermal magma pool
    ...rockSlab(0, 0, 0, 0.16, 0.45, 0.43, 10, VOLCANO_BASALT, 2111, 0.86),
    ...cylinder(0.02, -0.02, 0.08, 0.175, 0.31, 0.28, 12, MAGMA_POOL),
    // Stepped Giant's-Causeway cluster of 6 crisp hexagonal columnar basalt prisms
    ...hexColumn(-0.14, -0.06, 0.1, 1.55, 0.165, 0.15),
    ...hexColumn(0.11, -0.15, 0.1, 1.24, 0.155, 0.15),
    ...hexColumn(0.12, 0.12, 0.1, 0.96, 0.15, 0.15),
    ...hexColumn(-0.16, 0.21, 0.1, 0.72, 0.14, 0.15),
    ...hexColumn(0.27, 0.0, 0.1, 0.54, 0.125, 0.15),
    ...hexColumn(-0.02, -0.27, 0.1, 0.44, 0.12, 0.15),
    // Glowing molten-crimson geothermal magma fissures splitting the visible column seams!
    ...sculptTube(
      [
        { p: [-0.01, -0.02, 0.14], rx: 0.055, ry: 0.055 },
        { p: [-0.01, -0.04, 0.66], rx: 0.044, ry: 0.044 },
        { p: [-0.02, -0.06, 1.16], rx: 0.034, ry: 0.034 },
        { p: [-0.04, -0.07, 1.38], rx: 0.02, ry: 0.02 },
      ],
      6,
      LAVA_RIVER,
    ),
    ...sculptTube(
      [
        { p: [0.04, 0.06, 0.14], rx: 0.046, ry: 0.046 },
        { p: [0.1, 0.09, 0.58], rx: 0.036, ry: 0.036 },
        { p: [0.14, 0.05, 0.94], rx: 0.026, ry: 0.026 },
      ],
      6,
      LAVA_RIVER,
    ),
    ...sculptTube(
      [
        { p: [-0.04, 0.14, 0.14], rx: 0.042, ry: 0.042 },
        { p: [-0.05, 0.17, 0.5], rx: 0.032, ry: 0.032 },
        { p: [-0.07, 0.16, 0.76], rx: 0.022, ry: 0.022 },
      ],
      6,
      LAVA_RIVER,
    ),
    ...sculptTube(
      [
        { p: [0.18, -0.08, 0.14], rx: 0.038, ry: 0.038 },
        { p: [0.2, -0.05, 0.44], rx: 0.028, ry: 0.028 },
        { p: [0.22, -0.04, 0.6], rx: 0.018, ry: 0.018 },
      ],
      6,
      LAVA_RIVER,
    ),
  ];
  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 12. amber-quarry-hut-wall (`hutWall`, edgeWall 1×1, height 2 -> z_shader ∈ [0, 1.8])
// ---------------------------------------------------------------------------
function hutWall(): Mesh {
  const cobbleMats: readonly Material[] = [
    FLINT_GREY,
    FLINT_TAN,
    FLINT_OCHRE,
    FLINT_GREY,
    FLINT_TAN,
  ];
  const out: Mesh = [
    // Heavy barked cedar base sill log
    ...sculptTube(
      [
        { p: [0.415, -0.49, 0.062], rx: 0.064, ry: 0.062 },
        { p: [0.418, 0.0, 0.064], rx: 0.066, ry: 0.064 },
        { p: [0.415, 0.49, 0.062], rx: 0.064, ry: 0.062 },
      ],
      8,
      CEDAR_BARK,
    ),
    // Packed earthen-clay core mortar behind river-flint fieldstones
    ...box([0.39, -0.46, 0.08], [0.445, 0.46, 0.57], QUARRY_EARTH),
  ];

  // 3 packed courses of smooth rounded mottled river-flint fieldstones
  for (let row = 0; row < 3; row++) {
    const z = 0.175 + row * 0.155;
    const count = row === 1 ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const span = 0.82 / count;
      const y = -0.37 + (i + 0.5) * span + (row % 2 === 0 ? 0.015 : -0.01);
      const rY = span * 0.52;
      const rZ = 0.088 + ((row + i) % 2) * 0.01;
      const mat = cobbleMats[(row * 3 + i * 2) % cobbleMats.length]!;
      out.push(...smoothOvoid([0.418, y, z], [0.072, rY, rZ], mat, 8, 6, 0));
    }
  }

  // Lashed bone-and-timber coping rail along the wall top
  out.push(
    ...sculptTube(
      [
        { p: [0.416, -0.49, 0.605], rx: 0.052, ry: 0.048 },
        { p: [0.418, 0.0, 0.612], rx: 0.056, ry: 0.05 },
        { p: [0.416, 0.49, 0.605], rx: 0.052, ry: 0.048 },
      ],
      8,
      FOSSIL_BONE,
    ),
    // Upright barked wooden stakes with hemp cord lashings
    ...[-0.415, 0.03, 0.415].flatMap((y, idx) => [
      ...cylinder(0.416, y, 0, idx === 1 ? 0.7 : 0.735, 0.062, 0.045, 8, CEDAR_BARK),
      // Crisp braided hemp cord lashing wraps binding rail & sill to stakes
      ...cylinder(0.416, y, 0.565, 0.64, 0.072, 0.072, 8, HEMP_LASHING),
      ...cylinder(0.416, y, 0.06, 0.115, 0.07, 0.07, 8, HEMP_LASHING),
    ]),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 13. amber-quarry-thatch (`thatchRoof`, roof 1×1, height 2 -> z_shader ∈ [0, 1.8])
// ---------------------------------------------------------------------------
function thatchRoof(): Mesh {
  const out: Mesh = [
    // Barked timber eaves soffit & rafter tails peeking under thick reed overhang
    ...beam([-0.46, -0.48, 0.08], [-0.46, 0.48, 0.08], 0.042, CEDAR_BARK),
    ...beam([0.46, -0.48, 0.08], [0.46, 0.48, 0.08], 0.042, CEDAR_BARK),
    ...[-0.34, 0, 0.34].flatMap((y) => [
      ...beam([-0.48, y, 0.06], [0, y, 0.62], 0.034, CEDAR_BARK),
      ...beam([0.48, y, 0.06], [0, y, 0.62], 0.034, CEDAR_BARK),
    ]),
  ];

  // 4 stepped overlapping thick bundled golden reed thatch tiers on both pitched slopes
  const tiers = 4;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers;
      const t1 = (i + 1) / tiers;
      const xOuter = side * (0.49 - t0 * 0.45);
      const xInner = side * (0.44 - t1 * 0.44);
      const zLow = 0.095 + t0 * 0.51;
      const zHigh = 0.095 + t1 * 0.53 + 0.055;
      const thick = 0.055 - i * 0.004;
      const mat = i === 0 ? THATCH_DARK : i % 2 === 1 ? THATCH_GOLD : THATCH_BRIGHT;

      // Thick bundled thatch slope slab + stepped eaves lip face
      out.push(
        ...quad(
          [
            [xOuter, -0.49, zLow + thick],
            [xOuter, 0.49, zLow + thick],
            [xInner, 0.49, zHigh],
            [xInner, -0.49, zHigh],
          ],
          mat,
        ),
        ...quad(
          [
            [xOuter, -0.49, zLow],
            [xOuter, 0.49, zLow],
            [xOuter, 0.49, zLow + thick],
            [xOuter, -0.49, zLow + thick],
          ],
          THATCH_DARK,
        ),
        // Gable end closures so thatch looks genuinely thick from every angle
        ...quad(
          [
            [xOuter, -0.49, zLow],
            [xOuter, -0.49, zLow + thick],
            [xInner, -0.49, zHigh],
            [xInner, -0.49, zHigh - thick],
          ],
          THATCH_DARK,
        ),
        ...quad(
          [
            [xOuter, 0.49, zLow],
            [xInner, 0.49, zHigh - thick],
            [xInner, 0.49, zHigh],
            [xOuter, 0.49, zLow + thick],
          ],
          THATCH_DARK,
        ),
      );

      // Bundled overhanging reed ribs sculpting lush thatched surface rhythm
      for (let j = 0; j < 7; j++) {
        const y = -0.42 + j * 0.14;
        out.push(
          ...beam(
            [xOuter, y, zLow + thick * 0.85],
            [xInner, y, zHigh - 0.005],
            0.032,
            (i + j) % 3 === 0 ? THATCH_BRIGHT : THATCH_GOLD,
          ),
        );
      }
    }
  }

  // Heavy lashed cedar-and-bone ridge pole crowning the thatched peak
  out.push(
    ...sculptTube(
      [
        { p: [0, -0.49, 0.675], rx: 0.068, ry: 0.062 },
        { p: [0, 0, 0.682], rx: 0.072, ry: 0.065 },
        { p: [0, 0.49, 0.675], rx: 0.068, ry: 0.062 },
      ],
      9,
      CEDAR_BARK,
    ),
    // Crossed fossil-bone ridge pins & hemp cord lashings
    ...[-0.32, 0, 0.32].flatMap((y) => [
      ...beam([-0.08, y, 0.62], [0.08, y, 0.735], 0.026, FOSSIL_BONE),
      ...beam([0.08, y, 0.62], [-0.08, y, 0.735], 0.026, FOSSIL_BONE),
      ...box([-0.078, y - 0.025, 0.635], [0.078, y + 0.025, 0.71], HEMP_LASHING),
    ]),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 14. amber-quarry-monolith (`monolith`, 1×1, height 4 -> z_shader ∈ [0, 3.8])
// ---------------------------------------------------------------------------
function monolith(): Mesh {
  const fernMats = makeFernMats(0.15, 1.4, 0.56, 2201);

  // Fossilized prehistoric insect silhouette placed cleanly on the monolith's luminous front & rear facets
  const insectRelief = (cx: number, cy: number, cz: number, yaw: number): Mesh => {
    const local: Mesh = [
      // Head, thorax & segmented dragonfly/beetle abdomen
      ...ellipsoid([0, 0.01, 0.14], [0.028, 0.014, 0.028], INSECT_FOSSIL, 7),
      ...ellipsoid([0, 0.012, 0.07], [0.04, 0.018, 0.05], INSECT_FOSSIL, 8),
      ...ellipsoid([0, 0.01, -0.055], [0.028, 0.015, 0.09], INSECT_FOSSIL, 8),
      // Swept prehistoric wings + 6 articulated insect legs
      ...[-1, 1].flatMap((s) => [
        ...quad(
          [
            [s * 0.02, 0.014, 0.09],
            [s * 0.145, 0.01, 0.15],
            [s * 0.135, 0.01, 0.06],
            [s * 0.02, 0.014, 0.04],
          ],
          INSECT_FOSSIL,
        ),
        ...beam([s * 0.02, 0.014, 0.09], [s * 0.095, 0.012, 0.13], 0.014, INSECT_FOSSIL),
        ...beam([s * 0.02, 0.014, 0.05], [s * 0.1, 0.012, 0.02], 0.014, INSECT_FOSSIL),
        ...beam([s * 0.02, 0.014, 0.01], [s * 0.09, 0.012, -0.06], 0.014, INSECT_FOSSIL),
      ]),
    ];
    return translateMesh(rotateZ(local, yaw, 0, 0), cx, cy, cz);
  };

  const out: Mesh = [
    // Craggy dark volcanic shale & mossy limestone outcrop base
    ...rockSlab(0, 0, 0, 0.22, 0.44, 0.41, 9, SHALE_MOSSY, 2211, 0.84),
    ...rockSlab(-0.14, 0.12, 0.06, 0.28, 0.26, 0.24, 7, LIMESTONE_MOSSY, 2217, 0.78),
    ...rockSlab(0.18, -0.1, 0.04, 0.24, 0.24, 0.21, 7, SHALE_DRY, 2223, 0.78),
    // Towering faceted translucent honey-gold amber monolith crystal spire!
    ...amberCrystal(
      [-0.03, -0.03, 0.16],
      [-0.04, -0.04, 1.55],
      0.255,
      AMBER_CRYSTAL,
      AMBER_HEART_MAT,
      0.35,
    ),
    // Luminous golden-amber heart facet glow plates highlighting the insect center
    ...cylinder(-0.035, -0.035, 0.56, 1.12, 0.242, 0.238, 6, AMBER_HEART_MAT, {
      phase: 0.35,
      capTop: false,
    }),
    // Fossilized prehistoric insect silhouette visible in the monolith's luminous center across all views!
    ...insectRelief(0.15, 0.13, 0.86, -Math.PI / 4),
    ...insectRelief(-0.22, -0.19, 0.86, (3 * Math.PI) / 4),
    // Companion faceted golden-amber crystal shards flanking the monolith
    ...amberCrystal(
      [0.2, 0.16, 0.14],
      [0.33, 0.24, 0.74],
      0.115,
      AMBER_BRIGHT,
      AMBER_HEART_MAT,
      -0.25,
    ),
    ...amberCrystal(
      [-0.24, -0.18, 0.14],
      [-0.36, -0.26, 0.62],
      0.095,
      AMBER_CRYSTAL,
      AMBER_BRIGHT,
      0.5,
    ),
    ...amberCrystal([0.22, -0.2, 0.12], [0.32, -0.3, 0.5], 0.08, AMBER_CRYSTAL, AMBER_BRIGHT, -0.6),
    // Lush prehistoric fern tufts framing the shale base
    ...fernTuft(-0.24, 0.24, 0.16, 0.21, fernMats, 2237, 5),
    ...fernTuft(0.24, -0.16, 0.14, 0.18, fernMats, 2243, 5),
    ...leafCluster([0.04, 0.28, 0.19], [0.12, 0.11, 0.08], fernMats.top, fernMats.under, 2251, 6),
  ];

  return clampXY(out, 1, 1);
}

export const PREHISTORIC_MODELS = {
  'amber-quarry-small': outcrop,
  'amber-quarry-large': quarry,
  'amber-quarry-wall': quarryWall,
  'amber-quarry-roof': slateRoof,
  'amber-quarry-rex': tyrant,
  'amber-quarry-sauropod': longneck,
  'amber-quarry-volcano': volcano,
  'amber-quarry-nest': nest,
  'amber-quarry-rib-arch': ribArch,
  'amber-quarry-cycads': cycads,
  'amber-quarry-basalt': basaltPillar,
  'amber-quarry-hut-wall': hutWall,
  'amber-quarry-thatch': thatchRoof,
  'amber-quarry-monolith': monolith,
};
