import { beam, cylinder, material, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';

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

/** Smooth 3D value noise in [-1, 1] for coherent dappled leaf clusters & organic bark furrows. */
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

/** Deterministic PRNG for organic branching and irregular botanical clusters. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Naturalistic pre-rendered 3D botanical foliage material (`selfLitRgb: true` -> ZERO polygon facets!):
 * - Computes smooth volumetric canopy dome lighting + crisp multi-scale 3D leaf-tuft bump shading
 *   directly in 3D space so overlapping bough clusters blend seamlessly into lush detailed leaves.
 * - Carves feathery leaf-sprig alpha cutouts along grazing outer cluster silhouettes (`fringe > 0`)
 *   so outer tree contours look like individual leafy twigs rather than geometric polygon seams.
 */
export function botanicalFoliageMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  options: {
    seed: number;
    zMin: number;
    zMax: number;
    freq?: number;
    levelBias?: number;
    accentRgb?: Rgb;
    accentStrength?: number;
    canopyR?: number;
    fringe?: number;
    shadeShift?: number;
    needleAspect?: number;
  },
): Material {
  const freq = options.freq ?? 15.5;
  const zSpan = Math.max(0.15, options.zMax - options.zMin);
  const zMid = (options.zMin + options.zMax) * 0.5;
  const canopyR = options.canopyR ?? 0.72;
  const fringe = options.fringe ?? 0.44;
  const shadeShift = options.shadeShift ?? (options.levelBias ?? 0) * 0.28;
  const needleZ = options.needleAspect ?? 0.95;
  const accent = options.accentRgb;
  const accentStrength = options.accentStrength ?? 0;
  const s0 = options.seed;
  const s1 = s0 + 23;
  const s2 = s0 + 59;
  const s3 = s0 + 97;

  // Multi-octave crisp leaf-cluster density field: medium bough tufts + fine individual leaf clumps.
  const leafField = (x: number, y: number, z: number): number =>
    noise3(x * freq * 0.58, y * freq * 0.58, z * freq * 0.52 * needleZ, s0) * 0.48 +
    noise3(x * freq * 1.25, y * freq * 1.25, z * freq * 1.18 * needleZ, s1) * 0.36 +
    noise3(x * freq * 2.35, y * freq * 2.35, z * freq * 2.2 * needleZ, s2) * 0.16;

  const eps = 0.032;
  return material(ramp(fallbackRamp), {
    levelBias: options.levelBias ?? 0,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      // Feathery organic leafy sprig cutout on grazing silhouette pixels only (solid lush core!).
      if (fringe > 0) {
        const vdot = (normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6;
        if (vdot < 0.54) {
          const sprig =
            noise3(x * freq * 0.95, y * freq * 0.95, z * freq * 0.9 * needleZ, s2) * 0.58 +
            noise3(x * freq * 2.1, y * freq * 2.1, z * freq * 2.0 * needleZ, s3) * 0.42;
          const threshold = (0.54 - vdot) * fringe * 2.15 - 0.18;
          if (sprig < threshold) return null;
        }
      }

      // Smooth volumetric canopy dome normal (eliminates flat-triangle faceting completely).
      const mx = x / canopyR;
      const my = y / canopyR;
      const mz = (z - zMid) / (zSpan * 0.54);
      const mLen = Math.hypot(mx, my, mz, 0.36);
      const macroSun = (mx * LIGHT_X + my * LIGHT_Y + mz * LIGHT_Z) / mLen;

      // Crisp 3D directional leaf-tuft bump shading along the sun vector.
      const n0 = leafField(x, y, z);
      const nL = leafField(x + LIGHT_X * eps, y + LIGHT_Y * eps, z + LIGHT_Z * eps);
      const bumpSun = (n0 - nL) * 3.4;

      // Crisp 2px pixel-scale leaf blade stippling (classic pre-rendered botanical grain).
      const fine = hash2(Math.floor(x * 46 + z * 17), Math.floor(y * 46 - z * 15), s2) * 2 - 1;
      const heightT = Math.max(0, Math.min(1, (z - options.zMin) / zSpan));
      const underTuck = normal[2] < -0.15 ? (normal[2] + 0.15) * 0.28 : 0;
      const radDist = Math.hypot(x, y) / canopyR;
      const innerPocket = Math.max(0, 0.52 - radDist) * -0.16;

      const t = Math.max(
        0,
        Math.min(
          1,
          0.36 +
            macroSun * 0.28 +
            heightT * 0.22 +
            bumpSun * 0.38 +
            n0 * 0.2 +
            fine * 0.11 +
            underTuck +
            innerPocket +
            shadeShift,
        ),
      );

      let rgb =
        t < 0.46 ? mixRgb(shadowRgb, midRgb, t / 0.46) : mixRgb(midRgb, sunRgb, (t - 0.46) / 0.54);

      if (accent && accentStrength > 0) {
        const mottle = Math.max(0, Math.min(1, 0.5 + noise3(x * 3.2, y * 3.2, z * 2.6, s3) * 0.95));
        rgb = mixRgb(rgb, accent, mottle * accentStrength);
      }

      // Warm sunlit catch on crisp uppermost individual leaf tips (without blowing out to flat white).
      const sparkle = t > 0.86 ? (t - 0.86) / 0.14 : 0;
      return [
        clampByte(rgb[0] + sparkle * 12),
        clampByte(rgb[1] + sparkle * 10),
        clampByte(rgb[2] + sparkle * 4),
      ];
    },
  });
}

