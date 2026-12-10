import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import sharp from 'sharp';
import { categoryForSprite } from './categories';
import { MaxRectsBin } from './maxrects';
import { encodeHeight } from '../../src/render/height-encoding';
import { DEPTH_SUFFIX, depthFileFor } from '../sprites/output';

/** Largest page edge; 2048 is safe on mobile GPUs. */
export const MAX_PAGE_SIZE = 2048;
/** Atlas height pages are lossless WebP: byte-exact like PNG and much smaller to download. */
export const ATLAS_DEPTH_SUFFIX = '.depth.webp';
/** Transparent gutter between packed frames to prevent neighbouring texels from bleeding in scaled draws. */
export const SPRITE_PADDING = 2;
/** Directory under the sprite output holding the page PNGs; excluded from packer input. */
export const ATLAS_PAGE_DIRECTORY = 'atlas';

export interface SpriteFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PackedSpriteFrame extends SpriteFrame {
  /** Index into `AtlasManifest.pages`. */
  page: number;
}

export interface SpriteMetadata {
  frames: SpriteFrame[];
  anchor: { x: number; y: number };
  footprint: { width: number; height: number };
  /** Drawn at its frame size (divided by `pixelScale`) with the anchor on the projected point. */
  native?: boolean;
  /** Baked pixel density relative to the 64x32 logical tile grid (omitted when 1). */
  pixelScale?: number;
}

export interface AtlasPage {
  /** PNG path relative to the manifest. */
  file: string;
  /** Height-map page with the same layout as `file` (see src/render/height-encoding.ts). */
  depthFile: string;
  width: number;
  height: number;
  category: string;
}

export interface AtlasCategory {
  /** Lazy categories load the first time one of their sprites is wanted. */
  lazy: boolean;
  /** Indices into `pages`. */
  pages: number[];
}

export interface PackedSpriteMetadata extends Omit<SpriteMetadata, 'frames'> {
  category: string;
  frames: PackedSpriteFrame[];
}

export interface AtlasManifest {
  pages: AtlasPage[];
  categories: Record<string, AtlasCategory>;
  sprites: Record<string, PackedSpriteMetadata>;
}

interface SourceFrame {
  key: string;
  spriteKey: string;
  frameIndex: number;
  sourcePath: string;
  /** Baked height map beside the source PNG, if the sprite has one. */
  depthPath: string | null;
  region: SpriteFrame;
  /** Frame-local anchor, used to give sprites without a height map an upright card. */
  anchor: { x: number; y: number };
  /** Baked pixel density (1 for classic sprites, 2 for Retina sprites). */
  pixelScale: number;
}

interface PackedFrame extends SourceFrame {
  page: number;
  x: number;
  y: number;
}

function roundUp(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple;
}

async function listPngs(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? listPngs(path)
        : Promise.resolve(
            entry.isFile() && entry.name.endsWith('.png') && !entry.name.endsWith(DEPTH_SUFFIX)
              ? [path]
              : [],
          );
    }),
  );
  return files.flat().sort((left, right) => left.localeCompare(right));
}

function normalizeKey(path: string): string {
  return path.split(sep).join('/');
}

function validateRegion(region: SpriteFrame, width: number, height: number, file: string): void {
  const values = [region.x, region.y, region.width, region.height];
  if (
    !values.every(Number.isInteger) ||
    region.x < 0 ||
    region.y < 0 ||
    region.width <= 0 ||
    region.height <= 0 ||
    region.x + region.width > width ||
    region.y + region.height > height
  ) {
    throw new Error(`Invalid frame region in ${file}`);
  }
}

/**
 * Smallest box, in frame-local pixels, that holds every non-transparent pixel of all frames.
 * Returns null when the frames differ in size (the shared box would not be meaningful), when the
 * box is the whole frame, or when every pixel is transparent.
 */
