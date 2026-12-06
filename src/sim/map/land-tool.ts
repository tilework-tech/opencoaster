import { terrainAppearance } from './styles';
import type { World } from '../core/world';
import { exceedsHeightCap, landscapingForbidden, treesProtected } from '../scenario/restrictions';
import { TRACK_Z_STEP, Z_STEP } from '../core/constants';
import { rideOccupiedTiles } from '../rides/ride-footprint';
import { isMazeWallScenery } from '../rides/maze-store';
import { defaultRideHeight, isModularTowerRide } from '../rides/observation-tower';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import { liftLandingLevel } from '../rides/special-courses';
import { PIECES_BY_ID } from '../track/catalog';
import { rotateTile } from '../track/construction';
import { ElementType, MAX_HEIGHT, OWNED, PathFlag, SLOPE_DIR_SHIFT } from './tile-map';
import type { TileMap } from './tile-map';
import {
  canPaintLandAppearance,
  editSheerTerrain,
  editTerrain,
  LAND_HEIGHT_STEP_COST_CENTS,
  MAX_EDIT_SIZE,
  paintLand,
  rampMask,
  sheerLandTargets,
} from './land';
import type { SheerTerrainEdit, TerrainEdit, VertexMover } from './land';
import { isTreeScenery, SCENERY_BY_ID, sceneryTileSupportLevel } from './scenery';
import type { SceneryItem } from './scenery';
import { firstOccupancyBlocker, worldOccupancies } from './occupancy';
import { BOARDING_CLEARANCE_WORLD, RIDE_CLEARANCE_WORLD } from './occupancy-constants';

export const enum LandAction {
  Raise = 0,
  Lower = 1,
  Flatten = 2,
  Smooth = 3,
  Paint = 4,
}

/** Outcome of a land edit; codes are shared with the UI feedback channel. */
export const enum LandResult {
  Ok = 0,
  OutOfBounds = 1,
  NotOwned = 2,
  NoChange = 3,
  TooHigh = 4,
  TooLow = 5,
  RideInTheWay = 6,
  EntranceInTheWay = 7,
  ObjectInTheWay = 8,
  PathInTheWay = 9,
  InsufficientFunds = 10,
  InvalidEdit = 11,
  /** Water would flow over the bank of the selection onto open ground. */
  WaterSpills = 12,
  /** Water would meet a lake whose surface is higher. */
  WaterLevelClash = 13,
  /** The scenario forbids changing land and water. */
  LandscapingForbidden = 14,
  /** The scenario forbids removing trees, and the edit would remove one. */
  TreesProtected = 15,
  /** Lowering the ground would leave standing construction above the scenario's height cap. */
  HeightLimit = 16,
}

export interface LandEdit {
  action: LandAction;
  /** Top-left tile and size of the selected square. */
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Corner mask (bit c = corner c) for a single-tile raise or lower: one bit is a corner, two
   * adjacent bits an edge. Omitted or 0b1111 selects the whole tile.
   */
  corners?: number;
  /** Tile whose height a flatten levels to; defaults to the selection's first tile. */
  anchorX?: number;
  anchorY?: number;
  /** When true, raise/lower/flatten moves only the selected tiles straight up/down with sheer vertical cliffs. */
  sheer?: boolean;
  material?: number;
  edge?: number;
}

export interface LandPlan {
  result: LandResult;
  /** Tile index the refusal points at, or -1. */
  subject: number;
  /** Total price: terrain plus scenery removal. */
  costCents: number;
  /** Vertex indexes (`TileMap.vertexIndex`) that change height. */
  vertices: Int32Array;
  /** Signed height change per entry of `vertices`. */
  deltas: Int8Array;
  /** Tile indexes with any corner that changes. */
  tiles: Int32Array;
  /** Selected tiles that are owned, whether or not the edit succeeds. */
  selected: Int32Array;
  /** Resulting flat base height per tile in `tiles` for sheer cliff edits. */
  tileHeights?: Uint8Array;
}

