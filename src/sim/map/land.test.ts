import { describe, expect, it } from 'vitest';
import { TileMap, ElementType, OWNED, SALE_LAND, SALE_RIGHTS } from './tile-map';
import { lowerLand, raiseLand, generateTerrain } from './index';
import { Prng } from '../core/prng';

function ownedMap(w = 16, h = 16, level = 4): TileMap {
  const m = new TileMap(w, h);
  m.fillFlat(level);
  m.ownership.fill(OWNED);
  return m;
}

function assertSmooth(m: TileMap): void {
  for (let y = 0; y <= m.height; y++) {
    for (let x = 0; x <= m.width; x++) {
      const v = m.vertexHeights[m.vertexIndex(x, y)];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx > m.width || ny > m.height) continue;
          expect(Math.abs(v - m.vertexHeights[m.vertexIndex(nx, ny)])).toBeLessThanOrEqual(1);
        }
      }
    }
  }
}

describe('raiseLand / lowerLand', () => {
  it('raises a whole tile by one level and keeps neighbours within one step', () => {
    const m = ownedMap();
    expect(raiseLand(m, 5, 5, 1, 1)).toBe(true);
    expect(m.heights[m.index(5, 5)]).toBe(5);
    expect(m.slope[m.index(5, 5)]).toBe(0);
    expect(m.slope[m.index(4, 5)]).toBe(0b0110);
    assertSmooth(m);
  });

  it('cascades repeated raises into a smooth hill', () => {
    const m = ownedMap();
    for (let k = 0; k < 4; k++) raiseLand(m, 8, 8, 1, 1);
    expect(m.heights[m.index(8, 8)]).toBe(8);
    assertSmooth(m);
  });

  it('raises a single corner of a tile into a slope', () => {
    const m = ownedMap();
    expect(raiseLand(m, 5, 5, 1, 1, 2)).toBe(true);
    expect(m.slope[m.index(5, 5)]).toBe(0b0100);
    expect(m.heights[m.index(5, 5)]).toBe(4);
  });

  it('lowers land and clamps at zero and the max height', () => {
    const m = ownedMap(8, 8, 0);
    expect(lowerLand(m, 2, 2, 1, 1)).toBe(false);
    expect(m.heights[m.index(2, 2)]).toBe(0);
    const t = ownedMap(8, 8, 31);
    expect(raiseLand(t, 2, 2, 1, 1)).toBe(false);
    expect(t.heights[t.index(2, 2)]).toBe(31);
  });

  it('refuses unowned land', () => {
    const m = ownedMap();
    m.ownership[m.index(5, 5)] = 0;
    expect(raiseLand(m, 5, 5, 1, 1)).toBe(false);
    expect(m.heights[m.index(5, 5)]).toBe(4);
  });

  it('rolls back when the edit would bury a ground path piece', () => {
    const m = ownedMap();
    m.addElement(m.index(5, 5), ElementType.Path, 4, 6, 0, 0);
    // raising the neighbour would slope the tile under the path
    expect(raiseLand(m, 6, 5, 1, 1, 0)).toBe(false);
    expect(m.vertexHeights[m.vertexIndex(6, 5)]).toBe(4);
    expect(m.slope[m.index(5, 5)]).toBe(0);
  });

  it('sheer raise and lower across 1x1, 2x2, 3x3 on flat and sloped ground modify strictly selected tiles', () => {
    for (const sloped of [false, true]) {
      for (const size of [1, 2, 3]) {
        const m = ownedMap(16, 16, 6);
        if (sloped) {
          raiseLand(m, 5, 5, 2, 2);
          raiseLand(m, 6, 6, 2, 2);
        }
        const beforeH = m.heights.slice();
        const beforeS = m.slope.slice();
        const beforeSurf = m.surface.slice();
        const beforeTerr = m.terrain.slice();
        const selected = new Set<number>();
        for (let ty = 6; ty < 6 + size; ty++)
          for (let tx = 6; tx < 6 + size; tx++) selected.add(m.index(tx, ty));

        expect(raiseLand(m, 6, 6, size, size, undefined, true)).toBe(true);
        expect(raiseLand(m, 6, 6, size, size, undefined, true)).toBe(true);
        expect(lowerLand(m, 6, 6, size, size, undefined, true)).toBe(true);

        for (let i = 0; i < m.heights.length; i++) {
          if (selected.has(i)) continue;
          expect(m.heights[i], `sloped=${sloped} size=${size} tile=${i} height`).toBe(beforeH[i]);
          expect(m.slope[i], `sloped=${sloped} size=${size} tile=${i} slope`).toBe(beforeS[i]);
          expect(m.surface[i], `sloped=${sloped} size=${size} tile=${i} surface`).toBe(
            beforeSurf[i],
          );
          expect(m.terrain[i], `sloped=${sloped} size=${size} tile=${i} terrain`).toBe(
            beforeTerr[i],
          );
        }
      }
    }
  });

  it('keeps 4-level sheer cliff pillars and pits intact when sloped edits run on neighbouring tiles', () => {
    // 4-level sheer sunken pit (3x3 at 6..8, 6..8, height 4 -> 0)
    const pit = ownedMap(16, 16, 4);
    for (let k = 0; k < 4; k++) expect(lowerLand(pit, 6, 6, 3, 3, undefined, true)).toBe(true);
    // Sloped raise & lower right next to the pit rim
    expect(raiseLand(pit, 5, 6, 1, 1)).toBe(true);
    expect(raiseLand(pit, 5, 6, 1, 1)).toBe(true);
    expect(lowerLand(pit, 9, 7, 1, 1)).toBe(true);
    // Every pit tile must remain untouched at height 0, flat
    for (let y = 6; y <= 8; y++) {
      for (let x = 6; x <= 8; x++) {
        expect(pit.heights[pit.index(x, y)]).toBe(0);
        expect(pit.slope[pit.index(x, y)]).toBe(0);
      }
    }
    // Distant tiles must remain untouched at height 4
    expect(pit.heights[pit.index(2, 2)]).toBe(4);
    expect(pit.heights[pit.index(13, 13)]).toBe(4);

    // 4-level sheer raised pillar (1x1 at 7,7 and 3x3 at 10..12, 10..12, height 4 -> 8)
    const pillar = ownedMap(16, 16, 4);
    for (let k = 0; k < 4; k++) {
      expect(raiseLand(pillar, 7, 7, 1, 1, undefined, true)).toBe(true);
      expect(raiseLand(pillar, 10, 10, 3, 3, undefined, true)).toBe(true);
    }
    // Sloped raise on diagonal neighbor (6, 6) sharing vertex (7, 7) with the 1x1 pillar
    expect(raiseLand(pillar, 6, 6, 1, 1)).toBe(true);
    // Sloped lower beside the 3x3 pillar at (9, 10)
    expect(lowerLand(pillar, 9, 10, 1, 1)).toBe(true);
    expect(pillar.heights[pillar.index(7, 7)]).toBe(8);
    expect(pillar.slope[pillar.index(7, 7)]).toBe(0);
    for (let y = 10; y <= 12; y++) {
      for (let x = 10; x <= 12; x++) {
        expect(pillar.heights[pillar.index(x, y)]).toBe(8);
        expect(pillar.slope[pillar.index(x, y)]).toBe(0);
      }
    }
  });
});

describe('generateTerrain', () => {
  it('offers a land-sale ring and rights-only expansion beyond it', () => {
    const map = new TileMap(32, 32);
    generateTerrain(map, new Prng(5));

    expect(map.ownership[map.index(16, 7)]).toBe(SALE_LAND);
    expect(map.ownership[map.index(16, 6)]).toBe(SALE_RIGHTS);
  });

  it('produces smooth terrain deterministically', () => {
    const a = new TileMap(64, 64);
    const b = new TileMap(64, 64);
    generateTerrain(a, new Prng(5));
    generateTerrain(b, new Prng(5));
    assertSmooth(a);
    expect(Array.from(a.vertexHeights)).toEqual(Array.from(b.vertexHeights));
    expect(Array.from(a.slope)).toEqual(Array.from(b.slope));
  });
});
