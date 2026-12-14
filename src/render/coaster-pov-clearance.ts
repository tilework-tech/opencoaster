import type { PovTrackSpline, PovTrackStyle } from './coaster-pov-camera';

/**
 * Coaster Cam clearance envelope: the volume a train, its riders and its own running
 * rails sweep along every tracked ride, as a chain of oriented boxes in POV 3D space
 * (Y up, tile units). Supports, scaffolding and scenery query it so that nothing the
 * POV view draws pokes into track, trains or the rider's path.
 */

/** Cross-section of the swept volume in the car frame (right = ±halfWidth, up = [down, top]). */
export interface PovClearanceProfile {
  halfWidth: number;
  /** Lowest extent below the car centerline (negative = below). */
  down: number;
  /** Highest extent above the car centerline. */
  top: number;
}

/**
 * Per-style cross-sections. The hi-fi POV cars measure about ±0.21 wide and −0.06…+0.25 around
 * the centreline (suspended cars −0.16…+0.27, riders' feet hang lower); seated eyes are at 0.235.
 * The profiles add the rails, spine and crossties below and roughly 0.07–0.1 of headroom above.
 */
export function povClearanceProfile(style: PovTrackStyle, railRise: number): PovClearanceProfile {
  switch (style) {
    case 'suspended':
      return { halfWidth: 0.24, down: -0.26, top: Math.max(0.2, railRise + 0.12) };
    case 'road':
      return { halfWidth: 0.4, down: -0.06, top: 0.3 };
    case 'water':
    case 'trough':
      return { halfWidth: 0.33, down: -0.16, top: 0.36 };
    case 'transport':
      return { halfWidth: 0.26, down: -0.15, top: 0.4 };
    case 'junior':
      return { halfWidth: 0.21, down: -0.14, top: 0.34 };
    case 'wood':
      return { halfWidth: 0.23, down: -0.15, top: 0.37 };
    case 'single-rail':
    case 'steel':
    default:
      return { halfWidth: 0.22, down: -0.14, top: 0.37 };
  }
}

/**
 * Measured train-and-rider cross-section (hi-fi cars ±0.21 wide, −0.06…+0.25 up, seated
 * rider heads to ~0.29) plus 1 cm. Track structure of one ride is checked against this rather
 * than the wider safety envelope, because two layouts may legally pass closer than the margin.
 */
export const POV_TRAIN_PROFILE = (): PovClearanceProfile => ({
  halfWidth: 0.23,
  down: -0.08,
  top: 0.3,
});

/** Floats per envelope box: center(3) fwd(3) up(3) right(3) halfLen halfUp halfRight arc. */
const BOX_STRIDE = 16;
/** Longest span covered by one envelope box (tile units). */
const MAX_BOX_LEN = 0.25;
/** Extra length added to each box end so consecutive boxes overlap on curves. */
const BOX_END_PAD = 0.03;
const CELL = 1;

export interface PovClearanceIgnore {
  rideId: number;
  /** Arc-length window on `rideId` (inclusive) whose boxes are ignored. */
  arcLo: number;
  arcHi: number;
  /** Total length of that ride's loop, for wrap-around on closed circuits. */
  loopLength: number;
}

/** First envelope box an object hit, for diagnostics. */
export interface PovClearanceHit {
  rideId: number;
  arc: number;
}

export class PovClearanceField {
  private readonly boxes: Float32Array;
  private readonly rides: Int32Array;
  readonly count: number;
  private readonly grid = new Map<number, number[]>();
  private readonly loopLength = new Map<number, number>();
  private minY = Infinity;
  private maxY = -Infinity;

  private constructor(boxes: Float32Array, rides: Int32Array, count: number) {
    this.boxes = boxes;
    this.rides = rides;
    this.count = count;
  }

  static empty(): PovClearanceField {
    return new PovClearanceField(new Float32Array(0), new Int32Array(0), 0);
  }

