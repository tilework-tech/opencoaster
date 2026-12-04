import { describe, expect, it } from 'vitest';
import { createCoaster, flatOwnedSim, GROUND, queueGuests } from '../sim/rides/coaster-fixtures';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { RideState } from '../sim/rides/ride-store';
import { getRideRatings, getRideTestMeasurements } from '../sim/rides/ride-operations';
import { RideResult } from '../sim/rides/ride-results';
import { RideMode } from '../sim/rides/ride-modes';
import { TEST_TIMEOUT_TICKS } from '../sim/rides/coaster-system';
import { SCENARIOS } from '../sim/scenario/catalog';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { PREBUILT_TYPES } from '../sim/scenario/scenario-prebuilt';
import { PieceMode } from '../sim/track/track-types';
import { rotateTile } from '../sim/track/construction';
import { Simulation } from '../sim/core/simulation';
import { TICK_RATE } from '../sim/core/constants';
import { FeedbackDomain } from '../sim/core/feedback';
import { findRideTrain, maxTrainsForRide, rideTrainSlots } from '../sim/vehicles/ride-trains';
import { VehicleState } from '../sim/vehicles/vehicle-store';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS, FLAGSHIP_DESIGNS } from './builtin';
import { designCost, designRefusal, designSiteProblem, planDesign } from './planner';
import type { DesignAnchor } from './planner';
import type { TrackDesign } from './format';

const CENTRE = 24;
const MAX_STARTER_RATING = 1500;

function place(sim: Simulation, design: TrackDesign, anchor: DesignAnchor): number {
  const rideId = createCoaster(sim, design.rideType, anchor.x, anchor.y);
  for (const command of planDesign(design, rideId, anchor).commands) {
    sim.enqueue(command);
    sim.step();
  }
  return rideId;
}

function flatParkAnchor(design: TrackDesign, dir: number): DesignAnchor {
  const { tiles } = planDesign(design, 0, { x: 0, y: 0, level: GROUND, dir });
  const xs = tiles.map(([x]) => x);
  const ys = tiles.map(([, y]) => y);
  return {
    x: CENTRE - Math.floor((Math.min(...xs) + Math.max(...xs)) / 2),
    y: CENTRE - Math.floor((Math.min(...ys) + Math.max(...ys)) / 2),
    level: GROUND,
    dir,
  };
}

function rideState(sim: Simulation, rideId: number) {
  const slot = sim.world.rides.idToSlot[rideId]!;
  return {
    closed: sim.world.track.closed[rideId],
    entrance: sim.world.rides.cols.entrancePlaced[slot],
    exit: sim.world.rides.cols.exitPlaced[slot],
    state: sim.world.rides.cols.state[slot],
  };
}

function expectSuccessfulTest(sim: Simulation, rideId: number) {
  const { world } = sim;
  const slot = world.rides.idToSlot[rideId];
  expect(world.rides.cols.state[slot]).toBe(RideState.Testing);
  const train = findRideTrain(world, rideId);
  expect(train).toBeGreaterThanOrEqual(0);
  const vehicles = world.vehicles.cols;
  let lastPosition = 0;
  for (
    let tick = 0;
    tick <= TEST_TIMEOUT_TICKS && world.rides.cols.state[slot] === RideState.Testing;
    tick++
  ) {
    lastPosition = vehicles.trackPos[train];
    sim.step();
  }
  expect(world.feedback, `test ended near track distance ${lastPosition >> 8}`).toMatchObject({
    domain: FeedbackDomain.Ride,
    subject: rideId,
    code: RideResult.TestPassed,
  });
  const measurements = getRideTestMeasurements(world, rideId);
  expect(measurements).not.toBeNull();
  expect(measurements!.durationTicks).toBeGreaterThan(0);
  expect(measurements!.averageSpeed).toBeGreaterThan(0);
  expect(measurements!.maxSpeed).toBeGreaterThanOrEqual(measurements!.averageSpeed);
  expect(measurements!.rideLength).toBeGreaterThan(0);
  const { excitement, intensity, nausea } = getRideRatings(world, rideId);
  expect(excitement).toBeGreaterThan(0);
  expect(intensity).toBeGreaterThan(0);
  for (const rating of [excitement, intensity, nausea]) {
    expect(rating).toBeGreaterThanOrEqual(0);
    expect(rating).toBeLessThan(MAX_STARTER_RATING);
  }
  return { excitement, intensity, nausea };
}

