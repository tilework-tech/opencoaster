import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { scenarioOpeningPosition } from '../src/app/bootstrap/opening-camera';
import { findBuildableRun, hudCashCents, toolbarTool } from '../e2e/footpath-helpers';
import { project } from '../src/render/projection';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { World } from '../src/sim/core/world';
import { prepareScenarioPark } from '../src/sim/scenario/scenario-layout';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { extractMapData } from '../src/worker/map-data';

test('auto-joins via ?join=CODE across separate browser contexts, shares construction, and stays smooth when host tab is backgrounded', async ({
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
  try {
    for (const ctx of [hostContext, guestContext]) {
      await ctx.addInitScript(() => {
        const Connection = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Connection {
          constructor(configuration?: RTCConfiguration) {
            super({ ...configuration, iceServers: [] });
          }
        };
      });
    }

    const host = await hostContext.newPage();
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

    // Wait for at least one public WSS relay to come online before cross-context join.
    await expect(hostDialog.locator('.mp-relay-status')).toContainText('Live', {
      timeout: 15_000,
    });

    // Separate browser context opens 1-click ?join=CODE link (no BroadcastChannel shared -> real WSS signaling!)
    const guest = await guestContext.newPage();
    await guest.goto(`./?join=${roomCode}`);
    await expect(guest.locator('.game-toolbar')).toBeVisible({ timeout: 25_000 });
    await expect(guest.getByRole('dialog', { name: 'Multiplayer' })).toBeHidden();
    await expect(hostDialog.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(2);

    // Second guest in the same browser context joins the SAME room code by typing it (instant BroadcastChannel).
    const guest2 = await hostContext.newPage();
    await guest2.goto('./');
    await guest2.getByRole('button', { name: 'Multiplayer' }).click();
    const guest2Dialog = guest2.getByRole('dialog', { name: 'Multiplayer' });
    await guest2Dialog.getByRole('button', { name: 'Join game' }).click();
    await guest2Dialog.getByRole('textbox', { name: 'Room code' }).fill(roomCode);
    await guest2Dialog.getByRole('button', { name: 'Join Park' }).click();
    await expect(guest2.locator('.game-toolbar')).toBeVisible({ timeout: 15_000 });
    await expect(hostDialog.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(3);
    await hostDialog.getByRole('button', { name: 'Close' }).click();

    // Guest 1 builds a footpath and verifies host cash syncs.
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
    const tiles = findBuildableRun(world, 1, { x: 28, y: 42 });
    const map = extractMapData(world.map);
    const [cx, cy] = scenarioOpeningPosition(
      { ...map, entranceX: world.park.entranceX, entranceY: world.park.entranceY },
      0,
    );
    const beforeCash = await hudCashCents(host);
    await toolbarTool(guest, 'Footpaths');
    const tile = tiles[0]!;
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
    const canvas = (await guest.locator('#game').boundingBox())!;
    const x = canvas.x + canvas.width / 2 + projected[0]! - cx;
    const y = canvas.y + canvas.height / 2 + projected[1]! - cy;
    await guest.mouse.move(x, y);
    await expect(guest.locator('.path-ghost-ok')).toHaveAttribute('data-x', String(tile.x));
    await guest.mouse.click(x, y);
    await expect.poll(() => hudCashCents(host)).toBe(beforeCash - 1_000);
    await expect.poll(() => hudCashCents(guest)).toBe(beforeCash - 1_000);

    // Close Guest 2 so Host only streams to Guest 1 during smoothness measurement.
    await guest2.close();

    // Simulate Host tab backgrounded (visibilityState = 'hidden'):
    // worker-driven sync must keep ticking and streaming smoothly (>8 Hz) instead of pausing/throttling to 1 FPS.
    await host.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await guest.waitForTimeout(300);
    const bgStats = await guest.evaluate(async () => {
      const start = performance.now();
      const revisions = new Set<number>();
      const ticks = new Set<number>();
      await new Promise<void>((resolve) => {
        function sample() {
          const snap = (window as unknown as { __snapshot?: { revision: number; tick: number } })
            .__snapshot;
          if (snap) {
            revisions.add(snap.revision);
            ticks.add(snap.tick);
          }
          if (performance.now() - start >= 1_500) resolve();
          else setTimeout(sample, 16);
        }
        sample();
      });
      const elapsedSec = (performance.now() - start) / 1_000;
      const sim = (window as unknown as { __sim?: { remoteUpdateHz: number } }).__sim;
      return {
        revisions: revisions.size,
        ticks: ticks.size,
        elapsedSec,
        updateHz: sim?.remoteUpdateHz ?? revisions.size / elapsedSec,
      };
    });
    expect(bgStats.ticks).toBeGreaterThan(8);
    expect(bgStats.updateHz).toBeGreaterThan(8);
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});
