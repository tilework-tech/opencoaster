import { InspectionViewportRenderer, type InspectionViewport } from './live-viewport';
import type { Stats, UndoState } from '../worker/protocol';
import type { Snapshot } from '../worker/snapshot';
import { FeedbackDomain } from '../sim/core/feedback';
import { LandMaterial } from '../sim/map/styles';
import { ZooResult } from '../sim/zoo/action';
import { AnimalResult } from '../sim/zoo/animal-actions';
import { isZooTool } from '../app/tools/zoo-tools';
import type { ZooToolSettings } from '../app/tools/zoo-tools';
import { zooView } from './zoo-data';
import {
  openAnimal,
  openBuyAnimal,
  openExhibit,
  openKeeperTalk,
  openMarineShow,
  openZooTools,
} from './windows/zoo-windows';
import { ControlHint } from './control-hint';
import { button, element } from './dom';
import { icon } from './icons';
import { NewsTracker } from './news';
import type { NewsItem } from './news';
import { MessageQueue, filterMessages } from './messages';
import type { MessageCategory } from './messages';
import { objectiveLines } from './objective';
import { StatusBar } from './status-bar';
import { BUILD_SPEED_CAP, effectiveGameSpeed } from './window-layout';
import { historyArrowSvg, Toolbar } from './toolbar';
import { toolbarButtonSpec, toolbarTooltip } from './toolbar-spec';
import type { ToolbarItem } from './toolbar';
import { GAME_SPEEDS } from './settings';
import type { AudioVolume, GameSpeed } from './settings';
import type {
  GameUIActions,
  GuestSelection,
  ToolMode,
  UiContext,
  WindowController,
} from './ui-types';
import type { WindowManager } from './window-manager';
import type { TabSpec } from './window-manager';
import { openFinanceWindow } from './windows/finance-window';
import { openGuestWindow, openIndividualGuestWindow } from './windows/guest-window';
import { openLandRightsWindow } from './windows/land-rights-window';
import { openMapWindow } from './windows/map-window';
import { openNewsWindow } from './windows/news-window';
import { openParkWindow } from './windows/park-window';
import { openResearchWindow } from './windows/research-window';
import { openRideList } from './windows/ride-list';
import { openRideSelect } from './windows/ride-select';
import { openRideWindow } from './windows/ride-window';
import { openStaffWindow } from './windows/staff-window';
import { openWorkerWindow } from './windows/worker-window';
import {
  HABITAT_FEATURES_WINDOW,
  SCENERY_WINDOW,
  ZOO_VIEWING_WINDOW,
  openToolWindow,
  selectSampledInSceneryWindow,
} from './windows/tool-windows';
import { openTileInspectorWindow } from './windows/tile-inspector-window';
import type { SceneryItem } from '../sim/map/scenery';
import { openLandWindow } from './windows/land-window';
import { openMazeWindow } from './windows/maze-window';
import { openAreaBlueprintsWindow } from './windows/area-blueprints-window';
import { openClearWindow, openWaterWindow } from './windows/area-windows';
import { openPathWindow } from './windows/path-window';
import { openViewportWindow } from './windows/viewport-window';
import { openCheatsWindow } from './windows/cheats-window';
import { openViewWindow } from './windows/view-window';
import { TimeOfDayFreeze } from '../sim/core/cheats';
import {
  displayOptionEnabled,
  lightingPresetLabel,
  nextLightingPreset,
  resolveCameraLighting,
  setDisplayOption,
  setLightingPreset,
} from './display-options';
import type { DisplayOption, LightingPreset } from './display-options';
import { shortcutFor } from './shortcuts';
import type { KeyLike } from './shortcuts';
import {
  activeViewFilterSummaries,
  clampCutAwayHeight,
  cloneViewVisibility,
  defaultCutAwayHeightForMap,
  defaultViewVisibility,
  type ViewVisibility,
} from '../render/view-visibility';
import type { GiantScreenshotProgress } from '../render/giant-screenshot';

export type { FootpathControls, GameUIActions, GuestSelection, ToolMode } from './ui-types';
export { guestDetailsText, guestSelectionText } from './windows/guest-window';
export type { GuestDetails } from './windows/guest-window';

/** Speed as shown to the player, e.g. "4× (2× while building)". */
function speedLabel(speed: GameSpeed): string {
  return speed > BUILD_SPEED_CAP ? `${speed}× (${BUILD_SPEED_CAP}× while building)` : `${speed}×`;
}

export interface RideOption {
  value: string;
  label: string;
}

export function rideOptionsChanged(
  current: readonly RideOption[],
  next: readonly RideOption[],
): boolean {
  return (
    current.length !== next.length ||
    current.some(
      (option, index) => option.value !== next[index]?.value || option.label !== next[index]?.label,
    )
  );
}

const TOOL_LABELS: Record<ToolMode, string> = {
  select: 'Select',
  land: 'Land',
  path: 'Path',
  scenery: 'Scenery',
  'tile-inspector': 'Tile Inspector',
  blueprint: 'Area Blueprints',
  bin: 'Bin',
  bench: 'Bench',
  shelter: 'Shelter',
  'queue-tv': 'Queue-Line TV',
  'donation-box': 'Donation Box',
  'info-sign': 'Info Sign',
  flowerbed: 'Flower bed',
  lamp: 'Lamp',
  ride: 'Ride',
  track: 'Coaster',
  'buy-land': 'Buy land',
  'buy-rights': 'Buy construction rights',
  patrol: 'Patrol area',
  clear: 'Clear scenery',
  water: 'Water',
  maze: 'Maze',
  'zoo-barrier': 'Barrier',
  'zoo-gate': 'Gate',
  'zoo-biome': 'Biome brush',
  'zoo-inspect': 'Inspect exhibit',
};

/** Windows that arm a map tool; only one of them is open at a time. */
const CONSTRUCTION_WINDOWS = [
  'land',
  'water',
  'scenery',
  'habitat-features',
  'zoo-viewing',
  'paths',
  'clear',
  'ride-select',
  'land-rights',
  'zoo',
];

export const OPTIONS_TABS: readonly TabSpec[] = [
  { id: 'game', label: 'Game', icon: 'options' },
  { id: 'sound', label: 'Sound', icon: 'sound' },
  { id: 'messages', label: 'Messages', icon: 'news' },
  { id: 'display', label: 'Display', icon: 'view' },
  { id: 'controls', label: 'Controls', icon: 'info' },
];

function isZooWindow(id: string): boolean {
  return (
    id === 'zoo' ||
    id === 'habitat-features' ||
    id === 'zoo-viewing' ||
    /^(buy-animal(?:-\d+)?|exhibit-\d+|animal-\d+|keeper-talk-\d+|marine-show-\d+)$/.test(id)
  );
}

