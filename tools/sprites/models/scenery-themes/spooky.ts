import {
  beam,
  box,
  cylinder,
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
import { edge, ellipsoid, line, square, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Lichen-stained dark Gothic ashlar crypt stone with recessed damp mortar & pale moss flecks. */
const slate: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 10;
    const row = Math.floor(course);
    const fz = course - row;
    const block = along * 4.5 + (row & 1) * 0.5;
    const col = Math.floor(block);
    const fx = block - col;
    const isVert = Math.abs(normal[2]) < 0.55;
    const seam = isVert && (fz < 0.11 || fx < 0.08);
    const bVar = (hash2(col, row, 503) - 0.5) * 26;
    const grit = (hash2(Math.floor(along * 46), Math.floor(pz * 46), 509) - 0.5) * 14;
    const lichenN = hash2(Math.floor(along * 8), Math.floor(pz * 8), 521);
    const lichen = lichenN > 0.72 ? (lichenN - 0.72) * 75 : 0;
    if (seam) return [clamp(54), clamp(58 + lichen * 0.2), clamp(68)];
    const d = bVar + grit + (isVert && fz > 0.86 ? 9 : 0);
    return [
      clamp(90 + d - lichen * 0.25),
      clamp(94 + d + lichen * 0.45),
      clamp(106 + d - lichen * 0.3),
    ];
  },
});

/** Deep weathered charnel granite for buttresses, plinths & shadows. */
const dark: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  levelBias: -0.45,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 523) - 0.5) * 20;
    return [clamp(62 + grit), clamp(64 + grit), clamp(76 + grit * 1.05)];
  },
});

/** Weathered graveyard limestone & trim moldings with subtle lichen pitting & sunlit highlight. */
const stone: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 541) - 0.5) * 22;
    const damp = pz < 0.28 ? (0.28 - pz) * -42 : 0;
    const d = grit + damp;
    return [clamp(150 + d), clamp(148 + d * 0.98), clamp(140 + d * 0.94)];
  },
});

/** Deep antique plum-charcoal weathered Gothic slate roof shingles (zero neon cartoon purple!). */
const plumSlate: Material = material(ramp('purple'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 16;
    const row = Math.floor(course);
    const fz = course - row;
    const col = Math.floor(along * 10 + (row & 1) * 0.5);
    const fx = along * 10 + (row & 1) * 0.5 - col;
    const seam = fz < 0.16 || fx < 0.1 ? -24 : fz > 0.84 ? 10 : 0;
    const tVar = (hash2(col, row, 547) - 0.5) * 22;
    const d = seam + tVar;
    return [clamp(78 + d * 0.85), clamp(60 + d * 0.72), clamp(94 + d)];
  },
});

/** Leaded twilight stained-glass Gothic lancet window panes. */
const stainedViolet: Material = material(ramp('purple'), {
  finish: 'glass',
  levelBias: 0.15,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const d1 = Math.abs(((((x + y) * 18 + pz * 18) % 1) + 1) % 1);
    const d2 = Math.abs(((((x + y) * 18 - pz * 18) % 1) + 1) % 1);
    if (d1 < 0.12 || d2 < 0.12) return [36, 32, 42];
    const glow = Math.sin(pz * 14) * 16;
    return [clamp(108 + glow), clamp(76 + glow * 0.7), clamp(142 + glow)];
  },
});

/** Hand-forged black wrought iron with aged rust/verdigris sheen. */
const iron: Material = material(ramp('steel'), {
  finish: 'metal',
  levelBias: -0.45,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 52), Math.floor((y + pz) * 52), 557) - 0.5) * 18;
    return [clamp(54 + grit), clamp(58 + grit), clamp(68 + grit * 1.05)];
  },
});

const voidBlack: Material = material(ramp('gloom'), {
  levelBias: -0.6,
  rgbShader: () => [22, 20, 28],
});

/** Weathered ivory skull bone & gossamer cobweb silk. */
const bone: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor((x + y) * 48), Math.floor(pz * 48), 563) - 0.5) * 18;
    const age = Math.sin(x * 16 + pz * 14) * 8;
    const d = grit + age;
    return [clamp(208 + d), clamp(198 + d * 0.96), clamp(174 + d * 0.9)];
  },
});

/** Deeply fissured ancient gnarled dead-oak bark with silver-grey lichen streaks. */
const deadBark: Material = material(ramp('animal-chestnut'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const furrow = Math.sin((x - y) * 34 + Math.sin(pz * 9) * 1.6) * 18;
    const grain = (hash2(Math.floor((x + y) * 40), Math.floor(pz * 56), 569) - 0.5) * 20;
    const lichen = hash2(Math.floor((x + y) * 12), Math.floor(pz * 12), 571) > 0.82 ? 24 : 0;
    const d = furrow + grain;
    return [
      clamp(78 + d + lichen * 0.6),
      clamp(60 + d * 0.8 + lichen * 0.8),
      clamp(46 + d * 0.65 + lichen * 0.5),
    ];
  },
});

