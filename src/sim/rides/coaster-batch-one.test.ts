import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { FeedbackDomain } from '../core/feedback';
import { resolvePiece } from '../../ui/track-tool';
import { Simulation } from '../core/simulation';
import { hashWorld } from '../core/hash';
import { TICKS_PER_WEEK } from '../economy/calendar';
import { researchSystem } from '../research/research-system';
import { Funding, applyResearchAction, isUnlocked } from '../research/research';
import { SCENARIOS } from '../scenario/catalog';
import { applyScenario } from '../scenario/scenario';
import { PIECES_BY_ID, PieceId } from '../track/catalog';
import { circuitStatus, getConstructionCursor } from '../track/construction';
import { PieceMode, TrackResult } from '../track/track-types';
import { SMALL_CIRCUIT, buildCircuit, createCoaster, flatOwnedSim, run } from './coaster-fixtures';
import { isRideTested } from './ride-operations';
import { RIDE_CATALOG, RideType } from './ride-types';

const batch = [
  ['Copper Coil', 100, PieceId.CorkscrewRight],
  ['Quarry Runner', 101, PieceId.SBendRight],
  ['Spiral Summit', 102, PieceId.SmallHelixRightUp],
  ['Saddle Sprint', 103, PieceId.MediumRight],
  ['Skyline Flyer', 104, PieceId.LargeRightBanked],
  ['Timber Switchback', 105, PieceId.SmallRight],
  ['Whirlpool Tubs', 106, PieceId.SBendLeft],
  ['Boardwalk Dipper', 107, PieceId.LargeLeft],
  ['Alpine Sled', 108, PieceId.SmallRightBanked],
] as const;

// The single-car Timber Switchback loses momentum on a shallow circuit.
const STEEP_CIRCUIT: ReadonlyArray<readonly [string, PieceMode]> = [
  ['station', PieceMode.Normal],
  ...['flatToUp25', 'up25ToUp60', 'up60', 'up60ToUp25', 'up25ToFlat'].map(
    (name) => [name, PieceMode.ChainLift] as const,
  ),
  ...['flatToDown25', 'down25ToDown60', 'down60', 'down60ToDown25', 'down25ToFlat'].map(
    (name) => [name, PieceMode.Normal] as const,
  ),
  ['smallRight', PieceMode.Normal],
  ['flat', PieceMode.Normal],
  ['smallRight', PieceMode.Normal],
  ...Array.from({ length: 11 }, () => ['flat', PieceMode.Normal] as const),
  ['smallRight', PieceMode.Normal],
  ['flat', PieceMode.Normal],
  ['smallRight', PieceMode.Normal],
];

describe('W3 coaster construction', () => {
  it.each(batch)('%s builds and tests a circuit that survives a save round trip', (name, id) => {
    const type = id as RideType;
    expect(RIDE_CATALOG[type]?.name).toBe(name);
    const sim = flatOwnedSim(42);
    sim.world.economy.cash = 2_000_000;
    const rideId = createCoaster(sim, type);
    buildCircuit(sim, rideId, id === 104 || id === 105 ? STEEP_CIRCUIT : SMALL_CIRCUIT);
    expect(circuitStatus(sim.world, rideId).complete).toBe(true);

    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 6000);
    expect(
      isRideTested(sim.world, rideId),
      `feedback ${sim.world.feedback.domain}/${sim.world.feedback.code}`,
    ).toBe(true);
    const slot = sim.world.rides.idToSlot[rideId];
    const { excitement, intensity, nausea } = sim.world.rides.cols;
    expect([excitement[slot], intensity[slot], nausea[slot]]).toMatchSnapshot();

    const restored = deserialize(serialize(sim.world));
    expect(restored.rides.cols.typeId[restored.rides.idToSlot[rideId]]).toBe(id);
    expect(hashWorld(restored)).toBe(hashWorld(sim.world));
  });

  it('continues a timed Whirlpool Tubs test from a mid-turn save', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, RideType.WhirlpoolTubs);
    buildCircuit(sim, rideId, SMALL_CIRCUIT);
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    const { vehicles } = sim.world;
    for (let tick = 0; tick < 4000 && vehicles.cols.spinRate[0] === 0; tick++) sim.step();
    expect(vehicles.cols.spinRate[0]).not.toBe(0);

    const loaded = new Simulation(deserialize(serialize(sim.world)));
    expect(hashWorld(loaded.world)).toBe(hashWorld(sim.world));
    run(sim, 4000);
    run(loaded, 4000);
    expect(isRideTested(loaded.world, rideId)).toBe(true);
    expect(hashWorld(loaded.world)).toBe(hashWorld(sim.world));
  });

  it.each(batch)('%s offers its intended geometry in the builder', (_name, id, pieceId) => {
    const piece = PIECES_BY_ID[pieceId];
    const choice = { turn: piece.shape, slope: piece.exitSlope, bank: piece.exitBank };
    const cursor = { hasTrack: true, slope: piece.entrySlope, bank: piece.entryBank };
    expect(resolvePiece(cursor, choice, id as RideType)?.id).toBe(pieceId);
  });

  it('rejects a corkscrew on a timber switchback through the construction command', () => {
    const sim = flatOwnedSim();
    const type = 105 as RideType;
    expect(RIDE_CATALOG[type]).toBeDefined();
    const rideId = createCoaster(sim, type);
    buildCircuit(sim, rideId, [['station', PieceMode.Normal]]);
    expect(circuitStatus(sim.world, rideId).pieces).toBe(1);
    const { x, y, z, dir } = getConstructionCursor(sim.world, rideId);
    sim.enqueue({
      type: 'placeTrack',
      rideId,
      x,
      y,
      z,
      dir,
      pieceType: PieceId.CorkscrewRight,
      mode: PieceMode.Normal,
    });
    sim.step();
    expect(sim.world.feedback).toMatchObject({
      domain: FeedbackDomain.Track,
      code: TrackResult.PieceNotAllowed,
    });
    expect(circuitStatus(sim.world, rideId).pieces).toBe(1);
  });

  it('offers the nine coasters in each built-in park without adding research to Open Grounds', () => {
    for (const scenario of SCENARIOS) {
      if (scenario.id === 'open-grounds') {
        expect(scenario.inventions).toEqual([]);
        expect(scenario.availableItemIds).toEqual(
          expect.arrayContaining(batch.map(([, id]) => id)),
        );
        continue;
      }
      const batchIds = scenario.inventions
        .map(({ itemId }) => itemId)
        .filter((id) => id >= 100 && id <= 108);
      expect(batchIds, scenario.id).toEqual(batch.map(([, id]) => id));
    }
  });

  it('unlocks a new coaster for construction after research completes', () => {
    const sim = flatOwnedSim();
    const itemId = 101 as RideType;
    applyScenario(sim.world, SCENARIOS[0]);
    expect(isUnlocked(sim.world, itemId)).toBe(false);
    expect(
      applyResearchAction(sim.world.research, { type: 'setFunding', level: Funding.Maximum }),
    ).toBe(true);
    expect(
      applyResearchAction(sim.world.research, { type: 'setPriority', itemIds: [itemId] }),
    ).toBe(true);
    for (let week = 1; week <= 20 && !isUnlocked(sim.world, itemId); week++) {
      sim.world.tick = week * TICKS_PER_WEEK;
      researchSystem.update(sim.world);
    }
    expect(isUnlocked(sim.world, itemId)).toBe(true);
  });
});
