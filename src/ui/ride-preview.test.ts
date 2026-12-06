import { describe, expect, it, vi } from 'vitest';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { SpritePages } from '../render/sprite-pages';
import type { PageImage, SpritePageManifest } from '../render/sprite-pages';
import { RIDE_THUMB_CATEGORY, rideThumbSpriteKey } from '../render/ride-thumb-keys';
import { PIECES } from '../sim/track/catalog';
import { pieceExit } from '../sim/track/construction';
import {
  clearRidePreviewCache,
  drawRidePreview,
  fitPreview,
  hasCachedRidePreview,
  isRidePreviewLoaded,
  previewLoop,
  ridePreviewCacheSize,
  ridePreviewItems,
} from './ride-preview';

const request = (type: number, rotation = 0) => ({
  type: type as RideType,
  dir: 0,
  rotation,
  phase: 0,
  tick: 0,
});

describe('ride preview items', () => {
  it('shows a flat ride as its whole-ride view', () => {
    expect(ridePreviewItems(request(2, 1)).map((i) => i.key)).toEqual([
      'rides/flat/swinging-ship/preview/view-1',
    ]);
  });

  it('builds the Observation Tower preview from its selected height and moving cabin', () => {
    const short = ridePreviewItems({ ...request(RideType.ObservationTower), towerHeight: 8 });
    const tall = ridePreviewItems({
      ...request(RideType.ObservationTower),
      towerHeight: 16,
      phase: 2,
      phaseProgress: 500,
    });
    expect(short).toHaveLength(7);
    expect(tall).toHaveLength(15);
    expect(Math.min(...tall.map(({ y }) => y))).toBeLessThan(Math.min(...short.map(({ y }) => y)));
    expect(tall.at(-1)?.key).toContain('/cabin/');
  });

  it('shows stalls and toilets as their shopfront sprites', () => {
    for (const type of [5, 6, 7, 8, 24]) {
      const [item] = ridePreviewItems(request(type));
      expect(item.key).toMatch(/^stalls\/[a-z-]+\/facing-1\/view-0$/);
    }
  });

  it('keeps the shopfront toward the viewer at every camera rotation', () => {
    for (let rotation = 0; rotation < 4; rotation++) {
      const [item] = ridePreviewItems(request(5, rotation));
      expect(item.key).toMatch(new RegExp(`/facing-${(1 - rotation + 4) & 3}/view-${rotation}$`));
    }
  });

  it('shows every tracked attraction with its ride-specific track and vehicle', () => {
    for (const def of Object.values(RIDE_CATALOG).filter((d) => d.usesTrack)) {
      const keys = ridePreviewItems(request(def.id)).map((i) => i.key);
      expect(keys.length, def.name).toBeGreaterThan(
        def.trackRules?.course === 'lift' || def.trackRules?.course === 'hire' ? 1 : 8,
      );
      expect(
        keys.some((k) => k.includes('/stations/')),
        def.name,
      ).toBe(false);
      expect(
        keys.some((k) => k.includes('car/')),
        def.name,
      ).toBe(true);
    }
  });

  it('draws the cars last so they stand on the track', () => {
    const items = ridePreviewItems(request(9));
    expect(items[items.length - 1].key).toContain('vehicles/car');
  });

  it('shows a coaster as a train of several cars, with some on the slope of the hill', () => {
    const cars = ridePreviewItems(request(9)).filter((i) => i.key.includes('vehicles/car'));
    expect(cars.length).toBeGreaterThanOrEqual(3);
    expect(cars.some((c) => !c.key.includes('/flat/'))).toBe(true);
  });

  it('places the cars of a train on distinct spots along the track', () => {
    const cars = ridePreviewItems(request(9)).filter((i) => i.key.includes('vehicles/car'));
    expect(new Set(cars.map((c) => `${c.x},${c.y}`)).size).toBe(cars.length);
  });

  it('includes supports beneath elevated coaster hills and vertical loops for looping coasters', () => {
    const steelLoop = previewLoop(RideType.SteelLoopingCoaster);
    expect(steelLoop.some((p) => PIECES[p.pieceType].name === 'verticalLoopRight')).toBe(true);
    const last = steelLoop[steelLoop.length - 1]!;
    const end = pieceExit(last.pieceType, last.x, last.y, last.z, last.dir);
    expect({ x: end.x, y: end.y, z: end.z, dir: end.dir }).toEqual({
      x: steelLoop[0]!.x,
      y: steelLoop[0]!.y,
      z: 0,
      dir: steelLoop[0]!.dir,
    });
    const steelItems = ridePreviewItems(request(RideType.SteelLoopingCoaster));
    expect(steelItems.some((i) => i.key.includes('/support-column/'))).toBe(true);
    expect(steelItems.some((i) => i.key.includes('/verticalLoopRight/'))).toBe(true);
  });

  it('shows populated boats and water-lift chutes for water rides', () => {
    const flumeItems = ridePreviewItems(request(RideType.LogFlume));
    expect(flumeItems.some((i) => i.key.includes('+water-lift/'))).toBe(true);
    expect(flumeItems.some((i) => i.key.includes('/passengers-3'))).toBe(true);
  });
});

