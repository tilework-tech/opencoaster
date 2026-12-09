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
  paint: [0.22, 0.24, 22],
  metal: [0.2, 0.92, 34],
  wood: [0.42, 0.06, 14],
  masonry: [0.48, 0.02, 4],
  glass: [0.12, 0.88, 42],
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

/** Unflipped geometric normal of a triangle (orientation follows its winding). */
function rawNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

/** Darkens a written pixel by baked ambient occlusion, shifting the shadow slightly cool. */
function applyAo(rgba: Uint8Array, at: number, ao: number): void {
  const k = 1 - (1 - (ao < 0 ? 0 : ao)) * 0.5;
  const cOff = at * 4;
  rgba[cOff] = quantize6(rgba[cOff]! * k);
  rgba[cOff + 1] = quantize6(rgba[cOff + 1]! * (k * 0.97 + 0.03));
  rgba[cOff + 2] = quantize6(rgba[cOff + 2]! * (k * 0.9 + 0.1));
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
  nz: number,
  specular: number,
  wScale: number,
): void {
  const sunWarm = Math.max(0, Math.min(1, (ndotl - 0.32) / 0.68)) * wScale;
  const coolShad = Math.max(0, Math.min(1, (0.42 - ndotl) / 0.85)) * wScale;
  const skyFill = Math.max(0, nz) * 0.04 * wScale;
  const r =
    baseR * (1 + 0.08 * sunWarm - 0.095 * coolShad + skyFill * 0.7) + 6 * sunWarm + specular * 42;
  const g =
    baseG * (1 + 0.048 * sunWarm - 0.05 * coolShad + skyFill * 0.9) +
    3.5 * sunWarm +
    1.5 * coolShad +
    specular * 39;
  const b =
    baseB * (1 - 0.048 * sunWarm + 0.08 * coolShad + skyFill * 1.25) -
    2.2 * sunWarm +
    7.5 * coolShad +
    specular * 32;
  const cOff = at * 4;
  rgba[cOff] = quantize6(r);
  rgba[cOff + 1] = quantize6(g);
  rgba[cOff + 2] = quantize6(b);
  rgba[cOff + 3] = 255;
}

