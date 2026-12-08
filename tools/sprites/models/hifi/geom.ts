/**
 * Smooth-shaded and chamfered primitives for detailed sprite models. Every primitive emits
 * per-vertex normals (`Triangle.n`) where its surface is curved, so the world rasterizer shades it
 * with interpolated normals instead of flat facets, and leaves hard edges as true creases.
 * All coordinates are physical tile units (z up) like the other model modules.
 */
import { box } from '../../mesh';
import type { BoxMaterials, Material, Mesh, Triangle, Vec3 } from '../../mesh';

export const TAU = Math.PI * 2;

let detail = 0.3;

/**
 * Tessellation and fine-detail level. Sprite bakes set 1 (full detail); the default suits
 * real-time reuse of these builders (the 3D POV), which keeps curves coarser and skips
 * fasteners too small to see from a moving car.
 */
export function setModelDetail(level: number): void {
  detail = level;
}

/** Current detail level (1 = sprite bake). */
export function modelDetail(): number {
  return detail;
}

/** Scales a segment count by the detail level, never below `min`. */
export function segs(count: number, min: number): number {
  return Math.max(Math.min(min, count), Math.round(count * detail));
}

type MatOf = Material | ((segment: number, row: number) => Material);

function pick(m: MatOf, segment: number, row: number): Material {
  return typeof m === 'function' ? m(segment, row) : m;
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function scale(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Smooth quad: two triangles with the given corner normals. */
export function smoothQuad(
  p: readonly [Vec3, Vec3, Vec3, Vec3],
  n: readonly [Vec3, Vec3, Vec3, Vec3],
  mat: Material,
): Mesh {
  return [
    { v: [p[0], p[1], p[2]], n: [n[0], n[1], n[2]], material: mat },
    { v: [p[0], p[2], p[3]], n: [n[0], n[2], n[3]], material: mat },
  ];
}

export interface LatheOptions {
  cx?: number;
  cy?: number;
  segments?: number;
  phase?: number;
  /** Profile corners sharper than this (degrees) stay creased. */
  crease?: number;
  capTop?: boolean;
  capBottom?: boolean;
  /** Fraction of the full turn to sweep (1 = closed). */
  sweep?: number;
}

/**
 * Surface of revolution around a vertical axis. `profile` lists `[radius, z]` points from the
 * bottom up; the surface is smooth around the axis and along the profile except at creases.
 * A material function receives `(segment, profileEdge)` to paint stripes or bands.
 */
export function lathe(
  profile: ReadonlyArray<readonly [number, number]>,
  mat: MatOf,
  options: LatheOptions = {},
): Mesh {
  const cx = options.cx ?? 0;
  const cy = options.cy ?? 0;
  const segments = segs(options.segments ?? 24, 6);
  const phase = options.phase ?? 0;
  const sweep = options.sweep ?? 1;
  const creaseCos = Math.cos(((options.crease ?? 40) * Math.PI) / 180);
  const edges = profile.length - 1;
  // 2D outward normal [nr, nz] of each profile edge.
  const edgeN = Array.from({ length: edges }, (_, e) => {
    const [r0, z0] = profile[e]!;
    const [r1, z1] = profile[e + 1]!;
    const dr = r1 - r0;
    const dz = z1 - z0;
    const l = Math.hypot(dr, dz) || 1;
    return [dz / l, -dr / l] as const;
  });
  const vertexN = (e: number, end: 0 | 1): readonly [number, number] => {
    const own = edgeN[e]!;
    const other = end === 0 ? edgeN[e - 1] : edgeN[e + 1];
    if (!other || own[0] * other[0] + own[1] * other[1] < creaseCos) return own;
    const s0 = own[0] + other[0];
    const s1 = own[1] + other[1];
    const l = Math.hypot(s0, s1) || 1;
    return [s0 / l, s1 / l];
  };
  const out: Mesh = [];
  const closed = sweep >= 1;
  const count = closed ? segments : segments + 1;
  const angle = (i: number): number => phase + (i / segments) * TAU * sweep;
  for (let i = 0; i < segments; i++) {
    const a0 = angle(i);
    const a1 = angle(closed ? (i + 1) % count : i + 1);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    for (let e = 0; e < edges; e++) {
      const [r0, z0] = profile[e]!;
      const [r1, z1] = profile[e + 1]!;
      if (r0 <= 0 && r1 <= 0) continue;
      const nb = vertexN(e, 0);
      const nt = vertexN(e, 1);
      const m = pick(mat, i, e);
      const p: [Vec3, Vec3, Vec3, Vec3] = [
        [cx + c0 * r0, cy + s0 * r0, z0],
        [cx + c1 * r0, cy + s1 * r0, z0],
        [cx + c1 * r1, cy + s1 * r1, z1],
        [cx + c0 * r1, cy + s0 * r1, z1],
      ];
      const n: [Vec3, Vec3, Vec3, Vec3] = [
        [c0 * nb[0], s0 * nb[0], nb[1]],
        [c1 * nb[0], s1 * nb[0], nb[1]],
        [c1 * nt[0], s1 * nt[0], nt[1]],
        [c0 * nt[0], s0 * nt[0], nt[1]],
      ];
      if (r0 <= 1e-6) out.push({ v: [p[0], p[2], p[3]], n: [n[0], n[2], n[3]], material: m });
      else if (r1 <= 1e-6) out.push({ v: [p[0], p[1], p[2]], n: [n[0], n[1], n[2]], material: m });
      else out.push(...smoothQuad(p, n, m));
    }
  }
  const cap = (r: number, z: number, up: boolean, row: number): void => {
    if (r <= 1e-6) return;
    const centre: Vec3 = [cx, cy, z];
    const nn: Vec3 = [0, 0, up ? 1 : -1];
    for (let i = 0; i < segments; i++) {
      const a0 = angle(i);
      const a1 = angle(i + 1);
      out.push({
        v: [
          centre,
          [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z],
          [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z],
        ],
        n: [nn, nn, nn],
        material: pick(mat, i, row),
      });
    }
  };
  if (options.capTop !== false) cap(profile[edges]![0], profile[edges]![1], true, edges - 1);
  if (options.capBottom) cap(profile[0]![0], profile[0]![1], false, 0);
  return out;
}

/** Smooth vertical cylinder (optionally tapered) with flat caps. */
export function smoothCylinder(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r0: number,
  r1: number,
  mat: MatOf,
  segments = 16,
  options: { capTop?: boolean; capBottom?: boolean } = {},
): Mesh {
  return lathe(
    [
      [r0, z0],
      [r1, z1],
    ],
    mat,
    { cx, cy, segments, capTop: options.capTop ?? true, capBottom: options.capBottom },
  );
}

/** Frames along a polyline by parallel transport (rotation-minimising). */
function transportFrames(
  points: readonly Vec3[],
  closed: boolean,
): Array<{ t: Vec3; u: Vec3; w: Vec3 }> {
  const n = points.length;
  const tangent = (i: number): Vec3 => {
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!;
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    return norm(sub(next, prev));
  };
  const frames: Array<{ t: Vec3; u: Vec3; w: Vec3 }> = [];
  let t = tangent(0);
  const ref: Vec3 = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  let u = norm(cross(t, ref));
  for (let i = 0; i < n; i++) {
    const ti = tangent(i);
    // Project the previous u onto the plane normal to the new tangent.
    u = norm(sub(u, scale(ti, dot(u, ti))));
    t = ti;
    frames.push({ t, u, w: cross(t, u) });
  }
  return frames;
}

/**
 * Smooth round tube swept along `points`. `radius` may be a function of the point index for
 * tapered members. `closed` joins the last point back to the first (rings).
 */
export function tube(
  points: readonly Vec3[],
  radius: number | ((i: number) => number),
  mat: MatOf,
  options: { sides?: number; closed?: boolean; caps?: boolean } = {},
): Mesh {
  const sides = segs(options.sides ?? 8, 3);
  const closed = options.closed ?? false;
  const frames = transportFrames(points, closed);
  const rad = typeof radius === 'number' ? () => radius : radius;
  const rings = points.map((p, i) => {
    const { u, w } = frames[i]!;
    const r = rad(i);
    return Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * TAU;
      const nn = add(scale(u, Math.cos(a)), scale(w, Math.sin(a)));
      return { p: add(p, scale(nn, r)), n: nn };
    });
  });
  const out: Mesh = [];
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    const A = rings[i]!;
    const B = rings[(i + 1) % points.length]!;
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      out.push(
        ...smoothQuad(
          [A[k]!.p, A[k1]!.p, B[k1]!.p, B[k]!.p],
          [A[k]!.n, A[k1]!.n, B[k1]!.n, B[k]!.n],
          pick(mat, i, k),
        ),
      );
    }
  }
  if (!closed && options.caps !== false) {
    for (const [ring, sign, at] of [
      [rings[0]!, -1, 0],
      [rings[rings.length - 1]!, 1, rings.length - 1],
    ] as const) {
      const t = scale(frames[at]!.t, sign);
      const c = points[at]!;
      for (let k = 0; k < sides; k++)
        out.push({
          v: [c, ring[k]!.p, ring[(k + 1) % sides]!.p],
          n: [t, t, t],
          material: pick(mat, at, 0),
        });
    }
  }
  return out;
}

