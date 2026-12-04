import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ICON_NAMES } from '../../src/ui/icons';
import type { IconName } from '../../src/ui/icons';
import { PALETTE } from './palette';
import { TRANSPARENT } from './raster';
import type { Sprite } from './raster';
import { ICON_SIZE, IconCanvas } from './ui-icon-canvas';
import { interfaceDrawings } from './ui-icon-pictures';
import { toolDrawings } from './ui-icon-tools';
import { trackDrawings } from './ui-icon-track';

const drawings: Record<IconName, (art: IconCanvas) => void> = {
  ...interfaceDrawings,
  ...toolDrawings,
  ...trackDrawings,
};

const mirrorX = new Set<IconName>([
  'rotateLeft',
  'prev',
  'curveLeftSmall',
  'curveLeftMedium',
  'curveLeftLarge',
]);

/** Render a native pixel-art asset for the corresponding CSS size. */
export function renderUiIconSprite(name: IconName, size: 16 | 24): Sprite {
  const canvas = new IconCanvas();
  drawings[name](canvas);
  const sprite = canvas.finish(mirrorX.has(name));
  if (name === 'lower') {
    const pixels = sprite.pixels.slice();
    for (let y = 0; y < ICON_SIZE; y++) {
      const opposite = (ICON_SIZE - y - 1) * ICON_SIZE;
      sprite.pixels.set(pixels.subarray(opposite, opposite + ICON_SIZE), y * ICON_SIZE);
    }
  }
  if (size === ICON_SIZE) return sprite;

  // Sample at pixel centres. The full cell is sampled so compact icons keep the
  // same relative size and padding as their toolbar counterparts.
  const pixels = new Uint8Array(size * size);
  const sample = (coordinate: number) => Math.floor(((coordinate + 0.5) * ICON_SIZE) / size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      pixels[y * size + x] = sprite.pixels[sample(y) * ICON_SIZE + sample(x)];
  // Always reserve a transparent pixel around the compact art.
  pixels.fill(TRANSPARENT, 0, size);
  pixels.fill(TRANSPARENT, size * (size - 1));
  for (let y = 1; y < size - 1; y++) {
    pixels[y * size] = TRANSPARENT;
    pixels[(y + 1) * size - 1] = TRANSPARENT;
  }
  return { width: size, height: size, anchor: { x: size / 2, y: size / 2 }, pixels };
}

function rgba(sprite: Sprite): Buffer {
  const output = Buffer.alloc(sprite.width * sprite.height * 4);
  sprite.pixels.forEach((index, pixelIndex) => {
    if (index === TRANSPARENT) return;
    const [r, g, b] = PALETTE[index];
    output.set([r, g, b, 255], pixelIndex * 4);
  });
  return output;
}

export async function renderUiIcons(outputDirectory: string): Promise<void> {
  for (const size of [16, 24] as const) {
    const target = join(outputDirectory, 'ui-icons', String(size));
    await mkdir(target, { recursive: true });
    for (const name of ICON_NAMES) {
      const sprite = renderUiIconSprite(name, size);
      await sharp(rgba(sprite), { raw: { width: size, height: size, channels: 4 } })
        .png({
          palette: true,
          colors: 64,
          dither: 0,
          compressionLevel: 9,
          adaptiveFiltering: false,
        })
        .toFile(join(target, `${name}.png`));
    }
  }
}
