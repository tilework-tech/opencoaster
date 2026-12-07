import {
  beam,
  box,
  cylinder,
  loft,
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
import { botanicalFoliageMaterial } from '../botanical-trees';
import { edge, ellipsoid, line, square, turn } from './landmark-mesh';
import { arch, leaf, steppingBase } from './park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ============================================================================
// Rich 24-bit Atlantean Materials (Veined Sea-Marble, Verdigris, Gilded Gold,
// Luminous Orichalcum Glyphs, Mottled Kraken Skin & Botanical Sea-Kelp)
// ============================================================================

const marble = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    // Warm sunken cream-ivory marble with organic sea-grey mineral veining & ashlar joints
    const vein = Math.sin(x * 9 + y * 7 + z * 11 + Math.sin(x * 16 - y * 13) * 1.4);
    const veinDark = Math.abs(vein) < 0.12 ? -24 : 0;
    const course = Math.abs((z * 9) % 1) < 0.055 ? -14 : 0;
    const grain = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 38), 601) - 0.5) * 14;
    const moss = z < 0.28 && hash2(Math.floor(x * 18), Math.floor(y * 18), 607) > 0.7 ? 1 : 0;
    const d = veinDark + course + grain;
    return [
      clampByte(192 + d - moss * 36),
      clampByte(190 + d * 0.96 + moss * 6),
      clampByte(178 + d * 0.9 - moss * 14),
    ];
  },
});

const seaMarble = material(ramp('white'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    // Cool-veined pale seafoam Carrara marble (never blinding flat white!)
    const vein = Math.sin(x * 11 - y * 9 + z * 13 + Math.cos(y * 17 + z * 14) * 1.3);
    const veinCut = Math.abs(vein) < 0.14 ? -22 : 0;
    const grain = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 40), 613) - 0.5) * 14;
    const d = veinCut + grain;
    return [clampByte(184 + d), clampByte(194 + d), clampByte(192 + d)];
  },
});

const foamStone = material(ramp('foam'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const vein = Math.sin(x * 10 + y * 12 - z * 9) * 10;
    const grit = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 36), 617) - 0.5) * 18;
    const d = vein + grit;
    return [clampByte(152 + d), clampByte(176 + d), clampByte(172 + d)];
  },
});

const deepStone = material(ramp('stone'), {
  finish: 'masonry',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const row = Math.floor(z * 14);
    const fz = z * 14 - row;
    const col = Math.floor((x + y + 4) * 5 + (row & 1) * 0.5);
    const fx = (x + y + 4) * 5 + (row & 1) * 0.5 - col;
    const mortar = fz < 0.1 || fx < 0.08 ? -20 : 0;
    const grit = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 38), 619) - 0.5) * 20;
    const moss = z < 0.35 && hash2(col, row, 631) > 0.65 ? 1 : 0;
    const d = mortar + grit;
    return [
      clampByte(96 + d - moss * 22),
      clampByte(108 + d + moss * 12),
      clampByte(114 + d - moss * 8),
    ];
  },
});

const slate = material(ramp('animal-slate'), {
  finish: 'masonry',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 38), 641) - 0.5) * 20;
    const seam = Math.abs(((x + y + 4) * 4) % 1) < 0.05 ? -16 : 0;
    const d = grit + seam;
    return [clampByte(68 + d), clampByte(80 + d), clampByte(90 + d)];
  },
});

const orichalcum = material(ramp('signal'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    // Luminous Atlantean orichalcum glyph & crystal core with inner energy pulse
    const rune = Math.sin(z * 38 + (x - y) * 22) * 16;
    const rim = Math.max(0, normal[2] * 0.35 + (-normal[0] * 0.25 + normal[1] * 0.25) + 0.55);
    const base = mixRgb([36, 168, 186], [148, 244, 246], Math.min(1, rim));
    return [clampByte(base[0] + rune * 0.5), clampByte(base[1] + rune), clampByte(base[2] + rune)];
  },
});

const crystal = material(ramp('signal'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y, z], normal) => {
    const facet = Math.sin(x * 30 - y * 26 + z * 20) * 14;
    const core = Math.max(0, Math.min(1, 0.3 + normal[2] * 0.35 + z * 0.3));
    const base = mixRgb([34, 128, 152], [108, 224, 232], core);
    return [clampByte(base[0] + facet), clampByte(base[1] + facet), clampByte(base[2] + facet)];
  },
});

const deepAqua = material(ramp('signal'), {
  finish: 'glass',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const shimmer = Math.cos((x + y) * 24 - z * 18) * 12;
    return [clampByte(28 + shimmer), clampByte(96 + shimmer), clampByte(118 + shimmer)];
  },
});

const water = material(ramp('blue'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y]) => {
    const ripple = Math.sin((x + y) * 32) * 12 + Math.cos((x - y) * 28) * 10;
    const glint = ripple > 15 ? 28 : 0;
    return [
      clampByte(48 + ripple + glint),
      clampByte(132 + ripple + glint),
      clampByte(152 + ripple + glint),
    ];
  },
});

const seafoam = material(ramp('foam'), {
  finish: 'paint',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const froth = (hash2(Math.floor(x * 52), Math.floor(y * 52 + z * 42), 643) - 0.5) * 20;
    return [clampByte(192 + froth), clampByte(222 + froth), clampByte(224 + froth)];
  },
});

const verdigris = material(ramp('signal'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    // Rich oxidized sea-bronze patina with warm hammered bronze peeking through high ridges
    const pat = hash2(Math.floor(x * 30), Math.floor(y * 30 + z * 30), 647);
    const tile = Math.abs(((x + y + 4) * 8) % 1) < 0.06 ? -18 : 0;
    const base = mixRgb([44, 122, 118], [116, 152, 126], pat);
    const bronzeEdge = pat > 0.8 ? 28 : 0;
    return [
      clampByte(base[0] + tile + bronzeEdge),
      clampByte(base[1] + tile + bronzeEdge * 0.4),
      clampByte(base[2] + tile - bronzeEdge * 0.6),
    ];
  },
});

const verdigrisDark = material(ramp('green'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin((x + y) * 44) * 10;
    const n = (hash2(Math.floor(x * 36), Math.floor(y * 36 + z * 36), 653) - 0.5) * 18;
    const d = rib + n;
    return [clampByte(36 + d), clampByte(94 + d), clampByte(86 + d)];
  },
});

const bronze = material(ramp('animal-gold'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const patina = hash2(Math.floor(x * 28), Math.floor(y * 28 + z * 28), 659) > 0.74 ? 1 : 0;
    const hammer = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 42), 661) - 0.5) * 18;
    return [
      clampByte(152 + hammer - patina * 64),
      clampByte(116 + hammer * 0.9 + patina * 14),
      clampByte(60 + hammer * 0.7 + patina * 46),
    ];
  },
});

const gold = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const hammer = (hash2(Math.floor(x * 50), Math.floor(y * 50 + z * 42), 673) - 0.5) * 18;
    const rib = Math.sin((x + z) * 40) * 8;
    const d = hammer + rib;
    return [clampByte(212 + d), clampByte(172 + d * 0.88), clampByte(72 + d * 0.6)];
  },
});

const goldDeep = material(ramp('animal-gold'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const hammer = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 40), 677) - 0.5) * 18;
    return [clampByte(186 + hammer), clampByte(142 + hammer * 0.85), clampByte(56 + hammer * 0.6)];
  },
});

const pearl = material(ramp('foam'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const spec = Math.max(0, normal[2] * 0.5 - normal[0] * 0.3 + normal[1] * 0.3);
    const irid = Math.sin((x - y) * 32 + z * 22) * 10;
    const base = mixRgb([190, 212, 216], [250, 246, 238], Math.min(1, spec + 0.35));
    return [
      clampByte(base[0] + irid),
      clampByte(base[1] + irid * 0.6),
      clampByte(base[2] - irid * 0.3),
    ];
  },
});

const pearlWarm = material(ramp('animal-ivory'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: (_p, normal) => {
    const spec = Math.max(0, normal[2] * 0.45 + 0.45);
    const base = mixRgb([216, 204, 184], [254, 248, 232], Math.min(1, spec));
    return [clampByte(base[0]), clampByte(base[1]), clampByte(base[2])];
  },
});

const coral = material(ramp('pink'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const pore = (hash2(Math.floor(x * 58), Math.floor(y * 58 + z * 48), 683) - 0.5) * 28;
    return [clampByte(198 + pore), clampByte(94 + pore * 0.75), clampByte(112 + pore * 0.8)];
  },
});

const coralOrange = material(ramp('orange'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const pore = (hash2(Math.floor(x * 58), Math.floor(y * 58 + z * 48), 691) - 0.5) * 26;
    return [clampByte(202 + pore), clampByte(112 + pore * 0.8), clampByte(60 + pore * 0.6)];
  },
});

const krakenTeal = material(ramp('signal'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    // Organic mottled cephalopod skin with subtle bioluminescent spots
    const mottle = (hash2(Math.floor(x * 36), Math.floor(y * 36 + z * 32), 701) - 0.5) * 24;
    const spot = hash2(Math.floor(x * 20), Math.floor(y * 20 + z * 20), 709) > 0.82 ? 24 : 0;
    return [
      clampByte(38 + mottle + spot * 0.5),
      clampByte(112 + mottle + spot),
      clampByte(132 + mottle + spot),
    ];
  },
});

