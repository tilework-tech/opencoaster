import { TERRAIN_EDGES, terrainAppearance } from './styles';
import {
  ElementType,
  MAX_HEIGHT,
  OWNED,
  PathFlag,
  SLOPE_DIR_SHIFT,
  TERRAIN_TYPES,
} from './tile-map';
import type { TileMap } from './tile-map';

/** Largest rectangle edge accepted by a single land command. */
export const MAX_EDIT_SIZE = 64;
/** The source's 2.50 charge per height unit, converted to one map height step. */
export const LAND_HEIGHT_STEP_COST_CENTS = 500;

/** Corner mask of the two high corners of a ramp rising toward `dir`. */
export function rampMask(dir: number): number {
  return (1 << ((dir + 1) & 3)) | (1 << ((dir + 2) & 3));
}

interface Scratch {
  tileStamp: Int32Array;
  touchedTiles: Int32Array;
  touchedCount: number;
  oldHeights: Uint8Array;
  oldSlopes: Uint8Array;
  initCorners: Uint8Array;
  curCorners: Uint8Array;
  op: number;
  stackVx: number[];
  stackVy: number[];
  stackH0: number[];
}

const scratchByMap = new WeakMap<TileMap, Scratch>();

function scratchFor(m: TileMap): Scratch {
  let s = scratchByMap.get(m);
  if (!s) {
    const tiles = m.width * m.height;
    s = {
      tileStamp: new Int32Array(tiles),
      touchedTiles: new Int32Array(tiles),
      touchedCount: 0,
      oldHeights: new Uint8Array(tiles),
      oldSlopes: new Uint8Array(tiles),
      initCorners: new Uint8Array(tiles * 4),
      curCorners: new Uint8Array(tiles * 4),
      op: 0,
      stackVx: [],
      stackVy: [],
      stackH0: [],
    };
    scratchByMap.set(m, s);
  }
  return s;
}

function begin(m: TileMap): Scratch {
  const s = scratchFor(m);
  s.op++;
  s.touchedCount = 0;
  return s;
}

/** Tile corner offsets: corner `c` is at vertex (x + CORNER_DX[c], y + CORNER_DY[c]). */
const CORNER_DX = [0, 1, 1, 0];
const CORNER_DY = [0, 0, 1, 1];

function touchTile(m: TileMap, s: Scratch, tile: number): void {
  if (s.tileStamp[tile] === s.op) return;
  s.tileStamp[tile] = s.op;
  s.touchedTiles[s.touchedCount++] = tile;
  const h = m.heights[tile]!;
  const mask = m.slope[tile]!;
  s.oldHeights[tile] = h;
  s.oldSlopes[tile] = mask;
  const o = tile * 4;
  const c0 = h + (mask & 1);
  const c1 = h + ((mask >> 1) & 1);
  const c2 = h + ((mask >> 2) & 1);
  const c3 = h + ((mask >> 3) & 1);
  s.initCorners[o] = c0;
  s.initCorners[o + 1] = c1;
  s.initCorners[o + 2] = c2;
  s.initCorners[o + 3] = c3;
  s.curCorners[o] = c0;
  s.curCorners[o + 1] = c1;
  s.curCorners[o + 2] = c2;
  s.curCorners[o + 3] = c3;
}

function initialCorner(m: TileMap, s: Scratch, tile: number, c: number): number {
  if (s.tileStamp[tile] === s.op) return s.initCorners[tile * 4 + c]!;
  return m.heights[tile]! + ((m.slope[tile]! >> c) & 1);
}

function currentCorner(m: TileMap, s: Scratch, tile: number, c: number): number {
  if (s.tileStamp[tile] === s.op) return s.curCorners[tile * 4 + c]!;
  return m.heights[tile]! + ((m.slope[tile]! >> c) & 1);
}

