import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID, sceneryFollowsTerrain } from '../sim/map/scenery';
import type { SceneryDefinition } from '../sim/map/scenery';
import { PATH_ADDITION_BROKEN, PATH_QUEUE_TV, PathFlag } from '../sim/map/tile-map';
import { isModularTowerRide } from '../sim/rides/observation-tower';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { stationStyle } from '../sim/rides/station-styles';
import { ANIMAL_UPDATE_STRIDE, AnimalPoseState } from '../sim/zoo/animal-presentation';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { ANIMAL_POSES, animalSpecies, animalState } from './animal-art';
import type { AnimalPose } from './animal-art';
import { renderedScenery } from './barrier-art';
import { worldToPov3D } from './coaster-pov-camera';
import type { Vec3 as PovVec3 } from './coaster-pov-camera';
import { LIT_VERTEX_STRIDE, PovMaterial, terrainHeightAt3D } from './coaster-pov-mesh';
import type { LitMeshData } from './coaster-pov-mesh';
import { pathAdditionGroundZ, pathAdditionPlacements } from './ground-anchor';
import type { Rotation } from './projection';
import type { MapData } from './renderer';
import { rideHutFacingForFootprint, rideSpriteFrame } from './world-art';

import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad } from '../../tools/sprites/mesh';
import type { Material, Mesh, Vec3 as ModelVec3 } from '../../tools/sprites/mesh';
import { PALETTE, ramp } from '../../tools/sprites/palette';
import { animalMesh } from '../../tools/sprites/models/animals';
import { FACILITY_MODELS } from '../../tools/sprites/models/facilities';
import {
  observationTowerBase,
  observationTowerCabin,
  observationTowerShaftSection,
  observationTowerTop,
} from '../../tools/sprites/models/flat-rides';
import {
  launchedFreefallBase,
  launchedFreefallCarriage,
  launchedFreefallShaftSection,
  launchedFreefallTop,
} from '../../tools/sprites/models/flat-rides/launched-freefall';
import {
  rotoDropBase,
  rotoDropRing,
  rotoDropShaftSection,
  rotoDropTop,
} from '../../tools/sprites/models/flat-rides/roto-drop';
import { flowerBedMesh } from '../../tools/sprites/models/flower-bed';
import {
  benchMesh,
  binMesh,
  brokenBenchMesh,
  brokenBinMesh,
  brokenLampMesh,
  lampMesh,
  queueTvMesh,
  shelterMesh,
} from '../../tools/sprites/models/path-additions';
import { RIDE_MODELS } from '../../tools/sprites/models/ride-catalog';
import type { RideModel } from '../../tools/sprites/models/rides';
import { SCENERY_MODELS } from '../../tools/sprites/models/scenery';
import { ellipsoid } from '../../tools/sprites/models/scenery-themes/landmark-mesh';
import { shrubMesh } from '../../tools/sprites/models/shrub';
import { stationHutMesh, themedStationHutMesh } from '../../tools/sprites/models/stations';
import { cactusTreeMesh, palmTreeMesh } from '../../tools/sprites/models/trees';
import { wallMesh, zooWallMesh } from '../../tools/sprites/models/walls';
import type { WallStyle } from '../../tools/sprites/models/walls';

const LEVEL_TO_Y = Z_STEP / TILE_UNITS; // 0.25 tile units per land level
const TOWER_LEVEL_Y_SCALE = LEVEL_TO_Y * PHYSICAL_Z; // Maps 1/PHYSICAL_Z shaft section -> exact LEVEL_TO_Y
const ANIMAL_WORLD_SCALE = 0.85;
const MAX_STATIC_VERTICES = 660_000; // ~220k triangles cap for smooth FPS & SwiftShader safety
const MAX_DYNAMIC_VERTICES = 210_000; // ~70k dynamic triangles cap

/** Compact pre-baked local 3D triangles in model space (Z-up, physical tile units). */
interface BakedLocalMesh {
  /** Interleaved per vertex: lx, ly, lz, nx, ny, nz, r, g, b, mat (10 floats). */
  data: Float32Array;
  vertexCount: number;
}

class LitVertexAccumulator {
  private buf: Float32Array;
  private len = 0;

  constructor(
    initialFloats = 16384,
    private readonly maxFloats = MAX_STATIC_VERTICES * LIT_VERTEX_STRIDE,
  ) {
    this.buf = new Float32Array(initialFloats);
  }

  get vertexCount(): number {
    return this.len / LIT_VERTEX_STRIDE;
  }

  private ensure(extra: number): boolean {
    const needed = this.len + extra;
    if (needed > this.maxFloats) return false;
    if (needed <= this.buf.length) return true;
    let next = this.buf.length * 2;
    while (next < needed) next *= 2;
    next = Math.min(next, this.maxFloats);
    const grown = new Float32Array(next);
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
    return true;
  }

  /**
   * Appends a pre-baked local Z-up mesh transformed into Coaster POV's Y-up 3D world space:
   * - Horizontal `(lx, ly)` rotated by quarter-turn `rot` and scaled by `xyScale`
   * - Vertical `lz` scaled by `yScale`
   * - Optionally tinted on painted surfaces with custom RGB `[tr, tg, tb]`
   */
  appendBaked(
    baked: BakedLocalMesh,
    wx: number,
    wy: number,
    wz: number,
    rot: Rotation,
    xyScale = 1,
    yScale = 1,
    tintRgb?: readonly [number, number, number] | null,
    terrainConform?: MapData | null,
  ): void {
    const floatCount = baked.vertexCount * LIT_VERTEX_STRIDE;
    if (floatCount === 0 || !this.ensure(floatCount)) return;
    const src = baked.data;
    const dst = this.buf;
    let o = this.len;

    const r0 = rot & 3;
    const tr = tintRgb ? tintRgb[0] : 0;
    const tg = tintRgb ? tintRgb[1] : 0;
    const tb = tintRgb ? tintRgb[2] : 0;
    const hasTint = tintRgb != null;

    for (let i = 0; i < floatCount; i += LIT_VERTEX_STRIDE) {
      const lx = src[i]! * xyScale;
      const ly = src[i + 1]! * xyScale;
      const lz = src[i + 2]! * yScale;
      const lnx = src[i + 3]!;
      const lny = src[i + 4]!;
      const lnz = src[i + 5]!;

      let rx: number;
      let ry: number;
      let rnx: number;
      let rny: number;
      if (r0 === 0) {
        rx = lx;
        ry = ly;
        rnx = lnx;
        rny = lny;
      } else if (r0 === 1) {
        rx = -ly;
        ry = lx;
        rnx = -lny;
        rny = lnx;
      } else if (r0 === 2) {
        rx = -lx;
        ry = -ly;
        rnx = -lnx;
        rny = -lny;
      } else {
        rx = ly;
        ry = -lx;
        rnx = lny;
        rny = -lnx;
      }

      const px = wx + rx;
      const pz = wz + ry;
      const py = terrainConform ? terrainHeightAt3D(terrainConform, px, pz) + lz : wy + lz;

      let cr = src[i + 6]!;
      let cg = src[i + 7]!;
      let cb = src[i + 8]!;
      const mat = src[i + 9]!;

      if (hasTint && mat === PovMaterial.Paint) {
        // Tint colorful painted surfaces while preserving neutral whites/darks
        const maxC = Math.max(cr, cg, cb);
        const minC = Math.min(cr, cg, cb);
        const sat = maxC > 0.05 ? (maxC - minC) / maxC : 0;
        if (sat > 0.22) {
          const lum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
          const boost = Math.max(0.45, Math.min(1.25, lum * 1.45));
          cr = Math.min(1, tr * boost);
          cg = Math.min(1, tg * boost);
          cb = Math.min(1, tb * boost);
        }
      }

      dst[o] = px;
      dst[o + 1] = py;
      dst[o + 2] = pz;
      dst[o + 3] = rnx;
      dst[o + 4] = lnz;
      dst[o + 5] = rny;
      dst[o + 6] = cr;
      dst[o + 7] = cg;
      dst[o + 8] = cb;
      dst[o + 9] = mat;
      o += LIT_VERTEX_STRIDE;
    }
    this.len = o;
  }

