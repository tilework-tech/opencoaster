import type { Command } from './commands';
import type { World } from './world';
import { LedgerCategory, post } from '../economy/ledger';
import { cancelCampaignsForRide } from '../economy/marketing';
import { recomputePathEdges } from '../map/paths';
import { PathAddition } from '../map/paths';
import type { ElementType, TileMap } from '../map/tile-map';
import { abortRideTest, loadedTrips } from '../rides/coaster';
import { clearMazeHedges, isMaze, refreshMaze } from '../rides/maze';
import type { MazeWallStyle } from '../rides/maze-store';
import { defaultRideHeight, isVariableHeightRide } from '../rides/observation-tower';
import { faceBoardingAwayFromRide } from '../rides/ride-boarding';
import {
  isBusy,
  mapEditWithCourses,
  refreshRideQueueConnections,
  refreshStallFronts,
} from '../rides/ride-commands';
import { validateRidePlacement } from '../rides/ride-footprint';
import { createRide, isShopCategory, setRideOpen } from '../rides/ride-operations';
import { RideResult } from '../rides/ride-results';
import { RidePhase, RideState } from '../rides/ride-store';
import { RIDE_CATALOG, type RideType } from '../rides/ride-types';
import { invalidateStationSyncRatings } from '../rides/station-sync';
import { relinkRide, removeRideTrack } from '../track/construction';
import { removeRideTrains } from '../vehicles/ride-trains';
import { arrivalTile, spawnAnimal } from '../zoo/animal-placement';
import type { AnimalSex } from '../zoo/animal-store';
import { readoptEnclosedAnimals } from '../zoo/animal-system';
import { refreshExhibits } from '../zoo/exhibits';
import { syncKeeperTalkPodiums } from '../zoo/keeper-talks';
import { syncMarineShowPodiums } from '../zoo/marine-shows';
import { SPECIES_BY_ID } from '../zoo/species';

/** Maximum number of grouped undo actions retained in memory. */
export const MAX_UNDO_STEPS = 40;

export interface UndoActionResult {
  ok: boolean;
  message: string;
}

export interface CommandHook {
  beforeCommand(world: World, command: Command, groupId?: number, groupLabel?: string): unknown;
  afterCommand(world: World, command: Command, token: unknown): void;
}

interface LedgerDelta {
  category: LedgerCategory;
  delta: number;
}

interface EconomyDelta {
  cashDelta: number;
  ledgerDeltas: LedgerDelta[];
}

interface VertexChange {
  index: number;
  before: number;
  after: number;
}

interface TileScalar {
  height: number;
  slope: number;
  terrain: number;
  waterLevel: number;
  ownership: number;
  flags: number;
  ground: number;
}

interface TileScalarChange {
  tile: number;
  before: TileScalar;
  after: TileScalar;
}

interface ElementRecord {
  type: number;
  base: number;
  clear: number;
  flags: number;
  data: number;
  pathStyle: number;
  signText?: string;
}

interface TileElementsChange {
  tile: number;
  before: ElementRecord[];
  after: ElementRecord[];
}

interface TilePatch {
  vertices: VertexChange[];
  tiles: TileScalarChange[];
  elements: TileElementsChange[];
}

interface TrackPieceRecord {
  id: number;
  pieceType: number;
  x: number;
  y: number;
  z: number;
  dir: number;
  mode: number;
  prev: number;
  next: number;
}

interface RideTrackSnapshot {
  head: number;
  tail: number;
  pieces: TrackPieceRecord[];
  rideMode: number;
  tested: number;
  entrancePlaced: number;
  entranceX: number;
  entranceY: number;
  entranceBaseLevel: number;
  exitPlaced: number;
  exitX: number;
  exitY: number;
  exitBaseLevel: number;
}

interface MazeSnapshot {
  style: MazeWallStyle;
  tiles: Array<[number, number]>;
  rideX: number;
  rideY: number;
  mazeSize: number;
  baseLevel: number;
  entrancePlaced: number;
  entranceX: number;
  entranceY: number;
  entranceBaseLevel: number;
  exitPlaced: number;
  exitX: number;
  exitY: number;
  exitBaseLevel: number;
}

interface BoardingSnapshot {
  dir: number;
  entrancePlaced: number;
  entranceX: number;
  entranceY: number;
  entranceBaseLevel: number;
  exitPlaced: number;
  exitX: number;
  exitY: number;
  exitBaseLevel: number;
  mazeStyle?: MazeWallStyle;
  mazeTiles?: Array<[number, number]>;
}

type UndoStep =
  | {
      kind: 'map';
      patch: TilePatch;
      economy: EconomyDelta;
    }
  | {
      kind: 'track';
      rideId: number;
      before: RideTrackSnapshot;
      after: RideTrackSnapshot;
      patch: TilePatch | null;
      economy: EconomyDelta;
    }
  | {
      kind: 'maze';
      rideId: number;
      before: MazeSnapshot;
      after: MazeSnapshot;
      patch: TilePatch | null;
      economy: EconomyDelta;
    }
  | {
      kind: 'boarding';
      rideId: number;
      before: BoardingSnapshot;
      after: BoardingSnapshot;
      patch: TilePatch | null;
      economy: EconomyDelta;
    }
  | {
      kind: 'createRide';
      rideId: number;
      rideType: RideType;
      x: number;
      y: number;
      dir: number;
      towerHeight?: number;
      mazeSize?: number;
      economy: EconomyDelta;
    }
  | {
      kind: 'addAnimal';
      animalId: number;
      speciesId: number;
      exhibitId: number;
      sex: AnimalSex;
      flags: number;
      tile: number;
      economy: EconomyDelta;
    };

interface UndoEntry {
  label: string;
  groupId?: number;
  steps: UndoStep[];
}

/** Reusable typed-array scratch buffer so capturing map diffs produces minimal GC churn. */
interface MapScratch {
  width: number;
  height: number;
  elementCapacity: number;
  vertexHeights: Uint8Array;
  heights: Uint8Array;
  slope: Uint8Array;
  terrain: Uint8Array;
  waterLevel: Uint8Array;
  ownership: Uint8Array;
  flags: Uint8Array;
  grounds: Uint8Array;
  tileHead: Int32Array;
  elType: Uint8Array;
  elBase: Uint8Array;
  elClear: Uint8Array;
  elFlags: Uint16Array;
  elData: Int32Array;
  elNext: Int32Array;
  pathStyle: Uint8Array;
  signText: Map<number, string>;
}

