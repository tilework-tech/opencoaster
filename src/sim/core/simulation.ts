import type { Command } from './commands';
import { applyCheatCommand, isFreeMoneyMode } from './cheats';
import type { CommandHook } from './undo';
import { heightCapDetail, rideTypeForbidden } from '../scenario/restrictions';
import type { System } from './system';
import { World } from './world';
import type { WorldOptions } from './world';
import { spawnGuest } from '../guests/guest-store';
import { applyMapCommand } from '../map/map-commands';
import { PathAddition } from '../map/paths';
import {
  fireStaff,
  hireStaff,
  renameStaff,
  setStaffCostume,
  setStaffOrder,
  setStaffKindPatrolTile,
  setStaffPatrolTile,
  spawnStaff,
} from '../staff/staff-store';
import { setFlowerBed } from '../staff/grounds';
import { guestSystem } from '../guests/guest-system';
import { vandalismSystem } from '../guests/vandalism';
import { staffSystem } from '../staff/staff-system';
import { vehicleSystem } from '../vehicles/vehicle-system';
import { litterSystem } from '../guests/litter-system';
import { rideSystem } from '../rides/ride-system';
import { FeedbackDomain, reportFeedback } from './feedback';
import type { CommandFeedback } from './feedback';
import { RideResult } from '../rides/ride-results';
import { coasterSystem } from '../rides/coaster-system';
import {
  applyRideCommand,
  refreshRideQueueConnections,
  mapEditWithCourses,
  refreshStallFronts,
} from '../rides/ride-commands';
import { createRide, isShopCategory, setRideOpen } from '../rides/ride-operations';
import { validateRidePlacement } from '../rides/ride-footprint';
import type { RideType } from '../rides/ride-types';
import { RIDE_CATALOG } from '../rides/ride-types';
import {
  defaultRideHeight,
  isValidRideHeight,
  isVariableHeightRide,
  variableHeightRideCost,
} from '../rides/observation-tower';
import { trackSystem } from '../track/track-system';
import { applyTrackCommand } from '../track/track-commands';
import { setPersonPosition } from './person-position';
import { LedgerCategory } from '../economy/ledger';
import { economySystem } from '../economy/economy-system';
import { parkInputsSystem } from '../economy/park-inputs';
import { charge } from '../economy/api';
import { cashAtTile } from './visual-events';
import { rideQueueSystem } from '../rides/queue-system';
import { setParkEntrance } from '../guests/park';
import { purgeExteriorMess } from '../guests/park-interior';
import { weatherSystem } from '../weather/weather-system';
import { researchSystem } from '../research/research-system';
import { scenarioSystem } from '../scenario/scenario-system';
import { applyEconomyCommand } from '../economy/actions';
import { applyResearchAction, isUnlocked } from '../research/research';

import { animalSystem } from '../zoo/animal-system';
import { barrierSystem } from '../zoo/barrier-system';
import { refreshExhibits } from '../zoo/exhibits';
import { applyZooCommand } from '../zoo/commands';
import {
  applySetLandOwnership,
  enterEditorMode,
  finalizeEditorScenario,
  placeEditorEntrance,
} from '../editor/editor-commands';

/**
 * Fixed execution order. Adding a system means adding one line here; ordering is part of the
 * determinism contract, so changes should be deliberate and reviewed.
 */
export const SYSTEM_ORDER: readonly System[] = [
  weatherSystem,
  researchSystem,
  trackSystem,
  rideSystem,
  rideQueueSystem,
  vehicleSystem,
  coasterSystem,
  barrierSystem,
  staffSystem,
  animalSystem,
  guestSystem,
  vandalismSystem,
  litterSystem,
  parkInputsSystem,
  economySystem,
  scenarioSystem,
];

// Preserves pre-Zoo tick order for historical continuation tests.
const LEGACY_SYSTEM_ORDER = SYSTEM_ORDER.flatMap((system) => {
  if (system === staffSystem) return [guestSystem, staffSystem];
  if (system === animalSystem || system === barrierSystem || system === guestSystem) return [];
  return [system];
});