/** Smooth 24-bit directional shading for procedural botanical & architectural rgbShaders. */
function writeLitRgbShader(
  rgba: Uint8Array,
  at: number,
  baseR: number,
  baseG: number,
  baseB: number,
  ndotl: number,
  nz: number,
  specular: number,
  levelBias: number,
): void {
  const lambert = Math.max(0, ndotl);
  const wrap = Math.max(0, (ndotl + 0.38) / 1.38);
  const sunAmt = Math.max(0, Math.min(1.18, 0.56 * lambert + 0.44 * wrap + levelBias * 0.14));
  const upFill = Math.max(0, nz) * 0.13;
  const groundBounce = Math.max(0, -nz) * 0.12;
  // Warm golden top-left sunlight + cool slate-blue shadow hue-shifting (pre-rendered 3D miniature look).
  const lR = 0.44 + sunAmt * 0.68 + upFill * 0.24 + groundBounce * 0.7;
  const lG = 0.48 + sunAmt * 0.59 + upFill * 0.3 + groundBounce * 0.6;
  const lB = 0.59 + sunAmt * 0.38 + upFill * 0.44 + groundBounce * 0.4;
  const cOff = at * 4;
  rgba[cOff] = quantize6(baseR * lR + specular * 42);
  rgba[cOff + 1] = quantize6(baseG * lG + specular * 39);
  rgba[cOff + 2] = quantize6(baseB * lB + specular * 32);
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
  // World sprites render as crisp pre-rendered 3D miniatures with ZERO cartoon black border halo;
  // non-world renders (UI icons, legacy unit tests) preserve optional 1px outline behaviour.
  const margin = world ? 0 : options.outline === false ? 0 : 1;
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
  const faceSmooth = world ? new Uint8Array(triCount) : undefined;
  const scratchP: [number, number, number] = [0, 0, 0];
  const scratchO: [number, number, number] = [0, 0, 0];
  const scratchN: [number, number, number] = [0, 0, 0];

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
    const vn = world ? tri.n : undefined;
    const vo = world && mat.objectSpace ? tri.o : undefined;
    const vao = world ? tri.ao : undefined;
    if (faceSmooth && (mat.selfLitRgb || vn)) faceSmooth[index] = 1;
    const objNormal: Vec3 = vo ? rawNormal(vo[0], vo[1], vo[2]) : normal;
    const level = Math.max(
      0,
      Math.min(
        RAMP_LEVELS - 1,
        (mat.fixedLevel ?? Math.floor(diffuseLight)) + (mat.levelBias ?? 0),
      ),
    );
    const textured = world && !mat.shader && !mat.rgbShader && mat.fixedLevel === undefined;
    const shades =
      world && !mat.shader && mat.fixedLevel === undefined ? worldRamp(mat.ramp) : mat.ramp;
    const finish =
      world && mat.fixedLevel === undefined
        ? (mat.finish ?? DEFAULT_FINISH.get(mat.ramp) ?? 'paint')
        : 'paint';
    const isWood = finish === 'wood';
    const isMasonry = finish === 'masonry';
    const isGlass = finish === 'glass';
    const isVerticalFace = Math.abs(normal[2]) < 0.55;
    const [grain, gloss, tightness] = FINISH[finish];
    const specular =
      world && mat.fixedLevel === undefined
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
    const rgbShader = mat.rgbShader;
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
    const nz = normal[2];
    const levelBias = mat.levelBias ?? 0;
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
        const pz3 = w0 * v0z + w1 * v1z + w2 * v2z;
        // Smooth (Phong) shading: interpolate vertex normals and relight this pixel.
        let pxNormal: Vec3 = normal;
        let pxNdotl = ndotl;
        let pxSpecular = specular;
        let pxLight = light;
        let pxLevel = level;
        if (vn) {
          const a = vn[0];
          const b = vn[1];
          const c = vn[2];
          let nx = w0 * a[0] + w1 * b[0] + w2 * c[0];
          let ny = w0 * a[1] + w1 * b[1] + w2 * c[1];
          let nzs = w0 * a[2] + w1 * b[2] + w2 * c[2];
          const l = Math.hypot(nx, ny, nzs) || 1;
          nx /= l;
          ny /= l;
          nzs /= l;
          if (nx * normal[0] + ny * normal[1] + nzs * normal[2] < 0) {
            nx = -nx;
            ny = -ny;
            nzs = -nzs;
          }
          scratchN[0] = nx;
          scratchN[1] = ny;
          scratchN[2] = nzs;
          pxNormal = scratchN;
          pxNdotl = nx * LIGHT[0] + ny * LIGHT[1] + nzs * LIGHT[2];
          const lambert = pxNdotl > 0 ? pxNdotl : 0;
          const dl = (AMBIENT + (1 - AMBIENT) * lambert) * RAMP_LEVELS;
          pxSpecular =
            mat.fixedLevel === undefined
              ? gloss *
                Math.max(0, nx * HALF_LIGHT[0] + ny * HALF_LIGHT[1] + nzs * HALF_LIGHT[2]) **
                  tightness
              : 0;
          pxLight = dl - 0.45 + pxSpecular + levelBias;
          pxLevel = Math.max(
            0,
            Math.min(RAMP_LEVELS - 1, (mat.fixedLevel ?? Math.floor(dl)) + levelBias),
          );
        }
        const pxAo = vao ? w0 * vao[0] + w1 * vao[1] + w2 * vao[2] : 1;
        if (rgbShader && world) {
          scratchP[0] = w0 * v0x + w1 * v1x + w2 * v2x;
          scratchP[1] = w0 * v0y + w1 * v1y + w2 * v2y;
          scratchP[2] = pz3;
          let rgb: readonly [number, number, number] | null;
          if (vo) {
            scratchO[0] = w0 * vo[0][0] + w1 * vo[1][0] + w2 * vo[2][0];
            scratchO[1] = w0 * vo[0][1] + w1 * vo[1][1] + w2 * vo[2][1];
            scratchO[2] = w0 * vo[0][2] + w1 * vo[1][2] + w2 * vo[2][2];
            rgb = rgbShader(scratchO, objNormal, pxNdotl, pxLevel);
          } else rgb = rgbShader(scratchP, pxNormal, pxNdotl, pxLevel);
          if (!rgb) continue;
          depth[at] = d;
          heights[at] = pz3;
          if (faces) faces[at] = faceIndex;
          pixels[at] =
            shades[Math.max(0, Math.min(maxShadeIdx, Math.round(pxLevel * shadeScale)))]!;
          if (rgba) {
            if (mat.fixedLevel !== undefined || mat.selfLitRgb) {
              const cOff = at * 4;
              rgba[cOff] = quantize6(rgb[0]);
              rgba[cOff + 1] = quantize6(rgb[1]);
              rgba[cOff + 2] = quantize6(rgb[2]);
              rgba[cOff + 3] = 255;
            } else {
              writeLitRgbShader(
                rgba,
                at,
                rgb[0],
                rgb[1],
                rgb[2],
                pxNdotl,
                pxNormal[2],
                pxSpecular,
                levelBias,
              );
            }
            if (pxAo < 0.999 && mat.fixedLevel === undefined) applyAo(rgba, at, pxAo);
          }
          continue;
        }
        depth[at] = d;
        heights[at] = pz3;
        if (faces) faces[at] = faceIndex;
        if (textured) {
          const px3 = w0 * v0x + w1 * v1x + w2 * v2x;
          const py3 = w0 * v0y + w1 * v1y + w2 * v2y;
          const worldX = px + left;
          let archDelta = 0;
          let mortarCool = 0;
          let glassGlint = 0;
          if (isWood) {
            if (isVerticalFace) {
              // Subtle horizontal timber clapboard/plank bevels + longitudinal wood fiber grain.
              const plank = pz3 * 6.2;
              const pRow = Math.floor(plank);
              const pFrac = plank - pRow;
              const plankVar = (hash2(pRow, Math.floor((px3 + py3) * 1.8), 17) - 0.5) * 0.34;
              const fiber =
                (hash2(Math.floor((px3 + py3) * 26), Math.floor(pz3 * 64), 31) - 0.5) * 0.24;
              const seam = pFrac < 0.14 ? -0.52 : pFrac > 0.86 ? 0.18 : 0;
              archDelta = plankVar + fiber + seam;
            } else {
              // Sloped or horizontal deck/shingle timber planks.
              const board = (px3 + py3) * 7.5;
              const bCol = Math.floor(board);
              const bFrac = board - bCol;
              const boardVar = (hash2(bCol, Math.floor(pz3 * 4), 23) - 0.5) * 0.3;
              const seam = bFrac < 0.1 ? -0.4 : 0;
              archDelta = boardVar + seam;
            }
          } else if (isMasonry) {
            if (isVerticalFace) {
              // Coursed running-bond stone/brick masonry with recessed mortar joints.
              const course = pz3 * 5.0;
              const cRow = Math.floor(course);
              const cFrac = course - cRow;
              const along = (px3 + py3) * 4.8 + (cRow & 1 ? 0.5 : 0);
              const col = Math.floor(along);
              const bFrac = along - col;
              if (cFrac < 0.13 || bFrac < 0.085) {
                archDelta = -0.62;
                mortarCool = 1;
              } else {
                const blockTone = (hash2(col, cRow, 43) - 0.5) * 0.44;
                const bevel = cFrac > 0.86 ? 0.16 : 0;
                archDelta = blockTone + bevel;
              }
            } else {
              // Dressed stone cap / slate roof tile variation.
              const tx = Math.floor(px3 * 8);
              const ty = Math.floor(py3 * 8);
              const tileVar = (hash2(tx, ty, 59) - 0.5) * 0.34;
              const fine = (hash2(Math.floor(px3 * 30), Math.floor(py3 * 30), 71) - 0.5) * 0.18;
              archDelta = tileVar + fine;
            }
          } else if (isGlass) {
            // Subtle diagonal sky-reflection glint across recessed glass panes.
            const diag = ((px3 - py3) * 2.4 + pz3 * 1.9) % 1;
            const dPos = diag < 0 ? diag + 1 : diag;
            if (dPos > 0.18 && dPos < 0.3) glassGlint = 0.72;
            else if (dPos > 0.35 && dPos < 0.4) glassGlint = 0.35;
          } else {
            const gx = Math.floor((px3 * 24 + pz3 * 12) * pixelScale);
            const gy = Math.floor((py3 * 24 - pz3 * 14) * pixelScale);
            archDelta = (hash2(gx, gy, 9) - 0.5) * grain;
          }
          const continuous = (pxLight + archDelta) * shadeScale;
          const dither = orderedDither(worldX, worldY);
          const shade = Math.floor(continuous + 0.5 + dither * 0.65);
          pixels[at] = shades[Math.max(0, Math.min(maxShadeIdx, shade))]!;
          if (rgba) {
            const smooth = Math.max(0, Math.min(maxShadeIdx, continuous + dither * 0.22));
            const lo = Math.floor(smooth);
            const hi = Math.min(maxShadeIdx, lo + 1);
            const frac = smooth - lo;
            const c0 = PALETTE[shades[lo]!]!;
            const c1 = PALETTE[shades[hi]!]!;
            let br = c0[0] + (c1[0] - c0[0]) * frac;
            let bg = c0[1] + (c1[1] - c0[1]) * frac;
            let bb = c0[2] + (c1[2] - c0[2]) * frac;
            if (mortarCool) {
              br *= 0.94;
              bg *= 0.96;
              bb = Math.min(255, bb * 1.04 + 4);
            } else if (glassGlint > 0) {
              br += 52 * glassGlint;
              bg += 66 * glassGlint;
              bb += 82 * glassGlint;
            }
            writeHueShiftedRgba(rgba, at, br, bg, bb, pxNdotl, pxNormal[2], pxSpecular, 1);
            if (pxAo < 0.999) applyAo(rgba, at, pxAo);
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
              writeHueShiftedRgba(rgba, at, c[0], c[1], c[2], ndotl, nz, specular, 0.78);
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

  if (rgba && faces && faceNdotL && faceSmooth && maxZ > 0.14) {
    addMiniatureEdgeShading(
      pixels,
      rgba,
      depth,
      heights,
      faces,
      faceNdotL,
      faceSmooth,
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

/**
 * Authentic pre-rendered 3D miniature edge shading (zero comic-book black outline):
 * - Crisp delicate warm sunlit catch-light along internal convex 3D ridges (eaves, moldings, crowns)
 * - Gentle sunlit upper-left outer rim on sun-facing silhouettes
 * - Soft surface-tinted cool shadow roll-off along lower-right outer silhouettes so models read
 *   solidly against sunlit grass and paths without any dark cartoon border halo
 */
function addMiniatureEdgeShading(
  pixels: Uint8Array,
  rgba: Uint8Array,
  depth: Float32Array,
  heights: Float32Array,
  faces: Int32Array,
  faceNdotL: Float32Array,
  faceSmooth: Uint8Array,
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
      if (!(h > 0.04)) continue;
      const ndotl = faceNdotL[fi]!;
      const isSmooth = faceSmooth[fi] === 1;

      const leftOuter = x === 0 || (pixels[at - 1] === TRANSPARENT && !continued?.[at - 1]);
      const upOuter = y === 0 || (pixels[at - width] === TRANSPARENT && !continued?.[at - width]);
      const rightOuter =
        x === width - 1 || (pixels[at + 1] === TRANSPARENT && !continued?.[at + 1]);
      const downOuter =
        y === height - 1 || (pixels[at + width] === TRANSPARENT && !continued?.[at + width]);

      if ((rightOuter || downOuter) && !(leftOuter && upOuter)) {
        // Subtle surface-tinted shadow roll-off on shadow-facing outer silhouette pixels (never black!).
        const shadowWeight = isSmooth ? 0.12 : ndotl < 0.35 ? 0.15 : 0.09;
        const cOff = at * 4;
        rgba[cOff] = quantize6(rgba[cOff]! * (1 - shadowWeight * 1.12));
        rgba[cOff + 1] = quantize6(rgba[cOff + 1]! * (1 - shadowWeight * 1.0));
        rgba[cOff + 2] = quantize6(rgba[cOff + 2]! * (1 - shadowWeight * 0.8));
        continue;
      }

      if (isSmooth) {
        // Organic foliage uses continuous smooth volumetric shading (no polygonal triangle bevel seams).
        if (leftOuter || upOuter) {
          const cOff = at * 4;
          rgba[cOff] = quantize6(rgba[cOff]! + 7);
          rgba[cOff + 1] = quantize6(rgba[cOff + 1]! + 6);
          rgba[cOff + 2] = quantize6(rgba[cOff + 2]! + 2);
        }
        continue;
      }

      if (ndotl <= 0.14) continue;

      let boost = 0;
      if (leftOuter || upOuter) {
        boost = (leftOuter && upOuter ? 0.65 : 0.48) * (0.4 + 0.6 * (ndotl > 1 ? 1 : ndotl));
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
            (ndotl - faceNdotL[nFi]! > 0.22 || (h - heights[nAt]! > 0.14 && d - depth[nAt]! > 0.1))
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
            (ndotl - faceNdotL[nFi]! > 0.22 || (h - heights[nAt]! > 0.14 && d - depth[nAt]! > 0.1))
          ) {
            isBevel = true;
          }
        }
        if (isBevel) {
          boost = 0.72 * (ndotl < 0.25 ? 0.25 : ndotl > 1 ? 1 : ndotl);
        }
      }

      if (boost > 0) {
        const cOff = at * 4;
        rgba[cOff] = quantize6(rgba[cOff]! + 18 * boost);
        rgba[cOff + 1] = quantize6(rgba[cOff + 1]! + 15 * boost);
        rgba[cOff + 2] = quantize6(rgba[cOff + 2]! + 6 * boost);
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
