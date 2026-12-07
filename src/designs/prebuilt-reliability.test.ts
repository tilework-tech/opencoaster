import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { TICK_RATE } from '../sim/core/constants';
import { FeedbackDomain } from '../sim/core/feedback';
import type { World } from '../sim/core/world';
import { boardingFront } from '../sim/map/tile-map';
import { overlappingRideNames } from '../sim/map/occupancy';
import { DIR_DX, DIR_DY } from '../sim/pathfinding/directions';
import { TEST_TIMEOUT_TICKS } from '../sim/rides/coaster-system';
import { createCoaster, flatOwnedSim, GROUND, queueGuests } from '../sim/rides/coaster-fixtures';
import { RideMode } from '../sim/rides/ride-modes';
import { getRideRatings, isShopCategory } from '../sim/rides/ride-operations';
import { RideResult } from '../sim/rides/ride-results';
import { RideState } from '../sim/rides/ride-store';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { stallFrontProblem } from '../sim/rides/stall-front';
import { SCENARIOS } from '../sim/scenario/catalog';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { circuitStatus, rotateTile } from '../sim/track/construction';
import { PieceMode, TrackResult } from '../sim/track/track-types';
import { maxCarsForRide, maxTrainsForRide, rideTrainSlots } from '../sim/vehicles/ride-trains';
import { VehicleState } from '../sim/vehicles/vehicle-store';
import { extractMapData } from '../worker/map-data';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { buildAllPovTracksFromSnapshot, samplePovSpline } from '../render/coaster-pov-camera';
import { buildAllTracksMesh } from '../render/coaster-pov-mesh';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from './builtin';
import { placeBuiltInDesign } from './design-fixtures';
import { designRefusal, planDesign } from './planner';

const MAX_SAFE_INTENSITY = 980;
const DEADLOCK_ZERO_SPEED_TICKS = 1600;

/** BFS over ordinary walkable park paths starting at the park entrance (never crosses queue tiles). */
function reachableWalkwaysFromEntrance(world: World): Set<number> {
  const map = world.map;
  const visited = new Set<number>();
  const sx = world.park.entranceX;
  const sy = world.park.entranceY;
  if (sx < 0 || sy < 0 || !map.inBounds(sx, sy)) return visited;
  const startIdx = map.index(sx, sy);
  const startElem = map.pathElement(startIdx, -1);
  if (startElem < 0) return visited;
  const queue: Array<{ tile: number; elem: number }> = [{ tile: startIdx, elem: startElem }];
  const seenElem = new Set<number>([startElem]);
  visited.add(startIdx);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (let d = 0; d < 4; d++) {
      const nextElem = map.adjoiningPath(cur.tile, cur.elem, d);
      if (nextElem < 0) continue;
      if (map.wallAcrossEdge(cur.tile, d, map.pathEdgeHeight(cur.elem, d))) continue;
      const nt = map.neighbor(cur.tile, d);
      if (nt < 0 || seenElem.has(nextElem) || map.isQueue(nt)) continue;
      seenElem.add(nextElem);
      visited.add(nt);
      queue.push({ tile: nt, elem: nextElem });
    }
  }
  return visited;
}

function connectDesignEntranceAndExit(sim: Simulation, rideId: number, dir = 0): void {
  const ride = sim.world.rides.cols;
  const slot = sim.world.rides.idToSlot[rideId];
  const [dx, dy] = rotateTile(0, -1, dir);
  const [edx, edy] = rotateTile(0, 1, dir);
  sim.enqueue({ type: 'placePath', x: ride.entranceX[slot] + dx, y: ride.entranceY[slot] + dy });
  sim.enqueue({ type: 'placePath', x: ride.exitX[slot] + edx, y: ride.exitY[slot] + edy });
  sim.step();
}

