import { expect, it } from 'vitest';
import {
  CASH_POPUP_CAPACITY,
  CASH_POPUP_MS,
  EXPLOSION_MS,
  PREDATION_MS,
  ParkEffectEvents,
  ParkEffects,
} from './park-effects';
import { EffectArt } from './park-effect-art';
import { drowningGuestOffset } from './people-art';
import { SceneryItem } from '../sim/map/scenery';
import { WeatherKind } from '../sim/weather/weather';
import { createSnapshot } from '../worker/snapshot';
import type { VisualEvent } from '../sim/core/visual-events';

function cash(id: number, x: number, value = 250): VisualEvent {
  return { id, kind: 'cash', tick: 0, x, y: 0, z: 0, value };
}

it('coalesces very close receipts, ignores repeated snapshots and fades on a wall clock', () => {
  const events = new ParkEffectEvents();
  events.update([cash(1, 10)], 0, 1, 0);
  events.update([cash(1, 10), cash(2, 10)], 0, 2, 90);
  const visible: [number, number][] = [];
  events.forEach(110, (event, age) => visible.push([event.value, age]));
  expect(visible).toEqual([[500, 110]]);
  events.forEach(CASH_POPUP_MS + 1, () => expect.unreachable());
});

it('caps crowded-park cash and keeps splashes independent of the cash limit', () => {
  const events = new ParkEffectEvents();
  events.update(
    [
      { ...cash(1, 0), kind: 'splash' },
      ...Array.from({ length: CASH_POPUP_CAPACITY * 2 }, (_, i) => cash(i + 2, i * 256)),
    ],
    0,
    1,
    0,
  );
  const visible: VisualEvent[] = [];
  events.forEach(50, (event) => visible.push(event));
  expect(visible.filter(({ kind }) => kind === 'cash')).toHaveLength(CASH_POPUP_CAPACITY);
  expect(visible.filter(({ kind }) => kind === 'splash')).toHaveLength(1);
  events.update([], 0, 0, 51);
  events.forEach(52, () => expect.unreachable());
});

it('keeps multi-stage explosions active for EXPLOSION_MS and maps drowning animation frames', () => {
  const events = new ParkEffectEvents();
  events.update(
    [{ id: 1, kind: 'explosion', tick: 10, x: 512, y: 512, z: 128, value: 0 }],
    10,
    1,
    0,
  );
  const ages: number[] = [];
  events.forEach(1500, (_event, age) => ages.push(age));
  expect(ages).toEqual([1500]);
  events.forEach(EXPLOSION_MS + 1, () => expect.unreachable());

  expect(EffectArt.DrowningGuest).toBeGreaterThan(EffectArt.ExplosionSmoke);
  expect(EffectArt.ExplosionSmoke).toBeGreaterThan(EffectArt.ExplosionFire);
  expect(EffectArt.Predation).toBeGreaterThan(EffectArt.DrowningGuest);
  expect(drowningGuestOffset(2, 0, false)).toBe(16);
  expect(drowningGuestOffset(2, 4, false)).toBe(17);
  expect(drowningGuestOffset(2, 12, true)).toBe(16);
});

it('keeps predation visual bursts active for the full cartoon pounce duration', () => {
  const events = new ParkEffectEvents();
  events.update([{ id: 1, kind: 'predation', tick: 0, x: 512, y: 512, z: 256, value: 0 }], 0, 1, 0);
  const mid: VisualEvent[] = [];
  events.forEach(PREDATION_MS - 100, (event) => mid.push(event));
  expect(mid).toHaveLength(1);
  expect(mid[0]?.kind).toBe('predation');
  events.forEach(PREDATION_MS + 1, () => expect.unreachable());
});

it('renders deterministic sunlit butterflies, soaring birds, and water glints that pause cleanly and respect night/weather', () => {
  const width = 20;
  const height = 20;
  const heights = new Uint8Array(width * height).fill(4);
  const waterLevel = new Uint8Array(width * height);
  for (let y = 8; y <= 14; y++) {
    for (let x = 8; x <= 14; x++) {
      const idx = y * width + x;
      heights[idx] = 2;
      waterLevel[idx] = 4;
    }
  }
  const sceneryElements = Int32Array.of(
    6,
    6,
    4,
    0,
    SceneryItem.FlowerBed,
    7,
    6,
    4,
    0,
    SceneryItem.SunflowerPatch,
    6,
    7,
    4,
    0,
    SceneryItem.LavenderRows,
  );
  const map = {
    width,
    height,
    heights,
    slope: new Uint8Array(width * height),
    surface: new Uint8Array(width * height),
    waterLevel,
    sceneryElements,
    sceneryCount: 3,
  };
  const effects = new ParkEffects();
  const collect = (tick: number, weather: WeatherKind, night: number) => {
    const snap = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    snap.tick = tick;
    snap.weather.kind = weather;
    const drawn: Array<{ art: number; x: number; y: number; z: number }> = [];
    effects.draw(
      snap,
      map,
      { x: 0, y: 160, zoom: 1, rotation: 0 },
      1280,
      720,
      false,
      1000,
      (art, x, y, z) => drawn.push({ art, x, y, z }),
      night,
    );
    return drawn;
  };

  const sunnyA = collect(120, WeatherKind.Sunny, 0);
  const sunnyPaused = collect(120, WeatherKind.Sunny, 0);
  const sunnyLater = collect(180, WeatherKind.Sunny, 0);

  const isButterfly = (art: number) =>
    art >= EffectArt.ButterflyGold && art < EffectArt.SoaringBird;
  const isBird = (art: number) => art >= EffectArt.SoaringBird && art < EffectArt.WaterGlint;
  const isGlint = (art: number) => art >= EffectArt.WaterGlint && art < EffectArt.Count;

  expect(sunnyA.some((d) => isButterfly(d.art))).toBe(true);
  expect(sunnyA.some((d) => isBird(d.art))).toBe(true);
  expect(sunnyA.some((d) => isGlint(d.art))).toBe(true);
  // Deterministic and pauses cleanly when tick is unchanged.
  expect(sunnyPaused).toEqual(sunnyA);
  // Advances smoothly when tick advances.
  expect(sunnyLater).not.toEqual(sunnyA);

  // Night suppresses butterflies, birds, and sunlit water glints.
  const nightDraw = collect(120, WeatherKind.Sunny, 0.9);
  expect(nightDraw.some((d) => isButterfly(d.art))).toBe(false);
  expect(nightDraw.some((d) => isBird(d.art))).toBe(false);
  expect(nightDraw.some((d) => isGlint(d.art))).toBe(false);

  // Rain suppresses butterflies, birds, and sunlit water glints.
  const rainDraw = collect(120, WeatherKind.Rain, 0);
  expect(rainDraw.some((d) => isButterfly(d.art))).toBe(false);
  expect(rainDraw.some((d) => isBird(d.art))).toBe(false);
  expect(rainDraw.some((d) => isGlint(d.art))).toBe(false);
});
