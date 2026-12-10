import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { OWNED, PathFlag } from '../sim/map/tile-map';
import { LandMaterial, PathRailing, PathStyle, terrainAppearance } from '../sim/map/styles';
import { SceneryItem } from '../sim/map/scenery';
import { RideType } from '../sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { circuit } from '../designs/builtin-circuit';
import { planDesign } from '../designs/planner';
import { TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import { LEGACY_PIECE_IDS } from '../sim/track/pieces/legacy';
import { PieceMode } from '../sim/track/track-types';
import { BarrierId, newBarrierData } from '../sim/zoo/barriers';
import { extractMapData } from '../worker/map-data';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import {
  buildAllPovTracksFromSnapshot,
  findRideLeadCars,
  samplePovSpline,
  type PovTrackSpline,
} from './coaster-pov-camera';
import { POV_NEAR_PLANE } from './coaster-pov';
import {
  buildAllTracksMesh,
  buildDynamicCarsAndCockpitMesh,
  buildPathsMesh,
  buildTerrainAndPathsMesh,
  buildTerrainMesh,
  buildWaterField,
  buildWaterMesh,
  collectPovLights,
  countrysideElevationAt3D,
  defaultTrackColors,
  defaultVehicleColor,
  detectPovHorizonBiome,
  LIT_VERTEX_STRIDE,
  PATH_DECK_LIFT,
  pathsLayoutFingerprint,
  povCarArchetype,
  PovMaterial,
  PovWaterKind,
  splitOceanFromLitMesh,
  WATER_FIELD_NO_SURFACE,
  WATER_FIELD_SUBDIV,
  terrainHeightAt3D,
  WATER_VERTEX_STRIDE,
  waterLayoutFingerprint,
} from './coaster-pov-mesh';
import { POV_TROPICAL_SEA_DROP } from './coaster-pov-horizon';
import { povWorldModels } from './coaster-pov-models';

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

  it('lays lake-bed sediment instead of green turf under open water', () => {
    const sim = new Simulation({ seed: 5, width: 24, height: 24 });
    const { world } = sim;
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    for (let i = 0; i < world.map.heights.length; i++) {
      world.map.terrain[i] = terrainAppearance(LandMaterial.Grass, 0, 0);
      world.map.refreshTile(i);
    }
    for (let y = 8; y < 14; y++) {
      for (let x = 8; x < 14; x++) {
        const idx = y * world.map.width + x;
        world.map.heights[idx] = 3;
        world.map.waterLevel[idx] = 4;
      }
    }
    const map = extractMapData(world.map);
    const mesh = buildTerrainMesh(map, true, 'temperate');
    let lawn = 0;
    let bed = 0;
    for (let o = 0; o < mesh.vertices.length; o += LIT_VERTEX_STRIDE) {
      const v = mesh.vertices;
      if (v[o + 4]! < 0.95) continue; // top faces only
      const x = v[o]!;
      const z = v[o + 2]!;
      const green = v[o + 7]! > v[o + 6]! * 1.1 && v[o + 7]! > v[o + 8]!;
      if (x > 8.2 && x < 13.8 && z > 8.2 && z < 13.8) {
        bed++;
        expect(green).toBe(false);
      } else if (x < 6 || z < 6) {
        if (green) lawn++;
      }
    }
    expect(bed).toBeGreaterThan(0);
    // Dry land around the pond keeps its grass
    expect(lawn).toBeGreaterThan(0);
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

    // Every cockpit + trailing-car vertex must stay safely outside POV_NEAR_PLANE + 0.045 around eye
    let minEyeDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < cockpit.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const dx = cockpit.vertices[o]! - baseFrame.eye.x;
      const dy = cockpit.vertices[o + 1]! - baseFrame.eye.y;
      const dz = cockpit.vertices[o + 2]! - baseFrame.eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < minEyeDist) minEyeDist = d;
    }
    expect(minEyeDist).toBeGreaterThan(POV_NEAR_PLANE + 0.045);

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

  it('keeps all ground-level track vertices, stations, troughs, roads, cars, cockpit, and rider eyes strictly above terrain', () => {
    const LEVEL = 4;
    const flatDesigns = [
      {
        name: 'Ground Steel Oval with Banked Turn',
        rideType: RideType.SteelLoopingCoaster,
        description: '',
        pieces: circuit(`
          station station station flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat flat flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat
        `),
      },
      {
        name: 'Ground Wood Oval with Banked Turn',
        rideType: RideType.WoodenCoaster,
        description: '',
        pieces: circuit(`
          station station station flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat flat flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat
        `),
      },
      {
        name: 'Ground Miniature Railway',
        rideType: RideType.MiniatureRailway,
        description: '',
        pieces: circuit(`
          station station station flat smallRight flat smallRight
          flat flat flat flat smallRight flat smallRight
        `),
      },
      {
        name: 'Ground Single-Rail Oval',
        rideType: RideType.SaddleSprint,
        description: '',
        pieces: circuit(`
          station station station flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat flat flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat
        `),
      },
      BUILTIN_DESIGNS.find((d) => d.name === 'Clubhouse Oval')!,
      {
        name: 'Ground Log Flume Oval',
        rideType: RideType.LogFlume,
        description: '',
        pieces: circuit(`
          station station station flat smallRight flat smallRight
          flat flat flat flat smallRight flat smallRight
        `),
      },
      {
        name: 'Ground Alpine Trough with Banked Turn',
        rideType: RideType.AlpineSled,
        description: '',
        pieces: circuit(`
          station station station flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat flat flat flatToRightBank mediumRightBanked mediumRightBanked
          rightBankToFlat flat
        `),
      },
    ];

    for (const design of flatDesigns) {
      const sim = new Simulation({ seed: 31, width: 48, height: 48 });
      const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
        sim.enqueue(cmd);
        sim.applyPendingCommands();
      };
      sim.world.map.fillFlat(LEVEL);
      sim.world.map.waterLevel.fill(0);
      sim.world.map.ownership.fill(OWNED);
      sim.world.economy.cash = 10_000_000;
      sim.world.research.unlocked.add(design.rideType);

      run({ type: 'createRide', rideType: design.rideType, x: 14, y: 14, dir: 0 });
      const rideId = sim.world.rides.slotToId[0]!;
      for (const cmd of planDesign(design, rideId, { x: 14, y: 14, level: LEVEL, dir: 0 })
        .commands) {
        run(cmd);
      }
      for (let t = 0; t < 40; t++) sim.step();

      const map = extractMapData(sim.world.map);
      const snapshot = createSnapshot({
        guests: 16,
        staff: 4,
        vehicles: 32,
        litter: 8,
        mapTiles: map.width * map.height,
      });
      writeSnapshot(sim.world, snapshot);

      const splines = buildAllPovTracksFromSnapshot(snapshot);
      const spline = splines.get(rideId)!;
      expect(spline, design.name).toBeDefined();

      // Flat ground-level non-suspended rides emit zero support columns, so EVERY track vertex
      // (rails, spine, ties, station platforms, road, curbs, water trough) must sit strictly > terrain!
      const tracks = buildAllTracksMesh(splines, map);
      expect(tracks.vertexCount, design.name).toBeGreaterThan(200);
      let minTrackClearance = Infinity;
      let worstTrackVert = -1;
      for (let i = 0; i < tracks.vertexCount; i++) {
        const o = i * LIT_VERTEX_STRIDE;
        const x = tracks.vertices[o]!;
        const y = tracks.vertices[o + 1]!;
        const z = tracks.vertices[o + 2]!;
        const clearance = y - terrainHeightAt3D(map, x, z);
        if (clearance < minTrackClearance) {
          minTrackClearance = clearance;
          worstTrackVert = i;
        }
      }
      expect(
        minTrackClearance,
        `${design.name} track vertex ${worstTrackVert} clipped ground`,
      ).toBeGreaterThan(0);

      // Check rider eye, active cockpit, AND other cars stay strictly above terrain along the entire circuit
      const leads = findRideLeadCars(snapshot, rideId);
      for (let k = 0; k <= 24; k++) {
        const frame = samplePovSpline(spline, (k / 24) * spline.totalLength, { speedKmh: 45 });
        const eyeGround = terrainHeightAt3D(map, frame.eye.x, frame.eye.z);
        expect(frame.eye.y, `${design.name} eye clipped ground`).toBeGreaterThan(eyeGround);

        const dyn = buildDynamicCarsAndCockpitMesh(
          snapshot,
          splines,
          frame,
          spline,
          leads[0]?.carRowIndex ?? -1,
          true,
        );
        let minDynClearance = Infinity;
        for (let i = 0; i < dyn.vertexCount; i++) {
          const o = i * LIT_VERTEX_STRIDE;
          const x = dyn.vertices[o]!;
          const y = dyn.vertices[o + 1]!;
          const z = dyn.vertices[o + 2]!;
          const clearance = y - terrainHeightAt3D(map, x, z);
          if (clearance < minDynClearance) minDynClearance = clearance;
        }
        expect(
          minDynClearance,
          `${design.name} car/cockpit vertex clipped ground at step ${k}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('keeps ground-level suspended coaster rider eye, hanging cars, and cockpit strictly above terrain', () => {
    const LEVEL = 4;
    const sim = new Simulation({ seed: 37, width: 64, height: 64 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    sim.world.map.fillFlat(LEVEL);
    sim.world.map.waterLevel.fill(0);
    sim.world.map.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;
    sim.world.research.unlocked.add(RideType.NightTalon);

    const shadowbraid = BUILTIN_DESIGNS.find((d) => d.name === 'Shadowbraid')!;
    run({ type: 'createRide', rideType: shadowbraid.rideType, x: 16, y: 16, dir: 0 });
    const rideId = sim.world.rides.slotToId[0]!;
    for (const cmd of planDesign(shadowbraid, rideId, { x: 16, y: 16, level: LEVEL, dir: 0 })
      .commands) {
      run(cmd);
    }
    for (let t = 0; t < 50; t++) sim.step();

    const map = extractMapData(sim.world.map);
    const snapshot = createSnapshot({
      guests: 16,
      staff: 4,
      vehicles: 32,
      litter: 8,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(sim.world, snapshot);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const spline = splines.get(rideId)!;
    const leads = findRideLeadCars(snapshot, rideId);

    for (let k = 0; k <= 40; k++) {
      const frame = samplePovSpline(spline, (k / 40) * spline.totalLength, { speedKmh: 55 });
      const eyeGround = terrainHeightAt3D(map, frame.eye.x, frame.eye.z);
      expect(frame.eye.y).toBeGreaterThan(eyeGround + 0.1);

      const dyn = buildDynamicCarsAndCockpitMesh(
        snapshot,
        splines,
        frame,
        spline,
        leads[0]?.carRowIndex ?? -1,
        true,
      );
      let minDynClearance = Infinity;
      for (let i = 0; i < dyn.vertexCount; i++) {
        const o = i * LIT_VERTEX_STRIDE;
        const x = dyn.vertices[o]!;
        const y = dyn.vertices[o + 1]!;
        const z = dyn.vertices[o + 2]!;
        const clearance = y - terrainHeightAt3D(map, x, z);
        if (clearance < minDynClearance) minDynClearance = clearance;
      }
      expect(
        minDynClearance,
        `suspended car/cockpit vertex clipped ground at step ${k}`,
      ).toBeGreaterThan(0);
    }
  });

  it('floats water troughs cleanly above the water surface over open lakes', () => {
    const sim = new Simulation({ seed: 41, width: 32, height: 32 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    sim.world.map.fillFlat(2);
    sim.world.map.waterLevel.fill(4);
    sim.world.map.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;
    sim.world.research.unlocked.add(RideType.LogFlume);

    run({ type: 'createRide', rideType: RideType.LogFlume, x: 10, y: 10, dir: 0 });
    const rideId = sim.world.rides.slotToId[0]!;
    // Place flat water trough right at the water surface (waterLevel 4 => surface at 3.5 levels = 7 track steps = 0.875)
    for (let x = 10; x < 16; x++) {
      run({
        type: 'placeTrack',
        rideId,
        pieceType: x < 13 ? LEGACY_PIECE_IDS.Station : LEGACY_PIECE_IDS.Flat,
        x,
        y: 10,
        z: 7,
        dir: 0,
        mode: PieceMode.Normal,
      });
    }

    const map = extractMapData(sim.world.map);
    const snapshot = createSnapshot({
      guests: 8,
      staff: 4,
      vehicles: 8,
      litter: 8,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(sim.world, snapshot);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const tracks = buildAllTracksMesh(splines, map);
    const waterSurfaceY = (4 - 0.5) * 0.25;
    expect(tracks.vertexCount).toBeGreaterThan(0);

    // Non-support trough vertices sit cleanly above waterSurfaceY (0.875) without Z-fighting
    let troughVerticesChecked = 0;
    for (let i = 0; i < tracks.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const y = tracks.vertices[o + 1]!;
      // Support columns reach down to the lakebed at groundY = 0.50; trough geometry is near waterSurfaceY
      if (y > 0.7) {
        expect(y).toBeGreaterThan(waterSurfaceY);
        troughVerticesChecked++;
      }
    }
    expect(troughVerticesChecked).toBeGreaterThan(100);
  });

  it('preserves real underground tunnels without popping tunnel track above the hillside', () => {
    const LEVEL = 5;
    const sim = new Simulation({ seed: 43, width: 40, height: 40 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const { map: tileMap } = sim.world;
    tileMap.fillFlat(LEVEL);
    tileMap.waterLevel.fill(0);
    tileMap.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;
    sim.world.research.unlocked.add(RideType.WoodenCoaster);

    // Build a 3-level hill ridge across x = 20..27 (same shape as tunnel-rules.test.ts)
    const ridge = [0, 1, 2, 3, 3, 3, 3, 3, 2, 1, 0];
    for (let vy = 0; vy <= tileMap.height; vy++) {
      for (let vx = 0; vx <= tileMap.width; vx++) {
        tileMap.vertexHeights[tileMap.vertexIndex(vx, vy)] = LEVEL + (ridge[vx - 19] ?? 0);
      }
    }
    for (let i = 0; i < tileMap.width * tileMap.height; i++) tileMap.refreshTile(i);

    run({ type: 'createRide', rideType: RideType.WoodenCoaster, x: 14, y: 20, dir: 0 });
    const rideId = sim.world.rides.slotToId[0]!;
    for (let x = 14; x <= 31; x++) {
      run({
        type: 'placeTrack',
        rideId,
        pieceType: x === 14 ? LEGACY_PIECE_IDS.Station : LEGACY_PIECE_IDS.Flat,
        x,
        y: 20,
        z: LEVEL * TRACK_STEPS_PER_LEVEL,
        dir: 0,
        mode: PieceMode.Normal,
      });
    }

    const map = extractMapData(tileMap);
    const snapshot = createSnapshot({
      guests: 8,
      staff: 4,
      vehicles: 8,
      litter: 8,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(sim.world, snapshot);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const spline = splines.get(rideId)!;
    const tracks = buildAllTracksMesh(splines, map);
    expect(tracks.vertexCount).toBeGreaterThan(200);

    let outsideCount = 0;
    let tunnelCount = 0;
    const expectedCenterY = LEVEL * 0.25 + spline.deckOffsetTiles;
    for (let i = 0; i < tracks.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const x = tracks.vertices[o]!;
      const y = tracks.vertices[o + 1]!;
      const z = tracks.vertices[o + 2]!;
      const groundY = terrainHeightAt3D(map, x, z);
      if (x >= 14.5 && x <= 18.5) {
        // Above-ground approach: every vertex strictly above flat level-5 terrain
        expect(y).toBeGreaterThan(groundY);
        outsideCount++;
      } else if (x >= 22.5 && x <= 25.5) {
        // Deep inside the 3-level hill: stays strictly underground (never popped above the ridge!)
        expect(y).toBeLessThan(groundY - 0.4);
        // Remains smoothly level with the outside track (zero vertical bump at tunnel entry)
        expect(Math.abs(y - expectedCenterY)).toBeLessThan(0.15);
        tunnelCount++;
      }
    }
    expect(outsideCount).toBeGreaterThan(50);
    expect(tunnelCount).toBeGreaterThan(50);
  });

  it('keeps other trains locked to the exact lifted track spline alongside the active cockpit', () => {
    const LEVEL = 4;
    const sim = new Simulation({ seed: 47, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    sim.world.map.fillFlat(LEVEL);
    sim.world.map.waterLevel.fill(0);
    sim.world.map.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;
    sim.world.research.unlocked.add(RideType.GoKarts);

    const oval = BUILTIN_DESIGNS.find((d) => d.name === 'Clubhouse Oval')!;
    run({ type: 'createRide', rideType: oval.rideType, x: 16, y: 16, dir: 0 });
    const rideId = sim.world.rides.slotToId[0]!;
    for (const cmd of planDesign(oval, rideId, { x: 16, y: 16, level: LEVEL, dir: 0 }).commands) {
      run(cmd);
    }
    for (let t = 0; t < 60; t++) sim.step();

    const map = extractMapData(sim.world.map);
    const snapshot = createSnapshot({
      guests: 16,
      staff: 4,
      vehicles: 32,
      litter: 8,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(sim.world, snapshot);

    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const spline = splines.get(rideId)!;
    // Pass activeLeadCarRowIndex = -1 and showCarOverlay = false so we inspect ONLY other cars!
    const otherCars = buildDynamicCarsAndCockpitMesh(snapshot, splines, null, null, -1, false);
    expect(otherCars.vertexCount).toBeGreaterThan(0);

    const expectedDeckTop = LEVEL * 0.25 + spline.deckOffsetTiles;
    for (let i = 0; i < otherCars.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const y = otherCars.vertices[o + 1]!;
      // Every car vertex sits strictly above the lifted asphalt deck (never sunk to raw level 4.0)
      expect(y).toBeGreaterThan(expectedDeckTop);
    }
  });

  it('builds 3D flat paths, seamless plazas, raised curbs, queues with all railing styles, and elevated bridges with supports', () => {
    const LEVEL = 4;
    const sim = new Simulation({ seed: 53, width: 32, height: 32 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    sim.world.map.fillFlat(LEVEL);
    sim.world.map.waterLevel.fill(0);
    sim.world.map.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;

    // 2x2 seamless plaza
    for (let y = 6; y <= 7; y++) {
      for (let x = 6; x <= 7; x++) {
        run({ type: 'placePath', x, y, z: LEVEL, style: PathStyle.CrazyPaving });
      }
    }
    const plazaMap = extractMapData(sim.world.map);
    const fp1 = pathsLayoutFingerprint(plazaMap);
    const plazaMesh = buildPathsMesh(plazaMap);
    expect(plazaMesh.vertexCount).toBeGreaterThan(100);

    const expectedDeckY = LEVEL * 0.25 + PATH_DECK_LIFT;
    let deckVerts = 0;
    let curbVerts = 0;
    let interiorCurbVerts = 0;
    for (let i = 0; i < plazaMesh.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const x = plazaMesh.vertices[o]!;
      const y = plazaMesh.vertices[o + 1]!;
      const z = plazaMesh.vertices[o + 2]!;
      const mat = plazaMesh.vertices[o + 9]!;
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      if (mat === PovMaterial.Path) {
        expect(y).toBeCloseTo(expectedDeckY, 4);
        deckVerts++;
      } else if (y > expectedDeckY + 0.02) {
        curbVerts++;
        // Interior center of the 2x2 plaza (around x=7, z=7) must have ZERO inner curb obstructions!
        if (Math.abs(x - 7) < 0.25 && Math.abs(z - 7) < 0.25) {
          interiorCurbVerts++;
        }
      }
    }
    expect(deckVerts).toBe(4 * 6);
    expect(curbVerts).toBeGreaterThan(0);
    expect(interiorCurbVerts).toBe(0);

    // Queue lines testing every railing style (Default, Timber, Iron, Stone, Copper, Glass, Rope)
    const railings = [
      PathRailing.Default,
      PathRailing.Timber,
      PathRailing.Iron,
      PathRailing.Stone,
      PathRailing.Copper,
      PathRailing.Glass,
      PathRailing.Rope,
    ];
    for (let k = 0; k < railings.length; k++) {
      run({
        type: 'placePath',
        x: 6 + k * 2,
        y: 12,
        z: LEVEL,
        queue: true,
        style: PathStyle.QueueBlue,
        railing: railings[k],
      });
    }
    const queueMap = extractMapData(sim.world.map);
    const fp2 = pathsLayoutFingerprint(queueMap);
    // Live cache freshness: fingerprint must change immediately when paths are added
    expect(fp2).not.toBe(fp1);
    expect(pathsLayoutFingerprint(queueMap)).toBe(fp2);

    const queueMesh = buildPathsMesh(queueMap);
    let highRailingVerts = 0;
    for (let i = 0; i < queueMesh.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const y = queueMesh.vertices[o + 1]!;
      const z = queueMesh.vertices[o + 2]!;
      if (z >= 11.9 && z <= 13.1 && y > expectedDeckY + 0.14) {
        highRailingVerts++;
      }
    }
    expect(highRailingVerts).toBeGreaterThan(200);

    // Elevated bridge at level 6 (2 full levels above flat level 4 ground)
    const simBridge = new Simulation({ seed: 59, width: 24, height: 24 });
    const runB = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      simBridge.enqueue(cmd);
      simBridge.applyPendingCommands();
    };
    simBridge.world.map.fillFlat(LEVEL);
    simBridge.world.map.waterLevel.fill(0);
    simBridge.world.map.ownership.fill(OWNED);
    simBridge.world.economy.cash = 10_000_000;
    for (let x = 8; x <= 11; x++) {
      runB({
        type: 'placePath',
        x,
        y: 10,
        z: LEVEL + 2,
        style: PathStyle.Boardwalk,
        railing: PathRailing.Timber,
      });
    }
    const bridgeMap = extractMapData(simBridge.world.map);
    const bridgeMesh = buildPathsMesh(bridgeMap);
    const bridgeDeckY = (LEVEL + 2) * 0.25 + PATH_DECK_LIFT;
    const groundY = LEVEL * 0.25;
    let undersideVerts = 0;
    let supportFootVerts = 0;
    let bridgeRailVerts = 0;
    for (let i = 0; i < bridgeMesh.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const y = bridgeMesh.vertices[o + 1]!;
      const ny = bridgeMesh.vertices[o + 4]!;
      if (ny < -0.9 && y < bridgeDeckY - 0.04 && y > groundY + 0.2) undersideVerts++;
      if (y <= groundY + 0.01) supportFootVerts++;
      if (y > bridgeDeckY + 0.14) bridgeRailVerts++;
    }
    expect(undersideVerts).toBeGreaterThan(0);
    expect(supportFootVerts).toBeGreaterThan(0);
    expect(bridgeRailVerts).toBeGreaterThan(0);
  });

  it('orients sloped stairs accurately across all 4 slopeDir directions above matching sloped terrain', () => {
    const LEVEL = 4;
    // Test each slopeDir (0=+x, 1=+z, 2=-x, 3=-z) resting directly on matching sloped terrain
    const cases: ReadonlyArray<{
      dir: number;
      raisedVerts: ReadonlyArray<readonly [number, number]>;
      axis: 'x' | 'z';
      sign: 1 | -1;
    }> = [
      {
        dir: 0,
        raisedVerts: [
          [11, 10],
          [11, 11],
        ],
        axis: 'x',
        sign: 1,
      },
      {
        dir: 1,
        raisedVerts: [
          [10, 11],
          [11, 11],
        ],
        axis: 'z',
        sign: 1,
      },
      {
        dir: 2,
        raisedVerts: [
          [10, 10],
          [10, 11],
        ],
        axis: 'x',
        sign: -1,
      },
      {
        dir: 3,
        raisedVerts: [
          [10, 10],
          [11, 10],
        ],
        axis: 'z',
        sign: -1,
      },
    ];

    for (const tc of cases) {
      const sim = new Simulation({ seed: 61 + tc.dir, width: 24, height: 24 });
      const { map: tileMap } = sim.world;
      tileMap.fillFlat(LEVEL);
      tileMap.waterLevel.fill(0);
      tileMap.ownership.fill(OWNED);
      sim.world.economy.cash = 10_000_000;
      for (const [vx, vy] of tc.raisedVerts) {
        tileMap.vertexHeights[tileMap.vertexIndex(vx, vy)] = LEVEL + 1;
      }
      for (let i = 0; i < tileMap.width * tileMap.height; i++) tileMap.refreshTile(i);

      sim.enqueue({
        type: 'placePath',
        x: 10,
        y: 10,
        z: LEVEL,
        slope: tc.dir,
        style: PathStyle.CrazyPaving,
        railing: PathRailing.Stone,
      });
      sim.applyPendingCommands();

      const map = extractMapData(tileMap);
      expect(map.pathCount, `slopeDir ${tc.dir} placed`).toBe(1);
      const mesh = buildPathsMesh(map);
      expect(mesh.vertexCount, `slopeDir ${tc.dir} mesh`).toBeGreaterThan(80);

      let lowEndMaxY = -Infinity;
      let highEndMaxY = -Infinity;
      let treadCount = 0;
      for (let i = 0; i < mesh.vertexCount; i++) {
        const o = i * LIT_VERTEX_STRIDE;
        const x = mesh.vertices[o]!;
        const y = mesh.vertices[o + 1]!;
        const z = mesh.vertices[o + 2]!;
        const mat = mesh.vertices[o + 9]!;
        // Every walking tread vertex must sit strictly above the sloped terrain (zero clipping!)
        if (mat === PovMaterial.Path) {
          const groundY = terrainHeightAt3D(map, x, z);
          expect(y, `slopeDir ${tc.dir} tread clipped terrain`).toBeGreaterThan(groundY + 0.04);
          treadCount++;
          const localCoord = tc.axis === 'x' ? x - 10 : z - 10;
          const progress = tc.sign > 0 ? localCoord : 1 - localCoord;
          if (progress < 0.2) lowEndMaxY = Math.max(lowEndMaxY, y);
          if (progress > 0.8) highEndMaxY = Math.max(highEndMaxY, y);
        }
      }
      expect(treadCount).toBe(4 * 6); // 4 3D stair treads per tile
      // Verify slope rises in the exact expected direction (never inverted!)
      expect(highEndMaxY - lowEndMaxY, `slopeDir ${tc.dir} rise`).toBeGreaterThan(0.15);
    }
  });

  it('classifies ride archetypes accurately and builds distinct watertight near-plane-safe 3D POV cars & coupled multi-car trains', () => {
    expect(povCarArchetype(RideType.WoodenCoaster, 'wood')).toBe('wood');
    expect(povCarArchetype(RideType.SteelLoopingCoaster, 'steel')).toBe('steel-otsr');
    expect(povCarArchetype(RideType.IronVortex, 'steel')).toBe('steel-otsr');
    expect(povCarArchetype(RideType.JuniorRollerCoaster, 'steel')).toBe('steel-lap');
    expect(povCarArchetype(RideType.QuarryRunner, 'wood')).toBe('mine');
    expect(povCarArchetype(RideType.LogFlume, 'water')).toBe('water-log');
    expect(povCarArchetype(RideType.RiverRapids, 'water')).toBe('water-raft');
    expect(povCarArchetype(RideType.BreakwaterSplashBoats, 'water')).toBe('water-boat');
    expect(povCarArchetype(RideType.NightTalon, 'suspended')).toBe('inverted');
    expect(povCarArchetype(RideType.GoKarts, 'road')).toBe('kart');

    const designs = [
      { name: 'Briar Cyclone', expected: 'wood' },
      { name: 'Anvil Braid', expected: 'steel-otsr' },
      { name: 'Canyon Bore', expected: 'mine' },
      { name: 'Timber Chute Flume', expected: 'water-log' },
      { name: 'Whitewater Basin', expected: 'water-raft' },
      { name: 'Shadowbraid', expected: 'inverted' },
    ] as const;

    const cockpitVertCounts = new Map<string, number>();

    for (const entry of designs) {
      const sim = new Simulation({ seed: 73, width: 64, height: 64 });
      const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
        sim.enqueue(cmd);
        sim.applyPendingCommands();
      };
      sim.world.map.fillFlat(4);
      sim.world.map.waterLevel.fill(0);
      sim.world.map.ownership.fill(OWNED);
      sim.world.economy.cash = 10_000_000;

      const design = BUILTIN_DESIGNS.find((d) => d.name === entry.name)!;
      sim.world.research.unlocked.add(design.rideType);
      run({ type: 'createRide', rideType: design.rideType, x: 16, y: 16, dir: 0 });
      const rideId = sim.world.rides.slotToId[0]!;
      for (const cmd of planDesign(design, rideId, { x: 16, y: 16, level: 4, dir: 0 }).commands) {
        run(cmd);
      }
      if (entry.name === 'Anvil Braid') {
        run({ type: 'setRideTrains', rideId, trains: 2, cars: 4 });
      }
      for (let t = 0; t < 100; t++) sim.step();

      const map = extractMapData(sim.world.map);
      const snapshot = createSnapshot({
        guests: 16,
        staff: 4,
        vehicles: 48,
        litter: 8,
        mapTiles: map.width * map.height,
      });
      writeSnapshot(sim.world, snapshot);

      const splines = buildAllPovTracksFromSnapshot(snapshot);
      const spline = splines.get(rideId)!;
      expect(povCarArchetype(spline.rideType, spline.style), entry.name).toBe(entry.expected);

      const leads = findRideLeadCars(snapshot, rideId);
      expect(leads.length, entry.name).toBeGreaterThan(0);

      const frame = samplePovSpline(spline, spline.totalLength * 0.14, { speedKmh: 48 });
      const withCockpit = buildDynamicCarsAndCockpitMesh(
        snapshot,
        splines,
        frame,
        spline,
        leads[0]!.carRowIndex,
        true,
      );
      const withoutCockpit = buildDynamicCarsAndCockpitMesh(
        snapshot,
        splines,
        frame,
        spline,
        leads[0]!.carRowIndex,
        false,
      );
      const cockpitOnlyVerts = withCockpit.vertexCount - withoutCockpit.vertexCount;
      expect(cockpitOnlyVerts, `${entry.name} cockpit mesh`).toBeGreaterThan(300);
      cockpitVertCounts.set(entry.expected, cockpitOnlyVerts);

      // Exterior multi-car train mesh (viewing from outside / another ride) must emit sculpted coupled cars
      const exteriorOnly = buildDynamicCarsAndCockpitMesh(snapshot, splines, null, null, -1, false);
      expect(exteriorOnly.vertexCount, `${entry.name} exterior cars`).toBeGreaterThan(250);
      let exteriorNonFinite = 0;
      for (let i = 0; i < exteriorOnly.vertexCount; i++) {
        const o = i * LIT_VERTEX_STRIDE;
        if (
          !Number.isFinite(exteriorOnly.vertices[o]!) ||
          !Number.isFinite(exteriorOnly.vertices[o + 1]!) ||
          !Number.isFinite(exteriorOnly.vertices[o + 2]!)
        ) {
          exteriorNonFinite++;
        }
      }
      expect(exteriorNonFinite, `${entry.name} exterior finite`).toBe(0);

      // Every vertex in the cockpit mesh must be finite, have unit-length smooth normals, and stay > POV_NEAR_PLANE
      const startVert = withoutCockpit.vertexCount;
      let cockpitNonFinite = 0;
      let minNLen = Infinity;
      let maxNLen = -Infinity;
      let minDistEye = Infinity;
      for (let i = startVert; i < withCockpit.vertexCount; i++) {
        const o = i * LIT_VERTEX_STRIDE;
        const x = withCockpit.vertices[o]!;
        const y = withCockpit.vertices[o + 1]!;
        const z = withCockpit.vertices[o + 2]!;
        const nx = withCockpit.vertices[o + 3]!;
        const ny = withCockpit.vertices[o + 4]!;
        const nz = withCockpit.vertices[o + 5]!;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
          cockpitNonFinite++;
        }
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen < minNLen) minNLen = nLen;
        if (nLen > maxNLen) maxNLen = nLen;

        const distEye = Math.hypot(x - frame.eye.x, y - frame.eye.y, z - frame.eye.z);
        if (distEye < minDistEye) minDistEye = distEye;
      }
      expect(cockpitNonFinite, `${entry.name} cockpit finite`).toBe(0);
      expect(minNLen, `${entry.name} normal`).toBeGreaterThan(0.95);
      expect(maxNLen, `${entry.name} normal`).toBeLessThan(1.05);
      expect(minDistEye, `${entry.name} near-plane clearance`).toBeGreaterThan(
        POV_NEAR_PLANE + 0.045,
      );
    }

    // All 6 archetypes must generate genuinely distinct sculpted car geometry (not one shared box!)
    expect(new Set(cockpitVertCounts.values()).size).toBeGreaterThanOrEqual(5);
  });

  it('builds sunlit rolling countryside hills & distant treelines beyond the park edge, plus station canopies & concrete support footings', () => {
    const sim = new Simulation({ seed: 77, width: 48, height: 48 });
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

    const map = extractMapData(world.map);
    const snapshot = createSnapshot({
      guests: 16,
      staff: 4,
      vehicles: 32,
      litter: 8,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    // 1. Rolling countryside hills + distant woodland foliage outside park bounds [0..48]
    const terrain = buildTerrainAndPathsMesh(map);
    let minOutX = Infinity;
    let maxOutX = -Infinity;
    let minHillY = Infinity;
    let maxHillY = -Infinity;
    let outerFoliageVerts = 0;
    for (let i = 0; i < terrain.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const x = terrain.vertices[o]!;
      const y = terrain.vertices[o + 1]!;
      const z = terrain.vertices[o + 2]!;
      const mat = terrain.vertices[o + 9]!;
      const outside = x < -2 || x > map.width + 2 || z < -2 || z > map.height + 2;
      if (!outside) continue;
      if (x < minOutX) minOutX = x;
      if (x > maxOutX) maxOutX = x;
      if (mat === PovMaterial.Terrain) {
        if (y < minHillY) minHillY = y;
        if (y > maxHillY) maxHillY = y;
      } else if (mat === PovMaterial.Foliage) {
        outerFoliageVerts++;
      }
    }
    expect(minOutX).toBeLessThan(-100);
    expect(maxOutX).toBeGreaterThan(map.width + 100);
    expect(maxHillY - minHillY).toBeGreaterThan(3.0);
    expect(outerFoliageVerts).toBeGreaterThan(1000);

    // 2. Concrete masonry footing pads + brick trackbeds emitted across steel & wooden coasters
    const splines = buildAllPovTracksFromSnapshot(snapshot);
    const tracks = buildAllTracksMesh(splines, map);
    let masonryVerts = 0;
    let paintStationVerts = 0;
    for (let i = 0; i < tracks.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const mat = tracks.vertices[o + 9]!;
      if (mat === PovMaterial.Masonry) masonryVerts++;
      if (mat === PovMaterial.Paint) paintStationVerts++;
    }
    expect(masonryVerts).toBeGreaterThan(500);
    expect(paintStationVerts).toBeGreaterThan(100);
  });

  it('emits full 360° wraparound floor & sidewalls across every sit-down archetype, floorless suspended seat on inverted, and coupled trailing cars behind the rider', () => {
    const sim = new Simulation({ seed: 37, width: 48, height: 48 });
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
      guests: 32,
      staff: 8,
      vehicles: 32,
      litter: 16,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    const baseSplines = buildAllPovTracksFromSnapshot(snapshot);
    const baseSpline = baseSplines.get(rideId)!;
    const leads = findRideLeadCars(snapshot, rideId);
    expect(leads.length).toBe(1);
    expect(snapshot.cars.count).toBeGreaterThan(1);

    const archetypesToTest: ReadonlyArray<{
      label: string;
      rideType: RideType;
      style: PovTrackSpline['style'];
      railRiseTiles: number;
      sitDown: boolean;
    }> = [
      {
        label: 'steel-otsr',
        rideType: RideType.SteelLoopingCoaster,
        style: 'steel',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'steel-lap',
        rideType: RideType.JuniorRollerCoaster,
        style: 'steel',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'wood',
        rideType: RideType.WoodenCoaster,
        style: 'wood',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'mine',
        rideType: RideType.QuarryRunner,
        style: 'wood',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'water-log',
        rideType: RideType.LogFlume,
        style: 'water',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'water-raft',
        rideType: RideType.RiverRapids,
        style: 'water',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'water-boat',
        rideType: RideType.BreakwaterSplashBoats,
        style: 'water',
        railRiseTiles: 0,
        sitDown: true,
      },
      { label: 'kart', rideType: RideType.GoKarts, style: 'road', railRiseTiles: 0, sitDown: true },
      {
        label: 'bobsled',
        rideType: RideType.AlpineSled,
        style: 'trough',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'transport',
        rideType: RideType.MiniatureRailway,
        style: 'transport',
        railRiseTiles: 0,
        sitDown: true,
      },
      {
        label: 'inverted',
        rideType: RideType.NightTalon,
        style: 'suspended',
        railRiseTiles: 0.28,
        sitDown: false,
      },
    ];

    const fovY = (68 * Math.PI) / 180;
    const tanHalfY = Math.tan(fovY * 0.5);
    const tanHalfX = tanHalfY * (16 / 9);
    const yaws = [-135, -95, -55, 0, 55, 95, 135];
    const pitches = [-45, -15, 0, 45];

    for (const spec of archetypesToTest) {
      const spline: PovTrackSpline = {
        ...baseSpline,
        rideType: spec.rideType,
        style: spec.style,
        railRiseTiles: spec.railRiseTiles,
      };
      const splines = new Map<number, PovTrackSpline>([[rideId, spline]]);
      const baseFrame = samplePovSpline(spline, spline.totalLength * 0.14, { speedKmh: 45 });

      // Lead-car-only cockpit check (pass activeLeadCarRowIndex = -1 with empty cars or isolate lead vertices)
      const mesh = buildDynamicCarsAndCockpitMesh(
        snapshot,
        splines,
        baseFrame,
        spline,
        leads[0]!.carRowIndex,
        true,
      );
      expect(mesh.vertexCount, spec.label).toBeGreaterThan(200);

      let minEyeDist = Number.POSITIVE_INFINITY;
      let hasRearFloor = false;
      let hasMidFloor = false;
      let hasFrontFloor = false;
      let hasLeftRearWall = false;
      let hasRightRearWall = false;
      let hasLeftFrontWall = false;
      let hasRightFrontWall = false;
      let hasTrailingCarBehind = false;
      let hasInvertedFootFloor = false;
      let hasInvertedSeat = false;

      const { position: pos, forward: F, right: R, up: U, eye } = baseFrame;
      for (let t = 0; t < mesh.vertexCount; t += 3) {
        let triMinF = Number.POSITIVE_INFINITY;
        let triMaxF = Number.NEGATIVE_INFINITY;
        let triMinR = Number.POSITIVE_INFINITY;
        let triMaxR = Number.NEGATIVE_INFINITY;
        let triMinU = Number.POSITIVE_INFINITY;
        let triMaxU = Number.NEGATIVE_INFINITY;
        for (let k = 0; k < 3; k++) {
          const o = (t + k) * LIT_VERTEX_STRIDE;
          const vx = mesh.vertices[o]!;
          const vy = mesh.vertices[o + 1]!;
          const vz = mesh.vertices[o + 2]!;
          const eyeDist = Math.hypot(vx - eye.x, vy - eye.y, vz - eye.z);
          if (eyeDist < minEyeDist) minEyeDist = eyeDist;

          const dx = vx - pos.x;
          const dy = vy - pos.y;
          const dz = vz - pos.z;
          const f = dx * F.x + dy * F.y + dz * F.z;
          const r = dx * R.x + dy * R.y + dz * R.z;
          const u = dx * U.x + dy * U.y + dz * U.z;
          if (f < triMinF) triMinF = f;
          if (f > triMaxF) triMaxF = f;
          if (r < triMinR) triMinR = r;
          if (r > triMaxR) triMaxR = r;
          if (u < triMinU) triMinU = u;
          if (u > triMaxU) triMaxU = u;
        }

        if (triMaxF <= -0.44) hasTrailingCarBehind = true;

        if (spec.sitDown) {
          // Floor triangles span continuously at floor elevation (u in [0.045..0.095]) across f = -0.15, 0.0, +0.30
          const isFloorElev =
            triMinU >= 0.042 && triMaxU <= 0.098 && triMinR <= 0.14 && triMaxR >= -0.14;
          if (isFloorElev) {
            if (triMinF <= -0.15 && triMaxF >= -0.15) hasRearFloor = true;
            if (triMinF <= 0.0 && triMaxF >= 0.0) hasMidFloor = true;
            if (triMinF <= 0.3 && triMaxF >= 0.3) hasFrontFloor = true;
          }
          // Sidewall triangles span continuously along both left and right sides from f <= -0.15 to f >= 0.30
          const isWallElev = triMaxU >= 0.085 && triMinU <= 0.14;
          if (isWallElev) {
            if (triMinR <= -0.12) {
              if (triMinF <= -0.15 && triMaxF >= -0.15) hasLeftRearWall = true;
              if (triMinF <= 0.3 && triMaxF >= 0.3) hasLeftFrontWall = true;
            }
            if (triMaxR >= 0.12) {
              if (triMinF <= -0.15 && triMaxF >= -0.15) hasRightRearWall = true;
              if (triMinF <= 0.3 && triMaxF >= 0.3) hasRightFrontWall = true;
            }
          }
        } else {
          // Inverted: under-slung seat under rider, authentically floorless under dangling feet!
          if (
            triMaxF >= -0.14 &&
            triMinF <= 0.11 &&
            triMinR <= 0.14 &&
            triMaxR >= -0.14 &&
            triMinU >= -0.175 &&
            triMaxU <= -0.125
          ) {
            hasInvertedSeat = true;
          }
          if (
            triMinF > 0.14 &&
            triMaxF < 0.35 &&
            Math.abs((triMinR + triMaxR) * 0.5) < 0.09 &&
            triMaxU < -0.14
          ) {
            hasInvertedFootFloor = true;
          }
        }
      }

      expect(minEyeDist, `${spec.label} minEyeDist`).toBeGreaterThan(POV_NEAR_PLANE + 0.045);
      expect(hasTrailingCarBehind, `${spec.label} trailing car behind`).toBe(true);
      if (spec.sitDown) {
        expect(hasRearFloor, `${spec.label} rear floor f <= -0.15`).toBe(true);
        expect(hasMidFloor, `${spec.label} mid floor f ~ 0`).toBe(true);
        expect(hasFrontFloor, `${spec.label} front floor f >= 0.30`).toBe(true);
        expect(hasLeftRearWall, `${spec.label} left rear wall`).toBe(true);
        expect(hasRightRearWall, `${spec.label} right rear wall`).toBe(true);
        expect(hasLeftFrontWall, `${spec.label} left front wall`).toBe(true);
        expect(hasRightFrontWall, `${spec.label} right front wall`).toBe(true);
      } else {
        expect(hasInvertedSeat, 'inverted under-slung seat').toBe(true);
        expect(hasInvertedFootFloor, 'inverted must remain floorless under feet').toBe(false);
      }

      // Sweep extreme head-look angles and verify zero cockpit/trailing-car edges slice near plane in frustum
      let clippedEdges = 0;
      for (const yawDeg of yaws) {
        for (const pitchDeg of pitches) {
          const frame = samplePovSpline(spline, spline.totalLength * 0.14, {
            yawRad: (yawDeg * Math.PI) / 180,
            pitchRad: (pitchDeg * Math.PI) / 180,
            speedKmh: 45,
          });
          const toCam = (vi: number): [number, number, number] => {
            const o = vi * LIT_VERTEX_STRIDE;
            const ddx = mesh.vertices[o]! - frame.eye.x;
            const ddy = mesh.vertices[o + 1]! - frame.eye.y;
            const ddz = mesh.vertices[o + 2]! - frame.eye.z;
            return [
              ddx * frame.camRight.x + ddy * frame.camRight.y + ddz * frame.camRight.z,
              ddx * frame.camUp.x + ddy * frame.camUp.y + ddz * frame.camUp.z,
              ddx * frame.camForward.x + ddy * frame.camForward.y + ddz * frame.camForward.z,
            ];
          };
          for (let t = 0; t < mesh.vertexCount; t += 3) {
            const pts = [toCam(t), toCam(t + 1), toCam(t + 2)] as const;
            for (let e = 0; e < 3; e++) {
              const a = pts[e]!;
              const b = pts[(e + 1) % 3]!;
              if (a[2] < POV_NEAR_PLANE !== b[2] < POV_NEAR_PLANE) {
                const frac = (POV_NEAR_PLANE - a[2]) / (b[2] - a[2]);
                const ix = a[0] + (b[0] - a[0]) * frac;
                const iy = a[1] + (b[1] - a[1]) * frac;
                if (
                  Math.abs(ix) <= POV_NEAR_PLANE * tanHalfX &&
                  Math.abs(iy) <= POV_NEAR_PLANE * tanHalfY
                ) {
                  clippedEdges++;
                }
              }
            }
          }
        }
      }
      expect(clippedEdges, `${spec.label} near-plane frustum clips`).toBe(0);
    }
  });

  it('matches isometric Original track & vehicle palettes deterministically (zero rideId % N drift) and applies custom swatches cleanly', () => {
    // 1. Two rides of the same RideType with 'Original' (0) must match IDENTICALLY across different rideIds!
    const pairs: ReadonlyArray<[PovTrackSpline['style'], RideType]> = [
      ['steel', RideType.SteelLoopingCoaster],
      ['wood', RideType.WoodenCoaster],
      ['junior', RideType.JuniorRollerCoaster],
      ['suspended', RideType.NightTalon],
      ['wood', RideType.QuarryRunner],
      ['water', RideType.LogFlume],
      ['water', RideType.RiverRapids],
      ['transport', RideType.Monorail],
      ['single-rail', RideType.SaddleSprint],
      ['trough', RideType.AlpineSled],
      ['steel', RideType.HorizonGiant],
      ['steel', RideType.Cloudbreaker],
      ['steel', RideType.CopperCoil],
    ];
    for (const [style, rideType] of pairs) {
      const t0 = defaultTrackColors(style, 0, 0, rideType);
      const t7 = defaultTrackColors(style, 7, 0, rideType);
      const t42 = defaultTrackColors(style, 42, 0, rideType);
      expect(t0).toEqual(t7);
      expect(t0).toEqual(t42);

      const v0 = defaultVehicleColor(0, 0, rideType);
      const v7 = defaultVehicleColor(7, 0, rideType);
      const v42 = defaultVehicleColor(42, 0, rideType);
      expect(v0).toEqual(v7);
      expect(v0).toEqual(v42);
    }

    // 2. Spot-check signature isometric Original palettes (matching tools/sprites/models/coaster/families.ts & cars.ts)
    const steelTrack = defaultTrackColors('steel', 1, 0, RideType.SteelLoopingCoaster);
    expect(steelTrack.rail[0]).toBeGreaterThan(0.85); // White tubular rails
    expect(steelTrack.spine[2]).toBeGreaterThan(0.75); // Blue central box spine
    expect(defaultVehicleColor(1, 0, RideType.SteelLoopingCoaster)[0]).toBeGreaterThan(0.75); // Red car
    expect(defaultVehicleColor(1, 0, RideType.SteelLoopingCoaster)[2]).toBeLessThan(0.3);

    const woodCar = defaultVehicleColor(0, 0, RideType.WoodenCoaster);
    expect(woodCar[0]).toBeGreaterThan(0.8); // Orange PTC car
    expect(woodCar[1]).toBeGreaterThan(0.4);
    expect(woodCar[2]).toBeLessThan(0.25);

    const invTrack = defaultTrackColors('suspended', 4, 0, RideType.NightTalon);
    expect(invTrack.spine[2]).toBeGreaterThan(0.65); // Purple box spine
    expect(invTrack.spine[0]).toBeGreaterThan(0.45);
    const invCar = defaultVehicleColor(4, 0, RideType.NightTalon);
    expect(invCar[2]).toBeGreaterThan(0.65); // Purple inverted car

    const juniorTrack = defaultTrackColors('junior', 2, 0, RideType.JuniorRollerCoaster);
    expect(juniorTrack.rail[0]).toBeGreaterThan(0.85); // Yellow rails
    expect(juniorTrack.rail[1]).toBeGreaterThan(0.7);
    expect(juniorTrack.spine[1]).toBeGreaterThan(0.45); // Green spine

    const monoTrack = defaultTrackColors('transport', 5, 0, RideType.Monorail);
    expect(monoTrack.spine[0]).toBeGreaterThan(0.85); // White concrete beamway
    expect(defaultVehicleColor(5, 0, RideType.Monorail)[0]).toBeGreaterThan(0.85); // White monorail train

    // 3. Custom swatches (1 = Crimson, 2 = Lagoon, 3 = Gold) override cleanly
    const crimsonTrack = defaultTrackColors('steel', 0, 1, RideType.SteelLoopingCoaster);
    expect(crimsonTrack.rail[0]).toBeGreaterThan(0.85);
    expect(crimsonTrack.rail[1]).toBeLessThan(0.45);
    const lagoonTrack = defaultTrackColors('wood', 0, 2, RideType.WoodenCoaster);
    expect(lagoonTrack.spine[2]).toBeGreaterThan(0.7);
    expect(lagoonTrack.spine[0]).toBeLessThan(0.3);
    const goldCar = defaultVehicleColor(0, 3, RideType.SteelLoopingCoaster);
    expect(goldCar[0]).toBeGreaterThan(0.9);
    expect(goldCar[1]).toBeGreaterThan(0.7);
    expect(goldCar[2]).toBeLessThan(0.35);
  });

  it('builds full 3D water volumes for Aquarium Glass tanks, dry glass walls, stepped basins, and zero stray walls on sunken lakes', () => {
    const countByKind = (vertices: Float32Array, vertexCount: number) => {
      const counts = new Map<number, number>();
      expect(vertices.length).toBe(vertexCount * WATER_VERTEX_STRIDE);
      for (let i = 0; i < vertexCount; i++) {
        const o = i * WATER_VERTEX_STRIDE;
        for (let k = 0; k < WATER_VERTEX_STRIDE; k++) {
          expect(Number.isFinite(vertices[o + k]!)).toBe(true);
        }
        const kind = vertices[o + 6]!;
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
      }
      return counts;
    };

    const makeMap = (w: number, h: number, baseH: number) => {
      const total = w * h;
      return {
        width: w,
        height: h,
        heights: new Uint8Array(total).fill(baseH),
        slope: new Uint8Array(total),
        terrain: new Uint8Array(total),
        surface: new Uint8Array(total),
        waterLevel: new Uint8Array(total),
        ownership: new Uint8Array(total).fill(OWNED),
        sceneryElements: new Int32Array(0),
        sceneryCount: 0,
      };
    };

    // 1. Sunken lake (heights=2, waterLevel=4 surrounded by heights=4): ONLY OpenTop, ZERO vertical sides
    const sunken = makeMap(10, 10, 4);
    for (let y = 3; y <= 6; y++) {
      for (let x = 3; x <= 6; x++) {
        const idx = y * 10 + x;
        sunken.heights[idx] = 2;
        sunken.waterLevel[idx] = 4;
      }
    }
    const sunkenMesh = buildWaterMesh(sunken);
    const sunkenKinds = countByKind(sunkenMesh.vertices, sunkenMesh.vertexCount);
    expect(sunkenKinds.get(PovWaterKind.OpenTop)).toBe(16 * 6);
    expect(sunkenKinds.get(PovWaterKind.ExposedSide) ?? 0).toBe(0);
    expect(sunkenKinds.get(PovWaterKind.AquariumColumn) ?? 0).toBe(0);
    expect(sunkenKinds.get(PovWaterKind.AquariumDryGlass) ?? 0).toBe(0);

    // 2. Flooded 2x2 Aquarium Glass tank ringed on all 4 sides (8 perimeter walls, base=2, waterLevel=6)
    const aq = makeMap(10, 10, 2);
    for (let y = 4; y <= 5; y++) {
      for (let x = 4; x <= 5; x++) {
        aq.waterLevel[y * 10 + x] = 6;
      }
    }
    const glassRawId = -1 - newBarrierData(BarrierId.AquariumGlass, false, false);
    const wallList = [
      [4, 4, 2, 3, glassRawId],
      [5, 4, 2, 3, glassRawId],
      [4, 5, 2, 1, glassRawId],
      [5, 5, 2, 1, glassRawId],
      [4, 4, 2, 2, glassRawId],
      [4, 5, 2, 2, glassRawId],
      [5, 4, 2, 0, glassRawId],
      [5, 5, 2, 0, glassRawId],
    ];
    aq.sceneryElements = new Int32Array(wallList.flat());
    aq.sceneryCount = wallList.length;

    const aqMesh = buildWaterMesh(aq);
    const aqKinds = countByKind(aqMesh.vertices, aqMesh.vertexCount);
    // 4 tank top tiles + 8 underwater column quads + 8 upper dry acrylic quads, zero exposed open sides
    expect(aqKinds.get(PovWaterKind.AquariumTop)).toBe(4 * 6);
    expect(aqKinds.get(PovWaterKind.AquariumColumn)).toBe(8 * 6);
    expect(aqKinds.get(PovWaterKind.AquariumDryGlass)).toBe(8 * 6);
    expect(aqKinds.get(PovWaterKind.ExposedSide) ?? 0).toBe(0);
    // Verify tank top surface is clamped flush inside [4.04 .. 5.96] with zero outer lip overhang!
    for (let i = 0; i < aqMesh.vertexCount; i++) {
      const o = i * WATER_VERTEX_STRIDE;
      if (aqMesh.vertices[o + 6] === PovWaterKind.AquariumTop) {
        expect(aqMesh.vertices[o]!).toBeGreaterThanOrEqual(4.039);
        expect(aqMesh.vertices[o]!).toBeLessThanOrEqual(5.961);
        expect(aqMesh.vertices[o + 2]!).toBeGreaterThanOrEqual(4.039);
        expect(aqMesh.vertices[o + 2]!).toBeLessThanOrEqual(5.961);
      }
    }

    // 3. Dry Aquarium Glass tank (waterLevel all 0): still emits subtle dry acrylic glass panes, zero columns
    const dryAq = makeMap(10, 10, 2);
    dryAq.sceneryElements = new Int32Array(wallList.flat());
    dryAq.sceneryCount = wallList.length;
    const dryMesh = buildWaterMesh(dryAq);
    const dryKinds = countByKind(dryMesh.vertices, dryMesh.vertexCount);
    expect(dryKinds.get(PovWaterKind.AquariumDryGlass)).toBe(8 * 6);
    expect(dryKinds.get(PovWaterKind.AquariumColumn) ?? 0).toBe(0);
    expect(dryKinds.get(PovWaterKind.AquariumTop) ?? 0).toBe(0);

    // 4. Stepped / elevated non-aquarium water basin: emits ExposedSide vertical water faces
    const stepped = makeMap(10, 10, 2);
    stepped.waterLevel[4 * 10 + 4] = 6; // elevated water tile bordered by lower water (5,4) and 3 dry tiles
    stepped.waterLevel[4 * 10 + 5] = 4; // lower water tile bordered by 3 dry tiles
    const steppedMesh = buildWaterMesh(stepped);
    const steppedKinds = countByKind(steppedMesh.vertices, steppedMesh.vertexCount);
    expect(steppedKinds.get(PovWaterKind.OpenTop)).toBe(2 * 6);
    // Upper tile has 4 exposed edges (1 down to lower water + 3 down to dry floor); lower tile has 3 down to dry floor
    expect(steppedKinds.get(PovWaterKind.ExposedSide)).toBe(7 * 6);

    // 5. waterLayoutFingerprint invalidates immediately on AquariumGlass barrier or waterLevel changes
    const fpDry = waterLayoutFingerprint(dryAq);
    const fpNoWalls = waterLayoutFingerprint(makeMap(10, 10, 2));
    const fpWet = waterLayoutFingerprint(aq);
    expect(fpDry).not.toBe(fpNoWalls);
    expect(fpWet).not.toBe(fpDry);
  });
});

describe('coaster-pov biome horizons', () => {
  /** A flat 48×48 park painted with `material`, optionally with a central lake and palm grove. */
  function biomeMap(
    material: LandMaterial,
    opts: { lake?: boolean; palms?: boolean; perimeterWater?: boolean } = {},
  ) {
    const sim = new Simulation({ seed: 5, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const map = sim.world.map;
    map.fillFlat(4);
    map.waterLevel.fill(0);
    map.ownership.fill(OWNED);
    sim.world.economy.cash = 10_000_000;
    for (let i = 0; i < map.width * map.height; i++) {
      map.terrain[i] = terrainAppearance(material, 0);
      map.refreshTileSurface(i);
    }
    const flood = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * map.width + x;
          map.heights[i] = 2;
          map.waterLevel[i] = 4;
          map.refreshTileSurface(i);
        }
      }
    };
    if (opts.lake) flood(14, 33, 14, 33);
    if (opts.perimeterWater) flood(0, 47, 0, 1);
    if (opts.palms) {
      for (let k = 0; k < 4; k++) {
        run({ type: 'placeScenery', x: 6 + k * 3, y: 40, item: SceneryItem.PalmTree, rotation: 0 });
      }
    }
    return extractMapData(map);
  }

  const outsideVerts = (
    mesh: { vertices: Float32Array; vertexCount: number },
    w: number,
    h: number,
  ) => {
    const out: Array<{
      x: number;
      y: number;
      z: number;
      r: number;
      g: number;
      b: number;
      mat: number;
    }> = [];
    for (let i = 0; i < mesh.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      const x = mesh.vertices[o]!;
      const z = mesh.vertices[o + 2]!;
      if (x > -6 && x < w + 6 && z > -6 && z < h + 6) continue;
      out.push({
        x,
        y: mesh.vertices[o + 1]!,
        z,
        r: mesh.vertices[o + 6]!,
        g: mesh.vertices[o + 7]!,
        b: mesh.vertices[o + 8]!,
        mat: mesh.vertices[o + 9]!,
      });
    }
    return out;
  };
  const greenDominant = (v: { r: number; g: number; b: number }) =>
    v.g > v.r * 1.04 && v.g > v.b * 1.04;

  it('classifies the park perimeter, water and scenery into the six horizon biomes', () => {
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Grass))).toBe('temperate');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Meadow))).toBe('temperate');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.TundraSnow))).toBe('tundra');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Frost))).toBe('tundra');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.RoseSand))).toBe('desert');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.DesertSand, { lake: true }))).toBe('desert');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Sand))).toBe('desert');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Sand, { lake: true }))).toBe(
      'tropical-coast',
    );
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Sand, { palms: true }))).toBe(
      'tropical-coast',
    );
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Sand, { perimeterWater: true }))).toBe(
      'tropical-coast',
    );
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.SavannaGrass))).toBe('savanna');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Rock))).toBe('highland');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Basalt))).toBe('highland');
    // A bare-earth perimeter follows the park's dominant non-earth material
    const mixed = biomeMap(LandMaterial.Dirt);
    for (let y = 10; y < 38; y++) {
      for (let x = 10; x < 38; x++)
        mixed.terrain![y * 48 + x] = terrainAppearance(LandMaterial.Rock, 0);
    }
    expect(detectPovHorizonBiome(mixed)).toBe('highland');
    expect(detectPovHorizonBiome(biomeMap(LandMaterial.Dirt))).toBe('temperate');
  });

  it('keeps the temperate countryside horizon byte-identical to the PR #352 rolling green hills', () => {
    const map = biomeMap(LandMaterial.Grass);
    const auto = buildTerrainMesh(map);
    const explicit = buildTerrainMesh(map, true, 'temperate');
    expect(auto.vertexCount).toBe(explicit.vertexCount);
    expect(Array.from(auto.vertices.subarray(0, auto.vertexCount * LIT_VERTEX_STRIDE))).toEqual(
      Array.from(explicit.vertices.subarray(0, explicit.vertexCount * LIT_VERTEX_STRIDE)),
    );
    const outside = outsideVerts(auto, 48, 48);
    const hills = outside.filter((v) => v.mat === PovMaterial.Terrain);
    expect(hills.length).toBeGreaterThan(1000);
    expect(outside.some((v) => v.mat === PovMaterial.Countryside)).toBe(false);
    expect(hills.filter(greenDominant).length / hills.length).toBeGreaterThan(0.6);
    expect(outside.filter((v) => v.mat === PovMaterial.Foliage).length).toBeGreaterThan(1000);
    // The exported elevation helper still matches the PR #352 formula for temperate parks
    expect(countrysideElevationAt3D(map, -60, 24)).toBe(
      countrysideElevationAt3D(map, -60, 24, 'temperate'),
    );
  });

  it('builds snowy alpine peaks with zero green horizon vertices around tundra parks', () => {
    const map = biomeMap(LandMaterial.TundraSnow);
    const outside = outsideVerts(buildTerrainMesh(map), 48, 48);
    const ground = outside.filter((v) => v.mat === PovMaterial.Countryside);
    expect(ground.length).toBeGreaterThan(20_000);
    expect(ground.filter(greenDominant)).toEqual([]);
    expect(outside.some((v) => v.mat === PovMaterial.Foliage)).toBe(false);
    const ys = ground.map((v) => v.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(18);
    // Mostly bright snow with blue-white balance; some dark exposed granite on steep faces
    const snow = ground.filter((v) => v.r > 0.75 && v.b >= v.g && v.g >= v.r - 0.01);
    expect(snow.length / ground.length).toBeGreaterThan(0.5);
    expect(ground.some((v) => v.r < 0.45 && v.g < 0.45 && v.b < 0.5)).toBe(true);
    // Seamless boundary: inner ring sits at the park skirt height
    const skirt = ground.filter((v) => Math.min(Math.abs(v.x), Math.abs(v.z)) < 0.01);
    for (const v of skirt) expect(v.y).toBeCloseTo(ground[0]!.y, 0);
  });

  it('builds warm sand dunes and terracotta red-rock mesas around desert parks', () => {
    const map = biomeMap(LandMaterial.RoseSand);
    const ground = outsideVerts(buildTerrainMesh(map), 48, 48).filter(
      (v) => v.mat === PovMaterial.Countryside,
    );
    expect(ground.filter(greenDominant)).toEqual([]);
    for (const v of ground) {
      expect(v.r).toBeGreaterThan(v.g);
      expect(v.g).toBeGreaterThan(v.b);
    }
    // Flat-topped mesas: many vertices sit at least 8 tiles above the skirt
    const skirtY = Math.min(...ground.map((v) => v.y));
    expect(ground.filter((v) => v.y - skirtY > 8).length).toBeGreaterThan(500);
  });

  it('moves the tropical ocean plane out of the lit terrain into an open-sea water mesh', () => {
    const map = biomeMap(LandMaterial.Sand, { lake: true });
    const terrain = buildTerrainMesh(map);
    const { land, sea } = splitOceanFromLitMesh(terrain);
    expect(sea.vertexCount).toBeGreaterThan(500);
    expect(land.vertexCount + sea.vertexCount).toBe(terrain.vertexCount);
    for (let i = 0; i < land.vertexCount; i++) {
      expect(land.vertices[i * LIT_VERTEX_STRIDE + 9]).not.toBe(PovMaterial.Ocean);
    }
    const seaY = sea.vertices[1]!;
    for (let i = 0; i < sea.vertexCount; i++) {
      expect(sea.vertices[i * WATER_VERTEX_STRIDE + 1]).toBe(seaY);
      expect(sea.vertices[i * WATER_VERTEX_STRIDE + 6]).toBe(PovWaterKind.OpenSea);
    }
    // Parks without a sea keep their mesh untouched
    const inland = buildTerrainMesh(biomeMap(LandMaterial.Grass, {}));
    expect(splitOceanFromLitMesh(inland).land).toBe(inland);
  });

  it('surrounds tropical-coast parks with a beach, a turquoise ocean plane and jungle islands', () => {
    const map = biomeMap(LandMaterial.Sand, { lake: true });
    const outside = outsideVerts(buildTerrainMesh(map), 48, 48);
    const ocean = outside.filter((v) => v.mat === PovMaterial.Ocean);
    expect(ocean.length).toBeGreaterThan(500);
    const seaY = ocean[0]!.y;
    for (const v of ocean) {
      expect(v.y).toBe(seaY);
      expect(v.b).toBeGreaterThan(v.r);
      expect(v.g).toBeGreaterThan(v.r);
    }
    const ground = outside.filter((v) => v.mat === PovMaterial.Countryside);
    // Island summits rise well above the sea with green jungle slopes; zero English pasture
    const islandTops = ground.filter((v) => v.y > seaY + 6);
    expect(islandTops.length).toBeGreaterThan(50);
    expect(ground.filter((v) => v.y > seaY + 1 && greenDominant(v)).length).toBeGreaterThan(200);
    expect(outside.some((v) => v.mat === PovMaterial.Terrain)).toBe(false);
    // Every green-dominant vertex is island jungle, never the beach ring next to the park
    for (const v of ground.filter(greenDominant)) {
      expect(Math.max(Math.abs(v.x - 24), Math.abs(v.z - 24))).toBeGreaterThan(60);
    }
  });

  it('builds golden savanna plains and dark highland crags', () => {
    const savanna = outsideVerts(
      buildTerrainMesh(biomeMap(LandMaterial.SavannaGrass)),
      48,
      48,
    ).filter((v) => v.mat === PovMaterial.Countryside);
    expect(savanna.filter(greenDominant)).toEqual([]);
    const golden = savanna.filter((v) => v.r > v.g && v.g > v.b && v.r > 0.55);
    expect(golden.length / savanna.length).toBeGreaterThan(0.6);

    const highland = outsideVerts(buildTerrainMesh(biomeMap(LandMaterial.Rock)), 48, 48).filter(
      (v) => v.mat === PovMaterial.Countryside,
    );
    const ys = highland.map((v) => v.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(12);
    const meanLum =
      highland.reduce((s, v) => s + 0.3 * v.r + 0.59 * v.g + 0.11 * v.b, 0) / highland.length;
    expect(meanLum).toBeLessThan(0.45);
  });

  it('plants biome-matched distant foliage outside the park (never trees on the open sea)', () => {
    const kindsOutside = (map: ReturnType<typeof biomeMap>) => {
      const snapshot = createSnapshot({
        guests: 1,
        staff: 1,
        vehicles: 1,
        litter: 1,
        mapTiles: map.width * map.height,
      });
      const scene = povWorldModels.buildStaticAndInstancedScene(map, snapshot);
      const kinds = new Map<string, Array<{ wx: number; wy: number; wz: number }>>();
      for (const [kind, list] of scene.instanced.foliage) {
        const out = list.filter((p) => p.wx < -1 || p.wx > 49 || p.wz < -1 || p.wz > 49);
        if (out.length > 0) kinds.set(kind, out);
      }
      return kinds;
    };
    const temperate = kindsOutside(biomeMap(LandMaterial.Grass));
    expect([...temperate.keys()].sort()).toEqual(['autumn', 'birch', 'conifer', 'oak']);
    expect([...kindsOutside(biomeMap(LandMaterial.TundraSnow)).keys()]).toEqual(['snow-conifer']);
    expect([...kindsOutside(biomeMap(LandMaterial.SavannaGrass)).keys()]).toEqual(['acacia']);
    expect([...kindsOutside(biomeMap(LandMaterial.Rock)).keys()]).toEqual(['conifer']);
    const desertKinds = [...kindsOutside(biomeMap(LandMaterial.RoseSand)).keys()];
    for (const k of desertKinds) expect(['cactus', 'palm']).toContain(k);

    const tropicalMap = biomeMap(LandMaterial.Sand, { lake: true });
    const tropical = kindsOutside(tropicalMap);
    expect([...tropical.keys()]).toEqual(['palm']);
    const skirtGround = countrysideElevationAt3D(tropicalMap, -0.5, 24, 'tropical-coast');
    const sea = skirtGround - POV_TROPICAL_SEA_DROP;
    for (const p of tropical.get('palm')!) expect(p.wy).toBeGreaterThan(sea + 0.1);
  });
});

describe('buildWaterField', () => {
  const makeMap = (w: number, h: number, baseH: number) => {
    const total = w * h;
    return {
      width: w,
      height: h,
      heights: new Uint8Array(total).fill(baseH),
      slope: new Uint8Array(total),
      terrain: new Uint8Array(total),
      surface: new Uint8Array(total),
      waterLevel: new Uint8Array(total),
      ownership: new Uint8Array(total).fill(OWNED),
      sceneryElements: new Int32Array(0),
      sceneryCount: 0,
    };
  };

  it('stores surface height and depth over a lake and a negative depth on its banks', () => {
    const map = makeMap(8, 8, 4);
    for (let y = 2; y <= 5; y++) {
      for (let x = 2; x <= 5; x++) {
        map.heights[y * 8 + x] = 1;
        map.waterLevel[y * 8 + x] = 4;
      }
    }
    const field = buildWaterField(map as unknown as Parameters<typeof buildWaterField>[0]);
    const sub = WATER_FIELD_SUBDIV;
    expect(field.hasWater).toBe(true);
    expect(field.width).toBe(8 * sub);
    const at = (wx: number, wz: number) => {
      const o = (Math.floor(wz * sub) * field.width + Math.floor(wx * sub)) * 2;
      return [field.data[o]!, field.data[o + 1]!] as const;
    };
    const [surf, depth] = at(3.5, 3.5);
    expect(surf).toBeGreaterThan(0);
    expect(depth).toBeGreaterThan(0.5);
    // Dry bank next to the lake borrows the lake surface and sits above it
    const [bankSurf, bankDepth] = at(1.5, 3.5);
    expect(bankSurf).toBeCloseTo(surf, 5);
    expect(bankDepth).toBeLessThan(0);
    // Far inland: no water surface at all
    expect(at(0.1, 0.1)[0]).toBe(WATER_FIELD_NO_SURFACE);
  });

  it('reports no water on a dry map', () => {
    const field = buildWaterField(
      makeMap(4, 4, 2) as unknown as Parameters<typeof buildWaterField>[0],
    );
    expect(field.hasWater).toBe(false);
    expect(field.data[0]).toBe(WATER_FIELD_NO_SURFACE);
  });
});
