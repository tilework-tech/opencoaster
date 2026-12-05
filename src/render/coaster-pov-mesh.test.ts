import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { OWNED, PathFlag } from '../sim/map/tile-map';
import { RideType } from '../sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { planDesign } from '../designs/planner';
import { extractMapData } from '../worker/map-data';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import {
  buildAllPovTracksFromSnapshot,
  findRideLeadCars,
  samplePovSpline,
} from './coaster-pov-camera';
import { POV_NEAR_PLANE } from './coaster-pov';
import {
  buildAllTracksMesh,
  buildDynamicCarsAndCockpitMesh,
  buildTerrainAndPathsMesh,
  buildWaterMesh,
  collectPovLights,
  LIT_VERTEX_STRIDE,
} from './coaster-pov-mesh';

describe('coaster-pov-mesh', () => {
  it('builds valid non-NaN 3D terrain, water, steel & wood coaster tracks, cars, cockpit, and lamp lights', () => {
    const sim = new Simulation({ seed: 11, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const { world } = sim;
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 10_000_000;
    world.research.unlocked.add(RideType.IronVortex);
    world.research.unlocked.add(RideType.WoodenCoaster);

    // Pond tiles
    for (let y = 5; y < 9; y++) {
      for (let x = 5; x < 9; x++) {
        const idx = y * world.map.width + x;
        world.map.heights[idx] = 2;
        world.map.waterLevel[idx] = 4;
      }
    }

    // Place path with lamp
    run({ type: 'placePath', x: 10, y: 10, z: 4 });
    const pIdx = 10 * world.map.width + 10;
    for (let el = world.map.firstElement(pIdx); el >= 0; el = world.map.nextElement(el)) {
      world.map.elFlags[el] |= PathFlag.Lamp;
    }

    // Place a steel looping coaster & a wooden coaster
    const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
    run({ type: 'createRide', rideType: anvil.rideType, x: 16, y: 20, dir: 0 });
    const steelId = world.rides.slotToId[0]!;
    for (const cmd of planDesign(anvil, steelId, { x: 16, y: 20, level: 4, dir: 0 }).commands) {
      run(cmd);
    }

    const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
    run({ type: 'createRide', rideType: briar.rideType, x: 12, y: 8, dir: 0 });
    const woodId = world.rides.slotToId[1]!;
    for (const cmd of planDesign(briar, woodId, { x: 12, y: 8, level: 4, dir: 0 }).commands) {
      run(cmd);
    }

    for (let t = 0; t < 80; t++) sim.step();

    const map = extractMapData(world.map);
    const snapshot = createSnapshot({
      guests: 128,
      staff: 16,
      vehicles: 32,
      litter: 32,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    const terrain = buildTerrainAndPathsMesh(map);
    expect(terrain.vertexCount).toBeGreaterThan(1000);
    expect(terrain.vertices.length).toBe(terrain.vertexCount * LIT_VERTEX_STRIDE);

    const water = buildWaterMesh(map);
    expect(water.vertexCount).toBe(16 * 6);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    expect(splines.size).toBe(2);
    expect(splines.get(steelId)?.style).toBe('steel');
    expect(splines.get(woodId)?.style).toBe('wood');

    const tracks = buildAllTracksMesh(splines, map);
    expect(tracks.vertexCount).toBeGreaterThan(2000);
    for (let i = 0; i < Math.min(tracks.vertices.length, 3000); i++) {
      expect(Number.isFinite(tracks.vertices[i]!)).toBe(true);
    }

    const leads = findRideLeadCars(snapshot, steelId);
    expect(leads.length).toBeGreaterThan(0);
    const activeSpline = splines.get(steelId)!;
    const frame = samplePovSpline(activeSpline, activeSpline.totalLength * 0.2, { speedKmh: 60 });
    const dynamicWithCar = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      leads[0]!.carRowIndex,
      true,
    );
    const dynamicWithoutCar = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      leads[0]!.carRowIndex,
      false,
    );
    expect(dynamicWithCar.vertexCount).toBeGreaterThan(dynamicWithoutCar.vertexCount);

    const lights = collectPovLights(snapshot, map);
    expect(lights.length).toBeGreaterThan(0);
  });

  it('excludes all trailing cars of the active rider train while keeping other coasters visible', () => {
    const sim = new Simulation({ seed: 19, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const { world } = sim;
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 10_000_000;
    world.research.unlocked.add(RideType.IronVortex);

    const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
    run({ type: 'createRide', rideType: anvil.rideType, x: 16, y: 20, dir: 0 });
    const rideId = world.rides.slotToId[0]!;
    for (const cmd of planDesign(anvil, rideId, { x: 16, y: 20, level: 4, dir: 0 }).commands) {
      run(cmd);
    }
    for (let t = 0; t < 120; t++) sim.step();

    const map = extractMapData(world.map);
    const snapshot = createSnapshot({
      guests: 64,
      staff: 8,
      vehicles: 32,
      litter: 16,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    // Ensure the single active train has multiple cars (lead + trailing cars)
    expect(snapshot.cars.count).toBeGreaterThan(1);
    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const activeSpline = splines.get(rideId)!;
    const leads = findRideLeadCars(snapshot, rideId);
    expect(leads.length).toBe(1);

    const frame = samplePovSpline(activeSpline, activeSpline.totalLength * 0.15, { speedKmh: 45 });
    // With showCarOverlay = false and only 1 train in the park, ALL cars of that train must be skipped!
    const meshNoOverlay = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      leads[0]!.carRowIndex,
      false,
    );
    expect(meshNoOverlay.vertexCount).toBe(0);
  });

  it('keeps seated cockpit clear of POV_NEAR_PLANE inside the view frustum at all head-look angles', () => {
    const sim = new Simulation({ seed: 23, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const { world } = sim;
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 10_000_000;
    world.research.unlocked.add(RideType.IronVortex);

    const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
    run({ type: 'createRide', rideType: anvil.rideType, x: 16, y: 20, dir: 0 });
    const rideId = world.rides.slotToId[0]!;
    for (const cmd of planDesign(anvil, rideId, { x: 16, y: 20, level: 4, dir: 0 }).commands) {
      run(cmd);
    }
    for (let t = 0; t < 80; t++) sim.step();

    const map = extractMapData(world.map);
    const snapshot = createSnapshot({
      guests: 32,
      staff: 8,
      vehicles: 16,
      litter: 16,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const activeSpline = splines.get(rideId)!;
    const leads = findRideLeadCars(snapshot, rideId);
    const baseFrame = samplePovSpline(activeSpline, activeSpline.totalLength * 0.12, {
      speedKmh: 50,
    });
    const cockpit = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      baseFrame,
      activeSpline,
      leads[0]!.carRowIndex,
      true,
    );
    expect(cockpit.vertexCount).toBeGreaterThan(0);

    // Every cockpit vertex must stay far outside the near-plane sphere around eye
    for (let i = 0; i < cockpit.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const dx = cockpit.vertices[o]! - baseFrame.eye.x;
      const dy = cockpit.vertices[o + 1]! - baseFrame.eye.y;
      const dz = cockpit.vertices[o + 2]! - baseFrame.eye.z;
      expect(Math.hypot(dx, dy, dz)).toBeGreaterThan(0.2);
    }

    // Sweep extreme head-look angles and verify zero cockpit edges slice the near plane inside the viewport
    const fovY = (68 * Math.PI) / 180;
    const tanHalfY = Math.tan(fovY * 0.5);
    const tanHalfX = tanHalfY * (16 / 9);
    const yaws = [-135, -110, -85, -60, -30, 0, 30, 60, 85, 110, 135];
    const pitches = [-45, -20, 0, 25, 50, 80];

    for (const yawDeg of yaws) {
      for (const pitchDeg of pitches) {
        const frame = samplePovSpline(activeSpline, activeSpline.totalLength * 0.12, {
          yawRad: (yawDeg * Math.PI) / 180,
          pitchRad: (pitchDeg * Math.PI) / 180,
          speedKmh: 50,
        });
        const toCam = (vi: number): [number, number, number] => {
          const o = vi * LIT_VERTEX_STRIDE;
          const dx = cockpit.vertices[o]! - frame.eye.x;
          const dy = cockpit.vertices[o + 1]! - frame.eye.y;
          const dz = cockpit.vertices[o + 2]! - frame.eye.z;
          return [
            dx * frame.camRight.x + dy * frame.camRight.y + dz * frame.camRight.z,
            dx * frame.camUp.x + dy * frame.camUp.y + dz * frame.camUp.z,
            dx * frame.camForward.x + dy * frame.camForward.y + dz * frame.camForward.z,
          ];
        };
        for (let t = 0; t < cockpit.vertexCount; t += 3) {
          const pts = [toCam(t), toCam(t + 1), toCam(t + 2)] as const;
          for (let e = 0; e < 3; e++) {
            const a = pts[e]!;
            const b = pts[(e + 1) % 3]!;
            if (a[2] < POV_NEAR_PLANE !== b[2] < POV_NEAR_PLANE) {
              const frac = (POV_NEAR_PLANE - a[2]) / (b[2] - a[2]);
              const ix = a[0] + (b[0] - a[0]) * frac;
              const iy = a[1] + (b[1] - a[1]) * frac;
              const inFrustum =
                Math.abs(ix) <= POV_NEAR_PLANE * tanHalfX &&
                Math.abs(iy) <= POV_NEAR_PLANE * tanHalfY;
              expect(inFrustum).toBe(false);
            }
          }
        }
      }
    }
  });
});
