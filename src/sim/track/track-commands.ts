import { catalogIdOwner } from '../core/catalog-ids';
import { isFreeMoneyMode } from '../core/cheats';
import type { World } from '../core/world';
import { exceedsHeightCap, heightCapDetail } from '../scenario/restrictions';
import type { Command } from '../core/commands';
import { TRACK_STEPS_PER_LEVEL, TRACK_Z_STEP, Z_STEP } from '../core/constants';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import { charge } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { ElementType, Surface } from '../map/tile-map';
import { trackClearanceForRide, worldOccupancies } from '../map/occupancy';
import type { OccupancyVolume } from '../map/occupancy';
import { rideCoversTile } from '../rides/ride-footprint';
import { badTunnelEntry, undergroundTiles } from './clearance';
import { invalidateRideTest, isTrackRide, loadedTrips } from '../rides/coaster';
import { hireDockHasOpenWater, hireGuidewayIsWet } from '../rides/boat-hire';
import { liftRiseLevels, submergedGuideway } from '../rides/special-courses';
import { detachStrandedGates } from '../rides/ride-boarding';
import { isBusy } from '../rides/ride-commands';
import { enableBlockSections } from '../rides/ride-operations';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import { PIECES, PIECES_BY_ID } from './catalog';
import {
  attachPoint,
  checkTrackSpace,
  getConstructionCursor,
  insertTrack,
  trackPlacementVolumes,
  placeTrack,
  removeTrack,
  rotateTile,
  validatePlacement,
} from './construction';
import type { ClearanceJoin, PlaceRequest } from './construction';
import { MAX_PIECES_PER_RIDE, MAX_TRACK_RIDES } from './track-store';
import { PieceFlag, PieceMode, TrackNotice, TrackResult, TrackWarning } from './track-types';
import type { Direction } from './track-types';
import { rulesAllowPiece, trackRulesRefusal } from './piece-rules';
import {
  acceptsCircuit,
  exitConnector,
  findCircuit,
  MAX_CIRCUIT_PIECES,
  nearCircuitStart,
  sameConnector,
} from './circuit-search';
import type { CircuitPiece, CircuitPlan, Connector } from './circuit-search';

export { trackRulesRefusal };

export type TrackCommand = Extract<
  Command,
  { type: 'placeTrack' | 'removeTrack' | 'completeCircuit' }
>;

/** Limits imposed by the ride type (see `RideTypeDef.trackRules`). */
function checkRideRules(world: World, req: PlaceRequest): TrackResult {
  const def = PIECES_BY_ID[req.pieceType];
  if (!def || req.rideId < 0 || req.rideId >= MAX_TRACK_RIDES || !world.rides.isAlive(req.rideId)) {
    return TrackResult.Ok;
  }
  const rules =
    RIDE_CATALOG[world.rides.cols.typeId[world.rides.idToSlot[req.rideId]] as RideType]?.trackRules;
  if (
    catalogIdOwner('track', req.pieceType) === 'W5' &&
    !rules?.allowedPieces?.includes(req.pieceType)
  )
    return TrackResult.PieceNotAllowed;
  if (!rules) return TrackResult.Ok;
  const refusal = trackRulesRefusal(rules, def, req.mode, rules.waterCurrent ?? false);
  if (refusal !== TrackResult.Ok) return refusal;
  if (rules.course === 'lift' && world.track.count[req.rideId] > 0)
    return TrackResult.SinglePlatform;
  if (rules.course === 'lift' && req.z % TRACK_STEPS_PER_LEVEL !== 0)
    return TrackResult.NotConnected;
  let top = 0;
  for (const cell of def.footprint) top = Math.max(top, cell.zMax);
  const liftRise = rules.course === 'lift' ? liftRiseLevels(world, req.rideId) * Z_STEP : 0;
  if (req.z * TRACK_Z_STEP + Math.max(top, liftRise) > rules.maxLevel * Z_STEP)
    return TrackResult.TooHigh;
  return TrackResult.Ok;
}

/** Whether the piece's structure rises above the scenario's height cap on any tile it covers. */
function trackAboveCap(world: World, req: PlaceRequest): boolean {
  const base = req.z * TRACK_Z_STEP;
  const slot = world.rides.idToSlot[req.rideId];
  const course = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType]?.trackRules?.course;
  const liftRise = course === 'lift' ? liftRiseLevels(world, req.rideId) * Z_STEP : 0;
  return PIECES_BY_ID[req.pieceType].footprint.some((cell) => {
    const [rx, ry] = rotateTile(cell.i, cell.j, req.dir);
    return exceedsHeightCap(
      world,
      world.map.index(req.x + rx, req.y + ry),
      base + Math.max(cell.zMax, liftRise),
    );
  });
}

