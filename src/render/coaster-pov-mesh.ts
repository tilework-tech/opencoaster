import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID } from '../sim/map/scenery';
import { pathSurfaceAppearance, terrainEdge, terrainMaterial } from '../sim/map/styles';
import {
  DIR_DX,
  DIR_DY,
  PATH_ADDITION_BROKEN,
  PathFlag,
  SLOPE_DIR_SHIFT,
} from '../sim/map/tile-map';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RideState } from '../sim/rides/ride-store';
import { isModularTowerRide } from '../sim/rides/observation-tower';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { BarrierId, barrierDefinition } from '../sim/zoo/barriers';
import { PieceFlag, PieceMode } from '../sim/track/track-types';
import { decodeCarPose } from '../worker/car-poses';
import {
  GUEST_DETAIL_STRIDE,
  GUEST_INVENTORY_OFFSET,
  isRidingGuestRow,
  RideFlag,
  RideInfo,
  RIDE_INFO_STRIDE,
  SNAPSHOT_STRIDE,
} from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { animalSprite } from './animal-art';
import { projectPointOntoSpline, samplePovSpline, worldToPov3D } from './coaster-pov-camera';
import type { PovCameraFrame, PovTrackSpline, PovTrackStyle, Vec3 } from './coaster-pov-camera';
import { pathAdditionPlacements } from './ground-anchor';
import { LAMP_HEAD_HEIGHT } from './night-lighting';
import { SCENERY_LANTERNS } from './park-effects';
import {
  forEachReleasedBalloon,
  guestSpriteName,
  RELEASED_BALLOON_SPRITE,
  staffRowSpriteKey,
} from './people-art';
import type { Rotation } from './projection';
import type { MapData } from './renderer';
import type { SpriteEntry, SpritePages } from './sprite-pages';
import {
  terrainEdgeFace,
  terrainLocalHeight,
  terrainMeshTriangles,
  terrainNeighborEdgeHeights,
  terrainTileCorners,
} from './terrain-geometry';
import {
  facilitySpriteKey,
  pathAdditionSpriteName,
  placedSceneryKey,
  rideHutFacingForFootprint,
  rideHutSpriteKey,
  rideStationTiles,
  ridePreviewSpriteKey,
  rideSpriteFrame,
  rideSpriteKey,
  sceneryDrawZ,
  scenerySpriteFrame,
  scenerySpriteSlope,
  terrainTileAppearance,
  towerPartSpriteKey,
} from './world-art';

/** Floats per lit 3D vertex: pos(3) + normal(3) + rgb(3) + materialId(1). */
export const LIT_VERTEX_STRIDE = 10;

export const enum PovMaterial {
  Terrain = 0,
  Cliff = 1,
  Path = 2,
  SteelTrack = 3,
  GlossCar = 4,
  WoodTrack = 5,
  WaterChannel = 6,
  Emissive = 7,
  Foliage = 8,
  Glass = 9,
  Masonry = 10,
  Paint = 11,
}

export interface Pov3dCoverageFilter {
  has3dScenery(sprite: string): boolean;
  has3dRide(type: RideType): boolean;
  has3dAnimal(packed: number): boolean;
}

export interface LitMeshData {
  vertices: Float32Array;
  vertexCount: number;
}

export interface WaterMeshData {
  /** Interleaved pos(3) per vertex. */
  vertices: Float32Array;
  vertexCount: number;
}

export interface PovBillboardBatch {
  page: number;
  /**
   * Interleaved billboard vertex data (stride = 10 floats):
   * anchor(3) + localOffset(2: rightOffset, upOffset) + uv(2) + tint(3).
   */
  vertices: Float32Array;
  vertexCount: number;
}

export const BILLBOARD_VERTEX_STRIDE = 10;

export interface PovLightPoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  strength: number;
  phase: number;
}

class FloatBuilder {
  private buf: Float32Array;
  private len = 0;

