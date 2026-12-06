import { MAX_ANIMALS } from '../sim/zoo/animal-store';
import { Simulation } from '../sim/core/simulation';
import { UndoManager } from '../sim/core/undo';
import type { World } from '../sim/core/world';
import { MAX_GUESTS, MAX_LITTER, MAX_STAFF, MAX_VEHICLES } from '../sim/core/constants';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { prepareSandbox } from '../sim/scenario/sandbox';
import { enterEditorMode, generateEditorPreset } from '../sim/editor/editor-commands';
import { materializeAmbientTrees } from '../sim/map/ambient-trees';
import { deserialize, serialize } from '../save/save';
import { FixedStepScheduler } from './scheduler';
import { createSnapshot, SNAPSHOT_RIDE_CAPACITY, snapshotBuffers, writeSnapshot } from './snapshot';
import { planLand } from '../sim/map/land-tool';
import { planArea } from '../sim/map/area-tools';
import { extractMapData } from './map-data';
import { previewPathRun, previewScenery, previewSceneryBrush } from '../sim/map/map-commands';
import { previewCircuit } from '../sim/track/track-commands';
import { previewAreaBlueprint } from '../sim/map/area-blueprint';
import { getRideTrackTelemetry } from '../sim/vehicles/track-telemetry';
import { previewWallRun } from '../sim/map/wall-preview';
import type { ScenerySpot } from '../sim/map/map-commands';
import { SceneryResult } from '../sim/map/scenery';
import { overlappingRideNames } from '../sim/map/occupancy';
import type { PathPlacement } from '../sim/map/paths';
import type { Snapshot } from './snapshot';
import type { Command } from '../sim/core/commands';
import type { FromWorker, InitMessage, ToWorker } from './protocol';

export interface Port {
  post(msg: FromWorker, transfer?: ArrayBuffer[]): void;
}

const SNAPSHOT_POOL = 3;
const STATS_INTERVAL_MS = 500;
/** Max wall-clock time spent stepping inside one pump() call so 8×/16× Hyper-Speed never stalls frames. */
const PUMP_BUDGET_MS = 14;

function isConstructionCommand(command: Command): boolean {
  switch (command.type) {
    case 'cheat':
    case 'setEditorMode':
    case 'setLandOwnership':
    case 'placeEditorEntrance':
    case 'finalizeEditorScenario':
    case 'zoo':
    case 'createRide':
    case 'setStationStyle':
    case 'setRideColours':
    case 'setRideMusic':
    case 'setRideStationSync':
    case 'callRideMechanic':
    case 'placeRideEntrance':
    case 'placeRideExit':
    case 'setMazeWall':
    case 'placeTrack':
    case 'completeCircuit':
    case 'removeTrack':
    case 'setTileHeight':
    case 'raiseLand':
    case 'lowerLand':
    case 'smoothLand':
    case 'flattenLand':
    case 'setWater':
    case 'raiseWater':
    case 'lowerWater':
    case 'clearScenery':
    case 'paintLand':
    case 'placePath':
    case 'placePathRun':
    case 'removePath':
    case 'setPathAddition':
    case 'placeScenery':
    case 'sceneryBrush':
    case 'stampBlueprint':
    case 'removeScenery':
    case 'editTileElement':
    case 'buyLand':
    case 'setFlowerBed':
    case 'setPersonPosition':
    case 'setStaffCostume':
      return true;
    default:
      return false;
  }
}

/**
 * Worker-side driver, kept free of `self`/DOM so it can run (and be tested) in plain Node.
 * The worker entry feeds it messages and calls pump() from a timer.
 */
