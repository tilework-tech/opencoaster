import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, openPage, savedWorld, startStarterPark } from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { buildRideGatesScene, gateProblems } from './support/ride-gates-scene';

/** Set to a directory to keep a close-up of every ride in every camera rotation. */
const PROOF_DIR = process.env.RIDE_GATES_PROOF_DIR ?? '';

for (const mode of ['webgl2', 'canvas2d'] as const) {
  test(`ride entrances and exits face out and join their paths in every rotation and after save/load (${mode})`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const page = await openPage(browser, false);
    if (mode === 'canvas2d') await forceCanvas2D(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(mode === 'webgl2' ? 'WebGL2' : 'Canvas2D');

    const scene = buildRideGatesScene();
    await importWorld(page, serialize(scene.world));
    await page.keyboard.press(' ');
    if (PROOF_DIR) await mkdir(PROOF_DIR, { recursive: true });
    const game = page.locator('#game');
    for (let rotation = 0; rotation < 4; rotation++) {
      await page.evaluate((r) => {
        (window as unknown as { __camera: { rotation: number } }).__camera.rotation = r;
      }, rotation);
      for (const [i, [x, y]] of scene.centres.entries()) {
        if (!PROOF_DIR && i % 4 !== rotation) continue;
        await centerCameraOn(page, scene.world, { x, y }, PROOF_DIR ? 2.4 : 1.4);
        await page.waitForTimeout(PROOF_DIR ? 900 : 300);
        const shot = await game.screenshot(
          PROOF_DIR ? { path: `${PROOF_DIR}/ride${i}-rot${rotation}-${mode}.png` } : {},
        );
        expect(shot.byteLength).toBeGreaterThan(10_000);
      }
    }

    // Round-trip the park through the game's own save export and import.
    const saved = await savedWorld(page);
    expect(gateProblems(saved, scene.gates)).toEqual([]);
    await importWorld(page, serialize(saved));
    expect(gateProblems(await savedWorld(page), scene.gates)).toEqual([]);
  });
}
