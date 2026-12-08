import { rotateOffset } from '../../src/render/projection';

export type Vec3 = readonly [number, number, number];

/** Surface appearance: a colour ramp indexed by light level, optionally overridden per pixel. */
export interface Material {
  ramp: readonly number[];
  /** Fixed ramp level that ignores lighting. */
  fixedLevel?: number;
  /** Added to the computed light level before clamping. */
  levelBias?: number;
  /** World sprite surface response. Unspecified surfaces get a subtle painted finish. */
  finish?: 'paint' | 'metal' | 'wood' | 'masonry' | 'glass';
  /** Picks the palette index for a pixel from its model-space position and light level. */
  shader?: (p: Vec3, level: number) => number;
  /**
   * Optional true 24-bit base colour shader in world sprite space (`Sprite.rgba`).
   * Receives model-space position `p`, facing unit normal `normal`, sun dot product `ndotl`,
   * and discrete light level `level`, returning `[r, g, b]` in 0..255 or `null` to skip the pixel
   * (enabling feathery alpha-cutout silhouettes such as leaves and pine needles).
   * World lighting (warm top-left sun, cool shadow hue shift, specular, crevice AO) is still
   * applied by the rasterizer unless `fixedLevel !== undefined` or `selfLitRgb` is true.
   */
  rgbShader?: (
    p: Vec3,
    normal: Vec3,
    ndotl: number,
    level: number,
  ) => readonly [number, number, number] | null;
  /**
   * When true alongside `rgbShader`, the shader computes its own smooth 3D directional lighting
   * (preventing flat-triangle faceting on organic foliage canopies) while still receiving crevice
   * ambient occlusion and soft silhouette edge shading.
   */
  selfLitRgb?: boolean;
  /**
   * When true, `rgbShader` receives the triangle's object-space texture point (`Triangle.o`,
   * stamped by `stampObjectSpace` before posing, levelling and camera rotation) and that
   * triangle's object-space face normal instead of the camera-space position and normal, so
   * procedural textures stay glued to the model across frames and camera views.
   */
  objectSpace?: boolean;
}

export interface Triangle {
  v: readonly [Vec3, Vec3, Vec3];
  material: Material;
  /** Optional per-vertex unit normals for smooth (Phong-interpolated) shading of curved surfaces. */
  n?: readonly [Vec3, Vec3, Vec3];
  /** Optional per-vertex object-space texture coordinates, preserved by every transform. */
  o?: readonly [Vec3, Vec3, Vec3];
  /** Optional per-vertex baked ambient occlusion (1 = open sky, 0 = fully occluded). */
  ao?: readonly [number, number, number];
}

/** Copies a triangle's optional vertex attributes onto `out`, transforming normals with `normalFn`. */
function withAttributes(
  source: Triangle,
  out: Triangle,
  normalFn?: (n: Vec3, at: Vec3) => Vec3,
): Triangle {
  if (source.n)
    out.n = (normalFn
      ? source.n.map((n, k) => normalFn(n, source.v[k]!))
      : source.n) as unknown as Triangle['n'];
  if (source.o) out.o = source.o;
  if (source.ao) out.ao = source.ao;
  return out;
}

function normalize3(p: Vec3): Vec3 {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
}

/** Records each vertex's current position as its object-space texture coordinate (if unset). */
export function stampObjectSpace(mesh: Mesh): Mesh {
  for (const t of mesh) if (!t.o) t.o = t.v;
  return mesh;
}

export type Mesh = Triangle[];

export function material(
  rampIndices: readonly number[],
  options: Partial<Material> = {},
): Material {
  return { ramp: rampIndices, ...options };
}

export function quad(points: readonly [Vec3, Vec3, Vec3, Vec3], mat: Material): Mesh {
  return [
    { v: [points[0], points[1], points[2]], material: mat },
    { v: [points[0], points[2], points[3]], material: mat },
  ];
}

export function polygon(points: readonly Vec3[], mat: Material): Mesh {
  const out: Mesh = [];
  for (let i = 1; i + 1 < points.length; i++)
    out.push({ v: [points[0], points[i], points[i + 1]], material: mat });
  return out;
}

