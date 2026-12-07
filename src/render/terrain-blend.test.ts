import { describe, expect, it } from 'vitest';
import { LandMaterial, TerrainEdgeStyle, terrainAppearance } from '../sim/map/styles';
import {
  TERRAIN_TEXTURE_SIZE,
  terrainCornerFeatherPixels,
  terrainFeatherPixels,
  terrainGroundingPixels,
  terrainTexture,
} from '../../tools/sprites/models/terrain';
import {
  terrainBlendMaterial,
  terrainCornerBlendMaterial,
  terrainCornerFeatherAlpha,
  terrainCornerFeatherSprite,
  terrainEdgeGrounding,
  terrainFeatherAlpha,
  terrainFeatherSprite,
  terrainGroundingSprite,
} from './terrain-blend';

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

  it('blends both convex diagonal corners and concave inner L-corners while keeping checker/grid crisp', () => {
    // 3x3 map:
    //  G G D
    //  G D D
    //  G G C (C = Checker)
    const cornerMap = {
      width: 3,
      height: 3,
      heights: new Uint8Array(9).fill(2),
      slope: new Uint8Array(9),
      surface: new Uint8Array(9),
      terrain: Uint8Array.of(
        LandMaterial.Grass,
        LandMaterial.Grass,
        LandMaterial.Dirt,
        LandMaterial.Grass,
        LandMaterial.Dirt,
        LandMaterial.Dirt,
        LandMaterial.Grass,
        LandMaterial.Grass,
        LandMaterial.Checker,
      ),
    };
    // (0,0) Grass touches (1,1) Dirt on its SE diagonal corner (corner 2) -> convex corner blend!
    expect(terrainCornerBlendMaterial(cornerMap, 0, 0, 2)).toBe('dirt');
    expect(terrainCornerBlendMaterial(cornerMap, 0, 0, 0)).toBeNull();
    // (1,0) Grass has Dirt on BOTH east (edge 1) and south (edge 2) -> concave inner L-corner at SE (corner 2)!
    expect(terrainCornerBlendMaterial(cornerMap, 1, 0, 2)).toBe('dirt');
    // (1,1) Dirt touches (2,2) Checker diagonally -> architectural surface must stay crisp!
    expect(terrainCornerBlendMaterial(cornerMap, 1, 1, 2)).toBeNull();
    expect(terrainCornerBlendMaterial(cornerMap, 2, 2, 0)).toBeNull();

    // Sheer cliff step blocks diagonal bleeding across the cliff
    const cliffHeights = new Uint8Array(9).fill(2);
    cliffHeights[4] = 5; // raise (1,1)
    expect(terrainCornerBlendMaterial({ ...cornerMap, heights: cliffHeights }, 0, 0, 2)).toBeNull();
  });

  it('keeps corner feather envelope symmetric and monotonically decaying', () => {
    expect(terrainCornerFeatherAlpha(0, 0)).toBeGreaterThan(0.35);
    expect(terrainCornerFeatherAlpha(0.1, 0.05)).toBeCloseTo(terrainCornerFeatherAlpha(0.05, 0.1));
    expect(terrainCornerFeatherAlpha(0.1, 0.1)).toBeGreaterThan(
      terrainCornerFeatherAlpha(0.2, 0.2),
    );
    expect(terrainCornerFeatherAlpha(0.4, 0.4)).toBe(0);
    expect(terrainFeatherSprite('dirt', 2)).toBe('terrain/dirt/feather-2');
    expect(terrainCornerFeatherSprite('dirt', 1)).toBe('terrain/dirt/corner-1');
    expect(terrainGroundingSprite('cliff-wall', 3)).toBe('terrain/grounding/cliff-wall-3');
  });

  it('detects natural cliff bases, retaining-wall footings, and same-elevation path verges', () => {
    // 3x3 map around center (1,1) flat grass at h=2:
    // North (1,0): natural cliff at h=5
    // East  (2,1): masonry retaining wall at h=4
    // South (1,2): ground footpath (surface=3) at h=2
    // West  (0,1): flat grass at h=2
    const gMap = {
      width: 3,
      height: 3,
      heights: Uint8Array.of(2, 5, 2, 2, 2, 4, 2, 2, 2),
      slope: new Uint8Array(9),
      surface: Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 3, 0),
      terrain: Uint8Array.of(
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Masonry),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
        terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural),
      ),
      waterLevel: new Uint8Array(9),
    };
    expect(terrainEdgeGrounding(gMap, 1, 1, 0)).toBe('cliff-natural');
    expect(terrainEdgeGrounding(gMap, 1, 1, 1)).toBe('cliff-wall');
    expect(terrainEdgeGrounding(gMap, 1, 1, 2)).toBe('path-verge');
    expect(terrainEdgeGrounding(gMap, 1, 1, 3)).toBeNull();

    // Submerged water tile receives no dry contact grounding
    const wet = new Uint8Array(9);
    wet[4] = 4;
    expect(terrainEdgeGrounding({ ...gMap, waterLevel: wet }, 1, 1, 0)).toBeNull();

    // Architectural checker tile does not receive organic path-verge grounding
    const checkerTerrain = new Uint8Array(gMap.terrain);
    checkerTerrain[4] = terrainAppearance(LandMaterial.Checker, 0, TerrainEdgeStyle.Natural);
    expect(terrainEdgeGrounding({ ...gMap, terrain: checkerTerrain }, 1, 1, 2)).toBeNull();
  });

  it('generates monotonic pixel-dithered feather, corner, and grounding RGBA sprites', () => {
    const surface = terrainTexture('grass', '#416136');
    const edgePixels = terrainFeatherPixels(surface, 'grass', 0);
    expect(edgePixels).toHaveLength(TERRAIN_TEXTURE_SIZE * TERRAIN_TEXTURE_SIZE * 4);
    const meanRowAlpha = (row: number) => {
      let sum = 0;
      for (let x = 0; x < TERRAIN_TEXTURE_SIZE; x++) {
        sum += edgePixels[(row * TERRAIN_TEXTURE_SIZE + x) * 4 + 3]!;
      }
      return sum / (TERRAIN_TEXTURE_SIZE * 255);
    };
    // Strictly monotonic from seam (row 0 ~0.45-0.55) into tile interior (row 40 == 0)
    const a0 = meanRowAlpha(0);
    const a8 = meanRowAlpha(8);
    const a18 = meanRowAlpha(18);
    const a44 = meanRowAlpha(44);
    expect(a0).toBeGreaterThan(0.4);
    expect(a0).toBeLessThan(0.6);
    expect(a0).toBeGreaterThan(a8);
    expect(a8).toBeGreaterThan(a18);
    expect(a44).toBe(0);

    const cornerPixels = terrainCornerFeatherPixels(surface, 'grass', 0);
    expect(cornerPixels[3]).toBeGreaterThan(0);
    expect(
      cornerPixels[
        ((TERRAIN_TEXTURE_SIZE - 1) * TERRAIN_TEXTURE_SIZE + TERRAIN_TEXTURE_SIZE - 1) * 4 + 3
      ],
    ).toBe(0);

    for (const kind of ['cliff-natural', 'cliff-wall', 'path-verge'] as const) {
      const g = terrainGroundingPixels(kind, 0);
      expect(g).toHaveLength(TERRAIN_TEXTURE_SIZE * TERRAIN_TEXTURE_SIZE * 4);
      let nearSum = 0;
      let farSum = 0;
      for (let x = 0; x < TERRAIN_TEXTURE_SIZE; x++) {
        nearSum += g[x * 4 + 3]!;
        farSum += g[(48 * TERRAIN_TEXTURE_SIZE + x) * 4 + 3]!;
      }
      expect(nearSum).toBeGreaterThan(0);
      expect(farSum).toBe(0);
    }
  });
});
