import { describe, expect, it } from 'vitest';
import { readCommand } from '../../multiplayer/commands';
import { deserialize, serialize } from '../../save/save';
import { allowedModes, resolvePiece } from '../../ui/track-tool';
import { hashWorld } from '../core/hash';
import { Surface } from '../map/tile-map';
import { applyTrackCommand } from '../track/track-commands';
import { RIDE_CATALOG } from './ride-types';
import type { RideType } from './ride-types';
import { SCENARIOS } from '../scenario/catalog';
import { prepareSandbox } from '../scenario/sandbox';
import { PIECES_BY_ID, PieceId } from '../track/catalog';
import { circuitStatus } from '../track/construction';
import { PieceMode, TrackResult } from '../track/track-types';
import { SMALL_CIRCUIT, buildCircuit, createCoaster, flatOwnedSim, run } from './coaster-fixtures';
import { isRideTested } from './ride-operations';

const ids = Array.from({ length: 22 }, (_, index) => (109 + index) as RideType);
const GIGA = 111 as RideType;
const SUSPENDED = 115 as RideType;
const SPINNING = 124 as RideType;
const REVERSER = 125 as RideType;
const WATER = 126 as RideType;
const FREEFALL = 130 as RideType;

describe('W3 Batch 2 coaster families', () => {
  it('makes every new family buildable from the Sandbox ride picker', () => {
    const sim = flatOwnedSim();
    prepareSandbox(sim.world);
    sim.world.economy.cash = 20_000_000;
    for (const type of ids) {
      expect(sim.world.research.unlocked.has(type), `ride type ${type}`).toBe(true);
      const rideId = createCoaster(sim, type);
      expect(sim.world.rides.cols.typeId[sim.world.rides.idToSlot[rideId]]).toBe(type);
    }
  });

  it('queues the new coasters once in eligible scenarios and unlocks them in Open Grounds', () => {
    for (const scenario of SCENARIOS) {
      const available = scenario.availableItemIds.filter((id) => ids.includes(id));
      const queued = scenario.inventions
        .map(({ itemId }) => itemId)
        .filter((id) => ids.includes(id));
      expect(available, scenario.id).toEqual(scenario.id === 'open-grounds' ? ids : []);
      expect(queued, scenario.id).toEqual(scenario.id === 'open-grounds' ? [] : ids);
    }
  });

  it('offers a cable lift on the giga climb and a holding brake at the drop crest', () => {
    const uphill = PIECES_BY_ID[PieceId.Up25];
    expect(allowedModes(uphill, GIGA)).toContain(PieceMode.CableLift);
    expect(allowedModes(uphill, 112 as RideType)).not.toContain(PieceMode.CableLift);
    expect(allowedModes(PIECES_BY_ID[PieceId.Flat], 112 as RideType)).toContain(
      PieceMode.HoldingBrake,
    );
  });

  it.each([
    [109, PieceId.QuarterLoopUp],
    [114, PieceId.HalfLoopUp],
    [119, PieceId.Up90],
    [120, PieceId.TwistLeftToInverted],
    [121, PieceId.HalfLoopDown],
    [122, PieceId.BarrelRollRightToInverted],
    [123, PieceId.HeartlineRollRight],
    [REVERSER, PieceId.Reverser],
    [WATER, PieceId.WaterSplashDrop],
  ])('offers family track geometry for coaster %i', (type, pieceId) => {
    const piece = PIECES_BY_ID[pieceId];
    const choice = { turn: piece.shape, slope: piece.exitSlope, bank: piece.exitBank };
    const cursor = { hasTrack: true, slope: piece.entrySlope, bank: piece.entryBank };
    expect(resolvePiece(cursor, choice, type as RideType)?.id).toBe(pieceId);
  });

  it('builds the water coaster splash drop over a lake', () => {
    const sim = flatOwnedSim();
    sim.world.economy.cash = 2_000_000;
    const rideId = createCoaster(sim, WATER);
    const spillway = sim.world.map.index(20, 20);
    sim.world.map.surface[spillway] = Surface.Water;
    sim.world.map.waterLevel[spillway] = 3;
    expect(
      applyTrackCommand(sim.world, {
        type: 'placeTrack',
        rideId,
        x: 20,
        y: 20,
        z: 8,
        dir: 0,
        pieceType: PieceId.WaterSplashDrop,
        mode: PieceMode.Normal,
      }),
    ).toBe(TrackResult.Ok);
    expect(circuitStatus(sim.world, rideId).pieces).toBe(1);
  });

  it.each([GIGA, SUSPENDED, SPINNING, REVERSER])(
    'completes testing, assigns ratings and survives a save/load for coaster %i',
    (type) => {
      const sim = flatOwnedSim(42);
      sim.world.economy.cash = 2_000_000;
      const rideId = createCoaster(sim, type);
      expect(rideId).toBeGreaterThanOrEqual(0);
      const layout = SMALL_CIRCUIT.map(
        ([name, mode]) =>
          [
            name,
            mode === PieceMode.ChainLift && type === GIGA ? PieceMode.CableLift : mode,
          ] as const,
      );
      if (type === REVERSER) {
        // Extend each straight by three tiles to fit the reverser while keeping the course closed.
        layout.splice(
          1,
          0,
          ...Array.from({ length: 3 }, () => ['flat', PieceMode.Normal] as const),
        );
        layout.splice(10, 0, ['reverser', PieceMode.Normal]);
      }
      buildCircuit(sim, rideId, layout);
      expect(circuitStatus(sim.world, rideId)).toMatchObject({
        complete: true,
        pieces: layout.length,
      });
      sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
      run(sim, 6000);
      expect(isRideTested(sim.world, rideId)).toBe(true);
      const slot = sim.world.rides.idToSlot[rideId];
      const { excitement, intensity, nausea } = sim.world.rides.cols;
      expect([excitement[slot], intensity[slot], nausea[slot]]).toMatchSnapshot(
        RIDE_CATALOG[type].name,
      );
      expect(hashWorld(deserialize(serialize(sim.world)))).toBe(hashWorld(sim.world));
    },
  );

  it('tests a launched reverse-freefall spike as an open layout using its default mode', () => {
    const sim = flatOwnedSim(5);
    sim.world.economy.cash = 2_000_000;
    const rideId = createCoaster(sim, FREEFALL);
    expect(rideId).toBeGreaterThanOrEqual(0);
    const layout = [
      ['station', PieceMode.Normal],
      ['flat', PieceMode.Launch],
      ['flat', PieceMode.Launch],
      ['flat', PieceMode.Launch],
      ['flatToUp25', PieceMode.Launch],
      ['up25ToUp60', PieceMode.Normal],
      ['up60ToUp90', PieceMode.Normal],
      ['up90', PieceMode.Normal],
      ['up90', PieceMode.Normal],
    ] as const;
    buildCircuit(sim, rideId, layout);
    const status = circuitStatus(sim.world, rideId);
    expect(status.pieces).toBe(layout.length);
    expect(status.closed).toBe(false);
    expect(status.complete).toBe(true);
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 6000);
    expect(isRideTested(sim.world, rideId)).toBe(true);
  });

  it('accepts remote construction of a sparse reverser piece and powered lift or holding brake', () => {
    const place = { type: 'placeTrack', rideId: 0, x: 10, y: 10, z: 8, dir: 0 };
    for (const [pieceType, mode] of [
      [PieceId.Reverser, PieceMode.Normal],
      [PieceId.Up25, PieceMode.CableLift],
      [PieceId.Flat, PieceMode.HoldingBrake],
    ]) {
      const command = { ...place, pieceType, mode };
      expect(readCommand(command)).toEqual(command);
    }
    expect(readCommand({ ...place, pieceType: 149, mode: PieceMode.Normal })).toBeNull();
    expect(readCommand({ ...place, pieceType: PieceId.Flat, mode: 8 })).toBeNull();
  });
});