interface CaptureToken {
  kind: UndoStep['kind'];
  label: string;
  groupId?: number;
  cashBefore: number;
  monthlyBefore: Float64Array;
  rideId?: number;
  trackBefore?: RideTrackSnapshot;
  mazeBefore?: MazeSnapshot;
  boardingBefore?: BoardingSnapshot;
  createArgs?: {
    rideType: RideType;
    x: number;
    y: number;
    dir: number;
    towerHeight?: number;
    mazeSize?: number;
    prevRideIds: Set<number>;
  };
  prevAnimalIds?: Set<number>;
}

/** Whether a player command participates in global Undo/Redo. */
export function isUndoableCommand(command: Command): boolean {
  switch (command.type) {
    case 'setTileHeight':
    case 'raiseLand':
    case 'lowerLand':
    case 'smoothLand':
    case 'flattenLand':
    case 'paintLand':
    case 'setWater':
    case 'raiseWater':
    case 'lowerWater':
    case 'clearScenery':
    case 'placePath':
    case 'placePathRun':
    case 'removePath':
    case 'setPathAddition':
    case 'placeScenery':
    case 'sceneryBrush':
    case 'stampBlueprint':
    case 'removeScenery':
    case 'editTileElement':
    case 'setFlowerBed':
    case 'buyLand':
    case 'placeTrack':
    case 'completeCircuit':
    case 'removeTrack':
    case 'setMazeWall':
    case 'mazeBuildTile':
    case 'mazeRemoveTile':
    case 'setMazeStyle':
    case 'autoCarveMaze':
    case 'createRide':
    case 'placeRideEntrance':
    case 'placeRideExit':
      return true;
    case 'zoo':
      switch (command.action.type) {
        case 'placeBarrier':
        case 'removeBarrier':
        case 'setGate':
        case 'repairExhibitBarriers':
        case 'paintBiome':
        case 'buyAnimal':
        case 'adoptAnimal':
          return true;
        default:
          return false;
      }
    default:
      return false;
  }
}

/** Short human-readable label used in Undo/Redo toast messages. */
export function commandUndoLabel(command: Command): string {
  switch (command.type) {
    case 'raiseLand':
      return 'Raise land';
    case 'lowerLand':
      return 'Lower land';
    case 'flattenLand':
      return 'Flatten land';
    case 'smoothLand':
      return 'Smooth land';
    case 'setTileHeight':
      return 'Edit land';
    case 'paintLand':
      return 'Paint land';
    case 'raiseWater':
      return 'Raise water';
    case 'lowerWater':
      return 'Lower water';
    case 'setWater':
      return 'Edit water';
    case 'clearScenery':
      return 'Clear scenery';
    case 'placePath':
      return command.queue ? 'Place queue' : 'Place footpath';
    case 'placePathRun':
      return command.placements.some((p) => p.queue) ? 'Place queue' : 'Place footpath';
    case 'removePath':
      return 'Remove footpath';
    case 'setPathAddition':
      return command.addition === PathAddition.None ? 'Remove path item' : 'Place path item';
    case 'placeScenery':
      return 'Place scenery';
    case 'sceneryBrush':
      return 'flowers' in command.brush
        ? command.brush.flowers
          ? 'Place flower bed'
          : 'Remove flower bed'
        : 'Place scenery';
    case 'stampBlueprint':
      return `Stamp ${command.blueprint.name || 'blueprint'}`;
    case 'removeScenery':
      return 'Remove scenery';
    case 'editTileElement':
      switch (command.action) {
        case 'nudgeUp':
          return 'Nudge element up';
        case 'nudgeDown':
          return 'Nudge element down';
        case 'rotate':
          return 'Rotate element';
        case 'delete':
          return 'Delete tile element';
      }
      break;
    case 'setFlowerBed':
      return command.enabled ? 'Place flower bed' : 'Remove flower bed';
    case 'buyLand':
      return command.rights ? 'Buy rights' : 'Buy land';
    case 'placeTrack':
      return 'Track piece';
    case 'completeCircuit':
      return 'Complete circuit';
    case 'removeTrack':
      return 'Remove track piece';
    case 'setMazeWall':
      return 'Maze wall';
    case 'mazeBuildTile':
      return 'Maze tile';
    case 'mazeRemoveTile':
      return 'Remove maze tile';
    case 'setMazeStyle':
      return 'Maze style';
    case 'autoCarveMaze':
      return 'Auto-carve maze';
    case 'createRide':
      return `Place ${RIDE_CATALOG[command.rideType]?.name ?? 'ride'}`;
    case 'placeRideEntrance':
      return 'Ride entrance';
    case 'placeRideExit':
      return 'Ride exit';
    case 'zoo':
      switch (command.action.type) {
        case 'placeBarrier':
          return 'Barrier';
        case 'removeBarrier':
          return 'Remove barrier';
        case 'setGate':
          return 'Keeper gate';
        case 'repairExhibitBarriers':
          return 'Repair barriers';
        case 'paintBiome':
          return 'Paint biome';
        case 'buyAnimal':
        case 'adoptAnimal': {
          const name = SPECIES_BY_ID[command.action.speciesId]?.name ?? 'animal';
          return command.action.type === 'adoptAnimal' ? `Adopt ${name}` : `Buy ${name}`;
        }
        default:
          return 'Zoo edit';
      }
    default:
      return 'Edit';
  }
}

function stepKindFor(command: Command): UndoStep['kind'] {
  switch (command.type) {
    case 'placeTrack':
    case 'completeCircuit':
    case 'removeTrack':
      return 'track';
    case 'setMazeWall':
    case 'mazeBuildTile':
    case 'mazeRemoveTile':
    case 'setMazeStyle':
    case 'autoCarveMaze':
      return 'maze';
    case 'placeRideEntrance':
    case 'placeRideExit':
      return 'boarding';
    case 'createRide':
      return 'createRide';
    case 'zoo':
      if (command.action.type === 'buyAnimal' || command.action.type === 'adoptAnimal') {
        return 'addAnimal';
      }
      return 'map';
    default:
      return 'map';
  }
}

