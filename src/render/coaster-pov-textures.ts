/**
 * Procedural high-resolution mipmapped WebGL2 textures for OpenCoaster 3D Coaster Cam POV:
 * 1. 1024×1024 RGBA8 botanical foliage sprite-card atlas (4×2 grid of 256×256 crisp alpha-cutout
 *    leaf/needle/blossom/frond clusters) with 6-pass RGB edge dilation (zero dark alpha halos!)
 *    and coverage-preserving custom mipmap pyramid (canopies stay lush & full at every distance!).
 * 2. 512×512×4 seamless tileable TEXTURE_2D_ARRAY for crisp world materials:
 *    - Layer 0: Fine meadow grass blades & clover micro-texture (zero blotchy horizontal waves!)
 *    - Layer 1: Furrowed organic tree bark ridges & crevices
 *    - Layer 2: Weathered timber planks & wood grain / roof shingles
 *    - Layer 3: Running-bond park bricks / dressed cobblestone masonry & mortar seams
 *
 * Pure typed-array procedural synthesis: zero external assets, zero DOM/Canvas2D dependency,
 * generated once on WebGL2 renderer init and cleanly disposed on exit.
 */

export const FOLIAGE_ATLAS_COLS = 4;
export const FOLIAGE_ATLAS_ROWS = 2;
export const FOLIAGE_CELL_SIZE = 256;
export const FOLIAGE_ATLAS_W = FOLIAGE_ATLAS_COLS * FOLIAGE_CELL_SIZE; // 1024
export const FOLIAGE_ATLAS_H = FOLIAGE_ATLAS_ROWS * FOLIAGE_CELL_SIZE; // 512

export const enum FoliageCardKind {
  Oak = 0,
  Maple = 1,
  Pine = 2,
  Birch = 3,
  Blossom = 4,
  Palm = 5,
  Shrub = 6,
  Flowers = 7,
}

export const MAT_TEX_SIZE = 512;
export const MAT_TEX_LAYERS = 4;

export const enum PovMaterialTexLayer {
  Grass = 0,
  Bark = 1,
  Wood = 2,
  Masonry = 3,
}

export interface FoliageAtlasPyramid {
  width: number;
  height: number;
  levels: Array<{ width: number; height: number; data: Uint8Array }>;
}

