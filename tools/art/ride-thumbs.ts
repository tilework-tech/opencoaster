import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { RIDE_CATALOG } from '../../src/sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { designCacheKey, designPreviewScene } from '../../src/designs/design-preview';
import type { DesignPreviewScene } from '../../src/designs/design-preview';
import { worldToScreen } from '../../src/render/projection';
import {
  RIDE_THUMB_CATEGORY,
  designThumbSpriteKey,
  rideThumbSpriteKey,
} from '../../src/render/ride-thumb-keys';
import { fitPreview, PREVIEW_MAX_SCALE, ridePreviewItems } from '../../src/ui/ride-preview';
import type { PreviewFit, PreviewItem } from '../../src/ui/ride-preview';
import { MaxRectsBin } from './maxrects';
import { ATLAS_PAGE_DIRECTORY, MAX_PAGE_SIZE, SPRITE_PADDING } from './pack';
import type { AtlasManifest, PackedSpriteFrame, PackedSpriteMetadata } from './pack';

/** 2x Retina bake box for ride/stall/facility menu thumbnails (2:1 aspect ratio). */
export const RIDE_THUMB_WIDTH = 208;
export const RIDE_THUMB_HEIGHT = 104;
const RIDE_THUMB_PIXEL_RATIO = 2;
const RIDE_THUMB_MARGIN = 4 * RIDE_THUMB_PIXEL_RATIO;

/** 2x Retina bake box for built-in track design menu thumbnails (16:11 aspect ratio). */
export const DESIGN_THUMB_WIDTH = 256;
export const DESIGN_THUMB_HEIGHT = 176;
const DESIGN_THUMB_PIXEL_RATIO = 2;
const DESIGN_THUMB_MARGIN = 4 * DESIGN_THUMB_PIXEL_RATIO;
const DESIGN_THUMB_MAX_SCALE = 2 * DESIGN_THUMB_PIXEL_RATIO;

const WEBP_QUALITY = 69;

interface RawImage {
  data: Buffer;
  width: number;
  height: number;
}

interface ResolvedNodeItem {
  item: PreviewItem;
  frame: PackedSpriteFrame;
  anchor: { x: number; y: number };
  pixelScale: number;
  image: RawImage;
}

interface BakedThumb {
  key: string;
  data: Buffer;
  width: number;
  height: number;
}

function roundUp(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple;
}

function resolveItemsFromManifest(
  manifest: AtlasManifest,
  pageCache: Map<number, RawImage>,
  items: readonly PreviewItem[],
): ResolvedNodeItem[] {
  const out: ResolvedNodeItem[] = [];
  for (const item of items) {
    const hash = item.key.lastIndexOf('#');
    const name = hash < 0 ? item.key : item.key.slice(0, hash);
    const entry = manifest.sprites[name];
    if (!entry) continue;
    const index = hash < 0 ? 0 : Number(item.key.slice(hash + 1));
    const frame = entry.frames[index] ?? entry.frames[0];
    if (!frame) continue;
    const image = pageCache.get(frame.page);
    if (!image) continue;
    out.push({
      item,
      frame,
      anchor: entry.anchor,
      pixelScale: entry.pixelScale ?? 1,
      image,
    });
  }
  return out;
}

function boundsOf(resolved: readonly ResolvedNodeItem[]): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { item, frame, anchor, pixelScale } of resolved) {
    bounds.left = Math.min(bounds.left, item.x - anchor.x / pixelScale);
    bounds.top = Math.min(bounds.top, item.y - anchor.y / pixelScale);
    bounds.right = Math.max(
      bounds.right,
      item.x - anchor.x / pixelScale + frame.width / pixelScale,
    );
    bounds.bottom = Math.max(
      bounds.bottom,
      item.y - anchor.y / pixelScale + frame.height / pixelScale,
    );
  }
  return bounds;
}

