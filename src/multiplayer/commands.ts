import { isValidMazeSize } from '../sim/rides/maze-size';
import { isValidMazeWallStyle } from '../sim/rides/maze-store';
import type { Command } from '../sim/core/commands';
import { canPaintLandAppearance, MAX_EDIT_SIZE } from '../sim/map/land';
import { LandAction } from '../sim/map/land-tool';
import { PathAddition } from '../sim/map/paths';
import { PATH_RAILINGS, PATH_STYLES } from '../sim/map/styles';
import { isWallScenery, SCENERY_BY_ID, SCENERY_SIGN_LENGTH } from '../sim/map/scenery';
import { validSceneryColour } from '../sim/map/scenery-colours';
import { canBrushScenery, MAX_SCENERY_BRUSH_TILES } from '../sim/map/scenery-brush';
import { MAX_ELEMENT_BASE, MAX_HEIGHT } from '../sim/map/tile-map';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { RideMode } from '../sim/rides/ride-modes';
import { stationStyle } from '../sim/rides/station-styles';
import { validRideColours } from '../sim/rides/ride-colours';
import { MAX_CIRCUIT_PIECES } from '../sim/track/circuit-search';
import { MAX_TRACK_RIDES } from '../sim/track/track-store';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { acceptsHeading } from '../sim/track/track-headings';
import { PieceMode } from '../sim/track/track-types';
import { isRideMusicStyle } from '../sim/rides/ride-music';
import { isEntertainerCostume, isStaffKind, isStaffOrderId } from '../sim/staff/staff-store';
import { isZooAction } from '../sim/zoo/commands';
import type { GameInput, PreviewRequest } from '../worker/protocol';

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown, min = 0, max = 0x7fff_ffff): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function trackPlacement(value: Record<string, unknown>): boolean {
  return (
    position(value) &&
    integer(value.z, 0, 255) &&
    integer(value.dir, 0, 7) &&
    integer(value.pieceType) &&
    Object.hasOwn(PIECES_BY_ID, value.pieceType) &&
    acceptsHeading(PIECES_BY_ID[value.pieceType], value.dir)
  );
}

function optional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

const dir = (value: unknown) => integer(value, 0, 3);
const bool = (value: unknown) => typeof value === 'boolean';
const tile = (value: unknown) => integer(value, 0, 65_535);
const height = (value: unknown) => integer(value, 0, MAX_HEIGHT);
const elementHeight = (value: unknown) => integer(value, 0, MAX_ELEMENT_BASE);
const position = (value: Record<string, unknown>) => tile(value.x) && tile(value.y);
const area = (value: Record<string, unknown>) =>
  position(value) &&
  integer(value.width, 1, MAX_EDIT_SIZE) &&
  integer(value.height, 1, MAX_EDIT_SIZE);
const scenery = (value: unknown) => integer(value) && Object.hasOwn(SCENERY_BY_ID, value);
const rideType = (value: unknown) => integer(value) && Object.hasOwn(RIDE_CATALOG, value);

function landAppearance(material: unknown, edge: unknown): boolean {
  if ((material !== undefined && !integer(material)) || (edge !== undefined && !integer(edge)))
    return false;
  return canPaintLandAppearance(material, edge);
}

function isSceneryPlacement(value: Record<string, unknown>): boolean {
  return (
    position(value) &&
    scenery(value.item) &&
    optional(value.rotation, dir) &&
    optional(value.z, elementHeight) &&
    optional(value.primaryColor, validSceneryColour) &&
    optional(value.secondaryColor, validSceneryColour) &&
    optional(
      value.text,
      (text) => typeof text === 'string' && Array.from(text).length <= SCENERY_SIGN_LENGTH,
    )
  );
}

function isTileInspectorEdit(value: Record<string, unknown>): boolean {
  if (
    value.action !== 'nudgeUp' &&
    value.action !== 'nudgeDown' &&
    value.action !== 'rotate' &&
    value.action !== 'delete'
  )
    return false;
  if (!record(value.target)) return false;
  const t = value.target;
  if (t.kind !== 'scenery' && t.kind !== 'barrier' && t.kind !== 'path') return false;
  return (
    position(t) && elementHeight(t.base) && optional(t.item, scenery) && optional(t.facing, dir)
  );
}

function isSceneryBrush(value: unknown): boolean {
  return (
    record(value) &&
    Array.isArray(value.tiles) &&
    value.tiles.length > 0 &&
    value.tiles.length <= MAX_SCENERY_BRUSH_TILES &&
    value.tiles.every((point) => record(point) && position(point)) &&
    (value.item === undefined
      ? bool(value.flowers)
      : value.flowers === undefined &&
        scenery(value.item) &&
        canBrushScenery(Number(value.item)) &&
        dir(value.rotation))
  );
}