function ownsFootprint(world: World, req: PlaceRequest): boolean {
  const map = world.map;
  for (const cell of PIECES_BY_ID[req.pieceType].footprint) {
    const [rx, ry] = rotateTile(cell.i, cell.j, req.dir);
    if (!map.canBuild(map.index(req.x + rx, req.y + ry))) return false;
  }
  return true;
}

/** True when a below-ground section of the piece would run under a ride, a footpath or water. */
function tunnelBlocked(world: World, req: PlaceRequest): boolean {
  const map = world.map;
  for (const tile of undergroundTiles(map, req.pieceType, req.x, req.y, req.z, req.dir)) {
    if (map.waterLevel[tile] > map.heights[tile]) return true;
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e))
      if (map.elType[e] === ElementType.Path) return true;
    const x = tile % map.width;
    const y = (tile / map.width) | 0;
    for (let slot = 0; slot < world.rides.count; slot++)
      if (rideCoversTile(world, slot, x, y)) return true;
  }
  return false;
}

/**
 * Everything that decides whether a placement command succeeds: ride-type rules, geometry,
 * ownership of every tile the piece covers, and the park's cash.
 */
export function validatePlaceCommand(
  world: World,
  req: PlaceRequest,
  validateGeometry = () => validatePlacement(world, req),
  cash = world.economy.cash,
): TrackResult {
  const rules = checkRideRules(world, req);
  if (rules !== TrackResult.Ok) return rules;
  const geometry = validateGeometry();
  if (geometry !== TrackResult.Ok) return geometry;
  if (trackAboveCap(world, req)) return TrackResult.HeightLimit;
  const rideSlot = world.rides.idToSlot[req.rideId];
  const rideType = world.rides.cols.typeId[rideSlot] as RideType;
  const def = RIDE_CATALOG[rideType];
  const piece = PIECES_BY_ID[req.pieceType];
  if (
    def?.trackRules?.course === 'submarine' &&
    piece.shape !== 'station' &&
    !submergedGuideway(world.map, piece, req.x, req.y, req.z, req.dir)
  )
    return TrackResult.NeedsWater;
  if (def?.trackRules?.course === 'hire') {
    if (piece.shape === 'station') {
      if (!hireDockHasOpenWater(world.map, req.x, req.y, req.z, req.dir))
        return TrackResult.DockNeedsWater;
    } else if (!hireGuidewayIsWet(world.map, piece, req.x, req.y, req.z, req.dir)) {
      return TrackResult.NeedsWater;
    }
  }
  if (!def?.allowsWater) {
    for (const cell of PIECES_BY_ID[req.pieceType].footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, req.dir);
      const tile = world.map.index(req.x + rx, req.y + ry);
      if (
        world.map.surface[tile] === Surface.Water &&
        world.map.waterLevel[tile] > world.map.heights[tile]
      )
        return TrackResult.OverWater;
    }
  }
  if (!world.cheats.zeroClearance && tunnelBlocked(world, req)) return TrackResult.TunnelBlocked;
  if (badTunnelEntry(world.map, req.pieceType, req.x, req.y, req.z, req.dir))
    return TrackResult.TunnelEntry;
  if (!ownsFootprint(world, req)) return TrackResult.NotOwned;
  if (!isFreeMoneyMode(world) && cash < piece.cost) return TrackResult.InsufficientFunds;
  return TrackResult.Ok;
}

/** The warning for a piece that would follow a chain lift's last piece onto an inversion. */
function placementWarning(
  world: World,
  c: Extract<TrackCommand, { type: 'placeTrack' }>,
): TrackWarning | null {
  const t = world.track;
  if (!(PIECES_BY_ID[c.pieceType].flags & PieceFlag.Inverted)) return null;
  const attach = attachPoint(world, { ...c, dir: c.dir as Direction, mode: c.mode as PieceMode });
  if (typeof attach === 'number' || attach.after < 0) return null;
  const previous = t.pieces.idToSlot[attach.after];
  return t.pieces.cols.mode[previous] === PieceMode.ChainLift
    ? TrackWarning.LiftIntoInversion
    : null;
}

function applyPlace(world: World, c: Extract<TrackCommand, { type: 'placeTrack' }>): TrackResult {
  const req: PlaceRequest = {
    rideId: c.rideId,
    pieceType: c.pieceType,
    x: c.x,
    y: c.y,
    z: c.z,
    dir: c.dir as Direction,
    mode: c.mode as PieceMode,
  };
  const result = validatePlaceCommand(world, req);
  if (result !== TrackResult.Ok) {
    if (result === TrackResult.HeightLimit) world.track.lastBlockerName = heightCapDetail(world);
    world.track.lastResult = result;
    world.track.lastPiece = -1;
    return result;
  }
  placeTrack(world, req);
  charge(world, LedgerCategory.RideConstruction, PIECES_BY_ID[req.pieceType].cost);
  invalidateRideTest(world, req.rideId);
  if (req.mode === PieceMode.BlockBrake) enableBlockSections(world, req.rideId);
  return TrackResult.Ok;
}

