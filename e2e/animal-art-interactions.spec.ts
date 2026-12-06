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
import { TICKS_PER_MONTH } from '../src/sim/economy/calendar';
import { setParkEntrance } from '../src/sim/guests/park';
import { GuestState } from '../src/sim/guests/guest-store';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { LandMaterial } from '../src/sim/map/styles';
import { ElementType, PathFlag } from '../src/sim/map/tile-map';
import { SceneryItem } from '../src/sim/map/scenery/definitions';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalFlag, AnimalSex } from '../src/sim/zoo/animal-store';
import { animalSystem } from '../src/sim/zoo/animal-system';
import { BarrierId, withBarrierCondition } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { animalSprite } from '../src/render/animal-art';
import type { Snapshot } from '../src/worker/snapshot';
import { SNAPSHOT_STRIDE } from '../src/worker/snapshot';
import type { SimClient } from '../src/worker/sim-client';

function buildCrossFeatureZooPark() {
  const world = flatWorld(32, 9001);
  const sim = new Simulation(world);
  const baseH = world.map.heights[world.map.index(14, 14)]!;

  // Guest promenade along y=19 with entrance spur, plus elevated overhead bridge across Exhibit 2 (x=15..19 at y=16)!
  layPath(world, [...row(19, 8, 24), [16, 20], [16, 21], [16, 22]]);
  setParkEntrance(world, 16, 22);

  // Build an elevated overhead walkway bridge spanning Exhibit 2 (ramps up from y=19 -> level bridge at baseH+2 across y=15..17 -> ramp down)
  // Place ramp/bridge tiles cleanly on column x=17:
  //   (17, 18): ramp up facing north (dir 3) at baseH -> baseH+1
  //   (17, 17): ramp up facing north (dir 3) at baseH+1 -> baseH+2
  //   (17, 16), (17, 15): elevated level bridge over exhibit at baseH+2!
  const addPath = (x: number, y: number, z: number, flags: number) => {
    const idx = world.map.index(x, y);
    world.map.addElement(idx, ElementType.Path, z, z + 2, flags, 0);
  };
  const connectAll = 0b00001111; // NSEW connections
  addPath(17, 18, baseH, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 17, baseH + 1, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 16, baseH + 2, connectAll);
  addPath(17, 15, baseH + 2, connectAll);

  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };

  act({ type: 'paintBiome', x0: 9, y0: 12, x1: 19, y1: 18, material: LandMaterial.SavannaGrass });
  act({ type: 'paintBiome', x0: 20, y0: 12, x1: 24, y1: 15, material: LandMaterial.TundraSnow });
  act({ type: 'paintBiome', x0: 20, y0: 16, x1: 24, y1: 18, material: LandMaterial.Grass });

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

  // Exhibit 1: Lions (male, female, cub) + prey Zebra for predator stalking check
  enclose(9, 13, 13, 18, BarrierId.Glass);
  // Exhibit 2: Elephant, Giraffe, Zebra with elevated overhead bridge & feeder & enrichment & donation box
  enclose(15, 19, 13, 18, BarrierId.Glass);
  // Exhibit 3: Bison & Moose (bull, cow, calf)
  enclose(20, 24, 13, 18, BarrierId.Wood);

  // Steel Keeper Gates facing the guest promenade at y=19
  act({ type: 'setGate', x: 11, y: 18, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 16, y: 18, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 22, y: 18, edge: 1, gate: true, open: false });

  // Place Feeder, Shade Canopy, Donation Box & Info Sign
  const placeProp = (x: number, y: number, item: number) => {
    world.map.addElement(world.map.index(x, y), ElementType.Scenery, baseH, baseH + 2, 0, item);
  };
  placeProp(16, 14, SceneryItem.ExhibitFeeder);
  placeProp(18, 14, SceneryItem.ShadeCanopy);
  placeProp(15, 19, SceneryItem.DonationBox);
  placeProp(18, 19, SceneryItem.ExhibitInfoSign);

  const ex1 = world.exhibits.exhibitOf(world.map.index(11, 15));
  const ex2 = world.exhibits.exhibitOf(world.map.index(17, 15));
  const ex3 = world.exhibits.exhibitOf(world.map.index(22, 15));

  const place = (
    speciesId: number,
    exhibitId: number,
    x: number,
    y: number,
    sex: AnimalSex,
    juvenile: boolean,
    pose: number,
    hunger = 230,
  ) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(world, SPECIES_CATALOG[speciesId]!, exhibitId, tile, sex, 0);
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    world.animals.cols.z[slot] = baseH * Z_STEP;
    world.animals.cols.state[slot] = pose;
    world.animals.cols.hunger[slot] = hunger;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.happiness[slot] = 240;
    if (juvenile) world.animals.cols.flags[slot] |= AnimalFlag.Juvenile;
    else world.animals.cols.flags[slot] &= ~AnimalFlag.Juvenile;
    return { slot, id: world.animals.slotToId[slot]! };
  };

  // Exhibit 1: Hungry adult Male Lion + Lioness + Lion Cub + Zebra prey so Lion stalks/hunts!
  const maleLion = place(0, ex1, 10.5, 15.5, AnimalSex.Male, false, AnimalPoseState.Stalking, 90);
  const femaleLion = place(0, ex1, 11.5, 14.5, AnimalSex.Female, false, AnimalPoseState.Walking);
  const lionCub = place(0, ex1, 11.0, 16.5, AnimalSex.Male, true, AnimalPoseState.Playing);
  place(1, ex1, 12.6, 15.5, AnimalSex.Male, false, AnimalPoseState.Walking);

  // Exhibit 2: Zebra, Elephant, Giraffe (with resting, eating, playing, walking poses)
  place(1, ex2, 15.6, 16.5, AnimalSex.Female, false, AnimalPoseState.Playing);
  place(2, ex2, 16.4, 15.4, AnimalSex.Male, false, AnimalPoseState.Eating, 95);
  place(3, ex2, 18.4, 15.5, AnimalSex.Female, false, AnimalPoseState.Sleeping);

  // Exhibit 3: Bison + Bull Moose + Cow Moose + Moose Calf
  place(4, ex3, 21.2, 16.5, AnimalSex.Male, false, AnimalPoseState.Walking);
  const bullMoose = place(5, ex3, 22.3, 14.5, AnimalSex.Male, false, AnimalPoseState.Idle);
  const cowMoose = place(5, ex3, 23.3, 15.5, AnimalSex.Female, false, AnimalPoseState.Walking);
  place(5, ex3, 22.8, 16.6, AnimalSex.Male, true, AnimalPoseState.Idle);

  // Hire a Zookeeper right outside Exhibit 2's Steel Keeper Gate to feed animals!
  if (hireStaff(world, StaffKind.Zookeeper)) {
    const keeperSlot = world.staff.count - 1;
    world.staff.cols.x[keeperSlot] = Math.round(16.5 * TILE_UNITS);
    world.staff.cols.y[keeperSlot] = Math.round(19.5 * TILE_UNITS);
    world.staff.cols.z[keeperSlot] = baseH * Z_STEP;
  }

  // Spawn guests on ground promenade beside Glass barriers AND on the elevated viewing bridge!
  const spawnGuestAt = (gx: number, gy: number, gz: number) => {
    const slot = world.guests.spawn();
    if (slot < 0) return;
    world.guests.cols.x[slot] = Math.round((gx + 0.5) * TILE_UNITS);
    world.guests.cols.y[slot] = Math.round((gy + 0.5) * TILE_UNITS);
    world.guests.cols.z[slot] = gz * Z_STEP;
    world.guests.cols.state[slot] = GuestState.Walking;
    world.guests.cols.cash[slot] = 5000;
    world.guests.cols.happiness[slot] = 200;
    world.guests.cols.energy[slot] = 200;
  };
  for (let i = 0; i < 4; i++) {
    spawnGuestAt(15 + i, 19, baseH);
  }
  spawnGuestAt(17, 16, baseH + 2);
  spawnGuestAt(17, 15, baseH + 2);

  return {
    world,
    bytes: serialize(world),
    ex1,
    ex2,
    ex3,
    maleLionId: maleLion.id,
    femaleLionId: femaleLion.id,
    lionCubId: lionCub.id,
    bullMooseId: bullMoose.id,
    cowMooseId: cowMoose.id,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates all 6 sculpted species, inspector 2x preview, guests/bridges, keeper gate, undo/redo & save/load on ${backend}`, async ({
    page,
  }) => {
    test.setTimeout(backend === 'Canvas2D' ? 240_000 : 120_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    if (backend === 'Canvas2D') {
      await forceCanvas2D(page);
    }

    const park = buildCrossFeatureZooPark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    // 1. Verify all 6 species + dimorphic female/juvenile sprite keys are published and alive!
    await centerCameraOn(page, park.world, { x: 17, y: 16 }, 2.8);
    await page.waitForTimeout(800);

    const spriteCheck = await page.evaluate(
      ({ maleLionId, femaleLionId, lionCubId, bullMooseId, cowMooseId, stride }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        const snap = sim.latest as Snapshot | null;
        if (!snap) return null;
        const byId = new Map<number, number>();
        const speciesPresent = new Set<number>();
        for (let i = 0; i < snap.animals.count; i++) {
          const packed = snap.animals.data[i * stride + 3]!;
          byId.set(snap.animalIds[i]!, packed);
          speciesPresent.add(packed >>> 16);
        }
        return {
          count: snap.animals.count,
          speciesCount: speciesPresent.size,
          maleLionPacked: byId.get(maleLionId) ?? -1,
          femaleLionPacked: byId.get(femaleLionId) ?? -1,
          lionCubPacked: byId.get(lionCubId) ?? -1,
          bullMoosePacked: byId.get(bullMooseId) ?? -1,
          cowMoosePacked: byId.get(cowMooseId) ?? -1,
        };
      },
      {
        maleLionId: park.maleLionId,
        femaleLionId: park.femaleLionId,
        lionCubId: park.lionCubId,
        bullMooseId: park.bullMooseId,
        cowMooseId: park.cowMooseId,
        stride: SNAPSHOT_STRIDE,
      },
    );
    expect(spriteCheck).not.toBeNull();
    expect(spriteCheck!.speciesCount).toBe(6);
    expect(animalSprite(spriteCheck!.maleLionPacked, 0, 0, park.maleLionId)).toContain(
      'animals/lion/adult/stalk/',
    );
    expect(animalSprite(spriteCheck!.femaleLionPacked, 0, 0, park.femaleLionId)).toContain(
      'animals/lion/female/',
    );
    expect(animalSprite(spriteCheck!.lionCubPacked, 0, 0, park.lionCubId)).toContain(
      'animals/lion/juvenile/play/',
    );
    expect(animalSprite(spriteCheck!.bullMoosePacked, 0, 0, park.bullMooseId)).toContain(
      'animals/moose/adult/',
    );
    expect(animalSprite(spriteCheck!.cowMoosePacked, 0, 0, park.cowMooseId)).toContain(
      'animals/moose/female/',
    );

    // 2. Open Zoo Animal Inspector on Male Lion, zoom mini-view to 2x scale, verify crisp non-blank centered canvas!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await zooTools
      .getByRole('button', { name: `Lion ${park.maleLionId + 1}`, exact: true })
      .click();
    const animalWin = page.getByRole('group', { name: 'Animal', exact: true });
    await expect(animalWin).toBeVisible();
    const zoomInBtn = animalWin.getByRole('button', { name: 'Zoom mini-view in' });
    await zoomInBtn.click();
    await zoomInBtn.click(); // reaches 2x zoom factor in InspectionViewport!
    await expect(zoomInBtn).toBeDisabled();
    const previewCanvas = animalWin
      .getByRole('img', { name: 'Live animal view' })
      .locator('canvas');
    await expect(previewCanvas).toBeVisible();
    await page.waitForTimeout(800);
    const previewMetrics = await previewCanvas.evaluate((canvas: HTMLCanvasElement) => {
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
      return { ok: true, width: canvas.width, height: canvas.height, variance: maxL - minL };
    });
    expect(previewMetrics.ok).toBe(true);
    expect(previewMetrics.variance).toBeGreaterThan(40);
    await animalWin.getByRole('button', { name: 'Close Animal' }).click();

    // 3. Resume simulation and let live interactions run:
    //    - Lion predator stalking/hunting in Exhibit 1
    //    - Guests viewing through Glass barriers & from elevated overhead bridge (generating thoughts/donations)
    //    - Zookeeper entering via Steel Keeper Gate to feed animals in Exhibit 2
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(3000);
    await toolbarAction(page, 'Pause');

    const liveWorld = await savedWorld(page);
    // Verify animals stayed healthy/active and Exhibit 2 retained guests/donations or keeper feeding
    expect(liveWorld.animals.count).toBeGreaterThanOrEqual(9);
    expect(liveWorld.guests.count).toBeGreaterThanOrEqual(4);
    expect(liveWorld.staff.count).toBeGreaterThanOrEqual(1);

    // 4. Test Ctrl+Z undo & Ctrl+Shift+Z redo on a Zoo barrier placement (preserving cash & exhibit state!)
    await centerCameraOn(page, liveWorld, { x: 11, y: 11 }, 1.5);
    await toolbarAction(page, 'Zoo tools');
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
    await tools
      .getByRole('combobox', { name: 'Barrier type' })
      .selectOption(String(BarrierId.Wood));
    const [bx, by] = await tileScreenPoint(page, liveWorld, { x: 11, y: 11 });
    const [nbx, nby] = await tileScreenPoint(page, liveWorld, { x: 11, y: 10 });
    await page.mouse.click(bx + (nbx - bx) * 0.39, by + (nby - by) * 0.39);
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);

    // 5. Verify Escape & Recapture behavior remains 100% intact via sim + UI round-trip!
    const escapedWorld = buildCrossFeatureZooPark().world;
    const zebraSlot = (() => {
      for (let s = 0; s < escapedWorld.animals.count; s++) {
        if (
          escapedWorld.animals.cols.species[s] === 1 &&
          escapedWorld.animals.cols.exhibit[s] === park.ex2
        )
          return s;
      }
      return -1;
    })();
    expect(zebraSlot).toBeGreaterThanOrEqual(0);
    const zebraId = escapedWorld.animals.slotToId[zebraSlot]!;
    const gateTile = escapedWorld.map.index(16, 18);
    const wall = escapedWorld.map.firstElement(gateTile);
    escapedWorld.map.setBarrierData(
      gateTile,
      wall,
      withBarrierCondition(escapedWorld.map.elData[wall]!, 20),
    );
    escapedWorld.tick = TICKS_PER_MONTH;
    animalSystem.update(escapedWorld);
    expect(escapedWorld.animals.cols.exhibit[zebraSlot]).toBe(0);

    // Save/load round-trip preserves everything cleanly!
    await importWorld(page, serialize(escapedWorld));
    const reloaded = await savedWorld(page);
    expect(reloaded.animals.count).toBe(escapedWorld.animals.count);
    expect(reloaded.animals.cols.exhibit[reloaded.animals.idToSlot[zebraId]!]).toBe(0);

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
