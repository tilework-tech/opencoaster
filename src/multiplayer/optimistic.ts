import type { Command } from '../sim/core/commands';
import { TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import {
  editSheerTerrain,
  editTerrain,
  paintLand,
  setTileHeight,
  setWaterLevel,
  sheerLandTargets,
  tileFitsGround,
} from '../sim/map/land';
import { ownedSelection } from '../sim/map/land-tool';
import {
  PATH_CLEARANCE,
  PathAddition,
  PathResult,
  pathAlreadyPlaced,
  placePathOutcome,
  planPathPlacement,
  queueLinks,
  recomputePathEdges,
  removePath,
  setPathAddition,
  withDragLinks,
} from '../sim/map/paths';
import type { PathPlacement } from '../sim/map/paths';
import type { PathPiecePreview, ScenerySpot } from '../sim/map/map-commands';
import { firstOccupancyBlocker } from '../sim/map/occupancy';
import type { OccupancyVolume } from '../sim/map/occupancy';
import {
  isRideOnlyScenery,
  isWallScenery,
  placeScenery,
  planSceneryPlacement,
  removeScenery,
  SCENERY_BY_ID,
  SceneryResult,
  sceneryFootprint,
  sceneryObjectCells,
} from '../sim/map/scenery';
import type { SceneryItem } from '../sim/map/scenery';
import { canBrushScenery, MAX_SCENERY_BRUSH_TILES } from '../sim/map/scenery-brush';
import type { SceneryBrush, SceneryBrushPreview } from '../sim/map/scenery-brush';
import {
  DIR_DX,
  DIR_DY,
  EDGE_CORNERS,
  ElementType,
  MAX_HEIGHT,
  OWNED,
  PATH_COST_CENTS,
  PathFlag,
  PathStyle,
  RIGHTS_OWNED,
  SALE_LAND,
  SALE_RIGHTS,
  Surface,
  TileMap,
  hasPathAddition,
} from '../sim/map/tile-map';
import { DEFAULT_MAZE_SIZE, isValidMazeSize } from '../sim/rides/maze-size';
import { DEFAULT_MAZE_WALL_STYLE } from '../sim/rides/maze-store';
import {
  defaultRideHeight,
  isValidRideHeight,
  isVariableHeightRide,
} from '../sim/rides/observation-tower';
import { rideBaseLevel, rideFootprintTiles } from '../sim/rides/ride-footprint';
import { isShopCategory } from '../sim/rides/ride-operations';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { FLOWER_BED, FLOWER_BED_COST_CENTS } from '../sim/staff/grounds';
import { sceneryResearchId } from '../sim/research/scenery-research';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { pieceExit } from '../sim/track/construction';
import { PieceMode } from '../sim/track/track-types';
import {
  BARRIER_CATALOG,
  BarrierId,
  barrierDefinition,
  barrierIsGate,
  newBarrierData,
  withGateState,
} from '../sim/zoo/barriers';
import type { BarrierAction } from '../sim/zoo/barrier-actions';
import { extractMapData } from '../worker/map-data';
import type { MapMessage } from '../worker/protocol';
import {
  encodeCursor,
  RIDE_INFO_STRIDE,
  RideFlag,
  RideInfo,
  SNAPSHOT_STRIDE,
  TRACK_LINK_STRIDE,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer, SnapshotMazeLayout } from '../worker/snapshot';
import { packTrackMetadata, trackDirection, trackPieceType } from '../worker/track-metadata';

export type OptimisticAudioCue = 'build' | 'place' | 'demolish';

export interface PendingOptimisticCommand {
  readonly id: number;
  readonly command: Command;
  readonly expires?: number;
}

export interface OptimisticProjection {
  map: MapMessage;
  snapshot: Snapshot;
  mapChanged: boolean;
  snapshotChanged: boolean;
  /** Audio cue for the most recently appended command if it made a predicted change. */
  lastCue: OptimisticAudioCue | null;
}

const CORNER_DX = [0, 1, 1, 0];
const CORNER_DY = [0, 0, 1, 1];
const OPTIMISTIC_RIDE_ID_OFFSET = 10_000;
const OPTIMISTIC_TRACK_ID_OFFSET = 100_000;

export function isOptimisticCommand(command: Command): boolean {
  switch (command.type) {
    case 'placePath':
    case 'placePathRun':
    case 'removePath':
    case 'setPathAddition':
    case 'placeScenery':
    case 'sceneryBrush':
    case 'removeScenery':
    case 'clearScenery':
    case 'setFlowerBed':
    case 'raiseLand':
    case 'lowerLand':
    case 'flattenLand':
    case 'smoothLand':
    case 'setTileHeight':
    case 'paintLand':
    case 'setWater':
    case 'raiseWater':
    case 'lowerWater':
    case 'buyLand':
    case 'placeTrack':
    case 'completeCircuit':
    case 'removeTrack':
    case 'createRide':
    case 'placeRideEntrance':
    case 'placeRideExit':
    case 'demolishRide':
      return true;
    case 'zoo':
      return (
        command.action.type === 'placeBarrier' ||
        command.action.type === 'removeBarrier' ||
        command.action.type === 'setGate'
      );
    default:
      return false;
  }
}

export function optimisticAudioCue(command: Command): OptimisticAudioCue {
  switch (command.type) {
    case 'clearScenery':
    case 'demolishRide':
    case 'removePath':
    case 'removeScenery':
    case 'removeTrack':
      return 'demolish';
    case 'setPathAddition':
      return command.addition === PathAddition.None ? 'demolish' : 'place';
    case 'sceneryBrush':
    case 'placeScenery':
    case 'placeRideEntrance':
    case 'placeRideExit':
      return 'place';
    case 'zoo':
      return command.action.type === 'removeBarrier' ? 'demolish' : 'place';
    default:
      return 'build';
  }
}

/**
 * Reconstructs a standalone `TileMap` from a replicated `MapMessage` without mutating the source.
 * Used only while optimistic guest commands are in flight.
 */
export function tileMapFromMessage(baseMap: MapMessage): TileMap {
  const { width, height } = baseMap;
  const tiles = width * height;
  const capacity = Math.max(64, tiles * 2, (baseMap.pathCount + baseMap.sceneryCount) * 2 + 256);
  const map = new TileMap(width, height, capacity);
  map.heights.set(baseMap.heights);
  map.slope.set(baseMap.slope);
  map.terrain.set(baseMap.terrain);
  map.waterLevel.set(baseMap.waterLevel);
  map.ownership.set(baseMap.ownership);

  const w1 = width + 1;
  const vh = map.vertexHeights;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const h = baseMap.heights[idx]!;
      const s = baseMap.slope[idx]!;
      const o = y * w1 + x;
      vh[o] = h + (s & 1);
      vh[o + 1] = h + ((s >> 1) & 1);
      vh[o + 1 + w1] = h + ((s >> 2) & 1);
      vh[o + w1] = h + ((s >> 3) & 1);
    }
  }

  const paths = baseMap.pathElements;
  for (let i = 0; i < baseMap.pathCount; i++) {
    const o = i * 6;
    const x = paths[o]!;
    const y = paths[o + 1]!;
    if (!map.inBounds(x, y)) continue;
    const base = paths[o + 2]!;
    const flags = paths[o + 3]!;
    const data = paths[o + 4]!;
    const style = paths[o + 5]!;
    const clear = base + PATH_CLEARANCE + (flags & PathFlag.Sloped ? 1 : 0);
    const e = map.addElement(map.index(x, y), ElementType.Path, base, clear, flags, data);
    if (e >= 0) map.pathStyle[e] = style;
  }

  const scenery = baseMap.sceneryElements;
  const signs = baseMap.scenerySignText;
  for (let i = 0; i < baseMap.sceneryCount; i++) {
    const o = i * 5;
    const x = scenery[o]!;
    const y = scenery[o + 1]!;
    if (!map.inBounds(x, y)) continue;
    const base = scenery[o + 2]!;
    const flags = scenery[o + 3]!;
    const data = scenery[o + 4]!;
    if (data < 0) {
      const barrierData = -data - 1;
      const def = barrierDefinition(barrierData);
      const clear = base + (def?.height ?? 2);
      map.addElement(map.index(x, y), ElementType.Wall, base, clear, flags, barrierData);
    } else {
      const item = data as SceneryItem;
      const def = SCENERY_BY_ID[item];
      const rot = flags & 3;
      const cells = def ? sceneryFootprint(def, rot) : ([[0, 0]] as const);
      const type = cells.length > 1 ? ElementType.LargeScenery : ElementType.SmallScenery;
      const clear = base + Math.max(1, def?.height ?? 1);
      for (const [ordinal, [dx, dy]] of cells.entries()) {
        const tx = x + dx;
        const ty = y + dy;
        if (!map.inBounds(tx, ty)) continue;
        const cellFlags = rot | (ordinal << 2);
        const e = map.addElement(map.index(tx, ty), type, base, clear, cellFlags, item);
        if (ordinal === 0 && e >= 0 && signs && signs[i] !== undefined) {
          map.scenerySignText.set(e, signs[i]!);
        }
      }
    }
  }

  map.surface.set(baseMap.surface);
  map.revision = 0;
  return map;
}