function createScratch(map: TileMap): MapScratch {
  const tiles = map.width * map.height;
  return {
    width: map.width,
    height: map.height,
    elementCapacity: map.elementCapacity,
    vertexHeights: new Uint8Array(map.vertexHeights.length),
    heights: new Uint8Array(tiles),
    slope: new Uint8Array(tiles),
    terrain: new Uint8Array(tiles),
    waterLevel: new Uint8Array(tiles),
    ownership: new Uint8Array(tiles),
    flags: new Uint8Array(tiles),
    grounds: new Uint8Array(tiles),
    tileHead: new Int32Array(tiles),
    elType: new Uint8Array(map.elementCapacity),
    elBase: new Uint8Array(map.elementCapacity),
    elClear: new Uint8Array(map.elementCapacity),
    elFlags: new Uint16Array(map.elementCapacity),
    elData: new Int32Array(map.elementCapacity),
    elNext: new Int32Array(map.elementCapacity),
    pathStyle: new Uint8Array(map.elementCapacity),
    signText: new Map<number, string>(),
  };
}

function captureMapInto(world: World, scratch: MapScratch): void {
  const { map, grounds } = world;
  scratch.vertexHeights.set(map.vertexHeights);
  scratch.heights.set(map.heights);
  scratch.slope.set(map.slope);
  scratch.terrain.set(map.terrain);
  scratch.waterLevel.set(map.waterLevel);
  scratch.ownership.set(map.ownership);
  scratch.flags.set(map.flags);
  scratch.grounds.set(grounds);
  scratch.tileHead.set(map.tileHead);
  scratch.elType.set(map.elType);
  scratch.elBase.set(map.elBase);
  scratch.elClear.set(map.elClear);
  scratch.elFlags.set(map.elFlags);
  scratch.elData.set(map.elData);
  scratch.elNext.set(map.elNext);
  scratch.pathStyle.set(map.pathStyle);
  scratch.signText.clear();
  for (const [el, text] of map.scenerySignText) scratch.signText.set(el, text);
}

function readScratchElements(scratch: MapScratch, tile: number): ElementRecord[] {
  const list: ElementRecord[] = [];
  for (let e = scratch.tileHead[tile]!; e >= 0; e = scratch.elNext[e]!) {
    const signText = scratch.signText.get(e);
    list.push({
      type: scratch.elType[e]!,
      base: scratch.elBase[e]!,
      clear: scratch.elClear[e]!,
      flags: scratch.elFlags[e]!,
      data: scratch.elData[e]!,
      pathStyle: scratch.pathStyle[e]!,
      ...(signText !== undefined ? { signText } : {}),
    });
  }
  return list;
}

function readMapElements(map: TileMap, tile: number): ElementRecord[] {
  const list: ElementRecord[] = [];
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    const signText = map.scenerySignText.get(e);
    list.push({
      type: map.elType[e]!,
      base: map.elBase[e]!,
      clear: map.elClear[e]!,
      flags: map.elFlags[e]!,
      data: map.elData[e]!,
      pathStyle: map.pathStyle[e]!,
      ...(signText !== undefined ? { signText } : {}),
    });
  }
  return list;
}

function tileElementsEqual(scratch: MapScratch, map: TileMap, tile: number): boolean {
  let e1 = scratch.tileHead[tile]!;
  let e2 = map.tileHead[tile]!;
  while (e1 >= 0 && e2 >= 0) {
    if (
      scratch.elType[e1] !== map.elType[e2] ||
      scratch.elBase[e1] !== map.elBase[e2] ||
      scratch.elClear[e1] !== map.elClear[e2] ||
      scratch.elFlags[e1] !== map.elFlags[e2] ||
      scratch.elData[e1] !== map.elData[e2] ||
      scratch.pathStyle[e1] !== map.pathStyle[e2] ||
      scratch.signText.get(e1) !== map.scenerySignText.get(e2)
    ) {
      return false;
    }
    e1 = scratch.elNext[e1]!;
    e2 = map.elNext[e2]!;
  }
  return e1 < 0 && e2 < 0;
}

function diffMap(world: World, scratch: MapScratch): TilePatch {
  const { map, grounds } = world;
  const vertices: VertexChange[] = [];
  for (let i = 0; i < map.vertexHeights.length; i++) {
    const before = scratch.vertexHeights[i]!;
    const after = map.vertexHeights[i]!;
    if (before !== after) vertices.push({ index: i, before, after });
  }
  const tiles: TileScalarChange[] = [];
  const elements: TileElementsChange[] = [];
  const count = map.width * map.height;
  for (let tile = 0; tile < count; tile++) {
    if (
      scratch.heights[tile] !== map.heights[tile] ||
      scratch.slope[tile] !== map.slope[tile] ||
      scratch.terrain[tile] !== map.terrain[tile] ||
      scratch.waterLevel[tile] !== map.waterLevel[tile] ||
      scratch.ownership[tile] !== map.ownership[tile] ||
      scratch.flags[tile] !== map.flags[tile] ||
      scratch.grounds[tile] !== grounds[tile]
    ) {
      tiles.push({
        tile,
        before: {
          height: scratch.heights[tile]!,
          slope: scratch.slope[tile]!,
          terrain: scratch.terrain[tile]!,
          waterLevel: scratch.waterLevel[tile]!,
          ownership: scratch.ownership[tile]!,
          flags: scratch.flags[tile]!,
          ground: scratch.grounds[tile]!,
        },
        after: {
          height: map.heights[tile]!,
          slope: map.slope[tile]!,
          terrain: map.terrain[tile]!,
          waterLevel: map.waterLevel[tile]!,
          ownership: map.ownership[tile]!,
          flags: map.flags[tile]!,
          ground: grounds[tile]!,
        },
      });
    }
    if (!tileElementsEqual(scratch, map, tile)) {
      elements.push({
        tile,
        before: readScratchElements(scratch, tile),
        after: readMapElements(map, tile),
      });
    }
  }
  return { vertices, tiles, elements };
}

function isPatchEmpty(patch: TilePatch): boolean {
  return patch.vertices.length === 0 && patch.tiles.length === 0 && patch.elements.length === 0;
}

