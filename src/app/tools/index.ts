import type { Camera, MapData, Renderer } from '../../render/renderer';
import type { Command } from '../../sim/core/commands';
import { pickTile } from '../../render/projection';
import type { GameUI, GuestSelection, ToolMode } from '../../ui/game-ui';
import type { SimClient } from '../../worker/sim-client';
import { findRideIdAtTile, pickTrackPiece } from '../../input/object-picking';
import type { CoasterPanel } from '../../ui/coaster-panel';
import { SCENERY_BY_ID, SceneryItem, isWallScenery, sceneryFootprint } from '../../sim/map/scenery';
import { autoStackWallBase, elevatedSceneryBase } from './scenery-placement';
import { nearestWallEdge } from '../../input/wall-edge';
import {
  mazeHasTile,
  mazeHoverGhosts,
  mazeToolClickCommand,
  mazeToolDragStepCommand,
  type MazeToolMode,
} from './maze/controller';
import {
  handleFlowerbedTool,
  handleLandPurchase,
  handlePathAdditionTool,
  handlePathTool,
  handlePatrolTool,
  handleSceneryTool,
} from './handlers';
import { findGuestAt } from './selection';
import type { PathFeedback } from './path-feedback';
import type { LandController } from './land-controller';
import type { AreaController } from './area-controller';
import type { AreaBlueprintController } from './area-blueprint-controller';
import type { TrackHeatmapController } from './track-heatmap-controller';
import type { PathTool } from './path/controller';
import { pickPathElement, pickTileAtLevel } from './path/pick';
import type { PickedPathElement } from './path/pick';
import type { Tile } from './path/run';
import { project } from '../../render/projection';
import { OWNED } from '../../sim/map/tile-map';
import { guestRowState } from '../../worker/snapshot';
import { RideInfo, RIDE_INFO_STRIDE } from '../../worker/snapshot';
import { RIDE_CATALOG, type RideType } from '../../sim/rides/ride-types';
import type { ObjectPickTarget } from '../../input/object-picking';
import { drawHeldSprite, drawSpriteOutline, heldLiftPixels, hoverGroup } from './object-overlay';
import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { barrierAction, biomeAction, gateAction, isZooTool } from './zoo-tools';
import type { PlacementHover } from '../input';
import type { WallPlacement } from '../../sim/map/wall-preview';
import type { BarrierAction } from '../../sim/zoo/barrier-actions';
import type { ZooAction } from '../../sim/zoo/commands';
import {
  canBrushScenery,
  MAX_SCENERY_BRUSH_TILES,
  sceneryBrushTiles,
} from '../../sim/map/scenery-brush';
import type { SceneryBrush, SceneryBrushSize } from '../../sim/map/scenery-brush';
import { SceneryStroke } from './scenery-brush';
import type { SceneryBrushSettings } from './scenery-brush';
import { zooView } from '../../ui/zoo-data';
import { pickReleasedBalloon } from '../../render/people-art';
import { sampleSceneryAt, type SampledScenery, type ShiftStackSession } from './scenery-pro';

type MovingPerson = { person: 'guest' | 'staff'; id: number; sprite?: ObjectPickTarget };

function tilesBetween(start: Tile, end: Tile): Tile[] {
  const points: Tile[] = [];
  let x = start.x;
  let y = start.y;
  const dx = Math.abs(end.x - x);
  const dy = Math.abs(end.y - y);
  const sx = x < end.x ? 1 : -1;
  const sy = y < end.y ? 1 : -1;
  let error = dx - dy;
  while (x !== end.x || y !== end.y) {
    const twice = error * 2;
    if (twice > -dy) {
      error -= dy;
      x += sx;
    }
    if (twice < dx) {
      error += dx;
      y += sy;
    }
    points.push({ x, y });
  }
  return points;
}

export interface ToolControllerDependencies {
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  sim: SimClient;
  camera: Camera;
  gameUi: GameUI;
  coasterPanel: CoasterPanel;
  selectedTool: () => ToolMode;
  selectedGuest: () => GuestSelection | null;
  setSelectedGuest: (guest: GuestSelection | null) => void;
  alternate: () => boolean;
  land: LandController;
  areaTools: Record<'clear' | 'water', AreaController>;
  areaBlueprint?: AreaBlueprintController;
  trackHeatmap?: TrackHeatmapController;
  pathFeedback: PathFeedback;
  pathTool: PathTool;
  sceneryItem: () => SceneryItem;
  sceneryRotation: () => number;
  sceneryHeight: () => number;
  sceneryLockedZ?: () => number | null;
  sceneryColours?: () => readonly [number, number];
  sceneryShiftSession?: () => ShiftStackSession | null;
  sceneryEyedropper?: () => boolean;
  onEyedropperSample?: (sampled: SampledScenery) => void;
  onInspectTile?: (tile: [number, number]) => void;
  sceneryText: () => string;
  sceneryEdge: () => number | null;
  sceneryBrushSize: (tool: 'scenery' | 'flowerbed') => SceneryBrushSize;
  patrolStaffId: () => number | null;
  clearRideSetupNotice: () => void;
  rideTileClick: (x: number, y: number) => void;
  /** Whether a viewport point lies on the track tool's build preview. */
  trackGhostAt: (x: number, y: number) => boolean;
  /** The Hedge Maze the Maze tool edits, or null. */
  mazeRideId: () => number | null;
  /** Active Maze Construction mode ('build' | 'fill' | 'bulldoze'). */
  mazeMode: () => MazeToolMode;
  /** Fired immediately when the player clicks and pops a floating balloon. */
  onBalloonPop?: (pan: number, info: { id: number; color: number; count: number }) => void;
}