/**
 * Track can only change under a ride that is closed with its trains home and empty: not while it
 * is open or testing, while a train is out, or while riders are aboard.
 */
function rideInUse(world: World, rideId: number): boolean {
  if (!isTrackRide(world, rideId)) return false;
  return isBusy(world, world.rides.idToSlot[rideId]) || loadedTrips(world, rideId) > 0;
}

interface CircuitEnds {
  start: Connector;
  target: Connector;
  head: ClearanceJoin;
  tail: ClearanceJoin;
  ride: NonNullable<(typeof RIDE_CATALOG)[RideType]>;
}

function circuitEnds(world: World, rideId: number): CircuitEnds | null {
  if (
    !Number.isInteger(rideId) ||
    rideId < 0 ||
    rideId >= MAX_TRACK_RIDES ||
    !isTrackRide(world, rideId) ||
    rideInUse(world, rideId)
  )
    return null;
  const rideSlot = world.rides.idToSlot[rideId];
  const ride = RIDE_CATALOG[world.rides.cols.typeId[rideSlot] as RideType];
  if (!ride || !acceptsCircuit(ride, world.rides.cols.mode[rideSlot])) return null;
  const start = getConstructionCursor(world, rideId);
  if (!start.hasTrack || start.closed) return null;
  const { pieces, head, tail, count } = world.track;
  const { cols, idToSlot } = pieces;
  const headId = head[rideId];
  const headSlot = idToSlot[headId];
  const station = PIECES_BY_ID[cols.pieceType[headSlot]];
  if (station.shape !== 'station' || cols.prev[headSlot] >= 0) return null;
  const target: Connector = {
    x: cols.x[headSlot],
    y: cols.y[headSlot],
    z: cols.z[headSlot],
    dir: cols.dir[headSlot] as Direction,
    slope: station.entrySlope,
    bank: station.entryBank,
  };
  if (!nearCircuitStart(start, target)) return null;
  // A closure must include the whole ride, including any pieces left by an earlier edit.
  let at = headId;
  let length = 0;
  let last = -1;
  while (at >= 0 && length < count[rideId]) {
    last = at;
    at = cols.next[idToSlot[at]];
    length++;
  }
  if (at >= 0 || last !== tail[rideId] || length !== count[rideId]) return null;
  return {
    ride,
    start,
    target,
    head: { id: headId, pieceType: station.id },
    tail: { id: last, pieceType: cols.pieceType[idToSlot[last]] },
  };
}

interface CircuitStep {
  piece: CircuitPiece;
  join: ClearanceJoin;
  volumes: OccupancyVolume[];
  cost: number;
}

/** Shares the regular placement checks while accounting for the path already proposed. */
function circuitValidator(world: World, rideId: number, ends: CircuitEnds) {
  const tileKey = (volume: OccupancyVolume) => volume.tileY * world.map.width + volume.tileX;
  const occupied = new Map<number, OccupancyVolume[]>();
  for (const volume of worldOccupancies(world, true)) {
    const key = tileKey(volume);
    const tile = occupied.get(key);
    if (tile) tile.push(volume);
    else occupied.set(key, [volume]);
  }
  const clearance = trackClearanceForRide(world, rideId);
  return (
    piece: CircuitPiece,
    path: readonly CircuitStep[],
    closes: boolean,
    reportBlocker: (name: string) => void = () => {},
  ): CircuitStep | TrackResult => {
    const previous = path.at(-1);
    const cost = previous?.cost ?? 0;
    const def = PIECES_BY_ID[piece.pieceType];
    const req = { ...piece, rideId, mode: PieceMode.Normal };
    const join = { id: -2 - path.length, pieceType: def.id };
    const volumes = trackPlacementVolumes(req, clearance);
    for (const volume of volumes) volume.trackPiece = join.id;
    const result = validatePlaceCommand(
      world,
      req,
      () =>
        checkTrackSpace(
          world,
          req,
          volumes,
          previous?.join ?? ends.tail,
          closes ? ends.head : null,
          (candidate) => [
            ...(occupied.get(tileKey(candidate)) ?? []),
            ...path.flatMap((step) => step.volumes),
          ],
          reportBlocker,
        ),
      world.economy.cash - cost,
    );
    return result === TrackResult.Ok ? { piece, join, volumes, cost: cost + def.cost } : result;
  };
}

