import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import {
  terrainEdgeFace,
  terrainEdgeFacesViewer,
  terrainMeshTriangles,
  terrainNeighborEdgeHeights,
  terrainTileCorners,
} from './terrain-geometry';
import type { ContourMap } from './terrain-geometry';
import { cutAwayLimit, type ViewVisibility } from './view-visibility';

export type Rotation = 0 | 1 | 2 | 3;

export const TILE_W = 64;
export const TILE_H = 32;
/** Screen pixels per height level. */
export const Z_PIXELS = 16;

/** Rotates a tile coordinate into view space for the given quarter-turn count. */
export function rotateTile(
  x: number,
  y: number,
  w: number,
  h: number,
  rot: Rotation,
): [number, number] {
  switch (rot) {
    case 0:
      return [x, y];
    case 1:
      return [h - 1 - y, x];
    case 2:
      return [w - 1 - x, h - 1 - y];
    case 3:
      return [y, w - 1 - x];
  }
}

export function unrotateTile(
  rx: number,
  ry: number,
  w: number,
  h: number,
  rot: Rotation,
): [number, number] {
  switch (rot) {
    case 0:
      return [rx, ry];
    case 1:
      return [ry, h - 1 - rx];
    case 2:
      return [w - 1 - rx, h - 1 - ry];
    case 3:
      return [w - 1 - ry, rx];
  }
}

/** Rotated view-space dimensions. */
export function viewSize(w: number, h: number, rot: Rotation): [number, number] {
  return rot % 2 === 0 ? [w, h] : [h, w];
}

export interface MapExtent {
  width: number;
  height: number;
}

/** Quarter-turn direction index: 0 = +x, 1 = +y, 2 = -x, 3 = -y in world space. */
export type Direction = 0 | 1 | 2 | 3;

/**
 * Continuous rotation of a world position in tile units (tile centre = integer + 0.5) about the
 * map centre. This is the single rotation convention: `rotateTile` is its floor on cell indices.
 */
export function rotatePoint(
  tx: number,
  ty: number,
  w: number,
  h: number,
  rot: Rotation,
): [number, number] {
  switch (rot) {
    case 0:
      return [tx, ty];
    case 1:
      return [h - ty, tx];
    case 2:
      return [w - tx, h - ty];
    case 3:
      return [ty, w - tx];
  }
}

/** Inverse of `rotatePoint`. */
export function unrotatePoint(
  rx: number,
  ry: number,
  w: number,
  h: number,
  rot: Rotation,
): [number, number] {
  switch (rot) {
    case 0:
      return [rx, ry];
    case 1:
      return [ry, h - rx];
    case 2:
      return [w - rx, h - ry];
    case 3:
      return [w - ry, rx];
  }
}

/** Rotates a world-space displacement (tiles); unlike a position it is independent of map size. */
export function rotateOffset(dx: number, dy: number, rot: Rotation): [number, number] {
  switch (rot) {
    case 0:
      return [dx, dy];
    case 1:
      return [0 - dy, dx];
    case 2:
      return [0 - dx, 0 - dy];
    case 3:
      return [dy, 0 - dx];
  }
}

/** World direction (0 = +x, 1 = +y, 2 = -x, 3 = -y) as seen from the camera; also the sprite view index of a facing. */
export function rotateDirection(direction: number, rot: Rotation): Direction {
  return ((direction + rot) & 3) as Direction;
}

export interface RotatedFootprint {
  /** Rotated view-space cell of each footprint entry, in footprint order. */
  cells: Array<[number, number]>;
  /** The view-space cell with the smallest (rx, ry), i.e. the footprint's back corner. */
  origin: [number, number];
  /** Back-corner-relative view-space offset of each cell. */
  offsets: Array<[number, number]>;
  /** Continuous view-space centre of the footprint, for sorting and sprite placement. */
  centre: [number, number];
}

/**
 * Rotates a multi-tile footprint (anchor tile plus world offsets) about the map, not about its own
 * origin, so the object's cells stay where the map puts them in every view.
 */