  static fromSplines(
    splines: Iterable<PovTrackSpline>,
    profile: (style: PovTrackStyle, railRise: number) => PovClearanceProfile = povClearanceProfile,
  ): PovClearanceField {
    const out: number[] = [];
    const rides: number[] = [];
    const loops: Array<[number, number]> = [];
    for (const sp of splines) {
      if (sp.count < 2) continue;
      loops.push([sp.rideId, sp.closed ? sp.totalLength : 0]);
      const prof = profile(sp.style, sp.railRiseTiles);
      const halfUp = (prof.top - prof.down) * 0.5;
      const upMid = (prof.top + prof.down) * 0.5;
      for (let i = 0; i < sp.count - 1; i++) {
        const a = i * 3;
        const b = a + 3;
        const ax = sp.pos[a]!;
        const ay = sp.pos[a + 1]!;
        const az = sp.pos[a + 2]!;
        const dx = sp.pos[b]! - ax;
        const dy = sp.pos[b + 1]! - ay;
        const dz = sp.pos[b + 2]! - az;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-6) continue;
        const parts = Math.max(1, Math.ceil(len / MAX_BOX_LEN));
        const fx = dx / len;
        const fy = dy / len;
        const fz = dz / len;
        for (let k = 0; k < parts; k++) {
          const t = (k + 0.5) / parts;
          // Up: blend of the two sample ups, made orthogonal to the chord
          let ux = sp.up[a]! * (1 - t) + sp.up[b]! * t;
          let uy = sp.up[a + 1]! * (1 - t) + sp.up[b + 1]! * t;
          let uz = sp.up[a + 2]! * (1 - t) + sp.up[b + 2]! * t;
          const d = ux * fx + uy * fy + uz * fz;
          ux -= fx * d;
          uy -= fy * d;
          uz -= fz * d;
          let ul = Math.hypot(ux, uy, uz);
          if (ul < 1e-5) {
            ux = 0;
            uy = 1;
            uz = 0;
            ul = 1;
          }
          ux /= ul;
          uy /= ul;
          uz /= ul;
          // right = forward × up
          const rx = fy * uz - fz * uy;
          const ry = fz * ux - fx * uz;
          const rz = fx * uy - fy * ux;
          const cx = ax + dx * t + ux * upMid;
          const cy = ay + dy * t + uy * upMid;
          const cz = az + dz * t + uz * upMid;
          out.push(
            cx,
            cy,
            cz,
            fx,
            fy,
            fz,
            ux,
            uy,
            uz,
            rx,
            ry,
            rz,
            (len / parts) * 0.5 + BOX_END_PAD,
            halfUp,
            prof.halfWidth,
            sp.s[i]! + (sp.s[i + 1]! - sp.s[i]!) * t,
          );
          rides.push(sp.rideId);
        }
      }
    }
    const field = new PovClearanceField(
      Float32Array.from(out),
      Int32Array.from(rides),
      rides.length,
    );
    for (const [id, l] of loops) field.loopLength.set(id, l);
    field.index();
    return field;
  }

  private index(): void {
    const B = this.boxes;
    for (let i = 0; i < this.count; i++) {
      const o = i * BOX_STRIDE;
      const ex = this.extent(o, 0);
      const ey = this.extent(o, 1);
      const ez = this.extent(o, 2);
      const cx = B[o]!;
      const cy = B[o + 1]!;
      const cz = B[o + 2]!;
      this.minY = Math.min(this.minY, cy - ey);
      this.maxY = Math.max(this.maxY, cy + ey);
      const x0 = Math.floor((cx - ex) / CELL);
      const x1 = Math.floor((cx + ex) / CELL);
      const z0 = Math.floor((cz - ez) / CELL);
      const z1 = Math.floor((cz + ez) / CELL);
      for (let gz = z0; gz <= z1; gz++) {
        for (let gx = x0; gx <= x1; gx++) {
          const key = cellKey(gx, gz);
          let list = this.grid.get(key);
          if (!list) {
            list = [];
            this.grid.set(key, list);
          }
          list.push(i);
        }
      }
    }
  }

  /** World-axis half extent of box at float offset `o` along world axis `axis`. */
  private extent(o: number, axis: number): number {
    const B = this.boxes;
    return (
      Math.abs(B[o + 3 + axis]!) * B[o + 12]! +
      Math.abs(B[o + 6 + axis]!) * B[o + 13]! +
      Math.abs(B[o + 9 + axis]!) * B[o + 14]!
    );
  }

  /** Ride id and arc of box `i`. */
  boxInfo(i: number): PovClearanceHit {
    return { rideId: this.rides[i]!, arc: this.boxes[i * BOX_STRIDE + 15]! };
  }

  private ignored(i: number, ignore: PovClearanceIgnore | null | undefined): boolean {
    if (!ignore || this.rides[i] !== ignore.rideId) return false;
    const arc = this.boxes[i * BOX_STRIDE + 15]!;
    if (arc >= ignore.arcLo && arc <= ignore.arcHi) return true;
    const loop = ignore.loopLength;
    if (loop > 0) {
      if (arc + loop >= ignore.arcLo && arc + loop <= ignore.arcHi) return true;
      if (arc - loop >= ignore.arcLo && arc - loop <= ignore.arcHi) return true;
    }
    return false;
  }

  /** Loop length used for arc wrap-around on a closed circuit (0 when open). */
  rideLoopLength(rideId: number): number {
    return this.loopLength.get(rideId) ?? 0;
  }

  /**
   * Calls `visit` for each envelope box whose cell overlaps the world AABB; stops early
   * when `visit` returns true. Each box is visited at most once per call.
   */
  private forEachCandidate(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    visit: (i: number) => boolean,
  ): boolean {
    if (this.count === 0 || maxY < this.minY || minY > this.maxY) return false;
    const x0 = Math.floor(minX / CELL);
    const x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL);
    const z1 = Math.floor(maxZ / CELL);
    const single = x0 === x1 && z0 === z1;
    const seen = single ? null : new Set<number>();
    const B = this.boxes;
    for (let gz = z0; gz <= z1; gz++) {
      for (let gx = x0; gx <= x1; gx++) {
        const list = this.grid.get(cellKey(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (seen) {
            if (seen.has(i)) continue;
            seen.add(i);
          }
          const o = i * BOX_STRIDE;
          const ey = this.extent(o, 1);
          const cy = B[o + 1]!;
          if (cy + ey < minY || cy - ey > maxY) continue;
          const ex = this.extent(o, 0);
          const cx = B[o]!;
          if (cx + ex < minX || cx - ex > maxX) continue;
          const ez = this.extent(o, 2);
          const cz = B[o + 2]!;
          if (cz + ez < minZ || cz - ez > maxZ) continue;
          if (visit(i)) return true;
        }
      }
    }
    return false;
  }

  /** True when a world AABB may touch the envelope (broad phase only). */
  aabbMayHit(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    ignore?: PovClearanceIgnore | null,
  ): boolean {
    return this.forEachCandidate(
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      (i) => !this.ignored(i, ignore),
    );
  }

  /** Index of an envelope box the axis-aligned box intersects, or -1. */
  aabbHit(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    ignore?: PovClearanceIgnore | null,
  ): number {
    let hit = -1;
    const hx = (maxX - minX) * 0.5;
    const hy = (maxY - minY) * 0.5;
    const hz = (maxZ - minZ) * 0.5;
    const px = (maxX + minX) * 0.5;
    const py = (maxY + minY) * 0.5;
    const pz = (maxZ + minZ) * 0.5;
    this.forEachCandidate(minX, minY, minZ, maxX, maxY, maxZ, (i) => {
      if (this.ignored(i, ignore)) return false;
      if (obbVsAabb(this.boxes, i * BOX_STRIDE, px, py, pz, hx, hy, hz)) {
        hit = i;
        return true;
      }
      return false;
    });
    return hit;
  }

  /** Index of an envelope box the triangle intersects, or -1. */
  triangleHit(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    ignore?: PovClearanceIgnore | null,
  ): number {
    let hit = -1;
    this.forEachCandidate(
      Math.min(ax, bx, cx),
      Math.min(ay, by, cy),
      Math.min(az, bz, cz),
      Math.max(ax, bx, cx),
      Math.max(ay, by, cy),
      Math.max(az, bz, cz),
      (i) => {
        if (this.ignored(i, ignore)) return false;
        if (triVsObb(this.boxes, i * BOX_STRIDE, ax, ay, az, bx, by, bz, cx, cy, cz)) {
          hit = i;
          return true;
        }
        return false;
      },
    );
    return hit;
  }

  /**
   * Index of an envelope box any triangle in an interleaved, non-indexed triangle list
   * intersects (`[firstVertex, endVertex)`, positions at float offset 0 of each vertex), or -1.
   */
  meshHit(
    verts: ArrayLike<number>,
    stride: number,
    firstVertex: number,
    endVertex: number,
    ignore?: PovClearanceIgnore | null,
  ): number {
    if (this.count === 0 || endVertex <= firstVertex) return -1;
    // Broad phase on the whole range first
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let v = firstVertex; v < endVertex; v++) {
      const o = v * stride;
      const x = verts[o]!;
      const y = verts[o + 1]!;
      const z = verts[o + 2]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (!this.aabbMayHit(minX, minY, minZ, maxX, maxY, maxZ, ignore)) return -1;
    for (let v = firstVertex; v + 2 < endVertex; v += 3) {
      const a = v * stride;
      const b = a + stride;
      const c = b + stride;
      const hit = this.triangleHit(
        verts[a]!,
        verts[a + 1]!,
        verts[a + 2]!,
        verts[b]!,
        verts[b + 1]!,
        verts[b + 2]!,
        verts[c]!,
        verts[c + 1]!,
        verts[c + 2]!,
        ignore,
      );
      if (hit >= 0) return hit;
    }
    return -1;
  }

  /**
   * True when a vertical round column (centre `x, z`, radius `r`) spanning `[y0, y1]` stays
   * clear of the envelope, apart from boxes in `ignore` (the column's own attachment).
   */
  columnClear(
    x: number,
    z: number,
    r: number,
    y0: number,
    y1: number,
    ignore?: PovClearanceIgnore | null,
  ): boolean {
    if (y1 <= y0) return true;
    return this.aabbHit(x - r, y0, z - r, x + r, y1, z + r, ignore) < 0;
  }
}