export class SimRunner {
  private sim: Simulation | null = null;
  private readonly sched = new FixedStepScheduler();
  private pool: Snapshot[] = [];
  /** Tile count the pooled snapshots were sized for; a larger map replaces the pool. */
  private poolTiles = 0;
  private poolMapWidth = 0;
  private poolMapHeight = 0;
  private emaMs = 0;
  private maxMs = 0;
  private lastStats = 0;
  private mapRevision = 0;
  private snapshotIntervalMs = 0;
  private snapshotRevision = 0;
  private lastSnapshot = -Infinity;
  /** Ticks have advanced since the last published snapshot. */
  private snapshotDue = false;
  private sharedPark = false;
  private pausedCommands: Extract<ToWorker, { type: 'command' }>[] = [];
  private readonly undoManager = new UndoManager();
  private nextUndoGroupId = 0;
  private activeUndoGroup: { id: number; label?: string } | null = null;
  private lastPublishedCanUndo = false;
  private lastPublishedCanRedo = false;
  private lastPublishedUndoLabel: string | null = null;
  private lastPublishedRedoLabel: string | null = null;

  constructor(
    private readonly port: Port,
    private readonly clock: () => number,
  ) {}

  handle(msg: ToWorker): void {
    switch (msg.type) {
      case 'init':
        this.init(msg);
        break;
      case 'command':
        if (this.sim) {
          if (msg.command.type === 'cheat' && this.sharedPark) break;
          if (this.sched.paused && !this.sharedPark && !isConstructionCommand(msg.command)) {
            this.pausedCommands.push(msg);
            break;
          }
          this.enqueue(this.sim, msg, this.activeUndoGroup?.id, this.activeUndoGroup?.label);
          if (this.sched.paused) this.flush(this.sim);
        }
        break;
      case 'commandBatch':
        if (this.sim && msg.commands.length > 0) {
          const groupId = this.activeUndoGroup?.id ?? ++this.nextUndoGroupId;
          const groupLabel = msg.label ?? this.activeUndoGroup?.label;
          let enqueued = false;
          for (const command of msg.commands) {
            if (command.type === 'cheat' && this.sharedPark) continue;
            if (this.sched.paused && !this.sharedPark && !isConstructionCommand(command)) {
              this.pausedCommands.push({ type: 'command', command });
            } else {
              this.enqueue(this.sim, { type: 'command', command }, groupId, groupLabel);
              enqueued = true;
            }
          }
          if (this.sched.paused && enqueued) this.flush(this.sim);
        }
        break;
      case 'beginUndoGroup':
        if (!this.sharedPark) {
          this.activeUndoGroup = { id: ++this.nextUndoGroupId, label: msg.label };
        }
        break;
      case 'endUndoGroup':
        this.activeUndoGroup = null;
        break;
      case 'undo':
      case 'redo':
        this.handleUndoRedo(msg.type);
        break;
      case 'setSpeed':
        this.sched.speed = msg.multiplier;
        break;
      case 'setPaused':
        if (this.sim) {
          if (msg.paused && !this.sched.paused) {
            this.flush(this.sim);
            if (this.lastSnapshot === -Infinity) this.snapshotDue = true;
          }
          if (!msg.paused) this.enqueuePaused(this.sim);
        }
        this.sched.paused = msg.paused;
        break;
      case 'setSharedPark':
        this.sharedPark = msg.enabled;
        if (msg.enabled) {
          this.undoManager.clear();
          this.activeUndoGroup = null;
          this.sim?.setCommandHook(undefined);
        } else {
          this.sim?.setCommandHook(this.undoManager);
        }
        this.postUndoState();
        if (this.sim && this.sched.paused && msg.enabled) {
          this.enqueuePaused(this.sim);
          this.flush(this.sim);
        }
        break;
      case 'setSnapshotInterval':
        this.snapshotIntervalMs = Math.max(0, msg.ms);
        break;
      case 'recycle':
        if (msg.snapshot.buildable.length >= this.poolTiles) this.pool.push(msg.snapshot);
        break;
      case 'save':
        this.save();
        break;
      case 'load':
        this.load(msg.bytes, msg.editorMode === true);
        break;
      case 'previewCircuit':
        this.port.post({
          type: 'circuitPreview',
          id: msg.id,
          plan: this.sim ? previewCircuit(this.sim.world, msg.rideId) : null,
        });
        break;
      case 'requestTrackTelemetry':
        this.port.post({
          type: 'trackTelemetry',
          id: msg.id,
          telemetry: this.sim ? getRideTrackTelemetry(this.sim.world, msg.rideId) : null,
        });
        break;
      case 'previewBlueprint':
        this.port.post({
          type: 'blueprintPreview',
          id: msg.id,
          preview: this.sim
            ? previewAreaBlueprint(
                this.sim.world,
                msg.originX,
                msg.originY,
                msg.verticalOffset,
                msg.blueprint,
              )
            : null,
        });
        break;
      case 'previewPaths':
        this.previewPaths(msg.id, msg.placements);
        break;
      case 'previewLand':
        if (this.sim)
          this.port.post({
            type: 'landPreview',
            id: msg.id,
            plan: planLand(this.sim.world, msg.edit),
          });
        break;
      case 'previewArea':
        if (this.sim)
          this.port.post({
            type: 'areaPreview',
            id: msg.id,
            plan: planArea(this.sim.world, msg.edit),
          });
        break;
      case 'previewSceneryBrush':
        this.port.post({
          type: 'sceneryBrushPreview',
          id: msg.id,
          tiles: this.sim ? previewSceneryBrush(this.sim.world, msg.brush) : [],
        });
        break;
      case 'previewWalls':
        this.port.post({
          type: 'wallPreview',
          id: msg.id,
          walls: this.sim ? previewWallRun(this.sim.world, msg.placements) : [],
        });
        break;
      case 'previewScenery':
        this.previewScenery(msg.id, msg.spot);
        break;
    }
  }