function isPath(value: unknown): boolean {
  return (
    record(value) &&
    position(value) &&
    optional(value.z, elementHeight) &&
    optional(value.slope, (v) => integer(v, -1, 3)) &&
    optional(value.queue, bool) &&
    optional(value.style, (v) => integer(v, 0, PATH_STYLES.length - 1)) &&
    optional(value.railing, (v) => integer(v, 0, PATH_RAILINGS.length - 1)) &&
    optional(value.linkFrom, dir) &&
    optional(value.linkEnd, bool)
  );
}

function pathRun(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.length <= 256 && value.every(isPath);
}

function economy(value: unknown): boolean {
  if (!record(value)) return false;
  switch (value.type) {
    case 'borrow':
    case 'repay':
    case 'setAdmissionPrice':
      return integer(value.cents);
    case 'setPriceMode':
      return integer(value.mode, 0, 2);
    case 'startCampaign':
      return (
        integer(value.campaignId, 0, 255) &&
        integer(value.weeks, 1, 255) &&
        optional(value.targetId, integer)
      );
    default:
      return false;
  }
}

function research(value: unknown): boolean {
  if (!record(value)) return false;
  switch (value.type) {
    case 'setFunding':
      return integer(value.level, 0, 3);
    case 'setCategories':
      return integer(value.mask);
    case 'setPriority':
      return (
        Array.isArray(value.itemIds) &&
        value.itemIds.length <= 256 &&
        value.itemIds.every((id) => integer(id))
      );
    default:
      return false;
  }
}

function allowed(command: Record<string, unknown>): boolean {
  const { x, y, z, rideId, staffId } = command;
  switch (command.type) {
    case 'zoo':
      return isZooAction(command.action);
    case 'placePath':
      return isPath(command);
    case 'placePathRun':
      return pathRun(command.placements);
    case 'removePath':
      return position(command) && optional(z, elementHeight);
    case 'setPathAddition':
      return (
        position(command) && integer(command.addition, PathAddition.None, PathAddition.QueueTv)
      );
    case 'placeScenery':
      return isSceneryPlacement(command);
    case 'sceneryBrush':
      return isSceneryBrush(command.brush);
    case 'removeScenery':
      return position(command) && optional(command.edge, dir) && optional(z, elementHeight);
    case 'editTileElement':
      return isTileInspectorEdit(command);
    case 'setTileHeight':
      return position(command) && height(command.height);
    case 'raiseLand':
    case 'lowerLand':
      return (
        area(command) &&
        optional(command.corner, dir) &&
        optional(command.corners, (v) => integer(v, 1, 15)) &&
        optional(command.sheer, bool)
      );
    case 'flattenLand':
      return (
        area(command) &&
        tile(command.anchorX) &&
        tile(command.anchorY) &&
        optional(command.sheer, bool)
      );
    case 'smoothLand':
    case 'raiseWater':
    case 'lowerWater':
    case 'clearScenery':
      return area(command);
    case 'setWater':
      return area(command) && height(command.level);
    case 'paintLand':
      return area(command) && landAppearance(command.surface, command.edge);
    case 'buyLand':
      return area(command) && bool(command.rights);
    case 'setFlowerBed':
      return position(command) && bool(command.enabled);
    case 'createRide':
      return (
        position(command) &&
        rideType(command.rideType) &&
        optional(command.dir, dir) &&
        optional(command.towerHeight, (v) => integer(v, 0, 255)) &&
        optional(command.mazeSize, isValidMazeSize)
      );
    case 'placeTrack':
      return (
        trackPlacement(command) &&
        integer(rideId) &&
        integer(command.mode, PieceMode.Normal, PieceMode.HoldingBrake)
      );
    case 'completeCircuit':
      return (
        integer(rideId, 0, MAX_TRACK_RIDES - 1) &&
        Array.isArray(command.pieces) &&
        command.pieces.length > 0 &&
        command.pieces.length <= MAX_CIRCUIT_PIECES &&
        command.pieces.every((piece) => record(piece) && trackPlacement(piece))
      );
    case 'removeTrack':
      return integer(rideId) && integer(command.pieceId);
    case 'placeRideEntrance':
    case 'placeRideExit':
      return integer(rideId) && position(command);
    case 'setMazeWall':
      return integer(rideId) && position(command) && dir(command.edge) && bool(command.on);
    case 'mazeBuildTile':
      return (
        integer(rideId) &&
        position(command) &&
        optional(command.carveFromX, tile) &&
        optional(command.carveFromY, tile) &&
        optional(command.solid, bool)
      );
    case 'mazeRemoveTile':
      return integer(rideId) && position(command);
    case 'setMazeStyle':
      return integer(rideId) && isValidMazeWallStyle(command.style);
    case 'autoCarveMaze':
      return integer(rideId) && optional(command.seed, integer);
    case 'setRideStatus':
      return (
        integer(rideId) &&
        typeof command.status === 'string' &&
        ['open', 'close', 'test'].includes(command.status)
      );
    case 'setRidePrice':
      return integer(rideId) && integer(command.priceCents) && optional(command.item, integer);
    case 'setStationStyle':
      return integer(rideId) && integer(command.style) && stationStyle(command.style) !== undefined;
    case 'setRideColours':
      return integer(rideId) && validRideColours(command.track, command.vehicle);
    case 'setRideMusic':
      return integer(rideId) && isRideMusicStyle(command.style);
    case 'setRideQueueLimit':
      return integer(rideId) && integer(command.limit, 0, 65_535);
    case 'setRideTrains':
      return integer(rideId) && integer(command.trains, 1, 255) && integer(command.cars, 1, 255);
    case 'setRideMode':
      return integer(rideId) && integer(command.mode) && Object.hasOwn(RideMode, command.mode);
    case 'setRideLaps':
      return integer(rideId) && integer(command.laps, 1, 10);
    case 'setRideStationSync':
      return integer(rideId) && bool(command.enabled);
    case 'callRideMechanic':
      return integer(rideId);
    case 'setRideInspection':
      return integer(rideId) && integer(command.minutes, 0, 255);
    case 'setObservationTowerHeight':
      return integer(rideId) && integer(command.height, 0, 255);
    case 'demolishRide':
      return integer(rideId);
    case 'hireStaff':
      return isStaffKind(command.kind);
    case 'fireStaff':
      return integer(staffId);
    case 'renameStaff':
      return integer(staffId) && typeof command.name === 'string' && command.name.length <= 64;
    case 'setStaffCostume':
      return integer(staffId) && isEntertainerCostume(command.costume);
    case 'setStaffOrder':
      return integer(staffId) && isStaffOrderId(command.order) && bool(command.enabled);
    case 'setStaffPatrolTile':
      return integer(staffId) && position(command) && bool(command.enabled);
    case 'setStaffKindPatrolTile':
      return isStaffKind(command.kind) && position(command) && bool(command.enabled);
    case 'setPersonPosition':
      return (
        (command.person === 'guest' || command.person === 'staff') &&
        integer(command.personId) &&
        integer(x, 0, 0xff_ffff) &&
        integer(y, 0, 0xff_ffff)
      );
    case 'economy':
      return economy(command.action);
    case 'research':
      return research(command.action);
    default:
      return false;
  }
}