/** Deterministic fast PRNG (Mulberry32) so procedural textures are 100% reproducible. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp255(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Periodic 2D value noise (tiles seamlessly with period `period`). */
function periodicNoise2(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const hash = (ix: number, iy: number): number => {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    let h =
      (Math.imul(wx, 374761393) ^ Math.imul(wy, 668265263) ^ Math.imul(seed, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function periodicFbm(
  x: number,
  y: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.52;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2(x * freq, y * freq, basePeriod * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** UV rectangle `[u0, v0, u1, v1]` for a botanical foliage card inside the 1024×512 atlas. */
export function foliageCardUvRect(
  kind: FoliageCardKind,
): readonly [number, number, number, number] {
  const col = kind % FOLIAGE_ATLAS_COLS;
  const row = Math.floor(kind / FOLIAGE_ATLAS_COLS);
  const padU = 2 / FOLIAGE_ATLAS_W;
  const padV = 2 / FOLIAGE_ATLAS_H;
  const u0 = col / FOLIAGE_ATLAS_COLS + padU;
  const v0 = row / FOLIAGE_ATLAS_ROWS + padV;
  const u1 = (col + 1) / FOLIAGE_ATLAS_COLS - padU;
  const v1 = (row + 1) / FOLIAGE_ATLAS_ROWS - padV;
  return [u0, v0, u1, v1];
}

// ============================================================================
// BOTANICAL FOLIAGE ATLAS CANVAS HELPER (256x256 cell painter)
// ============================================================================

class CellPainter {
  readonly data = new Uint8Array(FOLIAGE_CELL_SIZE * FOLIAGE_CELL_SIZE * 4);
  readonly s = FOLIAGE_CELL_SIZE;

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 3 || iy < 3 || ix >= this.s - 3 || iy >= this.s - 3 || a <= 0.002) return;
    const o = (iy * this.s + ix) * 4;
    const srcA = clamp01(a);
    const dstA = this.data[o + 3]! / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 1e-4) return;
    const dstR = this.data[o]! / 255;
    const dstG = this.data[o + 1]! / 255;
    const dstB = this.data[o + 2]! / 255;
    const outR = (r * srcA + dstR * dstA * (1 - srcA)) / outA;
    const outG = (g * srcA + dstG * dstA * (1 - srcA)) / outA;
    const outB = (b * srcA + dstB * dstA * (1 - srcA)) / outA;
    this.data[o] = clamp255(outR * 255);
    this.data[o + 1] = clamp255(outG * 255);
    this.data[o + 2] = clamp255(outB * 255);
    this.data[o + 3] = clamp255(outA * 255);
  }

  /** Draws a tapered woody twig or needle line segment with soft anti-aliased edges. */
  drawTwig(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r0: number,
    r1: number,
    col0: readonly [number, number, number],
    col1: readonly [number, number, number],
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const maxR = Math.max(r0, r1) + 1.5;
    const minX = Math.max(3, Math.floor(Math.min(x0, x1) - maxR));
    const maxX = Math.min(this.s - 4, Math.ceil(Math.max(x0, x1) + maxR));
    const minY = Math.max(3, Math.floor(Math.min(y0, y1) - maxR));
    const maxY = Math.min(this.s - 4, Math.ceil(Math.max(y0, y1) + maxR));
    const invLenSq = 1 / (len * len);

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const vx = px - x0;
        const vy = py - y0;
        const t = clamp01((vx * dx + vy * dy) * invLenSq);
        const cx = x0 + dx * t;
        const cy = y0 + dy * t;
        const dist = Math.hypot(px - cx, py - cy);
        const rad = r0 + (r1 - r0) * t;
        if (dist > rad + 0.9) continue;
        const alpha = clamp01((rad + 0.9 - dist) / 1.15);
        // Subtle cylindrical shading across stem cross-section
        const sideShade = 0.88 + 0.16 * (1 - dist / Math.max(0.5, rad));
        const cr = (col0[0] + (col1[0] - col0[0]) * t) * sideShade;
        const cg = (col0[1] + (col1[1] - col0[1]) * t) * sideShade;
        const cb = (col0[2] + (col1[2] - col0[2]) * t) * sideShade;
        this.blendPixel(px, py, cr, cg, cb, alpha);
      }
    }
  }

  /**
   * Stamps a crisp botanical leaf with authentic species silhouette (lobed oak, palmate maple,
   * serrated birch, rounded shrub, or slender lance leaflet), central midrib vein, lateral veins,
   * and organic lighting gradient.
   */
  drawLeaf(opts: {
    cx: number;
    cy: number;
    angle: number;
    len: number;
    width: number;
    shape: 'oak' | 'maple' | 'birch' | 'shrub' | 'lance';
    baseCol: readonly [number, number, number];
    tipCol: readonly [number, number, number];
    veinCol: readonly [number, number, number];
  }): void {
    const { cx, cy, angle, len, width, shape, baseCol, tipCol, veinCol } = opts;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const bound = Math.max(len, width) * 0.65 + 4;
    const minX = Math.max(3, Math.floor(cx - bound));
    const maxX = Math.min(this.s - 4, Math.ceil(cx + bound));
    const minY = Math.max(3, Math.floor(cy - bound));
    const maxY = Math.min(this.s - 4, Math.ceil(cy + bound));

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const rx = px - cx;
        const ry = py - cy;
        // Local leaf coords: u along leaf length [-0.5..+0.5], v across leaf width
        const u = (rx * ca + ry * sa) / len;
        const v = (-rx * sa + ry * ca) / width;
        const u01 = u + 0.5; // 0 = stem base, 1 = leaf tip
        if (u01 < -0.04 || u01 > 1.04) continue;

        let halfW: number;
        if (shape === 'oak') {
          // Deeply scalloped 5-lobe oak silhouette
          const env = Math.sin(clamp01(u01) * Math.PI);
          const taper = 0.62 + 0.48 * Math.sin(clamp01(u01) * Math.PI * 0.85);
          const lobes = 0.72 + 0.28 * Math.cos(u01 * Math.PI * 6.5 - 0.6);
          halfW = 0.54 * env * taper * lobes;
        } else if (shape === 'maple') {
          // Sharp 5-pointed palmate maple silhouette
          const lx = rx * ca + ry * sa;
          const ly = -rx * sa + ry * ca;
          const rad = Math.hypot(lx, ly) / (len * 0.52);
          const theta = Math.atan2(ly, lx);
          const star =
            0.52 +
            0.48 * Math.pow(Math.max(0, Math.cos(theta * 2.5)), 1.35) +
            0.12 * Math.cos(theta * 5.0);
          // Slight stem notch at back (theta ~ PI)
          const stemNotch = Math.abs(theta) > 2.4 ? 0.55 : 1.0;
          const edgeDist = star * stemNotch - rad;
          if (edgeDist < -0.08) continue;
          const alpha = clamp01((edgeDist + 0.08) / 0.14);
          const midrib = Math.exp(-Math.abs(Math.sin(theta * 2.5)) * 12.0) * (1 - rad * 0.7);
          const grad = clamp01(rad * 0.85);
          let cr = baseCol[0] * (1 - grad) + tipCol[0] * grad;
          let cg = baseCol[1] * (1 - grad) + tipCol[1] * grad;
          let cb = baseCol[2] * (1 - grad) + tipCol[2] * grad;
          cr = cr * (1 - midrib * 0.35) + veinCol[0] * midrib * 0.35;
          cg = cg * (1 - midrib * 0.35) + veinCol[1] * midrib * 0.35;
          cb = cb * (1 - midrib * 0.35) + veinCol[2] * midrib * 0.35;
          this.blendPixel(px, py, cr, cg, cb, alpha);
          continue;
        } else if (shape === 'birch') {
          // Delicate pointed ovate birch leaf with fine serrated margin
          const env = Math.pow(Math.sin(clamp01(u01) * Math.PI), 0.82) * (1.18 - u01 * 0.45);
          const teeth = 1 + 0.09 * Math.sin(u01 * Math.PI * 14);
          halfW = 0.5 * env * teeth;
        } else if (shape === 'lance') {
          // Long slender arched palm leaflet
          const env = Math.sin(clamp01(u01) * Math.PI);
          halfW = 0.48 * Math.pow(env, 0.72) * (1.15 - u01 * 0.35);
        } else {
          // Dense rounded-pointed garden shrub / boxwood leaf
          const env = Math.sin(clamp01(u01) * Math.PI);
          const tooth = 1 + 0.04 * Math.sin(u01 * Math.PI * 10);
          halfW = 0.52 * Math.pow(env, 0.78) * tooth;
        }

        const absV = Math.abs(v);
        const edgeMargin = halfW - absV;
        const aaWidth = Math.max(0.06, 1.35 / Math.max(4, width));
        if (edgeMargin < -aaWidth) continue;
        const alpha = clamp01((edgeMargin + aaWidth) / (aaWidth * 2));

        // Central midrib + chevron lateral veins + subtle curved leaf blade dome shading
        const midrib = Math.exp(-absV * 18.0) * (1 - u01 * 0.35);
        const latVein =
          Math.pow(Math.max(0, Math.sin((u01 * 5.5 - absV * 2.4) * Math.PI)), 10.0) * 0.25;
        const bladeFold = v > 0 ? 1.05 : 0.93;
        const grad = clamp01(u01 * 0.82 + (1 - absV / Math.max(0.1, halfW)) * 0.18);

        let cr = (baseCol[0] * (1 - grad) + tipCol[0] * grad) * bladeFold;
        let cg = (baseCol[1] * (1 - grad) + tipCol[1] * grad) * bladeFold;
        let cb = (baseCol[2] * (1 - grad) + tipCol[2] * grad) * bladeFold;
        const veinMix = clamp01(midrib * 0.38 + latVein);
        cr = cr * (1 - veinMix) + veinCol[0] * veinMix;
        cg = cg * (1 - veinMix) + veinCol[1] * veinMix;
        cb = cb * (1 - veinMix) + veinCol[2] * veinMix;

        this.blendPixel(px, py, cr, cg, cb, alpha);
      }
    }
  }

  /** Stamps a crisp 5-petal blossom with sunlit outer petals, soft heart & golden stamen dot. */
  drawBlossom(
    cx: number,
    cy: number,
    radius: number,
    rot: number,
    outerCol: readonly [number, number, number],
    innerCol: readonly [number, number, number],
    centerCol: readonly [number, number, number],
  ): void {
    const bound = Math.ceil(radius + 2);
    const minX = Math.max(3, Math.floor(cx - bound));
    const maxX = Math.min(this.s - 4, Math.ceil(cx + bound));
    const minY = Math.max(3, Math.floor(cy - bound));
    const maxY = Math.min(this.s - 4, Math.ceil(cy + bound));

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const dx = px - cx;
        const dy = py - cy;
        const d = Math.hypot(dx, dy);
        if (d > radius + 1.5) continue;
        const a = Math.atan2(dy, dx) + rot;
        const petalR = radius * (0.62 + 0.38 * Math.pow(Math.abs(Math.cos(a * 2.5)), 0.72));
        const edge = petalR - d;
        if (edge < -1.1) continue;
        const alpha = clamp01((edge + 1.1) / 2.0);
        const rNorm = clamp01(d / Math.max(1, petalR));
        let cr = innerCol[0] + (outerCol[0] - innerCol[0]) * rNorm;
        let cg = innerCol[1] + (outerCol[1] - innerCol[1]) * rNorm;
        let cb = innerCol[2] + (outerCol[2] - innerCol[2]) * rNorm;
        // Golden stamen center
        if (d < radius * 0.28) {
          const st = clamp01(1 - d / (radius * 0.28));
          cr = cr * (1 - st) + centerCol[0] * st;
          cg = cg * (1 - st) + centerCol[1] * st;
          cb = cb * (1 - st) + centerCol[2] * st;
        }
        this.blendPixel(px, py, cr, cg, cb, alpha);
      }
    }
  }
}

function paintOakCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0x0a41001);
  const barkDark: [number, number, number] = [0.24, 0.16, 0.09];
  const barkTip: [number, number, number] = [0.34, 0.24, 0.13];

  // Broad spreading oak twig bouquet (wider organic crown rosette — zero spiky top!)
  const shoots: Array<[number, number, number, number]> = [
    [128, 214, 128, 96],
    [128, 174, 48, 146],
    [128, 174, 208, 146],
    [128, 144, 52, 82],
    [128, 144, 204, 82],
    [128, 118, 86, 54],
    [128, 118, 170, 54],
  ];
  for (const [x0, y0, x1, y1] of shoots) {
    p.drawTwig(x0, y0, x1, y1, 3.6, 1.4, barkDark, barkTip);
  }

  // 64 lush broad deeply-lobed oak leaves filling a full rounded circular bouquet
  for (let layer = 0; layer < 2; layer++) {
    const count = layer === 0 ? 30 : 34;
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2 + rng() * 0.45;
      const rad = (layer === 0 ? 18 + rng() * 68 : 26 + rng() * 76) * (0.92 + rng() * 0.12);
      const sx = 128 + Math.cos(a0) * rad * 1.06;
      const sy = 132 + Math.sin(a0) * rad * 0.88;
      const ang = Math.atan2(sy - 144, sx - 128) + (rng() - 0.5) * 1.1;
      const len = 32 + rng() * 18;
      const width = 24 + rng() * 14;
      const shade = (layer === 0 ? 0.64 : 0.9) + rng() * 0.2;
      const warm = (rng() - 0.4) * 0.12;
      p.drawLeaf({
        cx: sx,
        cy: sy,
        angle: ang,
        len,
        width,
        shape: 'oak',
        baseCol: [shade * (0.76 + warm), shade * 0.86, shade * 0.64],
        tipCol: [shade * (1.04 + warm), shade * 1.08, shade * 0.78],
        veinCol: [shade * 0.96, shade * 1.0, shade * 0.72],
      });
    }
  }
  return p.data;
}

function paintMapleCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0x1a91e02);
  const barkDark: [number, number, number] = [0.28, 0.17, 0.11];
  const barkTip: [number, number, number] = [0.38, 0.24, 0.16];
  const shoots: Array<[number, number, number, number]> = [
    [128, 214, 128, 92],
    [128, 174, 46, 144],
    [128, 174, 210, 144],
    [128, 142, 54, 78],
    [128, 142, 202, 78],
    [128, 114, 88, 52],
    [128, 114, 168, 52],
  ];
  for (const [x0, y0, x1, y1] of shoots) {
    p.drawTwig(x0, y0, x1, y1, 3.0, 1.2, barkDark, barkTip);
  }
  // 58 broad overlapping palmate maple leaves arranged in a full, billowing rounded rosette!
  for (let layer = 0; layer < 2; layer++) {
    const count = layer === 0 ? 26 : 32;
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2 + rng() * 0.45;
      const rad = layer === 0 ? 16 + rng() * 68 : 24 + rng() * 76;
      const sx = 128 + Math.cos(a0) * rad * 1.08;
      const sy = 132 + Math.sin(a0) * rad * 0.88;
      const ang = Math.atan2(sy - 144, sx - 128) + (rng() - 0.5) * 1.3;
      const len = 34 + rng() * 18;
      const shade = (layer === 0 ? 0.68 : 0.94) + rng() * 0.18;
      // Neutral warm bright base so vertex tint drives rich crimson/amber/gold autumn foliage
      p.drawLeaf({
        cx: sx,
        cy: sy,
        angle: ang,
        len,
        width: len * 1.06,
        shape: 'maple',
        baseCol: [shade * 0.84, shade * 0.74, shade * 0.68],
        tipCol: [shade * 1.08, shade * 1.02, shade * 0.86],
        veinCol: [shade * 0.98, shade * 0.9, shade * 0.74],
      });
    }
  }
  return p.data;
}

function paintPineCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0x91ae003);
  const barkDark: [number, number, number] = [0.22, 0.15, 0.09];
  const barkTip: [number, number, number] = [0.34, 0.24, 0.15];

  // Radiating spruce/pine bough fan from bottom-center (128, 232) outward
  const branches: Array<[number, number, number, number]> = [
    [128, 236, 128, 28],
    [128, 212, 42, 148],
    [128, 212, 214, 148],
    [128, 178, 34, 96],
    [128, 178, 222, 96],
    [128, 136, 54, 48],
    [128, 136, 202, 48],
    [128, 92, 84, 30],
    [128, 92, 172, 30],
  ];

  // Draw dense radiating needle tufts along every pine shoot
  for (let pass = 0; pass < 2; pass++) {
    for (const [x0, y0, x1, y1] of branches) {
      const bAng = Math.atan2(y1 - y0, x1 - x0);
      const bLen = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(12, Math.floor(bLen / 5.5));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const bx = x0 + (x1 - x0) * t;
        const by = y0 + (y1 - y0) * t;
        for (const side of [-1, 1] as const) {
          const spread = (0.42 + rng() * 0.48) * side;
          const nAng = bAng + spread;
          const nLen = (15 + rng() * 14) * (1.05 - t * 0.32);
          const nx = bx + Math.cos(nAng) * nLen;
          const ny = by + Math.sin(nAng) * nLen;
          const shade = (pass === 0 ? 0.62 : 0.88) + t * 0.18 + rng() * 0.14;
          const c0: [number, number, number] = [shade * 0.56, shade * 0.72, shade * 0.54];
          const c1: [number, number, number] = [shade * 0.92, shade * 1.04, shade * 0.74];
          p.drawTwig(bx, by, nx, ny, 2.0, 0.7, c0, c1);
        }
      }
      if (pass === 0) {
        p.drawTwig(x0, y0, x1, y1, 3.6, 1.1, barkDark, barkTip);
      }
    }
  }
  return p.data;
}

function paintBirchCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0xb1ac404);
  const twigA: [number, number, number] = [0.36, 0.28, 0.21];
  const twigB: [number, number, number] = [0.46, 0.37, 0.28];
  const shoots: Array<[number, number, number, number]> = [
    [128, 228, 128, 42],
    [128, 190, 56, 118],
    [128, 184, 200, 114],
    [128, 146, 62, 58],
    [128, 142, 194, 58],
    [128, 108, 86, 36],
    [128, 104, 170, 36],
  ];
  for (const [x0, y0, x1, y1] of shoots) {
    p.drawTwig(x0, y0, x1, y1, 2.2, 0.85, twigA, twigB);
  }
  // 72 airy delicate birch leaves arranged in a fuller rounded sunlit canopy cluster
  for (let layer = 0; layer < 2; layer++) {
    const count = layer === 0 ? 32 : 40;
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2 + rng() * 0.5;
      const rad = layer === 0 ? 16 + rng() * 68 : 24 + rng() * 76;
      const sx = 128 + Math.cos(a0) * rad * 1.06;
      const sy = 132 + Math.sin(a0) * rad * 0.9;
      const ang = Math.atan2(sy - 140, sx - 128) + (rng() - 0.5) * 1.5;
      const len = 22 + rng() * 14;
      const width = 16 + rng() * 10;
      const shade = (layer === 0 ? 0.7 : 0.96) + rng() * 0.16;
      p.drawLeaf({
        cx: sx,
        cy: sy,
        angle: ang,
        len,
        width,
        shape: 'birch',
        baseCol: [shade * 0.78, shade * 0.88, shade * 0.62],
        tipCol: [shade * 1.04, shade * 1.08, shade * 0.76],
        veinCol: [shade * 0.96, shade * 1.0, shade * 0.72],
      });
    }
  }
  return p.data;
}

function paintBlossomCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0xc4e2205);
  const barkA: [number, number, number] = [0.26, 0.17, 0.16];
  const barkB: [number, number, number] = [0.36, 0.24, 0.22];
  const shoots: Array<[number, number, number, number]> = [
    [128, 232, 128, 48],
    [128, 186, 56, 122],
    [128, 182, 200, 120],
    [128, 144, 68, 60],
    [128, 140, 188, 62],
  ];
  for (const [x0, y0, x1, y1] of shoots) {
    p.drawTwig(x0, y0, x1, y1, 3.0, 1.1, barkA, barkB);
  }
  // Subtle tender spring leaves behind blossoms
  for (let i = 0; i < 16; i++) {
    const sh = shoots[i % shoots.length]!;
    const t = 0.25 + rng() * 0.72;
    const sx = sh[0] + (sh[2] - sh[0]) * t + (rng() - 0.5) * 40;
    const sy = sh[1] + (sh[3] - sh[1]) * t + (rng() - 0.5) * 34;
    p.drawLeaf({
      cx: sx,
      cy: sy,
      angle: rng() * Math.PI * 2,
      len: 20 + rng() * 10,
      width: 12 + rng() * 6,
      shape: 'birch',
      baseCol: [0.58, 0.74, 0.42],
      tipCol: [0.76, 0.88, 0.54],
      veinCol: [0.7, 0.82, 0.5],
    });
  }
  // 40 lush 5-petal cherry blossoms
  for (let i = 0; i < 40; i++) {
    const sh = shoots[i % shoots.length]!;
    const t = 0.18 + rng() * 0.88;
    const sx = sh[0] + (sh[2] - sh[0]) * t + (rng() - 0.5) * 48;
    const sy = sh[1] + (sh[3] - sh[1]) * t + (rng() - 0.5) * 44;
    const rad = 12 + rng() * 9;
    const lift = 0.88 + rng() * 0.14;
    p.drawBlossom(
      sx,
      sy,
      rad,
      rng() * Math.PI * 2,
      [clamp01(1.0 * lift), clamp01(0.92 * lift), clamp01(0.96 * lift)],
      [clamp01(0.92 * lift), clamp01(0.68 * lift), clamp01(0.78 * lift)],
      [0.98, 0.84, 0.42],
    );
  }
  return p.data;
}

