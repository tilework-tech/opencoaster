import { shadowReceiverVisible, SHADOW_RGB, SHADOW_X, SHADOW_Y } from './ground-shadows';
import type { GroundShadowTile } from './ground-shadows';
import { TILE_H, TILE_W, Z_PIXELS } from './projection';
import type { SurfaceTransform } from './depth-surface';

/** Paints the same ellipse as the GPU on the two terrain triangles, using the existing depth image. */
export function paintGroundShadow(
  tile: GroundShadowTile,
  image: ImageData,
  heights: Float32Array,
  { scale, x, y }: SurfaceTransform,
): void {
  const { width, height, data } = image;
  const {
    base,
    slope,
    u: centreU,
    v: centreV,
    major,
    minor,
    spanU,
    spanV,
    reachU,
    reachV,
    water,
    alpha,
  } = tile;
  const tx = (tile.x - tile.y) * (TILE_W / 2) * scale + x;
  const ty = ((tile.x + tile.y) * (TILE_H / 2) - base * Z_PIXELS) * scale + y;
  const u0 = Math.max(0, centreU - reachU);
  const u1 = Math.min(spanU, centreU + reachU);
  const v0 = Math.max(0, centreV - reachV);
  const v1 = Math.min(spanV, centreV + reachV);
  const halfWidth = (TILE_W / 2) * scale;
  const minX = Math.max(0, Math.floor(tx + (u0 - v1) * halfWidth));
  const maxX = Math.min(width, Math.ceil(tx + (u1 - v0) * halfWidth));
  const a = slope & 1;
  const b = (slope >> 1) & 1;
  const c = (slope >> 2) & 1;
  const d = (slope >> 3) & 1;

  // Invert the affine tile-to-screen projection once per triangle. Clamp to the ellipse's box
  // so people shadows touch only a few backing pixels, even though their receiver is a full tile.
  const paint = (origin: number, riseU: number, riseV: number, back?: boolean) => {
    const du = (TILE_H / 2 - Z_PIXELS * riseU) * scale;
    const dv = (TILE_H / 2 - Z_PIXELS * riseV) * scale;
    if (du + dv === 0) return;
    const startY = ty - origin * Z_PIXELS * scale;
    const minY = Math.max(0, Math.floor(startY + du * u0 + dv * v0));
    const maxY = Math.min(height, Math.ceil(startY + du * u1 + dv * v1));
    const invY = 1 / (du + dv);
    const across = (minX + 0.5 - tx) / halfWidth;
    const stepU = (dv * invY) / halfWidth;
    const stepV = stepU - 1 / halfWidth;
    const alongStep = (stepU * SHADOW_X + stepV * SHADOW_Y) / major;
    const sidewaysStep = (stepV * SHADOW_X - stepU * SHADOW_Y) / minor;
    const receiverStep = riseU * stepU + riseV * stepV;
    for (let py = minY; py < maxY; py++) {
      const sy = py + 0.5 - startY;
      let u = (sy + dv * across) * invY;
      let v = u - across;
      const dx = u - centreU;
      const dy = v - centreV;
      let along = (dx * SHADOW_X + dy * SHADOW_Y) / major;
      let sideways = (dy * SHADOW_X - dx * SHADOW_Y) / minor;
      let receiver = base + origin + riseU * u + riseV * v;
      const row = py * width;
      for (
        let px = minX;
        px < maxX;
        px++,
          u += stepU,
          v += stepV,
          along += alongStep,
          sideways += sidewaysStep,
          receiver += receiverStep
      ) {
        const falloff = 1 - along * along - sideways * sideways;
        if (falloff <= 0 || u < 0 || v < 0 || u > spanU || v > spanV) continue;
        if (back !== undefined && u + v > 1 !== back) continue;
        const pixel = row + px;
        if (!shadowReceiverVisible(receiver, heights[pixel]!, water)) continue;
        const amount = falloff * falloff * alpha;
        const at = pixel * 4;
        data[at] += (SHADOW_RGB[0] - data[at]!) * amount;
        data[at + 1] += (SHADOW_RGB[1] - data[at + 1]!) * amount;
        data[at + 2] += (SHADOW_RGB[2] - data[at + 2]!) * amount;
      }
    }
  };
  if (a + c === b + d) paint(a, b - a, d - a);
  else {
    paint(a, b - a, d - a, false);
    paint(b + d - c, c - d, c - b, true);
  }
}
