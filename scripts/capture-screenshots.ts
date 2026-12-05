import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page, type Request } from '@playwright/test';
import sharp from 'sharp';
import { project, type Rotation } from '../../src/render/projection';
import { TILE_UNITS, Z_STEP } from '../../src/sim/core/constants';

interface SimWindow {
  __sim: {
    latest: {
      tick: number;
      cars: { data: Int32Array; count: number };
      animals?: { count: number };
      guests?: { count: number };
    };
    map: { width: number; height: number };
    setSpeed(multiplier: number): void;
    setPaused(paused: boolean): void;
  };
  __camera: { x: number; y: number; zoom: number; rotation: number };
  __coasterPov?: {
    open(
      rideId: number,
      opts?: { lighting?: 'day' | 'golden-hour'; hud?: boolean; carOverlay?: boolean; trainIndex?: number },
    ): boolean;
    close(): void;
    setLook(opts: { yawDeg?: number; pitchDeg?: number }): void;
    awaitModels(): Promise<void>;
    getState(): {
      active: boolean;
      rideName: string;
      speedKmh: number;
      heightM: number;
      pitchDeg: number;
      progress: number;
      backend: string;
      modelsLoaded: boolean;
    };
  };
}

const ROOT = process.cwd();
const OUT_DIR = resolve(ROOT, '.local/marketing/out');
const SHOTS_DIR = resolve(OUT_DIR, 'screenshots');
mkdirSync(SHOTS_DIR, { recursive: true });

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ONLY = process.env.ONLY_SHOTS ? new Set(process.env.ONLY_SHOTS.split(',')) : null;

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/sprites/manifest.json`);
      if (res.ok) {
        const text = await res.text();
        if (text.trim().startsWith('{')) return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Vite server at ${url} did not serve /sprites/manifest.json within ${timeoutMs}ms`);
}

function spriteIdleTracker(page: Page): () => Promise<void> {
  let pending = 0;
  let lastActivity = Date.now();
  const isSprite = (request: Request) => /\/sprites\//.test(request.url());
  page.on('request', (request) => {
    if (!isSprite(request)) return;
    pending++;
    lastActivity = Date.now();
  });
  const done = (request: Request) => {
    if (!isSprite(request)) return;
    pending = Math.max(0, pending - 1);
    lastActivity = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async () => {
    const deadline = Date.now() + 90_000;
    while (pending > 0 || Date.now() - lastActivity < 1_800) {
      if (Date.now() > deadline) throw new Error('sprite pages did not finish loading');
      await page.waitForTimeout(150);
    }
  };
}

async function aimCamera(
  page: Page,
  focus: readonly [number, number, number],
  zoom: number,
  rotation: Rotation = 0,
): Promise<void> {
  const { width, height } = await page.evaluate(() => {
    const w = window as unknown as SimWindow;
    return { width: w.__sim.map.width, height: w.__sim.map.height };
  });
  const at = new Float64Array(2);
  const [x, y, level] = focus;
  project(
    x * TILE_UNITS + TILE_UNITS / 2,
    y * TILE_UNITS + TILE_UNITS / 2,
    level * Z_STEP,
    width,
    height,
    rotation,
    at,
  );
  await page.evaluate(
    ([cx, cy, z, rot]) => {
      const cam = (window as unknown as SimWindow).__camera;
      cam.rotation = rot!;
      cam.x = cx!;
      cam.y = cy!;
      cam.zoom = z!;
    },
    [at[0], at[1], zoom, rotation],
  );
}

async function setCleanHud(page: Page, clean: boolean): Promise<void> {
  await page.evaluate((enable) => {
    let style = document.getElementById('marketing-clean-hud-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'marketing-clean-hud-style';
      style.textContent = `
        body.marketing-clean-hud #app > :not(#game):not(.coaster-pov-overlay) {
          display: none !important;
        }
        body.marketing-ui-clean .hud {
          display: none !important;
        }
        body.marketing-ui-clean .park-news {
          display: none !important;
        }
      `;
      document.head.appendChild(style);
    }
    document.body.classList.toggle('marketing-clean-hud', enable);
    document.body.classList.toggle('marketing-ui-clean', !enable);
  }, clean);
}

async function waitForTrainInBox(
  page: Page,
  rideIds: readonly number[],
  box: readonly [number, number, number, number],
  minLevel = 0,
  timeoutMs = 20_000,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const hit = await page.evaluate(
      ({ ids, b, minL }) => {
        const { cars } = (window as unknown as SimWindow).__sim.latest;
        for (let i = 0; i < cars.count; i++) {
          const rid = cars.data[i * 4 + 3]! >>> 16;
          if (!ids.includes(rid)) continue;
          const x = cars.data[i * 4]! / 256;
          const y = cars.data[i * 4 + 1]! / 256;
          const level = cars.data[i * 4 + 2]! / 64;
          if (x >= b[0]! && x <= b[2]! && y >= b[1]! && y <= b[3]! && level >= minL) {
            return true;
          }
        }
        return false;
      },
      { ids: rideIds, b: box, minL: minLevel },
    );
    if (hit) return true;
    await page.waitForTimeout(80);
  }
  return false;
}

