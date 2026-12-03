import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import {
  centreOnTile,
  startStarterPark,
  starterScenario,
  toolbarAction,
} from '../e2e/support/park';

const PIXEL_NEIGHBOURS = [-1, 1, 0, 0] as const;
const PIXEL_ROW_OFFSETS = [0, 0, -1, 1] as const;

async function assertTerrainPixels(canvasScreenshot: Buffer): Promise<void> {
  const { data, info } = await sharp(canvasScreenshot)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const seen = new Uint8Array(info.width * info.height);
  const queue = new Uint32Array(info.width * info.height);
  let waterPixels = 0;
  let largestWaterRegion = 0;
  let clearColorPixels = 0;
  for (let pixel = 0; pixel < seen.length; pixel++) {
    const offset = pixel * info.channels;
    const red = data[offset]!;
    const green = data[offset + 1]!;
    const blue = data[offset + 2]!;
    if (Math.abs(red - 15) <= 2 && Math.abs(green - 20) <= 2 && Math.abs(blue - 26) <= 2)
      clearColorPixels++;
    if (blue > red + 45 && green > red + 25 && blue > green + 4) waterPixels++;
  }
  for (let start = 0; start < seen.length; start++) {
    const offset = start * info.channels;
    if (
      seen[start] ||
      data[offset + 2]! <= data[offset]! + 45 ||
      data[offset + 1]! <= data[offset]! + 25 ||
      data[offset + 2]! <= data[offset + 1]! + 4
    )
      continue;
    let read = 0;
    let write = 0;
    queue[write++] = start;
    seen[start] = 1;
    while (read < write) {
      const pixel = queue[read++]!;
      for (let direction = 0; direction < PIXEL_NEIGHBOURS.length; direction++) {
        const xOffset = PIXEL_NEIGHBOURS[direction]!;
        const yOffset = PIXEL_ROW_OFFSETS[direction]!;
        const x = pixel % info.width;
        const y = Math.floor(pixel / info.width);
        if (
          (xOffset < 0 && x === 0) ||
          (xOffset > 0 && x === info.width - 1) ||
          (yOffset < 0 && y === 0) ||
          (yOffset > 0 && y === info.height - 1)
        )
          continue;
        const neighbour = pixel + yOffset * info.width + xOffset;
        if (seen[neighbour]) continue;
        const neighbourOffset = neighbour * info.channels;
        if (
          data[neighbourOffset + 2]! <= data[neighbourOffset]! + 45 ||
          data[neighbourOffset + 1]! <= data[neighbourOffset]! + 25 ||
          data[neighbourOffset + 2]! <= data[neighbourOffset + 1]! + 4
        )
          continue;
        seen[neighbour] = 1;
        queue[write++] = neighbour;
      }
    }
    largestWaterRegion = Math.max(largestWaterRegion, write);
  }
  expect(clearColorPixels).toBeLessThan(500);
  expect(waterPixels).toBeGreaterThan(10_000);
  expect(largestWaterRegion / waterPixels).toBeGreaterThan(0.5);
}

test('captures the WebGL2 starter park terrain', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await startStarterPark(page);
  await expect(page.locator('.hud')).toContainText('WebGL2', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Close Park' }).click();
  await page.getByRole('button', { name: 'Game options' }).click();
  await page.getByRole('tab', { name: 'Display' }).click();
  const gridlines = page.getByRole('checkbox', { name: 'Gridlines' });
  await expect(gridlines).not.toBeChecked();
  await page.getByRole('button', { name: 'Game options' }).click();
  const pause = page.getByRole('button', { name: 'Pause' });
  if (await pause.isVisible()) await pause.click();
  const lake = starterScenario.terrain?.lakes[0];
  if (!lake) throw new Error('Starter Park needs a lake for the terrain smoke test');
  await centreOnTile(
    page,
    Math.floor((lake.x * starterScenario.mapWidth) / 100),
    Math.floor((lake.y * starterScenario.mapHeight) / 100),
  );
  for (let i = 0; i < 4; i++) await toolbarAction(page, 'Zoom in');
  await page.screenshot({ path: testInfo.outputPath('terrain-starter-before.png') });
  const terrainCanvas = page.locator('#game');
  const withoutGridlines = await terrainCanvas.screenshot();
  await assertTerrainPixels(withoutGridlines);
  await page.getByRole('button', { name: 'Game options' }).click();
  await page.getByRole('tab', { name: 'Display' }).click();
  await gridlines.check();
  await expect(gridlines).toBeChecked();
  await page.getByRole('button', { name: 'Game options' }).click();
  await page.waitForTimeout(100);
  const withGridlines = await terrainCanvas.screenshot({
    path: testInfo.outputPath('terrain-starter-gridlines.png'),
  });
  const beforePixels = await sharp(withoutGridlines).removeAlpha().raw().toBuffer();
  const afterPixels = await sharp(withGridlines).removeAlpha().raw().toBuffer();
  let changedPixels = 0;
  for (let offset = 0; offset < beforePixels.length; offset += 3) {
    if (
      Math.abs(beforePixels[offset]! - afterPixels[offset]!) > 2 ||
      Math.abs(beforePixels[offset + 1]! - afterPixels[offset + 1]!) > 2 ||
      Math.abs(beforePixels[offset + 2]! - afterPixels[offset + 2]!) > 2
    )
      changedPixels++;
  }
  expect(changedPixels).toBeGreaterThan(500);
  await page.getByRole('button', { name: 'Game options' }).click();
  await page.getByRole('tab', { name: 'Display' }).click();
  await gridlines.uncheck();
  await page.getByRole('button', { name: 'Game options' }).click();

  await page.getByRole('button', { name: 'Footpaths' }).click();
  const pathSurfaces = page.getByRole('group', { name: 'Footpath surface' });
  await expect(pathSurfaces.getByRole('button')).toHaveText(['Tarmac', 'Crazy paving', 'Dirt']);
  await expect(pathSurfaces.getByRole('button', { name: 'Tarmac', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await pathSurfaces.getByRole('button', { name: 'Dirt', exact: true }).click();
  await expect(page.locator('.tool-status')).toHaveText('Surface: Dirt.');
  await page.getByRole('button', { name: 'Scenery', exact: true }).click();
  const sceneryCategory = page.getByRole('group', { name: 'Scenery category' });
  await sceneryCategory.getByRole('button', { name: 'Flowers and planting', exact: true }).click();
  await expect(
    page.getByRole('group', { name: 'Scenery item' }).getByRole('button', { name: /^Flower bed,/ }),
  ).toBeVisible();
});