export interface BoxMaterials {
  top: Material;
  /** Face facing +y (the left visible side). */
  left: Material;
  /** Face facing +x (the right visible side). */
  right: Material;
  back?: Material;
}

/** Axis-aligned box; all six faces so it stays correct when rotated. */
export function box(min: Vec3, max: Vec3, mat: Material | BoxMaterials): Mesh {
  const m = 'ramp' in mat ? { top: mat, left: mat, right: mat, back: mat } : mat;
  const back = m.back ?? m.right;
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  return [
    ...quad(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      m.top,
    ),
    ...quad(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      back,
    ),
    ...quad(
      [
        [x0, y0, z0],
        [x0, y1, z0],
        [x0, y1, z1],
        [x0, y0, z1],
      ],
      back,
    ),
    ...quad(
      [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
      m.right,
    ),
    ...quad(
      [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      m.left,
    ),
    ...quad(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      back,
    ),
  ];
}

/** Regular prism with a vertical axis; `radius` may differ at the two ends to make cones. */
export function cylinder(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius0: number,
  radius1: number,
  segments: number,
  mat: Material,
  options: { capTop?: boolean; capBottom?: boolean; phase?: number } = {},
): Mesh {
  const out: Mesh = [];
  const phase = options.phase ?? 0;
  const ring = (r: number, z: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = phase + (i / segments) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z] as Vec3;
    });
  const low = ring(radius0, z0);
  const high = ring(radius1, z1);
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(...quad([low[i], low[j], high[j], high[i]], mat));
  }
  if (options.capTop !== false && radius1 > 0) out.push(...polygon(high, mat));
  if (options.capBottom) out.push(...polygon(low, mat));
  return out;
}

/** Extrudes a sequence of cross-section points between two centre-line stations. */
export function loft(sectionA: readonly Vec3[], sectionB: readonly Vec3[], mat: Material): Mesh {
  const out: Mesh = [];
  const n = sectionA.length;
  for (let i = 0; i < n - 1; i++)
    out.push(...quad([sectionA[i], sectionA[i + 1], sectionB[i + 1], sectionB[i]], mat));
  return out;
}

export function translateMesh(mesh: Mesh, dx: number, dy: number, dz: number): Mesh {
  return mesh.map((t) =>
    withAttributes(t, {
      material: t.material,
      v: t.v.map((p) => [p[0] + dx, p[1] + dy, p[2] + dz] as Vec3) as unknown as Triangle['v'],
    }),
  );
}

/** Rotates around the vertical axis by quarter turns in the sense of the renderer's camera rotation. */
export function rotatePoint(p: Vec3, quarterTurns: number): Vec3 {
  const [x, y] = rotateOffset(p[0], p[1], (((quarterTurns % 4) + 4) % 4) as 0 | 1 | 2 | 3);
  return [x, y, p[2]];
}

export function rotateMesh(mesh: Mesh, quarterTurns: number): Mesh {
  if (((quarterTurns % 4) + 4) % 4 === 0) return mesh;
  return mesh.map((t) =>
    withAttributes(
      t,
      {
        material: t.material,
        v: t.v.map((p) => rotatePoint(p, quarterTurns)) as unknown as Triangle['v'],
      },
      (n) => rotatePoint(n, quarterTurns),
    ),
  );
}

/**
 * Model-space z for models authored in physical tile units: a height level is 16px while a tile is
 * 64px wide, so one tile of physical height spans this many levels in the dimetric view.
 */
export const PHYSICAL_Z = 39.19 / 16;

/**
 * Applies `fn` to every vertex. Smooth normals follow the inverse transpose of `fn`'s local
 * Jacobian (estimated by finite differences), so they stay correct under rotation and scaling.
 */
