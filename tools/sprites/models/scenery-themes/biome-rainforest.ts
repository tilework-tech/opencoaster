import { beam, box, cylinder, loft, material, polygon, quad, rotateY, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp, worldRamp } from '../../palette';
import { ellipsoid, glow, line, paint, turn } from './landmark-mesh';
import { flower, leaf } from './park-mesh';

// --- Procedural rainforest surface shaders ---

function kapokBarkMaterial(): Material {
  const bark = ramp('wood');
  const barkShades = worldRamp(bark);
  const mossShades = worldRamp(ramp('green'));
  return material(bark, {
    finish: 'wood',
    shader: ([x, y, z], level) => {
      const angle = Math.atan2(y, x);
      const ridge = Math.sin(angle * 7 + z * 2.4);
      const grain = hash2(Math.floor((x + y) * 26), Math.floor(z * 28), 31);
      const mossPatch = hash2(Math.floor(x * 14), Math.floor(y * 14 + z * 11), 67);
      if (z < 0.62 && mossPatch > 0.72) {
        const idx = Math.max(0, Math.min(mossShades.length - 1, Math.round(level * 1.7)));
        return mossShades[idx]!;
      }
      const furrow = ridge > 0.38 ? 1.4 : ridge < -0.38 ? -1.8 : 0;
      const idx = Math.round(level * 2 - 1 + furrow + (grain - 0.5) * 1.6);
      return barkShades[Math.max(0, Math.min(barkShades.length - 1, idx))]!;
    },
  });
}

function bambooCulmMaterial(golden = false): Material {
  const base = ramp(golden ? 'grass' : 'green');
  const shades = worldRamp(base);
  const nodeShades = worldRamp(ramp('timber'));
  return material(base, {
    finish: 'wood',
    shader: ([x, y, z], level) => {
      const seg = (z * 6.4) % 1;
      if (seg < 0.09) {
        const idx = Math.max(0, Math.min(nodeShades.length - 1, Math.round(level * 1.8 + 1)));
        return nodeShades[idx]!;
      }
      if (seg < 0.16) {
        const idx = Math.max(0, Math.min(shades.length - 1, Math.round(level * 1.3 - 1.5)));
        return shades[idx]!;
      }
      const stripe = hash2(Math.floor((x - y) * 32), Math.floor(z * 6.4), 23);
      const idx = Math.round(level * 2 - 0.6 + (stripe - 0.5) * 1.5 + (golden ? 0.8 : 0));
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

function mossyBasaltMaterial(): Material {
  const rock = ramp('animal-slate');
  const rockShades = worldRamp(rock);
  const mossShades = worldRamp(ramp('green'));
  return material(rock, {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const n = hash2(Math.floor(x * 16 + 20), Math.floor(y * 16 + z * 18), 53);
      const strata = Math.sin(z * 11 + x * 4) * 0.9;
      if (level >= 3 && n > 0.62) {
        const idx = Math.max(0, Math.min(mossShades.length - 1, Math.round(level * 1.6 + 0.5)));
        return mossShades[idx]!;
      }
      const idx = Math.round(level * 1.8 - 1 + strata + (n - 0.5) * 1.8);
      return rockShades[Math.max(0, Math.min(rockShades.length - 1, idx))]!;
    },
  });
}

function carvedRuinStoneMaterial(): Material {
  const base = ramp('stone');
  const stoneShades = worldRamp(base);
  const mossShades = worldRamp(ramp('grass'));
  return material(base, {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const course = (z * 6.8) % 1;
      const mortar = course < 0.08 ? -2.2 : 0;
      const lichen = hash2(Math.floor(x * 13 + 9), Math.floor(y * 13 + z * 12), 89);
      if (lichen > 0.77) {
        const idx = Math.max(0, Math.min(mossShades.length - 1, Math.round(level * 1.45)));
        return mossShades[idx]!;
      }
      const grain = (hash2(Math.floor(x * 26), Math.floor(z * 24), 17) - 0.5) * 1.5;
      const idx = Math.round(level * 1.9 - 0.8 + mortar + grain);
      return stoneShades[Math.max(0, Math.min(stoneShades.length - 1, idx))]!;
    },
  });
}

function waterfallRibbonMaterial(): Material {
  const base = ramp('signal');
  const waterShades = worldRamp(base);
  const foamShades = worldRamp(ramp('foam'));
  return material(base, {
    fixedLevel: 3,
    shader: ([x, y, z], level) => {
      const streak = hash2(Math.floor(y * 28 + x * 12), Math.floor(z * 11), 43);
      const mist = Math.sin(z * 20 + y * 14);
      if (streak > 0.74 || mist > 0.82) {
        const idx = Math.max(0, Math.min(foamShades.length - 1, Math.round(level * 1.6 + 2)));
        return foamShades[idx]!;
      }
      const idx = Math.max(0, Math.min(waterShades.length - 1, Math.round(5 + streak * 3)));
      return waterShades[idx]!;
    },
  });
}

function goldenThatchMaterial(): Material {
  const base = ramp('animal-gold');
  const shades = worldRamp(base);
  const reedShades = worldRamp(ramp('timber'));
  return material(base, {
    finish: 'wood',
    shader: ([x, y, z], level) => {
      const rib = Math.sin((x + y * 0.25) * 44);
      const layer = (z * 9.5) % 1;
      const noise = hash2(Math.floor(x * 28), Math.floor(y * 24 + z * 22), 71);
      if (layer < 0.14) {
        const idx = Math.max(0, Math.min(reedShades.length - 1, Math.round(level * 1.3 - 1.5)));
        return reedShades[idx]!;
      }
      const idx = Math.round(level * 1.95 - 0.5 + rib * 0.85 + (noise - 0.5) * 1.5);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

// --- Shared Rainforest palette materials ---

const KAPOK_BARK = kapokBarkMaterial();
const BAMBOO_JADE = bambooCulmMaterial(false);
const BAMBOO_GOLD = bambooCulmMaterial(true);
const MOSSY_BASALT = mossyBasaltMaterial();
const RUIN_STONE = carvedRuinStoneMaterial();
const WATERFALL = waterfallRibbonMaterial();
const THATCH = goldenThatchMaterial();

const SOIL = { ...paint('dirt', -1), finish: 'masonry' } as const;
const WOOD = { ...paint('wood', 0), finish: 'wood' } as const;
const DARK_WOOD = { ...paint('wood', -1), finish: 'wood' } as const;
const CHESTNUT = { ...paint('animal-chestnut', 0), finish: 'wood' } as const;
const TIMBER = { ...paint('timber', 0), finish: 'wood' } as const;
const PALE_TIMBER = { ...paint('timber', 1), finish: 'wood' } as const;
const ROPE = paint('animal-ivory', -1);
const IVORY = paint('animal-ivory', 1);
const DARK_STONE = { ...paint('animal-slate', -1), finish: 'masonry' } as const;
const MOSS_STONE = { ...paint('stone', -1), finish: 'masonry' } as const;
const GLOOM = paint('gloom');

const DEEP_LEAF = paint('green', -2);
const LEAF = paint('green', 0);
const BRIGHT_LEAF = paint('grass', 0);
const SUNLIT_LEAF = paint('grass', 1);
const TEAL_LEAF = paint('signal', -2);

const TURQUOISE = paint('signal', 0);
const BRIGHT_TURQUOISE = paint('signal', 1);
const FOAM = paint('foam', 1);
const WHITE_SPRAY = paint('white', 1);

const ORCHID_MAGENTA = paint('pink', 1);
const ORCHID_PLUM = paint('purple', 0);
const ORCHID_GOLD = glow('yellow');
const BANANA_GOLD = paint('yellow', 0);
const BANANA_RIPE = paint('animal-gold', 1);
const BANANA_BUD = paint('pink', -2);

const BOP_ORANGE = paint('orange', 1);
const BOP_FIRE = glow('orange');
const BOP_COBALT = paint('blue', 1);
const BOP_BRACT = paint('red', -1);

const TOTEM_RED = paint('red', 0);
const TOTEM_ORANGE = paint('orange', 0);
const TOTEM_GOLD = paint('yellow', 0);
const TOTEM_JADE = paint('signal', -1);
const AMBER_GLOW = glow('yellow');
const FLAME_ORANGE = glow('orange');
const FLAME_CORE = glow('yellow');

// --- Organic sculpting helpers ---

interface TubeStation {
  at: Vec3;
  radius: number;
}

function tube(stations: readonly TubeStation[], segments: number, mat: Material): Mesh {
  const ring = (st: TubeStation): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return [st.at[0] + Math.cos(a) * st.radius, st.at[1] + Math.sin(a) * st.radius, st.at[2]];
    });
  const out: Mesh = [];
  for (let k = 0; k + 1 < stations.length; k++) {
    const low = ring(stations[k]!);
    const high = ring(stations[k + 1]!);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([low[i]!, low[j]!, high[j]!, high[i]!], mat));
    }
  }
  return out;
}

/** Organic bumpy canopy/moss/boulder mound with varied faceted rings. */
function organicMound(
  at: Vec3,
  radius: Vec3,
  seed: number,
  skirt: Material,
  crown: Material,
  segments = 8,
): Mesh {
  const [x, y, z] = at;
  const [rx, ry, rz] = radius;
  const ring = (width: number, level: number, twist: number): Vec3[] =>
    Array.from({ length: segments }, (_, i): Vec3 => {
      const a = (i / segments) * Math.PI * 2 + twist;
      const rough = 0.8 + hash2(i, seed, 19) * 0.26;
      return [
        x + Math.cos(a) * rx * width * rough,
        y + Math.sin(a) * ry * width * rough,
        z + rz * (level + hash2(i, seed, 7) * 0.12),
      ];
    });
  const low = ring(0.76, 0, 0);
  const mid = ring(1.0, 0.44, 0.22);
  const top = ring(0.64, 0.86, 0.44);
  const apex: Vec3 = [x, y, z + rz];
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(
      ...quad([low[i]!, low[j]!, mid[j]!, mid[i]!], skirt),
      ...quad([mid[i]!, mid[j]!, top[j]!, top[i]!], i % 3 === 0 ? crown : skirt),
      ...polygon([top[i]!, top[j]!, apex], crown),
    );
  }
  return out;
}

/** Broad curved V-folded tropical leaf/frond with central midrib. */
function archedFrond(
  origin: Vec3,
  heading: number,
  length: number,
  rise: number,
  droop: number,
  maxWidth: number,
  upperMat: Material,
  lowerMat: Material,
  midribMat: Material,
  steps = 6,
  notched = false,
): Mesh {
  const alongX = Math.cos(heading);
  const alongY = Math.sin(heading);
  const acrossX = -alongY;
  const acrossY = alongX;
  const spine = (s: number): Vec3 => [
    origin[0] + alongX * length * s,
    origin[1] + alongY * length * s,
    origin[2] + rise * Math.sin(Math.PI * s * 0.82) - droop * s * s,
  ];
  const widthAt = (s: number): number => {
    const env = Math.sin(Math.PI * Math.min(1, s * 1.02)) ** 0.56;
    const lobe = notched ? 0.76 + 0.24 * Math.abs(Math.sin(s * Math.PI * 5)) : 1;
    return maxWidth * env * lobe;
  };
  const out: Mesh = [];
  for (let k = 0; k < steps; k++) {
    const s0 = k / steps;
    const s1 = (k + 1) / steps;
    const p0 = spine(s0);
    const p1 = spine(s1);
    const w0 = widthAt(s0);
    const w1 = widthAt(s1);
    const fold0 = w0 * 0.36;
    const fold1 = w1 * 0.36;
    const r0: Vec3 = [p0[0], p0[1], p0[2] + 0.012 * (1 - s0 * 0.5)];
    const r1: Vec3 = [p1[0], p1[1], p1[2] + 0.012 * (1 - s1 * 0.5)];
    const l0: Vec3 = [p0[0] + acrossX * w0, p0[1] + acrossY * w0, p0[2] - fold0];
    const l1: Vec3 = [p1[0] + acrossX * w1, p1[1] + acrossY * w1, p1[2] - fold1];
    const rt0: Vec3 = [p0[0] - acrossX * w0, p0[1] - acrossY * w0, p0[2] - fold0];
    const rt1: Vec3 = [p1[0] - acrossX * w1, p1[1] - acrossY * w1, p1[2] - fold1];
    out.push(...quad([r0, r1, l1, l0], upperMat), ...quad([r0, rt0, rt1, r1], lowerMat));
    if (k < steps - 1) out.push(...beam(p0, p1, 0.014 * (1 - s0 * 0.45), midribMat));
  }
  const pen = spine((steps - 0.3) / steps);
  const tip = spine(1.05);
  const tw = maxWidth * 0.2;
  out.push(
    ...polygon(
      [
        [pen[0] + acrossX * tw, pen[1] + acrossY * tw, pen[2] - 0.01],
        tip,
        [pen[0] - acrossX * tw, pen[1] - acrossY * tw, pen[2] - 0.01],
      ],
      upperMat,
    ),
  );
  return out;
}

/** Small lush rainforest fern rosette used as base/ledge dressing. */
function miniFern(cx: number, cy: number, z: number, radius: number, seed: number): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + seed;
    const r = radius * (i % 2 === 0 ? 1 : 0.78);
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    out.push(
      ...leaf(
        [cx, cy, z],
        [cx + dx * 0.54, cy + dy * 0.54, z + r * 0.42],
        [cx + dx, cy + dy, z + r * 0.06],
        r * 0.26,
        LEAF,
        BRIGHT_LEAF,
      ),
    );
  }
  return out;
}