function runTestToPass(sim: Simulation, rideId: number, label: string): void {
  const slot = sim.world.rides.idToSlot[rideId];
  expect(sim.world.rides.cols.state[slot], `${label}: testing started`).toBe(RideState.Testing);
  for (
    let tick = 0;
    tick <= TEST_TIMEOUT_TICKS && sim.world.rides.cols.state[slot] === RideState.Testing;
    tick++
  ) {
    sim.step();
  }
  expect(sim.world.feedback, `${label}: physics test passed`).toMatchObject({
    domain: FeedbackDomain.Ride,
    subject: rideId,
    code: RideResult.TestPassed,
  });
}

function expectMultiTrainCircuits(
  sim: Simulation,
  rideId: number,
  expectedMinTrains: number,
  targetCircuits: number,
  label: string,
  maxMinutes = 10,
): void {
  const { world } = sim;
  const ride = world.rides.cols;
  const slot = world.rides.idToSlot[rideId];
  const v = world.vehicles.cols;
  expect(ride.state[slot], `${label}: ride open`).toBe(RideState.Open);

  ride.reliability[slot] = 100;
  ride.reliabilityRaw[slot] = 25_600;

  const circuitCounts = new Map<number, number>();
  const lastState = new Map<number, VehicleState>();
  const zeroSpeedTicks = new Map<number, number>();
  const deadline = maxMinutes * 60 * TICK_RATE;

  for (let tick = 0; tick < deadline; tick++) {
    ride.breakdownCounter[slot] = 0;
    if (tick % TICK_RATE === 0 && ride.queueLength[slot] < ride.capacity[slot]) {
      queueGuests(sim, rideId, ride.capacity[slot] - ride.queueLength[slot]);
    }
    sim.step();
    expect(ride.state[slot], `${label}: stayed open at tick ${tick}`).toBe(RideState.Open);

    const slots = rideTrainSlots(world, rideId);
    for (const train of slots) {
      const id = world.vehicles.slotToId[train];
      if (!circuitCounts.has(id)) circuitCounts.set(id, 0);
      const st = v.state[train];
      expect(st, `${label}: train ${id} not stalled`).not.toBe(VehicleState.Stalled);
      expect(st, `${label}: train ${id} not crashed`).not.toBe(VehicleState.Crashed);

      if (st === VehicleState.Running && v.speed[train] === 0) {
        zeroSpeedTicks.set(id, (zeroSpeedTicks.get(id) ?? 0) + 1);
      } else {
        zeroSpeedTicks.set(id, 0);
      }
      if (st === VehicleState.Unloading && lastState.get(id) !== VehicleState.Unloading) {
        circuitCounts.set(id, (circuitCounts.get(id) ?? 0) + 1);
      }
      lastState.set(id, st);
    }

    if (
      slots.length > 0 &&
      slots.every(
        (t) => (zeroSpeedTicks.get(world.vehicles.slotToId[t]) ?? 0) > DEADLOCK_ZERO_SPEED_TICKS,
      )
    ) {
      throw new Error(
        `${label}: all ${slots.length} trains deadlocked at speed 0 for >${DEADLOCK_ZERO_SPEED_TICKS} ticks`,
      );
    }

    if (
      circuitCounts.size >= expectedMinTrains &&
      [...circuitCounts.values()].every((c) => c >= targetCircuits)
    ) {
      return;
    }
  }

  throw new Error(
    `${label}: timed out waiting for ${expectedMinTrains} trains x ${targetCircuits} circuits (got [${[...circuitCounts.values()].join(',')}])`,
  );
}