const deadWoodLight: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 38), Math.floor(pz * 56), 577) - 0.5) * 22;
    return [clamp(112 + grain), clamp(86 + grain * 0.82), clamp(64 + grain * 0.68)];
  },
});

/** Heirloom ribbed harvest pumpkin rind with natural mottled gourd skin & deep rib crevices. */
const pumpkinRind: Material = material(ramp('orange'), {
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const ang = Math.atan2(normal[1], normal[0]);
    const rib = Math.cos(ang * 14) * 18;
    const mottle = (hash2(Math.floor(x * 42), Math.floor((y + pz) * 42), 587) - 0.5) * 20;
    const d = rib + mottle;
    return [clamp(198 + d), clamp(102 + d * 0.72), clamp(32 + d * 0.35)];
  },
});

/** Warm flickering interior candlelit amber window & jack-o'-lantern glow. */
const amber: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const flick = Math.sin(pz * 24 + (x + y) * 16) * 16;
    return [clamp(248), clamp(188 + flick), clamp(72 + flick * 0.8)];
  },
});

/** Atmospheric eerie spectral emerald-teal ghost/witchfire glow (rich, not cartoon neon). */
const ghost: Material = material(ramp('green'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const swirl = Math.sin(pz * 28 + (x - y) * 24) * 20;
    return [clamp(96 + swirl * 0.7), clamp(210 + swirl), clamp(138 + swirl * 0.8)];
  },
});

/** Arcane amethyst cauldron embers. */
const emberPurple: Material = material(ramp('purple'), {
  fixedLevel: 4,
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 50), Math.floor(y * 50), 593);
    return n > 0.55 ? [168, 92, 204] : [86, 44, 118];
  },
});

const gloomMoss = botanicalFoliageMaterial('green', [18, 34, 20], [34, 58, 30], [56, 84, 42], {
  seed: 3501,
  zMin: 0.0,
  zMax: 0.8,
  freq: 15,
  canopyR: 0.36,
  fringe: 0.36,
});
const gloomMossDeep = botanicalFoliageMaterial('grass', [14, 28, 18], [26, 46, 26], [44, 68, 34], {
  seed: 3502,
  zMin: 0.0,
  zMax: 0.8,
  freq: 15,
  canopyR: 0.36,
  fringe: 0.32,
});

function pointedFace(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  mat: Material,
): Mesh {
  const half = width / 2;
  return polygon(
    [
      [x, y - half, z],
      [x, y + half, z],
      [x, y + half, z + height * 0.62],
      [x, y, z + height],
      [x, y - half, z + height * 0.62],
    ],
    mat,
  );
}

function traceriedWindow(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  mat: Material,
): Mesh {
  return [
    ...pointedFace(x, y, z - 0.04, width + 0.1, height + 0.12, stone),
    ...pointedFace(x + 0.008, y, z, width, height, voidBlack),
    ...pointedFace(x + 0.016, y, z + 0.04, width * 0.74, height * 0.82, mat),
    // Gothic stone sill & wrought-iron tracery mullions
    ...box([x - 0.01, y - width * 0.56, z - 0.055], [x + 0.036, y + width * 0.56, z - 0.01], stone),
    ...beam([x + 0.024, y, z + 0.04], [x + 0.024, y, z + height * 0.83], 0.028, iron),
    ...beam(
      [x + 0.024, y - width * 0.39, z + height * 0.48],
      [x + 0.024, y + width * 0.39, z + height * 0.48],
      0.026,
      iron,
    ),
  ];
}

function spire(x: number, y: number, start: number, width: number, height: number): Mesh {
  return [
    ...square(x, y, start, start + height * 0.12, width, width * 1.07, dark),
    ...square(
      x,
      y,
      start + height * 0.12,
      start + height * 0.32,
      width * 1.06,
      width * 0.72,
      plumSlate,
    ),
    ...square(
      x,
      y,
      start + height * 0.32,
      start + height * 0.62,
      width * 0.72,
      width * 0.34,
      plumSlate,
    ),
    ...square(
      x,
      y,
      start + height * 0.62,
      start + height * 0.9,
      width * 0.34,
      width * 0.06,
      plumSlate,
    ),
    // Gothic wrought-iron finial spire & crosspiece
    ...beam([x, y, start + height * 0.88], [x, y, start + height], width * 0.085, iron),
    ...beam(
      [x - width * 0.14, y, start + height * 0.96],
      [x + width * 0.14, y, start + height * 0.96],
      width * 0.055,
      iron,
    ),
  ];
}

