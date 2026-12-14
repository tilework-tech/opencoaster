import { TunnelCuts, cutTerrain } from './coaster-pov-tunnels';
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
import { BarrierId, barrierDefinition, isWatertightBarrierData } from '../sim/zoo/barriers';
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
import { aquariumMapGeometry, aquariumWaterSurfaceHeight } from './aquarium-water';
import { projectPointOntoSpline, samplePovSpline, worldToPov3D } from './coaster-pov-camera';
import type { PovCameraFrame, PovTrackSpline, PovTrackStyle, Vec3 } from './coaster-pov-camera';
import {
  indexedMeshHit,
  notePovClearance,
  PovClearanceField,
  type PovClearanceIgnore,
  type PovClearanceOptions,
} from './coaster-pov-clearance';
import { PATH_SURFACE_Z, pathAdditionPlacements } from './ground-anchor';
import { POV_WATER_LOOK } from './coaster-pov-water';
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
import {
  biomeHorizonColor,
  biomeHorizonHeight,
  detectPovHorizonBiome,
  islandColor,
  POV_TROPICAL_SEA_DROP,
  povHorizonIslands,
  povHorizonSkirtY,
  povIslandHeight,
  povOutsideDistance,
  temperateHorizonHeight,
  type PovHorizonBiome,
} from './coaster-pov-horizon';

export { detectPovHorizonBiome, type PovHorizonBiome } from './coaster-pov-horizon';
import {
  colorHifiCar,
  emitHifiCar,
  isHifiCarArchetype,
  type HifiCarArchetype,
  type HifiCarVariant,
  type ColoredCarMesh,
  type HifiLod,
} from './coaster-pov-vehicles';
import {
  getTrackKitModel,
  KIT_GRATING_BAY,
  kitMatrix,
  type TrackKitInstance,
  type TrackKitPart,
} from './coaster-pov-track-kit';

/** One detailed car drawn by the WebGL2 renderer from a GPU-resident baked model. */
export interface PovHifiCarInstance {
  arch: HifiCarArchetype;
  variant: HifiCarVariant;
  /** Wanted level of detail for its distance from the eye. */
  lod: HifiLod;
  color: readonly [number, number, number];
  pos: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** Level of detail for a car `dist` tiles from the eye. */
function hifiLodForDistance(dist: number): HifiLod {
  return dist < 0.9 ? 0 : dist < 4.5 ? 1 : 2;
}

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
  /** Non-temperate biome horizon ground outside the park (snow, sand, red rock, savanna, crags). */
  Countryside = 12,
  /** Tropical-coast horizon ocean plane. */
  Ocean = 13,
  /** Polyurethane wheel tyres, rubber boots and floor mats. */
  Rubber = 14,
  /** Vinyl/fabric seat upholstery and restraint foam. */
  Upholstery = 15,
  /** Bare, brushed or chromed metal (hubs, bolts, grab bars). */
  Metal = 16,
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

/**
 * Floats per 3D water vertex: pos(3) + normal(3) + meta(2: kind, depthFrac).
 * - `meta.x`: `PovWaterKind` (0=open top, 1=aquarium top, 2=aquarium water column, 3=aquarium dry glass, 4=exposed water side, 5=open sea)
 * - `meta.y`: normalized vertical depth fraction (`0.0` at top/waterline/meniscus -> `1.0` at bottom/floor)
 */
export const WATER_VERTEX_STRIDE = 8;

export const enum PovWaterKind {
  OpenTop = 0,
  AquariumTop = 1,
  AquariumColumn = 2,
  AquariumDryGlass = 3,
  ExposedSide = 4,
  /** Opaque open sea beyond the park edge (tropical-coast horizon). */
  OpenSea = 5,
}

export interface WaterMeshData {
  /** Interleaved pos(3) + normal(3) + meta(2) per vertex (`WATER_VERTEX_STRIDE` floats). */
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

  /** Vertices written so far. */
  get vertexCount(): number {
    return this.len / LIT_VERTEX_STRIDE;
  }

  /** Live vertex storage (valid up to `vertexCount`). */
  get data(): Float32Array {
    return this.buf;
  }

  /** Drops every vertex written after `vertexCount` was `mark`. */
  rewind(mark: number): void {
    this.len = Math.min(this.len, mark * LIT_VERTEX_STRIDE);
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

  /**
   * Emits a smooth `sides`-sided cylindrical tube with radial per-vertex normals joining
   * end-frame A `(rA, uA)` seamlessly to end-frame B `(rB, uB)` for silky-smooth tubular coaster rails!
   */
  pushSweptCylinder(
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
    radW: number,
    radH: number,
    sides: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void {
    this.ensure(sides * 6 * LIT_VERTEX_STRIDE);
    const step = (Math.PI * 2) / sides;
    for (let i = 0; i < sides; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const nA0x = rAx * c0 + uAx * s0;
      const nA0y = rAy * c0 + uAy * s0;
      const nA0z = rAz * c0 + uAz * s0;
      const nA1x = rAx * c1 + uAx * s1;
      const nA1y = rAy * c1 + uAy * s1;
      const nA1z = rAz * c1 + uAz * s1;

      const nB0x = rBx * c0 + uBx * s0;
      const nB0y = rBy * c0 + uBy * s0;
      const nB0z = rBz * c0 + uBz * s0;
      const nB1x = rBx * c1 + uBx * s1;
      const nB1y = rBy * c1 + uBy * s1;
      const nB1z = rBz * c1 + uBz * s1;

      const pA0x = ax + rAx * (c0 * radW) + uAx * (s0 * radH);
      const pA0y = ay + rAy * (c0 * radW) + uAy * (s0 * radH);
      const pA0z = az + rAz * (c0 * radW) + uAz * (s0 * radH);
      const pA1x = ax + rAx * (c1 * radW) + uAx * (s1 * radH);
      const pA1y = ay + rAy * (c1 * radW) + uAy * (s1 * radH);
      const pA1z = az + rAz * (c1 * radW) + uAz * (s1 * radH);

      const pB0x = bx + rBx * (c0 * radW) + uBx * (s0 * radH);
      const pB0y = by + rBy * (c0 * radW) + uBy * (s0 * radH);
      const pB0z = bz + rBz * (c0 * radW) + uBz * (s0 * radH);
      const pB1x = bx + rBx * (c1 * radW) + uBx * (s1 * radH);
      const pB1y = by + rBy * (c1 * radW) + uBy * (s1 * radH);
      const pB1z = bz + rBz * (c1 * radW) + uBz * (s1 * radH);

      // Subtle cylindrical underside ambient shading for rich 3D tube depth
      const sh0 = 0.88 + 0.12 * s0;
      const sh1 = 0.88 + 0.12 * s1;

      this.pushVertex(pA0x, pA0y, pA0z, nA0x, nA0y, nA0z, r * sh0, g * sh0, b * sh0, mat);
      this.pushVertex(pA1x, pA1y, pA1z, nA1x, nA1y, nA1z, r * sh1, g * sh1, b * sh1, mat);
      this.pushVertex(pB1x, pB1y, pB1z, nB1x, nB1y, nB1z, r * sh1, g * sh1, b * sh1, mat);

      this.pushVertex(pA0x, pA0y, pA0z, nA0x, nA0y, nA0z, r * sh0, g * sh0, b * sh0, mat);
      this.pushVertex(pB1x, pB1y, pB1z, nB1x, nB1y, nB1z, r * sh1, g * sh1, b * sh1, mat);
      this.pushVertex(pB0x, pB0y, pB0z, nB0x, nB0y, nB0z, r * sh0, g * sh0, b * sh0, mat);
    }
  }

  /** Emits a smooth `sides`-sided tapered cylinder with radial normals between two 3D points. */
  pushCylinder(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radA: number,
    radB: number,
    sides: number,
    r: number,
    g: number,
    b: number,
    mat: number,
    capEnds = false,
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    const fx = dx / len;
    const fy = dy / len;
    const fz = dz / len;
    const refX = Math.abs(fy) < 0.9 ? 0 : 1;
    const refY = Math.abs(fy) < 0.9 ? 1 : 0;
    const refZ = 0;
    let ux = fy * refZ - fz * refY;
    let uy = fz * refX - fx * refZ;
    let uz = fx * refY - fy * refX;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    const vx = fy * uz - fz * uy;
    const vy = fz * ux - fx * uz;
    const vz = fx * uy - fy * ux;

    this.ensure(sides * (capEnds ? 12 : 6) * LIT_VERTEX_STRIDE);
    const step = (Math.PI * 2) / sides;
    for (let i = 0; i < sides; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const n0x = ux * c0 + vx * s0;
      const n0y = uy * c0 + vy * s0;
      const n0z = uz * c0 + vz * s0;
      const n1x = ux * c1 + vx * s1;
      const n1y = uy * c1 + vy * s1;
      const n1z = uz * c1 + vz * s1;

      const pA0x = ax + n0x * radA;
      const pA0y = ay + n0y * radA;
      const pA0z = az + n0z * radA;
      const pA1x = ax + n1x * radA;
      const pA1y = ay + n1y * radA;
      const pA1z = az + n1z * radA;
      const pB0x = bx + n0x * radB;
      const pB0y = by + n0y * radB;
      const pB0z = bz + n0z * radB;
      const pB1x = bx + n1x * radB;
      const pB1y = by + n1y * radB;
      const pB1z = bz + n1z * radB;

      this.pushVertex(pA0x, pA0y, pA0z, n0x, n0y, n0z, r, g, b, mat);
      this.pushVertex(pA1x, pA1y, pA1z, n1x, n1y, n1z, r, g, b, mat);
      this.pushVertex(pB1x, pB1y, pB1z, n1x, n1y, n1z, r, g, b, mat);

      this.pushVertex(pA0x, pA0y, pA0z, n0x, n0y, n0z, r, g, b, mat);
      this.pushVertex(pB1x, pB1y, pB1z, n1x, n1y, n1z, r, g, b, mat);
      this.pushVertex(pB0x, pB0y, pB0z, n0x, n0y, n0z, r, g, b, mat);

      if (capEnds) {
        this.pushVertex(ax, ay, az, -fx, -fy, -fz, r * 0.85, g * 0.85, b * 0.85, mat);
        this.pushVertex(pA1x, pA1y, pA1z, -fx, -fy, -fz, r * 0.85, g * 0.85, b * 0.85, mat);
        this.pushVertex(pA0x, pA0y, pA0z, -fx, -fy, -fz, r * 0.85, g * 0.85, b * 0.85, mat);

        this.pushVertex(bx, by, bz, fx, fy, fz, r * 1.02, g * 1.02, b * 1.02, mat);
        this.pushVertex(pB0x, pB0y, pB0z, fx, fy, fz, r * 1.02, g * 1.02, b * 1.02, mat);
        this.pushVertex(pB1x, pB1y, pB1z, fx, fy, fz, r * 1.02, g * 1.02, b * 1.02, mat);
      }
    }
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

/**
 * Evaluates the horizon landscape elevation outside the park boundary `[0..w]×[0..h]` for the
 * park's horizon biome (detected from `map` when not given).
 */
export function countrysideElevationAt3D(
  map: MapData,
  wx: number,
  wz: number,
  biome: PovHorizonBiome = detectPovHorizonBiome(map),
): number {
  const skirtY = povHorizonSkirtY(map, LEVEL_TO_Y);
  if (biome === 'temperate') return temperateHorizonHeight(map.width, map.height, skirtY, wx, wz);
  return biomeHorizonHeight(biome, map.width, map.height, skirtY, wx, wz);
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

/**
 * Fast fingerprint of water levels, terrain heights/slopes, and Aquarium Glass barriers so live
 * tank wall placement/removal or water-level edits immediately rebuild 3D POV water volumes.
 */
export function waterLayoutFingerprint(map: MapData): string {
  const tiles = map.width * map.height;
  let hash = Math.imul(map.width, 2654435761) ^ Math.imul(map.height, 2246822519);
  const heights = map.heights;
  const slope = map.slope;
  const water = map.waterLevel;
  for (let i = 0; i < tiles; i++) {
    const v =
      (heights[i]! & 0xff) | ((slope[i]! & 0x0f) << 8) | (((water ? water[i]! : 0) & 0xff) << 12);
    hash = Math.imul(hash ^ v, 16777619);
  }
  const scData = map.sceneryElements;
  const scCount = Math.min(map.sceneryCount ?? 0, scData ? Math.floor(scData.length / 5) : 0);
  let glassCount = 0;
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const rawId = scData![o + 4]!;
    if (rawId >= 0) continue;
    const data = -rawId - 1;
    if (!isWatertightBarrierData(data)) continue;
    glassCount++;
    hash = Math.imul(hash ^ scData![o]!, 16777619);
    hash = Math.imul(hash ^ scData![o + 1]!, 16777619);
    hash = Math.imul(hash ^ scData![o + 2]!, 16777619);
    hash = Math.imul(hash ^ (scData![o + 3]! & 3), 16777619);
    hash = Math.imul(hash ^ rawId, 16777619);
  }
  return `${map.width}x${map.height}:${glassCount}:${hash >>> 0}`;
}

/** Concentric ring distances (tiles outside the park) of the non-temperate biome horizon. */
const BIOME_RING_DISTS: readonly number[] = (() => {
  const near = [0, 2, 4.5, 8, 12, 17, 23, 30, 38];
  for (let d = 47; d <= 220; d += 9) near.push(d);
  return near;
})();
const BIOME_SIDE_SEGS = 64;

/**
 * Emits the biome horizon outside the park: a dense ring heightfield (snowdrifts and alpine
 * peaks, dunes and mesas, beach and seabed, savanna kopjes, or highland crags), plus the
 * tropical-coast ocean plane and its distant jungle islands.
 */
function appendBiomeHorizon(
  builder: FloatBuilder,
  w: number,
  h: number,
  biome: PovHorizonBiome,
  skirtY: number,
  skirt: readonly [number, number, number],
): void {
  const heightAt = (x: number, z: number): number => biomeHorizonHeight(biome, w, h, skirtY, x, z);
  const normalAt = (x: number, z: number): Vec3 => {
    const eps = 1.5;
    const nx = heightAt(x - eps, z) - heightAt(x + eps, z);
    const nz = heightAt(x, z - eps) - heightAt(x, z + eps);
    const ny = 2 * eps;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    return { x: nx * inv, y: ny * inv, z: nz * inv };
  };
  const ringPoint = (ringD: number, side: number, u: number): [number, number] => {
    const x0 = -ringD;
    const x1 = w + ringD;
    const z0 = -ringD;
    const z1 = h + ringD;
    if (side === 0) return [x0 + (x1 - x0) * u, z0];
    if (side === 1) return [x1, z0 + (z1 - z0) * u];
    if (side === 2) return [x1 - (x1 - x0) * u, z1];
    return [x0, z1 - (z1 - z0) * u];
  };

  // Shared ring-vertex grid so neighbouring quads reuse identical positions, normals & colours
  const rings = BIOME_RING_DISTS.length;
  const perRing = 4 * BIOME_SIDE_SEGS;
  const grid = new Float32Array(rings * perRing * 9);
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < perRing; k++) {
      const side = Math.floor(k / BIOME_SIDE_SEGS);
      const u = (k % BIOME_SIDE_SEGS) / BIOME_SIDE_SEGS;
      const [x, z] = ringPoint(BIOME_RING_DISTS[r]!, side, u);
      const y = heightAt(x, z);
      const n = normalAt(x, z);
      const c = biomeHorizonColor(biome, w, h, skirtY, x, z, y, n.y);
      // Blend from the park's own perimeter ground into the biome palette (no boundary seam)
      const blend = Math.min(1, povOutsideDistance(w, h, x, z) / 10);
      const o = (r * perRing + k) * 9;
      grid[o] = x;
      grid[o + 1] = y;
      grid[o + 2] = z;
      grid[o + 3] = n.x;
      grid[o + 4] = n.y;
      grid[o + 5] = n.z;
      grid[o + 6] = skirt[0] + (c[0] - skirt[0]) * blend;
      grid[o + 7] = skirt[1] + (c[1] - skirt[1]) * blend;
      grid[o + 8] = skirt[2] + (c[2] - skirt[2]) * blend;
    }
  }
  const pushGrid = (r: number, k: number): void => {
    const o = (r * perRing + (k % perRing)) * 9;
    builder.pushVertex(
      grid[o]!,
      grid[o + 1]!,
      grid[o + 2]!,
      grid[o + 3]!,
      grid[o + 4]!,
      grid[o + 5]!,
      grid[o + 6]!,
      grid[o + 7]!,
      grid[o + 8]!,
      PovMaterial.Countryside,
    );
  };
  for (let r = 0; r < rings - 1; r++) {
    for (let k = 0; k < perRing; k++) {
      pushGrid(r, k);
      pushGrid(r, k + 1);
      pushGrid(r + 1, k + 1);
      pushGrid(r, k);
      pushGrid(r + 1, k + 1);
      pushGrid(r + 1, k);
    }
  }

  if (biome === 'tundra' || biome === 'highland') {
    appendConiferStands(builder, w, h, biome, skirtY, heightAt, ringPoint);
    return;
  }
  if (biome !== 'tropical-coast') return;

  // Wide shimmering turquoise ocean plane: shallow lagoon tint at the beach deepening offshore
  const seaY = skirtY - POV_TROPICAL_SEA_DROP;
  const oceanRings = [1.2, 6, 12, 22, 36, 56, 84, 120, 165, 220];
  const oceanSegs = 24;
  const oceanColor = (d: number): [number, number, number] => {
    const t = Math.min(1, Math.max(0, (d - 4) / 60));
    return [0.15 + (0.03 - 0.15) * t, 0.68 + (0.42 - 0.68) * t, 0.68 + (0.56 - 0.68) * t];
  };
  for (let r = 0; r < oceanRings.length - 1; r++) {
    const d0 = oceanRings[r]!;
    const d1 = oceanRings[r + 1]!;
    const c0 = oceanColor(d0);
    const c1 = oceanColor(d1);
    for (let side = 0; side < 4; side++) {
      for (let s = 0; s < oceanSegs; s++) {
        const [ax, az] = ringPoint(d0, side, s / oceanSegs);
        const [bx, bz] = ringPoint(d0, side, (s + 1) / oceanSegs);
        const [cx, cz] = ringPoint(d1, side, (s + 1) / oceanSegs);
        const [dx, dz] = ringPoint(d1, side, s / oceanSegs);
        const m = PovMaterial.Ocean;
        builder.pushVertex(ax, seaY, az, 0, 1, 0, c0[0], c0[1], c0[2], m);
        builder.pushVertex(bx, seaY, bz, 0, 1, 0, c0[0], c0[1], c0[2], m);
        builder.pushVertex(cx, seaY, cz, 0, 1, 0, c1[0], c1[1], c1[2], m);
        builder.pushVertex(ax, seaY, az, 0, 1, 0, c0[0], c0[1], c0[2], m);
        builder.pushVertex(cx, seaY, cz, 0, 1, 0, c1[0], c1[1], c1[2], m);
        builder.pushVertex(dx, seaY, dz, 0, 1, 0, c1[0], c1[1], c1[2], m);
      }
    }
  }

  // Distant lush emerald-jungle volcanic islands & atolls on the far horizon
  const radialSteps = 14;
  const angSteps = 40;
  for (const island of povHorizonIslands(w, h)) {
    const reach = island.radius * 1.35;
    const islandY = (x: number, z: number): number => seaY + povIslandHeight(island, x, z);
    const vert = (
      ri: number,
      ai: number,
    ): [number, number, number, Vec3, [number, number, number]] => {
      const rr = (ri / radialSteps) * reach;
      const a = (ai / angSteps) * Math.PI * 2;
      const x = island.x + Math.cos(a) * rr;
      const z = island.z + Math.sin(a) * rr;
      const y = islandY(x, z);
      const eps = 0.9;
      const nx = islandY(x - eps, z) - islandY(x + eps, z);
      const nz = islandY(x, z - eps) - islandY(x, z + eps);
      const inv = 1 / (Math.hypot(nx, 2 * eps, nz) || 1);
      const n: Vec3 = { x: nx * inv, y: 2 * eps * inv, z: nz * inv };
      return [x, y, z, n, islandColor(y - seaY, island.peak, n.y)];
    };
    const push = (v: ReturnType<typeof vert>): void =>
      builder.pushVertex(
        v[0],
        v[1],
        v[2],
        v[3].x,
        v[3].y,
        v[3].z,
        v[4][0],
        v[4][1],
        v[4][2],
        PovMaterial.Countryside,
      );
    for (let ri = 0; ri < radialSteps; ri++) {
      for (let ai = 0; ai < angSteps; ai++) {
        const a = vert(ri, ai);
        const b = vert(ri, ai + 1);
        const c = vert(ri + 1, ai + 1);
        const d = vert(ri + 1, ai);
        push(a);
        push(b);
        push(c);
        push(a);
        push(c);
        push(d);
      }
    }
  }
}

/**
 * Solid valley stands of dark spruce for tundra (snow-dusted crowns) and highland horizons:
 * reads cleanly at distance where alpha-card conifer LODs thin out.
 */
function appendConiferStands(
  builder: FloatBuilder,
  w: number,
  h: number,
  biome: 'tundra' | 'highland',
  skirtY: number,
  heightAt: (x: number, z: number) => number,
  ringPoint: (ringD: number, side: number, u: number) => [number, number],
): void {
  const maxRise = biome === 'tundra' ? 6 : 4;
  const needle: [number, number, number] =
    biome === 'tundra' ? [0.13, 0.19, 0.2] : [0.11, 0.17, 0.14];
  const snow: [number, number, number] = [0.86, 0.9, 0.95];
  const segs = 8;
  const pushCone = (
    cx: number,
    cz: number,
    baseY: number,
    rad: number,
    height: number,
    snowTop: number,
    shade: number,
  ) => {
    const tipY = baseY + height;
    const slope = rad / Math.hypot(rad, height);
    const top: [number, number, number] = [
      needle[0] + (snow[0] - needle[0]) * snowTop,
      needle[1] + (snow[1] - needle[1]) * snowTop,
      needle[2] + (snow[2] - needle[2]) * snowTop,
    ];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const ny = slope;
      const nr = Math.sqrt(Math.max(0, 1 - ny * ny));
      builder.pushVertex(
        cx + Math.cos(a0) * rad,
        baseY,
        cz + Math.sin(a0) * rad,
        Math.cos(a0) * nr,
        ny,
        Math.sin(a0) * nr,
        needle[0] * shade,
        needle[1] * shade,
        needle[2] * shade,
        PovMaterial.Terrain,
      );
      builder.pushVertex(
        cx + Math.cos(a1) * rad,
        baseY,
        cz + Math.sin(a1) * rad,
        Math.cos(a1) * nr,
        ny,
        Math.sin(a1) * nr,
        needle[0] * shade,
        needle[1] * shade,
        needle[2] * shade,
        PovMaterial.Terrain,
      );
      builder.pushVertex(
        cx,
        tipY,
        cz,
        Math.cos(am) * nr,
        ny,
        Math.sin(am) * nr,
        top[0] * shade,
        top[1] * shade,
        top[2] * shade,
        PovMaterial.Terrain,
      );
    }
  };
  for (const band of [16, 30, 48, 70]) {
    const standsPerSide = band < 40 ? 12 : 10;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < standsPerSide; k++) {
        const hs = tileHash(side * 131 + k * 17, band * 11 + 3);
        if (hs < 0.3) continue;
        const u = (k + 0.1 + hs * 0.8) / standsPerSide;
        const dJit = band + (tileHash(k * 29, band + side * 61) - 0.5) * band * 0.3;
        const [sx, sz] = ringPoint(dJit, side, u);
        const trees = 4 + Math.floor(tileHash(k, side + band) * 5);
        for (let t = 0; t < trees; t++) {
          const ht = tileHash(t * 13 + k, side * 7 + band);
          const ang = ht * Math.PI * 2 + t * 2.4;
          const rr = 0.6 + t * 0.7;
          const cx = sx + Math.cos(ang) * rr;
          const cz = sz + Math.sin(ang) * rr;
          if (povOutsideDistance(w, h, cx, cz) < 3) continue;
          const ground = heightAt(cx, cz);
          if (ground - skirtY > maxRise) continue;
          const scale = (band < 40 ? 1.2 : 1.7) * (0.75 + ht * 0.5);
          const shade = 0.85 + tileHash(t, k + band) * 0.3;
          const snowTop = biome === 'tundra' ? 0.75 : 0.0;
          // Two stacked tiers for a layered spruce silhouette
          pushCone(cx, cz, ground - 0.2, 0.95 * scale, 2.6 * scale, snowTop * 0.6, shade);
          pushCone(cx, cz, ground + 1.3 * scale, 0.68 * scale, 2.4 * scale, snowTop, shade);
        }
      }
    }
  }
}

