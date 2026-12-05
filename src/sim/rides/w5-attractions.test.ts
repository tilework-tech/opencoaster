import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { hashWorld } from '../core/hash';
import { GuestState } from '../guests/guest-store';
import { Surface } from '../map/tile-map';
import { LIFT_RISE_LEVELS } from '../track/pieces/water-transport';
import { circuitStatus } from '../track/construction';
import { PieceMode, TrackResult } from '../track/track-types';
import { RideState } from './ride-store';
import { RIDE_CATALOG, type RideType } from './ride-types';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  GROUND,
  queueGuests,
  run,
  STATION_X,
  STATION_Y,
} from './coaster-fixtures';

const normal = PieceMode.Normal;
const levelCircuit = [
  ['station', normal],
  ['flat', normal],
  ['smallRight', normal],
  ['flat', normal],
  ['smallRight', normal],
  ['flat', normal],
  ['flat', normal],
  ['smallRight', normal],
  ['flat', normal],
  ['smallRight', normal],
] as const;

function rideByName(name: string): RideType {
  const ride = Object.values(RIDE_CATALOG).find((entry) => entry.name === name);
  expect(ride, name).toBeDefined();
  return ride!.id;
}

function wetRectangle(
  sim: ReturnType<typeof flatOwnedSim>,
  x0: number,
  y0: number,
  width: number,
  height: number,
  level: number,
): void {
  const { map } = sim.world;
  for (let y = y0; y < y0 + height; y++) {
    for (let x = x0; x < x0 + width; x++) {
      const tile = map.index(x, y);
      map.waterLevel[tile] = level;
      map.surface[tile] = Surface.Water;
    }
  }
  map.revision++;
}

function waitForTest(sim: ReturnType<typeof flatOwnedSim>, rideId: number): void {
  const { rides } = sim.world;
  const slot = rides.idToSlot[rideId];
  sim.enqueue({ type: 'setRideStatus', status: 'test', rideId });
  sim.step();
  expect(rides.cols.state[slot]).toBe(RideState.Testing);
  for (let i = 0; i < 6000 && rides.cols.state[slot] === RideState.Testing; i++) sim.step();
  expect(rides.cols.tested[slot]).toBe(1);
  expect(rides.cols.excitement[slot]).toBeGreaterThan(80);
}

