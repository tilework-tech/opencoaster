/** Shared construction details for detailed sprite models: fasteners, rails, beams, stairs, bulbs. */
import { rotateY, translateMesh, stampObjectSpace } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bakeAo, bakedAoEnabled } from './ao';
import type { AoOptions } from './ao';
import { add, bevelBox, lathe, modelDetail, norm, rod, scale, sub, tube } from './geom';

/** Hex bolt head (with washer) on a surface facing `axis` ('z' up, 'x' or 'y' sideways, signed). */
export function bolt(
  at: Vec3,
  mat: Material,
  size = 0.012,
  axis: 'z' | 'x' | '-x' | 'y' | '-y' = 'z',
): Mesh {
  if (modelDetail() < 1) return [];
  const head = lathe(
    [
      [size * 1.3, 0],
      [size * 1.3, size * 0.2],
      [size, size * 0.25],
      [size, size * 0.9],
    ],
    mat,
    { segments: 6, crease: 30 },
  );
  let m: Mesh = head;
  if (axis === 'x') m = rotateY(head, Math.PI / 2, 0, 0);
  else if (axis === '-x') m = rotateY(head, -Math.PI / 2, 0, 0);
  else if (axis === 'y' || axis === '-y')
    m = head.map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], axis === 'y' ? p[2] : -p[2], p[1]] as Vec3) as unknown as typeof t.v,
      ...(t.n
        ? {
            n: t.n.map(
              (p) => [p[0], axis === 'y' ? p[2] : -p[2], p[1]] as Vec3,
            ) as unknown as typeof t.n,
          }
        : {}),
    }));
  return translateMesh(m, at[0], at[1], at[2]);
}

/** Row of `count` bolts evenly spaced from `a` to `b`. */
export function boltRow(
  a: Vec3,
  b: Vec3,
  count: number,
  mat: Material,
  size = 0.011,
  axis: Parameters<typeof bolt>[3] = 'z',
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    out.push(
      ...bolt(
        [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
        mat,
        size,
        axis,
      ),
    );
  }
  return out;
}

/** Rolled-steel I-beam from `a` to `b` (horizontal or sloped), web vertical, flanges `w` wide. */
export function iBeam(a: Vec3, b: Vec3, h: number, w: number, mat: Material): Mesh {
  const d = sub(b, a);
  const len = Math.hypot(d[0], d[1]);
  const ang = Math.atan2(d[1], d[0]);
  const rise = d[2];
  const f = Math.max(0.006, h * 0.16);
  const web = Math.max(0.006, w * 0.22);
  const local: Mesh = [
    ...bevelBox([0, -w / 2, h / 2 - f], [len, w / 2, h / 2], f * 0.3, mat),
    ...bevelBox([0, -w / 2, -h / 2], [len, w / 2, -h / 2 + f], f * 0.3, mat),
    ...bevelBox([0, -web / 2, -h / 2 + f], [len, web / 2, h / 2 - f], 0, mat),
  ];
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return local.map((t) => ({
    ...t,
    v: t.v.map((p) => {
      const z = p[2] + (rise * p[0]) / (len || 1);
      return [a[0] + p[0] * c - p[1] * s, a[1] + p[0] * s + p[1] * c, a[2] + z] as Vec3;
    }) as unknown as typeof t.v,
  }));
}

/** Tubular handrail along `points` on posts every `spacing`, with a mid rail. */
export function railing(
  points: readonly Vec3[],
  height: number,
  mat: Material,
  options: { spacing?: number; r?: number; mid?: boolean } = {},
): Mesh {
  const r = options.r ?? 0.009;
  const spacing = options.spacing ?? 0.22;
  const out: Mesh = [];
  const top = points.map((p) => add(p, [0, 0, height]));
  out.push(...tube(top, r * 1.2, mat, { sides: 6 }));
  if (options.mid !== false)
    out.push(
      ...tube(
        points.map((p) => add(p, [0, 0, height * 0.5])),
        r * 0.8,
        mat,
        { sides: 5 },
      ),
    );
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(...sub(b, a)) / spacing));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const p = add(a, scale(sub(b, a), k / n));
      out.push(...rod(p, add(p, [0, 0, height]), r, mat, 6));
    }
  }
  return out;
}

