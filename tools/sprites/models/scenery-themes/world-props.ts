import { beam, box, cylinder, material, quad, rotateY, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { PALETTE, ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';

export interface ThemeMaterials {
  primary: Material;
  accent: Material;
  frame: Material;
}

type Prop = (colors: ThemeMaterials) => Mesh;
type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function baseRgbOf(mat: Material): Rgb {
  const idx = mat.ramp[Math.min(mat.ramp.length - 1, 2)] ?? mat.ramp[0]!;
  return PALETTE[idx]!;
}

/** Enriches any theme material with 24-bit textured micro-grain while preserving its fallback ramp. */
export function texturedThemeMat(
  mat: Material,
  kind: 'stone' | 'wood' | 'metal' | 'glass' | 'fabric' | 'glow',
  seed = 17,
): Material {
  const base = baseRgbOf(mat);
  if (kind === 'glow') {
    return material(mat.ramp, {
      fixedLevel: 4,
      selfLitRgb: true,
      rgbShader: ([x, y, z], normal) => {
        const hot = Math.max(0, normal[2] * 0.35 + 0.62);
        const pulse = Math.sin(z * 32 + (x + y) * 16) * 14;
        const c = mixRgb(
          [base[0] * 0.82, base[1] * 0.82, base[2] * 0.82],
          [252, 242, 210],
          Math.min(1, hot * 0.65),
        );
        return [clampByte(c[0] + pulse), clampByte(c[1] + pulse), clampByte(c[2] + pulse * 0.7)];
      },
    });
  }
  if (kind === 'metal') {
    return material(mat.ramp, {
      finish: 'metal',
      levelBias: mat.levelBias,
      rgbShader: ([x, y, z]) => {
        const brush = (hash2(Math.floor((x + y) * 48), Math.floor(z * 26), seed) - 0.5) * 16;
        const seam = Math.abs((z * 6) % 1) < 0.055 ? -18 : 0;
        const d = brush + seam;
        return [clampByte(base[0] + d), clampByte(base[1] + d), clampByte(base[2] + d)];
      },
    });
  }
  if (kind === 'wood') {
    return material(mat.ramp, {
      finish: 'wood',
      levelBias: mat.levelBias,
      rgbShader: ([x, y, z]) => {
        const grain =
          Math.sin(x * 22 + y * 18 + hash2(Math.floor(x * 32), Math.floor(z * 32), seed) * 2) * 10;
        const plank = Math.abs((z * 11) % 1) < 0.07 ? -20 : 0;
        const d = grain + plank;
        return [
          clampByte(base[0] + d),
          clampByte(base[1] + d * 0.92),
          clampByte(base[2] + d * 0.82),
        ];
      },
    });
  }
  if (kind === 'glass') {
    return material(mat.ramp, {
      finish: 'glass',
      levelBias: mat.levelBias,
      rgbShader: ([x, y, z], normal) => {
        const sky = Math.max(0, normal[2] * 0.45 + 0.35);
        const glint = Math.sin((x - y) * 22 + z * 16) * 14;
        const c = mixRgb(
          [base[0] * 0.72, base[1] * 0.78, base[2] * 0.88],
          [218, 236, 246],
          Math.min(1, sky * 0.5),
        );
        return [clampByte(c[0] + glint), clampByte(c[1] + glint), clampByte(c[2] + glint)];
      },
    });
  }
  if (kind === 'fabric') {
    return material(mat.ramp, {
      finish: 'wood',
      levelBias: mat.levelBias,
      rgbShader: ([x, y, z]) => {
        const weave = (hash2(Math.floor(x * 54), Math.floor(y * 54 + z * 42), seed) - 0.5) * 14;
        const fold = Math.sin((x + y) * 24) * 8;
        const d = weave + fold;
        return [
          clampByte(base[0] + d),
          clampByte(base[1] + d * 0.96),
          clampByte(base[2] + d * 0.9),
        ];
      },
    });
  }
  // stone / masonry
  return material(mat.ramp, {
    finish: 'masonry',
    levelBias: mat.levelBias,
    rgbShader: ([x, y, z]) => {
      const row = Math.floor(z * 18);
      const fz = z * 18 - row;
      const col = Math.floor((x + y + 4) * 6 + (row & 1) * 0.5);
      const fx = (x + y + 4) * 6 + (row & 1) * 0.5 - col;
      const mortar = fz < 0.1 || fx < 0.08 ? -20 : 0;
      const grit = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 38), seed) - 0.5) * 20;
      const d = mortar + grit;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.98), clampByte(base[2] + d * 0.94)];
    },
  });
}

