import { beam, box, cylinder, material, polygon, quad, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ============================================================================
// Rich 24-bit Procedural Materials for Zoo Habitat & Enrichment Miniatures
// ============================================================================

const earthMoundMat = material(ramp('dirt'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const n = hash2(Math.floor(x * 42), Math.floor(y * 42 + z * 18), 11);
    const pebble = hash2(Math.floor(x * 24), Math.floor(y * 24), 73) > 0.86 ? 22 : 0;
    const d = (n - 0.5) * 26 + pebble;
    return [clampByte(92 + d), clampByte(74 + d * 0.9), clampByte(50 + d * 0.72)];
  },
});

const desertSandMat = material(ramp('yellow'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const ripple = Math.sin((x + y * 0.6) * 24) * 8;
    const grit = (hash2(Math.floor(x * 48), Math.floor(y * 48), 31) - 0.5) * 24;
    const d = ripple + grit;
    return [clampByte(174 + d), clampByte(142 + d * 0.9), clampByte(96 + d * 0.72)];
  },
});

const wetlandMudMat = material(ramp('dirt'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const n = (hash2(Math.floor(x * 40), Math.floor(y * 40), 47) - 0.5) * 22;
    const moss = hash2(Math.floor(x * 16), Math.floor(y * 16), 83) > 0.62 ? 1 : 0;
    return [
      clampByte(62 + n - moss * 10),
      clampByte(66 + n + moss * 20),
      clampByte(46 + n - moss * 6),
    ];
  },
});

const cedarBark = botanicalBarkMaterial('wood', [52, 37, 26], [88, 63, 43], [116, 86, 60], {
  seed: 401,
});

const acaciaBark = botanicalBarkMaterial('wood', [60, 50, 40], [96, 80, 64], [126, 108, 86], {
  seed: 407,
});

const sawnTimber = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const plank = Math.floor((z * 14 + y * 9) * 1.1);
    const frac = (z * 14 + y * 9) * 1.1 - plank;
    const seam = frac < 0.08 ? -26 : frac > 0.92 ? 10 : 0;
    const grain =
      Math.sin(x * 18 + y * 14 + hash2(Math.floor(x * 26), Math.floor(z * 26), 19) * 2.2) * 10;
    const plankTone = (hash2(plank, Math.floor(x * 3), 29) - 0.5) * 20;
    const d = seam + grain + plankTone;
    return [clampByte(144 + d), clampByte(106 + d * 0.88), clampByte(66 + d * 0.7)];
  },
});

const darkTimber = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 36), Math.floor((y + z) * 28), 37) - 0.5) * 20;
    const ring = Math.sin((x * 16 + z * 20) * 1.2) * 8;
    const d = grain + ring;
    return [clampByte(88 + d), clampByte(62 + d * 0.85), clampByte(40 + d * 0.7)];
  },
});

const forgedIron = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const n = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 61) - 0.5) * 18;
    return [clampByte(66 + n), clampByte(70 + n), clampByte(74 + n)];
  },
});

const brassHardware = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const n = (hash2(Math.floor(x * 44), Math.floor((y + z) * 44), 67) - 0.5) * 18;
    return [clampByte(188 + n), clampByte(148 + n * 0.88), clampByte(68 + n * 0.65)];
  },
});

const sisalRope = material(ramp('yellow'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const ang = Math.atan2(y, x);
    const strand = Math.sin(z * 115 + ang * 4) * 18;
    const twist = Math.sin(ang * 14 - z * 55) * 10;
    const fuzz = (hash2(Math.floor(ang * 24), Math.floor(z * 68), 79) - 0.5) * 16;
    const d = strand + twist + fuzz;
    return [clampByte(168 + d), clampByte(140 + d * 0.9), clampByte(90 + d * 0.74)];
  },
});

const hayForage = material(ramp('yellow'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const strawA = Math.sin(x * 62 + y * 48 + z * 30) * 16;
    const strawB = Math.cos(x * 44 - y * 68 + z * 24) * 12;
    const chaff = (hash2(Math.floor(x * 54), Math.floor(y * 54 + z * 30), 89) - 0.5) * 28;
    const d = strawA * 0.6 + strawB * 0.5 + chaff;
    return [clampByte(176 + d), clampByte(146 + d * 0.88), clampByte(72 + d * 0.65)];
  },
});

const shingleRoofMat = material(ramp('brick'), {
  finish: 'wood',
  rgbShader: ([x, , z]) => {
    const course = Math.floor(z * 26);
    const fz = z * 26 - course;
    const col = Math.floor((x + 0.5) * 13 + (course & 1) * 0.5);
    const fx = (x + 0.5) * 13 + (course & 1) * 0.5 - col;
    const shadow = fz < 0.16 ? -28 : fx < 0.08 ? -16 : fz > 0.86 ? 12 : 0;
    const vary = (hash2(col, course, 103) - 0.5) * 26;
    const moss = z < 0.58 && hash2(col, course, 109) > 0.72 ? 1 : 0;
    return [
      clampByte(138 + shadow + vary - moss * 44),
      clampByte(84 + shadow * 0.9 + vary * 0.85 + moss * 18),
      clampByte(54 + shadow * 0.8 + vary * 0.7 - moss * 10),
    ];
  },
});

const fieldstoneMat = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const row = Math.floor(z * 22);
    const fz = z * 22 - row;
    const col = Math.floor((x + y) * 10 + (row & 1) * 0.5);
    const fx = (x + y) * 10 + (row & 1) * 0.5 - col;
    const mortar = fz < 0.14 || fx < 0.1;
    const blockVar = (hash2(col, row, 127) - 0.5) * 28;
    const warm = (hash2(col, row, 131) - 0.5) * 14;
    if (mortar)
      return [clampByte(76 + blockVar * 0.3), clampByte(78 + blockVar * 0.3), clampByte(72)];
    const moss = z < 0.09 && hash2(col, row, 137) > 0.5 ? 1 : 0;
    return [
      clampByte(126 + blockVar + warm - moss * 30),
      clampByte(124 + blockVar * 0.95 + moss * 14),
      clampByte(114 + blockVar * 0.88 - warm * 0.4 - moss * 22),
    ];
  },
});

