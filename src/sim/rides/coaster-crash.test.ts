import { describe, expect, it } from 'vitest';
import { createSnapshot } from '../../worker/snapshot';
import { writeCarPoses } from '../../worker/car-poses';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { World } from '../core/world';
import { OWNED, Surface } from '../map/tile-map';
import { PieceMode } from '../track/track-types';
import {
  VehicleSegmentFlag,
  VehicleTrackRegistry,
  createVehicleTrack,
  stepVehicles,
} from '../vehicles/vehicle-system';
import { VehicleKind } from '../vehicles/vehicle-kind';
import { VehicleState, spawnTrain } from '../vehicles/vehicle-store';
import {
  COLLISION_SPEED_Q8,
  CREST_CRASH_SPEED_Q8,
  DROP_CRASH_SPEED_Q8,
  kmhToSpeedQ8,
} from '../vehicles/speed-units';
import { RideMode } from './ride-modes';
import { RideResult } from './ride-results';
import { RideState } from './ride-store';
import { RideType } from './ride-types';
import {
  STATION_X,
  STATION_Y,
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  queueGuests,
  run,
} from './coaster-fixtures';

const LAUNCH_RAMP: ReadonlyArray<readonly [string, PieceMode]> = [
  ['station', PieceMode.Normal],
  ['station', PieceMode.Normal],
  ['flat', PieceMode.Launch],
  ['flat', PieceMode.Launch],
  ['flat', PieceMode.Launch],
  ['flatToUp25', PieceMode.Normal],
  ['up25', PieceMode.Normal],
];

