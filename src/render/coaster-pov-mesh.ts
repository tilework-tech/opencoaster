import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID, sceneryFootprintCenter } from '../sim/map/scenery';
import {
  PathRailing,
  pathRailingAppearance,
  pathSurfaceAppearance,
  terrainEdge,
  terrainMaterial,
} from '../sim/map/styles';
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
import { PATH_SURFACE_Z, pathAdditionPlacements } from './ground-anchor';
import { LAMP_HEAD_HEIGHT } from './night-lighting';
import { SCENERY_LANTERNS } from './park-effects';
import {
  forEachReleasedBalloon,
  guestRenderOffset,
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
  rideHutPlacement,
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

/** Height of a 3D footpath walking surface above its base land level (clears terrain cleanly at distance). */
export const PATH_DECK_LIFT = 0.05;
/** Vertical height delta from isometric `PATH_SURFACE_Z` to POV's 3D `PATH_DECK_LIFT`. */
export const PATH_DECK_PROP_LIFT = PATH_DECK_LIFT - PATH_SURFACE_Z / TILE_UNITS;

const PATH_SLAB_THICKNESS = 0.075;
const KERB_W = 0.085;
const KERB_H = 0.036;
const RAIL_H = 0.165;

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

/** Fast fingerprint of all path elements in `MapData` so live path edits immediately refresh POV. */
export function pathsLayoutFingerprint(map: MapData): string {
  const paths = map.pathElements;
  const count = Math.min(map.pathCount ?? 0, paths ? Math.floor(paths.length / 6) : 0);
  let hash = Math.imul(count, 2654435761) ^ Math.imul(map.width, 2246822519) ^ map.height;
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    hash = Math.imul(hash ^ paths![o]!, 16777619);
    hash = Math.imul(hash ^ paths![o + 1]!, 16777619);
    hash = Math.imul(hash ^ paths![o + 2]!, 16777619);
    hash = Math.imul(hash ^ paths![o + 3]!, 16777619);
    hash = Math.imul(hash ^ paths![o + 5]!, 16777619);
  }
  return `${count}:${hash >>> 0}`;
}

/** Fast fingerprint of terrain heightfield, slopes, surface, water, and fallback barriers in `MapData`. */
export function terrainLayoutFingerprint(map: MapData, includeFallbackBarriers = true): string {
  const tiles = map.width * map.height;
  let hash = Math.imul(map.width, 2654435761) ^ Math.imul(map.height, 2246822519);
  const heights = map.heights;
  const slope = map.slope;
  const terrain = map.terrain;
  const surface = map.surface;
  const water = map.waterLevel;
  for (let i = 0; i < tiles; i++) {
    const v =
      (heights[i]! & 0xff) |
      ((slope[i]! & 0x0f) << 8) |
      (((terrain ? terrain[i]! : surface[i]!) & 0xff) << 12) |
      (((water ? water[i]! : 0) & 0xff) << 20);
    hash = Math.imul(hash ^ v, 16777619);
  }
  if (includeFallbackBarriers) {
    const scData = map.sceneryElements;
    const scCount = Math.min(map.sceneryCount ?? 0, scData ? Math.floor(scData.length / 5) : 0);
    for (let i = 0; i < scCount; i++) {
      const o = i * 5;
      const rawId = scData![o + 4]!;
      if (rawId >= 0) continue;
      hash = Math.imul(hash ^ scData![o]!, 16777619);
      hash = Math.imul(hash ^ scData![o + 1]!, 16777619);
      hash = Math.imul(hash ^ scData![o + 2]!, 16777619);
      hash = Math.imul(hash ^ scData![o + 3]!, 16777619);
      hash = Math.imul(hash ^ rawId, 16777619);
    }
  }
  return `${map.width}x${map.height}:${includeFallbackBarriers ? 1 : 0}:${hash >>> 0}`;
}

