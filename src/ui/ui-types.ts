import type { MazeToolMode } from '../app/tools/maze/controller';
import type { SceneryBrushSize } from '../sim/map/scenery-brush';
import type { MessageFilter } from './messages';
import type { Command } from '../sim/core/commands';
import type { RideType } from '../sim/rides/ride-types';
import type { Camera, MapData } from '../render/renderer';
import type { ViewVisibility } from '../render/view-visibility';
import type { Stats } from '../worker/protocol';
import type { Snapshot } from '../worker/snapshot';
import type { AudioSettings, GameSpeed } from './settings';
import type { WindowManager } from './window-manager';
import type { InspectionViewport } from './live-viewport';
import type { PathMode, PathToolState } from '../app/tools/path/state';
import type { PieceSlope } from '../app/tools/path/run';
import type { PathRailing, PathStyle } from '../sim/map/styles';
import type { TrackDesign } from '../designs/format';
import type { ZooTool } from '../app/tools/zoo-tools';
import type { SceneryHeightLock } from '../app/tools/scenery-pro';
import type { TrackHeatmapMode } from '../render/track-heatmap';
import type { TrackHeatmapState } from '../app/tools/track-heatmap-controller';
import type {
  AreaBlueprintState,
  AreaBlueprintToolMode,
} from '../app/tools/area-blueprint-controller';
import type { AreaBlueprint } from '../sim/map/area-blueprint';

export interface TrackHeatmapUiBridge {
  state(): TrackHeatmapState;
  setMode(rideId: number, mode: TrackHeatmapMode): void;
  clear(onlyRideId?: number): void;
  toggleSpeedUnit(): void;
  subscribe(listener: (state: TrackHeatmapState) => void): () => void;
}

export interface AreaBlueprintUiBridge {
  state(): AreaBlueprintState;
  setMode(mode: AreaBlueprintToolMode): void;
  loadBlueprint(blueprint: AreaBlueprint, enterStamp?: boolean): void;
  setActiveBlueprintName(name: string): void;
  rotateClockwise(): boolean;
  adjustVerticalOffset(delta: number): boolean;
  resetVerticalOffset(): void;
  subscribe(listener: (state: AreaBlueprintState) => void): () => void;
}

export type ToolMode =
  | 'select'
  | 'land'
  | 'path'
  | 'scenery'
  | 'tile-inspector'
  | 'blueprint'
  | 'bin'
  | 'bench'
  | 'shelter'
  | 'queue-tv'
  | 'donation-box'
  | 'info-sign'
  | 'flowerbed'
  | 'lamp'
  | 'ride'
  | 'track'
  | 'buy-land'
  | 'buy-rights'
  | 'patrol'
  | 'clear'
  | 'water'
  | 'maze'
  | 'zoo-inspect'
  | ZooTool;

/** Footpath construction as the Footpaths window drives it. */
export interface FootpathControls {
  readonly state: Readonly<PathToolState>;
  readonly buildTarget: Readonly<{ x: number; y: number; level: number }> | null;
  setMode(mode: PathMode): void;
  setStyle(style: PathStyle): void;
  setQueueStyle(style?: PathStyle): void;
  setRailing(railing: PathRailing): void;
  setQueue(queue: boolean): void;
  setDirection(dir: number): void;
  setSlope(slope: PieceSlope): void;
  build(): Promise<void>;
  remove(): void;
  demolishLast(): void;
  announce(text: string): void;
  leave(): void;
}

export type LandMode = 'raise' | 'lower' | 'flatten' | 'smooth' | 'paint';

export interface LandSettings {
  /** Edge length in tiles of the square the tool acts on. */
  size: number;
  mode: LandMode;
  /** Whether a size-1 pick near a corner or edge selects only that corner or edge. */
  corners: boolean;
  /** When true, raise/lower/flatten cuts sheer vertical cliff walls without sloping neighbours. */
  sheer?: boolean;
  material?: number;
  edge?: number;
}

export const LAND_SIZE_RANGE = { min: 1, max: 10 } as const;

/** Clear scenery and Water tool settings; `lower` only applies to Water. */
export interface AreaToolSettings {
  /** Edge length in tiles of the square the tool acts on, within `LAND_SIZE_RANGE`. */
  size: number;
  lower: boolean;
}

