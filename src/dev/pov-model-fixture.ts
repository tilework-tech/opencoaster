import { Simulation } from '../sim/core/simulation';
import { OWNED } from '../sim/map/tile-map';
import type { SceneryItem } from '../sim/map/scenery';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { planDesign } from '../designs/planner';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { extractMapData } from '../worker/map-data';
import { spritePages } from '../render/sprite-pages';
import {
  buildAllPovTracksFromSnapshot,
  findRideLeadCars,
  samplePovSpline,
} from '../render/coaster-pov-camera';
import type { PovCameraFrame, Vec3 } from '../render/coaster-pov-camera';
import { CoasterPovCanvas2DFallback, CoasterPovWebGL2Renderer } from '../render/coaster-pov';
import { buildAllTracksMesh, LIT_VERTEX_STRIDE } from '../render/coaster-pov-mesh';
import type { PovLightingPreset, PovRenderParams } from '../render/coaster-pov';

/**
 * Dev-only turntable for the 3D Coaster Cam models. Builds a small flat park with one coaster
 * and a row of trees beside it, then drives the real POV renderer with an orbit camera instead of
 * the rider's eye. Query:
 * - `design`: built-in coaster design name (default `Anvil Braid`)
 * - `arc`: fraction of the circuit where the rider's train is parked (default 0.14)
 * - `target`: `train` (rider's lead car), `car:<n>` (nth trailing car of the rider's train),
 *   `track`, `support`, `column:<n>` (nth nearest support footing), `tree:<index>` or `eye` (the
 *   rider's own view, using `yaw`/`pitch` as head look)
 * - `yaw`, `pitch` (degrees) and `dist` (tiles) for the orbit camera
 * - `renderer`: `webgl2` | `canvas2d`; `lighting`: `day` | `golden-hour`; `w`/`h` viewport
 * Sets `window.__ready` once models are loaded and two frames have been drawn.
 */
const params = new URLSearchParams(location.search);
const designName = params.get('design') ?? 'Anvil Braid';
const arcFrac = Number(params.get('arc') ?? 0.14);
const backend = params.get('renderer') === 'canvas2d' ? 'canvas2d' : 'webgl2';
const lighting = (params.get('lighting') ?? 'day') as PovLightingPreset;
const width = Number(params.get('w') ?? 1280);
const height = Number(params.get('h') ?? 720);

interface ViewParams {
  target: string;
  yawDeg: number;
  pitchDeg: number;
  dist: number;
  lift: number;
  drop: number;
}

function parseView(q: URLSearchParams): ViewParams {
  return {
    target: q.get('target') ?? 'train',
    yawDeg: Number(q.get('yaw') ?? 35),
    pitchDeg: Number(q.get('pitch') ?? 18),
    dist: Number(q.get('dist') ?? 1.2),
    lift: Number(q.get('lift') ?? 0),
    drop: Number(q.get('drop') ?? 0.6),
  };
}

/** Trees planted beside the track: Conifer, Oak, Giant Sequoia (2x2) and Palm. */
const TREES: ReadonlyArray<{ item: number; dx: number; dy: number }> = [
  { item: 1, dx: 0, dy: -3 },
  { item: 0, dx: 3, dy: -3 },
  { item: 2600, dx: 6, dy: -4 },
  { item: 11, dx: 10, dy: -3 },
];