function applyTilePatch(world: World, patch: TilePatch, direction: 'undo' | 'redo'): void {
  const { map, grounds } = world;
  const undo = direction === 'undo';
  mapEditWithCourses(world, () => {
    for (const v of patch.vertices) {
      map.vertexHeights[v.index] = undo ? v.before : v.after;
    }
    for (const t of patch.tiles) {
      const target = undo ? t.before : t.after;
      map.heights[t.tile] = target.height;
      map.slope[t.tile] = target.slope;
      map.terrain[t.tile] = target.terrain;
      map.waterLevel[t.tile] = target.waterLevel;
      map.ownership[t.tile] = target.ownership;
      map.flags[t.tile] = target.flags;
      grounds[t.tile] = target.ground;
    }
    // Phase 1: remove all existing elements on patched tiles to free pool slots before re-inserting.
    for (const change of patch.elements) {
      while (map.firstElement(change.tile) >= 0) {
        map.removeElement(change.tile, map.firstElement(change.tile));
      }
    }
    // Phase 2: re-insert target elements in their exact sorted order.
    for (const change of patch.elements) {
      const list = undo ? change.before : change.after;
      for (const rec of list) {
        const el = map.addElement(
          change.tile,
          rec.type as ElementType,
          rec.base,
          rec.clear,
          rec.flags,
          rec.data,
        );
        if (el >= 0) {
          map.pathStyle[el] = rec.pathStyle;
          if (rec.signText !== undefined) map.scenerySignText.set(el, rec.signText);
        }
      }
    }
    const touchedTiles = new Set<number>();
    for (const t of patch.tiles) touchedTiles.add(t.tile);
    for (const change of patch.elements) touchedTiles.add(change.tile);
    for (const tile of touchedTiles) {
      map.refreshTileSurface(tile);
    }
    for (const change of patch.elements) {
      recomputePathEdges(map, change.tile);
    }
    map.pathVersion++;
    map.wallVersion++;
    map.revision++;
  });
  refreshRideQueueConnections(world);
  refreshStallFronts(world);
  if (world.scenario.zoo?.enabled) {
    refreshExhibits(world, true);
    readoptEnclosedAnimals(world);
    syncKeeperTalkPodiums(world, true);
    syncMarineShowPodiums(world, true);
  }
}

function captureEconomyDelta(
  world: World,
  cashBefore: number,
  monthlyBefore: Float64Array,
): EconomyDelta {
  const cashDelta = world.economy.cash - cashBefore;
  const ledgerDeltas: LedgerDelta[] = [];
  for (let c = 0; c < LedgerCategory.COUNT; c++) {
    const delta = world.economy.monthlyTotals[c]! - monthlyBefore[c]!;
    if (delta !== 0) ledgerDeltas.push({ category: c as LedgerCategory, delta });
  }
  return { cashDelta, ledgerDeltas };
}

function applyEconomyDelta(world: World, economy: EconomyDelta, direction: 'undo' | 'redo'): void {
  const sign = direction === 'undo' ? -1 : 1;
  let applied = 0;
  for (const { category, delta } of economy.ledgerDeltas) {
    post(world.economy, category, sign * delta);
    applied += sign * delta;
  }
  const desired = sign * economy.cashDelta;
  if (applied !== desired) {
    world.economy.cash += desired - applied;
  }
}

function captureRideTrack(world: World, rideId: number): RideTrackSnapshot | null {
  if (!world.rides.isAlive(rideId)) return null;
  const slot = world.rides.idToSlot[rideId]!;
  const ride = world.rides.cols;
  const pieces: TrackPieceRecord[] = [];
  const store = world.track.pieces;
  const cols = store.cols;
  for (let s = 0; s < store.count; s++) {
    if (cols.rideId[s] !== rideId) continue;
    pieces.push({
      id: store.slotToId[s]!,
      pieceType: cols.pieceType[s]!,
      x: cols.x[s]!,
      y: cols.y[s]!,
      z: cols.z[s]!,
      dir: cols.dir[s]!,
      mode: cols.mode[s]!,
      prev: cols.prev[s]!,
      next: cols.next[s]!,
    });
  }
  return {
    head: world.track.head[rideId]!,
    tail: world.track.tail[rideId]!,
    pieces,
    rideMode: ride.mode[slot]!,
    tested: ride.tested[slot]!,
    entrancePlaced: ride.entrancePlaced[slot]!,
    entranceX: ride.entranceX[slot]!,
    entranceY: ride.entranceY[slot]!,
    entranceBaseLevel: ride.entranceBaseLevel[slot]!,
    exitPlaced: ride.exitPlaced[slot]!,
    exitX: ride.exitX[slot]!,
    exitY: ride.exitY[slot]!,
    exitBaseLevel: ride.exitBaseLevel[slot]!,
  };
}

function rideTrackEqual(a: RideTrackSnapshot, b: RideTrackSnapshot): boolean {
  if (
    a.head !== b.head ||
    a.tail !== b.tail ||
    a.pieces.length !== b.pieces.length ||
    a.rideMode !== b.rideMode ||
    a.tested !== b.tested ||
    a.entrancePlaced !== b.entrancePlaced ||
    a.entranceX !== b.entranceX ||
    a.entranceY !== b.entranceY ||
    a.exitPlaced !== b.exitPlaced ||
    a.exitX !== b.exitX ||
    a.exitY !== b.exitY
  ) {
    return false;
  }
  for (let i = 0; i < a.pieces.length; i++) {
    const p1 = a.pieces[i]!;
    const p2 = b.pieces[i]!;
    if (
      p1.id !== p2.id ||
      p1.pieceType !== p2.pieceType ||
      p1.x !== p2.x ||
      p1.y !== p2.y ||
      p1.z !== p2.z ||
      p1.dir !== p2.dir ||
      p1.mode !== p2.mode ||
      p1.prev !== p2.prev ||
      p1.next !== p2.next
    ) {
      return false;
    }
  }
  return true;
}

