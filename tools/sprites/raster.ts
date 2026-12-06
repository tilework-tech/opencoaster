import { contactShade, OUTLINE, PALETTE, ramp, RAMP_LEVELS, worldRamp } from './palette';
import type { Mesh, Vec3 } from './mesh';
import { hash2, orderedDither } from './noise';

/** Index in `Sprite.pixels` for pixels that are not drawn. */
export const TRANSPARENT = 255;

export const TILE_W = 64;
export const TILE_H = 32;
/** Screen pixels per height level (matches Z_PIXELS in src/render/projection.ts). */
export const LEVEL_PX = 16;
/** Native Retina pixel density for world sprites (128x64 tile diamond at 2x). */
export const SPRITE_PIXEL_SCALE = 2;

/** Direction towards the light, in model space: upper left as seen on screen. */
const LIGHT: Vec3 = (() => {
  const v: Vec3 = [-0.35, 0.55, 0.75];
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
})();
const AMBIENT = 0.3;
const HALF_LIGHT = (() => {
  const v: Vec3 = [
    LIGHT[0] + 1 / Math.sqrt(6),
    LIGHT[1] + 1 / Math.sqrt(6),
    LIGHT[2] + 2 / Math.sqrt(6),
  ];
  const length = Math.hypot(...v);
  return v.map((component) => component / length);
})();
const FINISH = {
  paint: [0.4, 0.31, 22],
  metal: [0.27, 0.95, 32],
  wood: [0.58, 0.04, 12],
  masonry: [0.73, 0, 1],
  glass: [0.16, 0.83, 38],
} as const;

const DEFAULT_FINISH = new Map<readonly number[], keyof typeof FINISH>([
  [ramp('steel'), 'metal'],
  [ramp('wood'), 'wood'],
  [ramp('timber'), 'wood'],
  [ramp('stone'), 'masonry'],
  [ramp('brick'), 'masonry'],
  [ramp('paving'), 'masonry'],
  [ramp('glass'), 'glass'],
]);

export interface Sprite {
  width: number;
  height: number;
  /** Pixel of the model origin: bottom-centre convention used by the atlas manifest. */
  anchor: { x: number; y: number };
  /** Palette indices, row-major; `TRANSPARENT` where nothing is drawn. */
  pixels: Uint8Array;
  /** Optional full-RGBA colour buffer (width * height * 4) for smooth-shaded sprites. */
  rgba?: Uint8Array;
  /**
   * Height in levels, relative to the model origin, of the surface seen at each pixel; NaN where
   * nothing is drawn. Every point on one screen pixel's view ray has a distinct height (the ray
   * rises 2 levels per tile it travels towards the camera), so comparing anchor height plus this
   * value orders any two sprites per pixel exactly as a z-buffer over their meshes would. Absent
   * for flat textures (terrain, water, rock, UI) that are not drawn as standing world sprites.
   */
  heights?: Float32Array;
  /** Baked pixel density relative to the 64x32 logical tile grid (omitted when 1). */
  pixelScale?: number;
}

export interface RenderOptions {
  outline?: boolean;
  /**
   * Geometry that continues the mesh beyond where it was cut (the whole model a clipped cell was
   * taken from): no outline is drawn on pixels it covers, so adjoining cells show no seam.
   */
  continuedBy?: Mesh;
  /** Pixel density multiplier relative to the 64x32 logical tile grid. */
  pixelScale?: number;
}

/** Exact 2:1 dimetric orthographic projection: one tile is a 64x32 diamond (scaled by `scale`), one level 16px. */
export function project(x: number, y: number, z: number, scale = 1): [number, number] {
  return [(x - y) * (TILE_W / 2) * scale, (x + y) * (TILE_H / 2) * scale - z * LEVEL_PX * scale];
}

/** Larger values are nearer the camera, which looks along (-1, -1, -2). */
function depthOf(p: Vec3): number {
  return p[0] + p[1] + 2 * p[2];
}

function facingNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  nx /= length;
  ny /= length;
  nz /= length;
  if (nx + ny + 2 * nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  return [nx, ny, nz];
}

function diffuse([nx, ny, nz]: Vec3): number {
  const lambert = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
  return (AMBIENT + (1 - AMBIENT) * lambert) * RAMP_LEVELS;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v;
}

function quantize6(v: number): number {
  return clampByte(Math.round(v / 4) * 4);
}

function writeHueShiftedRgba(
  rgba: Uint8Array,
  at: number,
  baseR: number,
  baseG: number,
  baseB: number,
  ndotl: number,
  specular: number,
  wScale: number,
): void {
  const sunWarm = Math.max(0, Math.min(1, (ndotl - 0.36) / 0.64)) * wScale;
  const coolShad = Math.max(0, Math.min(1, (0.4 - ndotl) / 0.85)) * wScale;
  const r = baseR * (1 + 0.075 * sunWarm - 0.085 * coolShad) + 6 * sunWarm + specular * 42;
  const g =
    baseG * (1 + 0.045 * sunWarm - 0.045 * coolShad) +
    3.5 * sunWarm +
    1.5 * coolShad +
    specular * 39;
  const b =
    baseB * (1 - 0.045 * sunWarm + 0.075 * coolShad) - 2 * sunWarm + 7 * coolShad + specular * 32;
  const cOff = at * 4;
  rgba[cOff] = quantize6(r);
  rgba[cOff + 1] = quantize6(g);
  rgba[cOff + 2] = quantize6(b);
  rgba[cOff + 3] = 255;
}

export function renderWorldMesh(mesh: Mesh, options: RenderOptions = {}): Sprite {
  return rasterize(mesh, options, true, options.pixelScale ?? SPRITE_PIXEL_SCALE);
}

/** Renders a mesh with a z-buffer, flat directional light and no anti-aliasing. */
export function renderMesh(mesh: Mesh, options: RenderOptions = {}): Sprite {
  return rasterize(mesh, options, false, options.pixelScale ?? 1);
}