  finish(): LitMeshData {
    return {
      vertices: this.buf.slice(0, this.len),
      vertexCount: this.len / LIT_VERTEX_STRIDE,
    };
  }
}

// ============================================================================
// MATERIAL EVALUATION & MESH BAKING
// ============================================================================

const RAMP_GREEN = ramp('green');
const RAMP_GRASS = ramp('grass');
const RAMP_WOOD = ramp('wood');
const RAMP_TIMBER = ramp('timber');
const RAMP_STEEL = ramp('steel');
const RAMP_STONE = ramp('stone');
const RAMP_BRICK = ramp('brick');
const RAMP_PAVING = ramp('paving');
const RAMP_GLASS = ramp('glass');
const RAMP_FOAM = ramp('foam');
const RAMP_YELLOW = ramp('yellow');
const RAMP_ORANGE = ramp('orange');
const RAMP_SIGNAL = ramp('signal');
const RAMP_BLUE = ramp('blue');

function classifyMaterial(mat: Material, isTreeFoliageHint: boolean): PovMaterial {
  // Self-illuminated lanterns, fairground bulbs, neon signs, beacons, lit windows
  if (
    mat.fixedLevel !== undefined &&
    mat.fixedLevel >= 3 &&
    (mat.ramp === RAMP_YELLOW ||
      mat.ramp === RAMP_ORANGE ||
      mat.ramp === RAMP_SIGNAL ||
      mat.ramp === RAMP_FOAM ||
      mat.ramp === RAMP_GREEN)
  ) {
    return PovMaterial.Emissive;
  }
  if (mat.finish === 'glass' || mat.ramp === RAMP_GLASS) return PovMaterial.Glass;
  if (mat.finish === 'metal' || mat.ramp === RAMP_STEEL) return PovMaterial.SteelTrack;
  if (mat.finish === 'wood' || mat.ramp === RAMP_WOOD || mat.ramp === RAMP_TIMBER) {
    return PovMaterial.WoodTrack;
  }
  if (
    mat.finish === 'masonry' ||
    mat.ramp === RAMP_STONE ||
    mat.ramp === RAMP_BRICK ||
    mat.ramp === RAMP_PAVING
  ) {
    return PovMaterial.Masonry;
  }
  if (mat.ramp === RAMP_GREEN || mat.ramp === RAMP_GRASS || isTreeFoliageHint) {
    return PovMaterial.Foliage;
  }
  if (mat.ramp === RAMP_BLUE && mat.fixedLevel !== undefined && mat.fixedLevel >= 2) {
    return PovMaterial.WaterChannel;
  }
  return PovMaterial.Paint;
}

function sampleMaterialRgb(
  mat: Material,
  cx: number,
  cy: number,
  cz: number,
  shaderExpectsLevels: boolean,
): [number, number, number] {
  const maxIdx = Math.max(0, mat.ramp.length - 1);
  const level =
    mat.fixedLevel !== undefined
      ? Math.max(0, Math.min(maxIdx, Math.round(mat.fixedLevel)))
      : Math.max(0, Math.min(maxIdx, Math.round(3 + (mat.levelBias ?? 0) * 0.7)));

  let paletteIdx = mat.ramp[level] ?? mat.ramp[0] ?? 0;
  if (mat.shader) {
    try {
      const sampleZ = shaderExpectsLevels ? cz * PHYSICAL_Z : cz;
      const shaded = mat.shader([cx, cy, sampleZ], level);
      if (shaded >= 0 && shaded < PALETTE.length) {
        paletteIdx = shaded;
      }
    } catch {
      // Fallback safely to base ramp index
    }
  }
  const rgb = PALETTE[paletteIdx];
  if (!rgb) return [0.75, 0.75, 0.75];
  return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
}

interface BakeOptions {
  maxTriangles?: number;
  shaderExpectsLevels?: boolean;
  isTreeFoliageHint?: boolean;
}

/**
 * Converts a `tools/sprites/mesh.ts` `Mesh` into a compact, vertex-colored `BakedLocalMesh`
 * with automatic degenerate filtering and optional area-ranked LOD capping for ultra-dense meshes.
 */