/** Straight round rod from `a` to `b`. */
export function rod(a: Vec3, b: Vec3, radius: number, mat: Material, sides = 8): Mesh {
  return tube([a, b], radius, mat, { sides });
}

/** Points of a circle of radius `r` around `c` in the plane spanned by unit vectors `u`, `v`. */
export function circlePoints(
  c: Vec3,
  u: Vec3,
  v: Vec3,
  r: number,
  count: number,
  phase = 0,
): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    const a = phase + (i / count) * TAU;
    return add(c, add(scale(u, Math.cos(a) * r), scale(v, Math.sin(a) * r)));
  });
}

/** Torus: a tube swept round a circle. */
export function torus(
  c: Vec3,
  u: Vec3,
  v: Vec3,
  major: number,
  minor: number,
  mat: MatOf,
  segments = 32,
  sides = 8,
): Mesh {
  return tube(circlePoints(c, u, v, major, segs(segments, 12)), minor, mat, {
    sides,
    closed: true,
  });
}

/** Smooth ellipsoid. */
export function ellipsoid(
  c: Vec3,
  rx: number,
  ry: number,
  rz: number,
  mat: MatOf,
  segmentsU = 16,
  segmentsV = 10,
): Mesh {
  const segU = segs(segmentsU, 6);
  const segV = segs(segmentsV, 3);
  const out: Mesh = [];
  const pt = (i: number, j: number): { p: Vec3; n: Vec3 } => {
    const a = (i / segU) * TAU;
    const b = -Math.PI / 2 + (j / segV) * Math.PI;
    const x = Math.cos(b) * Math.cos(a);
    const y = Math.cos(b) * Math.sin(a);
    const z = Math.sin(b);
    return { p: [c[0] + x * rx, c[1] + y * ry, c[2] + z * rz], n: norm([x / rx, y / ry, z / rz]) };
  };
  for (let i = 0; i < segU; i++)
    for (let j = 0; j < segV; j++) {
      const a = pt(i, j);
      const b = pt(i + 1, j);
      const d = pt(i + 1, j + 1);
      const e = pt(i, j + 1);
      const m = pick(mat, i, j);
      if (j === 0) out.push({ v: [a.p, d.p, e.p], n: [a.n, d.n, e.n], material: m });
      else if (j === segV - 1) out.push({ v: [a.p, b.p, d.p], n: [a.n, b.n, d.n], material: m });
      else out.push(...smoothQuad([a.p, b.p, d.p, e.p], [a.n, b.n, d.n, e.n], m));
    }
  return out;
}