function restoreRideTrack(world: World, rideId: number, target: RideTrackSnapshot): void {
  const slot = world.rides.idToSlot[rideId]!;
  const ride = world.rides.cols;
  const t = world.track;
  removeRideTrack(world, rideId);
  const idMap = new Map<number, number>();
  const spawned: Array<{ newSlot: number; rec: TrackPieceRecord }> = [];
  const cols = t.pieces.cols;
  for (const rec of target.pieces) {
    const newSlot = t.pieces.spawn();
    if (newSlot < 0) break;
    const newId = t.pieces.slotToId[newSlot]!;
    idMap.set(rec.id, newId);
    cols.rideId[newSlot] = rideId;
    cols.pieceType[newSlot] = rec.pieceType;
    cols.x[newSlot] = rec.x;
    cols.y[newSlot] = rec.y;
    cols.z[newSlot] = rec.z;
    cols.dir[newSlot] = rec.dir;
    cols.mode[newSlot] = rec.mode;
    cols.prev[newSlot] = -1;
    cols.next[newSlot] = -1;
    spawned.push({ newSlot, rec });
  }
  for (const { newSlot, rec } of spawned) {
    cols.prev[newSlot] = rec.prev >= 0 ? (idMap.get(rec.prev) ?? -1) : -1;
    cols.next[newSlot] = rec.next >= 0 ? (idMap.get(rec.next) ?? -1) : -1;
  }
  t.head[rideId] = target.head >= 0 ? (idMap.get(target.head) ?? -1) : -1;
  t.tail[rideId] = target.tail >= 0 ? (idMap.get(target.tail) ?? -1) : -1;
  relinkRide(world, rideId);
  ride.mode[slot] = target.rideMode;
  ride.tested[slot] = target.tested;
  ride.entrancePlaced[slot] = target.entrancePlaced;
  ride.entranceX[slot] = target.entranceX;
  ride.entranceY[slot] = target.entranceY;
  ride.entranceBaseLevel[slot] = target.entranceBaseLevel;
  ride.exitPlaced[slot] = target.exitPlaced;
  ride.exitX[slot] = target.exitX;
  ride.exitY[slot] = target.exitY;
  ride.exitBaseLevel[slot] = target.exitBaseLevel;
}

function captureMaze(world: World, rideId: number): MazeSnapshot | null {
  if (!world.rides.isAlive(rideId)) return null;
  const slot = world.rides.idToSlot[rideId]!;
  if (!isMaze(world, slot)) return null;
  const layout = world.mazes.get(rideId);
  if (!layout) return null;
  const ride = world.rides.cols;
  return {
    style: layout.style,
    tiles: [...layout.tiles.entries()],
    rideX: ride.rideX[slot]!,
    rideY: ride.rideY[slot]!,
    mazeSize: ride.mazeSize[slot]!,
    baseLevel: ride.baseLevel[slot]!,
    entrancePlaced: ride.entrancePlaced[slot]!,
    entranceX: ride.entranceX[slot]!,
    entranceY: ride.entranceY[slot]!,
    entranceBaseLevel: ride.entranceBaseLevel[slot]!,
    exitPlaced: ride.exitPlaced[slot]!,
    exitX: ride.exitX[slot]!,
    exitY: ride.exitY[slot]!,
    exitBaseLevel: ride.exitBaseLevel[slot]!,
  };
}

function mazeEqual(a: MazeSnapshot, b: MazeSnapshot): boolean {
  if (
    a.style !== b.style ||
    a.tiles.length !== b.tiles.length ||
    a.rideX !== b.rideX ||
    a.rideY !== b.rideY ||
    a.mazeSize !== b.mazeSize ||
    a.baseLevel !== b.baseLevel ||
    a.entrancePlaced !== b.entrancePlaced ||
    a.exitPlaced !== b.exitPlaced
  ) {
    return false;
  }
  const mapA = new Map(a.tiles);
  for (const [tile, mask] of b.tiles) {
    if (mapA.get(tile) !== mask) return false;
  }
  return true;
}

function captureBoarding(world: World, rideId: number): BoardingSnapshot | null {
  if (!world.rides.isAlive(rideId)) return null;
  const slot = world.rides.idToSlot[rideId]!;
  const ride = world.rides.cols;
  const layout = isMaze(world, slot) ? world.mazes.get(rideId) : undefined;
  return {
    dir: ride.dir[slot]!,
    entrancePlaced: ride.entrancePlaced[slot]!,
    entranceX: ride.entranceX[slot]!,
    entranceY: ride.entranceY[slot]!,
    entranceBaseLevel: ride.entranceBaseLevel[slot]!,
    exitPlaced: ride.exitPlaced[slot]!,
    exitX: ride.exitX[slot]!,
    exitY: ride.exitY[slot]!,
    exitBaseLevel: ride.exitBaseLevel[slot]!,
    ...(layout ? { mazeStyle: layout.style, mazeTiles: [...layout.tiles.entries()] } : {}),
  };
}

function boardingEqual(a: BoardingSnapshot, b: BoardingSnapshot): boolean {
  return (
    a.dir === b.dir &&
    a.entrancePlaced === b.entrancePlaced &&
    a.entranceX === b.entranceX &&
    a.entranceY === b.entranceY &&
    a.entranceBaseLevel === b.entranceBaseLevel &&
    a.exitPlaced === b.exitPlaced &&
    a.exitX === b.exitX &&
    a.exitY === b.exitY &&
    a.exitBaseLevel === b.exitBaseLevel
  );
}

function hasGuestsTargetingRide(world: World, rideId: number): boolean {
  const targets = world.guests.cols.targetRide;
  for (let i = 0; i < world.guests.count; i++) {
    if (targets[i] === rideId) return true;
  }
  return false;
}

function canRemoveCreatedRide(world: World, rideId: number): string | null {
  if (!world.rides.isAlive(rideId)) return 'Cannot undo: ride no longer exists.';
  const slot = world.rides.idToSlot[rideId]!;
  const ride = world.rides.cols;
  const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
  const isShop = def ? isShopCategory(def.category) : false;
  if (isShop) {
    if (
      ride.guestsServed[slot]! > 0 ||
      ride.boarded[slot]! > 0 ||
      ride.itemSold0[slot]! > 0 ||
      ride.itemSold1[slot]! > 0 ||
      hasGuestsTargetingRide(world, rideId)
    ) {
      return 'Cannot undo: ride is open or has riders.';
    }
    return null;
  }
  if (
    ride.state[slot] !== RideState.Closed ||
    ride.phase[slot] !== RidePhase.Closed ||
    ride.boarded[slot]! > 0 ||
    ride.guestsServed[slot]! > 0 ||
    loadedTrips(world, rideId) > 0 ||
    hasGuestsTargetingRide(world, rideId)
  ) {
    return 'Cannot undo: ride is open or has riders.';
  }
  if (world.track.count[rideId]! > 0) {
    return 'Cannot undo: ride still has track pieces.';
  }
  return null;
}