const sandstoneMat = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    // Natural desert sedimentary sandstone strata (terracotta, burnt ochre, warm buff, ironstone streaks)
    const warp = Math.sin(x * 7.5 + y * 5.2) * 0.045 + Math.cos(x * 13 - y * 11) * 0.018;
    const sz = z + warp;
    const band = Math.sin(sz * 34) * 0.5 + 0.5;
    const fineBand = Math.sin(sz * 86 + x * 4) * 0.5 + 0.5;
    const crack = Math.abs(Math.sin(sz * 22)) < 0.07 ? -26 : 0;
    const grit = (hash2(Math.floor(x * 52), Math.floor(y * 52 + z * 42), 149) - 0.5) * 20;
    const base = mixRgb([152, 82, 52], [198, 144, 92], band * 0.72 + fineBand * 0.28);
    return [
      clampByte(base[0] + crack + grit),
      clampByte(base[1] + crack * 0.85 + grit * 0.88),
      clampByte(base[2] + crack * 0.7 + grit * 0.72),
    ];
  },
});

const sandstoneShadowMat = material(ramp('timber'), {
  finish: 'masonry',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const warp = Math.sin(x * 8 + y * 6) * 0.04;
    const band = Math.sin((z + warp) * 38) * 0.5 + 0.5;
    const grit = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 38), 151) - 0.5) * 18;
    const base = mixRgb([112, 58, 40], [158, 102, 66], band);
    return [
      clampByte(base[0] + grit),
      clampByte(base[1] + grit * 0.85),
      clampByte(base[2] + grit * 0.7),
    ];
  },
});

const safariCanvasLight = material(ramp('animal-ivory'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const weave = (hash2(Math.floor(x * 56), Math.floor((y + z) * 56), 163) - 0.5) * 12;
    const crease = Math.sin(x * 16) * 6;
    const d = weave + crease;
    return [clampByte(196 + d), clampByte(180 + d * 0.95), clampByte(142 + d * 0.88)];
  },
});

const safariCanvasStripe = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const weave = (hash2(Math.floor(x * 56), Math.floor((y + z) * 56), 167) - 0.5) * 12;
    const crease = Math.sin(x * 16) * 6;
    const d = weave + crease;
    return [clampByte(142 + d), clampByte(120 + d * 0.94), clampByte(82 + d * 0.85)];
  },
});

const agaveBladeMat = material(ramp('foam'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const r = Math.hypot(x, y);
    const heightT = Math.min(1, z / 0.75);
    const wax = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 36), 173) - 0.5) * 14;
    const rib = Math.sin(r * 42) * 8;
    const base = mixRgb([56, 98, 86], [108, 152, 134], heightT * 0.75 + 0.15);
    return [
      clampByte(base[0] + wax + rib),
      clampByte(base[1] + wax + rib),
      clampByte(base[2] + wax + rib * 0.9),
    ];
  },
});

const agaveMarginMat = material(ramp('green'), {
  finish: 'wood',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const tipWarm = z > 0.58 ? 22 : 0;
    const n = (hash2(Math.floor(x * 44), Math.floor(y * 44), 179) - 0.5) * 14;
    return [clampByte(48 + tipWarm + n), clampByte(82 + n), clampByte(66 - tipWarm * 0.4 + n)];
  },
});

const cattailHeadMat = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const velvet = (hash2(Math.floor(x * 64), Math.floor(y * 64 + z * 64), 181) - 0.5) * 20;
    return [clampByte(92 + velvet), clampByte(50 + velvet * 0.7), clampByte(28 + velvet * 0.5)];
  },
});

const wallowWaterMat = material(ramp('blue'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const dist = Math.hypot(x * 0.85, y * 1.25);
    const ripple = Math.sin(dist * 38) * 10 + Math.cos((x - y) * 26) * 6;
    const edgeMud = Math.max(0, (dist - 0.22) / 0.15);
    const base = mixRgb([56, 118, 124], [88, 110, 86], Math.min(1, edgeMud * 0.7));
    const glint = ripple > 11 ? 26 : 0;
    return [
      clampByte(base[0] + ripple + glint),
      clampByte(base[1] + ripple + glint),
      clampByte(base[2] + ripple * 0.9 + glint),
    ];
  },
});

const playBallRed = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const scuff = hash2(Math.floor(x * 34), Math.floor(y * 34 + z * 34), 191) > 0.84 ? -18 : 0;
    const grain = (hash2(Math.floor(x * 50), Math.floor(y * 50), 193) - 0.5) * 10;
    return [
      clampByte(192 + scuff + grain),
      clampByte(54 + scuff * 0.6 + grain),
      clampByte(48 + scuff * 0.5 + grain),
    ];
  },
});

const playBallStripe = material(ramp('yellow'), {
  finish: 'paint',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 50), Math.floor(y * 50 + z * 30), 197) - 0.5) * 12;
    return [clampByte(212 + grain), clampByte(166 + grain), clampByte(54 + grain)];
  },
});

const denInteriorMat = material(ramp('gloom'), {
  fixedLevel: 0,
  rgbShader: ([, , z]) => {
    const straw = z < 0.12 ? 32 : 0;
    return [clampByte(28 + straw), clampByte(24 + straw * 0.8), clampByte(20 + straw * 0.4)];
  },
});

/** Smooth organic tapered trunk or limb tube along 3D stations. */
function organicTube(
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

/** Smooth high-segment sculpted boulder/sandstone shelf with natural eroded terraces. */
function sculptedBoulder(
  at: Vec3,
  radius: Vec3,
  seed: number,
  skirtMat: Material,
  topMat: Material,
  segs = 14,
): Mesh {
  const [cx, cy, cz] = at;
  const [rx, ry, rz] = radius;
  const ring = (scale: number, hFrac: number, jitterAmp: number, phase: number): Vec3[] =>
    Array.from({ length: segs }, (_, i): Vec3 => {
      const a = (i / segs) * Math.PI * 2 + phase;
      const lobe =
        1 +
        Math.sin(a * 2 + seed) * 0.12 +
        Math.cos(a * 3 - seed * 1.7) * 0.08 +
        (hash2(i, seed, 23) - 0.5) * jitterAmp;
      const zWobble = (hash2(i, seed, 41) - 0.5) * rz * 0.07;
      return [
        cx + Math.cos(a) * rx * scale * lobe,
        cy + Math.sin(a) * ry * scale * lobe,
        Math.max(0, cz + rz * hFrac + zWobble),
      ];
    });
  const r0 = ring(0.92, 0.0, 0.14, 0);
  const r1 = ring(1.04, 0.34, 0.16, 0.14);
  const r2 = ring(0.96, 0.68, 0.14, 0.25);
  const r3 = ring(0.68, 0.94, 0.12, 0.35);
  const apex: Vec3 = [cx, cy, cz + rz];
  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      ...quad([r0[i]!, r0[j]!, r1[j]!, r1[i]!], skirtMat),
      ...quad([r1[i]!, r1[j]!, r2[j]!, r2[i]!], topMat),
      ...quad([r2[i]!, r2[j]!, r3[j]!, r3[i]!], topMat),
      { v: [r3[i]!, r3[j]!, apex], material: topMat },
    );
  }
  return out;
}

