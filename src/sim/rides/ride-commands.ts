import { refreshQueueIndex } from './queue-lines';
import { exceedsHeightCap, heightCapDetail } from '../scenario/restrictions';
import { popcount4 } from '../pathfinding/directions';
import type { World } from '../core/world';
import { isFreeMoneyMode } from '../core/cheats';
import { invalidateStationSyncRatings } from './station-sync';
import { callRideMechanic } from '../staff/mechanic-dispatch';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../core/constants';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import { charge, earn } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { cancelCampaignsForRide } from '../economy/marketing';
import { VoucherKind } from '../economy/vouchers';
import {
  PATH_COST_CENTS,
  PATH_ENTRANCE_MARK,
  PATH_EXIT_MARK,
  PathFlag,
  Surface,
} from '../map/tile-map';
import { placePath, recomputePathEdges } from '../map/paths';
import { PIECES_BY_ID } from '../track/catalog';
import { circuitStatus, rotateTile } from '../track/construction';
import { PieceFlag } from '../track/track-types';
import {
  abortCycle,
  abortRideTest,
  canOpenUntestedOpenShuttle,
  invalidateRideTest,
  isTrackRide,
  startRideTest,
} from './coaster';
import { GuestState, HEADING_NONE } from '../guests/guest-store';
import { removeRideTrains } from '../vehicles/ride-trains';
import { faceStallToward, syncAllStallFronts, syncStallFront } from './stall-front';
import {
  isShopCategory,
  setRideInspectionInterval,
  setRideLaps,
  setRideMode,
  setRideOpen,
  setRidePrice,
  setRideQueueLimit,
  setObservationTowerHeight,
  setTrainLayout,
} from './ride-operations';
import type { RideMode } from './ride-modes';
import { RIDE_CATALOG } from './ride-types';
import { rideCoversTile } from './ride-footprint';
import { getHireCourseSignature } from './boat-hire';
import {
  liftExitPath,
  liftLandingLevel,
  rideCourse,
  submarineCourseIsWet,
} from './special-courses';
import { rideBoardingTiles, setBoardingFront } from './ride-boarding';
import { inferBoardingFronts } from './boarding-front';
import type { RideType } from './ride-types';
import { RidePhase, RideState } from './ride-store';
import { RideResult } from './ride-results';
import { stationStyle } from './station-styles';
import { validRideColours } from './ride-colours';
import { isRideMusicStyle } from './ride-music';
import { firstOccupancyBlocker, worldOccupancies } from '../map/occupancy';
import { demolitionRefund } from './ride-refund';
import {
  autoCarveMazeLayout,
  buildMazeTile,
  clearMazeHedges,
  currentMazeRoute,
  isInteriorMazeEdge,
  isMaze,
  refreshMaze,
  removeMazeTile,
  setMazeHedge,
  setMazeWallStyle,
  syncMazePerimeter,
} from './maze';