function expectRunningTrainsToReturn(sim: Simulation, rideId: number) {
  const { world } = sim;
  const ride = world.rides.cols;
  const slot = world.rides.idToSlot[rideId];
  expect(ride.state[slot]).toBe(RideState.Open);
  const limit = maxTrainsForRide(world, rideId);
  const defaultCount = ride.mode[slot] === RideMode.ContinuousCircuitBlockSectioned ? limit : 1;
  const expectedCount = Math.min(ride.trainCount[slot] || defaultCount, limit);
  const trains = new Set<number>();
  const returned = new Set<number>();
  const vehicles = world.vehicles.cols;
  const deadline = 5 * 60 * TICK_RATE;
  for (let tick = 0; tick < deadline; tick++) {
    if (tick % TICK_RATE === 0 && ride.queueLength[slot] < ride.capacity[slot]) {
      queueGuests(sim, rideId, ride.capacity[slot] - ride.queueLength[slot]);
    }
    sim.step();
    if (ride.state[slot] !== RideState.Open) {
      throw new Error(`Ride stopped operating at tick ${tick} (feedback ${world.feedback.code})`);
    }
    const slots = rideTrainSlots(world, rideId);
    for (const train of slots) {
      const id = world.vehicles.slotToId[train];
      trains.add(id);
      if (
        vehicles.state[train] === VehicleState.Stalled ||
        vehicles.state[train] === VehicleState.Crashed
      ) {
        throw new Error(`Train ${id} stopped at track distance ${vehicles.trackPos[train] >> 8}`);
      }
      if (
        vehicles.state[train] === VehicleState.Unloading &&
        vehicles.completedCircuits[train] > 0
      ) {
        returned.add(id);
      }
    }
    if (returned.size === expectedCount && returned.size === trains.size) break;
  }
  expect(trains.size).toBe(expectedCount);
  expect(returned).toEqual(trains);
}

describe('built-in coaster designs', () => {
  it('ships a starter pack covering every coaster family the base game opens with', () => {
    expect(BUILTIN_DESIGNS.length).toBeGreaterThanOrEqual(8);
    const families = new Set(BUILTIN_DESIGNS.map((d) => d.rideType));
    for (const type of [
      RideType.WoodenCoaster,
      RideType.SteelLoopingCoaster,
      RideType.JuniorRollerCoaster,
      RideType.WildMouseCoaster,
    ]) {
      expect(families.has(type), RIDE_CATALOG[type].name).toBe(true);
    }
    expect(new Set(BUILTIN_DESIGNS.map((d) => d.name)).size).toBe(BUILTIN_DESIGNS.length);
  });

  it('offers at least two designs for each starter coaster and presets for six additional families', () => {
    for (const type of [
      RideType.WoodenCoaster,
      RideType.JuniorRollerCoaster,
      RideType.WildMouseCoaster,
    ])
      expect(
        BUILTIN_DESIGNS.filter((design) => design.rideType === type).length,
      ).toBeGreaterThanOrEqual(2);
    for (const type of [
      RideType.NightTalon,
      RideType.SkylineFlyer,
      RideType.QuarryRunner,
      RideType.Highstep,
      RideType.CanopySwing,
      RideType.AlpineSled,
    ])
      expect(
        BUILTIN_DESIGNS.some((design) => design.rideType === type),
        RIDE_CATALOG[type].name,
      ).toBe(true);
    expect(BUILTIN_DESIGNS.length).toBeGreaterThanOrEqual(18);
  });

  it('leads the catalog with eight full-size designs from distinct families', () => {
    expect(FLAGSHIP_DESIGNS).toHaveLength(8);
    expect(new Set(FLAGSHIP_DESIGNS.map((design) => design.rideType)).size).toBe(8);
    expect(BUILTIN_DESIGNS.slice(0, FLAGSHIP_DESIGNS.length)).toEqual(FLAGSHIP_DESIGNS);
    for (const design of FLAGSHIP_DESIGNS)
      expect(design.pieces.length, design.name).toBeGreaterThanOrEqual(40);
  });

  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    '%s builds as a complete circuit with an entrance, exit and test run facing any direction',
    (_name, design) => {
      expect(designRefusal(design)).toBeNull();
      for (const dir of [0, 1, 2, 3]) {
        const sim = flatOwnedSim();
        const rideId = place(sim, design, flatParkAnchor(design, dir));
        expect(rideState(sim, rideId), `dir ${dir}`).toEqual({
          closed: 1,
          entrance: 1,
          exit: 1,
          state: RideState.Testing,
        });
      }
    },
  );

  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    '%s completes its test run with ratings and returns every operating train to the station',
    (_name, design) => {
      for (const dir of [0, 1, 2, 3]) {
        const sim = flatOwnedSim();
        const rideId = place(sim, design, flatParkAnchor(design, dir));
        const measured = expectSuccessfulTest(sim, rideId);
        expect(BUILTIN_RATINGS[design.name], `dir ${dir}`).toEqual(measured);
        if (FLAGSHIP_DESIGNS.includes(design)) {
          const moderate =
            design.rideType === RideType.WildMouseCoaster ||
            design.rideType === RideType.QuarryRunner;
          expect(measured.excitement).toBeGreaterThanOrEqual(moderate ? 600 : 650);
          expect(measured.intensity).toBeLessThan(1000);
          expect(maxTrainsForRide(sim.world, rideId)).toBe(2);
        }

        const { world } = sim;
        const ride = world.rides.cols;
        const slot = world.rides.idToSlot[rideId];
        const [dx, dy] = rotateTile(0, -1, dir);
        sim.enqueue({
          type: 'placePath',
          x: ride.entranceX[slot] + dx,
          y: ride.entranceY[slot] + dy,
        });
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
        sim.step();
        expectRunningTrainsToReturn(sim, rideId);
      }
    },
  );

  it('quotes the price of the ride and its track', () => {
    for (const design of BUILTIN_DESIGNS) {
      const sim = flatOwnedSim();
      const before = sim.world.economy.cash;
      place(sim, design, flatParkAnchor(design, 0));
      expect(before - sim.world.economy.cash, design.name).toBe(designCost(design));
    }
  });
});