function crypt(): Mesh {
  const front = (mesh: Mesh): Mesh => rotateZ(mesh, Math.PI / 2);
  const windows = [-0.02, 2.02].flatMap((x) => [
    ...front(traceriedWindow(1.24, -x, 0.64, 0.275, 0.58, amber)),
    ...front(traceriedWindow(1.24, -x, 1.38, 0.21, 0.28, stainedViolet)),
  ]);
  return [
    // Cracked stepped charnel stone foundation
    ...box([-0.44, -0.45, 0], [2.44, 1.39, 0.085], dark),
    ...box([-0.37, -0.35, 0.085], [2.37, 1.34, 0.165], stone),
    ...box([0.18, -0.28, 0.16], [1.83, 0.99, 1.46], slate),
    ...box([0.62, 0.37, 0.16], [1.38, 1.24, 1.84], dark),
    ...spire(1, 0.84, 1.8, 0.44, 1.06),
    // Twin flanking Gothic towers with stepped corner buttresses, stringcourses & slate spires
    ...[-0.02, 2.02].flatMap((x) => [
      ...box([x - 0.315, 0.53, 0.16], [x + 0.315, 1.24, 1.75], slate),
      ...box([x - 0.35, 0.48, 1.52], [x + 0.35, 1.3, 1.61], stone),
      ...box([x - 0.35, 0.48, 0.72], [x + 0.35, 1.29, 0.78], stone),
      ...spire(x, 0.88, 1.72, 0.365, x > 1 ? 0.68 : 0.82),
      // Projecting stepped Gothic stone buttress quoins
      ...[0.23, 0.46, 1.03, 1.27].flatMap((z) =>
        box([x - 0.31, 1.22, z], [x - 0.16, 1.27, z + 0.06], stone),
      ),
    ]),
    ...windows,
    ...traceriedWindow(1.835, 0.08, 0.66, 0.36, 0.63, stainedViolet),
    // Pointed Gothic portal with iron-studded double doors & carved stone hood-mold
    ...front(pointedFace(1.25, -1, 0.19, 0.59, 1.08, stone)),
    ...front(pointedFace(1.26, -1, 0.21, 0.45, 0.99, voidBlack)),
    ...front(beam([1.268, -1, 0.22], [1.268, -1, 1.15], 0.026, iron)),
    ...front(traceriedWindow(1.25, -1, 1.33, 0.28, 0.35, amber)),
    // Broken stone crypt steps & creeping churchyard ivy clusters
    ...box([0.56, 1.16, 0.08], [1.44, 1.45, 0.18], stone),
    ...box([0.66, 1.22, 0.175], [1.34, 1.38, 0.245], dark),
    ...leafCluster([0.42, 1.28, 0.18], [0.14, 0.12, 0.1], gloomMoss, gloomMossDeep, 3510, 7),
    ...leafCluster([1.58, 1.28, 0.18], [0.14, 0.12, 0.1], gloomMoss, gloomMossDeep, 3511, 7),
    // Twin wrought-iron entrance posts with eerie spectral lanterns
    ...[0.53, 1.47].flatMap((x) => [
      ...cylinder(x, 1.32, 0.21, 0.63, 0.048, 0.056, 8, iron),
      ...ellipsoid([x, 1.32, 0.675], [0.068, 0.068, 0.085], ghost, 10),
      ...square(x, 1.32, 0.74, 0.83, 0.078, 0, iron),
    ]),
    // Pitched nave antique plum-slate roof with wrought-iron ridge cresting
    ...box([0.22, -0.32, 1.43], [1.79, 0.53, 1.51], dark),
    ...quad(
      [
        [0.22, -0.32, 1.51],
        [1.79, -0.32, 1.51],
        [1.79, 0.11, 1.99],
        [0.22, 0.11, 1.99],
      ],
      plumSlate,
    ),
    ...quad(
      [
        [0.22, 0.11, 1.99],
        [1.79, 0.11, 1.99],
        [1.79, 0.54, 1.51],
        [0.22, 0.54, 1.51],
      ],
      plumSlate,
    ),
    ...beam([0.22, 0.11, 2.01], [1.79, 0.11, 2.01], 0.036, iron),
    ...polygon(
      [
        [1.79, -0.32, 1.51],
        [1.79, 0.11, 1.99],
        [1.79, 0.54, 1.51],
      ],
      slate,
    ),
    ...polygon(
      [
        [0.22, -0.32, 1.51],
        [0.22, 0.11, 1.99],
        [0.22, 0.54, 1.51],
      ],
      slate,
    ),
  ];
}