function resolveSheetH0(
  m: TileMap,
  s: Scratch,
  vx: number,
  vy: number,
  sheetHeight?: number,
): number {
  if (sheetHeight !== undefined) return sheetHeight;
  let first = -1;
  let uniform = true;
  const fallback = m.vertexHeights[m.vertexIndex(vx, vy)]!;
  let hasFallback = false;
  for (let c = 0; c < 4; c++) {
    const tx = vx - CORNER_DX[c]!;
    const ty = vy - CORNER_DY[c]!;
    if (!m.inBounds(tx, ty)) continue;
    const h = initialCorner(m, s, m.index(tx, ty), c);
    if (first < 0) first = h;
    else if (h !== first) uniform = false;
    if (h === fallback) hasFallback = true;
  }
  if (first < 0) return -1;
  return uniform ? first : hasFallback ? fallback : first;
}

function setSheetHeight(
  m: TileMap,
  s: Scratch,
  vx: number,
  vy: number,
  h0: number,
  value: number,
  up: boolean,
): boolean {
  let moved = false;
  for (let c = 0; c < 4; c++) {
    const tx = vx - CORNER_DX[c]!;
    const ty = vy - CORNER_DY[c]!;
    if (!m.inBounds(tx, ty)) continue;
    const tile = m.index(tx, ty);
    if (initialCorner(m, s, tile, c) !== h0) continue;
    const cur = currentCorner(m, s, tile, c);
    if (up ? cur >= value : cur <= value) continue;
    touchTile(m, s, tile);
    s.curCorners[tile * 4 + c] = value;
    moved = true;
  }
  return moved;
}

/**
 * Moves a vertex sheet `(vx, vy, h0)` to `target` (only upward when `up`, else only downward) and
 * drags continuously connected neighbours so no moved tile spans more than one level. Pre-existing
 * sheer vertical discontinuities (where incident tiles meet `(vx, vy)` at different initial corner
 * heights) act as hard boundaries and are never crossed or clobbered.
 */
function moveVertex(
  m: TileMap,
  s: Scratch,
  vx: number,
  vy: number,
  target: number,
  up: boolean,
  sheetHeight?: number,
) {
  const t = Math.max(0, Math.min(MAX_HEIGHT, target));
  const h0 = resolveSheetH0(m, s, vx, vy, sheetHeight);
  if (h0 < 0) return;
  if (!setSheetHeight(m, s, vx, vy, h0, t, up)) return;
  const stackVx = s.stackVx;
  const stackVy = s.stackVy;
  const stackH0 = s.stackH0;
  stackVx.length = 0;
  stackVy.length = 0;
  stackH0.length = 0;
  stackVx.push(vx);
  stackVy.push(vy);
  stackH0.push(h0);
  while (stackVx.length > 0) {
    const ux = stackVx.pop()!;
    const uy = stackVy.pop()!;
    const uh0 = stackH0.pop()!;
    let uVal = -1;
    for (let c = 0; c < 4; c++) {
      const tx = ux - CORNER_DX[c]!;
      const ty = uy - CORNER_DY[c]!;
      if (!m.inBounds(tx, ty)) continue;
      const tile = m.index(tx, ty);
      if (initialCorner(m, s, tile, c) === uh0) {
        uVal = currentCorner(m, s, tile, c);
        break;
      }
    }
    if (uVal < 0) continue;
    const limit = up ? uVal - 1 : uVal + 1;
    for (let c = 0; c < 4; c++) {
      const tx = ux - CORNER_DX[c]!;
      const ty = uy - CORNER_DY[c]!;
      if (!m.inBounds(tx, ty)) continue;
      const tile = m.index(tx, ty);
      if (initialCorner(m, s, tile, c) !== uh0) continue;
      for (let c2 = 0; c2 < 4; c2++) {
        if (c2 === c) continue;
        const nh0 = initialCorner(m, s, tile, c2);
        const nVal = currentCorner(m, s, tile, c2);
        if (up ? nVal < limit : nVal > limit) {
          const nx = tx + CORNER_DX[c2]!;
          const ny = ty + CORNER_DY[c2]!;
          if (setSheetHeight(m, s, nx, ny, nh0, limit, up)) {
            stackVx.push(nx);
            stackVy.push(ny);
            stackH0.push(nh0);
          }
        }
      }
    }
  }
}

