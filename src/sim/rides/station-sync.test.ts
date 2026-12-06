import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { deserialize, serialize } from '../../save/save';
import { PieceMode } from '../track/track-types';
import { circuitStatus } from '../track/construction';
import { findRideTrain } from '../vehicles/ride-trains';
import { VehicleState } from '../vehicles/vehicle-store';
import {
  buildCircuit,
  createCoaster,
  flatOwnedSim,
  queueGuests,
  run,
  SMALL_CIRCUIT,
} from './coaster-fixtures';
import { getRideRatings } from './ride-operations';
import { RideState } from './ride-store';
import { describeRideSync, SYNC_MAX_WAIT_TICKS } from './station-sync';

function racingCoasters(gap = 1) {
  const sim = flatOwnedSim();
  const first = createCoaster(sim);
  const second = createCoaster(sim, undefined, 20, 30);
  const layout = [
    SMALL_CIRCUIT[0],
    SMALL_CIRCUIT[0],
    ...SMALL_CIRCUIT.slice(1, 11),
    ['flat', PieceMode.Normal],
    ...SMALL_CIRCUIT.slice(11),
  ] as const;
  buildCircuit(sim, first, layout);
  buildCircuit(sim, second, layout, { x: 21, y: 20 - gap, z: 4, dir: 2 });
  for (const rideId of [first, second]) {
    expect(circuitStatus(sim.world, rideId).complete).toBe(true);
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  }
  run(sim, 8000);
  for (const [rideId, gateY, pathY] of [
    [first, 21, 22],
    [second, 19 - gap, 18 - gap],
  ]) {
    sim.enqueue({ type: 'placePath', x: 20, y: pathY });
    sim.enqueue({ type: 'placeRideEntrance', rideId, x: 20, y: gateY });
    sim.enqueue({ type: 'placeRideExit', rideId, x: 21, y: gateY });
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
  }
  sim.step();
  for (const rideId of [first, second])
    expect(sim.world.rides.cols.state[sim.world.rides.idToSlot[rideId]]).toBe(RideState.Open);
  return { sim, first, second };
}

function running(sim: Simulation, rideId: number): boolean {
  return sim.world.vehicles.cols.state[findRideTrain(sim.world, rideId)] === VehicleState.Running;
}

