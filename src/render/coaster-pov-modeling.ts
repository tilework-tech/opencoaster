/**
 * Procedural modeling kit for the 3D Coaster Cam's hand-built models.
 *
 * `ModelBuilder` collects an indexed triangle mesh in a local right-handed, Y-up frame and
 * offers the primitives the vehicle models are made of: beveled boxes whose every edge is a
 * rounded fillet with true normals, surfaces of revolution (wheels, hubs, bolts, axles),
 * swept tubes (restraint bars, grab handles, frame members) and lofted shells (fiberglass
 * bodies, seat pans). `bakeModel` then computes smooth shading normals where the primitive did
 * not supply exact ones, voxel-traced ambient occlusion and a convexity term used for paint
 * edge wear, so lighting detail is baked into the vertices instead of drawn by hand.
 */

export type V3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

/** Colour slot resolved at colouring time so one baked mesh serves every train livery. */
export const enum PaintSlot {
  Fixed = 0,
  Primary = 1,
  PrimaryDark = 2,
  Accent = 3,
}

export interface Surface {
  col: Rgb;
  mat: number;
  slot?: PaintSlot;
  /** How strongly convex edges of this surface show wear (0 = none, 1 = painted fiberglass). */
  wear?: number;
}

export interface BakedModel {
  /** Local positions (x = right, y = up, z = forward). */
  pos: Float32Array;
  nrm: Float32Array;
  /** Fixed rgb per vertex (used for `PaintSlot.Fixed`, multiplied with the slot colour otherwise). */
  col: Float32Array;
  mat: Float32Array;
  slot: Uint8Array;
  wear: Float32Array;
  /** Baked ambient visibility in [0, 1]. */
  ao: Float32Array;
  /** Convexity in [0, 1]: 0.5 flat, > 0.5 exposed edges, < 0.5 creases. */
  convex: Float32Array;
  index: Uint32Array;
  vertexCount: number;
}

