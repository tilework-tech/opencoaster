/**
 * Isometric park frame-time benchmark. Loads a save into the dev server in headless Chromium
 * (SwiftShader WebGL2, or Canvas2D with WebGL disabled), holds the camera still or pans it, and
 * reports per-frame times. Usage:
 *   node bench/render/frame-time.mjs --url http://127.0.0.1:5173 --park a.ocsave[,b.ocsave]
 *     [--renderer webgl2,canvas2d] [--mode static,static-out,pan-out] [--seconds 8] [--runs 1]
 *     [--sync N] [--still-dir dir] [--profile-dir dir] [--json out.json] [--storage key=value,...]
 * Modes: `static` (zoom 1, camera still), `static-out` (zoom 0.5), `pan-out` (zoom 0.5, camera
 * sweeping a fixed path by a fixed step each frame). The simulation keeps running during timing.
 * `frame` is the interval between successive animation frames, so it covers JavaScript, GPU
 * (SwiftShader) and compositing; `work` is the time inside animation-frame callbacks. With
 * `--sync N` the app's frame loop is held and N renderer draws are timed one by one, each
 * flushed with a one-pixel readback: steadier numbers for comparing changes to the renderer.
 * `--still-dir` also writes a deterministic still per park, renderer and zoom: the simulation is
 * stepped exactly one tick after load and paused, and the page clock is frozen, so two builds of
 * the same save can be compared pixel for pixel (see compare-stills.mjs). `--profile-dir` saves a
 * CPU profile of each timed window.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const url = arg('url', 'http://127.0.0.1:5173');
const parks = arg('park', '').split(',').filter(Boolean);
const renderers = arg('renderer', 'webgl2,canvas2d').split(',');
const modes = arg('mode', 'static,static-out,pan-out').split(',');
const seconds = Number(arg('seconds', '8'));
const runs = Number(arg('runs', '1'));
const stillDir = arg('still-dir', '');
const jsonOut = arg('json', '');
const profileDir = arg('profile-dir', '');
const syncDraws = Number(arg('sync', '0'));
/** Extra local-storage entries, e.g. `opencoaster-option-lamp-lighting=false`. */
const storage = arg('storage', '');
if (parks.length === 0) throw new Error('--park is required');

const MODES = {
  static: { zoom: 1, pan: false },
  'static-out': { zoom: 0.5, pan: false },
  'pan-out': { zoom: 0.5, pan: true },
};

