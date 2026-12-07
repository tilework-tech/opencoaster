import { beam, cylinder, material, polygon } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from './botanical-trees';
import { leaf } from './scenery-themes/park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

const MULCH = material(ramp('dirt'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 48), Math.floor(y * 48), 901) - 0.5;
    return [clampByte(66 + n * 22), clampByte(50 + n * 18), clampByte(35 + n * 14)];
  },
});
const TWIG = botanicalBarkMaterial('wood', [44, 30, 22], [74, 52, 36], [96, 70, 46], { seed: 902 });

// Exact PR #340 botanical olive-forest greens (deep cool-forest inner core -> sunlit crown leaf tips)
const LEAF_CORE = botanicalFoliageMaterial('green', [14, 24, 15], [24, 40, 23], [40, 62, 35], {
  seed: 910,
  zMin: 0.04,
  zMax: 0.42,
  freq: 18.0,
  canopyR: 0.4,
  fringe: 0,
  shadeShift: -0.26,
});
const LEAF_UNDER = botanicalFoliageMaterial('green', [18, 31, 18], [34, 54, 30], [60, 88, 48], {
  seed: 911,
  zMin: 0.05,
  zMax: 0.42,
  freq: 18.2,
  canopyR: 0.42,
  fringe: 0.44,
  shadeShift: -0.14,
});
const LEAF_MAIN = botanicalFoliageMaterial('green', [22, 37, 21], [52, 80, 44], [96, 136, 72], {
  seed: 911,
  zMin: 0.08,
  zMax: 0.44,
  freq: 18.5,
  canopyR: 0.42,
  fringe: 0.48,
});
const LEAF_JUNIPER = botanicalFoliageMaterial('green', [16, 30, 19], [38, 66, 38], [76, 114, 62], {
  seed: 912,
  zMin: 0.06,
  zMax: 0.44,
  freq: 19.0,
  canopyR: 0.44,
  fringe: 0.5,
  needleAspect: 1.4,
});
const LEAF_FERN = botanicalFoliageMaterial('grass', [24, 42, 22], [58, 90, 48], [104, 144, 76], {
  seed: 913,
  zMin: 0.08,
  zMax: 0.44,
  freq: 18.8,
  canopyR: 0.44,
  fringe: 0.46,
});

function blossomMaterial(fallback: string, base: Rgb, seed: number): Material {
  return material(ramp(fallback), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const n = (hash2(Math.floor(x * 64 + z * 32), Math.floor(y * 64), seed) - 0.5) * 24;
      const lit = 0.74 + sun * 0.38;
      return [
        clampByte((base[0] + n) * lit),
        clampByte((base[1] + n * 0.9) * lit),
        clampByte((base[2] + n * 0.85) * lit),
      ];
    },
  });
}

const BLOOM_PINK = blossomMaterial('pink', [216, 138, 158], 921);
const BLOOM_WHITE = blossomMaterial('animal-ivory', [236, 228, 214], 922);
const BLOOM_MAGENTA = blossomMaterial('pink', [194, 96, 138], 923);
const BLOOM_PURPLE = blossomMaterial('purple', [156, 116, 194], 924);
const BLOOM_GOLD = blossomMaterial('yellow', [224, 182, 72], 925);

interface LobeSpec {
  at: Vec3;
  radius: Vec3;
  top: Material;
  under?: Material;
}

function buildLobes(lobes: readonly LobeSpec[], seedBase: number): Mesh {
  return lobes.flatMap(({ at, radius, top, under }, i) =>
    leafCluster(at, radius, top, under ?? LEAF_UNDER, seedBase + i * 7, 9),
  );
}

/** Lush cupped multi-petal botanical blossom tuft (replaces flat star polygon). */
function shrubBlossom(
  cx: number,
  cy: number,
  cz: number,
  size: number,
  petalMat: Material,
  eyeMat: Material,
  yaw: number,
): Mesh {
  const out: Mesh = [];
  const petals = 8;
  const basePt: Vec3 = [cx, cy, cz - 0.008];
  for (let i = 0; i < petals; i++) {
    const a = yaw + (i / petals) * Math.PI * 2;
    const outer = i % 2 === 0;
    const rTip = size * (outer ? 1.08 : 0.92);
    const rSide = size * 0.64;
    const lift = outer ? 0.016 : 0.028;
    out.push(
      ...polygon(
        [
          basePt,
          [cx + Math.cos(a - 0.44) * rSide, cy + Math.sin(a - 0.44) * rSide, cz + lift * 0.8],
          [cx + Math.cos(a) * rTip, cy + Math.sin(a) * rTip, cz + lift],
          [cx + Math.cos(a + 0.44) * rSide, cy + Math.sin(a + 0.44) * rSide, cz + lift * 0.8],
        ],
        petalMat,
      ),
    );
  }
  // Raised pollen crown dome
  const eyePts: Vec3[] = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return [cx + Math.cos(a) * size * 0.28, cy + Math.sin(a) * size * 0.28, cz + 0.018];
  });
  const eyeTop: Vec3 = [cx, cy, cz + 0.036];
  for (let i = 0; i < 6; i++) {
    out.push({ v: [eyePts[i]!, eyePts[(i + 1) % 6]!, eyeTop], material: eyeMat });
  }
  return out;
}