/** Multi-segment curved sculpted botanical frond / succulent blade with 3D central keel. */
function curvedBlade(
  root: Vec3,
  mid: Vec3,
  tip: Vec3,
  halfWidth: number,
  thickness: number,
  leftMat: Material,
  rightMat: Material,
): Mesh {
  const dx = tip[0] - root[0];
  const dy = tip[1] - root[1];
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  const p1: Vec3 = [
    root[0] * 0.55 + mid[0] * 0.45,
    root[1] * 0.55 + mid[1] * 0.45,
    root[2] * 0.55 + mid[2] * 0.45 + thickness * 0.4,
  ];
  const p2: Vec3 = [
    mid[0] * 0.62 + tip[0] * 0.38,
    mid[1] * 0.62 + tip[1] * 0.38,
    mid[2] * 0.62 + tip[2] * 0.38 + thickness * 0.25,
  ];
  const edge = (c: Vec3, w: number, dz: number): [Vec3, Vec3] => [
    [c[0] + px * w, c[1] + py * w, Math.max(0.005, c[2] + dz)],
    [c[0] - px * w, c[1] - py * w, Math.max(0.005, c[2] + dz)],
  ];
  const [l0, r0] = edge(root, halfWidth * 0.52, -thickness * 0.15);
  const [l1, r1] = edge(p1, halfWidth * 0.96, -thickness * 0.35);
  const [l2, r2] = edge(p2, halfWidth * 0.68, -thickness * 0.22);
  return [
    ...quad([l0, l1, p1, root], leftMat),
    ...quad([root, p1, r1, r0], rightMat),
    ...quad([l1, l2, p2, p1], leftMat),
    ...quad([p1, p2, r2, r1], rightMat),
    { v: [l2, tip, p2], material: leftMat },
    { v: [p2, tip, r2], material: rightMat },
  ];
}

// ============================================================================
// 1. SAVANNA ACACIA (height = 3 -> maxZ ~ 1.15)
// Broad flat-topped umbrella thorn acacia with gnarled bark & lush botanical crown!
// ============================================================================
function savannaAcacia(): Mesh {
  const leafDeep = botanicalFoliageMaterial('green', [26, 44, 20], [46, 72, 32], [74, 102, 46], {
    seed: 901,
    zMin: 0.72,
    zMax: 1.16,
    freq: 14.5,
    canopyR: 0.48,
    fringe: 0.46,
    levelBias: -0.15,
  });
  const leafSun = botanicalFoliageMaterial('grass', [38, 60, 26], [68, 96, 42], [112, 134, 62], {
    seed: 902,
    zMin: 0.78,
    zMax: 1.17,
    freq: 14.5,
    canopyR: 0.48,
    fringe: 0.44,
    accentRgb: [132, 146, 68],
    accentStrength: 0.22,
  });

  const mesh: Mesh = [
    // Dry savanna earth mound & flared gnarled surface roots
    ...cylinder(0, 0, 0, 0.045, 0.26, 0.19, 12, earthMoundMat),
    ...[0.4, 2.0, 3.6, 5.1].flatMap((a) =>
      beam(
        [Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.1],
        [Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.015],
        0.042,
        acaciaBark,
      ),
    ),
    // Gently curving sculpted main trunk
    ...organicTube(
      [
        { at: [0, 0, 0.02], r: 0.072 },
        { at: [0.015, 0.01, 0.22], r: 0.054 },
        { at: [-0.01, 0.02, 0.45], r: 0.046 },
        { at: [0.0, 0.01, 0.64], r: 0.038 },
      ],
      10,
      acaciaBark,
    ),
  ];

  // Five sweeping forked umbrella boughs radiating out to support the flat crown
  const boughs: readonly [Vec3, Vec3, Vec3, number][] = [
    [[0.0, 0.01, 0.48], [-0.14, 0.08, 0.72], [-0.28, 0.14, 0.9], 0.032],
    [[0.0, 0.01, 0.52], [0.14, -0.07, 0.76], [0.29, -0.13, 0.94], 0.032],
    [[0.0, 0.01, 0.56], [0.06, 0.14, 0.79], [0.13, 0.25, 0.96], 0.028],
    [[-0.06, 0.04, 0.58], [-0.19, -0.08, 0.8], [-0.29, -0.17, 0.93], 0.028],
    [[0.02, 0.0, 0.6], [0.08, -0.14, 0.82], [0.16, -0.23, 0.95], 0.026],
  ];
  for (const [a, b, c, w] of boughs) {
    mesh.push(...beam(a, b, w, acaciaBark), ...beam(b, c, w * 0.72, acaciaBark));
  }

  // Broad, airy, multi-tiered flat umbrella foliage crown via botanical leafCluster!
  const crownClusters: readonly [Vec3, Vec3, number][] = [
    [[0.0, 0.0, 1.05], [0.31, 0.28, 0.115], 911],
    [[-0.24, 0.12, 0.97], [0.24, 0.21, 0.1], 912],
    [[0.25, -0.11, 1.0], [0.24, 0.22, 0.1], 913],
    [[0.12, 0.23, 1.02], [0.23, 0.21, 0.095], 914],
    [[-0.23, -0.16, 0.98], [0.23, 0.2, 0.095], 915],
    [[0.16, -0.22, 1.01], [0.21, 0.19, 0.09], 916],
    [[-0.04, 0.02, 1.09], [0.24, 0.21, 0.085], 917],
  ];
  for (const [center, rad, seed] of crownClusters) {
    mesh.push(...leafCluster(center, rad, leafSun, leafDeep, seed, 10));
  }
  return mesh;
}

