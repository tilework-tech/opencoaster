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
      const bumpSun = (n0 - nL) * 4.2;

      // Crisp 1px pixel-scale dappled leaf-blade stippling matching OpenRCT2 foliage |dx| (11..16)
      const fine = hash2(Math.floor(x * 64 + z * 27), Math.floor(y * 64 - z * 23), s2) * 2 - 1;
      const speck = hash2(Math.floor(x * 96 - z * 19), Math.floor(y * 96 + z * 31), s3);
      const leafSpeck = speck > 0.84 ? 0.16 : speck < 0.17 ? -0.18 : 0;
      const heightT = Math.max(0, Math.min(1, (z - options.zMin) / zSpan));
      const underTuck = normal[2] < -0.1 ? (normal[2] + 0.1) * 0.36 : 0;
      const radDist = Math.hypot(x, y) / canopyR;
      const innerPocket = Math.max(0, 0.6 - radDist) * -0.26;

      const t = Math.max(
        0,
        Math.min(
          1,
          0.24 +
            macroSun * 0.44 +
            heightT * 0.23 +
            bumpSun * 0.46 +
            n0 * 0.24 +
            fine * 0.18 +
            leafSpeck +
            underTuck +
            innerPocket +
            shadeShift,
        ),
      );

      let rgb =
        t < 0.48 ? mixRgb(shadowRgb, midRgb, t / 0.48) : mixRgb(midRgb, sunRgb, (t - 0.48) / 0.52);

      if (accent && accentStrength > 0) {
        const mottle = Math.max(0, Math.min(1, 0.5 + noise3(x * 3.8, y * 3.8, z * 3.2, s3) * 0.95));
        rgb = mixRgb(rgb, accent, mottle * accentStrength);
      }

      // Warm sunlit catch on crisp uppermost individual leaf tips (without blowing out to flat white).
      const sparkle = t > 0.88 ? (t - 0.88) / 0.12 : 0;
      return [
        clampByte(rgb[0] + sparkle * 10),
        clampByte(rgb[1] + sparkle * 11),
        clampByte(rgb[2] + sparkle * 5),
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
  const bark = botanicalBarkMaterial('wood', [44, 31, 22], [74, 52, 36], [98, 72, 48], {
    seed: 101,
  });
  // OpenRCT2 Ref #2 botanical olive-forest greens (B/G ~0.55, R/G ~0.68, deep dark interior shadows)
  const leafCore = botanicalFoliageMaterial('green', [15, 25, 15], [25, 41, 23], [42, 65, 36], {
    seed: 102,
    zMin: 0.78,
    zMax: 2.55,
    freq: 17.5,
    canopyR: 0.84,
    fringe: 0,
    shadeShift: -0.28,
  });
  const leafUnder = botanicalFoliageMaterial('green', [19, 31, 18], [35, 55, 31], [62, 91, 49], {
    seed: 103,
    zMin: 0.78,
    zMax: 2.55,
    freq: 17.5,
    canopyR: 0.86,
    fringe: 0.44,
    shadeShift: -0.16,
  });
  const leafMain = botanicalFoliageMaterial('green', [22, 37, 21], [54, 82, 45], [100, 140, 74], {
    seed: 103,
    zMin: 0.84,
    zMax: 2.6,
    freq: 18.0,
    canopyR: 0.86,
    fringe: 0.48,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.045, 0.25, 0.18, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.035, 0.072, 0.18, 0.135, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.128 },
        { at: [0.01, -0.01, 0.3], r: 0.098 },
        { at: [-0.015, 0.015, 0.66], r: 0.086 },
        { at: [-0.01, 0.01, 0.98], r: 0.074 },
        { at: [0.015, -0.01, 1.32], r: 0.052 },
      ],
      10,
      bark,
    ),
  ];

  // Restrained natural root flares anchoring the oak into the turf (~11-13% of canopy width).
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.35;
    out.push(
      ...beam(
        [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.24],
        [Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.025],
        0.044,
        bark,
      ),
    );
  }

  // Spreading gnarled primary oak limbs clearly visible under the lush overhanging canopy!
  const limbs: readonly [Vec3, Vec3, number][] = [
    [[-0.01, 0.01, 0.82], [-0.5, 0.22, 1.36], 0.056],
    [[0.0, 0.0, 0.86], [0.5, 0.2, 1.36], 0.054],
    [[0.01, -0.01, 0.84], [0.36, -0.36, 1.4], 0.05],
    [[-0.01, 0.0, 0.88], [-0.38, -0.34, 1.44], 0.05],
    [[0.01, 0.01, 1.04], [0.04, 0.08, 1.7], 0.046],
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
  const bark = botanicalBarkMaterial('wood', [44, 30, 22], [74, 48, 34], [98, 66, 46], {
    seed: 201,
  });
  // Harmonized deep alpine spruce pine greens (rich shadow pockets, classic olive-pine highlights)
  const pineCore = botanicalFoliageMaterial('green', [14, 26, 17], [25, 43, 27], [43, 69, 41], {
    seed: 202,
    zMin: 0.65,
    zMax: 3.32,
    freq: 19.0,
    canopyR: 0.62,
    fringe: 0,
    shadeShift: -0.25,
    needleAspect: 1.5,
  });
  const pineUnder = botanicalFoliageMaterial('green', [18, 33, 21], [35, 58, 35], [60, 91, 52], {
    seed: 203,
    zMin: 0.65,
    zMax: 3.32,
    freq: 19.2,
    canopyR: 0.64,
    fringe: 0.5,
    shadeShift: -0.14,
    needleAspect: 1.5,
  });
  const pineMain = botanicalFoliageMaterial('green', [22, 41, 25], [49, 80, 47], [94, 134, 74], {
    seed: 203,
    zMin: 0.68,
    zMax: 3.35,
    freq: 19.5,
    canopyR: 0.64,
    fringe: 0.54,
    needleAspect: 1.5,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.04, 0.22, 0.16, 10, EARTH_MOUND, { capBottom: true }),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.11 },
        { at: [0, 0, 0.62], r: 0.084 },
        { at: [0, 0, 1.45], r: 0.064 },
        { at: [0, 0, 2.45], r: 0.038 },
        { at: [0, 0, 3.22], r: 0.014 },
      ],
      8,
      bark,
    ),
  ];

  // Restrained root spurs grounding the visible reddish-brown trunk.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.2;
    out.push(
      ...beam(
        [Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.22],
        [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.02],
        0.036,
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
  const bark = botanicalBarkMaterial('white', [44, 38, 34], [186, 179, 168], [218, 212, 200], {
    seed: 301,
    birchLenticels: true,
  });
  const leafCore = botanicalFoliageMaterial('green', [20, 33, 19], [36, 56, 32], [60, 88, 48], {
    seed: 304,
    zMin: 0.92,
    zMax: 2.9,
    freq: 18.0,
    canopyR: 0.72,
    fringe: 0.32,
    shadeShift: -0.22,
  });
  const leafUnder = botanicalFoliageMaterial('green', [25, 42, 24], [46, 71, 40], [78, 110, 60], {
    seed: 302,
    zMin: 0.92,
    zMax: 2.95,
    freq: 18.2,
    canopyR: 0.74,
    fringe: 0.52,
    shadeShift: -0.12,
  });
  const leafMain = botanicalFoliageMaterial('grass', [32, 52, 30], [64, 94, 52], [110, 148, 80], {
    seed: 302,
    zMin: 0.95,
    zMax: 3.0,
    freq: 18.8,
    canopyR: 0.76,
    fringe: 0.56,
  });

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.04, 0.21, 0.15, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.03, 0.06, 0.15, 0.11, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.092 },
        { at: [0.02, -0.01, 0.52], r: 0.066 },
        { at: [0.04, 0.02, 1.18], r: 0.052 },
        { at: [0.01, 0.03, 1.85], r: 0.036 },
        { at: [-0.02, 0.02, 2.42], r: 0.02 },
      ],
      9,
      bark,
    ),
    ...trunkTube(
      [
        { at: [-0.02, -0.01, 0.28], r: 0.056 },
        { at: [-0.14, -0.07, 0.98], r: 0.042 },
        { at: [-0.2, -0.09, 1.68], r: 0.028 },
        { at: [-0.17, -0.05, 2.24], r: 0.016 },
      ],
      8,
      bark,
    ),
  ];

  const branches: readonly [Vec3, Vec3, number][] = [
    [[0.03, 0.01, 0.98], [0.46, 0.24, 1.56], 0.026],
    [[0.02, 0.02, 1.24], [0.36, -0.34, 1.82], 0.024],
    [[-0.14, -0.07, 1.06], [-0.46, 0.22, 1.64], 0.024],
    [[-0.18, -0.08, 1.38], [-0.42, -0.32, 1.92], 0.022],
    [[0.0, 0.03, 1.72], [0.28, 0.18, 2.34], 0.02],
  ];
  for (const [a, b, w] of branches) out.push(...beam(a, b, w, bark));

  // Graceful, airy, gently spreading deciduous silver-birch crown (NOT a tall stick!).
  out.push(...leafCluster([0, 0, 1.75], [0.34, 0.32, 0.36], leafCore, leafCore, 315, 8));
  const clusters: readonly [number, number, number, number][] = [
    [-0.48, 0.2, 1.26, 0.22],
    [-0.28, 0.38, 1.38, 0.22],
    [0.48, 0.22, 1.28, 0.23],
    [0.28, 0.38, 1.42, 0.22],
    [0.42, -0.3, 1.34, 0.22],
    [0.18, -0.44, 1.46, 0.21],
    [-0.42, -0.3, 1.38, 0.22],
    [-0.18, -0.42, 1.5, 0.21],
    [0.04, -0.36, 1.66, 0.22],
    [-0.08, 0.36, 1.68, 0.23],
    [-0.52, -0.04, 1.64, 0.23],
    [-0.38, 0.22, 1.78, 0.22],
    [0.5, 0.02, 1.66, 0.23],
    [0.38, -0.2, 1.78, 0.22],
    [0.24, 0.32, 1.92, 0.22],
    [-0.32, 0.26, 1.94, 0.22],
    [-0.32, -0.26, 1.96, 0.22],
    [0.28, -0.24, 1.96, 0.22],
    [0.0, 0.02, 1.92, 0.24],
    [-0.4, -0.04, 2.08, 0.21],
    [0.38, 0.08, 2.1, 0.21],
    [-0.22, 0.2, 2.22, 0.22],
    [0.22, 0.16, 2.24, 0.22],
    [-0.14, -0.24, 2.26, 0.21],
    [0.18, -0.2, 2.3, 0.2],
    [-0.26, 0.04, 2.38, 0.2],
    [0.18, 0.2, 2.42, 0.19],
    [-0.1, 0.12, 2.54, 0.21],
    [0.12, -0.06, 2.56, 0.2],
    [-0.06, -0.14, 2.64, 0.18],
    [0.02, 0.04, 2.78, 0.2],
    [-0.04, 0.02, 2.9, 0.16],
  ];
  clusters.forEach(([x, y, z, r], i) => {
    out.push(
      ...leafCluster([x, y, z], [r * 1.12, r * 1.04, r * 0.86], leafMain, leafUnder, 330 + i, 9),
    );
  });

  return out;
}

