import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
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
import { RideType } from '../src/sim/rides/ride-types';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

const PROOF_DIR = process.env.SHADOW_PROOF_DIR || '';
const PROOF_PREFIX = process.env.SHADOW_PROOF_PREFIX || 'after';

export function buildElevatedShadowsShowcasePark() {
  const world = flatWorld(48, 7341);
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
    RideType.LaunchedFreefall,
    RideType.SwingingShip,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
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

  // 1. Scenic lake (south-west-center, x=10..17, y=22..29) with sloped sandy shoreline
  run({ type: 'lowerLand', x: 10, y: 22, width: 8, height: 8 });
  run({ type: 'lowerLand', x: 11, y: 23, width: 6, height: 6 });
  for (let y = 21; y <= 30; y++) {
    for (let x = 9; x <= 18; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! < baseH) {
        world.map.waterLevel[idx] = baseH;
        world.map.terrain[idx] = terrainAppearance(LandMaterial.Sand, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  }

  // 2. Wooden Coaster (Briar Cyclone) — tall lift hill, curves, bunny hops & helix over grass & paths
  // Origin (26, 9, dir: 0) -> spans x=23..44, y=9..19, heights up to level 11
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 26, y: 9, dir: 0 });
  const woodId = world.rides.slotToId[0]!;
  const woodPlan = planDesign(briar, woodId, { x: 26, y: 9, level: baseH, dir: 0 });
  for (const cmd of woodPlan.commands) run(cmd);
  run({ type: 'placeRideEntrance', rideId: woodId, x: 26, y: 8 });
  run({ type: 'placeRideExit', rideId: woodId, x: 27, y: 8 });
  run({ type: 'setRideState', rideId: woodId, state: 2 });

  // 3. Steel Looping Coaster (Cobalt Twin-Loop) — steep lift hill, diagonal drop, banked turns & twin loops
  // Origin (5, 2, dir: 0) -> spans x=1..22, y=2..15 — ZERO overlap with Briar Cyclone (x=23..44, y=9..19)
  const cobalt = BUILTIN_DESIGNS.find((d) => d.name === 'Cobalt Twin-Loop')!;
  run({ type: 'createRide', rideType: cobalt.rideType, x: 5, y: 2, dir: 0 });
  const steelId = world.rides.slotToId[1]!;
  const steelPlan = planDesign(cobalt, steelId, { x: 5, y: 2, level: baseH, dir: 0 });
  for (const cmd of steelPlan.commands) run(cmd);
  run({ type: 'setRideState', rideId: steelId, state: 2 });

  // 4. Main sunlit cobblestone promenade connecting rides, coasters, lake shore & aquarium
  const promenade: Array<[number, number]> = [
    ...row(20, 12, 34),
    ...row(21, 19, 30),
    ...row(31, 17, 29),
    // Station plaza connecting Carousel, Ferris Wheel & Wooden Coaster Station entrance/exit
    ...row(7, 24, 30),
    [25, 8],
    [28, 8],
    [19, 22],
    [19, 23],
    [19, 24],
    [19, 25],
    [19, 26],
    [19, 27],
    [19, 28],
    [19, 29],
    [19, 30],
    [29, 21],
    [29, 22],
    [29, 23],
    [29, 24],
    [29, 25],
    [29, 26],
    [29, 27],
    [29, 28],
    [29, 29],
    [29, 30],
    // Paths running right under Briar Cyclone's elevated drops so track shadows cross paths & grass
    ...row(14, 31, 39),
    [34, 15],
    [34, 16],
    [34, 17],
    [34, 18],
    [34, 19],
    [18, 32],
    [18, 33],
    [18, 34],
  ];
  layPath(world, promenade);
  setParkEntrance(world, 18, 34);

  for (const [px, py] of promenade) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      world.map.pathStyle[el] =
        py === 20 || py === 21 || py === 7 ? PathStyle.CrazyPaving : PathStyle.Brick;
      if (py === 20 && (px === 20 || px === 23 || px === 27)) {
        world.map.elFlags[el] |= PathFlag.Bench;
      }
      if (py === 20 && (px === 21 || px === 25 || px === 29)) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      }
    }
  }

  // 5. Tall Flat Rides & Classic Stalls right beside the Wooden Coaster Station & main promenade
  // Carousel (3x3) at (25, 4) & Ferris Wheel (1x4) at (29, 3) frame the Coaster Station at (26..27, 9);
  // Drop Tower (3x3) at (31, 22) & Swinging Ship (1x5) at (35, 22) anchor the eastern lawn.
  run({ type: 'createRide', rideType: RideType.MerryGoRound, x: 25, y: 4, dir: 0 });
  run({ type: 'createRide', rideType: RideType.FerrisWheel, x: 29, y: 3, dir: 0 });
  run({ type: 'createRide', rideType: RideType.LaunchedFreefall, x: 31, y: 22, dir: 0 });
  run({ type: 'createRide', rideType: RideType.SwingingShip, x: 35, y: 22, dir: 0 });
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 22, y: 22, dir: 3 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 24, y: 22, dir: 3 });
  run({ type: 'createRide', rideType: RideType.InformationKiosk, x: 26, y: 22, dir: 3 });

  // 6. Deep-Water Aquarium Glass Tank (x=21..27, y=24..29, floor=2 -> waterLevel=6, surface=5.5)
  paintRect(21, 24, 27, 29, LandMaterial.Sand);
  for (let x = 21; x <= 27; x++) {
    act({ type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 29, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 24; y <= 29; y++) {
    act({ type: 'placeBarrier', x: 21, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 27, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }
  for (let step = 0; step < 4; step++) {
    run({ type: 'raiseWater', x: 24, y: 26, width: 1, height: 1 });
  }
  refreshExhibits(world);
  const tankId = world.exhibits.exhibitOf(world.map.index(24, 26));
  placeScenery(world.map, 20, 28, SceneryItem.WaterFilter, 0);

  // 7. Continuous Elevated Terracotta Footpath Bridges:
  //    a) High overhead bridge at z = baseH + 4 (= 6) spanning Lake (x=12..17) -> Lake Shore (x=18) ->
  //       Promenade/Grass (x=19..20) -> Aquarium Tank (x=21..27) -> East Grass (x=28..29) along y=26!
  //    b) Mid-height Terracotta bridge at z = baseH + 2 (= 4) along x=15, y=18..25 spanning Grass -> Lake!
  const connectX = 0b00000101;
  const connectY = 0b00001010;
  const addBridgeTile = (x: number, y: number, z: number, mask: number, style: PathStyle) => {
    const el = world.map.addElement(world.map.index(x, y), ElementType.Path, z, z + 2, mask, 0);
    if (el >= 0) world.map.pathStyle[el] = style;
  };
  for (let x = 12; x <= 29; x++) {
    addBridgeTile(x, 26, baseH + 4, connectX, PathStyle.Brick);
  }
  for (let y = 18; y <= 24; y++) {
    addBridgeTile(14, y, baseH + 2, connectY, PathStyle.Brick);
  }

  // 8. Marine animals swimming inside the Aquarium tank beneath the overhead bridge
  const placeAnimalAt = (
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
    world.animals.cols.happiness[slot] = 245;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.hunger[slot] = 225;
  };
  placeAnimalAt(20, 23.4, 27.6, 4.4, AnimalSex.Female, AnimalPoseState.Playing, 0);
  placeAnimalAt(21, 25.5, 28.0, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 0);
  placeAnimalAt(22, 26.2, 25.2, 3.8, AnimalSex.Male, AnimalPoseState.Stalking, 2);
  placeAnimalAt(23, 22.8, 25.0, 3.6, AnimalSex.Female, AnimalPoseState.Playing, 1);

  // 9. Woodland trees & flowers framing the park (clear of tracks, bridges, lake & aquarium)
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    [9, 19, SceneryItem.OakTree],
    [11, 18, SceneryItem.Conifer],
    [13, 17, SceneryItem.BirchTree],
    [16, 18, SceneryItem.BlossomTree],
    [19, 19, SceneryItem.FlowerBed],
    [22, 19, SceneryItem.OakTree],
    [27, 21, SceneryItem.TieredFountain],
    [30, 19, SceneryItem.OakTree],
    [33, 20, SceneryItem.Conifer],
    [31, 27, SceneryItem.AutumnTree],
    [30, 30, SceneryItem.BlossomTree],
    [25, 32, SceneryItem.OakTree],
    [21, 32, SceneryItem.Conifer],
    [16, 31, SceneryItem.BirchTree],
    [10, 31, SceneryItem.OakTree],
    [8, 26, SceneryItem.Conifer],
  ];
  for (const [sx, sy, item] of scenerySpots) {
    const idx = world.map.index(sx, sy);
    if ((world.map.waterLevel[idx] ?? 0) > world.map.heights[idx]!) continue;
    placeScenery(world.map, sx, sy, item, 0);
  }

  // 10. Guests strolling along promenades and across the elevated bridge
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
  for (const gx of [18, 20, 22, 24, 26, 28]) spawnGuestAt(gx, 20, baseH, 0);
  for (const gx of [15, 19, 23, 25]) spawnGuestAt(gx, 26, baseH + 4, 0);
  for (const gy of [20, 22]) spawnGuestAt(14, gy, baseH + 2, 1);

  for (let t = 0; t < 24; t++) sim.step();

  return {
    world,
    bytes: serialize(world),
    woodPieces: world.track.pieces.count,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`captures matched elevated cast shadow views + verifies Cut-Away & See-Through on ${backend}`, async ({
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
    const park = buildElevatedShadowsShowcasePark();
    expect(park.woodPieces).toBeGreaterThanOrEqual(100);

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

    // Warm up lazy atlas pages across the showcase park
    await centerCameraOn(page, park.world, { x: 23, y: 17 }, 1.0);
    await page.waitForTimeout(5500);
    await centerCameraOn(page, park.world, { x: 35, y: 14 }, 2.25);
    await page.waitForTimeout(2500);
    await centerCameraOn(page, park.world, { x: 20, y: 26 }, 2.25);
    await page.waitForTimeout(2500);
    await centerCameraOn(page, park.world, { x: 27, y: 7 }, 2.25);
    await page.waitForTimeout(2500);

    // 1. 1x Park Overview: Wooden Coaster, Steel Coaster lift/curves, Elevated Terracotta Bridges,
    //    Carousel, Ferris Wheel, Drop Tower & Aquarium overhead bridge
    await centerCameraOn(page, park.world, { x: 23, y: 17 }, 1.0);
    await page.waitForTimeout(1800);
    await saveProof('01-overview');

    // 2. 2.25x Close-Up: Wooden Coaster elevated track & drops over grass & paths
    await centerCameraOn(page, park.world, { x: 35, y: 14 }, 2.25);
    await page.waitForTimeout(1800);
    await saveProof('02-wooden-coaster-closeup');

    // 3. 2.25x Close-Up: Elevated Footpath Bridge over Aquarium tank & lake shore
    await centerCameraOn(page, park.world, { x: 20, y: 26 }, 2.25);
    await page.waitForTimeout(1800);
    await saveProof('03-bridge-aquarium-lake-closeup');

    // 4. 2.25x Close-Up: Carousel, Ferris Wheel & Wooden Coaster Station grounding
    await centerCameraOn(page, park.world, { x: 27, y: 7 }, 2.25);
    await page.waitForTimeout(1800);
    await saveProof('04-carousel-station-closeup');

    // 5. Cut-Away + See-Through Rides / Paths & Supports verification on the same station/carousel view
    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await viewWin.getByRole('checkbox', { name: 'See-Through Rides' }).check();
    await viewWin.getByRole('checkbox', { name: 'See-Through Paths & Supports' }).check();
    const filterHud = page.locator('.view-filter-hud');
    await expect(filterHud).toContainText('Cut-Away H=4');
    await page.waitForTimeout(1200);
    await saveProof('05-cutaway-seethrough');

    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await expect(filterHud).toBeHidden();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    expect(consoleErrors).toEqual([]);
  });
}
