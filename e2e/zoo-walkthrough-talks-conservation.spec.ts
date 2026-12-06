import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, savedWorld, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { deserialize, SAVE_VERSION, serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { GuestThought, spawnGuest } from '../src/sim/guests/guest-store';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath } from '../src/sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import { LandMaterial } from '../src/sim/map/styles';
import { StaffKind, spawnStaff } from '../src/sim/staff/staff-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { TalkPhase } from '../src/sim/zoo/keeper-talks';
import type { TileMap } from '../src/sim/map/tile-map';

const PROOF_DIR = process.env.PROOF_DIR
  ? process.env.PROOF_DIR
  : join(process.cwd(), '.local', 'proof-zoo-expansion');

function paintRegion(map: TileMap, x0: number, y0: number, x1: number, y1: number, mat: number) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = map.index(x, y);
      map.terrain[tile] = mat;
      map.refreshTileSurface(tile);
    }
  }
}

function buildShowcaseWorld() {
  const world = flatWorld(32, 32, 48);
  const sim = new Simulation(world);
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 900_000;
  refreshExhibits(world, true);

  // Paint savanna terrain inside exhibit (12..19, 10..17) for lush visual contrast.
  paintRegion(world.map, 12, 10, 19, 17, LandMaterial.SavannaGrass);

  // Park entrance & bustling walkway running right up to AND through the Walk-Through Gate!
  layPath(world, [
    [6, 13],
    [7, 13],
    [8, 13],
    [9, 13],
    [10, 13],
    [11, 13],
    [11, 12],
    [11, 14],
    [11, 15],
    [11, 16],
    // Interior Walk-Through path loop!
    [12, 13],
    [13, 13],
    [14, 13],
    [15, 13],
    [15, 14],
    [14, 14],
    [13, 14],
    [12, 14],
  ]);
  setParkEntrance(world, 6, 13);
  world.park.spawns = [{ x: 6, y: 13 }];

  // Enclose 8x8 Walk-Through Exhibit (12..19, 10..17) with Glass walls & Walk-Through Gate at (12,13) edge 2.
  const place = (x: number, y: number, edge: number, barrierId: BarrierId) => {
    sim.enqueue({ type: 'zoo', action: { type: 'placeBarrier', x, y, edge, barrierId } });
  };
  for (let x = 12; x <= 19; x++) {
    place(x, 10, 3, BarrierId.Glass);
    place(x, 17, 1, BarrierId.Glass);
  }
  for (let y = 10; y <= 17; y++) {
    place(12, y, 2, y === 13 ? BarrierId.WalkThroughGate : BarrierId.Glass);
    place(19, y, 0, BarrierId.Glass);
  }
  sim.applyPendingCommands();

  const exhibitId = world.exhibits.exhibitOf(world.map.index(16, 12));
  if (exhibitId <= 0) throw new Error('Expected closed Walk-Through Exhibit');

  // Habitat props inside exhibit.
  placeScenery(world.map, 17, 11, SceneryItem.SavannaAcacia, 0);
  placeScenery(world.map, 18, 15, SceneryItem.ShadeCanopy, 0);
  placeScenery(world.map, 16, 15, SceneryItem.ExhibitFeeder, 0);
  placeScenery(world.map, 16, 12, SceneryItem.PlayBall, 0);

  // Viewing Gallery Pavilion over perimeter path (11,12), Donation Box (10,12), Info Sign (10,14),
  // and Keeper Talk Podium directly on footpath (11,15)!
  placeScenery(world.map, 11, 12, SceneryItem.ViewingGalleryShelter, 0);
  placeScenery(world.map, 10, 12, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 10, 14, SceneryItem.ExhibitInfoSign, 0);
  placeScenery(world.map, 11, 15, SceneryItem.KeeperTalkPodium, 0);

  // Buy 2 Plains Zebras + 1 Giraffe + 1 Common Ostrich inside the Walk-Through Exhibit.
  sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
  sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
  sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 3, exhibitId } });
  sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 10, exhibitId } });
  sim.applyPendingCommands();

  // Hire a Zookeeper and position them on the walkway beside the exhibit.
  spawnStaff(world, StaffKind.Zookeeper);
  world.staff.cols.x[0] = 11 * 256 + 128;
  world.staff.cols.y[0] = 14 * 256 + 128;
  world.staff.cols.z[0] = world.map.heightAt(world.staff.cols.x[0], world.staff.cols.y[0]);

  // Spawn guests along the approach and let them walk through the Walk-Through Gate onto interior paths!
  for (let i = 0; i < 24; i++) spawnGuest(world);
  for (let t = 0; t < 520; t++) sim.step();

  return { world, exhibitId, podiumTile: world.map.index(11, 15) };
}