export type RideCommand =
  | { type: 'placeRideEntrance'; rideId: number; x: number; y: number }
  | { type: 'placeRideExit'; rideId: number; x: number; y: number }
  | { type: 'setRideStatus'; rideId: number; status: 'open' | 'close' | 'test' }
  | { type: 'setRidePrice'; rideId: number; priceCents: number; item?: number }
  | { type: 'setRideQueueLimit'; rideId: number; limit: number }
  | { type: 'setStationStyle'; rideId: number; style: number }
  | ({ type: 'setRideColours'; rideId: number } & (
      { track: number; vehicle?: number } | { track?: number; vehicle: number }
    ))
  | { type: 'setRideMusic'; rideId: number; style: number }
  | { type: 'setRideTrains'; rideId: number; trains: number; cars: number }
  | { type: 'setRideMode'; rideId: number; mode: RideMode }
  | { type: 'setRideLaps'; rideId: number; laps: number }
  /** `minutes` is one of `INSPECTION_INTERVAL_MINUTES`, or 0 for never. */
  | { type: 'setRideInspection'; rideId: number; minutes: number }
  | { type: 'setRideStationSync'; rideId: number; enabled: boolean }
  | { type: 'callRideMechanic'; rideId: number }
  | { type: 'setObservationTowerHeight'; rideId: number; height: number }
  /** Adds (`on`) or removes the wall on edge `edge` (0 = +x .. 3 = -y) of a maze tile. */
  | { type: 'setMazeWall'; rideId: number; x: number; y: number; edge: number; on: boolean }
  /** Places a new tile into a maze (carving a passage or filling solid walls) or edits the shared wall with `carveFrom`. */
  | {
      type: 'mazeBuildTile';
      rideId: number;
      x: number;
      y: number;
      carveFromX?: number;
      carveFromY?: number;
      solid?: boolean;
    }
  /** Removes a tile from an editable maze, refunding its cost and cleaning orphaned gates. */
  | { type: 'mazeRemoveTile'; rideId: number; x: number; y: number }
  /** Switches the wall material style (Hedges, Brick, Ice, Wooden Fence) of a maze. */
  | { type: 'setMazeStyle'; rideId: number; style: number }
  /** Auto-carves a solvable winding labyrinth across all placed tiles of a closed maze. */
  | { type: 'autoCarveMaze'; rideId: number; seed?: number }
  | { type: 'demolishRide'; rideId: number };

function rideFootprintAt(world: World, x: number, y: number): boolean {
  for (let slot = 0; slot < world.rides.count; slot++) {
    const def = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
    if (def?.usesTrack) continue;
    if (rideCoversTile(world, slot, x, y)) return true;
  }
  return false;
}

/** Land level of the station tile of `rideId` orthogonally adjacent to `(x, y)`, if any. */
function adjacentStationLevel(
  world: World,
  rideId: number,
  x: number,
  y: number,
): number | undefined {
  const pieces = world.track.pieces;
  for (let s = 0; s < pieces.count; s++) {
    if (pieces.cols.rideId[s] !== rideId) continue;
    const piece = PIECES_BY_ID[pieces.cols.pieceType[s]];
    if (!(piece.flags & PieceFlag.Station)) continue;
    for (const cell of piece.footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, pieces.cols.dir[s]);
      const sx = pieces.cols.x[s] + rx;
      const sy = pieces.cols.y[s] + ry;
      if (Math.abs(sx - x) + Math.abs(sy - y) === 1) {
        return Math.round(pieces.cols.z[s] / TRACK_STEPS_PER_LEVEL);
      }
    }
  }
  return undefined;
}

/** Open, testing, or mid-cycle (loading, running or unloading). */
export function isBusy(world: World, slot: number): boolean {
  const ride = world.rides.cols;
  return (
    ride.state[slot] === RideState.Open ||
    ride.state[slot] === RideState.Testing ||
    ride.phase[slot] === RidePhase.Loading ||
    ride.phase[slot] === RidePhase.Running ||
    ride.phase[slot] === RidePhase.Unloading
  );
}

/**
 * Re-reads the ride's queue line from the map: the line is connected when it has an open end on
 * an ordinary path (or the entrance is itself on a path), and its length is the queue tiles
 * behind the entrance.
 */
function connectQueueFromEntrance(world: World, slot: number): void {
  const ride = world.rides.cols;
  refreshQueueIndex(world);
  ride.queueLineTiles[slot] = world.queues.tiles[slot];
  ride.queueConnected[slot] = world.queues.joinTile[slot] >= 0 ? 1 : 0;
}

export function refreshRideQueueConnections(world: World): void {
  for (let slot = 0; slot < world.rides.count; slot++) {
    const ride = world.rides.cols;
    const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
    if (def && isShopCategory(def.category)) syncStallFront(world, slot);
    else if (ride.entrancePlaced[slot]) {
      connectQueueFromEntrance(world, slot);
    }
  }
}