function bakeMesh(mesh: Mesh, options: BakeOptions = {}): BakedLocalMesh {
  const maxTris = options.maxTriangles ?? 2800;
  const expectsLevels = options.shaderExpectsLevels ?? false;
  const foliageHint = options.isTreeFoliageHint ?? false;

  // Compute area per triangle to drop degenerates and (if over budget) prune microscopic rivets
  let tris = mesh;
  if (mesh.length > maxTris) {
    const scored: Array<{ idx: number; area: number }> = [];
    for (let i = 0; i < mesh.length; i++) {
      const t = mesh[i]!;
      const a = t.v[0];
      const b = t.v[1];
      const c = t.v[2];
      const e1x = b[0] - a[0];
      const e1y = b[1] - a[1];
      const e1z = b[2] - a[2];
      const e2x = c[0] - a[0];
      const e2y = c[1] - a[1];
      const e2z = c[2] - a[2];
      const cx = e1y * e2z - e1z * e2y;
      const cy = e1z * e2x - e1x * e2z;
      const cz = e1x * e2y - e1y * e2x;
      const area = Math.hypot(cx, cy, cz);
      if (area > 1e-6) scored.push({ idx: i, area });
    }
    scored.sort((a, b) => b.area - a.area);
    const keep = scored.slice(0, maxTris);
    tris = keep.map((item) => mesh[item.idx]!);
  }

  const out = new Float32Array(tris.length * 3 * LIT_VERTEX_STRIDE);
  let o = 0;
  for (let i = 0; i < tris.length; i++) {
    const tri = tris[i]!;
    const a = tri.v[0];
    const b = tri.v[1];
    const c = tri.v[2];
    const e1x = b[0] - a[0];
    const e1y = b[1] - a[1];
    const e1z = b[2] - a[2];
    const e2x = c[0] - a[0];
    const e2y = c[1] - a[1];
    const e2z = c[2] - a[2];
    const crx = e1y * e2z - e1z * e2y;
    const cry = e1z * e2x - e1x * e2z;
    const crz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(crx, cry, crz);
    if (len < 1e-7) continue;
    const inv = 1 / len;
    const nx = crx * inv;
    const ny = cry * inv;
    const nz = crz * inv;

    const midX = (a[0] + b[0] + c[0]) / 3;
    const midY = (a[1] + b[1] + c[1]) / 3;
    const midZ = (a[2] + b[2] + c[2]) / 3;

    const [r, g, bCol] = sampleMaterialRgb(tri.material, midX, midY, midZ, expectsLevels);
    const povMat = classifyMaterial(tri.material, foliageHint);

    // Emit triangle (a, b, c) — LIT_FS flips normals toward camera for double-sided meshes
    out[o] = a[0];
    out[o + 1] = a[1];
    out[o + 2] = a[2];
    out[o + 3] = nx;
    out[o + 4] = ny;
    out[o + 5] = nz;
    out[o + 6] = r;
    out[o + 7] = g;
    out[o + 8] = bCol;
    out[o + 9] = povMat;
    o += LIT_VERTEX_STRIDE;

    out[o] = b[0];
    out[o + 1] = b[1];
    out[o + 2] = b[2];
    out[o + 3] = nx;
    out[o + 4] = ny;
    out[o + 5] = nz;
    out[o + 6] = r;
    out[o + 7] = g;
    out[o + 8] = bCol;
    out[o + 9] = povMat;
    o += LIT_VERTEX_STRIDE;

    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
    out[o + 3] = nx;
    out[o + 4] = ny;
    out[o + 5] = nz;
    out[o + 6] = r;
    out[o + 7] = g;
    out[o + 8] = bCol;
    out[o + 9] = povMat;
    o += LIT_VERTEX_STRIDE;
  }

  return {
    data: o === out.length ? out : out.slice(0, o),
    vertexCount: o / LIT_VERTEX_STRIDE,
  };
}

// ============================================================================
// SCULPTED 3D BASE TREES (conifer, oak, birch, autumn, blossom, topiary)
// Compact (~110-160 tris each) so dense 450-tree forests fly smoothly at 60 FPS!
// ============================================================================

const TRUNK_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const TRUNK_MID = material(ramp('wood'), { finish: 'wood' });
const BIRCH_BARK = material(ramp('white'), { finish: 'wood', levelBias: 1 });
const BIRCH_BAND = material(ramp('asphalt'), { finish: 'wood', levelBias: -1 });
const PINE_DEEP = material(ramp('green'), { levelBias: -2 });
const PINE_MID = material(ramp('green'), { levelBias: -1 });
const PINE_BRIGHT = material(ramp('green'), { levelBias: 0 });
const PINE_TIP = material(ramp('grass'), { levelBias: 0 });
const OAK_DEEP = material(ramp('green'), { levelBias: -1 });
const OAK_MID = material(ramp('green'), { levelBias: 0 });
const OAK_SUN = material(ramp('grass'), { levelBias: 1 });
const BIRCH_LEAF_MID = material(ramp('grass'), { levelBias: 0 });
const BIRCH_LEAF_SUN = material(ramp('grass'), { levelBias: 1 });
const AUTUMN_RED = material(ramp('red'), { levelBias: 0 });
const AUTUMN_ORANGE = material(ramp('orange'), { levelBias: 0 });
const AUTUMN_GOLD = material(ramp('yellow'), { levelBias: 0 });
const BLOSSOM_DEEP = material(ramp('pink'), { levelBias: -1 });
const BLOSSOM_MID = material(ramp('pink'), { levelBias: 0 });
const BLOSSOM_PALE = material(ramp('pink'), { levelBias: 1 });
const TOPIARY_URN = material(ramp('stone'), { finish: 'masonry' });
const TOPIARY_BRASS = material(ramp('yellow'), { finish: 'metal' });

/** Smooth rounded low-poly foliage lobe (~48 tris) for lush, organic deciduous canopies. */
function foliageCluster(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  mat: Material,
  segs = 8,
): Mesh {
  const out: Mesh = [];
  const ring = (scale: number, z: number, twist: number): ModelVec3[] =>
    Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2 + twist;
      return [cx + Math.cos(a) * rx * scale, cy + Math.sin(a) * ry * scale, z] as ModelVec3;
    });
  const botPt: ModelVec3 = [cx, cy, cz - rz];
  const topPt: ModelVec3 = [cx, cy, cz + rz];
  const r0 = ring(0.76, cz - rz * 0.56, 0);
  const r1 = ring(1.0, cz - rz * 0.04, Math.PI / segs);
  const r2 = ring(0.74, cz + rz * 0.58, 0);
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push({ v: [botPt, r0[j]!, r0[i]!], material: mat });
    out.push(...quad([r0[i]!, r0[j]!, r1[j]!, r1[i]!], mat));
    out.push(...quad([r1[i]!, r1[j]!, r2[j]!, r2[i]!], mat));
    out.push({ v: [r2[i]!, r2[j]!, topPt], material: mat });
  }
  return out;
}

/** Tall sculpted evergreen pine / spruce with 5 overlapping scalloped needle whorls (~130 tris). */
function coniferTree3DMesh(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.36, 0.11, 0.075, 6, TRUNK_DARK, { capTop: false }),
    ...cylinder(0, 0, 0.34, 1.55, 0.075, 0.025, 6, TRUNK_MID, { capTop: false }),
  ];
  const tiers: ReadonlyArray<
    readonly [z0: number, z1: number, r0: number, r1: number, mat: Material, phase: number]
  > = [
    [0.24, 0.78, 0.48, 0.18, PINE_DEEP, 0.0],
    [0.58, 1.14, 0.42, 0.15, PINE_MID, 0.38],
    [0.92, 1.48, 0.34, 0.11, PINE_MID, 0.76],
    [1.24, 1.78, 0.25, 0.06, PINE_BRIGHT, 0.2],
    [1.56, 2.08, 0.16, 0.005, PINE_TIP, 0.55],
  ];
  for (const [z0, z1, r0, r1, mat, phase] of tiers) {
    out.push(
      ...cylinder(0, 0, z0, z1, r0, r1, 7, mat, {
        capTop: false,
        capBottom: true,
        phase,
      }),
    );
  }
  return out;
}

