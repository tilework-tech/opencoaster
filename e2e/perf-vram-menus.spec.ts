import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import { serialize } from '../src/save/save';
import { RIDE_CATALOG } from '../src/sim/rides/ride-types';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { prepareScenario } from '../src/sim/scenario/scenario-layout';
import { World } from '../src/sim/core/world';
import { openPage, startStarterPark, toolbarAction } from './support/park';

const ALL_NEW_RIDE_TABS = [
  'Roller Coasters',
  'Gentle rides',
  'Thrill rides',
  'Water rides',
  'Transport rides',
  'Shops & Stalls',
  'Designs',
] as const;

const MEMORY_PROBE_INIT_SCRIPT = `(() => {
  const state = {
    gpuTexCurrent: 0,
    gpuTexPeak: 0,
    gpuTexUploads: 0,
    bitmapCreated: 0,
    bitmapClosed: 0,
    bitmapCurrent: 0,
    bitmapPeak: 0,
  };
  const texSet = new WeakSet();
  const glProto = WebGL2RenderingContext.prototype;
  const origTexImage2D = glProto.texImage2D;
  const origDeleteTexture = glProto.deleteTexture;
  glProto.texImage2D = function (...args) {
    if (args[0] === this.TEXTURE_2D) {
      let w = 0;
      let h = 0;
      if (args.length === 6) {
        const src = args[5];
        w = (src && src.width) || 0;
        h = (src && src.height) || 0;
      } else if (args.length >= 9) {
        w = args[3];
        h = args[4];
      }
      if (w >= 256 && h >= 256) {
        const bound = this.getParameter(this.TEXTURE_BINDING_2D);
        if (bound) {
          if (!texSet.has(bound)) {
            texSet.add(bound);
            state.gpuTexCurrent++;
            if (state.gpuTexCurrent > state.gpuTexPeak) state.gpuTexPeak = state.gpuTexCurrent;
          }
          state.gpuTexUploads++;
        }
      }
    }
    return origTexImage2D.apply(this, args);
  };
  glProto.deleteTexture = function (tex) {
    if (tex && texSet.has(tex)) {
      texSet.delete(tex);
      state.gpuTexCurrent--;
    }
    return origDeleteTexture.call(this, tex);
  };

  const trackedBitmaps = new WeakSet();
  const origCreateBitmap = window.createImageBitmap.bind(window);
  const origClose = ImageBitmap.prototype.close;
  window.createImageBitmap = async function (...args) {
    const bmp = await origCreateBitmap(...args);
    if (bmp.width >= 256 && bmp.height >= 256) {
      trackedBitmaps.add(bmp);
      state.bitmapCreated++;
      state.bitmapCurrent++;
      if (state.bitmapCurrent > state.bitmapPeak) state.bitmapPeak = state.bitmapCurrent;
    }
    return bmp;
  };
  ImageBitmap.prototype.close = function () {
    if (trackedBitmaps.has(this)) {
      trackedBitmaps.delete(this);
      state.bitmapClosed++;
      state.bitmapCurrent--;
    }
    return origClose.call(this);
  };

  window.__vramProbe = () => ({ ...state });
})();`;

function allRidesUnlockedSave(): string {
  const scenario = parseScenarioFile(
    JSON.parse(
      readFileSync(new URL('../src/sim/scenario/scenarios/starter.json', import.meta.url), 'utf8'),
    ),
  );
  const world = new World({
    seed: scenario.seed,
    width: scenario.mapWidth,
    height: scenario.mapHeight,
  });
  prepareScenario(world, scenario);
  for (const def of Object.values(RIDE_CATALOG)) {
    world.research.unlocked.add(def.id);
  }
  return serialize(world);
}

interface ProbeStats {
  gpuTexCurrent: number;
  gpuTexPeak: number;
  gpuTexUploads: number;
  bitmapCreated: number;
  bitmapClosed: number;
  bitmapCurrent: number;
  bitmapPeak: number;
}