/** Shadowed earthy mulch base, woody stems & deep dark foliage shadow core. */
function shrubBase(stemCount: number, seed: number): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.032, 0.26, 0.21, 10, MULCH, { capBottom: true }),
    ...leafCluster([0, 0, 0.12], [0.3, 0.28, 0.13], LEAF_CORE, LEAF_CORE, 930 + seed * 3, 8),
  ];
  for (let i = 0; i < stemCount; i++) {
    const a = (i / stemCount) * Math.PI * 2 + seed;
    out.push(
      ...beam(
        [Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.02],
        [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.16],
        0.026,
        TWIG,
      ),
    );
  }
  return out;
}

/** Variant 0: Lush English hydrangea park bush with deep leafy pockets & blush/ivory floral clusters. */
function hydrangeaShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.24, -0.11, 0.13], radius: [0.18, 0.16, 0.13], top: LEAF_UNDER },
    { at: [0.24, -0.1, 0.13], radius: [0.18, 0.16, 0.13], top: LEAF_UNDER },
    { at: [-0.16, 0.19, 0.14], radius: [0.18, 0.16, 0.14], top: LEAF_MAIN },
    { at: [0.19, 0.17, 0.14], radius: [0.18, 0.16, 0.13], top: LEAF_MAIN },
    { at: [0.02, -0.22, 0.13], radius: [0.17, 0.15, 0.12], top: LEAF_UNDER },
    { at: [-0.09, -0.02, 0.23], radius: [0.18, 0.17, 0.14], top: LEAF_MAIN },
    { at: [0.12, 0.05, 0.24], radius: [0.17, 0.16, 0.14], top: LEAF_MAIN },
    { at: [-0.18, 0.07, 0.22], radius: [0.13, 0.13, 0.11], top: LEAF_MAIN },
    { at: [0.01, 0.09, 0.29], radius: [0.14, 0.13, 0.11], top: LEAF_MAIN },
    { at: [0.2, -0.03, 0.21], radius: [0.12, 0.12, 0.1], top: LEAF_MAIN },
  ];
  const blooms: Mesh = [
    ...shrubBlossom(-0.13, 0.09, 0.34, 0.068, BLOOM_PINK, BLOOM_GOLD, 0.3),
    ...shrubBlossom(0.14, 0.06, 0.35, 0.064, BLOOM_WHITE, BLOOM_GOLD, 0.9),
    ...shrubBlossom(0.02, -0.12, 0.29, 0.06, BLOOM_PINK, BLOOM_GOLD, 1.4),
    ...shrubBlossom(0.22, 0.14, 0.26, 0.056, BLOOM_WHITE, BLOOM_GOLD, 2.0),
    ...shrubBlossom(-0.22, -0.04, 0.26, 0.056, BLOOM_PINK, BLOOM_GOLD, 2.6),
    ...shrubBlossom(0.01, 0.14, 0.37, 0.058, BLOOM_WHITE, BLOOM_GOLD, 0.5),
  ];
  return [...shrubBase(4, 1), ...buildLobes(lobes, 940), ...blooms];
}

/** Variant 1: Spreading layered alpine evergreen juniper bush with sweeping feathery needle boughs. */
function juniperShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.27, -0.09, 0.11], radius: [0.2, 0.15, 0.11], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [0.25, -0.15, 0.11], radius: [0.2, 0.16, 0.11], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [0.03, 0.23, 0.13], radius: [0.21, 0.16, 0.12], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [-0.18, 0.15, 0.15], radius: [0.17, 0.15, 0.12], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [0.26, 0.11, 0.15], radius: [0.16, 0.15, 0.12], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [-0.04, -0.18, 0.16], radius: [0.18, 0.15, 0.12], top: LEAF_JUNIPER, under: LEAF_CORE },
    { at: [-0.12, -0.04, 0.24], radius: [0.17, 0.16, 0.12], top: LEAF_JUNIPER, under: LEAF_UNDER },
    { at: [0.13, 0.02, 0.23], radius: [0.17, 0.15, 0.12], top: LEAF_JUNIPER, under: LEAF_UNDER },
    { at: [0.02, 0.09, 0.29], radius: [0.15, 0.14, 0.11], top: LEAF_MAIN, under: LEAF_JUNIPER },
    { at: [-0.08, 0.04, 0.34], radius: [0.11, 0.1, 0.09], top: LEAF_MAIN, under: LEAF_JUNIPER },
    { at: [0.1, -0.06, 0.31], radius: [0.1, 0.095, 0.085], top: LEAF_MAIN, under: LEAF_JUNIPER },
  ];
  return [...shrubBase(5, 2), ...buildLobes(lobes, 1020)];
}