const krakenDeep = material(ramp('blue'), {
  finish: 'paint',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const mottle = (hash2(Math.floor(x * 34), Math.floor(y * 34 + z * 30), 719) - 0.5) * 22;
    return [clampByte(34 + mottle), clampByte(66 + mottle), clampByte(112 + mottle)];
  },
});

const kelp = botanicalFoliageMaterial('green', [18, 50, 32], [36, 84, 48], [64, 118, 66], {
  seed: 981,
  zMin: 0.05,
  zMax: 1.5,
  freq: 13,
  canopyR: 0.8,
  fringe: 0.12,
});
const kelpLight = botanicalFoliageMaterial('grass', [32, 74, 40], [62, 114, 58], [102, 150, 78], {
  seed: 982,
  zMin: 0.05,
  zMax: 1.5,
  freq: 13,
  canopyR: 0.8,
  fringe: 0.12,
});

const terracotta = material(ramp('brick'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const wheel = Math.sin(z * 64) * 8;
    const clay = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 42), 727) - 0.5) * 20;
    const salt = z < 0.16 && hash2(Math.floor(x * 22), Math.floor(y * 22), 733) > 0.65 ? 24 : 0;
    const d = wheel + clay;
    return [
      clampByte(168 + d + salt * 0.6),
      clampByte(88 + d * 0.85 + salt * 0.8),
      clampByte(58 + d * 0.7 + salt),
    ];
  },
});

const darkHole = material(ramp('gloom'), { fixedLevel: 0 });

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

/** Faceted hexagonal crystal shard tapering to a sharp gemstone point. */
function crystalShard(
  base: Vec3,
  tip: Vec3,
  radius: number,
  bodyMat: Material,
  glowMat: Material = orichalcum,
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
  const bottom = ring(0, radius * 0.88);
  const shoulder = ring(0.7, radius);
  const out: Mesh = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const mat = i % 3 === 0 ? glowMat : i % 2 === 0 ? bodyMat : deepAqua;
    out.push(...quad([bottom[i]!, bottom[j]!, shoulder[j]!, shoulder[i]!], mat));
    out.push(...polygon([shoulder[i]!, shoulder[j]!, tip], i % 2 === 0 ? glowMat : bodyMat));
  }
  return out;
}

/** Fluted sunken Atlantean column with stepped Attic base, vertical flutes, and carved capital. */
function flutedColumn(
  x: number,
  y: number,
  z: number,
  height: number,
  r: number,
  options: { broken?: boolean; flutes?: number; trimMat?: Material } = {},
): Mesh {
  const flutes = options.flutes ?? 10;
  const trim = options.trimMat ?? verdigris;
  const mesh: Mesh = [
    ...box([x - r * 1.32, y - r * 1.32, z], [x + r * 1.32, y + r * 1.32, z + 0.055], deepStone),
    ...turn(
      x,
      y,
      [
        [z + 0.05, r * 1.22, foamStone],
        [z + 0.11, r * 1.02, marble],
        [z + height - (options.broken ? 0.02 : 0.15), r * 0.82, seaMarble],
      ],
      12,
    ),
  ];

  // Sculpted vertical flutes around shaft
  const shaftTop = z + height - (options.broken ? 0.04 : 0.16);
  for (let i = 0; i < flutes; i++) {
    const a = (i * Math.PI * 2) / flutes;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const topZ = options.broken ? shaftTop - ((i * 7) % 4) * 0.035 : shaftTop;
    mesh.push(
      ...beam(
        [x + dx * r * 1.01, y + dy * r * 1.01, z + 0.11],
        [x + dx * r * 0.83, y + dy * r * 0.83, Math.max(z + 0.15, topZ)],
        r * 0.15,
        i % 2 ? marble : foamStone,
      ),
    );
  }

  if (options.broken) {
    // Jagged weathered fracture crown
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const h = ((i * 5) % 3) * 0.032;
      mesh.push(
        ...ellipsoid(
          [x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, shaftTop - 0.02 + h],
          [r * 0.36, r * 0.34, 0.032 + h * 0.4],
          i % 2 ? deepStone : marble,
          7,
        ),
      );
    }
    return mesh;
  }

  // Doric/Atlantean capital: verdigris collar ring + flared echinus + square abacus
  mesh.push(
    ...cylinder(x, y, shaftTop - 0.01, shaftTop + 0.03, r * 0.94, r * 0.96, 12, trim),
    ...cylinder(x, y, shaftTop + 0.025, z + height - 0.06, r * 0.88, r * 1.24, 12, marble),
    ...box(
      [x - r * 1.32, y - r * 1.32, z + height - 0.065],
      [x + r * 1.32, y + r * 1.32, z + height],
      foamStone,
    ),
  );
  return mesh;
}

/** Gilded Atlantean trident crest/spearhead oriented along local X, rotatable by yaw. */
function tridentHead(
  cx: number,
  cy: number,
  z0: number,
  height: number,
  halfSpan: number,
  thickness: number,
  yaw = 0,
): Mesh {
  const local: Mesh = [
    // Central shaft and collar
    ...cylinder(0, 0, 0, height * 0.86, thickness * 0.72, thickness * 0.46, 8, gold),
    ...cylinder(
      0,
      0,
      height * 0.22,
      height * 0.32,
      thickness * 1.25,
      thickness * 1.25,
      8,
      goldDeep,
    ),
    // Central barbed spear tip
    ...polygon(
      [
        [-thickness * 1.35, 0, height * 0.74],
        [thickness * 1.35, 0, height * 0.74],
        [0, 0, height],
      ],
      gold,
    ),
    ...polygon(
      [
        [0, -thickness * 1.2, height * 0.74],
        [0, thickness * 1.2, height * 0.74],
        [0, 0, height],
      ],
      goldDeep,
    ),
    // Sweeping outer tines
    ...[-1, 1].flatMap((s) => [
      ...line(
        [
          [0, 0, height * 0.28],
          [s * halfSpan * 0.65, 0, height * 0.34],
          [s * halfSpan, 0, height * 0.56],
          [s * halfSpan * 0.94, 0, height * 0.85],
        ],
        thickness,
        gold,
      ),
      ...polygon(
        [
          [s * halfSpan * 0.78, 0, height * 0.78],
          [s * halfSpan * 1.12, 0, height * 0.78],
          [s * halfSpan * 0.92, 0, height * 0.96],
        ],
        gold,
      ),
    ]),
  ];
  return translateMesh(rotateZ(local, yaw, 0, 0), cx, cy, z0);
}

/** Sculpted branching coral cluster to tie Atlantis pieces visually to Ocean (tideglass-reef). */
function coralSprig(
  x: number,
  y: number,
  z: number,
  height: number,
  spread: number,
  angle: number,
  mat: Material = coral,
  tipMat: Material = seafoam,
): Mesh {
  const p = (r: number, h: number): Vec3 => [
    x + Math.cos(angle) * r * spread,
    y + Math.sin(angle) * r * spread,
    z + h * height,
  ];
  return [
    ...line([p(0, 0), p(-0.14, 0.42), p(0.08, 0.78), p(-0.08, 1)], spread * 0.28, mat),
    ...[-1, 1].flatMap((s) => [
      ...line([p(0, 0.3), p(s * 0.52, 0.6), p(s * 0.82, 0.86)], spread * 0.22, mat),
      ...ellipsoid(p(s * 0.82, 0.86), [spread * 0.14, spread * 0.14, 0.028], tipMat, 7),
    ]),
    ...ellipsoid(p(-0.08, 1), [spread * 0.14, spread * 0.14, 0.028], tipMat, 7),
  ];
}

/** Sculpted curling sea-wave relief along a segment. */
function waveCrests(
  start: Vec3,
  end: Vec3,
  count: number,
  height: number,
  thickness: number,
  mat: Material = verdigris,
  tipMat: Material = seafoam,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const t0 = i / count;
    const t1 = (i + 0.55) / count;
    const t2 = (i + 0.9) / count;
    const lerp = (t: number, dz: number): Vec3 => [
      start[0] + (end[0] - start[0]) * t,
      start[1] + (end[1] - start[1]) * t,
      start[2] + (end[2] - start[2]) * t + dz,
    ];
    out.push(
      ...line(
        [lerp(t0, 0), lerp(t1, height), lerp(t2, height * 0.72), lerp(t1 + 0.04, height * 0.5)],
        thickness,
        mat,
      ),
      ...ellipsoid(
        lerp(t2, height * 0.74),
        [thickness * 0.7, thickness * 0.7, thickness * 0.7],
        tipMat,
        6,
      ),
    );
  }
  return out;
}