/** Realistic furrowed vertical bark shader (dark oak, pine, mahogany cherry, or silver birch). */
export function botanicalBarkMaterial(
  fallbackRamp: string,
  darkRgb: Rgb,
  midRgb: Rgb,
  lightRgb: Rgb,
  options: { seed: number; birchLenticels?: boolean; cherryBands?: boolean },
): Material {
  return material(ramp(fallbackRamp), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const ang = Math.atan2(y, x);
      if (options.birchLenticels) {
        const paper = noise3(x * 16, y * 16, z * 4.5, options.seed);
        let rgb = mixRgb(midRgb, lightRgb, 0.5 + paper * 0.42);
        const band = Math.floor(z * 11.5);
        const bFrac = z * 11.5 - band;
        const dashSlot = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 5 + (band % 2) * 0.45);
        const hasDash = hash2(band, dashSlot, options.seed + 19) > 0.46;
        if (hasDash && bFrac > 0.34 && bFrac < 0.58) {
          rgb = mixRgb(rgb, darkRgb, 0.82);
        }
        if (z < 0.52) {
          const baseRough = Math.max(0, 1 - z / 0.52);
          const furrow = Math.cos(ang * 9 + noise3(x * 10, y * 10, z * 6, 3) * 1.4);
          if (furrow < 0.15) rgb = mixRgb(rgb, darkRgb, baseRough * 0.72);
        }
        return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
      }
      const ridge = Math.sin(ang * 11 + noise3(x * 7, y * 7, z * 2.2, options.seed) * 1.8);
      const grain = hash2(Math.floor(ang * 16), Math.floor(z * 26), options.seed + 11) * 2 - 1;
      let t = 0.5 + ridge * 0.32 + grain * 0.15;
      if (options.cherryBands) {
        const ring = (z * 10) % 1;
        if (ring < 0.14) t -= 0.24;
      }
      t = Math.max(0, Math.min(1, t));
      const rgb =
        t < 0.5 ? mixRgb(darkRgb, midRgb, t * 2) : mixRgb(midRgb, lightRgb, (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/**
 * Rounded billowing organic botanical leaf-cluster puff (smooth dome + softly tucked underside).
 * Paired with `botanicalFoliageMaterial` (`selfLitRgb: true`), overlapping clusters merge smoothly
 * into natural leafy crowns with feathery twig-sprig perimeters.
 */
export function leafCluster(
  center: Vec3,
  radius: Vec3,
  topMat: Material,
  underMat: Material,
  seed: number,
  segments = 10,
): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radius;
  const next = prng(seed);
  const ring = (rScale: number, zOff: number, wobbleAmt: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2 + (seed % 7) * 0.31;
      const radialJit = 1 + (next() - 0.5) * wobbleAmt;
      const zJit = (next() - 0.5) * rz * 0.14;
      return [
        cx + Math.cos(a) * rx * rScale * radialJit,
        cy + Math.sin(a) * ry * rScale * radialJit,
        cz + rz * zOff + zJit,
      ];
    });

  const lower = ring(0.76, -0.52, 0.24);
  const mid = ring(1.0, 0.0, 0.28);
  const upper = ring(0.72, 0.58, 0.24);
  const apex: Vec3 = [cx + (next() - 0.5) * rx * 0.14, cy + (next() - 0.5) * ry * 0.14, cz + rz];
  const base: Vec3 = [cx, cy, cz - rz * 0.85];

  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(
      { v: [lower[j]!, lower[i]!, base], material: underMat },
      ...quad([lower[i]!, lower[j]!, mid[j]!, mid[i]!], underMat),
      ...quad([mid[i]!, mid[j]!, upper[j]!, upper[i]!], topMat),
      { v: [upper[i]!, upper[j]!, apex], material: topMat },
    );
  }
  return out;
}

/** Tapered organic curved trunk tube through stations. */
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

