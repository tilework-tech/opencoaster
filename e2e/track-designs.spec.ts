import { expect, test } from './support/test';
import type { Page } from './support/test';
import { changedArea, takeShot } from './support/shots';
import { Z_PIXELS } from '../src/render/projection';
import { World } from '../src/sim/core/world';
import { OWNED } from '../src/sim/map/tile-map';
import { RIDE_CATALOG, RideType } from '../src/sim/rides/ride-types';
import { serialize } from '../src/save/save';
import { centerCameraOn, startStarterPark, tileScreenPoint, toolbarTool } from './footpath-helpers';

async function openFlatDesignPark(page: Page, unlockCoasters = false): Promise<World> {
  const world = new World({ seed: 5, width: 48, height: 48 });
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.research.unlocked.add(RideType.WoodenCoaster);
  if (unlockCoasters) {
    for (const ride of Object.values(RIDE_CATALOG)) {
      if (ride.category === 'coaster') world.research.unlocked.add(ride.id);
    }
  }
  world.economy.cash = 5_000_000;
  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'flat-park.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await centerCameraOn(page, world, { x: 20, y: 20 }, 1);
  return world;
}

test('a built-in design is placed from the Designs tab and can be saved back as a design', async ({
  page,
}) => {
  const world = await openFlatDesignPark(page);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  // Steel designs need a ride type this park has not researched.
  await expect(page.getByRole('button', { name: /^Build Sky Sprint/ })).toBeHidden();
  const design = page.getByRole('button', { name: /^Build Garden Loop/ });
  await expect(design.locator('svg')).toBeVisible();
  for (const stat of ['Excitement', 'Intensity', 'Nausea']) {
    await expect(design.getByText(stat, { exact: true })).toBeVisible();
  }
  await expect(design).toContainText(/\d+ × \d+ tiles/);
  await expect(design).toContainText(/≈\s*\$/);
  await expect(design).toHaveAttribute('aria-pressed', 'false');
  await design.focus();
  await design.press('Enter');
  await expect(design).toHaveAttribute('aria-pressed', 'true');
  const rotate = page.getByRole('button', { name: 'Rotate design', exact: true });
  await rotate.click();
  await expect(page.locator('.tool-status')).toContainText('Garden Loop turned');
  const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
  await page.mouse.click(x, y);

  await toolbarTool(page, 'Rides');
  const row = page.locator('[data-panel="ride-list"] .list-row').filter({ hasText: 'Wooden' });
  await expect(row).toHaveCount(1);
  await row.click();
  const win = page.locator('[data-panel^="ride-"]').filter({ hasText: 'Wooden' }).last();
  await expect(win.getByText(/Testing|Open/).first()).toBeVisible();

  const download = page.waitForEvent('download');
  await win.getByRole('button', { name: 'Save design' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ocdesign$/);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(1);
});

test('the expanded coaster picker shows completed test ratings for nine more circuits', async ({
  page,
}, testInfo) => {
  const world = await openFlatDesignPark(page, true);
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  const picker = page.getByRole('group', { name: 'New attraction', exact: true });
  const cards = picker.getByRole('button', { name: /^Build / });
  await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(18);
  for (const card of await cards.all()) {
    await expect(card).toContainText('Test ratings');
    for (const stat of ['Excitement', 'Intensity', 'Nausea'])
      await expect(card).toContainText(stat);
  }
  const coaster = picker.getByRole('button', { name: /^Build Ochre Cut,/ });
  await coaster.scrollIntoViewIfNeeded();
  const pickerPath = testInfo.outputPath('expanded-design-picker.png');
  await page.screenshot({ path: pickerPath });
  await testInfo.attach('Expanded design picker', { path: pickerPath, contentType: 'image/png' });
  await coaster.click();
  const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
  await page.mouse.click(x, y);
  await toolbarTool(page, 'Rides');
  await expect(
    page
      .getByRole('group', { name: 'Rides and attractions' })
      .getByRole('button', { name: /^Quarry Runner 1\b/ }),
  ).toBeVisible();
});

for (const backend of ['WebGL2', 'Canvas2D']) {
  test(`Garden Loop previews its distant track through rotation and height changes (${backend})`, async ({
    page,
  }, testInfo) => {
    if (backend === 'Canvas2D') {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type.startsWith('webgl')) return null;
          return Reflect.apply(getContext, this, [type, ...args]);
        } as typeof HTMLCanvasElement.prototype.getContext;
      });
    }
    const world = await openFlatDesignPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarTool(page, 'Pause');

    // The highest far straight is five tiles from the station. A quarter turn moves it elsewhere.
    const railBox = async (x: number, y: number, rise: number) => {
      const [px, py] = await tileScreenPoint(page, world, { x, y });
      return {
        x: Math.round(px - 15),
        y: Math.round(py - rise * Z_PIXELS - 13),
        width: 30,
        height: 16,
      };
    };
    const original = await railBox(25, 22, 2);
    const rotated = await railBox(18, 25, 2);
    const raised = await railBox(18, 25, 3);
    const left = Math.min(original.x, rotated.x, raised.x);
    const top = Math.min(original.y, rotated.y, raised.y);
    const clip = {
      x: left,
      y: top,
      width: Math.max(original.x, rotated.x, raised.x) + original.width - left,
      height: Math.max(original.y, rotated.y, raised.y) + original.height - top,
    };
    const baseline = await takeShot(page, clip);

    await toolbarTool(page, 'New ride');
    await page.getByRole('tab', { name: 'Designs' }).click();
    await page.getByRole('button', { name: /^Build Garden Loop/ }).click();
    const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
    await page.mouse.move(x, y);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), original), {
        timeout: 15_000,
      })
      .toBeGreaterThan(20);

    const picker = page.getByRole('group', { name: 'New attraction', exact: true });
    await picker.getByText('New attraction', { exact: true }).hover();
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), original), {
        timeout: 5000,
      })
      .toBeGreaterThan(20);

    await page.keyboard.press('r');
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), rotated), {
        timeout: 15_000,
      })
      .toBeGreaterThan(20);
    const turned = await takeShot(page, clip);
    expect(changedArea(baseline, turned, original)).toBeLessThan(10);

    const readCamera = () =>
      page.evaluate(() => {
        const { zoom, rotation } = (
          window as unknown as {
            __camera: { zoom: number; rotation: number };
          }
        ).__camera;
        return { zoom, rotation };
      });
    const { zoom, rotation } = await readCamera();
    await page.keyboard.press('PageDown');
    await expect.poll(async () => (await readCamera()).zoom).toBeGreaterThan(zoom);
    await expect(page.getByText('Station 1 level above ground')).toBeHidden();
    await page.keyboard.press('PageUp');
    await expect.poll(async () => (await readCamera()).zoom).toBe(zoom);

    await page.keyboard.press('Shift+PageUp');
    expect(await readCamera()).toEqual({ zoom, rotation });
    await expect(page.getByText('Station 1 level above ground')).toBeVisible();
    expect(await railBox(25, 22, 2)).toEqual(original);
    const elevatedTrack = { ...raised, height: rotated.y + rotated.height - raised.y };
    await expect
      .poll(async () => changedArea(turned, await takeShot(page, clip), elevatedTrack), {
        timeout: 15_000,
      })
      .toBeGreaterThan(30);
    const proof = await takeShot(page, clip);
    expect(changedArea(baseline, proof, elevatedTrack)).toBeGreaterThan(30);
    await testInfo.attach(`raised-ghost-${backend}`, { body: proof.png, contentType: 'image/png' });

    await page.mouse.move(20, 20);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), elevatedTrack), {
        timeout: 15_000,
      })
      .toBeLessThan(25);
  });
}
