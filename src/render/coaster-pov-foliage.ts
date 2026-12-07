/**
 * High-poly GPU-instanced botanical trees, shrubs, flower beds & ornate park furniture for
 * OpenCoaster 3D Coaster Cam POV.
 *
 * Replaces 320-triangle low-poly blobs with 1,500–3,200+ triangle organic branching trunks +
 * curved alpha-cutout botanical leaf-card crowns rendered via WebGL2 `gl.drawElementsInstanced`
 * (1 draw call per species per LOD) with 2-level distance LOD (LOD0 < 70 tiles, LOD1 70–185 tiles).
 */

import { PovMaterial } from './coaster-pov-mesh';
import { FoliageCardKind, foliageCardUvRect } from './coaster-pov-textures';

/** Vertex layout for indexed instanced opaque & botanical leaf-card meshes (12 floats):
 *  lx, ly, lz (Y-up local), nx, ny, nz, u, v, r, g, b, mat */
export const INST_MESH_VERTEX_STRIDE = 12;

/** Per-instance GPU attribute layout (12 floats = 3 vec4 attributes):
 *  wx, wy, wz, xyScale, yawRad, yScale, leanX, leanZ, tintR, tintG, tintB, phase */
export const INST_ATTR_STRIDE = 12;

export type InstancedFoliageKind =
  | 'conifer'
  | 'oak'
  | 'birch'
  | 'autumn'
  | 'blossom'
  | 'palm'
  | 'topiary'
  | 'shrub'
  | 'flower-bed'
  | 'redwood'
  | 'snow-conifer'
  | 'cactus'
  | 'acacia';

export interface InstancedFoliageSpec {
  kind: InstancedFoliageKind;
  xyScaleMul: number;
  yScaleMul: number;
  tintMul?: readonly [number, number, number];
  /** True for lush tall woodland trees that benefit from forest-grove companions & jitter. */
  isCanopyTree?: boolean;
}

export type InstancedFurnitureKind = 'lamp' | 'bench' | 'bin';

export interface IndexedInstMesh {
  vertices: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
}

export interface InstancedFoliageArchetype {
  kind: InstancedFoliageKind;
  lod0Opaque: IndexedInstMesh;
  lod0Leaves: IndexedInstMesh;
  lod1Opaque: IndexedInstMesh;
  lod1Leaves: IndexedInstMesh;
}

export interface InstancedFurnitureArchetype {
  kind: InstancedFurnitureKind;
  mesh: IndexedInstMesh;
}

export interface InstancedPlacement {
  wx: number;
  wy: number;
  wz: number;
  xyScale: number;
  yawRad: number;
  yScale: number;
  leanX: number;
  leanZ: number;
  tintR: number;
  tintG: number;
  tintB: number;
  phase: number;
}

export interface PovInstancedSceneData {
  foliage: Map<InstancedFoliageKind, InstancedPlacement[]>;
  furniture: Map<InstancedFurnitureKind, InstancedPlacement[]>;
}

type Rgb3 = readonly [number, number, number];

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function mixRgb(a: Rgb3, b: Rgb3, t: number): Rgb3 {
  const c = clamp01(t);
  const ic = 1 - c;
  return [a[0] * ic + b[0] * c, a[1] * ic + b[1] * c, a[2] * ic + b[2] * c];
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class IndexedBuilder {
  private readonly verts: number[] = [];
  private readonly idxs: number[] = [];

  addVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    col: Rgb3,
    mat: number,
  ): number {
    const idx = this.verts.length / INST_MESH_VERTEX_STRIDE;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    this.verts.push(
      x,
      y,
      z,
      nx / nLen,
      ny / nLen,
      nz / nLen,
      u,
      v,
      clamp01(col[0]),
      clamp01(col[1]),
      clamp01(col[2]),
      mat,
    );
    return idx;
  }

  addTri(a: number, b: number, c: number): void {
    this.idxs.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number): void {
    this.idxs.push(a, b, c, a, c, d);
  }

  /**
   * Emits a smooth tapered, root-flared organic trunk along Y-up rings with radial UV mapping
   * for seamless vertical furrowed bark texture!
   */
  addTrunk(
    rings: ReadonlyArray<{
      x: number;
      y: number;
      z: number;
      r: number;
      flare?: number;
      col: Rgb3;
    }>,
    segs: number,
    mat: number = PovMaterial.WoodTrack,
    uvVScale = 1.6,
  ): void {
    const ringIndices: number[][] = [];
    for (let k = 0; k < rings.length; k++) {
      const rg = rings[k]!;
      const flare = rg.flare ?? 0;
      const row: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const uFrac = i / segs;
        const a = uFrac * Math.PI * 2;
        const flute = flare > 0 ? 1 + flare * Math.cos(a * 5 + 0.4) : 1;
        const barkVar = 0.93 + 0.12 * Math.sin(a * 3 + k * 0.6);
        const rad = rg.r * flute;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const idx = this.addVert(
          rg.x + ca * rad,
          rg.y,
          rg.z + sa * rad,
          ca,
          0.08,
          sa,
          uFrac * 2.0,
          rg.y * uvVScale,
          [rg.col[0] * barkVar, rg.col[1] * barkVar, rg.col[2] * barkVar],
          mat,
        );
        row.push(idx);
      }
      ringIndices.push(row);
    }

    for (let k = 0; k < rings.length - 1; k++) {
      const rA = ringIndices[k]!;
      const rB = ringIndices[k + 1]!;
      for (let i = 0; i < segs; i++) {
        this.addQuad(rA[i]!, rA[i + 1]!, rB[i + 1]!, rB[i]!);
      }
    }
  }

  /** Emits a smooth curved multi-segment branch tube along Y-up control points. */
  addBranchChain(
    pts: ReadonlyArray<{ p: readonly [number, number, number]; r: number; col: Rgb3 }>,
    segs: number,
    mat: number = PovMaterial.WoodTrack,
    capEnd = true,
  ): void {
    if (pts.length < 2) return;
    const rings: number[][] = [];
    let arcLen = 0;
    for (let k = 0; k < pts.length; k++) {
      const prev = pts[Math.max(0, k - 1)]!.p;
      const cur = pts[k]!.p;
      const next = pts[Math.min(pts.length - 1, k + 1)]!.p;
      if (k > 0) {
        arcLen += Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
      }
      const tx = next[0] - prev[0];
      const ty = next[1] - prev[1];
      const tz = next[2] - prev[2];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      const fx = tx / tLen;
      const fy = ty / tLen;
      const fz = tz / tLen;
      const refX = Math.abs(fy) < 0.9 ? 0 : 1;
      const refY = Math.abs(fy) < 0.9 ? 1 : 0;
      const refZ = 0;
      // uAxis = normalize(cross(f, ref))
      let ux = fy * refZ - fz * refY;
      let uy = fz * refX - fx * refZ;
      let uz = fx * refY - fy * refX;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      // vAxis = cross(f, uAxis)
      const vx = fy * uz - fz * uy;
      const vy = fz * ux - fx * uz;
      const vz = fx * uy - fy * ux;

      const rad = pts[k]!.r;
      const col = pts[k]!.col;
      const row: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const uFrac = i / segs;
        const a = uFrac * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = ux * ca + vx * sa;
        const ny = uy * ca + vy * sa;
        const nz = uz * ca + vz * sa;
        row.push(
          this.addVert(
            cur[0] + nx * rad,
            cur[1] + ny * rad,
            cur[2] + nz * rad,
            nx,
            ny,
            nz,
            uFrac * 1.5,
            arcLen * 2.2,
            col,
            mat,
          ),
        );
      }
      rings.push(row);
    }

    for (let k = 0; k < rings.length - 1; k++) {
      const rA = rings[k]!;
      const rB = rings[k + 1]!;
      for (let i = 0; i < segs; i++) {
        this.addQuad(rA[i]!, rA[i + 1]!, rB[i + 1]!, rB[i]!);
      }
    }
    if (capEnd) {
      const last = pts[pts.length - 1]!;
      const tipIdx = this.addVert(
        last.p[0],
        last.p[1],
        last.p[2],
        0,
        1,
        0,
        0.5,
        arcLen * 2.2,
        last.col,
        mat,
      );
      const lastRing = rings[rings.length - 1]!;
      for (let i = 0; i < segs; i++) {
        this.addTri(lastRing[i]!, lastRing[i + 1]!, tipIdx);
      }
    }
  }

  /** Emits a smooth lathe surface of revolution around Y axis (urns, lamp posts, globes, bins). */
  addLathe(
    profile: ReadonlyArray<{ y: number; r: number; col: Rgb3 }>,
    segs: number,
    mat: number,
  ): void {
    const rings: number[][] = [];
    for (let k = 0; k < profile.length; k++) {
      const prev = profile[Math.max(0, k - 1)]!;
      const cur = profile[k]!;
      const next = profile[Math.min(profile.length - 1, k + 1)]!;
      const dr = next.r - prev.r;
      const dy = next.y - prev.y;
      const nLen = Math.hypot(dy, dr) || 1;
      const nRad = dy / nLen;
      const nY = -dr / nLen;
      const row: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const uFrac = i / segs;
        const a = uFrac * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        row.push(
          this.addVert(
            ca * cur.r,
            cur.y,
            sa * cur.r,
            ca * nRad,
            nY,
            sa * nRad,
            uFrac * 2,
            cur.y * 2,
            cur.col,
            mat,
          ),
        );
      }
      rings.push(row);
    }
    for (let k = 0; k < rings.length - 1; k++) {
      const rA = rings[k]!;
      const rB = rings[k + 1]!;
      for (let i = 0; i < segs; i++) {
        this.addQuad(rA[i]!, rA[i + 1]!, rB[i + 1]!, rB[i]!);
      }
    }
  }

  /** Emits an axis-aligned box in local Y-up space (bench slats, lamp brackets, armrests). */
  addBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    col: Rgb3,
    mat: number,
  ): void {
    const face = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
      p3: [number, number, number],
      nx: number,
      ny: number,
      nz: number,
      shade = 1,
    ) => {
      const c: Rgb3 = [col[0] * shade, col[1] * shade, col[2] * shade];
      const a = this.addVert(p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, c, mat);
      const b = this.addVert(p1[0], p1[1], p1[2], nx, ny, nz, 1, 0, c, mat);
      const d = this.addVert(p2[0], p2[1], p2[2], nx, ny, nz, 1, 1, c, mat);
      const e = this.addVert(p3[0], p3[1], p3[2], nx, ny, nz, 0, 1, c, mat);
      this.addQuad(a, b, d, e);
    };
    face([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0, 1.0);
    face([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], 0, -1, 0, 0.76);
    face([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0, 0.92);
    face([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], -1, 0, 0, 0.92);
    face([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], 0, 0, 1, 0.95);
    face([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], 0, 0, -1, 0.88);
  }

  /**
   * Emits a gently curved, multi-segment botanical leaf/needle/blossom card anchored at `(cx, cy, cz)`.
   * Subdividing `cols × rows` with subtle cup + longitudinal arch eliminates flat paper-billboard
   * edges from side angles, while blending smooth crown-centered outward normals gives lush volumetric
   * RCT3/SpeedTree canopy shading!
   */
  addCurvedLeafCard(opts: {
    cx: number;
    cy: number;
    cz: number;
    right: readonly [number, number, number];
    up: readonly [number, number, number];
    fwd: readonly [number, number, number];
    width: number;
    height: number;
    arch: number;
    cup: number;
    cardKind: FoliageCardKind;
    crownCenter: readonly [number, number, number];
    crownRadius: number;
    deepCol: Rgb3;
    midCol: Rgb3;
    sunCol: Rgb3;
    cols: number;
    rows: number;
    flipU?: boolean;
  }): void {
    const {
      cx,
      cy,
      cz,
      right,
      up,
      fwd,
      width,
      height,
      arch,
      cup,
      cardKind,
      crownCenter,
      crownRadius,
      deepCol,
      midCol,
      sunCol,
      cols,
      rows,
      flipU,
    } = opts;
    const [u0, v0, u1, v1] = foliageCardUvRect(cardKind);
    const grid: number[][] = [];

    for (let r = 0; r <= rows; r++) {
      const vt = r / rows; // 0 = base/stem, 1 = tip
      const rowVerts: number[] = [];
      for (let c = 0; c <= cols; c++) {
        const ut = c / cols; // 0..1 across width
        const sx = (ut - 0.5) * width;
        const sy = (vt - 0.35) * height;
        // Parabolic cup across width + natural droop/arch along length
        const sz = -(ut - 0.5) * (ut - 0.5) * 4 * cup - (vt - 0.35) * (vt - 0.35) * arch;

        const px = cx + right[0] * sx + up[0] * sy + fwd[0] * sz;
        const py = cy + right[1] * sx + up[1] * sy + fwd[1] * sz;
        const pz = cz + right[2] * sx + up[2] * sy + fwd[2] * sz;

        // Smooth macro crown-centered outward normal blended with local card normal
        const ox = px - crownCenter[0];
        const oy = py - crownCenter[1];
        const oz = pz - crownCenter[2];
        const oDist = Math.hypot(ox, oy, oz) || 1;
        const cnx = ox / oDist;
        const cny = oy / oDist + 0.36;
        const cnz = oz / oDist;
        const nx = cnx * 0.72 + fwd[0] * 0.28;
        const ny = cny * 0.72 + fwd[1] * 0.28;
        const nz = cnz * 0.72 + fwd[2] * 0.28;

        // Soft interior canopy AO: darker deep inside crown, warm sunlit outer & upper tips!
        const radExposure = clamp01(oDist / Math.max(0.2, crownRadius));
        const heightExposure = clamp01((oy / Math.max(0.2, crownRadius) + 0.85) * 0.58);
        const tipLift = vt * 0.18;
        const litT = clamp01(radExposure * 0.42 + heightExposure * 0.44 + tipLift);
        const col =
          litT < 0.48
            ? mixRgb(deepCol, midCol, litT / 0.48)
            : mixRgb(midCol, sunCol, (litT - 0.48) / 0.52);

        const uvU = flipU ? u1 + (u0 - u1) * ut : u0 + (u1 - u0) * ut;
        // Atlas cells paint stem at bottom (v1) and tip at top (v0)
        const uvV = v1 + (v0 - v1) * vt;
        rowVerts.push(this.addVert(px, py, pz, nx, ny, nz, uvU, uvV, col, PovMaterial.Foliage));
      }
      grid.push(rowVerts);
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.addQuad(grid[r]![c]!, grid[r]![c + 1]!, grid[r + 1]![c + 1]!, grid[r + 1]![c]!);
      }
    }
  }

  finish(): IndexedInstMesh {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint16Array(this.idxs),
      vertexCount: this.verts.length / INST_MESH_VERTEX_STRIDE,
      triangleCount: this.idxs.length / 3,
    };
  }
}