/** Broad-crowned park oak tree with buttressed trunk, forked limbs, and 6 lush crown lobes (~150 tris). */
function oakTree3DMesh(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.25, 0.16, 0.11, 6, TRUNK_DARK, { capTop: false }),
    ...cylinder(0, 0, 0.24, 0.84, 0.11, 0.08, 6, TRUNK_MID, { capTop: false }),
    ...beam([0, 0, 0.68], [0.22, 0.14, 1.04], 0.065, TRUNK_DARK),
    ...beam([0, 0, 0.72], [-0.21, -0.12, 1.06], 0.06, TRUNK_DARK),
    ...beam([0, 0, 0.74], [-0.08, 0.22, 1.02], 0.055, TRUNK_DARK),
    ...foliageCluster(-0.22, -0.14, 1.06, 0.32, 0.3, 0.26, OAK_DEEP),
    ...foliageCluster(0.24, -0.1, 1.08, 0.31, 0.29, 0.25, OAK_DEEP),
    ...foliageCluster(0.02, 0.24, 1.1, 0.33, 0.3, 0.26, OAK_MID),
    ...foliageCluster(-0.18, 0.16, 1.24, 0.28, 0.27, 0.24, OAK_MID),
    ...foliageCluster(0.18, 0.1, 1.26, 0.29, 0.27, 0.24, OAK_SUN),
    ...foliageCluster(0.0, 0.0, 1.42, 0.3, 0.28, 0.24, OAK_SUN),
  ];
  return out;
}

/** Tall slender silver birch with white bark, dark horizontal bands, and airy sunlit foliage (~140 tris). */
function birchTree3DMesh(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 1.22, 0.075, 0.042, 6, BIRCH_BARK, { capTop: false }),
    ...cylinder(0, 0, 0.28, 0.33, 0.072, 0.07, 6, BIRCH_BAND, { capTop: false }),
    ...cylinder(0, 0, 0.62, 0.66, 0.064, 0.062, 6, BIRCH_BAND, { capTop: false }),
    ...cylinder(0, 0, 0.94, 0.98, 0.055, 0.053, 6, BIRCH_BAND, { capTop: false }),
    ...beam([0, 0, 0.85], [0.16, 0.1, 1.3], 0.032, BIRCH_BARK),
    ...beam([0, 0, 0.92], [-0.15, -0.11, 1.36], 0.03, BIRCH_BARK),
    ...foliageCluster(-0.15, -0.1, 1.26, 0.24, 0.22, 0.24, OAK_MID),
    ...foliageCluster(0.16, 0.1, 1.32, 0.24, 0.23, 0.26, BIRCH_LEAF_MID),
    ...foliageCluster(-0.08, 0.15, 1.54, 0.23, 0.22, 0.25, BIRCH_LEAF_MID),
    ...foliageCluster(0.1, -0.1, 1.62, 0.22, 0.21, 0.25, BIRCH_LEAF_SUN),
    ...foliageCluster(0.0, 0.02, 1.84, 0.21, 0.2, 0.24, BIRCH_LEAF_SUN),
  ];
  return out;
}

/** Fiery crimson, burnt-orange, and golden-amber autumn maple tree (~150 tris). */
function autumnTree3DMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.24, 0.14, 0.1, 6, TRUNK_DARK, { capTop: false }),
    ...cylinder(0, 0, 0.22, 0.84, 0.1, 0.07, 6, TRUNK_MID, { capTop: false }),
    ...beam([0, 0, 0.68], [0.2, 0.14, 1.02], 0.055, TRUNK_DARK),
    ...beam([0, 0, 0.72], [-0.2, -0.1, 1.04], 0.055, TRUNK_DARK),
    ...foliageCluster(-0.22, -0.12, 1.06, 0.31, 0.29, 0.25, AUTUMN_RED),
    ...foliageCluster(0.22, -0.1, 1.08, 0.3, 0.28, 0.25, AUTUMN_ORANGE),
    ...foliageCluster(0.0, 0.22, 1.12, 0.32, 0.29, 0.25, AUTUMN_RED),
    ...foliageCluster(-0.16, 0.14, 1.28, 0.27, 0.26, 0.23, AUTUMN_ORANGE),
    ...foliageCluster(0.16, 0.08, 1.3, 0.27, 0.26, 0.23, AUTUMN_GOLD),
    ...foliageCluster(0.0, 0.0, 1.44, 0.28, 0.27, 0.23, AUTUMN_GOLD),
  ];
}

/** Spring cherry blossom tree with graceful forked boughs and pink blossom clouds (~150 tris). */
function blossomTree3DMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.24, 0.13, 0.095, 6, TRUNK_DARK, { capTop: false }),
    ...cylinder(0, 0, 0.22, 0.82, 0.095, 0.068, 6, TRUNK_DARK, { capTop: false }),
    ...beam([0, 0, 0.66], [0.22, 0.12, 1.0], 0.052, TRUNK_DARK),
    ...beam([0, 0, 0.7], [-0.2, -0.12, 1.02], 0.05, TRUNK_DARK),
    ...foliageCluster(-0.22, -0.12, 1.04, 0.31, 0.29, 0.24, BLOSSOM_DEEP),
    ...foliageCluster(0.22, -0.08, 1.06, 0.3, 0.28, 0.24, BLOSSOM_MID),
    ...foliageCluster(0.02, 0.22, 1.1, 0.31, 0.29, 0.24, BLOSSOM_MID),
    ...foliageCluster(-0.14, 0.14, 1.24, 0.27, 0.25, 0.22, BLOSSOM_PALE),
    ...foliageCluster(0.16, 0.08, 1.26, 0.27, 0.25, 0.22, BLOSSOM_PALE),
    ...foliageCluster(0.0, 0.0, 1.4, 0.28, 0.26, 0.22, BLOSSOM_PALE),
  ];
}

/** Neatly clipped ornamental tiered garden topiary in a stone planter urn (~130 tris). */
function topiaryTree3DMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.18, 0.16, 0.21, 8, TOPIARY_URN, { capTop: true }),
    ...cylinder(0, 0, 0.18, 0.24, 0.23, 0.23, 8, TOPIARY_URN, { capTop: true }),
    ...cylinder(0, 0, 0.22, 1.36, 0.055, 0.04, 6, TRUNK_DARK, { capTop: false }),
    ...ellipsoid([0, 0, 0.56], [0.27, 0.27, 0.23], OAK_DEEP, 8),
    ...ellipsoid([0, 0, 0.96], [0.21, 0.21, 0.19], OAK_MID, 8),
    ...cylinder(0, 0, 1.14, 1.46, 0.16, 0.01, 8, OAK_SUN, { capTop: false, capBottom: true }),
    ...polygon(
      [
        [0, 0, 1.54],
        [0.03, 0, 1.46],
        [0, 0.03, 1.46],
      ],
      TOPIARY_BRASS,
    ),
    ...box([-0.025, -0.025, 1.45], [0.025, 0.025, 1.5], TOPIARY_BRASS),
  ];
}

// ============================================================================
// MODEL REGISTRY & CACHES
// ============================================================================

const BASE_TREE_BUILDERS: Readonly<Record<string, () => Mesh>> = {
  'tree-conifer': coniferTree3DMesh,
  'tree-oak': oakTree3DMesh,
  'tree-birch': birchTree3DMesh,
  'tree-autumn': autumnTree3DMesh,
  'tree-blossom': blossomTree3DMesh,
  'tree-topiary': topiaryTree3DMesh,
  'tree-palm': palmTreeMesh,
  'tree-cactus': cactusTreeMesh,
};

