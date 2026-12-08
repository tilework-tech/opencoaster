/**
 * Baked ambient occlusion for sprite models. The mesh is voxelised, large triangles are split so
 * occlusion varies across walls and decks, and every vertex casts a fixed fan of cosine-weighted
 * rays through the voxel grid (the ground plane z = 0 also blocks rays). The result is stored per
 * vertex in `Triangle.ao` and interpolated by the rasterizer, darkening crevices, undersides,
 * interiors and ground contact the way a path-traced miniature would.
 */
import type { Mesh, Triangle, Vec3 } from '../../mesh';
import { add, cross, dot, lerp3, norm, scale, sub } from './geom';

export interface AoOptions {
  /** Voxel edge length in tile units. */
  cell?: number;
  /** Longest triangle edge kept before splitting, in tile units. */
  maxEdge?: number;
  /** Ray length in tile units. */
  reach?: number;
  /** Strength multiplier (1 = physical estimate). */
  strength?: number;
}

let enabled = false;

/**
 * Turns the AO bake on for this process. The sprite generator and review tools enable it once at
 * start-up, before any model is built (models cache their baked meshes); everywhere else (the
 * in-browser 3D POV, which reuses these builders, and unit tests) `bakeAo` is a no-op that returns
 * the mesh unchanged, so no ray casting runs at game load.
 */
export function setBakedAo(on: boolean): void {
  enabled = on;
}

/** Whether `bakeAo` currently bakes (see `setBakedAo`). */
export function bakedAoEnabled(): boolean {
  return enabled;
}

const RAYS: Vec3[] = (() => {
  // 20 cosine-distributed directions about +z (Fibonacci spiral on the disc, lifted to the hemisphere).
  const out: Vec3[] = [];
  const count = 20;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count);
    const a = i * golden;
    out.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(Math.max(0, 1 - r * r))]);
  }
  return out;
})();

function lerpTri(t: Triangle, a: number, b: number): { v: Vec3; n?: Vec3; o?: Vec3 } {
  return {
    v: lerp3(t.v[a]!, t.v[b]!, 0.5),
    ...(t.n ? { n: norm(lerp3(t.n[a]!, t.n[b]!, 0.5)) } : {}),
    ...(t.o ? { o: lerp3(t.o[a]!, t.o[b]!, 0.5) } : {}),
  };
}

function split(mesh: Mesh, maxEdge: number): Mesh {
  const out: Mesh = [];
  const stack = [...mesh];
  const max2 = maxEdge * maxEdge;
  while (stack.length) {
    const t = stack.pop()!;
    if (!t.v.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])))
      continue;
    const l = [0, 1, 2].map((k) => {
      const d = sub(t.v[(k + 1) % 3]!, t.v[k]!);
      return dot(d, d);
    });
    const longest = l[0]! >= l[1]! && l[0]! >= l[2]! ? 0 : l[1]! >= l[2]! ? 1 : 2;
    // Thin slivers (rods, rails, trims) gain nothing from splitting along their length.
    const area = Math.hypot(...cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]))) / 2;
    const altitude = (2 * area) / Math.sqrt(l[longest]!);
    if (l[longest]! <= max2 || altitude < maxEdge * 0.3) {
      out.push(t);
      continue;
    }
    const a = longest;
    const b = (a + 1) % 3;
    const c = (a + 2) % 3;
    const m = lerpTri(t, a, b);
    const make = (i0: number | 'm', i1: number | 'm', i2: number | 'm'): Triangle => {
      const g = (i: number | 'm', f: 'v' | 'n' | 'o'): Vec3 =>
        i === 'm' ? (m[f] as Vec3) : (t[f] as readonly Vec3[])[i]!;
      const tri: Triangle = { v: [g(i0, 'v'), g(i1, 'v'), g(i2, 'v')], material: t.material };
      if (t.n) tri.n = [g(i0, 'n'), g(i1, 'n'), g(i2, 'n')];
      if (t.o) tri.o = [g(i0, 'o'), g(i1, 'o'), g(i2, 'o')];
      return tri;
    };
    stack.push(make(a, 'm', c), make('m', b, c));
  }
  return out;
}