  private init(msg: InitMessage): void {
    const sim = new Simulation({
      seed: msg.seed,
      width: msg.width,
      height: msg.height,
      maxGuests: msg.maxGuests,
    });
    if (msg.editorPreset) generateEditorPreset(sim.world, msg.editorPreset);
    else if (msg.scenario) prepareScenarioPark(sim.world, msg.scenario);
    else {
      prepareSandbox(sim.world);
      materializeAmbientTrees(sim.world);
    }
    if (msg.editorMode) enterEditorMode(sim.world);
    sim.enqueue({ type: 'spawnGuests', count: msg.initialGuests });
    this.start(sim);
    this.port.post({ type: 'ready' });
  }

  private save(): void {
    if (!this.sim) {
      this.fail('save', 'No game is running.');
      return;
    }
    this.enqueuePaused(this.sim);
    this.flush(this.sim);
    const bytes = serialize(this.sim.world);
    this.port.post({ type: 'saved', bytes }, [bytes.buffer as ArrayBuffer]);
  }

  private enqueue(
    sim: Simulation,
    msg: Extract<ToWorker, { type: 'command' }>,
    groupId?: number,
    groupLabel?: string,
  ): void {
    const { command, requestId } = msg;
    sim.enqueue(
      command,
      requestId === undefined
        ? undefined
        : (feedback) => {
            this.port.post({ type: 'commandResult', requestId, feedback });
          },
      groupId,
      groupLabel,
    );
  }

  private currentUndoState(): {
    canUndo: boolean;
    canRedo: boolean;
    nextUndoLabel: string | null;
    nextRedoLabel: string | null;
  } {
    const canUndo = !this.sharedPark && this.undoManager.canUndo;
    const canRedo = !this.sharedPark && this.undoManager.canRedo;
    return {
      canUndo,
      canRedo,
      nextUndoLabel: canUndo ? this.undoManager.nextUndoLabel : null,
      nextRedoLabel: canRedo ? this.undoManager.nextRedoLabel : null,
    };
  }

