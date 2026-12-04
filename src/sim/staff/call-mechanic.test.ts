import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { applyEconomyCommand, EconomyResult } from '../economy/actions';
import { placePath } from '../map/paths';
import { flatWorld, layPath, row } from '../integration/fixtures';
import { VehicleState } from '../vehicles/vehicle-store';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  queueGuests,
  run,
  SMALL_CIRCUIT,
} from '../rides/coaster-fixtures';
import { RideMode } from '../rides/ride-modes';
import { PieceMode } from '../track/track-types';
import { createRide } from '../rides/ride-operations';
import { BreakdownReason } from '../rides/breakdown-reasons';
import { triggerRideBreakdown } from '../rides/ride-maintenance';
import { RideResult } from '../rides/ride-results';
import { RidePhase, RideState } from '../rides/ride-store';
import { RideType } from '../rides/ride-types';
import { setStaffOrder, spawnStaff, StaffKind, StaffTask } from './staff-store';

const center = (tile: number) => tile * TILE_UNITS + TILE_UNITS / 2;

function setup() {
  const world = flatWorld(24, 25);
  layPath(world, [...row(7, 2, 16), [10, 9]]);
  const rideId = createRide(world, RideType.MerryGoRound, 11, 8);
  const slot = world.rides.idToSlot[rideId];
  world.rides.cols.inspectionIntervalTicks[slot] = 0;
  function mechanic(x: number, y = 7) {
    expect(spawnStaff(world, StaffKind.Mechanic)).toBe(true);
    const slot = world.staff.count - 1;
    world.staff.cols.x[slot] = center(x);
    world.staff.cols.y[slot] = center(y);
    return slot;
  }
  return { world, rideId, slot, mechanic };
}