/** True when an element can coexist with the current ground of its tile. */
function elementFitsGround(m: TileMap, i: number, e: number): boolean {
  const base = m.heights[i];
  const eb = m.elBase[e];
  if (m.elType[e] === ElementType.Path) {
    const top = base + (m.slope[i] !== 0 ? 1 : 0);
    if (eb >= top) return true;
    const f = m.elFlags[e];
    return (
      eb === base &&
      (f & PathFlag.Sloped) !== 0 &&
      (m.slope[i] & ~rampMask((f & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT)) === 0
    );
  }
  return m.elClear[e] <= base || eb >= base;
}

export function tileFitsGround(m: TileMap, i: number): boolean {
  for (let e = m.firstElement(i); e >= 0; e = m.nextElement(e)) {
    if (!elementFitsGround(m, i, e)) return false;
  }
  return true;
}

/** Syncs `vertexHeights` wherever all incident tiles agree on their shared corner height. */
function syncAgreedVertices(m: TileMap, tiles: readonly number[]): Array<[number, number]> {
  const saved: Array<[number, number]> = [];
  if (tiles.length === 0) return saved;
  const touchedVertices = new Set<number>();
  const w = m.width;
  const w1 = w + 1;
  for (const tile of tiles) {
    const tx = tile % w;
    const ty = (tile / w) | 0;
    for (let c = 0; c < 4; c++) {
      touchedVertices.add((ty + CORNER_DY[c]!) * w1 + (tx + CORNER_DX[c]!));
    }
  }
  for (const v of touchedVertices) {
    const vx = v % w1;
    const vy = (v / w1) | 0;
    let agreed = -1;
    let matches = true;
    for (let c = 0; c < 4; c++) {
      const tx = vx - CORNER_DX[c]!;
      const ty = vy - CORNER_DY[c]!;
      if (!m.inBounds(tx, ty)) continue;
      const ch = m.cornerHeight(tx, ty, c);
      if (agreed < 0) agreed = ch;
      else if (agreed !== ch) {
        matches = false;
        break;
      }
    }
    if (matches && agreed >= 0 && m.vertexHeights[v] !== agreed) {
      saved.push([v, m.vertexHeights[v]!]);
      m.vertexHeights[v] = agreed;
    }
  }
  return saved;
}

interface FlushedEdit {
  tiles: number[];
  beforeHeights: number[];
  beforeSlopes: number[];
  changedVertices: number[];
  beforeVertices: number[];
  deltas: number[];
  units: number;
  savedVertices: Array<[number, number]>;
}

/** Commits scratch corner heights onto only the tiles that actually changed and syncs agreed vertices. */
function flushScratch(m: TileMap, s: Scratch): FlushedEdit {
  const tiles: number[] = [];
  const beforeHeights: number[] = [];
  const beforeSlopes: number[] = [];
  const changedVertices: number[] = [];
  const beforeVertices: number[] = [];
  const deltas: number[] = [];
  let units = 0;
  const seenSheets = new Set<number>();
  const w = m.width;
  const w1 = w + 1;

  for (let k = 0; k < s.touchedCount; k++) {
    const tile = s.touchedTiles[k]!;
    const o = tile * 4;
    const c0 = s.curCorners[o]!;
    const c1 = s.curCorners[o + 1]!;
    const c2 = s.curCorners[o + 2]!;
    const c3 = s.curCorners[o + 3]!;
    let base = c0;
    if (c1 < base) base = c1;
    if (c2 < base) base = c2;
    if (c3 < base) base = c3;
    const mask =
      (c0 > base ? 1 : 0) | (c1 > base ? 2 : 0) | (c2 > base ? 4 : 0) | (c3 > base ? 8 : 0);
    const oldH = s.oldHeights[tile]!;
    const oldS = s.oldSlopes[tile]!;
    if (base === oldH && mask === oldS) continue;
    tiles.push(tile);
    beforeHeights.push(oldH);
    beforeSlopes.push(oldS);
    m.setTileElevation(tile, base, mask);

    const tx = tile % w;
    const ty = (tile / w) | 0;
    for (let c = 0; c < 4; c++) {
      const h0 = s.initCorners[o + c]!;
      const h1 = s.curCorners[o + c]!;
      if (h0 === h1) continue;
      const v = (ty + CORNER_DY[c]!) * w1 + (tx + CORNER_DX[c]!);
      const sheetKey = v * 32 + h0;
      if (seenSheets.has(sheetKey)) continue;
      seenSheets.add(sheetKey);
      changedVertices.push(v);
      beforeVertices.push(h0);
      deltas.push(h1 - h0);
      units += Math.abs(h1 - h0);
    }
  }

  const savedVertices = syncAgreedVertices(m, tiles);
  return {
    tiles,
    beforeHeights,
    beforeSlopes,
    changedVertices,
    beforeVertices,
    deltas,
    units,
    savedVertices,
  };
}

function rollbackFlushed(m: TileMap, flushed: FlushedEdit, revision?: number): void {
  for (const [v, old] of flushed.savedVertices) m.vertexHeights[v] = old;
  for (let k = 0; k < flushed.tiles.length; k++) {
    m.setTileElevation(flushed.tiles[k]!, flushed.beforeHeights[k]!, flushed.beforeSlopes[k]!);
  }
  if (revision !== undefined) m.revision = revision;
}

/** Refreshes derived tile data; rolls the whole edit back if an element would be buried. */
function commit(m: TileMap, s: Scratch): boolean {
  if (s.touchedCount === 0) return false;
  const flushed = flushScratch(m, s);
  if (flushed.tiles.length === 0) return false;
  for (const tile of flushed.tiles) {
    if (!tileFitsGround(m, tile)) {
      rollbackFlushed(m, flushed);
      return false;
    }
  }
  return true;
}

function rectOwned(m: TileMap, x: number, y: number, w: number, h: number): boolean {
  if (w < 1 || h < 1 || w > MAX_EDIT_SIZE || h > MAX_EDIT_SIZE) return false;
  if (!m.inBounds(x, y) || !m.inBounds(x + w - 1, y + h - 1)) return false;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      if ((m.ownership[m.index(tx, ty)] & OWNED) === 0) return false;
    }
  }
  return true;
}

