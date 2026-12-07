import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateY,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, paint, turn } from './landmark-mesh';

type Rgb = readonly [number, number, number];

/** Unit vector toward upper-left warm sun (matches tools/sprites/raster.ts LIGHT). */
const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;

/** Half-vector between LIGHT and dimetric camera normalize(1, 1, 2) for glossy specular catch-lights. */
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

function norm3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Clamps all vertices cleanly inside the placement envelope and ensures z >= 0. */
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

/** Target physical top height so `world.ts` fitHeight() scales Z by ~1.0 (preserving true spheres & proportions). */
function targetZ(heightLevels: number): number {
  return (heightLevels - 0.2) / PHYSICAL_Z;
}

/** Smooth radial normal for axis-centered turned vessels/domes at (0, 0), handling both outer & inner walls. */
function radialSmoothNormal(p: Vec3, normal: Vec3): Vec3 {
  const r = Math.hypot(p[0], p[1]);
  const nz = normal[2];
  if (r < 1e-4) return [0, 0, nz >= 0 ? 1 : -1];
  const horiz = Math.sqrt(Math.max(0, 1 - nz * nz));
  const sign = p[0] * normal[0] + p[1] * normal[1] < 0 ? -1 : 1;
  return [(p[0] / r) * horiz * sign, (p[1] / r) * horiz * sign, nz];
}

/** Smooth 3-stop shading with warm top-left sunlight, cool shadow bounce, and optional glossy specular. */
function shadeSmooth(
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  n: Vec3,
  options: {
    specStrength?: number;
    specPower?: number;
    specTint?: Rgb;
    rimGlow?: number;
    bias?: number;
  } = {},
): Rgb {
  const ndotl = n[0] * LIGHT_X + n[1] * LIGHT_Y + n[2] * LIGHT_Z;
  const wrap = clamp01((ndotl + 0.42) / 1.42);
  const lambert = Math.max(0, ndotl);
  const sky = Math.max(0, n[2]) * 0.1;
  const t = clamp01(0.14 + lambert * 0.52 + wrap * 0.34 + sky + (options.bias ?? 0));
  const base =
    t < 0.48 ? mixRgb(shadowRgb, midRgb, t / 0.48) : mixRgb(midRgb, sunRgb, (t - 0.48) / 0.52);

  let r = base[0];
  let g = base[1];
  let b = base[2];

  const specStr = options.specStrength ?? 0;
  if (specStr > 0) {
    const ndoth = Math.max(0, n[0] * HALF_X + n[1] * HALF_Y + n[2] * HALF_Z);
    const spec = specStr * ndoth ** (options.specPower ?? 24);
    const tint = options.specTint ?? ([255, 250, 240] as const);
    r += (tint[0] - r * 0.35) * spec;
    g += (tint[1] - g * 0.35) * spec;
    b += (tint[2] - b * 0.35) * spec;
  }

  const rimGlow = options.rimGlow ?? 0;
  if (rimGlow > 0) {
    const vdot = Math.max(0, (n[0] + n[1] + 2 * n[2]) * INV_SQRT6);
    const fresnel = (1 - vdot) ** 2.2 * rimGlow;
    r += 34 * fresnel;
    g += 24 * fresnel;
    b += 28 * fresnel;
  }

  return [clampByte(r), clampByte(g), clampByte(b)];
}

// ---------------------------------------------------------------------------
// Wonderland Signature Materials (PR #340 Pre-Rendered 3D Miniature Standard)
// ---------------------------------------------------------------------------

function smoothSurfaceMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  options: {
    radial?: boolean;
    specStrength?: number;
    specPower?: number;
    specTint?: Rgb;
    rimGlow?: number;
    grain?: number;
    seed?: number;
    levelBias?: number;
    finish?: Material['finish'];
  } = {},
): Material {
  const radial = options.radial ?? false;
  const grain = options.grain ?? 0;
  const seed = options.seed ?? 71;
  return material(ramp(fallbackRamp), {
    levelBias: options.levelBias ?? 0,
    finish: options.finish,
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radial ? radialSmoothNormal(p, normal) : normal;
      const jitter = grain > 0 ? noise3(p[0] * 18, p[1] * 18, p[2] * 14, seed) * grain : 0;
      return shadeSmooth(shadowRgb, midRgb, sunRgb, n, {
        specStrength: options.specStrength,
        specPower: options.specPower,
        specTint: options.specTint,
        rimGlow: options.rimGlow,
        bias: jitter,
      });
    },
  });
}

function weatheredWoodMaterial(
  fallbackRamp: string,
  darkRgb: Rgb,
  midRgb: Rgb,
  lightRgb: Rgb,
  seed: number,
  plankScale = 18,
): Material {
  return material(ramp(fallbackRamp), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const along = (x + y) * 14;
      const grain = noise3(along * 0.4, (x - y) * 18, z * 22, seed) * 0.24;
      const plankPos = (((z * plankScale) % 1) + 1) % 1;
      const seam = plankPos < 0.08 ? -0.32 : plankPos > 0.9 ? 0.12 : 0;
      const fiber = (hash2(Math.floor(along * 4), Math.floor(z * 48), seed + 13) - 0.5) * 0.18;
      const t = clamp01(0.5 + grain + seam + fiber);
      const rgb =
        t < 0.5 ? mixRgb(darkRgb, midRgb, t * 2) : mixRgb(midRgb, lightRgb, (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

function wovenCanvasMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  seed: number,
  foldFreq = 22,
): Material {
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const weave =
        (Math.sin((x + y) * 78) * 0.5 + Math.cos(z * 68) * 0.5) * 0.035 +
        noise3(x * 10, y * 10, z * 8, seed) * 0.07;
      const drape = Math.sin((y * foldFreq + x * 4) * 1.1) * 0.055;
      return shadeSmooth(shadowRgb, midRgb, sunRgb, normal, {
        specStrength: 0.08,
        specPower: 10,
        bias: weave + drape,
      });
    },
  });
}

function burnishedBrassMaterial(fallbackRamp = 'animal-gold', seed = 501): Material {
  return material(ramp(fallbackRamp), {
    finish: 'metal',
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const brush =
        Math.sin((x * 34 - y * 28 + z * 22) * 1.4) * 0.045 +
        noise3(x * 16, y * 16, z * 16, seed) * 0.06;
      return shadeSmooth([86, 54, 18], [188, 138, 52], [250, 218, 118], normal, {
        specStrength: 0.72,
        specPower: 26,
        specTint: [255, 246, 198],
        bias: brush,
      });
    },
  });
}

function porcelainTileMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  seed: number,
): Material {
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      // Subtle ceramic bevel highlight along 6x6 tile joints
      const tx = ((((x + 0.45) / 0.15) % 1) + 1) % 1;
      const ty = ((((y + 0.45) / 0.15) % 1) + 1) % 1;
      const edgeDist = Math.min(tx, 1 - tx, ty, 1 - ty);
      const bevel = edgeDist < 0.09 ? -0.14 : edgeDist < 0.18 ? 0.07 : 0;
      const speckle = noise3(x * 24, y * 24, z * 24, seed) * 0.04;
      return shadeSmooth(shadowRgb, midRgb, sunRgb, normal, {
        specStrength: 0.34,
        specPower: 22,
        bias: bevel + speckle,
      });
    },
  });
}

function rosePetalMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  seed: number,
): Material {
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const velvet = noise3(x * 36, y * 36, z * 28, seed) * 0.08;
      return shadeSmooth(shadowRgb, midRgb, sunRgb, normal, {
        specStrength: 0.14,
        specPower: 12,
        rimGlow: 0.22,
        bias: velvet,
      });
    },
  });
}

// Core shared Wonderland material instances
const cedarWood = weatheredWoodMaterial(
  'wood',
  [84, 48, 28],
  [136, 84, 48],
  [176, 118, 72],
  201,
  16,
);
const timberWood = weatheredWoodMaterial(
  'timber',
  [118, 82, 50],
  [168, 126, 82],
  [208, 168, 116],
  202,
  16,
);
const cedarDark = weatheredWoodMaterial('wood', [56, 32, 20], [88, 54, 34], [116, 74, 48], 203, 14);
const ironRivet = smoothSurfaceMaterial(
  'animal-slate',
  [36, 40, 52],
  [68, 74, 88],
  [112, 120, 136],
  {
    specStrength: 0.45,
    specPower: 22,
    finish: 'metal',
    levelBias: -1,
  },
);
const soilDark = material(ramp('dirt'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor((x + 1) * 40), Math.floor((y + 1) * 40), 77) - 0.5;
    return [clampByte(68 + n * 24), clampByte(50 + n * 20), clampByte(36 + n * 16)];
  },
});

const brassBurnished = burnishedBrassMaterial('animal-gold', 501);
const goldGilt = smoothSurfaceMaterial('yellow', [132, 88, 22], [216, 166, 48], [255, 232, 126], {
  specStrength: 0.8,
  specPower: 30,
  specTint: [255, 250, 212],
  finish: 'metal',
  levelBias: 1,
});
const goldRadial = smoothSurfaceMaterial('yellow', [126, 82, 20], [214, 162, 46], [255, 232, 124], {
  radial: true,
  specStrength: 0.82,
  specPower: 30,
  specTint: [255, 250, 212],
  finish: 'metal',
  levelBias: 1,
});

const creamPaint = smoothSurfaceMaterial(
  'animal-ivory',
  [156, 142, 134],
  [228, 216, 198],
  [254, 248, 236],
  {
    specStrength: 0.24,
    specPower: 18,
    grain: 0.04,
    seed: 301,
    levelBias: 1,
  },
);
const creamRadial = smoothSurfaceMaterial(
  'animal-ivory',
  [154, 140, 134],
  [230, 218, 202],
  [255, 250, 240],
  {
    radial: true,
    specStrength: 0.34,
    specPower: 22,
    levelBias: 1,
  },
);
const mulberryPaint = smoothSurfaceMaterial(
  'purple',
  [52, 24, 72],
  [116, 52, 142],
  [176, 108, 196],
  {
    specStrength: 0.3,
    specPower: 20,
    grain: 0.04,
    seed: 302,
  },
);
const mulberryDark = smoothSurfaceMaterial('purple', [36, 16, 54], [76, 34, 98], [126, 72, 148], {
  specStrength: 0.24,
  specPower: 16,
  levelBias: -1,
});
const rubyGloss = smoothSurfaceMaterial('red', [102, 18, 36], [198, 38, 56], [248, 106, 114], {
  specStrength: 0.62,
  specPower: 28,
  specTint: [255, 238, 240],
  levelBias: 1,
});
const blushEnamel = smoothSurfaceMaterial('pink', [146, 62, 92], [218, 114, 142], [252, 182, 198], {
  specStrength: 0.38,
  specPower: 20,
  levelBias: 1,
});
const slatePlinth = smoothSurfaceMaterial(
  'animal-slate',
  [34, 36, 48],
  [62, 68, 84],
  [104, 112, 128],
  {
    radial: true,
    specStrength: 0.26,
    specPower: 18,
    levelBias: -1,
  },
);

const canvasRose = wovenCanvasMaterial(
  'pink',
  [146, 66, 94],
  [216, 116, 144],
  [248, 178, 194],
  401,
  20,
);
const canvasCream = wovenCanvasMaterial(
  'animal-ivory',
  [160, 146, 134],
  [230, 218, 196],
  [252, 244, 228],
  402,
  20,
);
const canvasCrimson = wovenCanvasMaterial(
  'red',
  [108, 22, 38],
  [186, 42, 56],
  [234, 94, 102],
  403,
  18,
);
const canvasMulberry = wovenCanvasMaterial(
  'purple',
  [54, 24, 74],
  [114, 52, 138],
  [168, 102, 186],
  404,
  18,
);
const canvasGold = wovenCanvasMaterial(
  'yellow',
  [132, 90, 24],
  [212, 158, 46],
  [250, 218, 104],
  405,
  18,
);