/** Smooth Catmull-Rom interpolation of 3D polyline and radii for organic curves. */
function sampleSpline(
  points: readonly Vec3[],
  radii: readonly number[],
  subdivisions = 4,
): { points: Vec3[]; radii: number[] } {
  const outPts: Vec3[] = [];
  const outRad: number[] = [];
  const n = points.length;
  const at = (i: number) => points[Math.max(0, Math.min(n - 1, i))]!;
  const radAt = (i: number) => radii[Math.max(0, Math.min(n - 1, i))]!;
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const r1 = radAt(i);
    const r2 = radAt(i + 1);
    const steps = i === n - 2 ? subdivisions + 1 : subdivisions;
    for (let s = 0; s < steps; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const interp = (c0: number, c1: number, c2: number, c3: number) =>
        0.5 *
        (2 * c1 +
          (-c0 + c2) * t +
          (2 * c0 - 5 * c1 + 4 * c2 - c3) * t2 +
          (-c0 + 3 * c1 - 3 * c2 + c3) * t3);
      outPts.push([
        interp(p0[0], p1[0], p2[0], p3[0]),
        interp(p0[1], p1[1], p2[1], p3[1]),
        Math.max(0.02, interp(p0[2], p1[2], p2[2], p3[2])),
      ]);
      outRad.push(r1 + (r2 - r1) * t);
    }
  }
  return { points: outPts, radii: outRad };
}

/** Smoothly lofted coiling kraken tentacle with parallel-transport rings and coral suction cups. */
function tentacle(
  controlPoints: readonly Vec3[],
  controlRadii: readonly number[],
  outerMat: Material,
  innerMat: Material,
  suckerMat: Material,
): Mesh {
  const { points, radii } = sampleSpline(controlPoints, controlRadii, 4);
  const sides = 8;
  const rings: Vec3[][] = [];
  const innerDirs: Vec3[] = [];
  let prevU: Vec3 | null = null;

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(points.length - 1, i + 1)]!;
    const dir = norm3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
    let u: Vec3;
    if (prevU) {
      // Parallel-transport previous normal onto plane perpendicular to dir (prevents twisting!)
      const dot = prevU[0] * dir[0] + prevU[1] * dir[1] + prevU[2] * dir[2];
      const proj: Vec3 = [
        prevU[0] - dir[0] * dot,
        prevU[1] - dir[1] * dot,
        prevU[2] - dir[2] * dot,
      ];
      u = Math.hypot(proj[0], proj[1], proj[2]) > 1e-4 ? norm3(proj) : frameBasis(dir)[0];
    } else {
      u = frameBasis(dir)[0];
    }
    const v = norm3(cross3(dir, u));
    prevU = u;
    const p = points[i]!;
    const r = radii[i]!;
    innerDirs.push(v);
    rings.push(
      Array.from({ length: sides }, (_, k) => {
        const a = (k * Math.PI * 2) / sides;
        const c = Math.cos(a) * r;
        const s = Math.sin(a) * r;
        return [
          p[0] + u[0] * c + v[0] * s,
          p[1] + u[1] * c + v[1] * s,
          Math.max(0.01, p[2] + u[2] * c + v[2] * s),
        ];
      }),
    );
  }
  const out: Mesh = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i]!;
    const b = rings[i + 1]!;
    for (let k = 0; k < sides; k++) {
      const nextK = (k + 1) % sides;
      const mat = k >= 2 && k <= 5 ? innerMat : outerMat;
      out.push(...quad([a[k]!, a[nextK]!, b[nextK]!, b[k]!], mat));
    }
    // Paired sculpted suction cups spaced evenly along the organic curve
    if (i > 1 && i < rings.length - 3 && i % 3 === 0) {
      const p = points[i]!;
      const r = radii[i]!;
      const inDir = innerDirs[i]!;
      const sPos: Vec3 = [
        p[0] - inDir[0] * r * 0.9,
        p[1] - inDir[1] * r * 0.9,
        Math.max(0.03, p[2] - inDir[2] * r * 0.9),
      ];
      out.push(...ellipsoid(sPos, [r * 0.44, r * 0.44, r * 0.44], suckerMat, 6));
    }
  }
  // Tapered pointed tip cap
  const tip = points[points.length - 1]!;
  const lastRing = rings[rings.length - 1]!;
  for (let k = 0; k < sides; k++) {
    const nextK = (k + 1) % sides;
    out.push(...polygon([lastRing[k]!, lastRing[nextK]!, tip], outerMat));
  }
  return out;
}

/** Hollow circular marble basin rim so recessed pool water inside stays clearly visible. */
function hollowRing(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  innerR: number,
  outerR: number,
  segments: number,
  wallMat: Material,
  topMat: Material,
): Mesh {
  const ring = (r: number, z: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i * Math.PI * 2) / segments;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    });
  const outBot = ring(outerR, z0);
  const outTop = ring(outerR, z1);
  const inBot = ring(innerR, z0);
  const inTop = ring(innerR, z1);
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(
      ...quad([outBot[i]!, outBot[j]!, outTop[j]!, outTop[i]!], wallMat),
      ...quad([inTop[i]!, inTop[j]!, inBot[j]!, inBot[i]!], wallMat),
      ...quad([outTop[i]!, outTop[j]!, inTop[j]!, inTop[i]!], topMat),
    );
  }
  return out;
}

/** Lathe-turned Greek/Atlantean terracotta amphora with twin curved handles. */
function amphora(scale: number): Mesh {
  const s = scale;
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.045 * s, terracotta],
        [0.04 * s, 0.03 * s, terracotta],
        [0.14 * s, 0.115 * s, terracotta],
        [0.24 * s, 0.128 * s, bronze],
        [0.3 * s, 0.105 * s, terracotta],
        [0.39 * s, 0.048 * s, terracotta],
        [0.44 * s, 0.068 * s, foamStone],
        [0.46 * s, 0.056 * s, terracotta],
      ],
      10,
    ),
    ...cylinder(0, 0, 0.445 * s, 0.462 * s, 0.04 * s, 0.04 * s, 8, darkHole),
    ...[-1, 1].flatMap((side) =>
      line(
        [
          [side * 0.1 * s, 0, 0.26 * s],
          [side * 0.155 * s, 0, 0.34 * s],
          [side * 0.115 * s, 0, 0.415 * s],
          [side * 0.052 * s, 0, 0.415 * s],
        ],
        0.022 * s,
        terracotta,
      ),
    ),
  ];
}

// ============================================================================
// 2500 — Orichalcum Crystal Spire (1x1, height 3 -> physical maxZ ~ 1.14)
// ============================================================================
function crystalSpire(): Mesh {
  return [
    // Stepped octagonal marble & slate plinth
    ...cylinder(0, 0, 0, 0.08, 0.42, 0.39, 8, slate, { phase: Math.PI / 8 }),
    ...cylinder(0, 0, 0.08, 0.16, 0.37, 0.33, 8, marble, { phase: Math.PI / 8 }),
    // Carved verdigris-bronze & gilded ring collar
    ...turn(
      0,
      0,
      [
        [0.15, 0.34, verdigris],
        [0.2, 0.32, bronze],
        [0.25, 0.28, gold],
        [0.28, 0.24, verdigris],
      ],
      12,
    ),
    // Four glowing pearl inlays + bronze claw mounts around the ring
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      return [
        ...line(
          [
            [cx * 0.31, cy * 0.31, 0.18],
            [cx * 0.24, cy * 0.24, 0.36],
            [cx * 0.16, cy * 0.16, 0.46],
          ],
          0.032,
          i % 2 ? bronze : verdigris,
        ),
        ...(i % 2 === 0
          ? ellipsoid([cx * 0.325, cy * 0.325, 0.185], [0.035, 0.035, 0.035], pearl, 7)
          : []),
      ];
    }).flat(),
    // Heroic central faceted orichalcum crystal spire (slight tilt for directional identity)
    ...crystalShard([0, 0, 0.22], [0.07, 0.05, 1.14], 0.145, crystal, orichalcum),
    // Six radiating secondary crystal spires of varied angles & heights
    ...crystalShard([0.11, 0.08, 0.2], [0.27, 0.21, 0.84], 0.095, crystal, orichalcum),
    ...crystalShard([-0.12, 0.09, 0.2], [-0.31, 0.22, 0.76], 0.09, deepAqua, crystal),
    ...crystalShard([-0.08, -0.12, 0.2], [-0.22, -0.32, 0.88], 0.098, crystal, orichalcum),
    ...crystalShard([0.12, -0.1, 0.2], [0.3, -0.24, 0.66], 0.082, deepAqua, crystal),
    ...crystalShard([0.02, 0.14, 0.2], [0.06, 0.34, 0.58], 0.072, crystal, orichalcum),
    ...crystalShard([-0.15, -0.02, 0.2], [-0.35, -0.05, 0.52], 0.068, crystal, orichalcum),
    // Subtle coral & golden barnacles at plinth base
    ...coralSprig(-0.28, 0.24, 0.06, 0.24, 0.11, 0.8, coral, pearl),
    ...ellipsoid([0.28, -0.22, 0.1], [0.05, 0.05, 0.035], goldDeep, 6),
    ...ellipsoid([0.22, -0.29, 0.09], [0.038, 0.038, 0.028], gold, 6),
  ];
}

