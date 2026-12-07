import { terrainMeshTriangles } from '../../../src/render/terrain-geometry';
import { box, material, PHYSICAL_Z, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { botanicalFoliageMaterial } from './botanical-trees';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function texturedSoilMaterial(): Material {
  return material(ramp('dirt'), {
    rgbShader: ([x, y]) => {
      const gx = Math.floor((x + 0.5) * 48);
      const gy = Math.floor((y + 0.5) * 48);
      const grain = hash2(gx, gy, 37) - 0.5;
      const clod = hash2(gx >> 1, gy >> 1, 13) - 0.5;
      const edgeDist = Math.min(0.5 - Math.abs(x), 0.5 - Math.abs(y));
      const borderShadow = edgeDist < 0.09 ? -18 : 0;
      const d = borderShadow + grain * 24 + clod * 16;
      return [clampByte(66 + d), clampByte(48 + d * 0.82), clampByte(34 + d * 0.68)];
    },
  });
}

function stoneEdgeMaterial(): Material {
  return material(ramp('stone'), {
    finish: 'masonry',
    rgbShader: ([x, y]) => {
      const along = Math.abs(x) > Math.abs(y) ? y : x;
      const block = (along + 0.5) * 6;
      const frac = block - Math.floor(block);
      const joint = frac < 0.1 || frac > 0.9 ? -38 : frac < 0.22 ? 14 : 0;
      const tone = (hash2(Math.floor(block), Math.round(x * 4 + y * 4), 29) - 0.5) * 26;
      return [
        clampByte(178 + joint + tone),
        clampByte(172 + joint + tone * 0.95),
        clampByte(156 + joint * 0.8 + tone * 0.85),
      ];
    },
  });
}

function timberEdgeMaterial(): Material {
  return material(ramp('wood'), {
    finish: 'wood',
    rgbShader: ([x, y]) => {
      const along = Math.abs(x) > Math.abs(y) ? y : x;
      const across = Math.abs(x) > Math.abs(y) ? x : y;
      const grain =
        (hash2(Math.floor((along + 0.5) * 32), Math.floor((across + 0.5) * 52), 61) - 0.5) * 24;
      const peg = Math.abs((((along + 0.5) * 3) % 1) - 0.5) < 0.06 ? -26 : 0;
      return [
        clampByte(132 + peg + grain),
        clampByte(92 + peg * 0.85 + grain * 0.82),
        clampByte(58 + peg * 0.7 + grain * 0.65),
      ];
    },
  });
}

function petalMaterial(fallbackRamp: string, base: Rgb, seed: number): Material {
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const n = (hash2(Math.floor(x * 58 + z * 28), Math.floor(y * 58), seed) - 0.5) * 22;
      const lit = 0.76 + sun * 0.36;
      return [
        clampByte((base[0] + n) * lit),
        clampByte((base[1] + n * 0.9) * lit),
        clampByte((base[2] + n * 0.85) * lit),
      ];
    },
  });
}

const SOIL = texturedSoilMaterial();
const STONE_EDGE = stoneEdgeMaterial();
const TIMBER_EDGE = timberEdgeMaterial();
const CORNER_CAP_STONE = material(ramp('paving'), { finish: 'masonry', levelBias: 0.4 });
const CORNER_CAP_WOOD = material(ramp('timber'), { finish: 'wood', levelBias: 0.2 });

// Harmonized PR #340 botanical olive-emerald foliage mats for dense lush flower-bed undergrowth!
const LEAF_SHADOW = botanicalFoliageMaterial('green', [15, 26, 15], [28, 46, 26], [48, 74, 41], {
  seed: 1301,
  zMin: -0.25,
  zMax: 0.35,
  freq: 20.0,
  canopyR: 0.5,
  fringe: 0,
  shadeShift: -0.18,
});
const LEAF_MID = botanicalFoliageMaterial('green', [20, 35, 20], [44, 70, 39], [78, 114, 60], {
  seed: 1302,
  zMin: -0.25,
  zMax: 0.35,
  freq: 20.5,
  canopyR: 0.5,
  fringe: 0,
});
const LEAF_SUN = botanicalFoliageMaterial('grass', [26, 44, 24], [56, 86, 46], [98, 138, 72], {
  seed: 1303,
  zMin: -0.25,
  zMax: 0.35,
  freq: 21.0,
  canopyR: 0.5,
  fringe: 0,
  shadeShift: 0.08,
});

