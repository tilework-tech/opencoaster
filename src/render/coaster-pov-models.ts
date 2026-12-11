import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID, sceneryFollowsTerrain, sceneryFootprint } from '../sim/map/scenery';
import type { SceneryDefinition } from '../sim/map/scenery';
import {
  PATH_ADDITION_BROKEN,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
  PathFlag,
} from '../sim/map/tile-map';
import { isModularTowerRide } from '../sim/rides/observation-tower';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { stationStyle } from '../sim/rides/station-styles';
import { ANIMAL_UPDATE_STRIDE, AnimalPoseState } from '../sim/zoo/animal-presentation';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { ANIMAL_POSES, animalSpecies, animalState, animalVariant } from './animal-art';
import type { AnimalPose } from './animal-art';
import { renderedScenery } from './barrier-art';
import { buildAllPovTracksFromSnapshot, worldToPov3D } from './coaster-pov-camera';
import type { Vec3 as PovVec3 } from './coaster-pov-camera';
import {
  indexedMeshHit,
  notePovClearance,
  POV_CLEARANCE_TRIM_STEPS,
  PovClearanceField,
  type PovClearanceOptions,
  vertexRangeCentre,
} from './coaster-pov-clearance';
import {
  detectPovHorizonBiome,
  POV_TROPICAL_SEA_DROP,
  povHorizonIslands,
  povHorizonSkirtY,
  povIslandHeight,
  type PovHorizonBiome,
} from './coaster-pov-horizon';
import {
  countrysideElevationAt3D,
  LIT_VERTEX_STRIDE,
  PATH_DECK_PROP_LIFT,
  PovMaterial,
  terrainHeightAt3D,
} from './coaster-pov-mesh';
import type { LitMeshData } from './coaster-pov-mesh';
import {
  getInstancedFoliageArchetypes,
  getInstancedFurnitureArchetypes,
  INST_MESH_VERTEX_STRIDE,
  mapScenerySpriteToInstancedFoliage,
  resolveInstancedFoliageSpec,
} from './coaster-pov-foliage';
import type {
  IndexedInstMesh,
  InstancedFoliageKind,
  InstancedFurnitureKind,
  InstancedPlacement,
  PovInstancedSceneData,
} from './coaster-pov-foliage';
import { pathAdditionGroundZ, pathAdditionPlacements } from './ground-anchor';
import type { Rotation } from './projection';
import type { MapData } from './renderer';
import { rideHutPlacement, rideSpriteFrame, rideStationTiles } from './world-art';
import { hasPathSupportAt } from './ride-scaffolding';

import { PHYSICAL_Z } from '../../tools/sprites/mesh';
import type { Material, Mesh } from '../../tools/sprites/mesh';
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
  pathDonationBoxMesh,
  pathInfoSignMesh,
  shelterMesh,
} from '../../tools/sprites/models/path-additions';
import { RIDE_MODELS } from '../../tools/sprites/models/ride-catalog';
import type { RideModel } from '../../tools/sprites/models/rides';
import { SCENERY_MODELS } from '../../tools/sprites/models/scenery';
import { stationHutMesh, themedStationHutMesh } from '../../tools/sprites/models/stations';
import { cactusTreeMesh, palmTreeMesh } from '../../tools/sprites/models/trees';
import { wallMesh, zooWallMesh } from '../../tools/sprites/models/walls';
import type { WallStyle } from '../../tools/sprites/models/walls';

const LEVEL_TO_Y = Z_STEP / TILE_UNITS; // 0.25 tile units per land level
const TOWER_LEVEL_Y_SCALE = LEVEL_TO_Y * PHYSICAL_Z; // Maps 1/PHYSICAL_Z shaft section -> exact LEVEL_TO_Y
const ANIMAL_WORLD_SCALE = 0.85;
const MAX_STATIC_VERTICES = 1_250_000; // Generous budget for lush multi-cluster forests + landmarks
const MAX_DYNAMIC_VERTICES = 260_000; // Generous budget for animated rides + zoo/aquarium animals

/** Compact pre-baked local 3D triangles in model space (Z-up, physical tile units). */
interface BakedLocalMesh {
  /** Interleaved per vertex: lx, ly, lz, nx, ny, nz, r, g, b, mat (10 floats). */
  data: Float32Array;
  vertexCount: number;
}

class LitVertexAccumulator {
  private buf: Float32Array;
  private len = 0;
  /** Envelope every appended instance is checked against (trimmed or dropped on conflict). */
  clearance: PovClearanceOptions | null = null;
  /** Conflict category for instances appended next. */
  category = 'scenery';
  /** Model key for conflict reports (scenery sprite), if known. */
  detail: string | undefined = undefined;

  constructor(
    initialFloats = 16384,
    private readonly maxFloats = MAX_STATIC_VERTICES * LIT_VERTEX_STRIDE,
  ) {
    this.buf = new Float32Array(initialFloats);
  }

  get vertexCount(): number {
    return this.len / LIT_VERTEX_STRIDE;
  }

  /** Live vertex storage (valid up to `vertexCount`). */
  get vertices(): Float32Array {
    return this.buf;
  }

  reset(): void {
    this.len = 0;
  }

  /** Like `appendBaked`, but a conflicting instance is dropped rather than shrunk. */
  appendBakedRigid(
    baked: BakedLocalMesh,
    wx: number,
    wy: number,
    wz: number,
    rot: Rotation,
    xyScale = 1,
    yScale = 1,
  ): void {
    const start = this.len;
    this.writeBaked(baked, wx, wy, wz, rot, xyScale, yScale, null, null);
    this.keepClear(start, null);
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
    const start = this.len;
    this.writeBaked(baked, wx, wy, wz, rot, xyScale, yScale, tintRgb, terrainConform);
    this.keepClear(start, (s) =>
      this.writeBaked(baked, wx, wy, wz, rot, xyScale * s, yScale * s, tintRgb, terrainConform),
    );
  }

  /**
   * Checks the vertices written since `start` against the clearance envelope. On a conflict
   * with enforcement on, rewrites the instance through `rescale` at the trim steps (uniform
   * shrink about its base) and keeps the first that clears, else drops it.
   */
  private keepClear(start: number, rescale: ((s: number) => void) | null): void {
    const clr = this.clearance;
    if (!clr || this.len === start) return;
    const first = start / LIT_VERTEX_STRIDE;
    const hit = clr.field.meshHit(this.buf, LIT_VERTEX_STRIDE, first, this.vertexCount);
    if (hit < 0) return;
    notePovClearance(
      clr,
      'conflict',
      this.category,
      hit,
      this.detail,
      clr.report
        ? vertexRangeCentre(this.buf, LIT_VERTEX_STRIDE, first, this.vertexCount)
        : undefined,
    );
    if (!clr.enforce) return;
    if (rescale) {
      for (const s of POV_CLEARANCE_TRIM_STEPS) {
        this.len = start;
        rescale(s);
        if (clr.field.meshHit(this.buf, LIT_VERTEX_STRIDE, first, this.vertexCount) < 0) {
          notePovClearance(clr, 'trimmed', this.category, hit);
          return;
        }
      }
    }
    this.len = start;
    notePovClearance(clr, 'dropped', this.category, hit);
  }