function rasterize(mesh: Mesh, options: RenderOptions, world: boolean, pixelScale: number): Sprite {
  const margin = options.outline === false ? 0 : 1;
  const halfW = (TILE_W / 2) * pixelScale;
  const halfH = (TILE_H / 2) * pixelScale;
  const levelPx = LEVEL_PX * pixelScale;
  const triCount = mesh.length;
  const projected = new Float64Array(triCount * 6);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let index = 0; index < triCount; index++) {
    const v = mesh[index]!.v;
    const base = index * 6;
    for (let k = 0; k < 3; k++) {
      const p = v[k]!;
      const sx = (p[0] - p[1]) * halfW;
      const sy = (p[0] + p[1]) * halfH - p[2] * levelPx;
      projected[base + k * 2] = sx;
      projected[base + k * 2 + 1] = sy;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
      if (p[2] > maxZ) maxZ = p[2];
    }
  }
  let left = Math.floor(minX) - margin;
  const right = Math.ceil(maxX) + margin;
  let top = Math.floor(minY) - margin;
  const bottom = Math.ceil(maxY) + margin;
  // Even width with the origin on the centre column, even height.
  const half = Math.max(-left, right);
  left = -half;
  if ((bottom - top) % 2 !== 0) top -= 1;
  const width = half * 2;
  const height = bottom - top;
  const pixels = new Uint8Array(width * height).fill(TRANSPARENT);
  const rgba = world ? new Uint8Array(width * height * 4) : undefined;
  const depth = new Float32Array(width * height).fill(-Infinity);
  const heights = new Float32Array(width * height).fill(NaN);

  // Reconstruct the local depth plane so even a steep, unobstructed face gets no self-shadow.
  // Clipped cells already share a continuous model, so avoid a shadow term at their cut edges.
  const planes = world && !options.continuedBy ? new Float32Array(triCount * 2) : undefined;
  const faces = world ? new Int32Array(width * height).fill(-1) : undefined;
  const faceNdotL = world ? new Float32Array(triCount) : undefined;
  const scratchP: [number, number, number] = [0, 0, 0];

  for (let index = 0; index < triCount; index++) {
    const tri = mesh[index]!;
    const base = index * 6;
    const pax = projected[base]!;
    const pay = projected[base + 1]!;
    const pbx = projected[base + 2]!;
    const pby = projected[base + 3]!;
    const pcx = projected[base + 4]!;
    const pcy = projected[base + 5]!;
    const area = (pbx - pax) * (pcy - pay) - (pby - pay) * (pcx - pax);
    if (Math.abs(area) < 1e-9) continue;
    const invArea = 1 / area;
    const v0 = tri.v[0];
    const v1 = tri.v[1];
    const v2 = tri.v[2];
    const da = depthOf(v0);
    const db = depthOf(v1);
    const dc = depthOf(v2);
    const normal = facingNormal(v0, v1, v2);
    const ndotl = normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2];
    if (faceNdotL) faceNdotL[index] = ndotl;
    const diffuseLight = diffuse(normal);
    const mat = tri.material;
    const level = Math.max(
      0,
      Math.min(
        RAMP_LEVELS - 1,
        (mat.fixedLevel ?? Math.floor(diffuseLight)) + (mat.levelBias ?? 0),
      ),
    );
    const textured = world && !mat.shader && mat.fixedLevel === undefined;
    const shades = textured ? worldRamp(mat.ramp) : mat.ramp;
    const finish = textured ? (mat.finish ?? DEFAULT_FINISH.get(mat.ramp) ?? 'paint') : 'paint';
    const isWood = finish === 'wood';
    const [grain, gloss, tightness] = FINISH[finish];
    const specular = textured
      ? gloss *
        Math.max(
          0,
          normal[0] * HALF_LIGHT[0] + normal[1] * HALF_LIGHT[1] + normal[2] * HALF_LIGHT[2],
        ) **
          tightness
      : 0;
    const light = diffuseLight - 0.45 + specular + (mat.levelBias ?? 0);
    if (planes) {
      const u = db - da;
      const v = dc - da;
      planes[index * 2] = (u * (pcy - pay) - v * (pby - pay)) * invArea;
      planes[index * 2 + 1] = (v * (pbx - pax) - u * (pcx - pax)) * invArea;
    }
    const x0 = Math.max(0, Math.floor(Math.min(pax, pbx, pcx) - left));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(pax, pbx, pcx) - left));
    const y0 = Math.max(0, Math.floor(Math.min(pay, pby, pcy) - top));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(pay, pby, pcy) - top));
    const dw0dx = (pby - pcy) * invArea;
    const dw1dx = (pcy - pay) * invArea;
    const faceIndex = mat.fixedLevel === undefined ? index : -1;
    const shader = mat.shader;
    const flatColor = shades[Math.min(level, shades.length - 1)]!;
    const v0x = v0[0];
    const v0y = v0[1];
    const v0z = v0[2];
    const v1x = v1[0];
    const v1y = v1[1];
    const v1z = v1[2];
    const v2x = v2[0];
    const v2y = v2[1];
    const v2z = v2[2];
    const sx0 = x0 + 0.5 + left;
    const shadeScale = (shades.length - 1) / (RAMP_LEVELS - 1);
    const maxShadeIdx = shades.length - 1;
    for (let py = y0; py <= y1; py++) {
      const sy = py + 0.5 + top;
      let w0 = ((pbx - sx0) * (pcy - sy) - (pby - sy) * (pcx - sx0)) * invArea;
      let w1 = ((pcx - sx0) * (pay - sy) - (pcy - sy) * (pax - sx0)) * invArea;
      const rowOffset = py * width;
      const worldY = py + top;
      for (let px = x0; px <= x1; px++, w0 += dw0dx, w1 += dw1dx) {
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const d = w0 * da + w1 * db + w2 * dc;
        const at = rowOffset + px;
        if (d <= depth[at]! + 1e-6) continue;
        depth[at] = d;
        const pz3 = w0 * v0z + w1 * v1z + w2 * v2z;
        heights[at] = pz3;
        if (faces) faces[at] = faceIndex;
        if (textured) {
          const px3 = w0 * v0x + w1 * v1x + w2 * v2x;
          const py3 = w0 * v0y + w1 * v1y + w2 * v2y;
          const worldX = px + left;
          const gx = Math.floor((px3 * 38 + pz3 * 19) * pixelScale);
          const gy = Math.floor((py3 * 38 - pz3 * (isWood ? 3 : 23)) * pixelScale);
          const microtexture = (hash2(gx, gy, 9) - 0.5) * grain;
          const continuous = (light + microtexture) * shadeScale;
          const dither = orderedDither(worldX, worldY);
          const shade = Math.floor(continuous + 0.5 + dither * 0.75);
          pixels[at] = shades[Math.max(0, Math.min(maxShadeIdx, shade))]!;
          if (rgba) {
            const smooth = Math.max(0, Math.min(maxShadeIdx, continuous + dither * 0.28));
            const lo = Math.floor(smooth);
            const hi = Math.min(maxShadeIdx, lo + 1);
            const frac = smooth - lo;
            const c0 = PALETTE[shades[lo]!]!;
            const c1 = PALETTE[shades[hi]!]!;
            writeHueShiftedRgba(
              rgba,
              at,
              c0[0] + (c1[0] - c0[0]) * frac,
              c0[1] + (c1[1] - c0[1]) * frac,
              c0[2] + (c1[2] - c0[2]) * frac,
              ndotl,
              specular,
              1,
            );
          }
        } else if (shader) {
          scratchP[0] = w0 * v0x + w1 * v1x + w2 * v2x;
          scratchP[1] = w0 * v0y + w1 * v1y + w2 * v2y;
          scratchP[2] = pz3;
          const colorIdx = shader(scratchP, level);
          pixels[at] = colorIdx;
          if (rgba && colorIdx !== TRANSPARENT) {
            const c = PALETTE[colorIdx]!;
            if (mat.fixedLevel !== undefined) {
              const cOff = at * 4;
              rgba[cOff] = c[0];
              rgba[cOff + 1] = c[1];
              rgba[cOff + 2] = c[2];
              rgba[cOff + 3] = 255;
            } else {
              writeHueShiftedRgba(rgba, at, c[0], c[1], c[2], ndotl, 0, 0.72);
            }
          }
        } else {
          pixels[at] = flatColor;
          if (rgba && flatColor !== TRANSPARENT) {
            const c = PALETTE[flatColor]!;
            const cOff = at * 4;
            rgba[cOff] = c[0];
            rgba[cOff + 1] = c[1];
            rgba[cOff + 2] = c[2];
            rgba[cOff + 3] = 255;
          }
        }
      }
    }
  }

  let continued: Uint8Array | undefined;
  if (options.continuedBy && (margin > 0 || rgba)) {
    const candidates = outlineCandidates(pixels, width, height);
    continued = coverage(options.continuedBy, left, top, width, height, pixelScale, candidates);
  }

  if (faces && planes) {
    addContactShade(pixels, rgba, depth, faces, planes, width, height, pixelScale);
  }

  if (rgba && faces && faceNdotL && maxZ > 0.14) {
    addSunBevelAndRim(
      pixels,
      rgba,
      depth,
      heights,
      faces,
      faceNdotL,
      width,
      height,
      pixelScale,
      continued,
    );
  }

  if (margin > 0) {
    addOutline(pixels, rgba, heights, width, height, continued);
  }
  return {
    width,
    height,
    anchor: { x: half, y: -top },
    pixels,
    ...(rgba ? { rgba } : {}),
    heights,
    ...(pixelScale !== 1 ? { pixelScale } : {}),
  };
}