/** Builds an orthonormal basis for an outward-oriented leaf card with pitch & roll jitter. */
function cardBasis(
  yaw: number,
  tiltUp: number,
  roll: number,
): {
  right: [number, number, number];
  up: [number, number, number];
  fwd: [number, number, number];
} {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(tiltUp);
  const sp = Math.sin(tiltUp);
  // Outward vector tilted upward by tiltUp
  const fx = cy * cp;
  const fy = sp;
  const fz = sy * cp;
  // Base right perpendicular in XZ
  const r0x = -sy;
  const r0y = 0;
  const r0z = cy;
  // Base up = cross(r0, f) -> wait: let's make up point roughly +Y
  const u0x = -cy * sp;
  const u0y = cp;
  const u0z = -sy * sp;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return {
    right: [r0x * cr + u0x * sr, r0y * cr + u0y * sr, r0z * cr + u0z * sr],
    up: [u0x * cr - r0x * sr, u0y * cr - r0y * sr, u0z * cr - r0z * sr],
    fwd: [fx, fy, fz],
  };
}

// ============================================================================
// HIGH-POLY BOTANICAL TREE & SHRUB ARCHETYPE BUILDERS (LOD0 & LOD1)
// ============================================================================

const BARK_DARK: Rgb3 = [0.27, 0.19, 0.12];
const BARK_MID: Rgb3 = [0.39, 0.27, 0.17];
const BARK_WARM: Rgb3 = [0.48, 0.34, 0.22];
const BIRCH_DARK: Rgb3 = [0.34, 0.31, 0.28];
const BIRCH_WHITE: Rgb3 = [0.88, 0.87, 0.82];
const CHERRY_DARK: Rgb3 = [0.28, 0.18, 0.16];
const CHERRY_MID: Rgb3 = [0.4, 0.26, 0.23];