// ============================================================================
// 2501 — Sunken Temple of Atlantis (3x3, height 5 -> physical maxZ ~ 1.96)
// Bounds: x in [-0.46, 2.46], y in [-0.46, 2.46], centered at (1.0, 1.0)
// ============================================================================
function sunkenTemple(): Mesh {
  const cx = 1.0;
  const cy = 1.0;

  // Perimeter column coordinates around the stylobate
  const columns: Array<{ x: number; y: number; broken?: boolean; h?: number }> = [
    // Front portico (+y = 1.88)
    { x: -0.06, y: 1.86 },
    { x: 0.44, y: 1.86 },
    { x: 1.56, y: 1.86 },
    { x: 2.06, y: 1.86 },
    // Side colonnades
    { x: -0.06, y: 1.24 },
    { x: -0.06, y: 0.62 },
    { x: 2.06, y: 1.24 },
    { x: 2.06, y: 0.62, broken: true, h: 0.66 },
    // Rear colonnade (-y = 0.0)
    { x: -0.06, y: 0.0 },
    { x: 0.58, y: 0.0 },
    { x: 1.42, y: 0.0, broken: true, h: 0.78 },
    { x: 2.06, y: 0.0, broken: true, h: 0.52 },
  ];

  return [
    // Outer sunken stone platform & turquoise moat rim
    ...box([-0.44, -0.44, 0], [2.44, 2.44, 0.11], slate),
    ...box([-0.38, -0.38, 0.1], [2.38, 2.38, 0.15], water),
    // Seafoam edge ripples along the moat perimeter
    ...line(
      [
        [-0.35, 2.34, 0.155],
        [2.35, 2.34, 0.155],
        [2.35, -0.35, 0.155],
      ],
      0.032,
      seafoam,
    ),
    // Three-tier sunken marble stylobate
    ...box([-0.28, -0.24, 0.13], [2.28, 2.06, 0.25], deepStone),
    ...box([-0.22, -0.18, 0.25], [2.22, 2.0, 0.35], marble),
    ...box([-0.16, -0.12, 0.35], [2.16, 1.94, 0.44], seaMarble),

    // Cascading water steps at the front (+y): carved veined marble steps with central turquoise waterfall stream!
    ...[0, 1, 2, 3].flatMap((step) => {
      const y0 = 1.94 + step * 0.11;
      const y1 = y0 + 0.12;
      const zTop = 0.41 - step * 0.075;
      return [
        ...box([0.32, y0, 0.11], [1.68, y1, zTop], step % 2 ? marble : foamStone),
        // Central translucent cascading turquoise waterfall sheet over the marble steps
        ...box([0.78, y0 - 0.01, zTop - 0.012], [1.22, y1 + 0.015, zTop + 0.022], water),
        ...box([0.88, y0, zTop + 0.01], [1.12, y1 + 0.012, zTop + 0.026], crystal),
        ...beam([0.77, y1, zTop + 0.024], [1.23, y1, zTop + 0.024], 0.024, seafoam),
      ];
    }),
    // Lower splash basin ripples at bottom of water steps
    ...ellipsoid([cx, 2.37, 0.15], [0.46, 0.07, 0.025], seafoam, 10),
    // Flanking marble & verdigris wave balustrades along the grand steps
    ...[0.28, 1.72].flatMap((bx) => [
      ...box([bx - 0.08, 1.92, 0.12], [bx + 0.08, 2.38, 0.32], marble),
      ...beam([bx, 1.92, 0.46], [bx, 2.38, 0.24], 0.07, verdigris),
      ...ellipsoid([bx, 2.36, 0.35], [0.055, 0.055, 0.055], pearl, 7),
    ]),

    // Twelve grand fluted columns (three weathered/broken on the rear-right for sunken ruin drama)
    ...columns.flatMap(({ x, y, broken, h }) =>
      flutedColumn(x, y, 0.43, h ?? 0.96, 0.11, { broken, flutes: 10 }),
    ),

    // Inner open sanctuary walls (low colonnade curb with glowing cyan runes)
    ...box([0.26, 0.26, 0.44], [0.38, 1.48, 0.86], marble),
    ...box([0.25, 0.38, 0.62], [0.39, 1.36, 0.68], orichalcum),
    ...box([1.62, 0.26, 0.44], [1.74, 1.24, 0.72], deepStone),
    ...box([0.26, 0.22, 0.44], [1.62, 0.36, 0.94], seaMarble),
    ...box([0.46, 0.21, 0.66], [1.44, 0.37, 0.73], orichalcum),

    // Glowing turquoise central crystal altar in the heart of the temple!
    ...cylinder(cx, cy - 0.04, 0.44, 0.56, 0.46, 0.4, 12, deepStone),
    ...cylinder(cx, cy - 0.04, 0.56, 0.66, 0.38, 0.34, 12, marble),
    ...cylinder(cx, cy - 0.04, 0.66, 0.74, 0.35, 0.32, 12, gold),
    ...cylinder(cx, cy - 0.04, 0.73, 0.76, 0.28, 0.28, 12, water),
    ...crystalShard([cx, cy - 0.04, 0.74], [cx, cy - 0.04, 1.54], 0.16, crystal, orichalcum),
    ...crystalShard(
      [cx - 0.16, cy + 0.06, 0.73],
      [cx - 0.29, cy + 0.16, 1.24],
      0.095,
      crystal,
      orichalcum,
    ),
    ...crystalShard(
      [cx + 0.15, cy + 0.08, 0.73],
      [cx + 0.28, cy + 0.18, 1.18],
      0.09,
      deepAqua,
      crystal,
    ),
    ...crystalShard(
      [cx + 0.04, cy - 0.18, 0.73],
      [cx + 0.1, cy - 0.3, 1.22],
      0.095,
      crystal,
      orichalcum,
    ),

    // Intact front + left entablature & broken neoclassical pediment
    // Front architrave & verdigris wave frieze
    ...box([-0.2, 1.72, 1.38], [2.2, 2.0, 1.52], marble),
    ...box([-0.23, 1.69, 1.5], [2.23, 2.03, 1.57], verdigris),
    // Left side entablature running front-to-back
    ...box([-0.2, -0.14, 1.38], [0.08, 1.96, 1.52], marble),
    ...box([-0.23, -0.17, 1.5], [0.11, 1.99, 1.57], verdigris),
    // Rear partial entablature (left half intact, right half collapsed!)
    ...box([-0.2, -0.14, 1.38], [0.85, 0.14, 1.52], marble),
    ...box([-0.23, -0.17, 1.5], [0.8, 0.17, 1.57], verdigris),
    // Front broken triangular pediment gable (dramatic jagged break on right slope!)
    ...polygon(
      [
        [-0.18, 1.98, 1.54],
        [1.0, 1.98, 1.82],
        [1.48, 1.98, 1.7],
        [1.36, 1.98, 1.54],
      ],
      seaMarble,
    ),
    ...polygon(
      [
        [-0.18, 1.74, 1.54],
        [1.0, 1.74, 1.82],
        [1.48, 1.74, 1.7],
        [1.36, 1.74, 1.54],
      ],
      foamStone,
    ),
    // Thick sloping pediment roof cap (left full slope + jagged snapped right slope)
    ...loft(
      [
        [-0.24, 1.68, 1.53],
        [1.0, 1.68, 1.84],
        [1.52, 1.68, 1.72],
      ],
      [
        [-0.24, 2.04, 1.53],
        [1.0, 2.04, 1.84],
        [1.52, 2.04, 1.72],
      ],
      verdigris,
    ),
    // Remaining intact right corner pediment tip for believable ruin symmetry
    ...loft(
      [
        [1.82, 1.68, 1.63],
        [2.24, 1.68, 1.53],
      ],
      [
        [1.82, 2.04, 1.63],
        [2.24, 2.04, 1.53],
      ],
      verdigris,
    ),
    // Sculpted gilded sunburst & proud golden trident acroterion atop the pediment apex!
    ...ellipsoid([cx, 1.99, 1.66], [0.17, 0.035, 0.095], gold, 10),
    ...cylinder(cx, 1.88, 1.82, 1.86, 0.075, 0.055, 8, bronze),
    ...tridentHead(cx, 1.88, 1.84, 0.22, 0.16, 0.028, 0),
    // Partial sloping ribbed verdigris-bronze temple roof span over the left sanctuary wing
    ...loft(
      [
        [-0.22, -0.16, 1.56],
        [0.45, -0.16, 1.76],
      ],
      [
        [-0.22, 1.74, 1.56],
        [0.45, 1.74, 1.76],
      ],
      verdigrisDark,
    ),
    ...Array.from({ length: 7 }, (_, i) => {
      const ry = -0.1 + i * 0.29;
      return beam([-0.22, ry, 1.57], [0.45, ry, 1.77], 0.032, verdigris);
    }).flat(),
    ...beam([0.45, -0.16, 1.77], [0.45, 1.74, 1.77], 0.048, bronze),
    // Glowing pearl & coral accents + fallen drum + sea-kelp drapes
    ...translateMesh(
      rotateX(cylinder(0, 0, -0.16, 0.16, 0.11, 0.11, 10, marble), Math.PI / 2, 0, 0),
      2.15,
      0.95,
      0.22,
    ),
    ...coralSprig(2.16, 1.64, 0.35, 0.36, 0.15, 0.4, coral, seafoam),
    ...coralSprig(-0.2, 1.48, 0.25, 0.3, 0.13, 2.4, coralOrange, pearl),
    ...leaf([-0.14, 1.86, 1.46], [-0.26, 1.92, 1.1], [-0.2, 1.96, 0.72], 0.075, kelp, kelpLight),
    ...leaf([1.54, 1.86, 1.44], [1.62, 1.92, 1.12], [1.56, 1.94, 0.78], 0.068, kelp, kelpLight),
  ];
}