  constructor(initialCapacity = 4096) {
    this.buf = new Float32Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < needed) next *= 2;
    const grown = new Float32Array(next);
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
  }

  pushVertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void {
    this.ensure(LIT_VERTEX_STRIDE);
    const o = this.len;
    this.buf[o] = x;
    this.buf[o + 1] = y;
    this.buf[o + 2] = z;
    this.buf[o + 3] = nx;
    this.buf[o + 4] = ny;
    this.buf[o + 5] = nz;
    this.buf[o + 6] = r;
    this.buf[o + 7] = g;
    this.buf[o + 8] = b;
    this.buf[o + 9] = mat;
    this.len = o + LIT_VERTEX_STRIDE;
  }

  pushTri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    g: number,
    b: number,
    mat: number,
    forcedNormal?: Vec3,
  ): void {
    let nx: number;
    let ny: number;
    let nz: number;
    if (forcedNormal) {
      nx = forcedNormal.x;
      ny = forcedNormal.y;
      nz = forcedNormal.z;
    } else {
      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      const crx = e1y * e2z - e1z * e2y;
      const cry = e1z * e2x - e1x * e2z;
      const crz = e1x * e2y - e1y * e2x;
      const inv = 1 / (Math.hypot(crx, cry, crz) || 1);
      nx = crx * inv;
      ny = cry * inv;
      nz = crz * inv;
    }
    this.pushVertex(ax, ay, az, nx, ny, nz, r, g, b, mat);
    this.pushVertex(bx, by, bz, nx, ny, nz, r, g, b, mat);
    this.pushVertex(cx, cy, cz, nx, ny, nz, r, g, b, mat);
  }

  pushQuad(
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
    r: number,
    g: number,
    b: number,
    mat: number,
    forcedNormal?: Vec3,
  ): void {
    this.pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, mat, forcedNormal);
    this.pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b, mat, forcedNormal);
  }

  /** Emits an oriented 3D box centered at `center` with half-extents along (right, up, forward). */
  pushOrientedBox(
    center: Vec3,
    right: Vec3,
    up: Vec3,
    forward: Vec3,
    halfW: number,
    halfH: number,
    halfL: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void {
    const pt = (sx: number, sy: number, sz: number): [number, number, number] => [
      center.x + right.x * (sx * halfW) + up.x * (sy * halfH) + forward.x * (sz * halfL),
      center.y + right.y * (sx * halfW) + up.y * (sy * halfH) + forward.y * (sz * halfL),
      center.z + right.z * (sx * halfW) + up.z * (sy * halfH) + forward.z * (sz * halfL),
    ];
    const p000 = pt(-1, -1, -1);
    const p100 = pt(1, -1, -1);
    const p110 = pt(1, 1, -1);
    const p010 = pt(-1, 1, -1);
    const p001 = pt(-1, -1, 1);
    const p101 = pt(1, -1, 1);
    const p111 = pt(1, 1, 1);
    const p011 = pt(-1, 1, 1);

    const negF = { x: -forward.x, y: -forward.y, z: -forward.z };
    const negR = { x: -right.x, y: -right.y, z: -right.z };
    const negU = { x: -up.x, y: -up.y, z: -up.z };

    // Top (+up)
    this.pushQuad(...p010, ...p110, ...p111, ...p011, r, g, b, mat, up);
    // Bottom (-up)
    this.pushQuad(...p001, ...p101, ...p100, ...p000, r * 0.72, g * 0.72, b * 0.72, mat, negU);
    // Front (+forward)
    this.pushQuad(...p001, ...p011, ...p111, ...p101, r * 0.95, g * 0.95, b * 0.95, mat, forward);
    // Back (-forward)
    this.pushQuad(...p100, ...p110, ...p010, ...p000, r * 0.85, g * 0.85, b * 0.85, mat, negF);
    // Right (+right)
    this.pushQuad(...p101, ...p111, ...p110, ...p100, r * 0.9, g * 0.9, b * 0.9, mat, right);
    // Left (-right)
    this.pushQuad(...p000, ...p010, ...p011, ...p001, r * 0.9, g * 0.9, b * 0.9, mat, negR);
  }

  /**
   * Emits a continuous, watertight 4-sided swept tube segment joining end-frame A `(rA, uA)`
   * smoothly to end-frame B `(rB, uB)` with zero seams on tight loops, drops, and banked curves.
   */
  pushSweptTube(
    ax: number,
    ay: number,
    az: number,
    rAx: number,
    rAy: number,
    rAz: number,
    uAx: number,
    uAy: number,
    uAz: number,
    bx: number,
    by: number,
    bz: number,
    rBx: number,
    rBy: number,
    rBz: number,
    uBx: number,
    uBy: number,
    uBz: number,
    halfW: number,
    halfH: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void {
    const a0x = ax - rAx * halfW - uAx * halfH;
    const a0y = ay - rAy * halfW - uAy * halfH;
    const a0z = az - rAz * halfW - uAz * halfH;
    const a1x = ax + rAx * halfW - uAx * halfH;
    const a1y = ay + rAy * halfW - uAy * halfH;
    const a1z = az + rAz * halfW - uAz * halfH;
    const a2x = ax + rAx * halfW + uAx * halfH;
    const a2y = ay + rAy * halfW + uAy * halfH;
    const a2z = az + rAz * halfW + uAz * halfH;
    const a3x = ax - rAx * halfW + uAx * halfH;
    const a3y = ay - rAy * halfW + uAy * halfH;
    const a3z = az - rAz * halfW + uAz * halfH;

    const b0x = bx - rBx * halfW - uBx * halfH;
    const b0y = by - rBy * halfW - uBy * halfH;
    const b0z = bz - rBz * halfW - uBz * halfH;
    const b1x = bx + rBx * halfW - uBx * halfH;
    const b1y = by + rBy * halfW - uBy * halfH;
    const b1z = bz + rBz * halfW - uBz * halfH;
    const b2x = bx + rBx * halfW + uBx * halfH;
    const b2y = by + rBy * halfW + uBy * halfH;
    const b2z = bz + rBz * halfW + uBz * halfH;
    const b3x = bx - rBx * halfW + uBx * halfH;
    const b3y = by - rBy * halfW + uBy * halfH;
    const b3z = bz - rBz * halfW + uBz * halfH;

    const mRx = rAx + rBx;
    const mRy = rAy + rBy;
    const mRz = rAz + rBz;
    const invR = 1 / (Math.hypot(mRx, mRy, mRz) || 1);
    const nRight = { x: mRx * invR, y: mRy * invR, z: mRz * invR };
    const nLeft = { x: -nRight.x, y: -nRight.y, z: -nRight.z };

    const mUx = uAx + uBx;
    const mUy = uAy + uBy;
    const mUz = uAz + uBz;
    const invU = 1 / (Math.hypot(mUx, mUy, mUz) || 1);
    const nTop = { x: mUx * invU, y: mUy * invU, z: mUz * invU };
    const nBot = { x: -nTop.x, y: -nTop.y, z: -nTop.z };

    this.pushQuad(a3x, a3y, a3z, a2x, a2y, a2z, b2x, b2y, b2z, b3x, b3y, b3z, r, g, b, mat, nTop);
    this.pushQuad(
      a1x,
      a1y,
      a1z,
      a0x,
      a0y,
      a0z,
      b0x,
      b0y,
      b0z,
      b1x,
      b1y,
      b1z,
      r * 0.78,
      g * 0.78,
      b * 0.78,
      mat,
      nBot,
    );
    this.pushQuad(
      a2x,
      a2y,
      a2z,
      a1x,
      a1y,
      a1z,
      b1x,
      b1y,
      b1z,
      b2x,
      b2y,
      b2z,
      r * 0.9,
      g * 0.9,
      b * 0.9,
      mat,
      nRight,
    );
    this.pushQuad(
      a0x,
      a0y,
      a0z,
      a3x,
      a3y,
      a3z,
      b3x,
      b3y,
      b3z,
      b0x,
      b0y,
      b0z,
      r * 0.9,
      g * 0.9,
      b * 0.9,
      mat,
      nLeft,
    );
  }

  /** Emits a 4-sided beam segment connecting two 3D points with cross-section radius. */
  pushBeam(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    rx: number,
    ry: number,
    rz: number,
    ux: number,
    uy: number,
    uz: number,
    halfW: number,
    halfH: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void {
    const a0x = ax - rx * halfW - ux * halfH;
    const a0y = ay - ry * halfW - uy * halfH;
    const a0z = az - rz * halfW - uz * halfH;
    const a1x = ax + rx * halfW - ux * halfH;
    const a1y = ay + ry * halfW - uy * halfH;
    const a1z = az + rz * halfW - uz * halfH;
    const a2x = ax + rx * halfW + ux * halfH;
    const a2y = ay + ry * halfW + uy * halfH;
    const a2z = az + rz * halfW + uz * halfH;
    const a3x = ax - rx * halfW + ux * halfH;
    const a3y = ay - ry * halfW + uy * halfH;
    const a3z = az - rz * halfW + uz * halfH;

    const b0x = bx - rx * halfW - ux * halfH;
    const b0y = by - ry * halfW - uy * halfH;
    const b0z = bz - rz * halfW - uz * halfH;
    const b1x = bx + rx * halfW - ux * halfH;
    const b1y = by + ry * halfW - uy * halfH;
    const b1z = bz + rz * halfW - uz * halfH;
    const b2x = bx + rx * halfW + ux * halfH;
    const b2y = by + ry * halfW + uy * halfH;
    const b2z = bz + rz * halfW + uz * halfH;
    const b3x = bx - rx * halfW + ux * halfH;
    const b3y = by - ry * halfW + uy * halfH;
    const b3z = bz - rz * halfW + uz * halfH;

    const nTop = { x: ux, y: uy, z: uz };
    const nBot = { x: -ux, y: -uy, z: -uz };
    const nRight = { x: rx, y: ry, z: rz };
    const nLeft = { x: -rx, y: -ry, z: -rz };

    // Top, Bottom, Right, Left
    this.pushQuad(a3x, a3y, a3z, a2x, a2y, a2z, b2x, b2y, b2z, b3x, b3y, b3z, r, g, b, mat, nTop);
    this.pushQuad(
      a1x,
      a1y,
      a1z,
      a0x,
      a0y,
      a0z,
      b0x,
      b0y,
      b0z,
      b1x,
      b1y,
      b1z,
      r * 0.78,
      g * 0.78,
      b * 0.78,
      mat,
      nBot,
    );
    this.pushQuad(
      a2x,
      a2y,
      a2z,
      a1x,
      a1y,
      a1z,
      b1x,
      b1y,
      b1z,
      b2x,
      b2y,
      b2z,
      r * 0.9,
      g * 0.9,
      b * 0.9,
      mat,
      nRight,
    );
    this.pushQuad(
      a0x,
      a0y,
      a0z,
      a3x,
      a3y,
      a3z,
      b3x,
      b3y,
      b3z,
      b0x,
      b0y,
      b0z,
      r * 0.9,
      g * 0.9,
      b * 0.9,
      mat,
      nLeft,
    );
  }

  finish(): LitMeshData {
    return {
      vertices: this.buf.slice(0, this.len),
      vertexCount: this.len / LIT_VERTEX_STRIDE,
    };
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = Number.parseInt(clean, 16);
  if (!Number.isFinite(num)) return [0.45, 0.65, 0.35];
  return [((num >> 16) & 0xff) / 255, ((num >> 8) & 0xff) / 255, (num & 0xff) / 255];
}

function rgbIntToFloat(rgb: number): [number, number, number] {
  return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255];
}

function tileHash(x: number, y: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const LEVEL_TO_Y = Z_STEP / TILE_UNITS; // 0.25 tile units per land level

/** Samples exact terrain surface Y (in Y-up 3D tile units) at world tile coordinates `(tx, tz)`. */
export function terrainHeightAt3D(map: MapData, tx: number, tz: number): number {
  const ix = Math.max(0, Math.min(map.width - 1, Math.floor(tx)));
  const iy = Math.max(0, Math.min(map.height - 1, Math.floor(tz)));
  const idx = iy * map.width + ix;
  const corners = terrainTileCorners(ix, iy, map.heights[idx]!, map.slope[idx] ?? 0);
  const lx = Math.max(0, Math.min(1, tx - ix));
  const ly = Math.max(0, Math.min(1, tz - iy));
  return terrainLocalHeight(corners, lx, ly, 0) * LEVEL_TO_Y;
}

/**
 * Builds the static 3D heightfield terrain, cliff walls, distant horizon ground skirt,
 * and 3D footpath decks + bridge supports from `MapData`.
 */
export function buildTerrainAndPathsMesh(
  map: MapData,
  includeFallbackBarriers = true,
): LitMeshData {
  const builder = new FloatBuilder(map.width * map.height * 70);
  const tris = terrainMeshTriangles(0);
  const materialColorCache = new Map<string, [number, number, number]>();
  const getHex = (hex: string): [number, number, number] => {
    let rgb = materialColorCache.get(hex);
    if (!rgb) {
      rgb = hexToRgb(hex);
      materialColorCache.set(hex, rgb);
    }
    return rgb;
  };

  let perimeterR = 0;
  let perimeterG = 0;
  let perimeterB = 0;
  let perimeterH = 0;
  let perimeterCount = 0;

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const h = map.heights[idx]!;
      const slope = map.slope[idx] ?? 0;
      const app = terrainTileAppearance(map, idx);
      const mat = terrainMaterial(app);
      const baseRgb = getHex(mat.color);
      const jitter = 0.96 + tileHash(x, y) * 0.08;
      // Subtle checkerboard park turf mowing bands on grass/meadow
      const stripe =
        mat.key === 'grass' || mat.key === 'meadow' ? ((x + y) & 1 ? 1.025 : 0.975) : 1;
      const r = Math.min(1, baseRgb[0] * jitter * stripe);
      const g = Math.min(1, baseRgb[1] * jitter * stripe);
      const b = Math.min(1, baseRgb[2] * jitter * stripe);

      if (x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1) {
        perimeterR += baseRgb[0];
        perimeterG += baseRgb[1];
        perimeterB += baseRgb[2];
        perimeterH += h * LEVEL_TO_Y;
        perimeterCount++;
      }

      const corners = terrainTileCorners(x, y, h, slope);
      for (const tri of tris) {
        const c0 = corners[tri[0]]!;
        const c1 = corners[tri[1]]!;
        const c2 = corners[tri[2]]!;
        // In Y-up (X=x, Y=height*LEVEL_TO_Y, Z=y), wind counter-clockwise looking from +Y
        // Check cross product sign so normal points UP (+Y):
        const ax = c0.x;
        const ay = c0.height * LEVEL_TO_Y;
        const az = c0.y;
        const bx = c2.x;
        const by = c2.height * LEVEL_TO_Y;
        const bz = c2.y;
        const cx = c1.x;
        const cy = c1.height * LEVEL_TO_Y;
        const cz = c1.y;
        const e1x = bx - ax;
        const e1z = bz - az;
        const e2x = cx - ax;
        const e2z = cz - az;
        const ny = e1z * e2x - e1x * e2z;
        if (ny >= 0) {
          builder.pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, PovMaterial.Terrain);
        } else {
          builder.pushTri(ax, ay, az, cx, cy, cz, bx, by, bz, r, g, b, PovMaterial.Terrain);
        }
      }

      // Cliff walls where this tile stands above its neighbor
      const edgeRgb = getHex(terrainEdge(app).color);
      for (let dir = 0; dir < 4; dir++) {
        const neighbor = terrainNeighborEdgeHeights(map, x, y, dir);
        const face = terrainEdgeFace(corners, dir, neighbor);
        if (!face) continue;
        const sx = face.start.x;
        const sz = face.start.y;
        const ex = face.end.x;
        const ez = face.end.y;
        const syTop = face.start.height * LEVEL_TO_Y;
        const eyTop = face.end.height * LEVEL_TO_Y;
        const syBot = face.bottomStart * LEVEL_TO_Y;
        const eyBot = face.bottomEnd * LEVEL_TO_Y;
        const normal: Vec3 = { x: DIR_DX[dir]!, y: 0, z: DIR_DY[dir]! };
        builder.pushQuad(
          sx,
          syTop,
          sz,
          ex,
          eyTop,
          ez,
          ex,
          eyBot,
          ez,
          sx,
          syBot,
          sz,
          edgeRgb[0] * 0.9,
          edgeRgb[1] * 0.9,
          edgeRgb[2] * 0.9,
          PovMaterial.Cliff,
          normal,
        );
      }
    }
  }

  // Extend a gentle horizon apron outside the park edges so distant hills meet the sky dome cleanly
  const skirtR = perimeterCount > 0 ? (perimeterR / perimeterCount) * 0.85 : 0.32;
  const skirtG = perimeterCount > 0 ? (perimeterG / perimeterCount) * 0.85 : 0.5;
  const skirtB = perimeterCount > 0 ? (perimeterB / perimeterCount) * 0.85 : 0.28;
  const skirtY = Math.max(0, (perimeterCount > 0 ? perimeterH / perimeterCount : 0.5) - 0.12);
  const pad = 90;
  const w = map.width;
  const h = map.height;
  const upN: Vec3 = { x: 0, y: 1, z: 0 };
  // North, South, West, East outer plains
  builder.pushQuad(
    -pad,
    skirtY,
    -pad,
    w + pad,
    skirtY,
    -pad,
    w + pad,
    skirtY,
    0,
    -pad,
    skirtY,
    0,
    skirtR,
    skirtG,
    skirtB,
    PovMaterial.Terrain,
    upN,
  );
  builder.pushQuad(
    -pad,
    skirtY,
    h,
    w + pad,
    skirtY,
    h,
    w + pad,
    skirtY,
    h + pad,
    -pad,
    skirtY,
    h + pad,
    skirtR,
    skirtG,
    skirtB,
    PovMaterial.Terrain,
    upN,
  );
  builder.pushQuad(
    -pad,
    skirtY,
    0,
    0,
    skirtY,
    0,
    0,
    skirtY,
    h,
    -pad,
    skirtY,
    h,
    skirtR,
    skirtG,
    skirtB,
    PovMaterial.Terrain,
    upN,
  );
  builder.pushQuad(
    w,
    skirtY,
    0,
    w + pad,
    skirtY,
    0,
    w + pad,
    skirtY,
    h,
    w,
    skirtY,
    h,
    skirtR,
    skirtG,
    skirtB,
    PovMaterial.Terrain,
    upN,
  );

  // Footpaths & elevated path bridges
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    const px = paths![o]!;
    const py = paths![o + 1]!;
    const baseLevel = paths![o + 2]!;
    const flags = paths![o + 3]!;
    const style = paths![o + 5]!;
    const isQueue = (flags & PathFlag.Queue) !== 0;
    const sloped = (flags & PathFlag.Sloped) !== 0;
    const slopeDir = (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
    const surface = pathSurfaceAppearance(style, isQueue);
    const rgb = getHex(surface.color);

    const edges = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
    const inset = 0.08;
    const lift = 0.022;
    const baseY = baseLevel * LEVEL_TO_Y + lift;
    const rise = LEVEL_TO_Y;
    // Corner heights for (x0,z0), (x1,z0), (x1,z1), (x0,z1)
    let y00 = baseY;
    let y10 = baseY;
    let y11 = baseY;
    let y01 = baseY;
    if (sloped) {
      // SlopeDir: 0 = +x, 1 = +y (+z in 3D), 2 = -x, 3 = -y (-z in 3D)
      if (slopeDir === 0) {
        y10 += rise;
        y11 += rise;
      } else if (slopeDir === 1) {
        y11 += rise;
        y01 += rise;
      } else if (slopeDir === 2) {
        y00 += rise;
        y01 += rise;
      } else {
        y00 += rise;
        y10 += rise;
      }
    }
    // Extend connected sides flush to tile edges so paths form continuous seamless avenues!
    // Edge bits: 0 = +x, 1 = +y (+z), 2 = -x, 3 = -y (-z)
    const x0 = px + (edges & (1 << 2) ? 0 : inset);
    const x1 = px + 1 - (edges & (1 << 0) ? 0 : inset);
    const z0 = py + (edges & (1 << 3) ? 0 : inset);
    const z1 = py + 1 - (edges & (1 << 1) ? 0 : inset);
    builder.pushQuad(
      x0,
      y00,
      z0,
      x0,
      y01,
      z1,
      x1,
      y11,
      z1,
      x1,
      y10,
      z0,
      rgb[0],
      rgb[1],
      rgb[2],
      PovMaterial.Path,
    );

    // Bridge underside + support column when elevated above terrain
    const groundY = terrainHeightAt3D(map, px + 0.5, py + 0.5);
    if (baseY - groundY > 0.16) {
      const midY = (y00 + y10 + y11 + y01) * 0.25 - 0.05;
      builder.pushBeam(
        px + 0.5,
        groundY - 0.05,
        py + 0.5,
        px + 0.5,
        midY,
        py + 0.5,
        1,
        0,
        0,
        0,
        0,
        1,
        0.045,
        0.045,
        rgb[0] * 0.65,
        rgb[1] * 0.65,
        rgb[2] * 0.65,
        PovMaterial.Cliff,
      );
    }
  }

  // Zoo exhibit perimeter barriers fallback (skipped once detailed 3D zooWallMesh barriers are loaded)
  const scData = includeFallbackBarriers ? map.sceneryElements : undefined;
  const scCount = includeFallbackBarriers
    ? Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0)
    : 0;
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const rawId = scData![o + 4]!;
    if (rawId >= 0) continue;
    const barrierId = -rawId - 1;
    const def = barrierDefinition(barrierId);
    if (!def) continue;
    const bx = scData![o]!;
    const by = scData![o + 1]!;
    const baseLevel = scData![o + 2]!;
    const edge = scData![o + 3]! & 3;
    const y0 = baseLevel * LEVEL_TO_Y;
    const wallH = Math.max(0.24, def.height * LEVEL_TO_Y * 0.85);
    const yMid = y0 + wallH * 0.5;

    // Edge 0 = +x, 1 = +y (+z), 2 = -x, 3 = -y (-z)
    let cx = bx + 0.5;
    let cz = by + 0.5;
    let rightVec: Vec3;
    let fwdVec: Vec3;
    if (edge === 0) {
      cx = bx + 0.96;
      rightVec = { x: 0, y: 0, z: 1 };
      fwdVec = { x: 1, y: 0, z: 0 };
    } else if (edge === 1) {
      cz = by + 0.96;
      rightVec = { x: 1, y: 0, z: 0 };
      fwdVec = { x: 0, y: 0, z: 1 };
    } else if (edge === 2) {
      cx = bx + 0.04;
      rightVec = { x: 0, y: 0, z: 1 };
      fwdVec = { x: -1, y: 0, z: 0 };
    } else {
      cz = by + 0.04;
      rightVec = { x: 1, y: 0, z: 0 };
      fwdVec = { x: 0, y: 0, z: -1 };
    }

    let r = 0.62;
    let g = 0.46;
    let b = 0.28;
    let mat = PovMaterial.WoodTrack;
    if (barrierId === BarrierId.Concrete) {
      r = 0.72;
      g = 0.71;
      b = 0.68;
      mat = PovMaterial.Cliff;
    } else if (barrierId === BarrierId.Glass) {
      r = 0.62;
      g = 0.8;
      b = 0.88;
      mat = PovMaterial.SteelTrack;
    } else if (barrierId === BarrierId.ChainLink || barrierId === BarrierId.Electric) {
      r = 0.58;
      g = 0.61;
      b = 0.65;
      mat = PovMaterial.SteelTrack;
    }
    builder.pushOrientedBox(
      { x: cx, y: yMid, z: cz },
      rightVec,
      { x: 0, y: 1, z: 0 },
      fwdVec,
      0.49,
      wallH * 0.5,
      0.032,
      r,
      g,
      b,
      mat,
    );
  }

  return builder.finish();
}