function sub(a: V3, b: V3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function addv(a: V3, b: V3): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale(a: V3, s: number): [number, number, number] {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross3(a: V3, b: V3): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalize3(a: V3): [number, number, number] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function lerp3(a: V3, b: V3, t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Any unit vector perpendicular to `a`. */
function perpendicular(a: V3): [number, number, number] {
  const ref: V3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize3(cross3(a, ref));
}

/** Catmull-Rom resample of a polyline (`subs` points per span). */
export function smoothPath(pts: ReadonlyArray<V3>, subs: number): V3[] {
  if (pts.length < 3 || subs <= 1) return pts.slice();
  const out: V3[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(n - 1, i + 2)]!;
    for (let s = 0; s < subs; s++) {
      const t = s / subs;
      const t2 = t * t;
      const t3 = t2 * t;
      const c = (k: 0 | 1 | 2) =>
        0.5 *
        (2 * p1[k] +
          (-p0[k] + p2[k]) * t +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
          (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([c(0), c(1), c(2)]);
    }
  }
  out.push(pts[n - 1]!);
  return out;
}

export class ModelBuilder {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];
  private readonly m: number[] = [];
  private readonly s: number[] = [];
  private readonly w: number[] = [];
  private readonly idx: number[] = [];
  /** Vertices whose normal must be recomputed from the faces (grids without analytic normals). */
  private readonly autoNormal: boolean[] = [];
  /** Optional interior point per vertex: auto normals are flipped to face away from it. */
  private readonly inside: Array<V3 | null> = [];
  private currentInside: V3 | null = null;
  private readonly facesIn: boolean[] = [];
  private currentFacesIn = false;

  get vertexCount(): number {
    return this.p.length / 3;
  }

  vert(pos: V3, nrm: V3 | null, surf: Surface, colMul = 1): number {
    const i = this.p.length / 3;
    this.p.push(pos[0], pos[1], pos[2]);
    const nn = nrm ? normalize3(nrm) : ([0, 1, 0] as const);
    this.n.push(nn[0], nn[1], nn[2]);
    this.c.push(surf.col[0] * colMul, surf.col[1] * colMul, surf.col[2] * colMul);
    this.m.push(surf.mat);
    this.s.push(surf.slot ?? PaintSlot.Fixed);
    this.w.push(surf.wear ?? 0);
    this.autoNormal.push(nrm === null);
    this.inside.push(nrm === null ? this.currentInside : null);
    this.facesIn.push(this.currentFacesIn);
    return i;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /**
   * Generic parametric grid. `at(i, j)` returns position and (optional) analytic normal for
   * row `i` in `[0, rows]` and column `j` in `[0, cols]`. `wrapJ` closes the columns; faces are
   * wound so `d/dj × d/di` is the front face.
   */
  grid(
    rows: number,
    cols: number,
    at: (i: number, j: number) => { p: V3; n?: V3 | null; mul?: number },
    surf: Surface | ((i: number, j: number) => Surface),
    opts: { wrapJ?: boolean; flip?: boolean } = {},
  ): number[][] {
    const out: number[][] = [];
    const colCount = opts.wrapJ ? cols : cols + 1;
    for (let i = 0; i <= rows; i++) {
      const row: number[] = [];
      for (let j = 0; j < colCount; j++) {
        const v = at(i, j);
        const sf = typeof surf === 'function' ? surf(i, j) : surf;
        row.push(this.vert(v.p, v.n ?? null, sf, v.mul ?? 1));
      }
      out.push(row);
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const j1 = opts.wrapJ ? (j + 1) % cols : j + 1;
        const a = out[i]![j]!;
        const b = out[i]![j1]!;
        const c = out[i + 1]![j1]!;
        const d = out[i + 1]![j]!;
        if (opts.flip) this.quad(a, d, c, b);
        else this.quad(a, b, c, d);
      }
    }
    return out;
  }

  /** Triangle fan cap over a ring of existing vertices, centred on `center`. */
  fan(ring: ReadonlyArray<number>, center: V3, normal: V3, surf: Surface, flip = false): void {
    const ci = this.vert(center, normal, surf);
    // Duplicate the ring with the flat cap normal so the cap edge stays crisp
    const dup = ring.map((r) =>
      this.vert([this.p[r * 3]!, this.p[r * 3 + 1]!, this.p[r * 3 + 2]!], normal, surf),
    );
    for (let k = 0; k < dup.length; k++) {
      const a = dup[k]!;
      const b = dup[(k + 1) % dup.length]!;
      if (flip) this.tri(ci, b, a);
      else this.tri(ci, a, b);
    }
  }

  /**
   * Box with every edge and corner filleted (radius `r`) in an arbitrary orthonormal frame.
   * Each face is a grid whose points are projected onto the inner box + fillet sphere, so the
   * normals are exact and the fillets catch highlights the way machined or molded parts do.
   */
  roundedBox(
    center: V3,
    half: V3,
    r: number,
    surf: Surface,
    opts: { axes?: readonly [V3, V3, V3]; seg?: number; inner?: number } = {},
  ): void {
    const ax =
      opts.axes ??
      ([
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as const);
    if (opts.seg === 0 || r <= 0) {
      this.plainBox(center, half, surf, ax);
      return;
    }
    const rr = Math.min(r, half[0], half[1], half[2]);
    const seg = Math.max(1, opts.seg ?? 3);
    const innerDiv = Math.max(1, opts.inner ?? 1);
    const core: V3 = [half[0] - rr, half[1] - rr, half[2] - rr];
    // Tangential samples: fillet band, then core span, then fillet band
    const samples = (h: number, ch: number): number[] => {
      const out: number[] = [];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * (Math.PI / 2);
        out.push(-ch - Math.cos(a) * (h - ch));
      }
      for (let k = 1; k < innerDiv; k++) out.push(-ch + (2 * ch * k) / innerDiv);
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * (Math.PI / 2);
        out.push(ch + Math.sin(a) * (h - ch));
      }
      // Remove duplicates when the core collapses
      return out.filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]!) > 1e-7);
    };
    const S = [samples(half[0], core[0]), samples(half[1], core[1]), samples(half[2], core[2])];
    const toWorld = (q: V3): [number, number, number] => [
      center[0] + ax[0][0] * q[0] + ax[1][0] * q[1] + ax[2][0] * q[2],
      center[1] + ax[0][1] * q[0] + ax[1][1] * q[1] + ax[2][1] * q[2],
      center[2] + ax[0][2] * q[0] + ax[1][2] * q[1] + ax[2][2] * q[2],
    ];
    const toWorldDir = (q: V3): [number, number, number] => [
      ax[0][0] * q[0] + ax[1][0] * q[1] + ax[2][0] * q[2],
      ax[0][1] * q[0] + ax[1][1] * q[1] + ax[2][1] * q[2],
      ax[0][2] * q[0] + ax[1][2] * q[1] + ax[2][2] * q[2],
    ];
    const project = (q: [number, number, number]) => {
      const inner: V3 = [
        Math.max(-core[0], Math.min(core[0], q[0])),
        Math.max(-core[1], Math.min(core[1], q[1])),
        Math.max(-core[2], Math.min(core[2], q[2])),
      ];
      let d = sub(q, inner);
      const dl = Math.hypot(d[0], d[1], d[2]);
      d = dl > 1e-9 ? scale(d, 1 / dl) : [0, 0, 0];
      return { p: toWorld(addv(inner, scale(d, rr))), n: toWorldDir(d) };
    };
    // 6 faces: axis k at sign s, tangential axes (u, v) with u × v = +k*s
    const faces: Array<[number, number, number, number]> = [
      [0, 1, 1, 2],
      [0, -1, 2, 1],
      [1, 1, 2, 0],
      [1, -1, 0, 2],
      [2, 1, 0, 1],
      [2, -1, 1, 0],
    ];
    for (const [k, s, u, v] of faces) {
      const su = S[u]!;
      const sv = S[v]!;
      this.grid(
        sv.length - 1,
        su.length - 1,
        (i, j) => {
          const q: [number, number, number] = [0, 0, 0];
          q[k] = s * half[k]!;
          q[u] = su[j]!;
          q[v] = sv[i]!;
          // Push the face point slightly out along the fillet so corners map onto the sphere
          return project(q);
        },
        surf,
      );
    }
  }

  /** Six flat-shaded faces (lowest LOD). */
  plainBox(center: V3, half: V3, surf: Surface, ax: readonly [V3, V3, V3]): void {
    const faces: Array<[number, number, number, number]> = [
      [0, 1, 1, 2],
      [0, -1, 2, 1],
      [1, 1, 2, 0],
      [1, -1, 0, 2],
      [2, 1, 0, 1],
      [2, -1, 1, 0],
    ];
    const P = (q: V3): V3 => [
      center[0] + ax[0][0] * q[0] + ax[1][0] * q[1] + ax[2][0] * q[2],
      center[1] + ax[0][1] * q[0] + ax[1][1] * q[1] + ax[2][1] * q[2],
      center[2] + ax[0][2] * q[0] + ax[1][2] * q[1] + ax[2][2] * q[2],
    ];
    for (const [k, s, u, v] of faces) {
      const nLocal: [number, number, number] = [0, 0, 0];
      nLocal[k] = s;
      const n: V3 = [
        ax[0][0] * nLocal[0] + ax[1][0] * nLocal[1] + ax[2][0] * nLocal[2],
        ax[0][1] * nLocal[0] + ax[1][1] * nLocal[1] + ax[2][1] * nLocal[2],
        ax[0][2] * nLocal[0] + ax[1][2] * nLocal[1] + ax[2][2] * nLocal[2],
      ];
      const corner = (su: number, sv: number) => {
        const q: [number, number, number] = [0, 0, 0];
        q[k] = s * half[k]!;
        q[u] = su * half[u]!;
        q[v] = sv * half[v]!;
        return this.vert(P(q), n, surf);
      };
      const a = corner(-1, -1);
      const b = corner(1, -1);
      const c = corner(1, 1);
      const d = corner(-1, 1);
      this.quad(a, b, c, d);
    }
  }

  /**
   * Surface of revolution around `axis` through `origin`. `profile` lists (radius, height) pairs
   * from one end to the other; normals come from the profile slope, so chamfers and fillets in
   * the profile shade correctly. `capStart`/`capEnd` close zero-radius-free ends with flat discs.
   */
  lathe(
    origin: V3,
    axis: V3,
    profile: ReadonlyArray<readonly [number, number]>,
    segs: number,
    surf: Surface | ((k: number) => Surface),
    opts: { capStart?: boolean; capEnd?: boolean; phase?: number; smoothProfile?: boolean } = {},
  ): void {
    const A = normalize3(axis);
    const U = perpendicular(A);
    const W = cross3(A, U);
    const n = profile.length;
    const ph = opts.phase ?? 0;
    // Per-profile-point 2D normals (radial, axial)
    const pn: Array<[number, number]> = [];
    for (let k = 0; k < n; k++) {
      const a = profile[Math.max(0, k - 1)]!;
      const b = profile[Math.min(n - 1, k + 1)]!;
      const dr = b[0] - a[0];
      const dh = b[1] - a[1];
      const l = Math.hypot(dr, dh) || 1;
      pn.push([dh / l, -dr / l]);
    }
    const rows: number[][] = [];
    const surfAt = (k: number) => (typeof surf === 'function' ? surf(k) : surf);
    const emitRing = (k: number, nOverride?: [number, number]) => {
      const [rad, h] = profile[k]!;
      const [nr, nh] = nOverride ?? pn[k]!;
      const row: number[] = [];
      for (let j = 0; j < segs; j++) {
        const a = ph + (j / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const radial: V3 = [U[0] * ca + W[0] * sa, U[1] * ca + W[1] * sa, U[2] * ca + W[2] * sa];
        const p: V3 = [
          origin[0] + A[0] * h + radial[0] * rad,
          origin[1] + A[1] * h + radial[1] * rad,
          origin[2] + A[2] * h + radial[2] * rad,
        ];
        const nn: V3 = [
          radial[0] * nr + A[0] * nh,
          radial[1] * nr + A[1] * nh,
          radial[2] * nr + A[2] * nh,
        ];
        row.push(this.vert(p, nn, surfAt(k)));
      }
      return row;
    };
    if (opts.smoothProfile === false) {
      // Hard-edged profile: each span gets its own flat-profile normal
      for (let k = 0; k < n - 1; k++) {
        const a = profile[k]!;
        const b = profile[k + 1]!;
        const dr = b[0] - a[0];
        const dh = b[1] - a[1];
        const l = Math.hypot(dr, dh) || 1;
        const nrm: [number, number] = [dh / l, -dr / l];
        const r0 = emitRing(k, nrm);
        const r1 = emitRing(k + 1, nrm);
        for (let j = 0; j < segs; j++) {
          const j1 = (j + 1) % segs;
          this.quad(r0[j]!, r1[j]!, r1[j1]!, r0[j1]!);
        }
        if (k === 0) rows.push(r0);
        if (k === n - 2) rows.push(r1);
      }
    } else {
      for (let k = 0; k < n; k++) rows.push(emitRing(k));
      for (let k = 0; k < n - 1; k++) {
        const r0 = rows[k]!;
        const r1 = rows[k + 1]!;
        for (let j = 0; j < segs; j++) {
          const j1 = (j + 1) % segs;
          this.quad(r0[j]!, r1[j]!, r1[j1]!, r0[j1]!);
        }
      }
    }
    if (opts.capStart && profile[0]![0] > 1e-6) {
      const h = profile[0]![1];
      this.fan(
        rows[0]!,
        [origin[0] + A[0] * h, origin[1] + A[1] * h, origin[2] + A[2] * h],
        scale(A, -1),
        surfAt(0),
        true,
      );
    }
    if (opts.capEnd && profile[n - 1]![0] > 1e-6) {
      const h = profile[n - 1]![1];
      this.fan(
        rows[rows.length - 1]!,
        [origin[0] + A[0] * h, origin[1] + A[1] * h, origin[2] + A[2] * h],
        A,
        surfAt(n - 1),
      );
    }
  }

  /** Straight cylinder from `a` to `b` with small chamfers on both ends. */
  rod(a: V3, b: V3, r: number, segs: number, surf: Surface, chamfer = 0.18): void {
    const d = sub(b, a);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-6) return;
    const c = Math.min(r * chamfer * 2, len * 0.2);
    this.lathe(
      a,
      d,
      [
        [r - c, 0],
        [r, c],
        [r, len - c],
        [r - c, len],
      ],
      segs,
      surf,
      { capStart: true, capEnd: true, smoothProfile: false },
    );
  }

  /** Hex bolt head + washer seated on a surface at `p` facing `n`. */
  bolt(p: V3, n: V3, r: number, surf: Surface, segs = 6): void {
    const nn = normalize3(n);
    this.lathe(
      p,
      nn,
      [
        [r * 1.45, 0],
        [r * 1.45, r * 0.22],
        [r * 1.0, r * 0.24],
        [r * 1.0, r * 0.78],
        [r * 0.78, r * 0.92],
        [r * 0.35, r * 0.98],
      ],
      segs,
      surf,
      { capEnd: true, smoothProfile: false, phase: Math.PI / segs },
    );
  }

  /**
   * Tube swept along a polyline with parallel-transport frames. `radius` may vary along the
   * path (t in [0, 1]); an elliptical section is available through `aspect` (width/height in
   * the frame's binormal/normal axes) with `up` choosing the initial normal.
   */
  tube(
    path: ReadonlyArray<V3>,
    radius: number | ((t: number) => number),
    segs: number,
    surf: Surface | ((t: number) => Surface),
    opts: { capStart?: boolean; capEnd?: boolean; aspect?: number; up?: V3 } = {},
  ): void {
    const n = path.length;
    if (n < 2) return;
    const tangents: Array<[number, number, number]> = [];
    const lens: number[] = [0];
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)]!;
      const b = path[Math.min(n - 1, i + 1)]!;
      tangents.push(normalize3(sub(b, a)));
      if (i > 0) {
        const d = sub(path[i]!, path[i - 1]!);
        lens.push(lens[i - 1]! + Math.hypot(d[0], d[1], d[2]));
      }
    }
    const total = lens[n - 1]! || 1;
    let N: [number, number, number] = opts.up
      ? normalize3(sub(opts.up, scale(tangents[0]!, dot(opts.up, tangents[0]!))))
      : perpendicular(tangents[0]!);
    const frames: Array<{ N: V3; B: V3 }> = [];
    for (let i = 0; i < n; i++) {
      const T = tangents[i]!;
      const proj = sub(N, scale(T, dot(N, T)));
      const pl = Math.hypot(proj[0], proj[1], proj[2]);
      N = pl > 1e-6 ? scale(proj, 1 / pl) : perpendicular(T);
      frames.push({ N, B: cross3(T, N) });
    }
    const aspect = opts.aspect ?? 1;
    const radAt = (i: number) => (typeof radius === 'function' ? radius(lens[i]! / total) : radius);
    const surfAt = (i: number) => (typeof surf === 'function' ? surf(lens[i]! / total) : surf);
    const rows = this.grid(
      n - 1,
      segs,
      (i, j) => {
        const a = (j / segs) * Math.PI * 2;
        const { N: Ni, B: Bi } = frames[i]!;
        const rr = radAt(i);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const off: V3 = [
          Ni[0] * ca * rr + Bi[0] * sa * rr * aspect,
          Ni[1] * ca * rr + Bi[1] * sa * rr * aspect,
          Ni[2] * ca * rr + Bi[2] * sa * rr * aspect,
        ];
        // Ellipse normal: scale the binormal component by 1/aspect
        const nn: V3 = [
          Ni[0] * ca + (Bi[0] * sa) / aspect,
          Ni[1] * ca + (Bi[1] * sa) / aspect,
          Ni[2] * ca + (Bi[2] * sa) / aspect,
        ];
        return { p: addv(path[i]!, off), n: nn };
      },
      (i) => surfAt(i),
      { wrapJ: true },
    );
    if (opts.capStart) {
      // Domed cap reads as a molded end rather than a cut pipe
      this.domeCap(rows[0]!, path[0]!, scale(tangents[0]!, -1), radAt(0) * 0.5, surfAt(0));
    }
    if (opts.capEnd) {
      this.domeCap(rows[n - 1]!, path[n - 1]!, tangents[n - 1]!, radAt(n - 1) * 0.5, surfAt(n - 1));
    }
  }

  /** Rounded cap closing a ring: one intermediate ring and a pole, normals blend toward `dir`. */
  private domeCap(
    ring: ReadonlyArray<number>,
    center: V3,
    dir: V3,
    depth: number,
    surf: Surface,
  ): void {
    const D = normalize3(dir);
    const mid: number[] = [];
    for (const r of ring) {
      const p: V3 = [this.p[r * 3]!, this.p[r * 3 + 1]!, this.p[r * 3 + 2]!];
      const off = sub(p, center);
      const q = addv(addv(center, scale(off, 0.72)), scale(D, depth * 0.7));
      const nn = normalize3(addv(normalize3(off), scale(D, 1.1)));
      mid.push(this.vert(q, nn, surf));
    }
    const pole = this.vert(addv(center, scale(D, depth)), D, surf);
    const m = ring.length;
    for (let k = 0; k < m; k++) {
      const k1 = (k + 1) % m;
      // Orientation: ring winding from tube grid is consistent; test with geometric normal
      const a = ring[k]!;
      const b = ring[k1]!;
      const c = mid[k1]!;
      const d = mid[k]!;
      this.orientedQuad(a, b, c, d, D);
      this.orientedTri(d, c, pole, D);
    }
  }

  /** Emits a triangle wound so its geometric normal faces along `hint`. */
  orientedTri(a: number, b: number, c: number, hint: V3): void {
    const pa: V3 = [this.p[a * 3]!, this.p[a * 3 + 1]!, this.p[a * 3 + 2]!];
    const pb: V3 = [this.p[b * 3]!, this.p[b * 3 + 1]!, this.p[b * 3 + 2]!];
    const pc: V3 = [this.p[c * 3]!, this.p[c * 3 + 1]!, this.p[c * 3 + 2]!];
    const g = cross3(sub(pb, pa), sub(pc, pa));
    if (dot(g, hint) >= 0) this.tri(a, b, c);
    else this.tri(a, c, b);
  }

  orientedQuad(a: number, b: number, c: number, d: number, hint: V3): void {
    this.orientedTri(a, b, c, hint);
    this.orientedTri(a, c, d, hint);
  }

  /**
   * Lofts closed (or open) cross-section rings into a shell. Normals are recomputed from the
   * surface, so any section shape shades smoothly; `crease` rows in the profile are split.
   */
  loft(
    rings: ReadonlyArray<ReadonlyArray<V3>>,
    surf: Surface | ((i: number, j: number) => Surface),
    opts: { closed?: boolean; flip?: boolean; inside?: V3 | null; facesIn?: boolean } = {},
  ): number[][] {
    const cols = rings[0]!.length;
    this.currentInside = opts.inside ?? null;
    this.currentFacesIn = Boolean(opts.facesIn);
    const out = this.grid(
      rings.length - 1,
      opts.closed ? cols : cols - 1,
      (i, j) => ({ p: rings[i]![j]! }),
      surf,
      { wrapJ: opts.closed, flip: opts.flip },
    );
    this.currentInside = null;
    this.currentFacesIn = false;
    return out;
  }

  finish(): {
    pos: Float32Array;
    nrm: Float32Array;
    col: Float32Array;
    mat: Float32Array;
    slot: Uint8Array;
    wear: Float32Array;
    index: Uint32Array;
    auto: boolean[];
    inside: Array<V3 | null>;
    facesIn: boolean[];
  } {
    return {
      pos: new Float32Array(this.p),
      nrm: new Float32Array(this.n),
      col: new Float32Array(this.c),
      mat: new Float32Array(this.m),
      slot: new Uint8Array(this.s),
      wear: new Float32Array(this.w),
      index: new Uint32Array(this.idx),
      auto: this.autoNormal,
      inside: this.inside,
      facesIn: this.facesIn,
    };
  }
}