  private writeBaked(
    baked: BakedLocalMesh,
    wx: number,
    wy: number,
    wz: number,
    rot: Rotation,
    xyScale: number,
    yScale: number,
    tintRgb: readonly [number, number, number] | null | undefined,
    terrainConform: MapData | null | undefined,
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

  /** Appends an axis-aligned 3D box in POV world space (X, Y up, Z) for scaffolding and plinths. */
  appendBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    r: number,
    g: number,
    b: number,
    mat: number = PovMaterial.SteelTrack,
  ): void {
    const floatCount = 36 * LIT_VERTEX_STRIDE;
    if (y1 <= y0 || !this.ensure(floatCount)) return;
    const dst = this.buf;
    let o = this.len;
    const pushTri = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      cx: number,
      cy: number,
      cz: number,
      nx: number,
      ny: number,
      nz: number,
    ) => {
      const verts = [
        [ax, ay, az],
        [bx, by, bz],
        [cx, cy, cz],
      ] as const;
      for (const [vx, vy, vz] of verts) {
        dst[o] = vx;
        dst[o + 1] = vy;
        dst[o + 2] = vz;
        dst[o + 3] = nx;
        dst[o + 4] = ny;
        dst[o + 5] = nz;
        dst[o + 6] = r;
        dst[o + 7] = g;
        dst[o + 8] = b;
        dst[o + 9] = mat;
        o += LIT_VERTEX_STRIDE;
      }
    };
    const pushQuad = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      cx: number,
      cy: number,
      cz: number,
      dx: number,
      dy: number,
      dz: number,
      nx: number,
      ny: number,
      nz: number,
    ) => {
      pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz);
      pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz, nx, ny, nz);
    };
    // +Y top
    pushQuad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0);
    // -Y bottom
    pushQuad(x0, y0, z1, x0, y0, z0, x1, y0, z0, x1, y0, z1, 0, -1, 0);
    // +X
    pushQuad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0);
    // -X
    pushQuad(x0, y0, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0, -1, 0, 0);
    // +Z
    pushQuad(x1, y0, z1, x1, y1, z1, x0, y1, z1, x0, y0, z1, 0, 0, 1);
    // -Z
    pushQuad(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0, 0, 0, -1);
    const start = this.len;
    this.len = o;
    const category = this.category;
    this.category = 'scaffolding';
    this.keepClear(start, null);
    this.category = category;
  }

  /**
   * Appends a pre-baked organic mesh (trees & forest understory) with continuous arbitrary yaw
   * (`0..2π`), subtle natural trunk lean, non-uniform canopy width/height scaling, and per-tree
   * foliage shade/tint variation so groves look lush, organic, and overlapping rather than gridded.
   */
  appendBakedOrganic(
    baked: BakedLocalMesh,
    wx: number,
    wy: number,
    wz: number,
    yawRad: number,
    xyScale: number,
    yScale: number,
    foliageMul?: readonly [number, number, number] | null,
    leanX = 0,
    leanZ = 0,
  ): void {
    const start = this.len;
    this.writeOrganic(baked, wx, wy, wz, yawRad, xyScale, yScale, foliageMul, leanX, leanZ);
    this.keepClear(start, (s) =>
      this.writeOrganic(
        baked,
        wx,
        wy,
        wz,
        yawRad,
        xyScale * s,
        yScale * s,
        foliageMul,
        leanX,
        leanZ,
      ),
    );
  }

  private writeOrganic(
    baked: BakedLocalMesh,
    wx: number,
    wy: number,
    wz: number,
    yawRad: number,
    xyScale: number,
    yScale: number,
    foliageMul: readonly [number, number, number] | null | undefined,
    leanX: number,
    leanZ: number,
  ): void {
    const floatCount = baked.vertexCount * LIT_VERTEX_STRIDE;
    if (floatCount === 0 || !this.ensure(floatCount)) return;
    const src = baked.data;
    const dst = this.buf;
    let o = this.len;

    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const mr = foliageMul ? foliageMul[0] : 1;
    const mg = foliageMul ? foliageMul[1] : 1;
    const mb = foliageMul ? foliageMul[2] : 1;
    const hasMul = foliageMul != null;

    for (let i = 0; i < floatCount; i += LIT_VERTEX_STRIDE) {
      const lx = src[i]! * xyScale;
      const ly = src[i + 1]! * xyScale;
      const lz = src[i + 2]! * yScale;
      const lnx = src[i + 3]!;
      const lny = src[i + 4]!;
      const lnz = src[i + 5]!;

      const rx = lx * cosY - ly * sinY + lz * leanX;
      const ry = lx * sinY + ly * cosY + lz * leanZ;
      const rnx = lnx * cosY - lny * sinY;
      const rny = lnx * sinY + lny * cosY;

      let cr = src[i + 6]!;
      let cg = src[i + 7]!;
      let cb = src[i + 8]!;
      const mat = src[i + 9]!;

      if (hasMul && (mat === PovMaterial.Foliage || mat === PovMaterial.Paint)) {
        cr = Math.min(1, Math.max(0, cr * mr));
        cg = Math.min(1, Math.max(0, cg * mg));
        cb = Math.min(1, Math.max(0, cb * mb));
      }

      dst[o] = wx + rx;
      dst[o + 1] = wy + lz;
      dst[o + 2] = wz + ry;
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
 * Converts a `tools/sprites/mesh.ts` `Mesh` into a compact, smooth-normal vertex-colored
 * `BakedLocalMesh` with automatic crease-angle normal welding (~56° threshold so curved domes,
 * arches, columns, fountains, carousels & buildings shade silky-smooth while 90° edges stay crisp!)
 * and generous triangle budgets (zero low-poly decimation!).
 */
function bakeMesh(mesh: Mesh, options: BakeOptions = {}): BakedLocalMesh {
  const maxTris = options.maxTriangles ?? 6_000;
  const expectsLevels = options.shaderExpectsLevels ?? false;
  const foliageHint = options.isTreeFoliageHint ?? false;

  // Compute area per triangle to drop degenerates and (only if truly extreme) prune tiny slivers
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

  // First pass: compute per-triangle face normals & spatial-hash vertex buckets for crease-angle smoothing
  const triCount = tris.length;
  const faceNx = new Float32Array(triCount);
  const faceNy = new Float32Array(triCount);
  const faceNz = new Float32Array(triCount);
  const faceArea = new Float32Array(triCount);
  const faceValid = new Uint8Array(triCount);
  const vertBuckets = new Map<number, number[]>();
  // Fast zero-allocation 51-bit numeric spatial hash (3 × 17-bit signed coords @ 1/500 tile = 2mm precision)
  const vertKey = (p: readonly [number, number, number]): number => {
    const qx = (Math.round(p[0] * 500) + 65536) & 0x1ffff;
    const qy = (Math.round(p[1] * 500) + 65536) & 0x1ffff;
    const qz = (Math.round(p[2] * 500) + 65536) & 0x1ffff;
    return (qx * 131072 + qy) * 131072 + qz;
  };

  for (let i = 0; i < triCount; i++) {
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
    faceNx[i] = crx * inv;
    faceNy[i] = cry * inv;
    faceNz[i] = crz * inv;
    faceArea[i] = len;
    faceValid[i] = 1;
    for (let k = 0; k < 3; k++) {
      const key = vertKey(tri.v[k]!);
      let list = vertBuckets.get(key);
      if (!list) {
        list = [];
        vertBuckets.set(key, list);
      }
      list.push(i);
    }
  }

  // Crease cosine (~56°): welds curved domes/cylinders/arches/rooves smoothly while keeping 90° corners crisp!
  const COS_CREASE = 0.55;
  const out = new Float32Array(triCount * 3 * LIT_VERTEX_STRIDE);
  let o = 0;
  for (let i = 0; i < triCount; i++) {
    if (!faceValid[i]) continue;
    const tri = tris[i]!;
    const fnx = faceNx[i]!;
    const fny = faceNy[i]!;
    const fnz = faceNz[i]!;

    const a = tri.v[0];
    const b = tri.v[1];
    const c = tri.v[2];
    const midX = (a[0] + b[0] + c[0]) / 3;
    const midY = (a[1] + b[1] + c[1]) / 3;
    const midZ = (a[2] + b[2] + c[2]) / 3;

    const [r, g, bCol] = sampleMaterialRgb(tri.material, midX, midY, midZ, expectsLevels);
    const povMat = classifyMaterial(tri.material, foliageHint);

    for (let k = 0; k < 3; k++) {
      const p = tri.v[k]!;
      let snx = fnx * faceArea[i]!;
      let sny = fny * faceArea[i]!;
      let snz = fnz * faceArea[i]!;
      const bucket = vertBuckets.get(vertKey(p));
      if (bucket && bucket.length > 1) {
        for (let bIdx = 0; bIdx < bucket.length; bIdx++) {
          const other = bucket[bIdx]!;
          if (other === i) continue;
          const onx = faceNx[other]!;
          const ony = faceNy[other]!;
          const onz = faceNz[other]!;
          if (fnx * onx + fny * ony + fnz * onz >= COS_CREASE) {
            const w = faceArea[other]!;
            snx += onx * w;
            sny += ony * w;
            snz += onz * w;
          }
        }
      }
      const nLen = Math.hypot(snx, sny, snz) || 1;
      out[o] = p[0];
      out[o + 1] = p[1];
      out[o + 2] = p[2];
      out[o + 3] = snx / nLen;
      out[o + 4] = sny / nLen;
      out[o + 5] = snz / nLen;
      out[o + 6] = r;
      out[o + 7] = g;
      out[o + 8] = bCol;
      out[o + 9] = povMat;
      o += LIT_VERTEX_STRIDE;
    }
  }

  return {
    data: o === out.length ? out : out.slice(0, o),
    vertexCount: o / LIT_VERTEX_STRIDE,
  };
}

// ============================================================================
// SCULPTED SMOOTH-NORMAL 3D BOTANICAL TREES & SHRUBS
// Directly emits smooth-normal local Z-up BakedLocalMesh geometry with solid
// flared-root bark trunks (never triangle-pruned!), multi-cluster ruffled leafy
// canopies, crossed outer foliage fronds, and rich sunlit-to-shaded crown AO.
// ============================================================================

type TreeRgb = readonly [number, number, number];

function mixTreeRgb(a: TreeRgb, b: TreeRgb, t: number): TreeRgb {
  const c = Math.max(0, Math.min(1, t));
  const ic = 1 - c;
  return [a[0] * ic + b[0] * c, a[1] * ic + b[1] * c, a[2] * ic + b[2] * c];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

class SmoothTreeBuilder {
  private readonly data: number[] = [];

  private pushVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    col: TreeRgb,
    mat: number,
  ): void {
    const len = Math.hypot(nx, ny, nz) || 1;
    this.data.push(
      x,
      y,
      z,
      nx / len,
      ny / len,
      nz / len,
      clamp01(col[0]),
      clamp01(col[1]),
      clamp01(col[2]),
      mat,
    );
  }

  /** Solid tapered multi-ring organic bark trunk with smooth radial normals and root flare. */
  addTrunk(
    rings: ReadonlyArray<{
      x: number;
      y: number;
      z: number;
      r: number;
      flare?: number;
      col: TreeRgb;
    }>,
    segs = 8,
    mat: number = PovMaterial.WoodTrack,
  ): void {
    const ringPts: Array<Array<[number, number, number, number, number, number, TreeRgb]>> = [];
    for (let k = 0; k < rings.length; k++) {
      const rg = rings[k]!;
      const flare = rg.flare ?? 0;
      const pts: Array<[number, number, number, number, number, number, TreeRgb]> = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const rootFlute = flare > 0 ? 1 + flare * Math.cos(a * 4 + 0.5) : 1;
        const barkShade = 0.92 + 0.14 * Math.sin(a * 3 + k * 0.7);
        const rad = rg.r * rootFlute;
        const cx = Math.cos(a);
        const sy = Math.sin(a);
        pts.push([
          rg.x + cx * rad,
          rg.y + sy * rad,
          rg.z,
          cx,
          sy,
          0.08,
          [rg.col[0] * barkShade, rg.col[1] * barkShade, rg.col[2] * barkShade],
        ]);
      }
      ringPts.push(pts);
    }

    for (let k = 0; k < rings.length - 1; k++) {
      const rA = ringPts[k]!;
      const rB = ringPts[k + 1]!;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        const a0 = rA[i]!;
        const a1 = rA[j]!;
        const b1 = rB[j]!;
        const b0 = rB[i]!;
        this.pushVert(a0[0], a0[1], a0[2], a0[3], a0[4], a0[5], a0[6], mat);
        this.pushVert(a1[0], a1[1], a1[2], a1[3], a1[4], a1[5], a1[6], mat);
        this.pushVert(b1[0], b1[1], b1[2], b1[3], b1[4], b1[5], b1[6], mat);

        this.pushVert(a0[0], a0[1], a0[2], a0[3], a0[4], a0[5], a0[6], mat);
        this.pushVert(b1[0], b1[1], b1[2], b1[3], b1[4], b1[5], b1[6], mat);
        this.pushVert(b0[0], b0[1], b0[2], b0[3], b0[4], b0[5], b0[6], mat);
      }
    }
  }

  /** Smooth tapered branch connecting two 3D points in local Z-up tree space. */
  addBranch(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    r0: number,
    r1: number,
    col0: TreeRgb,
    col1: TreeRgb,
    segs = 6,
    mat: number = PovMaterial.WoodTrack,
  ): void {
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;
    const rx0 = Math.abs(tz) < 0.9 ? -ty : 0;
    const ry0 = Math.abs(tz) < 0.9 ? tx : -tz;
    const rz0 = Math.abs(tz) < 0.9 ? 0 : ty;
    const rLen = Math.hypot(rx0, ry0, rz0) || 1;
    const ux = rx0 / rLen;
    const uy = ry0 / rLen;
    const uz = rz0 / rLen;
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;

    const ring = (p: readonly [number, number, number], r: number) =>
      Array.from({ length: segs }, (_, i) => {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = ux * ca + vx * sa;
        const ny = uy * ca + vy * sa;
        const nz = uz * ca + vz * sa;
        return [p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz] as const;
      });
    const aRing = ring(p0, r0);
    const bRing = ring(p1, r1);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const a0 = aRing[i]!;
      const a1 = aRing[j]!;
      const b1 = bRing[j]!;
      const b0 = bRing[i]!;
      this.pushVert(a0[0], a0[1], a0[2], a0[3], a0[4], a0[5], col0, mat);
      this.pushVert(a1[0], a1[1], a1[2], a1[3], a1[4], a1[5], col0, mat);
      this.pushVert(b1[0], b1[1], b1[2], b1[3], b1[4], b1[5], col1, mat);
      this.pushVert(a0[0], a0[1], a0[2], a0[3], a0[4], a0[5], col0, mat);
      this.pushVert(b1[0], b1[1], b1[2], b1[3], b1[4], b1[5], col1, mat);
      this.pushVert(b0[0], b0[1], b0[2], b0[3], b0[4], b0[5], col1, mat);
    }
  }

  /**
   * Lush smooth-normal ruffled foliage cluster with organic leafy lobe perturbation,
   * outward-blended crown normals (zero rock facets!), and rich underside-to-sunlit-top AO.
   * Uses a compact 2-ring smooth geodesic profile (~24 tris/cluster) so dense 600-tree forests fly at 60 FPS!
   */
  addFoliageCluster(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    crownCenterZ: number,
    deepCol: TreeRgb,
    midCol: TreeRgb,
    sunCol: TreeRgb,
    phase = 0,
    segs = 6,
    mat: number = PovMaterial.Foliage,
  ): void {
    const rings = [
      { elev: -0.36, scale: 0.94, twist: 0 },
      { elev: 0.42, scale: 0.84, twist: Math.PI / segs },
    ] as const;

    const evalPt = (
      a: number,
      elev: number,
      scale: number,
    ): [number, number, number, number, number, number, TreeRgb] => {
      const ruffle =
        1 +
        0.13 * Math.sin(a * 3 + phase) * (1 - Math.abs(elev) * 0.4) +
        0.07 * Math.cos(a * 5 - phase * 1.3);
      const px = cx + Math.cos(a) * rx * scale * ruffle;
      const py = cy + Math.sin(a) * ry * scale * ruffle;
      const pz = cz + elev * rz * (0.95 + 0.08 * Math.sin(a * 4 + phase));

      // Blend local outward normal with macro tree-crown outward+upward normal for soft lush shading
      const lx = (px - cx) / Math.max(0.05, rx);
      const ly = (py - cy) / Math.max(0.05, ry);
      const lz = (pz - cz) / Math.max(0.05, rz);
      const nx = lx * 0.58 + px * 0.48;
      const ny = ly * 0.58 + py * 0.48;
      const nz = lz * 0.52 + (pz - crownCenterZ) * 0.5 + 0.4;

      // Height + radial exposure AO: deep forest shade inside/underneath, warm golden sunlight on upper crown
      const vertGrad = clamp01((elev + 0.95) * 0.52);
      const crownLift = clamp01((pz - (crownCenterZ - 0.35)) / 0.85);
      const radialOut = clamp01(Math.hypot(px, py) / 0.55);
      const leafDapple = 0.07 * Math.sin(a * 5 + phase * 2.1);
      const litT = clamp01(vertGrad * 0.5 + crownLift * 0.35 + radialOut * 0.15 + leafDapple);
      const col =
        litT < 0.46
          ? mixTreeRgb(deepCol, midCol, litT / 0.46)
          : mixTreeRgb(midCol, sunCol, (litT - 0.46) / 0.54);

      return [px, py, pz, nx, ny, nz, col];
    };

    const botPt: [number, number, number, number, number, number, TreeRgb] = [
      cx,
      cy,
      cz - rz * 0.88,
      cx * 0.25,
      cy * 0.25,
      -0.9,
      deepCol,
    ];
    const topPt: [number, number, number, number, number, number, TreeRgb] = [
      cx,
      cy,
      cz + rz * 0.96,
      cx * 0.32,
      cy * 0.32,
      0.95,
      sunCol,
    ];

    const r0 = Array.from({ length: segs }, (_, i) =>
      evalPt((i / segs) * Math.PI * 2 + rings[0].twist, rings[0].elev, rings[0].scale),
    );
    const r1 = Array.from({ length: segs }, (_, i) =>
      evalPt((i / segs) * Math.PI * 2 + rings[1].twist, rings[1].elev, rings[1].scale),
    );

    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      // Bottom fan
      this.pushVert(botPt[0], botPt[1], botPt[2], botPt[3], botPt[4], botPt[5], botPt[6], mat);
      this.pushVert(
        r0[j]![0],
        r0[j]![1],
        r0[j]![2],
        r0[j]![3],
        r0[j]![4],
        r0[j]![5],
        r0[j]![6],
        mat,
      );
      this.pushVert(
        r0[i]![0],
        r0[i]![1],
        r0[i]![2],
        r0[i]![3],
        r0[i]![4],
        r0[i]![5],
        r0[i]![6],
        mat,
      );
      // Mid equatorial band
      this.pushVert(
        r0[i]![0],
        r0[i]![1],
        r0[i]![2],
        r0[i]![3],
        r0[i]![4],
        r0[i]![5],
        r0[i]![6],
        mat,
      );
      this.pushVert(
        r0[j]![0],
        r0[j]![1],
        r0[j]![2],
        r0[j]![3],
        r0[j]![4],
        r0[j]![5],
        r0[j]![6],
        mat,
      );
      this.pushVert(
        r1[j]![0],
        r1[j]![1],
        r1[j]![2],
        r1[j]![3],
        r1[j]![4],
        r1[j]![5],
        r1[j]![6],
        mat,
      );
      this.pushVert(
        r0[i]![0],
        r0[i]![1],
        r0[i]![2],
        r0[i]![3],
        r0[i]![4],
        r0[i]![5],
        r0[i]![6],
        mat,
      );
      this.pushVert(
        r1[j]![0],
        r1[j]![1],
        r1[j]![2],
        r1[j]![3],
        r1[j]![4],
        r1[j]![5],
        r1[j]![6],
        mat,
      );
      this.pushVert(
        r1[i]![0],
        r1[i]![1],
        r1[i]![2],
        r1[i]![3],
        r1[i]![4],
        r1[i]![5],
        r1[i]![6],
        mat,
      );
      // Top sunlit crown fan
      this.pushVert(
        r1[i]![0],
        r1[i]![1],
        r1[i]![2],
        r1[i]![3],
        r1[i]![4],
        r1[i]![5],
        r1[i]![6],
        mat,
      );
      this.pushVert(
        r1[j]![0],
        r1[j]![1],
        r1[j]![2],
        r1[j]![3],
        r1[j]![4],
        r1[j]![5],
        r1[j]![6],
        mat,
      );
      this.pushVert(topPt[0], topPt[1], topPt[2], topPt[3], topPt[4], topPt[5], topPt[6], mat);
    }
  }

  /** Adds a scalloped, serrated evergreen conifer bough whorl (not a flat geometric cone!). */
  addConiferWhorl(
    ox: number,
    oy: number,
    zBot: number,
    zTop: number,
    rOuter: number,
    rTop: number,
    phase: number,
    deepCol: TreeRgb,
    midCol: TreeRgb,
    tipCol: TreeRgb,
  ): void {
    const boughs = 4;
    const pts = boughs * 2; // Alternating long drooping bough tips & recessed notches
    const botRing: Array<[number, number, number, number, number, number, TreeRgb]> = [];
    const topRing: Array<[number, number, number, number, number, number, TreeRgb]> = [];
    const underCenter: [number, number, number] = [ox, oy, zBot - 0.01];

    for (let i = 0; i < pts; i++) {
      const a = phase + (i / pts) * Math.PI * 2;
      const isTip = (i & 1) === 0;
      const rB = rOuter * (isTip ? 1.09 : 0.74);
      const zB = zBot + (isTip ? -0.04 : 0.045);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const bCol = isTip ? tipCol : deepCol;
      const tCol = isTip ? mixTreeRgb(midCol, tipCol, 0.55) : midCol;
      botRing.push([ox + ca * rB, oy + sa * rB, zB, ca * 0.78, sa * 0.78, 0.56, bCol]);
      topRing.push([ox + ca * rTop, oy + sa * rTop, zTop, ca * 0.55, sa * 0.55, 0.82, tCol]);
    }

    for (let i = 0; i < pts; i++) {
      const j = (i + 1) % pts;
      const b0 = botRing[i]!;
      const b1 = botRing[j]!;
      const t1 = topRing[j]!;
      const t0 = topRing[i]!;
      // Upper sunlit evergreen skirt
      this.pushVert(b0[0], b0[1], b0[2], b0[3], b0[4], b0[5], b0[6], PovMaterial.Foliage);
      this.pushVert(b1[0], b1[1], b1[2], b1[3], b1[4], b1[5], b1[6], PovMaterial.Foliage);
      this.pushVert(t1[0], t1[1], t1[2], t1[3], t1[4], t1[5], t1[6], PovMaterial.Foliage);

      this.pushVert(b0[0], b0[1], b0[2], b0[3], b0[4], b0[5], b0[6], PovMaterial.Foliage);
      this.pushVert(t1[0], t1[1], t1[2], t1[3], t1[4], t1[5], t1[6], PovMaterial.Foliage);
      this.pushVert(t0[0], t0[1], t0[2], t0[3], t0[4], t0[5], t0[6], PovMaterial.Foliage);

      // Soft shaded forest underside closing the whorl cleanly without pitch-black rim seams
      const darkUnder: TreeRgb = [deepCol[0] * 0.78, deepCol[1] * 0.82, deepCol[2] * 0.84];
      this.pushVert(
        underCenter[0],
        underCenter[1],
        underCenter[2],
        0,
        0,
        -0.25,
        darkUnder,
        PovMaterial.Foliage,
      );
      this.pushVert(
        b1[0],
        b1[1],
        b1[2],
        b1[3] * 0.5,
        b1[4] * 0.5,
        -0.12,
        darkUnder,
        PovMaterial.Foliage,
      );
      this.pushVert(
        b0[0],
        b0[1],
        b0[2],
        b0[3] * 0.5,
        b0[4] * 0.5,
        -0.12,
        darkUnder,
        PovMaterial.Foliage,
      );
    }
  }

  finish(): BakedLocalMesh {
    return {
      data: new Float32Array(this.data),
      vertexCount: this.data.length / LIT_VERTEX_STRIDE,
    };
  }
}