function expectValidPovSpline(world: World, rideId: number, label: string): void {
  const map = extractMapData(world.map);
  const snapshot = createSnapshot({
    guests: 32,
    staff: 8,
    vehicles: 32,
    litter: 16,
    mapTiles: map.width * map.height,
  });
  writeSnapshot(world, snapshot);
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  const spline = splines.get(rideId);
  expect(spline, `${label}: POV spline exists`).toBeDefined();
  expect(spline!.totalLength, `${label}: POV spline positive length`).toBeGreaterThan(0);

  const mesh = buildAllTracksMesh(splines, map);
  expect(mesh.vertexCount, `${label}: POV track mesh has vertices`).toBeGreaterThan(0);
  let nonFiniteIndex = -1;
  for (let i = 0; i < mesh.vertices.length; i++) {
    if (!Number.isFinite(mesh.vertices[i]!)) {
      nonFiniteIndex = i;
      break;
    }
  }
  expect(nonFiniteIndex, `${label}: finite mesh vertex`).toBe(-1);
  for (let s = 0; s <= 24; s++) {
    const frame = samplePovSpline(spline!, (spline!.totalLength * s) / 24, { speedKmh: 45 });
    for (const val of [
      frame.eye.x,
      frame.eye.y,
      frame.eye.z,
      frame.forward.x,
      frame.forward.y,
      frame.forward.z,
      frame.up.x,
      frame.up.y,
      frame.up.z,
      frame.right.x,
      frame.right.y,
      frame.right.z,
      frame.pitchDeg,
      frame.rollDeg,
    ]) {
      expect(Number.isFinite(val), `${label}: finite POV frame at sample ${s}`).toBe(true);
    }
  }
}

