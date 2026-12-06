import { project, rotateTile, screenToWorld } from '../../../render/projection';
import type { Rotation } from '../../../render/projection';
import { cutAwayLimit, type ViewVisibility } from '../../../render/view-visibility';
import { TILE_UNITS, Z_STEP } from '../../../sim/core/constants';
import { PathFlag, SLOPE_DIR_SHIFT } from '../../../sim/map/tile-map';
import { pieceCornerLevels } from './ghost';
import type { Tile } from './run';

export interface PathPickMap {
  width: number;
  height: number;
  heights: Uint8Array;
  pathCount?: number;
  pathElements?: Int32Array | number[];
}

export interface PathPickCamera {
  x: number;
  y: number;
  zoom: number;
  rotation: Rotation;
  viewVisibility?: ViewVisibility;
}

export interface PickedPathElement {
  x: number;
  y: number;
  base: number;
  /** Direction the path rises toward (0..3), or -1 when flat. */
  rises: number;
  /** Connected-edge bitmask (bits 0..3). */
  edges: number;
  /** True when the path sits above terrain ground height. */
  elevated: boolean;
}

const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function pointInQuad(
  px: number,
  py: number,
  quad: ReadonlyArray<readonly [number, number]>,
): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = quad[i]!;
    const [bx, by] = quad[(i + 1) & 3]!;
    const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/**
 * Hit-tests visible footpath diamonds (including elevated bridges and sloped ramps) at their
 * actual world height in painter's order, returning the front-most path element under the cursor.
 */
export function pickPathElement(
  screenX: number,
  screenY: number,
  map: PathPickMap,
  camera: PathPickCamera,
  viewport: { width: number; height: number },
): PickedPathElement | null {
  if (!Number.isFinite(camera.zoom) || camera.zoom <= 0) return null;
  const elements = map.pathElements;
  if (!elements) return null;
  const count = Math.min(map.pathCount ?? 0, Math.floor(elements.length / 6));
  if (count <= 0) return null;
  const cutHeight = cutAwayLimit(camera.viewVisibility);

  const out = new Float64Array(2);
  const halfW = viewport.width / 2;
  const halfH = viewport.height / 2;
  let best: PickedPathElement | null = null;
  let bestDepth = -Infinity;
  let bestBase = -Infinity;

  for (let e = 0; e < count; e++) {
    const o = e * 6;
    const x = elements[o]!;
    const y = elements[o + 1]!;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
    const base = elements[o + 2]!;
    if (cutHeight !== null && base > cutHeight) continue;
    const flags = elements[o + 3]!;
    const rises = flags & PathFlag.Sloped ? (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT : -1;
    const levels = pieceCornerLevels(base, rises);
    const quad: Array<[number, number]> = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < 4; k++) {
      const [cx, cy] = CORNERS[k]!;
      project(
        (x + cx) * TILE_UNITS,
        (y + cy) * TILE_UNITS,
        levels[k]! * Z_STEP,
        map.width,
        map.height,
        camera.rotation,
        out,
      );
      const sx = halfW + (out[0]! - camera.x) * camera.zoom;
      const sy = halfH + (out[1]! - camera.y) * camera.zoom;
      quad.push([sx, sy]);
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    if (screenX < minX || screenX > maxX || screenY < minY || screenY > maxY) continue;
    if (!pointInQuad(screenX, screenY, quad)) continue;

    const [rx, ry] = rotateTile(x, y, map.width, map.height, camera.rotation);
    const depth = rx + ry;
    if (depth < bestDepth || (depth === bestDepth && base < bestBase)) continue;
    const ground = map.heights[y * map.width + x] ?? 0;
    best = {
      x,
      y,
      base,
      rises,
      edges: flags & PathFlag.Edges,
      elevated: base > ground,
    };
    bestDepth = depth;
    bestBase = base;
  }
  return best;
}

/**
 * Picks the map tile on the horizontal plane at height `level` (in land levels) under a
 * viewport-local point, so dragging an elevated bridge follows the pointer accurately in mid-air.
 */
export function pickTileAtLevel(
  screenX: number,
  screenY: number,
  level: number,
  map: { width: number; height: number },
  camera: PathPickCamera,
  viewport: { width: number; height: number },
): Tile | null {
  if (!Number.isFinite(camera.zoom) || camera.zoom <= 0) return null;
  const worldX = camera.x + (screenX - viewport.width / 2) / camera.zoom;
  const worldY = camera.y + (screenY - viewport.height / 2) / camera.zoom;
  const [wx, wy] = screenToWorld(worldX, worldY, level, camera.rotation, map);
  const x = Math.floor(wx);
  const y = Math.floor(wy);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return { x, y };
}