export interface GameUIActions {
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  rotate(direction: -1 | 1): void;
  /** Rotate the selected saved design. Return false if no design is ready for placement. */
  rotateConstruction(): boolean;
  adjustConstructionHeight(direction: -1 | 1): boolean;
  zoom(direction: -1 | 1): void;
  setTool(tool: ToolMode): void;
  spawnGuests(): void;
  openMenu(): void;
  openMultiplayer?(): void;
  parkName?(): string | null;
  canControlTime?(): boolean;
  /** False in shared/multiplayer sessions where cheats are disabled. */
  canUseCheats?(): boolean;
  /** Undoes the last construction edit (same path as Ctrl+Z / Cmd+Z). */
  undo?(): void;
  /** Redoes the last undone construction edit (same path as Ctrl+Shift+Z / Ctrl+Y). */
  redo?(): void;
  /** False in shared/multiplayer sessions where Undo/Redo is unavailable. */
  canUseUndoRedo?(): boolean;
  hireStaff(kind: number): void;
  setPatrolStaff(staffId: number | null): void;
  renameStaff(staffId: number, name: string): void;
  fireStaff(staffId: number): void;
  pickUpPerson(person: 'guest' | 'staff', personId: number): void;
  /** `item` 1 prices a stall's second item. */
  setRidePrice(rideId: number, priceCents: number, item?: number): void;
  setRideQueueLimit(rideId: number, limit: number): void;
  setRideTrains(rideId: number, trains: number, cars: number): void;
  setRideMode(rideId: number, mode: number): void;
  setRideStatus(rideId: number, status: 'open' | 'close' | 'test'): void;
  demolishRide(rideId: number): void;
  placeRidePart(rideId: number, part: 'entrance' | 'exit'): void;
  /** Any other simulation command (economy, research). */
  command(command: Command): void;
  /** Puts the next map click to use the alternate action: lower land, remove, un-plant. */
  setAlternate(on: boolean): void;
  setLand(settings: LandSettings): void;
  setClearScenery(settings: AreaToolSettings): void;
  setWater(settings: AreaToolSettings): void;
  footpath: FootpathControls;
  setSceneryItem(item: number): void;
  sceneryBrushSize(tool: 'scenery' | 'flowerbed'): SceneryBrushSize;
  setSceneryBrushSize(tool: 'scenery' | 'flowerbed', size: SceneryBrushSize): void;
  setSceneryHeight(levels: number): void;
  setSceneryText(text: string): void;
  sceneryColours?(): readonly [number, number];
  setSceneryColours?(primary: number, secondary: number): void;
  sceneryEyedropper?(): boolean;
  setSceneryEyedropper?(active: boolean): void;
  sceneryHeightLock?(): SceneryHeightLock | null;
  clearSceneryHeightLock?(): void;
  copyHeightToScenery?(z: number, sourceLabel: string): void;
  inspectedTile?(): readonly [number, number] | null;
  setInspectedTile?(tile: readonly [number, number] | null): void;
  /** Turns the scenery piece the Scenery tool places by a quarter turn. */
  rotatePiece(): void;
  /** Centres the camera on a tile. */
  locate(x: number, y: number): void;
  /** Centres the camera on the latest position of a staff member. */
  locateStaff(staffId: number): void;
  /** Selects the ride type the Ride tool places. */
  chooseRideType(type: RideType): void;
  /** Arms the Ride tool to place a whole track design at the next tile tapped. */
  chooseDesign(design: TrackDesign): void;
  selectedDesign(): TrackDesign | null;
  attachDesignControls(container: HTMLElement): void;
  /** Opens Footpaths with Queue line on and points at the ride's entrance, to build its queue. */
  buildRideQueue(rideId: number): void;
  /** Reopens a track ride in the construction window, with `pieceId` selected when given. */
  editTrack(rideId: number, pieceId?: number): void;
  /** Opens the First-Person 3D Coaster Cam ("Ride POV") for a tracked ride. */
  openCoasterPov?(rideId: number): void;
  /** Controls the Coaster Track Speed & G-Force Heatmap overlay. */
  trackHeatmap?: TrackHeatmapUiBridge;
  /** Called when a ride inspector window is closed so active overlays can clear cleanly. */
  onRideWindowClosed?(rideId: number): void;
  /** Controls the Area Blueprints (copy/paste multi-tile stamps) tool. */
  areaBlueprints?: AreaBlueprintUiBridge;
  /** Opens the floating Area Blueprints window. */
  openAreaBlueprints?(): void;
  /** Arms the Maze tool and opens Maze Construction for a Hedge Maze. */
  editMaze(rideId: number): void;
  /** Active Maze Construction mode ('build' | 'fill' | 'bulldoze'). */
  mazeMode?(): MazeToolMode;
  setMazeMode?(mode: MazeToolMode): void;
  map(): MapData | null;
  camera(): Camera;
  audioSettings(): AudioSettings;
  setAudioSettings(settings: Partial<AudioSettings>): void;
  playUiSound(name: 'click' | 'open' | 'close' | 'news'): void;
  messageFilter(): MessageFilter;
  setMessageFilter(filter: Partial<MessageFilter>): void;
  /** Called whenever Cut-Away or See-Through view visibility filters change. */
  setViewVisibility?(visibility: ViewVisibility): void;
  /** Captures and downloads a tiled full-park Giant Park Screenshot (Ctrl+Shift+S). */
  captureGiantScreenshot?(): Promise<void> | void;
}

/** Structured guest selection; a point-in-time copy of the guest's snapshot values. */
export interface GuestSelection {
  id: number;
  number: number;
  tileX: number;
  tileY: number;
  state: string;
  happiness: number;
  hunger: number;
  thirst: number;
  toilet: number;
  nausea: number;
  energy: number;
  cash: number;
  thoughts: readonly number[];
  tick: number;
}

/** What every window controller gets. */
export interface UiContext {
  windows: WindowManager;
  actions: GameUIActions;
  alternate(): boolean;
  selectedGuest(): GuestSelection | null;
  /** Opens the ride's window; `pieceId` is the track piece the player clicked to open it. */
  openRide(rideId: number, pieceId?: number): void;
  /** The track piece clicked to open the ride's window, if it was opened from one. */
  clickedTrackPiece(rideId: number): number | undefined;
  openGuest(guestId: number): void;
  openWorker(staffId: number): void;
  openWindow(id: string): void;
  chooseTool(tool: ToolMode): void;
  currentTool(): ToolMode;
  currentSpeed?(): GameSpeed;
  setSpeed?(speed: GameSpeed): void;
}

export interface WindowController {
  viewport?: InspectionViewport;
  update(snapshot: Snapshot | null, stats: Stats | null): void;
}
