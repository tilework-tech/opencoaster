import { describe, expect, it } from 'vitest';
import { WeatherKind } from '../sim/weather/weather';
import { paintGroundShadow } from './ground-shadows-canvas';
import { groundShadowAppearance, shadowReceiverVisible } from './ground-shadows';
import { atmosphereAt, TICKS_PER_NIGHT_CYCLE } from './night-lighting';

describe('ground shadows', () => {
  it('fades and widens directional shadows from sun to cloud, rain and storm', () => {
    const states = [WeatherKind.Sunny, WeatherKind.Cloudy, WeatherKind.Rain, WeatherKind.Storm].map(
      (weather) => groundShadowAppearance(0, weather),
    );
    expect(states.map(({ cast }) => cast)).toEqual(
      [...states.map(({ cast }) => cast)].sort((a, b) => b - a),
    );
    expect(states[2]!.softness).toBeGreaterThan(states[0]!.softness);
    expect(states[2]!.contact).toBeGreaterThan(0);
  });

  it('uses the visual day cycle and keeps faint contact occlusion at night', () => {
    const atHour = (hour: number) =>
      atmosphereAt((TICKS_PER_NIGHT_CYCLE * (hour - 8)) / 24, WeatherKind.Sunny, true, false);
    const day = groundShadowAppearance(atHour(12).light, WeatherKind.Sunny);
    const dusk = groundShadowAppearance(atHour(18.5).light, WeatherKind.Sunny);
    const night = groundShadowAppearance(atHour(22).light, WeatherKind.Sunny);
    expect(day.cast).toBeGreaterThan(dusk.cast);
    expect(dusk.cast).toBeGreaterThan(night.cast);
    expect(night.cast).toBe(0);
    expect(night.contact).toBeGreaterThan(0);
  });

  it('accepts land and flush path tops while rejecting water and elevated occluders', () => {
    expect(shadowReceiverVisible(3, 3, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.0625, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.5, 0)).toBe(false);
    expect(shadowReceiverVisible(3, 3, 3.5)).toBe(false);
    expect(shadowReceiverVisible(3, -Infinity, 0)).toBe(false);
  });
});

describe('Canvas2D shadow mask', () => {
  it('darkens the receiving tile and leaves the original depth and covered pixels intact', () => {
    const width = 66;
    const height = 34;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const heights = new Float32Array(width * height).fill(3);
    const centre = 17 * width + 33;
    heights[centre + 1] = 4;
    const tile = {
      x: 0,
      y: 0,
      u: 0.5,
      v: 0.5,
      major: 0.4,
      minor: 0.3,
      reachU: 0.4,
      reachV: 0.4,
      alpha: 0.35,
      base: 3,
      slope: 0,
      water: 0,
    };
    const image = {
      width,
      height,
      data,
      colorSpace: 'srgb',
      pixelFormat: 'rgba-unorm8',
    } as ImageData;
    const transform = { scale: 1, x: 33, y: 49 };
    paintGroundShadow(tile, image, heights, transform);
    expect(data[centre * 4]).toBeLessThan(200);
    expect(data[(centre + 1) * 4]).toBe(255);
    expect(data[0]).toBe(255);
    expect(heights[centre]).toBe(3);
    expect(heights[centre + 1]).toBe(4);
    data.fill(255);
    paintGroundShadow({ ...tile, water: 3.5 }, image, heights, transform);
    expect(data.every((byte) => byte === 255)).toBe(true);
  });
});
