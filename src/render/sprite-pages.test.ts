import { describe, expect, it, vi } from 'vitest';
import { SpritePages } from './sprite-pages';
import type { PageImage, SpritePageManifest } from './sprite-pages';

const manifest: SpritePageManifest = {
  pages: [
    {
      file: 'atlas/world-0.png',
      depthFile: 'atlas/world-0.depth.png',
      width: 64,
      height: 64,
      category: 'world',
    },
    {
      file: 'atlas/coaster-steel-0.png',
      depthFile: 'atlas/coaster-steel-0.depth.png',
      width: 64,
      height: 64,
      category: 'coaster-steel',
    },
    {
      file: 'atlas/coaster-wood-0.png',
      depthFile: 'atlas/coaster-wood-0.depth.png',
      width: 64,
      height: 64,
      category: 'coaster-wood',
    },
    {
      file: 'atlas/coaster-loop-0.png',
      depthFile: 'atlas/coaster-loop-0.depth.png',
      width: 64,
      height: 64,
      category: 'coaster-loop',
    },
  ],
  categories: {
    world: { lazy: false, pages: [0] },
    'coaster-steel': { lazy: true, pages: [1] },
    'coaster-wood': { lazy: true, pages: [2] },
    'coaster-loop': { lazy: true, pages: [3] },
  },
  sprites: {
    'terrain/grass': {
      category: 'world',
      frames: [{ page: 0, x: 0, y: 0, width: 8, height: 8 }],
      anchor: { x: 4, y: 8 },
      footprint: { width: 1, height: 1 },
    },
    'rides/coaster/steel/track': {
      category: 'coaster-steel',
      frames: [{ page: 1, x: 0, y: 0, width: 8, height: 8 }],
      anchor: { x: 4, y: 8 },
      footprint: { width: 1, height: 1 },
    },
    'rides/coaster/wood/track': {
      category: 'coaster-wood',
      frames: [{ page: 2, x: 0, y: 0, width: 8, height: 8 }],
      anchor: { x: 4, y: 8 },
      footprint: { width: 1, height: 1 },
    },
    'rides/coaster/loop/track': {
      category: 'coaster-loop',
      frames: [{ page: 3, x: 0, y: 0, width: 8, height: 8 }],
      anchor: { x: 4, y: 8 },
      footprint: { width: 1, height: 1 },
    },
  },
};