/** Re-reads every stall's front after the map changed under it. */
export function refreshStallFronts(world: World): void {
  syncAllStallFronts(world);
}

function findDisembarkTile(world: World, slot: number): [number, number] | null {
  const ride = world.rides.cols;
  const map = world.map;
  const candidates: [number, number][] = [];
  if (ride.exitPlaced[slot]) candidates.push([ride.exitX[slot], ride.exitY[slot]]);
  if (ride.entrancePlaced[slot]) candidates.push([ride.entranceX[slot], ride.entranceY[slot]]);
  for (const [x, y] of candidates)
    if (map.inBounds(x, y) && map.isWalkable(map.index(x, y))) return [x, y];

  let nearest: [number, number] | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!map.isWalkable(map.index(x, y))) continue;
      const candidateDistance = Math.abs(ride.rideX[slot] - x) + Math.abs(ride.rideY[slot] - y);
      if (candidateDistance < distance) {
        nearest = [x, y];
        distance = candidateDistance;
      }
    }
  }
  return nearest;
}

/** Only the gate being placed takes a new front; the ride's other gate keeps its own. */
const ENTRANCE_ONLY = { entrance: true, exit: false } as const;
const EXIT_ONLY = { entrance: false, exit: true } as const;

function placeBoardingTile(
  world: World,
  rideId: number,
  x: number,
  y: number,
  kind: 'entrance' | 'exit',
): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
  if (isShopCategory(def.category)) {
    if (kind !== 'entrance') return RideResult.Blocked;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return RideResult.OutOfBounds;
    return faceStallToward(world, slot, x, y);
  }
  if (isBusy(world, slot)) return RideResult.Busy;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world.map.inBounds(x, y)) {
    return RideResult.OutOfBounds;
  }
  const adjacent = rideBoardingTiles(world, slot).some(
    ([bx, by]) => Math.abs(bx - x) + Math.abs(by - y) === 1,
  );
  if (!adjacent) return RideResult.NotAdjacentToStation;
  const tile = world.map.index(x, y);
  const name = `${def.name} ${rideId + 1}`;
  const liftLevel = liftLandingLevel(world, rideId, kind === 'exit');
  const existingPath = world.map.pathElement(tile, -1);
  const ground = world.map.heights[tile]!;
  const sloped = world.map.slope[tile] !== 0;
  const groundTop = ground + (sloped ? 1 : 0);
  const water = world.map.waterLevel[tile]!;
  const wet = water > ground;
  let pierLevel: number | undefined;
  if (
    liftLevel === undefined &&
    def.usesTrack &&
    (def.trackRules?.course === 'hire' || def.allowsWater)
  ) {
    const stationLevel = adjacentStationLevel(world, rideId, x, y);
    if (stationLevel !== undefined) {
      if (wet || sloped) {
        pierLevel = Math.max(stationLevel, groundTop, water);
      } else if (
        stationLevel > ground &&
        world.map.pathElement(tile, ground) < 0 &&
        world.map.pathElement(tile, stationLevel) >= 0
      ) {
        pierLevel = stationLevel;
      }
    }
  }
  const targetLevel = liftLevel ?? pierLevel;
  const boardingLevel =
    targetLevel ?? (existingPath >= 0 ? world.map.elBase[existingPath]! : ground);
  const base = boardingLevel * Z_STEP;
  if (targetLevel !== undefined && exceedsHeightCap(world, tile, base + Z_STEP)) {
    return RideResult.HeightLimit;
  }
  if (liftLevel !== undefined) {
    if (
      existingPath >= 0 &&
      (world.map.elBase[existingPath] !== liftLevel || world.map.pathSlopeDir(existingPath) >= 0)
    )
      return RideResult.LiftLanding;
  }
  if (!world.cheats.zeroClearance) {
    const obstruction = firstOccupancyBlocker(
      [
        {
          tileX: x,
          tileY: y,
          base,
          clearance: base + Z_STEP,
          kind: kind === 'entrance' ? 'rideEntrance' : 'rideExit',
          name,
        },
      ],
      worldOccupancies(world),
      name,
    );
    if (obstruction) return RideResult.Blocked;
  }
  const otherPlaced = kind === 'entrance' ? ride.exitPlaced[slot] : ride.entrancePlaced[slot];
  const otherX = kind === 'entrance' ? ride.exitX[slot] : ride.entranceX[slot];
  const otherY = kind === 'entrance' ? ride.exitY[slot] : ride.entranceY[slot];
  if (otherPlaced && otherX === x && otherY === y) return RideResult.Blocked;
  if (!world.map.canBuild(tile)) return RideResult.NotOwned;
  if (rideFootprintAt(world, x, y)) return RideResult.Blocked;

  const wanted = kind === 'entrance' ? Surface.Queue : Surface.Path;
  const existingAtLevel = targetLevel !== undefined ? world.map.pathElement(tile, targetLevel) : -1;
  const alreadyRight =
    targetLevel !== undefined
      ? existingAtLevel >= 0 &&
        world.map.pathSlopeDir(existingAtLevel) < 0 &&
        (kind === 'entrance' ? (world.map.elFlags[existingAtLevel] & PathFlag.Queue) !== 0 : true)
      : kind === 'entrance'
        ? world.map.isQueue(tile)
        : world.map.isWalkable(tile);
  if (
    kind === 'entrance' &&
    world.map.isWalkable(tile) &&
    !world.map.isQueue(tile) &&
    popcount4(world.map.pathEdges(tile)) >= 2
  )
    return RideResult.CutsPath;
  if (!alreadyRight) {
    if (!isFreeMoneyMode(world) && world.economy.cash < PATH_COST_CENTS)
      return RideResult.InsufficientFunds;
    if (
      !placePath(
        world.map,
        { x, y, z: targetLevel, queue: wanted === Surface.Queue },
        world.cheats.zeroClearance,
      )
    )
      return liftLevel === undefined ? RideResult.Blocked : RideResult.LiftLanding;
    charge(world, LedgerCategory.Landscaping, PATH_COST_CENTS);
  }
  const placedPath =
    targetLevel !== undefined
      ? world.map.pathElement(tile, targetLevel)
      : world.map.pathElement(tile, -1);
  const finalLevel =
    targetLevel ?? (placedPath >= 0 ? world.map.elBase[placedPath]! : world.map.heights[tile]!);
  const wasPlaced =
    kind === 'entrance' ? ride.entrancePlaced[slot] !== 0 : ride.exitPlaced[slot] !== 0;
  const oldX = kind === 'entrance' ? ride.entranceX[slot] : ride.exitX[slot];
  const oldY = kind === 'entrance' ? ride.entranceY[slot] : ride.exitY[slot];
  const moved = wasPlaced && (oldX !== x || oldY !== y);

  if (moved) {
    setBoardingFront(world, oldX, oldY, -1);
    if (world.map.inBounds(oldX, oldY)) {
      const oldTile = world.map.index(oldX, oldY);
      const oldEl = world.map.pathElement(oldTile, -1);
      if (oldEl >= 0) {
        world.map.elData[oldEl] &= ~(kind === 'entrance' ? PATH_ENTRANCE_MARK : PATH_EXIT_MARK);
      }
      recomputePathEdges(world.map, oldTile);
    }
  }
  if (kind === 'entrance') {
    ride.entranceX[slot] = x;
    ride.entranceY[slot] = y;
    ride.entranceBaseLevel[slot] = finalLevel;
    ride.entrancePlaced[slot] = 1;
    inferBoardingFronts(world, slot, ENTRANCE_ONLY);
    if (moved) {
      refreshQueueIndex(world);
      inferBoardingFronts(world, slot, ENTRANCE_ONLY);
      recomputePathEdges(world.map, tile);
      refreshRideQueueConnections(world);
    } else {
      connectQueueFromEntrance(world, slot);
    }
  } else {
    ride.exitX[slot] = x;
    ride.exitY[slot] = y;
    ride.exitBaseLevel[slot] = finalLevel;
    ride.exitPlaced[slot] = 1;
    inferBoardingFronts(world, slot, EXIT_ONLY);
    if (moved) {
      refreshQueueIndex(world);
      inferBoardingFronts(world, slot, EXIT_ONLY);
      recomputePathEdges(world.map, tile);
      refreshRideQueueConnections(world);
    } else if (ride.entrancePlaced[slot]) {
      connectQueueFromEntrance(world, slot);
    } else {
      // Mark the exit now so it joins only its front edge before any entrance exists.
      refreshQueueIndex(world);
    }
  }
  if (isMaze(world, slot)) {
    syncMazePerimeter(world, slot);
    refreshMaze(world, slot);
  }
  return RideResult.Ok;
}