function findBarrier(map: TileMap, tile: number, edge: number): number {
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.Wall &&
      (map.elFlags[e] & 3) === edge &&
      barrierDefinition(map.elData[e])
    ) {
      return e;
    }
  }
  return -1;
}

function existingBarrierAt(map: TileMap, tile: number, edge: number) {
  const element = findBarrier(map, tile, edge);
  if (element >= 0) return { tile, element, edge };
  const owner = map.neighbor(tile, edge);
  if (owner < 0) return null;
  const opposite = findBarrier(map, owner, edge ^ 2);
  return opposite < 0 ? null : { tile: owner, element: opposite, edge: edge ^ 2 };
}

function applyOptimisticBarrier(map: TileMap, action: BarrierAction): boolean {
  if (
    action.type === 'renameExhibit' ||
    action.type === 'repairExhibitBarriers' ||
    action.type === 'deleteExhibit'
  )
    return false;
  const { x, y, edge } = action;
  if (!map.inBounds(x, y)) return false;
  const tile = map.index(x, y);

  const place = (
    targetTile: number,
    targetEdge: number,
    barrierId: number,
    gate: boolean,
    open: boolean,
    replacing?: { tile: number; element: number; edge: number },
  ): boolean => {
    const def = BARRIER_CATALOG[barrierId];
    if (!def || !map.canBuild(targetTile)) return false;
    const tx = targetTile % map.width;
    const ty = Math.floor(targetTile / map.width);
    const [a, b] = EDGE_CORNERS[targetEdge as 0 | 1 | 2 | 3]!;
    const h0 = map.cornerHeight(tx, ty, a);
    const h1 = map.cornerHeight(tx, ty, b);
    const base = Math.min(h0, h1);
    const clear = Math.max(h0, h1) + def.height;
    if (!replacing && map.wallOnEdge(targetTile, targetEdge, base, clear)) return false;
    const neighbor = map.neighbor(targetTile, targetEdge);
    if (neighbor >= 0 && map.wallOnEdge(neighbor, targetEdge ^ 2, base, clear)) return false;
    if (replacing) map.removeElement(replacing.tile, replacing.element);
    const added = map.addElement(
      targetTile,
      ElementType.Wall,
      base,
      clear,
      targetEdge | (map.slope[targetTile]! << 2),
      newBarrierData(def.id, gate, open),
    );
    return added >= 0;
  };

  const existing = existingBarrierAt(map, tile, edge);
  if (action.type === 'placeBarrier') {
    const def = BARRIER_CATALOG[action.barrierId];
    if (!def) return false;
    if (existing) {
      const data = map.elData[existing.element]!;
      const existingDef = barrierDefinition(data);
      const condition = (data >>> 8) & 0xff;
      if (!existingDef || (condition > 0 && existingDef.id === def.id)) return false;
      const keepGate = barrierIsGate(data) && !def.guestOnly && !def.walkThrough;
      const keepOpen = keepGate && (data & (1 << 17)) !== 0;
      return place(existing.tile, existing.edge, action.barrierId, keepGate, keepOpen, existing);
    }
    return place(tile, edge, action.barrierId, false, false);
  }
  if (!existing && action.type === 'setGate' && action.gate && !action.open) {
    const fallbackId =
      action.barrierId !== undefined &&
      action.barrierId !== BarrierId.Wood &&
      !BARRIER_CATALOG[action.barrierId]?.walkThrough
        ? action.barrierId
        : BarrierId.Concrete;
    return place(tile, edge, fallbackId, true, false);
  }
  if (!existing) return false;
  const { tile: owner, element } = existing;
  if (!map.canBuild(owner)) return false;
  const data = map.elData[element]!;
  if (action.type === 'removeBarrier') {
    map.removeElement(owner, element);
    return true;
  }
  if (action.gate && (barrierDefinition(data)?.guestOnly || barrierDefinition(data)?.walkThrough))
    return false;
  if (!action.gate && !barrierIsGate(data)) return false;
  const nextData = withGateState(data, action.gate, action.open);
  if (nextData === data) return false;
  map.setBarrierData(owner, element, nextData);
  return true;
}

function tileExtreme(map: TileMap, tile: number, up: boolean): number {
  return map.heights[tile]! + (!up && map.slope[tile]! !== 0 ? 1 : 0);
}