function buildBroadleafTree(opts: {
  seed: number;
  cardKind: FoliageCardKind;
  trunkH: number;
  trunkR0: number;
  trunkR1: number;
  bark0: Rgb3;
  bark1: Rgb3;
  bark2: Rgb3;
  birchBands?: boolean;
  crownCenterY: number;
  crownRx: number;
  crownRy: number;
  deepCol: Rgb3;
  midCol: Rgb3;
  sunCol: Rgb3;
  lod: 0 | 1;
}): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const {
    seed,
    cardKind,
    trunkH,
    trunkR0,
    trunkR1,
    bark0,
    bark1,
    bark2,
    birchBands,
    crownCenterY,
    crownRx,
    crownRy,
    deepCol,
    midCol,
    sunCol,
    lod,
  } = opts;
  const rng = makeRng(seed);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const trunkSegs = lod === 0 ? 14 : 8;
  // Smooth root-flared furrowed trunk anchored below ground (-0.10) for zero slope gap
  opaque.addTrunk(
    [
      { x: 0, y: -0.1, z: 0, r: trunkR0 * 1.24, flare: 0.2, col: bark0 },
      { x: 0.004, y: 0.08, z: -0.004, r: trunkR0, flare: 0.1, col: bark0 },
      {
        x: 0.012,
        y: trunkH * 0.38,
        z: 0.008,
        r: trunkR0 * 0.82,
        col: birchBands ? BIRCH_DARK : bark1,
      },
      { x: -0.008, y: trunkH * 0.72, z: 0.014, r: trunkR1 * 1.15, col: bark1 },
      { x: 0, y: trunkH, z: 0, r: trunkR1, col: bark2 },
    ],
    trunkSegs,
    PovMaterial.WoodTrack,
  );

  // Primary & secondary spreading woody boughs visible inside the lush leaf-card crown!
  const primaryCount = lod === 0 ? 5 : 3;
  const branchTips: Array<[number, number, number]> = [[0, crownCenterY + crownRy * 0.62, 0]];
  for (let i = 0; i < primaryCount; i++) {
    const yaw = (i / primaryCount) * Math.PI * 2 + (rng() - 0.5) * 0.4;
    const startY = trunkH * (0.68 + rng() * 0.24);
    const reach = crownRx * (0.58 + rng() * 0.26);
    const endY = crownCenterY + (rng() - 0.25) * crownRy * 0.72;
    const midX = Math.cos(yaw) * reach * 0.52;
    const midZ = Math.sin(yaw) * reach * 0.52;
    const midY = (startY + endY) * 0.52 + 0.06;
    const ex = Math.cos(yaw) * reach;
    const ez = Math.sin(yaw) * reach;

    opaque.addBranchChain(
      [
        { p: [0, startY, 0], r: trunkR1 * 0.74, col: bark1 },
        { p: [midX, midY, midZ], r: trunkR1 * 0.46, col: bark1 },
        { p: [ex, endY, ez], r: trunkR1 * 0.22, col: bark2 },
      ],
      lod === 0 ? 8 : 5,
    );
    branchTips.push([ex, endY, ez]);

    if (lod === 0) {
      // 2 secondary sub-branches forking outward & upward from each primary limb
      for (const side of [-1, 1] as const) {
        const subYaw = yaw + side * (0.48 + rng() * 0.35);
        const subReach = crownRx * (0.34 + rng() * 0.22);
        const sx = midX + Math.cos(subYaw) * subReach;
        const sz = midZ + Math.sin(subYaw) * subReach;
        const sy = midY + 0.16 + rng() * 0.24;
        opaque.addBranchChain(
          [
            { p: [midX, midY, midZ], r: trunkR1 * 0.38, col: bark1 },
            { p: [sx, sy, sz], r: trunkR1 * 0.14, col: bark2 },
          ],
          6,
        );
        branchTips.push([sx, sy, sz]);
      }
    }
  }

  // Lush volumetric multi-layered curved botanical leaf cards enveloping every branch tip!
  const crownCenter: [number, number, number] = [0, crownCenterY, 0];
  const crownRadius = Math.max(crownRx, crownRy);
  const cols = lod === 0 ? 2 : 1;
  const rows = lod === 0 ? 2 : 1;

  // Layer 1: Dense branch-tip botanical sprig bouquets (6–7 outward + tangentially rotated cards per tip)
  const perTip = lod === 0 ? 7 : 5;
  for (const tip of branchTips) {
    for (let k = 0; k < perTip; k++) {
      const a = (k / perTip) * Math.PI * 2 + rng() * 0.7;
      const elev = -0.35 + rng() * 1.15;
      const dist = (0.08 + rng() * 0.24) * crownRx;
      const cx = tip[0] + Math.cos(a) * Math.cos(elev) * dist;
      const cy = tip[1] + Math.sin(elev) * dist * 0.78;
      const cz = tip[2] + Math.sin(a) * Math.cos(elev) * dist;

      // Orient outward from crown center with full organic 360-deg roll so crowns billow naturally (zero vertical bristles!)
      const outYaw = Math.atan2(cz, cx) + (rng() - 0.5) * 1.25;
      const tilt = -0.45 + rng() * 1.05;
      const roll = rng() * Math.PI * 2;
      const basis = cardBasis(outYaw, tilt, roll);
      const cardScale = (lod === 0 ? 0.5 + rng() * 0.2 : 0.68 + rng() * 0.22) * (crownRx / 0.66);

      leaves.addCurvedLeafCard({
        cx,
        cy,
        cz,
        right: basis.right,
        up: basis.up,
        fwd: basis.fwd,
        width: cardScale * 1.14,
        height: cardScale * (0.9 + rng() * 0.14),
        arch: cardScale * 0.16,
        cup: cardScale * 0.13,
        cardKind,
        crownCenter,
        crownRadius,
        deepCol,
        midCol,
        sunCol,
        cols,
        rows,
        flipU: rng() > 0.5,
      });
    }
  }

  // Layer 2: Outer crown silhouette dome & horizontal overhead/underside volume cards
  // (ensures trees look rich & full from BOTH high panoramas AND inverted coasters below!)
  const domeCount = lod === 0 ? 52 : 16;
  for (let i = 0; i < domeCount; i++) {
    // Golden-angle Fibonacci distribution around ellipsoid crown shell
    const t = (i + 0.5) / domeCount;
    const phi = Math.acos(1 - 1.78 * t); // Covers top crown down past equator
    const theta = i * 2.3999632 + rng() * 0.28;
    const shell = 0.62 + rng() * 0.34;
    const cx = Math.sin(phi) * Math.cos(theta) * crownRx * shell;
    const cy = crownCenterY + Math.cos(phi) * crownRy * shell;
    const cz = Math.sin(phi) * Math.sin(theta) * crownRx * shell;

    const tilt = (Math.PI * 0.5 - phi) * 0.72 + (rng() - 0.5) * 0.45;
    const basis = cardBasis(theta + (rng() - 0.5) * 0.55, tilt, rng() * Math.PI * 2);
    const cardScale = (lod === 0 ? 0.52 + rng() * 0.2 : 0.7 + rng() * 0.22) * (crownRx / 0.66);

    leaves.addCurvedLeafCard({
      cx,
      cy,
      cz,
      right: basis.right,
      up: basis.up,
      fwd: basis.fwd,
      width: cardScale * 1.14,
      height: cardScale * 0.94,
      arch: cardScale * 0.18,
      cup: cardScale * 0.14,
      cardKind,
      crownCenter,
      crownRadius,
      deepCol,
      midCol,
      sunCol,
      cols,
      rows,
      flipU: (i & 1) === 0,
    });
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/**
 * High-poly Evergreen Conifer / Spruce with real furrowed trunk, radiating drooping woody boughs,
 * and 110+ layered curved Pine Needle Bough cards (ZERO pointy geometric cones!).
 */
function buildConiferTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x59a0ce1 + lod * 77);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const trunkSegs = lod === 0 ? 12 : 8;
  opaque.addTrunk(
    [
      { x: 0, y: -0.1, z: 0, r: 0.148, flare: 0.18, col: BARK_DARK },
      { x: 0, y: 0.24, z: 0, r: 0.102, col: BARK_MID },
      { x: 0.008, y: 0.95, z: -0.006, r: 0.064, col: BARK_MID },
      { x: -0.005, y: 1.65, z: 0.005, r: 0.028, col: BARK_WARM },
      { x: 0, y: 2.15, z: 0, r: 0.008, col: BARK_WARM },
    ],
    trunkSegs,
  );

  const deepPine: Rgb3 = [0.11, 0.25, 0.11];
  const midPine: Rgb3 = [0.22, 0.44, 0.15];
  const sunPine: Rgb3 = [0.46, 0.68, 0.2];
  const crownCenter: [number, number, number] = [0, 1.15, 0];
  const cols = lod === 0 ? 3 : 2;
  const rows = lod === 0 ? 2 : 1;

  // 7 natural irregular bough tiers from lower skirt up to feathery apex
  const tiers = lod === 0 ? 7 : 4;
  for (let tIdx = 0; tIdx < tiers; tIdx++) {
    const hFrac = tIdx / (tiers - 1); // 0 = bottom, 1 = top
    const tierY = 0.34 + hFrac * 1.62;
    const radius = (0.74 - hFrac * 0.52) * (0.95 + rng() * 0.12);
    const boughsInTier =
      lod === 0 ? Math.max(5, Math.round(9 - hFrac * 4)) : Math.max(4, Math.round(6 - hFrac * 2));
    const phase = tIdx * 0.78 + rng() * 0.3;

    for (let b = 0; b < boughsInTier; b++) {
      const yaw = phase + (b / boughsInTier) * Math.PI * 2 + (rng() - 0.5) * 0.26;
      const bLen = radius * (0.88 + rng() * 0.24);
      const droop = (0.14 - hFrac * 0.1) * bLen;
      const tipX = Math.cos(yaw) * bLen;
      const tipZ = Math.sin(yaw) * bLen;
      const tipY = tierY - droop;

      // Woody bough skeleton on lower/mid tiers in LOD0
      if (lod === 0 && hFrac < 0.72) {
        opaque.addBranchChain(
          [
            { p: [0, tierY + 0.04, 0], r: 0.026 * (1 - hFrac * 0.5), col: BARK_DARK },
            { p: [tipX * 0.68, tierY - droop * 0.45, tipZ * 0.68], r: 0.011, col: BARK_MID },
          ],
          5,
          PovMaterial.WoodTrack,
          false,
        );
      }

      // Main outward drooping pine needle bough card (flat/arched like real spruce boughs!)
      const boughCards = lod === 0 ? 2 : 1;
      for (let c = 0; c < boughCards; c++) {
        const cy = tierY - droop * (0.38 + c * 0.25) + (rng() - 0.5) * 0.06;
        const dist = bLen * (0.48 + c * 0.18);
        const cx = Math.cos(yaw) * dist;
        const cz = Math.sin(yaw) * dist;
        // Card lies outward & gently sloped downward (like layered spruce branches!)
        const rightX = -Math.sin(yaw);
        const rightZ = Math.cos(yaw);
        const slope = -0.32 + hFrac * 0.42 + (c === 1 ? 0.36 : 0) + (rng() - 0.5) * 0.18;
        const cs = Math.cos(slope);
        const ss = Math.sin(slope);
        const upX = Math.cos(yaw) * cs;
        const upY = ss;
        const upZ = Math.sin(yaw) * cs;
        // Normal pointing mostly upward + outward
        const fwdX = -Math.cos(yaw) * ss;
        const fwdY = cs;
        const fwdZ = -Math.sin(yaw) * ss;

        const w = (0.42 + (1 - hFrac) * 0.34) * (lod === 0 ? 1.0 : 1.25);
        const h = bLen * (lod === 0 ? 0.92 : 1.12);
        leaves.addCurvedLeafCard({
          cx,
          cy,
          cz,
          right: [rightX, 0, rightZ],
          up: [upX, upY, upZ],
          fwd: [fwdX, fwdY, fwdZ],
          width: w,
          height: h,
          arch: h * 0.18,
          cup: w * 0.12,
          cardKind: FoliageCardKind.Pine,
          crownCenter,
          crownRadius: 1.05,
          deepCol: deepPine,
          midCol: midPine,
          sunCol: sunPine,
          cols,
          rows,
          flipU: ((b + c) & 1) === 0,
        });
      }

      // Extra vertical side-profile fullness card in LOD0 so boughs never thin out edge-on!
      if (lod === 0 && (b & 1) === 0) {
        const basis = cardBasis(yaw + 0.25, 0.25, (rng() - 0.5) * 0.5);
        const w = 0.36 + (1 - hFrac) * 0.26;
        leaves.addCurvedLeafCard({
          cx: tipX * 0.55,
          cy: tipY + 0.08,
          cz: tipZ * 0.55,
          right: basis.right,
          up: basis.up,
          fwd: basis.fwd,
          width: w,
          height: w * 1.05,
          arch: w * 0.15,
          cup: w * 0.1,
          cardKind: FoliageCardKind.Pine,
          crownCenter,
          crownRadius: 1.05,
          deepCol: deepPine,
          midCol: midPine,
          sunCol: sunPine,
          cols: 2,
          rows: 2,
          flipU: rng() > 0.5,
        });
      }
    }
  }

  // Feathery upright spruce crown leader spire (3 crossed curved cards)
  for (let i = 0; i < 3; i++) {
    const yaw = (i / 3) * Math.PI;
    const basis = cardBasis(yaw, 0.05, 0);
    leaves.addCurvedLeafCard({
      cx: 0,
      cy: 2.1,
      cz: 0,
      right: basis.right,
      up: [0, 1, 0],
      fwd: basis.fwd,
      width: 0.34,
      height: 0.52,
      arch: 0.05,
      cup: 0.04,
      cardKind: FoliageCardKind.Pine,
      crownCenter,
      crownRadius: 1.05,
      deepCol: midPine,
      midCol: sunPine,
      sunCol: [0.54, 0.76, 0.24],
      cols: 2,
      rows: 2,
    });
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/** High-poly Tropical Palm with curved 14-sided ringed trunk & 16 arched curved Palm Fronds! */
function buildPalmTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x9a1a77 + lod * 53);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const segs = lod === 0 ? 14 : 8;
  const trunkRings: Array<{
    x: number;
    y: number;
    z: number;
    r: number;
    flare?: number;
    col: Rgb3;
  }> = [];
  const steps = lod === 0 ? 14 : 7;
  const palmA: Rgb3 = [0.58, 0.44, 0.3];
  const palmB: Rgb3 = [0.43, 0.31, 0.21];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = -0.1 + t * 2.02;
    const swayX = Math.sin(t * Math.PI * 0.78) * 0.22;
    const swayZ = (1 - Math.cos(t * Math.PI * 0.5)) * 0.08;
    // Alternating leaf-scar ridges along the palm trunk!
    const notch = lod === 0 ? ((i & 1) === 0 ? 1.06 : 0.94) : 1.0;
    const r = (0.12 - t * 0.056) * notch;
    trunkRings.push({
      x: swayX,
      y,
      z: swayZ,
      r,
      flare: i === 0 ? 0.15 : 0,
      col: (i & 1) === 0 ? palmA : palmB,
    });
  }
  opaque.addTrunk(trunkRings, segs, PovMaterial.WoodTrack, 2.4);

  const top = trunkRings[trunkRings.length - 1]!;
  const [u0, v0, u1, v1] = foliageCardUvRect(FoliageCardKind.Palm);
  const deepPalm: Rgb3 = [0.16, 0.36, 0.11];
  const midPalm: Rgb3 = [0.34, 0.58, 0.15];
  const sunPalm: Rgb3 = [0.58, 0.78, 0.2];

  // Gracefully arched multi-segment Palm Fronds fanning in 2 natural whorls
  const frondCount = lod === 0 ? 16 : 9;
  const frondSteps = lod === 0 ? 7 : 4;
  for (let f = 0; f < frondCount; f++) {
    const upperTier = f >= Math.floor(frondCount * 0.55);
    const yaw = (f / frondCount) * Math.PI * 2 + (upperTier ? 0.35 : 0) + (rng() - 0.5) * 0.2;
    const frondLen = (upperTier ? 0.92 : 1.18) + rng() * 0.18;
    const frondW = (upperTier ? 0.44 : 0.54) + rng() * 0.08;
    const lift = upperTier ? 0.48 : 0.24;
    const droop = upperTier ? 0.42 : 0.68;

    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const rx = -dz;
    const rz = dx;
    const rowsIdx: Array<[number, number, number]> = [];

    for (let s = 0; s <= frondSteps; s++) {
      const t = s / frondSteps;
      const horiz = t * frondLen;
      const archY = Math.sin(t * Math.PI * 0.78) * lift - t * t * droop;
      const cx = top.x + dx * horiz;
      const cy = top.y + archY;
      const cz = top.z + dz * horiz;
      const widthScale = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.94 + 0.1) * 0.55 + 0.45;
      const hw = frondW * 0.5 * widthScale;
      const vDrop = hw * 0.28; // Natural V-crease fold across leaflets
      const col =
        t < 0.45
          ? mixRgb(deepPalm, midPalm, t / 0.45)
          : mixRgb(midPalm, sunPalm, (t - 0.45) / 0.55);
      const uvV = v1 + (v0 - v1) * t;
      const nx = dx * 0.32;
      const ny = 0.88 - t * 0.35;
      const nz = dz * 0.32;

      const leftV = leaves.addVert(
        cx - rx * hw,
        cy - vDrop,
        cz - rz * hw,
        nx - rx * 0.25,
        ny,
        nz - rz * 0.25,
        u0,
        uvV,
        col,
        PovMaterial.Foliage,
      );
      const midV = leaves.addVert(
        cx,
        cy + vDrop * 0.35,
        cz,
        nx,
        ny + 0.18,
        nz,
        (u0 + u1) * 0.5,
        uvV,
        mixRgb(col, sunPalm, 0.22),
        PovMaterial.Foliage,
      );
      const rightV = leaves.addVert(
        cx + rx * hw,
        cy - vDrop,
        cz + rz * hw,
        nx + rx * 0.25,
        ny,
        nz + rz * 0.25,
        u1,
        uvV,
        col,
        PovMaterial.Foliage,
      );
      rowsIdx.push([leftV, midV, rightV]);
    }
    for (let s = 0; s < frondSteps; s++) {
      const r0 = rowsIdx[s]!;
      const r1 = rowsIdx[s + 1]!;
      leaves.addQuad(r0[0], r0[1], r1[1], r1[0]);
      leaves.addQuad(r0[1], r0[2], r1[2], r1[1]);
    }
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/** High-poly Sculpted Topiary in a 16-sided classical stone pedestal urn with crisp leafy clipped globes! */
function buildTopiaryTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x7091a3 + lod * 19);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const stoneA: Rgb3 = [0.74, 0.72, 0.67];
  const stoneB: Rgb3 = [0.84, 0.82, 0.77];
  const stoneDark: Rgb3 = [0.62, 0.6, 0.56];
  opaque.addLathe(
    [
      { y: -0.04, r: 0.2, col: stoneDark },
      { y: 0.04, r: 0.2, col: stoneA },
      { y: 0.09, r: 0.13, col: stoneDark },
      { y: 0.15, r: 0.15, col: stoneA },
      { y: 0.22, r: 0.22, col: stoneA },
      { y: 0.27, r: 0.25, col: stoneB },
      { y: 0.29, r: 0.22, col: stoneA },
      { y: 0.26, r: 0.17, col: stoneDark },
    ],
    lod === 0 ? 16 : 8,
    PovMaterial.Masonry,
  );
  opaque.addTrunk(
    [
      { x: 0, y: 0.24, z: 0, r: 0.05, col: BARK_DARK },
      { x: 0, y: 1.4, z: 0, r: 0.032, col: BARK_MID },
    ],
    lod === 0 ? 10 : 6,
  );

  const deep: Rgb3 = [0.13, 0.3, 0.11];
  const mid: Rgb3 = [0.28, 0.54, 0.16];
  const sun: Rgb3 = [0.5, 0.74, 0.22];
  const globes: ReadonlyArray<readonly [number, number, number]> = [
    [0.6, 0.28, lod === 0 ? 34 : 10],
    [1.02, 0.22, lod === 0 ? 26 : 8],
    [1.34, 0.15, lod === 0 ? 18 : 6],
  ];
  for (const [gy, gr, count] of globes) {
    const center: [number, number, number] = [0, gy, 0];
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const phi = Math.acos(1 - 2 * t);
      const theta = i * 2.3999632 + rng() * 0.2;
      const cx = Math.sin(phi) * Math.cos(theta) * gr * 0.72;
      const cy = gy + Math.cos(phi) * gr * 0.72;
      const cz = Math.sin(phi) * Math.sin(theta) * gr * 0.72;
      const basis = cardBasis(theta, Math.PI * 0.5 - phi, (rng() - 0.5) * 1.2);
      const sz = gr * (lod === 0 ? 1.15 : 1.45);
      leaves.addCurvedLeafCard({
        cx,
        cy,
        cz,
        right: basis.right,
        up: basis.up,
        fwd: basis.fwd,
        width: sz,
        height: sz,
        arch: sz * 0.16,
        cup: sz * 0.12,
        cardKind: FoliageCardKind.Shrub,
        crownCenter: center,
        crownRadius: gr,
        deepCol: deep,
        midCol: mid,
        sunCol: sun,
        cols: lod === 0 ? 2 : 1,
        rows: lod === 0 ? 2 : 1,
        flipU: (i & 1) === 0,
      });
    }
  }
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/** High-poly Leafy Shrub or Blooming Flower Bed (zero angular rock polygons!). */
function buildShrubOrFlower(
  isFlowerBed: boolean,
  lod: 0 | 1,
): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng((isFlowerBed ? 0xf10ae33 : 0x54ab22) + lod * 31);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  // Woody inner twigs for shrubs, or dark garden mulch border for flower beds
  if (isFlowerBed) {
    opaque.addLathe(
      [
        { y: -0.02, r: 0.44, col: [0.32, 0.23, 0.16] },
        { y: 0.04, r: 0.42, col: [0.36, 0.26, 0.18] },
        { y: 0.05, r: 0.02, col: [0.26, 0.19, 0.13] },
      ],
      lod === 0 ? 12 : 6,
      PovMaterial.Masonry,
    );
  } else if (lod === 0) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      opaque.addBranchChain(
        [
          { p: [0, -0.03, 0], r: 0.022, col: BARK_DARK },
          { p: [Math.cos(a) * 0.18, 0.18, Math.sin(a) * 0.18], r: 0.008, col: BARK_MID },
        ],
        5,
      );
    }
  }

  const deep: Rgb3 = isFlowerBed ? [0.22, 0.42, 0.16] : [0.14, 0.31, 0.11];
  const mid: Rgb3 = isFlowerBed ? [0.58, 0.68, 0.42] : [0.3, 0.56, 0.15];
  const sun: Rgb3 = isFlowerBed ? [0.95, 0.94, 0.88] : [0.58, 0.78, 0.21];
  const cardKind = isFlowerBed ? FoliageCardKind.Flowers : FoliageCardKind.Shrub;
  const rx = isFlowerBed ? 0.42 : 0.38;
  const ry = isFlowerBed ? 0.2 : 0.28;
  const center: [number, number, number] = [0, ry * 0.62, 0];
  const count = lod === 0 ? (isFlowerBed ? 36 : 42) : 13;

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const phi = Math.acos(1 - 0.92 * t);
    const theta = i * 2.3999632 + rng() * 0.35;
    const rFrac = 0.28 + rng() * 0.66;
    const cx = Math.sin(phi) * Math.cos(theta) * rx * rFrac;
    const cy = Math.max(0.06, ry * 0.35 + Math.cos(phi) * ry * rFrac);
    const cz = Math.sin(phi) * Math.sin(theta) * rx * rFrac;

    const tilt = (Math.PI * 0.5 - phi) * 0.65 + (rng() - 0.5) * 0.55;
    const basis = cardBasis(theta + (rng() - 0.5) * 0.5, tilt, (rng() - 0.5) * 1.1);
    const sz = (isFlowerBed ? 0.28 : 0.34) * (lod === 0 ? 0.95 + rng() * 0.32 : 1.38);

    leaves.addCurvedLeafCard({
      cx,
      cy,
      cz,
      right: basis.right,
      up: basis.up,
      fwd: basis.fwd,
      width: sz,
      height: sz * 0.92,
      arch: sz * 0.15,
      cup: sz * 0.12,
      cardKind,
      crownCenter: center,
      crownRadius: rx,
      deepCol: deep,
      midCol: mid,
      sunCol: sun,
      cols: lod === 0 ? 2 : 1,
      rows: lod === 0 ? 2 : 1,
      flipU: (i & 1) === 0,
    });
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

