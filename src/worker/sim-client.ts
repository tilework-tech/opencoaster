import type { CircuitPlan } from '../sim/track/circuit-search';
import type { AreaBlueprint, BlueprintPreview } from '../sim/map/area-blueprint';
import type { RideTrackTelemetry } from '../sim/vehicles/track-telemetry';
import type { Command } from '../sim/core/commands';
import type { AudioEvent } from '../sim/core/audio-event';
import type { PathPlacement } from '../sim/map/paths';
import type { PathPiecePreview, ScenerySpot } from '../sim/map/map-commands';
import type { WallPlacement, WallPreview } from '../sim/map/wall-preview';
import type { SceneryBrush, SceneryBrushPreview } from '../sim/map/scenery-brush';
import { SceneryResult } from '../sim/map/scenery';
import type {
  InitMessage,
  MapMessage,
  Stats,
  ToWorker,
  FromWorker,
  GameInput,
  PreviewRequest,
  PreviewReply,
  UndoResultMessage,
  UndoState,
} from './protocol';
import { createFeedback } from '../sim/core/feedback';
import type { CommandFeedback } from '../sim/core/feedback';
import type { LandEdit, LandPlan } from '../sim/map/land-tool';
import type { AreaEdit, AreaPlan } from '../sim/map/area-tools';
import { snapshotBuffers } from './snapshot';
import type { Snapshot } from './snapshot';
import { SnapshotInterpolator } from '../multiplayer/interpolator';
import {
  previewPathsLocal,
  previewSceneryBrushLocal,
  previewSceneryLocal,
} from '../multiplayer/optimistic';

interface PendingRequest {
  kind: 'save' | 'load';
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

/** Main-thread handle to the sim worker. */
export class SimClient {
  private readonly worker: Worker;
  private pending: PendingRequest[] = [];
  private previews = new Map<number, (pieces: PathPiecePreview[]) => void>();
  private sceneryPreviews = new Map<number, (result: SceneryResult) => void>();
  private brushPreviews = new Map<number, (tiles: SceneryBrushPreview[]) => void>();
  private wallPreviews = new Map<number, (walls: WallPreview[]) => void>();
  private circuitPreviews = new Map<number, (plan: CircuitPlan | null) => void>();
  private trackTelemetryRequests = new Map<
    number,
    (telemetry: RideTrackTelemetry | null) => void
  >();
  private blueprintPreviews = new Map<number, (preview: BlueprintPreview | null) => void>();
  private nextPreviewId = 1;
  private nextPeerRequest = 0;
  private peerPreviews = new Map<number, (reply: PreviewReply) => void>();
  private peerCommands = new Map<number, (feedback: CommandFeedback | null) => void>();
  private sharing = false;
  private remoteInput: ((message: GameInput) => void) | null = null;
  private remoteFeedback: Snapshot['feedback'] = createFeedback();
  private readonly interpolator = new SnapshotInterpolator();
  private readonly remoteUpdateTimes: number[] = [];
  private visualEpoch = 0;
  private recentAudio: { event: AudioEvent; receivedAt: number }[] = [];
  private lastAudioId = 0;
  private emittedAudioId = 0;
  private suppressedRemoteCues: { type: 'build' | 'place' | 'demolish'; expiresAt: number }[] = [];
  /** True from a start or load request until the worker confirms it; older snapshots are stale. */
  private starting = false;
  latest: Snapshot | null = null;
  map: MapMessage | null = null;
  stats: Stats | null = null;
  rideCreation: CommandFeedback | null = null;
  private rideCreationSeq = 0;
  /** Newest land preview answer and the edit it answers; null until one arrives. */
  landPreview: { edit: LandEdit; plan: LandPlan } | null = null;
  private previewSeq = 0;
  private readonly previewEdits = new Map<number, LandEdit>();
  /** Newest Clear scenery or Water preview answer and the edit it answers. */
  areaPreview: { edit: AreaEdit; plan: AreaPlan } | null = null;
  private areaSeq = 0;
  private readonly areaEdits = new Map<number, AreaEdit>();
  /** Called for every published map; `newGame` is true only for the map of a started or loaded game. */
  onMap: ((m: MapMessage, newGame: boolean) => void) | null = null;
  /** Called immediately when the local simulation worker publishes a snapshot (not throttled in background tabs). */
  onSnapshot: ((snapshot: Snapshot) => void) | null = null;
  /** Current worker undo/redo stack availability and next action labels. */
  undoState: UndoState = {
    canUndo: false,
    canRedo: false,
    nextUndoLabel: null,
    nextRedoLabel: null,
  };
  /** Called whenever undo/redo stack availability or next action labels change. */
  onUndoState: ((state: UndoState) => void) | null = null;
  /** Called whenever an undo or redo request settles. */
  onUndoResult: ((result: UndoResultMessage) => void) | null = null;
  loadWarnings: string[] = [];