function applyOptimisticTerrain(
  map: TileMap,
  command: Extract<Command, { type: 'raiseLand' | 'lowerLand' | 'flattenLand' | 'smoothLand' }>,
): boolean {
  const tiles = ownedSelection(map, command);
  if (typeof tiles === 'number' || tiles.length === 0) return false;
  if (
    command.type !== 'smoothLand' &&
    command.sheer === true &&
    (command.type === 'flattenLand' ||
      command.width !== 1 ||
      command.height !== 1 ||
      ((command.corners ?? (command.corner !== undefined ? 1 << (command.corner & 3) : 0b1111)) &
        0b1111) ===
        0b1111)
  ) {
    const mode =
      command.type === 'raiseLand' ? 'raise' : command.type === 'lowerLand' ? 'lower' : 'flatten';
    const edit = editSheerTerrain(
      map,
      sheerLandTargets(
        map,
        tiles,
        mode,
        command.type === 'flattenLand' ? command.anchorX : undefined,
        command.type === 'flattenLand' ? command.anchorY : undefined,
      ),
    );
    if (edit.tiles.length === 0) return false;
    for (const tile of edit.tiles) {
      if (!tileFitsGround(map, tile)) {
        edit.rollback();
        return false;
      }
    }
    return true;
  }
  const w = map.width;
  const tileCoords = (tile: number): [number, number] => [tile % w, (tile / w) | 0];

  const edit = editTerrain(map, (move) => {
    if (command.type === 'raiseLand' || command.type === 'lowerLand') {
      const up = command.type === 'raiseLand';
      const rawMask =
        command.corners !== undefined
          ? command.corners & 0b1111
          : command.corner !== undefined
            ? 1 << (command.corner & 3)
            : 0b1111;
      const mask = command.width === 1 && command.height === 1 && rawMask !== 0 ? rawMask : 0b1111;
      if (mask !== 0b1111) {
        const [tx, ty] = tileCoords(tiles[0]!);
        for (let c = 0; c < 4; c++) {
          if (!(mask & (1 << c))) continue;
          const vx = tx + CORNER_DX[c]!;
          const vy = ty + CORNER_DY[c]!;
          const h0 = map.cornerHeight(tx, ty, c);
          move(vx, vy, h0 + (up ? 1 : -1), up, h0);
        }
        return;
      }
      let extreme = up ? MAX_HEIGHT + 2 : -1;
      for (const tile of tiles) {
        const h = tileExtreme(map, tile, up);
        extreme = up ? Math.min(extreme, h) : Math.max(extreme, h);
      }
      const seen = new Set<number>();
      for (const tile of tiles) {
        if (tileExtreme(map, tile, up) !== extreme) continue;
        const [tx, ty] = tileCoords(tile);
        for (let c = 0; c < 4; c++) {
          const vx = tx + CORNER_DX[c]!;
          const vy = ty + CORNER_DY[c]!;
          const h0 = map.cornerHeight(tx, ty, c);
          const key = map.vertexIndex(vx, vy) * 32 + h0;
          if (seen.has(key)) continue;
          seen.add(key);
          move(vx, vy, h0 + (up ? 1 : -1), up, h0);
        }
      }
      return;
    }

    const sheets = new Map<number, [number, number, number]>();
    for (const tile of tiles) {
      const [tx, ty] = tileCoords(tile);
      for (let c = 0; c < 4; c++) {
        const vx = tx + CORNER_DX[c]!;
        const vy = ty + CORNER_DY[c]!;
        const h0 = map.cornerHeight(tx, ty, c);
        sheets.set(map.vertexIndex(vx, vy) * 32 + h0, [vx, vy, h0]);
      }
    }
    if (command.type === 'flattenLand') {
      const ax = command.anchorX;
      const ay = command.anchorY;
      const level = map.inBounds(ax, ay)
        ? map.heights[map.index(ax, ay)]!
        : map.heights[tiles[0]!]!;
      for (const [vx, vy, h0] of sheets.values()) if (h0 > level) move(vx, vy, level, false, h0);
      for (const [vx, vy, h0] of sheets.values()) if (h0 < level) move(vx, vy, level, true, h0);
      return;
    }

    const targets: Array<[number, number, number, number]> = [];
    for (const [vx, vy, h0] of sheets.values()) {
      const neighborSum = new Map<number, number>();
      neighborSum.set(map.vertexIndex(vx, vy), h0);
      for (let ic = 0; ic < 4; ic++) {
        const itx = vx - CORNER_DX[ic]!;
        const ity = vy - CORNER_DY[ic]!;
        if (!map.inBounds(itx, ity)) continue;
        if (map.cornerHeight(itx, ity, ic) !== h0) continue;
        for (let c2 = 0; c2 < 4; c2++) {
          if (c2 === ic) continue;
          const nv = map.vertexIndex(itx + CORNER_DX[c2]!, ity + CORNER_DY[c2]!);
          if (!neighborSum.has(nv)) neighborSum.set(nv, map.cornerHeight(itx, ity, c2));
        }
      }
      let sum = 0;
      for (const val of neighborSum.values()) sum += val;
      const n = neighborSum.size;
      targets.push([vx, vy, h0, Math.floor((2 * sum + n) / (2 * n))]);
    }
    for (const [vx, vy, h0, target] of targets) {
      if (target !== h0) move(vx, vy, target, target > h0, h0);
    }
  });

  if (edit.tiles.length === 0) return false;
  for (const tile of edit.tiles) {
    if (!tileFitsGround(map, tile)) {
      edit.rollback();
      return false;
    }
  }
  return true;
}

function applyOptimisticClearScenery(
  map: TileMap,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  const tiles = ownedSelection(map, { x, y, width, height });
  if (typeof tiles === 'number' || tiles.length === 0) return false;
  const seenAnchors = new Set<number>();
  const seenWalls = new Set<number>();
  const toRemove: Array<ReadonlyArray<readonly [number, number]>> = [];
  const wallsToRemove: Array<readonly [number, number]> = [];
  const pathClear: number[] = [];
  for (const tile of tiles) {
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      const type = map.elType[e]!;
      if (type === ElementType.SmallScenery || type === ElementType.LargeScenery) {
        const item = map.elData[e] as SceneryItem;
        if (isRideOnlyScenery(item)) continue;
        const cells = sceneryObjectCells(map, tile, e);
        const anchor = cells[0]?.[1];
        if (anchor !== undefined && !seenAnchors.has(anchor)) {
          seenAnchors.add(anchor);
          toRemove.push(cells);
        }
      } else if (type === ElementType.Wall) {
        if (!seenWalls.has(e)) {
          seenWalls.add(e);
          wallsToRemove.push([tile, e]);
        }
      } else if (type === ElementType.Path && hasPathAddition(map.elFlags[e]!, map.elData[e]!)) {
        pathClear.push(tile);
      }
    }
    for (let dir = 0; dir < 4; dir++) {
      const nbr = map.neighbor(tile, dir);
      if (nbr < 0 || (map.ownership[nbr]! & OWNED) === 0) continue;
      const opposite = dir ^ 2;
      for (let e = map.firstElement(nbr); e >= 0; e = map.nextElement(e)) {
        if ((map.elFlags[e]! & 3) !== opposite) continue;
        const type = map.elType[e]!;
        if (type === ElementType.Wall) {
          if (!seenWalls.has(e)) {
            seenWalls.add(e);
            wallsToRemove.push([nbr, e]);
          }
        } else if (type === ElementType.SmallScenery) {
          const item = map.elData[e] as SceneryItem;
          if (!isWallScenery(item) || isRideOnlyScenery(item)) continue;
          if (!seenAnchors.has(e)) {
            seenAnchors.add(e);
            toRemove.push([[nbr, e]]);
          }
        }
      }
    }
  }
  if (toRemove.length === 0 && wallsToRemove.length === 0 && pathClear.length === 0) return false;
  for (const cells of toRemove) {
    for (const [tile, element] of cells) map.removeElement(tile, element);
  }
  for (const [tile, element] of wallsToRemove) map.removeElement(tile, element);
  for (const tile of pathClear) {
    setPathAddition(map, tile % map.width, (tile / map.width) | 0, PathAddition.None);
  }
  return true;
}