// ============================================================================
// HIGH-POLY GPU-INSTANCED PARK FURNITURE (LAMPS, BENCHES, BINS)
// ============================================================================

function buildOrnateLampMesh(): IndexedInstMesh {
  const b = new IndexedBuilder();
  const ironDark: Rgb3 = [0.16, 0.19, 0.22];
  const ironMid: Rgb3 = [0.24, 0.28, 0.32];
  const brass: Rgb3 = [0.84, 0.68, 0.32];
  const globeGlow: Rgb3 = [1.0, 0.92, 0.68];

  // 12-sided fluted cast-iron Victorian pedestal, tapered post & decorative collar rings
  b.addLathe(
    [
      { y: 0.0, r: 0.068, col: ironDark },
      { y: 0.04, r: 0.064, col: ironMid },
      { y: 0.07, r: 0.044, col: ironDark },
      { y: 0.16, r: 0.036, col: ironMid },
      { y: 0.19, r: 0.045, col: brass },
      { y: 0.22, r: 0.025, col: ironMid },
      { y: 0.66, r: 0.018, col: ironMid },
      { y: 0.69, r: 0.032, col: brass },
      { y: 0.72, r: 0.022, col: ironDark },
    ],
    12,
    PovMaterial.SteelTrack,
  );
  // 12-sided sculpted glowing warm glass lantern globe
  b.addLathe(
    [
      { y: 0.72, r: 0.024, col: globeGlow },
      { y: 0.76, r: 0.064, col: globeGlow },
      { y: 0.81, r: 0.072, col: [1.0, 0.96, 0.8] },
      { y: 0.86, r: 0.058, col: globeGlow },
      { y: 0.89, r: 0.028, col: globeGlow },
    ],
    12,
    PovMaterial.Emissive,
  );
  // Ornate sloped cast-iron lantern hood & finial spire
  b.addLathe(
    [
      { y: 0.88, r: 0.082, col: ironDark },
      { y: 0.91, r: 0.052, col: ironMid },
      { y: 0.94, r: 0.018, col: brass },
      { y: 0.99, r: 0.004, col: brass },
    ],
    12,
    PovMaterial.SteelTrack,
  );
  // 4 delicate vertical lantern cage ribs framing the glass globe
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    b.addBranchChain(
      [
        { p: [ca * 0.028, 0.71, sa * 0.028], r: 0.005, col: ironDark },
        { p: [ca * 0.076, 0.81, sa * 0.076], r: 0.0045, col: ironDark },
        { p: [ca * 0.072, 0.89, sa * 0.072], r: 0.005, col: ironDark },
      ],
      5,
      PovMaterial.SteelTrack,
      false,
    );
  }
  return b.finish();
}