/** Alpha-over compositing of a single pixel (non-premultiplied RGBA) onto `dst`. */
function blendPixel(
  dst: Buffer,
  dstOffset: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
): void {
  if (sa <= 0) return;
  if (sa >= 255) {
    dst[dstOffset] = sr;
    dst[dstOffset + 1] = sg;
    dst[dstOffset + 2] = sb;
    dst[dstOffset + 3] = 255;
    return;
  }
  const srcA = sa / 255;
  const dstA = dst[dstOffset + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const invOutA = 1 / outA;
  const keep = dstA * (1 - srcA);
  dst[dstOffset] = Math.min(255, Math.round((sr * srcA + dst[dstOffset]! * keep) * invOutA));
  dst[dstOffset + 1] = Math.min(
    255,
    Math.round((sg * srcA + dst[dstOffset + 1]! * keep) * invOutA),
  );
  dst[dstOffset + 2] = Math.min(
    255,
    Math.round((sb * srcA + dst[dstOffset + 2]! * keep) * invOutA),
  );
  dst[dstOffset + 3] = Math.min(255, Math.round(outA * 255));
}

/**
 * Composites `frame` from `src` onto `dst` at `(dx, dy, dw, dh)` using nearest-neighbour when
 * `smooth === false`, premultiplied area/box filtering when downscaling, or premultiplied bilinear
 * interpolation when fractionally upscaling.
 */
function compositeSprite(
  src: RawImage,
  frame: PackedSpriteFrame,
  dst: Buffer,
  dstW: number,
  dstH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  smooth: boolean,
): void {
  const x0 = Math.max(0, dx);
  const y0 = Math.max(0, dy);
  const x1 = Math.min(dstW, dx + dw);
  const y1 = Math.min(dstH, dy + dh);
  if (x0 >= x1 || y0 >= y1) return;

  const srcData = src.data;
  const srcStride = src.width;
  const fx = frame.x;
  const fy = frame.y;
  const fw = frame.width;
  const fh = frame.height;

  if (!smooth) {
    for (let y = y0; y < y1; y++) {
      const sy = Math.min(fh - 1, Math.floor(((y - dy) * fh) / dh));
      const srcRow = (fy + sy) * srcStride + fx;
      const dstRow = y * dstW;
      for (let x = x0; x < x1; x++) {
        const sx = Math.min(fw - 1, Math.floor(((x - dx) * fw) / dw));
        const si = (srcRow + sx) * 4;
        const sa = srcData[si + 3]!;
        if (sa === 0) continue;
        blendPixel(dst, (dstRow + x) * 4, srcData[si]!, srcData[si + 1]!, srcData[si + 2]!, sa);
      }
    }
    return;
  }

  const downscaleX = dw < fw;
  const downscaleY = dh < fh;

  if (downscaleX || downscaleY) {
    // Premultiplied-alpha box/area filter preserves thin 1px coaster rails and supports crisply.
    const scaleX = fw / dw;
    const scaleY = fh / dh;
    for (let y = y0; y < y1; y++) {
      const sy0 = (y - dy) * scaleY;
      const sy1 = Math.min(fh, sy0 + scaleY);
      const iy0 = Math.floor(sy0);
      const iy1 = Math.min(fh - 1, Math.floor(sy1 - 1e-6));
      const dstRow = y * dstW;
      for (let x = x0; x < x1; x++) {
        const sx0 = (x - dx) * scaleX;
        const sx1 = Math.min(fw, sx0 + scaleX);
        const ix0 = Math.floor(sx0);
        const ix1 = Math.min(fw - 1, Math.floor(sx1 - 1e-6));

        let pr = 0;
        let pg = 0;
        let pb = 0;
        let pa = 0;
        let totalW = 0;

        for (let py = iy0; py <= iy1; py++) {
          const wy = Math.min(py + 1, sy1) - Math.max(py, sy0);
          const srcRow = (fy + py) * srcStride + fx;
          for (let px = ix0; px <= ix1; px++) {
            const wx = Math.min(px + 1, sx1) - Math.max(px, sx0);
            const w = wx * wy;
            totalW += w;
            const si = (srcRow + px) * 4;
            const a = srcData[si + 3]!;
            if (a === 0) continue;
            const wa = w * a;
            pr += srcData[si]! * wa;
            pg += srcData[si + 1]! * wa;
            pb += srcData[si + 2]! * wa;
            pa += wa;
          }
        }
        if (pa <= 0 || totalW <= 0) continue;
        const avgA = pa / totalW;
        if (avgA < 0.5) continue;
        blendPixel(
          dst,
          (dstRow + x) * 4,
          Math.min(255, Math.round(pr / pa)),
          Math.min(255, Math.round(pg / pa)),
          Math.min(255, Math.round(pb / pa)),
          Math.min(255, Math.round(avgA)),
        );
      }
    }
    return;
  }

  // Premultiplied bilinear interpolation for fractional magnification.
  for (let y = y0; y < y1; y++) {
    const gy = ((y - dy + 0.5) * fh) / dh - 0.5;
    const iy0 = Math.max(0, Math.min(fh - 1, Math.floor(gy)));
    const iy1 = Math.max(0, Math.min(fh - 1, iy0 + 1));
    const ty = Math.max(0, Math.min(1, gy - iy0));
    const dstRow = y * dstW;
    for (let x = x0; x < x1; x++) {
      const gx = ((x - dx + 0.5) * fw) / dw - 0.5;
      const ix0 = Math.max(0, Math.min(fw - 1, Math.floor(gx)));
      const ix1 = Math.max(0, Math.min(fw - 1, ix0 + 1));
      const tx = Math.max(0, Math.min(1, gx - ix0));

      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;

      const i00 = ((fy + iy0) * srcStride + (fx + ix0)) * 4;
      const i10 = ((fy + iy0) * srcStride + (fx + ix1)) * 4;
      const i01 = ((fy + iy1) * srcStride + (fx + ix0)) * 4;
      const i11 = ((fy + iy1) * srcStride + (fx + ix1)) * 4;

      const a00 = srcData[i00 + 3]! * w00;
      const a10 = srcData[i10 + 3]! * w10;
      const a01 = srcData[i01 + 3]! * w01;
      const a11 = srcData[i11 + 3]! * w11;
      const pa = a00 + a10 + a01 + a11;
      if (pa < 0.5) continue;
      const sr =
        (srcData[i00]! * a00 + srcData[i10]! * a10 + srcData[i01]! * a01 + srcData[i11]! * a11) /
        pa;
      const sg =
        (srcData[i00 + 1]! * a00 +
          srcData[i10 + 1]! * a10 +
          srcData[i01 + 1]! * a01 +
          srcData[i11 + 1]! * a11) /
        pa;
      const sb =
        (srcData[i00 + 2]! * a00 +
          srcData[i10 + 2]! * a10 +
          srcData[i01 + 2]! * a01 +
          srcData[i11 + 2]! * a11) /
        pa;
      blendPixel(
        dst,
        (dstRow + x) * 4,
        Math.min(255, Math.round(sr)),
        Math.min(255, Math.round(sg)),
        Math.min(255, Math.round(sb)),
        Math.min(255, Math.round(pa)),
      );
    }
  }
}

function compositeResolvedItems(
  dst: Buffer,
  dstW: number,
  dstH: number,
  resolved: readonly ResolvedNodeItem[],
  fit: PreviewFit,
): void {
  for (const { item, frame, anchor, pixelScale, image } of resolved) {
    const ratio = fit.scale / pixelScale;
    const smooth = ratio < 1 || !Number.isInteger(ratio);
    const dx = Math.round(fit.originX + (item.x - anchor.x / pixelScale) * fit.scale);
    const dy = Math.round(fit.originY + (item.y - anchor.y / pixelScale) * fit.scale);
    const dw = Math.max(1, Math.round((frame.width / pixelScale) * fit.scale));
    const dh = Math.max(1, Math.round((frame.height / pixelScale) * fit.scale));
    compositeSprite(image, frame, dst, dstW, dstH, dx, dy, dw, dh, smooth);
  }
}

function trimTransparent(data: Buffer, width: number, height: number): RawImage {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (data[(row + x) * 4 + 3] === 0) continue;
      if (x < left) left = x;
      if (y < top) top = y;
      if (x > right) right = x;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left || bottom < top) {
    return { data: Buffer.alloc(4), width: 1, height: 1 };
  }
  const tw = right - left + 1;
  const th = bottom - top + 1;
  const trimmed = Buffer.alloc(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const srcStart = ((top + y) * width + left) * 4;
    data.copy(trimmed, y * tw * 4, srcStart, srcStart + tw * 4);
  }
  return { data: trimmed, width: tw, height: th };
}

