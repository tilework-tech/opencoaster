import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import {
  forceCanvas2D,
  importWorld,
  openPage,
  startStarterPark,
  toolbarAction,
} from './support/park';
import { centerCameraOn, toolbarTool } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { Simulation } from '../src/sim/core/simulation';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { SceneryItem } from '../src/sim/map/scenery/definitions';
import { LandMaterial, PathStyle } from '../src/sim/map/styles';
import { ElementType, PathFlag } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { WeatherKind } from '../src/sim/weather/weather';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';

/**
 * Deterministic dense sunlit park showcasing:
 * - All core park trees (Oak, Conifer, Birch, Cherry Blossom, Autumn Maple, Topiary, Palm, Weeping Willow)
 * - Lush Shrubs, Hedges, Sunflower Patches, and all 4 Flower Bed variants
 * - Core stalls (Burger, Drink, Ice Cream, Info Kiosk, Restrooms, Hat, Balloon, Pizza, Souvenir)
 * - Modular buildings with stone/timber walls & shingled/slate roofs
 * - Path benches, lamps, bins, Wooden Coaster circuit, scenic lake, and Zoo exhibit with sculpted animals
 */
export function buildMiniatureShowcasePark(tick = 160) {
  const world = flatWorld(52, 7777);
  const sim = new Simulation(world);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });
  world.economy.cash = 10_000_000;

  for (const id of [
    RideType.WoodenCoaster,
    RideType.MerryGoRound,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
    RideType.InformationKiosk,
    RideType.Toilets,
    RideType.HatStall,
    RideType.BalloonStall,
    RideType.PizzaStall,
    RideType.SouvenirStall,
  ]) {
    world.research.unlocked.add(id);
  }

  const baseH = world.map.heights[world.map.index(24, 24)]!;

  // 1. Sparkling scenic lake northwest of the central plaza.
  for (let y = 13; y <= 18; y++) {
    for (let x = 10; x <= 16; x++) {
      const dx = (x - 13) / 3.2;
      const dy = (y - 15.5) / 2.8;
      if (dx * dx + dy * dy <= 1.05) {
        const idx = world.map.index(x, y);
        world.map.heights[idx] = baseH - 2;
        world.map.waterLevel[idx] = baseH;
      }
    }
  }

  // 2. Main sunlit promenade + garden walk with crazy paving, benches, lamps, and bins.
  const mainWalk: Array<[number, number]> = [
    ...row(25, 12, 35),
    ...row(21, 16, 29),
    [22, 22],
    [22, 23],
    [22, 24],
    [22, 26],
    [22, 27],
    [22, 28],
    [22, 29],
    [22, 30],
    [16, 22],
    [16, 23],
    [16, 24],
    [29, 22],
    [29, 23],
    [29, 24],
  ];
  layPath(world, mainWalk);
  setParkEntrance(world, 22, 30);

  for (const [px, py] of mainWalk) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      world.map.pathStyle[el] = PathStyle.CrazyPaving;
      if (py === 25 && px >= 14 && px <= 33 && px !== 16 && px !== 22 && px !== 29) {
        if (px % 3 === 0) world.map.elFlags[el] |= PathFlag.Bench;
        else if (px % 3 === 1) world.map.elFlags[el] |= PathFlag.Lamp;
        else world.map.elFlags[el] |= PathFlag.Bin;
      }
    }
  }

  // 3. Classic Wooden Coaster (Briar Cyclone) behind the stalls & zoo (Testing mode so Ride POV works).
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 30, y: 9, dir: 0 });
  const coasterId = world.rides.slotToId[0]!;
  const plan = planDesign(briar, coasterId, { x: 30, y: 9, level: baseH, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId: coasterId, state: 2 });

  // 4. Core Stalls & Facilities District lined cleanly along the sunlit promenade (x: 23..30, y: 20..26).
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 23, y: 24, dir: 1 });
  run({ type: 'createRide', rideType: RideType.DrinkStall, x: 25, y: 24, dir: 1 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 27, y: 24, dir: 1 });
  run({ type: 'createRide', rideType: RideType.InformationKiosk, x: 24, y: 26, dir: 3 });
  run({ type: 'createRide', rideType: RideType.Toilets, x: 26, y: 26, dir: 3 });
  run({ type: 'createRide', rideType: RideType.HatStall, x: 28, y: 26, dir: 3 });
  run({ type: 'createRide', rideType: RideType.BalloonStall, x: 23, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.PizzaStall, x: 25, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.SouvenirStall, x: 27, y: 20, dir: 1 });

  const placeScenery = (x: number, y: number, item: number, rotation = 0, z?: number) => {
    run({
      type: 'placeScenery',
      x,
      y,
      item: item as SceneryItem,
      rotation,
      ...(z !== undefined ? { z } : {}),
    });
  };

  // 5. Modular buildings right beside the stalls:
  // (a) 2x1 Dry-stacked stone quarry wall (1202) + Amber slate roof (1203) at (24..25, 22)
  placeScenery(24, 22, 1202, 1);
  placeScenery(24, 22, 1202, 2);
  placeScenery(24, 22, 1202, 3);
  placeScenery(25, 22, 1202, 0);
  placeScenery(25, 22, 1202, 1);
  placeScenery(25, 22, 1202, 3);
  placeScenery(24, 22, 1203, 0, baseH + 2);
  placeScenery(25, 22, 1203, 0, baseH + 2);

  // (b) 2x1 Timber wharf wall (1402) + Harbor shingle roof (1403) at (26..27, 22)
  placeScenery(26, 22, 1402, 1);
  placeScenery(26, 22, 1402, 2);
  placeScenery(26, 22, 1402, 3);
  placeScenery(27, 22, 1402, 0);
  placeScenery(27, 22, 1402, 1);
  placeScenery(27, 22, 1402, 3);
  placeScenery(26, 22, 1403, 0, baseH + 2);
  placeScenery(27, 22, 1403, 0, baseH + 2);

  // Central plaza ornament
  placeScenery(23, 22, SceneryItem.TieredFountain);

  // 6. Lush Botanical Grove & Cottage Gardens (x: 13..21, y: 22..29) showcasing ALL core trees & flowers!
  const gardenSpots: Array<[number, number, SceneryItem]> = [
    [17, 26, SceneryItem.FlowerBed], // variant 1
    [18, 26, SceneryItem.FlowerBed], // variant 2
    [19, 26, SceneryItem.FlowerBed], // variant 3
    [20, 26, SceneryItem.FlowerBed], // variant 0
    [17, 24, SceneryItem.SunflowerPatch],
    [19, 24, SceneryItem.SunflowerPatch],
    [18, 24, SceneryItem.FlowerBed],
    [20, 24, SceneryItem.LavenderRows],
    [21, 24, SceneryItem.FlowerBed],
    [21, 26, SceneryItem.SunflowerPatch],
  ];
  for (const [fx, fy, item] of gardenSpots) placeScenery(fx, fy, item);

  // Clipped hedge border along the botanical garden edge
  placeScenery(17, 27, SceneryItem.Hedge, 3);
  placeScenery(18, 27, SceneryItem.Hedge, 3);
  placeScenery(19, 27, SceneryItem.Hedge, 3);
  placeScenery(20, 27, SceneryItem.Hedge, 3);

  const treeAndShrubSpots: Array<[number, number, SceneryItem]> = [
    // Front garden botanical showcase (every core tree species well-spaced for closeup inspection!)
    [14, 26, SceneryItem.OakTree],
    [15, 27, SceneryItem.Conifer],
    [16, 28, SceneryItem.BlossomTree],
    [18, 28, SceneryItem.AutumnTree],
    [20, 28, SceneryItem.BirchTree],
    [15, 24, SceneryItem.PalmTree],
    [14, 23, SceneryItem.TundraWillow],
    [17, 22, SceneryItem.TopiaryTree],
    [18, 22, SceneryItem.OakTree],
    [19, 22, SceneryItem.Conifer],
    [20, 22, SceneryItem.BlossomTree],
    [21, 22, SceneryItem.AutumnTree],
    // Shrubs in all 4 variants
    [15, 26, SceneryItem.Shrub],
    [16, 26, SceneryItem.Shrub],
    [17, 27, SceneryItem.Shrub],
    [19, 27, SceneryItem.Shrub],
    // Surrounding woodland framing around the park & lake
    [12, 23, SceneryItem.Conifer],
    [13, 24, SceneryItem.BirchTree],
    [12, 26, SceneryItem.OakTree],
    [13, 28, SceneryItem.AutumnTree],
    [11, 21, SceneryItem.Conifer],
    [12, 20, SceneryItem.OakTree],
    [14, 20, SceneryItem.TundraWillow],
    [15, 19, SceneryItem.BirchTree],
    [16, 19, SceneryItem.Conifer],
    [17, 19, SceneryItem.OakTree],
    [11, 25, SceneryItem.Conifer],
    [10, 24, SceneryItem.OakTree],
    [11, 28, SceneryItem.BirchTree],
    [14, 29, SceneryItem.Conifer],
    [16, 30, SceneryItem.OakTree],
    [19, 30, SceneryItem.BlossomTree],
    [25, 29, SceneryItem.OakTree],
    [27, 29, SceneryItem.Conifer],
    [29, 28, SceneryItem.AutumnTree],
    [30, 26, SceneryItem.OakTree],
    [31, 27, SceneryItem.BlossomTree],
    [32, 26, SceneryItem.Conifer],
    [31, 24, SceneryItem.PalmTree],
    [32, 23, SceneryItem.OakTree],
    [33, 24, SceneryItem.BirchTree],
  ];
  for (const [tx, ty, item] of treeAndShrubSpots) placeScenery(tx, ty, item);

  // 7. Sunlit Zoo exhibit north of the stalls/garden to verify clean outline-free sculpted animals.
  act({
    type: 'paintBiome',
    x0: 18,
    y0: 13,
    x1: 23,
    y1: 18,
    material: LandMaterial.SavannaGrass,
  });
  for (let x = 18; x <= 23; x++) {
    act({ type: 'placeBarrier', x, y: 13, edge: 3, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x, y: 18, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = 13; y <= 18; y++) {
    act({ type: 'placeBarrier', x: 18, y, edge: 2, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x: 23, y, edge: 0, barrierId: BarrierId.Glass });
  }
  act({ type: 'setGate', x: 20, y: 18, edge: 1, gate: true, open: false });
  placeScenery(19, 14, SceneryItem.SavannaAcacia);

  const exhibitId = world.exhibits.exhibitOf(world.map.index(20, 16));
  const placeAnimal = (speciesId: number, x: number, y: number, heading: number) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(
      world,
      SPECIES_CATALOG[speciesId]!,
      exhibitId,
      tile,
      AnimalSex.Male,
      0,
    );
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    world.animals.cols.z[slot] = world.map.heights[tile]! * Z_STEP;
    world.animals.cols.state[slot] = AnimalPoseState.Idle;
    world.animals.cols.heading[slot] = heading;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.happiness[slot] = 240;
  };
  placeAnimal(0, 19.5, 16.4, 0); // Lion
  placeAnimal(3, 22.0, 15.8, 2); // Giraffe
  placeAnimal(1, 20.6, 17.2, 1); // Zebra

  world.tick = tick;
  world.weather.kind = WeatherKind.Sunny;
  world.weather.ticksUntilChange = 30_000;

  return world;
}

