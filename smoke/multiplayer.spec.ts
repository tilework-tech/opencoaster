import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { scenarioOpeningPosition } from '../src/app/bootstrap/opening-camera';
import { findBuildableRun, hudCashCents, toolbarTool } from '../e2e/footpath-helpers';
import { project } from '../src/render/projection';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { World } from '../src/sim/core/world';
import { deserialize } from '../src/save/save';
import { prepareScenarioPark } from '../src/sim/scenario/scenario-layout';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { extractMapData } from '../src/worker/map-data';

test('four players share paid construction and a returning player gets the latest park', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () =>
      browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } }),
    ),
  );
  try {
    await Promise.all(
      contexts.map((context) =>
        context.addInitScript(() => {
          const Connection = window.RTCPeerConnection;
          window.RTCPeerConnection = class extends Connection {
            constructor(configuration?: RTCConfiguration) {
              super({ ...configuration, iceServers: [] });
            }
          };
        }),
      ),
    );
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    const [host, ...guests] = pages as [Page, Page, Page, Page];
    await Promise.all(pages.map((page) => page.goto('./')));
    await host.getByRole('button', { name: 'New game' }).click();
    await host
      .locator('.scenario-card')
      .filter({ hasText: 'Starter Park' })
      .getByRole('button', { name: 'Start', exact: true })
      .click();
    await toolbarTool(host, 'Game options');
    await host.getByRole('button', { name: 'Multiplayer' }).click();
    const hostRoom = host.getByRole('dialog', { name: 'Multiplayer' });
    await hostRoom.getByRole('button', { name: 'Host game' }).click();

    const expandManual = async (dialog: ReturnType<Page['getByRole']>) => {
      const details = dialog.locator('details.mp-manual').filter({ visible: true });
      if ((await details.getAttribute('open')) === null) {
        await details.locator('summary').click();
      }
    };

    const connect = async (guest: Page) => {
      await expandManual(hostRoom);
      await hostRoom.getByRole('button', { name: 'Generate invite' }).click();
      await expect(hostRoom.getByLabel('Invite code').filter({ visible: true })).toHaveValue(
        /.{100,}/,
      );
      const invite = await hostRoom
        .getByLabel('Invite code')
        .filter({ visible: true })
        .inputValue();
      expect(invite.length).toBeGreaterThan(100);
      await guest.getByRole('button', { name: 'Multiplayer' }).click();
      const dialog = guest.getByRole('dialog', { name: 'Multiplayer' });
      await dialog.getByRole('button', { name: 'Join game' }).click();
      await expandManual(dialog);
      await dialog.getByLabel('Invite code').filter({ visible: true }).fill(invite);
      await dialog.getByRole('button', { name: 'Generate answer' }).click();
      await expect(dialog.getByLabel('Answer code').filter({ visible: true })).not.toHaveValue('');
      await hostRoom
        .getByLabel('Answer code')
        .filter({ visible: true })
        .fill(await dialog.getByLabel('Answer code').filter({ visible: true }).inputValue());
      await hostRoom.getByRole('button', { name: 'Connect player' }).click();
      await expect(guest.locator('.game-toolbar')).toBeVisible();
      await dialog.getByRole('button', { name: 'Close' }).click();
    };

    for (const guest of guests) await connect(guest);
    await expect(hostRoom.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(4);
    await expect(hostRoom.getByRole('button', { name: 'Generate invite' })).toBeDisabled();
    await test
      .info()
      .attach('four-player-room', { body: await hostRoom.screenshot(), contentType: 'image/png' });
    await hostRoom.getByRole('button', { name: 'Close' }).click();
    await host.getByRole('button', { name: 'Pause', exact: true }).click();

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
    const tiles = findBuildableRun(world, 2, { x: 28, y: 42 });
    const map = extractMapData(world.map);
    const [cx, cy] = scenarioOpeningPosition(
      { ...map, entranceX: world.park.entranceX, entranceY: world.park.entranceY },
      0,
    );
    const before = await hudCashCents(host);

    for (const [i, guest] of guests.slice(0, 2).entries()) {
      await toolbarTool(guest, 'Footpaths');
      const tile = tiles[i]!;
      const index = world.map.index(tile.x, tile.y);
      const projected = new Float64Array(2);
      const slope = world.map.slope[index]!;
      const raisedCorners =
        (slope & 1) + ((slope >> 1) & 1) + ((slope >> 2) & 1) + ((slope >> 3) & 1);
      project(
        (tile.x + 0.5) * TILE_UNITS,
        (tile.y + 0.5) * TILE_UNITS,
        (world.map.heights[index]! + raisedCorners / 4) * Z_STEP,
        map.width,
        map.height,
        0,
        projected,
      );
      const canvas = (await guest.locator('#game').boundingBox())!;
      const x = canvas.x + canvas.width / 2 + projected[0]! - cx;
      const y = canvas.y + canvas.height / 2 + projected[1]! - cy;
      await guest.mouse.move(x, y);
      const ghost = guest.locator('.path-ghost-ok');
      await expect(ghost).toHaveAttribute('data-x', String(tile.x));
      await expect(ghost).toHaveAttribute('data-y', String(tile.y));
      await guest.mouse.click(x, y);
      await expect.poll(() => hudCashCents(host)).toBe(before - (i + 1) * 1_000);
    }
    for (const page of pages) await expect.poll(() => hudCashCents(page)).toBe(before - 2_000);

    const returning = guests[2]!;
    await toolbarTool(returning, 'Game options');
    await returning.getByRole('button', { name: 'Multiplayer' }).click();
    await returning.getByRole('button', { name: 'Leave room' }).click();
    await expect(returning.getByRole('button', { name: 'New game' })).toBeVisible();
    await host.getByRole('button', { name: 'Multiplayer' }).click();
    await expect(hostRoom.getByRole('listitem').filter({ hasText: 'Connected' })).toHaveCount(3);
    await connect(returning);
    await expect.poll(() => hudCashCents(returning)).toBe(before - 2_000);
    await hostRoom.getByRole('button', { name: 'Close' }).click();

    await toolbarTool(host, 'Save / Load');
    const downloaded = host.waitForEvent('download');
    await host.getByRole('button', { name: 'Export save file' }).click();
    const saved = deserialize(new Uint8Array(await readFile((await (await downloaded).path())!)));
    for (const tile of tiles)
      expect(saved.map.pathElement(saved.map.index(tile.x, tile.y), -1)).toBeGreaterThanOrEqual(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
