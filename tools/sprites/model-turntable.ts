/**
 * Close-up review renders of individual sprite models: each target is baked with the world
 * rasterizer in all four camera views and laid out on a neutral terrain-coloured backdrop at an
 * integer nearest-neighbour magnification, one PNG per target.
 *
 *   pnpm tsx tools/sprites/model-turntable.ts <out-dir> [scale] [target...]
 *
 * `TURNTABLE_VIEWS=0,2` limits the views (for high-magnification close-ups).
 *
 * Targets: see `TURNTABLE_TARGETS`. With no target arguments every target is rendered.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { physicalToLevels, rotateMesh } from './mesh';
import type { Mesh } from './mesh';
import { renderWorldMesh } from './raster';
import type { Sprite } from './raster';
import { toRgba } from './output';
import { RIDE_MODELS } from './models/ride-catalog';
import { rideMesh } from './models/rides';
import { FACILITY_MODELS } from './models/facilities';
import { parkEntranceMesh } from './models/park-entrance';
import { stationHutMesh, coasterStationPlatformMesh } from './models/stations';
import { SCENERY_MODELS } from './models/scenery';
import { setBakedAo } from './models/hifi/ao';
import { setModelDetail } from './models/hifi/geom';

setBakedAo(true);
setModelDetail(1);

function ride(key: string, frame: number): () => Mesh {
  return () => {
    const model = RIDE_MODELS.find((m) => m.key === key);
    if (!model) throw new Error(`No ride model ${key}`);
    return rideMesh(model, frame);
  };
}

function facility(key: string): () => Mesh {
  return () => {
    const model = FACILITY_MODELS.find((m) => m.key === key);
    if (!model) throw new Error(`No facility model ${key}`);
    return physicalToLevels(model.build(0));
  };
}

function scenery(name: string): () => Mesh {
  return () => {
    const build = SCENERY_MODELS[name];
    if (!build) throw new Error(`No scenery model ${name}`);
    return physicalToLevels(build());
  };
}

export const TURNTABLE_TARGETS: Record<string, () => Mesh> = {
  'ferris-wheel': ride('rides/ferris-wheel', 1),
  'merry-go-round': ride('rides/merry-go-round', 1),
  'roto-drop': ride('rides/roto-drop', 4),
  'coaster-station': () => [...physicalToLevels(stationHutMesh('coaster', 'entrance'))],
  'coaster-platform': () => coasterStationPlatformMesh('steel' as never),
  'park-entrance': () => physicalToLevels(parkEntranceMesh(0)),
  'food-stall': facility('facilities/food-stall'),
  'medieval-keep': scenery('juniper-ridge-keep'),
  'wild-west-saloon': scenery('cinderworks-saloon'),
};

const BACKDROP = { r: 112, g: 128, b: 84 };
const GAP = 24;

async function spritePng(sprite: Sprite, scale: number): Promise<Buffer> {
  return sharp(toRgba(sprite), { raw: { width: sprite.width, height: sprite.height, channels: 4 } })
    .resize(sprite.width * scale, sprite.height * scale, { kernel: 'nearest' })
    .png()
    .toBuffer();
}

/** Renders the four camera views of `mesh` side by side, anchors on a shared baseline. */
export async function turntablePng(
  mesh: Mesh,
  scale: number,
  viewList: readonly number[] = [0, 1, 2, 3],
): Promise<Buffer> {
  const views = viewList.map((view) => renderWorldMesh(rotateMesh(mesh, view)));
  const up = Math.max(...views.map((s) => s.anchor.y));
  const down = Math.max(...views.map((s) => s.height - s.anchor.y));
  const height = (up + down) * scale + GAP * 2;
  let x = GAP;
  const layers: sharp.OverlayOptions[] = [];
  for (const sprite of views) {
    layers.push({
      input: await spritePng(sprite, scale),
      left: x,
      top: GAP + (up - sprite.anchor.y) * scale,
    });
    x += sprite.width * scale + GAP;
  }
  return sharp({ create: { width: x, height, channels: 3, background: BACKDROP } })
    .composite(layers)
    .png()
    .toBuffer();
}

async function main(): Promise<void> {
  const [outDir = 'turntable', scaleArg = '3', ...names] = process.argv.slice(2);
  const scale = Number(scaleArg);
  await mkdir(outDir, { recursive: true });
  for (const name of names.length ? names : Object.keys(TURNTABLE_TARGETS)) {
    const build = TURNTABLE_TARGETS[name];
    if (!build) throw new Error(`Unknown target ${name}`);
    const started = performance.now();
    const mesh = build();
    const views = process.env.TURNTABLE_VIEWS?.split(',').map(Number);
    const png = await turntablePng(mesh, scale, views);
    const suffix = views ? `-v${views.join('')}` : '';
    await writeFile(join(outDir, `${name}${suffix}.png`), png);
    console.log(
      `${name}: ${mesh.length} triangles, ${(performance.now() - started).toFixed(0)} ms`,
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
