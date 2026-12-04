import { expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { flatWorld } from '../sim/integration/fixtures';
import { ElementType } from '../sim/map/tile-map';
import { createRide } from '../sim/rides/ride-operations';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { RideType } from '../sim/rides/ride-types';
import { BarrierId, newBarrierData, withBarrierCondition } from '../sim/zoo/barriers';
import { extractMapData } from '../worker/map-data';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { collectParkIncidents } from './park-incident-data';

it('locates active incidents at the ride, moving animal and actual breached edge', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const rideId = createRide(world, RideType.MerryGoRound, 7, 7);
  const ride = world.rides.idToSlot[rideId];
  world.rides.cols.state[ride] = RideState.Broken;
  const animal = world.animals.spawn();
  const { cols } = world.animals;
  cols.x[animal] = 4.25 * TILE_UNITS;
  cols.y[animal] = 6.5 * TILE_UNITS;
  cols.z[animal] = 4 * Z_STEP;
  cols.exhibit[animal] = 0;
  const tile = world.map.index(5, 6);
  const intact = newBarrierData(BarrierId.Wood, false, false);
  const wall = world.map.addElement(
    tile,
    ElementType.Wall,
    4,
    6,
    3,
    withBarrierCondition(intact, 0),
  );
  world.map.addElement(tile, ElementType.Wall, 4, 6, 2, intact);
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, animals: 4 });
  writeSnapshot(world, snapshot);

  const map = extractMapData(world.map);
  expect(collectParkIncidents(snapshot, map)).toMatchObject({
    ride: [{ x: 7.5, y: 7.5, level: 4 }],
    animal: [{ x: 4.25, y: 6.5, level: 4 }],
    'weak-barrier': [],
    'breached-barrier': [{ x: 5.5, y: 6, level: 4 }],
  });
  cols.x[animal] = 4.75 * TILE_UNITS;
  writeSnapshot(world, snapshot);
  expect(collectParkIncidents(snapshot, map).animal[0].x).toBe(4.75);

  world.rides.cols.state[ride] = RideState.Open;
  cols.exhibit[animal] = 1;
  world.map.setBarrierData(tile, wall, intact);
  writeSnapshot(world, snapshot);
  expect(collectParkIncidents(snapshot, extractMapData(world.map))).toEqual({
    ride: [],
    animal: [],
    'weak-barrier': [],
    'breached-barrier': [],
  });
});

it('keeps a ride marked while its operating phase is broken', () => {
  const world = flatWorld(12);
  const rideId = createRide(world, RideType.MerryGoRound, 7, 7);
  const slot = world.rides.idToSlot[rideId];
  world.rides.cols.state[slot] = RideState.Closed;
  world.rides.cols.phase[slot] = RidePhase.Broken;
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
  const map = extractMapData(world.map);
  writeSnapshot(world, snapshot);
  expect(collectParkIncidents(snapshot, map).ride).toMatchObject([{ id: String(rideId) }]);

  world.rides.cols.phase[slot] = RidePhase.Closed;
  writeSnapshot(world, snapshot);
  expect(collectParkIncidents(snapshot, map).ride).toEqual([]);
});
