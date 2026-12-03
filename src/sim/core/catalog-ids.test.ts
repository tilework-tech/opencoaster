import { describe, expect, it } from 'vitest';
import { SCENERY_CATALOG } from '../map/scenery';
import { RIDE_CATALOG } from '../rides/ride-types';
import { SHOP_ITEMS } from '../rides/shop-items';
import { PIECES } from '../track/catalog';
import { catalogIdOwner } from './catalog-ids';

describe('v1 catalog ID allocations', () => {
  it.each([
    ['ride', 1, 32, 'existing'],
    ['ride', 100, 199, 'W3'],
    ['ride', 200, 249, 'W4'],
    ['ride', 250, 299, 'W5'],
    ['ride', 300, 349, 'W6'],
    ['track', 0, 98, 'existing'],
    ['track', 100, 299, 'W2'],
    ['track', 300, 399, 'W5'],
    ['shop', 0, 12, 'existing'],
    ['shop', 13, 39, 'W6'],
    ['shop', 40, 41, 'W2'],
    ['scenery', 0, 31, 'existing'],
    ['scenery', 1000, 8999, 'W7'],
    ['scenery', 9000, 9099, 'W4'],
  ] as const)('assigns %s %i–%i to %s', (catalog, first, last, owner) => {
    for (let id = first; id <= last; id++) expect(catalogIdOwner(catalog, id)).toBe(owner);
  });

  it('leaves gaps and IDs beyond the last reservation unallocated', () => {
    expect(catalogIdOwner('ride', 33)).toBeUndefined();
    expect(catalogIdOwner('ride', 350)).toBeUndefined();
    expect(catalogIdOwner('track', 99)).toBeUndefined();
    expect(catalogIdOwner('track', 400)).toBeUndefined();
    expect(catalogIdOwner('shop', 42)).toBeUndefined();
    expect(catalogIdOwner('scenery', 999)).toBeUndefined();
    expect(catalogIdOwner('scenery', 9100)).toBeUndefined();
  });

  it('assigns every published entry a unique allocated ID', () => {
    const catalogs = {
      ride: Object.values(RIDE_CATALOG).map(({ id }) => id),
      track: PIECES.map(({ id }) => id),
      shop: Object.keys(SHOP_ITEMS).map(Number),
      scenery: SCENERY_CATALOG.map(({ id }) => id),
    };
    for (const catalog of ['ride', 'track', 'shop', 'scenery'] as const) {
      const ids = catalogs[catalog];
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids)
        expect(catalogIdOwner(catalog, id), `${catalog} ID ${id}`).toBeDefined();
    }
  });
});