/** Renders the park-grass plinth + sky backdrop SVG matching `drawParkGrassBackdrop` in design-preview.ts. */
async function renderDesignBackdrop(
  scene: DesignPreviewScene,
  fit: PreviewFit,
  width: number,
  height: number,
): Promise<Buffer> {
  const toCanvas = ([x, y]: [number, number]): [number, number] => [
    fit.originX + x * fit.scale,
    fit.originY + y * fit.scale,
  ];
  const corners = scene.lawnCorners.map(toCanvas);
  const skirtDepth = Math.max(3, Math.round(10 * fit.scale));
  const polyPoints = corners.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

  const stepX = Math.max(1, Math.ceil(scene.map.width / 18));
  const stepY = Math.max(1, Math.ceil(scene.map.height / 18));
  const gridWidth = Math.max(0.75, Math.min(1.25, fit.scale * 0.9));
  const gridSegments: string[] = [];
  for (let gx = scene.lawn.minX + stepX; gx < scene.lawn.maxX; gx += stepX) {
    const [x0, y0] = toCanvas(worldToScreen(gx, scene.lawn.minY, 0, scene.rotation, scene.map));
    const [x1, y1] = toCanvas(worldToScreen(gx, scene.lawn.maxY, 0, scene.rotation, scene.map));
    gridSegments.push(`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  for (let gy = scene.lawn.minY + stepY; gy < scene.lawn.maxY; gy += stepY) {
    const [x0, y0] = toCanvas(worldToScreen(scene.lawn.minX, gy, 0, scene.rotation, scene.map));
    const [x1, y1] = toCanvas(worldToScreen(scene.lawn.maxX, gy, 0, scene.rotation, scene.map));
    gridSegments.push(`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }

  const lowest = corners.reduce((best, pt, idx) => (pt[1] > corners[best]![1] ? idx : best), 0);
  const leftEdge = corners[(lowest + 1) & 3]!;
  const frontCorner = corners[lowest]!;
  const rightEdge = corners[(lowest + 3) & 3]!;

  const leftSkirt = [
    [leftEdge[0], leftEdge[1]],
    [frontCorner[0], frontCorner[1]],
    [frontCorner[0], frontCorner[1] + skirtDepth],
    [leftEdge[0], leftEdge[1] + skirtDepth],
  ]
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
  const rightSkirt = [
    [frontCorner[0], frontCorner[1]],
    [rightEdge[0], rightEdge[1]],
    [rightEdge[0], rightEdge[1] + skirtDepth],
    [frontCorner[0], frontCorner[1] + skirtDepth],
  ]
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3a5547"/>
      <stop offset="55%" stop-color="#2f493c"/>
      <stop offset="100%" stop-color="#243a30"/>
    </linearGradient>
    <linearGradient id="grass" x1="${corners[0]![0].toFixed(2)}" y1="${corners[0]![1].toFixed(2)}" x2="${corners[2]![0].toFixed(2)}" y2="${corners[2]![1].toFixed(2)}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#72ab48"/>
      <stop offset="50%" stop-color="#629a3c"/>
      <stop offset="100%" stop-color="#548933"/>
    </linearGradient>
    <clipPath id="lawnClip"><polygon points="${polyPoints}"/></clipPath>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#sky)"/>
  <polygon points="${polyPoints}" fill="url(#grass)"/>
  <path d="${gridSegments.join('')}" clip-path="url(#lawnClip)" fill="none" stroke="rgba(34,62,22,0.22)" stroke-width="${gridWidth.toFixed(2)}"/>
  <polygon points="${leftSkirt}" fill="#5c452f"/>
  <polygon points="${rightSkirt}" fill="#75593e"/>
  <polygon points="${polyPoints}" fill="none" stroke="rgba(218,240,175,0.38)" stroke-width="1"/>
</svg>`;

  const rendered = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
  return Buffer.from(rendered);
}

/**
 * Bakes one crisp 2x Retina menu thumbnail per `RideType` in `RIDE_CATALOG` and one per built-in
 * track design in `BUILTIN_DESIGNS`, packing them into an eager `ride-thumbs` WebP atlas sheet
 * (`depthFile: ''`) and appending the entries to `manifest.json`.
 */
export async function bakeRideThumbnails(
  outputDir: string,
  manifest: AtlasManifest,
): Promise<{ pageFiles: string[]; thumbCount: number }> {
  // Strip any previously baked ride-thumbs entries so repeated invocations stay idempotent.
  if (manifest.categories[RIDE_THUMB_CATEGORY]) {
    const existingPages = new Set(manifest.categories[RIDE_THUMB_CATEGORY].pages);
    manifest.pages = manifest.pages.filter((_, idx) => !existingPages.has(idx));
    delete manifest.categories[RIDE_THUMB_CATEGORY];
    for (const key of Object.keys(manifest.sprites)) {
      if (manifest.sprites[key]?.category === RIDE_THUMB_CATEGORY) delete manifest.sprites[key];
    }
  }
  const rideDefs = Object.values(RIDE_CATALOG).sort((a, b) => a.id - b.id);
  const ridePlan = rideDefs.map((def) => ({
    key: rideThumbSpriteKey(def.id),
    items: ridePreviewItems({ type: def.id, dir: 0, rotation: 0, phase: 0, tick: 0 }),
  }));
  const designPlan = BUILTIN_DESIGNS.map((design) => ({
    key: designThumbSpriteKey(designCacheKey(design)),
    scene: designPreviewScene(design, 0),
  }));

  // Collect ONLY the atlas page indices referenced by ride & design previews.
  const neededPages = new Set<number>();
  const recordKeys = (items: readonly PreviewItem[]) => {
    for (const item of items) {
      const hash = item.key.lastIndexOf('#');
      const name = hash < 0 ? item.key : item.key.slice(0, hash);
      const entry = manifest.sprites[name];
      if (!entry) continue;
      const index = hash < 0 ? 0 : Number(item.key.slice(hash + 1));
      const frame = entry.frames[index] ?? entry.frames[0];
      if (frame) neededPages.add(frame.page);
    }
  };
  for (const r of ridePlan) recordKeys(r.items);
  for (const d of designPlan) recordKeys(d.scene.items);

  // Decode only needed pages once in small batches.
  const pageCache = new Map<number, RawImage>();
  const pageList = [...neededPages].sort((a, b) => a - b);
  const decodeBatch = 16;
  for (let i = 0; i < pageList.length; i += decodeBatch) {
    await Promise.all(
      pageList.slice(i, i + decodeBatch).map(async (pageIndex) => {
        const pageInfo = manifest.pages[pageIndex];
        if (!pageInfo) return;
        const decoded = await sharp(join(outputDir, pageInfo.file))
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        pageCache.set(pageIndex, {
          data: decoded.data,
          width: decoded.info.width,
          height: decoded.info.height,
        });
      }),
    );
  }

  const thumbs: BakedThumb[] = [];

  for (const { key, items } of ridePlan) {
    const resolved = resolveItemsFromManifest(manifest, pageCache, items);
    if (resolved.length === 0) continue;
    const bounds = boundsOf(resolved);
    const fit = fitPreview(
      bounds,
      { width: RIDE_THUMB_WIDTH, height: RIDE_THUMB_HEIGHT },
      RIDE_THUMB_MARGIN,
      Math.max(1, Math.floor(PREVIEW_MAX_SCALE * RIDE_THUMB_PIXEL_RATIO)),
    );
    const canvas = Buffer.alloc(RIDE_THUMB_WIDTH * RIDE_THUMB_HEIGHT * 4);
    compositeResolvedItems(canvas, RIDE_THUMB_WIDTH, RIDE_THUMB_HEIGHT, resolved, fit);
    const trimmed = trimTransparent(canvas, RIDE_THUMB_WIDTH, RIDE_THUMB_HEIGHT);
    thumbs.push({ key, ...trimmed });
  }

  for (const { key, scene } of designPlan) {
    const resolved = resolveItemsFromManifest(manifest, pageCache, scene.items);
    if (resolved.length === 0) continue;
    const spriteBounds = boundsOf(resolved);
    const fullBounds = { ...spriteBounds };
    for (const [x, y] of scene.lawnCorners) {
      fullBounds.left = Math.min(fullBounds.left, x);
      fullBounds.top = Math.min(fullBounds.top, y);
      fullBounds.right = Math.max(fullBounds.right, x);
      fullBounds.bottom = Math.max(fullBounds.bottom, y + 10);
    }
    const fit = fitPreview(
      fullBounds,
      { width: DESIGN_THUMB_WIDTH, height: DESIGN_THUMB_HEIGHT },
      DESIGN_THUMB_MARGIN,
      Math.max(1, DESIGN_THUMB_MAX_SCALE),
    );
    const canvas = await renderDesignBackdrop(scene, fit, DESIGN_THUMB_WIDTH, DESIGN_THUMB_HEIGHT);
    compositeResolvedItems(canvas, DESIGN_THUMB_WIDTH, DESIGN_THUMB_HEIGHT, resolved, fit);
    thumbs.push({ key, data: canvas, width: DESIGN_THUMB_WIDTH, height: DESIGN_THUMB_HEIGHT });
  }

  pageCache.clear();

  // Pack all baked thumbnails into compact MaxRects page(s) (target: 1 page <= 2048x2048).
  const sorted = [...thumbs].sort(
    (a, b) =>
      b.height * b.width - a.height * a.width ||
      b.height - a.height ||
      b.width - a.width ||
      a.key.localeCompare(b.key),
  );
  const bins: Array<{
    bin: MaxRectsBin;
    items: Array<BakedThumb & { x: number; y: number }>;
    width: number;
    height: number;
  }> = [];
  for (const thumb of sorted) {
    const paddedW = thumb.width + SPRITE_PADDING * 2;
    const paddedH = thumb.height + SPRITE_PADDING * 2;
    let placed = null;
    let target = bins.find((candidate) => {
      placed = candidate.bin.insert(paddedW, paddedH);
      return placed !== null;
    });
    if (!target) {
      target = {
        bin: new MaxRectsBin(MAX_PAGE_SIZE, MAX_PAGE_SIZE),
        items: [],
        width: 0,
        height: 0,
      };
      bins.push(target);
      placed = target.bin.insert(paddedW, paddedH);
    }
    const rect = placed!;
    target.items.push({
      ...thumb,
      x: rect.x + SPRITE_PADDING,
      y: rect.y + SPRITE_PADDING,
    });
    target.width = Math.max(target.width, rect.x + paddedW);
    target.height = Math.max(target.height, rect.y + paddedH);
  }

  const pageIndices: number[] = [];
  const pageFiles: string[] = [];
  const newSprites: Array<[string, PackedSpriteMetadata]> = [];

  for (let binIndex = 0; binIndex < bins.length; binIndex++) {
    const entry = bins[binIndex]!;
    const pageW = roundUp(entry.width, 4);
    const pageH = roundUp(entry.height, 4);
    const pageBuf = Buffer.alloc(pageW * pageH * 4);
    const pageIndex = manifest.pages.length;
    const file = `${ATLAS_PAGE_DIRECTORY}/${RIDE_THUMB_CATEGORY}-${binIndex}.webp`;

    for (const item of entry.items) {
      const rowBytes = item.width * 4;
      for (let row = 0; row < item.height; row++) {
        const srcStart = row * rowBytes;
        const dstStart = ((item.y + row) * pageW + item.x) * 4;
        item.data.copy(pageBuf, dstStart, srcStart, srcStart + rowBytes);
      }
      newSprites.push([
        item.key,
        {
          category: RIDE_THUMB_CATEGORY,
          frames: [
            { page: pageIndex, x: item.x, y: item.y, width: item.width, height: item.height },
          ],
          anchor: { x: Math.floor(item.width / 2), y: Math.floor(item.height / 2) },
          footprint: { width: 1, height: 1 },
          pixelScale: 2,
        },
      ]);
    }

    await sharp(pageBuf, { raw: { width: pageW, height: pageH, channels: 4 } })
      .webp({ quality: WEBP_QUALITY, alphaQuality: 100, smartSubsample: true, effort: 6 })
      .toFile(join(outputDir, file));

    manifest.pages.push({
      file,
      depthFile: '',
      width: pageW,
      height: pageH,
      category: RIDE_THUMB_CATEGORY,
    });
    pageIndices.push(pageIndex);
    pageFiles.push(file);
  }

  manifest.categories[RIDE_THUMB_CATEGORY] = { lazy: false, pages: pageIndices };
  for (const [key, meta] of newSprites.sort((a, b) => a[0].localeCompare(b[0]))) {
    manifest.sprites[key] = meta;
  }

  await writeFile(join(outputDir, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  return { pageFiles, thumbCount: thumbs.length };
}
