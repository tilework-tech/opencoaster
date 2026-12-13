import { track } from '../../browser-events';
import { MultiplayerRoom } from '../../multiplayer/room';
import { readJoinCodeFromUrl } from '../../multiplayer/signaling';
import { MultiplayerModal } from '../../ui/multiplayer-modal';
import { undergroundTile } from '../../sim/track/clearance';
import { SimClient } from '../../worker/sim-client';
import { SNAPSHOT_STRIDE } from '../../worker/snapshot';
import { showsLandOverlay } from '../tools/land-overlay';
import { createRenderer } from '../../render/create-renderer';
import { spritePages } from '../../render/sprite-pages';
import { ParkReveal, revealArtPending } from './park-reveal';
import { WeatherOverlay } from '../../render/weather-overlay';
import type { Camera } from '../../render/renderer';
import {
  captureGiantParkScreenshot,
  type GiantScreenshotOptions,
} from '../../render/giant-screenshot';
import {
  cloneViewVisibility,
  defaultViewVisibility,
  viewVisibilitySignature,
  type ViewVisibility,
} from '../../render/view-visibility';
import { Hud } from '../../ui/hud';
import { GameUI } from '../../ui/game-ui';
import { ParkIncidents } from '../../ui/park-incidents';
import type { GuestSelection, ToolMode } from '../../ui/game-ui';
import { WindowManager } from '../../ui/window-manager';
import { COMPACT_QUERY } from '../../ui/window-layout';
import { DEFAULT_ZOOM, stepZoom } from '../../ui/zoom';
import '../../ui/ui.css';
import { TitleScreen } from '../../ui/title-screen';
import { openCustomScenarioStore } from '../../editor/custom-scenarios-store';
import { IsometricScenarioEditor } from '../../editor/isometric-editor';
import { SaveMenu } from '../../ui/save-menu';
import { ScenarioDialog } from '../../ui/scenario-dialog';
import { loadSettings } from '../../ui/settings';
import type { GameSpeed } from '../../ui/settings';
import { DEFAULT_MAP_SIZE, TRACK_STEPS_PER_LEVEL } from '../../sim/core/constants';
import { TimeOfDayFreeze } from '../../sim/core/cheats';
import { SceneryItem } from '../../sim/map/scenery';
import { CoasterPanel } from '../../ui/coaster-panel';
import { CoasterPovOverlay } from '../../ui/coaster-pov-overlay';
import { project } from '../../render/projection';
import { TrackPreviewOverlay } from '../../ui/track-preview';
import { SelectionReveal } from '../tools/selection-reveal';
import { TrackSelectionOutline } from '../tools/track-selection-outline';
import { displayOptionEnabled, resolveCameraLighting } from '../../ui/display-options';
import { TerrainAidOverlay } from '../terrain-aids';
import type { ConstructionTarget, SceneryGuideTarget } from '../terrain-aids';
import { HeightReadoutTip, heightReadoutText } from '../tools/height-readout';
import type { SpriteGhost } from '../../render/renderer';
import { WallRunPreview } from '../tools/wall-preview';
import type { SceneryBrushSize } from '../../sim/map/scenery-brush';
import { SceneryBrushGhosts } from '../tools/scenery-brush';
import { ScenerySpotPreview } from '../tools/scenery-preview';
import {
  sceneryFootprintBase,
  elevatedSceneryBase,
  resolveSceneryRotation,
  scenerySupportBase,
} from '../tools/scenery-placement';
import { SceneryProState, sampleElementHeightAt } from '../tools/scenery-pro';
import { SCENERY_COLOURS } from '../../sim/map/scenery-colours';
import { pathAdditionPreviewGhosts, zooAmenityHoverLabel } from '../tools/path-addition-preview';
import { zooView } from '../../ui/zoo-data';
import { flowerbedPreviewGhost } from '../tools/flowerbed-preview';
import type { PlacementHover } from '../input';
import { SCENARIOS } from '../../sim/scenario/catalog';
import { ScenarioStatus } from '../../sim/scenario/scenario';
import { createSaveLoadController, openSlotStore, readScenarioProgress } from '../save-load';
import { registerPwa } from '../../pwa/register';
import { capDevicePixelRatio, rotateCameraAtCenter } from '../../input/camera-controls';
import { centreOnPosition, centreOnTile, connectCameraInput } from '../input';
import { AudioEngine } from '../../audio/audio';
import { createToolController } from '../tools';
import type { MazeToolMode } from '../tools/maze/controller';
import { BuildHoverFeedback, buildHoverGhost } from '../tools/build-hover-feedback';
import { PathFeedback } from '../tools/path-feedback';
import { PathTool } from '../tools/path/controller';
import { LandController } from '../tools/land-controller';
import { BiomeBrushPreview } from '../tools/biome-brush-preview';
import { AreaController } from '../tools/area-controller';
import { AreaBlueprintController } from '../tools/area-blueprint-controller';
import { TrackHeatmapController } from '../tools/track-heatmap-controller';
import { createPathState } from '../tools/path/state';
import { collectLiveViewports } from './viewport-views';
import { ViewportRefreshScheduler } from './viewport-refresh';
import { createRideSetup } from '../ride-setup';
import { AdaptiveResolution } from '../../render/adaptive-resolution';
import { scenarioOpeningPosition } from './opening-camera';
import { nearestWallEdge } from '../../input/wall-edge';
import { isWallScenery } from '../../sim/map/scenery';
import { updateZooHeatmap } from './zoo-heatmap';