function paintPalmCell(): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(0x9a1a006);
  // Central palm frond rachis running vertically from bottom (128, 246) to tip (128, 12)
  p.drawTwig(128, 246, 128, 14, 4.4, 1.1, [0.46, 0.54, 0.24], [0.64, 0.74, 0.32]);

  const pairs = 24;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1); // 0 = base, 1 = tip
    const y = 234 - t * 214;
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.92 + 0.18);
    const leafLen = 28 + env * 74;
    const leafW = 7.5 + env * 5.0;
    for (const side of [-1, 1] as const) {
      // Angle sweeps from ~65 deg at base to ~20 deg near tip
      const sweep = (0.34 + (1 - t) * 0.72 + (rng() - 0.5) * 0.08) * side;
      const ang = -Math.PI * 0.5 + sweep;
      const cx = 128 + Math.cos(ang) * (leafLen * 0.48);
      const cy = y + Math.sin(ang) * (leafLen * 0.48);
      const shade = 0.78 + t * 0.22 + (rng() - 0.5) * 0.12;
      p.drawLeaf({
        cx,
        cy,
        angle: ang,
        len: leafLen,
        width: leafW,
        shape: 'lance',
        baseCol: [shade * 0.66, shade * 0.82, shade * 0.44],
        tipCol: [shade * 0.96, shade * 1.06, shade * 0.56],
        veinCol: [shade * 0.88, shade * 0.98, shade * 0.54],
      });
    }
  }
  return p.data;
}

function paintShrubCell(withFlowers: boolean): Uint8Array {
  const p = new CellPainter();
  const rng = makeRng(withFlowers ? 0xf10ae08 : 0x54ab007);
  // Subtle central woody twigs
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    p.drawTwig(
      128,
      142,
      128 + Math.cos(a) * 62,
      138 + Math.sin(a) * 58,
      2.6,
      1.0,
      [0.24, 0.18, 0.11],
      [0.32, 0.25, 0.15],
    );
  }
  // 64 dense radiating shrub leaves forming a lush leafy dome silhouette
  for (let layer = 0; layer < 2; layer++) {
    const count = layer === 0 ? 30 : 38;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * (layer === 0 ? 64 : 84);
      const cx = 128 + Math.cos(a) * r;
      const cy = 132 + Math.sin(a) * r * 0.92;
      const shade = (layer === 0 ? 0.62 : 0.88) + (1 - cy / 256) * 0.18 + rng() * 0.14;
      p.drawLeaf({
        cx,
        cy,
        angle: a + (rng() - 0.5) * 0.7,
        len: 20 + rng() * 14,
        width: 13 + rng() * 9,
        shape: 'shrub',
        baseCol: [shade * 0.72, shade * 0.82, shade * 0.62],
        tipCol: [shade * 0.98, shade * 1.06, shade * 0.76],
        veinCol: [shade * 0.9, shade * 0.98, shade * 0.7],
      });
    }
  }

  if (withFlowers) {
    const flowerPalettes: ReadonlyArray<
      readonly [readonly [number, number, number], readonly [number, number, number]]
    > = [
      [
        [1.0, 0.42, 0.36],
        [0.86, 0.2, 0.2],
      ],
      [
        [1.0, 0.88, 0.32],
        [0.92, 0.64, 0.14],
      ],
      [
        [0.82, 0.56, 1.0],
        [0.54, 0.3, 0.86],
      ],
      [
        [1.0, 0.96, 0.92],
        [0.92, 0.82, 0.86],
      ],
    ];
    for (let i = 0; i < 20; i++) {
      const a = rng() * Math.PI * 2;
      const r = 10 + Math.sqrt(rng()) * 74;
      const cx = 128 + Math.cos(a) * r;
      const cy = 126 + Math.sin(a) * r * 0.88;
      const pal = flowerPalettes[i % flowerPalettes.length]!;
      p.drawBlossom(
        cx,
        cy,
        8.5 + rng() * 5.5,
        rng() * Math.PI * 2,
        pal[0],
        pal[1],
        [1.0, 0.88, 0.3],
      );
    }
  }

  return p.data;
}

/**
 * 6-pass morphological RGB dilation from opaque leaf pixels into transparent `a === 0` neighbors
 * so bilinear WebGL2 sampling NEVER blends dark black halos around alpha-cutout leaf silhouettes!
 */
function dilateTransparentRgb(rgba: Uint8Array, w: number, h: number, passes = 6): void {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    mask[i] = rgba[i * 4 + 3]! > 16 ? 1 : 0;
  }
  const nextRgb = new Uint8Array(w * h * 3);
  const nextMask = new Uint8Array(w * h);

  for (let pass = 0; pass < passes; pass++) {
    nextMask.set(mask);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const o4 = idx * 4;
        const o3 = idx * 3;
        if (mask[idx]) {
          nextRgb[o3] = rgba[o4]!;
          nextRgb[o3 + 1] = rgba[o4 + 1]!;
          nextRgb[o3 + 2] = rgba[o4 + 2]!;
          continue;
        }
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const ni = ny * w + nx;
            if (!mask[ni]) continue;
            const no = ni * 4;
            sr += rgba[no]!;
            sg += rgba[no + 1]!;
            sb += rgba[no + 2]!;
            cnt++;
          }
        }
        if (cnt > 0) {
          nextRgb[o3] = Math.round(sr / cnt);
          nextRgb[o3 + 1] = Math.round(sg / cnt);
          nextRgb[o3 + 2] = Math.round(sb / cnt);
          nextMask[idx] = 1;
        } else {
          nextRgb[o3] = rgba[o4]!;
          nextRgb[o3 + 1] = rgba[o4 + 1]!;
          nextRgb[o3 + 2] = rgba[o4 + 2]!;
        }
      }
    }
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] && nextMask[i]) {
        rgba[i * 4] = nextRgb[i * 3]!;
        rgba[i * 4 + 1] = nextRgb[i * 3 + 1]!;
        rgba[i * 4 + 2] = nextRgb[i * 3 + 2]!;
      }
    }
    mask.set(nextMask);
  }
}

/**
 * Generates the complete `1024×512` botanical foliage RGBA8 atlas AND a coverage-preserving custom
 * mipmap pyramid (alpha-weighted RGB + alpha coverage scaling so distant crowns never thin out!).
 */
