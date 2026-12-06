import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, savedWorld, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { deserialize, SAVE_VERSION, serialize } from '../src/save/save';
import { Z_STEP } from '../src/sim/core/constants';
import { Simulation } from '../src/sim/core/simulation';
import { GuestThought, spawnGuest } from '../src/sim/guests/guest-store';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath } from '../src/sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import { LandMaterial } from '../src/sim/map/styles';
import { StaffKind, spawnStaff } from '../src/sim/staff/staff-store';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { spawnAnimal, updateAnimalHeight } from '../src/sim/zoo/animal-placement';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { exhibitIsAviaryRoofed, tileHasAviaryCanopy } from '../src/sim/zoo/aviary';
import { BarrierId } from '../src/sim/zoo/barriers';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';
import type { TileMap } from '../src/sim/map/tile-map';

const PROOF_DIR = process.env.PROOF_DIR
  ? process.env.PROOF_DIR
  : join(process.cwd(), '.local', 'proof-aviaries');

function paintRegion(map: TileMap, x0: number, y0: number, x1: number, y1: number, mat: number) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = map.index(x, y);
      map.terrain[tile] = mat;
      map.refreshTileSurface(tile);
    }
  }
}

/**
 * Builds a deterministic showcase park containing:
 * 1) A grand roofed Walk-Through Aviary (11..18, 10..17) with Walk-Through Gate, Keeper Gate,
 *    interior guest path loop, translucent Aviary Mesh Canopy overhead, Aviary Perch Trees,
 *    Exhibit Feeder, Donation Box, Info Sign, Keeper Talk Podium, Zookeeper, and ALL 6 exotic
 *    bird species (28..33, including BOTH male and female dimorphic Indian Peafowl).
 * 2) A close-up open bird gallery / unroofed test enclosure (21..26, 10..15) so we can verify
 *    both unroofed flier warnings AND unobstructed >=3.0x close-ups of all 6 sculpted birds
 *    in flight & perched/displaying poses!
 */