export function rotateFootprint(
  anchorX: number,
  anchorY: number,
  footprint: ReadonlyArray<readonly [number, number]>,
  w: number,
  h: number,
  rot: Rotation,
): RotatedFootprint {
  const cells = footprint.map(
    ([dx, dy]) => rotateTile(anchorX + dx, anchorY + dy, w, h, rot) as [number, number],
  );
  if (cells.length === 0) cells.push(rotateTile(anchorX, anchorY, w, h, rot));
  const minRx = Math.min(...cells.map((c) => c[0]));
  const minRy = Math.min(...cells.map((c) => c[1]));
  const maxRx = Math.max(...cells.map((c) => c[0]));
  const maxRy = Math.max(...cells.map((c) => c[1]));
  return {
    cells,
    origin: [minRx, minRy],
    offsets: cells.map(([rx, ry]) => [rx - minRx, ry - minRy] as [number, number]),
    centre: [(minRx + maxRx + 1) / 2, (minRy + maxRy + 1) / 2],
  };
}

/**
 * Projects a world position (tile units, height in levels) to screen pixels relative to the map
 * origin. Continuous: usable for anything between tiles.
 */
export function worldToScreen(
  x: number,
  y: number,
  z: number,
  rot: Rotation,
  map: MapExtent,
): [number, number] {
  const [rx, ry] = rotatePoint(x, y, map.width, map.height, rot);
  return [(rx - ry) * (TILE_W / 2), (rx + ry) * (TILE_H / 2) - z * Z_PIXELS];
}

/** Exact inverse of `worldToScreen` for a known height `z` (levels): the world position (tiles) under a screen point. */
export function screenToWorld(
  sx: number,
  sy: number,
  z: number,
  rot: Rotation,
  map: MapExtent,
): [number, number] {
  const axisX = sx / (TILE_W / 2);
  const axisY = (sy + z * Z_PIXELS) / (TILE_H / 2);
  return unrotatePoint((axisX + axisY) / 2, (axisY - axisX) / 2, map.width, map.height, rot);
}

/**
 * Painter-order depth of a world position (tile units): grows toward the viewer. Painters double
 * it and subtract height in levels so within-tile offsets stay integers.
 */
export function viewDepth(x: number, y: number, rot: Rotation, map: MapExtent): number {
  const [rx, ry] = rotatePoint(x, y, map.width, map.height, rot);
  return rx + ry;
}

/**
 * Projects a fixed-point world position (TILE_UNITS per tile, Z_STEP per level) to screen
 * pixels relative to the map origin. Continuous: usable for entities between tiles.
 */
export function project(
  fx: number,
  fy: number,
  fz: number,
  w: number,
  h: number,
  rot: Rotation,
  out: Float64Array,
): void {
  const tx = fx / TILE_UNITS;
  const ty = fy / TILE_UNITS;
  let rx: number;
  let ry: number;
  switch (rot) {
    case 0:
      rx = tx;
      ry = ty;
      break;
    case 1:
      rx = h - ty;
      ry = tx;
      break;
    case 2:
      rx = w - tx;
      ry = h - ty;
      break;
    case 3:
      rx = ty;
      ry = w - tx;
      break;
  }
  out[0] = (rx - ry) * (TILE_W / 2);
  out[1] = (rx + ry) * (TILE_H / 2) - (fz / Z_STEP) * Z_PIXELS;
}

function neighborEdgeHeightsForPick(
  map: { width: number; height: number; heights: Uint8Array; slope?: Uint8Array },
  x: number,
  y: number,
  direction: number,
): readonly [number, number] {
  if (map.slope) return terrainNeighborEdgeHeights(map as ContourMap, x, y, direction);
  const nx = x + (direction === 0 ? 1 : direction === 2 ? -1 : 0);
  const ny = y + (direction === 1 ? 1 : direction === 3 ? -1 : 0);
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return [0, 0];
  const h = map.heights[ny * map.width + nx]!;
  return [h, h];
}

/**
 * Returns the topmost visible terrain surface (top diamond or viewer-facing vertical cliff face)
 * under a viewport-local point in exact painter order (matching WebGL2/Canvas2D ground ordering).
 */