function pumpkin(): Mesh {
  // 14-ribbed deeply sculpted heirloom harvest pumpkin with gnarled vine stem & mossy leaves
  const ribbed = Array.from({ length: 14 }, (_, rib) => {
    const angle = (rib / 14) * Math.PI * 2;
    return rotateZ(ellipsoid([0.21, 0, 0.53], [0.245, 0.165, 0.43], pumpkinRind, 12), angle);
  }).flat();
  const face = (points: readonly (readonly [number, number])[], mat: Material): Mesh =>
    polygon(
      points.map(([y, z]): Vec3 => [0.482 - y * y * 1.06 - (z - 0.54) ** 2 * 1.04, y, z]),
      mat,
    );
  return [
    ...leafCluster([-0.22, 0.24, 0.11], [0.16, 0.14, 0.08], gloomMoss, gloomMossDeep, 3520, 7),
    ...leafCluster([0.2, -0.25, 0.11], [0.15, 0.14, 0.08], gloomMoss, gloomMossDeep, 3521, 7),
    ...ellipsoid([0, 0, 0.51], [0.39, 0.395, 0.45], pumpkinRind, 14),
    ...ribbed,
    // Gnarled curved woody vine stalk & curling tendril
    ...line(
      [
        [0, 0, 0.91],
        [0.025, -0.015, 1.04],
        [-0.08, -0.04, 1.15],
        [-0.16, -0.03, 1.19],
      ],
      0.11,
      deadBark,
    ),
    ...line(
      [
        [0.02, 0.02, 0.95],
        [0.14, 0.16, 0.97],
        [0.22, 0.24, 0.89],
      ],
      0.028,
      gloomMoss,
    ),
    // Beveled carved jack-o'-lantern eyes, triangle nose & jagged glowing grin
    ...face(
      [
        [-0.32, 0.51],
        [-0.17, 0.745],
        [-0.07, 0.545],
      ],
      voidBlack,
    ),
    ...face(
      [
        [0.065, 0.545],
        [0.165, 0.75],
        [0.32, 0.515],
      ],
      voidBlack,
    ),
    ...face(
      [
        [-0.28, 0.54],
        [-0.17, 0.685],
        [-0.108, 0.56],
      ],
      amber,
    ),
    ...face(
      [
        [0.105, 0.56],
        [0.168, 0.692],
        [0.278, 0.545],
      ],
      amber,
    ),
    ...face(
      [
        [-0.045, 0.47],
        [0.0, 0.545],
        [0.045, 0.47],
      ],
      amber,
    ),
    ...face(
      [
        [-0.3, 0.435],
        [-0.02, 0.395],
        [0.305, 0.438],
        [0.215, 0.26],
        [-0.215, 0.26],
      ],
      voidBlack,
    ),
    ...face(
      [
        [-0.248, 0.402],
        [0.245, 0.408],
        [0.175, 0.308],
        [-0.182, 0.302],
      ],
      amber,
    ),
    ...face(
      [
        [-0.09, 0.41],
        [-0.02, 0.408],
        [-0.03, 0.333],
        [-0.093, 0.333],
      ],
      voidBlack,
    ),
    ...face(
      [
        [0.082, 0.3],
        [0.155, 0.308],
        [0.152, 0.368],
        [0.097, 0.37],
      ],
      voidBlack,
    ),
  ];
}

/** Tapered smooth-ring gnarled limb segment (zero boxy beams!). */
function gnarledLimb(
  points: readonly Vec3[],
  r0: number,
  r1: number,
  mat: Material,
  segs = 8,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const t0 = i / (points.length - 1);
    const t1 = (i + 1) / (points.length - 1);
    const ra = r0 + (r1 - r0) * t0;
    const rb = r0 + (r1 - r0) * t1;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) continue;
    const dir: Vec3 = [dx / len, dy / len, dz / len];
    const ref: Vec3 = Math.abs(dir[2]) > 0.92 ? [1, 0, 0] : [0, 0, 1];
    const ux = dir[1] * ref[2] - dir[2] * ref[1];
    const uy = dir[2] * ref[0] - dir[0] * ref[2];
    const uz = dir[0] * ref[1] - dir[1] * ref[0];
    const uLen = Math.hypot(ux, uy, uz);
    const u: Vec3 = [ux / uLen, uy / uLen, uz / uLen];
    const v: Vec3 = [
      dir[1] * u[2] - dir[2] * u[1],
      dir[2] * u[0] - dir[0] * u[2],
      dir[0] * u[1] - dir[1] * u[0],
    ];
    const ring = (c: Vec3, r: number): Vec3[] =>
      Array.from({ length: segs }, (_, k) => {
        const ang = (k / segs) * Math.PI * 2;
        const ca = Math.cos(ang) * r;
        const sa = Math.sin(ang) * r;
        return [
          c[0] + u[0] * ca + v[0] * sa,
          c[1] + u[1] * ca + v[1] * sa,
          Math.max(0, c[2] + u[2] * ca + v[2] * sa),
        ];
      });
    const rA = ring(a, ra);
    const rB = ring(b, rb);
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      out.push(...quad([rA[k]!, rA[kn]!, rB[kn]!, rB[k]!], mat));
    }
  }
  return out;
}