function isNearbyOccluder(offset: number): number {
  return Number(offset > 0.1 && offset < 1.05);
}

/** Darken surfaces near occluders in a two-logical-pixel radius without changing their depth or coverage. */
function addContactShade(
  pixels: Uint8Array,
  rgba: Uint8Array | undefined,
  depth: Float32Array,
  faces: Int32Array,
  planes: Float32Array,
  width: number,
  height: number,
  pixelScale: number,
): void {
  const step = Math.max(1, Math.round(2 * pixelScale));
  const rowStep = step * width;
  for (let y = step; y < height - step; y++) {
    for (let x = step; x < width - step; x++) {
      const at = y * width + x;
      if (faces[at] < 0 || pixels[at] === TRANSPARENT) continue;
      const plane = faces[at] * 2;
      const dx = planes[plane] * step;
      const dy = planes[plane + 1] * step;
      const d = depth[at];
      const occluders =
        isNearbyOccluder(depth[at - step] - d + dx) +
        isNearbyOccluder(depth[at + step] - d - dx) +
        isNearbyOccluder(depth[at - rowStep] - d + dy) +
        isNearbyOccluder(depth[at + rowStep] - d - dy);
      if (occluders) pixels[at] = contactShade(pixels[at]);
      if (occluders > 2) pixels[at] = contactShade(pixels[at]);
    }
  }
  if (!rgba) return;

  // Smooth multi-radius cool-shifted crevice AO on the 24-bit world sprite buffer (inlined, zero alloc).
  const step1 = Math.max(1, Math.round(pixelScale));
  const step2 = Math.max(2, Math.round(2 * pixelScale));
  const row1 = step1 * width;
  const occTerm = (diff: number, weight: number): number => {
    if (diff <= 0.06 || diff >= 1.05) return 0;
    const t = diff >= 0.34 ? 1 : (diff - 0.06) / 0.28;
    return weight * t * t * (3 - 2 * t);
  };
  for (let y = step2; y < height - step2; y++) {
    const rowOff = y * width;
    for (let x = step2; x < width - step2; x++) {
      const at = rowOff + x;
      const fi = faces[at]!;
      if (fi < 0 || pixels[at] === TRANSPARENT) continue;
      const d = depth[at]!;
      const pdx = planes[fi * 2]!;
      const pdy = planes[fi * 2 + 1]!;
      const dx1 = pdx * step1;
      const dy1 = pdy * step1;
      const dx2 = pdx * step2;
      const occ =
        occTerm(depth[at - step1]! - (d - dx1), 1) +
        occTerm(depth[at + step1]! - (d + dx1), 1) +
        occTerm(depth[at - row1]! - (d - dy1), 1) +
        occTerm(depth[at + row1]! - (d + dy1), 1) +
        occTerm(depth[at - row1 - step2]! - (d - dx2 - dy1), 0.6) +
        occTerm(depth[at - row1 + step2]! - (d + dx2 - dy1), 0.6) +
        occTerm(depth[at + row1 - step2]! - (d - dx2 + dy1), 0.6) +
        occTerm(depth[at + row1 + step2]! - (d + dx2 + dy1), 0.6);
      if (occ > 0.01) {
        const ao = occ * 0.095 > 0.36 ? 0.36 : occ * 0.095;
        const cOff = at * 4;
        rgba[cOff] = quantize6(rgba[cOff]! * (1 - ao * 1.07));
        rgba[cOff + 1] = quantize6(rgba[cOff + 1]! * (1 - ao * 0.98));
        rgba[cOff + 2] = quantize6(rgba[cOff + 2]! * (1 - ao * 0.8));
      }
    }
  }
}

