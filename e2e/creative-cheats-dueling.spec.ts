import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './support/test';
import type { Locator, Page } from './support/test';
import { deserialize, SAVE_VERSION, serialize } from '../src/save/save';
import {
  buildCircuit,
  createCoaster,
  flatOwnedSim,
  queueGuests,
  run,
  SMALL_CIRCUIT,
} from '../src/sim/rides/coaster-fixtures';
import { PieceMode } from '../src/sim/track/track-types';
import { RIDE_CATALOG, RideType } from '../src/sim/rides/ride-types';
import { rideFootprintTiles } from '../src/sim/rides/ride-footprint';
import { BreakdownReason } from '../src/sim/rides/breakdown-reasons';
import { triggerRideBreakdown } from '../src/sim/rides/ride-maintenance';
import { dropLitter, LitterKind } from '../src/sim/guests/litter-store';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from '../src/sim/map/scenery';
import { ElementType } from '../src/sim/map/tile-map';
import {
  centreOnTile,
  forceCanvas2D,
  hudCash,
  importWorld,
  savedWorld,
  startStarterPark,
  toolbarAction,
} from './support/park';

test.use({ serviceWorkers: 'block' });

const PROOF_DIR = process.env.PROOF_DIR || '';

async function saveProof(
  page: Page,
  testInfo: { outputPath: (name: string) => string },
  name: string,
): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(name) });
  if (PROOF_DIR) {
    await mkdir(PROOF_DIR, { recursive: true });
    await page.screenshot({ path: join(PROOF_DIR, name) });
  }
}

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected visible element');
  return box;
}

/**
 * Builds a rich dense park fixture containing:
 * - Two side-by-side mirrored racing/dueling Wooden Coasters (stations 1 tile laterally apart, matching facing)
 * - Scenic walkways, plaza, stalls, flowers, trees, and guests
 * - One broken flat ride + dropped litter/vomit to exercise Fix All / Renew All / Clear Litter
 */