function buildCurvedSlatBenchMesh(): IndexedInstMesh {
  const b = new IndexedBuilder();
  const woodLight: Rgb3 = [0.64, 0.44, 0.25];
  const woodDark: Rgb3 = [0.52, 0.34, 0.18];
  const iron: Rgb3 = [0.18, 0.2, 0.24];

  // 4 contoured ergonomic timber seat slats (slightly curved front-to-back!)
  const seatProfile: ReadonlyArray<readonly [number, number]> = [
    [-0.085, 0.145],
    [-0.032, 0.138],
    [0.022, 0.138],
    [0.076, 0.148],
  ];
  for (let i = 0; i < seatProfile.length; i++) {
    const [z, y] = seatProfile[i]!;
    b.addBox(
      -0.24,
      y - 0.009,
      z - 0.02,
      0.24,
      y + 0.009,
      z + 0.02,
      i % 2 === 0 ? woodLight : woodDark,
      PovMaterial.WoodTrack,
    );
  }
  // 3 gently reclined backrest timber slats
  const backProfile: ReadonlyArray<readonly [number, number]> = [
    [-0.105, 0.215],
    [-0.122, 0.272],
    [-0.138, 0.328],
  ];
  for (let i = 0; i < backProfile.length; i++) {
    const [z, y] = backProfile[i]!;
    b.addBox(
      -0.24,
      y - 0.02,
      z - 0.009,
      0.24,
      y + 0.02,
      z + 0.009,
      i === 1 ? woodDark : woodLight,
      PovMaterial.WoodTrack,
    );
  }
  // Twin scrolled cast-iron side leg frames & curved armrests
  for (const side of [-0.21, 0.21] as const) {
    // Front & rear flared legs
    b.addBranchChain(
      [
        { p: [side, 0.0, 0.092], r: 0.011, col: iron },
        { p: [side, 0.142, 0.072], r: 0.011, col: iron },
        { p: [side, 0.22, 0.068], r: 0.01, col: iron },
        { p: [side, 0.228, -0.098], r: 0.01, col: iron },
        { p: [side, 0.142, -0.095], r: 0.011, col: iron },
        { p: [side, 0.0, -0.115], r: 0.011, col: iron },
      ],
      6,
      PovMaterial.SteelTrack,
    );
    // Reclined iron backrest spine
    b.addBranchChain(
      [
        { p: [side, 0.14, -0.092], r: 0.01, col: iron },
        { p: [side, 0.34, -0.142], r: 0.009, col: iron },
      ],
      6,
      PovMaterial.SteelTrack,
    );
  }
  return b.finish();
}

function buildSlattedBinMesh(): IndexedInstMesh {
  const b = new IndexedBuilder();
  const iron: Rgb3 = [0.22, 0.25, 0.29];
  const wood: Rgb3 = [0.56, 0.38, 0.22];
  const lid: Rgb3 = [0.26, 0.42, 0.32];

  // 12-sided slatted park litter bin barrel + base plinth + domed steel hood
  b.addLathe(
    [
      { y: 0.0, r: 0.095, col: iron },
      { y: 0.03, r: 0.092, col: iron },
      { y: 0.04, r: 0.088, col: wood },
      { y: 0.26, r: 0.094, col: wood },
      { y: 0.27, r: 0.098, col: iron },
      { y: 0.29, r: 0.096, col: iron },
    ],
    12,
    PovMaterial.WoodTrack,
  );
  b.addLathe(
    [
      { y: 0.29, r: 0.102, col: lid },
      { y: 0.34, r: 0.088, col: lid },
      { y: 0.375, r: 0.046, col: lid },
      { y: 0.39, r: 0.006, col: iron },
    ],
    12,
    PovMaterial.SteelTrack,
  );
  return b.finish();
}

// ============================================================================
// CACHED ARCHETYPE REGISTRY
// ============================================================================

let cachedFoliageArchetypes: Map<InstancedFoliageKind, InstancedFoliageArchetype> | null = null;
let cachedFurnitureArchetypes: Map<InstancedFurnitureKind, InstancedFurnitureArchetype> | null =
  null;

export function getInstancedFoliageArchetypes(): Map<
  InstancedFoliageKind,
  InstancedFoliageArchetype
