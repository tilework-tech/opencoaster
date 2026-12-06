import type { CircuitPlan } from '../sim/track/circuit-search';
import type { AreaBlueprint, BlueprintPreview } from '../sim/map/area-blueprint';
import type { RideTrackTelemetry } from '../sim/vehicles/track-telemetry';
import type { CommandFeedback } from '../sim/core/feedback';
import type { Command } from '../sim/core/commands';
import type { EditorTerrainPreset } from '../sim/editor/editor-commands';
import type { ScenarioDef } from '../sim/scenario/scenario';
import type { PathPlacement } from '../sim/map/paths';
import type { PathPiecePreview, ScenerySpot } from '../sim/map/map-commands';
import type { SceneryBrush, SceneryBrushPreview } from '../sim/map/scenery-brush';
import type { SceneryResult } from '../sim/map/scenery';
import type { WallPlacement, WallPreview } from '../sim/map/wall-preview';
import type { Snapshot } from './snapshot';
import type { LandEdit, LandPlan } from '../sim/map/land-tool';
import type { AreaEdit, AreaPlan } from '../sim/map/area-tools';

export interface InitMessage {
  type: 'init';
  seed: number;
  width: number;
  height: number;
  initialGuests: number;
  maxGuests?: number;
  /** Applied to the new world before its first tick (finances, objective, entrance). */
  scenario?: ScenarioDef;
  /** Starts the world in free unlimited Isometric Scenario Editor mode. */
  editorMode?: boolean;
  /** Generates a one-click editor terrain preset (blank flat, hills, lakefront, island, canyon). */
  editorPreset?: EditorTerrainPreset;
}

export type ToWorker =
  | InitMessage
  | { type: 'command'; command: Command; requestId?: number }
  | { type: 'commandBatch'; commands: Command[]; label?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'beginUndoGroup'; label?: string }
  | { type: 'endUndoGroup' }
  | { type: 'setSpeed'; multiplier: number }
  | { type: 'setPaused'; paused: boolean }
  | { type: 'setSharedPark'; enabled: boolean }
  /** Minimum time between published snapshots; 0 publishes after every batch of ticks. */
  | { type: 'setSnapshotInterval'; ms: number }
  /** Hands a consumed snapshot's buffers back to the worker for reuse. */
  | { type: 'recycle'; snapshot: Snapshot }
  /** Serialises the running game; answered with `saved`. */
  | { type: 'save' }
  /** Replaces the running game with a save; answered with `loaded` or `error`. */
  | { type: 'load'; bytes: Uint8Array; editorMode?: boolean }
  /** Asks what each footpath placement would do right now; answered with `pathPreview`. */
  | { type: 'previewPaths'; id: number; placements: PathPlacement[] }
  /** Evaluates a land edit without applying it; answered with `landPreview`. */
  | { type: 'previewLand'; id: number; edit: LandEdit }
  /** Evaluates a Clear scenery or Water edit without applying it; answered with `areaPreview`. */
  | { type: 'previewArea'; id: number; edit: AreaEdit }
  /** Asks whether a scenery placement would be accepted now; answered with `scenerySpotPreview`. */
  | { type: 'previewScenery'; id: number; spot: ScenerySpot }
  | { type: 'previewSceneryBrush'; id: number; brush: SceneryBrush }
  | { type: 'previewWalls'; id: number; placements: WallPlacement[] }
  | { type: 'previewCircuit'; id: number; rideId: number }
  | { type: 'requestTrackTelemetry'; id: number; rideId: number }
  | {
      type: 'previewBlueprint';
      id: number;
      originX: number;
      originY: number;
      verticalOffset: number;
      blueprint: AreaBlueprint;
    };

export interface MapMessage {
  type: 'map';
  width: number;
  height: number;
  entranceX: number;
  entranceY: number;
  heights: Uint8Array;
  surface: Uint8Array;
  terrain: Uint8Array;
  /** Corner mask per tile (bit c set when corner c is one level above `heights`). */
  slope: Uint8Array;
  waterLevel: Uint8Array;
  /** Ownership and sale flags, indexed by map tile. */
  ownership: Uint8Array;
  /** Six ints per path element: tile x, y, base level, flags, element data, paving style. */
  pathElements: Int32Array;
  pathCount: number;
  /** Five ints per row: tile x, y, base level, flags and item ID (negative for catalog walls). */
  sceneryElements: Int32Array;
  sceneryCount: number;
  /** Optional packed primary/secondary colour byte per scenery row (omitted when all default). */
  sceneryColours?: Uint8Array;
  /** Custom sign labels keyed by index in the packed scenery records. */
  scenerySignText?: Readonly<Record<number, string>>;
}

export interface Stats {
  tick: number;
  /** Exponential moving average of sim cost per tick, ms. */
  msPerTick: number;
  maxMsPerTick: number;
  guests: number;
  /** Ticks dropped because the sim could not keep up (catch-up cap hit). */
  droppedTicks: number;
}

export interface UndoState {
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
}

export interface UndoStateMessage extends UndoState {
  type: 'undoState';
}

export interface UndoResultMessage extends UndoState {
  type: 'undoResult';
  direction: 'undo' | 'redo';
  ok: boolean;
  message: string;
}

export type FromWorker =
  | { type: 'ready' }
  | { type: 'commandResult'; requestId: number; feedback: CommandFeedback | null }
  | UndoStateMessage
  | UndoResultMessage
  | MapMessage
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'stats'; stats: Stats }
  | { type: 'saved'; bytes: Uint8Array }
  | { type: 'loaded'; warnings?: string[] }
  | { type: 'error'; request: 'save' | 'load'; message: string }
  /** One preview per requested placement, in request order. */
  | { type: 'pathPreview'; id: number; pieces: PathPiecePreview[] }
  | { type: 'landPreview'; id: number; plan: LandPlan }
  | { type: 'areaPreview'; id: number; plan: AreaPlan }
  | { type: 'scenerySpotPreview'; id: number; result: SceneryResult }
  | { type: 'sceneryBrushPreview'; id: number; tiles: SceneryBrushPreview[] }
  | { type: 'wallPreview'; id: number; walls: WallPreview[] }
  | { type: 'circuitPreview'; id: number; plan: CircuitPlan | null }
  | { type: 'trackTelemetry'; id: number; telemetry: RideTrackTelemetry | null }
  | { type: 'blueprintPreview'; id: number; preview: BlueprintPreview | null };

export type PreviewRequest = Extract<ToWorker, { id: number }>;
export type PreviewReply = Extract<FromWorker, { id: number }>;
export type GameInput = Extract<ToWorker, { type: 'command' }> | PreviewRequest;
