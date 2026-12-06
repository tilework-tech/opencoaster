import { SceneryItem } from '../src/sim/map/scenery';
import { RideType } from '../src/sim/rides/ride-types';
import { PIECES } from '../src/sim/track/catalog';
import { Bank, PieceMode, Slope } from '../src/sim/track/track-types';
import { BarrierId } from '../src/sim/zoo/barriers';
import { RIDE_INFO_STRIDE, RideInfo } from '../src/worker/snapshot';
import { test } from './support/test';
import type { Page } from './support/test';
import { expect, openPage, startStarterPark, toolbarAction } from './support/park';

interface LiveState {
  cash: number;
  ridesCount: number;
  lastRideId: number;
  lastRideTrackPieces: number;
  cliffHeight: number;
  hasPath: boolean;
  hasScenery: boolean;
  hasBarrier: boolean;
  groundAtTrack: number;
}

async function readLiveState(page: Page): Promise<LiveState> {
  return page.evaluate(
    ({ rideInfoStride, idOffset, trackOffset }) => {
      const sim = (
        window as unknown as {
          __sim?: {
            map: {
              width: number;
              heights: Uint8Array;
              pathElements: Int32Array;
              pathCount: number;
              sceneryElements: Int32Array;
              sceneryCount: number;
            } | null;
            latest: {
              park: { cash: number };
              rides: { count: number };
              rideInfo: Int32Array;
            } | null;
          };
        }
      ).__sim;
      if (!sim?.map || !sim.latest) {
        return {
          cash: -1,
          ridesCount: -1,
          lastRideId: -1,
          lastRideTrackPieces: -1,
          cliffHeight: -1,
          hasPath: false,
          hasScenery: false,
          hasBarrier: false,
          groundAtTrack: -1,
        };
      }
      const { map, latest } = sim;
      const cliffHeight = map.heights[42 * map.width + 32] ?? -1;
      const groundAtTrack = map.heights[44 * map.width + 30] ?? -1;
      let hasPath = false;
      for (let i = 0; i < map.pathCount; i++) {
        if (map.pathElements[i * 6] === 33 && map.pathElements[i * 6 + 1] === 42) {
          hasPath = true;
          break;
        }
      }
      let hasScenery = false;
      let hasBarrier = false;
      for (let i = 0; i < map.sceneryCount; i++) {
        const x = map.sceneryElements[i * 5];
        const y = map.sceneryElements[i * 5 + 1];
        const item = map.sceneryElements[i * 5 + 4] ?? 0;
        if (x === 34 && y === 42 && item >= 0) hasScenery = true;
        if (x === 35 && y === 42 && item < 0) hasBarrier = true;
      }
      const lastIndex = latest.rides.count - 1;
      const lastRideId =
        lastIndex >= 0 ? (latest.rideInfo[lastIndex * rideInfoStride + idOffset] ?? -1) : -1;
      const lastRideTrackPieces =
        lastIndex >= 0 ? (latest.rideInfo[lastIndex * rideInfoStride + trackOffset] ?? 0) : 0;
      return {
        cash: latest.park.cash,
        ridesCount: latest.rides.count,
        lastRideId,
        lastRideTrackPieces,
        cliffHeight,
        hasPath,
        hasScenery,
        hasBarrier,
        groundAtTrack,
      };
    },
    {
      rideInfoStride: RIDE_INFO_STRIDE,
      idOffset: RideInfo.Id,
      trackOffset: RideInfo.TrackPieces,
    },
  );
}

async function sendSimCommand(page: Page, command: unknown): Promise<void> {
  await page.evaluate((cmd) => {
    const sim = (window as unknown as { __sim?: { command(c: unknown): void } }).__sim;
    if (!sim) throw new Error('Simulation client is not available');
    sim.command(cmd);
  }, command);
}

async function cameraRotation(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __camera?: { rotation: number } }).__camera?.rotation ?? -1,
  );
}