describe('preview loop', () => {
  it('closes back on its starting piece', () => {
    const loop = previewLoop(9);
    const last = loop[loop.length - 1];
    const end = pieceExit(last.pieceType, last.x, last.y, 0, last.dir);
    expect({ x: end.x, y: end.y, dir: end.dir }).toEqual({
      x: loop[0].x,
      y: loop[0].y,
      dir: loop[0].dir,
    });
    expect(PIECES[loop[0].pieceType].name).toBe('station');
  });

  it('rises over a hill and comes back down to the station height', () => {
    const loop = previewLoop(9);
    expect(Math.max(...loop.map((p) => p.z))).toBeGreaterThan(0);
    const last = loop[loop.length - 1];
    expect(pieceExit(last.pieceType, last.x, last.y, last.z, last.dir).z).toBe(0);
  });

  it('only uses pieces the ride can build', () => {
    for (const def of Object.values(RIDE_CATALOG).filter((d) => d.usesTrack)) {
      const allowed = def.trackRules?.allowedPieces;
      for (const piece of previewLoop(def.id))
        if (allowed) expect(allowed, def.name).toContain(piece.pieceType);
    }
  });
});

describe('preview fit', () => {
  const bounds = { left: -30, top: -40, right: 30, bottom: 20 };

  it('uses a whole-number scale and centres the artwork', () => {
    const fit = fitPreview(bounds, { width: 300, height: 150 }, 4, 3);
    expect(fit.scale).toBe(2);
    expect(fit.originX).toBe(150);
    expect(fit.originY).toBe(75 + 20);
  });

  it('caps magnification of small art', () => {
    expect(
      fitPreview({ left: 0, top: 0, right: 8, bottom: 8 }, { width: 300, height: 150 }, 4, 3).scale,
    ).toBe(3);
  });

  it('shrinks art that does not fit instead of clipping it', () => {
    const fit = fitPreview(
      { left: 0, top: 0, right: 400, bottom: 300 },
      { width: 200, height: 100 },
      0,
      3,
    );
    expect(fit.scale).toBeCloseTo(1 / 3);
  });
});

