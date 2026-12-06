import { describe, expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { PathFlag } from '../sim/map/tile-map';
import { PATH_SURFACE_Z, sceneryGroundZ } from './ground-anchor';
import { worldToScreen } from './projection';
import type { Rotation } from './projection';
import { spritePages } from './sprite-pages';
import type { PageFrame, SpritePageManifest } from './sprite-pages';
import { WebGL2Renderer, instanceOracleSprite, rotatedPositionSum } from './webgl2-renderer';
import type { MapData, SpriteGhost } from './renderer';

const map: MapData = {
  width: 5,
  height: 5,
  heights: new Uint8Array(25),
  surface: new Uint8Array(25),
  slope: new Uint8Array(25),
};

describe('WebGL2 sprite preview ordering', () => {
  it('sorts previews from the rendered pivot, including the tile-centre offset', () => {
    const renderer = new WebGL2Renderer();
    const ghost: SpriteGhost = {
      x: 2,
      y: 2,
      level: 2,
      sprite: 'trees/tree-oak',
      kind: 'scenery',
      width: 36,
      height: 36,
      tone: 'ok',
    };
    renderer.setSpriteGhosts([ghost]);
    const appended: unknown[][] = [];
    const testRenderer = renderer as unknown as {
      appendSpriteGhosts(
        map: MapData,
        camera: { x: number; y: number; zoom: number; rotation: 0 },
        viewportWidth: number,
        viewportHeight: number,
      ): void;
      append: (...args: unknown[]) => void;
    };
    testRenderer.append = (...args) => appended.push(args);

    testRenderer.appendSpriteGhosts(map, { x: 0, y: 0, zoom: 1, rotation: 0 }, 800, 600);

    const pivotX = ghost.x * TILE_UNITS + TILE_UNITS / 2;
    const pivotY = ghost.y * TILE_UNITS + TILE_UNITS / 2;
    expect(appended).toHaveLength(1);
    expect(appended[0]![6]).toBe(2 * rotatedPositionSum(pivotX, pivotY, map, 0) - ghost.level);
  });
});

const SHAPES = [
  ['straight', 0b0101, 2],
  ['corner', 0b0011, 2],
  ['T-junction', 0b0111, 1],
  ['crossroads', 0b1111, 0],
  ['dead-end', 0b0001, 3],
] as const;

function appendedPathAdditions(flags: number, rotation: 0 | 1 | 2 | 3) {
  const renderer = new WebGL2Renderer();
  const pathMap: MapData = {
    ...map,
    pathElements: Int32Array.of(2, 2, 2, flags, 0, 0),
    pathCount: 1,
  };
  const appended: unknown[][] = [];
  const testRenderer = renderer as unknown as {
    appendPathElements(map: MapData, camera: object, w: number, h: number): void;
    append: (...args: unknown[]) => void;
  };
  testRenderer.append = (...args) => appended.push(args);
  testRenderer.appendPathElements(pathMap, { x: 0, y: 0, zoom: 1, rotation }, 800, 600);
  return appended.filter((args) => String(args[5]).startsWith('scenery/'));
}

describe('WebGL2 path additions on open edges', () => {
  it.each(SHAPES)('draws %s benches on every open edge in all rotations', (_s, edges, count) => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const items = appendedPathAdditions(PathFlag.Bench | edges, rotation);
      expect(items).toHaveLength(count);
      const positions = new Set(items.map((args) => `${args[0]},${args[1]}`));
      expect(positions.size).toBe(count);
      for (const args of items) {
        expect(Math.abs((args[0] as number) - (2 * TILE_UNITS + 128))).toBeLessThan(128);
        expect(Math.abs((args[1] as number) - (2 * TILE_UNITS + 128))).toBeLessThan(128);
      }
    }
  });

  it('stands lamps on four corner posts of a crossroads', () => {
    for (const rotation of [0, 1, 2, 3] as const)
      expect(appendedPathAdditions(PathFlag.Lamp | 0b1111, rotation)).toHaveLength(4);
  });

  it('draws the same open edges on sloped paths at the slope surface height', () => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const items = appendedPathAdditions(PathFlag.Bench | PathFlag.Sloped | 0b0101, rotation);
      expect(items).toHaveLength(2);
      for (const args of items) expect(args[2]).toBe(2 * 64 + 32 + PATH_SURFACE_Z);
    }
  });

  it('sorts each copy from its own position so nearer copies draw later', () => {
    const items = appendedPathAdditions(PathFlag.Bench | 0b0001, 0);
    const byDepth = [...items].sort((a, b) => (a[6] as number) - (b[6] as number));
    const bySum = [...items].sort(
      (a, b) => (a[0] as number) + (a[1] as number) - ((b[0] as number) + (b[1] as number)),
    );
    expect(byDepth.map((a) => a[5])).toEqual(bySum.map((a) => a[5]));
  });
});

