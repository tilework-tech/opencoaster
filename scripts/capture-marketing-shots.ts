import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:4173';
const PARKS_DIR = join(process.cwd(), '.local', 'marketing', 'parks');
const SHOTS_DIR = join(process.cwd(), '.local', 'marketing', 'shots');
mkdirSync(SHOTS_DIR, { recursive: true });

interface CamTarget {
  tx: number;
  ty: number;
  tz: number;
  zoom: number;
  rotation: 0 | 1 | 2 | 3;
}

const PRESERVE_GL_BUFFER_SCRIPT = `
(() => {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    if (type === 'webgl2' || type === 'webgl') {
      return orig.call(this, type, { ...(opts || {}), preserveDrawingBuffer: true });
    }
    return orig.call(this, type, opts);
  };
})();
`;

async function setCamera(page: import('@playwright/test').Page, cam: CamTarget): Promise<void> {
  await page.evaluate(({ tx, ty, tz, zoom, rotation }) => {
    const W = 80;
    const H = 80;
    let rx = tx;
    let ry = ty;
    if (rotation === 1) {
      rx = H - ty;
      ry = tx;
    } else if (rotation === 2) {
      rx = W - tx;
      ry = H - ty;
    } else if (rotation === 3) {
      rx = ty;
      ry = W - tx;
    }
    const c = (window as unknown as { __camera: { x: number; y: number; zoom: number; rotation: number } }).__camera;
    c.rotation = rotation;
    c.zoom = zoom;
    c.x = (rx - ry) * 32;
    c.y = (rx + ry) * 16 - tz * 16;
  }, cam);
}

async function waitForAtlasesReady(page: import('@playwright/test').Page, minWaitMs = 2000): Promise<void> {
  const start = Date.now();
  let lastCount = -1;
  let stableSince = Date.now();

  while (Date.now() - start < 24_000) {
    const info = await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const spriteEntries = entries.filter((e) => e.name.includes('/sprites/'));
      const pending = spriteEntries.filter((e) => e.responseEnd === 0).length;
      return { total: spriteEntries.length, pending };
    });
    if (info.total !== lastCount || info.pending > 0) {
      lastCount = info.total;
      stableSince = Date.now();
    }
    if (Date.now() - stableSince >= 1400 && Date.now() - start >= minWaitMs && info.pending === 0) {
      break;
    }
    await page.waitForTimeout(250);
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        );
      }),
  );
}

async function snapWebGLCanvas(
  page: import('@playwright/test').Page,
  selector: string,
  outFile: string,
): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const dataUrl = await page.evaluate((sel) => {
    const canvas = document.querySelector<HTMLCanvasElement>(sel);
    if (!canvas) throw new Error(`Canvas not found: ${sel}`);
    return canvas.toDataURL('image/png');
  }, selector);
  const buf = Buffer.from(dataUrl.split(',')[1]!, 'base64');
  writeFileSync(join(SHOTS_DIR, outFile), buf);
  console.log(`  [SHOT] ${outFile} (${(buf.length / 1024).toFixed(0)} KB)`);
  if (buf.length < 100_000) {
    throw new Error(`Captured blank/corrupt PNG (${buf.length} bytes) for ${outFile}!`);
  }
}