function pct(sorted, p) {
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
function summarize(samples) {
  const s = [...samples].sort((a, b) => a - b);
  return { median: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99) };
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openPark(renderer, parkPath, paused = false) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.addInitScript(
    ({ renderer, storage }) => {
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
      for (const entry of storage.split(',').filter(Boolean)) {
        const at = entry.indexOf('=');
        localStorage.setItem(entry.slice(0, at), entry.slice(at + 1));
      }
      if (renderer === 'canvas2d') {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
          return original.call(this, type, ...args);
        };
      }
      // Frame hooks: an optional per-frame camera step before the app's callbacks, timing of all
      // callbacks of one frame, and a clock that can be frozen for stills.
      const realNow = performance.now.bind(performance);
      let frozen = null;
      performance.now = () => (frozen === null ? realNow() : frozen);
      const raf = window.requestAnimationFrame.bind(window);
      let queue = [];
      const bench = {
        work: [],
        gaps: [],
        on: false,
        last: 0,
        step: null,
        held: false,
        freeze(t) {
          frozen = t;
        },
        hold(on) {
          bench.held = on;
          if (!on && queue.length && !scheduled) {
            scheduled = true;
            raf(pump);
          }
        },
      };
      window.__bench = bench;
      const pump = (t) => {
        if (bench.held) {
          scheduled = false;
          return;
        }
        const callbacks = queue;
        queue = [];
        scheduled = false;
        const start = realNow();
        if (bench.step) bench.step();
        const stamp = frozen === null ? t : frozen;
        for (const cb of callbacks) cb(stamp);
        const end = realNow();
        if (bench.on) {
          bench.work.push(end - start);
          if (bench.last) bench.gaps.push(start - bench.last);
        }
        bench.last = start;
      };
      let scheduled = false;
      window.requestAnimationFrame = (cb) => {
        queue.push(cb);
        if (!scheduled && !bench.held) {
          scheduled = true;
          raf(pump);
        }
        return queue.length;
      };
    },
    { renderer, storage },
  );
  await page.goto(url);
  await page.getByRole('button', { name: 'New game' }).click();
  await page
    .locator('.scenario-card')
    .filter({ hasText: 'Starter Park' })
    .getByRole('button', { name: 'Start', exact: true })
    .click();
  await page.locator('.park-veil').waitFor({ state: 'hidden', timeout: 120_000 });
  const toolbar = page.locator('.game-toolbar');
  if (paused) await toolbar.getByRole('button', { name: 'Pause', exact: true }).click();
  await toolbar.getByRole('button', { name: 'Game options', exact: true }).click();
  await page.getByRole('button', { name: 'Save, load and quit…' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await (
    await chooser
  ).setFiles({
    name: basename(parkPath),
    mimeType: 'application/octet-stream',
    buffer: readFileSync(parkPath),
  });
  await page.getByText('Imported save file.').waitFor({ state: 'attached' });
  await page.locator('.park-veil').waitFor({ state: 'hidden', timeout: 120_000 });
  const closeButtons = page.locator('.ui-window button[aria-label^="Close"]');
  while (await closeButtons.count()) await closeButtons.first().click();
  const backend = await page.evaluate(() => document.querySelector('.hud')?.textContent ?? '');
  if (!backend.toLowerCase().includes(renderer.toLowerCase()))
    throw new Error(`expected ${renderer} in HUD, got: ${backend}`);
  return { context, page };
}

/** Centres the camera on the middle of the map at the mode's zoom; returns the centre. */
async function placeCamera(page, zoom) {
  return page.evaluate(async (zoom) => {
    const { project } = await import('/src/render/projection.ts');
    const { TILE_UNITS, Z_STEP } = await import('/src/sim/core/constants.ts');
    const m = window.__map;
    const c = window.__camera;
    const x = m.width >> 1;
    const y = m.height >> 1;
    const out = new Float64Array(2);
    project(
      x * TILE_UNITS,
      y * TILE_UNITS,
      m.heights[y * m.width + x] * Z_STEP,
      m.width,
      m.height,
      c.rotation,
      out,
    );
    c.x = out[0];
    c.y = out[1];
    c.zoom = zoom;
    return { x: c.x, y: c.y };
  }, zoom);
}

/**
 * Visits every view the timed modes use (zoom 1, and points along the zoom 0.5 pan sweep) so
 * lazily loaded art is in place before timing; otherwise its one-off loads land in whichever
 * mode first needs them.
 */
async function warmUp(page) {
  const centre = await placeCamera(page, 1);
  await page.waitForTimeout(2000);
  for (let step = 0; step <= 8; step++) {
    const t = step / 8;
    await page.evaluate(
      ({ centre, t }) => {
        const c = window.__camera;
        c.zoom = 0.5;
        c.x = centre.x + (t - 0.5) * 1900;
        c.y = centre.y + (t - 0.5) * 950;
      },
      { centre, t },
    );
    await page.waitForTimeout(1200);
  }
}

async function measure(page, mode, profileFile) {
  const { zoom, pan } = MODES[mode];
  const centre = await placeCamera(page, zoom);
  await page.evaluate(
    ({ centre, pan }) => {
      const c = window.__camera;
      let frame = 0;
      window.__bench.step = pan
        ? () => {
            // A fixed diagonal sweep: 240 frames out and back across about 1,900 x 950 px.
            const phase = frame++ % 480;
            const t = phase < 240 ? phase / 240 : (480 - phase) / 240;
            c.x = centre.x + (t - 0.5) * 1900;
            c.y = centre.y + (t - 0.5) * 950;
          }
        : null;
    },
    { centre, pan },
  );
  await page.waitForTimeout(4000);
  let cdp = null;
  if (profileFile) {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
  }
  const result = syncDraws
    ? await page.evaluate(async (n) => {
        // Hold the app's frame loop and time the renderer's own draw, flushed to the GPU.
        const b = window.__bench;
        b.hold(true);
        await new Promise((r) => setTimeout(r, 200));
        const r = window.__renderer;
        const canvas = document.querySelector('canvas');
        const gl = r.gl;
        const ctx = gl ? null : canvas.getContext('2d');
        const px = new Uint8Array(4);
        const flush = () =>
          gl
            ? gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
            : ctx.getImageData(0, 0, 1, 1);
        const work = [];
        for (let i = 0; i < n + 3; i++) {
          if (b.step) b.step();
          const t0 = performance.now();
          r.draw(window.__sim.latest, window.__camera);
          flush();
          if (i >= 3) work.push(performance.now() - t0);
        }
        b.step = null;
        b.hold(false);
        return { work, gaps: work };
      }, syncDraws)
    : await page.evaluate(async (seconds) => {
        const b = window.__bench;
        b.work = [];
        b.gaps = [];
        b.last = 0;
        b.on = true;
        await new Promise((r) => setTimeout(r, seconds * 1000));
        b.on = false;
        b.step = null;
        return { work: b.work, gaps: b.gaps };
      }, seconds);
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop');
    writeFileSync(profileFile, JSON.stringify(profile));
  }
  return result;
}

