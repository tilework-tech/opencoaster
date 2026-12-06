import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './support/test';
import type { Page, TestInfo } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { deserialize, SAVE_VERSION, serialize } from '../src/save/save';
import { TILE_UNITS } from '../src/sim/core/constants';
import { UndoManager } from '../src/sim/core/undo';
import { setParkEntrance } from '../src/sim/guests/park';
import { GuestState, spawnGuest } from '../src/sim/guests/guest-store';
import { layPath, row } from '../src/sim/integration/fixtures';
import {
  buildCircuit,
  createCoaster,
  flatOwnedSim,
  SMALL_CIRCUIT,
} from '../src/sim/rides/coaster-fixtures';
import { PieceMode } from '../src/sim/track/track-types';
import { RideType } from '../src/sim/rides/ride-types';
import {
  applyAreaBlueprint,
  captureAreaBlueprint,
  rotateAreaBlueprint,
} from '../src/sim/map/area-blueprint';
import { placeScenery, removeScenery, SCENERY_CATALOG, SceneryItem } from '../src/sim/map/scenery';
import { LandMaterial } from '../src/sim/map/styles';
import { ElementType } from '../src/sim/map/tile-map';
import { applyTileElementEdit } from '../src/sim/map/tile-inspector';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { collectAquariumMetrics, edgeHasAquariumGlass } from '../src/sim/zoo/aquarium';
import { exhibitAviaryCoverage, exhibitIsAviaryRoofed } from '../src/sim/zoo/aviary';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { exhibitMarinePerformers, ShowPhase } from '../src/sim/zoo/marine-shows';
import { TalkPhase } from '../src/sim/zoo/keeper-talks';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

test.use({ serviceWorkers: 'block' });

const PROOF_DIR = process.env.SWEEP3_PROOF_DIR || '';

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function saveProof(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (!PROOF_DIR) return;
  await mkdir(PROOF_DIR, { recursive: true });
  const buf = await page.screenshot({ timeout: 30_000 });
  await writeFile(join(PROOF_DIR, name), buf);
  await writeFile(testInfo.outputPath(name), buf);
}

async function enablePerfHud(page: Page): Promise<void> {
  await toolbarAction(page, 'Game options');
  await page.getByRole('tab', { name: 'Display' }).click();
  const overlay = page.getByRole('checkbox', { name: 'Performance overlay' });
  if (!(await overlay.isChecked())) await overlay.check();
  await page.getByRole('button', { name: 'Close Options' }).click();
}

/**
 * Builds an all-in-one cross-feature mega-park uniting:
 * - Matrix 1: Sheer cliffs + sloped ramps + flat/elevated footpaths + pass-through arch + scaffolded coaster station
 * - Matrix 2: Multi-story scenery pavilion (walls + elevated roof + path) for Pro-Builder, Cut-Away & Blueprints
 * - Matrix 3: Roofed Walk-Through Aviary (WalkThroughGate + AviaryMeshCanopy + AviaryPerchTree + all 6 birds 28–33)
 *             + Predator Exhibit (Lion, Steel Keeper Gate, Overhead Guest Bridge, Keeper Talk Podium)
 * - Matrix 4: Grand Aquarium (Phase 1A + 1B + 2 together: AquariumGlass + WaterFilter 10080 + ALL 4 enrichment
 *             10081–10084 + underwater viewing gallery + overhead bridge + AquariumBleachers 10085 + MarineShowPodium
 *             10086 + species from BOTH 1A [20–23] and 1B [24–27] ready for live Dolphin/Orca/Beluga Splash Show!)
 * - Matrix 5: Synchronized Dueling Coasters ready for Heatmap + 3D Coaster Cam POV + 8x/16x Hyper-Speed!
 */
