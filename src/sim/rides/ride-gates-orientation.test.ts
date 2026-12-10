import { describe, expect, it } from 'vitest';
import { buildRideGatesScene, gateProblems } from '../../../e2e/support/ride-gates-scene';
import type { GateCase } from '../../../e2e/support/ride-gates-scene';
import { deserialize, serialize } from '../../save/save';
import type { World } from '../core/world';
import { UndoManager } from '../core/undo';
import { boardingFront } from '../map/tile-map';
import { RideType } from './ride-types';
import { applyRideCommand } from './ride-commands';
import { flatWorld } from '../integration/fixtures';
import { Simulation } from '../core/simulation';
import { spawnGuest } from '../guests/guest-store';
import { TRACK_STEPS_PER_LEVEL } from '../core/constants';
import { PieceId } from '../track/catalog';
import { PieceMode } from '../track/track-types';
import { placePath } from '../map/paths';

function check(world: World, gates: readonly GateCase[], label: string): void {
  expect(gateProblems(world, gates), label).toEqual([]);
}

describe('ride entrance and exit orientation', () => {
  it('faces every gate away from its station or footprint and joins only its front path', () => {
    const scene = buildRideGatesScene();
    check(scene.world, scene.gates, 'placed');
  });

  it('keeps orientation and path links through undo/redo and save/load', () => {
    const undo = new UndoManager();
    const scene = buildRideGatesScene((sim) => sim.setCommandHook(undo));
    check(scene.world, scene.gates, 'placed');
    let steps = 0;
    while (undo.undo(scene.world).ok) steps++;
    expect(steps).toBeGreaterThan(0);
    for (let k = 0; k < steps; k++) expect(undo.redo(scene.world).ok).toBe(true);
    check(scene.world, scene.gates, 'after undo/redo');
    check(deserialize(serialize(scene.world)), scene.gates, 'after save/load');
  });

  /** Two-tile station heading +x at (8, 8)-(9, 8) on a flat 20x20 park. */
  function stationWorld(): { world: World; rideId: number } {
    const world = flatWorld(20);
    const sim = new Simulation(world);
    world.economy.cash = 1_000_000_000;
    world.research.unlocked.add(RideType.WoodenCoaster);
    sim.enqueue({ type: 'createRide', rideType: RideType.WoodenCoaster, x: 8, y: 8, dir: 0 });
    for (const x of [8, 9])
      sim.enqueue({
        type: 'placeTrack',
        rideId: 0,
        pieceType: PieceId.Station,
        x,
        y: 8,
        z: world.map.heights[world.map.index(8, 8)]! * TRACK_STEPS_PER_LEVEL,
        dir: 0,
        mode: PieceMode.Normal,
      });
    sim.applyPendingCommands();
    return { world, rideId: world.rides.slotToId[0]! };
  }
  const frontAt = (world: World, x: number, y: number): number =>
    boardingFront(world.map, world.map.pathElement(world.map.index(x, y), -1));

  it('faces an exit beside the entrance away from the station, never into the entrance', () => {
    for (const exitFirst of [false, true]) {
      const { world, rideId } = stationWorld();
      const entrance = { type: 'placeRideEntrance', rideId, x: 9, y: 9 } as const;
      const exit = { type: 'placeRideExit', rideId, x: 8, y: 9 } as const;
      for (const command of exitFirst ? [exit, entrance] : [entrance, exit])
        expect(applyRideCommand(world, command)).toBe(0);
      expect(frontAt(world, 9, 9), `entrance (exit first: ${exitFirst})`).toBe(1);
      expect(frontAt(world, 8, 9), `exit (exit first: ${exitFirst})`).toBe(1);
      expect(world.map.pathEdges(world.map.index(8, 9))).toBe(0);
    }
  });

  it('fronts an exit onto the walkway beside it and keeps that while other gates change', () => {
    const { world, rideId } = stationWorld();
    // A walkway passes the exit tile's west side; nothing is in front (south) of it.
    for (const y of [9, 10, 11]) placePath(world.map, { x: 7, y });
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 8, y: 9 })).toBe(0);
    const exitJoinsWalkway = () => {
      expect(frontAt(world, 8, 9)).toBe(2);
      expect(world.map.pathEdges(world.map.index(8, 9))).toBe(1 << 2);
    };
    exitJoinsWalkway();
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 9, y: 7 })).toBe(0);
    exitJoinsWalkway();
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 8, y: 7 })).toBe(0);
    exitJoinsWalkway();
    expect(frontAt(world, 8, 7)).toBe(3);
  });

  it('joins a lone exit only at its front before the entrance exists', () => {
    const { world, rideId } = stationWorld();
    placePath(world.map, { x: 7, y: 9 });
    placePath(world.map, { x: 8, y: 10 });
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 8, y: 9 })).toBe(0);
    expect(frontAt(world, 8, 9)).toBe(1);
    expect(world.map.pathEdges(world.map.index(8, 9))).toBe(1 << 1);
  });

  it('lets guests in and out of a flat ride through gates on every side', () => {
    const scene = buildRideGatesScene();
    const { sim, world } = scene;
    for (const rideId of scene.flats)
      sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    sim.applyPendingCommands();
    const served = () =>
      scene.flats.map((id) => world.rides.cols.guestsServed[world.rides.idToSlot[id]!]!);
    for (let t = 0; t < 40 * 60 * 6 && served().some((n) => n < 3); t++) {
      if (t % 40 === 0 && world.guests.count < 80) spawnGuest(world);
      sim.step();
    }
    for (const [k, n] of served().entries())
      expect(n, `Merry-Go-Round with its entrance on side ${k}`).toBeGreaterThanOrEqual(3);
  });
});
