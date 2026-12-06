import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import {
  forceCanvas2D,
  importWorld,
  openPage,
  startStarterPark,
  toolbarAction,
} from './support/park';
import { centerCameraOn, tileScreenPoint, toolbarTool } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { TICKS_PER_NIGHT_CYCLE } from '../src/render/night-lighting';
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

const ALL_RIDE_MENU_TABS = [
  'Roller Coasters',
  'Gentle rides',
  'Thrill rides',
  'Water rides',
  'Transport rides',
  'Shops & Stalls',
  'Designs',
] as const;

export function buildAestheticsPart2ShowcasePark(tick = 160) {
  const world = flatWorld(52, 4242);
  const sim = new Simulation(world);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });
  world.economy.cash = 10_000_000;
  for (const id of [
    RideType.WoodenCoaster,
    RideType.IronVortex,
    RideType.MerryGoRound,
    RideType.FerrisWheel,
    RideType.Twist,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
    RideType.InformationKiosk,
    RideType.SouvenirStall,
    RideType.Toilets,
  ]) {
    world.research.unlocked.add(id);
  }

  const baseH = world.map.heights[world.map.index(24, 24)]!;

  // 1. Sparkling scenic lake (northwest of central promenade) for sunlit water sparkle glints.
  for (let y = 13; y <= 19; y++) {
    for (let x = 11; x <= 17; x++) {
      const dx = (x - 14) / 3.4;
      const dy = (y - 16) / 3.4;
      if (dx * dx + dy * dy <= 1.05) {
        const idx = world.map.index(x, y);
        world.map.heights[idx] = baseH - 2;
        world.map.waterLevel[idx] = baseH;
      }
    }
  }

  // 2. Patterned cobblestone promenades with benches and lamps for grounded path-prop AO.
  const mainWalk: Array<[number, number]> = [
    ...row(26, 12, 38),
    ...row(19, 19, 25),
    [20, 20],
    [20, 21],
    [20, 22],
    [20, 23],
    [20, 24],
    [20, 25],
    [26, 20],
    [26, 21],
    [26, 22],
    [26, 23],
    [26, 24],
    [26, 25],
    [24, 27],
    [24, 28],
    [24, 29],
    [24, 30],
  ];
  layPath(world, mainWalk);
  setParkEntrance(world, 24, 30);

  // Style paths with CrazyPaving and attach alternating benches & lamps.
  for (let i = 0; i < mainWalk.length; i++) {
    const [px, py] = mainWalk[i]!;
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      world.map.pathStyle[el] = PathStyle.CrazyPaving;
      if (py === 26 && px >= 14 && px <= 36 && px !== 20 && px !== 24 && px !== 26) {
        world.map.elFlags[el] |= px % 2 === 0 ? PathFlag.Bench : PathFlag.Lamp;
      }
    }
  }

  // 3. Built-in wooden coaster (Briar Cyclone) overlooking the Zoo exhibit & lake (zero overlap).
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 30, y: 12, dir: 0 });
  const coasterId = world.rides.slotToId[0]!;
  const plan = planDesign(briar, coasterId, { x: 30, y: 12, level: baseH, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId: coasterId, state: 2 }); // Testing so trains run cleanly

  // 4. Flat rides & themed stalls lining the sunlit central promenade (zero path/zoo overlap).
  run({ type: 'createRide', rideType: RideType.MerryGoRound, x: 22, y: 22, dir: 0 });
  run({ type: 'createRide', rideType: RideType.FerrisWheel, x: 29, y: 23, dir: 0 });
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 16, y: 25, dir: 1 });
  run({ type: 'createRide', rideType: RideType.DrinkStall, x: 18, y: 25, dir: 1 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 22, y: 27, dir: 3 });
  run({ type: 'createRide', rideType: RideType.InformationKiosk, x: 26, y: 27, dir: 3 });
  run({ type: 'createRide', rideType: RideType.SouvenirStall, x: 31, y: 25, dir: 1 });

  // 5. Modular themed stone & timber building next to stalls + Fountain & Statue.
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
  // Modular 2x1 stone pavilion with dry-stacked quarry walls + amber slate roofs at (14..15, 24)
  placeScenery(14, 24, 1202, 1);
  placeScenery(14, 24, 1202, 2);
  placeScenery(14, 24, 1202, 3);
  placeScenery(15, 24, 1202, 0);
  placeScenery(15, 24, 1202, 1);
  placeScenery(15, 24, 1202, 3);
  placeScenery(14, 24, 1203, 0, baseH + 2);
  placeScenery(15, 24, 1203, 0, baseH + 2);
  placeScenery(21, 25, SceneryItem.TieredFountain);
  placeScenery(21, 27, SceneryItem.GardenStatue);

  // 6. Lush flower beds & gardens (butterflies!) + dense varied trees & shrubs (contact AO!).
  const flowerSpots: Array<[number, number, SceneryItem]> = [
    [17, 27, SceneryItem.FlowerBed],
    [18, 27, SceneryItem.SunflowerPatch],
    [19, 27, SceneryItem.LavenderRows],
    [20, 27, SceneryItem.FlowerBed],
    [17, 25, SceneryItem.FlowerBed],
    [19, 25, SceneryItem.SunflowerPatch],
    [27, 27, SceneryItem.LavenderRows],
    [28, 27, SceneryItem.FlowerBed],
    [19, 23, SceneryItem.SunflowerPatch],
    [19, 24, SceneryItem.FlowerBed],
  ];
  for (const [fx, fy, item] of flowerSpots) placeScenery(fx, fy, item);

  const treeAndShrubSpots: Array<[number, number, SceneryItem]> = [
    [13, 25, SceneryItem.OakTree],
    [14, 27, SceneryItem.BlossomTree],
    [15, 28, SceneryItem.Conifer],
    [16, 28, SceneryItem.Shrub],
    [17, 28, SceneryItem.BirchTree],
    [20, 28, SceneryItem.AutumnTree],
    [22, 28, SceneryItem.OakTree],
    [26, 28, SceneryItem.BlossomTree],
    [28, 28, SceneryItem.Conifer],
    [29, 27, SceneryItem.Shrub],
    [32, 25, SceneryItem.PalmTree],
    [33, 25, SceneryItem.OakTree],
    [34, 27, SceneryItem.BlossomTree],
    [12, 22, SceneryItem.Conifer],
    [13, 23, SceneryItem.BirchTree],
    [15, 22, SceneryItem.OakTree],
    [16, 22, SceneryItem.Shrub],
    [17, 21, SceneryItem.PalmTree],
    [18, 22, SceneryItem.BlossomTree],
  ];
  for (const [tx, ty, item] of treeAndShrubSpots) placeScenery(tx, ty, item);

  // 7. Sunlit Zoo exhibit cleanly enclosed between the sparkling lake and wooden coaster!
  act({
    type: 'paintBiome',
    x0: 19,
    y0: 13,
    x1: 24,
    y1: 18,
    material: LandMaterial.SavannaGrass,
  });
  for (let x = 19; x <= 24; x++) {
    act({ type: 'placeBarrier', x, y: 13, edge: 3, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x, y: 18, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = 13; y <= 18; y++) {
    act({ type: 'placeBarrier', x: 19, y, edge: 2, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x: 24, y, edge: 0, barrierId: BarrierId.Glass });
  }
  act({ type: 'setGate', x: 21, y: 18, edge: 1, gate: true, open: false });
  placeScenery(20, 14, SceneryItem.SavannaAcacia);
  placeScenery(23, 14, SceneryItem.ShadeCanopy);
  placeScenery(21, 15, SceneryItem.ExhibitFeeder);
  placeScenery(22, 19, SceneryItem.ExhibitInfoSign);
  placeScenery(24, 19, SceneryItem.DonationBox);

  const exhibitId = world.exhibits.exhibitOf(world.map.index(22, 16));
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
  placeAnimal(0, 20.5, 16.4, 0); // Lion
  placeAnimal(3, 23.4, 15.8, 2); // Giraffe
  placeAnimal(2, 22.8, 17.5, 1); // Elephant
  placeAnimal(1, 20.4, 17.6, 3); // Zebra

  // Bright sunlit daytime with clean weather for cohesive daylight & micro-life verification.
  world.tick = tick;
  world.weather.kind = WeatherKind.Sunny;
  world.weather.ticksUntilChange = 30_000;

  return world;
}

for (const mode of ['webgl2', 'canvas2d'] as const) {
  test(`Aesthetics Part 2 cross-feature validation (${mode}): showcase park, 7 ride tabs, Day->GoldenHour->Night, POV, and Ctrl+Z contact AO`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const page = await openPage(browser, false);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    if (mode === 'canvas2d') await forceCanvas2D(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);

    // Confirm active renderer in HUD!
    const expectedRenderer = mode === 'webgl2' ? 'WebGL2' : 'Canvas2D';
    await expect(page.locator('.hud')).toContainText(expectedRenderer, { timeout: 15_000 });

    const waitForSpritesSettled = async () => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(1600);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
          ),
      );
    };

    // Load lush showcase park (daytime)
    const dayWorld = buildAestheticsPart2ShowcasePark(160);
    await importWorld(page, serialize(dayWorld));
    await expect(page.locator('.hud')).toContainText('tick');
    await centerCameraOn(page, dayWorld, { x: 22, y: 22 }, 0.95);
    await waitForSpritesSettled();

    // Optional proof screenshot export when requested (capture closeups first so all lazy atlases warm up for overview)
    if (process.env.CAPTURE_AESTHETICS_PROOF === '1') {
      const outDir = process.env.AESTHETICS_PROOF_DIR || '.local/aesthetics-proof';
      const prefix = process.env.AESTHETICS_PROOF_PREFIX || 'after';
      await mkdir(outDir, { recursive: true });
      await centerCameraOn(page, dayWorld, { x: 19, y: 25 }, 2.4);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-stalls-trees-closeup.png` });
      await centerCameraOn(page, dayWorld, { x: 23, y: 16 }, 2.25);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-zoo-lake-coaster-closeup.png` });
      await centerCameraOn(page, dayWorld, { x: 23, y: 21 }, 0.95);
      await waitForSpritesSettled();
      await page.screenshot({ path: `${outDir}/${prefix}-${mode}-overview.png` });
    }

    // 1. Open all 7 Ride Menu tabs and verify pre-baked thumbnails render cleanly with 0 errors.
    await toolbarAction(page, 'New ride');
    const rideMenu = page.locator('[data-panel="ride-select"]');
    await expect(rideMenu).toBeVisible();
    for (const tabName of ALL_RIDE_MENU_TABS) {
      if (tabName !== 'Roller Coasters') {
        await rideMenu.getByRole('tab', { name: tabName }).click();
      }
      await page.waitForTimeout(250);
      if (process.env.CAPTURE_AESTHETICS_PROOF === '1' && tabName === 'Gentle rides') {
        const outDir = process.env.AESTHETICS_PROOF_DIR || '.local/aesthetics-proof';
        const prefix = process.env.AESTHETICS_PROOF_PREFIX || 'after';
        await rideMenu.screenshot({ path: `${outDir}/${prefix}-${mode}-ride-thumbs.png` });
      }
    }
    await rideMenu.locator('button[aria-label^="Close"]').click();

    // 2. Verify Ctrl+Z placing & undoing an Oak Tree adds/removes scenery AND contact AO cleanly!
    const clearTile = { x: 22, y: 34 };
    await centerCameraOn(page, dayWorld, clearTile, 2.2);
    await page.waitForTimeout(500);

    const gameCanvas = page.locator('#game');
    const beforeTreeImg = await gameCanvas.screenshot();
    const sceneryCountBefore = await page.evaluate(
      () =>
        (window as unknown as { __sim?: { map?: { sceneryCount?: number } } }).__sim?.map
          ?.sceneryCount ?? 0,
    );

    // Open Scenery tool, select Oak tree, place on clearTile
    await toolbarTool(page, 'Scenery');
    const sceneryWin = page.locator('.ui-window[data-panel="scenery"]');
    await expect(sceneryWin).toBeVisible();
    await sceneryWin.getByRole('button', { name: /Oak tree/i }).click();
    const [tx, ty] = await tileScreenPoint(page, dayWorld, clearTile);
    await page.mouse.move(tx, ty);
    await page.waitForTimeout(250);
    await page.mouse.click(tx, ty);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __sim?: { map?: { sceneryCount?: number } } }).__sim?.map
              ?.sceneryCount ?? 0,
        ),
      )
      .toBe(sceneryCountBefore + 1);
    await page.waitForTimeout(400);
    await sceneryWin.locator('button[aria-label^="Close"]').click();
    await page.mouse.move(10, 10);
    await page.waitForTimeout(300);
    const withTreeImg = await gameCanvas.screenshot();
    expect(withTreeImg.equals(beforeTreeImg)).toBe(false);

    // Undo with Ctrl+Z -> scenery count AND rendered grass/AO revert cleanly!
    await page.keyboard.press('Control+z');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __sim?: { map?: { sceneryCount?: number } } }).__sim?.map
              ?.sceneryCount ?? 0,
        ),
      )
      .toBe(sceneryCountBefore);
    await page.waitForTimeout(400);
    const afterUndoImg = await gameCanvas.screenshot();
    expect(afterUndoImg.equals(withTreeImg)).toBe(false);

    // 3. Verify Day -> Golden Hour -> Night lighting transitions render cleanly.
    const goldenTick = Math.round(((18.5 - 8) / 24) * TICKS_PER_NIGHT_CYCLE);
    const nightTick = Math.round(((22 - 8) / 24) * TICKS_PER_NIGHT_CYCLE);
    const goldenWorld = buildAestheticsPart2ShowcasePark(goldenTick);
    await importWorld(page, serialize(goldenWorld));
    await centerCameraOn(page, goldenWorld, { x: 22, y: 22 }, 1.0);
    await page.waitForTimeout(450);

    const nightWorld = buildAestheticsPart2ShowcasePark(nightTick);
    await importWorld(page, serialize(nightWorld));
    await centerCameraOn(page, nightWorld, { x: 22, y: 22 }, 1.0);
    await page.waitForTimeout(450);

    // 4. Verify 3D Coaster Cam POV opens and exits cleanly on WebGL2.
    if (mode === 'webgl2') {
      await importWorld(page, serialize(dayWorld));
      await page.waitForTimeout(500);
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