function isBusyForUndo(world: World, slot: number, rideId: number): boolean {
  const ride = world.rides.cols;
  if (
    ride.state[slot] === RideState.Testing &&
    ride.boarded[slot] === 0 &&
    loadedTrips(world, rideId) === 0
  ) {
    return false;
  }
  return isBusy(world, slot) || loadedTrips(world, rideId) > 0;
}

function validateEntry(world: World, entry: UndoEntry, direction: 'undo' | 'redo'): string | null {
  const verb = direction === 'undo' ? 'undo' : 'redo';
  const sign = direction === 'undo' ? -1 : 1;
  let netCashDelta = 0;
  for (const step of entry.steps) {
    netCashDelta += sign * step.economy.cashDelta;
  }
  if (netCashDelta < 0 && world.economy.cash + netCashDelta < 0) {
    return `Cannot ${verb}: insufficient funds.`;
  }

  for (const step of entry.steps) {
    switch (step.kind) {
      case 'map': {
        const list = direction === 'undo' ? step.patch.elements : step.patch.elements;
        let removed = 0;
        let added = 0;
        for (const change of list) {
          for (let e = world.map.firstElement(change.tile); e >= 0; e = world.map.nextElement(e))
            removed++;
          added += (direction === 'undo' ? change.before : change.after).length;
        }
        if (world.map.elementCount - removed + added > world.map.elementCapacity) {
          return `Cannot ${verb}: map element limit reached.`;
        }
        break;
      }
      case 'track': {
        if (!world.rides.isAlive(step.rideId)) return `Cannot ${verb}: ride no longer exists.`;
        const slot = world.rides.idToSlot[step.rideId]!;
        if (isBusyForUndo(world, slot, step.rideId)) {
          return `Cannot ${verb}: ride is open or has riders.`;
        }
        const target = direction === 'undo' ? step.before : step.after;
        const currentCount = world.track.count[step.rideId]!;
        if (world.track.pieces.freeCount + currentCount < target.pieces.length) {
          return `Cannot ${verb}: track storage is full.`;
        }
        break;
      }
      case 'maze': {
        if (!world.rides.isAlive(step.rideId)) return `Cannot ${verb}: ride no longer exists.`;
        const slot = world.rides.idToSlot[step.rideId]!;
        if (!isMaze(world, slot)) return `Cannot ${verb}: ride is no longer a maze.`;
        if (isBusy(world, slot) || world.rides.cols.boarded[slot]! > 0) {
          return `Cannot ${verb}: ride is open or has riders.`;
        }
        break;
      }
      case 'boarding': {
        if (!world.rides.isAlive(step.rideId)) return `Cannot ${verb}: ride no longer exists.`;
        const slot = world.rides.idToSlot[step.rideId]!;
        const def = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
        const isShop = def ? isShopCategory(def.category) : false;
        if (!isShop && isBusyForUndo(world, slot, step.rideId)) {
          return `Cannot ${verb}: ride is open or has riders.`;
        }
        break;
      }
      case 'createRide': {
        if (direction === 'undo') {
          const reason = canRemoveCreatedRide(world, step.rideId);
          if (reason) return reason;
        } else {
          const resolvedHeight = step.towerHeight ?? defaultRideHeight(step.rideType);
          const placement = validateRidePlacement(
            world,
            step.rideType,
            step.x,
            step.y,
            step.dir & 3,
            resolvedHeight,
            step.mazeSize,
          );
          if (placement !== RideResult.Ok) {
            return 'Cannot redo: site is blocked.';
          }
        }
        break;
      }
      case 'addAnimal': {
        if (direction === 'undo') {
          if (!world.animals.isAlive(step.animalId)) {
            return 'Cannot undo: animal is no longer in the park.';
          }
        } else {
          const species = SPECIES_BY_ID[step.speciesId];
          if (!species) return 'Cannot redo: unknown species.';
          if (!world.animals.freeCount) return 'Cannot redo: park animal limit reached.';
          const tile =
            world.exhibits.exhibitOf(step.tile) === step.exhibitId &&
            (species.marine
              ? world.map.waterLevel[step.tile]! > world.map.heights[step.tile]!
              : world.map.waterLevel[step.tile]! <= world.map.heights[step.tile]!)
              ? step.tile
              : arrivalTile(world, step.exhibitId, Boolean(species.marine));
          if (tile < 0) return 'Cannot redo: exhibit is no longer available.';
        }
        break;
      }
    }
  }
  return null;
}