function opaqueBoundsFromRaw(
  data: Buffer,
  imageWidth: number,
  regions: readonly SpriteFrame[],
): { left: number; top: number; width: number; height: number } | null {
  const { width: frameWidth, height: frameHeight } = regions[0];
  if (regions.some((region) => region.width !== frameWidth || region.height !== frameHeight))
    return null;
  let left = frameWidth;
  let top = frameHeight;
  let right = -1;
  let bottom = -1;
  for (const region of regions) {
    for (let y = 0; y < frameHeight; y++) {
      const rowStart = (region.y + y) * imageWidth + region.x;
      for (let x = 0; x < frameWidth; x++) {
        if (data[(rowStart + x) * 4 + 3] === 0) continue;
        if (x < left) left = x;
        if (y < top) top = y;
        if (x > right) right = x;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < left || bottom < top) return null;
  if (left === 0 && top === 0 && right === frameWidth - 1 && bottom === frameHeight - 1)
    return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

async function loadSpriteFile(
  inputDir: string,
  file: string,
): Promise<{
  spriteKey: string;
  meta: Omit<SpriteMetadata, 'frames'>;
  frames: SourceFrame[];
}> {
  const pngRelative = relative(inputDir, file);
  const spriteKey = normalizeKey(pngRelative.slice(0, -4));
  const metadataPath = join(dirname(file), `${basename(file, '.png')}.json`);

  let authored: SpriteMetadata | null = null;
  try {
    authored = JSON.parse(await readFile(metadataPath, 'utf8')) as SpriteMetadata;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  let width: number;
  let height: number;
  let rawData: Buffer | null = null;
  if (authored?.native) {
    const decoded = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    width = decoded.info.width;
    height = decoded.info.height;
    rawData = decoded.data;
  } else {
    const info = await sharp(file).metadata();
    if (!info.width || !info.height) throw new Error(`Could not read image dimensions for ${file}`);
    width = info.width;
    height = info.height;
  }

  if (!authored) {
    authored = {
      frames: [{ x: 0, y: 0, width, height }],
      anchor: { x: Math.floor(width / 2), y: height },
      footprint: { width: 1, height: 1 },
    };
  }

  if (
    !Array.isArray(authored.frames) ||
    authored.frames.length === 0 ||
    !Number.isFinite(authored.anchor?.x) ||
    !Number.isFinite(authored.anchor?.y) ||
    !Number.isFinite(authored.footprint?.width) ||
    !Number.isFinite(authored.footprint?.height) ||
    authored.footprint.width <= 0 ||
    authored.footprint.height <= 0 ||
    (authored.pixelScale !== undefined &&
      (!Number.isFinite(authored.pixelScale) || authored.pixelScale <= 0))
  ) {
    throw new Error(`Invalid sprite metadata in ${metadataPath}`);
  }

  authored.frames.forEach((region) => validateRegion(region, width, height, metadataPath));
  const trim = rawData ? opaqueBoundsFromRaw(rawData, width, authored.frames) : null;
  const regions = trim
    ? authored.frames.map((region) => ({
        x: region.x + trim.left,
        y: region.y + trim.top,
        width: trim.width,
        height: trim.height,
      }))
    : authored.frames;
  const depthPath = await access(depthFileFor(file)).then(
    () => depthFileFor(file),
    () => null,
  );
  const anchor = trim
    ? { x: authored.anchor.x - trim.left, y: authored.anchor.y - trim.top }
    : authored.anchor;
  const pixelScale = authored.pixelScale ?? 1;
  const meta: Omit<SpriteMetadata, 'frames'> = {
    anchor,
    footprint: authored.footprint,
    ...(authored.native ? { native: true } : {}),
    ...(pixelScale !== 1 ? { pixelScale } : {}),
  };
  const frames: SourceFrame[] = regions.map((region, frameIndex) => ({
    key: `${spriteKey}\u0000${String(frameIndex).padStart(6, '0')}`,
    spriteKey,
    frameIndex,
    sourcePath: file,
    depthPath,
    region,
    anchor,
    pixelScale,
  }));
  return { spriteKey, meta, frames };
}

async function loadSprites(inputDir: string): Promise<{
  frames: SourceFrame[];
  metadata: Map<string, Omit<SpriteMetadata, 'frames'>>;
}> {
  const files = (await listPngs(inputDir)).filter(
    (file) =>
      !['ui', ATLAS_PAGE_DIRECTORY].includes(normalizeKey(relative(inputDir, file)).split('/')[0]),
  );
  const frames: SourceFrame[] = [];
  const metadata = new Map<string, Omit<SpriteMetadata, 'frames'>>();
  const batchSize = 32;
  for (let i = 0; i < files.length; i += batchSize) {
    const loaded = await Promise.all(
      files.slice(i, i + batchSize).map((file) => loadSpriteFile(inputDir, file)),
    );
    for (const item of loaded) {
      metadata.set(item.spriteKey, item.meta);
      for (const frame of item.frames) frames.push(frame);
    }
  }
  return { frames, metadata };
}

/** Copies a rectangular RGBA region from `src` into `dst` at `(dstX, dstY)`. */
function blitRgba(
  src: Buffer,
  srcWidth: number,
  region: SpriteFrame,
  dst: Buffer,
  dstWidth: number,
  dstX: number,
  dstY: number,
): void {
  const rowBytes = region.width * 4;
  for (let row = 0; row < region.height; row++) {
    const srcStart = ((region.y + row) * srcWidth + region.x) * 4;
    const dstStart = ((dstY + row) * dstWidth + dstX) * 4;
    src.copy(dst, dstStart, srcStart, srcStart + rowBytes);
  }
}

/** Writes upright-card heights for a frame without a baked height map directly into `dst`. */
function blitFallbackDepth(
  colour: Buffer,
  srcWidth: number,
  frame: PackedFrame,
  dst: Buffer,
  dstWidth: number,
): void {
  const { x: sx, y: sy, width, height } = frame.region;
  const levelsPerPixel = 16 * frame.pixelScale;
  for (let row = 0; row < height; row++) {
    const [hi, lo] = encodeHeight((frame.anchor.y - row - 0.5) / levelsPerPixel);
    const srcRow = (sy + row) * srcWidth + sx;
    const dstRow = (frame.y + row) * dstWidth + frame.x;
    for (let col = 0; col < width; col++) {
      if (colour[(srcRow + col) * 4 + 3] === 0) continue;
      const at = (dstRow + col) * 4;
      dst[at] = hi;
      dst[at + 1] = lo;
      dst[at + 3] = 255;
    }
  }
}

async function writeAtlasPage(
  outputDir: string,
  page: AtlasPage,
  frames: readonly PackedFrame[],
): Promise<void> {
  const colourPage = Buffer.alloc(page.width * page.height * 4);
  const depthPage = Buffer.alloc(page.width * page.height * 4);
  const bySource = new Map<string, PackedFrame[]>();
  for (const frame of frames) {
    let group = bySource.get(frame.sourcePath);
    if (!group) bySource.set(frame.sourcePath, (group = []));
    group.push(frame);
  }
  const sources = [...bySource.values()];
  const batchSize = 16;
  for (let i = 0; i < sources.length; i += batchSize) {
    await Promise.all(
      sources.slice(i, i + batchSize).map(async (group) => {
        const first = group[0]!;
        const colour = await sharp(first.sourcePath)
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const depth = first.depthPath
          ? await sharp(first.depthPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
          : null;
        for (const frame of group) {
          blitRgba(
            colour.data,
            colour.info.width,
            frame.region,
            colourPage,
            page.width,
            frame.x,
            frame.y,
          );
          if (depth) {
            blitRgba(
              depth.data,
              depth.info.width,
              frame.region,
              depthPage,
              page.width,
              frame.x,
              frame.y,
            );
          } else {
            blitFallbackDepth(colour.data, colour.info.width, frame, depthPage, page.width);
          }
        }
      }),
    );
  }
  await Promise.all([
    sharp(colourPage, { raw: { width: page.width, height: page.height, channels: 4 } })
      .png({ compressionLevel: 9, adaptiveFiltering: false })
      .toFile(join(outputDir, page.file)),
    // Lossless WebP decodes to the same bytes as PNG at about 40% of the size for height pages.
    sharp(depthPage, { raw: { width: page.width, height: page.height, channels: 4 } })
      .webp({ lossless: true, exact: true, effort: 2 })
      .toFile(join(outputDir, page.depthFile)),
  ]);
}

/** Pack PNG sprites and their authored JSON frame metadata into deterministic per-category pages. */
export async function packSprites(inputDir: string, outputDir: string): Promise<AtlasManifest> {
  const { frames: sourceFrames, metadata: sourceMetadata } = await loadSprites(inputDir);
  if (sourceFrames.length === 0) throw new Error(`No PNG sprites found in ${inputDir}`);

  const categories = new Map<string, { lazy: boolean; frames: SourceFrame[] }>();
  const spriteCategory = new Map<string, string>();
  for (const spriteKey of sourceMetadata.keys()) {
    const { name, lazy } = categoryForSprite(spriteKey);
    spriteCategory.set(spriteKey, name);
    if (!categories.has(name)) categories.set(name, { lazy, frames: [] });
  }
  for (const frame of sourceFrames)
    categories.get(spriteCategory.get(frame.spriteKey)!)!.frames.push(frame);

  const pages: AtlasPage[] = [];
  const pageFrames: PackedFrame[][] = [];
  const manifestCategories: Record<string, AtlasCategory> = {};
  for (const name of [...categories.keys()].sort((left, right) => left.localeCompare(right))) {
    const { lazy, frames } = categories.get(name)!;
    const sorted = [...frames].sort(
      (left, right) =>
        right.region.height * right.region.width - left.region.height * left.region.width ||
        right.region.height - left.region.height ||
        right.region.width - left.region.width ||
        left.key.localeCompare(right.key),
    );
    const bins: { bin: MaxRectsBin; frames: PackedFrame[]; width: number; height: number }[] = [];
    for (const frame of sorted) {
      if (
        frame.region.width + SPRITE_PADDING * 2 > MAX_PAGE_SIZE ||
        frame.region.height + SPRITE_PADDING * 2 > MAX_PAGE_SIZE
      )
        throw new Error(
          `Sprite ${frame.spriteKey} (${frame.region.width}x${frame.region.height}) exceeds the ` +
            `${MAX_PAGE_SIZE}px page limit`,
        );
      let placed = null;
      const paddedWidth = frame.region.width + SPRITE_PADDING * 2;
      const paddedHeight = frame.region.height + SPRITE_PADDING * 2;
      let target = bins.find((candidate) => {
        placed = candidate.bin.insert(paddedWidth, paddedHeight);
        return placed !== null;
      });
      if (!target) {
        target = {
          bin: new MaxRectsBin(MAX_PAGE_SIZE, MAX_PAGE_SIZE),
          frames: [],
          width: 0,
          height: 0,
        };
        bins.push(target);
        placed = target.bin.insert(paddedWidth, paddedHeight);
      }
      const rect = placed!;
      target.frames.push({
        ...frame,
        page: -1,
        x: rect.x + SPRITE_PADDING,
        y: rect.y + SPRITE_PADDING,
      });
      target.width = Math.max(target.width, rect.x + paddedWidth);
      target.height = Math.max(target.height, rect.y + paddedHeight);
    }
    manifestCategories[name] = { lazy, pages: [] };
    bins.forEach((entry, binIndex) => {
      const page = pages.length;
      manifestCategories[name].pages.push(page);
      pages.push({
        file: `${ATLAS_PAGE_DIRECTORY}/${name}-${binIndex}.png`,
        depthFile: `${ATLAS_PAGE_DIRECTORY}/${name}-${binIndex}${ATLAS_DEPTH_SUFFIX}`,
        width: roundUp(entry.width, 4),
        height: roundUp(entry.height, 4),
        category: name,
      });
      pageFrames.push(entry.frames.map((frame) => ({ ...frame, page })));
    });
  }

  await rm(join(outputDir, ATLAS_PAGE_DIRECTORY), { recursive: true, force: true });
  await mkdir(join(outputDir, ATLAS_PAGE_DIRECTORY), { recursive: true });
  const pageBatchSize = 2;
  for (let index = 0; index < pages.length; index += pageBatchSize) {
    await Promise.all(
      pages
        .slice(index, index + pageBatchSize)
        .map((page, offset) => writeAtlasPage(outputDir, page, pageFrames[index + offset]!)),
    );
  }

  const atlasFrames = new Map<string, PackedSpriteFrame>();
  for (const frame of pageFrames.flat()) {
    atlasFrames.set(frame.key, {
      page: frame.page,
      x: frame.x,
      y: frame.y,
      width: frame.region.width,
      height: frame.region.height,
    });
  }

  const framesBySprite = new Map<string, SourceFrame[]>();
  for (const frame of sourceFrames) {
    let list = framesBySprite.get(frame.spriteKey);
    if (!list) framesBySprite.set(frame.spriteKey, (list = []));
    list.push(frame);
  }

  const sprites = Object.fromEntries(
    [...sourceMetadata.keys()]
      .sort((left, right) => left.localeCompare(right))
      .map((spriteKey) => [
        spriteKey,
        {
          category: spriteCategory.get(spriteKey)!,
          frames: (framesBySprite.get(spriteKey) ?? [])
            .sort((left, right) => left.frameIndex - right.frameIndex)
            .map((frame) => atlasFrames.get(frame.key)!),
          ...sourceMetadata.get(spriteKey)!,
        },
      ]),
  );
  const manifest: AtlasManifest = { pages, categories: manifestCategories, sprites };
  await writeFile(join(outputDir, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  return manifest;
}