function setMazeWall(
  world: World,
  rideId: number,
  x: number,
  y: number,
  edge: number,
  on: boolean,
): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  if (!isMaze(world, slot)) return RideResult.Blocked;
  if (isBusy(world, slot)) return RideResult.MazeOpen;
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(edge) ||
    edge < 0 ||
    edge > 3 ||
    !isInteriorMazeEdge(world, slot, x, y, edge)
  )
    return RideResult.MazeOuterEdge;
  return setMazeHedge(world, slot, x, y, edge, on === true) ? RideResult.Ok : RideResult.Blocked;
}

function openRide(world: World, rideId: number): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  const def = RIDE_CATALOG[ride.typeId[slot] as RideType];
  if (ride.state[slot] === RideState.Broken) return RideResult.Broken;
  if (isBusy(world, slot)) return RideResult.Busy;
  const tracked = isTrackRide(world, rideId);
  const status = tracked ? circuitStatus(world, rideId) : null;
  if (tracked && !status!.complete)
    return def.trackRules?.course === 'hire'
      ? RideResult.DockNeedsWater
      : RideResult.TrackIncomplete;
  if (tracked && !ride.tested[slot] && !canOpenUntestedOpenShuttle(world, rideId, status!))
    return RideResult.NotTested;
  if (!isShopCategory(def.category)) {
    if (!ride.entrancePlaced[slot]) return RideResult.NoEntrance;
    if (!ride.exitPlaced[slot]) return RideResult.NoExit;
    if (def.trackRules?.course === 'lift' && liftExitPath(world, rideId, slot) < 0)
      return RideResult.LiftLanding;
    connectQueueFromEntrance(world, slot);
    if (!ride.queueConnected[slot]) return RideResult.NoQueue;
    if (isMaze(world, slot) && !currentMazeRoute(world, slot)) return RideResult.MazeNoRoute;
  }
  return setRideOpen(world, rideId, true) ? RideResult.Ok : RideResult.Busy;
}