function appendTerrainGeometry(
  builder: FloatBuilder,
  map: MapData,
  includeFallbackBarriers: boolean,
  getHex: (hex: string) => [number, number, number],
): void {
  const tris = terrainMeshTriangles(0);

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
      const jitter = 0.97 + tileHash(x, y) * 0.06;
      const r = Math.min(1, baseRgb[0] * jitter);
      const g = Math.min(1, baseRgb[1] * jitter);
      const b = Math.min(1, baseRgb[2] * jitter);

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

  // Rolling sunlit countryside hills, patchwork meadows, and distant layered treelines
  // surrounding the park perimeter (eliminates stark flat horizon cutoff!)
  const skirtR = perimeterCount > 0 ? perimeterR / perimeterCount : 0.34;
  const skirtG = perimeterCount > 0 ? perimeterG / perimeterCount : 0.5;
  const skirtB = perimeterCount > 0 ? perimeterB / perimeterCount : 0.24;
  const skirtY = Math.max(0, (perimeterCount > 0 ? perimeterH / perimeterCount : 0.5) - 0.06);
  const w = map.width;
  const h = map.height;

  const countrysideHeight = (wx: number, wz: number): number => {
    const dx = wx < 0 ? -wx : wx > w ? wx - w : 0;
    const dz = wz < 0 ? -wz : wz > h ? wz - h : 0;
    const d = Math.hypot(dx, dz);
    if (d <= 1.2) return skirtY;
    // Smooth quadratic ramp out of park perimeter so boundary seam stays completely flat
    const ramp = Math.min(1, Math.max(0, (d - 1.2) / 26));
    const smoothRamp = ramp * ramp * (3 - 2 * ramp);
    const farRamp = Math.min(1, Math.max(0, (d - 38) / 130));
    const ridge1 = Math.sin(wx * 0.032 + wz * 0.021) * Math.cos(wx * 0.019 - wz * 0.037);
    const ridge2 = Math.sin(wx * 0.068 - wz * 0.054 + 1.4) * 0.45;
    const ridge3 = Math.cos(wx * 0.014 + wz * 0.017 + 0.7) * 0.75;
    const rolling = 0.52 + 0.48 * ridge1 + ridge2 * 0.35 + ridge3 * 0.45;
    const nearHills = Math.max(0, rolling) * 5.8 * smoothRamp;
    const farMountains =
      Math.max(0, 0.45 + 0.55 * ridge1 + ridge3 * 0.65) * 18.5 * farRamp * farRamp;
    return skirtY + nearHills + farMountains;
  };

  const countrysideNormal = (wx: number, wz: number): Vec3 => {
    const eps = 2.0;
    const hL = countrysideHeight(wx - eps, wz);
    const hR = countrysideHeight(wx + eps, wz);
    const hD = countrysideHeight(wx, wz - eps);
    const hU = countrysideHeight(wx, wz + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    return { x: nx * inv, y: ny * inv, z: nz * inv };
  };

  const countrysideColor = (wx: number, wz: number, wy: number): [number, number, number] => {
    const dx = wx < 0 ? -wx : wx > w ? wx - w : 0;
    const dz = wz < 0 ? -wz : wz > h ? wz - h : 0;
    const d = Math.hypot(dx, dz);
    const blend = Math.min(1, d / 16);
    // Warm sunlit RCT3 English/European countryside meadow & patchwork fields
    const warpX = wx + Math.sin(wz * 0.045) * 9.0;
    const warpZ = wz + Math.cos(wx * 0.042) * 9.0;
    const fx = Math.floor(warpX / 24);
    const fz = Math.floor(warpZ / 24);
    const patch = tileHash(fx + 1024, fz + 2048);
    let pr: number;
    let pg: number;
    let pb: number;
    if (patch < 0.24) {
      // Sunlit golden wheat / warm pastoral meadow
      pr = 0.56;
      pg = 0.58;
      pb = 0.22;
    } else if (patch < 0.55) {
      // Bright sunlit spring pasture green
      pr = 0.36;
      pg = 0.54;
      pb = 0.18;
    } else if (patch < 0.8) {
      // Rich emerald meadow
      pr = 0.27;
      pg = 0.46;
      pb = 0.16;
    } else {
      // Deep wooded hillside olive-forest
      pr = 0.21;
      pg = 0.38;
      pb = 0.14;
    }
    // High distant mountain ridges shift slightly cooler green-slate
    const elevT = Math.min(1, Math.max(0, (wy - skirtY - 8) / 14));
    pr = pr * (1 - elevT * 0.22) + 0.32 * elevT * 0.22;
    pg = pg * (1 - elevT * 0.18) + 0.42 * elevT * 0.18;
    pb = pb * (1 - elevT * 0.12) + 0.34 * elevT * 0.12;
    return [
      skirtR * (1 - blend) + pr * blend,
      skirtG * (1 - blend) + pg * blend,
      skirtB * (1 - blend) + pb * blend,
    ];
  };

  // Concentric rectangular rings around [0..w] x [0..h] so all vertices stitch with ZERO cracks!
  const ringDists = [0, 3.5, 11, 23, 40, 66, 102, 148, 205] as const;
  const sideSegs = 24;
  const ringPoint = (ringD: number, side: number, u: number): [number, number] => {
    const x0 = -ringD;
    const x1 = w + ringD;
    const z0 = -ringD;
    const z1 = h + ringD;
    if (side === 0) return [x0 + (x1 - x0) * u, z0]; // North
    if (side === 1) return [x1, z0 + (z1 - z0) * u]; // East
    if (side === 2) return [x1 - (x1 - x0) * u, z1]; // South
    return [x0, z1 - (z1 - z0) * u]; // West
  };

  for (let rIdx = 0; rIdx < ringDists.length - 1; rIdx++) {
    const d0 = ringDists[rIdx]!;
    const d1 = ringDists[rIdx + 1]!;
    for (let side = 0; side < 4; side++) {
      for (let s = 0; s < sideSegs; s++) {
        const u0 = s / sideSegs;
        const u1 = (s + 1) / sideSegs;
        const [ax, az] = ringPoint(d0, side, u0);
        const [bx, bz] = ringPoint(d0, side, u1);
        const [cx, cz] = ringPoint(d1, side, u1);
        const [dx, dz] = ringPoint(d1, side, u0);
        const ay = countrysideHeight(ax, az);
        const by = countrysideHeight(bx, bz);
        const cy = countrysideHeight(cx, cz);
        const dy = countrysideHeight(dx, dz);

        const nA = countrysideNormal(ax, az);
        const nB = countrysideNormal(bx, bz);
        const nC = countrysideNormal(cx, cz);
        const nD = countrysideNormal(dx, dz);
        const cA = countrysideColor(ax, az, ay);
        const cB = countrysideColor(bx, bz, by);
        const cC = countrysideColor(cx, cz, cy);
        const cD = countrysideColor(dx, dz, dy);

        // Smooth per-vertex normal & color countryside quads
        builder.pushVertex(ax, ay, az, nA.x, nA.y, nA.z, cA[0], cA[1], cA[2], PovMaterial.Terrain);
        builder.pushVertex(bx, by, bz, nB.x, nB.y, nB.z, cB[0], cB[1], cB[2], PovMaterial.Terrain);
        builder.pushVertex(cx, cy, cz, nC.x, nC.y, nC.z, cC[0], cC[1], cC[2], PovMaterial.Terrain);

        builder.pushVertex(ax, ay, az, nA.x, nA.y, nA.z, cA[0], cA[1], cA[2], PovMaterial.Terrain);
        builder.pushVertex(cx, cy, cz, nC.x, nC.y, nC.z, cC[0], cC[1], cC[2], PovMaterial.Terrain);
        builder.pushVertex(dx, dy, dz, nD.x, nD.y, nD.z, cD[0], cD[1], cD[2], PovMaterial.Terrain);
      }
    }
  }

  // Distant layered countryside treelines & pastoral hedgerows dotting the surrounding hills!
  // Soft rounded rolling woodland domes (never sharp geometric pyramid spikes!)
  const emitCountrysideTreeClump = (
    cx: number,
    cz: number,
    rad: number,
    height: number,
    seed: number,
  ) => {
    const baseY = countrysideHeight(cx, cz) - 0.18;
    const isDarkWood = seed > 0.58;
    const segs = 6;
    const rShade = 0.86 + seed * 0.28;
    const botR = (isDarkWood ? 0.13 : 0.18) * rShade;
    const botG = (isDarkWood ? 0.28 : 0.36) * rShade;
    const botB = (isDarkWood ? 0.1 : 0.11) * rShade;
    const topR = (isDarkWood ? 0.34 : 0.48) * rShade;
    const topG = (isDarkWood ? 0.52 : 0.66) * rShade;
    const topB = (isDarkWood ? 0.15 : 0.17) * rShade;
    const shoulderY = baseY + height * 0.62;
    const crownY = baseY + height * 0.86;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2 + seed * 6.28;
      const a1 = ((i + 1) / segs) * Math.PI * 2 + seed * 6.28;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const r0 = rad * (0.88 + 0.22 * Math.sin(i * 2.1 + seed * 9));
      const r1 = rad * (0.88 + 0.22 * Math.sin((i + 1) * 2.1 + seed * 9));
      const midR = (botR + topR) * 0.54;
      const midG = (botG + topG) * 0.54;
      const midB = (botB + topB) * 0.54;
      // Rounded woodland base
      builder.pushVertex(
        cx + c0 * r0 * 0.94,
        baseY,
        cz + s0 * r0 * 0.94,
        c0 * 0.82,
        0.3,
        s0 * 0.82,
        botR,
        botG,
        botB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(
        cx + c1 * r1 * 0.94,
        baseY,
        cz + s1 * r1 * 0.94,
        c1 * 0.82,
        0.3,
        s1 * 0.82,
        botR,
        botG,
        botB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(
        cx + c1 * r1 * 0.82,
        shoulderY,
        cz + s1 * r1 * 0.82,
        c1 * 0.58,
        0.8,
        s1 * 0.58,
        midR,
        midG,
        midB,
        PovMaterial.Foliage,
      );

      builder.pushVertex(
        cx + c0 * r0 * 0.94,
        baseY,
        cz + s0 * r0 * 0.94,
        c0 * 0.82,
        0.3,
        s0 * 0.82,
        botR,
        botG,
        botB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(
        cx + c1 * r1 * 0.82,
        shoulderY,
        cz + s1 * r1 * 0.82,
        c1 * 0.58,
        0.8,
        s1 * 0.58,
        midR,
        midG,
        midB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(
        cx + c0 * r0 * 0.82,
        shoulderY,
        cz + s0 * r0 * 0.82,
        c0 * 0.58,
        0.8,
        s0 * 0.58,
        midR,
        midG,
        midB,
        PovMaterial.Foliage,
      );

      // Gentle sunlit rounded tree-line canopy dome
      builder.pushVertex(
        cx + c0 * r0 * 0.82,
        shoulderY,
        cz + s0 * r0 * 0.82,
        c0 * 0.58,
        0.8,
        s0 * 0.58,
        midR,
        midG,
        midB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(
        cx + c1 * r1 * 0.82,
        shoulderY,
        cz + s1 * r1 * 0.82,
        c1 * 0.58,
        0.8,
        s1 * 0.58,
        midR,
        midG,
        midB,
        PovMaterial.Foliage,
      );
      builder.pushVertex(cx, crownY, cz, 0, 1, 0, topR, topG, topB, PovMaterial.Foliage);
    }
  };

  for (const bandDist of [8, 22, 46, 82]) {
    const clumpsPerSide = bandDist < 30 ? 18 : 14;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < clumpsPerSide; k++) {
        const h1 = tileHash(side * 97 + k * 13, bandDist * 7 + 19);
        if (h1 < 0.24) continue; // Natural sunlit meadow clearings between hedgerows
        const u = (k + 0.15 + h1 * 0.7) / clumpsPerSide;
        const dJit = bandDist + (tileHash(k * 31, bandDist + side * 53) - 0.5) * (bandDist * 0.35);
        const [cx, cz] = ringPoint(dJit, side, u);
        const radScale = bandDist < 15 ? 0.95 : bandDist < 35 ? 1.25 : bandDist < 65 ? 1.65 : 2.15;
        const hScale = bandDist < 15 ? 0.85 : bandDist < 35 ? 1.05 : bandDist < 65 ? 1.3 : 1.6;
        const rad = (1.15 + h1 * 0.95) * radScale;
        const height = (1.45 + tileHash(k * 17 + side, bandDist) * 1.15) * hScale;
        emitCountrysideTreeClump(cx, cz, rad, height, h1);
        // Add a smaller companion woodland lobe beside most clumps for natural hedgerow clusters
        if (h1 > 0.42) {
          const ang = h1 * Math.PI * 6;
          emitCountrysideTreeClump(
            cx + Math.cos(ang) * rad * 0.72,
            cz + Math.sin(ang) * rad * 0.72,
            rad * 0.68,
            height * 0.74,
            (h1 + 0.37) % 1,
          );
        }
      }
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
}

interface PathRailingPalette {
  railRgb: [number, number, number];
  postRgb: [number, number, number];
  railMat: number;
  postMat: number;
  kind: 'bars2' | 'bars3' | 'stone' | 'glass' | 'rope';
}

function railingPalette(railing: PathRailing): PathRailingPalette {
  switch (railing) {
    case PathRailing.Timber:
      return {
        railRgb: [0.64, 0.44, 0.25],
        postRgb: [0.48, 0.32, 0.18],
        railMat: PovMaterial.WoodTrack,
        postMat: PovMaterial.WoodTrack,
        kind: 'bars2',
      };
    case PathRailing.Iron:
      return {
        railRgb: [0.28, 0.32, 0.38],
        postRgb: [0.2, 0.23, 0.28],
        railMat: PovMaterial.SteelTrack,
        postMat: PovMaterial.SteelTrack,
        kind: 'bars3',
      };
    case PathRailing.Stone:
      return {
        railRgb: [0.76, 0.74, 0.7],
        postRgb: [0.64, 0.62, 0.58],
        railMat: PovMaterial.Masonry,
        postMat: PovMaterial.Masonry,
        kind: 'stone',
      };
    case PathRailing.Copper:
      return {
        railRgb: [0.8, 0.48, 0.24],
        postRgb: [0.54, 0.3, 0.2],
        railMat: PovMaterial.SteelTrack,
        postMat: PovMaterial.SteelTrack,
        kind: 'bars2',
      };
    case PathRailing.Glass:
      return {
        railRgb: [0.64, 0.84, 0.94],
        postRgb: [0.46, 0.5, 0.56],
        railMat: PovMaterial.Glass,
        postMat: PovMaterial.SteelTrack,
        kind: 'glass',
      };
    case PathRailing.Rope:
      return {
        railRgb: [0.86, 0.7, 0.3],
        postRgb: [0.48, 0.33, 0.19],
        railMat: PovMaterial.WoodTrack,
        postMat: PovMaterial.WoodTrack,
        kind: 'rope',
      };
    case PathRailing.Default:
    default:
      return {
        railRgb: [0.94, 0.95, 0.97],
        postRgb: [0.82, 0.2, 0.2],
        railMat: PovMaterial.Paint,
        postMat: PovMaterial.Paint,
        kind: 'bars2',
      };
  }
}

function pathKerbStyle(
  surfaceKey: string,
  pattern: string,
): {
  rgb: [number, number, number];
  mat: number;
  supportFamily: 'timber' | 'masonry' | 'steel';
} {
  if (surfaceKey === 'boardwalk' || surfaceKey === 'dirt') {
    return { rgb: [0.52, 0.36, 0.22], mat: PovMaterial.WoodTrack, supportFamily: 'timber' };
  }
  if (
    pattern === 'brick' ||
    pattern === 'brickwork' ||
    pattern === 'paving' ||
    surfaceKey === 'ash' ||
    surfaceKey === 'terracotta'
  ) {
    return {
      rgb:
        surfaceKey === 'brick' || surfaceKey === 'terracotta'
          ? [0.68, 0.58, 0.5]
          : [0.74, 0.72, 0.68],
      mat: PovMaterial.Masonry,
      supportFamily: 'masonry',
    };
  }
  return { rgb: [0.72, 0.72, 0.74], mat: PovMaterial.Masonry, supportFamily: 'steel' };
}

function appendAxisBox(
  builder: FloatBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  r: number,
  g: number,
  b: number,
  mat: number,
  includeBottom = true,
): void {
  const nTop: Vec3 = { x: 0, y: 1, z: 0 };
  const nBot: Vec3 = { x: 0, y: -1, z: 0 };
  const nPosX: Vec3 = { x: 1, y: 0, z: 0 };
  const nNegX: Vec3 = { x: -1, y: 0, z: 0 };
  const nPosZ: Vec3 = { x: 0, y: 0, z: 1 };
  const nNegZ: Vec3 = { x: 0, y: 0, z: -1 };
  // Top
  builder.pushQuad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, r, g, b, mat, nTop);
  // Bottom
  if (includeBottom) {
    builder.pushQuad(
      x0,
      y0,
      z0,
      x1,
      y0,
      z0,
      x1,
      y0,
      z1,
      x0,
      y0,
      z1,
      r * 0.72,
      g * 0.72,
      b * 0.72,
      mat,
      nBot,
    );
  }
  // +X
  builder.pushQuad(
    x1,
    y0,
    z0,
    x1,
    y1,
    z0,
    x1,
    y1,
    z1,
    x1,
    y0,
    z1,
    r * 0.9,
    g * 0.9,
    b * 0.9,
    mat,
    nPosX,
  );
  // -X
  builder.pushQuad(
    x0,
    y0,
    z1,
    x0,
    y1,
    z1,
    x0,
    y1,
    z0,
    x0,
    y0,
    z0,
    r * 0.88,
    g * 0.88,
    b * 0.88,
    mat,
    nNegX,
  );
  // +Z
  builder.pushQuad(
    x0,
    y0,
    z1,
    x1,
    y0,
    z1,
    x1,
    y1,
    z1,
    x0,
    y1,
    z1,
    r * 0.92,
    g * 0.92,
    b * 0.92,
    mat,
    nPosZ,
  );
  // -Z
  builder.pushQuad(
    x1,
    y0,
    z0,
    x0,
    y0,
    z0,
    x0,
    y1,
    z0,
    x1,
    y1,
    z0,
    r * 0.84,
    g * 0.84,
    b * 0.84,
    mat,
    nNegZ,
  );
}

/**
 * Emits a watertight sloped rectangular prism over local coordinates `t in [t0, t1]` along
 * `slopeDir` and `s in [s0, s1]` across the tile, with top and bottom heights as functions of `t`.
 */
function appendSlopedPrism(
  builder: FloatBuilder,
  cx: number,
  cz: number,
  adx: number,
  adz: number,
  cdx: number,
  cdz: number,
  t0: number,
  t1: number,
  s0: number,
  s1: number,
  topY0: number,
  topY1: number,
  botY0: number,
  botY1: number,
  r: number,
  g: number,
  b: number,
  mat: number,
  includeTop = true,
): void {
  const pt = (t: number, s: number, y: number): [number, number, number] => [
    cx + adx * (t - 0.5) + cdx * s,
    y,
    cz + adz * (t - 0.5) + cdz * s,
  ];
  const tl0 = pt(t0, s0, topY0);
  const tr0 = pt(t0, s1, topY0);
  const tr1 = pt(t1, s1, topY1);
  const tl1 = pt(t1, s0, topY1);

  const bl0 = pt(t0, s0, botY0);
  const br0 = pt(t0, s1, botY0);
  const br1 = pt(t1, s1, botY1);
  const bl1 = pt(t1, s0, botY1);

  const slopeDy = topY1 - topY0;
  const slopeLen = Math.max(1e-4, t1 - t0);
  const nLen = Math.hypot(slopeDy, slopeLen);
  const nTop: Vec3 = {
    x: (-adx * slopeDy) / nLen,
    y: slopeLen / nLen,
    z: (-adz * slopeDy) / nLen,
  };
  const nBot: Vec3 = { x: -nTop.x, y: -nTop.y, z: -nTop.z };
  const nLeft: Vec3 = { x: -cdx, y: 0, z: -cdz };
  const nRight: Vec3 = { x: cdx, y: 0, z: cdz };
  const nLow: Vec3 = { x: -adx, y: 0, z: -adz };
  const nHigh: Vec3 = { x: adx, y: 0, z: adz };

  if (includeTop) {
    builder.pushQuad(...tl0, ...tr0, ...tr1, ...tl1, r, g, b, mat, nTop);
  }
  // Underside soffit
  builder.pushQuad(...bl0, ...bl1, ...br1, ...br0, r * 0.72, g * 0.72, b * 0.72, mat, nBot);
  // Left lateral face (-across)
  builder.pushQuad(...bl0, ...tl0, ...tl1, ...bl1, r * 0.88, g * 0.88, b * 0.88, mat, nLeft);
  // Right lateral face (+across)
  builder.pushQuad(...br1, ...tr1, ...tr0, ...br0, r * 0.92, g * 0.92, b * 0.92, mat, nRight);
  // Low end face (-along)
  builder.pushQuad(...br0, ...tr0, ...tl0, ...bl0, r * 0.84, g * 0.84, b * 0.84, mat, nLow);
  // High end face (+along)
  builder.pushQuad(...bl1, ...tl1, ...tr1, ...br1, r * 0.86, g * 0.86, b * 0.86, mat, nHigh);
}

/** Emits 3D railing posts and bars/panels/ropes along a flat or sloped tile edge. */
function appendRailingEdge(
  builder: FloatBuilder,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  outNx: number,
  outNz: number,
  railing: PathRailing,
): void {
  const pal = railingPalette(railing);
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const segLen = Math.hypot(dx, dy, dz) || 1;
  // Unit vector perpendicular to the rail segment in the vertical plane
  const uUpX = (-dy * dx) / (segLen * segLen);
  const uUpY = (dx * dx + dz * dz) / (segLen * segLen);
  const uUpZ = (-dy * dz) / (segLen * segLen);
  const uLen = Math.hypot(uUpX, uUpY, uUpZ) || 1;
  const ux = uUpX / uLen;
  const uy = uUpY / uLen;
  const uz = uUpZ / uLen;

  if (pal.kind === 'stone') {
    // Sculpted solid stone parapet balustrade + projecting coping cap
    const midWall = RAIL_H * 0.42;
    const capH = RAIL_H * 0.91;
    builder.pushBeam(
      ax,
      ay + midWall,
      az,
      bx,
      by + midWall,
      bz,
      outNx,
      0,
      outNz,
      ux,
      uy,
      uz,
      0.032,
      RAIL_H * 0.42,
      pal.postRgb[0],
      pal.postRgb[1],
      pal.postRgb[2],
      pal.postMat,
    );
    builder.pushBeam(
      ax,
      ay + capH,
      az,
      bx,
      by + capH,
      bz,
      outNx,
      0,
      outNz,
      ux,
      uy,
      uz,
      0.042,
      RAIL_H * 0.11,
      pal.railRgb[0],
      pal.railRgb[1],
      pal.railRgb[2],
      pal.railMat,
    );
    return;
  }

  // 3 vertical posts along the edge
  const postHalf = 0.017;
  for (const frac of [0.08, 0.5, 0.92]) {
    const px = ax + dx * frac;
    const py = ay + dy * frac;
    const pz = az + dz * frac;
    builder.pushBeam(
      px,
      py - 0.01,
      pz,
      px,
      py + RAIL_H,
      pz,
      1,
      0,
      0,
      0,
      0,
      1,
      postHalf,
      postHalf,
      pal.postRgb[0],
      pal.postRgb[1],
      pal.postRgb[2],
      pal.postMat,
    );
  }

  if (pal.kind === 'glass') {
    // Sleek reflective glass balustrade panel + metallic top handrail
    const panelMid = RAIL_H * 0.47;
    builder.pushBeam(
      ax,
      ay + panelMid,
      az,
      bx,
      by + panelMid,
      bz,
      outNx,
      0,
      outNz,
      ux,
      uy,
      uz,
      0.008,
      RAIL_H * 0.34,
      pal.railRgb[0],
      pal.railRgb[1],
      pal.railRgb[2],
      pal.railMat,
    );
    builder.pushBeam(
      ax,
      ay + RAIL_H * 0.93,
      az,
      bx,
      by + RAIL_H * 0.93,
      bz,
      outNx,
      0,
      outNz,
      ux,
      uy,
      uz,
      0.016,
      0.014,
      pal.postRgb[0] * 1.15,
      pal.postRgb[1] * 1.15,
      pal.postRgb[2] * 1.15,
      pal.postMat,
    );
  } else if (pal.kind === 'rope') {
    // Braided rope sagging gently between posts
    const knots = [
      [0.0, 0.82],
      [0.25, 0.64],
      [0.5, 0.82],
      [0.75, 0.64],
      [1.0, 0.82],
    ] as const;
    for (let k = 0; k < knots.length - 1; k++) {
      const [u0, h0] = knots[k]!;
      const [u1, h1] = knots[k + 1]!;
      builder.pushBeam(
        ax + dx * u0,
        ay + dy * u0 + RAIL_H * h0,
        az + dz * u0,
        ax + dx * u1,
        ay + dy * u1 + RAIL_H * h1,
        az + dz * u1,
        outNx,
        0,
        outNz,
        0,
        1,
        0,
        0.013,
        0.013,
        pal.railRgb[0],
        pal.railRgb[1],
        pal.railRgb[2],
        pal.railMat,
      );
    }
  } else {
    const heights = pal.kind === 'bars3' ? [0.3, 0.6, 0.9] : [0.46, 0.88];
    const barThick = pal.kind === 'bars3' ? 0.011 : 0.014;
    for (const hFrac of heights) {
      builder.pushBeam(
        ax,
        ay + RAIL_H * hFrac,
        az,
        bx,
        by + RAIL_H * hFrac,
        bz,
        outNx,
        0,
        outNz,
        ux,
        uy,
        uz,
        barThick,
        barThick,
        pal.railRgb[0],
        pal.railRgb[1],
        pal.railRgb[2],
        pal.railMat,
      );
    }
  }
}

function appendPathsGeometry(
  builder: FloatBuilder,
  map: MapData,
  getHex: (hex: string) => [number, number, number],
): void {
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? Math.floor(paths.length / 6) : 0);
  if (pathCount === 0) return;

  // Fast spatial lookup for flat paths at (x, y, baseLevel) so 2x2+ plazas merge seamlessly
  // while L-turns and T-junctions get crisp inner-corner curb blocks!
  const flatLookup = new Set<number>();
  const mapW = map.width;
  const mapH = map.height;
  const flatKey = (x: number, y: number, lvl: number) => (lvl * mapH + y) * mapW + x;
  for (let i = 0; i < pathCount; i++) {
    const o = i * 6;
    if ((paths![o + 3]! & PathFlag.Sloped) === 0) {
      flatLookup.add(flatKey(paths![o]!, paths![o + 1]!, paths![o + 2]!));
    }
  }

  const upN: Vec3 = { x: 0, y: 1, z: 0 };
  const downN: Vec3 = { x: 0, y: -1, z: 0 };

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
    const kerb = pathKerbStyle(surface.key, surface.pattern);
    const railingRaw = pathRailingAppearance(style);

    const edges = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
    const baseTopY = baseLevel * LEVEL_TO_Y + PATH_DECK_LIFT;
    const baseBotY = baseTopY - PATH_SLAB_THICKNESS;

    // Ground clearance at tile center to detect elevated bridges
    const centerGroundY = terrainHeightAt3D(map, px + 0.5, py + 0.5);
    const midDeckBaseY = (baseLevel + (sloped ? 0.5 : 0)) * LEVEL_TO_Y;
    const bridgeDrop = midDeckBaseY - centerGroundY;
    const isElevated = bridgeDrop > 0.14;

    const hasRailing = isQueue || railingRaw !== PathRailing.Default || isElevated;
    const effectiveRailing: PathRailing =
      !isQueue && railingRaw === PathRailing.Default && isElevated
        ? kerb.supportFamily === 'timber'
          ? PathRailing.Timber
          : kerb.supportFamily === 'masonry'
            ? PathRailing.Stone
            : PathRailing.Iron
        : railingRaw;

    if (!sloped) {
      // ----------------------------------------------------------------------
      // 1. Flat Path Deck Slab (full tile [px, px+1] x [py, py+1] -> zero gaps!)
      // ----------------------------------------------------------------------
      builder.pushQuad(
        px,
        baseTopY,
        py,
        px,
        baseTopY,
        py + 1,
        px + 1,
        baseTopY,
        py + 1,
        px + 1,
        baseTopY,
        py,
        rgb[0],
        rgb[1],
        rgb[2],
        PovMaterial.Path,
        upN,
      );

      // Solid underside soffit on elevated bridges
      if (isElevated) {
        builder.pushQuad(
          px,
          baseBotY,
          py,
          px + 1,
          baseBotY,
          py,
          px + 1,
          baseBotY,
          py + 1,
          px,
          baseBotY,
          py + 1,
          kerb.rgb[0] * 0.72,
          kerb.rgb[1] * 0.72,
          kerb.rgb[2] * 0.72,
          kerb.mat,
          downN,
        );
      }

      const closed0 = (edges & (1 << 0)) === 0; // +x
      const closed1 = (edges & (1 << 1)) === 0; // +z
      const closed2 = (edges & (1 << 2)) === 0; // -x
      const closed3 = (edges & (1 << 3)) === 0; // -z

      const curbTopY = baseTopY + KERB_H;
      const curbBotY = isElevated ? baseBotY : baseLevel * LEVEL_TO_Y - 0.035;

      // Raised 3D curbs along all unconnected sides (trimmed cleanly at outer corners -> zero Z-fight)
      const zTrim0 = py + (closed3 ? KERB_W : 0);
      const zTrim1 = py + 1 - (closed1 ? KERB_W : 0);
      if (closed0) {
        appendAxisBox(
          builder,
          px + 1 - KERB_W,
          curbBotY,
          zTrim0,
          px + 1,
          curbTopY,
          zTrim1,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          isElevated,
        );
      }
      if (closed2) {
        appendAxisBox(
          builder,
          px,
          curbBotY,
          zTrim0,
          px + KERB_W,
          curbTopY,
          zTrim1,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          isElevated,
        );
      }
      if (closed1) {
        appendAxisBox(
          builder,
          px,
          curbBotY,
          py + 1 - KERB_W,
          px + 1,
          curbTopY,
          py + 1,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          isElevated,
        );
      }
      if (closed3) {
        appendAxisBox(
          builder,
          px,
          curbBotY,
          py,
          px + 1,
          curbTopY,
          py + KERB_W,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          isElevated,
        );
      }

      // Inner corner curb blocks on L-turns and T-junctions (omitted on seamless 2x2+ plazas!)
      const cornerPairs: ReadonlyArray<readonly [number, number, number, number]> = [
        [0, 1, px + 1 - KERB_W, py + 1 - KERB_W],
        [1, 2, px, py + 1 - KERB_W],
        [2, 3, px, py],
        [3, 0, px + 1 - KERB_W, py],
      ];
      for (const [dA, dB, cx0, cz0] of cornerPairs) {
        if ((edges & (1 << dA)) === 0 || (edges & (1 << dB)) === 0) continue;
        const diagX = px + DIR_DX[dA]! + DIR_DX[dB]!;
        const diagY = py + DIR_DY[dA]! + DIR_DY[dB]!;
        if (
          diagX >= 0 &&
          diagY >= 0 &&
          diagX < mapW &&
          diagY < mapH &&
          flatLookup.has(flatKey(diagX, diagY, baseLevel))
        ) {
          continue; // Continuous wide plaza!
        }
        appendAxisBox(
          builder,
          cx0,
          curbBotY,
          cz0,
          cx0 + KERB_W,
          curbTopY,
          cz0 + KERB_W,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          isElevated,
        );
        if (hasRailing) {
          const pal = railingPalette(effectiveRailing);
          builder.pushBeam(
            cx0 + KERB_W * 0.5,
            curbTopY - 0.01,
            cz0 + KERB_W * 0.5,
            cx0 + KERB_W * 0.5,
            curbTopY + RAIL_H,
            cz0 + KERB_W * 0.5,
            1,
            0,
            0,
            0,
            0,
            1,
            0.017,
            0.017,
            pal.postRgb[0],
            pal.postRgb[1],
            pal.postRgb[2],
            pal.postMat,
          );
        }
      }

      // 3D Railings & Posts along all unconnected edges (queues, custom railings, elevated bridges)
      if (hasRailing) {
        const halfInset = 0.5 - KERB_W * 0.5;
        const railTrim = KERB_W * 0.5;
        const cx = px + 0.5;
        const cz = py + 0.5;
        if (closed0) {
          const zA = py + (closed3 ? railTrim : 0);
          const zB = py + 1 - (closed1 ? railTrim : 0);
          appendRailingEdge(
            builder,
            cx + halfInset,
            curbTopY,
            zA,
            cx + halfInset,
            curbTopY,
            zB,
            1,
            0,
            effectiveRailing,
          );
        }
        if (closed2) {
          const zA = py + 1 - (closed1 ? railTrim : 0);
          const zB = py + (closed3 ? railTrim : 0);
          appendRailingEdge(
            builder,
            cx - halfInset,
            curbTopY,
            zA,
            cx - halfInset,
            curbTopY,
            zB,
            -1,
            0,
            effectiveRailing,
          );
        }
        if (closed1) {
          const xA = px + 1 - (closed0 ? railTrim : 0);
          const xB = px + (closed2 ? railTrim : 0);
          appendRailingEdge(
            builder,
            xA,
            curbTopY,
            cz + halfInset,
            xB,
            curbTopY,
            cz + halfInset,
            0,
            1,
            effectiveRailing,
          );
        }
        if (closed3) {
          const xA = px + (closed2 ? railTrim : 0);
          const xB = px + 1 - (closed0 ? railTrim : 0);
          appendRailingEdge(
            builder,
            xA,
            curbTopY,
            cz - halfInset,
            xB,
            curbTopY,
            cz - halfInset,
            0,
            -1,
            effectiveRailing,
          );
        }
      }
    } else {
      // ----------------------------------------------------------------------
      // 2. Sloped Path / 3D Stairway (all 4 slopeDir: 0=+x, 1=+z, 2=-x, 3=-z)
      // ----------------------------------------------------------------------
      const adx = DIR_DX[slopeDir]!;
      const adz = DIR_DY[slopeDir]!;
      const cdx = -adz;
      const cdz = adx;
      const cx = px + 0.5;
      const cz = py + 0.5;
      const rise = LEVEL_TO_Y;
      const smoothRamp = surface.pattern === 'road' || surface.pattern === 'gravel';

      // Solid sloped structural slab (underside soffit + fascia + smooth surface for dirt/road)
      appendSlopedPrism(
        builder,
        cx,
        cz,
        adx,
        adz,
        cdx,
        cdz,
        0,
        1,
        -0.5 + KERB_W,
        0.5 - KERB_W,
        baseTopY,
        baseTopY + rise,
        baseBotY,
        baseBotY + rise,
        smoothRamp ? rgb[0] : kerb.rgb[0] * 0.85,
        smoothRamp ? rgb[1] : kerb.rgb[1] * 0.85,
        smoothRamp ? rgb[2] : kerb.rgb[2] * 0.85,
        smoothRamp ? PovMaterial.Path : kerb.mat,
        smoothRamp,
      );

      // Crisp 3D stair treads (4 steps per tile) tucked cleanly between the sloped side stringers!
      if (!smoothRamp) {
        const steps = 4;
        const sMin = -0.5 + KERB_W;
        const sMax = 0.5 - KERB_W;
        const nRiser: Vec3 = { x: -adx, y: 0, z: -adz };
        const wXZ = (t: number, s: number): [number, number] => [
          cx + adx * (t - 0.5) + cdx * s,
          cz + adz * (t - 0.5) + cdz * s,
        ];
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const yLow = baseTopY + t0 * rise;
          const yHigh = baseTopY + t1 * rise;
          const [x00, z00] = wXZ(t0, sMin);
          const [x01, z01] = wXZ(t0, sMax);
          const [x11, z11] = wXZ(t1, sMax);
          const [x10, z10] = wXZ(t1, sMin);

          // Horizontal sunlit stair tread
          builder.pushQuad(
            x00,
            yHigh,
            z00,
            x01,
            yHigh,
            z01,
            x11,
            yHigh,
            z11,
            x10,
            yHigh,
            z10,
            Math.min(1, rgb[0] * 1.03),
            Math.min(1, rgb[1] * 1.03),
            Math.min(1, rgb[2] * 1.03),
            PovMaterial.Path,
            upN,
          );
          // Vertical shaded stair riser facing down-slope
          builder.pushQuad(
            x00,
            yLow,
            z00,
            x00,
            yHigh,
            z00,
            x01,
            yHigh,
            z01,
            x01,
            yLow,
            z01,
            rgb[0] * 0.74,
            rgb[1] * 0.74,
            rgb[2] * 0.74,
            kerb.mat,
            nRiser,
          );
        }
      }

      // Twin sloped lateral curb stringers framing the ramp / stair treads
      const stringerExtra = smoothRamp ? KERB_H : KERB_H + 0.025;
      for (const side of [-1, 1] as const) {
        const s0 = side < 0 ? -0.5 : 0.5 - KERB_W;
        const s1 = side < 0 ? -0.5 + KERB_W : 0.5;
        appendSlopedPrism(
          builder,
          cx,
          cz,
          adx,
          adz,
          cdx,
          cdz,
          0,
          1,
          s0,
          s1,
          baseTopY + stringerExtra,
          baseTopY + rise + stringerExtra,
          baseBotY,
          baseBotY + rise,
          kerb.rgb[0],
          kerb.rgb[1],
          kerb.rgb[2],
          kerb.mat,
          true,
        );
      }

      // Sloped 3D handrails along both lateral stringers
      if (hasRailing) {
        const halfInset = 0.5 - KERB_W * 0.5;
        for (const side of [-1, 1] as const) {
          const ax = cx - adx * 0.5 + cdx * (side * halfInset);
          const az = cz - adz * 0.5 + cdz * (side * halfInset);
          const bx = cx + adx * 0.5 + cdx * (side * halfInset);
          const bz = cz + adz * 0.5 + cdz * (side * halfInset);
          appendRailingEdge(
            builder,
            ax,
            baseTopY + stringerExtra,
            az,
            bx,
            baseTopY + rise + stringerExtra,
            bz,
            cdx * side,
            cdz * side,
            effectiveRailing,
          );
        }
      }
    }

    // ------------------------------------------------------------------------
    // 3. Architectural Elevated Bridge Supports (4 corner piers + footings + crossbeams)
    // ------------------------------------------------------------------------
    if (isElevated) {
      const suppMat =
        kerb.supportFamily === 'timber'
          ? PovMaterial.WoodTrack
          : kerb.supportFamily === 'masonry'
            ? PovMaterial.Masonry
            : PovMaterial.SteelTrack;
      const suppRgb: [number, number, number] =
        kerb.supportFamily === 'timber'
          ? [0.46, 0.31, 0.19]
          : kerb.supportFamily === 'masonry'
            ? [0.64, 0.62, 0.58]
            : [0.44, 0.48, 0.54];
      const postR =
        kerb.supportFamily === 'masonry' ? 0.058 : kerb.supportFamily === 'timber' ? 0.046 : 0.04;
      const postOff = 0.36;

      const cornerBotY = (lx: number, lz: number): number => {
        if (!sloped) return baseBotY + 0.01;
        const frac = slopeDir === 0 ? lx : slopeDir === 1 ? lz : slopeDir === 2 ? 1 - lx : 1 - lz;
        return baseBotY + frac * LEVEL_TO_Y + 0.01;
      };

      const pierCoords: ReadonlyArray<readonly [number, number]> = [
        [0.5 - postOff, 0.5 - postOff],
        [0.5 + postOff, 0.5 - postOff],
        [0.5 + postOff, 0.5 + postOff],
        [0.5 - postOff, 0.5 + postOff],
      ];

      const topYs: number[] = [];
      const botYs: number[] = [];
      for (const [lx, lz] of pierCoords) {
        const wx = px + lx;
        const wz = py + lz;
        const gY = terrainHeightAt3D(map, wx, wz);
        const topY = cornerBotY(lx, lz);
        topYs.push(topY);
        botYs.push(gY);
        if (topY - gY > 0.08) {
          // Vertical pier leg seated below ground
          builder.pushBeam(
            wx,
            gY - 0.08,
            wz,
            wx,
            topY,
            wz,
            1,
            0,
            0,
            0,
            0,
            1,
            postR,
            postR,
            suppRgb[0],
            suppRgb[1],
            suppRgb[2],
            suppMat,
          );
          // Dressed stone/concrete footing pad
          appendAxisBox(
            builder,
            wx - postR * 1.45,
            gY - 0.04,
            wz - postR * 1.45,
            wx + postR * 1.45,
            gY + 0.045,
            wz + postR * 1.45,
            0.58,
            0.58,
            0.56,
            PovMaterial.Masonry,
            false,
          );
        }
      }

      // Upper header crossbeams directly under the bridge deck soffit connecting corner piers
      const headerPairs: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ];
      for (const [ia, ib] of headerPairs) {
        const [alx, alz] = pierCoords[ia]!;
        const [blx, blz] = pierCoords[ib]!;
        const ay = topYs[ia]! - 0.032;
        const by = topYs[ib]! - 0.032;
        if (ay > botYs[ia]! + 0.08 && by > botYs[ib]! + 0.08) {
          const hdx = blx - alx;
          const hdz = blz - alz;
          const hLen = Math.hypot(hdx, hdz) || 1;
          builder.pushBeam(
            px + alx,
            ay,
            py + alz,
            px + blx,
            by,
            py + blz,
            -hdz / hLen,
            0,
            hdx / hLen,
            0,
            1,
            0,
            postR * 0.72,
            0.036,
            suppRgb[0] * 0.92,
            suppRgb[1] * 0.92,
            suppRgb[2] * 0.92,
            suppMat,
          );
        }
      }

      // Mid-height horizontal tie ledger on tall viaduct bridges (drop > 0.55)
      if (bridgeDrop > 0.55) {
        for (const [ia, ib] of headerPairs) {
          const [alx, alz] = pierCoords[ia]!;
          const [blx, blz] = pierCoords[ib]!;
          const myA = (topYs[ia]! + botYs[ia]!) * 0.5;
          const myB = (topYs[ib]! + botYs[ib]!) * 0.5;
          const hdx = blx - alx;
          const hdz = blz - alz;
          const hLen = Math.hypot(hdx, hdz) || 1;
          builder.pushBeam(
            px + alx,
            myA,
            py + alz,
            px + blx,
            myB,
            py + blz,
            -hdz / hLen,
            0,
            hdx / hLen,
            0,
            1,
            0,
            postR * 0.55,
            0.022,
            suppRgb[0] * 0.85,
            suppRgb[1] * 0.85,
            suppRgb[2] * 0.85,
            suppMat,
          );
        }
      }
    }
  }
}