// =============================================================================
// 1. 10020 Kapok Canopy Tree (height: 4, max z <= 1.62)
// =============================================================================
function kapokCanopyTree(): Mesh {
  const out: Mesh = [
    // Mossy humus mound anchoring the giant root flare
    ...cylinder(0, 0, 0, 0.05, 0.38, 0.28, 10, SOIL, { capBottom: true }),
    ...organicMound([-0.14, 0.16, 0.02], [0.16, 0.13, 0.08], 101, DEEP_LEAF, LEAF, 6),
    ...organicMound([0.16, -0.14, 0.02], [0.15, 0.12, 0.07], 102, LEAF, BRIGHT_LEAF, 6),
  ];

  // Massive flared plank buttress roots (6 sweeping radial fins)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6 + 0.18;
    const reach = 0.34 + (i % 2) * 0.08;
    const topZ = 0.46 + (i % 3) * 0.06;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const px = -sy * 0.026;
    const py = cx * 0.026;
    const innerTop: Vec3 = [cx * 0.08, sy * 0.08, topZ];
    const midCurve: Vec3 = [cx * (reach * 0.54), sy * (reach * 0.54), topZ * 0.34];
    const outerTip: Vec3 = [cx * reach, sy * reach, 0.02];
    const innerBase: Vec3 = [cx * 0.08, sy * 0.08, 0];
    const leftSec: Vec3[] = [
      [innerBase[0] + px, innerBase[1] + py, 0],
      [outerTip[0] + px * 0.6, outerTip[1] + py * 0.6, 0.02],
      [midCurve[0] + px * 0.8, midCurve[1] + py * 0.8, midCurve[2]],
      [innerTop[0] + px, innerTop[1] + py, topZ],
    ];
    const rightSec: Vec3[] = [
      [innerBase[0] - px, innerBase[1] - py, 0],
      [outerTip[0] - px * 0.6, outerTip[1] - py * 0.6, 0.02],
      [midCurve[0] - px * 0.8, midCurve[1] - py * 0.8, midCurve[2]],
      [innerTop[0] - px, innerTop[1] - py, topZ],
    ];
    out.push(
      ...polygon(leftSec, KAPOK_BARK),
      ...polygon([...rightSec].reverse(), DARK_WOOD),
      ...loft(leftSec, rightSec, KAPOK_BARK),
    );
  }

  // Gnarled slightly sinuous kapok trunk rising to the emergent fork
  const trunkStations: TubeStation[] = [
    { at: [0, 0, 0.02], radius: 0.155 },
    { at: [0.015, -0.01, 0.24], radius: 0.132 },
    { at: [0.028, 0.01, 0.5], radius: 0.116 },
    { at: [0.01, 0.025, 0.76], radius: 0.104 },
    { at: [-0.01, 0.01, 1.02], radius: 0.095 },
    { at: [0, 0, 1.18], radius: 0.075 },
  ];
  out.push(...tube(trunkStations, 10, KAPOK_BARK));

  // Spreading gnarled upper boughs supporting the wide umbrella crown
  const boughs: ReadonlyArray<readonly [Vec3, Vec3, Vec3]> = [
    [
      [-0.01, 0.01, 0.94],
      [-0.19, -0.14, 1.12],
      [-0.31, -0.21, 1.24],
    ],
    [
      [0.01, 0.01, 0.96],
      [0.19, -0.15, 1.14],
      [0.31, -0.22, 1.26],
    ],
    [
      [-0.01, 0.02, 0.98],
      [-0.18, 0.19, 1.16],
      [-0.29, 0.27, 1.29],
    ],
    [
      [0.01, 0.02, 1.0],
      [0.2, 0.17, 1.17],
      [0.31, 0.24, 1.28],
    ],
    [
      [0, 0.01, 1.08],
      [0.04, -0.02, 1.28],
      [0.02, 0.03, 1.4],
    ],
  ];
  for (const [p0, p1, p2] of boughs) {
    out.push(...beam(p0, p1, 0.068, KAPOK_BARK), ...beam(p1, p2, 0.046, WOOD));
  }

  // Epiphytic orchid clump tucked into the trunk fork
  out.push(
    ...miniFern(0.08, 0.06, 0.88, 0.11, 0.4),
    ...flower(0.11, 0.08, 0.96, 0.038, ORCHID_MAGENTA, ORCHID_GOLD),
  );

  // Hanging jungle liana vines draping from the outer boughs with trailing vine leaves
  const vines: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.27, -0.19, 1.16, 0.42],
    [0.26, -0.18, 1.18, 0.48],
    [-0.25, 0.22, 1.2, 0.52],
    [0.27, 0.18, 1.18, 0.45],
    [0.06, -0.27, 1.14, 0.58],
    [-0.08, 0.28, 1.16, 0.55],
  ];
  for (const [idx, [vx, vy, zTop, zBot]] of vines.entries()) {
    const midZ = (zTop + zBot) * 0.52;
    const sway = idx % 2 === 0 ? 0.03 : -0.03;
    const pts: Vec3[] = [
      [vx, vy, zTop],
      [vx + sway, vy - sway * 0.7, (zTop + midZ) * 0.5],
      [vx - sway * 0.6, vy + sway, midZ],
      [vx + sway * 0.5, vy + sway * 0.4, zBot],
    ];
    out.push(...line(pts, 0.016, DEEP_LEAF));
    for (let k = 1; k < pts.length; k++) {
      const p = pts[k]!;
      const side = (k + idx) % 2 === 0 ? 1 : -1;
      out.push(
        ...leaf(
          p,
          [p[0] + side * 0.035, p[1] + 0.02, p[2] - 0.01],
          [p[0] + side * 0.065, p[1] + 0.03, p[2] - 0.04],
          0.022,
          LEAF,
          BRIGHT_LEAF,
        ),
      );
    }
  }

  // Multi-tiered lush emerald umbrella canopy (stays within [-0.48, 0.48], max z ≈ 1.56)
  const lowerCanopy: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-0.24, -0.19, 1.13, 0.24, 0.18],
    [0.24, -0.18, 1.15, 0.24, 0.18],
    [-0.23, 0.2, 1.16, 0.24, 0.18],
    [0.23, 0.19, 1.15, 0.24, 0.18],
    [0.01, -0.24, 1.14, 0.23, 0.17],
    [-0.01, 0.24, 1.16, 0.23, 0.17],
  ];
  for (const [i, [cx, cy, cz, r, h]] of lowerCanopy.entries()) {
    out.push(...organicMound([cx, cy, cz], [r, r * 0.92, h], 110 + i, DEEP_LEAF, LEAF, 7));
  }

  const upperCanopy: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-0.17, -0.11, 1.28, 0.22, 0.18],
    [0.18, -0.1, 1.29, 0.22, 0.18],
    [-0.15, 0.14, 1.3, 0.22, 0.18],
    [0.16, 0.13, 1.29, 0.21, 0.18],
    [0.0, 0.0, 1.34, 0.26, 0.21],
  ];
  for (const [i, [cx, cy, cz, r, h]] of upperCanopy.entries()) {
    out.push(
      ...organicMound(
        [cx, cy, cz],
        [r, r * 0.9, h],
        130 + i,
        LEAF,
        i === 4 ? SUNLIT_LEAF : BRIGHT_LEAF,
        8,
      ),
    );
  }

  // Sunlit emergent crown cap (peak ~1.57)
  out.push(
    ...organicMound([-0.05, 0.03, 1.44], [0.16, 0.14, 0.12], 145, BRIGHT_LEAF, SUNLIT_LEAF, 7),
    ...organicMound([0.08, -0.04, 1.43], [0.14, 0.13, 0.11], 146, BRIGHT_LEAF, SUNLIT_LEAF, 7),
  );

  // Understory ferns tucked between the buttress roots
  out.push(...miniFern(-0.22, 0.24, 0.02, 0.15, 0.7), ...miniFern(0.24, 0.2, 0.02, 0.14, 2.1));

  return out;
}