const EARTH_MOUND = material(ramp('dirt'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 36), Math.floor(y * 36), 19);
    const r = 74 + (n - 0.5) * 20;
    const g = 62 + (n - 0.5) * 18;
    const b = 42 + (n - 0.5) * 14;
    return [clampByte(r), clampByte(g), clampByte(b)];
  },
});

const MOSS_COLLAR = material(ramp('green'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 32), Math.floor(y * 32), 29);
    return [clampByte(54 + n * 24), clampByte(84 + n * 24), clampByte(36 + n * 16)];
  },
});

/**
 * 1. Grand Woodland Oak (`trees/tree-oak`):
 * Stately furrowed oak trunk & flared roots clearly visible beneath spreading gnarled limbs,
 * crowned with a lofty, lush, multi-tiered billowing olive-emerald canopy with crisp leafy grain.
 */
export function oakTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [52, 36, 24], [88, 62, 42], [118, 88, 58], {
    seed: 101,
  });
  const leafCore = botanicalFoliageMaterial('green', [14, 34, 16], [28, 56, 22], [48, 82, 32], {
    seed: 102,
    zMin: 0.78,
    zMax: 2.55,
    freq: 16.5,
    canopyR: 0.84,
    fringe: 0,
    shadeShift: -0.22,
  });
  const leafUnder = botanicalFoliageMaterial('green', [18, 42, 18], [38, 72, 28], [68, 104, 40], {
    seed: 103,
    zMin: 0.78,
    zMax: 2.55,
    freq: 16.5,
    canopyR: 0.86,
    fringe: 0.44,
    shadeShift: -0.1,
  });
  const leafMain = botanicalFoliageMaterial('green', [22, 50, 20], [54, 94, 34], [118, 152, 54], {
    seed: 103,
    zMin: 0.84,
    zMax: 2.6,
    freq: 16.8,
    canopyR: 0.86,
    fringe: 0.48,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.055, 0.34, 0.25, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.04, 0.085, 0.25, 0.19, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.19 },
        { at: [0.01, -0.01, 0.28], r: 0.14 },
        { at: [-0.02, 0.02, 0.64], r: 0.122 },
        { at: [-0.01, 0.01, 0.96], r: 0.104 },
        { at: [0.02, -0.01, 1.32], r: 0.07 },
      ],
      10,
      bark,
    ),
  ];

  // Flared root buttresses anchoring the oak into the turf.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    out.push(
      ...beam(
        [Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0.3],
        [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.03],
        0.07,
        bark,
      ),
    );
  }

  // Spreading gnarled primary oak limbs clearly visible under the lush overhanging canopy!
  const limbs: readonly [Vec3, Vec3, number][] = [
    [[-0.01, 0.01, 0.78], [-0.52, 0.24, 1.36], 0.08],
    [[0.0, 0.0, 0.84], [0.52, 0.22, 1.36], 0.078],
    [[0.01, -0.01, 0.8], [0.38, -0.38, 1.4], 0.074],
    [[-0.01, 0.0, 0.86], [-0.4, -0.36, 1.44], 0.072],
    [[0.01, 0.01, 1.02], [0.04, 0.08, 1.7], 0.068],
  ];
  for (const [a, b, w] of limbs) out.push(...beam(a, b, w, bark));

  // Solid deep shadowed inner foliage core so crevices read dark and three-dimensional.
  out.push(
    ...leafCluster([0, 0, 1.62], [0.5, 0.48, 0.44], leafCore, leafCore, 110, 10),
    ...leafCluster([-0.24, 0.14, 1.44], [0.36, 0.34, 0.3], leafCore, leafCore, 111, 8),
    ...leafCluster([0.24, -0.14, 1.44], [0.36, 0.34, 0.3], leafCore, leafCore, 112, 8),
  );

  // Cohesive multi-tier billowing oak boughs (lower lush bough skirt + mid + crown).
  const next = prng(120);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (next() - 0.5) * 0.2;
    const dist = 0.46 + next() * 0.22;
    const z = 1.18 + (i % 2) * 0.14 + next() * 0.14;
    const r = 0.25 + next() * 0.08;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.1, r * 1.02, r * 0.88],
        leafMain,
        leafUnder,
        130 + i,
        10,
      ),
    );
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.22 + (next() - 0.5) * 0.2;
    const dist = 0.3 + next() * 0.26;
    const z = 1.62 + next() * 0.3;
    const r = 0.25 + next() * 0.07;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.08, r * 1.02, r * 0.92],
        leafMain,
        leafUnder,
        160 + i,
        10,
      ),
    );
  }
  const crownSpecs: readonly [number, number, number, number][] = [
    [-0.28, 0.22, 2.08, 0.26],
    [0.2, 0.26, 2.12, 0.25],
    [-0.2, -0.24, 2.08, 0.24],
    [0.28, -0.16, 2.02, 0.24],
    [-0.06, 0.08, 2.3, 0.27],
    [0.14, -0.04, 2.24, 0.24],
    [-0.22, 0.04, 2.24, 0.22],
    [0.02, 0.28, 1.98, 0.21],
    [-0.36, -0.06, 1.92, 0.21],
    [0.36, 0.08, 1.92, 0.21],
    [-0.12, 0.16, 2.4, 0.21],
    [0.12, 0.12, 2.38, 0.2],
    [-0.02, 0.02, 2.52, 0.22],
  ];
  crownSpecs.forEach(([x, y, z, r], i) => {
    out.push(...leafCluster([x, y, z], [r, r * 0.96, r * 0.88], leafMain, leafUnder, 190 + i, 10));
  });

  return out;
}