// ============================================================================
// 2502 — Atlantean Sea-Marble Wall (edgeWall: true, height 2 -> maxZ ~ 0.74)
// Positioned at +x edge: x in [0.33, 0.48], y in [-0.48, 0.48], z in [0, 0.74]
// ============================================================================
function seaMarbleWall(): Mesh {
  return [
    // Deep-sea stone plinth footing
    ...edge(-0.48, 0.48, 0, 0.11, deepStone),
    // Main pale sea-marble wall slab
    ...box([0.365, -0.47, 0.11], [0.465, 0.47, 0.56], seaMarble),
    // Bronze-capped end pilasters
    ...[-0.44, 0.44].flatMap((y) => [
      ...box([0.345, y - 0.04, 0.08], [0.478, y + 0.04, 0.62], marble),
      ...box([0.34, y - 0.045, 0.58], [0.482, y + 0.045, 0.635], verdigris),
    ]),
    // Sculpted vertical marble flutes on both faces
    ...[-0.34, -0.17, 0.17, 0.34].flatMap((y) => [
      ...beam([0.468, y, 0.13], [0.468, y, 0.54], 0.022, foamStone),
      ...beam([0.362, y, 0.13], [0.362, y, 0.54], 0.022, foamStone),
    ]),
    // Three inset glowing pearl medallions framed by gilded bronze rings (visible both sides)
    ...[-0.26, 0, 0.26].flatMap((y) => [
      ...ellipsoid([0.468, y, 0.34], [0.016, 0.062, 0.068], gold, 9),
      ...ellipsoid([0.474, y, 0.34], [0.014, 0.044, 0.048], pearl, 9),
      ...ellipsoid([0.362, y, 0.34], [0.016, 0.062, 0.068], gold, 9),
      ...ellipsoid([0.356, y, 0.34], [0.014, 0.044, 0.048], pearl, 9),
    ]),
    // Molded cornice & glowing cyan trim line
    ...box([0.345, -0.478, 0.55], [0.48, 0.478, 0.61], foamStone),
    ...box([0.355, -0.465, 0.605], [0.472, 0.465, 0.635], orichalcum),
    // Sculpted verdigris wave-crest reliefs crowning the wall ridge
    ...waveCrests([0.415, -0.42, 0.63], [0.415, 0.42, 0.63], 4, 0.095, 0.032, verdigris, seafoam),
  ];
}

// ============================================================================
// 2503 — Atlantean Aqua Dome Roof (roof: true, height 2 -> maxZ ~ 0.74)
// Bounds: x in [-0.46, 0.46], y in [-0.46, 0.46], z in [0, 0.74]
// ============================================================================
function aquaDomeRoof(): Mesh {
  return [
    // Square molded marble cornice base with corner gilded-shell acroteria
    ...box([-0.45, -0.45, 0], [0.45, 0.45, 0.085], marble),
    ...box([-0.43, -0.43, 0.085], [0.43, 0.43, 0.13], verdigris),
    ...[-0.38, 0.38].flatMap((x) =>
      [-0.38, 0.38].flatMap((y) => [
        ...ellipsoid([x, y, 0.155], [0.06, 0.06, 0.055], gold, 7),
        ...ellipsoid([x, y, 0.18], [0.032, 0.032, 0.032], pearl, 6),
      ]),
    ),
    // Octagonal sea-marble drum with glowing aqua clerestory ring
    ...cylinder(0, 0, 0.12, 0.21, 0.4, 0.39, 12, seaMarble),
    ...cylinder(0, 0, 0.15, 0.19, 0.405, 0.405, 12, orichalcum),
    // Ribbed turquoise glass dome (hemispherical turned profile)
    ...turn(
      0,
      0,
      [
        [0.2, 0.385, verdigris],
        [0.29, 0.365, crystal],
        [0.39, 0.315, deepAqua],
        [0.48, 0.225, crystal],
        [0.54, 0.125, orichalcum],
        [0.57, 0.085, gold],
      ],
      16,
    ),
    // Eight sculpted curved verdigris-bronze ribs arching over the turquoise dome
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const p = (r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z];
      return line(
        [p(0.398, 0.2), p(0.378, 0.295), p(0.328, 0.395), p(0.238, 0.485), p(0.11, 0.555)],
        0.028,
        i % 2 ? verdigris : bronze,
      );
    }).flat(),
    // Gilded crown ring + iconic golden trident finial (gives directional orientation!)
    ...cylinder(0, 0, 0.55, 0.6, 0.105, 0.075, 10, gold),
    ...tridentHead(0, 0, 0.58, 0.16, 0.11, 0.022, 0),
  ];
}

// ============================================================================
// 2504 — Atlantean Sea Gate (2x1, height 5 -> maxZ ~ 1.96, open pass-through)
// Bounds: x in [-0.46, 1.46], y in [-0.44, 0.44], z in [0, 1.96], center (0.5, 0)
// Passage runs cleanly along Y through x in [0.06, 0.94], z in [0, 1.24]
// ============================================================================
function seaGate(): Mesh {
  return [
    // Twin monumental sculpted marble pylons flanking the wide open archway
    ...[-0.16, 1.16].flatMap((px) => [
      ...steppingBase(px, 0, 0.28, 0.39, slate, marble),
      // Main sculpted marble pylon shaft with horizontal verdigris & gold relief bands
      ...box([px - 0.2, -0.25, 0.19], [px + 0.2, 0.25, 1.42], marble),
      ...[0.52, 0.92, 1.28].flatMap((bz) => [
        ...box([px - 0.225, -0.275, bz], [px + 0.225, 0.275, bz + 0.065], verdigris),
        ...box([px - 0.23, -0.28, bz + 0.065], [px + 0.23, 0.28, bz + 0.088], gold),
      ]),
      // Glowing vertical cyan rune channels on all four pylon faces (front, back, inner, outer)
      ...box([px - 0.038, 0.245, 0.28], [px + 0.038, 0.27, 1.32], orichalcum),
      ...box([px - 0.038, -0.27, 0.28], [px + 0.038, -0.245, 1.32], orichalcum),
      ...box([px - 0.222, -0.04, 0.28], [px - 0.195, 0.04, 1.32], orichalcum),
      ...box([px + 0.195, -0.04, 0.28], [px + 0.222, 0.04, 1.32], orichalcum),
      // Engaged fluted marble columns framing each pylon face
      ...[-1, 1].flatMap((sy) => flutedColumn(px, sy * 0.31, 0.19, 1.22, 0.076, { flutes: 8 })),
      // Molded verdigris pylon cap & glowing orichalcum crystal brazier on outer shoulder
      ...box([px - 0.25, -0.34, 1.38], [px + 0.25, 0.34, 1.46], verdigris),
      ...cylinder(px, 0, 1.62, 1.7, 0.13, 0.105, 8, bronze),
      ...crystalShard(
        [px, 0, 1.68],
        [px + (px < 0.5 ? -0.04 : 0.04), 0, 1.9],
        0.075,
        crystal,
        orichalcum,
      ),
    ]),
    // Sculpted marble arch voussoirs clearly visible below the entablature!
    ...arch(0.5, 0, 0.92, 0.45, 0.16, 0.46, seaMarble, foamStone),
    // Grand carved wave-crest lintel & entablature spanning both pylons
    ...box([-0.39, -0.3, 1.44], [1.39, 0.3, 1.56], seaMarble),
    ...box([-0.42, -0.34, 1.54], [1.42, 0.34, 1.63], verdigris),
    // Sculpted curling wave-crests along the front & rear lintel cornice
    ...waveCrests([-0.33, 0.32, 1.58], [1.33, 0.32, 1.58], 6, 0.11, 0.032, verdigris, seafoam),
    ...waveCrests([-0.33, -0.32, 1.58], [1.33, -0.32, 1.58], 6, 0.11, 0.032, verdigris, seafoam),
    // Heroic central sunburst shell medallion & proud gleaming golden trident emblem!
    ...cylinder(0.5, 0, 1.61, 1.7, 0.22, 0.19, 12, marble),
    ...ellipsoid([0.5, 0.27, 1.6], [0.22, 0.05, 0.13], gold, 10),
    ...ellipsoid([0.5, 0.31, 1.6], [0.09, 0.04, 0.09], pearl, 8),
    ...tridentHead(0.5, 0, 1.63, 0.33, 0.25, 0.038, 0),
  ];
}