> {
  if (cachedFoliageArchetypes) return cachedFoliageArchetypes;
  const map = new Map<InstancedFoliageKind, InstancedFoliageArchetype>();

  const register = (
    kind: InstancedFoliageKind,
    build: (lod: 0 | 1) => { opaque: IndexedInstMesh; leaves: IndexedInstMesh },
  ) => {
    const l0 = build(0);
    const l1 = build(1);
    map.set(kind, {
      kind,
      lod0Opaque: l0.opaque,
      lod0Leaves: l0.leaves,
      lod1Opaque: l1.opaque,
      lod1Leaves: l1.leaves,
    });
  };

  register('conifer', buildConiferTree);
  register('oak', (lod) =>
    buildBroadleafTree({
      seed: 0x0a40100 + lod * 17,
      cardKind: FoliageCardKind.Oak,
      trunkH: 0.86,
      trunkR0: 0.155,
      trunkR1: 0.082,
      bark0: BARK_DARK,
      bark1: BARK_MID,
      bark2: BARK_WARM,
      crownCenterY: 1.24,
      crownRx: 0.7,
      crownRy: 0.56,
      deepCol: [0.13, 0.29, 0.1],
      midCol: [0.31, 0.55, 0.14],
      sunCol: [0.6, 0.78, 0.2],
      lod,
    }),
  );
  register('birch', (lod) =>
    buildBroadleafTree({
      seed: 0xb1a4200 + lod * 17,
      cardKind: FoliageCardKind.Birch,
      trunkH: 1.18,
      trunkR0: 0.088,
      trunkR1: 0.044,
      bark0: BIRCH_DARK,
      bark1: BIRCH_WHITE,
      bark2: BIRCH_WHITE,
      birchBands: true,
      crownCenterY: 1.56,
      crownRx: 0.56,
      crownRy: 0.64,
      deepCol: [0.22, 0.42, 0.12],
      midCol: [0.45, 0.68, 0.17],
      sunCol: [0.72, 0.86, 0.25],
      lod,
    }),
  );
  register('autumn', (lod) =>
    buildBroadleafTree({
      seed: 0xaa70300 + lod * 17,
      cardKind: FoliageCardKind.Maple,
      trunkH: 0.84,
      trunkR0: 0.145,
      trunkR1: 0.075,
      bark0: BARK_DARK,
      bark1: BARK_MID,
      bark2: BARK_WARM,
      crownCenterY: 1.22,
      crownRx: 0.68,
      crownRy: 0.54,
      deepCol: [0.5, 0.16, 0.08],
      midCol: [0.85, 0.36, 0.1],
      sunCol: [0.98, 0.72, 0.18],
      lod,
    }),
  );
  register('blossom', (lod) =>
    buildBroadleafTree({
      seed: 0xc4e2400 + lod * 17,
      cardKind: FoliageCardKind.Blossom,
      trunkH: 0.82,
      trunkR0: 0.135,
      trunkR1: 0.068,
      bark0: CHERRY_DARK,
      bark1: CHERRY_MID,
      bark2: CHERRY_MID,
      crownCenterY: 1.18,
      crownRx: 0.66,
      crownRy: 0.5,
      deepCol: [0.72, 0.4, 0.5],
      midCol: [0.94, 0.68, 0.78],
      sunCol: [1.0, 0.92, 0.96],
      lod,
    }),
  );
  register('palm', buildPalmTree);
  register('topiary', buildTopiaryTree);
  register('shrub', (lod) => buildShrubOrFlower(false, lod));
  register('flower-bed', (lod) => buildShrubOrFlower(true, lod));
  register('redwood', buildRedwoodTree);
  register('snow-conifer', buildSnowConiferTree);
  register('cactus', buildFlutedCactus);
  register('acacia', buildAcaciaTree);

  cachedFoliageArchetypes = map;
  return map;
}

/**
 * Monumental 2×2 Ancient Giant Sequoia / Redwood: massive 16-sided deeply fluted cinnamon-red
 * buttressed trunk soaring 4.1+ tiles tall, sweeping upper woody limbs, and dense old-growth
 * layered evergreen redwood needle boughs (LOD0 ~2,100 tris, LOD1 ~420 tris).
 */
function buildRedwoodTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x5ec01a01 + lod * 61);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const barkBase: Rgb3 = [0.36, 0.15, 0.08];
  const barkMid: Rgb3 = [0.54, 0.23, 0.13];
  const barkSun: Rgb3 = [0.64, 0.29, 0.17];
  const trunkSegs = lod === 0 ? 16 : 10;

  // Massive fluted cinnamon-bark trunk with sweeping root buttresses
  opaque.addTrunk(
    [
      { x: 0, y: -0.14, z: 0, r: 0.54, flare: 0.28, col: barkBase },
      { x: 0, y: 0.16, z: 0, r: 0.42, flare: 0.22, col: barkBase },
      { x: 0.012, y: 0.65, z: -0.01, r: 0.34, flare: 0.14, col: barkMid },
      { x: -0.01, y: 1.35, z: 0.012, r: 0.28, flare: 0.09, col: barkMid },
      { x: 0.008, y: 2.15, z: -0.008, r: 0.22, flare: 0.06, col: barkSun },
      { x: -0.006, y: 3.05, z: 0.006, r: 0.14, col: barkSun },
      { x: 0, y: 3.85, z: 0, r: 0.065, col: barkSun },
      { x: 0, y: 4.22, z: 0, r: 0.018, col: barkSun },
    ],
    trunkSegs,
    PovMaterial.WoodTrack,
    1.15,
  );

  // Sculpted exposed redwood root buttress ribs gripping the earth around the base
  if (lod === 0) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      opaque.addBranchChain(
        [
          { p: [ca * 0.3, 0.46, sa * 0.3], r: 0.105, col: barkMid },
          { p: [ca * 0.48, 0.14, sa * 0.48], r: 0.125, col: barkBase },
          { p: [ca * 0.68, -0.08, sa * 0.68], r: 0.085, col: barkBase },
        ],
        6,
        PovMaterial.WoodTrack,
        true,
      );
    }
  }

  const deepNeedles: Rgb3 = [0.08, 0.24, 0.11];
  const midNeedles: Rgb3 = [0.18, 0.43, 0.18];
  const sunNeedles: Rgb3 = [0.36, 0.62, 0.24];
  const crownCenter: [number, number, number] = [0, 2.75, 0];
  const cols = lod === 0 ? 3 : 2;
  const rows = lod === 0 ? 2 : 1;

  // Tall old-growth redwood foliage starts ~40% up the monumental trunk and builds rich irregular tiers
  const tiers = lod === 0 ? 9 : 5;
  for (let tIdx = 0; tIdx < tiers; tIdx++) {
    const hFrac = tIdx / (tiers - 1);
    const tierY = 1.48 + hFrac * 2.55;
    // Authentic sequoia dome silhouette: widest in mid-upper crown, softly rounded ancient dome top
    const crownProfile = Math.sin(Math.pow(hFrac, 0.85) * Math.PI * 0.82 + 0.28);
    const radius = (0.48 + crownProfile * 0.88) * (0.94 + rng() * 0.14);
    const boughsInTier =
      lod === 0
        ? Math.max(6, Math.round(10 - hFrac * 3.5))
        : Math.max(4, Math.round(6 - hFrac * 2));
    const phase = tIdx * 0.85 + rng() * 0.35;

    for (let b = 0; b < boughsInTier; b++) {
      const yaw = phase + (b / boughsInTier) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const bLen = radius * (0.86 + rng() * 0.26);
      const droop = (0.14 - hFrac * 0.16) * bLen;
      const tipX = Math.cos(yaw) * bLen;
      const tipZ = Math.sin(yaw) * bLen;

      if (lod === 0 && hFrac < 0.8) {
        opaque.addBranchChain(
          [
            { p: [0, tierY + 0.05, 0], r: 0.068 * (1 - hFrac * 0.45), col: barkMid },
            {
              p: [tipX * 0.45, tierY - droop * 0.2, tipZ * 0.45],
              r: 0.042 * (1 - hFrac * 0.45),
              col: barkMid,
            },
            { p: [tipX * 0.82, tierY - droop * 0.65, tipZ * 0.82], r: 0.02, col: barkSun },
          ],
          6,
          PovMaterial.WoodTrack,
          false,
        );
      }

      const boughCards = lod === 0 ? 2 : 1;
      for (let c = 0; c < boughCards; c++) {
        const dist = bLen * (0.46 + c * 0.26);
        const cx = Math.cos(yaw) * dist;
        const cz = Math.sin(yaw) * dist;
        const cy = tierY - droop * (0.35 + c * 0.22) + (rng() - 0.5) * 0.1;
        const rightX = -Math.sin(yaw);
        const rightZ = Math.cos(yaw);
        const slope = -0.24 + hFrac * 0.36 + (c === 1 ? 0.32 : 0) + (rng() - 0.5) * 0.18;
        const cs = Math.cos(slope);
        const ss = Math.sin(slope);
        leaves.addCurvedLeafCard({
          cx,
          cy,
          cz,
          right: [rightX, 0, rightZ],
          up: [Math.cos(yaw) * cs, ss, Math.sin(yaw) * cs],
          fwd: [-Math.cos(yaw) * ss, cs, -Math.sin(yaw) * ss],
          width: bLen * (lod === 0 ? 0.78 : 1.05),
          height: bLen * (lod === 0 ? 0.92 : 1.12),
          arch: bLen * 0.16,
          cup: bLen * 0.1,
          cardKind: FoliageCardKind.Pine,
          crownCenter,
          crownRadius: 1.65,
          deepCol: deepNeedles,
          midCol: midNeedles,
          sunCol: sunNeedles,
          cols,
          rows,
          flipU: ((b + c) & 1) === 0,
        });
      }
    }
  }

  // Lush rounded ancient redwood apex dome tuft
  const apexCount = lod === 0 ? 6 : 3;
  for (let i = 0; i < apexCount; i++) {
    const yaw = (i / apexCount) * Math.PI * 2;
    const basis = cardBasis(yaw, 0.35, (rng() - 0.5) * 0.35);
    leaves.addCurvedLeafCard({
      cx: Math.cos(yaw) * 0.16,
      cy: 4.14 + (rng() - 0.5) * 0.12,
      cz: Math.sin(yaw) * 0.16,
      right: basis.right,
      up: basis.up,
      fwd: basis.fwd,
      width: 0.72,
      height: 0.72,
      arch: 0.12,
      cup: 0.08,
      cardKind: FoliageCardKind.Pine,
      crownCenter,
      crownRadius: 1.65,
      deepCol: midNeedles,
      midCol: sunNeedles,
      sunCol: sunNeedles,
      cols,
      rows,
      flipU: (i & 1) === 0,
    });
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/**
 * High-poly Winter / Arctic Snowy Pine with dark evergreen spruce undersides and crisp
 * snow-dusted upper needle boughs!
 */
function buildSnowConiferTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x500a19e + lod * 43);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const trunkSegs = lod === 0 ? 12 : 8;
  opaque.addTrunk(
    [
      { x: 0, y: -0.1, z: 0, r: 0.148, flare: 0.18, col: [0.22, 0.18, 0.16] },
      { x: 0, y: 0.25, z: 0, r: 0.1, col: [0.3, 0.25, 0.22] },
      { x: 0.008, y: 0.95, z: -0.006, r: 0.062, col: [0.34, 0.29, 0.26] },
      { x: -0.005, y: 1.65, z: 0.005, r: 0.026, col: [0.4, 0.36, 0.34] },
      { x: 0, y: 2.15, z: 0, r: 0.008, col: [0.5, 0.48, 0.48] },
    ],
    trunkSegs,
  );

  const deepWinter: Rgb3 = [0.12, 0.25, 0.24];
  const midWinter: Rgb3 = [0.36, 0.56, 0.54];
  const snowCap: Rgb3 = [0.91, 0.96, 1.0];
  const crownCenter: [number, number, number] = [0, 1.15, 0];
  const cols = lod === 0 ? 3 : 2;
  const rows = lod === 0 ? 2 : 1;

  const tiers = lod === 0 ? 7 : 4;
  for (let tIdx = 0; tIdx < tiers; tIdx++) {
    const hFrac = tIdx / (tiers - 1);
    const tierY = 0.34 + hFrac * 1.64;
    const radius = (0.76 - hFrac * 0.54) * (0.95 + rng() * 0.12);
    const boughsInTier =
      lod === 0 ? Math.max(5, Math.round(9 - hFrac * 4)) : Math.max(4, Math.round(6 - hFrac * 2));
    const phase = tIdx * 0.78 + rng() * 0.3;

    for (let b = 0; b < boughsInTier; b++) {
      const yaw = phase + (b / boughsInTier) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const bLen = radius * (0.88 + rng() * 0.24);
      const droop = (0.18 - hFrac * 0.1) * bLen; // Slightly heavier snow-laden droop
      const boughCards = lod === 0 ? 2 : 1;
      for (let c = 0; c < boughCards; c++) {
        const cy = tierY - droop * (0.35 + c * 0.25) + (c === 1 ? 0.045 : 0);
        const dist = bLen * (0.48 + c * 0.16);
        const rightX = -Math.sin(yaw);
        const rightZ = Math.cos(yaw);
        const slope = -0.36 + hFrac * 0.38 + (c === 1 ? 0.3 : 0);
        const cs = Math.cos(slope);
        const ss = Math.sin(slope);
        leaves.addCurvedLeafCard({
          cx: Math.cos(yaw) * dist,
          cy,
          cz: Math.sin(yaw) * dist,
          right: [rightX, 0, rightZ],
          up: [Math.cos(yaw) * cs, ss, Math.sin(yaw) * cs],
          fwd: [-Math.cos(yaw) * ss, cs, -Math.sin(yaw) * ss],
          width: bLen * (lod === 0 ? 0.88 : 1.15),
          height: bLen * (lod === 0 ? 0.98 : 1.18),
          arch: bLen * 0.16,
          cup: bLen * 0.08,
          cardKind: FoliageCardKind.Pine,
          crownCenter,
          crownRadius: 1.05,
          deepCol: c === 1 ? midWinter : deepWinter,
          midCol: c === 1 ? snowCap : midWinter,
          sunCol: snowCap,
          cols,
          rows,
          flipU: ((b + c) & 1) === 0,
        });
      }
    }
  }
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/**
 * High-poly Sculpted 16-Ribbed Fluted Saguaro Cactus with concave/convex desert accordion ribs,
 * curved sweeping arms, smooth hemispherical caps, and warm golden desert crown blossoms!
 */