  constructor() {
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.onWorkerMessage(e.data);
    // A crashed worker sends no replies, so pending requests are failed rather than left hanging.
    this.worker.onerror = (e: ErrorEvent) =>
      this.failPending(new Error(e.message || 'The simulation worker stopped unexpectedly.'));
  }

  private failPending(err: Error): void {
    this.starting = false;
    for (const request of this.pending.splice(0)) request.reject(err);
    this.previews.clear();
    this.sceneryPreviews.clear();
    for (const resolve of this.brushPreviews.values()) resolve([]);
    this.brushPreviews.clear();
    for (const resolve of this.wallPreviews.values()) resolve([]);
    this.wallPreviews.clear();
    for (const resolve of this.circuitPreviews.values()) resolve(null);
    this.circuitPreviews.clear();
    this.peerPreviews.clear();
    this.peerCommands.clear();
  }

  private onWorkerMessage(msg: FromWorker): void {
    if (msg.type === 'commandResult') {
      const reply = this.peerCommands.get(msg.requestId);
      this.peerCommands.delete(msg.requestId);
      reply?.(msg.feedback);
    } else if ('id' in msg && msg.id < 0) {
      const reply = this.peerPreviews.get(msg.id);
      this.peerPreviews.delete(msg.id);
      reply?.(msg);
    } else if (this.remoteInput) {
      if (msg.type === 'snapshot')
        this.send({ type: 'recycle', snapshot: msg.snapshot }, msg.snapshot);
    } else this.onMessage(msg);
  }