function tileExtremeHeight(m: TileMap, index: number, up: boolean): number {
  return m.heights[index] + (!up && m.slope[index] !== 0 ? 1 : 0);
}

function shiftLand(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  corner: number | undefined,
  up: boolean,
): boolean {
  if (!rectOwned(m, x, y, w, h)) return false;
  const s = begin(m);
  const step = up ? 1 : -1;
  if (corner !== undefined) {
    if (w !== 1 || h !== 1 || !(corner >= 0 && corner < 4)) return false;
    const vx = x + CORNER_DX[corner];
    const vy = y + CORNER_DY[corner];
    const h0 = initialCorner(m, s, m.index(x, y), corner);
    moveVertex(m, s, vx, vy, h0 + step, up, h0);
    return commit(m, s);
  }
  let extreme = up ? MAX_HEIGHT : 0;
  for (let ty = y; ty < y + h; ty++)
    for (let tx = x; tx < x + w; tx++) {
      const index = m.index(tx, ty);
      const height = tileExtremeHeight(m, index, up);
      extreme = up ? Math.min(extreme, height) : Math.max(extreme, height);
    }
  const seen = new Set<number>();
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const index = m.index(tx, ty);
      if (tileExtremeHeight(m, index, up) !== extreme) continue;
      for (let c = 0; c < 4; c++) {
        const vx = tx + CORNER_DX[c];
        const vy = ty + CORNER_DY[c];
        const h0 = initialCorner(m, s, index, c);
        const key = m.vertexIndex(vx, vy) * 32 + h0;
        if (seen.has(key)) continue;
        seen.add(key);
        moveVertex(m, s, vx, vy, h0 + step, up, h0);
      }
    }
  }
  return commit(m, s);
}