/** Straight stair flight from `foot` rising `rise` over `run` along unit direction `dir` (x or y). */
export function stairs(
  foot: Vec3,
  dir: Vec3,
  width: number,
  run: number,
  rise: number,
  steps: number,
  tread: Material,
  stringer: Material,
): Mesh {
  const out: Mesh = [];
  const side: Vec3 = norm([-dir[1], dir[0], 0]);
  const stepRun = run / steps;
  const stepRise = rise / steps;
  for (let i = 0; i < steps; i++) {
    const c = add(foot, add(scale(dir, stepRun * (i + 0.5)), [0, 0, stepRise * (i + 1)]));
    const half = add(scale(side, width / 2), scale(dir, stepRun * 0.55));
    const lo: Vec3 = [
      Math.min(c[0] - half[0], c[0] + half[0]),
      Math.min(c[1] - half[1], c[1] + half[1]),
      c[2] - stepRise * 0.35,
    ];
    const hi: Vec3 = [
      Math.max(c[0] - half[0], c[0] + half[0]),
      Math.max(c[1] - half[1], c[1] + half[1]),
      c[2],
    ];
    out.push(...bevelBox(lo, hi, 0.004, tread));
  }
  for (const s of [-1, 1]) {
    const off = scale(side, (width / 2 + 0.008) * s);
    out.push(
      ...tube(
        [add(foot, off), add(add(foot, scale(dir, run)), add(off, [0, 0, rise]))],
        0.012,
        stringer,
        { sides: 4 },
      ),
    );
  }
  return out;
}

/** Small round lamp bulb (smooth, self-lit material expected). */
export function bulb(at: Vec3, r: number, mat: Material): Mesh {
  return lathe(
    [
      [0, -r],
      [r, -r * 0.3],
      [r * 0.8, r * 0.6],
      [0, r],
    ],
    mat,
    { cx: at[0], cy: at[1], segments: 5, capTop: false },
  ).map((t) => ({
    ...t,
    v: t.v.map((p) => [p[0], p[1], p[2] + at[2]] as Vec3) as unknown as typeof t.v,
  }));
}

/**
 * Finalises a detailed model: records object-space texture coordinates for parts not already
 * stamped and bakes ambient occlusion into the vertices.
 */
export function finish(mesh: Mesh, ao: AoOptions | false = {}): Mesh {
  stampObjectSpace(mesh);
  return ao === false ? mesh : bakeAo(mesh, ao);
}

/** Stamps a part in its local frame so its textures move with it when posed. */
export function part(mesh: Mesh): Mesh {
  return stampObjectSpace(mesh);
}

/**
 * Real-time level of detail. Sprite bakes (detail 1) get the mesh unchanged. Otherwise the mesh is
 * split into connected parts (triangles sharing a vertex position). Parts smaller than
 * `MICRO_PART` (bolts, bulbs, lacing, letters) are dropped first, smallest first; if the mesh is
 * still over `budget`, touching parts are grouped into assemblies (a seat, a horse, a lantern) and
 * whole assemblies are dropped, smallest first, so nothing is left floating. A 3D view keeps the
 * silhouette-defining members (rims, spokes, walls, roofs). Ties keep authoring order.
 */