function deadTree(): Mesh {
  const boughs: readonly [readonly Vec3[], number, number, Material][] = [
    [
      [
        [0.01, 0, 0.72],
        [0.18, -0.2, 1.06],
        [0.3, -0.28, 1.48],
        [0.4, -0.17, 1.66],
      ],
      0.068,
      0.014,
      deadBark,
    ],
    [
      [
        [-0.14, 0.02, 1.04],
        [-0.36, 0.25, 1.32],
        [-0.41, 0.28, 1.72],
        [-0.3, 0.36, 1.88],
      ],
      0.064,
      0.013,
      deadWoodLight,
    ],
    [
      [
        [-0.17, -0.05, 1.28],
        [-0.28, -0.33, 1.65],
        [-0.12, -0.42, 1.9],
      ],
      0.054,
      0.012,
      deadBark,
    ],
    [
      [
        [-0.12, 0.05, 1.54],
        [0.06, 0.19, 1.86],
        [0.13, 0.12, 2.13],
      ],
      0.048,
      0.011,
      deadWoodLight,
    ],
    // Crooked secondary twigs
    [
      [
        [0.24, -0.24, 1.3],
        [0.39, -0.39, 1.46],
        [0.44, -0.34, 1.58],
      ],
      0.032,
      0.008,
      deadBark,
    ],
    [
      [
        [-0.38, 0.27, 1.52],
        [-0.47, 0.08, 1.72],
        [-0.43, -0.02, 1.84],
      ],
      0.03,
      0.008,
      deadWoodLight,
    ],
    [
      [
        [0.03, 0.17, 1.82],
        [0.15, 0.38, 1.94],
        [0.24, 0.34, 2.04],
      ],
      0.028,
      0.008,
      deadBark,
    ],
    [
      [
        [0.18, -0.2, 1.06],
        [0.28, 0.06, 1.3],
        [0.38, 0.16, 1.44],
      ],
      0.032,
      0.009,
      deadWoodLight,
    ],
  ];
  return [
    // Mossy root earth mound
    ...leafCluster([0, 0, 0.06], [0.34, 0.32, 0.07], gloomMoss, gloomMossDeep, 3530, 8),
    // Smooth tapering gnarled twisted main trunk (10-segment organic cross-section!)
    ...gnarledLimb(
      [
        [0.03, 0, 0.04],
        [0.1, 0.02, 0.45],
        [-0.08, 0.05, 0.96],
        [-0.14, 0.04, 1.38],
        [-0.1, 0.04, 1.66],
      ],
      0.165,
      0.055,
      deadBark,
      10,
    ),
    // Dark tree hollow knot on the trunk
    ...ellipsoid([0.11, 0.08, 0.56], [0.045, 0.052, 0.095], voidBlack, 8),
    // Crooked tapering primary limbs & spiny twigs
    ...boughs.flatMap(([pts, r0, r1, mat]) => gnarledLimb(pts, r0, r1, mat, 7)),
    // Five flared grasping buttress roots gripping the earth
    ...[
      [0.42, -0.08],
      [-0.38, 0.09],
      [0.04, 0.41],
      [-0.18, -0.38],
      [0.28, 0.3],
    ].flatMap(([rx, ry]) =>
      gnarledLimb(
        [
          [0.04, 0, 0.28],
          [rx! * 0.56, ry! * 0.68, 0.1],
          [rx!, ry!, 0.02],
        ],
        0.064,
        0.018,
        deadBark,
        7,
      ),
    ),
  ];
}

function gargoyle(): Mesh {
  return [
    // Molded Gothic stone plinth with recessed trefoil faces & churchyard moss
    ...square(0, 0, 0, 0.12, 0.33, 0.315, stone),
    ...square(0, 0, 0.12, 0.78, 0.245, 0.21, dark),
    ...box([0.218, -0.11, 0.22], [0.242, 0.11, 0.68], slate),
    ...square(0, 0, 0.78, 0.9, 0.285, 0.3, stone),
    ...leafCluster([-0.22, 0.22, 0.12], [0.11, 0.1, 0.07], gloomMoss, gloomMossDeep, 3540, 6),
    // Anatomically sculpted hunched stone gargoyle body, haunches, spine & snarling horned head
    ...ellipsoid([-0.03, 0, 1.05], [0.215, 0.195, 0.215], slate, 14),
    ...ellipsoid([0.085, 0, 1.255], [0.155, 0.145, 0.16], stone, 14),
    ...ellipsoid([0.198, 0, 1.18], [0.112, 0.095, 0.072], slate, 10),
    // Swept ribbed leathery bat wings, curved demon horns, glowing eyes & stone talons
    ...[-1, 1].flatMap((side) => [
      ...polygon(
        [
          [-0.145, side * 0.095, 1.08],
          [-0.235, side * 0.4, 1.52],
          [-0.275, side * 0.46, 1.21],
          [-0.205, side * 0.38, 1.25],
          [-0.13, side * 0.165, 0.985],
        ],
        slate,
      ),
      ...line(
        [
          [-0.135, side * 0.095, 1.04],
          [-0.228, side * 0.395, 1.52],
          [-0.268, side * 0.455, 1.21],
        ],
        0.032,
        stone,
      ),
      ...beam([-0.19, side * 0.28, 1.34], [-0.21, side * 0.37, 1.16], 0.022, stone),
      ...line(
        [
          [0.03, side * 0.09, 1.33],
          [0.01, side * 0.13, 1.48],
          [0.09, side * 0.12, 1.53],
        ],
        0.048,
        stone,
      ),
      ...ellipsoid([0.212, side * 0.085, 1.272], [0.024, 0.032, 0.026], ghost, 8),
      ...ellipsoid([0.135, side * 0.15, 0.93], [0.125, 0.078, 0.076], stone, 10),
    ]),
  ];
}