/**
 * Steps exactly one tick from the save's state, holds the park and the page clock, and writes the
 * canvas area. Returns the tick and a hash of every snapshot array (equal hashes mean equal
 * simulation state), or null when the worker ran more than one tick so the caller can retry.
 */
async function captureStill(page, mode, file) {
  const { zoom } = MODES[mode];
  await placeCamera(page, zoom);
  const state = await page.evaluate(async () => {
    const sim = window.__sim;
    const start = sim.latest.tick;
    sim.setSpeed(0.02);
    sim.setPaused(false);
    while (sim.latest.tick === start) await new Promise((r) => setTimeout(r, 5));
    sim.setPaused(true);
    await new Promise((r) => setTimeout(r, 500));
    const snap = sim.latest;
    if (snap.tick !== start + 1) return null;
    let hash = 0;
    for (const value of Object.values(snap)) {
      const array = ArrayBuffer.isView(value?.data)
        ? value.data
        : ArrayBuffer.isView(value)
          ? value
          : null;
      if (array) for (let i = 0; i < array.length; i++) hash = (hash * 31 + array[i]) | 0;
    }
    window.__bench.freeze(1_000_000);
    return { tick: snap.tick, hash };
  });
  if (!state) return null;
  await page.waitForTimeout(2500);
  // Only the world canvas: DOM panels (the news ticker) and the weather overlay canvas, which
  // eases with the number of frames drawn, are not part of the renderer under test.
  await page.locator('canvas').first().screenshot({
    path: file,
    style: '* { visibility: hidden !important; } #game { visibility: visible !important; }',
  });
  return state;
}

const rows = [];
const stills = [];
for (const parkPath of parks) {
  const park = basename(parkPath).replace(/\.ocsave$/, '');
  for (const renderer of renderers) {
    for (let run = 0; run < runs; run++) {
      const { context, page } = await openPark(renderer, parkPath);
      await warmUp(page);
      for (const mode of modes) {
        if (profileDir) mkdirSync(profileDir, { recursive: true });
        const r = await measure(
          page,
          mode,
          profileDir ? join(profileDir, `${park}-${renderer}-${mode}.cpuprofile`) : '',
        );
        const frame = summarize(r.gaps);
        const work = summarize(r.work);
        const row = {
          park,
          renderer,
          mode,
          run,
          frames: r.gaps.length,
          frame,
          work,
          samples: r.gaps,
        };
        rows.push(row);
        console.log(
          `${park.padEnd(30)} ${renderer.padEnd(8)} ${mode.padEnd(10)} n=${String(r.gaps.length).padStart(4)} ` +
            `frame p50 ${frame.median.toFixed(1)} p95 ${frame.p95.toFixed(1)} p99 ${frame.p99.toFixed(1)} | ` +
            `work p50 ${work.median.toFixed(1)} p95 ${work.p95.toFixed(1)} p99 ${work.p99.toFixed(1)}`,
        );
      }
      if (stillDir && run === 0) {
        mkdirSync(stillDir, { recursive: true });
        // Load fresh so the still always starts from the save's own tick.
        await context.close();
        for (const mode of ['static', 'static-out']) {
          let state = null;
          for (let attempt = 0; attempt < 5 && !state; attempt++) {
            const fresh = await openPark(renderer, parkPath, true);
            state = await captureStill(
              fresh.page,
              mode,
              join(stillDir, `${park}-${renderer}-${mode}.png`),
            );
            await fresh.context.close();
          }
          if (!state) throw new Error(`could not hold ${park} at one tick after load`);
          stills.push({ park, renderer, mode, ...state });
          console.log(`still ${park} ${renderer} ${mode} tick ${state.tick} hash ${state.hash}`);
        }
      } else await context.close();
    }
  }
}
await browser.close();
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2));
if (stillDir) writeFileSync(join(stillDir, 'stills.json'), JSON.stringify(stills, null, 2));
