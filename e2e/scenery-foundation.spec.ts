import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, toolbarAction } from './support/park';
import { serialize } from '../src/save/save';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from '../src/sim/map/scenery';
import { createRide } from '../src/sim/rides/ride-operations';
import { RideType } from '../src/sim/rides/ride-types';
import { worldToScreen } from '../src/render/projection';

const TARGET = { x: 23, y: 25 };
const SCENERY = [
  [22, 18, 'dune-archive-pyramid', 0],
  [23, 17, 'tree-palm', 0],
  [23, 21, 'garden-statue', 0],
  [23, 22, 'wooden-fence', 1],
  [23, 23, 'flower-urn', 0],
  [23, 24, 'stone-fence', 1],
] as const;

function hillsidePark() {
  const world = flatWorld(48);
  const { map } = world;
  // One level of rise over a continuous band. The pyramid straddles the lip in both directions.
  for (let y = 0; y <= map.height; y++)
    for (let x = 0; x <= 23; x++) map.vertexHeights[map.vertexIndex(x, y)] = 5;
  for (let tile = 0; tile < map.width * map.height; tile++) map.refreshTile(tile);
  for (const [x, y, sprite, facing] of SCENERY) {
    const item = SCENERY_CATALOG.find((piece) => piece.sprite === sprite)!;
    expect(placeScenery(map, x, y, item.id, facing), item.name).toBe(true);
  }
  expect(createRide(world, RideType.FoodStall, 23, 26, 0)).toBeGreaterThanOrEqual(0);
  return world;
}

// Run with PROOF_DIR to collect screenshots. BASELINE_URL renders the same saved park before the
// change. The normal test run checks the actual placement tool and the saved result in each backend.
for (const renderer of ['WebGL2', 'Canvas2D']) {
  test(`@art-review hillside scenery and a live placement ghost in ${renderer}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((canvasOnly) => {
      localStorage.setItem('opencoaster-option-gridlines', 'false');
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
      if (!canvasOnly) return;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        if (type.startsWith('webgl')) return null;
        return getContext.call(this, type as '2d', ...(args as []));
      } as typeof HTMLCanvasElement.prototype.getContext;
    }, renderer === 'Canvas2D');
    await page.goto(process.env.BASELINE_URL ?? '/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer, { timeout: 45_000 });
    const world = hillsidePark();
    await importWorld(page, serialize(world));
    await toolbarAction(page, 'Pause');
    await expect.poll(() => page.evaluate(() => window.__map.sceneryCount)).toBe(SCENERY.length);

    const capture = async (
      name: string,
      clip: { x: number; y: number; width: number; height: number },
    ) => {
      const filename = `${renderer.toLowerCase()}-${name}.png`;
      const path = process.env.PROOF_DIR
        ? `${process.env.PROOF_DIR}/${filename}`
        : testInfo.outputPath(filename);
      await mkdir(dirname(path), { recursive: true });
      await page.screenshot({ path, clip });
    };
    const rotate = page
      .locator('.game-toolbar')
      .getByRole('button', { name: 'Rotate right', exact: true });
    for (let view = 0; view < 4; view++) {
      if (view > 0) await rotate.click();
      await expect.poll(() => page.evaluate(() => window.__camera.rotation)).toBe(view);
      await centerCameraOn(page, world, { x: 23, y: 21 }, 2.5);
      await page.evaluate(() => (window.__camera.y -= 24));
      await page.waitForTimeout(view === 0 ? 2500 : 500);
      await capture(`view-${view}`, { x: 130, y: 72, width: 1180, height: 750 });
    }
    await rotate.click();
    await expect.poll(() => page.evaluate(() => window.__camera.rotation)).toBe(0);
    await toolbarAction(page, 'Scenery');
    await page.getByRole('button', { name: 'Fountains and statues', exact: true }).click();
    await page.getByRole('button', { name: /^Garden Statue,/i }).click();
    const zoom = 3;
    const [x, y] = worldToScreen(TARGET.x + 0.5, TARGET.y + 0.5, 4.5, 0, world.map);
    await page.evaluate(
      ([x, y, zoom]) => Object.assign(window.__camera, { x, y, zoom }),
      [x - 180 / zoom, y, zoom],
    );
    await page.mouse.move(900, 450);
    const label = page.locator('.placement-label');
    await expect(label).toContainText('Garden statue');
    await expect(label).toHaveAttribute('data-tone', 'ok');
    await page.waitForTimeout(1000);
    await capture('ghost', { x: 700, y: 250, width: 480, height: 420 });

    await page.mouse.click(900, 450);
    await expect
      .poll(() =>
        page.evaluate(({ x, y }) => {
          const m = window.__map;
          for (let row = 0; row < m.sceneryCount * 5; row += 5)
            if (m.sceneryElements[row] === x && m.sceneryElements[row + 1] === y)
              return [m.sceneryElements[row + 2], m.sceneryElements[row + 4]];
          return [];
        }, TARGET),
      )
      .toEqual([5, SceneryItem.GardenStatue]);
  });
}