describe('Call Mechanic', () => {
  it('inspects on demand with the nearest available mechanic who can reach the ride', () => {
    const { world, rideId, mechanic } = setup();
    const far = mechanic(2);
    const nearby = mechanic(8);
    const disabled = mechanic(10);
    const disconnected = mechanic(10, 9);
    setStaffOrder(world, world.staff.slotToId[disabled], 'inspect-rides', false);
    const sim = new Simulation(world);

    sim.enqueue({ type: 'callRideMechanic', rideId });
    sim.enqueue({ type: 'callRideMechanic', rideId });
    sim.step();
    const restored = new Simulation(deserialize(serialize(world)));
    run(restored, 16);
    const mechanicId = world.staff.slotToId[nearby];
    expect(restored.world.staffTasks[mechanicId]).toBe(StaffTask.InspectingRide);
    run(restored, 734);

    expect(restored.world.staff.cols.ridesInspected[nearby]).toBe(1);
    for (const other of [far, disabled, disconnected])
      expect(restored.world.staff.cols.ridesInspected[other]).toBe(0);
  });

  it('skips a closer mechanic on a disconnected path above the approach', () => {
    const { world, rideId, mechanic } = setup();
    for (let x = 8; x <= 10; x++) expect(placePath(world.map, { x, y: 7, z: 6 })).toBe(true);
    const upper = mechanic(9);
    const reachable = mechanic(4);
    world.staff.cols.z[upper] = 6 * Z_STEP;
    world.staff.cols.z[reachable] = 2 * Z_STEP;
    const sim = new Simulation(world);
    sim.enqueue({ type: 'callRideMechanic', rideId });
    for (let i = 0; i < 1000; i++) sim.step();

    expect(world.staff.cols.ridesInspected[reachable]).toBe(1);
    expect(world.staff.cols.ridesInspected[upper]).toBe(0);
  });

  it('takes an explicit inspection before dispatching to an unassigned automatic job', () => {
    const { world, rideId, slot, mechanic } = setup();
    const broken = createRide(world, RideType.MerryGoRound, 6, 8);
    const brokenSlot = world.rides.idToSlot[broken];
    world.rides.cols.state[brokenSlot] = RideState.Open;
    triggerRideBreakdown(world, broken);
    const worker = mechanic(7);
    const sim = new Simulation(world);

    sim.enqueue({ type: 'callRideMechanic', rideId });
    for (let i = 0; i < 700 && world.rides.cols.lastInspectionTick[slot] === 0; i++) sim.step();

    expect(world.staff.cols.ridesInspected[worker]).toBe(1);
    expect(world.rides.cols.state[brokenSlot]).toBe(RideState.Broken);
  });

  it('can finish a station inspection while empty trains are repositioning', () => {
    const sim = flatOwnedSim();
    const world = sim.world;
    const rideId = createCoaster(sim);
    const layout = SMALL_CIRCUIT.map(
      ([name, mode], i) => [name, i === 5 || i === 10 ? PieceMode.BlockBrake : mode] as const,
    );
    buildCircuit(sim, rideId, layout);
    sim.enqueue({ type: 'setRideMode', rideId, mode: RideMode.ContinuousCircuitBlockSectioned });
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 8000);
    connectStation(sim, rideId);
    layPath(world, row(22, 19, 22));
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    sim.step();
    queueGuests(sim, rideId, 12);
    run(sim, 300);
    expect(world.vehicles.count).toBe(2);
    expect(world.vehicles.cols.state.subarray(0, 2)).toContain(VehicleState.Running);
    spawnStaff(world, StaffKind.Mechanic);
    world.staff.cols.x[0] = center(20);
    world.staff.cols.y[0] = center(22);

    sim.enqueue({ type: 'callRideMechanic', rideId });
    run(sim, 2500);
    expect(world.staff.cols.ridesInspected[0]).toBe(1);
    expect(world.rides.cols.guestsServed[world.rides.idToSlot[rideId]]).toBe(12);
  });

  it('reports when nobody can answer and retries after a mechanic is hired', () => {
    const { world, rideId, mechanic } = setup();
    const sim = new Simulation(world);
    sim.enqueue({ type: 'callRideMechanic', rideId });
    sim.step();
    expect(world.feedback.code).toBe(RideResult.NoMechanicAvailable);

    const worker = mechanic(9);
    sim.enqueue({ type: 'callRideMechanic', rideId });
    for (let i = 0; i < 550; i++) sim.step();
    expect(world.staff.cols.ridesInspected[worker]).toBe(1);
  });

  it('repairs an active failure and preserves its count and cause after repair', () => {
    const { world, rideId, slot, mechanic } = setup();
    world.rides.cols.state[slot] = RideState.Open;
    world.rides.cols.phase[slot] = RidePhase.Waiting;
    triggerRideBreakdown(world, rideId, BreakdownReason.ControlFailure);
    const nearby = mechanic(10);
    const sim = new Simulation(world);

    sim.enqueue({ type: 'callRideMechanic', rideId });
    sim.step();
    const restored = new Simulation(deserialize(serialize(world)));
    for (let i = 0; i < 850; i++) restored.step();

    expect(restored.world.staff.cols.ridesFixed[nearby]).toBe(1);
    expect(restored.world.rides.cols.state[slot]).not.toBe(RideState.Broken);
    expect(restored.world.rides.cols.breakdownCounter[slot]).toBe(1);
    expect(restored.world.rides.cols.lastBreakdownReason[slot]).toBe(
      BreakdownReason.ControlFailure,
    );
  });

  it.each([51, 52])('loads a v%i repair job and retains previously saved ride data', (version) => {
    const { world, rideId, slot } = setup();
    world.rides.cols.state[slot] = RideState.Open;
    triggerRideBreakdown(world, rideId, BreakdownReason.SafetyCutOut);
    world.rides.cols.operatingProfitCents[slot] = 1234;
    expect(applyEconomyCommand(world, { type: 'startCampaign', campaignId: 0, weeks: 2 })).toBe(
      EconomyResult.Ok,
    );
    const restored = deserialize(
      withoutColumns(serialize(world), version, allWorldViews(world), []),
    );

    expect(restored.rides.cols.operatingProfitCents[slot]).toBe(version === 52 ? 1234 : 0);
    expect(restored.economy.activeCampaigns).toEqual(
      version === 52 ? world.economy.activeCampaigns : [],
    );

    expect(restored.rides.cols.breakdownCounter[slot]).toBe(1);
    expect(restored.rides.cols.lastBreakdownReason[slot]).toBe(BreakdownReason.SafetyCutOut);
    expect(restored.rides.cols.syncAdjacentStations[slot]).toBe(0);
    expect(restored.rides.cols.calledMechanic[slot]).toBe(0);
  });
});