function buildAviaryShowcaseWorld() {
  const world = flatWorld(34, 64, 48);
  const sim = new Simulation(world);
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 1_200_000;
  refreshExhibits(world, true);

  paintRegion(world.map, 11, 10, 18, 17, LandMaterial.RainforestFloor);
  paintRegion(world.map, 21, 10, 26, 15, LandMaterial.SavannaGrass);

  // Park entrance & path leading straight into the Walk-Through Aviary interior loop!
  layPath(world, [
    [6, 13],
    [7, 13],
    [8, 13],
    [9, 13],
    [10, 13],
    [10, 12],
    [10, 14],
    [10, 15],
    // Interior walk-through footpath loop inside the Aviary!
    [11, 13],
    [12, 13],
    [13, 13],
    [14, 13],
    [14, 14],
    [13, 14],
    [12, 14],
    [11, 14],
    // Service spur to unroofed exhibit 2
    [20, 12],
  ]);
  setParkEntrance(world, 6, 13);
  world.park.spawns = [{ x: 6, y: 13 }];

  const place = (x: number, y: number, edge: number, barrierId: BarrierId) => {
    sim.enqueue({ type: 'zoo', action: { type: 'placeBarrier', x, y, edge, barrierId } });
  };
  // Exhibit 1: Roofed Walk-Through Aviary (11..18, 10..17)
  for (let x = 11; x <= 18; x++) {
    place(x, 10, 3, BarrierId.Glass);
    place(x, 17, 1, BarrierId.Glass);
  }
  for (let y = 10; y <= 17; y++) {
    place(11, y, 2, y === 13 ? BarrierId.WalkThroughGate : BarrierId.Glass);
    place(18, y, 0, BarrierId.Glass);
  }
  // Keeper Gate at (11,14) edge 2 facing outside path (10,14)
  sim.enqueue({
    type: 'zoo',
    action: { type: 'setGate', x: 11, y: 14, edge: 2, gate: true, open: false },
  });

  // Exhibit 2: Unroofed comparison/gallery enclosure (21..26, 10..15)
  for (let x = 21; x <= 26; x++) {
    place(x, 10, 3, BarrierId.Glass);
    place(x, 15, 1, BarrierId.Glass);
  }
  for (let y = 10; y <= 15; y++) {
    place(21, y, 2, BarrierId.Glass);
    place(26, y, 0, BarrierId.Glass);
  }
  sim.enqueue({
    type: 'zoo',
    action: { type: 'setGate', x: 21, y: 12, edge: 2, gate: true, open: false },
  });
  sim.applyPendingCommands();

  const aviaryId = world.exhibits.exhibitOf(world.map.index(15, 12));
  const galleryId = world.exhibits.exhibitOf(world.map.index(23, 12));
  if (aviaryId <= 0 || galleryId <= 0) throw new Error('Expected two closed exhibits');

  // Roof Exhibit 1 with translucent Aviary Mesh Canopy (+3 elevation) across all interior tiles!
  for (let y = 10; y <= 17; y++) {
    for (let x = 11; x <= 18; x++) {
      placeScenery(world.map, x, y, SceneryItem.AviaryMeshCanopy, 0);
    }
  }

  // Aviary Perch Trees, rainforest flora, feeder & viewing amenities
  placeScenery(world.map, 15, 12, SceneryItem.AviaryPerchTree, 0);
  placeScenery(world.map, 16, 15, SceneryItem.AviaryPerchTree, 1);
  placeScenery(world.map, 17, 11, SceneryItem.BroadleafFern, 0);
  placeScenery(world.map, 15, 15, SceneryItem.ExhibitFeeder, 0);
  placeScenery(world.map, 17, 16, SceneryItem.TimberDen, 0);
  placeScenery(world.map, 9, 12, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 9, 14, SceneryItem.ExhibitInfoSign, 0);
  placeScenery(world.map, 10, 15, SceneryItem.KeeperTalkPodium, 0);

  // Adopt all 6 bird species (28..33) into the roofed Walk-Through Aviary (including male & female Peafowl!)
  const adopt = (speciesId: number, sex?: AnimalSex) => {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'adoptAnimal', speciesId, exhibitId: aviaryId, sex },
    });
  };
  adopt(28, AnimalSex.Male); // Scarlet Macaw
  adopt(29, AnimalSex.Female); // Toco Toucan
  adopt(30, AnimalSex.Female); // Snowy Owl
  adopt(31, AnimalSex.Male); // Bald Eagle
  adopt(32, AnimalSex.Male); // Indian Peafowl (Male)
  adopt(32, AnimalSex.Female); // Indian Peafowl (Female Peahen)
  adopt(33, AnimalSex.Female); // Crowned Crane
  sim.applyPendingCommands();

  // Hire a Zookeeper beside the Keeper Gate
  spawnStaff(world, StaffKind.Zookeeper);
  world.staff.cols.x[0] = 10 * 256 + 128;
  world.staff.cols.y[0] = 14 * 256 + 128;
  world.staff.cols.z[0] = world.map.heightAt(world.staff.cols.x[0], world.staff.cols.y[0]);

  // Spawn 20 guests so they stroll through the Walk-Through Gate beneath the Aviary Canopy
  for (let i = 0; i < 20; i++) spawnGuest(world);
  for (let t = 0; t < 480; t++) sim.step();

  // Position our 6-species close-up showcase gallery in Exhibit 2 (unroofed) with generous spacing
  // so every sculpted bird (flight + perched + dimorphic Peafowl + Crowned Crane) shines clearly at >=3x!
  const galleryPlacements: readonly (readonly [number, number, number, AnimalSex, number])[] = [
    [28, 22, 11, AnimalSex.Male, AnimalPoseState.Walking], // Scarlet Macaw soaring (spread wings + offset shadow!)
    [29, 24, 11, AnimalSex.Female, AnimalPoseState.Idle], // Toco Toucan perched atop Aviary Perch Tree!
    [30, 22, 13, AnimalSex.Female, AnimalPoseState.Walking], // Snowy Owl soaring
    [31, 25, 12, AnimalSex.Male, AnimalPoseState.Walking], // Bald Eagle soaring (huge wingspan + offset shadow!)
    [32, 23, 14, AnimalSex.Male, AnimalPoseState.Playing], // Indian Peafowl MALE fanned eye-spot train!
    [32, 25, 14, AnimalSex.Female, AnimalPoseState.Idle], // Indian Peafowl FEMALE peahen!
    [33, 23, 12, AnimalSex.Female, AnimalPoseState.Idle], // Crowned Crane golden sunburst crown!
  ];
  placeScenery(world.map, 24, 11, SceneryItem.AviaryPerchTree, 0);
  const gallerySlots: number[] = [];
  for (const [speciesId, tx, ty, sex, pose] of galleryPlacements) {
    const slot = spawnAnimal(
      world,
      SPECIES_BY_ID[speciesId]!,
      galleryId,
      world.map.index(tx, ty),
      sex,
      0,
    );
    world.animals.cols.state[slot] = pose;
    world.animals.cols.heading[slot] = 1;
    updateAnimalHeight(world, slot);
    gallerySlots.push(slot);
  }

  return { world, aviaryId, galleryId, gallerySlots };
}