function allowedCircuitPiece(ride: CircuitEnds['ride'], def: (typeof PIECES)[number]): boolean {
  return (
    def.shape !== 'station' &&
    !(def.flags & PieceFlag.Reverser) &&
    rulesAllowPiece(ride.trackRules, def)
  );
}

/** Finds a short, affordable connection without editing the park. */
export function previewCircuit(world: World, rideId: number): CircuitPlan | null {
  const ends = circuitEnds(world, rideId);
  if (!ends) return null;
  const maxPieces = Math.min(
    MAX_CIRCUIT_PIECES,
    world.track.pieces.freeCount,
    MAX_PIECES_PER_RIDE - world.track.count[rideId],
  );
  if (maxPieces < 1) return null;
  const validate = circuitValidator(world, rideId, ends);
  const steps = findCircuit<CircuitStep>(
    ends.start,
    ends.target,
    PIECES.filter((piece) => allowedCircuitPiece(ends.ride, piece)),
    maxPieces,
    (piece, path, closes) => {
      const result = validate(piece, path, closes);
      return typeof result === 'number' ? null : result;
    },
  );
  return steps && { pieces: steps.map((step) => step.piece), cost: steps.at(-1)!.cost };
}

function applyCircuit(
  world: World,
  { rideId, pieces }: Extract<TrackCommand, { type: 'completeCircuit' }>,
): TrackResult {
  const ends = circuitEnds(world, rideId);
  if (!ends || pieces.length < 1 || pieces.length > MAX_CIRCUIT_PIECES)
    return TrackResult.NotConnected;
  if (world.track.count[rideId] + pieces.length > MAX_PIECES_PER_RIDE)
    return TrackResult.TooManyPieces;
  if (world.track.pieces.freeCount < pieces.length) return TrackResult.StoreFull;
  const validate = circuitValidator(world, rideId, ends);
  const path: CircuitStep[] = [];
  let end = ends.start;
  for (const piece of pieces) {
    const def = PIECES_BY_ID[piece.pieceType];
    if (!def || !allowedCircuitPiece(ends.ride, def)) return TrackResult.PieceNotAllowed;
    if (!sameConnector(end, { ...piece, slope: def.entrySlope, bank: def.entryBank }))
      return TrackResult.NotConnected;
    end = exitConnector(piece, def);
    const closes = sameConnector(end, ends.target);
    if (closes !== (path.length === pieces.length - 1)) return TrackResult.NotConnected;
    const step = validate(piece, path, closes, (name) => (world.track.lastBlockerName = name));
    if (typeof step === 'number') return step;
    path.push(step);
  }

  let after = ends.tail.id;
  for (const piece of pieces) {
    after = insertTrack(
      world,
      { ...piece, rideId, mode: PieceMode.Normal },
      {
        after,
        before: piece === pieces.at(-1) ? ends.head.id : -1,
      },
    );
    charge(world, LedgerCategory.RideConstruction, PIECES_BY_ID[piece.pieceType].cost);
  }
  invalidateRideTest(world, rideId);
  return TrackResult.Ok;
}

/** Applies a track command; the outcome is recorded in `world.track.lastResult` and feedback. */
export function applyTrackCommand(world: World, c: TrackCommand): TrackResult {
  let result: TrackResult;
  let code: number;
  if (rideInUse(world, c.rideId)) {
    world.track.lastResult = TrackResult.RideBusy;
    world.track.lastPiece = -1;
    result = code = TrackResult.RideBusy;
  } else if (c.type === 'completeCircuit') {
    world.track.lastBlockerName = '';
    result = applyCircuit(world, c);
    world.track.lastResult = result;
    if (result !== TrackResult.Ok) world.track.lastPiece = -1;
    if (result === TrackResult.HeightLimit) world.track.lastBlockerName = heightCapDetail(world);
    code = result === TrackResult.Ok ? TrackNotice.CircuitCompleted : result;
  } else if (c.type === 'placeTrack') {
    const warning = placementWarning(world, c);
    result = applyPlace(world, c);
    code = result === TrackResult.Ok && warning !== null ? warning : result;
  } else {
    result = removeTrack(world, c.rideId, c.pieceId);
    if (result === TrackResult.Ok) {
      invalidateRideTest(world, c.rideId);
      detachStrandedGates(world, world.rides.idToSlot[c.rideId]);
    }
    code = result === TrackResult.Ok ? TrackNotice.Removed : result;
  }
  reportFeedback(world.feedback, FeedbackDomain.Track, code, c.rideId, world.track.lastBlockerName);
  return result;
}