/** Compares the authored water before and after a map edit independently of vehicle caches. */
export function mapEditWithCourses(world: World, edit: () => void): void {
  const boats = new Map<number, number>();
  const revision = world.map.revision;
  const { rides } = world;
  for (let slot = 0; slot < rides.count; slot++) {
    const rideId = rides.slotToId[slot];
    if (rideCourse(world, rideId) === 'hire')
      boats.set(rideId, getHireCourseSignature(world, rideId));
  }
  edit();
  if (world.map.revision === revision) return;
  recheckSpecialCourses(world, boats);
}

/** Rechecks routes after map edits; active riders are released before the course is replaced. */
function recheckSpecialCourses(world: World, boats: ReadonlyMap<number, number>): void {
  const { rides } = world;
  for (let slot = 0; slot < rides.count; slot++) {
    const rideId = rides.slotToId[slot];
    const state = rides.cols.state[slot];
    if (state !== RideState.Open && state !== RideState.Testing && !rides.cols.tested[slot])
      continue;
    const course = rideCourse(world, rideId);
    if (course === 'lift' && state === RideState.Open && liftExitPath(world, rideId, slot) < 0) {
      setRideOpen(world, rideId, false);
      reportFeedback(world.feedback, FeedbackDomain.Ride, RideResult.LiftLanding, rideId);
    }
    let invalid = false;
    if (course === 'hire') {
      const signature = getHireCourseSignature(world, rideId);
      invalid = signature === 0 || signature !== boats.get(rideId);
    } else if (course === 'submarine') invalid = !submarineCourseIsWet(world, rideId);
    if (!invalid) continue;
    invalidateRideTest(world, rideId);
    reportFeedback(
      world.feedback,
      FeedbackDomain.Ride,
      course === 'hire' ? RideResult.DockNeedsWater : RideResult.TrackIncomplete,
      rideId,
    );
  }
}