  private postUndoState(force = false): void {
    const state = this.currentUndoState();
    if (
      !force &&
      state.canUndo === this.lastPublishedCanUndo &&
      state.canRedo === this.lastPublishedCanRedo &&
      state.nextUndoLabel === this.lastPublishedUndoLabel &&
      state.nextRedoLabel === this.lastPublishedRedoLabel
    ) {
      return;
    }
    this.lastPublishedCanUndo = state.canUndo;
    this.lastPublishedCanRedo = state.canRedo;
    this.lastPublishedUndoLabel = state.nextUndoLabel;
    this.lastPublishedRedoLabel = state.nextRedoLabel;
    this.port.post({ type: 'undoState', ...state });
  }

  private handleUndoRedo(direction: 'undo' | 'redo'): void {
    if (!this.sim) return;
    if (this.sharedPark) {
      this.lastPublishedCanUndo = false;
      this.lastPublishedCanRedo = false;
      this.lastPublishedUndoLabel = null;
      this.lastPublishedRedoLabel = null;
      this.port.post({
        type: 'undoResult',
        direction,
        ok: false,
        message:
          direction === 'undo'
            ? 'Undo is not available in multiplayer.'
            : 'Redo is not available in multiplayer.',
        canUndo: false,
        canRedo: false,
        nextUndoLabel: null,
        nextRedoLabel: null,
      });
      return;
    }
    this.activeUndoGroup = null;
    this.flush(this.sim);
    const result =
      direction === 'undo'
        ? this.undoManager.undo(this.sim.world)
        : this.undoManager.redo(this.sim.world);
    if (result.ok) {
      if (this.sim.world.map.revision !== this.mapRevision) this.postMap(this.sim);
      this.snapshotDue = true;
    }
    const state = this.currentUndoState();
    this.lastPublishedCanUndo = state.canUndo;
    this.lastPublishedCanRedo = state.canRedo;
    this.lastPublishedUndoLabel = state.nextUndoLabel;
    this.lastPublishedRedoLabel = state.nextRedoLabel;
    this.port.post({
      type: 'undoResult',
      direction,
      ok: result.ok,
      message: result.message,
      ...state,
    });
  }

  private enqueuePaused(sim: Simulation): void {
    for (const msg of this.pausedCommands) this.enqueue(sim, msg);
    this.pausedCommands = [];
  }

  private flush(sim: Simulation): void {
    if (!sim.applyPendingCommands()) return;
    if (sim.world.map.revision !== this.mapRevision) this.postMap(sim);
    this.snapshotDue = true;
    this.postUndoState();
  }

  private previewPaths(id: number, placements: PathPlacement[]): void {
    const sim = this.sim;
    const pieces = sim ? previewPathRun(sim.world, placements) : [];
    this.port.post({ type: 'pathPreview', id, pieces });
  }

  private previewScenery(id: number, spot: ScenerySpot): void {
    const sim = this.sim;
    const result = sim ? previewScenery(sim.world, spot) : SceneryResult.Invalid;
    this.port.post({ type: 'scenerySpotPreview', id, result });
  }

  private load(bytes: Uint8Array, editorMode = false): void {
    let world: World;
    try {
      world = deserialize(bytes);
    } catch (err) {
      this.fail('load', err instanceof Error ? err.message : String(err));
      return;
    }
    if (editorMode) enterEditorMode(world);
    const rides = overlappingRideNames(world);
    this.start(new Simulation(world));
    this.port.post({
      type: 'loaded',
      warnings: rides.length > 0 ? [`Existing construction overlaps: ${rides.join(', ')}.`] : [],
    });
  }

  private fail(request: 'save' | 'load', message: string): void {
    this.port.post({ type: 'error', request, message });
  }

  /** Makes `sim` the running game: sizes the snapshot pool to its map and publishes the map. */
  private start(sim: Simulation): void {
    this.sim = sim;
    this.pausedCommands = [];
    this.undoManager.clear();
    this.activeUndoGroup = null;
    sim.setCommandHook(this.sharedPark ? undefined : this.undoManager);
    this.ensurePool(sim.world.map.width, sim.world.map.height);
    this.lastSnapshot = -Infinity;
    this.snapshotDue = this.sched.paused;
    if (this.sched.paused) sim.applyPendingCommands();
    this.postUndoState();
    this.postMap(sim);
  }