function cellKey(gx: number, gz: number): number {
  return (gx + 4096) * 8192 + (gz + 4096);
}

/** SAT test between the envelope box at float offset `o` and a world AABB. */
function obbVsAabb(
  B: Float32Array,
  o: number,
  px: number,
  py: number,
  pz: number,
  hx: number,
  hy: number,
  hz: number,
): boolean {
  // Express the AABB in the OBB frame and test the 15 separating axes.
  const tx = px - B[o]!;
  const ty = py - B[o + 1]!;
  const tz = pz - B[o + 2]!;
  const ax = [B[o + 3]!, B[o + 4]!, B[o + 5]!];
  const ay = [B[o + 6]!, B[o + 7]!, B[o + 8]!];
  const az = [B[o + 9]!, B[o + 10]!, B[o + 11]!];
  const A = [ax, ay, az];
  const ea = [B[o + 12]!, B[o + 13]!, B[o + 14]!];
  const eb = [hx, hy, hz];
  const t = [tx, ty, tz];
  // |A_i · world_j| (+ epsilon against near-parallel axes)
  const AbsR = A.map((row) => row.map((v) => Math.abs(v) + 1e-6));
  // OBB axes
  for (let i = 0; i < 3; i++) {
    const ti = t[0]! * A[i]![0]! + t[1]! * A[i]![1]! + t[2]! * A[i]![2]!;
    const rb = eb[0]! * AbsR[i]![0]! + eb[1]! * AbsR[i]![1]! + eb[2]! * AbsR[i]![2]!;
    if (Math.abs(ti) > ea[i]! + rb) return false;
  }
  // World axes
  for (let j = 0; j < 3; j++) {
    const ra = ea[0]! * AbsR[0]![j]! + ea[1]! * AbsR[1]![j]! + ea[2]! * AbsR[2]![j]!;
    if (Math.abs(t[j]!) > ra + eb[j]!) return false;
  }
  // Cross axes A_i × W_j
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      // axis L = A_i × e_j
      const ai = A[i]!;
      const L =
        j === 0 ? [0, ai[2]!, -ai[1]!] : j === 1 ? [-ai[2]!, 0, ai[0]!] : [ai[1]!, -ai[0]!, 0];
      const len = Math.hypot(L[0]!, L[1]!, L[2]!);
      if (len < 1e-6) continue;
      const tl = Math.abs(t[0]! * L[0]! + t[1]! * L[1]! + t[2]! * L[2]!);
      let ra = 0;
      for (let k = 0; k < 3; k++) {
        ra += ea[k]! * Math.abs(A[k]![0]! * L[0]! + A[k]![1]! * L[1]! + A[k]![2]! * L[2]!);
      }
      const rb = eb[0]! * Math.abs(L[0]!) + eb[1]! * Math.abs(L[1]!) + eb[2]! * Math.abs(L[2]!);
      if (tl > ra + rb) return false;
    }
  }
  return true;
}

