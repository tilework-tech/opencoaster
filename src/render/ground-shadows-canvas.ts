import { shadowReceiverVisible, SHADOW_RGB, SHADOW_X, SHADOW_Y } from './ground-shadows';
import type { GroundShadowTile } from './ground-shadows';
import { TILE_H, TILE_W, Z_PIXELS } from './projection';
import type { SurfaceTransform } from './depth-surface';

/** Paints the same oriented ellipse, capsule or continuous ribbon as the GPU on the terrain/water triangles. */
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
  const axisX = tile.axisX ?? SHADOW_X;
  const axisY = tile.axisY ?? SHADOW_Y;
  const ribbonHalf = tile.ribbonHalf ?? 0;
  const feather = tile.feather ?? 0;
  const isRibbon = ribbonHalf > 0 && feather > 0;
  const invMajor = 1 / major;
  const invMinor = 1 / minor;
  const invTwoFeather = isRibbon ? 1 / (2 * feather) : 0;
  const ribbonReach = ribbonHalf + feather;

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

  // Invert the affine tile-to-screen projection once per triangle. Clamp to the shape's box
  // so small shadows touch only a few backing pixels, even though their receiver is a full tile.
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
    const alongStep = stepU * axisX + stepV * axisY;
    const sidewaysStep = stepV * axisX - stepU * axisY;
    const receiverStep = riseU * stepU + riseV * stepV;
    for (let py = minY; py < maxY; py++) {
      const sy = py + 0.5 - startY;
      let u = (sy + dv * across) * invY;
      let v = u - across;
      const dx = u - centreU;
      const dy = v - centreV;
      let along = dx * axisX + dy * axisY;
      let sideways = dy * axisX - dx * axisY;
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
        if (u < 0 || v < 0 || u > spanU || v > spanV) continue;
        if (back !== undefined && u + v > 1 !== back) continue;
        let weight: number;
        if (isRibbon) {
          const syNorm = sideways * invMinor;
          const side = 1 - syNorm * syNorm;
          if (side <= 0) continue;
          const absAlong = along < 0 ? -along : along;
          const endW = (ribbonReach - absAlong) * invTwoFeather;
          if (endW <= 0) continue;
          weight = side * side * (endW >= 1 ? 1 : endW);
        } else {
          const absAlong = along < 0 ? -along : along;
          const ax =
            ribbonHalf > 0
              ? (absAlong > ribbonHalf ? absAlong - ribbonHalf : 0) * invMajor
              : along * invMajor;
          const syNorm = sideways * invMinor;
          const falloff = 1 - ax * ax - syNorm * syNorm;
          if (falloff <= 0) continue;
          weight = falloff * falloff;
        }
        const pixel = row + px;
        if (!shadowReceiverVisible(receiver, heights[pixel]!, water)) continue;
        const amount = weight * alpha;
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