interface MutableSnapshotOverlay {
  rides: SnapshotLayer | null;
  rideInfo: Int32Array | null;
  tracks: SnapshotLayer | null;
  trackLinks: Int32Array | null;
  grounds: Uint8Array | null;
  buildable: Uint8Array | null;
  mazeLayouts: SnapshotMazeLayout[] | null;
}

function ensureGrounds(base: Snapshot, ov: MutableSnapshotOverlay): Uint8Array {
  if (!ov.grounds) ov.grounds = base.grounds.slice();
  return ov.grounds;
}

function ensureBuildable(base: Snapshot, ov: MutableSnapshotOverlay): Uint8Array {
  if (!ov.buildable) ov.buildable = base.buildable.slice();
  return ov.buildable;
}

function ensureRides(
  base: Snapshot,
  ov: MutableSnapshotOverlay,
  extraSlots = 0,
): { rides: SnapshotLayer; rideInfo: Int32Array } {
  const currentCount = ov.rides ? ov.rides.count : base.rides.count;
  const needed = currentCount + extraSlots;
  if (!ov.rides || !ov.rideInfo) {
    const cap = Math.max(needed, currentCount + 4);
    const data = new Int32Array(cap * SNAPSHOT_STRIDE);
    data.set(base.rides.data.subarray(0, currentCount * SNAPSHOT_STRIDE));
    const info = new Int32Array(cap * RIDE_INFO_STRIDE);
    info.set(base.rideInfo.subarray(0, currentCount * RIDE_INFO_STRIDE));
    ov.rides = { count: currentCount, data };
    ov.rideInfo = info;
  } else if (ov.rides.data.length < needed * SNAPSHOT_STRIDE) {
    const cap = Math.max(needed, ov.rides.count * 2);
    const nextData = new Int32Array(cap * SNAPSHOT_STRIDE);
    nextData.set(ov.rides.data.subarray(0, ov.rides.count * SNAPSHOT_STRIDE));
    const nextInfo = new Int32Array(cap * RIDE_INFO_STRIDE);
    nextInfo.set(ov.rideInfo.subarray(0, ov.rides.count * RIDE_INFO_STRIDE));
    ov.rides = { count: ov.rides.count, data: nextData };
    ov.rideInfo = nextInfo;
  }
  return { rides: ov.rides, rideInfo: ov.rideInfo };
}

function ensureTracks(
  base: Snapshot,
  ov: MutableSnapshotOverlay,
  extraSlots = 0,
): { tracks: SnapshotLayer; trackLinks: Int32Array } {
  const currentCount = ov.tracks ? ov.tracks.count : base.tracks.count;
  const needed = currentCount + extraSlots;
  if (!ov.tracks || !ov.trackLinks) {
    const cap = Math.max(needed, currentCount + 8);
    const data = new Int32Array(cap * SNAPSHOT_STRIDE);
    data.set(base.tracks.data.subarray(0, currentCount * SNAPSHOT_STRIDE));
    const links = new Int32Array(cap * TRACK_LINK_STRIDE);
    links.set(base.trackLinks.subarray(0, currentCount * TRACK_LINK_STRIDE));
    ov.tracks = { count: currentCount, data };
    ov.trackLinks = links;
  } else if (ov.tracks.data.length < needed * SNAPSHOT_STRIDE) {
    const cap = Math.max(needed, ov.tracks.count * 2);
    const nextData = new Int32Array(cap * SNAPSHOT_STRIDE);
    nextData.set(ov.tracks.data.subarray(0, ov.tracks.count * SNAPSHOT_STRIDE));
    const nextLinks = new Int32Array(cap * TRACK_LINK_STRIDE);
    nextLinks.set(ov.trackLinks.subarray(0, ov.tracks.count * TRACK_LINK_STRIDE));
    ov.tracks = { count: ov.tracks.count, data: nextData };
    ov.trackLinks = nextLinks;
  }
  return { tracks: ov.tracks, trackLinks: ov.trackLinks };
}

function findRideRow(rides: SnapshotLayer, rideInfo: Int32Array, rideId: number): number {
  for (let i = 0; i < rides.count; i++) {
    if (rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Id] === rideId) return i;
  }
  return -1;
}

function findRideTailTrackRow(
  tracks: SnapshotLayer,
  trackLinks: Int32Array,
  rideId: number,
): number {
  let tailRow = -1;
  for (let i = 0; i < tracks.count; i++) {
    const meta = tracks.data[i * SNAPSHOT_STRIDE + 3]!;
    if (meta >> 16 !== rideId) continue;
    const nextId = trackLinks[i * TRACK_LINK_STRIDE + 2]!;
    if (nextId < 0) tailRow = i;
  }
  return tailRow;
}

function updateRideCursorFromRow(
  rideInfo: Int32Array,
  rideRow: number,
  tracks: SnapshotLayer,
  rowIndex: number,
): void {
  const o = rideRow * RIDE_INFO_STRIDE;
  if (rowIndex < 0) {
    rideInfo[o + RideInfo.CursorX] = 0;
    rideInfo[o + RideInfo.CursorY] = 0;
    rideInfo[o + RideInfo.CursorZ] = 0;
    rideInfo[o + RideInfo.Cursor] = encodeCursor(false, 0, 0, 0);
    return;
  }
  const to = rowIndex * SNAPSHOT_STRIDE;
  const x = Math.floor(tracks.data[to]! / 256);
  const y = Math.floor(tracks.data[to + 1]! / 256);
  const z = Math.round(tracks.data[to + 2]! / TRACK_Z_STEP);
  const meta = tracks.data[to + 3]!;
  const pieceType = trackPieceType(meta);
  const dir = trackDirection(meta);
  const def = PIECES_BY_ID[pieceType];
  if (!def) return;
  const exit = pieceExit(pieceType, x, y, z, dir);
  rideInfo[o + RideInfo.CursorX] = exit.x;
  rideInfo[o + RideInfo.CursorY] = exit.y;
  rideInfo[o + RideInfo.CursorZ] = exit.z;
  rideInfo[o + RideInfo.Cursor] = encodeCursor(true, exit.dir, def.exitSlope, def.exitBank);
}

