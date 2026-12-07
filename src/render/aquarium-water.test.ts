import { describe, expect, it } from 'vitest';
import { SceneryItem } from '../sim/map/scenery';
import { BarrierId, newBarrierData } from '../sim/zoo/barriers';
import type { Snapshot } from '../worker/snapshot';
import {
  aquariumCausticStrength,
  aquariumMapGeometry,
  aquariumWaterPalette,
  packWaterShoreCode,
  shorelineSlopeShade,
  tileAquariumFilterStrength,
  waterShoreDistance,
  waterVertexShoreDistance,
} from './aquarium-water';
import type { MapData } from './renderer';

describe('aquarium-water', () => {
  it('identifies AquariumGlass wall edges and enclosed flooded tank tiles', () => {
    const width = 6;
    const height = 6;
    const total = width * height;
    const heights = new Uint8Array(total).fill(2);
    const slope = new Uint8Array(total);
    const terrain = new Uint8Array(total);
    const waterLevel = new Uint8Array(total);
    // Flood 2x2 tank at (2..3, 2..3) to water level 6
    for (let y = 2; y <= 3; y++) {
      for (let x = 2; x <= 3; x++) {
        waterLevel[y * width + x] = 6;
      }
    }
    const wallData = -1 - newBarrierData(BarrierId.AquariumGlass, false, false);
    const sceneryElements = new Int32Array([
      2,
      3,
      2,
      1,
      wallData, // south glass wall on (2,3)
      3,
      3,
      2,
      1,
      wallData, // south glass wall on (3,3)
    ]);
    const map: MapData = {
      width,
      height,
      heights,
      slope,
      terrain,
      surface: new Uint8Array(total),
      waterLevel,
      ownership: new Uint8Array(total),
      sceneryElements,
      sceneryCount: 2,
    };

    const geo = aquariumMapGeometry(map);
    expect(geo.hasTanks).toBe(true);
    expect(geo.glassWalls).toHaveLength(2);
    expect(geo.glassWalls[0]!.waterLevel).toBe(6);
    expect(geo.tankTiles[2 * width + 2]).toBe(1);
    expect(geo.tankTiles[3 * width + 3]).toBe(1);
    expect(geo.tankTiles[4 * width + 2]).toBe(0);
    expect(geo.glassEdges.has((3 * width + 2) * 4 + 1)).toBe(true);
    expect(geo.glassEdges.has((4 * width + 2) * 4 + 3)).toBe(true);
  });

  it('transitions smoothly from crystal-clear blue to murky green-teal as clarity drops', () => {
    const clear = aquariumWaterPalette(100);
    const murky = aquariumWaterPalette(10);
    // Crystal-clear water is much more transparent so marine animals show sharply through glass
    expect(clear.topAlpha).toBeLessThan(0.45);
    expect(clear.columnAlpha).toBeLessThan(0.4);
    expect(murky.topAlpha).toBeGreaterThan(0.65);
    expect(murky.columnAlpha).toBeGreaterThan(0.6);
    // Blue channel dominates at 100% clarity, green dominates at low clarity
    const clearB = clear.columnRgb & 0xff;
    const clearG = (clear.columnRgb >> 8) & 0xff;
    const murkyB = murky.columnRgb & 0xff;
    const murkyG = (murky.columnRgb >> 8) & 0xff;
    expect(clearB).toBeGreaterThan(clearG);
    expect(murkyG).toBeGreaterThan(murkyB);
    // Vertical glass panel palette grades smoothly from sunlit upper water to deeper tank base
    expect(clear.columnTopRgb).not.toBe(clear.columnBottomRgb);
    expect(clear.causticAlpha).toBeGreaterThan(murky.causticAlpha * 5);
  });

  it('pairs WaterFilter pumps inside or beside flooded tanks with underwater bubble emitters', () => {
    const width = 8;
    const height = 8;
    const total = width * height;
    const heights = new Uint8Array(total).fill(2);
    const slope = new Uint8Array(total);
    const terrain = new Uint8Array(total);
    const waterLevel = new Uint8Array(total);
    for (let y = 2; y <= 4; y++) {
      for (let x = 2; x <= 4; x++) {
        waterLevel[y * width + x] = 6;
      }
    }
    const wallData = -1 - newBarrierData(BarrierId.AquariumGlass, false, false);
    const sceneryElements = new Int32Array([
      2,
      3,
      2,
      2,
      wallData, // west glass wall on (2,3)
      1,
      3,
      2,
      0,
      SceneryItem.WaterFilter, // adjacent WaterFilter beside west glass
      3,
      3,
      2,
      0,
      SceneryItem.WaterFilter, // interior WaterFilter inside tank
      7,
      7,
      2,
      0,
      SceneryItem.WaterFilter, // distant dry WaterFilter (must not emit bubbles!)
    ]);
    const map: MapData = {
      width,
      height,
      heights,
      slope,
      terrain,
      surface: new Uint8Array(total),
      waterLevel,
      ownership: new Uint8Array(total),
      sceneryElements,
      sceneryCount: 4,
    };

    const geo = aquariumMapGeometry(map);
    expect(geo.bubbleEmitters).toHaveLength(2);
    const adj = geo.bubbleEmitters.find((e) => e.filterTile === 3 * width + 1);
    expect(adj).toBeDefined();
    expect(adj!.tankTile).toBe(3 * width + 2);
    expect(adj!.x).toBeGreaterThan(2);
    expect(adj!.x).toBeLessThan(2.5);
    expect(adj!.surfaceLevel).toBeGreaterThan(adj!.floorLevel);
    const interior = geo.bubbleEmitters.find((e) => e.filterTile === 3 * width + 3);
    expect(interior).toBeDefined();
    expect(interior!.tankTile).toBe(3 * width + 3);
  });

  it('scales aquarium caustics by clarity and filter bubbles by maintenance status', () => {
    expect(aquariumCausticStrength(100)).toBeCloseTo(1, 4);
    expect(aquariumCausticStrength(50)).toBeLessThan(0.25);
    expect(aquariumCausticStrength(15)).toBeLessThan(0.02);
    expect(aquariumCausticStrength(0)).toBe(0);

    const exhibitOf = new Uint16Array(16);
    exhibitOf[1] = 1;
    exhibitOf[2] = 2;
    exhibitOf[3] = 3;
    const snapshot = {
      zoo: {
        exhibitOf,
        exhibits: [
          {
            id: 1,
            aquarium: {
              clarity: 98,
              filterCount: 2,
              filterMaintenance: 95,
              filtrationStatus: 'optimal',
            },
          },
          {
            id: 2,
            aquarium: {
              clarity: 45,
              filterCount: 1,
              filterMaintenance: 30,
              filtrationStatus: 'needs-service',
            },
          },
          {
            id: 3,
            aquarium: {
              clarity: 20,
              filterCount: 0,
              filterMaintenance: 0,
              filtrationStatus: 'unfiltered',
            },
          },
        ],
      },
    } as unknown as Snapshot;

    expect(tileAquariumFilterStrength(snapshot, 1)).toBeGreaterThan(0.9);
    expect(tileAquariumFilterStrength(snapshot, 2)).toBeGreaterThan(0.4);
    expect(tileAquariumFilterStrength(snapshot, 2)).toBeLessThan(0.65);
    expect(tileAquariumFilterStrength(snapshot, 3)).toBe(0);
  });

  it('computes inward shore distance and softens extreme sloped shoreline lighting', () => {
    const width = 9;
    const height = 9;
    const total = width * height;
    const heights = new Uint8Array(total).fill(2);
    const slope = new Uint8Array(total);
    const waterLevel = new Uint8Array(total);
    for (let y = 1; y <= 7; y++) {
      for (let x = 1; x <= 7; x++) {
        const idx = y * width + x;
        heights[idx] = 0;
        waterLevel[idx] = 2;
        if (x === 1 || x === 7 || y === 1 || y === 7) slope[idx] = 1;
      }
    }
    const map: MapData = {
      width,
      height,
      heights,
      slope,
      terrain: new Uint8Array(total),
      surface: new Uint8Array(total),
      waterLevel,
      ownership: new Uint8Array(total),
    };
    const dist = waterShoreDistance(map);
    expect(dist[1 * width + 1]).toBe(0); // sloped bank
    expect(dist[2 * width + 2]).toBe(1); // 1 tile inward from sloped bank
    expect(dist[3 * width + 3]).toBe(2); // 2 tiles inward
    expect(dist[4 * width + 4]).toBe(3); // deep lake center

    // Dry slope shade is untouched; submerged sloped shoreline bank compresses glare & mud shadows
    expect(shorelineSlopeShade(1.42, false)).toBe(1.42);
    expect(shorelineSlopeShade(1.42, true)).toBeLessThan(1.1);
    expect(shorelineSlopeShade(0.56, true)).toBeGreaterThan(0.8);

    // Vertex shore distances increase smoothly from shore to deep interior and pack cleanly across rotations
    const verts = waterVertexShoreDistance(map);
    const stride = width + 1;
    expect(verts[2 * stride + 2]).toBeLessThan(verts[4 * stride + 4]!);
    const packed0 = packWaterShoreCode(map, 2, 2, 0b0101, 0);
    expect(packed0 & 15).toBe(0b0101);
    const packed1 = packWaterShoreCode(map, 2, 2, 0b1010, 1);
    expect(packed1 & 15).toBe(0b1010);
  });
});
