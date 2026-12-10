import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire('/home/sprite/org/workspace/.worktrees/opencoaster-clearance/package.json');
const { chromium } = require('@playwright/test');

const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const only = process.argv[3];
const servers = { before: 'http://127.0.0.1:5302', after: 'http://127.0.0.1:5301' };
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const W = 960, H = 540;
const results = [];
const byKey = new Map();
for (const c of cases) {
  const key = `${c.park}|${c.renderer}`;
  if (!byKey.has(key)) byKey.set(key, []);
  byKey.get(key).push(c);
}
for (const [key, list] of byKey) {
  const [park, renderer] = key.split('|');
  for (const [side, base] of Object.entries(servers)) {
    if (only && only !== side) continue;
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`${base}/pov-clearance-fixture.html?park=${park}&renderer=${renderer}&w=${W}&h=${H}&ride=${list[0].ride}&arc=${list[0].arc}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 600_000 });
    for (const c of list) {
      const q = c.query ?? `ride=${c.ride}&arc=${c.arc}&yaw=${c.yaw}&pitch=${c.pitch}`;
      await page.evaluate((q) => window.__view(q), q);
      const file = `out/${c.id}-${side}.png`;
      await page.locator('#pov').screenshot({ path: file });
      results.push({ id: c.id, side, file });
      console.log(side, c.id);
    }
    if (errs.length) console.log('ERR', key, side, errs.slice(0, 3));
    await page.close();
  }
}
await browser.close();
writeFileSync(`out/results-${only ?? 'all'}.json`, JSON.stringify(results, null, 1));