function constructionCue(command: Command): 'build' | 'place' | 'demolish' {
  switch (command.type) {
    case 'clearScenery':
    case 'demolishRide':
    case 'removePath':
    case 'removeScenery':
    case 'removeTrack':
      return 'demolish';
    case 'editTileElement':
      return command.action === 'delete' ? 'demolish' : 'place';
    case 'setPathAddition':
      return command.addition === PathAddition.None ? 'demolish' : 'place';
    case 'setMazeWall':
      return command.on ? 'place' : 'demolish';
    case 'sceneryBrush':
    case 'stampBlueprint':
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

function applyCreateRide(
  w: World,
  type: RideType,
  x: number,
  y: number,
  dir: number,
  towerHeight?: number,
  mazeSize?: number,
): void {
  const report = (code: RideResult, rideId = -1): void =>
    reportFeedback(
      w.feedback,
      FeedbackDomain.Ride,
      code,
      rideId,
      code === RideResult.HeightLimit ? heightCapDetail(w) : '',
    );
  const definition = RIDE_CATALOG[type];
  const resolvedHeight = towerHeight ?? defaultRideHeight(type);
  const cost = isVariableHeightRide(type)
    ? variableHeightRideCost(type, definition?.cost ?? 0, resolvedHeight)
    : (definition?.cost ?? 0);
  if (!definition || !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(dir))
    return report(RideResult.OutOfBounds);
  if (isVariableHeightRide(type) && !isValidRideHeight(type, resolvedHeight))
    return report(RideResult.Blocked);
  if (rideTypeForbidden(w, type)) return report(RideResult.RideTypeForbidden);
  if (!isUnlocked(w, type)) return report(RideResult.ResearchRequired);
  if (!isFreeMoneyMode(w) && w.economy.cash < cost) return report(RideResult.InsufficientFunds);
  const placement = validateRidePlacement(w, type, x, y, dir & 3, resolvedHeight, mazeSize);
  if (placement !== RideResult.Ok) return report(placement);

  const rideId = createRide(w, type, x, y, dir & 3, resolvedHeight, mazeSize);
  if (rideId < 0) return report(RideResult.Blocked);
  if (isShopCategory(definition.category)) setRideOpen(w, rideId, true);
  charge(w, LedgerCategory.RideConstruction, cost);
  report(RideResult.Ok, rideId);
}

/** Capture an edit's anchor before a removal can discard its position. */
function constructionTile(world: World, command: Command): readonly [number, number] | undefined {
  if ('x' in command && 'y' in command) {
    const x = command.x + ('width' in command ? Math.floor((command.width - 1) / 2) : 0);
    const y =
      command.y +
      ('height' in command && 'width' in command ? Math.floor((command.height - 1) / 2) : 0);
    return [x, y];
  }
  if (command.type === 'sceneryBrush') {
    const tile = command.brush.tiles[0];
    return tile && [tile.x, tile.y];
  }
  if (command.type === 'placePathRun') {
    const piece = command.placements[0];
    return piece && [piece.x, piece.y];
  }
  if (command.type === 'demolishRide') {
    const slot = world.rides.idToSlot[command.rideId];
    if (slot >= 0) return [world.rides.cols.rideX[slot], world.rides.cols.rideY[slot]];
  }
  if (command.type === 'removeTrack') {
    const slot = world.track.pieces.idToSlot[command.pieceId];
    if (slot >= 0) return [world.track.pieces.cols.x[slot], world.track.pieces.cols.y[slot]];
  }
  if (command.type === 'completeCircuit') {
    const piece = command.pieces[0];
    return piece && [piece.x, piece.y];
  }
  if (command.type === 'editTileElement') {
    return [command.target.x, command.target.y];
  }
}

export class Simulation {
  readonly world: World;
  private commandHook?: CommandHook;
  private pending: {
    command: Command;
    complete?: (feedback: CommandFeedback | null) => void;
    groupId?: number;
    groupLabel?: string;
  }[] = [];

  /** Accepts options for a new world, or an existing world (for example one just deserialised). */
  constructor(opts: WorldOptions | World) {
    this.world = opts instanceof World ? opts : new World(opts);
    refreshExhibits(this.world);
  }

  /** Attaches or removes a hook called around each applied command (used by UndoManager). */
  setCommandHook(hook?: CommandHook): void {
    this.commandHook = hook;
  }

  enqueue(
    command: Command,
    complete?: (feedback: CommandFeedback | null) => void,
    groupId?: number,
    groupLabel?: string,
  ): void {
    this.pending.push({ command, complete, groupId, groupLabel });
  }

  /** Applies accepted commands without advancing time or running simulation systems. */
  applyPendingCommands(): boolean {
    if (this.pending.length === 0) return false;
    const w = this.world;
    const commands = this.pending;
    this.pending = [];
    refreshExhibits(w);
    let pendingExhibitRefresh = false;
    let batchAudioEmitted = false;
    const isBatch = commands.length > 3;
    for (let i = 0; i < commands.length; i++) {
      const { command, complete, groupId, groupLabel } = commands[i]!;
      const priorFeedback = complete ? { ...w.feedback } : null;
      const mapRevision = w.map.revision;
      const rides = w.rides.count;
      const tracks = w.track.pieces.count;
      const cash = w.economy.cash;
      const anchor = constructionTile(w, command);
      const hookToken = this.commandHook?.beforeCommand(w, command, groupId, groupLabel);
      this.apply(command);
      this.commandHook?.afterCommand(w, command, hookToken);
      if (anchor && w.economy.cash !== cash)
        cashAtTile(w, anchor[0], anchor[1], w.economy.cash - cash);
      const placedBoardingTile =
        (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') &&
        w.feedback.code === RideResult.Ok;
      const trackOrBoarding =
        command.type === 'placeRideEntrance' ||
        command.type === 'placeRideExit' ||
        command.type === 'placeTrack' ||
        command.type === 'completeCircuit' ||
        command.type === 'removeTrack';
      const nextCommand = commands[i + 1]?.command;
      const nextIsTrackOrBoarding =
        nextCommand !== undefined &&
        (nextCommand.type === 'placeRideEntrance' ||
          nextCommand.type === 'placeRideExit' ||
          nextCommand.type === 'placeTrack' ||
          nextCommand.type === 'completeCircuit' ||
          nextCommand.type === 'removeTrack');
      if (trackOrBoarding && nextIsTrackOrBoarding) {
        pendingExhibitRefresh = true;
      } else {
        refreshExhibits(w, trackOrBoarding || pendingExhibitRefresh);
        pendingExhibitRefresh = false;
      }
      if (complete && priorFeedback) {
        const feedback = w.feedback.seq === priorFeedback.seq ? null : { ...w.feedback };
        Object.assign(w.feedback, priorFeedback);
        complete(feedback);
      }
      if (
        w.map.revision !== mapRevision ||
        w.rides.count !== rides ||
        w.track.pieces.count !== tracks ||
        placedBoardingTile
      ) {
        if (!isBatch || !trackOrBoarding || !batchAudioEmitted) {
          w.audioEvents.push({ id: ++w.audioEventSequence, type: constructionCue(command) });
          if (isBatch && trackOrBoarding) batchAudioEmitted = true;
        }
      }
    }
    if (pendingExhibitRefresh) refreshExhibits(w, true);
    return true;
  }

  /** Advances the world by exactly one tick. */
  step(): void {
    const w = this.world;
    this.applyPendingCommands();
    const systems = w.scenario.zoo?.enabled ? SYSTEM_ORDER : LEGACY_SYSTEM_ORDER;
    for (const system of systems) system.update(w);
    w.tick++;
  }

  private apply(c: Command): void {
    const w = this.world;
    switch (c.type) {
      case 'cheat':
        applyCheatCommand(w, c.action);
        break;
      case 'setEditorMode':
        if (c.enabled) enterEditorMode(w);
        else w.editorMode = false;
        break;
      case 'setLandOwnership':
        applySetLandOwnership(w, c);
        break;
      case 'placeEditorEntrance':
        placeEditorEntrance(w, c.x, c.y, c.side);
        break;
      case 'finalizeEditorScenario':
        finalizeEditorScenario(w, c.scenario);
        break;
      case 'zoo': {
        const version = w.map.pathVersion;
        applyZooCommand(w, c.action);
        if (w.map.pathVersion !== version) refreshRideQueueConnections(w);
        break;
      }
      case 'spawnGuests':
        for (let i = 0; i < c.count; i++) if (!spawnGuest(w)) break;
        break;
      case 'spawnStaff':
        for (let i = 0; i < c.count; i++) if (!spawnStaff(w, c.kind)) break;
        break;
      case 'setParkEntrance':
        if (setParkEntrance(w, c.x, c.y)) purgeExteriorMess(w);
        break;
      case 'hireStaff':
        hireStaff(w, c.kind);
        break;
      case 'fireStaff':
        fireStaff(w, c.staffId);
        break;
      case 'setStaffPatrolTile':
        setStaffPatrolTile(w, c.staffId, c.x, c.y, c.enabled);
        break;
      case 'setStaffKindPatrolTile':
        setStaffKindPatrolTile(w, c.kind, c.x, c.y, c.enabled);
        break;
      case 'renameStaff':
        renameStaff(w, c.staffId, c.name);
        break;
      case 'setStaffCostume':
        setStaffCostume(w, c.staffId, c.costume);
        break;
      case 'setPersonPosition':
        setPersonPosition(w, c.person, c.personId, c.x, c.y);
        break;
      case 'setStaffOrder':
        setStaffOrder(w, c.staffId, c.order, c.enabled);
        break;
      case 'setFlowerBed':
        setFlowerBed(w, c.x, c.y, c.enabled);
        break;
      case 'createRide':
        applyCreateRide(w, c.rideType, c.x, c.y, c.dir ?? 0, c.towerHeight, c.mazeSize);
        break;
      case 'placeRideEntrance':
      case 'placeRideExit':
      case 'setRideStatus':
      case 'setRidePrice':
      case 'setRideQueueLimit':
      case 'setStationStyle':
      case 'setRideColours':
      case 'setRideMusic':
      case 'setObservationTowerHeight':
      case 'setRideTrains':
      case 'setRideMode':
      case 'setRideLaps':
      case 'setRideStationSync':
      case 'callRideMechanic':
      case 'setRideInspection':
      case 'setMazeWall':
      case 'mazeBuildTile':
      case 'mazeRemoveTile':
      case 'setMazeStyle':
      case 'autoCarveMaze':
      case 'demolishRide':
        applyRideCommand(w, c);
        break;
      default: {
        const pathVersion = w.map.pathVersion;
        mapEditWithCourses(w, () => applyMapCommand(w, c));
        if (w.map.pathVersion !== pathVersion) refreshRideQueueConnections(w);
        else refreshStallFronts(w);
        break;
      }
      case 'economy':
        reportFeedback(w.feedback, FeedbackDomain.Economy, applyEconomyCommand(w, c.action));
        break;
      case 'research':
        applyResearchAction(w.research, c.action);
        break;
      case 'placeTrack':
      case 'completeCircuit':
      case 'removeTrack':
        applyTrackCommand(w, c);
        break;
    }
  }
}