  private onMessage(msg: FromWorker): void {
    switch (msg.type) {
      case 'map':
        this.map = msg;
        this.onMap?.(msg, this.starting);
        break;
      case 'circuitPreview':
        this.circuitPreviews.get(msg.id)?.(msg.plan);
        this.circuitPreviews.delete(msg.id);
        break;
      case 'trackTelemetry':
        this.trackTelemetryRequests.get(msg.id)?.(msg.telemetry);
        this.trackTelemetryRequests.delete(msg.id);
        break;
      case 'blueprintPreview':
        this.blueprintPreviews.get(msg.id)?.(msg.preview);
        this.blueprintPreviews.delete(msg.id);
        break;
      case 'pathPreview':
        this.previews.get(msg.id)?.(msg.pieces);
        this.previews.delete(msg.id);
        break;
      case 'sceneryBrushPreview':
        this.brushPreviews.get(msg.id)?.(msg.tiles);
        this.brushPreviews.delete(msg.id);
        break;
      case 'wallPreview':
        this.wallPreviews.get(msg.id)?.(msg.walls);
        this.wallPreviews.delete(msg.id);
        break;
      case 'scenerySpotPreview':
        this.sceneryPreviews.get(msg.id)?.(msg.result);
        this.sceneryPreviews.delete(msg.id);
        break;
      case 'snapshot':
        if (this.starting) {
          this.send({ type: 'recycle', snapshot: msg.snapshot }, msg.snapshot);
          break;
        }
        this.recycleLatest();
        this.retainAudioEvents(msg.snapshot);
        msg.snapshot.visualEpoch = this.visualEpoch;
        this.latest = msg.snapshot;
        this.onSnapshot?.(msg.snapshot);
        break;
      case 'landPreview': {
        const edit = this.previewEdits.get(msg.id);
        if (edit && msg.id === this.previewSeq) this.landPreview = { edit, plan: msg.plan };
        this.previewEdits.delete(msg.id);
        break;
      }
      case 'areaPreview': {
        const edit = this.areaEdits.get(msg.id);
        if (edit && msg.id === this.areaSeq) this.areaPreview = { edit, plan: msg.plan };
        this.areaEdits.delete(msg.id);
        break;
      }
      case 'stats':
        this.stats = msg.stats;
        break;
      case 'saved':
        this.settle('save')?.resolve(msg.bytes);
        break;
      case 'loaded':
        this.starting = false;
        this.loadWarnings = msg.warnings ?? [];
        this.settle('load')?.resolve(undefined);
        break;
      case 'error':
        if (msg.request === 'load') this.starting = false;
        this.settle(msg.request)?.reject(new Error(msg.message));
        break;
      case 'ready':
        this.starting = false;
        break;
      case 'undoState':
        this.setUndoState(msg);
        break;
      case 'undoResult':
        this.setUndoState(msg);
        this.onUndoResult?.(msg);
        break;
    }
  }

  private recycleLatest(): void {
    if (!this.latest) return;
    if (!this.remoteInput) this.send({ type: 'recycle', snapshot: this.latest }, this.latest);
    this.latest = null;
  }

  /** Retain cues across render frames and slower multiplayer view updates. */
  private retainAudioEvents(snapshot: Snapshot): AudioEvent[] {
    const now = performance.now();
    this.recentAudio = this.recentAudio.filter((cue) => now - cue.receivedAt < 850);
    this.suppressedRemoteCues = this.suppressedRemoteCues.filter((cue) => now < cue.expiresAt);
    if (snapshot.audioEvents.length === 0 && this.recentAudio.length === 0) {
      return snapshot.audioEvents;
    }
    for (const event of snapshot.audioEvents) {
      if (event.id <= this.lastAudioId) continue;
      this.lastAudioId = event.id;
      if (this.remoteInput) {
        if (event.type === 'build' || event.type === 'place' || event.type === 'demolish') {
          const match = this.suppressedRemoteCues.findIndex((cue) => cue.type === event.type);
          if (match >= 0) {
            this.suppressedRemoteCues.splice(match, 1);
            continue;
          }
        }
        const remapped: AudioEvent = { ...event, id: ++this.emittedAudioId };
        this.recentAudio.push({ event: remapped, receivedAt: now });
      } else {
        this.emittedAudioId = Math.max(this.emittedAudioId, event.id);
        this.recentAudio.push({ event, receivedAt: now });
      }
    }
    if (this.recentAudio.length > 32) this.recentAudio.splice(0, this.recentAudio.length - 32);
    const retained = this.recentAudio.map(({ event }) => event);
    if (!this.remoteInput) snapshot.audioEvents = retained;
    return retained;
  }

  private resetPresentationEvents(): void {
    this.visualEpoch++;
    this.recentAudio.length = 0;
    this.lastAudioId = 0;
    this.suppressedRemoteCues.length = 0;
  }

  private setUndoState(next: UndoState): void {
    if (
      this.undoState.canUndo === next.canUndo &&
      this.undoState.canRedo === next.canRedo &&
      this.undoState.nextUndoLabel === next.nextUndoLabel &&
      this.undoState.nextRedoLabel === next.nextRedoLabel
    ) {
      return;
    }
    this.undoState = {
      canUndo: next.canUndo,
      canRedo: next.canRedo,
      nextUndoLabel: next.nextUndoLabel,
      nextRedoLabel: next.nextRedoLabel,
    };
    this.onUndoState?.(this.undoState);
  }