/** Turf materials replaced by the biome's lake-bed sediment where they lie under open water. */
const SUBMERGED_TURF: ReadonlySet<string> = new Set([
  'grass',
  'meadow',
  'savanna-grass',
  'rainforest-floor',
]);

function appendTerrainGeometry(
  builder: FloatBuilder,
  map: MapData,
  includeFallbackBarriers: boolean,
  getHex: (hex: string) => [number, number, number],
  biome: PovHorizonBiome,
  tunnels?: TunnelCuts,
): void {
  for (const face of tunnels?.faces ?? []) {
    const [a, b, c, d] = face.corners;
    builder.pushQuad(...a, ...b, ...c, ...d, ...face.color, PovMaterial.Masonry);
  }
  const tris = terrainMeshTriangles(0);
  const water = map.waterLevel;
  const aquariumGeo = water ? aquariumMapGeometry(map) : null;
  const bedRgb = POV_WATER_LOOK[biome].bed;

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
      // Turf does not grow on a lake bed: submerged grass reads as silt or sand instead, so
      // shallow water never shows a green lawn through it (aquarium tank floors keep their own)
      const submergedTurf =
        water !== undefined &&
        water[idx]! > h &&
        SUBMERGED_TURF.has(mat.key) &&
        !(aquariumGeo!.hasTanks && aquariumGeo!.tankTiles[idx] === 1);
      const baseRgb = submergedTurf ? bedRgb : getHex(mat.color);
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

      const cuts = tunnels?.tiles.get(idx);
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
        if (cuts) {
          for (const part of cutTerrain(
            [
              [ax, ay, az],
              [bx, by, bz],
              [cx, cy, cz],
            ],
            cuts,
          )) {
            if (ny < 0) part.reverse();
            for (let i = 2; i < part.length; i++)
              builder.pushTri(...part[0], ...part[i - 1], ...part[i], r, g, b, PovMaterial.Terrain);
          }
        } else if (ny >= 0) {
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
        if (cuts) {
          for (const part of cutTerrain(
            [
              [sx, syTop, sz],
              [ex, eyTop, ez],
              [ex, eyBot, ez],
              [sx, syBot, sz],
            ],
            cuts,
          ))
            for (let i = 2; i < part.length; i++)
              builder.pushTri(
                ...part[0],
                ...part[i - 1],
                ...part[i],
                edgeRgb[0] * 0.9,
                edgeRgb[1] * 0.9,
                edgeRgb[2] * 0.9,
                PovMaterial.Cliff,
                normal,
              );
          continue;
        }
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

  if (biome !== 'temperate') {
    appendBiomeHorizon(builder, w, h, biome, skirtY, [skirtR, skirtG, skirtB]);
    appendFallbackBarriers(builder, map, includeFallbackBarriers);
    return;
  }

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

  // Far-horizon hazy treeline ridges (near/mid countryside hills at 8..60 tiles now use real GPU-instanced trees!)
  const emitCountrysideTreeClump = (
    cx: number,
    cz: number,
    rad: number,
    height: number,
    seed: number,
  ) => {
    const baseY = countrysideHeight(cx, cz) - 0.65;
    const isDarkWood = seed > 0.58;
    const segs = 12;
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

  for (const bandDist of [84]) {
    const clumpsPerSide = 14;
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

  appendFallbackBarriers(builder, map, includeFallbackBarriers);
}

function appendFallbackBarriers(
  builder: FloatBuilder,
  map: MapData,
  includeFallbackBarriers: boolean,
): void {
  // Zoo exhibit perimeter barriers fallback (skipped once detailed 3D zooWallMesh barriers are loaded)
  const scData = includeFallbackBarriers ? map.sceneryElements : undefined;
  const scCount = includeFallbackBarriers
    ? Math.min(map.sceneryCount ?? 0, scData ? scData.length / 5 : 0)
    : 0;
  for (let i = 0; i < scCount; i++) {
    const o = i * 5;
    const rawId = scData![o + 4]!;
    if (rawId >= 0) continue;
    const barrierData = -rawId - 1;
    const def = barrierDefinition(barrierData);
    if (!def) continue;
    const barrierId = def.id;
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

    if (isWatertightBarrierData(barrierData)) {
      // Leave Aquarium Glass interior open so translucent 3D tank water & marine life show cleanly!
      const aqH = def.height * LEVEL_TO_Y;
      const upVec: Vec3 = { x: 0, y: 1, z: 0 };
      // Bottom curb + top stainless coping rail + flanking posts
      builder.pushOrientedBox(
        { x: cx, y: y0 + 0.025, z: cz },
        rightVec,
        upVec,
        fwdVec,
        0.5,
        0.025,
        0.024,
        0.42,
        0.47,
        0.53,
        PovMaterial.SteelTrack,
      );
      builder.pushOrientedBox(
        { x: cx, y: y0 + aqH, z: cz },
        rightVec,
        upVec,
        fwdVec,
        0.5,
        0.02,
        0.024,
        0.64,
        0.71,
        0.78,
        PovMaterial.SteelTrack,
      );
      for (const s of [-0.44, 0.44]) {
        builder.pushOrientedBox(
          { x: cx + rightVec.x * s, y: y0 + aqH * 0.5, z: cz + rightVec.z * s },
          rightVec,
          upVec,
          fwdVec,
          0.032,
          aqH * 0.5,
          0.032,
          0.56,
          0.63,
          0.71,
          PovMaterial.SteelTrack,
        );
      }
      continue;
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
export function buildTerrainMesh(
  map: MapData,
  includeFallbackBarriers = true,
  biome: PovHorizonBiome = detectPovHorizonBiome(map),
  splines?: ReadonlyMap<number, PovTrackSpline>,
): LitMeshData {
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
  appendTerrainGeometry(
    builder,
    map,
    includeFallbackBarriers,
    getHex,
    biome,
    splines ? new TunnelCuts(map, splines.values()) : undefined,
  );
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
  biome: PovHorizonBiome = detectPovHorizonBiome(map),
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
  appendTerrainGeometry(builder, map, includeFallbackBarriers, getHex, biome);
  appendPathsGeometry(builder, map, getHex);
  return builder.finish();
}

const AQUARIUM_GLASS_INSET = 0.04;
const WATER_EDGE_CORNERS: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 3],
  [3, 0],
  [0, 1],
];

class WaterFloatBuilder {
  private buf: Float32Array;
  private len = 0;

  constructor(initialCapacity = 512) {
    this.buf = new Float32Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let next = Math.max(256, this.buf.length * 2);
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
    kind: PovWaterKind,
    depthFrac: number,
  ): void {
    this.ensure(WATER_VERTEX_STRIDE);
    const o = this.len;
    this.buf[o] = x;
    this.buf[o + 1] = y;
    this.buf[o + 2] = z;
    this.buf[o + 3] = nx;
    this.buf[o + 4] = ny;
    this.buf[o + 5] = nz;
    this.buf[o + 6] = kind;
    this.buf[o + 7] = depthFrac;
    this.len = o + WATER_VERTEX_STRIDE;
  }

  pushQuad(
    ax: number,
    ay: number,
    az: number,
    da: number,
    bx: number,
    by: number,
    bz: number,
    db: number,
    cx: number,
    cy: number,
    cz: number,
    dc: number,
    dx: number,
    dy: number,
    dz: number,
    dd: number,
    nx: number,
    ny: number,
    nz: number,
    kind: PovWaterKind,
  ): void {
    this.pushVertex(ax, ay, az, nx, ny, nz, kind, da);
    this.pushVertex(bx, by, bz, nx, ny, nz, kind, db);
    this.pushVertex(cx, cy, cz, nx, ny, nz, kind, dc);

    this.pushVertex(ax, ay, az, nx, ny, nz, kind, da);
    this.pushVertex(cx, cy, cz, nx, ny, nz, kind, dc);
    this.pushVertex(dx, dy, dz, nx, ny, nz, kind, dd);
  }

  get floatLength(): number {
    return this.len;
  }

  copyInto(target: Float32Array, offset: number): number {
    if (this.len === 0) return offset;
    target.set(this.buf.subarray(0, this.len), offset);
    return offset + this.len;
  }
}

/**
 * Builds full 3D translucent water volumes from `map.waterLevel` and `AquariumGlass` walls:
 * 1. Vertical Aquarium underwater water columns + exposed stepped/waterfall vertical water sides
 * 2. Horizontal lake, pond & Aquarium top surfaces (clamped flush to Aquarium glass wall planes)
 * 3. Vertical upper dry Aquarium acrylic glass panes (both above waterlines and on dry tanks)
 */
export function buildWaterMesh(map: MapData): WaterMeshData {
  const wl = map.waterLevel;
  const aquariumGeo = aquariumMapGeometry(map);
  if (!wl && !aquariumGeo.hasTanks) {
    return { vertices: new Float32Array(0), vertexCount: 0 };
  }

  const w = map.width;
  const h = map.height;

  // Map owning tile edges (`tile * 4 + edge`) for exact glass-plane clamping & mitered tank corners
  const ownGlassEdges = new Set<number>();
  if (aquariumGeo.hasTanks) {
    for (const wall of aquariumGeo.glassWalls) {
      ownGlassEdges.add(wall.tile * 4 + wall.edge);
    }
  }

  // Three static blend layers packed into one single GPU draw call:
  // 1) Underwater vertical water columns & exposed water steps
  // 2) Horizontal water top surfaces (drawn over far inner tank walls from oblique views)
  // 3) Upper dry acrylic glass panes (subtle glint above waterlines & on dry tanks)
  const verticalWater = new WaterFloatBuilder(512);
  const topSurfaces = new WaterFloatBuilder(1024);
  const dryGlassPanes = new WaterFloatBuilder(512);

  // A. Aquarium Glass vertical water columns & dry acrylic glass panes
  if (aquariumGeo.hasTanks) {
    for (const wall of aquariumGeo.glassWalls) {
      let ax: number;
      let az: number;
      let bx: number;
      let bz: number;
      let nx: number;
      let nz: number;

      if (wall.edge === 0) {
        ax = wall.x + 1 - AQUARIUM_GLASS_INSET;
        bx = ax;
        az = wall.y + (ownGlassEdges.has(wall.tile * 4 + 3) ? AQUARIUM_GLASS_INSET : 0);
        bz = wall.y + 1 - (ownGlassEdges.has(wall.tile * 4 + 1) ? AQUARIUM_GLASS_INSET : 0);
        nx = 1;
        nz = 0;
      } else if (wall.edge === 1) {
        az = wall.y + 1 - AQUARIUM_GLASS_INSET;
        bz = az;
        ax = wall.x + (ownGlassEdges.has(wall.tile * 4 + 2) ? AQUARIUM_GLASS_INSET : 0);
        bx = wall.x + 1 - (ownGlassEdges.has(wall.tile * 4 + 0) ? AQUARIUM_GLASS_INSET : 0);
        nx = 0;
        nz = 1;
      } else if (wall.edge === 2) {
        ax = wall.x + AQUARIUM_GLASS_INSET;
        bx = ax;
        az = wall.y + (ownGlassEdges.has(wall.tile * 4 + 3) ? AQUARIUM_GLASS_INSET : 0);
        bz = wall.y + 1 - (ownGlassEdges.has(wall.tile * 4 + 1) ? AQUARIUM_GLASS_INSET : 0);
        nx = -1;
        nz = 0;
      } else {
        az = wall.y + AQUARIUM_GLASS_INSET;
        bz = az;
        ax = wall.x + (ownGlassEdges.has(wall.tile * 4 + 2) ? AQUARIUM_GLASS_INSET : 0);
        bx = wall.x + 1 - (ownGlassEdges.has(wall.tile * 4 + 0) ? AQUARIUM_GLASS_INSET : 0);
        nx = 0;
        nz = -1;
      }

      // Orient normal outward away from the flooded tank tile
      if (wall.waterLevel > wall.base && wall.waterTile !== wall.tile) {
        nx = -nx;
        nz = -nz;
      }

      const slope = map.slope[wall.tile] ?? 0;
      const floorA = slope !== 0 ? terrainHeightAt3D(map, ax, az) : wall.base * LEVEL_TO_Y;
      const floorB = slope !== 0 ? terrainHeightAt3D(map, bx, bz) : wall.base * LEVEL_TO_Y;
      const spanY = Math.max(0.1, (wall.clear - wall.base) * LEVEL_TO_Y);
      const botA = floorA + 0.028;
      const botB = floorB + 0.028;
      const topA = floorA + spanY - 0.015;
      const topB = floorB + spanY - 0.015;

      const hasWater = wall.waterLevel > wall.base;
      const surfaceY = hasWater ? aquariumWaterSurfaceHeight(wall.waterLevel) * LEVEL_TO_Y : -1;
      const splitA = hasWater ? Math.max(botA, Math.min(topA, surfaceY)) : botA;
      const splitB = hasWater ? Math.max(botB, Math.min(topB, surfaceY)) : botB;

      if (hasWater && (splitA > botA + 1e-4 || splitB > botB + 1e-4)) {
        verticalWater.pushQuad(
          ax,
          splitA,
          az,
          0,
          bx,
          splitB,
          bz,
          0,
          bx,
          botB,
          bz,
          1,
          ax,
          botA,
          az,
          1,
          nx,
          0,
          nz,
          PovWaterKind.AquariumColumn,
        );
      }

      if (topA > splitA + 1e-4 || topB > splitB + 1e-4) {
        dryGlassPanes.pushQuad(
          ax,
          topA,
          az,
          0,
          bx,
          topB,
          bz,
          0,
          bx,
          splitB,
          bz,
          1,
          ax,
          splitA,
          az,
          1,
          nx,
          0,
          nz,
          PovWaterKind.AquariumDryGlass,
        );
      }
    }
  }

  // B. Horizontal water top surfaces + C. Exposed non-aquarium vertical water sides
  if (wl) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const water = wl[idx]!;
        if (water <= map.heights[idx]!) continue;

        const isTank = aquariumGeo.hasTanks && aquariumGeo.tankTiles[idx] === 1;
        const topH = aquariumWaterSurfaceHeight(water);
        const wy = topH * LEVEL_TO_Y;

        let x0 = x;
        let x1 = x + 1;
        let z0 = y;
        let z1 = y + 1;
        if (isTank) {
          // Clamp horizontal tank surface flush to AquariumGlass wall planes (zero outer lip overhang!)
          if (ownGlassEdges.has(idx * 4 + 2)) {
            x0 = x + AQUARIUM_GLASS_INSET;
          } else if (x > 0 && ownGlassEdges.has((idx - 1) * 4 + 0)) {
            x0 = x - AQUARIUM_GLASS_INSET;
          }
          if (ownGlassEdges.has(idx * 4 + 0)) {
            x1 = x + 1 - AQUARIUM_GLASS_INSET;
          } else if (x + 1 < w && ownGlassEdges.has((idx + 1) * 4 + 2)) {
            x1 = x + 1 + AQUARIUM_GLASS_INSET;
          }
          if (ownGlassEdges.has(idx * 4 + 3)) {
            z0 = y + AQUARIUM_GLASS_INSET;
          } else if (y > 0 && ownGlassEdges.has((idx - w) * 4 + 1)) {
            z0 = y - AQUARIUM_GLASS_INSET;
          }
          if (ownGlassEdges.has(idx * 4 + 1)) {
            z1 = y + 1 - AQUARIUM_GLASS_INSET;
          } else if (y + 1 < h && ownGlassEdges.has((idx + w) * 4 + 3)) {
            z1 = y + 1 + AQUARIUM_GLASS_INSET;
          }
        }

        topSurfaces.pushQuad(
          x0,
          wy,
          z0,
          0,
          x0,
          wy,
          z1,
          0,
          x1,
          wy,
          z1,
          0,
          x1,
          wy,
          z0,
          0,
          0,
          1,
          0,
          isTank ? PovWaterKind.AquariumTop : PovWaterKind.OpenTop,
        );

        // Exposed non-aquarium vertical side faces (stepped basins / waterfalls / elevated edges).
        // Normal sunken lakes surrounded by terrain >= water surface emit ZERO vertical faces.
        let ownCorners: ReturnType<typeof terrainTileCorners> | null = null;
        let waterCorners: ReturnType<typeof terrainTileCorners> | null = null;
        for (let dir = 0; dir < 4; dir++) {
          if (aquariumGeo.hasTanks && aquariumGeo.glassEdges.has(idx * 4 + dir)) continue;
          const ntx = x + DIR_DX[dir]!;
          const nty = y + DIR_DY[dir]!;
          if (ntx < 0 || nty < 0 || ntx >= w || nty >= h) continue;
          const nIdx = nty * w + ntx;
          const nWl = wl[nIdx] ?? 0;
          const nWaterH = nWl > map.heights[nIdx]! ? aquariumWaterSurfaceHeight(nWl) : 0;
          if (nWaterH >= topH - 1e-4) continue;

          const nbrEdge = terrainNeighborEdgeHeights(map, x, y, dir);
          if (nbrEdge[0] >= topH - 1e-4 && nbrEdge[1] >= topH - 1e-4) continue;

          ownCorners ??= terrainTileCorners(x, y, map.heights[idx]!, map.slope[idx] ?? 0);
          const [c0, c1] = WATER_EDGE_CORNERS[dir]!;
          const block0 = Math.max(ownCorners[c0]!.height, nbrEdge[0], nWaterH);
          const block1 = Math.max(ownCorners[c1]!.height, nbrEdge[1], nWaterH);
          if (topH <= block0 + 1e-4 && topH <= block1 + 1e-4) continue;

          waterCorners ??= [
            { x, y, height: topH },
            { x: x + 1, y, height: topH },
            { x: x + 1, y: y + 1, height: topH },
            { x, y: y + 1, height: topH },
          ];
          const face = terrainEdgeFace(waterCorners, dir, [block0, block1]);
          if (!face) continue;

          const syTop = face.start.height * LEVEL_TO_Y;
          const eyTop = face.end.height * LEVEL_TO_Y;
          const syBot = face.bottomStart * LEVEL_TO_Y;
          const eyBot = face.bottomEnd * LEVEL_TO_Y;
          verticalWater.pushQuad(
            face.start.x,
            syTop,
            face.start.y,
            0,
            face.end.x,
            eyTop,
            face.end.y,
            0,
            face.end.x,
            eyBot,
            face.end.y,
            1,
            face.start.x,
            syBot,
            face.start.y,
            1,
            DIR_DX[dir]!,
            0,
            DIR_DY[dir]!,
            PovWaterKind.ExposedSide,
          );
        }
      }
    }
  }

  const totalFloats =
    verticalWater.floatLength + topSurfaces.floatLength + dryGlassPanes.floatLength;
  if (totalFloats === 0) {
    return { vertices: new Float32Array(0), vertexCount: 0 };
  }
  const verts = new Float32Array(totalFloats);
  let off = 0;
  off = verticalWater.copyInto(verts, off);
  off = topSurfaces.copyInto(verts, off);
  off = dryGlassPanes.copyInto(verts, off);
  return { vertices: verts, vertexCount: off / WATER_VERTEX_STRIDE };
}

/**
 * Sunlit mid-bright RGB swatches matching `tools/sprites/palette.ts` (ramp index 3) so 3D POV
 * 'Original' track, support, and vehicle colors match isometric sprites 1-to-1.
 */
const ISO_RAMP = {
  asphalt: [0.486, 0.518, 0.58] as const,
  paving: [0.835, 0.745, 0.58] as const,
  dirt: [0.655, 0.471, 0.294] as const,
  brick: [0.824, 0.427, 0.314] as const,
  stone: [0.784, 0.769, 0.718] as const,
  steel: [0.525, 0.584, 0.671] as const,
  white: [0.906, 0.898, 0.875] as const,
  red: [0.824, 0.247, 0.212] as const,
  orange: [0.886, 0.486, 0.141] as const,
  yellow: [0.937, 0.784, 0.204] as const,
  green: [0.31, 0.533, 0.286] as const,
  blue: [0.298, 0.49, 0.839] as const,
  purple: [0.573, 0.404, 0.776] as const,
  pink: [0.859, 0.427, 0.573] as const,
  wood: [0.71, 0.459, 0.267] as const,
  timber: [0.816, 0.659, 0.451] as const,
  glass: [0.302, 0.463, 0.659] as const,
  foam: [0.88, 0.965, 0.99] as const,
  gloom: [0.173, 0.153, 0.231] as const,
} as const;

type IsoRampKey = keyof typeof ISO_RAMP;

function isoSwatch(key: IsoRampKey): [number, number, number] {
  const c = ISO_RAMP[key];
  return [c[0], c[1], c[2]];
}

/** Per-RideType isometric support ramp from `tools/sprites/models/coaster/families.ts`, water & transport models. */
const ISO_SUPPORT_BY_RIDE: Partial<Record<RideType, IsoRampKey>> = {
  [RideType.WoodenCoaster]: 'timber',
  [RideType.SteelLoopingCoaster]: 'white',
  [RideType.JuniorRollerCoaster]: 'green',
  [RideType.WildMouseCoaster]: 'purple',
  [RideType.CopperCoil]: 'orange',
  [RideType.QuarryRunner]: 'wood',
  [RideType.SpiralSummit]: 'purple',
  [RideType.SaddleSprint]: 'green',
  [RideType.SkylineFlyer]: 'blue',
  [RideType.TimberSwitchback]: 'red',
  [RideType.WhirlpoolTubs]: 'pink',
  [RideType.BoardwalkDipper]: 'timber',
  [RideType.AlpineSled]: 'blue',
  [RideType.IronVortex]: 'steel',
  [RideType.Cloudbreaker]: 'blue',
  [RideType.HorizonGiant]: 'timber',
  [RideType.CliffPlunge]: 'red',
  [RideType.Highstep]: 'green',
  [RideType.NightTalon]: 'purple',
  [RideType.CanopySwing]: 'green',
  [RideType.LanternGliders]: 'yellow',
  [RideType.Crosswind]: 'red',
  [RideType.KiteSwitchback]: 'blue',
  [RideType.RailPulse]: 'steel',
  [RideType.SunrayFlight]: 'blue',
  [RideType.StarboardGlide]: 'blue',
  [RideType.AxisShift]: 'steel',
  [RideType.RibbonRoll]: 'purple',
  [RideType.PinwheelDash]: 'pink',
  [RideType.TimberTurnabout]: 'timber',
  [RideType.EstuaryRun]: 'green',
  [RideType.PocketSled]: 'orange',
  [RideType.MaglineLoop]: 'red',
  [RideType.PressureSpike]: 'white',
  [RideType.EchoDrop]: 'steel',
  [RideType.LogFlume]: 'wood',
  [RideType.RiverRapids]: 'steel',
  [RideType.Chairlift]: 'steel',
  [RideType.MiniatureRailway]: 'wood',
  [RideType.Monorail]: 'stone',
  [RideType.GoKarts]: 'stone',
  [RideType.HarborBoatHire]: 'wood',
  [RideType.SpiralCreekDinghies]: 'wood',
  [RideType.MeadowRafts]: 'wood',
  [RideType.BreakwaterSplashBoats]: 'wood',
  [RideType.GlassfinSubmarines]: 'steel',
  [RideType.TerraceLift]: 'steel',
  [RideType.SkylinePedalRail]: 'steel',
  [RideType.HangingTramway]: 'steel',
  [RideType.OrchardMotorTrail]: 'wood',
  [RideType.LanternGhostTrain]: 'wood',
  [RideType.PocketPutt]: 'wood',
  [RideType.BumblebeeHelicopters]: 'steel',
  [RideType.QuarryTrucks]: 'wood',
};

/** Per-RideType isometric vehicle body ramp from `tools/sprites/models/coaster/cars.ts`, water, transport & district models. */
const ISO_VEHICLE_BY_RIDE: Partial<Record<RideType, IsoRampKey>> = {
  [RideType.WoodenCoaster]: 'orange',
  [RideType.SteelLoopingCoaster]: 'red',
  [RideType.JuniorRollerCoaster]: 'yellow',
  [RideType.WildMouseCoaster]: 'steel',
  [RideType.CopperCoil]: 'orange',
  [RideType.QuarryRunner]: 'wood',
  [RideType.SpiralSummit]: 'purple',
  [RideType.SaddleSprint]: 'green',
  [RideType.SkylineFlyer]: 'blue',
  [RideType.TimberSwitchback]: 'red',
  [RideType.WhirlpoolTubs]: 'pink',
  [RideType.BoardwalkDipper]: 'timber',
  [RideType.AlpineSled]: 'white',
  [RideType.IronVortex]: 'red',
  [RideType.Cloudbreaker]: 'white',
  [RideType.HorizonGiant]: 'orange',
  [RideType.CliffPlunge]: 'blue',
  [RideType.Highstep]: 'green',
  [RideType.NightTalon]: 'purple',
  [RideType.CanopySwing]: 'green',
  [RideType.LanternGliders]: 'yellow',
  [RideType.Crosswind]: 'red',
  [RideType.KiteSwitchback]: 'blue',
  [RideType.RailPulse]: 'steel',
  [RideType.SunrayFlight]: 'yellow',
  [RideType.StarboardGlide]: 'foam',
  [RideType.AxisShift]: 'steel',
  [RideType.RibbonRoll]: 'purple',
  [RideType.PinwheelDash]: 'pink',
  [RideType.TimberTurnabout]: 'timber',
  [RideType.EstuaryRun]: 'green',
  [RideType.PocketSled]: 'orange',
  [RideType.MaglineLoop]: 'red',
  [RideType.PressureSpike]: 'white',
  [RideType.EchoDrop]: 'blue',
  [RideType.LogFlume]: 'wood',
  [RideType.RiverRapids]: 'yellow',
  [RideType.Chairlift]: 'red',
  [RideType.MiniatureRailway]: 'green',
  [RideType.Monorail]: 'white',
  [RideType.GoKarts]: 'red',
  [RideType.HarborBoatHire]: 'blue',
  [RideType.SpiralCreekDinghies]: 'red',
  [RideType.MeadowRafts]: 'green',
  [RideType.BreakwaterSplashBoats]: 'yellow',
  [RideType.GlassfinSubmarines]: 'yellow',
  [RideType.TerraceLift]: 'red',
  [RideType.SkylinePedalRail]: 'green',
  [RideType.HangingTramway]: 'purple',
  [RideType.OrchardMotorTrail]: 'green',
  [RideType.LanternGhostTrain]: 'purple',
  [RideType.PocketPutt]: 'white',
  [RideType.BumblebeeHelicopters]: 'yellow',
  [RideType.QuarryTrucks]: 'red',
};

/**
 * Isometric-matched track color palettes (`rail`, `spine`, `support`) per ride style & RideType.
 * Never hashes `rideId`: 'Original' (`trackColourIndex === 0`) always matches the ride's baked
 * isometric sprite palette, and custom swatches (`trackColourIndex > 0`) tint consistently with
 * isometric `tintSpriteTexel`.
 */
export function defaultTrackColors(
  style: PovTrackStyle,
  _rideId: number,
  trackColourIndex: number,
  rideType?: RideType,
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
        rail: [
          ISO_RAMP.steel[0] * 0.7 + c[0] * 0.3,
          ISO_RAMP.steel[1] * 0.7 + c[1] * 0.3,
          ISO_RAMP.steel[2] * 0.7 + c[2] * 0.3,
        ],
        spine: c,
        support: [c[0] * 0.78, c[1] * 0.76, c[2] * 0.72],
      };
    }
    if (style === 'water' || style === 'trough') {
      return {
        rail: [
          Math.min(1, c[0] * 0.88 + 0.12),
          Math.min(1, c[1] * 0.88 + 0.12),
          Math.min(1, c[2] * 0.88 + 0.12),
        ],
        spine: [c[0] * 0.84, c[1] * 0.84, c[2] * 0.84],
        support: [
          ISO_RAMP.stone[0] * 0.65 + c[0] * 0.35,
          ISO_RAMP.stone[1] * 0.65 + c[1] * 0.35,
          ISO_RAMP.stone[2] * 0.65 + c[2] * 0.35,
        ],
      };
    }
    return {
      rail: [
        Math.min(1, c[0] * 0.88 + 0.12),
        Math.min(1, c[1] * 0.88 + 0.12),
        Math.min(1, c[2] * 0.88 + 0.12),
      ],
      spine: [c[0] * 0.82, c[1] * 0.82, c[2] * 0.82],
      support: [
        ISO_RAMP.steel[0] * 0.68 + c[0] * 0.32,
        ISO_RAMP.steel[1] * 0.68 + c[1] * 0.32,
        ISO_RAMP.steel[2] * 0.68 + c[2] * 0.32,
      ],
    };
  }

  const supportKey: IsoRampKey =
    (rideType !== undefined ? ISO_SUPPORT_BY_RIDE[rideType] : undefined) ??
    (style === 'wood' ? 'timber' : style === 'suspended' ? 'purple' : 'steel');
  const support = isoSwatch(supportKey);

  if (rideType === RideType.Monorail) {
    return {
      rail: isoSwatch('steel'),
      spine: isoSwatch('white'),
      support: isoSwatch('stone'),
    };
  }
  if (rideType === RideType.MiniatureRailway) {
    return {
      rail: isoSwatch('steel'),
      spine: isoSwatch('wood'),
      support: isoSwatch('wood'),
    };
  }
  if (rideType === RideType.Chairlift) {
    return {
      rail: isoSwatch('steel'),
      spine: isoSwatch('steel'),
      support: isoSwatch('steel'),
    };
  }

  switch (style) {
    case 'wood':
      return {
        rail: isoSwatch('steel'), // Steel running strip on timber rails
        spine: isoSwatch('wood'), // Warm cedar timber stringers
        support,
      };
    case 'junior':
      return {
        rail: isoSwatch('yellow'), // Bright yellow tubular rails (TRACK_LOOKS.junior)
        spine: isoSwatch('green'), // Classic green spine & ties
        support,
      };
    case 'single-rail':
      return {
        rail: isoSwatch('white'), // White I-beam rail (TRACK_LOOKS['single-rail'])
        spine: isoSwatch('green'), // Green central web
        support,
      };
    case 'suspended':
      return {
        rail: isoSwatch('foam'), // Bright icy foam rails (TRACK_LOOKS.suspended)
        spine: isoSwatch('purple'), // Purple overhead box spine
        support,
      };
    case 'trough':
      return {
        rail: isoSwatch('foam'), // Bright steel/foam chute lip (TRACK_LOOKS.trough)
        spine: isoSwatch('steel'), // Brushed steel bobsled channel
        support,
      };
    case 'water':
      return {
        rail: isoSwatch('timber'), // Weathered timber guide coping on flume walls
        spine: isoSwatch('stone'), // Rugged stone/masonry water trough walls
        support,
      };
    case 'road':
      return {
        rail: isoSwatch('asphalt'),
        spine: isoSwatch('asphalt'),
        support: isoSwatch('stone'),
      };
    case 'transport':
      return {
        rail: isoSwatch('steel'),
        spine: isoSwatch('wood'),
        support,
      };
    case 'steel':
    default:
      return {
        rail: isoSwatch('white'), // White tubular running rails (TRACK_LOOKS.steel)
        spine: isoSwatch('blue'), // Classic blue central box spine
        support,
      };
  }
}