/** Builds translucent shimmering water planes from `map.waterLevel`. */
export function buildWaterMesh(map: MapData): WaterMeshData {
  const wl = map.waterLevel;
  if (!wl) return { vertices: new Float32Array(0), vertexCount: 0 };
  let count = 0;
  for (let i = 0; i < map.width * map.height; i++) {
    if (wl[i]! > map.heights[i]!) count++;
  }
  if (count === 0) return { vertices: new Float32Array(0), vertexCount: 0 };
  const verts = new Float32Array(count * 6 * 3);
  let o = 0;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const water = wl[idx]!;
      if (water <= map.heights[idx]!) continue;
      // Match WATER_BANK.surfaceInset = 32 (half a land level below recorded water level)
      const wy = (water - 0.5) * LEVEL_TO_Y;
      // Two triangles covering [x, x+1] x [y, y+1]
      verts[o++] = x;
      verts[o++] = wy;
      verts[o++] = y;
      verts[o++] = x;
      verts[o++] = wy;
      verts[o++] = y + 1;
      verts[o++] = x + 1;
      verts[o++] = wy;
      verts[o++] = y + 1;

      verts[o++] = x;
      verts[o++] = wy;
      verts[o++] = y;
      verts[o++] = x + 1;
      verts[o++] = wy;
      verts[o++] = y + 1;
      verts[o++] = x + 1;
      verts[o++] = wy;
      verts[o++] = y;
    }
  }
  return { vertices: verts, vertexCount: o / 3 };
}