const propFoliageDeep = botanicalFoliageMaterial(
  'green',
  [20, 48, 22],
  [40, 80, 34],
  [68, 114, 48],
  {
    seed: 751,
    zMin: 0.1,
    zMax: 0.95,
    freq: 14,
    canopyR: 0.34,
    fringe: 0.35,
  },
);
const propFoliageSun = botanicalFoliageMaterial(
  'grass',
  [36, 70, 28],
  [68, 110, 44],
  [108, 148, 60],
  {
    seed: 752,
    zMin: 0.12,
    zMax: 0.96,
    freq: 14,
    canopyR: 0.34,
    fringe: 0.35,
  },
);
const propBark = botanicalBarkMaterial('wood', [54, 38, 28], [88, 64, 46], [116, 88, 62], {
  seed: 753,
});

const waterPoolMat = material(ramp('blue'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const r = Math.hypot(x, y);
    const ripple = Math.sin(r * 44) * 12 + Math.cos((x - y) * 26) * 8;
    const glint = ripple > 14 ? 26 : 0;
    return [
      clampByte(54 + ripple + glint),
      clampByte(138 + ripple + glint),
      clampByte(152 + ripple + glint),
    ];
  },
});

const waterJetMat = material(ramp('foam'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const froth = (hash2(Math.floor(x * 56), Math.floor(y * 56 + z * 56), 757) - 0.5) * 24;
    return [clampByte(178 + froth), clampByte(226 + froth), clampByte(234 + froth)];
  },
});

const monitorAlloy = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 48), Math.floor(z * 28), 761) - 0.5) * 14;
    const seam = Math.abs((z * 7) % 1) < 0.06 ? -18 : 0;
    const d = brush + seam;
    return [clampByte(142 + d), clampByte(150 + d), clampByte(164 + d)];
  },
});

const monitorChassis = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const n = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 42), 769) - 0.5) * 14;
    return [clampByte(54 + n), clampByte(60 + n), clampByte(74 + n)];
  },
});

const monitorScreenGlow = material(ramp('purple'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([, y, z]) => {
    const scan = Math.sin(z * 85) * 12;
    const grad = Math.max(0, Math.min(1, (z - 0.5) / 0.36));
    const grid = Math.abs(((y + 1) * 10) % 1) < 0.08 ? 14 : 0;
    const c = mixRgb([64, 48, 128], [134, 92, 206], grad);
    return [
      clampByte(c[0] + scan + grid),
      clampByte(c[1] + scan + grid),
      clampByte(c[2] + scan + grid),
    ];
  },
});

const monitorScanBar = material(ramp('signal'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: () => [124, 244, 250],
});