export function pickTile(
  screenX: number,
  screenY: number,
  map: { width: number; height: number; heights: Uint8Array; slope?: Uint8Array },
  camera: {
    x: number;
    y: number;
    zoom: number;
    rotation: Rotation;
    viewVisibility?: ViewVisibility;
  },
  viewport: { width: number; height: number },
): [number, number] | null {
  if (!Number.isFinite(camera.zoom) || camera.zoom <= 0) return null;
  const cutHeight = cutAwayLimit(camera.viewVisibility);

  const worldX = camera.x + (screenX - viewport.width / 2) / camera.zoom;
  const worldY = camera.y + (screenY - viewport.height / 2) / camera.zoom;
  const axisX = worldX / (TILE_W / 2);
  const baseSum = worldY / (TILE_H / 2);
  const [viewW, viewH] = viewSize(map.width, map.height, camera.rotation);
  const projected = [
    new Float64Array(2),
    new Float64Array(2),
    new Float64Array(2),
    new Float64Array(2),
  ];
  const cliffProj = [
    new Float64Array(2),
    new Float64Array(2),
    new Float64Array(2),
    new Float64Array(2),
  ];
  const triangles = terrainMeshTriangles(camera.rotation);
  const halfW = viewport.width / 2;
  const halfH = viewport.height / 2;
  const camX = camera.x;
  const camY = camera.y;
  const zoom = camera.zoom;
  const mapW = map.width;
  const mapH = map.height;
  const rot = camera.rotation;

  // Isometric X = (rx - ry) * (TILE_W / 2) is invariant to height, so only tiles with
  // |(rx - ry) - axisX| <= 1.05 can cover screenX. Height z in [0, 32] shifts screenY upward by
  // z * Z_PIXELS = z * (TILE_H / 2), so rx + ry lies in [baseSum - 2, baseSum + 33].
  // Iterate front-to-back (descending painter diagonal rx + ry) so foreground tiles and cliff
  // faces always occlude everything behind them.
  const minSum = Math.max(0, Math.floor(baseSum) - 2);
  const maxSum = Math.min(viewW + viewH - 2, Math.ceil(baseSum) + 33);
  for (let sum = maxSum; sum >= minSum; sum--) {
    const minRx = Math.max(0, Math.floor((sum + axisX - 1.05) / 2), sum - (viewH - 1));
    const maxRx = Math.min(viewW - 1, Math.ceil((sum + axisX + 1.05) / 2), sum);
    let best: [number, number] | null = null;
    let bestSubDepth = -1;
    let bestHeight = -1;
    for (let rx = minRx; rx <= maxRx; rx++) {
      const ry = sum - rx;
      let x: number;
      let y: number;
      switch (rot) {
        case 0:
          x = rx;
          y = ry;
          break;
        case 1:
          x = ry;
          y = mapH - 1 - rx;
          break;
        case 2:
          x = mapW - 1 - rx;
          y = mapH - 1 - ry;
          break;
        case 3:
          x = mapW - 1 - ry;
          y = rx;
          break;
      }
      const index = y * mapW + x;
      const tileHeight = map.heights[index]!;
      const tileSlope = map.slope?.[index] ?? 0;
      const corners = terrainTileCorners(x, y, tileHeight, tileSlope);
      if (cutHeight === null || tileHeight <= cutHeight) {
        for (let corner = 0; corner < 4; corner++)
          project(
            corners[corner]!.x * TILE_UNITS,
            corners[corner]!.y * TILE_UNITS,
            corners[corner]!.height * Z_STEP,
            mapW,
            mapH,
            rot,
            projected[corner]!,
          );
        for (let t = 0; t < triangles.length; t++) {
          const triangle = triangles[t]!;
          const a = projected[triangle[0]]!;
          const b = projected[triangle[1]]!;
          const c = projected[triangle[2]]!;
          const ax = halfW + (a[0]! - camX) * zoom;
          const ay = halfH + (a[1]! - camY) * zoom;
          const bx = halfW + (b[0]! - camX) * zoom;
          const by = halfH + (b[1]! - camY) * zoom;
          const cx = halfW + (c[0]! - camX) * zoom;
          const cy = halfH + (c[1]! - camY) * zoom;
          if (!pointInTriangle(screenX, screenY, ax, ay, bx, by, cx, cy)) continue;
          if (bestSubDepth < 0 || (bestSubDepth === 0 && tileHeight > bestHeight)) {
            best = [x, y];
            bestSubDepth = 0;
            bestHeight = tileHeight;
          }
        }
      }
      for (let direction = 0; direction < 4; direction++) {
        if (!terrainEdgeFacesViewer(direction, rot)) continue;
        const face = terrainEdgeFace(
          corners,
          direction,
          neighborEdgeHeightsForPick(map, x, y, direction),
        );
        if (!face) continue;
        let topStart = face.start.height;
        let topEnd = face.end.height;
        if (cutHeight !== null) {
          if (face.bottomStart >= cutHeight && face.bottomEnd >= cutHeight) continue;
          topStart = Math.min(topStart, cutHeight);
          topEnd = Math.min(topEnd, cutHeight);
          if (topStart <= face.bottomStart && topEnd <= face.bottomEnd) continue;
        }
        project(
          face.start.x * TILE_UNITS,
          face.start.y * TILE_UNITS,
          topStart * Z_STEP,
          mapW,
          mapH,
          rot,
          cliffProj[0]!,
        );
        project(
          face.end.x * TILE_UNITS,
          face.end.y * TILE_UNITS,
          topEnd * Z_STEP,
          mapW,
          mapH,
          rot,
          cliffProj[1]!,
        );
        project(
          face.end.x * TILE_UNITS,
          face.end.y * TILE_UNITS,
          face.bottomEnd * Z_STEP,
          mapW,
          mapH,
          rot,
          cliffProj[2]!,
        );
        project(
          face.start.x * TILE_UNITS,
          face.start.y * TILE_UNITS,
          face.bottomStart * Z_STEP,
          mapW,
          mapH,
          rot,
          cliffProj[3]!,
        );
        const p0x = halfW + (cliffProj[0]![0]! - camX) * zoom;
        const p0y = halfH + (cliffProj[0]![1]! - camY) * zoom;
        const p1x = halfW + (cliffProj[1]![0]! - camX) * zoom;
        const p1y = halfH + (cliffProj[1]![1]! - camY) * zoom;
        const p2x = halfW + (cliffProj[2]![0]! - camX) * zoom;
        const p2y = halfH + (cliffProj[2]![1]! - camY) * zoom;
        const p3x = halfW + (cliffProj[3]![0]! - camX) * zoom;
        const p3y = halfH + (cliffProj[3]![1]! - camY) * zoom;
        if (
          !pointInTriangle(screenX, screenY, p0x, p0y, p1x, p1y, p2x, p2y) &&
          !pointInTriangle(screenX, screenY, p0x, p0y, p2x, p2y, p3x, p3y)
        )
          continue;
        if (bestSubDepth < 1 || (bestSubDepth === 1 && tileHeight > bestHeight)) {
          best = [x, y];
          bestSubDepth = 1;
          bestHeight = tileHeight;
        }
      }
    }
    if (best !== null) return best;
  }

  // When Cut-Away slices away terrain above cutHeight, clicking inside the exposed cut plane
  // still resolves to the tile at height = cutHeight so players can build/inspect inside hills.
  if (cutHeight !== null) {
    const [wx, wy] = screenToWorld(worldX, worldY, cutHeight, rot, map);
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    if (tx >= 0 && ty >= 0 && tx < mapW && ty < mapH && map.heights[ty * mapW + tx]! > cutHeight) {
      return [tx, ty];
    }
  }

  return null;
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(denominator) < 1e-9) return false;
  const a = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / denominator;
  if (a < -1e-7) return false;
  const b = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / denominator;
  if (b < -1e-7) return false;
  return 1 - a - b >= -1e-7;
}
