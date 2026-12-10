import {
  WATER_DEEP,
  WATER_GLINT_NORMAL,
  WATER_MID,
  WATER_SHALLOW,
  WATER_VIEW_DIR,
  type WaterSkyLight,
} from './water-look';
import { cpuBackedCopy } from './cpu-canvas';

/**
 * Canvas2D water surface: one seamless overlay of lit wind ripples (sky reflection lighter,
 * camera-facing facets darker, short sun glints) baked in a few frames and drifted a whole pixel
 * at a time, plus a lacy foam pattern. The ripples are the WebGL2 surface model baked on a
 * periodic lattice, so both renderers read the same.
 */

/**
 * Ripple layer size in world screen pixels (zoom 1): four tiles across, four down. Pattern fill
 * cost grows with texture size, so this matches the lake pattern it replaced.
 */
export const WATER_RIPPLE_SIZE = [256, 128] as const;
const RIPPLE_FRAMES = 4;
const FOAM_SIZE = [136, 68] as const;

/** Flat-water reflection mix that the base fill colour already includes. */
export const WATER_FLAT_REFLECT = 0.155;

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Periodic value noise with derivatives over a `px` by `py` lattice: [n, dn/du, dn/dv]. */
function periodicNoise(
  u: number,
  v: number,
  px: number,
  py: number,
  seed: number,
  out: Float64Array,
): void {
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = u - ix;
  const fy = v - iy;
  const x0 = ((ix % px) + px) % px;
  const y0 = ((iy % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const k1 = b - a;
  const k2 = c - a;
  const k4 = a - b - c + d;
  out[0] = a + k1 * sx + k2 * sy + k4 * sx * sy;
  out[1] = 6 * fx * (1 - fx) * (k1 + k4 * sy);
  out[2] = 6 * fy * (1 - fy) * (k2 + k4 * sx);
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Bakes one ripple frame; frames share the ripples and differ only in which glints are lit. Pixel `(x, y)` maps to screen-aligned surface coordinates: `c` runs
 * along the screen horizontal (one tile = 64 px) and `a` down the screen (one tile = 32 px), the
 * same `(x - y, x + y) / sqrt(2)` axes the shader uses.
 */
function bakeRipple(frame: number): HTMLCanvasElement | null {
  const [w, h] = WATER_RIPPLE_SIZE;
  const canvas = makeCanvas(w, h);
  const g = canvas?.getContext('2d');
  if (!canvas || !g || typeof g.createImageData !== 'function') return canvas;
  const img = g.createImageData(w, h);
  const data = img.data;
  const n = new Float64Array(3);
  const phase = frame / RIPPLE_FRAMES;
  // Lattice counts across the layer; integers keep it seamless.
  const swellA = 3;
  const r1 = [7, 15] as const;
  const r2 = [17, 35] as const;
  const tilesC = w / 64 / 0.7071;
  const tilesA = h / 32 / 0.7071;
  const glintCells = [16, 52] as const;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      periodicNoise(u * 2, v * 2, 2, 2, 5, n);
      const warp = n[0]!;
      const swellPhase = 2 * Math.PI * v * swellA + warp * 3;
      let gc = 0;
      let ga = ((2 * Math.PI * swellA) / tilesA) * 0.034 * Math.cos(swellPhase);
      periodicNoise(u * r1[0], v * r1[1] + warp * 1.7, r1[0], r1[1], 11, n);
      gc += ((n[1]! * r1[0]) / tilesC) * 0.021;
      ga += ((n[2]! * r1[1]) / tilesA) * 0.021;
      periodicNoise(u * r2[0], v * r2[1], r2[0], r2[1], 13, n);
      gc += ((n[1]! * r2[0]) / tilesC) * 0.0055;
      ga += ((n[2]! * r2[1]) / tilesA) * 0.0055;
      // Back to view tile slopes, then light like the shader.
      const gx = (gc + ga) * 0.7071;
      const gy = (ga - gc) * 0.7071;
      const len = Math.hypot(gx, gy, 1);
      const nx = -gx / len;
      const ny = -gy / len;
      const nz = 1 / len;
      const ndv = Math.max(
        0,
        Math.min(1, nx * WATER_VIEW_DIR[0] + ny * WATER_VIEW_DIR[1] + nz * WATER_VIEW_DIR[2]),
      );
      const reflect = Math.min(0.55, (0.04 + 0.96 * (1 - ndv) ** 5) * 2.4);
      const facing = Math.max(
        0,
        nx * WATER_GLINT_NORMAL[0] + ny * WATER_GLINT_NORMAL[1] + nz * WATER_GLINT_NORMAL[2],
      );
      let spark = 0;
      if (facing > 0.97) {
        const gu = u * glintCells[0];
        const gv = v * glintCells[1];
        const cx = Math.floor(gu);
        const cy = Math.floor(gv);
        const seed = hash(cx % glintCells[0], cy % glintCells[1], 71);
        if (seed > 0.78) {
          const life = (seed * 7.13 + phase) % 1;
          const ox = hash(cx, cy, 72) * 0.5 + 0.25;
          const oy = hash(cx, cy, 73) * 0.5 + 0.25;
          const dx = (gu - cx - ox) * 2.6;
          const dy = (gv - cy - oy) * 2;
          const fade = Math.max(0, Math.min(1, (0.5 - Math.abs(life - 0.5)) / 0.35));
          const face = Math.max(0, Math.min(1, (facing - 0.971) / 0.015));
          spark = Math.exp(-(dx * dx + dy * dy) * 12) * fade * face * 1.4;
        }
        const peak = Math.max(0, Math.min(1, (facing - 0.986) / 0.011));
        spark += peak * peak * (3 - 2 * peak) * 0.6;
      }
      const idx = (y * w + x) * 4;
      const delta = reflect - WATER_FLAT_REFLECT;
      if (spark > 0.05) {
        data[idx] = 255;
        data[idx + 1] = 245;
        data[idx + 2] = 220;
        data[idx + 3] = Math.round(Math.min(1, spark * 0.75) * 255);
      } else if (delta >= 0) {
        data[idx] = 150;
        data[idx + 1] = 166;
        data[idx + 2] = 170;
        data[idx + 3] = Math.round(Math.min(1, delta / (0.55 - WATER_FLAT_REFLECT)) * 170);
      } else {
        data[idx] = 30;
        data[idx + 1] = 46;
        data[idx + 2] = 50;
        data[idx + 3] = Math.round(Math.min(1, -delta / WATER_FLAT_REFLECT) * 70);
      }
    }
  }
  g.putImageData(img, 0, 0);
  return cpuBackedCopy(canvas);
}

function bakeFoam(): HTMLCanvasElement | null {
  const [w, h] = FOAM_SIZE;
  const canvas = makeCanvas(w, h);
  const g = canvas?.getContext('2d');
  if (!canvas || !g || typeof g.createImageData !== 'function') return canvas;
  const img = g.createImageData(w, h);
  const a = new Float64Array(3);
  const b = new Float64Array(3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      periodicNoise((x / w) * 11, (y / h) * 12, 11, 12, 41, a);
      periodicNoise((x / w) * 24, (y / h) * 26, 24, 26, 43, b);
      const lace = a[0]! * 0.7 + b[0]! * 0.5;
      const t = Math.max(0, Math.min(1, (lace - 0.62) / 0.3));
      const idx = (y * w + x) * 4;
      img.data[idx] = 212;
      img.data[idx + 1] = 216;
      img.data[idx + 2] = 204;
      img.data[idx + 3] = Math.round(t * t * (3 - 2 * t) * 140);
    }
  g.putImageData(img, 0, 0);
  return cpuBackedCopy(canvas);
}

const rippleCanvases: (HTMLCanvasElement | null | undefined)[] = [];
let foamCanvas: HTMLCanvasElement | null | undefined;

export interface WaterCanvasLayers {
  ripple: CanvasPattern;
  /** Whole-pixel offset to translate by while filling with `ripple`. */
  rippleX: number;
  rippleY: number;
  foam: CanvasPattern | null;
  foamX: number;
  foamY: number;
}

const patternCache = new WeakMap<CanvasRenderingContext2D, Map<HTMLCanvasElement, CanvasPattern>>();

/** One pattern per source canvas and context; drift is applied by translating the context. */
function cachedPattern(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
): CanvasPattern | null {
  let byCanvas = patternCache.get(ctx);
  if (!byCanvas) patternCache.set(ctx, (byCanvas = new Map()));
  let pattern = byCanvas.get(source);
  if (!pattern) {
    pattern = ctx.createPattern(source, 'repeat') ?? undefined;
    if (pattern) byCanvas.set(source, pattern);
  }
  return pattern ?? null;
}

/**
 * Patterns for this frame, drifting with `seconds`. Returns null where the context cannot make
 * patterns (tests, workers).
 */
export function waterCanvasLayers(
  ctx: CanvasRenderingContext2D,
  seconds: number,
): WaterCanvasLayers | null {
  if (typeof ctx.createPattern !== 'function') return null;
  const frame = Math.floor(seconds * 1.6) % RIPPLE_FRAMES;
  if (rippleCanvases[frame] === undefined) rippleCanvases[frame] = bakeRipple(frame);
  const rippleCanvas = rippleCanvases[frame];
  if (!rippleCanvas) return null;
  const ripple = cachedPattern(ctx, rippleCanvas);
  if (!ripple) return null;
  if (foamCanvas === undefined) foamCanvas = bakeFoam();
  const foam = foamCanvas ? cachedPattern(ctx, foamCanvas) : null;
  const [w, h] = WATER_RIPPLE_SIZE;
  const [fw, fh] = FOAM_SIZE;
  return {
    ripple,
    rippleX: Math.round(seconds * 1.7) % w,
    rippleY: Math.round(seconds * 2.6) % h,
    foam,
    foamX: Math.round(seconds * 2.3) % fw,
    foamY: -Math.round(seconds * 1.4) % fh,
  };
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** CSS colour of the water body at `depthMix` (0 shallow .. 1 deep) with flat sky reflection. */
export function waterBodyCss(depthMix: number, light: WaterSkyLight, alpha = 1): string {
  const t = Math.max(0, Math.min(1, depthMix));
  const rgb = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const body =
      t < 0.5
        ? mix(WATER_SHALLOW[c]!, WATER_MID[c]!, t * 2)
        : mix(WATER_MID[c]!, WATER_DEEP[c]!, (t - 0.5) * 2);
    rgb[c] = Math.round(mix(body, light.sky[c]!, WATER_FLAT_REFLECT) * 255);
  }
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
}