const CORNER_DX = [0, 1, 1, 0];
const CORNER_DY = [0, 0, 1, 1];
const NO_TILES: Int32Array<ArrayBuffer> = new Int32Array(0);

function refuse(result: LandResult, subject = -1, selected = NO_TILES): LandPlan {
  return {
    result,
    subject,
    costCents: 0,
    vertices: NO_TILES,
    deltas: new Int8Array(0),
    tiles: NO_TILES,
    selected,
  };
}

/** Owned tiles of a selected square, or why there are none. */
export function ownedSelection(
  m: TileMap,
  e: Pick<LandEdit, 'x' | 'y' | 'width' | 'height'>,
): Int32Array<ArrayBuffer> | LandResult {
  const { x, y, width, height } = e;
  if (![x, y, width, height].every(Number.isInteger)) return LandResult.InvalidEdit;
  if (width < 1 || height < 1 || width > MAX_EDIT_SIZE || height > MAX_EDIT_SIZE)
    return LandResult.InvalidEdit;
  const out: number[] = [];
  let inside = false;
  for (let ty = y; ty < y + height; ty++) {
    for (let tx = x; tx < x + width; tx++) {
      if (!m.inBounds(tx, ty)) continue;
      inside = true;
      const i = m.index(tx, ty);
      if ((m.ownership[i] & OWNED) !== 0) out.push(i);
    }
  }
  if (!inside) return LandResult.OutOfBounds;
  if (out.length === 0) return LandResult.NotOwned;
  return Int32Array.from(out);
}

function cornerMask(e: LandEdit): number {
  const mask = (e.corners ?? 0b1111) & 0b1111;
  return e.width === 1 && e.height === 1 && mask !== 0 ? mask : 0b1111;
}

function tileExtreme(m: TileMap, i: number, up: boolean): number {
  return m.heights[i] + (!up && m.slope[i] !== 0 ? 1 : 0);
}

/** Moves the selected vertices as the action describes. */
function applyAction(m: TileMap, e: LandEdit, tiles: Int32Array, move: VertexMover): void {
  const w = m.width;
  const vertexOf = (tile: number, c: number): [number, number] => [
    (tile % w) + CORNER_DX[c],
    ((tile / w) | 0) + CORNER_DY[c],
  ];
  if (e.action === LandAction.Raise || e.action === LandAction.Lower) {
    const up = e.action === LandAction.Raise;
    const mask = cornerMask(e);
    if (mask !== 0b1111) {
      for (let c = 0; c < 4; c++) {
        if (!(mask & (1 << c))) continue;
        const [vx, vy] = vertexOf(tiles[0], c);
        move(vx, vy, m.vertexHeights[m.vertexIndex(vx, vy)] + (up ? 1 : -1), up);
      }
      return;
    }
    let extreme = up ? MAX_HEIGHT + 2 : -1;
    for (const tile of tiles) {
      const h = tileExtreme(m, tile, up);
      extreme = up ? Math.min(extreme, h) : Math.max(extreme, h);
    }
    const seen = new Set<number>();
    for (const tile of tiles) {
      if (tileExtreme(m, tile, up) !== extreme) continue;
      for (let c = 0; c < 4; c++) {
        const [vx, vy] = vertexOf(tile, c);
        const v = m.vertexIndex(vx, vy);
        if (seen.has(v)) continue;
        seen.add(v);
        move(vx, vy, m.vertexHeights[v] + (up ? 1 : -1), up);
      }
    }
    return;
  }
  const vertices = new Map<number, [number, number]>();
  for (const tile of tiles)
    for (let c = 0; c < 4; c++) {
      const [vx, vy] = vertexOf(tile, c);
      vertices.set(m.vertexIndex(vx, vy), [vx, vy]);
    }
  if (e.action === LandAction.Flatten) {
    const ax = e.anchorX ?? tiles[0] % w;
    const ay = e.anchorY ?? (tiles[0] / w) | 0;
    const level = m.inBounds(ax, ay) ? m.heights[m.index(ax, ay)] : m.heights[tiles[0]];
    for (const [vx, vy] of vertices.values())
      if (m.vertexHeights[m.vertexIndex(vx, vy)] > level) move(vx, vy, level, false);
    for (const [vx, vy] of vertices.values())
      if (m.vertexHeights[m.vertexIndex(vx, vy)] < level) move(vx, vy, level, true);
    return;
  }
  const targets: Array<[number, number, number]> = [];
  for (const [vx, vy] of vertices.values()) {
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = vx + dx;
        const ny = vy + dy;
        if (nx < 0 || ny < 0 || nx > m.width || ny > m.height) continue;
        sum += m.vertexHeights[m.vertexIndex(nx, ny)];
        n++;
      }
    targets.push([vx, vy, Math.floor((2 * sum + n) / (2 * n))]);
  }
  for (const [vx, vy, target] of targets) {
    const current = m.vertexHeights[m.vertexIndex(vx, vy)];
    if (target !== current) move(vx, vy, target, target > current);
  }
}