/** Triangle vs oriented box SAT (13 axes), box at float offset `o`. */
function triVsObb(
  B: Float32Array,
  o: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): boolean {
  const ox = B[o]!;
  const oy = B[o + 1]!;
  const oz = B[o + 2]!;
  // Transform vertices into box frame (axes: fwd, up, right)
  const toLocal = (x: number, y: number, z: number, out: number[]): void => {
    const dx = x - ox;
    const dy = y - oy;
    const dz = z - oz;
    out[0] = dx * B[o + 3]! + dy * B[o + 4]! + dz * B[o + 5]!;
    out[1] = dx * B[o + 6]! + dy * B[o + 7]! + dz * B[o + 8]!;
    out[2] = dx * B[o + 9]! + dy * B[o + 10]! + dz * B[o + 11]!;
  };
  const v0 = TMP0;
  const v1 = TMP1;
  const v2 = TMP2;
  toLocal(ax, ay, az, v0);
  toLocal(bx, by, bz, v1);
  toLocal(cx, cy, cz, v2);
  const h0 = B[o + 12]!;
  const h1 = B[o + 13]!;
  const h2 = B[o + 14]!;
  // Box face axes
  if (Math.min(v0[0]!, v1[0]!, v2[0]!) > h0 || Math.max(v0[0]!, v1[0]!, v2[0]!) < -h0) return false;
  if (Math.min(v0[1]!, v1[1]!, v2[1]!) > h1 || Math.max(v0[1]!, v1[1]!, v2[1]!) < -h1) return false;
  if (Math.min(v0[2]!, v1[2]!, v2[2]!) > h2 || Math.max(v0[2]!, v1[2]!, v2[2]!) < -h2) return false;
  const e0x = v1[0]! - v0[0]!;
  const e0y = v1[1]! - v0[1]!;
  const e0z = v1[2]! - v0[2]!;
  const e1x = v2[0]! - v1[0]!;
  const e1y = v2[1]! - v1[1]!;
  const e1z = v2[2]! - v1[2]!;
  // Triangle normal
  const nx = e0y * e1z - e0z * e1y;
  const ny = e0z * e1x - e0x * e1z;
  const nz = e0x * e1y - e0y * e1x;
  const d = nx * v0[0]! + ny * v0[1]! + nz * v0[2]!;
  const rN = h0 * Math.abs(nx) + h1 * Math.abs(ny) + h2 * Math.abs(nz);
  if (Math.abs(d) > rN) return false;
  // Edge cross axes
  const e2x = v0[0]! - v2[0]!;
  const e2y = v0[1]! - v2[1]!;
  const e2z = v0[2]! - v2[2]!;
  const edges = EDGES;
  edges[0] = e0x;
  edges[1] = e0y;
  edges[2] = e0z;
  edges[3] = e1x;
  edges[4] = e1y;
  edges[5] = e1z;
  edges[6] = e2x;
  edges[7] = e2y;
  edges[8] = e2z;
  for (let e = 0; e < 3; e++) {
    const ex = edges[e * 3]!;
    const ey = edges[e * 3 + 1]!;
    const ez = edges[e * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      // L = unit_k × edge
      const lx = k === 0 ? 0 : k === 1 ? ez : -ey;
      const ly = k === 0 ? -ez : k === 1 ? 0 : ex;
      const lz = k === 0 ? ey : k === 1 ? -ex : 0;
      if (lx * lx + ly * ly + lz * lz < 1e-12) continue;
      const p0 = v0[0]! * lx + v0[1]! * ly + v0[2]! * lz;
      const p1 = v1[0]! * lx + v1[1]! * ly + v1[2]! * lz;
      const p2 = v2[0]! * lx + v2[1]! * ly + v2[2]! * lz;
      const r = h0 * Math.abs(lx) + h1 * Math.abs(ly) + h2 * Math.abs(lz);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return false;
    }
  }
  return true;
}