for (const rendererMode of ['webgl2', 'canvas2d'] as const) {
  test(`validates Walk-Through Exhibits, Keeper Talks, Rehome/Conservation & Save v60 in ${rendererMode}`, async ({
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

    const { world, exhibitId, podiumTile } = buildShowcaseWorld();
    await importWorld(page, serialize(world));
    await toolbarAction(page, 'Pause');

    // Verify Exhibit 1 is Enclosed & Walk-Through!
    await toolbarAction(page, 'Zoo tools');
    const zooTools = page.getByRole('group', { name: 'Zoo tools' });
    await expect(zooTools.getByRole('button', { name: 'Keeper Talk Podium' })).toBeVisible();
    await zooTools.getByRole('button', { name: `Exhibit ${exhibitId}`, exact: true }).click();
    const exhibitWin = page.getByRole('group', { name: `Exhibit ${exhibitId}`, exact: true });
    await expect(exhibitWin.getByText('Walk-Through Exhibit (Guests Welcome)')).toBeVisible();

    // Verify Predator safety guard in Buy Animal window!
    await exhibitWin.getByRole('button', { name: 'Buy animal' }).click();
    const buyWin = page.getByRole('group', { name: 'Buy animal' });
    await buyWin.getByRole('listbox', { name: 'Species' }).selectOption('0'); // Lion
    await expect(buyWin.getByText(/Predator safety:.*Walk-Through Exhibit/)).toBeVisible();
    await expect(buyWin.getByRole('button', { name: 'Buy', exact: true })).toBeDisabled();
    await buyWin.getByRole('button', { name: 'Close Buy animal' }).click();
    await exhibitWin.getByRole('button', { name: `Close Exhibit ${exhibitId}` }).click();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    // --- PROOF 1: >= 2.2x close-up of Walk-Through Exhibit, Walk-Through Gate, Glass Pavilion & guests inside ---
    await centerCameraOn(page, world, { x: 13, y: 13 }, 2.4);
    await toolbarAction(page, 'Resume');
    await page.waitForTimeout(1800);
    await toolbarAction(page, 'Pause');
    await page.screenshot({
      path: join(PROOF_DIR, `01-walkthrough-exhibit-${rendererMode}.png`),
    });

    // Verify guests actually walked through the Walk-Through Gate onto interior paths & got close-encounter thoughts!
    const afterStroll = await savedWorld(page);
    expect(afterStroll.exhibits.isWalkThrough?.(exhibitId)).toBe(true);
    let guestsInside = 0;
    let closeEncounterThoughts = 0;
    for (let i = 0; i < afterStroll.guests.count; i++) {
      const tx = Math.floor(afterStroll.guests.cols.x[i]! / 256);
      const ty = Math.floor(afterStroll.guests.cols.y[i]! / 256);
      if (tx >= 12 && tx <= 19 && ty >= 10 && ty <= 17) guestsInside++;
      const cols = afterStroll.guests.cols;
      if (
        cols.thought0[i] === GuestThought.WalkThroughCloseEncounter ||
        cols.thought1[i] === GuestThought.WalkThroughCloseEncounter ||
        cols.thought2[i] === GuestThought.WalkThroughCloseEncounter ||
        cols.thought3[i] === GuestThought.WalkThroughCloseEncounter
      ) {
        closeEncounterThoughts++;
      }
    }
    expect(guestsInside).toBeGreaterThan(0);
    expect(closeEncounterThoughts).toBeGreaterThan(0);
    // Verify Bulldozer + Ctrl+Z Undo/Redo on Walk-Through Gate!
    await centerCameraOn(page, afterStroll, { x: 12, y: 13 }, 2.0);
    await toolbarAction(page, 'Clear scenery');
    const [gx, gy] = await tileScreenPoint(page, afterStroll, { x: 12, y: 13 });
    await page.mouse.click(gx, gy);
    await page.waitForTimeout(500);
    const afterBulldoze = await savedWorld(page);
    expect(afterBulldoze.exhibits.exhibitOf(afterBulldoze.map.index(16, 12))).toBe(0);

    // Undo restores Walk-Through Gate & re-encloses exhibit!
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(600);
    const afterUndo = await savedWorld(page);
    expect(afterUndo.exhibits.exhibitOf(afterUndo.map.index(16, 12))).toBe(exhibitId);
    expect(afterUndo.exhibits.isWalkThrough?.(exhibitId)).toBe(true);

    // Redo then Undo back to enclosed.
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(600);

    // --- PROOF 2: Keeper Talk Podium inspector, Start Talk Now, live crowd & Zookeeper ---
    await centerCameraOn(page, afterUndo, { x: 11, y: 15 }, 2.4);
    await toolbarAction(page, 'Zoo tools');
    // Open podium from Keeper Talks section inside Zoo tools by its exact tile ID.
    const podiumBtn = zooTools.locator(`button[data-id="${podiumTile}"]`);
    await expect(podiumBtn).toBeVisible();
    await podiumBtn.click();
    const talkWin = page.getByRole('group', { name: 'Keeper Talk Podium' });
    await expect(talkWin).toBeVisible();
    await zooTools.getByRole('button', { name: 'Close Zoo tools' }).click();

    await talkWin.getByRole('combobox', { name: 'Schedule interval' }).selectOption('3');
    await talkWin.getByRole('button', { name: 'Start Talk Now' }).click();
    await toolbarAction(page, 'Resume');
    await expect(talkWin.getByText(/Live Keeper Talk|Gathering crowd/)).toBeVisible();
    await expect(page.locator('.keeper-talk-pill')).toBeVisible();
    await page.waitForTimeout(2400);
    await page.screenshot({
      path: join(PROOF_DIR, `02-keeper-talk-live-${rendererMode}.png`),
    });

    // Wait for talk to finish (use 4x speed to complete quickly).
    await page.evaluate(() => {
      (window as unknown as { __sim: { setSpeed(s: number): void } }).__sim.setSpeed(4);
    });
    await expect
      .poll(
        () =>
          page.evaluate((tile) => {
            const latest = (
              window as unknown as {
                __sim: {
                  latest: { zoo?: { talks?: { tile: number; talksCompleted: number }[] } } | null;
                };
              }
            ).__sim.latest;
            return latest?.zoo?.talks?.find((t) => t.tile === tile)?.talksCompleted ?? 0;
          }, podiumTile),
        { timeout: 30_000, intervals: [500] },
      )
      .toBeGreaterThanOrEqual(1);
    await toolbarAction(page, 'Pause');
    const postTalkWorld = await savedWorld(page);
    const postPodium = postTalkWorld.keeperTalks.podiums.get(podiumTile)!;
    expect(postPodium.intervalMonths).toBe(3);
    expect(postPodium.totalAttendance).toBeGreaterThan(0);
    expect(postPodium.totalDonations).toBeGreaterThan(0);
    expect(postPodium.phase).toBe(TalkPhase.Idle);

    // --- PROOF 3: Animal Inspector (Rehome + Release to Wild) & Zoo Overview Conservation counter ---
    await centerCameraOn(page, postTalkWorld, { x: 15, y: 13 }, 2.3);
    await toolbarAction(page, 'Zoo tools');
    const firstAnimalId = postTalkWorld.animals.slotToId[0]!;
    const secondAnimalId = postTalkWorld.animals.slotToId[1]!;
    await zooTools.locator(`button[data-id="${firstAnimalId}"]`).last().click();
    const animalWin = page.getByRole('group', { name: 'Animal' });
    await expect(animalWin.getByRole('button', { name: /^Release to Wild/ })).toBeEnabled();
    await expect(animalWin.getByRole('button', { name: /^Rehome/ })).toBeEnabled();

    // Click Release to Wild -> verify animal leaves, Conservation Grant awarded, news posted, counter = 1!
    const cashBeforeRelease = postTalkWorld.economy.cash;
    await animalWin.getByRole('button', { name: /^Release to Wild/ }).click();
    await expect(animalWin.getByText('Animal unavailable')).toBeVisible();
    await expect(zooTools.getByText('Animals Released to Wild')).toBeVisible();
    const afterRelease = await savedWorld(page);
    expect(afterRelease.conservation.releasedCount).toBe(1);
    expect(afterRelease.economy.cash).toBeGreaterThan(cashBeforeRelease);
    expect(afterRelease.economy.parkNews.some((n) => n.text.includes('Conservation Grant'))).toBe(
      true,
    );

    // Open second animal alongside Zoo Overview (which now shows Released: 1 + Conservation Grant!) for Proof 3.
    await toolbarAction(page, 'Zoo tools');
    await zooTools.locator(`button[data-id="${secondAnimalId}"]`).last().click();
    const animalWin2 = page.getByRole('group', { name: 'Animal' });
    await expect(animalWin2.getByRole('button', { name: /^Release to Wild/ })).toBeEnabled();
    await expect(animalWin2.getByRole('button', { name: /^Rehome/ })).toBeEnabled();
    await page.screenshot({
      path: join(PROOF_DIR, `03-conservation-rehome-${rendererMode}.png`),
    });

    // Test Rehome on second animal!
    const cashBeforeRehome = afterRelease.economy.cash;
    await animalWin2.getByRole('button', { name: /^Rehome/ }).click();
    await expect(animalWin2.getByText('Animal unavailable')).toBeVisible();
    const afterRehome = await savedWorld(page);
    expect(afterRehome.economy.cash).toBeGreaterThan(cashBeforeRehome);
    expect(afterRehome.animals.count).toBe(afterRelease.animals.count - 1);

    // --- PROOF 4: Save v60 Round-Trip & Legacy v59 Load ---
    const v60Bytes = serialize(afterRehome);
    const v60Check = deserialize(v60Bytes);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(60);
    expect(v60Check.conservation.releasedCount).toBe(1);
    await importWorld(page, v60Bytes);
    const reloaded = await savedWorld(page);
    expect(reloaded.exhibits.isWalkThrough?.(exhibitId)).toBe(true);
    expect(reloaded.keeperTalks.podiums.get(podiumTile)?.intervalMonths).toBe(3);
    expect(reloaded.keeperTalks.podiums.get(podiumTile)?.talksCompleted).toBeGreaterThanOrEqual(1);
    expect(reloaded.conservation.releasedCount).toBe(1);

    // Load a synthetic v59 save cleanly!
    const dv = new DataView(v60Bytes.buffer, v60Bytes.byteOffset, v60Bytes.byteLength);
    const headerLen = dv.getUint32(4, true);
    const header = JSON.parse(new TextDecoder().decode(v60Bytes.subarray(8, 8 + headerLen)));
    header.version = 59;
    delete header.zoo.talks;
    delete header.zoo.conservation;
    const v59HeaderBytes = new TextEncoder().encode(JSON.stringify(header));
    const body = v60Bytes.subarray(8 + headerLen);
    const v59Bytes = new Uint8Array(8 + v59HeaderBytes.length + body.length);
    const v59Dv = new DataView(v59Bytes.buffer);
    v59Dv.setUint32(0, dv.getUint32(0, true), true);
    v59Dv.setUint32(4, v59HeaderBytes.length, true);
    v59Bytes.set(v59HeaderBytes, 8);
    v59Bytes.set(body, 8 + v59HeaderBytes.length);
    await importWorld(page, v59Bytes);
    const loadedV59 = await savedWorld(page);
    expect(loadedV59.conservation.releasedCount).toBe(0);

    expect(errors).toEqual([]);
  });
}