  private clearUndoState(): void {
    this.setUndoState({
      canUndo: false,
      canRedo: false,
      nextUndoLabel: null,
      nextRedoLabel: null,
    });
  }

  /** Answers the oldest request of this kind; the worker replies to requests in order. */
  private settle(kind: 'save' | 'load'): PendingRequest | undefined {
    const index = this.pending.findIndex((p) => p.kind === kind);
    if (index < 0) return undefined;
    return this.pending.splice(index, 1)[0];
  }

  private send(msg: ToWorker, recycled?: Snapshot): void {
    const transfer = recycled ? snapshotBuffers(recycled) : [];
    this.worker.postMessage(msg, transfer);
  }

  private input(message: GameInput): void {
    if (this.remoteInput) this.remoteInput(message);
    else this.send(message);
  }

  get isRemote(): boolean {
    return this.remoteInput !== null;
  }

  get sharedPark(): boolean {
    return this.sharing || this.isRemote;
  }

  private recordRideCreation(feedback: CommandFeedback): void {
    this.rideCreation = { ...feedback, seq: ++this.rideCreationSeq };
  }

  enterRemote(input: (message: GameInput) => void): void {
    this.recycleLatest();
    this.resetPresentationEvents();
    this.resetPreviews();
    this.clearUndoState();
    this.interpolator.reset();
    this.remoteUpdateTimes.length = 0;
    this.send({ type: 'setPaused', paused: true });
    this.remoteInput = input;
    this.rideCreation = null;
    this.remoteFeedback = createFeedback();
    this.map = null;
    this.stats = null;
  }

  leaveRemote(): void {
    this.resetPreviews();
    this.resetPresentationEvents();
    this.clearUndoState();
    this.interpolator.reset();
    this.remoteUpdateTimes.length = 0;
    this.latest = null;
    this.map = null;
    this.stats = null;
    this.remoteInput = null;
    this.rideCreation = null;
  }

  /**
   * Advances client-side entity interpolation in-place for the current animation frame.
   * Zero allocations; no-op when running a local park.
   */
  advanceRemote(now = performance.now()): void {
    if (!this.remoteInput) return;
    const sampled = this.interpolator.sample(now);
    if (sampled) this.latest = sampled;
  }

  /** Recent host snapshot delivery rate in Hz while connected as a remote guest. */
  get remoteUpdateHz(): number {
    if (!this.remoteInput || this.remoteUpdateTimes.length < 2) return 0;
    const now = performance.now();
    while (this.remoteUpdateTimes.length > 0 && now - this.remoteUpdateTimes[0]! > 1_500) {
      this.remoteUpdateTimes.shift();
    }
    if (this.remoteUpdateTimes.length < 2) return 0;
    const spanMs =
      this.remoteUpdateTimes[this.remoteUpdateTimes.length - 1]! - this.remoteUpdateTimes[0]!;
    return spanMs > 0 ? ((this.remoteUpdateTimes.length - 1) * 1_000) / spanMs : 0;
  }

  private resetPreviews(): void {
    for (const resolve of this.previews.values()) resolve([]);
    for (const resolve of this.sceneryPreviews.values()) resolve(SceneryResult.Invalid);
    this.previews.clear();
    this.sceneryPreviews.clear();
    for (const resolve of this.brushPreviews.values()) resolve([]);
    this.brushPreviews.clear();
    for (const resolve of this.wallPreviews.values()) resolve([]);
    this.wallPreviews.clear();
    for (const resolve of this.circuitPreviews.values()) resolve(null);
    this.circuitPreviews.clear();
    this.clearLandPreview();
    this.clearAreaPreview();
  }