function applyStep(world: World, step: UndoStep, direction: 'undo' | 'redo'): void {
  switch (step.kind) {
    case 'map':
      applyTilePatch(world, step.patch, direction);
      applyEconomyDelta(world, step.economy, direction);
      break;
    case 'track': {
      const slot = world.rides.idToSlot[step.rideId]!;
      if (world.rides.cols.state[slot] === RideState.Testing) {
        abortRideTest(world, step.rideId);
      }
      const target = direction === 'undo' ? step.before : step.after;
      restoreRideTrack(world, step.rideId, target);
      if (step.patch) applyTilePatch(world, step.patch, direction);
      else {
        refreshRideQueueConnections(world);
        if (world.scenario.zoo?.enabled) refreshExhibits(world, true);
      }
      applyEconomyDelta(world, step.economy, direction);
      break;
    }
    case 'maze': {
      const target = direction === 'undo' ? step.before : step.after;
      const slot = world.rides.idToSlot[step.rideId]!;
      const ride = world.rides.cols;
      world.mazes.set(step.rideId, {
        style: target.style,
        tiles: new Map(target.tiles),
      });
      ride.rideX[slot] = target.rideX;
      ride.rideY[slot] = target.rideY;
      ride.mazeSize[slot] = target.mazeSize;
      ride.baseLevel[slot] = target.baseLevel;
      ride.entrancePlaced[slot] = target.entrancePlaced;
      ride.entranceX[slot] = target.entranceX;
      ride.entranceY[slot] = target.entranceY;
      ride.entranceBaseLevel[slot] = target.entranceBaseLevel;
      ride.exitPlaced[slot] = target.exitPlaced;
      ride.exitX[slot] = target.exitX;
      ride.exitY[slot] = target.exitY;
      ride.exitBaseLevel[slot] = target.exitBaseLevel;
      if (step.patch) applyTilePatch(world, step.patch, direction);
      refreshMaze(world, slot);
      refreshRideQueueConnections(world);
      if (world.scenario.zoo?.enabled) refreshExhibits(world, true);
      applyEconomyDelta(world, step.economy, direction);
      break;
    }
    case 'boarding': {
      const target = direction === 'undo' ? step.before : step.after;
      const slot = world.rides.idToSlot[step.rideId]!;
      if (world.rides.cols.state[slot] === RideState.Testing) {
        abortRideTest(world, step.rideId);
      }
      const ride = world.rides.cols;
      ride.dir[slot] = target.dir;
      ride.entrancePlaced[slot] = target.entrancePlaced;
      ride.entranceX[slot] = target.entranceX;
      ride.entranceY[slot] = target.entranceY;
      ride.entranceBaseLevel[slot] = target.entranceBaseLevel;
      ride.exitPlaced[slot] = target.exitPlaced;
      ride.exitX[slot] = target.exitX;
      ride.exitY[slot] = target.exitY;
      ride.exitBaseLevel[slot] = target.exitBaseLevel;
      if (target.mazeTiles && target.mazeStyle !== undefined) {
        world.mazes.set(step.rideId, {
          style: target.mazeStyle,
          tiles: new Map(target.mazeTiles),
        });
      }
      if (step.patch) applyTilePatch(world, step.patch, direction);
      const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
      if (def && !isShopCategory(def.category)) {
        faceBoardingAwayFromRide(world, slot);
      }
      if (isMaze(world, slot)) refreshMaze(world, slot);
      refreshRideQueueConnections(world);
      refreshStallFronts(world);
      if (world.scenario.zoo?.enabled) refreshExhibits(world, true);
      applyEconomyDelta(world, step.economy, direction);
      break;
    }
    case 'createRide': {
      if (direction === 'undo') {
        const slot = world.rides.idToSlot[step.rideId]!;
        removeRideTrains(world, step.rideId);
        if (isMaze(world, slot)) clearMazeHedges(world, slot);
        cancelCampaignsForRide(world.economy, step.rideId);
        world.rides.despawnId(step.rideId);
        invalidateStationSyncRatings(world);
        refreshRideQueueConnections(world);
        refreshStallFronts(world);
        if (world.scenario.zoo?.enabled) refreshExhibits(world, true);
        applyEconomyDelta(world, step.economy, 'undo');
      } else {
        const def = RIDE_CATALOG[step.rideType];
        const resolvedHeight = step.towerHeight ?? defaultRideHeight(step.rideType);
        const newRideId = createRide(
          world,
          step.rideType,
          step.x,
          step.y,
          step.dir & 3,
          isVariableHeightRide(step.rideType) ? resolvedHeight : undefined,
          step.mazeSize,
        );
        if (newRideId >= 0) {
          step.rideId = newRideId;
          if (def && isShopCategory(def.category)) setRideOpen(world, newRideId, true);
          applyEconomyDelta(world, step.economy, 'redo');
          invalidateStationSyncRatings(world);
          refreshRideQueueConnections(world);
          refreshStallFronts(world);
          if (world.scenario.zoo?.enabled) refreshExhibits(world, true);
        }
      }
      break;
    }
    case 'addAnimal': {
      if (direction === 'undo') {
        const slot = world.animals.idToSlot[step.animalId]!;
        if (slot >= 0) world.animals.despawnSlot(slot);
        applyEconomyDelta(world, step.economy, 'undo');
      } else {
        const species = SPECIES_BY_ID[step.speciesId];
        if (species) {
          const tile =
            world.exhibits.exhibitOf(step.tile) === step.exhibitId &&
            (species.marine
              ? world.map.waterLevel[step.tile]! > world.map.heights[step.tile]!
              : world.map.waterLevel[step.tile]! <= world.map.heights[step.tile]!)
              ? step.tile
              : arrivalTile(world, step.exhibitId, Boolean(species.marine));
          if (tile >= 0) {
            const slot = spawnAnimal(world, species, step.exhibitId, tile, step.sex, step.flags);
            if (slot >= 0) {
              step.animalId = world.animals.slotToId[slot]!;
              step.tile = tile;
              applyEconomyDelta(world, step.economy, 'redo');
            }
          }
        }
      }
      break;
    }
  }
}

/**
 * Bounded, lossless Undo/Redo history for player construction commands.
 * Lives in the simulation worker and attaches to `Simulation` as a `CommandHook`.
 */
export class UndoManager implements CommandHook {
  private readonly undoStack: UndoEntry[] = [];
  private readonly redoStack: UndoEntry[] = [];
  private scratch: MapScratch | null = null;
  private replaying = false;

