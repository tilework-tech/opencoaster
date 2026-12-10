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

  /** Offsets the last `count` vertices (for primitives built around the origin). */
  translateLastVerts(count: number, dx: number, dy: number, dz: number): void {
    const n = this.verts.length / INST_MESH_VERTEX_STRIDE;
    for (let i = Math.max(0, n - count); i < n; i++) {
      this.verts[i * INST_MESH_VERTEX_STRIDE] += dx;
      this.verts[i * INST_MESH_VERTEX_STRIDE + 1] += dy;
      this.verts[i * INST_MESH_VERTEX_STRIDE + 2] += dz;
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

  register('conifer', buildPineTree);
  register('oak', (lod) =>
    buildDeciduousTree(
      {
        seed: 0x0a40100,
        kind: FoliageCardKind.Oak,
        boleH: 0.62,
        boleR: 0.13,
        scaffolds: 4,
        spread: 0.82,
        limbLen: 0.46,
        crownCenterY: 1.22,
        crownR: 0.72,
        barkLow: [0.38, 0.33, 0.27],
        barkHigh: [0.48, 0.41, 0.32],
        deep: [0.12, 0.26, 0.09],
        mid: [0.28, 0.5, 0.13],
        sun: [0.56, 0.74, 0.2],
        leafSize: 0.4,
        leafCount: 8,
      },
      lod,
    ),
  );
  register('birch', (lod) =>
    buildDeciduousTree(
      {
        seed: 0xb1a4200,
        kind: FoliageCardKind.Birch,
        boleH: 0.95,
        boleR: 0.07,
        scaffolds: 3,
        spread: 0.48,
        limbLen: 0.42,
        crownCenterY: 1.55,
        crownR: 0.58,
        barkLow: [0.62, 0.6, 0.56],
        barkHigh: [0.88, 0.87, 0.82],
        bands: true,
        deep: [0.2, 0.38, 0.11],
        mid: [0.42, 0.64, 0.16],
        sun: [0.7, 0.84, 0.24],
        leafSize: 0.28,
        leafCount: 6,
      },
      lod,
    ),
  );
  register('autumn', (lod) =>
    buildDeciduousTree(
      {
        seed: 0xaa70300,
        kind: FoliageCardKind.Maple,
        boleH: 0.66,
        boleR: 0.12,
        scaffolds: 4,
        spread: 0.7,
        limbLen: 0.44,
        crownCenterY: 1.22,
        crownR: 0.68,
        barkLow: [0.36, 0.31, 0.26],
        barkHigh: [0.46, 0.39, 0.31],
        deep: [0.5, 0.16, 0.08],
        mid: [0.85, 0.36, 0.1],
        sun: [0.98, 0.72, 0.18],
        leafSize: 0.32,
        leafCount: 6,
      },
      lod,
    ),
  );
  register('blossom', (lod) =>
    buildDeciduousTree(
      {
        seed: 0xc4e2400,
        kind: FoliageCardKind.Blossom,
        boleH: 0.6,
        boleR: 0.11,
        scaffolds: 4,
        spread: 0.9,
        limbLen: 0.44,
        crownCenterY: 1.15,
        crownR: 0.66,
        barkLow: [0.26, 0.17, 0.15],
        barkHigh: [0.4, 0.26, 0.23],
        deep: [0.72, 0.4, 0.5],
        mid: [0.94, 0.68, 0.78],
        sun: [1.0, 0.92, 0.96],
        leafSize: 0.32,
        leafCount: 6,
      },
      lod,
    ),
  );
  register('palm', buildCoconutPalm);
  register('topiary', buildTopiaryTree);
  register('shrub', (lod) => buildShrubOrFlower(false, lod));
  register('flower-bed', (lod) => buildShrubOrFlower(true, lod));
  register('redwood', buildGiantRedwood);
  register('snow-conifer', buildSnowConiferTree);
  register('cactus', buildFlutedCactus);
  register('acacia', buildAcaciaTree);

  cachedFoliageArchetypes = map;
  return map;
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

// ============================================================================
// GROWN TREES: branching skeletons, bark tubes and leaf clusters
// ============================================================================
//
// Species are grown from a seeded skeleton instead of placed blobs: a trunk polyline, scaffold
// limbs spawned with phyllotaxis (137.5° divergence) and child branches whose radii follow the
// pipe model (r_parent² ≈ Σ r_child²). Leaf clusters sit on the terminal twigs, so foliage is
// carried by visible wood. Proportions follow real trees at the Coaster Cam's 1 tile ≈ 6 m:
//
// - Pine: Scots/white pine habit — straight bole, branches in annual whorls of 4–5, the lowest
//   whorls self-pruned to dead stubs, needle tufts in brush-like clusters at the twig ends,
//   grey plated bark low on the bole turning orange-brown in the crown.
// - Deciduous (oak, birch, autumn maple, cherry): short bole splitting into 3–5 scaffold limbs
//   that fork twice, leaf clusters layered over every twig tip, root flare at the base.
// - Giant redwood: buttressed, deeply fluted cinnamon trunk; short drooping limbs from ~35%
//   height with flat layered needle sprays; narrow crown rounding off at the top.
// - Coconut palm: leaning, slightly S-curved trunk with a swollen base and ring leaf scars,
//   frond boots under the crown, pinnate fronds of individual drooping leaflets, coconuts.

type V3t = [number, number, number];

function vnorm(a: readonly [number, number, number]): V3t {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function vcross(a: readonly [number, number, number], b: readonly [number, number, number]): V3t {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function vadd(a: readonly number[], b: readonly number[], s = 1): V3t {
  return [a[0]! + b[0]! * s, a[1]! + b[1]! * s, a[2]! + b[2]! * s];
}
/** Rotates `v` around unit axis `k` by `ang` (Rodrigues). */
function vrot(
  v: readonly [number, number, number],
  k: readonly [number, number, number],
  ang: number,
): V3t {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  const kx = vcross(k, v);
  return [
    v[0] * c + kx[0] * s + k[0] * d * (1 - c),
    v[1] * c + kx[1] * s + k[1] * d * (1 - c),
    v[2] * c + kx[2] * s + k[2] * d * (1 - c),
  ];
}

interface Limb {
  pts: V3t[];
  radii: number[];
  depth: number;
}

/**
 * Bark tube along `pts` with parallel-transport rings, UVs scaled so bark texels stay square
 * (u wraps the circumference, v runs along the arc), an optional radius modulation `flute(a, t)`
 * for buttresses, fluting and leaf-scar rings, and a colour ramp with baked occlusion.
 */
function barkTube(
  b: IndexedBuilder,
  pts: ReadonlyArray<V3t>,
  radii: ReadonlyArray<number>,
  segs: number,
  colAt: (t: number, a: number) => Rgb3,
  opts: { flute?: (a: number, t: number) => number; uvPerTile?: number; capEnd?: boolean } = {},
): void {
  const n = pts.length;
  if (n < 2) return;
  const T: V3t[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const c = pts[Math.min(n - 1, i + 1)]!;
    T.push(vnorm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
  }
  let N: V3t = vnorm(vcross(T[0]!, Math.abs(T[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const uvk = opts.uvPerTile ?? 2.4;
  const circ = Math.max(radii[0]! * Math.PI * 2, 0.05);
  const uWraps = Math.max(1, Math.round(circ * uvk));
  let arc = 0;
  const rings: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const p = pts[i - 1]!;
      const q = pts[i]!;
      arc += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    }
    const t = n > 1 ? i / (n - 1) : 0;
    const Ti = T[i]!;
    const dp = N[0] * Ti[0] + N[1] * Ti[1] + N[2] * Ti[2];
    N = vnorm([N[0] - Ti[0] * dp, N[1] - Ti[1] * dp, N[2] - Ti[2] * dp]);
    const B = vcross(Ti, N);
    // Taper slope tilts normals toward the tip
    const dr =
      (radii[Math.min(n - 1, i + 1)]! - radii[Math.max(0, i - 1)]!) /
      Math.max(1e-4, 2 * (radii[0]! + 0.02));
    const row: number[] = [];
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const radial: V3t = [N[0] * ca + B[0] * sa, N[1] * ca + B[1] * sa, N[2] * ca + B[2] * sa];
      const f = opts.flute ? opts.flute(a, t) : 1;
      const r = radii[i]! * f;
      const p = vadd(pts[i]!, radial, r);
      const nn = vnorm([radial[0] - Ti[0] * dr, radial[1] - Ti[1] * dr, radial[2] - Ti[2] * dr]);
      row.push(
        b.addVert(
          p[0],
          p[1],
          p[2],
          nn[0],
          nn[1],
          nn[2],
          (j / segs) * uWraps,
          arc * uvk,
          colAt(t, a),
          PovMaterial.WoodTrack,
        ),
      );
    }
    rings.push(row);
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < segs; j++)
      b.addQuad(rings[i]![j]!, rings[i]![j + 1]!, rings[i + 1]![j + 1]!, rings[i + 1]![j]!);
  }
  if (opts.capEnd !== false) {
    const last = pts[n - 1]!;
    const tip = b.addVert(
      last[0],
      last[1],
      last[2],
      T[n - 1]![0],
      T[n - 1]![1],
      T[n - 1]![2],
      0.5,
      arc * uvk,
      colAt(1, 0),
      PovMaterial.WoodTrack,
    );
    const lr = rings[n - 1]!;
    for (let j = 0; j < segs; j++) b.addTri(lr[j]!, lr[j + 1]!, tip);
  }
}

/** Grows a limb from `start` along `dir`: curved by `bend` toward `pull`, with wander noise. */
function growLimb(
  rng: () => number,
  start: V3t,
  dir: V3t,
  length: number,
  r0: number,
  r1: number,
  steps: number,
  pull: V3t,
  bend: number,
  wander: number,
  depth: number,
): Limb {
  const pts: V3t[] = [start];
  const radii: number[] = [r0];
  let d = vnorm(dir);
  let p = start;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    d = vnorm([
      d[0] + (pull[0] * bend) / steps + (rng() - 0.5) * wander,
      d[1] + (pull[1] * bend) / steps + (rng() - 0.5) * wander * 0.6,
      d[2] + (pull[2] * bend) / steps + (rng() - 0.5) * wander,
    ]);
    p = vadd(p, d, length / steps);
    pts.push(p);
    radii.push(r0 + (r1 - r0) * Math.pow(t, 0.8));
  }
  return { pts, radii, depth };
}

/** Point and tangent at fraction `t` along a limb polyline. */
function limbAt(l: Limb, t: number): { p: V3t; d: V3t; r: number } {
  const n = l.pts.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const a = l.pts[i]!;
  const c = l.pts[i + 1]!;
  return {
    p: [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u],
    d: vnorm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]),
    r: l.radii[i]! + (l.radii[i + 1]! - l.radii[i]!) * u,
  };
}

/** A direction leaving `axis` at `angle` from it, rotated by `azimuth` around it. */
function branchDir(axis: V3t, angle: number, azimuth: number): V3t {
  const ref: V3t = Math.abs(axis[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const side = vnorm(vcross(axis, ref));
  const tilted = vrot(axis, side, angle);
  return vnorm(vrot(tilted, axis, azimuth));
}

/** Leaf cluster of curved cards around a twig tip, oriented outward from the crown. */
function leafCluster(
  leaves: IndexedBuilder,
  rng: () => number,
  tip: V3t,
  twigDir: V3t,
  count: number,
  size: number,
  kind: FoliageCardKind,
  crownCenter: V3t,
  crownRadius: number,
  deep: Rgb3,
  mid: Rgb3,
  sun: Rgb3,
  lod: 0 | 1,
  flatness = 0,
): void {
  const out = vnorm([
    tip[0] - crownCenter[0],
    (tip[1] - crownCenter[1]) * 0.7 + 0.25,
    tip[2] - crownCenter[2],
  ]);
  for (let k = 0; k < count; k++) {
    // Cards fan around the twig, biased outward; `flatness` lays them into horizontal sprays
    const yaw =
      Math.atan2(out[2] + twigDir[2] * 0.6, out[0] + twigDir[0] * 0.6) + (rng() - 0.5) * 2.2;
    const tilt = (rng() - 0.35) * 1.1 * (1 - flatness) + flatness * (1.25 + (rng() - 0.5) * 0.3);
    const basis = cardBasis(
      yaw,
      tilt,
      rng() * Math.PI * 2 * (1 - flatness) + (rng() - 0.5) * 0.5 * flatness,
    );
    const off = size * (0.18 + rng() * 0.32);
    const c: V3t = [
      tip[0] + basis.fwd[0] * off * 0.4 + twigDir[0] * off * 0.5 + (rng() - 0.5) * size * 0.3,
      tip[1] + basis.fwd[1] * off * 0.3 + twigDir[1] * off * 0.4 + (rng() - 0.5) * size * 0.22,
      tip[2] + basis.fwd[2] * off * 0.4 + twigDir[2] * off * 0.5 + (rng() - 0.5) * size * 0.3,
    ];
    const s = size * (0.78 + rng() * 0.4);
    leaves.addCurvedLeafCard({
      cx: c[0],
      cy: c[1],
      cz: c[2],
      right: basis.right,
      up: basis.up,
      fwd: basis.fwd,
      width: s * 1.08,
      height: s,
      arch: s * 0.16,
      cup: s * 0.13,
      cardKind: kind,
      crownCenter,
      crownRadius,
      deepCol: deep,
      midCol: mid,
      sunCol: sun,
      cols: lod === 0 ? 2 : 1,
      rows: lod === 0 ? 2 : 1,
      flipU: rng() > 0.5,
    });
  }
}

/** Bark colour with baked occlusion: darker low on the bole, inside the crown and at forks. */
function barkShade(base: Rgb3, top: Rgb3, t: number, exposure: number): Rgb3 {
  const c = mixRgb(base, top, t);
  const k = 0.55 + 0.45 * clamp01(exposure);
  return [c[0] * k, c[1] * k, c[2] * k];
}

function buildPineTree(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x9e3779b1 + lod * 101);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();
  const H = 2.2;
  const greyBark: Rgb3 = [0.3, 0.26, 0.23];
  const orangeBark: Rgb3 = [0.62, 0.36, 0.2];
  const crownCenter: V3t = [0, 1.35, 0];
  const deep: Rgb3 = [0.06, 0.17, 0.09];
  const mid: Rgb3 = [0.13, 0.3, 0.15];
  const sun: Rgb3 = [0.29, 0.47, 0.21];

  // Bole: straight with a slight sweep, root flare at the base
  const trunk = growLimb(
    rng,
    [0, -0.1, 0],
    [0.02, 1, 0.01],
    H + 0.1,
    0.105,
    0.012,
    lod === 0 ? 14 : 7,
    [0, 1, 0],
    0.2,
    0.025,
    0,
  );
  barkTube(
    opaque,
    trunk.pts,
    trunk.radii.map((r, i) => (i === 0 ? r * 1.35 : r)),
    lod === 0 ? 14 : 8,
    (t, a) =>
      barkShade(greyBark, orangeBark, Math.pow(t, 0.7), 0.9 - 0.25 * Math.sin(a * 3 + t * 9)),
    {
      flute: (a, t) => 1 + (t < 0.08 ? 0.18 * Math.max(0, Math.cos(a * 4)) * (1 - t / 0.08) : 0),
      uvPerTile: 2.6,
    },
  );

  // Whorls: annual rings of 4–5 branches, the lowest ones dead stubs
  const whorls = lod === 0 ? 9 : 4;
  for (let w = 0; w < whorls; w++) {
    const h = w / (whorls - 1);
    const y = 0.42 + h * 1.62;
    const dead = h < 0.12;
    const count = dead ? 3 : 4 + (rng() > 0.5 ? 1 : 0);
    const phase = w * 2.4 + rng();
    const len = dead
      ? 0.1 + rng() * 0.05
      : (0.66 * Math.pow(1 - h, 1.05) + 0.1) * (0.88 + rng() * 0.24);
    for (let k = 0; k < count; k++) {
      const az = phase + (k / count) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const dir: V3t = vnorm([Math.cos(az), 0.18 + h * 0.5 + (rng() - 0.5) * 0.12, Math.sin(az)]);
      const tr = limbAt(trunk, (y + 0.1) / (H + 0.1));
      const r0 = Math.max(0.008, tr.r * (dead ? 0.22 : 0.42));
      const limb = growLimb(
        rng,
        tr.p,
        dir,
        len,
        r0,
        r0 * 0.25,
        dead ? 2 : lod === 0 ? 4 : 2,
        [0, dead ? -1 : 1, 0],
        dead ? 0.3 : 0.35,
        0.12,
        1,
      );
      if (lod === 0) {
        barkTube(
          opaque,
          limb.pts,
          limb.radii,
          lod === 0 ? 5 : 3,
          (t) =>
            barkShade(greyBark, dead ? greyBark : orangeBark, t * 0.6 + h * 0.4, 0.55 + t * 0.4),
          {
            uvPerTile: 3,
          },
        );
      }
      if (dead) continue;
      // Laterals in the branch plane, needle tufts on every twig end
      const laterals = lod === 0 ? 2 : 1;
      const tips: Array<{ p: V3t; d: V3t }> = [{ p: limb.pts[limb.pts.length - 1]!, d: dir }];
      for (let j = 0; j < laterals; j++) {
        const at = limbAt(limb, 0.35 + (j / Math.max(1, laterals)) * 0.5);
        const ld = branchDir(
          at.d,
          0.75 + rng() * 0.3,
          (j % 2 === 0 ? 1 : -1) * Math.PI * 0.5 + (rng() - 0.5) * 0.6,
        );
        const lat = growLimb(
          rng,
          at.p,
          vnorm([ld[0], ld[1] * 0.4 + 0.12, ld[2]]),
          len * (0.32 + rng() * 0.15),
          at.r * 0.55,
          at.r * 0.2,
          2,
          [0, 1, 0],
          0.3,
          0.1,
          2,
        );
        if (lod === 0)
          barkTube(
            opaque,
            lat.pts,
            lat.radii,
            4,
            () => barkShade(orangeBark, orangeBark, 0.5, 0.7),
            { capEnd: true, uvPerTile: 3 },
          );
        tips.push({ p: lat.pts[lat.pts.length - 1]!, d: ld });
      }
      if (lod === 0 && h < 0.6) {
        const mid1 = limbAt(limb, 0.62);
        tips.push({ p: mid1.p, d: dir });
      }
      for (const tp of tips) {
        leafCluster(
          leaves,
          rng,
          tp.p,
          tp.d,
          lod === 0 ? 3 : 2,
          (0.22 + (1 - h) * 0.12) * (lod === 0 ? 1 : 1.35),
          FoliageCardKind.Pine,
          crownCenter,
          0.9,
          deep,
          mid,
          sun,
          lod,
          0.55,
        );
      }
    }
  }
  // Leader tuft
  leafCluster(
    leaves,
    rng,
    [trunk.pts[trunk.pts.length - 1]![0], H - 0.05, trunk.pts[trunk.pts.length - 1]![2]],
    [0, 1, 0],
    lod === 0 ? 4 : 2,
    0.28,
    FoliageCardKind.Pine,
    crownCenter,
    1.0,
    mid,
    sun,
    [0.46, 0.66, 0.26],
    lod,
    0,
  );
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

interface DeciduousSpec {
  seed: number;
  kind: FoliageCardKind;
  boleH: number;
  boleR: number;
  scaffolds: number;
  /** Scaffold angle from vertical (radians). */
  spread: number;
  limbLen: number;
  crownCenterY: number;
  crownR: number;
  barkLow: Rgb3;
  barkHigh: Rgb3;
  deep: Rgb3;
  mid: Rgb3;
  sun: Rgb3;
  /** Dark horizontal lenticel bands (birch). */
  bands?: boolean;
  /** Leaf card size and cards per cluster. */
  leafSize: number;
  leafCount: number;
}

function buildDeciduousTree(
  spec: DeciduousSpec,
  lod: 0 | 1,
): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(spec.seed + lod * 17);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();
  const crownCenter: V3t = [0, spec.crownCenterY, 0];
  const segsFor = (depth: number) =>
    lod === 0 ? ([14, 9, 6, 4][depth] ?? 4) : ([8, 5, 4, 3][depth] ?? 3);
  const colFor = (depth: number) => (t: number, a: number) => {
    let c = barkShade(
      spec.barkLow,
      spec.barkHigh,
      Math.min(1, depth * 0.3 + t * 0.3),
      0.6 + depth * 0.12 + 0.12 * Math.sin(a * 2 + t * 7),
    );
    if (spec.bands && depth <= 1) {
      const band = Math.sin(t * 60 + a * 0.5) > 0.86 ? 0.45 : 1;
      c = [c[0] * band, c[1] * band, c[2] * band];
    }
    return c;
  };

  const bole = growLimb(
    rng,
    [0, -0.1, 0],
    [0.03, 1, -0.02],
    spec.boleH + 0.1,
    spec.boleR,
    spec.boleR * 0.72,
    lod === 0 ? 6 : 3,
    [0, 1, 0],
    0.1,
    0.05,
    0,
  );
  barkTube(
    opaque,
    bole.pts,
    bole.radii.map((r, i) => (i === 0 ? r * 1.3 : r)),
    segsFor(0),
    colFor(0),
    {
      flute: (a, t) =>
        1 + (t < 0.3 ? 0.16 * Math.pow(Math.max(0, Math.cos(a * 5 + 0.7)), 2) * (1 - t / 0.3) : 0),
      capEnd: false,
      uvPerTile: 2.4,
    },
  );
  const top = bole.pts[bole.pts.length - 1]!;
  const tips: Array<{ p: V3t; d: V3t }> = [];
  const skeleton: Array<{ p: V3t; r: number }> = [];
  const grow = (start: V3t, dir: V3t, len: number, r0: number, depth: number) => {
    const limb = growLimb(
      rng,
      start,
      dir,
      len,
      r0,
      r0 * (depth >= 2 ? 0.35 : 0.62),
      lod === 0 ? 4 : 2,
      [0, 1, 0],
      depth === 1 ? 0.25 : 0.12,
      0.22,
      depth,
    );
    if (lod === 0 || depth <= 1) {
      barkTube(opaque, limb.pts, limb.radii, segsFor(depth), colFor(depth), { uvPerTile: 3 });
    }
    limb.pts.forEach((p, i) => skeleton.push({ p, r: limb.radii[i]! }));
    const end = limb.pts[limb.pts.length - 1]!;
    const maxDepth = lod === 0 ? 3 : 2;
    if (depth >= maxDepth) {
      tips.push({ p: end, d: dir });
      return;
    }
    // Fork: two (sometimes three) children at the end, one lateral partway along
    const kids = rng() > 0.7 ? 3 : 2;
    const rChild = (limb.radii[limb.radii.length - 1]! / Math.sqrt(kids)) * 1.05;
    const enddir = limbAt(limb, 0.99).d;
    for (let k = 0; k < kids; k++) {
      const d = branchDir(enddir, 0.38 + rng() * 0.3, (k / kids) * Math.PI * 2 + rng() * 1.2);
      grow(end, vnorm([d[0], d[1] + 0.12, d[2]]), len * (0.62 + rng() * 0.12), rChild, depth + 1);
    }
    if (depth <= 1) {
      const at = limbAt(limb, 0.45 + rng() * 0.2);
      const d = branchDir(at.d, 0.7 + rng() * 0.3, rng() * Math.PI * 2);
      grow(at.p, d, len * 0.5, at.r * 0.5, depth + 2);
    }
  };
  for (let k = 0; k < spec.scaffolds; k++) {
    const az = k * 2.39996 + rng() * 0.4;
    const d = vnorm([
      Math.sin(spec.spread) * Math.cos(az),
      Math.cos(spec.spread),
      Math.sin(spec.spread) * Math.sin(az),
    ]);
    const at = limbAt(bole, 0.72 + rng() * 0.26);
    grow(
      at.p,
      d,
      spec.limbLen * (0.85 + rng() * 0.3),
      ((spec.boleR * 0.72) / Math.sqrt(spec.scaffolds)) * 1.25,
      1,
    );
  }
  // Central leader continuing the bole
  grow(top, [0.05, 1, 0.02], spec.limbLen * 0.8, spec.boleR * 0.42, 1);

  // Crown shell: wherever the grown skeleton leaves a gap in the crown's silhouette, a twig
  // grows from the nearest branch out to the shell so the outline stays full and rounded
  const shellPts = lod === 0 ? 30 : 6;
  for (let k = 0; k < shellPts; k++) {
    const t = (k + 0.5) / shellPts;
    const phi = Math.acos(1 - 1.7 * t);
    const th = k * 2.39996;
    const sp: V3t = [
      Math.sin(phi) * Math.cos(th) * spec.crownR * 0.92,
      spec.crownCenterY + Math.cos(phi) * spec.crownR * 0.72,
      Math.sin(phi) * Math.sin(th) * spec.crownR * 0.92,
    ];
    let nearTip = Infinity;
    for (const tp of tips) {
      nearTip = Math.min(nearTip, Math.hypot(tp.p[0] - sp[0], tp.p[1] - sp[1], tp.p[2] - sp[2]));
    }
    if (nearTip < spec.crownR * 0.3) continue;
    let best = skeleton[0]!;
    let bd = Infinity;
    for (const n of skeleton) {
      if (n.r > spec.boleR * 0.5) continue;
      const d = Math.hypot(n.p[0] - sp[0], n.p[1] - sp[1], n.p[2] - sp[2]);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    const dir = vnorm([sp[0] - best.p[0], sp[1] - best.p[1], sp[2] - best.p[2]]);
    const twig = growLimb(
      rng,
      best.p,
      dir,
      bd,
      Math.min(best.r * 0.7, 0.014),
      0.004,
      2,
      [0, 1, 0],
      0.1,
      0.15,
      3,
    );
    if (lod === 0) barkTube(opaque, twig.pts, twig.radii, 4, colFor(3), { uvPerTile: 3 });
    tips.push({ p: twig.pts[twig.pts.length - 1]!, d: dir });
  }

  // Layered leaf clusters: every tip plus a fill layer pulled toward the crown shell
  for (const tp of tips) {
    leafCluster(
      leaves,
      rng,
      tp.p,
      tp.d,
      lod === 0 ? spec.leafCount : Math.ceil(spec.leafCount * 0.4),
      spec.leafSize * (lod === 0 ? 1 : 1.45),
      spec.kind,
      crownCenter,
      spec.crownR,
      spec.deep,
      spec.mid,
      spec.sun,
      lod,
    );
  }
  if (lod === 0) {
    for (const tp of tips) {
      if (rng() > 0.85) continue;
      const toC = vnorm([
        crownCenter[0] - tp.p[0],
        crownCenter[1] - tp.p[1],
        crownCenter[2] - tp.p[2],
      ]);
      const inner = vadd(tp.p, toC, spec.crownR * 0.28);
      leafCluster(
        leaves,
        rng,
        inner,
        tp.d,
        4,
        spec.leafSize * 0.95,
        spec.kind,
        crownCenter,
        spec.crownR,
        spec.deep,
        spec.mid,
        spec.sun,
        lod,
      );
    }
  }
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

function buildGiantRedwood(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0x5e9a01d + lod * 61);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();
  const H = 4.25;
  const barkLow: Rgb3 = [0.4, 0.17, 0.09];
  const barkHigh: Rgb3 = [0.62, 0.29, 0.16];
  const deep: Rgb3 = [0.07, 0.2, 0.1];
  const mid: Rgb3 = [0.16, 0.38, 0.17];
  const sun: Rgb3 = [0.33, 0.56, 0.22];

  const trunk = growLimb(
    rng,
    [0, -0.16, 0],
    [0.01, 1, 0.0],
    H + 0.16,
    0.36,
    0.02,
    lod === 0 ? 22 : 10,
    [0, 1, 0],
    0.05,
    0.012,
    0,
  );
  // Pipe-like taper: stays thick, narrows in the crown; buttresses and deep fluting low down
  const radii = trunk.radii.map((_, i) => {
    const t = i / (trunk.radii.length - 1);
    return 0.36 * Math.pow(1 - t, 0.75) + 0.02 + (t < 0.06 ? 0.14 * (1 - t / 0.06) : 0);
  });
  const ridges = 13;
  barkTube(
    opaque,
    trunk.pts,
    radii,
    lod === 0 ? 40 : 10,
    (t, a) =>
      barkShade(
        barkLow,
        barkHigh,
        Math.pow(t, 0.6),
        0.75 + 0.25 * Math.cos(a * ridges + Math.sin(t * 20) * 0.8),
      ),
    {
      flute: (a, t) => {
        const fl =
          lod === 0
            ? 0.075 * (1 - t * 0.6) * Math.cos(a * ridges + Math.sin(t * 20 + a * 3) * 0.8)
            : 0;
        const buttress =
          t < 0.1
            ? 0.32 * Math.pow(Math.max(0, Math.cos(a * 4 + 0.4)), 3) * Math.pow(1 - t / 0.1, 1.5)
            : 0;
        return 1 + fl + buttress;
      },
      uvPerTile: 1.5,
    },
  );

  // Discrete branch tiers (whorls) from ~35% height up: each tier is a ring of short limbs that
  // droop and turn up at the tips, carrying flat layered needle shelves on their outer half. Each
  // shelf shades around its own tier centre (lit top, dark underside) and the tiers are separated
  // by open gaps where trunk and limbs show, so the crown reads as stacked layers, not a cone.
  const tiers = lod === 0 ? 8 : 6;
  const tierBase = 1.38;
  const tierTop = H - 0.4;
  for (let tIdx = 0; tIdx < tiers; tIdx++) {
    const h = tIdx / (tiers - 1);
    const y = tierBase + h * (tierTop - tierBase) + (rng() - 0.5) * 0.06;
    const t = (y + 0.16) / (H + 0.16);
    const at = limbAt(trunk, t);
    const trunkR = 0.36 * Math.pow(1 - t, 0.75) + 0.02;
    // Sequoia silhouette: broad, slightly rounded lower-middle crown narrowing to a domed top
    const reach = (0.42 + 0.72 * Math.sin(Math.pow(1 - h, 0.8) * Math.PI * 0.6 + 0.2)) * 1.0;
    const limbsInTier =
      lod === 0 ? Math.max(6, Math.round(10 - h * 4)) : Math.max(4, Math.round(6 - h * 2));
    const phase = tIdx * 1.7 + rng() * 0.4;
    const tierCenter: V3t = [at.p[0], y + 0.05, at.p[2]];
    const tierDeep: Rgb3 = mixRgb(deep, [0.04, 0.12, 0.06], 0.35);
    for (let k = 0; k < limbsInTier; k++) {
      const az = phase + (k / limbsInTier) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const len = reach * (0.82 + rng() * 0.28);
      const dir: V3t = vnorm([Math.cos(az), -0.32 + h * 0.18, Math.sin(az)]);
      const limb = growLimb(
        rng,
        vadd(at.p, dir, trunkR * 0.75),
        dir,
        len,
        0.042 * (1 - h * 0.55) + 0.01,
        0.007,
        lod === 0 ? 5 : 3,
        [0, 1, 0],
        0.62,
        0.06,
        1,
      );
      barkTube(
        opaque,
        limb.pts,
        limb.radii,
        lod === 0 ? 6 : 4,
        (tt) => barkShade(barkLow, barkHigh, 0.45 + tt * 0.3, 0.45 + tt * 0.35),
        { uvPerTile: 3 },
      );
      // Flat needle shelves along the outer half of the limb, laid nearly horizontal
      const pads = lod === 0 ? 3 : 2;
      for (let p = 0; p < pads; p++) {
        const pt = limbAt(limb, 0.45 + (p / pads) * 0.55);
        const outward = vnorm([pt.d[0], 0, pt.d[2]]);
        // Sprays droop outward like a skirt, so from the side each tier reads as a full band
        const slope = -0.42 + p * 0.1 + (rng() - 0.5) * 0.12;
        const cs = Math.cos(slope);
        const ss = Math.sin(slope);
        const sz = len * (lod === 0 ? 0.82 : 1.0) * (1 - p * 0.1);
        leaves.addCurvedLeafCard({
          cx: pt.p[0],
          cy: pt.p[1] + 0.02,
          cz: pt.p[2],
          right: [-outward[2], 0, outward[0]],
          up: [outward[0] * cs, ss, outward[2] * cs],
          fwd: [-outward[0] * ss, cs, -outward[2] * ss],
          width: sz * 1.05,
          height: sz,
          arch: sz * 0.22,
          cup: sz * 0.12,
          cardKind: FoliageCardKind.Pine,
          crownCenter: tierCenter,
          crownRadius: reach * 0.9,
          deepCol: tierDeep,
          midCol: mid,
          sunCol: sun,
          cols: lod === 0 ? 3 : 2,
          rows: lod === 0 ? 2 : 1,
          flipU: ((k + p) & 1) === 0,
        });
      }
    }
  }
  // Rounded crown top
  leafCluster(
    leaves,
    rng,
    [0, H - 0.12, 0],
    [0, 1, 0],
    lod === 0 ? 6 : 3,
    0.32,
    FoliageCardKind.Pine,
    [0, H - 0.3, 0],
    0.5,
    mid,
    sun,
    [0.42, 0.62, 0.26],
    lod,
    0.25,
  );
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}

function buildCoconutPalm(lod: 0 | 1): { opaque: IndexedInstMesh; leaves: IndexedInstMesh } {
  const rng = makeRng(0xc0c0a1 + lod * 53);
  const opaque = new IndexedBuilder();
  const leaves = new IndexedBuilder();
  const trunkGrey: Rgb3 = [0.62, 0.57, 0.49];
  const trunkTop: Rgb3 = [0.68, 0.62, 0.5];
  const scar: Rgb3 = [0.33, 0.29, 0.24];

  // Leaning, gently S-curved trunk, swollen bole at the base
  const steps = lod === 0 ? 26 : 10;
  const pts: V3t[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([
      Math.sin(t * Math.PI * 0.85) * 0.26 + t * 0.06,
      -0.1 + t * 2.1,
      (1 - Math.cos(t * Math.PI * 0.6)) * 0.09,
    ]);
    radii.push(0.072 - t * 0.022 + (t < 0.08 ? 0.05 * (1 - t / 0.08) : 0));
  }
  const rings = 34;
  barkTube(
    opaque,
    pts,
    radii,
    lod === 0 ? 16 : 8,
    (t, a) => {
      const ring = lod === 0 ? Math.pow(Math.abs(Math.sin(t * rings * Math.PI)), 6) : 0;
      const c = mixRgb(mixRgb(trunkGrey, trunkTop, t), scar, (1 - ring) * 0.55);
      const k = 0.8 + 0.2 * Math.cos(a + 0.6);
      return [c[0] * k, c[1] * k, c[2] * k];
    },
    {
      flute: (_a, t) =>
        lod === 0 ? 1 + 0.06 * Math.pow(Math.abs(Math.sin(t * rings * Math.PI)), 6) : 1,
      uvPerTile: 2.2,
      capEnd: false,
    },
  );
  const top = pts[steps]!;

  // Frond boots (old leaf bases) and coconuts under the crown
  const bootCount = lod === 0 ? 10 : 5;
  for (let k = 0; k < bootCount; k++) {
    const az = (k / bootCount) * Math.PI * 2 + rng() * 0.3;
    const d: V3t = vnorm([Math.cos(az), 0.9, Math.sin(az)]);
    const b = growLimb(
      rng,
      vadd(top, [0, -0.06, 0]),
      d,
      0.12,
      0.028,
      0.012,
      2,
      [0, -1, 0],
      0.2,
      0.05,
      1,
    );
    barkTube(opaque, b.pts, b.radii, lod === 0 ? 6 : 4, () => [0.46, 0.36, 0.22], { uvPerTile: 3 });
  }
  if (lod === 0) {
    for (let k = 0; k < 5; k++) {
      const az = (k / 5) * Math.PI * 2 + 0.4;
      const c: V3t = [
        top[0] + Math.cos(az) * 0.055,
        top[1] - 0.05 - (k % 2) * 0.03,
        top[2] + Math.sin(az) * 0.055,
      ];
      opaque.addLathe(
        [
          { y: -0.04, r: 0.0001, col: [0.36, 0.42, 0.14] },
          { y: -0.032, r: 0.024, col: [0.4, 0.46, 0.16] },
          { y: 0, r: 0.04, col: [0.46, 0.5, 0.18] },
          { y: 0.032, r: 0.024, col: [0.4, 0.44, 0.16] },
          { y: 0.04, r: 0.0001, col: [0.32, 0.36, 0.12] },
        ] as Array<{ y: number; r: number; col: Rgb3 }>,
        10,
        PovMaterial.Paint,
      );
      // addLathe builds at the origin: shift the just-built vertices to the cluster point
      opaque.translateLastVerts(5 * 11, c[0], c[1], c[2]);
    }
  }

  // Pinnate fronds: arched rachis with two rows of drooping leaflets
  const fronds = lod === 0 ? 16 : 9;
  for (let f = 0; f < fronds; f++) {
    const upper = f % 2 === 1;
    const az = (f / fronds) * Math.PI * 2 + (upper ? 0.2 : 0) + (rng() - 0.5) * 0.2;
    const len = (upper ? 1.0 : 1.2) + rng() * 0.2;
    const lift = upper ? 0.55 : 0.3;
    const droop = upper ? 0.5 : 0.85;
    const out: V3t = [Math.cos(az), 0, Math.sin(az)];
    const side: V3t = [-Math.sin(az), 0, Math.cos(az)];
    const rs = lod === 0 ? 12 : 6;
    const rachis: V3t[] = [];
    const rr: number[] = [];
    for (let i = 0; i <= rs; i++) {
      const t = i / rs;
      rachis.push([
        top[0] + out[0] * t * len,
        top[1] + Math.sin(t * Math.PI * 0.7) * lift - t * t * droop,
        top[2] + out[2] * t * len,
      ]);
      rr.push(0.013 * (1 - t) + 0.002);
    }
    if (lod === 0) {
      barkTube(opaque, rachis, rr, 5, (t) => mixRgb([0.5, 0.52, 0.22], [0.42, 0.5, 0.2], t), {
        uvPerTile: 3,
      });
    }
    const pairs = lod === 0 ? 26 : 0;
    const green: Rgb3 = [0.26, 0.46, 0.13];
    const greenSun: Rgb3 = [0.48, 0.66, 0.2];
    const greenDeep: Rgb3 = [0.14, 0.3, 0.09];
    for (let i = 0; i < pairs; i++) {
      const t = 0.12 + (i / pairs) * 0.86;
      const fi = Math.min(rs - 1, Math.floor(t * rs));
      const u = t * rs - fi;
      const a = rachis[fi]!;
      const c = rachis[fi + 1]!;
      const base: V3t = [
        a[0] + (c[0] - a[0]) * u,
        a[1] + (c[1] - a[1]) * u,
        a[2] + (c[2] - a[2]) * u,
      ];
      const along = vnorm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      const lLen = 0.36 * Math.sin(Math.pow(t, 0.7) * Math.PI * 0.95 + 0.08) + 0.05;
      for (const s of [-1, 1] as const) {
        // Leaflet ribbon: leaves the rachis forward and sideways, droops under its weight
        const dir = vnorm([
          side[0] * s * 0.86 + along[0] * 0.5,
          -0.18 - t * 0.2,
          side[2] * s * 0.86 + along[2] * 0.5,
        ]);
        // Wide enough that neighbouring leaflets overlap into a solid frond blade at ride distance
        const w = 0.034 * (1 - t * 0.35);
        const segsL = 3;
        let prevL = -1;
        let prevR = -1;
        for (let k = 0; k <= segsL; k++) {
          const tt = k / segsL;
          const p: V3t = [
            base[0] + dir[0] * lLen * tt,
            base[1] + dir[1] * lLen * tt - tt * tt * lLen * 0.35,
            base[2] + dir[2] * lLen * tt,
          ];
          const ww = w * Math.sin(Math.min(1, tt * 1.6 + 0.15) * Math.PI * 0.9);
          const perp = vnorm(vcross(dir, [0, 1, 0]));
          const n = vnorm(vcross(perp, dir));
          const col = mixRgb(greenDeep, mixRgb(green, greenSun, t), 0.45 + tt * 0.55);
          const l = opaque.addVert(
            p[0] - perp[0] * ww,
            p[1] - perp[1] * ww + ww * 0.25,
            p[2] - perp[2] * ww,
            n[0],
            n[1],
            n[2],
            0,
            tt,
            col,
            PovMaterial.Foliage,
          );
          const r = opaque.addVert(
            p[0] + perp[0] * ww,
            p[1] + perp[1] * ww + ww * 0.25,
            p[2] + perp[2] * ww,
            n[0],
            n[1],
            n[2],
            1,
            tt,
            col,
            PovMaterial.Foliage,
          );
          if (k > 0) opaque.addQuad(prevL, prevR, r, l);
          prevL = l;
          prevR = r;
        }
      }
    }
    if (lod === 1) {
      // Far LOD: the old card frond along the rachis
      const [u0, v0, u1, v1] = foliageCardUvRect(FoliageCardKind.Palm);
      let pl = -1;
      let pm = -1;
      let pr = -1;
      for (let i = 0; i <= rs; i++) {
        const t = i / rs;
        const p = rachis[i]!;
        const hw = 0.28 * Math.sin(Math.pow(t, 0.65) * Math.PI * 0.94 + 0.1) + 0.04;
        const col = mixRgb(greenDeep, greenSun, t);
        const vv = v1 + (v0 - v1) * t;
        const l = leaves.addVert(
          p[0] - side[0] * hw,
          p[1] - hw * 0.3,
          p[2] - side[2] * hw,
          0,
          1,
          0,
          u0,
          vv,
          col,
          PovMaterial.Foliage,
        );
        const m = leaves.addVert(
          p[0],
          p[1] + 0.01,
          p[2],
          0,
          1,
          0,
          (u0 + u1) * 0.5,
          vv,
          col,
          PovMaterial.Foliage,
        );
        const r = leaves.addVert(
          p[0] + side[0] * hw,
          p[1] - hw * 0.3,
          p[2] + side[2] * hw,
          0,
          1,
          0,
          u1,
          vv,
          col,
          PovMaterial.Foliage,
        );
        if (i > 0) {
          leaves.addQuad(pl, pm, m, l);
          leaves.addQuad(pm, pr, r, m);
        }
        pl = l;
        pm = m;
        pr = r;
      }
    }
  }
  return { opaque: opaque.finish(), leaves: leaves.finish() };
}