/** The park interface: toolbar, status bar, ticker and every floating window. */
export class GameUI {
  private readonly toolbar: Toolbar;
  private readonly statusBar: StatusBar;
  private readonly status: HTMLElement;
  private readonly zeroClearanceBadge: HTMLButtonElement;
  private readonly undoToast: HTMLElement;
  private undoToastTimer: ReturnType<typeof setTimeout> | null = null;
  private undoState: UndoState = {
    canUndo: false,
    canRedo: false,
    nextUndoLabel: null,
    nextRedoLabel: null,
  };
  private readonly viewFilterHud: HTMLElement;
  private readonly viewFilterText: HTMLElement;
  private readonly giantShotHud: HTMLElement;
  private readonly giantShotLabel: HTMLElement;
  private readonly giantShotFill: HTMLElement;
  private giantShotTimer: ReturnType<typeof setTimeout> | null = null;
  private giantScreenshotBusy = false;
  private viewVisibility: ViewVisibility = defaultViewVisibility();
  private cutAwayInitialized = false;
  private readonly objective: HTMLElement;
  readonly parkNotices = element('div', 'park-notices');
  private readonly hints: ControlHint;
  private readonly controllers = new Map<string, WindowController>();
  private news = new NewsTracker();
  private readonly messages = new MessageQueue<NewsItem>();
  private readonly ctx: UiContext;
  private paused = false;
  private tool: ToolMode = 'select';
  private alternate = false;
  private patrolStaffId: number | null = null;
  /** Track piece the player clicked to open each ride window, by ride id. */
  private readonly clickedPieces = new Map<number, number>();
  private selectedGuest: GuestSelection | null = null;
  /** The speed the player chose. The sim runs at `speed`, which building can cap lower. */
  private requestedSpeed: GameSpeed = 1;
  private speed = 1;
  private readonly speedGroup: HTMLElement;
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly speedNote: HTMLElement;
  private nextViewportId = 1;
  private readonly inspectionViews = new InspectionViewportRenderer();
  private latestSnapshot: Snapshot | null = null;
  private zooSnapshot: Snapshot | null = null;
  private zooFeedbackSeq = 0;
  readonly zooOverlay = { enabled: false };
  readonly zooTools: ZooToolSettings = {
    barrierId: null,
    gate: 'closed',
    material: LandMaterial.SavannaGrass,
    removeBarrier: false,
  };

  constructor(
    private readonly parent: HTMLElement,
    private readonly windows: WindowManager,
    private readonly actions: GameUIActions,
  ) {
    this.ctx = {
      windows,
      actions: {
        ...actions,
        setPatrolStaff: (staffId) => {
          this.patrolStaffId = staffId;
          actions.setPatrolStaff(staffId);
        },
        setAlternate: (on) => {
          this.alternate = on;
          actions.setAlternate(on);
        },
      },
      alternate: () => this.alternate,
      selectedGuest: () => this.selectedGuest,
      openRide: (id, pieceId) => this.openRide(id, pieceId),
      clickedTrackPiece: (id) => this.clickedPieces.get(id),
      openGuest: (id) => this.openWindow(`guest-${id}`),
      openWorker: (id) => this.openWindow(`worker-${id}`),
      openWindow: (id) => this.openWindow(id),
      chooseTool: (tool) => this.chooseTool(tool),
      currentTool: () => this.tool,
      currentSpeed: () => this.speed as GameSpeed,
      setSpeed: (speed) => this.setSpeed(speed),
    };
    this.status = element('output', 'tool-status');
    this.zeroClearanceBadge = element('button', 'zero-clearance-badge', 'ZERO CLEARANCE');
    this.zeroClearanceBadge.type = 'button';
    this.zeroClearanceBadge.title = 'Zero Clearance is active — click to open Creative & Cheats';
    this.zeroClearanceBadge.setAttribute('aria-label', 'Zero Clearance active');
    this.zeroClearanceBadge.hidden = true;
    this.zeroClearanceBadge.addEventListener('click', () => this.openWindow('cheats'));
    this.undoToast = element('div', 'undo-toast');
    this.undoToast.setAttribute('role', 'status');
    this.undoToast.setAttribute('aria-live', 'polite');
    this.undoToast.hidden = true;

    this.viewFilterHud = element('div', 'view-filter-hud');
    this.viewFilterHud.setAttribute('role', 'status');
    this.viewFilterHud.setAttribute('aria-label', 'Active view filters');
    this.viewFilterHud.hidden = true;
    const filterOpenBtn = button('', () => this.openWindow('view'), 'view-filter-hud-open');
    filterOpenBtn.append(icon('view', 16));
    this.viewFilterText = element('span', 'view-filter-hud-text');
    filterOpenBtn.append(this.viewFilterText);
    const filterResetBtn = button(
      'Reset',
      () => this.resetAllViewToggles(),
      'view-filter-hud-reset',
    );
    filterResetBtn.setAttribute('aria-label', 'Reset active view filters');
    this.viewFilterHud.append(filterOpenBtn, filterResetBtn);

    this.giantShotHud = element('div', 'giant-shot-hud');
    this.giantShotHud.setAttribute('role', 'status');
    this.giantShotHud.setAttribute('aria-live', 'polite');
    this.giantShotHud.hidden = true;
    this.giantShotLabel = element('span', 'giant-shot-hud-label');
    const barTrack = element('div', 'giant-shot-hud-track');
    this.giantShotFill = element('div', 'giant-shot-hud-fill');
    barTrack.append(this.giantShotFill);
    this.giantShotHud.append(this.giantShotLabel, barTrack);

    this.objective = element('div', 'objective-strip');
    this.objective.hidden = true;

    const open = (id: string) => () => this.toggleWindow(id);
    this.speedGroup = element('div', 'toolbar-speed');
    this.speedGroup.setAttribute('role', 'group');
    this.speedGroup.setAttribute('aria-label', 'Game speed');
    this.speedNote = element(
      'span',
      'toolbar-speed-note',
      `Max ${BUILD_SPEED_CAP}× while building`,
    );
    for (const speed of GAME_SPEEDS) {
      const b = element(
        'button',
        speed >= 8
          ? 'toolbar-button toolbar-speed-button toolbar-speed-hyper'
          : 'toolbar-button toolbar-speed-button',
      );
      const speedIcon =
        speed === 1 ? 'play' : speed === 2 ? 'fastForwardDouble' : 'fastForwardTriple';
      b.append(icon(speedIcon), element('span', 'toolbar-speed-label', `${speed}×`));
      b.type = 'button';
      b.title =
        speed <= 8
          ? `Game speed ${speedLabel(speed)} (key ${speed})`
          : `Game speed ${speedLabel(speed)}`;
      b.setAttribute('aria-label', `Game speed ${speed}×`);
      b.addEventListener('click', () => this.setSpeed(speed));
      this.speedButtons.set(speed, b);
      this.speedGroup.append(b);
    }
    this.speedGroup.append(this.speedNote);
    const handlers: Record<string, () => void> = {
      pause: () => this.togglePause(),
      'zoom-out': () => actions.zoom(-1),
      'zoom-in': () => actions.zoom(1),
      'rotate-clockwise': () => actions.rotate(1),
      'rotate-anticlockwise': () => actions.rotate(-1),
      multiplayer: () => actions.openMultiplayer?.(),
      'save-load': () => actions.openMenu(),
    };
    const item = (id: string): ToolbarItem => {
      const spec = toolbarButtonSpec(id);
      return {
        id,
        icon: spec.icon,
        label: spec.label,
        caption: id === 'zoo' ? 'Zoo' : undefined,
        tooltip: toolbarTooltip(spec),
        onClick: handlers[id] ?? open(spec.windowId ?? id),
      };
    };
    const left: ToolbarItem[] = [
      item('pause'),
      { id: 'speed', control: this.speedGroup },
      {
        id: 'undo',
        tool: 'undo',
        iconElement: historyArrowSvg('undo'),
        label: 'Undo — Nothing to undo',
        caption: 'Undo',
        tooltip: 'Nothing to undo (Ctrl+Z)',
        disabledReason: 'Nothing to undo (Ctrl+Z)',
        onClick: () => actions.undo?.(),
      },
      {
        id: 'redo',
        tool: 'redo',
        iconElement: historyArrowSvg('redo'),
        label: 'Redo — Nothing to redo',
        caption: 'Redo',
        tooltip: 'Nothing to redo (Ctrl+Shift+Z)',
        disabledReason: 'Nothing to redo (Ctrl+Shift+Z)',
        onClick: () => actions.redo?.(),
      },
      ...['options', 'zoom-out', 'zoom-in', 'rotate-clockwise', 'rotate-anticlockwise'].map(item),
      item('view'),
      item('map'),
      item('tile-inspector'),
      item('cheats'),
    ];
    const right: ToolbarItem[] = [
      'clear',
      'land',
      'water',
      'scenery',
      'paths',
      'ride-select',
      'finance',
      'ride-list',
      'zoo',
      'research',
      'park',
      'staff',
      'guests',
      'news',
      ...(actions.openMultiplayer ? ['multiplayer'] : []),
      'save-load',
    ].map(item);
    this.hints = new ControlHint(parent);
    this.toolbar = new Toolbar(parent, left, right, this.hints);
    this.statusBar = new StatusBar(
      parent,
      {
        openFinance: () => this.openWindow('finance'),
        openGuests: () => this.openWindow('guests'),
        openPark: () => this.openWindow('park'),
        openNews: () => this.openWindow('news'),
        followNews: (item) => this.followNews(item),
        dismissMessage: () => this.dismissMessage(),
        cycleLighting: () => this.cycleLightingPreset(),
      },
      this.hints,
    );
    this.parkNotices.append(this.objective);
    parent.append(
      this.status,
      this.zeroClearanceBadge,
      this.undoToast,
      this.viewFilterHud,
      this.giantShotHud,
      this.parkNotices,
    );
    this.statusBar.setMessage(null);
    this.chooseTool('select');
    this.syncViewFilterIndicators();
    this.syncLightingControls();
    this.refreshUndoButtons();
  }