const WALL_STYLES = new Set<WallStyle>(['hedge', 'wooden-fence', 'stone-fence', 'park-fence']);

const RIDE_MODEL_BY_SLUG = new Map<string, RideModel>();
for (const model of RIDE_MODELS) {
  const slug = model.key.replace(/^rides\//, '');
  RIDE_MODEL_BY_SLUG.set(slug, model);
}

const FACILITY_BY_SLUG = new Map<string, (typeof FACILITY_MODELS)[number]>();
for (const fac of FACILITY_MODELS) {
  const slug = fac.key.replace(/^facilities\//, '');
  FACILITY_BY_SLUG.set(slug, fac);
}

function rideSlug(type: RideType): string {
  const def = RIDE_CATALOG[type];
  return def ? def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '';
}

const POSE_FOR_STATE: Readonly<Partial<Record<number, AnimalPose>>> = {
  [AnimalPoseState.Idle]: 'idle',
  [AnimalPoseState.Walking]: 'walk',
  [AnimalPoseState.Eating]: 'eat',
  [AnimalPoseState.Sleeping]: 'sleep',
  [AnimalPoseState.Stalking]: 'stalk',
  [AnimalPoseState.Playing]: 'play',
};

function rgbIntToFloat(rgb: number): [number, number, number] {
  return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255];
}

const bakedCache = new Map<string, BakedLocalMesh>();

function getOrBake(key: string, build: () => Mesh, options?: BakeOptions): BakedLocalMesh {
  let baked = bakedCache.get(key);
  if (!baked) {
    baked = bakeMesh(build(), options);
    bakedCache.set(key, baked);
  }
  return baked;
}

function resolveSceneryBaked(
  def: SceneryDefinition,
  sx: number,
  sy: number,
  edge: number,
): BakedLocalMesh | null {
  const sp = def.sprite;
  if (sp in BASE_TREE_BUILDERS) {
    const isLush = sp === 'tree-palm' || sp === 'tree-cactus';
    return getOrBake(`tree:${sp}`, BASE_TREE_BUILDERS[sp]!, {
      maxTriangles: isLush ? 900 : 320,
      isTreeFoliageHint: sp !== 'tree-cactus' && sp !== 'tree-autumn' && sp !== 'tree-blossom',
    });
  }
  if (sp === 'shrub') {
    const variant = (sx * 7 + sy * 13) & 3;
    return getOrBake(`shrub:${variant}`, () => shrubMesh(variant), {
      maxTriangles: 420,
      isTreeFoliageHint: true,
    });
  }
  if (sp === 'flower-bed') {
    const variant = (sx * 5 + sy * 11) & 3;
    return getOrBake(`flower-bed:${variant}`, () => flowerBedMesh(variant, 0, 0), {
      maxTriangles: 360,
    });
  }
  if (WALL_STYLES.has(sp as WallStyle)) {
    return getOrBake(`wall:${sp}:${edge & 3}`, () => wallMesh(sp as WallStyle, edge & 3, 0), {
      maxTriangles: 420,
      shaderExpectsLevels: true,
    });
  }
  const builder = SCENERY_MODELS[sp];
  if (builder) {
    const isLarge = def.footprint && (def.footprint[0] > 1 || def.footprint[1] > 1);
    return getOrBake(`scenery:${sp}`, builder, {
      maxTriangles: isLarge ? 2600 : 850,
    });
  }
  return null;
}

function resolveZooBarrierBaked(style: string, edge: number): BakedLocalMesh {
  return getOrBake(`zoo-wall:${style}:${edge & 3}`, () => zooWallMesh(style, edge & 3, 0), {
    maxTriangles: 550,
    shaderExpectsLevels: true,
  });
}

function resolveStationHutBaked(
  type: RideType,
  part: 'entrance' | 'exit',
  styleId: number,
): BakedLocalMesh {
  const themed = stationStyle(styleId)?.sprite;
  if (themed) {
    return getOrBake(`hut-themed:${styleId}:${part}`, () => themedStationHutMesh(styleId, part), {
      maxTriangles: 1400,
      shaderExpectsLevels: true,
    });
  }
  const cat = RIDE_CATALOG[type]?.category ?? 'coaster';
  return getOrBake(`hut:${cat}:${part}`, () => stationHutMesh(cat, part), {
    maxTriangles: 1400,
    shaderExpectsLevels: true,
  });
}

function resolveFacilityBaked(type: RideType): BakedLocalMesh | null {
  const slug = rideSlug(type);
  const fac = FACILITY_BY_SLUG.get(slug);
  if (fac) {
    return getOrBake(`facility:${slug}`, () => fac.build(0), {
      maxTriangles: 1600,
      shaderExpectsLevels: true,
    });
  }
  const rideMod = RIDE_MODEL_BY_SLUG.get(slug);
  if (rideMod) {
    return getOrBake(`ride-static:${slug}`, () => rideMod.build(0), { maxTriangles: 1600 });
  }
  return null;
}

function resolveFlatRideBaked(
  type: RideType,
  frameIdx: number,
): { baked: BakedLocalMesh; frames: number } | null {
  const slug = rideSlug(type);
  const model = RIDE_MODEL_BY_SLUG.get(slug);
  if (!model) return null;
  // Quantize long frame strips (e.g. 105-frame Swinging Ship) into 24 smooth cached poses
  const maxQuantized = Math.min(model.frames, 24);
  const qIdx =
    model.frames > maxQuantized
      ? Math.round((frameIdx / Math.max(1, model.frames - 1)) * (maxQuantized - 1))
      : frameIdx;
  const actualFrame =
    model.frames > maxQuantized
      ? Math.round((qIdx / Math.max(1, maxQuantized - 1)) * (model.frames - 1))
      : qIdx;
  const baked = getOrBake(`flat-ride:${slug}:f${actualFrame}`, () => model.build(actualFrame), {
    maxTriangles: 3400,
  });
  return { baked, frames: model.frames };
}

function resolveTowerPartBaked(
  type: RideType,
  part: 'base' | 'shaft' | 'top' | 'cabin',
  frame = 0,
): BakedLocalMesh | null {
  if (type === RideType.ObservationTower) {
    const key = `tower:obs:${part}`;
    return getOrBake(
      key,
      () =>
        part === 'base'
          ? observationTowerBase()
          : part === 'shaft'
            ? observationTowerShaftSection()
            : part === 'top'
              ? observationTowerTop()
              : observationTowerCabin(),
      { maxTriangles: 1500 },
    );
  }
  if (type === RideType.LaunchedFreefall) {
    const f = part === 'top' ? frame % 3 : part === 'cabin' ? (frame > 0 ? 1 : 0) : 0;
    const key = `tower:freefall:${part}:${f}`;
    return getOrBake(
      key,
      () =>
        part === 'base'
          ? launchedFreefallBase()
          : part === 'shaft'
            ? launchedFreefallShaftSection()
            : part === 'top'
              ? launchedFreefallTop(f)
              : launchedFreefallCarriage(f > 0),
      { maxTriangles: 1800 },
    );
  }
  if (type === RideType.RotoDrop) {
    const f = part === 'top' ? frame % 3 : part === 'cabin' ? frame % 9 : 0;
    const key = `tower:rotodrop:${part}:${f}`;
    return getOrBake(
      key,
      () =>
        part === 'base'
          ? rotoDropBase()
          : part === 'shaft'
            ? rotoDropShaftSection()
            : part === 'top'
              ? rotoDropTop(f)
              : rotoDropRing(f),
      { maxTriangles: 2200 },
    );
  }
  return null;
}

// ============================================================================
// PUBLIC API (LAZILY LOADED BY CoasterPovWebGL2Renderer)
// ============================================================================

export interface PovWorldModelProvider {
  has3dScenery(sprite: string): boolean;
  has3dRide(type: RideType): boolean;
  has3dAnimal(packed: number): boolean;
  staticPropsFingerprint(map: MapData, snapshot: Snapshot): string;
  buildStaticPropsMesh(map: MapData, snapshot: Snapshot): LitMeshData;
  buildDynamicPropsMesh(
    snapshot: Snapshot,
    map: MapData,
    camEye: PovVec3,
    timeSec: number,
  ): LitMeshData;
}

function has3dScenery(sprite: string): boolean {
  return (
    sprite in BASE_TREE_BUILDERS ||
    sprite === 'shrub' ||
    sprite === 'flower-bed' ||
    WALL_STYLES.has(sprite as WallStyle) ||
    sprite in SCENERY_MODELS
  );
}

function has3dRide(type: RideType): boolean {
  if (isModularTowerRide(type)) return true;
  const slug = rideSlug(type);
  return FACILITY_BY_SLUG.has(slug) || RIDE_MODEL_BY_SLUG.has(slug);
}

function has3dAnimal(packed: number): boolean {
  return animalSpecies(packed) !== undefined;
}

function footprintCenterWorld(
  type: RideType,
  rx: number,
  ry: number,
  dir: number,
  mazeSize: number,
): [number, number] {
  const def = RIDE_CATALOG[type];
  if (!def) return [rx + 0.5, ry + 0.5];
  const tiles = rideFootprintTiles(def, rx, ry, dir, mazeSize);
  if (tiles.length === 0) return [rx + 0.5, ry + 0.5];
  let sx = 0;
  let sy = 0;
  for (const [tx, ty] of tiles) {
    sx += tx + 0.5;
    sy += ty + 0.5;
  }
  return [sx / tiles.length, sy / tiles.length];
}

function staticPropsFingerprint(map: MapData, snapshot: Snapshot): string {
  let h = ((map.sceneryCount ?? 0) * 2654435761) ^ ((map.pathCount ?? 0) * 2246822519);
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0);
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    h = Math.imul(h ^ scData![o]!, 16777619);
    h = Math.imul(h ^ scData![o + 1]!, 16777619);
    h = Math.imul(h ^ scData![o + 3]!, 16777619);
    h = Math.imul(h ^ scData![o + 4]!, 16777619);
  }
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    const f = paths![o + 3]!;
    if ((f & (PathFlag.Lamp | PathFlag.Bench | PathFlag.Bin | PathFlag.Shelter)) === 0) continue;
    h = Math.imul(h ^ paths![o]!, 16777619);
    h = Math.imul(h ^ paths![o + 1]!, 16777619);
    h = Math.imul(h ^ f, 16777619);
    h = Math.imul(h ^ paths![o + 4]!, 16777619);
  }
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    h = Math.imul(h ^ info[o + RideInfo.Id]!, 16777619);
    h = Math.imul(h ^ info[o + RideInfo.Type]!, 16777619);
    h = Math.imul(h ^ info[o + RideInfo.RideX]!, 16777619);
    h = Math.imul(h ^ info[o + RideInfo.RideY]!, 16777619);
    h = Math.imul(h ^ info[o + RideInfo.Dir]!, 16777619);
    h = Math.imul(h ^ info[o + RideInfo.Flags]!, 16777619);
    h = Math.imul(h ^ (info[o + RideInfo.TowerHeight] ?? 0), 16777619);
    h = Math.imul(h ^ (info[o + RideInfo.StationStyle] ?? 0), 16777619);
    h = Math.imul(h ^ (info[o + RideInfo.VehicleColour] ?? 0), 16777619);
  }
  return `${scCount}:${snapshot.rides.count}:${h >>> 0}`;
}

