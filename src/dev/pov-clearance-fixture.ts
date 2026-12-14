import {
  buildAllPovTracksFromSnapshot,
  findRideLeadCars,
  samplePovSpline,
} from '../render/coaster-pov-camera';
import type { PovCameraFrame, PovTrackSpline, Vec3 } from '../render/coaster-pov-camera';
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

/**
 * Dev-only Coaster Cam view of the clearance audit parks with a fixed camera, for matched
 * before/after captures and frame timing. Query:
 * - `park`: `trailer-<name>` (trailer saves), `bramblewood`, `stress`, `canyon-bore` or a scenario id
 * - `ride`: ride id the rider sits on; `arc`: tiles along its circuit
 * - `yaw`, `pitch` (degrees): head look from the seat; or `focus=x,y,z` with `dist`, `oyaw`,
 *   `opitch` for an orbit camera around a POV-space point
 * - `renderer`: `webgl2` | `canvas2d`; `lighting`: `day` | `golden-hour`; `w`/`h` viewport
 * Sets `window.__ready` once models are loaded and frames have been drawn; `window.__view(q)`
 * re-aims with new query params and resolves with CPU ms/frame when `time=1`.
 */
const params = new URLSearchParams(location.search);
const parkName = params.get('park') ?? 'trailer-tropical';
const backend = params.get('renderer') === 'canvas2d' ? 'canvas2d' : 'webgl2';
const lighting = (params.get('lighting') ?? 'day') as PovLightingPreset;
const width = Number(params.get('w') ?? 1280);
const height = Number(params.get('h') ?? 720);

/** Fetches a save, gunzipping it unless the dev server already decoded it (`Content-Encoding`). */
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

function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function frameFor(spline: PovTrackSpline, q: URLSearchParams): PovCameraFrame {
  const arc = Number(q.get('arc') ?? spline.totalLength * 0.1);
  const yawRad = (Number(q.get('yaw') ?? 0) * Math.PI) / 180;
  const pitchRad = (Number(q.get('pitch') ?? 0) * Math.PI) / 180;
  const seat = samplePovSpline(spline, arc, { yawRad, pitchRad, speedKmh: 40 });
  const focus = q.get('focus');
  if (!focus) return seat;
  const [fx, fy, fz] = focus.split(',').map(Number) as [number, number, number];
  const dist = Number(q.get('dist') ?? 4);
  const oyaw = (Number(q.get('oyaw') ?? 30) * Math.PI) / 180;
  const opitch = (Number(q.get('opitch') ?? 15) * Math.PI) / 180;
  const eye: Vec3 = {
    x: fx + Math.cos(oyaw) * Math.cos(opitch) * dist,
    y: fy + Math.sin(opitch) * dist,
    z: fz + Math.sin(oyaw) * Math.cos(opitch) * dist,
  };
  const camForward = norm({ x: fx - eye.x, y: fy - eye.y, z: fz - eye.z });
  const camRight = norm(cross(camForward, { x: 0, y: 1, z: 0 }));
  const camUp = cross(camRight, camForward);
  return { ...seat, eye, camForward, camRight, camUp };
}

async function main(): Promise<void> {
  const canvas = document.getElementById('pov') as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  spritePages.start();

  const { snapshot, map } = await loadPark();
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  let spline = splines.get(Number(params.get('ride') ?? -1)) ?? [...splines.values()][0]!;

  const renderParams: PovRenderParams = {
    snapshot,
    map,
    pages: spritePages,
    frame: frameFor(spline, params),
    activeSpline: spline,
    activeLeadCarRowIndex: findRideLeadCars(snapshot, spline.rideId)[0]?.carRowIndex ?? -1,
    lighting,
    showCarOverlay: params.get('car') !== '0',
    timeSec: Number(params.get('t') ?? 0),
  };

  let draw: () => void;
  let renderer: CoasterPovWebGL2Renderer | null = null;
  if (backend === 'webgl2') {
    renderer = new CoasterPovWebGL2Renderer(canvas);
    const webgl = renderer;
    draw = () => webgl.render(renderParams);
    draw();
    await webgl.awaitModels();
  } else {
    const fallback = new CoasterPovCanvas2DFallback(canvas);
    draw = () => fallback.render(renderParams);
  }
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      draw();
      await new Promise((r) => requestAnimationFrame(r));
    }
  };
  await settle();
  const pixel = new Uint8Array(4);
  const finish = () => {
    const gl = canvas.getContext('webgl2');
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  const timeFrames = async (): Promise<{ cpuMs: number; fullMs: number }> => {
    const frames = 20;
    let t0 = performance.now();
    for (let i = 0; i < frames; i++) draw();
    const cpuMs = (performance.now() - t0) / frames;
    finish();
    t0 = performance.now();
    for (let i = 0; i < 8; i++) {
      draw();
      finish();
    }
    return { cpuMs, fullMs: (performance.now() - t0) / 8 };
  };
  Object.assign(window, {
    __ready: true,
    __backend: backend,
    __rides: [...splines.values()].map((s) => ({
      id: s.rideId,
      name: s.rideName,
      len: s.totalLength,
    })),
    __view: async (query: string) => {
      const q = new URLSearchParams(query);
      const next = splines.get(Number(q.get('ride') ?? spline.rideId));
      if (next) spline = next;
      renderParams.activeSpline = spline;
      renderParams.activeLeadCarRowIndex =
        findRideLeadCars(snapshot, spline.rideId)[0]?.carRowIndex ?? -1;
      renderParams.frame = frameFor(spline, q);
      renderParams.showCarOverlay = q.get('car') !== '0';
      renderParams.timeSec = Number(q.get('t') ?? 0);
      draw();
      if (renderer) await renderer.awaitModels();
      await settle();
      return q.get('time') === '1' ? timeFrames() : null;
    },
  });
}

void main();