/** Smooth rounded dome helper for cloches, fruit, buoys, and caps. */
function smoothDome(
  cx: number,
  cy: number,
  z0: number,
  rx: number,
  ry: number,
  rz: number,
  mat: Material,
  segs = 14,
): Mesh {
  const bands = 6;
  const out: Mesh = [];
  for (let b = 0; b < bands; b++) {
    const p0 = (b / bands) * Math.PI * 0.5;
    const p1 = ((b + 1) / bands) * Math.PI * 0.5;
    const r0 = Math.cos(p0);
    const r1 = Math.cos(p1);
    const za = z0 + Math.sin(p0) * rz;
    const zb = z0 + Math.sin(p1) * rz;
    const ring = (sc: number, z: number): Vec3[] =>
      Array.from({ length: segs }, (_, i) => {
        const a = (i / segs) * Math.PI * 2;
        return [cx + Math.cos(a) * rx * sc, cy + Math.sin(a) * ry * sc, z];
      });
    const lo = ring(r0, za);
    const hi = ring(r1, zb);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  return out;
}

export const smallProps: Readonly<Record<string, Prop>> = {
  // 1. Fern Observatory: Carved wood-and-stone botanical fern urn with lush leafClusters & arching fronds!
  'fern-observatory': ({ accent, frame }) => {
    const pot = texturedThemeMat(frame, 'wood', 11);
    const rim = texturedThemeMat(accent, 'stone', 13);
    const mesh: Mesh = [
      ...cylinder(0, 0, 0, 0.08, 0.25, 0.22, 14, rim),
      ...cylinder(0, 0, 0.08, 0.34, 0.21, 0.32, 14, pot),
      ...cylinder(0, 0, 0.33, 0.42, 0.35, 0.33, 14, rim),
      ...leafCluster([0, 0, 0.58], [0.28, 0.26, 0.18], propFoliageSun, propFoliageDeep, 761, 10),
      ...leafCluster(
        [0.04, -0.04, 0.78],
        [0.2, 0.18, 0.15],
        propFoliageSun,
        propFoliageDeep,
        762,
        8,
      ),
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const tip: Vec3 = [Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.72 + (i % 2) * 0.14];
      mesh.push(
        ...beam([0, 0, 0.4], [tip[0] * 0.65, tip[1] * 0.65, tip[2] * 0.85], 0.024, propFoliageDeep),
        ...leafCluster(tip, [0.11, 0.1, 0.075], propFoliageSun, propFoliageDeep, 765 + i, 7),
      );
    }
    return mesh;
  },

  // 2. Sundial Court: Classical carved marble & gilded brass sandglass monument
  'sundial-court': ({ primary, accent, frame }) => {
    const plinth = texturedThemeMat(frame, 'stone', 21);
    const body = texturedThemeMat(primary, 'stone', 23);
    const brass = texturedThemeMat(accent, 'metal', 29);
    const glass = texturedThemeMat(accent, 'glass', 31);
    return [
      ...cylinder(0, 0, 0, 0.08, 0.35, 0.32, 14, plinth),
      ...cylinder(0, 0, 0.08, 0.16, 0.3, 0.26, 14, body),
      ...cylinder(0, 0, 0.16, 0.43, 0.16, 0.14, 14, body),
      ...cylinder(0, 0, 0.42, 0.48, 0.26, 0.25, 14, brass),
      ...[0, 1.57, 3.14, 4.71].flatMap((a) =>
        cylinder(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.46, 0.91, 0.024, 0.024, 8, brass),
      ),
      ...cylinder(0, 0, 0.48, 0.68, 0.21, 0.048, 14, glass),
      ...cylinder(0, 0, 0.68, 0.9, 0.048, 0.21, 14, glass),
      ...cylinder(0, 0, 0.89, 0.96, 0.26, 0.24, 14, brass),
      ...smoothDome(0, 0, 0.95, 0.18, 0.18, 0.06, body, 12),
    ];
  },

  // 3. Amber Quarry: Layered quarry stone & hexagonal glowing amber crystal cluster
  'amber-quarry': ({ primary, accent, frame }) => {
    const rock = texturedThemeMat(frame, 'stone', 41);
    const crystalA = texturedThemeMat(primary, 'glass', 43);
    const crystalB = texturedThemeMat(accent, 'glow', 47);
    return [
      ...cylinder(0, 0, 0, 0.14, 0.4, 0.33, 12, rock),
      ...cylinder(-0.1, 0.06, 0.12, 0.25, 0.28, 0.22, 10, rock),
      ...cylinder(-0.12, 0.07, 0.18, 0.78, 0.145, 0.135, 6, crystalA),
      ...cylinder(-0.12, 0.07, 0.78, 1.0, 0.135, 0, 6, crystalB),
      ...cylinder(0.13, -0.11, 0.16, 0.54, 0.14, 0.12, 6, crystalB),
      ...cylinder(0.13, -0.11, 0.54, 0.7, 0.12, 0, 6, crystalB),
      ...cylinder(0.16, 0.14, 0.13, 0.42, 0.12, 0.1, 6, crystalA),
      ...cylinder(0.16, 0.14, 0.42, 0.56, 0.1, 0, 6, crystalB),
      ...cylinder(-0.18, -0.16, 0.12, 0.36, 0.095, 0, 6, crystalA),
    ];
  },

  // 4. Glasshouse Row: Victorian iron-ribbed glass cloche terrarium with botanical plant inside!
  'glasshouse-row': ({ primary, accent, frame }) => {
    const iron = texturedThemeMat(frame, 'metal', 53);
    const glass = texturedThemeMat(primary, 'glass', 59);
    const brass = texturedThemeMat(accent, 'metal', 61);
    return [
      ...cylinder(0, 0, 0, 0.09, 0.38, 0.35, 16, iron),
      ...cylinder(0, 0, 0.09, 0.16, 0.34, 0.32, 16, brass),
      ...leafCluster([0, 0, 0.36], [0.2, 0.19, 0.16], propFoliageSun, propFoliageDeep, 771, 8),
      ...cylinder(0, 0, 0.16, 0.56, 0.31, 0.31, 16, glass),
      ...smoothDome(0, 0, 0.55, 0.31, 0.31, 0.33, glass, 16),
      ...Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return linkedBeams(
          [
            [Math.cos(a) * 0.318, Math.sin(a) * 0.318, 0.16],
            [Math.cos(a) * 0.318, Math.sin(a) * 0.318, 0.56],
            [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.78],
            [0, 0, 0.89],
          ],
          0.02,
          iron,
        );
      }).flat(),
      ...cylinder(0, 0, 0.87, 0.96, 0.06, 0.025, 10, brass),
    ];
  },

  // 5. Saltwind Harbor: Riveted maritime bell buoy with timber skirt & beacon cage
  'saltwind-harbor': ({ primary, accent, frame }) => {
    const skirt = texturedThemeMat(frame, 'wood', 67);
    const hull = texturedThemeMat(primary, 'metal', 71);
    const band = texturedThemeMat(accent, 'metal', 73);
    return [
      ...cylinder(0, 0, 0, 0.22, 0.3, 0.38, 16, skirt),
      ...cylinder(0, 0, 0.22, 0.46, 0.38, 0.32, 16, hull),
      ...cylinder(0, 0, 0.46, 0.58, 0.32, 0.28, 16, band),
      ...cylinder(0, 0, 0.58, 0.82, 0.28, 0.11, 16, hull),
      ...[0, 1.57, 3.14, 4.71].flatMap((a) =>
        beam(
          [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.76],
          [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.97],
          0.024,
          skirt,
        ),
      ),
      ...cylinder(0, 0, 0.92, 1.0, 0.085, 0.075, 10, texturedThemeMat(accent, 'glow', 79)),
    ];
  },

  // 6. Cinderworks: Riveted cast-iron foundry ladle crucible with glowing molten metal!
  cinderworks: ({ primary, accent, frame }) => {
    const iron = texturedThemeMat(frame, 'metal', 83);
    const collar = texturedThemeMat(primary, 'metal', 89);
    const molten = texturedThemeMat(accent, 'glow', 97);
    return [
      ...cylinder(0, 0, 0, 0.14, 0.28, 0.26, 14, iron),
      ...cylinder(0, 0, 0.13, 0.64, 0.24, 0.36, 16, iron),
      ...cylinder(0, 0, 0.36, 0.41, 0.32, 0.33, 16, collar),
      ...cylinder(0, 0, 0.63, 0.76, 0.38, 0.37, 16, collar),
      ...cylinder(0, 0, 0.75, 0.78, 0.3, 0.3, 16, molten),
      ...[-1, 1].flatMap((s) => [
        ...beam([s * 0.33, 0, 0.58], [s * 0.42, 0, 0.88], 0.055, iron),
        ...cylinder(s * 0.38, 0, 0.54, 0.62, 0.055, 0.055, 10, collar),
      ]),
    ];
  },

  // 7. Starling Aerodrome: Detailed windsock mast with smooth billowing striped cone
  'starling-aerodrome': ({ primary, accent, frame }) => {
    const mast = texturedThemeMat(frame, 'metal', 101);
    const clothA = texturedThemeMat(primary, 'fabric', 103);
    const clothB = texturedThemeMat(accent, 'fabric', 107);
    const rings: Vec3[][] = Array.from({ length: 6 }, (_, i) => {
      const t = i / 5;
      const r = 0.115 - t * 0.065;
      return Array.from({ length: 12 }, (_, j) => {
        const a = (j / 12) * Math.PI * 2;
        return [-0.14 + t * 0.52, r * Math.cos(a), 0.94 - t * t * 0.2 + r * Math.sin(a)];
      });
    });
    return [
      ...cylinder(-0.22, 0, 0, 0.12, 0.2, 0.14, 12, mast),
      ...cylinder(-0.22, 0, 0.11, 1.0, 0.036, 0.026, 10, mast),
      ...beam([-0.22, 0, 0.96], [-0.14, 0, 0.94], 0.025, mast),
      ...rings
        .slice(1)
        .flatMap((ring, i) =>
          ring.flatMap((pt, j) =>
            quad(
              [rings[i]![j]!, pt, ring[(j + 1) % 12]!, rings[i]![(j + 1) % 12]!],
              i % 2 ? clothB : clothA,
            ),
          ),
        ),
    ];
  },

  // 8. Moss Lanterns: Carved mossy stone garden lantern with warm glowing paper firebox & pagoda cap
  'moss-lanterns': ({ primary, accent, frame }) => {
    const stone = texturedThemeMat(primary, 'stone', 109);
    const base = texturedThemeMat(frame, 'stone', 113);
    const paperGlow = texturedThemeMat(accent, 'glow', 127);
    return [
      ...box([-0.25, -0.25, 0], [0.25, 0.25, 0.12], base),
      ...cylinder(0, 0, 0.12, 0.34, 0.11, 0.15, 12, stone),
      ...box([-0.21, -0.21, 0.33], [0.21, 0.21, 0.42], base),
      ...box([-0.14, -0.14, 0.42], [0.14, 0.14, 0.74], paperGlow),
      ...[-0.14, 0.14].flatMap((x) =>
        [-0.14, 0.14].flatMap((y) => beam([x, y, 0.42], [x, y, 0.75], 0.03, base)),
      ),
      ...cylinder(0, 0, 0.74, 0.93, 0.33, 0.04, 4, stone, { phase: Math.PI / 4 }),
      ...cylinder(0, 0, 0.92, 0.99, 0.055, 0.015, 8, base),
    ];
  },

  // 9. Winter Weir: Carved stone base with alpine snow-gauge post & frost-capped hood
  'winter-weir': ({ primary, accent, frame }) => {
    const stone = texturedThemeMat(frame, 'stone', 131);
    const ice = texturedThemeMat(accent, 'glass', 137);
    const paint = texturedThemeMat(primary, 'metal', 139);
    return [
      ...box([-0.29, -0.22, 0], [0.28, 0.22, 0.13], stone),
      ...box([-0.07, -0.25, 0.13], [0.07, -0.16, 0.93], stone),
      ...box([-0.115, -0.15, 0.18], [0.115, 0.26, 0.91], ice),
      ...[0.3, 0.45, 0.6, 0.76].flatMap((z, i) =>
        box([0.112, -0.05, z], [0.132, 0.22 - (i % 2) * 0.09, z + 0.04], paint),
      ),
      ...box([-0.16, -0.25, 0.9], [0.16, 0.31, 1.0], ice),
    ];
  },

  // 10. Juniper Ridge: Hand-carved bark timber trail totem with wooden bird crest & trail sign
  'juniper-ridge': ({ primary, accent }) => {
    const carved = texturedThemeMat(primary, 'wood', 149);
    const beak = texturedThemeMat(accent, 'wood', 151);
    return [
      ...cylinder(0, 0, 0, 0.44, 0.22, 0.16, 12, propBark),
      ...cylinder(0.04, 0, 0.44, 0.72, 0.21, 0.16, 12, carved),
      ...cylinder(0.15, 0, 0.69, 0.96, 0.135, 0.095, 12, carved),
      ...beam([-0.03, 0, 0.55], [-0.38, 0, 0.75], 0.13, carved),
      ...box([0.22, -0.05, 0.78], [0.36, 0.05, 0.85], beak),
    ];
  },

  // 11. Orchard Fair: Iron-strapped rustic wooden market crate brimming with sculpted harvest jars/fruits!
  'orchard-fair': ({ primary, accent, frame }) => {
    const crate = texturedThemeMat(frame, 'wood', 157);
    const fruitA = texturedThemeMat(primary, 'fabric', 163);
    const fruitB = texturedThemeMat(accent, 'glass', 167);
    return [
      ...box([-0.36, -0.29, 0], [0.36, 0.29, 0.24], crate),
      ...[-0.28, 0.22].flatMap((x) => box([x, -0.305, 0.01], [x + 0.065, 0.305, 0.26], fruitB)),
      ...[-0.22, 0, 0.22].flatMap((x, i) =>
        [-0.14, 0.13].flatMap((y, j) => [
          ...cylinder(x, y, 0.22, 0.46 + j * 0.025, 0.11, 0.095, 12, (i + j) % 2 ? fruitB : fruitA),
          ...smoothDome(
            x,
            y,
            0.45 + j * 0.025,
            0.095,
            0.095,
            0.08,
            (i + j) % 2 ? fruitB : fruitA,
            10,
          ),
        ]),
      ),
    ];
  },

  // 12. Tideglass Reef: Coastal limestone rock cluster bursting with sculpted branching corals
  'tideglass-reef': ({ primary, accent, frame }) => {
    const rock = texturedThemeMat(frame, 'stone', 173);
    const coral = texturedThemeMat(primary, 'stone', 179);
    const tip = texturedThemeMat(accent, 'glow', 181);
    return [
      ...cylinder(0, 0, 0, 0.16, 0.36, 0.28, 14, rock),
      ...[-0.2, -0.09, 0.08, 0.23].flatMap((x, i) => {
        const z = 0.62 + (i % 3) * 0.14;
        const y = i % 2 ? -0.13 : 0.12;
        return [
          ...beam([0, 0, 0.12], [x * 0.6, y * 0.6, z * 0.55], 0.09, coral),
          ...beam([x * 0.6, y * 0.6, z * 0.55], [x, y, z], 0.072, coral),
          ...smoothDome(x, y, z - 0.02, 0.08, 0.08, 0.065, tip, 10),
        ];
      }),
    ];
  },
};