export function mapMesh(mesh: Mesh, fn: (p: Vec3) => Vec3): Mesh {
  const e = 1e-4;
  const normalFn = (n: Vec3, at: Vec3): Vec3 => {
    const base = fn(at);
    const col = (axis: 0 | 1 | 2): Vec3 => {
      const q: [number, number, number] = [at[0], at[1], at[2]];
      q[axis] += e;
      const r = fn(q);
      return [(r[0] - base[0]) / e, (r[1] - base[1]) / e, (r[2] - base[2]) / e];
    };
    const a = col(0);
    const b = col(1);
    const c = col(2);
    // Cofactor matrix = det(J) * J^-T; the scale is removed by normalisation.
    const cof = [
      [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]],
      [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]],
      [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    ];
    const det = a[0] * cof[0]![0]! + a[1] * cof[0]![1]! + a[2] * cof[0]![2]!;
    const sign = det < 0 ? -1 : 1;
    return normalize3([
      sign * (cof[0]![0]! * n[0] + cof[1]![0]! * n[1] + cof[2]![0]! * n[2]),
      sign * (cof[0]![1]! * n[0] + cof[1]![1]! * n[1] + cof[2]![1]! * n[2]),
      sign * (cof[0]![2]! * n[0] + cof[1]![2]! * n[1] + cof[2]![2]! * n[2]),
    ]);
  };
  return mesh.map((t) =>
    withAttributes(
      t,
      { material: t.material, v: t.v.map(fn) as unknown as Triangle['v'] },
      normalFn,
    ),
  );
}

/** Converts a mesh authored in physical tile units to height levels. */
export function physicalToLevels(mesh: Mesh): Mesh {
  return mapMesh(mesh, (p) => [p[0], p[1], p[2] * PHYSICAL_Z]);
}

/** Rotates by `angle` radians around the vertical axis through (cx, cy). */
export function rotateZ(mesh: Mesh, angle: number, cx = 0, cy = 0): Mesh {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return mapMesh(mesh, (p) => {
    const x = p[0] - cx;
    const y = p[1] - cy;
    return [cx + x * c - y * s, cy + x * s + y * c, p[2]];
  });
}

/** Rotates in the x-z plane (around an axis parallel to y) through (cx, cz). */
export function rotateY(mesh: Mesh, angle: number, cx: number, cz: number): Mesh {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return mapMesh(mesh, (p) => {
    const x = p[0] - cx;
    const z = p[2] - cz;
    return [cx + x * c + z * s, p[1], cz - x * s + z * c];
  });
}

/** Rotates in the y-z plane (around an axis parallel to x) through (cy, cz). */
export function rotateX(mesh: Mesh, angle: number, cy: number, cz: number): Mesh {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return mapMesh(mesh, (p) => {
    const y = p[1] - cy;
    const z = p[2] - cz;
    return [p[0], cy + y * c - z * s, cz + y * s + z * c];
  });
}

