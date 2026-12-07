import { hash2, orderedDither } from '../noise';
import { ramp, waterColor, worldRamp } from '../palette';
import type { Sprite } from '../raster';

export const WATER_FRAMES = 8;
export const WATER_TEXTURE_SIZE = 64;

const SKY_SHEEN = worldRamp(ramp('foam'))[1]!;
const SPARKLE_BRIGHT = worldRamp(ramp('foam'))[4]!;
const TAU = Math.PI * 2;

/**
 * Classic isometric slate-teal lake water with subtle undulating wave body and crisp animated
 * 1-2px pixel sparkles across 8 seamlessly tiling frames (matching OpenRCT2 water ratios).
 */
export function waterTexture(frame: number): Sprite {
  const size = WATER_TEXTURE_SIZE;
  const pixels = new Uint8Array(size * size);
  const f = ((frame % WATER_FRAMES) + WATER_FRAMES) % WATER_FRAMES;
  const time = (f * TAU) / WATER_FRAMES;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x * TAU) / size;
      const v = (y * TAU) / size;
      // Screen-horizontal wave fronts (`u + v` phase) gently undulating along `u - v`
      const alongY = u + v;
      const alongX = u - v;
      const swell = Math.sin(alongY * 2 - time + Math.sin(alongX) * 0.45);
      const rippleA = Math.sin(alongY * 4 - time + Math.sin(alongX * 2 + time) * 0.5);
      const rippleB = Math.sin(alongY * 6 + time + Math.cos(alongX * 2 - time) * 0.35);
      const grain = (hash2(x, y, 31) - 0.5) * 0.55;
      const wave =
        swell * 0.36 + rippleA * 0.48 + rippleB * 0.24 + grain + orderedDither(x, y) * 0.16;

      // Crisp 1-2px animated sunlit water sparkles flickering across wave crests
      const cellX = (x + f * 3) & (size - 1);
      const cellY = (y + f * 2) & (size - 1);
      const glintSeed = hash2(cellX >> 1, cellY, 71);
      const sparkleCore = glintSeed > 0.984 && rippleA > 0.42 && Math.sin(alongX * 2 + time) > 0.1;
      const sparkleEdge =
        !sparkleCore &&
        glintSeed > 0.96 &&
        rippleA > 0.6 &&
        Math.sin(alongX + alongY + time) > 0.22;
      if (sparkleCore) {
        pixels[y * size + x] = SPARKLE_BRIGHT;
      } else if (sparkleEdge) {
        pixels[y * size + x] = SKY_SHEEN;
      } else {
        const slot = Math.round(2.05 + wave * 1.85);
        pixels[y * size + x] = waterColor(slot);
      }
    }
  }
  return { width: size, height: size, anchor: { x: 0, y: 0 }, pixels };
}
