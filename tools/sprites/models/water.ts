import { hash2, orderedDither } from '../noise';
import { ramp, waterColor, worldRamp } from '../palette';
import type { Sprite } from '../raster';

export const WATER_FRAMES = 8;
export const WATER_TEXTURE_SIZE = 64;

const GLINT = worldRamp(ramp('foam'));
const TAU = Math.PI * 2;

/** Sparkling sunlit turquoise water with animated caustic ripples and diamond glints across 8 frames. */
export function waterTexture(frame: number): Sprite {
  const size = WATER_TEXTURE_SIZE;
  const pixels = new Uint8Array(size * size);
  const f = ((frame % WATER_FRAMES) + WATER_FRAMES) % WATER_FRAMES;
  const time = (f * TAU) / WATER_FRAMES;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x * TAU) / size;
      const v = (y * TAU) / size;
      // Primary turquoise swells + counter-propagating caustic web
      const swell = Math.sin(u + 2 * v - time);
      const causticA = Math.abs(Math.sin(2 * u + v - time + Math.sin(v * 2) * 0.45));
      const causticB = Math.abs(Math.sin(u - 2 * v + time + Math.cos(u * 2) * 0.45));
      const causticRidge = 1 - Math.min(causticA, causticB);
      const ripple = Math.sin(2 * u + 3 * v + swell * 1.05 - time);
      const chop = Math.cos(3 * u - 2 * v + time);
      const crest = ripple * 0.65 + chop * 0.32 + causticRidge * 0.58 + orderedDither(x, y) * 0.1;

      const slot = Math.round(1.9 + swell * 0.95 + (causticRidge - 0.5) * 2.2 + ripple * 0.45);
      // Sparse crisp diamond sun sparkles dancing along caustic peaks
      const sparkleSeed = hash2((x + f * 3) & 63, (y + f * 5) & 63, 39);
      const strongGlint = crest > 1.38 && sparkleSeed > 0.34;
      const softGlint = crest > 1.2 && hash2(x, y, 57) > 0.42;
      if (strongGlint) pixels[y * size + x] = GLINT[GLINT.length - 1]!;
      else if (softGlint) pixels[y * size + x] = GLINT[Math.min(GLINT.length - 2, 5)]!;
      else pixels[y * size + x] = waterColor(slot);
    }
  }
  return { width: size, height: size, anchor: { x: 0, y: 0 }, pixels };
}
