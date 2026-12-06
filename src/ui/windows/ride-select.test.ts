import { describe, expect, it, vi } from 'vitest';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { RIDE_THUMB_CATEGORY, rideThumbSpriteKey } from '../../render/ride-thumb-keys';
import { SpritePages } from '../../render/sprite-pages';
import type { PageImage, SpritePageManifest } from '../../render/sprite-pages';
import { drawRidePreview, hasCachedRidePreview } from '../ride-preview';
import { RIDE_TABS, emptyCategoryResearchHint, ridesInTab } from './ride-select';

describe('ride build categories', () => {
  it('offers rides in transport, gentle, coaster, thrill, water, and shops tabs', () => {
    for (const id of ['transport', 'gentle', 'coaster', 'thrill', 'water', 'shops']) {
      const tab = RIDE_TABS.find((entry) => entry.id === id);
      expect(tab, id).toBeDefined();
      expect(ridesInTab(tab!), id).not.toHaveLength(0);
    }
  });

  it('lists rides in their catalog category without duplicating them between tabs', () => {
    const all = RIDE_TABS.flatMap((tab) => ridesInTab(tab).map((ride) => ride.id));
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([
    ['Haunted House', 'thrill'],
    ['Spiral Slide', 'gentle'],
    ['Top Spin', 'thrill'],
    ['Enterprise', 'thrill'],
    ['Go-Karts', 'thrill'],
    ['Log Flume', 'water'],
    ['River Rapids', 'water'],
    ['Miniature Railway', 'transport'],
    ['Monorail', 'transport'],
    ['Chairlift', 'transport'],
    ['Junior Roller Coaster', 'coaster'],
    ['Wild Mouse Coaster', 'coaster'],
    ['Observation Tower', 'gentle'],
    ['Burger Stall', 'shops'],
  ])('lists %s in %s', (name, tabId) => {
    const tab = RIDE_TABS.find((entry) => entry.id === tabId);
    expect(tab, tabId).toBeDefined();
    if (!tab) return;
    expect(ridesInTab(tab).some((ride) => ride.name === name)).toBe(true);
  });

  it('lists researchable rides when a category tab has zero unlocked attractions', () => {
    const waterTab = RIDE_TABS.find((entry) => entry.id === 'water')!;
    const noneUnlocked = new Uint8Array(400);
    const hint = emptyCategoryResearchHint(waterTab, noneUnlocked, 4);
    expect(hint.heading).toBe('No water rides unlocked yet.');
    expect(hint.rideNames).toContain('Log Flume');
    expect(hint.rideNames).toContain('River Rapids');
    expect(hint.summary).toContain('Unlock via Research:');
    expect(hint.summary).toContain('Log Flume');
    expect(hint.summary).toMatch(/and \d+ more\.$/);
  });

  it('has a pre-baked thumbnail key for every ride in every Ride Select tab and renders without lazy fetches', () => {
    const allRides = RIDE_TABS.flatMap((tab) => ridesInTab(tab));
    expect(allRides.length).toBe(Object.keys(RIDE_CATALOG).length);

    const sprites: SpritePageManifest['sprites'] = {};
    for (const def of allRides) {
      sprites[rideThumbSpriteKey(def.id)] = {
        category: RIDE_THUMB_CATEGORY,
        frames: [{ page: 0, x: 0, y: 0, width: 160, height: 80 }],
        anchor: { x: 80, y: 40 },
        footprint: { width: 1, height: 1 },
        pixelScale: 2,
      };
    }
    const manifest: SpritePageManifest = {
      pages: [
        {
          file: 'atlas/ride-thumbs-0.webp',
          depthFile: '',
          width: 2048,
          height: 2048,
          category: RIDE_THUMB_CATEGORY,
        },
      ],
      categories: { [RIDE_THUMB_CATEGORY]: { lazy: false, pages: [0] } },
      sprites,
    };
    const img = { width: 2048, height: 2048, close: vi.fn() } as unknown as PageImage;
    const atlas = new SpritePages('/sprites/', {
      manifest: async () => manifest,
      image: vi.fn(async () => img),
    });
    const requestPageSpy = vi.spyOn(atlas, 'requestPageColor');
    atlas.install(manifest, new Map([[0, img]]));

    const drawImage = vi.fn();
    const fakeCtx = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      clearRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D;
    const canvas = {
      clientWidth: 100,
      clientHeight: 50,
      width: 0,
      height: 0,
      getContext: () => fakeCtx,
    } as unknown as HTMLCanvasElement;

    for (const type of [
      RideType.WoodenCoaster,
      RideType.SwingingShip,
      RideType.LogFlume,
      RideType.BurgerStall,
    ]) {
      const req = { type, dir: 0, rotation: 0, phase: 0, tick: 0 };
      expect(hasCachedRidePreview(atlas, req, 100, 50, 2)).toBe(true);
      expect(drawRidePreview(canvas, atlas, req, 2)).toBe('drawn');
    }
    expect(drawImage).toHaveBeenCalledTimes(4);
    expect(requestPageSpy).not.toHaveBeenCalled();
  });
});