function buildDuelingAndDensePark(): Uint8Array {
  const sim = flatOwnedSim(77);
  const world = sim.world;

  // Two side-by-side mirrored racing Wooden Coasters facing East (dir: 0), 1 tile laterally apart at y=20 and y=19
  const coasterA = createCoaster(sim, RideType.WoodenCoaster, 20, 20);
  const coasterB = createCoaster(sim, RideType.WoodenCoaster, 20, 19);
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

  buildCircuit(sim, coasterA, southLoop, { x: 20, y: 20, z: 4, dir: 0 });
  buildCircuit(sim, coasterB, northLoop, { x: 20, y: 19, z: 4, dir: 0 });

  // Distinct racing colors (Crimson Red vs Sapphire Blue)
  sim.enqueue({ type: 'setRideColours', rideId: coasterA, track: 1, vehicle: 1 });
  sim.enqueue({ type: 'setRideColours', rideId: coasterB, track: 4, vehicle: 4 });

  // Test both coasters so they are ready to open & race
  for (const rideId of [coasterA, coasterB]) {
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  }
  run(sim, 8000);

  // Lay rich park paths connecting both stations & surrounding plaza
  for (let x = 14; x <= 26; x++) sim.enqueue({ type: 'placePath', x, y: 22 });
  for (let x = 16; x <= 26; x++) sim.enqueue({ type: 'placePath', x, y: 17 });
  for (let y = 17; y <= 22; y++) {
    sim.enqueue({ type: 'placePath', x: 18, y });
    sim.enqueue({ type: 'placePath', x: 17, y });
  }
  // Connect park entrance directly to the plaza so guests walk in and litter stays interior
  sim.enqueue({ type: 'setParkEntrance', x: 14, y: 22 });
  sim.step();

  // Connect entrances/exits & open both dueling coasters with sync enabled
  for (const [rideId, gateY] of [
    [coasterA, 21],
    [coasterB, 18],
  ] as const) {
    sim.enqueue({ type: 'placeRideEntrance', rideId, x: 20, y: gateY });
    sim.enqueue({ type: 'placeRideExit', rideId, x: 22, y: gateY });
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    sim.enqueue({ type: 'setRideStationSync', rideId, enabled: true });
  }
  sim.step();

  // Add a Merry-Go-Round nearby + break it down so Fix All / Renew All have a real target
  world.research.unlocked.add(RideType.MerryGoRound);
  world.research.unlocked.add(RideType.BurgerStall);
  world.research.unlocked.add(RideType.DrinkStall);
  const beforeMerryCount = world.rides.count;
  const merryX = 14;
  const merryY = 19;
  sim.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: merryX, y: merryY });
  sim.enqueue({ type: 'createRide', rideType: RideType.BurgerStall, x: 15, y: 21, dir: 1 });
  sim.enqueue({ type: 'createRide', rideType: RideType.DrinkStall, x: 16, y: 18, dir: 3 });
  sim.step();
  const merryId = world.rides.slotToId[beforeMerryCount]!;
  const merryTiles = rideFootprintTiles(RIDE_CATALOG[RideType.MerryGoRound], merryX, merryY, 0);
  const merryMaxX = Math.max(...merryTiles.map(([tx]) => tx));
  sim.enqueue({ type: 'placeRideEntrance', rideId: merryId, x: merryMaxX + 1, y: merryY });
  sim.enqueue({ type: 'placeRideExit', rideId: merryId, x: merryMaxX + 1, y: merryY + 1 });
  sim.enqueue({ type: 'setRideStatus', rideId: merryId, status: 'open' });
  sim.step();
  expect(triggerRideBreakdown(world, merryId, BreakdownReason.ControlFailure)).toBe(true);

  // Drop visible litter/vomit on interior plaza paths
  expect(dropLitter(world, 18, 22, LitterKind.Vomit)).toBe(true);
  expect(dropLitter(world, 19, 22, LitterKind.BurgerBox)).toBe(true);
  expect(dropLitter(world, 21, 17, LitterKind.DrinkCup)).toBe(true);

  // Plant lush trees and flower beds around the coasters for a picturesque dense park
  for (const [x, y, item] of [
    [19, 23, SceneryItem.BlossomTree],
    [23, 23, SceneryItem.OakTree],
    [25, 23, SceneryItem.Conifer],
    [19, 16, SceneryItem.AutumnTree],
    [23, 16, SceneryItem.BirchTree],
    [25, 16, SceneryItem.BlossomTree],
    [17, 23, SceneryItem.FlowerBed],
    [18, 23, SceneryItem.FlowerBed],
    [20, 23, SceneryItem.FlowerBed],
    [21, 23, SceneryItem.FlowerBed],
    [17, 16, SceneryItem.FlowerBed],
    [18, 16, SceneryItem.FlowerBed],
    [20, 16, SceneryItem.FlowerBed],
    [21, 16, SceneryItem.FlowerBed],
    [15, 23, SceneryItem.TieredFountain],
    [15, 17, SceneryItem.GardenStatue],
  ] as const) {
    placeScenery(world.map, x, y, item, 0);
  }

  // Spawn & queue guests onto BOTH dueling coasters so they are ready to launch together!
  sim.enqueue({ type: 'spawnGuests', count: 32 });
  sim.step();
  queueGuests(sim, coasterA, 12);
  queueGuests(sim, coasterB, 12);
  // Advance slightly so coasterA boards first and holds cleanly for coasterB
  run(sim, 80);

  return serialize(world);
}