test('browsing all New Attraction tabs never uploads menu pages to WebGL2, never fetches depth pages, and evicts preview bitmaps', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, false);
  await page.addInitScript(MEMORY_PROBE_INIT_SCRIPT);

  let netColorRequests = 0;
  let netDepthRequests = 0;
  page.on('request', (req) => {
    const u = req.url();
    if (!u.includes('/atlas/')) return;
    if (u.endsWith('.depth.png')) netDepthRequests++;
    else if (u.endsWith('.png')) netColorRequests++;
  });

  await startStarterPark(page);
  const savePath = testInfo.outputPath('all-rides-unlocked.park');
  await mkdir(dirname(savePath), { recursive: true });
  await writeFile(savePath, allRidesUnlockedSave());
  await toolbarAction(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles(savePath);
  await expect(page.locator('.hud')).toContainText('tick');
  await page.waitForTimeout(800);

  const readStats = () =>
    page.evaluate(() => (window as unknown as { __vramProbe: () => ProbeStats }).__vramProbe());

  const baseline = await readStats();
  const baselineDepth = netDepthRequests;
  const baselineColor = netColorRequests;

  await toolbarAction(page, 'New ride');
  const win = page.locator('[data-panel="ride-select"]');
  await expect(win).toBeVisible();

  for (const tabName of ALL_NEW_RIDE_TABS) {
    if (tabName !== 'Roller Coasters') {
      await win.getByRole('tab', { name: tabName }).click();
    }
    await page.waitForTimeout(700);
  }

  const afterMenus = await readStats();
  const depthDuringMenus = netDepthRequests - baselineDepth;
  const colorDuringMenus = netColorRequests - baselineColor;

  // 1. Menu browsing must NEVER fetch .depth.png height pages.
  expect(depthDuringMenus, 'menu browsing must not fetch .depth.png pages').toBe(0);

  // 2. Menu browsing must NEVER upload menu-only atlas pages to WebGL2 VRAM.
  expect(
    afterMenus.gpuTexPeak,
    `WebGL2 texture count must stay bounded (baseline=${baseline.gpuTexPeak}, after=${afterMenus.gpuTexPeak})`,
  ).toBeLessThanOrEqual(baseline.gpuTexPeak + 2);

  // 3. Preview color pages loaded during browsing must be evicted with bitmap.close().
  expect(
    colorDuringMenus,
    'browsing all 7 tabs should lazily load preview color pages',
  ).toBeGreaterThan(0);
  expect(afterMenus.bitmapClosed, 'LRU eviction must call ImageBitmap.close()').toBeGreaterThan(0);
  expect(
    afterMenus.bitmapCurrent,
    `live ImageBitmap count must stay strictly bounded (baseline=${baseline.bitmapCurrent}, after=${afterMenus.bitmapCurrent})`,
  ).toBeLessThanOrEqual(baseline.bitmapCurrent + 16);

  // 4. Visible thumbnails on Coasters tab actually render (not stuck on fallback icons).
  await win.getByRole('tab', { name: 'Roller Coasters' }).click();
  await expect
    .poll(() => win.locator('.ui-pane[data-tab="coaster"] .ride-card.has-thumbnail').count(), {
      timeout: 10_000,
    })
    .toBeGreaterThanOrEqual(4);

  // 5. Floating window dragging uses GPU transform (translate3d) and moves cleanly.
  const beforeBox = await win.boundingBox();
  expect(beforeBox).not.toBeNull();
  const dragDy = beforeBox!.y > 180 ? -80 : 80;
  await page.mouse.move(beforeBox!.x + 80, beforeBox!.y + 12);
  await page.mouse.down();
  await page.mouse.move(beforeBox!.x + 240, beforeBox!.y + 12 + dragDy, { steps: 6 });
  await page.mouse.up();
  const afterBox = await win.boundingBox();
  expect(afterBox).not.toBeNull();
  expect(afterBox!.x - beforeBox!.x).toBeGreaterThan(100);
  expect(Math.abs(afterBox!.y - beforeBox!.y)).toBeGreaterThan(40);
  const style = await win.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { left: cs.left, top: cs.top, transform: cs.transform };
  });
  expect(style.left).toBe('0px');
  expect(style.top).toBe('0px');
  expect(style.transform).toContain('matrix');
});