const TMP0: number[] = [0, 0, 0];
const TMP1: number[] = [0, 0, 0];
const TMP2: number[] = [0, 0, 0];
const EDGES: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];

/** One object the POV view would draw inside a coaster's clearance envelope. */
export interface PovClearanceConflict {
  /** Coarse kind: `support`, `scaffolding`, `ride`, `path-prop`, `scenery`, `tree`, ... */
  category: string;
  /** Ride whose envelope was hit and the arc length along it. */
  rideId: number;
  arc: number;
  /** Model or sprite key, when the builder knows it. */
  detail?: string;
  /** Centre of the conflicting object in POV space. */
  at?: readonly [number, number, number];
}

/** Collects clearance conflicts and how each was resolved. */
export interface PovClearanceReport {
  conflicts: PovClearanceConflict[];
  trimmed: Map<string, number>;
  dropped: Map<string, number>;
  /** Vertex and track-kit ranges of every support the track builder kept, for audits. */
  supportSpans?: PovSupportSpan[];
}

export interface PovSupportSpan {
  rideId: number;
  arc: number;
  loopLength: number;
  firstVertex: number;
  endVertex: number;
  firstKit: number;
  endKit: number;
}

export function createPovClearanceReport(): PovClearanceReport {
  return { conflicts: [], trimmed: new Map(), dropped: new Map() };
}

