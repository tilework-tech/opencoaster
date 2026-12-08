import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { Simulation } from '../src/sim/core/simulation';
import { OWNED } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { serialize } from '../src/save/save';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { generateScenarioMap } from '../src/sim/scenario/scenario-map';
import { startStarterPark, toolbarTool } from './footpath-helpers';

/**
 * 3D Coaster Cam horizon biomes: each park is a real scenario's terrain recipe (snow tundra,
 * red-rock desert, tropical lagoon, savanna zoo, rocky highland, temperate forest) with a flat
 * build pad and a looping coaster in its centre, so the backdrop outside the park is what the
 * rider sees. `POV_BIOME_PROOF_DIR` saves matched WebGL2 + Canvas2D captures there;
 * `POV_BIOME_CAPTURE_ONLY=1` skips the biome assertions (for capturing a pre-change build) and
 * `POV_BIOME_PARKS=tundra,desert` limits the run to those parks.
 */
const PARKS = [
  { biome: 'tundra', scenario: 'frostfall-summit' },
  { biome: 'desert', scenario: 'ember-canyon' },
  { biome: 'tropical-coast', scenario: 'lantern-bay' },
  { biome: 'savanna', scenario: 'acacia-reserve' },
  { biome: 'highland', scenario: 'basalt-reach' },
  { biome: 'temperate', scenario: 'bramblewood-hollow' },
] as const;

const PROOF_DIR = process.env.POV_BIOME_PROOF_DIR;
const ONLY = process.env.POV_BIOME_PARKS?.split(',');
const CAPTURE_ONLY = process.env.POV_BIOME_CAPTURE_ONLY === '1';

function buildBiomePark(scenarioId: string): Uint8Array {
  const def = parseScenarioFile(
    JSON.parse(
      readFileSync(
        new URL(`../src/sim/scenario/scenarios/${scenarioId}.json`, import.meta.url),
        'utf8',
      ),
    ),
  );
  const sim = new Simulation({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const { world } = sim;
  const map = world.map;
  generateScenarioMap(map, def, world.seed);
  map.ownership.fill(OWNED);
  world.economy.cash = 10_000_000;
  world.research.unlocked.add(RideType.IronVortex);

  // Level a build pad in the middle of the park, keeping its own land material
  const w = map.width;
  const h = map.height;
  const x0 = (w >> 1) - 20;
  const x1 = (w >> 1) + 20;
  const y0 = (h >> 1) - 18;
  const y1 = (h >> 1) + 18;
  const level = 6;
  for (let vy = y0; vy <= y1 + 1; vy++) {
    for (let vx = x0; vx <= x1 + 1; vx++) map.vertexHeights[map.vertexIndex(vx, vy)] = level;
  }
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (!map.inBounds(x, y)) continue;
      const i = map.index(x, y);
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        map.waterLevel[i] = 0;
        for (let e = map.firstElement(i); e >= 0; e = map.firstElement(i)) map.removeElement(i, e);
      }
      map.refreshTile(i);
    }
  }

  const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
  const rx = x0 + 10;
  const ry = y0 + 16;
  run({ type: 'createRide', rideType: anvil.rideType, x: rx, y: ry, dir: 0 });
  const rideId = world.rides.slotToId[0]!;
  for (const cmd of planDesign(anvil, rideId, { x: rx, y: ry, level, dir: 0 }).commands) run(cmd);
  for (let t = 0; t < 160; t++) sim.step();
  return serialize(world);
}

async function importPark(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator('.save-menu')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('.hud')).toContainText('tick', { timeout: 30_000 });
}

/** Share of green-dominant pixels in the band just below the screen's vertical middle. */
async function horizonStats(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
    const out = document.createElement('canvas');
    out.width = 160;
    out.height = 90;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(c, 0, 0, 160, 90);
    const data = ctx.getImageData(0, 0, 160, 90).data;
    let green = 0;
    let n = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    let minL = 255;
    let maxL = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      minL = Math.min(minL, lum);
      maxL = Math.max(maxL, lum);
    }
    for (let y = 30; y < 52; y++) {
      for (let x = 0; x < 160; x++) {
        const o = (y * 160 + x) * 4;
        const pr = data[o]!;
        const pg = data[o + 1]!;
        const pb = data[o + 2]!;
        r += pr;
        g += pg;
        b += pb;
        n++;
        if (pg > pr * 1.08 && pg > pb * 1.08) green++;
      }
    }
    return {
      greenFrac: green / n,
      meanRgb: [r / n, g / n, b / n].map((v) => Math.round(v)),
      contrast: maxL - minL,
    };
  });
}