/** Returns a copy of `mesh` (split where needed) with per-vertex ambient occlusion baked in. */
export function bakeAo(mesh: Mesh, options: AoOptions = {}): Mesh {
  if (!enabled) return mesh;
  const cell = options.cell ?? 0.025;
  const reach = options.reach ?? 0.45;
  const strength = options.strength ?? 1;
  const tris = split(mesh, options.maxEdge ?? 0.12);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const t of tris)
    for (const p of t.v) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
      if (p[2] > maxZ) maxZ = p[2];
    }
  minX -= cell;
  minY -= cell;
  minZ -= cell;
  const nx = Math.ceil((maxX - minX) / cell) + 2;
  const ny = Math.ceil((maxY - minY) / cell) + 2;
  const nz = Math.ceil((maxZ - minZ) / cell) + 2;
  const grid = new Uint8Array(nx * ny * nz);
  const mark = (p: Vec3): void => {
    const i = Math.floor((p[0] - minX) / cell);
    const j = Math.floor((p[1] - minY) / cell);
    const k = Math.floor((p[2] - minZ) / cell);
    if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) grid[(k * ny + j) * nx + i] = 1;
  };
  // Rasterise every triangle into the grid by dense barycentric sampling.
  for (const t of tris) {
    const [a, b, c] = t.v;
    const e = Math.max(
      Math.hypot(...sub(b, a)),
      Math.hypot(...sub(c, a)),
      Math.hypot(...sub(c, b)),
    );
    const steps = Math.max(1, Math.ceil(e / (cell * 0.5)));
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const u = i / steps;
        const v = j / steps;
        mark(add(add(scale(a, 1 - u - v), scale(b, u)), scale(c, v)));
      }
  }
  const solid = (p: Vec3): boolean => {
    if (p[2] < 0) return true;
    const i = Math.floor((p[0] - minX) / cell);
    const j = Math.floor((p[1] - minY) / cell);
    const k = Math.floor((p[2] - minZ) / cell);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return false;
    return grid[(k * ny + j) * nx + i] === 1;
  };
  const visibility = (p: Vec3, n: Vec3): number => {
    const ref: Vec3 = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const tu = norm(cross(n, ref));
    const tv = cross(n, tu);
    const start = add(p, scale(n, cell * 1.6));
    let open = 0;
    for (const r of RAYS) {
      const d = add(add(scale(tu, r[0]), scale(tv, r[1])), scale(n, r[2]));
      let hit = 0;
      for (let s = cell * 0.9; s <= reach; s += cell * 0.9) {
        if (solid(add(start, scale(d, s)))) {
          // Nearby hits occlude fully, distant ones partially.
          hit = 1 - (s / reach) * 0.55;
          break;
        }
      }
      open += 1 - hit;
    }
    return open / RAYS.length;
  };
  const cache = new Map<string, number>();
  const aoAt = (p: Vec3, n: Vec3 | undefined, face: Vec3): number => {
    const key = `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)},${Math.round(p[2] * 1e3)},${n ? `${Math.round(n[0] * 20)},${Math.round(n[1] * 20)},${Math.round(n[2] * 20)}` : `f${Math.round(face[0] * 20)},${Math.round(face[1] * 20)},${Math.round(face[2] * 20)}`}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    // Authored smooth normals point outward; flat faces have arbitrary winding, so take the more
    // open of the two sides.
    const vis = n
      ? visibility(p, n)
      : Math.max(visibility(p, face), visibility(p, scale(face, -1)));
    const ao = Math.max(0, Math.min(1, 1 - (1 - vis) * strength));
    cache.set(key, ao);
    return ao;
  };
  return tris.map((t) => {
    const face = norm(cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0])));
    return {
      ...t,
      ao: [0, 1, 2].map((k) => aoAt(t.v[k]!, t.n?.[k], face)) as unknown as Triangle['ao'],
    };
  });
}
