import { trackDirection, trackPieceType } from '../../worker/track-metadata';
import type { Camera, MapData, SpriteGhost } from '../../render/renderer';
import { designGhostSprites } from '../../render/design-ghost';
import { project } from '../../render/projection';
import type { Rotation } from '../../render/projection';
import type { GameUI, ToolMode } from '../../ui/game-ui';
import {
  drawDirectionArrow,
  rideGhostSprites,
  starterStationMaxCount,
  starterStationPieceId,
} from '../../ui/track-preview';
import type { PlacementHover } from '../input';
import type { CoasterPanel } from '../../ui/coaster-panel';
import { ridePlacementLevel, ridePlacementValid } from '../../render/placement-art';
import { hireDockAutoDir, hireWaterSnapLevel } from '../../sim/rides/boat-hire';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import {
  DEFAULT_TOWER_HEIGHT,
  defaultRideHeight,
  isVariableHeightRide,
  variableHeightRideCost,
  variableHeightSpec,
} from '../../sim/rides/observation-tower';
import { formatMoney } from '../../ui/format';
import { FeedbackDomain } from '../../sim/core/feedback';
import { DEFAULT_MAZE_SIZE, MAX_MAZE_SIZE, MIN_MAZE_SIZE } from '../../sim/rides/maze-size';
import { rideFootprintTiles } from '../../sim/rides/ride-footprint';
import { DIR_DX, DIR_DY, Surface } from '../../sim/map/tile-map';
import { RIDE_INFO_STRIDE, RideFlag, RideInfo } from '../../worker/snapshot';
import type { SimClient } from '../../worker/sim-client';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { PieceFlag, PieceMode, TrackResult } from '../../sim/track/track-types';
import { rotateTile } from '../../sim/track/construction';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../../sim/core/constants';
import { capDevicePixelRatio } from '../../input/camera-controls';
import { feedbackMessage, previewStatus } from '../../ui/track-tool';
import { isShopCategory } from '../../sim/rides/ride-operations';
import { RideResult } from '../../sim/rides/ride-results';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import {
  autoStallFacing,
  stallFloorLevel,
  stallFrontProblemInMap,
  stallFrontTile,
} from '../../sim/rides/stall-front';
import type { FootpathControls } from '../../ui/ui-types';
import type { TrackDesign } from '../../designs/format';
import { designCost, designRefusal, planDesign } from '../../designs/planner';
import type { DesignPlan } from '../../designs/planner';
import type { Snapshot } from '../../worker/snapshot';
import { MAX_TRACK_LEVEL } from '../../sim/track/track-store';
import { designTrackSiteProblem } from './design-site';

interface RidePlacement {
  rideId: number;
  part: 'entrance' | 'exit';
  relocating: boolean;
  previousTile: [number, number] | null;
}

interface StallGhost {
  x: number;
  y: number;
  /** Direction the window faces: 0 = +x, 1 = +y, 2 = -x, 3 = -y. */
  facing: number;
  /** Height level of the stall floor. */
  floor: number;
  /** `RideResult` for what the window finds in front; `Ok` when guests could buy there. */
  problem: number;
  /** Whether the stall itself may be built on the tile. */
  buildable: boolean;
}

interface StarterStationPlan {
  pieceId: number;
  tiles: Array<[number, number]>;
  level: number;
  dir: number;
  valid: boolean;
}

interface PendingRideCreation {
  rideIds: number[];
  rideType: number;
  receipt: number;
  design?: { name: string; plan: DesignPlan };
  starterStation?: {
    pieceId: number;
    tiles: Array<[number, number]>;
    z: number;
    dir: number;
  };
}

interface DesignHover {
  design: TrackDesign;
  plan: DesignPlan;
  map: MapData;
  snapshot: Snapshot;
  siteKey: string;
  rotation: Rotation;
  problem: string | null;
  sprites: SpriteGhost[];
}

function designSiteSignature(snapshot: Snapshot, canAfford: boolean): string {
  let rideHash = snapshot.rides.count;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    rideHash = Math.imul(
      rideHash ^
        (snapshot.rideInfo[o + RideInfo.Id]! +
          (snapshot.rideInfo[o + RideInfo.Flags]! << 8) +
          (snapshot.rideInfo[o + RideInfo.TowerHeight]! << 16)),
      16777619,
    );
  }
  return `${canAfford ? 1 : 0}:${snapshot.scenario.restrictions.maxConstructionHeight ?? ''}:${snapshot.rides.count}:${snapshot.tracks.count}:${snapshot.occupancies.length}:${rideHash >>> 0}`;
}

export interface RideSetupDependencies {
  sim: SimClient;
  gameUi: GameUI;
  coasterPanel: CoasterPanel;
  camera: Camera;
  selectedTool: () => ToolMode;
  preview: HTMLCanvasElement;
  targets: SVGSVGElement;
  setPlacementHover: (hover: PlacementHover | null) => void;
  footpath: FootpathControls;
  /** Arms the Maze tool for a Hedge Maze once its entrance and exit are in place. */
  editMaze: (rideId: number) => void;
}

const QUEUE_PROMPT =
  'Build the queue: drag from the highlighted entrance out to a path. Guests only line up once the queue reaches a path.';