/**
 * 4. Spring Cherry Blossom Tree (`trees/tree-blossom`):
 * Delicate airy OpenRCT2 Ref #2 sakura: slim dark-cherry trunk & visible spreading forked boughs
 * beneath airy clouds of soft dusty-rose/pale-blush petals over shadowed dark branches & twigs.
 */
export function blossomTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [40, 25, 24], [68, 44, 40], [92, 62, 54], {
    seed: 401,
    cherryBands: true,
  });
  // Dark shadowed branch-and-leaf interior core peeking through airy sakura blossoms (NOT a solid pink dome!)
  const branchCore = botanicalFoliageMaterial('wood', [42, 30, 32], [66, 48, 50], [98, 72, 76], {
    seed: 402,
    zMin: 0.88,
    zMax: 2.35,
    freq: 18.0,
    canopyR: 0.78,
    fringe: 0.45,
    shadeShift: -0.25,
    accentRgb: [46, 58, 38],
    accentStrength: 0.25,
  });
  const petalUnder = botanicalFoliageMaterial(
    'pink',
    [92, 54, 66],
    [144, 96, 110],
    [194, 148, 160],
    {
      seed: 403,
      zMin: 0.88,
      zMax: 2.42,
      freq: 19.0,
      canopyR: 0.84,
      fringe: 0.62,
      shadeShift: -0.14,
      accentRgb: [62, 48, 46],
      accentStrength: 0.18,
    },
  );
  const petalMain = botanicalFoliageMaterial(
    'pink',
    [118, 74, 86],
    [186, 134, 148],
    [234, 202, 210],
    {
      seed: 403,
      zMin: 0.92,
      zMax: 2.48,
      freq: 19.5,
      canopyR: 0.86,
      fringe: 0.66,
      accentRgb: [108, 76, 80],
      accentStrength: 0.18,
    },
  );

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.04, 0.23, 0.16, 10, EARTH_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.03, 0.06, 0.17, 0.13, 10, MOSS_COLLAR),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.118 },
        { at: [-0.03, 0.01, 0.34], r: 0.088 },
        { at: [-0.05, 0.03, 0.72], r: 0.072 },
        { at: [-0.02, 0.02, 1.08], r: 0.052 },
      ],
      10,
      bark,
    ),
  ];

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    out.push(
      ...beam(
        [Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.22],
        [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.025],
        0.038,
        bark,
      ),
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.2;
    out.push(
      ...cylinder(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.04, 0.055, 0.036, 0.03, 6, petalMain),
    );
  }

  // Graceful spreading dark cherry limbs & secondary forks peeking out beneath and between airy petals
  const limbs: readonly [Vec3, Vec3, number][] = [
    [[-0.04, 0.02, 0.78], [-0.56, 0.22, 1.32], 0.048],
    [[-0.03, 0.02, 0.84], [0.54, 0.18, 1.36], 0.046],
    [[-0.04, 0.01, 0.86], [0.38, -0.4, 1.4], 0.044],
    [[-0.05, 0.02, 0.9], [-0.4, -0.38, 1.44], 0.042],
    [[-0.02, 0.02, 1.0], [0.06, 0.08, 1.66], 0.04],
    [[-0.32, 0.14, 1.1], [-0.46, 0.44, 1.62], 0.028],
    [[0.32, 0.12, 1.14], [0.46, 0.4, 1.66], 0.028],
    [[0.22, -0.22, 1.16], [0.48, -0.14, 1.68], 0.026],
  ];
  for (const [a, b, w] of limbs) out.push(...beam(a, b, w, bark));

  // Small shadowed branch-and-leaf interior accents
  out.push(
    ...leafCluster([0, 0, 1.5], [0.3, 0.28, 0.24], branchCore, branchCore, 410, 8),
    ...leafCluster([-0.2, 0.1, 1.36], [0.22, 0.2, 0.18], branchCore, branchCore, 411, 7),
  );

  // Airy, spreading tiered sakura blossom boughs (smaller distinct puffs with branch peek-through!)
  const next = prng(420);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (next() - 0.5) * 0.25;
    const dist = 0.48 + next() * 0.22;
    const z = 1.2 + (i % 2) * 0.14 + next() * 0.12;
    const r = 0.19 + next() * 0.05;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.18, r * 1.05, r * 0.72],
        petalMain,
        petalUnder,
        430 + i,
        9,
      ),
    );
  }
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.28 + (next() - 0.5) * 0.22;
    const dist = 0.32 + next() * 0.24;
    const z = 1.6 + next() * 0.26;
    const r = 0.19 + next() * 0.055;
    out.push(
      ...leafCluster(
        [Math.cos(a) * dist, Math.sin(a) * dist, z],
        [r * 1.16, r * 1.04, r * 0.76],
        petalMain,
        petalUnder,
        460 + i,
        9,
      ),
    );
  }
  const crownSpecs: readonly [number, number, number, number][] = [
    [-0.28, 0.22, 1.98, 0.2],
    [0.24, 0.24, 2.0, 0.2],
    [-0.2, -0.24, 1.98, 0.19],
    [0.26, -0.18, 1.94, 0.19],
    [-0.04, 0.06, 2.18, 0.21],
    [0.16, -0.02, 2.12, 0.18],
    [-0.22, 0.02, 2.14, 0.18],
    [-0.06, 0.14, 2.3, 0.17],
    [0.08, 0.08, 2.28, 0.16],
  ];
  crownSpecs.forEach(([x, y, z, r], i) => {
    out.push(
      ...leafCluster([x, y, z], [r * 1.12, r * 1.02, r * 0.74], petalMain, petalUnder, 490 + i, 9),
    );
  });

  return out;
}