/** Distinct default track color palettes per ride style & rideId when set to 'Original'. */
function defaultTrackColors(
  style: PovTrackStyle,
  rideId: number,
  trackColourIndex: number,
): {
  rail: [number, number, number];
  spine: [number, number, number];
  support: [number, number, number];
} {
  const customRgb = rideColourRgb(trackColourIndex);
  if (customRgb !== 0) {
    const c = rgbIntToFloat(customRgb);
    if (style === 'wood') {
      return {
        rail: [0.76, 0.78, 0.82],
        spine: c,
        support: [c[0] * 0.78, c[1] * 0.76, c[2] * 0.72],
      };
    }
    return {
      rail: c,
      spine: [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8],
      support: [0.58, 0.61, 0.66],
    };
  }

  switch (style) {
    case 'wood':
      return {
        rail: [0.78, 0.8, 0.84], // Steel running strip on timber rails
        spine: [0.72, 0.52, 0.33], // Warm cedar timber
        support: [0.64, 0.45, 0.28], // Timber lattice trestle
      };
    case 'water':
    case 'trough':
      return {
        rail: [0.66, 0.72, 0.76],
        spine: [0.36, 0.56, 0.68],
        support: [0.52, 0.45, 0.36],
      };
    case 'transport':
      return {
        rail: [0.42, 0.44, 0.48],
        spine: [0.54, 0.44, 0.32],
        support: [0.56, 0.58, 0.62],
      };
    case 'suspended':
      return {
        rail: [0.18, 0.55, 0.78],
        spine: [0.12, 0.36, 0.56],
        support: [0.66, 0.68, 0.72],
      };
    case 'single-rail':
      return {
        rail: [0.92, 0.44, 0.18],
        spine: [0.76, 0.32, 0.14],
        support: [0.55, 0.58, 0.63],
      };
    default: {
      const steelPalettes: Array<[number, number, number]> = [
        [0.86, 0.26, 0.24], // Classic Crimson
        [0.18, 0.62, 0.82], // Lagoon Cyan
        [0.92, 0.66, 0.18], // Goldenrod
        [0.24, 0.66, 0.42], // Emerald
        [0.64, 0.34, 0.78], // Orchid
        [0.28, 0.44, 0.84], // Cobalt
      ];
      const rail = steelPalettes[rideId % steelPalettes.length]!;
      return {
        rail,
        spine: [rail[0] * 0.78, rail[1] * 0.78, rail[2] * 0.78],
        support: [0.64, 0.67, 0.72],
      };
    }
  }
}

export function defaultVehicleColor(
  rideId: number,
  vehicleColourIndex: number,
): [number, number, number] {
  const customRgb = rideColourRgb(vehicleColourIndex);
  if (customRgb !== 0) return rgbIntToFloat(customRgb);
  const defaults: Array<[number, number, number]> = [
    [0.88, 0.2, 0.22], // Classic Cherry Red
    [0.16, 0.54, 0.86], // Electric Cobalt
    [0.94, 0.7, 0.14], // Sunburst Gold
    [0.18, 0.7, 0.46], // Racing Emerald
    [0.86, 0.42, 0.14], // Sunset Copper
    [0.62, 0.3, 0.82], // Royal Orchid
  ];
  return defaults[rideId % defaults.length]!;
}

/**
 * Extrudes true 3D track geometry (twin tubular steel rails, central spine, crossties,
 * chain-lift center rail & catwalk, brake fins, station platforms, wooden lattice truss bents,
 * and tubular steel support columns) for EVERY tracked ride in the park!
 */