// ============================================================================
// 2. BROADLEAF FERN (height = 2 -> maxZ ~ 0.56)
// Lush arching rainforest fern rosette with botanical foliage shading & pinnate fronds!
// ============================================================================
function fern(): Mesh {
  const fernDeep = botanicalFoliageMaterial('green', [18, 46, 20], [36, 76, 30], [64, 108, 42], {
    seed: 921,
    zMin: 0.02,
    zMax: 0.58,
    freq: 14,
    canopyR: 0.44,
    fringe: 0.25,
    levelBias: -0.15,
  });
  const fernSun = botanicalFoliageMaterial('grass', [32, 68, 26], [62, 108, 40], [102, 146, 56], {
    seed: 922,
    zMin: 0.04,
    zMax: 0.58,
    freq: 14,
    canopyR: 0.44,
    fringe: 0.22,
  });

  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.055, 0.24, 0.18, 12, earthMoundMat),
    ...leafCluster([0, 0, 0.15], [0.19, 0.18, 0.1], fernSun, fernDeep, 925, 8),
  ];

  // Outer arching tall fronds + inner shorter rising fronds
  for (let frond = 0; frond < 11; frond++) {
    const inner = frond >= 7;
    const angle = inner
      ? ((frond - 7) * Math.PI * 2) / 4 + 0.4
      : (frond * Math.PI * 2) / 7 + hash2(frond, 2, 9) * 0.2;
    const reach = inner ? 0.22 + hash2(frond, 5, 11) * 0.07 : 0.35 + hash2(frond, 4, 12) * 0.09;
    const peakH = inner ? 0.46 + hash2(frond, 9, 17) * 0.1 : 0.36 + hash2(frond, 13, 48) * 0.16;
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    const pt = (t: number): Vec3 => [
      ax * reach * t,
      ay * reach * t,
      0.04 + peakH * Math.sin(t * Math.PI * 0.72),
    ];
    mesh.push(...beam(pt(0), pt(0.55), 0.017, fernDeep), ...beam(pt(0.55), pt(1), 0.012, fernSun));
    for (let i = 0; i < 5; i++) {
      const t = (i + 0.7) / 5.4;
      const root = pt(t);
      const fwd = pt(Math.min(1, t + 0.18));
      const w = (inner ? 0.085 : 0.115) * (1 - t * 0.62);
      for (const side of [-1, 1]) {
        const tip: Vec3 = [
          fwd[0] - ay * w * side,
          fwd[1] + ax * w * side,
          Math.max(0.03, fwd[2] - 0.025),
        ];
        const mid: Vec3 = [
          (root[0] + tip[0]) * 0.5,
          (root[1] + tip[1]) * 0.5,
          (root[2] + tip[2]) * 0.5 + 0.022,
        ];
        mesh.push(...curvedBlade(root, mid, tip, w * 0.34, 0.016, fernDeep, fernSun));
      }
    }
  }
  return mesh;
}

// ============================================================================
// 3. TUNDRA WILLOW (height = 1 -> maxZ <= 0.40)
// ============================================================================
function willow(): Mesh {
  const bark = botanicalBarkMaterial('wood', [56, 42, 32], [90, 68, 50], [116, 90, 68], {
    seed: 801,
  });
  const willowDeep = botanicalFoliageMaterial('green', [34, 60, 38], [62, 92, 56], [96, 126, 78], {
    seed: 802,
    zMin: 0.04,
    zMax: 0.39,
    freq: 11.5,
    levelBias: -0.2,
  });
  const willowSage = botanicalFoliageMaterial(
    'grass',
    [52, 82, 54],
    [94, 126, 82],
    [144, 170, 118],
    {
      seed: 803,
      zMin: 0.06,
      zMax: 0.4,
      freq: 11.5,
    },
  );
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.04, 0.22, 0.17, 10, earthMoundMat),
    ...cylinder(0, 0, 0.02, 0.15, 0.082, 0.052, 10, bark),
    ...leafCluster([0, 0, 0.24], [0.22, 0.2, 0.12], willowSage, willowDeep, 810, 8),
  ];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.25;
    const reach = 0.24 + hash2(i, 1, 5) * 0.14;
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    const px = -ay;
    const py = ax;
    const peakZ = 0.22 + hash2(i, 3, 7) * 0.065;
    const archMid: Vec3 = [ax * reach * 0.58, ay * reach * 0.58, peakZ];
    const outerTip: Vec3 = [ax * reach, ay * reach, 0.05 + (i % 2) * 0.03];
    mesh.push(...beam([0, 0, 0.11], archMid, 0.025, bark));
    mesh.push(
      ...leafCluster(
        [ax * reach * 0.62, ay * reach * 0.62, peakZ + 0.01],
        [0.14, 0.13, 0.075],
        i % 2 === 0 ? willowSage : willowDeep,
        willowDeep,
        820 + i,
        7,
      ),
    );
    for (const s of [-0.055, 0, 0.055]) {
      const top: Vec3 = [archMid[0] + px * s, archMid[1] + py * s, peakZ + 0.01];
      const mid: Vec3 = [
        ax * reach * 0.88 + px * s * 1.15,
        ay * reach * 0.88 + py * s * 1.15,
        peakZ * 0.58,
      ];
      const bot: Vec3 = [outerTip[0] + px * s * 0.9, outerTip[1] + py * s * 0.9, outerTip[2]];
      const w = 0.036;
      mesh.push(
        ...quad(
          [
            [top[0] - px * w, top[1] - py * w, top[2]],
            [top[0] + px * w, top[1] + py * w, top[2]],
            [mid[0] + px * w * 0.9, mid[1] + py * w * 0.9, mid[2]],
            [mid[0] - px * w * 0.9, mid[1] - py * w * 0.9, mid[2]],
          ],
          s === 0 ? willowSage : willowDeep,
        ),
        ...polygon(
          [
            [mid[0] - px * w * 0.85, mid[1] - py * w * 0.85, mid[2]],
            [mid[0] + px * w * 0.85, mid[1] + py * w * 0.85, mid[2]],
            bot,
          ],
          willowDeep,
        ),
      );
    }
  }
  return mesh;
}