/** Bar with a rectangular cross-section running from `a` to `b`. */
export function beam(a: Vec3, b: Vec3, width: number, mat: Material, depth = width): Mesh {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = Math.hypot(...d);
  const dir: Vec3 = [d[0] / length, d[1] / length, d[2] / length];
  const reference: Vec3 = Math.abs(dir[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1];
  const cross = (p: Vec3, q: Vec3): Vec3 => [
    p[1] * q[2] - p[2] * q[1],
    p[2] * q[0] - p[0] * q[2],
    p[0] * q[1] - p[1] * q[0],
  ];
  const norm = (p: Vec3): Vec3 => {
    const l = Math.hypot(...p);
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const u = norm(cross(dir, reference));
  const v = norm(cross(dir, u));
  const corner = (base: Vec3, su: number, sv: number): Vec3 => [
    base[0] + (u[0] * su * width + v[0] * sv * depth) / 2,
    base[1] + (u[1] * su * width + v[1] * sv * depth) / 2,
    base[2] + (u[2] * su * width + v[2] * sv * depth) / 2,
  ];
  const ring = (base: Vec3): Vec3[] => [
    corner(base, -1, -1),
    corner(base, 1, -1),
    corner(base, 1, 1),
    corner(base, -1, 1),
  ];
  const ra = ring(a);
  const rb = ring(b);
  const out: Mesh = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(...quad([ra[i], ra[j], rb[j], rb[i]], mat));
  }
  out.push(...quad([ra[0], ra[1], ra[2], ra[3]], mat), ...quad([rb[0], rb[1], rb[2], rb[3]], mat));
  return out;
}

/** Box centred at (cx, cy) with a footprint of `length` x `width`, rotated by `heading`. */
export function orientedBox(
  cx: number,
  cy: number,
  z0: number,
  length: number,
  width: number,
  height: number,
  heading: number,
  mat: Material | BoxMaterials,
): Mesh {
  return rotateZ(
    box([cx - length / 2, cy - width / 2, z0], [cx + length / 2, cy + width / 2, z0 + height], mat),
    heading,
    cx,
    cy,
  );
}

/** Clips triangles to the vertical prism `minX <= x <= maxX`, `minY <= y <= maxY`. */
export function clipMesh(mesh: Mesh, minX: number, maxX: number, minY: number, maxY: number): Mesh {
  const planes: ReadonlyArray<readonly [axis: 0 | 1, sign: 1 | -1, limit: number]> = [
    [0, 1, minX],
    [0, -1, maxX],
    [1, 1, minY],
    [1, -1, maxY],
  ];
  const out: Mesh = [];
  // Clip vertex: position followed by optional normal, texture point and occlusion, flattened.
  type ClipVertex = number[];
  const lerp = (a: ClipVertex, b: ClipVertex, t: number): ClipVertex =>
    a.map((value, k) => value + (b[k]! - value) * t);
  for (const triangle of mesh) {
    const { n, o, ao } = triangle;
    const [ta, tb, tc] = triangle.v;
    // Reject triangles wholly outside one plane before allocating anything.
    if (
      (ta[0] < minX && tb[0] < minX && tc[0] < minX) ||
      (ta[0] > maxX && tb[0] > maxX && tc[0] > maxX) ||
      (ta[1] < minY && tb[1] < minY && tc[1] < minY) ||
      (ta[1] > maxY && tb[1] > maxY && tc[1] > maxY)
    )
      continue;
    const inside = triangle.v.every(
      (p) => p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY,
    );
    if (inside) {
      out.push(triangle);
      continue;
    }
    let polygon: ClipVertex[] = triangle.v.map((p, k) => [
      ...p,
      ...(n ? n[k]! : []),
      ...(o ? o[k]! : []),
      ...(ao ? [ao[k]!] : []),
    ]);
    for (const [axis, sign, limit] of planes) {
      const next: ClipVertex[] = [];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i]!;
        const b = polygon[(i + 1) % polygon.length]!;
        const da = (a[axis]! - limit) * sign;
        const db = (b[axis]! - limit) * sign;
        if (da >= 0) next.push(a);
        if (da >= 0 !== db >= 0) next.push(lerp(a, b, da / (da - db)));
      }
      polygon = next;
      if (polygon.length < 3) break;
    }
    const pos = (c: ClipVertex): Vec3 => [c[0]!, c[1]!, c[2]!];
    let offset = 3;
    const nAt = n ? offset : -1;
    if (n) offset += 3;
    const oAt = o ? offset : -1;
    if (o) offset += 3;
    const aoAt = ao ? offset : -1;
    const slice = (c: ClipVertex, at: number): Vec3 => [c[at]!, c[at + 1]!, c[at + 2]!];
    for (let i = 1; i + 1 < polygon.length; i++) {
      const corners = [polygon[0]!, polygon[i]!, polygon[i + 1]!];
      const tri: Triangle = {
        v: corners.map(pos) as unknown as Triangle['v'],
        material: triangle.material,
      };
      if (nAt >= 0)
        tri.n = corners.map((c) => normalize3(slice(c, nAt))) as unknown as Triangle['n'];
      if (oAt >= 0) tri.o = corners.map((c) => slice(c, oAt)) as unknown as Triangle['o'];
      if (aoAt >= 0) tri.ao = corners.map((c) => c[aoAt]!) as unknown as Triangle['ao'];
      out.push(tri);
    }
  }
  return out;
}