function ironwork(gate: boolean): Mesh {
  const top = (y: number): number => (gate ? 0.85 + 0.36 * (1 - Math.abs(y) / 0.48) : 0.72);
  return [
    // Dressed mossy stone end piers with beveled Gothic finial caps
    ...[-0.448, 0.448].flatMap((y) => [
      ...edge(y - 0.052, y + 0.052, 0, 0.84, slate),
      ...square(0.422, y, 0.84, 0.96, 0.058, 0, stone),
    ]),
    ...edge(-0.425, 0.425, 0.17, 0.22, iron),
    // 9 forged wrought-iron pickets with spearhead tips & arched crossbar rail
    ...Array.from({ length: 9 }, (_, i) => {
      const y = (i - 4) * 0.092;
      return [
        ...edge(y - 0.014, y + 0.014, 0.13, top(y), iron),
        ...square(0.425, y, top(y) - 0.01, top(y) + 0.088, 0.028, 0, iron),
        ...beam(
          [0.428, y, top(y) - 0.155],
          [0.428, y + 0.091, top(y + 0.091) - 0.155],
          0.024,
          iron,
        ),
      ];
    }).flat(),
    // Ornate forged diamond scrollwork medallions
    ...[-0.228, 0.228].flatMap((y) =>
      line(
        [
          [0.452, y - 0.09, 0.42],
          [0.452, y, 0.575],
          [0.452, y + 0.09, 0.42],
          [0.452, y, 0.265],
          [0.452, y - 0.09, 0.42],
        ],
        0.024,
        stone,
      ),
    ),
    ...(gate ? skull(0.445, 0, 1.06, 0.35) : []),
  ];
}

function skull(x: number, y: number, z: number, size: number): Mesh {
  const p = (dx: number, dy: number, dz: number): Vec3 => [
    x + dx * size,
    y + dy * size,
    z + dz * size,
  ];
  return [
    ...ellipsoid(p(-0.055, 0, 0.295), [0.22 * size, 0.225 * size, 0.245 * size], bone, 14),
    ...ellipsoid(p(0.08, 0, 0.14), [0.11 * size, 0.14 * size, 0.13 * size], bone, 10),
    ...[-0.095, 0.095].flatMap((side) =>
      ellipsoid(p(0.148, side, 0.27), [0.042 * size, 0.07 * size, 0.076 * size], voidBlack, 10),
    ),
    ...polygon([p(0.185, -0.04, 0.16), p(0.185, 0.04, 0.16), p(0.185, 0, 0.225)], voidBlack),
    ...[-0.08, -0.028, 0.028, 0.08].flatMap((dy) =>
      beam(p(0.183, dy, 0.03), p(0.183, dy, 0.1), size * 0.016, dark),
    ),
  ];
}

function grave(x: number, y: number, width: number, height: number, tilt: number): Mesh {
  const face = traceriedWindow(0.062, 0, 0.09, width * 0.64, height - 0.16, slate);
  const stonework = [
    ...box([-0.086, -width / 2, 0], [0.063, width / 2, height * 0.69], stone),
    ...pointedFace(0.058, 0, height * 0.31, width, height * 0.69, stone),
    ...face,
  ];
  return translateMesh(rotateY(stonework, tilt, 0, 0), x, y, 0);
}

