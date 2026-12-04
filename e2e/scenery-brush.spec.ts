import { expect, test } from './support/test';
import { changedArea, takeShot } from './support/shots';
import { World } from '../src/sim/core/world';
import { SCENERY_BY_ID, SceneryItem } from '../src/sim/map/scenery';
import { OWNED } from '../src/sim/map/tile-map';
import { serialize } from '../src/save/save';
import {
  centerCameraOn,
  hudCashCents,
  startStarterPark,
  tileScreenPoint,
  toolbarTool,
} from './footpath-helpers';

for (const backend of ['WebGL2', 'Canvas2D']) {
  test(`scenery brush previews and paints foliage and flower beds (${backend})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(150_000);
    if (backend === 'Canvas2D')
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type.startsWith('webgl')) return null;
          return Reflect.apply(getContext, this, [type, ...args]);
        } as typeof HTMLCanvasElement.prototype.getContext;
      });
    const world = new World({ seed: 5, width: 48, height: 48 });
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 5_000_000;
    await startStarterPark(page);
    await toolbarTool(page, 'Save / Load');
    await page.getByRole('button', { name: 'Import save file' }).click();
    await page.locator('.save-menu input[type="file"]').setInputFiles({
      name: 'scenery-brush.ocsave',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(serialize(world)),
    });
    await expect(page.locator('.save-menu')).toBeHidden();
    await expect(page.locator('.hud')).toContainText(backend);
    await expect.poll(() => hudCashCents(page)).toBe(world.economy.cash);
    await toolbarTool(page, 'Pause');
    const anchor = { x: 22, y: 22 };
    await centerCameraOn(page, world, anchor, 1);
    await toolbarTool(page, 'Scenery');
    const size = page.getByRole('combobox', { name: 'Scenery brush size' });
    await expect(size).toBeInViewport();
    await expect(size).toHaveValue('1');
    await size.selectOption('3');
    const [x, y] = await tileScreenPoint(page, world, anchor);
    const [farX, farY] = await tileScreenPoint(page, world, { x: 23, y: 21 });
    const region = {
      x: Math.round(farX - 18),
      y: Math.round(farY - 43),
      width: 36,
      height: 42,
    };
    const before = await hudCashCents(page);
    const baseline = await takeShot(page, region);
    await page.mouse.move(x, y);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, region), region), {
        timeout: 20_000,
      })
      .toBeGreaterThan(30);
    expect(await hudCashCents(page)).toBe(before);
    const previewPath = testInfo.outputPath(`scenery-brush-preview-${backend}.png`);
    await page.screenshot({ path: previewPath });
    await testInfo.attach('Scenery brush preview', { path: previewPath, contentType: 'image/png' });

    await page.mouse.move(20, 20);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, region), region), {
        timeout: 20_000,
      })
      .toBeLessThan(30);

    const [toX, toY] = await tileScreenPoint(page, world, { x: 26, y: 22 });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(toX, toY);
    await page.mouse.up();
    const afterTrees = before - 21 * SCENERY_BY_ID[SceneryItem.OakTree].priceCents;
    await expect.poll(() => hudCashCents(page)).toBe(afterTrees);

    await page.getByRole('tab', { name: 'Flower beds' }).click();
    await page.getByRole('combobox', { name: 'Scenery brush size' }).selectOption('2');
    const [flowersX, flowersY] = await tileScreenPoint(page, world, { x: 23, y: 25 });
    await page.mouse.click(flowersX, flowersY);
    await expect.poll(() => hudCashCents(page)).toBe(afterTrees - 1_200);

    await toolbarTool(page, 'Zoo tools');
    await page.getByRole('button', { name: 'Habitat features', exact: true }).click();
    const habitat = page.getByRole('group', { name: 'Habitat features', exact: true });
    await habitat.getByRole('button', { name: /^Broadleaf fern,/i }).click();
    await habitat.getByLabel('Scenery brush size').selectOption('2');
    const [habitatX, habitatY] = await tileScreenPoint(page, world, { x: 18, y: 22 });
    await page.mouse.click(habitatX, habitatY);
    await expect
      .poll(() => hudCashCents(page))
      .toBe(afterTrees - 1_200 - 4 * SCENERY_BY_ID[SceneryItem.BroadleafFern].priceCents);
    await page.mouse.move(20, 20);
    const plantedPath = testInfo.outputPath(`scenery-brush-planted-${backend}.png`);
    await page.screenshot({ path: plantedPath });
    await testInfo.attach('Scenery brush planting', {
      path: plantedPath,
      contentType: 'image/png',
    });
  });
}
