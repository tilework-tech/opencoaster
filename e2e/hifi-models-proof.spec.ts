import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import {
  forceCanvas2D,
  importWorld,
  openPage,
  savedWorld,
  startStarterPark,
  toolbarAction,
} from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { buildHifiModelsShowcasePark } from './support/hifi-models-scene';

/**
 * The detailed sprite models (park entrance, coaster station huts, Ferris Wheel, Merry-Go-Round,
 * Roto-Drop, Food Stall, Crownwatch Keep, Copper Spur Saloon) in one park, in both renderers:
 * they render without errors through all four camera rotations, the see-through and cut-away view
 * toggles, and a save export / re-import. With `CAPTURE_HIFI_PROOF=1` it also writes close-up
 * stills (zoom >= 2.25x) and an overview to `HIFI_PROOF_DIR` with prefix `HIFI_PROOF_PREFIX`.
 */
const SHOTS: ReadonlyArray<readonly [name: string, x: number, y: number, zoom: number]> = [
  ['01-park-entrance', 34, 47, 2.6],
  ['02-coaster-station-huts', 18, 13, 2.45],
  ['03-ferris-wheel', 17, 29, 2.3],
  ['04-merry-go-round', 31, 30, 2.6],
  ['05-roto-drop-base', 44, 37, 2.25],
  ['05b-roto-drop-full', 41, 34, 1.3],
  ['06-food-stall', 25, 33, 3.2],
  ['07-crownwatch-keep', 18, 35, 2.6],
  ['08-copper-spur-saloon', 27, 36, 2.6],
  ['09-overview', 28, 32, 1.0],
];

for (const mode of ['webgl2', 'canvas2d'] as const) {
  test(`Detailed sprite models across rotations, view toggles and save/load (${mode})`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const page = await openPage(browser, false);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    if (mode === 'canvas2d') await forceCanvas2D(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(mode === 'webgl2' ? 'WebGL2' : 'Canvas2D', {
      timeout: 15_000,
    });

    const settle = async (ms = 1600): Promise<void> => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(ms);
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
    };

    const park = buildHifiModelsShowcasePark(180);
    await importWorld(page, serialize(park));
    await expect(page.locator('.hud')).toContainText('tick');
    // Pause so BEFORE/AFTER frames match.
    await page.keyboard.press(' ');

    if (process.env.CAPTURE_HIFI_PROOF === '1') {
      const outDir = process.env.HIFI_PROOF_DIR || '/tmp/hifi-proof';
      const prefix = process.env.HIFI_PROOF_PREFIX || 'after';
      await mkdir(outDir, { recursive: true });
      for (const [name, x, y, zoom] of SHOTS) {
        await centerCameraOn(page, park, { x, y }, zoom);
        await settle(name.startsWith('01') ? 2600 : 1600);
        await page.screenshot({ path: `${outDir}/${prefix}-${name}-${mode}.png` });
      }
      // The keep and saloon from the opposite side (camera rotated twice).
      await page.keyboard.press('z');
      await page.keyboard.press('z');
      for (const [name, x, y, zoom] of SHOTS.filter(([n]) => /keep|saloon|ferris/.test(n))) {
        await centerCameraOn(page, park, { x, y }, zoom);
        await settle();
        await page.screenshot({ path: `${outDir}/${prefix}-${name}-rot2-${mode}.png` });
      }
      await page.keyboard.press('z');
      await page.keyboard.press('z');
    }

    // Every camera rotation draws the models.
    const canvas = page.locator('#game');
    await centerCameraOn(page, park, { x: 28, y: 34 }, 1.6);
    await settle();
    const frames: Buffer[] = [];
    for (let step = 0; step < 4; step++) {
      frames.push(await canvas.screenshot());
      await page.keyboard.press('z');
      await page.waitForTimeout(400);
    }
    for (const frame of frames) expect(frame.byteLength).toBeGreaterThan(20_000);
    expect(frames[1]!.equals(frames[0]!)).toBe(false);

    // See-through rides and cut-away change the frame and reset cleanly.
    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();
    await viewWin.getByRole('checkbox', { name: /See-Through Rides/i }).check();
    await page.waitForTimeout(300);
    const seeThrough = await canvas.screenshot();
    expect(seeThrough.equals(frames[0]!)).toBe(false);
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await page.waitForTimeout(300);
    expect((await canvas.screenshot()).equals(seeThrough)).toBe(false);
    await viewWin.getByRole('button', { name: /Reset All View Toggles/i }).click();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    // A save export keeps every model's ride and scenery, and re-importing it still renders.
    const saved = await savedWorld(page);
    expect(saved.rides.count).toBe(park.rides.count);
    await importWorld(page, serialize(saved));
    await centerCameraOn(page, park, { x: 28, y: 34 }, 1.6);
    await settle();
    expect((await canvas.screenshot()).byteLength).toBeGreaterThan(20_000);

    expect(errors, `Expected no console or page errors in ${mode}`).toEqual([]);
  });
}