describe('coaster station synchronization', () => {
  it('waits for the slower station and starts both trains on the same tick after reloading', () => {
    const { sim, first, second } = racingCoasters();
    const base = getRideRatings(sim.world, first);
    for (const rideId of [first, second])
      sim.enqueue({ type: 'setRideStationSync', rideId, enabled: true });

    queueGuests(sim, first, 12);
    run(sim, 250);
    expect(sim.world.vehicles.cols.passengers[findRideTrain(sim.world, first)]).toBe(12);
    expect(running(sim, first)).toBe(false);
    expect(getRideRatings(sim.world, first)).toEqual({
      ...base,
      excitement: base.excitement + 40,
    });

    const restored = new Simulation(deserialize(serialize(sim.world)));
    restored.step();
    expect(getRideRatings(restored.world, first).excitement).toBe(base.excitement + 40);
    queueGuests(restored, second, 12);
    for (let i = 0; i < 250; i++) {
      restored.step();
      expect(running(restored, first)).toBe(running(restored, second));
      if (running(restored, first)) return;
    }
    expect.unreachable('Both coasters should have departed');
  });

  it.each([1, 2])(
    'dispatches independently with an opted-out or nonadjacent partner (%i)',
    (gap) => {
      const { sim, first, second } = racingCoasters(gap);
      const base = getRideRatings(sim.world, first);
      sim.enqueue({ type: 'setRideStationSync', rideId: first, enabled: true });
      if (gap === 2) sim.enqueue({ type: 'setRideStationSync', rideId: second, enabled: true });
      queueGuests(sim, first, 12);
      run(sim, 250);
      expect(running(sim, first)).toBe(true);
      expect(running(sim, second)).toBe(false);
      expect(getRideRatings(sim.world, first)).toEqual(base);
    },
  );

  it('releases a waiting train if the neighboring coaster closes', () => {
    const { sim, first, second } = racingCoasters();
    for (const rideId of [first, second])
      sim.enqueue({ type: 'setRideStationSync', rideId, enabled: true });
    queueGuests(sim, first, 12);
    run(sim, 250);
    expect(running(sim, first)).toBe(false);

    sim.enqueue({ type: 'setRideStatus', rideId: second, status: 'close' });
    sim.step();
    expect(running(sim, first)).toBe(true);
  });

  it('dispatches via max-wait timeout fallback if the paired station stays empty, preventing deadlock', () => {
    const { sim, first, second } = racingCoasters();
    for (const rideId of [first, second])
      sim.enqueue({ type: 'setRideStationSync', rideId, enabled: true });

    queueGuests(sim, first, 12);
    run(sim, 250);
    expect(running(sim, first)).toBe(false);
    // Live sync status reports paired partner and holding state
    const status = describeRideSync(sim.world, sim.world.rides.idToSlot[first]!);
    expect(status?.syncedWith).toEqual([second]);
    expect(status?.holding).toBe(true);

    // Advance past SYNC_MAX_WAIT_TICKS with second ride still empty -> first dispatches via fallback
    run(sim, SYNC_MAX_WAIT_TICKS + 100);
    expect(running(sim, first)).toBe(true);
    expect(running(sim, second)).toBe(false);
  });

  it('synchronizes two same-direction mirrored racing coasters side-by-side in lockstep', () => {
    const sim = flatOwnedSim();
    const first = createCoaster(sim, undefined, 20, 20);
    const second = createCoaster(sim, undefined, 20, 19);
    const southLoop = [
      SMALL_CIRCUIT[0],
      SMALL_CIRCUIT[0],
      ...SMALL_CIRCUIT.slice(1, 11),
      ['flat', PieceMode.Normal],
      ...SMALL_CIRCUIT.slice(11),
    ] as const;
    const northLoop = southLoop.map(
      ([name, mode]) => [name === 'smallRight' ? 'smallLeft' : name, mode] as const,
    );
    buildCircuit(sim, first, southLoop, { x: 20, y: 20, z: 4, dir: 0 });
    buildCircuit(sim, second, northLoop, { x: 20, y: 19, z: 4, dir: 0 });
    for (const rideId of [first, second]) {
      expect(circuitStatus(sim.world, rideId).complete).toBe(true);
      sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    }
    run(sim, 8000);
    for (const [rideId, gateY, pathY] of [
      [first, 21, 22],
      [second, 18, 17],
    ]) {
      sim.enqueue({ type: 'placePath', x: 20, y: pathY });
      sim.enqueue({ type: 'placeRideEntrance', rideId, x: 20, y: gateY });
      sim.enqueue({ type: 'placeRideExit', rideId, x: 21, y: gateY });
      sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
      sim.enqueue({ type: 'setRideStationSync', rideId, enabled: true });
    }
    sim.step();

    const syncA = describeRideSync(sim.world, sim.world.rides.idToSlot[first]!);
    const syncB = describeRideSync(sim.world, sim.world.rides.idToSlot[second]!);
    expect(syncA?.syncedWith).toEqual([second]);
    expect(syncB?.syncedWith).toEqual([first]);

    queueGuests(sim, first, 12);
    run(sim, 220);
    expect(running(sim, first)).toBe(false);
    queueGuests(sim, second, 12);
    let launched = false;
    for (let i = 0; i < 250; i++) {
      sim.step();
      expect(running(sim, first)).toBe(running(sim, second));
      if (running(sim, first)) {
        launched = true;
        break;
      }
    }
    expect(launched).toBe(true);
  });
});
