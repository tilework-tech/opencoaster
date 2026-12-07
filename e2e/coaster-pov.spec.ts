import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import { Simulation } from '../src/sim/core/simulation';
import { OWNED, PathFlag } from '../src/sim/map/tile-map';
import { PathStyle, PathRailing } from '../src/sim/map/styles';
import { SceneryItem } from '../src/sim/map/scenery';
import { RideType } from '../src/sim/rides/ride-types';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { serialize } from '../src/save/save';
import { startStarterPark, toolbarTool } from './footpath-helpers';

/** Builds a scenic park with two towering coasters, dense pine forest, pathway lamps, lake, and flat rides. */
function buildShowcasePark(): Uint8Array {
  const sim = new Simulation({ seed: 42, width: 64, height: 64 });
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const { world } = sim;
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 10_000_000;

  for (const id of [
    RideType.IronVortex,
    RideType.WoodenCoaster,
    RideType.SteelLoopingCoaster,
    RideType.FerrisWheel,
    RideType.Carousel,
    RideType.ObservationTower,
  ]) {
    world.research.unlocked.add(id);
  }

  // Sculpt a shimmering scenic lake in the north-west quadrant
  for (let y = 10; y <= 22; y++) {
    for (let x = 12; x <= 24; x++) {
      const dx = (x - 18) / 6.2;
      const dy = (y - 16) / 6.2;
      if (dx * dx + dy * dy <= 1.0) {
        const idx = y * world.map.width + x;
        world.map.heights[idx] = 2;
        world.map.waterLevel[idx] = 4;
      }
    }
  }

  // Place primary flagship looping coaster: Anvil Braid (Iron Vortex)
  const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
  run({ type: 'createRide', rideType: anvil.rideType, x: 24, y: 28, dir: 0 });
  const foundryId = world.rides.slotToId[0]!;
  run({ type: 'setRideColours', rideId: foundryId, track: 1, vehicle: 3 }); // Crimson track, Gold train
  const foundryPlan = planDesign(anvil, foundryId, { x: 24, y: 28, level: 4, dir: 0 });
  for (const cmd of foundryPlan.commands) run(cmd);

  // Place neighboring compact wooden coaster: Briar Cyclone (silhouetted against sunset!)
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 26, y: 15, dir: 0 });
  const timberId = world.rides.slotToId[1]!;
  const timberPlan = planDesign(briar, timberId, { x: 26, y: 15, level: 4, dir: 0 });
  for (const cmd of timberPlan.commands) run(cmd);

  // Place iconic skyline flat rides (Ferris Wheel, Observation Tower & Carousel) right in the sightline!
  run({ type: 'createRide', rideType: RideType.FerrisWheel, x: 32, y: 20, dir: 0 });
  run({ type: 'createRide', rideType: RideType.ObservationTower, x: 40, y: 18, dir: 0 });
  run({ type: 'createRide', rideType: RideType.Carousel, x: 28, y: 22, dir: 0 });

  // Lay cobblestone promenade footpaths with glowing pathway lamps along the forest & lakeside
  const pathTiles: Array<[number, number]> = [];
  for (let x = 18; x <= 48; x++) {
    pathTiles.push([x, 25], [x, 34]);
  }
  for (let y = 14; y <= 36; y++) {
    pathTiles.push([24, y], [38, y]);
  }
  for (const [px, py] of pathTiles) {
    if (
      world.map.waterLevel[py * world.map.width + px]! >
      world.map.heights[py * world.map.width + px]!
    ) {
      continue;
    }
    run({
      type: 'placePath',
      x: px,
      y: py,
      z: 4,
      style: PathStyle.CrazyPaving,
      railing: PathRailing.Default,
    });
  }
  // Add lamps every 2 tiles on paths so Golden Hour glows vividly through the pine trees
  for (let i = 0; i < pathTiles.length; i += 2) {
    const [px, py] = pathTiles[i]!;
    const idx = py * world.map.width + px;
    for (let el = world.map.firstElement(idx); el >= 0; el = world.map.nextElement(el)) {
      world.map.elFlags[el] |= PathFlag.Lamp;
    }
  }

  // Plant lush dense evergreen conifer & oak forest framing both coasters and paths
  const treeKinds = [
    SceneryItem.Conifer,
    SceneryItem.Conifer,
    SceneryItem.Conifer,
    SceneryItem.Conifer,
    SceneryItem.OakTree,
    SceneryItem.BirchTree,
  ];
  for (let y = 6; y < 56; y += 2) {
    for (let x = 6; x < 56; x += 2) {
      const idx = y * world.map.width + x;
      if (world.map.waterLevel[idx]! > world.map.heights[idx]!) continue;
      if (world.map.firstElement(idx) >= 0) continue;
      const hash = ((x * 73 + y * 137) >>> 0) % 10;
      if (hash > 7) continue;
      const item = treeKinds[(x + y) % treeKinds.length]!;
      run({ type: 'placeScenery', x, y, item, rotation: (x + y) & 3 });
    }
  }

  // Advance simulation briefly so both coasters dispatch their test trains onto the lift hills
  for (let t = 0; t < 160; t++) sim.step();
  return serialize(world);
}

