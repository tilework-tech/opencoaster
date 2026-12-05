import { terrainMeshTriangles } from '../../../src/render/terrain-geometry';
import { box, material, PHYSICAL_Z, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp, worldRamp } from '../palette';

function texturedSoilMaterial(): Material {
  const colors = ramp('dirt');
  const shades = worldRamp(colors);
  return material(colors, {
    shader: ([x, y], level) => {
      const gx = Math.floor((x + 0.5) * 42);
      const gy = Math.floor((y + 0.5) * 42);
      const grain = hash2(gx, gy, 37);
      const clod = hash2(gx >> 1, gy >> 1, 13);
      // Darker moist shadow near the edging border.
      const edgeDist = Math.min(0.5 - Math.abs(x), 0.5 - Math.abs(y));
      const borderShadow = edgeDist < 0.09 ? -1.4 : 0;
      const idx = Math.round(
        level * 2 - 2.2 + borderShadow + (grain - 0.5) * 2.2 + (clod - 0.5) * 1.4,
      );
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

function stoneEdgeMaterial(): Material {
  const colors = ramp('stone');
  const shades = worldRamp(colors);
  return material(colors, {
    finish: 'masonry',
    shader: ([x, y], level) => {
      // Segmented cut-stone edging blocks along all four sides.
      const along = Math.abs(x) > Math.abs(y) ? y : x;
      const block = (along + 0.5) * 6;
      const frac = block - Math.floor(block);
      const joint = frac < 0.09 || frac > 0.91 ? -2.4 : frac < 0.2 ? 1.0 : 0;
      const tone = (hash2(Math.floor(block), Math.round(x * 4 + y * 4), 29) - 0.5) * 2.2;
      const idx = Math.round(level * 2 - 1 + joint + tone);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

function timberEdgeMaterial(): Material {
  const colors = ramp('wood');
  const shades = worldRamp(colors);
  return material(colors, {
    finish: 'wood',
    shader: ([x, y], level) => {
      const along = Math.abs(x) > Math.abs(y) ? y : x;
      const across = Math.abs(x) > Math.abs(y) ? x : y;
      const grain = hash2(Math.floor((along + 0.5) * 28), Math.floor((across + 0.5) * 48), 61);
      const peg = Math.abs((((along + 0.5) * 3) % 1) - 0.5) < 0.06 ? -1.8 : 0;
      const idx = Math.round(level * 2 - 1 + peg + (grain - 0.5) * 2.0);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

const SOIL = texturedSoilMaterial();
const STONE_EDGE = stoneEdgeMaterial();
const TIMBER_EDGE = timberEdgeMaterial();
const CORNER_CAP_STONE = material(ramp('paving'), { finish: 'masonry', levelBias: 1 });
const CORNER_CAP_WOOD = material(ramp('timber'), { finish: 'wood' });

const LEAF_DARK = material(ramp('green'), { fixedLevel: 1 });
const LEAF_MID = material(ramp('green'), { fixedLevel: 2 });
const LEAF_BRIGHT = material(ramp('grass'), { fixedLevel: 3 });

const PRIMARY_RAMPS = ['pink', 'orange', 'blue', 'purple'] as const;
const SECONDARY_RAMPS = ['white', 'yellow', 'foam', 'pink'] as const;
const EYE_RAMPS = ['yellow', 'white', 'yellow', 'yellow'] as const;

const CORNERS: readonly Vec3[] = [
  [-0.5, -0.5, 0],
  [0.5, -0.5, 0],
  [0.5, 0.5, 0],
  [-0.5, 0.5, 0],
];

const EDGE_WIDTH = 0.052;
const EDGE_HEIGHT = 0.038;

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
 * Sculpted rosette blossom sitting strictly inside the tile bounds and conforming to sloped ground.
 */
function blossomCluster(
  cx: number,
  cy: number,
  zAt: (x: number, y: number) => number,
  stemHeight: number,
  petalRadius: number,
  petalMat: Material,
  eyeMat: Material,
  leafMat: Material,
): Mesh {
  const pt = (x: number, y: number, dz: number): Vec3 => {
    const clX = Math.max(-0.46, Math.min(0.46, x));
    const clY = Math.max(-0.46, Math.min(0.46, y));
    return [clX, clY, zAt(clX, clY) + dz];
  };
  const out: Mesh = [];

  // Basal leafy rosette conforming to the local slope so no vertex ever dips below the tile.
  const leafSpan = petalRadius * 1.35;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + (cx * 7 + cy * 11);
    const lx = cx + Math.cos(a) * leafSpan;
    const ly = cy + Math.sin(a) * leafSpan;
    const px = -Math.sin(a) * leafSpan * 0.45;
    const py = Math.cos(a) * leafSpan * 0.45;
    out.push(
      ...polygon(
        [
          pt(cx, cy, 0.012),
          pt(cx + Math.cos(a) * leafSpan * 0.5 + px, cy + Math.sin(a) * leafSpan * 0.5 + py, 0.04),
          pt(lx, ly, 0.022),
          pt(cx + Math.cos(a) * leafSpan * 0.5 - px, cy + Math.sin(a) * leafSpan * 0.5 - py, 0.04),
        ],
        i % 2 === 0 ? leafMat : LEAF_DARK,
      ),
    );
  }

  // Stem + bold multi-petal 3D blossom cluster + crisp contrasting center eye, all over zAt.
  const z0 = zAt(cx, cy);
  const top = z0 + stemHeight;
  out.push(...box([cx - 0.009, cy - 0.009, z0 + 0.012], [cx + 0.009, cy + 0.009, top], LEAF_MID));
  // Full 3D blossom core box so primary flower hues read boldly from all 4 dimetric views.
  const coreR = petalRadius * 0.72;
  out.push(
    ...box([cx - coreR, cy - coreR, top - 0.006], [cx + coreR, cy + coreR, top + 0.032], petalMat),
  );
  const petals = 6;
  const ring: Vec3[] = Array.from({ length: petals }, (_, i) => {
    const a = (i / petals) * Math.PI * 2 + 0.3;
    return pt(cx + Math.cos(a) * petalRadius, cy + Math.sin(a) * petalRadius, stemHeight + 0.028);
  });
  for (let i = 0; i < petals; i++) {
    const next = ring[(i + 1) % petals]!;
    out.push(...polygon([pt(cx, cy, stemHeight + 0.01), ring[i]!, next], petalMat));
  }
  const eyeR = petalRadius * 0.24;
  out.push(
    ...box([cx - eyeR, cy - eyeR, top + 0.024], [cx + eyeR, cy + eyeR, top + 0.038], eyeMat),
  );
  return out;
}

/** A terrain-conforming flowerbed with dressed stone or timber edging, lush basal foliage, and varied blossom clusters. */
export function flowerBedMesh(variant: number, slopeMask = 0, view = 0): Mesh {
  const v = ((variant % 4) + 4) % 4;
  const primaryBright = material(ramp(PRIMARY_RAMPS[v]!), { fixedLevel: 4 });
  const primaryRich = material(ramp(PRIMARY_RAMPS[v]!), { fixedLevel: 3 });
  const secondary = material(ramp(SECONDARY_RAMPS[v]!), { fixedLevel: 3 });
  const eye = material(ramp(EYE_RAMPS[v]!), { fixedLevel: 4 });
  const useTimber = v === 1 || v === 3;
  const edgeMat = useTimber ? TIMBER_EDGE : STONE_EDGE;
  const cornerMat = useTimber ? CORNER_CAP_WOOD : CORNER_CAP_STONE;

  const triangles = terrainMeshTriangles(view);
  const diagonal = triangles[0].filter((corner) => triangles[1].includes(corner));
  const centerHeight = diagonal.reduce((sum, corner) => sum + ((slopeMask >> corner) & 1), 0) / 2;
  const zAt = (x: number, y: number): number =>
    (surfaceHeight(x, y, slopeMask, view) - centerHeight) / PHYSICAL_Z + SOIL_LIFT;
  const point = (x: number, y: number, z = 0): Vec3 => [x, y, z + zAt(x, y)];

  // Terrain-following textured loam soil base.
  const soil: Mesh = triangles.map((corners) => ({
    v: corners.map((corner) => {
      const [x, y] = CORNERS[corner]!;
      return point(x, y);
    }) as unknown as Mesh[number]['v'],
    material: SOIL,
  }));
  const bed: Mesh = [...soil];

  // Helper for slope-conforming prisms whose base rests cleanly on the terrain at all four corners.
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

  // Substantial 3D raised stone or timber curbing following the terrain slope along all 4 edges.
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

  // Decorative slope-conforming corner stone blocks / timber corner pegs.
  for (const [cx, cy] of [
    [-0.452, -0.452],
    [0.452, -0.452],
    [0.452, 0.452],
    [-0.452, 0.452],
  ] as const) {
    slopePrism(cx - 0.032, cy - 0.032, cx + 0.032, cy + 0.032, 0, EDGE_HEIGHT + 0.016, cornerMat);
  }

  // Slope-conforming low moss/foliage cushion mounds nestled inside the curb.
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const mx = -0.29 + col * 0.193 + ((row + v) % 2) * 0.02;
      const my = -0.29 + row * 0.193 + ((col + v) % 2) * 0.018;
      const leafTone = (row + col + v) % 3 === 0 ? LEAF_BRIGHT : LEAF_DARK;
      slopePrism(mx - 0.08, my - 0.08, mx + 0.08, my + 0.08, 0.002, 0.036, leafTone);
    }
  }

  // Multi-layered botanical flower clusters with distinct parterre arrangements per variant.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const jx = (((row * 13 + col * 7 + v * 5) % 5) - 2) * 0.011;
      const jy = (((row * 5 + col * 11 + v * 3) % 5) - 2) * 0.011;
      const x = Math.max(-0.35, Math.min(0.35, -0.31 + col * 0.155 + jx));
      const y = Math.max(-0.35, Math.min(0.35, -0.31 + row * 0.155 + jy));
      const dist = Math.hypot(x, y);

      // Variant-specific garden layout: bold primary floral beds with subtle contrasting accents.
      let isAccent: boolean;
      if (v === 0) isAccent = dist < 0.12;
      else if (v === 1) isAccent = (row + col) % 4 === 0;
      else if (v === 2) isAccent = row === 2 && col === 2;
      else isAccent = (row * 3 + col) % 5 === 0;

      const petalMat = isAccent ? secondary : (row + col) % 2 === 0 ? primaryBright : primaryRich;
      const leafMat = (row + col + v) % 2 === 0 ? LEAF_BRIGHT : LEAF_MID;
      // Gently mound taller blooms toward the center while staying strictly below the 8px crown limit.
      const heightBoost = Math.max(0, 0.036 - dist * 0.075);
      const stemHeight = 0.07 + heightBoost + ((row * 7 + col * 3 + v) % 3) * 0.012;
      const petalRadius = 0.048 + (isAccent ? 0.006 : 0);

      bed.push(...blossomCluster(x, y, zAt, stemHeight, petalRadius, petalMat, eye, leafMat));
    }
  }

  return bed;
}
