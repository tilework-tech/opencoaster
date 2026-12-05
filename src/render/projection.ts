import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { terrainMeshTriangles, terrainTileCorners } from './terrain-geometry';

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

/** Returns the last terrain surface under a viewport-local point in painter order. */
export function pickTile(
  screenX: number,
  screenY: number,
  map: { width: number; height: number; heights: Uint8Array; slope?: Uint8Array },
  camera: { x: number; y: number; zoom: number; rotation: Rotation },
  viewport: { width: number; height: number },
): [number, number] | null {
  if (!Number.isFinite(camera.zoom) || camera.zoom <= 0) return null;

  const worldX = camera.x + (screenX - viewport.width / 2) / camera.zoom;
  const worldY = camera.y + (screenY - viewport.height / 2) / camera.zoom;
  const axisX = worldX / (TILE_W / 2);
  const axisY = worldY / (TILE_H / 2) - 1;
  const centerRx = (axisX + axisY) / 2;
  const centerRy = (axisY - axisX) / 2;
  const [viewW, viewH] = viewSize(map.width, map.height, camera.rotation);
  const estimatedRx = Math.round(centerRx);
  const estimatedRy = Math.round(centerRy);
  let selected: [number, number] | null = null;
  let selectedDepth = Number.NEGATIVE_INFINITY;
  const projected = [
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

  // Elevation can shift the projected tile vertically by at most half the 31-level map range,
  // while isometric X = (rx - ry) * (TILE_W / 2) is invariant to height so only tiles within
  // |(rx - ry) - axisX| <= 1.05 can overlap screenX.
  const minRy = Math.max(0, estimatedRy - 16);
  const maxRy = Math.min(viewH - 1, estimatedRy + 16);
  for (let ry = minRy; ry <= maxRy; ry++) {
    const minRx = Math.max(0, estimatedRx - 16, Math.floor(ry + axisX - 1.05));
    const maxRx = Math.min(viewW - 1, estimatedRx + 16, Math.ceil(ry + axisX + 1.05));
    for (let rx = minRx; rx <= maxRx; rx++) {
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
      const depth = 2 * (rx + ry) - map.heights[index]!;
      if (depth < selectedDepth) continue;
      const corners = terrainTileCorners(x, y, map.heights[index]!, map.slope?.[index] ?? 0);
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
        selected = [x, y];
        selectedDepth = depth;
      }
    }
  }

  return selected;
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