function buildPark() {
  const sim = new Simulation({ seed: 73, width: 64, height: 64 });
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const { world } = sim;
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 10_000_000;
  const design = BUILTIN_DESIGNS.find((d) => d.name === designName)!;
  world.research.unlocked.add(design.rideType);
  run({ type: 'createRide', rideType: design.rideType, x: 24, y: 28, dir: 0 });
  const rideId = world.rides.slotToId[0]!;
  for (const cmd of planDesign(design, rideId, { x: 24, y: 28, level: 4, dir: 0 }).commands) {
    run(cmd);
  }
  run({ type: 'setRideTrains', rideId, trains: 1, cars: 4 });
  for (const t of TREES) {
    run({
      type: 'placeScenery',
      x: 24 + t.dx,
      y: 28 + t.dy,
      item: t.item as SceneryItem,
      rotation: 0,
    });
  }
  for (let t = 0; t < 120; t++) sim.step();
  const map = extractMapData(world.map);
  const snapshot = createSnapshot({
    guests: 16,
    staff: 4,
    vehicles: 48,
    litter: 8,
    mapTiles: map.width * map.height,
  });
  writeSnapshot(world, snapshot);
  return { map, snapshot, rideId };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

async function main(): Promise<void> {
  const canvas = document.getElementById('pov') as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  spritePages.start();

  const { map, snapshot, rideId } = buildPark();
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  const spline = splines.get(rideId)!;
  const arc = spline.totalLength * arcFrac;
  const leads = findRideLeadCars(snapshot, rideId);

  // Support footings (concrete, material 10) found in the plain track mesh, nearest first
  const columnBases: Vec3[] = (() => {
    const mesh = buildAllTracksMesh(splines, map);
    const cells = new Map<string, { x: number; y: number; z: number; n: number }>();
    for (let i = 0; i < mesh.vertexCount; i++) {
      const o = i * LIT_VERTEX_STRIDE;
      if (Math.round(mesh.vertices[o + 9]!) !== 10) continue;
      const y = mesh.vertices[o + 1]!;
      if (y > 1.3) continue;
      const x = mesh.vertices[o]!;
      const z = mesh.vertices[o + 2]!;
      const key = `${Math.round(x * 3)},${Math.round(z * 3)}`;
      const c = cells.get(key) ?? { x: 0, y: 0, z: 0, n: 0 };
      c.x += x;
      c.z += z;
      c.n++;
      cells.set(key, c);
    }
    const p0 = samplePovSpline(spline, arc).position;
    return [...cells.values()]
      .map((c) => ({ x: c.x / c.n, y: 1.0, z: c.z / c.n }))
      .sort((a, b) => Math.hypot(a.x - p0.x, a.z - p0.z) - Math.hypot(b.x - p0.x, b.z - p0.z));
  })();

  const frameFor = (view: ViewParams): PovCameraFrame => {
    const { target, dist, lift } = view;
    const headYaw = (view.yawDeg * Math.PI) / 180;
    const headPitch = (view.pitchDeg * Math.PI) / 180;
    const carFrame = samplePovSpline(
      spline,
      arc,
      target === 'eye' ? { yawRad: headYaw, pitchRad: headPitch, speedKmh: 30 } : { speedKmh: 30 },
    );
    // Orbit target in POV space
    let focus: Vec3 = carFrame.position;
    if (target.startsWith('car:')) {
      const k = Number(target.slice(4));
      const behind = 0.62 + (k - 1) * 0.48;
      focus = samplePovSpline(spline, arc - behind).position;
    } else if (target === 'track') {
      focus = samplePovSpline(spline, arc + 1.6).position;
    } else if (target === 'support') {
      const p = samplePovSpline(spline, arc + 1.6).position;
      focus = { x: p.x, y: p.y - view.drop, z: p.z };
    } else if (target.startsWith('column:')) {
      focus = columnBases[Number(target.slice(7))] ?? focus;
    } else if (target.startsWith('tree:')) {
      const t = TREES[Number(target.slice(5))]!;
      // Tile (x, y) maps to POV (x, z); 2x2 trees are centred on the tile corner
      const span = t.item === 2600 ? 1 : 0.5;
      focus = { x: 24 + t.dx + span, y: 4 * 0.25, z: 28 + t.dy + span };
    }
    focus = { x: focus.x, y: focus.y + lift, z: focus.z };
    if (target === 'eye') return carFrame;
    const cp = Math.cos(headPitch);
    const eye: Vec3 = {
      x: focus.x + Math.cos(headYaw) * cp * dist,
      y: focus.y + Math.sin(headPitch) * dist,
      z: focus.z + Math.sin(headYaw) * cp * dist,
    };
    const camForward = norm(sub(focus, eye));
    const camRight = norm(cross(camForward, { x: 0, y: 1, z: 0 }));
    const camUp = cross(camRight, camForward);
    // Keep the train parked where the rider's frame put it; only the camera moves
    return { ...carFrame, eye, camForward, camRight, camUp };
  };

  const renderParams: PovRenderParams = {
    snapshot,
    map,
    pages: spritePages,
    frame: frameFor(parseView(params)),
    activeSpline: spline,
    activeLeadCarRowIndex: leads[0]?.carRowIndex ?? -1,
    lighting,
    showCarOverlay: true,
    timeSec: 0,
  };

  let draw: () => void;
  let backendName: string = backend;
  let renderer: CoasterPovWebGL2Renderer | null = null;
  if (backend === 'webgl2') {
    renderer = new CoasterPovWebGL2Renderer(canvas);
    const webgl = renderer;
    draw = () => webgl.render(renderParams);
    // First frame requests the detailed train models; wait for them and the world models
    draw();
    await webgl.awaitModels();
  } else {
    const fallback = new CoasterPovCanvas2DFallback(canvas);
    draw = () => fallback.render(renderParams);
    backendName = 'canvas2d';
  }
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      draw();
      await new Promise((r) => requestAnimationFrame(r));
    }
  };
  await settle();
  // CPU cost of building and submitting a frame, and full frame time including rasterisation
  // (a 1-pixel readback after each frame forces completion; under SwiftShader that is CPU work)
  const pixel = new Uint8Array(4);
  const finish = () => {
    const gl = canvas.getContext('webgl2');
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  const timeFrames = async (): Promise<number> => {
    const frames = 20;
    let t0 = performance.now();
    for (let i = 0; i < frames; i++) draw();
    const cpu = (performance.now() - t0) / frames;
    finish();
    t0 = performance.now();
    for (let i = 0; i < 8; i++) {
      draw();
      finish();
    }
    (window as unknown as { __fullFrameMs: number }).__fullFrameMs = (performance.now() - t0) / 8;
    return cpu;
  };
  Object.assign(window, {
    __ready: true,
    __backend: backendName,
    __msPerFrame: 0,
    /** Re-aims the camera (query-string view params) and redraws; resolves with CPU ms/frame. */
    __view: async (query: string): Promise<number> => {
      renderParams.frame = frameFor(parseView(new URLSearchParams(query)));
      draw();
      if (backend === 'webgl2') await (renderer as CoasterPovWebGL2Renderer | null)?.awaitModels();
      await settle();
      return new URLSearchParams(query).get('time') === '1' ? timeFrames() : 0;
    },
  });
}

void main();
