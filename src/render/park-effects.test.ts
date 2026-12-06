import { expect, it } from 'vitest';
import {
  CASH_POPUP_CAPACITY,
  CASH_POPUP_MS,
  EXPLOSION_MS,
  PREDATION_MS,
  ParkEffectEvents,
} from './park-effects';
import { EffectArt } from './park-effect-art';
import { drowningGuestOffset } from './people-art';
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
