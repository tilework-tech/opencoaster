import { describe, expect, it } from 'vitest';
import { CarriedItem, createSnapshot } from '../worker/snapshot';
import { ShopItem } from '../sim/rides/shop-items';
import { BALLOON_RELEASE_STRIDE, BALLOON_RELEASE_TICKS } from '../sim/guests/balloon-releases';
import { project } from './projection';
import {
  BALLOON_BULB_OFFSET_Y,
  forEachReleasedBalloon,
  guestOverlaySprites,
  guestSpriteName,
  peopleSpriteKey,
  pickReleasedBalloon,
  releasedBalloonSprite,
  walkingFrame,
} from './people-art';

describe('people sprite selection', () => {
  it('rotates a walking direction with the camera and keeps each kind identifiable', () => {
    expect(peopleSpriteKey(1, 2, 1)).toBe('people/staff/1/direction-3');
  });

  it('draws the guest tint, souvenir layers and held item in the rotated walking pose', () => {
    const metadata = 3 | (1 << 16) | (7 << 11);
    const inventory = CarriedItem.TShirt | (ShopItem.Drink << 16);
    expect(guestSpriteName(metadata, 8, 1, inventory)).toBe('people/guest-shirt#58');
    expect(guestOverlaySprites(metadata, inventory, 8, 1, [])).toEqual([
      'people/carried/balloon-3#10',
      'people/carried/hat#14',
      'people/carried/drink#26',
      'people/carried/umbrella#10',
    ]);
  });

  it('shows consumables and park maps while held, and suppresses walking overlays while seated', () => {
    expect(guestOverlaySprites(0, ShopItem.Burger << 16, 0, 0, [])).toEqual([
      'people/carried/food#0',
    ]);
    expect(guestOverlaySprites(0, ShopItem.Candyfloss << 16, 0, 0, [])).toEqual([
      'people/carried/cotton-candy#0',
    ]);
    expect(guestOverlaySprites(0, CarriedItem.Map, 0, 0, [])).toEqual(['people/carried/map#0']);
    // Active consumable takes precedence over map in hand.
    expect(guestOverlaySprites(0, CarriedItem.Map | (ShopItem.IceCream << 16), 0, 0, [])).toEqual([
      'people/carried/ice-cream#0',
    ]);
    expect(guestOverlaySprites(0, 0, 0, 0, ['unused'])).toEqual([]);
    expect(guestOverlaySprites((1 << 14) | (7 << 11), ShopItem.Drink << 16, 0, 0, [])).toEqual([]);
    expect(guestSpriteName(1 << 14, 0, 0, CarriedItem.TShirt)).toBe('people/guest-sit#0');
  });

  it('advances the walk cycle from the simulation tick', () => {
    expect(walkingFrame(0)).toBe(0);
    expect(walkingFrame(5)).toBe(0);
    expect(walkingFrame(6)).toBe(1);
    expect(walkingFrame(12)).toBe(2);
    expect(walkingFrame(18)).toBe(3);
    expect(walkingFrame(24)).toBe(0);
  });

  it('maps released balloon colors, skips popped balloons, and hit-tests floating bulbs generously', () => {
    expect(releasedBalloonSprite(0)).toBe('people/carried/balloon-0#0');
    expect(releasedBalloonSprite(7)).toBe('people/carried/balloon-7#0');
    expect(releasedBalloonSprite(9)).toBe('people/carried/balloon-1#0');

    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
    snapshot.tick = 120;
    snapshot.releasedBalloons.count = 2;
    snapshot.releasedBalloons.data.set([512, 512, 0, 100, 11, 3, 1024, 1024, 0, 100, 12, 6], 0);
    expect(BALLOON_RELEASE_STRIDE).toBe(6);

    const seen: { id: number; color: number; x: number; y: number; z: number }[] = [];
    forEachReleasedBalloon(
      snapshot.releasedBalloons,
      snapshot.tick,
      false,
      (x, y, z, id, color) => seen.push({ id, color, x, y, z }),
      new Set([12]),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.id).toBe(11);
    expect(seen[0]!.color).toBe(3);

    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256),
      surface: new Uint8Array(256),
      slope: new Uint8Array(256),
    };
    const camera = { x: 0, y: 0, zoom: 1, rotation: 0 as const };
    const viewport = { width: 800, height: 600 };
    const pt = new Float64Array(2);
    project(seen[0]!.x, seen[0]!.y, seen[0]!.z, map.width, map.height, camera.rotation, pt);
    const sx = viewport.width / 2 + (pt[0]! - camera.x) * camera.zoom;
    const sy = viewport.height / 2 + (pt[1]! - camera.y) * camera.zoom - BALLOON_BULB_OFFSET_Y;

    // Direct hit and generous offset hit both succeed
    const direct = pickReleasedBalloon(snapshot, map, camera, viewport, sx, sy, false);
    expect(direct).toMatchObject({ id: 11, color: 3 });
    const nearby = pickReleasedBalloon(snapshot, map, camera, viewport, sx + 14, sy - 10, false);
    expect(nearby).toMatchObject({ id: 11, color: 3 });

    // Popped balloon is skipped
    const skipped = pickReleasedBalloon(
      snapshot,
      map,
      camera,
      viewport,
      sx,
      sy,
      false,
      (id) => id === 11,
    );
    expect(skipped).toBeNull();

    // Expired balloon is no longer pickable
    snapshot.tick = 100 + BALLOON_RELEASE_TICKS;
    expect(pickReleasedBalloon(snapshot, map, camera, viewport, sx, sy, false)).toBeNull();
  });
});