function buildCrossFeatureMegaPark() {
  const sim = flatOwnedSim(777);
  const world = sim.world;
  const undo = new UndoManager();
  sim.commandHook = undo;
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 10_000_000;
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) world.map.refreshTile(i);

  // Main spine walkway + park entrance
  layPath(world, [...row(26, 8, 30), [14, 27], [14, 28], [14, 29]]);
  setParkEntrance(world, 14, 29);
  world.park.spawns = [{ x: 14, y: 29 }];

  // === MATRIX 1: Sheer Cliffs + Sloped Ramp + Elevated Bridge + Pass-Through Arch + Scaffolded Coaster ===
  // Raise a sheer cliff plateau at (6..8, 22..24) beside path at y=26, leaving adjacent tiles completely isolated!
  sim.enqueue({ type: 'raiseLand', x: 6, y: 22, width: 3, height: 3, sheer: true });
  sim.enqueue({ type: 'raiseLand', x: 6, y: 22, width: 3, height: 3, sheer: true });
  sim.applyPendingCommands();
  expect(world.map.heights[world.map.index(7, 23)]).toBe(baseH + 2);
  expect(world.map.heights[world.map.index(9, 23)]).toBe(baseH); // sheer cliff isolation!

  // Place elevated bridge + pass-through arch beside the sheer cliff, and test Ctrl+Z undo/redo
  sim.enqueue({ type: 'placePath', x: 9, y: 25, z: baseH });
  sim.enqueue({ type: 'placePath', x: 9, y: 24, z: baseH + 2 });
  sim.enqueue({ type: 'placeScenery', x: 9, y: 25, item: SceneryItem.StoneArch, rotation: 0 });
  sim.applyPendingCommands();
  expect(undo.undo(world).ok).toBe(true); // undo StoneArch
  expect(undo.redo(world).ok).toBe(true); // redo StoneArch

  // === MATRIX 5: Synchronized Dueling Coasters (two adjacent stations facing East, dir=0) ===
  const coasterA = createCoaster(sim, RideType.WoodenCoaster, 20, 28);
  const coasterB = createCoaster(sim, RideType.WoodenCoaster, 20, 27);
  const southLoop = [
    SMALL_CIRCUIT[0],
    SMALL_CIRCUIT[0],
    SMALL_CIRCUIT[0],
    ...SMALL_CIRCUIT.slice(1, 11),
    ['flat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ...SMALL_CIRCUIT.slice(11),
  ] as const;
  const northLoop = southLoop.map(
    ([name, mode]) => [name === 'smallRight' ? 'smallLeft' : name, mode] as const,
  );
  buildCircuit(sim, coasterA, southLoop, { x: 20, y: 28, z: baseH + 2, dir: 0 });
  buildCircuit(sim, coasterB, northLoop, { x: 20, y: 27, z: baseH + 2, dir: 0 });

  // Test PR #305 scaffolding: lower ground under coaster station & undo cleanly!
  const underStationH = world.map.heights[world.map.index(20, 28)]!;
  sim.enqueue({ type: 'lowerLand', x: 20, y: 28, width: 1, height: 1, sheer: true });
  sim.applyPendingCommands();
  expect(world.map.heights[world.map.index(20, 28)]).toBe(underStationH - 1);
  expect(undo.undo(world).ok).toBe(true);
  expect(world.map.heights[world.map.index(20, 28)]).toBe(underStationH);

  // Test & synchronize both dueling coasters so trains launch & populate telemetry!
  sim.enqueue({ type: 'setRideStationSync', rideId: coasterA, enabled: true });
  sim.enqueue({ type: 'setRideStationSync', rideId: coasterB, enabled: true });
  sim.enqueue({ type: 'setRideStatus', rideId: coasterA, status: 'test' });
  sim.enqueue({ type: 'setRideStatus', rideId: coasterB, status: 'test' });
  sim.applyPendingCommands();

  // === MATRIX 2: Multi-Story Structure + Tile Inspector + Area Blueprints + Zero Clearance ===
  const stoneWall = SceneryItem.StoneFence;
  const roofItem = SCENERY_CATALOG.find((s) => s.roof && !s.rideOnly)!.id;
  placeScenery(world.map, 10, 23, stoneWall, 0, baseH, undefined, false, 1, 2);
  placeScenery(world.map, 10, 23, roofItem, 0, baseH + 3, undefined, false, 2, 4);
  const bp = captureAreaBlueprint(world.map, 10, 23, 10, 23, 'Tower Bay');
  expect(bp).not.toBeNull();
  const rotatedBp = rotateAreaBlueprint(bp!, 1);
  expect(applyAreaBlueprint(world, 11, 23, 0, rotatedBp)).toBe(true);

  // Verify Zero Clearance allows Tile Inspector to nudge an overlapping wall cleanly
  world.cheats.zeroClearance = true;
  expect(
    applyTileElementEdit(world, {
      action: 'nudgeUp',
      target: { kind: 'scenery', x: 11, y: 23, base: baseH, item: stoneWall, facing: 1 },
    }),
  ).toBe(true);
  world.cheats.zeroClearance = false;

  // === MATRIX 4: Grand Aquarium (Phase 1A + 1B + 2 ALL TOGETHER!) ===
  // Raised stadium terrace along y=10..11 (H=6) flush with water + lower underwater promenade at y=18 (H=2)
  for (let y = 10; y <= 11; y++) {
    for (let x = 11; x <= 18; x++) {
      world.map.setTileElevation(world.map.index(x, y), baseH + 4, 0);
    }
  }
  layPath(world, [
    ...row(11, 11, 18),
    ...row(10, 11, 18),
    ...row(18, 10, 19),
    [19, 17],
    [19, 16],
    [19, 15],
    [19, 14],
    [19, 13],
    [19, 12],
    [14, 19],
    [14, 20],
    [14, 21],
    [14, 22],
    [14, 23],
    [14, 24],
    [14, 25],
  ]);
  for (let y = 12; y <= 17; y++) {
    for (let x = 11; x <= 18; x++) {
      const idx = world.map.index(x, y);
      world.map.terrain[idx] = LandMaterial.Sand;
      world.map.refreshTileSurface(idx);
    }
  }
  // Overhead viewing bridge spanning across west bay of tank (x=12, y=11..17, z=baseH+4)
  for (let y = 11; y <= 17; y++) {
    world.map.addElement(
      world.map.index(12, y),
      ElementType.Path,
      baseH + 4,
      baseH + 6,
      0b00001111,
      0,
    );
  }
  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };
  for (let x = 11; x <= 18; x++) {
    act({ type: 'placeBarrier', x, y: 12, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 17, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 12; y <= 17; y++) {
    act({ type: 'placeBarrier', x: 11, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 18, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }
  for (let step = 0; step < 4; step++) {
    sim.enqueue({ type: 'raiseWater', x: 14, y: 14, width: 1, height: 1 });
    sim.applyPendingCommands();
  }
  refreshExhibits(world, true);
  const tankId = world.exhibits.exhibitOf(world.map.index(14, 14));
  expect(tankId).toBeGreaterThan(0);

  // Place Phase 1A WaterFilter (10080) + ALL 4 Phase 1B enrichment props (10081–10084)
  // + Phase 2 AquariumBleachers (10085) & MarineShowPodium (10086)
  expect(placeScenery(world.map, 10, 15, SceneryItem.WaterFilter, 0)).toBe(true);
  expect(placeScenery(world.map, 13, 13, SceneryItem.CoralReefCluster, 0)).toBe(true);
  expect(placeScenery(world.map, 17, 13, SceneryItem.KelpForest, 0)).toBe(true);
  expect(placeScenery(world.map, 14, 16, SceneryItem.SunkenShipwreck, 0)).toBe(true);
  expect(placeScenery(world.map, 16, 15, SceneryItem.DolphinJumpRing, 0)).toBe(true);
  expect(placeScenery(world.map, 14, 11, SceneryItem.MarineShowPodium, 1)).toBe(true);
  expect(placeScenery(world.map, 15, 11, SceneryItem.AquariumBleachers, 1)).toBe(true);
  expect(placeScenery(world.map, 16, 11, SceneryItem.AquariumBleachers, 1)).toBe(true);

  // Adopt marine species from BOTH Phase 1A (Dolphin 20, Orca 21, Shark 22, Manta 23)
  // AND Phase 1B (Sea Turtle 24, Octopus 25, Beluga 26, Reef Fish 27)!
  const marineSpecies = [20, 21, 22, 23, 24, 25, 26, 27] as const;
  for (let i = 0; i < marineSpecies.length; i++) {
    const sid = marineSpecies[i]!;
    const def = SPECIES_BY_ID[sid]!;
    expect(def.marine).toBe(true);
    spawnAnimal(
      world,
      def,
      tankId,
      world.map.index(13 + (i % 5), 14 + Math.floor(i / 5)),
      i % 2 === 0 ? AnimalSex.Male : AnimalSex.Female,
      0,
    );
  }

  // Test Water Clarity drop when unfiltered -> recovery with filter
  expect(removeScenery(world.map, 10, 15)).toBe(SceneryItem.WaterFilter);
  const startClarity = collectAquariumMetrics(world, tankId)!.clarity;
  for (let t = 0; t < 260; t++) sim.step();
  const droppedClarity = collectAquariumMetrics(world, tankId)!.clarity;
  expect(droppedClarity).toBeLessThan(startClarity);
  expect(placeScenery(world.map, 10, 15, SceneryItem.WaterFilter, 0)).toBe(true);
  for (let t = 0; t < 260; t++) sim.step();
  expect(collectAquariumMetrics(world, tankId)!.clarity).toBeGreaterThan(droppedClarity);

  // Test Bulldozer adjacent WaterFilter safety (tank glass stays intact!) + Undo restores filter
  sim.enqueue({ type: 'clearScenery', x: 10, y: 15, width: 1, height: 1 });
  sim.applyPendingCommands();
  expect(edgeHasAquariumGlass(world.map, world.map.index(11, 15), 2)).toBe(true);
  expect(undo.undo(world).ok).toBe(true);

  // Hire Aquarist/Zookeeper + seed audience on bleachers & trigger live Marine Splash Show!
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const kSlot = world.staff.count - 1;
    world.staff.cols.x[kSlot] = 14 * TILE_UNITS + (TILE_UNITS >> 1);
    world.staff.cols.y[kSlot] = 11 * TILE_UNITS + (TILE_UNITS >> 1);
    world.staff.cols.z[kSlot] = world.map.heightAt(
      world.staff.cols.x[kSlot]!,
      world.staff.cols.y[kSlot]!,
    );
  }
  for (let i = 0; i < 8; i++) {
    if (spawnGuest(world)) {
      const slot = world.guests.count - 1;
      const gx = 15 + (i % 2);
      const gy = 11;
      world.guests.cols.x[slot] = gx * TILE_UNITS + (TILE_UNITS >> 1);
      world.guests.cols.y[slot] = gy * TILE_UNITS + (TILE_UNITS >> 1);
      world.guests.cols.z[slot] = world.map.heightAt(
        world.guests.cols.x[slot]!,
        world.guests.cols.y[slot]!,
      );
      world.guests.cols.cash[slot] = 10_000;
      world.guests.cols.state[slot] = GuestState.Wandering;
    }
  }
  const showPodiumTile = world.map.index(14, 11);
  act({ type: 'startMarineShow', tile: showPodiumTile });
  for (let t = 0; t < 110; t++) sim.step();
  const liveShow = world.marineShows.podiums.get(showPodiumTile);
  expect(liveShow?.phase).toBe(ShowPhase.Active);
  // Dolphin (20), Orca (21), and Phase 1B Beluga Whale (26) lead the Splash Show alongside all Phase 1A+1B species!
  const performers = exhibitMarinePerformers(world, tankId);
  expect(performers.slice(0, 3).map((s) => world.animals.cols.species[s])).toEqual([20, 21, 26]);

  // === MATRIX 3: Walk-Through Aviary (all 6 birds 28–33) + Predator Exhibit + Keeper Talk + Conservation ===
  // Walk-Through Aviary at x=21..25, y=12..16
  layPath(world, [
    [20, 14],
    [21, 14],
    [22, 14],
    [23, 14],
    [20, 15],
  ]);
  for (let x = 21; x <= 25; x++) {
    act({ type: 'placeBarrier', x, y: 12, edge: 3, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x, y: 16, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = 12; y <= 16; y++) {
    act({
      type: 'placeBarrier',
      x: 21,
      y,
      edge: 2,
      barrierId: y === 14 ? BarrierId.WalkThroughGate : BarrierId.Glass,
    });
    act({ type: 'placeBarrier', x: 25, y, edge: 0, barrierId: BarrierId.Glass });
  }
  act({ type: 'setGate', x: 21, y: 15, edge: 2, gate: true, open: false });
  refreshExhibits(world, true);
  const aviaryId = world.exhibits.exhibitOf(world.map.index(22, 14));
  expect(aviaryId).toBeGreaterThan(0);
  // Before canopy: unroofed!
  expect(exhibitIsAviaryRoofed(world, aviaryId)).toBe(false);
  // Roof >= 75% with AviaryMeshCanopy (9204) + place AviaryPerchTree (9205) + all 6 birds (28–33)
  for (let y = 12; y <= 16; y++) {
    for (let x = 21; x <= 25; x++) {
      expect(placeScenery(world.map, x, y, SceneryItem.AviaryMeshCanopy, 0)).toBe(true);
    }
  }
  expect(placeScenery(world.map, 24, 13, SceneryItem.AviaryPerchTree, 0)).toBe(true);
  expect(exhibitAviaryCoverage(world.map, world.exhibits.tiles!(aviaryId)).roofed).toBe(true);
  for (let sid = 28; sid <= 33; sid++) {
    spawnAnimal(
      world,
      SPECIES_BY_ID[sid]!,
      aviaryId,
      world.map.index(22 + ((sid - 28) % 3), 13 + Math.floor((sid - 28) / 3)),
      sid % 2 === 0 ? AnimalSex.Male : AnimalSex.Female,
      0,
    );
  }

  // Predator Exhibit at x=21..24, y=19..22 with Steel/Concrete walls + Steel Keeper Gate + Overhead Bridge + Keeper Talk
  layPath(world, [
    [20, 20],
    [20, 21],
  ]);
  for (let x = 21; x <= 24; x++) {
    act({ type: 'placeBarrier', x, y: 19, edge: 3, barrierId: BarrierId.Concrete });
    act({ type: 'placeBarrier', x, y: 22, edge: 1, barrierId: BarrierId.Concrete });
  }
  for (let y = 19; y <= 22; y++) {
    act({ type: 'placeBarrier', x: 21, y, edge: 2, barrierId: BarrierId.Concrete });
    act({ type: 'placeBarrier', x: 24, y, edge: 0, barrierId: BarrierId.Concrete });
  }
  act({ type: 'setGate', x: 21, y: 20, edge: 2, gate: true, open: false });
  // Overhead guest viewing bridge over predator exhibit at z = baseH + 3
  for (let y = 19; y <= 22; y++) {
    world.map.addElement(
      world.map.index(22, y),
      ElementType.Path,
      baseH + 3,
      baseH + 5,
      0b00001111,
      0,
    );
  }
  refreshExhibits(world, true);
  const predatorId = world.exhibits.exhibitOf(world.map.index(22, 20));
  expect(predatorId).toBeGreaterThan(0);
  const lionSlot = spawnAnimal(
    world,
    SPECIES_BY_ID[0]!, // Lion (predator)
    predatorId,
    world.map.index(23, 20),
    AnimalSex.Male,
    0,
  );
  const lionId = world.animals.slotToId[lionSlot]!;
  // Predator safety guard MUST reject WalkThroughGate on Lion exhibit!
  act({ type: 'placeBarrier', x: 21, y: 21, edge: 2, barrierId: BarrierId.WalkThroughGate });
  expect(world.exhibits.exhibitOf(world.map.index(22, 20))).toBe(predatorId);
  // Keeper Talk Podium + live Keeper Talk
  expect(placeScenery(world.map, 20, 21, SceneryItem.KeeperTalkPodium, 0)).toBe(true);
  const talkTile = world.map.index(20, 21);
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const kSlot = world.staff.count - 1;
    world.staff.cols.x[kSlot] = 20 * TILE_UNITS + (TILE_UNITS >> 1);
    world.staff.cols.y[kSlot] = 21 * TILE_UNITS + (TILE_UNITS >> 1);
    world.staff.cols.z[kSlot] = world.map.heightAt(
      world.staff.cols.x[kSlot]!,
      world.staff.cols.y[kSlot]!,
    );
  }
  act({ type: 'startKeeperTalk', tile: talkTile });
  for (let t = 0; t < 20; t++) sim.step();
  expect(world.keeperTalks.podiums.get(talkTile)?.phase).not.toBe(TalkPhase.Idle);

  // Release-to-Wild Conservation Grant on a healthy adult zebra in Aviary
  const zebraSlot = spawnAnimal(
    world,
    SPECIES_BY_ID[1]!,
    aviaryId,
    world.map.index(24, 15),
    AnimalSex.Female,
    0,
  );
  world.animals.cols.health[zebraSlot] = 250;
  world.animals.cols.happiness[zebraSlot] = 240;
  const zebraId = world.animals.slotToId[zebraSlot]!;
  const cashBeforeGrant = world.economy.cash;
  act({ type: 'releaseToWild', animalId: zebraId });
  expect(world.conservation.releasedCount).toBe(1);
  expect(world.conservation.grantsEarnedCents).toBeGreaterThan(0);
  expect(world.economy.cash).toBeGreaterThan(cashBeforeGrant);

  // Verify Save v62 round-trip preserves ALL systems cleanly!
  expect(SAVE_VERSION).toBe(62);
  const bytes = serialize(world);
  const reloaded = deserialize(bytes);
  expect(reloaded.animals.count).toBe(world.animals.count);
  expect(reloaded.conservation.releasedCount).toBe(1);
  expect(reloaded.marineShows.podiums.size).toBeGreaterThanOrEqual(1);
  expect(reloaded.keeperTalks.podiums.size).toBeGreaterThanOrEqual(1);
  expect(exhibitIsAviaryRoofed(reloaded, aviaryId)).toBe(true);

  return {
    world,
    bytes,
    tankId,
    aviaryId,
    predatorId,
    coasterA,
    coasterB,
    lionId,
    showPodiumTile,
    talkTile,
  };
}

for (const renderer of ['webgl2', 'canvas2d'] as const) {
  test(`Desktop (${renderer}): Matrices 1–5 end-to-end cross-feature interactions, 960x720 5-window harmony, Editor->Play Now & 0 errors`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    if (renderer === 'canvas2d') await forceCanvas2D(page);

    const fixture = buildCrossFeatureMegaPark();
    await startStarterPark(page);
    await enablePerfHud(page);
    await expect(page.locator('.hud')).toContainText(
      renderer === 'webgl2' ? /WebGL2/i : /Canvas2D/i,
    );

    // Import our Save v62 cross-feature mega-park!
    await importWorld(page, fixture.bytes);
    await centerCameraOn(page, fixture.world, { x: 15, y: 14 }, 1.5);
    await page.waitForLoadState('networkidle');
    // Allow lazy atlas pages (animals-0..10, coasters, zoo props) to finish GPU upload under SwiftShader
    await page.waitForTimeout(PROOF_DIR ? 6000 : 600);
    await saveProof(page, testInfo, `sweep3-${renderer}-aquarium-aviary-1280x800.png`);

    // 1. Matrix 2: Pro-Builder Eyedropper + Remove Mode + Card Pick + Cut-Away + Zero Clearance + Tile Inspector + Blueprints
    await toolbarAction(page, 'Scenery');
    const sceneryWin = page.locator('[data-panel="scenery"]');
    await expect(sceneryWin).toBeVisible();

    // Activate Remove toggle, then press 'I' for Eyedropper -> Remove must unpress and Eyedropper must arm!
    const removeBtn = sceneryWin.getByRole('button', { name: /Remove/i }).first();
    if (await removeBtn.isVisible()) {
      await removeBtn.click();
      await expect(removeBtn).toHaveAttribute('aria-pressed', 'true');
    }
    await page.keyboard.press('i');
    const eyeBtn = sceneryWin.getByRole('button', { name: 'Scenery eyedropper' });
    await expect(eyeBtn).toHaveAttribute('aria-pressed', 'true');
    if (await removeBtn.isVisible()) {
      await expect(removeBtn).toHaveAttribute('aria-pressed', 'false');
    }
    // Clicking a scenery card while Eyedropper is ON must automatically disarm Eyedropper!
    await sceneryWin.locator('.scenery-card').first().click();
    await expect(eyeBtn).toHaveAttribute('aria-pressed', 'false');

    // Open Tile Inspector alongside Scenery, then close Scenery -> Tile Inspector tool must NOT be clobbered!
    await toolbarAction(page, 'Tile inspector');
    const inspectorWin = page.locator('[data-panel="tile-inspector"]');
    await expect(inspectorWin).toBeVisible();
    await expect(
      inspectorWin.getByRole('button', { name: 'Pick tile to inspect' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await sceneryWin.locator('[data-action="close-scenery"]').click();
    await expect(
      inspectorWin.getByRole('button', { name: 'Pick tile to inspect' }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Click tile (10, 23) with multi-story structure in Tile Inspector
    await centerCameraOn(page, fixture.world, { x: 10, y: 23 }, 1.5);
    await page.waitForTimeout(200);
    const [towerX, towerY] = await tileScreenPoint(page, fixture.world, { x: 10, y: 23 });
    await page.mouse.click(towerX, towerY);
    await expect(inspectorWin.locator('.tile-inspector-row')).toHaveCount(3, { timeout: 10_000 });
    await inspectorWin.locator('[data-action="close-tile-inspector"]').click();

    // Toggle Cut-Away View + See-Through Scenery & Trees + Zero Clearance + close/reopen controller integrity
    await toolbarAction(page, 'View options');
    const viewWin = page.locator('[data-panel="view"]');
    await viewWin.getByRole('button', { name: /Cut-Away View/i }).click();
    await viewWin.getByLabel('See-Through Scenery & Buildings').check();
    await viewWin.getByLabel('See-Through Trees / Vegetation').check();
    await expect(page.locator('.view-filter-hud')).toBeVisible();
    // Close and reopen View options -> live controller must stay synced with active toggles
    await toolbarAction(page, 'View options');
    await expect(viewWin).toBeHidden();
    await toolbarAction(page, 'View options');
    await expect(viewWin).toBeVisible();
    await expect(viewWin.getByLabel('See-Through Trees / Vegetation')).toBeChecked();

    await toolbarAction(page, 'Creative & Cheats');
    const cheatsWin = page.locator('[data-panel="cheats"]');
    await cheatsWin.getByLabel(/Zero Clearance/i).check();
    await expect(page.locator('.zero-clearance-badge')).toBeVisible();
    // Close and reopen Creative & Cheats -> toggle must stay synced with live HUD
    await toolbarAction(page, 'Creative & Cheats');
    await expect(cheatsWin).toBeHidden();
    await toolbarAction(page, 'Creative & Cheats');
    await expect(cheatsWin.getByLabel(/Zero Clearance/i)).toBeChecked();
    await cheatsWin.getByLabel(/Zero Clearance/i).uncheck();
    await expect(page.locator('.zero-clearance-badge')).toBeHidden();
    await cheatsWin.getByLabel(/Zero Clearance/i).check();
    await expect(page.locator('.zero-clearance-badge')).toBeVisible();

    // 2. Matrix 5: Track Heatmap + 3D Coaster Cam POV + 8x/16x Hyper-Speed
    await page.locator('.toolbar-speed-hyper', { hasText: '8×' }).click();
    await expect(page.locator('.toolbar-speed-hyper', { hasText: '8×' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('.toolbar-speed-hyper', { hasText: '16×' }).click();
    await expect(page.locator('.toolbar-speed-hyper', { hasText: '16×' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('.toolbar-speed-button', { hasText: '1×' }).click();

    // Open Coaster A window -> enable Speed Heatmap on Ride statistics tab -> verify legend -> open 3D POV -> close 3D POV
    await toolbarAction(page, 'Rides');
    const rideList = page.locator('[data-panel="ride-list"]');
    await rideList.locator('.list-row').first().click();
    const rideWin = page.locator('[data-panel^="ride-"]:not([data-panel="ride-list"])').first();
    await expect(rideWin).toBeVisible();
    await rideWin.getByRole('tab', { name: 'Ride statistics', exact: true }).click();
    await rideWin.getByRole('button', { name: 'Speed', exact: true }).click();
    await expect(page.locator('.track-heatmap-legend')).toBeVisible();
    await page
      .locator('.track-heatmap-legend')
      .getByRole('button', { name: 'Vert G', exact: true })
      .click();
    await rideWin.getByRole('tab', { name: 'View', exact: true }).click();
    await rideWin.getByRole('button', { name: 'Ride POV', exact: true }).click();
    await expect(page.locator('.coaster-pov-overlay')).toBeVisible();
    await page.waitForTimeout(500);
    await saveProof(page, testInfo, `sweep3-${renderer}-coaster-pov-1280x800.png`);
    await page.keyboard.press('Escape');
    await expect(page.locator('.coaster-pov-overlay')).toBeHidden();

    // 3. Matrix 5: Compact 960x720 with 5 simultaneous floating windows clearing the two-row toolbar!
    await page.setViewportSize({ width: 960, height: 720 });
    await toolbarAction(page, 'Zoo tools');
    await toolbarAction(page, 'Staff');
    await page.waitForTimeout(250);
    const openCount = await page.locator('.ui-window').count();
    expect(openCount).toBeGreaterThanOrEqual(5);
    const clearance = await page.evaluate(() => {
      const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
      return {
        toolbarBottom: tb.bottom,
        windows: [...document.querySelectorAll<HTMLElement>('.ui-window')].map((w) => ({
          panel: w.dataset.panel,
          headerTop: w.querySelector('.ui-titlebar')!.getBoundingClientRect().top,
        })),
      };
    });
    for (const w of clearance.windows) {
      expect(w.headerTop, `${w.panel} clears two-row toolbar at 960x720`).toBeGreaterThanOrEqual(
        clearance.toolbarBottom - 1,
      );
    }
    const heatmapHeaderSingleRow = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.track-heatmap-title');
      const close = document.querySelector<HTMLElement>('.track-heatmap-close-btn');
      if (!title || !close) return true;
      return Math.abs(title.getBoundingClientRect().top - close.getBoundingClientRect().top) <= 6;
    });
    expect(heatmapHeaderSingleRow, 'heatmap legend header stays single-row at 960x720').toBe(true);
    if (renderer === 'webgl2') {
      await saveProof(page, testInfo, 'sweep3-webgl2-960x720-5windows.png');
    }

    // 4. Matrix 5: Return to Title -> Scenario Editor -> Play Now (ZERO leaked view filters / heatmap / editor state!)
    await page.setViewportSize({ width: 1280, height: 800 });
    await toolbarAction(page, 'Save / Load');
    await page.getByRole('button', { name: 'Back to title' }).click();
    await expect(page.locator('.title-panel')).toBeVisible();
    await expect(page.locator('.view-filter-hud')).toBeHidden();
    await expect(page.locator('.track-heatmap-legend')).toBeHidden();

    await page.getByRole('button', { name: 'Scenario Editor' }).click();
    await expect(page.locator('.iso-editor-bar')).toBeVisible();
    await expect(page.locator('.view-filter-hud')).toBeHidden();
    await expect(page.locator('.track-heatmap-legend')).toBeHidden();
    // Step 2 (Borders & Entrance) -> Step 5 (Finish) -> Play Scenario Now!
    await page.locator('.iso-step-pill[data-step="2"]').click();
    await page.waitForTimeout(150);
    await page.locator('.iso-step-pill[data-step="5"]').click();
    await expect(page.getByRole('button', { name: 'Play Scenario Now!' })).toBeEnabled();
    await page.getByRole('button', { name: 'Play Scenario Now!' }).click();
    await expect(page.locator('.iso-editor-bar')).toBeHidden();
    await expect(page.locator('.game-toolbar')).toBeVisible();
    await expect(page.locator('.view-filter-hud')).toBeHidden();
    await expect(page.locator('.track-heatmap-legend')).toBeHidden();
    const editorCssLeak = await page.evaluate(() => {
      const app = document.getElementById('app')!;
      return {
        hasEditorClass: app.classList.contains('editor-mode'),
        hasEditorBarVar: app.style.getPropertyValue('--editor-bar-h') !== '',
      };
    });
    expect(editorCssLeak).toEqual({ hasEditorClass: false, hasEditorBarVar: false });

    expect(errors).toEqual([]);
  });
}

test('Mobile 390x844: Zero horizontal overflow, zero clipped controls, and zero HUD-over-sheet overlap across all Wave A–D controls', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = trackErrors(page);

  await startStarterPark(page);

  const checkMobileGeometry = async (label: string) => {
    const defects = await page.evaluate((ctxName) => {
      const issues: string[] = [];
      const vw = window.innerWidth;
      if (document.documentElement.scrollWidth > vw + 1) {
        issues.push(`${ctxName}: doc overflow ${document.documentElement.scrollWidth} > ${vw}`);
      }
      const isVisible = (el: HTMLElement) => {
        if (el.hidden) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const sheets = [...document.querySelectorAll<HTMLElement>('.ui-window')].filter(isVisible);
      for (const win of [
        ...sheets,
        ...[...document.querySelectorAll<HTMLElement>('.multiplayer-dialog')].filter(isVisible),
      ]) {
        const wr = win.getBoundingClientRect();
        if (wr.right > vw + 1 || wr.left < -1) {
          issues.push(`${ctxName}: window ${win.dataset.panel || win.className} outside viewport`);
        }
        const pane = win.querySelector<HTMLElement>('.ui-pane:not([hidden]), .ui-body') ?? win;
        if (pane.scrollWidth > pane.clientWidth + 2) {
          issues.push(
            `${ctxName}: pane overflow ${win.dataset.panel || win.className} (${pane.scrollWidth} > ${pane.clientWidth})`,
          );
        }
        for (const btn of pane.querySelectorAll<HTMLElement>('button')) {
          if (!isVisible(btn)) continue;
          if (btn.closest('.scenery-themes, .scenery-groups, .scenery-biomes')) continue;
          const r = btn.getBoundingClientRect();
          if (r.right > wr.right + 2) {
            issues.push(`${ctxName}: button "${btn.textContent?.trim()}" clipped right`);
          }
        }
      }
      const compass = [...document.querySelectorAll<HTMLElement>('.camera-compass')].find(
        isVisible,
      );
      const topBanners = [
        ...document.querySelectorAll<HTMLElement>('.tool-hint, .objective-strip'),
      ].filter(isVisible);
      const huds = [
        ...document.querySelectorAll<HTMLElement>(
          '.view-filter-hud, .zero-clearance-badge, .track-heatmap-legend, .undo-toast',
        ),
      ].filter(isVisible);
      const overlaps = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      for (let i = 0; i < huds.length; i++) {
        const hud = huds[i]!;
        const hr = hud.getBoundingClientRect();
        if (hr.right > vw + 1 || hr.left < -1) {
          issues.push(`${ctxName}: HUD ${hud.className} outside viewport`);
        }
        if (compass && overlaps(hr, compass.getBoundingClientRect())) {
          issues.push(`${ctxName}: HUD ${hud.className} overlaps compass`);
        }
        for (const banner of topBanners) {
          if (overlaps(hr, banner.getBoundingClientRect())) {
            issues.push(`${ctxName}: HUD ${hud.className} overlaps ${banner.className}`);
          }
        }
        for (let j = i + 1; j < huds.length; j++) {
          const other = huds[j]!;
          if (overlaps(hr, other.getBoundingClientRect())) {
            issues.push(`${ctxName}: HUD ${hud.className} overlaps ${other.className}`);
          }
        }
        for (const sheet of sheets) {
          const sr = sheet.getBoundingClientRect();
          if (overlaps(hr, sr)) {
            issues.push(
              `${ctxName}: HUD ${hud.className} (${Math.round(hr.top)}..${Math.round(hr.bottom)}) overlaps sheet ${sheet.dataset.panel} (${Math.round(sr.top)}..${Math.round(sr.bottom)})`,
            );
          }
        }
      }
      return issues;
    }, label);
    expect(defects, `Mobile geometry clean for ${label}`).toEqual([]);
  };

  // Turn on Cut-Away View + Zero Clearance so BOTH floating HUD overlays are active while browsing sheets!
  await toolbarAction(page, 'View options');
  await page
    .locator('[data-panel="view"]')
    .getByRole('button', { name: /Cut-Away View/i })
    .click();
  await page.waitForTimeout(150);
  await checkMobileGeometry('view-with-cutaway-hud');
  await saveProof(page, testInfo, 'sweep3-mobile-390x844-view-cutaway.png');
  await page.locator('[data-panel="view"] [data-action="close-view"]').click();

  await toolbarAction(page, 'Creative & Cheats');
  await page
    .locator('[data-panel="cheats"]')
    .getByLabel(/Zero Clearance/i)
    .check();
  await page.waitForTimeout(150);
  await checkMobileGeometry('cheats-with-both-huds');
  await page.locator('[data-panel="cheats"] [data-action="close-cheats"]').click();

  for (const [action, panel] of [
    ['Tile inspector', 'tile-inspector'],
    ['Scenery', 'scenery'],
    ['Zoo tools', 'zoo'],
    ['Footpaths', 'paths'],
    ['Land', 'land'],
  ] as const) {
    await toolbarAction(page, action);
    await expect(page.locator(`[data-panel="${panel}"]`)).toBeVisible();
    await page.waitForTimeout(150);
    await checkMobileGeometry(`mobile-${panel}`);
    if (panel === 'scenery') {
      await page
        .locator('[data-panel="scenery"]')
        .getByRole('button', { name: 'Area Blueprints' })
        .click();
      await expect(page.locator('[data-panel="area-blueprints"]')).toBeVisible();
      await page.waitForTimeout(150);
      await checkMobileGeometry('mobile-area-blueprints');
      await saveProof(page, testInfo, 'sweep3-mobile-390x844-blueprints-hud.png');
      await page
        .locator('[data-panel="area-blueprints"] [data-action="close-area-blueprints"]')
        .click();
    }
    const closeBtn = page.locator(`[data-panel="${panel}"] [data-action="close-${panel}"]`);
    if (await closeBtn.isVisible()) await closeBtn.click();
  }

  // Multiplayer Modal on Mobile 390x844
  await toolbarAction(page, 'Multiplayer');
  await expect(page.locator('.multiplayer-dialog')).toBeVisible();
  await checkMobileGeometry('mobile-multiplayer');
  await page.locator('.multiplayer-dialog button[aria-label="Close Multiplayer"]').click();

  expect(errors).toEqual([]);
  await ctx.close();
});