  update(
    snapshot: Snapshot | null,
    stats: Stats | null,
    selectedGuest: GuestSelection | null,
  ): void {
    this.latestSnapshot = snapshot;
    this.selectedGuest = selectedGuest;
    this.updateZoo(snapshot);
    const lines = snapshot
      ? objectiveLines(snapshot.scenario, snapshot.park.loan, snapshot.tick)
      : [];
    this.objective.hidden = lines.length === 0;
    const parkName = this.actions.parkName?.();
    const objectiveText =
      lines.length > 0 && parkName
        ? [`${parkName} · ${lines[0]}`, ...lines.slice(1)].join('\n')
        : lines.join('\n');
    if (this.objective.textContent !== objectiveText) this.objective.textContent = objectiveText;
    const now = performance.now();
    if (snapshot) {
      const fresh = filterMessages(this.news.observe(snapshot), this.actions.messageFilter());
      for (const item of fresh) this.messages.enqueue(item, now);
      if (fresh.length > 0) this.actions.playUiSound('news');
    }
    this.statusBar.setMessage(this.messages.current(now));
    this.statusBar.update(snapshot, stats);
    this.statusBar.setLightingPreset(this.currentLightingPreset());

    const viewports: InspectionViewport[] = [];
    for (const [id, controller] of this.controllers) {
      if (!this.windows.get(id)) {
        this.controllers.delete(id);
        continue;
      }
      controller.update(snapshot, stats);
      if (controller.viewport?.root.isConnected) viewports.push(controller.viewport);
    }
    this.inspectionViews.update(viewports, snapshot, this.actions, now);
    const zcActive = snapshot?.cheats?.zeroClearance === true;
    this.zeroClearanceBadge.hidden = !zcActive;
    this.toolbar.setBadge(
      'cheats',
      zcActive ? 'warn' : 'idle',
      zcActive ? 'Creative & Cheats (Zero Clearance ACTIVE)' : 'Creative & Cheats',
    );
    for (const button of this.toolbarWindowIds())
      this.toolbar.setPressed(button, !!this.windows.get(button));
  }

  private updateZoo(snapshot: Snapshot | null): void {
    const enabled = snapshot?.scenario.zooEnabled === true;
    const previous = this.zooSnapshot;
    this.zooSnapshot = enabled ? snapshot : null;
    if (!enabled && previous) {
      this.zooOverlay.enabled = false;
      for (const id of this.windows.ids()) if (isZooWindow(id)) this.windows.close(id);
    }
    const feedback = this.zooSnapshot?.feedback;
    if (!feedback || feedback.seq === this.zooFeedbackSeq) return;
    this.zooFeedbackSeq = feedback.seq;
    if (feedback.domain !== FeedbackDomain.Zoo) return;
    const messages: Partial<Record<number, string>> = {
      [ZooResult.Ok]: feedback.detail || 'Zoo action completed.',
      [ZooResult.ResearchRequired]: 'Research this zoo item before using it.',
      [ZooResult.Disabled]: 'Zoo tools are disabled in this park.',
      [ZooResult.NotImplemented]: 'This zoo action is unavailable.',
      [ZooResult.PaintRefused]: feedback.detail || 'The biome brush could not paint that area.',
      [ZooResult.Invalid]: feedback.detail || 'That zoo action is invalid.',
      [ZooResult.NotOwned]: 'The park does not have construction rights there.',
      [ZooResult.Blocked]: feedback.detail
        ? `Barrier placement is blocked by ${feedback.detail}.`
        : 'The map edge is blocked.',
      [ZooResult.InsufficientFunds]: 'Insufficient park funds.',
      [ZooResult.HeightLimit]: feedback.detail || 'The barrier would exceed the height limit.',
      [AnimalResult.ExhibitUnavailable]:
        feedback.detail || 'Choose a closed exhibit with dry land for the animal.',
      [AnimalResult.ExhibitFull]: feedback.detail || 'The exhibit needs more room for this animal.',
      [AnimalResult.InsufficientFunds]: 'Insufficient park funds for this animal.',
      [AnimalResult.WalkThroughPredatorBlocked]:
        feedback.detail || 'Predators cannot live in a Walk-Through Exhibit.',
      [AnimalResult.ReleaseNotEligible]:
        feedback.detail || 'Only healthy, high-welfare adult animals can be released to the wild.',
    };
    this.setToolStatus(messages[feedback.code] || feedback.detail || 'Zoo action refused.');
    if (feedback.code !== ZooResult.Ok || (this.tool !== 'zoo-barrier' && this.tool !== 'zoo-gate'))
      return;
    const previousExhibits = zooView(previous)?.exhibits ?? [];
    const enclosed = zooView(snapshot)?.exhibits.find(
      ({ id, open }) =>
        !open && !previousExhibits.some((exhibit) => exhibit.id === id && !exhibit.open),
    );
    if (enclosed) {
      this.chooseTool('zoo-inspect');
      this.openWindow(`exhibit-${enclosed.id}`);
    }
  }

  /** Switches tools as if the player had pressed the toolbar button. */
  selectTool(tool: ToolMode, keepRidePicker = false): void {
    if (tool === 'ride')
      this.closeConstruction(keepRidePicker || this.windows.mobile ? 'ride-select' : undefined);
    this.chooseTool(tool);
  }