async function openParkSession(parkSlug: string) {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--renderer-process-limit=1',
      '--disk-cache-size=1',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  await context.addInitScript(PRESERVE_GL_BUFFER_SCRIPT);
  const page = await context.newPage();

  const bytes = readFileSync(join(PARKS_DIR, `${parkSlug}.ocsave`));
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

  // Click Sandbox directly so ZERO extra Starter Park ride atlases consume SwiftShader RAM!
  const sandboxBtn = page.getByRole('button', { name: 'Sandbox', exact: true });
  await sandboxBtn.waitFor({ state: 'visible', timeout: 30_000 });
  await sandboxBtn.click();

  await page.locator('.hud').waitFor({ state: 'visible', timeout: 30_000 });

  // Import Save v58 park
  const saveBtn = page.getByRole('button', { name: 'Save / Load' });
  await saveBtn.waitFor({ state: 'visible', timeout: 20_000 });
  await saveBtn.click();
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: `${parkSlug}.ocsave`,
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await page.locator('.save-menu').waitFor({ state: 'hidden', timeout: 20_000 });

  // Advance live ticks so all coaster car rows publish & trains are flying mid-drop/mid-loop!
  await page.waitForTimeout(2500);
  await waitForAtlasesReady(page, 2500);

  const hudInfo = await page.evaluate(() => {
    const hud = document.querySelector('.hud')?.textContent ?? '';
    const canvas = document.querySelector<HTMLCanvasElement>('#game');
    return {
      hud: hud.replace(/\s+/g, ' ').trim(),
      canvasW: canvas?.width ?? 0,
      canvasH: canvas?.height ?? 0,
    };
  });
  console.log(`  [LOADED ${parkSlug}] canvas=${hudInfo.canvasW}x${hudInfo.canvasH} hud="${hudInfo.hud}"`);
  if (!hudInfo.hud.toLowerCase().includes('webgl2')) {
    throw new Error(`Expected WebGL2 renderer, got HUD: ${hudInfo.hud}`);
  }
  return { browser, page };
}

async function captureIngameUi(
  page: import('@playwright/test').Page,
  cam: CamTarget,
  rideNameRegex: RegExp,
  outFile: string,
): Promise<void> {
  await setCamera(page, cam);
  await waitForAtlasesReady(page, 2200);

  // Open Rides list -> Hero Coaster window -> close Rides list so ONLY 1 tidy window is visible!
  await page.getByRole('button', { name: 'Rides', exact: true }).click();
  const ridesWin = page.locator('[data-panel="ride-list"]');
  await ridesWin.waitFor({ state: 'visible', timeout: 12_000 });
  await ridesWin.getByRole('button', { name: rideNameRegex }).first().click();

  await ridesWin.locator('.ui-titlebtn').last().click();
  await page.waitForTimeout(300);

  // Tuck the single tidy inspection window cleanly to the top-right and clear import-time status banner
  await page.evaluate(() => {
    const win = document.querySelector<HTMLElement>('.ui-window');
    if (win) {
      win.style.left = '1450px';
      win.style.top = '88px';
    }
    const toast = document.querySelector<HTMLElement>('.tool-status');
    if (toast) toast.style.display = 'none';
  });
  await page.waitForTimeout(500);

  // Freeze crisp WebGL2 frame onto a static <img> behind the live DOM HUD & window
  await page.evaluate(async () => {
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
    const dataUrl = canvas.toDataURL('image/png');
    const img = document.createElement('img');
    img.id = '__frozen-webgl-backdrop';
    img.src = dataUrl;
    img.style.cssText = 'position:fixed;inset:0;width:100vw;height:100dvh;object-fit:cover;z-index:0;pointer-events:none;';
    await img.decode();
    canvas.parentElement!.insertBefore(img, canvas);
    canvas.style.display = 'none';
  });

  await page.screenshot({ path: join(SHOTS_DIR, outFile), timeout: 30_000 });
  console.log(`  [SHOT] ${outFile} (in-game UI)`);

  await page.evaluate(() => {
    document.querySelector('#__frozen-webgl-backdrop')?.remove();
    const canvas = document.querySelector<HTMLCanvasElement>('#game');
    if (canvas) canvas.style.display = 'block';
  });
}