// ============================================================================
// 2505 — Poseidon Trident Fountain (2x2, height 4 -> physical maxZ ~ 1.55)
// Bounds: x in [-0.46, 1.46], y in [-0.46, 1.46], center (0.5, 0.5)
// ============================================================================
function poseidonFountain(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  return [
    // Ornate circular tiered marble basin with TRUE HOLLOW RIM revealing deep turquoise pool!
    ...cylinder(cx, cy, 0, 0.09, 0.93, 0.9, 24, slate),
    ...hollowRing(cx, cy, 0.09, 0.32, 0.78, 0.9, 24, seaMarble, foamStone),
    // Rich sapphire-turquoise water pool inside the hollow basin + glowing aqua ripples!
    ...cylinder(cx, cy, 0.09, 0.265, 0.8, 0.8, 24, water),
    ...cylinder(cx, cy, 0.265, 0.272, 0.65, 0.65, 20, crystal),
    ...cylinder(cx, cy, 0.272, 0.278, 0.48, 0.48, 16, water),
    // Eight carved verdigris bronze pilasters & glowing pearls around the marble rim
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const rx = cx + Math.cos(a) * 0.88;
      const ry = cy + Math.sin(a) * 0.88;
      return [
        ...cylinder(rx, ry, 0.08, 0.35, 0.062, 0.052, 8, verdigris),
        ...ellipsoid([rx, ry, 0.365], [0.044, 0.044, 0.044], pearl, 7),
      ];
    }).flat(),
    // Sculpted scalloped pedestal rising from the turquoise pool
    ...turn(
      cx,
      cy,
      [
        [0.24, 0.42, deepStone],
        [0.36, 0.35, marble],
        [0.48, 0.29, foamStone],
        [0.57, 0.34, verdigris],
        [0.64, 0.27, marble],
      ],
      14,
    ),
    // Heroic verdigris-bronze Poseidon statue standing on pedestal, facing +y
    // Draped sea-kilt & heroic stride
    ...beam([cx - 0.085, cy - 0.02, 0.63], [cx - 0.065, cy + 0.03, 0.91], 0.09, verdigrisDark),
    ...beam([cx + 0.085, cy + 0.05, 0.63], [cx + 0.065, cy + 0.01, 0.91], 0.09, verdigrisDark),
    ...cylinder(cx, cy + 0.01, 0.82, 0.92, 0.145, 0.125, 10, goldDeep),
    // Broad muscular bronze torso & golden sash
    ...turn(
      cx,
      cy,
      [
        [0.9, 0.115, verdigris],
        [1.04, 0.145, verdigris],
        [1.17, 0.168, verdigris],
        [1.23, 0.088, verdigrisDark],
      ],
      12,
    ),
    ...beam([cx - 0.12, cy + 0.08, 1.15], [cx + 0.12, cy + 0.08, 0.93], 0.04, gold),
    // Flowing billowing sea-cloak draped back (-y)
    ...quad(
      [
        [cx - 0.14, cy - 0.05, 1.18],
        [cx + 0.14, cy - 0.05, 1.18],
        [cx + 0.22, cy - 0.24, 0.72],
        [cx - 0.22, cy - 0.24, 0.72],
      ],
      verdigrisDark,
    ),
    // Sculpted bearded head, flowing sea-hair & golden crown
    ...ellipsoid([cx, cy + 0.01, 1.32], [0.082, 0.088, 0.105], verdigris, 10),
    ...ellipsoid([cx, cy + 0.065, 1.25], [0.068, 0.055, 0.078], verdigrisDark, 8),
    ...cylinder(cx, cy + 0.01, 1.38, 1.43, 0.082, 0.098, 8, gold),
    // Left arm extended forward commanding the waves
    ...line(
      [
        [cx - 0.14, cy, 1.14],
        [cx - 0.24, cy + 0.1, 1.12],
        [cx - 0.2, cy + 0.24, 1.19],
      ],
      0.062,
      verdigris,
    ),
    // Right arm raised heroically holding the gleaming golden trident!
    ...line(
      [
        [cx + 0.14, cy, 1.14],
        [cx + 0.26, cy + 0.05, 1.24],
        [cx + 0.24, cy + 0.11, 1.34],
      ],
      0.062,
      verdigris,
    ),
    // Full-length gleaming golden trident held high!
    ...beam([cx + 0.23, cy + 0.11, 0.65], [cx + 0.24, cy + 0.11, 1.33], 0.036, gold),
    ...tridentHead(cx + 0.24, cy + 0.11, 1.26, 0.29, 0.175, 0.032, 0.25),
    // Eight silky-smooth parabolic leaping turquoise & whitewater water jets!
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const high = i % 2 === 0;
      const r0 = high ? 0.27 : 0.34;
      const r1 = high ? 0.7 : 0.66;
      const z0 = high ? 0.56 : 0.42;
      const peak = high ? 0.86 : 0.63;
      const zEnd = 0.27;
      const samples = 9;
      const arc: Vec3[] = Array.from({ length: samples }, (_, k) => {
        const t = k / (samples - 1);
        const r = r0 + (r1 - r0) * t;
        // Smooth parabolic arc peaking at t = 0.42
        const parabola = 4 * t * (1 - t);
        const z = z0 * (1 - t) + zEnd * t + (peak - (z0 + zEnd) * 0.5) * parabola;
        return [cx + ca * r, cy + sa * r, z];
      });
      return [
        ...line(arc, high ? 0.03 : 0.024, high ? orichalcum : crystal),
        ...ellipsoid([cx + ca * r1, cy + sa * r1, 0.282], [0.065, 0.065, 0.022], seafoam, 7),
      ];
    }).flat(),
  ];
}

// ============================================================================
// 2506 — Sunken Marble Colonnade (2x1, height 4 -> physical maxZ ~ 1.55)
// Bounds: x in [-0.46, 1.46], y in [-0.42, 0.42], center (0.5, 0)
// ============================================================================
function sunkenColonnade(): Mesh {
  return [
    // Weathered stepped marble stylobate with shallow turquoise tidepool patches
    ...steppingBase(0.5, 0, 0.94, 0.38, slate, marble),
    ...box([-0.38, -0.32, 0.18], [1.38, 0.32, 0.23], seaMarble),
    ...ellipsoid([0.52, 0.16, 0.232], [0.32, 0.14, 0.015], water, 10),
    // Row of 4 fluted Doric marble columns (3 intact supporting entablature + 1 romantic weathered break!)
    ...flutedColumn(-0.24, -0.02, 0.22, 1.08, 0.105, { flutes: 10 }),
    ...flutedColumn(0.25, -0.02, 0.22, 1.08, 0.105, { flutes: 10 }),
    ...flutedColumn(0.75, -0.02, 0.22, 1.08, 0.105, { flutes: 10 }),
    ...flutedColumn(1.24, -0.02, 0.22, 0.72, 0.105, { broken: true, flutes: 10 }),
    // Fallen broken column drum resting beside the fractured right column
    ...translateMesh(
      rotateY(cylinder(0, 0, -0.15, 0.15, 0.095, 0.095, 10, marble), Math.PI / 2.2, 0, 0),
      1.18,
      0.24,
      0.29,
    ),
    // Carved marble & verdigris entablature spanning the three intact columns (broken on right end!)
    ...box([-0.4, -0.2, 1.29], [0.96, 0.18, 1.42], seaMarble),
    ...box([-0.43, -0.23, 1.42], [0.9, 0.21, 1.48], verdigris),
    ...waveCrests([-0.36, 0.19, 1.47], [0.84, 0.19, 1.47], 4, 0.075, 0.025, verdigris, seafoam),
    // Draped cascading sea-kelp ribbons hanging over the entablature and twining columns!
    ...[-0.18, 0.12, 0.56, 0.84].flatMap((kx, i) => [
      ...leaf(
        [kx, 0.18, 1.45],
        [kx + (i % 2 ? 0.08 : -0.07), 0.25, 1.06],
        [kx + (i % 2 ? 0.03 : -0.04), 0.22, 0.62 + (i % 3) * 0.1],
        0.075,
        kelp,
        kelpLight,
      ),
      ...leaf(
        [kx + 0.05, -0.18, 1.42],
        [kx + 0.09, -0.25, 1.1],
        [kx + 0.04, -0.22, 0.74],
        0.062,
        kelp,
        kelpLight,
      ),
    ]),
    // Golden barnacle clusters & rose coral encrusted on lower column bases & stylobate
    ...[
      [-0.31, 0.12, 0.26, 0.042],
      [-0.24, 0.14, 0.32, 0.032],
      [0.2, 0.12, 0.28, 0.038],
      [0.72, 0.13, 0.27, 0.04],
      [0.82, 0.1, 0.34, 0.03],
      [1.22, 0.12, 0.35, 0.044],
      [1.3, 0.08, 0.27, 0.034],
    ].flatMap(([bx, by, bz, r], i) =>
      cylinder(bx!, by!, bz! - 0.02, bz! + r! * 1.1, r!, r! * 0.45, 7, i % 2 ? gold : goldDeep),
    ),
    ...coralSprig(1.31, -0.16, 0.21, 0.32, 0.12, 0.6, coral, pearl),
    ...coralSprig(-0.34, 0.22, 0.21, 0.24, 0.1, 2.2, coralOrange, seafoam),
  ];
}

