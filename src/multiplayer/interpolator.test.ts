import { describe, expect, it } from 'vitest';
import { createSnapshot, RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import { encodeCarPose, CarBank } from '../worker/car-poses';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SnapshotInterpolator, wrapHeadingDelta } from './interpolator';

function makeSnap(tick: number, revision: number) {
  const snap = createSnapshot({
    guests: 8,
    staff: 4,
    animals: 4,
    vehicles: 4,
    cars: 8,
    litter: 4,
    rides: 4,
  });
  snap.tick = tick;
  snap.revision = revision;
  return snap;
}

describe('SnapshotInterpolator', () => {
  it('interpolates guests, staff, and animals by stable ID even when row order changes', () => {
    const interp = new SnapshotInterpolator();
    const s1 = makeSnap(10, 1);
    s1.guests.count = 2;
    s1.guestIds.set([101, 202]);
    s1.guests.data.set([100, 200, 0, 0, 500, 600, 0, 0]);
    s1.staff.count = 1;
    s1.staffIds.set([7]);
    s1.staff.data.set([300, 400, 64, 0]);
    s1.animals.count = 1;
    s1.animalIds.set([55]);
    s1.animals.data.set([800, 900, 0, 0]);

    const s2 = makeSnap(14, 2);
    // Guest 101 despawned; guest 202 shifted from index 1 -> index 0!
    s2.guests.count = 2;
    s2.guestIds.set([202, 303]);
    s2.guests.data.set([600, 700, 0, 0, 900, 900, 0, 0]);
    s2.staff.count = 1;
    s2.staffIds.set([7]);
    s2.staff.data.set([340, 440, 64, 0]);
    s2.animals.count = 1;
    s2.animalIds.set([55]);
    s2.animals.data.set([880, 940, 0, 0]);

    interp.push(s1, 1_000);
    interp.push(s2, 1_100); // interval = 100ms

    const mid = interp.sample(1_150)!; // alpha = 0.5
    // Guest 202 matched across index shift: (500->600, 600->700) => (550, 650)
    expect(mid.guests.data[0]).toBe(550);
    expect(mid.guests.data[1]).toBe(650);
    // New guest 303 has no previous match => snaps to s2
    expect(mid.guests.data[SNAPSHOT_STRIDE]).toBe(900);
    expect(mid.guests.data[SNAPSHOT_STRIDE + 1]).toBe(900);
    // Staff 7: (300->340, 400->440) => (320, 420)
    expect(mid.staff.data[0]).toBe(320);
    expect(mid.staff.data[1]).toBe(420);
    // Animal 55: (800->880, 900->940) => (840, 920)
    expect(mid.animals.data[0]).toBe(840);
    expect(mid.animals.data[1]).toBe(920);
    // Tick smoothly interpolates
    expect(mid.tick).toBe(12);
  });

  it('snaps cleanly on teleports/respawns and clamps overshoot to 1.15 on dropped packets', () => {
    const interp = new SnapshotInterpolator();
    const s1 = makeSnap(20, 1);
    s1.guests.count = 2;
    s1.guestIds.set([1, 2]);
    s1.guests.data.set([
      100,
      100,
      0,
      0, // normal walker
      100,
      100,
      0,
      0, // teleported guest
    ]);

    const s2 = makeSnap(24, 2);
    s2.guests.count = 2;
    s2.guestIds.set([1, 2]);
    s2.guests.data.set([
      200,
      100,
      0,
      0, // moved 100 units (< 3 tiles)
      100 + 5 * TILE_UNITS,
      100,
      0,
      0, // teleported 5 tiles!
    ]);

    interp.push(s1, 2_000);
    interp.push(s2, 2_100); // interval = 100ms

    const mid = interp.sample(2_150)!;
    expect(mid.guests.data[0]).toBe(150);
    // Teleported guest snaps immediately to target instead of flying across the park
    expect(mid.guests.data[SNAPSHOT_STRIDE]).toBe(100 + 5 * TILE_UNITS);

    // Way past interval (dropped packet 500ms late): clamped at alpha = 1.15
    const late = interp.sample(2_600)!;
    expect(late.guests.data[0]).toBe(215); // 100 + 100 * 1.15
    expect(late.tick).toBe(24); // tick never extrapolates past latest authoritative tick
  });

  it('smoothly interpolates coaster cars with wrap-around heading safety and ride animation phase', () => {
    expect(wrapHeadingDelta(7, 0)).toBe(1);
    expect(wrapHeadingDelta(0, 7)).toBe(-1);
    expect(wrapHeadingDelta(6, 0)).toBe(2);
    expect(wrapHeadingDelta(0, 6)).toBe(-2);

    const interp = new SnapshotInterpolator();
    const s1 = makeSnap(50, 1);
    s1.cars.count = 1;
    s1.cars.data.set([
      1_000,
      2_000,
      2 * Z_STEP,
      encodeCarPose({ rideId: 3, heading: 7, pitch: 0, bank: CarBank.Level }),
    ]);
    s1.rides.count = 1;
    s1.rideInfo[RideInfo.Id] = 3;
    s1.rideInfo[RideInfo.Phase] = 2;
    s1.rideInfo[RideInfo.PhaseProgress] = 950;
    s1.rideInfo[RideInfo.TowerCabinLevel] = 1_000;

    const s2 = makeSnap(54, 2);
    s2.cars.count = 1;
    s2.cars.data.set([
      1_200,
      2_100,
      3 * Z_STEP,
      encodeCarPose({ rideId: 3, heading: 1, pitch: 0, bank: CarBank.Level }),
    ]);
    s2.rides.count = 1;
    s2.rideInfo[RideInfo.Id] = 3;
    s2.rideInfo[RideInfo.Phase] = 2;
    s2.rideInfo[RideInfo.PhaseProgress] = 50; // wrapped across 1000 -> 0
    s2.rideInfo[RideInfo.TowerCabinLevel] = 1_400;

    interp.push(s1, 0);
    interp.push(s2, 100);

    const mid = interp.sample(150)!;
    expect(mid.cars.data[0]).toBe(1_100);
    expect(mid.cars.data[1]).toBe(2_050);
    expect(mid.cars.data[2]).toBe(Math.round(2.5 * Z_STEP));
    // Heading wrapped cleanly from 7 -> 1 through 0!
    expect(mid.cars.data[3]! & 7).toBe(0);
    // Ride PhaseProgress wrapped smoothly: 950 + 100 * 0.5 = 1000 % 1000 = 0
    expect(mid.rideInfo[RideInfo.PhaseProgress]).toBe(0);
    expect(mid.rideInfo[RideInfo.TowerCabinLevel]).toBe(1_200);
    expect(mid.rideInfo.length).toBeGreaterThanOrEqual(RIDE_INFO_STRIDE);
  });

  it('performs zero extra allocations across repeated sample() calls', () => {
    const interp = new SnapshotInterpolator();
    const s1 = makeSnap(1, 1);
    s1.guests.count = 3;
    s1.guestIds.set([1, 2, 3]);
    s1.guests.data.set([0, 0, 0, 0, 100, 100, 0, 0, 200, 200, 0, 0]);
    const s2 = makeSnap(5, 2);
    s2.guests.count = 3;
    s2.guestIds.set([1, 2, 3]);
    s2.guests.data.set([60, 0, 0, 0, 160, 100, 0, 0, 260, 200, 0, 0]);

    interp.push(s1, 0);
    const first = interp.push(s2, 60);
    const guestsRef = first.guests.data;
    const carsRef = first.cars.data;
    const rideInfoRef = first.rideInfo;

    for (let f = 1; f <= 120; f++) {
      const sampled = interp.sample(60 + f * 0.5)!;
      expect(sampled).toBe(first);
      expect(sampled.guests.data).toBe(guestsRef);
      expect(sampled.cars.data).toBe(carsRef);
      expect(sampled.rideInfo).toBe(rideInfoRef);
    }
  });
});