/**
 * 2. Tall Stately Forest Conifer / Spruce (`trees/tree-conifer`):
 * Deep alpine spruce with visible warm reddish-brown trunk base and 9 tightly layered feathery
 * drooping evergreen bough tiers tapering cleanly to a fine spire (zero detached discs or origami!).
 */
export function coniferTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [52, 34, 24], [88, 56, 38], [118, 78, 54], {
    seed: 201,
  });
  const pineCore = botanicalFoliageMaterial('green', [10, 28, 22], [20, 48, 34], [34, 70, 46], {
    seed: 202,
    zMin: 0.65,
    zMax: 3.32,
    freq: 18.0,
    canopyR: 0.62,
    fringe: 0,
    shadeShift: -0.22,
    needleAspect: 1.5,
  });
  const pineUnder = botanicalFoliageMaterial('green', [14, 34, 26], [26, 60, 42], [46, 86, 54], {
    seed: 203,
    zMin: 0.65,
    zMax: 3.32,
    freq: 18.2,
    canopyR: 0.64,
    fringe: 0.5,
    shadeShift: -0.1,
    needleAspect: 1.5,
  });
  const pineMain = botanicalFoliageMaterial('green', [16, 42, 30], [38, 82, 50], [82, 126, 72], {
    seed: 203,
    zMin: 0.68,
    zMax: 3.35,
    freq: 18.5,
    canopyR: 0.64,
    fringe: 0.54,
    needleAspect: 1.5,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.05, 0.28, 0.2, 10, EARTH_MOUND, { capBottom: true }),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.155 },
        { at: [0, 0, 0.62], r: 0.112 },
        { at: [0, 0, 1.45], r: 0.082 },
        { at: [0, 0, 2.45], r: 0.048 },
        { at: [0, 0, 3.22], r: 0.016 },
      ],
      8,
      bark,
    ),
  ];

  // Flared root spurs grounding the visible reddish-brown trunk.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.2;
    out.push(
      ...beam(
        [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.28],
        [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.02],
        0.052,
        bark,
      ),
    );
  }

  // 9 continuous overlapping drooping spruce bough whorls starting cleanly above the visible trunk!
  const tiers: readonly [z: number, reach: number, boughs: number, droop: number, tuftR: number][] =
    [
      [0.92, 0.56, 11, 0.19, 0.19],
      [1.22, 0.52, 10, 0.18, 0.18],
      [1.52, 0.46, 10, 0.16, 0.17],
      [1.82, 0.4, 9, 0.15, 0.16],
      [2.1, 0.34, 8, 0.13, 0.145],
      [2.36, 0.28, 8, 0.11, 0.13],
      [2.62, 0.22, 7, 0.09, 0.115],
      [2.86, 0.16, 6, 0.07, 0.098],
      [3.08, 0.1, 5, 0.05, 0.08],
    ];

  const next = prng(220);
  tiers.forEach(([z, reach, boughs, droop, tuftR], tierIdx) => {
    out.push(
      ...leafCluster(
        [0, 0, z - droop * 0.2],
        [reach * 0.66, reach * 0.66, tuftR * 1.15],
        pineCore,
        pineCore,
        210 + tierIdx,
        8,
      ),
    );
    const phase = tierIdx * 0.68;
    for (let i = 0; i < boughs; i++) {
      const a = phase + (i / boughs) * Math.PI * 2 + (next() - 0.5) * 0.2;
      const len = reach * (0.88 + next() * 0.24);
      const ax = Math.cos(a);
      const ay = Math.sin(a);
      // Tightly overlapping inner + outer bough tufts so tips stay seamlessly connected!
      out.push(
        ...leafCluster(
          [ax * len * 0.52, ay * len * 0.52, z - droop * 0.3 + (next() - 0.5) * 0.04],
          [tuftR * 1.1, tuftR * 1.04, tuftR * 0.78],
          pineMain,
          pineUnder,
          230 + tierIdx * 17 + i,
          8,
        ),
        ...leafCluster(
          [ax * len * 0.88, ay * len * 0.88, z - droop * 0.88 + (next() - 0.5) * 0.04],
          [tuftR * 0.88, tuftR * 0.84, tuftR * 0.62],
          pineMain,
          pineUnder,
          430 + tierIdx * 17 + i,
          8,
        ),
      );
    }
  });

  // Tapered feathery spruce leader spire crowning the apex.
  out.push(
    ...leafCluster([0, 0, 3.24], [0.09, 0.09, 0.13], pineMain, pineUnder, 290, 8),
    ...leafCluster([0, 0, 3.36], [0.05, 0.05, 0.1], pineMain, pineMain, 291, 6),
  );

  return out;
}

