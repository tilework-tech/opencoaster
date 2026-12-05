import { TERRAIN_EDGES, TERRAIN_MATERIALS } from '../../src/sim/map/styles';
import {
  isFeatheredMaterial,
  terrainFeatherAlpha,
  terrainFeatherSprite,
} from '../../src/render/terrain-blend';
import { hash2 } from '../sprites/noise';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';
import { renderSprites } from '../sprites/generate';
import { TERRAIN_TEXTURE_SIZE, terrainTexture } from '../sprites/models/terrain';
import { renderUiIcons } from '../sprites/ui-icons';
import { PREPARED_PROP_SPRITES, PREPARED_TERRAIN_MATERIALS } from './prepared-assets';
import { earthWallPatch, stratifyCliff } from './cliff-wall';
import { defringeRgba } from './image-cleanup';
import { cutProps } from './prop-cutter';

const sourceDirectory = new URL('./source/', import.meta.url);
const outputDirectory = new URL('../../public/sprites/', import.meta.url);

interface FrameRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SpriteInfo {
  anchor: { x: number; y: number };
  footprint: { width: number; height: number };
}

async function cell(source: Buffer, bounds: FrameRegion): Promise<Buffer> {
  const crop = await sharp(source)
    .extract({ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = crop.info.width;
  let top = crop.info.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < crop.info.height; y++) {
    for (let x = 0; x < crop.info.width; x++) {
      if (crop.data[(y * crop.info.width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) throw new Error('Source sheet contains an empty cell');

  const cleaned = defringeRgba(crop.data, crop.info.width, crop.info.height);
  return sharp(cleaned, {
    raw: { width: crop.info.width, height: crop.info.height, channels: 4 },
  })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .png()
    .toBuffer();
}

async function cleanedImage(source: Buffer, maxDimension: number): Promise<Buffer> {
  const { data, info } = await sharp(source)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const cleaned = defringeRgba(data, info.width, info.height);
  return sharp(cleaned, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize({
      width: maxDimension,
      height: maxDimension,
      fit: 'inside',
      kernel: 'nearest',
      withoutEnlargement: true,
    })
    .png({ palette: true, colors: 64, dither: 0, compressionLevel: 9, adaptiveFiltering: false })
    .toBuffer();
}

function gridBounds(
  width: number,
  height: number,
  columns: number,
  rows: number,
  column: number,
  row: number,
): FrameRegion {
  const x = Math.floor((column * width) / columns);
  const y = Math.floor((row * height) / rows);
  const right = Math.floor(((column + 1) * width) / columns);
  const bottom = Math.floor(((row + 1) * height) / rows);
  return { x, y, width: right - x, height: bottom - y };
}

function outputPath(spriteId: string): URL {
  return new URL(`${spriteId}.png`, outputDirectory);
}

async function saveSprite(spriteId: string, image: Buffer, info: SpriteInfo): Promise<void> {
  const target = outputPath(spriteId);
  const targetPath = target.pathname;
  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, image);
  const dimensions = await sharp(image).metadata();
  const metadata = {
    frames: [{ x: 0, y: 0, width: dimensions.width, height: dimensions.height }],
    ...info,
  };
  await writeFile(targetPath.replace(/\.png$/, '.json'), `${JSON.stringify(metadata, null, 2)}\n`);
}

async function proceduralTerrainTexture(color: string, pattern: string): Promise<Buffer> {
  const size = TERRAIN_TEXTURE_SIZE;
  const scale = size / 48;
  const channels = 4;
  const rgba = Buffer.alloc(size * size * channels);
  const rgb = color
    .slice(1)
    .match(/../g)!
    .map((part) => Number.parseInt(part, 16));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const lx = Math.floor(x / scale);
      const ly = Math.floor(y / scale);
      const grain = Math.round((hash2(x, y, 21) - 0.5) * 14);
      const variation = Math.round((hash2(lx >> 2, ly >> 2, 7) - 0.5) * 18);
      let shade = grain + variation;
      if (pattern === 'masonry')
        shade +=
          y % Math.round(8 * scale) < scale ||
          (x + Math.floor(y / (8 * scale)) * Math.round(6 * scale)) % Math.round(12 * scale) < scale
            ? -26
            : 5;
      else if (pattern === 'timber')
        shade += y % Math.round(8 * scale) < scale ? -30 : Math.sin(lx * 0.3 + ly * 1.2) * 9;
      else if (pattern === 'ice') shade += (lx + 2 * ly) % 17 === 0 ? 21 : 0;
      const offset = (y * size + x) * channels;
      for (let c = 0; c < 3; c++) rgba[offset + c] = Math.max(0, Math.min(255, rgb[c]! + shade));
      rgba[offset + 3] = 255;
    }
  return sharp(rgba, { raw: { width: size, height: size, channels } })
    .png()
    .toBuffer();
}

async function prepareProceduralTerrain(): Promise<void> {
  const tile = { anchor: { x: 0, y: 0 }, footprint: { width: 1, height: 1 } };
  const sheetKeys: readonly string[] = PREPARED_TERRAIN_MATERIALS;
  for (const { key, color } of TERRAIN_MATERIALS) {
    const size = TERRAIN_TEXTURE_SIZE;
    const surface = terrainTexture(key, color);
    const texture = await sharp(surface, {
      raw: { width: size, height: size, channels: 4 },
    })
      .png()
      .toBuffer();
    await saveSprite(`terrain/${key}/surface`, texture, tile);
    if (isFeatheredMaterial(key)) {
      for (let edge = 0; edge < 4; edge++) {
        const pixels = new Uint8Array(surface);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const u = (x + 0.5) / size;
            const v = (y + 0.5) / size;
            const distance = [v, 1 - u, 1 - v, u][edge]!;
            const along = edge & 1 ? v : u;
            pixels[(y * size + x) * 4 + 3] = Math.round(255 * terrainFeatherAlpha(distance, along));
          }
        }
        const feather = await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
          .png()
          .toBuffer();
        await saveSprite(terrainFeatherSprite(key, edge), feather, tile);
      }
    }
    if (sheetKeys.includes(key)) continue;
    const { data, info } = await sharp(
      await proceduralTerrainTexture(color, key === 'frost' || key === 'tundra-snow' ? 'ice' : ''),
    )
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let edge = 0; edge < 4; edge++) {
      const face = stratifyCliff(
        { data, width: info.width, height: info.height },
        color,
        key,
        edge,
      );
      await saveSprite(`terrain/${key}/cliff-face-${edge}`, await cliffPng(face), tile);
    }
  }
  for (const { key, color } of TERRAIN_EDGES) {
    if (key === 'natural') continue;
    await saveSprite(`terrain/edge/${key}`, await proceduralTerrainTexture(color, key), tile);
  }
}

async function cliffPng(face: ReturnType<typeof earthWallPatch>): Promise<Buffer> {
  return sharp(face.data, { raw: { width: face.width, height: face.height, channels: 4 } })
    .png()
    .toBuffer();
}

async function prepareTerrain(): Promise<void> {
  const source = await readFile(new URL('terrain-shapes.png', sourceDirectory));
  const { width, height } = await sharp(source).metadata();
  if (!width || !height) throw new Error('Could not read terrain sheet dimensions');
  const materials = PREPARED_TERRAIN_MATERIALS;
  for (let row = 0; row < materials.length; row++) {
    for (let shape = 0; shape < 16; shape++) {
      const cleaned = await cleanedImage(
        await cell(source, gridBounds(width, height, 20, 4, shape, row)),
        128,
      );
      const dimensions = await sharp(cleaned).metadata();
      const spriteId = `terrain/${materials[row]}/shape-${shape.toString(16).padStart(2, '0')}`;
      if (!dimensions.width || !dimensions.height)
        throw new Error(`Could not read cleaned terrain sprite ${spriteId}`);
      await saveSprite(spriteId, cleaned, {
        anchor: { x: Math.floor(dimensions.width / 2), y: dimensions.height },
        footprint: { width: 1, height: 1 },
      });
    }
    for (let direction = 0; direction < 4; direction++) {
      const cleaned = await cleanedImage(
        await cell(source, gridBounds(width, height, 20, 4, 16 + direction, row)),
        128,
      );
      const dimensions = await sharp(cleaned).metadata();
      if (!dimensions.width || !dimensions.height)
        throw new Error(`Could not read terrain cliff face ${materials[row]} ${direction}`);
      const raw = await sharp(cleaned).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const patch = earthWallPatch({
        data: raw.data,
        width: raw.info.width,
        height: raw.info.height,
      });
      const key = materials[row]!;
      const color = TERRAIN_MATERIALS.find((material) => material.key === key)!.color;
      const wall = await cliffPng(stratifyCliff(patch, color, key, direction));
      await saveSprite(`terrain/${materials[row]}/cliff-face-${direction}`, wall, {
        anchor: { x: 48, y: 96 },
        footprint: { width: 1, height: 1 },
      });
    }
  }
}

async function prepareProps(): Promise<void> {
  const source = await readFile(new URL('world-props.png', sourceDirectory));
  const { data, info } = await sharp(source)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const spriteIds = PREPARED_PROP_SPRITES;
  const props = cutProps(data, info.width, info.height, 4, 4);
  if (props.length !== spriteIds.length) throw new Error('Prop sheet does not match sprite list');
  for (let index = 0; index < spriteIds.length; index++) {
    const prop = props[index]!;
    const image = await sharp(prop.data, {
      raw: { width: prop.width, height: prop.height, channels: 4 },
    })
      .png()
      .toBuffer();
    const cleaned = await cleanedImage(image, 128);
    const { width: imageWidth, height: imageHeight } = await sharp(cleaned).metadata();
    if (!imageWidth || !imageHeight)
      throw new Error(`Could not read cleaned prop ${spriteIds[index]}`);
    await saveSprite(spriteIds[index]!, cleaned, {
      anchor: { x: Math.floor(imageWidth / 2), y: imageHeight },
      footprint: { width: 1, height: 1 },
    });
  }
}

async function main(): Promise<void> {
  const destination = outputDirectory.pathname;
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  await Promise.all([prepareTerrain(), prepareProceduralTerrain(), prepareProps()]);
  await renderSprites(destination);
  await renderUiIcons(destination);
}

await main();