  /** Collapses any expanded mobile build/tool sheet so park canvas interaction is unobstructed. */
  collapseForPlacement(exclude?: ReadonlySet<string>): void {
    this.windows.collapseForPlacement(exclude);
  }

  get selectedTool(): ToolMode {
    return this.tool;
  }

  setToolStatus(message: string): void {
    this.status.textContent = message;
  }

  /** Shows crisp non-intrusive status and floating toast feedback for Undo / Redo actions. */
  showUndoFeedback(message: string, ok: boolean): void {
    this.setToolStatus(message);
    this.undoToast.textContent = message;
    this.undoToast.dataset.ok = String(ok);
    this.undoToast.hidden = false;
    this.undoToast.classList.remove('is-fading');
    if (this.undoToastTimer !== null) clearTimeout(this.undoToastTimer);
    this.undoToastTimer = setTimeout(() => {
      this.undoToast.classList.add('is-fading');
      this.undoToastTimer = setTimeout(() => {
        this.undoToast.hidden = true;
        this.undoToast.classList.remove('is-fading');
        this.undoToastTimer = null;
      }, 240);
    }, 2200);
  }

  /** Syncs the HUD toolbar Undo & Redo buttons with live worker history stack state. */
  syncUndoState(state: UndoState): void {
    this.undoState = {
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      nextUndoLabel: state.nextUndoLabel,
      nextRedoLabel: state.nextRedoLabel,
    };
    this.refreshUndoButtons();
  }

  private refreshUndoButtons(): void {
    const allowed = this.actions.canUseUndoRedo?.() !== false;
    const canUndo = allowed && this.undoState.canUndo;
    const canRedo = allowed && this.undoState.canRedo;
    const undoLabel = this.undoState.nextUndoLabel;
    const redoLabel = this.undoState.nextRedoLabel;

    const undoTooltip = !allowed
      ? 'Undo is not available in multiplayer'
      : canUndo
        ? undoLabel
          ? `Undo: ${undoLabel} (Ctrl+Z)`
          : 'Undo (Ctrl+Z)'
        : 'Nothing to undo (Ctrl+Z)';
    const redoTooltip = !allowed
      ? 'Redo is not available in multiplayer'
      : canRedo
        ? redoLabel
          ? `Redo: ${redoLabel} (Ctrl+Shift+Z)`
          : 'Redo (Ctrl+Shift+Z)'
        : 'Nothing to redo (Ctrl+Shift+Z)';

    this.toolbar.setActionState('undo', canUndo, {
      tooltip: undoTooltip,
      ariaLabel: canUndo
        ? undoTooltip
        : !allowed
          ? 'Undo — Not available in multiplayer'
          : 'Undo — Nothing to undo',
    });
    this.toolbar.setActionState('redo', canRedo, {
      tooltip: redoTooltip,
      ariaLabel: canRedo
        ? redoTooltip
        : !allowed
          ? 'Redo — Not available in multiplayer'
          : 'Redo — Nothing to redo',
    });
  }

  openGuestPanel(): void {
    if (this.selectedGuest) this.openWindow(`guest-${this.selectedGuest.id}`);
    else this.openWindow('guests');
  }

  /** New games open the Park window; loaded games keep an empty desktop. */
  onGameStart(openPark: boolean): void {
    this.closeAllWindows();
    this.controllers.clear();
    if (this.undoToastTimer !== null) {
      clearTimeout(this.undoToastTimer);
      this.undoToastTimer = null;
    }
    this.undoToast.hidden = true;
    this.undoToast.classList.remove('is-fading');
    this.syncUndoState({
      canUndo: false,
      canRedo: false,
      nextUndoLabel: null,
      nextRedoLabel: null,
    });
    this.selectedGuest = null;
    this.latestSnapshot = null;
    this.zooSnapshot = null;
    this.zooFeedbackSeq = 0;
    this.zooOverlay.enabled = false;
    this.zooTools.barrierId = null;
    this.zooTools.gate = 'closed';
    this.zooTools.material = LandMaterial.SavannaGrass;
    this.zooTools.removeBarrier = false;
    this.news = new NewsTracker();
    this.messages.clear();
    this.statusBar.setMessage(null);
    this.chooseTool('select');
    if (openPark) this.openWindow('park');
  }

  togglePause(): void {
    if (this.actions.canControlTime?.() === false) return;
    this.syncPaused(!this.paused);
    this.actions.setPaused(this.paused);
  }

  /** Shows the pause state without sending it, for state restored from settings. */
  syncPaused(paused: boolean): void {
    this.paused = paused;
    const pauseLabel = paused ? 'Resume' : 'Pause';
    this.toolbar.relabel(
      'pause',
      pauseLabel,
      icon(paused ? 'play' : 'pause'),
      pauseLabel,
      toolbarTooltip(toolbarButtonSpec('pause'), pauseLabel),
    );
    this.toolbar.setPressed('pause', paused);
  }

  /** Shows the speed restored from settings without sending it. */
  syncSpeed(speed: GameSpeed): void {
    this.requestedSpeed = speed;
    this.speed = speed;
    this.syncSpeedControls();
  }

  /** Sets the speed the player asked for. Choosing a speed while paused also resumes the sim. */
  setSpeed(requested: GameSpeed): void {
    if (this.actions.canControlTime?.() === false) return;
    this.requestedSpeed = requested;
    if (this.paused) this.togglePause();
    this.applySpeed();
  }

  private stepSpeed(direction: 1 | -1): void {
    const index = GAME_SPEEDS.indexOf(this.requestedSpeed);
    const next = Math.max(0, Math.min(GAME_SPEEDS.length - 1, index + direction));
    this.setSpeed(GAME_SPEEDS[next]);
  }

  /** Applies the requested speed, capped while track is being built, and refreshes every speed control. */
  private applySpeed(): void {
    const effective = effectiveGameSpeed(this.requestedSpeed, this.tool === 'track');
    if (effective !== this.speed) {
      this.speed = effective;
      this.actions.setSpeed(effective);
    }
    this.syncSpeedControls();
  }

  private syncSpeedControls(): void {
    const capped = this.requestedSpeed !== this.speed;
    this.speedGroup.classList.toggle('capped', capped);
    this.speedNote.hidden = !capped;
    for (const [speed, b] of this.speedButtons)
      b.setAttribute('aria-pressed', String(speed === this.speed));
  }

  syncRotation(rotation: number): void {
    this.toolbar.setRotation(rotation);
  }

  /** Updates the toolbar Multiplayer button's live indicator dot and tooltip. */
  syncMultiplayer(state: 'idle' | 'live' | 'warn', tooltip = 'Multiplayer'): void {
    this.toolbar.setBadge('multiplayer', state, tooltip);
    this.refreshUndoButtons();
  }