function buildInitialMazeLayout(
  map: TileMap,
  rideId: number,
  x: number,
  y: number,
  dir: number,
  mazeSize: number,
): SnapshotMazeLayout {
  const coords = rideFootprintTiles(RIDE_CATALOG[RideType.Maze], x, y, dir, mazeSize);
  const coordSet = new Set<number>();
  for (const [tx, ty] of coords) {
    if (map.inBounds(tx, ty)) coordSet.add(map.index(tx, ty));
  }
  const flat: number[] = [];
  for (const [tx, ty] of coords) {
    if (!map.inBounds(tx, ty)) continue;
    let mask = 0;
    for (let d = 0; d < 4; d++) {
      const nx = tx + DIR_DX[d]!;
      const ny = ty + DIR_DY[d]!;
      if (!map.inBounds(nx, ny) || !coordSet.has(map.index(nx, ny))) mask |= 1 << d;
    }
    flat.push(tx, ty, mask);
  }
  return { rideId, style: DEFAULT_MAZE_WALL_STYLE, tiles: flat };
}

function applyOptimisticTrackPiece(
  base: Snapshot,
  ov: MutableSnapshotOverlay,
  rideId: number,
  pieceType: number,
  x: number,
  y: number,
  z: number,
  dir: number,
  mode: number,
  tempPieceId: number,
): boolean {
  const def = PIECES_BY_ID[pieceType];
  if (!def) return false;
  const { rides, rideInfo } = ensureRides(base, ov);
  const rideRow = findRideRow(rides, rideInfo, rideId);
  if (rideRow < 0) return false;

  const { tracks, trackLinks } = ensureTracks(base, ov, 1);
  const prevTailRow = findRideTailTrackRow(tracks, trackLinks, rideId);
  const prevPieceId = prevTailRow >= 0 ? trackLinks[prevTailRow * TRACK_LINK_STRIDE]! : -1;

  const row = tracks.count++;
  const to = row * SNAPSHOT_STRIDE;
  tracks.data[to] = x * 256 + 128;
  tracks.data[to + 1] = y * 256 + 128;
  tracks.data[to + 2] = z * TRACK_Z_STEP;
  tracks.data[to + 3] = packTrackMetadata(pieceType, dir, mode, rideId);

  const lo = row * TRACK_LINK_STRIDE;
  trackLinks[lo] = tempPieceId;
  trackLinks[lo + 1] = prevPieceId;
  trackLinks[lo + 2] = -1;
  if (prevTailRow >= 0) {
    trackLinks[prevTailRow * TRACK_LINK_STRIDE + 2] = tempPieceId;
  }

  rideInfo[rideRow * RIDE_INFO_STRIDE + RideInfo.TrackPieces] =
    (rideInfo[rideRow * RIDE_INFO_STRIDE + RideInfo.TrackPieces] ?? 0) + 1;
  updateRideCursorFromRow(rideInfo, rideRow, tracks, row);
  return true;
}

/**
 * Projects a sequence of pending guest commands onto the authoritative host baseline `baseMap` and
 * `baseSnapshot`, returning a non-mutating overlay view ready for immediate rendering.
 */