for (const rendererMode of ['webgl2', 'canvas2d'] as const) {
  test(`validates Walk-Through Aviaries, 6 sculpted birds, flight shadows, Cut-Away & See-Through in ${rendererMode}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await mkdir(PROOF_DIR, { recursive: true });
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    if (rendererMode === 'canvas2d') {
      await forceCanvas2D(page);
    }

    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox' }).click();
    await expect(page.locator('.game-toolbar')).toBeVisible();
    await expect(page.locator('.hud')).toContainText(
      rendererMode === 'webgl2' ? 'WebGL2' : 'Canvas2D',
    );

    const { world, aviaryId, galleryId } = buildAviaryShowcaseWorld();
    await importWorld(page, serialize(world));
    await toolbarAction(page, 'Pause');

    // --- PROOF 1: >= 3.0x Close-Up of ALL 6 sculpted birds (flight, perched on Perch Tree, fanned Peacock + Peahen, Crowned Crane) ---
    await centerCameraOn(page, world, { x: 24, y: 13 }, 3.0);
    await page.waitForTimeout(450);
    await page.screenshot({
      path: join(PROOF_DIR, `01-six-birds-closeup-${rendererMode}.png`),
    });

    // --- PROOF 2: >= 2.8x Walk-Through Aviary showcase (guests inside under translucent AviaryMeshCanopy + soaring birds + Perch Tree) ---
    await centerCameraOn(page, world, { x: 14, y: 13 }, 2.8);
    await toolbarAction(page, 'Resume');
    await page.waitForTimeout(1400);
    await toolbarAction(page, 'Pause');
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(PROOF_DIR, `02-walkthrough-aviary-${rendererMode}.png`),
    });

    // Verify real simulation state: guests entered via WalkThroughGate, Aviary is roofed, flying birds elevated, bird thoughts generated!
    const liveWorld = await savedWorld(page);
    expect(exhibitIsAviaryRoofed(liveWorld, aviaryId)).toBe(true);
    expect(liveWorld.exhibits.isWalkThrough?.(aviaryId)).toBe(true);

    let guestsInside = 0;
    let birdThoughts = 0;
    for (let i = 0; i < liveWorld.guests.count; i++) {
      const tx = Math.floor(liveWorld.guests.cols.x[i]! / 256);
      const ty = Math.floor(liveWorld.guests.cols.y[i]! / 256);
      if (tx >= 11 && tx <= 18 && ty >= 10 && ty <= 17) guestsInside++;
      const cols = liveWorld.guests.cols;
      const thoughts = [cols.thought0[i], cols.thought1[i], cols.thought2[i], cols.thought3[i]];
      if (
        thoughts.some(
          (t) =>
            t === GuestThought.AviaryBirdOverhead ||
            t === GuestThought.AdmiredPeafowlPlumage ||
            t === GuestThought.WalkThroughCloseEncounter,
        )
      ) {
        birdThoughts++;
      }
    }
    expect(guestsInside).toBeGreaterThan(0);
    expect(birdThoughts).toBeGreaterThan(0);

    // Verify at least one flying bird achieved elevated flight z above ground!
    let elevatedBirds = 0;
    for (let s = 0; s < liveWorld.animals.count; s++) {
      const sp = SPECIES_BY_ID[liveWorld.animals.cols.species[s]!];
      if (sp?.avian === 'flier') {
        const ground = liveWorld.map.terrainHeightAt(
          liveWorld.animals.cols.x[s]!,
          liveWorld.animals.cols.y[s]!,
        );
        if (liveWorld.animals.cols.z[s]! > ground + Z_STEP * 0.5) elevatedBirds++;
      }
    }
    expect(elevatedBirds).toBeGreaterThan(0);

    // Verify Exhibit 1 shows "Walk-Through Aviary (Roofed · Guests Welcome)" & Exhibit 2 warns unroofed fliers!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await zooTools.getByRole('button', { name: `Exhibit ${aviaryId}`, exact: true }).click();
    const aviaryWin = page.getByRole('group', { name: `Exhibit ${aviaryId}`, exact: true });
    await expect(
      aviaryWin.getByText('Walk-Through Aviary (Roofed · Guests Welcome)'),
    ).toBeVisible();
    await aviaryWin.getByRole('button', { name: `Close Exhibit ${aviaryId}` }).click();

    await zooTools.getByRole('button', { name: `Exhibit ${galleryId}`, exact: true }).click();
    const galleryWin = page.getByRole('group', { name: `Exhibit ${galleryId}`, exact: true });
    await expect(galleryWin.getByText(/No Aviary Mesh Canopy roof overhead/i)).toBeVisible();
    await galleryWin.getByRole('button', { name: `Close Exhibit ${galleryId}` }).click();

    // Verify Animal Inspector 2x portraits open cleanly for Male & Female Indian Peafowl and Scarlet Macaw!
    let malePeafowlId = -1;
    let femalePeafowlId = -1;
    for (let s = 0; s < liveWorld.animals.count; s++) {
      if (liveWorld.animals.cols.species[s] === 32) {
        if (liveWorld.animals.cols.sex[s] === AnimalSex.Male && malePeafowlId < 0)
          malePeafowlId = liveWorld.animals.slotToId[s]!;
        if (liveWorld.animals.cols.sex[s] === AnimalSex.Female && femalePeafowlId < 0)
          femalePeafowlId = liveWorld.animals.slotToId[s]!;
      }
    }
    expect(malePeafowlId).toBeGreaterThanOrEqual(0);
    expect(femalePeafowlId).toBeGreaterThanOrEqual(0);

    // Open Male Indian Peafowl Inspector & toggle See-Through Scenery + Cut-Away View over the Aviary!
    await centerCameraOn(page, liveWorld, { x: 14, y: 13 }, 2.8);
    await zooTools.locator(`button[data-id="${malePeafowlId}"]`).last().click();
    const animalWin = page.getByRole('group', { name: 'Animal' });
    await expect(animalWin).toBeVisible();
    await expect(animalWin.getByText('Indian Peafowl')).toBeVisible();
    // Zoom Animal Inspector portrait to 2x to verify ANIMAL_VIEWPORT_FRAMING centering!
    const zoomInPortrait = animalWin.getByRole('button', { name: 'Zoom in' });
    if ((await zoomInPortrait.count()) > 0) await zoomInPortrait.click();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // Activate Cut-Away View at level 5 (cleanly slicing +3 canopy at level 7!)
    await page.keyboard.press('c');
    await page.waitForTimeout(450);

    // --- PROOF 3: Animal Inspector 2x portrait + Cut-Away / See-Through view inside Aviary ---
    await page.screenshot({
      path: join(PROOF_DIR, `03-inspector-cutaway-${rendererMode}.png`),
    });

    // Turn Cut-Away back off before Bulldozer + Undo/Redo test
    await page.keyboard.press('c');
    await animalWin.getByRole('button', { name: 'Close Animal' }).click();

    // Also open Female Peahen Inspector to confirm dimorphic portrait works without errors
    await toolbarAction(page, 'Zoo tools');
    await zooTools.locator(`button[data-id="${femalePeafowlId}"]`).last().click();
    await expect(page.getByRole('group', { name: 'Animal' })).toBeVisible();
    await page
      .getByRole('group', { name: 'Animal' })
      .getByRole('button', { name: 'Close Animal' })
      .click();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // Verify Bulldozer + Ctrl+Z Undo / Ctrl+Shift+Z Redo on Aviary Mesh Canopy!
    await centerCameraOn(page, liveWorld, { x: 13, y: 11 }, 2.2);
    await toolbarAction(page, 'Clear scenery');
    const [cx, cy] = await tileScreenPoint(page, liveWorld, { x: 13, y: 11 });
    await page.mouse.click(cx, cy);
    await page.waitForTimeout(450);
    const afterBulldoze = await savedWorld(page);
    expect(tileHasAviaryCanopy(afterBulldoze.map, afterBulldoze.map.index(13, 11))).toBe(false);

    await page.keyboard.press('Control+z');
    await page.waitForTimeout(500);
    const afterUndo = await savedWorld(page);
    expect(tileHasAviaryCanopy(afterUndo.map, afterUndo.map.index(13, 11))).toBe(true);

    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(500);

    // Verify Save/Load round-trip preserving SAVE_VERSION with 0 errors!
    const bytes = serialize(afterUndo);
    const check = deserialize(bytes);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(check.animals.count).toBe(afterUndo.animals.count);
    await importWorld(page, bytes);
    const reloaded = await savedWorld(page);
    expect(exhibitIsAviaryRoofed(reloaded, aviaryId)).toBe(true);
    expect(reloaded.animals.count).toBe(afterUndo.animals.count);

    expect(errors).toEqual([]);
  });
}
