import fs from 'node:fs';
import { expect, test } from '../../e2e/support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from '../../e2e/support/park';
import { flatWorld } from '../../src/sim/integration/fixtures';
import { Simulation } from '../../src/sim/core/simulation';
import { RideType } from '../../src/sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { planDesign } from '../../src/designs/planner';
import { serialize } from '../../src/save/save';

const OUT = process.env.OUT_DIR || './shots';

/** 64x64 park: Anvil Braid coaster in the middle, every tile not touching the ride flooded as a lake. */
function buildLakePark() {
  const world = flatWorld(64, 4242);
  const sim = new Simulation(world);
  world.economy.cash = 10_000_000;
  world.research.unlocked.add(RideType.IronVortex);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
  const rx = 22, ry = 30;
  run({ type: 'createRide', rideType: anvil.rideType, x: rx, y: ry, dir: 0 });
  const rideId = world.rides.slotToId[0]!;
  for (const cmd of planDesign(anvil, rideId, { x: rx, y: ry, level: 4, dir: 0 }).commands) run(cmd);
  const map = world.map;
  const occupied = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (!map.inBounds(xx, yy)) continue;
        if (map.firstElement(map.index(xx, yy)) >= 0) return true;
      }
    return false;
  };
  const lake: number[] = [];
  for (let y = 2; y < 62; y++)
    for (let x = 2; x < 62; x++) if (!occupied(x, y)) lake.push(map.index(x, y));
  const lakeSet = new Set(lake);
  // Lower a vertex only when all four surrounding tiles are lake tiles.
  for (let vy = 0; vy <= 64; vy++)
    for (let vx = 0; vx <= 64; vx++) {
      let all = true;
      for (const [tx, ty] of [[vx - 1, vy - 1], [vx, vy - 1], [vx - 1, vy], [vx, vy]]) {
        if (!map.inBounds(tx!, ty!) || !lakeSet.has(map.index(tx!, ty!))) all = false;
      }
      if (all) map.vertexHeights[map.vertexIndex(vx, vy)] = 2;
    }
  for (let i = 0; i < map.heights.length; i++) map.refreshTile(i);
  for (const i of lake) if (map.heights[i]! < 4) map.waterLevel[i] = 4;
  for (let i = 0; i < map.heights.length; i++) map.refreshTile(i);
  for (let t = 0; t < 160; t++) sim.step();
  const water = Array.from(map.waterLevel).filter((v) => v > 0).length;
  return { bytes: serialize(world), water };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`live water ${backend}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    if (backend === 'Canvas2D') await forceCanvas2D(page);
    const park = buildLakePark();
    console.log(`${backend}: water tiles ${park.water}`);
    expect(park.water).toBeGreaterThan(500);
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    fs.mkdirSync(OUT, { recursive: true });
    const tag = backend.toLowerCase();
    await importWorld(page, park.bytes);
    await page.evaluate(() => localStorage.setItem('opencoaster-option-lighting-preset', 'day'));
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `${OUT}/live-iso-lake-${tag}.png` });
    // Zoom in on the screen centre for a close-up of the lake surface.
    await page.mouse.move(640, 400);
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(300); }
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}/live-iso-lake-zoom-${tag}.png` });

    const opened = await page.evaluate(() =>
      (window as any).__coasterPov.open(0, { lighting: 'day', hud: false, carOverlay: true }),
    );
    expect(opened).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__coasterPov.getState().active)).toBe(true);
    const state = await page.evaluate(() => (window as any).__coasterPov.getState());
    console.log(`${backend}: pov state ${JSON.stringify(state)}`);
    expect(String(state.backend).toLowerCase()).toBe(tag);
    if (tag === 'webgl2') await page.evaluate(() => (window as any).__coasterPov.awaitModels());
    await page.waitForTimeout(4000);
    for (const v of [
      { tag: 'ahead-down', yawDeg: 0, pitchDeg: -18 },
      { tag: 'side-down', yawDeg: 80, pitchDeg: -22 },
      { tag: 'other-side-down', yawDeg: -80, pitchDeg: -22 },
      { tag: 'side-horizon', yawDeg: 70, pitchDeg: -6 },
    ]) {
      await page.evaluate((l) => (window as any).__coasterPov.setLook({ yawDeg: l.yawDeg, pitchDeg: l.pitchDeg }), v);
      await page.waitForTimeout(tag === 'webgl2' ? 1500 : 500);
      await page.screenshot({ path: `${OUT}/live-pov-${v.tag}-${tag}.png` });
    }
    await page.evaluate(() => (window as any).__coasterPov.close());
    console.log(`${backend}: errors ${JSON.stringify(errors)}`);
    expect(errors).toEqual([]);
  });
}