function witchfire(): Mesh {
  return [
    // Smooth 16-segment potbellied cast-iron cauldron with riveted rim & glowing witch's brew
    ...turn(
      0,
      0,
      [
        [0.11, 0.18, iron],
        [0.22, 0.305, dark],
        [0.37, 0.355, iron],
        [0.47, 0.315, iron],
        [0.5, 0.368, slate],
        [0.565, 0.368, iron],
        [0.565, 0.28, dark],
        [0.515, 0.275, ghost],
      ],
      16,
    ),
    // Paired forged iron side lifting handles
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [0, s * 0.34, 0.44],
          [0, s * 0.41, 0.4],
          [0, s * 0.35, 0.33],
        ],
        0.028,
        iron,
      ),
    ),
    // Tripod legs, charred logs & arcane amethyst embers underneath
    ...[0, 2.09, 4.19].flatMap((a) => [
      ...beam(
        [Math.cos(a) * 0.245, Math.sin(a) * 0.245, 0],
        [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.26],
        0.075,
        iron,
      ),
      ...ellipsoid(
        [Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.075],
        [0.1, 0.09, 0.072],
        emberPurple,
        10,
      ),
    ]),
    // Rising luminous emerald-teal cauldron bubbles
    ...[
      [-0.1, 0.05, 0.61, 0.07],
      [0.15, -0.035, 0.69, 0.058],
      [0.025, 0.12, 0.76, 0.048],
      [-0.055, -0.11, 0.89, 0.04],
    ].flatMap(([x, y, z, r]) => ellipsoid([x!, y!, z!], [r!, r!, r! * 0.92], ghost, 10)),
  ];
}

function lantern(): Mesh {
  return [
    ...square(0, 0, 0, 0.095, 0.27, 0.26, slate),
    ...cylinder(0, 0, 0.09, 0.41, 0.076, 0.052, 12, iron),
    ...square(0, 0, 0.38, 0.46, 0.195, 0.2, iron),
    ...ellipsoid([0.01, 0.005, 0.62], [0.155, 0.15, 0.175], ghost, 14),
    ...[-0.145, 0.145].flatMap((x) =>
      [-0.145, 0.145].flatMap((y) => beam([x, y, 0.43], [x * 0.86, y * 0.86, 0.785], 0.034, iron)),
    ),
    ...square(0, 0, 0.78, 0.835, 0.19, 0.195, iron),
    ...square(0, 0, 0.835, 0.98, 0.19, 0, plumSlate),
    ...beam([0, 0, 0.95], [0, 0, 1.06], 0.024, iron),
    ...[-0.052, 0.052].flatMap((y) =>
      ellipsoid([0.155, y, 0.66], [0.018, 0.026, 0.038], voidBlack, 8),
    ),
  ];
}

function cobwebArch(): Mesh {
  const support: readonly Vec3[] = [
    [-0.26, 0, 0.1],
    [-0.26, 0, 0.84],
    [-0.04, 0, 1.18],
    [0.5, 0, 1.56],
    [1.04, 0, 1.18],
    [1.26, 0, 0.84],
    [1.26, 0, 0.1],
  ];
  const hinge: Vec3 = [1.196, 0.12, 1.199];
  const spokes: Vec3[] = [
    [0.58, 0.12, 1.51],
    [0.65, 0.12, 1.18],
    [0.84, 0.12, 0.99],
    [1.07, 0.12, 0.85],
    [1.24, 0.12, 0.72],
  ];
  return [
    ...[-0.26, 1.26].flatMap((x, idx) => [
      ...box([x - 0.18, -0.34, 0], [x + 0.18, 0.34, 0.1], dark),
      ...leafCluster([x, 0.25, 0.14], [0.12, 0.1, 0.08], gloomMoss, gloomMossDeep, 3550 + idx, 6),
    ]),
    ...line(support, 0.22, slate),
    ...line(
      support.map(([x, , z]) => [x, 0.115, z]),
      0.052,
      stone,
    ),
    ...spokes.flatMap((point) => beam(hinge, point, 0.015, bone)),
    ...[0.24, 0.48, 0.72, 0.92].flatMap((f) =>
      line(
        spokes.map(([x, y, z]) => [
          hinge[0] + (x - hinge[0]) * f,
          y,
          hinge[2] + (z - hinge[2]) * f,
        ]),
        0.014,
        bone,
      ),
    ),
    // Tiny sculpted dark spider resting on the cobweb
    ...ellipsoid([0.92, 0.135, 1.07], [0.042, 0.03, 0.048], voidBlack, 8),
  ];
}

