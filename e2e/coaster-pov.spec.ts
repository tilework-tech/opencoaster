import { mkdir } from 'node:fs/promises';
import { expect, test } from './support/test';
import { Simulation } from '../src/sim/core/simulation';
import { OWNED, PathFlag } from '../src/sim/map/tile-map';
import { PathStyle, PathRailing } from '../src/sim/map/styles';
import { SceneryItem } from '../src/sim/map/scenery';
import { RideType } from '../src/sim/rides/ride-types';
import { FLAGSHIP_DESIGNS } from '../src/designs/builtin';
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
    RideType.TimberTurnabout,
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

  // Place primary flagship looping coaster: Faultline Foundry (Iron Vortex)
  const foundry = FLAGSHIP_DESIGNS.find((d) => d.name === 'Faultline Foundry')!;
  run({ type: 'createRide', rideType: foundry.rideType, x: 24, y: 28, dir: 0 });
  const foundryId = world.rides.slotToId[0]!;
  run({ type: 'setRideColours', rideId: foundryId, track: 1, vehicle: 3 }); // Crimson track, Gold train
  const foundryPlan = planDesign(foundry, foundryId, { x: 24, y: 28, level: 4, dir: 0 });
  for (const cmd of foundryPlan.commands) run(cmd);

  // Place neighboring towering wooden coaster: Timber Thunderhead (silhouetted against sunset!)
  const timber = FLAGSHIP_DESIGNS.find((d) => d.name === 'Timber Thunderhead')!;
  run({ type: 'createRide', rideType: timber.rideType, x: 26, y: 15, dir: 0 });
  const timberId = world.rides.slotToId[1]!;
  const timberPlan = planDesign(timber, timberId, { x: 26, y: 15, level: 4, dir: 0 });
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
  test.setTimeout(180_000);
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

  // Let sprites and a few 60 FPS frames settle
  await page.waitForTimeout(600);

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

  // Capture screenshot before head-look, then turn head left using object-degrees API (sales#108 trailer contract)
  const beforeLookBuf = await page.locator('.coaster-pov-canvas').screenshot();
  await page.evaluate(() => window.__coasterPov!.setLook({ yawDeg: -38, pitchDeg: 5 }));
  await page.waitForTimeout(150);
  const lookedState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(lookedState.yawDeg).toBeCloseTo(-38, 0);
  expect(lookedState.lookPitchDeg).toBeCloseTo(5, 0);
  expect(typeof lookedState.trackProgress).toBe('number');
  expect(typeof lookedState.slopeDeg).toBe('number');
  expect(lookedState.trackProgress).toBe(lookedState.progress);
  expect(lookedState.slopeDeg).toBe(lookedState.pitchDeg);
  const afterLookBuf = await page.locator('.coaster-pov-canvas').screenshot();
  expect(Buffer.compare(beforeLookBuf, afterLookBuf)).not.toBe(0);

  // Also verify positional radians overload works cleanly
  await page.evaluate(() => window.__coasterPov!.setLook(-0.65, 0.08));
  const radLookState = await page.evaluate(() => window.__coasterPov!.getState());
  expect(radLookState.yawDeg).toBeLessThan(-35);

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
