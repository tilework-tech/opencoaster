/**
 * Compares two directories of PNG stills with the same file names. Usage:
 *   node bench/render/compare-stills.mjs <beforeDir> <afterDir> [diffDir]
 * Prints, per file, the largest per-channel difference (0-255), the number of pixels that differ
 * at all, and their share of the image; `diffDir` gets an amplified difference image per file.
 */
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const [beforeDir, afterDir, diffDir] = process.argv.slice(2);
if (diffDir) mkdirSync(diffDir, { recursive: true });
let worst = 0;
for (const file of readdirSync(beforeDir)
  .filter((f) => f.endsWith('.png'))
  .sort()) {
  const [a, b] = await Promise.all(
    [join(beforeDir, file), join(afterDir, file)].map((path) =>
      sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    ),
  );
  if (a.info.width !== b.info.width || a.info.height !== b.info.height)
    throw new Error(`${file}: size differs`);
  const diff = Buffer.alloc(a.data.length);
  let max = 0;
  let pixels = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let pixelMax = 0;
    for (let c = 0; c < 3; c++)
      pixelMax = Math.max(pixelMax, Math.abs(a.data[i + c] - b.data[i + c]));
    if (pixelMax > 0) pixels++;
    max = Math.max(max, pixelMax);
    const v = Math.min(255, pixelMax * 16);
    diff[i] = v;
    diff[i + 1] = v;
    diff[i + 2] = v;
    diff[i + 3] = 255;
  }
  worst = Math.max(worst, max);
  const total = a.info.width * a.info.height;
  console.log(
    `${file.padEnd(48)} max ${String(max).padStart(3)}  differing px ${String(pixels).padStart(7)} (${((100 * pixels) / total).toFixed(3)}%)`,
  );
  if (diffDir)
    await sharp(diff, { raw: { width: a.info.width, height: a.info.height, channels: 4 } })
      .png()
      .toFile(join(diffDir, file));
}
console.log(`worst max per-pixel difference: ${worst}`);