/**
 * Closes every ride that is marked open but could not be opened now: a tracked ride that has not
 * passed a test or has no complete circuit, or any ride with no entrance. The latest closure is
 * reported with its reason.
 */
export function closeInvalidOpenRides(world: World): void {
  const ride = world.rides.cols;
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (ride.state[slot] !== RideState.Open) continue;
    const rideId = world.rides.slotToId[slot];
    let reason = RideResult.Ok;
    if (isTrackRide(world, rideId)) {
      const status = circuitStatus(world, rideId);
      if (!status.complete)
        reason =
          rideCourse(world, rideId) === 'hire'
            ? RideResult.DockNeedsWater
            : RideResult.TrackIncomplete;
      else if (!ride.tested[slot] && !canOpenUntestedOpenShuttle(world, rideId, status))
        reason = RideResult.NotTested;
    }
    const shop = isShopCategory(RIDE_CATALOG[ride.typeId[slot] as RideType]?.category ?? '');
    if (reason === RideResult.Ok && !shop && !ride.entrancePlaced[slot])
      reason = RideResult.NoEntrance;
    if (
      reason === RideResult.Ok &&
      rideCourse(world, rideId) === 'lift' &&
      liftExitPath(world, rideId, slot) < 0
    )
      reason = RideResult.LiftLanding;
    if (reason === RideResult.Ok) continue;
    ride.state[slot] = RideState.Closed;
    abortCycle(world, slot);
    removeRideTrains(world, rideId);
    reportFeedback(world.feedback, FeedbackDomain.Ride, reason, rideId);
  }
}

function closeRide(world: World, rideId: number): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  if (world.rides.cols.state[slot] === RideState.Testing) {
    abortRideTest(world, rideId);
    return RideResult.Ok;
  }
  if (world.rides.cols.state[slot] === RideState.Broken) return RideResult.Broken;
  return setRideOpen(world, rideId, false) ? RideResult.Ok : RideResult.NoSuchRide;
}

function startFlatRideTest(world: World, rideId: number): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  if (ride.state[slot] === RideState.Broken) return RideResult.Broken;
  if (isBusy(world, slot)) return RideResult.Busy;
  ride.tested[slot] = 0;
  ride.state[slot] = RideState.Testing;
  ride.phase[slot] = RidePhase.Running;
  ride.phaseTicks[slot] = ride.runTicks[slot];
  return RideResult.Ok;
}

