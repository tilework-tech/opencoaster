#!/usr/bin/env node
/**
 * capture-marketing-screenshots.mjs
 * -----------------------------------------------------------------------------
 * Captures 10 crisp 1920x1080 WebGL2 SwiftShader marketing PNGs (5 per park)
 * from tilework-tech/opencoaster with 2x Retina sprites and cast shadows ON.
 *
 * Captures isometric shots (01, 02, 03, 05) first, then releases the background
 * isometric WebGL2 context before opening the True 3D First-Person Coaster Cam
 * POV (04) so 100% of SwiftShader VRAM belongs to CoasterPovWebGL2Renderer
 * (zero CONTEXT_LOST_WEBGL even on 3.2 GB containers).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const OC_DIR = process.env.OPENCOASTER_DIR || '/tmp/opencoaster-marketing';
const PARKS_DIR = process.env.PARKS_DIR || '/tmp/marketing-work/out';
const OUT_DIR = process.env.SHOTS_DIR || '/tmp/marketing-work/shots';
const PORT = Number(process.env.VITE_PORT || 5177);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHROME_PATH = process.env.CHROME || '/usr/bin/google-chrome';

const argv = process.argv.slice(2);
const onlyPark = argv.includes('--park') ? argv[argv.indexOf('--park') + 1] : 'all';
const onlyShots = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : 'all';

mkdirSync(OUT_DIR, { recursive: true });

const require = createRequire(path.join(OC_DIR, 'package.json'));
const { chromium } = require('@playwright/test');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tileToCam(tx, ty, tz, w, h, rot = 0) {
  let rx, ry;
  switch (rot) {
    case 0:
      rx = tx;
      ry = ty;
      break;
    case 1:
      rx = h - ty;
      ry = tx;
      break;
    case 2:
      rx = w - tx;
      ry = h - ty;
      break;
    case 3:
      rx = ty;
      ry = w - tx;
      break;
  }
  return {
    x: (rx - ry) * 32,
    y: (rx + ry) * 16 - tz * 16,
  };
}

async function startVite() {
  const proc = spawn(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: OC_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, BROWSER: 'none' },
    },
  );
  let logs = '';
  proc.stdout.on('data', (d) => (logs += d.toString()));
  proc.stderr.on('data', (d) => (logs += d.toString()));

  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/sprites/manifest.json`);
      if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
        console.log(`[vite] Ready at ${BASE_URL} (manifest.json verified JSON)`);
        return proc;
      }
    } catch {
      // retry
    }
    await sleep(400);
  }
  proc.kill('SIGTERM');
  throw new Error(`Vite failed to start:\n${logs}`);
}

function spriteIdleTracker(page) {
  let pending = 0;
  let totalLoaded = 0;
  let lastActivity = Date.now();
  const isSprite = (req) => /\/sprites\//.test(req.url());
  page.on('request', (req) => {
    if (!isSprite(req)) return;
    pending++;
    lastActivity = Date.now();
  });
  const done = (req) => {
    if (!isSprite(req)) return;
    pending = Math.max(0, pending - 1);
    totalLoaded++;
    lastActivity = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async () => {
    const deadline = Date.now() + 90_000;
    while (pending > 0 || Date.now() - lastActivity < 1500) {
      if (Date.now() > deadline) throw new Error('Sprite pages did not finish loading');
      await sleep(200);
    }
    return totalLoaded;
  };
}

async function setHudMode(page, mode) {
  // mode: 'clean' | 'ingame' | 'all'
  await page.evaluate((m) => {
    let style = document.getElementById('__marketing-hud-style');
    if (!style) {
      style = document.createElement('style');
      style.id = '__marketing-hud-style';
      document.head.appendChild(style);
    }
    if (m === 'clean') {
      style.textContent = `
        #app > *:not(#game):not(.coaster-pov-overlay) {
          display: none !important;
          visibility: hidden !important;
          opacity: 0 !important;
        }
      `;
    } else if (m === 'ingame') {
      style.textContent = `
        .hud, .park-news, .tool-status {
          display: none !important;
        }
      `;
    } else {
      style.textContent = '';
    }
  }, mode);
}

async function waitFrames(page, n = 6) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let i = 0;
        const step = () => {
          if (++i >= count) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n,
  );
}

async function setCamera(page, tx, ty, tz, zoom, rotation = 0) {
  const { x, y } = tileToCam(tx, ty, tz, 80, 80, rotation);
  await page.evaluate(
    ({ x, y, zoom, rotation }) => {
      const c = window.__camera;
      c.x = x;
      c.y = y;
      c.zoom = zoom;
      c.rotation = rotation;
    },
    { x, y, zoom, rotation },
  );
  await waitFrames(page, 6);
}

async function openRideInspectorWindow(page) {
  await setHudMode(page, 'ingame');
  await waitFrames(page, 4);
  // Press 'i' hotkey to open the Rides list window, click ride-0 (Horizon Giant 1), then press 'i' to close Rides list!
  await page.keyboard.press('i');
  const ridesWin = page.locator('.ui-window[data-panel="ride-list"]');
  await ridesWin.waitFor({ state: 'visible', timeout: 10_000 });
  const row = ridesWin.locator('button.list-row[data-ride-id="0"]').first();
  await row.waitFor({ state: 'visible', timeout: 10_000 });
  await row.click();

  const rideWin = page.locator('.ui-window[data-panel="ride-0"]');
  await rideWin.waitFor({ state: 'visible', timeout: 10_000 });
  // Toggle Rides list closed so ONLY 1 compact tidy Ride Inspector window stays open!
  await page.keyboard.press('i');
  await sleep(300);

  // Position the single tidy Ride Inspector window cleanly on the right edge so hero park shines unobstructed!
  await page.evaluate(() => {
    const win = document.querySelector('.ui-window[data-panel="ride-0"]');
    if (win) {
      win.style.left = 'auto';
      win.style.right = '24px';
      win.style.top = '68px';
    }
  });
  await waitFrames(page, 8);
}

async function capturePovFreshBrowser(ocsavePath, parkName, rideId, outPath, opts = {}) {
  const {
    lighting = 'golden-hour',
    lookYawDeg = 0,
    lookPitchDeg = -10,
    minHeightM = 18,
    preferDescent = true,
    maxWaitMs = 28_000,
  } = opts;

  // Launch a dedicated clean browser for 3D Coaster Cam POV so 100% of SwiftShader VRAM
  // belongs exclusively to CoasterPovWebGL2Renderer!
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu-rasterization',
      '--no-sandbox',
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const waitSprites = spriteIdleTracker(page);
    page.on('console', (m) => {
      if (m.type() === 'error' || m.text().includes('CONTEXT_LOST')) {
        console.log(`[POV-CONSOLE] ${m.type()}: ${m.text()}`);
      }
    });

    await page.addInitScript(() => {
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
      localStorage.setItem('opencoaster-option-day-night-cycle', 'true');
      localStorage.setItem('opencoaster-option-lamp-lighting', 'true');
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    const importBtn = page.getByRole('button', { name: /import save file/i }).first();
    await importBtn.waitFor({ state: 'visible', timeout: 30_000 });

    const chooserPromise = page.waitForEvent('filechooser');
    await importBtn.click();
    await (await chooserPromise).setFiles({
      name: `${parkName}.ocsave`,
      mimeType: 'application/octet-stream',
      buffer: readFileSync(ocsavePath),
    });

    // Wait just until first snapshot arrives (~5 ticks), BEFORE the 2D isometric renderer fills all 184 atlas pages!
    const deadlineSnap = Date.now() + 20_000;
    while (Date.now() < deadlineSnap) {
      const ok = await page.evaluate(() => (window.__snapshot?.cars?.count ?? 0) > 0);
      if (ok) break;
      await sleep(150);
    }

    // Release the background isometric #game WebGL2 context so CoasterPov gets 100% of SwiftShader VRAM!
    await page.evaluate(() => {
      const gameCanvas = document.getElementById('game');
      const gl = gameCanvas?.getContext('webgl2');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });
    await sleep(250);

    await setHudMode(page, 'clean');

    await page.evaluate(
      async ({ rideId, lighting, lookYawDeg, lookPitchDeg }) => {
        window.__sim.setPaused(false);
        window.__sim.setSpeed(4);
        const ok = window.__coasterPov.open(rideId, {
          lighting,
          hud: false,
          carOverlay: true,
          trainIndex: 0,
        });
        if (!ok) throw new Error(`Failed to open CoasterPov for ride ${rideId}`);
        await window.__coasterPov.awaitModels();
        window.__coasterPov.setLook({ yawDeg: lookYawDeg, pitchDeg: lookPitchDeg });
      },
      { rideId, lighting, lookYawDeg, lookPitchDeg },
    );

    // Wait for spritePages (3D billboard trees, rides, stalls) to settle cleanly!
    await waitSprites();

    // Sample while train rides until we hit an EPIC high summit crest / soaring camelback (never inside station!)
    let hitTarget = false;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const st = await page.evaluate(() => window.__coasterPov.getState());
      if (st.backend !== 'webgl2') {
        throw new Error(`CoasterPov backend is ${st.backend}, expected webgl2!`);
      }
      const inScenicArc = st.progress >= 0.16 && st.progress <= 0.65;
      const goodPitch = st.slopeDeg >= -14 && st.slopeDeg <= 6;
      if (inScenicArc && st.heightM >= minHeightM && goodPitch && st.speedKmh >= 10) {
        hitTarget = true;
        break;
      }
      await sleep(80);
    }

    await page.evaluate(
      ({ lookYawDeg, lookPitchDeg }) => {
        window.__sim.setPaused(true);
        window.__coasterPov.setLook({ yawDeg: lookYawDeg, pitchDeg: lookPitchDeg });
        window.__coasterPov.setHudVisible(false);
      },
      { lookYawDeg, lookPitchDeg },
    );
    await waitFrames(page, 6);

    const check = await page.evaluate(() => {
      const st = window.__coasterPov.getState();
      const c = document.querySelector('.coaster-pov-canvas');
      let px = [0, 0, 0, 0];
      if (c) {
        const gl = c.getContext('webgl2');
        const b = new Uint8Array(4);
        if (gl) {
          gl.readPixels(c.width >> 1, c.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
          px = Array.from(b);
        }
      }
      return { st, px };
    });

    await page.screenshot({ path: outPath });
    const sz = statSync(outPath).size;
    console.log(
      `[POV] Saved ${path.basename(outPath)} (${(sz / 1024).toFixed(0)} KB) | backend=${check.st.backend} models=${check.st.modelsLoaded} height=${check.st.heightM.toFixed(1)}m speed=${check.st.speedKmh.toFixed(1)}km/h slope=${check.st.slopeDeg.toFixed(1)}° hitTarget=${hitTarget} centerPx=[${check.px.join(',')}]`,
    );
    if (sz < 50_000) {
      throw new Error(`POV screenshot ${outPath} is unexpectedly small (${sz} bytes) — likely blank!`);
    }
  } finally {
    await browser.close();
  }
}

async function launchParkPage(ocsavePath, parkName) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu-rasterization',
      '--no-sandbox',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const waitSprites = spriteIdleTracker(page);

  await page.addInitScript(() => {
    localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
    localStorage.setItem('opencoaster-option-day-night-cycle', 'true');
    localStorage.setItem('opencoaster-option-lamp-lighting', 'true');
    localStorage.setItem('opencoaster-option-gridlines', 'false');
    localStorage.setItem('opencoaster-option-height-labels', 'false');
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  const importBtn = page.getByRole('button', { name: /import save file/i }).first();
  await importBtn.waitFor({ state: 'visible', timeout: 30_000 });

  const chooserPromise = page.waitForEvent('filechooser');
  await importBtn.click();
  await (await chooserPromise).setFiles({
    name: `${parkName}.ocsave`,
    mimeType: 'application/octet-stream',
    buffer: readFileSync(ocsavePath),
  });

  await page.locator('.hud').waitFor({ state: 'visible', timeout: 30_000 });
  const deadline = Date.now() + 30_000;
  let hudText = '';
  while (Date.now() < deadline) {
    hudText = await page.locator('.hud').innerText();
    if (hudText.includes('WebGL2') && hudText.includes('tick')) break;
    await sleep(250);
  }
  console.log(`[${parkName}] HUD: ${hudText.replace(/\n/g, ' | ')}`);
  if (!hudText.includes('WebGL2')) {
    await browser.close();
    throw new Error(`WebGL2 NOT active! HUD says: ${hudText}`);
  }

  const startTick = await page.evaluate(() => window.__snapshot?.tick ?? 0);
  const tickDeadline = Date.now() + 30_000;
  while (Date.now() < tickDeadline) {
    const cur = await page.evaluate(() => window.__snapshot?.tick ?? 0);
    if (cur >= startTick + 25) break;
    await sleep(200);
  }
  const loaded = await waitSprites();
  console.log(`[${parkName}] Sprites idle (${loaded} requests finished)`);
  await waitFrames(page, 6);
  return { browser, page, waitSprites };
}

async function captureEmerald() {
  console.log('\n=== CAPTURING PARK 1: EMERALD LAKE FLAGSHIP ===');
  const savePath = path.join(PARKS_DIR, 'emerald-lake-flagship.ocsave');
  const { browser, page, waitSprites } = await launchParkPage(savePath, 'emerald-lake-flagship');
  try {
    if (onlyShots === 'all') {
      // 1) emerald-01-overview-clean.png — Full-bleed HUD-hidden grand isometric overview (zero black map corners!)
      await setHudMode(page, 'clean');
      await setCamera(page, 39, 41, 5, 0.76, 0);
      await waitSprites();
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, 'emerald-01-overview-clean.png') });
      console.log('[SHOT] emerald-01-overview-clean.png');

      // 2) emerald-02-closeup-lakefront.png — Zoom 2.1x hero close-up: Log Flume, 3 sailboats, bridges, Ferris wheel, stalls & trees
      await setCamera(page, 35, 38, 5, 2.1, 0);
      await waitSprites();
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, 'emerald-02-closeup-lakefront.png') });
      console.log('[SHOT] emerald-02-closeup-lakefront.png');

      // 3) emerald-03-closeup-midway.png — Zoom 2.2x hero close-up: bustling plaza, flat rides, stalls, lamps & crowds with balloons
      await setCamera(page, 40, 53, 5, 2.2, 0);
      await waitSprites();
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, 'emerald-03-closeup-midway.png') });
      console.log('[SHOT] emerald-03-closeup-midway.png');
    }

    // 5) emerald-05-ingame-ui.png — Authentic playable-in-browser UI shot with 1 compact tidy Ride Inspector
    await setCamera(page, 39, 44, 5, 1.05, 0);
    await openRideInspectorWindow(page);
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, 'emerald-05-ingame-ui.png') });
    console.log('[SHOT] emerald-05-ingame-ui.png');
  } finally {
    await browser.close();
  }

  // 4) emerald-04-coaster-pov.png — True 3D First-Person Coaster Cam POV at golden hour over Emerald Lake!
  await capturePovFreshBrowser(
    savePath,
    'emerald-lake-flagship',
    0,
    path.join(OUT_DIR, 'emerald-04-coaster-pov.png'),
    {
      lighting: 'golden-hour',
      lookYawDeg: 28,
      lookPitchDeg: -5,
      minHeightM: 25,
      preferDescent: false,
      maxWaitMs: 36_000,
    },
  );
}

async function captureAlpine() {
  console.log('\n=== CAPTURING PARK 2: SNOWCAP ALPINE RESORT ===');
  const savePath = path.join(PARKS_DIR, 'snowcap-alpine-resort.ocsave');
  const { browser, page, waitSprites } = await launchParkPage(savePath, 'snowcap-alpine-resort');
  try {
    // 6) alpine-01-overview-clean.png — Full-bleed HUD-hidden grand terraced mountain overview (zero black corners!)
    await setHudMode(page, 'clean');
    await setCamera(page, 40, 42, 9, 0.78, 0);
    await waitSprites();
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, 'alpine-01-overview-clean.png') });
    console.log('[SHOT] alpine-01-overview-clean.png');

    if (onlyShots === 'all') {
      // 7) alpine-02-closeup-cliffs.png — Zoom 2.1x hero close-up: cliffs, waterfalls, Bobsled/Mine Train/Tramway, Observation Tower, conifers
      await setCamera(page, 37, 37, 9, 2.1, 0);
      await waitSprites();
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, 'alpine-02-closeup-cliffs.png') });
      console.log('[SHOT] alpine-02-closeup-cliffs.png');

      // 8) alpine-03-closeup-village.png — Zoom 2.2x hero close-up: terraced lakeside alpine village, lamps, rides, stalls, crowds & balloons
      await setCamera(page, 40, 62, 5, 2.2, 0);
      await waitSprites();
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, 'alpine-03-closeup-village.png') });
      console.log('[SHOT] alpine-03-closeup-village.png');
    }

    // 10) alpine-05-ingame-ui.png — Authentic playable-in-browser UI shot of Alpine Resort (1 compact tidy Ride Inspector!)
    await setCamera(page, 40, 46, 8, 1.05, 0);
    await openRideInspectorWindow(page);
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, 'alpine-05-ingame-ui.png') });
    console.log('[SHOT] alpine-05-ingame-ui.png');
  } finally {
    await browser.close();
  }

  // 9) alpine-04-coaster-pov.png — True 3D First-Person Coaster Cam POV sweeping high along snowcap alpine ridge!
  await capturePovFreshBrowser(
    savePath,
    'snowcap-alpine-resort',
    0,
    path.join(OUT_DIR, 'alpine-04-coaster-pov.png'),
    {
      lighting: 'golden-hour',
      lookYawDeg: 28,
      lookPitchDeg: -4,
      minHeightM: 36,
      preferDescent: false,
      maxWaitMs: 36_000,
    },
  );
}

async function main() {
  const vite = await startVite();
  try {
    if (onlyPark === 'all' || onlyPark === 'emerald') await captureEmerald();
    if (onlyPark === 'all' || onlyPark === 'alpine') await captureAlpine();
    console.log('\nCAPTURE COMPLETE!');
  } finally {
    vite.kill('SIGTERM');
    setTimeout(() => process.exit(0), 400);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
