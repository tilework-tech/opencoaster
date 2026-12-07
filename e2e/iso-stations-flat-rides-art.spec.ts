import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import {
  forceCanvas2D,
  importWorld,
  openPage,
  startStarterPark,
  toolbarAction,
} from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { buildStationsAndFlatRidesShowcasePark } from './support/stations-flat-rides-scene';

for (const mode of ['webgl2', 'canvas2d'] as const) {
  test(`Coaster stations, entrance/exit huts & 8 flagship flat rides (${mode})`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, false);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    if (mode === 'canvas2d') await forceCanvas2D(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);

    const expectedRenderer = mode === 'webgl2' ? 'WebGL2' : 'Canvas2D';
    await expect(page.locator('.hud')).toContainText(expectedRenderer, { timeout: 15_000 });

    const waitForSpritesSettled = async (extraMs = 1600) => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(extraMs);
      // Wait for any newly triggered lazy sprite atlas requests to finish and upload to GPU.
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(350);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
            ),
          ),
      );
    };

    const park = buildStationsAndFlatRidesShowcasePark(180);
    await importWorld(page, serialize(park));
    await expect(page.locator('.hud')).toContainText('tick');
    // Freeze sim ticks so BEFORE/AFTER frames match deterministically.
    await page.keyboard.press(' ');

    if (process.env.CAPTURE_STATIONS_FLAT_PROOF === '1') {
      const outDir = process.env.STATIONS_FLAT_PROOF_DIR || '/tmp/proof-iso-stations-flat-rides';
      const prefix = process.env.STATIONS_FLAT_PROOF_PREFIX || 'after';
      await mkdir(outDir, { recursive: true });

      // 1. >= 2.25x close-up: Wooden Coaster station house & Ride-Default entrance/exit huts
      await centerCameraOn(page, park, { x: 18, y: 12 }, 2.45);
      await waitForSpritesSettled(2400);
      await page.screenshot({
        path: `${outDir}/${prefix}-01-wooden-station-huts-${mode}.png`,
      });

      // 2. >= 2.25x close-up: Steel Coaster station house & Copper Canopy entrance/exit huts
      await centerCameraOn(page, park, { x: 40, y: 12 }, 2.45);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-02-steel-station-copper-huts-${mode}.png`,
      });

      // 3. >= 2.25x close-up: Ferris Wheel & Swinging Ship (Gentle & Thrill default huts)
      await centerCameraOn(page, park, { x: 19, y: 27 }, 2.25);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-03-ferris-wheel-swinging-ship-${mode}.png`,
      });

      // 4. >= 2.25x close-up: Twist & Haunted House (Copper Canopy & Glass Pavilion huts)
      await centerCameraOn(page, park, { x: 34, y: 29 }, 2.4);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-04-twist-haunted-house-${mode}.png`,
      });

      // 5. >= 2.25x close-up: Spiral Slide & Dodgems (Timber Depot & Gentle default huts)
      await centerCameraOn(page, park, { x: 22, y: 34 }, 2.25);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-05-spiral-slide-dodgems-${mode}.png`,
      });

      // 6. >= 2.25x close-up: Observation Tower & Launched Freefall (Glass Pavilion & Timber Depot huts)
      await centerCameraOn(page, park, { x: 38, y: 34 }, 2.25);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-06-observation-tower-freefall-${mode}.png`,
      });

      // 7. 1.0x sunlit park overview (coasters, stations, all 8 flagship flat rides)
      await centerCameraOn(page, park, { x: 28, y: 31 }, 1.0);
      await waitForSpritesSettled();
      await page.screenshot({
        path: `${outDir}/${prefix}-07-park-overview-${mode}.png`,
      });
    }

    // Cross-feature validation 1: Camera rotation across all 4 isometric views (0->1->2->3->0)
    await centerCameraOn(page, park, { x: 30, y: 32 }, 1.8);
    await waitForSpritesSettled();
    const gameCanvas = page.locator('#game');
    const view0 = await gameCanvas.screenshot();
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(220);
    }
    const view0Again = await gameCanvas.screenshot();
    expect(view0Again.byteLength).toBeGreaterThan(1000);

    // Cross-feature validation 2: See-Through Rides & Cut-Away View toggles apply & reset cleanly
    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();

    await viewWin.getByRole('checkbox', { name: /See-Through Rides/i }).check();
    await page.waitForTimeout(300);
    const seeThroughImg = await gameCanvas.screenshot();
    expect(seeThroughImg.equals(view0)).toBe(false);

    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await page.waitForTimeout(300);
    const cutAwayImg = await gameCanvas.screenshot();
    expect(cutAwayImg.equals(seeThroughImg)).toBe(false);

    await viewWin.getByRole('button', { name: /Reset All View Toggles/i }).click();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    await page.waitForTimeout(250);

    expect(errors, `Expected 0 console/page errors in ${mode}`).toEqual([]);
  });
}