/** Crisp top-left golden sun rim on silhouettes & internal convex ridges (roofs, canopies, crowns). */
function addSunBevelAndRim(
  pixels: Uint8Array,
  rgba: Uint8Array,
  depth: Float32Array,
  heights: Float32Array,
  faces: Int32Array,
  faceNdotL: Float32Array,
  width: number,
  height: number,
  pixelScale: number,
  continued?: Uint8Array,
): void {
  const step = Math.max(1, Math.round(pixelScale));
  const rowStep = step * width;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const at = rowOff + x;
      const fi = faces[at]!;
      if (fi < 0 || pixels[at] === TRANSPARENT) continue;
      const h = heights[at]!;
      if (!(h > 0.06)) continue;
      const ndotl = faceNdotL[fi]!;
      if (ndotl <= 0.12) continue;

      const leftOuter = x > 0 && pixels[at - 1] === TRANSPARENT && !continued?.[at - 1];
      const upOuter = y > 0 && pixels[at - width] === TRANSPARENT && !continued?.[at - width];

      let boost = 0;
      if (leftOuter || upOuter) {
        boost = (leftOuter && upOuter ? 1.1 : 0.88) * (0.45 + 0.55 * (ndotl > 1 ? 1 : ndotl));
      } else {
        const d = depth[at]!;
        let isBevel = false;
        if (x >= step) {
          const nAt = at - step;
          const nFi = faces[nAt]!;
          if (
            pixels[nAt] !== TRANSPARENT &&
            nFi !== fi &&
            nFi >= 0 &&
            (ndotl - faceNdotL[nFi]! > 0.24 || (h - heights[nAt]! > 0.14 && d - depth[nAt]! > 0.1))
          ) {
            isBevel = true;
          }
        }
        if (!isBevel && y >= step) {
          const nAt = at - rowStep;
          const nFi = faces[nAt]!;
          if (
            pixels[nAt] !== TRANSPARENT &&
            nFi !== fi &&
            nFi >= 0 &&
            (ndotl - faceNdotL[nFi]! > 0.24 || (h - heights[nAt]! > 0.14 && d - depth[nAt]! > 0.1))
          ) {
            isBevel = true;
          }
        }
        if (isBevel) {
          boost = 0.62 * (ndotl < 0.25 ? 0.25 : ndotl > 1 ? 1 : ndotl);
        }
      }

      if (boost > 0) {
        const cOff = at * 4;
        rgba[cOff] = quantize6(rgba[cOff]! + 22 * boost);
        rgba[cOff + 1] = quantize6(rgba[cOff + 1]! + 18 * boost);
        rgba[cOff + 2] = quantize6(rgba[cOff + 2]! + 7 * boost);
      }
    }
  }
}

