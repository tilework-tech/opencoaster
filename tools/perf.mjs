import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire('/home/sprite/org/workspace/.worktrees/opencoaster-clearance/package.json');
const { chromium } = require('@playwright/test');
const servers = { main: 'http://127.0.0.1:5302', fix: 'http://127.0.0.1:5301' };
const parks = (process.argv[2] ?? 'trailer-tropical,trailer-forest-golden,bramblewood,stress').split(',');
const renderers = (process.argv[3] ?? 'webgl2,canvas2d').split(',');
const browser = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const out = [];
for (const park of parks) for (const r of renderers) {
  const pages = {};
  for (const [side, base] of Object.entries(servers)) {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await p.goto(`${base}/pov-clearance-fixture.html?park=${park}&renderer=${r}&w=960&h=540`);
    await p.waitForFunction(() => window.__ready === true, null, { timeout: 600_000 });
    pages[side] = p;
  }
  const rides = await pages.main.evaluate(() => window.__rides);
  const res = { main: [], fix: [] };
  for (const ride of rides.slice(0, 2)) for (const f of [0.3, 0.7]) {
    const q = `ride=${ride.id}&arc=${(ride.len * f).toFixed(2)}&yaw=0&pitch=0&time=1`;
    for (let round = 0; round < 2; round++) for (const side of round ? ['fix','main'] : ['main','fix'])
      { const v = (await pages[side].evaluate((q) => window.__view(q), q)).fullMs; res[side].push(v); console.log(park, r, side, q, v.toFixed(1)); }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const row = { park, r, n: res.main.length, mainMed: med(res.main), fixMed: med(res.fix), mainSum: sum(res.main), fixSum: sum(res.fix) };
  row.deltaPct = (100 * (row.fixSum / row.mainSum - 1)).toFixed(1);
  console.log(JSON.stringify(row)); out.push(row);
  for (const p of Object.values(pages)) await p.close();
}
await browser.close();
writeFileSync('perf.json', JSON.stringify(out, null, 1));
