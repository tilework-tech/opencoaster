import { describe, expect, it } from 'vitest';
import {
  GIANT_SCREENSHOT_MAX_DIMENSION,
  GIANT_SCREENSHOT_MAX_PIXELS,
  computeGiantScreenshotLayout,
  giantScreenshotFilename,
} from './giant-screenshot';
import type { MapData } from './renderer';

function flatMap(width: number, height: number, level = 2): MapData {
  return {
    width,
    height,
    heights: new Uint8Array(width * height).fill(level),
    surface: new Uint8Array(width * height),
    slope: new Uint8Array(width * height),
  };
}

describe('giant-screenshot', () => {
  it('formats slugified PNG download filenames', () => {
    expect(giantScreenshotFilename('Forest Frontiers!')).toBe(
      'opencoaster-forest-frontiers-giant.png',
    );
    expect(giantScreenshotFilename('  My 1st Park — 2026  ')).toBe(
      'opencoaster-my-1st-park-2026-giant.png',
    );
    expect(giantScreenshotFilename('')).toBe('opencoaster-park-giant.png');
    expect(giantScreenshotFilename(null)).toBe('opencoaster-park-giant.png');
  });

  it('computes exact full-park tiled layout covering the entire output with zero seam drift', () => {
    const map = flatMap(48, 36, 3);
    for (const rotation of [0, 1, 2, 3] as const) {
      const layout = computeGiantScreenshotLayout(map, rotation, null, { tileSize: 1024 });
      expect(layout.width).toBeGreaterThan(2000);
      expect(layout.height).toBeGreaterThan(1000);
      expect(layout.zoom).toBe(1);
      expect(layout.tiles.length).toBe(layout.columns * layout.rows);

      // Verify exact edge-to-edge coverage and continuous camera spacing between adjacent tiles
      const last = layout.tiles[layout.tiles.length - 1]!;
      expect(last.destX + last.width).toBe(layout.width);
      expect(last.destY + last.height).toBe(layout.height);

      for (const tile of layout.tiles) {
        const leftWorld = tile.cameraX - tile.width / (2 * layout.zoom);
        const topWorld = tile.cameraY - tile.height / (2 * layout.zoom);
        expect(leftWorld).toBeCloseTo(layout.minWorldX + tile.destX / layout.zoom, 6);
        expect(topWorld).toBeCloseTo(layout.minWorldY + tile.destY / layout.zoom, 6);
      }
    }
  });

  it('clamps huge 128x128 parks within safe max-dimension and pixel-budget limits', () => {
    const huge = flatMap(128, 128, 8);
    const layout = computeGiantScreenshotLayout(huge, 0, null);
    expect(layout.width).toBeLessThanOrEqual(GIANT_SCREENSHOT_MAX_DIMENSION);
    expect(layout.height).toBeLessThanOrEqual(GIANT_SCREENSHOT_MAX_DIMENSION);
    expect(layout.width * layout.height).toBeLessThanOrEqual(
      GIANT_SCREENSHOT_MAX_PIXELS + layout.width + layout.height,
    );
    expect(layout.zoom).toBeLessThan(1);
    expect(layout.zoom).toBeGreaterThan(0.5);
  });
});
