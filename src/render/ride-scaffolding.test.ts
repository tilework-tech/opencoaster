import { describe, expect, it } from 'vitest';
import { hasPathSupportAt, rideScaffolding } from './ride-scaffolding';
import type { Rotation } from './projection';
import type { MapData } from './renderer';

function flatMap(size: number, height: number, slope = 0) {
  return {
    width: size,
    height: size,
    heights: new Uint8Array(size * size).fill(height),
    slope: new Uint8Array(size * size).fill(slope),
  };
}

describe('rideScaffolding', () => {
  it('returns no faces when ground is flush with or above the ride base level', () => {
    const map = flatMap(8, 4);
    expect(rideScaffolding(map, [[3, 3]], 4, 0)).toEqual([]);
    expect(rideScaffolding(map, [[3, 3]], 3, 0)).toEqual([]);
  });

  it('emits deck cap, fascia, cross-bracing, columns, and footings across all 4 rotations', () => {
    const map = flatMap(8, 2);
    const footprint: Array<[number, number]> = [
      [3, 3],
      [4, 3],
      [3, 4],
      [4, 4],
    ];
    for (const view of [0, 1, 2, 3] as Rotation[]) {
      const faces = rideScaffolding(map, footprint, 5, view, 'steel');
      const caps = faces.filter((f) => f.kind === 'cap');
      const sides = faces.filter((f) => f.kind === 'side');
      expect(caps).toHaveLength(4);
      expect(sides.length).toBeGreaterThan(20);
      // Every vertex lies within [ground, base]
      for (const face of faces) {
        for (const p of face.points) {
          expect(p.height).toBeGreaterThanOrEqual(2 - 1e-6);
          expect(p.height).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  it('emits scaffolding when a single corner is lowered under a tile (sloped ground)', () => {
    const map = flatMap(8, 4);
    map.heights[3 * 8 + 3] = 3;
    map.slope[3 * 8 + 3] = 0b1110; // only corner 0 lowered to 3
    const faces = rideScaffolding(map, [[3, 3]], 4, 0, 'timber');
    expect(faces.some((f) => f.kind === 'cap')).toBe(true);
    expect(faces.some((f) => f.kind === 'side')).toBe(true);
  });

  it('detects when a tile already has an elevated path element providing bridge supports', () => {
    const map = {
      ...flatMap(8, 2),
      pathElements: new Int32Array([3, 4, 5, 0, 0, 0]),
      pathCount: 1,
    } as unknown as MapData;
    expect(hasPathSupportAt(map, 3, 4, 5)).toBe(true);
    expect(hasPathSupportAt(map, 3, 4, 2)).toBe(false);
    expect(hasPathSupportAt(map, 3, 4, 6)).toBe(false);
    expect(hasPathSupportAt(map, 2, 4, 5)).toBe(false);
  });
});