let cachedDuelingBytes: Uint8Array | null = null;
function getDuelingParkBytes(): Uint8Array {
  if (!cachedDuelingBytes) cachedDuelingBytes = buildDuelingAndDensePark();
  return cachedDuelingBytes;
}

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test.describe(`Creative / Cheats & Synchronized Dueling Coasters (${backend})`, () => {
    test.setTimeout(240_000);

    test(`validates Creative / Cheats Menu, Hyper-Speed, Zero Clearance + Undo & 4-window 960x720 in ${backend}`, async ({
      page,
    }, testInfo) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));

      await page.setViewportSize({ width: 1280, height: 800 });
      if (backend === 'canvas2d') await forceCanvas2D(page);

      // 1. Start Starter Park (has locked rides!) and verify active renderer in HUD
      await startStarterPark(page);
      await toolbarAction(page, 'Game options');
      await page.getByRole('tab', { name: 'Display' }).click();
      await page.getByRole('checkbox', { name: 'Performance overlay' }).check();
      await page.getByRole('button', { name: 'Close Options' }).click();

      const expectedRenderer = backend === 'webgl2' ? 'WebGL2' : 'Canvas2D';
      await expect(page.locator('.hud')).toContainText(expectedRenderer);

      // Confirm Starter Park initially has locked coasters in New Attraction window
      await toolbarAction(page, 'New ride');
      const rideSelect = page.locator('[data-panel="ride-select"]');
      await rideSelect.getByRole('tab', { name: 'Roller Coasters' }).click();
      const cardsBefore = await rideSelect.locator('.ride-card:visible').count();
      await page.getByRole('button', { name: 'Close New attraction' }).click();

      // 2. Open Creative / Cheats Menu: test +$10,000 Cash & Unlock All Rides/Scenery
      const cashBefore = await hudCash(page);
      await toolbarAction(page, 'Creative & Cheats');
      const cheatsWin = page.locator('[data-panel="cheats"]');
      await expect(cheatsWin).toBeVisible();

      await cheatsWin.getByRole('button', { name: '+$10,000', exact: true }).click();
      await expect.poll(() => hudCash(page)).toBeGreaterThanOrEqual(cashBefore + 900_000);

      await cheatsWin.getByRole('button', { name: 'Unlock All Rides, Scenery & Zoo' }).click();
      await expect(cheatsWin.locator('.cheats-feedback')).toContainText('Unlocked all');

      // Verify previously locked rides now appear immediately unlocked in Ride Menu!
      await toolbarAction(page, 'New ride');
      await rideSelect.getByRole('tab', { name: 'Roller Coasters' }).click();
      await expect
        .poll(() => rideSelect.locator('.ride-card:visible').count())
        .toBeGreaterThan(cardsBefore);
      await page.getByRole('button', { name: 'Close New attraction' }).click();

      // 3. Test 8x and 16x Hyper-Speed cleanly accelerating sim ticks
      const toolbar = page.locator('.game-toolbar');
      const speedBtn = (s: number) => toolbar.getByRole('button', { name: `Game speed ${s}×` });
      await speedBtn(1).click();
      const tickSample = async () =>
        Number(await page.locator('.status-date').getAttribute('data-tick'));

      const t0 = await tickSample();
      await page.waitForTimeout(900);
      const t1 = await tickSample();
      const rate1x = t1 - t0;

      await speedBtn(8).click();
      await expect(speedBtn(8)).toHaveAttribute('aria-pressed', 'true');
      const t2 = await tickSample();
      await page.waitForTimeout(900);
      const t3 = await tickSample();
      const rate8x = t3 - t2;
      expect(rate8x, `8x ticks (${rate8x}) should outpace 1x (${rate1x})`).toBeGreaterThan(
        rate1x * 2,
      );

      await speedBtn(16).click();
      await expect(speedBtn(16)).toHaveAttribute('aria-pressed', 'true');
      const t4 = await tickSample();
      await page.waitForTimeout(900);
      const t5 = await tickSample();
      expect(t5 - t4, `16x ticks (${t5 - t4}) should advance briskly`).toBeGreaterThan(
        rate1x * 2.5,
      );
      await speedBtn(1).click();

      // 4. Import dense Dueling Coasters park and test Maintenance, Guests, Weather/Time Freeze & Cheats HUD proof
      await importWorld(page, getDuelingParkBytes());
      await centreOnTile(page, 21, 20, 48);

      // Open Creative / Cheats -> Rides & Guests tab -> test Fix All, Renew All, Clear Litter, Happy Guests
      await toolbarAction(page, 'Creative & Cheats');
      await cheatsWin.getByRole('tab', { name: 'Rides & Guests' }).click();
      await expect(cheatsWin).toContainText('1 broken');
      await expect(cheatsWin).toContainText('3 litter');
      await cheatsWin.getByRole('button', { name: 'Fix All Broken Rides' }).click();
      await expect(cheatsWin).toContainText('0 broken');
      await cheatsWin
        .getByRole('button', { name: 'Renew All Rides (Reset Age & 100% Rel.)' })
        .click();
      await cheatsWin.getByRole('button', { name: 'Clear All Litter & Vomit' }).click();
      await expect(cheatsWin).toContainText('0 litter');
      await cheatsWin.getByRole('button', { name: 'Make All Guests Happy' }).click();
      await cheatsWin.getByRole('button', { name: 'Full Guest Energy' }).click();
      await cheatsWin.getByRole('button', { name: 'Give Guests +$100' }).click();

      // Climate & Time tab -> test Weather Freeze & Time of Day Freeze
      await cheatsWin.getByRole('tab', { name: 'Climate & Time' }).click();
      await cheatsWin.getByRole('button', { name: 'Rain', exact: true }).click();
      await cheatsWin.getByLabel('Freeze Weather').check();
      await expect(cheatsWin).toContainText('Rain (Frozen)');
      await cheatsWin.getByRole('button', { name: 'Golden Hour', exact: true }).click();
      await expect(cheatsWin).toContainText('Golden Hour');
      await cheatsWin.getByRole('button', { name: 'Night', exact: true }).click();
      await expect(cheatsWin).toContainText('Night');
      await cheatsWin.getByRole('button', { name: 'Day', exact: true }).click();
      await cheatsWin.getByRole('button', { name: 'Sunny', exact: true }).click();
      await expect(cheatsWin).toContainText('Sunny (Frozen)');

      // Switch back to Park & Build tab, enable Zero Clearance + 8x Hyper-Speed for Proof #1!
      await cheatsWin.getByRole('tab', { name: 'Park & Build' }).click();
      await cheatsWin.getByLabel(/Zero Clearance/).check();
      await expect(page.locator('.zero-clearance-badge')).toBeVisible();
      await speedBtn(8).click();
      await page.waitForTimeout(450);
      await saveProof(page, testInfo, `${backend}-cheats-hud.png`);
      await speedBtn(1).click();

      // 5. Zero Clearance overlapping build over footpath & coaster track + Ctrl+Z Undo + resume checks
      const wallId = SCENERY_CATALOG.find((item) => item.edgeWall && !item.rideOnly)!.id;
      const roofId = SCENERY_CATALOG.find((item) => item.roof && !item.rideOnly)!.id;
      await cheatsWin.getByRole('button', { name: 'Unlock All Rides, Scenery & Zoo' }).click();
      await page.waitForTimeout(200);
      const placedOverlap = await page.evaluate(
        ({ wallId, roofId, statueId, oakId }) => {
          const sim = (window as unknown as { __sim?: { command: (c: unknown) => void } }).__sim;
          if (!sim) return false;
          // Overlapping themed walls + roofs directly intersecting coaster track (21-22,20) + statue & tree overlapping footpath (19-20,22)
          sim.command({ type: 'placeScenery', x: 21, y: 20, item: wallId, rotation: 0 });
          sim.command({ type: 'placeScenery', x: 21, y: 20, item: wallId, rotation: 2 });
          sim.command({ type: 'placeScenery', x: 21, y: 20, item: roofId, rotation: 0, z: 4 });
          sim.command({ type: 'placeScenery', x: 22, y: 20, item: wallId, rotation: 0 });
          sim.command({ type: 'placeScenery', x: 22, y: 20, item: roofId, rotation: 0, z: 4 });
          sim.command({ type: 'placeScenery', x: 20, y: 22, item: statueId, rotation: 0 });
          sim.command({ type: 'placeScenery', x: 19, y: 22, item: oakId, rotation: 0 });
          return true;
        },
        { wallId, roofId, statueId: SceneryItem.GardenStatue, oakId: SceneryItem.OakTree },
      );
      expect(placedOverlap).toBe(true);
      await page.waitForTimeout(500);

      // Verify overlapping scenery actually exists in exported world!
      const worldWithOverlap = await savedWorld(page);
      const countSceneryAt = (w: typeof worldWithOverlap, x: number, y: number): number => {
        const tile = w.map.index(x, y);
        let n = 0;
        for (let e = w.map.firstElement(tile); e >= 0; e = w.map.nextElement(e)) {
          if (
            w.map.elType[e] === ElementType.SmallScenery ||
            w.map.elType[e] === ElementType.LargeScenery
          )
            n++;
        }
        return n;
      };
      expect(countSceneryAt(worldWithOverlap, 21, 20)).toBeGreaterThanOrEqual(2);
      expect(countSceneryAt(worldWithOverlap, 19, 22)).toBeGreaterThanOrEqual(1);
      expect(
        worldWithOverlap.map.pathElement(worldWithOverlap.map.index(19, 22), -1),
      ).toBeGreaterThanOrEqual(0);
      expect(worldWithOverlap.cheats.zeroClearance).toBe(true);
      expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);

      // Capture Proof #2: Zero Clearance overlapping themed build around coaster track & footpath!
      await centreOnTile(page, 21, 20, 48);
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(400);
      await saveProof(page, testInfo, `${backend}-zero-clearance-build.png`);
      await page.keyboard.press('PageUp');

      // Test Ctrl+Z undoes the last overlapping placement cleanly!
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(450);
      const worldAfterUndo = await savedWorld(page);
      expect(countSceneryAt(worldAfterUndo, 19, 22)).toBe(0);
      expect(
        worldAfterUndo.map.pathElement(worldAfterUndo.map.index(19, 22), -1),
      ).toBeGreaterThanOrEqual(0);

      // Disable Zero Clearance -> HUD badge disappears & normal clearance checks resume!
      if (!(await cheatsWin.isVisible())) await toolbarAction(page, 'Creative & Cheats');
      await expect(cheatsWin.getByLabel(/Zero Clearance/)).toBeChecked();
      await cheatsWin.getByLabel(/Zero Clearance/).uncheck();
      await expect(page.locator('.zero-clearance-badge')).toBeHidden();
      await page.evaluate(() => {
        const sim = (window as unknown as { __sim?: { command: (c: unknown) => void } }).__sim;
        sim?.command({ type: 'placeScenery', x: 19, y: 22, item: 0, rotation: 0 });
      });
      await page.waitForTimeout(350);
      const worldNormalClearance = await savedWorld(page);
      expect(countSceneryAt(worldNormalClearance, 19, 22)).toBe(0);

      // 6. Verify 4-window 960x720 HUD/window harmony with Creative & Cheats open!
      await page.setViewportSize({ width: 960, height: 720 });
      await toolbarAction(page, 'Park');
      await toolbarAction(page, 'Staff');
      await toolbarAction(page, 'Rides');
      if (!(await cheatsWin.isVisible())) await toolbarAction(page, 'Creative & Cheats');
      const toolbarBox = await bounds(page.locator('.game-toolbar'));
      for (const title of ['Park', 'Staff', 'Rides and attractions', 'Creative & Cheats']) {
        const win = page.getByRole('group', { name: title, exact: true });
        await expect(win).toBeVisible();
        const winBox = await bounds(win);
        expect(winBox.y, `${title} clears two-row toolbar at 960x720`).toBeGreaterThanOrEqual(
          toolbarBox.y + toolbarBox.height - 1,
        );
      }

      expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });

    test(`validates Synchronized Dueling Coasters lockstep dispatch, 3D POV & Save v59 in ${backend}`, async ({
      page,
    }, testInfo) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));

      await page.setViewportSize({ width: 1280, height: 800 });
      if (backend === 'canvas2d') await forceCanvas2D(page);

      await startStarterPark(page);
      await toolbarAction(page, 'Game options');
      await page.getByRole('tab', { name: 'Display' }).click();
      await page.getByRole('checkbox', { name: 'Performance overlay' }).check();
      await page.getByRole('button', { name: 'Close Options' }).click();

      const expectedRenderer = backend === 'webgl2' ? 'WebGL2' : 'Canvas2D';
      await expect(page.locator('.hud')).toContainText(expectedRenderer);

      await importWorld(page, getDuelingParkBytes());
      await centreOnTile(page, 23, 20, 48);
      await page.keyboard.press('PageDown');
      await toolbarAction(page, 'Rides');
      await page
        .locator('[data-panel="ride-list"] .list-row')
        .filter({ hasText: 'Wooden Coaster 1' })
        .click();
      await page.getByRole('button', { name: 'Close Rides and attractions' }).click();

      const rideWin = page.locator('[data-panel="ride-0"]');
      await rideWin.getByRole('tab', { name: 'Mechanics', exact: true }).click();
      await expect(rideWin.getByLabel('Synchronize with Adjacent Stations')).toBeChecked();
      await expect(rideWin.locator('.station-sync-status')).toContainText('Wooden Coaster 2');

      // Wait until both dueling trains are visibly launched & climbing side-by-side!
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const sim = (
                window as unknown as {
                  __sim?: { latest?: { cars: { count: number } } };
                }
              ).__sim;
              return sim?.latest?.cars.count ?? 0;
            }),
          { timeout: 15_000 },
        )
        .toBeGreaterThanOrEqual(4);
      await page.waitForTimeout(1200);

      // Capture Proof #3: Dueling Coasters launching side-by-side with Ride Inspector sync active!
      await saveProof(page, testInfo, `${backend}-dueling-coasters.png`);

      // Enter 3D POV on Wooden Coaster 1 viewing Wooden Coaster 2! (in WebGL2)
      if (backend === 'webgl2') {
        await rideWin.getByRole('tab', { name: 'View', exact: true }).click();
        const povBtn = rideWin.getByRole('button', { name: 'Ride POV' });
        await expect(povBtn).toBeVisible();
        await povBtn.click();
        await expect(
          page
            .getByRole('dialog', { name: 'Coaster Cam Ride POV' })
            .or(page.locator('[aria-label="Coaster Cam Ride POV"]')),
        ).toBeVisible();
        await page.waitForTimeout(700);
        await saveProof(page, testInfo, 'webgl2-dueling-pov.png');
        await page.getByRole('button', { name: 'Exit POV' }).click();
      }
      await rideWin.getByRole('button', { name: /^Close / }).click();

      // Save v59 round-trip check preserving station sync flags
      const roundTripWorld = await savedWorld(page);
      expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
      const reSerialized = serialize(roundTripWorld);
      const reLoaded = deserialize(reSerialized);
      expect(reLoaded.rides.count).toBeGreaterThanOrEqual(2);
      expect(reLoaded.rides.cols.syncAdjacentStations[0]).toBe(1);
      expect(reLoaded.rides.cols.syncAdjacentStations[1]).toBe(1);

      expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });
  });
}