describe('W5 attractions', () => {
  it.each([
    'Spiral Creek Dinghies',
    'Meadow Rafts',
    'Breakwater Splash Boats',
    'Skyline Pedal Rail',
    'Hanging Tramway',
    'Orchard Motor Trail',
    'Lantern Ghost Train',
    'Bumblebee Helicopters',
    'Quarry Trucks',
  ])('%s tests and serves guests on a level circuit', (name) => {
    const sim = flatOwnedSim();
    const id = createCoaster(sim, rideByName(name));
    buildCircuit(sim, id, levelCircuit);
    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 2);
    run(sim, 5500);
    const { rides } = sim.world;
    expect(rides.cols.guestsServed[rides.idToSlot[id]]).toBe(2);
  });

  it('requires at least one putting green and completes the golf course', () => {
    const sim = flatOwnedSim();
    const type = rideByName('Pocket Putt');
    const unplayable = createCoaster(sim, type);
    buildCircuit(sim, unplayable, levelCircuit);
    expect(circuitStatus(sim.world, unplayable).complete).toBe(false);

    const game = flatOwnedSim();
    const playable = createCoaster(game, type);
    buildCircuit(
      game,
      playable,
      levelCircuit.map(([piece, mode], index) => [index === 1 ? 'puttingGreen' : piece, mode]),
    );
    waitForTest(game, playable);
    expect(hashWorld(deserialize(serialize(game.world)))).toBe(hashWorld(game.world));
  });

  it('sails away from a dock without rails, stays on connected water, and returns', () => {
    const sim = flatOwnedSim();
    const id = createCoaster(sim, rideByName('Harbor Boat Hire'));
    // Dry land placement is refused until water is present in front of the dock.
    buildCircuit(sim, id, [['harborDock', normal]]);
    expect(sim.world.track.lastResult).toBe(TrackResult.DockNeedsWater);
    expect(circuitStatus(sim.world, id).complete).toBe(false);
    wetRectangle(sim, STATION_X + 1, STATION_Y, 4, 1, GROUND + 1);
    wetRectangle(sim, STATION_X + 2, STATION_Y + 2, 5, 2, GROUND + 1);
    buildCircuit(sim, id, [['harborDock', normal]]);
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
    expect(circuitStatus(sim.world, id).complete).toBe(true);
    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 2);
    let sailed = false;
    for (let i = 0; i < 5000; i++) {
      sim.step();
      const { vehicles } = sim.world;
      if (vehicles.count && vehicles.cols.x[0] >= (STATION_X + 1) * TILE_UNITS) {
        expect(vehicles.cols.z[0]).toBe((GROUND + 1) * Z_STEP);
        expect(Math.floor(vehicles.cols.y[0] / TILE_UNITS)).toBe(STATION_Y);
        expect(vehicles.cols.x[0]).toBeLessThan((STATION_X + 5) * TILE_UNITS);
        sailed ||= vehicles.cols.x[0] >= (STATION_X + 2) * TILE_UNITS;
      }
    }
    expect(sailed).toBe(true);
    expect(sim.world.rides.cols.guestsServed[0]).toBe(2);
  });

  it('rejects dry submarine guideway but allows submerged guideway', () => {
    const sim = flatOwnedSim();
    const id = createCoaster(sim, rideByName('Glassfin Submarines'));
    const layout = [
      ['station', normal],
      ['flat', normal],
    ] as const;
    buildCircuit(sim, id, layout);
    expect(sim.world.track.lastResult).not.toBe(TrackResult.Ok);
    wetRectangle(sim, STATION_X + 1, STATION_Y, 1, 1, GROUND + 2);
    buildCircuit(sim, id, [layout[1]]);
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
  });

  it('unloads lift riders at the upper landing before the cabin returns', () => {
    const sim = flatOwnedSim();
    const id = createCoaster(sim, rideByName('Terrace Lift'));
    buildCircuit(sim, id, [['liftPlatform', normal]]);
    const upper = GROUND + LIFT_RISE_LEVELS;
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y - 2 });
    sim.enqueue({ type: 'placeRideEntrance', rideId: id, x: STATION_X, y: STATION_Y - 1 });
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y + 2, z: upper });
    sim.enqueue({ type: 'placeRideExit', rideId: id, x: STATION_X, y: STATION_Y + 1 });
    sim.step();
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 1);
    const { guests, rides } = sim.world;
    for (let i = 0; i < 2500 && rides.cols.guestsServed[0] === 0; i++) sim.step();
    run(sim, 4);
    expect(guests.cols.state[0]).not.toBe(GuestState.Riding);
    expect(guests.cols.z[0]).toBe(upper * Z_STEP);
    expect(sim.world.vehicles.cols.z[0]).toBeGreaterThan(GROUND * Z_STEP);

    sim.enqueue({ type: 'removePath', x: STATION_X, y: STATION_Y + 2, z: upper });
    sim.step();
    expect(rides.cols.state[0]).toBe(RideState.Closed);
  });

  it('continues the same hire trip after saving on the water', () => {
    const sim = flatOwnedSim();
    const id = createCoaster(sim, rideByName('Harbor Boat Hire'));
    wetRectangle(sim, STATION_X + 1, STATION_Y, 4, 1, GROUND + 1);
    buildCircuit(sim, id, [['harborDock', normal]]);
    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 2);
    run(sim, 420);
    expect(sim.world.vehicles.cols.x[0]).toBeGreaterThan((STATION_X + 1) * 256);
    const reloaded = new Simulation(deserialize(serialize(sim.world)));
    run(sim, 120);
    run(reloaded, 120);
    expect(hashWorld(reloaded.world)).toBe(hashWorld(sim.world));

    const cold = new Simulation(deserialize(serialize(sim.world)));
    const shorten = {
      type: 'setWater',
      x: STATION_X + 4,
      y: STATION_Y,
      width: 1,
      height: 1,
      level: 0,
    } as const;
    for (const park of [sim, cold]) {
      park.enqueue(shorten);
      park.step();
      expect(park.world.rides.cols.state[0]).toBe(RideState.Closed);
    }
    expect(hashWorld(cold.world)).toBe(hashWorld(sim.world));
  });
});
