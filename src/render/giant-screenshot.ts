import { Z_STEP } from '../sim/core/constants';
import { MAX_ELEMENT_BASE } from '../sim/map/tile-map';
import { SNAPSHOT_STRIDE, type Snapshot } from '../worker/snapshot';
import { TILE_H, TILE_W, Z_PIXELS, viewSize, type Rotation } from './projection';
import type { Camera, MapData, Renderer } from './renderer';
import { spritePages } from './sprite-pages';

export const GIANT_SCREENSHOT_TILE_SIZE = 1024;
export const GIANT_SCREENSHOT_MAX_DIMENSION = 8192;
export const GIANT_SCREENSHOT_MAX_PIXELS = 32_000_000;

const HORIZONTAL_MARGIN_PX = 64;
const TOP_MARGIN_PX = 160;
const BOTTOM_MARGIN_PX = 64;

export interface GiantScreenshotTile {
  col: number;
  row: number;
  destX: number;
  destY: number;
  width: number;
  height: number;
  cameraX: number;
  cameraY: number;
}

export interface GiantScreenshotLayout {
  width: number;
  height: number;
  zoom: number;
  minWorldX: number;
  minWorldY: number;
  maxWorldX: number;
  maxWorldY: number;
  tileSize: number;
  columns: number;
  rows: number;
  tiles: GiantScreenshotTile[];
}

export interface GiantScreenshotProgress {
  completed: number;
  total: number;
  percent: number;
  phase: 'rendering' | 'encoding';
}

export interface GiantScreenshotOptions {
  parkName?: string;
  tileSize?: number;
  maxDimension?: number;
  maxPixels?: number;
  desiredZoom?: number;
  download?: boolean;
  onProgress?: (progress: GiantScreenshotProgress) => void;
}

export interface GiantScreenshotResult {
  blob: Blob;
  width: number;
  height: number;
  filename: string;
  tileCount: number;
  zoom: number;
  backend: string;
}

/** Formats a safe download filename: `opencoaster-<park-name>-giant.png`. */
export function giantScreenshotFilename(parkName?: string | null): string {
  const slug = (parkName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `opencoaster-${slug || 'park'}-giant.png`;
}

/** Finds the lowest terrain height and highest built/terrain level across the park. */
function measureParkVerticalExtent(
  map: MapData,
  snapshot: Snapshot | null,
): { minLevel: number; maxLevel: number } {
  let minLevel = Infinity;
  let maxLevel = 0;
  for (let i = 0; i < map.heights.length; i++) {
    const h = map.heights[i]!;
    if (h < minLevel) minLevel = h;
    if (h > maxLevel) maxLevel = h;
    const w = map.waterLevel?.[i] ?? 0;
    if (w > maxLevel) maxLevel = w;
  }
  if (!Number.isFinite(minLevel)) minLevel = 0;
  const paths = map.pathElements;
  if (paths) {
    const count = Math.min(map.pathCount ?? 0, Math.floor(paths.length / 6));
    for (let i = 0; i < count; i++) {
      const base = paths[i * 6 + 2]!;
      if (base + 1 > maxLevel) maxLevel = base + 1;
    }
  }
  const scenery = map.sceneryElements;
  if (scenery) {
    const count = Math.min(map.sceneryCount ?? 0, Math.floor(scenery.length / 5));
    for (let i = 0; i < count; i++) {
      const base = scenery[i * 5 + 2]!;
      if (base + 3 > maxLevel) maxLevel = base + 3;
    }
  }
  if (snapshot) {
    for (let i = 0; i < snapshot.tracks.count; i++) {
      const zLevel = snapshot.tracks.data[i * SNAPSHOT_STRIDE + 2]! / Z_STEP;
      if (zLevel + 2 > maxLevel) maxLevel = zLevel + 2;
    }
  }
  return {
    minLevel: Math.max(0, minLevel),
    maxLevel: Math.min(MAX_ELEMENT_BASE + 4, Math.max(4, Math.ceil(maxLevel))),
  };
}

/**
 * Computes tight isometric full-park bounds, safe memory-clamped output dimensions, and exact
 * tile camera centres so tiled rendering stitches cleanly with zero seam drift.
 */
export function computeGiantScreenshotLayout(
  map: MapData,
  rotation: Rotation,
  snapshot: Snapshot | null = null,
  options: Pick<
    GiantScreenshotOptions,
    'tileSize' | 'maxDimension' | 'maxPixels' | 'desiredZoom'
  > = {},
): GiantScreenshotLayout {
  const tileSize = Math.max(128, Math.round(options.tileSize ?? GIANT_SCREENSHOT_TILE_SIZE));
  const maxDimension = Math.max(
    256,
    Math.round(options.maxDimension ?? GIANT_SCREENSHOT_MAX_DIMENSION),
  );
  const maxPixels = Math.max(65_536, Math.round(options.maxPixels ?? GIANT_SCREENSHOT_MAX_PIXELS));
  const desiredZoom = Math.max(0.25, Math.min(2, options.desiredZoom ?? 1));

  const [vw, vh] = viewSize(map.width, map.height, rotation);
  const { minLevel, maxLevel } = measureParkVerticalExtent(map, snapshot);

  const minWorldX = -vh * (TILE_W / 2) - HORIZONTAL_MARGIN_PX;
  const maxWorldX = vw * (TILE_W / 2) + HORIZONTAL_MARGIN_PX;
  const minWorldY = -maxLevel * Z_PIXELS - TOP_MARGIN_PX;
  const maxWorldY = (vw + vh) * (TILE_H / 2) - minLevel * Z_PIXELS + BOTTOM_MARGIN_PX;

  const worldWidth = Math.max(TILE_W, maxWorldX - minWorldX);
  const worldHeight = Math.max(TILE_H, maxWorldY - minWorldY);

  let zoom = desiredZoom;
  const maxDimScale = Math.min(
    1,
    maxDimension / (worldWidth * zoom),
    maxDimension / (worldHeight * zoom),
  );
  zoom *= maxDimScale;

  const projectedPixels = worldWidth * zoom * (worldHeight * zoom);
  if (projectedPixels > maxPixels) {
    zoom *= Math.sqrt(maxPixels / projectedPixels);
  }

  const width = Math.max(1, Math.min(maxDimension, Math.ceil(worldWidth * zoom)));
  const height = Math.max(1, Math.min(maxDimension, Math.ceil(worldHeight * zoom)));
  const columns = Math.ceil(width / tileSize);
  const rows = Math.ceil(height / tileSize);
  const tiles: GiantScreenshotTile[] = [];

  for (let row = 0; row < rows; row++) {
    const destY = row * tileSize;
    const tileHeight = Math.min(tileSize, height - destY);
    for (let col = 0; col < columns; col++) {
      const destX = col * tileSize;
      const tileWidth = Math.min(tileSize, width - destX);
      tiles.push({
        col,
        row,
        destX,
        destY,
        width: tileWidth,
        height: tileHeight,
        cameraX: minWorldX + (destX + tileWidth / 2) / zoom,
        cameraY: minWorldY + (destY + tileHeight / 2) / zoom,
      });
    }
  }

  return {
    width,
    height,
    zoom,
    minWorldX,
    minWorldY,
    maxWorldX,
    maxWorldY,
    tileSize,
    columns,
    rows,
    tiles,
  };
}

function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode giant park screenshot PNG'));
    }, 'image/png');
  });
}

function triggerPngDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Renders the full playable park map tile-by-tile at crisp isometric resolution into an offscreen
 * stitched canvas without blocking the UI thread, then encodes a PNG and optionally downloads it.
 */
export async function captureGiantParkScreenshot(
  renderer: Renderer,
  map: MapData,
  snapshot: Snapshot | null,
  camera: Camera,
  options: GiantScreenshotOptions = {},
): Promise<GiantScreenshotResult> {
  const layout = computeGiantScreenshotLayout(map, camera.rotation, snapshot, options);
  const output = document.createElement('canvas');
  output.width = layout.width;
  output.height = layout.height;
  const ctx = output.getContext('2d');
  if (!ctx) {
    output.width = 0;
    output.height = 0;
    throw new Error('Could not allocate giant park screenshot canvas');
  }

  const total = layout.tiles.length;
  options.onProgress?.({ completed: 0, total, percent: 0, phase: 'rendering' });

  try {
    for (let i = 0; i < total; i++) {
      const tile = layout.tiles[i]!;
      const tileCamera: Camera = {
        ...camera,
        x: tile.cameraX,
        y: tile.cameraY,
        zoom: layout.zoom,
      };
      const ok = renderer.renderTile(
        snapshot,
        tileCamera,
        tile.width,
        tile.height,
        ctx,
        tile.destX,
        tile.destY,
      );
      if (!ok) throw new Error(`Renderer (${renderer.backend}) could not capture screenshot tile`);
      // If off-screen rides, animals, or scenery triggered lazy sprite page fetches, finish them
      // and re-render this tile once so every corner of the park has full art.
      if (await spritePages.waitForPendingLoads(1500)) {
        renderer.renderTile(
          snapshot,
          tileCamera,
          tile.width,
          tile.height,
          ctx,
          tile.destX,
          tile.destY,
        );
      }
      const completed = i + 1;
      options.onProgress?.({
        completed,
        total,
        percent: Math.round((completed / total) * 95),
        phase: 'rendering',
      });
      await nextFrame();
    }

    options.onProgress?.({ completed: total, total, percent: 98, phase: 'encoding' });
    await nextFrame();
    const blob = await canvasToPngBlob(output);
    const filename = giantScreenshotFilename(options.parkName);
    if (options.download !== false) {
      triggerPngDownload(blob, filename);
    }
    options.onProgress?.({ completed: total, total, percent: 100, phase: 'encoding' });
    return {
      blob,
      width: layout.width,
      height: layout.height,
      filename,
      tileCount: total,
      zoom: layout.zoom,
      backend: renderer.backend,
    };
  } finally {
    output.width = 0;
    output.height = 0;
  }
}