async function snap1920x1080(page: Page, fileName: string): Promise<void> {
  const raw = await page.screenshot({ timeout: 180_000 });
  const outPath = resolve(SHOTS_DIR, fileName);
  // Downsample 2x DPR (3840x2160) -> ultra-crisp 1920x1080 PNG, or optimize if already 1920x1080
  const meta = await sharp(raw).metadata();
  let pipeline = sharp(raw);
  if (meta.width !== 1920 || meta.height !== 1080) {
    pipeline = pipeline.resize(1920, 1080, { kernel: sharp.kernel.lanczos3 });
  }
  await pipeline.png({ compressionLevel: 9, effort: 8 }).toFile(outPath);
  const stats = await sharp(outPath).stats();
  console.log(
    `  Captured ${fileName} (src ${meta.width}x${meta.height} -> 1920x1080, stdev=${stats.channels[0]!.stdev.toFixed(1)})`,
  );
  if (stats.channels[0]!.stdev < 8) {
    throw new Error(`Screenshot ${fileName} appears blank!`);
  }
}

async function loadParkInBrowser(page: Page, parkId: string): Promise<() => Promise<void>> {
  const saveBytes = readFileSync(resolve(OUT_DIR, `${parkId}.ocsave`));
  const spritesIdle = spriteIdleTracker(page);

  await page.addInitScript(() => {
    localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
    localStorage.setItem('opencoaster-option-day-night-cycle', 'true');
    localStorage.setItem('opencoaster-option-lamp-lighting', 'true');
    localStorage.setItem('opencoaster-option-height-labels', 'false');
    localStorage.setItem('opencoaster-option-gridlines', 'false');
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  const importBtn = page.getByRole('button', { name: 'Import save file' });
  await importBtn.waitFor({ state: 'visible', timeout: 60_000 });

  const chooserPromise = page.waitForEvent('filechooser');
  await importBtn.click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: `${parkId}.ocsave`,
    mimeType: 'application/octet-stream',
    buffer: saveBytes,
  });

  await page.locator('.game-toolbar').waitFor({ state: 'visible', timeout: 60_000 });
  // Confirm WebGL2 is ACTIVE!
  const hudText = await page.locator('.hud').innerText();
  console.log(`  [${parkId}] Renderer HUD: ${hudText.replace(/\s+/g, ' ').trim()}`);
  if (!hudText.includes('WebGL2')) {
    throw new Error(`Expected WebGL2 renderer active, got HUD: ${hudText}`);
  }

  // Close any initial floating windows
  const closeBtns = page.locator('.ui-window button[aria-label^="Close"]');
  while ((await closeBtns.count()) > 0) {
    await closeBtns.first().click();
    await page.waitForTimeout(100);
  }

  // Move mouse to neutral edge so no toolbar hover tooltip appears
  await page.mouse.move(1915, 540);

  // Run briefly at 1x speed so live snapshot publishes car rows, animals, and guests
  await page.evaluate(() => {
    const sim = (window as unknown as SimWindow).__sim;
    sim.setSpeed(1);
    sim.setPaused(false);
  });
  await page.waitForTimeout(1_400);
  return spritesIdle;
}