/**
 * Isometric-matched vehicle primary color per RideType.
 * Never hashes `rideId`: 'Original' (`vehicleColourIndex === 0`) always matches the ride's baked
 * isometric car palette, and custom swatches (`vehicleColourIndex > 0`) return the chosen RGB.
 */
export function defaultVehicleColor(
  _rideId: number,
  vehicleColourIndex: number,
  rideType?: RideType,
): [number, number, number] {
  const customRgb = rideColourRgb(vehicleColourIndex);
  if (customRgb !== 0) return rgbIntToFloat(customRgb);
  const key: IsoRampKey =
    (rideType !== undefined ? ISO_VEHICLE_BY_RIDE[rideType] : undefined) ?? 'red';
  return isoSwatch(key);
}

/** Own-track arc on each side of a support's attachment that the support may touch. */
export const SUPPORT_ATTACH_ARC = 0.45;

/** Index of an envelope box hit by any track-kit instance in `[first, end)`, or -1. */
export function kitInstancesHit(
  field: PovClearanceField,
  kit: readonly TrackKitInstance[],
  first: number,
  ignore: PovClearanceIgnore,
  end = kit.length,
): number {
  for (let k = first; k < end; k++) {
    const inst = kit[k]!;
    const model = getTrackKitModel(inst.part);
    const m = inst.m;
    const hit = indexedMeshHit(
      field,
      model.pos,
      3,
      model.vertexCount,
      model.index,
      (x, y, z, out, o) => {
        out[o] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        out[o + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        out[o + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      },
      ignore,
    );
    if (hit >= 0) return hit;
  }
  return -1;
}

/** Radius the Canvas2D Coaster Cam's support lines are treated as for clearance. */
export const FALLBACK_SUPPORT_RADIUS = 0.03;

/**
 * Ground support lines the Canvas2D Coaster Cam draws for `spline` (every 6th sample within
 * `sqrt(maxDistSq)` tiles of `eye`), as flat `[x, topY, z, groundY]` quadruples. Columns that
 * would cross any train's clearance envelope (`field`) are left out.
 */
export function povFallbackSupportColumns(
  spline: PovTrackSpline,
  map: MapData,
  field: PovClearanceField | null,
  eye: { x: number; z: number } | null,
  maxDistSq = 1800,
): number[] {
  const out: number[] = [];
  const loopLength = spline.closed ? spline.totalLength : 0;
  for (let i = 0; i < spline.count; i += 6) {
    const o = i * 3;
    const sx = spline.pos[o]!;
    const sy = spline.pos[o + 1]!;
    const sz = spline.pos[o + 2]!;
    if (eye && (sx - eye.x) ** 2 + (sz - eye.z) ** 2 > maxDistSq) continue;
    const gY = terrainHeightAt3D(map, sx, sz);
    if (sy - gY <= 0.25 || spline.up[o + 1]! <= 0.3) continue;
    const arc = spline.s[i]!;
    if (
      field &&
      !field.columnClear(sx, sz, FALLBACK_SUPPORT_RADIUS, gY, sy - 0.06, {
        rideId: spline.rideId,
        arcLo: arc - SUPPORT_ATTACH_ARC,
        arcHi: arc + SUPPORT_ATTACH_ARC,
        loopLength,
      })
    )
      continue;
    out.push(sx, sy - 0.06, sz, gY);
  }
  return out;
}

/**
 * Extrudes true 3D track geometry (twin tubular steel rails, central spine, crossties,
 * chain-lift center rail & catwalk, brake fins, station platforms, wooden lattice truss bents,
 * and tubular steel support columns) for EVERY tracked ride in the park!
 *
 * Supports that would enter any train's clearance envelope are left out (`clearance`
 * defaults to an enforced envelope built from `splines`; pass `null` to disable it).
 */
export function buildAllTracksMesh(
  splines: ReadonlyMap<number, PovTrackSpline>,
  map: MapData,
  kitOut?: TrackKitInstance[],
  clearance?: PovClearanceOptions | null,
): LitMeshData {
  const builder = new FloatBuilder(32768);
  const clr =
    clearance === undefined
      ? { field: PovClearanceField.fromSplines(splines.values()), enforce: true }
      : clearance;
  /** With a kit sink, bolted hardware is placed as GPU instances instead of plain boxes. */
  const hifi = kitOut !== undefined;
  const WORLD_X = { x: 1, y: 0, z: 0 };
  const WORLD_Y = { x: 0, y: 1, z: 0 };
  const WORLD_Z = { x: 0, y: 0, z: 1 };
  const placeKit = (
    part: TrackKitPart,
    paint: readonly [number, number, number],
    railPaint: readonly [number, number, number],
    pos: Vec3,
    X: Vec3,
    Y: Vec3,
    Z: Vec3,
  ): void => {
    kitOut!.push({ part, paint, railPaint, m: kitMatrix(pos, X, Y, Z) });
  };

  for (const spline of splines.values()) {
    const n = spline.count;
    if (n < 2) continue;

    const { rail, spine, support } = defaultTrackColors(
      spline.style,
      spline.rideId,
      spline.trackColourIndex,
      spline.rideType,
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
    /** True while consecutive support attempts are blocked by the envelope (one drop per run). */
    let supportBlocked = false;
    let lastCatwalkPostArc = -1;
    let lastChainToothArc = -1;
    let lastGratingArc = -1;
    let lastStationPostArc = -1;
    const tieSpacing = isWood ? 0.24 : 0.34;
    const supportSpacing = isWood ? 1.2 : 2.15;

    for (let i = 0; i < n - 1; i++) {
      const aRaw = i * 3;
      const bRaw = (i + 1) * 3;
      const segMode = spline.mode[i]!;
      const segFlags = spline.pieceFlags[i]!;
      const sA = spline.s[i]!;
      const sB = spline.s[i + 1]!;
      const segLen = Math.max(0, sB - sA);

      // Adaptive Catmull-Rom + Slerp curve subdivision (~2x–4x denser on curves, loops, crests & banks!)
      // Zero polygonal kinks ahead of the rider while keeping straight flat spans compact!
      const fwdDot =
        spline.forward[aRaw]! * spline.forward[bRaw]! +
        spline.forward[aRaw + 1]! * spline.forward[bRaw + 1]! +
        spline.forward[aRaw + 2]! * spline.forward[bRaw + 2]!;
      const upDot =
        spline.up[aRaw]! * spline.up[bRaw]! +
        spline.up[aRaw + 1]! * spline.up[bRaw + 1]! +
        spline.up[aRaw + 2]! * spline.up[bRaw + 2]!;
      const bendMetric = Math.max(1 - fwdDot, 1 - upDot);
      const subSteps =
        bendMetric > 0.005 || (bendMetric > 0.0008 && segLen > 0.16)
          ? Math.min(3, Math.max(2, Math.ceil(Math.sqrt(bendMetric) * 20)))
          : bendMetric > 0.00025
            ? 2
            : 1;

      // Pre-evaluate smooth sub-frames along [sA, sB]
      const subFrames: Array<{
        px: number;
        py: number;
        pz: number;
        rx: number;
        ry: number;
        rz: number;
        ux: number;
        uy: number;
        uz: number;
        fx: number;
        fy: number;
        fz: number;
        arc: number;
      }> = [];

      for (let stepIdx = 0; stepIdx <= subSteps; stepIdx++) {
        if (stepIdx === 0) {
          subFrames.push({
            px: spline.pos[aRaw]! + spline.up[aRaw]! * rise,
            py: spline.pos[aRaw + 1]! + spline.up[aRaw + 1]! * rise,
            pz: spline.pos[aRaw + 2]! + spline.up[aRaw + 2]! * rise,
            rx: spline.right[aRaw]!,
            ry: spline.right[aRaw + 1]!,
            rz: spline.right[aRaw + 2]!,
            ux: spline.up[aRaw]!,
            uy: spline.up[aRaw + 1]!,
            uz: spline.up[aRaw + 2]!,
            fx: spline.forward[aRaw]!,
            fy: spline.forward[aRaw + 1]!,
            fz: spline.forward[aRaw + 2]!,
            arc: sA,
          });
        } else if (stepIdx === subSteps) {
          subFrames.push({
            px: spline.pos[bRaw]! + spline.up[bRaw]! * rise,
            py: spline.pos[bRaw + 1]! + spline.up[bRaw + 1]! * rise,
            pz: spline.pos[bRaw + 2]! + spline.up[bRaw + 2]! * rise,
            rx: spline.right[bRaw]!,
            ry: spline.right[bRaw + 1]!,
            rz: spline.right[bRaw + 2]!,
            ux: spline.up[bRaw]!,
            uy: spline.up[bRaw + 1]!,
            uz: spline.up[bRaw + 2]!,
            fx: spline.forward[bRaw]!,
            fy: spline.forward[bRaw + 1]!,
            fz: spline.forward[bRaw + 2]!,
            arc: sB,
          });
        } else {
          const arcMid = sA + (segLen * stepIdx) / subSteps;
          const sampled = samplePovSpline(spline, arcMid);
          subFrames.push({
            px: sampled.position.x + sampled.up.x * rise,
            py: sampled.position.y + sampled.up.y * rise,
            pz: sampled.position.z + sampled.up.z * rise,
            rx: sampled.right.x,
            ry: sampled.right.y,
            rz: sampled.right.z,
            ux: sampled.up.x,
            uy: sampled.up.y,
            uz: sampled.up.z,
            fx: sampled.forward.x,
            fy: sampled.forward.y,
            fz: sampled.forward.z,
            arc: arcMid,
          });
        }
      }

      for (let sub = 0; sub < subSteps; sub++) {
        const fA = subFrames[sub]!;
        const fB = subFrames[sub + 1]!;
        const ax = fA.px;
        const ay = fA.py;
        const az = fA.pz;
        const bx = fB.px;
        const by = fB.py;
        const bz = fB.pz;

        const rAx = fA.rx;
        const rAy = fA.ry;
        const rAz = fA.rz;
        const rBx = fB.rx;
        const rBy = fB.ry;
        const rBz = fB.rz;

        const uAx = fA.ux;
        const uAy = fA.uy;
        const uAz = fA.uz;
        const uBx = fB.ux;
        const uBy = fB.uy;
        const uBz = fB.uz;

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

        const sweepCyl = (
          rOff: number,
          uOff: number,
          radW: number,
          radH: number,
          sides: number,
          cr: number,
          cg: number,
          cb: number,
          mat: number,
        ): void => {
          builder.pushSweptCylinder(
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
            radW,
            radH,
            sides,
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
          // Sculpted U-shaped flume trough with rounded outer gunwale lips + bright water channel inside
          sweep(0, -0.05, 0.22, 0.025, spine[0], spine[1], spine[2], PovMaterial.SteelTrack);
          for (const side of [-1, 1]) {
            sweep(
              side * 0.21,
              0.05,
              0.024,
              0.085,
              rail[0],
              rail[1],
              rail[2],
              PovMaterial.SteelTrack,
            );
            sweepCyl(
              side * 0.21,
              0.134,
              0.026,
              0.016,
              8,
              rail[0] * 1.06,
              rail[1] * 1.06,
              rail[2] * 1.06,
              PovMaterial.SteelTrack,
            );
          }
          sweep(0, 0.01, 0.18, 0.012, 0.18, 0.62, 0.84, PovMaterial.WaterChannel);
        } else if (isSingleRail) {
          // Sleek beveled single monorail steel spine + gleaming rounded top running crown
          sweep(0, -0.006, 0.068, 0.038, rail[0], rail[1], rail[2], PovMaterial.SteelTrack);
          sweepCyl(
            0,
            0.034,
            0.052,
            0.018,
            8,
            rail[0] * 1.08,
            rail[1] * 1.08,
            rail[2] * 1.08,
            PovMaterial.SteelTrack,
          );
        } else if (isWood && hifi) {
          // Laminated track stack: five flat-laid boards with visible seams under a flat steel
          // running plate, a steel side-friction strip inside and an up-stop plate underneath
          const boardTone = [0.84, 0.95, 0.88, 1.0, 0.92] as const;
          for (const side of [-1, 1]) {
            const rx = side * railHalfGauge;
            for (let k = 0; k < 5; k++) {
              const u = -0.0705 + k * 0.0168;
              const tone = boardTone[k]!;
              // Upper laminations overhang outward: the up-stop wheels run under them
              const halfW = k >= 3 ? 0.04 : 0.031;
              sweep(
                rx + side * (halfW - 0.031),
                u,
                halfW,
                0.0079,
                spine[0] * tone,
                spine[1] * tone,
                spine[2] * tone,
                PovMaterial.WoodTrack,
              );
            }
            sweep(rx, 0.019, 0.013, 0.002, rail[0], rail[1], rail[2], PovMaterial.SteelTrack);
            sweep(
              rx - side * 0.0325,
              0.0,
              0.0024,
              0.013,
              rail[0] * 0.85,
              rail[1] * 0.85,
              rail[2] * 0.85,
              PovMaterial.SteelTrack,
            );
            // Steel up-stop strip under the overhang
            sweep(
              rx + side * 0.043,
              -0.0292,
              0.008,
              0.0012,
              rail[0] * 0.7,
              rail[1] * 0.7,
              rail[2] * 0.7,
              PovMaterial.SteelTrack,
            );
          }
        } else if (isWood) {
          // Layered laminated wooden timber rail stacks + gleaming beveled steel running strips & inner guide rail
          for (const side of [-1, 1]) {
            // Lower laminated stack course
            sweep(
              side * railHalfGauge,
              -0.055,
              0.04,
              0.024,
              spine[0] * 0.88,
              spine[1] * 0.88,
              spine[2] * 0.88,
              PovMaterial.WoodTrack,
            );
            // Upper laminated timber ledger beam
            sweep(
              side * railHalfGauge,
              -0.018,
              0.034,
              0.02,
              spine[0],
              spine[1],
              spine[2],
              PovMaterial.WoodTrack,
            );
            // Gleaming top metallic steel running rail
            sweepCyl(
              side * railHalfGauge,
              0.009,
              0.023,
              0.012,
              8,
              rail[0],
              rail[1],
              rail[2],
              PovMaterial.SteelTrack,
            );
            // Inner steel side-friction strip
            sweep(
              side * (railHalfGauge - 0.025),
              -0.002,
              0.006,
              0.012,
              rail[0] * 0.85,
              rail[1] * 0.85,
              rail[2] * 0.85,
              PovMaterial.SteelTrack,
            );
          }
        } else {
          // Silky-smooth 8-sided cylindrical tubular steel running rails + 10-sided cylindrical central spine!
          for (const side of [-1, 1]) {
            sweepCyl(
              side * railHalfGauge,
              0,
              railRadius,
              railRadius,
              hifi ? 14 : 8,
              rail[0],
              rail[1],
              rail[2],
              railMat,
            );
          }
          sweepCyl(
            0,
            spineOffset,
            isSuspended ? 0.054 : 0.036,
            isSuspended ? 0.046 : 0.036,
            hifi ? 18 : 10,
            spine[0],
            spine[1],
            spine[2],
            PovMaterial.SteelTrack,
          );
        }

        const arc = fA.arc;
        const fx = fA.fx;
        const fy = fA.fy;
        const fz = fA.fz;

        // Chain lift / Cable lift center drive trough, dog teeth & stepped safety catwalk with cylindrical handrails
        if (segMode === PieceMode.ChainLift || segMode === PieceMode.CableLift) {
          sweep(0, -0.018, 0.032, 0.012, 0.22, 0.24, 0.28, PovMaterial.SteelTrack);
          sweep(-0.028, -0.005, 0.007, 0.01, 0.44, 0.47, 0.52, PovMaterial.SteelTrack);
          sweep(0.028, -0.005, 0.007, 0.01, 0.44, 0.47, 0.52, PovMaterial.SteelTrack);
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

          if (!isSuspended) {
            const cwSide = 0.255;
            const cwMat = isWood ? PovMaterial.WoodTrack : PovMaterial.SteelTrack;
            const cwR = isWood ? 0.62 : 0.46;
            const cwG = isWood ? 0.46 : 0.49;
            const cwB = isWood ? 0.3 : 0.54;
            const hrR = isWood ? 0.68 : 0.78;
            const hrG = isWood ? 0.52 : 0.81;
            const hrB = isWood ? 0.35 : 0.85;
            if (hifi && !isWood) {
              if (arc - lastGratingArc >= KIT_GRATING_BAY * 0.98) {
                lastGratingArc = arc;
                const fLen = Math.hypot(fx, fy, fz) || 1;
                placeKit(
                  'grating',
                  [cwR, cwG, cwB],
                  rail,
                  {
                    x: ax + rnx * cwSide - unx * 0.021,
                    y: ay + rny * cwSide - uny * 0.021,
                    z: az + rnz * cwSide - unz * 0.021,
                  },
                  { x: rnx, y: rny, z: rnz },
                  { x: unx, y: uny, z: unz },
                  { x: fx / fLen, y: fy / fLen, z: fz / fLen },
                );
              }
            } else {
              sweep(cwSide, -0.032, 0.072, 0.011, cwR, cwG, cwB, cwMat);
            }
            // Smooth cylindrical top & mid handrails
            sweepCyl(cwSide + 0.064, 0.148, 0.011, 0.011, 8, hrR, hrG, hrB, cwMat);
            sweepCyl(
              cwSide + 0.064,
              0.062,
              0.0075,
              0.0075,
              6,
              hrR * 0.88,
              hrG * 0.88,
              hrB * 0.88,
              cwMat,
            );

            if (arc - lastCatwalkPostArc >= 0.42) {
              lastCatwalkPostArc = arc;
              const px = ax + rnx * (cwSide + 0.064);
              const py = ay + rny * (cwSide + 0.064);
              const pz = az + rnz * (cwSide + 0.064);
              builder.pushCylinder(
                px + unx * -0.03,
                py + uny * -0.03,
                pz + unz * -0.03,
                px + unx * 0.15,
                py + uny * 0.15,
                pz + unz * 0.15,
                0.01,
                0.01,
                6,
                hrR * 0.86,
                hrG * 0.86,
                hrB * 0.86,
                cwMat,
              );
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
        // outer railings, boarding air-gates, brick trackbed & sloped peaked gable canopy roof!
        if ((segFlags & PieceFlag.Station) !== 0 && !isSuspended) {
          if (isRoad) {
            for (const side of [-1, 1]) {
              sweep(side * 0.44, -0.004, 0.055, 0.018, 0.68, 0.56, 0.42, PovMaterial.WoodTrack);
            }
          } else {
            if (!isWater) {
              sweep(0, -0.054, 0.24, 0.012, 0.64, 0.36, 0.28, PovMaterial.Masonry);
            }
            const roofCol: [number, number, number] = isWood
              ? [0.46, 0.26, 0.16]
              : [0.24, 0.34, 0.48];
            const roofMat = isWood ? PovMaterial.WoodTrack : PovMaterial.Paint;
            for (const side of [-1, 1]) {
              sweep(side * 0.38, -0.036, 0.165, 0.028, 0.64, 0.5, 0.35, PovMaterial.WoodTrack);
              sweep(side * 0.228, -0.006, 0.016, 0.006, 0.94, 0.78, 0.22, PovMaterial.Paint);
              sweep(side * 0.535, 0.145, 0.011, 0.011, 0.88, 0.86, 0.82, PovMaterial.WoodTrack);
              sweep(side * 0.535, 0.072, 0.009, 0.009, 0.78, 0.74, 0.68, PovMaterial.WoodTrack);
              // True angled sloped gable roof pitch rising cleanly from outer eaves (0.63) to ridge (0.81)!
              const pitchAngle = -side * 0.28;
              const cp = Math.cos(pitchAngle);
              const sp = Math.sin(pitchAngle);
              const rSlopeAx = rAx * cp + uAx * sp;
              const rSlopeAy = rAy * cp + uAy * sp;
              const rSlopeAz = rAz * cp + uAz * sp;
              const uSlopeAx = uAx * cp - rAx * sp;
              const uSlopeAy = uAy * cp - rAy * sp;
              const uSlopeAz = uAz * cp - rAz * sp;
              const rSlopeBx = rBx * cp + uBx * sp;
              const rSlopeBy = rBy * cp + uBy * sp;
              const rSlopeBz = rBz * cp + uBz * sp;
              const uSlopeBx = uBx * cp - rBx * sp;
              const uSlopeBy = uBy * cp - rBy * sp;
              const uSlopeBz = uBz * cp - rBz * sp;
              builder.pushSweptTube(
                ax + rAx * (side * 0.31) + uAx * 0.715,
                ay + rAy * (side * 0.31) + uAy * 0.715,
                az + rAz * (side * 0.31) + uAz * 0.715,
                rSlopeAx,
                rSlopeAy,
                rSlopeAz,
                uSlopeAx,
                uSlopeAy,
                uSlopeAz,
                bx + rBx * (side * 0.31) + uBx * 0.715,
                by + rBy * (side * 0.31) + uBy * 0.715,
                bz + rBz * (side * 0.31) + uBz * 0.715,
                rSlopeBx,
                rSlopeBy,
                rSlopeBz,
                uSlopeBx,
                uSlopeBy,
                uSlopeBz,
                0.33,
                0.018,
                roofCol[0],
                roofCol[1],
                roofCol[2],
                roofMat,
              );
              // Decorative timber fascia eaves trim board
              sweep(side * 0.61, 0.625, 0.02, 0.03, 0.88, 0.84, 0.74, PovMaterial.WoodTrack);
            }
            // Peaked canopy ridge beam capping the gable crest
            sweep(0, 0.815, 0.045, 0.026, 0.86, 0.82, 0.72, PovMaterial.WoodTrack);

            const isStationEnd =
              sub === subSteps - 1 &&
              (i + 1 >= n - 1 || (spline.pieceFlags[i + 1]! & PieceFlag.Station) === 0);
            const emitStationFrame = (cx: number, cy: number, cz: number): void => {
              for (const side of [-1, 1]) {
                const px = cx + rnx * (side * 0.535);
                const py = cy + rny * (side * 0.535);
                const pz = cz + rnz * (side * 0.535);
                // Chamfered 8-sided timber canopy pillar with decorative base plinth & diagonal knee brace
                builder.pushCylinder(
                  px + unx * -0.01,
                  py + uny * -0.01,
                  pz + unz * -0.01,
                  px + unx * 0.64,
                  py + uny * 0.64,
                  pz + unz * 0.64,
                  0.025,
                  0.022,
                  8,
                  0.44,
                  0.3,
                  0.19,
                  PovMaterial.WoodTrack,
                );
                // Angled timber knee brace supporting the overhead truss rafter
                builder.pushBeam(
                  px + unx * 0.49,
                  py + uny * 0.49,
                  pz + unz * 0.49,
                  cx + rnx * (side * 0.39) + unx * 0.625,
                  cy + rny * (side * 0.39) + uny * 0.625,
                  cz + rnz * (side * 0.39) + unz * 0.625,
                  fx,
                  fy,
                  fz,
                  unx,
                  uny,
                  unz,
                  0.014,
                  0.014,
                  0.4,
                  0.27,
                  0.17,
                  PovMaterial.WoodTrack,
                );
                // Boarding air-gate stanchion near trackside safety line
                const gx = cx + rnx * (side * 0.27);
                const gy = cy + rny * (side * 0.27);
                const gz = cz + rnz * (side * 0.27);
                builder.pushCylinder(
                  gx + unx * -0.01,
                  gy + uny * -0.01,
                  gz + unz * -0.01,
                  gx + unx * 0.138,
                  gy + uny * 0.138,
                  gz + unz * 0.138,
                  0.013,
                  0.012,
                  8,
                  0.76,
                  0.24,
                  0.22,
                  PovMaterial.SteelTrack,
                  true,
                );
              }
              // Overhead horizontal tie beam + central king-post up to gable ridge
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
              builder.pushBeam(
                cx + unx * 0.63,
                cy + uny * 0.63,
                cz + unz * 0.63,
                cx + unx * 0.8,
                cy + uny * 0.8,
                cz + unz * 0.8,
                fx,
                fy,
                fz,
                rnx,
                rny,
                rnz,
                0.016,
                0.016,
                0.44,
                0.3,
                0.19,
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

        // Crossties connecting spine & twin running rails (with flanged steel collar gussets on steel coasters!)
        if (
          hifi &&
          !isWood &&
          !isSuspended &&
          !isWater &&
          !isSingleRail &&
          !isRoad &&
          arc - lastTieArc >= tieSpacing
        ) {
          lastTieArc = arc;
          // Bolted tubular-track crosstie (instanced): frame (R, U, R × U)
          const tfx = rny * unz - rnz * uny;
          const tfy = rnz * unx - rnx * unz;
          const tfz = rnx * uny - rny * unx;
          const tfl = Math.hypot(tfx, tfy, tfz) || 1;
          placeKit(
            'steel-tie',
            spine,
            rail,
            { x: ax, y: ay, z: az },
            { x: rnx, y: rny, z: rnz },
            { x: unx, y: uny, z: unz },
            { x: tfx / tfl, y: tfy / tfl, z: tfz / tfl },
          );
        } else if (!isWater && !isSingleRail && !isRoad && arc - lastTieArc >= tieSpacing) {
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
            isWood ? 0.02 : 0.015,
            spine[0] * 0.88,
            spine[1] * 0.88,
            spine[2] * 0.88,
            railMat,
          );
          if (!isWood) {
            // Cylindrical spine collar gusset + vertical rail risers tying running tubes into crosstie!
            builder.pushCylinder(
              ax + unx * spineOffset - fx * 0.018,
              ay + uny * spineOffset - fy * 0.018,
              az + unz * spineOffset - fz * 0.018,
              ax + unx * spineOffset + fx * 0.018,
              ay + uny * spineOffset + fy * 0.018,
              az + unz * spineOffset + fz * 0.018,
              isSuspended ? 0.062 : 0.044,
              isSuspended ? 0.062 : 0.044,
              8,
              spine[0] * 0.82,
              spine[1] * 0.82,
              spine[2] * 0.82,
              PovMaterial.SteelTrack,
            );
            for (const side of [-1, 1] as const) {
              const rxPos = ax + rnx * (side * railHalfGauge);
              const ryPos = ay + rny * (side * railHalfGauge);
              const rzPos = az + rnz * (side * railHalfGauge);
              builder.pushBeam(
                rxPos + unx * tieY,
                ryPos + uny * tieY,
                rzPos + unz * tieY,
                rxPos,
                ryPos,
                rzPos,
                fx,
                fy,
                fz,
                rnx,
                rny,
                rnz,
                0.015,
                0.013,
                spine[0] * 0.9,
                spine[1] * 0.9,
                spine[2] * 0.9,
                PovMaterial.SteelTrack,
              );
            }
          }
        }

        // Ground supports (10-sided smooth cylindrical steel columns + flange collars, or wooden X-braced bents!)
        if (arc - lastSupportArc >= supportSpacing) {
          if (
            uny > 0.25 &&
            ax >= 0.5 &&
            ax <= map.width - 0.5 &&
            az >= 0.5 &&
            az <= map.height - 0.5
          ) {
            const groundY = terrainHeightAt3D(map, ax, az);
            const topY =
              ay +
              (isSuspended ? 0.08 : isRoad ? -0.024 : isWater ? -0.075 : isWood ? -0.08 : -0.09);
            const drop = topY - groundY;
            if (drop > 0.22) {
              const prevSupportArc = lastSupportArc;
              const supportMark = builder.vertexCount;
              const kitMark = kitOut ? kitOut.length : 0;
              lastSupportArc = arc;
              if (isWood) {
                const spreadTop = 0.2;
                const spreadBot = Math.min(0.45, spreadTop + drop * 0.06);
                const hrLen = Math.hypot(rnx, rnz) || 1;
                const hrx = rnx / hrLen;
                const hrz = rnz / hrLen;
                const postR = 0.027;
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
                  if (hifi) {
                    placeKit(
                      'wood-footing',
                      support,
                      rail,
                      { x: bx0, y: legGroundY, z: bz0 },
                      { x: hrx, y: 0, z: hrz },
                      WORLD_Y,
                      { x: -hrz, y: 0, z: hrx },
                    );
                  } else {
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
                }
                const bayStep = 0.65;
                const bays = Math.min(12, Math.max(1, Math.floor(drop / bayStep)));
                for (let k = 0; k < bays; k++) {
                  const t0 = k / bays;
                  const t1 = (k + 1) / bays;
                  const y0 = groundY + drop * t0;
                  const y1 = groundY + drop * t1;
                  const sp0 = spreadBot + (spreadTop - spreadBot) * t0;
                  const sp1 = spreadBot + (spreadTop - spreadBot) * t1;
                  if (hifi) {
                    // Carriage bolts where this ledger crosses each leg (both faces of the bent)
                    for (const side of [-1, 1] as const) {
                      for (const face of [-1, 1] as const) {
                        placeKit(
                          'wood-joint',
                          support,
                          rail,
                          {
                            x: ax + hrx * sp1 * side - hrz * 0.02 * face,
                            y: y1,
                            z: az + hrz * sp1 * side + hrx * 0.02 * face,
                          },
                          { x: hrx * face, y: 0, z: hrz * face },
                          WORLD_Y,
                          { x: -hrz * face, y: 0, z: hrx * face },
                        );
                      }
                    }
                  }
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
                // Smooth 10-sided cylindrical tubular steel column + cylindrical flange collars + concrete footing!
                const colX = isSuspended ? ax + rnx * 0.36 : ax;
                const colZ = isSuspended ? az + rnz * 0.36 : az;
                const colGroundY = terrainHeightAt3D(map, colX, colZ);
                const colRadius = 0.048;
                builder.pushCylinder(
                  colX,
                  colGroundY - 0.04,
                  colZ,
                  colX,
                  topY,
                  colZ,
                  colRadius * (hifi ? 1.0 : 1.06),
                  colRadius,
                  hifi ? 20 : 10,
                  support[0],
                  support[1],
                  support[2],
                  PovMaterial.SteelTrack,
                );
                if (hifi) {
                  // Bolted base plate on a concrete pier, flanged head, mid-height splice on tall columns
                  const colPos = { x: colX, y: colGroundY, z: colZ };
                  placeKit('column-base', support, rail, colPos, WORLD_X, WORLD_Y, WORLD_Z);
                  if (!isWater) {
                    placeKit(
                      'column-cap',
                      support,
                      rail,
                      { x: colX, y: topY, z: colZ },
                      WORLD_X,
                      WORLD_Y,
                      WORLD_Z,
                    );
                  }
                  if (drop > 1.3) {
                    const spliceY =
                      colGroundY + Math.round(((topY - colGroundY) * 0.5) / 0.25) * 0.25;
                    placeKit(
                      'column-splice',
                      support,
                      rail,
                      { x: colX, y: spliceY, z: colZ },
                      WORLD_X,
                      WORLD_Y,
                      WORLD_Z,
                    );
                  }
                }
                // Smooth cylindrical top gusset flange collar where column welds into track spine
                if (!isWater && !hifi) {
                  builder.pushCylinder(
                    colX,
                    topY - 0.048,
                    colZ,
                    colX,
                    topY + 0.004,
                    colZ,
                    colRadius * 1.45,
                    colRadius * 1.45,
                    10,
                    support[0] * 0.82,
                    support[1] * 0.82,
                    support[2] * 0.82,
                    PovMaterial.SteelTrack,
                    true,
                  );
                }
                if (isSuspended) {
                  builder.pushCylinder(
                    colX,
                    topY,
                    colZ,
                    ax,
                    topY,
                    az,
                    0.042,
                    0.042,
                    10,
                    support[0],
                    support[1],
                    support[2],
                    PovMaterial.SteelTrack,
                    true,
                  );
                }
                // Two-step tapered concrete footing plinth + cylindrical bolted steel anchor flange
                if (!hifi)
                  builder.pushOrientedBox(
                    { x: colX, y: colGroundY + 0.018, z: colZ },
                    { x: 1, y: 0, z: 0 },
                    { x: 0, y: 1, z: 0 },
                    { x: 0, y: 0, z: 1 },
                    0.13,
                    0.032,
                    0.13,
                    0.68,
                    0.67,
                    0.63,
                    PovMaterial.Masonry,
                  );
                if (!hifi)
                  builder.pushOrientedBox(
                    { x: colX, y: colGroundY + 0.058, z: colZ },
                    { x: 1, y: 0, z: 0 },
                    { x: 0, y: 1, z: 0 },
                    { x: 0, y: 0, z: 1 },
                    0.092,
                    0.026,
                    0.092,
                    0.76,
                    0.75,
                    0.71,
                    PovMaterial.Masonry,
                  );
                if (!hifi)
                  builder.pushCylinder(
                    colX,
                    colGroundY + 0.084,
                    colZ,
                    colX,
                    colGroundY + 0.11,
                    colZ,
                    0.076,
                    0.068,
                    10,
                    0.32,
                    0.35,
                    0.4,
                    PovMaterial.SteelTrack,
                    true,
                  );
              }
              // Keep the support out of every train's swept path, including this ride's own track
              // away from the attachment point; skipped supports retry at the next sub-frame.
              if (clr) {
                const ignore: PovClearanceIgnore = {
                  rideId: spline.rideId,
                  arcLo: arc - SUPPORT_ATTACH_ARC,
                  arcHi: arc + SUPPORT_ATTACH_ARC,
                  loopLength: spline.closed ? spline.totalLength : 0,
                };
                let hit = clr.field.meshHit(
                  builder.data,
                  LIT_VERTEX_STRIDE,
                  supportMark,
                  builder.vertexCount,
                  ignore,
                );
                if (hit < 0 && kitOut) hit = kitInstancesHit(clr.field, kitOut, kitMark, ignore);
                if (hit >= 0) {
                  if (!supportBlocked) {
                    notePovClearance(clr, 'conflict', 'support', hit, spline.rideName, [
                      ax,
                      (topY + groundY) / 2,
                      az,
                    ]);
                  }
                  if (clr.enforce) {
                    builder.rewind(supportMark);
                    if (kitOut) kitOut.length = kitMark;
                    lastSupportArc = prevSupportArc;
                    if (!supportBlocked) notePovClearance(clr, 'dropped', 'support', hit);
                    supportBlocked = true;
                  }
                } else {
                  supportBlocked = false;
                }
              }
              if (clearance?.report?.supportSpans && lastSupportArc === arc) {
                clearance.report.supportSpans.push({
                  rideId: spline.rideId,
                  arc,
                  loopLength: spline.closed ? spline.totalLength : 0,
                  firstVertex: supportMark,
                  endVertex: builder.vertexCount,
                  firstKit: kitMark,
                  endKit: kitOut ? kitOut.length : 0,
                });
              }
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

/** Smoothly subdivides a 3D car-local polyline via centripetal-safe Catmull-Rom interpolation. */
function resampleCarPolyline(
  pts: ReadonlyArray<readonly [number, number, number]>,
  subsPerSeg = 2,
): Array<[number, number, number]> {
  if (pts.length < 2 || subsPerSeg <= 1) {
    return pts.map((p) => [p[0], p[1], p[2]]);
  }
  const out: Array<[number, number, number]> = [];
  const last = pts.length - 1;
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
    const t2 = t * t;
    const t3 = t2 * t;
    const v =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    const lo = Math.min(p1, p2);
    const hi = Math.max(p1, p2);
    const pad = (hi - lo) * 0.12;
    return v < lo - pad ? lo - pad : v > hi + pad ? hi + pad : v;
  };
  for (let i = 0; i < last; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(last, i + 2)]!;
    const steps = i === last - 1 ? subsPerSeg : subsPerSeg - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / subsPerSeg;
      out.push([
        cr(p0[0], p1[0], p2[0], p3[0], t),
        cr(p0[1], p1[1], p2[1], p3[1], t),
        cr(p0[2], p1[2], p2[2], p3[2], t),
      ]);
    }
  }
  return out;
}

/** Smoothly subdivides cross-section loft rings longitudinally via Catmull-Rom interpolation. */
function resampleLoftRings(
  rings: ReadonlyArray<ReadonlyArray<LocalLoftVertex>>,
  subsPerSpan = 3,
): LocalLoftVertex[][] {
  if (rings.length < 2 || subsPerSpan <= 1) return rings.map((r) => [...r]);
  const out: LocalLoftVertex[][] = [];
  const last = rings.length - 1;
  const segCount = rings[0]!.length;
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
    const t2 = t * t;
    const t3 = t2 * t;
    const v =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    const lo = Math.min(p1, p2);
    const hi = Math.max(p1, p2);
    const pad = (hi - lo) * 0.12;
    return v < lo - pad ? lo - pad : v > hi + pad ? hi + pad : v;
  };
  for (let i = 0; i < last; i++) {
    const r0 = rings[Math.max(0, i - 1)]!;
    const r1 = rings[i]!;
    const r2 = rings[i + 1]!;
    const r3 = rings[Math.min(last, i + 2)]!;
    const steps = i === last - 1 ? subsPerSpan : subsPerSpan - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / subsPerSpan;
      const row: LocalLoftVertex[] = [];
      for (let j = 0; j < segCount; j++) {
        const v0 = r0[j]!;
        const v1 = r1[j]!;
        const v2 = r2[j]!;
        const v3 = r3[j]!;
        row.push({
          f: cr(v0.f, v1.f, v2.f, v3.f, t),
          r: cr(v0.r, v1.r, v2.r, v3.r, t),
          u: cr(v0.u, v1.u, v2.u, v3.u, t),
          col: mixRgb(v1.col, v2.col, t),
        });
      }
      out.push(row);
    }
  }
  return out;
}

/** Emits a silky-smooth 16-sided ergonomic padded lap-bar whose metallic pivot arms anchor flush inside the cockpit side walls. */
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

  // Gently arched continuous 24-segment foam lap-bar tube curving smoothly into contoured grips
  const barPath: Array<[number, number, number]> = [];
  const barSteps = 26;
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
      // Contoured ergonomic lap padding + subtle center collar ring + tapered metallic ends
      if (s < 0.08) return barRadius * 1.12;
      return barRadius * (s < 0.8 ? 1.06 : 0.78);
    },
    16,
    (_i, t) => {
      const s = Math.abs(t * 2 - 1);
      return s > 0.85 ? armCol : barCol;
    },
    PovMaterial.Paint,
    { capStart: true, capEnd: true },
  );

  // Swept metallic 12-sided side pivot arms + chrome collar rings plunging solidly into cockpit side walls
  for (const side of [-1, 1] as const) {
    const armPath = resampleCarPolyline(
      [
        [fBar + 0.015, side * (halfSpan - 0.005), uBar - 0.008],
        [fBar + 0.024, side * (halfSpan + 0.012), uBar - 0.016],
        [(fBar + 0.024 + mountF) * 0.5, side * mountR, (uBar - 0.016 + mountU) * 0.52],
        [mountF, side * mountR, mountU],
      ],
      3,
    );
    car.tube(armPath, 0.0068, 12, armCol, PovMaterial.SteelTrack, {
      capStart: false,
      capEnd: true,
    });
    // Brushed chrome trim collar at grip-to-arm transition
    car.cylinder(
      [fBar + 0.011, side * (halfSpan * 0.82), uBar - 0.005],
      [fBar + 0.015, side * (halfSpan * 0.9), uBar - 0.007],
      barRadius * 0.96,
      barRadius * 0.92,
      14,
      armCol,
      PovMaterial.SteelTrack,
    );
  }
}

type CockpitFloorStyle = 'ribbed-rubber' | 'wood-planks' | 'mine-planks' | 'marine-deck';

/**
 * Emits a contoured ergonomic seat cushion pan underneath the rider (`f = -0.155..+0.095`)
 * plus a sculpted side-bolstered backrest & padded headrest cleanly behind the rider
 * (`f = -0.142..-0.238`, every vertex strictly `dist >= 0.115` from the seated eye at `u = 0.235`).
 */
function buildSculptedSeatAndBackrest(
  car: CarLocalBuilder,
  seatCol: Rgb3,
  bolsterCol: Rgb3,
  shellCol: Rgb3,
  opts: {
    innerW: number;
    floorU: number;
    seatMat?: number;
    shellMat?: number;
    trimCol?: Rgb3;
    headrestTopU?: number;
    fRear?: number;
  },
): void {
  const wSeat = opts.innerW - 0.006;
  const floorU = opts.floorU;
  const seatMat = opts.seatMat ?? PovMaterial.Paint;
  const shellMat = opts.shellMat ?? PovMaterial.GlossCar;
  const fRear = opts.fRear ?? -0.245;
  const headU = opts.headrestTopU ?? 0.184;
  const seatDark = scaleRgb(seatCol, 0.72);
  const seatHi = mixRgb(seatCol, [0.95, 0.95, 0.96], 0.1);
  const bolsterHi = mixRgb(bolsterCol, [0.95, 0.95, 0.96], 0.08);

  // 1. Watertight contoured seat cushion pan with raised front thigh bolster, center scoop & front riser to floor
  const seatStations: ReadonlyArray<{
    f: number;
    uCenter: number;
    uMid: number;
    uEdge: number;
    wScale: number;
    col: Rgb3;
  }> = [
    {
      f: -0.165,
      uCenter: floorU + 0.032,
      uMid: floorU + 0.036,
      uEdge: floorU + 0.044,
      wScale: 0.99,
      col: seatDark,
    },
    { f: -0.11, uCenter: 0.106, uMid: 0.11, uEdge: 0.121, wScale: 1.0, col: seatCol },
    { f: -0.02, uCenter: 0.104, uMid: 0.109, uEdge: 0.119, wScale: 1.0, col: seatCol },
    { f: 0.055, uCenter: 0.111, uMid: 0.115, uEdge: 0.121, wScale: 0.985, col: seatHi },
    { f: 0.088, uCenter: 0.112, uMid: 0.114, uEdge: 0.116, wScale: 0.96, col: seatCol },
    {
      f: 0.102,
      uCenter: floorU - 0.002,
      uMid: floorU - 0.002,
      uEdge: floorU - 0.002,
      wScale: 0.94,
      col: seatDark,
    },
  ];
  const seatRings: LocalLoftVertex[][] = seatStations.map((st) => {
    const w = wSeat * st.wScale;
    return [
      { f: st.f, r: -w, u: floorU - 0.002, col: seatDark },
      { f: st.f, r: -w, u: st.uEdge, col: bolsterCol },
      { f: st.f, r: -w * 0.72, u: st.uMid + 0.003, col: st.col },
      { f: st.f, r: -w * 0.32, u: st.uCenter + 0.004, col: st.col },
      { f: st.f, r: 0, u: st.uCenter, col: seatDark },
      { f: st.f, r: w * 0.32, u: st.uCenter + 0.004, col: st.col },
      { f: st.f, r: w * 0.72, u: st.uMid + 0.003, col: st.col },
      { f: st.f, r: w, u: st.uEdge, col: bolsterCol },
      { f: st.f, r: w, u: floorU - 0.002, col: seatDark },
    ];
  });
  car.loft(seatRings, seatMat, { capStart: true, capEnd: true });

  // 2. Silky-smooth contoured shoulder-height backrest behind f <= -0.135 (cleanly below eye u = 0.235
  //    so looking over your shoulder reveals your coupled trailing cars curving behind you!)
  const midU = floorU + (headU - floorU) * 0.56;
  const upperU = floorU + (headU - floorU) * 0.84;
  const backStations: ReadonlyArray<{
    u: number;
    fFront: number;
    fBolster: number;
    fBack: number;
    w: number;
    col: Rgb3;
  }> = [
    {
      u: floorU + 0.018,
      fFront: -0.142,
      fBolster: -0.128,
      fBack: fRear + 0.012,
      w: wSeat,
      col: seatDark,
    },
    {
      u: midU,
      fFront: -0.15,
      fBolster: -0.132,
      fBack: fRear + 0.008,
      w: wSeat * 0.96,
      col: seatCol,
    },
    {
      u: upperU,
      fFront: -0.162,
      fBolster: -0.148,
      fBack: fRear + 0.006,
      w: wSeat * 0.88,
      col: seatHi,
    },
    {
      u: headU,
      fFront: -0.178,
      fBolster: -0.172,
      fBack: fRear + 0.014,
      w: wSeat * 0.72,
      col: bolsterHi,
    },
  ];
  const backRings: LocalLoftVertex[][] = backStations.map((st) => [
    { f: st.fBack, r: -st.w * 0.88, u: st.u, col: shellCol },
    { f: (st.fBack + st.fBolster) * 0.5, r: -st.w, u: st.u, col: shellCol },
    { f: st.fBolster, r: -st.w * 0.94, u: st.u, col: bolsterCol },
    { f: st.fFront, r: -st.w * 0.54, u: st.u, col: st.col },
    { f: st.fFront - 0.005, r: 0, u: st.u, col: seatDark },
    { f: st.fFront, r: st.w * 0.54, u: st.u, col: st.col },
    { f: st.fBolster, r: st.w * 0.94, u: st.u, col: bolsterCol },
    { f: (st.fBack + st.fBolster) * 0.5, r: st.w, u: st.u, col: shellCol },
    { f: st.fBack, r: st.w * 0.88, u: st.u, col: shellCol },
  ]);
  car.loft(resampleLoftRings(backRings, 2), seatMat, { capStart: true, capEnd: true });

  // Smooth rounded headrest top bolster cushion & optional accent trim collar
  const headPath: Array<[number, number, number]> = [];
  for (let i = 0; i <= 14; i++) {
    const s = (i / 14) * 2 - 1;
    headPath.push([-0.184 - s * s * 0.014, s * wSeat * 0.64, headU + 0.004 - s * s * 0.012]);
  }
  car.tube(headPath, 0.014, 12, opts.trimCol ?? bolsterCol, shellMat, {
    capStart: true,
    capEnd: true,
  });
}

/**
 * Emits a 100% WATERTIGHT 360° wraparound cockpit seating tub (`f = fRear..fDash`) with:
 * - Continuous elevated textured floor pan & footwell (`u >= 0.074`, solid outer skirt down to `botU = 0.022`)
 *   with tactile ribbed rubber tread / timber floorboards / mine planks / marine deck slats
 * - Continuous closed-cross-section left/right sidewalls + padded armrest coaming bolsters
 * - Solid curved rear bulkhead & rear car cowling closing the back behind the seat
 * - Sculpted contoured seat cushion, side bolsters & padded headrest behind the rider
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
    floorStyle?: CockpitFloorStyle;
    seatCol?: Rgb3;
    bolsterCol?: Rgb3;
    trimCol?: Rgb3;
    seatMat?: number;
    headrestTopU?: number;
  } = {},
): void {
  const fRear = opts.fStart ?? -0.245;
  const f1 = opts.fDash ?? 0.325;
  const wOut = opts.outerW ?? 0.194;
  const wIn = opts.innerW ?? 0.164;
  const rimU = opts.rimU ?? 0.106;
  const botU = opts.botU ?? 0.022;
  const darkOut = scaleRgb(outerCol, 0.64);
  const floorStyle = opts.floorStyle ?? 'ribbed-rubber';
  const floorHalfW = wIn + 0.014;
  const floorU = Math.max(botU + 0.052, 0.076);
  // Subtle ergonomic upward toe-board slope in the forward footwell so even extreme concave
  // vertical-loop pull-up rails (chord rise ~0.032 at f = +0.30) NEVER poke through the floor!
  const fRampStart = 0.09;
  const fRampEnd = f1 + 0.018;
  const frontFloorU = Math.min(rimU - 0.005, floorU + 0.024);
  const floorAtF = (f: number): number => {
    if (f <= fRampStart) return floorU;
    const t = Math.min(1, (f - fRampStart) / Math.max(0.001, fRampEnd - fRampStart));
    return floorU + t * (frontFloorU - floorU);
  };
  const pushSlopedStrip = (
    fa: number,
    fb: number,
    rCenter: number,
    halfW: number,
    topLift: number,
    col: Rgb3,
    mat: number,
  ): void => {
    const ua = floorAtF(fa) - 0.0005;
    const ub = floorAtF(fb) - 0.0005;
    const uTopA = ua + topLift;
    const uTopB = ub + topLift;
    const rL = rCenter - halfW;
    const rR = rCenter + halfW;
    const sideCol = scaleRgb(col, 0.8);
    car.loft(
      [
        [
          { f: fa, r: rL, u: ua, col: sideCol },
          { f: fa, r: rL, u: uTopA, col },
          { f: fa, r: rR, u: uTopA, col },
          { f: fa, r: rR, u: ua, col: sideCol },
          { f: fa, r: rL, u: ua, col: sideCol },
        ],
        [
          { f: fb, r: rL, u: ub, col: sideCol },
          { f: fb, r: rL, u: uTopB, col },
          { f: fb, r: rR, u: uTopB, col },
          { f: fb, r: rR, u: ub, col: sideCol },
          { f: fb, r: rL, u: ub, col: sideCol },
        ],
      ],
      mat,
      { capStart: true, capEnd: true },
    );
  };

  // 1. Left & right solid closed-cross-section sidewalls running continuously from behind seat to dashboard!
  for (const side of [-1, 1] as const) {
    const stations = [
      { f: fRear, rScale: 0.95, uTop: rimU + 0.022 },
      { f: fRear + 0.05, rScale: 0.985, uTop: rimU + 0.016 },
      { f: -0.08, rScale: 1.0, uTop: rimU + 0.008 },
      { f: 0.06, rScale: 1.0, uTop: rimU + 0.002 },
      { f: 0.2, rScale: 0.998, uTop: rimU - 0.002 },
      { f: (0.2 + f1) * 0.5, rScale: 0.992, uTop: rimU + 0.002 },
      { f: f1 + 0.004, rScale: 0.985, uTop: rimU + 0.005 },
    ];
    const rings: LocalLoftVertex[][] = stations.map((st) => {
      const rO = side * wOut * st.rScale;
      const rI = side * wIn * st.rScale;
      const rMid = (rO + rI) * 0.5;
      const pts: LocalLoftVertex[] = [
        { f: st.f, r: rO * 0.93, u: botU, col: darkOut },
        { f: st.f, r: rO, u: (botU + st.uTop) * 0.52, col: outerCol },
        { f: st.f, r: rO * 0.96, u: st.uTop - 0.003, col: outerCol },
        { f: st.f, r: rMid, u: st.uTop + 0.005, col: rimCol },
        { f: st.f, r: rI, u: st.uTop - 0.005, col: innerWallCol },
        { f: st.f, r: rI * 0.98, u: botU + 0.006, col: floorCol },
        { f: st.f, r: rO * 0.93, u: botU, col: darkOut },
      ];
      return side < 0 ? pts : pts.reverse();
    });
    car.loft(rings, outerMat, { capStart: true, capEnd: true });

    // Sculpted padded armrest / coaming bolster sweeping cleanly along the entire top sidewall edge
    const armrestPath = resampleCarPolyline(
      [
        [fRear + 0.008, side * ((wOut + wIn) * 0.48), rimU + 0.025],
        [-0.08, side * ((wOut + wIn) * 0.5), rimU + 0.012],
        [0.08, side * ((wOut + wIn) * 0.5), rimU + 0.006],
        [0.21, side * ((wOut + wIn) * 0.5), rimU + 0.003],
        [f1 - 0.005, side * ((wOut + wIn) * 0.495), rimU + 0.009],
      ],
      3,
    );
    car.tube(armrestPath, 0.0092, 12, rimCol, innerMat, { capStart: true, capEnd: true });
  }

  // 2. Solid curved rear bulkhead & rear car cowling closing the back of the tub 100% watertight!
  const rearBulkTopU = rimU + 0.068;
  const rearStations: ReadonlyArray<{ f: number; wScale: number; topU: number; arch: number }> = [
    { f: fRear + 0.018, wScale: 0.96, topU: rearBulkTopU, arch: 0.018 },
    { f: fRear - 0.006, wScale: 0.94, topU: rearBulkTopU - 0.006, arch: 0.016 },
    { f: fRear - 0.028, wScale: 0.85, topU: rearBulkTopU - 0.024, arch: 0.01 },
  ];
  const rearRings: LocalLoftVertex[][] = rearStations.map((st) => {
    const w = wOut * st.wScale;
    const midU = (botU + st.topU) * 0.52;
    return [
      { f: st.f, r: -w * 0.92, u: botU, col: darkOut },
      { f: st.f, r: -w, u: midU, col: outerCol },
      { f: st.f, r: -w * 0.92, u: st.topU - 0.01, col: outerCol },
      { f: st.f, r: -w * 0.55, u: st.topU + st.arch * 0.5, col: outerCol },
      { f: st.f, r: 0, u: st.topU + st.arch, col: rimCol },
      { f: st.f, r: w * 0.55, u: st.topU + st.arch * 0.5, col: outerCol },
      { f: st.f, r: w * 0.92, u: st.topU - 0.01, col: outerCol },
      { f: st.f, r: w, u: midU, col: outerCol },
      { f: st.f, r: w * 0.92, u: botU, col: darkOut },
    ];
  });
  car.loft(rearRings, outerMat, { capStart: true, capEnd: true });

  // 3. Solid continuous under-car floor pan + forward footwell bulkhead (elevated cleanly above rail chord sag!)
  // Bottom underside belly plate seals the bottom of the car cleanly at botU = 0.022
  car.box(
    (fRear + f1) * 0.5,
    0,
    botU + 0.008,
    (f1 - fRear) * 0.5 + 0.01,
    wOut * 0.91,
    0.009,
    darkOut,
    outerMat,
  );
  // Main interior floor pan spanning continuously from fRear to fDash + 0.018 with subtle forward toe-board ramp
  const floorDark = scaleRgb(floorCol, 0.72);
  car.loft(
    [
      [
        { f: fRear + 0.005, r: -floorHalfW, u: floorU, col: floorDark },
        { f: fRear + 0.005, r: 0, u: floorU - 0.002, col: floorDark },
        { f: fRear + 0.005, r: floorHalfW, u: floorU, col: floorDark },
      ],
      [
        { f: 0, r: -floorHalfW, u: floorU, col: floorDark },
        { f: 0, r: 0, u: floorU - 0.002, col: floorDark },
        { f: 0, r: floorHalfW, u: floorU, col: floorDark },
      ],
      [
        { f: fRampStart, r: -floorHalfW, u: floorU, col: floorCol },
        { f: fRampStart, r: 0, u: floorU - 0.001, col: floorCol },
        { f: fRampStart, r: floorHalfW, u: floorU, col: floorCol },
      ],
      [
        { f: fRampEnd, r: -floorHalfW, u: frontFloorU, col: floorCol },
        { f: fRampEnd, r: 0, u: frontFloorU - 0.001, col: floorCol },
        { f: fRampEnd, r: floorHalfW, u: frontFloorU, col: floorCol },
      ],
      [
        { f: fRampEnd, r: -floorHalfW, u: rimU + 0.005, col: innerWallCol },
        { f: fRampEnd, r: 0, u: rimU + 0.009, col: innerWallCol },
        { f: fRampEnd, r: floorHalfW, u: rimU + 0.005, col: innerWallCol },
      ],
    ],
    innerMat,
  );

  // 4. Tactile floor tread / plank / deck detail following the sloped toe-board so looking straight down reads unmistakably as a solid real car floor!
  const footF0 = 0.098;
  const footF1 = f1 - 0.006;
  if (floorStyle === 'ribbed-rubber') {
    const ribCol = mixRgb(floorCol, [0.42, 0.46, 0.52], 0.34);
    const cleatCol: Rgb3 = [0.48, 0.52, 0.58];
    const ribCount = 7;
    for (let i = -ribCount; i <= ribCount; i++) {
      const rPos = (i / (ribCount + 0.6)) * (wIn - 0.014);
      const isCenter = i === 0;
      pushSlopedStrip(
        footF0,
        footF1,
        rPos,
        isCenter ? 0.008 : 0.0042,
        isCenter ? 0.0064 : 0.004,
        isCenter ? scaleRgb(ribCol, 1.15) : ribCol,
        PovMaterial.Paint,
      );
    }
    // Transverse brushed-aluminum anti-slip heel footrest strips in the footwell
    for (const hf of [0.165, 0.235, 0.295]) {
      if (hf < f1 - 0.015) {
        pushSlopedStrip(
          hf - 0.008,
          hf + 0.008,
          0,
          wIn - 0.018,
          0.0056,
          cleatCol,
          PovMaterial.SteelTrack,
        );
      }
    }
  } else if (floorStyle === 'wood-planks') {
    const plankA: Rgb3 = [0.42, 0.25, 0.13];
    const plankB: Rgb3 = [0.35, 0.2, 0.1];
    const brassCleat: Rgb3 = [0.76, 0.62, 0.3];
    const plankCount = 7;
    const plankSpan = (wIn * 1.92) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const rPos = -wIn * 0.96 + (i + 0.5) * plankSpan;
      pushSlopedStrip(
        footF0,
        footF1 + 0.002,
        rPos,
        plankSpan * 0.43,
        0.0046,
        i % 2 === 0 ? plankA : plankB,
        PovMaterial.WoodTrack,
      );
    }
    for (const hf of [0.18, 0.255]) {
      pushSlopedStrip(
        hf - 0.007,
        hf + 0.007,
        0,
        wIn - 0.018,
        0.0068,
        brassCleat,
        PovMaterial.SteelTrack,
      );
    }
  } else if (floorStyle === 'mine-planks') {
    const oakA: Rgb3 = [0.44, 0.27, 0.14];
    const oakB: Rgb3 = [0.36, 0.21, 0.11];
    const ironCleat: Rgb3 = [0.24, 0.26, 0.3];
    let idx = 0;
    for (let pf = 0.115; pf < f1 - 0.015; pf += 0.042) {
      pushSlopedStrip(
        pf - 0.017,
        pf + 0.017,
        0,
        wIn - 0.008,
        0.0048,
        idx++ % 2 === 0 ? oakA : oakB,
        PovMaterial.WoodTrack,
      );
    }
    for (const side of [-1, 1] as const) {
      pushSlopedStrip(
        footF0,
        footF1 - 0.004,
        side * (wIn * 0.56),
        0.009,
        0.0072,
        ironCleat,
        PovMaterial.SteelTrack,
      );
    }
  } else {
    // 'marine-deck': non-slip teak/slate deck slats + scupper channels
    const slatA: Rgb3 = [0.46, 0.49, 0.54];
    const slatB: Rgb3 = [0.38, 0.41, 0.46];
    const slatCount = 6;
    const slatSpan = (wIn * 1.88) / slatCount;
    for (let i = 0; i < slatCount; i++) {
      const rPos = -wIn * 0.94 + (i + 0.5) * slatSpan;
      pushSlopedStrip(
        footF0,
        footF1,
        rPos,
        slatSpan * 0.41,
        0.0046,
        i % 2 === 0 ? slatA : slatB,
        PovMaterial.Paint,
      );
    }
    for (const hf of [0.18, 0.255]) {
      pushSlopedStrip(
        hf - 0.007,
        hf + 0.007,
        0,
        wIn - 0.016,
        0.0064,
        [0.22, 0.25, 0.3],
        PovMaterial.Paint,
      );
    }
  }

  // 5. Sculpted contoured seat cushion pan, side bolsters & padded headrest behind the rider
  buildSculptedSeatAndBackrest(
    car,
    opts.seatCol ?? [0.17, 0.19, 0.23],
    opts.bolsterCol ?? [0.22, 0.25, 0.3],
    outerCol,
    {
      innerW: wIn,
      floorU,
      seatMat: opts.seatMat ?? PovMaterial.Paint,
      shellMat: outerMat,
      trimCol: opts.trimCol ?? rimCol,
      headrestTopU: opts.headrestTopU ?? 0.184,
      fRear,
    },
  );
}

/**
 * Front car shell for bobsled and transport rides: open cockpit bay behind a padded dashboard
 * lip, sloped fiberglass nose hood with a flush stripe, tinted windscreen and clamshell lap bar.
 * (Steel and wooden coaster cockpits come from `coaster-pov-vehicles`.)
 */
function buildSteelCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.66);
  const cockpitWall = scaleRgb(primary, 0.36);
  const chrome: Rgb3 = [0.84, 0.88, 0.92];
  const carbon: Rgb3 = [0.13, 0.15, 0.18];

  // 1. Full 360° watertight wraparound cockpit tub (`f = -0.245..0.325`) with ribbed rubber floor,
  //    continuous sidewalls/armrests, bucket seat, contoured backrest & curved rear cowling!
  buildOpenCockpitBay(
    car,
    primary,
    mixRgb(primary, darkBody, 0.2),
    cockpitWall,
    carbon,
    PovMaterial.GlossCar,
    PovMaterial.Paint,
    {
      fStart: -0.245,
      fDash: 0.325,
      outerW: 0.194,
      innerW: 0.164,
      rimU: 0.106,
      botU: 0.022,
      floorStyle: 'ribbed-rubber',
      seatCol: [0.16, 0.18, 0.22],
      bolsterCol: [0.22, 0.24, 0.29],
      trimCol: mixRgb(primary, accent, 0.35),
      headrestTopU: 0.188,
    },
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

  // Tight vertex pairs create a RAZOR-SHARP flush lacquered racing stripe across a silky 16-ring × 19-pt aerodynamic hood!
  const rings: LocalLoftVertex[][] = stations.map((st, idx) => {
    const isHood = idx <= 4;
    const midU = (st.botU + st.shoulderU) * 0.54;
    const lowMidU = (st.botU + midU) * 0.5;
    const highMidU = (midU + st.shoulderU) * 0.52;
    const stripeCol = isHood ? accent : primary;
    const shoulderCol = mixRgb(primary, darkBody, 0.16);
    const sw = Math.min(0.024, st.w * 0.24);
    const swOut = sw + 0.002;
    return [
      { f: st.f, r: -st.w * 0.94, u: st.botU, col: darkBody },
      { f: st.f, r: -st.w * 0.985, u: lowMidU, col: shoulderCol },
      { f: st.f, r: -st.w, u: midU, col: shoulderCol },
      { f: st.f, r: -st.w * 0.98, u: highMidU, col: primary },
      { f: st.f, r: -st.w * 0.91, u: st.shoulderU, col: primary },
      { f: st.f, r: -st.w * 0.72, u: st.topU + st.crownArch * 0.28, col: primary },
      { f: st.f, r: -st.w * 0.44, u: st.topU + st.crownArch * 0.68, col: primary },
      { f: st.f, r: -swOut, u: st.topU + st.crownArch * 0.96, col: primary },
      { f: st.f, r: -sw, u: st.topU + st.crownArch * 0.98, col: stripeCol },
      { f: st.f, r: 0, u: st.topU + st.crownArch * 1.04, col: stripeCol },
      { f: st.f, r: sw, u: st.topU + st.crownArch * 0.98, col: stripeCol },
      { f: st.f, r: swOut, u: st.topU + st.crownArch * 0.96, col: primary },
      { f: st.f, r: st.w * 0.44, u: st.topU + st.crownArch * 0.68, col: primary },
      { f: st.f, r: st.w * 0.72, u: st.topU + st.crownArch * 0.28, col: primary },
      { f: st.f, r: st.w * 0.91, u: st.shoulderU, col: primary },
      { f: st.f, r: st.w * 0.98, u: highMidU, col: primary },
      { f: st.f, r: st.w, u: midU, col: shoulderCol },
      { f: st.f, r: st.w * 0.985, u: lowMidU, col: shoulderCol },
      { f: st.f, r: st.w * 0.94, u: st.botU, col: darkBody },
    ];
  });
  car.loft(resampleLoftRings(rings, 3), PovMaterial.GlossCar, { capEnd: true });

  // 3. Silky-smooth 24-step × 14-sided padded dashboard cowl bolster framing the rear hood lip
  const cowlRimPath: Array<[number, number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const s = (i / 24) * 2 - 1;
    const absS = Math.abs(s);
    cowlRimPath.push([0.324 - absS * absS * 0.025, s * 0.175, 0.114 - absS * absS * 0.008]);
  }
  car.tube(cowlRimPath, 0.0088, 14, carbon, PovMaterial.Paint, { capStart: true, capEnd: true });

  // 4. Smoothly curved 18-segment × 3-row tinted aerodynamic windscreen with sleek chrome lower bezel
  const visorSegs = 18;
  const visorRows: LocalLoftVertex[][] = [0, 0.5, 1].map((vT) => {
    const row: LocalLoftVertex[] = [];
    for (let i = 0; i <= visorSegs; i++) {
      const s = (i / visorSegs) * 2 - 1;
      const absS = Math.abs(s);
      const halfSpan = 0.12 - vT * 0.022;
      const f = 0.35 + vT * 0.034 - absS * absS * (0.02 + vT * 0.002);
      const u = 0.119 + vT * 0.008 - absS * absS * 0.007;
      const cA: Rgb3 = [0.1 + 0.05 * (1 - absS), 0.2 + 0.07 * (1 - absS), 0.3 + 0.1 * (1 - absS)];
      const cB: Rgb3 = [0.22 + 0.06 * (1 - absS), 0.38 + 0.1 * (1 - absS), 0.52 + 0.1 * (1 - absS)];
      row.push({ f, r: s * halfSpan, u, col: mixRgb(cA, cB, vT) });
    }
    return row;
  });
  car.loft(visorRows, PovMaterial.Glass);

  // 5. Smooth curved carbon-fiber lower aerodynamic front splitter at the prow
  car.tube(
    resampleCarPolyline(
      [
        [0.54, -0.105, 0.026],
        [0.595, -0.052, 0.025],
        [0.62, 0, 0.025],
        [0.595, 0.052, 0.025],
        [0.54, 0.105, 0.026],
      ],
      3,
    ),
    0.0072,
    12,
    carbon,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );

  // 6. Restraint: ergonomic clamshell lap bar (bobsled and transport cars)
  buildErgonomicLapBar(car, [0.14, 0.15, 0.18], chrome);
}

/**
 * Builds the rugged Mine Train ore cart front: open timber-slatted seating bay, beveled oak front
 * deck, forged wrought-iron corner brackets & reinforcement straps, centered brass miner's lantern
 * with hooded chimney & glowing lens, and heavy wrought-iron grab bar!
 */
function buildMineTrainCockpit(car: CarLocalBuilder, primary: Rgb3, isCustomColor = false): void {
  const tintMix = isCustomColor ? 0.78 : 0.25;
  const oakLight = mixRgb([0.58, 0.37, 0.2], primary, tintMix);
  const oakMid = mixRgb([0.46, 0.28, 0.14], primary, tintMix);
  const oakDark = scaleRgb(oakMid, 0.62);
  const floorWood: Rgb3 = [0.22, 0.14, 0.08];
  const iron: Rgb3 = [0.2, 0.22, 0.25];
  const ironHighlight: Rgb3 = [0.34, 0.36, 0.4];
  const brass: Rgb3 = [0.88, 0.7, 0.28];
  const lampGlow: Rgb3 = [1.0, 0.92, 0.62];

  // 1. Full 360° timber-walled ore-cart tub (`f = -0.245..0.335`) with planked oak floor,
  //    iron cleats, timber bench seat, planked backrest & forged iron gunwale trim!
  buildOpenCockpitBay(
    car,
    oakMid,
    iron,
    oakDark,
    floorWood,
    PovMaterial.WoodTrack,
    PovMaterial.WoodTrack,
    {
      fStart: -0.245,
      fDash: 0.335,
      outerW: 0.194,
      innerW: 0.164,
      rimU: 0.108,
      botU: 0.022,
      floorStyle: 'mine-planks',
      seatCol: [0.42, 0.26, 0.13],
      bolsterCol: [0.32, 0.19, 0.1],
      trimCol: iron,
      seatMat: PovMaterial.WoodTrack,
      headrestTopU: 0.184,
    },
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
  // Forged iron corner brackets sweeping continuously from rear ore-cart bulkhead to sloped front prow
  for (const side of [-1, 1] as const) {
    car.tube(
      resampleCarPolyline(
        [
          [-0.255, side * 0.184, 0.132],
          [-0.1, side * 0.194, 0.122],
          [0.08, side * 0.194, 0.116],
          [0.22, side * 0.194, 0.112],
          [0.335, side * 0.19, 0.114],
          [0.44, side * 0.172, 0.104],
          [0.555, side * 0.14, 0.088],
        ],
        3,
      ),
      0.0095,
      12,
      iron,
      PovMaterial.SteelTrack,
      { capStart: true, capEnd: true },
    );
    car.box(0.548, side * 0.136, 0.056, 0.011, 0.012, 0.032, ironHighlight, PovMaterial.SteelTrack);
  }

  // 4. Centered 16-sided vintage brass miner's lantern with flanged reflector bezel, chimney hood & glowing lens
  car.box(0.525, 0, 0.094, 0.016, 0.024, 0.007, iron, PovMaterial.SteelTrack);
  car.cylinder(
    [0.505, 0, 0.112],
    [0.546, 0, 0.112],
    0.0195,
    0.024,
    16,
    brass,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [0.543, 0, 0.112],
    [0.55, 0, 0.112],
    0.0255,
    0.0245,
    16,
    ironHighlight,
    PovMaterial.SteelTrack,
  );
  // Vintage top lantern chimney hood
  car.cylinder(
    [0.524, 0, 0.131],
    [0.524, 0, 0.146],
    0.0125,
    0.007,
    14,
    ironHighlight,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [0.546, 0, 0.112],
    [0.555, 0, 0.112],
    0.0185,
    0.017,
    16,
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
 * Builds the full 360° hollowed cedar timber Log Flume dugout boat sitting naturally in the water trough:
 * continuous carved log hull from stern (`f = -0.275`) to upturned bow (`f = +0.59`), elevated interior
 * cedar plank floorboards & foot cleats, wraparound cedar gunwales, rear carved log transom, cushioned
 * bench seat & carved timber backrest, wrought-iron binding bands, and stainless-steel grab bar!
 */
function buildLogFlumeCockpit(car: CarLocalBuilder, primary: Rgb3, isCustomColor = false): void {
  const tint = (base: Rgb3, strength = 0.72): Rgb3 =>
    isCustomColor ? mixRgb(base, primary, strength) : base;
  const barkOuter: Rgb3 = tint([0.42, 0.24, 0.12], 0.74);
  const barkMid: Rgb3 = tint([0.52, 0.32, 0.16], 0.74);
  const carvedWood: Rgb3 = tint([0.72, 0.5, 0.28], 0.64);
  const carvedInner: Rgb3 = tint([0.56, 0.37, 0.2], 0.64);
  const dampFloor: Rgb3 = tint([0.28, 0.17, 0.09], 0.45);
  const plankLight: Rgb3 = tint([0.54, 0.35, 0.18], 0.5);
  const plankMid: Rgb3 = tint([0.44, 0.27, 0.14], 0.5);
  const ironBand: Rgb3 = [0.22, 0.24, 0.27];
  const steelGrip: Rgb3 = [0.78, 0.82, 0.86];

  // Smooth rounded hollowed cedar log hull sweeping full 360° from stern (-0.275) to bow (+0.59)
  // strictly inside the r = ±0.21 water trough walls!
  const stations: ReadonlyArray<{
    f: number;
    w: number;
    rimU: number;
    botU: number;
    innerW: number;
    floorU: number;
  }> = [
    { f: -0.275, w: 0.132, rimU: 0.118, botU: 0.024, innerW: 0.092, floorU: 0.068 },
    { f: -0.22, w: 0.156, rimU: 0.118, botU: 0.018, innerW: 0.122, floorU: 0.062 },
    { f: -0.1, w: 0.164, rimU: 0.112, botU: 0.016, innerW: 0.132, floorU: 0.058 },
    { f: 0.06, w: 0.164, rimU: 0.108, botU: 0.016, innerW: 0.132, floorU: 0.058 },
    { f: 0.22, w: 0.164, rimU: 0.106, botU: 0.016, innerW: 0.132, floorU: 0.058 },
    { f: 0.325, w: 0.162, rimU: 0.108, botU: 0.016, innerW: 0.128, floorU: 0.06 },
    { f: 0.42, w: 0.146, rimU: 0.106, botU: 0.018, innerW: 0.11, floorU: 0.064 },
    { f: 0.505, w: 0.112, rimU: 0.098, botU: 0.026, innerW: 0.072, floorU: 0.072 },
    { f: 0.56, w: 0.068, rimU: 0.088, botU: 0.042, innerW: 0.022, floorU: 0.078 },
    { f: 0.59, w: 0.028, rimU: 0.078, botU: 0.056, innerW: 0.004, floorU: 0.074 },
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
      { f: st.f, r: -st.innerW * 0.72, u: st.floorU, col: dampFloor },
      { f: st.f, r: 0, u: st.floorU - 0.002, col: dampFloor },
      { f: st.f, r: st.innerW * 0.72, u: st.floorU, col: dampFloor },
      { f: st.f, r: st.innerW, u: st.rimU - 0.006, col: carvedInner },
      { f: st.f, r: st.w * 0.88, u: st.rimU, col: carvedWood },
      { f: st.f, r: st.w, u: upperU, col: barkOuter },
      { f: st.f, r: st.w * 0.98, u: midU, col: barkMid },
      { f: st.f, r: st.w * 0.72, u: st.botU, col: barkOuter },
    ];
  });
  car.loft(resampleLoftRings(outerRings, 2), PovMaterial.WoodTrack, {
    capStart: true,
    capEnd: true,
  });

  // Interior longitudinal cedar duckboard floorboards & transverse foot-brace cleats (elevated above water!)
  const plankCount = 5;
  const deckHalfW = 0.118;
  const plankSpan = (deckHalfW * 2) / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const rPos = -deckHalfW + (i + 0.5) * plankSpan;
    car.box(
      0.11,
      rPos,
      0.062,
      0.34,
      plankSpan * 0.42,
      0.0032,
      i % 2 === 0 ? plankLight : plankMid,
      PovMaterial.WoodTrack,
    );
  }
  for (const cf of [0.165, 0.245, 0.325]) {
    car.box(cf, 0, 0.0665, 0.009, 0.114, 0.0032, carvedWood, PovMaterial.WoodTrack);
  }

  // Solid carved stern log transom bulkhead sealing the rear end cleanly behind the rider
  car.loft(
    [
      [
        { f: -0.225, r: -0.145, u: 0.036, col: barkOuter },
        { f: -0.225, r: -0.148, u: 0.116, col: carvedWood },
        { f: -0.225, r: -0.075, u: 0.142, col: carvedWood },
        { f: -0.225, r: 0, u: 0.15, col: carvedWood },
        { f: -0.225, r: 0.075, u: 0.142, col: carvedWood },
        { f: -0.225, r: 0.148, u: 0.116, col: carvedWood },
        { f: -0.225, r: 0.145, u: 0.036, col: barkOuter },
      ],
      [
        { f: -0.28, r: -0.115, u: 0.036, col: barkOuter },
        { f: -0.28, r: -0.12, u: 0.112, col: barkMid },
        { f: -0.28, r: -0.06, u: 0.132, col: barkMid },
        { f: -0.28, r: 0, u: 0.138, col: barkOuter },
        { f: -0.28, r: 0.06, u: 0.132, col: barkMid },
        { f: -0.28, r: 0.12, u: 0.112, col: barkMid },
        { f: -0.28, r: 0.115, u: 0.036, col: barkOuter },
      ],
    ],
    PovMaterial.WoodTrack,
    { capStart: true, capEnd: true },
  );

  // Cushioned waterproof timber bench seat & angled backrest cleanly behind the rider
  buildSculptedSeatAndBackrest(car, tint([0.34, 0.22, 0.13], 0.5), carvedWood, barkMid, {
    innerW: 0.138,
    floorU: 0.062,
    seatMat: PovMaterial.WoodTrack,
    shellMat: PovMaterial.WoodTrack,
    trimCol: carvedWood,
    headrestTopU: 0.18,
    fRear: -0.242,
  });

  // Solid carved bow deck plug filling the upturned wooden log prow tip cleanly
  car.loft(
    resampleLoftRings(
      [
        [
          { f: 0.42, r: -0.118, u: 0.098, col: carvedInner },
          { f: 0.42, r: -0.06, u: 0.102, col: carvedWood },
          { f: 0.42, r: 0, u: 0.104, col: carvedWood },
          { f: 0.42, r: 0.06, u: 0.102, col: carvedWood },
          { f: 0.42, r: 0.118, u: 0.098, col: carvedInner },
        ],
        [
          { f: 0.51, r: -0.095, u: 0.094, col: carvedInner },
          { f: 0.51, r: -0.048, u: 0.098, col: carvedWood },
          { f: 0.51, r: 0, u: 0.1, col: carvedWood },
          { f: 0.51, r: 0.048, u: 0.098, col: carvedWood },
          { f: 0.51, r: 0.095, u: 0.094, col: carvedInner },
        ],
        [
          { f: 0.57, r: -0.048, u: 0.084, col: barkMid },
          { f: 0.57, r: -0.024, u: 0.087, col: carvedWood },
          { f: 0.57, r: 0, u: 0.089, col: carvedWood },
          { f: 0.57, r: 0.024, u: 0.087, col: carvedWood },
          { f: 0.57, r: 0.048, u: 0.084, col: barkMid },
        ],
      ],
      3,
    ),
    PovMaterial.WoodTrack,
    { capStart: true, capEnd: true },
  );

  // Rounded carved cedar gunwale rails sweeping continuously from stern (-0.265) to bow (+0.562)!
  for (const side of [-1, 1] as const) {
    car.tube(
      resampleCarPolyline(
        [
          [-0.265, side * 0.122, 0.12],
          [-0.18, side * 0.146, 0.118],
          [-0.04, side * 0.15, 0.114],
          [0.12, side * 0.15, 0.11],
          [0.24, side * 0.149, 0.109],
          [0.32, side * 0.146, 0.11],
          [0.42, side * 0.128, 0.107],
          [0.505, side * 0.094, 0.099],
          [0.562, side * 0.046, 0.088],
        ],
        3,
      ),
      0.0142,
      12,
      carvedWood,
      PovMaterial.WoodTrack,
      { capStart: true, capEnd: true },
    );
  }

  // Forged wrought-iron log binding bands hugging both carved timber bow and stern tightly
  for (const [bandF, bandW, bandU] of [
    [-0.245, 0.136, 0.132],
    [0.46, 0.118, 0.099],
    [0.535, 0.074, 0.09],
  ] as const) {
    car.tube(
      resampleCarPolyline(
        [
          [bandF, -bandW, bandU - 0.014],
          [bandF, -bandW * 0.62, bandU + 0.001],
          [bandF, 0, bandU + 0.006],
          [bandF, bandW * 0.62, bandU + 0.001],
          [bandF, bandW, bandU - 0.014],
        ],
        3,
      ),
      0.0064,
      10,
      ironBand,
      PovMaterial.SteelTrack,
    );
  }

  // Classic 14-sided curved stainless-steel hand-hold bar anchored solidly INSIDE both carved timber gunwales
  car.tube(
    resampleCarPolyline(
      [
        [0.304, -0.142, 0.088],
        [0.296, -0.132, 0.116],
        [0.287, -0.094, 0.125],
        [0.284, 0, 0.127],
        [0.287, 0.094, 0.125],
        [0.296, 0.132, 0.116],
        [0.304, 0.142, 0.088],
      ],
      3,
    ),
    0.0078,
    14,
    steelGrip,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );
}

/**
 * Builds the FULL 360° closed circular inflatable River Rapids pontoon raft sitting naturally
 * in the water channel: seamless 360° plump inflatable bumper torus, 360° rubber rub-strake,
 * watertight circular ribbed non-slip floor deck, waterproof seat & curved backrest bolster,
 * and a 4-spoke stainless-steel circular center grab ring!
 */
function buildRiverRapidsCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const rubStrake: Rgb3 = [0.15, 0.17, 0.2];
  const deckCol: Rgb3 = [0.24, 0.28, 0.33];
  const deckRib: Rgb3 = [0.34, 0.38, 0.44];
  const deckDark: Rgb3 = [0.17, 0.2, 0.24];
  const steelRing: Rgb3 = [0.84, 0.88, 0.92];
  const seatPad: Rgb3 = [0.18, 0.2, 0.25];
  const bolsterPad = mixRgb(primary, [0.18, 0.2, 0.24], 0.45);

  // Full 360° closed inflatable pontoon torus centered at f = +0.085 (prow +0.40, stern -0.23)
  // with max |r| = 0.160 + 0.032 = 0.192 strictly inside the r = ±0.21 rapids trough walls!
  const steps = 40;
  const centerF = 0.085;
  const radF = 0.315;
  const radR = 0.16;
  const tubeR = 0.032;
  const ringPts: Array<[number, number, number]> = [];
  const strakePts: Array<[number, number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const f = centerF + ca * radF;
    const r = sa * radR;
    const u = 0.078 + ca * 0.005;
    ringPts.push([f, r, u]);
    strakePts.push([centerF + ca * (radF + tubeR * 0.72), sa * (radR + tubeR * 0.72), u + 0.011]);
  }
  car.tube(ringPts, tubeR, 16, primary, PovMaterial.Paint, { capStart: false, capEnd: false });
  car.tube(strakePts, 0.0105, 12, rubStrake, PovMaterial.Paint, { capStart: false, capEnd: false });

  // Full 360° watertight circular non-slip raft floor deck extending cleanly under the entire pontoon ring!
  const floorSegs = 28;
  const floorU = 0.056;
  const floorRings: LocalLoftVertex[][] = [0.02, 0.52, 0.98].map((scale, idx) => {
    const ring: LocalLoftVertex[] = [];
    const col = idx === 0 ? deckDark : deckCol;
    for (let i = 0; i <= floorSegs; i++) {
      const a = (i / floorSegs) * Math.PI * 2;
      const f = centerF + Math.cos(a) * (radF * 0.98) * scale;
      const r = Math.sin(a) * (radR * 0.98) * scale;
      ring.push({ f, r, u: floorU + scale * 0.004, col });
    }
    return ring;
  });
  car.loft(floorRings, PovMaterial.Paint);

  // Radial anti-slip rubber deck tread strips across the circular raft floor
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    car.tube(
      [
        [centerF + ca * 0.045, sa * 0.032, floorU + 0.005],
        [centerF + ca * (radF * 0.84), sa * (radR * 0.84), floorU + 0.006],
      ],
      0.0045,
      6,
      deckRib,
      PovMaterial.Paint,
      { capStart: true, capEnd: true },
    );
  }

  // Contoured waterproof bench seat pad & curved rear inflatable backrest hugging the stern pontoon!
  buildSculptedSeatAndBackrest(car, seatPad, bolsterPad, primary, {
    innerW: 0.132,
    floorU: floorU + 0.004,
    seatMat: PovMaterial.Paint,
    shellMat: PovMaterial.Paint,
    trimCol: primary,
    headrestTopU: 0.178,
    fRear: -0.228,
  });

  // Iconic central stainless-steel circular grab ring mounted on a stout flanged center pedestal with 4 radial spokes!
  const hubF = 0.275;
  const grabRad = 0.062;
  const ringU = 0.112;
  car.cylinder(
    [hubF, 0, floorU],
    [hubF, 0, floorU + 0.012],
    0.034,
    0.024,
    14,
    rubStrake,
    PovMaterial.SteelTrack,
  );
  car.cylinder(
    [hubF, 0, floorU + 0.008],
    [hubF, 0, ringU + 0.004],
    0.019,
    0.015,
    14,
    rubStrake,
    PovMaterial.SteelTrack,
  );
  for (const angle of [0.4, Math.PI - 0.4, Math.PI + 0.4, Math.PI * 2 - 0.4]) {
    car.tube(
      [
        [hubF, 0, ringU - 0.008],
        [hubF + Math.cos(angle) * grabRad, Math.sin(angle) * grabRad, ringU],
      ],
      0.0055,
      8,
      steelRing,
      PovMaterial.SteelTrack,
    );
  }
  const grabPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    grabPts.push([hubF + Math.cos(a) * grabRad, Math.sin(a) * grabRad, ringU]);
  }
  car.tube(grabPts, 0.0084, 14, steelRing, PovMaterial.SteelTrack);
}

/**
 * Builds a full 360° sleek fiberglass Splash Boat / Water Boat sitting naturally in the water trough:
 * continuous wraparound hull & marine non-slip deck, bench seat, rear transom, rub-rail & lap bar.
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
    {
      fStart: -0.245,
      fDash: 0.33,
      outerW: 0.166,
      innerW: 0.138,
      rimU: 0.104,
      botU: 0.018,
      floorStyle: 'marine-deck',
      seatCol: [0.22, 0.28, 0.36],
      bolsterCol: [0.82, 0.85, 0.9],
      trimCol: hullWhite,
      headrestTopU: 0.184,
    },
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
  car.loft(resampleLoftRings(rings, 3), PovMaterial.GlossCar, { capEnd: true });

  // Continuous wraparound rubber rub-rail encircling stern, sides, and bow prow!
  car.tube(
    resampleCarPolyline(
      [
        [-0.268, 0, 0.128],
        [-0.25, -0.154, 0.124],
        [-0.08, -0.166, 0.112],
        [0.14, -0.166, 0.106],
        [0.34, -0.16, 0.108],
        [0.45, -0.128, 0.104],
        [0.545, -0.06, 0.094],
        [0.585, 0, 0.086],
        [0.545, 0.06, 0.094],
        [0.45, 0.128, 0.104],
        [0.34, 0.16, 0.108],
        [0.14, 0.166, 0.106],
        [-0.08, 0.166, 0.112],
        [-0.25, 0.154, 0.124],
        [-0.268, 0, 0.128],
      ],
      3,
    ),
    0.0088,
    12,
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
 * Builds the exhilarating open-air FLOORLESS Inverted / Suspended Coaster seat & overhead carriage:
 * - Authentically floorless beneath the rider's dangling feet (`f > +0.115` open air below!)
 * - Contoured under-slung fiberglass & matte-foam bucket seat cushion (`u = -0.142..-0.166`, strictly > ground)
 * - High sculpted backrest & padded headrest wings cleanly behind the rider (`f = -0.145..-0.205`)
 * - Heavy rear steel support spine rising solidly behind the backrest into the overhead rail beam & wheel bogies
 * - Swept peripheral C-frame connecting the front overhead bogie cleanly down into the OTSR harness & seat bolsters!
 */
function buildInvertedCoasterCockpit(
  car: CarLocalBuilder,
  primary: Rgb3,
  railRiseTiles: number,
): void {
  const foam: Rgb3 = [0.14, 0.15, 0.18];
  const seatCushion: Rgb3 = [0.18, 0.2, 0.24];
  const seatDark: Rgb3 = [0.12, 0.13, 0.16];
  const shellDark = scaleRgb(primary, 0.68);
  const chrome: Rgb3 = [0.84, 0.88, 0.92];
  const darkMetal: Rgb3 = [0.22, 0.25, 0.3];
  const bogieU = Math.max(0.22, railRiseTiles - 0.005);

  // 1. Under-slung contoured bucket seat cushion (authentically floorless beyond f = +0.115!)
  // Every vertex stays at u >= -0.166 (ground deckOffset = 0.19 -> strictly above terrain!)
  // and dist >= 0.122 from suspended eye (0, 0, -0.02)!
  const seatStations: ReadonlyArray<{
    f: number;
    w: number;
    uTop: number;
    uSide: number;
    uBot: number;
  }> = [
    { f: -0.165, w: 0.138, uTop: -0.146, uSide: -0.136, uBot: -0.166 },
    { f: -0.06, w: 0.144, uTop: -0.144, uSide: -0.132, uBot: -0.166 },
    { f: 0.055, w: 0.142, uTop: -0.142, uSide: -0.134, uBot: -0.164 },
    { f: 0.115, w: 0.132, uTop: -0.15, uSide: -0.148, uBot: -0.166 },
  ];
  const seatRings: LocalLoftVertex[][] = seatStations.map((st) => [
    { f: st.f, r: -st.w * 0.86, u: st.uBot, col: shellDark },
    { f: st.f, r: -st.w, u: (st.uBot + st.uSide) * 0.5, col: primary },
    { f: st.f, r: -st.w * 0.94, u: st.uSide, col: foam },
    { f: st.f, r: -st.w * 0.48, u: st.uTop, col: seatCushion },
    { f: st.f, r: 0, u: st.uTop - 0.004, col: seatDark },
    { f: st.f, r: st.w * 0.48, u: st.uTop, col: seatCushion },
    { f: st.f, r: st.w * 0.94, u: st.uSide, col: foam },
    { f: st.f, r: st.w, u: (st.uBot + st.uSide) * 0.5, col: primary },
    { f: st.f, r: st.w * 0.86, u: st.uBot, col: shellDark },
  ]);
  car.loft(seatRings, PovMaterial.GlossCar, { capStart: true, capEnd: true });

  // 2. Silky-smooth contoured suspended backrest & tapered headrest strictly behind f <= -0.135
  //    (tapers cleanly above shoulder height u = -0.06 so looking back reveals trailing suspended rows!)
  const backStations: ReadonlyArray<{
    u: number;
    fFront: number;
    fWing: number;
    fBack: number;
    w: number;
  }> = [
    { u: -0.158, fFront: -0.145, fWing: -0.13, fBack: -0.205, w: 0.142 },
    { u: -0.102, fFront: -0.15, fWing: -0.134, fBack: -0.208, w: 0.138 },
    { u: -0.058, fFront: -0.16, fWing: -0.15, fBack: -0.21, w: 0.114 },
    { u: -0.012, fFront: -0.172, fWing: -0.168, fBack: -0.208, w: 0.072 },
    { u: 0.022, fFront: -0.182, fWing: -0.18, fBack: -0.205, w: 0.056 },
  ];
  const backRings: LocalLoftVertex[][] = backStations.map((st) => [
    { f: st.fBack, r: -st.w * 0.82, u: st.u, col: shellDark },
    { f: (st.fBack + st.fWing) * 0.5, r: -st.w, u: st.u, col: primary },
    { f: st.fWing, r: -st.w * 0.92, u: st.u, col: foam },
    { f: st.fFront, r: -st.w * 0.45, u: st.u, col: seatCushion },
    { f: st.fFront - 0.004, r: 0, u: st.u, col: seatDark },
    { f: st.fFront, r: st.w * 0.45, u: st.u, col: seatCushion },
    { f: st.fWing, r: st.w * 0.92, u: st.u, col: foam },
    { f: (st.fBack + st.fWing) * 0.5, r: st.w, u: st.u, col: primary },
    { f: st.fBack, r: st.w * 0.82, u: st.u, col: shellDark },
  ]);
  car.loft(resampleLoftRings(backRings, 2), PovMaterial.GlossCar, { capStart: true, capEnd: true });

  // 3. Heavy structural rear steel support spine sweeping cleanly up behind backrest into overhead rail carriage!
  car.tube(
    resampleCarPolyline(
      [
        [-0.08, 0, -0.162],
        [-0.195, 0, -0.155],
        [-0.218, 0, -0.08],
        [-0.222, 0, 0.04],
        [-0.215, 0, bogieU - 0.03],
        [-0.18, 0, bogieU + 0.006],
        [0.08, 0, bogieU + 0.008],
        [0.34, 0, bogieU + 0.008],
      ],
      3,
    ),
    0.0175,
    12,
    darkMetal,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );

  // Rear overhead cross-yoke & twin rear wheel bogies clamped onto overhead rails
  car.tube(
    resampleCarPolyline(
      [
        [-0.18, -0.145, bogieU],
        [-0.18, 0, bogieU + 0.008],
        [-0.18, 0.145, bogieU],
      ],
      3,
    ),
    0.0122,
    12,
    darkMetal,
    PovMaterial.SteelTrack,
  );

  for (const side of [-1, 1] as const) {
    // Silky-smooth 30-point × 14-sided continuous peripheral C-frame connecting overhead rail bogie down to OTSR!
    const framePath = resampleCarPolyline(
      [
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
      ],
      3,
    );
    car.tube(
      framePath,
      (_i, t) => (t > 0.6 ? 0.0135 : 0.011),
      14,
      (_i, t) => (t < 0.52 ? darkMetal : t < 0.76 ? primary : foam),
      PovMaterial.Paint,
      { capStart: true, capEnd: false },
    );

    // Structural side tie-bar linking the bucket seat bolsters seamlessly into the lower OTSR harness frame
    car.tube(
      resampleCarPolyline(
        [
          [-0.145, side * 0.146, -0.128],
          [-0.02, side * 0.162, -0.128],
          [0.11, side * 0.178, -0.122],
          [0.218, side * 0.184, -0.1],
        ],
        3,
      ),
      0.009,
      10,
      darkMetal,
      PovMaterial.SteelTrack,
      { capStart: true, capEnd: true },
    );

    // Ergonomic 12-sided curved chrome rider grab handle integrated cleanly on each lower OTSR bar
    car.tube(
      resampleCarPolyline(
        [
          [0.244, side * 0.156, -0.116],
          [0.264, side * 0.148, -0.114],
          [0.275, side * 0.112, -0.122],
          [0.265, side * 0.096, -0.125],
        ],
        3,
      ),
      0.0048,
      12,
      chrome,
      PovMaterial.SteelTrack,
    );

    // Front & rear painted wheel-bogie carriages clamped cleanly onto the overhead track rails
    car.box(0.34, side * 0.145, bogieU, 0.038, 0.022, 0.018, primary, PovMaterial.GlossCar);
    car.box(-0.18, side * 0.145, bogieU, 0.036, 0.022, 0.018, primary, PovMaterial.GlossCar);
  }

  // Smooth 16-sided lower OTSR foam cross-bridge joining left & right continuous harness loops cleanly
  car.tube(
    resampleCarPolyline(
      [
        [0.265, -0.112, -0.128],
        [0.263, -0.056, -0.125],
        [0.262, 0, -0.124],
        [0.263, 0.056, -0.125],
        [0.265, 0.112, -0.128],
      ],
      3,
    ),
    0.0108,
    16,
    foam,
    PovMaterial.Paint,
  );
  // Sleek 16-sided rounded anodized center restraint clasp + brushed chrome trim rings
  car.cylinder(
    [0.262, -0.024, -0.124],
    [0.262, 0.024, -0.124],
    0.0128,
    0.0128,
    16,
    primary,
    PovMaterial.GlossCar,
  );
  for (const side of [-1, 1] as const) {
    car.cylinder(
      [0.262, side * 0.024, -0.124],
      [0.262, side * 0.031, -0.124],
      0.0124,
      0.0114,
      16,
      chrome,
      PovMaterial.SteelTrack,
    );
  }

  // Front overhead 12-sided steel cross-yoke linking the left & right rail wheel bogies cleanly
  car.tube(
    resampleCarPolyline(
      [
        [0.34, -0.145, bogieU],
        [0.34, 0, bogieU + 0.008],
        [0.34, 0.145, bogieU],
      ],
      3,
    ),
    0.0122,
    12,
    darkMetal,
    PovMaterial.SteelTrack,
  );
}

/**
 * Builds the full 360° Go-Kart / Motor Trail cockpit with continuous chassis floor pan & foot pedals,
 * wraparound side pods, front & rear rubber racing tires, racing bucket seat & headrest, chrome roll hoop,
 * rear engine cowling, and spoked steering wheel!
 */
function buildKartCockpit(car: CarLocalBuilder, primary: Rgb3): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.66);
  const rubber: Rgb3 = [0.13, 0.14, 0.16];
  const floorMat: Rgb3 = [0.17, 0.19, 0.22];
  const chrome: Rgb3 = [0.82, 0.86, 0.9];

  // 1. Full 360° wraparound racing kart floor pan, side pods, bucket seat & rear cowling!
  buildOpenCockpitBay(
    car,
    primary,
    rubber,
    darkBody,
    floorMat,
    PovMaterial.GlossCar,
    PovMaterial.Paint,
    {
      fStart: -0.245,
      fDash: 0.32,
      outerW: 0.168,
      innerW: 0.138,
      rimU: 0.094,
      botU: 0.02,
      floorStyle: 'ribbed-rubber',
      seatCol: [0.15, 0.16, 0.2],
      bolsterCol: [0.22, 0.23, 0.27],
      trimCol: accent,
      headrestTopU: 0.19,
    },
  );

  // 2. Compact aerodynamic racing kart nose fairing (`f = 0.315..0.525`)
  const stations = [
    { f: 0.315, w: 0.162, topU: 0.098, botU: 0.02 },
    { f: 0.39, w: 0.142, topU: 0.094, botU: 0.02 },
    { f: 0.465, w: 0.105, topU: 0.072, botU: 0.022 },
    { f: 0.525, w: 0.055, topU: 0.048, botU: 0.024 },
  ];
  const rings: LocalLoftVertex[][] = stations.map((st, idx) => {
    const stripe = idx <= 2 ? accent : primary;
    return [
      { f: st.f, r: -st.w, u: st.botU, col: darkBody },
      { f: st.f, r: -st.w * 0.88, u: st.topU, col: primary },
      { f: st.f, r: -st.w * 0.18, u: st.topU + 0.008, col: stripe },
      { f: st.f, r: st.w * 0.18, u: st.topU + 0.008, col: stripe },
      { f: st.f, r: st.w * 0.88, u: st.topU, col: primary },
      { f: st.f, r: st.w, u: st.botU, col: darkBody },
    ];
  });
  car.loft(resampleLoftRings(rings, 2), PovMaterial.GlossCar, { capEnd: true });

  // 3. Brushed-aluminum accelerator (right) & brake (left) pedals in the footwell
  for (const side of [-1, 1] as const) {
    car.box(0.285, side * 0.055, 0.088, 0.006, 0.018, 0.022, chrome, PovMaterial.SteelTrack);
    car.cylinder(
      [0.3, side * 0.055, 0.074],
      [0.285, side * 0.055, 0.088],
      0.0045,
      0.0045,
      8,
      rubber,
      PovMaterial.SteelTrack,
    );
  }

  // 4. Front & rear wide rubber racing slicks flanking the kart chassis
  for (const side of [-1, 1] as const) {
    car.cylinder(
      [0.42, side * 0.145, 0.048],
      [0.42, side * 0.195, 0.048],
      0.036,
      0.036,
      14,
      rubber,
      PovMaterial.Paint,
    );
    car.cylinder(
      [-0.185, side * 0.152, 0.054],
      [-0.185, side * 0.205, 0.054],
      0.042,
      0.042,
      14,
      rubber,
      PovMaterial.Paint,
    );
  }

  // 5. Chrome rear roll hoop arching cleanly behind the racing headrest
  car.tube(
    resampleCarPolyline(
      [
        [-0.225, -0.125, 0.125],
        [-0.23, -0.11, 0.215],
        [-0.235, -0.058, 0.258],
        [-0.235, 0, 0.266],
        [-0.235, 0.058, 0.258],
        [-0.23, 0.11, 0.215],
        [-0.225, 0.125, 0.125],
      ],
      3,
    ),
    0.0085,
    12,
    chrome,
    PovMaterial.SteelTrack,
    { capStart: true, capEnd: true },
  );

  // 6. Tilted chrome steering column, 3-spoke center hub & smooth 16-sided racing steering wheel rim
  car.cylinder([0.33, 0, 0.078], [0.274, 0, 0.124], 0.01, 0.01, 12, chrome, PovMaterial.SteelTrack);
  car.cylinder(
    [0.278, 0, 0.121],
    [0.268, 0, 0.128],
    0.014,
    0.014,
    12,
    primary,
    PovMaterial.GlossCar,
  );
  const wheelPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    wheelPts.push([0.272 - sa * 0.026, ca * 0.056, 0.124 + sa * 0.044]);
  }
  car.tube(wheelPts, 0.0082, 12, rubber, PovMaterial.Paint);
  for (const spokeA of [0, Math.PI, -Math.PI * 0.5]) {
    const ca = Math.cos(spokeA);
    const sa = Math.sin(spokeA);
    car.tube(
      [
        [0.272, 0, 0.124],
        [0.272 - sa * 0.026, ca * 0.056, 0.124 + sa * 0.044],
      ],
      0.0042,
      8,
      chrome,
      PovMaterial.SteelTrack,
    );
  }
}

/**
 * Builds an aerodynamic exterior 3D train car (for all other moving trains visible across the park
 * AND for the coupled trailing cars of the rider's own multi-car train) with ride-archetype-authentic
 * silhouette, wheel bogies resting on the rails, contoured seats/restraints, and coupler drawbars.
 */
function buildExteriorTrainCar(
  car: CarLocalBuilder,
  archetype: PovCarArchetype,
  primary: Rgb3,
  trailing: boolean,
  railRiseTiles: number,
  isCustomColor = false,
): void {
  const accent = carAccentColor(primary);
  const darkBody = scaleRgb(primary, 0.7);
  const bogieCol: Rgb3 = [0.2, 0.22, 0.26];
  const seatCol: Rgb3 = [0.16, 0.18, 0.22];
  const headrestCol: Rgb3 = [0.22, 0.25, 0.3];
  const chrome: Rgb3 = [0.82, 0.86, 0.9];

  if (archetype === 'inverted') {
    const bogieU = Math.max(0.22, railRiseTiles - 0.005);
    // Overhead wheel bogie riding directly on the rails + front coupler drawbar
    car.box(0, 0, bogieU, 0.14, 0.155, 0.024, bogieCol, PovMaterial.SteelTrack);
    if (trailing) {
      car.box(0.21, 0, bogieU, 0.08, 0.024, 0.016, bogieCol, PovMaterial.SteelTrack);
    }
    // Twin curved steel hanger arms + rear structural spine descending cleanly to under-slung seat row
    for (const side of [-1, 1] as const) {
      car.tube(
        [
          [0.02, side * 0.125, bogieU - 0.01],
          [-0.04, side * 0.125, -0.02],
          [-0.08, side * 0.11, -0.14],
        ],
        0.015,
        8,
        bogieCol,
        PovMaterial.SteelTrack,
        { capStart: true, capEnd: true },
      );
      // Curved OTSR harness arch on trailing suspended seat
      car.tube(
        [
          [-0.06, side * 0.09, 0.02],
          [0.08, side * 0.09, -0.04],
          [0.09, side * 0.09, -0.11],
        ],
        0.011,
        8,
        seatCol,
        PovMaterial.Paint,
      );
    }
    // Under-slung fiberglass bucket seat row (strictly u >= -0.162 so ground-level stations stay > terrain!)
    car.box(0, 0, -0.145, 0.115, 0.15, 0.017, primary, PovMaterial.GlossCar);
    car.box(-0.085, 0, -0.055, 0.032, 0.148, 0.092, primary, PovMaterial.GlossCar);
    car.box(-0.058, 0, -0.055, 0.018, 0.132, 0.082, seatCol, PovMaterial.Paint);
    return;
  }

  if (archetype === 'water-log') {
    const bark: Rgb3 = isCustomColor
      ? mixRgb([0.46, 0.27, 0.14], primary, 0.74)
      : [0.46, 0.27, 0.14];
    const carved: Rgb3 = isCustomColor
      ? mixRgb([0.68, 0.46, 0.26], primary, 0.64)
      : [0.68, 0.46, 0.26];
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
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ringPts.push([Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.065]);
    }
    car.tube(ringPts, 0.036, 10, primary, PovMaterial.Paint);
    car.cylinder([0, 0, 0.025], [0, 0, 0.048], 0.12, 0.12, 12, seatCol, PovMaterial.Paint);
    return;
  }

  // Wheel bogies & rounded road wheels resting cleanly on the running rails + articulated coupler drawbar
  for (const axF of [-0.1, 0.1]) {
    car.box(axF, 0, 0.028, 0.026, 0.15, 0.016, bogieCol, PovMaterial.SteelTrack);
    for (const side of [-1, 1] as const) {
      car.cylinder(
        [axF, side * 0.128, 0.032],
        [axF, side * 0.152, 0.032],
        0.022,
        0.022,
        10,
        bogieCol,
        PovMaterial.SteelTrack,
      );
    }
  }
  if (trailing) {
    // Articulated coupler drawbar & coupling pin bridging cleanly forward toward the car ahead
    car.box(0.215, 0, 0.044, 0.065, 0.022, 0.014, bogieCol, PovMaterial.SteelTrack);
    car.cylinder(
      [0.258, 0, 0.028],
      [0.258, 0, 0.06],
      0.016,
      0.016,
      10,
      chrome,
      PovMaterial.SteelTrack,
    );
  }

  const isMine = archetype === 'mine';
  const bodyMat = isMine ? PovMaterial.WoodTrack : PovMaterial.GlossCar;
  const bodyCol: Rgb3 = isMine
    ? mixRgb([0.5, 0.31, 0.16], primary, isCustomColor ? 0.78 : 0.25)
    : primary;
  const rearF = -0.175;
  const frontF = trailing ? 0.175 : 0.245;

  // Sculpted tapered exterior car shell (sleeker pointed nose on lead car, clean tub on trailing cars)
  const stations = trailing
    ? [
        { f: rearF, w: 0.156, topU: 0.128, botU: 0.034 },
        { f: 0, w: 0.168, topU: 0.132, botU: 0.034 },
        { f: frontF, w: 0.156, topU: 0.128, botU: 0.034 },
      ]
    : [
        { f: rearF, w: 0.158, topU: 0.13, botU: 0.034 },
        { f: 0.04, w: 0.168, topU: 0.134, botU: 0.034 },
        { f: 0.17, w: 0.142, topU: 0.11, botU: 0.034 },
        { f: frontF, w: 0.075, topU: 0.072, botU: 0.036 },
      ];

  car.loft(
    resampleLoftRings(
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
      2,
    ),
    bodyMat,
    { capStart: true, capEnd: true },
  );

  // Dark seat interior, sculpted twin seat backrests & safety restraint bar (clearly readable when looking back!)
  car.box(0.01, 0, 0.134, 0.115, 0.128, 0.018, seatCol, PovMaterial.Paint);
  car.box(-0.115, 0, 0.186, 0.032, 0.134, 0.052, bodyCol, bodyMat);
  car.box(-0.095, 0, 0.192, 0.018, 0.122, 0.048, headrestCol, PovMaterial.Paint);
  // Chrome/padded lap bar or OTSR arch across trailing car cockpit
  if (archetype === 'steel-otsr') {
    for (const side of [-1, 1] as const) {
      car.tube(
        [
          [-0.08, side * 0.068, 0.22],
          [0.04, side * 0.068, 0.21],
          [0.09, side * 0.068, 0.145],
        ],
        0.011,
        8,
        seatCol,
        PovMaterial.Paint,
      );
    }
  } else {
    car.tube(
      [
        [0.075, -0.125, 0.145],
        [0.075, 0, 0.156],
        [0.075, 0.125, 0.145],
      ],
      0.0085,
      8,
      chrome,
      PovMaterial.SteelTrack,
    );
  }
  if (isMine && !trailing) {
    // Glowing brass headlamp on lead mine car
    car.cylinder(
      [0.21, 0, 0.092],
      [0.255, 0, 0.092],
      0.022,
      0.022,
      10,
      [1.0, 0.92, 0.62],
      PovMaterial.Emissive,
    );
  }
}

/** Distance from a car's origin to its furthest vertex, per coloured model. */
const carRadiusCache = new WeakMap<ColoredCarMesh, number>();
function coloredCarRadius(mesh: ColoredCarMesh): number {
  let r = carRadiusCache.get(mesh);
  if (r !== undefined) return r;
  r = 0;
  const v = mesh.vertices;
  for (let i = 0; i < mesh.vertexCount; i++) {
    const o = i * 10;
    r = Math.max(r, Math.hypot(v[o]!, v[o + 1]!, v[o + 2]!));
  }
  carRadiusCache.set(mesh, r);
  return r;
}

/**
 * Depth window along the view direction outside which emitted triangles are discarded by the
 * caller anyway (the Canvas2D view drops triangles nearer than `near` or further than `far`).
 */
export interface PovCarDepthCull {
  near: number;
  far: number;
}

/**
 * Builds dynamic 3D meshes for:
 * 1. All other moving coaster cars/trains across the entire park
 * 2. When `showCarOverlay` is true:
 *    - The player's own ride-authentic sculpted 360° Front-Car Cockpit & Restraint (watertight floor,
 *      sidewalls, seat cushion, backrest, and rear cowling!)
 *    - The active multi-car train's coupled trailing cars positioned deterministically along `activeSpline`
 *      at exact 60 FPS coupled arc lengths (`behind >= 0.56` tiles & `distToEye >= 0.58`) so looking
 *      over your shoulder (`±110°..±135°`) reveals your own train curving smoothly behind you!
 */
export function buildDynamicCarsAndCockpitMesh(
  snapshot: Snapshot,
  splines: ReadonlyMap<number, PovTrackSpline>,
  activeFrame: PovCameraFrame | null,
  activeSpline: PovTrackSpline | null,
  activeLeadCarRowIndex: number,
  showCarOverlay: boolean,
  hifiOut?: PovHifiCarInstance[],
  depthCull?: PovCarDepthCull,
): LitMeshData {
  const builder = new FloatBuilder(12288);
  /** Detailed steel/wooden cars: GPU instances when a sink is given, coarsest LOD triangles otherwise. */
  const placeHifi = (
    arch: HifiCarArchetype,
    variant: HifiCarVariant,
    color: readonly [number, number, number],
    pos: Vec3,
    right: Vec3,
    up: Vec3,
    forward: Vec3,
  ): void => {
    if (hifiOut) {
      const eye = activeFrame?.eye;
      const dist = eye ? Math.hypot(pos.x - eye.x, pos.y - eye.y, pos.z - eye.z) : 4;
      const lod: HifiLod = variant === 'cockpit' ? 0 : hifiLodForDistance(dist);
      hifiOut.push({ arch, variant, lod, color, pos, right, up, forward });
    } else {
      const mesh = colorHifiCar(arch, variant, 2, color);
      if (depthCull && activeFrame) {
        // Skip cars wholly outside the caller's depth window: every vertex lies within the
        // model radius of `pos`, as (right, up, forward) is orthonormal.
        const { eye, camForward: cf } = activeFrame;
        const depth = (pos.x - eye.x) * cf.x + (pos.y - eye.y) * cf.y + (pos.z - eye.z) * cf.z;
        const r = coloredCarRadius(mesh) + 0.01;
        if (depth - r > depthCull.far || depth + r < depthCull.near) return;
      }
      emitHifiCar(builder, mesh, pos, right, up, forward);
    }
  };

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
  const activeTrailingCount =
    activeLeadCarRowIndex >= 0 && activeTrainEndExclusive > activeLeadCarRowIndex + 1
      ? activeTrainEndExclusive - (activeLeadCarRowIndex + 1)
      : 0;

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

    // Extra safety guard for other trains on the active ride: never overlap the rider's cockpit
    if (activeFrame && activeSpline && pose.rideId === activeSpline.rideId && pose.trailing) {
      let behind = activeFrame.arcLength - arc;
      if (activeSpline.closed && activeSpline.totalLength > 1e-4) {
        if (behind < -activeSpline.totalLength * 0.5) behind += activeSpline.totalLength;
        else if (behind > activeSpline.totalLength * 0.5) behind -= activeSpline.totalLength;
      }
      if (behind >= -0.4 && behind < 0.56) continue;
    }

    const sample = samplePovSpline(spline, arc);
    if (activeFrame && activeSpline && pose.rideId === activeSpline.rideId) {
      const distToEye = Math.hypot(
        sample.position.x - activeFrame.eye.x,
        sample.position.y - activeFrame.eye.y,
        sample.position.z - activeFrame.eye.z,
      );
      if (distToEye < 0.65) continue;
    }

    const col = defaultVehicleColor(pose.rideId, spline.vehicleColourIndex, spline.rideType);
    const isCustomVehicleColor = spline.vehicleColourIndex > 0;
    const archetype = povCarArchetype(spline.rideType, spline.style);
    if (isHifiCarArchetype(archetype)) {
      placeHifi(
        archetype,
        pose.trailing ? 'trailing' : 'lead',
        col,
        sample.position,
        sample.right,
        sample.up,
        sample.forward,
      );
      continue;
    }
    const carBuilder = new CarLocalBuilder(
      builder,
      sample.position,
      sample.forward,
      sample.right,
      sample.up,
    );
    buildExteriorTrainCar(
      carBuilder,
      archetype,
      col,
      Boolean(pose.trailing),
      spline.railRiseTiles,
      isCustomVehicleColor,
    );
  }

  // 2. Active rider train: full 360° Front-Car Cockpit + coupled trailing cars smoothly behind you!
  if (showCarOverlay && activeFrame && activeSpline) {
    const { position: pos, forward: F, right: R, up: U } = activeFrame;
    const col = defaultVehicleColor(
      activeSpline.rideId,
      activeSpline.vehicleColourIndex,
      activeSpline.rideType,
    );
    const isCustomVehicleColor = activeSpline.vehicleColourIndex > 0;
    const archetype = povCarArchetype(activeSpline.rideType, activeSpline.style);

    // 2a. Coupled trailing cars of the active multi-car train (zero 40Hz jitter, safe clearance!)
    if (activeTrailingCount > 0 && activeSpline.totalLength > 1e-4) {
      const dirSign = activeFrame.backwards ? -1 : 1;
      const firstBehind = 0.62;
      const carStep = 0.48;
      for (let k = 1; k <= activeTrailingCount; k++) {
        const behind = firstBehind + (k - 1) * carStep;
        if (behind < 0.56) continue;
        if (activeSpline.closed && behind > activeSpline.totalLength - 0.85) continue;
        const rawArc = activeFrame.arcLength - dirSign * behind;
        if (!activeSpline.closed && (rawArc < 0 || rawArc > activeSpline.totalLength)) continue;
        const coupledArc = activeSpline.closed
          ? ((rawArc % activeSpline.totalLength) + activeSpline.totalLength) %
            activeSpline.totalLength
          : rawArc;
        const sample = samplePovSpline(activeSpline, coupledArc, {
          backwards: activeFrame.backwards,
        });
        const distToEye = Math.hypot(
          sample.position.x - activeFrame.eye.x,
          sample.position.y - activeFrame.eye.y,
          sample.position.z - activeFrame.eye.z,
        );
        if (distToEye < 0.58) continue;
        if (isHifiCarArchetype(archetype)) {
          placeHifi(
            archetype,
            'trailing',
            col,
            sample.position,
            sample.right,
            sample.up,
            sample.forward,
          );
          continue;
        }
        const trailingCarBuilder = new CarLocalBuilder(
          builder,
          sample.position,
          sample.forward,
          sample.right,
          sample.up,
        );
        buildExteriorTrainCar(
          trailingCarBuilder,
          archetype,
          col,
          true,
          activeSpline.railRiseTiles,
          isCustomVehicleColor,
        );
      }
    }

    // 2b. Ride-Authentic Sculpted 360° Front-Car Cockpit & Restraint (locked cleanly to car frame!)
    if (isHifiCarArchetype(archetype)) {
      placeHifi(archetype, 'cockpit', col, pos, R, U, F);
      return builder.finish();
    }
    const carBuilder = new CarLocalBuilder(builder, pos, F, R, U);

    switch (archetype) {
      case 'inverted':
        buildInvertedCoasterCockpit(carBuilder, col, activeSpline.railRiseTiles);
        break;
      case 'water-log':
        buildLogFlumeCockpit(carBuilder, col, isCustomVehicleColor);
        break;
      case 'water-raft':
        buildRiverRapidsCockpit(carBuilder, col);
        break;
      case 'water-boat':
        buildWaterBoatCockpit(carBuilder, col);
        break;
      case 'mine':
        buildMineTrainCockpit(carBuilder, col, isCustomVehicleColor);
        break;
      case 'kart':
        buildKartCockpit(carBuilder, col);
        break;
      case 'bobsled':
      case 'transport':
      default:
        buildSteelCockpit(carBuilder, col);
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

  // 1. Intact pathway lamps (3D ornate Victorian lamp glass globe center sits at y = 0.81 tile units)
  const lampHeadOffset = has3dModels ? 0.81 : LAMP_HEAD_HEIGHT * LOGICAL_PX_TO_WORLD_Y;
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

/** Field samples per tile edge in {@link buildWaterField}. */
export const WATER_FIELD_SUBDIV = 4;
/** Surface height written where a sample has no open water above it. */
export const WATER_FIELD_NO_SURFACE = -64;

export interface WaterFieldData {
  /** Interleaved RG floats, row-major over `width × height` samples. */
  data: Float32Array;
  width: number;
  height: number;
  /** Whether any tile holds water. */
  hasWater: boolean;
}

/**
 * Samples the water body over the map at {@link WATER_FIELD_SUBDIV} samples per tile, for
 * bilinear lookup in the POV shaders. Sample `(i, j)` sits at world `((i + 0.5) / sub, (j + 0.5) / sub)`.
 *
 * - R: open-water surface height (world Y) of the sample's tile, or of the highest flooded
 *   neighbour for dry shore tiles, so the lake bed below can be tinted and caustic-lit.
 *   {@link WATER_FIELD_NO_SURFACE} on dry land and inside Aquarium tanks (glass columns already
 *   tint what sits behind them).
 * - G: water depth above the terrain (world units). Negative on dry shore, so the bilinear
 *   zero crossing traces the real shoreline for foam, absorption and the wet edge.
 */
export function buildWaterField(map: MapData): WaterFieldData {
  const wl = map.waterLevel;
  const w = map.width;
  const h = map.height;
  const sub = WATER_FIELD_SUBDIV;
  const fw = w * sub;
  const fh = h * sub;
  const data = new Float32Array(fw * fh * 2);
  if (!wl) {
    for (let i = 0; i < fw * fh; i++) {
      data[i * 2] = WATER_FIELD_NO_SURFACE;
      data[i * 2 + 1] = -1;
    }
    return { data, width: fw, height: fh, hasWater: false };
  }
  const aquariumGeo = aquariumMapGeometry(map);
  // Per-tile surface height (NaN when dry) and aquarium flag
  const surf = new Float32Array(w * h);
  let hasWater = false;
  const tankAt = (i: number): boolean => aquariumGeo.hasTanks && aquariumGeo.tankTiles[i] === 1;
  for (let i = 0; i < w * h; i++) {
    const water = wl[i]!;
    // Aquarium tanks never lend their (raised) surface to neighbouring dry tiles
    if (water > map.heights[i]! && !tankAt(i)) {
      surf[i] = aquariumWaterSurfaceHeight(water) * LEVEL_TO_Y;
      hasWater = true;
    } else {
      surf[i] = Number.NaN;
    }
  }
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const idx = ty * w + tx;
      let s = surf[idx]!;
      if (Number.isNaN(s)) {
        // Dry tile: borrow the highest flooded neighbour so the shoreline crossing is continuous
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ns = surf[ny * w + nx]!;
            if (!Number.isNaN(ns) && (Number.isNaN(s) || ns > s)) s = ns;
          }
        }
      }
      const tank = tankAt(idx);
      if (tank) s = aquariumWaterSurfaceHeight(wl[idx]!) * LEVEL_TO_Y;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const o = ((ty * sub + sy) * fw + tx * sub + sx) * 2;
          if (Number.isNaN(s)) {
            data[o] = WATER_FIELD_NO_SURFACE;
            data[o + 1] = -1;
            continue;
          }
          const ground = terrainHeightAt3D(map, tx + (sx + 0.5) / sub, ty + (sy + 0.5) / sub);
          data[o] = tank ? WATER_FIELD_NO_SURFACE : s;
          data[o + 1] = Math.max(-1, Math.min(16, s - ground));
        }
      }
    }
  }
  // Soften per-tile terrain steps in the submerged depth (keeps the bank crossing in place)
  const g = new Float32Array(fw * fh);
  for (let i = 0; i < fw * fh; i++) g[i] = data[i * 2 + 1]!;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const c = g[y * fw + x]!;
      if (c <= 0.05) continue;
      let sum = 0;
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= fw || yy >= fh) continue;
          const v = g[yy * fw + xx]!;
          if (v <= 0) continue;
          sum += v;
          n++;
        }
      }
      // Never deepen shallows past their own value: shore samples keep their gradient
      data[(y * fw + x) * 2 + 1] = Math.min(c, sum / n) * 0.5 + (sum / n) * 0.5;
    }
  }
  return { data, width: fw, height: fh, hasWater };
}

