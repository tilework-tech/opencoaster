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

test('hosts any scenario from Title Screen picker, syncs scenario metadata & objective to Guest, and shares live building', async ({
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
  const errors: string[] = [];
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
    const guest = await guestContext.newPage();
    for (const page of [host, guest]) {
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
    }

    // 1. Host opens Multiplayer from Title Screen and sees all 27 scenarios + Sandbox in the park selector.
    await host.goto('./');
    await host.getByRole('button', { name: 'Multiplayer' }).click();
    const hostDialog = host.getByRole('dialog', { name: 'Multiplayer' });
    const parkSelect = hostDialog.getByLabel('Park to host');
    await expect(parkSelect).toBeVisible();
    const optionCount = await parkSelect.locator('option').count();
    expect(optionCount).toBeGreaterThanOrEqual(28); // 27 scenarios + Sandbox

    await parkSelect.selectOption('scenario:emerald-lakefront');
    await expect(hostDialog.locator('.mp-park-summary')).toContainText('320 guests');
    await hostDialog.getByRole('button', { name: 'Host game' }).click();

    const codeLocator = hostDialog.locator('.mp-room-code');
    await expect(codeLocator).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
    const roomCode = (await codeLocator.textContent())!.trim();
    await expect(hostDialog.locator('.mp-active-park-name')).toHaveText('Emerald Lakefront');
    await expect(hostDialog.locator('.mp-relay-status')).toContainText('Live', {
      timeout: 15_000,
    });

    // 2. Guest joins via ?join=CODE in a separate browser context.
    await guest.goto(`./?join=${roomCode}`);
    await expect(guest.locator('.game-toolbar')).toBeVisible({ timeout: 25_000 });
    await expect(guest.getByRole('dialog', { name: 'Multiplayer' })).toBeHidden();
    await expect(hostDialog.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(2);
    await hostDialog.getByRole('button', { name: 'Close' }).click();

    // Verify toolbar Multiplayer button shows the live badge on both Host and Guest.
    await expect(host.locator('.toolbar-button[data-action="multiplayer"]')).toHaveAttribute(
      'data-badge',
      'live',
    );
    await expect(guest.locator('.toolbar-button[data-action="multiplayer"]')).toHaveAttribute(
      'data-badge',
      'live',
    );

    // 3. Verify Guest sees exact scenario name, objective, pre-built rides, and cash.
    await expect(guest.locator('.objective-strip')).toContainText('Emerald Lakefront');
    await expect(guest.locator('.objective-strip')).toContainText('320 guests');
    await expect(guest.locator('.objective-strip')).toContainText('600');
    const hostCash = await hudCashCents(host);
    await expect.poll(() => hudCashCents(guest)).toBe(hostCash);

    await toolbarTool(guest, 'Park');
    const parkWindow = guest.locator('.ui-window[data-panel="park"]');
    await expect(parkWindow).toBeVisible();
    await parkWindow.getByRole('tab', { name: 'Objectives' }).click();
    await expect(parkWindow).toContainText('Park: Emerald Lakefront');
    await expect(parkWindow).toContainText('320 guests');
    await parkWindow.getByRole('tab', { name: 'View' }).click();
    // Emerald Lakefront starts with multiple pre-built rides (Wooden Coaster, Log Flume, Harbor Boat Hire, etc.).
    const rideCount = await guest.evaluate(
      () =>
        (window as unknown as { __snapshot?: { park: { rides: number } } }).__snapshot?.park
          .rides ?? 0,
    );
    expect(rideCount).toBeGreaterThanOrEqual(3);
    await parkWindow.getByRole('button', { name: 'Close Park' }).click();

    // 4. Pause host so ticket revenue doesn't race the cash assertion, then Guest places a footpath
    //    in Emerald Lakefront and verifies shared cash updates on both Host and Guest!
    await host.locator('.game-toolbar').getByRole('button', { name: 'Pause', exact: true }).click();
    const scenario = parseScenarioFile(
      JSON.parse(
        await readFile(
          new URL('../src/sim/scenario/scenarios/emerald-lakefront.json', import.meta.url),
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
    const map = extractMapData(world.map);
    const [cx, cy] = scenarioOpeningPosition(
      { ...map, entranceX: world.park.entranceX, entranceY: world.park.entranceY },
      0,
    );
    const canvas = (await guest.locator('#game').boundingBox())!;
    const projected = new Float64Array(2);
    const screenFor = (tx: number, ty: number) => {
      const idx = world.map.index(tx, ty);
      const slope = world.map.slope[idx]!;
      const raised = (slope & 1) + ((slope >> 1) & 1) + ((slope >> 2) & 1) + ((slope >> 3) & 1);
      project(
        (tx + 0.5) * TILE_UNITS,
        (ty + 0.5) * TILE_UNITS,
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
    let chosen: { x: number; y: number; sx: number; sy: number } | null = null;
    for (const seed of [
      { x: world.park.entranceX + 4, y: world.park.entranceY - 6 },
      { x: world.park.entranceX - 4, y: world.park.entranceY - 6 },
      { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) },
    ]) {
      for (const candidate of findBuildableRun(world, 6, seed)) {
        const pt = screenFor(candidate.x, candidate.y);
        if (pt.x > 460 && pt.x < canvas.width - 120 && pt.y > 160 && pt.y < canvas.height - 120) {
          chosen = { x: candidate.x, y: candidate.y, sx: pt.x, sy: pt.y };
          break;
        }
      }
      if (chosen) break;
    }
    expect(chosen).not.toBeNull();
    await expect.poll(() => hudCashCents(guest)).toBe(await hudCashCents(host));
    const beforeCash = await hudCashCents(host);
    await toolbarTool(guest, 'Footpaths');
    await guest.mouse.move(chosen!.sx, chosen!.sy);
    await expect(guest.locator('.path-ghost-ok')).toHaveAttribute('data-x', String(chosen!.x));
    await guest.mouse.click(chosen!.sx, chosen!.sy);
    await expect.poll(() => hudCashCents(host)).toBe(beforeCash - 1_000);
    await expect.poll(() => hudCashCents(guest)).toBe(beforeCash - 1_000);

    expect(errors).toEqual([]);
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});

test('launches a scenario directly into Multiplayer hosting via Scenario Picker Host Co-op button', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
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
      .getByRole('button', { name: 'Starter Park' })
      .click();
    await host
      .locator('.scenario-preview-panel')
      .getByRole('button', { name: 'Host Co-op' })
      .click();

    const hostDialog = host.getByRole('dialog', { name: 'Multiplayer' });
    await expect(hostDialog).toBeVisible();
    await expect(hostDialog.locator('.mp-active-park-name')).toHaveText('Starter Park');
    const codeLocator = hostDialog.locator('.mp-room-code');
    await expect(codeLocator).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
    const roomCode = (await codeLocator.textContent())!.trim();
    await expect(hostDialog.locator('.mp-relay-status')).toContainText('Live', {
      timeout: 15_000,
    });

    const guest = await guestContext.newPage();
    await guest.goto(`./?join=${roomCode}`);
    await expect(guest.locator('.game-toolbar')).toBeVisible({ timeout: 25_000 });
    await expect(guest.locator('.objective-strip')).toContainText('Starter Park');
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});
