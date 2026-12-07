import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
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
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

const PROOF_DIR = process.env.RCT_VISUALS_PROOF_DIR || '';
const PROOF_PREFIX = process.env.RCT_VISUALS_PREFIX || 'after';

function buildRctVisualShowcaseWorld() {
  const world = flatWorld(44, 7771);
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
    RideType.MerryGoRound,
    RideType.FerrisWheel,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
    RideType.SouvenirStall,
  ]) {
    world.research.unlocked.add(id);
  }

  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });

  // 1. Gently rolling sunlit hills (west-north) using real smooth raiseLand
  run({ type: 'raiseLand', x: 8, y: 7, width: 5, height: 4 });
  run({ type: 'raiseLand', x: 9, y: 8, width: 3, height: 2 });

  // 2. Sheer 4-level cliff terrace (north-center) at H=6 with natural sod edge & masonry flank
  for (let y = 7; y <= 11; y++) {
    for (let x = 16; x <= 22; x++) {
      const idx = world.map.index(x, y);
      world.map.setTileElevation(idx, baseH + 4, 0);
      const edge = x >= 21 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural;
      const mat = y <= 8 && x <= 17 ? LandMaterial.Meadow : LandMaterial.Grass;
      world.map.terrain[idx] = terrainAppearance(mat, 0, edge);
      world.map.refreshTileSurface(idx);
    }
  }
  // Compact natural cliff step right beside our close-up path/bridge showcase at (17..19, 13..15)
  for (let y = 13; y <= 15; y++) {
    for (let x = 17; x <= 19; x++) {
      const idx = world.map.index(x, y);
      world.map.setTileElevation(idx, baseH + 3, 0);
      world.map.terrain[idx] = terrainAppearance(
        LandMaterial.Meadow,
        0,
        x === 19 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural,
      );
      world.map.refreshTileSurface(idx);
    }
  }

  // Biome palette accent patches on the sunlit lawn (Meadow, Sand, Dirt, Rock, Frost)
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
  paintRect(13, 19, 16, 22, LandMaterial.Meadow);
  paintRect(6, 13, 8, 19, LandMaterial.Sand);
  paintRect(24, 11, 26, 13, LandMaterial.Rock);
  paintRect(24, 9, 26, 10, LandMaterial.TundraSnow);
  paintRect(15, 23, 17, 25, LandMaterial.Dirt);

  // 3. Large scenic lake (west-center) with gently sloped sandy banks + sheer cliff side
  run({ type: 'lowerLand', x: 8, y: 13, width: 7, height: 6 });
  run({ type: 'lowerLand', x: 9, y: 14, width: 5, height: 4 });
  for (let y = 13; y <= 18; y++) {
    for (let x = 8; x <= 14; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! < baseH) {
        world.map.waterLevel[idx] = baseH;
        world.map.terrain[idx] = terrainAppearance(LandMaterial.Sand, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  }

  // 4. Multi-style footpath promenade (CrazyPaving, Brick, Tarmac, Boardwalk) + park entrance
  const promenade: Array<[number, number]> = [
    ...row(21, 15, 29),
    ...row(22, 16, 26),
    [16, 15],
    [16, 16],
    [16, 17],
    [16, 18],
    [16, 19],
    [16, 20],
    ...row(30, 19, 29),
    [29, 22],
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

  // Assign distinct path styles + benches/lamps/bins for close-up inspection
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
      if (py === 21 && px >= 17 && px <= 25 && px !== 20 && px !== 22) {
        world.map.elFlags[el] |= px % 2 === 0 ? PathFlag.Bench : PathFlag.Lamp;
      }
      if (py === 22 && (px === 17 || px === 20 || px === 24)) {
        world.map.elFlags[el] |= PathFlag.Bin;
      }
    }
  }

  // 5. Elevated footpath bridges across all 3 support families (Steel, Timber, Masonry)
  const connectY = 0b00001010;
  const addBridgeTile = (x: number, y: number, z: number, style: PathStyle) => {
    const el = world.map.addElement(world.map.index(x, y), ElementType.Path, z, z + 2, connectY, 0);
    if (el >= 0) world.map.pathStyle[el] = style;
  };
  // 5a. Masonry/Brick elevated bridge near cliff & path close-up at x=20, y=15..20, z=baseH+2 (level 4)
  for (let y = 15; y <= 20; y++) addBridgeTile(20, y, baseH + 2, PathStyle.Brick);
  // 5b. Timber/Boardwalk elevated bridge over Zoo exhibit at x=11, y=23..29, z=baseH+3 (level 5, clears barriers)
  for (let y = 23; y <= 29; y++) addBridgeTile(11, y, baseH + 3, PathStyle.Boardwalk);
  // 5c. Steel/Tarmac elevated overhead bridge spanning Aquarium tank at x=22, y=23..29, z=baseH+4 (level 6)
  for (let y = 23; y <= 29; y++) addBridgeTile(22, y, baseH + 4, PathStyle.Tarmac);

  // 6. Colorful Rides, Wooden Coaster, Stalls & Scenery
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 26, y: 12, dir: 0 });
  const coasterId = world.rides.slotToId[0]!;
  const plan = planDesign(briar, coasterId, { x: 26, y: 12, level: baseH, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId: coasterId, state: 2 });

  run({ type: 'createRide', rideType: RideType.MerryGoRound, x: 23, y: 16, dir: 0 });
  run({ type: 'createRide', rideType: RideType.FerrisWheel, x: 32, y: 22, dir: 0 });
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 18, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.DrinkStall, x: 23, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 25, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.SouvenirStall, x: 27, y: 20, dir: 1 });

  // Lush trees & flower beds
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    [17, 19, SceneryItem.FlowerBed],
    [21, 19, SceneryItem.SunflowerPatch],
    [22, 19, SceneryItem.FlowerBed],
    [26, 19, SceneryItem.LavenderRows],
    [15, 19, SceneryItem.OakTree],
    [15, 16, SceneryItem.BlossomTree],
    [15, 13, SceneryItem.Conifer],
    [21, 14, SceneryItem.BirchTree],
    [26, 16, SceneryItem.OakTree],
    [28, 18, SceneryItem.BlossomTree],
    [17, 23, SceneryItem.FlowerBed],
    [18, 23, SceneryItem.OakTree],
    [18, 26, SceneryItem.BlossomTree],
    [16, 28, SceneryItem.Conifer],
    [27, 22, SceneryItem.TieredFountain],
  ];
  for (const [sx, sy, item] of scenerySpots) {
    placeScenery(world.map, sx, sy, item, 0);
  }

  // 7. Sunlit Savanna Zoo Exhibit (south-west, x=8..14, y=24..29) spanned by Timber bridge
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
  placeScenery(world.map, 9, 25, SceneryItem.SavannaAcacia, 0);
  placeScenery(world.map, 13, 25, SceneryItem.ExhibitFeeder, 0);

  // 8. Deep-Water Aquarium Glass Tank (south-east, x=21..28, y=24..29, H=2 -> waterLevel=6)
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
  placeScenery(world.map, 24, 31, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 26, 31, SceneryItem.ExhibitInfoSign, 0);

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
  // Savanna Zoo animals
  placeAnimalAt(0, zooId, 10.2, 27.4, baseH, AnimalSex.Male, AnimalPoseState.Idle, 0); // Lion
  placeAnimalAt(3, zooId, 13.0, 26.8, baseH, AnimalSex.Male, AnimalPoseState.Idle, 2); // Giraffe

  // Aquarium marine species (all 4 flagship species)
  placeAnimalAt(20, tankId, 25.2, 27.5, 6.2, AnimalSex.Female, AnimalPoseState.Playing, 0); // Breaching Dolphin
  placeAnimalAt(20, tankId, 23.6, 28.4, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 1); // Swimming Dolphin
  placeAnimalAt(21, tankId, 25.8, 28.6, 4.3, AnimalSex.Male, AnimalPoseState.Walking, 0); // Male Orca
  placeAnimalAt(21, tankId, 26.6, 26.4, 4.7, AnimalSex.Female, AnimalPoseState.Walking, 2); // Female Orca
  placeAnimalAt(22, tankId, 27.3, 28.2, 3.6, AnimalSex.Male, AnimalPoseState.Stalking, 0); // Great White Shark
  placeAnimalAt(23, tankId, 26.8, 25.4, 3.8, AnimalSex.Female, AnimalPoseState.Playing, 1); // Manta Ray

  // Staff & Guests walking along promenades, underwater viewing gallery, and overhead bridges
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
  for (const gx of [17, 18, 19, 21, 23, 25]) spawnGuestAt(gx, 21, baseH, 0);
  for (const gx of [17, 19, 22, 24]) spawnGuestAt(gx, 22, baseH, 2);
  for (const gx of [21, 23, 24, 25, 26, 27, 28]) spawnGuestAt(gx, 30, baseH, 3);
  for (const gy of [25, 27, 28]) spawnGuestAt(29, gy, baseH, 2);
  for (const gy of [25, 27]) spawnGuestAt(22, gy, baseH + 4, 0);
  for (const gy of [16, 18]) spawnGuestAt(20, gy, baseH + 2, 1);

  // Advance a few ticks so coaster train rolls out and water animations settle
  for (let t = 0; t < 16; t++) sim.step();

  return {
    world,
    bytes: serialize(world),
    cliffTopTile: { x: 18, y: 14 }, // H=5 sheer natural cliff top for PR #316 picking check
    editableFlatTile: { x: 14, y: 11 }, // Open grass tile for Ctrl+Z undo/redo check
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates RCT terrain/cliff/water/path/bridge visuals + sheer-cliff picking, Cut-Away/See-Through & Ctrl+Z on ${backend}`, async ({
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
    const park = buildRctVisualShowcaseWorld();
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

    // Warm up all lazy atlas pages across the park (coasters, rides, stalls, zoo & marine animals)
    await centerCameraOn(page, park.world, { x: 20, y: 20 }, 0.85);
    await page.waitForTimeout(5500);
    await centerCameraOn(page, park.world, { x: 25, y: 27 }, 2.4);
    await page.waitForTimeout(3000);

    // 2. Close-up (>= 2.2x) of meadow grass + clean cliff sod rim + brick/stone/tarmac paths + sleek bridge supports
    await centerCameraOn(page, park.world, { x: 19, y: 19 }, 2.4);
    await page.waitForTimeout(1800);
    await saveProof('02-grass-cliff-paths-supports');

    // 3. Close-up (>= 2.2x) of Aquarium Glass Tank with luminous turquoise water, underwater gallery & sleek overhead bridge
    await centerCameraOn(page, park.world, { x: 25, y: 27 }, 2.4);
    await page.waitForTimeout(1800);
    await saveProof('03-aquarium-water-bridge');

    // 1. Lush park overview (all lazy coaster, ride, stall, zoo-wall & animal pages now 100% loaded!)
    await centerCameraOn(page, park.world, { x: 20, y: 20 }, 0.85);
    await page.waitForTimeout(2000);
    await saveProof('01-park-overview');

    // 4. Cross-feature verification: PR #316 sheer-cliff picking (land cursor picks elevated cliff top H=5)
    await centerCameraOn(page, park.world, park.cliffTopTile, 1.5);
    await page.waitForTimeout(600);
    await toolbarAction(page, 'Land');
    const landWin = page.getByRole('group', { name: 'Land', exact: true });
    await expect(landWin).toBeVisible();
    const [cliffX, cliffY] = await tileScreenPoint(page, park.world, park.cliffTopTile);
    const expectedCliffIndex = park.world.map.index(park.cliffTopTile.x, park.cliffTopTile.y);
    const cursor = page.locator('.land-overlay .land-sel').first();
    await expect(async () => {
      await page.mouse.move(cliffX, cliffY);
      await expect(cursor).toBeVisible({ timeout: 1500 });
      const tileAttr = await cursor.getAttribute('data-tile');
      expect(Number(tileAttr)).toBe(expectedCliffIndex);
    }).toPass({ timeout: 20_000, intervals: [500] });

    // 5. Cross-feature verification: Ctrl+Z Undo & Ctrl+Shift+Z Redo on land raise drag
    const [flatX, flatY] = await tileScreenPoint(page, park.world, park.editableFlatTile);
    const flatIdx = park.world.map.index(park.editableFlatTile.x, park.editableFlatTile.y);
    const heightBefore = await page.evaluate(
      (idx) => (window as unknown as { __map: { heights: Uint8Array } }).__map.heights[idx]!,
      flatIdx,
    );
    await page.mouse.move(flatX, flatY);
    await page.waitForTimeout(250);
    await page.mouse.down();
    await page.mouse.move(flatX, flatY - 48, { steps: 10 });
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(
          (idx) => (window as unknown as { __map: { heights: Uint8Array } }).__map.heights[idx]!,
          flatIdx,
        ),
      )
      .toBeGreaterThan(heightBefore);

    await page.keyboard.press('Control+z');
    await expect
      .poll(() =>
        page.evaluate(
          (idx) => (window as unknown as { __map: { heights: Uint8Array } }).__map.heights[idx]!,
          flatIdx,
        ),
      )
      .toBe(heightBefore);

    await page.keyboard.press('Control+Shift+Z');
    await expect
      .poll(() =>
        page.evaluate(
          (idx) => (window as unknown as { __map: { heights: Uint8Array } }).__map.heights[idx]!,
          flatIdx,
        ),
      )
      .toBeGreaterThan(heightBefore);
    await page.keyboard.press('Control+z');
    await landWin.getByRole('button', { name: 'Close Land' }).click();

    // 6. Cross-feature verification: PR #324 Cut-Away View + See-Through Paths & Supports
    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await expect(viewWin.getByRole('button', { name: 'Cut-Away View (C)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const seePathsBox = viewWin.getByRole('checkbox', { name: 'See-Through Paths & Supports' });
    await seePathsBox.check();
    await expect(seePathsBox).toBeChecked();
    const filterHud = page.locator('.view-filter-hud');
    await expect(filterHud).toBeVisible();
    await expect(filterHud).toContainText('Cut-Away H=4');
    await page.waitForTimeout(400);
    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await expect(filterHud).toBeHidden();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    expect(consoleErrors).toEqual([]);
  });
}
