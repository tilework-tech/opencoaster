import { expect, it } from 'vitest';
import { cameraForFollowPosition } from '../render/follow-target';
import { TILE_UNITS } from '../sim/core/constants';
import { createSnapshot, GUEST_DETAIL_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import { ViewportGuests, VIEWPORT_GUEST_LIMIT } from './viewport-guests';

it('bounds the visible crowd and preserves the inspected guest and its aligned details', () => {
  const count = VIEWPORT_GUEST_LIMIT + 12;
  const inspected = count - 2;
  const source = createSnapshot({ guests: count, rides: 0, staff: 0, vehicles: 0, litter: 0 });
  source.guests.count = count;
  const center = { x: 8 * TILE_UNITS, y: 8 * TILE_UNITS, z: 0 };
  for (let slot = 0; slot < count; slot++) {
    const x = slot === count - 1 ? 0 : center.x;
    source.guests.data.set([x, center.y, 0, slot + 1], slot * SNAPSHOT_STRIDE);
    source.guestIds[slot] = slot;
    source.guestDetails[slot * GUEST_DETAIL_STRIDE] = slot + 1;
  }
  const map = {
    width: 16,
    height: 16,
    heights: new Uint8Array(16 * 16),
    slope: new Uint8Array(16 * 16),
    surface: new Uint8Array(16 * 16),
  };
  const camera = cameraForFollowPosition(center, map.width, map.height, 1.35);
  const view = new ViewportGuests().forCamera(source, map, camera, 200, 112, inspected);
  expect(view.guests.count).toBe(VIEWPORT_GUEST_LIMIT);
  expect(view.guestIds).not.toContain(count - 1);
  const row = view.guestIds.indexOf(inspected);
  expect(row).toBeGreaterThanOrEqual(0);
  expect(view.guests.data[row * SNAPSHOT_STRIDE + 3]).toBe(inspected + 1);
  expect(view.guestDetails[row * GUEST_DETAIL_STRIDE]).toBe(inspected + 1);
  expect(source.guests.count).toBe(count);
});
