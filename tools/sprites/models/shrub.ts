import { beam, cylinder, material } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { botanicalFoliageMaterial, leafCluster } from './botanical-trees';
import { flower, leaf } from './scenery-themes/park-mesh';

const MULCH = material(ramp('dirt'), { levelBias: -1 });
const TWIG = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const LEAF_SHADOW = botanicalFoliageMaterial('green', [18, 42, 22], [34, 68, 30], [54, 92, 40], {
  seed: 901,
  zMin: 0.04,
  zMax: 0.36,
  freq: 13.5,
  canopyR: 0.36,
  fringe: 0,
  shadeShift: -0.18,
});
const LEAF_DEEP = botanicalFoliageMaterial('green', [24, 52, 26], [46, 86, 36], [76, 118, 48], {
  seed: 902,
  zMin: 0.06,
  zMax: 0.38,
  freq: 13.5,
  canopyR: 0.36,
  fringe: 0.28,
  shadeShift: -0.06,
});
const LEAF_MID = botanicalFoliageMaterial('green', [32, 66, 28], [64, 106, 42], [104, 142, 56], {
  seed: 903,
  zMin: 0.08,
  zMax: 0.4,
  freq: 13.5,
  canopyR: 0.36,
  fringe: 0.3,
});
const LEAF_LIGHT = botanicalFoliageMaterial('grass', [42, 78, 32], [78, 122, 48], [122, 158, 64], {
  seed: 904,
  zMin: 0.12,
  zMax: 0.42,
  freq: 13.5,
  canopyR: 0.36,
  fringe: 0.32,
  shadeShift: 0.06,
});
const LEAF_SUN = botanicalFoliageMaterial('grass', [52, 90, 36], [92, 136, 54], [138, 172, 72], {
  seed: 905,
  zMin: 0.16,
  zMax: 0.44,
  freq: 13.5,
  canopyR: 0.36,
  fringe: 0.34,
  shadeShift: 0.12,
});

const BLOOM_PINK = botanicalFoliageMaterial(
  'pink',
  [158, 96, 118],
  [214, 154, 174],
  [248, 212, 222],
  { seed: 911, zMin: 0.15, zMax: 0.42, freq: 16.0, canopyR: 0.35, fringe: 0 },
);
const BLOOM_WHITE = botanicalFoliageMaterial(
  'animal-ivory',
  [184, 178, 164],
  [226, 220, 206],
  [250, 246, 236],
  { seed: 912, zMin: 0.15, zMax: 0.42, freq: 16.0, canopyR: 0.35, fringe: 0 },
);
const BLOOM_PURPLE = botanicalFoliageMaterial(
  'purple',
  [106, 76, 136],
  [156, 118, 186],
  [202, 170, 224],
  { seed: 913, zMin: 0.15, zMax: 0.42, freq: 16.0, canopyR: 0.35, fringe: 0 },
);
const BLOOM_GOLD = material(ramp('yellow'), {
  rgbShader: () => [218, 176, 68],
});

interface LobeSpec {
  at: Vec3;
  radius: Vec3;
  mat: Material;
}

function buildLobes(lobes: readonly LobeSpec[]): Mesh {
  return lobes.flatMap(({ at, radius, mat }, i) =>
    leafCluster(at, radius, mat, LEAF_SHADOW, 930 + i * 7, 7),
  );
}

/** Shadowed earthy mulch base and low woody branch stems tucked under the foliage. */
function shrubBase(stemCount: number, seed: number): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.03, 0.24, 0.2, 10, MULCH, { capBottom: true }),
    ...leafCluster([0, 0, 0.09], [0.32, 0.29, 0.1], LEAF_SHADOW, LEAF_SHADOW, 920, 8),
  ];
  for (let i = 0; i < stemCount; i++) {
    const a = (i / stemCount) * Math.PI * 2 + seed;
    out.push(
      ...beam(
        [Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.02],
        [Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0.15],
        0.026,
        TWIG,
      ),
    );
  }
  return out;
}