export function wayfinder({ primary, accent, frame }: ThemeMaterials): Mesh {
  const postMat = texturedThemeMat(frame, 'wood', 191);
  const trimMat = texturedThemeMat(accent, 'metal', 193);
  const boardMat = texturedThemeMat(primary, 'wood', 197);
  return [
    // Stepped stone footing plinth
    ...box([-0.14, -0.34, 0], [0.14, 0.34, 0.08], texturedThemeMat(frame, 'stone', 199)),
    ...box([-0.11, -0.3, 0.08], [0.11, 0.3, 0.15], postMat),
    // Twin turned posts with finials
    ...[-0.25, 0.25].flatMap((y) => [
      ...cylinder(0, y, 0.14, 0.86, 0.048, 0.042, 10, postMat),
      ...cylinder(0, y, 0.85, 0.91, 0.055, 0.025, 10, trimMat),
    ]),
    // Molded hanging signboard with cornice cap
    ...box([-0.065, -0.33, 0.48], [0.065, 0.33, 0.87], trimMat),
    ...box([-0.082, -0.28, 0.53], [0.082, 0.28, 0.82], boardMat),
    ...box([-0.095, -0.35, 0.86], [0.095, 0.35, 0.92], postMat),
  ];
}

export function fernspring({ primary, accent, frame }: ThemeMaterials, animationFrame = 0): Mesh {
  const basinStone = texturedThemeMat(frame, 'stone', 211);
  const spoutMat = texturedThemeMat(primary, 'stone', 223);
  const rimAccent = texturedThemeMat(accent, 'stone', 227);
  const mesh: Mesh = [
    // Stepped circular carved stone fountain basin with hollow-rim look & rippled turquoise water!
    ...cylinder(0, 0, 0, 0.07, 0.45, 0.43, 18, basinStone),
    ...cylinder(0, 0, 0.07, 0.175, 0.42, 0.42, 18, rimAccent),
    ...cylinder(0, 0, 0.145, 0.182, 0.355, 0.355, 18, waterPoolMat),
    // Sculpted tiered central stone fountain spout
    ...cylinder(0, 0, 0.16, 0.25, 0.13, 0.095, 14, spoutMat),
    ...cylinder(0, 0, 0.25, 0.36, 0.09, 0.07, 14, basinStone),
    ...cylinder(0, 0, 0.35, 0.39, 0.11, 0.085, 14, rimAccent),
    // Four lush botanical fern tufts nestled cleanly at the stone basin rim!
    ...[0, 1.57, 3.14, 4.71].flatMap((a, idx) =>
      leafCluster(
        [Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.2],
        [0.095, 0.09, 0.065],
        propFoliageSun,
        propFoliageDeep,
        780 + idx,
        7,
      ),
    ),
  ];
  // 4 lively animated parabolic glistening water jets + splash rings!
  for (let jet = 0; jet < 4; jet++) {
    const theta = (jet * Math.PI) / 2 + Math.PI / 4;
    for (let bead = 0; bead < 9; bead++) {
      const t = (bead + ((animationFrame + jet * 2) % 8) / 8) / 9;
      const radius = 0.05 + t * 0.31;
      const z = 0.36 + 1.88 * t * (1 - t) - 0.16 * t;
      mesh.push(
        ...cylinder(
          radius * Math.cos(theta),
          radius * Math.sin(theta),
          z,
          z + 0.052,
          0.032,
          0.024,
          8,
          waterJetMat,
        ),
      );
    }
    mesh.push(
      ...cylinder(
        0.3 * Math.cos(theta),
        0.3 * Math.sin(theta),
        0.18,
        0.192,
        0.055,
        0.055,
        8,
        waterJetMat,
      ),
    );
  }
  return mesh;
}