test('First-Person 3D Coaster Cam (Ride POV) renders 3D track/terrain/sky, head-look, Golden Hour, HUD toggle, and clean exit', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 720 });
  const parkBytes = buildShowcasePark();

  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'pov-showcase.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(parkBytes),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await expect(page.locator('.hud')).toContainText('tick');

  // Open Rides list and open the first coaster's Ride Inspection window
  await toolbarTool(page, 'Rides');
  const ridesWin = page.locator('[data-panel="ride-list"]');
  await expect(ridesWin).toBeVisible();
  await ridesWin
    .getByRole('button', { name: /Iron Vortex/i })
    .first()
    .click();

  const rideWin = page.locator('[data-panel="ride-0"]');
  await expect(rideWin).toBeVisible();
  await expect(rideWin.locator('.ui-title')).toContainText('Iron Vortex', { timeout: 15_000 });

  // Verify the crisp "Ride POV" button is visible and enabled even with 0 guests (testing mode)
  const povButton = rideWin.getByRole('button', { name: 'Ride POV' });
  await expect(povButton).toBeVisible({ timeout: 15_000 });
  await expect(povButton).toBeEnabled();

  const captureProof = process.env.CAPTURE_POV_PROOF === '1';
  if (captureProof) {
    await mkdir('.local/pov-proof', { recursive: true });
    await page.screenshot({ path: '.local/pov-proof/after-isometric-park.png' });
    await rideWin.screenshot({ path: '.local/pov-proof/after-ride-window.png' });
  }

  // Click "Ride POV" to climb into the front seat!
  await povButton.click();

  const overlay = page.locator('.coaster-pov-overlay');
  await expect(overlay).toBeVisible();

  // Wait for WebGL2 Coaster Cam to render active frames
  await expect
    .poll(async () => {
      return page.evaluate(() => window.__coasterPov?.getState().active ?? false);
    })
    .toBe(true);

  const initialState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(initialState.backend).toBe('webgl2');
  expect(initialState.rideId).not.toBeNull();
  expect(initialState.hudVisible).toBe(true);

  // Wait deterministically for the lazy-loaded 3D park model registry to finish loading
  await page.evaluate(() => window.__coasterPov!.awaitModels());
  const loadedState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(loadedState.modelsLoaded).toBe(true);

  // Let a few 60 FPS frames settle and verify GPU-instanced high-poly telemetry
  await page.waitForTimeout(300);
  const povStats = await page.evaluate(() => {
    const c = document.querySelector('.coaster-pov-canvas') as
      | (HTMLCanvasElement & {
          __povStats?: {
            totalTriangles: number;
            instancedTriangles: number;
            drawCalls: number;
            instancedDrawCalls: number;
            treeInstancesLod0: number;
            treeInstancesLod1: number;
            furnitureInstances: number;
          };
        })
      | null;
    return c?.__povStats ?? null;
  });
  expect(povStats).not.toBeNull();
  expect(povStats!.instancedDrawCalls).toBeGreaterThan(0);
  expect(povStats!.instancedTriangles).toBeGreaterThan(50_000);
  expect(povStats!.drawCalls).toBeLessThan(80);
  expect(povStats!.treeInstancesLod0 + povStats!.treeInstancesLod1).toBeGreaterThan(100);

  // Verify non-blank, multi-color 3D perspective rendering (sky + terrain + track)
  const dayStats = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
    const out = document.createElement('canvas');
    out.width = 160;
    out.height = 90;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(c, 0, 0, 160, 90);
    const data = ctx.getImageData(0, 0, 160, 90).data;
    let topR = 0;
    let topB = 0;
    let topN = 0;
    let botG = 0;
    let botN = 0;
    let minLuma = 255;
    let maxLuma = 0;
    for (let y = 0; y < 90; y++) {
      for (let x = 0; x < 160; x++) {
        const o = (y * 160 + x) * 4;
        const r = data[o]!;
        const g = data[o + 1]!;
        const b = data[o + 2]!;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma < minLuma) minLuma = luma;
        if (luma > maxLuma) maxLuma = luma;
        if (y < 24) {
          topR += r;
          topB += b;
          topN++;
        } else if (y > 60) {
          botG += g;
          botN++;
        }
      }
    }
    return {
      contrast: maxLuma - minLuma,
      topR: topR / Math.max(1, topN),
      topB: topB / Math.max(1, topN),
      botG: botG / Math.max(1, botN),
    };
  });
  expect(dayStats.contrast).toBeGreaterThan(50);
  // Daylight sky should be distinctly blue (B > R)
  expect(dayStats.topB).toBeGreaterThan(dayStats.topR);

  // Capture downsampled canvas fingerprint before head-look, then turn head left using object-degrees API (sales#108 trailer contract)
  const readCanvasFingerprint = () =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
      const out = document.createElement('canvas');
      out.width = 80;
      out.height = 45;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(c, 0, 0, 80, 45);
      return Array.from(ctx.getImageData(0, 0, 80, 45).data);
    });
  const beforeLookPixels = await readCanvasFingerprint();
  await page.evaluate(() => window.__coasterPov!.setLook({ yawDeg: -38, pitchDeg: 5 }));
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
  );
  const lookedState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(lookedState.yawDeg).toBeCloseTo(-38, 0);
  expect(lookedState.lookPitchDeg).toBeCloseTo(5, 0);
  expect(typeof lookedState.trackProgress).toBe('number');
  expect(typeof lookedState.slopeDeg).toBe('number');
  expect(lookedState.trackProgress).toBe(lookedState.progress);
  expect(lookedState.slopeDeg).toBe(lookedState.pitchDeg);
  const afterLookPixels = await readCanvasFingerprint();
  const changedBytes = afterLookPixels.reduce(
    (acc, v, idx) => acc + (Math.abs(v - beforeLookPixels[idx]!) > 8 ? 1 : 0),
    0,
  );
  expect(changedBytes).toBeGreaterThan(200);

  // Also verify positional radians overload works cleanly
  await page.evaluate(() => window.__coasterPov!.setLook(-0.65, 0.08));
  const radLookState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(radLookState.yawDeg).toBeLessThan(-35);

  // Verify consecutive animated frames across head-look angles (-60, -85, 0, +60 deg)
  // render smoothly with zero bottom-left trailing-car clipping/jitter
  const sampleConsecutiveCornerFrames = (yawDeg: number) =>
    page.evaluate(
      (y) =>
        new Promise<{
          f1: { goldFrac: number; darkFrac: number; meanR: number; meanG: number; meanB: number };
          f2: { goldFrac: number; darkFrac: number; meanR: number; meanG: number; meanB: number };
        }>((resolve) => {
          const sample = () => {
            const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
            const out = document.createElement('canvas');
            out.width = 160;
            out.height = 90;
            const ctx = out.getContext('2d')!;
            ctx.drawImage(c, 0, 0, 160, 90);
            // Inspect bottom-left quadrant (x: 0..38, y: 66..90) where trailing Car #2 used to clip
            const data = ctx.getImageData(0, 66, 38, 24).data;
            let goldCarPixels = 0;
            let darkSeatPixels = 0;
            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            const count = 38 * 24;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i]!;
              const g = data[i + 1]!;
              const b = data[i + 2]!;
              sumR += r;
              sumG += g;
              sumB += b;
              // Gold vehicle colour (#f0b324) used by Anvil Braid's trailing cars
              if (r > 180 && g > 120 && b < 70 && r - b > 125) goldCarPixels++;
              // Dark flat neutral charcoal seat interior (#282e38 — exclude shadowed green conifer foliage!)
              if (r < 45 && g < 48 && b < 55 && Math.abs(g - r) < 10 && Math.abs(b - g) < 16) {
                darkSeatPixels++;
              }
            }
            return {
              goldFrac: goldCarPixels / count,
              darkFrac: darkSeatPixels / count,
              meanR: sumR / count,
              meanG: sumG / count,
              meanB: sumB / count,
            };
          };
          window.__coasterPov!.setLook({ yawDeg: y, pitchDeg: 0 });
          requestAnimationFrame(() => {
            const f1 = sample();
            requestAnimationFrame(() => {
              const f2 = sample();
              resolve({ f1, f2 });
            });
          });
        }),
      yawDeg,
    );

  await page.evaluate(() => {
    window.__coasterPov!.setLighting('day');
    window.__coasterPov!.setHudVisible(false);
    window.__coasterPov!.setCarOverlayVisible(true);
  });
  for (const yawDeg of [-60, -85, 0, 60]) {
    const { f1, f2 } = await sampleConsecutiveCornerFrames(yawDeg);
    // Looking left (-60, -85) must have ZERO gold trailing-car clipping into the bottom-left corner,
    // and our wraparound charcoal seat bolster / OTSR side rail must stay steady (no near-plane wall or flicker)
    if (yawDeg < 0) {
      expect(f1.goldFrac).toBeLessThan(0.05);
      expect(f2.goldFrac).toBeLessThan(0.05);
      expect(f1.darkFrac).toBeLessThan(0.65);
      expect(f2.darkFrac).toBeLessThan(0.65);
      expect(Math.abs(f1.darkFrac - f2.darkFrac)).toBeLessThan(0.12);
    }
    // Consecutive animated frames must transition smoothly without large corner jitter spikes
    // (Allow extra scene-change headroom when software SwiftShader frames span multiple seconds of coaster motion)
    const lumaDiff = Math.abs(
      0.299 * (f1.meanR - f2.meanR) + 0.587 * (f1.meanG - f2.meanG) + 0.114 * (f1.meanB - f2.meanB),
    );
    expect(lumaDiff).toBeLessThan(75);
  }
  await page.evaluate(() => window.__coasterPov!.setHudVisible(true));

  // Switch to Golden Hour and verify warm sunset palette shifts the scene dramatically warmer than Day!
  const sampleWarmth = () =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
      const out = document.createElement('canvas');
      out.width = 160;
      out.height = 90;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(c, 0, 0, 160, 90);
      const data = ctx.getImageData(0, 0, 160, 90).data;
      let sumR = 0;
      let sumB = 0;
      let n = 0;
      for (let y = 0; y < 56; y++) {
        for (let x = 0; x < 160; x++) {
          const o = (y * 160 + x) * 4;
          sumR += data[o]!;
          sumB += data[o + 2]!;
          n++;
        }
      }
      return { r: sumR / Math.max(1, n), b: sumB / Math.max(1, n) };
    });

  await page.evaluate(() => {
    window.__coasterPov!.setLook({ yawDeg: -28, pitchDeg: 3 });
    window.__coasterPov!.setLighting('day');
  });
  const dayWarmth = await sampleWarmth();

  await page.getByRole('button', { name: 'Golden Hour' }).click();
  await page.waitForTimeout(120);
  const ghState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(ghState.lighting).toBe('golden-hour');

  const ghWarmth = await sampleWarmth();
  // Golden Hour shifts sky & horizon strongly warmer (higher R - B) than Daylight
  expect(ghWarmth.r - ghWarmth.b).toBeGreaterThan(dayWarmth.r - dayWarmth.b + 25);

  if (captureProof) {
    // Shot 1: Golden Hour with HUD + telemetry visible looking left across pines, lamps & wooden coaster!
    await page.evaluate(() => {
      window.__coasterPov!.setLighting('golden-hour');
      window.__coasterPov!.setHudVisible(true);
      window.__coasterPov!.setCarOverlayVisible(true);
      window.__coasterPov!.setLook({ yawDeg: -28, pitchDeg: 3 });
    });
    await page.waitForTimeout(250);
    await page.screenshot({ path: '.local/pov-proof/after-pov-hud-telemetry.png' });

    // Shot 2: Clean HUD-free Golden Hour Lift Hill POV (looking left across pines, glowing lamps & silhouetted coasters)
    await page.evaluate(() => {
      window.__coasterPov!.setHudVisible(false);
      window.__coasterPov!.setLook({ yawDeg: -32, pitchDeg: 3.5 });
    });
    await page.waitForTimeout(250);
    await page.screenshot({ path: '.local/pov-proof/after-pov-golden-hour-lift.png' });

    // Shot 3: Daylight drop & vertical loop POV looking right into the steep plunge & twin loops under bright blue sky!
    await page.evaluate(() => {
      window.__coasterPov!.setLighting('day');
      window.__coasterPov!.setHudVisible(false);
      window.__coasterPov!.setLook({ yawDeg: 0, pitchDeg: 4 });
    });
    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline) {
      const st = await page.evaluate(() => window.__coasterPov!.getState());
      // Catch right as the train crests the top into the drop OR enters the vertical loops!
      if (
        (st.pitchDeg < -3 && st.pitchDeg > -28 && st.heightM > 17) ||
        (st.speedKmh > 55 && st.pitchDeg > -15)
      )
        break;
      await page.waitForTimeout(60);
    }
    await page.screenshot({ path: '.local/pov-proof/after-pov-daylight-drop-loop.png' });

    // Restore HUD for assertions below
    await page.evaluate(() => window.__coasterPov!.setHudVisible(true));
  }

  // Test H key toggles clean HUD-free cinematic mode
  await page.keyboard.press('h');
  await expect(page.locator('.coaster-pov-hud')).toBeHidden();
  expect(await page.evaluate(() => window.__coasterPov!.getState().hudVisible)).toBe(false);

  await page.keyboard.press('h');
  await expect(page.locator('.coaster-pov-hud')).toBeVisible();
  expect(await page.evaluate(() => window.__coasterPov!.getState().hudVisible)).toBe(true);

  // Test Esc returns cleanly to isometric park view
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  expect(await page.evaluate(() => window.__coasterPov!.getState().active)).toBe(false);

  // Assert zero console/WebGL errors
  expect(errors).toEqual([]);
});