  private ensurePool(mapWidth: number, mapHeight: number): void {
    const mapTiles = mapWidth * mapHeight;
    if (this.poolMapWidth === mapWidth && this.poolMapHeight === mapHeight) return;
    this.poolTiles = mapTiles;
    this.poolMapWidth = mapWidth;
    this.poolMapHeight = mapHeight;
    this.pool = [];
    for (let i = 0; i < SNAPSHOT_POOL; i++) {
      this.pool.push(
        createSnapshot({
          guests: MAX_GUESTS,
          staff: MAX_STAFF,
          animals: MAX_ANIMALS,
          vehicles: MAX_VEHICLES,
          litter: MAX_LITTER,
          rides: SNAPSHOT_RIDE_CAPACITY,
          mapTiles,
          patrolWordsPerArea: Math.ceil((Math.ceil(mapWidth / 4) * Math.ceil(mapHeight / 4)) / 32),
          patrolAreas:
            MAX_STAFF * Math.ceil((Math.ceil(mapWidth / 4) * Math.ceil(mapHeight / 4)) / 32),
        }),
      );
    }
  }

  private postMap(sim: Simulation): void {
    const { map } = sim.world;
    const data = extractMapData(map);
    this.mapRevision = map.revision;
    this.port.post(
      {
        type: 'map',
        ...data,
        entranceX: sim.world.park.entranceX,
        entranceY: sim.world.park.entranceY,
      },
      [
        data.heights.buffer as ArrayBuffer,
        data.surface.buffer as ArrayBuffer,
        data.terrain.buffer as ArrayBuffer,
        data.slope.buffer as ArrayBuffer,
        data.waterLevel.buffer as ArrayBuffer,
        data.ownership.buffer as ArrayBuffer,
        data.pathElements.buffer as ArrayBuffer,
        ...(data.sceneryColours ? [data.sceneryColours.buffer as ArrayBuffer] : []),
      ],
    );
  }

  /** Runs due ticks and publishes a snapshot if any state changed and a free buffer is available. */
  pump(): void {
    const sim = this.sim;
    if (!sim) return;
    const now = this.clock();
    const n = this.sched.advance(now);
    if (n > 0) {
      const t0 = this.clock();
      let executed = 0;
      for (let i = 0; i < n; i++) {
        if (i > 0 && this.clock() - t0 >= PUMP_BUDGET_MS) {
          this.sched.droppedTicks += n - i;
          break;
        }
        sim.step();
        executed++;
      }
      if (sim.world.map.revision !== this.mapRevision) this.postMap(sim);
      this.postUndoState();
      const per = (this.clock() - t0) / Math.max(1, executed);
      this.emaMs = this.emaMs === 0 ? per : this.emaMs * 0.9 + per * 0.1;
      if (per > this.maxMs) this.maxMs = per;
      this.snapshotDue = true;
    }
    if (this.snapshotDue && now - this.lastSnapshot >= this.snapshotIntervalMs) {
      const snap = this.pool.pop();
      if (snap) {
        this.snapshotDue = false;
        this.lastSnapshot = now;
        writeSnapshot(sim.world, snap);
        snap.revision = ++this.snapshotRevision;
        this.port.post({ type: 'snapshot', snapshot: snap }, snapshotBuffers(snap));
      }
    }
    if (now - this.lastStats >= STATS_INTERVAL_MS) {
      this.lastStats = now;
      this.port.post({
        type: 'stats',
        stats: {
          tick: sim.world.tick,
          msPerTick: this.emaMs,
          maxMsPerTick: this.maxMs,
          guests: sim.world.guests.count,
          droppedTicks: this.sched.droppedTicks,
        },
      });
      this.maxMs = 0;
    }
  }
}
