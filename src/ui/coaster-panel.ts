import { isDiagonal } from '../sim/track/track-headings';
import type { Command } from '../sim/core/commands';
import { TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import { MAX_TRACK_LEVEL } from '../sim/track/track-store';
import { acceptsCircuit, nearCircuitStart } from '../sim/track/circuit-search';
import type { CircuitPlan } from '../sim/track/circuit-search';
import type { Direction } from '../sim/track/track-types';
import { FeedbackDomain } from '../sim/core/feedback';
import { hireDockAutoDir, hireWaterSnapLevel } from '../sim/rides/boat-hire';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import type { RideTypeDef } from '../sim/rides/ride-types';
import {
  DEFAULT_LIFT_RISE_LEVELS,
  MAX_LIFT_RISE_LEVELS,
  MIN_LIFT_RISE_LEVELS,
} from '../sim/rides/observation-tower';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { RideResult } from '../sim/rides/ride-results';
import { Bank, PieceFlag, PieceMode, Slope } from '../sim/track/track-types';
import { TrackResult } from '../sim/track/track-types';
import type { TrackPieceDef } from '../sim/track/track-types';
import {
  RideFlag,
  RideInfo,
  RIDE_INFO_STRIDE,
  TRACK_LINK_STRIDE,
  decodeCursor,
} from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import type { ToolMode, TrackHeatmapUiBridge } from './ui-types';
import type { TrackHeatmapMode } from '../render/track-heatmap';
import { element as el } from './dom';
import { icon } from './icons';
import type { IconName } from './icons';
import type { UiWindow, WindowManager } from './window-manager';
import {
  BANK_LABELS,
  MODE_LABELS,
  SLOPE_LABELS,
  TURN_LABELS,
  allowedModes,
  editRefused,
  feedbackMessage,
  previewStatus,
  resolvePiece,
} from './track-tool';
import type { PieceChoice, Placement, TurnKind } from './track-tool';
import { PIECES, PIECES_BY_ID } from '../sim/track/catalog';
import { pieceExit } from '../sim/track/construction';
import { rulesAllowPiece } from '../sim/track/piece-rules';
import {
  buildPointAt,
  neighbourPiece,
  openEnds,
  resolveBuild,
  sectionPosition,
  snapshotPiece,
} from './track-selection';
import type { BuildEnd, BuildPoint, SnapshotPiece } from './track-selection';

export interface CoasterPanelActions {
  command(command: Command): void;
  previewCircuit(rideId: number): Promise<CircuitPlan | null>;
  sharedPark?(): boolean;
  selectTool(tool: ToolMode): void;
  /** Latest published snapshot; read on demand because consumed snapshots are recycled. */
  snapshot(): Snapshot | null;
  map(): PanelMap | null;
  /** Shows a line in the tool status area. */
  status(text: string): void;
  /** Brings a newly selected piece into view when windows or the screen edge hide it. */
  reveal?(pieceId: number): void;
  /** Optional track speed/G-force heatmap bridge. */
  trackHeatmap?: TrackHeatmapUiBridge;
  /** Called when the construction window closes for `rideId`. */
  onClosed?(rideId: number): void;
}

/** What the track tool would place right now, for the hover preview. */
export interface TrackGhost {
  rideType: RideType;
  piece: TrackPieceDef;
  placement: Placement;
  /** Placement height in land levels; track sits on half levels too (e.g. 1.5). */
  level: number;
  status: TrackResult;
  /** Vertical rise in land levels for a Terrace Lift preview. */
  liftRise?: number;
}

type BuildMode = 'track' | 'entrance' | 'exit';

interface ObservedRideSetup {
  rideId: number;
  closed: boolean;
  hasEntrance: boolean;
  hasExit: boolean;
  tested: boolean;
}

interface PendingBoardingMove {
  rideId: number;
  part: 'entrance' | 'exit';
  relocating: boolean;
  previousTile: [number, number] | null;
  feedbackSeq: number;
}

interface CircuitPreview {
  plan: CircuitPlan;
  ghosts: TrackGhost[];
}

/** The piece picked in the construction window; `signature` catches a reused id. */
interface Selection {
  rideId: number;
  pieceId: number;
  signature: string;
}

function signatureOf(piece: SnapshotPiece): string {
  return `${piece.pieceType}:${piece.x}:${piece.y}:${piece.z}:${piece.dir}`;
}

/** Short player-facing name of a placed piece: its shape, slope and drive mode. */
export function pieceLabel(piece: SnapshotPiece): string {
  const def = PIECES_BY_ID[piece.pieceType];
  const shape = TURN_LABELS.find(([turn]) => turn === def?.shape)?.[1] ?? def?.name ?? 'Track';
  const slope =
    def && (def.entrySlope !== Slope.Flat || def.exitSlope !== Slope.Flat)
      ? SLOPE_LABELS.find(([value]) => value === (def.exitSlope || def.entrySlope))?.[1]
      : undefined;
  const mode = piece.mode !== PieceMode.Normal ? MODE_LABELS[piece.mode as PieceMode] : undefined;
  return [shape, slope, mode].filter(Boolean).join(' · ');
}

/** The parts of the map data the panel reads. */
export interface PanelMap {
  width: number;
  height: number;
  heights: Uint8Array;
  slope?: Uint8Array;
  waterLevel?: Uint8Array;
}

interface RideSummary {
  id: number;
  type: RideType;
  def: RideTypeDef;
  index: number;
}

const STATE_NAMES = ['Closed', 'Open', 'Testing', 'Broken'] as const;
const PHASE_NAMES: Record<number, string> = {
  [RidePhase.Closed]: 'closed',
  [RidePhase.Waiting]: 'waiting for guests',
  [RidePhase.Running]: 'train out',
  [RidePhase.Unloading]: 'unloading',
  [RidePhase.Broken]: 'broken down',
  [RidePhase.Loading]: 'loading',
};

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function rating(hundredths: number): string {
  return (hundredths / 100).toFixed(2);
}

const TURN_ICONS: Record<string, IconName> = {
  straight: 'straight',
  smallLeft: 'curveLeftSmall',
  mediumLeft: 'curveLeftMedium',
  largeLeft: 'curveLeftLarge',
  smallRight: 'curveRightSmall',
  mediumRight: 'curveRightMedium',
  largeRight: 'curveRightLarge',
};
const SLOPE_ICONS: Record<number, IconName> = {
  [Slope.Down90]: 'slopeDownVertical',
  [Slope.Down60]: 'slopeDownSteep',
  [Slope.Down25]: 'slopeDown',
  [Slope.Flat]: 'slopeLevel',
  [Slope.Up25]: 'slopeUp',
  [Slope.Up60]: 'slopeUpSteep',
  [Slope.Up90]: 'slopeUpVertical',
};
const BANK_ICONS: Record<number, IconName> = {
  [Bank.Left]: 'bankLeft',
  [Bank.None]: 'bankNone',
  [Bank.Right]: 'bankRight',
  [Bank.UpsideDown]: 'bankInverted',
};
const BANK_SHORTCUT_ORDER = [Bank.None, Bank.Left, Bank.Right, Bank.UpsideDown];
const MAIN_TURNS: readonly TurnKind[] = [
  'smallLeft',
  'mediumLeft',
  'largeLeft',
  'eighthLeft',
  'straight',
  'eighthRight',
  'smallRight',
  'mediumRight',
  'largeRight',
];
const GOLF_HOLE_TURNS: ReadonlyArray<readonly [TurnKind, string]> = [
  ['puttingGreen', 'Hole A · Straight'],
  ['golfHoleB', 'Hole B · Dogleg'],
  ['golfHoleC', 'Hole C · Hill'],
  ['golfHoleD', 'Hole D · Windmill'],
  ['golfHoleE', 'Hole E · Bridge'],
];
const GOLF_HOLE_TURN_SET: ReadonlySet<TurnKind> = new Set(GOLF_HOLE_TURNS.map(([turn]) => turn));
const SPECIAL_TURNS = TURN_LABELS.filter(
  ([turn]) => turn !== 'station' && !MAIN_TURNS.includes(turn) && !GOLF_HOLE_TURN_SET.has(turn),
);
const START_DIR_COMPASS = ['E', 'S', 'W', 'N'] as const;

export interface RideTrackPalette {
  turns: ReadonlySet<TurnKind>;
  slopes: ReadonlySet<Slope>;
  banks: ReadonlySet<Bank>;
  specialTurns: ReadonlyArray<readonly [TurnKind, string]>;
  modes: ReadonlySet<PieceMode>;
}

const rideTrackPaletteCache = new Map<RideType, RideTrackPalette>();

/** Catalog-derived piece, slope, bank, special-element and drive palette allowed for `rideType`. */
export function rideTrackPalette(rideType: RideType): RideTrackPalette {
  const cached = rideTrackPaletteCache.get(rideType);
  if (cached) return cached;
  const def = RIDE_CATALOG[rideType];
  const rules = def?.trackRules;
  const allowsWaterSplash = Boolean(def?.allowsWater || rules?.waterCurrent);
  const turns = new Set<TurnKind>();
  const slopes = new Set<Slope>();
  const banks = new Set<Bank>();
  const modes = new Set<PieceMode>([PieceMode.Normal]);
  for (const piece of PIECES) {
    if (!rulesAllowPiece(rules, piece)) continue;
    if ((piece.flags & PieceFlag.WaterSplash) !== 0 && !allowsWaterSplash) continue;
    turns.add(piece.shape);
    slopes.add(piece.entrySlope);
    slopes.add(piece.exitSlope);
    banks.add(piece.entryBank);
    banks.add(piece.exitBank);
    for (const mode of allowedModes(piece, rideType)) modes.add(mode);
  }
  const palette: RideTrackPalette = {
    turns,
    slopes,
    banks,
    specialTurns: SPECIAL_TURNS.filter(([turn]) => turns.has(turn)),
    modes,
  };
  rideTrackPaletteCache.set(rideType, palette);
  return palette;
}

/** RCT2-style circuit wording, kept apart from the ride's Open/Closed status. */
export function circuitLabel(
  flags: number,
  course?: NonNullable<RideTypeDef['trackRules']>['course'],
): string {
  if (course === 'hire')
    return flags & RideFlag.CircuitComplete
      ? flags & RideFlag.CircuitClosed
        ? 'Circuit complete'
        : 'Dock ready'
      : 'Dock needs open water — face the dock toward a lake';
  if (course === 'lift')
    return flags & RideFlag.CircuitComplete ? 'Shaft ready' : 'Build the lift platform';
  if (course === 'golf' && flags & RideFlag.CircuitClosed && !(flags & RideFlag.CircuitComplete))
    return 'Add a golf hole to finish the course';
  if (
    course === 'submarine' &&
    flags & RideFlag.CircuitClosed &&
    !(flags & RideFlag.CircuitComplete)
  )
    return 'The guideway must stay submerged';
  if (flags & RideFlag.CircuitComplete) return 'Circuit complete';
  return flags & RideFlag.CircuitClosed ? 'Circuit incomplete (no station)' : 'Circuit incomplete';
}

export class CoasterPanel {
  private readonly root: HTMLElement;
  private window: UiWindow | null = null;
  private readonly specialSelect: HTMLSelectElement;
  private readonly stationButton: HTMLButtonElement;
  private readonly golfHoleSection: HTMLElement;
  private readonly golfHoleButtons = new Map<TurnKind, HTMLButtonElement>();
  private readonly slopesRow: HTMLElement;
  private readonly banksRow: HTMLElement;
  private readonly turnButtons = new Map<TurnKind, HTMLButtonElement>();
  private readonly slopeButtons = new Map<Slope, HTMLButtonElement>();
  private readonly bankButtons = new Map<Bank, HTMLButtonElement>();
  private readonly rideSelect: HTMLSelectElement;
  private readonly trackControls: HTMLElement;
  private readonly driveRow: HTMLElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly placeButton: HTMLButtonElement;
  private rideTypeValue: RideType = RideType.WoodenCoaster;
  private readonly directionButton: HTMLButtonElement;
  private readonly directionLabel: HTMLSpanElement;
  private readonly startHeightRow: HTMLElement;
  private readonly startHeightLabel: HTMLElement;
  private readonly liftHeightRow: HTMLElement;
  private readonly liftHeightLabel: HTMLElement;
  private readonly lowerLiftButton: HTMLButtonElement;
  private readonly raiseLiftButton: HTMLButtonElement;
  private readonly heightLine: HTMLElement;
  private readonly modeButtons = new Map<BuildMode, HTMLButtonElement>();
  private readonly costLine: HTMLElement;
  private readonly guideLine: HTMLElement;
  private readonly rideInfo: HTMLElement;
  private readonly feedbackLine: HTMLElement;
  private readonly selectionBox: HTMLElement;
  private readonly selectionLine: HTMLElement;
  private mobilePillSignature = '';
  private readonly previousButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly trackEndButton: HTMLButtonElement;
  private readonly buildBeforeButton: HTMLButtonElement;
  private readonly removeButton: HTMLButtonElement;
  private readonly circuitButton: HTMLButtonElement;
  private readonly heatmapButtons = new Map<TrackHeatmapMode, HTMLButtonElement>();
  private readonly heatmapRow: HTMLElement;
  private circuitKey = '';
  private circuitRequest = 0;
  private findingCircuit = false;
  private circuitPreview: CircuitPreview | null = null;

  private tool: ToolMode = 'select';
  private buildMode: BuildMode = 'track';
  private choice: PieceChoice = { turn: 'station', slope: Slope.Flat, bank: Bank.None };
  private mode: PieceMode = PieceMode.Normal;
  private startDir = 0;
  /** Land levels the first piece sits above the ground under it, for the ride it was set on. */
  private startRaise = 0;
  private startRaiseRide = -1;
  private lastChoiceRideId = -1;
  private lastChoiceHasTrack = false;
  private awaitingStarterTrackRideId = -1;
  private rides: RideSummary[] = [];
  private activeRideId = -1;
  private hover: [number, number] | null = null;
  private lastFeedbackSeq = 0;
  private awaitingCreate = false;
  private rideCount = 0;
  private selection: Selection | null = null;
  private buildEnd: BuildEnd = 'after';
  /** A placement sent from the selection: select the new piece once it appears beside `from`. */
  private pendingFollow: { from: number; end: BuildEnd } | null = null;
  /** A removal of the selected piece: select a neighbour once it is gone. */
  private pendingRemoval: { pieceId: number; prev: number; next: number } | null = null;
  /** One-shot auto-advance state for Harbor Boat Hire (keeps optional Track building unlocked). */
  private hirePrompt: { rideId: number; stage: 'none' | 'entrance' | 'exit' | 'done' } = {
    rideId: -1,
    stage: 'none',
  };
  /** Last observed setup state for the active ride so auto-advance triggers only on transitions. */
  private observedSetup: ObservedRideSetup | null = null;
  /** In-flight manual entrance/exit placement from the construction panel. */
  private pendingBoardingMove: PendingBoardingMove | null = null;

  constructor(
    private readonly windows: WindowManager,
    private readonly actions: CoasterPanelActions,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'coaster-panel';

    this.rideSelect = this.select([], (value) => {
      const next = Number(value);
      if (next !== this.activeRideId) {
        this.buildMode = 'track';
        this.pendingBoardingMove = null;
      }
      this.activeRideId = next;
    });
    const rideRow = this.row('Ride', this.rideSelect);

    const turns = el('div', 'build-grid turn-grid');
    this.stationButton = this.button('', () => {
      this.choice.turn = 'station';
      this.choice.slope = Slope.Flat;
      this.choice.bank = Bank.None;
    });
    this.stationButton.classList.add('coaster-station-button');
    this.stationButton.title = 'Station platform';
    this.stationButton.setAttribute('aria-label', 'Station');
    const stationText = document.createElement('span');
    stationText.textContent = 'Station';
    this.stationButton.append(icon('station', 16), stationText);
    turns.append(this.stationButton);
    for (const turn of MAIN_TURNS) {
      const label = TURN_LABELS.find(([t]) => t === turn)?.[1] ?? turn;
      const choose = () => (this.choice.turn = turn);
      const b = TURN_ICONS[turn]
        ? this.glyphButton(TURN_ICONS[turn], label, choose)
        : this.button(label, choose);
      if (turn === 'eighthLeft' || turn === 'eighthRight') b.hidden = true;
      this.turnButtons.set(turn, b);
      turns.append(b);
    }
    this.specialSelect = this.select(
      [['', 'Special elements…'], ...SPECIAL_TURNS.map(([turn, label]) => [turn, label] as const)],
      (value) => {
        if (value) this.choice.turn = value as TurnKind;
      },
    );
    this.specialSelect.setAttribute('aria-label', 'Special elements');
    this.golfHoleSection = el('div', 'golf-hole-section');
    this.golfHoleSection.hidden = true;
    const golfHeading = el('div', 'golf-hole-heading');
    golfHeading.textContent = 'Golf holes (A–E)';
    const golfGrid = el('div', 'golf-hole-grid');
    for (const [turn, label] of GOLF_HOLE_TURNS) {
      const b = this.button(label, () => {
        this.choice.turn = turn;
        this.choice.slope = Slope.Flat;
        this.choice.bank = Bank.None;
      });
      b.classList.add('golf-hole-button');
      this.golfHoleButtons.set(turn, b);
      golfGrid.append(b);
    }
    this.golfHoleSection.append(golfHeading, golfGrid);
    const slopes = el('div', 'build-grid');
    this.slopesRow = slopes;
    for (const [slope, label] of SLOPE_LABELS) {
      const b = this.glyphButton(SLOPE_ICONS[slope], label, () => (this.choice.slope = slope));
      this.slopeButtons.set(slope, b);
      slopes.append(b);
    }
    const banks = el('div', 'build-grid');
    this.banksRow = banks;
    for (const [bank, label] of BANK_LABELS) {
      const b = this.glyphButton(BANK_ICONS[bank], label, () => (this.choice.bank = bank));
      this.bankButtons.set(bank, b);
      banks.append(b);
    }
    this.modeSelect = this.select([], (value) => {
      this.mode = Number(value) as PieceMode;
    });
    this.modeSelect.title = 'Toggle chain lift (L)';
    this.modeSelect.setAttribute('aria-keyshortcuts', 'L');
    for (const [bank, label] of BANK_LABELS) {
      this.bankButtons.get(bank)!.title = `${label} · Cycle bank (V)`;
      this.bankButtons.get(bank)!.setAttribute('aria-keyshortcuts', 'V');
    }

    this.directionLabel = document.createElement('span');
    this.directionLabel.textContent = `Rotate station (Z) · ${START_DIR_COMPASS[0]}`;
    this.directionButton = this.button('', () => {
      this.startDir = (this.startDir + 1) & 3;
    });
    this.directionButton.classList.add('coaster-rotate-button');
    this.directionButton.title = 'Rotate starting direction (Z / R)';
    this.directionButton.setAttribute('aria-keyshortcuts', 'Z R');
    this.directionButton.append(icon('rotateRight', 16), this.directionLabel);
    this.startHeightLabel = document.createElement('span');
    this.startHeightRow = document.createElement('div');
    this.startHeightRow.className = 'coaster-row';
    this.startHeightRow.append(
      this.button('Lower start', () => (this.startRaise = Math.max(0, this.startRaise - 1))),
      this.startHeightLabel,
      this.button(
        'Raise start',
        () => (this.startRaise = Math.min(this.maxStartRaise(), this.startRaise + 1)),
      ),
    );
    const adjustLiftRise = (delta: number): void => {
      const ride = this.activeRide();
      if (!ride || ride.type !== RideType.TerraceLift) return;
      const current = this.infoAt(ride)[RideInfo.TowerHeight] || DEFAULT_LIFT_RISE_LEVELS;
      const next = Math.min(MAX_LIFT_RISE_LEVELS, Math.max(MIN_LIFT_RISE_LEVELS, current + delta));
      this.actions.command({ type: 'setObservationTowerHeight', rideId: ride.id, height: next });
    };
    this.liftHeightLabel = document.createElement('span');
    this.lowerLiftButton = this.button('Lower lift', () => adjustLiftRise(-1));
    this.raiseLiftButton = this.button('Raise lift', () => adjustLiftRise(1));
    this.liftHeightRow = document.createElement('div');
    this.liftHeightRow.className = 'coaster-row';
    this.liftHeightRow.hidden = true;
    this.liftHeightRow.append(this.lowerLiftButton, this.liftHeightLabel, this.raiseLiftButton);
    this.heightLine = document.createElement('div');
    this.heightLine.className = 'coaster-height';
    this.placeButton = this.button('Build piece', () => this.placeAtCursor());
    this.placeButton.classList.add('primary');
    this.placeButton.title = 'Build piece (B)';
    this.placeButton.setAttribute('aria-keyshortcuts', 'B');
    this.removeButton = this.button('Demolish last piece', () => this.removeLast());
    this.removeButton.setAttribute('aria-keyshortcuts', 'Delete Backspace');
    this.circuitButton = this.button('Auto-Complete Circuit', () => this.completeCircuit());
    this.circuitButton.hidden = true;
    this.circuitButton.classList.add('coaster-circuit-button');
    this.circuitButton.title = 'Preview a short route back to the station';
    this.circuitButton.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') this.requestCircuit();
    });
    this.circuitButton.addEventListener('focus', () => {
      if (this.circuitButton.matches(':focus-visible')) this.requestCircuit();
    });
    this.circuitButton.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && document.activeElement !== this.circuitButton)
        this.clearCircuit();
    });
    this.circuitButton.addEventListener('blur', () => {
      if (!this.circuitButton.matches(':hover')) this.clearCircuit();
    });
    this.selectionLine = el('div', 'coaster-selection-line');
    this.previousButton = this.button('Previous piece', () => this.step('previous'));
    this.nextButton = this.button('Next piece', () => this.step('next'));
    this.trackEndButton = this.button('Track end', () => this.clearSelection());
    this.trackEndButton.title = 'Build and demolish at the end of the track again';
    this.buildBeforeButton = this.button('Build before this piece', () => {
      this.buildEnd = this.buildEnd === 'before' ? 'after' : 'before';
    });
    const selectionRow = el('div', 'coaster-row');
    selectionRow.append(this.previousButton, this.nextButton, this.trackEndButton);
    const selection = (this.selectionBox = el('div', 'coaster-selection'));
    selection.append(this.selectionLine, selectionRow, this.buildBeforeButton);
    this.costLine = document.createElement('div');
    this.costLine.className = 'coaster-cost';

    const modes = document.createElement('div');
    modes.className = 'coaster-row';
    for (const [mode, label] of [
      ['track', 'Track'],
      ['entrance', 'Entrance'],
      ['exit', 'Exit'],
    ] as const) {
      const button = this.button(label, () => {
        if (mode !== 'track') {
          const ride = this.activeRide();
          if (ride && this.rideBusy(this.infoAt(ride))) {
            const warning = 'Close the ride first before moving its entrance or exit.';
            this.actions.status(warning);
            this.showPlacementFeedback(warning);
            return;
          }
        }
        this.buildMode = mode;
        this.pendingBoardingMove = null;
        for (const [m, b] of this.modeButtons) b.setAttribute('aria-pressed', String(m === mode));
        if (mode !== 'track') {
          const ride = this.activeRide();
          const flags = ride ? this.infoAt(ride)[RideInfo.Flags] : 0;
          const alreadyPlaced =
            mode === 'entrance'
              ? (flags & RideFlag.EntrancePlaced) !== 0
              : (flags & RideFlag.ExitPlaced) !== 0;
          this.actions.status(
            alreadyPlaced
              ? `Move ${mode}: click a highlighted tile next to the station.`
              : `Place ${mode} next to the station.`,
          );
        }
        if (this.windows.mobile && mode !== 'track') this.window?.setCollapsed(true);
      });
      this.modeButtons.set(mode, button);
      modes.append(button);
    }

    const actionsRow = document.createElement('div');
    actionsRow.className = 'coaster-row';
    actionsRow.append(
      this.button('Test', () => this.setStatus('test')),
      this.button('Open', () => this.setStatus('open')),
      this.button('Close', () => this.setStatus('close')),
    );

    this.heatmapRow = document.createElement('div');
    this.heatmapRow.className = 'track-heatmap-selector coaster-heatmap-selector';
    const hmLabel = document.createElement('span');
    hmLabel.className = 'track-heatmap-selector-label';
    hmLabel.textContent = 'Heatmap';
    const hmGroup = document.createElement('div');
    hmGroup.className = 'track-heatmap-selector-group';
    hmGroup.setAttribute('role', 'group');
    hmGroup.setAttribute('aria-label', 'Construction track heatmap');
    for (const [mode, label] of [
      ['off', 'Off'],
      ['speed', 'Speed'],
      ['verticalG', 'Vert G'],
      ['lateralG', 'Lat G'],
    ] as const) {
      const btn = this.button(label, () => {
        const ride = this.activeRide();
        if (ride) this.actions.trackHeatmap?.setMode(ride.id, mode);
      });
      btn.classList.add('track-heatmap-btn');
      btn.dataset.heatmapMode = mode;
      btn.setAttribute('aria-pressed', String(mode === 'off'));
      this.heatmapButtons.set(mode, btn);
      hmGroup.append(btn);
    }
    this.heatmapRow.append(hmLabel, hmGroup);
    this.heatmapRow.hidden = !this.actions.trackHeatmap;
    this.actions.trackHeatmap?.subscribe(() => this.syncHeatmapButtons());

    this.trackControls = document.createElement('div');
    this.trackControls.className = 'coaster-section';
    const buildRow = document.createElement('div');
    buildRow.className = 'coaster-row coaster-build-row';
    buildRow.append(this.placeButton, this.removeButton);
    this.driveRow = this.row('Drive', this.modeSelect);
    this.trackControls.append(
      selection,
      turns,
      this.golfHoleSection,
      this.specialSelect,
      slopes,
      banks,
      this.driveRow,
      this.directionButton,
      this.startHeightRow,
      this.liftHeightRow,
      this.heightLine,
      this.costLine,
      buildRow,
      this.circuitButton,
    );

    this.rideInfo = document.createElement('pre');
    this.rideInfo.className = 'coaster-info';
    this.feedbackLine = document.createElement('div');
    this.feedbackLine.className = 'coaster-feedback';
    this.feedbackLine.setAttribute('role', 'status');

    this.guideLine = document.createElement('p');
    this.guideLine.className = 'build-guide coaster-guide';
    this.guideLine.textContent =
      'Complete the circuit, place an entrance and exit by the station, then test the ride before opening.';
    this.root.append(
      rideRow,
      this.guideLine,
      modes,
      this.trackControls,
      actionsRow,
      this.heatmapRow,
      this.rideInfo,
      this.feedbackLine,
    );
  }

  get rideType(): RideType {
    return this.rideTypeValue;
  }

  set rideType(type: RideType) {
    this.rideTypeValue = type;
  }

  /** Shows the construction window while the track tool is active and hides it otherwise. */
  setTool(tool: ToolMode): void {
    this.tool = tool;
    if (tool !== 'track') {
      this.circuitKey = '';
      this.clearCircuit();
      this.pendingBoardingMove = null;
      this.observedSetup = null;
      this.buildMode = 'track';
    }
    if (tool === 'track' && !this.window) {
      const { window: win } = this.windows.open({
        id: 'construction',
        title: 'Ride construction',
        kind: 'build',
        width: 320,
        onClose: () => {
          const closingRideId = this.activeRideId;
          this.window = null;
          if (closingRideId >= 0) this.actions.onClosed?.(closingRideId);
          if (this.tool === 'track') this.actions.selectTool('select');
        },
      });
      win.pane().append(this.root);
      this.window = win;
      this.mobilePillSignature = '';
      this.windows.close('ride-select');
    } else if (tool !== 'track' && this.window) {
      const win = this.window;
      this.window = null;
      this.windows.close(win.spec.id);
    }
  }

  /** Makes a track ride the one the construction controls act on. */
  setActiveRide(rideId: number): void {
    if (rideId !== this.activeRideId) {
      const prevRide = this.activeRideId;
      this.clearSelection();
      this.buildMode = 'track';
      this.pendingBoardingMove = null;
      const hm = this.actions.trackHeatmap?.state();
      if (hm && hm.mode !== 'off' && hm.rideId === prevRide) {
        this.actions.trackHeatmap?.setMode(rideId, hm.mode);
      }
    }
    this.activeRideId = rideId;
    this.syncHeatmapButtons();
  }

  private syncHeatmapButtons(): void {
    const hm = this.actions.trackHeatmap?.state();
    const active: TrackHeatmapMode = hm && hm.rideId === this.activeRideId ? hm.mode : 'off';
    for (const [mode, btn] of this.heatmapButtons) {
      btn.setAttribute('aria-pressed', String(mode === active));
    }
  }

  /** Sets the starting station direction (0..3) used before the first piece is placed. */
  setStartDir(dir: number): void {
    this.startDir = ((dir % 4) + 4) % 4;
  }

  /** Current starting station direction (0..3). */
  getStartDir(): number {
    return this.startDir;
  }

  /**
   * Readies the piece palette to continue building straight track from a newly auto-placed
   * starter station on `rideId`.
   */
  prepareForTrackContinuation(rideId: number): void {
    this.activeRideId = rideId;
    this.lastChoiceRideId = rideId;
    this.lastChoiceHasTrack = true;
    this.awaitingStarterTrackRideId = rideId;
    this.choice = { turn: 'straight', slope: Slope.Flat, bank: Bank.None };
  }

  /**
   * Selects a placed piece to edit from. Selecting never changes the track: it only picks where
   * Build piece and Demolish act. Returns the status line.
   */
  selectPiece(rideId: number, pieceId: number): string {
    const snapshot = this.actions.snapshot();
    if (snapshot) this.refreshRides(snapshot);
    const piece = snapshot ? snapshotPiece(snapshot, pieceId) : null;
    if (!snapshot || !piece || piece.rideId !== rideId) return 'That track piece no longer exists.';
    if (!this.rides.some((ride) => ride.id === rideId))
      return 'Only ride track can be edited here.';
    this.activeRideId = rideId;
    this.rideSelect.value = String(rideId);
    this.buildMode = 'track';
    this.focusPiece(piece);
    const position = sectionPosition(snapshot, pieceId);
    return `Selected ${pieceLabel(piece)}, piece ${position.index + 1} of ${position.count}.`;
  }

  /**
   * Whether a click on placed track should select a piece: while building track (not an entrance
   * or exit), except for a coaster with no track yet, whose first piece may go beside other rides.
   */
  picksPieces(): boolean {
    const ride = this.activeRide();
    return (
      this.buildMode === 'track' &&
      (!ride || decodeCursor(this.infoAt(ride)[RideInfo.Cursor]).hasTrack)
    );
  }

  /** The selected piece, for highlighting, while the construction window is open. */
  selectedPiece(): { rideId: number; pieceId: number } | null {
    return this.window && this.tool === 'track' && this.selection
      ? { rideId: this.selection.rideId, pieceId: this.selection.pieceId }
      : null;
  }

  /** Goes back to building and demolishing at the end of the track. */
  clearSelection(): void {
    this.selection = null;
    this.buildEnd = 'after';
    this.pendingFollow = null;
    this.pendingRemoval = null;
  }

  private focusPiece(piece: SnapshotPiece): void {
    this.selection = { rideId: piece.rideId, pieceId: piece.id, signature: signatureOf(piece) };
    this.pendingFollow = null;
    this.pendingRemoval = null;
    if (!openEnds(piece).includes(this.buildEnd)) this.buildEnd = 'after';
    this.actions.reveal?.(piece.id);
  }

  private selected(): SnapshotPiece | null {
    const snapshot = this.actions.snapshot();
    if (!this.selection || !snapshot) return null;
    const piece = snapshotPiece(snapshot, this.selection.pieceId);
    return piece && piece.rideId === this.selection.rideId ? piece : null;
  }

  /** Moves the selection one piece along the track; with nothing selected, picks the last piece. */
  private step(direction: 'previous' | 'next'): void {
    const snapshot = this.actions.snapshot();
    const ride = this.activeRide();
    if (!snapshot || !ride) return;
    const current = this.selected();
    const id = current
      ? neighbourPiece(snapshot, current.id, direction)
      : direction === 'previous'
        ? this.lastPieceId(ride)
        : -1;
    const piece = id >= 0 ? snapshotPiece(snapshot, id) : null;
    if (piece) this.actions.status(this.selectPiece(ride.id, piece.id));
  }

  /** The piece whose exit is the construction cursor: the end of the section being built. */
  private lastPieceId(ride: RideSummary): number {
    const snapshot = this.actions.snapshot();
    const info = this.infoAt(ride);
    if (!snapshot || !decodeCursor(info[RideInfo.Cursor]).hasTrack) return -1;
    for (let row = 0; row < snapshot.tracks.count; row++) {
      const piece = snapshotPiece(snapshot, snapshot.trackLinks[row * TRACK_LINK_STRIDE]);
      if (!piece || piece.rideId !== ride.id) continue;
      const exit = pieceExit(piece.pieceType, piece.x, piece.y, piece.z, piece.dir);
      if (
        exit.x === info[RideInfo.CursorX] &&
        exit.y === info[RideInfo.CursorY] &&
        exit.z === info[RideInfo.CursorZ] &&
        exit.dir === decodeCursor(info[RideInfo.Cursor]).dir
      )
        return piece.id;
    }
    return -1;
  }

  /** Where the selection builds: its chosen open end, or null when that end is already joined. */
  private selectionBuildPoint(): BuildPoint | null {
    const piece = this.selected();
    if (!piece || !openEnds(piece).includes(this.buildEnd)) return null;
    return buildPointAt(piece, this.buildEnd);
  }

  /** Follows a placement or removal made from the selection, and drops a stale selection. */
  private reconcileSelection(snapshot: Snapshot): void {
    const selection = this.selection;
    if (!selection) return;
    const piece = snapshotPiece(snapshot, selection.pieceId);
    const alive =
      piece && piece.rideId === selection.rideId && signatureOf(piece) === selection.signature;
    const removal = this.pendingRemoval;
    if (removal && !alive) {
      const neighbour = [removal.prev, removal.next]
        .map((id) => (id >= 0 ? snapshotPiece(snapshot, id) : null))
        .find((p) => p && p.rideId === selection.rideId);
      if (neighbour) this.focusPiece(neighbour);
      else this.clearSelection();
      return;
    }
    const follow = this.pendingFollow;
    if (follow && piece && alive) {
      const id = follow.end === 'after' ? piece.next : piece.prev;
      const added = id >= 0 ? snapshotPiece(snapshot, id) : null;
      if (added) {
        const ride = this.activeRide();
        if (ride && this.infoAt(ride)[RideInfo.Flags] & RideFlag.CircuitClosed) {
          this.clearSelection();
          return;
        }
        const end = follow.end;
        this.focusPiece(added);
        if (openEnds(added).includes(end)) this.buildEnd = end;
        return;
      }
    }
    if (!alive) {
      this.clearSelection();
      this.feedbackLine.textContent =
        'The selected piece is gone; building from the end of the track.';
      this.feedbackLine.dataset.ok = 'false';
    }
  }

  setHover(tile: [number, number] | null): void {
    this.hover = tile;
  }

  boardingPlacement(): { rideId: number; part: 'entrance' | 'exit'; relocating: boolean } | null {
    const ride = this.activeRide();
    if (!ride || (this.buildMode !== 'entrance' && this.buildMode !== 'exit')) return null;
    const flags = this.infoAt(ride)[RideInfo.Flags];
    const relocating =
      this.buildMode === 'entrance'
        ? (flags & RideFlag.EntrancePlaced) !== 0
        : (flags & RideFlag.ExitPlaced) !== 0;
    return { rideId: ride.id, part: this.buildMode, relocating };
  }

  /** Sends the create command for the selected ride type; selects the new ride on success. */
  createRideAt(x: number, y: number, dir = 0, towerHeight?: number, mazeSize?: number): string {
    const def = RIDE_CATALOG[this.rideType];
    this.hover = [x, y];
    this.awaitingCreate = !this.actions.sharedPark?.();
    this.actions.command({
      type: 'createRide',
      rideType: this.rideType,
      x,
      y,
      dir,
      ...(towerHeight === undefined ? {} : { towerHeight }),
      ...(mazeSize === undefined ? {} : { mazeSize }),
    });
    return `Building ${def.name} at ${x}, ${y}…`;
  }

  /** Handles a map click while the track tool is active; returns the status line. */
  handleTileClick(x: number, y: number): string {
    const ride = this.activeRide();
    if (!ride) return 'Select or build a coaster first (Ride tool).';
    if (this.buildMode !== 'track') {
      const info = this.infoAt(ride);
      if (this.rideBusy(info)) {
        return this.showPlacementFeedback(
          'Close the ride first before moving its entrance or exit.',
        );
      }
      const flags = info[RideInfo.Flags];
      const part = this.buildMode;
      const relocating =
        part === 'entrance'
          ? (flags & RideFlag.EntrancePlaced) !== 0
          : (flags & RideFlag.ExitPlaced) !== 0;
      const previousTile: [number, number] | null = relocating
        ? part === 'entrance'
          ? [info[RideInfo.EntranceX]!, info[RideInfo.EntranceY]!]
          : [info[RideInfo.ExitX]!, info[RideInfo.ExitY]!]
        : null;
      this.pendingBoardingMove = {
        rideId: ride.id,
        part,
        relocating,
        previousTile,
        feedbackSeq: this.actions.snapshot()?.feedback.seq ?? -1,
      };
      this.actions.command({
        type: part === 'entrance' ? 'placeRideEntrance' : 'placeRideExit',
        rideId: ride.id,
        x,
        y,
      });
      return relocating ? `Moving ${part} to ${x}, ${y}…` : `Placing ${part} at ${x}, ${y}…`;
    }
    this.hover = [x, y];
    return this.place(ride);
  }

  placeAtCursor(): void {
    const ride = this.activeRide();
    if (ride && this.buildMode === 'track') this.place(ride);
  }

  /** Demolishes the selected piece, or the last piece of the track when nothing is selected. */
  removeLast(): void {
    const ride = this.activeRide();
    if (!ride) return;
    const piece = this.selected();
    if (piece) this.pendingRemoval = { pieceId: piece.id, prev: piece.prev, next: piece.next };
    this.actions.command({ type: 'removeTrack', rideId: ride.id, pieceId: piece ? piece.id : -1 });
  }

  /** Track-specific keys share the panel's build and selection actions. */
  handleShortcut(key: string, repeat: boolean): boolean {
    const ride = this.activeRide();
    if (!ride || !this.window || this.tool !== 'track') return false;
    if (key === 'delete') {
      if (!repeat) this.removeLast();
      return true;
    }
    if (key === 'backspace') {
      if (this.buildMode !== 'track') return false;
      const cursor = decodeCursor(this.infoAt(ride)[RideInfo.Cursor]);
      if (!cursor.hasTrack) return false;
      if (!repeat) this.removeLast();
      return true;
    }
    if (this.buildMode !== 'track') return false;
    if (key === 'z' || key === 'r') {
      const cursor = decodeCursor(this.infoAt(ride)[RideInfo.Cursor]);
      if (cursor.hasTrack) return false;
      if (!repeat) this.startDir = (this.startDir + 1) & 3;
      return true;
    }
    if (!['b', 'l', 'v'].includes(key)) return false;
    if (repeat) return true;
    if (key === 'b') {
      this.placeAtCursor();
    } else if (key === 'l') {
      const piece = this.chosenPiece(ride, this.choice);
      if (piece && allowedModes(piece, ride.type).includes(PieceMode.ChainLift))
        this.mode = this.mode === PieceMode.ChainLift ? PieceMode.Normal : PieceMode.ChainLift;
    } else {
      const banks = BANK_SHORTCUT_ORDER;
      const current = banks.indexOf(this.choice.bank);
      const currentPiece = this.chosenPiece(ride, this.choice);
      for (let offset = 1; offset < banks.length; offset++) {
        const bank = banks[(current + offset) % banks.length];
        const piece = this.chosenPiece(ride, { ...this.choice, bank });
        if (piece && piece.id !== currentPiece?.id) {
          this.choice.bank = bank;
          if (!allowedModes(piece, ride.type).includes(this.mode)) this.mode = PieceMode.Normal;
          break;
        }
      }
    }
    return true;
  }

  private chosenPiece(ride: RideSummary, choice: PieceChoice): TrackPieceDef | undefined {
    if (!this.selection)
      return resolvePiece(decodeCursor(this.infoAt(ride)[RideInfo.Cursor]), choice, ride.type);
    const point = this.selectionBuildPoint();
    return point ? resolveBuild(point, choice, ride.type)?.piece : undefined;
  }

  circuitGhosts(): readonly TrackGhost[] {
    return this.tool === 'track' && this.buildMode === 'track' && !this.selection
      ? (this.circuitPreview?.ghosts ?? [])
      : [];
  }

  private clearCircuit(): void {
    this.circuitRequest++;
    this.findingCircuit = false;
    this.circuitPreview = null;
    this.circuitButton.textContent = 'Auto-Complete Circuit';
    this.circuitButton.removeAttribute('aria-busy');
  }

  private requestCircuit(): void {
    const ride = this.activeRide();
    if (!ride || !this.circuitKey || this.findingCircuit || this.circuitPreview) return;
    const token = ++this.circuitRequest;
    this.findingCircuit = true;
    this.circuitButton.setAttribute('aria-busy', 'true');
    void this.actions.previewCircuit(ride.id).then((plan) => {
      if (token !== this.circuitRequest) return;
      this.findingCircuit = false;
      this.circuitButton.removeAttribute('aria-busy');
      if (!plan) {
        this.showPlacementFeedback(
          'No short route fits here. Build closer to the station or check clearance and funds.',
        );
        return;
      }
      this.circuitPreview = {
        plan,
        ghosts: plan.pieces.map(({ pieceType, ...placement }) => ({
          rideType: ride.type,
          piece: PIECES_BY_ID[pieceType],
          placement,
          level: placement.z / TRACK_STEPS_PER_LEVEL,
          status: TrackResult.Ok,
        })),
      };
      this.circuitButton.textContent = `Auto-Complete Circuit · ${dollars(plan.cost)}`;
      this.feedbackLine.textContent = '';
    });
  }

  private completeCircuit(): void {
    const ride = this.activeRide();
    const snapshot = this.actions.snapshot();
    if (!ride || !snapshot) return;
    this.refreshCircuit(ride, snapshot);
    const preview = this.circuitPreview;
    if (!preview) {
      this.requestCircuit();
      return;
    }
    this.clearCircuit();
    this.actions.command({ type: 'completeCircuit', rideId: ride.id, pieces: preview.plan.pieces });
  }

  private refreshCircuit(ride: RideSummary | undefined, snapshot: Snapshot): void {
    let key = '';
    if (ride && this.tool === 'track' && this.buildMode === 'track' && !this.selection) {
      const info = this.infoAt(ride);
      const cursor = decodeCursor(info[RideInfo.Cursor]);
      if (
        cursor.hasTrack &&
        !(info[RideInfo.Flags] & RideFlag.CircuitClosed) &&
        acceptsCircuit(ride.def, info[RideInfo.Mode]) &&
        !this.rideBusy(info)
      ) {
        let start: SnapshotPiece | null = null;
        for (let row = 0; row < snapshot.tracks.count; row++) {
          const link = row * TRACK_LINK_STRIDE;
          if (snapshot.trackLinks[link + 1] >= 0) continue;
          const piece = snapshotPiece(snapshot, snapshot.trackLinks[link]);
          if (piece?.rideId !== ride.id) continue;
          if (start) {
            start = null;
            break;
          }
          start = piece;
        }
        const end = {
          x: info[RideInfo.CursorX],
          y: info[RideInfo.CursorY],
          z: info[RideInfo.CursorZ],
          dir: cursor.dir as Direction,
        };
        if (
          start &&
          PIECES_BY_ID[start.pieceType].shape === 'station' &&
          nearCircuitStart(end, { ...start, dir: start.dir as Direction })
        ) {
          key = `${ride.id}:${start.id}:${signatureOf(start)}:${info[RideInfo.TrackPieces]}:${end.x}:${end.y}:${end.z}:${info[RideInfo.Cursor]}`;
        }
      }
    }
    if (key !== this.circuitKey) {
      this.circuitKey = key;
      this.clearCircuit();
    }
    this.circuitButton.hidden = !key;
  }

  private showPlacementFeedback(text: string): string {
    this.feedbackLine.textContent = text;
    this.feedbackLine.dataset.ok = 'false';
    return text;
  }

  /** The piece the controls resolve to for the active ride, with its target placement. */
  ghost(): TrackGhost | null {
    const ride = this.activeRide();
    const snap = this.actions.snapshot();
    const map = this.actions.map();
    if (!ride || !snap || !map || this.tool !== 'track' || this.buildMode !== 'track') return null;
    const info = this.infoAt(ride);
    let placement: Placement;
    let level: number;
    let piece: TrackPieceDef | undefined;
    const cursor = decodeCursor(info[RideInfo.Cursor]);
    if (this.singlePlatformBuilt(ride)) return null;
    if (this.selection) {
      const point = this.selectionBuildPoint();
      const build = point && resolveBuild(point, this.choice, ride.type);
      if (!build) return null;
      piece = build.piece;
      placement = { x: build.placement.x, y: build.placement.y, dir: build.placement.dir };
      level = build.placement.z / TRACK_STEPS_PER_LEVEL;
    } else if (info[RideInfo.Flags] & RideFlag.CircuitClosed) {
      return null;
    } else if (!(piece = resolvePiece(cursor, this.choice, ride.type))) {
      return null;
    } else if (cursor.hasTrack) {
      placement = { x: info[RideInfo.CursorX], y: info[RideInfo.CursorY], dir: cursor.dir };
      level = info[RideInfo.CursorZ] / TRACK_STEPS_PER_LEVEL;
    } else if (this.hover) {
      const isHire = ride.def.trackRules?.course === 'hire';
      const dir = isHire
        ? hireDockAutoDir(map, this.hover[0], this.hover[1], this.startDir, this.startRaise)
        : this.startDir;
      placement = { x: this.hover[0], y: this.hover[1], dir };
      const baseLevel = isHire
        ? hireWaterSnapLevel(map, this.hover[0], this.hover[1], dir)
        : map.heights[this.hover[1] * map.width + this.hover[0]];
      level = baseLevel + this.startRaise;
    } else {
      return null;
    }
    const liftRise =
      ride.type === RideType.TerraceLift
        ? info[RideInfo.TowerHeight] || DEFAULT_LIFT_RISE_LEVELS
        : undefined;
    const freeMoney = Boolean(snap.cheats?.noMoney || snap.scenario.editorMode);
    const status = previewStatus(
      map,
      snap.buildable,
      piece!,
      placement,
      freeMoney ? Number.MAX_SAFE_INTEGER : snap.park.cash,
      level,
      snap.cheats?.zeroClearance ? [] : snap.occupancies,
      ride.type,
      snap.scenario.restrictions.maxConstructionHeight,
      liftRise,
    );
    return {
      rideType: ride.type,
      piece: piece!,
      placement,
      level,
      status,
      ...(liftRise === undefined ? {} : { liftRise }),
    };
  }

  update(): void {
    const snapshot = this.actions.snapshot();
    if (!snapshot) return;
    this.refreshRides(snapshot);
    this.consumeFeedback(snapshot);
    this.reconcileSelection(snapshot);
    if (!this.window) return;
    const ride = this.activeRide();
    this.refreshControls(ride, snapshot);
    this.refreshCircuit(ride, snapshot);
    this.rideInfo.textContent = ride ? this.describeRide(ride) : 'No coaster selected.';
  }

  dispose(): void {
    this.root.remove();
    if (this.window) this.windows.close(this.window.spec.id);
  }

  private place(ride: RideSummary): string {
    if (this.singlePlatformBuilt(ride))
      return this.showPlacementFeedback('This attraction uses one platform.');
    if (this.selection) return this.placeAtSelection(ride);
    const map = this.actions.map();
    const info = this.infoAt(ride);
    const cursor = decodeCursor(info[RideInfo.Cursor]);
    const piece = resolvePiece(cursor, this.choice, ride.type);
    if (!piece) return this.showPlacementFeedback('No track piece matches those controls.');
    let command: Command;
    if (cursor.hasTrack) {
      command = {
        type: 'placeTrack',
        rideId: ride.id,
        pieceType: piece.id,
        x: info[RideInfo.CursorX],
        y: info[RideInfo.CursorY],
        z: info[RideInfo.CursorZ],
        dir: cursor.dir,
        mode: this.mode,
      };
    } else {
      if (!this.hover || !map)
        return this.showPlacementFeedback('Click a tile to start the track.');
      const [x, y] = this.hover;
      const isHire = ride.def.trackRules?.course === 'hire';
      const dir = isHire
        ? hireDockAutoDir(map, x, y, this.startDir, this.startRaise)
        : this.startDir;
      const baseLevel = isHire
        ? hireWaterSnapLevel(map, x, y, dir)
        : map.heights[y * map.width + x];
      command = {
        type: 'placeTrack',
        rideId: ride.id,
        pieceType: piece.id,
        x,
        y,
        z: (baseLevel + this.startRaise) * TRACK_STEPS_PER_LEVEL,
        dir,
        mode: this.mode,
      };
    }
    this.actions.command(command);
    return `Placing ${piece.name} (${dollars(piece.cost)})…`;
  }

  private placeAtSelection(ride: RideSummary): string {
    const piece = this.selected();
    const point = this.selectionBuildPoint();
    if (!piece || !point)
      return this.showPlacementFeedback(
        'The selected piece is joined on both sides. Demolish it, or pick an open end with Previous piece or Next piece.',
      );
    const build = resolveBuild(point, this.choice, ride.type);
    if (!build) return this.showPlacementFeedback('No track piece matches those controls.');
    this.pendingFollow = { from: piece.id, end: point.end };
    this.actions.command({
      type: 'placeTrack',
      rideId: ride.id,
      pieceType: build.piece.id,
      ...build.placement,
      mode: this.mode,
    });
    return `Placing ${build.piece.name} (${dollars(build.piece.cost)})…`;
  }

  private setStatus(status: 'open' | 'close' | 'test'): void {
    const ride = this.activeRide();
    if (ride) this.actions.command({ type: 'setRideStatus', rideId: ride.id, status });
  }

  /** The ride type's height limit, in land levels, bounds how far the start can be raised. */
  private maxStartRaise(): number {
    return this.activeRide()?.def.trackRules?.maxLevel ?? MAX_TRACK_LEVEL;
  }

  private activeRide(): RideSummary | undefined {
    return this.rides.find((ride) => ride.id === this.activeRideId);
  }

  private infoAt(ride: RideSummary): Int32Array {
    const info =
      this.actions.snapshot()?.rideInfo ?? new Int32Array(RIDE_INFO_STRIDE * (ride.index + 1));
    return info.subarray(ride.index * RIDE_INFO_STRIDE, (ride.index + 1) * RIDE_INFO_STRIDE);
  }

  private refreshRides(snapshot: Snapshot): void {
    const rides: RideSummary[] = [];
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
      const def = RIDE_CATALOG[type];
      if (def?.usesTrack)
        rides.push({ id: snapshot.rideInfo[o + RideInfo.Id], type, def, index: i });
    }
    const key = rides.map((ride) => `${ride.id}:${ride.def.name}`).join('|');
    if (key !== this.rides.map((ride) => `${ride.id}:${ride.def.name}`).join('|')) {
      this.rideSelect.replaceChildren(
        ...rides.map((ride) => new Option(`${ride.def.name} ${ride.id + 1}`, String(ride.id))),
      );
    }
    const created = this.awaitingCreate
      ? rides.find((ride) => !this.rides.some((known) => known.id === ride.id))
      : undefined;
    if (snapshot.rides.count !== this.rideCount) this.awaitingCreate = false;
    this.rideCount = snapshot.rides.count;
    this.rides = rides;
    if (created) {
      this.activeRideId = created.id;
      if (created.def.trackRules?.course === 'hire') {
        this.choice = { turn: 'station', slope: Slope.Flat, bank: Bank.None };
        this.buildMode = 'track';
        this.hirePrompt = { rideId: created.id, stage: 'none' };
      }
      this.actions.selectTool('track');
    }
    if (!rides.some((ride) => ride.id === this.activeRideId)) {
      this.activeRideId = rides.length > 0 ? rides[rides.length - 1].id : -1;
    }
    if (this.activeRideId >= 0) this.rideSelect.value = String(this.activeRideId);
  }

  private consumeFeedback(snapshot: Snapshot): void {
    const feedback = snapshot.feedback;
    if (feedback.seq === this.lastFeedbackSeq) return;
    this.lastFeedbackSeq = feedback.seq;
    if (feedback.domain !== FeedbackDomain.Track && feedback.domain !== FeedbackDomain.Ride) return;
    if (feedback.domain === FeedbackDomain.Track && feedback.subject !== this.activeRideId) return;
    const line = feedbackMessage(feedback.domain, feedback.code, feedback.detail);
    let text = line.text;
    if (feedback.domain === FeedbackDomain.Ride && feedback.code === RideResult.Ok) {
      const ride = this.activeRide();
      if (ride && !decodeCursor(this.infoAt(ride)[RideInfo.Cursor]).hasTrack) {
        text =
          ride.def.trackRules?.course === 'hire'
            ? 'Place the dock on a lake or shoreline facing open water (Z / R to rotate).'
            : 'Click a tile you own to place the station (Z / R to rotate).';
      }
    }
    this.feedbackLine.textContent = text;
    this.feedbackLine.dataset.ok = String(line.ok);
    this.actions.status(text);
    if (!line.ok) this.awaitingCreate = false;
    if (editRefused(feedback.domain, feedback.code)) {
      this.pendingFollow = null;
      this.pendingRemoval = null;
    }
  }

  private refreshControls(ride: RideSummary | undefined, snapshot: Snapshot): void {
    this.directionLabel.textContent = `Rotate station (Z) · ${START_DIR_COMPASS[this.startDir & 3]}`;
    this.refreshSelectionControls(ride, snapshot);
    if (!ride) {
      this.observedSetup = null;
      this.pendingBoardingMove = null;
      for (const [mode, button] of this.modeButtons)
        button.setAttribute('aria-pressed', String(mode === this.buildMode));
      this.stationButton.setAttribute('aria-pressed', String(this.choice.turn === 'station'));
      for (const [turn, button] of this.turnButtons)
        button.setAttribute('aria-pressed', String(turn === this.choice.turn));
      for (const [turn, button] of this.golfHoleButtons)
        button.setAttribute('aria-pressed', String(turn === this.choice.turn));
      for (const [slope, button] of this.slopeButtons)
        button.setAttribute('aria-pressed', String(slope === this.choice.slope));
      for (const [bank, button] of this.bankButtons)
        button.setAttribute('aria-pressed', String(bank === this.choice.bank));
      this.costLine.textContent = '';
      this.placeButton.disabled = true;
      return;
    }
    const info = this.infoAt(ride);
    const flags = info[RideInfo.Flags];
    const course = ride.def.trackRules?.course;
    const singlePlatform = this.singlePlatformBuilt(ride);
    const closed = (flags & RideFlag.CircuitClosed) !== 0 || singlePlatform;
    const hireDockReady =
      course === 'hire' &&
      (flags & RideFlag.CircuitComplete) !== 0 &&
      (flags & RideFlag.CircuitClosed) === 0;
    const layout = singlePlatform ? circuitLabel(flags, course) : 'Circuit complete';
    const hasEntrance = (flags & RideFlag.EntrancePlaced) !== 0;
    const hasExit = (flags & RideFlag.ExitPlaced) !== 0;
    const tested = (flags & RideFlag.Tested) !== 0;
    this.guideLine.textContent =
      course === 'hire'
        ? flags & RideFlag.CircuitClosed
          ? 'Guided water circuit complete! Place Entrance & Exit beside the dock, then Test before opening.'
          : hireDockReady
            ? !hasEntrance || !hasExit
              ? 'Dock ready! Place Entrance & Exit beside the dock, or add optional water track.'
              : 'Dock ready! Connect a queue & footpath, then Test and Open so boats can roam the lake.'
            : 'Place dock on a lake or shoreline (boats roam freely, or add optional water track), then place Entrance & Exit.'
        : 'Complete the circuit, place an entrance and exit by the station, then test the ride before opening.';
    if (this.hirePrompt.rideId !== ride.id) {
      this.hirePrompt = { rideId: ride.id, stage: 'none' };
    } else if (!hireDockReady && this.hirePrompt.stage !== 'none') {
      this.hirePrompt.stage = 'none';
    }

    const prev = this.observedSetup;
    const switchedRide = !prev || prev.rideId !== ride.id;
    if (switchedRide) {
      this.pendingBoardingMove = null;
    }

    const pending =
      this.pendingBoardingMove && this.pendingBoardingMove.rideId === ride.id
        ? this.pendingBoardingMove
        : null;
    let relocationCompleted = false;
    if (pending && pending.relocating) {
      const currentTile: [number, number] | null =
        pending.part === 'entrance'
          ? hasEntrance
            ? [info[RideInfo.EntranceX]!, info[RideInfo.EntranceY]!]
            : null
          : hasExit
            ? [info[RideInfo.ExitX]!, info[RideInfo.ExitY]!]
            : null;
      const tileChanged =
        pending.previousTile !== null &&
        currentTile !== null &&
        (currentTile[0] !== pending.previousTile[0] || currentTile[1] !== pending.previousTile[1]);
      const replyForRide =
        snapshot.feedback.seq !== pending.feedbackSeq &&
        snapshot.feedback.domain === FeedbackDomain.Ride &&
        snapshot.feedback.subject === ride.id;
      if (tileChanged || (replyForRide && snapshot.feedback.code === RideResult.Ok)) {
        const movedPart = pending.part;
        this.pendingBoardingMove = null;
        this.buildMode = 'track';
        relocationCompleted = true;
        const msg = movedPart === 'entrance' ? 'Entrance moved.' : 'Exit moved.';
        this.feedbackLine.textContent = msg;
        this.feedbackLine.dataset.ok = 'true';
        this.actions.status(msg);
      } else if (replyForRide && snapshot.feedback.code !== RideResult.Ok) {
        this.pendingBoardingMove = null;
      }
    }

    if (!relocationCompleted) {
      const closedJustCompleted = switchedRide ? closed : !prev.closed && closed;
      const circuitReopened = !switchedRide && prev.closed && !closed;
      const entranceJustPlaced = !switchedRide && !prev.hasEntrance && hasEntrance;
      const exitJustPlaced = !switchedRide && !prev.hasExit && hasExit;

      if (circuitReopened && this.buildMode !== 'track') {
        this.buildMode = 'track';
      }

      if (switchedRide) {
        if (closed && !hasEntrance) {
          this.buildMode = 'entrance';
          this.actions.status(`${layout}. Place entrance next to the station.`);
          if (this.windows.mobile) this.window?.setCollapsed(true);
        } else if (closed && hasEntrance && !hasExit) {
          this.buildMode = 'exit';
          this.actions.status(
            course === 'lift'
              ? 'Place the upper exit beside the shaft.'
              : 'Place exit next to the station.',
          );
          if (this.windows.mobile) this.window?.setCollapsed(true);
        }
      } else if (closedJustCompleted || entranceJustPlaced || exitJustPlaced) {
        if (entranceJustPlaced || exitJustPlaced) this.pendingBoardingMove = null;
        if (closed && !hasEntrance) {
          this.buildMode = 'entrance';
          this.actions.status(`${layout}. Place entrance next to the station.`);
          if (this.windows.mobile) this.window?.setCollapsed(true);
        } else if (closed && hasEntrance && !hasExit) {
          this.buildMode = 'exit';
          this.actions.status(
            course === 'lift'
              ? 'Place the upper exit beside the shaft.'
              : 'Place exit next to the station.',
          );
          if (this.windows.mobile) this.window?.setCollapsed(true);
        } else if (closed && hasEntrance && hasExit) {
          this.buildMode = 'track';
          this.actions.status(
            tested
              ? 'Ride setup complete.'
              : flags & RideFlag.QueueConnected
                ? 'Test ride to finish setup.'
                : 'Test ride to finish setup, and build its queue from the ride window (Build queue).',
          );
        }
      }

      if (hireDockReady) {
        if (!hasEntrance && this.hirePrompt.stage === 'none') {
          this.hirePrompt.stage = 'entrance';
          this.buildMode = 'entrance';
          this.actions.status(
            'Dock ready! Place Entrance beside the dock, or switch to Track for optional water track.',
          );
          if (this.windows.mobile) this.window?.setCollapsed(true);
        } else if (hasEntrance && !hasExit && this.hirePrompt.stage !== 'exit') {
          this.hirePrompt.stage = 'exit';
          this.buildMode = 'exit';
          this.actions.status('Entrance placed. Now place Exit beside the dock.');
          if (this.windows.mobile) this.window?.setCollapsed(true);
        } else if (hasEntrance && hasExit && this.hirePrompt.stage !== 'done') {
          this.hirePrompt.stage = 'done';
          this.buildMode = 'track';
          this.actions.status(
            flags & RideFlag.QueueConnected
              ? 'Dock setup complete. Test the ride, then open it.'
              : 'Dock setup complete. Connect a queue to a path, then Test & Open.',
          );
        }
      }
    }

    this.observedSetup = { rideId: ride.id, closed, hasEntrance, hasExit, tested };
    for (const [mode, button] of this.modeButtons) {
      button.setAttribute('aria-pressed', String(mode === this.buildMode));
    }
    const cursor = decodeCursor(info[RideInfo.Cursor]);
    const palette = rideTrackPalette(ride.type);
    if (ride.id === this.awaitingStarterTrackRideId) {
      if (cursor.hasTrack) {
        this.awaitingStarterTrackRideId = -1;
        this.lastChoiceRideId = ride.id;
        this.lastChoiceHasTrack = true;
      }
    } else {
      this.awaitingStarterTrackRideId = -1;
      if (!cursor.hasTrack && (ride.id !== this.lastChoiceRideId || this.lastChoiceHasTrack)) {
        this.choice = { turn: 'station', slope: Slope.Flat, bank: Bank.None };
      }
      this.lastChoiceRideId = ride.id;
      this.lastChoiceHasTrack = cursor.hasTrack;
    }
    if (!palette.slopes.has(this.choice.slope)) {
      this.choice.slope = palette.slopes.has(Slope.Flat)
        ? Slope.Flat
        : ([...palette.slopes][0] ?? Slope.Flat);
    }
    if (!palette.banks.has(this.choice.bank)) {
      this.choice.bank = palette.banks.has(Bank.None)
        ? Bank.None
        : ([...palette.banks][0] ?? Bank.None);
    }
    if (!palette.turns.has(this.choice.turn)) {
      this.choice.turn =
        !cursor.hasTrack && palette.turns.has('station')
          ? 'station'
          : palette.turns.has('straight')
            ? 'straight'
            : ([...palette.turns][0] ?? 'station');
    }

    for (const [mode, button] of this.modeButtons) {
      button.setAttribute('aria-pressed', String(mode === this.buildMode));
    }
    this.stationButton.setAttribute('aria-pressed', String(this.choice.turn === 'station'));
    for (const [turn, button] of this.turnButtons)
      button.setAttribute('aria-pressed', String(turn === this.choice.turn));
    for (const [turn, button] of this.golfHoleButtons)
      button.setAttribute('aria-pressed', String(turn === this.choice.turn));
    for (const [slope, button] of this.slopeButtons)
      button.setAttribute('aria-pressed', String(slope === this.choice.slope));
    for (const [bank, button] of this.bankButtons)
      button.setAttribute('aria-pressed', String(bank === this.choice.bank));

    if (this.specialSelect.dataset.rideType !== String(ride.type)) {
      this.specialSelect.dataset.rideType = String(ride.type);
      this.specialSelect.replaceChildren(
        new Option('Special elements…', ''),
        ...palette.specialTurns.map(([turn, label]) => new Option(label, turn)),
      );
    }
    this.specialSelect.hidden = palette.specialTurns.length === 0;
    this.specialSelect.value = palette.specialTurns.some(([turn]) => turn === this.choice.turn)
      ? this.choice.turn
      : '';

    this.directionButton.hidden = cursor.hasTrack;
    this.startHeightRow.hidden = cursor.hasTrack;
    const isLift = course === 'lift';
    this.liftHeightRow.hidden = !isLift;
    if (isLift) {
      const liftRise = info[RideInfo.TowerHeight] || DEFAULT_LIFT_RISE_LEVELS;
      const editable = !this.rideBusy(info);
      this.liftHeightLabel.textContent = `Lift rise: ${liftRise} levels (${MIN_LIFT_RISE_LEVELS}–${MAX_LIFT_RISE_LEVELS})`;
      this.lowerLiftButton.disabled = !editable || liftRise <= MIN_LIFT_RISE_LEVELS;
      this.raiseLiftButton.disabled = !editable || liftRise >= MAX_LIFT_RISE_LEVELS;
    }
    if (this.startRaiseRide !== ride.id) {
      this.startRaiseRide = ride.id;
      this.startRaise = 0;
    }
    this.startHeightLabel.textContent =
      this.startRaise === 0 ? 'Start on the ground' : `Start ${this.startRaise} above ground`;
    const isGolf = course === 'golf';
    this.golfHoleSection.hidden = !isGolf;
    this.slopesRow.hidden = palette.slopes.size <= 1;
    this.banksRow.hidden = palette.banks.size <= 1;
    const point = this.selection ? this.selectionBuildPoint() : null;
    const heading = point?.dir ?? cursor.dir;
    const diagonal = isDiagonal(heading);
    this.stationButton.hidden = !palette.turns.has('station');
    this.stationButton.disabled = diagonal;
    for (const [turn, button] of this.turnButtons) {
      const eighth = turn === 'eighthLeft' || turn === 'eighthRight';
      const supported = palette.turns.has(turn);
      button.hidden =
        !supported || (eighth ? !ride.def.trackRules?.diagonal : diagonal && turn !== 'straight');
      if (eighth) button.disabled = !(point || cursor.hasTrack);
    }
    this.specialSelect.disabled = diagonal;
    const canChoose = (choice: PieceChoice): boolean =>
      point
        ? Boolean(resolveBuild(point, choice, ride.type))
        : Boolean(resolvePiece(cursor, choice, ride.type));
    for (const [slope, button] of this.slopeButtons) {
      button.hidden = !palette.slopes.has(slope);
      button.disabled = diagonal && !canChoose({ ...this.choice, slope });
    }
    for (const [bank, button] of this.bankButtons) {
      button.hidden = !palette.banks.has(bank);
      button.disabled = diagonal && !canChoose({ ...this.choice, bank });
    }
    this.heightLine.textContent = point
      ? `Building ${point.end} the selected piece at height ${point.z / TRACK_STEPS_PER_LEVEL}`
      : this.selection
        ? ''
        : cursor.hasTrack
          ? `Track end at height ${info[RideInfo.CursorZ] / TRACK_STEPS_PER_LEVEL}`
          : '';
    const build = point ? resolveBuild(point, this.choice, ride.type) : undefined;
    const piece = this.selection ? build?.piece : resolvePiece(cursor, this.choice, ride.type);
    this.placeButton.disabled = !piece || singlePlatform || (closed && !this.selection);
    this.driveRow.hidden = palette.modes.size <= 1;
    const modes = piece ? allowedModes(piece, ride.type) : [PieceMode.Normal];
    const current = this.modeSelect.dataset.options;
    if (current !== modes.join(',')) {
      this.modeSelect.dataset.options = modes.join(',');
      this.modeSelect.replaceChildren(
        ...modes.map((mode) => new Option(MODE_LABELS[mode], String(mode))),
      );
    }
    if (!modes.includes(this.mode)) this.mode = PieceMode.Normal;
    this.modeSelect.value = String(this.mode);
    const busy = this.rideBusy(info);
    const selected = this.selected();
    const refusal = busy || closed || this.circuitPreview ? undefined : this.ghost()?.status;
    const previewRefusal =
      refusal !== undefined && refusal !== TrackResult.Ok && refusal !== TrackResult.Blocked
        ? feedbackMessage(FeedbackDomain.Track, refusal).text
        : '';
    this.costLine.textContent = busy
      ? 'Close the ride and wait for its train to return before changing the track.'
      : previewRefusal ||
        (selected && !point
          ? openEnds(selected).length === 0
            ? 'This piece is joined on both sides: demolish it to rebuild this section.'
            : 'Press Build before this piece to extend the track backward from here.'
          : hireDockReady && this.buildMode !== 'track'
            ? this.buildMode === 'entrance'
              ? 'Dock ready! Click a highlighted tile beside the dock to place the Entrance, or switch to Track for optional water track.'
              : 'Click a highlighted tile beside the dock to place the Exit.'
            : closed && !this.selection
              ? !hasEntrance
                ? `${layout}. Place an entrance next to the station.`
                : !hasExit
                  ? course === 'lift'
                    ? 'Place the upper exit beside the shaft.'
                    : 'Place an exit next to the station.'
                  : !tested
                    ? 'Test the ride before opening it.'
                    : `${layout}. Remove a piece to change the layout.`
              : piece
                ? `${circuitLabel(flags, course)}. ${piece.name}: ${dollars(piece.cost)} of ${dollars(snapshot.park.cash)} cash`
                : 'No piece fits those controls here.');
    const win = this.window;
    if (win) {
      const summary =
        this.buildMode === 'track'
          ? `${ride.def.name} ${ride.id + 1}`
          : `Place ${this.buildMode} · Tap station`;
      const pillSig = `${this.buildMode}:${summary}:${this.placeButton.disabled}:${cursor.hasTrack}`;
      if (pillSig !== this.mobilePillSignature) {
        this.mobilePillSignature = pillSig;
        win.setCollapsedSummary(summary);
        win.setMobileQuickActions(
          this.buildMode === 'track'
            ? [
                ...(!cursor.hasTrack
                  ? [
                      {
                        id: 'coaster-rotate',
                        label: 'Rotate station',
                        icon: 'rotateRight' as IconName,
                        text: 'Rotate',
                        onClick: () => {
                          this.startDir = (this.startDir + 1) & 3;
                        },
                      },
                    ]
                  : []),
                {
                  id: 'coaster-build',
                  label: 'Build piece',
                  icon: 'build',
                  text: 'Build',
                  onClick: () => this.placeAtCursor(),
                },
                {
                  id: 'coaster-undo',
                  label: 'Demolish last piece',
                  icon: 'demolish',
                  onClick: () => this.removeLast(),
                },
              ]
            : [],
        );
      }
    }
  }

  private rideBusy(info: Int32Array): boolean {
    return (
      info[RideInfo.State] === RideState.Open ||
      info[RideInfo.State] === RideState.Testing ||
      info[RideInfo.Phase] === RidePhase.Loading ||
      info[RideInfo.Phase] === RidePhase.Running ||
      info[RideInfo.Phase] === RidePhase.Unloading
    );
  }

  private refreshSelectionControls(ride: RideSummary | undefined, snapshot: Snapshot): void {
    const piece = this.selected();
    const hasTrack =
      ride !== undefined && decodeCursor(this.infoAt(ride)[RideInfo.Cursor]).hasTrack;
    if (piece) {
      const position = sectionPosition(snapshot, piece.id);
      this.selectionLine.textContent = `Selected piece ${position.index + 1} of ${position.count} · ${pieceLabel(piece)}`;
    } else {
      this.selectionLine.textContent = hasTrack
        ? 'Building from the end of the track. Click a piece of track to edit from it.'
        : 'Click a tile to place the station (Z or R to rotate).';
    }
    this.selectionBox.classList.toggle('is-idle', !piece);
    this.previousButton.disabled = piece ? piece.prev < 0 : !hasTrack;
    this.nextButton.disabled = !piece || piece.next < 0;
    this.trackEndButton.disabled = !piece;
    this.buildBeforeButton.hidden = !piece || !openEnds(piece).includes('before');
    this.buildBeforeButton.setAttribute('aria-pressed', String(this.buildEnd === 'before'));
    const removeLabel = piece ? 'Demolish selected piece' : 'Demolish last piece';
    this.removeButton.textContent = removeLabel;
    this.removeButton.title = `${removeLabel} (Delete / Backspace)`;
  }

  private singlePlatformBuilt(ride: RideSummary): boolean {
    const course = ride.def.trackRules?.course;
    return course === 'lift' && this.infoAt(ride)[RideInfo.TrackPieces] > 0;
  }

  private describeRide(ride: RideSummary): string {
    const o = ride.index * RIDE_INFO_STRIDE;
    const info = this.actions.snapshot()!.rideInfo;
    const flags = info[o + RideInfo.Flags];
    const tested = (flags & RideFlag.Tested) !== 0;
    const state = STATE_NAMES[info[o + RideInfo.State] as RideState] ?? 'Unknown';
    const ratings = tested
      ? `Excitement ${rating(info[o + RideInfo.Excitement])}\nIntensity  ${rating(info[o + RideInfo.Intensity])}\nNausea     ${rating(info[o + RideInfo.Nausea])}`
      : 'Ratings: run a test';
    return [
      `${ride.def.name} ${ride.id + 1} · ${state}, ${PHASE_NAMES[info[o + RideInfo.Phase]] ?? ''}`,
      `Track ${info[o + RideInfo.TrackPieces]} pieces · ${circuitLabel(flags, ride.def.trackRules?.course)}`,
      `Entrance ${flags & RideFlag.EntrancePlaced ? 'yes' : 'no'} · Exit ${flags & RideFlag.ExitPlaced ? 'yes' : 'no'} · Queue ${flags & RideFlag.QueueConnected ? 'linked' : 'not linked'}`,
      `Waiting ${info[o + RideInfo.QueueLength]} · Served ${info[o + RideInfo.GuestsServed]}`,
      ratings,
    ].join('\n');
  }

  private row(label: string, control: HTMLElement): HTMLElement {
    const row = document.createElement('label');
    row.className = 'coaster-row';
    const text = document.createElement('span');
    text.textContent = label;
    row.append(text, control);
    return row;
  }

  private select(
    options: ReadonlyArray<readonly [string, string]>,
    change: (value: string) => void,
  ): HTMLSelectElement {
    const select = document.createElement('select');
    for (const [value, label] of options) select.append(new Option(label, value));
    select.addEventListener('change', () => change(select.value));
    return select;
  }

  private glyphButton(name: IconName, label: string, click: () => void): HTMLButtonElement {
    const button = this.button('', click);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.add('glyph-button');
    button.append(icon(name, 16));
    return button;
  }

  private button(label: string, click: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', click);
    return button;
  }
}
