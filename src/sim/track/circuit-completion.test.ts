import { describe, expect, it } from 'vitest';
import { RideType } from '../rides/ride-types';
import {
  buildCircuit,
  createCoaster,
  flatOwnedSim,
  SMALL_CIRCUIT,
} from '../rides/coaster-fixtures';
import { hashWorld } from '../core/hash';
import { PIECES_BY_ID } from './catalog';
import { circuitStatus } from './construction';
import { applyTrackCommand, previewCircuit } from './track-commands';
import { PieceMode, TrackResult } from './track-types';

function openLoop(rideType = RideType.WoodenCoaster) {
  const sim = flatOwnedSim();
  const rideId = createCoaster(sim, rideType);
  buildCircuit(sim, rideId, SMALL_CIRCUIT.slice(0, -2));
  expect(circuitStatus(sim.world, rideId)).toMatchObject({ pieces: 12, closed: false });
  return { world: sim.world, rideId };
}

describe('circuit completion', () => {
  it('previews an affordable multi-piece connection without editing the park', () => {
    const { world, rideId } = openLoop();
    const before = hashWorld(world);
    const cash = world.economy.cash;
    const plan = previewCircuit(world, rideId);

    expect(hashWorld(world)).toEqual(before);
    expect(plan).not.toBeNull();
    expect(plan!.pieces).toHaveLength(2);
    const price = plan!.pieces.reduce(
      (total, piece) => total + PIECES_BY_ID[piece.pieceType].cost,
      0,
    );
    expect(plan!.cost).toBe(price);

    expect(
      applyTrackCommand(world, { type: 'completeCircuit', rideId, pieces: plan!.pieces }),
    ).toBe(TrackResult.Ok);
    expect(circuitStatus(world, rideId)).toMatchObject({ complete: true, pieces: 14 });
    expect(world.economy.cash).toBe(cash - price);
    expect(previewCircuit(world, rideId)).toBeNull();
  });

  it('finds a three-piece connection on a coaster with a broad track catalog', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, RideType.SteelLoopingCoaster);
    buildCircuit(
      sim,
      rideId,
      ['station', 'flat', 'flat', 'smallRight', 'flat', 'smallRight'].map(
        (piece) => [piece, PieceMode.Normal] as const,
      ),
    );

    const plan = previewCircuit(sim.world, rideId);
    expect(plan).not.toBeNull();
    expect(plan!.pieces.length).toBeLessThanOrEqual(3);
    expect(
      applyTrackCommand(sim.world, { type: 'completeCircuit', rideId, pieces: plan!.pieces }),
    ).toBe(TrackResult.Ok);
    expect(circuitStatus(sim.world, rideId).complete).toBe(true);
  });

  it.each(['land', 'funds'] as const)(
    'leaves track and cash intact if %s change after preview',
    (cause) => {
      const { world, rideId } = openLoop();
      const plan = previewCircuit(world, rideId)!;
      const [first, last] = plan.pieces;
      if (cause === 'land') world.map.ownership[world.map.index(last.x, last.y)] = 0;
      else world.economy.cash = plan.cost - 1;
      const cash = world.economy.cash;
      expect(cash).toBeGreaterThanOrEqual(PIECES_BY_ID[first.pieceType].cost);

      expect(
        applyTrackCommand(world, { type: 'completeCircuit', rideId, pieces: plan.pieces }),
      ).toBe(cause === 'land' ? TrackResult.NotOwned : TrackResult.InsufficientFunds);
      expect(circuitStatus(world, rideId)).toMatchObject({ pieces: 12, closed: false });
      expect(world.economy.cash).toBe(cash);
    },
  );

  it('refuses a partial route without charging or extending the track', () => {
    const { world, rideId } = openLoop();
    const plan = previewCircuit(world, rideId)!;
    const cash = world.economy.cash;
    expect(
      applyTrackCommand(world, {
        type: 'completeCircuit',
        rideId,
        pieces: plan.pieces.slice(0, -1),
      }),
    ).toBe(TrackResult.NotConnected);
    expect(circuitStatus(world, rideId)).toMatchObject({ pieces: 12, closed: false });
    expect(world.economy.cash).toBe(cash);
  });
});