function demolishRide(world: World, rideId: number): RideResult {
  if (!world.rides.isAlive(rideId)) return RideResult.NoSuchRide;
  const slot = world.rides.idToSlot[rideId];
  const ride = world.rides.cols;
  const refund = demolitionRefund(world, rideId);
  const disembarkTile = findDisembarkTile(world, slot);

  if (ride.state[slot] === RideState.Testing) abortRideTest(world, rideId);
  removeRideTrains(world, rideId);
  const guests = world.guests.cols;
  for (let guest = 0; guest < world.guests.count; guest++) {
    if (guests.voucherTarget[guest] === rideId) {
      guests.voucherKind[guest] = VoucherKind.None;
      guests.voucherTarget[guest] = -1;
    }
    if (guests.targetRide[guest] !== rideId) continue;
    const access = disembarkTile ?? [ride.rideX[slot], ride.rideY[slot]];
    guests.x[guest] = access[0]! * TILE_UNITS + (TILE_UNITS >> 1);
    guests.y[guest] = access[1]! * TILE_UNITS + (TILE_UNITS >> 1);
    guests.z[guest] = world.map.heightAt(guests.x[guest], guests.y[guest]);
    guests.heading[guest] = HEADING_NONE;
    guests.targetRide[guest] = -1;
    guests.targetX[guest] = access[0]!;
    guests.targetY[guest] = access[1]!;
    guests.navGoal[guest] = 0;
    guests.pathCursor[guest] = 0;
    guests.pathHistory0[guest] = 0;
    guests.pathHistory1[guest] = 0;
    guests.pathHistory2[guest] = 0;
    guests.pathHistory3[guest] = 0;
    guests.navSteps[guest] = 0;
    guests.state[guest] = GuestState.Wandering;
  }
  if (isMaze(world, slot)) clearMazeHedges(world, slot);
  earn(world, LedgerCategory.RideConstruction, refund);
  cancelCampaignsForRide(world.economy, rideId);
  world.rides.despawnId(rideId);
  invalidateStationSyncRatings(world);
  return RideResult.Ok;
}

