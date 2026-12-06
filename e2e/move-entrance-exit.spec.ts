import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import type { Page, TestInfo } from './support/test';
import { openPage, focus, startOpenGrounds } from './queue-helpers';
import { World } from '../src/sim/core/world';
import { serialize } from '../src/save/save';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { prepareScenario } from '../src/sim/scenario/scenario-layout';
import { createRide } from '../src/sim/rides/ride-operations';
import { applyRideCommand } from '../src/sim/rides/ride-commands';
import { applyTrackCommand } from '../src/sim/track/track-commands';
import { RideType } from '../src/sim/rides/ride-types';
import { placePath } from '../src/sim/map/paths';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { RideInfo, RIDE_INFO_STRIDE } from '../src/worker/snapshot';

const PROOF = Boolean(process.env.MOVE_GATE_PROOF);
const PROOF_DIR = '.local/pr-proof/move-entrance-exit';

const openGroundsScenario = parseScenarioFile(
  JSON.parse(
    readFileSync(
      new URL('../src/sim/scenario/scenarios/open-grounds.json', import.meta.url),
      'utf8',
    ),
  ),
);

function buildRelocationPark(): {
  bytes: Uint8Array;
  flatRideId: number;
  coasterId: number;
  coasterStation: { x: number; y: number };
  coasterOldEntrance: { x: number; y: number };
  coasterOldExit: { x: number; y: number };
} {
  const world = new World({
    seed: openGroundsScenario.seed,
    width: openGroundsScenario.mapWidth,
    height: openGroundsScenario.mapHeight,
  });
  prepareScenario(world, openGroundsScenario);
  world.economy.cash = 5_000_000;

  // 1. Built flat ride (Merry-Go-Round at (55, 64), covers 54..56, 63..65)
  //    Main walkway on west (x=50), south path (y=67), east path (x=58), plus extra path at (53,62)
  //    so moving exit off (53,63) visually demonstrates clean path reconnection.
  for (let y = 62; y <= 67; y++) placePath(world.map, { x: 50, y });
  for (let x = 51; x <= 57; x++) placePath(world.map, { x, y: 67 });
  for (let y = 63; y <= 67; y++) placePath(world.map, { x: 58, y });
  placePath(world.map, { x: 51, y: 63 });
  placePath(world.map, { x: 52, y: 63 });
  placePath(world.map, { x: 53, y: 62 });
  placePath(world.map, { x: 52, y: 62 });
  placePath(world.map, { x: 51, y: 64, queue: true });
  placePath(world.map, { x: 52, y: 64, queue: true });

  const flatRideId = createRide(world, RideType.MerryGoRound, 55, 64);
  applyRideCommand(world, { type: 'placeRideEntrance', rideId: flatRideId, x: 53, y: 64 });
  applyRideCommand(world, { type: 'placeRideExit', rideId: flatRideId, x: 53, y: 63 });

  // 2. Built completed Wooden Coaster (Briar Cyclone) at (36, 54), ground level 7.
  const design = BUILTIN_DESIGNS[0]!;
  const coasterId = createRide(world, design.rideType, 36, 54);
  const level = world.map.heights[world.map.index(36, 54)]!;
  const plan = planDesign(design, coasterId, { x: 36, y: 54, level, dir: 0 });
  for (const cmd of plan.commands) {
    if (cmd.type === 'placeTrack') applyTrackCommand(world, cmd);
    else if (cmd.type === 'placeRideEntrance' || cmd.type === 'placeRideExit')
      applyRideCommand(world, cmd);
  }
  const coasterSlot = world.rides.idToSlot[coasterId]!;
  world.rides.cols.tested[coasterSlot] = 1;
  const coasterOldEntrance = {
    x: world.rides.cols.entranceX[coasterSlot]!,
    y: world.rides.cols.entranceY[coasterSlot]!,
  };
  const coasterOldExit = {
    x: world.rides.cols.exitX[coasterSlot]!,
    y: world.rides.cols.exitY[coasterSlot]!,
  };
  // Paths beside the north & south sides of the coaster station for visual clarity.
  for (let x = 35; x <= 38; x++) {
    placePath(world.map, { x, y: 52 });
    placePath(world.map, { x, y: 56 });
  }

  return {
    bytes: serialize(world),
    flatRideId,
    coasterId,
    coasterStation: { x: 36, y: 54 },
    coasterOldEntrance,
    coasterOldExit,
  };
}

async function importPark(page: Page, testInfo: TestInfo, bytes: Uint8Array): Promise<void> {
  const savePath = testInfo.outputPath('move-gates.park');
  await mkdir(dirname(savePath), { recursive: true });
  await writeFile(savePath, bytes);
  await page
    .locator('.game-toolbar')
    .getByRole('button', { name: 'Save / Load', exact: true })
    .click();
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles(savePath);
  await expect(page.locator('.hud')).toContainText('tick', { timeout: 30_000 });
}