/** Variant 0: Broad rounded hydrangea / boxwood park shrub with pale pink & cream blossom tufts. */
function hydrangeaShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.21, -0.11, 0.12], radius: [0.17, 0.15, 0.12], mat: LEAF_DEEP },
    { at: [0.22, -0.1, 0.12], radius: [0.16, 0.15, 0.12], mat: LEAF_DEEP },
    { at: [-0.15, 0.17, 0.13], radius: [0.16, 0.15, 0.13], mat: LEAF_MID },
    { at: [0.18, 0.15, 0.13], radius: [0.17, 0.15, 0.12], mat: LEAF_MID },
    { at: [0.02, -0.2, 0.12], radius: [0.15, 0.14, 0.11], mat: LEAF_DEEP },
    { at: [-0.08, -0.02, 0.21], radius: [0.17, 0.16, 0.13], mat: LEAF_MID },
    { at: [0.11, 0.04, 0.22], radius: [0.16, 0.15, 0.13], mat: LEAF_LIGHT },
    { at: [-0.16, 0.06, 0.2], radius: [0.12, 0.12, 0.1], mat: LEAF_LIGHT },
    { at: [0.01, 0.09, 0.26], radius: [0.13, 0.12, 0.1], mat: LEAF_SUN },
    { at: [0.19, -0.03, 0.19], radius: [0.11, 0.11, 0.09], mat: LEAF_LIGHT },
  ];
  const blooms: Mesh = [
    ...flower(-0.12, 0.09, 0.3, 0.056, BLOOM_PINK, BLOOM_GOLD),
    ...flower(0.14, 0.06, 0.32, 0.054, BLOOM_WHITE, BLOOM_GOLD),
    ...flower(0.02, -0.11, 0.26, 0.05, BLOOM_PINK, BLOOM_GOLD),
    ...flower(0.22, 0.13, 0.23, 0.048, BLOOM_WHITE, BLOOM_GOLD),
    ...flower(-0.22, -0.04, 0.23, 0.048, BLOOM_PINK, BLOOM_GOLD),
  ];
  return [...shrubBase(4, 0.3), ...buildLobes(lobes), ...blooms];
}

/** Variant 1: Spreading layered evergreen juniper bush with stepped organic bough tiers. */
function juniperShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.24, -0.08, 0.11], radius: [0.18, 0.14, 0.1], mat: LEAF_SHADOW },
    { at: [0.22, -0.14, 0.11], radius: [0.18, 0.15, 0.1], mat: LEAF_SHADOW },
    { at: [0.02, 0.21, 0.12], radius: [0.2, 0.15, 0.11], mat: LEAF_DEEP },
    { at: [-0.16, 0.14, 0.14], radius: [0.16, 0.14, 0.11], mat: LEAF_DEEP },
    { at: [0.24, 0.1, 0.14], radius: [0.15, 0.14, 0.11], mat: LEAF_MID },
    { at: [-0.03, -0.16, 0.15], radius: [0.17, 0.14, 0.11], mat: LEAF_DEEP },
    { at: [-0.11, -0.04, 0.22], radius: [0.16, 0.15, 0.11], mat: LEAF_MID },
    { at: [0.12, 0.02, 0.21], radius: [0.16, 0.14, 0.11], mat: LEAF_MID },
    { at: [0.02, 0.08, 0.26], radius: [0.14, 0.13, 0.1], mat: LEAF_LIGHT },
    { at: [-0.07, 0.03, 0.3], radius: [0.1, 0.09, 0.08], mat: LEAF_SUN },
    { at: [0.09, -0.05, 0.28], radius: [0.095, 0.09, 0.075], mat: LEAF_LIGHT },
  ];
  return [...shrubBase(5, 0.9), ...buildLobes(lobes)];
}

