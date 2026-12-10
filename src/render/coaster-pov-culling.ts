/**
 * Conservative view-frustum culling for the Coaster Cam WebGL2 renderer.
 *
 * Static meshes are split into consecutive blocks of triangles with one world-space bounding
 * box each. A frame draws only the blocks that may touch the frustum, in buffer order, so the
 * triangles that reach the rasteriser are a subset of the full draw in the same order. A
 * skipped block lies wholly outside one frustum plane and could not produce fragments, so the
 * image is unchanged.
 */

/** Triangles per culling block. */
export const CULL_BLOCK_TRIANGLES = 256;

/** Floats per block bound: min xyz, max xyz. */
const BOUND_STRIDE = 6;

/**
 * Six frustum planes `(a, b, c, d)` with `a*x + b*y + c*z + d >= 0` inside, normalised so the
 * plane distance is in world units. `m` is a column-major view-projection matrix.
 */
export function frustumPlanes(
  m: Float32Array,
  out: Float64Array = new Float64Array(24),
): Float64Array {
  // Gribb–Hartmann: rows of the matrix combined with the w row.
  const r0 = [m[0]!, m[4]!, m[8]!, m[12]!];
  const r1 = [m[1]!, m[5]!, m[9]!, m[13]!];
  const r2 = [m[2]!, m[6]!, m[10]!, m[14]!];
  const r3 = [m[3]!, m[7]!, m[11]!, m[15]!];
  const rows = [r0, r1, r2];
  let o = 0;
  for (const r of rows) {
    for (const sign of [1, -1]) {
      const a = r3[0]! + sign * r[0]!;
      const b = r3[1]! + sign * r[1]!;
      const c = r3[2]! + sign * r[2]!;
      const d = r3[3]! + sign * r[3]!;
      const len = Math.hypot(a, b, c) || 1;
      out[o++] = a / len;
      out[o++] = b / len;
      out[o++] = c / len;
      out[o++] = d / len;
    }
  }
  return out;
}

/**
 * Bounding boxes of consecutive `CULL_BLOCK_TRIANGLES`-triangle blocks of a non-indexed
 * triangle list whose vertices start with xyz and are `stride` floats apart.
 */
export function buildTriangleBlockBounds(
  vertices: Float32Array,
  vertexCount: number,
  stride: number,
): Float32Array {
  const blockVerts = CULL_BLOCK_TRIANGLES * 3;
  const blocks = Math.ceil(vertexCount / blockVerts);
  const out = new Float32Array(blocks * BOUND_STRIDE);
  for (let b = 0; b < blocks; b++) {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    const end = Math.min(vertexCount, (b + 1) * blockVerts);
    for (let v = b * blockVerts; v < end; v++) {
      const o = v * stride;
      const x = vertices[o]!;
      const y = vertices[o + 1]!;
      const z = vertices[o + 2]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const o = b * BOUND_STRIDE;
    out[o] = minX;
    out[o + 1] = minY;
    out[o + 2] = minZ;
    out[o + 3] = maxX;
    out[o + 4] = maxY;
    out[o + 5] = maxZ;
  }
  return out;
}

/** True when the box may intersect the frustum (it is not wholly behind any plane). */
export function boxInFrustum(
  planes: Float64Array,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  margin: number,
): boolean {
  for (let p = 0; p < 24; p += 4) {
    const a = planes[p]!;
    const b = planes[p + 1]!;
    const c = planes[p + 2]!;
    // Corner furthest along the plane normal
    const x = a >= 0 ? maxX : minX;
    const y = b >= 0 ? maxY : minY;
    const z = c >= 0 ? maxZ : minZ;
    if (a * x + b * y + c * z + planes[p + 3]! < -margin) return false;
  }
  return true;
}

/** True when the sphere may intersect the frustum. */
export function sphereInFrustum(
  planes: Float64Array,
  x: number,
  y: number,
  z: number,
  radius: number,
): boolean {
  for (let p = 0; p < 24; p += 4) {
    if (planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -radius) {
      return false;
    }
  }
  return true;
}

/**
 * Writes `[firstVertex, vertexCount]` pairs for the blocks that may be visible, merging runs
 * separated by at most `maxGapBlocks` hidden blocks (drawing hidden triangles is harmless and
 * saves draw calls). Returns the number of ranges written to `out`.
 */
export function visibleBlockRanges(
  bounds: Float32Array,
  vertexCount: number,
  planes: Float64Array,
  out: Int32Array,
  margin = 0.05,
  maxGapBlocks = 2,
): number {
  const blockVerts = CULL_BLOCK_TRIANGLES * 3;
  const blocks = bounds.length / BOUND_STRIDE;
  let ranges = 0;
  let runStart = -1;
  let runEnd = -1;
  for (let b = 0; b < blocks; b++) {
    const o = b * BOUND_STRIDE;
    if (
      !boxInFrustum(
        planes,
        bounds[o]!,
        bounds[o + 1]!,
        bounds[o + 2]!,
        bounds[o + 3]!,
        bounds[o + 4]!,
        bounds[o + 5]!,
        margin,
      )
    ) {
      continue;
    }
    if (runStart >= 0 && b - runEnd <= maxGapBlocks + 1) {
      runEnd = b;
      continue;
    }
    if (runStart >= 0) {
      out[ranges * 2] = runStart * blockVerts;
      out[ranges * 2 + 1] =
        Math.min(vertexCount, (runEnd + 1) * blockVerts) - runStart * blockVerts;
      ranges++;
    }
    runStart = b;
    runEnd = b;
  }
  if (runStart >= 0) {
    out[ranges * 2] = runStart * blockVerts;
    out[ranges * 2 + 1] = Math.min(vertexCount, (runEnd + 1) * blockVerts) - runStart * blockVerts;
    ranges++;
  }
  return ranges;
}

/** Bounding box `[minX, minY, minZ, maxX, maxY, maxZ]` of xyz vertices `stride` floats apart. */
export function vertexBounds(vertices: Float32Array, stride: number): Float64Array {
  const out = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let o = 0; o + 2 < vertices.length; o += stride) {
    for (let k = 0; k < 3; k++) {
      const c = vertices[o + k]!;
      if (c < out[k]!) out[k] = c;
      if (c > out[k + 3]!) out[k + 3] = c;
    }
  }
  return out;
}