// =============================================================================
// 2. 10021 Banana Palm Grove (height: 3, max z <= 1.21)
// =============================================================================
function bananaPalmGrove(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.045, 0.36, 0.27, 10, SOIL, { capBottom: true }),
    ...organicMound([0, 0, 0.02], [0.28, 0.25, 0.06], 201, SOIL, DEEP_LEAF, 7),
  ];

  const stems: ReadonlyArray<{
    bx: number;
    by: number;
    leanX: number;
    leanY: number;
    h: number;
    r0: number;
    fronds: number;
    hasBunch: boolean;
    bunchAngle: number;
  }> = [
    {
      bx: -0.08,
      by: -0.05,
      leanX: -0.07,
      leanY: -0.06,
      h: 0.84,
      r0: 0.085,
      fronds: 6,
      hasBunch: true,
      bunchAngle: 0.65,
    },
    {
      bx: 0.11,
      by: 0.04,
      leanX: 0.08,
      leanY: 0.05,
      h: 0.68,
      r0: 0.074,
      fronds: 5,
      hasBunch: true,
      bunchAngle: -1.1,
    },
    {
      bx: -0.03,
      by: 0.13,
      leanX: -0.04,
      leanY: 0.07,
      h: 0.52,
      r0: 0.062,
      fronds: 5,
      hasBunch: false,
      bunchAngle: 0,
    },
  ];

  for (const [sIdx, s] of stems.entries()) {
    const stations: TubeStation[] = Array.from({ length: 8 }, (_, k) => {
      const t = k / 7;
      const bend = t * t;
      return {
        at: [s.bx + s.leanX * bend, s.by + s.leanY * bend, 0.03 + s.h * t],
        radius: s.r0 * (1 - 0.34 * t) + (k % 2 === 0 ? 0.004 : -0.002),
      };
    });
    out.push(...tube(stations, 8, sIdx === 0 ? BAMBOO_JADE : LEAF));
    // Fibrous dark leaf-sheath collars along the banana pseudostem
    for (const k of [2, 4, 6]) {
      const st = stations[k]!;
      out.push(
        ...cylinder(
          st.at[0],
          st.at[1],
          st.at[2] - 0.015,
          st.at[2] + 0.018,
          st.radius * 1.09,
          st.radius * 1.03,
          8,
          WOOD,
        ),
      );
    }

    const crown: Vec3 = [s.bx + s.leanX, s.by + s.leanY, 0.03 + s.h];

    // Broad, sweeping, paddle-shaped banana fronds
    for (let f = 0; f < s.fronds; f++) {
      const heading = (f / s.fronds) * Math.PI * 2 + sIdx * 0.55;
      const upper = f % 2 === 0;
      const len = upper ? 0.29 + (sIdx === 0 ? 0.03 : 0) : 0.31;
      const rise = upper ? 0.28 : 0.18;
      const droop = upper ? 0.14 : 0.25;
      out.push(
        ...archedFrond(
          [crown[0], crown[1], crown[2] - (upper ? 0.01 : 0.05)],
          heading,
          len,
          rise,
          droop,
          0.092,
          upper ? SUNLIT_LEAF : BRIGHT_LEAF,
          upper ? BRIGHT_LEAF : LEAF,
          PALE_TIMBER,
          6,
          true,
        ),
      );
    }

    // Upright furled central cigar leaf shoot
    out.push(
      ...beam(
        [crown[0], crown[1], crown[2]],
        [crown[0] + s.leanX * 0.25, crown[1] + s.leanY * 0.25, crown[2] + 0.24],
        0.024,
        SUNLIT_LEAF,
      ),
    );

    // Hanging golden banana bunch with tiered hands and burgundy blossom heart
    if (s.hasBunch) {
      const dx = Math.cos(s.bunchAngle);
      const dy = Math.sin(s.bunchAngle);
      const stalkPts: Vec3[] = [
        [crown[0], crown[1], crown[2] - 0.02],
        [crown[0] + dx * 0.11, crown[1] + dy * 0.11, crown[2] - 0.06],
        [crown[0] + dx * 0.14, crown[1] + dy * 0.14, crown[2] - 0.28],
      ];
      out.push(...line(stalkPts, 0.02, WOOD));
      const bx = crown[0] + dx * 0.14;
      const by = crown[1] + dy * 0.14;
      // 3 stacked hands of plump golden bananas
      for (let tier = 0; tier < 3; tier++) {
        const tz = crown[2] - 0.11 - tier * 0.055;
        const r = 0.048 - tier * 0.006;
        for (let b = 0; b < 5; b++) {
          const ba = (b / 5) * Math.PI * 2 + tier * 0.4;
          out.push(
            ...ellipsoid(
              [bx + Math.cos(ba) * r, by + Math.sin(ba) * r, tz],
              [0.024, 0.024, 0.042],
              b % 2 === 0 ? BANANA_GOLD : BANANA_RIPE,
              6,
            ),
          );
        }
      }
      // Deep maroon banana blossom heart at bottom tip
      out.push(...ellipsoid([bx, by, crown[2] - 0.3], [0.026, 0.026, 0.042], BANANA_BUD, 7));
    }
  }

  // Small young sucker sprout + base ferns
  out.push(...miniFern(0.18, -0.2, 0.02, 0.16, 1.1), ...miniFern(-0.22, 0.18, 0.02, 0.15, 2.7));
  return out;
}