/**
 * Moves the horizon ocean (`PovMaterial.Ocean`) triangles out of a lit terrain mesh into a water
 * mesh of `PovWaterKind.OpenSea`, so the sea is shaded by the water pass like park water.
 */
export function splitOceanFromLitMesh(mesh: LitMeshData): {
  land: LitMeshData;
  sea: WaterMeshData;
} {
  const v = mesh.vertices;
  const triCount = Math.floor(mesh.vertexCount / 3);
  let seaTris = 0;
  for (let t = 0; t < triCount; t++) {
    if (v[t * 3 * LIT_VERTEX_STRIDE + 9] === PovMaterial.Ocean) seaTris++;
  }
  if (seaTris === 0) return { land: mesh, sea: { vertices: new Float32Array(0), vertexCount: 0 } };
  const land = new Float32Array((triCount - seaTris) * 3 * LIT_VERTEX_STRIDE);
  const sea = new Float32Array(seaTris * 3 * WATER_VERTEX_STRIDE);
  let lo = 0;
  let so = 0;
  for (let t = 0; t < triCount; t++) {
    const base = t * 3 * LIT_VERTEX_STRIDE;
    if (v[base + 9] !== PovMaterial.Ocean) {
      land.set(v.subarray(base, base + 3 * LIT_VERTEX_STRIDE), lo);
      lo += 3 * LIT_VERTEX_STRIDE;
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const o = base + k * LIT_VERTEX_STRIDE;
      sea[so] = v[o]!;
      sea[so + 1] = v[o + 1]!;
      sea[so + 2] = v[o + 2]!;
      sea[so + 3] = 0;
      sea[so + 4] = 1;
      sea[so + 5] = 0;
      sea[so + 6] = PovWaterKind.OpenSea;
      sea[so + 7] = 0;
      so += WATER_VERTEX_STRIDE;
    }
  }
  return {
    land: { vertices: land, vertexCount: (triCount - seaTris) * 3 },
    sea: { vertices: sea, vertexCount: seaTris * 3 },
  };
}
