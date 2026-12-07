import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { SCENERY_CATALOG, SceneryItem } from '../sim/map/scenery';
import { OWNED, PathFlag } from '../sim/map/tile-map';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { ANIMAL_PRESENTATIONS } from '../sim/zoo/animal-presentation';
import { spawnAnimal } from '../sim/zoo/animal-placement';
import { AnimalSex } from '../sim/zoo/animal-store';
import { BarrierId } from '../sim/zoo/barriers';
import { SPECIES_BY_ID } from '../sim/zoo/species';
import { extractMapData } from '../worker/map-data';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { LIT_VERTEX_STRIDE } from './coaster-pov-mesh';
import { povWorldModels } from './coaster-pov-models';

describe('coaster-pov-models', () => {
  it('provides 100% 3D coverage across scenery, non-track rides/stalls/facilities, and zoo animals', () => {
    for (const def of SCENERY_CATALOG) {
      expect(povWorldModels.has3dScenery(def.sprite), `missing 3D scenery: ${def.sprite}`).toBe(
        true,
      );
    }

    for (const def of Object.values(RIDE_CATALOG)) {
      if (def.usesTrack) continue;
      expect(povWorldModels.has3dRide(def.id), `missing 3D ride: ${def.name}`).toBe(true);
    }

    for (const { id } of ANIMAL_PRESENTATIONS) {
      const packed = id << 16;
      expect(povWorldModels.has3dAnimal(packed)).toBe(true);
    }
  });

  it('builds finite static & animated dynamic 3D world geometry for trees, landmarks, flat rides, towers, stalls, lamps, barriers, and zoo animals', () => {
    const sim = new Simulation({ seed: 31, width: 48, height: 48 });
    const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      sim.enqueue(cmd);
      sim.applyPendingCommands();
    };
    const { world } = sim;
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 10_000_000;
    world.scenario.zoo = { enabled: true };
    for (const def of Object.values(RIDE_CATALOG)) {
      world.research.unlocked.add(def.id);
    }

    // Flat rides, modular towers & stalls
    run({ type: 'createRide', rideType: RideType.FerrisWheel, x: 10, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.MerryGoRound, x: 16, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.SwingingShip, x: 22, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.ObservationTower, x: 28, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.LaunchedFreefall, x: 32, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.RotoDrop, x: 38, y: 10, dir: 0 });
    run({ type: 'createRide', rideType: RideType.BurgerStall, x: 10, y: 18, dir: 1 });
    run({ type: 'createRide', rideType: RideType.BalloonStall, x: 12, y: 18, dir: 1 });
    run({ type: 'createRide', rideType: RideType.Toilets, x: 14, y: 18, dir: 1 });

    // Path with lamp, bench, bin & shelter
    run({ type: 'placePath', x: 10, y: 20, z: 4 });
    run({ type: 'placePath', x: 11, y: 20, z: 4 });
    const pIdx0 = 20 * world.map.width + 10;
    for (let el = world.map.firstElement(pIdx0); el >= 0; el = world.map.nextElement(el)) {
      world.map.elFlags[el] |= PathFlag.Lamp | PathFlag.Bench | PathFlag.Bin;
    }
    const pIdx1 = 20 * world.map.width + 11;
    for (let el = world.map.firstElement(pIdx1); el >= 0; el = world.map.nextElement(el)) {
      world.map.elFlags[el] |= PathFlag.Shelter;
    }

    // Base trees, landmarks & themed structures
    for (const [x, y, item] of [
      [6, 6, SceneryItem.Conifer],
      [7, 6, SceneryItem.OakTree],
      [8, 6, SceneryItem.BirchTree],
      [9, 6, SceneryItem.AutumnTree],
      [10, 6, SceneryItem.BlossomTree],
      [11, 6, SceneryItem.TopiaryTree],
      [12, 6, SceneryItem.PalmTree],
      [13, 6, SceneryItem.CactusTree],
      [14, 6, SceneryItem.Shrub],
      [15, 6, SceneryItem.FlowerBed],
      [16, 6, SceneryItem.TieredFountain],
      [6, 26, 2104 as SceneryItem], // Pyramid of the Dawn
      [12, 26, 1904 as SceneryItem], // Frostspire Palace
    ] as const) {
      run({ type: 'placeScenery', x, y, item, rotation: 0 });
    }

    // Zoo enclosure with mixed barriers & live animals
    for (let x = 22; x <= 28; x++) {
      run({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.Wood },
      });
      run({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 28, edge: 1, barrierId: BarrierId.Glass },
      });
    }
    for (let y = 24; y <= 28; y++) {
      run({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 22, y, edge: 2, barrierId: BarrierId.ChainLink },
      });
      run({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 28, y, edge: 0, barrierId: BarrierId.Concrete },
      });
    }
    const exId = world.exhibits.exhibitOf(world.map.index(25, 26));
    expect(exId).toBeGreaterThan(0);
    spawnAnimal(world, SPECIES_BY_ID[0]!, exId, world.map.index(24, 26), AnimalSex.Male, 0); // Lion
    spawnAnimal(world, SPECIES_BY_ID[2]!, exId, world.map.index(25, 26), AnimalSex.Female, 0); // Elephant
    spawnAnimal(world, SPECIES_BY_ID[3]!, exId, world.map.index(26, 26), AnimalSex.Female, 0); // Giraffe

    for (let t = 0; t < 20; t++) sim.step();

    const map = extractMapData(world.map);
    const snapshot = createSnapshot({
      guests: 64,
      staff: 16,
      vehicles: 32,
      litter: 16,
      mapTiles: map.width * map.height,
    });
    writeSnapshot(world, snapshot);

    const fp1 = povWorldModels.staticPropsFingerprint(map, snapshot);
    const staticMesh = povWorldModels.buildStaticPropsMesh(map, snapshot);
    expect(staticMesh.vertexCount).toBeGreaterThan(15_000);
    expect(staticMesh.vertices.length).toBe(staticMesh.vertexCount * LIT_VERTEX_STRIDE);

    const dynMesh = povWorldModels.buildDynamicPropsMesh(
      snapshot,
      map,
      { x: 20, y: 4, z: 20 },
      1.2,
    );
    expect(dynMesh.vertexCount).toBeGreaterThan(3_000);
    expect(dynMesh.vertices.length).toBe(dynMesh.vertexCount * LIT_VERTEX_STRIDE);

    // Spot-check finiteness, normals, and RGB bounds on both static & dynamic buffers
    for (const mesh of [staticMesh, dynMesh]) {
      const step = Math.max(1, Math.floor(mesh.vertexCount / 500));
      for (let v = 0; v < mesh.vertexCount; v += step) {
        const o = v * LIT_VERTEX_STRIDE;
        for (let k = 0; k < LIT_VERTEX_STRIDE; k++) {
          expect(Number.isFinite(mesh.vertices[o + k]!)).toBe(true);
        }
        const nLen = Math.hypot(
          mesh.vertices[o + 3]!,
          mesh.vertices[o + 4]!,
          mesh.vertices[o + 5]!,
        );
        expect(nLen).toBeCloseTo(1, 2);
        expect(mesh.vertices[o + 6]!).toBeGreaterThanOrEqual(0);
        expect(mesh.vertices[o + 6]!).toBeLessThanOrEqual(1);
        expect(mesh.vertices[o + 7]!).toBeGreaterThanOrEqual(0);
        expect(mesh.vertices[o + 7]!).toBeLessThanOrEqual(1);
        expect(mesh.vertices[o + 8]!).toBeGreaterThanOrEqual(0);
        expect(mesh.vertices[o + 8]!).toBeLessThanOrEqual(1);
      }
    }

    // Advancing ticks without layout edits must keep static fingerprint stable (zero per-frame rebuild!)
    sim.step();
    writeSnapshot(world, snapshot);
    expect(povWorldModels.staticPropsFingerprint(map, snapshot)).toBe(fp1);

    // Placing a new tree must invalidate the static fingerprint
    run({ type: 'placeScenery', x: 5, y: 5, item: SceneryItem.Conifer, rotation: 0 });
    const map2 = extractMapData(world.map);
    expect(povWorldModels.staticPropsFingerprint(map2, snapshot)).not.toBe(fp1);
  });

  it('breaks the grid in tree groves with organic jitter, companion understory, and path clearance', () => {
    const buildWithTrees = (coords: Array<[number, number]>, pathY?: number) => {
      const sim = new Simulation({ seed: 41, width: 32, height: 32 });
      const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
        sim.enqueue(cmd);
        sim.applyPendingCommands();
      };
      sim.world.map.fillFlat(4);
      sim.world.map.waterLevel.fill(0);
      sim.world.map.ownership.fill(OWNED);
      sim.world.economy.cash = 1_000_000;
      if (pathY !== undefined) {
        for (let x = 4; x <= 26; x++) {
          run({ type: 'placePath', x, y: pathY, z: 4 });
        }
      }
      for (const [x, y] of coords) {
        run({ type: 'placeScenery', x, y, item: SceneryItem.Conifer, rotation: 0 });
      }
      const map = extractMapData(sim.world.map);
      const snapshot = createSnapshot({
        guests: 16,
        staff: 4,
        vehicles: 8,
        litter: 8,
        mapTiles: map.width * map.height,
      });
      writeSnapshot(sim.world, snapshot);
      return povWorldModels.buildStaticPropsMesh(map, snapshot);
    };

    // 4 widely isolated trees (no grove companions) vs 4 grove trees (2-tile spacing, triggers companion trees!)
    const loneMesh = buildWithTrees([
      [6, 6],
      [16, 6],
      [6, 16],
      [16, 16],
    ]);
    const groveMesh = buildWithTrees([
      [10, 10],
      [12, 10],
      [10, 12],
      [12, 12],
    ]);
    expect(groveMesh.vertexCount).toBeGreaterThan(loneMesh.vertexCount * 1.6);

    // Grove adjacent to a footpath at y = 13 must keep all tree trunk bases clear of the path tile [13..14)
    const pathBorderMesh = buildWithTrees(
      [
        [10, 10],
        [12, 10],
        [10, 12],
        [12, 12],
      ],
      13,
    );
    const groundY = 4 * 0.25;
    for (let v = 0; v < pathBorderMesh.vertexCount; v++) {
      const o = v * LIT_VERTEX_STRIDE;
      const py = pathBorderMesh.vertices[o + 1]!;
      const pz = pathBorderMesh.vertices[o + 2]!;
      // Check trunk bases near ground level never sit inside the footpath tile strip [13.05, 13.95]
      if (py < groundY + 0.15) {
        expect(pz < 13.05 || pz > 13.95).toBe(true);
      }
    }
  });

  it('emits intact solid root-flared trunks (never triangle-pruned) and leafy crowns for every deciduous, evergreen, and flowering tree species', () => {
    const items = [
      SceneryItem.Conifer,
      SceneryItem.OakTree,
      SceneryItem.BirchTree,
      SceneryItem.AutumnTree,
      SceneryItem.BlossomTree,
      SceneryItem.TopiaryTree,
    ] as const;
    const groundY = 4 * 0.25;

    for (const item of items) {
      const sim = new Simulation({ seed: 53, width: 24, height: 24 });
      sim.world.map.fillFlat(4);
      sim.world.map.waterLevel.fill(0);
      sim.world.map.ownership.fill(OWNED);
      sim.world.economy.cash = 1_000_000;
      sim.enqueue({ type: 'placeScenery', x: 12, y: 12, item, rotation: 0 });
      sim.applyPendingCommands();

      const map = extractMapData(sim.world.map);
      const snapshot = createSnapshot({
        guests: 8,
        staff: 2,
        vehicles: 4,
        litter: 4,
        mapTiles: map.width * map.height,
      });
      writeSnapshot(sim.world, snapshot);
      const mesh = povWorldModels.buildStaticPropsMesh(map, snapshot);

      let lowerBaseVerts = 0;
      let canopyVerts = 0;
      for (let v = 0; v < mesh.vertexCount; v++) {
        const o = v * LIT_VERTEX_STRIDE;
        const py = mesh.vertices[o + 1]!;
        const mat = mesh.vertices[o + 9]!;
        const nLen = Math.hypot(
          mesh.vertices[o + 3]!,
          mesh.vertices[o + 4]!,
          mesh.vertices[o + 5]!,
        );
        expect(nLen).toBeCloseTo(1, 2);
        if (py < groundY + 0.35 && mat !== 8) lowerBaseVerts++;
        if (mat === 8) canopyVerts++;
      }
      // Solid intact root-flared trunk / stone urn base + lush multi-cluster foliage crown
      expect(lowerBaseVerts, `solid trunk/base verts for scenery ${item}`).toBeGreaterThanOrEqual(
        18,
      );
      expect(canopyVerts, `foliage canopy verts for scenery ${item}`).toBeGreaterThanOrEqual(120);
    }
  });
});
