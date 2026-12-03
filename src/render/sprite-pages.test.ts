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
  ],
  categories: {
    world: { lazy: false, pages: [0] },
    'coaster-steel': { lazy: true, pages: [1] },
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
  },
};

function makeStore() {
  const image = vi.fn(
    async (url: string) => ({ url, width: 64, height: 64, close() {} }) as unknown as PageImage,
  );
  const store = new SpritePages('/sprites/', { manifest: async () => manifest, image });
  return { store, image };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('sprite page loading', () => {
  it('loads each page together with its height page', async () => {
    const { store } = makeStore();
    store.start();
    await settle();

    expect(store.pageHeights(0)).toMatchObject({ url: '/sprites/atlas/world-0.depth.png' });
    expect(store.pageHeights(1)).toBeUndefined();
  });

  it('loads eager categories at start and leaves lazy categories unfetched', async () => {
    const { store, image } = makeStore();
    store.start();
    await settle();

    expect(image.mock.calls.map(([url]) => url)).toEqual([
      '/sprites/atlas/world-0.png',
      '/sprites/atlas/world-0.depth.png',
    ]);
    expect(store.resolve('terrain/grass')).toBeDefined();
  });

  it('loads a lazy category the first time one of its sprites is looked up', async () => {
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
      '/sprites/atlas/world-0.depth.png',
      '/sprites/atlas/coaster-steel-0.png',
      '/sprites/atlas/coaster-steel-0.depth.png',
    ]);
    expect(store.resolve('rides/coaster/steel/track')).toBeDefined();
    expect(arrived).toHaveBeenCalledTimes(2);
  });

  it('loads a lazy category on explicit request, such as when its build menu opens', async () => {
    const { store } = makeStore();
    store.start();
    await settle();

    store.requestCategory('coaster-steel');
    await settle();

    expect(store.isLoaded('coaster-steel')).toBe(true);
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
    'recovers from a %s height page without publishing mismatched art',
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
        expect(store.resolve(key)).toBeUndefined();
        expect(store.pageImage(1)).toBeUndefined();
        expect(store.pageHeights(1)).toBeUndefined();
        expect(
          image.mock.calls.filter(([url]) => url.endsWith('coaster-steel-0.depth.png')),
        ).toHaveLength(1);
        image.mockImplementation(normalImage);
        time.mockReturnValue(60_000);
        store.resolve(key);
        store.resolve(key);
        await settle();
        expect(store.resolve(key)).toBeDefined();
        expect(store.pageImage(1)).toBeDefined();
        expect(store.pageHeights(1)).toBeDefined();
        expect(
          image.mock.calls.filter(([url]) => url.endsWith('coaster-steel-0.depth.png')),
        ).toHaveLength(2);
      } finally {
        time.mockRestore();
      }
    },
  );
});