const roseCrimsonOuter = rosePetalMaterial(
  'red',
  [106, 18, 38],
  [192, 34, 54],
  [242, 92, 104],
  601,
);
const roseCrimsonInner = rosePetalMaterial('red', [78, 12, 28], [152, 24, 42], [212, 64, 78], 602);
const roseBlushOuter = rosePetalMaterial(
  'pink',
  [146, 66, 92],
  [220, 120, 148],
  [252, 192, 206],
  603,
);
const roseBlushInner = rosePetalMaterial(
  'pink',
  [124, 48, 76],
  [194, 88, 118],
  [242, 156, 178],
  604,
);
const roseCreamOuter = rosePetalMaterial(
  'white',
  [168, 154, 148],
  [234, 224, 212],
  [255, 250, 242],
  605,
);
const roseStamen = paint('yellow', 1);

const checkerBerryTile = porcelainTileMaterial(
  'purple',
  [44, 18, 62],
  [96, 40, 120],
  [156, 92, 176],
  701,
);
const checkerCreamTile = porcelainTileMaterial(
  'animal-ivory',
  [162, 148, 138],
  [232, 220, 202],
  [254, 248, 236],
  702,
);

// ---------------------------------------------------------------------------
// Reusable 3D Miniature Sculpting Helpers
// ---------------------------------------------------------------------------

/** Smooth parallel-transport tubular sweep along a 3D polyline with per-station radii. */
function smoothTube(
  points: readonly Vec3[],
  radii: readonly number[],
  segments: number,
  mat: Material,
  options: { capStart?: boolean; capEnd?: boolean; aspectY?: number } = {},
): Mesh {
  const n = points.length;
  if (n < 2) return [];
  const aspectY = options.aspectY ?? 1;

  const tangents: Vec3[] = points.map((_, i) => {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(n - 1, i + 1)]!;
    return norm3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
  });

  const rings: Vec3[][] = [];
  let prevU: Vec3 = [1, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = tangents[i]!;
    let u: Vec3;
    if (i === 0) {
      const ref: Vec3 = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      u = norm3(cross3(t, ref));
    } else {
      const dot = prevU[0] * t[0] + prevU[1] * t[1] + prevU[2] * t[2];
      const proj: Vec3 = [prevU[0] - dot * t[0], prevU[1] - dot * t[1], prevU[2] - dot * t[2]];
      const len = Math.hypot(proj[0], proj[1], proj[2]);
      if (len < 1e-5) {
        const ref: Vec3 = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
        u = norm3(cross3(t, ref));
      } else {
        u = [proj[0] / len, proj[1] / len, proj[2] / len];
      }
    }
    prevU = u;
    const v = norm3(cross3(t, u));
    const r = radii[i] ?? radii[radii.length - 1]!;
    const pt = points[i]!;
    const ring: Vec3[] = Array.from({ length: segments }, (_, s) => {
      const a = (s / segments) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r * aspectY;
      return [
        pt[0] + u[0] * ca + v[0] * sa,
        pt[1] + u[1] * ca + v[1] * sa,
        pt[2] + u[2] * ca + v[2] * sa,
      ];
    });
    rings.push(ring);
  }

  const out: Mesh = [];
  for (let i = 0; i < n - 1; i++) {
    const a = rings[i]!;
    const b = rings[i + 1]!;
    for (let s = 0; s < segments; s++) {
      const nextS = (s + 1) % segments;
      out.push(...quad([a[s]!, a[nextS]!, b[nextS]!, b[s]!], mat));
    }
  }
  if (options.capStart) out.push(...polygon([...rings[0]!].reverse(), mat));
  if (options.capEnd) out.push(...polygon(rings[n - 1]!, mat));
  return out;
}

/** Smooth 3D sculpted garden rose (cupped 5-petal outer rosette + raised inner bud & golden heart). */
function sculptedRose(
  center: Vec3,
  radius: number,
  facing: Vec3,
  outerMat: Material,
  innerMat: Material,
  seed: number,
): Mesh {
  const n = norm3(facing);
  const ref: Vec3 = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const u = norm3(cross3(n, ref));
  const v = norm3(cross3(n, u));
  const pt = (du: number, dv: number, dn: number): Vec3 => [
    center[0] + u[0] * du + v[0] * dv + n[0] * dn,
    center[1] + u[1] * du + v[1] * dv + n[1] * dn,
    center[2] + u[2] * du + v[2] * dv + n[2] * dn,
  ];

  const out: Mesh = [];
  const base = pt(0, 0, -radius * 0.12);
  const petals = 5;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + seed * 0.73;
    const aL = a - 0.56;
    const aR = a + 0.56;
    const tipR = radius * (i % 2 === 0 ? 1.06 : 0.96);
    const sideR = radius * 0.78;
    const lift = radius * (0.24 + (i % 2) * 0.08);
    out.push(
      ...polygon(
        [
          base,
          pt(Math.cos(aL) * sideR, Math.sin(aL) * sideR, lift),
          pt(Math.cos(a) * tipR, Math.sin(a) * tipR, lift * 1.18),
          pt(Math.cos(aR) * sideR, Math.sin(aR) * sideR, lift),
        ],
        outerMat,
      ),
    );
  }

  // Tight inner rosebud swirl (3 overlapping upright petals + tiny golden center)
  const budBase = pt(0, 0, radius * 0.1);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + seed * 1.1 + 0.4;
    const rIn = radius * 0.52;
    const p1 = pt(Math.cos(a - 0.6) * rIn, Math.sin(a - 0.6) * rIn, radius * 0.48);
    const p2 = pt(Math.cos(a + 0.6) * rIn, Math.sin(a + 0.6) * rIn, radius * 0.48);
    out.push({ v: [budBase, p1, p2], material: innerMat });
  }
  const eye = pt(0, 0, radius * 0.55);
  const eyeR = radius * 0.18;
  out.push(
    {
      v: [eye, pt(eyeR, 0, radius * 0.34), pt(-eyeR * 0.5, eyeR * 0.86, radius * 0.34)],
      material: roseStamen,
    },
    {
      v: [
        eye,
        pt(-eyeR * 0.5, eyeR * 0.86, radius * 0.34),
        pt(-eyeR * 0.5, -eyeR * 0.86, radius * 0.34),
      ],
      material: roseStamen,
    },
    {
      v: [eye, pt(-eyeR * 0.5, -eyeR * 0.86, radius * 0.34), pt(eyeR, 0, radius * 0.34)],
      material: roseStamen,
    },
  );
  return out;
}

/** Smooth parametric beveled 3D heart in the X-Z plane facing +Y or -Y (dir = +1 or -1). */
function sculptedHeart(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  depth: number,
  dir: 1 | -1,
  mat: Material,
  steps = 14,
): Mesh {
  const rim: Vec3[] = Array.from({ length: steps }, (_, i) => {
    const t = (i / steps) * Math.PI * 2;
    const hx = Math.sin(t) ** 3;
    const hz =
      (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16;
    return [cx + hx * rx, cy, cz + hz * rz];
  });
  const bevel: Vec3[] = rim.map(([px, , pz]) => [
    cx + (px - cx) * 0.72,
    cy + dir * depth * 0.68,
    cz + (pz - cz) * 0.72,
  ]);
  const apex: Vec3 = [cx, cy + dir * depth, cz + rz * 0.04];

  const out: Mesh = [];
  for (let i = 0; i < steps; i++) {
    const j = (i + 1) % steps;
    if (dir > 0) {
      out.push(...quad([rim[i]!, rim[j]!, bevel[j]!, bevel[i]!], mat));
      out.push({ v: [bevel[i]!, bevel[j]!, apex], material: mat });
    } else {
      out.push(...quad([rim[j]!, rim[i]!, bevel[i]!, bevel[j]!], mat));
      out.push({ v: [bevel[j]!, bevel[i]!, apex], material: mat });
    }
  }
  return out;
}

/** Molded two-tier Wonderland architectural plinth base. */
function moldedPlinth(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  h1: number,
  h2: number,
  baseMat: Material,
  topMat: Material,
  trimMat?: Material,
): Mesh {
  const out: Mesh = [
    ...box([cx - rx, cy - ry, 0], [cx + rx, cy + ry, h1], baseMat),
    ...box([cx - rx * 0.94, cy - ry * 0.94, h1], [cx + rx * 0.94, cy + ry * 0.94, h1 + h2], topMat),
  ];
  if (trimMat) {
    out.push(
      ...box(
        [cx - rx * 0.97, cy - ry * 0.97, h1 - 0.012],
        [cx + rx * 0.97, cy + ry * 0.97, h1 + 0.016],
        trimMat,
      ),
    );
  }
  return out;
}

/** Low-poly smooth dome/spot for organic toadstool warts and cabochon jewels. */
function organicDome(center: Vec3, radius: Vec3, mat: Material, segments = 8): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radius;
  const ring = (rScale: number, zOff: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return [cx + Math.cos(a) * rx * rScale, cy + Math.sin(a) * ry * rScale, cz + rz * zOff];
    });
  const base = ring(1.0, -0.15);
  const mid = ring(0.74, 0.55);
  const apex: Vec3 = [cx, cy, cz + rz];
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(...quad([base[i]!, base[j]!, mid[j]!, mid[i]!], mat));
    out.push({ v: [mid[i]!, mid[j]!, apex], material: mat });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. `orchard-fair-small` — Orchard Fruit Crate (1x1, height 1, targetZ ~0.327)
// ---------------------------------------------------------------------------