// ============================================================================
// 2507 — Kraken Tentacle Arch (3x1, height 5 -> maxZ ~ 1.96, open pass-through)
// Bounds: x in [-0.46, 2.46], y in [-0.44, 0.44], z in [0, 1.96], center (1.0, 0)
// Wide open passage across x in [0.16, 1.84], z in [0, 1.24]
// ============================================================================
function krakenArch(): Mesh {
  return [
    // Twin craggy deep-sea stone & sunken marble piers at left (-0.16) and right (2.16)
    ...[-0.16, 2.16].flatMap((px, idx) => {
      const inward = idx === 0 ? 1 : -1;
      return [
        ...steppingBase(px, 0, 0.29, 0.39, slate, deepStone),
        ...box([px - 0.21, -0.27, 0.19], [px + 0.21, 0.27, 1.24], deepStone),
        // Sunken carved marble trim bands & weathered rock ledges
        ...box([px - 0.24, -0.3, 0.56], [px + 0.24, 0.3, 0.66], marble),
        ...box([px - 0.24, -0.3, 1.14], [px + 0.24, 0.3, 1.26], foamStone),
        ...ellipsoid([px - inward * 0.2, 0.18, 0.26], [0.12, 0.14, 0.14], slate, 8),
        ...coralSprig(px - inward * 0.18, 0.24, 0.22, 0.38, 0.14, idx ? -0.4 : 0.4, coral, seafoam),
        ...coralSprig(
          px + inward * 0.1,
          -0.25,
          0.22,
          0.3,
          0.12,
          idx ? -2.2 : 2.2,
          coralOrange,
          pearl,
        ),
      ];
    }),
    // Grand ancient deep-sea stone archway spanning x in [0.06, 1.94]
    ...arch(1.0, 0, 0.72, 0.88, 0.2, 0.44, deepStone, marble),
    // Glowing turquoise orichalcum keystone gem at arch crown
    ...box([0.84, -0.25, 1.54], [1.16, 0.25, 1.84], marble),
    ...ellipsoid([1.0, 0.25, 1.69], [0.11, 0.05, 0.12], orichalcum, 9),
    ...ellipsoid([1.0, -0.25, 1.69], [0.11, 0.05, 0.12], orichalcum, 9),

    // COLOSSAL LEFT KRAKEN TENTACLE — coils up left pier and rears dramatically overhead!
    ...tentacle(
      [
        [-0.31, 0.2, 0.16],
        [-0.33, -0.17, 0.46],
        [-0.02, -0.3, 0.82],
        [0.12, 0.25, 1.18],
        [0.08, 0.27, 1.56],
        [0.32, 0.14, 1.86],
        [0.64, 0.06, 1.95],
        [0.72, 0.16, 1.76],
        [0.54, 0.18, 1.68],
      ],
      [0.135, 0.13, 0.12, 0.11, 0.1, 0.085, 0.065, 0.045, 0.025],
      krakenTeal,
      krakenDeep,
      coral,
    ),

    // COLOSSAL RIGHT KRAKEN TENTACLE — coils up right pier and strikes high across the crest!
    ...tentacle(
      [
        [2.31, -0.18, 0.16],
        [2.33, 0.2, 0.48],
        [2.0, 0.3, 0.86],
        [1.88, -0.24, 1.24],
        [1.92, -0.24, 1.58],
        [1.64, -0.1, 1.88],
        [1.34, 0.02, 1.96],
        [1.26, -0.14, 1.78],
        [1.42, -0.16, 1.68],
      ],
      [0.135, 0.13, 0.12, 0.11, 0.1, 0.085, 0.065, 0.045, 0.025],
      krakenTeal,
      krakenDeep,
      coralOrange,
    ),

    // SECONDARY Curling Tentacles weaving around mid-arch shoulders!
    ...tentacle(
      [
        [-0.27, -0.27, 0.15],
        [-0.02, -0.27, 0.52],
        [-0.29, 0.16, 0.94],
        [-0.34, 0.25, 1.38],
        [-0.14, 0.22, 1.62],
        [0.02, 0.1, 1.54],
      ],
      [0.1, 0.092, 0.082, 0.07, 0.052, 0.024],
      krakenDeep,
      krakenTeal,
      coral,
    ),
    ...tentacle(
      [
        [2.27, 0.27, 0.15],
        [2.02, 0.27, 0.54],
        [2.29, -0.16, 0.98],
        [2.34, -0.24, 1.4],
        [2.12, -0.2, 1.64],
        [1.96, -0.08, 1.54],
      ],
      [0.1, 0.092, 0.082, 0.07, 0.052, 0.024],
      krakenDeep,
      krakenTeal,
      coralOrange,
    ),
    // Seafoam wave surges around the pier footings
    ...ellipsoid([-0.24, 0.28, 0.1], [0.16, 0.12, 0.05], seafoam, 8),
    ...ellipsoid([2.24, -0.26, 0.1], [0.16, 0.12, 0.05], seafoam, 8),
  ];
}

// ============================================================================
// 2508 — Glowing Pearl Lantern (1x1, height 2 -> physical maxZ ~ 0.74)
// Registered in SCENERY_LANTERNS for warm night & golden-hour glow!
// ============================================================================
function pearlLantern(): Mesh {
  return [
    // Stepped circular sea-marble & slate base
    ...turn(
      0,
      0,
      [
        [0, 0.28, slate],
        [0.06, 0.26, marble],
        [0.12, 0.2, foamStone],
        [0.16, 0.14, bronze],
        [0.44, 0.068, verdigris],
        [0.49, 0.135, gold],
      ],
      12,
    ),
    // Sculpted bronze seahorse-scroll volutes curling smoothly up both sides!
    ...[-1, 1].flatMap((s) => {
      const scroll = sampleSpline(
        [
          [s * 0.14, 0, 0.13],
          [s * 0.25, 0.015, 0.22],
          [s * 0.15, 0, 0.34],
          [s * 0.23, -0.015, 0.47],
          [s * 0.18, 0, 0.6],
          [s * 0.07, 0, 0.68],
        ],
        [0.036, 0.036, 0.032, 0.032, 0.028, 0.022],
        3,
      ).points;
      return [
        ...line(scroll, 0.034, bronze),
        // Gilded seahorse dorsal fin & crest facing outward
        ...polygon(
          [
            [s * 0.22, 0, 0.41],
            [s * 0.32, 0, 0.48],
            [s * 0.2, 0, 0.55],
          ],
          gold,
        ),
        // Curled verdigris base tail flourish
        ...ellipsoid([s * 0.23, 0.015, 0.21], [0.042, 0.032, 0.042], verdigris, 7),
      ];
    }),
    // Gilded scalloped calyx petals cradling the pearl
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return line(
        [
          [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.46],
          [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.54],
        ],
        0.03,
        gold,
      );
    }).flat(),
    // Luminous pearlescent sea-orb!
    ...ellipsoid([0, 0, 0.57], [0.125, 0.125, 0.125], pearl, 12),
    ...ellipsoid([0.03, 0.03, 0.6], [0.065, 0.065, 0.065], pearlWarm, 8),
    // Delicate verdigris bronze wave-cap & finial above the pearl
    ...turn(
      0,
      0,
      [
        [0.675, 0.12, verdigris],
        [0.71, 0.06, gold],
        [0.74, 0.015, gold],
      ],
      10,
    ),
  ];
}

// ============================================================================
// 2509 — Trident Obelisk (1x1, height 4 -> physical maxZ ~ 1.55)
// Bounds: x in [-0.42, 0.42], y in [-0.42, 0.42], z in [0, 1.55]
// ============================================================================
function tridentObelisk(): Mesh {
  return [
    // Tiered sea-marble & slate pedestal
    ...steppingBase(0, 0, 0.38, 0.38, slate, marble),
    ...box([-0.28, -0.28, 0.19], [0.28, 0.28, 0.29], foamStone),
    // Four bronze corner wave-scroll buttresses
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].flatMap((sy) =>
        line(
          [
            [sx * 0.33, sy * 0.33, 0.19],
            [sx * 0.26, sy * 0.26, 0.34],
            [sx * 0.19, sy * 0.19, 0.42],
          ],
          0.055,
          verdigris,
        ),
      ),
    ),
    // Tall tapered sea-marble obelisk shaft
    ...square(0, 0, 0.28, 1.18, 0.21, 0.115, seaMarble),
    // Four etched glowing cyan orichalcum glyph bands + verdigris molding rings
    ...[0.46, 0.68, 0.9, 1.08].flatMap((gz) => {
      const t = (gz - 0.28) / 0.9;
      const hw = 0.21 * (1 - t) + 0.115 * t + 0.012;
      return [
        ...square(0, 0, gz - 0.032, gz + 0.032, hw, hw - 0.004, orichalcum),
        ...square(0, 0, gz - 0.044, gz - 0.03, hw + 0.008, hw + 0.008, verdigris),
        ...square(0, 0, gz + 0.03, gz + 0.044, hw + 0.004, hw + 0.004, verdigris),
      ];
    }),
    // Glowing vertical glyph runes on front (+y) & back (-y) faces
    ...box([-0.025, 0.155, 0.36], [0.025, 0.195, 1.12], orichalcum),
    ...box([-0.025, -0.195, 0.36], [0.025, -0.155, 1.12], orichalcum),
    // Gilded & verdigris pyramidion cap
    ...square(0, 0, 1.18, 1.29, 0.125, 0.03, gold),
    ...square(0, 0, 1.17, 1.2, 0.14, 0.135, verdigris),
    // Gleaming gilded trident spearhead crowning the obelisk!
    ...tridentHead(0, 0, 1.27, 0.28, 0.16, 0.032, 0),
  ];
}