function cage(): Mesh {
  return [
    ...square(0.026, -0.21, 0, 0.125, 0.22, 0.19, stone),
    ...line(
      [
        [0, -0.24, 0.1],
        [-0.03, -0.24, 1.16],
        [0, -0.04, 1.36],
        [0.026, 0.244, 1.32],
        [0.03, 0.27, 1.16],
      ],
      0.068,
      iron,
    ),
    ...beam([0.03, 0.27, 1.18], [0.03, 0.27, 1.02], 0.026, iron),
    // 10-bar hanging wrought-iron gibbet birdcage
    ...turn(
      0.03,
      0.27,
      [
        [0.48, 0.178, iron],
        [0.53, 0.176, stone],
      ],
      10,
    ),
    ...turn(
      0.03,
      0.27,
      [
        [0.9, 0.166, iron],
        [1.045, 0.022, iron],
      ],
      10,
    ),
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const x = 0.03 + Math.cos(a) * 0.162;
      const y = 0.27 + Math.sin(a) * 0.162;
      return beam([x, y, 0.528], [x, y, 0.908], 0.02, iron);
    }).flat(),
    // Sculpted perched black raven inside the cage
    ...ellipsoid([0.02, 0.24, 0.65], [0.092, 0.082, 0.116], voidBlack, 10),
    ...ellipsoid([0.092, 0.27, 0.758], [0.064, 0.054, 0.062], voidBlack, 10),
    ...beam([0.13, 0.264, 0.745], [0.205, 0.272, 0.73], 0.03, bone),
    // Weathered carved wooden warning sign
    ...box([0.025, -0.32, 0.74], [0.075, 0.02, 0.92], deadBark),
    ...beam([0.078, -0.29, 0.855], [0.078, -0.01, 0.855], 0.024, bone),
  ];
}

export const SPOOKY_MODELS: Readonly<Record<string, () => Mesh>> = {
  'copper-garden-small': lantern,
  'copper-garden-large': () => [
    ...box([-0.42, -0.42, 0], [1.42, 1.42, 0.105], stone),
    ...box([0.04, 0.08, 0.1], [0.85, 0.91, 0.25], dark),
    ...box([0.16, 0.27, 0.21], [0.66, 0.72, 1.3], slate),
    ...box([0.13, 0.24, 0.78], [0.69, 0.75, 0.84], stone),
    ...spire(0.41, 0.5, 1.22, 0.37, 0.58),
    ...traceriedWindow(0.665, 0.5, 0.33, 0.19, 0.4, stainedViolet),
    // Prominent unobstructed Gothic clock dial with iron bezel & hands
    ...mapMesh(cylinder(0, 0, 0, 0.056, 0.26, 0.26, 16, bone), ([x, y, z]) => [
      0.63 + z,
      0.5 + x,
      1.09 + y,
    ]),
    ...line(
      [
        [0.695, 0.568, 0.955],
        [0.695, 0.5, 1.09],
        [0.695, 0.402, 1.195],
      ],
      0.032,
      iron,
    ),
    ...translateMesh(lantern(), 1.14, -0.14, 0.105),
    ...translateMesh(lantern(), 1.14, 1.14, 0.105),
  ],
  'copper-garden-wall': () => [
    ...edge(-0.49, 0.49, 0, 0.87, slate),
    ...edge(-0.49, 0.49, 0.03, 0.12, dark),
    ...edge(-0.49, 0.49, 0.825, 0.92, stone),
    ...traceriedWindow(0.474, -0.22, 0.23, 0.235, 0.48, stainedViolet),
    ...traceriedWindow(0.474, 0.22, 0.23, 0.235, 0.48, stainedViolet),
  ],
  'copper-garden-roof': () => [
    ...spire(0, 0, 0, 0.468, 0.94),
    ...[-0.335, 0.335].flatMap((x) =>
      [-0.335, 0.335].flatMap((y) => spire(x, y, 0.105, 0.082, 0.43)),
    ),
  ],
  'copper-garden-crypt': crypt,
  'copper-garden-pumpkin': pumpkin,
  'copper-garden-dead-tree': deadTree,
  'copper-garden-gargoyle': gargoyle,
  'copper-garden-gate': () => ironwork(true),
  'copper-garden-fence': () => ironwork(false),
  'copper-garden-graves': () => [
    ...leafCluster([0, 0, 0.055], [0.42, 0.39, 0.075], gloomMoss, gloomMossDeep, 3560, 10),
    ...grave(-0.21, 0.165, 0.32, 0.76, -0.25),
    ...grave(0.173, -0.233, 0.256, 0.58, 0.21),
    // Chipped stone Celtic cross with carved halo ring
    ...beam([0.185, 0.19, 0.06], [0.168, 0.192, 0.48], 0.072, bone),
    ...beam([0.178, 0.062, 0.34], [0.178, 0.302, 0.335], 0.06, bone),
    ...ellipsoid([0.178, 0.185, 0.34], [0.025, 0.088, 0.088], stone, 10),
    ...box([0.295, 0.08, 0.05], [0.395, 0.29, 0.112], stone),
  ],
  'copper-garden-skulls': () => [
    ...square(0, 0, 0, 0.125, 0.29, 0.265, dark),
    ...skull(0.09, -0.145, 0.125, 0.7),
    ...skull(0.05, 0.16, 0.14, 0.75),
    ...skull(-0.055, -0.008, 0.48, 0.94),
    ...box([-0.175, -0.1, 0.31], [-0.06, 0.125, 0.51], slate),
  ],
  'copper-garden-cauldron': witchfire,
  'copper-garden-web-arch': cobwebArch,
  'copper-garden-cage': cage,
};