async function captureCoasterPovFresh(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  parkId: string,
  rideId: number,
  fileName: string,
  opts: {
    lighting?: 'day' | 'golden-hour';
    minHeightLevel?: number;
    yawDeg?: number;
    pitchDeg?: number;
    /** Optional target tile [tx, ty] the coaster car should be roughly looking toward or near. */
    preferredBox?: readonly [number, number, number, number];
  } = {},
): Promise<void> {
  // Use a dedicated fresh 1920x1080 DPR=1 WebGL2 context for 3D Coaster Cam POV so SwiftShader has ample VRAM!
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  try {
    await loadParkInBrowser(page, parkId);
    await setCleanHud(page, true);
    await page.evaluate(() => {
      const sim = (window as unknown as SimWindow).__sim;
      sim.setSpeed(4);
      sim.setPaused(false);
    });

    // Poll car positions BEFORE opening 3D POV so sim runs at full speed until a train reaches the high crest!
    const minLevel = opts.minHeightLevel ?? 13;
    let chosenTrain = 0;
    let bestH = -1;
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const res = await page.evaluate(
        ({ rid, minL, box }) => {
          const { cars } = (window as unknown as SimWindow).__sim.latest;
          // Group cars of this rideId by approximate distance (or just look at lead car of every train)
          const matches: Array<{ idx: number; x: number; y: number; level: number }> = [];
          for (let i = 0; i < cars.count; i++) {
            const r = cars.data[i * 4 + 3]! >>> 16;
            if (r !== rid) continue;
            const x = cars.data[i * 4]! / 256;
            const y = cars.data[i * 4 + 1]! / 256;
            const level = cars.data[i * 4 + 2]! / 64;
            matches.push({ idx: matches.length, x, y, level });
          }
          // Every 5 cars is 1 train on 5-car coasters; check train 0 (car 0) and train 1 (car 5)
          const trains: Array<{ trainIdx: number; x: number; y: number; level: number }> = [];
          for (let t = 0; t * 5 < matches.length; t++) {
            const c = matches[t * 5]!;
            trains.push({ trainIdx: t, x: c.x, y: c.y, level: c.level });
          }
          if (trains.length === 0 && matches.length > 0) {
            trains.push({ trainIdx: 0, x: matches[0]!.x, y: matches[0]!.y, level: matches[0]!.level });
          }
          for (const tr of trains) {
            const inBox =
              !box || (tr.x >= box[0]! && tr.x <= box[2]! && tr.y >= box[1]! && tr.y <= box[3]!);
            if (tr.level >= minL && inBox) return { found: true, ...tr };
          }
          let top = trains[0] ?? { trainIdx: 0, x: 0, y: 0, level: 0 };
          for (const tr of trains) if (tr.level > top.level) top = tr;
          return { found: false, ...top };
        },
        { rid: rideId, minL: minLevel, box: opts.preferredBox ?? null },
      );
      if (res.level > bestH) {
        bestH = res.level;
        chosenTrain = res.trainIdx;
      }
      if (res.found) {
        chosenTrain = res.trainIdx;
        break;
      }
      await page.waitForTimeout(80);
    }

    // Slow to 1x, open 3D POV on the soaring train, await 3D models, fine-tune into descent if needed, then snap!
    await page.evaluate(
      ({ rid, lighting, trainIdx }) => {
        const sim = (window as unknown as SimWindow).__sim;
        sim.setSpeed(1);
        sim.setPaused(false);
        const pov = (window as unknown as SimWindow).__coasterPov;
        if (!pov) throw new Error('window.__coasterPov unavailable');
        const ok = pov.open(rid, { lighting, hud: false, carOverlay: true, trainIndex: trainIdx });
        if (!ok) throw new Error(`__coasterPov.open(${rid}) returned false`);
      },
      { rid: rideId, lighting: opts.lighting ?? 'day', trainIdx: chosenTrain },
    );

    await page.evaluate(async () => {
      await (window as unknown as SimWindow).__coasterPov!.awaitModels();
    });

    // Let train roll 1-4s at 1x speed so we capture it cresting/plunging down a thrilling hill!
    let finalState = await page.evaluate(() => (window as unknown as SimWindow).__coasterPov!.getState());
    const fineEnd = Date.now() + 8_000;
    while (Date.now() < fineEnd) {
      finalState = await page.evaluate(() => (window as unknown as SimWindow).__coasterPov!.getState());
      if (finalState.backend !== 'webgl2') {
        throw new Error(`Coaster POV fell back to ${finalState.backend}`);
      }
      if (finalState.heightM >= 14 && finalState.pitchDeg <= -8 && finalState.speedKmh >= 20) {
        break;
      }
      await page.waitForTimeout(100);
    }

    await page.evaluate(
      ({ yawDeg, pitchDeg }) => {
        (window as unknown as SimWindow).__sim.setPaused(true);
        if (yawDeg !== undefined || pitchDeg !== undefined) {
          (window as unknown as SimWindow).__coasterPov!.setLook({
            yawDeg: yawDeg ?? 0,
            pitchDeg: pitchDeg ?? 0,
          });
        }
      },
      { yawDeg: opts.yawDeg, pitchDeg: opts.pitchDeg },
    );
    await page.waitForTimeout(1_000);
    console.log(
      `  POV state for ${fileName}: ride="${finalState.rideName}" train=${chosenTrain} backend=${finalState.backend} h=${finalState.heightM.toFixed(1)}m speed=${finalState.speedKmh.toFixed(0)}km/h pitch=${finalState.pitchDeg.toFixed(1)}deg`,
    );
    await snap1920x1080(page, fileName);
  } finally {
    await context.close();
  }
}