export function buildBotanicalFoliageAtlas(): FoliageAtlasPyramid {
  const base = new Uint8Array(FOLIAGE_ATLAS_W * FOLIAGE_ATLAS_H * 4);
  const cells: readonly Uint8Array[] = [
    paintOakCell(),
    paintMapleCell(),
    paintPineCell(),
    paintBirchCell(),
    paintBlossomCell(),
    paintPalmCell(),
    paintShrubCell(false),
    paintShrubCell(true),
  ];

  // Blit each 256×256 cell into the 4×2 1024×512 atlas, dilating per-cell so colors never cross cells!
  for (let idx = 0; idx < cells.length; idx++) {
    const cell = cells[idx]!;
    dilateTransparentRgb(cell, FOLIAGE_CELL_SIZE, FOLIAGE_CELL_SIZE, 6);
    const col = idx % FOLIAGE_ATLAS_COLS;
    const row = Math.floor(idx / FOLIAGE_ATLAS_COLS);
    const ox = col * FOLIAGE_CELL_SIZE;
    const oy = row * FOLIAGE_CELL_SIZE;
    for (let y = 0; y < FOLIAGE_CELL_SIZE; y++) {
      const srcOff = y * FOLIAGE_CELL_SIZE * 4;
      const dstOff = ((oy + y) * FOLIAGE_ATLAS_W + ox) * 4;
      base.set(cell.subarray(srcOff, srcOff + FOLIAGE_CELL_SIZE * 4), dstOff);
    }
  }

  // Measure target alpha coverage per cell at mip 0 (cutoff = 110 / 255 ≈ 0.43)
  const cutoff = 110;
  const targetCoverage = new Float32Array(cells.length);
  for (let idx = 0; idx < cells.length; idx++) {
    const cell = cells[idx]!;
    let pass = 0;
    const n = FOLIAGE_CELL_SIZE * FOLIAGE_CELL_SIZE;
    for (let i = 0; i < n; i++) {
      if (cell[i * 4 + 3]! >= cutoff) pass++;
    }
    targetCoverage[idx] = pass / n;
  }

  const levels: Array<{ width: number; height: number; data: Uint8Array }> = [
    { width: FOLIAGE_ATLAS_W, height: FOLIAGE_ATLAS_H, data: base },
  ];

  let prevW = FOLIAGE_ATLAS_W;
  let prevH = FOLIAGE_ATLAS_H;
  let prev = base;
  while (prevW > 1 || prevH > 1) {
    const nw = Math.max(1, prevW >> 1);
    const nh = Math.max(1, prevH >> 1);
    const cur = new Uint8Array(nw * nh * 4);

    for (let y = 0; y < nh; y++) {
      const sy0 = Math.min(prevH - 1, y * 2);
      const sy1 = Math.min(prevH - 1, sy0 + 1);
      for (let x = 0; x < nw; x++) {
        const sx0 = Math.min(prevW - 1, x * 2);
        const sx1 = Math.min(prevW - 1, sx0 + 1);
        const ids = [
          (sy0 * prevW + sx0) * 4,
          (sy0 * prevW + sx1) * 4,
          (sy1 * prevW + sx0) * 4,
          (sy1 * prevW + sx1) * 4,
        ];
        let aSum = 0;
        let rW = 0;
        let gW = 0;
        let bW = 0;
        let rPlain = 0;
        let gPlain = 0;
        let bPlain = 0;
        for (const o of ids) {
          const a = prev[o + 3]!;
          aSum += a;
          const wgt = a > 0 ? a : 0;
          rW += prev[o]! * wgt;
          gW += prev[o + 1]! * wgt;
          bW += prev[o + 2]! * wgt;
          rPlain += prev[o]!;
          gPlain += prev[o + 1]!;
          bPlain += prev[o + 2]!;
        }
        const dst = (y * nw + x) * 4;
        if (aSum > 0) {
          cur[dst] = clamp255(rW / aSum);
          cur[dst + 1] = clamp255(gW / aSum);
          cur[dst + 2] = clamp255(bW / aSum);
        } else {
          cur[dst] = clamp255(rPlain * 0.25);
          cur[dst + 1] = clamp255(gPlain * 0.25);
          cur[dst + 2] = clamp255(bPlain * 0.25);
        }
        cur[dst + 3] = clamp255(aSum * 0.25);
      }
    }

    // Coverage-preserving alpha boost per cell for mips where each cell is >= 8×8
    const cellW = nw / FOLIAGE_ATLAS_COLS;
    const cellH = nh / FOLIAGE_ATLAS_ROWS;
    if (cellW >= 8 && cellH >= 8) {
      for (let idx = 0; idx < cells.length; idx++) {
        const col = idx % FOLIAGE_ATLAS_COLS;
        const row = Math.floor(idx / FOLIAGE_ATLAS_COLS);
        const x0 = col * cellW;
        const y0 = row * cellH;
        const goal = targetCoverage[idx]!;
        // Binary search alpha multiplier in [1.0, 2.2] so mip coverage matches mip 0
        let lo = 1.0;
        let hi = 2.2;
        for (let iter = 0; iter < 6; iter++) {
          const mid = (lo + hi) * 0.5;
          let pass = 0;
          for (let y = 0; y < cellH; y++) {
            for (let x = 0; x < cellW; x++) {
              const a = cur[((y0 + y) * nw + (x0 + x)) * 4 + 3]!;
              if (a * mid >= cutoff) pass++;
            }
          }
          if (pass / (cellW * cellH) < goal) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const scale = (lo + hi) * 0.5;
        if (scale > 1.01) {
          for (let y = 0; y < cellH; y++) {
            for (let x = 0; x < cellW; x++) {
              const o = ((y0 + y) * nw + (x0 + x)) * 4 + 3;
              cur[o] = clamp255(cur[o]! * scale);
            }
          }
        }
      }
    }

    levels.push({ width: nw, height: nh, data: cur });
    prevW = nw;
    prevH = nh;
    prev = cur;
  }

  return { width: FOLIAGE_ATLAS_W, height: FOLIAGE_ATLAS_H, levels };
}

// ============================================================================
// 512×512×4 SEAMLESS PROCEDURAL WORLD MATERIAL TEXTURES
// Encoded as linear detail multiplier around 0.5 (128 = 1.0× neutral, 0..255 = 0.0..2.0×)
// so shader `albedo *= tex.rgb * 2.0` cleanly darkens crevices AND lifts sunlit blade tips!
// ============================================================================

function buildGrassLayer(): Uint8Array {
  const s = MAT_TEX_SIZE;
  const out = new Uint8Array(s * s * 4);
  const rf = new Float32Array(s * s);
  const gf = new Float32Array(s * s);
  const bf = new Float32Array(s * s);

  // Crisp meadow turf soil & micro-clump undertone (high-contrast fine grain — ZERO horizontal camo waves!)
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const nMed = periodicFbm(x / 64, y / 64, 8, 3, 101) - 0.5;
      const nFine = periodicFbm(x / 16, y / 16, 32, 3, 211) - 0.5;
      const micro = periodicNoise2(x / 4, y / 4, 128, 307) - 0.5;
      const base = 0.79 + nMed * 0.24 + nFine * 0.28 + micro * 0.16;
      rf[i] = base * 0.92;
      gf[i] = base * 0.98;
      bf[i] = base * 0.84;
    }
  }

  // Stamp 8,500 crisp individual multi-directional meadow grass blades with strong root-to-tip contrast!
  const rng = makeRng(0x64a5501);
  const putWrap = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const ix = ((Math.floor(x) % s) + s) % s;
    const iy = ((Math.floor(y) % s) + s) % s;
    const idx = iy * s + ix;
    const ia = 1 - a;
    rf[idx] = rf[idx]! * ia + r * a;
    gf[idx] = gf[idx]! * ia + g * a;
    bf[idx] = bf[idx]! * ia + b * a;
  };

  for (let b = 0; b < 8500; b++) {
    const bx = rng() * s;
    const by = rng() * s;
    const ang = rng() * Math.PI * 2;
    const bend = (rng() - 0.5) * 0.55;
    const len = 8 + rng() * 13;
    const steps = Math.ceil(len * 1.35);
    const isSunlit = rng() > 0.38;
    const baseShade = isSunlit ? 0.62 + rng() * 0.18 : 0.48 + rng() * 0.16;
    const tipShade = isSunlit ? 1.24 + rng() * 0.24 : 0.92 + rng() * 0.18;
    const warmTip = isSunlit ? 0.11 : 0.02;

    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const curA = ang + bend * t;
      const px = bx + Math.cos(curA) * len * t;
      const py = by + Math.sin(curA) * len * t;
      const shade = baseShade + (tipShade - baseShade) * t;
      const cr = shade * (0.98 + warmTip * t);
      const cg = shade * (1.05 + warmTip * 0.45 * t);
      const cb = shade * (0.82 - warmTip * 0.35 * t);
      const alpha = (1 - t * 0.28) * 0.82;
      putWrap(px, py, cr, cg, cb, alpha);
      if (t < 0.62) {
        putWrap(px + 1, py, cr * 0.9, cg * 0.94, cb * 0.9, alpha * 0.55);
      }
    }
  }

  // Sprinkle 260 crisp 3-leaf clover tufts + occasional tiny sunlit meadow flecks
  for (let c = 0; c < 260; c++) {
    const cx = rng() * s;
    const cy = rng() * s;
    const rot = rng() * Math.PI * 2;
    const lit = 1.12 + rng() * 0.18;
    for (let leaf = 0; leaf < 3; leaf++) {
      const la = rot + (leaf / 3) * Math.PI * 2;
      const lx = cx + Math.cos(la) * 3.0;
      const ly = cy + Math.sin(la) * 3.0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dy * dy <= 4.0) {
            putWrap(lx + dx, ly + dy, lit * 0.9, lit * 1.1, lit * 0.8, 0.72);
          }
        }
      }
    }
  }

  for (let i = 0; i < s * s; i++) {
    const o = i * 4;
    out[o] = clamp255(rf[i]! * 128);
    out[o + 1] = clamp255(gf[i]! * 128);
    out[o + 2] = clamp255(bf[i]! * 128);
    out[o + 3] = 255;
  }
  return out;
}