/**
 * Axis-aligned box with every edge chamfered by `bevel`, so hard edges catch a highlight like a
 * real machined or sawn part. Faces use flat normals; the chamfer strips sit at 45 degrees.
 */
export function bevelBox(min: Vec3, max: Vec3, bevel: number, mat: Material | BoxMaterials): Mesh {
  const b = Math.min(
    bevel,
    (max[0] - min[0]) / 2.2,
    (max[1] - min[1]) / 2.2,
    (max[2] - min[2]) / 2.2,
  );
  if (b <= 1e-5) return box(min, max, mat);
  const m = 'ramp' in mat ? { top: mat, left: mat, right: mat, back: mat } : mat;
  const back = m.back ?? m.right;
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const out: Mesh = [];
  const q = (a: Vec3, c: Vec3, d: Vec3, e: Vec3, mm: Material): void => {
    out.push({ v: [a, c, d], material: mm }, { v: [a, d, e], material: mm });
  };
  const t = (a: Vec3, c: Vec3, d: Vec3, mm: Material): void => {
    out.push({ v: [a, c, d], material: mm });
  };
  // Main faces (inset by the bevel on every side).
  q([x0 + b, y0 + b, z1], [x1 - b, y0 + b, z1], [x1 - b, y1 - b, z1], [x0 + b, y1 - b, z1], m.top);
  q([x0 + b, y0 + b, z0], [x1 - b, y0 + b, z0], [x1 - b, y1 - b, z0], [x0 + b, y1 - b, z0], back);
  q(
    [x1, y0 + b, z0 + b],
    [x1, y1 - b, z0 + b],
    [x1, y1 - b, z1 - b],
    [x1, y0 + b, z1 - b],
    m.right,
  );
  q([x0, y0 + b, z0 + b], [x0, y1 - b, z0 + b], [x0, y1 - b, z1 - b], [x0, y0 + b, z1 - b], back);
  q([x0 + b, y1, z0 + b], [x1 - b, y1, z0 + b], [x1 - b, y1, z1 - b], [x0 + b, y1, z1 - b], m.left);
  q([x0 + b, y0, z0 + b], [x1 - b, y0, z0 + b], [x1 - b, y0, z1 - b], [x0 + b, y0, z1 - b], back);
  // Edge chamfers. Top edges take the top material so the catch-light reads as a lit arris.
  q([x0 + b, y1 - b, z1], [x1 - b, y1 - b, z1], [x1 - b, y1, z1 - b], [x0 + b, y1, z1 - b], m.top);
  q([x1 - b, y0 + b, z1], [x1 - b, y1 - b, z1], [x1, y1 - b, z1 - b], [x1, y0 + b, z1 - b], m.top);
  q([x0 + b, y0 + b, z1], [x1 - b, y0 + b, z1], [x1 - b, y0, z1 - b], [x0 + b, y0, z1 - b], back);
  q([x0 + b, y0 + b, z1], [x0 + b, y1 - b, z1], [x0, y1 - b, z1 - b], [x0, y0 + b, z1 - b], back);
  q([x0 + b, y1 - b, z0], [x1 - b, y1 - b, z0], [x1 - b, y1, z0 + b], [x0 + b, y1, z0 + b], m.left);
  q(
    [x1 - b, y0 + b, z0],
    [x1 - b, y1 - b, z0],
    [x1, y1 - b, z0 + b],
    [x1, y0 + b, z0 + b],
    m.right,
  );
  q([x0 + b, y0 + b, z0], [x1 - b, y0 + b, z0], [x1 - b, y0, z0 + b], [x0 + b, y0, z0 + b], back);
  q([x0 + b, y0 + b, z0], [x0 + b, y1 - b, z0], [x0, y1 - b, z0 + b], [x0, y0 + b, z0 + b], back);
  // Vertical chamfers.
  q([x1, y1 - b, z0 + b], [x1 - b, y1, z0 + b], [x1 - b, y1, z1 - b], [x1, y1 - b, z1 - b], m.left);
  q(
    [x1, y0 + b, z0 + b],
    [x1 - b, y0, z0 + b],
    [x1 - b, y0, z1 - b],
    [x1, y0 + b, z1 - b],
    m.right,
  );
  q([x0, y1 - b, z0 + b], [x0 + b, y1, z0 + b], [x0 + b, y1, z1 - b], [x0, y1 - b, z1 - b], m.left);
  q([x0, y0 + b, z0 + b], [x0 + b, y0, z0 + b], [x0 + b, y0, z1 - b], [x0, y0 + b, z1 - b], back);
  // Corner triangles.
  for (const sx of [0, 1])
    for (const sy of [0, 1])
      for (const sz of [0, 1]) {
        const X = sx ? x1 : x0;
        const Y = sy ? y1 : y0;
        const Z = sz ? z1 : z0;
        const dx = sx ? -b : b;
        const dy = sy ? -b : b;
        const dz = sz ? -b : b;
        t([X, Y + dy, Z + dz], [X + dx, Y, Z + dz], [X + dx, Y + dy, Z], sz ? m.top : back);
      }
  return out;
}