const BARK_DARK: TreeRgb = [0.24, 0.16, 0.1];
const BARK_MID: TreeRgb = [0.35, 0.23, 0.14];
const BARK_WARM: TreeRgb = [0.42, 0.28, 0.17];
const BIRCH_WHITE: TreeRgb = [0.86, 0.85, 0.8];
const BIRCH_STRIPE: TreeRgb = [0.26, 0.24, 0.22];

function buildConifer3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  // Solid flared pine trunk anchored below ground (-0.08) so zero base gap on any slope
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.08, r: 0.135, flare: 0.14, col: BARK_DARK },
      { x: 0, y: 0, z: 0.28, r: 0.092, col: BARK_MID },
      { x: 0, y: 0, z: 1.65, r: 0.024, col: BARK_WARM },
    ],
    6,
  );
  const deepPine: TreeRgb = [0.09, 0.22, 0.1];
  const midPine: TreeRgb = [0.19, 0.39, 0.13];
  const sunPine: TreeRgb = [0.38, 0.59, 0.18];
  const crownTip: TreeRgb = [0.48, 0.68, 0.21];

  const whorls: ReadonlyArray<
    readonly [number, number, number, number, number, number, number, number]
  > = [
    [0.015, -0.01, 0.24, 0.78, 0.62, 0.24, 0.0, 0.0],
    [-0.016, 0.014, 0.62, 1.16, 0.53, 0.19, 0.55, 0.24],
    [0.012, 0.01, 0.98, 1.5, 0.42, 0.14, 1.12, 0.5],
    [-0.01, -0.012, 1.32, 1.84, 0.3, 0.08, 0.34, 0.76],
    [0.0, 0.0, 1.64, 2.22, 0.18, 0.008, 0.86, 1.0],
  ];
  for (const [ox, oy, z0, z1, r0, r1, phase, hFrac] of whorls) {
    const dCol = mixTreeRgb(deepPine, midPine, hFrac * 0.35);
    const mCol = mixTreeRgb(midPine, sunPine, hFrac * 0.55);
    const tCol = mixTreeRgb(sunPine, crownTip, hFrac);
    b.addConiferWhorl(ox, oy, z0, z1, r0, r1, phase, dCol, mCol, tCol);
  }
  return b.finish();
}

function buildOak3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  // Solid buttressed oak trunk + 3 organic spreading limbs (zero holes!)
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.08, r: 0.165, flare: 0.18, col: BARK_DARK },
      { x: 0, y: 0, z: 0.14, r: 0.125, flare: 0.07, col: BARK_DARK },
      { x: 0.01, y: -0.01, z: 0.52, r: 0.1, col: BARK_MID },
      { x: 0.015, y: 0.01, z: 0.84, r: 0.082, col: BARK_WARM },
    ],
    6,
  );
  b.addBranch([0.01, 0, 0.66], [0.3, 0.16, 1.05], 0.056, 0.03, BARK_MID, BARK_DARK, 5);
  b.addBranch([0.01, 0, 0.68], [-0.28, -0.15, 1.07], 0.054, 0.028, BARK_MID, BARK_DARK, 5);
  b.addBranch([0.01, 0, 0.72], [-0.08, 0.28, 1.09], 0.052, 0.028, BARK_MID, BARK_DARK, 5);

  // Lush RCT3 sunlit oak palette: deep forest interior -> rich meadow mid -> warm sunlit golden-lime crown
  const oakDeep: TreeRgb = [0.12, 0.27, 0.09];
  const oakMid: TreeRgb = [0.29, 0.52, 0.13];
  const oakSun: TreeRgb = [0.58, 0.76, 0.19];

  const clusters: ReadonlyArray<readonly [number, number, number, number, number, number, number]> =
    [
      [-0.31, -0.18, 1.05, 0.38, 0.36, 0.27, 0.2],
      [0.32, -0.14, 1.07, 0.37, 0.35, 0.27, 1.3],
      [0.04, 0.33, 1.11, 0.39, 0.36, 0.28, 2.4],
      [-0.1, -0.32, 1.12, 0.36, 0.34, 0.26, 3.5],
      [-0.24, 0.2, 1.28, 0.35, 0.33, 0.27, 4.6],
      [0.24, 0.17, 1.31, 0.36, 0.33, 0.27, 5.7],
      [0.0, 0.03, 1.5, 0.4, 0.38, 0.29, 1.1],
    ];
  for (const [cx, cy, cz, rx, ry, rz, ph] of clusters) {
    b.addFoliageCluster(cx, cy, cz, rx, ry, rz, 1.22, oakDeep, oakMid, oakSun, ph, 5);
  }
  return b.finish();
}

function buildBirch3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.08, r: 0.09, flare: 0.12, col: BIRCH_STRIPE },
      { x: 0, y: 0, z: 0.22, r: 0.072, col: BIRCH_WHITE },
      { x: 0.01, y: 0, z: 0.48, r: 0.064, col: BIRCH_STRIPE },
      { x: 0.014, y: 0.006, z: 0.78, r: 0.055, col: BIRCH_WHITE },
      { x: 0.01, y: 0.01, z: 1.32, r: 0.038, col: BIRCH_WHITE },
    ],
    6,
  );
  b.addBranch([0.01, 0.008, 0.88], [0.22, 0.14, 1.38], 0.028, 0.014, BIRCH_WHITE, BIRCH_WHITE, 5);
  b.addBranch([0.01, 0.008, 0.96], [-0.21, -0.14, 1.44], 0.026, 0.014, BIRCH_WHITE, BIRCH_WHITE, 5);

  const birchDeep: TreeRgb = [0.2, 0.39, 0.11];
  const birchMid: TreeRgb = [0.42, 0.64, 0.16];
  const birchSun: TreeRgb = [0.7, 0.84, 0.24];

  const clusters: ReadonlyArray<readonly [number, number, number, number, number, number, number]> =
    [
      [-0.22, -0.14, 1.26, 0.3, 0.28, 0.27, 0.3],
      [0.23, 0.14, 1.36, 0.3, 0.29, 0.28, 1.5],
      [-0.14, 0.22, 1.56, 0.29, 0.28, 0.28, 2.7],
      [0.16, -0.16, 1.64, 0.29, 0.27, 0.27, 3.9],
      [0.02, 0.03, 1.92, 0.3, 0.28, 0.29, 5.1],
    ];
  for (const [cx, cy, cz, rx, ry, rz, ph] of clusters) {
    b.addFoliageCluster(cx, cy, cz, rx, ry, rz, 1.56, birchDeep, birchMid, birchSun, ph, 5);
  }
  return b.finish();
}