export function readCommand(value: unknown): Command | null {
  return record(value) && allowed(value) ? (value as Command) : null;
}

function wallPlacement(value: unknown): boolean {
  if (!record(value)) return false;
  if (value.type === 'placeScenery')
    return isSceneryPlacement(value) && dir(value.rotation) && isWallScenery(Number(value.item));
  return (value.type === 'placeBarrier' || value.type === 'setGate') && isZooAction(value);
}

function preview(value: Record<string, unknown>): boolean {
  switch (value.type) {
    case 'previewCircuit':
    case 'requestTrackTelemetry':
      return integer(value.rideId, 0, MAX_TRACK_RIDES - 1);
    case 'previewBlueprint':
      return (
        integer(value.originX, -64, 512) &&
        integer(value.originY, -64, 512) &&
        integer(value.verticalOffset, -64, 64) &&
        record(value.blueprint)
      );
    case 'previewPaths':
      return pathRun(value.placements);
    case 'previewWalls':
      return (
        Array.isArray(value.placements) &&
        value.placements.length > 0 &&
        value.placements.length <= 256 &&
        value.placements.every(wallPlacement)
      );
    case 'previewSceneryBrush':
      return isSceneryBrush(value.brush);
    case 'previewScenery':
      return record(value.spot) && isSceneryPlacement(value.spot) && dir(value.spot.rotation);
    case 'previewLand':
      return (
        record(value.edit) &&
        area(value.edit) &&
        integer(value.edit.action, 0, LandAction.Paint) &&
        (value.edit.action !== LandAction.Paint ||
          landAppearance(value.edit.material, value.edit.edge)) &&
        optional(value.edit.corners, (v) => integer(v, 1, 15)) &&
        optional(value.edit.anchorX, tile) &&
        optional(value.edit.anchorY, tile) &&
        optional(value.edit.sheer, bool)
      );
    case 'previewArea':
      return (
        record(value.edit) &&
        area(value.edit) &&
        (value.edit.tool === 'clear' || (value.edit.tool === 'water' && bool(value.edit.lower)))
      );
    default:
      return false;
  }
}

export function readInput(value: unknown): GameInput | null {
  if (!record(value)) return null;
  if (value.type === 'command') {
    const command = readCommand(value.command);
    return command ? { type: 'command', command } : null;
  }
  return integer(value.id, 1) && preview(value) ? (value as PreviewRequest) : null;
}

/** Ordered requests are unique within a connection. Preview work has its own rate limit. */
export class PlayerRequests {
  private lastId = 0;
  private windowStart = -Infinity;
  private commands = 0;
  private previews = 0;

  accept(id: unknown, kind: 'command' | 'preview', now: number): boolean {
    if (!integer(id, this.lastId + 1)) return false;
    this.lastId = id;
    if (now - this.windowStart >= 1_000) {
      this.windowStart = now;
      this.commands = 0;
      this.previews = 0;
    }
    return kind === 'command' ? ++this.commands <= 20 : ++this.previews <= 20;
  }
}