/** Moves a vertex sheet one way and drags connected neighbours so every moved tile keeps spanning at most one level. */
export type VertexMover = (
  vx: number,
  vy: number,
  target: number,
  up: boolean,
  sheetHeight?: number,
) => void;

/** A terrain edit already applied to the map; `rollback` restores the previous heights. */
export interface TerrainEdit {
  /** Vertex indexes (`TileMap.vertexIndex`) whose sheet height ended up different. */
  changed: Int32Array;
  /** Height levels of `changed` before the edit. */
  before: Uint8Array;
  /** Signed height delta per entry of `changed`. */
  deltas: Int8Array;
  /** Tile indexes whose height or slope ended up different. */
  tiles: Int32Array;
  /** Base heights of `tiles` before the edit. */
  beforeHeights: Uint8Array;
  /** Slope masks of `tiles` before the edit. */
  beforeSlopes: Uint8Array;
  /** Total height-level steps moved across changed sheet vertices. */
  units: number;
  rollback(): void;
}

/**
 * Applies vertex moves without validating the elements above the ground; the caller decides
 * whether the result is acceptable and calls `rollback` when it is not.
 */
export function editTerrain(m: TileMap, apply: (move: VertexMover) => void): TerrainEdit {
  const s = begin(m);
  const revision = m.revision;
  apply((vx, vy, target, up, sheetHeight) => moveVertex(m, s, vx, vy, target, up, sheetHeight));
  const flushed = flushScratch(m, s);
  return {
    changed: Int32Array.from(flushed.changedVertices),
    before: Uint8Array.from(flushed.beforeVertices),
    deltas: Int8Array.from(flushed.deltas),
    tiles: Int32Array.from(flushed.tiles),
    beforeHeights: Uint8Array.from(flushed.beforeHeights),
    beforeSlopes: Uint8Array.from(flushed.beforeSlopes),
    units: flushed.units,
    rollback() {
      rollbackFlushed(m, flushed, revision);
    },
  };
}

export interface LandEditPlan {
  succeeds: boolean;
  costCents: number;
  affectedTiles: Uint8Array;
}

function planEdit(m: TileMap, apply: (move: VertexMover) => void): LandEditPlan {
  const edit = editTerrain(m, apply);
  const affectedTiles = new Uint8Array(m.width * m.height);
  let succeeds = edit.tiles.length > 0;
  if (succeeds) {
    for (const tile of edit.tiles) {
      if (!tileFitsGround(m, tile)) {
        succeeds = false;
        break;
      }
      affectedTiles[tile] = 1;
    }
  }
  edit.rollback();
  return {
    succeeds,
    costCents: succeeds ? edit.units * LAND_HEIGHT_STEP_COST_CENTS : 0,
    affectedTiles: succeeds ? affectedTiles : new Uint8Array(m.width * m.height),
  };
}