/**
 * World bounding boxes (6 floats each) of a model box placed by each column-major 4×4 matrix
 * in `matrices` (the exact box of the transformed model box).
 */
export function instanceBoxBounds(matrices: Float32Array, model: Float64Array): Float32Array {
  const n = matrices.length / 16;
  const out = new Float32Array(n * BOUND_STRIDE);
  const cx = (model[0]! + model[3]!) * 0.5;
  const cy = (model[1]! + model[4]!) * 0.5;
  const cz = (model[2]! + model[5]!) * 0.5;
  const ex = (model[3]! - model[0]!) * 0.5;
  const ey = (model[4]! - model[1]!) * 0.5;
  const ez = (model[5]! - model[2]!) * 0.5;
  for (let i = 0; i < n; i++) {
    const m = i * 16;
    const o = i * BOUND_STRIDE;
    for (let k = 0; k < 3; k++) {
      const c = matrices[m + k]! * cx + matrices[m + 4 + k]! * cy + matrices[m + 8 + k]! * cz;
      const e =
        Math.abs(matrices[m + k]!) * ex +
        Math.abs(matrices[m + 4 + k]!) * ey +
        Math.abs(matrices[m + 8 + k]!) * ez;
      out[o + k] = c + matrices[m + 12 + k]! - e;
      out[o + 3 + k] = c + matrices[m + 12 + k]! + e;
    }
  }
  return out;
}

/** True when instance box `i` of `bounds` may intersect the frustum. */
export function boundsInFrustum(
  planes: Float64Array,
  bounds: Float32Array,
  i: number,
  margin: number,
): boolean {
  const o = i * BOUND_STRIDE;
  return boxInFrustum(
    planes,
    bounds[o]!,
    bounds[o + 1]!,
    bounds[o + 2]!,
    bounds[o + 3]!,
    bounds[o + 4]!,
    bounds[o + 5]!,
    margin,
  );
}

/**
 * Converts a non-indexed triangle list into unique vertices plus a triangle index in the same
 * order. Vertices are merged only when every float is bit-identical, so each drawn triangle
 * has exactly the attributes it had before and the GPU shades each shared vertex once.
 */
export function indexTriangleList(
  vertices: Float32Array,
  vertexCount: number,
  stride: number,
): { vertices: Float32Array; index: Uint32Array; vertexCount: number } {
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertexCount * stride);
  let cap = 1;
  while (cap < vertexCount * 2) cap <<= 1;
  const table = new Int32Array(cap).fill(-1);
  const mask = cap - 1;
  const unique = new Float32Array(vertexCount * stride);
  const uniqueBits = new Uint32Array(unique.buffer);
  const index = new Uint32Array(vertexCount);
  let count = 0;
  for (let v = 0; v < vertexCount; v++) {
    const o = v * stride;
    let h = 2166136261;
    for (let k = 0; k < stride; k++) h = Math.imul(h ^ bits[o + k]!, 16777619);
    let slot = (h >>> 0) & mask;
    for (;;) {
      const u = table[slot]!;
      if (u < 0) {
        table[slot] = count;
        unique.set(vertices.subarray(o, o + stride), count * stride);
        index[v] = count++;
        break;
      }
      let same = true;
      const uo = u * stride;
      for (let k = 0; k < stride; k++) {
        if (uniqueBits[uo + k] !== bits[o + k]) {
          same = false;
          break;
        }
      }
      if (same) {
        index[v] = u;
        break;
      }
      slot = (slot + 1) & mask;
    }
  }
  return { vertices: unique.slice(0, count * stride), index, vertexCount: count };
}