function fruitCrate(): Mesh {
  // Glossy smooth fruit shaders (selfLitRgb: true, smooth plump spheres & pears)
  const rubyApple = material(ramp('red'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const blush = clamp01(0.5 + noise3(x * 16, y * 16, z * 16, 111) * 0.65);
      const mid = mixRgb([196, 32, 42], [226, 72, 48], blush * 0.35);
      const sun = mixRgb([246, 96, 92], [254, 182, 92], blush * 0.32);
      return shadeSmooth([94, 16, 26], mid, sun, normal, {
        specStrength: 0.72,
        specPower: 30,
        specTint: [255, 244, 236],
      });
    },
  });
  const goldenPear = smoothSurfaceMaterial(
    'yellow',
    [124, 84, 18],
    [218, 174, 46],
    [254, 232, 116],
    {
      specStrength: 0.58,
      specPower: 22,
      grain: 0.05,
      seed: 112,
      levelBias: 1,
    },
  );
  const blushPeach = material(ramp('orange'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const cheek = clamp01(0.5 + noise3(x * 18, y * 18, z * 18, 113) * 0.7);
      const mid = mixRgb([236, 134, 84], [226, 86, 98], cheek * 0.52);
      return shadeSmooth([148, 56, 46], mid, [255, 206, 152], normal, {
        specStrength: 0.28,
        specPower: 14,
        rimGlow: 0.25,
      });
    },
  });

  // Fresh crisp orchard leaves tucked among the fruit (reusing botanicalFoliageMaterial!)
  const orchardLeafMain = botanicalFoliageMaterial(
    'green',
    [24, 48, 22],
    [54, 98, 44],
    [108, 158, 72],
    {
      seed: 115,
      zMin: 0.32,
      zMax: 0.78,
      freq: 20.5,
      canopyR: 0.46,
      fringe: 0.36,
    },
  );
  const orchardLeafUnder = botanicalFoliageMaterial(
    'grass',
    [18, 36, 18],
    [38, 74, 34],
    [74, 120, 54],
    {
      seed: 116,
      zMin: 0.32,
      zMax: 0.78,
      freq: 20.5,
      canopyR: 0.46,
      fringe: 0.28,
      shadeShift: -0.14,
    },
  );

  const out: Mesh = [
    // Low skid runners & recessed bottom deck
    ...box([-0.38, -0.31, 0], [-0.3, 0.31, 0.026], cedarDark),
    ...box([0.3, -0.31, 0], [0.38, 0.31, 0.026], cedarDark),
    ...box([-0.4, -0.32, 0.022], [0.4, 0.32, 0.056], cedarWood),
    // Recessed dark cedar fruit bed inside crate
    ...box([-0.35, -0.27, 0.056], [0.35, 0.27, 0.165], cedarDark),
  ];

  // Slatted weathered cedar & timber walls (3 crisp horizontal slats per side)
  const slatZs = [0.042, 0.106, 0.17] as const;
  for (const [idx, z] of slatZs.entries()) {
    const slatMat = idx === 1 ? timberWood : cedarWood;
    for (const s of [-1, 1] as const) {
      out.push(
        ...box([-0.41, s * 0.31 - 0.018, z], [0.41, s * 0.31 + 0.018, z + 0.052], slatMat),
        ...box([s * 0.39 - 0.018, -0.3, z], [s * 0.39 + 0.018, 0.3, z + 0.052], cedarWood),
      );
    }
  }

  // Sturdy corner posts + dark-iron corner straps & rivets
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      const px = sx * 0.375;
      const py = sy * 0.295;
      out.push(
        ...box([px - 0.032, py - 0.03, 0.022], [px + 0.032, py + 0.03, 0.232], cedarWood),
        ...box([px - 0.037, py - 0.034, 0.054], [px + 0.037, py + 0.034, 0.072], ironRivet),
        ...box([px - 0.037, py - 0.034, 0.186], [px + 0.037, py + 0.034, 0.204], ironRivet),
      );
    }
  }

  // Lush fresh green orchard leaves cushioned under & peeking over the crate rim
  const leafSpots: readonly [Vec3, Vec3, number][] = [
    [[-0.28, -0.17, 0.2], [0.13, 0.12, 0.055], 121],
    [[0.29, -0.16, 0.205], [0.12, 0.12, 0.055], 122],
    [[-0.27, 0.18, 0.208], [0.13, 0.11, 0.055], 123],
    [[0.26, 0.19, 0.2], [0.13, 0.12, 0.055], 124],
    [[0.0, 0.22, 0.212], [0.15, 0.11, 0.055], 125],
    [[0.02, -0.2, 0.206], [0.14, 0.11, 0.052], 126],
  ];
  for (const [c, r, seed] of leafSpots) {
    out.push(...leafCluster(c, r, orchardLeafMain, orchardLeafUnder, seed, 7));
  }

  // Brimming mound of 11 plump glossy ruby apples, golden pears & blush peaches with stems
  const fruits: readonly [
    x: number,
    y: number,
    z: number,
    r: number,
    kind: 'apple' | 'pear' | 'peach',
  ][] = [
    [-0.25, -0.12, 0.215, 0.074, 'apple'],
    [-0.08, -0.15, 0.222, 0.076, 'peach'],
    [0.1, -0.13, 0.22, 0.072, 'apple'],
    [0.26, -0.1, 0.214, 0.07, 'pear'],
    [-0.26, 0.09, 0.216, 0.072, 'pear'],
    [-0.09, 0.11, 0.226, 0.076, 'apple'],
    [0.09, 0.12, 0.224, 0.074, 'peach'],
    [0.25, 0.1, 0.215, 0.072, 'apple'],
    // Upper center crown mound peaking near targetZ(1) = 0.3266
    [-0.14, -0.01, 0.252, 0.075, 'apple'],
    [0.02, 0.01, 0.266, 0.078, 'pear'],
    [0.16, 0.02, 0.248, 0.073, 'peach'],
  ];

  for (const [idx, [fx, fy, fz, fr, kind]] of fruits.entries()) {
    if (kind === 'pear') {
      // Sculpted teardrop golden pear profile
      out.push(
        ...turn(
          fx,
          fy,
          [
            [fz - fr * 0.85, fr * 0.42, goldenPear],
            [fz - fr * 0.4, fr * 0.92, goldenPear],
            [fz + fr * 0.12, fr * 0.86, goldenPear],
            [fz + fr * 0.62, fr * 0.52, goldenPear],
            [fz + fr * 0.95, fr * 0.22, goldenPear],
          ],
          10,
        ),
        ...beam([fx, fy, fz + fr * 0.88], [fx + 0.012, fy + 0.01, fz + fr * 1.16], 0.01, cedarDark),
      );
    } else {
      const mat = kind === 'apple' ? rubyApple : blushPeach;
      const rz = kind === 'apple' ? fr * 0.88 : fr * 0.92;
      out.push(
        ...ellipsoid([fx, fy, fz], [fr, fr * 0.97, rz], mat, 9),
        ...beam(
          [fx, fy, fz + rz * 0.78],
          [fx + Math.cos(idx * 2.1) * 0.016, fy + Math.sin(idx * 2.1) * 0.014, fz + rz + 0.026],
          0.01,
          cedarDark,
        ),
      );
    }
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4 (shared). Scalloped Woven Pavilion Roof Helper (`orchard-fair-roof` & `marquee`)
// ---------------------------------------------------------------------------

function scallopedTentRoof(
  cx: number,
  cy: number,
  eave: number,
  rx: number,
  ry: number,
  rise: number,
  stripes: number,
  options: { withFinials?: boolean; finialTop?: number } = {},
): Mesh {
  // Concave storybook pavilion catenary cross-section across X
  const profile = (y: number): Vec3[] => [
    [cx - rx, y, eave],
    [cx - rx * 0.72, y, eave + rise * 0.26],
    [cx - rx * 0.36, y, eave + rise * 0.58],
    [cx, y, eave + rise],
    [cx + rx * 0.36, y, eave + rise * 0.58],
    [cx + rx * 0.72, y, eave + rise * 0.26],
    [cx + rx, y, eave],
  ];

  const step = (2 * ry) / stripes;
  const out: Mesh = [];

  for (let i = 0; i < stripes; i++) {
    const y0 = cy - ry + step * i;
    const y1 = y0 + step;
    const stripeMat = i % 2 === 0 ? canvasRose : canvasCream;
    out.push(...loft(profile(y0), profile(y1), stripeMat));

    // Scalloped hanging valance tabs & golden fringe along both eaves (-x and +x)
    const ym = (y0 + y1) * 0.5;
    const valanceDrop = 0.068;
    for (const side of [-1, 1] as const) {
      const ex = cx + side * rx;
      const dx = side * 0.008;
      // 5-point curved cloth scallop tab
      const pTop0: Vec3 = [ex, y0, eave];
      const pTop1: Vec3 = [ex, y1, eave];
      const pMid0: Vec3 = [ex + dx, y0 + step * 0.16, eave - valanceDrop * 0.78];
      const pBot: Vec3 = [ex + dx * 1.2, ym, eave - valanceDrop];
      const pMid1: Vec3 = [ex + dx, y1 - step * 0.16, eave - valanceDrop * 0.78];
      out.push(
        ...polygon([pTop0, pMid0, pBot, pMid1, pTop1], stripeMat),
        // Delicate golden braid trim hugging the bottom of the scallop
        ...beam(pMid0, pBot, 0.012, goldGilt),
        ...beam(pBot, pMid1, 0.012, goldGilt),
      );
    }
  }

  // Golden braided rope piping along both gable ends and eave creases
  for (const s of [-1, 1] as const) {
    out.push(
      ...line(profile(cy + s * ry), 0.024, goldGilt),
      ...beam([cx + s * rx, cy - ry, eave], [cx + s * rx, cy + ry, eave], 0.022, goldGilt),
    );
  }

  // Crimson ridge pole
  out.push(
    ...beam([cx, cy - ry - 0.01, eave + rise], [cx, cy + ry + 0.01, eave + rise], 0.032, rubyGloss),
  );

  if (options.withFinials) {
    const topZ = options.finialTop ?? eave + rise + 0.11;
    const baseZ = eave + rise + 0.01;
    for (const [idx, fy] of [cy - ry * 0.78, cy + ry * 0.78].entries()) {
      out.push(
        ...turn(
          cx,
          fy,
          [
            [baseZ, 0.034, brassBurnished],
            [baseZ + 0.026, 0.044, goldGilt],
            [baseZ + 0.056, 0.024, brassBurnished],
            [topZ, 0.008, goldGilt],
          ],
          8,
        ),
      );
      if (idx === 1) {
        // Tiny fluttering crimson-and-gold pennant flag at one gable finial for directional charm
        out.push(
          ...polygon(
            [
              [cx, fy, baseZ + 0.03],
              [cx, fy, topZ - 0.006],
              [cx + 0.095, fy + 0.03, (baseZ + topZ) * 0.52],
            ],
            canvasCrimson,
          ),
        );
      }
    }
  }

  return out;
}

function orchardStripedRoof(): Mesh {
  return clampXY(
    scallopedTentRoof(0, 0, 0.145, 0.455, 0.455, 0.485, 8, {
      withFinials: true,
      finialTop: targetZ(2),
    }),
    1,
    1,
  );
}

// ---------------------------------------------------------------------------
// 2. `orchard-fair-large` — Cider Fair Marquee (2x1, height 3, targetZ ~1.143)
// ---------------------------------------------------------------------------

function marquee(): Mesh {
  const topZ = targetZ(3);
  const out: Mesh = [
    // Molded mulberry-and-cedar timber deck spanning full 2x1 footprint
    ...moldedPlinth(0.5, 0, 0.95, 0.45, 0.06, 0.065, mulberryDark, cedarWood, brassBurnished),
    // Front entry timber step on +y
    ...box([0.22, 0.41, 0], [0.78, 0.485, 0.06], timberWood),
  ];

  // Four candy-striped cream-and-crimson turned tent posts with burnished brass collars
  for (const px of [-0.36, 1.36]) {
    for (const py of [-0.33, 0.33]) {
      out.push(
        ...cylinder(px, py, 0.12, 0.165, 0.052, 0.044, 10, brassBurnished),
        ...cylinder(px, py, 0.165, 0.725, 0.032, 0.029, 10, creamPaint),
        ...[0.24, 0.37, 0.5, 0.63].flatMap((rz) =>
          cylinder(px, py, rz, rz + 0.042, 0.038, 0.038, 10, rubyGloss),
        ),
        ...cylinder(px, py, 0.695, 0.735, 0.042, 0.046, 10, brassBurnished),
      );
    }
  }

  // Gracefully curved scalloped rose-and-cream woven marquee tent roof
  out.push(...scallopedTentRoof(0.5, 0, 0.72, 0.94, 0.445, 0.32, 10));

  // Three gilded tent finials crowning the marquee ridge along Y (center spire peaking at targetZ(3))
  const ridgeZ = 1.04;
  for (const [fy, h] of [
    [-0.34, 0.082],
    [0, topZ - ridgeZ],
    [0.34, 0.082],
  ] as const) {
    out.push(
      ...turn(
        0.5,
        fy,
        [
          [ridgeZ - 0.005, 0.038, brassBurnished],
          [ridgeZ + h * 0.42, 0.052, goldGilt],
          [ridgeZ + h * 0.72, 0.026, brassBurnished],
          [ridgeZ + h, 0.008, goldGilt],
        ],
        10,
      ),
    );
  }
  // Festive little crimson pennant on the central marquee spire
  out.push(
    ...polygon(
      [
        [0.5, 0, ridgeZ + 0.045],
        [0.5, 0, topZ - 0.005],
        [0.64, 0.02, ridgeZ + (topZ - ridgeZ) * 0.66],
      ],
      canvasCrimson,
    ),
  );

  // Twin mulberry-cloth banquet tables laden with miniature teapots, tiered cake stand & golden platters
  for (const [idx, tx] of [0.06, 0.94].entries()) {
    const ty = 0.03;
    out.push(
      // Turned cedar table pedestal
      ...turn(
        tx,
        ty,
        [
          [0.125, 0.12, cedarWood],
          [0.16, 0.045, cedarWood],
          [0.33, 0.036, timberWood],
          [0.35, 0.14, cedarWood],
        ],
        8,
      ),
      // Draped royal-mulberry woven tablecloth with gilded trim hem
      ...turn(
        tx,
        ty,
        [
          [0.275, 0.242, goldGilt],
          [0.295, 0.246, canvasMulberry],
          [0.365, 0.244, canvasMulberry],
          [0.376, 0.232, idx === 0 ? blushEnamel : creamPaint],
        ],
        12,
      ),
    );

    if (idx === 0) {
      // Table 1: Miniature glazed bone-china teapot + golden fruit platter
      out.push(
        ...turn(
          tx - 0.05,
          ty + 0.02,
          [
            [0.376, 0.046, goldGilt],
            [0.42, 0.082, creamPaint],
            [0.468, 0.068, mulberryPaint],
            [0.488, 0.046, goldGilt],
            [0.514, 0.018, goldGilt],
          ],
          10,
        ),
        ...beam([tx - 0.12, ty + 0.02, 0.43], [tx - 0.17, ty + 0.02, 0.475], 0.018, creamPaint),
        ...beam([tx + 0.02, ty + 0.02, 0.425], [tx + 0.055, ty + 0.02, 0.455], 0.014, goldGilt),
        // Golden cider platter with miniature ruby apples
        ...cylinder(tx + 0.095, ty - 0.05, 0.376, 0.394, 0.075, 0.082, 10, brassBurnished),
        ...ellipsoid([tx + 0.08, ty - 0.05, 0.415], [0.032, 0.032, 0.028], rubyGloss, 7),
        ...ellipsoid([tx + 0.12, ty - 0.04, 0.412], [0.028, 0.028, 0.026], goldGilt, 7),
      );
    } else {
      // Table 2: Two-tier Wonderland cake stand + golden cider pitcher
      out.push(
        ...turn(
          tx - 0.04,
          ty + 0.02,
          [
            [0.376, 0.052, brassBurnished],
            [0.415, 0.022, goldGilt],
            [0.425, 0.105, goldGilt],
            [0.465, 0.092, creamPaint],
            [0.475, 0.075, blushEnamel],
            [0.515, 0.068, creamPaint],
            [0.532, 0.045, blushEnamel],
          ],
          10,
        ),
        ...ellipsoid([tx - 0.04, ty + 0.02, 0.548], [0.024, 0.024, 0.024], rubyGloss, 7),
        // Golden cider pitcher beside the cake stand
        ...turn(
          tx + 0.1,
          ty - 0.04,
          [
            [0.376, 0.044, brassBurnished],
            [0.425, 0.062, goldGilt],
            [0.485, 0.034, brassBurnished],
            [0.505, 0.042, goldGilt],
          ],
          8,
        ),
      );
    }
  }

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 3. `orchard-fair-wall` — Fairground Pennant Wall (edgeWall, height 2, targetZ ~0.735)
// ---------------------------------------------------------------------------

function pennantWall(): Mesh {
  const topZ = targetZ(2);
  const out: Mesh = [
    // Molded royal-mulberry painted timber plinth with subtle cornice lip
    ...box([0.365, -0.485, 0], [0.478, 0.485, 0.095], mulberryDark),
    ...box([0.358, -0.485, 0.092], [0.482, 0.485, 0.128], mulberryPaint),
    ...box([0.372, -0.482, 0.128], [0.468, 0.482, 0.162], creamPaint),
    // Molded crisp cream top rail with fine gold beading
    ...box([0.368, -0.484, 0.575], [0.472, 0.484, 0.625], creamPaint),
    ...box([0.364, -0.484, 0.622], [0.476, 0.484, 0.642], goldGilt),
  ];

  // Four turned cream posts crowned with gleaming burnished-brass acorn finials
  const postYs = [-0.425, -0.142, 0.142, 0.425] as const;
  for (const py of postYs) {
    out.push(
      ...turn(
        0.42,
        py,
        [
          [0.125, 0.042, creamPaint],
          [0.185, 0.034, creamPaint],
          [0.555, 0.032, creamPaint],
          [0.648, 0.04, creamPaint],
          // Gleaming brass acorn finial
          [0.662, 0.038, brassBurnished],
          [0.692, 0.044, goldGilt],
          [0.72, 0.024, goldGilt],
          [topZ, 0.008, brassBurnished],
        ],
        10,
      ),
    );
  }

  // Festive scalloped woven bunting pennants on sagging golden cords across the 3 bays
  const pennantMats = [canvasCrimson, canvasMulberry, canvasGold] as const;
  for (let bay = 0; bay < 3; bay++) {
    const yStart = postYs[bay]!;
    const yEnd = postYs[bay + 1]!;
    const yMid = (yStart + yEnd) * 0.5;
    const sagZ = 0.528;

    // Curved golden bunting cord spanning the bay on both sides
    for (const faceX of [0.368, 0.472] as const) {
      out.push(
        ...line(
          [
            [faceX, yStart, 0.575],
            [faceX, yStart + (yEnd - yStart) * 0.25, 0.545],
            [faceX, yMid, sagZ],
            [faceX, yStart + (yEnd - yStart) * 0.75, 0.545],
            [faceX, yEnd, 0.575],
          ],
          0.012,
          goldGilt,
        ),
      );
    }

    // 3 scalloped cloth pennants per bay with double-sided drape & tiny gold tassel bead
    for (let k = 0; k < 3; k++) {
      const t0 = 0.08 + k * 0.285;
      const t1 = t0 + 0.27;
      const tm = (t0 + t1) * 0.5;
      const ya = yStart + (yEnd - yStart) * t0;
      const yb = yStart + (yEnd - yStart) * t1;
      const ym = yStart + (yEnd - yStart) * tm;
      const za = 0.575 - Math.sin(t0 * Math.PI) * 0.047;
      const zb = 0.575 - Math.sin(t1 * Math.PI) * 0.047;
      const zTip = (za + zb) * 0.5 - 0.215 - (k === 1 ? 0.022 : 0);
      const pMat = pennantMats[(bay * 3 + k) % 3]!;
      const billow = (k % 2 === 0 ? 1 : -1) * 0.008;

      // Front (+x) and back (-x) woven cloth faces
      out.push(
        ...polygon(
          [
            [0.47, ya, za],
            [0.47, yb, zb],
            [0.476 + billow, ym, zTip],
          ],
          pMat,
        ),
        ...polygon(
          [
            [0.37, yb, zb],
            [0.37, ya, za],
            [0.364 + billow, ym, zTip],
          ],
          pMat,
        ),
        // Tiny gold tassel bead at pennant tip
        ...box(
          [0.462 + billow, ym - 0.01, zTip - 0.02],
          [0.484 + billow, ym + 0.01, zTip + 0.004],
          goldGilt,
        ),
      );
    }
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. `orchard-fair-king` — Crowncheck Chess King (1x1, height 5, targetZ ~1.960)
// ---------------------------------------------------------------------------

function chessKing(): Mesh {
  const topZ = targetZ(5);

  // Smooth lustrous Staunton royal-mulberry piano-lacquer shader (ZERO polygon banding!)
  const kingLacquer = material(ramp('purple'), {
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radialSmoothNormal(p, normal);
      // Subtle vertical glossy sheen variation along the turned lacquer shaft
      const latheSheen = Math.sin(p[2] * 6.5) * 0.03;
      return shadeSmooth([44, 16, 62], [116, 44, 144], [192, 122, 212], n, {
        specStrength: 0.72,
        specPower: 32,
        specTint: [252, 240, 255],
        rimGlow: 0.24,
        bias: latheSheen,
      });
    },
  });

  const rubyJewel = smoothSurfaceMaterial('pink', [124, 22, 54], [224, 58, 96], [255, 162, 186], {
    specStrength: 0.85,
    specPower: 36,
    specTint: [255, 246, 250],
    levelBias: 1,
  });

  const out: Mesh = [
    // High-segment (20-seg) lathe-turned Staunton body centered cleanly at (0, 0)
    ...turn(
      0,
      0,
      [
        // Dark-slate & burnished-gold stepped plinth
        [0.0, 0.44, slatePlinth],
        [0.085, 0.44, slatePlinth],
        [0.125, 0.415, goldRadial],
        [0.165, 0.405, creamRadial],
        // Lower bulbous royal-mulberry Staunton torus
        [0.21, 0.415, kingLacquer],
        [0.285, 0.388, kingLacquer],
        [0.345, 0.34, goldRadial],
        [0.395, 0.326, creamRadial],
        [0.44, 0.312, goldRadial],
        // Gracefully tapered concave turned Staunton column shaft
        [0.58, 0.258, kingLacquer],
        [0.76, 0.205, kingLacquer],
        [0.96, 0.168, kingLacquer],
        [1.1, 0.156, kingLacquer],
        // Fluted burnished-gold neck collar
        [1.145, 0.252, goldRadial],
        [1.195, 0.264, creamRadial],
        [1.235, 0.238, goldRadial],
        [1.265, 0.188, kingLacquer],
        // Flared royal Staunton crown chalice
        [1.36, 0.232, kingLacquer],
        [1.475, 0.278, kingLacquer],
        [1.525, 0.265, goldRadial],
        // Domed gilded crown cushion supporting the cross finial
        [1.585, 0.195, goldRadial],
        [1.635, 0.105, brassBurnished],
      ],
      20,
    ),
  ];

  // 12 sculpted burnished-gold fluted beads wrapping the neck collar
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const gx = Math.cos(a) * 0.255;
    const gy = Math.sin(a) * 0.255;
    out.push(...beam([gx, gy, 1.145], [gx * 0.96, gy * 0.96, 1.235], 0.026, brassBurnished));
  }

  // 8 gilded royal crown ribs & jeweled ruby-pink cabochons around the flared imperial crown
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...beam([ca * 0.195, sa * 0.195, 1.27], [ca * 0.278, sa * 0.278, 1.5], 0.022, goldGilt),
      // Gilded crown tip pearl
      ...ellipsoid([ca * 0.265, sa * 0.265, 1.535], [0.026, 0.026, 0.028], goldGilt, 6),
    );
    // Ruby jewel nestled between ribs (larger centerpiece jewel on +y for directional richness)
    const ja = a + Math.PI / 8;
    const isFront = Math.sin(ja) > 0.7;
    const jr = isFront ? 0.056 : 0.036;
    out.push(
      ...ellipsoid(
        [Math.cos(ja) * 0.258, Math.sin(ja) * 0.258, 1.435],
        [jr, jr, jr * 1.15],
        rubyJewel,
        7,
      ),
    );
  }

  // Sculpted beveled ivory-and-gold Cross Pattée finial (wider along X for crisp directional silhouette)
  const crossBase = 1.615;
  const crossMid = 1.79;
  out.push(
    // Vertical tapered ivory arm with flared top & gilded core collar
    ...box([-0.044, -0.042, crossBase], [0.044, 0.042, topZ - 0.03], creamPaint),
    ...box([-0.062, -0.046, topZ - 0.055], [0.062, 0.046, topZ], creamPaint),
    ...box([-0.052, -0.048, crossBase], [0.052, 0.048, crossBase + 0.038], goldGilt),
    // Horizontal tapered ivory cross-bar with flared gilded tips
    ...box([-0.145, -0.04, crossMid - 0.042], [0.145, 0.04, crossMid + 0.042], creamPaint),
    ...box([-0.18, -0.046, crossMid - 0.056], [-0.135, 0.046, crossMid + 0.056], goldGilt),
    ...box([0.135, -0.046, crossMid - 0.056], [0.18, 0.046, crossMid + 0.056], goldGilt),
    // Golden central cross boss & ruby cabochon on both faces
    ...box([-0.056, -0.052, crossMid - 0.052], [0.056, 0.052, crossMid + 0.052], goldGilt),
    ...ellipsoid([0, 0.054, crossMid], [0.03, 0.018, 0.032], rubyJewel, 7),
    ...ellipsoid([0, -0.054, crossMid], [0.03, 0.018, 0.032], rubyJewel, 7),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 6. `orchard-fair-mushroom` — Spotted Parasol Mushroom (1x1, height 4, targetZ ~1.551)
// ---------------------------------------------------------------------------

function mushroom(): Mesh {
  const topZ = targetZ(4);

  // Smooth velvety crimson-to-rose storybook toadstool cap (selfLitRgb: true, ZERO horizontal stripe bands!)
  const toadstoolCap = material(ramp('red'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radialSmoothNormal(p, normal);
      // z in height levels: cap sits roughly z = 2.45..3.80
      const domeT = clamp01((p[2] - 2.42) / 1.38);
      const mottle = noise3(p[0] * 11, p[1] * 11, p[2] * 7, 611) * 0.12;
      // Rich deep berry-crimson under the rolled rim -> velvety scarlet -> sun-warmed rose-coral crown
      const shadowRgb = mixRgb([86, 16, 36], [116, 22, 40], domeT);
      const midRgb = mixRgb([168, 28, 48], [218, 46, 62], domeT);
      const sunRgb = mixRgb([224, 72, 86], [250, 126, 122], domeT);
      return shadeSmooth(shadowRgb, midRgb, sunRgb, n, {
        specStrength: 0.26,
        specPower: 14,
        specTint: [255, 228, 224],
        rimGlow: 0.28,
        bias: mottle,
      });
    },
  });

  // Fluted ivory-cream stalk with vertical fibrous striations & warm cap shadow tuck
  const toadstoolStalk = material(ramp('animal-ivory'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radialSmoothNormal(p, normal);
      const ang = Math.atan2(p[1], p[0]);
      const flute = Math.sin(ang * 18 + noise3(p[0] * 8, p[1] * 8, p[2] * 3, 613) * 0.9) * 0.065;
      // Warm shadow under the overhanging parasol cap (around z = 2.1..2.55 in height levels)
      const capShadow = clamp01((p[2] - 1.85) / 0.72) * -0.22;
      return shadeSmooth([148, 130, 114], [228, 214, 192], [254, 246, 232], n, {
        specStrength: 0.14,
        specPower: 12,
        bias: flute + capShadow,
      });
    },
  });

  const veilCream = smoothSurfaceMaterial(
    'animal-ivory',
    [156, 138, 124],
    [234, 222, 204],
    [255, 250, 238],
    {
      specStrength: 0.12,
      specPower: 10,
      levelBias: 1,
    },
  );
  const gillGold = smoothSurfaceMaterial(
    'yellow',
    [132, 98, 56],
    [206, 168, 108],
    [244, 218, 162],
    {
      specStrength: 0.08,
      specPower: 8,
    },
  );
  const spotIvory = smoothSurfaceMaterial(
    'white',
    [168, 152, 138],
    [240, 232, 218],
    [255, 252, 244],
    {
      specStrength: 0.16,
      specPower: 12,
      levelBias: 1,
    },
  );

  // Lush mossy woodland mound reusing botanicalFoliageMaterial + leafCluster!
  const mossMain = botanicalFoliageMaterial('green', [22, 46, 22], [48, 92, 42], [96, 148, 66], {
    seed: 620,
    zMin: 0.0,
    zMax: 0.68,
    freq: 19.0,
    canopyR: 0.46,
    fringe: 0.36,
  });
  const mossUnder = botanicalFoliageMaterial('grass', [16, 34, 18], [34, 68, 32], [68, 112, 48], {
    seed: 621,
    zMin: 0.0,
    zMax: 0.68,
    freq: 19.0,
    canopyR: 0.46,
    fringe: 0.25,
    shadeShift: -0.16,
  });

  const out: Mesh = [
    // Earthy soil disc beneath mossy cushions
    ...cylinder(0, 0, 0, 0.052, 0.42, 0.36, 14, soilDark, { capBottom: true }),
    // Overlapping mossy woodland leafCluster mound
    ...leafCluster([0, 0, 0.08], [0.34, 0.32, 0.085], mossMain, mossUnder, 622, 9),
    ...leafCluster([-0.24, -0.14, 0.07], [0.19, 0.17, 0.07], mossMain, mossUnder, 623, 8),
    ...leafCluster([0.22, -0.18, 0.068], [0.18, 0.17, 0.068], mossMain, mossUnder, 624, 8),
    ...leafCluster([-0.2, 0.2, 0.072], [0.19, 0.18, 0.072], mossMain, mossUnder, 625, 8),
    ...leafCluster([0.24, 0.16, 0.07], [0.18, 0.16, 0.068], mossMain, mossUnder, 626, 8),
    ...leafCluster([0.04, 0.26, 0.064], [0.16, 0.15, 0.06], mossMain, mossUnder, 627, 7),
  ];

  // Gracefully curved bulbous fluted ivory-cream stalk (smoothTube with natural organic lean)
  out.push(
    ...smoothTube(
      [
        [-0.015, 0.015, 0.07],
        [-0.032, 0.028, 0.26],
        [-0.044, 0.03, 0.5],
        [-0.028, 0.018, 0.74],
        [-0.008, 0.006, 0.94],
        [0, 0, 1.04],
      ],
      [0.205, 0.195, 0.142, 0.118, 0.132, 0.16],
      14,
      toadstoolStalk,
    ),
  );

  // Delicate ruffled veil ring (annulus) draping around upper stalk at z ~0.68..0.77
  const veilSegs = 20;
  const veilInner: Vec3[] = Array.from({ length: veilSegs }, (_, i) => {
    const a = (i / veilSegs) * Math.PI * 2;
    return [-0.025 + Math.cos(a) * 0.118, 0.016 + Math.sin(a) * 0.118, 0.76];
  });
  const veilOuter: Vec3[] = Array.from({ length: veilSegs }, (_, i) => {
    const a = (i / veilSegs) * Math.PI * 2;
    const wave = Math.sin(a * 6) * 0.022;
    const r = 0.198 + wave;
    return [-0.025 + Math.cos(a) * r, 0.016 + Math.sin(a) * r, 0.675 + Math.cos(a * 6) * 0.014];
  });
  for (let i = 0; i < veilSegs; i++) {
    const j = (i + 1) % veilSegs;
    out.push(...quad([veilInner[i]!, veilInner[j]!, veilOuter[j]!, veilOuter[i]!], veilCream));
  }

  // Pale-gold underside gill vault + 16 radial gill ribs fanning from stalk to cap rim
  out.push(...cylinder(0, 0, 0.995, 1.035, 0.145, 0.435, 18, gillGold, { capTop: false }));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...beam([ca * 0.14, sa * 0.14, 0.99], [ca * 0.425, sa * 0.425, 1.015], 0.013, gillGold),
    );
  }

  // Grand smooth-domed crimson-to-rose parasol cap (20-seg, centered at (0, 0), peaking at targetZ(4))
  out.push(
    ...turn(
      0,
      0,
      [
        [1.0, 0.432, toadstoolCap],
        [1.055, 0.468, toadstoolCap],
        [1.135, 0.458, toadstoolCap],
        [1.23, 0.416, toadstoolCap],
        [1.335, 0.342, toadstoolCap],
        [1.43, 0.246, toadstoolCap],
        [1.502, 0.138, toadstoolCap],
        [topZ, 0.014, toadstoolCap],
      ],
      20,
    ),
  );

  // 13 raised creamy-ivory organic toadstool spots tilted along the smooth parasol dome
  const spotSpecs: readonly [ang: number, r: number, z: number, sz: number, tilt: number][] = [
    [0.25, 0.375, 1.24, 0.066, 0.68],
    [1.12, 0.39, 1.21, 0.056, 0.72],
    [2.05, 0.37, 1.245, 0.068, 0.66],
    [2.98, 0.395, 1.205, 0.052, 0.74],
    [3.88, 0.38, 1.235, 0.064, 0.68],
    [4.82, 0.385, 1.22, 0.058, 0.7],
    [5.65, 0.365, 1.255, 0.054, 0.65],
    // Upper ring of spots closer to crown
    [0.68, 0.245, 1.405, 0.062, 0.42],
    [1.92, 0.23, 1.418, 0.054, 0.38],
    [3.22, 0.24, 1.41, 0.06, 0.4],
    [4.55, 0.235, 1.412, 0.052, 0.4],
    [5.72, 0.21, 1.435, 0.048, 0.36],
    // Jaunty off-center crown spot
    [1.4, 0.075, 1.522, 0.046, 0.16],
  ];
  for (const [ang, r, z, sz, tilt] of spotSpecs) {
    const sx = Math.cos(ang) * r;
    const sy = Math.sin(ang) * r;
    const spot = organicDome([0, 0, 0], [sz, sz * 0.9, sz * 0.46], spotIvory, 7);
    const oriented = rotateZ(rotateY(spot, tilt, 0, 0), ang, 0, 0);
    out.push(...translateMesh(oriented, sx, sy, z));
  }

  // Two charming baby toadstools nestled asymmetrically at the foot of the giant stalk
  const babies: readonly [bx: number, by: number, h: number, capR: number][] = [
    [0.275, -0.155, 0.37, 0.142],
    [-0.245, 0.205, 0.285, 0.112],
  ];
  for (const [idx, [bx, by, bh, cr]] of babies.entries()) {
    const capZ = 0.08 + bh * 0.62;
    const localBabyCap = material(ramp('red'), {
      levelBias: 1,
      selfLitRgb: true,
      rgbShader: (p, normal) => {
        const dx = p[0] - bx;
        const dy = p[1] - by;
        const rHoriz = Math.hypot(dx, dy);
        let n: Vec3 = normal;
        if (rHoriz > 1e-4) {
          const nx = (dx / rHoriz) * 0.75 + normal[0] * 0.25;
          const ny = (dy / rHoriz) * 0.75 + normal[1] * 0.25;
          const nz = Math.max(0.18, normal[2]);
          const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
          n = [nx * inv, ny * inv, nz * inv];
        }
        const mottle = noise3(p[0] * 14, p[1] * 14, p[2] * 9, 614 + idx) * 0.1;
        return shadeSmooth([94, 18, 36], [204, 44, 58], [248, 118, 116], n, {
          specStrength: 0.26,
          specPower: 14,
          specTint: [255, 228, 224],
          rimGlow: 0.26,
          bias: mottle,
        });
      },
    });
    out.push(
      ...cylinder(bx, by, 0.06, capZ + 0.02, cr * 0.38, cr * 0.28, 10, veilCream),
      ...turn(
        bx,
        by,
        [
          [capZ, cr * 0.94, localBabyCap],
          [capZ + cr * 0.18, cr * 1.0, localBabyCap],
          [capZ + cr * 0.44, cr * 0.88, localBabyCap],
          [capZ + cr * 0.72, cr * 0.58, localBabyCap],
          [capZ + cr * 0.96, cr * 0.12, localBabyCap],
        ],
        16,
      ),
      // Tiny ivory spots on each baby toadstool cap
      ...organicDome(
        [bx + cr * 0.42, by + cr * 0.22, capZ + cr * 0.66],
        [0.024, 0.024, 0.014],
        spotIvory,
        6,
      ),
      ...organicDome(
        [bx - cr * 0.36, by + cr * 0.26, capZ + cr * 0.68],
        [0.022, 0.022, 0.013],
        spotIvory,
        6,
      ),
      ...organicDome(
        [bx + (idx === 0 ? -0.02 : 0.02), by - cr * 0.34, capZ + cr * 0.74],
        [0.02, 0.02, 0.012],
        spotIvory,
        6,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 7. `orchard-fair-arch` — Heartleaf Playing Card Arch (2x1 passThrough, height 5, targetZ ~1.960)
// ---------------------------------------------------------------------------

function playingCard(cx: number, cy: number, tiltAngle: number): Mesh {
  const halfW = 0.265;
  const halfT = 0.044;
  const z0 = 0.15;
  const z1 = 1.63;
  const out: Mesh = [
    // Crisp beveled ivory-enamel playing card slab
    ...box([cx - halfW, cy - halfT, z0], [cx + halfW, cy + halfT, z1], creamPaint),
  ];

  // Both front (+y) and back (-y) faces: fine gold border rule, central ruby heart & corner Ace pips
  for (const dir of [1, -1] as const) {
    const fy = cy + dir * (halfT + 0.004);
    // Fine gilded border frame
    const bx = halfW - 0.045;
    out.push(
      ...beam([cx - bx, fy, z0 + 0.06], [cx + bx, fy, z0 + 0.06], 0.015, goldGilt),
      ...beam([cx - bx, fy, z1 - 0.06], [cx + bx, fy, z1 - 0.06], 0.015, goldGilt),
      ...beam([cx - bx, fy, z0 + 0.06], [cx - bx, fy, z1 - 0.06], 0.015, goldGilt),
      ...beam([cx + bx, fy, z0 + 0.06], [cx + bx, fy, z1 - 0.06], 0.015, goldGilt),
      // Smoothly sculpted glossy ruby-red central Ace-of-Hearts emblem
      ...sculptedHeart(cx, fy, 0.94, 0.145, 0.17, 0.028, dir, rubyGloss, 14),
      // Corner Ace-of-Hearts mini pip hearts (upper-left & lower-right)
      ...sculptedHeart(cx - dir * 0.145, fy, 1.38, 0.044, 0.052, 0.015, dir, rubyGloss, 8),
      ...sculptedHeart(cx + dir * 0.145, fy, 0.44, 0.044, 0.052, 0.015, dir, rubyGloss, 8),
      // Crisp royal-mulberry "A" corner index strokes
      ...beam([cx - dir * 0.175, fy, 1.46], [cx - dir * 0.145, fy, 1.535], 0.014, mulberryPaint),
      ...beam([cx - dir * 0.115, fy, 1.46], [cx - dir * 0.145, fy, 1.535], 0.014, mulberryPaint),
      ...beam([cx - dir * 0.165, fy, 1.49], [cx - dir * 0.125, fy, 1.49], 0.011, mulberryPaint),
    );
  }

  return rotateY(out, tiltAngle, cx, 0.22);
}

function cardArch(): Mesh {
  const topZ = targetZ(5);
  const out: Mesh = [
    // Twin royal-mulberry & gilded stepped bases flanking the clear pass-through opening
    ...moldedPlinth(-0.14, 0, 0.3, 0.34, 0.095, 0.085, mulberryDark, mulberryPaint, brassBurnished),
    ...moldedPlinth(1.14, 0, 0.3, 0.34, 0.095, 0.085, mulberryDark, mulberryPaint, brassBurnished),
    // Two giant tilted Ace-of-Hearts playing cards leaning inward
    ...playingCard(-0.12, 0, 0.255),
    ...playingCard(1.12, 0, -0.255),
  ];

  // Tilted Royal Crown Keystone Card bridging the arch apex
  const keyCard: Mesh = [...box([0.22, -0.056, 1.44], [0.78, 0.056, 1.8], creamPaint)];
  for (const dir of [1, -1] as const) {
    const fy = dir * 0.06;
    keyCard.push(
      ...beam([0.26, fy, 1.48], [0.74, fy, 1.48], 0.016, goldGilt),
      ...beam([0.26, fy, 1.76], [0.74, fy, 1.76], 0.016, goldGilt),
      ...beam([0.26, fy, 1.48], [0.26, fy, 1.76], 0.016, goldGilt),
      ...beam([0.74, fy, 1.48], [0.74, fy, 1.76], 0.016, goldGilt),
      ...sculptedHeart(0.5, fy, 1.62, 0.115, 0.12, 0.026, dir, rubyGloss, 12),
    );
  }
  out.push(...rotateY(keyCard, 0.09, 0.5, 1.62));

  // Sculpted burnished-gold royal coronet crest atop the keystone card peaking at targetZ(5)
  const crownBase = 1.785;
  out.push(
    ...box([0.34, -0.068, crownBase], [0.66, 0.068, crownBase + 0.048], brassBurnished),
    ...box([0.36, -0.072, crownBase + 0.016], [0.64, 0.072, crownBase + 0.036], goldGilt),
  );
  const tines: readonly [tx: number, h: number][] = [
    [0.36, 0.105],
    [0.43, 0.13],
    [0.5, topZ - crownBase - 0.024],
    [0.57, 0.13],
    [0.64, 0.105],
  ];
  for (const [idx, [tx, th]] of tines.entries()) {
    out.push(
      ...polygon(
        [
          [tx - 0.032, 0.056, crownBase + 0.04],
          [tx + 0.032, 0.056, crownBase + 0.04],
          [tx, 0.03, crownBase + th],
        ],
        goldGilt,
      ),
      ...polygon(
        [
          [tx + 0.032, -0.056, crownBase + 0.04],
          [tx - 0.032, -0.056, crownBase + 0.04],
          [tx, -0.03, crownBase + th],
        ],
        goldGilt,
      ),
      ...ellipsoid(
        [tx, 0, crownBase + th + 0.012],
        [0.022, 0.022, 0.022],
        idx === 2 ? rubyGloss : creamPaint,
        6,
      ),
    );
  }

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 8. `orchard-fair-teacup` — Mulberry Bone-China Teacup (1x1, height 3, targetZ ~1.143)
// ---------------------------------------------------------------------------

function cup(): Mesh {
  const topZ = targetZ(3);

  // Smooth 20-seg glazed bone-china porcelain shader for saucer (selfLitRgb: true, ZERO polygon facets!)
  const saucerPorcelain = material(ramp('purple'), {
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radialSmoothNormal(p, normal);
      const r = Math.hypot(p[0], p[1]);
      // Cream inner saucer well -> lustrous lilac-mulberry rim -> gilded outer rim edge
      if (r > 0.428 && p[2] > 0.42) {
        return shadeSmooth([136, 92, 24], [222, 174, 54], [255, 238, 134], n, {
          specStrength: 0.85,
          specPower: 32,
        });
      }
      if (r > 0.25 && r < 0.275 && p[2] > 0.24) {
        return shadeSmooth([136, 92, 24], [220, 172, 52], [255, 236, 132], n, {
          specStrength: 0.8,
          specPower: 28,
        });
      }
      const isCreamWell = r < 0.26;
      const shadowRgb: Rgb = isCreamWell ? [158, 144, 140] : [76, 36, 102];
      const midRgb: Rgb = isCreamWell ? [236, 224, 210] : [148, 84, 174];
      const sunRgb: Rgb = isCreamWell ? [255, 250, 240] : [214, 158, 228];
      return shadeSmooth(shadowRgb, midRgb, sunRgb, n, {
        specStrength: 0.56,
        specPower: 28,
        specTint: [255, 248, 252],
      });
    },
  });

  // Smooth glazed mulberry-lilac & cream bone-china porcelain shader for teacup with painted floral filigree & gilded rim
  const teacupPorcelain = material(ramp('pink'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: (p, normal) => {
      const n = radialSmoothNormal(p, normal);
      const ang = Math.atan2(p[1], p[0]);
      // z in height levels: cup spans roughly z = 0.48..2.66
      const zLvl = p[2];
      const isInner = p[0] * normal[0] + p[1] * normal[1] < 0;
      // Gilded rim band at the very top lip
      if (zLvl > 2.48) {
        return shadeSmooth([136, 92, 22], [224, 174, 52], [255, 240, 138], n, {
          specStrength: 0.88,
          specPower: 34,
        });
      }
      if (isInner) {
        // Warm luminous cream bone-china interior
        return shadeSmooth([154, 140, 138], [234, 224, 212], [255, 250, 242], n, {
          specStrength: 0.45,
          specPower: 24,
        });
      }
      // Subtle painted gold filigree swag & lilac-to-mulberry porcelain glaze gradient
      const heightT = clamp01((zLvl - 0.52) / 1.95);
      const swag = Math.abs(zLvl - (1.88 + Math.sin(ang * 6) * 0.14)) < 0.055;
      if (swag) {
        return shadeSmooth([148, 108, 36], [226, 182, 68], [255, 240, 152], n, {
          specStrength: 0.72,
          specPower: 26,
        });
      }
      const creamBand = zLvl > 2.12 && zLvl <= 2.48;
      const shadowRgb = creamBand
        ? ([158, 142, 144] as const)
        : mixRgb([68, 30, 94], [116, 56, 132], heightT);
      const midRgb = creamBand
        ? ([238, 226, 216] as const)
        : mixRgb([138, 68, 162], [198, 122, 186], heightT);
      const sunRgb = creamBand
        ? ([255, 250, 244] as const)
        : mixRgb([204, 142, 218], [244, 194, 224], heightT);
      return shadeSmooth(shadowRgb, midRgb, sunRgb, n, {
        specStrength: 0.64,
        specPower: 30,
        specTint: [255, 248, 255],
        rimGlow: 0.18,
      });
    },
  });

  // Swirling warm amber-honey tea inside the cup
  const amberTea = material(ramp('orange'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const r = Math.hypot(x, y);
      const ang = Math.atan2(y, x);
      const swirl = Math.sin(r * 34 - ang * 2.5) * 0.5 + 0.5;
      const ripple = noise3(x * 16, y * 16, z * 10, 801) * 0.12;
      const mid = mixRgb([164, 78, 22], [218, 132, 42], swirl * 0.65);
      return shadeSmooth([94, 38, 12], mid, [252, 206, 114], normal, {
        specStrength: 0.62,
        specPower: 34,
        specTint: [255, 248, 224],
        bias: ripple,
      });
    },
  });

  // Scalloped 20-segment bone-china saucer (gently scalloped outer rim!)
  const saucerSegs = 20;
  const saucerRings: Vec3[][] = [
    Array.from({ length: saucerSegs }, (_, i) => {
      const a = (i / saucerSegs) * Math.PI * 2;
      return [Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.0];
    }),
    Array.from({ length: saucerSegs }, (_, i) => {
      const a = (i / saucerSegs) * Math.PI * 2;
      return [Math.cos(a) * 0.265, Math.sin(a) * 0.265, 0.062];
    }),
    Array.from({ length: saucerSegs }, (_, i) => {
      const a = (i / saucerSegs) * Math.PI * 2;
      return [Math.cos(a) * 0.395, Math.sin(a) * 0.395, 0.135];
    }),
    Array.from({ length: saucerSegs }, (_, i) => {
      const a = (i / saucerSegs) * Math.PI * 2;
      const scallop = 1 + Math.sin(a * 10) * 0.032;
      return [
        Math.cos(a) * 0.455 * scallop,
        Math.sin(a) * 0.455 * scallop,
        0.228 + Math.sin(a * 10) * 0.01,
      ];
    }),
    Array.from({ length: saucerSegs }, (_, i) => {
      const a = (i / saucerSegs) * Math.PI * 2;
      return [Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0.165];
    }),
  ];
  const out: Mesh = [];
  for (let r = 0; r < saucerRings.length - 1; r++) {
    const lo = saucerRings[r]!;
    const hi = saucerRings[r + 1]!;
    const mat = r === 0 ? goldRadial : saucerPorcelain;
    for (let i = 0; i < saucerSegs; i++) {
      const j = (i + 1) % saucerSegs;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  out.push(...polygon(saucerRings[saucerRings.length - 1]!, saucerPorcelain));

  // Smooth 20-segment bone-china teacup body + hollow interior + swirling tea + curved gilded ear-handle
  const cupAssembly: Mesh = [
    ...turn(
      0,
      0,
      [
        // Gilded pedestal foot ring
        [0.155, 0.175, goldRadial],
        [0.215, 0.192, goldRadial],
        [0.255, 0.168, teacupPorcelain],
        // Plump smoothly rounded porcelain belly flaring into a delicate tulip lip
        [0.345, 0.226, teacupPorcelain],
        [0.485, 0.282, teacupPorcelain],
        [0.665, 0.314, teacupPorcelain],
        [0.855, 0.326, teacupPorcelain],
        [1.01, 0.342, teacupPorcelain],
        [1.065, 0.346, goldRadial],
        // Smooth hollow interior descending to the swirling tea surface
        [1.055, 0.312, teacupPorcelain],
        [0.885, 0.285, teacupPorcelain],
      ],
      20,
    ),
    // Swirling warm amber tea liquid surface inside the cup
    ...cylinder(0, 0, 0.87, 0.892, 0.288, 0.288, 20, amberTea),
    // Smoothly curved 12-segment hollow gilded ear-handle (ZERO blocky corners!)
    ...smoothTube(
      [
        [0.295, 0, 0.94],
        [0.355, 0, 1.035],
        [0.425, 0, 1.095],
        [0.472, 0, 1.065],
        [0.482, 0, 0.955],
        [0.468, 0, 0.81],
        [0.438, 0, 0.665],
        [0.402, 0, 0.545],
        [0.355, 0, 0.455],
        [0.302, 0, 0.41],
        [0.255, 0, 0.415],
        [0.225, 0, 0.44],
      ],
      [0.022, 0.026, 0.032, 0.033, 0.03, 0.027, 0.025, 0.024, 0.024, 0.025, 0.026, 0.022],
      8,
      goldGilt,
      { capStart: true, capEnd: true, aspectY: 0.72 },
    ),
    // Delicate upper gilded thumb-scroll flourish cresting at targetZ(3)
    ...smoothTube(
      [
        [0.395, 0, 1.085],
        [0.425, 0, topZ - 0.014],
        [0.462, 0, topZ - 0.024],
        [0.478, 0, 1.075],
      ],
      [0.018, 0.02, 0.017, 0.014],
      6,
      brassBurnished,
      { capStart: true, capEnd: true },
    ),
  ];

  // Delicate white-and-gold sculpted floral medallions around the cup belly
  for (const ang of [Math.PI * 0.5, Math.PI * 0.92, Math.PI * 1.48]) {
    const mx = Math.cos(ang) * 0.312;
    const my = Math.sin(ang) * 0.312;
    cupAssembly.push(
      ...sculptedRose(
        [mx, my, 0.72],
        0.068,
        [Math.cos(ang), Math.sin(ang), 0.14],
        roseCreamOuter,
        blushEnamel,
        ang * 3,
      ),
    );
  }

  // Subtle storybook jaunty tilt resting snugly in the saucer well
  out.push(...rotateY(cupAssembly, -0.055, 0, 0.22));

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 9. `orchard-fair-clock` — The Tumbled Pocket Watch (2x1, height 6, targetZ ~2.368)
// ---------------------------------------------------------------------------

function clock(): Mesh {
  const topZ = targetZ(6);

  // Diagonal candy-striped cream-and-mulberry painted wood shader for curved clock posts
  const candyPostMat = material(ramp('purple'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const ang = Math.atan2(y, x - (x > 0.5 ? 1.24 : -0.24));
      const stripe = Math.sin(z * 5.2 + ang * 2.0);
      const isCream = stripe > 0;
      const shadowRgb: Rgb = isCream ? [154, 140, 134] : [50, 22, 70];
      const midRgb: Rgb = isCream ? [232, 220, 200] : [124, 52, 148];
      const sunRgb: Rgb = isCream ? [255, 248, 236] : [188, 114, 206];
      return shadeSmooth(shadowRgb, midRgb, sunRgb, normal, {
        specStrength: 0.32,
        specPower: 20,
      });
    },
  });

  // Crisp luminous ivory-enamel clock dial with subtle radial chapter ring
  const enamelDial = material(ramp('animal-ivory'), {
    levelBias: 1,
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const fine = noise3(x * 16, y * 16, z * 16, 901) * 0.03;
      return shadeSmooth([178, 168, 156], [242, 236, 222], [255, 252, 244], normal, {
        specStrength: 0.38,
        specPower: 24,
        bias: fine,
      });
    },
  });

  const out: Mesh = [
    // Stepped royal-mulberry & cream plinth spanning full 2x1 footprint
    ...moldedPlinth(0.5, 0, 0.94, 0.38, 0.11, 0.095, mulberryDark, creamPaint, brassBurnished),
  ];

  // Twin jaunty S-curved storybook candy-striped posts with brass collars & finials
  for (const [side, baseX] of [
    [-1, -0.24],
    [1, 1.24],
  ] as const) {
    const curve: Vec3[] = [
      [baseX, 0, 0.2],
      [baseX - side * 0.06, 0, 0.56],
      [baseX + side * 0.07, 0, 0.96],
      [baseX + side * 0.02, 0, 1.32],
      [baseX - side * 0.05, 0, 1.6],
    ];
    out.push(
      ...smoothTube(curve, [0.082, 0.068, 0.064, 0.06, 0.056], 10, candyPostMat, { capEnd: true }),
      // Brass pedestal ferrule, mid-collar & top finial cap
      ...cylinder(baseX, 0, 0.2, 0.275, 0.105, 0.088, 10, brassBurnished),
      ...cylinder(baseX + side * 0.07, 0, 0.92, 0.99, 0.082, 0.082, 10, goldGilt),
      ...turn(
        baseX - side * 0.05,
        0,
        [
          [1.59, 0.072, brassBurnished],
          [1.64, 0.086, goldGilt],
          [1.71, 0.048, brassBurnished],
          [1.77, 0.012, goldGilt],
        ],
        10,
      ),
    );
  }

  // Gracefully arched rose-and-gold crossbar bridging the scrolled posts
  out.push(
    ...smoothTube(
      [
        [-0.21, 0, 1.56],
        [0.14, 0, 1.65],
        [0.5, 0, 1.69],
        [0.86, 0, 1.65],
        [1.21, 0, 1.56],
      ],
      [0.048, 0.052, 0.058, 0.052, 0.048],
      8,
      blushEnamel,
      { capStart: true, capEnd: true },
    ),
    // Central gilded suspension bracket
    ...box([0.43, -0.065, 1.64], [0.57, 0.065, 1.74], brassBurnished),
  );

  // Colossal tilted burnished-brass pocket watch centered at (wx, wy, wz)
  const wx = 0.5;
  const wy = 0.09;
  const wz = 1.37;
  const wSegs = 24;
  const watchCircle = (r: number, y: number): Vec3[] =>
    Array.from({ length: wSegs }, (_, i) => {
      const a = (i / wSegs) * Math.PI * 2;
      return [wx + Math.cos(a) * r, y, wz + Math.sin(a) * r];
    });

  // Smooth lathe-turned pocket watch drum oriented along Y (beveled case back -> fluted band -> polished front bezel)
  const caseProfile: readonly [yOff: number, r: number, mat: Material][] = [
    [-0.145, 0.34, brassBurnished],
    [-0.125, 0.48, brassBurnished],
    [-0.07, 0.555, brassBurnished],
    [0.0, 0.568, goldGilt],
    [0.07, 0.555, brassBurnished],
    [0.125, 0.525, goldGilt],
    [0.145, 0.468, goldGilt],
    [0.118, 0.452, brassBurnished],
  ];
  const watchMesh: Mesh = [];
  for (let k = 0; k < caseProfile.length - 1; k++) {
    const [y0, r0] = caseProfile[k]!;
    const [y1, r1, mat] = caseProfile[k + 1]!;
    const ring0 = watchCircle(r0, wy + y0);
    const ring1 = watchCircle(r1, wy + y1);
    for (let i = 0; i < wSegs; i++) {
      const j = (i + 1) % wSegs;
      watchMesh.push(...quad([ring0[i]!, ring0[j]!, ring1[j]!, ring1[i]!], mat));
    }
  }
  // Back cap & crisp ivory-enamel front dial disc
  watchMesh.push(
    ...polygon([...watchCircle(0.34, wy - 0.145)].reverse(), brassBurnished),
    ...polygon(watchCircle(0.455, wy + 0.122), enamelDial),
    // Ornamental chased ruby-heart medallion on the back of the pocket watch for rich rear views
    ...sculptedHeart(wx, wy - 0.148, wz, 0.16, 0.17, 0.028, -1, rubyGloss, 12),
    // Delicate inner gold chapter ring on the dial
    ...line([...watchCircle(0.34, wy + 0.132), watchCircle(0.34, wy + 0.132)[0]!], 0.012, goldGilt),
  );

  // 12 crisp dark-mulberry/ebony hour markers around the ivory enamel dial
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    const isCardinal = h % 3 === 0;
    const rOut = 0.422;
    const rIn = isCardinal ? 0.345 : 0.368;
    const w = isCardinal ? 0.026 : 0.016;
    watchMesh.push(
      ...beam(
        [wx + Math.cos(a) * rIn, wy + 0.135, wz + Math.sin(a) * rIn],
        [wx + Math.cos(a) * rOut, wy + 0.135, wz + Math.sin(a) * rOut],
        w,
        mulberryDark,
      ),
    );
  }

  // Ornate dark-mulberry hour hand (~2 o'clock), crimson minute hand (~10:50), and gilded center boss
  watchMesh.push(
    ...beam([wx, wy + 0.148, wz], [wx + 0.24, wy + 0.148, wz + 0.135], 0.036, mulberryDark),
    ...ellipsoid([wx + 0.175, wy + 0.15, wz + 0.098], [0.036, 0.014, 0.036], mulberryDark, 6),
    ...beam([wx, wy + 0.156, wz], [wx - 0.125, wy + 0.156, wz + 0.315], 0.024, rubyGloss),
    ...ellipsoid([wx, wy + 0.16, wz], [0.044, 0.022, 0.044], goldGilt, 8),
  );

  // Ribbed antique-brass winding neck & fluted onion crown at top of watch
  watchMesh.push(
    ...turn(
      wx,
      wy,
      [
        [wz + 0.545, 0.068, brassBurnished],
        [wz + 0.625, 0.062, brassBurnished],
        [wz + 0.655, 0.112, goldGilt],
        [wz + 0.71, 0.118, brassBurnished],
        [wz + 0.75, 0.072, goldGilt],
      ],
      12,
    ),
  );

  // Smoothly curved 12-segment arched brass bow loop peaking cleanly at targetZ(6)
  const bowTop = topZ - 0.025;
  const bowPts: Vec3[] = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const a = -0.25 + t * (Math.PI + 0.5);
    return [wx - Math.cos(a) * 0.175, wy, wz + 0.755 + Math.sin(a) * (bowTop - (wz + 0.755))];
  });
  watchMesh.push(
    ...smoothTube(
      bowPts,
      bowPts.map(() => 0.03),
      8,
      goldGilt,
      { capStart: true, capEnd: true },
    ),
  );

  out.push(...rotateY(watchMesh, 0.14, wx, wz));

  // Dangling burnished-brass fob chain curving gracefully from the watch bow to the right post + golden charm
  const chainLinks = 9;
  for (let i = 0; i <= chainLinks; i++) {
    const t = i / chainLinks;
    const cx = 0.68 + t * 0.5;
    const cz = 2.02 - t * 0.44 - Math.sin(t * Math.PI) * 0.26;
    const cy = 0.12 * (1 - t);
    out.push(
      ...ellipsoid([cx, cy, cz], [0.028, 0.022, 0.034], i % 2 === 0 ? goldGilt : brassBurnished, 6),
    );
  }
  // Tiny dangling ruby-heart watch fob charm at the lowest catenary dip
  out.push(...sculptedHeart(0.93, 0.08, 1.48, 0.056, 0.062, 0.018, 1, goldGilt, 8));

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 10. `orchard-fair-hedge` — Buttonleaf Maze Wall (edgeWall, height 2, targetZ ~0.735)
// ---------------------------------------------------------------------------

function hedge(): Mesh {
  const topZ = targetZ(2);

  // Dense lush emerald-boxwood botanical foliage materials (reusing botanicalFoliageMaterial!)
  const boxCore = botanicalFoliageMaterial('green', [14, 32, 18], [26, 56, 30], [46, 86, 44], {
    seed: 1001,
    zMin: 0.34,
    zMax: 1.78,
    freq: 18.0,
    canopyR: 0.58,
    fringe: 0,
    shadeShift: -0.22,
  });
  const boxUnder = botanicalFoliageMaterial('green', [18, 40, 22], [38, 76, 40], [68, 118, 58], {
    seed: 1002,
    zMin: 0.34,
    zMax: 1.78,
    freq: 18.5,
    canopyR: 0.58,
    fringe: 0.38,
    shadeShift: -0.1,
  });
  const boxMain = botanicalFoliageMaterial('grass', [22, 48, 24], [48, 94, 48], [94, 152, 74], {
    seed: 1002,
    zMin: 0.36,
    zMax: 1.8,
    freq: 19.0,
    canopyR: 0.58,
    fringe: 0.44,
  });

  const out: Mesh = [
    // Alternating cream-and-mulberry glazed checkerboard plinth base + gilded coping rail
    ...box([0.335, -0.485, 0], [0.482, 0.485, 0.036], mulberryDark),
    ...Array.from({ length: 8 }, (_, i) => {
      const y0 = -0.48 + i * 0.12;
      const y1 = y0 + 0.118;
      return box(
        [0.34, y0, 0.036],
        [0.478, y1, 0.148],
        i % 2 === 0 ? checkerBerryTile : checkerCreamTile,
      );
    }).flat(),
    ...box([0.332, -0.485, 0.145], [0.484, 0.485, 0.176], goldGilt),
  ];

  // Dense organically sculpted boxwood hedge built ENTIRELY from overlapping leafCluster volumes (ZERO flat box!)
  // Inner dense foliage spine so zero gaps ever show through
  for (let i = 0; i < 6; i++) {
    const py = -0.375 + i * 0.15;
    out.push(
      ...leafCluster([0.395, py, 0.35], [0.115, 0.145, 0.175], boxCore, boxCore, 1010 + i, 8),
    );
  }
  // Lush lower & mid sculpted boxwood bough cushions wrapping both +x and -x faces
  for (let i = 0; i < 7; i++) {
    const py = -0.41 + i * 0.136;
    const jx = (i % 2 === 0 ? 1 : -1) * 0.014;
    out.push(
      ...leafCluster(
        [0.388 + jx, py, 0.285],
        [0.115, 0.125, 0.135],
        boxMain,
        boxUnder,
        1020 + i,
        8,
      ),
      ...leafCluster(
        [0.384 - jx, py, 0.455],
        [0.112, 0.122, 0.132],
        boxMain,
        boxUnder,
        1040 + i,
        8,
      ),
    );
  }
  // Four undulating rounded topiary crown mounds along the crest (peaking cleanly at targetZ(2))
  const crownYs = [-0.355, -0.118, 0.118, 0.355] as const;
  for (const [idx, py] of crownYs.entries()) {
    const tall = idx % 2 === 1;
    const cz = tall ? topZ - 0.12 : topZ - 0.17;
    const rz = tall ? 0.12 : 0.105;
    out.push(...leafCluster([0.388, py, cz], [0.108, 0.132, rz], boxMain, boxUnder, 1060 + idx, 9));
  }

  // Queen-of-Hearts miniature sculpted red & cream roses + gleaming gilded heart studs
  const roseSpots: readonly [x: number, y: number, z: number, dirX: number, redRose: boolean][] = [
    [0.478, -0.34, 0.48, 1, true],
    [0.478, -0.02, 0.56, 1, false],
    [0.478, 0.29, 0.46, 1, true],
    [0.295, -0.22, 0.5, -1, false],
    [0.295, 0.16, 0.52, -1, true],
    [0.39, 0.12, 0.67, 0.2, true],
  ];
  for (const [idx, [rx, ry, rz, dirX, isRed]] of roseSpots.entries()) {
    out.push(
      ...sculptedRose(
        [rx, ry, rz],
        0.048,
        [dirX, 0, 0.25],
        isRed ? roseCrimsonOuter : roseCreamOuter,
        isRed ? roseCrimsonInner : blushEnamel,
        1080 + idx,
      ),
    );
  }
  // Three gilded heart studs gleaming along the +x face of the hedge
  for (const sy of [-0.24, 0.06, 0.35]) {
    const stud = rotateZ(
      sculptedHeart(0, 0, 0, 0.036, 0.04, 0.016, 1, goldGilt, 8),
      -Math.PI / 2,
      0,
      0,
    );
    out.push(...translateMesh(stud, 0.476, sy, 0.33));
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 11. `orchard-fair-plinth` — Checkerberry Plinth (roof, height 1, targetZ ~0.327)
// ---------------------------------------------------------------------------

function checker(): Mesh {
  const topZ = targetZ(1);
  const out: Mesh = [
    // Stepped molded royal-mulberry architectural cornice base
    ...box([-0.445, -0.445, 0], [0.445, 0.445, 0.072], mulberryDark),
    ...box([-0.468, -0.468, 0.068], [0.468, 0.468, 0.135], mulberryPaint),
    // Burnished-gold trim cornice lip
    ...box([-0.484, -0.484, 0.132], [0.484, 0.484, 0.192], brassBurnished),
    ...box([-0.472, -0.472, 0.188], [0.472, 0.472, 0.21], goldGilt),
    // Subtle dark grout bed beneath the 6x6 glazed ceramic tiles
    ...box([-0.454, -0.454, 0.205], [0.454, 0.454, 0.232], slatePlinth),
  ];

  // Finely tiled 6x6 glazed-porcelain blackberry-mulberry & warm-cream checkerboard terrace
  const tileStep = 0.15;
  const gap = 0.005;
  for (let gx = 0; gx < 6; gx++) {
    for (let gy = 0; gy < 6; gy++) {
      const x0 = -0.45 + gx * tileStep + gap;
      const y0 = -0.45 + gy * tileStep + gap;
      const x1 = x0 + tileStep - gap * 2;
      const y1 = y0 + tileStep - gap * 2;
      const isBerry = (gx + gy) % 2 === 1;
      out.push(
        ...box([x0, y0, 0.228], [x1, y1, 0.272], isBerry ? checkerBerryTile : checkerCreamTile),
      );
    }
  }

  // Four low burnished-gold corner finials peaking cleanly at targetZ(1)
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      out.push(
        ...turn(
          sx * 0.448,
          sy * 0.448,
          [
            [0.2, 0.036, brassBurnished],
            [0.275, 0.04, goldGilt],
            [topZ, 0.014, goldGilt],
          ],
          8,
        ),
      );
    }
  }
  // Small glossy ruby-heart royal medallion on the front +y cornice face
  out.push(...sculptedHeart(0, 0.48, 0.115, 0.056, 0.052, 0.014, 1, rubyGloss, 8));

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 12. `orchard-fair-trellis` — Rambling Rose Trellis (edgeWall, height 3, targetZ ~1.143)
// ---------------------------------------------------------------------------

function roseTrellis(): Mesh {
  const topZ = targetZ(3);

  // Lush climbing rose-vine botanical foliage (reusing botanicalFoliageMaterial + leafCluster!)
  const vineCore = botanicalFoliageMaterial('green', [14, 34, 18], [28, 60, 30], [50, 92, 46], {
    seed: 1201,
    zMin: 0.35,
    zMax: 2.7,
    freq: 18.5,
    canopyR: 0.56,
    fringe: 0.18,
    shadeShift: -0.2,
  });
  const vineUnder = botanicalFoliageMaterial('green', [18, 42, 22], [38, 78, 38], [72, 120, 56], {
    seed: 1202,
    zMin: 0.35,
    zMax: 2.7,
    freq: 19.0,
    canopyR: 0.56,
    fringe: 0.44,
    shadeShift: -0.1,
  });
  const vineMain = botanicalFoliageMaterial('grass', [22, 50, 24], [50, 96, 46], [96, 150, 70], {
    seed: 1202,
    zMin: 0.38,
    zMax: 2.72,
    freq: 19.5,
    canopyR: 0.56,
    fringe: 0.48,
  });

  const out: Mesh = [
    // Weathered cedar planter trough base + iron straps + rich soil bed
    ...box([0.32, -0.48, 0], [0.482, 0.48, 0.155], cedarWood),
    ...box([0.312, -0.484, 0.145], [0.486, 0.484, 0.175], timberWood),
    ...box([0.315, -0.482, 0.045], [0.484, 0.482, 0.062], ironRivet),
    ...box([0.335, -0.46, 0.165], [0.468, 0.46, 0.182], soilDark),
    // Molded crisp cream top & bottom trellis rails
    ...edge(-0.478, 0.478, 0.2, 0.242, creamPaint),
    ...edge(-0.482, 0.482, 0.995, 1.055, creamPaint),
    ...box([0.365, -0.484, 1.052], [0.478, 0.484, 1.072], goldGilt),
  ];

  // Three crisp cream posts crowned with gleaming burnished-brass finials peaking at targetZ(3)
  for (const py of [-0.43, 0, 0.43]) {
    out.push(
      ...box([0.375, py - 0.036, 0.17], [0.462, py + 0.036, 1.06], creamPaint),
      ...turn(
        0.418,
        py,
        [
          [1.06, 0.034, brassBurnished],
          [1.095, 0.042, goldGilt],
          [topZ, 0.01, brassBurnished],
        ],
        8,
      ),
    );
  }

  // Crisp cream diamond latticework across both trellis bays
  for (const bayCenter of [-0.215, 0.215]) {
    for (const zMid of [0.42, 0.8]) {
      out.push(
        ...line(
          [
            [0.418, bayCenter, zMid - 0.19],
            [0.418, bayCenter + 0.19, zMid],
            [0.418, bayCenter, zMid + 0.19],
            [0.418, bayCenter - 0.19, zMid],
            [0.418, bayCenter, zMid - 0.19],
          ],
          0.022,
          creamPaint,
        ),
      );
    }
  }

  // Three organically twisting climbing rose vine canes weaving up from the cedar planter
  const vinePaths: readonly (readonly Vec3[])[] = [
    [
      [0.41, -0.34, 0.17],
      [0.445, -0.26, 0.46],
      [0.39, -0.33, 0.76],
      [0.435, -0.18, 1.04],
    ],
    [
      [0.4, 0.04, 0.17],
      [0.445, -0.06, 0.48],
      [0.45, 0.09, 0.78],
      [0.42, 0.02, 1.05],
    ],
    [
      [0.41, 0.34, 0.17],
      [0.385, 0.24, 0.5],
      [0.445, 0.35, 0.82],
      [0.42, 0.24, 1.04],
    ],
  ];
  for (const path of vinePaths) {
    out.push(...smoothTube(path, [0.024, 0.02, 0.018, 0.014], 6, cedarDark));
  }

  // Lush climbing botanical rose foliage draped organically across the diamond lattice
  const foliagePuffs: readonly [Vec3, Vec3, number, boolean][] = [
    // Low planter groundcover foliage
    [[0.41, -0.3, 0.22], [0.095, 0.13, 0.075], 1210, false],
    [[0.41, 0.02, 0.23], [0.095, 0.14, 0.08], 1211, false],
    [[0.41, 0.31, 0.22], [0.095, 0.13, 0.075], 1212, false],
    // Mid-lattice climbing bough clusters (leaving peeks of cream diamond lattice!)
    [[0.43, -0.3, 0.46], [0.088, 0.125, 0.12], 1213, true],
    [[0.43, -0.05, 0.52], [0.09, 0.13, 0.125], 1214, true],
    [[0.39, 0.24, 0.48], [0.088, 0.125, 0.12], 1215, true],
    [[0.43, -0.28, 0.76], [0.092, 0.13, 0.125], 1216, true],
    [[0.44, 0.09, 0.78], [0.095, 0.135, 0.13], 1217, true],
    [[0.43, 0.33, 0.8], [0.09, 0.125, 0.125], 1218, true],
    // Cascading garland crown tumbling over the top rail
    [[0.42, -0.36, 1.01], [0.095, 0.12, 0.095], 1219, true],
    [[0.42, -0.15, 1.04], [0.095, 0.13, 0.1], 1220, true],
    [[0.42, 0.06, 1.03], [0.095, 0.13, 0.1], 1221, true],
    [[0.42, 0.27, 1.02], [0.095, 0.125, 0.095], 1222, true],
  ];
  for (const [c, r, seed, high] of foliagePuffs) {
    out.push(...leafCluster(c, r, high ? vineMain : vineCore, vineUnder, seed, 8));
  }

  // Abundant sculpted multi-petal crimson & blush-pink garden roses on both faces & crest
  const trellisRoses: readonly [
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    blush: boolean,
    sz: number,
  ][] = [
    [0.478, -0.32, 0.42, 1, 0.2, false, 0.064],
    [0.478, -0.1, 0.56, 1, 0.2, true, 0.058],
    [0.478, 0.26, 0.44, 1, 0.2, false, 0.062],
    [0.478, -0.26, 0.78, 1, 0.25, true, 0.06],
    [0.478, 0.1, 0.76, 1, 0.25, false, 0.066],
    [0.478, 0.34, 0.84, 1, 0.25, true, 0.056],
    // Top garland crown roses
    [0.445, -0.18, 1.085, 0.4, 1, false, 0.062],
    [0.435, 0.16, 1.08, 0.4, 1, true, 0.06],
    // Rear (-x) face blossoms so back views are equally lush
    [0.34, -0.24, 0.54, -1, 0.2, false, 0.06],
    [0.34, 0.18, 0.64, -1, 0.2, true, 0.058],
    [0.34, -0.04, 0.88, -1, 0.25, false, 0.062],
  ];
  for (const [idx, [rx, ry, rz, dx, dz, isBlush, sz]] of trellisRoses.entries()) {
    out.push(
      ...sculptedRose(
        [rx, ry, rz],
        sz,
        [dx, 0, dz],
        isBlush ? roseBlushOuter : roseCrimsonOuter,
        isBlush ? roseBlushInner : roseCrimsonInner,
        1250 + idx,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

export const WONDERLAND_MODELS: Readonly<Record<string, () => Mesh>> = {
  'orchard-fair-small': fruitCrate,
  'orchard-fair-large': marquee,
  'orchard-fair-wall': pennantWall,
  'orchard-fair-roof': orchardStripedRoof,
  'orchard-fair-king': chessKing,
  'orchard-fair-mushroom': mushroom,
  'orchard-fair-arch': cardArch,
  'orchard-fair-teacup': cup,
  'orchard-fair-clock': clock,
  'orchard-fair-hedge': hedge,
  'orchard-fair-plinth': checker,
  'orchard-fair-trellis': roseTrellis,
};