/** Bevelled box centred on (cx, cy) with size (sx, sy) from z0 to z1. */
export function block(
  cx: number,
  cy: number,
  z0: number,
  sx: number,
  sy: number,
  z1: number,
  bevel: number,
  mat: Material | BoxMaterials,
): Mesh {
  return bevelBox([cx - sx / 2, cy - sy / 2, z0], [cx + sx / 2, cy + sy / 2, z1], bevel, mat);
}

/**
 * Extrudes a convex outline drawn in the plane through `origin` spanned by unit axes `u`, `v`
 * (outline points are `[u, v]`) by `depth` along `u x v`. Used for signboards, gables, brackets.
 */
export function extrude(
  outline: ReadonlyArray<readonly [number, number]>,
  origin: Vec3,
  u: Vec3,
  v: Vec3,
  depth: number,
  face: Material,
  side: Material = face,
): Mesh {
  const w = norm(cross(u, v));
  const at = (p: readonly [number, number], d: number): Vec3 =>
    add(origin, add(add(scale(u, p[0]), scale(v, p[1])), scale(w, d)));
  const front = outline.map((p) => at(p, depth));
  const backPts = outline.map((p) => at(p, 0));
  const out: Mesh = [];
  for (let i = 1; i + 1 < outline.length; i++) {
    out.push({ v: [front[0]!, front[i]!, front[i + 1]!], material: face });
    out.push({ v: [backPts[0]!, backPts[i + 1]!, backPts[i]!], material: face });
  }
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    out.push(
      { v: [backPts[i]!, backPts[j]!, front[j]!], material: side },
      { v: [backPts[i]!, front[j]!, front[i]!], material: side },
    );
  }
  return out;
}