/**
 * 5. Autumn Maple Tree (`trees/tree-autumn`):
 * Majestic broad-crowned sugar/red maple in a grounded earthy autumn tapestry of deep mahogany-russet
 * shadows, burnt sienna midtones, and warm muted ochre-gold crown leaves (zero neon!).
 */
export function autumnTreeMesh(): Mesh {
  const bark = botanicalBarkMaterial('wood', [44, 32, 24], [74, 54, 40], [98, 74, 54], {
    seed: 501,
  });
  const mapleCore = botanicalFoliageMaterial('brick', [54, 22, 18], [88, 38, 24], [122, 58, 30], {
    seed: 502,
    zMin: 0.78,
    zMax: 2.55,
    freq: 17.5,
    canopyR: 0.84,
    fringe: 0,
    shadeShift: -0.25,
  });
  const mapleUnder = botanicalFoliageMaterial('brick', [66, 28, 20], [112, 52, 28], [152, 84, 38], {
    seed: 503,
    zMin: 0.78,
    zMax: 2.55,
    freq: 17.5,
    canopyR: 0.86,
    fringe: 0.44,
    shadeShift: -0.14,
    accentRgb: [112, 36, 24],
    accentStrength: 0.34,
  });
  // Grounded earthy autumn russet <-> burnt sienna <-> warm ochre-gold tapestry
  const mapleMain = botanicalFoliageMaterial(
    'orange',
    [76, 32, 22],
    [142, 72, 36],
    [194, 136, 62],
    {
      seed: 503,
      zMin: 0.84,
      zMax: 2.6,
      freq: 18.0,
      canopyR: 0.88,
      fringe: 0.48,
      accentRgb: [128, 44, 28],
      accentStrength: 0.36,
    },
  );

  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.045, 0.24, 0.17, 10, EARTH_MOUND, { capBottom: true }),
    ...trunkTube(
      [
        { at: [0, 0, 0.02], r: 0.124 },
        { at: [0.02, 0.0, 0.3], r: 0.094 },
        { at: [0.01, -0.02, 0.66], r: 0.082 },
        { at: [-0.01, 0.0, 0.98], r: 0.068 },
        { at: [0.01, 0.01, 1.34], r: 0.048 },
      ],
      10,
      bark,
    ),
  ];

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.18;
    out.push(
      ...beam(
        [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.24],
        [Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0.025],
        0.042,
        bark,
      ),
      ...cylinder(
        Math.cos(a + 0.3) * 0.21,
        Math.sin(a + 0.3) * 0.21,
        0.04,
        0.055,
        0.04,
        0.032,
        6,
        i % 2 === 0 ? mapleMain : mapleUnder,
      ),
    );
  }

  const limbs: readonly [Vec3, Vec3, number][] = [
    [[0, 0, 0.82], [-0.46, 0.24, 1.38], 0.054],
    [[0, 0, 0.86], [0.48, 0.18, 1.38], 0.052],
    [[0, 0, 0.84], [0.34, -0.34, 1.42], 0.048],
    [[0, 0, 0.88], [-0.36, -0.32, 1.46], 0.048],
    [[0, 0, 1.04], [0.02, 0.04, 1.72], 0.044],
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
  const boxLower = botanicalFoliageMaterial('green', [20, 34, 20], [42, 66, 36], [74, 108, 56], {
    seed: 602,
    zMin: 0.52,
    zMax: 1.32,
    freq: 18.0,
    canopyR: 0.46,
    fringe: 0,
  });
  const boxUpper = botanicalFoliageMaterial('grass', [24, 40, 23], [50, 78, 42], [88, 124, 64], {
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