function buildFlutedCactus(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();
  const segs = lod === 0 ? 18 : 10;

  const baseGreen: Rgb3 = [0.22, 0.44, 0.21];
  const midGreen: Rgb3 = [0.31, 0.56, 0.27];
  const sunGreen: Rgb3 = [0.42, 0.66, 0.34];
  const bloomCol: Rgb3 = [0.96, 0.82, 0.32];

  const addFlutedColumn = (
    pts: ReadonlyArray<{ x: number; y: number; z: number; r: number; col: Rgb3 }>,
    ribCount: number,
  ): void => {
    const ringIndices: number[][] = [];
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const row: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const uFrac = i / segs;
        const a = uFrac * Math.PI * 2;
        const flute = 1 + 0.11 * Math.cos(a * ribCount);
        const shade = 0.88 + 0.16 * (0.5 + 0.5 * Math.cos(a * ribCount));
        const rad = p.r * flute;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        row.push(
          opaque.addVert(
            p.x + ca * rad,
            p.y,
            p.z + sa * rad,
            ca,
            k === pts.length - 1 ? 0.72 : 0.06,
            sa,
            uFrac * 2,
            p.y * 1.6,
            [p.col[0] * shade, p.col[1] * shade, p.col[2] * shade],
            PovMaterial.Foliage,
          ),
        );
      }
      ringIndices.push(row);
    }
    for (let k = 0; k < ringIndices.length - 1; k++) {
      const rA = ringIndices[k]!;
      const rB = ringIndices[k + 1]!;
      for (let i = 0; i < segs; i++) {
        opaque.addQuad(rA[i]!, rA[i + 1]!, rB[i + 1]!, rB[i]!);
      }
    }
    // Smooth rounded dome cap
    const top = pts[pts.length - 1]!;
    const tip = opaque.addVert(
      top.x,
      top.y + top.r * 0.55,
      top.z,
      0,
      1,
      0,
      0.5,
      1,
      sunGreen,
      PovMaterial.Foliage,
    );
    const lastRing = ringIndices[ringIndices.length - 1]!;
    for (let i = 0; i < segs; i++) {
      opaque.addTri(lastRing[i]!, lastRing[i + 1]!, tip);
    }
  };

  // Main fluted saguaro trunk
  addFlutedColumn(
    [
      { x: 0, y: -0.08, z: 0, r: 0.155, col: baseGreen },
      { x: 0, y: 0.15, z: 0, r: 0.145, col: baseGreen },
      { x: 0, y: 0.65, z: 0, r: 0.148, col: midGreen },
      { x: 0, y: 1.2, z: 0, r: 0.138, col: midGreen },
      { x: 0, y: 1.56, z: 0, r: 0.118, col: sunGreen },
      { x: 0, y: 1.68, z: 0, r: 0.072, col: sunGreen },
    ],
    lod === 0 ? 9 : 5,
  );

  // Two sweeping curved saguaro arms at asymmetric heights & angles
  const armSpecs: ReadonlyArray<{ yaw: number; y0: number; reach: number; topY: number }> = [
    { yaw: 0.25, y0: 0.68, reach: 0.36, topY: 1.44 },
    { yaw: Math.PI + 0.45, y0: 0.88, reach: 0.32, topY: 1.52 },
  ];
  for (const arm of armSpecs) {
    const ca = Math.cos(arm.yaw);
    const sa = Math.sin(arm.yaw);
    opaque.addBranchChain(
      [
        { p: [ca * 0.08, arm.y0, sa * 0.08], r: 0.092, col: midGreen },
        {
          p: [ca * (arm.reach * 0.65), arm.y0 + 0.02, sa * (arm.reach * 0.65)],
          r: 0.096,
          col: midGreen,
        },
        { p: [ca * arm.reach, arm.y0 + 0.16, sa * arm.reach], r: 0.098, col: midGreen },
        { p: [ca * arm.reach, arm.topY - 0.14, sa * arm.reach], r: 0.092, col: sunGreen },
        { p: [ca * arm.reach, arm.topY, sa * arm.reach], r: 0.064, col: sunGreen },
      ],
      lod === 0 ? 12 : 7,
      PovMaterial.Foliage,
      true,
    );
    // Golden desert crown blossom on arm tip
    if (lod === 0) {
      opaque.addLathe(
        [
          { y: arm.topY + 0.01, r: 0.036, col: bloomCol },
          { y: arm.topY + 0.048, r: 0.052, col: [1.0, 0.92, 0.56] },
          { y: arm.topY + 0.068, r: 0.012, col: bloomCol },
        ],
        8,
        PovMaterial.Paint,
      );
    }
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

/**
 * High-poly Spreading Umbrella-Canopy Tree (Savanna Acacia / Kapok Canopy / Tundra Willow / Aviary Perch):
 * sculptural multi-forked sweeping trunk & wide horizontal umbrella layers of botanical leaf cards!
 */
function buildAcaciaTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0xacac1a01 + lod * 53);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();

  const trunkSegs = lod === 0 ? 12 : 8;
  opaque.addTrunk(
    [
      { x: 0, y: -0.1, z: 0, r: 0.165, flare: 0.22, col: BARK_DARK },
      { x: 0.01, y: 0.18, z: -0.01, r: 0.125, col: BARK_DARK },
      { x: 0.03, y: 0.58, z: 0.015, r: 0.095, col: BARK_MID },
      { x: 0.015, y: 0.96, z: 0.01, r: 0.072, col: BARK_WARM },
    ],
    trunkSegs,
  );

  const deepCol: Rgb3 = [0.22, 0.36, 0.12];
  const midCol: Rgb3 = [0.44, 0.62, 0.19];
  const sunCol: Rgb3 = [0.74, 0.82, 0.28];
  const crownCenter: [number, number, number] = [0, 1.48, 0];
  const cols = lod === 0 ? 3 : 2;
  const rows = lod === 0 ? 2 : 1;

  // 5 wide-spreading sweeping umbrella limbs + lush flat-topped umbrella foliage pads!
  const limbCount = lod === 0 ? 5 : 4;
  for (let i = 0; i < limbCount; i++) {
    const yaw = (i / limbCount) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const reach = 0.72 + rng() * 0.26;
    const tipY = 1.38 + (rng() - 0.3) * 0.24;
    const ca = Math.cos(yaw);
    const sa = Math.sin(yaw);
    opaque.addBranchChain(
      [
        { p: [0.015, 0.88, 0.01], r: 0.056, col: BARK_MID },
        { p: [ca * reach * 0.52, 1.18, sa * reach * 0.52], r: 0.038, col: BARK_MID },
        { p: [ca * reach, tipY, sa * reach], r: 0.02, col: BARK_WARM },
      ],
      lod === 0 ? 8 : 5,
    );

    const padCards = lod === 0 ? 11 : 4;
    for (let c = 0; c < padCards; c++) {
      const a = (c / padCards) * Math.PI * 2 + rng() * 0.4;
      const rad = (0.12 + rng() * 0.42) * (lod === 0 ? 1 : 1.1);
      const cx = ca * reach * 0.86 + Math.cos(a) * rad;
      const cz = sa * reach * 0.86 + Math.sin(a) * rad;
      const cy = tipY + 0.08 + (rng() - 0.35) * 0.14;
      const basis = cardBasis(a, 0.55 + (rng() - 0.5) * 0.35, rng() * Math.PI * 2);
      const sz = lod === 0 ? 0.46 + rng() * 0.16 : 0.64 + rng() * 0.18;
      leaves.addCurvedLeafCard({
        cx,
        cy,
        cz,
        right: basis.right,
        up: basis.up,
        fwd: basis.fwd,
        width: sz * 1.28,
        height: sz * 0.78,
        arch: sz * 0.14,
        cup: sz * 0.1,
        cardKind: FoliageCardKind.Oak,
        crownCenter,
        crownRadius: 1.25,
        deepCol,
        midCol,
        sunCol,
        cols,
        rows,
        flipU: (c & 1) === 0,
      });
    }
  }

  // Central crown umbrella cap
  const centerCards = lod === 0 ? 14 : 5;
  for (let c = 0; c < centerCards; c++) {
    const a = (c / centerCards) * Math.PI * 2 + rng() * 0.4;
    const rad = rng() * 0.48;
    const basis = cardBasis(a, 0.65 + (rng() - 0.5) * 0.3, rng() * Math.PI * 2);
    const sz = lod === 0 ? 0.52 + rng() * 0.16 : 0.7 + rng() * 0.16;
    leaves.addCurvedLeafCard({
      cx: Math.cos(a) * rad,
      cy: 1.56 + (rng() - 0.4) * 0.14,
      cz: Math.sin(a) * rad,
      right: basis.right,
      up: basis.up,
      fwd: basis.fwd,
      width: sz * 1.26,
      height: sz * 0.82,
      arch: sz * 0.15,
      cup: sz * 0.1,
      cardKind: FoliageCardKind.Oak,
      crownCenter,
      crownRadius: 1.25,
      deepCol,
      midCol,
      sunCol,
      cols,
      rows,
      flipU: (c & 1) === 0,
    });
  }

  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