async function rideTilesFromSnapshot(
  page: Page,
  rideId: number,
): Promise<{
  entranceX: number;
  entranceY: number;
  exitX: number;
  exitY: number;
  state: number;
}> {
  return page.evaluate(
    ([id, stride, idOff, stateOff, entXOff, entYOff, exitXOff, exitYOff]) => {
      const snap = (
        window as unknown as {
          __sim: { latest: { rides: { count: number }; rideInfo: Int32Array } };
        }
      ).__sim.latest;
      for (let i = 0; i < snap.rides.count; i++) {
        const o = i * stride!;
        if (snap.rideInfo[o + idOff!] === id) {
          return {
            entranceX: snap.rideInfo[o + entXOff!]!,
            entranceY: snap.rideInfo[o + entYOff!]!,
            exitX: snap.rideInfo[o + exitXOff!]!,
            exitY: snap.rideInfo[o + exitYOff!]!,
            state: snap.rideInfo[o + stateOff!]!,
          };
        }
      }
      throw new Error(`Ride ${id} not found`);
    },
    [
      rideId,
      RIDE_INFO_STRIDE,
      RideInfo.Id,
      RideInfo.State,
      RideInfo.EntranceX,
      RideInfo.EntranceY,
      RideInfo.ExitX,
      RideInfo.ExitY,
    ] as const,
  );
}