describe('WebGL2 raised terrain', () => {
  it('leaves occlusion by raised tiles to the depth test instead of redrawing terrain', () => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const sloped: MapData = {
        ...map,
        heights: new Uint8Array(25).fill(2),
        slope: new Uint8Array(25),
      };
      sloped.heights[2 * 5 + 2] = 6;
      const renderer = new WebGL2Renderer();
      const appended: unknown[][] = [];
      const testRenderer = renderer as unknown as {
        appendWater(m: MapData, c: object, w: number, h: number, tick: number): void;
        append: (...args: unknown[]) => void;
      };
      testRenderer.append = (...args) => appended.push(args);
      testRenderer.appendWater(sloped, { x: 0, y: 0, zoom: 1, rotation }, 800, 600, 0);
      expect(appended.filter((args) => String(args[5]).startsWith('terrain/'))).toEqual([]);
    }
  });
});

describe('WebGL2 object-ID sprites', () => {
  const frame: PageFrame = { page: 0, x: 10, y: 20, width: 30, height: 50 };
  const anchor = { x: 14, y: 44 };
  const manifest: SpritePageManifest = {
    pages: [{ file: 'p.png', depthFile: 'p-h.png', width: 256, height: 256, category: 'world' }],
    categories: { world: { lazy: false, pages: [0] } },
    sprites: {
      'trees/tree-oak': {
        category: 'world',
        frames: [frame],
        anchor,
        footprint: { width: 1, height: 1 },
        native: true,
      },
    },
  };

  it('records a native sprite at its ground height with its anchor pixel on that point', () => {
    spritePages.install(manifest, new Map([[0, {} as ImageBitmap]]));
    const tree: MapData = {
      ...map,
      heights: new Uint8Array(25).fill(3),
      sceneryElements: Int32Array.of(2, 1, 3, 0, 0),
      sceneryCount: 1,
    };
    const viewport = { width: 800, height: 600 };
    const dpr = 2;
    for (const rotation of [0, 1, 2, 3] as Rotation[]) {
      const camera = { x: 10, y: 90, zoom: 1.5, rotation };
      const renderer = new WebGL2Renderer();
      const internals = renderer as unknown as {
        pageTextures: Map<number, unknown>;
        instanceData: Float32Array;
        count: number;
        appendSceneryElements(m: MapData, c: object, w: number, h: number, tick: number): void;
      };
      internals.pageTextures.set(0, {});
      internals.appendSceneryElements(tree, camera, viewport.width, viewport.height, 0);
      expect(internals.count).toBe(1);

      const [u0, v0, u1, v1] = internals.instanceData.subarray(5, 9);
      const sampledColumns = Array.from({ length: frame.width * 2 }, (_, px) =>
        Math.floor((u0 + ((u1 - u0) * (px + 0.5)) / (frame.width * 2)) * 256),
      );
      const sampledRows = Array.from({ length: frame.height * 2 }, (_, px) =>
        Math.floor((v1 + ((v0 - v1) * (px + 0.5)) / (frame.height * 2)) * 256),
      );
      expect(sampledColumns).toEqual(sampledColumns.map((_, px) => frame.x + Math.floor(px / 2)));
      expect(sampledRows).toEqual(sampledRows.map((_, px) => frame.y + Math.floor(px / 2)));

      const sprite = instanceOracleSprite(
        internals.instanceData,
        0,
        7,
        frame,
        tree,
        camera,
        viewport.width,
        viewport.height,
        dpr,
      );
      const groundZ = sceneryGroundZ(3, 0, rotation);
      expect(sprite.anchorHeight).toBe(groundZ / Z_STEP);
      expect(sprite.heightScale).toBe(1);
      expect(sprite.width).toBeCloseTo(frame.width * camera.zoom * dpr, 4);
      expect(sprite.height).toBeCloseTo(frame.height * camera.zoom * dpr, 4);

      const [sx, sy] = worldToScreen(2.5, 1.5, groundZ / Z_STEP, rotation, tree);
      const anchorX = ((sx - camera.x) * camera.zoom + viewport.width / 2) * dpr;
      const anchorY = ((sy - camera.y) * camera.zoom + viewport.height / 2) * dpr;
      expect(sprite.left + anchor.x * camera.zoom * dpr).toBeCloseTo(anchorX, 3);
      expect(sprite.top + anchor.y * camera.zoom * dpr).toBeCloseTo(anchorY, 3);
    }
  });

  it('draws a 2x Retina native sprite at 1x logical size with aligned anchor and unit heightScale', () => {
    const hdFrame: PageFrame = { page: 0, x: 12, y: 24, width: 60, height: 100 };
    const hdAnchor = { x: 28, y: 88 };
    const hdManifest: SpritePageManifest = {
      pages: [{ file: 'p.png', depthFile: 'p-h.png', width: 256, height: 256, category: 'world' }],
      categories: { world: { lazy: false, pages: [0] } },
      sprites: {
        'trees/tree-oak': {
          category: 'world',
          frames: [hdFrame],
          anchor: hdAnchor,
          footprint: { width: 1, height: 1 },
          native: true,
          pixelScale: 2,
        },
      },
    };
    spritePages.install(hdManifest, new Map([[0, {} as ImageBitmap]]));
    const tree: MapData = {
      ...map,
      heights: new Uint8Array(25).fill(3),
      sceneryElements: Int32Array.of(2, 1, 3, 0, 0),
      sceneryCount: 1,
    };
    const viewport = { width: 800, height: 600 };
    const dpr = 2;
    const camera = { x: 10, y: 90, zoom: 1.5, rotation: 0 as Rotation };
    const renderer = new WebGL2Renderer();
    const internals = renderer as unknown as {
      pageTextures: Map<number, unknown>;
      instanceData: Float32Array;
      count: number;
      appendSceneryElements(m: MapData, c: object, w: number, h: number, tick: number): void;
    };
    internals.pageTextures.set(0, {});
    internals.appendSceneryElements(tree, camera, viewport.width, viewport.height, 0);
    expect(internals.count).toBe(1);

    const sprite = instanceOracleSprite(
      internals.instanceData,
      0,
      7,
      hdFrame,
      tree,
      camera,
      viewport.width,
      viewport.height,
      dpr,
    );
    const groundZ = sceneryGroundZ(3, 0, 0);
    expect(sprite.anchorHeight).toBe(groundZ / Z_STEP);
    expect(sprite.heightScale).toBe(1);
    expect(sprite.width).toBeCloseTo((hdFrame.width / 2) * camera.zoom * dpr, 4);
    expect(sprite.height).toBeCloseTo((hdFrame.height / 2) * camera.zoom * dpr, 4);
    const [sx, sy] = worldToScreen(2.5, 1.5, groundZ / Z_STEP, 0, tree);
    const anchorX = ((sx - camera.x) * camera.zoom + viewport.width / 2) * dpr;
    const anchorY = ((sy - camera.y) * camera.zoom + viewport.height / 2) * dpr;
    expect(sprite.left + (hdAnchor.x / 2) * camera.zoom * dpr).toBeCloseTo(anchorX, 3);
    expect(sprite.top + (hdAnchor.y / 2) * camera.zoom * dpr).toBeCloseTo(anchorY, 3);
  });

  it('skips upright sprites whose lazy atlas page is still awaiting GPU upload instead of drawing grass fallback', () => {
    const lazyManifest: SpritePageManifest = {
      pages: [
        {
          file: 'animals-0.png',
          depthFile: 'animals-0-h.png',
          width: 256,
          height: 256,
          category: 'animals',
        },
      ],
      categories: { animals: { lazy: true, pages: [0] } },
      sprites: {
        'animals/dolphin': {
          category: 'animals',
          frames: [{ page: 0, x: 0, y: 0, width: 64, height: 64 }],
          anchor: { x: 32, y: 56 },
          footprint: { width: 1, height: 1 },
          native: true,
        },
      },
    };
    spritePages.install(lazyManifest, new Map([[0, {} as ImageBitmap]]));
    const renderer = new WebGL2Renderer();
    const internals = renderer as unknown as {
      count: number;
      append(
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
        sprite: number | string,
        depth: number,
        meshMode?: number,
      ): void;
    };
    // Page 0 is not in pageTextures and gl is null -> ensurePageTexture returns false.
    internals.append(256, 256, 0, 64, 64, 'animals/dolphin#0', 100, 0);
    expect(internals.count).toBe(0);

    // Known procedural fallbacks (e.g. benches and guests) still draw without an uploaded page.
    internals.append(256, 256, 0, 32, 32, 'scenery/bench/view-0', 100, 0);
    expect(internals.count).toBe(1);
  });
});