/**
 * 3. Slender Silver Birch (`trees/tree-birch`):
 * Iconic chalky papery silver-white twin trunks with dark horizontal lenticels clearly visible,
 * crowned with airy feathered sunlit chartreuse-olive birch foliage clouds.
 */
export function birchTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('white', [44, 38, 34], [202, 194, 182], [238, 232, 220], {
    seed: 301,
    birchLenticels: true,
  });
  const leafUnder = botanicalFoliageMaterial('green', [32, 60, 20], [60, 94, 32], [102, 134, 48], {
    seed: 302,
    zMin: 1.25,
    zMax: 3.1,
    freq: 17.0,
    canopyR: 0.62,
    fringe: 0.48,
    shadeShift: -0.1,
  });
  const leafMain = botanicalFoliageMaterial('grass', [40, 74, 24], [88, 124, 42], [164, 190, 78], {
    seed: 302,
    zMin: 1.25,
    zMax: 3.12,
    freq: 17.5,
    canopyR: 0.64,
    fringe: 0.52,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.045, 0.25, 0.18, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.035, 0.07, 0.19, 0.14, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.118 },
        { at: [0.02, -0.01, 0.56], r: 0.08 },
        { at: [0.05, 0.02, 1.32], r: 0.062 },
        { at: [0.02, 0.04, 2.02], r: 0.044 },
        { at: [-0.03, 0.02, 2.58], r: 0.024 },
      ],
      9,
      bark,
    ),
    ...trunkTube(
      [
        { at: [-0.02, -0.01, 0.34], r: 0.07 },
        { at: [-0.15, -0.08, 1.12], r: 0.05 },
        { at: [-0.21, -0.1, 1.88], r: 0.032 },
        { at: [-0.18, -0.06, 2.42], r: 0.018 },
      ],
      8,
      bark,
    ),
  ];

  const branches: readonly [Vec3, Vec3, number][] = [
    [[0.04, 0.01, 1.26], [0.34, 0.2, 1.82], 0.032],
    [[0.03, 0.02, 1.54], [0.26, -0.26, 2.08], 0.028],
    [[-0.15, -0.08, 1.38], [-0.36, 0.18, 1.94], 0.028],
    [[-0.19, -0.09, 1.68], [-0.34, -0.24, 2.2], 0.024],
    [[0.0, 0.03, 1.96], [0.22, 0.14, 2.52], 0.022],
  ];
  for (const [a, b, w] of branches) out.push(...beam(a, b, w, bark));

  // Airy, feathery multi-tier silver-birch foliage clouds lifted cleanly to showcase the white bark!
  const clusters: readonly [number, number, number, number][] = [
    [-0.36, 0.18, 1.58, 0.19],
    [-0.22, 0.28, 1.72, 0.18],
    [0.34, 0.22, 1.62, 0.2],
    [0.22, 0.3, 1.78, 0.18],
    [0.3, -0.24, 1.68, 0.19],
    [0.14, -0.32, 1.8, 0.18],
    [-0.32, -0.22, 1.72, 0.19],
    [-0.16, -0.3, 1.86, 0.18],
    [0.06, -0.24, 1.92, 0.19],
    [-0.12, 0.26, 1.96, 0.2],
    [-0.4, -0.02, 2.0, 0.2],
    [-0.32, 0.14, 2.1, 0.19],
    [0.38, 0.02, 2.02, 0.2],
    [0.3, -0.14, 2.12, 0.18],
    [0.2, 0.26, 2.2, 0.2],
    [-0.26, 0.2, 2.22, 0.2],
    [-0.26, -0.22, 2.26, 0.19],
    [0.22, -0.18, 2.26, 0.19],
    [0.0, 0.02, 2.16, 0.22],
    [-0.32, -0.04, 2.36, 0.18],
    [0.3, 0.1, 2.36, 0.18],
    [-0.16, 0.14, 2.48, 0.21],
    [0.18, 0.1, 2.5, 0.2],
    [-0.1, -0.18, 2.52, 0.19],
    [0.14, -0.14, 2.58, 0.18],
    [-0.2, 0.02, 2.62, 0.18],
    [0.12, 0.18, 2.66, 0.17],
    [-0.08, 0.08, 2.76, 0.2],
    [0.1, -0.04, 2.78, 0.18],
    [-0.04, -0.12, 2.84, 0.17],
    [0.02, 0.04, 2.96, 0.19],
    [-0.06, 0.02, 3.08, 0.15],
  ];
  clusters.forEach(([x, y, z, r], i) => {
    out.push(
      ...leafCluster([x, y, z], [r * 1.04, r * 0.96, r * 0.92], leafMain, leafUnder, 330 + i, 9),
    );
  });

  return out;
}