export function buildAllTracksMesh(
  splines: ReadonlyMap<number, PovTrackSpline>,
  map: MapData,
): LitMeshData {
  const builder = new FloatBuilder(32768);

  for (const spline of splines.values()) {
    const n = spline.count;
    if (n < 2) continue;

    const { rail, spine, support } = defaultTrackColors(
      spline.style,
      spline.rideId,
      spline.trackColourIndex,
    );
    const isWood = spline.style === 'wood';
    const isWater = spline.style === 'water' || spline.style === 'trough';
    const isRoad = spline.style === 'road';
    const isSingleRail = spline.style === 'single-rail';
    const isSuspended = spline.style === 'suspended';
    const railMat = isWood ? PovMaterial.WoodTrack : PovMaterial.SteelTrack;
    const rise = spline.railRiseTiles;

    const railHalfGauge = isRoad
      ? 0.34
      : isWater
        ? 0.2
        : isWood
          ? 0.155
          : isSingleRail
            ? 0.0
            : 0.145;
    const railRadius = isWood ? 0.022 : 0.021;
    const spineOffset = isSuspended ? 0.065 : -0.075;

    let lastTieArc = -1;
    let lastSupportArc = -1;
    const tieSpacing = isWood ? 0.24 : 0.34;
    const supportSpacing = isWood ? 1.2 : 2.15;

    for (let i = 0; i < n - 1; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      const ax = spline.pos[a]! + spline.up[a]! * rise;
      const ay = spline.pos[a + 1]! + spline.up[a + 1]! * rise;
      const az = spline.pos[a + 2]! + spline.up[a + 2]! * rise;
      const bx = spline.pos[b]! + spline.up[b]! * rise;
      const by = spline.pos[b + 1]! + spline.up[b + 1]! * rise;
      const bz = spline.pos[b + 2]! + spline.up[b + 2]! * rise;

      const rAx = spline.right[a]!;
      const rAy = spline.right[a + 1]!;
      const rAz = spline.right[a + 2]!;
      const rBx = spline.right[b]!;
      const rBy = spline.right[b + 1]!;
      const rBz = spline.right[b + 2]!;

      const uAx = spline.up[a]!;
      const uAy = spline.up[a + 1]!;
      const uAz = spline.up[a + 2]!;
      const uBx = spline.up[b]!;
      const uBy = spline.up[b + 1]!;
      const uBz = spline.up[b + 2]!;

      const rx = (rAx + rBx) * 0.5;
      const ry = (rAy + rBy) * 0.5;
      const rz = (rAz + rBz) * 0.5;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      const rnx = rx / rLen;
      const rny = ry / rLen;
      const rnz = rz / rLen;

      const ux = (uAx + uBx) * 0.5;
      const uy = (uAy + uBy) * 0.5;
      const uz = (uAz + uBz) * 0.5;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      const unx = ux / uLen;
      const uny = uy / uLen;
      const unz = uz / uLen;

      const segMode = spline.mode[i]!;
      const segFlags = spline.pieceFlags[i]!;

      const sweep = (
        rOff: number,
        uOff: number,
        halfW: number,
        halfH: number,
        cr: number,
        cg: number,
        cb: number,
        mat: number,
      ): void => {
        builder.pushSweptTube(
          ax + rAx * rOff + uAx * uOff,
          ay + rAy * rOff + uAy * uOff,
          az + rAz * rOff + uAz * uOff,
          rAx,
          rAy,
          rAz,
          uAx,
          uAy,
          uAz,
          bx + rBx * rOff + uBx * uOff,
          by + rBy * rOff + uBy * uOff,
          bz + rBz * rOff + uBz * uOff,
          rBx,
          rBy,
          rBz,
          uBx,
          uBy,
          uBz,
          halfW,
          halfH,
          cr,
          cg,
          cb,
          mat,
        );
      };

      if (isRoad) {
        // Asphalt raceway deck sitting cleanly above terrain (+0.04) + alternating red/white racing curbs
        sweep(0, -0.012, 0.34, 0.012, 0.22, 0.23, 0.26, PovMaterial.Path);
        const curbRed = (i & 1) === 0;
        for (const side of [-1, 1]) {
          sweep(
            side * 0.355,
            0.004,
            0.032,
            0.018,
            curbRed ? 0.86 : 0.94,
            curbRed ? 0.18 : 0.94,
            curbRed ? 0.18 : 0.92,
            PovMaterial.Cliff,
          );
        }
      } else if (isWater) {
        // Sculpted U-shaped flume trough + bright water channel inside
        sweep(0, -0.05, 0.22, 0.025, spine[0], spine[1], spine[2], PovMaterial.SteelTrack);
        for (const side of [-1, 1]) {
          sweep(side * 0.21, 0.05, 0.024, 0.085, rail[0], rail[1], rail[2], PovMaterial.SteelTrack);
        }
        sweep(0, 0.01, 0.18, 0.012, 0.18, 0.62, 0.84, PovMaterial.WaterChannel);
      } else if (isSingleRail) {
        // Sleek single monorail I-beam track
        sweep(0, 0, 0.068, 0.045, rail[0], rail[1], rail[2], PovMaterial.SteelTrack);
      } else if (isWood) {
        // Laminated wooden timber beams + shiny steel running strips on top
        for (const side of [-1, 1]) {
          sweep(
            side * railHalfGauge,
            -0.04,
            0.036,
            0.042,
            spine[0],
            spine[1],
            spine[2],
            PovMaterial.WoodTrack,
          );
          sweep(
            side * railHalfGauge,
            0.008,
            0.022,
            0.012,
            rail[0],
            rail[1],
            rail[2],
            PovMaterial.SteelTrack,
          );
        }
      } else {
        // Seamless twin tubular steel running rails + central tubular spine
        for (const side of [-1, 1]) {
          sweep(
            side * railHalfGauge,
            0,
            railRadius,
            railRadius,
            rail[0],
            rail[1],
            rail[2],
            railMat,
          );
        }
        sweep(
          0,
          spineOffset,
          isSuspended ? 0.055 : 0.036,
          isSuspended ? 0.048 : 0.036,
          spine[0],
          spine[1],
          spine[2],
          PovMaterial.SteelTrack,
        );
      }

      // Chain lift / Cable lift center drive rail & safety catwalk
      if (segMode === PieceMode.ChainLift || segMode === PieceMode.CableLift) {
        sweep(0, -0.012, 0.026, 0.016, 0.32, 0.34, 0.38, PovMaterial.SteelTrack);
        // Side evacuation catwalk + handrail on lift hills (iconic coaster detail!)
        if (!isSuspended) {
          const cwSide = 0.255;
          sweep(
            cwSide,
            -0.03,
            0.068,
            0.012,
            isWood ? 0.62 : 0.45,
            isWood ? 0.46 : 0.48,
            isWood ? 0.3 : 0.52,
            isWood ? PovMaterial.WoodTrack : PovMaterial.SteelTrack,
          );
          sweep(
            cwSide + 0.06,
            0.14,
            0.01,
            0.01,
            isWood ? 0.68 : 0.76,
            isWood ? 0.5 : 0.78,
            isWood ? 0.34 : 0.82,
            isWood ? PovMaterial.WoodTrack : PovMaterial.SteelTrack,
          );
        }
      } else if (
        segMode === PieceMode.Brake ||
        segMode === PieceMode.BlockBrake ||
        segMode === PieceMode.Launch
      ) {
        const finColor: [number, number, number] =
          segMode === PieceMode.Launch ? [0.92, 0.56, 0.14] : [0.48, 0.52, 0.58];
        sweep(
          0,
          -0.01,
          0.032,
          0.022,
          finColor[0],
          finColor[1],
          finColor[2],
          PovMaterial.SteelTrack,
        );
      }

      // Station boarding platforms flanking the station track
      if ((segFlags & PieceFlag.Station) !== 0 && !isSuspended) {
        for (const side of [-1, 1]) {
          if (isRoad) {
            sweep(side * 0.44, -0.004, 0.055, 0.018, 0.66, 0.54, 0.4, PovMaterial.WoodTrack);
          } else {
            sweep(side * 0.35, -0.04, 0.14, 0.032, 0.66, 0.54, 0.4, PovMaterial.WoodTrack);
          }
        }
      }

      // Crossties connecting spine & twin running rails
      const arc = spline.s[i]!;
      if (!isWater && !isSingleRail && !isRoad && arc - lastTieArc >= tieSpacing) {
        lastTieArc = arc;
        const fx = spline.forward[a]!;
        const fy = spline.forward[a + 1]!;
        const fz = spline.forward[a + 2]!;
        const tieY = isWood ? -0.058 : spineOffset * 0.55;
        builder.pushBeam(
          ax - rnx * (railHalfGauge + 0.025) + unx * tieY,
          ay - rny * (railHalfGauge + 0.025) + uny * tieY,
          az - rnz * (railHalfGauge + 0.025) + unz * tieY,
          ax + rnx * (railHalfGauge + 0.025) + unx * tieY,
          ay + rny * (railHalfGauge + 0.025) + uny * tieY,
          az + rnz * (railHalfGauge + 0.025) + unz * tieY,
          fx,
          fy,
          fz,
          unx,
          uny,
          unz,
          isWood ? 0.028 : 0.018,
          isWood ? 0.02 : 0.016,
          spine[0] * 0.92,
          spine[1] * 0.92,
          spine[2] * 0.92,
          railMat,
        );
      }

      // Ground supports (tubular steel columns or wooden cross-braced lattice bents)
      if (arc - lastSupportArc >= supportSpacing) {
        // Don't plant columns hanging upside down inside vertical loops
        if (
          uny > 0.25 &&
          ax >= 0.5 &&
          ax <= map.width - 0.5 &&
          az >= 0.5 &&
          az <= map.height - 0.5
        ) {
          const groundY = terrainHeightAt3D(map, ax, az);
          const topY =
            ay + (isSuspended ? 0.08 : isRoad ? -0.024 : isWater ? -0.075 : isWood ? -0.08 : -0.09);
          const drop = topY - groundY;
          if (drop > 0.22) {
            lastSupportArc = arc;
            if (isWood) {
              // Iconic wooden coaster A-frame / twin-post lattice truss bent!
              const spreadTop = 0.2;
              const spreadBot = Math.min(0.45, spreadTop + drop * 0.06);
              // Horizontal right vector projected onto XZ plane so bents stand plumb
              const hrLen = Math.hypot(rnx, rnz) || 1;
              const hrx = rnx / hrLen;
              const hrz = rnz / hrLen;
              const postR = 0.026;
              // Twin vertical/battered timber legs
              builder.pushBeam(
                ax - hrx * spreadBot,
                groundY - 0.08,
                az - hrz * spreadBot,
                ax - hrx * spreadTop,
                topY,
                az - hrz * spreadTop,
                hrx,
                0,
                hrz,
                -hrz,
                0,
                hrx,
                postR,
                postR,
                support[0],
                support[1],
                support[2],
                PovMaterial.WoodTrack,
              );
              builder.pushBeam(
                ax + hrx * spreadBot,
                groundY - 0.08,
                az + hrz * spreadBot,
                ax + hrx * spreadTop,
                topY,
                az + hrz * spreadTop,
                hrx,
                0,
                hrz,
                -hrz,
                0,
                hrx,
                postR,
                postR,
                support[0],
                support[1],
                support[2],
                PovMaterial.WoodTrack,
              );
              // Horizontal ledger beams & X-bracing bays
              const bayStep = 0.65;
              const bays = Math.min(12, Math.max(1, Math.floor(drop / bayStep)));
              for (let k = 0; k < bays; k++) {
                const t0 = k / bays;
                const t1 = (k + 1) / bays;
                const y0 = groundY + drop * t0;
                const y1 = groundY + drop * t1;
                const sp0 = spreadBot + (spreadTop - spreadBot) * t0;
                const sp1 = spreadBot + (spreadTop - spreadBot) * t1;
                // Ledger beam at y1
                builder.pushBeam(
                  ax - hrx * sp1,
                  y1,
                  az - hrz * sp1,
                  ax + hrx * sp1,
                  y1,
                  az + hrz * sp1,
                  0,
                  1,
                  0,
                  -hrz,
                  0,
                  hrx,
                  0.018,
                  0.018,
                  support[0] * 0.92,
                  support[1] * 0.92,
                  support[2] * 0.92,
                  PovMaterial.WoodTrack,
                );
                // Diagonal cross-brace
                builder.pushBeam(
                  ax - hrx * sp0,
                  y0,
                  az - hrz * sp0,
                  ax + hrx * sp1,
                  y1,
                  az + hrz * sp1,
                  0,
                  1,
                  0,
                  -hrz,
                  0,
                  hrx,
                  0.013,
                  0.013,
                  support[0] * 0.85,
                  support[1] * 0.85,
                  support[2] * 0.85,
                  PovMaterial.WoodTrack,
                );
              }
            } else {
              // Sleek tubular steel support column + concrete footing
              const colX = isSuspended ? ax + rnx * 0.36 : ax;
              const colZ = isSuspended ? az + rnz * 0.36 : az;
              const colRadius = 0.044;
              builder.pushBeam(
                colX,
                groundY - 0.08,
                colZ,
                colX,
                topY,
                colZ,
                1,
                0,
                0,
                0,
                0,
                1,
                colRadius,
                colRadius,
                support[0],
                support[1],
                support[2],
                PovMaterial.SteelTrack,
              );
              if (isSuspended) {
                // Inverted L-arm connecting column top to overhead spine
                builder.pushBeam(
                  colX,
                  topY,
                  colZ,
                  ax,
                  topY,
                  az,
                  0,
                  1,
                  0,
                  0,
                  0,
                  1,
                  0.04,
                  0.04,
                  support[0],
                  support[1],
                  support[2],
                  PovMaterial.SteelTrack,
                );
              }
              // Concrete footer pad at base
              builder.pushOrientedBox(
                { x: colX, y: groundY + 0.02, z: colZ },
                { x: 1, y: 0, z: 0 },
                { x: 0, y: 1, z: 0 },
                { x: 0, y: 0, z: 1 },
                0.085,
                0.045,
                0.085,
                0.62,
                0.62,
                0.6,
                PovMaterial.Cliff,
              );
            }
          }
        }
      }
    }
  }

  return builder.finish();
}

/**
 * Builds dynamic 3D meshes for:
 * 1. All other moving coaster cars/trains across the entire park (excluding the rider's entire train
 *    so trailing cars behind the rider's head never jitter or clip during head-look)
 * 2. The player's own sculpted 3D Front-Car Nose & Safety Lap-Bar (when `showCarOverlay` is true)
 */