  receiveRemoteView(
    snapshot: Snapshot,
    map: MapMessage | null,
    guests: number,
    parkReplaced = false,
  ): void {
    if (!this.remoteInput) return;
    if (parkReplaced) {
      this.resetPresentationEvents();
      this.resetPreviews();
      this.interpolator.reset();
      this.rideCreation = null;
      this.remoteFeedback = createFeedback();
    }
    const now = performance.now();
    this.remoteUpdateTimes.push(now);
    while (this.remoteUpdateTimes.length > 48 && now - this.remoteUpdateTimes[0]! > 1_500) {
      this.remoteUpdateTimes.shift();
    }
    const first = this.map === null || parkReplaced;
    const retainedAudio = this.retainAudioEvents(snapshot);
    const out = this.interpolator.push(
      retainedAudio === snapshot.audioEvents
        ? snapshot
        : { ...snapshot, audioEvents: retainedAudio },
      now,
    );
    this.interpolator.setFeedback(this.remoteFeedback);
    this.interpolator.setVisualEpoch(this.visualEpoch);
    this.latest = out;
    this.stats = { tick: snapshot.tick, guests, msPerTick: 0, maxMsPerTick: 0, droppedTicks: 0 };
    if (map) {
      this.map = map;
      this.onMap?.(map, first);
    }
  }

  /**
   * Publishes a local optimistic guest projection immediately (0 ms) without disturbing
   * entity interpolation cadence, remote Hz metrics, or host audio event ordering.
   */
  applyOptimisticView(
    snapshot: Snapshot | null,
    map: MapMessage | null,
    localCue?: 'build' | 'place' | 'demolish',
  ): void {
    if (!this.remoteInput) return;
    const now = performance.now();
    if (localCue) {
      this.recentAudio = this.recentAudio.filter((cue) => now - cue.receivedAt < 850);
      this.recentAudio.push({
        event: { id: ++this.emittedAudioId, type: localCue },
        receivedAt: now,
      });
      if (this.recentAudio.length > 32) this.recentAudio.splice(0, this.recentAudio.length - 32);
      this.suppressedRemoteCues.push({ type: localCue, expiresAt: now + 2_000 });
      if (this.suppressedRemoteCues.length > 64) {
        this.suppressedRemoteCues.splice(0, this.suppressedRemoteCues.length - 64);
      }
    }
    const audioEvents = this.recentAudio.map(({ event }) => event);
    if (snapshot) {
      const overlaid = this.interpolator.applyOverlay({ ...snapshot, audioEvents });
      if (overlaid) {
        this.interpolator.setFeedback(this.remoteFeedback);
        this.interpolator.setVisualEpoch(this.visualEpoch);
        this.latest = overlaid;
      }
    } else if (localCue && this.latest) {
      this.latest.audioEvents = audioEvents;
    }
    if (map) {
      this.map = map;
      this.onMap?.(map, false);
    }
  }

  receiveRemoteFeedback(feedback: CommandFeedback, command: Command['type']): void {
    if (!this.remoteInput) return;
    if (command === 'createRide') this.recordRideCreation(feedback);
    this.remoteFeedback = { ...feedback, command, seq: this.remoteFeedback.seq + 1 };
    this.interpolator.setFeedback(this.remoteFeedback);
    if (this.latest) this.latest.feedback = this.remoteFeedback;
  }

  receiveRemotePreview(reply: PreviewReply): void {
    if (this.remoteInput) this.onMessage(reply);
  }

  previewFromPeer(request: PreviewRequest, reply: (answer: PreviewReply) => void): void {
    const id = --this.nextPeerRequest;
    this.peerPreviews.set(id, (answer) => reply({ ...answer, id: request.id }));
    this.send({ ...request, id });
  }

  commandFromPeer(command: Command, reply: (feedback: CommandFeedback | null) => void): void {
    const requestId = --this.nextPeerRequest;
    this.peerCommands.set(requestId, reply);
    this.send({ type: 'command', command, requestId });
  }

