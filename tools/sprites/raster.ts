import { contactShade, OUTLINE, ramp, RAMP_LEVELS, worldRamp } from './palette';
import type { Mesh, Vec3 } from './mesh';
import { hash2, orderedDither } from './noise';

/** Index in `Sprite.pixels` for pixels that are not drawn. */
export const TRANSPARENT = 255;

export const TILE_W = 64;
export const TILE_H = 32;
/** Screen pixels per height level (matches Z_PIXELS in src/render/projection.ts). */
export const LEVEL_PX = 16;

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
  /**
   * Height in levels, relative to the model origin, of the surface seen at each pixel; NaN where
   * nothing is drawn. Every point on one screen pixel's view ray has a distinct height (the ray
   * rises 2 levels per tile it travels towards the camera), so comparing anchor height plus this
   * value orders any two sprites per pixel exactly as a z-buffer over their meshes would. Absent
   * for flat textures (terrain, water, rock, UI) that are not drawn as standing world sprites.
   */
  heights?: Float32Array;
}

export interface RenderOptions {
  outline?: boolean;
  /**
   * Geometry that continues the mesh beyond where it was cut (the whole model a clipped cell was
   * taken from): no outline is drawn on pixels it covers, so adjoining cells show no seam.
   */
  continuedBy?: Mesh;
}

/** Exact 2:1 dimetric orthographic projection: one tile is a 64x32 diamond, one level 16px. */
export function project(x: number, y: number, z: number): [number, number] {
  return [(x - y) * (TILE_W / 2), (x + y) * (TILE_H / 2) - z * LEVEL_PX];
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

function worldColor(
  wood: boolean,
  shades: readonly number[],
  grain: number,
  light: number,
  p: Vec3,
  x: number,
  y: number,
): number {
  const gx = Math.floor(p[0] * 38 + p[2] * 19);
  const gy = Math.floor(p[1] * 38 - p[2] * (wood ? 3 : 23));
  const microtexture = (hash2(gx, gy, 9) - 0.5) * grain;
  const level = (light + microtexture) * ((shades.length - 1) / (RAMP_LEVELS - 1));
  const shade = Math.floor(level + 0.5 + orderedDither(x, y) * 0.75);
  return shades[Math.max(0, Math.min(shades.length - 1, shade))];
}

export function renderWorldMesh(mesh: Mesh, options: RenderOptions = {}): Sprite {
  return rasterize(mesh, options, true);
}

/** Renders a mesh with a z-buffer, flat directional light and no anti-aliasing. */
export function renderMesh(mesh: Mesh, options: RenderOptions = {}): Sprite {
  return rasterize(mesh, options, false);
}

function rasterize(mesh: Mesh, options: RenderOptions, world: boolean): Sprite {
  const margin = options.outline === false ? 0 : 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const projected = mesh.map((t) =>
    t.v.map((p) => {
      const s = project(p[0], p[1], p[2]);
      minX = Math.min(minX, s[0]);
      maxX = Math.max(maxX, s[0]);
      minY = Math.min(minY, s[1]);
      maxY = Math.max(maxY, s[1]);
      return s;
    }),
  );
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
  const depth = new Float32Array(width * height).fill(-Infinity);
  const heights = new Float32Array(width * height).fill(NaN);

  // Reconstruct the local depth plane so even a steep, unobstructed face gets no self-shadow.
  // Clipped cells already share a continuous model, so avoid a shadow term at their cut edges.
  const planes = world && !options.continuedBy ? new Float32Array(mesh.length * 2) : undefined;
  const faces = planes ? new Int32Array(width * height).fill(-1) : undefined;

  mesh.forEach((tri, index) => {
    const [pa, pb, pc] = projected[index];
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(area) < 1e-9) return;
    const normal = facingNormal(...tri.v);
    const diffuseLight = diffuse(normal);
    const level = Math.max(
      0,
      Math.min(
        RAMP_LEVELS - 1,
        (tri.material.fixedLevel ?? Math.floor(diffuseLight)) + (tri.material.levelBias ?? 0),
      ),
    );
    const textured = world && !tri.material.shader && tri.material.fixedLevel === undefined;
    const shades = textured ? worldRamp(tri.material.ramp) : tri.material.ramp;
    const finish = textured
      ? (tri.material.finish ?? DEFAULT_FINISH.get(tri.material.ramp) ?? 'paint')
      : 'paint';
    const [grain, gloss, tightness] = FINISH[finish];
    const specular = textured
      ? gloss *
        Math.max(
          0,
          normal[0] * HALF_LIGHT[0] + normal[1] * HALF_LIGHT[1] + normal[2] * HALF_LIGHT[2],
        ) **
          tightness
      : 0;
    const light = diffuseLight - 0.45 + specular + (tri.material.levelBias ?? 0);
    if (planes) {
      const u = depthOf(tri.v[1]) - depthOf(tri.v[0]);
      const v = depthOf(tri.v[2]) - depthOf(tri.v[0]);
      planes[index * 2] = (u * (pc[1] - pa[1]) - v * (pb[1] - pa[1])) / area;
      planes[index * 2 + 1] = (v * (pb[0] - pa[0]) - u * (pc[0] - pa[0])) / area;
    }
    const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0]) - left));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0]) - left));
    const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1]) - top));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1]) - top));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const sx = px + 0.5 + left;
        const sy = py + 0.5 + top;
        const w0 = ((pb[0] - sx) * (pc[1] - sy) - (pb[1] - sy) * (pc[0] - sx)) / area;
        const w1 = ((pc[0] - sx) * (pa[1] - sy) - (pc[1] - sy) * (pa[0] - sx)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const p: Vec3 = [
          w0 * tri.v[0][0] + w1 * tri.v[1][0] + w2 * tri.v[2][0],
          w0 * tri.v[0][1] + w1 * tri.v[1][1] + w2 * tri.v[2][1],
          w0 * tri.v[0][2] + w1 * tri.v[1][2] + w2 * tri.v[2][2],
        ];
        const d = depthOf(p);
        const at = py * width + px;
        if (d <= depth[at] + 1e-6) continue;
        depth[at] = d;
        heights[at] = p[2];
        if (faces) faces[at] = tri.material.fixedLevel === undefined ? index : -1;
        pixels[at] = textured
          ? worldColor(finish === 'wood', shades, grain, light, p, px + left, py + top)
          : (tri.material.shader?.(p, level) ?? shades[Math.min(level, shades.length - 1)]);
      }
    }
  });

  if (faces && planes) addContactShade(pixels, depth, faces, planes, width, height);

  if (margin > 0) {
    const continued = options.continuedBy
      ? coverage(options.continuedBy, left, top, width, height)
      : undefined;
    addOutline(pixels, heights, width, height, continued);
  }
  return { width, height, anchor: { x: half, y: -top }, pixels, heights };
}

