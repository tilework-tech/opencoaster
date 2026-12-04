import { hash2, orderedDither } from '../noise';
import { ramp, waterColor, worldRamp } from '../palette';
import type { Sprite } from '../raster';

export const WATER_FRAMES = 8;
export const WATER_TEXTURE_SIZE = 32;

const GLINT = worldRamp(ramp('foam'));
const TAU = Math.PI * 2;

/** Tile-space ripples with a coherent, eight-frame loop and short, broken highlights. */
export function waterTexture(frame: number): Sprite {
  const size = WATER_TEXTURE_SIZE;
  const pixels = new Uint8Array(size * size);
  const time = ((frame % WATER_FRAMES) * TAU) / WATER_FRAMES;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x * TAU) / size;
      const v = (y * TAU) / size;
      const swell = Math.sin(u + 2 * v - time);
      const ripple = Math.sin(2 * u + 3 * v + swell * 1.15 - time);
      const chop = Math.cos(3 * u - v + time);
      const crest = ripple + chop * 0.36 + orderedDither(x, y) * 0.11;
      const slot = Math.round(1.5 + swell * 1.2 + ripple * 0.6);
      const shine = crest > 1.08 && hash2(x, y, 39) > 0.22;
      pixels[y * size + x] = shine ? GLINT[crest > 1.24 ? 1 : 0] : waterColor(slot);
    }
  }
  return { width: size, height: size, anchor: { x: 0, y: 0 }, pixels };
}