  /** Starts a new game in the worker, replacing any game already running. */
  startGame(init: Omit<InitMessage, 'type'>): void {
    this.recycleLatest();
    this.resetPresentationEvents();
    this.clearUndoState();
    this.peerCommands.clear();
    this.peerPreviews.clear();
    this.starting = true;
    this.send({ type: 'init', ...init });
  }

  /** Serialises the running game. Rejects when no game is running. */
  save(): Promise<Uint8Array> {
    if (this.remoteInput) return Promise.reject(new Error('Only the host can save the park.'));
    return new Promise((resolve, reject) => {
      this.pending.push({ kind: 'save', resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ type: 'save' } satisfies ToWorker);
    });
  }

  /** Replaces the running game with a save. Rejects with the reason when the bytes are not a save. */
  load(bytes: Uint8Array, editorMode = false): Promise<void> {
    if (this.remoteInput) return Promise.reject(new Error('Only the host can load a park.'));
    this.peerCommands.clear();
    this.peerPreviews.clear();
    const copy = bytes.slice();
    this.recycleLatest();
    this.resetPresentationEvents();
    this.clearUndoState();
    this.starting = true;
    return new Promise((resolve, reject) => {
      this.pending.push({ kind: 'load', resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ type: 'load', bytes: copy, editorMode } satisfies ToWorker, [
        copy.buffer,
      ]);
    });
  }

  /** Asks the worker what a land edit would do; the answer lands in `landPreview`. */
  previewLand(edit: LandEdit): void {
    const id = ++this.previewSeq;
    this.previewEdits.clear();
    this.previewEdits.set(id, edit);
    this.input({ type: 'previewLand', id, edit });
  }
  clearLandPreview(): void {
    this.previewSeq++;
    this.previewEdits.clear();
    this.landPreview = null;
  }

  /** Asks the worker what a Clear scenery or Water edit would do; the answer lands in `areaPreview`. */
  previewArea(edit: AreaEdit): void {
    const id = ++this.areaSeq;
    this.areaEdits.clear();
    this.areaEdits.set(id, edit);
    this.input({ type: 'previewArea', id, edit });
  }
  clearAreaPreview(): void {
    this.areaSeq++;
    this.areaEdits.clear();
    this.areaPreview = null;
  }

  command(command: Command): void {
    if (this.sharing && command.type === 'createRide') {
      this.commandFromPeer(command, (feedback) => {
        if (feedback) this.recordRideCreation(feedback);
      });
    } else this.input({ type: 'command', command });
  }

  /** Sends a sequence of commands to be applied together in one worker turn and one map/snapshot publish. */
  commandBatch(commands: readonly Command[], label?: string): void {
    if (commands.length === 0) return;
    if (this.remoteInput) {
      for (const command of commands) this.input({ type: 'command', command });
    } else {
      this.send({ type: 'commandBatch', commands: [...commands], ...(label ? { label } : {}) });
    }
  }

  /** Undoes the last construction edit (or grouped drag stroke) in single-player parks. */
  undo(): void {
    if (this.sharedPark) {
      this.onUndoResult?.({
        type: 'undoResult',
        direction: 'undo',
        ok: false,
        message: 'Undo is not available in multiplayer.',
        canUndo: false,
        canRedo: false,
        nextUndoLabel: null,
        nextRedoLabel: null,
      });
      return;
    }
    this.send({ type: 'undo' });
  }

  /** Redoes the most recently undone construction edit in single-player parks. */
  redo(): void {
    if (this.sharedPark) {
      this.onUndoResult?.({
        type: 'undoResult',
        direction: 'redo',
        ok: false,
        message: 'Redo is not available in multiplayer.',
        canUndo: false,
        canRedo: false,
        nextUndoLabel: null,
        nextRedoLabel: null,
      });
      return;
    }
    this.send({ type: 'redo' });
  }

  /** Opens a drag-stroke undo group so subsequent commands undo together in one Ctrl+Z. */
  beginUndoGroup(label?: string): void {
    if (!this.sharedPark) this.send({ type: 'beginUndoGroup', label });
  }