function buildAutumn3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.08, r: 0.155, flare: 0.16, col: BARK_DARK },
      { x: 0, y: 0, z: 0.16, r: 0.115, flare: 0.06, col: BARK_DARK },
      { x: 0, y: 0, z: 0.84, r: 0.075, col: BARK_MID },
    ],
    6,
  );
  b.addBranch([0, 0, 0.68], [0.26, 0.15, 1.05], 0.052, 0.026, BARK_MID, BARK_DARK, 5);
  b.addBranch([0, 0, 0.72], [-0.25, -0.14, 1.07], 0.05, 0.026, BARK_MID, BARK_DARK, 5);

  const autDeep: TreeRgb = [0.46, 0.14, 0.08];
  const autMid: TreeRgb = [0.8, 0.34, 0.1];
  const autGold: TreeRgb = [0.95, 0.68, 0.18];

  const clusters: ReadonlyArray<readonly [number, number, number, number, number, number, number]> =
    [
      [-0.28, -0.15, 1.06, 0.38, 0.36, 0.27, 0.4],
      [0.29, -0.13, 1.08, 0.37, 0.35, 0.27, 1.6],
      [0.03, 0.29, 1.13, 0.39, 0.36, 0.28, 2.8],
      [-0.22, 0.18, 1.3, 0.35, 0.33, 0.26, 4.0],
      [0.2, -0.18, 1.29, 0.35, 0.33, 0.26, 5.2],
      [0.02, 0.02, 1.49, 0.38, 0.36, 0.28, 0.9],
    ];
  for (const [cx, cy, cz, rx, ry, rz, ph] of clusters) {
    b.addFoliageCluster(cx, cy, cz, rx, ry, rz, 1.22, autDeep, autMid, autGold, ph, 5);
  }
  return b.finish();
}

function buildBlossom3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  const cherryBark: TreeRgb = [0.25, 0.17, 0.15];
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.08, r: 0.142, flare: 0.15, col: cherryBark },
      { x: 0, y: 0, z: 0.16, r: 0.105, flare: 0.05, col: cherryBark },
      { x: 0.01, y: 0, z: 0.84, r: 0.072, col: [0.32, 0.22, 0.2] },
    ],
    6,
  );
  b.addBranch([0.01, 0, 0.66], [0.26, 0.15, 1.03], 0.048, 0.024, cherryBark, cherryBark, 5);
  b.addBranch([0.01, 0, 0.7], [-0.24, -0.15, 1.05], 0.046, 0.024, cherryBark, cherryBark, 5);

  const pinkDeep: TreeRgb = [0.68, 0.36, 0.46];
  const pinkMid: TreeRgb = [0.91, 0.62, 0.72];
  const pinkPale: TreeRgb = [0.99, 0.86, 0.91];

  const clusters: ReadonlyArray<readonly [number, number, number, number, number, number, number]> =
    [
      [-0.28, -0.15, 1.05, 0.38, 0.35, 0.26, 0.5],
      [0.27, -0.11, 1.07, 0.37, 0.35, 0.26, 1.7],
      [0.04, 0.28, 1.11, 0.38, 0.35, 0.27, 2.9],
      [-0.2, 0.17, 1.28, 0.35, 0.33, 0.25, 4.1],
      [0.19, -0.17, 1.27, 0.34, 0.32, 0.25, 5.3],
      [0.02, 0.02, 1.46, 0.37, 0.35, 0.26, 0.8],
    ];
  for (const [cx, cy, cz, rx, ry, rz, ph] of clusters) {
    b.addFoliageCluster(cx, cy, cz, rx, ry, rz, 1.2, pinkDeep, pinkMid, pinkPale, ph, 5);
  }
  return b.finish();
}

function buildTopiary3DBaked(): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  const stoneUrn: TreeRgb = [0.74, 0.72, 0.67];
  const stoneRim: TreeRgb = [0.82, 0.8, 0.75];
  b.addTrunk(
    [
      { x: 0, y: 0, z: -0.04, r: 0.16, col: stoneUrn },
      { x: 0, y: 0, z: 0.18, r: 0.21, col: stoneUrn },
      { x: 0, y: 0, z: 0.24, r: 0.235, col: stoneRim },
      { x: 0, y: 0, z: 0.25, r: 0.18, col: stoneUrn },
    ],
    8,
    PovMaterial.Masonry,
  );
  b.addTrunk(
    [
      { x: 0, y: 0, z: 0.22, r: 0.055, col: BARK_DARK },
      { x: 0, y: 0, z: 1.4, r: 0.036, col: BARK_MID },
    ],
    5,
  );
  const deep: TreeRgb = [0.13, 0.3, 0.11];
  const mid: TreeRgb = [0.27, 0.52, 0.16];
  const sun: TreeRgb = [0.48, 0.72, 0.22];
  b.addFoliageCluster(0, 0, 0.58, 0.28, 0.28, 0.24, 0.6, deep, mid, sun, 0, 7);
  b.addFoliageCluster(0, 0, 0.98, 0.22, 0.22, 0.2, 0.98, deep, mid, sun, 1.2, 7);
  b.addFoliageCluster(0, 0, 1.3, 0.15, 0.15, 0.18, 1.3, deep, mid, sun, 2.4, 7);
  return b.finish();
}

/** Lush multi-lobe smooth-normal park shrub (replaces angular rocks!). */
function buildShrub3DBaked(variant: number): BakedLocalMesh {
  const b = new SmoothTreeBuilder();
  const palettes: ReadonlyArray<readonly [TreeRgb, TreeRgb, TreeRgb]> = [
    [
      [0.12, 0.28, 0.1],
      [0.28, 0.54, 0.14],
      [0.56, 0.76, 0.2],
    ],
    [
      [0.14, 0.3, 0.11],
      [0.34, 0.58, 0.15],
      [0.64, 0.8, 0.22],
    ],
    [
      [0.11, 0.26, 0.12],
      [0.24, 0.48, 0.16],
      [0.48, 0.68, 0.21],
    ],
    [
      [0.16, 0.3, 0.1],
      [0.36, 0.56, 0.14],
      [0.62, 0.76, 0.19],
    ],
  ];
  const [deep, mid, sun] = palettes[variant & 3]!;
  const ph = variant * 1.37;
  // Lush low-hugging shrub lobes grounded seamlessly into the lawn (zero protruding base ring!)
  b.addFoliageCluster(-0.14, -0.1, 0.13, 0.27, 0.25, 0.17, 0.16, deep, mid, sun, ph, 5);
  b.addFoliageCluster(0.15, -0.08, 0.14, 0.27, 0.25, 0.18, 0.16, deep, mid, sun, ph + 1.5, 5);
  b.addFoliageCluster(0.01, 0.14, 0.17, 0.28, 0.26, 0.19, 0.18, deep, mid, sun, ph + 3.1, 5);
  b.addFoliageCluster(-0.02, -0.02, 0.24, 0.21, 0.2, 0.15, 0.22, deep, mid, sun, ph + 4.4, 5);
  return b.finish();
}

// ============================================================================
// MODEL REGISTRY & CACHES
// ============================================================================

const SMOOTH_TREE_BUILDERS: Readonly<Record<string, () => BakedLocalMesh>> = {
  'tree-conifer': buildConifer3DBaked,
  'tree-oak': buildOak3DBaked,
  'tree-birch': buildBirch3DBaked,
  'tree-autumn': buildAutumn3DBaked,
  'tree-blossom': buildBlossom3DBaked,
  'tree-topiary': buildTopiary3DBaked,
};

const MESH_TREE_BUILDERS: Readonly<Record<string, () => Mesh>> = {
  'tree-palm': palmTreeMesh,
  'tree-cactus': cactusTreeMesh,
};

function isBaseTreeSprite(sprite: string): boolean {
  return sprite in SMOOTH_TREE_BUILDERS || sprite in MESH_TREE_BUILDERS;
}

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