export function projectOptimistic(
  baseMap: MapMessage,
  baseSnapshot: Snapshot,
  pending: readonly PendingOptimisticCommand[],
): OptimisticProjection {
  if (pending.length === 0) {
    return {
      map: baseMap,
      snapshot: baseSnapshot,
      mapChanged: false,
      snapshotChanged: false,
      lastCue: null,
    };
  }

  const map = tileMapFromMessage(baseMap);
  const ov: MutableSnapshotOverlay = {
    rides: null,
    rideInfo: null,
    tracks: null,
    trackLinks: null,
    grounds: null,
    buildable: null,
    mazeLayouts: null,
  };

  let mapChanged = false;
  let snapshotChanged = false;
  let lastCue: OptimisticAudioCue | null = null;

  for (let idx = 0; idx < pending.length; idx++) {
    const entry = pending[idx]!;
    const command = entry.command;
    const revBefore = map.revision;
    let cmdMapChanged = false;
    let cmdSnapChanged = false;

    switch (command.type) {
      case 'placePath': {
        if (placePathOutcome(map, command) === PathResult.Ok && map.revision !== revBefore) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'placePathRun': {
        for (const placement of withDragLinks(command.placements)) {
          placePathOutcome(map, placement);
        }
        if (map.revision !== revBefore) cmdMapChanged = true;
        break;
      }
      case 'removePath': {
        if (removePath(map, command)) cmdMapChanged = true;
        break;
      }
      case 'setPathAddition': {
        if (setPathAddition(map, command.x, command.y, command.addition)) cmdMapChanged = true;
        break;
      }
      case 'placeScenery': {
        if (
          placeScenery(
            map,
            command.x,
            command.y,
            command.item,
            command.rotation ?? 0,
            command.z,
            command.text,
          )
        ) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'sceneryBrush': {
        for (const { x, y } of command.brush.tiles) {
          if ('flowers' in command.brush) {
            if (!map.inBounds(x, y)) continue;
            const tile = map.index(x, y);
            if (!map.canBuild(tile)) continue;
            const grounds = ensureGrounds(baseSnapshot, ov);
            const next = command.brush.flowers ? FLOWER_BED : 0;
            if (grounds[tile] !== next) {
              grounds[tile] = next;
              cmdSnapChanged = true;
            }
          } else if (placeScenery(map, x, y, command.brush.item, command.brush.rotation)) {
            cmdMapChanged = true;
          }
        }
        break;
      }
      case 'removeScenery': {
        if (removeScenery(map, command.x, command.y, command.edge, false, command.z) !== null) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'clearScenery': {
        if (applyOptimisticClearScenery(map, command.x, command.y, command.width, command.height)) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'setFlowerBed': {
        if (map.inBounds(command.x, command.y)) {
          const tile = map.index(command.x, command.y);
          if (map.canBuild(tile)) {
            const grounds = ensureGrounds(baseSnapshot, ov);
            const next = command.enabled ? FLOWER_BED : 0;
            if (grounds[tile] !== next) {
              grounds[tile] = next;
              cmdSnapChanged = true;
            }
          }
        }
        break;
      }
      case 'zoo': {
        if (
          (command.action.type === 'placeBarrier' ||
            command.action.type === 'removeBarrier' ||
            command.action.type === 'setGate') &&
          applyOptimisticBarrier(map, command.action)
        ) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'raiseLand':
      case 'lowerLand':
      case 'flattenLand':
      case 'smoothLand': {
        if (applyOptimisticTerrain(map, command)) cmdMapChanged = true;
        break;
      }
      case 'setTileHeight': {
        if (
          map.inBounds(command.x, command.y) &&
          (map.ownership[map.index(command.x, command.y)]! & OWNED) !== 0 &&
          setTileHeight(map, command.x, command.y, command.height)
        ) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'paintLand': {
        if (
          paintLand(
            map,
            command.x,
            command.y,
            command.width,
            command.height,
            command.surface,
            command.edge,
          )
        ) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'setWater': {
        if (
          setWaterLevel(map, command.x, command.y, command.width, command.height, command.level)
        ) {
          cmdMapChanged = true;
        }
        break;
      }
      case 'raiseWater':
      case 'lowerWater': {
        const tiles = ownedSelection(map, command);
        if (typeof tiles !== 'number' && tiles.length > 0) {
          let level = command.type === 'raiseWater' ? MAX_HEIGHT : 0;
          for (const tile of tiles) {
            const cur = Math.max(map.heights[tile]!, map.waterLevel[tile]!);
            level = command.type === 'raiseWater' ? Math.min(level, cur) : Math.max(level, cur);
          }
          const nextLevel =
            command.type === 'raiseWater'
              ? Math.min(MAX_HEIGHT, level + 1)
              : Math.max(0, level - 1);
          if (setWaterLevel(map, command.x, command.y, command.width, command.height, nextLevel)) {
            cmdMapChanged = true;
          }
        }
        break;
      }
      case 'buyLand': {
        const sale = command.rights ? SALE_RIGHTS : SALE_LAND;
        const have = command.rights ? OWNED | RIGHTS_OWNED : OWNED;
        let bought = false;
        for (
          let ty = Math.max(0, command.y);
          ty < Math.min(map.height, command.y + command.height);
          ty++
        ) {
          for (
            let tx = Math.max(0, command.x);
            tx < Math.min(map.width, command.x + command.width);
            tx++
          ) {
            const tile = map.index(tx, ty);
            const o = map.ownership[tile]!;
            if (o & sale && !(o & have)) {
              map.ownership[tile] = (o & ~sale) | (command.rights ? RIGHTS_OWNED : OWNED);
              const buildable = ensureBuildable(baseSnapshot, ov);
              buildable[tile] = map.canBuild(tile) ? 1 : 0;
              bought = true;
            }
          }
        }
        if (bought) {
          map.revision++;
          cmdMapChanged = true;
          cmdSnapChanged = true;
        }
        break;
      }
      case 'createRide': {
        const def = RIDE_CATALOG[command.rideType];
        if (!def) break;
        const dir = (command.dir ?? 0) & 3;
        const mazeSize = command.mazeSize ?? DEFAULT_MAZE_SIZE;
        if (command.rideType === RideType.Maze && !isValidMazeSize(mazeSize)) break;
        const resolvedHeight = command.towerHeight ?? defaultRideHeight(command.rideType);
        if (
          isVariableHeightRide(command.rideType) &&
          !isValidRideHeight(command.rideType, resolvedHeight)
        ) {
          break;
        }
        const footprint = rideFootprintTiles(def, command.x, command.y, dir, mazeSize);
        let valid = map.inBounds(command.x, command.y);
        for (const [tx, ty] of footprint) {
          if (!map.inBounds(tx, ty) || !map.canBuild(map.index(tx, ty))) {
            valid = false;
            break;
          }
          const tile = map.index(tx, ty);
          if (map.surface[tile] === Surface.Water || map.waterLevel[tile]! > map.heights[tile]!) {
            valid = false;
            break;
          }
        }
        if (!valid) break;
        const baseLevel = rideBaseLevel(map, def, command.x, command.y, dir, mazeSize);
        const tempRideId = -(OPTIMISTIC_RIDE_ID_OFFSET + entry.id);
        const { rides, rideInfo } = ensureRides(baseSnapshot, ov, 1);
        const row = rides.count++;
        const ro = row * SNAPSHOT_STRIDE;
        rides.data[ro] = command.x * 256 + 128;
        rides.data[ro + 1] = command.y * 256 + 128;
        rides.data[ro + 2] = baseLevel * Z_STEP;
        rides.data[ro + 3] = tempRideId;

        const io = row * RIDE_INFO_STRIDE;
        rideInfo.fill(0, io, io + RIDE_INFO_STRIDE);
        rideInfo[io + RideInfo.Id] = tempRideId;
        rideInfo[io + RideInfo.Type] = command.rideType;
        rideInfo[io + RideInfo.State] = isShopCategory(def.category)
          ? RideState.Open
          : RideState.Closed;
        rideInfo[io + RideInfo.Phase] = RidePhase.Closed;
        rideInfo[io + RideInfo.RideX] = command.x;
        rideInfo[io + RideInfo.RideY] = command.y;
        rideInfo[io + RideInfo.Dir] = dir;
        rideInfo[io + RideInfo.BaseLevel] = baseLevel;
        rideInfo[io + RideInfo.EntranceX] = command.x;
        rideInfo[io + RideInfo.EntranceY] = command.y;
        rideInfo[io + RideInfo.ExitX] = command.x;
        rideInfo[io + RideInfo.ExitY] = command.y;
        rideInfo[io + RideInfo.Price] = def.defaultPriceCents;
        rideInfo[io + RideInfo.Capacity] = def.capacity;
        rideInfo[io + RideInfo.Reliability] = 100;
        rideInfo[io + RideInfo.Mode] = def.modes[0]?.mode ?? 0;
        rideInfo[io + RideInfo.TowerHeight] = isVariableHeightRide(command.rideType)
          ? resolvedHeight
          : 0;
        rideInfo[io + RideInfo.MazeSize] = command.rideType === RideType.Maze ? mazeSize : 0;
        rideInfo[io + RideInfo.Cursor] = encodeCursor(false, 0, 0, 0);

        if (command.rideType === RideType.Maze) {
          ov.mazeLayouts ??= (baseSnapshot.mazeLayouts ?? []).slice();
          ov.mazeLayouts.push(
            buildInitialMazeLayout(map, tempRideId, command.x, command.y, dir, mazeSize),
          );
        }
        cmdSnapChanged = true;
        break;
      }
      case 'placeRideEntrance':
      case 'placeRideExit': {
        if (!map.inBounds(command.x, command.y)) break;
        const tile = map.index(command.x, command.y);
        if (!map.canBuild(tile)) break;
        const { rides, rideInfo } = ensureRides(baseSnapshot, ov);
        const rideRow = findRideRow(rides, rideInfo, command.rideId);
        if (rideRow < 0) break;
        const io = rideRow * RIDE_INFO_STRIDE;
        const type = rideInfo[io + RideInfo.Type] as RideType;
        const def = RIDE_CATALOG[type];
        if (!def) break;
        if (isShopCategory(def.category)) {
          if (command.type !== 'placeRideEntrance') break;
          const rx = rideInfo[io + RideInfo.RideX]!;
          const ry = rideInfo[io + RideInfo.RideY]!;
          for (let d = 0; d < 4; d++) {
            if (rx + DIR_DX[d]! === command.x && ry + DIR_DY[d]! === command.y) {
              rideInfo[io + RideInfo.Dir] = d;
              cmdSnapChanged = true;
              break;
            }
          }
          break;
        }
        const isEntrance = command.type === 'placeRideEntrance';
        const surface = map.surface[tile];
        const alreadyRight = isEntrance
          ? surface === Surface.Queue
          : surface === Surface.Path || surface === Surface.Queue;
        if (!alreadyRight) {
          const placed = placePathOutcome(map, {
            x: command.x,
            y: command.y,
            queue: isEntrance,
          });
          if (placed !== PathResult.Ok) break;
        }
        const placedPath = map.pathElement(tile, -1);
        const boardingLevel = placedPath >= 0 ? map.elBase[placedPath]! : map.heights[tile]!;
        if (isEntrance) {
          rideInfo[io + RideInfo.Flags] =
            (rideInfo[io + RideInfo.Flags] ?? 0) | RideFlag.EntrancePlaced;
          rideInfo[io + RideInfo.EntranceX] = command.x;
          rideInfo[io + RideInfo.EntranceY] = command.y;
          rideInfo[io + RideInfo.EntranceBaseLevel] = boardingLevel;
          const ro = rideRow * SNAPSHOT_STRIDE;
          rides.data[ro] = command.x * 256 + 128;
          rides.data[ro + 1] = command.y * 256 + 128;
          rides.data[ro + 2] = boardingLevel * Z_STEP;
        } else {
          rideInfo[io + RideInfo.Flags] =
            (rideInfo[io + RideInfo.Flags] ?? 0) | RideFlag.ExitPlaced;
          rideInfo[io + RideInfo.ExitX] = command.x;
          rideInfo[io + RideInfo.ExitY] = command.y;
          rideInfo[io + RideInfo.ExitBaseLevel] = boardingLevel;
        }
        recomputePathEdges(map, tile);
        cmdMapChanged = true;
        cmdSnapChanged = true;
        break;
      }
      case 'demolishRide': {
        const { rides, rideInfo } = ensureRides(baseSnapshot, ov);
        const rideRow = findRideRow(rides, rideInfo, command.rideId);
        if (rideRow < 0) break;
        const last = rides.count - 1;
        if (rideRow !== last) {
          rides.data.copyWithin(
            rideRow * SNAPSHOT_STRIDE,
            last * SNAPSHOT_STRIDE,
            (last + 1) * SNAPSHOT_STRIDE,
          );
          rideInfo.copyWithin(
            rideRow * RIDE_INFO_STRIDE,
            last * RIDE_INFO_STRIDE,
            (last + 1) * RIDE_INFO_STRIDE,
          );
        }
        rides.count = last;
        const { tracks, trackLinks } = ensureTracks(baseSnapshot, ov);
        let write = 0;
        for (let i = 0; i < tracks.count; i++) {
          const meta = tracks.data[i * SNAPSHOT_STRIDE + 3]!;
          if (meta >> 16 === command.rideId) continue;
          if (write !== i) {
            tracks.data.copyWithin(
              write * SNAPSHOT_STRIDE,
              i * SNAPSHOT_STRIDE,
              (i + 1) * SNAPSHOT_STRIDE,
            );
            trackLinks.copyWithin(
              write * TRACK_LINK_STRIDE,
              i * TRACK_LINK_STRIDE,
              (i + 1) * TRACK_LINK_STRIDE,
            );
          }
          write++;
        }
        tracks.count = write;
        if (ov.mazeLayouts || baseSnapshot.mazeLayouts?.some((m) => m.rideId === command.rideId)) {
          const current = ov.mazeLayouts ?? baseSnapshot.mazeLayouts ?? [];
          ov.mazeLayouts = current.filter((m) => m.rideId !== command.rideId);
        }
        cmdSnapChanged = true;
        break;
      }
      case 'placeTrack': {
        if (
          applyOptimisticTrackPiece(
            baseSnapshot,
            ov,
            command.rideId,
            command.pieceType,
            command.x,
            command.y,
            command.z,
            command.dir,
            command.mode,
            -(OPTIMISTIC_TRACK_ID_OFFSET + entry.id * 64),
          )
        ) {
          cmdSnapChanged = true;
        }
        break;
      }
      case 'completeCircuit': {
        let placedAny = false;
        for (let p = 0; p < command.pieces.length; p++) {
          const piece = command.pieces[p]!;
          if (
            applyOptimisticTrackPiece(
              baseSnapshot,
              ov,
              command.rideId,
              piece.pieceType,
              piece.x,
              piece.y,
              piece.z,
              piece.dir,
              PieceMode.Normal,
              -(OPTIMISTIC_TRACK_ID_OFFSET + entry.id * 64 + p),
            )
          ) {
            placedAny = true;
          }
        }
        if (placedAny) {
          const { rides, rideInfo } = ensureRides(baseSnapshot, ov);
          const rideRow = findRideRow(rides, rideInfo, command.rideId);
          if (rideRow >= 0) {
            rideInfo[rideRow * RIDE_INFO_STRIDE + RideInfo.Flags] =
              (rideInfo[rideRow * RIDE_INFO_STRIDE + RideInfo.Flags] ?? 0) |
              RideFlag.CircuitClosed |
              RideFlag.CircuitComplete;
          }
          cmdSnapChanged = true;
        }
        break;
      }
      case 'removeTrack': {
        const { tracks, trackLinks } = ensureTracks(baseSnapshot, ov);
        let found = -1;
        for (let i = 0; i < tracks.count; i++) {
          const meta = tracks.data[i * SNAPSHOT_STRIDE + 3]!;
          if (
            meta >> 16 === command.rideId &&
            trackLinks[i * TRACK_LINK_STRIDE] === command.pieceId
          ) {
            found = i;
            break;
          }
        }
        if (found < 0) break;
        const prevId = trackLinks[found * TRACK_LINK_STRIDE + 1]!;
        const nextId = trackLinks[found * TRACK_LINK_STRIDE + 2]!;
        const last = tracks.count - 1;
        if (found !== last) {
          tracks.data.copyWithin(
            found * SNAPSHOT_STRIDE,
            last * SNAPSHOT_STRIDE,
            (last + 1) * SNAPSHOT_STRIDE,
          );
          trackLinks.copyWithin(
            found * TRACK_LINK_STRIDE,
            last * TRACK_LINK_STRIDE,
            (last + 1) * TRACK_LINK_STRIDE,
          );
        }
        tracks.count = last;
        for (let i = 0; i < tracks.count; i++) {
          const lo = i * TRACK_LINK_STRIDE;
          if (trackLinks[lo] === prevId) trackLinks[lo + 2] = -1;
          if (trackLinks[lo] === nextId) trackLinks[lo + 1] = -1;
        }
        const { rides, rideInfo } = ensureRides(baseSnapshot, ov);
        const rideRow = findRideRow(rides, rideInfo, command.rideId);
        if (rideRow >= 0) {
          const o = rideRow * RIDE_INFO_STRIDE;
          rideInfo[o + RideInfo.TrackPieces] = Math.max(
            0,
            (rideInfo[o + RideInfo.TrackPieces] ?? 0) - 1,
          );
          rideInfo[o + RideInfo.Flags] =
            (rideInfo[o + RideInfo.Flags] ?? 0) &
            ~(RideFlag.CircuitClosed | RideFlag.CircuitComplete);
          const nextTail = findRideTailTrackRow(tracks, trackLinks, command.rideId);
          updateRideCursorFromRow(rideInfo, rideRow, tracks, nextTail);
        }
        cmdSnapChanged = true;
        break;
      }
    }

    if (cmdMapChanged) mapChanged = true;
    if (cmdSnapChanged) snapshotChanged = true;
    if (idx === pending.length - 1) {
      lastCue = cmdMapChanged || cmdSnapChanged ? optimisticAudioCue(command) : null;
    }
  }

  const mapOut: MapMessage = mapChanged
    ? {
        type: 'map',
        ...extractMapData(map),
        entranceX: baseMap.entranceX,
        entranceY: baseMap.entranceY,
      }
    : baseMap;

  const snapshotOut: Snapshot = snapshotChanged
    ? {
        ...baseSnapshot,
        ...(ov.rides ? { rides: ov.rides } : {}),
        ...(ov.rideInfo ? { rideInfo: ov.rideInfo } : {}),
        ...(ov.tracks ? { tracks: ov.tracks } : {}),
        ...(ov.trackLinks ? { trackLinks: ov.trackLinks } : {}),
        ...(ov.grounds ? { grounds: ov.grounds } : {}),
        ...(ov.buildable ? { buildable: ov.buildable } : {}),
        ...(ov.mazeLayouts ? { mazeLayouts: ov.mazeLayouts } : {}),
      }
    : baseSnapshot;

  return {
    map: mapOut,
    snapshot: snapshotOut,
    mapChanged,
    snapshotChanged,
    lastCue,
  };
}

/**
 * Local 0 ms footpath run preview on a remote guest using its live replicated/projected map and
 * occupancies so footpath clicks and drags never stall on a WebRTC preview roundtrip.
 */
export function previewPathsLocal(
  baseMap: MapMessage,
  snapshot: Snapshot,
  placements: readonly PathPlacement[],
): PathPiecePreview[] {
  const m = tileMapFromMessage(baseMap);
  const occupants = snapshot.occupancies ?? [];
  let cash = snapshot.park.cash;
  const plans = withDragLinks(placements).map((p) => {
    const plan = planPathPlacement(m, p);
    if (plan.result !== PathResult.Ok) return plan;
    const candidate: OccupancyVolume = {
      tileX: p.x,
      tileY: p.y,
      base: plan.z * Z_STEP,
      clearance: plan.clear * Z_STEP,
      kind: p.queue ? 'queue' : 'path',
      name: p.queue ? 'Queue path' : 'Path',
      levelCrossing: !p.queue && plan.dir < 0,
    };
    const blocker = firstOccupancyBlocker(
      [candidate],
      occupants.filter(
        (item) =>
          !(
            plan.existing >= 0 &&
            item.tileX === p.x &&
            item.tileY === p.y &&
            (item.kind === 'path' || item.kind === 'queue') &&
            item.base === candidate.base
          ),
      ),
    );
    if (blocker) return { ...plan, result: PathResult.Blocked };
    const cost = pathAlreadyPlaced(m, plan) ? 0 : PATH_COST_CENTS;
    if (cash < cost) return { ...plan, result: PathResult.InsufficientFunds };
    placePathOutcome(m, p);
    cash -= cost;
    return plan;
  });
  return plans.map((plan) => {
    if (plan.result !== PathResult.Ok) {
      return {
        result: plan.result,
        z: 0,
        dir: -1,
        queue: false,
        style: PathStyle.Tarmac,
        edges: 0,
        link: 0,
      };
    }
    const element = m.pathElement(plan.i, plan.z);
    return {
      result: PathResult.Ok,
      z: plan.z,
      dir: plan.dir,
      queue: (plan.flags & PathFlag.Queue) !== 0,
      style: plan.style,
      edges: element < 0 ? 0 : m.pathEdgesOf(element),
      link: queueLinks(m, plan.i),
    };
  });
}

/** Local 0 ms scenery placement preview on a remote guest. */
export function previewSceneryLocal(
  baseMap: MapMessage,
  snapshot: Snapshot,
  spot: ScenerySpot,
  cash = snapshot.park.cash,
  existingMap?: TileMap,
): SceneryResult {
  const item = SCENERY_BY_ID[spot.item];
  if (!item) return SceneryResult.Invalid;
  const researchId = sceneryResearchId(spot.item);
  const lockedThemes = snapshot.research?.lockedSceneryThemes;
  if (researchId !== undefined && lockedThemes && lockedThemes.includes(researchId)) {
    return SceneryResult.ResearchRequired;
  }
  const map = existingMap ?? tileMapFromMessage(baseMap);
  const plan = planSceneryPlacement(map, spot.x, spot.y, spot.item, spot.rotation, spot.z);
  if (typeof plan === 'number') return plan;
  const top = plan.clear * Z_STEP;
  const candidates: OccupancyVolume[] = plan.tiles.map((tile) => ({
    tileX: tile % map.width,
    tileY: Math.floor(tile / map.width),
    base: (plan.foundation ? map.heights[tile]! : plan.base) * Z_STEP,
    clearance: top,
    kind: item.edgeWall ? 'wall' : 'scenery',
    name: item.name,
    edgeMask: item.edgeWall ? 1 << spot.rotation : undefined,
    ...(item.passThrough && !item.edgeWall
      ? {
          passThrough: true as const,
          ...(plan.foundation && map.heights[tile]! < plan.base
            ? { passThroughBase: plan.base * Z_STEP }
            : {}),
        }
      : {}),
  }));
  if (firstOccupancyBlocker(candidates, snapshot.occupancies ?? [])) return SceneryResult.Blocked;
  return cash >= item.priceCents ? SceneryResult.Ok : SceneryResult.InsufficientFunds;
}

/** Local 0 ms scenery brush preview on a remote guest. */
export function previewSceneryBrushLocal(
  baseMap: MapMessage,
  snapshot: Snapshot,
  brush: SceneryBrush,
): SceneryBrushPreview[] {
  if (brush.tiles.length > MAX_SCENERY_BRUSH_TILES) return [];
  if ('item' in brush && !canBrushScenery(brush.item)) return [];
  const map = tileMapFromMessage(baseMap);
  let cash = snapshot.park.cash;
  let free = map.elementCapacity - map.elementCount;
  const seen = new Set<number>();
  const previews: SceneryBrushPreview[] = [];
  for (const { x, y } of brush.tiles) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !map.inBounds(x, y)) continue;
    const tile = map.index(x, y);
    if (seen.has(tile)) continue;
    seen.add(tile);
    let result: SceneryResult;
    if ('flowers' in brush) {
      const cost =
        brush.flowers && ((snapshot.grounds[tile] ?? 0) & FLOWER_BED) === 0
          ? FLOWER_BED_COST_CENTS
          : 0;
      if (!map.canBuild(tile)) result = SceneryResult.NotOwned;
      else if (map.surface[tile] !== Surface.Grass || map.firstElement(tile) >= 0)
        result = SceneryResult.Blocked;
      else if (cost > 0 && cash < cost) result = SceneryResult.InsufficientFunds;
      else {
        result = SceneryResult.Ok;
        cash -= cost;
      }
    } else {
      result =
        free > 0
          ? previewSceneryLocal(
              baseMap,
              snapshot,
              { x, y, item: brush.item, rotation: brush.rotation },
              cash,
              map,
            )
          : SceneryResult.Blocked;
      if (result === SceneryResult.Ok) {
        cash -= SCENERY_BY_ID[brush.item].priceCents;
        free--;
      }
    }
    previews.push({ x, y, result });
  }
  return previews;
}
