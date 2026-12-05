import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { scenarioOpeningPosition } from '../src/app/bootstrap/opening-camera';
import { findBuildableRun, hudCashCents, toolbarTool } from '../e2e/footpath-helpers';
import { project } from '../src/render/projection';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { SceneryItem } from '../src/sim/map/scenery';
import { World } from '../src/sim/core/world';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { prepareScenarioPark } from '../src/sim/scenario/scenario-layout';
import { extractMapData } from '../src/worker/map-data';

type DebugWindow = Window & {
  __mpLatencyMs?: number;
  __map?: {
    pathCount: number;
    sceneryCount: number;
    pathElements: Int32Array;
    sceneryElements: Int32Array;
  };
  __room?: { pendingOptimisticCount: number };
  __sim?: { command: (cmd: unknown) => void };
};

test('guest optimistic placement renders at 0 ms under 300 ms WebRTC latency, reconciles on host ack, and rolls back on refusal', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const hostContext = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
  });
  const guestContext = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
  });
  const consoleErrors: string[] = [];

  try {
    for (const ctx of [hostContext, guestContext]) {
      await ctx.addInitScript(() => {
        const Connection = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Connection {
          constructor(configuration?: RTCConfiguration) {
            super({ ...configuration, iceServers: [] });
          }
        };
        const origSend = RTCDataChannel.prototype.send;
        (RTCDataChannel.prototype as unknown as { send: (data: unknown) => void }).send = function (
          this: RTCDataChannel,
          data: unknown,
        ) {
          const delay = (window as unknown as { __mpLatencyMs?: number }).__mpLatencyMs ?? 0;
          if (delay <= 0) {
            origSend.call(this, data as string);
            return;
          }
          setTimeout(() => {
            if (this.readyState === 'open') origSend.call(this, data as string);
          }, delay);
        };
      });
    }

    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    for (const page of [host, guest]) {
      page.on('pageerror', (err) => consoleErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
    }

    await host.goto('./');
    await host.getByRole('button', { name: 'New game' }).click();
    await host
      .locator('.scenario-card')
      .filter({ hasText: 'Starter Park' })
      .getByRole('button', { name: 'Start', exact: true })
      .click();
    await toolbarTool(host, 'Game options');
    await host.getByRole('button', { name: 'Multiplayer' }).click();
    const hostDialog = host.getByRole('dialog', { name: 'Multiplayer' });
    await hostDialog.getByRole('button', { name: 'Host game' }).click();

    const codeLocator = hostDialog.locator('.mp-room-code');
    await expect(codeLocator).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
    const roomCode = (await codeLocator.textContent())!.trim();
    await expect(hostDialog.locator('.mp-relay-status')).toContainText('Live', { timeout: 15_000 });

    await guest.goto(`./?join=${roomCode}`);
    await expect(guest.locator('.game-toolbar')).toBeVisible({ timeout: 25_000 });
    await expect(guest.getByRole('dialog', { name: 'Multiplayer' })).toBeHidden();
    await expect(hostDialog.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(2);
    await hostDialog.getByRole('button', { name: 'Close' }).click();

    const scenario = parseScenarioFile(
      JSON.parse(
        await readFile(
          new URL('../src/sim/scenario/scenarios/starter.json', import.meta.url),
          'utf8',
        ),
      ),
    );
    const world = new World({
      seed: scenario.seed,
      width: scenario.mapWidth,
      height: scenario.mapHeight,
    });
    prepareScenarioPark(world, scenario);
    const tiles = findBuildableRun(world, 5, { x: 28, y: 42 });
    const map = extractMapData(world.map);
    const [cx, cy] = scenarioOpeningPosition(
      { ...map, entranceX: world.park.entranceX, entranceY: world.park.entranceY },
      0,
    );
    const canvas = (await guest.locator('#game').boundingBox())!;
    const tileScreen = (tile: { x: number; y: number }) => {
      const idx = world.map.index(tile.x, tile.y);
      const projected = new Float64Array(2);
      const slope = world.map.slope[idx]!;
      const raised = (slope & 1) + ((slope >> 1) & 1) + ((slope >> 2) & 1) + ((slope >> 3) & 1);
      project(
        (tile.x + 0.5) * TILE_UNITS,
        (tile.y + 0.5) * TILE_UNITS,
        (world.map.heights[idx]! + raised / 4) * Z_STEP,
        map.width,
        map.height,
        0,
        projected,
      );
      return {
        x: canvas.x + canvas.width / 2 + projected[0]! - cx,
        y: canvas.y + canvas.height / 2 + projected[1]! - cy,
      };
    };

    const beforeCash = await hudCashCents(host);
    const initialCounts = await host.evaluate(() => {
      const w = window as unknown as DebugWindow;
      return { paths: w.__map?.pathCount ?? 0, scenery: w.__map?.sceneryCount ?? 0 };
    });

    // Inject 300 ms WebRTC latency on Guest -> Host channel!
    await guest.evaluate(() => {
      (window as unknown as DebugWindow).__mpLatencyMs = 300;
    });

    // 1. Guest clicks to place a footpath via real UI tool under 300 ms WebRTC latency.
    await toolbarTool(guest, 'Footpaths');
    const p0 = tileScreen(tiles[0]!);
    await guest.mouse.move(p0.x, p0.y);
    await expect(guest.locator('.path-ghost-ok')).toHaveAttribute('data-x', String(tiles[0]!.x));
    await guest.mouse.click(p0.x, p0.y);

    // Immediately (BEFORE the 300 ms WebRTC packet reaches Host!), Guest MUST already show the new path!
    const preAckPath = await guest.evaluate(() => {
      const w = window as unknown as DebugWindow;
      return {
        paths: w.__map?.pathCount ?? 0,
        pending: w.__room?.pendingOptimisticCount ?? 0,
      };
    });
    const hostStillUnchanged = await host.evaluate(() => {
      const w = window as unknown as DebugWindow;
      return w.__map?.pathCount ?? 0;
    });
    expect(preAckPath.paths).toBe(initialCounts.paths + 1);
    expect(preAckPath.pending).toBeGreaterThanOrEqual(1);
    expect(hostStillUnchanged).toBe(initialCounts.paths);

    // Once Host receives & confirms, both converge with 0 pending optimistic entries and matching cash.
    await expect.poll(() => hudCashCents(host), { timeout: 5_000 }).toBe(beforeCash - 1_000);
    await expect.poll(() => hudCashCents(guest), { timeout: 5_000 }).toBe(beforeCash - 1_000);
    await expect
      .poll(async () =>
        guest.evaluate(
          () => (window as unknown as DebugWindow).__room?.pendingOptimisticCount ?? -1,
        ),
      )
      .toBe(0);
    const afterConfirmPaths = await Promise.all([
      host.evaluate(() => (window as unknown as DebugWindow).__map?.pathCount ?? 0),
      guest.evaluate(() => (window as unknown as DebugWindow).__map?.pathCount ?? 0),
    ]);
    expect(afterConfirmPaths).toEqual([initialCounts.paths + 1, initialCounts.paths + 1]);

    // 2. Guest places a tree/scenery under 300 ms latency -> immediate 0 ms local visual -> seamless reconciliation!
    const treeTile = tiles[2]!;
    await guest.evaluate(
      ({ x, y, item }) => {
        (window as unknown as DebugWindow).__sim?.command({ type: 'placeScenery', x, y, item });
      },
      { x: treeTile.x, y: treeTile.y, item: SceneryItem.OakTree },
    );
    const preAckScenery = await guest.evaluate(() => {
      const w = window as unknown as DebugWindow;
      return {
        scenery: w.__map?.sceneryCount ?? 0,
        pending: w.__room?.pendingOptimisticCount ?? 0,
      };
    });
    const hostPreScenery = await host.evaluate(
      () => (window as unknown as DebugWindow).__map?.sceneryCount ?? 0,
    );
    expect(preAckScenery.scenery).toBe(initialCounts.scenery + 1);
    expect(preAckScenery.pending).toBe(1);
    expect(hostPreScenery).toBe(initialCounts.scenery);

    await expect
      .poll(async () =>
        host.evaluate(() => (window as unknown as DebugWindow).__map?.sceneryCount ?? 0),
      )
      .toBe(initialCounts.scenery + 1);
    await expect
      .poll(async () =>
        guest.evaluate(
          () => (window as unknown as DebugWindow).__room?.pendingOptimisticCount ?? -1,
        ),
      )
      .toBe(0);
    const guestPostScenery = await guest.evaluate(
      () => (window as unknown as DebugWindow).__map?.sceneryCount ?? 0,
    );
    expect(guestPostScenery).toBe(initialCounts.scenery + 1);

    // 3. Refused command rollback: Host places a tree on conflictTile while outbound sync is delayed 450 ms,
    //    then Guest places a path on that same tile -> Guest shows optimistic path at 0 ms -> Host refuses -> Guest rolls back cleanly!
    const conflictTile = tiles[4]!;
    await host.evaluate(() => {
      (window as unknown as DebugWindow).__mpLatencyMs = 450;
    });
    await host.evaluate(
      ({ x, y, item }) => {
        (window as unknown as DebugWindow).__sim?.command({ type: 'placeScenery', x, y, item });
      },
      { x: conflictTile.x, y: conflictTile.y, item: SceneryItem.OakTree },
    );
    await expect
      .poll(async () =>
        host.evaluate(() => (window as unknown as DebugWindow).__map?.sceneryCount ?? 0),
      )
      .toBe(initialCounts.scenery + 2);

    // Guest hasn't received Host's tree yet -> places path on conflictTile -> immediate optimistic path!
    await guest.evaluate(
      ({ x, y }) => {
        (window as unknown as DebugWindow).__sim?.command({ type: 'placePath', x, y });
      },
      { x: conflictTile.x, y: conflictTile.y },
    );
    const optimisticConflict = await guest.evaluate(() => {
      const w = window as unknown as DebugWindow;
      return {
        paths: w.__map?.pathCount ?? 0,
        pending: w.__room?.pendingOptimisticCount ?? 0,
      };
    });
    expect(optimisticConflict.paths).toBe(initialCounts.paths + 2);
    expect(optimisticConflict.pending).toBe(1);

    // Once Host refuses and replies, Guest rolls back cleanly to initialCounts.paths + 1!
    await expect
      .poll(
        async () =>
          guest.evaluate(() => ({
            paths: (window as unknown as DebugWindow).__map?.pathCount ?? 0,
            pending: (window as unknown as DebugWindow).__room?.pendingOptimisticCount ?? -1,
          })),
        { timeout: 5_000 },
      )
      .toEqual({ paths: initialCounts.paths + 1, pending: 0 });

    expect(consoleErrors).toEqual([]);
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});
