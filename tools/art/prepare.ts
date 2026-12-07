import { TERRAIN_EDGES, TERRAIN_MATERIALS } from '../../src/sim/map/styles';
import {
  isFeatheredMaterial,
  TERRAIN_GROUNDING_KINDS,
  terrainCornerFeatherSprite,
  terrainFeatherSprite,
  terrainGroundingSprite,
} from '../../src/render/terrain-blend';
import { hash2 } from '../sprites/noise';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';
import { renderSprites } from '../sprites/generate';
import {
  TERRAIN_TEXTURE_SIZE,
  terrainCornerFeatherPixels,
  terrainFeatherPixels,
  terrainGroundingPixels,
  terrainTexture,
} from '../sprites/models/terrain';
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
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const lx = x / scale;
      const ly = y / scale;
      const grain = (hash2(x, y, 21) - 0.5) * 22;
      const seamDark = x < 2 || x >= size - 2 ? -14 : 0;
      let dr = grain + seamDark;
      let dg = grain + seamDark;
      let db = grain + seamDark;

      if (pattern === 'masonry') {
        // Coursed dressed ashlar retaining wall with grounded coping cap, staggered stone bevels & deep mortar
        if (ly < 4.5) {
          const capBevel = ly < 1.3 ? 18 : ly > 3.6 ? -28 : 6;
          const capJoint = Math.floor(lx) % 16 === 0 ? -24 : 0;
          dr += capBevel + capJoint + 4;
          dg += capBevel + capJoint + 4;
          db += capBevel + capJoint + 2;
        } else if (ly < 6.0) {
          // Deep undercut shadow directly beneath coping ledge
          dr -= 34;
          dg -= 30;
          db -= 22;
        } else {
          const courseH = 7;
          const course = Math.floor((ly - 6) / courseH);
          const cy = ly - 6 - course * courseH;
          const blockW = 12;
          const shiftedX = lx + (course & 1) * (blockW * 0.5);
          const col = Math.floor(shiftedX / blockW);
          const cx = shiftedX - col * blockW;
          const isMortar = cy < 1.0 || cx < 1.0;
          const blockTone = (hash2(col, course, 19) - 0.5) * 26;
          const warmTone = (hash2(col, course, 53) - 0.5) * 12;
          const bevel = !isMortar
            ? (cy < 2.0 ? 15 : cy > courseH - 1.2 ? -14 : 0) +
              (cx < 2.0 ? 9 : cx > blockW - 1.2 ? -10 : 0)
            : -32;
          const moss =
            ly > 38 && hash2(Math.floor(lx * 0.6), Math.floor(ly * 0.6), 83) > 0.72 ? 1 : 0;
          dr += blockTone + warmTone + bevel - moss * 14;
          dg += blockTone + bevel + moss * 12;
          db += blockTone - warmTone * 0.7 + bevel + (isMortar ? 6 : 0) - moss * 12;
        }
      } else if (pattern === 'timber') {
        // Interlocking cedar cribwork beams with vertical retaining pilings & bolted dark iron straps
        const beamH = 8;
        const row = Math.floor(ly / beamH);
        const by = ly - row * beamH;
        const postX = lx % 24;
        const isPost = postX >= 10 && postX < 14;
        const isCap = ly < 4.5;
        const woodGrain = Math.sin(lx * 0.45 + row * 1.9 + Math.sin(ly * 0.9) * 0.8) * 10;
        if (isCap) {
          const cap = ly < 1.5 ? 24 : ly > 3.7 ? -34 : 10;
          dr += cap + woodGrain * 0.6 + 8;
          dg += cap * 0.9 + woodGrain * 0.5 + 3;
          db += cap * 0.6 + woodGrain * 0.3;
        } else if (isPost) {
          const postBevel = postX < 10.9 ? 16 : postX > 13.1 ? -20 : 4;
          const strap = by >= 3 && by < 5.2;
          const rivet = strap && (Math.abs(postX - 11.2) < 0.7 || Math.abs(postX - 12.8) < 0.7);
          if (strap) {
            dr = (rivet ? -34 : -68) + seamDark;
            dg = (rivet ? -28 : -54) + seamDark;
            db = (rivet ? -18 : -34) + seamDark;
          } else {
            const vGrain = Math.sin(ly * 1.4 + postX * 2.1) * 7;
            dr += postBevel + vGrain + 6;
            dg += postBevel * 0.88 + vGrain * 0.8;
            db += postBevel * 0.65 + vGrain * 0.5;
          }
        } else {
          const gap = by < 1.1;
          const bevel = gap ? -36 : by < 2.2 ? 16 : by > beamH - 1.3 ? -16 : 0;
          const plankVar = (hash2(row, Math.floor(lx / 24), 31) - 0.5) * 20;
          dr += bevel + plankVar + woodGrain;
          dg += bevel * 0.9 + plankVar * 0.85 + woodGrain * 0.8;
          db += bevel * 0.72 + plankVar * 0.65 + woodGrain * 0.5;
        }
      } else if (pattern === 'ice') {
        // Chiseled glacier ice blocks with bright frost crest, diagonal crystal sheen & sapphire crevices
        const blockH = 12;
        const row = Math.floor(ly / blockH);
        const by = ly - row * blockH;
        const bx = (lx + (row & 1) * 8) % 16;
        const joint = by < 1.0 || bx < 1.0;
        const crystalSheen = Math.abs(((lx * 1.2 + ly * 1.8) % 19) - 9.5) < 1.3 ? 28 : 0;
        const frostCap = ly < 4.5 ? (ly < 2.2 ? 42 : 24) : 0;
        const facet = (hash2(Math.floor((lx + (row & 1) * 8) / 16), row, 47) - 0.5) * 24;
        const bevel = !joint && (by < 2.2 || bx < 2.2) ? 18 : 0;
        dr += (joint ? -36 : facet + bevel + crystalSheen * 0.85) + frostCap;
        dg += (joint ? -22 : facet * 0.85 + bevel + crystalSheen * 0.95) + frostCap * 0.95;
        db += (joint ? -8 : facet * 0.55 + bevel + crystalSheen) + frostCap * 0.7;
      } else {
        const variation = (hash2(Math.floor(lx) >> 2, Math.floor(ly) >> 2, 7) - 0.5) * 18;
        dr += variation;
        dg += variation;
        db += variation;
      }

      const offset = (y * size + x) * channels;
      rgba[offset] = clamp(rgb[0]! + dr);
      rgba[offset + 1] = clamp(rgb[1]! + dg);
      rgba[offset + 2] = clamp(rgb[2]! + db);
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
        const pixels = terrainFeatherPixels(surface, key, edge);
        const feather = await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
          .png()
          .toBuffer();
        await saveSprite(terrainFeatherSprite(key, edge), feather, tile);
      }
      for (let corner = 0; corner < 4; corner++) {
        const pixels = terrainCornerFeatherPixels(surface, key, corner);
        const cornerFeather = await sharp(pixels, {
          raw: { width: size, height: size, channels: 4 },
        })
          .png()
          .toBuffer();
        await saveSprite(terrainCornerFeatherSprite(key, corner), cornerFeather, tile);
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
  for (const kind of TERRAIN_GROUNDING_KINDS) {
    const size = TERRAIN_TEXTURE_SIZE;
    for (let edge = 0; edge < 4; edge++) {
      const pixels = terrainGroundingPixels(kind, edge);
      const grounding = await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
        .png()
        .toBuffer();
      await saveSprite(terrainGroundingSprite(kind, edge), grounding, tile);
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