/** Transparent pixels 4-adjacent to an opaque pixel — the only pixels `addOutline` can paint. */
function outlineCandidates(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const at = row + x;
      if (pixels[at] !== TRANSPARENT) continue;
      if (
        (x > 0 && pixels[at - 1] !== TRANSPARENT) ||
        (x < width - 1 && pixels[at + 1] !== TRANSPARENT) ||
        (y > 0 && pixels[at - width] !== TRANSPARENT) ||
        (y < height - 1 && pixels[at + width] !== TRANSPARENT)
      )
        mask[at] = 1;
    }
  }
  return mask;
}

/** Which candidate pixels of a `width` x `height` grid at screen `(left, top)` the mesh covers. */
function coverage(
  mesh: Mesh,
  left: number,
  top: number,
  width: number,
  height: number,
  pixelScale: number,
  candidates: Uint8Array,
): Uint8Array {
  const covered = new Uint8Array(width * height);
  const halfW = (TILE_W / 2) * pixelScale;
  const halfH = (TILE_H / 2) * pixelScale;
  const levelPx = LEVEL_PX * pixelScale;
  for (let index = 0; index < mesh.length; index++) {
    const v = mesh[index]!.v;
    const v0 = v[0];
    const v1 = v[1];
    const v2 = v[2];
    const pax = (v0[0] - v0[1]) * halfW;
    const pay = (v0[0] + v0[1]) * halfH - v0[2] * levelPx;
    const pbx = (v1[0] - v1[1]) * halfW;
    const pby = (v1[0] + v1[1]) * halfH - v1[2] * levelPx;
    const pcx = (v2[0] - v2[1]) * halfW;
    const pcy = (v2[0] + v2[1]) * halfH - v2[2] * levelPx;
    const x0 = Math.max(0, Math.floor(Math.min(pax, pbx, pcx) - left));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(pax, pbx, pcx) - left));
    if (x0 > x1) continue;
    const y0 = Math.max(0, Math.floor(Math.min(pay, pby, pcy) - top));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(pay, pby, pcy) - top));
    if (y0 > y1) continue;
    const area = (pbx - pax) * (pcy - pay) - (pby - pay) * (pcx - pax);
    if (Math.abs(area) < 1e-9) continue;
    const invArea = 1 / area;
    const dw0dx = (pby - pcy) * invArea;
    const dw1dx = (pcy - pay) * invArea;
    const sx0 = x0 + 0.5 + left;
    for (let py = y0; py <= y1; py++) {
      const sy = py + 0.5 + top;
      let w0 = ((pbx - sx0) * (pcy - sy) - (pby - sy) * (pcx - sx0)) * invArea;
      let w1 = ((pcx - sx0) * (pay - sy) - (pcy - sy) * (pax - sx0)) * invArea;
      const rowOffset = py * width;
      for (let px = x0; px <= x1; px++, w0 += dw0dx, w1 += dw1dx) {
        const at = rowOffset + px;
        if (!candidates[at] || covered[at]) continue;
        if (w0 >= 0 && w1 >= 0 && 1 - w0 - w1 >= 0) covered[at] = 1;
      }
    }
  }
  return covered;
}