/** Plans exact changed vertices and affected tiles for a raise or lower command. */
export function planLandEdit(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  up: boolean,
  corner?: number,
): LandEditPlan {
  if (!rectOwned(m, x, y, w, h))
    return { succeeds: false, costCents: 0, affectedTiles: new Uint8Array(m.width * m.height) };
  if (corner !== undefined && (w !== 1 || h !== 1 || !(corner >= 0 && corner < 4)))
    return { succeeds: false, costCents: 0, affectedTiles: new Uint8Array(m.width * m.height) };
  const step = up ? 1 : -1;
  return planEdit(m, (move) => {
    if (corner !== undefined) {
      const vx = x + CORNER_DX[corner]!;
      const vy = y + CORNER_DY[corner]!;
      const h0 = m.cornerHeight(x, y, corner);
      move(vx, vy, h0 + step, up, h0);
      return;
    }
    let extreme = up ? MAX_HEIGHT : 0;
    for (let ty = y; ty < y + h; ty++)
      for (let tx = x; tx < x + w; tx++) {
        const index = m.index(tx, ty);
        const height = tileExtremeHeight(m, index, up);
        extreme = up ? Math.min(extreme, height) : Math.max(extreme, height);
      }
    const seen = new Set<number>();
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        const index = m.index(tx, ty);
        if (tileExtremeHeight(m, index, up) !== extreme) continue;
        for (let c = 0; c < 4; c++) {
          const vx = tx + CORNER_DX[c]!;
          const vy = ty + CORNER_DY[c]!;
          const h0 = m.cornerHeight(tx, ty, c);
          const key = m.vertexIndex(vx, vy) * 32 + h0;
          if (seen.has(key)) continue;
          seen.add(key);
          move(vx, vy, h0 + step, up, h0);
        }
      }
    }
  });
}

/** Returns the exact named cost for a terrain edit without leaving the map changed. */
export function landEditCostCents(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  up: boolean,
  corner?: number,
): number {
  return planLandEdit(m, x, y, w, h, up, corner).costCents;
}

/** A sheer per-tile terrain edit already applied to the map; `rollback` restores previous heights. */
export interface SheerTerrainEdit {
  /** Tile indexes whose height or slope ended up different. */
  tiles: Int32Array;
  /** Base heights of `tiles` before the edit. */
  beforeHeights: Uint8Array;
  /** Slope masks of `tiles` before the edit. */
  beforeSlopes: Uint8Array;
  /** Resulting flat base heights of `tiles` after the edit. */
  afterHeights: Uint8Array;
  /** Total height-level steps moved across changed tiles. */
  units: number;
  rollback(): void;
}

/**
 * Computes per-tile flat target heights for a sheer cliff raise, lower, or flatten edit.
 * Only tiles in `selected` are included; neighbouring tiles are never sloped.
 */
export function sheerLandTargets(
  m: TileMap,
  selected: Int32Array,
  action: 'raise' | 'lower' | 'flatten',
  anchorX?: number,
  anchorY?: number,
): Array<{ tile: number; height: number }> {
  if (selected.length === 0) return [];
  const targets: Array<{ tile: number; height: number }> = [];
  if (action === 'flatten') {
    const ax = anchorX ?? selected[0]! % m.width;
    const ay = anchorY ?? (selected[0]! / m.width) | 0;
    const level = m.inBounds(ax, ay) ? m.heights[m.index(ax, ay)]! : m.heights[selected[0]!]!;
    for (const tile of selected) {
      if (m.heights[tile] !== level || m.slope[tile] !== 0) targets.push({ tile, height: level });
    }
    return targets;
  }
  const up = action === 'raise';
  if (up) {
    let extreme = MAX_HEIGHT;
    for (const tile of selected) {
      const h = m.heights[tile]!;
      if (h < extreme) extreme = h;
    }
    if (extreme >= MAX_HEIGHT) return [];
    const next = Math.min(MAX_HEIGHT, extreme + 1);
    for (const tile of selected) {
      if (m.heights[tile] === extreme) targets.push({ tile, height: next });
    }
    return targets;
  }
  let extreme = 0;
  for (const tile of selected) {
    const top = m.heights[tile]! + (m.slope[tile]! !== 0 ? 1 : 0);
    if (top > extreme) extreme = top;
  }
  if (extreme <= 0) return [];
  for (const tile of selected) {
    const base = m.heights[tile]!;
    const sloped = m.slope[tile]! !== 0;
    const top = base + (sloped ? 1 : 0);
    if (top !== extreme) continue;
    const next = sloped ? base : Math.max(0, base - 1);
    targets.push({ tile, height: next });
  }
  return targets;
}