export function createRideSetup(deps: RideSetupDependencies) {
  const { sim, gameUi, coasterPanel, camera } = deps;
  const ridePlacementPreview = deps.preview;
  const ridePlacementTargets = deps.targets;
  let ridePlacement: RidePlacement | null = null;
  let ridePlacementCommandPending = false;
  let ridePlacementFeedbackSeq = -1;
  let ridePlacementFeedbackMessage: string | null = null;
  let pendingRideCreation: PendingRideCreation | null = null;
  /** A track design to lay down on the next track ride this tool creates. */
  let pendingDesign: TrackDesign | null = null;
  /** The stall just built, whose front stays highlighted until the player moves on. */
  let builtStallRideId: number | null = null;
  /** Tile of the stall just built; hovering it keeps showing what was built rather than a new preview. */
  let builtStallTile: string | null = null;
  /** The stall preview under the cursor this frame: where its window looks and what it finds there. */
  let stallGhost: StallGhost | null = null;
  /** Whether `stallGhost` was measured for the frame being drawn. */
  let stallGhostFresh = false;
  let stallGhostSignature = '';
  /** The starter station preview under the cursor this frame for custom tracked rides. */
  let trackStartGhost: StarterStationPlan | null = null;
  let trackStartGhostFresh = false;
  /** True once the player turns the stall being placed; until then it faces a usable path itself. */
  let placementDirChosen = false;
  let rideSetupNotice: string | null = null;
  let ridePlacementTargetSignature = '';
  let previewDrawn = false;
  /** Quarter turns the ride being placed is rotated by. */
  let placementDir = 0;
  let placementTowerHeight = DEFAULT_TOWER_HEIGHT;
  let placementMazeSize = DEFAULT_MAZE_SIZE;
  let designRaise = 0;
  let designHover: DesignHover | null = null;

  const rotateButton = document.createElement('button');
  rotateButton.type = 'button';
  rotateButton.className = 'ride-rotate-button';
  rotateButton.textContent = 'Rotate ride';
  rotateButton.setAttribute('aria-label', 'Rotate ride (R)');
  rotateButton.setAttribute('aria-keyshortcuts', 'R');
  rotateButton.hidden = true;
  rotateButton.addEventListener('click', () => rotatePlacement());
  ridePlacementPreview.parentElement?.append(rotateButton);
  const towerHeightControl = document.createElement('div');
  towerHeightControl.className = 'tower-height-control ride-placement-height-control';
  towerHeightControl.hidden = true;
  const lowerTower = document.createElement('button');
  lowerTower.type = 'button';
  lowerTower.className = 'ui-button';
  lowerTower.textContent = '−';
  lowerTower.setAttribute('aria-label', 'Lower tower by one section');
  const towerHeightLabel = document.createElement('span');
  const raiseTower = document.createElement('button');
  raiseTower.type = 'button';
  raiseTower.className = 'ui-button';
  raiseTower.textContent = '+';
  raiseTower.setAttribute('aria-label', 'Raise tower by one section');
  lowerTower.addEventListener('click', () => {
    const type = coasterPanel.rideType as RideType;
    const spec = variableHeightSpec(type);
    if (!spec) return;
    placementTowerHeight = Math.max(spec.minHeight, placementTowerHeight - 1);
    const name = RIDE_CATALOG[type]?.name ?? 'Tower';
    gameUi.setToolStatus(`${name} ${spec.label.toLowerCase()}: ${placementTowerHeight} levels.`);
    drawRidePlacementPreview(ridePlacementPreview.clientWidth, ridePlacementPreview.clientHeight);
  });
  raiseTower.addEventListener('click', () => {
    const type = coasterPanel.rideType as RideType;
    const spec = variableHeightSpec(type);
    if (!spec) return;
    placementTowerHeight = Math.min(spec.maxHeight, placementTowerHeight + 1);
    const name = RIDE_CATALOG[type]?.name ?? 'Tower';
    gameUi.setToolStatus(`${name} ${spec.label.toLowerCase()}: ${placementTowerHeight} levels.`);
    drawRidePlacementPreview(ridePlacementPreview.clientWidth, ridePlacementPreview.clientHeight);
  });
  towerHeightControl.append(lowerTower, towerHeightLabel, raiseTower);
  ridePlacementPreview.parentElement?.append(towerHeightControl);

  const mazeSizeControl = document.createElement('div');
  mazeSizeControl.className = 'ride-placement-height-control';
  mazeSizeControl.hidden = true;
  const mazeSizeLabel = document.createElement('label');
  mazeSizeLabel.textContent = 'Maze size ';
  const mazeSizePicker = document.createElement('select');
  mazeSizePicker.add(new Option('Freeform (1 × 1 — drag to build any size)', '1'));
  for (let size = MIN_MAZE_SIZE; size <= MAX_MAZE_SIZE; size++) {
    if (size > 8 && size !== 10 && size !== 12 && size !== 16) continue;
    mazeSizePicker.add(new Option(`${size} × ${size} starter`, String(size)));
  }
  mazeSizePicker.value = String(placementMazeSize);
  mazeSizePicker.addEventListener('change', () => {
    placementMazeSize = Number(mazeSizePicker.value);
    drawRidePlacementPreview(ridePlacementPreview.clientWidth, ridePlacementPreview.clientHeight);
  });
  mazeSizeLabel.append(mazeSizePicker);
  const mazeStarterNote = document.createElement('span');
  mazeStarterNote.className = 'maze-starter-note';
  mazeStarterNote.textContent = 'Starter size — expand freely to any size after placing!';
  mazeSizeControl.append(mazeSizeLabel, mazeStarterNote);
  ridePlacementPreview.parentElement?.append(mazeSizeControl);

  const designHeightControl = document.createElement('div');
  designHeightControl.className = 'ride-placement-height-control';
  designHeightControl.setAttribute('role', 'group');
  designHeightControl.setAttribute('aria-label', 'Design station height');
  designHeightControl.hidden = true;
  const lowerDesign = document.createElement('button');
  lowerDesign.type = 'button';
  lowerDesign.className = 'ui-button';
  lowerDesign.textContent = '−';
  lowerDesign.setAttribute('aria-label', 'Lower design station');
  lowerDesign.setAttribute('aria-keyshortcuts', 'Shift+PageDown');
  lowerDesign.addEventListener('click', () => adjustDesignHeight(-1));
  const designHeightLabel = document.createElement('span');
  const raiseDesign = document.createElement('button');
  raiseDesign.type = 'button';
  raiseDesign.className = 'ui-button';
  raiseDesign.textContent = '+';
  raiseDesign.setAttribute('aria-label', 'Raise design station');
  raiseDesign.setAttribute('aria-keyshortcuts', 'Shift+PageUp');
  raiseDesign.addEventListener('click', () => adjustDesignHeight(1));
  designHeightControl.append(lowerDesign, designHeightLabel, raiseDesign);

  const designPickerSelector = '[data-panel="ride-select"]';
  function isDesignControl(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(designPickerSelector) !== null;
  }

  function attachDesignControls(container: HTMLElement): void {
    container.append(designHeightControl);
    container
      .closest<HTMLElement>(designPickerSelector)
      ?.addEventListener('pointerleave', (event) => {
        if (pendingDesign && !isDesignControl(event.relatedTarget)) rideHoverClear();
      });
  }
  /** The ride whose queue the player is being asked to build; its entrance is highlighted. */
  let queuePromptRideId: number | null = null;
  /** Snapshots left in which the prompt is shown again, after the ride feedback line has had its say. */
  let queuePromptRepeats = 0;

  function chooseRideType(type: number, keepRidePicker = false): void {
    pendingDesign = null;
    coasterPanel.rideType = type;
    ridePlacement = null;
    rideHoverClear();
    ridePlacementCommandPending = false;
    ridePlacementFeedbackMessage = null;
    pendingRideCreation = null;
    rideSetupNotice = null;
    placementDir = 0;
    placementDirChosen = false;
    builtStallRideId = null;
    builtStallTile = null;
    placementTowerHeight = defaultRideHeight(type as RideType);
    placementMazeSize = DEFAULT_MAZE_SIZE;
    mazeSizePicker.value = String(placementMazeSize);
    designRaise = 0;
    designHover = null;
    gameUi.selectTool('ride', keepRidePicker);
    const def = RIDE_CATALOG[type as keyof typeof RIDE_CATALOG];
    if (def.usesTrack) coasterPanel.setStartDir(0);
    gameUi.setToolStatus(
      def.id === RideType.Maze
        ? 'Hedge Maze selected. Choose Freeform (1×1) or a starter size, tap land to place, then drag to expand freely to any size.'
        : isShopCategory(def.category)
          ? `${def.name} selected. Its service window faces the highlighted edge; press R or Rotate to turn it, then tap a tile you own.`
          : def.trackRules?.course === 'hire'
            ? `${def.name} selected. Click a lake or shoreline tile you own to place the dock; press Z or R to rotate it.`
            : def.usesTrack
              ? `${def.name} selected. Click a tile you own to place the starter station; press Z or R to rotate it.`
              : `${def.name} selected. Tap a tile you own to build it${
                  def.footprint.length > 1 ? '; press R to rotate it' : ''
                }.`,
    );
  }

  function chooseDesign(design: TrackDesign): void {
    if (sim.sharedPark) {
      gameUi.setToolStatus('Track designs can be placed in single-player parks only.');
      return;
    }
    const refusal = designRefusal(design);
    if (refusal) {
      gameUi.setToolStatus(refusal);
      return;
    }
    chooseRideType(design.rideType, true);
    pendingDesign = design;
    gameUi.setToolStatus(designPlacementHint(design));
  }

  function designPlacementHint(design: TrackDesign): string {
    return `${design.name} (${formatMoney(designCost(design))}). Choose the station tile. R rotates. Shift+Page Up and Shift+Page Down adjust height.`;
  }

  function adjustDesignHeight(direction: -1 | 1): boolean {
    if (!pendingDesign || deps.selectedTool() !== 'ride') return false;
    if (!pendingRideCreation)
      designRaise = Math.max(0, Math.min(MAX_TRACK_LEVEL, designRaise + direction));
    return true;
  }

  /** Turns the ride about to be placed a quarter turn; false when nothing is being placed. */
  function rotatePlacement(): boolean {
    if (ridePlacement || deps.selectedTool() !== 'ride') return false;
    const def = RIDE_CATALOG[coasterPanel.rideType];
    const stall = isShopCategory(def.category);
    if (pendingDesign) {
      if (pendingRideCreation) return true;
      placementDir = (placementDir + 1) & 3;
      gameUi.setToolStatus(
        `${pendingDesign.name} turned: its station faces ${screenDirectionName(placementDir)}.`,
      );
      return true;
    }
    const customTrack = def.usesTrack;
    if (!stall && !customTrack && def.footprint.length <= 1) return false;
    if (stall && !placementDirChosen && stallGhost) placementDir = stallGhost.facing;
    placementDir = (placementDir + 1) & 3;
    placementDirChosen = true;
    stallGhostSignature = '';
    if (customTrack) {
      coasterPanel.setStartDir(placementDir);
      gameUi.setToolStatus(
        `${def.name} turned: its station faces ${screenDirectionName(placementDir)}.`,
      );
      return true;
    }
    gameUi.setToolStatus(
      stall
        ? `${def.name} turned: its window faces ${screenDirectionName(placementDir)}.`
        : `${def.name} rotated.`,
    );
    return true;
  }

  /** Rotates only when hovering a custom tracked ride starter station (bound to `Z`). */
  function rotateTrackPlacement(): boolean {
    if (ridePlacement || pendingDesign || deps.selectedTool() !== 'ride') return false;
    const def = RIDE_CATALOG[coasterPanel.rideType];
    return Boolean(def?.usesTrack) && rotatePlacement();
  }

  /**
   * Computes the starter station tiles (1 for single-platform/dock/golf rides, up to 3 for
   * standard tracked rides) that fit from (`x`, `y`) facing `dir`.
   */
  function starterStationPlan(
    type: RideType,
    x: number,
    y: number,
    dir: number,
    map: MapData,
    snapshot: Snapshot,
  ): StarterStationPlan {
    const def = RIDE_CATALOG[type];
    const course = def.trackRules?.course;
    const d = course === 'hire' ? hireDockAutoDir(map, x, y, dir) : dir & 3;
    const pieceId = starterStationPieceId(type);
    const piece = PIECES_BY_ID[pieceId]!;
    const level =
      course === 'hire' ? hireWaterSnapLevel(map, x, y, d) : (map.heights[y * map.width + x] ?? 0);
    const liftRise = type === RideType.TerraceLift ? placementTowerHeight : undefined;
    const baseCost = isVariableHeightRide(type)
      ? variableHeightRideCost(type, def.cost, placementTowerHeight)
      : def.cost;
    const freeMoney = Boolean(snapshot.cheats?.noMoney || snapshot.scenario.editorMode);
    let remainingCash = freeMoney ? Number.MAX_SAFE_INTEGER : snapshot.park.cash - baseCost;
    const maxCount = starterStationMaxCount(type);
    const maxHeight = snapshot.scenario.restrictions.maxConstructionHeight;
    const occupancies = snapshot.cheats?.zeroClearance ? [] : snapshot.occupancies;
    const tiles: Array<[number, number]> = [];
    for (let step = 0; step < maxCount; step++) {
      const tx = x + DIR_DX[d]! * step;
      const ty = y + DIR_DY[d]! * step;
      const status = previewStatus(
        map,
        snapshot.buildable,
        piece,
        { x: tx, y: ty, dir: d },
        remainingCash,
        level,
        occupancies,
        type,
        maxHeight,
        liftRise,
      );
      if (status !== TrackResult.Ok) break;
      tiles.push([tx, ty]);
      if (!freeMoney) remainingCash -= piece.cost;
    }
    if (tiles.length === 0) {
      return { pieceId, tiles: [[x, y]], level, dir: d, valid: false };
    }
    return { pieceId, tiles, level, dir: d, valid: true };
  }

  /** Screen direction, in the current view, of world direction `dir` (0 = +x … 3 = -y). */
  function screenDirectionName(dir: number): string {
    const map = sim.map;
    const width = map?.width ?? 1;
    const height = map?.height ?? 1;
    const from = new Float64Array(2);
    const to = new Float64Array(2);
    const rotation = camera.rotation as Rotation;
    project(0, 0, 0, width, height, rotation, from);
    project(DIR_DX[dir]! * TILE_UNITS, DIR_DY[dir]! * TILE_UNITS, 0, width, height, rotation, to);
    return `${to[1]! < from[1]! ? 'up' : 'down'}-${to[0]! < from[0]! ? 'left' : 'right'}`;
  }

  /** Facing the stall being placed would take on (`x`, `y`) and what its window finds there. */
  function stallPlacement(x: number, y: number): StallGhost | null {
    const map = sim.map;
    const snapshot = sim.latest;
    const def = RIDE_CATALOG[coasterPanel.rideType];
    if (!map || !snapshot || !def || !isShopCategory(def.category)) return null;
    const tile = y * map.width + x;
    const floor = stallFloorLevel(map.heights[tile] ?? 0, map.slope[tile] ?? 0);
    const buildable = (tile: number) => snapshot.buildable[tile] === 1;
    const facing = placementDirChosen
      ? placementDir
      : autoStallFacing(map, x, y, floor, placementDir, buildable);
    return {
      x,
      y,
      facing,
      floor,
      problem: stallFrontProblemInMap(map, x, y, facing, floor, buildable),
      buildable: ridePlacementValid(coasterPanel.rideType, x, y, 0, map, snapshot),
    };
  }

  function rideHoverClear(): void {
    deps.setPlacementHover(null);
  }

  function cancelPlacement(): void {
    ridePlacement = null;
    ridePlacementCommandPending = false;
    ridePlacementFeedbackMessage = null;
  }

  function placeRidePart(rideId: number, part: 'entrance' | 'exit'): void {
    pendingDesign = null;
    const snapshot = sim.latest;
    const row = snapshot ? rideRow(snapshot, undefined, rideId) : null;
    const offset = row === null ? -1 : row * RIDE_INFO_STRIDE;
    const def =
      row === null
        ? undefined
        : RIDE_CATALOG[snapshot!.rideInfo[offset + RideInfo.Type] as keyof typeof RIDE_CATALOG];
    const isShop = def !== undefined && isShopCategory(def.category);
    if (!isShop && row !== null && snapshot) {
      const state = snapshot.rideInfo[offset + RideInfo.State];
      const phase = snapshot.rideInfo[offset + RideInfo.Phase];
      const busy =
        state === RideState.Open ||
        state === RideState.Testing ||
        phase === RidePhase.Loading ||
        phase === RidePhase.Running ||
        phase === RidePhase.Unloading;
      if (busy) {
        cancelPlacement();
        gameUi.setToolStatus('Close the ride first before moving its entrance or exit.');
        return;
      }
    }
    const flags = row === null || !snapshot ? 0 : snapshot.rideInfo[offset + RideInfo.Flags];
    const alreadyPlaced =
      !isShop &&
      (part === 'entrance'
        ? (flags & RideFlag.EntrancePlaced) !== 0
        : (flags & RideFlag.ExitPlaced) !== 0);
    const previousTile: [number, number] | null =
      alreadyPlaced && snapshot
        ? part === 'entrance'
          ? [
              snapshot.rideInfo[offset + RideInfo.EntranceX]!,
              snapshot.rideInfo[offset + RideInfo.EntranceY]!,
            ]
          : [
              snapshot.rideInfo[offset + RideInfo.ExitX]!,
              snapshot.rideInfo[offset + RideInfo.ExitY]!,
            ]
        : null;
    ridePlacement = { rideId, part, relocating: alreadyPlaced, previousTile };
    ridePlacementCommandPending = false;
    ridePlacementFeedbackMessage = null;
    gameUi.selectTool('ride');
    gameUi.collapseForPlacement?.();
    const rideName = def ? `${def.name} ${rideId + 1}` : `ride ${rideId}`;
    gameUi.setToolStatus(
      isShop
        ? `Click the side the ${def!.name}'s window should face.`
        : alreadyPlaced
          ? `Move ${part}: click a highlighted tile next to ${rideName}.`
          : `Click a tile next to ride ${rideId} to place its ${part}.`,
    );
  }

  /** Opens Footpaths with Queue line on and highlights the ride's entrance until its queue is built. */
  function promptQueue(rideId: number): void {
    queuePromptRideId = rideId;
    ridePlacement = null;
    ridePlacementCommandPending = false;
    deps.footpath.setMode('line');
    deps.footpath.setQueue(true);
    gameUi.openWindow('paths');
    gameUi.selectTool('path');
    queuePromptRepeats = 3;
    gameUi.setToolStatus(QUEUE_PROMPT);
  }

  function advanceQueuePrompt(snapshot: NonNullable<typeof sim.latest>): void {
    if (queuePromptRideId === null) return;
    const row = rideRow(snapshot, undefined, queuePromptRideId);
    const flags = row === null ? 0 : snapshot.rideInfo[row * RIDE_INFO_STRIDE + RideInfo.Flags];
    if (row === null || deps.selectedTool() !== 'path') {
      queuePromptRideId = null;
      queuePromptRepeats = 0;
    } else if (flags & RideFlag.QueueConnected && flags & RideFlag.HasQueue) {
      queuePromptRideId = null;
      queuePromptRepeats = 0;
      gameUi.setToolStatus('Queue connected. Test the ride, then open it.');
    } else if (queuePromptRepeats > 0) {
      queuePromptRepeats--;
      gameUi.setToolStatus(QUEUE_PROMPT);
    }
  }

  function drawQueuePrompt(context: CanvasRenderingContext2D): boolean {
    const snapshot = sim.latest;
    const map = sim.map;
    if (queuePromptRideId === null || !snapshot || !map) return false;
    const row = rideRow(snapshot, undefined, queuePromptRideId);
    if (row === null) return false;
    const offset = row * RIDE_INFO_STRIDE;
    const tileX = snapshot.rideInfo[offset + RideInfo.EntranceX];
    const tileY = snapshot.rideInfo[offset + RideInfo.EntranceY];
    const index = tileY * map.width + tileX;
    let promptLevel = map.heights[index] ?? 0;
    const pathElements = map.pathElements;
    const pathCount = pathElements
      ? Math.min(
          map.pathCount ?? Math.floor(pathElements.length / 6),
          Math.floor(pathElements.length / 6),
        )
      : 0;
    for (let i = 0; i < pathCount; i++) {
      const o = i * 6;
      if (pathElements![o] === tileX && pathElements![o + 1] === tileY) {
        promptLevel = pathElements![o + 2]!;
        break;
      }
    }
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    const point = new Float64Array(2);
    context.fillStyle = `rgba(255, 214, 84, ${0.25 + 0.25 * pulse})`;
    context.strokeStyle = 'rgba(255, 236, 150, .95)';
    context.lineWidth = 2.5;
    context.beginPath();
    for (const [dx, dy, first] of [
      [0, 0, true],
      [1, 0, false],
      [1, 1, false],
      [0, 1, false],
    ] as const) {
      project(
        (tileX + dx) * TILE_UNITS,
        (tileY + dy) * TILE_UNITS,
        promptLevel * Z_STEP,
        map.width,
        map.height,
        camera.rotation as Rotation,
        point,
      );
      const px = context.canvas.clientWidth / 2 + (point[0] - camera.x) * camera.zoom;
      const py = context.canvas.clientHeight / 2 + (point[1] - camera.y) * camera.zoom;
      if (first) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fill();
    context.stroke();
    return true;
  }

  function rideTileClick(x: number, y: number): void {
    if (ridePlacement) {
      if (ridePlacementCommandPending) return;
      sim.command({
        type: ridePlacement.part === 'entrance' ? 'placeRideEntrance' : 'placeRideExit',
        rideId: ridePlacement.rideId,
        x,
        y,
      });
      gameUi.setToolStatus(
        ridePlacement.relocating
          ? `Moving ${ridePlacement.part} for ride ${ridePlacement.rideId} to ${x}, ${y}…`
          : `Placing ${ridePlacement.part} for ride ${ridePlacement.rideId} at ${x}, ${y}.`,
      );
      ridePlacementFeedbackMessage = null;
      ridePlacementCommandPending = true;
      ridePlacementFeedbackSeq = sim.latest?.feedback.seq ?? -1;
    } else {
      if ((sim.sharedPark || pendingDesign) && pendingRideCreation) return;
      const latest = sim.latest;
      let design: PendingRideCreation['design'];
      if (pendingDesign) {
        if (sim.sharedPark) {
          gameUi.setToolStatus('Track designs can be placed in single-player parks only.');
          return;
        }
        const preview = previewDesign(pendingDesign, x, y);
        if (!preview) return;
        if (preview.problem) {
          gameUi.setToolStatus(preview.problem);
          return;
        }
        design = { name: pendingDesign.name, plan: preview.plan };
      }
      const rideType = coasterPanel.rideType as RideType;
      const rideDef = RIDE_CATALOG[rideType];
      const map = sim.map;
      const starterPlan =
        !design && rideDef?.usesTrack && map && latest
          ? starterStationPlan(rideType, x, y, placementDir, map, latest)
          : null;
      if (rideDef?.usesTrack) coasterPanel.setStartDir(placementDir);
      pendingRideCreation = {
        design,
        starterStation:
          starterPlan && starterPlan.valid
            ? {
                pieceId: starterPlan.pieceId,
                tiles: starterPlan.tiles,
                z: Math.round(starterPlan.level * TRACK_STEPS_PER_LEVEL),
                dir: starterPlan.dir,
              }
            : undefined,
        rideIds: latest
          ? Array.from(
              { length: latest.rides.count },
              (_, index) => latest.rideInfo[index * RIDE_INFO_STRIDE + RideInfo.Id],
            )
          : [],
        rideType: coasterPanel.rideType,
        receipt: sim.sharedPark ? (sim.rideCreation?.seq ?? 0) : (latest?.feedback.seq ?? 0),
      };
      const stall = stallPlacement(x, y);
      gameUi.setToolStatus(
        coasterPanel.createRideAt(
          x,
          y,
          stall ? stall.facing : placementDir,
          isVariableHeightRide(coasterPanel.rideType as RideType)
            ? placementTowerHeight
            : undefined,
          coasterPanel.rideType === RideType.Maze ? placementMazeSize : undefined,
        ),
      );
    }
  }

  function advanceRideSetup(snapshot: NonNullable<typeof sim.latest>): void {
    advanceQueuePrompt(snapshot);
    if (
      pendingDesign &&
      !pendingRideCreation &&
      (deps.selectedTool() !== 'ride' || sim.sharedPark)
    ) {
      pendingDesign = null;
      designHover = null;
    }
    if (pendingRideCreation) {
      const pending = pendingRideCreation;
      const receipt = sim.sharedPark ? sim.rideCreation : snapshot.feedback;
      let created: number | null = null;
      if (sim.sharedPark && receipt && receipt.seq !== pending.receipt) {
        if (receipt.code !== RideResult.Ok) {
          pendingRideCreation = null;
          gameUi.setToolStatus(
            feedbackMessage(FeedbackDomain.Ride, receipt.code, receipt.detail).text,
          );
        } else {
          created = rideRow(snapshot, pending.rideType, receipt.subject);
        }
      } else if (!sim.sharedPark && snapshot.rides.count > pending.rideIds.length) {
        pendingRideCreation = null;
        created = rideRow(snapshot, pending.rideType, undefined, pending.rideIds);
      } else if (
        pending.design &&
        receipt &&
        receipt.seq !== pending.receipt &&
        receipt.domain === FeedbackDomain.Ride &&
        receipt.subject === -1 &&
        receipt.code !== RideResult.Ok
      ) {
        pendingRideCreation = null;
        gameUi.setToolStatus(
          feedbackMessage(FeedbackDomain.Ride, receipt.code, receipt.detail).text,
        );
      }
      if (created !== null) {
        pendingRideCreation = null;
        const type = snapshot.rideInfo[created * RIDE_INFO_STRIDE + RideInfo.Type];
        const def = RIDE_CATALOG[type as keyof typeof RIDE_CATALOG];
        const rideId = snapshot.rideInfo[created * RIDE_INFO_STRIDE + RideInfo.Id];
        if (def?.usesTrack && pending.design) {
          placeDesign(pending.design, rideId);
        } else if (def?.usesTrack && pending.starterStation) {
          const { pieceId, tiles, z, dir } = pending.starterStation;
          coasterPanel.setStartDir(dir);
          const stationCommands = tiles.map(([tx, ty]) => ({
            type: 'placeTrack' as const,
            rideId,
            pieceType: pieceId,
            x: tx,
            y: ty,
            z,
            dir,
            mode: PieceMode.Normal,
          }));
          if (typeof sim.commandBatch === 'function')
            sim.commandBatch(stationCommands, 'Starter station');
          else for (const cmd of stationCommands) sim.command(cmd);
          coasterPanel.prepareForTrackContinuation(rideId);
        } else if (def?.usesTrack) {
          coasterPanel.setStartDir(placementDir);
        }
        if (def?.usesTrack && sim.sharedPark) {
          coasterPanel.setActiveRide(rideId);
          gameUi.selectTool('track');
        } else if (!def?.usesTrack) {
          if (isShopCategory(def.category)) {
            ridePlacement = null;
            ridePlacementCommandPending = false;
            gameUi.selectTool('ride');
            const offset = created * RIDE_INFO_STRIDE;
            const x = snapshot.rideInfo[offset + RideInfo.RideX];
            const y = snapshot.rideInfo[offset + RideInfo.RideY];
            const [fx, fy] = stallFrontTile(x, y, snapshot.rideInfo[offset + RideInfo.Dir]);
            const problem = snapshot.rideInfo[offset + RideInfo.StallFront];
            builtStallRideId = rideId;
            builtStallTile = `${x},${y}`;
            rideSetupNotice =
              problem === RideResult.Ok
                ? `${def.name} is open, serving from the footpath at ${fx}, ${fy}.`
                : `${def.name} is open but guests cannot reach it: ${
                    feedbackMessage(FeedbackDomain.Ride, problem).text
                  }`;
            gameUi.setToolStatus(rideSetupNotice);
          } else if (def.id === RideType.Maze) {
            ridePlacement = null;
            ridePlacementCommandPending = false;
            deps.editMaze(rideId);
            rideSetupNotice =
              'Maze Builder ready: drag to expand freely to any size, or place entrance & exit from the Maze Builder.';
            gameUi.setToolStatus(rideSetupNotice);
          } else {
            ridePlacement = { rideId, part: 'entrance', relocating: false, previousTile: null };
            ridePlacementCommandPending = false;
            gameUi.selectTool('ride');
            gameUi.setToolStatus(`Place entrance next to ${def.name}.`);
          }
        }
      }
    }

    if (ridePlacement && deps.selectedTool() !== 'ride') {
      cancelPlacement();
      return;
    }
    if (!ridePlacement) return;
    const row = rideRow(snapshot, undefined, ridePlacement.rideId);
    if (row === null) {
      cancelPlacement();
      return;
    }
    const offset = row * RIDE_INFO_STRIDE;
    const type = snapshot.rideInfo[offset + RideInfo.Type];
    const def = RIDE_CATALOG[type as keyof typeof RIDE_CATALOG];
    const flags = snapshot.rideInfo[offset + RideInfo.Flags];
    const placementReply =
      !sim.isRemote ||
      snapshot.feedback.command === 'placeRideEntrance' ||
      snapshot.feedback.command === 'placeRideExit';
    let relocationSucceeded = false;
    if (ridePlacement.relocating) {
      const currentTile: [number, number] | null =
        ridePlacement.part === 'entrance'
          ? flags & RideFlag.EntrancePlaced
            ? [
                snapshot.rideInfo[offset + RideInfo.EntranceX]!,
                snapshot.rideInfo[offset + RideInfo.EntranceY]!,
              ]
            : null
          : flags & RideFlag.ExitPlaced
            ? [
                snapshot.rideInfo[offset + RideInfo.ExitX]!,
                snapshot.rideInfo[offset + RideInfo.ExitY]!,
              ]
            : null;
      if (
        ridePlacement.previousTile !== null &&
        currentTile !== null &&
        (currentTile[0] !== ridePlacement.previousTile[0] ||
          currentTile[1] !== ridePlacement.previousTile[1])
      ) {
        relocationSucceeded = true;
      }
    }
    if (
      ridePlacementCommandPending &&
      placementReply &&
      snapshot.feedback.seq !== ridePlacementFeedbackSeq
    ) {
      ridePlacementCommandPending = false;
      if (
        snapshot.feedback.domain === FeedbackDomain.Ride &&
        snapshot.feedback.subject === ridePlacement.rideId &&
        snapshot.feedback.code !== RideResult.Ok
      ) {
        ridePlacementFeedbackMessage = feedbackMessage(
          FeedbackDomain.Ride,
          snapshot.feedback.code,
          snapshot.feedback.detail,
        ).text;
        gameUi.setToolStatus(ridePlacementFeedbackMessage);
        return;
      }
      if (def && isShopCategory(def.category)) {
        const [fx, fy] = stallFrontTile(
          snapshot.rideInfo[offset + RideInfo.RideX],
          snapshot.rideInfo[offset + RideInfo.RideY],
          snapshot.rideInfo[offset + RideInfo.Dir],
        );
        gameUi.openRide(ridePlacement.rideId);
        ridePlacement = null;
        gameUi.setToolStatus(
          `${def.name} turned: it now serves from the footpath at ${fx}, ${fy}.`,
        );
        return;
      }
      if (
        ridePlacement.relocating &&
        snapshot.feedback.domain === FeedbackDomain.Ride &&
        snapshot.feedback.subject === ridePlacement.rideId &&
        snapshot.feedback.code === RideResult.Ok
      ) {
        relocationSucceeded = true;
      }
    }
    if (def && isShopCategory(def.category)) {
      if (!ridePlacementCommandPending)
        gameUi.setToolStatus(
          ridePlacementFeedbackMessage ?? `Click the side the ${def.name}'s window should face.`,
        );
      return;
    }
    if (ridePlacement.relocating) {
      if (relocationSucceeded) {
        const { rideId, part } = ridePlacement;
        cancelPlacement();
        gameUi.openRide(rideId);
        if (
          part === 'entrance' &&
          (flags & RideFlag.ExitPlaced) !== 0 &&
          !(flags & RideFlag.QueueConnected)
        ) {
          promptQueue(rideId);
        } else {
          rideSetupNotice = part === 'entrance' ? 'Entrance moved.' : 'Exit moved.';
          gameUi.setToolStatus(rideSetupNotice);
        }
      } else if (!ridePlacementCommandPending) {
        gameUi.setToolStatus(
          ridePlacementFeedbackMessage ??
            `Move ${ridePlacement.part}: click a highlighted tile next to the ride.`,
        );
      }
      return;
    }
    if (ridePlacement.part === 'entrance' && flags & RideFlag.EntrancePlaced) {
      ridePlacementCommandPending = false;
      ridePlacementFeedbackMessage = null;
      if (def?.id === RideType.Maze && flags & RideFlag.ExitPlaced) {
        const rideId = ridePlacement.rideId;
        ridePlacement = null;
        deps.editMaze(rideId);
      } else {
        ridePlacement = {
          rideId: ridePlacement.rideId,
          part: 'exit',
          relocating: false,
          previousTile: null,
        };
        gameUi.setToolStatus('Place exit next to the ride.');
      }
    } else if (ridePlacement.part === 'exit' && flags & RideFlag.ExitPlaced) {
      const rideId = ridePlacement.rideId;
      gameUi.openRide(rideId);
      ridePlacement = null;
      ridePlacementFeedbackMessage = null;
      ridePlacementCommandPending = false;
      if (def?.id === RideType.Maze && flags & RideFlag.QueueConnected) {
        deps.editMaze(rideId);
      } else if (flags & RideFlag.QueueConnected) {
        rideSetupNotice = 'Ride setup complete. Test the ride before opening it.';
        gameUi.setToolStatus(rideSetupNotice);
      } else {
        promptQueue(rideId);
      }
    } else if (!ridePlacementCommandPending) {
      gameUi.setToolStatus(
        ridePlacementFeedbackMessage ?? `Place ${ridePlacement.part} next to the ride.`,
      );
    }
  }

  function previewDesign(design: TrackDesign, x: number, y: number): DesignHover | null {
    const { map, latest: snapshot } = sim;
    if (!map || !snapshot) return null;
    const level = (map.heights[y * map.width + x] ?? 0) + designRaise;
    const previous = designHover;
    const anchor = previous?.plan.anchor;
    const cost = designCost(design);
    const canAfford = snapshot.park.cash >= cost;
    const siteKey = designSiteSignature(snapshot, canAfford);
    const samePlan =
      previous?.design === design &&
      anchor?.x === x &&
      anchor.y === y &&
      anchor.level === level &&
      anchor.dir === placementDir;
    if (
      samePlan &&
      previous.map === map &&
      (previous.snapshot === snapshot || previous.siteKey === siteKey) &&
      previous.rotation === camera.rotation
    )
      return previous;

    const plan = samePlan
      ? previous.plan
      : planDesign(design, -1, { x, y, level, dir: placementDir });
    const problem = !canAfford
      ? `${design.name} costs ${formatMoney(cost)}; the park cannot afford it yet.`
      : samePlan && previous.map === map && previous.siteKey === siteKey
        ? previous.problem
        : designTrackSiteProblem(
            design.rideType,
            plan,
            map,
            snapshot.buildable,
            snapshot.occupancies,
            snapshot.scenario.restrictions.maxConstructionHeight,
          );
    if (problem !== previous?.problem || !samePlan)
      gameUi.setToolStatus(problem ?? designPlacementHint(design));
    const sprites =
      samePlan &&
      previous.map === map &&
      previous.rotation === camera.rotation &&
      Boolean(previous.problem) === Boolean(problem)
        ? previous.sprites
        : designGhostSprites(
            design.rideType,
            plan,
            map,
            camera.rotation,
            problem ? 'refused' : 'ok',
          );
    designHover = {
      design,
      plan,
      map,
      snapshot,
      siteKey,
      rotation: camera.rotation,
      problem,
      sprites,
    };
    return designHover;
  }

  /** Submits the layout the player confirmed, even if the pointer or camera has since moved. */
  function placeDesign(design: NonNullable<PendingRideCreation['design']>, rideId: number): void {
    pendingDesign = null;
    designHover = null;
    if (sim.sharedPark) return;
    sim.commandBatch(
      design.plan.commands.map((command) => ({ ...command, rideId })),
      design.name,
    );
    rideSetupNotice = `Laying ${design.name}. If a piece is blocked, finish the circuit in the construction window.`;
    gameUi.setToolStatus(rideSetupNotice);
  }

  function rideRow(
    snapshot: NonNullable<typeof sim.latest>,
    type?: number,
    rideId?: number,
    excludedRideIds: readonly number[] = [],
  ): number | null {
    for (let index = 0; index < snapshot.rides.count; index++) {
      const offset = index * RIDE_INFO_STRIDE;
      if (
        (type === undefined || snapshot.rideInfo[offset + RideInfo.Type] === type) &&
        (rideId === undefined || snapshot.rideInfo[offset + RideInfo.Id] === rideId) &&
        !excludedRideIds.includes(snapshot.rideInfo[offset + RideInfo.Id]!)
      )
        return index;
    }
    return null;
  }

  function drawRidePlacementPreview(width: number, height: number): void {
    const canvas = ridePlacementPreview;
    const ratio = capDevicePixelRatio(window.devicePixelRatio || 1);
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    let hasPreviewArt = drawQueuePrompt(context);
    const snapshot = sim.latest;
    const map = sim.map;
    const selectedDef = RIDE_CATALOG[coasterPanel.rideType];
    const placingStall = isShopCategory(selectedDef.category);
    const placingDesign = pendingDesign !== null && deps.selectedTool() === 'ride';
    const placingCustomTrack = selectedDef.usesTrack && !placingDesign;
    const rotateName = placingStall
      ? 'Rotate stall'
      : placingCustomTrack
        ? 'Rotate station'
        : 'Rotate ride';
    rotateButton.hidden =
      ridePlacement !== null ||
      deps.selectedTool() !== 'ride' ||
      placingDesign ||
      selectedDef.id === RideType.Maze ||
      (!placingStall && !placingCustomTrack && selectedDef.footprint.length <= 1);
    const rotateLabel = placingCustomTrack ? 'Rotate station (Z / R)' : `${rotateName} (R)`;
    if (rotateButton.getAttribute('aria-label') !== rotateLabel) {
      rotateButton.setAttribute('aria-label', rotateLabel);
      rotateButton.setAttribute('aria-keyshortcuts', placingCustomTrack ? 'Z R' : 'R');
      rotateButton.textContent = rotateLabel;
    }
    designHeightControl.hidden = !placingDesign;
    if (placingDesign) {
      const heightText =
        designRaise === 0
          ? 'Station on the ground'
          : `Station ${designRaise} level${designRaise === 1 ? '' : 's'} above ground`;
      if (designHeightLabel.textContent !== heightText) designHeightLabel.textContent = heightText;
      lowerDesign.disabled = designRaise === 0 || pendingRideCreation !== null;
      raiseDesign.disabled = designRaise === MAX_TRACK_LEVEL || pendingRideCreation !== null;
    }
    const trackStart =
      deps.selectedTool() === 'ride' && !ridePlacement && !placingDesign && trackStartGhostFresh
        ? trackStartGhost
        : null;
    trackStartGhostFresh = false;
    if (map && trackStart) {
      hasPreviewArt = true;
      const point = new Float64Array(2);
      const z = trackStart.level * Z_STEP;
      context.fillStyle = trackStart.valid ? 'rgba(90, 225, 130, 0.32)' : 'rgba(235, 80, 70, 0.42)';
      context.strokeStyle = 'rgba(255, 245, 200, 0.92)';
      context.lineWidth = 1.5;
      for (const [tx, ty] of trackStart.tiles) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        context.beginPath();
        for (const [dx, dy, first] of [
          [0, 0, true],
          [1, 0, false],
          [1, 1, false],
          [0, 1, false],
        ] as const) {
          project(
            (tx + dx) * TILE_UNITS,
            (ty + dy) * TILE_UNITS,
            z,
            map.width,
            map.height,
            camera.rotation as Rotation,
            point,
          );
          const px = width / 2 + (point[0]! - camera.x) * camera.zoom;
          const py = height / 2 + (point[1]! - camera.y) * camera.zoom;
          if (first) context.moveTo(px, py);
          else context.lineTo(px, py);
        }
        context.closePath();
        context.fill();
        context.stroke();
      }
      const lead = trackStart.tiles[trackStart.tiles.length - 1];
      if (lead) {
        drawDirectionArrow(
          context,
          lead[0],
          lead[1],
          trackStart.level,
          trackStart.dir,
          map,
          camera,
          { width, height },
          trackStart.valid,
        );
      }
    }
    let ghost =
      deps.selectedTool() === 'ride' && !ridePlacement && stallGhostFresh ? stallGhost : null;
    if (ghost && builtStallTile !== null) {
      if (builtStallTile === `${ghost.x},${ghost.y}`) ghost = null;
      else builtStallTile = null;
    }
    stallGhostFresh = false;
    if (deps.selectedTool() !== 'ride') {
      builtStallRideId = null;
      builtStallTile = null;
    }
    let stallFrontShown = false;
    if (snapshot && map && ghost) {
      drawStallFront(
        context,
        map,
        ghost.x,
        ghost.y,
        ghost.facing,
        ghost.floor,
        ghost.buildable ? ghost.problem : RideResult.Blocked,
      );
      stallFrontShown = true;
      announceStallGhost(ghost);
    } else if (snapshot && map && builtStallRideId !== null && deps.selectedTool() === 'ride') {
      const row = rideRow(snapshot, undefined, builtStallRideId);
      if (row !== null) {
        const offset = row * RIDE_INFO_STRIDE;
        drawStallFront(
          context,
          map,
          snapshot.rideInfo[offset + RideInfo.RideX],
          snapshot.rideInfo[offset + RideInfo.RideY],
          snapshot.rideInfo[offset + RideInfo.Dir],
          stallFloorLevel(
            map.heights[
              snapshot.rideInfo[offset + RideInfo.RideY] * map.width +
                snapshot.rideInfo[offset + RideInfo.RideX]
            ] ?? 0,
            map.slope[
              snapshot.rideInfo[offset + RideInfo.RideY] * map.width +
                snapshot.rideInfo[offset + RideInfo.RideX]
            ] ?? 0,
          ),
          snapshot.rideInfo[offset + RideInfo.StallFront],
        );
        stallFrontShown = true;
      }
    }
    canvas.classList.toggle('ride-stall-front-preview', stallFrontShown);
    if (stallFrontShown) hasPreviewArt = true;
    mazeSizeControl.hidden =
      coasterPanel.rideType !== RideType.Maze ||
      ridePlacement !== null ||
      deps.selectedTool() !== 'ride';
    const heightType = coasterPanel.rideType as RideType;
    const heightSpec = variableHeightSpec(heightType);
    towerHeightControl.hidden =
      !heightSpec || ridePlacement !== null || deps.selectedTool() !== 'ride';
    if (heightSpec) {
      const towerCost = variableHeightRideCost(
        heightType,
        RIDE_CATALOG[heightType].cost,
        placementTowerHeight,
      );
      towerHeightLabel.textContent = `${placementTowerHeight} levels (${heightSpec.minHeight}–${heightSpec.maxHeight}) · ${formatMoney(towerCost)}`;
      lowerTower.disabled = placementTowerHeight <= heightSpec.minHeight;
      raiseTower.disabled = placementTowerHeight >= heightSpec.maxHeight;
    }
    ridePlacementTargets.setAttribute('viewBox', `0 0 ${width} ${height}`);
    ridePlacementTargets.setAttribute('width', String(width));
    ridePlacementTargets.setAttribute('height', String(height));
    if (ridePlacement && deps.selectedTool() !== 'ride') {
      ridePlacement = null;
      ridePlacementCommandPending = false;
      ridePlacementFeedbackMessage = null;
    }
    const placement =
      ridePlacement ?? (deps.selectedTool() === 'track' ? coasterPanel.boardingPlacement() : null);
    if (!placement || !snapshot || !map) {
      if (ridePlacementTargetSignature) {
        ridePlacementTargets.replaceChildren();
        ridePlacementTargetSignature = '';
      }
      if (!hasPreviewArt) {
        if (previewDrawn) {
          // Force GPU-backed 2D canvases to flush the cleared surface when no draw calls follow.
          canvas.width = 0;
          canvas.width = Math.round(width * ratio);
          previewDrawn = false;
        }
        canvas.hidden = true;
      } else {
        canvas.hidden = false;
        previewDrawn = true;
      }
      return;
    }
    canvas.hidden = false;
    previewDrawn = true;
    const targetNodes: SVGPolygonElement[] = [];
    const allCandidates: { x: number; y: number; stationLevel?: number }[] = [];
    if (placement) {
      const row = rideRow(snapshot, undefined, placement.rideId);
      if (row !== null) {
        const offset = row * RIDE_INFO_STRIDE;
        const x = snapshot.rideInfo[offset + RideInfo.RideX];
        const y = snapshot.rideInfo[offset + RideInfo.RideY];
        const def =
          RIDE_CATALOG[snapshot.rideInfo[offset + RideInfo.Type] as keyof typeof RIDE_CATALOG];
        const boardingCells: Array<{ x: number; y: number; stationLevel?: number }> = [];
        if (def?.id === RideType.Maze) {
          const rideId = snapshot.rideInfo[offset + RideInfo.Id];
          const maze = snapshot.mazeLayouts?.find((m) => m.rideId === rideId);
          if (maze && maze.tiles.length >= 3) {
            for (let k = 0; k + 2 < maze.tiles.length; k += 3) {
              boardingCells.push({ x: maze.tiles[k]!, y: maze.tiles[k + 1]! });
            }
          }
        }
        if (def?.usesTrack) {
          const rideId = snapshot.rideInfo[offset + RideInfo.Id];
          for (let trackIndex = 0; trackIndex < snapshot.tracks.count; trackIndex++) {
            const trackOffset = trackIndex * 4;
            const packed = snapshot.tracks.data[trackOffset + 3];
            if (packed >>> 16 !== rideId) continue;
            const piece = PIECES_BY_ID[trackPieceType(packed)];
            if (!piece || !(piece.flags & PieceFlag.Station)) continue;
            const trackX = Math.floor(snapshot.tracks.data[trackOffset] / 256);
            const trackY = Math.floor(snapshot.tracks.data[trackOffset + 1] / 256);
            const stationLevel = Math.round(snapshot.tracks.data[trackOffset + 2] / Z_STEP);
            const direction = trackDirection(packed);
            for (const cell of piece.footprint) {
              const [rx, ry] = rotateTile(cell.i, cell.j, direction);
              boardingCells.push({ x: trackX + rx, y: trackY + ry, stationLevel });
            }
          }
        }
        if (boardingCells.length === 0)
          boardingCells.push(
            ...(def
              ? rideFootprintTiles(
                  def,
                  x,
                  y,
                  snapshot.rideInfo[offset + RideInfo.Dir],
                  snapshot.rideInfo[offset + RideInfo.MazeSize],
                ).map(([cellX, cellY]) => ({ x: cellX, y: cellY }))
              : [{ x, y }]),
          );
        const ownTiles = def?.usesTrack
          ? null
          : new Set(boardingCells.map(({ x: cellX, y: cellY }) => cellY * map.width + cellX));
        const seenCandidates = new Set<number>();
        for (const { x: cellX, y: cellY, stationLevel } of boardingCells) {
          for (const [dx, dy] of [
            [1, 0],
            [0, 1],
            [-1, 0],
            [0, -1],
          ]) {
            const cx = cellX + dx!;
            const cy = cellY + dy!;
            if (cx < 0 || cy < 0 || cx >= map.width || cy >= map.height) continue;
            const key = cy * map.width + cx;
            if (ownTiles?.has(key) || seenCandidates.has(key)) continue;
            seenCandidates.add(key);
            allCandidates.push({ x: cx, y: cy, stationLevel });
          }
        }
      }
    }
    const occupiedRideTiles = new Set<number>();
    for (let rideIndex = 0; rideIndex < snapshot.rides.count; rideIndex++) {
      const offset = rideIndex * RIDE_INFO_STRIDE;
      const def =
        RIDE_CATALOG[snapshot.rideInfo[offset + RideInfo.Type] as keyof typeof RIDE_CATALOG];
      if (!def || def.usesTrack) continue;
      const rideX = snapshot.rideInfo[offset + RideInfo.RideX];
      const rideY = snapshot.rideInfo[offset + RideInfo.RideY];
      if (def.id === RideType.Maze) {
        const maze = snapshot.mazeLayouts?.find(
          (m) => m.rideId === snapshot.rideInfo[offset + RideInfo.Id],
        );
        if (maze && maze.tiles.length >= 3) {
          for (let k = 0; k + 2 < maze.tiles.length; k += 3) {
            const tileX = maze.tiles[k]!;
            const tileY = maze.tiles[k + 1]!;
            if (tileX >= 0 && tileY >= 0 && tileX < map.width && tileY < map.height)
              occupiedRideTiles.add(tileY * map.width + tileX);
          }
          continue;
        }
      }
      for (const [tileX, tileY] of rideFootprintTiles(
        def,
        rideX,
        rideY,
        snapshot.rideInfo[offset + RideInfo.Dir],
        snapshot.rideInfo[offset + RideInfo.MazeSize],
      )) {
        if (tileX >= 0 && tileY >= 0 && tileX < map.width && tileY < map.height)
          occupiedRideTiles.add(tileY * map.width + tileX);
      }
    }
    const point = new Float64Array(2);
    for (const candidate of allCandidates) {
      if (
        candidate.x < 0 ||
        candidate.y < 0 ||
        candidate.x >= map.width ||
        candidate.y >= map.height
      )
        continue;
      const index = candidate.y * map.width + candidate.x;
      const row = placement ? rideRow(snapshot, undefined, placement.rideId) : null;
      const infoOffset = row === null ? -1 : row * RIDE_INFO_STRIDE;
      const placementDef = placement
        ? RIDE_CATALOG[snapshot.rideInfo[infoOffset + RideInfo.Type] as keyof typeof RIDE_CATALOG]
        : undefined;
      const ground = map.heights[index] ?? 0;
      const sloped = (map.slope[index] ?? 0) !== 0;
      const groundTop = ground + (sloped ? 1 : 0);
      const water = map.waterLevel?.[index] ?? 0;
      const wet = water > ground;
      const allowsPierBoarding =
        candidate.stationLevel !== undefined &&
        placementDef !== undefined &&
        placementDef.usesTrack &&
        (placementDef.trackRules?.course === 'hire' || placementDef.allowsWater);
      const boardingLevel =
        allowsPierBoarding && (wet || sloped)
          ? Math.max(candidate.stationLevel!, groundTop, water)
          : ground;
      let occupiedByTrack = false;
      for (
        let trackIndex = 0;
        trackIndex < snapshot.tracks.count && !occupiedByTrack;
        trackIndex++
      ) {
        const offset = trackIndex * 4;
        const packed = snapshot.tracks.data[offset + 3];
        const piece = PIECES_BY_ID[trackPieceType(packed)];
        if (!piece) continue;
        const trackX = Math.floor(snapshot.tracks.data[offset] / 256);
        const trackY = Math.floor(snapshot.tracks.data[offset + 1] / 256);
        const trackZ = snapshot.tracks.data[offset + 2];
        const direction = trackDirection(packed);
        occupiedByTrack = piece.footprint.some((cell) => {
          const [rx, ry] = rotateTile(cell.i, cell.j, direction);
          return (
            trackX + rx === candidate.x &&
            trackY + ry === candidate.y &&
            trackZ + cell.zMin <= (boardingLevel + 2) * Z_STEP
          );
        });
      }
      const flags = row === null ? 0 : snapshot.rideInfo[infoOffset + RideInfo.Flags];
      const occupiedBoardingTile =
        ((flags & RideFlag.EntrancePlaced) !== 0 &&
          snapshot.rideInfo[infoOffset + RideInfo.EntranceX] === candidate.x &&
          snapshot.rideInfo[infoOffset + RideInfo.EntranceY] === candidate.y) ||
        ((flags & RideFlag.ExitPlaced) !== 0 &&
          snapshot.rideInfo[infoOffset + RideInfo.ExitX] === candidate.x &&
          snapshot.rideInfo[infoOffset + RideInfo.ExitY] === candidate.y);
      const existingPath =
        map.surface[index] === Surface.Path || map.surface[index] === Surface.Queue;
      const level = snapshot.buildable[index] !== 0;
      const dryAndLevel =
        map.surface[index] !== Surface.Water &&
        map.slope[index] === 0 &&
        (map.waterLevel?.[index] ?? 0) <= map.heights[index];
      const cutsPath =
        placement?.part === 'entrance' &&
        map.surface[index] === Surface.Path &&
        [
          [1, 0],
          [0, 1],
          [-1, 0],
          [0, -1],
        ].filter(([dx, dy]) => {
          const nx = candidate.x + dx!;
          const ny = candidate.y + dy!;
          if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return false;
          const side = map.surface[ny * map.width + nx];
          return side === Surface.Path || side === Surface.Queue;
        }).length >= 2;
      const turningStall = placementDef !== undefined && isShopCategory(placementDef.category);
      const stallProblem = turningStall
        ? stallTurnProblem(snapshot, map, infoOffset, candidate.x, candidate.y)
        : RideResult.Ok;
      const invalidReason = turningStall
        ? stallProblem === RideResult.Ok
          ? null
          : feedbackMessage(FeedbackDomain.Ride, stallProblem).text
        : !level
          ? 'You need to own the land or its construction rights.'
          : occupiedBoardingTile
            ? 'An entrance or exit is already placed here.'
            : cutsPath
              ? 'An entrance here would cut the footpath in two.'
              : occupiedByTrack
                ? 'Track occupies this tile.'
                : occupiedRideTiles.has(index)
                  ? 'Another ride occupies this tile.'
                  : !existingPath && !dryAndLevel && !allowsPierBoarding
                    ? map.surface[index] === Surface.Water
                      ? 'This tile is under open water.'
                      : 'The ground must be level and dry.'
                    : null;
      const valid = invalidReason === null;
      context.fillStyle = valid ? 'rgba(70, 225, 115, .48)' : 'rgba(230, 70, 65, .46)';
      context.strokeStyle = 'rgba(255,255,220,.9)';
      context.lineWidth = 1.5;
      context.beginPath();
      const points: string[] = [];
      for (const [dx, dy, first] of [
        [0, 0, true],
        [1, 0, false],
        [1, 1, false],
        [0, 1, false],
      ] as const) {
        project(
          (candidate.x + dx) * TILE_UNITS,
          (candidate.y + dy) * TILE_UNITS,
          boardingLevel * Z_STEP,
          map.width,
          map.height,
          camera.rotation as Rotation,
          point,
        );
        const px = width / 2 + (point[0] - camera.x) * camera.zoom;
        const py = height / 2 + (point[1] - camera.y) * camera.zoom;
        points.push(`${px},${py}`);
        if (first) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.stroke();
      hasPreviewArt = true;
      if (placement) {
        const target = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        target.classList.add('ride-placement-target');
        target.setAttribute('points', points.join(' '));
        target.setAttribute('role', 'button');
        target.setAttribute('tabindex', '0');
        const candidateLabel = `tile ${candidate.x}, ${candidate.y}`;
        target.setAttribute(
          'aria-label',
          turningStall
            ? valid
              ? `Turn the window to face ${candidateLabel}`
              : `Window cannot face ${candidateLabel}: ${invalidReason}`
            : valid
              ? placement.relocating
                ? `Move ${placement.part} to ${candidateLabel}`
                : `Place ${placement.part} at ${candidateLabel}`
              : `${placement.part[0]!.toUpperCase()}${placement.part.slice(1)} unavailable at ${candidateLabel}: ${invalidReason}`,
        );
        const place = () => {
          if (!valid) {
            ridePlacementFeedbackMessage = invalidReason;
            gameUi.setToolStatus(invalidReason);
            return;
          }
          if (deps.selectedTool() === 'track') {
            gameUi.setToolStatus(coasterPanel.handleTileClick(candidate.x, candidate.y));
          } else if (ridePlacement && !ridePlacementCommandPending) {
            sim.command({
              type: ridePlacement.part === 'entrance' ? 'placeRideEntrance' : 'placeRideExit',
              rideId: ridePlacement.rideId,
              x: candidate.x,
              y: candidate.y,
            });
            ridePlacementCommandPending = true;
            ridePlacementFeedbackSeq = snapshot.feedback.seq;
            ridePlacementFeedbackMessage = null;
            gameUi.setToolStatus(
              ridePlacement.relocating
                ? `Moving ${ridePlacement.part} to ${candidate.x}, ${candidate.y}…`
                : `Placing ${ridePlacement.part} at ${candidate.x}, ${candidate.y}…`,
            );
          }
        };
        target.addEventListener('click', place);
        target.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            place();
          }
        });
        targetNodes.push(target);
      }
    }
    const signature = targetNodes
      .map((target) => `${target.getAttribute('aria-label')}:${target.getAttribute('points')}`)
      .join('|');
    if (signature !== ridePlacementTargetSignature) {
      ridePlacementTargets.replaceChildren(...targetNodes);
      ridePlacementTargetSignature = signature;
    }
    canvas.hidden = !hasPreviewArt;
  }

  /** Why the stall at `offset` could not serve if turned toward the adjacent tile (`x`, `y`). */
  function stallTurnProblem(
    snapshot: NonNullable<typeof sim.latest>,
    map: NonNullable<typeof sim.map>,
    offset: number,
    x: number,
    y: number,
  ): RideResult {
    const rideX = snapshot.rideInfo[offset + RideInfo.RideX];
    const rideY = snapshot.rideInfo[offset + RideInfo.RideY];
    let dir = -1;
    for (let d = 0; d < 4; d++) if (rideX + DIR_DX[d]! === x && rideY + DIR_DY[d]! === y) dir = d;
    if (dir < 0) return RideResult.NotAdjacentToStation;
    const tile = rideY * map.width + rideX;
    return stallFrontProblemInMap(
      map,
      rideX,
      rideY,
      dir,
      stallFloorLevel(map.heights[tile] ?? 0, map.slope[tile] ?? 0),
      (index) => snapshot.buildable[index] === 1,
    );
  }

  /**
   * Outlines the tile in front of a stall's window and draws an arrow from the stall out through
   * its window edge: green when the window meets a usable footpath, red when it does not.
   */
  function drawStallFront(
    context: CanvasRenderingContext2D,
    map: NonNullable<typeof sim.map>,
    x: number,
    y: number,
    dir: number,
    floor: number,
    problem: number,
  ): void {
    const ok = problem === RideResult.Ok;
    const [fx, fy] = stallFrontTile(x, y, dir);
    const point = new Float64Array(2);
    const rotation = camera.rotation as Rotation;
    const screen = (wx: number, wy: number, level: number): [number, number] => {
      project(
        wx * TILE_UNITS,
        wy * TILE_UNITS,
        level * Z_STEP,
        map.width,
        map.height,
        rotation,
        point,
      );
      return [
        context.canvas.clientWidth / 2 + (point[0] - camera.x) * camera.zoom,
        context.canvas.clientHeight / 2 + (point[1] - camera.y) * camera.zoom,
      ];
    };
    const inside = fx >= 0 && fy >= 0 && fx < map.width && fy < map.height;
    if (inside) {
      const level = floor;
      context.beginPath();
      for (const [dx, dy, first] of [
        [0, 0, true],
        [1, 0, false],
        [1, 1, false],
        [0, 1, false],
      ] as const) {
        const [px, py] = screen(fx + dx, fy + dy, level);
        if (first) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fillStyle = ok ? 'rgba(70, 225, 115, .42)' : 'rgba(230, 70, 65, .42)';
      context.strokeStyle = ok ? 'rgba(200, 255, 210, .95)' : 'rgba(255, 210, 200, .95)';
      context.lineWidth = 2;
      context.fill();
      context.stroke();
    }
    const ex = x + 0.5 + DIR_DX[dir]! * 0.5;
    const ey = y + 0.5 + DIR_DY[dir]! * 0.5;
    const sx = DIR_DY[dir]! * 0.42;
    const sy = -DIR_DX[dir]! * 0.42;
    const [e0x, e0y] = screen(ex - sx, ey - sy, floor);
    const [e1x, e1y] = screen(ex + sx, ey + sy, floor);
    const [mx, my] = screen(ex, ey, floor);
    const [tx, ty] = screen(x + 0.5 + DIR_DX[dir]! * 1.05, y + 0.5 + DIR_DY[dir]! * 1.05, floor);
    const colour = ok ? 'rgb(120, 255, 150)' : 'rgb(255, 110, 95)';
    const angle = Math.atan2(ty - my, tx - mx);
    const head = 10;
    const stroke = (lineWidth: number, style: string) => {
      context.strokeStyle = style;
      context.lineWidth = lineWidth;
      context.beginPath();
      context.moveTo(e0x, e0y);
      context.lineTo(e1x, e1y);
      context.moveTo(mx, my);
      context.lineTo(tx - Math.cos(angle) * head * 0.6, ty - Math.sin(angle) * head * 0.6);
      context.stroke();
    };
    context.lineCap = 'round';
    stroke(8, 'rgba(20, 20, 20, .85)');
    stroke(4, colour);
    context.beginPath();
    context.moveTo(tx + Math.cos(angle) * 2, ty + Math.sin(angle) * 2);
    context.lineTo(tx - Math.cos(angle - 0.55) * head, ty - Math.sin(angle - 0.55) * head);
    context.lineTo(tx - Math.cos(angle + 0.55) * head, ty - Math.sin(angle + 0.55) * head);
    context.closePath();
    context.fillStyle = colour;
    context.strokeStyle = 'rgba(20, 20, 20, .85)';
    context.lineWidth = 2;
    context.stroke();
    context.fill();
    context.lineCap = 'butt';
  }

  /** Describes the hovered stall preview in the tool status when it changes. */
  function announceStallGhost(ghost: StallGhost): void {
    const signature = `${ghost.x},${ghost.y},${ghost.facing},${ghost.problem},${ghost.buildable},${camera.rotation}`;
    if (signature === stallGhostSignature) return;
    stallGhostSignature = signature;
    const def = RIDE_CATALOG[coasterPanel.rideType];
    const [fx, fy] = stallFrontTile(ghost.x, ghost.y, ghost.facing);
    const facing = `${def.name} at ${ghost.x}, ${ghost.y}: window faces ${screenDirectionName(ghost.facing)}`;
    gameUi.setToolStatus(
      !ghost.buildable
        ? `${def.name} cannot be built at ${ghost.x}, ${ghost.y}: ${
            (sim.latest?.park.cash ?? 0) < def.cost
              ? 'not enough cash'
              : 'it needs clear, dry land you own'
          }.`
        : ghost.problem === RideResult.Ok
          ? `${facing} onto the footpath at ${fx}, ${fy}. R rotates.`
          : `${facing}. ${feedbackMessage(FeedbackDomain.Ride, ghost.problem).text}`,
    );
  }
  return {
    chooseRideType,
    chooseDesign,
    selectedDesign: () => pendingDesign,
    attachDesignControls,
    rotatePlacement,
    rotateTrackPlacement,
    rotateDesign: () => pendingDesign !== null && rotatePlacement(),
    adjustDesignHeight,
    keepPlacementHover: (target: EventTarget | null) =>
      pendingDesign !== null && isDesignControl(target),
    placeRidePart,
    cancelPlacement,
    promptQueue,
    rideTileClick,
    clearNotice: () => (rideSetupNotice = null),
    notice: () => rideSetupNotice,
    hasPlacement: () => ridePlacement !== null,
    advance: advanceRideSetup,
    drawPreview: drawRidePlacementPreview,
    createRideGhosts(x: number, y: number): readonly SpriteGhost[] {
      if (pendingDesign) {
        trackStartGhost = null;
        trackStartGhostFresh = false;
        if (pendingRideCreation) return [];
        return previewDesign(pendingDesign, x, y)?.sprites ?? [];
      }
      const map = sim.map;
      const snapshot = sim.latest;
      if (!map || !snapshot) throw new Error('Ride placement requires a current map snapshot.');
      const def = RIDE_CATALOG[coasterPanel.rideType];
      if (def?.usesTrack) {
        stallGhost = null;
        stallGhostFresh = false;
        trackStartGhost = starterStationPlan(
          coasterPanel.rideType,
          x,
          y,
          placementDir,
          map,
          snapshot,
        );
        trackStartGhostFresh = true;
        return rideGhostSprites(
          {
            type: coasterPanel.rideType,
            x,
            y,
            facing: trackStartGhost.dir,
            dir: trackStartGhost.dir,
            baseLevel: trackStartGhost.level,
            valid: trackStartGhost.valid,
            towerHeight: placementTowerHeight,
            starterCount: trackStartGhost.tiles.length,
          },
          map,
          camera.rotation,
        );
      }
      trackStartGhost = null;
      trackStartGhostFresh = false;
      stallGhost = stallPlacement(x, y);
      stallGhostFresh = true;
      return rideGhostSprites(
        {
          type: coasterPanel.rideType,
          x,
          y,
          facing: stallGhost?.facing ?? placementDir,
          dir: placementDir,
          baseLevel: ridePlacementLevel(
            coasterPanel.rideType,
            x,
            y,
            placementDir,
            map,
            placementMazeSize,
          ),
          valid: ridePlacementValid(
            coasterPanel.rideType,
            x,
            y,
            placementDir,
            map,
            snapshot,
            placementTowerHeight,
            placementMazeSize,
          ),
          towerHeight: placementTowerHeight,
          mazeSize: placementMazeSize,
        },
        map,
        camera.rotation,
      );
    },
  };
}