/**
 * Builds ONLY the static 3D heightfield terrain, cliff walls, distant horizon ground skirt,
 * and optional fallback zoo barriers (rendered with polygon offset behind footpaths).
 */
export function buildTerrainMesh(map: MapData, includeFallbackBarriers = true): LitMeshData {
  const builder = new FloatBuilder(map.width * map.height * 64);
  const materialColorCache = new Map<string, [number, number, number]>();
  const getHex = (hex: string): [number, number, number] => {
    let rgb = materialColorCache.get(hex);
    if (!rgb) {
      rgb = hexToRgb(hex);
      materialColorCache.set(hex, rgb);
    }
    return rgb;
  };
  appendTerrainGeometry(builder, map, includeFallbackBarriers, getHex);
  return builder.finish();
}

/**
 * Builds the 3D footpath, plaza, queue, stairway/ramp, curb, railing, and elevated bridge
 * geometry from `MapData`.
 */
export function buildPathsMesh(map: MapData): LitMeshData {
  const pathCount = map.pathCount ?? 0;
  if (pathCount <= 0 || !map.pathElements) {
    return { vertices: new Float32Array(0), vertexCount: 0 };
  }
  const builder = new FloatBuilder(Math.max(1024, pathCount * 240));
  const materialColorCache = new Map<string, [number, number, number]>();
  const getHex = (hex: string): [number, number, number] => {
    let rgb = materialColorCache.get(hex);
    if (!rgb) {
      rgb = hexToRgb(hex);
      materialColorCache.set(hex, rgb);
    }
    return rgb;
  };
  appendPathsGeometry(builder, map, getHex);
  return builder.finish();
}

/**
 * Builds the combined static 3D heightfield terrain, cliff walls, distant horizon ground skirt,
 * and 3D footpath decks + curbs + stairs + railings + bridge supports from `MapData`.
 */