function addOutline(
  pixels: Uint8Array,
  rgba: Uint8Array | undefined,
  heights: Float32Array,
  width: number,
  height: number,
  continued?: Uint8Array,
): void {
  const source = pixels.slice();
  const surface = heights.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (source[at] !== TRANSPARENT || continued?.[at]) continue;
      // An outline pixel takes the height of the nearest-to-camera surface it borders.
      let h = -Infinity;
      let bestIdx = -1;
      if (x > 0 && source[at - 1] !== TRANSPARENT && surface[at - 1]! > h) {
        h = surface[at - 1]!;
        bestIdx = at - 1;
      }
      if (x < width - 1 && source[at + 1] !== TRANSPARENT && surface[at + 1]! > h) {
        h = surface[at + 1]!;
        bestIdx = at + 1;
      }
      if (y > 0 && source[at - width] !== TRANSPARENT && surface[at - width]! > h) {
        h = surface[at - width]!;
        bestIdx = at - width;
      }
      if (y < height - 1 && source[at + width] !== TRANSPARENT && surface[at + width]! > h) {
        h = surface[at + width]!;
        bestIdx = at + width;
      }
      if (bestIdx < 0) continue;
      pixels[at] = OUTLINE;
      heights[at] = h;
      if (rgba) {
        const nb = bestIdx * 4;
        const cOff = at * 4;
        // Crisp deep cool-indigo charcoal outline tinted 22% by the darkened neighbor surface.
        rgba[cOff] = quantize6(24 * 0.78 + rgba[nb]! * 0.22 * 0.32);
        rgba[cOff + 1] = quantize6(22 * 0.78 + rgba[nb + 1]! * 0.22 * 0.32);
        rgba[cOff + 2] = quantize6(33 * 0.78 + rgba[nb + 2]! * 0.22 * 0.38);
        rgba[cOff + 3] = 255;
      }
    }
  }
}