/** Level crest straight of the Anvil Braid layout (fraction of the circuit). */
const CREST_PROGRESS = [0.12, 0.16] as const;

interface SimLike {
  setPaused(paused: boolean): void;
}

const VIEWS = [
  { tag: 'ahead', yawDeg: 0, pitchDeg: 3 },
  { tag: 'side', yawDeg: 72, pitchDeg: 4 },
] as const;

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test(`Coaster Cam horizon matches each park's biome (${backend})`, async ({ page }) => {
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    if (backend === 'canvas2d') {
      await page.addInitScript(() => {
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          type: string,
          ...args: unknown[]
        ): RenderingContext | null {
          if (type === 'webgl2' && this.classList?.contains('coaster-pov-canvas')) return null;
          return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
        } as typeof orig;
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStarterPark(page);
    if (PROOF_DIR) await mkdir(PROOF_DIR, { recursive: true });
    const scorecard: Record<string, unknown> = {};

    for (const park of PARKS.filter((p) => !ONLY || ONLY.includes(p.biome))) {
      await importPark(page, `pov-${park.biome}.ocsave`, buildBiomePark(park.scenario));
      const lightings =
        backend === 'webgl2' && (park.biome === 'temperate' || park.biome === 'desert')
          ? (['day', 'golden-hour'] as const)
          : (['day'] as const);
      for (const lighting of lightings) {
        const opened = await page.evaluate(
          (l) => window.__coasterPov!.open(0, { lighting: l, hud: false, carOverlay: true }),
          lighting,
        );
        expect(opened).toBe(true);
        await expect
          .poll(() => page.evaluate(() => window.__coasterPov!.getState().active))
          .toBe(true);
        const state = await page.evaluate(() => window.__coasterPov!.getState());
        expect(state.backend).toBe(backend);
        if (backend === 'webgl2') await page.evaluate(() => window.__coasterPov!.awaitModels());
        if (lighting === lightings[0]) {
          // Freeze the lead car on the level crest straight so every capture shares one camera
          const frozen = await page.evaluate(
            ([lo, hi]) =>
              new Promise<boolean>((resolve) => {
                const deadline = performance.now() + 150_000;
                const tick = () => {
                  const p = window.__coasterPov!.getState().progress;
                  if (p >= lo && p <= hi) {
                    (window as unknown as { __sim: SimLike }).__sim.setPaused(true);
                    resolve(true);
                  } else if (performance.now() > deadline) {
                    resolve(false);
                  } else {
                    requestAnimationFrame(tick);
                  }
                };
                tick();
              }),
            CREST_PROGRESS,
          );
          expect(frozen).toBe(true);
        }
        for (const view of VIEWS) {
          await page.evaluate(
            (v) => window.__coasterPov!.setLook({ yawDeg: v.yawDeg, pitchDeg: v.pitchDeg }),
            view,
          );
          await page.waitForTimeout(backend === 'webgl2' ? 700 : 200);
          const stats = await horizonStats(page);
          const key = `${park.biome}-${backend}-${lighting}-${view.tag}`;
          scorecard[key] = stats;
          expect(stats.contrast).toBeGreaterThan(30);
          if (PROOF_DIR) await page.screenshot({ path: `${PROOF_DIR}/${key}.png` });
        }
        const after = await page.evaluate(() => window.__coasterPov!.getState());
        if (!CAPTURE_ONLY) expect(after.horizonBiome).toBe(park.biome);
        await page.evaluate(() => window.__coasterPov!.close());
      }
      await page.evaluate(() => (window as unknown as { __sim: SimLike }).__sim.setPaused(false));
      if (!CAPTURE_ONLY && (park.biome === 'tundra' || park.biome === 'desert')) {
        const side = scorecard[`${park.biome}-${backend}-day-side`] as { greenFrac: number };
        expect(side.greenFrac).toBeLessThan(0.12);
      }
    }
    if (PROOF_DIR) {
      await writeFile(`${PROOF_DIR}/scorecard-${backend}.json`, JSON.stringify(scorecard, null, 2));
    }
    expect(errors).toEqual([]);
  });
}
