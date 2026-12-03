import { describe, expect, it } from 'vitest';
import { World } from '../sim/core/world';
import { spawnTrain } from '../sim/vehicles/vehicle-store';
import { VehicleState } from '../sim/vehicles/vehicle-system';
import { deserialize, serialize } from './save';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';

describe('save version 40 vehicle attachment state', () => {
  it('keeps swing and spin of a moving train across a save', () => {
    const world = new World({ seed: 9, width: 16, height: 16 });
    const slot = spawnTrain(world, { rideId: 0, state: VehicleState.Running, speed: 900 });
    world.vehicles.cols.swing[slot] = -40;
    world.vehicles.cols.spinRate[slot] = 12;
    const loaded = deserialize(serialize(world));
    expect(loaded.vehicles.cols.swing[0]).toBe(-40);
    expect(loaded.vehicles.cols.spinRate[0]).toBe(12);
  });

  it('loads a version 39 save with trains at rest in their attachments', () => {
    const world = new World({ seed: 9, width: 16, height: 16 });
    const slot = spawnTrain(world, { rideId: 0, state: VehicleState.Running, speed: 900 });
    world.vehicles.cols.speed[slot] = 777;
    world.vehicles.cols.swing[slot] = 55;
    world.vehicles.cols.spinRate[slot] = -9;
    const legacy = withoutColumns(serialize(world), 39, allWorldViews(world), []);
    const loaded = deserialize(legacy);
    expect(loaded.vehicles.cols.speed[0]).toBe(777);
    expect(loaded.vehicles.cols.swing[0]).toBe(0);
    expect(loaded.vehicles.cols.spinRate[0]).toBe(0);
  });
});