  /** Closes the active drag-stroke undo group. */
  endUndoGroup(): void {
    if (!this.sharedPark) this.send({ type: 'endUndoGroup' });
  }

  /** What each footpath placement would become if the run were laid now. */
  previewPaths(placements: PathPlacement[]): Promise<PathPiecePreview[]> {
    if (this.remoteInput && this.map && this.latest) {
      return Promise.resolve(previewPathsLocal(this.map, this.latest, placements));
    }
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.previews.set(id, resolve);
      this.input({ type: 'previewPaths', id, placements });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.previews.delete(id)) resolve([]);
        }, 2_500);
    });
  }
  /** Whether a scenery placement would be accepted now, and why not if it would be refused. */
  previewScenery(spot: ScenerySpot): Promise<SceneryResult> {
    if (this.remoteInput && this.map && this.latest) {
      return Promise.resolve(previewSceneryLocal(this.map, this.latest, spot));
    }
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.sceneryPreviews.set(id, resolve);
      this.input({ type: 'previewScenery', id, spot });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.sceneryPreviews.delete(id)) resolve(SceneryResult.Invalid);
        }, 2_500);
    });
  }
  /** Validates a scenery stroke in release order, with shared cash and available map elements. */
  previewSceneryBrush(brush: SceneryBrush): Promise<SceneryBrushPreview[]> {
    if (this.remoteInput && this.map && this.latest) {
      return Promise.resolve(previewSceneryBrushLocal(this.map, this.latest, brush));
    }
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.brushPreviews.set(id, resolve);
      this.input({ type: 'previewSceneryBrush', id, brush });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.brushPreviews.delete(id)) resolve([]);
        }, 2_500);
    });
  }
  /** What each edge would look like if the current wall or Zoo tool were released now. */
  previewWalls(placements: WallPlacement[]): Promise<WallPreview[]> {
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.wallPreviews.set(id, resolve);
      this.input({ type: 'previewWalls', id, placements });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.wallPreviews.delete(id)) resolve([]);
        }, 2_500);
    });
  }
  previewCircuit(rideId: number): Promise<CircuitPlan | null> {
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.circuitPreviews.set(id, resolve);
      this.input({ type: 'previewCircuit', id, rideId });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.circuitPreviews.delete(id)) resolve(null);
        }, 2_500);
    });
  }
  requestTrackTelemetry(rideId: number): Promise<RideTrackTelemetry | null> {
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.trackTelemetryRequests.set(id, resolve);
      this.input({ type: 'requestTrackTelemetry', id, rideId });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.trackTelemetryRequests.delete(id)) resolve(null);
        }, 2_500);
    });
  }
  previewBlueprint(
    originX: number,
    originY: number,
    verticalOffset: number,
    blueprint: AreaBlueprint,
  ): Promise<BlueprintPreview | null> {
    const id = this.nextPreviewId++;
    return new Promise((resolve) => {
      this.blueprintPreviews.set(id, resolve);
      this.input({ type: 'previewBlueprint', id, originX, originY, verticalOffset, blueprint });
      if (this.remoteInput)
        setTimeout(() => {
          if (this.blueprintPreviews.delete(id)) resolve(null);
        }, 2_500);
    });
  }
  setSpeed(multiplier: number): void {
    if (!this.remoteInput) this.send({ type: 'setSpeed', multiplier });
  }
  setPaused(paused: boolean): void {
    if (!this.remoteInput) this.send({ type: 'setPaused', paused });
  }
  setSharedPark(enabled: boolean): void {
    if (this.remoteInput) return;
    this.sharing = enabled;
    this.rideCreation = null;
    if (enabled) this.clearUndoState();
    this.send({ type: 'setSharedPark', enabled });
  }
  setSnapshotInterval(ms: number): void {
    if (!this.remoteInput) this.send({ type: 'setSnapshotInterval', ms });
  }
}
