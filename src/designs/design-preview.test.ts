import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpritePages } from '../render/sprite-pages';
import type { PageImage, SpriteEntry, SpritePageManifest } from '../render/sprite-pages';
import { RIDE_THUMB_CATEGORY, designThumbSpriteKey } from '../render/ride-thumb-keys';
import { BUILTIN_DESIGNS } from './builtin';
import {
  clearDesignPreviewCache,
  designCacheKey,
  designPreviewScene,
  designPreviewCacheSize,
  drawDesignPreview,
  hasCachedDesignPreview,
} from './design-preview';

interface MockCanvasState {
  drawImage: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  canvas: HTMLCanvasElement;
}

function makeMockCanvas(cssWidth: number, cssHeight: number): MockCanvasState {
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const stroke = vi.fn();
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    clearRect: vi.fn(),
    fillRect,
    drawImage,
    createLinearGradient: vi.fn(() => gradient),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke,
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const canvas = {
    width: 0,
    height: 0,
    clientWidth: cssWidth,
    clientHeight: cssHeight,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;
  return { drawImage, fillRect, stroke, canvas };
}

function stubDocumentCreateCanvas() {
  const created: MockCanvasState[] = [];
  vi.stubGlobal('document', {
    createElement: vi.fn(() => {
      const mock = makeMockCanvas(0, 0);
      created.push(mock);
      return mock.canvas;
    }),
  });
  return created;
}

function manifestForItems(
  keys: readonly string[],
  loaded: boolean,
  pixelScale = 1,
): { pages: SpritePages; requestSpy: ReturnType<typeof vi.spyOn> } {
  const sprites: Record<string, SpriteEntry & { pixelScale?: number }> = {};
  for (const raw of keys) {
    const hash = raw.lastIndexOf('#');
    const name = hash < 0 ? raw : raw.slice(0, hash);
    if (sprites[name]) continue;
    sprites[name] = {
      category: 'coaster-test',
      frames: [{ page: 0, x: 0, y: 0, width: 64 * pixelScale, height: 64 * pixelScale }],
      anchor: { x: 32 * pixelScale, y: 48 * pixelScale },
      footprint: { width: 1, height: 1 },
      ...(pixelScale > 1 ? { pixelScale } : {}),
    };
  }
  const manifest: SpritePageManifest = {
    pages: [
      {
        file: 'page-0.png',
        depthFile: 'page-0.depth.png',
        width: 512,
        height: 512,
        category: 'coaster-test',
      },
    ],
    categories: { 'coaster-test': { lazy: true, pages: [0] } },
    sprites,
  };
  const pages = new SpritePages('/sprites/', {
    manifest: vi.fn(async () => manifest),
    image: vi.fn(async () => ({ width: 512, height: 512, close: vi.fn() }) as unknown as PageImage),
  });
  const requestSpy = vi.spyOn(pages, 'requestPageColor').mockImplementation(() => {});
  const images = loaded
    ? new Map<number, PageImage>([
        [0, { width: 512, height: 512, close: vi.fn() } as unknown as PageImage],
      ])
    : new Map<number, PageImage>();
  pages.install(manifest, images);
  return { pages, requestSpy };
}

afterEach(() => {
  clearDesignPreviewCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isometric design preview scene', () => {
  const sampleDesign = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;

  it('includes baked track, supports, station entrance/exit huts, and train cars', () => {
    const scene = designPreviewScene(sampleDesign, 0);
    const keys = scene.items.map((i) => i.key);
    expect(keys.some((k) => k.includes('/track/station/'))).toBe(true);
    expect(keys.some((k) => k.includes('/support-column/'))).toBe(true);
    expect(keys.some((k) => k.includes('/stations/entrance/'))).toBe(true);
    expect(keys.some((k) => k.includes('/stations/exit/'))).toBe(true);
    expect(keys.some((k) => k.includes('/vehicles/car/'))).toBe(true);
    expect(scene.lawnCorners).toHaveLength(4);
  });

  it('builds a complete isometric sprite scene for every curated built-in design', () => {
    for (const design of BUILTIN_DESIGNS) {
      const scene = designPreviewScene(design, 0);
      const keys = scene.items.map((i) => i.key);
      expect(
        keys.some((k) => k.includes('/station/')),
        `${design.name} station`,
      ).toBe(true);
      expect(
        keys.some((k) => /\/stations\/(?:[^/]+\/)?entrance\//.test(k)),
        `${design.name} entrance`,
      ).toBe(true);
      expect(
        keys.some((k) => /\/stations\/(?:[^/]+\/)?exit\//.test(k)),
        `${design.name} exit`,
      ).toBe(true);
      expect(
        keys.some((k) => k.includes('vehicles/')),
        `${design.name} vehicles`,
      ).toBe(true);
    }
  });

  it('produces distinct projected scenes for all four isometric rotations', () => {
    const signatures = new Set(
      [0, 1, 2, 3].map((rot) => {
        const scene = designPreviewScene(sampleDesign, rot);
        return scene.items
          .slice(0, 6)
          .map((i) => `${i.key}@${Math.round(i.x)},${Math.round(i.y)}`)
          .join('|');
      }),
    );
    expect(signatures.size).toBe(4);
  });

  it('sorts supports before track and cars at the same tile and elevation', () => {
    const scene = designPreviewScene(sampleDesign, 0);
    // Find an elevated support and track piece sharing a depth band and verify ordering invariants.
    for (let i = 1; i < scene.items.length; i++) {
      const prev = scene.items[i - 1]!;
      const curr = scene.items[i]!;
      const prevDepth = Math.round((prev.depth ?? 0) * 2);
      const currDepth = Math.round((curr.depth ?? 0) * 2);
      expect(prevDepth).toBeLessThanOrEqual(currDepth);
      if (prevDepth === currDepth) {
        const prevZ = Math.round((prev.z ?? 0) * 4);
        const currZ = Math.round((curr.z ?? 0) * 4);
        expect(prevZ).toBeLessThanOrEqual(currZ);
        if (prevZ === currZ) {
          expect(prev.order).toBeLessThanOrEqual(curr.order);
        }
      }
    }
  });
});

describe('drawDesignPreview caching and lazy atlas re-render', () => {
  const sampleDesign = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;

  it('renders a lawn fallback while lazy pages load, then re-renders and caches once loaded', () => {
    const created = stubDocumentCreateCanvas();
    const scene = designPreviewScene(sampleDesign, 0);
    const { pages, requestSpy } = manifestForItems(
      scene.items.map((i) => i.key),
      false,
    );
    const target = makeMockCanvas(160, 120);

    // First call while page is unloaded: returns pending, triggers per-page load, does not cache.
    expect(drawDesignPreview(target.canvas, pages, sampleDesign, 0, 1)).toBe('pending');
    expect(requestSpy).toHaveBeenCalledWith(0, 'normal');
    expect(target.fillRect).toHaveBeenCalled();
    expect(target.stroke).toHaveBeenCalled();
    expect(designPreviewCacheSize()).toBe(0);

    // Now install loaded page image and redraw: renders full sprite scene into offscreen cache.
    const loaded = manifestForItems(
      scene.items.map((i) => i.key),
      true,
    );
    expect(drawDesignPreview(target.canvas, loaded.pages, sampleDesign, 0, 1)).toBe('drawn');
    expect(designPreviewCacheSize()).toBe(1);
    expect(created).toHaveLength(1);
    expect(created[0]!.drawImage).toHaveBeenCalledTimes(scene.items.length);
    expect(target.drawImage).toHaveBeenCalledTimes(1);

    // Subsequent draw with same design/rotation/size hits cache with a single blit.
    target.drawImage.mockClear();
    expect(drawDesignPreview(target.canvas, loaded.pages, sampleDesign, 0, 1)).toBe('drawn');
    expect(created).toHaveLength(1);
    expect(target.drawImage).toHaveBeenCalledTimes(1);

    // Rotating caches a separate entry for rotation 1.
    const sceneRot1 = designPreviewScene(sampleDesign, 1);
    const loadedRot1 = manifestForItems(
      sceneRot1.items.map((i) => i.key),
      true,
    );
    expect(drawDesignPreview(target.canvas, loadedRot1.pages, sampleDesign, 1, 1)).toBe('drawn');
    expect(designPreviewCacheSize()).toBe(2);
    expect(created).toHaveLength(2);
  });

  it('respects 2x Retina sprite pixelScale when computing destination rects', () => {
    const created = stubDocumentCreateCanvas();
    const scene = designPreviewScene(sampleDesign, 0);
    const loaded1x = manifestForItems(
      scene.items.map((i) => i.key),
      true,
      1,
    );
    const target1x = makeMockCanvas(160, 120);
    expect(drawDesignPreview(target1x.canvas, loaded1x.pages, sampleDesign, 0, 1)).toBe('drawn');
    const firstCall1x = created[0]!.drawImage.mock.calls[0]!;

    clearDesignPreviewCache();
    const loaded2x = manifestForItems(
      scene.items.map((i) => i.key),
      true,
      2,
    );
    const target2x = makeMockCanvas(160, 120);
    expect(drawDesignPreview(target2x.canvas, loaded2x.pages, sampleDesign, 0, 1)).toBe('drawn');
    const firstCall2x = created[1]!.drawImage.mock.calls[0]!;

    // Source rect doubles at 2x pixelScale, while destination rect on the 160x120 canvas stays identical.
    expect(firstCall2x[3]).toBe(firstCall1x[3] * 2);
    expect(firstCall2x[4]).toBe(firstCall1x[4] * 2);
    expect(firstCall2x[5]).toBe(firstCall1x[5]);
    expect(firstCall2x[6]).toBe(firstCall1x[6]);
    expect(firstCall2x[7]).toBe(firstCall1x[7]);
    expect(firstCall2x[8]).toBe(firstCall1x[8]);
  });

  it('returns hidden when the canvas has no layout dimensions', () => {
    const scene = designPreviewScene(sampleDesign, 0);
    const { pages } = manifestForItems(
      scene.items.map((i) => i.key),
      true,
    );
    const hidden = makeMockCanvas(0, 0);
    expect(drawDesignPreview(hidden.canvas, pages, sampleDesign, 0, 1)).toBe('hidden');
  });

  it('generates stable distinct cache keys for different designs', () => {
    const keys = new Set(BUILTIN_DESIGNS.map((d) => designCacheKey(d)));
    expect(keys.size).toBe(BUILTIN_DESIGNS.length);
  });

  it('blits pre-baked design thumbnails in a single drawImage() call at rotation 0 and falls back when rotated', () => {
    const thumbKey = designThumbSpriteKey(designCacheKey(sampleDesign));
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
      ],
      categories: { [RIDE_THUMB_CATEGORY]: { lazy: false, pages: [0] } },
      sprites: {
        [thumbKey]: {
          category: RIDE_THUMB_CATEGORY,
          frames: [{ page: 0, x: 10, y: 12, width: 256, height: 176 }],
          anchor: { x: 128, y: 88 },
          footprint: { width: 1, height: 1 },
          pixelScale: 2,
        },
      },
    };
    const pages = new SpritePages('/sprites/', {
      manifest: async () => manifest,
      image: vi.fn(async () => thumbImg),
    });
    pages.install(manifest, new Map([[0, thumbImg]]));

    const target = makeMockCanvas(144, 99);
    expect(hasCachedDesignPreview(sampleDesign, 0, 144, 99, 2, pages)).toBe(true);
    expect(hasCachedDesignPreview(sampleDesign, 1, 144, 99, 2, pages)).toBe(false);
    expect(drawDesignPreview(target.canvas, pages, sampleDesign, 0, 2)).toBe('drawn');
    expect(target.drawImage).toHaveBeenCalledTimes(1);
    expect(target.drawImage).toHaveBeenCalledWith(thumbImg, 10, 12, 256, 176, 0, 0, 288, 198);

    // Rotation 1 falls back to live sprite scene (returns pending since coaster sprites aren't installed).
    target.drawImage.mockClear();
    expect(drawDesignPreview(target.canvas, pages, sampleDesign, 1, 2)).toBe('pending');
    expect(target.drawImage).not.toHaveBeenCalled();
  });
});