/**
 * Applies sheer per-tile elevation changes without dragging neighbouring vertices into ramps.
 * Keeps `vertexHeights` synced wherever all incident tiles agree on a shared vertex height.
 */
export function editSheerTerrain(
  m: TileMap,
  targets: ReadonlyArray<{ tile: number; height: number }>,
): SheerTerrainEdit {
  const revision = m.revision;
  const changedTiles: number[] = [];
  const beforeHeights: number[] = [];
  const beforeSlopes: number[] = [];
  const afterHeights: number[] = [];
  let units = 0;
  for (const { tile, height } of targets) {
    const next = Math.max(0, Math.min(MAX_HEIGHT, height));
    const oldHeight = m.heights[tile]!;
    const oldSlope = m.slope[tile]!;
    if (oldHeight === next && oldSlope === 0) continue;
    changedTiles.push(tile);
    beforeHeights.push(oldHeight);
    beforeSlopes.push(oldSlope);
    afterHeights.push(next);
    units += Math.max(1, Math.abs(next - oldHeight));
    m.setTileElevation(tile, next, 0);
  }
  const savedVertices = syncAgreedVertices(m, changedTiles);
  const tilesArr = Int32Array.from(changedTiles);
  const beforeH = Uint8Array.from(beforeHeights);
  const beforeS = Uint8Array.from(beforeSlopes);
  const afterH = Uint8Array.from(afterHeights);
  return {
    tiles: tilesArr,
    beforeHeights: beforeH,
    beforeSlopes: beforeS,
    afterHeights: afterH,
    units,
    rollback() {
      for (const [v, old] of savedVertices) m.vertexHeights[v] = old;
      for (let k = 0; k < tilesArr.length; k++) {
        m.setTileElevation(tilesArr[k]!, beforeH[k]!, beforeS[k]!);
      }
      m.revision = revision;
    },
  };
}

/** Raises a rectangle of owned tiles one level (or one corner of a single tile). */
export function raiseLand(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  corner?: number,
  sheer = false,
): boolean {
  if (sheer && corner === undefined) {
    if (!rectOwned(m, x, y, w, h)) return false;
    const selected: number[] = [];
    for (let ty = y; ty < y + h; ty++)
      for (let tx = x; tx < x + w; tx++) selected.push(m.index(tx, ty));
    const edit = editSheerTerrain(m, sheerLandTargets(m, Int32Array.from(selected), 'raise'));
    if (edit.tiles.length === 0) return false;
    for (const tile of edit.tiles) {
      if (!tileFitsGround(m, tile)) {
        edit.rollback();
        return false;
      }
    }
    return true;
  }
  return shiftLand(m, x, y, w, h, corner, true);
}

export function lowerLand(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  corner?: number,
  sheer = false,
): boolean {
  if (sheer && corner === undefined) {
    if (!rectOwned(m, x, y, w, h)) return false;
    const selected: number[] = [];
    for (let ty = y; ty < y + h; ty++)
      for (let tx = x; tx < x + w; tx++) selected.push(m.index(tx, ty));
    const edit = editSheerTerrain(m, sheerLandTargets(m, Int32Array.from(selected), 'lower'));
    if (edit.tiles.length === 0) return false;
    for (const tile of edit.tiles) {
      if (!tileFitsGround(m, tile)) {
        edit.rollback();
        return false;
      }
    }
    return true;
  }
  return shiftLand(m, x, y, w, h, corner, false);
}

/** Makes a tile flat at `level` (smoothing connected neighbours); ignores ownership. */
export function setTileHeight(m: TileMap, x: number, y: number, level: number): boolean {
  if (!m.inBounds(x, y)) return false;
  const s = begin(m);
  const t = Math.max(0, Math.min(MAX_HEIGHT, level));
  const tile = m.index(x, y);
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 0; c < 4; c++) {
      const vx = x + CORNER_DX[c]!;
      const vy = y + CORNER_DY[c]!;
      const h0 = initialCorner(m, s, tile, c);
      const cur = currentCorner(m, s, tile, c);
      if (pass === 0 ? cur > t : cur < t) moveVertex(m, s, vx, vy, t, pass === 1, h0);
    }
  }
  return commit(m, s);
}

