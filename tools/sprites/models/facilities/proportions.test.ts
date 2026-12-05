import { describe, expect, it } from 'vitest';
import { FACILITY_MODELS } from './index';

describe('facility sprite proportions', () => {
  it('keeps all four poses within the tile and above the ground', () => {
    for (const model of FACILITY_MODELS) {
      expect(model.frames, model.key).toBe(4);
      for (let frame = 0; frame < model.frames; frame++) {
        const vertices = model.build(frame).flatMap(({ v }) => v);
        expect(
          Math.max(...vertices.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))),
          model.key,
        ).toBeLessThanOrEqual(0.5);
        expect(Math.min(...vertices.map(([, , z]) => z)), model.key).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('makes the signature food and drink roofs read above their counters', () => {
    for (const slug of ['burger', 'chips', 'ice-cream', 'popcorn', 'pizza', 'coffee', 'drink']) {
      const model = FACILITY_MODELS.find(({ key }) => key === `facilities/${slug}-stall`)!;
      const aboveEaves = model
        .build(0)
        .flatMap(({ v }) => v)
        .filter(([, , z]) => z >= 0.58);
      expect(aboveEaves.length, slug).toBeGreaterThan(0);
      expect(Math.max(...aboveEaves.map(([, , z]) => z)), slug).toBeGreaterThan(0.8);
      const xs = aboveEaves.map(([x]) => x);
      expect(Math.max(...xs) - Math.min(...xs), slug).toBeGreaterThan(0.42);
    }
  });
});
