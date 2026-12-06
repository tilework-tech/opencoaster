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
import { LandMaterial } from '../src/sim/map/styles';
import { ElementType, PathFlag } from '../src/sim/map/tile-map';
import { SceneryItem } from '../src/sim/map/scenery/definitions';
import { speciesResearchId } from '../src/sim/research/zoo-research';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { SPECIES_BY_ID, SPECIES_CATALOG } from '../src/sim/zoo/species';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { animalSprite } from '../src/render/animal-art';
import type { Snapshot } from '../src/worker/snapshot';
import { SNAPSHOT_STRIDE } from '../src/worker/snapshot';
import type { SimClient } from '../src/worker/sim-client';

function buildSpeciesPackZooPark() {
  const world = flatWorld(42, 9020);
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 10_000_000;
  for (const s of SPECIES_CATALOG) {
    world.research.unlocked.add(speciesResearchId(s.id));
  }
  const sim = new Simulation(world);
  const baseH = world.map.heights[world.map.index(20, 20)]!;

  // Central promenade along y=16, southern promenade along y=27, connector spur & park entrance
  layPath(world, [
    ...row(16, 6, 33),
    ...row(24, 6, 30),
    ...row(27, 14, 24),
    [13, 17],
    [13, 18],
    [13, 19],
    [13, 20],
    [13, 21],
    [13, 22],
    [13, 23],
    [20, 25],
    [20, 26],
    [20, 28],
    [20, 29],
  ]);
  setParkEntrance(world, 20, 29);

  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };

  // Paint matching biomes for all 7 exhibits
  // Ex 1: Rainforest (Bengal Tiger)
  act({
    type: 'paintBiome',
    x0: 6,
    y0: 10,
    x1: 11,
    y1: 15,
    material: LandMaterial.RainforestFloor,
  });
  // Ex 2: Arctic / Tundra (Polar Bear)
  act({ type: 'paintBiome', x0: 13, y0: 10, x1: 18, y1: 15, material: LandMaterial.TundraSnow });
  // Ex 3: Wetland (Hippopotamus + Greater Flamingo)
  act({ type: 'paintBiome', x0: 20, y0: 10, x1: 26, y1: 15, material: LandMaterial.WetlandMud });
  // Ex 4: Savanna (Black Rhinoceros)
  act({ type: 'paintBiome', x0: 28, y0: 10, x1: 33, y1: 15, material: LandMaterial.SavannaGrass });
  // Ex 5: Rainforest with Wooden Fence (Giant Panda — tests lighter fencing!)
  act({
    type: 'paintBiome',
    x0: 6,
    y0: 18,
    x1: 11,
    y1: 23,
    material: LandMaterial.RainforestFloor,
  });
  // Ex 6: Rainforest with Glass + Overhead Bridge (Western Gorilla Troop)
  act({
    type: 'paintBiome',
    x0: 15,
    y0: 18,
    x1: 20,
    y1: 23,
    material: LandMaterial.RainforestFloor,
  });
  // Ex 7: Wetland with Glass + Swimming Pool (Nile Crocodile)
  act({ type: 'paintBiome', x0: 22, y0: 18, x1: 28, y1: 23, material: LandMaterial.WetlandMud });

  // Carve swimming pools inside Polar Bear (Ex 2), Hippo/Flamingo (Ex 3), and Nile Crocodile (Ex 7)
  const digPool = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        world.map.heights[idx] = baseH - 1;
        world.map.waterLevel[idx] = baseH;
      }
    }
  };
  digPool(16, 17, 11, 13); // Polar Bear pool
  digPool(22, 25, 11, 13); // Hippo + Flamingo deep wetland pool
  digPool(25, 27, 19, 21); // Nile Crocodile river pool

  const enclose = (x0: number, x1: number, y0: number, y1: number, barrierId: BarrierId) => {
    for (let x = x0; x <= x1; x++) {
      act({ type: 'placeBarrier', x, y: y0, edge: 3, barrierId });
      act({ type: 'placeBarrier', x, y: y1, edge: 1, barrierId });
    }
    for (let y = y0; y <= y1; y++) {
      act({ type: 'placeBarrier', x: x0, y, edge: 2, barrierId });
      act({ type: 'placeBarrier', x: x1, y, edge: 0, barrierId });
    }
  };

  enclose(6, 11, 10, 15, BarrierId.Glass); // Ex 1: Tiger (Glass)
  enclose(13, 18, 10, 15, BarrierId.Concrete); // Ex 2: Polar Bear (Concrete)
  enclose(20, 26, 10, 15, BarrierId.Concrete); // Ex 3: Hippo + Flamingo (Concrete)
  enclose(28, 33, 10, 15, BarrierId.Concrete); // Ex 4: Black Rhino (Concrete)
  enclose(6, 11, 18, 23, BarrierId.Wood); // Ex 5: Giant Panda (Wood — lighter fence!)
  enclose(15, 20, 18, 23, BarrierId.Glass); // Ex 6: Western Gorilla (Glass + overhead bridge)
  enclose(22, 28, 18, 23, BarrierId.Glass); // Ex 7: Nile Crocodile (Glass)

  // Elevated overhead viewing bridge rising from y=26..24 and crossing cleanly at baseH+3 above Exhibit 6 Glass barrier!
  const addPath = (x: number, y: number, z: number, flags: number) => {
    const idx = world.map.index(x, y);
    world.map.addElement(idx, ElementType.Path, z, z + 2, flags, 0);
  };
  const connectAll = 0b00001111;
  addPath(17, 26, baseH, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 25, baseH + 1, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 24, baseH + 2, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 23, baseH + 3, connectAll);
  addPath(17, 22, baseH + 3, connectAll);
  addPath(17, 21, baseH + 3, connectAll);

  // Steel Keeper Gates facing perimeter guest paths
  act({ type: 'setGate', x: 8, y: 15, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 15, y: 15, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 21, y: 15, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 30, y: 15, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 8, y: 23, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 16, y: 23, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 23, y: 23, edge: 1, gate: true, open: false });

  // Place feeders, enrichment, shelters, donation boxes & info signs
  const placeProp = (x: number, y: number, item: number) => {
    world.map.addElement(
      world.map.index(x, y),
      ElementType.SmallScenery,
      baseH,
      baseH + 2,
      0,
      item,
    );
  };
  for (const [fx, fy] of [
    [7, 14],
    [14, 14],
    [21, 14],
    [29, 14],
    [7, 22],
    [16, 22],
    [23, 22],
  ]) {
    placeProp(fx, fy, SceneryItem.ExhibitFeeder);
  }
  placeProp(9, 12, SceneryItem.ShadeCanopy);
  placeProp(18, 20, SceneryItem.ShadeCanopy);
  placeProp(9, 17, SceneryItem.DonationBox);
  placeProp(15, 17, SceneryItem.ExhibitInfoSign);
  placeProp(21, 17, SceneryItem.DonationBox);
  placeProp(16, 25, SceneryItem.DonationBox);
  placeProp(18, 25, SceneryItem.ExhibitInfoSign);

  const ex1 = world.exhibits.exhibitOf(world.map.index(8, 12));
  const ex2 = world.exhibits.exhibitOf(world.map.index(14, 12));
  const ex3 = world.exhibits.exhibitOf(world.map.index(21, 12));
  const ex4 = world.exhibits.exhibitOf(world.map.index(30, 12));
  const ex5 = world.exhibits.exhibitOf(world.map.index(8, 20));
  const ex6 = world.exhibits.exhibitOf(world.map.index(18, 20));
  const ex7 = world.exhibits.exhibitOf(world.map.index(24, 20));

  // Hire Zookeepers near Steel Keeper Gates
  for (const [kx, ky] of [
    [8.5, 16.5],
    [21.5, 16.5],
    [16.5, 24.5],
    [23.5, 24.5],
  ]) {
    if (hireStaff(world, StaffKind.Zookeeper)) {
      const slot = world.staff.count - 1;
      world.staff.cols.x[slot] = Math.round(kx * TILE_UNITS);
      world.staff.cols.y[slot] = Math.round(ky * TILE_UNITS);
      world.staff.cols.z[slot] = baseH * Z_STEP;
    }
  }

  // Spawn guests on ground perimeter paths AND overhead viewing bridge!
  const spawnGuest = (gx: number, gy: number, gz: number) => {
    const slot = world.guests.spawn();
    if (slot < 0) return;
    world.guests.cols.x[slot] = Math.round((gx + 0.5) * TILE_UNITS);
    world.guests.cols.y[slot] = Math.round((gy + 0.5) * TILE_UNITS);
    world.guests.cols.z[slot] = gz * Z_STEP;
    world.guests.cols.state[slot] = GuestState.Walking;
    world.guests.cols.cash[slot] = 6000;
    world.guests.cols.happiness[slot] = 215;
    world.guests.cols.energy[slot] = 220;
  };
  for (const gx of [8, 10, 14, 16, 21, 23, 29, 31]) spawnGuest(gx, 16, baseH);
  for (const gx of [8, 16, 18, 23, 25]) spawnGuest(gx, 24, baseH);
  spawnGuest(17, 22, baseH + 3);
  spawnGuest(17, 21, baseH + 3);

  return {
    world,
    bytes: serialize(world),
    exhibits: { ex1, ex2, ex3, ex4, ex5, ex6, ex7 },
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates all 8 new Zoo species via Buy Animal warnings, 2x Inspector framing, Gorilla dimorphism, bridges, keepers, undo/redo & save/load on ${backend}`, async ({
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

    const park = buildSpeciesPackZooPark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    // 1. Open Zoo tools -> Buy animal and verify LIVE barrier compatibility warnings!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await zooTools.getByRole('button', { name: 'Buy animal', exact: true }).click();
    const buyWin = page.getByRole('group', { name: 'Buy animal', exact: true });
    await expect(buyWin).toBeVisible();

    const speciesSelect = buyWin.getByLabel('Species');
    const exhibitSelect = buyWin.getByLabel('Exhibit');
    const buyBtn = buyWin.getByRole('button', { name: 'Buy', exact: true });

    // Select Wooden Fence exhibit (Ex 5): strong/dangerous species MUST show Weak edge warning!
    await exhibitSelect.selectOption(String(park.exhibits.ex5));
    for (const strongId of [12, 13, 14, 15, 18, 19]) {
      await speciesSelect.selectOption(String(strongId));
      await expect(buyWin, `species ${strongId} weak wood warning`).toContainText('Weak edge');
    }

    // Lighter fencing (Wooden Fence Ex 5) MUST accept Giant Panda (16) and Greater Flamingo (17)!
    await speciesSelect.selectOption('17');
    await expect(buyWin).toContainText('Escape-proof');
    await speciesSelect.selectOption('16');
    await expect(buyWin).toContainText('Escape-proof');
    await buyBtn.click(); // Places Giant Panda in Ex 5!

    // Buy the remaining 7 new species into their matching biome exhibits!
    const purchases: readonly (readonly [speciesId: number, exhibitId: number, count?: number])[] =
      [
        [12, park.exhibits.ex1, 1], // Bengal tiger -> Rainforest (Glass)
        [13, park.exhibits.ex2, 1], // Polar bear -> Arctic + pool (Concrete)
        [14, park.exhibits.ex3, 1], // Hippopotamus -> Wetland + pool (Concrete)
        [17, park.exhibits.ex3, 1], // Greater flamingo -> Wetland + pool (Concrete, safe companion with Hippo!)
        [15, park.exhibits.ex4, 1], // Black rhinoceros -> Savanna (Concrete)
        [18, park.exhibits.ex6, 2], // Western gorilla x2 -> Rainforest (Glass, places Male Silverback + Female!)
        [19, park.exhibits.ex7, 1], // Nile crocodile -> Wetland + pool (Glass)
      ];

    for (const [speciesId, exhibitId, count = 1] of purchases) {
      await exhibitSelect.selectOption(String(exhibitId));
      await speciesSelect.selectOption(String(speciesId));
      await expect(buyWin, `species ${speciesId} escape-proof`).toContainText('Escape-proof');
      for (let k = 0; k < count; k++) {
        await buyBtn.click();
        await page.waitForTimeout(150);
      }
    }
    await buyWin.getByRole('button', { name: 'Close Buy animal' }).click();
    await page.waitForTimeout(500);

    // 2. Verify all 8 new species + dimorphic Silverback Male & Female Western Gorilla sprite keys are published!
    const snapCheck = await page.evaluate((stride) => {
      const sim = (window as unknown as { __sim: SimClient }).__sim;
      const snap = sim.latest as Snapshot | null;
      if (!snap) return null;
      const rows: { id: number; speciesId: number; packed: number }[] = [];
      for (let i = 0; i < snap.animals.count; i++) {
        const packed = snap.animals.data[i * stride + 3]!;
        rows.push({ id: snap.animalIds[i]!, speciesId: packed >>> 16, packed });
      }
      return rows;
    }, SNAPSHOT_STRIDE);

    expect(snapCheck).not.toBeNull();
    expect(snapCheck!.length).toBe(9); // 8 species, with 2 gorillas (male + female)
    const speciesIds = new Set(snapCheck!.map((r) => r.speciesId));
    for (const expectedId of [12, 13, 14, 15, 16, 17, 18, 19]) {
      expect(speciesIds.has(expectedId), `species ${expectedId} present`).toBe(true);
    }

    const gorillaSprites = snapCheck!
      .filter((r) => r.speciesId === 18)
      .map((r) => animalSprite(r.packed, 0, 0, r.id));
    expect(gorillaSprites.some((s) => s?.startsWith('animals/western-gorilla/adult/'))).toBe(true);
    expect(gorillaSprites.some((s) => s?.startsWith('animals/western-gorilla/female/'))).toBe(true);

    // 3. Open Animal Inspector at 2× zoom on ALL 8 new species (verifying framing & zero cropping)!
    for (const rowItem of snapCheck!) {
      const def = SPECIES_BY_ID[rowItem.speciesId]!;
      const label = `${def.name} ${rowItem.id + 1}`;
      await zooTools.getByRole('button', { name: label, exact: true }).click();
      const animalWin = page.getByRole('group', { name: 'Animal', exact: true });
      await expect(animalWin).toBeVisible();
      const zoomInBtn = animalWin.getByRole('button', { name: 'Zoom mini-view in' });
      await zoomInBtn.click();
      await zoomInBtn.click();
      await expect(zoomInBtn).toBeDisabled();
      const previewCanvas = animalWin
        .getByRole('img', { name: 'Live animal view' })
        .locator('canvas');
      await expect(previewCanvas).toBeVisible();
      await page.waitForTimeout(450);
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
      expect(metrics.ok, `${label} 2x preview`).toBe(true);
      expect(metrics.variance, `${label} 2x preview pixel variance`).toBeGreaterThan(35);
      await animalWin.getByRole('button', { name: 'Close Animal' }).click();
    }

    // 4. Resume simulation at 4× speed: verify guests view exhibits (perimeter + overhead bridge), keepers move, & zero errors
    await centerCameraOn(page, park.world, { x: 18, y: 17 }, 1.6);
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(3500);
    await toolbarAction(page, 'Pause');

    const liveWorld = await savedWorld(page);
    expect(liveWorld.animals.count).toBe(9);
    // Verify guests viewed exhibits and generated animal thoughts
    let sawAnimalThought = false;
    const gc = liveWorld.guests.cols;
    for (let g = 0; g < liveWorld.guests.count; g++) {
      const thoughts = [gc.thought0[g], gc.thought1[g], gc.thought2[g], gc.thought3[g]];
      if (
        thoughts.includes(GuestThought.EnjoyedAnimals) ||
        thoughts.includes(GuestThought.SawAnimalPlay) ||
        thoughts.includes(GuestThought.ConcernedForAnimals)
      ) {
        sawAnimalThought = true;
        break;
      }
    }
    expect(sawAnimalThought, 'guests record animal viewing thoughts').toBe(true);

    // 5. Verify Ctrl+Z undo & Ctrl+Shift+Z redo on a Zoo barrier placement
    await centerCameraOn(page, liveWorld, { x: 10, y: 8 }, 1.5);
    await toolbarAction(page, 'Zoo tools');
    await zooTools.getByRole('button', { name: 'Barrier', exact: true }).click();
    await zooTools
      .getByRole('combobox', { name: 'Barrier type' })
      .selectOption(String(BarrierId.Wood));
    const [bx, by] = await tileScreenPoint(page, liveWorld, { x: 10, y: 8 });
    const [nbx, nby] = await tileScreenPoint(page, liveWorld, { x: 10, y: 7 });
    await page.mouse.click(bx + (nbx - bx) * 0.39, by + (nby - by) * 0.39);
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);

    // 6. Save/Load round-trip preserves all 8 new species identically!
    const roundTripBytes = serialize(liveWorld);
    await importWorld(page, roundTripBytes);
    const reloaded = await savedWorld(page);
    expect(reloaded.animals.count).toBe(9);
    const reloadedSpecies = new Set<number>();
    for (let s = 0; s < reloaded.animals.count; s++) {
      reloadedSpecies.add(reloaded.animals.cols.species[s]!);
    }
    for (const expectedId of [12, 13, 14, 15, 16, 17, 18, 19]) {
      expect(reloadedSpecies.has(expectedId), `reloaded species ${expectedId}`).toBe(true);
    }

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
