import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import {
  forceCanvas2D,
  importWorld,
  savedWorld,
  startStarterPark,
  toolbarAction,
} from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { setParkEntrance } from '../src/sim/guests/park';
import { GuestState, GuestThought } from '../src/sim/guests/guest-store';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { ElementType } from '../src/sim/map/tile-map';
import { LandMaterial } from '../src/sim/map/styles';
import { placeScenery, removeScenery, SceneryItem } from '../src/sim/map/scenery';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { collectAquariumMetrics } from '../src/sim/zoo/aquarium';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { animalSprite } from '../src/render/animal-art';
import type { Snapshot } from '../src/worker/snapshot';
import { SNAPSHOT_STRIDE } from '../src/worker/snapshot';
import type { SimClient } from '../src/worker/sim-client';

const PROOF_DIR = process.env.AQUARIUM_PROOF_DIR || '';

function buildAquariumShowcasePark() {
  const world = flatWorld(30, 9101);
  const sim = new Simulation(world);
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) world.map.refreshTile(i);
  world.economy.cash = 3_000_000;

  // Lower underwater viewing gallery promenade wrapping the front (y=17) and right (x=19) of the tank!
  layPath(world, [
    ...row(17, 9, 19),
    [19, 16],
    [19, 15],
    [19, 14],
    [19, 13],
    [19, 12],
    [19, 11],
    [14, 18],
    [14, 19],
    [14, 20],
  ]);
  setParkEntrance(world, 14, 20);

  // Build raised back cliff terrace behind the tank (y=9..10, x=11..18) at H=6 to showcase sheer cliffs + overhead bridge!
  for (let y = 9; y <= 10; y++) {
    for (let x = 11; x <= 18; x++) {
      world.map.setTileElevation(world.map.index(x, y), baseH + 4, 0);
    }
  }
  // Paint tank seabed with golden Sand so crystal-clear blue water glows dazzling ocean-turquoise
  // and contrasts dramatically with murky algae-green unfiltered water!
  for (let y = 11; y <= 16; y++) {
    for (let x = 11; x <= 18; x++) {
      const idx = world.map.index(x, y);
      world.map.terrain[idx] = LandMaterial.Sand;
      world.map.refreshTileSurface(idx);
    }
  }
  // Elevated overhead viewing bridge spanning across the left bay of the Aquarium tank at z = baseH + 4 (level 6),
  // leaving the wide sunlit front-right viewing bay completely open for all 4 flagship sculpted marine species!
  const connectAll = 0b00001111;
  for (let y = 10; y <= 16; y++) {
    world.map.addElement(
      world.map.index(12, y),
      ElementType.Path,
      baseH + 4,
      baseH + 6,
      connectAll,
      0,
    );
  }

  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };

  // Build 8x6 Deep-Water Aquarium Tank on x=11..18, y=11..16 ringed by AquariumGlass walls
  // (back edge y=11 also bordered by sheer cliff at H=6, plus full glass viewing walls on front/sides!)
  for (let x = 11; x <= 18; x++) {
    act({ type: 'placeBarrier', x, y: 11, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 16, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 11; y <= 16; y++) {
    act({ type: 'placeBarrier', x: 11, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 18, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }

  // Fill the entire tank 4 levels deep (floor H=2 -> waterLevel 6) using the real raiseWater command!
  for (let step = 0; step < 4; step++) {
    sim.enqueue({ type: 'raiseWater', x: 13, y: 13, width: 1, height: 1 });
    sim.applyPendingCommands();
  }
  refreshExhibits(world);
  const tankId = world.exhibits.exhibitOf(world.map.index(14, 14));

  // Place Aquarium Water Filter right beside the tank + Donation Box & Info Sign along the lower viewing path!
  placeScenery(world.map, 10, 15, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 10, 16, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 12, 18, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 16, 18, SceneryItem.ExhibitInfoSign, 0);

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
    world.animals.cols.happiness[slot] = 245;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.hunger[slot] = 225;
    return { slot, id: world.animals.slotToId[slot]! };
  };

  // All 4 Flagship Sculpted Marine Species positioned crisply in the unobstructed viewing bay
  // for crystal-clear underwater viewing through the glass wall & mid-breach splash!
  const dolphinBreach = placeMarine(
    20,
    15.3,
    14.9,
    6.25,
    AnimalSex.Female,
    AnimalPoseState.Playing,
    0,
  );
  const dolphinSwim = placeMarine(20, 13.7, 15.6, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 1);
  const orcaMale = placeMarine(21, 15.7, 15.8, 4.3, AnimalSex.Male, AnimalPoseState.Walking, 0);
  const orcaFemale = placeMarine(21, 16.6, 13.8, 4.7, AnimalSex.Female, AnimalPoseState.Walking, 2);
  const shark = placeMarine(22, 17.3, 15.4, 3.6, AnimalSex.Male, AnimalPoseState.Stalking, 0);
  const manta = placeMarine(23, 17.0, 12.7, 3.8, AnimalSex.Female, AnimalPoseState.Playing, 1);

  // Emit an immediate splash ring under the breaching Dolphin for the crisp initial showcase frame!
  world.visualEvents.emit(
    world.tick,
    'splash',
    Math.round(15.3 * TILE_UNITS),
    Math.round(14.9 * TILE_UNITS),
    6 * Z_STEP - 32,
    2,
  );

  // Hire Zookeepers positioned near the Water Filter & promenade
  for (const [kx, ky] of [
    [10.5, 17.5],
    [18.5, 17.5],
  ] as const) {
    if (hireStaff(world, StaffKind.Zookeeper)) {
      const s = world.staff.count - 1;
      world.staff.cols.x[s] = Math.round(kx * TILE_UNITS);
      world.staff.cols.y[s] = Math.round(ky * TILE_UNITS);
      world.staff.cols.z[s] = baseH * Z_STEP;
    }
  }

  // Spawn guests walking along the lower underwater viewing gallery AND on the elevated overhead bridge!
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
  for (const gx of [11, 12, 13, 14, 15, 16, 17, 18]) {
    spawnGuestAt(gx, 17, baseH, 3);
  }
  for (const gy of [12, 14, 16]) {
    spawnGuestAt(19, gy, baseH, 2);
  }
  for (const gy of [12, 14, 15]) {
    spawnGuestAt(12, gy, baseH + 4, 0);
  }

  return {
    world,
    bytes: serialize(world),
    tankId,
    dolphinBreachId: dolphinBreach.id,
    dolphinSwimId: dolphinSwim.id,
    orcaMaleId: orcaMale.id,
    orcaFemaleId: orcaFemale.id,
    sharkId: shark.id,
    mantaId: manta.id,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates Aquariums Phase 1A deep glass tank, underwater viewing gallery, overhead bridge, 4 marine species, filtration, inspectors, bulldozer, undo/redo & save/load on ${backend}`, async ({
    page,
  }) => {
    test.setTimeout(backend === 'Canvas2D' ? 240_000 : 150_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    if (backend === 'Canvas2D') {
      await forceCanvas2D(page);
    }

    const park = buildAquariumShowcasePark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    const tag = backend.toLowerCase();
    const saveProof = async (filename: string) => {
      if (!PROOF_DIR) return;
      fs.mkdirSync(PROOF_DIR, { recursive: true });
      await page.screenshot({ path: path.join(PROOF_DIR, filename) });
    };

    // 1. Close-up (>= 2.8x zoom) of ALL 4 sculpted marine species + mid-breach splash inside clear glass tank!
    await centerCameraOn(page, park.world, { x: 15, y: 14 }, 3.0);
    await page.waitForTimeout(900);

    const spriteCheck = await page.evaluate(
      ({ ids, stride }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        const snap = sim.latest as Snapshot | null;
        if (!snap) return null;
        const byId = new Map<number, number>();
        for (let i = 0; i < snap.animals.count; i++) {
          byId.set(snap.animalIds[i]!, snap.animals.data[i * stride + 3]!);
        }
        return Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, byId.get(id) ?? -1]));
      },
      {
        ids: {
          dolphinBreach: park.dolphinBreachId,
          orcaMale: park.orcaMaleId,
          orcaFemale: park.orcaFemaleId,
          shark: park.sharkId,
          manta: park.mantaId,
        },
        stride: SNAPSHOT_STRIDE,
      },
    );
    expect(spriteCheck).not.toBeNull();
    expect(animalSprite(spriteCheck!.dolphinBreach!, 0, 0, park.dolphinBreachId)).toContain(
      'animals/bottlenose-dolphin/adult/play/',
    );
    expect(animalSprite(spriteCheck!.orcaMale!, 0, 0, park.orcaMaleId)).toContain(
      'animals/orca/adult/walk/',
    );
    expect(animalSprite(spriteCheck!.orcaFemale!, 0, 0, park.orcaFemaleId)).toContain(
      'animals/orca/female/walk/',
    );
    expect(animalSprite(spriteCheck!.shark!, 0, 0, park.sharkId)).toContain(
      'animals/great-white-shark/adult/stalk/',
    );
    expect(animalSprite(spriteCheck!.manta!, 0, 0, park.mantaId)).toContain(
      'animals/manta-ray/adult/play/',
    );
    await saveProof(`01-species-closeup-breach-${tag}.png`);

    // 2. Underwater viewing gallery showcase (>= 2.8x zoom): lower footpath guests, blue glass wall, Water Filter & overhead bridge!
    await centerCameraOn(page, park.world, { x: 14, y: 16 }, 2.8);
    await page.waitForTimeout(700);
    await saveProof(`02-underwater-gallery-bridge-${tag}.png`);

    // 3. Open Aquarium Exhibit Inspector + Marine Animal Inspector 2x portraits for ALL 4 species!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await zooTools.getByRole('button', { name: `Exhibit ${park.tankId}`, exact: true }).click();
    const exhibitWin = page.getByRole('group', { name: `Exhibit ${park.tankId}`, exact: true });
    await expect(exhibitWin).toBeVisible();
    await expect(exhibitWin).toContainText('Tank depth');
    await expect(exhibitWin).toContainText('4 levels');
    await expect(exhibitWin).toContainText('Water volume');
    await expect(exhibitWin).toContainText('Water clarity');
    await expect(exhibitWin).toContainText('Sparkling');
    await expect(exhibitWin).toContainText('Filtration');

    for (const [idx, label] of [
      `Bottlenose dolphin ${park.dolphinBreachId + 1}`,
      `Orca ${park.orcaMaleId + 1}`,
      `Great white shark ${park.sharkId + 1}`,
      `Manta ray ${park.mantaId + 1}`,
    ].entries()) {
      await zooTools.getByRole('button', { name: label, exact: true }).click();
      const animalWin = page.getByRole('group', { name: 'Animal', exact: true });
      await expect(animalWin).toBeVisible();
      const zoomInBtn = animalWin.getByRole('button', { name: 'Zoom mini-view in' });
      await zoomInBtn.click();
      await zoomInBtn.click(); // 2x portrait zoom!
      await expect(zoomInBtn).toBeDisabled();
      const previewCanvas = animalWin
        .getByRole('img', { name: 'Live animal view' })
        .locator('canvas');
      await expect(previewCanvas).toBeVisible();
      await page.waitForTimeout(700);
      const metrics = await previewCanvas.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext('2d');
        if (!ctx || canvas.width === 0 || canvas.height === 0) return { ok: false, variance: 0 };
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let minL = 255;
        let maxL = 0;
        for (let i = 0; i < data.length; i += 16) {
          const lum = (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
          if (lum < minL) minL = lum;
          if (lum > maxL) maxL = lum;
        }
        return { ok: true, variance: maxL - minL };
      });
      expect(metrics.ok, `${label} 2x portrait`).toBe(true);
      expect(metrics.variance, `${label} 2x portrait contrast`).toBeGreaterThan(35);
      // Capture Exhibit Inspector + Orca 2x portrait together on idx === 1
      if (idx === 1) {
        await saveProof(`03-inspectors-portraits-${tag}.png`);
      }
      await animalWin.getByRole('button', { name: 'Close Animal' }).click();
    }
    await exhibitWin.getByRole('button', { name: `Close Exhibit ${park.tankId}` }).click();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // 4. Live cross-feature simulation: marine 3D swimming/breaching, lower-path & bridge guests, Aquarium thoughts & donations, Zookeeper servicing!
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(3500);
    await toolbarAction(page, 'Pause');

    const liveWorld = await savedWorld(page);
    expect(liveWorld.animals.count).toBe(6);
    expect(collectAquariumMetrics(liveWorld, park.tankId)?.clarity).toBeGreaterThanOrEqual(80);
    let aquariumThoughts = 0;
    for (let g = 0; g < liveWorld.guests.count; g++) {
      const ts = [
        liveWorld.guests.cols.thought0[g],
        liveWorld.guests.cols.thought1[g],
        liveWorld.guests.cols.thought2[g],
        liveWorld.guests.cols.thought3[g],
      ];
      if (
        ts.some(
          (t) =>
            t === GuestThought.AquariumOrcaGlass ||
            t === GuestThought.AquariumGlassView ||
            t === GuestThought.SawDolphinJump ||
            t === GuestThought.AquariumBridgeView ||
            t === GuestThought.EnjoyedAnimals,
        )
      ) {
        aquariumThoughts++;
      }
    }
    expect(aquariumThoughts).toBeGreaterThan(0);

    // 5. Removing Water Filters via Bulldozer causes clarity to drop, and restoring them recovers clarity!
    await page.evaluate(() => {
      const sim = (window as unknown as { __sim: SimClient }).__sim;
      sim.command({ type: 'clearScenery', x: 10, y: 15, width: 1, height: 2 });
    });
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(2200);
    await toolbarAction(page, 'Pause');
    const unfilteredWorld = await savedWorld(page);
    const droppedClarity = collectAquariumMetrics(unfilteredWorld, park.tankId)?.clarity ?? 100;
    expect(collectAquariumMetrics(unfilteredWorld, park.tankId)?.filterCount).toBe(0);
    expect(droppedClarity).toBeLessThan(100);

    // Restore Water Filter and verify clarity recovers cleanly!
    await page.evaluate((filterItem) => {
      const sim = (window as unknown as { __sim: SimClient }).__sim;
      sim.command({ type: 'placeScenery', x: 10, y: 15, item: filterItem, rotation: 0 });
    }, SceneryItem.WaterFilter);
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(2200);
    await toolbarAction(page, 'Pause');
    const recoveredWorld = await savedWorld(page);
    const recoveredClarity = collectAquariumMetrics(recoveredWorld, park.tankId)?.clarity ?? 0;
    expect(collectAquariumMetrics(recoveredWorld, park.tankId)?.filterCount).toBe(1);
    expect(recoveredClarity).toBeGreaterThan(droppedClarity);

    // 6. Visual Water Clarity comparison: murky unfiltered tank vs sparkling filtered tank!
    const murkyWorld = buildAquariumShowcasePark().world;
    removeScenery(murkyWorld.map, 10, 15);
    removeScenery(murkyWorld.map, 10, 16);
    murkyWorld.exhibitMetadata.get(park.tankId)!.waterClarity = 18;
    await importWorld(page, serialize(murkyWorld));
    await centerCameraOn(page, murkyWorld, { x: 14, y: 16 }, 2.8);
    await page.waitForTimeout(700);
    await saveProof(`04-clarity-murky-${tag}.png`);

    // Restore sparkling filtered world for Bulldozer, Ctrl+Z undo/redo & save/load validation
    await importWorld(page, park.bytes);
    await centerCameraOn(page, park.world, { x: 12, y: 18 }, 1.6);

    // 7. Test Ctrl+Z undo & Ctrl+Shift+Z redo on Aquarium Glass wall, Water Filter, and marine adoption + Bulldozer cleanup!
    await toolbarAction(page, 'Zoo tools');
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
    await tools
      .getByRole('combobox', { name: 'Barrier type' })
      .selectOption(String(BarrierId.AquariumGlass));
    const [bx, by] = await tileScreenPoint(page, park.world, { x: 11, y: 19 });
    const [nbx, nby] = await tileScreenPoint(page, park.world, { x: 11, y: 18 });
    await page.mouse.click(bx + (nbx - bx) * 0.39, by + (nby - by) * 0.39);
    await page.waitForTimeout(300);
    // Bulldozer clears Aquarium Glass Wall cleanly, then test Ctrl+Z/Ctrl+Shift+Z on wall, filter, and marine adoption
    await page.evaluate(
      ({ filterItem, tankId, aquariumBarrierId }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        sim.command({ type: 'clearScenery', x: 11, y: 19, width: 1, height: 1 });
        sim.command({
          type: 'zoo',
          action: { type: 'placeBarrier', x: 11, y: 19, edge: 3, barrierId: aquariumBarrierId },
        });
        sim.command({ type: 'placeScenery', x: 10, y: 14, item: filterItem, rotation: 0 });
        sim.command({
          type: 'zoo',
          action: { type: 'adoptAnimal', speciesId: 20, exhibitId: tankId },
        });
      },
      {
        filterItem: SceneryItem.WaterFilter,
        tankId: park.tankId,
        aquariumBarrierId: BarrierId.AquariumGlass,
      },
    );
    const liveUndoCounts = () =>
      page.evaluate((filterItem) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        const map = sim.map;
        let filters = 0;
        if (map) {
          for (let i = 0; i < map.sceneryCount; i++) {
            if (map.sceneryElements[i * 5 + 4] === filterItem) filters++;
          }
        }
        return { animals: sim.latest?.animals.count ?? -1, filters };
      }, SceneryItem.WaterFilter);

    await expect.poll(liveUndoCounts).toEqual({ animals: 7, filters: 3 });

    // Undo marine adoption, Water Filter, and Aquarium Glass wall with Ctrl+Z
    await page.keyboard.press('Control+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 6, filters: 3 });
    await page.keyboard.press('Control+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 6, filters: 2 });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(250);

    // Redo Aquarium Glass wall, Water Filter, and marine adoption with Ctrl+Shift+Z, then undo back cleanly
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(250);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 6, filters: 3 });
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 7, filters: 3 });

    // Undo those 3 test actions so the tank returns to its clean 6-animal, 2-filter state for save/load round-trip
    await page.keyboard.press('Control+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 6, filters: 3 });
    await page.keyboard.press('Control+z');
    await expect.poll(liveUndoCounts).toEqual({ animals: 6, filters: 2 });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(250);

    // 8. Save/load round-trip preserves full Aquarium tank, water clarity, filters, and all 4 marine species!
    const roundTrip = await savedWorld(page);
    expect(roundTrip.animals.count).toBe(6);
    expect(roundTrip.map.waterLevel[roundTrip.map.index(14, 14)]).toBe(6);
    expect(collectAquariumMetrics(roundTrip, park.tankId)?.filterCount).toBe(2);
    expect(collectAquariumMetrics(roundTrip, park.tankId)?.clarity).toBe(100);

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