function makeStore(options = {}) {
  const closedUrls: string[] = [];
  const image = vi.fn(
    async (url: string) =>
      ({
        url,
        width: 64,
        height: 64,
        close: vi.fn(() => closedUrls.push(url)),
      }) as unknown as PageImage,
  );
  const store = new SpritePages('/sprites/', { manifest: async () => manifest, image }, options);
  return { store, image, closedUrls };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe('sprite page loading', () => {
  it('loads only color pages on start/requestCategory and defers height pages until requested', async () => {
    const { store, image } = makeStore();
    store.start();
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual(['/sprites/atlas/world-0.png']);
    expect(store.pageImage(0)).toBeDefined();
    expect(store.pageHeights(0)).toBeUndefined();
    expect(store.resolve('terrain/grass')).toBeDefined();

    // Only world renderers call requestPageHeights when drawing that page.
    store.requestPageHeights(0);
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/world-0.depth.png',
    ]);
    expect(store.pageHeights(0)).toMatchObject({ url: '/sprites/atlas/world-0.depth.png' });
    expect(store.pageHeights(1)).toBeUndefined();
  });

  it('fetches a lazy page and its heights together, before any frame draws them, inside a world draw', async () => {
    const { store, image } = makeStore();
    store.start();
    await settle();

    // A park viewport draw meets an unloaded ride: colour and heights are both requested now,
    // so the ride arrives in one wave instead of colour, then a draw, then heights.
    expect(store.worldDraw(() => store.resolve('rides/coaster/steel/track'))).toBeUndefined();
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/coaster-steel-0.png',
      '/sprites/atlas/coaster-steel-0.depth.png',
    ]);
    expect(store.pageImage(1)).toBeDefined();
    expect(store.pageHeights(1)).toBeDefined();
    expect(store.hasPendingLoads()).toBe(false);

    // Menu lookups outside a world draw still never fetch heights.
    store.resolve('rides/coaster/wood/track');
    await settle();
    expect(store.pageHeights(2)).toBeUndefined();
    expect(image.mock.calls.map(([url]) => url)).not.toContain(
      '/sprites/atlas/coaster-wood-0.depth.png',
    );
  });

  it('loads a lazy category color page without fetching its depth page on resolve()', async () => {
    const { store, image } = makeStore();
    const arrived = vi.fn();
    store.onPagesLoaded(arrived);
    store.start();
    await settle();

    expect(store.resolve('rides/coaster/steel/track')).toBeUndefined();
    expect(store.resolve('rides/coaster/steel/track')).toBeUndefined();
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/coaster-steel-0.png',
    ]);
    expect(store.resolve('rides/coaster/steel/track')).toBeDefined();
    expect(store.pageHeights(1)).toBeUndefined();
    expect(arrived).toHaveBeenCalledTimes(2);
  });

  it('loads a lazy category on explicit request, such as when its build menu opens', async () => {
    const { store } = makeStore();
    store.start();
    await settle();

    store.requestCategory('coaster-steel');
    await settle();

    expect(store.isLoaded('coaster-steel')).toBe(true);
    expect(store.pageHeights(1)).toBeUndefined();
  });

  it('evicts oldest unused lazy color pages with bitmap.close() while pinning world pages', async () => {
    const { store, closedUrls } = makeStore({ maxLazyColorPages: 2 });
    store.start();
    await settle();

    // Load 3 lazy categories; pin coaster-steel as actively drawn in the park viewport.
    store.requestCategory('coaster-steel');
    await settle();
    store.markWorldPage(1);

    // With maxLazyColorPages: 2 (counting non-world preview pages), loading 3 preview pages evicts oldest.
    store.requestCategory('coaster-wood');
    await settle();
    store.requestCategory('coaster-loop');
    await settle();
    expect(store.memoryStats().lazyColorPages).toBe(3);
    expect(closedUrls).toEqual([]);
    expect(store.pageImage(1)).toBeDefined();
    expect(store.pageImage(2)).toBeDefined();
    expect(store.pageImage(3)).toBeDefined();

    // Verify preview eviction cap directly with maxLazyColorPages: 1.
    const small = makeStore({ maxLazyColorPages: 1 });
    small.store.start();
    await settle();
    small.store.requestCategory('coaster-steel');
    await settle();
    small.store.markWorldPage(1);
    small.store.requestCategory('coaster-wood');
    await settle();
    small.store.requestCategory('coaster-loop');
    await settle();

    expect(small.store.pageImage(1)).toBeDefined(); // world-pinned never evicted
    expect(small.store.pageImage(2)).toBeUndefined(); // oldest preview page evicted
    expect(small.store.pageImage(3)).toBeDefined(); // newest preview page kept
    expect(small.closedUrls).toEqual(['/sprites/atlas/coaster-wood-0.png']);
    expect(small.store.isLoaded('coaster-wood')).toBe(false);
    expect(small.store.pageImage(0)).toBeDefined(); // eager world page never evicted
  });

  it('limits concurrent image decodes in flight', async () => {
    let active = 0;
    let peakActive = 0;
    const resolvers: Array<() => void> = [];
    const image = vi.fn(
      (url: string) =>
        new Promise<PageImage>((resolve) => {
          active++;
          peakActive = Math.max(peakActive, active);
          resolvers.push(() => {
            active--;
            resolve({ url, width: 64, height: 64, close() {} } as unknown as PageImage);
          });
        }),
    );
    const store = new SpritePages(
      '/sprites/',
      { manifest: async () => manifest, image },
      { maxConcurrentLoads: 2 },
    );
    store.start();
    await settle();
    store.requestCategory('coaster-steel');
    store.requestCategory('coaster-wood');
    store.requestCategory('coaster-loop');
    await settle();

    expect(peakActive).toBeLessThanOrEqual(2);
    while (resolvers.length > 0) {
      resolvers.shift()!();
      await settle();
    }
    expect(store.hasPendingLoads()).toBe(false);
  });

  it('recovers when the manifest fails during startup', async () => {
    const time = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const loadManifest = vi
        .fn<() => Promise<SpritePageManifest>>()
        .mockRejectedValueOnce(new Error('temporary network failure'))
        .mockResolvedValue(manifest);
      const { image } = makeStore();
      const store = new SpritePages('/sprites/', { manifest: loadManifest, image });
      store.start();
      await settle();
      expect(store.resolve('terrain/grass')).toBeUndefined();
      expect(loadManifest).toHaveBeenCalledTimes(1);
      time.mockReturnValue(60_000);
      store.resolve('terrain/grass');
      await settle();
      expect(store.resolve('terrain/grass')).toBeDefined();
    } finally {
      time.mockRestore();
    }
  });

  it('retries eager art during draw preparation even if the cached terrain does not look it up', async () => {
    const time = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const { image } = makeStore();
      image.mockRejectedValueOnce(new Error('HTTP 503'));
      const store = new SpritePages('/sprites/', { manifest: async () => manifest, image });
      store.start();
      await settle();
      expect(store.isLoaded('world')).toBe(false);
      time.mockReturnValue(60_000);
      store.start();
      await settle();
      expect(store.isLoaded('world')).toBe(true);
    } finally {
      time.mockRestore();
    }
  });

  it.each(['unavailable', 'wrong-size'])(
    'recovers from a %s height page when requested on demand',
    async (failure) => {
      const time = vi.spyOn(Date, 'now').mockReturnValue(0);
      try {
        const { image } = makeStore();
        const store = new SpritePages('/sprites/', { manifest: async () => manifest, image });
        const key = 'rides/coaster/steel/track';
        store.start();
        await settle();
        const normalImage = image.getMockImplementation()!;
        image.mockImplementation(async (url) => {
          if (!url.endsWith('coaster-steel-0.depth.png')) return normalImage(url);
          if (failure === 'unavailable') throw new Error('HTTP 503');
          return { width: 32, height: 64, close() {} } as PageImage;
        });
        store.resolve(key);
        await settle();
        expect(store.resolve(key)).toBeDefined();
        expect(store.pageImage(1)).toBeDefined();
        expect(store.pageHeights(1)).toBeUndefined();

        store.requestPageHeights(1);
        await settle();
        expect(store.pageHeights(1)).toBeUndefined();
        expect(
          image.mock.calls.filter(([url]) => url.endsWith('coaster-steel-0.depth.png')),
        ).toHaveLength(1);

        image.mockImplementation(normalImage);
        time.mockReturnValue(60_000);
        store.requestPageHeights(1);
        store.requestPageHeights(1);
        await settle();
        expect(store.pageHeights(1)).toBeDefined();
        expect(
          image.mock.calls.filter(([url]) => url.endsWith('coaster-steel-0.depth.png')),
        ).toHaveLength(2);
      } finally {
        time.mockRestore();
      }
    },
  );

  it('resolves sprites per-page without waiting for unrelated pages in a multi-page category', async () => {
    const multiPageManifest: SpritePageManifest = {
      pages: [
        {
          file: 'atlas/world-0.png',
          depthFile: 'atlas/world-0.depth.png',
          width: 64,
          height: 64,
          category: 'world',
        },
        {
          file: 'atlas/stalls-0.png',
          depthFile: 'atlas/stalls-0.depth.png',
          width: 64,
          height: 64,
          category: 'stalls',
        },
        {
          file: 'atlas/stalls-1.png',
          depthFile: 'atlas/stalls-1.depth.png',
          width: 64,
          height: 64,
          category: 'stalls',
        },
        {
          file: 'atlas/stalls-2.png',
          depthFile: 'atlas/stalls-2.depth.png',
          width: 64,
          height: 64,
          category: 'stalls',
        },
      ],
      categories: {
        world: { lazy: false, pages: [0] },
        stalls: { lazy: true, pages: [1, 2, 3] },
      },
      sprites: {
        'stalls/burger/facing-1/view-0': {
          category: 'stalls',
          frames: [{ page: 1, x: 0, y: 0, width: 16, height: 16 }],
          anchor: { x: 8, y: 16 },
          footprint: { width: 1, height: 1 },
        },
        'stalls/drink/facing-1/view-0': {
          category: 'stalls',
          frames: [{ page: 2, x: 0, y: 0, width: 16, height: 16 }],
          anchor: { x: 8, y: 16 },
          footprint: { width: 1, height: 1 },
        },
        'stalls/multi/facing-1/view-0': {
          category: 'stalls',
          frames: [
            { page: 1, x: 0, y: 0, width: 16, height: 16 },
            { page: 3, x: 0, y: 0, width: 16, height: 16 },
          ],
          anchor: { x: 8, y: 16 },
          footprint: { width: 1, height: 1 },
        },
      },
    };
    const image = vi.fn(
      async (url: string) =>
        ({
          url,
          width: 64,
          height: 64,
          close: vi.fn(),
        }) as unknown as PageImage,
    );
    const store = new SpritePages('/sprites/', {
      manifest: async () => multiPageManifest,
      image,
    });
    store.start();
    await settle();

    expect(store.hasSprite('stalls/burger/facing-1/view-0')).toBe(true);
    expect(store.hasSprite('stalls/missing')).toBe(false);
    expect(store.peek('stalls/burger/facing-1/view-0')).toBeUndefined();
    expect(image.mock.calls.map(([url]) => url)).toEqual(['/sprites/atlas/world-0.png']);

    // Resolving burger stall requests ONLY page 1, NOT pages 2 or 3.
    expect(store.resolve('stalls/burger/facing-1/view-0')).toBeUndefined();
    expect(store.resolve('stalls/burger/facing-1/view-0')).toBeUndefined();
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/stalls-0.png',
    ]);
    expect(store.resolve('stalls/burger/facing-1/view-0')).toBeDefined();
    expect(store.peek('stalls/burger/facing-1/view-0')).toBeDefined();
    expect(store.isLoaded('stalls')).toBe(false);
    expect(store.pageImage(2)).toBeUndefined();
    expect(store.pageImage(3)).toBeUndefined();

    // Resolving a multi-frame sprite across pages 1 and 3 fetches only missing page 3.
    expect(store.resolve('stalls/multi/facing-1/view-0')).toBeUndefined();
    await settle();
    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/stalls-0.png',
      '/sprites/atlas/stalls-2.png',
    ]);
    expect(store.resolve('stalls/multi/facing-1/view-0')).toBeDefined();
    expect(store.pageImage(2)).toBeUndefined();

    // Explicit requestCategory loads only the still-missing page 2 and marks category loaded.
    store.requestCategory('stalls');
    await settle();
    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/stalls-0.png',
      '/sprites/atlas/stalls-2.png',
      '/sprites/atlas/stalls-1.png',
    ]);
    expect(store.isLoaded('stalls')).toBe(true);
  });
});