for (const mode of ['webgl2', 'canvas2d'] as const) {
  test(`Pre-rendered 3D miniature sprites, botanical trees & stalls validation (${mode})`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, false);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    if (mode === 'canvas2d') await forceCanvas2D(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);

    const expectedRenderer = mode === 'webgl2' ? 'WebGL2' : 'Canvas2D';
    await expect(page.locator('.hud')).toContainText(expectedRenderer, { timeout: 15_000 });

    const waitForSpritesSettled = async () => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(1400);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
          ),
      );
    };

    const park = buildMiniatureShowcasePark(160);
    await importWorld(page, serialize(park));
    await expect(page.locator('.hud')).toContainText('tick');
    // Pause sim so matched BEFORE/AFTER captures freeze animated frames cleanly
    await page.keyboard.press(' ');
    await centerCameraOn(page, park, { x: 22, y: 23 }, 1.0);
    await waitForSpritesSettled();

    if (process.env.CAPTURE_MINIATURE_PROOF === '1') {
      const outDir = process.env.MINIATURE_PROOF_DIR || '/tmp/proof-sprites-trees-buildings';
      const prefix = process.env.MINIATURE_PROOF_PREFIX || 'after';
      await mkdir(outDir, { recursive: true });

      // 1. >= 2.2x close-up: Core trees, shrubs, hedges, sunflowers & flower beds
      await centerCameraOn(page, park, { x: 18, y: 26 }, 2.4);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-trees-flowers-closeup.png` });

      // 2. >= 2.2x close-up: Core stalls, modular stone/timber buildings, benches & lamps
      await centerCameraOn(page, park, { x: 25, y: 24 }, 2.4);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-stalls-buildings-closeup.png` });

      // 3. 1.0x sunlit park overview (trees, gardens, stalls, modular buildings, coaster, lake, zoo)
      await centerCameraOn(page, park, { x: 22, y: 23 }, 1.0);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-overview.png` });
    }

    // Cross-feature check 1: Cut-Away View & See-Through Trees / Scenery toggles work cleanly.
    await centerCameraOn(page, park, { x: 23, y: 24 }, 1.8);
    await waitForSpritesSettled();
    const gameCanvas = page.locator('#game');
    const normalImg = await gameCanvas.screenshot();

    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();

    // Toggle See-Through Trees & See-Through Scenery
    await viewWin.getByRole('checkbox', { name: /See-Through Trees/i }).check();
    await viewWin.getByRole('checkbox', { name: /See-Through Scenery/i }).check();
    await page.waitForTimeout(350);
    const seeThroughImg = await gameCanvas.screenshot();
    expect(seeThroughImg.equals(normalImg)).toBe(false);

    // Toggle Cut-Away View
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await page.waitForTimeout(350);
    const cutAwayImg = await gameCanvas.screenshot();
    expect(cutAwayImg.equals(seeThroughImg)).toBe(false);

    // Reset visibility cleanly
    await viewWin.getByRole('button', { name: /Reset All View Toggles/i }).click();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    await page.waitForTimeout(250);

    // Cross-feature check 2: 3D Coaster Cam POV opens and exits cleanly on WebGL2.
    if (mode === 'webgl2') {
      await page.keyboard.press(' '); // unpause briefly for coaster POV
      await toolbarTool(page, 'Rides');
      const ridesWin = page.locator('[data-panel="ride-list"]');
      await expect(ridesWin).toBeVisible();
      await ridesWin
        .getByRole('button', { name: /Wooden Coaster/i })
        .first()
        .click();
      const rideWin = page.locator('[data-panel="ride-0"]');
      await expect(rideWin).toBeVisible();
      const povBtn = rideWin.getByRole('button', { name: 'Ride POV' });
      await expect(povBtn).toBeVisible({ timeout: 15_000 });
      await povBtn.click();
      await expect(page.locator('.coaster-pov-overlay')).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __coasterPov?: { getState: () => { active: boolean } };
                }
              ).__coasterPov?.getState().active ?? false,
          ),
        )
        .toBe(true);
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await expect(page.locator('.coaster-pov-overlay')).toBeHidden();
    }

    expect(errors, `Expected 0 console/page errors in ${mode}`).toEqual([]);
  });
}