  /** Runs a default keyboard shortcut; returns true when the key was handled. */
  handleShortcut(event: KeyLike): boolean {
    if (
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'i' &&
      (this.tool === 'scenery' || Boolean(this.windows.get('scenery')))
    ) {
      const next = !this.actions.sceneryEyedropper?.();
      if (next) this.actions.setAlternate(false);
      this.actions.setSceneryEyedropper?.(next);
      if (next) this.chooseTool('scenery');
      this.setToolStatus(
        next
          ? 'Eyedropper active — click any placed scenery, wall, roof, or prop to sample it.'
          : 'Eyedropper off.',
      );
      if (this.latestSnapshot) this.update(this.latestSnapshot, null, null);
      return true;
    }
    const action = shortcutFor(event);
    if (!action) return false;
    switch (action.type) {
      case 'closeTop':
        return this.closeTopWindow();
      case 'closeAll':
        this.closeAllWindows();
        return true;
      case 'cancel':
        if (this.actions.sceneryEyedropper?.()) {
          this.actions.setSceneryEyedropper?.(false);
          this.setToolStatus('Eyedropper cancelled.');
          return true;
        }
        this.closeConstruction();
        this.chooseTool('select');
        return true;
      case 'pause':
        this.togglePause();
        this.setToolStatus(this.paused ? 'Simulation paused.' : 'Simulation resumed.');
        return true;
      case 'speed':
        this.setSpeed(action.speed as GameSpeed);
        return true;
      case 'speedStep':
        this.stepSpeed(action.direction);
        return true;
      case 'dismissMessage':
        this.dismissMessage();
        return true;
      case 'rotate':
        this.actions.rotate(action.direction);
        return true;
      case 'rotatePiece':
        this.actions.rotatePiece();
        return true;
      case 'pathSlope':
        if (!this.windows.get('paths') || this.actions.footpath.state.mode !== 'piece')
          return false;
        this.actions.footpath.setSlope(action.slope);
        return true;
      case 'designHeight':
        return this.actions.adjustConstructionHeight(action.direction);
      case 'undergroundView':
        this.toggleUndergroundView();
        return true;
      case 'cutAwayToggle':
        this.toggleCutAwayView();
        return true;
      case 'cutAwayHeight':
        if (!this.viewVisibility.cutAwayEnabled) return false;
        this.stepCutAwayHeight(action.direction);
        return true;
      case 'zoom':
        this.actions.zoom(action.direction);
        return true;
      case 'window':
        this.toggleWindow(action.id);
        return true;
    }
  }

  openRide(rideId: number, pieceId?: number): void {
    if (pieceId === undefined) this.clickedPieces.delete(rideId);
    else this.clickedPieces.set(rideId, pieceId);
    const id = `ride-${rideId}`;
    if (this.windows.get(id)) {
      this.windows.focus(this.windows.get(id)!);
      return;
    }
    this.controllers.set(id, openRideWindow(this.ctx, rideId));
  }

  /** Opens or updates the Scenery window to select an Eyedropper-sampled scenery item. */
  applySampledScenery(item: SceneryItem, primaryColor: number, secondaryColor: number): void {
    if (!this.windows.get('scenery')) this.openWindow('scenery');
    selectSampledInSceneryWindow(
      this.windows.get('scenery')?.root,
      item,
      primaryColor,
      secondaryColor,
    );
  }

  /** Opens the compact classic-tycoon Maze Construction panel for `rideId`. */
  openMazeConstruction(rideId: number): void {
    this.controllers.set('maze-construction', openMazeWindow(this.ctx, rideId));
  }

  toggleWindow(id: string): void {
    const existing = this.windows.get(id);
    if (existing) {
      if (this.windows.mobile && existing.collapsed) {
        this.actions.playUiSound('open');
        existing.setCollapsed(false);
        return;
      }
      this.actions.playUiSound('close');
      this.windows.close(id);
    } else this.openWindow(id);
  }

  openWindow(id: string): void {
    if (isZooWindow(id) && !this.zooSnapshot) return;
    if (this.windows.get(id)) {
      this.windows.focus(this.windows.get(id)!);
      return;
    }
    this.actions.playUiSound('open');
    if (id === 'ride-select') {
      this.windows.close('ride-list');
      for (const windowId of this.windows.ids())
        if (/^ride-\d+$/.test(windowId)) this.windows.close(windowId);
    }
    if (CONSTRUCTION_WINDOWS.includes(id)) this.closeConstruction();
    const controller = this.createController(id);
    if (controller) {
      this.controllers.set(id, controller);
      if (this.latestSnapshot) controller.update(this.latestSnapshot, null);
    }
  }

  closeTopWindow(): boolean {
    let top: { id: string; z: number } | null = null;
    for (const id of this.windows.ids()) {
      const z = Number(this.windows.get(id)?.root.style.zIndex ?? 0);
      if (!top || z > top.z) top = { id, z };
    }
    if (!top) return false;
    this.actions.playUiSound('close');
    this.windows.close(top.id);
    return true;
  }

  closeAllWindows(): void {
    for (const id of this.windows.ids()) this.windows.close(id);
  }

  dispose(): void {
    this.toolbar.dispose();
    this.statusBar.dispose();
    this.hints.dispose();
    this.inspectionViews.dispose();
    if (this.undoToastTimer !== null) {
      clearTimeout(this.undoToastTimer);
      this.undoToastTimer = null;
    }
    if (this.giantShotTimer !== null) {
      clearTimeout(this.giantShotTimer);
      this.giantShotTimer = null;
    }
    this.status.remove();
    this.zeroClearanceBadge.remove();
    this.undoToast.remove();
    this.viewFilterHud.remove();
    this.giantShotHud.remove();
    this.parkNotices.remove();
    this.windows.dispose();
    this.controllers.clear();
  }

  private toolbarWindowIds(): string[] {
    return [
      'options',
      'view',
      'map',
      'tile-inspector',
      'clear',
      'land',
      'water',
      'scenery',
      'paths',
      'ride-select',
      'finance',
      'research',
      'ride-list',
      'park',
      'staff',
      'guests',
      'news',
      'zoo',
      'cheats',
    ];
  }

  private closeConstruction(except?: string): void {
    for (const id of [...CONSTRUCTION_WINDOWS, 'construction']) {
      if (id !== except) this.windows.close(id);
    }
  }

  private dismissMessage(): void {
    this.messages.dismiss(performance.now());
    this.statusBar.setMessage(this.messages.current(performance.now()));
  }

  private followNews(item: NewsItem): void {
    if (item.target) this.actions.locate(item.target.x, item.target.y);
    if (item.target?.rideId !== undefined) this.openRide(item.target.rideId);
    if (item.target?.animalId !== undefined) this.openWindow(`animal-${item.target.animalId}`);
  }