// =============================================================================
// 3. 10022 Bamboo Clump (height: 3, max z <= 1.21)
// =============================================================================
function bambooClump(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.048, 0.35, 0.28, 10, SOIL, { capBottom: true }),
    ...organicMound([0, 0, 0.015], [0.3, 0.27, 0.055], 301, DEEP_LEAF, LEAF, 7),
  ];

  const culms: ReadonlyArray<readonly [number, number, number, number, number, boolean]> = [
    // [x, y, leanX, leanY, height, golden]
    [0.0, 0.0, 0.02, -0.02, 1.12, false],
    [-0.12, -0.07, -0.08, -0.05, 1.04, false],
    [0.11, -0.08, 0.09, -0.06, 0.98, true],
    [-0.09, 0.11, -0.07, 0.08, 1.07, false],
    [0.12, 0.1, 0.08, 0.07, 0.94, false],
    [-0.19, 0.02, -0.1, 0.01, 0.84, true],
    [0.2, 0.01, 0.11, 0.02, 0.87, false],
    [0.01, -0.19, 0.01, -0.09, 0.81, false],
    [-0.01, 0.19, -0.02, 0.09, 0.88, true],
    [-0.14, -0.16, -0.07, -0.07, 0.66, false],
    [0.15, -0.15, 0.07, -0.06, 0.62, true],
  ];

  for (const [idx, [cx, cy, lx, ly, h, golden]] of culms.entries()) {
    const mat = golden ? BAMBOO_GOLD : BAMBOO_JADE;
    const baseR = h > 0.95 ? 0.036 : 0.03;
    const steps = 7;
    const stations: TubeStation[] = Array.from({ length: steps }, (_, k) => {
      const t = k / (steps - 1);
      const bend = t * t;
      return {
        at: [cx + lx * bend, cy + ly * bend, 0.02 + h * t],
        radius: baseR * (1 - 0.32 * t),
      };
    });
    out.push(...tube(stations, 7, mat));

    // Crisp raised bamboo node rings along every culm
    const nodeCount = Math.max(3, Math.floor(h / 0.18));
    for (let n = 1; n <= nodeCount; n++) {
      const t = (n / (nodeCount + 0.4)) * 0.92;
      const bend = t * t;
      const nx = cx + lx * bend;
      const ny = cy + ly * bend;
      const nz = 0.02 + h * t;
      const nr = baseR * (1 - 0.32 * t) * 1.18;
      out.push(...cylinder(nx, ny, nz - 0.01, nz + 0.012, nr, nr * 0.96, 7, PALE_TIMBER));

      // Feathery lanceolate bamboo leaf sprays bursting from the upper nodes
      if (t > 0.56) {
        const sprays = t > 0.78 ? 4 : 2;
        for (let s = 0; s < sprays; s++) {
          const a = (s * Math.PI * 2) / sprays + idx * 0.9 + n * 0.7;
          const reach = 0.14 + (t > 0.78 ? 0.04 : 0);
          const dx = Math.cos(a) * reach;
          const dy = Math.sin(a) * reach;
          out.push(
            ...leaf(
              [nx, ny, nz],
              [nx + dx * 0.55, ny + dy * 0.55, nz + 0.045],
              [nx + dx, ny + dy, nz - 0.015],
              0.025,
              s % 2 === 0 ? BRIGHT_LEAF : LEAF,
              s % 2 === 0 ? SUNLIT_LEAF : BRIGHT_LEAF,
            ),
          );
        }
      }
    }

    // Top crown leaf tuft
    const top = stations[stations.length - 1]!.at;
    for (let s = 0; s < 4; s++) {
      const a = (s * Math.PI) / 2 + idx * 0.6;
      const dx = Math.cos(a) * 0.14;
      const dy = Math.sin(a) * 0.14;
      out.push(
        ...leaf(
          top,
          [top[0] + dx * 0.52, top[1] + dy * 0.52, top[2] + 0.055],
          [top[0] + dx, top[1] + dy, top[2] + 0.015],
          0.026,
          BRIGHT_LEAF,
          SUNLIT_LEAF,
        ),
      );
    }
  }

  // Young conical bamboo shoots poking through the humus at the clump perimeter
  for (const [sx, sy, sh] of [
    [0.24, 0.14, 0.16],
    [-0.23, -0.12, 0.14],
    [0.05, 0.25, 0.13],
  ] as const) {
    out.push(...cylinder(sx, sy, 0.02, 0.02 + sh, 0.036, 0.008, 6, TIMBER));
  }

  return out;
}

// =============================================================================
// 4. 10023 Giant Monstera & Orchids (height: 1, max z <= 0.405)
// =============================================================================
function monsteraOrchids(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.028, 0.27, 0.21, 10, SOIL, { capBottom: true }),
    ...organicMound([0, 0, 0.012], [0.24, 0.22, 0.055], 401, DEEP_LEAF, LEAF, 7),
  ];

  // Broad, glossy, deeply lobed (fenestrated) tropical monstera leaves on arched petioles
  const leaves: ReadonlyArray<readonly [number, number, number, number, number]> = [
    // [heading, stemLen, leafLen, leafZ, width]
    [0.15, 0.12, 0.3, 0.19, 0.145],
    [0.95, 0.11, 0.28, 0.23, 0.135],
    [1.75, 0.12, 0.31, 0.18, 0.145],
    [2.52, 0.11, 0.29, 0.25, 0.135],
    [3.3, 0.12, 0.3, 0.2, 0.14],
    [4.12, 0.1, 0.27, 0.26, 0.13],
    [4.95, 0.12, 0.29, 0.19, 0.138],
    [5.68, 0.1, 0.26, 0.27, 0.125],
  ];

  for (const [i, [a, stemLen, leafLen, lz, w]] of leaves.entries()) {
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const stemBase: Vec3 = [cx * 0.04, sy * 0.04, 0.03];
    const stemTop: Vec3 = [cx * stemLen, sy * stemLen, lz];
    out.push(...beam(stemBase, stemTop, 0.018, LEAF));

    // Build broad notched/lobed monstera blade using 3 paired finger-lobes + central heart tip
    const upMat = i % 2 === 0 ? LEAF : BRIGHT_LEAF;
    const dnMat = i % 2 === 0 ? DEEP_LEAF : LEAF;
    out.push(
      ...archedFrond(stemTop, a, leafLen, 0.06, 0.11, w, upMat, dnMat, BRIGHT_LEAF, 5, true),
    );
    // Sculpted side fenestration finger-tips flaring off the main leaf
    for (const side of [-1, 1]) {
      const lobeAngle = a + side * 0.56;
      const root: Vec3 = [
        stemTop[0] + cx * (leafLen * 0.34),
        stemTop[1] + sy * (leafLen * 0.34),
        stemTop[2] + 0.015,
      ];
      out.push(
        ...leaf(
          root,
          [
            root[0] + Math.cos(lobeAngle) * (w * 0.72),
            root[1] + Math.sin(lobeAngle) * (w * 0.72),
            root[2] - 0.01,
          ],
          [
            root[0] + Math.cos(lobeAngle) * (w * 1.15),
            root[1] + Math.sin(lobeAngle) * (w * 1.15),
            root[2] - 0.055,
          ],
          0.034,
          upMat,
          dnMat,
        ),
      );
    }
  }

  // 3 graceful arching tropical orchid flower spikes topped with magenta & golden blooms (max z ≈ 0.39)
  const spikes: ReadonlyArray<{
    pts: readonly Vec3[];
    blooms: readonly (readonly [Vec3, number, boolean])[];
  }> = [
    {
      pts: [
        [-0.04, -0.02, 0.05],
        [-0.09, -0.07, 0.25],
        [-0.17, -0.14, 0.35],
        [-0.24, -0.2, 0.31],
      ],
      blooms: [
        [[-0.14, -0.11, 0.36], 0.064, true],
        [[-0.22, -0.18, 0.33], 0.056, false],
      ],
    },
    {
      pts: [
        [0.05, 0.02, 0.05],
        [0.11, 0.07, 0.27],
        [0.18, 0.14, 0.36],
        [0.24, 0.2, 0.32],
      ],
      blooms: [
        [[0.15, 0.11, 0.365], 0.066, true],
        [[0.23, 0.19, 0.33], 0.054, true],
      ],
    },
    {
      pts: [
        [-0.02, 0.05, 0.05],
        [0.02, -0.08, 0.24],
        [0.06, -0.17, 0.35],
      ],
      blooms: [
        [[0.05, -0.15, 0.355], 0.06, false],
        [[-0.02, 0.14, 0.32], 0.054, true],
      ],
    },
  ];

  for (const sp of spikes) {
    out.push(...line(sp.pts, 0.015, BRIGHT_LEAF));
    for (const [pos, sz, magenta] of sp.blooms) {
      out.push(
        ...flower(pos[0], pos[1], pos[2], sz, magenta ? ORCHID_MAGENTA : ORCHID_PLUM, ORCHID_GOLD),
        // Prominent golden orchid labellum lip
        ...ellipsoid(
          [pos[0], pos[1], pos[2] - 0.012],
          [sz * 0.34, sz * 0.34, 0.018],
          ORCHID_GOLD,
          6,
        ),
      );
    }
  }

  return out;
}