export function realtimeLod(mesh: Mesh, budget: number): Mesh {
  if (modelDetail() >= 1 || mesh.length <= budget) return mesh;
  const comp = components(mesh.length, (union) => {
    const owner = new Map<string, number>();
    mesh.forEach((t, i) => {
      for (const p of t.v) {
        const k = `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)},${Math.round(p[2] * 2000)}`;
        const o = owner.get(k);
        if (o === undefined) owner.set(k, i);
        else union(o, i);
      }
    });
  });
  const parts = boxesOf(mesh, comp);
  let total = mesh.length;
  const dropped = new Set<number>();
  for (const p of [...parts.values()].sort((a, b) => a.size - b.size || a.first - b.first)) {
    if (total <= budget || p.size >= MICRO_PART) break;
    dropped.add(p.id);
    total -= p.count;
  }
  if (total > budget) {
    // Group the surviving parts whose (slightly padded) boxes overlap into assemblies.
    const alive = [...parts.values()].filter((p) => !dropped.has(p.id));
    const pad = 0.012;
    const asm = components(alive.length, (union) => {
      for (let i = 0; i < alive.length; i++)
        for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i]!;
          const b = alive[j]!;
          // Structural members do not glue separate fittings into one assembly.
          if (a.size >= MAX_DROPPED_ASSEMBLY || b.size >= MAX_DROPPED_ASSEMBLY) continue;
          if (
            a.min[0]! - pad <= b.max[0]! &&
            b.min[0]! - pad <= a.max[0]! &&
            a.min[1]! - pad <= b.max[1]! &&
            b.min[1]! - pad <= a.max[1]! &&
            a.min[2]! - pad <= b.max[2]! &&
            b.min[2]! - pad <= a.max[2]!
          )
            union(i, j);
        }
    });
    const groups = new Map<
      number,
      { ids: number[]; count: number; first: number; min: number[]; max: number[] }
    >();
    alive.forEach((p, i) => {
      const r = asm(i);
      let g = groups.get(r);
      if (!g) {
        g = { ids: [], count: 0, first: p.first, min: [...p.min], max: [...p.max] };
        groups.set(r, g);
      }
      g.ids.push(p.id);
      g.count += p.count;
      for (let k = 0; k < 3; k++) {
        g.min[k] = Math.min(g.min[k]!, p.min[k]!);
        g.max[k] = Math.max(g.max[k]!, p.max[k]!);
      }
    });
    const ranked = [...groups.values()]
      .map((g) => ({
        ...g,
        size: Math.hypot(g.max[0]! - g.min[0]!, g.max[1]! - g.min[1]!, g.max[2]! - g.min[2]!),
      }))
      .sort((a, b) => a.size - b.size || a.first - b.first);
    for (const g of ranked) {
      if (total <= budget || g.size >= MAX_DROPPED_ASSEMBLY) break;
      for (const id of g.ids) dropped.add(id);
      total -= g.count;
    }
  }
  return mesh.filter((_, i) => !dropped.has(comp(i)));
}

/** Parts below this bounding-box diagonal (tile units) are fine detail. */
const MICRO_PART = 0.07;
/** Assemblies at least this large are structure and are never dropped. */
const MAX_DROPPED_ASSEMBLY = 0.9;

/** Union-find over `n` items; returns the root lookup after `link` has unioned items. */
function components(
  n: number,
  link: (union: (a: number, b: number) => void) => void,
): (i: number) => number {
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  link((a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  });
  return find;
}

function boxesOf(
  mesh: Mesh,
  comp: (i: number) => number,
): Map<
  number,
  { id: number; min: number[]; max: number[]; count: number; first: number; size: number }
> {
  const out = new Map<
    number,
    { id: number; min: number[]; max: number[]; count: number; first: number; size: number }
  >();
  mesh.forEach((t, i) => {
    const r = comp(i);
    let b = out.get(r);
    if (!b) {
      b = {
        id: r,
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
        count: 0,
        first: i,
        size: 0,
      };
      out.set(r, b);
    }
    b.count++;
    for (const p of t.v)
      for (let k = 0; k < 3; k++) {
        if (p[k]! < b.min[k]!) b.min[k] = p[k]!;
        if (p[k]! > b.max[k]!) b.max[k] = p[k]!;
      }
  });
  for (const b of out.values())
    b.size = Math.hypot(b.max[0]! - b.min[0]!, b.max[1]! - b.min[1]!, b.max[2]! - b.min[2]!);
  return out;
}

const memoStore = new Map<string, Mesh>();

/**
 * Builds a model once per key and bake setting and returns a shallow copy (callers may append to
 * the array, e.g. riders), so the sprite generator does not re-bake the same model for every
 * facing, camera view and coaster family.
 */
export function memoModel(key: string, build: () => Mesh): Mesh {
  const k = `${key}|${modelDetail()}|${bakedAoEnabled() ? 1 : 0}`;
  let mesh = memoStore.get(k);
  if (!mesh) {
    mesh = build();
    memoStore.set(k, mesh);
  }
  return [...mesh];
}
