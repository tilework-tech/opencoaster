import { describe, expect, it } from 'vitest';
import { GuestState, Souvenir } from '../sim/guests/guest-store';
import { flatWorld, guestAt, layPath, openRide, row } from '../sim/integration/fixtures';
import { RideType } from '../sim/rides/ride-types';
import { spawnTrain } from '../sim/vehicles/vehicle-store';
import { VehicleState } from '../sim/vehicles/vehicle-system';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';
import { deserialize, serialize } from './save';

describe('wayfinding save migration', () => {
  it('initializes active searches while keeping v40 guest, ride, and train data', () => {
    const world = flatWorld(16, 9);
    layPath(world, row(6, 4, 8));
    layPath(world, [[7, 5]]);
    const rideSlot = openRide(world, RideType.MerryGoRound, [8, 4], [8, 5], [9, 4], [[7, 5]]);
    const rideId = world.rides.slotToId[rideSlot];
    const leaving = guestAt(world, 4, 6);
    const approaching = guestAt(world, 5, 6);
    const wandering = guestAt(world, 6, 6);
    const guests = world.guests.cols;
    guests.state[leaving] = GuestState.Leaving;
    guests.targetRide[approaching] = rideId;
    guests.navGoal[leaving] = 123;
    guests.navGoal[approaching] = 456;
    guests.restCooldown[approaching] = 321;
    guests.souvenirs[approaching] = Souvenir.Hat;
    world.rides.cols.testAverageSpeed[rideSlot] = 81_920;
    world.rides.cols.testRideLength[rideSlot] = 10_280_448;
    world.rides.cols.testAirtimeTicks[rideSlot] = 15;

    const vehicle = spawnTrain(world, { rideId, state: VehicleState.Running, speed: 900 });
    world.vehicles.cols.swing[vehicle] = -40;
    world.vehicles.cols.spinRate[vehicle] = 12;
    world.vehicles.cols.holdTicks[vehicle] = 42;

    const bytes = withoutColumns(serialize(world), 40, allWorldViews(world), []);
    const loaded = deserialize(bytes);
    const restored = loaded.guests.cols;
    expect(restored.navGoal[leaving]).toBe(0);
    expect(restored.navGoal[approaching]).toBe(0);
    expect(restored.targetRide[approaching]).toBe(rideId);
    expect(restored.restCooldown[approaching]).toBe(321);
    expect(restored.souvenirs[approaching]).toBe(Souvenir.Hat);
    const countdown = restored.lostCountdown;
    expect([countdown[leaving], countdown[approaching], countdown[wandering]]).toEqual([
      254, 200, 0,
    ]);
    expect(loaded.rides.cols.testAverageSpeed[rideSlot]).toBe(81_920);
    expect(loaded.rides.cols.testRideLength[rideSlot]).toBe(10_280_448);
    expect(loaded.rides.cols.testAirtimeTicks[rideSlot]).toBe(15);
    expect(loaded.vehicles.cols.swing[vehicle]).toBe(-40);
    expect(loaded.vehicles.cols.spinRate[vehicle]).toBe(12);
    expect(loaded.vehicles.cols.holdTicks[vehicle]).toBe(42);
  });
});