function getOrBuildSmooth(key: string, build: () => BakedLocalMesh): BakedLocalMesh {
  let baked = bakedCache.get(key);
  if (!baked) {
    baked = build();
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
  if (sp in SMOOTH_TREE_BUILDERS) {
    return getOrBuildSmooth(`tree-smooth:${sp}`, SMOOTH_TREE_BUILDERS[sp]!);
  }
  if (sp in MESH_TREE_BUILDERS) {
    return getOrBake(`tree:${sp}`, MESH_TREE_BUILDERS[sp]!, {
      maxTriangles: 1400,
      isTreeFoliageHint: sp !== 'tree-cactus',
    });
  }
  if (sp === 'shrub') {
    const variant = (sx * 7 + sy * 13) & 3;
    return getOrBuildSmooth(`shrub-smooth:${variant}`, () => buildShrub3DBaked(variant));
  }
  if (sp === 'flower-bed') {
    const variant = (sx * 5 + sy * 11) & 3;
    return getOrBake(`flower-bed:${variant}`, () => flowerBedMesh(variant, 0, 0), {
      maxTriangles: 4000,
    });
  }
  if (WALL_STYLES.has(sp as WallStyle)) {
    return getOrBake(`wall:${sp}:${edge & 3}`, () => wallMesh(sp as WallStyle, edge & 3, 0), {
      maxTriangles: 4000,
      shaderExpectsLevels: true,
    });
  }
  const builder = SCENERY_MODELS[sp];
  if (builder) {
    return getOrBake(`scenery:${sp}`, builder, {
      maxTriangles: 6_000,
    });
  }
  return null;
}

function resolveZooBarrierBaked(style: string, edge: number): BakedLocalMesh {
  return getOrBake(
    `zoo-wall:${style}:${edge & 3}`,
    () => {
      const mesh = zooWallMesh(style, edge & 3, 0);
      // For 3D POV, translucent Aquarium acrylic glass & water volumes are rendered in Pass 4 with
      // real Fresnel reflections, so drop the opaque 2D-sprite diagonal foam glint stick.
      if (style === 'barrier-aquarium-glass') {
        return mesh.filter((tri) => tri.material.ramp !== RAMP_FOAM);
      }
      return mesh;
    },
    {
      maxTriangles: 2_400,
      shaderExpectsLevels: true,
    },
  );
}

function resolveStationHutBaked(
  type: RideType,
  part: 'entrance' | 'exit',
  styleId: number,
): BakedLocalMesh {
  const themed = stationStyle(styleId)?.sprite;
  if (themed) {
    return getOrBake(`hut-themed:${styleId}:${part}`, () => themedStationHutMesh(styleId, part), {
      maxTriangles: 2_800,
      shaderExpectsLevels: true,
    });
  }
  const cat = RIDE_CATALOG[type]?.category ?? 'coaster';
  return getOrBake(`hut:${cat}:${part}`, () => stationHutMesh(cat, part), {
    maxTriangles: 2_800,
    shaderExpectsLevels: true,
  });
}

function resolveFacilityBaked(type: RideType): BakedLocalMesh | null {
  const slug = rideSlug(type);
  const fac = FACILITY_BY_SLUG.get(slug);
  if (fac) {
    return getOrBake(`facility:${slug}`, () => fac.build(0), {
      maxTriangles: 2_800,
      shaderExpectsLevels: true,
    });
  }
  const rideMod = RIDE_MODEL_BY_SLUG.get(slug);
  if (rideMod) {
    return getOrBake(`ride-static:${slug}`, () => rideMod.build(0), { maxTriangles: 4_800 });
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
  // Quantize long frame strips (e.g. 105-frame Swinging Ship) into 12 smooth cached poses
  const maxQuantized = Math.min(model.frames, 12);
  const qIdx =
    model.frames > maxQuantized
      ? Math.round((frameIdx / Math.max(1, model.frames - 1)) * (maxQuantized - 1))
      : frameIdx;
  const actualFrame =
    model.frames > maxQuantized
      ? Math.round((qIdx / Math.max(1, maxQuantized - 1)) * (model.frames - 1))
      : qIdx;
  const baked = getOrBake(`flat-ride:${slug}:f${actualFrame}`, () => model.build(actualFrame), {
    maxTriangles: 4_800,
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
      { maxTriangles: 2800 },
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
      { maxTriangles: 3200 },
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
      { maxTriangles: 3600 },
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
  /** `clearance` defaults to an enforced envelope from the snapshot's tracks; `null` disables it. */
  buildStaticPropsMesh(
    map: MapData,
    snapshot: Snapshot,
    clearance?: PovClearanceOptions | null,
  ): LitMeshData;
  buildStaticAndInstancedScene(
    map: MapData,
    snapshot: Snapshot,
    clearance?: PovClearanceOptions | null,
  ): { staticMesh: LitMeshData; instanced: PovInstancedSceneData };
  /** With `clearance`, animated rides are trimmed once per layout and animals in a train's path skipped. */
  buildDynamicPropsMesh(
    snapshot: Snapshot,
    map: MapData,
    camEye: PovVec3,
    timeSec: number,
    clearance?: PovClearanceOptions | null,
  ): LitMeshData;
}

function has3dScenery(sprite: string): boolean {
  return (
    isBaseTreeSprite(sprite) ||
    resolveInstancedFoliageSpec(sprite) !== null ||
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

const GREEN_FOLIAGE_SHADES: ReadonlyArray<readonly [number, number, number]> = [
  [0.84, 0.92, 0.78], // Deep sunlit spruce
  [0.95, 1.0, 0.84], // Classic sunlit park oak
  [1.06, 1.05, 0.82], // Warm golden-meadow green
  [1.12, 1.09, 0.78], // Bright sunlit emergent canopy
  [0.88, 0.96, 0.88], // Fresh woodland emerald
  [1.0, 0.98, 0.74], // Rich warm olive-moss woodland
];

const GROVE_COMPANION_TREES: readonly string[] = ['tree-conifer', 'tree-oak', 'tree-birch'];

function tileHash01(x: number, y: number, salt: number): number {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Distant instanced foliage outside the park for each horizon biome. */
const HORIZON_FOLIAGE: Readonly<
  Record<
    PovHorizonBiome,
    {
      kinds: readonly InstancedFoliageKind[];
      /** Placement hash below which a slot stays an open clearing. */
      clearing: number;
      /** Highest ground rise above the park skirt that still grows trees. */
      maxRise: number;
      /** Ring bands (tiles outside the park) that get instanced trees. */
      bands: readonly number[];
      tint: readonly [number, number, number];
    }
  >
> = {
  temperate: {
    kinds: ['oak', 'conifer', 'oak', 'birch', 'conifer', 'autumn'],
    clearing: 0.28,
    maxRise: Infinity,
    bands: [9, 22, 44],
    tint: [1, 1, 1],
  },
  tundra: {
    kinds: ['snow-conifer'],
    clearing: 0.34,
    maxRise: 7,
    bands: [9],
    tint: [0.96, 0.98, 1.02],
  },
  desert: {
    kinds: ['cactus', 'palm', 'cactus'],
    clearing: 0.66,
    maxRise: 2.6,
    bands: [9, 22, 44],
    tint: [1, 0.96, 0.86],
  },
  'tropical-coast': {
    kinds: ['palm'],
    clearing: 0.3,
    maxRise: Infinity,
    bands: [9, 22, 44],
    tint: [1, 1, 1],
  },
  savanna: {
    kinds: ['acacia'],
    clearing: 0.52,
    maxRise: 3.2,
    bands: [9, 22, 44],
    tint: [1.04, 0.98, 0.76],
  },
  highland: {
    kinds: ['conifer'],
    clearing: 0.38,
    maxRise: 4.5,
    bands: [9],
    tint: [0.78, 0.84, 0.8],
  },
};

function treeFoliageTint(
  sprite: string,
  sx: number,
  sy: number,
  salt: number,
): readonly [number, number, number] {
  if (
    sprite === 'snowy-pine-tree' ||
    sprite === 'frosty-birch-tree' ||
    sprite === 'tree-cactus' ||
    sprite === 'giant-saguaro-cactus' ||
    sprite === 'prickly-pear-cluster' ||
    sprite === 'joshua-tree'
  ) {
    const j = 0.96 + tileHash01(sx, sy, salt + 1) * 0.08;
    return [j, j, j];
  }
  if (sprite === 'tree-autumn') {
    const r = 0.92 + tileHash01(sx, sy, salt + 1) * 0.18;
    const g = 0.84 + tileHash01(sx, sy, salt + 2) * 0.26;
    const b = 0.82 + tileHash01(sx, sy, salt + 3) * 0.2;
    return [r, g, b];
  }
  if (sprite === 'tree-blossom') {
    const r = 0.92 + tileHash01(sx, sy, salt + 1) * 0.14;
    const g = 0.86 + tileHash01(sx, sy, salt + 2) * 0.18;
    const b = 0.9 + tileHash01(sx, sy, salt + 3) * 0.16;
    return [r, g, b];
  }
  const base =
    GREEN_FOLIAGE_SHADES[
      Math.floor(tileHash01(sx, sy, salt) * GREEN_FOLIAGE_SHADES.length) %
        GREEN_FOLIAGE_SHADES.length
    ]!;
  const jitter = 0.94 + tileHash01(sx, sy, salt + 5) * 0.12;
  return [base[0] * jitter, base[1] * jitter, base[2] * jitter];
}

function staticPropsFingerprint(map: MapData, snapshot: Snapshot): string {
  let h =
    ((map.sceneryCount ?? 0) * 2654435761) ^
    ((map.pathCount ?? 0) * 2246822519) ^
    (snapshot.tracks.count * 3266489917);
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
  return `${scCount}:${snapshot.rides.count}:${snapshot.tracks.count}:${h >>> 0}`;
}

/**
 * Builds the cached static 3D world mesh for all non-animated park objects:
 * - Modular tower bases/shafts/tops, static flat rides, stalls, shops, facilities, entrance/exit huts
 * - Zoo exhibit barriers & keeper gates
 * - Pathway lamps, benches, bins, rain shelters, queue TVs
 * - All 3D landmarks, themed scenery, fountains, rocks, shrubs, flower beds, and organic overlapping forests
 * Ordered by visual priority (hero landmarks/rides/stalls/barriers first, then primary trees, then dense
 * grove companion trees/understory) so even enormous maps stay comfortably within vertex budgets.
 */
function buildStaticSceneInternal(
  map: MapData,
  snapshot: Snapshot,
  instancedOut: PovInstancedSceneData | null,
  clearance: PovClearanceOptions | null,
): LitMeshData {
  const acc = new LitVertexAccumulator(65536, MAX_STATIC_VERTICES * LIT_VERTEX_STRIDE);
  acc.clearance = clearance;

  const pushInstFoliage = (kind: InstancedFoliageKind, placement: InstancedPlacement): void => {
    if (!instancedOut) return;
    if (clearance) {
      const arch = getInstancedFoliageArchetypes().get(kind);
      const meshes = arch
        ? [arch.lod0Opaque, arch.lod0Leaves, arch.lod1Opaque, arch.lod1Leaves]
        : [];
      if (!keepInstancedClear(clearance, meshes, placement, acc.category, kind)) return;
    }
    let list = instancedOut.foliage.get(kind);
    if (!list) {
      list = [];
      instancedOut.foliage.set(kind, list);
    }
    list.push(placement);
  };

  const pushInstFurniture = (kind: InstancedFurnitureKind, placement: InstancedPlacement): void => {
    if (!instancedOut) return;
    if (clearance) {
      const arch = getInstancedFurnitureArchetypes().get(kind);
      if (!keepInstancedClear(clearance, arch ? [arch.mesh] : [], placement, 'path-prop', kind))
        return;
    }
    let list = instancedOut.furniture.get(kind);
    if (!list) {
      list = [];
      instancedOut.furniture.set(kind, list);
    }
    list.push(placement);
  };

  // Fast O(1) tile occupancy bitmask for organic tree jitter clamping & dense grove companion placement
  const TILE_BLOCKED = 1; // paths, water, rides, entrances/exits, landmarks, non-tree scenery, zoo barriers, tracks
  const TILE_TRACK_CLEAR = 2; // 1-tile clearance ring around coaster/water/transport tracks
  const TILE_TREE = 4;
  const mapW = map.width;
  const mapH = map.height;
  const tileMask = new Uint8Array(mapW * mapH);
  const markTile = (tx: number, ty: number, bit: number) => {
    if (tx >= 0 && ty >= 0 && tx < mapW && ty < mapH) {
      tileMask[ty * mapW + tx]! |= bit;
    }
  };

  // Mark water tiles as blocked
  const water = map.waterLevel;
  if (water) {
    for (let i = 0; i < mapW * mapH; i++) {
      if ((water[i] ?? 0) > (map.heights[i] ?? 0)) {
        tileMask[i]! |= TILE_BLOCKED;
      }
    }
  }

  // Mark coaster/water/transport track tiles + 1-tile clearance ring
  const trackData = snapshot.tracks.data;
  for (let i = 0; i < snapshot.tracks.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const tx = Math.floor(trackData[o]! / TILE_UNITS);
    const ty = Math.floor(trackData[o + 1]! / TILE_UNITS);
    markTile(tx, ty, TILE_BLOCKED | TILE_TRACK_CLEAR);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        markTile(tx + dx, ty + dy, TILE_TRACK_CLEAR);
      }
    }
  }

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

    if (!def.usesTrack) {
      for (const [fx, fy] of rideFootprintTiles(def, rx, ry, dir, mazeSize)) {
        markTile(fx, fy, TILE_BLOCKED);
      }
    }

    const isService =
      def.category === 'stall' || def.category === 'shop' || def.category === 'facility';
    acc.category = isService ? 'stall' : 'ride';

    const appendPovScaffolding = (
      tiles: ReadonlyArray<readonly [number, number]>,
      floorLevel: number,
      masonry: boolean,
    ): void => {
      const floorY = floorLevel * LEVEL_TO_Y;
      for (const [tx, ty] of tiles) {
        if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
        const ground = map.heights[ty * mapW + tx]!;
        if (floorLevel <= ground) continue;
        const minY = ground * LEVEL_TO_Y;
        if (masonry) {
          acc.appendBox(
            tx + 0.04,
            minY,
            ty + 0.04,
            tx + 0.96,
            floorY,
            ty + 0.96,
            0.48,
            0.46,
            0.39,
            PovMaterial.Masonry,
          );
          continue;
        }
        // Underside steel deck platform
        acc.appendBox(
          tx + 0.03,
          floorY - 0.08,
          ty + 0.03,
          tx + 0.97,
          floorY - 0.005,
          ty + 0.97,
          0.36,
          0.4,
          0.44,
          PovMaterial.SteelTrack,
        );
        // Four corner vertical steel piers down to terrain
        for (const [ox, oz] of [
          [0.09, 0.09],
          [0.91, 0.09],
          [0.91, 0.91],
          [0.09, 0.91],
        ] as const) {
          const cx = tx + ox;
          const cz = ty + oz;
          const colY = terrainHeightAt3D(map, cx, cz);
          if (colY < floorY - 0.02) {
            acc.appendBox(
              cx - 0.045,
              colY,
              cz - 0.045,
              cx + 0.045,
              floorY - 0.02,
              cz + 0.045,
              0.44,
              0.49,
              0.54,
              PovMaterial.SteelTrack,
            );
          }
        }
        // Horizontal cross-beams every level down
        for (let lvl = floorLevel - 1; lvl > ground; lvl--) {
          const by = lvl * LEVEL_TO_Y;
          acc.appendBox(
            tx + 0.09,
            by - 0.03,
            ty + 0.06,
            tx + 0.91,
            by + 0.03,
            ty + 0.12,
            0.4,
            0.45,
            0.5,
            PovMaterial.SteelTrack,
          );
          acc.appendBox(
            tx + 0.09,
            by - 0.03,
            ty + 0.88,
            tx + 0.91,
            by + 0.03,
            ty + 0.94,
            0.4,
            0.45,
            0.5,
            PovMaterial.SteelTrack,
          );
          acc.appendBox(
            tx + 0.06,
            by - 0.03,
            ty + 0.09,
            tx + 0.12,
            by + 0.03,
            ty + 0.91,
            0.4,
            0.45,
            0.5,
            PovMaterial.SteelTrack,
          );
          acc.appendBox(
            tx + 0.88,
            by - 0.03,
            ty + 0.09,
            tx + 0.94,
            by + 0.03,
            ty + 0.91,
            0.4,
            0.45,
            0.5,
            PovMaterial.SteelTrack,
          );
        }
      }
    };

    if (!def.usesTrack) {
      const footprint = rideFootprintTiles(def, rx, ry, dir, mazeSize);
      appendPovScaffolding(footprint, baseLevel, isService);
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
    if (!isService && (flags & (RideFlag.EntrancePlaced | RideFlag.ExitPlaced)) !== 0) {
      const rideId = info[o + RideInfo.Id]!;
      const mazeTiles =
        type === RideType.Maze
          ? snapshot.mazeLayouts?.find((m) => m.rideId === rideId)?.tiles
          : undefined;
      const stationTiles = def.usesTrack ? rideStationTiles(snapshot.tracks, rideId) : undefined;
      if (flags & RideFlag.EntrancePlaced) {
        const ex = info[o + RideInfo.EntranceX]!;
        const ey = info[o + RideInfo.EntranceY]!;
        if (ex >= 0 && ey >= 0 && ex < mapW && ey < mapH) {
          markTile(ex, ey, TILE_BLOCKED);
          const hut = rideHutPlacement(
            map,
            type,
            rx,
            ry,
            dir,
            ex,
            ey,
            'entrance',
            mazeSize,
            mazeTiles,
            undefined,
            stationTiles,
          );
          const hutBaked = resolveStationHutBaked(type, 'entrance', style);
          const entLevel = Math.max(
            hut.level,
            info[o + RideInfo.EntranceBaseLevel]!,
            map.heights[ey * mapW + ex]!,
          );
          const hutY = Math.max(terrainHeightAt3D(map, ex + 0.5, ey + 0.5), entLevel * LEVEL_TO_Y);
          if (!hasPathSupportAt(map, ex, ey, entLevel)) {
            appendPovScaffolding([[ex, ey]], entLevel, false);
          }
          acc.appendBaked(hutBaked, ex + 0.5, hutY, ey + 0.5, ((hut.facing + 3) & 3) as Rotation);
        }
      }
      if (flags & RideFlag.ExitPlaced) {
        const ex = info[o + RideInfo.ExitX]!;
        const ey = info[o + RideInfo.ExitY]!;
        if (ex >= 0 && ey >= 0 && ex < mapW && ey < mapH) {
          markTile(ex, ey, TILE_BLOCKED);
          const hut = rideHutPlacement(
            map,
            type,
            rx,
            ry,
            dir,
            ex,
            ey,
            'exit',
            mazeSize,
            mazeTiles,
            undefined,
            stationTiles,
          );
          const hutBaked = resolveStationHutBaked(type, 'exit', style);
          const extLevel = Math.max(
            hut.level,
            info[o + RideInfo.ExitBaseLevel]!,
            map.heights[ey * mapW + ex]!,
          );
          const hutY = Math.max(terrainHeightAt3D(map, ex + 0.5, ey + 0.5), extLevel * LEVEL_TO_Y);
          if (!hasPathSupportAt(map, ex, ey, extLevel)) {
            appendPovScaffolding([[ex, ey]], extLevel, false);
          }
          acc.appendBaked(hutBaked, ex + 0.5, hutY, ey + 0.5, ((hut.facing + 3) & 3) as Rotation);
        }
      }
    }
  }

  // 2. Pathway Additions (3D Victorian Lamps, Benches, Bins, Shelters, Queue TVs)
  acc.category = 'path-prop';
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    const px = paths![o]!;
    const py = paths![o + 1]!;
    markTile(px, py, TILE_BLOCKED);
    const baseHeight = paths![o + 2]!;
    const flags = paths![o + 3]!;
    const data = paths![o + 4]!;
    const broken = (data & PATH_ADDITION_BROKEN) !== 0;

    if (flags & PathFlag.Shelter) {
      const shelterBaked = getOrBake('path:shelter', shelterMesh, { maxTriangles: 750 });
      const groundY = pathAdditionGroundZ(baseHeight, flags) / TILE_UNITS + PATH_DECK_PROP_LIFT;
      acc.appendBaked(shelterBaked, px + 0.5, groundY, py + 0.5, 0);
    }

    const propKinds: Array<{ flag: number; key: string; build: () => Mesh; isTv?: boolean }> = [];
    if (data & PATH_QUEUE_TV) {
      propKinds.push({ flag: 0, key: 'path:queue-tv', build: queueTvMesh, isTv: true });
    } else if (data & PATH_DONATION_BOX) {
      propKinds.push({
        flag: 0,
        key: 'path:donation-box',
        build: pathDonationBoxMesh,
        isTv: true,
      });
    } else if (data & PATH_INFO_SIGN) {
      propKinds.push({ flag: 0, key: 'path:info-sign', build: pathInfoSignMesh, isTv: true });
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
        const instFurnKind: InstancedFurnitureKind | null =
          instancedOut && !broken && !prop.isTv
            ? prop.flag === PathFlag.Lamp
              ? 'lamp'
              : prop.flag === PathFlag.Bench
                ? 'bench'
                : prop.flag === PathFlag.Bin
                  ? 'bin'
                  : null
            : null;
        const baked = instFurnKind ? null : getOrBake(prop.key, prop.build, { maxTriangles: 650 });
        const placements = pathAdditionPlacements(
          prop.isTv ? flags : (flags & ~PathFlag.Lamp) | prop.flag,
          baseHeight,
          prop.isTv ? data : 0,
        );
        for (const placement of placements) {
          const ax = px + 0.5 + placement.x / TILE_UNITS;
          const az = py + 0.5 + placement.y / TILE_UNITS;
          const ay = placement.groundZ / TILE_UNITS + PATH_DECK_PROP_LIFT;
          const edgeRot = (placement.edge & 3) as Rotation;
          if (instFurnKind) {
            pushInstFurniture(instFurnKind, {
              wx: ax,
              wy: ay,
              wz: az,
              xyScale: 1,
              yawRad: edgeRot * (Math.PI * 0.5),
              yScale: 1,
              leanX: 0,
              leanZ: 0,
              tintR: 1,
              tintG: 1,
              tintB: 1,
              phase: tileHash01(px, py, 91) * Math.PI * 2,
            });
          } else if (baked) {
            acc.appendBaked(baked, ax, ay, az, edgeRot);
          }
        }
      }
    }
  }

  // 3. Zoo Barriers & Non-Tree Scenery (landmarks, pyramids, fountains, rocks, walls, fences)
  // Pass A: Zoo barriers + landmarks/structures/walls/gardens first (highest hero priority)
  // Pass B: Primary trees with organic sub-tile jitter, continuous yaw & lush overlapping canopy scale
  // Pass C: Dense grove companion trees & forest-floor understory shrubs filling inter-tile gaps
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0);
  const treeIndices: number[] = [];
  acc.category = 'scenery';

  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const rawId = scData![o + 4]!;
    const sx = scData![o]!;
    const sy = scData![o + 1]!;
    const base = scData![o + 2]!;
    const flags = scData![o + 3]!;
    const rot = (flags & 3) as Rotation;

    if (rawId < 0) {
      markTile(sx, sy, TILE_BLOCKED);
      const barrierDef = renderedScenery(rawId);
      if (!barrierDef) continue;
      const barrierBaked = resolveZooBarrierBaked(barrierDef.sprite, rot);
      const tile = sy * mapW + sx;
      const slope = map.slope[tile] ?? 0;
      // `barrier-aquarium-glass` is authored at `height = 4 / PHYSICAL_Z` (4 exact land levels),
      // so scale its vertical axis by `TOWER_LEVEL_Y_SCALE` (`LEVEL_TO_Y * PHYSICAL_Z`) to align
      // its top stainless coping rail flush with `clear * LEVEL_TO_Y` and 3D tank water volumes.
      const barrierYScale =
        barrierDef.sprite === 'barrier-aquarium-glass' ? TOWER_LEVEL_Y_SCALE : 1;
      acc.appendBaked(
        barrierBaked,
        sx + 0.5,
        base * LEVEL_TO_Y,
        sy + 0.5,
        0,
        1,
        barrierYScale,
        null,
        slope !== 0 ? map : null,
      );
      continue;
    }

    const def = SCENERY_BY_ID[rawId];
    if (!def) continue;
    const isMultiTile = !!def.footprint && (def.footprint[0] > 1 || def.footprint[1] > 1);
    const instSpec = instancedOut ? resolveInstancedFoliageSpec(def.sprite) : null;
    acc.detail = def.sprite;
    if (!isMultiTile && (isBaseTreeSprite(def.sprite) || def.tree)) {
      markTile(sx, sy, TILE_TREE);
      treeIndices.push(i);
      continue;
    }

    // Mark non-tree scenery & multi-tile landmark footprints as blocked for tree jitter/companions
    markTile(sx, sy, TILE_BLOCKED);
    if (isMultiTile) {
      for (const [dx, dy] of sceneryFootprint(def, rot)) {
        markTile(sx + dx, sy + dy, TILE_BLOCKED);
      }
    }

    // Route ALL botanical scenery (including multi-tile Giant Redwood + all biome shrubs/ferns/flowers/cacti/bamboo!)
    // directly into high-poly GPU-instanced botanical archetypes!
    if (instSpec) {
      let wx = sx + 0.5;
      let wz = sy + 0.5;
      if (isMultiTile) {
        const fp = sceneryFootprint(def, rot);
        if (fp.length > 0) {
          let sumX = 0;
          let sumY = 0;
          for (const [dx, dy] of fp) {
            sumX += sx + dx + 0.5;
            sumY += sy + dy + 0.5;
          }
          wx = sumX / fp.length;
          wz = sumY / fp.length;
        }
      } else {
        wx += (tileHash01(sx, sy, 5) - 0.5) * 0.14;
        wz += (tileHash01(sx, sy, 9) - 0.5) * 0.14;
      }
      const groundY = sceneryFollowsTerrain(def)
        ? terrainHeightAt3D(map, wx, wz)
        : base * LEVEL_TO_Y;
      const baseTint =
        instSpec.kind === 'shrub' ? treeFoliageTint('shrub', sx, sy, 37) : ([1, 1, 1] as const);
      const tm = instSpec.tintMul;
      const tintR = tm ? baseTint[0] * tm[0] : baseTint[0];
      const tintG = tm ? baseTint[1] * tm[1] : baseTint[1];
      const tintB = tm ? baseTint[2] * tm[2] : baseTint[2];
      const scaleVar = isMultiTile
        ? 0.96 + tileHash01(sx, sy, 19) * 0.12
        : 0.96 + tileHash01(sx, sy, 19) * 0.24;
      pushInstFoliage(instSpec.kind, {
        wx,
        wy: groundY,
        wz,
        xyScale: scaleVar * instSpec.xyScaleMul,
        yawRad: tileHash01(sx, sy, 13) * Math.PI * 2,
        yScale:
          (isMultiTile
            ? 0.96 + tileHash01(sx, sy, 27) * 0.14
            : 0.92 + tileHash01(sx, sy, 27) * 0.26) * instSpec.yScaleMul,
        leanX: 0,
        leanZ: 0,
        tintR,
        tintG,
        tintB,
        phase: tileHash01(sx, sy, 71) * Math.PI * 2,
      });
      continue;
    }

    const baked = resolveSceneryBaked(def, sx, sy, rot);
    if (!baked) continue;
    const tile = sy * mapW + sx;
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

  const isTileFlagged = (tx: number, ty: number, mask: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) return true;
    return (tileMask[ty * mapW + tx]! & mask) !== 0;
  };

  // Pass B: Primary Trees — break the tile grid with organic sub-tile jitter, continuous 0..2π yaw,
  // generous overlapping canopy widths/heights, subtle trunk lean, and rich per-tree foliage shades!
  const groveTrees: Array<{ sx: number; sy: number; def: SceneryDefinition; neighbors: number }> =
    [];

  acc.category = 'tree';
  acc.detail = undefined;
  for (const idx of treeIndices) {
    const o = idx * 5;
    const sx = scData![o]!;
    const sy = scData![o + 1]!;
    const base = scData![o + 2]!;
    const flags = scData![o + 3]!;
    const def = SCENERY_BY_ID[scData![o + 4]!]!;
    const rot = (flags & 3) as Rotation;
    const sp = def.sprite;
    const instSpec = instancedOut ? resolveInstancedFoliageSpec(sp) : null;
    const instKind = instSpec?.kind ?? null;
    const baked = instKind ? null : resolveSceneryBaked(def, sx, sy, rot);
    if (!instKind && !baked) continue;
    const isTopiary = sp === 'tree-topiary';
    const isCactus = instKind === 'cactus';
    const isLushCanopy = Boolean(instSpec?.isCanopyTree);

    // Count neighboring tree tiles within Chebyshev radius 2 (detects both 1-tile and 2-tile-spaced forests!)
    let neighbors = 0;
    if (!isTopiary && !isCactus) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = sx + dx;
          const ny = sy + dy;
          if (
            nx >= 0 &&
            ny >= 0 &&
            nx < mapW &&
            ny < mapH &&
            tileMask[ny * mapW + nx]! & TILE_TREE
          ) {
            neighbors++;
          }
        }
      }
      if (neighbors >= 1) {
        groveTrees.push({ sx, sy, def, neighbors });
      }
    }

    // Deterministic sub-tile jitter clamped safely away from paths, tracks, water, rides & barriers
    const maxJit = isTopiary ? 0.04 : 0.35;
    let jx = (tileHash01(sx, sy, 3) * 2 - 1) * maxJit;
    let jz = (tileHash01(sx, sy, 7) * 2 - 1) * maxJit;
    const clearance = TILE_BLOCKED | TILE_TRACK_CLEAR;
    if (isTileFlagged(sx + 1, sy, clearance)) jx = Math.min(jx, 0.05);
    if (isTileFlagged(sx - 1, sy, clearance)) jx = Math.max(jx, -0.05);
    if (isTileFlagged(sx, sy + 1, clearance)) jz = Math.min(jz, 0.05);
    if (isTileFlagged(sx, sy - 1, clearance)) jz = Math.max(jz, -0.05);

    const wx = sx + 0.5 + jx;
    const wz = sy + 0.5 + jz;
    const groundY = sceneryFollowsTerrain(def) ? terrainHeightAt3D(map, wx, wz) : base * LEVEL_TO_Y;
    const yawRad = tileHash01(sx, sy, 11) * Math.PI * 2;
    const nearTrack = isTileFlagged(sx, sy, TILE_TRACK_CLEAR);

    let xyScale: number;
    let yScale: number;
    if (isTopiary) {
      xyScale = 1.0 + tileHash01(sx, sy, 17) * 0.12;
      yScale = 1.0 + tileHash01(sx, sy, 23) * 0.14;
    } else if (isLushCanopy) {
      // Generous interlocking canopies in open groves; slightly tighter right next to coaster rails
      xyScale = nearTrack
        ? 1.08 + tileHash01(sx, sy, 17) * 0.22
        : 1.32 + tileHash01(sx, sy, 17) * 0.42;
      yScale = nearTrack
        ? 1.05 + tileHash01(sx, sy, 23) * 0.32
        : 1.18 + tileHash01(sx, sy, 23) * 0.68;
    } else {
      xyScale = nearTrack
        ? 1.02 + tileHash01(sx, sy, 17) * 0.18
        : 1.15 + tileHash01(sx, sy, 17) * 0.35;
      yScale = nearTrack
        ? 1.02 + tileHash01(sx, sy, 23) * 0.25
        : 1.1 + tileHash01(sx, sy, 23) * 0.5;
    }

    const tint = isTopiary ? null : treeFoliageTint(sp, sx, sy, 31);
    const leanX = isTopiary || isCactus ? 0 : (tileHash01(sx, sy, 41) * 2 - 1) * 0.042;
    const leanZ = isTopiary || isCactus ? 0 : (tileHash01(sx, sy, 43) * 2 - 1) * 0.042;
    if (instKind && instSpec) {
      const tm = instSpec.tintMul;
      const baseR = tint ? tint[0] : 1;
      const baseG = tint ? tint[1] : 1;
      const baseB = tint ? tint[2] : 1;
      pushInstFoliage(instKind, {
        wx,
        wy: groundY,
        wz,
        xyScale: xyScale * instSpec.xyScaleMul,
        yawRad,
        yScale: yScale * instSpec.yScaleMul,
        leanX,
        leanZ,
        tintR: tm ? baseR * tm[0] : baseR,
        tintG: tm ? baseG * tm[1] : baseG,
        tintB: tm ? baseB * tm[2] : baseB,
        phase: tileHash01(sx, sy, 79) * Math.PI * 2,
      });
    } else if (baked) {
      acc.appendBakedOrganic(baked, wx, groundY, wz, yawRad, xyScale, yScale, tint, leanX, leanZ);
    }
  }

  // Pass C: Dense Forest-Cluster Understory & Inter-Tile Companion Trees
  // Whenever a tree is part of a grove, fill between-tile gaps with 1-2 staggered smaller/mid-sized
  // companion trees or lush understory shrubs (strictly clear of paths, tracks, water, rides & barriers).
  const isSafeCompanionPos = (cx: number, cz: number): boolean => {
    if (cx < 1.2 || cz < 1.2 || cx > mapW - 1.2 || cz > mapH - 1.2) return false;
    const disallow = TILE_BLOCKED | TILE_TRACK_CLEAR;
    const r = 0.48;
    return (
      !isTileFlagged(Math.floor(cx), Math.floor(cz), disallow) &&
      !isTileFlagged(Math.floor(cx - r), Math.floor(cz - r), disallow) &&
      !isTileFlagged(Math.floor(cx + r), Math.floor(cz - r), disallow) &&
      !isTileFlagged(Math.floor(cx - r), Math.floor(cz + r), disallow) &&
      !isTileFlagged(Math.floor(cx + r), Math.floor(cz + r), disallow)
    );
  };

  for (const { sx, sy, def, neighbors } of groveTrees) {
    const companionCount = neighbors >= 2 ? 2 : 1;
    const baseAngle = tileHash01(sx, sy, 53) * Math.PI * 2;

    for (let slot = 0; slot < companionCount; slot++) {
      const salt = 61 + slot * 29;
      const angle = slot === 0 ? baseAngle : baseAngle + 2.05 + tileHash01(sx, sy, salt + 1) * 1.95;
      const dist =
        slot === 0
          ? 0.78 + tileHash01(sx, sy, salt + 2) * 0.42
          : 0.62 + tileHash01(sx, sy, salt + 2) * 0.46;
      const cx = sx + 0.5 + Math.cos(angle) * dist;
      const cz = sy + 0.5 + Math.sin(angle) * dist;
      if (!isSafeCompanionPos(cx, cz)) continue;

      const groundY = terrainHeightAt3D(map, cx, cz);
      const yawRad = tileHash01(sx, sy, salt + 3) * Math.PI * 2;

      // Second slot has a 35% chance to be a lush forest-floor understory shrub
      if (slot === 1 && tileHash01(sx, sy, salt + 4) < 0.35) {
        const sxy = 1.28 + tileHash01(sx, sy, salt + 6) * 0.6;
        const syScale = 1.05 + tileHash01(sx, sy, salt + 7) * 0.55;
        const tint = treeFoliageTint('shrub', sx, sy, salt + 8);
        if (instancedOut) {
          pushInstFoliage('shrub', {
            wx: cx,
            wy: groundY,
            wz: cz,
            xyScale: sxy,
            yawRad,
            yScale: syScale,
            leanX: 0,
            leanZ: 0,
            tintR: tint[0],
            tintG: tint[1],
            tintB: tint[2],
            phase: tileHash01(sx, sy, salt + 19) * Math.PI * 2,
          });
        } else {
          const variant = Math.floor(tileHash01(sx, sy, salt + 5) * 4) & 3;
          const shrubBaked = getOrBuildSmooth(`shrub-smooth:${variant}`, () =>
            buildShrub3DBaked(variant),
          );
          acc.appendBakedOrganic(shrubBaked, cx, groundY, cz, yawRad, sxy, syScale, tint);
        }
        continue;
      }

      // Pick companion tree species: 70% matches parent biome tree, 30% natural woodland mix
      const parentSp = def.sprite;
      const pickMix = tileHash01(sx, sy, salt + 9);
      const compSprite =
        pickMix < 0.7 && isBaseTreeSprite(parentSp)
          ? parentSp
          : GROVE_COMPANION_TREES[
              Math.floor(tileHash01(sx, sy, salt + 10) * GROVE_COMPANION_TREES.length) %
                GROVE_COMPANION_TREES.length
            ]!;
      const cxy =
        slot === 0
          ? 1.0 + tileHash01(sx, sy, salt + 11) * 0.42
          : 0.78 + tileHash01(sx, sy, salt + 11) * 0.36;
      const cy =
        slot === 0
          ? 0.92 + tileHash01(sx, sy, salt + 12) * 0.54
          : 0.68 + tileHash01(sx, sy, salt + 12) * 0.44;
      const tint = treeFoliageTint(compSprite, sx, sy, salt + 13);
      const leanX = (tileHash01(sx, sy, salt + 14) * 2 - 1) * 0.05;
      const leanZ = (tileHash01(sx, sy, salt + 15) * 2 - 1) * 0.05;
      const compInstKind = instancedOut ? mapScenerySpriteToInstancedFoliage(compSprite) : null;
      if (compInstKind) {
        pushInstFoliage(compInstKind, {
          wx: cx,
          wy: groundY,
          wz: cz,
          xyScale: cxy,
          yawRad,
          yScale: cy,
          leanX,
          leanZ,
          tintR: tint[0],
          tintG: tint[1],
          tintB: tint[2],
          phase: tileHash01(sx, sy, salt + 21) * Math.PI * 2,
        });
        continue;
      }
      let compBaked: BakedLocalMesh | null = null;
      if (compSprite in SMOOTH_TREE_BUILDERS) {
        compBaked = getOrBuildSmooth(
          `tree-smooth:${compSprite}`,
          SMOOTH_TREE_BUILDERS[compSprite]!,
        );
      } else if (compSprite in MESH_TREE_BUILDERS) {
        compBaked = getOrBake(`tree:${compSprite}`, MESH_TREE_BUILDERS[compSprite]!, {
          maxTriangles: 1400,
          isTreeFoliageHint: compSprite !== 'tree-cactus',
        });
      }
      if (!compBaked) continue;
      acc.appendBakedOrganic(compBaked, cx, groundY, cz, yawRad, cxy, cy, tint, leanX, leanZ);
    }
  }

  // Pass C: High-poly GPU-instanced woodland trees dotting the rolling countryside hills outside
  // the park edge (replaces chunky low-poly hill domes with real botanical trees at zero extra draw calls!)
  if (instancedOut) {
    const mw = map.width;
    const mh = map.height;
    const horizonBiome = detectPovHorizonBiome(map);
    const style = HORIZON_FOLIAGE[horizonBiome];
    const skirtY = povHorizonSkirtY(map, LEVEL_TO_Y);
    const ringPoint = (ringD: number, side: number, u: number): [number, number] => {
      const x0 = -ringD;
      const x1 = mw + ringD;
      const z0 = -ringD;
      const z1 = mh + ringD;
      if (side === 0) return [x0 + (x1 - x0) * u, z0];
      if (side === 1) return [x1, z0 + (z1 - z0) * u];
      if (side === 2) return [x1 - (x1 - x0) * u, z1];
      return [x0, z1 - (z1 - z0) * u];
    };
    const pushHorizonTree = (
      kind: InstancedFoliageKind,
      cx: number,
      wy: number,
      cz: number,
      h1: number,
      k: number,
      salt: number,
      scaleMul: number,
      sy: number,
      leanSalt: number,
    ) => {
      const tint =
        kind === 'snow-conifer' || kind === 'cactus'
          ? treeFoliageTint('tree-cactus', k, salt, 761)
          : treeFoliageTint(`tree-${kind}`, k, salt, 761);
      pushInstFoliage(kind, {
        wx: cx,
        wy,
        wz: cz,
        xyScale: (0.95 + h1 * 0.45) * scaleMul,
        yawRad: h1 * Math.PI * 2,
        yScale: sy * scaleMul,
        leanX: (tileHash01(k, leanSalt, 773) - 0.5) * 0.06,
        leanZ: (tileHash01(leanSalt, k, 787) - 0.5) * 0.06,
        tintR: tint[0] * style.tint[0],
        tintG: tint[1] * style.tint[1],
        tintB: tint[2] * style.tint[2],
        phase: h1 * Math.PI * 2,
      });
    };
    for (const bandDist of style.bands) {
      const clumpsPerSide = bandDist < 25 ? 12 : 10;
      for (let side = 0; side < 4; side++) {
        for (let k = 0; k < clumpsPerSide; k++) {
          const h1 = tileHash01(side * 97 + k * 13, bandDist * 7 + 19, 711);
          if (h1 < style.clearing) continue; // Natural clearings between distant trees
          const u = (k + 0.15 + h1 * 0.7) / clumpsPerSide;
          const dJit =
            bandDist + (tileHash01(k * 31, bandDist + side * 53, 723) - 0.5) * (bandDist * 0.34);
          const [cx, cz] = ringPoint(dJit, side, u);
          const ground = countrysideElevationAt3D(map, cx, cz, horizonBiome);
          // Valley/shore-only biomes: no trees on peaks, mesa tops, or under the sea
          if (ground - skirtY > style.maxRise) continue;
          if (horizonBiome === 'tropical-coast' && ground < skirtY - POV_TROPICAL_SEA_DROP + 0.2) {
            continue;
          }
          const kind =
            style.kinds[
              Math.floor(tileHash01(k * 17, side * 41 + bandDist, 739) * style.kinds.length) %
                style.kinds.length
            ]!;
          const scaleMul = bandDist < 16 ? 1.15 : bandDist < 32 ? 1.45 : 1.85;
          const sy = 0.95 + tileHash01(k, bandDist, 751) * 0.48;
          pushHorizonTree(kind, cx, ground - 0.04, cz, h1, k, side + bandDist, scaleMul, sy, side);
        }
      }
    }
    if (horizonBiome === 'tropical-coast') {
      // Palms ring each distant island's beach & jungle foothills (never on open water)
      const seaY = skirtY - POV_TROPICAL_SEA_DROP;
      for (const island of povHorizonIslands(mw, mh)) {
        const palms = 14;
        for (let p = 0; p < palms; p++) {
          const h1 = tileHash01(island.seed * 53 + p, 977, 991);
          const a = ((p + h1 * 0.8) / palms) * Math.PI * 2;
          const rr = island.radius * (0.55 + tileHash01(p, island.seed, 983) * 0.3);
          const px = island.x + Math.cos(a) * rr;
          const pz = island.z + Math.sin(a) * rr;
          const above = povIslandHeight(island, px, pz);
          if (above < 0.3) continue;
          const sy = 0.9 + tileHash01(island.seed, p, 997) * 0.4;
          pushHorizonTree(
            'palm',
            px,
            seaY + above - 0.05,
            pz,
            h1,
            p,
            400 + island.seed,
            2.0,
            sy,
            island.seed,
          );
        }
      }
    }
  }

  return acc.finish();
}