  private createController(id: string): WindowController | null {
    if (id === 'zoo') return openZooTools(this.ctx, this.zooTools, this.zooOverlay);
    const buy = /^buy-animal(?:-(\d+))?$/.exec(id);
    if (buy) {
      if (isZooTool(this.tool)) this.chooseTool('zoo-inspect');
      return openBuyAnimal(this.ctx, id, buy[1] === undefined ? undefined : Number(buy[1]));
    }
    const exhibitId = /^exhibit-(\d+)$/.exec(id)?.[1];
    if (exhibitId !== undefined)
      return openExhibit(
        this.ctx,
        Number(exhibitId),
        zooView(this.zooSnapshot)?.exhibits.find(({ id }) => id === Number(exhibitId)),
      );
    const animalId = /^animal-(\d+)$/.exec(id)?.[1];
    if (animalId !== undefined) return openAnimal(this.ctx, Number(animalId));
    const talkTile = /^keeper-talk-(\d+)$/.exec(id)?.[1];
    if (talkTile !== undefined) return openKeeperTalk(this.ctx, Number(talkTile));
    const marineShowTile = /^marine-show-(\d+)$/.exec(id)?.[1];
    if (marineShowTile !== undefined) return openMarineShow(this.ctx, Number(marineShowTile));
    const guestId = /^guest-(\d+)$/.exec(id)?.[1];
    if (guestId !== undefined) return openIndividualGuestWindow(this.ctx, Number(guestId));
    const workerId = /^worker-(\d+)$/.exec(id)?.[1];
    if (workerId !== undefined)
      return openWorkerWindow(this.ctx, Number(workerId), (staffId, order, enabled) =>
        this.actions.command({ type: 'setStaffOrder', staffId, order, enabled }),
      );
    if (/^viewport-\d+$/.test(id)) return openViewportWindow(this.ctx, id);
    switch (id) {
      case 'land':
        return openLandWindow(this.ctx);
      case 'water':
        return openWaterWindow(this.ctx);
      case 'scenery':
        return openToolWindow(this.ctx, SCENERY_WINDOW);
      case 'area-blueprints':
        return openAreaBlueprintsWindow(this.ctx);
      case 'habitat-features':
        return openToolWindow(this.ctx, HABITAT_FEATURES_WINDOW);
      case 'zoo-viewing':
        return openToolWindow(this.ctx, ZOO_VIEWING_WINDOW);
      case 'paths':
        return openPathWindow(this.ctx);
      case 'clear':
        return openClearWindow(this.ctx);
      case 'ride-select':
        this.chooseTool('select');
        return openRideSelect(this.ctx);
      case 'ride-list':
        return openRideList(this.ctx);
      case 'park':
        return openParkWindow(this.ctx);
      case 'land-rights':
        return openLandRightsWindow(this.ctx);
      case 'finance':
        return openFinanceWindow(this.ctx);
      case 'research':
        return openResearchWindow(this.ctx);
      case 'staff':
        return openStaffWindow(this.ctx);
      case 'guests':
        return openGuestWindow(this.ctx);
      case 'map':
        return openMapWindow(this.ctx);
      case 'tile-inspector':
        return openTileInspectorWindow(this.ctx);
      case 'news':
        return openNewsWindow(this.ctx, {
          history: () => filterMessages(this.news.history, this.actions.messageFilter()),
          follow: (item) => this.followNews(item),
          dismiss: (id) => {
            this.news.remove(id);
            this.messages.remove(id, performance.now());
            this.statusBar.setMessage(this.messages.current(performance.now()));
          },
          clearAll: () => {
            this.news.clear();
            this.messages.clear();
            this.statusBar.setMessage(null);
          },
        });
      case 'options':
        return this.openOptions();
      case 'cheats':
        return openCheatsWindow(this.ctx);
      case 'view':
        return openViewWindow(this.ctx, {
          getVisibility: () => this.viewVisibility,
          setVisibility: (patch) => this.updateViewVisibility(patch),
          toggleCutAway: () => this.toggleCutAwayView(),
          stepCutAwayHeight: (delta) => this.stepCutAwayHeight(delta),
          getUndergroundView: () => displayOptionEnabled('underground-view'),
          toggleUndergroundView: () => this.toggleUndergroundView(),
          toggleUndergroundInsidePreset: () => this.toggleUndergroundInsidePreset(),
          resetAllViewToggles: () => this.resetAllViewToggles(),
          getLightingPreset: () => this.currentLightingPreset(),
          setLightingPreset: (preset) => this.chooseLightingPreset(preset),
          getPerformanceOverlay: () => this.parent.classList.contains('hud-visible'),
          togglePerformanceOverlay: () =>
            this.setPerformanceOverlay(!this.parent.classList.contains('hud-visible')),
          openNewViewport: () => {
            this.openWindow(`viewport-${this.nextViewportId++}`);
          },
          openTileInspector: () => {
            this.openWindow('tile-inspector');
          },
          captureGiantScreenshot: () => {
            void this.actions.captureGiantScreenshot?.();
          },
          getGiantScreenshotBusy: () => this.giantScreenshotBusy,
        });
      default:
        return null;
    }
  }

  private openOptions(): WindowController {
    const { window: win, created } = this.windows.open({
      id: 'options',
      title: 'Options',
      kind: 'tool',
      width: 332,
      tabs: OPTIONS_TABS,
    });
    const speeds = new Map<number, HTMLButtonElement>();
    if (created) {
      const gamePane = win.pane('game');
      gamePane.append(button('Save, load and quit…', () => this.actions.openMenu(), 'ui-button'));
      if (this.actions.openMultiplayer) {
        const multiplayer = button(
          'Multiplayer',
          () => this.actions.openMultiplayer?.(),
          'ui-button button-with-icon',
        );
        multiplayer.prepend(icon('multiplayer', 16));
        gamePane.append(multiplayer);
      }
      const cheatsBtn = button(
        'Creative & Cheats…',
        () => this.openWindow('cheats'),
        'ui-button button-with-icon',
      );
      cheatsBtn.prepend(icon('cheats', 16));
      gamePane.append(cheatsBtn);
      gamePane.append(element('p', 'ui-help', 'Game speed'));
      const row = element('div', 'button-row');
      for (const speed of GAME_SPEEDS) {
        const b = button(speedLabel(speed), () => this.setSpeed(speed), 'ui-button');
        speeds.set(speed, b);
        row.append(b);
      }
      gamePane.append(row);
      if (import.meta.env.DEV) {
        gamePane.append(
          element('p', 'ui-help', 'Development'),
          button('Guests +1,000', () => this.actions.spawnGuests(), 'ui-button'),
        );
      }
      const soundPane = win.pane('sound');
      soundPane.append(
        this.audioRange('Master volume', 'masterVolume'),
        this.audioRange('Music volume', 'musicVolume'),
        this.audioRange('SFX volume', 'sfxVolume'),
        this.audioRange('Ambience volume', 'ambienceVolume'),
        this.audioMusicToggle(),
        this.audioParkMusicToggle(),
        this.audioMute(),
      );
      const messagesPane = win.pane('messages');
      messagesPane.append(
        element('p', 'ui-help', 'Choose which kinds of message appear on the ticker'),
        this.messageToggle('award', 'Awards'),
        this.messageToggle('ride', 'Ride messages (openings, breakdowns, repairs)'),
        this.messageToggle('park', 'Park messages (weather, objectives, lost guests)'),
        this.messageToggle('guest', 'Guest milestones'),
      );
      const displayPane = win.pane('display');
      const rendererCanvas = this.parent.querySelector<HTMLCanvasElement>('#game');
      const rendererName = rendererCanvas?.getContext('webgl2') ? 'WebGL2' : 'Canvas2D';
      const rendererRow = element('div', 'stat-row');
      rendererRow.append(
        element('span', 'stat-label', 'Active renderer'),
        element('span', 'stat-value', rendererName),
      );
      displayPane.append(
        rendererRow,
        element('p', 'ui-help', 'View and display options'),
        this.optionToggle('Height labels', 'height-labels'),
        this.optionToggle('Gridlines', 'gridlines'),
        this.optionToggle('Underground view (U)', 'underground-view', () =>
          this.syncUndergroundControls(),
        ),
        this.optionToggle('Construction marker', 'construction-marker'),
        this.optionToggle('Day and night', 'day-night-cycle', (enabled) => {
          setLightingPreset(enabled ? 'auto' : 'day');
          this.syncLightingControls();
        }),
        this.optionToggle('Lamp lighting', 'lamp-lighting'),
        this.optionToggle('Reduce resolution when slow', 'reduce-resolution-when-slow'),
        this.optionToggle('Performance overlay', 'performance-overlay', (on) =>
          this.setPerformanceOverlay(on),
        ),
      );
      const controlsPane = win.pane('controls');
      const shortcutGroup = (title: string, rows: ReadonlyArray<readonly [string, string]>) => {
        const group = element('div', 'shortcut-group');
        group.append(element('h4', 'shortcut-heading', title));
        const list = element('ul', 'shortcut-list');
        for (const [keys, desc] of rows) {
          const item = element('li', 'shortcut-row');
          const kbd = element('kbd', 'shortcut-key', keys);
          const sep = document.createTextNode(' ');
          item.append(kbd, sep, element('span', 'shortcut-desc', desc));
          list.append(item);
        }
        group.append(list);
        return group;
      };
      controlsPane.append(
        shortcutGroup('Camera & View', [
          ['WASD / Arrows', 'Pan camera'],
          ['Z / X', 'Rotate camera right / left'],
          ['PgUp / PgDn', 'Zoom out / in'],
          ['C', 'Toggle Cut-Away View'],
          [', / .', 'Lower / raise Cut-Away height'],
          ['U', 'Toggle underground view'],
          ['Ctrl+S', 'Save viewport screenshot'],
          ['Ctrl+Shift+S', 'Giant Park Screenshot (full map PNG)'],
        ]),
        shortcutGroup('Simulation & Windows', [
          ['Space', 'Pause or resume'],
          ['1 / 2 / 4 / 8', 'Set game speed (+ / - up to 16×)'],
          ['Esc', 'Cancel active tool'],
          ['Backspace', 'Close top window (Shift closes all)'],
          ['Q', 'dismisses the current message'],
        ]),
        shortcutGroup('Building & Management', [
          ['Ctrl+Z / Cmd+Z', 'Undo last edit (Ctrl+Shift+Z / Ctrl+Y redoes)'],
          ['F1 – F5', 'Land · Water · Scenery · Paths · New ride'],
          ['F / N / I / P', 'Finances · Research · Rides · Park'],
          ['G / H / M / K', 'Guests · Staff · Messages · Map'],
          ['R', 'Rotate ride, design, stall, wall or scenery'],
          ['Shift + Move', 'Scenery: lock tile & adjust elevation'],
          ['Ctrl / Cmd', 'Scenery: copy hovered element height'],
          ['I (in Scenery)', 'Toggle Scenery Eyedropper'],
          ['Shift+PgUp/Dn', 'Raise or lower saved design'],
          ['[  \\  ]', 'Path piece slope: down · level · up'],
          ['B / Del / L / V', 'Track: build · demolish · chain · bank'],
        ]),
      );
    }
    return {
      update: () => {
        for (const [speed, b] of speeds)
          b.setAttribute('aria-pressed', String(speed === this.speed));
      },
    };
  }