async function captureCoasterPov(
  page: import('@playwright/test').Page,
  rideId: number,
  outFile: string,
  opts: {
    lighting: 'day' | 'golden-hour';
    yawDeg: number;
    pitchDeg: number;
    minHeightM: number;
    maxPitchDeg: number;
  },
): Promise<void> {
  // Open POV directly on the hero coaster using window.__coasterPov.open()
  await page.evaluate((id) => {
    const pov = (window as unknown as {
      __coasterPov: { open(rideId: number, opts?: { trainIndex?: number }): boolean };
    }).__coasterPov;
    pov.open(id, { trainIndex: 0 });
  }, rideId);

  await page.locator('.coaster-pov-overlay').waitFor({ state: 'visible', timeout: 15_000 });
  await page.evaluate(async () => {
    const pov = (window as unknown as {
      __coasterPov: { awaitModels(): Promise<void> };
    }).__coasterPov;
    await pov.awaitModels();
  });

  await page.evaluate(({ lighting, yawDeg, pitchDeg }) => {
    const pov = (window as unknown as {
      __coasterPov: {
        setLighting(mode: string): void;
        setHudVisible(v: boolean): void;
        setCarOverlayVisible(v: boolean): void;
        setLook(opts: { yawDeg: number; pitchDeg: number }): void;
      };
    }).__coasterPov;
    pov.setLighting(lighting);
    pov.setHudVisible(false);
    pov.setCarOverlayVisible(true);
    pov.setLook({ yawDeg, pitchDeg });
  }, opts);

  // Speed up sim briefly using keyboard shortcut or poll both trains until one hits the BIG DROP!
  let bestState: {
    backend: string;
    modelsLoaded: boolean;
    pitchDeg: number;
    heightM: number;
    speedKmh: number;
    progress: number;
    trainIndex: number;
    trainCount: number;
  } | null = null;

  const deadline = Date.now() + 42_000;
  let lastSwitch = Date.now();
  let curTrain = 0;

  while (Date.now() < deadline) {
    const st = await page.evaluate(() => {
      return (window as unknown as {
        __coasterPov: {
          getState(): {
            backend: string;
            modelsLoaded: boolean;
            pitchDeg: number;
            heightM: number;
            speedKmh: number;
            progress: number;
            trainIndex: number;
            trainCount: number;
          };
        };
      }).__coasterPov.getState();
    });
    bestState = st;

    // Catch the train diving down the steep high-altitude drop or soaring through loops!
    if (
      st.backend === 'webgl2' &&
      st.modelsLoaded &&
      ((st.pitchDeg <= opts.maxPitchDeg && st.pitchDeg > -48 && st.heightM >= opts.minHeightM) ||
        (st.speedKmh >= 60 && st.heightM >= opts.minHeightM - 2 && st.pitchDeg < 2))
    ) {
      break;
    }

    // If current train is sitting in the station (speed < 5) and there's a second train, switch to it!
    if (st.speedKmh < 5 && st.trainCount > 1 && Date.now() - lastSwitch > 2500) {
      curTrain = (curTrain + 1) % st.trainCount;
      lastSwitch = Date.now();
      await page.evaluate(
        ({ id, ti, lighting, yawDeg, pitchDeg }) => {
          const pov = (window as unknown as {
            __coasterPov: {
              open(rideId: number, opts?: { trainIndex?: number }): boolean;
              setLighting(mode: string): void;
              setHudVisible(v: boolean): void;
              setCarOverlayVisible(v: boolean): void;
              setLook(opts: { yawDeg: number; pitchDeg: number }): void;
            };
          }).__coasterPov;
          pov.open(id, { trainIndex: ti });
          pov.setLighting(lighting);
          pov.setHudVisible(false);
          pov.setCarOverlayVisible(true);
          pov.setLook({ yawDeg, pitchDeg });
        },
        { id: rideId, ti: curTrain, ...opts },
      );
    }
    await page.waitForTimeout(80);
  }

  await snapWebGLCanvas(page, '.coaster-pov-canvas', outFile);
  console.log(`    POV state=${JSON.stringify(bestState)}`);
  if (bestState?.backend !== 'webgl2' || !bestState?.modelsLoaded) {
    throw new Error(`POV did not render in WebGL2 with 3D models: ${JSON.stringify(bestState)}`);
  }

  await page.evaluate(() => {
    (window as unknown as { __coasterPov: { close(): void } }).__coasterPov.close();
  });
  await page.waitForTimeout(250);
}