export function buildTerrainAndPathsMesh(
  map: MapData,
  includeFallbackBarriers = true,
): LitMeshData {
  const builder = new FloatBuilder(map.width * map.height * 70 + (map.pathCount ?? 0) * 240);
  const materialColorCache = new Map<string, [number, number, number]>();
  const getHex = (hex: string): [number, number, number] => {
    let rgb = materialColorCache.get(hex);
    if (!rgb) {
      rgb = hexToRgb(hex);
      materialColorCache.set(hex, rgb);
    }
    return rgb;
  };
  appendTerrainGeometry(builder, map, includeFallbackBarriers, getHex);
  appendPathsGeometry(builder, map, getHex);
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
export function defaultTrackColors(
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
    let lastCatwalkPostArc = -1;
    let lastChainToothArc = -1;
    let lastStationPostArc = -1;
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

      const arc = spline.s[i]!;
      const fx = spline.forward[a]!;
      const fy = spline.forward[a + 1]!;
      const fz = spline.forward[a + 2]!;

      // Chain lift / Cable lift center drive trough, dog teeth & stepped safety catwalk with stanchions
      if (segMode === PieceMode.ChainLift || segMode === PieceMode.CableLift) {
        // Dark metallic recessed chain trough + raised side flange guards
        sweep(0, -0.018, 0.032, 0.012, 0.22, 0.24, 0.28, PovMaterial.SteelTrack);
        sweep(-0.028, -0.005, 0.007, 0.01, 0.44, 0.47, 0.52, PovMaterial.SteelTrack);
        sweep(0.028, -0.005, 0.007, 0.01, 0.44, 0.47, 0.52, PovMaterial.SteelTrack);
        // Repeating metallic chain links / anti-rollback teeth along the lift center trough
        if (arc - lastChainToothArc >= 0.14) {
          lastChainToothArc = arc;
          builder.pushBeam(
            ax - rnx * 0.02 + unx * -0.002,
            ay - rny * 0.02 + uny * -0.002,
            az - rnz * 0.02 + unz * -0.002,
            ax + rnx * 0.02 + unx * -0.002,
            ay + rny * 0.02 + uny * -0.002,
            az + rnz * 0.02 + unz * -0.002,
            fx,
            fy,
            fz,
            unx,
            uny,
            unz,
            0.014,
            0.009,
            0.56,
            0.59,
            0.64,
            PovMaterial.SteelTrack,
          );
        }

        // Side evacuation catwalk stairs, vertical handrail stanchions, mid-rail & top handrail!
        if (!isSuspended) {
          const cwSide = 0.255;
          const cwMat = isWood ? PovMaterial.WoodTrack : PovMaterial.SteelTrack;
          const cwR = isWood ? 0.62 : 0.46;
          const cwG = isWood ? 0.46 : 0.49;
          const cwB = isWood ? 0.3 : 0.54;
          const hrR = isWood ? 0.68 : 0.78;
          const hrG = isWood ? 0.52 : 0.81;
          const hrB = isWood ? 0.35 : 0.85;
          // Catwalk deck stringer
          sweep(cwSide, -0.032, 0.072, 0.011, cwR, cwG, cwB, cwMat);
          // Top handrail + mid safety rail
          sweep(cwSide + 0.064, 0.148, 0.01, 0.01, hrR, hrG, hrB, cwMat);
          sweep(cwSide + 0.064, 0.062, 0.007, 0.007, hrR * 0.88, hrG * 0.88, hrB * 0.88, cwMat);

          // Vertical handrail stanchion posts + stepped stair treads every 0.42 tile units
          if (arc - lastCatwalkPostArc >= 0.42) {
            lastCatwalkPostArc = arc;
            // Vertical stanchion post anchoring handrail firmly to catwalk deck
            const px = ax + rnx * (cwSide + 0.064);
            const py = ay + rny * (cwSide + 0.064);
            const pz = az + rnz * (cwSide + 0.064);
            builder.pushBeam(
              px + unx * -0.03,
              py + uny * -0.03,
              pz + unz * -0.03,
              px + unx * 0.15,
              py + uny * 0.15,
              pz + unz * 0.15,
              fx,
              fy,
              fz,
              rnx,
              rny,
              rnz,
              0.009,
              0.009,
              hrR * 0.86,
              hrG * 0.86,
              hrB * 0.86,
              cwMat,
            );
            // Crisp catwalk step cleat across deck width
            builder.pushBeam(
              ax + rnx * (cwSide - 0.065) + unx * -0.016,
              ay + rny * (cwSide - 0.065) + uny * -0.016,
              az + rnz * (cwSide - 0.065) + unz * -0.016,
              ax + rnx * (cwSide + 0.065) + unx * -0.016,
              ay + rny * (cwSide + 0.065) + uny * -0.016,
              az + rnz * (cwSide + 0.065) + unz * -0.016,
              fx,
              fy,
              fz,
              unx,
              uny,
              unz,
              0.018,
              0.008,
              cwR * 0.78,
              cwG * 0.78,
              cwB * 0.78,
              cwMat,
            );
          }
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

      // Upgraded Station boarding platforms: textured timber/brick decks, yellow safety borders,
      // outer railings, boarding air-gates, brick trackbed & open-air station canopy roof!
      if ((segFlags & PieceFlag.Station) !== 0 && !isSuspended) {
        if (isRoad) {
          for (const side of [-1, 1]) {
            sweep(side * 0.44, -0.004, 0.055, 0.018, 0.68, 0.56, 0.42, PovMaterial.WoodTrack);
          }
        } else {
          // Dressed brick/gravel trackbed slab between platforms (strictly above groundY & water)
          if (!isWater) {
            sweep(0, -0.054, 0.24, 0.012, 0.64, 0.36, 0.28, PovMaterial.Masonry);
          }
          for (const side of [-1, 1]) {
            // Main timber/masonry boarding deck platform
            sweep(side * 0.38, -0.036, 0.165, 0.028, 0.64, 0.5, 0.35, PovMaterial.WoodTrack);
            // Crisp painted yellow/cream safety warning strip along trackside platform edge
            sweep(side * 0.228, -0.006, 0.016, 0.006, 0.94, 0.78, 0.22, PovMaterial.Paint);
            // Outer platform safety fence rails (top & mid bars)
            sweep(side * 0.535, 0.145, 0.011, 0.011, 0.88, 0.86, 0.82, PovMaterial.WoodTrack);
            sweep(side * 0.535, 0.072, 0.009, 0.009, 0.78, 0.74, 0.68, PovMaterial.WoodTrack);
            // Sloped open-air station canopy roof eaves (generous headroom above eye height!)
            const roofCol: [number, number, number] = isWood
              ? [0.46, 0.26, 0.16]
              : [0.24, 0.34, 0.48];
            sweep(
              side * 0.32,
              0.66,
              0.3,
              0.018,
              roofCol[0],
              roofCol[1],
              roofCol[2],
              isWood ? PovMaterial.WoodTrack : PovMaterial.Paint,
            );
            // Roof fascia trim beam along outer eaves
            sweep(side * 0.58, 0.635, 0.022, 0.028, 0.88, 0.84, 0.74, PovMaterial.WoodTrack);
          }
          // Central peaked canopy ridge beam
          sweep(0, 0.705, 0.055, 0.028, 0.86, 0.82, 0.72, PovMaterial.WoodTrack);

          // Periodic station canopy columns, air-gate posts & overhead rafters (plus clean end-frame at station exit)
          const isStationEnd =
            i + 1 >= n - 1 || (spline.pieceFlags[i + 1]! & PieceFlag.Station) === 0;
          const emitStationFrame = (cx: number, cy: number, cz: number): void => {
            for (const side of [-1, 1]) {
              const px = cx + rnx * (side * 0.535);
              const py = cy + rny * (side * 0.535);
              const pz = cz + rnz * (side * 0.535);
              // Vertical canopy pillar from platform deck up to roof eaves
              builder.pushBeam(
                px + unx * -0.01,
                py + uny * -0.01,
                pz + unz * -0.01,
                px + unx * 0.64,
                py + uny * 0.64,
                pz + unz * 0.64,
                fx,
                fy,
                fz,
                rnx,
                rny,
                rnz,
                0.022,
                0.022,
                0.44,
                0.3,
                0.19,
                PovMaterial.WoodTrack,
              );
              // Boarding air-gate stanchion near trackside safety line
              const gx = cx + rnx * (side * 0.27);
              const gy = cy + rny * (side * 0.27);
              const gz = cz + rnz * (side * 0.27);
              builder.pushBeam(
                gx + unx * -0.01,
                gy + uny * -0.01,
                gz + unz * -0.01,
                gx + unx * 0.135,
                gy + uny * 0.135,
                gz + unz * 0.135,
                fx,
                fy,
                fz,
                rnx,
                rny,
                rnz,
                0.012,
                0.012,
                0.76,
                0.24,
                0.22,
                PovMaterial.SteelTrack,
              );
            }
            // Overhead station tie rafter spanning across both columns
            builder.pushBeam(
              cx - rnx * 0.54 + unx * 0.625,
              cy - rny * 0.54 + uny * 0.625,
              cz - rnz * 0.54 + unz * 0.625,
              cx + rnx * 0.54 + unx * 0.625,
              cy + rny * 0.54 + uny * 0.625,
              cz + rnz * 0.54 + unz * 0.625,
              fx,
              fy,
              fz,
              unx,
              uny,
              unz,
              0.02,
              0.022,
              0.42,
              0.28,
              0.18,
              PovMaterial.WoodTrack,
            );
          };
          if (arc - lastStationPostArc >= 1.15) {
            lastStationPostArc = arc;
            emitStationFrame(ax, ay, az);
          }
          if (isStationEnd && arc - lastStationPostArc > 0.22) {
            lastStationPostArc = arc;
            emitStationFrame(bx, by, bz);
          }
        }
      }

      // Crossties connecting spine & twin running rails
      if (!isWater && !isSingleRail && !isRoad && arc - lastTieArc >= tieSpacing) {
        lastTieArc = arc;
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
          spine[0] * 0.88,
          spine[1] * 0.88,
          spine[2] * 0.88,
          railMat,
        );
      }

      // Ground supports (tubular steel columns or wooden double-X cross-braced lattice bents + footings)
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
              // Iconic wooden coaster A-frame / twin-post lattice truss bent with double-X bracing & footings!
              const spreadTop = 0.2;
              const spreadBot = Math.min(0.45, spreadTop + drop * 0.06);
              // Horizontal right vector projected onto XZ plane so bents stand plumb
              const hrLen = Math.hypot(rnx, rnz) || 1;
              const hrx = rnx / hrLen;
              const hrz = rnz / hrLen;
              const postR = 0.027;
              // Twin vertical/battered timber legs + concrete footing piers at base
              for (const side of [-1, 1] as const) {
                const bx0 = ax + hrx * spreadBot * side;
                const bz0 = az + hrz * spreadBot * side;
                const bx1 = ax + hrx * spreadTop * side;
                const bz1 = az + hrz * spreadTop * side;
                const legGroundY = terrainHeightAt3D(map, bx0, bz0);
                builder.pushBeam(
                  bx0,
                  legGroundY - 0.06,
                  bz0,
                  bx1,
                  topY,
                  bz1,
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
                // Concrete pier footing anchoring each timber bent leg firmly to the ground
                builder.pushOrientedBox(
                  { x: bx0, y: legGroundY + 0.022, z: bz0 },
                  { x: 1, y: 0, z: 0 },
                  { x: 0, y: 1, z: 0 },
                  { x: 0, y: 0, z: 1 },
                  0.064,
                  0.038,
                  0.064,
                  0.66,
                  0.65,
                  0.61,
                  PovMaterial.Masonry,
                );
              }
              // Horizontal ledger beams & double-X cross-bracing bays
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
                // Double X-bracing diagonals (`/` and `\`)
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
                  0.012,
                  0.012,
                  support[0] * 0.85,
                  support[1] * 0.85,
                  support[2] * 0.85,
                  PovMaterial.WoodTrack,
                );
                builder.pushBeam(
                  ax + hrx * sp0,
                  y0,
                  az + hrz * sp0,
                  ax - hrx * sp1,
                  y1,
                  az - hrz * sp1,
                  0,
                  1,
                  0,
                  -hrz,
                  0,
                  hrx,
                  0.012,
                  0.012,
                  support[0] * 0.82,
                  support[1] * 0.82,
                  support[2] * 0.82,
                  PovMaterial.WoodTrack,
                );
              }
            } else {
              // Sleek tubular steel support column + NL2/RCT3 two-step concrete footing & baseplate!
              const colX = isSuspended ? ax + rnx * 0.36 : ax;
              const colZ = isSuspended ? az + rnz * 0.36 : az;
              const colGroundY = terrainHeightAt3D(map, colX, colZ);
              const colRadius = 0.044;
              builder.pushBeam(
                colX,
                colGroundY - 0.06,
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
              // Top gusset flange collar where steel column meets coaster track spine
              if (!isWater) {
                builder.pushOrientedBox(
                  { x: colX, y: topY - 0.018, z: colZ },
                  { x: 1, y: 0, z: 0 },
                  { x: 0, y: 1, z: 0 },
                  { x: 0, y: 0, z: 1 },
                  0.064,
                  0.022,
                  0.064,
                  support[0] * 0.82,
                  support[1] * 0.82,
                  support[2] * 0.82,
                  PovMaterial.SteelTrack,
                );
              }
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
              // Two-step chamfered concrete footing plinth + bolted dark steel anchor plate
              builder.pushOrientedBox(
                { x: colX, y: colGroundY + 0.018, z: colZ },
                { x: 1, y: 0, z: 0 },
                { x: 0, y: 1, z: 0 },
                { x: 0, y: 0, z: 1 },
                0.125,
                0.032,
                0.125,
                0.68,
                0.67,
                0.63,
                PovMaterial.Masonry,
              );
              builder.pushOrientedBox(
                { x: colX, y: colGroundY + 0.058, z: colZ },
                { x: 1, y: 0, z: 0 },
                { x: 0, y: 1, z: 0 },
                { x: 0, y: 0, z: 1 },
                0.088,
                0.026,
                0.088,
                0.76,
                0.75,
                0.71,
                PovMaterial.Masonry,
              );
              builder.pushOrientedBox(
                { x: colX, y: colGroundY + 0.088, z: colZ },
                { x: 1, y: 0, z: 0 },
                { x: 0, y: 1, z: 0 },
                { x: 0, y: 0, z: 1 },
                0.066,
                0.01,
                0.066,
                0.32,
                0.35,
                0.4,
                PovMaterial.SteelTrack,
              );
            }
          }
        }
      }
    }
  }

  return builder.finish();
}

export type PovCarArchetype =
  | 'wood'
  | 'steel-otsr'
  | 'steel-lap'
  | 'mine'
  | 'water-log'
  | 'water-raft'
  | 'water-boat'
  | 'inverted'
  | 'kart'
  | 'bobsled'
  | 'transport';

/** Classifies a tracked ride into its sculpted 3D POV car & cockpit archetype. */
export function povCarArchetype(rideType: RideType, style: PovTrackStyle): PovCarArchetype {
  if (style === 'suspended') return 'inverted';
  if (rideType === RideType.LogFlume) return 'water-log';
  if (
    rideType === RideType.RiverRapids ||
    rideType === RideType.MeadowRafts ||
    rideType === RideType.SpiralCreekDinghies
  ) {
    return 'water-raft';
  }
  if (style === 'water') return 'water-boat';
  if (rideType === RideType.QuarryRunner || rideType === RideType.QuarryTrucks) return 'mine';
  if (
    style === 'road' ||
    rideType === RideType.GoKarts ||
    rideType === RideType.OrchardMotorTrail
  ) {
    return 'kart';
  }
  if (style === 'trough' || rideType === RideType.AlpineSled) return 'bobsled';
  if (style === 'transport') return 'transport';
  if (style === 'wood') return 'wood';
  const def = RIDE_CATALOG[rideType];
  if (def?.trackRules?.inversions) return 'steel-otsr';
  return 'steel-lap';
}

type Rgb3 = readonly [number, number, number];

interface LocalLoftVertex {
  f: number;
  r: number;
  u: number;
  col: Rgb3;
}

function scaleRgb(c: Rgb3, mul: number): Rgb3 {
  return [
    Math.min(1, Math.max(0, c[0] * mul)),
    Math.min(1, Math.max(0, c[1] * mul)),
    Math.min(1, Math.max(0, c[2] * mul)),
  ];
}

function mixRgb(a: Rgb3, b: Rgb3, t: number): Rgb3 {
  const it = 1 - t;
  return [a[0] * it + b[0] * t, a[1] * it + b[1] * t, a[2] * it + b[2] * t];
}

function carAccentColor(primary: Rgb3): Rgb3 {
  const lum = 0.299 * primary[0] + 0.587 * primary[1] + 0.114 * primary[2];
  // Bright yellow/gold/cream trains pair with sleek obsidian-slate trim; rich/dark trains get warm ivory-champagne
  return lum > 0.64 ? [0.16, 0.19, 0.24] : [0.95, 0.92, 0.85];
}

/**
 * Smooth-normal local-space 3D vehicle sculptor transforming `(f, r, u)` offsets
 * directly into the car's orthonormal `(pos, F, R, U)` world basis.
 */
class CarLocalBuilder {
  constructor(
    private readonly builder: FloatBuilder,
    private readonly pos: Vec3,
    private readonly F: Vec3,
    private readonly R: Vec3,
    private readonly U: Vec3,
  ) {}

  pt(f: number, r: number, u: number): Vec3 {
    return {
      x: this.pos.x + this.F.x * f + this.R.x * r + this.U.x * u,
      y: this.pos.y + this.F.y * f + this.R.y * r + this.U.y * u,
      z: this.pos.z + this.F.z * f + this.R.z * r + this.U.z * u,
    };
  }

  private dir(df: number, dr: number, du: number): Vec3 {
    const x = this.F.x * df + this.R.x * dr + this.U.x * du;
    const y = this.F.y * df + this.R.y * dr + this.U.y * du;
    const z = this.F.z * df + this.R.z * dr + this.U.z * du;
    const inv = 1 / (Math.hypot(x, y, z) || 1);
    return { x: x * inv, y: y * inv, z: z * inv };
  }

  box(
    f: number,
    r: number,
    u: number,
    halfL: number,
    halfW: number,
    halfH: number,
    col: Rgb3,
    mat: number,
  ): void {
    this.builder.pushOrientedBox(
      this.pt(f, r, u),
      this.R,
      this.U,
      this.F,
      halfW,
      halfH,
      halfL,
      col[0],
      col[1],
      col[2],
      mat,
    );
  }

