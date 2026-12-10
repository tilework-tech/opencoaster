import type { FoundationSource } from './scenery-foundation';
import type { HabitatHeatmap } from './habitat-heatmap';
import type { TrackHeatmap } from './track-heatmap';
import type { Snapshot } from '../worker/snapshot';
import type { Rotation } from './projection';
import type { ObjectPickTarget } from '../input/object-picking';
import type { ViewVisibility } from './view-visibility';

export interface MapData {
  width: number;
  height: number;
  entranceX?: number;
  entranceY?: number;
  heights: Uint8Array;
  surface: Uint8Array;
  /** Persisted terrain material and cliff-edge appearance below paths and water. */
  terrain?: Uint8Array;
  slope: Uint8Array;
  waterLevel?: Uint8Array;
  ownership?: Uint8Array;
  pathElements?: Int32Array;
  pathCount?: number;
  /** Rows of x, y, base, flags and item ID. Negative IDs encode the full catalog wall payload. */
  sceneryElements?: Int32Array;
  sceneryCount?: number;
  /** Optional packed primary/secondary colour byte per scenery row. */
  sceneryColours?: Uint8Array;
  scenerySignText?: Readonly<Record<number, string>>;
}

/**
 * A footpath piece a placement preview draws in the world, in the terms of `MapData.pathElements`:
 * its base level and PathFlag bits. A refused tile is drawn flat on the ground, tinted red.
 */
export interface PathPieceGhost {
  x: number;
  y: number;
  /** Base level of the piece, in the same units as `MapData.heights`. */
  level: number;
  /** PathFlag bits: connections, queue, and slope with its direction. */
  flags: number;
  /** Packed footpath surface and railing appearance. */
  surface: number;
  tone: 'ok' | 'refused';
}

/**
 * A ride or scenery piece a placement preview draws in the world, translucent, at the depth the
 * built piece would take. A refused piece keeps its shape and is tinted red.
 */
export interface SpriteGhost {
  x: number;
  y: number;
  /** Source map tile for edge previews whose rendered x/y fall between tile centres. */
  tileX?: number;
  tileY?: number;
  /** Height in levels at the rendered ground pivot; edge props may be between tile levels. */
  level: number;
  /** Atlas key (optionally with a `#frame` suffix) already in the camera's rotation. */
  sprite: string;
  /** Which built kind the piece sorts as: rides and scenery use different depth offsets. */
  kind: 'ride' | 'scenery' | 'path-addition';
  /** Rendered world-pixel box for scenery and path additions. */
  width?: number;
  height?: number;
  tone: 'ok' | 'refused';
  /** Edge previews stay visible over the wall they would replace or that blocks them. */
  edgeWall?: true;
  foundation?: FoundationSource;
  /** Optional packed 24-bit RGB colour tint for tinted scenery ghosts. */
  tint?: number;
}

export interface Camera {
  /** World-pixel point at the centre of the viewport. */
  x: number;
  y: number;
  zoom: number;
  rotation: Rotation;
  showGridlines?: boolean;
  /** Uses the sky and ambient palette for the in-game time of day. */
  dayNight?: boolean;
  /** Optional frozen hour of day (0..24) from Creative / Cheats Time Freeze. */
  frozenHour?: number;
  /** Lights lamps, open ride stations and stalls at dusk and night. */
  lampLights?: boolean;
  /** Active Cut-Away height-slice and See-Through visibility filters. */
  viewVisibility?: ViewVisibility;
}

export interface RenderViewport {
  id: string;
  camera: Camera;
  /** CSS-pixel rectangle relative to the main canvas. */
  rect: { x: number; y: number; width: number; height: number };
  /** Opaque DOM canvas inside the window slot; receives the cached view so windows stack normally. */
  output: HTMLCanvasElement;
}

/**
 * Rendering backend contract. The main thread owns exactly one Renderer; it never touches sim
 * state, only the immutable-for-the-frame Snapshot and the (rarely changing) MapData.
 *
 * Implementations: WebGL2Renderer (primary, instanced quads for tiles and entities with a
 * procedural atlas) and Canvas2DRenderer (fallback).
 */