function affectedTiles(m: TileMap, vertices: Int32Array): Int32Array {
  const w1 = m.width + 1;
  const mask = new Uint8Array(m.width * m.height);
  for (const v of vertices) {
    const vx = v % w1;
    const vy = (v / w1) | 0;
    for (let ty = vy - 1; ty <= vy; ty++)
      for (let tx = vx - 1; tx <= vx; tx++) if (m.inBounds(tx, ty)) mask[m.index(tx, ty)] = 1;
  }
  const out: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) out.push(i);
  return Int32Array.from(out);
}

/**
 * First tile among `tiles` where the proposed edit (or a water flood when `flood` is true)
 * collides with a ride, stall, ride entrance or exit, track piece, or the park entrance.
 *
 * For land edits (`flood = false`), lowering terrain beneath above-ground track, stations, flat
 * rides, stalls, facilities, mazes, or ride entrances/exits is allowed so structures remain
 * standing at their stored elevation on automatic scaffolding; raising terrain into or above them,
 * modifying terrain over underground/tunnel track, or changing land at the park entrance is still
 * refused.
 */
export function structureConflict(
  w: World,
  tiles: Int32Array,
  oldTop: Map<number, number>,
  flood = false,
): LandPlan | null {
  const m = w.map;
  const flagged = new Uint8Array(m.width * m.height);
  for (const t of tiles) flagged[t] = 1;
  const hit = (result: LandResult, tile: number): LandPlan => refuse(result, tile);
  const tileNewTop = (t: number): number => m.heights[t]! + (m.slope[t]! !== 0 ? 1 : 0);
  if (m.inBounds(w.park.entranceX, w.park.entranceY)) {
    const t = m.index(w.park.entranceX, w.park.entranceY);
    if (flagged[t]) return hit(LandResult.EntranceInTheWay, t);
  }
  const ride = w.rides.cols;
  for (let slot = 0; slot < w.rides.count; slot++) {
    const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
    if (!def) continue;
    const rideId = w.rides.slotToId[slot]!;
    const base = ride.baseLevel[slot]!;
    for (const [x, y] of rideOccupiedTiles(w, slot)) {
      if (!m.inBounds(x, y)) continue;
      const t = m.index(x, y);
      if (!flagged[t]) continue;
      if (flood || tileNewTop(t) > base) return hit(LandResult.RideInTheWay, t);
    }
    const isShop = def.category === 'stall' || def.category === 'facility';
    if (!isShop) {
      if (ride.entrancePlaced[slot] && m.inBounds(ride.entranceX[slot], ride.entranceY[slot])) {
        const t = m.index(ride.entranceX[slot], ride.entranceY[slot]);
        if (flagged[t]) {
          const entLevel = liftLandingLevel(w, rideId, false) ?? ride.entranceBaseLevel[slot]!;
          if (flood || tileNewTop(t) > entLevel) return hit(LandResult.EntranceInTheWay, t);
        }
      }
      if (ride.exitPlaced[slot] && m.inBounds(ride.exitX[slot], ride.exitY[slot])) {
        const t = m.index(ride.exitX[slot], ride.exitY[slot]);
        if (flagged[t]) {
          const extLevel = liftLandingLevel(w, rideId, true) ?? ride.exitBaseLevel[slot]!;
          if (flood || tileNewTop(t) > extLevel) return hit(LandResult.EntranceInTheWay, t);
        }
      }
    }
  }
  const pieces = w.track.pieces;
  for (let s = 0; s < pieces.count; s++) {
    const piece = PIECES_BY_ID[pieces.cols.pieceType[s]];
    for (const cell of piece.footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, pieces.cols.dir[s]);
      const x = pieces.cols.x[s] + rx;
      const y = pieces.cols.y[s] + ry;
      if (!m.inBounds(x, y)) continue;
      const t = m.index(x, y);
      if (!flagged[t]) continue;
      const pieceBase = pieces.cols.z[s]! * TRACK_Z_STEP + cell.zMin;
      const prevTop = oldTop.get(t) ?? 0;
      const newTop = tileNewTop(t);
      if (flood) {
        const top = Math.max(prevTop, newTop);
        if (pieceBase <= (top + 2) * Z_STEP) return hit(LandResult.RideInTheWay, t);
      } else {
        // Underground/tunnel track cannot have terrain above it modified (burying or exposing it).
        if (pieceBase < prevTop * Z_STEP) return hit(LandResult.RideInTheWay, t);
        // Raising terrain into or within clearance of track is refused; lowering beneath it is allowed.
        if (newTop > prevTop && pieceBase <= (newTop + 2) * Z_STEP)
          return hit(LandResult.RideInTheWay, t);
      }
    }
  }
  return null;
}