async function capturePark1(): Promise<void> {
  console.log('\n=== CAPTURING DRAGONSPIRE MEDIEVAL KINGDOM (5 SHOTS) ===');
  const { browser, page } = await openParkSession('dragonspire-medieval');
  const polishOnly = process.env.POLISH_ONLY === '1';
  try {
    if (!polishOnly) {
      const onlyCloseups = process.env.ONLY_CLOSEUPS === '1';
      if (!onlyCloseups) {
        // 1. Grand isometric overview (clean full-bleed HUD-hidden, zoom 0.86 eliminates corner edges!)
        await setCamera(page, { tx: 42, ty: 39, tz: 6, zoom: 0.86, rotation: 0 });
        await waitForAtlasesReady(page, 3500);
        await snapWebGLCanvas(page, '#game', 'medieval-01-overview-clean.png');
      }

      // 2. Hero close-up: Castle Courtyards, Keeps, Moats, Coasters, Fountains & Guests (native 2.0x 1920x1080!)
      await setCamera(page, { tx: 37, ty: 35, tz: 6, zoom: 2.0, rotation: 0 });
      await waitForAtlasesReady(page, 2500);
      await snapWebGLCanvas(page, '#game', 'medieval-02-closeup-castle.png');

      // 3. Hero close-up: Pirate Cove Harbor & Spooky Hillside (native 2.0x 1920x1080!)
      await setCamera(page, { tx: 61, ty: 46, tz: 5, zoom: 2.0, rotation: 0 });
      await waitForAtlasesReady(page, 2500);
      await snapWebGLCanvas(page, '#game', 'medieval-03-closeup-harbor.png');

      if (onlyCloseups) return;
    }

    // 5. Authentic playable-in-browser UI shot with compact classic HUD + 1 tidy window
    await captureIngameUi(
      page,
      { tx: 41, ty: 38, tz: 6, zoom: 1.0, rotation: 0 },
      /Iron Vortex/i,
      'medieval-05-ingame-ui.png',
    );

    // 4. True 3D First-Person Coaster Cam POV plunging SOUTH-WEST over Dragonspire Castle, Moat & Twin Vertical Loops!
    // Cobalt Twin-Loop (rideId=2) sits at North-East (44,10) and plunges straight toward Castle Citadel (39,35)!
    await captureCoasterPov(page, 2, 'medieval-04-coaster-pov.png', {
      lighting: 'day',
      yawDeg: 14,
      pitchDeg: 3,
      minHeightM: 14,
      maxPitchDeg: -6,
    });
  } finally {
    await browser.close();
  }
}

async function capturePark2(): Promise<void> {
  console.log('\n=== CAPTURING REDROCK CANYON OUTPOST (5 SHOTS) ===');
  const { browser, page } = await openParkSession('redrock-canyon');
  const polishOnly = process.env.POLISH_ONLY === '1';
  try {
    if (!polishOnly) {
      // 6. Grand Redrock Canyon multi-coaster overview (clean full-bleed HUD-hidden, zoom 0.86!)
      await setCamera(page, { tx: 41, ty: 40, tz: 7, zoom: 0.86, rotation: 0 });
      await waitForAtlasesReady(page, 3500);
      await snapWebGLCanvas(page, '#game', 'canyon-01-overview-clean.png');

      // 7. Hero close-up: Coasters diving over canyon cliffs, river bridges, oasis & cacti/palms (~2.1x)
      await setCamera(page, { tx: 43, ty: 38, tz: 5, zoom: 2.1, rotation: 0 });
      await waitForAtlasesReady(page, 2500);
      await snapWebGLCanvas(page, '#game', 'canyon-02-closeup-ravine.png');

      // 8. Hero close-up: Bustling canyon-rim boardwalk with drop towers, stalls, queues & balloon crowds (~2.2x)
      await setCamera(page, { tx: 37, ty: 49, tz: 7, zoom: 2.2, rotation: 0 });
      await waitForAtlasesReady(page, 2500);
      await snapWebGLCanvas(page, '#game', 'canyon-03-closeup-boardwalk.png');
    }

    // 10. Authentic playable-in-browser UI shot of Redrock Canyon
    await captureIngameUi(
      page,
      { tx: 40, ty: 41, tz: 7, zoom: 1.0, rotation: 0 },
      /Horizon Giant/i,
      'canyon-05-ingame-ui.png',
    );

    if (!polishOnly) {
      // 9. True 3D First-Person Coaster Cam POV plunging down Redrock Canyon!
      await captureCoasterPov(page, 0, 'canyon-04-coaster-pov.png', {
        lighting: 'day',
        yawDeg: 0,
        pitchDeg: 2,
        minHeightM: 22,
        maxPitchDeg: -10,
      });
    }
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const only = process.env.ONLY_PARK;
  if (!only || only === '1') await capturePark1();
  if (!only || only === '2') await capturePark2();
  console.log('\nALL REQUESTED SCREENSHOTS CAPTURED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