/**
 * 4. Spring Cherry Blossom Tree (`trees/tree-blossom`):
 * Graceful dark-cherry bark spreading limbs clearly visible under billowing clouds of rich
 * sakura blush-pink blossoms (warm dusty-rose pockets, pearl-blush highlights — zero neon!).
 */
export function blossomTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [46, 28, 26], [76, 48, 42], [104, 68, 58], {
    seed: 401,
    cherryBands: true,
  });
  const petalCore = botanicalFoliageMaterial(
    'pink',
    [118, 54, 80],
    [166, 90, 118],
    [206, 134, 158],
    { seed: 402, zMin: 0.78, zMax: 2.5, freq: 17.0, canopyR: 0.84, fringe: 0, shadeShift: -0.22 },
  );
  const petalUnder = botanicalFoliageMaterial(
    'pink',
    [130, 62, 90],
    [186, 108, 136],
    [224, 158, 180],
    { seed: 403, zMin: 0.78, zMax: 2.5, freq: 17.0, canopyR: 0.86, fringe: 0.44, shadeShift: -0.1 },
  );
  const petalMain = botanicalFoliageMaterial(
    'pink',
    [146, 74, 104],
    [216, 138, 166],
    [248, 214, 226],
    {
      seed: 403,
      zMin: 0.84,
      zMax: 2.55,
      freq: 17.2,
      canopyR: 0.88,
      fringe: 0.48,
      accentRgb: [242, 186, 204],
      accentStrength: 0.2,
    },
  );

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.05, 0.31, 0.23, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.04, 0.075, 0.23, 0.18, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.17 },
        { at: [-0.03, 0.01, 0.32], r: 0.122 },
        { at: [-0.06, 0.03, 0.68], r: 0.1 },
        { at: [-0.02, 0.02, 1.06], r: 0.074 },
      ],
      10,
      bark,
    ),
  ];

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    out.push(
      ...beam(
        [Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.28],
        [Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.03],
        0.058,
        bark,
      ),
    );
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.15;
    out.push(
      ...cylinder(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0.05, 0.068, 0.046, 0.038, 6, petalMain),
    );
  }

  const limbs: readonly [Vec3, Vec3, number][] = [
    [[-0.05, 0.02, 0.76], [-0.54, 0.22, 1.24], 0.07],
    [[-0.03, 0.02, 0.82], [0.52, 0.18, 1.28], 0.068],
    [[-0.04, 0.01, 0.84], [0.36, -0.38, 1.32], 0.064],
    [[-0.05, 0.02, 0.88], [-0.38, -0.36, 1.36], 0.062],
    [[-0.02, 0.02, 0.98], [0.06, 0.08, 1.58], 0.058],
  ];
  for (const [a, b, w] of limbs) out.push(...beam(a, b, w, bark));

  out.push(
    ...leafCluster([0, 0, 1.48], [0.48, 0.46, 0.38], petalCore, petalCore, 410, 10),
    ...leafCluster([-0.24, 0.12, 1.32], [0.34, 0.32, 0.28], petalCore, petalCore, 411, 8),
  );

  // Cohesive layered clouds of lush sakura blossom.
  const next = prng(420);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (next() - 0.5) * 0.2;
    const dist = 0.46 + next() * 0.2;
    const z = 1.14 + (i % 2) * 0.12 + next() * 0.12;
    const r = 0.24 + next() * 0.07;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.12, r * 1.02, r * 0.84],
        petalMain,
        petalUnder,
        430 + i,
        10,
      ),
    );
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.25 + (next() - 0.5) * 0.2;
    const dist = 0.3 + next() * 0.24;
    const z = 1.56 + next() * 0.26;
    const r = 0.24 + next() * 0.07;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.1, r * 1.02, r * 0.88],
        petalMain,
        petalUnder,
        460 + i,
        10,
      ),
    );
  }
  const crownSpecs: readonly [number, number, number, number][] = [
    [-0.26, 0.2, 1.98, 0.25],
    [0.22, 0.22, 2.0, 0.24],
    [-0.18, -0.22, 1.98, 0.23],
    [0.24, -0.16, 1.94, 0.23],
    [-0.04, 0.06, 2.2, 0.26],
    [0.14, -0.02, 2.14, 0.22],
    [-0.2, 0.02, 2.16, 0.21],
    [0.02, 0.24, 2.1, 0.2],
    [0.04, -0.2, 2.1, 0.2],
    [-0.08, 0.12, 2.32, 0.21],
    [0.08, 0.08, 2.3, 0.2],
    [0.0, 0.0, 2.4, 0.2],
  ];
  crownSpecs.forEach(([x, y, z, r], i) => {
    out.push(
      ...leafCluster([x, y, z], [r * 1.08, r, r * 0.84], petalMain, petalUnder, 490 + i, 10),
    );
  });

  return out;
}

