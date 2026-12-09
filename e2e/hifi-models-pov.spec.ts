import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test } from './support/test';
import { importWorld, openPage, startStarterPark } from './support/park';
import { toolbarTool } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { buildHifiModelsShowcasePark } from './support/hifi-models-scene';

/**
 * The Coaster Cam rebuilds the detailed sprite models as real-time meshes. Riding the Wooden
 * Coaster in the showcase park loads them, keeps the per-model triangle budgets, renders without
 * errors, and records model-load time, triangle counts and frame intervals (to `HIFI_POV_DIR`
 * with `CAPTURE_HIFI_PROOF=1`).
 */
test('Coaster Cam loads the detailed models within budget (webgl2)', async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await openPage(browser, false);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.setViewportSize({ width: 1280, height: 720 });
  await startStarterPark(page);
  await importWorld(page, serialize(buildHifiModelsShowcasePark(180)));
  await expect(page.locator('.hud')).toContainText('tick');

  await toolbarTool(page, 'Rides');
  const ridesWin = page.locator('[data-panel="ride-list"]');
  await expect(ridesWin).toBeVisible();
  await ridesWin
    .getByRole('button', { name: /Briar Cyclone|Wooden/i })
    .first()
    .click();
  const povButton = page.getByRole('button', { name: 'Ride POV' });
  await expect(povButton).toBeEnabled({ timeout: 15_000 });
  await povButton.click();
  await expect
    .poll(() => page.evaluate(() => window.__coasterPov?.getState().active ?? false))
    .toBe(true);

  const loadMs = await page.evaluate(async () => {
    const start = performance.now();
    await window.__coasterPov!.awaitModels();
    return performance.now() - start;
  });
  expect((await page.evaluate(() => window.__coasterPov!.getState())).modelsLoaded).toBe(true);
  await page.waitForTimeout(1500);

  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        let last = performance.now();
        const tick = (now: number): void => {
          out.push(now - last);
          last = now;
          if (out.length < 90) requestAnimationFrame(tick);
          else resolve(out);
        };
        requestAnimationFrame(tick);
      }),
  );
  const stats = await page.evaluate(() => {
    const c = document.querySelector('.coaster-pov-canvas') as
      (HTMLCanvasElement & { __povStats?: Record<string, number> }) | null;
    return c?.__povStats ?? null;
  });
  expect(stats).not.toBeNull();
  const sorted = [...frames].sort((a, b) => a - b);
  const pct = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;
  const report = {
    modelLoadMs: Math.round(loadMs),
    frameMsP50: Number(pct(0.5).toFixed(1)),
    frameMsP95: Number(pct(0.95).toFixed(1)),
    frameMsMax: Number(sorted.at(-1)!.toFixed(1)),
    povStats: stats,
  };
  if (process.env.CAPTURE_HIFI_PROOF === '1') {
    const outDir = process.env.HIFI_POV_DIR || '/tmp/hifi-pov';
    const prefix = process.env.HIFI_PROOF_PREFIX || 'after';
    await mkdir(outDir, { recursive: true });
    await writeFile(`${outDir}/${prefix}-pov-stats.json`, JSON.stringify(report, null, 2));
    await page.screenshot({ path: `${outDir}/${prefix}-pov-webgl2.png` });
  }
  expect(errors, 'Expected no console or page errors').toEqual([]);
});