async function captureProof(page: Page, name: string): Promise<void> {
  if (!PROOF) return;
  await mkdir(PROOF_DIR, { recursive: true });
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${PROOF_DIR}/${name}.png`, timeout: 120_000 });
}

for (const renderer of ['webgl2', 'canvas2d'] as const) {
  test(`relocates entrance and exit on already-built flat ride and coaster (${renderer})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(300_000);
    const page = await openPage(browser, false, { canvas2d: renderer === 'canvas2d' });
    page.setDefaultTimeout(15_000);
    await startOpenGrounds(page);
    await expect(page.locator('.hud')).toContainText(renderer === 'webgl2' ? 'WebGL2' : 'Canvas2D');

    const park = buildRelocationPark();
    await importPark(page, testInfo, park.bytes);
    await expect
      .poll(async () => {
        try {
          const t = await rideTilesFromSnapshot(page, park.flatRideId);
          return `${t.entranceX},${t.entranceY}`;
        } catch {
          return '';
        }
      })
      .toBe('53,64');
    await page.waitForTimeout(300);

    // Focus close-up (>= 2.2x) on the Merry-Go-Round, positioned left of the Ride Window on the right.
    await focus(page, { x: 55, y: 64 }, 0.5, { rotation: 0, zoom: 2.5 });
    await page.evaluate(() => {
      const cam = (window as unknown as { __camera: { x: number } }).__camera;
      cam.x += 105;
    });
    await page.waitForTimeout(400);

    // Open Merry-Go-Round Ride Window via Rides list.
    await page.locator('.game-toolbar').getByRole('button', { name: 'Rides', exact: true }).click();
    await page
      .locator('[data-panel="ride-list"] .list-row')
      .filter({ hasText: 'Merry-Go-Round' })
      .first()
      .click();
    await page.getByRole('button', { name: 'Close Rides and attractions' }).click();

    const rideWin = page.locator(`[data-panel="ride-${park.flatRideId}"]`);
    await expect(rideWin).toBeVisible();
    const moveEntranceBtn = rideWin.getByRole('button', { name: 'Move entrance', exact: true });
    const moveExitBtn = rideWin.getByRole('button', { name: 'Move exit', exact: true });
    await expect(moveEntranceBtn).toBeVisible();
    await expect(moveExitBtn).toBeVisible();

    // 1. Verify Open ride refusal feedback before closing again.
    await rideWin.getByRole('button', { name: 'Open', exact: true }).click();
    await expect
      .poll(async () => (await rideTilesFromSnapshot(page, park.flatRideId)).state)
      .toBe(1);
    await moveEntranceBtn.click();
    await expect(page.locator('.tool-status')).toContainText(
      'Close the ride first before moving its entrance or exit.',
    );
    await expect(page.locator('.ride-placement-target')).toHaveCount(0);

    // Close ride so relocation is permitted.
    await rideWin.getByRole('button', { name: 'Close', exact: true }).click();
    await expect
      .poll(async () => (await rideTilesFromSnapshot(page, park.flatRideId)).state)
      .toBe(0);

    // Capture BEFORE close-up with Ride Window showing Move entrance / Move exit.
    await captureProof(page, `before-flat-ride-${renderer}`);

    // 2. Click Move entrance on ALREADY-BUILT ride -> MUST stay active across multiple frames!
    await moveEntranceBtn.click();
    await page.waitForTimeout(450);
    await expect(page.locator('.tool-status')).toContainText('Move entrance');
    const entTarget = page.getByRole('button', { name: 'Move entrance to tile 55, 66' });
    await expect(entTarget).toBeVisible();
    await captureProof(page, `targets-move-entrance-${renderer}`);

    // Move entrance to (55, 66) (South side).
    await entTarget.click();
    await expect
      .poll(async () => {
        const t = await rideTilesFromSnapshot(page, park.flatRideId);
        return `${t.entranceX},${t.entranceY}`;
      })
      .toBe('55,66');

    // Close Paths window if queue prompt opened it, and ensure Ride Window is visible.
    const closePaths = page.getByRole('button', { name: 'Close Footpaths' });
    if ((await closePaths.count()) > 0) await closePaths.click();

    // 3. Click Move exit on ALREADY-BUILT ride -> MUST stay active across multiple frames!
    await expect(moveExitBtn).toBeVisible();
    await moveExitBtn.click();
    await page.waitForTimeout(450);
    await expect(page.locator('.tool-status')).toContainText('Move exit');
    const exitTarget = page.getByRole('button', { name: 'Move exit to tile 57, 64' });
    await expect(exitTarget).toBeVisible();
    await captureProof(page, `targets-move-exit-${renderer}`);

    // Move exit to (57, 64) (East side).
    await exitTarget.click();
    await expect
      .poll(async () => {
        const t = await rideTilesFromSnapshot(page, park.flatRideId);
        return `${t.exitX},${t.exitY}`;
      })
      .toBe('57,64');
    await expect(page.locator('.tool-status')).toContainText('Exit moved.');
    await expect(page.locator('.ride-placement-target')).toHaveCount(0);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const c = document.querySelector<HTMLCanvasElement>('.ride-placement-preview');
          if (!c || c.hidden) return 0;
          const ctx = c.getContext('2d')!;
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          let nonZero = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) nonZero++;
          return nonZero;
        }),
      )
      .toBe(0);

    // Capture AFTER close-up showing clean old tiles (53,64)/(53,63) and outward-facing new huts (55,66)/(57,64).
    await captureProof(page, `after-flat-ride-${renderer}`);

    // Close flat ride window.
    await rideWin.locator('button[aria-label^="Close "]').click();

    // 4. Test Ride Construction (Entrance / Exit buttons) on ALREADY-BUILT closed Wooden Coaster!
    await focus(page, park.coasterStation, 0.5, { rotation: 0, zoom: 2.5 });
    await page.evaluate(() => {
      const cam = (window as unknown as { __camera: { x: number } }).__camera;
      cam.x += 105;
    });
    await page.waitForTimeout(350);

    await page.locator('.game-toolbar').getByRole('button', { name: 'Rides', exact: true }).click();
    await page
      .locator('[data-panel="ride-list"] .list-row')
      .filter({ hasText: 'Wooden Coaster' })
      .first()
      .click();
    await page.getByRole('button', { name: 'Close Rides and attractions' }).click();

    const coasterWin = page.locator(`[data-panel="ride-${park.coasterId}"]`);
    await expect(coasterWin).toBeVisible();
    await coasterWin.getByRole('button', { name: 'Edit track', exact: true }).click();
    await coasterWin.locator('button[aria-label^="Close "]').click();

    const construction = page.locator('[data-panel="construction"]');
    await expect(construction).toBeVisible();
    const constrEntranceBtn = construction.getByRole('button', { name: 'Entrance', exact: true });
    const constrExitBtn = construction.getByRole('button', { name: 'Exit', exact: true });

    // Click Entrance in Ride Construction -> MUST NOT snap back to Track!
    await constrEntranceBtn.click();
    await page.waitForTimeout(450);
    await expect(constrEntranceBtn).toHaveAttribute('aria-pressed', 'true');
    const coasterEntTargets = page.getByRole('button', { name: /^Move entrance to tile / });
    await expect(coasterEntTargets.first()).toBeVisible();
    await captureProof(page, `coaster-construction-targets-${renderer}`);

    // Pick a new station-adjacent tile on the opposite side of the station!
    const targetLabel = (await coasterEntTargets.first().getAttribute('aria-label'))!;
    const [, newEntX, newEntY] = targetLabel.match(/tile (\d+), (\d+)/)!;
    await coasterEntTargets.first().click();
    await expect
      .poll(async () => {
        const t = await rideTilesFromSnapshot(page, park.coasterId);
        return `${t.entranceX},${t.entranceY}`;
      })
      .toBe(`${newEntX},${newEntY}`);
    await expect(page.locator('.tool-status')).toContainText('Entrance moved.');

    // Also test Exit button in Ride Construction!
    await constrExitBtn.click();
    await page.waitForTimeout(450);
    await expect(constrExitBtn).toHaveAttribute('aria-pressed', 'true');
    const coasterExitTargets = page.getByRole('button', { name: /^Move exit to tile / });
    await expect(coasterExitTargets.first()).toBeVisible();
    const exitLabel = (await coasterExitTargets.first().getAttribute('aria-label'))!;
    const [, newExitX, newExitY] = exitLabel.match(/tile (\d+), (\d+)/)!;
    await coasterExitTargets.first().click();
    await expect
      .poll(async () => {
        const t = await rideTilesFromSnapshot(page, park.coasterId);
        return `${t.exitX},${t.exitY}`;
      })
      .toBe(`${newExitX},${newExitY}`);
    await expect(page.locator('.tool-status')).toContainText('Exit moved.');
    await expect(page.locator('.ride-placement-target')).toHaveCount(0);
    await captureProof(page, `coaster-construction-after-${renderer}`);
  });
}