export function buildDynamicCarsAndCockpitMesh(
  snapshot: Snapshot,
  splines: ReadonlyMap<number, PovTrackSpline>,
  activeFrame: PovCameraFrame | null,
  activeSpline: PovTrackSpline | null,
  activeLeadCarRowIndex: number,
  showCarOverlay: boolean,
): LitMeshData {
  const builder = new FloatBuilder(4096);

  // Identify every snapshot row belonging to the rider's own train:
  // `writeCarPoses` emits the lead car (`trailing = false`) immediately followed by all of its
  // trailing cars (`trailing = true`) for the same `rideId`.
  const data = snapshot.cars.data;
  const activeTrainEndExclusive = (() => {
    if (
      activeLeadCarRowIndex < 0 ||
      activeLeadCarRowIndex >= snapshot.cars.count ||
      !activeSpline
    ) {
      return activeLeadCarRowIndex;
    }
    let end = activeLeadCarRowIndex + 1;
    while (end < snapshot.cars.count) {
      const nextPose = decodeCarPose(data[end * SNAPSHOT_STRIDE + 3]!);
      if (nextPose.rideId !== activeSpline.rideId || !nextPose.trailing) break;
      end++;
    }
    return end;
  })();

  // 1. All other cars/trains in the park
  for (let i = 0; i < snapshot.cars.count; i++) {
    if (activeLeadCarRowIndex >= 0 && i >= activeLeadCarRowIndex && i < activeTrainEndExclusive) {
      continue;
    }
    const o = i * SNAPSHOT_STRIDE;
    const pose = decodeCarPose(data[o + 3]!);
    const spline = splines.get(pose.rideId);
    if (!spline) continue;

    const pt = worldToPov3D(data[o]!, data[o + 1]!, data[o + 2]!);
    const arc = projectPointOntoSpline(spline, pt);

    // Extra safety guard for the active ride: never draw any car overlapping the rider's cockpit
    // or trailing within 3.5 tiles behind the rider's smooth 60 FPS spline position.
    if (activeFrame && activeSpline && pose.rideId === activeSpline.rideId && pose.trailing) {
      let behind = activeFrame.arcLength - arc;
      if (activeSpline.closed && activeSpline.totalLength > 1e-4) {
        if (behind < -activeSpline.totalLength * 0.5) behind += activeSpline.totalLength;
        else if (behind > activeSpline.totalLength * 0.5) behind -= activeSpline.totalLength;
      }
      if (behind >= -0.4 && behind <= 3.5) continue;
    }

    const sample = samplePovSpline(spline, arc);
    if (activeFrame && activeSpline && pose.rideId === activeSpline.rideId) {
      const distToEye = Math.hypot(
        sample.position.x - activeFrame.eye.x,
        sample.position.y - activeFrame.eye.y,
        sample.position.z - activeFrame.eye.z,
      );
      if (distToEye < 0.72) continue;
    }

    const col = defaultVehicleColor(pose.rideId, spline.vehicleColourIndex);

    // Main car body shell locked to the exact lifted track spline
    const carCenter: Vec3 = {
      x: sample.position.x + sample.up.x * 0.095,
      y: sample.position.y + sample.up.y * 0.095,
      z: sample.position.z + sample.up.z * 0.095,
    };
    builder.pushOrientedBox(
      carCenter,
      sample.right,
      sample.up,
      sample.forward,
      0.165,
      0.075,
      0.175,
      col[0],
      col[1],
      col[2],
      PovMaterial.GlossCar,
    );
    // Tapered nose cone on lead cars
    if (!pose.trailing) {
      const noseCenter: Vec3 = {
        x: carCenter.x + sample.forward.x * 0.2 - sample.up.x * 0.015,
        y: carCenter.y + sample.forward.y * 0.2 - sample.up.y * 0.015,
        z: carCenter.z + sample.forward.z * 0.2 - sample.up.z * 0.015,
      };
      builder.pushOrientedBox(
        noseCenter,
        sample.right,
        sample.up,
        sample.forward,
        0.13,
        0.052,
        0.07,
        col[0] * 1.05,
        col[1] * 1.05,
        col[2] * 1.05,
        PovMaterial.GlossCar,
      );
    }
    // Dark seat interior / lap bar trim
    const seatCenter: Vec3 = {
      x: carCenter.x + sample.up.x * 0.07,
      y: carCenter.y + sample.up.y * 0.07,
      z: carCenter.z + sample.up.z * 0.07,
    };
    builder.pushOrientedBox(
      seatCenter,
      sample.right,
      sample.up,
      sample.forward,
      0.135,
      0.025,
      0.13,
      0.16,
      0.18,
      0.22,
      PovMaterial.SteelTrack,
    );
  }

  // 2. Sculpted 3D Front-Car Nose, Racing Stripe & Padded Lap-Bar (attached to car frame!)
  if (showCarOverlay && activeFrame && activeSpline) {
    const { position: pos, forward: F, right: R, up: U } = activeFrame;
    const col = defaultVehicleColor(activeSpline.rideId, activeSpline.vehicleColourIndex);
    const pt = (fOff: number, rOff: number, uOff: number): Vec3 => ({
      x: pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
      y: pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
      z: pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
    });

    if (activeSpline.style === 'suspended') {
      // Suspended coaster: sleek overhead carriage struts + padded over-the-shoulder harness bars
      for (const side of [-1, 1]) {
        const strut = pt(0.28, side * 0.145, 0.14);
        builder.pushOrientedBox(
          strut,
          R,
          U,
          F,
          0.022,
          0.11,
          0.028,
          col[0],
          col[1],
          col[2],
          PovMaterial.GlossCar,
        );
      }
      // Footrest / front grab bar below
      const barA = pt(0.32, -0.15, -0.14);
      const barB = pt(0.32, 0.15, -0.14);
      builder.pushBeam(
        barA.x,
        barA.y,
        barA.z,
        barB.x,
        barB.y,
        barB.z,
        F.x,
        F.y,
        F.z,
        U.x,
        U.y,
        U.z,
        0.015,
        0.015,
        0.18,
        0.19,
        0.22,
        PovMaterial.SteelTrack,
      );
    } else {
      // Seated coaster: sleek low-profile glossy fiberglass nose hood + racing stripe + side cowls + padded lap bar!
      // Main contoured nose deck (framed cleanly along bottom ~18% of screen)
      builder.pushOrientedBox(
        pt(0.46, 0, 0.048),
        R,
        U,
        F,
        0.158,
        0.028,
        0.165,
        col[0],
        col[1],
        col[2],
        PovMaterial.GlossCar,
      );
      // Aerodynamic tapered nose cone
      builder.pushOrientedBox(
        pt(0.65, 0, 0.038),
        R,
        U,
        F,
        0.118,
        0.022,
        0.068,
        col[0] * 0.94,
        col[1] * 0.94,
        col[2] * 0.94,
        PovMaterial.GlossCar,
      );
      // Chrome front bumper trim
      builder.pushOrientedBox(
        pt(0.73, 0, 0.03),
        R,
        U,
        F,
        0.105,
        0.011,
        0.016,
        0.84,
        0.86,
        0.9,
        PovMaterial.SteelTrack,
      );
      // Crisp ivory-gold center racing stripe on the hood
      builder.pushOrientedBox(
        pt(0.5, 0, 0.079),
        R,
        U,
        F,
        0.024,
        0.004,
        0.19,
        0.97,
        0.94,
        0.84,
        PovMaterial.GlossCar,
      );
      // Sleek low side cowling rails flanking the nose (kept forward of rider eye so extreme
      // head-look angles up to ±135° never clip the near plane in the bottom-left/right corners)
      for (const side of [-1, 1]) {
        builder.pushOrientedBox(
          pt(0.37, side * 0.158, 0.056),
          R,
          U,
          F,
          0.016,
          0.026,
          0.125,
          col[0] * 0.88,
          col[1] * 0.88,
          col[2] * 0.88,
          PovMaterial.GlossCar,
        );
      }
      // Low-profile padded charcoal safety lap-bar across the bottom foreground
      const lapLeft = pt(0.32, -0.148, 0.108);
      const lapRight = pt(0.32, 0.148, 0.108);
      builder.pushBeam(
        lapLeft.x,
        lapLeft.y,
        lapLeft.z,
        lapRight.x,
        lapRight.y,
        lapRight.z,
        F.x,
        F.y,
        F.z,
        U.x,
        U.y,
        U.z,
        0.012,
        0.012,
        0.14,
        0.15,
        0.18,
        PovMaterial.GlossCar,
      );
      // Chrome support stanchions holding the lap bar
      for (const side of [-1, 1]) {
        const top = pt(0.32, side * 0.132, 0.106);
        const bot = pt(0.34, side * 0.132, 0.056);
        builder.pushBeam(
          bot.x,
          bot.y,
          bot.z,
          top.x,
          top.y,
          top.z,
          R.x,
          R.y,
          R.z,
          F.x,
          F.y,
          F.z,
          0.007,
          0.007,
          0.8,
          0.82,
          0.86,
          PovMaterial.SteelTrack,
        );
      }
    }
  }

  return builder.finish();
}

/** Converts horizontal camera look direction into the nearest isometric view index (0..3). */
function cameraViewRotation(camForward: Vec3): Rotation {
  // World isometric views: rot 0 looks toward (-x,-y), rot 1 toward (+y,-x), etc.
  const angle = Math.atan2(camForward.z, camForward.x);
  const quadrant = Math.round(angle / (Math.PI / 2));
  return (((quadrant % 4) + 4) % 4) as Rotation;
}