/** Elements of changed tiles: what must go, or what blocks the edit. */
function elementEffects(
  w: World,
  tiles: Int32Array,
  oldBase: Map<number, number>,
  oldSlopes: Map<number, number>,
): {
  block: LandPlan | null;
  scenery: Array<[number, number]>;
  sceneryCents: number;
} {
  const m = w.map;
  const keepTrees = treesProtected(w);
  const scenery: Array<[number, number]> = [];
  let sceneryCents = 0;
  for (const tile of tiles) {
    const base = m.heights[tile]!;
    const top = base + Number(m.slope[tile] !== 0);
    const tx = tile % m.width;
    const ty = (tile / m.width) | 0;
    for (let e = m.firstElement(tile); e >= 0; e = m.nextElement(e)) {
      const type = m.elType[e];
      if (type === ElementType.SmallScenery) {
        const item = m.elData[e] as SceneryItem;
        const definition = SCENERY_BY_ID[item];
        if (isMazeWallScenery(item)) {
          if (m.elBase[e]! < top)
            return { block: refuse(LandResult.RideInTheWay, tile), scenery, sceneryCents };
          if (exceedsHeightCap(w, tile, m.elClear[e]! * Z_STEP))
            return { block: refuse(LandResult.HeightLimit, tile), scenery, sceneryCents };
          continue;
        }
        if (
          (definition?.edgeWall || definition?.roof) &&
          m.elBase[e]! >
            sceneryTileSupportLevel(
              definition,
              oldBase.get(tile) ?? base,
              oldSlopes.get(tile) ?? m.slope[tile]!,
              m.elFlags[e]!,
            )
        ) {
          if (exceedsHeightCap(w, tile, m.elClear[e]! * Z_STEP))
            return { block: refuse(LandResult.HeightLimit, tile), scenery, sceneryCents };
          continue;
        }
        if (keepTrees && isTreeScenery(item))
          return { block: refuse(LandResult.TreesProtected, tile), scenery, sceneryCents };
        scenery.push([tile, e]);
        sceneryCents += definition?.removalPriceCents ?? 0;
      } else if (type === ElementType.Path) {
        const sloped = (m.elFlags[e]! & PathFlag.Sloped) !== 0;
        const slopeDir = (m.elFlags[e]! & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
        const slopeMask = sloped ? rampMask(slopeDir) : 0;
        for (let c = 0; c < 4; c++) {
          const pathCorner = m.elBase[e]! + ((slopeMask & (1 << c)) !== 0 ? 1 : 0);
          if (m.cornerHeight(tx, ty, c) > pathCorner) {
            return { block: refuse(LandResult.PathInTheWay, tile), scenery, sceneryCents };
          }
        }
        // Keep the footpath at its current elBase[e] so lowering terrain bridges it with supports.
      } else if (type === ElementType.LargeScenery) {
        const item = m.elData[e] as SceneryItem;
        if (m.elBase[e]! < top || isTreeScenery(item)) {
          return { block: refuse(LandResult.ObjectInTheWay, tile), scenery, sceneryCents };
        }
        if (exceedsHeightCap(w, tile, m.elClear[e]! * Z_STEP)) {
          return { block: refuse(LandResult.HeightLimit, tile), scenery, sceneryCents };
        }
      } else {
        return { block: refuse(LandResult.ObjectInTheWay, tile), scenery, sceneryCents };
      }
    }
  }
  return { block: null, scenery, sceneryCents };
}

/**
 * First of `tiles` where a raised footpath, track piece, large scenery, flat ride, stall, or
 * boarding hut would stand more than the scenario's height cap above `groundAt(tile)`, or -1.
 */
export function capBreachTile(
  w: World,
  tiles: ArrayLike<number>,
  groundAt: (tile: number) => number,
  keepsPath: (tile: number, element: number) => boolean = () => false,
): number {
  const cap = w.scenario.restrictions.maxConstructionHeight;
  if (cap === undefined || tiles.length === 0) return -1;
  const m = w.map;
  const above = (tile: number, top: number) => top > (groundAt(tile) + cap) * Z_STEP;
  const affected = new Set<number>();
  for (let k = 0; k < tiles.length; k++) affected.add(tiles[k]!);
  for (const tile of affected)
    for (let e = m.firstElement(tile); e >= 0; e = m.nextElement(e)) {
      if (m.elType[e] === ElementType.Path && !keepsPath(tile, e)) {
        const top = m.elBase[e]! + ((m.elFlags[e]! & PathFlag.Sloped) !== 0 ? 1 : 0);
        if (above(tile, top * Z_STEP)) return tile;
      } else if (m.elType[e] === ElementType.LargeScenery) {
        if (above(tile, m.elClear[e]! * Z_STEP)) return tile;
      }
    }
  const cols = w.track.pieces.cols;
  for (let slot = 0; slot < w.track.pieces.count; slot++) {
    const base = cols.z[slot]! * TRACK_Z_STEP;
    for (const cell of PIECES_BY_ID[cols.pieceType[slot]!].footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, cols.dir[slot]!);
      const x = cols.x[slot]! + rx;
      const y = cols.y[slot]! + ry;
      if (!m.inBounds(x, y)) continue;
      const tile = m.index(x, y);
      if (affected.has(tile) && above(tile, base + cell.zMax)) return tile;
    }
  }
  const rides = w.rides.cols;
  for (let slot = 0; slot < w.rides.count; slot++) {
    const type = rides.typeId[slot] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;
    const rideId = w.rides.slotToId[slot]!;
    if (!def.usesTrack) {
      const height = isModularTowerRide(type)
        ? (rides.towerHeight[slot] || defaultRideHeight(type)) * Z_STEP
        : (def.clearanceWorld ?? RIDE_CLEARANCE_WORLD);
      const topWorld = rides.baseLevel[slot]! * Z_STEP + height;
      for (const [x, y] of rideOccupiedTiles(w, slot)) {
        if (!m.inBounds(x, y)) continue;
        const tile = m.index(x, y);
        if (affected.has(tile) && above(tile, topWorld)) return tile;
      }
    }
    const isShop = def.category === 'stall' || def.category === 'facility';
    if (!isShop) {
      if (
        rides.entrancePlaced[slot] &&
        m.inBounds(rides.entranceX[slot]!, rides.entranceY[slot]!)
      ) {
        const tile = m.index(rides.entranceX[slot]!, rides.entranceY[slot]!);
        const entLevel = liftLandingLevel(w, rideId, false) ?? rides.entranceBaseLevel[slot]!;
        if (affected.has(tile) && above(tile, entLevel * Z_STEP + BOARDING_CLEARANCE_WORLD))
          return tile;
      }
      if (rides.exitPlaced[slot] && m.inBounds(rides.exitX[slot]!, rides.exitY[slot]!)) {
        const tile = m.index(rides.exitX[slot]!, rides.exitY[slot]!);
        const extLevel = liftLandingLevel(w, rideId, true) ?? rides.exitBaseLevel[slot]!;
        if (affected.has(tile) && above(tile, extLevel * Z_STEP + BOARDING_CLEARANCE_WORLD))
          return tile;
      }
    }
  }
  return -1;
}