async function clickTileOnCanvas(page: Page, tileX: number, tileY: number, level = 6): Promise<void> {
  const { width, height, cam } = await page.evaluate(() => {
    const w = window as unknown as SimWindow;
    return {
      width: w.__sim.map.width,
      height: w.__sim.map.height,
      cam: { ...w.__camera },
    };
  });
  const pt = new Float64Array(2);
  project(
    tileX * TILE_UNITS + TILE_UNITS / 2,
    tileY * TILE_UNITS + TILE_UNITS / 2,
    level * Z_STEP,
    width,
    height,
    cam.rotation as Rotation,
    pt,
  );
  const screenX = 1920 / 2 + (pt[0]! - cam.x) * cam.zoom;
  const screenY = 1080 / 2 + (pt[1]! - cam.y) * cam.zoom;
  await page.mouse.click(screenX, screenY);
}

async function captureWildheartSafari(browser: Awaited<ReturnType<typeof chromium.launch>>, meta: Record<string, number>) {
  const needIso =
    !ONLY ||
    ['safari-01-overview-clean.png', 'safari-02-closeup-exhibits.png', 'safari-03-closeup-zoo-coaster.png', 'safari-05-ingame-ui.png'].some(
      (s) => ONLY.has(s),
    );
  if (needIso) {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const spritesIdle = await loadParkInBrowser(page, 'wildheart-safari');

    // 1. safari-01-overview-clean.png — Full-bleed HUD-hidden grand isometric overview (zero dark map corners!)
    if (!ONLY || ONLY.has('safari-01-overview-clean.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => {
        const sim = (window as unknown as SimWindow).__sim;
        sim.setSpeed(2);
        sim.setPaused(false);
      });
      await aimCamera(page, [43, 44, 6], 0.74, 0);
      await waitForTrainInBox(page, [meta.looperId!], [45, 18, 66, 31], 8, 12_000);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'safari-01-overview-clean.png');
    }

    // 2. safari-02-closeup-exhibits.png — Zoom ~2.15x HUD-hidden hero close-up
    if (!ONLY || ONLY.has('safari-02-closeup-exhibits.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(false));
      await aimCamera(page, [41, 45, 6], 2.15, 0);
      await page.waitForTimeout(600);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'safari-02-closeup-exhibits.png');
    }

    // 3. safari-03-closeup-zoo-coaster.png — Zoom ~1.95x HUD-hidden hero close-up
    if (!ONLY || ONLY.has('safari-03-closeup-zoo-coaster.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => {
        const sim = (window as unknown as SimWindow).__sim;
        sim.setSpeed(2);
        sim.setPaused(false);
      });
      await aimCamera(page, [47, 34, 7], 1.95, 0);
      await waitForTrainInBox(page, [meta.looperId!], [45, 20, 62, 31], 7, 15_000);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'safari-03-closeup-zoo-coaster.png');
    }

    // 5. safari-05-ingame-ui.png — Authentic playable-in-browser UI shot with Zoo Exhibit window open!
    if (!ONLY || ONLY.has('safari-05-ingame-ui.png')) {
      await loadParkInBrowser(page, 'wildheart-safari');
      await setCleanHud(page, false);
      await aimCamera(page, [41, 44, 6], 1.3, 0);
      await page.waitForTimeout(500);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(500);

      await clickTileOnCanvas(page, 48, 39, 6);
      await page.waitForTimeout(500);
      if ((await page.locator('.ui-window').count()) === 0) {
        await page.evaluate(() => (document.querySelector('button[data-action="park"]') as HTMLElement | null)?.click());
        await page.waitForTimeout(400);
      }
      await page.mouse.move(1915, 540);
      await page.waitForTimeout(600);
      await snap1920x1080(page, 'safari-05-ingame-ui.png');
    }

    await context.close();
  }

  // 4. safari-04-coaster-pov.png — True 3D First-Person Coaster Cam POV plunging over the Safari Zoo!
  if (!ONLY || ONLY.has('safari-04-coaster-pov.png')) {
    await captureCoasterPovFresh(browser, 'wildheart-safari', meta.looperId!, 'safari-04-coaster-pov.png', {
      lighting: 'day',
      minHeightLevel: 14,
      yawDeg: 8,
      pitchDeg: -4,
    });
  }
}