export function queueMonitor(_colors: ThemeMaterials, animationFrame = 0): Mesh {
  // Sleek Moonseed Station holographic aerospace queue monitor (live 4-frame animation!)
  const screenTilt = -0.14;
  const pivotZ = 0.64;
  const housing = rotateY(
    box([-0.078, -0.31, 0.44], [0.078, 0.31, 0.9], monitorChassis),
    screenTilt,
    0,
    pivotZ,
  );
  const bezel = rotateY(
    box([-0.082, -0.29, 0.46], [0.082, 0.29, 0.88], monitorAlloy),
    screenTilt,
    0,
    pivotZ,
  );
  const glass = translateMesh(
    rotateY(
      box([-0.004, -0.255, 0.5], [0.004, 0.255, 0.84], monitorScreenGlow),
      screenTilt,
      0,
      pivotZ,
    ),
    0.081,
    0,
    0,
  );
  // Animated telemetry scanline + data readout bars (clearly changes across all 4 frames!)
  const scanZ = 0.545 + animationFrame * 0.058;
  const scanBar = translateMesh(
    rotateY(
      box([-0.004, -0.21, scanZ], [0.004, 0.21, scanZ + 0.034], monitorScanBar),
      screenTilt,
      0,
      pivotZ,
    ),
    0.088,
    0,
    0,
  );
  const miniBar = translateMesh(
    rotateY(
      box([-0.004, -0.21, 0.77], [0.004, -0.05 + animationFrame * 0.07, 0.805], monitorScanBar),
      screenTilt,
      0,
      pivotZ,
    ),
    0.088,
    0,
    0,
  );
  return [
    // Bolted circular titanium base & aerodynamic pylon column
    ...cylinder(0, 0, 0, 0.065, 0.24, 0.21, 14, monitorChassis),
    ...cylinder(0, 0, 0.065, 0.16, 0.18, 0.11, 14, monitorAlloy),
    ...beam([0, 0, 0.14], [-0.02, 0, 0.64], 0.095, monitorAlloy),
    ...beam([0.04, 0, 0.14], [0.02, 0, 0.46], 0.032, monitorChassis),
    ...housing,
    ...bezel,
    ...glass,
    ...scanBar,
    ...miniBar,
    // Top telemetry antenna & glowing cyan beacon
    ...cylinder(-0.04, 0.22, 0.88, 1.0, 0.016, 0.01, 8, monitorAlloy),
    ...cylinder(-0.04, 0.22, 0.99, 1.03, 0.024, 0.022, 8, monitorScanBar),
  ];
}

export function linkedBeams(points: readonly Vec3[], width: number, mat: Material): Mesh {
  return points.slice(1).flatMap((point, i) => beam(points[i]!, point, width, mat));
}