  /**
   * Lofts a smooth-normal curved 3D shell across cross-section rings.
   * Ring vertices should run left -> top -> right (so `tS × tF` points outward in `[R, U, F]`).
   */
  loft(
    rings: ReadonlyArray<ReadonlyArray<LocalLoftVertex>>,
    mat: number,
    opts: { closedRing?: boolean; capStart?: boolean; capEnd?: boolean } = {},
  ): void {
    const numRings = rings.length;
    if (numRings < 2) return;
    const segCount = rings[0]!.length;
    if (segCount < 2) return;
    const closed = Boolean(opts.closedRing);

    const worldPos: Vec3[][] = [];
    const worldNorm: Vec3[][] = [];
    for (let i = 0; i < numRings; i++) {
      const ring = rings[i]!;
      const pRow: Vec3[] = [];
      const nRow: Vec3[] = [];
      for (let j = 0; j < segCount; j++) {
        const v = ring[j]!;
        pRow.push(this.pt(v.f, v.r, v.u));

        // Longitudinal tangent (back -> front)
        const prevI = Math.max(0, i - 1);
        const nextI = Math.min(numRings - 1, i + 1);
        const vPrevI = rings[prevI]![j]!;
        const vNextI = rings[nextI]![j]!;
        const tFf = vNextI.f - vPrevI.f;
        const tFr = vNextI.r - vPrevI.r;
        const tFu = vNextI.u - vPrevI.u;

        // Cross-section tangent (left -> top -> right)
        const prevJ = closed ? (j - 1 + segCount) % segCount : Math.max(0, j - 1);
        const nextJ = closed ? (j + 1) % segCount : Math.min(segCount - 1, j + 1);
        const vPrevJ = ring[prevJ]!;
        const vNextJ = ring[nextJ]!;
        const tSf = vNextJ.f - vPrevJ.f;
        const tSr = vNextJ.r - vPrevJ.r;
        const tSu = vNextJ.u - vPrevJ.u;

        // Right-handed car basis has R × F = +U, F × U = +R, U × R = +F
        // In local (r, u, f) order: (tSr, tSu, tSf) × (tFr, tFu, tFf)
        // Wait: R × F = +U => e_r × e_f = +e_u, e_u × e_r = +e_f, e_f × e_u = +e_r
        // So (aR, aU, aF) × (bR, bU, bF) =
        //   R: aF*bU - aU*bF
        //   U: aR*bF - aF*bR
        //   F: aU*bR - aR*bU
        const nR = tSf * tFu - tSu * tFr;
        const nU = tSr * tFf - tSf * tFr;
        const nF = tSu * tFr - tSr * tFu;
        const nLen = Math.hypot(nF, nR, nU);
        nRow.push(nLen > 1e-6 ? this.dir(nF / nLen, nR / nLen, nU / nLen) : this.U);
      }
      worldPos.push(pRow);
      worldNorm.push(nRow);
    }

    const pushVert = (p: Vec3, n: Vec3, col: Rgb3) => {
      this.builder.pushVertex(p.x, p.y, p.z, n.x, n.y, n.z, col[0], col[1], col[2], mat);
    };

    const jMax = closed ? segCount : segCount - 1;
    for (let i = 0; i < numRings - 1; i++) {
      for (let j = 0; j < jMax; j++) {
        const jNext = (j + 1) % segCount;
        const p00 = worldPos[i]![j]!;
        const p01 = worldPos[i]![jNext]!;
        const p11 = worldPos[i + 1]![jNext]!;
        const p10 = worldPos[i + 1]![j]!;
        const n00 = worldNorm[i]![j]!;
        const n01 = worldNorm[i]![jNext]!;
        const n11 = worldNorm[i + 1]![jNext]!;
        const n10 = worldNorm[i + 1]![j]!;
        const c00 = rings[i]![j]!.col;
        const c01 = rings[i]![jNext]!.col;
        const c11 = rings[i + 1]![jNext]!.col;
        const c10 = rings[i + 1]![j]!.col;
        pushVert(p00, n00, c00);
        pushVert(p01, n01, c01);
        pushVert(p11, n11, c11);
        pushVert(p00, n00, c00);
        pushVert(p11, n11, c11);
        pushVert(p10, n10, c10);
      }
    }

    const emitCap = (ringIdx: number, normalDir: Vec3) => {
      const ring = rings[ringIdx]!;
      const pRow = worldPos[ringIdx]!;
      let cf = 0;
      let cr = 0;
      let cu = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let j = 0; j < segCount; j++) {
        const v = ring[j]!;
        cf += v.f;
        cr += v.r;
        cu += v.u;
        rSum += v.col[0];
        gSum += v.col[1];
        bSum += v.col[2];
      }
      const center = this.pt(cf / segCount, cr / segCount, cu / segCount);
      const cCol: Rgb3 = [rSum / segCount, gSum / segCount, bSum / segCount];
      for (let j = 0; j < jMax; j++) {
        const jNext = (j + 1) % segCount;
        pushVert(center, normalDir, cCol);
        pushVert(pRow[j]!, normalDir, ring[j]!.col);
        pushVert(pRow[jNext]!, normalDir, ring[jNext]!.col);
      }
    };

    if (opts.capStart) emitCap(0, { x: -this.F.x, y: -this.F.y, z: -this.F.z });
    if (opts.capEnd) emitCap(numRings - 1, this.F);
  }

  /**
   * Sweeps a smooth circular tube with radial per-vertex normals along a 3D local polyline.
   */
  tube(
    path: ReadonlyArray<readonly [number, number, number]>,
    radius: number | ((index: number, t: number) => number),
    segs: number,
    col: Rgb3 | ((index: number, t: number) => Rgb3),
    mat: number,
    opts: { capStart?: boolean; capEnd?: boolean } = {},
  ): void {
    const count = path.length;
    if (count < 2) return;

    // Build orthonormal local frames along the polyline via parallel transport
    const tangents: Array<[number, number, number]> = [];
    for (let i = 0; i < count; i++) {
      const a = path[Math.max(0, i - 1)]!;
      const b = path[Math.min(count - 1, i + 1)]!;
      const df = b[0] - a[0];
      const dr = b[1] - a[1];
      const du = b[2] - a[2];
      const len = Math.hypot(df, dr, du) || 1;
      tangents.push([df / len, dr / len, du / len]);
    }

    const normals: Array<[number, number, number]> = [];
    const binormals: Array<[number, number, number]> = [];
    const t0 = tangents[0]!;
    // Pick initial perpendicular vector
    let ref: [number, number, number] = Math.abs(t0[2]) < 0.85 ? [0, 0, 1] : [1, 0, 0];
    // n0 = normalize(ref - dot(ref, t0) * t0)
    const d0 = ref[0] * t0[0] + ref[1] * t0[1] + ref[2] * t0[2];
    let curN: [number, number, number] = [
      ref[0] - d0 * t0[0],
      ref[1] - d0 * t0[1],
      ref[2] - d0 * t0[2],
    ];
    let nLen = Math.hypot(curN[0], curN[1], curN[2]) || 1;
    curN = [curN[0] / nLen, curN[1] / nLen, curN[2] / nLen];
    const crossLocal = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): [number, number, number] => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    normals.push(curN);
    binormals.push(crossLocal(t0, curN));

    for (let i = 1; i < count; i++) {
      const ti = tangents[i]!;
      const dot = curN[0] * ti[0] + curN[1] * ti[1] + curN[2] * ti[2];
      let nextN: [number, number, number] = [
        curN[0] - dot * ti[0],
        curN[1] - dot * ti[1],
        curN[2] - dot * ti[2],
      ];
      nLen = Math.hypot(nextN[0], nextN[1], nextN[2]);
      if (nLen < 1e-5) {
        ref = Math.abs(ti[2]) < 0.85 ? [0, 0, 1] : [1, 0, 0];
        const dd = ref[0] * ti[0] + ref[1] * ti[1] + ref[2] * ti[2];
        nextN = [ref[0] - dd * ti[0], ref[1] - dd * ti[1], ref[2] - dd * ti[2]];
        nLen = Math.hypot(nextN[0], nextN[1], nextN[2]) || 1;
      }
      curN = [nextN[0] / nLen, nextN[1] / nLen, nextN[2] / nLen];
      normals.push(curN);
      binormals.push(crossLocal(ti, curN));
    }

    const ringWorld: Vec3[][] = [];
    const ringNorm: Vec3[][] = [];
    const ringCols: Rgb3[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const rad = typeof radius === 'function' ? radius(i, t) : radius;
      const c = typeof col === 'function' ? col(i, t) : col;
      ringCols.push(c);
      const p = path[i]!;
      const n = normals[i]!;
      const b = binormals[i]!;
      const pRow: Vec3[] = [];
      const nRow: Vec3[] = [];
      for (let j = 0; j < segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const df = n[0] * ca + b[0] * sa;
        const dr = n[1] * ca + b[1] * sa;
        const du = n[2] * ca + b[2] * sa;
        pRow.push(this.pt(p[0] + df * rad, p[1] + dr * rad, p[2] + du * rad));
        nRow.push(this.dir(df, dr, du));
      }
      ringWorld.push(pRow);
      ringNorm.push(nRow);
    }

    const pushVert = (p: Vec3, n: Vec3, c: Rgb3) => {
      this.builder.pushVertex(p.x, p.y, p.z, n.x, n.y, n.z, c[0], c[1], c[2], mat);
    };

    for (let i = 0; i < count - 1; i++) {
      const c0 = ringCols[i]!;
      const c1 = ringCols[i + 1]!;
      for (let j = 0; j < segs; j++) {
        const jNext = (j + 1) % segs;
        const p00 = ringWorld[i]![j]!;
        const p01 = ringWorld[i]![jNext]!;
        const p11 = ringWorld[i + 1]![jNext]!;
        const p10 = ringWorld[i + 1]![j]!;
        const n00 = ringNorm[i]![j]!;
        const n01 = ringNorm[i]![jNext]!;
        const n11 = ringNorm[i + 1]![jNext]!;
        const n10 = ringNorm[i + 1]![j]!;
        pushVert(p00, n00, c0);
        pushVert(p01, n01, c0);
        pushVert(p11, n11, c1);
        pushVert(p00, n00, c0);
        pushVert(p11, n11, c1);
        pushVert(p10, n10, c1);
      }
    }

    if (opts.capStart) {
      const p0 = path[0]!;
      const center = this.pt(p0[0], p0[1], p0[2]);
      const capN = this.dir(-t0[0], -t0[1], -t0[2]);
      const c0 = ringCols[0]!;
      for (let j = 0; j < segs; j++) {
        const jNext = (j + 1) % segs;
        pushVert(center, capN, c0);
        pushVert(ringWorld[0]![jNext]!, capN, c0);
        pushVert(ringWorld[0]![j]!, capN, c0);
      }
    }
    if (opts.capEnd) {
      const last = count - 1;
      const pL = path[last]!;
      const tL = tangents[last]!;
      const center = this.pt(pL[0], pL[1], pL[2]);
      const capN = this.dir(tL[0], tL[1], tL[2]);
      const cL = ringCols[last]!;
      for (let j = 0; j < segs; j++) {
        const jNext = (j + 1) % segs;
        pushVert(center, capN, cL);
        pushVert(ringWorld[last]![j]!, capN, cL);
        pushVert(ringWorld[last]![jNext]!, capN, cL);
      }
    }
  }

  cylinder(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    r0: number,
    r1: number,
    segs: number,
    col: Rgb3,
    mat: number,
    capStart = true,
    capEnd = true,
  ): void {
    this.tube([p0, p1], (i) => (i === 0 ? r0 : r1), segs, col, mat, { capStart, capEnd });
  }
}

/** Emits a smooth curved ergonomic padded lap-bar whose metallic pivot arms anchor flush inside the cockpit side walls. */
function buildErgonomicLapBar(
  car: CarLocalBuilder,
  barCol: Rgb3,
  armCol: Rgb3,
  opts: {
    fBar?: number;
    uBar?: number;
    halfSpan?: number;
    barRadius?: number;
    mountF?: number;
    mountR?: number;
    mountU?: number;
  } = {},
): void {
  const fBar = opts.fBar ?? 0.256;
  const uBar = opts.uBar ?? 0.126;
  const halfSpan = opts.halfSpan ?? 0.15;
  const barRadius = opts.barRadius ?? 0.0105;
  const mountF = opts.mountF ?? 0.296;
  const mountR = opts.mountR ?? 0.178;
  const mountU = opts.mountU ?? 0.072;

  // Gently arched continuous foam lap-bar tube curving forward slightly at sides into ergonomic grips
  const barPath: Array<[number, number, number]> = [];
  const barSteps = 14;
  for (let i = 0; i <= barSteps; i++) {
    const s = (i / barSteps) * 2 - 1; // -1..+1
    const absS = Math.abs(s);
    const f = fBar + absS * absS * 0.016;
    const r = s * halfSpan;
    const u = uBar - absS * absS * 0.008;
    barPath.push([f, r, u]);
  }
  car.tube(
    barPath,
    (_i, t) => {
      const s = Math.abs(t * 2 - 1);
      // Slightly thicker contoured foam padding across the rider's lap & tapered metallic ends
      return barRadius * (s < 0.8 ? 1.06 : 0.78);
    },
    10,
    (_i, t) => {
      const s = Math.abs(t * 2 - 1);
      return s > 0.85 ? armCol : barCol;
    },
    PovMaterial.Paint,
    { capStart: true, capEnd: true },
  );

  // Swept metallic side pivot arms plunging straight INTO the solid cockpit side walls (zero dangling tusks!)
  for (const side of [-1, 1] as const) {
    const armPath: Array<[number, number, number]> = [
      [fBar + 0.015, side * (halfSpan - 0.005), uBar - 0.008],
      [fBar + 0.024, side * (halfSpan + 0.012), uBar - 0.016],
      [(fBar + 0.024 + mountF) * 0.5, side * mountR, (uBar - 0.016 + mountU) * 0.52],
      [mountF, side * mountR, mountU],
    ];
    car.tube(armPath, 0.0068, 8, armCol, PovMaterial.SteelTrack, {
      capStart: false,
      capEnd: true,
    });
  }
}

/**
 * Emits a sleek single-piece continuous U-shaped padded OTSR over-the-shoulder harness sweeping
 * seamlessly from the outer cockpit bolsters across the chest with a brushed-aluminum center clasp
 * and forward-mounted ergonomic grab handles (zero floating floor pipes, zero Canvas2D overlap!).
 */
function buildSteelOtsrHarness(car: CarLocalBuilder, primary: Rgb3, chrome: Rgb3): void {
  const foam: Rgb3 = [0.14, 0.15, 0.18];
  const claspAccent = scaleRgb(primary, 0.9);

  // Single seamless 15-point U-shaped shoulder harness arch tucked flush inside the side fairings
  const harnessPath: Array<[number, number, number]> = [
    [0.214, -0.184, 0.068],
    [0.218, -0.182, 0.09],
    [0.226, -0.172, 0.108],
    [0.238, -0.15, 0.119],
    [0.252, -0.122, 0.123],
    [0.262, -0.084, 0.124],
    [0.266, -0.042, 0.124],
    [0.267, 0, 0.124],
    [0.266, 0.042, 0.124],
    [0.262, 0.084, 0.124],
    [0.252, 0.122, 0.123],
    [0.238, 0.15, 0.119],
    [0.226, 0.172, 0.108],
    [0.218, 0.182, 0.09],
    [0.214, 0.184, 0.068],
  ];
  car.tube(
    harnessPath,
    (_i, t) => {
      const centerDist = Math.abs(t - 0.5) * 2; // 0 at chest center, 1 at outer shoulder
      return centerDist < 0.35 ? 0.0102 : 0.0124;
    },
    10,
    foam,
    PovMaterial.Paint,
    { capStart: true, capEnd: true },
  );

  // Sleek anodized metallic center lock collar with brushed chrome end rings
  car.cylinder(
    [0.267, -0.022, 0.124],
    [0.267, 0.022, 0.124],
    0.0118,
    0.0118,
    12,
    chrome,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [0.267, -0.012, 0.124],
    [0.267, 0.012, 0.124],
    0.0124,
    0.0124,
    12,
    claspAccent,
    PovMaterial.GlossCar,
  );

  // Twin compact chrome grab handles mounted cleanly on the forward face of the OTSR chest bar
  for (const side of [-1, 1] as const) {
    car.tube(
      [
        [0.262, side * 0.116, 0.123],
        [0.278, side * 0.108, 0.121],
        [0.282, side * 0.072, 0.121],
        [0.266, side * 0.062, 0.123],
      ],
      0.0046,
      8,
      chrome,
      PovMaterial.SteelTrack,
      { capStart: true, capEnd: true },
    );
  }
}

/**
 * Emits a 100% WATERTIGHT open-top sculpted cockpit seating bay (`f = 0.208..0.325`) with solid
 * enclosed left/right side fairings (capped cleanly at the rear so side head-look never sees hollow
 * geometry!) and an overlapping deep shaded footwell floor & forward bulkhead (zero seam slivers!).
 */