/**
 * How a builder applies the envelope: `enforce` trims or drops conflicting instances;
 * without it conflicts are only reported (used to audit the unfiltered scene).
 */
export interface PovClearanceOptions {
  field: PovClearanceField;
  enforce: boolean;
  report?: PovClearanceReport;
}

export function notePovClearance(
  opts: PovClearanceOptions,
  outcome: 'conflict' | 'trimmed' | 'dropped',
  category: string,
  hitBox: number,
  detail?: string,
  at?: readonly [number, number, number],
): void {
  const report = opts.report;
  if (!report) return;
  if (outcome === 'conflict') {
    const { rideId, arc } = opts.field.boxInfo(hitBox);
    const c: PovClearanceConflict = { category, rideId, arc };
    if (detail) c.detail = detail;
    if (at) c.at = at;
    report.conflicts.push(c);
    return;
  }
  const map = outcome === 'trimmed' ? report.trimmed : report.dropped;
  map.set(category, (map.get(category) ?? 0) + 1);
}

/** Uniform scale factors tried, largest first, before a conflicting instance is dropped. */
export const POV_CLEARANCE_TRIM_STEPS: readonly number[] = [0.88, 0.76, 0.64, 0.52, 0.4];

let scratch = new Float32Array(3 * 4096);

/**
 * Index of an envelope box hit by an indexed mesh whose local positions (`pos`, `stride`
 * floats per vertex) are placed by `place(x, y, z, out)`, or -1.
 */
export function indexedMeshHit(
  field: PovClearanceField,
  pos: ArrayLike<number>,
  stride: number,
  vertexCount: number,
  index: ArrayLike<number>,
  place: (x: number, y: number, z: number, out: Float32Array, o: number) => void,
  ignore?: PovClearanceIgnore | null,
): number {
  if (field.count === 0 || vertexCount === 0) return -1;
  if (scratch.length < vertexCount * 3) scratch = new Float32Array(vertexCount * 3 * 2);
  const w = scratch;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let v = 0; v < vertexCount; v++) {
    const s = v * stride;
    const o = v * 3;
    place(pos[s]!, pos[s + 1]!, pos[s + 2]!, w, o);
    const x = w[o]!;
    const y = w[o + 1]!;
    const z = w[o + 2]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!field.aabbMayHit(minX, minY, minZ, maxX, maxY, maxZ, ignore)) return -1;
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const hit = field.triangleHit(
      w[a]!,
      w[a + 1]!,
      w[a + 2]!,
      w[b]!,
      w[b + 1]!,
      w[b + 2]!,
      w[c]!,
      w[c + 1]!,
      w[c + 2]!,
      ignore,
    );
    if (hit >= 0) return hit;
  }
  return -1;
}

/** Centre of the AABB of vertices `[first, end)` (positions at float offset 0). */
export function vertexRangeCentre(
  verts: ArrayLike<number>,
  stride: number,
  first: number,
  end: number,
): [number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let v = first; v < end; v++) {
    const o = v * stride;
    minX = Math.min(minX, verts[o]!);
    maxX = Math.max(maxX, verts[o]!);
    minY = Math.min(minY, verts[o + 1]!);
    maxY = Math.max(maxY, verts[o + 1]!);
    minZ = Math.min(minZ, verts[o + 2]!);
    maxZ = Math.max(maxZ, verts[o + 2]!);
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
}
