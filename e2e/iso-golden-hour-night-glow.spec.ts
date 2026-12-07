import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { TICKS_PER_NIGHT_CYCLE } from '../src/render/night-lighting';
import { SAVE_VERSION, serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { Simulation } from '../src/sim/core/simulation';
import { GuestState } from '../src/sim/guests/guest-store';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import {
  LandMaterial,
  PathStyle,
  TerrainEdgeStyle,
  terrainAppearance,
} from '../src/sim/map/styles';
import { ElementType, PathFlag } from '../src/sim/map/tile-map';
import { RideState } from '../src/sim/rides/ride-store';
import { repairRideSlot } from '../src/sim/rides/ride-maintenance';
import { RideType } from '../src/sim/rides/ride-types';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

const CAPTURE_DIR = process.env.LIGHTING_CAPTURE_DIR || '';
const CAPTURE_MODE = process.env.LIGHTING_CAPTURE_MODE || '';

function tickForHour(hour: number): number {
  return Math.round((((((hour - 8) / 24) % 1) + 1) % 1) * TICKS_PER_NIGHT_CYCLE);
}

/**
 * Rich showcase park with pathway lamps, themed lanterns, open stalls, open Carousel,
 * Ferris Wheel, Circus, running Wooden & Steel Coasters, Savanna Zoo, and an Aquarium tank
 * with Orcas, Dolphins, Sharks, and Manta Rays.
 */
function buildLightingShowcasePark(targetTick: number) {
  const world = flatWorld(46, 8821);
  const sim = new Simulation(world);
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) {
    world.map.terrain[i] = terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural);
    world.map.refreshTile(i);
  }
  world.economy.cash = 10_000_000;
  for (const id of [
    RideType.WoodenCoaster,
    RideType.SteelLoopingCoaster,
    RideType.MerryGoRound,
    RideType.FerrisWheel,
    RideType.Circus,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
    RideType.SouvenirStall,
    RideType.Toilets,
    RideType.InformationKiosk,
  ]) {
    world.research.unlocked.add(id);
  }

  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });

  // Rolling hills framing the park
  run({ type: 'raiseLand', x: 1, y: 7, width: 4, height: 13 });
  run({ type: 'raiseLand', x: 2, y: 8, width: 3, height: 11 });
  run({ type: 'raiseLand', x: 6, y: 4, width: 9, height: 5 });
  run({ type: 'raiseLand', x: 7, y: 5, width: 7, height: 3 });
  run({ type: 'raiseLand', x: 5, y: 31, width: 8, height: 7 });
  run({ type: 'raiseLand', x: 6, y: 32, width: 6, height: 5 });
  run({ type: 'raiseLand', x: 32, y: 26, width: 6, height: 7 });
  run({ type: 'raiseLand', x: 33, y: 27, width: 4, height: 5 });

  // Natural + masonry cliff terrace
  for (let y = 7; y <= 10; y++) {
    for (let x = 16; x <= 20; x++) {
      const idx = world.map.index(x, y);
      world.map.setTileElevation(idx, baseH + 4, 0);
      const edge = x >= 19 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural;
      world.map.terrain[idx] = terrainAppearance(LandMaterial.Grass, 0, edge);
      world.map.refreshTileSurface(idx);
    }
  }

  const paintRect = (x0: number, y0: number, x1: number, y1: number, mat: LandMaterial) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        world.map.terrain[idx] = terrainAppearance(mat, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  };

  // Scenic lake (west)
  run({ type: 'lowerLand', x: 5, y: 11, width: 10, height: 9 });
  run({ type: 'lowerLand', x: 6, y: 12, width: 8, height: 7 });
  for (let y = 11; y <= 20; y++) {
    for (let x = 5; x <= 14; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! < baseH) {
        world.map.waterLevel[idx] = baseH;
        world.map.terrain[idx] = terrainAppearance(LandMaterial.Sand, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  }

  // Main promenade & side paths (note: row(y, x0, x1))
  const promenade: Array<[number, number]> = [
    ...row(21, 15, 30),
    ...row(22, 16, 29),
    ...row(30, 19, 29),
    [16, 15],
    [16, 16],
    [16, 17],
    [16, 18],
    [16, 19],
    [16, 20],
    [29, 23],
    [29, 24],
    [29, 25],
    [29, 26],
    [29, 27],
    [29, 28],
    [29, 29],
    [19, 23],
    [19, 24],
    [19, 25],
    [19, 26],
    [19, 27],
    [19, 28],
    [19, 29],
    [18, 30],
    [17, 30],
    [16, 30],
    [15, 30],
    [15, 31],
    [15, 32],
    [15, 33],
  ];
  layPath(world, promenade);
  setParkEntrance(world, 15, 33);

  for (const [px, py] of promenade) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      if (px === 16 && py <= 20) {
        world.map.pathStyle[el] = PathStyle.Boardwalk;
      } else if (py === 21 && px >= 16 && px <= 22) {
        world.map.pathStyle[el] = PathStyle.CrazyPaving;
      } else if (py === 22 && px >= 16 && px <= 21) {
        world.map.pathStyle[el] = PathStyle.Brick;
      } else if (py === 21 || py === 22) {
        world.map.pathStyle[el] = PathStyle.Tarmac;
      } else {
        world.map.pathStyle[el] = PathStyle.CrazyPaving;
      }
      // Lined intact streetlamps along promenades & lakeside boardwalk
      if (py === 21 && px >= 16 && px <= 28 && px % 2 === 1) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      } else if (py === 21 && px >= 18 && px <= 26 && px % 2 === 0) {
        world.map.elFlags[el] |= PathFlag.Bench;
      }
      if (py === 30 && (px === 20 || px === 23 || px === 26 || px === 28)) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      }
      if (px === 16 && (py === 16 || py === 19)) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      }
      if (px === 29 && (py === 24 || py === 27)) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      }
      if (py === 22 && (px === 17 || px === 20 || px === 24)) {
        world.map.elFlags[el] |= PathFlag.Bin;
      }
    }
  }

  // Elevated overhead bridge over Aquarium
  const connectY = 0b00001010;
  for (let y = 23; y <= 29; y++) {
    const el = world.map.addElement(
      world.map.index(22, y),
      ElementType.Path,
      baseH + 4,
      baseH + 6,
      connectY,
      0,
    );
    if (el >= 0) world.map.pathStyle[el] = PathStyle.Tarmac;
  }

  // Wooden Coaster + Steel Looping Coaster (testing/open & running with lit trains!)
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 29, y: 11, dir: 0 });
  const coasterId = world.rides.slotToId[0]!;
  const plan = planDesign(briar, coasterId, { x: 29, y: 11, level: baseH, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId: coasterId, state: RideState.Testing });

  const shuttle = BUILTIN_DESIGNS.find((d) => d.name === 'Flashpoint Shuttle')!;
  run({ type: 'createRide', rideType: shuttle.rideType, x: 18, y: 3, dir: 0 });
  const steelId = world.rides.slotToId[1]!;
  const steelPlan = planDesign(shuttle, steelId, { x: 18, y: 3, level: baseH, dir: 0 });
  for (const cmd of steelPlan.commands) run(cmd);
  run({ type: 'setRideState', rideId: steelId, state: RideState.Testing });

  // Open Stalls along the promenade
  const stallSpecs: Array<[RideType, number, number, number]> = [
    [RideType.BurgerStall, 18, 20, 1],
    [RideType.DrinkStall, 22, 20, 1],
    [RideType.IceCreamStall, 24, 20, 1],
    [RideType.Toilets, 26, 20, 1],
    [RideType.InformationKiosk, 28, 20, 1],
    [RideType.SouvenirStall, 24, 23, 3],
  ];
  for (const [rideType, x, y, dir] of stallSpecs) {
    const before = world.rides.count;
    run({ type: 'createRide', rideType, x, y, dir });
    if (world.rides.count > before) {
      const slot = world.rides.count - 1;
      world.rides.cols.state[slot] = RideState.Open;
    }
  }

  // Open Fairground Classics: Merry-Go-Round (Carousel), Ferris Wheel, Circus
  const placeOpenFlatRide = (
    rideType: RideType,
    x: number,
    y: number,
    dir: number,
    entX: number,
    entY: number,
    exX: number,
    exY: number,
  ) => {
    const before = world.rides.count;
    run({ type: 'createRide', rideType, x, y, dir });
    if (world.rides.count > before) {
      const slot = world.rides.count - 1;
      const id = world.rides.slotToId[slot]!;
      run({ type: 'placeRideEntrance', rideId: id, x: entX, y: entY });
      run({ type: 'placeRideExit', rideId: id, x: exX, y: exY });
      world.rides.cols.state[slot] = RideState.Open;
    }
  };
  // Merry-Go-Round (3x3 at 23..25, 16..18)
  placeOpenFlatRide(RideType.MerryGoRound, 24, 17, 0, 24, 19, 25, 19);
  // Ferris Wheel (1x4 at 18, 15..18)
  placeOpenFlatRide(RideType.FerrisWheel, 18, 16, 0, 19, 17, 17, 17);
  // Circus (3x3 at 21..23, 12..14)
  placeOpenFlatRide(RideType.Circus, 22, 13, 0, 22, 15, 23, 15);

  // Trees, flowers & themed lanterns
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    [4, 11, SceneryItem.Conifer],
    [5, 13, SceneryItem.OakTree],
    [4, 15, SceneryItem.Conifer],
    [6, 17, SceneryItem.OakTree],
    [13, 11, SceneryItem.OakTree],
    [15, 12, SceneryItem.BirchTree],
    [15, 14, SceneryItem.BlossomTree],
    [15, 16, SceneryItem.AutumnTree],
    [15, 18, SceneryItem.OakTree],
    [14, 20, SceneryItem.Conifer],
    [9, 21, SceneryItem.BlossomTree],
    [11, 21, SceneryItem.BirchTree],
    [13, 21, SceneryItem.AutumnTree],
    [17, 19, SceneryItem.TikiTorchStand],
    [20, 19, SceneryItem.TikiTorchStand],
    [25, 19, SceneryItem.FrozenLanternPost],
    [27, 22, SceneryItem.TieredFountain],
    [17, 23, SceneryItem.FlowerBed],
    [18, 23, SceneryItem.OakTree],
    [20, 24, SceneryItem.FrozenLanternPost],
    [29, 22, SceneryItem.TikiTorchStand],
    [30, 27, SceneryItem.OakTree],
    [32, 28, SceneryItem.Conifer],
    [31, 30, SceneryItem.AutumnTree],
    [33, 26, SceneryItem.OakTree],
    [27, 32, SceneryItem.Conifer],
    [24, 33, SceneryItem.OakTree],
    [18, 33, SceneryItem.Conifer],
    [12, 31, SceneryItem.OakTree],
  ];
  for (const [sx, sy, item] of scenerySpots) {
    const idx = world.map.index(sx, sy);
    if ((world.map.waterLevel[idx] ?? 0) > world.map.heights[idx]!) continue;
    placeScenery(world.map, sx, sy, item, 0);
  }

  // Savanna Zoo Exhibit (south-west)
  act({
    type: 'paintBiome',
    x0: 8,
    y0: 24,
    x1: 14,
    y1: 29,
    material: LandMaterial.SavannaGrass,
  });
  for (let x = 8; x <= 14; x++) {
    act({ type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x, y: 29, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = 24; y <= 29; y++) {
    act({ type: 'placeBarrier', x: 8, y, edge: 2, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x: 14, y, edge: 0, barrierId: BarrierId.Glass });
  }
  act({ type: 'setGate', x: 14, y: 27, edge: 0, gate: true, open: false });

  // Deep-Water Aquarium Glass Tank (south-east, x=21..28, y=24..29, waterLevel=6)
  paintRect(21, 24, 28, 29, LandMaterial.Sand);
  for (let x = 21; x <= 28; x++) {
    act({ type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 29, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 24; y <= 29; y++) {
    act({ type: 'placeBarrier', x: 21, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 28, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }
  for (let step = 0; step < 4; step++) {
    run({ type: 'raiseWater', x: 24, y: 26, width: 1, height: 1 });
  }
  refreshExhibits(world);

  const zooId = world.exhibits.exhibitOf(world.map.index(10, 26));
  const tankId = world.exhibits.exhibitOf(world.map.index(25, 26));

  placeScenery(world.map, 20, 27, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 20, 28, SceneryItem.WaterFilter, 0);

  const placeAnimalAt = (
    speciesId: number,
    exhibitId: number,
    x: number,
    y: number,
    zLevels: number,
    sex: AnimalSex,
    pose: number,
    heading: number,
  ) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(world, SPECIES_BY_ID[speciesId]!, exhibitId, tile, sex, 0);
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    world.animals.cols.z[slot] = Math.round(zLevels * Z_STEP);
    world.animals.cols.state[slot] = pose;
    world.animals.cols.heading[slot] = heading;
    world.animals.cols.happiness[slot] = 245;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.hunger[slot] = 225;
  };
  placeAnimalAt(0, zooId, 10.2, 27.4, baseH, AnimalSex.Male, AnimalPoseState.Idle, 0);
  placeAnimalAt(3, zooId, 13.0, 26.8, baseH, AnimalSex.Male, AnimalPoseState.Idle, 2);

  placeAnimalAt(20, tankId, 25.2, 27.5, 5.5, AnimalSex.Female, AnimalPoseState.Playing, 0);
  placeAnimalAt(20, tankId, 23.6, 28.2, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 1);
  placeAnimalAt(21, tankId, 25.8, 28.4, 4.4, AnimalSex.Male, AnimalPoseState.Walking, 0);
  placeAnimalAt(21, tankId, 26.6, 26.4, 4.7, AnimalSex.Female, AnimalPoseState.Walking, 2);
  placeAnimalAt(22, tankId, 27.3, 28.0, 3.6, AnimalSex.Male, AnimalPoseState.Stalking, 0);
  placeAnimalAt(23, tankId, 26.8, 25.4, 3.8, AnimalSex.Female, AnimalPoseState.Playing, 1);

  if (hireStaff(world, StaffKind.Zookeeper)) {
    const s = world.staff.count - 1;
    world.staff.cols.x[s] = Math.round(20.5 * TILE_UNITS);
    world.staff.cols.y[s] = Math.round(29.5 * TILE_UNITS);
    world.staff.cols.z[s] = baseH * Z_STEP;
  }

  const spawnGuestAt = (gx: number, gy: number, gz: number, heading: number) => {
    const slot = world.guests.spawn();
    if (slot < 0) return;
    world.guests.cols.x[slot] = Math.round((gx + 0.5) * TILE_UNITS);
    world.guests.cols.y[slot] = Math.round((gy + 0.5) * TILE_UNITS);
    world.guests.cols.z[slot] = gz * Z_STEP;
    world.guests.cols.heading[slot] = heading;
    world.guests.cols.state[slot] = GuestState.Wandering;
    world.guests.cols.cash[slot] = 8000;
    world.guests.cols.happiness[slot] = 225;
    world.guests.cols.energy[slot] = 225;
  };
  for (const gx of [17, 18, 19, 21, 23, 25, 27]) spawnGuestAt(gx, 21, baseH, 0);
  for (const gx of [17, 19, 22, 24]) spawnGuestAt(gx, 22, baseH, 2);
  for (const gx of [21, 23, 25, 27]) spawnGuestAt(gx, 30, baseH, 3);

  // Advance simulation so coaster trains launch onto their tracks
  for (let t = 0; t < 180; t++) sim.step();
  // Ensure zero random breakdowns and all rides open & lit for deterministic showcase proof
  for (let slot = 0; slot < world.rides.count; slot++) {
    repairRideSlot(world, slot);
    world.rides.cols.state[slot] = RideState.Open;
  }
  // Lock exact lighting hour tick after trains are in motion
  world.tick = targetTick;

  return { world, bytes: serialize(world) };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`isometric Golden Hour & Night lighting + View Options switcher (${backend})`, async ({
    page,
  }) => {
    test.setTimeout(backend === 'Canvas2D' ? 240_000 : 180_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    if (backend === 'Canvas2D') {
      await forceCanvas2D(page);
    }

    expect(SAVE_VERSION).toBe(62);
    await page.setViewportSize({ width: 1280, height: 800 });
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');

    const dayTick = 18;
    const goldenTick = tickForHour(18.25);
    const nightTick = tickForHour(23);

    const dayPark = buildLightingShowcasePark(dayTick);
    const goldenPark = buildLightingShowcasePark(goldenTick);
    const nightPark = buildLightingShowcasePark(nightTick);

    const tag = backend.toLowerCase();
    const saveShot = async (name: string) => {
      if (!CAPTURE_DIR) return;
      fs.mkdirSync(CAPTURE_DIR, { recursive: true });
      await page.screenshot({ path: path.join(CAPTURE_DIR, `${name}-${tag}.png`) });
    };

    const waitRender = async (ms = 1200) => {
      await page.waitForTimeout(ms);
      await page.evaluate(
        () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
    };

    // Warm up lazy atlas pages across the showcase park
    await importWorld(page, dayPark.bytes);
    await centerCameraOn(page, dayPark.world, { x: 21, y: 19 }, 1.0);
    await waitRender(4500);
    await centerCameraOn(page, dayPark.world, { x: 22, y: 18 }, 2.25);
    await waitRender(2000);
    await centerCameraOn(page, dayPark.world, { x: 24, y: 27 }, 2.25);
    await waitRender(2000);

    // 1. Default Day Mode (1x Overview)
    await centerCameraOn(page, dayPark.world, { x: 21, y: 20 }, 1.0);
    await waitRender(1200);
    await saveShot('01-day-overview');

    if (CAPTURE_MODE === 'before') {
      // Capture exact matched BEFORE frames on origin/main via park ticks
      await importWorld(page, goldenPark.bytes);
      await centerCameraOn(page, goldenPark.world, { x: 21, y: 20 }, 1.0);
      await waitRender(1200);
      await saveShot('02-golden-overview');
      await centerCameraOn(page, goldenPark.world, { x: 22, y: 19 }, 2.25);
      await waitRender(1200);
      await saveShot('03-golden-closeup');

      await importWorld(page, nightPark.bytes);
      await centerCameraOn(page, nightPark.world, { x: 21, y: 20 }, 1.0);
      await waitRender(1200);
      await saveShot('04-night-overview');
      await centerCameraOn(page, nightPark.world, { x: 22, y: 19 }, 2.25);
      await waitRender(1200);
      await saveShot('05-night-midway-closeup');
      await centerCameraOn(page, nightPark.world, { x: 24, y: 27 }, 2.25);
      await waitRender(1200);
      await saveShot('06-night-aquarium-closeup');

      expect(consoleErrors).toEqual([]);
      return;
    }

    // Verify 1-click Lighting Preset Switcher in View Options: Day -> Golden Hour -> Night -> Day
    const gameCanvas = page.locator('#game');
    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();

    const dayBtn = viewWin.getByRole('button', { name: 'Day', exact: true });
    const goldenBtn = viewWin.getByRole('button', { name: 'Golden Hour', exact: true });
    const nightBtn = viewWin.getByRole('button', { name: 'Night', exact: true });
    const autoBtn = viewWin.getByRole('button', { name: 'Auto', exact: true });
    await expect(dayBtn).toBeVisible();
    await expect(goldenBtn).toBeVisible();
    await expect(nightBtn).toBeVisible();
    await expect(autoBtn).toBeVisible();

    // Switch to Day explicitly and capture baseline canvas
    await dayBtn.click();
    await expect(dayBtn).toHaveAttribute('aria-pressed', 'true');
    await waitRender(600);
    const dayBuf = await gameCanvas.screenshot();

    // Switch to Golden Hour
    await goldenBtn.click();
    await expect(goldenBtn).toHaveAttribute('aria-pressed', 'true');
    await waitRender(900);
    const goldenBuf = await gameCanvas.screenshot();
    expect(goldenBuf.equals(dayBuf)).toBe(false);

    // Close View Options briefly to capture clean unobstructed AFTER Golden Hour screenshots
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    await centerCameraOn(page, dayPark.world, { x: 21, y: 20 }, 1.0);
    await waitRender(900);
    await saveShot('02-golden-overview');
    await centerCameraOn(page, dayPark.world, { x: 22, y: 19 }, 2.25);
    await waitRender(900);
    await saveShot('03-golden-closeup');

    // Reopen View Options and switch to Night
    await toolbarAction(page, 'View options');
    await expect(viewWin).toBeVisible();
    await nightBtn.click();
    await expect(nightBtn).toHaveAttribute('aria-pressed', 'true');
    await waitRender(900);
    const nightBuf = await gameCanvas.screenshot();
    expect(nightBuf.equals(goldenBuf)).toBe(false);
    expect(nightBuf.equals(dayBuf)).toBe(false);

    // Capture UI with View Options open on Desktop 1280x800
    await centerCameraOn(page, dayPark.world, { x: 21, y: 20 }, 1.0);
    await waitRender(900);
    await saveShot('07-ui-desktop-1280');

    // Close View Options and capture clean Nighttime overview + close-ups
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    await waitRender(900);
    await saveShot('04-night-overview');
    await centerCameraOn(page, dayPark.world, { x: 22, y: 19 }, 2.25);
    await waitRender(900);
    await saveShot('05-night-midway-closeup');
    await centerCameraOn(page, dayPark.world, { x: 24, y: 27 }, 2.25);
    await waitRender(900);
    await saveShot('06-night-aquarium-closeup');

    // Cross-feature check: Cut-Away & See-Through Rides work cleanly at Night
    await toolbarAction(page, 'View options');
    await expect(viewWin).toBeVisible();
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('3');
    await slider.dispatchEvent('input');
    const seeRides = viewWin.getByRole('checkbox', { name: 'See-Through Rides' });
    await seeRides.check();
    await waitRender(500);
    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await waitRender(400);

    // Switch back to Day and confirm clean return
    await dayBtn.click();
    await expect(dayBtn).toHaveAttribute('aria-pressed', 'true');
    await autoBtn.click();
    await expect(autoBtn).toHaveAttribute('aria-pressed', 'true');
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    // Desktop 960x720 4-window clearance + Mobile 390x844 ergonomics (once on WebGL2)
    if (backend === 'WebGL2') {
      await page.setViewportSize({ width: 960, height: 720 });
      await toolbarAction(page, 'View options');
      await toolbarAction(page, 'Park');
      await toolbarAction(page, 'Rides');
      await toolbarAction(page, 'Zoo tools');
      await waitRender(600);
      const toolbarBounds = (await page.locator('.game-toolbar').boundingBox())!;
      for (const title of ['View options', 'Park', 'Rides and attractions', 'Zoo tools']) {
        const win = page.getByRole('group', { name: title, exact: true });
        await expect(win).toBeVisible();
        const box = (await win.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(toolbarBounds.y + toolbarBounds.height - 1);
      }
      await saveShot('08-ui-compact-960');
      for (const title of ['View options', 'Park', 'Rides and attractions', 'Zoo tools']) {
        const win = page.getByRole('group', { name: title, exact: true });
        if (await win.isVisible()) {
          await win.getByRole('button', { name: `Close ${title}` }).click();
        }
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      const actionsBtn = page.locator('.toolbar-actions');
      if (await actionsBtn.isVisible()) {
        await actionsBtn.click();
        await page
          .locator('#toolbar-actions-menu')
          .getByRole('button', { name: 'View options', exact: true })
          .click();
      } else {
        await toolbarAction(page, 'View options');
      }
      await expect(viewWin).toBeVisible();
      await viewWin.getByRole('button', { name: 'Golden Hour', exact: true }).click();
      await waitRender(600);
      await saveShot('09-ui-mobile-390');
      await viewWin.getByRole('button', { name: 'Auto', exact: true }).click();
      await viewWin.getByRole('button', { name: 'Close View options' }).click();
    }

    expect(consoleErrors).toEqual([]);
  });
}