function buildOpenCockpitBay(
  car: CarLocalBuilder,
  outerCol: Rgb3,
  rimCol: Rgb3,
  innerWallCol: Rgb3,
  floorCol: Rgb3,
  outerMat: number,
  innerMat: number,
  opts: {
    fStart?: number;
    fDash?: number;
    outerW?: number;
    innerW?: number;
    rimU?: number;
    botU?: number;
  } = {},
): void {
  const f0 = opts.fStart ?? 0.208;
  const f1 = opts.fDash ?? 0.325;
  const wOut = opts.outerW ?? 0.194;
  const wIn = opts.innerW ?? 0.164;
  const rimU = opts.rimU ?? 0.106;
  const botU = opts.botU ?? 0.022;
  const darkOut = scaleRgb(outerCol, 0.64);

  // Left & right solid closed-cross-section side fairing walls (watertight from every head-look angle!)
  for (const side of [-1, 1] as const) {
    const stations = [
      { f: f0, rScale: 1.0, uTop: rimU - 0.006 },
      { f: (f0 + f1) * 0.5, rScale: 0.995, uTop: rimU + 0.001 },
      { f: f1 + 0.004, rScale: 0.985, uTop: rimU + 0.004 },
    ];
    const rings: LocalLoftVertex[][] = stations.map((st) => {
      const rO = side * wOut * st.rScale;
      const rI = side * wIn * st.rScale;
      const rMid = (rO + rI) * 0.5;
      // Closed cross-section ring wrapping outer bottom -> outer flank -> rounded rim -> inner wall -> floor junction -> bottom
      const pts: LocalLoftVertex[] = [
        { f: st.f, r: rO * 0.94, u: botU, col: darkOut },
        { f: st.f, r: rO, u: (botU + st.uTop) * 0.52, col: outerCol },
        { f: st.f, r: rO * 0.96, u: st.uTop - 0.003, col: outerCol },
        { f: st.f, r: rMid, u: st.uTop + 0.004, col: rimCol },
        { f: st.f, r: rI, u: st.uTop - 0.005, col: innerWallCol },
        { f: st.f, r: rI * 0.98, u: botU + 0.006, col: floorCol },
        { f: st.f, r: rO * 0.94, u: botU, col: darkOut },
      ];
      return side < 0 ? pts : pts.reverse();
    });
    car.loft(rings, outerMat, { capStart: true, capEnd: true });
  }

  // Deep shaded cockpit footwell floor elevated cleanly above concave lift-hill & 60° banked-curve rail chord sag!
  const floorHalfW = wIn + 0.014;
  const floorU = Math.max(botU + 0.036, 0.058);
  car.loft(
    [
      [
        { f: f0, r: -floorHalfW, u: floorU, col: floorCol },
        { f: f0, r: 0, u: floorU - 0.002, col: floorCol },
        { f: f0, r: floorHalfW, u: floorU, col: floorCol },
      ],
      [
        { f: f1 + 0.018, r: -floorHalfW, u: floorU, col: floorCol },
        { f: f1 + 0.018, r: 0, u: floorU - 0.002, col: floorCol },
        { f: f1 + 0.018, r: floorHalfW, u: floorU, col: floorCol },
      ],
      [
        { f: f1 + 0.018, r: -floorHalfW, u: rimU + 0.005, col: innerWallCol },
        { f: f1 + 0.018, r: 0, u: rimU + 0.009, col: innerWallCol },
        { f: f1 + 0.018, r: floorHalfW, u: rimU + 0.005, col: innerWallCol },
      ],
    ],
    innerMat,
  );
}

/**
 * Builds the sleek aerodynamic fiberglass front car shell (Steel Looping / Hyper / Junior Coasters).
 * Features an OPEN dark cockpit seating bay behind a contoured padded dashboard lip,
 * a gleaming sloped fiberglass nose hood extending dynamically forward with a razor-sharp
 * flush racing stripe, a curved tinted aero windscreen, and OTSR or clamshell lap restraint!
 */
function buildSteelCockpit(car: CarLocalBuilder, primary: Rgb3, withOtsr: boolean): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.66);
  const cockpitWall = scaleRgb(primary, 0.36);
  const chrome: Rgb3 = [0.84, 0.88, 0.92];
  const carbon: Rgb3 = [0.13, 0.15, 0.18];

  // 1. Open cockpit seating bay (`f = 0.208..0.325`) with dark shaded footwell & contoured side fairings
  buildOpenCockpitBay(
    car,
    primary,
    mixRgb(primary, darkBody, 0.2),
    cockpitWall,
    carbon,
    PovMaterial.GlossCar,
    PovMaterial.Paint,
    { fStart: 0.208, fDash: 0.325, outerW: 0.194, innerW: 0.164, rimU: 0.106, botU: 0.022 },
  );

  // 2. Gleaming forward aerodynamic fiberglass nose hood (`f = 0.322..0.615`) sloping dynamically downward!
  const stations: ReadonlyArray<{
    f: number;
    w: number;
    topU: number;
    shoulderU: number;
    botU: number;
    crownArch: number;
  }> = [
    { f: 0.322, w: 0.191, topU: 0.111, shoulderU: 0.104, botU: 0.022, crownArch: 0.006 },
    { f: 0.395, w: 0.181, topU: 0.102, shoulderU: 0.094, botU: 0.022, crownArch: 0.009 },
    { f: 0.475, w: 0.153, topU: 0.084, shoulderU: 0.074, botU: 0.023, crownArch: 0.008 },
    { f: 0.545, w: 0.11, topU: 0.062, shoulderU: 0.052, botU: 0.024, crownArch: 0.006 },
    { f: 0.595, w: 0.056, topU: 0.044, shoulderU: 0.038, botU: 0.025, crownArch: 0.003 },
    { f: 0.615, w: 0.024, topU: 0.035, shoulderU: 0.032, botU: 0.026, crownArch: 0.001 },
  ];

  // Tight vertex pairs at ±0.16*w / ±0.15*w create a RAZOR-SHARP flush lacquered racing stripe!
  const rings: LocalLoftVertex[][] = stations.map((st, idx) => {
    const isHood = idx <= 4;
    const midU = (st.botU + st.shoulderU) * 0.54;
    const stripeCol = isHood ? accent : primary;
    const shoulderCol = mixRgb(primary, darkBody, 0.16);
    const sw = Math.min(0.024, st.w * 0.24);
    const swOut = sw + 0.002;
    return [
      { f: st.f, r: -st.w * 0.94, u: st.botU, col: darkBody },
      { f: st.f, r: -st.w, u: midU, col: shoulderCol },
      { f: st.f, r: -st.w * 0.92, u: st.shoulderU, col: primary },
      { f: st.f, r: -st.w * 0.56, u: st.topU + st.crownArch * 0.55, col: primary },
      { f: st.f, r: -swOut, u: st.topU + st.crownArch * 0.96, col: primary },
      { f: st.f, r: -sw, u: st.topU + st.crownArch * 0.98, col: stripeCol },
      { f: st.f, r: 0, u: st.topU + st.crownArch * 1.04, col: stripeCol },
      { f: st.f, r: sw, u: st.topU + st.crownArch * 0.98, col: stripeCol },
      { f: st.f, r: swOut, u: st.topU + st.crownArch * 0.96, col: primary },
      { f: st.f, r: st.w * 0.56, u: st.topU + st.crownArch * 0.55, col: primary },
      { f: st.f, r: st.w * 0.92, u: st.shoulderU, col: primary },
      { f: st.f, r: st.w, u: midU, col: shoulderCol },
      { f: st.f, r: st.w * 0.94, u: st.botU, col: darkBody },
    ];
  });
  car.loft(rings, PovMaterial.GlossCar, { capEnd: true });

  // 3. Sculpted dark padded dashboard cowl bolster neatly framing the rear edge of the hood
  const cowlRimPath: Array<[number, number, number]> = [];
  for (let i = 0; i <= 10; i++) {
    const s = (i / 10) * 2 - 1;
    const absS = Math.abs(s);
    cowlRimPath.push([0.324 - absS * absS * 0.025, s * 0.175, 0.114 - absS * absS * 0.008]);
  }
  car.tube(cowlRimPath, 0.0085, 8, carbon, PovMaterial.Paint, { capStart: true, capEnd: true });

  // 4. Sleek low-profile tinted aerodynamic windscreen lip sitting cleanly forward of the dash cowl
  const visorRings: LocalLoftVertex[][] = [
    [
      { f: 0.33, r: -0.118, u: 0.112, col: [0.1, 0.2, 0.3] },
      { f: 0.344, r: -0.056, u: 0.117, col: [0.13, 0.24, 0.36] },
      { f: 0.35, r: 0, u: 0.119, col: [0.15, 0.27, 0.4] },
      { f: 0.344, r: 0.056, u: 0.117, col: [0.13, 0.24, 0.36] },
      { f: 0.33, r: 0.118, u: 0.112, col: [0.1, 0.2, 0.3] },
    ],
    [
      { f: 0.365, r: -0.098, u: 0.118, col: [0.22, 0.38, 0.52] },
      { f: 0.378, r: -0.044, u: 0.124, col: [0.26, 0.44, 0.58] },
      { f: 0.384, r: 0, u: 0.126, col: [0.28, 0.48, 0.62] },
      { f: 0.378, r: 0.044, u: 0.124, col: [0.26, 0.44, 0.58] },
      { f: 0.365, r: 0.098, u: 0.118, col: [0.22, 0.38, 0.52] },
    ],
  ];
  car.loft(visorRings, PovMaterial.Glass);

  // 5. Carbon-fiber lower aerodynamic front splitter at the prow
  car.tube(
    [
      [0.54, -0.105, 0.026],
      [0.595, -0.052, 0.025],
      [0.62, 0, 0.025],
      [0.595, 0.052, 0.025],
      [0.54, 0.105, 0.026],
    ],
    0.007,
    8,
    carbon,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );

  // 6. Restraint system: OTSR harness for looping coasters, ergonomic clamshell lap bar for hyper/junior
  if (withOtsr) {
    buildSteelOtsrHarness(car, primary, chrome);
  } else {
    buildErgonomicLapBar(car, [0.14, 0.15, 0.18], chrome);
  }
}

/**
 * Builds the classic vintage Wooden Coaster train front (PTC-style sculpted ribbed bullnose hood,
 * open leather-upholstered cockpit bay, varnished hardwood side wainscoting, razor-sharp brass/ivory
 * nose pinstriping, chrome bumper & twin warm headlights, and classic chrome/foam lap bar).
 */
function buildWoodenCoasterCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.64);
  const warmWood: Rgb3 = [0.44, 0.24, 0.12];
  const darkWood: Rgb3 = [0.28, 0.16, 0.08];
  const chrome: Rgb3 = [0.86, 0.88, 0.92];
  const brass: Rgb3 = [0.9, 0.74, 0.34];
  const headlampGlow: Rgb3 = [1.0, 0.95, 0.74];
  const upholstery: Rgb3 = [0.19, 0.12, 0.1];

  // 1. Open-top vintage cockpit bay (`f = 0.208..0.325`) with varnished mahogany trim & dark leather footwell!
  buildOpenCockpitBay(
    car,
    primary,
    warmWood,
    darkWood,
    upholstery,
    PovMaterial.GlossCar,
    PovMaterial.WoodTrack,
    { fStart: 0.208, fDash: 0.325, outerW: 0.196, innerW: 0.166, rimU: 0.106, botU: 0.022 },
  );

  // 2. Classic rounded PTC bullnose hood (`f = 0.322..0.595`) with razor-sharp gold center pinstripe!
  const stations: ReadonlyArray<{
    f: number;
    w: number;
    topU: number;
    shoulderU: number;
    botU: number;
    arch: number;
  }> = [
    { f: 0.322, w: 0.194, topU: 0.111, shoulderU: 0.108, botU: 0.022, arch: 0.007 },
    { f: 0.405, w: 0.186, topU: 0.104, shoulderU: 0.098, botU: 0.022, arch: 0.009 },
    { f: 0.485, w: 0.166, topU: 0.088, shoulderU: 0.08, botU: 0.023, arch: 0.008 },
    { f: 0.55, w: 0.128, topU: 0.066, shoulderU: 0.058, botU: 0.024, arch: 0.005 },
    { f: 0.592, w: 0.078, topU: 0.044, shoulderU: 0.038, botU: 0.025, arch: 0.002 },
  ];

  const rings: LocalLoftVertex[][] = stations.map((st, idx) => {
    const midU = (st.botU + st.shoulderU) * 0.52;
    const isHood = idx <= 3;
    const centerCol = isHood ? brass : primary;
    const sideTrim = isHood ? accent : primary;
    const sw = 0.011;
    const swOut = 0.013;
    return [
      { f: st.f, r: -st.w * 0.95, u: st.botU, col: darkBody },
      { f: st.f, r: -st.w, u: midU, col: primary },
      { f: st.f, r: -st.w * 0.93, u: st.shoulderU, col: sideTrim },
      { f: st.f, r: -st.w * 0.87, u: st.shoulderU + 0.002, col: primary },
      { f: st.f, r: -st.w * 0.48, u: st.topU + st.arch * 0.55, col: primary },
      { f: st.f, r: -swOut, u: st.topU + st.arch * 0.96, col: primary },
      { f: st.f, r: -sw, u: st.topU + st.arch * 0.99, col: centerCol },
      { f: st.f, r: 0, u: st.topU + st.arch * 1.06, col: centerCol },
      { f: st.f, r: sw, u: st.topU + st.arch * 0.99, col: centerCol },
      { f: st.f, r: swOut, u: st.topU + st.arch * 0.96, col: primary },
      { f: st.f, r: st.w * 0.48, u: st.topU + st.arch * 0.55, col: primary },
      { f: st.f, r: st.w * 0.87, u: st.shoulderU + 0.002, col: primary },
      { f: st.f, r: st.w * 0.93, u: st.shoulderU, col: sideTrim },
      { f: st.f, r: st.w, u: midU, col: primary },
      { f: st.f, r: st.w * 0.95, u: st.botU, col: darkBody },
    ];
  });
  car.loft(rings, PovMaterial.GlossCar, { capEnd: true });

  // 3. Quilted leather dashboard bolster cushion neatly trimming the curved hood cowl lip (`f = 0.324`)
  const dashPath: Array<[number, number, number]> = [];
  for (let i = 0; i <= 10; i++) {
    const s = (i / 10) * 2 - 1;
    dashPath.push([0.324 - s * s * 0.022, s * 0.172, 0.114 - s * s * 0.006]);
  }
  car.tube(dashPath, 0.0105, 8, upholstery, PovMaterial.Paint, { capStart: true, capEnd: true });

  // 4. Polished chrome trim spear along center hood crest & curved vintage chrome bullnose bumper
  car.tube(
    [
      [0.34, 0, 0.118],
      [0.44, 0, 0.106],
      [0.535, 0, 0.078],
      [0.585, 0, 0.052],
    ],
    0.0048,
    6,
    chrome,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );
  car.tube(
    [
      [0.53, -0.135, 0.036],
      [0.58, -0.075, 0.034],
      [0.602, 0, 0.034],
      [0.58, 0.075, 0.034],
      [0.53, 0.135, 0.036],
    ],
    0.009,
    8,
    chrome,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );

  // 5. Twin vintage chrome-bezel headlights nestled cleanly on the sloping front fenders
  for (const side of [-1, 1] as const) {
    car.cylinder(
      [0.505, side * 0.112, 0.078],
      [0.548, side * 0.102, 0.068],
      0.017,
      0.015,
      8,
      chrome,
      PovMaterial.SteelTrack,
    );
    car.cylinder(
      [0.546, side * 0.102, 0.068],
      [0.554, side * 0.1, 0.066],
      0.013,
      0.012,
      8,
      headlampGlow,
      PovMaterial.Emissive,
    );
  }

  // 6. Classic padded charcoal/leather lap bar over the open cockpit bay anchored cleanly into the side walls
  buildErgonomicLapBar(car, [0.16, 0.15, 0.16], chrome, {
    fBar: 0.256,
    uBar: 0.126,
    halfSpan: 0.154,
    mountF: 0.298,
    mountR: 0.181,
    mountU: 0.074,
  });
}

/**
 * Builds the rugged Mine Train ore cart front: open timber-slatted seating bay, beveled oak front
 * deck, forged wrought-iron corner brackets & reinforcement straps, centered brass miner's lantern
 * with hooded chimney & glowing lens, and heavy wrought-iron grab bar!
 */
function buildMineTrainCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const oakLight = mixRgb([0.58, 0.37, 0.2], primary, 0.25);
  const oakMid = mixRgb([0.46, 0.28, 0.14], primary, 0.2);
  const oakDark = scaleRgb(oakMid, 0.62);
  const floorWood: Rgb3 = [0.22, 0.14, 0.08];
  const iron: Rgb3 = [0.2, 0.22, 0.25];
  const ironHighlight: Rgb3 = [0.34, 0.36, 0.4];
  const brass: Rgb3 = [0.88, 0.7, 0.28];
  const lampGlow: Rgb3 = [1.0, 0.92, 0.62];

  // 1. Open timber-walled ore-cart seating bay (`f = 0.208..0.335`) with forged iron gunwale trim!
  buildOpenCockpitBay(
    car,
    oakMid,
    iron,
    oakDark,
    floorWood,
    PovMaterial.WoodTrack,
    PovMaterial.WoodTrack,
    { fStart: 0.208, fDash: 0.335, outerW: 0.194, innerW: 0.164, rimU: 0.108, botU: 0.022 },
  );

  // 2. Forward flared trapezoidal timber ore-cart nose deck (`f = 0.332..0.555`)
  const stations: ReadonlyArray<{
    f: number;
    topW: number;
    botW: number;
    topU: number;
    botU: number;
  }> = [
    { f: 0.332, topW: 0.192, botW: 0.152, topU: 0.112, botU: 0.022 },
    { f: 0.44, topW: 0.174, botW: 0.136, topU: 0.102, botU: 0.024 },
    { f: 0.555, topW: 0.142, botW: 0.108, topU: 0.086, botU: 0.026 },
  ];

  const rings: LocalLoftVertex[][] = stations.map((st) => {
    const midU = (st.botU + st.topU) * 0.54;
    const midW = (st.botW + st.topW) * 0.54;
    return [
      { f: st.f, r: -st.botW, u: st.botU, col: oakDark },
      { f: st.f, r: -midW, u: midU, col: oakMid },
      { f: st.f, r: -st.topW, u: st.topU, col: oakLight },
      { f: st.f, r: -st.topW * 0.55, u: st.topU + 0.002, col: oakMid },
      { f: st.f, r: 0, u: st.topU + 0.004, col: oakLight },
      { f: st.f, r: st.topW * 0.55, u: st.topU + 0.002, col: oakMid },
      { f: st.f, r: st.topW, u: st.topU, col: oakLight },
      { f: st.f, r: midW, u: midU, col: oakMid },
      { f: st.f, r: st.botW, u: st.botU, col: oakDark },
    ];
  });
  car.loft(rings, PovMaterial.WoodTrack, { capEnd: true });

  // 3. Horizontal forged wrought-iron plank binding straps across the front timber deck
  for (const bandF of [0.345, 0.445, 0.542]) {
    const t = (bandF - 0.332) / (0.555 - 0.332);
    const w = 0.19 - t * 0.048;
    const u = 0.113 - t * 0.026;
    car.box(bandF, 0, u + 0.002, 0.009, w * 0.98, 0.005, iron, PovMaterial.SteelTrack);
  }
  // Forged iron corner brackets along the forward sloped sides (rear ends tuck down cleanly out of frame!)
  for (const side of [-1, 1] as const) {
    car.tube(
      [
        [0.208, side * 0.202, 0.074],
        [0.245, side * 0.196, 0.104],
        [0.335, side * 0.19, 0.114],
        [0.44, side * 0.172, 0.104],
        [0.555, side * 0.14, 0.088],
      ],
      0.0095,
      8,
      iron,
      PovMaterial.SteelTrack,
      { capStart: false, capEnd: true },
    );
    car.box(0.548, side * 0.136, 0.056, 0.011, 0.012, 0.032, ironHighlight, PovMaterial.SteelTrack);
  }

  // 4. Centered vintage brass miner's lantern with arched chimney cap & warm glowing lens
  car.box(0.525, 0, 0.094, 0.016, 0.024, 0.007, iron, PovMaterial.SteelTrack);
  car.cylinder(
    [0.505, 0, 0.112],
    [0.546, 0, 0.112],
    0.019,
    0.023,
    10,
    brass,
    PovMaterial.SteelTrack,
  );
  // Vintage top lantern chimney hood
  car.cylinder(
    [0.524, 0, 0.131],
    [0.524, 0, 0.145],
    0.012,
    0.007,
    8,
    ironHighlight,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [0.545, 0, 0.112],
    [0.553, 0, 0.112],
    0.018,
    0.016,
    10,
    lampGlow,
    PovMaterial.Emissive,
  );

  // 5. Heavy wrought-iron pipe grab bar with dark leather center grip anchored cleanly into timber sidewalls
  buildErgonomicLapBar(car, [0.24, 0.16, 0.11], ironHighlight, {
    fBar: 0.258,
    uBar: 0.126,
    halfSpan: 0.154,
    barRadius: 0.0102,
    mountF: 0.302,
    mountR: 0.179,
    mountU: 0.074,
  });
}

/**
 * Builds the hollowed cedar timber Log Flume dugout boat prow sitting naturally in the water trough.
 */
function buildLogFlumeCockpit(car: CarLocalBuilder): void {
  const barkOuter: Rgb3 = [0.42, 0.24, 0.12];
  const barkMid: Rgb3 = [0.52, 0.32, 0.16];
  const carvedWood: Rgb3 = [0.72, 0.5, 0.28];
  const carvedInner: Rgb3 = [0.56, 0.37, 0.2];
  const dampFloor: Rgb3 = [0.3, 0.19, 0.1];
  const ironBand: Rgb3 = [0.22, 0.24, 0.27];
  const steelGrip: Rgb3 = [0.78, 0.82, 0.86];

  // Smooth rounded hollowed cedar log hull strictly inside the r = ±0.21 trough walls!
  const stations: ReadonlyArray<{
    f: number;
    w: number;
    rimU: number;
    botU: number;
    innerW: number;
  }> = [
    { f: 0.205, w: 0.166, rimU: 0.104, botU: 0.016, innerW: 0.132 },
    { f: 0.315, w: 0.162, rimU: 0.108, botU: 0.016, innerW: 0.128 },
    { f: 0.42, w: 0.146, rimU: 0.106, botU: 0.018, innerW: 0.11 },
    { f: 0.505, w: 0.112, rimU: 0.098, botU: 0.026, innerW: 0.072 },
    { f: 0.56, w: 0.068, rimU: 0.088, botU: 0.042, innerW: 0.022 },
    { f: 0.59, w: 0.028, rimU: 0.078, botU: 0.056, innerW: 0.004 },
  ];

  const outerRings: LocalLoftVertex[][] = stations.map((st) => {
    const midU = st.botU + (st.rimU - st.botU) * 0.48;
    const upperU = st.botU + (st.rimU - st.botU) * 0.84;
    return [
      { f: st.f, r: -st.w * 0.72, u: st.botU, col: barkOuter },
      { f: st.f, r: -st.w * 0.98, u: midU, col: barkMid },
      { f: st.f, r: -st.w, u: upperU, col: barkOuter },
      { f: st.f, r: -st.w * 0.88, u: st.rimU, col: carvedWood },
      { f: st.f, r: -st.innerW, u: st.rimU - 0.006, col: carvedInner },
      { f: st.f, r: -st.innerW * 0.6, u: st.botU + 0.018, col: dampFloor },
      { f: st.f, r: 0, u: st.botU + 0.016, col: dampFloor },
      { f: st.f, r: st.innerW * 0.6, u: st.botU + 0.018, col: dampFloor },
      { f: st.f, r: st.innerW, u: st.rimU - 0.006, col: carvedInner },
      { f: st.f, r: st.w * 0.88, u: st.rimU, col: carvedWood },
      { f: st.f, r: st.w, u: upperU, col: barkOuter },
      { f: st.f, r: st.w * 0.98, u: midU, col: barkMid },
      { f: st.f, r: st.w * 0.72, u: st.botU, col: barkOuter },
    ];
  });
  car.loft(outerRings, PovMaterial.WoodTrack, { capEnd: true });

  // Solid carved bow deck plug filling the upturned wooden log prow tip cleanly
  car.loft(
    [
      [
        { f: 0.42, r: -0.118, u: 0.098, col: carvedInner },
        { f: 0.42, r: 0, u: 0.104, col: carvedWood },
        { f: 0.42, r: 0.118, u: 0.098, col: carvedInner },
      ],
      [
        { f: 0.51, r: -0.095, u: 0.094, col: carvedInner },
        { f: 0.51, r: 0, u: 0.1, col: carvedWood },
        { f: 0.51, r: 0.095, u: 0.094, col: carvedInner },
      ],
      [
        { f: 0.57, r: -0.048, u: 0.084, col: barkMid },
        { f: 0.57, r: 0, u: 0.089, col: carvedWood },
        { f: 0.57, r: 0.048, u: 0.084, col: barkMid },
      ],
    ],
    PovMaterial.WoodTrack,
    { capStart: true, capEnd: true },
  );

  // Rounded carved cedar gunwale rails curving down cleanly below the bottom viewport corners (zero exposed end-caps!)
  for (const side of [-1, 1] as const) {
    car.tube(
      [
        [0.206, side * 0.168, 0.072],
        [0.245, side * 0.156, 0.102],
        [0.32, side * 0.146, 0.11],
        [0.42, side * 0.128, 0.107],
        [0.505, side * 0.094, 0.099],
        [0.562, side * 0.046, 0.088],
      ],
      0.014,
      8,
      carvedWood,
      PovMaterial.WoodTrack,
      { capStart: false, capEnd: true },
    );
  }

  // Twin forged wrought-iron log binding bands hugging the carved timber prow tightly
  for (const [bandF, bandW, bandU] of [
    [0.46, 0.118, 0.099],
    [0.535, 0.074, 0.09],
  ] as const) {
    car.tube(
      [
        [bandF, -bandW, bandU - 0.012],
        [bandF, -bandW * 0.62, bandU + 0.001],
        [bandF, 0, bandU + 0.005],
        [bandF, bandW * 0.62, bandU + 0.001],
        [bandF, bandW, bandU - 0.012],
      ],
      0.0062,
      6,
      ironBand,
      PovMaterial.SteelTrack,
    );
  }

  // Classic stainless-steel curved hand-hold bar anchored solidly INSIDE both carved timber inner gunwales
  car.tube(
    [
      [0.304, -0.142, 0.088],
      [0.296, -0.132, 0.116],
      [0.287, -0.094, 0.125],
      [0.284, 0, 0.127],
      [0.287, 0.094, 0.125],
      [0.296, 0.132, 0.116],
      [0.304, 0.142, 0.088],
    ],
    0.0076,
    8,
    steelGrip,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );
}

/**
 * Builds the circular inflatable River Rapids pontoon raft prow sitting naturally in the water channel:
 * continuous rounded inflatable bumper tube curving below the bottom viewport corners (zero exposed ends),
 * watertight non-slip deck floor, and a 4-spoke stainless-steel circular center grab ring!
 */
function buildRiverRapidsCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const rubStrake: Rgb3 = [0.15, 0.17, 0.2];
  const deckCol: Rgb3 = [0.23, 0.26, 0.3];
  const deckDark: Rgb3 = [0.18, 0.2, 0.24];
  const steelRing: Rgb3 = [0.84, 0.88, 0.92];

  // Plump rounded inflatable pontoon tube sweeping cleanly past ±90° and dipping cleanly at the rear
  // so no chopped-off tube ends are visible while keeping every vertex at f >= 0.205 and |r| <= 0.198!
  const arcPts: Array<[number, number, number]> = [];
  const steps = 18;
  const centerF = 0.255;
  const radF = 0.21;
  const radR = 0.16; // Outer edge = 0.16 + 0.034 = 0.194 < 0.21 trough wall!
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = -Math.PI * 0.56 + t * (Math.PI * 1.12);
    const f = Math.max(0.208, centerF + Math.cos(a) * radF);
    const r = Math.sin(a) * radR;
    const endDip = Math.max(0, Math.abs(t - 0.5) - 0.36) * 0.12;
    const u = 0.072 + Math.cos(a) * 0.006 - endDip;
    arcPts.push([f, r, u]);
  }
  car.tube(arcPts, 0.034, 10, primary, PovMaterial.Paint, { capStart: false, capEnd: false });

  // Heavy-duty charcoal rubber rub-strake seam band hugging the outer pontoon equator
  const strakePts: Array<[number, number, number]> = arcPts.map(([f, r, u]) => [
    f + (f - centerF) * 0.06,
    r * 1.05,
    u + 0.013,
  ]);
  car.tube(strakePts, 0.011, 8, rubStrake, PovMaterial.Paint, { capStart: false, capEnd: false });

  // Watertight circular non-slip raft floor deck filling cleanly out under the inflatable tube!
  const floorRings: LocalLoftVertex[][] = [0.02, 0.55, 0.98].map((scale, idx) => {
    const ring: LocalLoftVertex[] = [];
    const col = idx === 0 ? deckDark : deckCol;
    for (let i = 0; i <= 14; i++) {
      const a = -Math.PI * 0.56 + (i / 14) * (Math.PI * 1.12);
      const f = Math.max(0.208, centerF + Math.cos(a) * (radF * 0.96) * scale);
      const r = Math.sin(a) * (radR * 0.96) * scale;
      ring.push({ f, r, u: 0.042 + scale * 0.006, col });
    }
    return ring;
  });
  car.loft(floorRings, PovMaterial.Paint);

  // Iconic central stainless-steel circular grab ring mounted on a stout flanged center pedestal with 4 radial spokes!
  const hubF = 0.34;
  const ringRad = 0.065;
  const ringU = 0.112;
  // Bolted deck base flange anchoring the pedestal solidly to the non-slip floor
  car.cylinder(
    [hubF, 0, 0.042],
    [hubF, 0, 0.053],
    0.036,
    0.026,
    12,
    rubStrake,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [hubF, 0, 0.05],
    [hubF, 0, ringU + 0.004],
    0.02,
    0.016,
    12,
    rubStrake,
    PovMaterial.SteelTrack,
  );
  // 4 radial steel spokes solidly anchoring the circular grab ring to the center pedestal
  for (const angle of [0.4, Math.PI - 0.4, Math.PI + 0.4, Math.PI * 2 - 0.4]) {
    car.tube(
      [
        [hubF, 0, ringU - 0.008],
        [hubF + Math.cos(angle) * ringRad, Math.sin(angle) * ringRad, ringU],
      ],
      0.0055,
      6,
      steelRing,
      PovMaterial.SteelTrack,
    );
  }
  const ringPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ringPts.push([hubF + Math.cos(a) * ringRad, Math.sin(a) * ringRad, ringU]);
  }
  car.tube(ringPts, 0.0082, 8, steelRing, PovMaterial.SteelTrack);
}

/**
 * Builds a sleek fiberglass Splash Boat / Water Boat bow sitting naturally in the water trough.
 */
function buildWaterBoatCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const hullWhite: Rgb3 = [0.92, 0.93, 0.95];
  const rubRail: Rgb3 = [0.16, 0.18, 0.22];
  const chrome: Rgb3 = [0.84, 0.87, 0.91];

  buildOpenCockpitBay(
    car,
    primary,
    hullWhite,
    [0.72, 0.75, 0.8],
    [0.24, 0.27, 0.32],
    PovMaterial.GlossCar,
    PovMaterial.Paint,
    { fStart: 0.208, fDash: 0.33, outerW: 0.166, innerW: 0.138, rimU: 0.104, botU: 0.018 },
  );

  const stations: ReadonlyArray<{ f: number; w: number; topU: number; botU: number }> = [
    { f: 0.328, w: 0.164, topU: 0.108, botU: 0.018 },
    { f: 0.445, w: 0.134, topU: 0.104, botU: 0.022 },
    { f: 0.54, w: 0.068, topU: 0.094, botU: 0.038 },
    { f: 0.585, w: 0.016, topU: 0.084, botU: 0.056 },
  ];
  const rings: LocalLoftVertex[][] = stations.map((st) => [
    { f: st.f, r: -st.w * 0.78, u: st.botU, col: hullWhite },
    { f: st.f, r: -st.w, u: (st.botU + st.topU) * 0.55, col: primary },
    { f: st.f, r: -st.w * 0.92, u: st.topU, col: hullWhite },
    { f: st.f, r: 0, u: st.topU + 0.008, col: primary },
    { f: st.f, r: st.w * 0.92, u: st.topU, col: hullWhite },
    { f: st.f, r: st.w, u: (st.botU + st.topU) * 0.55, col: primary },
    { f: st.f, r: st.w * 0.78, u: st.botU, col: hullWhite },
  ]);
  car.loft(rings, PovMaterial.GlossCar, { capEnd: true });

  car.tube(
    [
      [0.208, -0.166, 0.082],
      [0.26, -0.164, 0.104],
      [0.34, -0.16, 0.108],
      [0.45, -0.128, 0.104],
      [0.545, -0.06, 0.094],
      [0.585, 0, 0.086],
      [0.545, 0.06, 0.094],
      [0.45, 0.128, 0.104],
      [0.34, 0.16, 0.108],
      [0.26, 0.164, 0.104],
      [0.208, 0.166, 0.082],
    ],
    0.0085,
    8,
    rubRail,
    PovMaterial.Paint,
  );
  buildErgonomicLapBar(car, [0.16, 0.17, 0.2], chrome, {
    fBar: 0.265,
    uBar: 0.126,
    halfSpan: 0.138,
    mountF: 0.305,
    mountR: 0.148,
    mountU: 0.064,
  });
}

/**
 * Builds the exhilarating open-air Inverted / Suspended Coaster framing:
 * continuous swept peripheral C-frame connecting the overhead rail wheel bogie smoothly down
 * outside the rider's left/right sightline into contoured matte-foam OTSR shoulder-harness bars
 * and a sleek rounded chest-lock crossbar — 100% physically connected, ZERO floating blocks!
 */
