import { describe, expect, it } from 'vitest';
import { PathFlag } from '../sim/map/tile-map';
import { SceneryItem } from '../sim/map/scenery';
import { createSnapshot } from '../worker/snapshot';
import { CoasterScene } from './coaster-scene';
import { WeatherKind } from '../sim/weather/weather';
import { paintGroundShadow } from './ground-shadows-canvas';
import { GroundShadows, groundShadowAppearance, shadowReceiverVisible } from './ground-shadows';
import type { GroundShadowTile } from './ground-shadows';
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

  it('combines level receivers and keeps water, steps, and trenches out of the combined quad', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      sceneryElements: Int32Array.of(3, 3, 4, 0, SceneryItem.OakTree),
      sceneryCount: 1,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const receivers = (trenches = new Set<number>()) => {
      const tiles: GroundShadowTile[] = [];
      shadows.draw(
        snapshot,
        map,
        { x: 0, y: 0, zoom: 1, rotation: 0 },
        800,
        600,
        0,
        new CoasterScene(),
        (tile) => tiles.push({ ...tile }),
        undefined,
        trenches,
      );
      return tiles;
    };
    const flat = receivers().find((tile) => tile.spanU > 1 || tile.spanV > 1)!;
    expect(flat).toBeDefined();
    const index = flat.y * map.width + flat.x;
    const contains = (tile: GroundShadowTile) =>
      tile.x <= flat.x &&
      tile.y <= flat.y &&
      tile.x + tile.spanU > flat.x &&
      tile.y + tile.spanV > flat.y &&
      (tile.spanU > 1 || tile.spanV > 1);
    expect(receivers(new Set([index])).some(contains)).toBe(false);
    map.waterLevel[index] = 6;
    expect(receivers().some(contains)).toBe(false);
    map.waterLevel[index] = 0;
    map.heights[index] = 3;
    expect(receivers().some(contains)).toBe(false);
  });

  it('accepts land and flush path tops while rejecting water and elevated occluders', () => {
    expect(shadowReceiverVisible(3, 3, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.0625, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.5, 0)).toBe(false);
    expect(shadowReceiverVisible(3, 3, 3.5)).toBe(false);
    expect(shadowReceiverVisible(3, -Infinity, 0)).toBe(false);
  });

  it('casts grounded shadows under elevated bridges and sloped stairs', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      // Elevated flat bridge at (3,3) z=6, and sloped stair at (4,3) z=4
      pathElements: Int32Array.of(3, 3, 6, 0x05, 0, 0, 4, 3, 4, PathFlag.Sloped, 0, 0),
      pathCount: 2,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(tiles.length).toBeGreaterThanOrEqual(3);
  });

  it('casts grounded contact AO under benches, lamps, shrubs, and stalls at 1x zoom', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      pathElements: Int32Array.of(
        2,
        2,
        4,
        PathFlag.Bench | 0x05,
        0,
        0,
        3,
        2,
        4,
        PathFlag.Lamp | 0x05,
        0,
        0,
      ),
      pathCount: 2,
      sceneryElements: Int32Array.of(4, 3, 4, 0, SceneryItem.Shrub),
      sceneryCount: 1,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    // Bench (2 sides), lamp (2 sides), and shrub each emit grounded contact AO + cast shadows.
    expect(tiles.length).toBeGreaterThanOrEqual(6);

    // Removing the shrub removes its contact AO cleanly (mirrors Ctrl+Z undo).
    const afterUndo: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      { ...map, sceneryCount: 0 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => afterUndo.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(afterUndo.length).toBeLessThan(tiles.length);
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
      spanU: 1,
      spanV: 1,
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