function buildBarkLayer(): Uint8Array {
  const s = MAT_TEX_SIZE;
  const out = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Deep vertical anastomosing bark ridges + horizontal lenticels + fibrous vertical grain
      const warp = (periodicFbm(x / 64, y / 128, 8, 3, 401) - 0.5) * 1.8;
      const ridgeWave = Math.sin(((x / s) * 18 + warp) * Math.PI * 2);
      const ridge = Math.pow(0.5 + 0.5 * ridgeWave, 0.65);
      const fissure = smoothstepJS(0.18, 0.44, ridge);
      const fiber = periodicFbm(x / 8, y / 64, 64, 3, 419) - 0.5;
      const lenticel =
        Math.pow(Math.max(0, Math.sin((y / s) * 32 * Math.PI * 2 + warp * 3)), 18) * 0.14;
      const moss =
        smoothstepJS(0.68, 0.86, periodicFbm(x / 32, y / 32, 16, 2, 433)) * (1 - fissure);

      const shade = 0.64 + fissure * 0.46 + fiber * 0.22 - lenticel;
      const r = shade * (1.02 - moss * 0.25);
      const g = shade * (0.98 + moss * 0.18);
      const b = shade * (0.92 - moss * 0.12);
      const o = (y * s + x) * 4;
      out[o] = clamp255(r * 128);
      out[o + 1] = clamp255(g * 128);
      out[o + 2] = clamp255(b * 128);
      out[o + 3] = 255;
    }
  }
  return out;
}