function buildInvertedCoasterCockpit(
  car: CarLocalBuilder,
  primary: Rgb3,
  railRiseTiles: number,
): void {
  const foam: Rgb3 = [0.14, 0.15, 0.18];
  const chrome: Rgb3 = [0.84, 0.88, 0.92];
  const darkMetal: Rgb3 = [0.22, 0.25, 0.3];
  const bogieU = Math.max(0.22, railRiseTiles - 0.005);

  for (const side of [-1, 1] as const) {
    // Smooth 11-point continuous structural C-frame sweeping seamlessly from the overhead rail wheel
    // bogie, tucking back beside the rider's shoulders (`f = 0.175, |r| = 0.228`, ndcX = ±1.09 outside
    // straight-ahead viewport!) so sky stays 100% open ahead AND 60° banked turns stay > groundY!
    const framePath: Array<[number, number, number]> = [
      [0.34, side * 0.145, bogieU],
      [0.31, side * 0.172, bogieU - 0.008],
      [0.272, side * 0.198, bogieU - 0.032],
      [0.232, side * 0.218, 0.175],
      [0.2, side * 0.228, 0.112],
      [0.18, side * 0.228, 0.045],
      [0.178, side * 0.224, -0.016],
      [0.194, side * 0.21, -0.064],
      [0.218, side * 0.185, -0.098],
      [0.244, side * 0.15, -0.118],
      [0.264, side * 0.108, -0.125],
    ];
    car.tube(
      framePath,
      (_i, t) => (t > 0.6 ? 0.0132 : 0.0108),
      10,
      (_i, t) => (t < 0.52 ? darkMetal : t < 0.76 ? primary : foam),
      PovMaterial.Paint,
      { capStart: true, capEnd: false },
    );

    // Ergonomic curved chrome rider grab handle integrated cleanly on the front face of each lower OTSR bar
    car.tube(
      [
        [0.244, side * 0.156, -0.116],
        [0.264, side * 0.148, -0.114],
        [0.275, side * 0.112, -0.122],
        [0.265, side * 0.096, -0.125],
      ],
      0.0046,
      8,
      chrome,
      PovMaterial.SteelTrack,
    );

    // Sleek painted wheel-bogie carriage clamped cleanly onto the overhead track rail
    car.box(0.34, side * 0.145, bogieU, 0.038, 0.022, 0.018, primary, PovMaterial.GlossCar);
  }

  // Smooth lower OTSR foam cross-bridge joining left & right continuous harness loops cleanly
  car.tube(
    [
      [0.265, -0.112, -0.128],
      [0.262, 0, -0.124],
      [0.265, 0.112, -0.128],
    ],
    0.0105,
    10,
    foam,
    PovMaterial.Paint,
  );
  // Sleek rounded anodized center restraint clasp (matching primary ride colour + chrome trim rings)
  car.cylinder(
    [0.262, -0.024, -0.124],
    [0.262, 0.024, -0.124],
    0.0125,
    0.0125,
    10,
    primary,
    PovMaterial.GlossCar,
  );
  for (const side of [-1, 1] as const) {
    car.cylinder(
      [0.262, side * 0.024, -0.124],
      [0.262, side * 0.03, -0.124],
      0.0122,
      0.0112,
      10,
      chrome,
      PovMaterial.SteelTrack,
    );
  }

  // Overhead steel cross-yoke linking the left & right rail wheel bogies cleanly
  car.tube(
    [
      [0.34, -0.145, bogieU],
      [0.34, 0, bogieU + 0.008],
      [0.34, 0.145, bogieU],
    ],
    0.012,
    8,
    darkMetal,
    PovMaterial.SteelTrack,
  );
}

/**
 * Builds the Go-Kart / Motor Trail front cowl with sculpted racing nose, front tires & steering wheel.
 */
function buildKartCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const accent = carAccentColor(primary);
  const rubber: Rgb3 = [0.13, 0.14, 0.16];
  const chrome: Rgb3 = [0.8, 0.84, 0.88];

  // Compact racing kart nose fairing
  const stations = [
    { f: 0.22, w: 0.16, topU: 0.095, botU: 0.02 },
    { f: 0.34, w: 0.145, topU: 0.098, botU: 0.02 },
    { f: 0.46, w: 0.105, topU: 0.072, botU: 0.022 },
    { f: 0.52, w: 0.055, topU: 0.048, botU: 0.024 },
  ];
  const rings: LocalLoftVertex[][] = stations.map((st, idx) => {
    const stripe = idx >= 1 && idx <= 2 ? accent : primary;
    return [
      { f: st.f, r: -st.w, u: st.botU, col: scaleRgb(primary, 0.7) },
      { f: st.f, r: -st.w * 0.88, u: st.topU, col: primary },
      { f: st.f, r: -st.w * 0.18, u: st.topU + 0.008, col: stripe },
      { f: st.f, r: st.w * 0.18, u: st.topU + 0.008, col: stripe },
      { f: st.f, r: st.w * 0.88, u: st.topU, col: primary },
      { f: st.f, r: st.w, u: st.botU, col: scaleRgb(primary, 0.7) },
    ];
  });
  car.loft(rings, PovMaterial.GlossCar, { capEnd: true });

  // Twin front rubber racing tires flanking the kart nose
  for (const side of [-1, 1] as const) {
    car.cylinder(
      [0.42, side * 0.145, 0.048],
      [0.42, side * 0.195, 0.048],
      0.036,
      0.036,
      10,
      rubber,
      PovMaterial.Paint,
    );
  }

  // Tilted steering column & circular steering wheel rim
  car.cylinder([0.33, 0, 0.078], [0.275, 0, 0.124], 0.01, 0.01, 8, chrome, PovMaterial.SteelTrack);
  const wheelPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    wheelPts.push([0.272 - sa * 0.026, ca * 0.056, 0.124 + sa * 0.044]);
  }
  car.tube(wheelPts, 0.008, 8, rubber, PovMaterial.Paint);
}

/**
 * Builds an aerodynamic exterior 3D train car (for all other moving trains visible across the park)
 * with ride-archetype-authentic silhouette, wheel bogies resting on the rails, and coupler drawbars.
 */
function buildExteriorTrainCar(
  car: CarLocalBuilder,
  archetype: PovCarArchetype,
  primary: Rgb3,
  trailing: boolean,
  railRiseTiles: number,
): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.7);
  const bogieCol: Rgb3 = [0.2, 0.22, 0.26];
  const seatCol: Rgb3 = [0.16, 0.18, 0.22];

  if (archetype === 'inverted') {
    const bogieU = Math.max(0.22, railRiseTiles - 0.005);
    // Overhead wheel bogie riding directly on the rails
    car.box(0, 0, bogieU, 0.13, 0.155, 0.024, bogieCol, PovMaterial.SteelTrack);
    // Twin curved steel hanger arms descending to the under-slung carriage
    for (const side of [-1, 1] as const) {
      car.tube(
        [
          [0, side * 0.12, bogieU - 0.01],
          [0, side * 0.12, 0.06],
        ],
        0.016,
        6,
        bogieCol,
        PovMaterial.SteelTrack,
      );
    }
    // Under-slung painted seat row & contoured OTSR arches
    car.box(0, 0, 0.015, 0.14, 0.16, 0.055, primary, PovMaterial.GlossCar);
    car.box(0.04, 0, 0.055, 0.08, 0.14, 0.032, seatCol, PovMaterial.Paint);
    return;
  }

  if (archetype === 'water-log') {
    const bark: Rgb3 = [0.46, 0.27, 0.14];
    const carved: Rgb3 = [0.68, 0.46, 0.26];
    const stations = [
      { f: -0.2, w: 0.11, u0: 0.015, u1: 0.095 },
      { f: -0.06, w: 0.145, u0: 0.015, u1: 0.105 },
      { f: 0.08, w: 0.145, u0: 0.015, u1: 0.105 },
      { f: 0.22, w: 0.075, u0: 0.025, u1: 0.115 },
    ];
    car.loft(
      stations.map((st) => [
        { f: st.f, r: -st.w * 0.7, u: st.u0, col: bark },
        { f: st.f, r: -st.w, u: (st.u0 + st.u1) * 0.55, col: bark },
        { f: st.f, r: -st.w * 0.85, u: st.u1, col: carved },
        { f: st.f, r: st.w * 0.85, u: st.u1, col: carved },
        { f: st.f, r: st.w, u: (st.u0 + st.u1) * 0.55, col: bark },
        { f: st.f, r: st.w * 0.7, u: st.u0, col: bark },
      ]),
      PovMaterial.WoodTrack,
      { capStart: true, capEnd: true },
    );
    return;
  }

  if (archetype === 'water-raft') {
    const ringPts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ringPts.push([Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.065]);
    }
    car.tube(ringPts, 0.036, 8, primary, PovMaterial.Paint);
    car.cylinder([0, 0, 0.025], [0, 0, 0.048], 0.12, 0.12, 10, seatCol, PovMaterial.Paint);
    return;
  }

  // Wheel bogies resting cleanly on the running rails + articulated coupler drawbar for trailing cars
  for (const axF of [-0.1, 0.1]) {
    car.box(axF, 0, 0.028, 0.026, 0.15, 0.016, bogieCol, PovMaterial.SteelTrack);
  }
  if (trailing) {
    car.box(0.22, 0, 0.042, 0.065, 0.022, 0.014, bogieCol, PovMaterial.SteelTrack);
  }

  const isMine = archetype === 'mine';
  const bodyMat = isMine ? PovMaterial.WoodTrack : PovMaterial.GlossCar;
  const bodyCol: Rgb3 = isMine ? mixRgb([0.5, 0.31, 0.16], primary, 0.25) : primary;
  const rearF = -0.175;
  const frontF = trailing ? 0.175 : 0.245;

  // Sculpted tapered exterior car shell (sleeker pointed nose on lead car, clean tub on trailing cars)
  const stations = trailing
    ? [
        { f: rearF, w: 0.155, topU: 0.128, botU: 0.036 },
        { f: 0, w: 0.164, topU: 0.132, botU: 0.036 },
        { f: frontF, w: 0.155, topU: 0.128, botU: 0.036 },
      ]
    : [
        { f: rearF, w: 0.158, topU: 0.13, botU: 0.036 },
        { f: 0.04, w: 0.165, topU: 0.134, botU: 0.036 },
        { f: 0.17, w: 0.14, topU: 0.11, botU: 0.036 },
        { f: frontF, w: 0.075, topU: 0.072, botU: 0.038 },
      ];

  car.loft(
    stations.map((st, idx) => {
      const midU = (st.botU + st.topU) * 0.56;
      const stripeCol = !isMine && idx >= 1 ? accent : bodyCol;
      return [
        { f: st.f, r: -st.w * 0.9, u: st.botU, col: darkBody },
        { f: st.f, r: -st.w, u: midU, col: bodyCol },
        { f: st.f, r: -st.w * 0.88, u: st.topU, col: bodyCol },
        { f: st.f, r: 0, u: st.topU + 0.01, col: stripeCol },
        { f: st.f, r: st.w * 0.88, u: st.topU, col: bodyCol },
        { f: st.f, r: st.w, u: midU, col: bodyCol },
        { f: st.f, r: st.w * 0.9, u: st.botU, col: darkBody },
      ];
    }),
    bodyMat,
    { capStart: true, capEnd: true },
  );

  // Dark seat interior & headrest bolster
  car.box(-0.02, 0, 0.136, 0.11, 0.125, 0.022, seatCol, PovMaterial.Paint);
  if (isMine && !trailing) {
    // Glowing brass headlamp on lead mine car
    car.cylinder(
      [0.21, 0, 0.092],
      [0.255, 0, 0.092],
      0.022,
      0.022,
      8,
      [1.0, 0.92, 0.62],
      PovMaterial.Emissive,
    );
  }
}

/**
 * Builds dynamic 3D meshes for:
 * 1. All other moving coaster cars/trains across the entire park (excluding the rider's entire train
 *    so trailing cars behind the rider's head never jitter or clip during head-look)
 * 2. The player's own ride-authentic sculpted 3D Front-Car Cockpit & Restraint (when `showCarOverlay` is true)
 */
export function buildDynamicCarsAndCockpitMesh(
  snapshot: Snapshot,
  splines: ReadonlyMap<number, PovTrackSpline>,
  activeFrame: PovCameraFrame | null,
  activeSpline: PovTrackSpline | null,
  activeLeadCarRowIndex: number,
  showCarOverlay: boolean,
): LitMeshData {
  const builder = new FloatBuilder(8192);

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

  // 1. All other cars/trains in the park (coupled smoothly with previous car's hintArc!)
  let prevCarRideId = -1;
  let prevCarArc: number | undefined;
  for (let i = 0; i < snapshot.cars.count; i++) {
    if (activeLeadCarRowIndex >= 0 && i >= activeLeadCarRowIndex && i < activeTrainEndExclusive) {
      prevCarRideId = -1;
      prevCarArc = undefined;
      continue;
    }
    const o = i * SNAPSHOT_STRIDE;
    const pose = decodeCarPose(data[o + 3]!);
    const spline = splines.get(pose.rideId);
    if (!spline) {
      prevCarRideId = -1;
      prevCarArc = undefined;
      continue;
    }

    const pt = worldToPov3D(data[o]!, data[o + 1]!, data[o + 2]!);
    const hint = pose.trailing && pose.rideId === prevCarRideId ? prevCarArc : undefined;
    const arc = projectPointOntoSpline(spline, pt, hint);
    prevCarRideId = pose.rideId;
    prevCarArc = arc;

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
    const archetype = povCarArchetype(spline.rideType, spline.style);
    const carBuilder = new CarLocalBuilder(
      builder,
      sample.position,
      sample.forward,
      sample.right,
      sample.up,
    );
    buildExteriorTrainCar(carBuilder, archetype, col, Boolean(pose.trailing), spline.railRiseTiles);
  }

  // 2. Ride-Authentic Sculpted 3D Front-Car Cockpit & Restraint (locked cleanly to car frame!)
  if (showCarOverlay && activeFrame && activeSpline) {
    const { position: pos, forward: F, right: R, up: U } = activeFrame;
    const col = defaultVehicleColor(activeSpline.rideId, activeSpline.vehicleColourIndex);
    const archetype = povCarArchetype(activeSpline.rideType, activeSpline.style);
    const carBuilder = new CarLocalBuilder(builder, pos, F, R, U);

    switch (archetype) {
      case 'inverted':
        buildInvertedCoasterCockpit(carBuilder, col, activeSpline.railRiseTiles);
        break;
      case 'water-log':
        buildLogFlumeCockpit(carBuilder);
        break;
      case 'water-raft':
        buildRiverRapidsCockpit(carBuilder, col);
        break;
      case 'water-boat':
        buildWaterBoatCockpit(carBuilder, col);
        break;
      case 'mine':
        buildMineTrainCockpit(carBuilder, col);
        break;
      case 'wood':
        buildWoodenCoasterCockpit(carBuilder, col);
        break;
      case 'kart':
        buildKartCockpit(carBuilder, col);
        break;
      case 'steel-otsr':
        buildSteelCockpit(carBuilder, col, true);
        break;
      case 'bobsled':
      case 'transport':
      case 'steel-lap':
      default:
        buildSteelCockpit(carBuilder, col, false);
        break;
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
  const maxDistSq = 175 * 175;
  const maxPeopleDistSq = 82 * 82;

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
        const ay = placement.groundZ / TILE_UNITS + PATH_DECK_PROP_LIFT;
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
          const key = rideHutSpriteKey(type, 'entrance', hut.facing, viewRot, style);
          const hutY =
            Math.max(
              hut.level,
              info[o + RideInfo.EntranceBaseLevel]!,
              map.heights[ey * map.width + ex] ?? 0,
            ) * LEVEL_TO_Y;
          builder.addSprite(pages, key, 0, ex + 0.5, hutY, ey + 0.5);
        }
      }
      if (flags & RideFlag.ExitPlaced) {
        const ex = info[o + RideInfo.ExitX]!;
        const ey = info[o + RideInfo.ExitY]!;
        if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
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
          const key = rideHutSpriteKey(type, 'exit', hut.facing, viewRot, style);
          const hutY =
            Math.max(
              hut.level,
              info[o + RideInfo.ExitBaseLevel]!,
              map.heights[ey * map.width + ex] ?? 0,
            ) * LEVEL_TO_Y;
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
  const guestOffset = new Float64Array(2);
  for (let i = 0; i < guests.count; i++) {
    const o = i * SNAPSHOT_STRIDE;
    const word = guests.data[o + 3]!;
    if (isRidingGuestRow(word)) continue;
    guestRenderOffset(snapshot.guestIds[i] ?? 0, word, guestOffset);
    const p = worldToPov3D(
      guests.data[o]! + guestOffset[0]!,
      guests.data[o + 1]! + guestOffset[1]!,
      guests.data[o + 2]!,
    );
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
      const ly = placement.groundZ / TILE_UNITS + PATH_DECK_PROP_LIFT + lampHeadOffset;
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
    if (!headHeight || !def) continue;
    const [cx, cy] = sceneryFootprintCenter(def, scData![o + 3]! & 3);
    const lx = scData![o]! + 0.5 + cx;
    const lz = scData![o + 1]! + 0.5 + cy;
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
