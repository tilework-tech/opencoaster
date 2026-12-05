import { describe, expect, it } from 'vitest';
import { LandMaterial } from '../sim/map/styles';
import { terrainBlendMaterial, terrainFeatherAlpha } from './terrain-blend';

describe('terrain blending', () => {
  const map = {
    width: 2,
    height: 1,
    heights: Uint8Array.of(2, 2),
    slope: Uint8Array.of(12, 12),
    surface: Uint8Array.of(3, 0),
    terrain: Uint8Array.of(LandMaterial.Grass, LandMaterial.RainforestFloor),
  };

  it('finds the underlying biome across matching sloped edges, including under paths', () => {
    expect(terrainBlendMaterial(map, 0, 0, 1)).toBe('rainforest-floor');
    expect(terrainBlendMaterial(map, 1, 0, 3)).toBe('grass');
  });

  it('preserves the edges of cliffs, decorative tiles, and the park boundary', () => {
    expect(terrainBlendMaterial({ ...map, heights: Uint8Array.of(2, 4) }, 0, 0, 1)).toBeNull();
    expect(terrainBlendMaterial({ ...map, terrain: Uint8Array.of(0, 11) }, 0, 0, 1)).toBeNull();
    expect(terrainBlendMaterial(map, 0, 0, 3)).toBeNull();
    expect(terrainBlendMaterial({ ...map, terrain: Uint8Array.of(0, 0) }, 0, 0, 1)).toBeNull();
  });

  it('mixes both sides at the seam and feathers to the unchanged tile interior', () => {
    expect(terrainFeatherAlpha(0, 0.42)).toBe(0.5);
    expect(terrainFeatherAlpha(0.1, 0.42)).toBeGreaterThan(0);
    expect(terrainFeatherAlpha(0.1, 0.42)).toBeLessThan(0.5);
    expect(terrainFeatherAlpha(0.4, 0.42)).toBe(0);
    expect(terrainFeatherAlpha(0.15, 0.17)).not.toBe(terrainFeatherAlpha(0.15, 0.36));
    expect(terrainFeatherAlpha(0.15, 0.17)).toBeCloseTo(terrainFeatherAlpha(0.15, 0.83));
  });
});