/**
 * Finalises a model: recomputes area-weighted normals for vertices without analytic ones
 * (welding coincident positions so lofted shells shade seamlessly), then bakes ambient
 * occlusion and convexity by tracing a voxelised copy of the mesh.
 */
export function bakeModel(
  builder: ModelBuilder,
  opts: { voxel: number; aoRays?: number; aoReach?: number },
): BakedModel {
  const raw = builder.finish();
  const vc = raw.pos.length / 3;
  const { pos, nrm, index } = raw;

  // 1. Smooth normals for auto vertices, welded by quantised position + material
  const accum = new Float32Array(vc * 3);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]!;
    const b = index[t + 1]!;
    const c = index[t + 2]!;
    const e1x = pos[b * 3]! - pos[a * 3]!;
    const e1y = pos[b * 3 + 1]! - pos[a * 3 + 1]!;
    const e1z = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
    const e2x = pos[c * 3]! - pos[a * 3]!;
    const e2y = pos[c * 3 + 1]! - pos[a * 3 + 1]!;
    const e2z = pos[c * 3 + 2]! - pos[a * 3 + 2]!;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    for (const v of [a, b, c]) {
      accum[v * 3] += nx;
      accum[v * 3 + 1] += ny;
      accum[v * 3 + 2] += nz;
    }
  }
  const q = 1e5;
  const weld = new Map<string, number[]>();
  for (let v = 0; v < vc; v++) {
    if (!raw.auto[v]) continue;
    const key = `${Math.round(pos[v * 3]! * q)},${Math.round(pos[v * 3 + 1]! * q)},${Math.round(pos[v * 3 + 2]! * q)},${raw.mat[v]}`;
    const list = weld.get(key);
    if (list) list.push(v);
    else weld.set(key, [v]);
  }
  for (const list of weld.values()) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const v of list) {
      x += accum[v * 3]!;
      y += accum[v * 3 + 1]!;
      z += accum[v * 3 + 2]!;
    }
    const l = Math.hypot(x, y, z) || 1;
    for (const v of list) {
      let sx = x / l;
      let sy = y / l;
      let sz = z / l;
      const c = raw.inside[v];
      if (c) {
        const ox = pos[v * 3]! - c[0];
        const oy = pos[v * 3 + 1]! - c[1];
        const oz = pos[v * 3 + 2]! - c[2];
        const outward = ox * sx + oy * sy + oz * sz >= 0;
        if (outward === raw.facesIn[v]) {
          sx = -sx;
          sy = -sy;
          sz = -sz;
        }
      }
      nrm[v * 3] = sx;
      nrm[v * 3 + 1] = sy;
      nrm[v * 3 + 2] = sz;
    }
  }

  // 2. Voxelise surface
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let v = 0; v < vc; v++) {
    minX = Math.min(minX, pos[v * 3]!);
    maxX = Math.max(maxX, pos[v * 3]!);
    minY = Math.min(minY, pos[v * 3 + 1]!);
    maxY = Math.max(maxY, pos[v * 3 + 1]!);
    minZ = Math.min(minZ, pos[v * 3 + 2]!);
    maxZ = Math.max(maxZ, pos[v * 3 + 2]!);
  }
  const vs = opts.voxel;
  const pad = 2;
  const gx = Math.ceil((maxX - minX) / vs) + pad * 2 + 1;
  const gy = Math.ceil((maxY - minY) / vs) + pad * 2 + 1;
  const gz = Math.ceil((maxZ - minZ) / vs) + pad * 2 + 1;
  const grid = new Uint8Array(gx * gy * gz);
  const ox = minX - pad * vs;
  const oy = minY - pad * vs;
  const oz = minZ - pad * vs;
  const mark = (x: number, y: number, z: number) => {
    const ix = Math.floor((x - ox) / vs);
    const iy = Math.floor((y - oy) / vs);
    const iz = Math.floor((z - oz) / vs);
    grid[(iz * gy + iy) * gx + ix] = 1;
  };
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const lab = Math.hypot(pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!);
    const lac = Math.hypot(pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!);
    const steps = Math.max(1, Math.ceil(Math.max(lab, lac) / (vs * 0.5)));
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const u = i / steps;
        const w = j / steps;
        const k = 1 - u - w;
        mark(
          pos[a]! * k + pos[b]! * u + pos[c]! * w,
          pos[a + 1]! * k + pos[b + 1]! * u + pos[c + 1]! * w,
          pos[a + 2]! * k + pos[b + 2]! * u + pos[c + 2]! * w,
        );
      }
    }
  }
  const occupied = (x: number, y: number, z: number): boolean => {
    const ix = Math.floor((x - ox) / vs);
    const iy = Math.floor((y - oy) / vs);
    const iz = Math.floor((z - oz) / vs);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= gx || iy >= gy || iz >= gz) return false;
    return grid[(iz * gy + iy) * gx + ix] === 1;
  };

  // 3. Hemisphere AO + convexity per vertex
  const rays = opts.aoRays ?? 20;
  const reach = opts.aoReach ?? vs * 14;
  const dirs: Array<[number, number, number]> = [];
  for (let k = 0; k < rays; k++) {
    // Fibonacci sphere; hemisphere selection happens per vertex
    const y = 1 - ((k + 0.5) / rays) * 2;
    const r = Math.sqrt(1 - y * y);
    const phi = k * 2.399963;
    dirs.push([Math.cos(phi) * r, y, Math.sin(phi) * r]);
  }
  const ao = new Float32Array(vc);
  const convex = new Float32Array(vc);
  const stepLen = vs * 0.9;
  const maxSteps = Math.ceil(reach / stepLen);
  for (let v = 0; v < vc; v++) {
    const px = pos[v * 3]!;
    const py = pos[v * 3 + 1]!;
    const pz = pos[v * 3 + 2]!;
    const nx = nrm[v * 3]!;
    const ny = nrm[v * 3 + 1]!;
    const nz = nrm[v * 3 + 2]!;
    let vis = 0;
    let wsum = 0;
    let nearOpen = 0;
    let nearCount = 0;
    for (const d of dirs) {
      let cosT = d[0] * nx + d[1] * ny + d[2] * nz;
      let dx = d[0];
      let dy = d[1];
      let dz = d[2];
      if (cosT < 0) {
        dx = -dx;
        dy = -dy;
        dz = -dz;
        cosT = -cosT;
      }
      // Start past the surface's own voxel
      const sx = px + nx * vs * 1.6;
      const sy = py + ny * vs * 1.6;
      const sz = pz + nz * vs * 1.6;
      let hitT = -1;
      for (let s = 1; s <= maxSteps; s++) {
        const t = s * stepLen;
        if (occupied(sx + dx * t, sy + dy * t, sz + dz * t)) {
          hitT = t;
          break;
        }
      }
      const w = cosT;
      wsum += w;
      vis += hitT < 0 ? w : w * Math.pow(hitT / reach, 0.6) * 0.85;
      // Convexity: probe a short distance along the tangent-ish directions
      if (cosT < 0.5) {
        nearCount++;
        if (
          !occupied(
            px + dx * vs * 2.2 - nx * vs * 0.6,
            py + dy * vs * 2.2 - ny * vs * 0.6,
            pz + dz * vs * 2.2 - nz * vs * 0.6,
          )
        ) {
          nearOpen++;
        }
      }
    }
    ao[v] = wsum > 0 ? vis / wsum : 1;
    convex[v] = nearCount > 0 ? nearOpen / nearCount : 0.5;
  }

  return {
    pos,
    nrm,
    col: raw.col,
    mat: raw.mat,
    slot: raw.slot,
    wear: raw.wear,
    ao,
    convex,
    index,
    vertexCount: vc,
  };
}

/** Deterministic 3D value noise in [0, 1] for baked colour variation (never on hot paths). */
export function hashNoise3(x: number, y: number, z: number): number {
  const h = (ix: number, iy: number, iz: number) => {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(ix, iy, iz), h(ix + 1, iy, iz), sx), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), sx), sy),
    l(
      l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), sx),
      l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), sx),
      sy,
    ),
    sz,
  );
}