// ============================================================================
// 4. DESERT AGAVE (height = 2 -> maxZ ~ 0.76)
// Sculpted succulent blue-sage rosette with fleshy curved sword leaves & sandy mound!
// ============================================================================
function agave(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.06, 0.34, 0.25, 14, desertSandMat),
    ...sculptedBoulder(
      [-0.2, 0.14, 0.01],
      [0.1, 0.08, 0.075],
      71,
      sandstoneShadowMat,
      sandstoneMat,
      8,
    ),
    ...sculptedBoulder(
      [0.22, -0.15, 0.01],
      [0.09, 0.07, 0.065],
      73,
      sandstoneShadowMat,
      sandstoneMat,
      8,
    ),
    // Dense fleshy central bud spire
    ...cylinder(0, 0, 0.04, 0.42, 0.065, 0.01, 8, agaveBladeMat),
  ];

  // Three phyllotactic tiers of thick fleshy curved agave blades
  for (let i = 0; i < 18; i++) {
    const tier = i < 5 ? 0 : i < 11 ? 1 : 2;
    const angle = i * 2.399963;
    const reach =
      tier === 0 ? 0.17 + i * 0.014 : tier === 1 ? 0.29 + (i - 5) * 0.014 : 0.38 + (i - 11) * 0.012;
    const tipZ =
      tier === 0 ? 0.76 - i * 0.025 : tier === 1 ? 0.56 - (i - 5) * 0.022 : 0.32 - (i - 11) * 0.02;
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    const root: Vec3 = [ax * 0.03, ay * 0.03, 0.05];
    const mid: Vec3 = [ax * reach * 0.54, ay * reach * 0.54, tipZ * 0.58 + 0.07];
    const tip: Vec3 = [ax * reach, ay * reach, Math.max(0.08, tipZ)];
    const halfW = tier === 0 ? 0.045 : tier === 1 ? 0.06 : 0.068;
    mesh.push(...curvedBlade(root, mid, tip, halfW, 0.035, agaveBladeMat, agaveMarginMat));
  }
  return mesh;
}

// ============================================================================
// 5. WETLAND RUSHES (height = 2 -> maxZ ~ 0.76)
// Mossy pond-margin earth clump, botanical sedge blades & velvety cattail spikes!
// ============================================================================
function wetlandRushes(): Mesh {
  const rushDeep = botanicalFoliageMaterial('green', [24, 52, 22], [46, 82, 34], [78, 114, 48], {
    seed: 931,
    zMin: 0.02,
    zMax: 0.76,
    freq: 13,
    canopyR: 0.42,
    fringe: 0.15,
    levelBias: -0.12,
  });
  const rushGold = botanicalFoliageMaterial('grass', [44, 72, 28], [86, 116, 46], [136, 152, 66], {
    seed: 932,
    zMin: 0.04,
    zMax: 0.76,
    freq: 13,
    canopyR: 0.42,
    fringe: 0.15,
  });

  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.055, 0.32, 0.24, 14, wetlandMudMat),
    ...sculptedBoulder(
      [0.16, 0.12, 0.01],
      [0.09, 0.07, 0.055],
      81,
      fieldstoneMat,
      fieldstoneMat,
      8,
    ),
    ...leafCluster([0, 0, 0.13], [0.22, 0.2, 0.09], rushGold, rushDeep, 935, 8),
  ];

  for (let i = 0; i < 18; i++) {
    const angle = i * 2.399963;
    const reach = 0.09 + hash2(i, 4, 12) * 0.22;
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle) * reach;
    const z = 0.36 + hash2(i, 1, 8) * 0.38;
    const mid: Vec3 = [x * 0.62, y * 0.62, z * 0.54];
    mesh.push(
      ...beam([x * 0.35, y * 0.35, 0.02], mid, 0.022, rushDeep),
      ...beam(mid, [x, y, z], 0.015, rushGold),
      ...curvedBlade(
        [x * 0.38, y * 0.38, 0.04],
        [x * 0.92, y * 0.92, z * 0.46],
        [x * 1.32, y * 1.32, z * 0.56],
        0.032,
        0.016,
        rushDeep,
        rushGold,
      ),
    );
    if (i % 2 === 0 && i < 14) {
      // Plump rounded velvety dark-brown cattail spike + slender golden tip
      mesh.push(
        ...cylinder(x, y, z - 0.13, z - 0.02, 0.028, 0.027, 10, cattailHeadMat),
        ...cylinder(x, y, z - 0.022, z + 0.008, 0.027, 0.01, 10, cattailHeadMat),
        ...beam(
          [x, y, z + 0.004],
          [x * 1.03, y * 1.03, Math.min(0.77, z + 0.042)],
          0.009,
          rushGold,
        ),
      );
    }
  }
  return mesh;
}

// ============================================================================
// 6. SANDSTONE OUTCROP (height = 2 -> maxZ ~ 0.66)
// Natural wind-carved stratified red-ochre desert sandstone ledges & scree!
// ============================================================================
function sandstone(): Mesh {
  const scrubGrass = botanicalFoliageMaterial('grass', [44, 62, 26], [76, 98, 42], [116, 134, 62], {
    seed: 941,
    zMin: 0.0,
    zMax: 0.3,
    freq: 16,
    canopyR: 0.2,
    fringe: 0.3,
  });
  return [
    // Sandy desert footing apron
    ...cylinder(0, 0, 0, 0.04, 0.44, 0.38, 16, desertSandMat),
    // Lower broad stratified sandstone shelf
    ...sculptedBoulder(
      [0.02, 0.02, 0.02],
      [0.41, 0.36, 0.25],
      11,
      sandstoneShadowMat,
      sandstoneMat,
      14,
    ),
    // Mid-level cantilevered desert slab
    ...sculptedBoulder(
      [-0.06, -0.04, 0.18],
      [0.34, 0.28, 0.24],
      23,
      sandstoneShadowMat,
      sandstoneMat,
      14,
    ),
    // Upper wind-eroded cap spire
    ...sculptedBoulder(
      [-0.14, -0.03, 0.36],
      [0.24, 0.2, 0.28],
      37,
      sandstoneShadowMat,
      sandstoneMat,
      14,
    ),
    // Side flanking scree boulders
    ...sculptedBoulder(
      [0.24, 0.21, 0.01],
      [0.16, 0.13, 0.15],
      51,
      sandstoneShadowMat,
      sandstoneMat,
      10,
    ),
    ...sculptedBoulder(
      [-0.24, -0.23, 0.01],
      [0.15, 0.12, 0.14],
      67,
      sandstoneShadowMat,
      sandstoneMat,
      10,
    ),
    ...sculptedBoulder(
      [0.22, -0.18, 0.01],
      [0.12, 0.1, 0.11],
      83,
      sandstoneShadowMat,
      sandstoneMat,
      8,
    ),
    // Small dry savanna scrub tuft tucked in the warm rock crevice
    ...leafCluster([0.22, 0.05, 0.14], [0.11, 0.09, 0.07], scrubGrass, scrubGrass, 945, 7),
  ];
}