/**
 * Builds the cached static 3D world mesh for all non-animated park objects:
 * - Modular tower bases/shafts/tops, static flat rides, stalls, shops, facilities, entrance/exit huts
 * - Zoo exhibit barriers & keeper gates
 * - Pathway lamps, benches, bins, rain shelters, queue TVs
 * - All 3D landmarks, themed scenery, fountains, rocks, shrubs, flower beds, and trees
 * Ordered by visual priority (hero landmarks/rides/stalls/barriers first, then trees) so even
 * enormous maps stay comfortably within vertex budgets.
 */
function buildStaticPropsMesh(map: MapData, snapshot: Snapshot): LitMeshData {
  const acc = new LitVertexAccumulator(65536, MAX_STATIC_VERTICES * LIT_VERTEX_STRIDE);

  // 1. Stalls, Facilities, Modular Tower static structures, Static Flat Rides & Station Huts
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    const type = info[o + RideInfo.Type] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;
    const rx = info[o + RideInfo.RideX]!;
    const ry = info[o + RideInfo.RideY]!;
    const dir = (info[o + RideInfo.Dir]! & 3) as Rotation;
    const baseLevel = info[o + RideInfo.BaseLevel]!;
    const flags = info[o + RideInfo.Flags]!;
    const style = info[o + RideInfo.StationStyle] ?? 0;
    const mazeSize = info[o + RideInfo.MazeSize] ?? 0;
    const vColInt = rideColourRgb(info[o + RideInfo.VehicleColour] ?? 0);
    const vTint = vColInt !== 0 ? rgbIntToFloat(vColInt) : null;

    const isService =
      def.category === 'stall' || def.category === 'shop' || def.category === 'facility';

    if (!def.usesTrack) {
      if (isModularTowerRide(type)) {
        const [cx, cz] = footprintCenterWorld(type, rx, ry, dir, mazeSize);
        const baseY = baseLevel * LEVEL_TO_Y;
        const towerH = Math.max(4, info[o + RideInfo.TowerHeight] || 8);
        const baseBaked = resolveTowerPartBaked(type, 'base', 0);
        const shaftBaked = resolveTowerPartBaked(type, 'shaft', 0);
        const topBaked = resolveTowerPartBaked(type, 'top', 0);
        if (baseBaked) {
          acc.appendBaked(baseBaked, cx, baseY, cz, dir, 1, TOWER_LEVEL_Y_SCALE, vTint);
        }
        if (shaftBaked) {
          for (let lvl = 1; lvl < towerH; lvl++) {
            acc.appendBaked(
              shaftBaked,
              cx,
              (baseLevel + lvl) * LEVEL_TO_Y,
              cz,
              dir,
              1,
              TOWER_LEVEL_Y_SCALE,
              vTint,
            );
          }
        }
        if (topBaked) {
          acc.appendBaked(
            topBaked,
            cx,
            (baseLevel + towerH) * LEVEL_TO_Y,
            cz,
            dir,
            1,
            TOWER_LEVEL_Y_SCALE,
            vTint,
          );
        }
      } else if (isService) {
        const facBaked = resolveFacilityBaked(type);
        if (facBaked) {
          const rot = ((dir + 3) & 3) as Rotation;
          acc.appendBaked(facBaked, rx + 0.5, baseLevel * LEVEL_TO_Y, ry + 0.5, rot, 1, 1, null);
        }
      } else {
        // Static-only flat rides (frames <= 1, e.g. Hedge Maze) go in the static VBO
        const slug = rideSlug(type);
        const rideMod = RIDE_MODEL_BY_SLUG.get(slug);
        if (rideMod && rideMod.frames <= 1) {
          const res = resolveFlatRideBaked(type, 0);
          if (res) {
            const [cx, cz] = footprintCenterWorld(type, rx, ry, dir, mazeSize);
            acc.appendBaked(res.baked, cx, baseLevel * LEVEL_TO_Y, cz, dir, 1, 1, vTint);
          }
        }
      }
    }

    // Ride Entrance & Exit Huts (stalls/shops/facilities render their own booth, never a station hut)
    if (!isService && flags & RideFlag.EntrancePlaced) {
      const ex = info[o + RideInfo.EntranceX]!;
      const ey = info[o + RideInfo.EntranceY]!;
      if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
        const facing = rideHutFacingForFootprint(type, rx, ry, dir, ex, ey, mazeSize);
        const hutBaked = resolveStationHutBaked(type, 'entrance', style);
        const groundY = terrainHeightAt3D(map, ex + 0.5, ey + 0.5);
        acc.appendBaked(hutBaked, ex + 0.5, groundY, ey + 0.5, ((facing + 3) & 3) as Rotation);
      }
    }
    if (!isService && flags & RideFlag.ExitPlaced) {
      const ex = info[o + RideInfo.ExitX]!;
      const ey = info[o + RideInfo.ExitY]!;
      if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
        const facing = rideHutFacingForFootprint(type, rx, ry, dir, ex, ey, mazeSize);
        const hutBaked = resolveStationHutBaked(type, 'exit', style);
        const groundY = terrainHeightAt3D(map, ex + 0.5, ey + 0.5);
        acc.appendBaked(hutBaked, ex + 0.5, groundY, ey + 0.5, ((facing + 3) & 3) as Rotation);
      }
    }
  }

  // 2. Pathway Additions (3D Victorian Lamps, Benches, Bins, Shelters, Queue TVs)
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    const px = paths![o]!;
    const py = paths![o + 1]!;
    const baseHeight = paths![o + 2]!;
    const flags = paths![o + 3]!;
    const data = paths![o + 4]!;
    const broken = (data & PATH_ADDITION_BROKEN) !== 0;

    if (flags & PathFlag.Shelter) {
      const shelterBaked = getOrBake('path:shelter', shelterMesh, { maxTriangles: 750 });
      const groundY = pathAdditionGroundZ(baseHeight, flags) / TILE_UNITS;
      acc.appendBaked(shelterBaked, px + 0.5, groundY, py + 0.5, 0);
    }

    const propKinds: Array<{ flag: number; key: string; build: () => Mesh; isTv?: boolean }> = [];
    if (data & PATH_QUEUE_TV) {
      propKinds.push({ flag: 0, key: 'path:queue-tv', build: queueTvMesh, isTv: true });
    } else {
      if (flags & PathFlag.Lamp) {
        propKinds.push({
          flag: PathFlag.Lamp,
          key: broken ? 'path:lamp-broken' : 'path:lamp',
          build: broken ? brokenLampMesh : lampMesh,
        });
      }
      if (flags & PathFlag.Bench) {
        propKinds.push({
          flag: PathFlag.Bench,
          key: broken ? 'path:bench-broken' : 'path:bench',
          build: broken ? brokenBenchMesh : benchMesh,
        });
      }
      if (flags & PathFlag.Bin) {
        propKinds.push({
          flag: PathFlag.Bin,
          key: broken ? 'path:bin-broken' : 'path:bin',
          build: broken ? brokenBinMesh : binMesh,
        });
      }
    }

    if (propKinds.length > 0) {
      for (const prop of propKinds) {
        const baked = getOrBake(prop.key, prop.build, { maxTriangles: 420 });
        const placements = pathAdditionPlacements(
          prop.isTv ? flags : (flags & ~PathFlag.Lamp) | prop.flag,
          baseHeight,
          prop.isTv ? data : 0,
        );
        for (const placement of placements) {
          const ax = px + 0.5 + placement.x / TILE_UNITS;
          const az = py + 0.5 + placement.y / TILE_UNITS;
          const ay = placement.groundZ / TILE_UNITS;
          acc.appendBaked(baked, ax, ay, az, (placement.edge & 3) as Rotation);
        }
      }
    }
  }

  // 3. Zoo Barriers & Non-Tree Scenery (landmarks, pyramids, fountains, rocks, walls, fences)
  // Pass A: Zoo barriers + landmarks/structures/walls/gardens first (highest hero priority)
  // Pass B: Trees (so even a 1,000-tree forest never crowds out hero landmarks or zoo barriers)
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0);
  const treeIndices: number[] = [];

  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const rawId = scData![o + 4]!;
    const sx = scData![o]!;
    const sy = scData![o + 1]!;
    const base = scData![o + 2]!;
    const flags = scData![o + 3]!;
    const rot = (flags & 3) as Rotation;

    if (rawId < 0) {
      const barrierDef = renderedScenery(rawId);
      if (!barrierDef) continue;
      const barrierBaked = resolveZooBarrierBaked(barrierDef.sprite, rot);
      const tile = sy * map.width + sx;
      const slope = map.slope[tile] ?? 0;
      acc.appendBaked(
        barrierBaked,
        sx + 0.5,
        base * LEVEL_TO_Y,
        sy + 0.5,
        0,
        1,
        1,
        null,
        slope !== 0 ? map : null,
      );
      continue;
    }

    const def = SCENERY_BY_ID[rawId];
    if (!def) continue;
    if (def.sprite in BASE_TREE_BUILDERS || def.tree) {
      treeIndices.push(i);
      continue;
    }

    const baked = resolveSceneryBaked(def, sx, sy, rot);
    if (!baked) continue;
    const tile = sy * map.width + sx;
    const slope = map.slope[tile] ?? 0;
    const isBuiltInWall = WALL_STYLES.has(def.sprite as WallStyle);
    const groundY = sceneryFollowsTerrain(def)
      ? terrainHeightAt3D(map, sx + 0.5, sy + 0.5)
      : base * LEVEL_TO_Y;
    const conform = (isBuiltInWall || def.sprite === 'flower-bed') && slope !== 0 ? map : null;
    acc.appendBaked(
      baked,
      sx + 0.5,
      groundY,
      sy + 0.5,
      isBuiltInWall ? 0 : rot,
      1,
      1,
      null,
      conform,
    );
  }

  // Pass B: Trees (conifers, oaks, birches, autumn, blossom, topiary, palms, cacti, themed trees)
  for (const idx of treeIndices) {
    const o = idx * 5;
    const sx = scData![o]!;
    const sy = scData![o + 1]!;
    const base = scData![o + 2]!;
    const flags = scData![o + 3]!;
    const def = SCENERY_BY_ID[scData![o + 4]!]!;
    const rot = (flags & 3) as Rotation;
    const baked = resolveSceneryBaked(def, sx, sy, rot);
    if (!baked) continue;
    const groundY = sceneryFollowsTerrain(def)
      ? terrainHeightAt3D(map, sx + 0.5, sy + 0.5)
      : base * LEVEL_TO_Y;
    // Slight deterministic per-tile scale variation (0.90..1.14) makes forests feel organic & lush!
    const hash = (((sx * 374761393) ^ (sy * 668265263)) >>> 0) % 100;
    const scale = 0.9 + (hash / 100) * 0.24;
    acc.appendBaked(baked, sx + 0.5, groundY, sy + 0.5, rot, scale, scale);
  }

  return acc.finish();
}

