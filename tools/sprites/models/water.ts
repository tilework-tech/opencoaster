import { orderedDither } from '../noise';
import { ramp, waterColor, worldRamp } from '../palette';
import type { Sprite } from '../raster';

export const WATER_FRAMES = 8;
export const WATER_TEXTURE_SIZE = 64;

const SKY_SHEEN = worldRamp(ramp('foam'))[0]!;
const TAU = Math.PI * 2;

/**
 * Rich sunlit lake-blue water with smooth, subtle animated screen-horizontal ripple waves across
 * 8 frames (in isometric tile space, `u + v` runs vertically on screen so wave fronts align
 * horizontally along `u - v`, tiling seamlessly across adjacent water tiles without confetti dots).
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
      const swell = Math.sin(alongY * 2 - time + Math.sin(alongX) * 0.35);
      const rippleA = Math.sin(alongY * 4 - time + Math.sin(alongX * 2 + time) * 0.45);
      const rippleB = Math.sin(alongY * 6 + time + Math.cos(alongX * 2 - time) * 0.3);
      const wave = swell * 0.38 + rippleA * 0.54 + rippleB * 0.24 + orderedDither(x, y) * 0.12;

      // Delicate unbroken horizontal sky-lit ripple highlight lines along peak wave crests (zero confetti dots; 2π-periodic)
      const crestSheen = rippleA > 0.82 && Math.sin(alongX + alongY + time) > 0.15 && rippleB > 0.0;
      if (crestSheen) {
        pixels[y * size + x] = SKY_SHEEN;
      } else {
        const slot = Math.round(2.15 + wave * 1.95);
        pixels[y * size + x] = waterColor(slot);
      }
    }
  }
  return { width: size, height: size, anchor: { x: 0, y: 0 }, pixels };
}