function buildStaticPropsMesh(
  map: MapData,
  snapshot: Snapshot,
  clearance?: PovClearanceOptions | null,
): LitMeshData {
  return buildStaticSceneInternal(map, snapshot, null, defaultClearance(snapshot, clearance));
}

function buildStaticAndInstancedScene(
  map: MapData,
  snapshot: Snapshot,
  clearance?: PovClearanceOptions | null,
): { staticMesh: LitMeshData; instanced: PovInstancedSceneData } {
  const instanced: PovInstancedSceneData = {
    foliage: new Map(),
    furniture: new Map(),
  };
  const staticMesh = buildStaticSceneInternal(
    map,
    snapshot,
    instanced,
    defaultClearance(snapshot, clearance),
  );
  return { staticMesh, instanced };
}

/** Enforced envelope from the snapshot's tracks unless the caller passes one (or `null`). */
function defaultClearance(
  snapshot: Snapshot,
  clearance: PovClearanceOptions | null | undefined,
): PovClearanceOptions | null {
  if (clearance !== undefined) return clearance;
  return {
    field: PovClearanceField.fromSplines(buildAllPovTracksFromSnapshot(snapshot).values()),
    enforce: true,
  };
}

const instMeshBounds = new WeakMap<
  IndexedInstMesh,
  { radiusXZ: number; minY: number; maxY: number }
