import { describe, expect, it } from 'vitest';
import {
  boxInFrustum,
  buildTriangleBlockBounds,
  CULL_BLOCK_TRIANGLES,
  frustumPlanes,
  indexTriangleList,
  instanceBoxBounds,
  sphereInFrustum,
  vertexBounds,
  visibleBlockRanges,
} from './coaster-pov-culling';

/** Column-major perspective × look-down-+Z view at the origin (OpenGL clip space). */
function viewProj(): Float32Array {
  const f = 1 / Math.tan(Math.PI / 6);
  const near = 0.1;
  const far = 100;
  const nf = 1 / (near - far);
  // Camera looks along +Z: view flips Z so the scene sits at negative view-space Z.
  const proj = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += proj[k * 4 + r]! * view[c * 4 + k]!;
      out[c * 4 + r] = s;
    }
  }
  return out;
}

const STRIDE = 10;

/** Triangle list with one small triangle per entry of `centres` (xyz). */
function triangles(centres: ReadonlyArray<[number, number, number]>): Float32Array {
  const out = new Float32Array(centres.length * 3 * STRIDE);
  centres.forEach(([x, y, z], t) => {
    const corners: Array<[number, number, number]> = [
      [x - 0.1, y, z],
      [x + 0.1, y, z],
      [x, y + 0.1, z],
    ];
    corners.forEach((c, k) => {
      const o = (t * 3 + k) * STRIDE;
      out.set(c, o);
      out[o + 6] = t / centres.length; // distinct colour per triangle
    });
  });
  return out;
}

describe('frustum culling', () => {
  const planes = frustumPlanes(viewProj());

  it('keeps boxes and spheres in front of the camera and drops those behind or beside it', () => {
    expect(boxInFrustum(planes, -1, -1, 9, 1, 1, 11, 0)).toBe(true);
    expect(boxInFrustum(planes, -1, -1, -11, 1, 1, -9, 0)).toBe(false);
    expect(boxInFrustum(planes, 40, -1, 9, 42, 1, 11, 0)).toBe(false);
    // A box straddling the left plane stays
    expect(boxInFrustum(planes, -10, -1, 9, 0, 1, 11, 0)).toBe(true);
    expect(sphereInFrustum(planes, 0, 0, 10, 1)).toBe(true);
    expect(sphereInFrustum(planes, 0, 0, -10, 1)).toBe(false);
    expect(sphereInFrustum(planes, 0, 0, -0.5, 1)).toBe(true);
  });

  it('draws visible blocks in buffer order and merges short gaps', () => {
    const n = CULL_BLOCK_TRIANGLES;
    // Blocks: front, behind, front, behind, behind, behind, front
    const pattern = [10, -10, 10, -10, -10, -10, 10];
    const centres: Array<[number, number, number]> = [];
    for (const z of pattern) for (let i = 0; i < n; i++) centres.push([0, 0, z]);
    const verts = triangles(centres);
    const vertexCount = centres.length * 3;
    const bounds = buildTriangleBlockBounds(verts, vertexCount, STRIDE);
    const out = new Int32Array(32);
    const ranges = visibleBlockRanges(bounds, vertexCount, planes, out, 0, 2);
    const bv = n * 3;
    // Blocks 0–2 merge across the single hidden block; 3 hidden blocks split the last one off
    expect([...out.subarray(0, ranges * 2)]).toEqual([0, 3 * bv, 6 * bv, bv]);
    expect(visibleBlockRanges(bounds, vertexCount, planes, out, 0, 0)).toBe(3);
  });

  it('returns no ranges when everything is behind the camera', () => {
    const verts = triangles(Array.from({ length: 600 }, () => [0, 0, -20]));
    const bounds = buildTriangleBlockBounds(verts, 1800, STRIDE);
    expect(visibleBlockRanges(bounds, 1800, planes, new Int32Array(16))).toBe(0);
  });
});

describe('indexTriangleList', () => {
  it('rebuilds the exact vertex stream from shared vertices', () => {
    // A quad strip: neighbouring triangles share bit-identical vertices
    const verts: number[] = [];
    const push = (x: number, y: number) => verts.push(x, y, 0, 0, 0, 1, 0.5, 0.25, 0.125, 3);
    for (let i = 0; i < 50; i++) {
      push(i, 0);
      push(i + 1, 0);
      push(i, 1);
      push(i + 1, 0);
      push(i + 1, 1);
      push(i, 1);
    }
    // -0 and +0 differ in bits and must not merge
    push(0, -0);
    push(1, 0);
    push(0, 1);
    const src = new Float32Array(verts);
    const vertexCount = src.length / STRIDE;
    const { vertices, index } = indexTriangleList(src, vertexCount, STRIDE);
    expect(vertices.length / STRIDE).toBeLessThan(vertexCount / 2);
    const srcBits = new Uint32Array(src.buffer);
    const outBits = new Uint32Array(vertices.buffer);
    for (let v = 0; v < vertexCount; v++) {
      for (let k = 0; k < STRIDE; k++) {
        expect(outBits[index[v]! * STRIDE + k]).toBe(srcBits[v * STRIDE + k]);
      }
    }
  });
});

describe('instanceBoxBounds', () => {
  it('contains every transformed model corner', () => {
    const model = vertexBounds(
      new Float32Array([-1, 0, -0.5, 0, 0, 0, 0, 0, 0, 0, 2, 3, 0.5]),
      STRIDE,
    );
    expect([...model]).toEqual([-1, 0, -0.5, 2, 3, 0.5]);
    const yaw = 0.7;
    const s = 1.5;
    // Rotation about Y, uniform scale, a small shear, and a translation
    const m = new Float32Array([
      Math.cos(yaw) * s,
      0,
      -Math.sin(yaw) * s,
      0,
      0.2,
      s,
      0,
      0,
      Math.sin(yaw) * s,
      0,
      Math.cos(yaw) * s,
      0,
      10,
      2,
      -4,
      1,
    ]);
    const b = instanceBoxBounds(m, model);
    for (const x of [model[0]!, model[3]!])
      for (const y of [model[1]!, model[4]!])
        for (const z of [model[2]!, model[5]!]) {
          const w = [0, 1, 2].map((k) => m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!);
          for (let k = 0; k < 3; k++) {
            expect(w[k]!).toBeGreaterThanOrEqual(b[k]! - 1e-5);
            expect(w[k]!).toBeLessThanOrEqual(b[3 + k]! + 1e-5);
          }
        }
  });
});
