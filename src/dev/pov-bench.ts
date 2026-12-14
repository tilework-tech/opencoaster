import {
  buildAllPovTracksFromSnapshot,
  findRideLeadCars,
  samplePovSpline,
} from '../render/coaster-pov-camera';
import type { PovTrackSpline } from '../render/coaster-pov-camera';
import { CoasterPovCanvas2DFallback, CoasterPovWebGL2Renderer } from '../render/coaster-pov';
import type { PovLightingPreset, PovRenderParams } from '../render/coaster-pov';
import {
  povClearanceParkFromSave,
  povClearanceCanyonBorePark,
  povClearanceScenarioPark,
  povClearanceStressPark,
  type PovClearancePark,
} from '../render/coaster-pov-clearance-parks';
import { spritePages } from '../render/sprite-pages';
import { Simulation } from '../sim/core/simulation';
import { writeSnapshot } from '../worker/snapshot';

/**
 * Dev-only Coaster Cam frame-time benchmark. Rides one full circuit of the park's longest
 * tracked ride while the simulation keeps stepping (trains, guests and flat rides move), and
 * times each frame from spline lookup to a 1-pixel readback that waits for the GPU (WebGL2) or
 * for the rasteriser (Canvas2D). Run Canvas2D in a browser without a GPU (`--disable-gpu`), as
 * the fallback only runs where WebGL2 is unavailable.
 *
 * Query: `park` (`trailer-<name>`, `bramblewood`, `stress`, `canyon-bore` or a scenario id), `renderer`
 * (`webgl2` | `canvas2d`), `lighting`, `w`/`h`, `frames` per circuit, `warmup` frames, `ride`.
 * `window.__bench.run({ stills })` returns per-frame ms and PNG data URLs of the frames listed
 * in `stills`. The sim is seeded and `timeSec` is `frame / 60`, so runs are repeatable.
 */
const params = new URLSearchParams(location.search);
const parkName = params.get('park') ?? 'trailer-tropical';
const backend = params.get('renderer') === 'canvas2d' ? 'canvas2d' : 'webgl2';
const lighting = (params.get('lighting') ?? 'day') as PovLightingPreset;
const width = Number(params.get('w') ?? 1280);
const height = Number(params.get('h') ?? 720);
const frames = Number(params.get('frames') ?? 240);
const warmup = Number(params.get('warmup') ?? 20);

async function fetchBytes(url: URL): Promise<Uint8Array> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadPark(): Promise<PovClearancePark> {
  if (parkName.startsWith('trailer-')) {
    const url = new URL(`../render/fixtures/pov-clearance/${parkName}.ocsave.gz`, import.meta.url);
    return povClearanceParkFromSave(await fetchBytes(url));
  }
  if (parkName === 'bramblewood' || parkName === 'stress') {
    const url = new URL('../save/fixtures/bramblewood-hollow-v25.ocsave', import.meta.url);
    const bytes = await fetchBytes(url);
    return parkName === 'stress' ? povClearanceStressPark(bytes) : povClearanceParkFromSave(bytes);
  }
  if (parkName === 'canyon-bore') return povClearanceCanyonBorePark();
  return povClearanceScenarioPark(parkName);
}

function longest(splines: Map<number, PovTrackSpline>): PovTrackSpline {
  let best: PovTrackSpline | null = null;
  for (const s of splines.values()) if (!best || s.totalLength > best.totalLength) best = s;
  if (!best) throw new Error('park has no tracked ride');
  return best;
}

async function main(): Promise<void> {
  const canvas = document.getElementById('pov') as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  spritePages.start();

  const park = await loadPark();
  const { snapshot, world } = park;
  const map = park.map;
  const sim = new Simulation(world);
  const initial = buildAllPovTracksFromSnapshot(snapshot);
  const rideParam = params.get('ride');
  const rideId = rideParam !== null ? Number(rideParam) : longest(initial).rideId;

  let webgl: CoasterPovWebGL2Renderer | null = null;
  let fallback: CoasterPovCanvas2DFallback | null = null;
  if (backend === 'webgl2') webgl = new CoasterPovWebGL2Renderer(canvas);
  else fallback = new CoasterPovCanvas2DFallback(canvas);

  const gl = webgl ? canvas.getContext('webgl2') : null;
  const ctx2d = fallback ? canvas.getContext('2d') : null;
  const pixel = new Uint8Array(4);
  const sync = (): void => {
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    else ctx2d?.getImageData(0, 0, 1, 1);
  };

  const frameAt = (i: number, total: number): PovRenderParams => {
    const splines = webgl ? webgl.getSplines(snapshot, map) : fallback!.getSplines(snapshot);
    const spline = splines.get(rideId) ?? longest(splines);
    const arc = (i / total) * spline.totalLength;
    return {
      snapshot,
      map,
      pages: spritePages,
      frame: samplePovSpline(spline, arc, { speedKmh: 40 }),
      activeSpline: spline,
      activeLeadCarRowIndex: findRideLeadCars(snapshot, spline.rideId)[0]?.carRowIndex ?? -1,
      lighting,
      showCarOverlay: true,
      timeSec: i / 60,
    };
  };
  const draw = (p: PovRenderParams): void => {
    if (webgl) webgl.render(p);
    else fallback!.render(p);
  };

  // Load models once at the circuit start so the timed frames never include model loading.
  draw(frameAt(0, frames));
  if (webgl) await webgl.awaitModels();
  for (let i = 0; i < 3; i++) {
    draw(frameAt(0, frames));
    sync();
    await new Promise((r) => requestAnimationFrame(r));
  }
  const tick = (): void => {
    sim.step();
    writeSnapshot(world, snapshot);
  };

  Object.assign(window, {
    __bench: {
      backend,
      rideId,
      renderer: webgl ?? fallback,
      run: async (opts: { stills?: number[]; perFrameStats?: boolean } = {}) => {
        const stills = new Set(opts.stills ?? []);
        const ms: number[] = [];
        const cpu: number[] = [];
        const images: Record<number, string> = {};
        const frameStats: unknown[] = [];
        for (let i = -warmup; i < frames; i++) {
          tick();
          const f = Math.max(0, i);
          const t0 = performance.now();
          draw(frameAt(f, frames));
          const t1 = performance.now();
          sync();
          const t2 = performance.now();
          if (i >= 0) {
            ms.push(t2 - t0);
            cpu.push(t1 - t0);
            if (stills.has(i)) images[i] = canvas.toDataURL('image/png');
            if (opts.perFrameStats) {
              frameStats.push((canvas as HTMLCanvasElement & { __povStats?: unknown }).__povStats);
            }
          }
          if ((i & 7) === 0) await new Promise((r) => setTimeout(r, 0));
        }
        const stats = (canvas as HTMLCanvasElement & { __povStats?: unknown }).__povStats ?? null;
        return { ms, cpu, images, stats, frameStats };
      },
    },
    __ready: true,
  });
}

void main().catch((e: unknown) => {
  Object.assign(window, { __error: String(e instanceof Error ? e.stack : e) });
});
