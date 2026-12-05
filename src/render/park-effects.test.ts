import { expect, it } from 'vitest';
import { CASH_POPUP_CAPACITY, CASH_POPUP_MS, ParkEffectEvents } from './park-effects';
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