export interface Renderer {
  readonly backend: string;
  readonly visibleSpriteCount: number;
  attach(canvas: HTMLCanvasElement): void;
  resize(width: number, height: number, devicePixelRatio: number): void;
  setMap(map: MapData): void;
  /** Footpath pieces drawn translucently in the world until replaced; an empty list clears them. */
  setGhosts(ghosts: readonly PathPieceGhost[]): void;
  /** Ride and scenery previews drawn in the depth-sorted world pass until replaced. */
  setSpriteGhosts(ghosts: readonly SpriteGhost[]): void;
  /**
   * Shows the land overlay (unowned land and its sale borders) on the terrain; on while a land,
   * land-rights or construction-rights tool is open, as in RCT2.
   */
  setLandOverlay(visible: boolean): void;
  /** Draws immutable per-tile suitability scores. Pass null to hide the heatmap. */
  setHabitatHeatmap(heatmap: HabitatHeatmap | null): void;
  /** Draws a coaster track speed or G-force heatmap overlay. Pass null to hide it. */
  setTrackHeatmap?(heatmap: TrackHeatmap | null): void;
  /** Shows track hidden below the terrain as a translucent overlay. */
  setUndergroundView(visible: boolean): void;
  /** Sets active Cut-Away height-slice and See-Through / Hide visibility toggles. */
  setViewVisibility(visibility: ViewVisibility): void;
  /** Selects the individual worker whose patrol blocks are shown; null hides them. */
  setPatrolStaff(staffId: number | null): void;
  /** Hides one guest or staff member from the park while the player holds them. */
  setHeldPerson(person: 'guest' | 'staff' | null, id?: number): void;
  /** Sets the 4×4 block shown under the pointer while editing the selected worker's area. */
  setPatrolPreview(tile: readonly [number, number] | null, remove: boolean): void;
  /** Hides a popped floating balloon immediately and spawns its colored latex burst. */
  popBalloon(id: number, color: number, x: number, y: number, z: number): void;
  /** True when the floating balloon with `id` has already been popped locally. */
  isBalloonPopped(id: number): boolean;
  draw(snapshot: Snapshot | null, camera: Camera): void;
  /** True while art the last frames drew is loaded but not yet usable (e.g. awaiting GPU upload). */
  hasPendingArt?(): boolean;
  /**
   * Set while the park is hidden behind its loading veil: the renderer may stall frames to make
   * loaded art usable at once (WebGL2 uploads every arrived page instead of a few per frame).
   */
  setWarmingUp?(warmingUp: boolean): void;
  /**
   * Refreshes cached offscreen views when requested and presents each into its output canvas.
   * Call before `draw` in the same frame: WebGL2 stages views in the main canvas.
   */
  drawViewports(
    snapshot: Snapshot | null,
    viewports: readonly RenderViewport[],
    refreshIds: readonly string[],
  ): void;
  /**
   * Renders one offscreen 1x tile centered on `camera` and copies it into `target` at
   * `(destX, destY)`. Used for tiled Giant Park Screenshots without flickering the main canvas.
   */
  renderTile(
    snapshot: Snapshot | null,
    camera: Camera,
    width: number,
    height: number,
    target: CanvasRenderingContext2D,
    destX: number,
    destY: number,
  ): boolean;
  /** Every pickable atlas sprite, in back-to-front order, in viewport-local coordinates. */
  objectTargets(
    snapshot: Snapshot | null,
    camera: Camera,
    viewport: { width: number; height: number },
  ): readonly ObjectPickTarget[];
  /** Returns the topmost visible atlas sprite at a viewport-local pointer position. */
  pickObject(
    snapshot: Snapshot | null,
    camera: Camera,
    screenX: number,
    screenY: number,
    viewport: { width: number; height: number },
  ): ObjectPickTarget | null;
  dispose(): void;
}