// =============================================================================
// 5. 10024 Bird of Paradise Cluster (height: 1, max z <= 0.405)
// =============================================================================
function birdOfParadise(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.028, 0.24, 0.18, 9, SOIL, { capBottom: true }),
    ...organicMound([0, 0, 0.012], [0.21, 0.19, 0.055], 501, DEEP_LEAF, LEAF, 7),
  ];

  // Two overlapping upright basal fans of broad paddle-shaped Strelitzia leaves
  const fanConfigs: ReadonlyArray<readonly [number, number, number]> = [
    [-0.06, -0.04, 0.35],
    [0.07, 0.05, 1.85],
  ];
  for (const [fIdx, [fx, fy, baseAngle]] of fanConfigs.entries()) {
    for (let i = -3; i <= 3; i++) {
      const a = baseAngle + i * 0.42;
      const spread = 0.25 + Math.abs(i) * 0.04;
      const rise = 0.26 - Math.abs(i) * 0.025;
      const droop = 0.045 + Math.abs(i) * 0.012;
      out.push(
        ...archedFrond(
          [fx, fy, 0.065],
          a,
          spread,
          rise,
          droop,
          0.068,
          (i + fIdx) % 2 === 0 ? TEAL_LEAF : LEAF,
          DEEP_LEAF,
          BRIGHT_LEAF,
          5,
        ),
      );
    }
  }

  // Sculpted fiery-orange & cobalt-blue crane-shaped Bird of Paradise blooms (max z ≈ 0.395)
  const cranes: ReadonlyArray<readonly [number, number, number, number]> = [
    // [x, y, zTop, heading]
    [-0.05, -0.04, 0.33, 0.45],
    [0.12, -0.09, 0.31, -0.55],
    [-0.14, 0.1, 0.3, 2.35],
    [0.08, 0.14, 0.32, 1.25],
    [0.01, 0.02, 0.34, -2.2],
  ];

  for (const [bx, by, bz, heading] of cranes) {
    const dx = Math.cos(heading);
    const dy = Math.sin(heading);
    const px = -dy;
    const py = dx;
    // Tall slender upright stem
    out.push(...beam([bx * 0.45, by * 0.45, 0.04], [bx, by, bz - 0.02], 0.016, BRIGHT_LEAF));
    // Horizontal canoe-shaped green/crimson spathe bract
    const bractBack: Vec3 = [bx - dx * 0.03, by - dy * 0.03, bz - 0.01];
    const bractTip: Vec3 = [bx + dx * 0.11, by + dy * 0.11, bz + 0.005];
    out.push(
      ...beam(bractBack, bractTip, 0.026, BOP_BRACT, 0.02),
      ...beam(bractBack, [bx + dx * 0.07, by + dy * 0.07, bz - 0.015], 0.022, DEEP_LEAF),
    );
    // 3 upright spiky fiery-orange crest petals sweeping upward like crane plumage
    for (let p = 0; p < 3; p++) {
      const shift = (p - 1) * 0.022;
      const root: Vec3 = [bx + dx * (0.015 + p * 0.018), by + dy * (0.015 + p * 0.018), bz];
      const tip: Vec3 = [
        root[0] - dx * (0.035 - p * 0.012) + px * shift,
        root[1] - dy * (0.035 - p * 0.012) + py * shift,
        bz + 0.056 - p * 0.006,
      ];
      const mid: Vec3 = [
        (root[0] + tip[0]) * 0.5,
        (root[1] + tip[1]) * 0.5,
        (root[2] + tip[2]) * 0.52,
      ];
      out.push(...leaf(root, mid, tip, 0.018, p === 1 ? BOP_FIRE : BOP_ORANGE, BOP_ORANGE));
    }
    // Crisp pointed cobalt-blue tongue petal jutting forward
    const tongueRoot: Vec3 = [bx + dx * 0.04, by + dy * 0.04, bz + 0.004];
    const tongueTip: Vec3 = [bx + dx * 0.115, by + dy * 0.115, bz + 0.034];
    out.push(
      ...leaf(
        tongueRoot,
        [(tongueRoot[0] + tongueTip[0]) * 0.5, (tongueRoot[1] + tongueTip[1]) * 0.5, bz + 0.024],
        tongueTip,
        0.017,
        BOP_COBALT,
        BOP_COBALT,
      ),
    );
  }

  return out;
}

// =============================================================================
// 6. 10025 Mossy Waterfall Rock (directional: +x, habitat: 'rock', height: 3, max z <= 1.21)
// =============================================================================
function mossyWaterfallRock(): Mesh {
  const out: Mesh = [];

  // Tiered dark volcanic basalt rock massif rising at the rear (-x) and framing the cascade
  out.push(
    // Broad lower foundation cliff
    ...organicMound([-0.14, 0, 0], [0.32, 0.42, 0.52], 601, DARK_STONE, MOSSY_BASALT, 9),
    // Upper peak rock tower at back-left
    ...organicMound([-0.21, -0.06, 0.44], [0.24, 0.29, 0.68], 602, MOSSY_BASALT, MOSSY_BASALT, 8),
    // Secondary shoulder crag at back-right
    ...organicMound([-0.12, 0.22, 0.34], [0.22, 0.21, 0.52], 603, DARK_STONE, MOSSY_BASALT, 7),
    // Mid cascade shelf boulder
    ...organicMound([0.04, -0.02, 0.22], [0.18, 0.24, 0.32], 604, DARK_STONE, MOSSY_BASALT, 7),
    // Flanking boulders framing the front splash basin
    ...organicMound([0.16, -0.32, 0], [0.18, 0.14, 0.26], 605, DARK_STONE, MOSSY_BASALT, 7),
    ...organicMound([0.15, 0.31, 0], [0.19, 0.15, 0.29], 606, DARK_STONE, MOSSY_BASALT, 7),
    ...organicMound([0.36, -0.18, 0], [0.1, 0.11, 0.13], 607, MOSSY_BASALT, MOSS_STONE, 6),
    ...organicMound([0.36, 0.19, 0], [0.1, 0.11, 0.12], 608, MOSSY_BASALT, MOSS_STONE, 6),
  );

  // Lush emerald moss cushions capping the upper rock terraces
  out.push(
    ...organicMound([-0.21, -0.07, 1.03], [0.18, 0.2, 0.13], 610, DEEP_LEAF, BRIGHT_LEAF, 7),
    ...organicMound([-0.12, 0.22, 0.8], [0.16, 0.15, 0.1], 611, LEAF, BRIGHT_LEAF, 7),
    ...organicMound([0.15, 0.31, 0.24], [0.13, 0.1, 0.08], 612, DEEP_LEAF, LEAF, 6),
    ...organicMound([0.16, -0.32, 0.21], [0.12, 0.1, 0.07], 613, LEAF, BRIGHT_LEAF, 6),
  );

  // Upper spring basin tucked near the top ledge
  out.push(
    ...cylinder(-0.07, -0.01, 0.81, 0.85, 0.14, 0.13, 8, BRIGHT_TURQUOISE),
    ...ellipsoid([-0.01, -0.01, 0.85], [0.06, 0.1, 0.025], FOAM, 7),
  );

  // Multi-step curved turquoise waterfall ribbon pouring down the +x face!
  const cascadeProfile: ReadonlyArray<readonly [x: number, z: number, halfW: number]> = [
    [-0.03, 0.85, 0.1],
    [0.05, 0.82, 0.11],
    [0.11, 0.68, 0.12],
    [0.14, 0.54, 0.135],
    [0.19, 0.49, 0.145],
    [0.23, 0.31, 0.15],
    [0.25, 0.11, 0.165],
  ];
  const section = (x: number, z: number, w: number): Vec3[] => [
    [x - 0.025, -w, z],
    [x, -w * 0.55, z],
    [x + 0.018, 0, z],
    [x, w * 0.55, z],
    [x - 0.025, w, z],
  ];
  for (let i = 0; i + 1 < cascadeProfile.length; i++) {
    const [x0, z0, w0] = cascadeProfile[i]!;
    const [x1, z1, w1] = cascadeProfile[i + 1]!;
    out.push(...loft(section(x0, z0, w0), section(x1, z1, w1), WATERFALL));
  }

  // Frothy whitewater crest on the mid-cliff bounce ledge
  out.push(
    ...ellipsoid([0.17, 0, 0.51], [0.055, 0.14, 0.04], FOAM, 7),
    ...ellipsoid([0.19, -0.04, 0.53], [0.035, 0.06, 0.03], WHITE_SPRAY, 6),
  );

  // Turquoise splash pool basin at the +x base with foaming splash ring & spray droplets
  out.push(
    // Stone basin rim
    ...cylinder(0.22, 0, 0, 0.11, 0.24, 0.23, 10, DARK_STONE, { capBottom: true }),
    // Vivid turquoise pool water surface
    ...cylinder(0.23, 0, 0.08, 0.12, 0.21, 0.2, 10, TURQUOISE),
    ...cylinder(0.24, 0, 0.115, 0.126, 0.16, 0.15, 10, BRIGHT_TURQUOISE),
    // Frothy plunge splash boil where waterfall meets the pool
    ...ellipsoid([0.24, 0, 0.14], [0.085, 0.16, 0.045], FOAM, 8),
    ...ellipsoid([0.27, -0.05, 0.16], [0.045, 0.055, 0.035], WHITE_SPRAY, 7),
    ...ellipsoid([0.26, 0.06, 0.155], [0.042, 0.05, 0.032], WHITE_SPRAY, 7),
    // Mist ripples outward in pool
    ...ellipsoid([0.34, 0.02, 0.126], [0.035, 0.09, 0.01], FOAM, 7),
  );

  // Overhanging tropical ferns & bright orchid accent on the upper moss cliff
  out.push(
    ...miniFern(-0.18, -0.1, 1.11, 0.15, 0.3),
    ...miniFern(-0.1, 0.23, 0.87, 0.13, 1.7),
    ...flower(-0.13, 0.19, 0.94, 0.044, ORCHID_MAGENTA, ORCHID_GOLD),
  );

  return out;
}