describe('built-in track design reliability audit (all 22 designs)', () => {
  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    '%s places cleanly, passes physics tests, completes >=2 multi-train circuits across modes, and builds valid 3D POV',
    (name, design) => {
      expect(designRefusal(design), name).toBeNull();
      const def = RIDE_CATALOG[design.rideType];

      // 1. Place via explicit commands and verify zero command errors & zero overlaps
      const sim = flatOwnedSim();
      const base = planDesign(design, 0, { x: 0, y: 0, level: GROUND, dir: 0 });
      const xs = base.tiles.map(([x]) => x);
      const ys = base.tiles.map(([, y]) => y);
      const ax = Math.ceil((sim.world.map.width - Math.min(...xs) - Math.max(...xs)) / 2);
      const ay = Math.ceil((sim.world.map.height - Math.min(...ys) - Math.max(...ys)) / 2);
      const rideId = createCoaster(sim, design.rideType, ax, ay);
      const plan = planDesign(design, rideId, { x: ax, y: ay, level: GROUND, dir: 0 });
      for (const cmd of plan.commands) {
        sim.enqueue(cmd);
        sim.step();
        if (cmd.type === 'placeTrack') {
          expect(sim.world.feedback.code, `${name}: placeTrack ok`).toBe(TrackResult.Ok);
        } else if (sim.world.feedback.domain === FeedbackDomain.Ride) {
          expect(sim.world.feedback.code, `${name}: ${cmd.type} ok`).toBe(RideResult.Ok);
        }
      }

      const slot = sim.world.rides.idToSlot[rideId];
      expect(circuitStatus(sim.world, rideId).complete, `${name}: complete circuit`).toBe(true);
      expect(sim.world.track.count[rideId], `${name}: exact piece count`).toBe(
        design.pieces.length,
      );
      expect(sim.world.rides.cols.entrancePlaced[slot], `${name}: entrance placed`).toBe(1);
      expect(sim.world.rides.cols.exitPlaced[slot], `${name}: exit placed`).toBe(1);
      expect(overlappingRideNames(sim.world), `${name}: zero overlaps`).toEqual([]);

      // 2. Default physics test + ratings + 3D POV geometry
      runTestToPass(sim, rideId, `${name} default`);
      const ratings = getRideRatings(sim.world, rideId);
      expect(ratings, `${name}: matches BUILTIN_RATINGS`).toEqual(BUILTIN_RATINGS[name]);
      expect(ratings.intensity, `${name}: safe intensity`).toBeLessThan(MAX_SAFE_INTENSITY);
      expectValidPovSpline(sim.world, rideId, name);

      // 3. Connect exterior queue & exit paths and verify >=2 circuits in default mode
      connectDesignEntranceAndExit(sim, rideId, 0);
      expect(sim.world.rides.cols.queueConnected[slot], `${name}: queue connected`).toBe(1);
      const defaultMode = sim.world.rides.cols.mode[slot];
      const supportsCont = def.modes.some((m) => m.mode === RideMode.ContinuousCircuit);
      const supportsBlock = def.modes.some(
        (m) => m.mode === RideMode.ContinuousCircuitBlockSectioned,
      );
      const hasBlock = design.pieces.some((p) => p.mode === PieceMode.BlockBrake);
      const runMultiCont =
        supportsCont &&
        design.rideMode === undefined &&
        design.rideType !== RideType.GoKarts &&
        design.rideType !== RideType.PocketPutt;

      // In default mode, run maxTrainsForRide if block-sectioned, or 2 trains if ContinuousCircuit
      if (defaultMode === RideMode.ContinuousCircuit && runMultiCont) {
        const maxT = maxTrainsForRide(sim.world, rideId);
        const target = Math.min(2, maxT);
        if (target > 1) {
          sim.enqueue({
            type: 'setRideTrains',
            rideId,
            trains: target,
            cars: maxCarsForRide(sim.world, rideId),
          });
          sim.step();
        }
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
        sim.step();
        expectMultiTrainCircuits(sim, rideId, target, 2, `${name} ContinuousCircuit(${target}t)`);
      } else {
        const defaultTrains =
          defaultMode === RideMode.ContinuousCircuitBlockSectioned
            ? maxTrainsForRide(sim.world, rideId)
            : 1;
        sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
        sim.step();
        expectMultiTrainCircuits(
          sim,
          rideId,
          defaultTrains,
          2,
          `${name} default(mode=${defaultMode}, ${defaultTrains}t)`,
        );
      }

      // 4. If default was BlockSectioned, also verify ContinuousCircuit test + 2-train circuits
      //    (guarantees block brakes never deadlock trains on level track)
      if (runMultiCont && defaultMode !== RideMode.ContinuousCircuit) {
        const simC = flatOwnedSim();
        const rIdC = placeBuiltInDesign(simC, design, 0);
        // Abort initial auto-test immediately and test directly in ContinuousCircuit mode
        simC.enqueue({ type: 'setRideStatus', rideId: rIdC, status: 'close' });
        simC.step();
        connectDesignEntranceAndExit(simC, rIdC, 0);
        simC.enqueue({ type: 'setRideMode', rideId: rIdC, mode: RideMode.ContinuousCircuit });
        simC.enqueue({ type: 'setRideStatus', rideId: rIdC, status: 'test' });
        simC.step();
        runTestToPass(simC, rIdC, `${name} ContinuousCircuit`);
        const maxT = maxTrainsForRide(simC.world, rIdC);
        const target = Math.min(2, maxT);
        if (target > 1) {
          simC.enqueue({
            type: 'setRideTrains',
            rideId: rIdC,
            trains: target,
            cars: maxCarsForRide(simC.world, rIdC),
          });
          simC.step();
        }
        simC.enqueue({ type: 'setRideStatus', rideId: rIdC, status: 'open' });
        simC.step();
        expectMultiTrainCircuits(simC, rIdC, target, 2, `${name} ContinuousCircuit(${target}t)`);
      }

      // 5. If design has block brakes and default wasn't BlockSectioned, verify BlockSectioned too
      if (supportsBlock && hasBlock && defaultMode !== RideMode.ContinuousCircuitBlockSectioned) {
        const simB = flatOwnedSim();
        const rIdB = placeBuiltInDesign(simB, design, 0);
        simB.enqueue({ type: 'setRideStatus', rideId: rIdB, status: 'close' });
        simB.step();
        connectDesignEntranceAndExit(simB, rIdB, 0);
        simB.enqueue({
          type: 'setRideMode',
          rideId: rIdB,
          mode: RideMode.ContinuousCircuitBlockSectioned,
        });
        simB.enqueue({ type: 'setRideStatus', rideId: rIdB, status: 'test' });
        simB.step();
        runTestToPass(simB, rIdB, `${name} BlockSectioned`);
        const maxB = maxTrainsForRide(simB.world, rIdB);
        simB.enqueue({ type: 'setRideStatus', rideId: rIdB, status: 'open' });
        simB.step();
        expectMultiTrainCircuits(simB, rIdB, maxB, 2, `${name} BlockSectioned(${maxB}t)`);
      }
    },
    30_000,
  );
});