async function captureCoralCove(browser: Awaited<ReturnType<typeof chromium.launch>>, meta: Record<string, number>) {
  const needIso =
    !ONLY ||
    ['tropical-01-overview-clean.png', 'tropical-02-closeup-waterpark.png', 'tropical-03-closeup-boardwalk.png', 'tropical-05-ingame-ui.png'].some(
      (s) => ONLY.has(s),
    );
  if (needIso) {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const spritesIdle = await loadParkInBrowser(page, 'coral-cove');

    // 1. tropical-01-overview-clean.png — Full-bleed HUD-hidden grand turquoise lagoon overview (zero dark corners!)
    if (!ONLY || ONLY.has('tropical-01-overview-clean.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(false));
      await aimCamera(page, [43, 45, 6], 0.73, 0);
      await page.waitForTimeout(800);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'tropical-01-overview-clean.png');
    }

    // 2. tropical-02-closeup-waterpark.png
    if (!ONLY || ONLY.has('tropical-02-closeup-waterpark.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => {
        const sim = (window as unknown as SimWindow).__sim;
        sim.setSpeed(2);
        sim.setPaused(false);
      });
      await aimCamera(page, [41, 43, 6], 2.05, 0);
      await page.waitForTimeout(1_200);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'tropical-02-closeup-waterpark.png');
    }

    // 3. tropical-03-closeup-boardwalk.png
    if (!ONLY || ONLY.has('tropical-03-closeup-boardwalk.png')) {
      await setCleanHud(page, true);
      await page.evaluate(() => {
        const sim = (window as unknown as SimWindow).__sim;
        sim.setSpeed(2);
        sim.setPaused(false);
      });
      await aimCamera(page, [54, 65, 6], 2.05, 0);
      await waitForTrainInBox(page, [meta.invertedId!], [55, 66, 74, 80], 7, 15_000);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(800);
      await snap1920x1080(page, 'tropical-03-closeup-boardwalk.png');
    }

    // 5. tropical-05-ingame-ui.png — Authentic playable-in-browser UI shot of Coral Cove with Park window open!
    if (!ONLY || ONLY.has('tropical-05-ingame-ui.png')) {
      await setCleanHud(page, false);
      await aimCamera(page, [44, 48, 6], 1.15, 0);
      await page.waitForTimeout(500);
      await page.evaluate(() => (window as unknown as SimWindow).__sim.setPaused(true));
      await spritesIdle();
      await page.waitForTimeout(400);

      await page.evaluate(() => {
        const btn = document.querySelector('button[data-action="park"]') as HTMLElement | null;
        btn?.click();
      });
      await page.mouse.move(1915, 540);
      await page.waitForTimeout(600);
      await snap1920x1080(page, 'tropical-05-ingame-ui.png');
    }

    await context.close();
  }

  // 4. tropical-04-coaster-pov.png — True 3D First-Person Coaster Cam POV on Reef Looper (Crimson & Gold)
  // plunging down over the central turquoise lagoon looking INWARD across Coral Cove!
  if (!ONLY || ONLY.has('tropical-04-coaster-pov.png')) {
    await captureCoasterPovFresh(browser, 'coral-cove', meta.reefLooperId!, 'tropical-04-coaster-pov.png', {
      lighting: 'day',
      minHeightLevel: 14,
      yawDeg: 0,
      pitchDeg: -5,
    });
  }
}

async function main() {
  const parksMeta = JSON.parse(readFileSync(resolve(OUT_DIR, 'parks-meta.json'), 'utf8'));

  // Start Vite dev server cleanly without HMR/watch reloads
  console.log('Starting Vite dev server on port 4173...');
  const vite = spawn('corepack', ['pnpm', 'exec', 'vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  vite.stderr.on('data', (d) => {
    const s = String(d);
    if (s.includes('Error')) process.stderr.write(s);
  });

  try {
    await waitForServer(BASE_URL);
    console.log('Vite dev server ready & /sprites/manifest.json verified!');

    const browser = await chromium.launch({
      executablePath: '/usr/bin/google-chrome',
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu-rasterization',
        '--window-size=1920,1080',
      ],
    });

    try {
      const needSafari = !ONLY || Array.from(ONLY).some((s) => s.startsWith('safari-'));
      const needTropical = !ONLY || Array.from(ONLY).some((s) => s.startsWith('tropical-'));
      if (needSafari) {
        console.log('\n--- Capturing Wildheart Safari & Coaster Reserve (5 shots) ---');
        await captureWildheartSafari(browser, parksMeta.safari);
      }
      if (needTropical) {
        console.log('\n--- Capturing Coral Cove Tropical Lagoon Resort (5 shots) ---');
        await captureCoralCove(browser, parksMeta.tropical);
      }
    } finally {
      await browser.close();
    }
  } finally {
    vite.kill('SIGTERM');
  }
  console.log('\nAll requested marketing screenshots captured cleanly!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
