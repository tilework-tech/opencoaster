import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn } from './footpath-helpers';
import { SAVE_VERSION, serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import { LandMaterial, TerrainEdgeStyle, terrainAppearance } from '../src/sim/map/styles';
import { RideType } from '../src/sim/rides/ride-types';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';

/**
 * Matched BEFORE/AFTER captures of isometric water: a deep lake with sand and grass banks, a
 * winding river, stepped terrace pools and an Aquarium tank, at play zoom and close up, in all four
 * rotations and at Golden Hour. Runs only when `WATER_PROOF_DIR` is set.
 */
const PROOF_DIR = process.env.WATER_PROOF_DIR || '';
const PROOF_PREFIX = process.env.WATER_PROOF_PREFIX || 'after';
/** Optional regex limiting which shots are taken, for quick iteration. */
const ONLY = new RegExp(process.env.WATER_PROOF_ONLY || '.');

const BASE = 4;

function buildWaterProofPark() {
  const world = flatWorld(48, 7713);
  const sim = new Simulation(world);
  world.map.heights.fill(BASE);
  world.map.vertexHeights.fill(BASE);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) {
    world.map.terrain[i] = terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural);
    world.map.refreshTile(i);
  }
  world.economy.cash = 10_000_000;
  world.research.unlocked.add(RideType.HarborBoatHire);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });
  const paint = (x0: number, y0: number, x1: number, y1: number, mat: LandMaterial) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        world.map.terrain[idx] = terrainAppearance(mat, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
  };
  const flood = (x0: number, y0: number, x1: number, y1: number, level: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        if (world.map.heights[idx]! < level) world.map.waterLevel[idx] = level;
      }
  };

  // 1. Deep lake (x 4..19, y 4..19): sloped banks, three-level basin, sand west/north, grass east/south.
  run({ type: 'lowerLand', x: 5, y: 5, width: 14, height: 14 });
  run({ type: 'lowerLand', x: 7, y: 7, width: 10, height: 10 });
  run({ type: 'lowerLand', x: 9, y: 9, width: 6, height: 6 });
  for (let y = 4; y <= 19; y++)
    for (let x = 4; x <= 19; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! >= BASE) continue;
      const mat = x <= 10 || y <= 8 ? LandMaterial.Sand : LandMaterial.Grass;
      world.map.terrain[idx] = terrainAppearance(mat, 0, TerrainEdgeStyle.Natural);
      world.map.refreshTileSurface(idx);
    }
  paint(3, 4, 4, 12, LandMaterial.Sand);
  flood(4, 4, 19, 19, BASE);

  // 2. Winding river (one level deep, 2 tiles wide) from the lake east and south.
  const river: Array<[number, number, number, number]> = [
    [20, 11, 6, 2],
    [25, 11, 2, 9],
    [25, 19, 9, 2],
    [33, 19, 2, 10],
    [33, 28, 10, 2],
  ];
  for (const [x, y, w, h] of river) run({ type: 'lowerLand', x, y, width: w, height: h });
  for (const [x, y, w, h] of river) flood(x - 1, y - 1, x + w, y + h, BASE);

  // 3. Stepped terrace pools (x 4..19, y 26..41) at three water levels.
  run({ type: 'raiseLand', x: 4, y: 26, width: 16, height: 5 });
  run({ type: 'raiseLand', x: 4, y: 26, width: 16, height: 5 });
  run({ type: 'raiseLand', x: 4, y: 31, width: 16, height: 5 });
  for (const [y, level] of [
    [26, BASE + 2],
    [31, BASE + 1],
    [36, BASE],
  ] as const) {
    run({ type: 'lowerLand', x: 6, y: y + 1, width: 12, height: 3 });
    flood(5, y, 18, y + 4, level);
  }
  paint(4, 26, 19, 41, LandMaterial.Rock);

  // 4. Aquarium tank (x 36..43, y 6..11).
  paint(36, 6, 43, 11, LandMaterial.Sand);
  for (let x = 36; x <= 43; x++) {
    act({ type: 'placeBarrier', x, y: 6, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 11, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 6; y <= 11; y++) {
    act({ type: 'placeBarrier', x: 36, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 43, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }
  for (let step = 0; step < 4; step++)
    run({ type: 'raiseWater', x: 39, y: 8, width: 1, height: 1 });
  placeScenery(world.map, 38, 10, SceneryItem.CoralReefCluster, 0);
  placeScenery(world.map, 41, 8, SceneryItem.KelpForest, 1);
  refreshExhibits(world);

  // 5. Shoreline trees for scale.
  const trees: Array<[number, number, SceneryItem]> = [
    [2, 6, SceneryItem.Conifer],
    [21, 6, SceneryItem.OakTree],
    [21, 16, SceneryItem.BirchTree],
    [14, 21, SceneryItem.OakTree],
    [29, 14, SceneryItem.Conifer],
    [30, 24, SceneryItem.AutumnTree],
    [37, 23, SceneryItem.OakTree],
    [2, 34, SceneryItem.Conifer],
    [21, 33, SceneryItem.BirchTree],
  ];
  for (const [tx, ty, item] of trees) placeScenery(world.map, tx, ty, item, 0);

  for (let t = 0; t < 40; t++) sim.step();
  return { world, bytes: serialize(world) };
}

const SHOTS: ReadonlyArray<{
  name: string;
  tile: { x: number; y: number };
  zoom: number;
  rotations: readonly number[];
}> = [
  { name: 'play-overview', tile: { x: 20, y: 20 }, zoom: 1.0, rotations: [0, 1, 2, 3] },
  { name: 'lake-shore', tile: { x: 7, y: 9 }, zoom: 2.5, rotations: [0, 1, 2, 3] },
  { name: 'lake-deep', tile: { x: 13, y: 14 }, zoom: 2.5, rotations: [0] },
  { name: 'river', tile: { x: 28, y: 18 }, zoom: 2.5, rotations: [0, 2] },
  { name: 'stepped', tile: { x: 11, y: 33 }, zoom: 2.25, rotations: [0, 1] },
  { name: 'aquarium', tile: { x: 39, y: 9 }, zoom: 2.25, rotations: [0] },
];

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`captures isometric water proof on ${backend}`, async ({ page }) => {
    test.skip(!PROOF_DIR, 'set WATER_PROOF_DIR to capture water proof stills');
    test.setTimeout(600_000);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));
    if (backend === 'Canvas2D') await forceCanvas2D(page);
    expect(SAVE_VERSION).toBe(62);
    const park = buildWaterProofPark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);
    await page.evaluate(() => localStorage.setItem('opencoaster-option-lighting-preset', 'day'));
    const tag = backend.toLowerCase();
    fs.mkdirSync(PROOF_DIR, { recursive: true });
    const save = (name: string) =>
      page.screenshot({ path: path.join(PROOF_DIR, `${PROOF_PREFIX}-${name}-${tag}.png`) });
    const rotateTo = async (target: number) => {
      for (let i = 0; i < 4; i++) {
        const now = await page.evaluate(
          () => (window as unknown as { __camera: { rotation: number } }).__camera.rotation,
        );
        if (now === target) return;
        await page
          .locator('.game-toolbar')
          .getByRole('button', { name: 'Rotate right', exact: true })
          .click();
        await page.waitForTimeout(400);
      }
    };

    await centerCameraOn(page, park.world, { x: 20, y: 20 }, 1.0);
    await page.waitForTimeout(5000);
    for (let rotation = 0; rotation < 4; rotation++) {
      if (!SHOTS.some((s) => s.rotations.includes(rotation) && ONLY.test(`${s.name}-r${rotation}`)))
        continue;
      await rotateTo(rotation);
      for (const shot of SHOTS) {
        if (!shot.rotations.includes(rotation) || !ONLY.test(`${shot.name}-r${rotation}`)) continue;
        await centerCameraOn(page, park.world, shot.tile, shot.zoom);
        await page.waitForTimeout(1500);
        await save(`${shot.name}-r${rotation}`);
      }
    }
    await rotateTo(0);
    const perf: Record<
      string,
      { renderMedianMs: number; renderP90Ms: number; frameMeanMs: number }
    > = {};
    for (const shot of [SHOTS[0]!, SHOTS[2]!]) {
      if (!ONLY.test('perf')) continue;
      await centerCameraOn(page, park.world, shot.tile, shot.zoom);
      await page.waitForTimeout(1000);
      perf[shot.name] = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const render: number[] = [];
            const frames: number[] = [];
            let last = performance.now();
            const step = (now: number) => {
              const stats = (window as unknown as { __viewportRenderStats?: { frameMs: number } })
                .__viewportRenderStats;
              if (stats) render.push(stats.frameMs);
              frames.push(now - last);
              last = now;
              if (frames.length < 150) requestAnimationFrame(step);
              else {
                const q = (xs: number[], p: number) =>
                  [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)] ?? 0;
                resolve({
                  renderMedianMs: q(render, 0.5),
                  renderP90Ms: q(render, 0.9),
                  frameMeanMs: frames.slice(10).reduce((a, b) => a + b, 0) / (frames.length - 10),
                });
              }
            };
            requestAnimationFrame(step);
          }),
      );
    }
    fs.writeFileSync(
      path.join(PROOF_DIR, `${PROOF_PREFIX}-perf-${tag}.json`),
      JSON.stringify(perf, null, 2),
    );
    await page.evaluate(() =>
      localStorage.setItem('opencoaster-option-lighting-preset', 'golden-hour'),
    );
    for (const shot of [SHOTS[0]!, SHOTS[1]!]) {
      if (!ONLY.test(`${shot.name}-golden`)) continue;
      await centerCameraOn(page, park.world, shot.tile, shot.zoom);
      await page.waitForTimeout(1500);
      await save(`${shot.name}-golden`);
    }
    expect(errors).toEqual([]);
  });
}
