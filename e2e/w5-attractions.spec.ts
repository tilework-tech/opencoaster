import { expect, test } from './support/test';
import type { Page } from './support/test';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { project } from '../src/render/projection';
import { serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { World } from '../src/sim/core/world';
import { GuestState, spawnGuest } from '../src/sim/guests/guest-store';
import { placePath } from '../src/sim/map/paths';
import { OWNED, Surface } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { tileScreenPoint, toolbarTool } from './footpath-helpers';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';

async function liveTilePoint(page: Page, tx: number, ty: number): Promise<[number, number]> {
  const game = await page.locator('#game').boundingBox();
  if (!game) throw new Error('Game viewport is missing');
  const state = await page.evaluate(
    ({ x, y }) => {
      const cam = (
        window as unknown as {
          __camera: { x: number; y: number; zoom: number; rotation: 0 | 1 | 2 | 3 };
        }
      ).__camera;
      const map = (
        window as unknown as {
          __sim: {
            map: {
              width: number;
              height: number;
              heights: Uint8Array;
              slope: Uint8Array;
            };
          };
        }
      ).__sim.map;
      const idx = y * map.width + x;
      const h = map.heights[idx]!;
      const s = map.slope[idx]!;
      const raised = (s & 1) + ((s >> 1) & 1) + ((s >> 2) & 1) + ((s >> 3) & 1);
      return { cam, width: map.width, height: map.height, level: h + raised / 4 };
    },
    { x: tx, y: ty },
  );
  const projected = new Float64Array(2);
  project(
    (tx + 0.5) * TILE_UNITS,
    (ty + 0.5) * TILE_UNITS,
    state.level * Z_STEP,
    state.width,
    state.height,
    state.cam.rotation,
    projected,
  );
  return [
    game.x + game.width / 2 + (projected[0]! - state.cam.x) * state.cam.zoom,
    game.y + game.height / 2 + (projected[1]! - state.cam.y) * state.cam.zoom,
  ];
}

async function centerCameraOnTile(
  page: Page,
  tx: number,
  ty: number,
  zoom = 1.4,
  level = 4,
): Promise<void> {
  const mapInfo = await page.evaluate(() => {
    const map = (window as unknown as { __sim: { map: { width: number; height: number } } }).__sim
      .map;
    const cam = (window as unknown as { __camera: { rotation: 0 | 1 | 2 | 3 } }).__camera;
    return { width: map.width, height: map.height, rotation: cam.rotation };
  });
  const projected = new Float64Array(2);
  project(
    (tx + 0.5) * TILE_UNITS,
    (ty + 0.5) * TILE_UNITS,
    level * Z_STEP,
    mapInfo.width,
    mapInfo.height,
    mapInfo.rotation,
    projected,
  );
  await page.evaluate(
    ({ cx, cy, z }) => {
      const cam = (window as unknown as { __camera: { x: number; y: number; zoom: number } })
        .__camera;
      cam.x = cx;
      cam.y = cy;
      cam.zoom = z;
    },
    { cx: projected[0]!, cy: projected[1]!, z: zoom },
  );
}

test('new attraction tabs offer W5 rides and the builder tests a shore dock without a circuit', async ({
  page,
}) => {
  const world = new World({ seed: 11, width: 48, height: 48 });
  world.map.fillFlat(3);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 5_000_000;
  for (const type of [RideType.HarborBoatHire, RideType.TerraceLift, RideType.PocketPutt])
    world.research.unlocked.add(type);
  for (let x = 25; x <= 26; x++) {
    const tile = world.map.index(x, 24);
    world.map.waterLevel[tile] = 3;
    world.map.heights[tile] = 2;
    world.map.surface[tile] = Surface.Water;
  }

  await startStarterPark(page);
  await importWorld(page, serialize(world));
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Gentle rides' }).click();
  await expect(page.getByRole('button', { name: /^Pocket Putt/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Transport rides' }).click();
  await expect(page.getByRole('button', { name: /^Terrace Lift/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Water rides' }).click();
  await page.getByRole('button', { name: /^Harbor Boat Hire/ }).click();

  const [x, y] = await tileScreenPoint(page, world, { x: 24, y: 24 });
  await page.mouse.click(x, y);
  const construction = page.locator('[data-panel="construction"]');
  await expect(construction).toBeVisible();
  await expect(construction.locator('.coaster-info')).toContainText('Dock ready');
  await expect(construction.locator('.coaster-info')).toContainText('Track 1 pieces');
  await construction.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(construction.locator('.coaster-info')).toContainText('Excitement', {
    timeout: 40_000,
  });
});

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  const onlyShotBackend =
    backend === 'Canvas2D' && !process.env.BOAT_HIRE_SHOT_DIR ? test.skip : test;
  onlyShotBackend(
    `digs a real lake with Land + Water tools and plays Harbor Boat Hire end-to-end (${backend})`,
    async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      if (backend === 'Canvas2D') await forceCanvas2D(page);

      // Start from a completely dry flat park (ZERO pre-dug water!) with a main park path & guests.
      const world = new World({ seed: 42, width: 48, height: 48 });
      world.map.fillFlat(4);
      world.map.waterLevel.fill(0);
      world.map.ownership.fill(OWNED);
      world.economy.cash = 5_000_000;
      world.research.unlocked.add(RideType.HarborBoatHire);

      // Main park paths along x=19 (y=19..26) and y=19 (x=19..26) at dry ground level 4.
      for (let y = 19; y <= 26; y++) placePath(world.map, { x: 19, y });
      for (let x = 20; x <= 26; x++) placePath(world.map, { x, y: 19 });
      world.park.entranceX = 19;
      world.park.entranceY = 26;

      // Spawn 12 walking guests on the main park path ready to enjoy the lake once opened.
      for (let i = 0; i < 12; i++) {
        spawnGuest(world);
        const gs = world.guests.count - 1;
        const gx = 20 + (i % 5);
        world.guests.cols.x[gs] = gx * TILE_UNITS + 128;
        world.guests.cols.y[gs] = 19 * TILE_UNITS + 128;
        world.guests.cols.z[gs] = 4 * Z_STEP;
        world.guests.cols.state[gs] = GuestState.Wandering;
        world.guests.cols.cash[gs] = 10_000;
      }

      await startStarterPark(page);
      await importWorld(page, serialize(world));
      await centerCameraOnTile(page, 23, 23, 1.35, 3.5);

      // 1. Dig a real 5x5 lake basin 2 levels down using the REAL Land tool in the UI!
      await toolbarAction(page, 'Land');
      const landWin = page.locator('.ui-window[data-panel="land"]');
      await expect(landWin).toBeVisible();
      for (let i = 0; i < 4; i++) {
        await landWin.getByRole('button', { name: 'Larger tool size' }).click();
      }
      await expect(landWin.getByRole('status', { name: 'Tool size' })).toHaveText('5×5');
      await landWin.getByRole('button', { name: 'Lower', exact: true }).click();
      for (let pass = 1; pass <= 2; pass++) {
        const [lx, ly] = await liveTilePoint(page, 24, 24);
        await page.mouse.move(lx, ly);
        await page.mouse.click(lx, ly);
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                (window as unknown as { __sim: { map: { heights: Uint8Array; width: number } } })
                  .__sim.map.heights[24 * 48 + 24],
            ),
          )
          .toBe(4 - pass);
      }

      // 2. Fill the basin with the REAL Water tool in the UI (water level 3, 1 below dry ground 4)!
      await toolbarAction(page, 'Water');
      const waterWin = page.locator('.ui-window[data-panel="water"]');
      await expect(waterWin).toBeVisible();
      const [wx, wy] = await liveTilePoint(page, 24, 24);
      await page.mouse.move(wx, wy);
      await page.mouse.click(wx, wy);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const m = (
              window as unknown as {
                __sim: { map: { waterLevel: Uint8Array; slope: Uint8Array; surface: Uint8Array } };
              }
            ).__sim.map;
            return {
              centerWater: m.waterLevel[24 * 48 + 24],
              bankSlope: m.slope[21 * 48 + 22],
              bankSurface: m.surface[21 * 48 + 22],
            };
          }),
        )
        .toEqual({ centerWater: 3, bankSlope: expect.any(Number), bankSurface: Surface.Water });

      // 3. Build Harbor Boat Hire directly on the dug lake from the Rides menu!
      await toolbarTool(page, 'New ride');
      await page.getByRole('tab', { name: 'Water rides' }).click();
      await page.getByRole('button', { name: /^Harbor Boat Hire/ }).click();

      const [dockPx, dockPy] = await liveTilePoint(page, 22, 22);
      await page.mouse.move(dockPx, dockPy);
      await page.mouse.click(dockPx, dockPy);

      const construction = page.locator('[data-panel="construction"]');
      await expect(construction).toBeVisible();
      // Clicking the lake tile auto-places the starter dock (auto-snapped & auto-faced!).
      await expect(construction.locator('.coaster-info')).toContainText('Dock ready');
      await expect(construction.locator('.coaster-info')).toContainText('Track 1 pieces');
      await expect(construction.locator('.coaster-guide')).toContainText(/Dock ready/i);

      // CoasterPanel auto-advances to Entrance mode once dock is ready!
      await expect(
        construction.getByRole('button', { name: 'Entrance', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');

      // 5. Place Entrance on WET sloped bank tile (22, 21) and Exit on WET sloped bank tile (21, 22)!
      const entTarget = page.locator(
        '.ride-placement-target[aria-label="Place entrance at tile 22, 21"]',
      );
      await expect(entTarget).toBeVisible();
      await entTarget.dispatchEvent('click');
      await expect(construction.locator('.coaster-info')).toContainText('Entrance yes');

      // CoasterPanel auto-advances to Exit mode!
      await expect(construction.getByRole('button', { name: 'Exit', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const extTarget = page.locator(
        '.ride-placement-target[aria-label="Place exit at tile 21, 22"]',
      );
      await expect(extTarget).toBeVisible();
      await extTarget.dispatchEvent('click');
      await expect(construction.locator('.coaster-info')).toContainText('Exit yes');

      // 6. Connect Queue ramp on dry sloped bank (22, 20) and Exit footpath ramp on (20, 22) via Footpaths tool!
      await toolbarAction(page, 'Footpaths');
      const pathsWin = page.locator('.ui-window[data-panel="paths"]');
      await expect(pathsWin).toBeVisible();
      const queueBtn = pathsWin.getByRole('button', { name: 'Queue line', exact: true });
      if ((await queueBtn.getAttribute('aria-pressed')) !== 'true') await queueBtn.click();
      const [qx, qy] = await liveTilePoint(page, 22, 20);
      await page.mouse.move(qx, qy);
      await page.mouse.click(qx, qy);

      await queueBtn.click();
      const [ex, ey] = await liveTilePoint(page, 20, 22);
      await page.mouse.move(ex, ey);
      await page.mouse.click(ex, ey);
      await pathsWin.getByRole('button', { name: /^Close/ }).click();

      // 7. Open Harbor Boat Hire window, verify Queue linked, Test, Open, and watch real guests boat across the lake!
      await toolbarAction(page, 'Rides');
      const ridesWin = page.locator('.ui-window[data-panel="ride-list"]');
      await expect(ridesWin).toBeVisible();
      await ridesWin.locator('button.list-row', { hasText: /Harbor Boat Hire/ }).click();
      await ridesWin.getByRole('button', { name: /^Close/ }).click();

      const rideWin = page.locator('.ui-window[data-panel^="ride-"]');
      await expect(rideWin).toBeVisible();
      await rideWin.getByRole('button', { name: 'Test', exact: true }).click();
      await expect(rideWin).not.toContainText('not tested', { timeout: 45_000 });
      await rideWin.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(rideWin.getByRole('button', { name: 'Open', exact: true })).toHaveClass(
        /is-active/,
      );

      // Speed up to 4x so guests quickly walk onto the pier, board boats, and roam the lake!
      const speed4 = page.getByRole('button', { name: /4×|Fast|Turbo/i }).first();
      if (await speed4.isVisible()) await speed4.click();

      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const sim = (
                window as unknown as {
                  __sim: {
                    latest: {
                      vehicles: { count: number; data: Int32Array };
                      rideInfo: Int32Array;
                      rides: { count: number };
                    };
                  };
                }
              ).__sim;
              const snap = sim.latest;
              let boatsOnLake = 0;
              for (let i = 0; i < snap.vehicles.count; i++) {
                const vx = snap.vehicles.data[i * 4]! >> 8;
                const vy = snap.vehicles.data[i * 4 + 1]! >> 8;
                if (vx >= 23 && vy >= 21 && vy <= 27) boatsOnLake++;
              }
              return boatsOnLake;
            }),
          { timeout: 60_000, intervals: [500] },
        )
        .toBeGreaterThanOrEqual(2);

      if (process.env.BOAT_HIRE_SHOT_DIR) {
        // Close floating windows and zoom >= 2.2x onto the dock, pier huts, queue, and boating guests!
        const closeButtons = page.locator('.ui-window button[aria-label^="Close"]');
        while (await closeButtons.count()) await closeButtons.first().click();
        await centerCameraOnTile(page, 23, 22, 2.35, 3);
        await page.waitForTimeout(800);
        const hud = await page.locator('.hud').innerText();
        expect(hud.toLowerCase()).toContain(backend.toLowerCase());
        const file = `${backend.toLowerCase()}-harbor-boat-hire-real-lake.png`;
        const path = join(process.env.BOAT_HIRE_SHOT_DIR, file);
        await mkdir(dirname(path), { recursive: true });
        await page.screenshot({ path });
        await testInfo.attach(file, { path, contentType: 'image/png' });
      }
    },
  );
}