>();

/** Horizontal radius and vertical range of an instanced archetype mesh in its local frame. */
function instMeshBound(m: IndexedInstMesh): { radiusXZ: number; minY: number; maxY: number } {
  let b = instMeshBounds.get(m);
  if (b) return b;
  let r2 = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let v = 0; v < m.vertexCount; v++) {
    const o = v * INST_MESH_VERTEX_STRIDE;
    const x = m.vertices[o]!;
    const y = m.vertices[o + 1]!;
    const z = m.vertices[o + 2]!;
    r2 = Math.max(r2, x * x + z * z);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  b = { radiusXZ: Math.sqrt(r2), minY: Math.min(minY, 0), maxY: Math.max(maxY, 0) };
  instMeshBounds.set(m, b);
  return b;
}

/**
 * Checks a GPU-instanced placement (placed like `INST_OPAQUE_VS`, wind sway aside) against the
 * envelope; on conflict shrinks it in place at the trim steps, or returns false to drop it.
 */
function keepInstancedClear(
  clr: PovClearanceOptions,
  meshes: readonly IndexedInstMesh[],
  p: InstancedPlacement,
  category: string,
  detail: string,
): boolean {
  const hitAt = (s: number): number => {
    const cy = Math.cos(p.yawRad);
    const sy = Math.sin(p.yawRad);
    const xs = p.xyScale * s;
    const ys = p.yScale * s;
    // Cheap reject on each mesh's yaw-independent bound before placing its vertices
    const near = meshes.some((m) => {
      const b = instMeshBound(m);
      const y0 = p.wy + Math.min(b.minY * ys, 0);
      const y1 = p.wy + b.maxY * ys;
      const leanX = Math.abs(p.leanX) * Math.max(Math.abs(b.minY), Math.abs(b.maxY)) * ys;
      const leanZ = Math.abs(p.leanZ) * Math.max(Math.abs(b.minY), Math.abs(b.maxY)) * ys;
      const r = b.radiusXZ * xs;
      return clr.field.aabbMayHit(
        p.wx - r - leanX,
        y0,
        p.wz - r - leanZ,
        p.wx + r + leanX,
        y1,
        p.wz + r + leanZ,
      );
    });
    if (!near) return -1;
    const place = (x: number, y: number, z: number, out: Float32Array, o: number): void => {
      const px = x * xs;
      const py = y * ys;
      const pz = z * xs;
      out[o] = p.wx + px * cy - pz * sy + py * p.leanX;
      out[o + 1] = p.wy + py;
      out[o + 2] = p.wz + px * sy + pz * cy + py * p.leanZ;
    };
    for (const m of meshes) {
      const hit = indexedMeshHit(
        clr.field,
        m.vertices,
        INST_MESH_VERTEX_STRIDE,
        m.vertexCount,
        m.indices,
        place,
      );
      if (hit >= 0) return hit;
    }
    return -1;
  };
  const hit = hitAt(1);
  if (hit < 0) return true;
  notePovClearance(clr, 'conflict', category, hit, detail, [p.wx, p.wy, p.wz]);
  if (!clr.enforce) return true;
  for (const s of POV_CLEARANCE_TRIM_STEPS) {
    if (hitAt(s) < 0) {
      p.xyScale *= s;
      p.yScale *= s;
      notePovClearance(clr, 'trimmed', category, hit);
      return true;
    }
  }
  notePovClearance(clr, 'dropped', category, hit);
  return false;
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
  clearance?: PovClearanceOptions | null,
): LitMeshData {
  const acc = new LitVertexAccumulator(16384, MAX_DYNAMIC_VERTICES * LIT_VERTEX_STRIDE);
  const clr = clearance ?? null;
  const maxRideDistSq = 175 * 175;
  const maxAnimalDistSq = 125 * 125;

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
        const towerH = Math.max(4, info[o + RideInfo.TowerHeight] || 8);
        const s = clr
          ? animatedRideClearScale(
              clr,
              `tower|${type}|${cx}|${cz}|${dir}|${baseLevel}|${towerH}`,
              [cx, baseLevel * LEVEL_TO_Y, cz],
              (emit) => {
                for (let f = 0; f < 9; f++) {
                  const baked = resolveTowerPartBaked(type, 'cabin', f);
                  if (!baked) continue;
                  for (let lvl = 0; lvl <= towerH; lvl++) {
                    emit(baked, cx, (baseLevel + lvl) * LEVEL_TO_Y, cz, dir, TOWER_LEVEL_Y_SCALE);
                  }
                }
              },
            )
          : 1;
        if (s > 0) {
          acc.appendBaked(
            cabinBaked,
            cx,
            (baseLevel + cabinLvl) * LEVEL_TO_Y,
            cz,
            dir,
            s,
            TOWER_LEVEL_Y_SCALE * s,
            vTint,
          );
        }
      }
      continue;
    }

    const slug = rideSlug(type);
    const rideMod = RIDE_MODEL_BY_SLUG.get(slug);
    if (!rideMod || rideMod.frames <= 1) continue;

    const frameIdx = rideSpriteFrame(phase, snapshot.tick, rideMod.frames, phaseProgress);
    const resolved = resolveFlatRideBaked(type, frameIdx);
    if (resolved) {
      // One scale for every animation frame, so a ride never changes size while it runs
      const s = clr
        ? animatedRideClearScale(
            clr,
            `flat|${type}|${cx}|${cz}|${dir}|${baseLevel}`,
            [cx, baseLevel * LEVEL_TO_Y, cz],
            (emit) => {
              for (let f = 0; f < rideMod.frames; f++) {
                const r = resolveFlatRideBaked(type, f);
                if (r) emit(r.baked, cx, baseLevel * LEVEL_TO_Y, cz, dir, 1);
              }
            },
          )
        : 1;
      if (s > 0) {
        acc.appendBaked(resolved.baked, cx, baseLevel * LEVEL_TO_Y, cz, dir, s, s, vTint);
      }
    }
  }

  // Animals walk freely, so one that would enter a train's path is skipped for that update
  acc.clearance = clr;
  acc.category = 'animal';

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
    const variant = animalVariant(packed, species.spriteKey);
    const juvenile = variant === 'juvenile';
    const heading = ((packed >>> 2) & 3) as Rotation;

    const distSq = dx * dx + dz * dz;
    const lod = distSq > 26 * 26 ? 'far' : 'near';
    const key = `animal:${species.spriteKey}:${variant}:${pose}:${frame}:${lod}`;
    const baked = getOrBake(key, () => animalMesh(species.spriteKey, pose, frame, variant), {
      maxTriangles: lod === 'far' ? 240 : 420,
    });
    const scale = (juvenile ? 0.65 : 1.0) * ANIMAL_WORLD_SCALE;
    // Anchor feet flush on terrain surface at (p.x, p.z)
    const groundY = Math.max(p.y, terrainHeightAt3D(map, p.x, p.z));
    acc.appendBakedRigid(baked, p.x, groundY, p.z, heading, scale, scale);
  }

  return acc.finish();
}