// ============================================================================
// 7. SHADE CANOPY (2x1, height = 3, directional -> maxZ ~ 1.15)
// Safari peeled-log pavilion with catenary woven canvas roof & lashed crossbeams!
// ============================================================================
function shadeCanopy(): Mesh {
  const roof = (x: number, y: number): Vec3 => {
    const t = Math.abs(y) / 0.44;
    // Gentle curved safari tent pitch with slight concave sag
    const sag = -0.035 * Math.sin(t * Math.PI);
    return [x, y, 1.13 - y * 0.1 - Math.abs(y) * 0.46 + sag];
  };
  const mesh: Mesh = [];
  for (const x of [-0.4, 1.4]) {
    for (const y of [-0.36, 0.36]) {
      const top = roof(x, y);
      mesh.push(
        // Carved stone footing plinth + iron collar
        ...box([x - 0.062, y - 0.062, 0], [x + 0.062, y + 0.062, 0.1], fieldstoneMat),
        ...cylinder(x, y, 0.09, 0.14, 0.052, 0.05, 10, forgedIron),
        // Sturdy round peeled cedar post
        ...cylinder(x, y, 0.12, top[2] + 0.02, 0.046, 0.038, 10, cedarBark),
        // Diagonal timber knee braces (both along X and Y)
        ...beam(
          [x, y, top[2] - 0.25],
          [x + (x > 0.5 ? -0.24 : 0.24), y, top[2] - 0.03],
          0.036,
          darkTimber,
        ),
        ...beam(
          [x, y, top[2] - 0.2],
          [x, y + (y > 0 ? -0.22 : 0.22), top[2] + 0.06],
          0.032,
          darkTimber,
        ),
      );
    }
    // Cross-tie beam & king-post gable truss
    const eL = roof(x, -0.36);
    const eR = roof(x, 0.36);
    const rPeak = roof(x, 0);
    mesh.push(
      ...beam([x, -0.36, eL[2] - 0.04], [x, 0.36, eR[2] - 0.04], 0.042, sawnTimber),
      ...beam([x, 0, (eL[2] + eR[2]) * 0.5 - 0.04], rPeak, 0.038, darkTimber),
    );
  }
  // Longitudinal ridge pole, purlins & eaves beams
  for (const y of [-0.42, -0.21, 0, 0.21, 0.42]) {
    mesh.push(...beam(roof(-0.47, y), roof(1.47, y), y === 0 ? 0.048 : 0.032, darkTimber));
  }
  // Curved striped safari canvas canopy with multi-segment drape & scalloped valance fringe!
  const ys = [-0.44, -0.29, -0.14, 0, 0.14, 0.29, 0.44];
  for (let i = 0; i < 10; i++) {
    const x0 = -0.47 + (i * 1.94) / 10;
    const x1 = x0 + 1.94 / 10;
    const fabric = i % 2 === 0 ? safariCanvasLight : safariCanvasStripe;
    for (let k = 0; k + 1 < ys.length; k++) {
      mesh.push(
        ...quad(
          [roof(x0, ys[k]!), roof(x1, ys[k]!), roof(x1, ys[k + 1]!), roof(x0, ys[k + 1]!)],
          fabric,
        ),
      );
    }
    // Hanging scalloped valance flap along both eaves
    for (const side of [-1, 1]) {
      const ey = side * 0.44;
      const p0 = roof(x0, ey);
      const p1 = roof(x1, ey);
      const xm = (x0 + x1) * 0.5;
      const pm = roof(xm, ey);
      mesh.push(...quad([p0, p1, [p1[0], ey, p1[2] - 0.055], [p0[0], ey, p0[2] - 0.055]], fabric), {
        v: [
          [p0[0], ey, p0[2] - 0.055],
          [p1[0], ey, p1[2] - 0.055],
          [xm, ey, pm[2] - 0.095],
        ],
        material: fabric,
      });
    }
  }
  // Ridge finials at both ends
  for (const x of [-0.46, 1.46]) {
    const rp = roof(x, 0);
    mesh.push(...cylinder(x, 0, rp[2], rp[2] + 0.04, 0.032, 0.015, 8, brassHardware));
  }
  return mesh;
}

// ============================================================================
// 8. TIMBER DEN (height = 2, directional -> maxZ ~ 0.77)
// Cozy log-cabin zoo shelter with stacked peeled logs, straw bed & cedar shingle roof!
// ============================================================================
function timberDen(): Mesh {
  const mesh: Mesh = [
    // Cobblestone foundation pad + straw-lined recessed interior
    ...box([-0.46, -0.42, 0], [0.43, 0.42, 0.065], fieldstoneMat),
    ...box([-0.42, -0.35, 0.065], [0.35, 0.35, 0.42], denInteriorMat),
    ...box([-0.38, -0.3, 0.065], [0.32, 0.3, 0.095], hayForage),
    // Back timber log wall
    ...box([-0.46, -0.39, 0.06], [-0.37, 0.39, 0.46], darkTimber),
  ];

  // Stacked round peeled horizontal logs along both sidewalls + notched corner projections!
  for (let course = 0; course < 5; course++) {
    const z = 0.1 + course * 0.074;
    const mat = course % 2 === 0 ? cedarBark : sawnTimber;
    for (const y of [-0.36, 0.36]) {
      mesh.push(...beam([-0.47, y, z], [0.41, y, z], 0.074, mat));
    }
    // Back horizontal log projection
    mesh.push(...beam([-0.42, -0.43, z + 0.035], [-0.42, 0.43, z + 0.035], 0.07, darkTimber));
  }
  // Front doorway timber posts & arched lintel framing (+x entrance)
  for (const y of [-0.31, 0.31]) {
    mesh.push(...box([0.33, y - 0.06, 0.06], [0.44, y + 0.06, 0.49], sawnTimber));
  }
  mesh.push(...box([0.33, -0.35, 0.43], [0.44, 0.35, 0.5], darkTimber));
  // Front & back triangular timber gable infill
  for (const gx of [-0.42, 0.38]) {
    mesh.push(
      ...polygon(
        [
          [gx, -0.36, 0.49],
          [gx, 0.36, 0.49],
          [gx, 0, 0.72],
        ],
        sawnTimber,
      ),
    );
  }
  // Layered cedar-shingled pitched gable roof with exposed rafters & ridge cap
  const roof = (x: number, y: number): Vec3 => [x, y, 0.77 - Math.abs(y) * 0.6];
  for (let i = 0; i < 6; i++) {
    const x0 = -0.48 + i * 0.16;
    const x1 = x0 + 0.16;
    for (const side of [-1, 1]) {
      const eave = side * 0.46;
      mesh.push(
        ...quad([roof(x0, 0), roof(x1, 0), roof(x1, eave), roof(x0, eave)], shingleRoofMat),
        ...beam(roof(x0, 0), roof(x0, eave), 0.022, darkTimber),
      );
    }
  }
  mesh.push(
    ...beam(roof(0.48, 0), roof(0.48, -0.46), 0.024, darkTimber),
    ...beam(roof(0.48, 0), roof(0.48, 0.46), 0.024, darkTimber),
    ...beam(roof(-0.48, 0), roof(0.48, 0), 0.044, darkTimber),
  );
  return mesh;
}

