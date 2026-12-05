import { describe, expect, it } from 'vitest';
import { CarriedItem } from '../worker/snapshot';
import { ShopItem } from '../sim/rides/shop-items';
import { guestOverlaySprites, guestSpriteName, peopleSpriteKey, walkingFrame } from './people-art';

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

  it('shows consumables only while held, and suppresses walking overlays while seated', () => {
    expect(guestOverlaySprites(0, ShopItem.Burger << 16, 0, 0, [])).toEqual([
      'people/carried/food#0',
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
});
