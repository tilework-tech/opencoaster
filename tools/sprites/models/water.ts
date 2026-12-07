import { hash2, orderedDither } from '../noise';
import { waterColor } from '../palette';
import type { Sprite } from '../raster';

export const WATER_FRAMES = 8;
export const WATER_TEXTURE_SIZE = 64;

const TAU = Math.PI * 2;

/**
 * Seamless velvety slate-teal lake water surface across 8 looping frames.
 * Keeps the base 1-tile texture free of repeating bright sparkle dots so adjacent tiles
 * never show a mechanical grid; sunlit glints and multi-tile wave variation are applied
 * in non-repeating world space by the renderers and ambient park effects.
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
      // Screen-horizontal gentle swells (`u + v`) softly modulated along `u - v`
      const alongY = u + v;
      const alongX = u - v;
      const swell = Math.sin(alongY * 2 - time + Math.sin(alongX) * 0.6);
      const rippleA = Math.sin(alongY * 3 - time + Math.sin(alongX * 2 + time) * 0.55);
      const rippleB = Math.sin(alongY * 4 + time + Math.cos(alongX * 2 - time) * 0.45);
      const cross = Math.cos(alongX * 2 - alongY + time) * 0.34;
      const grain = (hash2(x, y, 31) - 0.5) * 0.28;
      const wave =
        swell * 0.36 + rippleA * 0.28 + rippleB * 0.16 + cross + grain + orderedDither(x, y) * 0.26;

      const slot = Math.round(2.05 + wave * 1.35);
      pixels[y * size + x] = waterColor(slot);
    }
  }
  return { width: size, height: size, anchor: { x: 0, y: 0 }, pixels };
}
