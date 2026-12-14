import fs from 'node:fs';
import { expect, test } from './support/test';
import { centreOnTile, forceCanvas2D, importWorld, startStarterPark } from './support/park';
const OUT = process.env.OUT_DIR || '.local/live';

const canyonBoreSave = () => new Uint8Array(fs.readFileSync('.local/iso/canyon-bore-testing.ocsave'));

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`live tunnel ${backend}`, async ({ page }) => {
    test.setTimeout(600_000);
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    if (backend === 'Canvas2D') await forceCanvas2D(page);
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    const tag = backend.toLowerCase();
    fs.mkdirSync(OUT, { recursive: true });
    await importWorld(page, canyonBoreSave());
    await page.evaluate(() => localStorage.setItem('opencoaster-option-lighting-preset', 'day'));
    await centreOnTile(page, 32, 32);
    await page.mouse.move(640, 360);
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(300); }
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}/live-iso-${tag}.png` });

    expect(await page.evaluate(() => (window as any).__coasterPov.open(0, { lighting: 'day', hud: false, carOverlay: false }))).toBe(true);
    if (tag === 'webgl2') await page.evaluate(() => (window as any).__coasterPov.awaitModels());
    const progress = () => page.evaluate(() => (window as any).__coasterPov.getState().progress as number);
    const shots = [0.835, 0.848, 0.858, 0.868, 0.88];
    let fast = false;
    const log: number[] = [];
    const until = Date.now() + 420_000;
    while (Date.now() < until && shots.length) {
      const p = await progress();
      log.push(p);
      if (!fast && p < 0.7) { await page.keyboard.press('4'); await page.keyboard.press('+'); await page.keyboard.press('+'); fast = true; }
      if (fast && p >= 0.7 && p < 0.79) { await page.keyboard.press('1'); fast = false; }
      if (p >= shots[0]! && p < 0.95) {
        await page.screenshot({ path: `${OUT}/live-pov-${tag}-${shots[0]!.toFixed(3)}.png` });
        shots.shift();
      } else await page.waitForTimeout(40);
    }
    console.log(tag, 'remaining shots', shots, 'last progress', log.slice(-3));
    expect(shots).toEqual([]);
    await page.evaluate(() => (window as any).__coasterPov.close());
    console.log(`${backend}: errors ${JSON.stringify(errors)}`);
    expect(errors).toEqual([]);
  });
}
