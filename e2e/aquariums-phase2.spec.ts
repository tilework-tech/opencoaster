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
import { centerCameraOn } from './footpath-helpers';
import { deserialize, serialize, summarizeSave } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { setParkEntrance } from '../src/sim/guests/park';
import { GuestState, GuestThought } from '../src/sim/guests/guest-store';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { LandMaterial } from '../src/sim/map/styles';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { edgeHasAquariumGlass } from '../src/sim/zoo/aquarium';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import type { SimClient } from '../src/worker/sim-client';

const PROOF_DIR = process.env.AQUARIUM_PHASE2_PROOF_DIR || '';

function buildAquariumShowStadiumPark() {
  const world = flatWorld(30, 9202);
  const sim = new Simulation(world);
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) world.map.refreshTile(i);
  world.economy.cash = 3_500_000;

  // Sunlit stadium terrace along the back-left (x=10..18, y=10) at H=6 (flush with the water surface!)
  // for poolside Aquarium Bleachers & Marine Show Podium, PLUS a lower underwater viewing promenade at H=2
  // along the front (y=17) and right (x=19) so guests view underwater below while Splash Zone fans sit poolside!
  for (let y = 8; y <= 10; y++) {
    for (let x = 10; x <= 19; x++) {
      world.map.setTileElevation(world.map.index(x, y), baseH + 4, 0);
    }
  }
  // Poolside stadium promenade (y=10, x=11..18) + access plaza (y=9, x=11..18) at upper terrace level
  layPath(world, [
    ...row(10, 11, 18),
    ...row(9, 11, 18),
    // Lower underwater viewing gallery promenade wrapping the front (y=17) and right (x=19) of the tank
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

  // Paint tank seabed golden Sand so crystal-clear turquoise water pops!
  for (let y = 11; y <= 16; y++) {
    for (let x = 11; x <= 18; x++) {
      const idx = world.map.index(x, y);
      world.map.terrain[idx] = LandMaterial.Sand;
      world.map.refreshTileSurface(idx);
    }
  }

  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };

  // 8x6 Deep-Water Aquarium Glass Tank (x=11..18, y=11..16)
  for (let x = 11; x <= 18; x++) {
    act({ type: 'placeBarrier', x, y: 11, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 16, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 11; y <= 16; y++) {
    act({ type: 'placeBarrier', x: 11, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 18, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }

  // Fill tank 4 levels deep (floor H=2 -> waterLevel 6)
  for (let step = 0; step < 4; step++) {
    sim.enqueue({ type: 'raiseWater', x: 14, y: 13, width: 1, height: 1 });
    sim.applyPendingCommands();
  }
  refreshExhibits(world);
  const tankId = world.exhibits.exhibitOf(world.map.index(14, 13));

  // Water Filters on west edge (H=2), Donation Boxes & Info Signs on both poolside & lower gallery!
  placeScenery(world.map, 10, 15, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 10, 16, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 12, 18, SceneryItem.DonationBox, 3);
  placeScenery(world.map, 16, 18, SceneryItem.ExhibitInfoSign, 3);

  // Place Aquarium Bleachers (10085) & Marine Show Podium (10086) along the poolside promenade (y=10, facing +y dir=1 into tank!)
  // PLUS a lower-level Bleacher + Podium pair on the front viewing promenade (y=17, facing -y dir=3 into tank)
  // so both poolside stadium seating and underwater viewing gallery look iconic!
  expect(placeScenery(world.map, 13, 10, SceneryItem.MarineShowPodium, 1)).toBe(true);
  expect(placeScenery(world.map, 14, 10, SceneryItem.AquariumBleachers, 1)).toBe(true);
  expect(placeScenery(world.map, 15, 10, SceneryItem.AquariumBleachers, 1)).toBe(true);
  expect(placeScenery(world.map, 16, 10, SceneryItem.AquariumBleachers, 1)).toBe(true);
  expect(placeScenery(world.map, 10, 10, SceneryItem.DonationBox, 1)).toBe(true);

  const podiumTile = world.map.index(13, 10);

  // Adopt Bottlenose Dolphins (20) & Orcas (21)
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
    world.animals.cols.hunger[slot] = 235;
    return { slot, id: world.animals.slotToId[slot]! };
  };

  placeMarine(20, 13.8, 12.2, 5.2, AnimalSex.Female, AnimalPoseState.Walking, 0);
  placeMarine(20, 15.2, 12.6, 5.4, AnimalSex.Male, AnimalPoseState.Walking, 1);
  placeMarine(21, 14.5, 13.8, 4.9, AnimalSex.Male, AnimalPoseState.Walking, 0);
  placeMarine(21, 16.3, 14.5, 4.6, AnimalSex.Female, AnimalPoseState.Walking, 2);

  // Hire an Aquarist right beside the Marine Show Podium (upper terrace y=10) + one on lower promenade
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const s = world.staff.count - 1;
    world.staff.cols.x[s] = Math.round(12.5 * TILE_UNITS);
    world.staff.cols.y[s] = Math.round(10.5 * TILE_UNITS);
    world.staff.cols.z[s] = (baseH + 4) * Z_STEP;
  }
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const s = world.staff.count - 1;
    world.staff.cols.x[s] = Math.round(11.5 * TILE_UNITS);
    world.staff.cols.y[s] = Math.round(17.5 * TILE_UNITS);
    world.staff.cols.z[s] = baseH * Z_STEP;
  }

  // Spawn enthusiastic guests on the poolside bleachers & upper promenade AND along the lower underwater gallery!
  const spawnGuestAt = (gx: number, gy: number, gz: number, heading: number) => {
    const slot = world.guests.spawn();
    if (slot < 0) return;
    world.guests.cols.x[slot] = Math.round((gx + 0.5) * TILE_UNITS);
    world.guests.cols.y[slot] = Math.round((gy + 0.5) * TILE_UNITS);
    world.guests.cols.z[slot] = gz * Z_STEP;
    world.guests.cols.heading[slot] = heading;
    world.guests.cols.state[slot] = GuestState.Wandering;
    world.guests.cols.cash[slot] = 9000;
    world.guests.cols.happiness[slot] = 220;
    world.guests.cols.energy[slot] = 220;
  };
  // Upper stadium & Splash Zone bleacher crowd
  for (const gx of [12, 13, 14, 15, 16, 17, 14, 15, 16]) {
    spawnGuestAt(gx, 10, baseH + 4, 1);
  }
  for (const gx of [12, 13, 14, 15, 16, 17]) {
    spawnGuestAt(gx, 9, baseH + 4, 1);
  }
  // Lower underwater viewing gallery guests below the glass wall!
  for (const gx of [12, 13, 14, 15, 16, 17]) {
    spawnGuestAt(gx, 17, baseH, 3);
  }

  sim.step();

  return {
    world,
    bytes: serialize(world),
    tankId,
    podiumTile,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates Aquariums Phase 2 Bleachers, Show Podium, Live Dolphin & Orca Splash Show, Undo/Redo, Bulldozer & Save v62 on ${backend}`, async ({
    page,
  }) => {
    test.setTimeout(backend === 'Canvas2D' ? 240_000 : 160_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    if (backend === 'Canvas2D') {
      await forceCanvas2D(page);
    }

    const park = buildAquariumShowStadiumPark();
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

    // 1. Close-up (>= 2.6x zoom) of sculpted 2x Aquarium Bleachers (10085) & Marine Show Podium (10086)
    // beside the sparkling blue Aquarium Glass Tank with underwater viewing guests below!
    await centerCameraOn(page, park.world, { x: 14, y: 12 }, 2.6);
    await page.waitForTimeout(900);
    await saveProof(`02-bleachers-podium-closeup-${tag}.png`);

    // 2. Verify Aquarium Exhibit Inspector's Show tab & Marine Show Podium Inspector!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await expect(zooTools).toBeVisible();
    await zooTools.getByRole('button', { name: `Exhibit ${park.tankId}`, exact: true }).click();
    const exhibitWin = page.getByRole('group', { name: `Exhibit ${park.tankId}`, exact: true });
    await expect(exhibitWin).toBeVisible();
    // Switch to the Show tab inside the Aquarium Exhibit Inspector!
    await exhibitWin.getByRole('tab', { name: 'Show' }).click();
    await expect(exhibitWin).toContainText('Performing stars');
    await expect(exhibitWin).toContainText('Bottlenose dolphin');
    await expect(exhibitWin).toContainText('Orca');
    await expect(exhibitWin).toContainText('3 sections (36 seats · 12 Splash Zone)');
    await exhibitWin.getByRole('button', { name: `Close Exhibit ${park.tankId}` }).click();

    // Open the Marine Show Podium inspector via Zoo tools list!
    await zooTools
      .getByRole('button', { name: new RegExp(`Splash Show: Exhibit ${park.tankId}`) })
      .click();
    const showWin = page.getByRole('group', { name: 'Marine Show Podium', exact: true });
    await expect(showWin).toBeVisible();
    await expect(showWin).toContainText('Ready for Marine Splash Show');
    await expect(showWin).toContainText('3 sections (36 seats · 12 Splash Zone)');
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // Set schedule interval to Every 3 months, then click "Start Splash Show Now"!
    await showWin.getByRole('combobox', { name: 'Schedule interval' }).selectOption('3');
    await showWin.getByRole('button', { name: 'Start Splash Show Now' }).click();

    // Frame the full Splash Show stadium + tank + lower gallery cleanly to the left of the Show Inspector at >= 2.25x zoom!
    await centerCameraOn(page, park.world, { x: 16, y: 11 }, 2.25);

    // Resume simulation at 1x (6.4s active window!) so we reliably capture peak mid-air breach + giant wave plumes + LIVE banner!
    await toolbarAction(page, 'Resume');

    // Wait for the show to hit ACTIVE phase with live world-space banner!
    const liveBanner = page.locator('.marine-show-marker[data-phase="active"] .marine-show-pill');
    await expect(liveBanner).toBeVisible({ timeout: 25_000 });
    await expect(showWin).toContainText('LIVE Marine Splash Show!');

    // Wait for synchronized airborne breach + splash wave plume moment, then pause immediately for crisp matched proof!
    await page.waitForFunction(
      ({ podiumTile, minAirborneZ }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        const snap = sim.latest;
        if (!snap?.zoo?.marineShows) return false;
        const show = snap.zoo.marineShows.find((s) => s.tile === podiumTile);
        if (!show || show.phase !== 2) return false;
        let airborne = false;
        for (let i = 0; i < snap.animals.count; i++) {
          if (snap.animals.data[i * 4 + 2]! > minAirborneZ) {
            airborne = true;
            break;
          }
        }
        return airborne && show.currentAttendance > 0;
      },
      { podiumTile: park.podiumTile, minAirborneZ: 6 * Z_STEP + Math.round(Z_STEP * 0.65) },
      { timeout: 15_000 },
    );
    await toolbarAction(page, 'Pause');
    await page.waitForTimeout(250);
    await expect(liveBanner).toBeVisible();
    await saveProof(`01-live-splash-show-${tag}.png`);

    // Resume at 1x to finish the Splash Show finale cleanly, then pause promptly to inspect fresh show thoughts & stats!
    await toolbarAction(page, 'Resume');
    await page.waitForFunction(
      (podiumTile) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        const show = sim.latest?.zoo?.marineShows?.find((s) => s.tile === podiumTile);
        return Boolean(show && show.showsCompleted >= 1);
      },
      park.podiumTile,
      { timeout: 35_000 },
    );
    await toolbarAction(page, 'Pause');
    await expect(showWin).toContainText('Shows completed');

    const postShowWorld = await savedWorld(page);
    const completedPodium = postShowWorld.marineShows.podiums.get(park.podiumTile);
    expect(completedPodium).toBeDefined();
    expect(completedPodium!.showsCompleted).toBeGreaterThanOrEqual(1);
    expect(completedPodium!.totalAttendance).toBeGreaterThan(0);
    expect(completedPodium!.totalSplashZoneGuests).toBeGreaterThan(0);
    expect(completedPodium!.totalDonations).toBeGreaterThan(0);
    expect(completedPodium!.intervalMonths).toBe(3);

    // Verify thrilled Splash Zone & Marine Show guest thoughts!
    let splashThoughts = 0;
    let showJumpThoughts = 0;
    for (let g = 0; g < postShowWorld.guests.count; g++) {
      const ts = [
        postShowWorld.guests.cols.thought0[g],
        postShowWorld.guests.cols.thought1[g],
        postShowWorld.guests.cols.thought2[g],
        postShowWorld.guests.cols.thought3[g],
      ];
      if (ts.includes(GuestThought.SplashZoneSoaked)) splashThoughts++;
      if (
        ts.includes(GuestThought.MarineShowOrcaJump) ||
        ts.includes(GuestThought.MarineShowDolphinLeap) ||
        ts.includes(GuestThought.MarineShowLoved)
      ) {
        showJumpThoughts++;
      }
    }
    expect(splashThoughts).toBeGreaterThan(0);
    expect(showJumpThoughts).toBeGreaterThan(0);

    // 3. Save v62 round-trip verification: Bleachers, Show Podium, schedule, and show stats restore identically!
    const v62Bytes = serialize(postShowWorld);
    expect(summarizeSave(v62Bytes).version).toBe(62);
    await importWorld(page, v62Bytes);
    const reloadedWorld = await savedWorld(page);
    const reloadedPodium = reloadedWorld.marineShows.podiums.get(park.podiumTile);
    expect(reloadedPodium).toEqual(completedPodium);

    // 4. Test Ctrl+Z undo/redo & Bulldozer on Bleachers & Show Podium (verifying adjacent Glass Wall stays intact!)
    await page.evaluate(
      ({ bleachersItem, podiumItem }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        sim.command({ type: 'placeScenery', x: 17, y: 10, item: bleachersItem, rotation: 1 });
        sim.command({ type: 'placeScenery', x: 18, y: 10, item: podiumItem, rotation: 1 });
      },
      {
        bleachersItem: SceneryItem.AquariumBleachers,
        podiumItem: SceneryItem.MarineShowPodium,
      },
    );
    const showSceneryCounts = () =>
      page.evaluate(
        ({ bleachersItem, podiumItem }) => {
          const sim = (window as unknown as { __sim: SimClient }).__sim;
          const map = sim.map;
          let bleachers = 0;
          let podiums = 0;
          if (map) {
            for (let i = 0; i < map.sceneryCount; i++) {
              const id = map.sceneryElements[i * 5 + 4];
              if (id === bleachersItem) bleachers++;
              if (id === podiumItem) podiums++;
            }
          }
          return { bleachers, podiums };
        },
        {
          bleachersItem: SceneryItem.AquariumBleachers,
          podiumItem: SceneryItem.MarineShowPodium,
        },
      );

    await expect.poll(showSceneryCounts).toEqual({ bleachers: 4, podiums: 2 });
    await page.keyboard.press('Control+z');
    await expect.poll(showSceneryCounts).toEqual({ bleachers: 4, podiums: 1 });
    await page.keyboard.press('Control+z');
    await expect.poll(showSceneryCounts).toEqual({ bleachers: 3, podiums: 1 });
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(showSceneryCounts).toEqual({ bleachers: 4, podiums: 1 });
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(showSceneryCounts).toEqual({ bleachers: 4, podiums: 2 });

    // Bulldozer removes the newly placed Bleacher & Show Podium without shattering the tank glass wall!
    await page.evaluate(() => {
      const sim = (window as unknown as { __sim: SimClient }).__sim;
      sim.command({ type: 'clearScenery', x: 17, y: 10, width: 2, height: 1 });
    });
    await expect.poll(showSceneryCounts).toEqual({ bleachers: 3, podiums: 1 });
    const afterBulldoze = await savedWorld(page);
    expect(edgeHasAquariumGlass(afterBulldoze.map, afterBulldoze.map.index(17, 11), 3)).toBe(true);
    expect(afterBulldoze.map.waterLevel[afterBulldoze.map.index(17, 11)]).toBe(6);

    // 5. Backwards compatibility: synthesize a v61 save (no `marineShows`) and load cleanly in browser!
    const dv = new DataView(v62Bytes.buffer, v62Bytes.byteOffset, v62Bytes.byteLength);
    const headerLen = dv.getUint32(4, true);
    const header = JSON.parse(new TextDecoder().decode(v62Bytes.subarray(8, 8 + headerLen)));
    header.version = 61;
    delete header.zoo.marineShows;
    const v61Header = new TextEncoder().encode(JSON.stringify(header));
    const v61Bytes = new Uint8Array(8 + v61Header.length + (v62Bytes.byteLength - 8 - headerLen));
    const v61Dv = new DataView(v61Bytes.buffer);
    v61Dv.setUint32(0, dv.getUint32(0, true), true);
    v61Dv.setUint32(4, v61Header.length, true);
    v61Bytes.set(v61Header, 8);
    v61Bytes.set(v62Bytes.subarray(8 + headerLen), 8 + v61Header.length);
    expect(deserialize(v61Bytes).animals.count).toBe(4);
    await importWorld(page, v61Bytes);
    await page.waitForTimeout(400);

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