const animatedRideScales = new WeakMap<PovClearanceField, Map<string, number>>();

/**
 * Largest trim step (1 = untouched, 0 = skip) at which every pose `poses` emits stays out of
 * the envelope. Cached per envelope and ride placement, so it is computed once per layout.
 */
function animatedRideClearScale(
  clr: PovClearanceOptions,
  key: string,
  at: readonly [number, number, number],
  poses: (
    emit: (
      baked: BakedLocalMesh,
      x: number,
      y: number,
      z: number,
      rot: Rotation,
      yScale: number,
    ) => void,
  ) => void,
): number {
  let cache = animatedRideScales.get(clr.field);
  if (!cache) {
    cache = new Map();
    animatedRideScales.set(clr.field, cache);
  }
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const probe = new LitVertexAccumulator(16384, MAX_DYNAMIC_VERTICES * LIT_VERTEX_STRIDE);
  let firstHit = -1;
  const clears = (s: number): boolean => {
    let ok = true;
    poses((baked, x, y, z, rot, yScale) => {
      if (!ok) return;
      probe.reset();
      probe.appendBaked(baked, x, y, z, rot, s, yScale * s);
      const hit = clr.field.meshHit(probe.vertices, LIT_VERTEX_STRIDE, 0, probe.vertexCount);
      if (hit >= 0) {
        ok = false;
        if (firstHit < 0) firstHit = hit;
      }
    });
    return ok;
  };
  let scale = 1;
  if (!clears(1)) {
    notePovClearance(clr, 'conflict', 'ride', firstHit, key.split('|')[0], at);
    scale = 0;
    if (clr.enforce) {
      for (const s of POV_CLEARANCE_TRIM_STEPS) {
        if (clears(s)) {
          scale = s;
          break;
        }
      }
      notePovClearance(clr, scale > 0 ? 'trimmed' : 'dropped', 'ride', firstHit);
    } else {
      scale = 1;
    }
  }
  cache.set(key, scale);
  return scale;
}

export const povWorldModels: PovWorldModelProvider = {
  has3dScenery,
  has3dRide,
  has3dAnimal,
  staticPropsFingerprint,
  buildStaticPropsMesh,
  buildStaticAndInstancedScene,
  buildDynamicPropsMesh,
};