/**
 * Builds per-frame dynamic 3D meshes for:
 * - Animated Flat Rides (spinning Ferris Wheel, Merry-Go-Round, Swinging Ship, Twist, Enterprise, etc.)
 * - Modular Tower rising/spinning cabins (Observation Tower, Launched Freefall, Roto-Drop)
 * - Live 3D Zoo Animals at their real world positions, headings, poses, and animation frames!
 */
function buildDynamicPropsMesh(
  snapshot: Snapshot,
  map: MapData,
  camEye: PovVec3,
  timeSec: number,
): LitMeshData {
  const acc = new LitVertexAccumulator(16384, MAX_DYNAMIC_VERTICES * LIT_VERTEX_STRIDE);
  const maxRideDistSq = 115 * 115;
  const maxAnimalDistSq = 82 * 82;

  // 1. Animated Flat Rides & Modular Tower Live Cabins
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    const type = info[o + RideInfo.Type] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def || def.usesTrack) continue;
    const isService =
      def.category === 'stall' || def.category === 'shop' || def.category === 'facility';
    if (isService) continue;

    const rx = info[o + RideInfo.RideX]!;
    const ry = info[o + RideInfo.RideY]!;
    const dir = (info[o + RideInfo.Dir]! & 3) as Rotation;
    const baseLevel = info[o + RideInfo.BaseLevel]!;
    const phase = info[o + RideInfo.Phase]!;
    const phaseProgress = info[o + RideInfo.PhaseProgress]!;
    const mazeSize = info[o + RideInfo.MazeSize] ?? 0;

    const [cx, cz] = footprintCenterWorld(type, rx, ry, dir, mazeSize);
    const dx = cx - camEye.x;
    const dz = cz - camEye.z;
    if (dx * dx + dz * dz > maxRideDistSq) continue;

    const vColInt = rideColourRgb(info[o + RideInfo.VehicleColour] ?? 0);
    const vTint = vColInt !== 0 ? rgbIntToFloat(vColInt) : null;

    if (isModularTowerRide(type)) {
      const cabinLvl = (info[o + RideInfo.TowerCabinLevel] || 0) / 1000;
      const animFrame = Math.floor(timeSec * 4) % 9;
      const cabinBaked = resolveTowerPartBaked(type, 'cabin', animFrame);
      if (cabinBaked) {
        acc.appendBaked(
          cabinBaked,
          cx,
          (baseLevel + cabinLvl) * LEVEL_TO_Y,
          cz,
          dir,
          1,
          TOWER_LEVEL_Y_SCALE,
          vTint,
        );
      }
      continue;
    }

    const slug = rideSlug(type);
    const rideMod = RIDE_MODEL_BY_SLUG.get(slug);
    if (!rideMod || rideMod.frames <= 1) continue;

    const frameIdx = rideSpriteFrame(phase, snapshot.tick, rideMod.frames, phaseProgress);
    const resolved = resolveFlatRideBaked(type, frameIdx);
    if (resolved) {
      acc.appendBaked(resolved.baked, cx, baseLevel * LEVEL_TO_Y, cz, dir, 1, 1, vTint);
    }
  }

  // 2. Live 3D Zoo Animals
  const animals = snapshot.animals;
  for (let i = 0; i < animals.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const p = worldToPov3D(animals.data[o]!, animals.data[o + 1]!, animals.data[o + 2]!);
    const dx = p.x - camEye.x;
    const dz = p.z - camEye.z;
    if (dx * dx + dz * dz > maxAnimalDistSq) continue;

    const packed = animals.data[o + 3]!;
    const species = animalSpecies(packed);
    if (!species) continue;

    const pose = POSE_FOR_STATE[animalState(packed)] ?? 'idle';
    const animation = ANIMAL_POSES[pose];
    const animalId = snapshot.animalIds[i] ?? i;
    const age = (snapshot.tick + animalId + ANIMAL_UPDATE_STRIDE - 1) % ANIMAL_UPDATE_STRIDE;
    const frame =
      'ticksPerFrame' in animation
        ? Math.floor((snapshot.tick + animalId * 13) / animation.ticksPerFrame) % animation.frames
        : Math.floor((age * animation.frames) / ANIMAL_UPDATE_STRIDE);
    const juvenile = (packed & 3) === 1;
    const heading = ((packed >>> 2) & 3) as Rotation;

    const distSq = dx * dx + dz * dz;
    const lod = distSq > 26 * 26 ? 'far' : 'near';
    const key = `animal:${species.spriteKey}:${pose}:${frame}:${lod}`;
    const baked = getOrBake(key, () => animalMesh(species.spriteKey, pose, frame), {
      maxTriangles: lod === 'far' ? 240 : 420,
    });
    const scale = (juvenile ? 0.65 : 1.0) * ANIMAL_WORLD_SCALE;
    // Anchor feet flush on terrain surface at (p.x, p.z)
    const groundY = Math.max(p.y, terrainHeightAt3D(map, p.x, p.z));
    acc.appendBaked(baked, p.x, groundY, p.z, heading, scale, scale);
  }

  return acc.finish();
}

export const povWorldModels: PovWorldModelProvider = {
  has3dScenery,
  has3dRide,
  has3dAnimal,
  staticPropsFingerprint,
  buildStaticPropsMesh,
  buildDynamicPropsMesh,
};