export async function bootstrap(): Promise<void> {
  const root = document.getElementById('app') as HTMLElement;
  const selection = createRenderer(document.getElementById('game') as HTMLCanvasElement);
  const canvas = selection.canvas;
  const renderer = selection.renderer;
  track('opencoaster_renderer_selected', { renderer: renderer.backend });
  registerPwa();

  const parkReveal = new ParkReveal(canvas);
  if (import.meta.env.DEV) {
    const debug = window as unknown as Record<string, unknown>;
    debug.__spritePages = spritePages;
    debug.__renderer = renderer;
  }
  const sim = new SimClient();
  if (import.meta.env.DEV) (window as unknown as { __sim?: SimClient }).__sim = sim;
  sim.onMap = (map, newGame) => {
    if (newGame) {
      parkReveal.hold(performance.now());
      spritePages.resetWorldPages();
      heatmapHolder.controller?.clear();
    }
    renderer.setMap(map);
    if (import.meta.env.DEV) (window as unknown as { __map?: typeof map }).__map = map;
    if (!newGame) return;
    [camera.x, camera.y] = scenarioOpeningPosition(map, camera.rotation);
  };

  const { store: slots, note: storeNote } = await openSlotStore();
  const customScenarios = await openCustomScenarioStore();

  const settings = loadSettings();
  const audio = new AudioEngine(settings);
  function unlockAudio(event: Event): void {
    if (!event.isTrusted) return;
    void audio.unlock().catch(() => undefined);
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse') unlockAudio(event);
    },
    true,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerType !== 'mouse') unlockAudio(event);
    },
    true,
  );
  document.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    const target = event.target;
    if (
      !(target instanceof Element) ||
      !target.closest('button, [role="button"], input, select, a')
    )
      return;
    unlockAudio(event);
    audio.playUi('click');
  });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') unlockAudio(event);
    },
    true,
  );
  let speed: GameSpeed = settings.speed;
  let userPaused = settings.paused;
  let hiddenPaused = document.visibilityState === 'hidden';
  audio.setVisible(!hiddenPaused);
  let remotePaused = false;
  let lastSentPause: boolean | null = null;
  let requestedSnapshotMs = 0;
  sim.setSpeed(speed);

  const camera: Camera = { x: 0, y: (DEFAULT_MAP_SIZE * 32) / 2, zoom: DEFAULT_ZOOM, rotation: 0 };
  if (import.meta.env.DEV) (window as unknown as { __camera: Camera }).__camera = camera;
  const hud = new Hud(root);
  const weather = new WeatherOverlay(root);
  let selectedTool: ToolMode = 'select';
  let mazeRideId: number | null = null;
  let mazeMode: MazeToolMode = 'build';
  let selectedGuest: GuestSelection | null = null;
  let placementHover: PlacementHover | null = null;
  let buildHoverTile: [number, number] | null = null;
  let buildHoverClient = { x: 0, y: 0 };
  let sceneryRotation = 0;
  let sceneryWallEdge: number | null = null;
  let patrolStaffId: number | null = null;
  let patrolPreviewRemove = false;
  let alternate = false;
  const pathState = createPathState();
  let sceneryItem = SceneryItem.OakTree;
  const brushSizes: Record<'scenery' | 'flowerbed', SceneryBrushSize> = {
    scenery: 1,
    flowerbed: 1,
  };
  let sceneryHeight = 0;
  let sceneryText = '';
  let sceneryPrimaryColor = 0;
  let scenerySecondaryColor = 0;
  const sceneryPro = new SceneryProState();
  let lastHeightLockStamp = '';
  let inspectedTile: readonly [number, number] | null = null;
  const landHolder: { controller?: LandController } = {};
  const areaHolder: { clear?: AreaController; water?: AreaController } = {};
  const blueprintHolder: { controller?: AreaBlueprintController } = {};
  const heatmapHolder: { controller?: TrackHeatmapController } = {};
  const windows = new WindowManager(root);
  const selectionReveal = new SelectionReveal();
  const trackHeatmapBridge = {
    state: () =>
      heatmapHolder.controller?.state() ?? {
        rideId: null,
        mode: 'off' as const,
        speedUnit: 'kmh' as const,
        telemetry: null,
      },
    setMode: (rideId: number, mode: 'off' | 'speed' | 'verticalG' | 'lateralG') =>
      heatmapHolder.controller?.setMode(rideId, mode),
    clear: (onlyRideId?: number) => heatmapHolder.controller?.clear(onlyRideId),
    toggleSpeedUnit: () => heatmapHolder.controller?.toggleSpeedUnit(),
    subscribe: (listener: Parameters<TrackHeatmapController['subscribe']>[0]) =>
      heatmapHolder.controller?.subscribe(listener) ?? (() => undefined),
  };
  const areaBlueprintBridge = {
    state: () =>
      blueprintHolder.controller?.state() ?? {
        mode: 'select' as const,
        activeBlueprint: null,
        verticalOffset: 0,
        preview: null,
        dragging: false,
        selectionSize: null,
      },
    setMode: (mode: 'select' | 'stamp') => blueprintHolder.controller?.setMode(mode),
    loadBlueprint: (
      blueprint: Parameters<AreaBlueprintController['loadBlueprint']>[0],
      enterStamp?: boolean,
    ) => blueprintHolder.controller?.loadBlueprint(blueprint, enterStamp),
    setActiveBlueprintName: (name: string) =>
      blueprintHolder.controller?.setActiveBlueprintName(name),
    rotateClockwise: () => blueprintHolder.controller?.rotateClockwise() ?? false,
    adjustVerticalOffset: (delta: number) =>
      blueprintHolder.controller?.adjustVerticalOffset(delta) ?? false,
    resetVerticalOffset: () => blueprintHolder.controller?.resetVerticalOffset(),
    subscribe: (listener: Parameters<AreaBlueprintController['subscribe']>[0]) =>
      blueprintHolder.controller?.subscribe(listener) ?? (() => undefined),
  };
  const coasterPanel = new CoasterPanel(windows, {
    command: (command) => sim.command(command),
    previewCircuit: (rideId) => sim.previewCircuit(rideId),
    sharedPark: () => sim.sharedPark,
    selectTool: (tool) => gameUi.selectTool(tool),
    snapshot: () => sim.latest,
    map: () => sim.map,
    status: (text) => gameUi.setToolStatus(text),
    reveal: (pieceId) => selectionReveal.request(pieceId),
    trackHeatmap: trackHeatmapBridge,
    onClosed: (rideId) => {
      if (!windows.get(`ride-${rideId}`)) heatmapHolder.controller?.clear(rideId);
    },
  });
  const trackPreview = new TrackPreviewOverlay(root);
  const trackSelectionOutline = new TrackSelectionOutline(root);
  const terrainAids = new TerrainAidOverlay(root);
  const heightReadout = new HeightReadoutTip(root);
  const scenerySpot = new ScenerySpotPreview(root, sim);
  const sceneryBrushGhosts = new SceneryBrushGhosts(sim);
  const wallRun = new WallRunPreview(sim);
  const pathFeedback = new PathFeedback(root);
  const pathTool = new PathTool({
    sim,
    state: pathState,
    camera,
    renderer,
    canvas,
    overlay: root,
    setStatus: (text) => gameUi.setToolStatus(text),
  });
  const buildHoverFeedback = new BuildHoverFeedback(root);
  const ridePlacementPreview = document.createElement('canvas');
  ridePlacementPreview.className = 'ride-placement-preview';
  ridePlacementPreview.setAttribute('aria-hidden', 'true');
  root.append(ridePlacementPreview);
  const ridePlacementTargets = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ridePlacementTargets.classList.add('ride-placement-targets');
  ridePlacementTargets.setAttribute('aria-label', 'Valid ride placement tiles');
  root.append(ridePlacementTargets);
  const rideSetupState: { current: ReturnType<typeof createRideSetup> } = {
    current: undefined!,
  };
  const coasterPov = new CoasterPovOverlay(root, {
    snapshot: () => sim.latest,
    map: () => sim.map,
    playUi: (cue) => audio.playUi(cue),
    playSplash: (intensity) => {
      audio.playWaterSplash(intensity);
    },
  });
  const povAudioProjected = new Float64Array(2);
  let viewVisibility: ViewVisibility = defaultViewVisibility();
  let giantScreenshotPromise: Promise<void> | null = null;

  async function runGiantScreenshot(
    options: GiantScreenshotOptions & { includeDataUrl?: boolean } = {},
  ): Promise<{
    width: number;
    height: number;
    byteLength: number;
    filename: string;
    tileCount: number;
    zoom: number;
    backend: string;
    dataUrl?: string;
  } | null> {
    if (giantScreenshotPromise) return null;
    const map = sim.map;
    if (!map) return null;
    let out: {
      width: number;
      height: number;
      byteLength: number;
      filename: string;
      tileCount: number;
      zoom: number;
      backend: string;
      dataUrl?: string;
    } | null = null;
    const job = (async () => {
      try {
        const lighting = resolveCameraLighting(
          sim.latest?.cheats?.timeOfDayFreeze ?? TimeOfDayFreeze.None,
        );
        const result = await captureGiantParkScreenshot(
          renderer,
          map,
          sim.latest,
          {
            ...camera,
            showGridlines: localStorage.getItem('opencoaster-option-gridlines') === 'true',
            dayNight: lighting.dayNight,
            frozenHour: lighting.frozenHour,
            lampLights: displayOptionEnabled('lamp-lighting'),
            viewVisibility,
          },
          {
            parkName: saveLoad.current()?.scenarioName ?? undefined,
            ...options,
            onProgress(progress) {
              gameUi.setGiantScreenshotProgress(progress);
              options.onProgress?.(progress);
            },
          },
        );
        let dataUrl: string | undefined;
        if (options.includeDataUrl) {
          dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ''));
            reader.onerror = () => reject(reader.error ?? new Error('Failed reading PNG blob'));
            reader.readAsDataURL(result.blob);
          });
        }
        out = {
          width: result.width,
          height: result.height,
          byteLength: result.blob.size,
          filename: result.filename,
          tileCount: result.tileCount,
          zoom: result.zoom,
          backend: result.backend,
          ...(dataUrl ? { dataUrl } : {}),
        };
        gameUi.setGiantScreenshotProgress(
          null,
          `Giant screenshot saved (${result.width}×${result.height})`,
        );
      } catch (err) {
        console.error('Giant park screenshot failed:', err);
        gameUi.setGiantScreenshotProgress(null, 'Giant screenshot failed.');
      } finally {
        giantScreenshotPromise = null;
      }
    })();
    giantScreenshotPromise = job;
    await job;
    return out;
  }

  (
    window as unknown as {
      __captureGiantScreenshot?: typeof runGiantScreenshot;
    }
  ).__captureGiantScreenshot = runGiantScreenshot;

  const gameUi = new GameUI(root, windows, {
    setPaused(value) {
      userPaused = value;
      persistSettings();
      syncPause();
    },
    setSpeed(next) {
      if (sim.isRemote) return;
      speed = next as GameSpeed;
      sim.setSpeed(next);
      persistSettings();
    },
    rotate(direction) {
      rotateCameraAtCenter(camera, sim.map, direction, viewport, sim.latest ?? undefined);
    },
    rotateConstruction() {
      return rideSetupState.current.rotateDesign();
    },
    adjustConstructionHeight(direction) {
      if (
        selectedTool === 'blueprint' &&
        blueprintHolder.controller?.adjustVerticalOffset(direction)
      )
        return true;
      return rideSetupState.current.adjustDesignHeight(direction);
    },
    zoom(direction) {
      camera.zoom = stepZoom(camera.zoom, direction);
    },
    command(command) {
      sim.command(command);
    },
    setAlternate(on) {
      alternate = on;
    },
    setLand(settings) {
      landHolder.controller?.configure(settings);
    },
    setClearScenery(settings) {
      areaHolder.clear?.configure(settings);
    },
    setWater(settings) {
      areaHolder.water?.configure(settings);
    },
    footpath: pathTool,
    sceneryBrushSize: (tool) => brushSizes[tool],
    setSceneryBrushSize(tool, size) {
      brushSizes[tool] = size;
    },
    setSceneryHeight(levels) {
      sceneryHeight = levels;
    },
    setSceneryText(text) {
      sceneryText = text;
    },
    sceneryColours: () => [sceneryPrimaryColor, scenerySecondaryColor] as const,
    setSceneryColours(primary, secondary) {
      sceneryPrimaryColor = primary;
      scenerySecondaryColor = secondary;
    },
    sceneryEyedropper: () => sceneryPro.eyedropper,
    setSceneryEyedropper(active) {
      sceneryPro.eyedropper = active;
      canvas.classList.toggle('cursor-eyedropper', active);
      if (active) {
        alternate = false;
        sceneryPro.clearTransientModifiers();
      }
    },
    sceneryHeightLock: () => sceneryPro.heightLock,
    clearSceneryHeightLock() {
      sceneryPro.clearPinnedHeightLock();
    },
    copyHeightToScenery(z, sourceLabel) {
      sceneryPro.setPinnedHeightLock(z, sourceLabel);
      if (!windows.get('scenery')) gameUi.openWindow('scenery');
      else gameUi.selectTool('scenery');
      gameUi.setToolStatus(`Height locked to Z ${z} (${sourceLabel}) for Scenery placement.`);
      gameUi.update(sim.latest, sim.stats, selectedGuest);
    },
    inspectedTile: () => inspectedTile,
    setInspectedTile(tile) {
      inspectedTile = tile;
    },
    setSceneryItem(item) {
      sceneryItem = item as SceneryItem;
      sceneryWallEdge = null;
      sceneryPro.shift = null;
    },
    rotatePiece() {
      if (selectedTool === 'blueprint' && blueprintHolder.controller?.rotateClockwise()) return;
      if (rideSetupState.current.rotatePlacement()) return;
      if (selectedTool === 'path' && pathTool.rotateDirection()) return;
      if (selectedTool !== 'scenery') return;
      if (isWallScenery(sceneryItem)) {
        let edge = sceneryPro.shift?.edge ?? sceneryWallEdge;
        if (edge === null && placementHover && sim.map) {
          const rect = canvas.getBoundingClientRect();
          edge = nearestWallEdge(
            placementHover.clientX - rect.left,
            placementHover.clientY - rect.top,
            sim.map,
            camera,
            viewport,
            placementHover.tile[0],
            placementHover.tile[1],
          );
        }
        sceneryWallEdge = ((edge ?? 3) + 1) & 3;
        if (sceneryPro.shift) sceneryPro.shift.edge = sceneryWallEdge;
      } else {
        sceneryRotation = (sceneryRotation + 1) % 4;
      }
    },
    locate(x, y) {
      centreOnTile(x, y, sim, camera);
    },
    locateStaff(staffId) {
      const snapshot = sim.latest;
      if (!snapshot) return;
      for (let slot = 0; slot < snapshot.staff.count; slot++) {
        if (snapshot.staffIds[slot] !== staffId) continue;
        const offset = slot * SNAPSHOT_STRIDE;
        const position = snapshot.staff.data;
        centreOnPosition(position[offset], position[offset + 1], position[offset + 2], sim, camera);
        return;
      }
    },
    chooseRideType(type) {
      rideSetupState.current.chooseRideType(type);
    },
    chooseDesign(design) {
      rideSetupState.current.chooseDesign(design);
    },
    selectedDesign() {
      return rideSetupState.current.selectedDesign();
    },
    attachDesignControls(container) {
      rideSetupState.current.attachDesignControls(container);
    },
    editTrack(rideId, pieceId) {
      // On a phone the construction window replaces the ride window rather than stacking on it.
      if (window.matchMedia(COMPACT_QUERY).matches) windows.close(`ride-${rideId}`);
      coasterPanel.setActiveRide(rideId);
      gameUi.selectTool('track');
      if (pieceId !== undefined) gameUi.setToolStatus(coasterPanel.selectPiece(rideId, pieceId));
    },
    openCoasterPov(rideId) {
      heatmapHolder.controller?.clearHover();
      coasterPov.open(rideId);
    },
    trackHeatmap: trackHeatmapBridge,
    onRideWindowClosed(rideId) {
      const editingSameRide =
        selectedTool === 'track' && coasterPanel.selectedPiece()?.rideId === rideId;
      if (!editingSameRide && !windows.get('construction')) {
        heatmapHolder.controller?.clear(rideId);
      }
    },
    areaBlueprints: areaBlueprintBridge,
    openAreaBlueprints() {
      gameUi.openWindow('area-blueprints');
    },
    editMaze(rideId) {
      armMazeTool(rideId);
    },
    mazeMode() {
      return mazeMode;
    },
    setMazeMode(mode) {
      mazeMode = mode;
    },
    map: () => sim.map,
    camera: () => camera,
    audioSettings: () => settings,
    setAudioSettings(next) {
      Object.assign(settings, next);
      audio.setSettings(settings);
      persistSettings();
    },
    playUiSound(name) {
      audio.playUi(name);
    },
    messageFilter: () => settings.messageFilter,
    setMessageFilter(next) {
      settings.messageFilter = { ...settings.messageFilter, ...next };
      persistSettings();
    },
    setViewVisibility(visibility) {
      viewVisibility = cloneViewVisibility(visibility);
      camera.viewVisibility = viewVisibility;
      renderer.setViewVisibility(viewVisibility);
    },
    captureGiantScreenshot: () => {
      void runGiantScreenshot({ download: true });
    },
    setTool(tool) {
      const prevTool = selectedTool;
      selectedTool = tool;
      if (tool !== 'scenery') {
        sceneryPro.eyedropper = false;
        sceneryPro.clearTransientModifiers();
        canvas.classList.remove('cursor-eyedropper');
      }
      if (prevTool === 'blueprint' && tool !== 'blueprint') {
        blueprintHolder.controller?.leave();
        renderer.setGhosts([]);
      }
      if (tool === 'zoo-barrier' || tool === 'zoo-gate') spritePages.requestCategory('zoo-walls');
      rideSetupState.current?.clearNotice();
      if (tool !== 'ride') rideSetupState.current?.cancelPlacement();
      coasterPanel.setTool(tool);
    },
    spawnGuests() {
      sim.command({ type: 'spawnGuests', count: 1000 });
    },
    openMenu() {
      if (sim.isRemote) multiplayer.open();
      else saveLoad.openSaveMenu();
    },
    openMultiplayer: () => multiplayer.open(),
    parkName: () => saveLoad.current()?.scenarioName ?? null,
    canControlTime: () => !sim.isRemote,
    canUseCheats: () => !sim.sharedPark,
    undo: () => sim.undo(),
    redo: () => sim.redo(),
    canUseUndoRedo: () => !sim.sharedPark,
    hireStaff(kind) {
      sim.command({ type: 'hireStaff', kind });
    },
    setPatrolStaff(staffId) {
      patrolStaffId = staffId;
    },
    renameStaff(staffId, name) {
      sim.command({ type: 'renameStaff', staffId, name });
    },
    fireStaff(staffId) {
      sim.command({ type: 'fireStaff', staffId });
    },
    pickUpPerson(person, personId) {
      gameUi.setToolStatus(`Pick up ${person} ${personId}; choose a valid destination tile.`);
      toolController.beginPersonMove(person, personId);
    },
    setRideQueueLimit(rideId, limit) {
      sim.command({ type: 'setRideQueueLimit', rideId, limit });
    },
    setRidePrice(rideId, priceCents, item = 0) {
      sim.command({ type: 'setRidePrice', rideId, priceCents, item });
    },
    setRideTrains(rideId, trains, cars) {
      sim.command({ type: 'setRideTrains', rideId, trains, cars });
    },
    setRideMode(rideId, mode) {
      sim.command({ type: 'setRideMode', rideId, mode });
    },
    setRideStatus(rideId, status) {
      sim.command({ type: 'setRideStatus', rideId, status });
    },
    demolishRide(rideId) {
      sim.command({ type: 'demolishRide', rideId });
    },
    placeRidePart(rideId, part) {
      rideSetupState.current.placeRidePart(rideId, part);
    },
    buildRideQueue(rideId) {
      rideSetupState.current.promptQueue(rideId);
    },
  });
  gameUi.syncPaused(userPaused);
  gameUi.syncSpeed(speed);
  sim.onUndoResult = (result) => {
    gameUi.showUndoFeedback(result.message, result.ok);
    if (result.ok) audio.playUi('click');
  };
  const parkIncidents = new ParkIncidents(root, gameUi.parkNotices, camera);

  rideSetupState.current = createRideSetup({
    sim,
    gameUi,
    coasterPanel,
    camera,
    selectedTool: () => selectedTool,
    preview: ridePlacementPreview,
    targets: ridePlacementTargets,
    setPlacementHover: (hover) => (placementHover = hover),
    footpath: pathTool,
    editMaze: armMazeTool,
  });

  function armMazeTool(rideId: number): void {
    mazeRideId = rideId;
    gameUi.openMazeConstruction(rideId);
    gameUi.selectTool('maze');
    gameUi.setToolStatus(
      'Maze Construction: click or drag to expand freely to any size, fill walls, bulldoze, or place entrance & exit.',
    );
  }

  const outcomeDialog = new ScenarioDialog(root);
  const outcomeActions = {
    keepPlaying() {
      outcomeDialog.hide();
      syncPause();
    },
    openMenu() {
      outcomeDialog.hide();
      saveLoad.openSaveMenu();
    },
    backToTitle() {
      saveLoad.goToTitle();
    },
  };
  const guestOutcomeActions = {
    isMultiplayerGuest: true,
    keepPlaying() {
      outcomeDialog.hide();
    },
    backToTitle() {
      outcomeDialog.hide();
      room.leave();
    },
  };

  let hostParkEpoch = 0;

  function resetTransientParkState(): void {
    coasterPov.close();
    heatmapHolder.controller?.clear();
    blueprintHolder.controller?.dragCancel();
    blueprintHolder.controller?.leave();
    sceneryPro.resetAll();
    sceneryPrimaryColor = 0;
    scenerySecondaryColor = 0;
    inspectedTile = null;
    alternate = false;
    canvas.classList.remove('cursor-eyedropper');
    gameUi.resetAllViewToggles(true);
    renderer.setGhosts([]);
  }

  const viewport = { width: 0, height: 0 };
  const scenarioEditor = new IsometricScenarioEditor({
    root,
    canvas,
    sim,
    camera,
    gameUi,
    selectedTool: () => selectedTool,
    customScenarios,
    viewport,
    rotateCamera: (direction) =>
      rotateCameraAtCenter(camera, sim.map, direction, viewport, sim.latest ?? undefined),
    zoomCamera: (direction) => {
      camera.zoom = stepZoom(camera.zoom, direction);
    },
    drawFrameNow: () => {
      renderer.draw(sim.latest, camera);
    },
    onEnterEditor: () => {
      resetTransientParkState();
      audio.reset();
      audio.setTitleScreen?.(false);
      selectedGuest = null;
      root.classList.remove('title-open');
      titleScreen.hide();
      saveMenu.close();
      outcomeDialog.hide();
      syncPause();
    },
    onExitToTitle: () => {
      resetTransientParkState();
      saveLoad.goToTitle();
    },
    onPlayLiveScenario: (def) => {
      resetTransientParkState();
      userPaused = false;
      gameUi.syncPaused(false);
      persistSettings();
      saveLoad.begin({ scenarioId: def.id, scenarioName: def.name }, false);
    },
  });
  const baseOnUndoResult = sim.onUndoResult;
  sim.onUndoResult = (result) => {
    gameUi.syncUndoState(result);
    scenarioEditor.syncWorkerUndoState(result);
    baseOnUndoResult?.(result);
  };
  sim.onUndoState = (state) => {
    gameUi.syncUndoState(state);
    scenarioEditor.syncWorkerUndoState(state);
  };

  const titleScreen = new TitleScreen(
    root,
    SCENARIOS,
    slots,
    {
      newGame: (def) => saveLoad.startNewGame(def),
      sandbox: () => saveLoad.startSandbox(),
      multiplayer: () => multiplayer.open(),
      openScenarioEditor: () => scenarioEditor.openFresh(),
      playCustomScenario: (record) => {
        userPaused = false;
        gameUi.syncPaused(false);
        void saveLoad.playCustomScenario(record);
      },
      hostCustomScenario: (record) => {
        userPaused = false;
        gameUi.syncPaused(false);
        void saveLoad.playCustomScenario(record).then(() => {
          if (saveLoad.current()) multiplayer.openAndHost();
        });
      },
      editCustomScenario: (record) => void scenarioEditor.openCustomScenario(record),
      hostScenario: (def) => {
        saveLoad.startNewGame(def);
        multiplayer.openAndHost();
      },
      hostSlot: (slot) => {
        void saveLoad.loadSlotFromTitle(slot).then(() => {
          if (saveLoad.current()) multiplayer.openAndHost();
        });
      },
      loadSlot: (slot) => void saveLoad.loadSlotFromTitle(slot),
      importFile: (file) => void saveLoad.importFromTitle(file),
    },
    readScenarioProgress,
    customScenarios,
  );

  const saveMenu = new SaveMenu(root, slots, {
    save: (id, name) => saveLoad.recordSave(id, name),
    load: (slot) => saveLoad.loadSave(slot),
    remove: (slot) => saveLoad.removeSave(slot),
    exportFile: () => saveLoad.exportSave(),
    importFile: (file) => saveLoad.importSave(file),
    openMultiplayer: () => multiplayer.open(),
    backToTitle: () => saveLoad.goToTitle(),
  });

  const saveLoad = createSaveLoadController({
    root,
    sim,
    slots,
    settings,
    getSpeed: () => speed,
    getUserPaused: () => userPaused,
    gameUi,
    clearGuestSelection: () => (selectedGuest = null),
    audio,
    titleScreen,
    saveMenu,
    outcomeDialog,
    syncPause: () => syncPause(),
    beforeReplacingGame: (reason) => {
      scenarioEditor.deactivate();
      resetTransientParkState();
      if (reason === 'title') {
        if (room.role !== 'idle') room.leave();
      } else if (room.role === 'guest') {
        room.leave();
      } else if (room.role === 'host') {
        hostParkEpoch++;
      }
    },
    afterReplacingGame: () => {
      if (room.role === 'host') room.notifyParkChanged();
    },
  });

  const room = new MultiplayerRoom({
    sim,
    game: () => {
      const game = saveLoad.current();
      return game
        ? {
            name: game.scenarioName,
            scenarioId: game.scenarioId,
            paused: lastSentPause ?? userPaused,
            parkEpoch: hostParkEpoch,
          }
        : null;
    },
    enter: (name, scenarioId) => {
      keys.clear();
      gameUi.syncPaused(false);
      saveLoad.begin({ scenarioId: scenarioId ?? 'multiplayer', scenarioName: name }, true);
    },
    parkChanged: (name, scenarioId) => {
      keys.clear();
      outcomeDialog.hide();
      saveLoad.begin({ scenarioId: scenarioId ?? 'multiplayer', scenarioName: name }, true);
    },
    exit: () => {
      multiplayer.close();
      remotePaused = false;
      gameUi.syncPaused(userPaused);
      gameUi.syncSpeed(speed);
      lastSentPause = null;
      saveLoad.goToTitle();
    },
    statusChanged: () => {
      syncPause();
      if (room.role === 'host') sim.setSnapshotInterval(Math.min(requestedSnapshotMs || 16, 33));
      const connected = room.players.filter((p) => p.status === 'Connected').length;
      if (room.role === 'host') {
        gameUi.syncMultiplayer('live', `Multiplayer · Hosting (${connected}/4)`);
      } else if (room.role === 'guest') {
        if (room.guestStatus === 'Connected') {
          gameUi.syncMultiplayer('live', `Multiplayer · Connected (${connected}/4)`);
        } else {
          gameUi.syncMultiplayer('warn', `Multiplayer · ${room.guestStatus ?? 'Connecting'}`);
        }
      } else {
        gameUi.syncMultiplayer('idle', 'Multiplayer');
      }
      multiplayer.refresh();
    },
    setGuestPause: (paused) => {
      if (remotePaused === paused) return;
      remotePaused = paused;
      gameUi.syncPaused(paused);
    },
    notify: (message) => {
      multiplayer.notify(message);
      if (!multiplayer.visible) gameUi.setToolStatus(message);
    },
  });
  const multiplayer = new MultiplayerModal(root, room, {
    scenarios: SCENARIOS,
    listSaves: () => slots.list(),
    currentPark: () => {
      const current = saveLoad.current();
      return current ? { name: current.scenarioName, scenarioId: current.scenarioId } : null;
    },
    startHostPark: async (target) => {
      if (target.kind === 'current') {
        if (!saveLoad.current()) saveLoad.startSandbox();
        return;
      }
      if (target.kind === 'sandbox') {
        saveLoad.startSandbox();
        return;
      }
      if (target.kind === 'scenario') {
        saveLoad.startNewGame(target.scenario);
        return;
      }
      if (target.kind === 'save') {
        await saveLoad.loadSave(target.slot);
        return;
      }
      await saveLoad.importSave(target.file);
    },
  });
  if (import.meta.env.DEV) (window as unknown as { __room?: MultiplayerRoom }).__room = room;

  function overlayOpen(): boolean {
    return (
      coasterPov.active ||
      multiplayer.visible ||
      titleScreen.visible ||
      saveMenu.isOpen ||
      outcomeDialog.visible
    );
  }

  /** The worker pauses while the player has paused, a menu/outcome dialog is open, or Scenario Editor is active. */
  function syncPause(): void {
    const menuOpen = titleScreen.visible || saveMenu.isOpen || outcomeDialog.visible;
    const effective =
      userPaused ||
      scenarioEditor.forcesPause ||
      (hiddenPaused && room.role !== 'host') ||
      menuOpen;
    if (effective === lastSentPause) return;
    lastSentPause = effective;
    sim.setPaused(effective);
  }

  function persistSettings(): void {
    saveLoad.persistSettings();
  }

  root.classList.add('title-open');
  titleScreen.show();
  if (storeNote) titleScreen.showError(storeNote);

  const biomeBrush = new BiomeBrushPreview(root, sim);
  const landController = new LandController({
    parent: root,
    canvas,
    sim,
    camera,
    gameUi,
    viewport,
    active: () => selectedTool === 'land',
    paused: () =>
      !scenarioEditor.active &&
      (sim.isRemote ? remotePaused : userPaused || (hiddenPaused && room.role !== 'host')),
  });
  landHolder.controller = landController;
  const areaController = (tool: 'clear' | 'water'): AreaController =>
    new AreaController({
      tool,
      parent: root,
      canvas,
      sim,
      camera,
      gameUi,
      viewport,
      active: () => selectedTool === tool,
    });
  const areaTools = { clear: areaController('clear'), water: areaController('water') };
  Object.assign(areaHolder, areaTools);
  const trackHeatmapController = new TrackHeatmapController({
    parent: root,
    canvas,
    renderer,
    sim,
    camera,
    viewport,
  });
  heatmapHolder.controller = trackHeatmapController;
  const areaBlueprintController = new AreaBlueprintController({
    parent: root,
    canvas,
    sim,
    camera,
    gameUi,
    viewport,
    active: () => selectedTool === 'blueprint',
  });
  blueprintHolder.controller = areaBlueprintController;
  const toolController = createToolController({
    canvas,
    renderer,
    sim,
    camera,
    gameUi,
    coasterPanel,
    selectedTool: () => selectedTool,
    selectedGuest: () => selectedGuest,
    setSelectedGuest: (guest) => (selectedGuest = guest),
    alternate: () => alternate,
    land: landController,
    areaTools,
    areaBlueprint: areaBlueprintController,
    trackHeatmap: trackHeatmapController,
    pathFeedback,
    pathTool,
    sceneryItem: () => sceneryItem,
    sceneryRotation: () => sceneryRotation,
    sceneryHeight: () => sceneryHeight,
    sceneryLockedZ: () => sceneryPro.heightLock?.z ?? null,
    sceneryColours: () => [sceneryPrimaryColor, scenerySecondaryColor] as const,
    sceneryShiftSession: () => sceneryPro.shift,
    sceneryEyedropper: () => sceneryPro.eyedropper,
    onEyedropperSample: (sampled) => {
      sceneryPro.eyedropper = false;
      sceneryPro.clearTransientModifiers();
      canvas.classList.remove('cursor-eyedropper');
      sceneryItem = sampled.item;
      sceneryRotation = sampled.rotation;
      sceneryWallEdge = isWallScenery(sampled.item) ? sampled.rotation : null;
      sceneryPrimaryColor = sampled.primaryColor;
      scenerySecondaryColor = sampled.secondaryColor;
      gameUi.applySampledScenery(sampled.item, sampled.primaryColor, sampled.secondaryColor);
      const colourParts: string[] = [];
      if (sampled.primaryColor > 0) colourParts.push(SCENERY_COLOURS[sampled.primaryColor]!.name);
      if (sampled.secondaryColor > 0)
        colourParts.push(SCENERY_COLOURS[sampled.secondaryColor]!.name);
      const colourNote = colourParts.length > 0 ? ` · ${colourParts.join('/')}` : '';
      gameUi.setToolStatus(
        `Sampled ${sampled.name} (rot ${sampled.rotation * 90}°${colourNote}). Ready to place.`,
      );
      gameUi.update(sim.latest, sim.stats, selectedGuest);
    },
    onInspectTile: (tile) => {
      inspectedTile = tile;
      gameUi.update(sim.latest, sim.stats, selectedGuest);
    },
    sceneryText: () => sceneryText,
    sceneryEdge: () => sceneryWallEdge,
    sceneryBrushSize: (tool) => brushSizes[tool],
    patrolStaffId: () => patrolStaffId,
    clearRideSetupNotice: rideSetupState.current.clearNotice,
    rideTileClick: rideSetupState.current.rideTileClick,
    trackGhostAt: (x, y) => trackPreview.hits(x, y),
    mazeRideId: () => mazeRideId,
    mazeMode: () => mazeMode,
    onBalloonPop: (pan, info) => {
      const played = audio.playBalloonPop(pan);
      if (import.meta.env.DEV) {
        (
          window as unknown as {
            __balloonPops?: {
              count: number;
              lastId: number;
              lastColor: number;
              lastPan: number;
              audioPlayed: boolean;
            };
          }
        ).__balloonPops = {
          count: info.count,
          lastId: info.id,
          lastColor: info.color,
          lastPan: pan,
          audioPlayed: played,
        };
      }
    },
  });

  const resolution = new AdaptiveResolution();
  let appliedScale = resolution.scale;
  let resizeCanvas: () => void = () => undefined;
  let cachedCanvasRect = canvas.getBoundingClientRect();
  let cachedCanvasWidth = viewport.width;
  let cachedCanvasHeight = viewport.height;
  const currentCanvasRect = (): DOMRect => {
    if (cachedCanvasWidth !== viewport.width || cachedCanvasHeight !== viewport.height) {
      cachedCanvasRect = canvas.getBoundingClientRect();
      cachedCanvasWidth = viewport.width;
      cachedCanvasHeight = viewport.height;
    }
    return cachedCanvasRect;
  };
  window.addEventListener(
    'resize',
    () => {
      cachedCanvasRect = canvas.getBoundingClientRect();
      cachedCanvasWidth = viewport.width;
      cachedCanvasHeight = viewport.height;
    },
    { passive: true },
  );
  let refreshHover: () => void = () => undefined;
  const keys = connectCameraInput({
    canvas,
    renderer,
    sim,
    camera,
    gameUi,
    coasterPanel,
    selectedTool: () => selectedTool,
    gameActive: () => saveLoad.current() !== null || scenarioEditor.active,
    overlayOpen,
    setHiddenPaused(value) {
      hiddenPaused = value;
      audio.setVisible(!value);
    },
    syncPause,
    handleCanvasClick: toolController.handleCanvasClick,
    hoverObject: toolController.hoverCanvas,
    clearObjectHover: toolController.clearObjectHover,
    personDrag: {
      start: toolController.personDragStart,
      move: toolController.personDragMove,
      end: toolController.personDragEnd,
      cancel: toolController.personDragCancel,
    },
    removePathAt: toolController.removePathAt,
    pathDrag: toolController.pathDrag,
    wallDrag: toolController.wallDrag,
    land: landController,
    areaTools,
    areaBlueprint: areaBlueprintController,
    trackHeatmap: trackHeatmapController,
    keepPlacementHover: (target) => rideSetupState.current.keepPlacementHover(target),
    rotateStationHover: () =>
      (selectedTool === 'blueprint' && areaBlueprintController.rotateClockwise()) ||
      rideSetupState.current.rotateTrackPlacement() ||
      (selectedTool === 'path' && pathTool.rotateDirection()),
    setPlacementHover: (hover) => (placementHover = hover),
    setBuildHover: (tile, x, y, shiftKey) => {
      buildHoverTile = tile;
      buildHoverClient = { x, y };
      buildHoverFeedback.pointAt(x, y);
      patrolPreviewRemove = shiftKey;
      renderer.setPatrolPreview(tile, shiftKey || alternate);
    },
    removeSceneryAt: toolController.removeSceneryAt,
    viewport,
    renderScale: () => appliedScale,
    registerResize: (resize) => (resizeCanvas = resize),
    registerRefreshHover: (refresh) => (refreshHover = refresh),
    undo: () => sim.undo(),
    redo: () => sim.redo(),
    giantScreenshot: () => {
      void runGiantScreenshot({ download: true });
    },
  });
  let hoverViewKey = '';
  let hoverMap = sim.map;

  /** Minimum time between HUD text writes; keeps DOM churn off the frame path. */
  const HUD_INTERVAL_MS = 50;
  /** Minimum time between panel refreshes; direct user actions refresh their panel immediately. */
  const PANEL_INTERVAL_MS = 100;
  /** Smallest change in the display-rate estimate worth telling the worker about. */
  const SNAPSHOT_INTERVAL_STEP_MS = 4;

  let last = performance.now();
  let fps = 60;
  let frameEmaMs = 1000 / 60;
  let renderMs = 0;
  let lastHud = -Infinity;
  let lastPanel = -Infinity;
  let lastViewportLayout = -Infinity;
  const viewportRefreshScheduler = new ViewportRefreshScheduler();
  let liveViewports = collectLiveViewports(root, canvas, sim.latest, sim.map, camera);
  const syncHabitatOverlay = updateZooHeatmap(renderer);

  function refreshPanels(now: number): void {
    if (now - lastPanel < PANEL_INTERVAL_MS) return;
    lastPanel = now;
    gameUi.update(sim.latest, sim.stats, selectedGuest);
    syncHabitatOverlay(gameUi.zooOverlay.enabled ? sim.latest : null, sim.map);
    coasterPanel.update();
  }

  /** Asks the worker for snapshots no faster than frames are being drawn. */
  function syncSnapshotRate(): void {
    const raw = Math.max(0, Math.min(100, Math.round(frameEmaMs - 2)));
    const wanted = room.role === 'host' ? Math.min(raw, 33) : raw;
    if (Math.abs(wanted - requestedSnapshotMs) < SNAPSHOT_INTERVAL_STEP_MS) return;
    requestedSnapshotMs = wanted;
    sim.setSnapshotInterval(wanted);
  }

  function frame(now: number): void {
    const dt = now - last;
    last = now;
    fps = fps * 0.95 + (1000 / Math.max(dt, 1)) * 0.05;
    frameEmaMs = frameEmaMs * 0.95 + Math.min(dt, 100) * 0.05;
    resolution.setPixelPolicy(
      capDevicePixelRatio(window.devicePixelRatio || 1),
      camera.zoom,
      displayOptionEnabled('reduce-resolution-when-slow'),
    );
    resolution.record(dt, renderMs);
    if (resolution.scale !== appliedScale) {
      appliedScale = resolution.scale;
      resizeCanvas();
    }
    syncSnapshotRate();
    const pan = (0.6 * dt) / camera.zoom;
    if (keys.size && overlayOpen()) keys.clear();
    if (keys.has('a') || keys.has('arrowleft')) camera.x -= pan;
    if (keys.has('d') || keys.has('arrowright')) camera.x += pan;
    if (keys.has('w') || keys.has('arrowup')) camera.y -= pan;
    if (keys.has('s') || keys.has('arrowdown')) camera.y += pan;
    sim.advanceRemote(now);
    const latest = sim.latest;
    if (import.meta.env.DEV)
      (window as unknown as { __snapshot?: typeof latest }).__snapshot = latest;
    const session = saveLoad.current();
    if (session && latest) {
      if (!sim.isRemote && latest.scenario.status === ScenarioStatus.Won && !session.winRecorded) {
        session.winRecorded = true;
        saveLoad.recordScenarioWin(session.scenarioId);
      }
      if (latest.scenario.status === ScenarioStatus.Active) {
        session.resumed = false;
      } else if (!session.outcomeShown) {
        session.outcomeShown = true;
        if (!session.resumed) {
          outcomeDialog.show(
            latest.scenario.status,
            session.scenarioName,
            sim.isRemote ? guestOutcomeActions : outcomeActions,
          );
        }
      }
    }
    syncPause();
    const canvasRect = currentCanvasRect();
    selectionReveal.update(
      coasterPanel.selectedPiece(),
      renderer,
      latest,
      sim.map,
      camera,
      canvasRect,
    );
    const viewKey = `${camera.x}:${camera.y}:${camera.zoom}:${camera.rotation}:${viewVisibilitySignature(camera.viewVisibility)}`;
    if (viewKey !== hoverViewKey || sim.map !== hoverMap) {
      hoverViewKey = viewKey;
      hoverMap = sim.map;
      refreshHover();
      if (selectedTool === 'path') pathTool.refreshPiece();
    }
    camera.showGridlines = localStorage.getItem('opencoaster-option-gridlines') === 'true';
    const lighting = resolveCameraLighting(latest?.cheats?.timeOfDayFreeze ?? TimeOfDayFreeze.None);
    camera.dayNight = lighting.dayNight;
    camera.frozenHour = lighting.frozenHour;
    camera.lampLights = displayOptionEnabled('lamp-lighting');
    camera.viewVisibility = viewVisibility;
    renderer.setViewVisibility(viewVisibility);
    const renderStart = performance.now();
    if (coasterPov.active) {
      coasterPov.draw(now);
    } else {
      if (now - lastViewportLayout >= 100) {
        lastViewportLayout = now;
        liveViewports = collectLiveViewports(root, canvas, sim.latest, sim.map, camera);
      }
      const refreshViewportIds = viewportRefreshScheduler.next(
        liveViewports,
        renderer.backend,
        now,
      );
      renderer.drawViewports(sim.latest, liveViewports, refreshViewportIds);
      renderer.setWarmingUp?.(parkReveal.held);
      renderer.draw(sim.latest, camera);
      if (parkReveal.held) {
        parkReveal.frame(
          now,
          revealArtPending({
            snapshot: sim.latest,
            worldLoadsPending: spritePages.hasPendingWorldLoads(),
            uploadsPending: renderer.hasPendingArt?.() ?? false,
          }),
          renderer.visibleSpriteCount,
        );
      }
      weather.draw(
        session ? (latest?.weather.kind ?? 0) : 0,
        now,
        viewport.width,
        viewport.height,
        capDevicePixelRatio(window.devicePixelRatio || 1),
      );
    }
    renderMs = performance.now() - renderStart;
    parkIncidents.draw(latest, sim.map, viewport);
    if (import.meta.env.DEV)
      (
        window as unknown as { __viewportRenderStats?: { frameMs: number; count: number } }
      ).__viewportRenderStats = { frameMs: renderMs, count: liveViewports.length };
    if (now - lastHud >= HUD_INTERVAL_MS) {
      lastHud = now;
      gameUi.syncRotation(camera.rotation);
      hud.update(
        sim.stats,
        fps,
        camera.rotation,
        renderMs,
        renderer.visibleSpriteCount,
        renderer.backend,
        capDevicePixelRatio(window.devicePixelRatio || 1) * appliedScale,
      );
      multiplayer.updateMetrics(fps);
    }
    refreshPanels(now);
    if (latest) rideSetupState.current.advance(latest);
    const rideNotice = rideSetupState.current.notice();
    if (rideNotice) gameUi.setToolStatus(rideNotice);
    if (sim.latest && sim.map && !titleScreen.visible) {
      const povPos = coasterPov.audioFocusPosition();
      let audioCamera = camera;
      if (povPos) {
        project(
          povPos.x,
          povPos.y,
          povPos.z,
          sim.map.width,
          sim.map.height,
          camera.rotation,
          povAudioProjected,
        );
        audioCamera = {
          ...camera,
          x: povAudioProjected[0]!,
          y: povAudioProjected[1]!,
          zoom: Math.max(camera.zoom, 1.4),
        };
      }
      audio.update(
        sim.latest,
        {
          width: viewport.width,
          height: viewport.height,
          mapWidth: sim.map.width,
          mapHeight: sim.map.height,
        },
        audioCamera,
        {
          guestTotal: sim.isRemote ? sim.stats?.guests : undefined,
          paused: sim.isRemote ? remotePaused : !!lastSentPause,
          speed,
        },
      );
    }
    coasterPanel.update();
    trackHeatmapController.update(latest);
    const spriteGhosts: SpriteGhost[] = [];
    const rideGhosts =
      selectedTool === 'ride' &&
      !rideSetupState.current.hasPlacement() &&
      placementHover &&
      sim.map &&
      latest
        ? rideSetupState.current.createRideGhosts(...placementHover.tile)
        : null;
    spriteGhosts.push(
      ...wallRun.update(
        toolController.previewWallPlacements(placementHover),
        sim.map,
        camera.rotation,
        now,
      ),
    );
    const brush = toolController.previewSceneryBrush(placementHover);
    spriteGhosts.push(...sceneryBrushGhosts.update(brush, sim.map, camera.rotation, now));
    let sceneryGuide: SceneryGuideTarget | null = null;
    const scenerySpotEligible =
      !brush &&
      selectedTool === 'scenery' &&
      !sceneryPro.eyedropper &&
      sceneryItem >= 0 &&
      sim.map !== null &&
      !toolController.hasWallDrag() &&
      !alternate;
    if (scenerySpotEligible && placementHover && sim.map) {
      const map = sim.map;
      const rect = canvasRect;
      const localX = placementHover.clientX - rect.left;
      const localY = placementHover.clientY - rect.top;
      const activeLock = sceneryPro.updateCtrl({
        active: true,
        ctrlKey: Boolean(placementHover.ctrlKey),
        sample: () =>
          sampleElementHeightAt(
            map,
            latest,
            camera,
            viewport,
            localX,
            localY,
            placementHover!.tile,
            renderer.pickObject(latest, camera, localX, localY, viewport),
          ),
      });
      const initialEdge = isWallScenery(sceneryItem)
        ? (sceneryWallEdge ??
          nearestWallEdge(
            localX,
            localY,
            map,
            camera,
            viewport,
            placementHover.tile[0],
            placementHover.tile[1],
          ))
        : null;
      const shiftSession = sceneryPro.updateShift({
        active: true,
        shiftKey: Boolean(placementHover.shiftKey),
        tile: placementHover.tile,
        edge: initialEdge,
        clientY: placementHover.clientY,
        zoom: camera.zoom,
        map,
        item: sceneryItem,
        rotation: sceneryRotation,
        pickerHeight: sceneryHeight,
      });
      const [x, y] = shiftSession ? shiftSession.tile : placementHover.tile;
      const edge = isWallScenery(sceneryItem)
        ? (shiftSession?.edge ?? initialEdge ?? 0)
        : resolveSceneryRotation(map, x, y, sceneryItem, sceneryRotation);
      const supportLevel = scenerySupportBase(map, x, y, sceneryItem, edge);
      const targetZ = shiftSession
        ? shiftSession.currentZ
        : elevatedSceneryBase(map, x, y, sceneryItem, sceneryHeight, edge, activeLock?.z ?? null, {
            autoSnap: true,
            snapshot: latest,
          });
      const effectiveLevel = targetZ ?? supportLevel;
      const relHeight = Math.max(0, effectiveLevel - supportLevel);
      const autoSnapped = !shiftSession && !activeLock && sceneryHeight === 0 && relHeight > 0;
      const heightBadge = shiftSession
        ? relHeight > 0
          ? `Height +${relHeight}`
          : `Ground (Z ${effectiveLevel})`
        : activeLock
          ? `Locked Z ${effectiveLevel} (+${relHeight})`
          : autoSnapped
            ? isWallScenery(sceneryItem)
              ? `Stack +${relHeight}`
              : `Roof +${relHeight}`
            : relHeight > 0
              ? `Height +${relHeight}`
              : undefined;
      const sceneryGhost = scenerySpot.update(
        {
          x,
          y,
          level: map.heights[y * map.width + x] ?? 0,
          slopeMask: map.slope[y * map.width + x] ?? 0,
          waterLevel: map.waterLevel?.[y * map.width + x] ?? 0,
          item: sceneryItem,
          z: targetZ,
          footprintLevel: sceneryFootprintBase(map, x, y, sceneryItem, edge),
          primaryColor: sceneryPrimaryColor,
          secondaryColor: scenerySecondaryColor,
          heightBadge,
          rotation: edge,
          viewRotation: camera.rotation,
          clientX: placementHover.clientX,
          clientY: placementHover.clientY,
        },
        now,
      );
      if (sceneryGhost) spriteGhosts.push(sceneryGhost);
      if (shiftSession || activeLock || effectiveLevel > supportLevel) {
        sceneryGuide = {
          x,
          y,
          level: effectiveLevel,
          groundLevel: supportLevel,
          item: sceneryItem,
          rotation: edge,
          mode: shiftSession ? 'shift' : activeLock ? 'ctrl' : 'elevated',
          refused: sceneryGhost?.tone === 'refused',
          badgeText: heightBadge,
        };
      }
    } else {
      sceneryPro.clearTransientModifiers();
      scenerySpot.hide();
    }
    const lockNow = sceneryPro.heightLock;
    const lockStamp = lockNow ? `${lockNow.z}:${lockNow.sourceLabel}:${lockNow.transient}` : '';
    if (lockStamp !== lastHeightLockStamp) {
      lastHeightLockStamp = lockStamp;
      gameUi.update(sim.latest, sim.stats, selectedGuest);
    }
    if (!brush && placementHover && sim.map && selectedTool === 'flowerbed') {
      const tile = placementHover.tile[1] * sim.map.width + placementHover.tile[0];
      spriteGhosts.push(
        flowerbedPreviewGhost(
          placementHover.tile[0],
          placementHover.tile[1],
          sim.map.heights[tile] ?? 0,
          sim.map.slope[tile] ?? 0,
          camera.rotation,
        ),
      );
    }
    if (
      placementHover &&
      sim.map &&
      (selectedTool === 'bench' ||
        selectedTool === 'bin' ||
        selectedTool === 'lamp' ||
        selectedTool === 'shelter' ||
        selectedTool === 'queue-tv' ||
        selectedTool === 'donation-box' ||
        selectedTool === 'info-sign')
    )
      spriteGhosts.push(
        ...pathAdditionPreviewGhosts(
          sim.map,
          placementHover.tile[0],
          placementHover.tile[1],
          selectedTool,
          camera.rotation,
        ),
      );
    if (selectedTool === 'maze') {
      spriteGhosts.push(...toolController.previewMazeGhosts(placementHover));
    }
    const blueprintGhosts = areaBlueprintController.update(now);
    if (selectedTool === 'blueprint') {
      renderer.setGhosts(blueprintGhosts.paths);
      spriteGhosts.push(...blueprintGhosts.sprites);
    }
    renderer.setSpriteGhosts(rideGhosts ?? spriteGhosts);
    renderer.setPatrolStaff(selectedTool === 'patrol' ? patrolStaffId : null);
    renderer.setLandOverlay(showsLandOverlay(selectedTool) || scenarioEditor.wantsLandOverlay);
    scenarioEditor.renderFrame(capDevicePixelRatio(window.devicePixelRatio || 1));
    renderer.setPatrolPreview(
      selectedTool === 'patrol' ? buildHoverTile : null,
      patrolPreviewRemove || alternate,
    );
    const pathGhost =
      latest && sim.map ? pathFeedback.update(latest.feedback, sim.map.width, now) : null;
    const editorUnownedOk =
      scenarioEditor.active &&
      (selectedTool === 'land' ||
        selectedTool === 'water' ||
        selectedTool === 'clear' ||
        selectedTool === 'scenery' ||
        selectedTool === 'flowerbed');
    const hoverGhost =
      latest && sim.map && !editorUnownedOk
        ? buildHoverGhost(
            selectedTool,
            buildHoverTile,
            sim.map.width,
            sim.map.height,
            latest.buildable,
          )
        : null;
    pathFeedback.setOwnershipWarning(hoverGhost !== null);
    const amenityLabel =
      hoverGhost === null && buildHoverTile && sim.map
        ? zooAmenityHoverLabel(
            sim.map,
            zooView(latest)?.exhibits ?? [],
            buildHoverTile[0],
            buildHoverTile[1],
            selectedTool,
          )
        : null;
    buildHoverFeedback.update(hoverGhost, amenityLabel);
    const circuitGhosts = coasterPanel.circuitGhosts();
    const trackGhost = sim.map && circuitGhosts.length === 0 ? coasterPanel.ghost() : null;
    renderer.setUndergroundView(
      displayOptionEnabled('underground-view') ||
        (trackGhost !== null &&
          sim.map !== null &&
          undergroundTile(
            sim.map,
            trackGhost.piece.id,
            trackGhost.placement.x,
            trackGhost.placement.y,
            Math.round(trackGhost.level * TRACK_STEPS_PER_LEVEL),
            trackGhost.placement.dir,
          ) >= 0),
    );
    trackPreview.draw(
      trackGhost,
      sim.map ?? { width: 0, height: 0 },
      camera,
      viewport,
      capDevicePixelRatio(window.devicePixelRatio || 1) * appliedScale,
      pathGhost ?? hoverGhost,
      circuitGhosts,
    );
    trackSelectionOutline.update(
      coasterPanel.selectedPiece(),
      renderer,
      latest,
      camera,
      canvasRect,
    );
    let construction: ConstructionTarget | null = null;
    if (displayOptionEnabled('construction-marker')) {
      if (selectedTool === 'path') construction = pathTool.buildTarget;
      else if (selectedTool === 'track' && trackGhost)
        construction = {
          x: trackGhost.placement.x,
          y: trackGhost.placement.y,
          level: trackGhost.level,
        };
    }
    terrainAids.draw({
      map: sim.map,
      camera,
      viewport,
      pixelRatio: capDevicePixelRatio(window.devicePixelRatio || 1),
      heightMarks: displayOptionEnabled('height-labels'),
      hideSigns: displayOptionEnabled('underground-view'),
      construction,
      sceneryGuide,
      inspectedTile: windows.get('tile-inspector') ? inspectedTile : null,
    });
    if (buildHoverTile && sim.map && !sceneryGuide)
      heightReadout.show(
        heightReadoutText(sim.map, buildHoverTile, {
          tool: selectedTool,
          rotation: camera.rotation,
          landMode: landController.settings.mode,
          waterLower: areaTools.water.settings.lower || alternate,
          trackLevel: trackGhost?.level,
        }),
        buildHoverClient.x,
        buildHoverClient.y,
      );
    else heightReadout.hide();
    biomeBrush.update(
      toolController.previewBiomeBrush(placementHover),
      placementHover,
      camera,
      viewport,
    );
    landController.update(now);
    areaTools.clear.update(now);
    areaTools.water.update(now);
    rideSetupState.current.drawPreview(viewport.width, viewport.height);
    requestAnimationFrame(frame);
  }
  const initialJoinCode = readJoinCodeFromUrl(window.location.search);
  if (initialJoinCode) multiplayer.openJoinCode(initialJoinCode, true);
  requestAnimationFrame(frame);

  window.addEventListener('beforeunload', () => {
    scenarioEditor.dispose();
    coasterPov.dispose();
    parkIncidents.dispose();
    gameUi.dispose();
    weather.dispose();
    audio.dispose();
    coasterPanel.dispose();
    trackPreview.dispose();
    trackSelectionOutline.dispose();
    terrainAids.dispose();
    heightReadout.dispose();
    scenerySpot.dispose();
    pathFeedback.dispose();
    landController.dispose();
    biomeBrush.dispose();
    areaTools.clear.dispose();
    areaTools.water.dispose();
    buildHoverFeedback.dispose();
    renderer.dispose();
  });
}
