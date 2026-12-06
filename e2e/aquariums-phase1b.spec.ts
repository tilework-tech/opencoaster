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
import { SAVE_VERSION } from '../src/save/migrations';
import { serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { setParkEntrance } from '../src/sim/guests/park';
import { GuestState, GuestThought } from '../src/sim/guests/guest-store';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { ElementType } from '../src/sim/map/tile-map';
import { LandMaterial } from '../src/sim/map/styles';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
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

const PROOF_DIR = process.env.AQUARIUM_1B_PROOF_DIR || '';

function buildAquariumPhase1BPark() {
  const world = flatWorld(30, 9202);
  const sim = new Simulation(world);
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) world.map.refreshTile(i);
  world.economy.cash = 3_000_000;

  // Lower underwater viewing gallery promenade wrapping the front (y=17) and right (x=19) of the tank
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

  // Raised back terrace behind the tank (y=9..10, x=11..18) at H=6 connecting to the overhead viewing bridge
  for (let y = 9; y <= 10; y++) {
    for (let x = 11; x <= 18; x++) {
      world.map.setTileElevation(world.map.index(x, y), baseH + 4, 0);
    }
  }
  // Golden sand seabed so translucent crystal-clear blue tank water illuminates submerged coral, kelp, shipwreck & marine life!
  for (let y = 11; y <= 16; y++) {
    for (let x = 11; x <= 18; x++) {
      const idx = world.map.index(x, y);
      world.map.terrain[idx] = LandMaterial.Sand;
      world.map.refreshTileSurface(idx);
    }
  }
  // Overhead viewing bridge spanning across the left bay of the tank at z = baseH + 4 (level 6)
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
  for (let x = 11; x <= 18; x++) {
    act({ type: 'placeBarrier', x, y: 11, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 16, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 11; y <= 16; y++) {
    act({ type: 'placeBarrier', x: 11, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 18, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }

  // Fill the tank 4 levels deep (floor H=2 -> waterLevel 6)
  for (let step = 0; step < 4; step++) {
    sim.enqueue({ type: 'raiseWater', x: 14, y: 14, width: 1, height: 1 });
    sim.applyPendingCommands();
  }
  refreshExhibits(world);
  const tankId = world.exhibits.exhibitOf(world.map.index(14, 14));

  // Water Filters beside the tank + Donation Box & Info Sign along the lower underwater viewing gallery
  placeScenery(world.map, 10, 15, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 10, 16, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 12, 18, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 16, 18, SceneryItem.ExhibitInfoSign, 0);

  // Place ALL 4 Sculpted 2x Retina Marine Tank Enrichment Props (10081–10084) cleanly inside the tank!
  placeScenery(world.map, 14, 15, SceneryItem.CoralReefCluster, 0); // Vibrant magenta/tangerine/teal coral reef near front glass
  placeScenery(world.map, 13, 13, SceneryItem.KelpForest, 1); // Tall swaying sunlit emerald kelp fronds
  placeScenery(world.map, 16, 15, SceneryItem.SunkenShipwreck, 0); // Dramatic weathered galleon bow & broken mast on tank floor
  placeScenery(world.map, 16, 13, SceneryItem.DolphinJumpRing, 0); // Bright crimson-and-white floating jump ring buoy at water surface!
  refreshExhibits(world);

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
    return { slot, id: world.animals.slotToId[slot]! };
  };

  // Position ALL 4 new Phase 1B sculpted marine species (24–27) cleanly in the open sunlit viewing bay!
  const turtle = placeMarine(24, 14.5, 13.4, 4.3, AnimalSex.Female, AnimalPoseState.Walking, 0);
  const octopus = placeMarine(25, 14.9, 15.1, 3.3, AnimalSex.Male, AnimalPoseState.Playing, 1);
  const belugaBreach = placeMarine(
    26,
    16.65,
    13.35,
    5.95,
    AnimalSex.Female,
    AnimalPoseState.Playing,
    0,
  );
  const belugaCruise = placeMarine(26, 17.4, 14.9, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 2);
  const reefFish = placeMarine(27, 15.65, 14.25, 4.35, AnimalSex.Male, AnimalPoseState.Playing, 0);

  // Crisp surface splash ring under the breaching Beluga Whale near the floating Dolphin Jump Ring!
  world.visualEvents.emit(
    world.tick,
    'splash',
    Math.round(16.65 * TILE_UNITS),
    Math.round(13.35 * TILE_UNITS),
    6 * Z_STEP - 32,
    2,
  );

  // Hire Zookeepers near the Water Filter & promenade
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

  // Spawn guests along the lower underwater viewing gallery AND on the elevated overhead bridge!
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
    turtleId: turtle.id,
    octopusId: octopus.id,
    belugaBreachId: belugaBreach.id,
    belugaCruiseId: belugaCruise.id,
    reefFishId: reefFish.id,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates Aquariums Phase 1B (4 new marine species 24–27, 4 tank enrichment props 10081–10084, 2x portraits, viewing thoughts, Bulldozer, Ctrl+Z & Save v61) on ${backend}`, async ({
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

    const park = buildAquariumPhase1BPark();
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

    // 1. Close-up (>= 3.0x zoom) showing ALL 4 new sculpted marine species (24–27) + marine enrichment inside clear Aquarium Tank!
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
          turtle: park.turtleId,
          octopus: park.octopusId,
          belugaBreach: park.belugaBreachId,
          reefFish: park.reefFishId,
        },
        stride: SNAPSHOT_STRIDE,
      },
    );
    expect(spriteCheck).not.toBeNull();
    expect(animalSprite(spriteCheck!.turtle!, 0, 0, park.turtleId)).toContain(
      'animals/green-sea-turtle/adult/walk/',
    );
    expect(animalSprite(spriteCheck!.octopus!, 0, 0, park.octopusId)).toContain(
      'animals/giant-pacific-octopus/adult/play/',
    );
    expect(animalSprite(spriteCheck!.belugaBreach!, 0, 0, park.belugaBreachId)).toContain(
      'animals/beluga-whale/adult/play/',
    );
    expect(animalSprite(spriteCheck!.reefFish!, 0, 0, park.reefFishId)).toContain(
      'animals/coral-reef-fish/adult/play/',
    );
    await saveProof(`01-phase1b-species-closeup-${tag}.png`);

    // 2. Underwater viewing gallery showcase (>= 2.8x zoom): Coral Reef, Kelp Forest, Sunken Shipwreck & Dolphin Jump Ring visible through blue Aquarium Glass!
    await centerCameraOn(page, park.world, { x: 15, y: 16 }, 2.8);
    await page.waitForTimeout(700);
    await saveProof(`02-phase1b-enrichment-gallery-${tag}.png`);

    // 2b. Verify Cut-Away View (hotkey C) toggles cleanly over deep tank water + marine enrichment props without errors
    await page.keyboard.press('c');
    await page.waitForTimeout(350);
    await page.keyboard.press('c');
    await page.waitForTimeout(250);

    // 3. Open Exhibit Inspector (verify boosted marine enrichment = 4) + Animal Inspector 2x portraits for ALL 4 new species (24–27)!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await zooTools.getByRole('button', { name: `Exhibit ${park.tankId}`, exact: true }).click();
    const exhibitWin = page.getByRole('group', { name: `Exhibit ${park.tankId}`, exact: true });
    await expect(exhibitWin).toBeVisible();
    await expect(exhibitWin).toContainText('Tank depth');
    await expect(exhibitWin).toContainText('4 levels');
    await expect(exhibitWin).toContainText('Water clarity');
    await expect(exhibitWin).toContainText('Sparkling');
    await expect(exhibitWin).toContainText('Enrichment items');
    await expect(exhibitWin).toContainText('4');

    const portraitSpecies = [
      { label: `Green sea turtle ${park.turtleId + 1}`, key: 'turtle' },
      { label: `Giant Pacific octopus ${park.octopusId + 1}`, key: 'octopus' },
      { label: `Beluga whale ${park.belugaBreachId + 1}`, key: 'beluga' },
      { label: `Tropical coral reef fish school ${park.reefFishId + 1}`, key: 'reef-fish' },
    ] as const;

    for (const [idx, entry] of portraitSpecies.entries()) {
      await zooTools.getByRole('button', { name: entry.label, exact: true }).click();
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
      expect(metrics.ok, `${entry.label} 2x portrait`).toBe(true);
      expect(metrics.variance, `${entry.label} 2x portrait contrast`).toBeGreaterThan(35);
      // Capture Exhibit Inspector (showing Enrichment items: 4) + Beluga 2x portrait together on idx === 2,
      // plus Octopus 2x portrait on idx === 1 so both iconic portraits are visually documented!
      if (idx === 1) {
        await saveProof(`03b-inspector-octopus-portrait-${tag}.png`);
      }
      if (idx === 2) {
        await saveProof(`03-phase1b-inspectors-portraits-${tag}.png`);
      }
      await animalWin.getByRole('button', { name: 'Close Animal' }).click();
    }
    await exhibitWin.getByRole('button', { name: `Close Exhibit ${park.tankId}` }).click();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // 4. Live cross-feature simulation: all 4 Phase 1B marine species swimming cleanly, lower underwater viewing guests & overhead bridge guests generating Aquarium thoughts & donations!
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(3500);
    await toolbarAction(page, 'Pause');

    const liveWorld = await savedWorld(page);
    expect(liveWorld.animals.count).toBe(5);
    expect(collectAquariumMetrics(liveWorld, park.tankId)?.clarity).toBeGreaterThanOrEqual(80);
    expect(liveWorld.exhibits.composition(park.tankId)?.enrichment).toBe(4);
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
            t === GuestThought.AquariumGlassView ||
            t === GuestThought.SawDolphinJump ||
            t === GuestThought.AquariumBridgeView ||
            t === GuestThought.EnjoyedAnimals ||
            t === GuestThought.SawAnimalPlay,
        )
      ) {
        aquariumThoughts++;
      }
    }
    expect(aquariumThoughts).toBeGreaterThan(0);

    // 5. Verify placing an extra marine enrichment prop increases Exhibit Enrichment score, Bulldozer cleans it without breaking glass, and Ctrl+Z / Ctrl+Shift+Z undo/redo works cleanly!
    await importWorld(page, park.bytes);
    const liveEnrichmentAndAnimals = () =>
      page.evaluate(
        ({ items, tankId }) => {
          const sim = (window as unknown as { __sim: SimClient }).__sim;
          const map = sim.map;
          let propCount = 0;
          if (map) {
            for (let i = 0; i < map.sceneryCount; i++) {
              if (items.includes(map.sceneryElements[i * 5 + 4]!)) propCount++;
            }
          }
          const exhibit = sim.latest?.zoo?.exhibits.find((e) => e.id === tankId);
          return {
            animals: sim.latest?.animals.count ?? -1,
            props: propCount,
            enrichment: exhibit?.composition?.enrichment ?? -1,
          };
        },
        {
          items: [
            SceneryItem.CoralReefCluster,
            SceneryItem.KelpForest,
            SceneryItem.SunkenShipwreck,
            SceneryItem.DolphinJumpRing,
          ],
          tankId: park.tankId,
        },
      );

    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 5,
      props: 4,
      enrichment: 4,
    });

    // Place a second Coral Reef Cluster + adopt an extra Green Sea Turtle via sim commands
    await page.evaluate(
      ({ coralItem, tankId }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        sim.command({ type: 'placeScenery', x: 15, y: 12, item: coralItem, rotation: 2 });
        sim.command({
          type: 'zoo',
          action: { type: 'adoptAnimal', speciesId: 24, exhibitId: tankId },
        });
      },
      { coralItem: SceneryItem.CoralReefCluster, tankId: park.tankId },
    );
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 6,
      props: 5,
      enrichment: 5,
    });

    // Bulldozer removes the extra Coral Reef Cluster without breaking tank water/glass
    await page.evaluate(() => {
      const sim = (window as unknown as { __sim: SimClient }).__sim;
      sim.command({ type: 'clearScenery', x: 15, y: 12, width: 1, height: 1 });
    });
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 6,
      props: 4,
      enrichment: 4,
    });

    // Ctrl+Z undoes Bulldozer -> restores Coral Reef Cluster (props: 5, enrichment: 5)
    await page.keyboard.press('Control+z');
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 6,
      props: 5,
      enrichment: 5,
    });

    // Ctrl+Z twice undoes adoption & placement -> returns to baseline (animals: 5, props: 4, enrichment: 4)
    await page.keyboard.press('Control+z');
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 5,
      props: 5,
      enrichment: 5,
    });
    await page.keyboard.press('Control+z');
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 5,
      props: 4,
      enrichment: 4,
    });

    // Ctrl+Shift+Z redoes placement -> props: 5, enrichment: 5, then Ctrl+Z back to clean baseline
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 5,
      props: 5,
      enrichment: 5,
    });
    await page.keyboard.press('Control+z');
    await expect.poll(liveEnrichmentAndAnimals).toEqual({
      animals: 5,
      props: 4,
      enrichment: 4,
    });

    // 6. Save v61 round-trip preserves all 4 Phase 1B marine species (24–27) and all 4 marine enrichment props (10081–10084) identically!
    const roundTrip = await savedWorld(page);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(roundTrip.animals.count).toBe(5);
    expect(roundTrip.exhibits.composition(park.tankId)?.enrichment).toBe(4);
    const savedSpecies = new Set(
      Array.from(roundTrip.animals.cols.species.slice(0, roundTrip.animals.count)),
    );
    expect(savedSpecies.has(24)).toBe(true);
    expect(savedSpecies.has(25)).toBe(true);
    expect(savedSpecies.has(26)).toBe(true);
    expect(savedSpecies.has(27)).toBe(true);
    expect(roundTrip.map.waterLevel[roundTrip.map.index(14, 14)]).toBe(6);

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
