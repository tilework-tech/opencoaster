import { describe, expect, it } from 'vitest';
import { guestSpriteName } from './webgl2-renderer';
import {
  GUEST_ACTIVITY_SPREAD,
  GUEST_WANDER_SPREAD,
  guestOverlaySprites,
  guestRenderOffset,
} from './people-art';
import { CarriedItem, createSnapshot, guestRowSeated, writeSnapshot } from '../worker/snapshot';
import { GuestState } from '../sim/guests/guest-store';
import { createGuestSystem } from '../sim/guests/guest-system';
import { PathAddition, setPathAddition } from '../sim/map/paths';
import { rotateDirection } from './projection';
import type { Rotation } from './projection';
import { flatWorld, guestAt, layPath, row } from '../sim/integration/fixtures';

const system = createGuestSystem(() => ({ generationProbability: 0, entranceFee: 0 }));

function benchPark() {
  const w = flatWorld(16, 9);
  layPath(w, row(6, 4, 8));
  layPath(w, [[6, 7]]);
  setPathAddition(w.map, 6, 6, PathAddition.Bench);
  const guest = guestAt(w, 6, 6);
  w.guests.cols.energy[guest] = 62;
  w.guests.cols.tint[guest] = 3;
  return { w, guest };
}

function snapshotWord(w: ReturnType<typeof flatWorld>, guest: number): number {
  const snapshot = createSnapshot({ guests: 4, staff: 0, vehicles: 0, litter: 0 });
  writeSnapshot(w, snapshot);
  return snapshot.guests.data[guest * 4 + 3]!;
}

describe('guest sprite choice', () => {
  it('shows the sitting figure only once the guest is on its seat, facing the path in every view', () => {
    const { w, guest } = benchPark();
    let walkedToSeat = false;
    let sawWalkingWhileApproaching = false;
    for (let i = 0; i < 800; i++) {
      system.update(w);
      w.tick++;
      if (w.guests.cols.state[guest] !== GuestState.Sitting) continue;
      const word = snapshotWord(w, guest);
      if (!guestRowSeated(word)) {
        sawWalkingWhileApproaching = true;
        expect(guestSpriteName(word, w.tick, 0)).toMatch(/^people\/guest-walk#/);
      } else {
        walkedToSeat = true;
        break;
      }
    }
    expect(sawWalkingWhileApproaching).toBe(true);
    expect(walkedToSeat).toBe(true);

    const word = snapshotWord(w, guest);
    const facing = w.guests.cols.heading[guest]!;
    const names = [0, 1, 2, 3].map((rotation) =>
      guestSpriteName(word, w.tick, rotation as Rotation),
    );
    for (const [rotation, name] of names.entries()) {
      expect(name).toMatch(/^people\/guest-sit#/);
      expect(Number(name.split('#')[1]) % 4).toBe(rotateDirection(facing, rotation as Rotation));
    }
    expect(new Set(names).size).toBe(4);
  });

  it('preserves each guest tint bucket across all 4 headings, 4 camera rotations, and 4 walk frames', () => {
    const overlays: string[] = [];
    for (let tint = 0; tint < 8; tint++) {
      for (let heading = 0; heading < 4; heading++) {
        for (const rotation of [0, 1, 2, 3] as const) {
          for (let step = 0; step < 4; step++) {
            const tick = step * 4;
            const walkWord =
              (GuestState.Wandering << 24) |
              (heading << 16) |
              (3 << 11) |
              ((heading & 3) << 8) |
              tint;
            const walkKey = guestSpriteName(walkWord, tick, rotation, 0);
            expect(walkKey).toMatch(/^people\/guest-walk#/);
            const walkFrame = Number(walkKey.split('#')[1]);
            expect(Math.floor(walkFrame / 16)).toBe(tint);

            const shirtKey = guestSpriteName(walkWord, tick, rotation, CarriedItem.TShirt);
            expect(shirtKey).toMatch(/^people\/guest-shirt#/);
            expect(Math.floor(Number(shirtKey.split('#')[1]) / 16)).toBe(tint);

            guestOverlaySprites(walkWord, 0, tick, rotation, overlays);
            expect(overlays[0]).toMatch(new RegExp(`^people/carried/balloon-${tint}#`));
            expect(Math.floor(Number(overlays[1]!.split('#')[1]) / 4)).toBe(tint);

            const sitWord = walkWord | (1 << 14);
            const sitKey = guestSpriteName(sitWord, tick, rotation, 0);
            expect(sitKey).toMatch(/^people\/guest-sit#/);
            expect(Math.floor(Number(sitKey.split('#')[1]) / 4)).toBe(tint);
          }
        }
      }
    }
  });

  it('assigns distinct, persistent world-space lane offsets keyed by guest ID without shifting on turns', () => {
    const out = new Float64Array(2);
    const seen = new Set<string>();
    for (let id = 1; id <= 24; id++) {
      const baseWord = (GuestState.Wandering << 24) | (0 << 16) | (id & 7);
      guestRenderOffset(id, baseWord, out);
      const [dx, dy] = [out[0]!, out[1]!];
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(GUEST_WANDER_SPREAD + 1);
      expect(Math.hypot(dx, dy)).toBeGreaterThan(0);
      seen.add(`${dx},${dy}`);

      // Turning to any heading keeps the exact same world-space lane offset.
      for (let heading = 1; heading < 4; heading++) {
        const turnedWord = (GuestState.Wandering << 24) | (heading << 16) | (id & 7);
        guestRenderOffset(id, turnedWord, out);
        expect(out[0]).toBe(dx);
        expect(out[1]).toBe(dy);
      }

      // Stationary viewing/shopping/waiting guests use the tighter activity spread.
      guestRenderOffset(id, (GuestState.Shopping << 24) | (id & 7), out);
      expect(Math.hypot(out[0]!, out[1]!)).toBeLessThanOrEqual(GUEST_ACTIVITY_SPREAD + 1);
      expect(Math.hypot(out[0]!, out[1]!)).toBeGreaterThan(0);

      // Seated, queuing, riding, and drowning guests stay exact at (0, 0).
      for (const word of [
        (GuestState.Sitting << 24) | (1 << 14),
        GuestState.Queuing << 24,
        GuestState.Riding << 24,
        GuestState.Drowning << 24,
      ]) {
        guestRenderOffset(id, word, out);
        expect(out[0]).toBe(0);
        expect(out[1]).toBe(0);
      }
    }
    // Every guest in a 24-guest crowd occupies a unique sub-tile coordinate (no centerline Z-fighting).
    expect(seen.size).toBe(24);
  });
});