/** Variant 2: Flowering park azalea mound with asymmetric lush canopy and rich magenta/violet blooms. */
function azaleaShrub(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.23, 0.02, 0.12], radius: [0.16, 0.16, 0.12], mat: LEAF_DEEP },
    { at: [0.01, -0.21, 0.12], radius: [0.18, 0.14, 0.11], mat: LEAF_DEEP },
    { at: [0.24, 0.04, 0.12], radius: [0.16, 0.16, 0.12], mat: LEAF_MID },
    { at: [-0.04, 0.2, 0.13], radius: [0.18, 0.15, 0.12], mat: LEAF_MID },
    { at: [-0.13, -0.11, 0.18], radius: [0.15, 0.14, 0.12], mat: LEAF_MID },
    { at: [0.13, -0.09, 0.19], radius: [0.15, 0.14, 0.12], mat: LEAF_LIGHT },
    { at: [-0.09, 0.09, 0.23], radius: [0.16, 0.14, 0.12], mat: LEAF_LIGHT },
    { at: [0.1, 0.1, 0.24], radius: [0.14, 0.14, 0.11], mat: LEAF_SUN },
    { at: [0.0, 0.0, 0.29], radius: [0.12, 0.12, 0.095], mat: LEAF_SUN },
  ];
  const blooms: Mesh = [
    ...flower(-0.02, 0.03, 0.35, 0.06, BLOOM_PINK, BLOOM_GOLD),
    ...flower(0.15, 0.11, 0.3, 0.056, BLOOM_PURPLE, BLOOM_GOLD),
    ...flower(-0.16, 0.1, 0.28, 0.054, BLOOM_PINK, BLOOM_GOLD),
    ...flower(0.17, -0.09, 0.27, 0.052, BLOOM_PINK, BLOOM_GOLD),
    ...flower(-0.15, -0.12, 0.26, 0.05, BLOOM_PURPLE, BLOOM_GOLD),
    ...flower(0.02, 0.22, 0.23, 0.05, BLOOM_PINK, BLOOM_GOLD),
  ];
  return [...shrubBase(4, 1.4), ...buildLobes(lobes), ...blooms];
}

/** Variant 3: Woodland fern & laurel thicket with arching pointed fronds radiating from a leafy core. */
function woodlandThicket(): Mesh {
  const lobes: LobeSpec[] = [
    { at: [-0.17, -0.14, 0.12], radius: [0.16, 0.15, 0.11], mat: LEAF_SHADOW },
    { at: [0.17, -0.12, 0.13], radius: [0.16, 0.15, 0.12], mat: LEAF_DEEP },
    { at: [-0.14, 0.16, 0.13], radius: [0.16, 0.15, 0.12], mat: LEAF_DEEP },
    { at: [0.15, 0.15, 0.14], radius: [0.16, 0.15, 0.12], mat: LEAF_MID },
    { at: [0, 0, 0.21], radius: [0.18, 0.17, 0.13], mat: LEAF_MID },
    { at: [-0.06, 0.06, 0.27], radius: [0.12, 0.11, 0.09], mat: LEAF_LIGHT },
    { at: [0.08, -0.04, 0.26], radius: [0.12, 0.11, 0.09], mat: LEAF_SUN },
  ];
  const fronds: Mesh = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.18;
    const reach = 0.36 + (i % 2) * 0.04;
    const lift = 0.26 + (i % 3) * 0.03;
    const tipZ = 0.12 + (i % 2) * 0.04;
    fronds.push(
      ...leaf(
        [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.12],
        [Math.cos(a) * reach * 0.58, Math.sin(a) * reach * 0.58, lift],
        [Math.cos(a) * reach, Math.sin(a) * reach, tipZ],
        0.075,
        i % 2 === 0 ? LEAF_SUN : LEAF_LIGHT,
        LEAF_MID,
      ),
    );
  }
  return [...shrubBase(5, 2.1), ...buildLobes(lobes), ...fronds];
}

const BUILDERS = [hydrangeaShrub, juniperShrub, azaleaShrub, woodlandThicket] as const;

/** Lush multi-lobe organic park shrubs in physical tile units (four distinct botanical variants). */
export function shrubMesh(variant: number): Mesh {
  const index = ((variant % BUILDERS.length) + BUILDERS.length) % BUILDERS.length;
  return BUILDERS[index]!();
}