function buildWoodLayer(): Uint8Array {
  const s = MAT_TEX_SIZE;
  const out = new Uint8Array(s * s * 4);
  const planks = 8;
  const plankH = s / planks;

  for (let y = 0; y < s; y++) {
    const plankIdx = Math.floor(y / plankH);
    const py = (y % plankH) / plankH;
    // Per-plank subtle tonal variation & horizontal staggered end-joint
    const pHash = periodicNoise2(plankIdx * 1.7, 3.1, 32, 503);
    const pTone = 0.91 + pHash * 0.18;
    const jointX = Math.floor((plankIdx * 197 + 64) % s);

    // Plank horizontal groove seam + sunlit top bevel
    const hSeam = smoothstepJS(0.0, 0.055, py) * smoothstepJS(0.0, 0.045, 1 - py);
    const bevel = py > 0.055 && py < 0.13 ? 0.06 : py > 0.89 && py < 0.96 ? -0.05 : 0;

    for (let x = 0; x < s; x++) {
      const dxJoint = Math.min(Math.abs(x - jointX), s - Math.abs(x - jointX));
      const vSeam = smoothstepJS(0.0, 2.2, dxJoint);
      const seam = hSeam * vSeam;

      // Flowing timber wood grain rings & crisp longitudinal fibers
      const warp = periodicFbm(x / 128, (y + plankIdx * 37) / 32, 16, 3, 521) * 4.5;
      const rings = Math.sin((py * 5.0 + warp) * Math.PI * 2) * 0.095;
      const fibers = (periodicFbm(x / 64, y / 4, 128, 2, 541) - 0.5) * 0.24;

      // Subtle dark nail heads near plank joints
      let nail = 0;
      if (
        dxJoint >= 6 &&
        dxJoint <= 11 &&
        (Math.abs(py - 0.22) < 0.055 || Math.abs(py - 0.78) < 0.055)
      ) {
        nail = 0.28;
      }

      const shade = (pTone + rings + fibers + bevel) * (0.52 + 0.48 * seam) - nail;
      const o = (y * s + x) * 4;
      out[o] = clamp255(shade * 1.02 * 128);
      out[o + 1] = clamp255(shade * 0.99 * 128);
      out[o + 2] = clamp255(shade * 0.95 * 128);
      out[o + 3] = 255;
    }
  }
  return out;
}

function buildMasonryLayer(): Uint8Array {
  const s = MAT_TEX_SIZE;
  const out = new Uint8Array(s * s * 4);
  const rows = 16;
  const cols = 8;
  const rowH = s / rows;
  const colW = s / cols;

  for (let y = 0; y < s; y++) {
    const rowIdx = Math.floor(y / rowH);
    const ry = (y % rowH) / rowH;
    const stagger = (rowIdx & 1) === 0 ? 0 : colW * 0.5;
    const hMortar = smoothstepJS(0.04, 0.13, ry) * smoothstepJS(0.04, 0.12, 1 - ry);
    const topBevel = ry > 0.12 && ry < 0.22 ? 0.06 : ry > 0.8 && ry < 0.9 ? -0.05 : 0;

    for (let x = 0; x < s; x++) {
      const sx = (x + stagger) % s;
      const colIdx = Math.floor(sx / colW);
      const rx = (sx % colW) / colW;
      const vMortar = smoothstepJS(0.025, 0.085, rx) * smoothstepJS(0.025, 0.08, 1 - rx);
      const brickMask = hMortar * vMortar;

      const bHash = periodicNoise2(colIdx + 0.3, rowIdx + 0.7, 32, 613);
      const bWarm = periodicNoise2(colIdx + 11.1, rowIdx + 5.7, 32, 641) - 0.5;
      const stoneGrain = (periodicFbm(x / 16, y / 16, 32, 3, 661) - 0.5) * 0.18;
      const speckle = (periodicNoise2(x / 4, y / 4, 128, 691) - 0.5) * 0.08;

      const brickShade = 0.89 + bHash * 0.22 + topBevel + stoneGrain + speckle;
      const mortarShade = 0.66 + stoneGrain * 0.5;
      const shade = mortarShade * (1 - brickMask) + brickShade * brickMask;
      const o = (y * s + x) * 4;
      out[o] = clamp255(shade * (1.0 + bWarm * 0.08 * brickMask) * 128);
      out[o + 1] = clamp255(shade * (1.0 + bWarm * 0.02 * brickMask) * 128);
      out[o + 2] = clamp255(shade * (1.0 - bWarm * 0.06 * brickMask) * 128);
      out[o + 3] = 255;
    }
  }
  return out;
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Synthesizes all 4 seamless `512×512` procedural world material texture layers. */
export function buildWorldMaterialTextureLayers(): Uint8Array {
  const layerBytes = MAT_TEX_SIZE * MAT_TEX_SIZE * 4;
  const packed = new Uint8Array(layerBytes * MAT_TEX_LAYERS);
  packed.set(buildGrassLayer(), PovMaterialTexLayer.Grass * layerBytes);
  packed.set(buildBarkLayer(), PovMaterialTexLayer.Bark * layerBytes);
  packed.set(buildWoodLayer(), PovMaterialTexLayer.Wood * layerBytes);
  packed.set(buildMasonryLayer(), PovMaterialTexLayer.Masonry * layerBytes);
  return packed;
}

let cachedFoliagePyramid: FoliageAtlasPyramid | null = null;
let cachedWorldMatLayers: Uint8Array | null = null;

/** Uploads the coverage-preserving botanical foliage atlas pyramid to a WebGL2 `TEXTURE_2D`. */
export function createFoliageAtlasTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  if (!cachedFoliagePyramid) cachedFoliagePyramid = buildBotanicalFoliageAtlas();
  const pyramid = cachedFoliagePyramid;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, pyramid.levels.length - 1);

  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    const maxAniso = Math.min(2, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number);
    gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
  }

  for (let level = 0; level < pyramid.levels.length; level++) {
    const mip = pyramid.levels[level]!;
    gl.texImage2D(
      gl.TEXTURE_2D,
      level,
      gl.RGBA8,
      mip.width,
      mip.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      mip.data,
    );
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/** Uploads the 4-layer seamless `512×512×4` world material texture array to a WebGL2 `TEXTURE_2D_ARRAY`. */
export function createWorldMaterialTextureArray(gl: WebGL2RenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  if (!cachedWorldMatLayers) cachedWorldMatLayers = buildWorldMaterialTextureLayers();
  const packed = cachedWorldMatLayers;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    const maxAniso = Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number);
    gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
  }

  gl.texImage3D(
    gl.TEXTURE_2D_ARRAY,
    0,
    gl.RGBA8,
    MAT_TEX_SIZE,
    MAT_TEX_SIZE,
    MAT_TEX_LAYERS,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    packed,
  );
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  return tex;
}