describe('ride preview LRU cache', () => {
  it('blits cached previews without re-resolving atlas pages on subsequent draws', () => {
    const drawImage = vi.fn();
    const clearRect = vi.fn();
    const fakeCtx = {
      imageSmoothingEnabled: true,
      clearRect,
      drawImage,
    } as unknown as CanvasRenderingContext2D;
    const makeCanvas = () =>
      ({
        clientWidth: 96,
        clientHeight: 64,
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }) as unknown as HTMLCanvasElement;

    const origDocument = globalThis.document;
    const origWindow = globalThis.window;
    // Provide minimal DOM shims so drawRidePreview can create its offscreen cache canvas in Node.
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => makeCanvas(),
    };
    (globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 1 };

    try {
      const resolve = vi.fn(() => ({
        category: 'stalls',
        frames: [{ page: 0, x: 0, y: 0, width: 32, height: 32 }],
        anchor: { x: 16, y: 24 },
        footprint: { width: 1, height: 1 },
      }));
      const atlas = {
        resolve,
        pageImage: () => ({ width: 256, height: 256 }) as ImageBitmap,
        categoryFailed: () => false,
      } as unknown as Parameters<typeof drawRidePreview>[1];

      const target = makeCanvas();
      const req = request(RideType.BurgerStall, 0);
      expect(hasCachedRidePreview(atlas, req, 96, 64)).toBe(false);
      expect(drawRidePreview(target, atlas, req)).toBe('drawn');
      const firstDrawCalls = resolve.mock.calls.length;
      expect(firstDrawCalls).toBeGreaterThan(0);
      expect(hasCachedRidePreview(atlas, req, 96, 64)).toBe(true);
      expect(ridePreviewCacheSize(atlas)).toBe(1);

      // Second draw hits the LRU cache directly without touching atlas.resolve again.
      expect(drawRidePreview(target, atlas, req)).toBe('drawn');
      expect(resolve).toHaveBeenCalledTimes(firstDrawCalls);

      clearRidePreviewCache(atlas);
      expect(hasCachedRidePreview(atlas, req, 96, 64)).toBe(false);
      expect(ridePreviewCacheSize(atlas)).toBe(0);
    } finally {
      (globalThis as unknown as { document: unknown }).document = origDocument;
      (globalThis as unknown as { window: unknown }).window = origWindow;
    }
  });

  it('draws pre-baked ride-thumbs in a single drawImage() call and falls back when rotated or missing', () => {
    const drawImage = vi.fn();
    const clearRect = vi.fn();
    const fakeCtx = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      clearRect,
      drawImage,
    } as unknown as CanvasRenderingContext2D;
    const makeCanvas = () =>
      ({
        clientWidth: 100,
        clientHeight: 50,
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }) as unknown as HTMLCanvasElement;

    const origWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 2 };
    try {
      const thumbKey = rideThumbSpriteKey(RideType.WoodenCoaster);
      const thumbImg = { width: 512, height: 512, close: vi.fn() } as unknown as PageImage;
      const manifest: SpritePageManifest = {
        pages: [
          {
            file: 'atlas/ride-thumbs-0.webp',
            depthFile: '',
            width: 512,
            height: 512,
            category: RIDE_THUMB_CATEGORY,
          },
          {
            file: 'atlas/coaster-wood-0.png',
            depthFile: 'atlas/coaster-wood-0.depth.png',
            width: 512,
            height: 512,
            category: 'coaster-wood',
          },
        ],
        categories: {
          [RIDE_THUMB_CATEGORY]: { lazy: false, pages: [0] },
          'coaster-wood': { lazy: true, pages: [1] },
        },
        sprites: {
          [thumbKey]: {
            category: RIDE_THUMB_CATEGORY,
            frames: [{ page: 0, x: 4, y: 6, width: 180, height: 88 }],
            anchor: { x: 90, y: 44 },
            footprint: { width: 1, height: 1 },
            pixelScale: 2,
          },
        },
      };
      const store = new SpritePages('/sprites/', {
        manifest: async () => manifest,
        image: vi.fn(async () => thumbImg),
      });
      const requestPageSpy = vi.spyOn(store, 'requestPageColor');

      // When ride-thumbs page is not loaded yet: returns pending and requests ONLY page 0 (no coaster pages).
      store.install(manifest, new Map());
      const req = request(RideType.WoodenCoaster, 0);
      expect(hasCachedRidePreview(store, req, 100, 50, 2)).toBe(false);
      expect(drawRidePreview(makeCanvas(), store, req, 2)).toBe('pending');
      expect(requestPageSpy).toHaveBeenCalledWith(0, 'high');
      expect(requestPageSpy).not.toHaveBeenCalledWith(1, expect.anything());

      // Once ride-thumbs page is resident: draws in ONE drawImage() call with zero gameplay requests.
      requestPageSpy.mockClear();
      store.install(manifest, new Map([[0, thumbImg]]));
      expect(hasCachedRidePreview(store, req, 100, 50, 2)).toBe(true);
      expect(isRidePreviewLoaded(store, req)).toBe(false);
      expect(drawRidePreview(makeCanvas(), store, req, 2)).toBe('drawn');
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(drawImage).toHaveBeenCalledWith(
        thumbImg,
        4,
        6,
        180,
        88,
        expect.any(Number),
        expect.any(Number),
        expect.any(Number),
        expect.any(Number),
      );
      expect(requestPageSpy).not.toHaveBeenCalled();

      // Rotated request skips pre-baked thumb and falls back to live sprite composition.
      drawImage.mockClear();
      expect(drawRidePreview(makeCanvas(), store, request(RideType.WoodenCoaster, 1), 2)).toBe(
        'pending',
      );
      expect(drawImage).not.toHaveBeenCalled();
    } finally {
      (globalThis as unknown as { window: unknown }).window = origWindow;
    }
  });
});
