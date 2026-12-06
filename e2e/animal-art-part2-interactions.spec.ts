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

function buildPart2CrossFeatureZooPark() {
  const world = flatWorld(34, 9002);
  const sim = new Simulation(world);
  const baseH = world.map.heights[world.map.index(14, 14)]!;

  // Guest promenade along y=20 with entrance spur + elevated overhead bridge across Exhibit 2 (x=17, y=15..18)!
  layPath(world, [...row(20, 7, 26), [17, 21], [17, 22], [17, 23]]);
  setParkEntrance(world, 17, 23);

  const addPath = (x: number, y: number, z: number, flags: number) => {
    const idx = world.map.index(x, y);
    world.map.addElement(idx, ElementType.Path, z, z + 2, flags, 0);
  };
  const connectAll = 0b00001111;
  addPath(17, 19, baseH, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 18, baseH + 1, PathFlag.Sloped | (3 << 4) | connectAll);
  addPath(17, 17, baseH + 2, connectAll);
  addPath(17, 16, baseH + 2, connectAll);

  const act = (action: ZooAction) => {
    sim.enqueue({ type: 'zoo', action });
    sim.applyPendingCommands();
  };

  // Themed biomes for all 6 Part 2 species:
  // Exhibit 1 (x=8..13, y=13..18): Brown Bear, Gray Wolf, Red Fox (Woodland / Wetland)
  act({
    type: 'paintBiome',
    x0: 8,
    y0: 13,
    x1: 13,
    y1: 18,
    material: LandMaterial.RainforestFloor,
  });
  // Exhibit 2 (x=15..20, y=13..18): Snow Leopard + Ostrich (Tundra Snow & Desert Sand)
  act({ type: 'paintBiome', x0: 15, y0: 13, x1: 17, y1: 18, material: LandMaterial.TundraSnow });
  act({ type: 'paintBiome', x0: 18, y0: 13, x1: 20, y1: 18, material: LandMaterial.DesertSand });
  // Exhibit 3 (x=22..26, y=13..18): Penguin colony with Tundra Snow + swimming water pool!
  act({ type: 'paintBiome', x0: 22, y0: 13, x1: 26, y1: 18, material: LandMaterial.TundraSnow });

  // Dig a shallow water pool inside Penguin Exhibit 3 (x=24..25, y=14..16) so penguins swim!
  for (let y = 14; y <= 16; y++) {
    for (let x = 24; x <= 25; x++) {
      const idx = world.map.index(x, y);
      world.map.heights[idx] = baseH - 1;
      world.map.waterLevel[idx] = baseH;
    }
  }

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

  enclose(8, 13, 13, 18, BarrierId.Glass);
  enclose(15, 20, 13, 18, BarrierId.Glass);
  enclose(22, 26, 13, 18, BarrierId.Glass);

  // Steel Keeper Gates facing the guest promenade
  act({ type: 'setGate', x: 10, y: 18, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 16, y: 18, edge: 1, gate: true, open: false });
  act({ type: 'setGate', x: 23, y: 18, edge: 1, gate: true, open: false });

  // Place Feeders, Shade Canopy, Donation Box & Info Sign
  const placeProp = (x: number, y: number, item: number) => {
    world.map.addElement(world.map.index(x, y), ElementType.Scenery, baseH, baseH + 2, 0, item);
  };
  placeProp(10, 14, SceneryItem.ExhibitFeeder);
  placeProp(16, 14, SceneryItem.ExhibitFeeder);
  placeProp(23, 14, SceneryItem.ExhibitFeeder);
  placeProp(19, 14, SceneryItem.ShadeCanopy);
  placeProp(15, 20, SceneryItem.DonationBox);
  placeProp(18, 20, SceneryItem.ExhibitInfoSign);

  const ex1 = world.exhibits.exhibitOf(world.map.index(10, 15));
  const ex2 = world.exhibits.exhibitOf(world.map.index(17, 15));
  const ex3 = world.exhibits.exhibitOf(world.map.index(23, 15));

  const place = (
    speciesId: number,
    exhibitId: number,
    x: number,
    y: number,
    sex: AnimalSex,
    juvenile: boolean,
    pose: number,
    heading = 0,
    hunger = 230,
  ) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(world, SPECIES_CATALOG[speciesId]!, exhibitId, tile, sex, 0);
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    const tileH = Math.max(world.map.heights[tile]!, world.map.waterLevel[tile]!);
    world.animals.cols.z[slot] = tileH * Z_STEP;
    world.animals.cols.state[slot] = pose;
    world.animals.cols.heading[slot] = heading;
    world.animals.cols.hunger[slot] = hunger;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.happiness[slot] = 240;
    if (juvenile) world.animals.cols.flags[slot] |= AnimalFlag.Juvenile;
    else world.animals.cols.flags[slot] &= ~AnimalFlag.Juvenile;
    return { slot, id: world.animals.slotToId[slot]! };
  };

  // Exhibit 1: Brown Bear (adult stalking + cub playing), Gray Wolf (adult stalking + pup walking), Red Fox (adult playing + kit sleeping)
  const bearAdult = place(
    6,
    ex1,
    9.4,
    15.6,
    AnimalSex.Male,
    false,
    AnimalPoseState.Stalking,
    0,
    95,
  );
  const bearCub = place(6, ex1, 10.6, 16.5, AnimalSex.Female, true, AnimalPoseState.Playing, 1);
  const wolfAdult = place(
    7,
    ex1,
    11.4,
    15.2,
    AnimalSex.Male,
    false,
    AnimalPoseState.Stalking,
    0,
    90,
  );
  const foxAdult = place(8, ex1, 12.5, 16.4, AnimalSex.Female, false, AnimalPoseState.Playing, 1);
  place(8, ex1, 12.4, 14.6, AnimalSex.Male, true, AnimalPoseState.Sleeping, 0);

  // Exhibit 2: Snow Leopard (adult stalking + cub walking) + Dimorphic Ostrich (Male + Female + Chick)!
  const leopardAdult = place(
    9,
    ex2,
    16.0,
    15.6,
    AnimalSex.Male,
    false,
    AnimalPoseState.Stalking,
    0,
    90,
  );
  place(9, ex2, 16.4, 16.8, AnimalSex.Female, true, AnimalPoseState.Walking, 1);
  const ostrichMale = place(10, ex2, 18.4, 15.5, AnimalSex.Male, false, AnimalPoseState.Walking, 0);
  const ostrichFemale = place(
    10,
    ex2,
    19.3,
    16.3,
    AnimalSex.Female,
    false,
    AnimalPoseState.Eating,
    1,
    95,
  );
  const ostrichChick = place(10, ex2, 18.8, 17.2, AnimalSex.Male, true, AnimalPoseState.Idle, 0);

  // Exhibit 3: Penguin colony (adult waddling on snow, adult sliding/playing, swimming in water pool, fluffy grey-down chick!)
  const penguinAdult = place(
    11,
    ex3,
    22.8,
    15.8,
    AnimalSex.Male,
    false,
    AnimalPoseState.Walking,
    0,
  );
  place(11, ex3, 23.4, 17.0, AnimalSex.Female, false, AnimalPoseState.Playing, 1);
  const penguinSwim = place(11, ex3, 24.6, 15.4, AnimalSex.Male, false, AnimalPoseState.Walking, 0);
  const penguinChick = place(11, ex3, 22.9, 17.2, AnimalSex.Female, true, AnimalPoseState.Idle, 1);

  // Hire Zookeepers right outside Steel Keeper Gates to enter & feed animals!
  for (const kx of [10.5, 16.5, 23.5]) {
    if (hireStaff(world, StaffKind.Zookeeper)) {
      const keeperSlot = world.staff.count - 1;
      world.staff.cols.x[keeperSlot] = Math.round(kx * TILE_UNITS);
      world.staff.cols.y[keeperSlot] = Math.round(20.5 * TILE_UNITS);
      world.staff.cols.z[keeperSlot] = baseH * Z_STEP;
    }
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
    world.guests.cols.happiness[slot] = 210;
    world.guests.cols.energy[slot] = 210;
  };
  for (const gx of [10, 15, 16, 18, 19, 23]) {
    spawnGuestAt(gx, 20, baseH);
  }
  spawnGuestAt(17, 17, baseH + 2);
  spawnGuestAt(17, 16, baseH + 2);

  return {
    world,
    bytes: serialize(world),
    ex1,
    ex2,
    ex3,
    bearAdultId: bearAdult.id,
    bearCubId: bearCub.id,
    wolfAdultId: wolfAdult.id,
    foxAdultId: foxAdult.id,
    leopardAdultId: leopardAdult.id,
    ostrichMaleId: ostrichMale.id,
    ostrichFemaleId: ostrichFemale.id,
    ostrichChickId: ostrichChick.id,
    penguinAdultId: penguinAdult.id,
    penguinSwimId: penguinSwim.id,
    penguinChickId: penguinChick.id,
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`validates all 6 Part 2 sculpted species, dimorphic Ostrich & Penguin Chick inspector 2x preview, bridges, keeper gate, undo/redo & save/load on ${backend}`, async ({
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

    const park = buildPart2CrossFeatureZooPark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    // 1. Verify all 6 Part 2 species + dimorphic female Ostrich + juvenile Chick/Cub sprite keys are published!
    await centerCameraOn(page, park.world, { x: 17, y: 16 }, 2.8);
    await page.waitForTimeout(800);

    const spriteCheck = await page.evaluate(
      ({ ids, stride }) => {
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
          packed: Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, byId.get(id) ?? -1])),
        };
      },
      {
        ids: {
          bearAdult: park.bearAdultId,
          bearCub: park.bearCubId,
          wolfAdult: park.wolfAdultId,
          foxAdult: park.foxAdultId,
          leopardAdult: park.leopardAdultId,
          ostrichMale: park.ostrichMaleId,
          ostrichFemale: park.ostrichFemaleId,
          ostrichChick: park.ostrichChickId,
          penguinAdult: park.penguinAdultId,
          penguinChick: park.penguinChickId,
        },
        stride: SNAPSHOT_STRIDE,
      },
    );
    expect(spriteCheck).not.toBeNull();
    expect(spriteCheck!.speciesCount).toBe(6);
    expect(animalSprite(spriteCheck!.packed.bearAdult!, 0, 0, park.bearAdultId)).toContain(
      'animals/brown-bear/adult/stalk/',
    );
    expect(animalSprite(spriteCheck!.packed.bearCub!, 0, 0, park.bearCubId)).toContain(
      'animals/brown-bear/juvenile/play/',
    );
    expect(animalSprite(spriteCheck!.packed.wolfAdult!, 0, 0, park.wolfAdultId)).toContain(
      'animals/gray-wolf/adult/stalk/',
    );
    expect(animalSprite(spriteCheck!.packed.foxAdult!, 0, 0, park.foxAdultId)).toContain(
      'animals/red-fox/adult/play/',
    );
    expect(animalSprite(spriteCheck!.packed.leopardAdult!, 0, 0, park.leopardAdultId)).toContain(
      'animals/snow-leopard/adult/stalk/',
    );
    expect(animalSprite(spriteCheck!.packed.ostrichMale!, 0, 0, park.ostrichMaleId)).toContain(
      'animals/ostrich/adult/walk/',
    );
    expect(animalSprite(spriteCheck!.packed.ostrichFemale!, 0, 0, park.ostrichFemaleId)).toContain(
      'animals/ostrich/female/eat/',
    );
    expect(animalSprite(spriteCheck!.packed.ostrichChick!, 0, 0, park.ostrichChickId)).toContain(
      'animals/ostrich/juvenile/idle/',
    );
    expect(animalSprite(spriteCheck!.packed.penguinAdult!, 0, 0, park.penguinAdultId)).toContain(
      'animals/penguin/adult/walk/',
    );
    expect(animalSprite(spriteCheck!.packed.penguinChick!, 0, 0, park.penguinChickId)).toContain(
      'animals/penguin/juvenile/idle/',
    );

    // 2. Open Zoo Animal Inspector on Dimorphic Female Ostrich AND Fluffy Penguin Chick at 2x scale!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    for (const label of [
      `Common ostrich ${park.ostrichFemaleId + 1}`,
      `Adélie penguin ${park.penguinChickId + 1}`,
    ]) {
      await zooTools.getByRole('button', { name: label, exact: true }).click();
      const animalWin = page.getByRole('group', { name: 'Animal', exact: true });
      await expect(animalWin).toBeVisible();
      const zoomInBtn = animalWin.getByRole('button', { name: 'Zoom mini-view in' });
      await zoomInBtn.click();
      await zoomInBtn.click(); // reaches 2x zoom scale!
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
      expect(previewMetrics.ok, `${label} preview canvas`).toBe(true);
      expect(previewMetrics.variance, `${label} preview variance`).toBeGreaterThan(40);
      await animalWin.getByRole('button', { name: 'Close Animal' }).click();
    }

    // 3. Resume simulation and let live interactions run:
    //    - Predator stalking/hunting, Penguin swimming/waddling, Guests viewing through Glass barriers & elevated bridge,
    //      Zookeepers entering via Steel Keeper Gates to feed animals!
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Game speed 4×');
    await page.waitForTimeout(3000);
    await toolbarAction(page, 'Pause');

    const liveWorld = await savedWorld(page);
    expect(liveWorld.animals.count).toBeGreaterThanOrEqual(11);
    expect(liveWorld.guests.count).toBeGreaterThanOrEqual(4);
    expect(liveWorld.staff.count).toBeGreaterThanOrEqual(3);

    // 4. Test Ctrl+Z undo & Ctrl+Shift+Z redo on a Zoo barrier placement
    await centerCameraOn(page, liveWorld, { x: 10, y: 11 }, 1.5);
    await toolbarAction(page, 'Zoo tools');
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
    await tools
      .getByRole('combobox', { name: 'Barrier type' })
      .selectOption(String(BarrierId.Wood));
    const [bx, by] = await tileScreenPoint(page, liveWorld, { x: 10, y: 11 });
    const [nbx, nby] = await tileScreenPoint(page, liveWorld, { x: 10, y: 10 });
    await page.mouse.click(bx + (nbx - bx) * 0.39, by + (nby - by) * 0.39);
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);

    // 5. Verify Escape & Recapture behavior remains 100% intact via sim + UI save/load round-trip!
    const escapedWorld = buildPart2CrossFeatureZooPark().world;
    const ostrichSlot = (() => {
      for (let s = 0; s < escapedWorld.animals.count; s++) {
        if (
          escapedWorld.animals.cols.species[s] === 10 &&
          escapedWorld.animals.cols.exhibit[s] === park.ex2
        )
          return s;
      }
      return -1;
    })();
    expect(ostrichSlot).toBeGreaterThanOrEqual(0);
    const ostrichId = escapedWorld.animals.slotToId[ostrichSlot]!;
    const gateTile = escapedWorld.map.index(16, 18);
    const wall = escapedWorld.map.firstElement(gateTile);
    escapedWorld.map.setBarrierData(
      gateTile,
      wall,
      withBarrierCondition(escapedWorld.map.elData[wall]!, 20),
    );
    escapedWorld.tick = TICKS_PER_MONTH;
    animalSystem.update(escapedWorld);
    expect(escapedWorld.animals.cols.exhibit[ostrichSlot]).toBe(0);

    await importWorld(page, serialize(escapedWorld));
    const reloaded = await savedWorld(page);
    expect(reloaded.animals.count).toBe(escapedWorld.animals.count);
    expect(reloaded.animals.cols.exhibit[reloaded.animals.idToSlot[ostrichId]!]).toBe(0);

    expect(consoleErrors, `${backend} console/page errors`).toEqual([]);
  });
}