/**
 * Assigns smooth normals by welding coincident vertices and averaging the area-weighted normals
 * of faces that meet at less than `creaseDeg`. Triangles that already carry normals are kept.
 */
export function autoSmooth(mesh: Mesh, creaseDeg = 50): Mesh {
  const creaseCos = Math.cos((creaseDeg * Math.PI) / 180);
  const key = (p: Vec3): string =>
    `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`;
  const faceN = mesh.map((t) => {
    const n = cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]));
    return n;
  });
  // Orient faces consistently outward-ish is impossible in general; average |n| with sign fixed
  // per vertex against the first face to keep folded thin parts from cancelling.
  const groups = new Map<string, number[]>();
  mesh.forEach((t, i) => {
    if (t.n) return;
    for (const p of t.v) {
      const k = key(p);
      const list = groups.get(k);
      if (list) list.push(i);
      else groups.set(k, [i]);
    }
  });
  return mesh.map((t, i) => {
    if (t.n) return t;
    const own = norm(faceN[i]!);
    const n = t.v.map((p) => {
      let acc: Vec3 = [0, 0, 0];
      for (const j of groups.get(key(p)) ?? []) {
        const fn = faceN[j]!;
        const fnn = norm(fn);
        const c = dot(fnn, own);
        if (Math.abs(c) < creaseCos) continue;
        acc = add(acc, scale(fn, c < 0 ? -1 : 1));
      }
      return dot(acc, acc) > 0 ? norm(acc) : own;
    }) as unknown as Triangle['n'];
    return { ...t, n };
  });
}

/** Merges meshes into one array (avoids deep spread chains in model code). */
export function merge(...parts: Mesh[]): Mesh {
  const out: Mesh = [];
  for (const p of parts) for (const t of p) out.push(t);
  return out;
}