describe('all 27 scenarios prebuilt reliability and catalog integrity audit', () => {
  const allRideIds = Object.values(RIDE_CATALOG).map((r) => r.id);

  it.each(SCENARIOS.map((s) => [s.id, s] as const))(
    '%s has complete ride catalog accounting, zero overlaps, unbroken walkways, and reliable prebuilt rides',
    (id, scenario) => {
      // 1. Every ride ID is accounted for in exactly one of available / researchable / forbidden
      const avail = new Set(scenario.availableItemIds);
      const inv = new Set(scenario.inventions.map((i) => i.itemId));
      const forb = new Set(scenario.restrictions?.forbiddenRideTypeIds ?? []);
      for (const rideTypeId of allRideIds) {
        const count =
          (avail.has(rideTypeId) ? 1 : 0) +
          (inv.has(rideTypeId) ? 1 : 0) +
          (forb.has(rideTypeId) ? 1 : 0);
        expect(count, `${id}: rideType ${rideTypeId} accounted for exactly once`).toBe(1);
      }

      // 2. Prepare scenario park and verify zero overlaps & 100% prebuilt ride placement
      const sim = new Simulation({
        seed: scenario.seed,
        width: scenario.mapWidth,
        height: scenario.mapHeight,
      });
      const { world } = sim;
      prepareScenarioPark(world, scenario);
      sim.step();

      const expectedRides =
        (scenario.prebuilt?.length ?? 0) + (scenario.prebuiltTracks?.length ?? 0);
      expect(world.rides.count, `${id}: all prebuilt rides placed`).toBe(expectedRides);
      expect(overlappingRideNames(world), `${id}: zero construction overlaps`).toEqual([]);
      expect(world.queues.orphanTiles, `${id}: zero orphan queue tiles`).toBe(0);

      // 3. Strict walkable-path BFS: every owned walkway tile is reachable from the park entrance
      const reachable = reachableWalkwaysFromEntrance(world);
      for (let y = 0; y < world.map.height; y++) {
        for (let x = 0; x < world.map.width; x++) {
          const idx = world.map.index(x, y);
          const pe = world.map.pathElement(idx, -1);
          if (pe >= 0 && !world.map.isQueue(idx) && (world.map.ownership[idx] & 1) !== 0) {
            expect(reachable.has(idx), `${id}: walkway (${x},${y}) reachable from entrance`).toBe(
              true,
            );
          }
        }
      }

      // 4. Verify every prebuilt ride's state, entrance/exit/queue/exit-path connectivity, ratings & circuits
      const r = world.rides.cols;
      for (let slot = 0; slot < world.rides.count; slot++) {
        const rideId = world.rides.slotToId[slot];
        const def = RIDE_CATALOG[r.typeId[slot] as RideType];
        expect(r.state[slot], `${id}: ${def.name} open`).toBe(RideState.Open);

        if (isShopCategory(def.category)) {
          expect(stallFrontProblem(world, rideId), `${id}: ${def.name} stall front ok`).toBe(
            RideResult.Ok,
          );
          const fx = r.rideX[slot] + DIR_DX[r.dir[slot]];
          const fy = r.rideY[slot] + DIR_DY[r.dir[slot]];
          expect(
            reachable.has(world.map.index(fx, fy)),
            `${id}: ${def.name} front (${fx},${fy}) reachable`,
          ).toBe(true);
        } else {
          expect(r.entrancePlaced[slot], `${id}: ${def.name} entrance`).toBe(1);
          expect(r.exitPlaced[slot], `${id}: ${def.name} exit`).toBe(1);
          expect(r.queueConnected[slot], `${id}: ${def.name} queue connected`).toBe(1);
          expect(
            reachable.has(world.queues.joinTile[slot]),
            `${id}: ${def.name} queue joins reachable walkway`,
          ).toBe(true);

          const ex = r.exitX[slot];
          const ey = r.exitY[slot];
          const exitTile = world.map.index(ex, ey);
          const exitElem = world.map.pathElement(exitTile, -1);
          expect(exitElem, `${id}: ${def.name} exit path element`).toBeGreaterThanOrEqual(0);
          const front = boardingFront(world.map, exitElem);
          let exitReachable = false;
          if (front >= 0) {
            const adj = world.map.adjoiningPath(exitTile, exitElem, front);
            const nt = world.map.neighbor(exitTile, front);
            exitReachable = adj >= 0 && nt >= 0 && reachable.has(nt);
          } else {
            for (let d = 0; d < 4; d++) {
              const adj = world.map.adjoiningPath(exitTile, exitElem, d);
              const nt = world.map.neighbor(exitTile, d);
              if (adj >= 0 && nt >= 0 && reachable.has(nt)) exitReachable = true;
            }
          }
          expect(exitReachable, `${id}: ${def.name} exit connects to park network`).toBe(true);

          if (def.usesTrack) {
            expect(r.tested[slot], `${id}: ${def.name} tested`).toBe(1);
            const ratings = getRideRatings(world, rideId);
            expect(ratings.excitement, `${id}: ${def.name} excitement`).toBeGreaterThanOrEqual(100);
            expect(ratings.intensity, `${id}: ${def.name} safe intensity`).toBeLessThan(
              MAX_SAFE_INTENSITY,
            );
            expectValidPovSpline(world, rideId, `${id}/${def.name}`);

            // Complete >=2 circuits on a clean clone (default + multi-train where supported)
            const simRun = new Simulation({
              seed: scenario.seed,
              width: scenario.mapWidth,
              height: scenario.mapHeight,
            });
            prepareScenarioPark(simRun.world, scenario);
            expectMultiTrainCircuits(simRun, rideId, 1, 2, `${id}/${def.name} default`);

            const maxT = maxTrainsForRide(simRun.world, rideId);
            if (maxT > 1 && def.id !== RideType.HarborBoatHire) {
              const simMulti = new Simulation({
                seed: scenario.seed,
                width: scenario.mapWidth,
                height: scenario.mapHeight,
              });
              prepareScenarioPark(simMulti.world, scenario);
              const target = Math.min(2, maxT);
              simMulti.enqueue({ type: 'setRideStatus', rideId, status: 'close' });
              simMulti.step();
              simMulti.enqueue({
                type: 'setRideTrains',
                rideId,
                trains: target,
                cars: maxCarsForRide(simMulti.world, rideId),
              });
              simMulti.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
              simMulti.step();
              expectMultiTrainCircuits(
                simMulti,
                rideId,
                target,
                2,
                `${id}/${def.name} multi(${target}t)`,
              );
            }
          }
        }
      }
    },
    30_000,
  );

  it.each(['emerald-lakefront', 'everbloom-manor', 'sunspire-dunes'] as const)(
    '%s boards and serves real guests on every prebuilt attraction during live simulation',
    (id) => {
      const scenario = SCENARIOS.find((s) => s.id === id)!;
      const sim = new Simulation({
        seed: scenario.seed,
        width: scenario.mapWidth,
        height: scenario.mapHeight,
      });
      prepareScenarioPark(sim.world, scenario);
      const r = sim.world.rides.cols;

      for (let t = 0; t < 10 * 60 * TICK_RATE; t++) {
        for (let s = 0; s < sim.world.rides.count; s++) r.breakdownCounter[s] = 0;
        sim.step();
      }

      expect(sim.world.guests.count, `${id}: guests entered park`).toBeGreaterThan(50);
      for (let slot = 0; slot < sim.world.rides.count; slot++) {
        const rideId = sim.world.rides.slotToId[slot];
        const def = RIDE_CATALOG[r.typeId[slot] as RideType];
        if (isShopCategory(def.category)) continue;
        expect(
          r.guestsServed[slot] + r.boarded[slot],
          `${id}: ${def.name} boarded real guests`,
        ).toBeGreaterThan(0);
        if (def.usesTrack) {
          for (const tr of rideTrainSlots(sim.world, rideId)) {
            expect(sim.world.vehicles.cols.state[tr]).not.toBe(VehicleState.Stalled);
            expect(sim.world.vehicles.cols.state[tr]).not.toBe(VehicleState.Crashed);
          }
        }
      }
    },
    30_000,
  );
});