function evaluate(w: World, e: LandEdit, commit: boolean): LandPlan {
  const m = w.map;
  if (landscapingForbidden(w)) return refuse(LandResult.LandscapingForbidden);
  const selected = ownedSelection(m, e);
  if (typeof selected === 'number') return refuse(selected);
  if (e.action === LandAction.Paint) {
    const { material, edge, x, y, width, height } = e;
    if (!canPaintLandAppearance(material, edge))
      return refuse(LandResult.InvalidEdit, -1, selected);
    if (!m.inBounds(x, y) || !m.inBounds(x + width - 1, y + height - 1))
      return refuse(LandResult.OutOfBounds, -1, selected);
    if (selected.length !== width * height) return refuse(LandResult.NotOwned, -1, selected);
    const tiles = selected.filter(
      (tile) => m.terrain[tile] !== terrainAppearance(material, m.terrain[tile]!, edge),
    );
    if (tiles.length === 0) return refuse(LandResult.NoChange, -1, selected);
    if (commit) paintLand(m, x, y, width, height, material, edge);
    return { ...refuse(LandResult.Ok, -1, selected), tiles };
  }
  const useSheer =
    e.sheer === true &&
    (e.action === LandAction.Flatten ||
      ((e.action === LandAction.Raise || e.action === LandAction.Lower) &&
        cornerMask(e) === 0b1111));
  let edited: TerrainEdit | null = null;
  let sheerEdit: SheerTerrainEdit | null = null;
  if (useSheer) {
    const mode =
      e.action === LandAction.Raise ? 'raise' : e.action === LandAction.Lower ? 'lower' : 'flatten';
    sheerEdit = editSheerTerrain(m, sheerLandTargets(m, selected, mode, e.anchorX, e.anchorY));
  } else {
    edited = editTerrain(m, (move) => applyAction(m, e, selected, move));
  }
  const rollback = () => {
    sheerEdit?.rollback();
    edited?.rollback();
  };
  const fail = (plan: LandPlan): LandPlan => {
    rollback();
    return { ...plan, selected };
  };
  if (sheerEdit ? sheerEdit.tiles.length === 0 : edited!.changed.length === 0) {
    rollback();
    const up = e.action === LandAction.Raise;
    const down = e.action === LandAction.Lower;
    return refuse(
      up ? LandResult.TooHigh : down ? LandResult.TooLow : LandResult.NoChange,
      -1,
      selected,
    );
  }
  const tiles = sheerEdit ? sheerEdit.tiles : affectedTiles(m, edited!.changed);
  const oldBase = new Map<number, number>();
  const oldSlopes = new Map<number, number>();
  const oldTop = new Map<number, number>();
  if (sheerEdit) {
    for (let k = 0; k < sheerEdit.tiles.length; k++) {
      const t = sheerEdit.tiles[k]!;
      const low = sheerEdit.beforeHeights[k]!;
      const slope = sheerEdit.beforeSlopes[k]!;
      oldBase.set(t, low);
      oldSlopes.set(t, slope);
      oldTop.set(t, low + Number(slope !== 0));
    }
  } else {
    // Heights of affected tiles before the edit, recovered from the vertices that moved.
    const w1 = m.width + 1;
    const beforeVertex = new Map<number, number>();
    edited!.changed.forEach((v, k) => beforeVertex.set(v, edited!.before[k]));
    for (const t of tiles) {
      const o = ((t / m.width) | 0) * w1 + (t % m.width);
      const corners = [o, o + 1, o + 1 + w1, o + w1].map(
        (v) => beforeVertex.get(v) ?? m.vertexHeights[v],
      );
      const low = Math.min(...corners);
      oldBase.set(t, low);
      const slope = corners.reduce((mask, z, corner) => (z > low ? mask | (1 << corner) : mask), 0);
      oldSlopes.set(t, slope);
      oldTop.set(t, low + Number(slope !== 0));
    }
  }
  const blocked = structureConflict(w, tiles, oldTop);
  if (blocked) return fail(blocked);
  const occupants = worldOccupancies(w);
  for (const tile of tiles) {
    const old = oldTop.get(tile) ?? m.heights[tile];
    const raisedTo = m.heights[tile] + (m.slope[tile] !== 0 ? 1 : 0);
    if (raisedTo <= old) continue;
    const blocker = firstOccupancyBlocker(
      [
        {
          tileX: tile % m.width,
          tileY: (tile / m.width) | 0,
          base: old * Z_STEP,
          clearance: raisedTo * Z_STEP,
          kind: 'terrain',
          name: 'Raised terrain',
        },
      ],
      occupants,
    );
    if (blocker) {
      const result =
        blocker.kind === 'path' || blocker.kind === 'queue'
          ? LandResult.PathInTheWay
          : blocker.kind === 'rideEntrance' ||
              blocker.kind === 'rideExit' ||
              blocker.kind === 'parkEntrance'
            ? LandResult.EntranceInTheWay
            : blocker.kind === 'track' ||
                blocker.kind === 'station' ||
                blocker.kind === 'flatRide' ||
                blocker.kind === 'facility'
              ? LandResult.RideInTheWay
              : LandResult.ObjectInTheWay;
      return fail(refuse(result, tile));
    }
  }
  const effects = elementEffects(w, tiles, oldBase, oldSlopes);
  if (effects.block) return fail(effects.block);
  const breach = capBreachTile(w, tiles, (t) => Math.max(m.heights[t]!, m.waterLevel[t]!));
  if (breach >= 0) return fail(refuse(LandResult.HeightLimit, breach));
  let units = 0;
  if (sheerEdit) {
    units = sheerEdit.units;
  } else {
    edited!.changed.forEach((v, k) => {
      units += Math.abs(m.vertexHeights[v] - edited!.before[k]);
    });
  }
  const costCents = units * LAND_HEIGHT_STEP_COST_CENTS + effects.sceneryCents;
  const plan: LandPlan = {
    result: LandResult.Ok,
    subject: -1,
    costCents,
    vertices: sheerEdit ? NO_TILES : edited!.changed,
    deltas: sheerEdit
      ? new Int8Array(0)
      : Int8Array.from(edited!.changed, (v, k) => m.vertexHeights[v] - edited!.before[k]),
    tiles,
    selected,
    ...(sheerEdit ? { tileHeights: sheerEdit.afterHeights } : {}),
  };
  if (w.economy.cash < costCents) return fail({ ...plan, result: LandResult.InsufficientFunds });
  if (!commit) {
    rollback();
    return plan;
  }
  for (const [tile, element] of effects.scenery) m.removeElement(tile, element);
  for (const t of tiles) m.refreshTileSurface(t);
  return plan;
}

/** Evaluates a land edit against the whole world and leaves the world unchanged. */
export function planLand(w: World, e: LandEdit): LandPlan {
  return evaluate(w, e, false);
}

/** Applies a land edit when it is allowed and affordable; the caller charges `costCents`. */
export function applyLand(w: World, e: LandEdit): LandPlan {
  return evaluate(w, e, true);
}