describe('coaster open-end ballistic fly-off and crash aftermath', () => {
  it('flies off ballistically on an open-end test launch and explodes with news and RideState.Broken', () => {
    const sim = flatOwnedSim(11);
    const rideId = createCoaster(sim, RideType.SteelLoopingCoaster);
    sim.enqueue({ type: 'setRideMode', rideId, mode: RideMode.Shuttle });
    sim.step();
    buildCircuit(sim, rideId, LAUNCH_RAMP);

    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    sim.step();
    const slot = sim.world.rides.idToSlot[rideId];
    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Testing);

    let sawFlying = false;
    let flyingTicks = 0;
    let maxAirZ = 0;
    let sawCarPoseInFlight = false;
    let sawExplosionEvent = false;

    const snap = createSnapshot({ guests: 8, staff: 0, vehicles: 16, litter: 0 });
    for (let tick = 0; tick < 800; tick++) {
      sim.step();
      if (
        sim.world.vehicles.count > 0 &&
        sim.world.vehicles.cols.state[0] === VehicleState.FlyingOff
      ) {
        sawFlying = true;
        flyingTicks++;
        maxAirZ = Math.max(maxAirZ, sim.world.vehicles.cols.z[0]);
        writeCarPoses(sim.world, snap.cars);
        if (snap.cars.count > 0 && snap.cars.data[0] === sim.world.vehicles.cols.x[0]) {
          sawCarPoseInFlight = true;
        }
      }
      if (sim.world.visualEvents.recent(sim.world.tick).some((e) => e.kind === 'explosion')) {
        sawExplosionEvent = true;
      }
      if (sim.world.rides.cols.state[slot] === RideState.Broken) break;
    }

    expect(sawFlying).toBe(true);
    expect(flyingTicks).toBeGreaterThanOrEqual(10);
    expect(maxAirZ).toBeGreaterThan(sim.world.map.heights[0]! * Z_STEP);
    expect(sawCarPoseInFlight).toBe(true);
    expect(sawExplosionEvent).toBe(true);
    expect(sim.world.audioEvents.some((e) => e.type === 'explosion')).toBe(true);
    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Broken);
    expect(sim.world.vehicles.count).toBe(0);
    expect(
      sim.world.economy.parkNews.some((item) =>
        item.text.includes('A train on Steel Looping Coaster 1 has crashed!'),
      ),
    ).toBe(true);
  });

  it('allows opening an untested open-ended shuttle launch ramp, kills riders, drops rating, and emits water geyser over a lake', () => {
    const sim = flatOwnedSim(12);
    // Dig a lake right beyond the launch ramp landing zone
    for (let y = STATION_Y - 3; y <= STATION_Y + 3; y++) {
      for (let x = STATION_X + 7; x <= STATION_X + 16; x++) {
        const tile = sim.world.map.index(x, y);
        sim.world.map.heights[tile] = 1;
        sim.world.map.waterLevel[tile] = 3;
        sim.world.map.surface[tile] = Surface.Water;
      }
    }

    const rideId = createCoaster(sim, RideType.SteelLoopingCoaster);
    sim.enqueue({ type: 'setRideMode', rideId, mode: RideMode.Shuttle });
    sim.step();
    buildCircuit(sim, rideId, LAUNCH_RAMP);
    connectStation(sim, rideId);

    // Open directly without passing a test (since a launch ramp crashes!)
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    sim.step();
    expect(sim.world.feedback.code).toBe(RideResult.Ok);
    const slot = sim.world.rides.idToSlot[rideId];
    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Open);

    // Spawn 10 guests in queue + 1 bystander near the landing zone
    queueGuests(sim, rideId, 10);
    const bystander = sim.world.guests.spawn();
    sim.world.guests.cols.x[bystander] = (STATION_X + 8) * TILE_UNITS + 128;
    sim.world.guests.cols.y[bystander] = (STATION_Y + 4) * TILE_UNITS + 128;
    sim.world.guests.cols.z[bystander] = sim.world.map.heightAt(
      sim.world.guests.cols.x[bystander],
      sim.world.guests.cols.y[bystander],
    );
    sim.world.guests.cols.happiness[bystander] = 220;
    sim.world.guests.cols.happinessTarget[bystander] = 220;

    let sawExplosion = false;
    let sawSplash = false;
    for (let tick = 0; tick < 1200; tick++) {
      sim.step();
      for (const ev of sim.world.visualEvents.recent(sim.world.tick)) {
        if (ev.kind === 'explosion') sawExplosion = true;
        if (ev.kind === 'splash') sawSplash = true;
      }
      if (sim.world.rides.cols.state[slot] === RideState.Broken) break;
    }

    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Broken);
    expect(sawExplosion).toBe(true);
    expect(sawSplash).toBe(true);
    expect(sim.world.economy.inputs.fatalRideCrashes).toBe(1);
    expect(sim.world.economy.inputs.fatalRideCrashPenalty).toBe(200);
    expect(
      sim.world.economy.parkNews.some((item) =>
        /guests? ha(?:ve|s) died in an accident on Steel Looping Coaster 1!/.test(item.text),
      ),
    ).toBe(true);
    // Riders aboard were despawned (only bystander remains)
    expect(sim.world.guests.count).toBe(1);
    // Bystander near crash was startled
    expect(sim.world.guests.cols.happiness[0]).toBeLessThan(150);
  });

  it('reverses safely when reaching an open shuttle end at <= 25 km/h', () => {
    const sim = flatOwnedSim(13);
    const rideId = createCoaster(sim, RideType.SteelLoopingCoaster);
    sim.enqueue({ type: 'setRideMode', rideId, mode: RideMode.Shuttle });
    sim.step();
    buildCircuit(sim, rideId, [
      ['station', PieceMode.Normal],
      ['flat', PieceMode.Normal],
      ['flat', PieceMode.Normal],
      ['flat', PieceMode.Normal],
    ]);

    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    sim.step();
    const v = sim.world.vehicles.cols;
    // Set gentle speed well below 25 km/h
    v.speed[0] = kmhToSpeedQ8(15);
    run(sim, 300);
    // Should bounce gently without flying off or exploding
    expect(sim.world.visualEvents.recent(sim.world.tick).some((e) => e.kind === 'explosion')).toBe(
      false,
    );
    expect(sim.world.rides.cols.state[sim.world.rides.idToSlot[rideId]]).not.toBe(RideState.Broken);
  });

  it('emits explosion visual and audio events for crest, drop, bobsled derail, and train collision crashes', () => {
    // 1. Crest crash (>50 km/h)
    {
      const world = new World({ seed: 1, width: 16, height: 16 });
      world.map.ownership.fill(OWNED);
      const track = createVehicleTrack({
        rideId: 0,
        points: new Int32Array([256, 256, 128, 512, 256, 128, 768, 256, 128]),
        segmentFlags: new Uint16Array([0, VehicleSegmentFlag.Crest]),
      });
      const registry = new VehicleTrackRegistry([track]);
      const train = spawnTrain(world, {
        rideId: 0,
        state: VehicleState.Running,
        speed: CREST_CRASH_SPEED_Q8 + 800,
      });
      for (let i = 0; i < 40 && world.vehicles.cols.state[train] !== VehicleState.Crashed; i++) {
        world.tick++;
        stepVehicles(world, registry);
      }
      expect(world.vehicles.cols.state[train]).toBe(VehicleState.Crashed);
      expect(world.visualEvents.recent(world.tick).some((e) => e.kind === 'explosion')).toBe(true);
      expect(world.audioEvents.some((e) => e.type === 'explosion')).toBe(true);
    }

    // 2. Drop crash (>64 km/h)
    {
      const world = new World({ seed: 2, width: 16, height: 16 });
      world.map.ownership.fill(OWNED);
      const track = createVehicleTrack({
        rideId: 0,
        points: new Int32Array([256, 256, 128, 512, 256, 128, 768, 256, 64]),
        segmentFlags: new Uint16Array([0, VehicleSegmentFlag.DropStart]),
      });
      const registry = new VehicleTrackRegistry([track]);
      const train = spawnTrain(world, {
        rideId: 0,
        state: VehicleState.Running,
        speed: DROP_CRASH_SPEED_Q8 + 800,
      });
      for (let i = 0; i < 40 && world.vehicles.cols.state[train] !== VehicleState.Crashed; i++) {
        world.tick++;
        stepVehicles(world, registry);
      }
      expect(world.vehicles.cols.state[train]).toBe(VehicleState.Crashed);
      expect(world.visualEvents.recent(world.tick).some((e) => e.kind === 'explosion')).toBe(true);
    }

    // 3. Bobsled derail
    {
      const world = new World({ seed: 3, width: 16, height: 16 });
      world.map.ownership.fill(OWNED);
      const track = createVehicleTrack({
        rideId: 0,
        points: new Int32Array([256, 256, 128, 512, 256, 128, 768, 256, 128]),
        segmentFlags: new Uint16Array([0, 0]),
        lateralCurvatureQ8: new Int16Array([120, 120]),
        vehicle: VehicleKind.Bobsled,
      });
      const registry = new VehicleTrackRegistry([track]);
      const train = spawnTrain(world, {
        rideId: 0,
        state: VehicleState.Running,
        speed: kmhToSpeedQ8(70),
      });
      world.tick++;
      stepVehicles(world, registry);
      expect(world.vehicles.cols.state[train]).toBe(VehicleState.Crashed);
      expect(world.visualEvents.recent(world.tick).some((e) => e.kind === 'explosion')).toBe(true);
    }

    // 4. Train collision
    {
      const world = new World({ seed: 4, width: 16, height: 16 });
      world.map.ownership.fill(OWNED);
      const track = createVehicleTrack({
        rideId: 0,
        points: new Int32Array([256, 256, 128, 1024, 256, 128]),
        segmentFlags: new Uint16Array([0]),
      });
      const registry = new VehicleTrackRegistry([track]);
      const a = spawnTrain(world, {
        rideId: 0,
        state: VehicleState.Running,
        trackPos: 100,
        speed: COLLISION_SPEED_Q8,
      });
      const b = spawnTrain(world, {
        rideId: 0,
        state: VehicleState.Running,
        trackPos: 105,
        speed: 0,
      });
      world.tick++;
      stepVehicles(world, registry);
      expect(world.vehicles.cols.state[a]).toBe(VehicleState.Crashed);
      expect(world.vehicles.cols.state[b]).toBe(VehicleState.Crashed);
      expect(world.visualEvents.recent(world.tick).some((e) => e.kind === 'explosion')).toBe(true);
    }
  });
});