// =============================================================================
// 7. 10026 Overgrown Temple Ruin (directional: +x, habitat: 'rock', height: 3, max z <= 1.21)
// =============================================================================
function overgrownTempleRuin(): Mesh {
  const out: Mesh = [];

  // Weathered mossy stepped stone plinths on left (-y) and right (+y), passage along x
  for (const side of [-1, 1]) {
    const py = side * 0.31;
    out.push(
      // Lower stepped plinth base
      ...box([-0.24, py - 0.16, 0], [0.24, py + 0.16, 0.11], MOSS_STONE),
      ...box([-0.21, py - 0.14, 0.11], [0.21, py + 0.14, 0.21], RUIN_STONE),
    );
    // Stacked carved stone ashlar blocks with subtle weathered jitter
    for (let course = 0; course < 4; course++) {
      const z0 = 0.21 + course * 0.155;
      const z1 = z0 + 0.146;
      const w = 0.155 - (course === 3 ? 0.01 : 0);
      const shift = (course % 2 === 0 ? 1 : -1) * 0.012 * side;
      out.push(
        ...box(
          [-w + shift, py - 0.125, z0],
          [w + shift, py + 0.125, z1],
          course % 2 === 0 ? RUIN_STONE : MOSS_STONE,
        ),
      );
      // Carved stone relief recess on the +x front face
      out.push(
        ...box(
          [w + shift - 0.008, py - 0.05, z0 + 0.03],
          [w + shift + 0.015, py + 0.05, z1 - 0.03],
          DARK_STONE,
        ),
      );
    }
    // Corbeled capital bracket projecting inward over the archway
    out.push(
      ...box([-0.19, py - 0.14, 0.82], [0.19, py + 0.14, 0.91], RUIN_STONE),
      ...box(
        [-0.17, py - (side > 0 ? 0.19 : 0.13), 0.77],
        [0.17, py + (side > 0 ? 0.13 : 0.19), 0.84],
        MOSS_STONE,
      ),
    );
  }

  // Stepped corbeled temple lintel & pediment spanning across the archway (asymmetric weathered break on -y)
  out.push(
    ...box([-0.2, -0.44, 0.9], [0.2, 0.44, 1.01], RUIN_STONE),
    ...box([-0.22, -0.46, 0.99], [0.22, 0.46, 1.05], MOSS_STONE),
    // Stepped upper temple frieze (partially crumbled on -y side for authentic ruin silhouette)
    ...box([-0.16, -0.34, 1.04], [0.16, 0.39, 1.13], RUIN_STONE),
    ...box([-0.12, -0.18, 1.12], [0.12, 0.29, 1.19], MOSS_STONE),
    // Ornate carved sun/serpent keystone medallion facing +x
    ...box([0.19, -0.12, 0.88], [0.245, 0.12, 1.04], RUIN_STONE),
    ...box([0.23, -0.075, 0.915], [0.26, 0.075, 1.005], TOTEM_JADE),
    ...ellipsoid([0.262, 0, 0.96], [0.018, 0.04, 0.036], BANANA_RIPE, 7),
  );

  // Fallen weathered carved stone block lying near the base
  out.push(
    ...rotateZ(box([0.18, -0.36, 0], [0.34, -0.22, 0.11], RUIN_STONE), 0.35, 0.26, -0.29),
    ...organicMound([0.24, -0.29, 0.09], [0.09, 0.07, 0.04], 701, DEEP_LEAF, BRIGHT_LEAF, 6),
  );

  // Gnarled strangler-fig roots gripping over the right pediment and twisting down the pillar
  const roots: ReadonlyArray<readonly Vec3[]> = [
    [
      [0.02, 0.24, 1.15],
      [0.14, 0.35, 1.03],
      [0.2, 0.38, 0.78],
      [0.18, 0.43, 0.48],
      [0.24, 0.44, 0.18],
      [0.34, 0.41, 0.02],
    ],
    [
      [-0.08, 0.28, 1.12],
      [-0.19, 0.39, 0.94],
      [-0.22, 0.42, 0.62],
      [-0.19, 0.44, 0.26],
      [-0.28, 0.43, 0.02],
    ],
    [
      [0.14, 0.35, 0.86],
      [0.19, 0.24, 0.68],
      [0.18, 0.22, 0.35],
      [0.24, 0.19, 0.03],
    ],
  ];
  for (const pts of roots) {
    out.push(...line(pts, 0.042, WOOD));
  }

  // Creeping emerald vine curtains draping across the archway opening & lush top foliage
  const vineDrops: ReadonlyArray<readonly [number, number, number, number]> = [
    [0.21, -0.2, 0.96, 0.56],
    [0.21, -0.09, 0.94, 0.68],
    [0.21, 0.14, 0.96, 0.62],
    [-0.2, 0.06, 0.95, 0.64],
    [-0.19, -0.17, 0.95, 0.58],
  ];
  for (const [idx, [vx, vy, z0, z1]] of vineDrops.entries()) {
    const midZ = (z0 + z1) * 0.5;
    out.push(
      ...line(
        [
          [vx, vy, z0],
          [vx + 0.015, vy + 0.02, midZ],
          [vx, vy - 0.015, z1],
        ],
        0.018,
        DEEP_LEAF,
      ),
    );
    for (let k = 0; k < 3; k++) {
      const z = z0 - (k + 0.5) * ((z0 - z1) / 3);
      const s = (k + idx) % 2 === 0 ? 1 : -1;
      out.push(
        ...leaf(
          [vx, vy, z],
          [vx + 0.025, vy + s * 0.04, z - 0.015],
          [vx + 0.03, vy + s * 0.07, z - 0.045],
          0.025,
          LEAF,
          BRIGHT_LEAF,
        ),
      );
    }
  }

  // Lush moss & fern crowns sprouting atop the weathered ruin roof
  out.push(
    ...organicMound([0.0, 0.22, 1.07], [0.16, 0.17, 0.1], 710, DEEP_LEAF, BRIGHT_LEAF, 7),
    ...organicMound([-0.02, -0.22, 1.01], [0.15, 0.16, 0.09], 711, LEAF, BRIGHT_LEAF, 7),
    ...miniFern(0.02, 0.22, 1.13, 0.14, 0.9),
    ...miniFern(-0.04, -0.25, 1.06, 0.13, 2.2),
    ...miniFern(0.08, 0.33, 0.02, 0.12, 1.3),
  );

  return out;
}

// =============================================================================
// 8. 10027 Carved Jungle Totem (directional: +x, height: 3, max z <= 1.21)
// =============================================================================
function carvedJungleTotem(): Mesh {
  const out: Mesh = [
    // Mossy stepped octagonal stone base
    ...cylinder(0, 0, 0, 0.08, 0.3, 0.27, 8, MOSS_STONE, { capBottom: true }),
    ...cylinder(0, 0, 0.08, 0.14, 0.24, 0.22, 8, RUIN_STONE),
    ...miniFern(-0.2, 0.18, 0.02, 0.13, 0.6),
    ...miniFern(0.18, -0.2, 0.02, 0.12, 2.1),
  ];

  // Sculpted hardwood totem column with carved waist bands
  out.push(
    ...turn(
      0,
      0,
      [
        [0.13, 0.175, DARK_WOOD],
        [0.18, 0.165, WOOD],
        [0.54, 0.16, CHESTNUT],
        [0.58, 0.142, DARK_WOOD],
        [0.62, 0.165, WOOD],
        [0.98, 0.155, CHESTNUT],
        [1.04, 0.17, TOTEM_JADE],
        [1.1, 0.135, DARK_WOOD],
      ],
      10,
    ),
  );

  // --- Lower face: Carved Jaguar Spirit facing +x (z = 0.20..0.54) ---
  out.push(
    // Painted turquoise forehead & cheek bands
    ...cylinder(0, 0, 0.45, 0.51, 0.172, 0.17, 10, TOTEM_JADE),
    // Protruding carved jaguar muzzle facing +x
    ...box([0.11, -0.095, 0.25], [0.24, 0.095, 0.37], CHESTNUT),
    ...box([0.19, -0.075, 0.265], [0.255, 0.075, 0.315], GLOOM),
    // Carved ivory fangs
    ...box([0.23, -0.055, 0.268], [0.258, -0.032, 0.31], IVORY),
    ...box([0.23, 0.032, 0.268], [0.258, 0.055, 0.31], IVORY),
    // Jaguar nose bridge & nostrils
    ...ellipsoid([0.235, 0, 0.365], [0.035, 0.042, 0.025], DARK_WOOD, 7),
    // Glowing warm amber jaguar eyes + carved brow ridges
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([0.16, s * 0.075, 0.425], [0.038, 0.044, 0.036], AMBER_GLOW, 7),
      ...ellipsoid([0.192, s * 0.075, 0.425], [0.012, 0.012, 0.024], GLOOM, 6),
      ...beam([0.16, s * 0.02, 0.468], [0.15, s * 0.12, 0.445], 0.032, TOTEM_RED),
      // Rounded carved jaguar ears along ±y
      ...ellipsoid([0.04, s * 0.155, 0.51], [0.05, 0.045, 0.048], WOOD, 7),
    ]),
  );

  // --- Upper face: Carved Toucan / Forest-Bird Spirit facing +x (z = 0.62..1.04) ---
  out.push(
    // Painted crimson & gold mask band
    ...cylinder(0, 0, 0.87, 0.94, 0.172, 0.168, 10, TOTEM_RED),
    // Iconic sculpted curving toucan beak jutting proudly forward toward +x!
    ...loft(
      [
        [0.14, -0.058, 0.68],
        [0.14, 0.058, 0.68],
        [0.14, 0.05, 0.83],
        [0.14, -0.05, 0.83],
        [0.14, -0.058, 0.68],
      ],
      [
        [0.32, -0.034, 0.67],
        [0.32, 0.034, 0.67],
        [0.32, 0.028, 0.79],
        [0.32, -0.028, 0.79],
        [0.32, -0.034, 0.67],
      ],
      TOTEM_ORANGE,
    ),
    ...loft(
      [
        [0.32, -0.034, 0.67],
        [0.32, 0.034, 0.67],
        [0.32, 0.028, 0.79],
        [0.32, -0.028, 0.79],
        [0.32, -0.034, 0.67],
      ],
      [
        [0.42, -0.01, 0.64],
        [0.42, 0.01, 0.64],
        [0.42, 0.008, 0.7],
        [0.42, -0.008, 0.7],
        [0.42, -0.01, 0.64],
      ],
      TOTEM_GOLD,
    ),
    // Dark toucan beak tip
    ...ellipsoid([0.425, 0, 0.665], [0.025, 0.014, 0.032], GLOOM, 6),
    // Warm amber toucan eyes framed in turquoise rings
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([0.145, s * 0.088, 0.84], [0.035, 0.048, 0.046], TOTEM_JADE, 8),
      ...ellipsoid([0.168, s * 0.09, 0.84], [0.024, 0.028, 0.028], AMBER_GLOW, 7),
      ...ellipsoid([0.188, s * 0.092, 0.84], [0.01, 0.012, 0.012], GLOOM, 6),
    ]),
  );

  // Sweeping carved painted feathered wings flaring out along ±y
  for (const s of [-1, 1]) {
    // 4 stepped carved feather tiers per wing
    const feathers: ReadonlyArray<readonly [number, number, number, Material]> = [
      [0.44, 0.94, 0.068, TOTEM_JADE],
      [0.4, 0.84, 0.064, TOTEM_ORANGE],
      [0.34, 0.74, 0.058, TOTEM_GOLD],
      [0.27, 0.64, 0.052, TOTEM_RED],
    ];
    for (const [reach, zTop, thick, mat] of feathers) {
      out.push(
        ...beam([0.01, s * 0.14, zTop - 0.08], [-0.03, s * reach, zTop + 0.02], thick, mat, 0.045),
        ...beam(
          [0.02, s * 0.14, zTop - 0.085],
          [-0.02, s * (reach * 0.92), zTop - 0.01],
          0.022,
          DARK_WOOD,
        ),
      );
    }
  }

  // Ornate fanned feathered headdress crest crowning the totem (max z ≈ 1.19)
  for (let i = -2; i <= 2; i++) {
    const fy = i * 0.075;
    const h = 1.19 - Math.abs(i) * 0.028;
    const mat = i === 0 ? TOTEM_GOLD : Math.abs(i) === 1 ? TOTEM_RED : TOTEM_JADE;
    out.push(...beam([0, fy * 0.5, 1.03], [-0.02, fy, h], 0.044, mat, 0.03));
  }

  return out;
}