interface GardenPalette {
  primary: Material;
  mid: Material;
  accent: Material;
  eye: Material;
}

// Grounded, naturalistic English cottage-garden floral palettes (zero neon polka-dots!).
const GARDEN_PALETTES: readonly GardenPalette[] = [
  // Variant 0: Soft Cottage Rose, Blush & Ivory Cream
  {
    primary: petalMaterial('pink', [216, 134, 154], 1401),
    mid: petalMaterial('pink', [184, 92, 116], 1402),
    accent: petalMaterial('white', [240, 232, 216], 1403),
    eye: petalMaterial('yellow', [224, 180, 68], 1404),
  },
  // Variant 1: Sunlit Marigold, Warm Terracotta & Buttercream
  {
    primary: petalMaterial('orange', [226, 146, 50], 1411),
    mid: petalMaterial('brick', [190, 84, 46], 1412),
    accent: petalMaterial('yellow', [238, 206, 100], 1413),
    eye: petalMaterial('wood', [104, 60, 32], 1414),
  },
  // Variant 2: Delphinium Periwinkle, Sky Blue & Pearl White
  {
    primary: petalMaterial('blue', [104, 142, 208], 1421),
    mid: petalMaterial('blue', [74, 106, 178], 1422),
    accent: petalMaterial('white', [238, 242, 248], 1423),
    eye: petalMaterial('yellow', [228, 196, 92], 1424),
  },
  // Variant 3: Woodland Lavender, Dusty Plum & Warm Cream
  {
    primary: petalMaterial('purple', [152, 116, 190], 1431),
    mid: petalMaterial('pink', [176, 102, 142], 1432),
    accent: petalMaterial('white', [242, 234, 220], 1433),
    eye: petalMaterial('yellow', [224, 186, 78], 1434),
  },
];

const CORNERS: readonly Vec3[] = [
  [-0.5, -0.5, 0],
  [0.5, -0.5, 0],
  [0.5, 0.5, 0],
  [-0.5, 0.5, 0],
];

const EDGE_WIDTH = 0.056;
const EDGE_HEIGHT = 0.042;

/**
 * The bed rests on the terrain rather than in it: one screen pixel up, like a path surface, so the
 * soil is always nearer the camera than the ground under it.
 */
export const FLOWER_BED_LIFT_PX = 1;
const SOIL_LIFT = FLOWER_BED_LIFT_PX / 16 / PHYSICAL_Z;

function surfaceHeight(x: number, y: number, slopeMask: number, view: number): number {
  const pointX = x + 0.5;
  const pointY = y + 0.5;
  const heights = CORNERS.map((_, corner) => (slopeMask >> corner) & 1);
  for (const triangle of terrainMeshTriangles(view)) {
    const [a, b, c] = triangle.map((index) => CORNERS[index]!);
    const denominator = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const wa =
      ((b[1] - c[1]) * (pointX - (c[0] + 0.5)) + (c[0] - b[0]) * (pointY - (c[1] + 0.5))) /
      denominator;
    const wb =
      ((c[1] - a[1]) * (pointX - (c[0] + 0.5)) + (a[0] - c[0]) * (pointY - (c[1] + 0.5))) /
      denominator;
    const wc = 1 - wa - wb;
    if (wa >= -1e-7 && wb >= -1e-7 && wc >= -1e-7)
      return wa * heights[triangle[0]]! + wb * heights[triangle[1]]! + wc * heights[triangle[2]]!;
  }
  throw new Error(`Tile coordinate (${x}, ${y}) is outside the flowerbed surface`);
}