export function createToolController(deps: ToolControllerDependencies) {
  let movingPerson: MovingPerson | null = null;
  let hoverOutline: HTMLCanvasElement | null = null;
  let hoveredTargetKey = '';
  let hoverOrigin = { x: 0, y: 0 };
  let hoveredObjectName: string | null = null;
  let objectPopup: HTMLDivElement | null = null;
  let liftedPerson: HTMLCanvasElement | null = null;
  let wallDragTiles = new Map<string, Tile>();
  let wallDragLast: Tile | null = null;
  let wallDragEdge = 0;
  let wallDragAutoZ: number | null = null;
  let biomeDrag: { start: Tile; end: Tile } | null = null;
  let sceneryStroke: SceneryStroke | null = null;
  let brushPreview: { key: string; map: MapData; brush: SceneryBrush } | null = null;
  let wallDragTool: ToolMode | null = null;
  let mazeDragLast: Tile | null = null;
  let mazeDragStartEdge = 0;
  let mazeDragStepped = false;
  let wallHover: PlacementHover | null = null;
  let wallHoverEdge = 0;
  let cachedWallPreview: { key: string; map: MapData; placements: WallPlacement[] } | null = null;
  let removeBarrierDrag = false;
  let dropMarker: HTMLDivElement | null = null;
  let dropShadow: HTMLDivElement | null = null;
  let balloonHovering = false;
  let balloonsPopped = 0;
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const handlerDeps = {
    sim: deps.sim,
    gameUi: deps.gameUi,
    selectedTool: deps.selectedTool,
    alternate: deps.alternate,
    pathTool: deps.pathTool,
    sceneryItem: deps.sceneryItem,
    sceneryRotation: deps.sceneryRotation,
    sceneryHeight: deps.sceneryHeight,
    sceneryLockedZ: deps.sceneryLockedZ,
    sceneryColours: deps.sceneryColours,
    sceneryText: deps.sceneryText,
    patrolStaffId: deps.patrolStaffId,
  };

  function tileAt(clientX: number, clientY: number): Tile | null {
    const rect = deps.canvas.getBoundingClientRect();
    const map = deps.sim.map;
    if (!map) return null;
    const tile = pickTile(clientX - rect.left, clientY - rect.top, map, deps.camera, {
      width: rect.width,
      height: rect.height,
    });
    return tile ? { x: tile[0], y: tile[1] } : null;
  }

  function pathTargetAt(
    clientX: number,
    clientY: number,
  ): { tile: Tile; picked: PickedPathElement | null } | null {
    const rect = deps.canvas.getBoundingClientRect();
    const map = deps.sim.map;
    if (!map) return null;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const viewport = { width: rect.width, height: rect.height };
    const picked = pickPathElement(localX, localY, map, deps.camera, viewport);
    if (picked) return { tile: { x: picked.x, y: picked.y }, picked };
    const tile = pickTile(localX, localY, map, deps.camera, viewport);
    return tile ? { tile: { x: tile[0], y: tile[1] }, picked: null } : null;
  }

  function dropCheck(tile: Tile | null): { ok: boolean; reason: string } {
    const map = deps.sim.map;
    if (!tile || !map) return { ok: false, reason: 'choose a tile inside the park map.' };
    const index = tile.y * map.width + tile.x;
    const owned = ((map.ownership?.[index] ?? 0) & OWNED) !== 0;
    let walkable = false;
    for (let i = 0; i < (map.pathCount ?? 0); i++) {
      const offset = i * 6;
      if (map.pathElements?.[offset] === tile.x && map.pathElements[offset + 1] === tile.y) {
        walkable = true;
        break;
      }
    }
    if (!walkable && !owned)
      return { ok: false, reason: 'destination must be a path or owned land.' };
    if ((map.waterLevel?.[index] ?? 0) > map.heights[index]! && movingPerson?.person !== 'guest')
      return { ok: false, reason: 'destination is underwater.' };
    return { ok: true, reason: '' };
  }

  function updatePersonMoveVisual(clientX: number, clientY: number): void {
    if (!movingPerson) return;
    const map = deps.sim.map;
    const rect = deps.canvas.getBoundingClientRect();
    liftedPerson ??= Object.assign(document.createElement('canvas'), {
      className: 'person-pickup-ghost',
    });
    dropMarker ??= Object.assign(document.createElement('div'), {
      className: 'person-drop-marker',
    });
    dropShadow ??= Object.assign(document.createElement('div'), {
      className: 'person-drop-shadow',
    });
    if (!liftedPerson.isConnected) document.body.append(liftedPerson);
    if (!dropMarker.isConnected) document.body.append(dropMarker);
    if (!dropShadow.isConnected) document.body.append(dropShadow);
    const sprite = movingPerson.sprite;
    if (sprite && liftedPerson.dataset.person !== `${movingPerson.person}:${movingPerson.id}`) {
      drawHeldSprite(liftedPerson, sprite);
      liftedPerson.dataset.person = `${movingPerson.person}:${movingPerson.id}`;
    }
    const lift = heldLiftPixels(deps.camera.zoom);
    Object.assign(liftedPerson.style, {
      left: `${clientX - (sprite?.anchorX ?? 8)}px`,
      top: `${clientY - lift - (sprite?.anchorY ?? 20)}px`,
    });
    const tile = tileAt(clientX, clientY);
    const check = dropCheck(tile);
    dropMarker.dataset.valid = String(check.ok);
    dropShadow.dataset.valid = String(check.ok);
    if (tile && map) {
      const point = new Float64Array(2);
      const tileIndex = tile.y * map.width + tile.x;
      const surfaceLevel = Math.max(map.heights[tileIndex]!, map.waterLevel?.[tileIndex] ?? 0);
      project(
        tile.x * TILE_UNITS + TILE_UNITS / 2,
        tile.y * TILE_UNITS + TILE_UNITS / 2,
        surfaceLevel * Z_STEP,
        map.width,
        map.height,
        deps.camera.rotation,
        point,
      );
      const x = rect.left + rect.width / 2 + (point[0]! - deps.camera.x) * deps.camera.zoom;
      const y = rect.top + rect.height / 2 + (point[1]! - deps.camera.y) * deps.camera.zoom;
      const zoom = deps.camera.zoom;
      Object.assign(dropMarker.style, {
        left: `${x - 22 * zoom}px`,
        top: `${y - 11 * zoom}px`,
        width: `${44 * zoom}px`,
        height: `${22 * zoom}px`,
        display: 'block',
      });
      Object.assign(dropShadow.style, {
        left: `${clientX - 14 * zoom}px`,
        top: `${clientY - 6 * zoom}px`,
        width: `${28 * zoom}px`,
        height: `${12 * zoom}px`,
        display: 'block',
      });
    } else {
      dropMarker.style.display = 'none';
      dropShadow.style.display = 'none';
    }
    deps.gameUi.setToolStatus(check.ok ? 'Release to drop.' : `Drop refused: ${check.reason}`);
  }

  function hidePersonMoveVisual(): void {
    deps.renderer.setHeldPerson(null);
    if (liftedPerson) delete liftedPerson.dataset.person;
    if (liftedPerson) liftedPerson.remove();
    if (dropMarker) dropMarker.remove();
    if (dropShadow) dropShadow.remove();
  }

  function removePathAt(clientX: number, clientY: number): void {
    const target = pathTargetAt(clientX, clientY);
    if (!target) return;
    deps.sim.command({
      type: 'removePath',
      x: target.tile.x,
      y: target.tile.y,
      ...(target.picked ? { z: target.picked.base } : {}),
    });
    deps.gameUi.setToolStatus(`Path removal requested at ${target.tile.x}, ${target.tile.y}.`);
  }

  function pickBalloonAt(clientX: number, clientY: number) {
    if (!deps.sim.latest?.releasedBalloons?.count) return null;
    const rect = deps.canvas.getBoundingClientRect();
    return pickReleasedBalloon(
      deps.sim.latest,
      deps.sim.map,
      deps.camera,
      { width: rect.width, height: rect.height },
      clientX - rect.left,
      clientY - rect.top,
      reducedMotion?.matches ?? false,
      (id) => deps.renderer.isBalloonPopped(id),
    );
  }

  function pickedObject(clientX: number, clientY: number): ObjectPickTarget | null {
    const rect = deps.canvas.getBoundingClientRect();
    return deps.renderer.pickObject(
      deps.sim.latest,
      deps.camera,
      clientX - rect.left,
      clientY - rect.top,
      {
        width: rect.width,
        height: rect.height,
      },
    );
  }

  function hoverCanvas(clientX: number, clientY: number): void {
    if (movingPerson) {
      clearObjectHover();
      if (!movingPerson.sprite) {
        const rect = deps.canvas.getBoundingClientRect();
        const held = movingPerson;
        movingPerson.sprite = deps.renderer
          .objectTargets(deps.sim.latest, deps.camera, { width: rect.width, height: rect.height })
          .find((t) => t.personId === held.id && t.kind === held.person);
        deps.renderer.setHeldPerson(held.person, held.id);
      }
      updatePersonMoveVisual(clientX, clientY);
      return;
    }
    if (pickBalloonAt(clientX, clientY)) {
      clearObjectHover();
      deps.canvas.style.cursor = 'pointer';
      balloonHovering = true;
      return;
    }
    if (balloonHovering) {
      deps.canvas.style.cursor = '';
      balloonHovering = false;
    }
    if (deps.selectedTool() !== 'select') {
      clearObjectHover();
      const target = deps.selectedTool() === 'track' ? pickedObject(clientX, clientY) : null;
      deps.trackHeatmap?.hover(clientX, clientY, target);
      return;
    }
    const target = pickedObject(clientX, clientY);
    deps.trackHeatmap?.hover(clientX, clientY, target);
    if (!target) {
      clearObjectHover();
      return;
    }
    deps.gameUi.setToolStatus(target.name);
    hoveredObjectName = target.name;
    if (!hoverOutline) {
      hoverOutline = document.createElement('canvas');
      hoverOutline.className = 'object-hover-outline';
      hoverOutline.setAttribute('aria-hidden', 'true');
      document.body.append(hoverOutline);
    }
    const rect = deps.canvas.getBoundingClientRect();
    const snapshot = deps.sim.latest;
    const viewport = { width: rect.width, height: rect.height };
    const flatRideIds = new Set<number>();
    for (let i = 0; snapshot && i < snapshot.rides.count; i++) {
      const offset = i * RIDE_INFO_STRIDE;
      if (!RIDE_CATALOG[snapshot.rideInfo[offset + RideInfo.Type]! as RideType]?.usesTrack)
        flatRideIds.add(snapshot.rideInfo[offset + RideInfo.Id]!);
    }
    const group = hoverGroup(
      target,
      deps.renderer.objectTargets(snapshot, deps.camera, viewport),
      flatRideIds,
    );
    const key = `${group.map((t) => t.id).join(',')}:${target.x}:${target.y}:${target.width}`;
    if (key !== hoveredTargetKey) {
      hoverOrigin = drawSpriteOutline(hoverOutline, group);
      hoveredTargetKey = key;
    }
    Object.assign(hoverOutline.style, {
      left: `${rect.left + hoverOrigin.x}px`,
      top: `${rect.top + hoverOrigin.y}px`,
      display: 'block',
    });
  }

  function clearObjectHover(): void {
    if (hoverOutline) hoverOutline.style.display = 'none';
    hoveredTargetKey = '';
    if (balloonHovering) {
      deps.canvas.style.cursor = '';
      balloonHovering = false;
    }
    if (hoveredObjectName !== null) {
      deps.gameUi.setToolStatus('');
      hoveredObjectName = null;
    }
  }

  function showObjectInfo(target: ObjectPickTarget, clientY: number): void {
    objectPopup?.remove();
    const popup = document.createElement('div');
    popup.dataset.objectInfo = '';
    popup.className = 'object-info-popup';
    const title = document.createElement('strong');
    title.textContent = target.name;
    popup.append(title);
    if (target.state) {
      const state = document.createElement('span');
      state.textContent = target.state;
      popup.append(state);
    }
    const button = (label: string, action: () => void) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.addEventListener('click', () => {
        action();
        popup.remove();
      });
      popup.append(control);
    };
    if (target.kind === 'scenery') {
      const scenery = deps.sim.map?.sceneryElements ?? [];
      const offset = (target.sceneryIndex ?? -1) * 5;
      const item = scenery[offset + 4] as SceneryItem | undefined;
      const edge = item !== undefined && isWallScenery(item) ? scenery[offset + 3] : undefined;
      const z = scenery[offset + 2];
      button('Remove', () =>
        deps.sim.command({ type: 'removeScenery', x: target.tileX, y: target.tileY, edge, z }),
      );
    }
    if (target.kind === 'path-addition') {
      const flags = deps.sim.map?.pathElements?.[target.pathIndex! * 6 + 3] ?? 0;
      const addition = flags & 0x1000 ? 1 : flags & 0x2000 ? 2 : flags & 0x4000 ? 3 : 4;
      button('Remove', () =>
        deps.sim.command({
          type: 'setPathAddition',
          x: target.tileX,
          y: target.tileY,
          addition: 0,
        }),
      );
      if (target.state === 'vandalised')
        button('Repair', () =>
          deps.sim.command({ type: 'setPathAddition', x: target.tileX, y: target.tileY, addition }),
        );
    }
    button('Done', () => {});
    Object.assign(popup.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      visibility: 'hidden',
    });
    document.body.append(popup);
    const canvasRect = deps.canvas.getBoundingClientRect();
    const box = {
      left: canvasRect.left + target.x,
      right: canvasRect.left + target.x + target.width,
      top: canvasRect.top + target.y,
      bottom: canvasRect.top + target.y + target.height,
    };
    const { width, height } = popup.getBoundingClientRect();
    const margin = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const side =
      box.right + margin + width <= viewportWidth - margin
        ? box.right + margin
        : box.left - margin - width;
    const left = Math.max(margin, Math.min(side, viewportWidth - width - margin));
    const top = Math.max(margin, Math.min(clientY - height / 2, viewportHeight - height - margin));
    Object.assign(popup.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' });
    objectPopup = popup;
  }

  /** Line-mode footpath drags; the path tool previews the run and lays it on release. */
  const pathDrag = {
    start(clientX: number, clientY: number): boolean {
      if (deps.alternate()) return false;
      const target = pathTargetAt(clientX, clientY);
      if (!target) return false;
      deps.pathTool.pointAt(clientX, clientY);
      return deps.pathTool.dragStart(target.tile, target.picked);
    },
    move(clientX: number, clientY: number): void {
      deps.pathTool.pointAt(clientX, clientY);
      const dragLevel = deps.pathTool.activeDragLevel();
      const map = deps.sim.map;
      if (dragLevel !== null && map) {
        const rect = deps.canvas.getBoundingClientRect();
        const tile = pickTileAtLevel(
          clientX - rect.left,
          clientY - rect.top,
          dragLevel,
          map,
          deps.camera,
          { width: rect.width, height: rect.height },
        );
        if (tile) deps.pathTool.dragMove(tile);
        return;
      }
      const tile = tileAt(clientX, clientY);
      if (tile) deps.pathTool.dragMove(tile);
    },
    end(): void {
      void deps.pathTool.dragEnd();
    },
    hover(clientX: number, clientY: number): void {
      deps.pathTool.pointAt(clientX, clientY);
      if (deps.alternate()) {
        deps.pathTool.hover(null);
        return;
      }
      const target = pathTargetAt(clientX, clientY);
      deps.pathTool.hover(
        target?.tile ?? null,
        target?.picked?.elevated ? target.picked.base : null,
      );
    },
    hoverEnd(): void {
      deps.pathTool.hoverEnd();
    },
    cancel(): void {
      deps.pathTool.dragCancel();
    },
  };

  function sendZoo(action: ZooAction | null): void {
    if (!deps.sim.latest?.scenario.zooEnabled) return;
    if (!action) {
      deps.gameUi.setToolStatus('No barrier type available.');
      return;
    }
    deps.sim.command({ type: 'zoo', action });
  }

  function wallEdgeAt(tile: Tile, clientX: number, clientY: number): number {
    const rect = deps.canvas.getBoundingClientRect();
    return nearestWallEdge(
      clientX - rect.left,
      clientY - rect.top,
      deps.sim.map!,
      deps.camera,
      rect,
      tile.x,
      tile.y,
    );
  }

  function wallAction(
    tool: ToolMode,
    tile: Tile,
    edge: number,
    remove: boolean,
  ): WallPlacement | Extract<BarrierAction, { type: 'removeBarrier' }> | null {
    const settings = deps.gameUi.zooTools;
    if (tool === 'zoo-barrier') return barrierAction(tile, edge, settings, remove);
    if (tool === 'zoo-gate') return gateAction(tile, edge, settings.gate, settings.barrierId);
    const item = deps.sceneryItem();
    const [primaryColor, secondaryColor] = deps.sceneryColours?.() ?? [0, 0];
    const lockedZ = deps.sceneryLockedZ?.() ?? wallDragAutoZ;
    const autoSnap = wallDragTool !== 'scenery';
    return {
      type: 'placeScenery',
      ...tile,
      item,
      rotation: edge,
      z: elevatedSceneryBase(
        deps.sim.map,
        tile.x,
        tile.y,
        item,
        deps.sceneryHeight(),
        edge,
        lockedZ,
        { autoSnap, snapshot: deps.sim.latest },
      ),
      ...(primaryColor ? { primaryColor } : {}),
      ...(secondaryColor ? { secondaryColor } : {}),
    };
  }

  function previewWallPlacements(hover: PlacementHover | null): WallPlacement[] | null {
    const tool = deps.selectedTool();
    const dragging = wallDragTool === tool;
    const map = deps.sim.map;
    if (!map || (!dragging && !hover)) return null;
    if (tool === 'scenery') {
      if (!dragging || !isWallScenery(deps.sceneryItem()) || deps.alternate()) return null;
    } else if (
      !deps.sim.latest?.scenario.zooEnabled ||
      (tool !== 'zoo-barrier' && tool !== 'zoo-gate')
    )
      return null;
    const settings = deps.gameUi.zooTools;
    if (
      tool === 'zoo-barrier' &&
      (settings.removeBarrier ||
        (dragging ? removeBarrierDrag : hover?.shiftKey || deps.alternate()) ||
        settings.barrierId === null)
    )
      return null;
    if (tool === 'zoo-gate' && settings.gate === 'remove') return null;

    const tile = hover && { x: hover.tile[0], y: hover.tile[1] };
    if (!dragging && hover !== wallHover) {
      wallHover = hover;
      wallHoverEdge = wallEdgeAt(tile!, hover!.clientX, hover!.clientY);
    }
    const edge = dragging ? wallDragEdge : wallHoverEdge;
    const key = [
      tool,
      edge,
      dragging ? wallDragTiles.size : `${tile!.x}:${tile!.y}`,
      deps.sceneryItem(),
      deps.sceneryHeight(),
      deps.sceneryLockedZ?.() ?? '',
      wallDragAutoZ ?? '',
      settings.barrierId,
      settings.gate,
    ].join(':');
    if (cachedWallPreview?.key !== key || cachedWallPreview.map !== map) {
      const placements = [];
      for (const point of dragging ? wallDragTiles.values() : [tile!]) {
        const action = wallAction(tool, point, edge, false);
        if (action && action.type !== 'removeBarrier') placements.push(action);
      }
      cachedWallPreview = { key, map, placements };
    }
    return cachedWallPreview.placements;
  }

  function previewBiomeBrush(hover: PlacementHover | null) {
    if (!hover || deps.selectedTool() !== 'zoo-biome') return null;
    const tile = { x: hover.tile[0], y: hover.tile[1] };
    return biomeAction(
      biomeDrag?.start ?? tile,
      biomeDrag?.end ?? tile,
      deps.gameUi.zooTools.material,
    );
  }

  function brushSettings(shiftKey: boolean): SceneryBrushSettings | null {
    const tool = deps.selectedTool();
    const remove = tool === 'scenery' ? deps.alternate() : shiftKey || deps.alternate();
    if (tool === 'flowerbed')
      return { size: deps.sceneryBrushSize(tool), paint: { flowers: !remove } };
    const item = deps.sceneryItem();
    if (
      tool === 'scenery' &&
      !remove &&
      !shiftKey &&
      !deps.sceneryEyedropper?.() &&
      deps.sceneryHeight() === 0 &&
      (deps.sceneryLockedZ?.() ?? null) === null &&
      canBrushScenery(item)
    )
      return {
        size: deps.sceneryBrushSize(tool),
        paint: { item, rotation: deps.sceneryRotation() },
      };
    return null;
  }

  function paintSceneryBrush(brush: SceneryBrush): void {
    deps.sim.command({ type: 'sceneryBrush', brush });
    const limit = brush.tiles.length === MAX_SCENERY_BRUSH_TILES;
    deps.gameUi.setToolStatus(
      limit
        ? 'Brush stroke reached 256 tiles. Start another stroke to keep painting.'
        : `Scenery brush requested on ${brush.tiles.length} tiles.`,
    );
  }

  function previewSceneryBrush(hover: PlacementHover | null): SceneryBrush | null {
    const map = deps.sim.map;
    const tool = deps.selectedTool();
    if (!map || (tool !== 'scenery' && tool !== 'flowerbed')) return null;
    const stroke = sceneryStroke;
    const settings = stroke?.settings ?? (hover && brushSettings(!!hover.shiftKey));
    if (!settings || (!stroke && settings.size === 1)) return null;
    const paint = settings.paint;
    const itemKey =
      'item' in paint ? `${paint.item}:${paint.rotation}` : `flowers:${paint.flowers}`;
    const targets = stroke ? stroke.tiles.size : hover!.tile.join(':');
    const key = `${itemKey}:${settings.size}:${stroke ? 'stroke' : 'hover'}:${targets}`;
    if (brushPreview?.key !== key || brushPreview.map !== map) {
      const tiles = stroke
        ? [...stroke.tiles.values()]
        : sceneryBrushTiles({ x: hover!.tile[0], y: hover!.tile[1] }, settings.size, map);
      brushPreview = { key, map, brush: { ...paint, tiles } };
    }
    return brushPreview.brush;
  }

  function orthogonalStepsBetween(start: Tile, end: Tile): Tile[] {
    const out: Tile[] = [];
    let x = start.x;
    let y = start.y;
    while (x !== end.x || y !== end.y) {
      if (Math.abs(end.x - x) >= Math.abs(end.y - y)) x += x < end.x ? 1 : -1;
      else y += y < end.y ? 1 : -1;
      out.push({ x, y });
    }
    return out;
  }

  function previewMazeGhosts(hover: PlacementHover | null) {
    if (!hover || deps.selectedTool() !== 'maze') return [];
    const rideId = deps.mazeRideId();
    const map = deps.sim.map;
    if (rideId === null || !map) return [];
    const [x, y] = hover.tile;
    const edge = wallEdgeAt({ x, y }, hover.clientX, hover.clientY);
    return mazeHoverGhosts(
      deps.sim.latest,
      map,
      rideId,
      deps.mazeMode(),
      x,
      y,
      edge,
      deps.camera.rotation,
    );
  }

  const wallDrag = {
    start(clientX: number, clientY: number, shiftKey: boolean): boolean {
      const tool = deps.selectedTool();
      if (tool === 'blueprint' && deps.areaBlueprint) {
        if (deps.areaBlueprint.dragStart(clientX, clientY)) {
          wallDragTool = 'blueprint';
          return true;
        }
        return false;
      }
      const map = deps.sim.map;
      if (tool === 'maze' && map) {
        const rideId = deps.mazeRideId();
        const tile = tileAt(clientX, clientY);
        if (rideId === null || !tile) return false;
        const edge = wallEdgeAt(tile, clientX, clientY);
        mazeDragLast = tile;
        mazeDragStartEdge = edge;
        mazeDragStepped = false;
        wallDragTool = 'maze';
        deps.sim.beginUndoGroup?.();
        const mode = deps.mazeMode();
        if (
          mode === 'build' ||
          mode === 'bulldoze' ||
          (mode === 'fill' && !mazeHasTile(deps.sim.latest, map.width, rideId, tile.x, tile.y))
        ) {
          const cmd = mazeToolClickCommand(
            deps.sim.latest,
            map,
            rideId,
            mode,
            tile.x,
            tile.y,
            edge,
          );
          if (cmd) deps.sim.command(cmd);
        }
        return true;
      }
      const settings = brushSettings(shiftKey);
      if (settings && map) {
        const tile = tileAt(clientX, clientY);
        if (!tile) return false;
        sceneryStroke = new SceneryStroke(settings, map, tile);
        brushPreview = null;
        return true;
      }
      const zoo = isZooTool(tool);
      if (zoo && !deps.sim.latest?.scenario.zooEnabled) return false;
      if (
        !zoo &&
        (tool !== 'scenery' ||
          shiftKey ||
          deps.sceneryEyedropper?.() ||
          !isWallScenery(deps.sceneryItem()) ||
          deps.alternate())
      )
        return false;
      const tile = tileAt(clientX, clientY);
      if (!tile || !map) return false;
      if (tool === 'zoo-biome') {
        biomeDrag = { start: tile, end: tile };
        return true;
      }
      if (tool === 'zoo-gate' && deps.gameUi.zooTools.gate === 'remove') return false;
      wallDragTool = tool;
      cachedWallPreview = null;
      removeBarrierDrag = shiftKey || deps.alternate();
      wallDragEdge =
        (tool === 'scenery' ? deps.sceneryEdge() : null) ?? wallEdgeAt(tile, clientX, clientY);
      const explicitWallHeight =
        (deps.sceneryLockedZ?.() ?? null) !== null || deps.sceneryHeight() > 0;
      wallDragAutoZ =
        tool === 'scenery' && !explicitWallHeight
          ? autoStackWallBase(map, tile.x, tile.y, wallDragEdge)
          : null;
      wallDragTiles = new Map([[`${tile.x}:${tile.y}`, tile]]);
      wallDragLast = tile;
      return true;
    },
    move(clientX: number, clientY: number): void {
      if (wallDragTool === 'blueprint') {
        deps.areaBlueprint?.dragMove(clientX, clientY);
        return;
      }
      const tile = tileAt(clientX, clientY);
      if (!tile) return;
      if (wallDragTool === 'maze' && mazeDragLast) {
        const rideId = deps.mazeRideId();
        const map = deps.sim.map;
        if (rideId === null || !map) return;
        const mode = deps.mazeMode();
        let prev = mazeDragLast;
        for (const next of orthogonalStepsBetween(prev, tile)) {
          mazeDragStepped = true;
          const cmd = mazeToolDragStepCommand(
            deps.sim.latest,
            map,
            rideId,
            mode,
            prev.x,
            prev.y,
            next.x,
            next.y,
          );
          if (cmd) deps.sim.command(cmd);
          prev = next;
        }
        mazeDragLast = tile;
        return;
      }
      if (sceneryStroke) {
        for (const point of tilesBetween(sceneryStroke.last, tile)) sceneryStroke.add(point);
        sceneryStroke.last = tile;
        return;
      }
      if (biomeDrag) {
        biomeDrag.end = tile;
        return;
      }
      if (!wallDragLast) return;
      const start = wallDragTiles.values().next().value as Tile | undefined;
      if (start) {
        const dx = Math.abs(tile.x - start.x);
        const dy = Math.abs(tile.y - start.y);
        const prevEdge = wallDragEdge;
        if (dx > dy && wallDragEdge % 2 === 0) wallDragEdge = wallDragEdge === 0 ? 1 : 3;
        else if (dy > dx && wallDragEdge % 2 === 1) wallDragEdge = wallDragEdge === 1 ? 0 : 2;
        if (
          wallDragEdge !== prevEdge &&
          wallDragTool === 'scenery' &&
          (deps.sceneryLockedZ?.() ?? null) === null &&
          deps.sceneryHeight() === 0
        ) {
          wallDragAutoZ = autoStackWallBase(deps.sim.map, start.x, start.y, wallDragEdge);
        }
      }
      for (const point of tilesBetween(wallDragLast, tile))
        wallDragTiles.set(`${point.x}:${point.y}`, point);
      wallDragLast = tile;
    },
    end(): void {
      if (wallDragTool === 'blueprint') {
        deps.areaBlueprint?.dragEnd();
        wallDragTool = null;
        return;
      }
      if (sceneryStroke) {
        const tool = 'flowers' in sceneryStroke.settings.paint ? 'flowerbed' : 'scenery';
        if (deps.selectedTool() === tool) paintSceneryBrush(sceneryStroke.brush());
      }
      if (biomeDrag && deps.selectedTool() === 'zoo-biome')
        sendZoo(biomeAction(biomeDrag.start, biomeDrag.end, deps.gameUi.zooTools.material));
      const tool = deps.selectedTool();
      if (wallDragTool === 'maze') {
        if (!mazeDragStepped && mazeDragLast && deps.mazeMode() === 'fill') {
          const rideId = deps.mazeRideId();
          const map = deps.sim.map;
          if (
            rideId !== null &&
            map &&
            mazeHasTile(deps.sim.latest, map.width, rideId, mazeDragLast.x, mazeDragLast.y)
          ) {
            const cmd = mazeToolClickCommand(
              deps.sim.latest,
              map,
              rideId,
              'fill',
              mazeDragLast.x,
              mazeDragLast.y,
              mazeDragStartEdge,
            );
            if (cmd) deps.sim.command(cmd);
          }
        }
        wallDrag.cancel();
        return;
      }
      if (wallDragTool === tool && (tool !== 'scenery' || isWallScenery(deps.sceneryItem()))) {
        const commands: Command[] = [];
        let missingBarrier = false;
        for (const tile of wallDragTiles.values()) {
          const action = wallAction(tool, tile, wallDragEdge, removeBarrierDrag);
          if (!action) {
            missingBarrier = true;
            break;
          }
          if (action.type === 'placeScenery') commands.push(action);
          else if (deps.sim.latest?.scenario.zooEnabled) commands.push({ type: 'zoo', action });
        }
        if (missingBarrier && commands.length === 0) {
          deps.gameUi.setToolStatus('No barrier type available.');
        } else if (commands.length === 1) {
          deps.sim.command(commands[0]!);
        } else if (commands.length > 1) {
          if (typeof deps.sim.commandBatch === 'function') deps.sim.commandBatch(commands);
          else for (const command of commands) deps.sim.command(command);
        }
        if (tool === 'scenery')
          deps.gameUi.setToolStatus(`Wall run placement requested · ${wallDragTiles.size} tiles.`);
      }
      wallDrag.cancel();
    },
    cancel(): void {
      if (wallDragTool === 'blueprint') deps.areaBlueprint?.dragCancel();
      if (wallDragTool === 'maze') deps.sim.endUndoGroup?.();
      sceneryStroke = null;
      brushPreview = null;
      biomeDrag = null;
      wallDragTiles.clear();
      wallDragLast = null;
      wallDragTool = null;
      wallDragAutoZ = null;
      mazeDragLast = null;
      mazeDragStepped = false;
      cachedWallPreview = null;
      removeBarrierDrag = false;
    },
  };

  function removeSceneryAt(clientX: number, clientY: number): void {
    const rect = deps.canvas.getBoundingClientRect();
    const map = deps.sim.map;
    if (!map) {
      deps.gameUi.setToolStatus('Scenery cannot be removed until the park map is ready.');
      return;
    }
    const tile = pickTile(clientX - rect.left, clientY - rect.top, map, deps.camera, {
      width: rect.width,
      height: rect.height,
    });
    if (!tile) {
      deps.gameUi.setToolStatus('No map tile under the pointer to remove scenery from.');
      return;
    }
    if (deps.sim.latest && findRideIdAtTile(deps.sim.latest, tile[0], tile[1]) !== null) {
      handleCanvasClick(clientX, clientY, false, true);
      return;
    }
    let hasScenery = false;
    const sceneryElements = map.sceneryElements ?? [];
    for (let item = 0; item < (map.sceneryCount ?? 0); item++) {
      const offset = item * 5;
      const definition = SCENERY_BY_ID[sceneryElements[offset + 4]];
      if (
        definition &&
        sceneryFootprint(definition, sceneryElements[offset + 3]).some(
          ([dx, dy]) =>
            sceneryElements[offset] + dx === tile[0] &&
            sceneryElements[offset + 1] + dy === tile[1],
        )
      ) {
        hasScenery = true;
        break;
      }
    }
    if (!hasScenery) {
      deps.gameUi.setToolStatus(`No scenery on tile ${tile[0]}, ${tile[1]} to remove.`);
      return;
    }
    deps.sim.command({ type: 'removeScenery', x: tile[0], y: tile[1] });
    deps.gameUi.setToolStatus(`Scenery removal requested at ${tile[0]}, ${tile[1]}.`);
  }

  function handleCanvasClick(
    clientX: number,
    clientY: number,
    shiftKey = false,
    forceSelect = false,
  ): void {
    deps.clearRideSetupNotice();
    deps.pathFeedback.pointAt(clientX, clientY);
    const rect = deps.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const map = deps.sim.map;
    if (!map) return;
    if (!movingPerson && !forceSelect) {
      const balloon = pickBalloonAt(clientX, clientY);
      if (balloon) {
        deps.renderer.popBalloon(balloon.id, balloon.color, balloon.x, balloon.y, balloon.z);
        const pan = Math.max(
          -1,
          Math.min(1, (balloon.screenX - rect.width / 2) / Math.max(1, rect.width / 2)),
        );
        balloonsPopped++;
        deps.onBalloonPop?.(pan, { id: balloon.id, color: balloon.color, count: balloonsPopped });
        clearObjectHover();
        return;
      }
    }
    const selectedTool = deps.selectedTool();
    const pickedPath =
      selectedTool === 'path' && !forceSelect
        ? pickPathElement(localX, localY, map, deps.camera, {
            width: rect.width,
            height: rect.height,
          })
        : null;
    const tile: [number, number] | null = pickedPath
      ? [pickedPath.x, pickedPath.y]
      : pickTile(localX, localY, map, deps.camera, {
          width: rect.width,
          height: rect.height,
        });
    const zoo = zooView(deps.sim.latest);
    const exhibitId =
      tile && zoo?.exhibitOf.length === map.width * map.height
        ? zoo.exhibitOf[tile[1] * map.width + tile[0]]
        : 0;
    const openExhibit = (id: number) => {
      deps.setSelectedGuest(null);
      deps.gameUi.openWindow(`exhibit-${id}`);
      deps.gameUi.update(deps.sim.latest, deps.sim.stats, null);
    };
    if (selectedTool === 'blueprint' && !forceSelect) {
      deps.areaBlueprint?.tap(clientX, clientY);
      return;
    }
    if (selectedTool === 'zoo-inspect' && !forceSelect) {
      if (exhibitId) openExhibit(exhibitId);
      else deps.gameUi.setToolStatus('Click inside a closed exhibit to inspect it.');
      return;
    }
    if (selectedTool === 'tile-inspector' && !forceSelect) {
      const pickedObj = pickedObject(clientX, clientY);
      const inspectPath = pickPathElement(localX, localY, map, deps.camera, {
        width: rect.width,
        height: rect.height,
      });
      const targetTile: [number, number] | null =
        pickedObj &&
        (pickedObj.kind === 'scenery' || pickedObj.kind === 'ride') &&
        pickedObj.tileX >= 0 &&
        pickedObj.tileY >= 0 &&
        pickedObj.tileX < map.width &&
        pickedObj.tileY < map.height
          ? [pickedObj.tileX, pickedObj.tileY]
          : inspectPath
            ? [inspectPath.x, inspectPath.y]
            : tile;
      if (targetTile) {
        deps.onInspectTile?.(targetTile);
        deps.gameUi.setToolStatus(`Inspecting tile (${targetTile[0]}, ${targetTile[1]}).`);
      } else {
        deps.gameUi.setToolStatus('Click a tile inside the park map to inspect it.');
      }
      return;
    }
    const object = selectedTool === 'select' || forceSelect ? pickedObject(clientX, clientY) : null;
    if (movingPerson && selectedTool === 'select' && !forceSelect) {
      const person = movingPerson;
      movingPerson = null;
      hidePersonMoveVisual();
      const check = dropCheck(tile ? { x: tile[0], y: tile[1] } : null);
      if (!check.ok || !tile) {
        deps.gameUi.setToolStatus(`Drop refused: ${check.reason}`);
        return;
      }
      deps.sim.command({
        type: 'setPersonPosition',
        person: person.person,
        personId: person.id,
        x: tile[0],
        y: tile[1],
      });
      deps.gameUi.setToolStatus(
        `${person.person === 'guest' ? 'Guest' : 'Staff'} moved to tile ${tile[0]}, ${tile[1]}.`,
      );
      return;
    }
    if (selectedTool !== 'select' && !forceSelect) {
      if (selectedTool === 'scenery' && deps.sceneryEyedropper?.()) {
        const picked = pickedObject(clientX, clientY);
        const sampled = sampleSceneryAt(map, tile, picked, deps.camera.viewVisibility);
        if (sampled) {
          deps.onEyedropperSample?.(sampled);
        } else {
          deps.gameUi.setToolStatus(
            'No placeable scenery there — click any placed scenery, wall, roof, or prop.',
          );
        }
        return;
      }
      if (selectedTool === 'scenery') {
        const shiftSession = deps.sceneryShiftSession?.();
        if (shiftSession) {
          const [sx, sy] = shiftSession.tile;
          const edge = isWallScenery(deps.sceneryItem())
            ? (shiftSession.edge ?? deps.sceneryEdge() ?? 0)
            : undefined;
          handleSceneryTool(handlerDeps, sx, sy, true, edge, shiftSession.currentZ);
          return;
        }
      }
      if (!tile) {
        deps.gameUi.setToolStatus(
          `${selectedTool[0].toUpperCase()}${selectedTool.slice(1)} tool · outside the park map.`,
        );
        return;
      }
      const [x, y] = tile;
      const brush = brushSettings(shiftKey);
      if (brush && brush.size > 1) {
        paintSceneryBrush({ ...brush.paint, tiles: sceneryBrushTiles({ x, y }, brush.size, map) });
        return;
      }
      if (isZooTool(selectedTool)) {
        const settings = deps.gameUi.zooTools;
        const position = { x, y };
        if (selectedTool === 'zoo-biome') {
          sendZoo(biomeAction(position, position, settings.material));
        } else {
          const edge = wallEdgeAt(position, clientX, clientY);
          const action = wallAction(selectedTool, position, edge, shiftKey || deps.alternate());
          if (action?.type !== 'placeScenery') sendZoo(action);
        }
      } else if (selectedTool === 'land') deps.land.tap(clientX, clientY, shiftKey);
      else if (selectedTool === 'clear' || selectedTool === 'water')
        deps.areaTools[selectedTool].tap(clientX, clientY, shiftKey || deps.alternate());
      else if (selectedTool === 'buy-land') handleLandPurchase(handlerDeps, x, y, false);
      else if (selectedTool === 'buy-rights') handleLandPurchase(handlerDeps, x, y, true);
      else if (selectedTool === 'path') handlePathTool(handlerDeps, x, y, pickedPath);
      else if (selectedTool === 'scenery') {
        const edge = isWallScenery(deps.sceneryItem())
          ? (deps.sceneryEdge() ??
            nearestWallEdge(
              localX,
              localY,
              map,
              deps.camera,
              {
                width: rect.width,
                height: rect.height,
              },
              x,
              y,
            ))
          : undefined;
        handleSceneryTool(handlerDeps, x, y, shiftKey, edge);
      } else if (
        selectedTool === 'bin' ||
        selectedTool === 'bench' ||
        selectedTool === 'shelter' ||
        selectedTool === 'queue-tv' ||
        selectedTool === 'donation-box' ||
        selectedTool === 'info-sign' ||
        selectedTool === 'lamp'
      )
        handlePathAdditionTool(handlerDeps, x, y);
      else if (selectedTool === 'flowerbed') handleFlowerbedTool(handlerDeps, x, y, shiftKey);
      else if (selectedTool === 'patrol') handlePatrolTool(handlerDeps, x, y, shiftKey);
      else if (selectedTool === 'ride') deps.rideTileClick(x, y);
      else if (selectedTool === 'maze') {
        const rideId = deps.mazeRideId();
        if (rideId === null) return;
        const edge = nearestWallEdge(
          localX,
          localY,
          map,
          deps.camera,
          { width: rect.width, height: rect.height },
          x,
          y,
        );
        const mode = deps.mazeMode();
        const command = mazeToolClickCommand(deps.sim.latest, map, rideId, mode, x, y, edge);
        if (command) {
          deps.sim.command(command);
          deps.gameUi.setToolStatus(
            mode === 'bulldoze'
              ? `Removing maze tile at ${x}, ${y}.`
              : mode === 'fill'
                ? `Filling maze wall at ${x}, ${y}.`
                : `Building & carving maze at ${x}, ${y}.`,
          );
        }
      } else trackToolClick(localX, localY, x, y, rect);
      return;
    }
    if (object) {
      deps.setSelectedGuest(null);
      if (
        object.kind === 'animal' &&
        object.animalId !== undefined &&
        deps.sim.latest?.scenario.zooEnabled
      ) {
        deps.gameUi.openWindow(`animal-${object.animalId}`);
        deps.gameUi.setToolStatus(`${object.name} information opened.`);
      } else if (object.kind === 'ride' && object.rideId !== undefined) {
        deps.gameUi.openRide(
          object.rideId,
          object.coasterPart === 'track' ? object.pieceId : undefined,
        );
        deps.gameUi.setToolStatus(`${object.name} information opened.`);
      } else if (object.kind === 'guest' && object.personId !== undefined) {
        const guest = findGuestAt(
          localX,
          localY,
          rect.width,
          rect.height,
          map,
          deps.camera,
          deps.sim,
        );
        deps.setSelectedGuest(guest);
        deps.gameUi.openWindow(`guest-${object.personId}`);
        deps.gameUi.setToolStatus(`${object.name} information opened.`);
      } else if (object.kind === 'staff' && object.personId !== undefined) {
        deps.gameUi.openWindow(`worker-${object.personId}`);
        deps.gameUi.setToolStatus(`${object.name} information opened.`);
      } else if (object.kind === 'park') {
        deps.gameUi.openWindow('park');
        deps.gameUi.setToolStatus('Park information opened.');
      } else if (
        object.kind === 'scenery' &&
        object.sceneryIndex !== undefined &&
        deps.sim.latest?.scenario.zooEnabled &&
        map.sceneryElements?.[object.sceneryIndex * 5 + 4] === SceneryItem.KeeperTalkPodium
      ) {
        const podiumTile = object.tileY * map.width + object.tileX;
        deps.gameUi.openWindow(`keeper-talk-${podiumTile}`);
        deps.gameUi.setToolStatus('Keeper Talk Podium opened.');
      } else if (
        object.kind === 'scenery' &&
        object.sceneryIndex !== undefined &&
        deps.sim.latest?.scenario.zooEnabled &&
        map.sceneryElements?.[object.sceneryIndex * 5 + 4] === SceneryItem.MarineShowPodium
      ) {
        const podiumTile = object.tileY * map.width + object.tileX;
        deps.gameUi.openWindow(`marine-show-${podiumTile}`);
        deps.gameUi.setToolStatus('Marine Show Podium opened.');
      } else if (
        object.kind === 'scenery' &&
        object.sceneryIndex !== undefined &&
        deps.sim.latest?.scenario.zooEnabled &&
        map.sceneryElements?.[object.sceneryIndex * 5 + 4] === SceneryItem.AquariumBleachers
      ) {
        // Clicking Aquarium Bleachers opens the linked Marine Show Podium if nearby, else the adjacent tank.
        const shows = deps.sim.latest.zoo?.marineShows ?? [];
        const nearbyShow = shows.find(
          (s) => Math.abs(s.x - object.tileX) <= 6 && Math.abs(s.y - object.tileY) <= 6,
        );
        if (nearbyShow) {
          deps.gameUi.openWindow(`marine-show-${nearbyShow.tile}`);
          deps.gameUi.setToolStatus('Marine Show Podium opened.');
        } else {
          showObjectInfo(object, clientY);
          deps.gameUi.setToolStatus(object.name);
        }
      } else {
        showObjectInfo(object, clientY);
        deps.gameUi.setToolStatus(object.name);
      }
      deps.gameUi.update(deps.sim.latest, deps.sim.stats, deps.selectedGuest());
      return;
    }
    if (exhibitId) {
      openExhibit(exhibitId);
      return;
    }
    const rideId =
      tile && deps.sim.latest ? findRideIdAtTile(deps.sim.latest, tile[0], tile[1]) : null;
    const guest =
      rideId === null
        ? findGuestAt(localX, localY, rect.width, rect.height, map, deps.camera, deps.sim)
        : null;
    let staffId: number | null = null;
    const snapshot = deps.sim.latest;
    if (!guest && snapshot) {
      const point = new Float64Array(2);
      let nearest = 18 * 18;
      for (let slot = 0; slot < snapshot.staff.count; slot++) {
        const offset = slot * 4;
        project(
          snapshot.staff.data[offset]!,
          snapshot.staff.data[offset + 1]!,
          snapshot.staff.data[offset + 2]!,
          map.width,
          map.height,
          deps.camera.rotation,
          point,
        );
        const dx = rect.width / 2 + (point[0] - deps.camera.x) * deps.camera.zoom - localX;
        const dy = rect.height / 2 + (point[1] - deps.camera.y) * deps.camera.zoom - localY;
        const distance = dx * dx + dy * dy;
        if (distance < nearest) {
          nearest = distance;
          staffId = snapshot.staffIds[slot]!;
        }
      }
    }
    deps.setSelectedGuest(guest);
    let selectionStatus = tile ? `Tile ${tile[0]}, ${tile[1]}` : 'Outside the park map.';
    if (rideId !== null) {
      deps.gameUi.openRide(rideId);
      let rideName: string | undefined;
      if (snapshot) {
        for (let slot = 0; slot < snapshot.rides.count; slot++) {
          const offset = slot * RIDE_INFO_STRIDE;
          if (snapshot.rideInfo[offset + RideInfo.Id] === rideId) {
            const name = RIDE_CATALOG[snapshot.rideInfo[offset + RideInfo.Type]! as RideType]?.name;
            if (name) rideName = `${name} ${rideId + 1}`;
            break;
          }
        }
      }
      selectionStatus = `${rideName ?? `Ride ${rideId + 1}`} information opened.`;
    } else if (guest) deps.gameUi.openWindow(`guest-${guest.id}`);
    else if (staffId !== null) deps.gameUi.openWindow(`worker-${staffId}`);
    else if (tile && map.entranceX === tile[0] && map.entranceY === tile[1])
      deps.gameUi.openWindow('park');
    deps.gameUi.setToolStatus(selectionStatus);
    deps.gameUi.update(deps.sim.latest, deps.sim.stats, deps.selectedGuest());
  }

  /**
   * Track tool: a click on the rails of a coaster selects that piece to edit from; a click on the
   * build preview or open ground builds as before.
   */
  function trackToolClick(
    localX: number,
    localY: number,
    x: number,
    y: number,
    rect: DOMRect,
  ): void {
    const snapshot = deps.sim.latest;
    if (snapshot && deps.coasterPanel.picksPieces() && !deps.trackGhostAt(localX, localY)) {
      const targets = deps.renderer.objectTargets(snapshot, deps.camera, {
        width: rect.width,
        height: rect.height,
      });
      const hit = pickTrackPiece(targets, localX, localY);
      if (hit && 'pieceId' in hit) {
        deps.gameUi.setToolStatus(deps.coasterPanel.selectPiece(hit.rideId, hit.pieceId));
        return;
      }
      if (hit) {
        deps.gameUi.setToolStatus(
          `That is the ride's ${hit.part === 'support' ? 'support' : 'train'}. Click the rails to select a piece of track.`,
        );
        return;
      }
    }
    deps.gameUi.setToolStatus(deps.coasterPanel.handleTileClick(x, y));
  }

  function personDragStart(clientX: number, clientY: number): boolean {
    if (deps.selectedTool() !== 'select' || !deps.sim.latest) return false;
    if (!deps.sim.map) return false;
    if (movingPerson) return true;
    if (pickBalloonAt(clientX, clientY)) return false;
    const target = pickedObject(clientX, clientY);
    if (target?.kind === 'guest' && target.personId !== undefined) {
      const snapshot = deps.sim.latest;
      const slot = snapshot.guestIds.indexOf(target.personId);
      if (slot < 0) return false;
      const state = guestRowState(snapshot.guests.data[slot * 4 + 3]!);
      if (state === 1 || state === 2 || state === 5) {
        deps.gameUi.setToolStatus('Pick up refused: guests on rides or in queues cannot be moved.');
        return true;
      }
      movingPerson = { person: 'guest', id: target.personId, sprite: target };
      clearObjectHover();
      deps.renderer.setHeldPerson('guest', target.personId);
      updatePersonMoveVisual(clientX, clientY);
      return true;
    }
    if (target?.kind !== 'staff' || target.personId === undefined) return false;
    movingPerson = { person: 'staff', id: target.personId, sprite: target };
    clearObjectHover();
    deps.renderer.setHeldPerson('staff', target.personId);
    updatePersonMoveVisual(clientX, clientY);
    return true;
  }

  function personDragMove(clientX: number, clientY: number): void {
    updatePersonMoveVisual(clientX, clientY);
  }

  function personDragEnd(clientX: number, clientY: number): void {
    if (!movingPerson) return;
    handleCanvasClick(clientX, clientY);
  }

  function personDragCancel(): void {
    movingPerson = null;
    hidePersonMoveVisual();
  }

  function beginPersonMove(person: 'guest' | 'staff', id: number): void {
    const guest = person === 'guest' ? (deps.sim.latest?.guestIds.indexOf(id) ?? -1) : -1;
    if (guest >= 0 && deps.sim.latest) {
      const state = guestRowState(deps.sim.latest.guests.data[guest * 4 + 3]!);
      if (state === 1 || state === 2 || state === 5) {
        deps.gameUi.setToolStatus('Pick up refused: guests on rides or in queues cannot be moved.');
        return;
      }
    }
    movingPerson = { person, id };
    deps.gameUi.setToolStatus(`Moving ${person} ${id} · choose a destination tile.`);
  }

  return {
    removePathAt,
    removeSceneryAt,
    handleCanvasClick,
    hoverCanvas,
    clearObjectHover,
    pathDrag,
    wallDrag,
    previewBiomeBrush,
    previewSceneryBrush,
    hasWallDrag: () => wallDragTool === deps.selectedTool(),
    previewWallPlacements,
    previewMazeGhosts,
    beginPersonMove,
    personDragStart,
    personDragMove,
    personDragEnd,
    personDragCancel,
  };
}