/** Variant 2: Flowering cottage azalea mound with layered deep foliage & rich magenta/violet blossom sprays. */
function azaleaShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.25, 0.02, 0.13], radius: [0.18, 0.17, 0.13], top: LEAF_UNDER },
    { at: [0.01, -0.23, 0.13], radius: [0.19, 0.15, 0.12], top: LEAF_UNDER },
    { at: [0.25, 0.04, 0.13], radius: [0.18, 0.17, 0.13], top: LEAF_MAIN },
    { at: [-0.04, 0.22, 0.14], radius: [0.19, 0.16, 0.13], top: LEAF_MAIN },
    { at: [-0.14, -0.12, 0.2], radius: [0.16, 0.15, 0.13], top: LEAF_MAIN },
    { at: [0.14, -0.1, 0.21], radius: [0.16, 0.15, 0.13], top: LEAF_MAIN },
    { at: [-0.1, 0.1, 0.25], radius: [0.17, 0.15, 0.13], top: LEAF_MAIN },
    { at: [0.11, 0.11, 0.26], radius: [0.15, 0.15, 0.12], top: LEAF_MAIN },
    { at: [0.0, 0.0, 0.32], radius: [0.13, 0.13, 0.11], top: LEAF_MAIN },
  ];
  const blooms: Mesh = [
    ...shrubBlossom(-0.02, 0.03, 0.38, 0.072, BLOOM_MAGENTA, BLOOM_GOLD, 0.2),
    ...shrubBlossom(0.16, 0.12, 0.33, 0.064, BLOOM_PURPLE, BLOOM_GOLD, 0.8),
    ...shrubBlossom(-0.17, 0.11, 0.31, 0.062, BLOOM_MAGENTA, BLOOM_GOLD, 1.5),
    ...shrubBlossom(0.18, -0.1, 0.3, 0.06, BLOOM_PINK, BLOOM_GOLD, 2.1),
    ...shrubBlossom(-0.16, -0.13, 0.29, 0.058, BLOOM_PURPLE, BLOOM_GOLD, 2.7),
    ...shrubBlossom(0.02, 0.23, 0.26, 0.058, BLOOM_MAGENTA, BLOOM_GOLD, 3.2),
    ...shrubBlossom(-0.24, 0.01, 0.24, 0.054, BLOOM_PINK, BLOOM_GOLD, 1.1),
  ];
  return [...shrubBase(4, 3), ...buildLobes(lobes, 1100), ...blooms];
}

/** Variant 3: Woodland fern & laurel thicket with arching multi-segment feathered fronds radiating from a mossy core. */
function woodlandThicket(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.18, -0.15, 0.13], radius: [0.17, 0.16, 0.12], top: LEAF_UNDER, under: LEAF_CORE },
    { at: [0.18, -0.13, 0.14], radius: [0.17, 0.16, 0.13], top: LEAF_UNDER, under: LEAF_CORE },
    { at: [-0.15, 0.17, 0.14], radius: [0.17, 0.16, 0.13], top: LEAF_MAIN, under: LEAF_CORE },
    { at: [0.16, 0.16, 0.15], radius: [0.17, 0.16, 0.13], top: LEAF_MAIN, under: LEAF_CORE },
    { at: [0, 0, 0.23], radius: [0.19, 0.18, 0.14], top: LEAF_MAIN, under: LEAF_UNDER },
    { at: [-0.07, 0.07, 0.3], radius: [0.13, 0.12, 0.1], top: LEAF_FERN, under: LEAF_MAIN },
    { at: [0.08, -0.05, 0.29], radius: [0.13, 0.12, 0.1], top: LEAF_FERN, under: LEAF_MAIN },
  ];
  const fronds: Mesh = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.18;
    const reach = 0.38 + (i % 2) * 0.05;
    const lift = 0.29 + (i % 3) * 0.035;
    const tipZ = 0.11 + (i % 2) * 0.04;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    fronds.push(
      ...leaf(
        [ca * 0.06, sa * 0.06, 0.13],
        [ca * reach * 0.56, sa * reach * 0.56, lift],
        [ca * reach, sa * reach, tipZ],
        0.082,
        i % 2 === 0 ? LEAF_FERN : LEAF_MAIN,
        LEAF_UNDER,
      ),
    );
  }
  return [...shrubBase(5, 4), ...buildLobes(lobes, 1180), ...fronds];
}

const BUILDERS = [hydrangeaShrub, juniperShrub, azaleaShrub, woodlandThicket] as const;

/** Lush multi-lobe organic park shrubs in physical tile units (four distinct botanical variants). */
export function shrubMesh(variant: number): Mesh {
  const index = ((variant % BUILDERS.length) + BUILDERS.length) % BUILDERS.length;
  return BUILDERS[index]!();
}
