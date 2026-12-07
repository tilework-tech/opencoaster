import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { SAVE_VERSION, serialize } from '../src/save/save';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../src/sim/core/constants';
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
import { RideType } from '../src/sim/rides/ride-types';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { PieceId } from '../src/sim/track/catalog';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

const PROOF_DIR = process.env.WATER_AUDIT_PROOF_DIR || '';
const PROOF_PREFIX = process.env.WATER_AUDIT_PREFIX || 'after';

function buildWaterCausticsShowcasePark() {
  const world = flatWorld(46, 9421);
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
    RideType.LogFlume,
    RideType.HarborBoatHire,
    RideType.MerryGoRound,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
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

  const paintRect = (x0: number, y0: number, x1: number, y1: number, mat: LandMaterial) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        world.map.terrain[idx] = terrainAppearance(
          mat,
          world.map.terrain[idx]!,
          TerrainEdgeStyle.Natural,
        );
        world.map.refreshTileSurface(idx);
      }
    }
  };

  // 1. Scenic rolling backdrop hills
  run({ type: 'raiseLand', x: 2, y: 4, width: 10, height: 4 });
  run({ type: 'raiseLand', x: 3, y: 5, width: 8, height: 2 });
  run({ type: 'raiseLand', x: 31, y: 24, width: 8, height: 8 });
  run({ type: 'raiseLand', x: 32, y: 25, width: 6, height: 6 });

  // 2. Large scenic lake (x=5..16, y=9..21) with BOTH sandy & grassy sloped shoreline banks
  //    Lower outer ring 1 level (shallow sloped banks) and inner basin 2 levels (deep lake center)
  run({ type: 'lowerLand', x: 6, y: 10, width: 10, height: 11 });
  run({ type: 'lowerLand', x: 7, y: 11, width: 8, height: 9 });
  for (let y = 9; y <= 21; y++) {
    for (let x = 5; x <= 16; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! < baseH) {
        world.map.waterLevel[idx] = baseH;
        // West/north shore: sand banks; East/south shore: natural grass-meets-water banks!
        const mat = x <= 10 || y <= 13 ? LandMaterial.Sand : LandMaterial.Grass;
        world.map.terrain[idx] = terrainAppearance(mat, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  }
  // Gentle dry sandy beach patch on north-west shoreline
  paintRect(4, 11, 5, 16, LandMaterial.Sand);

  // 3. Promenade & lakeside boardwalk
  const promenade: Array<[number, number]> = [
    ...row(22, 16, 30),
    ...row(23, 17, 29),
    ...row(30, 18, 29),
    [17, 13],
    [17, 14],
    [17, 15],
    [17, 16],
    [17, 17],
    [17, 18],
    [17, 19],
    [17, 20],
    [17, 21],
    [18, 24],
    [18, 25],
    [18, 26],
    [18, 27],
    [18, 28],
    [18, 29],
    [29, 24],
    [29, 25],
    [29, 26],
    [29, 27],
    [29, 28],
    [29, 29],
    [18, 31],
    [18, 32],
    [18, 33],
  ];
  layPath(world, promenade);
  setParkEntrance(world, 18, 33);

  for (const [px, py] of promenade) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      if (px === 17 && py <= 21) {
        world.map.pathStyle[el] = PathStyle.Boardwalk;
      } else if (py === 22) {
        world.map.pathStyle[el] = PathStyle.CrazyPaving;
      } else {
        world.map.pathStyle[el] = PathStyle.Brick;
      }
      if (py === 22 && px >= 19 && px <= 27 && px % 2 === 1) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      }
    }
  }

  // 4. Harbor Boat Hire right on the east lake bank (dock at 15,15 facing west into deep lake)
  run({ type: 'createRide', rideType: RideType.HarborBoatHire, x: 11, y: 15, dir: 2 });
  const boatId = world.rides.slotToId[world.rides.count - 1]!;
  run({
    type: 'placeTrack',
    rideId: boatId,
    x: 15,
    y: 15,
    z: baseH * TRACK_STEPS_PER_LEVEL,
    dir: 2,
    pieceType: PieceId.harborDock,
    mode: 0,
  });
  run({ type: 'placeRideEntrance', rideId: boatId, x: 16, y: 15 });
  run({ type: 'placeRideExit', rideId: boatId, x: 15, y: 16 });
  run({ type: 'setRideStatus', rideId: boatId, status: 'test' });

  // 5. Log Flume (Timber Chute Flume) right alongside the south-east shore of the lake
  const flume = BUILTIN_DESIGNS.find((d) => d.name === 'Timber Chute Flume')!;
  run({ type: 'createRide', rideType: flume.rideType, x: 18, y: 11, dir: 0 });
  const flumeId = world.rides.slotToId[world.rides.count - 1]!;
  const flumePlan = planDesign(flume, flumeId, { x: 18, y: 11, level: baseH, dir: 0 });
  for (const cmd of flumePlan.commands) run(cmd);
  run({ type: 'setRideStatus', rideId: flumeId, status: 'test' });

  // Classic stalls along the promenade
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 20, y: 21, dir: 1 });
  run({ type: 'createRide', rideType: RideType.DrinkStall, x: 22, y: 21, dir: 1 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 24, y: 21, dir: 1 });
  run({ type: 'createRide', rideType: RideType.InformationKiosk, x: 26, y: 21, dir: 1 });

  // 6. Deep-Water Aquarium Glass Tank (x=21..28, y=24..29, H=2 -> waterLevel=6)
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
  const tankId = world.exhibits.exhibitOf(world.map.index(25, 26));

  // Active Water Filters (10080) beside west & north glass walls + all 4 marine enrichment props (10081–10084)
  placeScenery(world.map, 20, 26, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 20, 28, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 23, 23, SceneryItem.WaterFilter, 1);
  placeScenery(world.map, 23, 28, SceneryItem.CoralReefCluster, 0);
  placeScenery(world.map, 22, 26, SceneryItem.KelpForest, 1);
  placeScenery(world.map, 26, 28, SceneryItem.SunkenShipwreck, 0);
  placeScenery(world.map, 26, 25, SceneryItem.DolphinJumpRing, 0);
  placeScenery(world.map, 24, 31, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 26, 31, SceneryItem.ExhibitInfoSign, 0);
  refreshExhibits(world);

  // Place marine animals inside the Aquarium tank
  const placeMarine = (
    speciesId: number,
    x: number,
    y: number,
    zLevels: number,
    sex: AnimalSex,
    pose: number,
    heading: number,
  ) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(world, SPECIES_BY_ID[speciesId]!, tankId, tile, sex, 0);
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    world.animals.cols.z[slot] = Math.round(zLevels * Z_STEP);
    world.animals.cols.state[slot] = pose;
    world.animals.cols.heading[slot] = heading;
    world.animals.cols.happiness[slot] = 248;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.hunger[slot] = 230;
  };
  placeMarine(21, 24.4, 27.6, 4.3, AnimalSex.Male, AnimalPoseState.Walking, 0); // Orca male
  placeMarine(21, 25.8, 25.8, 4.7, AnimalSex.Female, AnimalPoseState.Walking, 2); // Orca female
  placeMarine(20, 26.2, 25.1, 6.0, AnimalSex.Female, AnimalPoseState.Playing, 0); // Breaching Dolphin
  placeMarine(20, 22.8, 27.4, 4.1, AnimalSex.Male, AnimalPoseState.Walking, 1); // Swimming Dolphin
  placeMarine(22, 27.2, 27.6, 3.6, AnimalSex.Male, AnimalPoseState.Stalking, 0); // Great White Shark
  placeMarine(23, 24.8, 24.8, 3.8, AnimalSex.Female, AnimalPoseState.Playing, 1); // Manta Ray
  placeMarine(24, 23.4, 25.2, 4.0, AnimalSex.Female, AnimalPoseState.Walking, 0); // Green Sea Turtle
  placeMarine(27, 25.2, 26.8, 4.4, AnimalSex.Male, AnimalPoseState.Playing, 0); // Tropical Reef Fish

  // Mixed botanical shoreline & park woodland trees
  const trees: Array<[number, number, SceneryItem]> = [
    [4, 9, SceneryItem.Conifer],
    [4, 13, SceneryItem.OakTree],
    [4, 17, SceneryItem.Conifer],
    [5, 21, SceneryItem.BirchTree],
    [7, 7, SceneryItem.OakTree],
    [10, 7, SceneryItem.Conifer],
    [13, 7, SceneryItem.BlossomTree],
    [15, 8, SceneryItem.OakTree],
    [8, 23, SceneryItem.AutumnTree],
    [11, 23, SceneryItem.OakTree],
    [14, 23, SceneryItem.BlossomTree],
    [16, 24, SceneryItem.BirchTree],
    [15, 27, SceneryItem.Conifer],
    [31, 26, SceneryItem.OakTree],
    [33, 28, SceneryItem.Conifer],
    [32, 30, SceneryItem.AutumnTree],
    [29, 21, SceneryItem.BlossomTree],
  ];
  for (const [tx, ty, item] of trees) {
    const idx = world.map.index(tx, ty);
    if ((world.map.waterLevel[idx] ?? 0) > world.map.heights[idx]!) continue;
    placeScenery(world.map, tx, ty, item, 0);
  }

  // Staff + guests admiring lake, Harbor Boat Hire & Aquarium
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const s = world.staff.count - 1;
    world.staff.cols.x[s] = Math.round(19.5 * TILE_UNITS);
    world.staff.cols.y[s] = Math.round(27.5 * TILE_UNITS);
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
  for (const gx of [17, 19, 21, 23, 25, 27]) spawnGuestAt(gx, 22, baseH, 0);
  for (const gx of [21, 23, 25, 27]) spawnGuestAt(gx, 30, baseH, 3);
  for (const gy of [14, 16, 18, 20]) spawnGuestAt(17, gy, baseH, 2);

  // Advance enough ticks so boats spawn and cruise out onto the lake and Log Flume logs run
  for (let t = 0; t < 240; t++) sim.step();

  return { world, bytes: serialize(world) };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`captures organic water & aquarium caustics views on ${backend}`, async ({ page }) => {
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
    const park = buildWaterCausticsShowcasePark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    const tag = backend.toLowerCase();
    const saveProof = async (name: string) => {
      if (!PROOF_DIR) return;
      fs.mkdirSync(PROOF_DIR, { recursive: true });
      await page.screenshot({ path: path.join(PROOF_DIR, `${PROOF_PREFIX}-${name}-${tag}.png`) });
    };

    // Warm up lazy atlas pages across all four views
    await centerCameraOn(page, park.world, { x: 18, y: 20 }, 1.0);
    await page.waitForTimeout(4500);
    await centerCameraOn(page, park.world, { x: 11, y: 15 }, 2.25);
    await page.waitForTimeout(2000);
    await centerCameraOn(page, park.world, { x: 24, y: 27 }, 2.25);
    await page.waitForTimeout(2000);
    await centerCameraOn(page, park.world, { x: 16, y: 14 }, 2.25);
    await page.waitForTimeout(2000);

    // 1. 1x Park Overview showing full lake, shoreline banks, boats/flume, and Aquarium tank
    await centerCameraOn(page, park.world, { x: 18, y: 20 }, 1.0);
    await page.waitForTimeout(1600);
    await saveProof('01-overview');

    // 2. 2.25x Close-Up on Lake Water & Shorelines (zero repeating tile grid + soft shore transition)
    await centerCameraOn(page, park.world, { x: 10, y: 16 }, 2.25);
    await page.waitForTimeout(1600);
    await saveProof('02-lake-shorelines');

    // 3. 2.25x Close-Up on Aquarium Tank (Orcas/Dolphins, Coral/Kelp, caustics, active WaterFilter bubbles)
    await centerCameraOn(page, park.world, { x: 24, y: 27 }, 2.25);
    await page.waitForTimeout(1600);
    await saveProof('03-aquarium-caustics-bubbles');

    // 4. 2.25x Close-Up on Lake with Harbor Boat Hire & Log Flume (water clarity & reflections)
    await centerCameraOn(page, park.world, { x: 14, y: 15 }, 2.25);
    await page.waitForTimeout(1600);
    await saveProof('04-lake-boats-flume');

    // 5. Verify Cut-Away & See-Through Scenery toggles render cleanly without errors
    await centerCameraOn(page, park.world, { x: 24, y: 27 }, 2.0);
    await toolbarAction(page, 'View options');
    const viewWin = page.locator('.ui-window[data-panel="view"]');
    await expect(viewWin).toBeVisible();
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await viewWin.getByRole('checkbox', { name: 'See-Through Scenery' }).check();
    await page.waitForTimeout(600);
    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    expect(consoleErrors).toEqual([]);
  });
}