// ============================================================================
// 9. EXHIBIT FEEDER (height = 1, directional -> maxZ ~ 0.38)
// Sturdy iron-bound timber feeding trough heaped with golden hay & side forage rack!
// ============================================================================
function feeder(): Mesh {
  const mesh: Mesh = [];
  // Sturdy splayed timber A-frame trestle legs with forged iron brackets
  for (const x of [-0.28, 0.28]) {
    mesh.push(
      ...beam([x, -0.19, 0], [x, -0.13, 0.21], 0.055, darkTimber),
      ...beam([x, 0.19, 0], [x, 0.13, 0.21], 0.055, darkTimber),
      ...box([x - 0.045, -0.19, 0.06], [x + 0.045, 0.19, 0.11], sawnTimber),
      ...box([x - 0.052, -0.16, 0.16], [x + 0.052, 0.16, 0.2], forgedIron),
    );
  }
  // Longitudinal under-stretcher beam
  mesh.push(...beam([-0.28, 0, 0.085], [0.28, 0, 0.085], 0.044, darkTimber));
  // Heavy plank trough body with beveled sidewalls
  mesh.push(
    ...box([-0.37, -0.2, 0.17], [0.37, 0.2, 0.22], darkTimber),
    ...box([-0.39, -0.22, 0.22], [0.39, -0.155, 0.345], sawnTimber),
    ...box([-0.39, 0.155, 0.22], [0.39, 0.22, 0.345], sawnTimber),
    ...box([-0.39, -0.155, 0.22], [-0.325, 0.155, 0.345], sawnTimber),
    ...box([0.325, -0.155, 0.22], [0.39, 0.155, 0.345], sawnTimber),
  );
  // Forged iron reinforcement straps & corner rivets around trough
  for (const x of [-0.38, 0, 0.38]) {
    mesh.push(...box([x - 0.018, -0.23, 0.21], [x + 0.018, 0.23, 0.352], forgedIron));
  }
  for (const y of [-0.19, 0.19]) {
    mesh.push(...beam([-0.37, y, 0.345], [0.37, y, 0.345], 0.026, forgedIron));
  }
  // Sculpted mounded golden hay & forage filling heaped inside the trough!
  mesh.push(
    ...sculptedBoulder([0, 0, 0.21], [0.31, 0.145, 0.155], 31, hayForage, hayForage, 12),
    ...sculptedBoulder([-0.15, 0.02, 0.22], [0.16, 0.12, 0.145], 37, hayForage, hayForage, 10),
    ...sculptedBoulder([0.16, -0.02, 0.22], [0.15, 0.11, 0.14], 43, hayForage, hayForage, 10),
  );
  return mesh;
}

// ============================================================================
// 10. PLAY BALL (height = 1 -> maxZ ~ 0.35)
// Smooth 18-segment scuffed rubber enrichment jolly-ball with molded handle!
// ============================================================================
function playBall(): Mesh {
  const mesh: Mesh = [...cylinder(0, 0, 0, 0.016, 0.19, 0.16, 14, earthMoundMat)];
  const bands = 10;
  const rBall = 0.162;
  const cz = 0.168;
  for (let i = 0; i < bands; i++) {
    const a0 = -Math.PI * 0.48 + (i / bands) * Math.PI * 0.96;
    const a1 = -Math.PI * 0.48 + ((i + 1) / bands) * Math.PI * 0.96;
    const z0 = Math.max(0.01, cz + Math.sin(a0) * rBall);
    const z1 = cz + Math.sin(a1) * rBall;
    const r0 = Math.cos(a0) * rBall;
    const r1 = Math.cos(a1) * rBall;
    const mat = i === 4 || i === 5 ? playBallStripe : playBallRed;
    mesh.push(...cylinder(0, 0, z0, z1, r0, r1, 18, mat, { capTop: i === bands - 1 }));
  }
  // Molded rubber grip handle on top (gives distinct enrichment toy silhouette!)
  mesh.push(
    ...beam([-0.06, 0, 0.315], [-0.05, 0, 0.355], 0.024, playBallStripe),
    ...beam([0.06, 0, 0.315], [0.05, 0, 0.355], 0.024, playBallStripe),
    ...beam([-0.055, 0, 0.355], [0.055, 0, 0.355], 0.026, playBallStripe),
  );
  return mesh;
}

// ============================================================================
// 11. CLIMBING FRAME (height = 3, directional -> maxZ ~ 1.10)
// Naturalistic zoo cedar log jungle gym with plank deck, rope net, ladder & tire perch!
// ============================================================================
function climbingFrame(): Mesh {
  const mesh: Mesh = [];
  // Four heavy peeled-cedar posts anchored in stone collars
  for (const x of [-0.33, 0.33]) {
    for (const y of [-0.28, 0.28]) {
      mesh.push(
        ...cylinder(x, y, 0, 0.075, 0.088, 0.076, 10, fieldstoneMat),
        ...cylinder(x, y, 0.06, 1.07, 0.052, 0.044, 10, cedarBark),
        ...cylinder(x, y, 1.06, 1.095, 0.054, 0.048, 10, darkTimber),
      );
    }
  }
  // Slatted timber observation platform (individual planks!)
  for (let i = 0; i < 6; i++) {
    const y0 = -0.3 + i * 0.1;
    mesh.push(
      ...box([-0.38, y0, 0.78], [0.38, y0 + 0.086, 0.855], i % 2 === 0 ? sawnTimber : darkTimber),
    );
  }
  // Platform support joists & upper guardrails (open on +x ladder side)
  for (const y of [-0.28, 0.28]) {
    mesh.push(...beam([-0.34, y, 0.75], [0.34, y, 0.75], 0.048, darkTimber));
    mesh.push(...beam([-0.33, y, 1.0], [0.33, y, 1.0], 0.036, sawnTimber));
  }
  mesh.push(...beam([-0.33, -0.28, 1.0], [-0.33, 0.28, 1.0], 0.036, sawnTimber));
  // Diagonal notched climbing ramp along front (-y)
  mesh.push(...beam([-0.35, -0.29, 0.14], [0.35, -0.29, 0.79], 0.068, cedarBark));
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const rx = -0.35 + t * 0.7;
    const rz = 0.14 + t * 0.65 + 0.035;
    mesh.push(...box([rx - 0.022, -0.33, rz - 0.01], [rx + 0.022, -0.25, rz + 0.022], sawnTimber));
  }
  // Timber ladder rungs on +x face
  for (const z of [0.18, 0.34, 0.5, 0.66]) {
    mesh.push(...beam([0.33, -0.28, z], [0.33, 0.28, z], 0.046, sawnTimber));
  }
  // Braided sisal rope climbing net on +y face
  for (const z of [0.22, 0.4, 0.58]) {
    mesh.push(...beam([-0.31, 0.28, z], [0.31, 0.28, z], 0.022, sisalRope));
  }
  for (const x of [-0.15, 0, 0.15]) {
    mesh.push(...beam([x, 0.28, 0.12], [x, 0.28, 0.78], 0.022, sisalRope));
  }
  // Hanging mid-level swinging log perch suspended beneath deck by sisal ropes
  for (const y of [-0.15, 0.15]) {
    mesh.push(...beam([0, y, 0.42], [0, y, 0.78], 0.02, sisalRope));
  }
  mesh.push(...beam([0, -0.2, 0.41], [0, 0.2, 0.41], 0.06, cedarBark));
  return mesh;
}