// ============================================================================
// 2510 — Coral Throne Pavilion (2x2, height 4 -> physical maxZ ~ 1.55)
// Bounds: x in [-0.46, 1.46], y in [-0.46, 1.46], center (0.5, 0.5)
// ============================================================================
function coralThronePavilion(): Mesh {
  const cx = 0.5;
  const cy = 0.5;

  // Monumental solid scalloped giant-clam canopy curving smoothly behind (-y) and cradling the apex pearl!
  const hinge: Vec3 = [cx, cy - 0.36, 0.34];
  const shellCanopy: Mesh = Array.from({ length: 14 }, (_, i) => {
    const a0 = -Math.PI * 0.46 + (i * Math.PI * 0.92) / 14;
    const a1 = -Math.PI * 0.46 + ((i + 1) * Math.PI * 0.92) / 14;
    const pt = (a: number, f: number): Vec3 => {
      const spanR = f * 0.72;
      const archAngle = f * Math.PI * 0.56;
      const xOff = Math.sin(a) * spanR * (0.72 + 0.28 * Math.cos(a * 0.5));
      const yOff =
        (1 - Math.cos(archAngle)) * 0.32 * Math.cos(a * 0.75) - Math.sin(f * Math.PI) * 0.09;
      const scallop = f > 0.85 ? 0.036 * Math.cos(a * 14) : 0;
      const zOff = Math.sin(archAngle) * 1.15 * (0.76 + 0.24 * Math.cos(a)) + scallop;
      return [cx + xOff, hinge[1] + yOff, hinge[2] + zOff];
    };
    const mat = i % 2 === 0 ? coral : foamStone;
    const rimMat = i % 2 === 0 ? seaMarble : coral;
    return [
      ...quad([hinge, pt(a0, 0.38), pt(a1, 0.38), hinge], mat),
      ...quad([pt(a0, 0.38), pt(a0, 0.7), pt(a1, 0.7), pt(a1, 0.38)], mat),
      ...quad([pt(a0, 0.7), pt(a0, 1.0), pt(a1, 1.0), pt(a1, 0.7)], rimMat),
      ...line(
        [hinge, pt(a0, 0.38), pt(a0, 0.7), pt(a0, 1.0)],
        0.028,
        i % 2 === 0 ? seaMarble : goldDeep,
      ),
      ...(i % 2 === 1 ? ellipsoid(pt((a0 + a1) / 2, 0.98), [0.032, 0.032, 0.032], pearl, 6) : []),
    ];
  }).flat();

  return [
    // Octagonal sunken marble rim & shallow turquoise reflection pool
    ...cylinder(cx, cy, 0, 0.12, 0.92, 0.89, 12, slate),
    ...cylinder(cx, cy, 0.12, 0.21, 0.89, 0.87, 12, seaMarble),
    ...cylinder(cx, cy, 0.17, 0.215, 0.8, 0.8, 12, water),
    ...cylinder(cx, cy, 0.215, 0.222, 0.66, 0.66, 12, crystal),
    // Stepping marble causeway stones leading forward (+y) across the pool
    ...box([cx - 0.2, cy + 0.34, 0.19], [cx + 0.2, cy + 0.54, 0.25], marble),
    ...box([cx - 0.22, cy + 0.58, 0.19], [cx + 0.22, cy + 0.78, 0.24], foamStone),
    // Raised circular sanctuary dais
    ...cylinder(cx, cy - 0.04, 0.2, 0.32, 0.52, 0.48, 14, marble),
    ...cylinder(cx, cy - 0.04, 0.31, 0.345, 0.49, 0.47, 14, gold),

    // Four fluted sea-marble pavilion columns framing the sanctuary
    ...[
      [-0.08, 0.02],
      [1.08, 0.02],
      [-0.06, 0.96],
      [1.06, 0.96],
    ].flatMap(([px, py]) => [
      ...flutedColumn(px!, py!, 0.2, 0.96, 0.092, { flutes: 8 }),
      ...ellipsoid([px!, py!, 1.21], [0.075, 0.075, 0.065], pearl, 8),
    ]),
    // Graceful verdigris-and-gold architrave beams linking left & right column pairs
    ...beam([-0.08, 0.02, 1.15], [-0.06, 0.96, 1.15], 0.085, verdigris),
    ...beam([1.08, 0.02, 1.15], [1.06, 0.96, 1.15], 0.085, verdigris),
    ...beam([-0.08, 0.02, 1.18], [-0.06, 0.96, 1.18], 0.04, gold),
    ...beam([1.08, 0.02, 1.18], [1.06, 0.96, 1.18], 0.04, gold),

    // Monumental scalloped giant-clam canopy sheltering the throne!
    ...shellCanopy,
    // Gilded crown collar cradling the luminous pearl seamlessly atop the shell crest
    ...cylinder(cx, cy - 0.14, 1.38, 1.44, 0.12, 0.085, 10, gold),
    ...ellipsoid([cx, cy - 0.14, 1.48], [0.105, 0.105, 0.105], pearl, 10),

    // Gilded sea-throne facing forward (+y) on the raised dais
    ...box([cx - 0.2, cy - 0.2, 0.34], [cx + 0.2, cy + 0.16, 0.54], goldDeep),
    ...box([cx - 0.17, cy - 0.16, 0.54], [cx + 0.17, cy + 0.14, 0.59], coral),
    // High fan-shaped golden throne backrest with glowing turquoise orichalcum gem
    ...box([cx - 0.22, cy - 0.24, 0.52], [cx + 0.22, cy - 0.15, 0.96], gold),
    ...ellipsoid([cx, cy - 0.19, 0.98], [0.23, 0.055, 0.14], gold, 10),
    ...ellipsoid([cx, cy - 0.14, 0.84], [0.09, 0.04, 0.12], orichalcum, 8),
    // Curved golden armrests
    ...[-1, 1].flatMap((s) => [
      ...line(
        [
          [cx + s * 0.2, cy - 0.16, 0.72],
          [cx + s * 0.22, cy + 0.04, 0.7],
          [cx + s * 0.22, cy + 0.16, 0.62],
          [cx + s * 0.2, cy + 0.16, 0.36],
        ],
        0.05,
        gold,
      ),
      ...ellipsoid([cx + s * 0.22, cy + 0.16, 0.65], [0.045, 0.045, 0.045], pearl, 7),
    ]),
    // Branching coral clusters framing the shallow turquoise pool
    ...coralSprig(-0.24, 0.54, 0.18, 0.42, 0.16, 2.6, coral, seafoam),
    ...coralSprig(1.24, 0.54, 0.18, 0.4, 0.15, 0.5, coralOrange, pearl),
  ];
}

// ============================================================================
// 2511 — Sunken Amphora & Ruins (1x1, height 1 -> physical maxZ ~ 0.33)
// Bounds: x in [-0.45, 0.45], y in [-0.45, 0.45], z in [0, 0.33]
// ============================================================================
function amphoraRuins(): Mesh {
  return [
    // Low sunken seabed sand & broken marble slab mound
    ...ellipsoid([0, 0, 0.04], [0.43, 0.39, 0.04], deepStone, 12),
    ...box([-0.34, -0.28, 0.02], [0.22, 0.16, 0.075], marble),
    ...box([-0.08, -0.36, 0.015], [0.36, 0.06, 0.065], foamStone),
    // Upright half-buried broken fluted marble column drum
    ...flutedColumn(-0.18, -0.1, 0.04, 0.24, 0.115, { broken: true, flutes: 8 }),
    // Fallen broken column drum resting sideways
    ...translateMesh(
      rotateZ(
        rotateY(cylinder(0, 0, -0.13, 0.13, 0.085, 0.085, 10, seaMarble), Math.PI / 2, 0, 0),
        0.55,
        0,
        0,
      ),
      0.16,
      -0.2,
      0.115,
    ),
    // Upright slightly leaning terracotta amphora tucked beside the column
    ...translateMesh(rotateX(amphora(0.62), 0.16, 0, 0), -0.02, 0.16, 0.045),
    // Half-buried tilted terracotta amphora lying in the ruins
    ...translateMesh(rotateZ(rotateY(amphora(0.56), 1.18, 0, 0), -0.65, 0, 0), 0.14, 0.16, 0.12),
    // Glowing star-coral & sea-anemone cluster blooming on the ruins!
    ...coralSprig(-0.26, 0.22, 0.05, 0.24, 0.11, 1.1, coral, orichalcum),
    ...coralSprig(0.28, -0.02, 0.05, 0.2, 0.095, -0.4, coralOrange, pearl),
    // Tiny glowing cyan relic crystal & kelp sprig peeking out of rubble
    ...crystalShard([-0.34, -0.04, 0.04], [-0.4, 0.02, 0.24], 0.042, crystal, orichalcum),
    ...leaf([0.04, -0.28, 0.05], [0.1, -0.34, 0.17], [0.16, -0.36, 0.25], 0.045, kelp, kelpLight),
    ...ellipsoid([0.04, 0.02, 0.085], [0.045, 0.045, 0.025], gold, 6),
  ];
}

export const ATLANTIS_MODELS: Readonly<Record<string, () => Mesh>> = {
  'atlantis-small': crystalSpire,
  'atlantis-large': sunkenTemple,
  'atlantis-wall': seaMarbleWall,
  'atlantis-roof': aquaDomeRoof,
  'atlantis-arch': seaGate,
  'atlantis-fountain': poseidonFountain,
  'atlantis-colonnade': sunkenColonnade,
  'atlantis-kraken-arch': krakenArch,
  'atlantis-lantern': pearlLantern,
  'atlantis-obelisk': tridentObelisk,
  'atlantis-throne': coralThronePavilion,
  'atlantis-ruins': amphoraRuins,
};