/**
 * 5. Autumn Maple Tree (`trees/tree-autumn`):
 * Majestic broad-crowned sugar/red maple in a seamless natural tapestry of deep burgundy-russet
 * shadows, burnt crimson-sienna midtones, and warm sunlit golden-amber crown leaves (zero neon!).
 */
export function autumnTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [50, 36, 28], [84, 62, 46], [112, 86, 64], {
    seed: 501,
  });
  const mapleCore = botanicalFoliageMaterial('brick', [76, 20, 18], [132, 38, 22], [176, 68, 26], {
    seed: 502,
    zMin: 0.78,
    zMax: 2.55,
    freq: 16.5,
    canopyR: 0.84,
    fringe: 0,
    shadeShift: -0.22,
  });
  const mapleUnder = botanicalFoliageMaterial(
    'brick',
    [88, 24, 20],
    [156, 52, 24],
    [206, 104, 34],
    {
      seed: 503,
      zMin: 0.78,
      zMax: 2.55,
      freq: 16.5,
      canopyR: 0.86,
      fringe: 0.44,
      shadeShift: -0.1,
      accentRgb: [148, 36, 24],
      accentStrength: 0.32,
    },
  );
  // Unified seamless variegated autumn tapestry (deep crimson <-> burnt sienna <-> sunlit amber)!
  const mapleMain = botanicalFoliageMaterial(
    'orange',
    [102, 28, 22],
    [186, 76, 28],
    [238, 174, 54],
    {
      seed: 503,
      zMin: 0.84,
      zMax: 2.6,
      freq: 16.8,
      canopyR: 0.88,
      fringe: 0.48,
      accentRgb: [168, 42, 24],
      accentStrength: 0.38,
    },
  );

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.055, 0.32, 0.24, 10, EARTH_MOUND, { capBottom: true }),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.18 },
        { at: [0.02, 0.0, 0.3], r: 0.13 },
        { at: [0.01, -0.02, 0.66], r: 0.108 },
        { at: [-0.01, 0.0, 0.98], r: 0.09 },
        { at: [0.01, 0.01, 1.34], r: 0.062 },
      ],
      10,
      bark,
    ),
  ];

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.18;
    out.push(
      ...beam(
        [Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.28],
        [Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0.03],
        0.064,
        bark,
      ),
      ...cylinder(
        Math.cos(a + 0.3) * 0.25,
        Math.sin(a + 0.3) * 0.25,
        0.045,
        0.065,
        0.052,
        0.04,
        6,
        i % 2 === 0 ? mapleMain : mapleUnder,
      ),
    );
  }

  const limbs: readonly [Vec3, Vec3, number][] = [
    [[0, 0, 0.8], [-0.48, 0.26, 1.38], 0.076],
    [[0, 0, 0.84], [0.5, 0.2, 1.38], 0.074],
    [[0, 0, 0.82], [0.36, -0.36, 1.42], 0.07],
    [[0, 0, 0.88], [-0.38, -0.34, 1.46], 0.07],
    [[0, 0, 1.04], [0.02, 0.04, 1.72], 0.064],
  ];
  for (const [a, b, w] of limbs) out.push(...beam(a, b, w, bark));

  out.push(
    ...leafCluster([0, 0, 1.58], [0.49, 0.47, 0.42], mapleCore, mapleCore, 510, 10),
    ...leafCluster([0.22, -0.14, 1.4], [0.36, 0.34, 0.3], mapleCore, mapleCore, 511, 8),
  );

  const next = prng(520);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (next() - 0.5) * 0.2;
    const dist = 0.44 + next() * 0.2;
    const z = 1.18 + (i % 2) * 0.14 + next() * 0.12;
    const r = 0.24 + next() * 0.07;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.1, r * 1.02, r * 0.88],
        mapleMain,
        mapleUnder,
        530 + i,
        10,
      ),
    );
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.24 + (next() - 0.5) * 0.2;
    const dist = 0.3 + next() * 0.24;
    const z = 1.62 + next() * 0.28;
    const r = 0.24 + next() * 0.07;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.08, r * 1.02, r * 0.92],
        mapleMain,
        mapleUnder,
        560 + i,
        10,
      ),
    );
  }
  const crownSpecs: readonly [number, number, number, number][] = [
    [-0.26, 0.2, 2.08, 0.26],
    [0.2, 0.24, 2.12, 0.25],
    [-0.18, -0.22, 2.08, 0.24],
    [0.26, -0.14, 2.04, 0.24],
    [-0.04, 0.06, 2.3, 0.27],
    [0.14, -0.04, 2.24, 0.23],
    [-0.2, 0.02, 2.24, 0.22],
    [0.02, 0.26, 2.0, 0.2],
    [-0.34, -0.04, 1.94, 0.21],
    [0.34, 0.08, 1.94, 0.21],
    [-0.1, 0.14, 2.4, 0.21],
    [0.1, 0.1, 2.38, 0.2],
    [-0.02, 0.02, 2.52, 0.21],
  ];
  crownSpecs.forEach(([x, y, z, r], i) => {
    out.push(
      ...leafCluster([x, y, z], [r, r * 0.95, r * 0.88], mapleMain, mapleUnder, 590 + i, 10),
    );
  });

  return out;
}