  getViewVisibility(): ViewVisibility {
    return cloneViewVisibility(this.viewVisibility);
  }

  updateViewVisibility(patch: Partial<ViewVisibility>): void {
    const next: ViewVisibility = {
      ...this.viewVisibility,
      ...patch,
      cutAwayHeight: clampCutAwayHeight(patch.cutAwayHeight ?? this.viewVisibility.cutAwayHeight),
    };
    if (patch.cutAwayHeight !== undefined) this.cutAwayInitialized = true;
    this.viewVisibility = next;
    this.actions.setViewVisibility?.(cloneViewVisibility(next));
    this.syncViewFilterIndicators();
    this.controllers.get('view')?.update(null, null);
  }

  toggleCutAwayView(): void {
    const enabling = !this.viewVisibility.cutAwayEnabled;
    let height = this.viewVisibility.cutAwayHeight;
    if (enabling && !this.cutAwayInitialized) {
      height = defaultCutAwayHeightForMap(this.actions.map());
      this.cutAwayInitialized = true;
    }
    this.updateViewVisibility({ cutAwayEnabled: enabling, cutAwayHeight: height });
    this.setToolStatus(enabling ? `Cut-Away View ON (H = ${height}).` : 'Cut-Away View OFF.');
  }

  stepCutAwayHeight(delta: number): void {
    const nextHeight = clampCutAwayHeight(this.viewVisibility.cutAwayHeight + delta);
    this.cutAwayInitialized = true;
    this.updateViewVisibility({ cutAwayEnabled: true, cutAwayHeight: nextHeight });
    this.setToolStatus(`Cut-Away height: H = ${nextHeight}.`);
  }

  toggleUndergroundInsidePreset(): void {
    const underground = displayOptionEnabled('underground-view');
    const active = underground && this.viewVisibility.cutAwayEnabled;
    if (active) {
      setDisplayOption('underground-view', false);
      this.updateViewVisibility({ cutAwayEnabled: false });
      this.syncUndergroundControls();
      this.setToolStatus('Underground / Inside View OFF.');
      return;
    }
    let height = this.viewVisibility.cutAwayHeight;
    if (!this.cutAwayInitialized) {
      height = defaultCutAwayHeightForMap(this.actions.map());
      this.cutAwayInitialized = true;
    }
    setDisplayOption('underground-view', true);
    this.updateViewVisibility({ cutAwayEnabled: true, cutAwayHeight: height });
    this.syncUndergroundControls();
    this.setToolStatus(`Underground / Inside View ON (H = ${height}).`);
  }

  resetAllViewToggles(silent = false): void {
    const height = this.viewVisibility.cutAwayHeight;
    setDisplayOption('underground-view', false);
    this.viewVisibility = { ...defaultViewVisibility(), cutAwayHeight: height };
    this.actions.setViewVisibility?.(cloneViewVisibility(this.viewVisibility));
    this.syncUndergroundControls();
    this.controllers.get('view')?.update(null, null);
    if (!silent) this.setToolStatus('All view filters reset.');
  }

  setGiantScreenshotProgress(progress: GiantScreenshotProgress | null, doneMessage?: string): void {
    if (this.giantShotTimer !== null) {
      clearTimeout(this.giantShotTimer);
      this.giantShotTimer = null;
    }
    if (progress) {
      this.giantScreenshotBusy = true;
      this.giantShotHud.hidden = false;
      this.giantShotHud.classList.remove('done');
      this.giantShotLabel.textContent =
        progress.phase === 'encoding'
          ? 'Encoding giant park PNG…'
          : `Capturing giant screenshot… ${progress.completed}/${progress.total} tiles (${progress.percent}%)`;
      this.giantShotFill.style.width = `${Math.max(4, Math.min(100, progress.percent))}%`;
      this.controllers.get('view')?.update(null, null);
      return;
    }
    this.giantScreenshotBusy = false;
    this.controllers.get('view')?.update(null, null);
    if (doneMessage) {
      this.giantShotHud.hidden = false;
      this.giantShotHud.classList.add('done');
      this.giantShotLabel.textContent = doneMessage;
      this.giantShotFill.style.width = '100%';
      this.giantShotTimer = setTimeout(() => {
        this.giantShotHud.hidden = true;
        this.giantShotHud.classList.remove('done');
        this.giantShotTimer = null;
      }, 2800);
    } else {
      this.giantShotHud.hidden = true;
    }
  }

  private syncViewFilterIndicators(): void {
    const underground = displayOptionEnabled('underground-view');
    const summaries = activeViewFilterSummaries(this.viewVisibility, underground);
    const count = summaries.length;
    const baseSpec = toolbarButtonSpec('view');
    const tooltip =
      count > 0 ? `${baseSpec.label} — Active: ${summaries.join(', ')}` : toolbarTooltip(baseSpec);
    this.toolbar.setBadge('view', count > 0 ? 'warn' : 'idle', tooltip, count);
    this.viewFilterHud.hidden = count === 0;
    if (count > 0) {
      this.viewFilterText.textContent =
        count <= 2 ? summaries.join(' · ') : `${summaries[0]} +${count - 1} filters`;
      this.viewFilterHud.title = summaries.join(', ');
    }
  }

