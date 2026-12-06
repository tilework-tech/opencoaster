import { describe, expect, it } from 'vitest';
import { BarrierId, newBarrierData } from '../sim/zoo/barriers';
import { aquariumMapGeometry, aquariumWaterPalette } from './aquarium-water';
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
  });
});