// =============================================================================
// 9. 10028 Tiki Torch Stand (height: 2, max z <= 0.81)
// =============================================================================
function tikiTorchStand(): Mesh {
  const out: Mesh = [];

  // Ringed mossy volcanic river-stone footing
  out.push(...cylinder(0, 0, 0, 0.06, 0.21, 0.17, 9, DARK_STONE, { capBottom: true }));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    out.push(
      ...ellipsoid(
        [Math.cos(a) * 0.165, Math.sin(a) * 0.165, 0.048],
        [0.072, 0.062, 0.048],
        i % 2 === 0 ? MOSSY_BASALT : MOSS_STONE,
        7,
      ),
    );
  }

  // Lashed twin-flanked bamboo torch post with internode rings & rattan bindings
  out.push(
    ...cylinder(0, 0, 0.04, 0.56, 0.052, 0.046, 8, BAMBOO_GOLD),
    // Twin side bamboo splint supports lashed to the main post
    ...cylinder(-0.048, 0, 0.04, 0.48, 0.024, 0.02, 6, TIMBER),
    ...cylinder(0.048, 0, 0.04, 0.48, 0.024, 0.02, 6, TIMBER),
  );
  // Dark wood / hemp lashing bands wrapping the bundled bamboo
  for (const z of [0.16, 0.31, 0.45]) {
    out.push(
      ...cylinder(0, 0, z, z + 0.032, 0.068, 0.068, 8, WOOD),
      ...cylinder(0, 0, z + 0.01, z + 0.022, 0.073, 0.073, 8, ROPE),
    );
  }
  // Small carved wooden tiki-mask charm mounted mid-post
  out.push(
    ...box([0.042, -0.045, 0.33], [0.088, 0.045, 0.44], CHESTNUT),
    ...ellipsoid([0.09, -0.02, 0.405], [0.01, 0.012, 0.012], AMBER_GLOW, 5),
    ...ellipsoid([0.09, 0.02, 0.405], [0.01, 0.012, 0.012], AMBER_GLOW, 5),
    ...box([0.082, -0.026, 0.355], [0.094, 0.026, 0.372], GLOOM),
  );

  // Flared woven rattan basketwork collar cradling the fire-bowl (z = 0.47..0.63)
  out.push(
    ...cylinder(0, 0, 0.47, 0.6, 0.062, 0.135, 10, TIMBER),
    ...cylinder(0, 0, 0.51, 0.535, 0.095, 0.105, 10, WOOD),
    ...cylinder(0, 0, 0.585, 0.615, 0.138, 0.145, 10, ROPE),
  );
  // 8 braided bamboo ribs radiating up around the rattan cone
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    out.push(
      ...beam(
        [Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0.47],
        [Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.625],
        0.022,
        i % 2 === 0 ? PALE_TIMBER : WOOD,
      ),
    );
  }

  // Volcanic fire-bowl & glowing red-orange ember bed
  out.push(
    ...cylinder(0, 0, 0.58, 0.63, 0.125, 0.132, 10, DARK_STONE),
    ...ellipsoid([0, 0, 0.63], [0.105, 0.105, 0.032], TOTEM_RED, 8),
  );

  // Sculpted bright glowing orange-gold multi-tongue flame (max z ≈ 0.80)
  out.push(
    ...ellipsoid([0, 0, 0.675], [0.098, 0.094, 0.092], FLAME_ORANGE, 9),
    ...rotateY(
      ellipsoid([0.025, -0.015, 0.735], [0.062, 0.058, 0.074], FLAME_ORANGE, 8),
      0.24,
      0.025,
      0.735,
    ),
    ...rotateY(
      ellipsoid([-0.022, 0.02, 0.72], [0.05, 0.05, 0.065], FLAME_ORANGE, 7),
      -0.2,
      -0.022,
      0.72,
    ),
    ...rotateY(
      ellipsoid([0.012, 0, 0.73], [0.048, 0.045, 0.075], FLAME_CORE, 8),
      0.16,
      0.012,
      0.73,
    ),
  );

  // Small base ferns tucked around the river stones
  out.push(...miniFern(-0.18, -0.15, 0.01, 0.11, 1.4));

  return out;
}

// =============================================================================
// 10. 10029 Rope Suspension Arch (directional: +x, height: 2, max z <= 0.81)
// =============================================================================
function ropeSuspensionArch(): Mesh {
  const out: Mesh = [];

  // Twin sturdy lashed timber trail posts at y = -0.37 and y = +0.37 (passage along x)
  for (const s of [-1, 1]) {
    const py = s * 0.37;
    out.push(
      // Mossy base stones
      ...cylinder(0, py, 0, 0.07, 0.12, 0.1, 7, MOSSY_BASALT, { capBottom: true }),
      // Main timber post with slight taper & carved rounded finial
      ...cylinder(0, py, 0.05, 0.76, 0.058, 0.048, 8, WOOD),
      ...ellipsoid([0, py, 0.77], [0.052, 0.052, 0.032], CHESTNUT, 7),
      // Angled bamboo side kick-brace & diagonal knee strut
      ...beam([0, py + s * 0.08, 0.02], [0, py, 0.34], 0.034, TIMBER),
      ...beam([0, py, 0.52], [0, py - s * 0.15, 0.67], 0.032, TIMBER),
      // Hemp-rope lashing collars near top and base
      ...cylinder(0, py, 0.16, 0.2, 0.068, 0.068, 8, ROPE),
      ...cylinder(0, py, 0.64, 0.695, 0.066, 0.066, 8, ROPE),
    );
  }

  // Lashed rustic bamboo overhead header beam curving gently upward in the center
  const headerPts: Vec3[] = [
    [0, -0.43, 0.67],
    [0, -0.22, 0.715],
    [0, 0, 0.735],
    [0, 0.22, 0.715],
    [0, 0.43, 0.67],
  ];
  out.push(...line(headerPts, 0.052, TIMBER));
  // Secondary top slender bamboo rail
  out.push(
    ...line(
      headerPts.map(([x, y, z]): Vec3 => [x, y, z + 0.048]),
      0.026,
      PALE_TIMBER,
    ),
  );

  // Gracefully draped catenary hemp suspension ropes spanning front & back with knotted tassels
  for (const rx of [-0.048, 0.048]) {
    const catenary: Vec3[] = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      const y = -0.37 + t * 0.74;
      const sag = Math.sin(t * Math.PI) * 0.14;
      return [rx, y, 0.67 - sag];
    });
    out.push(...line(catenary, 0.021, ROPE));
  }
  // Hanging rope knots & tassels beside each post
  for (const s of [-1, 1]) {
    const py = s * 0.31;
    out.push(
      ...beam([0.05, py, 0.63], [0.055, py, 0.48], 0.018, ROPE),
      ...ellipsoid([0.055, py, 0.47], [0.022, 0.022, 0.026], BANANA_RIPE, 6),
    );
  }

  // Suspended wooden signboard plaque facing +x (hanging cleanly below the header)
  out.push(
    // Twin hanging suspension cords
    ...beam([0.01, -0.15, 0.71], [0.01, -0.15, 0.61], 0.014, ROPE),
    ...beam([0.01, 0.15, 0.71], [0.01, 0.15, 0.61], 0.014, ROPE),
    // Dark hardwood frame & warm carved timber plaque face
    ...box([-0.024, -0.215, 0.495], [0.036, 0.215, 0.62], DARK_WOOD),
    ...box([0.024, -0.185, 0.515], [0.046, 0.185, 0.6], TIMBER),
    // Painted rainforest trail chevron / glyph bars on the +x face
    ...box([0.042, -0.15, 0.562], [0.054, 0.15, 0.584], TOTEM_JADE),
    ...box([0.042, -0.11, 0.53], [0.054, 0.11, 0.548], TOTEM_GOLD),
  );

  // Tropical leaf garlands & vivid blossom accents draped over the header and post tops
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const gy = -0.38 + t * 0.76;
    const gz = 0.68 + Math.sin(t * Math.PI) * 0.065;
    const side = i % 2 === 0 ? 1 : -1;
    out.push(
      ...leaf(
        [0, gy, gz],
        [side * 0.06, gy + 0.02, gz + 0.015],
        [side * 0.11, gy + 0.03, gz - 0.04],
        0.032,
        i % 3 === 0 ? BRIGHT_LEAF : LEAF,
        SUNLIT_LEAF,
      ),
    );
    if (i === 1 || i === 4 || i === 7) {
      out.push(
        ...flower(0.055, gy, gz + 0.02, 0.036, i === 4 ? BOP_ORANGE : ORCHID_MAGENTA, ORCHID_GOLD),
      );
    }
  }
  out.push(...miniFern(0.08, -0.37, 0.02, 0.12, 0.5), ...miniFern(-0.08, 0.37, 0.02, 0.12, 2.3));

  return out;
}