/**
 * Lush double-layered sculpted flower spray & leafy rosette conforming strictly to sloped terrain
 * inside the tile bounds and below the 8px crown height allowance.
 */
function organicFlowerSpray(
  cx: number,
  cy: number,
  zAt: (x: number, y: number) => number,
  stemHeight: number,
  petalRadius: number,
  petalMat: Material,
  eyeMat: Material,
  leafMat: Material,
  rotSeed: number,
): Mesh {
  const pt = (x: number, y: number, dz: number): Vec3 => {
    const clX = Math.max(-0.43, Math.min(0.43, x));
    const clY = Math.max(-0.43, Math.min(0.43, y));
    return [clX, clY, zAt(clX, clY) + dz];
  };
  const out: Mesh = [];

  // Organic multi-blade botanical leafy rosette tucked below the blossom.
  const leafSpan = petalRadius * 1.72;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rotSeed;
    const lx = cx + Math.cos(a) * leafSpan;
    const ly = cy + Math.sin(a) * leafSpan;
    const px = -Math.sin(a) * leafSpan * 0.42;
    const py = Math.cos(a) * leafSpan * 0.42;
    out.push(
      ...polygon(
        [
          pt(cx, cy, 0.015),
          pt(
            cx + Math.cos(a) * leafSpan * 0.52 + px,
            cy + Math.sin(a) * leafSpan * 0.52 + py,
            0.052,
          ),
          pt(lx, ly, 0.02),
          pt(
            cx + Math.cos(a) * leafSpan * 0.52 - px,
            cy + Math.sin(a) * leafSpan * 0.52 - py,
            0.052,
          ),
        ],
        i % 2 === 0 ? leafMat : LEAF_SHADOW,
      ),
    );
  }

  // Cupped sculpted multi-petal botanical blossom with rounded domed pollen center (zero square eye!).
  const z0 = zAt(cx, cy);
  const top = z0 + stemHeight;
  out.push(...box([cx - 0.008, cy - 0.008, z0 + 0.012], [cx + 0.008, cy + 0.008, top], LEAF_MID));

  const petals = 8;
  const centerLow = pt(cx, cy, stemHeight + 0.006);
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + rotSeed * 0.7;
    const aL = a - 0.48;
    const aR = a + 0.48;
    const tipR = petalRadius * (i % 2 === 0 ? 1.15 : 0.98);
    const sideR = petalRadius * 0.84;
    const lift = 0.02 + (i % 2) * 0.01;
    out.push(
      ...polygon(
        [
          centerLow,
          pt(cx + Math.cos(aL) * sideR, cy + Math.sin(aL) * sideR, stemHeight + lift),
          pt(cx + Math.cos(a) * tipR, cy + Math.sin(a) * tipR, stemHeight + lift + 0.006),
          pt(cx + Math.cos(aR) * sideR, cy + Math.sin(aR) * sideR, stemHeight + lift),
        ],
        petalMat,
      ),
    );
  }
  const eyeR = petalRadius * 0.28;
  const eyeRing: Vec3[] = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return pt(cx + Math.cos(a) * eyeR, cy + Math.sin(a) * eyeR, stemHeight + 0.02);
  });
  const eyePeak = pt(cx, cy, stemHeight + 0.034);
  for (let i = 0; i < 6; i++) {
    out.push({ v: [eyeRing[i]!, eyeRing[(i + 1) % 6]!, eyePeak], material: eyeMat });
  }
  return out;
}