  private toggleUndergroundView(): void {
    setDisplayOption('underground-view', !displayOptionEnabled('underground-view'));
    this.syncUndergroundControls();
  }

  private setPerformanceOverlay(on: boolean): void {
    setDisplayOption('performance-overlay', on);
    this.parent.classList.toggle('hud-visible', on);
    for (const control of this.parent.querySelectorAll('.performance-overlay-toggle'))
      control.setAttribute('aria-pressed', String(on));
    for (const input of this.parent.querySelectorAll<HTMLInputElement>(
      'input[data-option="performance-overlay"]',
    ))
      input.checked = on;
  }

  private syncUndergroundControls(): void {
    const on = displayOptionEnabled('underground-view');
    for (const input of this.parent.querySelectorAll<HTMLInputElement>(
      'input[data-option="underground-view"]',
    ))
      input.checked = on;
    this.syncViewFilterIndicators();
    this.controllers.get('view')?.update(null, null);
  }

  private currentLightingPreset(): LightingPreset {
    const cheatFreeze = this.latestSnapshot?.cheats?.timeOfDayFreeze ?? TimeOfDayFreeze.None;
    return resolveCameraLighting(cheatFreeze).preset;
  }

  private chooseLightingPreset(preset: LightingPreset): void {
    setLightingPreset(preset);
    if (
      this.latestSnapshot?.cheats?.timeOfDayFreeze !== undefined &&
      this.latestSnapshot.cheats.timeOfDayFreeze !== TimeOfDayFreeze.None &&
      this.actions.canUseCheats?.() !== false
    ) {
      this.actions.command({
        type: 'cheat',
        action: { type: 'setTimeOfDayFreeze', mode: TimeOfDayFreeze.None },
      });
    }
    this.syncLightingControls();
    this.setToolStatus(`Lighting: ${lightingPresetLabel(preset)}.`);
  }

  private cycleLightingPreset(): void {
    this.chooseLightingPreset(nextLightingPreset(this.currentLightingPreset()));
  }

  private syncLightingControls(): void {
    const preset = this.currentLightingPreset();
    this.statusBar.setLightingPreset(preset);
    const cycleOn = displayOptionEnabled('day-night-cycle');
    for (const input of this.parent.querySelectorAll<HTMLInputElement>(
      'input[data-option="day-night-cycle"]',
    ))
      input.checked = cycleOn;
    this.controllers.get('view')?.update(null, null);
  }

  private optionToggle(
    labelText: string,
    key: string,
    onChange?: (enabled: boolean) => void,
    unavailableReason?: string,
  ): HTMLLabelElement {
    const label = element('label', 'check-row');
    const input = element('input');
    input.type = 'checkbox';
    if (unavailableReason) {
      input.disabled = true;
      input.title = unavailableReason;
      label.title = unavailableReason;
    }
    input.dataset.option = key;
    input.checked = displayOptionEnabled(key as DisplayOption);
    input.addEventListener('change', () => {
      localStorage.setItem(`opencoaster-option-${key}`, String(input.checked));
      onChange?.(input.checked);
    });
    label.append(input, element('span', '', labelText));
    return label;
  }

  private audioRange(labelText: string, key: AudioVolume): HTMLLabelElement {
    const row = element('label', 'audio-volume');
    const input = element('input');
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.05';
    input.value = String(this.actions.audioSettings()[key]);
    input.setAttribute('aria-label', labelText);
    const percent = element('span', '', `${Math.round(Number(input.value) * 100)}%`);
    percent.setAttribute('aria-hidden', 'true');
    input.addEventListener('input', () => {
      const level = Number(input.value);
      percent.textContent = `${Math.round(level * 100)}%`;
      this.actions.setAudioSettings({ [key]: level });
    });
    row.append(element('span', '', labelText), input, percent);
    return row;
  }

  private messageToggle(category: MessageCategory, labelText: string): HTMLLabelElement {
    const label = element('label', 'check-row');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = this.actions.messageFilter()[category];
    input.addEventListener('change', () =>
      this.actions.setMessageFilter({ [category]: input.checked }),
    );
    label.append(input, element('span', '', labelText));
    return label;
  }

  private audioMusicToggle(): HTMLLabelElement {
    const label = element('label', 'check-row');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = this.actions.audioSettings().musicOn;
    input.setAttribute('aria-label', 'Ride music');
    input.addEventListener('change', () =>
      this.actions.setAudioSettings({ musicOn: input.checked }),
    );
    label.append(input, element('span', '', 'Ride music'));
    return label;
  }

  private audioParkMusicToggle(): HTMLLabelElement {
    const label = element('label', 'check-row');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = this.actions.audioSettings().parkMusicOn;
    input.setAttribute('aria-label', 'Park background music');
    input.addEventListener('change', () =>
      this.actions.setAudioSettings({ parkMusicOn: input.checked }),
    );
    label.append(input, element('span', '', 'Park background music'));
    return label;
  }

  private audioMute(): HTMLLabelElement {
    const label = element('label', 'check-row');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = this.actions.audioSettings().muted;
    input.setAttribute('aria-label', 'Mute audio');
    input.addEventListener('change', () => this.actions.setAudioSettings({ muted: input.checked }));
    label.append(input, element('span', '', 'Mute'));
    return label;
  }

  private chooseTool(tool: ToolMode): void {
    if ((isZooTool(tool) || tool === 'zoo-inspect') && !this.zooSnapshot) return;
    this.tool = tool;
    this.parent.classList.toggle('tool-active', tool !== 'select');
    this.actions.setTool(tool);
    this.applySpeed();
    if (tool === 'tile-inspector') {
      this.setToolStatus(
        'Tile Inspector: click any map tile to inspect and edit its stacked elements.',
      );
      return;
    }
    if (tool === 'zoo-inspect') {
      this.setToolStatus('Click inside a closed exhibit to inspect it and buy animals.');
      return;
    }
    if (tool === 'zoo-biome') {
      this.setToolStatus('Click to paint a tile or drag to paint a rectangle.');
      return;
    }
    this.status.textContent =
      tool === 'select'
        ? 'Select a guest or tile. Drag to pan; Page Up/Down or pinch to zoom.'
        : tool === 'land'
          ? 'Land tool selected. Tap to raise; use Lower (or Shift) to dig.'
          : tool === 'clear'
            ? 'Clear scenery selected. Tap to remove trees, scenery and path additions in the area.'
            : tool === 'water'
              ? 'Water tool selected. Tap to raise the water; use Lower (or Shift) to drain.'
              : tool === 'buy-land'
                ? 'Land purchase selected. Click a marked land tile to buy it.'
                : tool === 'buy-rights'
                  ? 'Construction rights selected. Click a marked tile to buy the rights.'
                  : tool === 'patrol'
                    ? `Patrol tool selected${this.patrolStaffId === null ? '' : ` for worker ${this.patrolStaffId}`}. Tap tiles to add them; use Remove tiles (or Shift) to remove.`
                    : `${TOOL_LABELS[tool]} tool selected. Tap a tile to place.`;
  }
}