/** Logical pixel to 3D world unit scale (preserving exact 64x32 isometric sprite proportions). */
const LOGICAL_PX_TO_WORLD_Y = LEVEL_TO_Y / 16; // 1/64 tile per vertical logical px
const LOGICAL_PX_TO_WORLD_X = 1 / 45.25; // 64 / sqrt(2) logical px per tile width

class PageBillboardBuilder {
  private readonly pages = new Map<number, number[]>();

  addSprite(
    pages: SpritePages,
    key: string,
    frameIndex: number,
    ax: number,
    ay: number,
    az: number,
    tintR = 1,
    tintG = 1,
    tintB = 1,
    scale = 1,
  ): void {
    const entry: SpriteEntry | undefined = pages.resolve(key);
    if (!entry || entry.frames.length === 0) return;
    const frame =
      entry.frames[
        ((frameIndex % entry.frames.length) + entry.frames.length) % entry.frames.length
      ]!;
    const pageInfo = pages.pageInfos[frame.page];
    if (!pageInfo || !pages.pageImage(frame.page)) return;

    // Respect 2x baked Retina sprites (pixelScale ?? 1)
    const pixelScale = entry.pixelScale ?? 1;
    const logicalW = (frame.width / pixelScale) * scale;
    const logicalH = (frame.height / pixelScale) * scale;
    const anchorX = (entry.anchor.x / pixelScale) * scale;
    const anchorY = (entry.anchor.y / pixelScale) * scale;

    const leftOff = -anchorX * LOGICAL_PX_TO_WORLD_X;
    const rightOff = (logicalW - anchorX) * LOGICAL_PX_TO_WORLD_X;
    const botOff = (anchorY - logicalH) * LOGICAL_PX_TO_WORLD_Y;
    const topOff = anchorY * LOGICAL_PX_TO_WORLD_Y;

    const u0 = frame.x / pageInfo.width;
    const v0 = frame.y / pageInfo.height;
    const u1 = (frame.x + frame.width) / pageInfo.width;
    const v1 = (frame.y + frame.height) / pageInfo.height;

    let list = this.pages.get(frame.page);
    if (!list) {
      list = [];
      this.pages.set(frame.page, list);
    }

    // Two triangles (BL, BR, TR) and (BL, TR, TL)
    // v1 is bottom of image, v0 is top of image
    list.push(
      ax,
      ay,
      az,
      leftOff,
      botOff,
      u0,
      v1,
      tintR,
      tintG,
      tintB,
      ax,
      ay,
      az,
      rightOff,
      botOff,
      u1,
      v1,
      tintR,
      tintG,
      tintB,
      ax,
      ay,
      az,
      rightOff,
      topOff,
      u1,
      v0,
      tintR,
      tintG,
      tintB,

      ax,
      ay,
      az,
      leftOff,
      botOff,
      u0,
      v1,
      tintR,
      tintG,
      tintB,
      ax,
      ay,
      az,
      rightOff,
      topOff,
      u1,
      v0,
      tintR,
      tintG,
      tintB,
      ax,
      ay,
      az,
      leftOff,
      topOff,
      u0,
      v0,
      tintR,
      tintG,
      tintB,
    );
  }

  finish(): PovBillboardBatch[] {
    const batches: PovBillboardBatch[] = [];
    for (const [page, list] of this.pages) {
      if (list.length === 0) continue;
      batches.push({
        page,
        vertices: new Float32Array(list),
        vertexCount: list.length / BILLBOARD_VERTEX_STRIDE,
      });
    }
    return batches;
  }
}

/**
 * Collects all perspective 3D atlas billboards (trees, scenery props, pathway lamps & furniture,
 * flat rides, stalls, ride station huts, zoo animals, nearby guests, staff, and balloons)
 * anchored at their true 3D `(x, y, z)` positions.
 */
