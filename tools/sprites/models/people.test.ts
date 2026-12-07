import { describe, expect, it } from 'vitest';
import { benchSitterMesh, guestPropMesh, personMesh } from './people';
import { hedgeMazeWalkerSprites } from './flat-rides/hedge-maze';
import { BALLOON_RAMPS } from '../../../src/render/people-art';
import { ramp, worldRamp } from '../palette';
import { renderWorldMesh } from '../raster';
import type { Sprite } from '../raster';

const GUEST_SHIRT_RAMPS = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
  'white',
  'orange',
  'blue',
] as const;

function garmentAverageRgb(
  sprite: Sprite,
  rampName: string,
): { r: number; g: number; b: number; lum: number; count: number } {
  const rgba = sprite.rgba!;
  const indices = new Set(worldRamp(ramp(rampName)));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < sprite.pixels.length; i++) {
    if (!indices.has(sprite.pixels[i]!)) continue;
    const at = i * 4;
    if (rgba[at + 3] === 0) continue;
    r += rgba[at]!;
    g += rgba[at + 1]!;
    b += rgba[at + 2]!;
    n++;
  }
  const avgR = r / n;
  const avgG = g / n;
  const avgB = b / n;
  return {
    r: avgR,
    g: avgG,
    b: avgB,
    lum: 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB,
    count: n,
  };
}

describe('guest directional color stability', () => {
  it('keeps each guest tint shirt luminance and hue stable across all 4 walking directions and frames', () => {
    for (let tint = 0; tint < GUEST_SHIRT_RAMPS.length; tint++) {
      const rampName = GUEST_SHIRT_RAMPS[tint]!;
      for (let frame = 0; frame < 4; frame++) {
        const sprites = [0, 1, 2, 3].map((dir) => renderWorldMesh(personMesh(tint, dir, frame)));
        const samples = sprites.map((s) => garmentAverageRgb(s, rampName));
        for (const sample of samples) {
          expect(sample.count, `tint ${tint} frame ${frame} garment pixel count`).toBeGreaterThan(
            15,
          );
        }
        const lums = samples.map((s) => s.lum);
        const lumSpread = Math.max(...lums) - Math.min(...lums);
        // Previously up to ~32 luminance swing between d0/d2 and d1/d3.
        expect(lumSpread, `tint ${tint} frame ${frame} luminance spread`).toBeLessThan(12);

        for (const ch of ['r', 'g', 'b'] as const) {
          const vals = samples.map((s) => s[ch]);
          const spread = Math.max(...vals) - Math.min(...vals);
          expect(spread, `tint ${tint} frame ${frame} channel ${ch} spread`).toBeLessThan(16);
        }

        // All 4 directional sprites should still render distinct facing silhouettes.
        const uniqueDirections = new Set(sprites.map((s) => Buffer.from(s.rgba!).toString('hex')));
        expect(uniqueDirections.size, `tint ${tint} frame ${frame} distinct directions`).toBe(4);
      }
    }
  });

  it('preserves each guest tint garment, hair, skin, and trousers across bench sitter directions', () => {
    const signatures = new Set<string>();
    for (let tint = 0; tint < GUEST_SHIRT_RAMPS.length; tint++) {
      const rampName = GUEST_SHIRT_RAMPS[tint]!;
      const sprites = [0, 1, 2, 3].map((dir) => renderWorldMesh(benchSitterMesh(tint, dir)));
      const samples = sprites.map((s) => garmentAverageRgb(s, rampName));
      for (const sample of samples) {
        expect(sample.count, `sitter tint ${tint} garment pixel count`).toBeGreaterThan(10);
      }
      const lums = samples.map((s) => s.lum);
      expect(Math.max(...lums) - Math.min(...lums), `sitter tint ${tint} lum spread`).toBeLessThan(
        14,
      );
      signatures.add(Buffer.from(sprites[0]!.rgba!).toString('hex'));
    }
    // Tints 3 and 7 share blue shirts but differ in hair/trousers, so all 8 sitters are distinct.
    expect(signatures.size).toBe(8);
  });

  it('keeps held balloon color consistent across all 4 walking directions', () => {
    for (let tint = 0; tint < BALLOON_RAMPS.length; tint++) {
      const rampName = BALLOON_RAMPS[tint]!;
      const sprites = [0, 1, 2, 3].map((dir) =>
        renderWorldMesh(guestPropMesh('balloon', dir, 0, tint)),
      );
      const samples = sprites.map((s) => garmentAverageRgb(s, rampName));
      for (const sample of samples) {
        expect(sample.count, `balloon tint ${tint} pixel count`).toBeGreaterThan(20);
      }
      const lums = samples.map((s) => s.lum);
      expect(Math.max(...lums) - Math.min(...lums), `balloon tint ${tint} lum spread`).toBeLessThan(
        10,
      );
    }
  });

  it('keeps Hedge Maze walker shirt color consistent across headings and camera views', () => {
    const walkers = hedgeMazeWalkerSprites();
    const samples = walkers.map((def) => garmentAverageRgb(def.frames[0]!, 'red'));
    for (const sample of samples) {
      expect(sample.count).toBeGreaterThan(15);
    }
    const lums = samples.map((s) => s.lum);
    expect(Math.max(...lums) - Math.min(...lums)).toBeLessThan(12);
  });

  it('gives all 8 guest tints distinct 24-bit garment colors and distinct per-tint park hats', () => {
    const shirtSamples = GUEST_SHIRT_RAMPS.map((rampName, tint) =>
      garmentAverageRgb(renderWorldMesh(personMesh(tint, 0, 0)), rampName),
    );
    // Ensure every pair of guest tints has clearly distinguishable shirt RGB (no duplicate blue clones).
    for (let a = 0; a < shirtSamples.length; a++) {
      for (let b = a + 1; b < shirtSamples.length; b++) {
        const sa = shirtSamples[a]!;
        const sb = shirtSamples[b]!;
        const dist = Math.hypot(sa.r - sb.r, sa.g - sb.g, sa.b - sb.b);
        expect(dist, `shirt RGB distance between tints ${a} and ${b}`).toBeGreaterThan(35);
      }
    }

    // All 8 park hats should render distinct tinted silhouettes.
    const uniqueHats = new Set(
      Array.from({ length: 8 }, (_, tint) =>
        Buffer.from(renderWorldMesh(guestPropMesh('hat', 0, 0, tint)).rgba!).toString('hex'),
      ),
    );
    expect(uniqueHats.size).toBe(8);

    // Cotton candy and park map held props rasterize cleanly with non-empty RGBA coverage.
    for (const prop of ['cotton-candy', 'map'] as const) {
      const sprite = renderWorldMesh(guestPropMesh(prop, 0, 0, 0));
      let opaque = 0;
      for (let i = 3; i < sprite.rgba!.length; i += 4) if (sprite.rgba![i]! > 0) opaque++;
      expect(opaque, `held prop ${prop} opaque pixels`).toBeGreaterThan(20);
    }
  });
});