/** Plans an absolute height edit, requiring ownership and pricing each changed height unit. */
export function planSetTileHeight(m: TileMap, x: number, y: number, level: number): LandEditPlan {
  if (!rectOwned(m, x, y, 1, 1))
    return { succeeds: false, costCents: 0, affectedTiles: new Uint8Array(m.width * m.height) };
  const t = Math.max(0, Math.min(MAX_HEIGHT, level));
  return planEdit(m, (move) => {
    const corners = [0, 1, 2, 3].map((c) => m.cornerHeight(x, y, c));
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < 4; c++) {
        const vx = x + CORNER_DX[c]!;
        const vy = y + CORNER_DY[c]!;
        const h0 = corners[c]!;
        if (pass === 0 ? h0 > t : h0 < t) move(vx, vy, t, pass === 1, h0);
      }
    }
  });
}

/** Sets the water level over owned tiles; refuses to submerge a path. */
export function setWaterLevel(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  level: number,
): boolean {
  if (!rectOwned(m, x, y, w, h)) return false;
  const lv = Math.max(0, Math.min(MAX_HEIGHT, level));
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const i = m.index(tx, ty);
      for (let e = m.firstElement(i); e >= 0; e = m.nextElement(e)) {
        if (m.elType[e] === ElementType.Path && m.elBase[e] < lv) return false;
      }
    }
  }
  let changed = false;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const i = m.index(tx, ty);
      if (m.waterLevel[i] === lv) continue;
      m.waterLevel[i] = lv;
      m.refreshTileSurface(i);
      changed = true;
    }
  }
  return changed;
}

export function canPaintLandAppearance(surface?: number, edge?: number): boolean {
  return (
    (surface !== undefined || edge !== undefined) &&
    (surface === undefined || TERRAIN_TYPES.includes(surface)) &&
    (edge === undefined || (Number.isInteger(edge) && TERRAIN_EDGES[edge] !== undefined))
  );
}

/** Changes owned tiles' terrain material and optionally their visible cliff edge style. */
export function paintLand(
  m: TileMap,
  x: number,
  y: number,
  w: number,
  h: number,
  surface?: number,
  edge?: number,
): boolean {
  if (!canPaintLandAppearance(surface, edge) || !rectOwned(m, x, y, w, h)) return false;
  let changed = false;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const i = m.index(tx, ty);
      const appearance = terrainAppearance(surface, m.terrain[i]!, edge);
      if (m.terrain[i] === appearance) continue;
      m.terrain[i] = appearance;
      m.refreshTileSurface(i);
      changed = true;
    }
  }
  return changed;
}

/**
 * Lowers vertices until every tile spans at most one level; used after bulk edits such as
 * terrain generation. The result is the highest feasible surface below the input.
 */
export function relaxTerrain(m: TileMap): void {
  const w1 = m.width + 1;
  const h1 = m.height + 1;
  const vh = m.vertexHeights;
  let changed = true;
  while (changed) {
    changed = false;
    for (let vy = 0; vy < h1; vy++) {
      for (let vx = 0; vx < w1; vx++) {
        const v = vy * w1 + vx;
        let limit = vh[v];
        for (let dy = -1; dy <= 1; dy++) {
          const ny = vy + dy;
          if (ny < 0 || ny >= h1) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = vx + dx;
            if (nx < 0 || nx >= w1) continue;
            const l = vh[ny * w1 + nx] + 1;
            if (l < limit) limit = l;
          }
        }
        if (limit < vh[v]) {
          vh[v] = limit;
          changed = true;
        }
      }
    }
  }
  for (let i = 0; i < m.heights.length; i++) m.refreshTile(i);
}