export function collectPovBillboards(
  snapshot: Snapshot,
  map: MapData,
  pages: SpritePages,
  camEye: Vec3,
  camForward: Vec3,
  coverage?: Pov3dCoverageFilter | null,
): PovBillboardBatch[] {
  const builder = new PageBillboardBuilder();
  const viewRot = cameraViewRotation(camForward);
  const maxDistSq = 125 * 125;
  const maxPeopleDistSq = 40 * 40;

  // 1. Scenery & Trees (fallback billboards only for any scenery item not rendered in true 3D)
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0);
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const itemId = scData![o + 4]!;
    if (itemId < 0) continue; // Zoo barrier rendered in 3D
    const def = SCENERY_BY_ID[itemId];
    if (!def) continue;
    if (coverage?.has3dScenery(def.sprite)) continue;
    const sx = scData![o]!;
    const sy = scData![o + 1]!;
    const base = scData![o + 2]!;
    const flags = scData![o + 3]!;
    const ax = sx + 0.5;
    const az = sy + 0.5;
    const dx = ax - camEye.x;
    const dz = az - camEye.z;
    if (dx * dx + dz * dz > maxDistSq) continue;

    const tile = sy * map.width + sx;
    const ground = map.heights[tile] ?? 0;
    const slope = map.slope[tile] ?? 0;
    const drawZ = sceneryDrawZ(def, ground, slope, base, viewRot);
    const ay = drawZ / TILE_UNITS;
    const facing = flags & 3;
    const key = placedSceneryKey(
      def,
      sx,
      sy,
      facing,
      scenerySpriteSlope(def, ground, slope, base),
      viewRot,
    );
    const entry = pages.resolve(key);
    if (!entry) continue;
    const frameIdx = scenerySpriteFrame(snapshot.tick, entry.frames.length);
    builder.addSprite(pages, key, frameIdx, ax, ay, az);
  }

  // 2. Pathway additions (rendered in true 3D once models load; billboards only before load)
  if (!coverage) {
    const paths = map.pathElements;
    const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
    for (let i = 0; i < pathCount; i++) {
      const o = i * 6;
      const px = paths![o]!;
      const py = paths![o + 1]!;
      const baseHeight = paths![o + 2]!;
      const flags = paths![o + 3]!;
      const data = paths![o + 4]!;
      const hasProp =
        (flags & (PathFlag.Lamp | PathFlag.Bench | PathFlag.Bin | PathFlag.Shelter)) !== 0;
      if (!hasProp) continue;
      const dx = px + 0.5 - camEye.x;
      const dz = py + 0.5 - camEye.z;
      if (dx * dx + dz * dz > 75 * 75) continue;

      const key = pathAdditionSpriteName(flags, viewRot, data);
      if (!key) continue;
      for (const placement of pathAdditionPlacements(flags, baseHeight, data)) {
        const ax = px + 0.5 + placement.x / TILE_UNITS;
        const az = py + 0.5 + placement.y / TILE_UNITS;
        const ay = placement.groundZ / TILE_UNITS;
        builder.addSprite(pages, key, 0, ax, ay, az);
      }
    }
  }

  // 3. Flat Rides, Stalls, Facilities & Ride Entrance/Exit Huts (fallback only if unmapped)
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    const type = info[o + RideInfo.Type] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;
    const rx = info[o + RideInfo.RideX]!;
    const ry = info[o + RideInfo.RideY]!;
    const dir = info[o + RideInfo.Dir]!;
    const baseLevel = info[o + RideInfo.BaseLevel]!;
    const phase = info[o + RideInfo.Phase]!;
    const phaseProgress = info[o + RideInfo.PhaseProgress]!;
    const flags = info[o + RideInfo.Flags]!;
    const style = info[o + RideInfo.StationStyle] ?? 0;
    const mazeSize = info[o + RideInfo.MazeSize] ?? 0;

    const isService =
      def.category === 'stall' || def.category === 'shop' || def.category === 'facility';

    if (!def.usesTrack && !coverage?.has3dRide(type)) {
      if (isModularTowerRide(type)) {
        const tiles = rideFootprintTiles(def, rx, ry, dir, mazeSize);
        let cx = rx + 0.5;
        let cz = ry + 0.5;
        if (tiles.length > 0) {
          let sx = 0;
          let sy = 0;
          for (const [tx, ty] of tiles) {
            sx += tx + 0.5;
            sy += ty + 0.5;
          }
          cx = sx / tiles.length;
          cz = sy / tiles.length;
        }
        const towerH = Math.max(4, info[o + RideInfo.TowerHeight] || 8);
        const cabinLvl = (info[o + RideInfo.TowerCabinLevel] || 0) / 1000;
        builder.addSprite(
          pages,
          towerPartSpriteKey(type, 'base', viewRot, dir),
          0,
          cx,
          baseLevel * LEVEL_TO_Y,
          cz,
        );
        for (let lvl = 1; lvl < towerH; lvl++) {
          builder.addSprite(
            pages,
            towerPartSpriteKey(type, 'shaft', viewRot, dir),
            0,
            cx,
            (baseLevel + lvl) * LEVEL_TO_Y,
            cz,
          );
        }
        builder.addSprite(
          pages,
          towerPartSpriteKey(type, 'top', viewRot, dir),
          0,
          cx,
          (baseLevel + towerH) * LEVEL_TO_Y,
          cz,
        );
        builder.addSprite(
          pages,
          towerPartSpriteKey(type, 'cabin', viewRot, dir),
          0,
          cx,
          (baseLevel + cabinLvl) * LEVEL_TO_Y,
          cz,
        );
      } else if (isService) {
        const ax = rx + 0.5;
        const az = ry + 0.5;
        const key =
          def.category === 'facility'
            ? facilitySpriteKey(type, dir, viewRot)
            : rideSpriteKey(type, viewRot);
        builder.addSprite(pages, key, 0, ax, baseLevel * LEVEL_TO_Y, az);
      } else {
        // Multi-tile flat ride: anchor at footprint center using whole-ride preview sprite!
        const tiles = rideFootprintTiles(def, rx, ry, dir, mazeSize);
        let cx = rx + 0.5;
        let cz = ry + 0.5;
        if (tiles.length > 0) {
          let sx = 0;
          let sy = 0;
          for (const [tx, ty] of tiles) {
            sx += tx + 0.5;
            sy += ty + 0.5;
          }
          cx = sx / tiles.length;
          cz = sy / tiles.length;
        }
        const key = ridePreviewSpriteKey(type, dir, viewRot);
        const entry = pages.resolve(key);
        const frameIdx = entry
          ? rideSpriteFrame(phase, snapshot.tick, entry.frames.length, phaseProgress)
          : 0;
        builder.addSprite(pages, key, frameIdx, cx, baseLevel * LEVEL_TO_Y, cz);
      }
    }

    // Entrance & Exit Huts (all rendered in true 3D once models load; never on stalls/facilities)
    if (!coverage && !isService) {
      const rideId = info[o + RideInfo.Id]!;
      const mazeTiles =
        type === RideType.Maze
          ? snapshot.mazeLayouts?.find((m) => m.rideId === rideId)?.tiles
          : undefined;
      const stationTiles = def.usesTrack ? rideStationTiles(snapshot.tracks, rideId) : undefined;
      if (flags & RideFlag.EntrancePlaced) {
        const ex = info[o + RideInfo.EntranceX]!;
        const ey = info[o + RideInfo.EntranceY]!;
        if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
          const facing = rideHutFacingForFootprint(
            type,
            rx,
            ry,
            dir,
            ex,
            ey,
            mazeSize,
            mazeTiles,
            stationTiles,
          );
          const key = rideHutSpriteKey(type, 'entrance', facing, viewRot, style);
          const hutY =
            Math.max(info[o + RideInfo.EntranceBaseLevel]!, map.heights[ey * map.width + ex] ?? 0) *
            LEVEL_TO_Y;
          builder.addSprite(pages, key, 0, ex + 0.5, hutY, ey + 0.5);
        }
      }
      if (flags & RideFlag.ExitPlaced) {
        const ex = info[o + RideInfo.ExitX]!;
        const ey = info[o + RideInfo.ExitY]!;
        if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
          const facing = rideHutFacingForFootprint(
            type,
            rx,
            ry,
            dir,
            ex,
            ey,
            mazeSize,
            mazeTiles,
            stationTiles,
          );
          const key = rideHutSpriteKey(type, 'exit', facing, viewRot, style);
          const hutY =
            Math.max(info[o + RideInfo.ExitBaseLevel]!, map.heights[ey * map.width + ex] ?? 0) *
            LEVEL_TO_Y;
          builder.addSprite(pages, key, 0, ex + 0.5, hutY, ey + 0.5);
        }
      }
    }
  }

  // 4. Zoo Animals (fallback only if species has no 3D mesh)
  const animals = snapshot.animals;
  for (let i = 0; i < animals.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const packed = animals.data[o + 3]!;
    if (coverage?.has3dAnimal(packed)) continue;
    const p = worldToPov3D(animals.data[o]!, animals.data[o + 1]!, animals.data[o + 2]!);
    const dx = p.x - camEye.x;
    const dz = p.z - camEye.z;
    if (dx * dx + dz * dz > maxDistSq) continue;
    const key = animalSprite(packed, snapshot.tick, viewRot, snapshot.animalIds[i] ?? i);
    if (!key) continue;
    const hashIdx = key.indexOf('#');
    const spriteKey = hashIdx >= 0 ? key.slice(0, hashIdx) : key;
    const frameIdx = hashIdx >= 0 ? Number(key.slice(hashIdx + 1)) || 0 : 0;
    builder.addSprite(pages, spriteKey, frameIdx, p.x, p.y, p.z);
  }

  // 5. Nearby Guests (walking/standing/sitting) & Staff
  const guests = snapshot.guests;
  for (let i = 0; i < guests.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const word = guests.data[o + 3]!;
    if (isRidingGuestRow(word)) continue;
    const p = worldToPov3D(guests.data[o]!, guests.data[o + 1]!, guests.data[o + 2]!);
    const dx = p.x - camEye.x;
    const dz = p.z - camEye.z;
    if (dx * dx + dz * dz > maxPeopleDistSq) continue;
    const inv = snapshot.guestDetails[i * GUEST_DETAIL_STRIDE + GUEST_INVENTORY_OFFSET] ?? 0;
    const full = guestSpriteName(word, snapshot.tick, viewRot, inv);
    const hashIdx = full.indexOf('#');
    const spriteKey = hashIdx >= 0 ? full.slice(0, hashIdx) : full;
    const frameIdx = hashIdx >= 0 ? Number(full.slice(hashIdx + 1)) || 0 : 0;
    builder.addSprite(pages, spriteKey, frameIdx, p.x, p.y, p.z);
  }

  const staff = snapshot.staff;
  for (let i = 0; i < staff.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const p = worldToPov3D(staff.data[o]!, staff.data[o + 1]!, staff.data[o + 2]!);
    const dx = p.x - camEye.x;
    const dz = p.z - camEye.z;
    if (dx * dx + dz * dz > maxPeopleDistSq) continue;
    const key = staffRowSpriteKey(staff.data[o + 3]!, viewRot);
    builder.addSprite(pages, key, (snapshot.tick >>> 2) & 3, p.x, p.y, p.z);
  }

  // 6. Released Balloons floating up into the sky!
  const balloonHash = RELEASED_BALLOON_SPRITE.indexOf('#');
  const balloonKey = RELEASED_BALLOON_SPRITE.slice(0, balloonHash);
  forEachReleasedBalloon(snapshot.releasedBalloons, snapshot.tick, false, (bx, by, bz) => {
    const p = worldToPov3D(bx, by, bz);
    builder.addSprite(pages, balloonKey, 0, p.x, p.y, p.z);
  });

  return builder.finish();
}

/**
 * Collects all warm glowing amber pathway lamps, themed lanterns, and open stall/station lights
 * for the Golden Hour atmospheric point-light halo pass!
 */
export function collectPovLights(
  snapshot: Snapshot,
  map: MapData,
  has3dModels = true,
): PovLightPoint[] {
  const lights: PovLightPoint[] = [];

  // 1. Intact pathway lamps (3D Victorian lamp globe sits at z = 0.468 physical tile units)
  const lampHeadOffset = has3dModels ? 0.468 : LAMP_HEAD_HEIGHT * LOGICAL_PX_TO_WORLD_Y;
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    const flags = paths![o + 3]!;
    if (!(flags & PathFlag.Lamp) || (paths![o + 4]! & PATH_ADDITION_BROKEN) !== 0) continue;
    const px = paths![o]!;
    const py = paths![o + 1]!;
    const baseHeight = paths![o + 2]!;
    for (const placement of pathAdditionPlacements(flags, baseHeight)) {
      const lx = px + 0.5 + placement.x / TILE_UNITS;
      const lz = py + 0.5 + placement.y / TILE_UNITS;
      const ly = placement.groundZ / TILE_UNITS + lampHeadOffset;
      lights.push({
        x: lx,
        y: ly,
        z: lz,
        radius: 0.46,
        strength: 0.78,
        phase: (lx * 1.3 + lz * 2.7) % (Math.PI * 2),
      });
    }
  }

  // 2. Themed scenery lanterns
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0);
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const def = SCENERY_BY_ID[scData![o + 4]!];
    const headHeight = def ? SCENERY_LANTERNS.get(def.sprite) : undefined;
    if (!headHeight) continue;
    const lx = scData![o]! + 0.5;
    const lz = scData![o + 1]! + 0.5;
    const ly =
      scData![o + 2]! * LEVEL_TO_Y +
      (has3dModels ? headHeight / 39.19 : headHeight * LOGICAL_PX_TO_WORLD_Y);
    lights.push({
      x: lx,
      y: ly,
      z: lz,
      radius: 0.72,
      strength: 0.88,
      phase: (lx * 2.1 + lz * 1.9) % (Math.PI * 2),
    });
  }

  // 3. Open stalls & ride entrances for warm lively park ambiance at Golden Hour
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    if (info[o + RideInfo.State] !== RideState.Open) continue;
    const def = RIDE_CATALOG[info[o + RideInfo.Type] as RideType];
    if (!def) continue;
    const isService =
      def.category === 'stall' || def.category === 'shop' || def.category === 'facility';
    if (isService) {
      const rx = info[o + RideInfo.RideX]!;
      const ry = info[o + RideInfo.RideY]!;
      const dir = info[o + RideInfo.Dir]! & 3;
      if (rx >= 0 && ry >= 0 && rx < map.width && ry < map.height) {
        const lx = rx + 0.5 + DIR_DX[dir]! * 0.35;
        const lz = ry + 0.5 + DIR_DY[dir]! * 0.35;
        const ly = info[o + RideInfo.BaseLevel]! * LEVEL_TO_Y + 0.28;
        lights.push({
          x: lx,
          y: ly,
          z: lz,
          radius: 1.1,
          strength: 0.85,
          phase: (lx * 0.9 + lz * 1.7) % (Math.PI * 2),
        });
      }
    }
  }

  return lights;
}