test('Canvas2D POV fallback renders ride-colored track and sculpted 3D front car with zero errors', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      ...args: unknown[]
    ): RenderingContext | null {
      if (type === 'webgl2' && this.classList?.contains('coaster-pov-canvas')) {
        return null;
      }
      return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
    } as typeof orig;
  });

  const parkBytes = buildShowcasePark();
  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'pov-c2d-fallback.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(parkBytes),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await page.waitForTimeout(200);

  // Open Steel Looping Coaster (rideId 0) in Canvas2D POV mode
  const opened = await page.evaluate(() =>
    window.__coasterPov?.open(0, { lighting: 'day', hud: false, carOverlay: true }),
  );
  expect(opened).toBe(true);
  await page.evaluate(() => window.__coasterPov!.setLook({ yawDeg: 0, pitchDeg: 0 }));
  await page.waitForTimeout(160);

  const state = await page.evaluate(() => window.__coasterPov!.getState());
  expect(state.active).toBe(true);
  expect(state.backend).toBe('canvas2d');

  // Verify sculpted front car renders visibly in the lower foreground band (toggling carOverlay changes bottom strip!)
  const sampleBottomStrip = () =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.coaster-pov-canvas')!;
      const out = document.createElement('canvas');
      out.width = 160;
      out.height = 90;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(c, 0, 0, 160, 90);
      const data = ctx.getImageData(20, 70, 120, 20).data;
      let darkPixels = 0;
      let warmPixels = 0;
      const total = 120 * 20;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        if (r < 65 && g < 65 && b < 70) darkPixels++;
        if (r > 140 && g > 100 && b < 90) warmPixels++;
      }
      return { darkFrac: darkPixels / total, warmFrac: warmPixels / total };
    });

  const withCar = await sampleBottomStrip();
  expect(withCar.darkFrac + withCar.warmFrac).toBeGreaterThan(0.25);

  await page.evaluate(() => window.__coasterPov!.setCarOverlayVisible(false));
  await page.waitForTimeout(120);
  const withoutCar = await sampleBottomStrip();
  expect(withoutCar.darkFrac + withoutCar.warmFrac).toBeLessThan(0.05);

  await page.evaluate(() => window.__coasterPov!.close());
  expect(errors).toEqual([]);
});