/**
 * 6. Ornamental Sculpted Topiary (`trees/tree-topiary`):
 * Classic manicured park boxwood topiary in a carved limestone pedestal urn with finely stippled
 * smooth double-tier clipped emerald foliage and tapered cypress finial (zero stray edge specks!).
 */
export function topiaryTreeMesh(): Mesh {
  const stoneUrn = material(ramp('stone'), { finish: 'masonry' });
  const stoneTrim = material(ramp('paving'), { finish: 'masonry', levelBias: 0.4 });
  const bark = botanicalBarkMaterial('wood', [54, 38, 28], [88, 62, 42], [114, 84, 58], {
    seed: 601,
  });
  const boxLower = botanicalFoliageMaterial('green', [18, 46, 22], [42, 86, 38], [84, 128, 52], {
    seed: 602,
    zMin: 0.52,
    zMax: 1.32,
    freq: 18.0,
    canopyR: 0.46,
    fringe: 0,
  });
  const boxUpper = botanicalFoliageMaterial('grass', [22, 54, 26], [52, 98, 44], [100, 144, 60], {
    seed: 603,
    zMin: 1.34,
    zMax: 2.16,
    freq: 18.5,
    canopyR: 0.34,
    fringe: 0,
    shadeShift: 0.06,
  });

  const out: Mesh = [
    // Stepped carved limestone garden urn plinth
    ...cylinder(0, 0, 0, 0.06, 0.29, 0.27, 10, stoneUrn, { capBottom: true }),
    ...cylinder(0, 0, 0.06, 0.16, 0.19, 0.24, 10, stoneUrn),
    ...cylinder(0, 0, 0.16, 0.34, 0.21, 0.28, 10, stoneUrn),
    ...cylinder(0, 0, 0.34, 0.39, 0.31, 0.3, 10, stoneTrim),
    ...cylinder(0, 0, 0.39, 0.41, 0.25, 0.25, 10, EARTH_MOUND),
    // Straight clipped woody trunk stem
    ...cylinder(0, 0, 0.4, 1.48, 0.055, 0.04, 8, bark),
  ];

  // Smooth manicured lower boxwood sphere (finely stippled clipped leaf surface).
  const lowerProfile: readonly [z: number, r: number][] = [
    [0.54, 0.18],
    [0.64, 0.34],
    [0.78, 0.43],
    [0.92, 0.44],
    [1.06, 0.38],
    [1.18, 0.26],
    [1.26, 0.11],
  ];
  for (let i = 0; i + 1 < lowerProfile.length; i++) {
    const [z0, r0] = lowerProfile[i]!;
    const [z1, r1] = lowerProfile[i + 1]!;
    out.push(
      ...cylinder(0, 0, z0, z1, r0, r1, 16, boxLower, { capTop: i === lowerProfile.length - 2 }),
    );
  }

  // Smooth manicured upper sculpted teardrop/cypress crown tier.
  const upperProfile: readonly [z: number, r: number][] = [
    [1.36, 0.12],
    [1.46, 0.25],
    [1.6, 0.29],
    [1.76, 0.25],
    [1.92, 0.17],
    [2.05, 0.09],
    [2.16, 0.02],
  ];
  for (let i = 0; i + 1 < upperProfile.length; i++) {
    const [z0, r0] = upperProfile[i]!;
    const [z1, r1] = upperProfile[i + 1]!;
    out.push(
      ...cylinder(0, 0, z0, z1, r0, r1, 14, boxUpper, { capTop: i === upperProfile.length - 2 }),
    );
  }

  return out;
}
