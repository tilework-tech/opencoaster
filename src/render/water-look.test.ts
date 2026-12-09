import { describe, expect, it } from 'vitest';
import { atmosphereAt } from './night-lighting';
import {
  WATER_DAY_SKY,
  WATER_DEEP,
  WATER_GLINT_NORMAL,
  WATER_LOOK_GLSL,
  WATER_MID,
  WATER_SHALLOW,
  WATER_SUN_DIR,
  WATER_VIEW_DIR,
  waterSkyLight,
} from './water-look';
import { waterBodyCss } from './water-look-canvas';

const length = (v: readonly number[]) => Math.hypot(...v);

function saturation([r, g, b]: readonly number[]): number {
  const max = Math.max(r!, g!, b!);
  const min = Math.min(r!, g!, b!);
  return max === 0 ? 0 : (max - min) / max;
}

describe('water look', () => {
  it('uses unit light vectors with glints leaning toward the sun', () => {
    expect(length(WATER_VIEW_DIR)).toBeCloseTo(1, 3);
    expect(length(WATER_SUN_DIR)).toBeCloseTo(1, 3);
    expect(length(WATER_GLINT_NORMAL)).toBeCloseTo(1, 6);
    // Same compass direction as the sun, mostly upright.
    expect(Math.sign(WATER_GLINT_NORMAL[0])).toBe(Math.sign(WATER_SUN_DIR[0]));
    expect(Math.sign(WATER_GLINT_NORMAL[1])).toBe(Math.sign(WATER_SUN_DIR[1]));
    expect(WATER_GLINT_NORMAL[2]).toBeGreaterThan(0.95);
  });

  it('keeps the water palette earthy and low-chroma, darkening with depth', () => {
    for (const colour of [WATER_SHALLOW, WATER_MID, WATER_DEEP, WATER_DAY_SKY])
      expect(saturation(colour)).toBeLessThan(0.45);
    const lum = (c: readonly number[]) => c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11;
    expect(lum(WATER_SHALLOW)).toBeGreaterThan(lum(WATER_MID));
    expect(lum(WATER_MID)).toBeGreaterThan(lum(WATER_DEEP));
    // No neon cyan: blue never runs far ahead of green.
    for (const colour of [WATER_SHALLOW, WATER_MID, WATER_DEEP])
      expect(colour[2]! - colour[1]!).toBeLessThan(0.05);
  });

  it('reflects the plain day sky at noon and a warmer, dimmer sun at golden hour', () => {
    const day = waterSkyLight(atmosphereAt(0, 0, false, false, 12));
    day.sky.forEach((c, i) => expect(c).toBeCloseTo(WATER_DAY_SKY[i]!, 5));
    expect(day.sun[0]).toBeGreaterThan(0.9);

    const golden = waterSkyLight(atmosphereAt(0, 0, true, false, 18.25));
    expect(golden.sky).not.toEqual(day.sky);
    expect(golden.sun[0]).toBeLessThan(day.sun[0]);

    const night = waterSkyLight(atmosphereAt(0, 0, true, false, 23));
    expect(Math.max(...night.sun)).toBe(0);
  });

  it('paints Canvas2D water bodies from the shared palette', () => {
    const light = waterSkyLight(atmosphereAt(0, 0, false, false, 12));
    expect(waterBodyCss(0, light)).toMatch(/^rgba\(\d+, \d+, \d+, 1\.000\)$/);
    expect(waterBodyCss(1, light, 0.5)).toMatch(/0\.500\)$/);
    expect(waterBodyCss(1, light)).not.toBe(waterBodyCss(0, light));
  });

  it('exports self-contained GLSL helpers', () => {
    for (const name of ['waterHash2', 'waterNoised', 'waterSlope', 'waterLight', 'waterFoam'])
      expect(WATER_LOOK_GLSL).toContain(name);
    expect(WATER_LOOK_GLSL).not.toContain('${');
  });
});