export function getInstancedFurnitureArchetypes(): Map<
  InstancedFurnitureKind,
  InstancedFurnitureArchetype
> {
  if (cachedFurnitureArchetypes) return cachedFurnitureArchetypes;
  const map = new Map<InstancedFurnitureKind, InstancedFurnitureArchetype>();
  map.set('lamp', { kind: 'lamp', mesh: buildOrnateLampMesh() });
  map.set('bench', { kind: 'bench', mesh: buildCurvedSlatBenchMesh() });
  map.set('bin', { kind: 'bin', mesh: buildSlattedBinMesh() });
  cachedFurnitureArchetypes = map;
  return map;
}

/**
 * Resolves ANY botanical/foliage scenery sprite across ALL base, Grand, Biome, Habitat, and World
 * themes to its high-poly GPU-instanced botanical archetype + species-accurate scale & tint!
 */
export function resolveInstancedFoliageSpec(sprite: string): InstancedFoliageSpec | null {
  switch (sprite) {
    // Monumental Grand Redwood (2×2 footprint)
    case 'giant-sequoia':
      return { kind: 'redwood', xyScaleMul: 1.0, yScaleMul: 1.0 };

    // Base Park Trees
    case 'tree-conifer':
      return { kind: 'conifer', xyScaleMul: 1.0, yScaleMul: 1.0, isCanopyTree: true };
    case 'tree-oak':
      return { kind: 'oak', xyScaleMul: 1.0, yScaleMul: 1.0, isCanopyTree: true };
    case 'tree-birch':
      return { kind: 'birch', xyScaleMul: 1.0, yScaleMul: 1.0, isCanopyTree: true };
    case 'tree-autumn':
      return { kind: 'autumn', xyScaleMul: 1.0, yScaleMul: 1.0, isCanopyTree: true };
    case 'tree-blossom':
      return { kind: 'blossom', xyScaleMul: 1.0, yScaleMul: 1.0, isCanopyTree: true };
    case 'tree-palm':
      return { kind: 'palm', xyScaleMul: 1.0, yScaleMul: 1.0 };
    case 'tree-topiary':
      return { kind: 'topiary', xyScaleMul: 1.0, yScaleMul: 1.0 };
    case 'tree-cactus':
      return { kind: 'cactus', xyScaleMul: 0.86, yScaleMul: 0.9 };

    // Arctic / Winter Biome Trees
    case 'snowy-pine-tree':
      return { kind: 'snow-conifer', xyScaleMul: 1.02, yScaleMul: 1.05, isCanopyTree: true };
    case 'frosty-birch-tree':
      return {
        kind: 'birch',
        xyScaleMul: 0.98,
        yScaleMul: 1.02,
        tintMul: [0.86, 0.96, 1.12],
        isCanopyTree: true,
      };

    // Desert Biome Trees & Cacti
    case 'giant-saguaro-cactus':
      return { kind: 'cactus', xyScaleMul: 1.18, yScaleMul: 1.28 };
    case 'prickly-pear-cluster':
      return { kind: 'cactus', xyScaleMul: 0.68, yScaleMul: 0.44 };
    case 'oasis-date-palm':
      return { kind: 'palm', xyScaleMul: 1.08, yScaleMul: 1.24 };
    case 'joshua-tree':
      return { kind: 'cactus', xyScaleMul: 1.02, yScaleMul: 1.02, tintMul: [0.92, 0.88, 0.68] };

    // Rainforest, Savanna, Habitat & World Theme Trees
    case 'savanna-acacia':
      return { kind: 'acacia', xyScaleMul: 1.08, yScaleMul: 1.0, tintMul: [1.06, 0.98, 0.72] };
    case 'kapok-canopy-tree':
      return {
        kind: 'acacia',
        xyScaleMul: 1.32,
        yScaleMul: 1.48,
        tintMul: [0.84, 1.06, 0.8],
        isCanopyTree: true,
      };
    case 'tundra-willow':
      return { kind: 'acacia', xyScaleMul: 0.84, yScaleMul: 0.76, tintMul: [0.84, 0.96, 0.92] };
    case 'aviary-perch-tree':
      return { kind: 'acacia', xyScaleMul: 0.92, yScaleMul: 0.95 };
    case 'banana-palm-grove':
      return { kind: 'palm', xyScaleMul: 0.94, yScaleMul: 0.8, tintMul: [0.86, 1.08, 0.76] };
    case 'amber-quarry-cycads':
      return { kind: 'palm', xyScaleMul: 0.78, yScaleMul: 0.56, tintMul: [0.92, 0.98, 0.74] };
    case 'bamboo-clump':
    case 'moss-lanterns-bamboo':
      return { kind: 'birch', xyScaleMul: 0.58, yScaleMul: 1.24, tintMul: [0.74, 1.12, 0.66] };

    // Shrubs, Ferns, Succulents, Reeds & Flowers
    case 'shrub':
      return { kind: 'shrub', xyScaleMul: 1.0, yScaleMul: 1.0 };
    case 'broadleaf-fern':
      return { kind: 'shrub', xyScaleMul: 0.94, yScaleMul: 0.72, tintMul: [0.78, 1.12, 0.74] };
    case 'desert-agave':
      return { kind: 'shrub', xyScaleMul: 0.76, yScaleMul: 0.66, tintMul: [0.74, 0.98, 0.96] };
    case 'wetland-rushes':
    case 'reed-clump':
    case 'kelp-forest':
      return { kind: 'shrub', xyScaleMul: 0.7, yScaleMul: 1.28, tintMul: [0.82, 0.96, 0.72] };
    case 'flower-bed':
      return { kind: 'flower-bed', xyScaleMul: 1.0, yScaleMul: 1.0 };
    case 'sunflower-patch':
      return { kind: 'flower-bed', xyScaleMul: 1.06, yScaleMul: 1.48, tintMul: [1.12, 1.05, 0.7] };
    case 'lavender-rows':
      return { kind: 'flower-bed', xyScaleMul: 1.02, yScaleMul: 1.12, tintMul: [0.92, 0.78, 1.18] };
    case 'monstera-orchids':
      return { kind: 'flower-bed', xyScaleMul: 1.04, yScaleMul: 1.18, tintMul: [1.06, 0.86, 1.06] };
    case 'bird-of-paradise':
      return { kind: 'flower-bed', xyScaleMul: 1.04, yScaleMul: 1.32, tintMul: [1.14, 0.92, 0.74] };

    default:
      return null;
  }
}

export function mapScenerySpriteToInstancedFoliage(sprite: string): InstancedFoliageKind | null {
  return resolveInstancedFoliageSpec(sprite)?.kind ?? null;
}