function isNearbyOccluder(offset: number): number {
  return Number(offset > 0.1 && offset < 1.05);
}

/** Darken surfaces near occluders in a two-pixel radius without changing their depth or coverage. */
function addContactShade(
  pixels: Uint8Array,
  depth: Float32Array,
  faces: Int32Array,
  planes: Float32Array,
  width: number,
  height: number,
): void {
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const at = y * width + x;
      if (faces[at] < 0 || pixels[at] === TRANSPARENT) continue;
      const plane = faces[at] * 2;
      const dx = planes[plane] * 2;
      const dy = planes[plane + 1] * 2;
      const d = depth[at];
      const occluders =
        isNearbyOccluder(depth[at - 2] - d + dx) +
        isNearbyOccluder(depth[at + 2] - d - dx) +
        isNearbyOccluder(depth[at - 2 * width] - d + dy) +
        isNearbyOccluder(depth[at + 2 * width] - d - dy);
      if (occluders) pixels[at] = contactShade(pixels[at]);
      if (occluders > 2) pixels[at] = contactShade(pixels[at]);
    }
  }
}

/** Which pixels of a `width` x `height` grid whose origin is at screen (left, top) the mesh covers. */
function coverage(
  mesh: Mesh,
  left: number,
  top: number,
  width: number,
  height: number,
): Uint8Array {
  const covered = new Uint8Array(width * height);
  for (const tri of mesh) {
    const [pa, pb, pc] = tri.v.map((p) => project(p[0], p[1], p[2]));
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0]) - left));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0]) - left));
    const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1]) - top));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1]) - top));
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const sx = px + 0.5 + left;
        const sy = py + 0.5 + top;
        const w0 = ((pb[0] - sx) * (pc[1] - sy) - (pb[1] - sy) * (pc[0] - sx)) / area;
        const w1 = ((pc[0] - sx) * (pa[1] - sy) - (pc[1] - sy) * (pa[0] - sx)) / area;
        if (w0 >= 0 && w1 >= 0 && 1 - w0 - w1 >= 0) covered[py * width + px] = 1;
      }
  }
  return covered;
}

function addOutline(
  pixels: Uint8Array,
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
      if (x > 0 && source[at - 1] !== TRANSPARENT) h = Math.max(h, surface[at - 1]);
      if (x < width - 1 && source[at + 1] !== TRANSPARENT) h = Math.max(h, surface[at + 1]);
      if (y > 0 && source[at - width] !== TRANSPARENT) h = Math.max(h, surface[at - width]);
      if (y < height - 1 && source[at + width] !== TRANSPARENT)
        h = Math.max(h, surface[at + width]);
      if (h === -Infinity) continue;
      pixels[at] = OUTLINE;
      heights[at] = h;
    }
  }
}