describe('prebuilt scenario coasters', () => {
  it.each(SCENARIOS.map((scenario) => [scenario.name, scenario] as const))(
    '%s can test and operate every prebuilt coaster',
    (_name, scenario) => {
      const sim = new Simulation({
        seed: scenario.seed,
        width: scenario.mapWidth,
        height: scenario.mapHeight,
      });
      const { world } = sim;
      prepareScenarioPark(world, scenario);
      const coasters = Array.from({ length: world.rides.count }, (_, slot) => slot).filter(
        (slot) => RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType].category === 'coaster',
      );
      expect(coasters).toHaveLength(
        scenario.prebuilt?.filter(
          ({ type }) => RIDE_CATALOG[PREBUILT_TYPES[type]].category === 'coaster',
        ).length ?? 0,
      );
      for (const slot of coasters) {
        const rideId = world.rides.slotToId[slot];
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'close' });
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
        sim.step();
        expectSuccessfulTest(sim, rideId);
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
        sim.step();
        expectRunningTrainsToReturn(sim, rideId);
      }
    },
  );
});

describe('design compatibility', () => {
  const looping = (rideType: RideType): TrackDesign => ({
    name: 'Loop Test',
    rideType,
    pieces: [
      { piece: 'station', mode: PieceMode.Normal },
      { piece: 'verticalLoopRight', mode: PieceMode.Normal },
    ],
  });

  it('accepts a design on a ride type that can build every piece', () => {
    expect(designRefusal(looping(RideType.SteelLoopingCoaster))).toBeNull();
  });

  it('refuses a ride type that has no track', () => {
    expect(
      designRefusal(looping(RideType.SteelLoopingCoaster), RideType.MerryGoRound),
    ).not.toBeNull();
  });

  it('names the first piece a ride type cannot build', () => {
    expect(designRefusal(looping(RideType.JuniorRollerCoaster))).toMatch(/loop/i);
    expect(designRefusal(looping(RideType.SteelLoopingCoaster), RideType.WoodenCoaster)).toMatch(
      /loop/i,
    );
  });
});

describe('checking a site before building', () => {
  const garden = () => BUILTIN_DESIGNS.find(({ name }) => name === 'Garden Loop')!;

  it('accepts a site on land the park owns', () => {
    const sim = flatOwnedSim();
    const plan = planDesign(garden(), 0, { x: CENTRE, y: CENTRE, level: GROUND, dir: 0 });
    expect(designSiteProblem(plan, sim.world.map)).toBeNull();
  });

  it('refuses a site that runs off the map', () => {
    const sim = flatOwnedSim();
    const plan = planDesign(garden(), 0, { x: 45, y: CENTRE, level: GROUND, dir: 0 });
    expect(designSiteProblem(plan, sim.world.map)).toMatch(/map/i);
  });

  it('refuses a site that crosses land the park does not own', () => {
    const sim = flatOwnedSim();
    sim.world.map.ownership.fill(0);
    const plan = planDesign(garden(), 0, { x: CENTRE, y: CENTRE, level: GROUND, dir: 0 });
    expect(designSiteProblem(plan, sim.world.map)).toMatch(/own/i);
  });
});