// ============================================================================
// 12. SCRATCHING POST (height = 2 -> maxZ ~ 0.78)
// Chamfered oak pedestal, tightly wound sisal rope column & perch cap with dangling knot!
// ============================================================================
function scratchingPost(): Mesh {
  const mesh: Mesh = [
    // Stepped beveled oak base with iron corner bolts
    ...box([-0.27, -0.27, 0], [0.27, 0.27, 0.055], darkTimber),
    ...box([-0.23, -0.23, 0.055], [0.23, 0.23, 0.095], sawnTimber),
    ...[-0.2, 0.2].flatMap((x) =>
      [-0.2, 0.2].flatMap((y) => cylinder(x, y, 0.095, 0.11, 0.018, 0.016, 6, forgedIron)),
    ),
    // Peeled cedar core post
    ...cylinder(0, 0, 0.09, 0.72, 0.088, 0.084, 14, cedarBark),
    // Chamfered top perch cap
    ...cylinder(0, 0, 0.695, 0.735, 0.135, 0.145, 14, darkTimber),
    ...cylinder(0, 0, 0.735, 0.775, 0.145, 0.125, 14, sawnTimber),
  ];
  // Sculpted thick braided sisal rope coils wrapping the column
  for (let i = 0; i < 12; i++) {
    const z0 = 0.135 + i * 0.045;
    mesh.push(
      ...cylinder(0, 0, z0, z0 + 0.02, 0.096, 0.112, 14, sisalRope, { capTop: false }),
      ...cylinder(0, 0, z0 + 0.02, z0 + 0.042, 0.112, 0.096, 14, sisalRope, { capTop: false }),
    );
  }
  // Dangling sisal tug-rope & knot hanging off top cap (+x)
  mesh.push(
    ...beam([0.11, 0.02, 0.71], [0.18, 0.03, 0.48], 0.018, sisalRope),
    ...translateMesh(cylinder(0, 0, -0.035, 0.035, 0.034, 0.032, 10, sisalRope), 0.18, 0.03, 0.46),
  );
  return mesh;
}

// ============================================================================
// 13. WALLOWING TROUGH (height = 1, directional -> maxZ ~ 0.34)
// Coursed mossy fieldstone watering basin, rippled pool water, river pebbles & brass spigot!
// ============================================================================
function wallowingTrough(): Mesh {
  return [
    // Packed earth & damp stone apron
    ...box([-0.43, -0.31, 0], [0.43, 0.31, 0.03], wetlandMudMat),
    // Coursed fieldstone trough walls & chamfered coping rim
    ...box([-0.4, -0.27, 0.025], [0.4, 0.27, 0.115], fieldstoneMat),
    ...box([-0.41, -0.28, 0.11], [0.41, -0.19, 0.235], fieldstoneMat),
    ...box([-0.41, 0.19, 0.11], [0.41, 0.28, 0.235], fieldstoneMat),
    ...box([-0.41, -0.19, 0.11], [-0.32, 0.19, 0.235], fieldstoneMat),
    ...box([0.32, -0.19, 0.11], [0.41, 0.19, 0.235], fieldstoneMat),
    // Slightly overhanging smooth cut-stone coping lip
    ...box([-0.425, -0.295, 0.225], [0.425, -0.18, 0.258], fieldstoneMat),
    ...box([-0.425, 0.18, 0.225], [0.425, 0.295, 0.258], fieldstoneMat),
    ...box([-0.425, -0.18, 0.225], [-0.31, 0.18, 0.258], fieldstoneMat),
    ...box([0.31, -0.18, 0.225], [0.425, 0.18, 0.258], fieldstoneMat),
    // Rippled glistening pool water surface
    ...box([-0.32, -0.19, 0.11], [0.32, 0.19, 0.195], wallowWaterMat),
    // Smooth river stones resting on rim corner
    ...sculptedBoulder(
      [0.34, 0.22, 0.24],
      [0.065, 0.055, 0.045],
      91,
      fieldstoneMat,
      fieldstoneMat,
      8,
    ),
    ...sculptedBoulder(
      [0.26, 0.24, 0.24],
      [0.048, 0.042, 0.036],
      97,
      sandstoneShadowMat,
      sandstoneMat,
      8,
    ),
    // Rustic iron & brass water fill pipe mounted at -x end (gives crisp directional detail!)
    ...cylinder(-0.37, 0, 0.24, 0.335, 0.028, 0.026, 10, forgedIron),
    ...beam([-0.37, 0, 0.32], [-0.26, 0, 0.3], 0.024, brassHardware),
    ...cylinder(-0.37, 0, 0.33, 0.355, 0.04, 0.038, 8, brassHardware),
  ];
}

export const HABITAT_MODELS: Readonly<Record<string, () => Mesh>> = {
  'savanna-acacia': savannaAcacia,
  'broadleaf-fern': fern,
  'tundra-willow': willow,
  'desert-agave': agave,
  'wetland-rushes': wetlandRushes,
  'sandstone-outcrop': sandstone,
  'shade-canopy': shadeCanopy,
  'timber-den': timberDen,
  'exhibit-feeder': feeder,
  'play-ball': playBall,
  'climbing-frame': climbingFrame,
  'scratching-post': scratchingPost,
  'wallowing-trough': wallowingTrough,
};