/** A terrain-conforming flowerbed with dressed stone or timber edging, botanical foliage mounds & lush floral drifts. */
export function flowerBedMesh(variant: number, slopeMask = 0, view = 0): Mesh {
  const v = ((variant % 4) + 4) % 4;
  const pal = GARDEN_PALETTES[v]!;
  const useTimber = v === 1 || v === 3;
  const edgeMat = useTimber ? TIMBER_EDGE : STONE_EDGE;
  const cornerMat = useTimber ? CORNER_CAP_WOOD : CORNER_CAP_STONE;

  const triangles = terrainMeshTriangles(view);
  const diagonal = triangles[0].filter((corner) => triangles[1].includes(corner));
  const centerHeight = diagonal.reduce((sum, corner) => sum + ((slopeMask >> corner) & 1), 0) / 2;
  const zAt = (x: number, y: number): number =>
    (surfaceHeight(x, y, slopeMask, view) - centerHeight) / PHYSICAL_Z + SOIL_LIFT;
  const point = (x: number, y: number, z = 0): Vec3 => [x, y, z + zAt(x, y)];

  const soil: Mesh = triangles.map((corners) => ({
    v: corners.map((corner) => {
      const [x, y] = CORNERS[corner]!;
      return point(x, y);
    }) as unknown as Mesh[number]['v'],
    material: SOIL,
  }));
  const bed: Mesh = [...soil];

  const slopePrism = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    h0: number,
    h1: number,
    mat: Material,
  ): void => {
    const b0 = point(x0, y0, h0);
    const b1 = point(x1, y0, h0);
    const b2 = point(x1, y1, h0);
    const b3 = point(x0, y1, h0);
    const t0 = point(x0, y0, h1);
    const t1 = point(x1, y0, h1);
    const t2 = point(x1, y1, h1);
    const t3 = point(x0, y1, h1);
    bed.push(
      ...quad([t0, t1, t2, t3], mat),
      ...quad([b0, b1, t1, t0], mat),
      ...quad([b1, b2, t2, t1], mat),
      ...quad([b2, b3, t3, t2], mat),
      ...quad([b3, b0, t0, t3], mat),
    );
  };

  // Dressed stone or pegged cedar curbing conforming cleanly to all 16 terrain slopes.
  const addCurb = (
    start: readonly [number, number],
    end: readonly [number, number],
    inset: readonly [number, number],
  ): void => {
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const x0 = start[0] + (end[0] - start[0]) * t0;
      const y0 = start[1] + (end[1] - start[1]) * t0;
      const x1 = start[0] + (end[0] - start[0]) * t1;
      const y1 = start[1] + (end[1] - start[1]) * t1;
      const [ix, iy] = inset;
      const o0 = point(x0, y0);
      const o1 = point(x1, y1);
      const i1 = point(x1 + ix, y1 + iy);
      const i0 = point(x0 + ix, y0 + iy);
      const lift = ([x, y, z]: Vec3): Vec3 => [x, y, z + EDGE_HEIGHT];
      const topO0 = lift(o0);
      const topO1 = lift(o1);
      const topI1 = lift(i1);
      const topI0 = lift(i0);
      bed.push(
        ...quad([topO0, topO1, topI1, topI0], edgeMat),
        ...quad([o0, o1, topO1, topO0], edgeMat),
        ...quad([i0, topI0, topI1, i1], edgeMat),
      );
    }
  };
  addCurb([-0.488, -0.488], [0.488, -0.488], [0, EDGE_WIDTH]);
  addCurb([0.488, -0.488], [0.488, 0.488], [-EDGE_WIDTH, 0]);
  addCurb([0.488, 0.488], [-0.488, 0.488], [0, -EDGE_WIDTH]);
  addCurb([-0.488, 0.488], [-0.488, -0.488], [EDGE_WIDTH, 0]);

  for (const [cx, cy] of [
    [-0.45, -0.45],
    [0.45, -0.45],
    [0.45, 0.45],
    [-0.45, 0.45],
  ] as const) {
    slopePrism(cx - 0.034, cy - 0.034, cx + 0.034, cy + 0.034, 0, EDGE_HEIGHT + 0.018, cornerMat);
  }

  // Lush rounded two-tier botanical foliage cushions covering ~92% of the soil bed (ZERO pointy pyramids!).
  const foliageCushions: readonly [number, number, number, number][] = [
    [-0.27, -0.26, 0.17, 0.056],
    [0.0, -0.28, 0.18, 0.06],
    [0.27, -0.25, 0.17, 0.056],
    [-0.28, 0.0, 0.18, 0.062],
    [-0.08, -0.06, 0.21, 0.072],
    [0.14, -0.04, 0.2, 0.07],
    [0.28, 0.02, 0.17, 0.06],
    [-0.26, 0.26, 0.17, 0.056],
    [-0.02, 0.27, 0.18, 0.06],
    [0.26, 0.25, 0.17, 0.056],
    [-0.12, 0.12, 0.19, 0.066],
    [0.12, 0.14, 0.19, 0.066],
  ];
  foliageCushions.forEach(([fx, fy, rad, h], idx) => {
    const jx = (hash2(idx, v, 19) - 0.5) * 0.04;
    const jy = (hash2(idx, v, 31) - 0.5) * 0.04;
    const cx = Math.max(-0.33, Math.min(0.33, fx + jx));
    const cy = Math.max(-0.33, Math.min(0.33, fy + jy));
    const topMat = idx % 3 === 0 ? LEAF_SUN : idx % 3 === 1 ? LEAF_MID : LEAF_SHADOW;
    const centerTop = point(cx, cy, h);
    const midRing: Vec3[] = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + idx * 0.5;
      const rx = Math.max(-0.42, Math.min(0.42, cx + Math.cos(a) * rad * 0.62));
      const ry = Math.max(-0.42, Math.min(0.42, cy + Math.sin(a) * rad * 0.62));
      return point(rx, ry, h * 0.78);
    });
    const baseRing: Vec3[] = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + idx * 0.5;
      const rx = Math.max(-0.43, Math.min(0.43, cx + Math.cos(a) * rad));
      const ry = Math.max(-0.43, Math.min(0.43, cy + Math.sin(a) * rad));
      return point(rx, ry, 0.012);
    });
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      bed.push(
        ...quad([baseRing[i]!, baseRing[j]!, midRing[j]!, midRing[i]!], LEAF_SHADOW),
        ...polygon([midRing[i]!, midRing[j]!, centerTop], topMat),
      );
    }
  });

  // 40 lush organically clustered cottage-garden blossoms filling the bed in natural floral drifts!
  const clusterCenters: readonly [number, number, number][] = [
    [-0.24, -0.21, 6],
    [0.18, -0.22, 6],
    [-0.02, -0.02, 10],
    [-0.24, 0.18, 6],
    [0.21, 0.18, 6],
    [0.02, 0.24, 6],
  ];
  let idx = 0;
  for (const [gx, gy, count] of clusterCenters) {
    for (let k = 0; k < count; k++) {
      idx++;
      const ang = hash2(idx, v * 7 + 3, 53) * Math.PI * 2;
      const spread = k === 0 ? 0.016 : 0.048 + hash2(idx, v * 5 + 1, 71) * 0.088;
      const x = Math.max(-0.35, Math.min(0.35, gx + Math.cos(ang) * spread));
      const y = Math.max(-0.35, Math.min(0.35, gy + Math.sin(ang) * spread));
      const dist = Math.hypot(x, y);
      const pick = hash2(idx, v + 11, 89);
      const petalMat = pick < 0.28 ? pal.accent : pick < 0.65 ? pal.primary : pal.mid;
      const leafMat = (idx + v) % 2 === 0 ? LEAF_SUN : LEAF_MID;
      const centerLift = Math.max(0, 0.032 - dist * 0.075);
      const stemHeight = 0.056 + centerLift + hash2(idx, v, 97) * 0.022;
      const petalRadius = 0.046 + hash2(idx, v, 103) * 0.024;
      bed.push(
        ...organicFlowerSpray(
          x,
          y,
          zAt,
          stemHeight,
          petalRadius,
          petalMat,
          pal.eye,
          leafMat,
          idx * 1.3,
        ),
      );
    }
  }

  return bed;
}