// =============================================================================
// 11. 10030 Thatched Rainforest Hut (footprint: [2, 1], directional, habitat: 'shelter', shelterCapacity: 4, height: 3, max z <= 1.21)
// =============================================================================
function thatchedRainforestHut(): Mesh {
  const out: Mesh = [];

  // Raised mossy-stone foundation pads & warm bamboo-plank floor deck spanning x ∈ [-0.43, 1.43], y ∈ [-0.39, 0.39]
  out.push(
    ...box([-0.43, -0.39, 0], [1.43, 0.39, 0.055], MOSS_STONE),
    ...box([-0.4, -0.36, 0.055], [1.4, 0.36, 0.092], WOOD),
    // Cozy woven reed bedding mat inside the shaded palapa interior
    ...box([-0.24, -0.22, 0.092], [1.24, 0.24, 0.106], BANANA_RIPE),
  );
  // Subtle bamboo floor plank slats along the front verandah edge (+y)
  for (let i = 0; i < 10; i++) {
    const px = -0.36 + i * 0.185;
    out.push(
      ...box([px, 0.24, 0.088], [px + 0.155, 0.355, 0.102], i % 2 === 0 ? TIMBER : PALE_TIMBER),
    );
  }

  // 6 sturdy lashed bamboo/hardwood support posts + diagonal knee braces
  const postXs = [-0.35, 0.5, 1.35] as const;
  const postYs = [-0.32, 0.32] as const;
  for (const x of postXs) {
    for (const y of postYs) {
      out.push(
        ...cylinder(x, y, 0.06, 0.64, 0.048, 0.042, 8, WOOD),
        ...cylinder(x, y, 0.56, 0.605, 0.056, 0.056, 8, ROPE),
        ...cylinder(x, y, 0.11, 0.145, 0.056, 0.056, 8, ROPE),
      );
      // Angled timber knee braces toward roof eaves
      if (x !== 0.5) {
        const dir = x < 0.5 ? 1 : -1;
        out.push(...beam([x, y, 0.44], [x + dir * 0.18, y, 0.61], 0.03, TIMBER));
      }
    }
  }

  // Horizontal bamboo eaves beams & cross-tie rafters
  for (const y of postYs) out.push(...beam([-0.41, y, 0.61], [1.41, y, 0.61], 0.042, TIMBER));
  for (const x of postXs) out.push(...beam([x, -0.35, 0.61], [x, 0.35, 0.61], 0.036, WOOD));

  // Woven bamboo rear privacy half-wall (along -y) and side windbreaks so +y front stays wide open & cozy!
  out.push(
    ...box([-0.35, -0.34, 0.09], [1.35, -0.3, 0.48], CHESTNUT),
    // Vertical bamboo slats on rear wall
    ...Array.from({ length: 13 }, (_, i) => {
      const bx = -0.3 + i * 0.133;
      return cylinder(bx, -0.32, 0.09, 0.51, 0.022, 0.02, 6, i % 2 === 0 ? TIMBER : PALE_TIMBER);
    }).flat(),
    // Horizontal woven bamboo rail across rear wall
    ...beam([-0.36, -0.32, 0.3], [1.36, -0.32, 0.3], 0.03, ROPE),
    ...beam([-0.36, -0.32, 0.49], [1.36, -0.32, 0.49], 0.034, WOOD),
  );
  // Partial side woven windbreak panels (back half of both ends)
  for (const ex of [-0.35, 1.35]) {
    out.push(
      ...box([ex - 0.02, -0.32, 0.09], [ex + 0.02, 0.02, 0.46], CHESTNUT),
      ...beam([ex, -0.32, 0.47], [ex, 0.03, 0.47], 0.032, TIMBER),
    );
  }
  // Shaded interior shadow backdrop tucked under the roof ridge
  out.push(...box([-0.32, -0.28, 0.52], [1.32, 0.08, 0.62], GLOOM));

  // Layered 4-tier golden palm-thatch pitched hip/gable roof (x ∈ [-0.47, 1.47], y ∈ [-0.46, 0.46], max z ≈ 1.18)
  const tiers: ReadonlyArray<
    readonly [
      zBot: number,
      zTop: number,
      rxBot: number,
      rxTop: number,
      ryBot: number,
      ryTop: number,
    ]
  > = [
    [0.54, 0.72, 0.97, 0.91, 0.46, 0.37],
    [0.69, 0.87, 0.92, 0.84, 0.38, 0.26],
    [0.84, 1.02, 0.85, 0.77, 0.27, 0.14],
    [0.99, 1.13, 0.78, 0.72, 0.15, 0.025],
  ];

  const cx = 0.5;
  for (const [tIdx, [z0, z1, rx0, rx1, ry0, ry1]] of tiers.entries()) {
    const low: Vec3[] = [
      [cx - rx0, -ry0, z0],
      [cx + rx0, -ry0, z0],
      [cx + rx0, ry0, z0],
      [cx - rx0, ry0, z0],
      [cx - rx0, -ry0, z0],
    ];
    const high: Vec3[] = [
      [cx - rx1, -ry1, z1],
      [cx + rx1, -ry1, z1],
      [cx + rx1, ry1, z1],
      [cx - rx1, ry1, z1],
      [cx - rx1, -ry1, z1],
    ];
    out.push(...loft(low, high, THATCH));
    // Recessed shadow band under each overlapping thatch tier
    if (tIdx > 0) {
      for (const side of [-1, 1]) {
        out.push(
          ...beam(
            [cx - rx0 + 0.02, side * (ry0 - 0.01), z0 + 0.005],
            [cx + rx0 - 0.02, side * (ry0 - 0.01), z0 + 0.005],
            0.022,
            DARK_WOOD,
          ),
        );
      }
    }
    // Scalloped shaggy palm-thatch fringe tufts overhanging the lower eave of each tier!
    const fringeCount = 12 - tIdx;
    for (let i = 0; i < fringeCount; i++) {
      const fx = cx - rx0 + ((i + 0.5) * (rx0 * 2)) / fringeCount;
      const mat = i % 2 === 0 ? BANANA_RIPE : PALE_TIMBER;
      for (const side of [-1, 1]) {
        out.push(
          ...polygon(
            [
              [fx - 0.055, side * (ry0 - 0.01), z0 + 0.03],
              [fx + 0.055, side * (ry0 - 0.01), z0 + 0.03],
              [fx, side * (ry0 + 0.018), z0 - 0.028],
            ],
            mat,
          ),
        );
      }
    }
  }

  // Lashed bamboo ridgepole & crossed X-shaped tropical gable finials at both ends (max z ≈ 1.19)
  out.push(...beam([cx - 0.76, 0, 1.125], [cx + 0.76, 0, 1.125], 0.052, WOOD));
  for (const fx of [cx - 0.71, cx + 0.71]) {
    out.push(
      ...beam([fx, -0.09, 1.07], [fx, 0.08, 1.19], 0.028, PALE_TIMBER),
      ...beam([fx, 0.09, 1.07], [fx, -0.08, 1.19], 0.028, PALE_TIMBER),
      ...ellipsoid([fx, 0, 1.125], [0.036, 0.04, 0.036], ROPE, 6),
    );
  }

  // Lush corner ferns and flowering accent flanking the palapa deck (strictly inside [-0.48, 1.48])
  out.push(
    ...miniFern(-0.34, 0.32, 0.04, 0.12, 0.4),
    ...miniFern(1.34, 0.32, 0.04, 0.12, 1.9),
    ...miniFern(1.33, -0.32, 0.04, 0.12, 3.1),
    ...flower(-0.32, 0.34, 0.12, 0.036, BOP_ORANGE, ORCHID_GOLD),
  );

  return out;
}

export const RAINFOREST_BIOME_MODELS: Readonly<Record<string, () => Mesh>> = {
  'kapok-canopy-tree': kapokCanopyTree,
  'banana-palm-grove': bananaPalmGrove,
  'bamboo-clump': bambooClump,
  'monstera-orchids': monsteraOrchids,
  'bird-of-paradise': birdOfParadise,
  'mossy-waterfall-rock': mossyWaterfallRock,
  'overgrown-temple-ruin': overgrownTempleRuin,
  'carved-jungle-totem': carvedJungleTotem,
  'tiki-torch-stand': tikiTorchStand,
  'rope-suspension-arch': ropeSuspensionArch,
  'thatched-rainforest-hut': thatchedRainforestHut,
};