  constructor(private readonly maxSteps = MAX_UNDO_STEPS) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  get nextUndoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null;
  }

  get nextRedoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  private ensureScratch(map: TileMap): MapScratch {
    if (
      !this.scratch ||
      this.scratch.width !== map.width ||
      this.scratch.height !== map.height ||
      this.scratch.elementCapacity !== map.elementCapacity
    ) {
      this.scratch = createScratch(map);
    }
    return this.scratch;
  }

  beforeCommand(
    world: World,
    command: Command,
    groupId?: number,
    groupLabel?: string,
  ): CaptureToken | null {
    if (this.replaying || !isUndoableCommand(command)) return null;
    const kind = stepKindFor(command);
    const label = groupLabel ?? commandUndoLabel(command);
    const cashBefore = world.economy.cash;
    const monthlyBefore = world.economy.monthlyTotals.slice();
    const token: CaptureToken = {
      kind,
      label,
      groupId,
      cashBefore,
      monthlyBefore,
    };
    if (kind === 'map' || kind === 'track' || kind === 'maze' || kind === 'boarding') {
      captureMapInto(world, this.ensureScratch(world.map));
    }
    if (kind === 'track' && 'rideId' in command) {
      token.rideId = command.rideId;
      token.trackBefore = captureRideTrack(world, command.rideId) ?? undefined;
    } else if (kind === 'maze' && 'rideId' in command) {
      token.rideId = command.rideId;
      token.mazeBefore = captureMaze(world, command.rideId) ?? undefined;
    } else if (kind === 'boarding' && 'rideId' in command) {
      token.rideId = command.rideId;
      token.boardingBefore = captureBoarding(world, command.rideId) ?? undefined;
    } else if (kind === 'createRide' && command.type === 'createRide') {
      const prevRideIds = new Set<number>();
      for (let s = 0; s < world.rides.count; s++) prevRideIds.add(world.rides.slotToId[s]!);
      token.createArgs = {
        rideType: command.rideType,
        x: command.x,
        y: command.y,
        dir: command.dir ?? 0,
        towerHeight: command.towerHeight,
        mazeSize: command.mazeSize,
        prevRideIds,
      };
    } else if (kind === 'addAnimal') {
      const prevAnimalIds = new Set<number>();
      for (let s = 0; s < world.animals.count; s++) prevAnimalIds.add(world.animals.slotToId[s]!);
      token.prevAnimalIds = prevAnimalIds;
    }
    return token;
  }

  afterCommand(world: World, _command: Command, rawToken: unknown): void {
    const token = rawToken as CaptureToken | null;
    if (!token || this.replaying) return;
    const economy = captureEconomyDelta(world, token.cashBefore, token.monthlyBefore);
    let step: UndoStep | null = null;

    switch (token.kind) {
      case 'map': {
        const patch = diffMap(world, this.ensureScratch(world.map));
        if (!isPatchEmpty(patch) || economy.cashDelta !== 0) {
          step = { kind: 'map', patch, economy };
        }
        break;
      }
      case 'track': {
        if (token.rideId === undefined || !token.trackBefore) break;
        const after = captureRideTrack(world, token.rideId);
        if (!after) break;
        const patch = diffMap(world, this.ensureScratch(world.map));
        const hasPatch = !isPatchEmpty(patch);
        if (!rideTrackEqual(token.trackBefore, after) || hasPatch || economy.cashDelta !== 0) {
          step = {
            kind: 'track',
            rideId: token.rideId,
            before: token.trackBefore,
            after,
            patch: hasPatch ? patch : null,
            economy,
          };
        }
        break;
      }
      case 'maze': {
        if (token.rideId === undefined || !token.mazeBefore) break;
        const after = captureMaze(world, token.rideId);
        if (!after) break;
        const patch = diffMap(world, this.ensureScratch(world.map));
        const hasPatch = !isPatchEmpty(patch);
        if (!mazeEqual(token.mazeBefore, after) || hasPatch || economy.cashDelta !== 0) {
          step = {
            kind: 'maze',
            rideId: token.rideId,
            before: token.mazeBefore,
            after,
            patch: hasPatch ? patch : null,
            economy,
          };
        }
        break;
      }
      case 'boarding': {
        if (token.rideId === undefined || !token.boardingBefore) break;
        const after = captureBoarding(world, token.rideId);
        if (!after) break;
        const patch = diffMap(world, this.ensureScratch(world.map));
        const hasPatch = !isPatchEmpty(patch);
        if (!boardingEqual(token.boardingBefore, after) || hasPatch || economy.cashDelta !== 0) {
          step = {
            kind: 'boarding',
            rideId: token.rideId,
            before: token.boardingBefore,
            after,
            patch: hasPatch ? patch : null,
            economy,
          };
        }
        break;
      }
      case 'createRide': {
        const args = token.createArgs;
        if (!args) break;
        let createdId = -1;
        for (let s = 0; s < world.rides.count; s++) {
          const id = world.rides.slotToId[s]!;
          if (!args.prevRideIds.has(id)) {
            createdId = id;
            break;
          }
        }
        if (createdId >= 0) {
          step = {
            kind: 'createRide',
            rideId: createdId,
            rideType: args.rideType,
            x: args.x,
            y: args.y,
            dir: args.dir,
            towerHeight: args.towerHeight,
            mazeSize: args.mazeSize,
            economy,
          };
        }
        break;
      }
      case 'addAnimal': {
        const prevIds = token.prevAnimalIds;
        if (!prevIds) break;
        for (let s = 0; s < world.animals.count; s++) {
          const id = world.animals.slotToId[s]!;
          if (prevIds.has(id)) continue;
          const cols = world.animals.cols;
          const tx = cols.x[s]! >> 8;
          const ty = cols.y[s]! >> 8;
          step = {
            kind: 'addAnimal',
            animalId: id,
            speciesId: cols.species[s]!,
            exhibitId: cols.exhibit[s]!,
            sex: cols.sex[s]! as AnimalSex,
            flags: cols.flags[s]!,
            tile: ty * world.map.width + tx,
            economy,
          };
          break;
        }
        break;
      }
    }

    if (!step) return;
    this.redoStack.length = 0;

    const top = this.undoStack.at(-1);
    if (token.groupId !== undefined && top && top.groupId === token.groupId) {
      top.steps.push(step);
      return;
    }

    this.undoStack.push({
      label: token.label,
      groupId: token.groupId,
      steps: [step],
    });
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.splice(0, this.undoStack.length - this.maxSteps);
    }
  }

  undo(world: World): UndoActionResult {
    const entry = this.undoStack.at(-1);
    if (!entry) return { ok: false, message: 'Nothing to undo' };
    const refusal = validateEntry(world, entry, 'undo');
    if (refusal) return { ok: false, message: refusal };
    this.undoStack.pop();
    this.replaying = true;
    try {
      for (let i = entry.steps.length - 1; i >= 0; i--) {
        applyStep(world, entry.steps[i]!, 'undo');
      }
    } finally {
      this.replaying = false;
    }
    this.redoStack.push(entry);
    return { ok: true, message: `Undid ${entry.label}` };
  }

  redo(world: World): UndoActionResult {
    const entry = this.redoStack.at(-1);
    if (!entry) return { ok: false, message: 'Nothing to redo' };
    const refusal = validateEntry(world, entry, 'redo');
    if (refusal) return { ok: false, message: refusal };
    this.redoStack.pop();
    this.replaying = true;
    try {
      for (let i = 0; i < entry.steps.length; i++) {
        applyStep(world, entry.steps[i]!, 'redo');
      }
    } finally {
      this.replaying = false;
    }
    this.undoStack.push(entry);
    return { ok: true, message: `Redid ${entry.label}` };
  }
}