test.describe('Global Ctrl+Z / Cmd+Z Undo & Redo', () => {
  test('undoes & redoes scenery, footpath, sheer cliff, coaster track, and Zoo barrier via keyboard with exact cash restoration and safe guards', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPage(browser, false);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    try {
      await startStarterPark(page);
      // Pause so upkeep/admissions do not alter cash between exact before/after checks.
      await page.keyboard.press(' ');
      await expect(page.locator('.tool-status')).toContainText('Simulation paused.');

      const toast = page.locator('.undo-toast');

      // 1. Verify Options -> Controls documents Undo & Redo shortcuts
      await toolbarAction(page, 'Game options');
      await page.getByRole('tab', { name: 'Controls' }).click();
      const optionsWin = page.locator('.ui-window[data-panel="options"]');
      await expect(optionsWin).toContainText('Ctrl+Z / Cmd+Z');
      await expect(optionsWin).toContainText('Ctrl+Shift+Z');
      await page.getByRole('button', { name: 'Close Options' }).click();

      const base = await readLiveState(page);
      expect(base.cash).toBeGreaterThan(0);

      // 2. Sheer vertical cliff raise
      await sendSimCommand(page, {
        type: 'raiseLand',
        x: 32,
        y: 42,
        width: 1,
        height: 1,
        sheer: true,
      });
      await expect
        .poll(async () => (await readLiveState(page)).cliffHeight)
        .toBe(base.cliffHeight + 1);
      const afterCliffCash = (await readLiveState(page)).cash;
      expect(afterCliffCash).toBeLessThan(base.cash);

      // 3. Footpath placement
      await sendSimCommand(page, { type: 'placePath', x: 33, y: 42 });
      await expect.poll(async () => (await readLiveState(page)).hasPath).toBe(true);
      const afterPathCash = (await readLiveState(page)).cash;
      expect(afterPathCash).toBeLessThan(afterCliffCash);

      // 4. Scenery placement
      await sendSimCommand(page, { type: 'placeScenery', x: 34, y: 42, item: SceneryItem.OakTree });
      await expect.poll(async () => (await readLiveState(page)).hasScenery).toBe(true);
      const afterSceneryCash = (await readLiveState(page)).cash;
      expect(afterSceneryCash).toBeLessThan(afterPathCash);

      // 5. Zoo barrier placement
      await sendSimCommand(page, {
        type: 'zoo',
        action: { type: 'placeBarrier', x: 35, y: 42, edge: 0, barrierId: BarrierId.Wood },
      });
      await expect.poll(async () => (await readLiveState(page)).hasBarrier).toBe(true);
      const afterBarrierCash = (await readLiveState(page)).cash;
      expect(afterBarrierCash).toBeLessThan(afterSceneryCash);

      // 6. Coaster creation + starter station + track piece
      const stationPiece = PIECES.find((p) => p.shape === 'station')!.id;
      const straightPiece = PIECES.find(
        (p) =>
          p.shape === 'straight' &&
          p.entrySlope === Slope.Flat &&
          p.exitSlope === Slope.Flat &&
          p.entryBank === Bank.None &&
          p.exitBank === Bank.None &&
          !p.diagonalEntry,
      )!.id;
      await sendSimCommand(page, {
        type: 'createRide',
        rideType: RideType.JuniorRollerCoaster,
        x: 30,
        y: 44,
        dir: 0,
      });
      await expect
        .poll(async () => (await readLiveState(page)).ridesCount)
        .toBe(base.ridesCount + 1);
      const afterCreate = await readLiveState(page);
      const rideId = afterCreate.lastRideId;
      const trackZ = afterCreate.groundAtTrack * 2;

      await sendSimCommand(page, {
        type: 'placeTrack',
        rideId,
        pieceType: stationPiece,
        x: 30,
        y: 44,
        z: trackZ,
        dir: 0,
        mode: PieceMode.Normal,
      });
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(1);
      const afterStationCash = (await readLiveState(page)).cash;

      await sendSimCommand(page, {
        type: 'placeTrack',
        rideId,
        pieceType: straightPiece,
        x: 31,
        y: 44,
        z: trackZ,
        dir: 0,
        mode: PieceMode.Normal,
      });
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(2);

      // 7. Plain 'z' MUST still rotate the camera without triggering undo!
      const rotBefore = await cameraRotation(page);
      await page.keyboard.press('z');
      await expect.poll(() => cameraRotation(page)).toBe((rotBefore + 1) & 3);
      expect((await readLiveState(page)).lastRideTrackPieces).toBe(2);

      // 8. Ctrl+Z inside an editable text field MUST NOT undo park edits!
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'undo-guard-test-input';
        input.type = 'text';
        input.value = 'test-text';
        document.body.append(input);
        input.focus();
      });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(200);
      expect((await readLiveState(page)).lastRideTrackPieces).toBe(2);
      await page.evaluate(() => {
        document.getElementById('undo-guard-test-input')?.remove();
      });

      // 9. Press Control+z to undo Track piece -> exact piece count & cash restore!
      await page.keyboard.press('Control+z');
      await expect(toast).toBeVisible();
      await expect(toast).toContainText('Undid Track piece');
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(1);
      expect((await readLiveState(page)).cash).toBe(afterStationCash);

      // 10. Press Control+Shift+z to redo Track piece!
      await page.keyboard.press('Control+Shift+z');
      await expect(toast).toContainText('Redid Track piece');
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(2);

      // 11. Press Meta+z (macOS Cmd+Z) to undo Track piece, then undo station & coaster
      await page.keyboard.press('Meta+z');
      await expect(toast).toContainText('Undid Track piece');
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(1);

      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await readLiveState(page)).lastRideTrackPieces).toBe(0);

      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await readLiveState(page)).ridesCount).toBe(base.ridesCount);
      expect((await readLiveState(page)).cash).toBe(afterBarrierCash);

      // 12. Undo Zoo barrier, scenery, footpath, and sheer cliff in sequence!
      await page.keyboard.press('Control+z');
      await expect(toast).toContainText('Undid Barrier');
      await expect.poll(async () => (await readLiveState(page)).hasBarrier).toBe(false);
      expect((await readLiveState(page)).cash).toBe(afterSceneryCash);

      await page.keyboard.press('Control+z');
      await expect(toast).toContainText('Undid Place scenery');
      await expect.poll(async () => (await readLiveState(page)).hasScenery).toBe(false);
      expect((await readLiveState(page)).cash).toBe(afterPathCash);

      await page.keyboard.press('Control+z');
      await expect(toast).toContainText('Undid Place footpath');
      await expect.poll(async () => (await readLiveState(page)).hasPath).toBe(false);
      expect((await readLiveState(page)).cash).toBe(afterCliffCash);

      await page.keyboard.press('Control+z');
      await expect(toast).toContainText('Undid Raise land');
      await expect.poll(async () => (await readLiveState(page)).cliffHeight).toBe(base.cliffHeight);
      expect((await readLiveState(page)).cash).toBe(base.cash);

      // 13. Redo cliff via Control+y!
      await page.keyboard.press('Control+y');
      await expect(toast).toContainText('Redid Raise land');
      await expect
        .poll(async () => (await readLiveState(page)).cliffHeight)
        .toBe(base.cliffHeight + 1);
      expect((await readLiveState(page)).cash).toBe(afterCliffCash);

      expect(errors).toEqual([]);
    } finally {
      await page.context().close();
    }
  });
});