export function applyRideCommand(world: World, c: RideCommand): RideResult {
  let result: RideResult;
  switch (c.type) {
    case 'placeRideEntrance':
      result = placeBoardingTile(world, c.rideId, c.x, c.y, 'entrance');
      break;
    case 'placeRideExit':
      result = placeBoardingTile(world, c.rideId, c.x, c.y, 'exit');
      break;
    case 'setRideStatus':
      result =
        c.status === 'open'
          ? openRide(world, c.rideId)
          : c.status === 'close'
            ? closeRide(world, c.rideId)
            : isTrackRide(world, c.rideId)
              ? startRideTest(world, c.rideId)
              : startFlatRideTest(world, c.rideId);
      break;
    case 'setRidePrice':
      result = setRidePrice(world, c.rideId, c.priceCents, c.item ?? 0)
        ? RideResult.Ok
        : RideResult.Blocked;
      break;
    case 'setStationStyle': {
      const slot = world.rides.idToSlot[c.rideId] ?? -1;
      const definition = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
      if (!definition) result = RideResult.NoSuchRide;
      else if (isShopCategory(definition.category) || !stationStyle(c.style))
        result = RideResult.Blocked;
      else {
        world.rides.cols.stationStyle[slot] = c.style;
        result = RideResult.Ok;
      }
      break;
    }
    case 'setRideColours': {
      const slot = world.rides.idToSlot[c.rideId] ?? -1;
      const definition = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
      if (!definition) result = RideResult.NoSuchRide;
      else if (
        isShopCategory(definition.category) ||
        (!definition.usesTrack && c.track !== undefined) ||
        !validRideColours(c.track, c.vehicle)
      )
        result = RideResult.Blocked;
      else {
        if (c.track !== undefined) world.rides.cols.trackColour[slot] = c.track;
        if (c.vehicle !== undefined) world.rides.cols.vehicleColour[slot] = c.vehicle;
        result = RideResult.Ok;
      }
      break;
    }
    case 'setRideMusic': {
      const slot = world.rides.idToSlot[c.rideId] ?? -1;
      const definition = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
      if (!definition) result = RideResult.NoSuchRide;
      else if (isShopCategory(definition.category) || !isRideMusicStyle(c.style))
        result = RideResult.Blocked;
      else {
        world.rides.cols.musicStyle[slot] = c.style;
        result = RideResult.Ok;
      }
      break;
    }
    case 'setRideQueueLimit':
      result = setRideQueueLimit(world, c.rideId, c.limit) ? RideResult.Ok : RideResult.Blocked;
      break;
    case 'setRideTrains':
      result = setTrainLayout(world, c.rideId, c.trains, c.cars);
      break;
    case 'setRideMode':
      result = !world.rides.isAlive(c.rideId)
        ? RideResult.NoSuchRide
        : setRideMode(world, c.rideId, c.mode)
          ? RideResult.Ok
          : RideResult.Busy;
      if (result === RideResult.Ok && rideCourse(world, c.rideId) === 'hire')
        invalidateRideTest(world, c.rideId);
      break;
    case 'setRideLaps':
      result = setRideLaps(world, c.rideId, c.laps);
      break;
    case 'callRideMechanic':
      result = callRideMechanic(world, c.rideId);
      break;
    case 'setRideStationSync': {
      const slot = world.rides.idToSlot[c.rideId] ?? -1;
      if (slot < 0) result = RideResult.NoSuchRide;
      else {
        const definition = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
        if (definition.category !== 'coaster' || !definition.usesTrack) result = RideResult.Blocked;
        else {
          world.rides.cols.syncAdjacentStations[slot] = c.enabled ? 1 : 0;
          invalidateStationSyncRatings(world);
          result = RideResult.Ok;
        }
      }
      break;
    }
    case 'setRideInspection':
      result = !world.rides.isAlive(c.rideId)
        ? RideResult.NoSuchRide
        : setRideInspectionInterval(world, c.rideId, c.minutes)
          ? RideResult.Ok
          : RideResult.Blocked;
      break;
    case 'setObservationTowerHeight':
      result = setObservationTowerHeight(world, c.rideId, c.height);
      break;
    case 'setMazeWall':
      result = setMazeWall(world, c.rideId, c.x, c.y, c.edge, c.on);
      break;
    case 'mazeBuildTile': {
      if (!world.rides.isAlive(c.rideId)) result = RideResult.NoSuchRide;
      else {
        const slot = world.rides.idToSlot[c.rideId]!;
        if (!isMaze(world, slot)) result = RideResult.Blocked;
        else if (isBusy(world, slot)) result = RideResult.MazeOpen;
        else result = buildMazeTile(world, slot, c.x, c.y, c.carveFromX, c.carveFromY, c.solid);
      }
      break;
    }
    case 'mazeRemoveTile': {
      if (!world.rides.isAlive(c.rideId)) result = RideResult.NoSuchRide;
      else {
        const slot = world.rides.idToSlot[c.rideId]!;
        if (!isMaze(world, slot)) result = RideResult.Blocked;
        else if (isBusy(world, slot)) result = RideResult.MazeOpen;
        else result = removeMazeTile(world, slot, c.x, c.y);
      }
      break;
    }
    case 'setMazeStyle': {
      if (!world.rides.isAlive(c.rideId)) result = RideResult.NoSuchRide;
      else {
        const slot = world.rides.idToSlot[c.rideId]!;
        if (!isMaze(world, slot)) result = RideResult.Blocked;
        else result = setMazeWallStyle(world, slot, c.style);
      }
      break;
    }
    case 'autoCarveMaze': {
      if (!world.rides.isAlive(c.rideId)) result = RideResult.NoSuchRide;
      else {
        const slot = world.rides.idToSlot[c.rideId]!;
        if (!isMaze(world, slot)) result = RideResult.Blocked;
        else if (isBusy(world, slot)) result = RideResult.MazeOpen;
        else result = autoCarveMazeLayout(world, slot, c.seed);
      }
      break;
    }
    case 'demolishRide':
      result = demolishRide(world, c.rideId);
      break;
  }
  const detail = result === RideResult.HeightLimit ? heightCapDetail(world) : '';
  reportFeedback(world.feedback, FeedbackDomain.Ride, result, c.rideId, detail);
  return result;
}
