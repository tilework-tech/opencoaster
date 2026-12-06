import './editor.css';
import { pickTile } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import {
  entranceSideToDir,
  rotateEntranceSide,
  validateEntranceTile,
} from '../sim/editor/editor-commands';
import type { EditorTerrainPreset, EditorTerrainPresetKind } from '../sim/editor/editor-commands';
import { MAP_BORDER, OWNED, SALE_LAND, SALE_RIGHTS } from '../sim/map/tile-map';
import { SCENARIOS } from '../sim/scenario/catalog';
import type { EntranceSide, ScenarioDef, TerrainSurface } from '../sim/scenario/scenario';
import { button, downloadBytes, element, fileChooser } from '../ui/dom';
import { formatMoney } from '../ui/format';
import type { GameUI, ToolMode } from '../ui/game-ui';
import { objectiveText } from '../ui/title-screen';
import { historyArrowSvg } from '../ui/toolbar';
import type { UndoState } from '../worker/protocol';
import type { SimClient } from '../worker/sim-client';
import type { CustomScenarioRecord, CustomScenarioStore } from './custom-scenarios-store';
import { EditorIsoOverlay, type EditorStep2Tool, type OwnershipBrushMode } from './editor-overlay';
import { applyUnlockPreset, buildRulesPanelContent, type RulesSubTab } from './editor-rules-panel';
import { EditorUndoStack } from './editor-undo';
import {
  decodeScenarioImport,
  draftFromBuiltInScenario,
  draftToScenarioDef,
  encodeOcScenario,
} from './ocscenario-format';
import { createDraft } from './scenario-draft';
import type { ScenarioDraft } from './scenario-draft';

export type EditorStep = 1 | 2 | 3 | 4 | 5;

const MAP_SIZES = [48, 64, 80, 96] as const;

const BASE_SURFACES: ReadonlyArray<{ key: TerrainSurface; label: string }> = [
  { key: 'grass', label: 'Grass' },
  { key: 'sand', label: 'Sand' },
  { key: 'tundra-snow', label: 'Snow' },
  { key: 'rock', label: 'Rock' },
  { key: 'dirt', label: 'Dirt' },
];

const LANDSCAPE_PRESETS: ReadonlyArray<{
  kind: Exclude<EditorTerrainPresetKind, 'flat'>;
  label: string;
  blurb: string;
}> = [
  { kind: 'hills', label: 'Rolling Hills', blurb: 'Gentle wooded ridges & buildable valleys' },
  { kind: 'lakefront', label: 'Lakefront', blurb: 'Sparkling waterfront shore with open meadow' },
  { kind: 'island', label: 'Island', blurb: 'Surrounded by water with a guest causeway' },
  { kind: 'canyon', label: 'Canyon', blurb: 'Dramatic sheer cliffs above a winding river' },
];

const OWNERSHIP_FLAGS: Record<OwnershipBrushMode, number> = {
  owned: OWNED,
  'sale-land': SALE_LAND,
  'sale-rights': SALE_RIGHTS,
  outside: 0,
};

const SIDE_LABELS: Record<EntranceSide, string> = {
  north: 'North',
  east: 'East',
  south: 'South',
  west: 'West',
};

const STEP_META: ReadonlyArray<{ step: EditorStep; short: string; instruction: string }> = [
  {
    step: 1,
    short: '1. Landscape',
    instruction: 'Sculpt hills, sheer cliffs, and lakes anywhere on the map — free in the editor.',
  },
  {
    step: 2,
    short: '2. Borders & Gate',
    instruction: 'Paint owned park land & sale borders, then place the Park Entrance gate.',
  },
  {
    step: 3,
    short: '3. Build Park',
    instruction:
      'Optional: Build starting paths, coasters, scenery, or Zoo exhibits — everything is free in the editor.',
  },
  {
    step: 4,
    short: '4. Rules & Cash',
    instruction:
      'Configure your scenario name, win condition, starting budget, and available rides.',
  },
  {
    step: 5,
    short: '5. Save & Play',
    instruction: 'Review your readiness checklist, save or export your scenario, or start playing!',
  },
];

export interface IsometricEditorDependencies {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  sim: SimClient;
  camera: Camera;
  gameUi: GameUI;
  selectedTool: () => ToolMode;
  customScenarios: CustomScenarioStore;
  viewport: { width: number; height: number };
  rotateCamera: (direction: -1 | 1) => void;
  zoomCamera: (direction: -1 | 1) => void;
  /** Draws one immediate viewport frame so WebGL2 thumbnail capture reads live pixels. */
  drawFrameNow?: () => void;
  onEnterEditor: () => void;
  onExitToTitle: () => void;
  onPlayLiveScenario: (def: ScenarioDef) => void;
}

interface ReadinessItem {
  ok: boolean;
  label: string;
  detail: string;
  fixStep?: EditorStep;
  fixAction?: () => void;
}

function makeFreshDraft(width = 64, height = 64): ScenarioDraft {
  const draft = createDraft(`custom-${crypto.randomUUID()}`);
  draft.name = 'My Custom Park';
  draft.map = { width, height };
  applyUnlockPreset(draft, 'all');
  return draft;
}

/**
 * True In-Game Isometric Scenario Editor.
 * Runs live inside the real WebGL2 / Canvas2D OpenCoaster engine with a 5-step top wizard bar,
 * live isometric ownership painter & Park Entrance placement, full-engine build tools, rules
 * panel, lossless `.ocscenario` export/import, IndexedDB custom scenario storage, and Undo.
 */
export class IsometricScenarioEditor {
  private readonly bar: HTMLElement;
  private readonly stepPills = new Map<EditorStep, HTMLButtonElement>();
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly stepRow2: HTMLElement;
  private readonly floatingPanel: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly overlay: EditorIsoOverlay;
  private readonly undoStack: EditorUndoStack;

  private isActive = false;
  private step: EditorStep = 1;
  private draft: ScenarioDraft = makeFreshDraft();
  private presetKind: EditorTerrainPresetKind = 'flat';
  private presetSize: (typeof MAP_SIZES)[number] = 64;
  private presetSurface: TerrainSurface = 'grass';
  private presetSeed = 1;
  private presetPopoverOpen = false;
  private presetPopoverTab: 'blank' | 'generated' | 'remix' | 'import' = 'blank';
  private remixFilter = '';

  private step2Tool: EditorStep2Tool = 'ownership';
  private brushMode: OwnershipBrushMode = 'owned';
  private brushSize: 1 | 3 | 5 = 3;
  private entranceSide: EntranceSide = 'south';
  private hoverTile: [number, number] | null = null;
  private hoverClient: { x: number; y: number } | null = null;
  private draggingOwnership = false;
  private lastPaintedKey = '';

  private rulesTab: RulesSubTab = 'objective';
  private readonly rideFilter = { query: '' };
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastChecklistSig = '';

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onCanvasPointerDownBound: (e: PointerEvent) => void;
  private readonly onCanvasPointerMoveBound: (e: PointerEvent) => void;
  private readonly onCanvasPointerUpBound: (e: PointerEvent) => void;
  private readonly onCanvasPointerLeaveBound: () => void;
  private readonly barResizeObserver: ResizeObserver;

  constructor(private readonly deps: IsometricEditorDependencies) {
    this.overlay = new EditorIsoOverlay(deps.root);
    this.undoStack = new EditorUndoStack(deps.sim);
    this.undoStack.setOnChange(() => this.syncUndoButton());

    this.bar = element('header', 'iso-editor-bar');
    this.bar.setAttribute('aria-label', 'Scenario Editor');
    this.bar.hidden = true;

    // Row 1: Exit, 5 Step pills, Undo, Camera quick controls, Back / Next
    const row1 = element('div', 'iso-editor-row1');
    const exitBtn = button('Exit to Title', () => this.exitToTitle(), 'iso-btn iso-btn-ghost');
    const stepNav = element('nav', 'iso-step-nav');
    stepNav.setAttribute('aria-label', 'Scenario Editor steps');
    for (const meta of STEP_META) {
      const pill = button(meta.short, () => this.goToStep(meta.step), 'iso-step-pill');
      pill.dataset.step = String(meta.step);
      this.stepPills.set(meta.step, pill);
      stepNav.append(pill);
    }

    const historyGroup = element('div', 'iso-history-group');
    historyGroup.setAttribute('role', 'group');
    historyGroup.setAttribute('aria-label', 'Undo and Redo');

    this.undoBtn = button('', () => void this.triggerUndo(), 'iso-btn iso-btn-undo');
    this.undoBtn.append(historyArrowSvg('undo', 14), element('span', undefined, 'Undo (Ctrl+Z)'));
    this.undoBtn.dataset.action = 'undo';
    this.undoBtn.dataset.tool = 'undo';
    this.undoBtn.disabled = true;
    this.undoBtn.title = 'Nothing to undo (Ctrl+Z)';

    this.redoBtn = button('', () => void this.triggerRedo(), 'iso-btn iso-btn-redo');
    this.redoBtn.append(historyArrowSvg('redo', 14), element('span', undefined, 'Redo'));
    this.redoBtn.dataset.action = 'redo';
    this.redoBtn.dataset.tool = 'redo';
    this.redoBtn.disabled = true;
    this.redoBtn.title = 'Nothing to redo (Ctrl+Shift+Z)';

    historyGroup.append(this.undoBtn, this.redoBtn);

    const camGroup = element('div', 'iso-cam-group');
    camGroup.setAttribute('role', 'group');
    camGroup.setAttribute('aria-label', 'Camera controls');
    const rotL = button('', () => deps.rotateCamera(-1), 'iso-btn iso-btn-icon');
    rotL.append(rotateCameraSvg(-1));
    rotL.title = 'Rotate camera counter-clockwise (X)';
    rotL.setAttribute('aria-label', 'Rotate camera left');
    const rotR = button('', () => deps.rotateCamera(1), 'iso-btn iso-btn-icon');
    rotR.append(rotateCameraSvg(1));
    rotR.title = 'Rotate camera clockwise (Z)';
    rotR.setAttribute('aria-label', 'Rotate camera right');
    const zoomOut = button('−', () => deps.zoomCamera(-1), 'iso-btn iso-btn-icon');
    zoomOut.title = 'Zoom out';
    zoomOut.setAttribute('aria-label', 'Zoom out');
    const zoomIn = button('+', () => deps.zoomCamera(1), 'iso-btn iso-btn-icon');
    zoomIn.title = 'Zoom in';
    zoomIn.setAttribute('aria-label', 'Zoom in');
    camGroup.append(rotL, rotR, zoomOut, zoomIn);

    const navBtns = element('div', 'iso-nav-arrows');
    this.backBtn = button('← Back', () => this.goToStep((this.step - 1) as EditorStep), 'iso-btn');
    this.nextBtn = button(
      'Next →',
      () => this.goToStep((this.step + 1) as EditorStep),
      'iso-btn iso-btn-primary',
    );
    navBtns.append(this.backBtn, this.nextBtn);

    row1.append(exitBtn, stepNav, historyGroup, camGroup, navBtns);

    // Row 2: Active step tools & 1-line instruction
    this.stepRow2 = element('div', 'iso-editor-row2');
    this.bar.append(row1, this.stepRow2);

    this.floatingPanel = element('section', 'iso-editor-panel');
    this.floatingPanel.setAttribute('aria-label', 'Scenario Editor panel');
    this.floatingPanel.hidden = true;

    this.toast = element('div', 'iso-editor-toast');
    this.toast.setAttribute('role', 'status');
    this.toast.setAttribute('aria-live', 'polite');
    this.toast.hidden = true;

    this.fileInput = fileChooser((file) => void this.importFile(file));
    this.fileInput.accept = '.ocscenario,.ocsave,.json,application/json';
    this.fileInput.setAttribute('aria-label', 'Import scenario file');

    deps.root.append(this.bar, this.floatingPanel, this.toast, this.fileInput);

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onCanvasPointerDownBound = (e) => this.handleCanvasPointerDown(e);
    this.onCanvasPointerMoveBound = (e) => this.handleCanvasPointerMove(e);
    this.onCanvasPointerUpBound = (e) => this.handleCanvasPointerUp(e);
    this.onCanvasPointerLeaveBound = () => this.handleCanvasPointerLeave();

    window.addEventListener('keydown', this.onKeyDownBound, true);
    deps.canvas.addEventListener('pointerdown', this.onCanvasPointerDownBound, true);
    deps.canvas.addEventListener('pointermove', this.onCanvasPointerMoveBound, true);
    window.addEventListener('pointerup', this.onCanvasPointerUpBound, true);
    deps.canvas.addEventListener('pointerleave', this.onCanvasPointerLeaveBound);

    this.barResizeObserver = new ResizeObserver(() => {
      if (!this.isActive) return;
      const h = Math.ceil(this.bar.getBoundingClientRect().height);
      if (h > 0) deps.root.style.setProperty('--editor-bar-h', `${h}px`);
    });
    this.barResizeObserver.observe(this.bar);
  }

  get active(): boolean {
    return this.isActive;
  }

  /** Whether the native WebGL2/Canvas2D land overlay should stay visible (Step 2). */
  get wantsLandOverlay(): boolean {
    return this.isActive && this.step === 2;
  }

  /** True when the editor wants the simulation worker paused (always true while authoring). */
  get forcesPause(): boolean {
    return this.isActive;
  }

  /** Opens a fresh Blank Flat 64×64 park directly in the live isometric engine. */
  openFresh(): void {
    this.presetKind = 'flat';
    this.presetSize = 64;
    this.presetSurface = 'grass';
    this.presetSeed = 1;
    this.draft = makeFreshDraft(this.presetSize, this.presetSize);
    this.activate();
    this.startPreset({
      kind: this.presetKind,
      width: this.presetSize,
      height: this.presetSize,
      surface: this.presetSurface,
      seed: this.presetSeed,
    });
    this.goToStep(1);
    this.showToast('Scenario Editor ready — everything is free ($0) while authoring.');
  }

  /** Opens a saved Custom Scenario record directly in the live isometric editor. */
  async openCustomScenario(record: CustomScenarioRecord): Promise<void> {
    this.draft = structuredClone(record.draft);
    this.activate();
    this.undoStack.clear();
    try {
      await this.deps.sim.load(record.worldBytes, true);
      this.goToStep(1);
      this.showToast(`Editing "${this.draft.name}"`);
    } catch (err) {
      this.showToast(`Could not load scenario: ${(err as Error).message}`, true);
    }
  }

  /** Opens any built-in scenario directly in the live isometric editor for remixing. */
  openRemix(def: ScenarioDef): void {
    this.draft = draftFromBuiltInScenario(def);
    this.activate();
    this.undoStack.clear();
    this.deps.sim.startGame({
      seed: def.seed,
      width: def.mapWidth,
      height: def.mapHeight,
      initialGuests: 0,
      scenario: def,
      editorMode: true,
    });
    this.goToStep(1);
    this.showToast(`Remixing "${def.name}" — customize anything!`);
  }

  /** Cleanly exits Editor Mode (when returning to Title or starting live play). */
  deactivate(): void {
    if (!this.isActive) return;
    this.isActive = false;
    this.presetPopoverOpen = false;
    this.draggingOwnership = false;
    this.hoverTile = null;
    this.hoverClient = null;
    this.lastChecklistSig = '';
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.undoStack.clear();
    this.deps.root.classList.remove('editor-mode', 'editor-step-2');
    this.deps.root.style.removeProperty('--editor-bar-h');
    this.bar.hidden = true;
    this.floatingPanel.hidden = true;
    this.toast.hidden = true;
    this.overlay.hide();
    this.deps.gameUi.closeAllWindows();
    this.deps.gameUi.selectTool('select');
  }

  /** Called every animation frame to draw the Step 2 isometric overlay & keep Step 5 live. */
  renderFrame(dpr: number): void {
    if (!this.isActive) return;
    this.overlay.draw({
      active: this.isActive,
      showOwnership: this.step === 2,
      tool: this.step === 2 ? this.step2Tool : null,
      brushMode: this.brushMode,
      brushSize: this.brushSize,
      entranceSide: this.entranceSide,
      hoverTile: this.hoverTile,
      hoverClient: this.hoverClient,
      map: this.deps.sim.map,
      camera: this.deps.camera,
      viewport: this.deps.viewport,
      dpr,
    });
    if (this.step === 2) {
      this.updateStep2Badge();
    } else if (this.step === 5) {
      const sig = this.checklistSignature();
      if (sig !== this.lastChecklistSig) {
        this.lastChecklistSig = sig;
        this.renderFloatingPanel();
      }
    }
  }

  dispose(): void {
    this.barResizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDownBound, true);
    this.deps.canvas.removeEventListener('pointerdown', this.onCanvasPointerDownBound, true);
    this.deps.canvas.removeEventListener('pointermove', this.onCanvasPointerMoveBound, true);
    window.removeEventListener('pointerup', this.onCanvasPointerUpBound, true);
    this.deps.canvas.removeEventListener('pointerleave', this.onCanvasPointerLeaveBound);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.overlay.dispose();
    this.bar.remove();
    this.floatingPanel.remove();
    this.toast.remove();
    this.fileInput.remove();
  }

  private activate(): void {
    this.isActive = true;
    this.presetPopoverOpen = false;
    this.deps.root.classList.add('editor-mode');
    this.bar.hidden = false;
    this.deps.gameUi.closeAllWindows();
    this.deps.gameUi.selectTool('select');
    this.deps.onEnterEditor();
    this.syncUndoButton();
  }

  private startPreset(preset: EditorTerrainPreset): void {
    this.undoStack.clear();
    this.draft.map = { width: preset.width, height: preset.height };
    this.draft.seed = preset.seed;
    this.deps.sim.startGame({
      seed: preset.seed,
      width: preset.width,
      height: preset.height,
      initialGuests: 0,
      editorMode: true,
      editorPreset: preset,
    });
  }

  private exitToTitle(): void {
    this.deactivate();
    this.deps.onExitToTitle();
  }

  goToStep(next: EditorStep): void {
    const clamped = Math.max(1, Math.min(5, next)) as EditorStep;
    this.step = clamped;
    this.deps.root.classList.toggle('editor-step-2', clamped === 2);
    this.presetPopoverOpen = false;
    this.draggingOwnership = false;

    // Close conflicting tool windows when leaving Step 1/3 or entering Step 2/4/5.
    if (clamped === 2 || clamped === 4 || clamped === 5) {
      this.deps.gameUi.closeAllWindows();
      this.deps.gameUi.selectTool('select');
    } else if (clamped === 1) {
      this.deps.gameUi.closeAllWindows();
    }

    for (const [stepNum, pill] of this.stepPills) {
      pill.setAttribute('aria-current', stepNum === clamped ? 'step' : 'false');
      pill.classList.toggle('is-active', stepNum === clamped);
      pill.classList.toggle('is-done', stepNum < clamped);
    }
    this.backBtn.disabled = clamped === 1;
    this.nextBtn.hidden = clamped === 5;

    this.renderStepRow2();
    this.renderFloatingPanel();
  }

  /** Syncs the top-bar Undo/Redo button states with worker-level undo availability (Step 1/3 edits). */
  syncWorkerUndo(canUndo: boolean): void {
    this.undoStack.setWorkerCanUndo(canUndo);
  }

  syncWorkerUndoState(state: UndoState): void {
    this.undoStack.setWorkerUndoState(state);
  }

  private syncUndoButton(): void {
    this.undoBtn.disabled = !this.undoStack.canUndo;
    const undoLabel = this.undoStack.topLabel;
    this.undoBtn.title = undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo (Ctrl+Z)';

    this.redoBtn.disabled = !this.undoStack.canRedo;
    const redoLabel = this.undoStack.topRedoLabel;
    this.redoBtn.title = redoLabel
      ? `Redo: ${redoLabel} (Ctrl+Shift+Z)`
      : 'Nothing to redo (Ctrl+Shift+Z)';
  }

  private async triggerUndo(): Promise<void> {
    const undone = await this.undoStack.undo();
    if (undone) {
      this.showToast(`Undid: ${undone}`);
    }
  }

  private async triggerRedo(): Promise<void> {
    const redone = await this.undoStack.redo();
    if (redone) {
      this.showToast(`Redid: ${redone}`);
    }
  }

  private showToast(message: string, isError = false): void {
    this.toast.textContent = message;
    this.toast.classList.toggle('is-error', isError);
    this.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.hidden = true;
    }, 3600);
  }

  private renderStepRow2(): void {
    const meta = STEP_META[this.step - 1]!;
    const instruction = element('span', 'iso-step-instruction', meta.instruction);
    const actions = element('div', 'iso-step-actions');

    if (this.step === 1) {
      const landBtn = button(
        'Land (Sloped / Sheer)',
        () => {
          this.presetPopoverOpen = false;
          this.renderFloatingPanel();
          this.deps.gameUi.toggleWindow('land');
        },
        'iso-chip',
      );
      const waterBtn = button(
        'Water',
        () => {
          this.presetPopoverOpen = false;
          this.renderFloatingPanel();
          this.deps.gameUi.toggleWindow('water');
        },
        'iso-chip',
      );
      const clearBtn = button(
        'Clear / Bulldoze',
        () => {
          this.presetPopoverOpen = false;
          this.renderFloatingPanel();
          this.deps.gameUi.toggleWindow('clear');
        },
        'iso-chip',
      );
      const presetBtn = button(
        'New / Terrain Preset…',
        () => {
          this.presetPopoverOpen = !this.presetPopoverOpen;
          if (this.presetPopoverOpen) {
            this.deps.gameUi.closeAllWindows();
            this.deps.gameUi.selectTool('select');
          }
          this.renderStepRow2();
          this.renderFloatingPanel();
        },
        'iso-chip iso-chip-accent',
      );
      presetBtn.setAttribute('aria-expanded', String(this.presetPopoverOpen));
      actions.append(landBtn, waterBtn, clearBtn, presetBtn);
    } else if (this.step === 2) {
      const modeGroup = element('div', 'iso-tool-group');
      modeGroup.setAttribute('role', 'group');
      modeGroup.setAttribute('aria-label', 'Ownership painter');
      for (const [mode, label, dotClass] of [
        ['owned', 'Park Land (Owned)', 'dot-owned'],
        ['sale-land', 'Land for Sale', 'dot-sale-land'],
        ['sale-rights', 'Rights for Sale', 'dot-sale-rights'],
        ['outside', 'Outside Park', 'dot-outside'],
      ] as const) {
        const b = button(
          '',
          () => {
            this.step2Tool = 'ownership';
            this.brushMode = mode;
            this.renderStepRow2();
          },
          'iso-chip',
        );
        const dot = element('span', `iso-dot ${dotClass}`);
        dot.setAttribute('aria-hidden', 'true');
        b.append(dot, document.createTextNode(label));
        b.setAttribute(
          'aria-pressed',
          String(this.step2Tool === 'ownership' && this.brushMode === mode),
        );
        modeGroup.append(b);
      }

      const sizeGroup = element('div', 'iso-tool-group');
      sizeGroup.setAttribute('role', 'group');
      sizeGroup.setAttribute('aria-label', 'Brush size');
      for (const sz of [1, 3, 5] as const) {
        const b = button(
          `${sz}×${sz}`,
          () => {
            this.step2Tool = 'ownership';
            this.brushSize = sz;
            this.renderStepRow2();
          },
          'iso-chip iso-chip-compact',
        );
        b.setAttribute(
          'aria-pressed',
          String(this.step2Tool === 'ownership' && this.brushSize === sz),
        );
        sizeGroup.append(b);
      }

      const gateBtn = button(
        'Place Park Entrance',
        () => {
          this.step2Tool = 'entrance';
          this.renderStepRow2();
        },
        'iso-chip iso-chip-gate',
      );
      gateBtn.setAttribute('aria-pressed', String(this.step2Tool === 'entrance'));

      const rotGateBtn = button(
        `Rotate Gate (${SIDE_LABELS[this.entranceSide]})`,
        () => {
          this.step2Tool = 'entrance';
          this.entranceSide = rotateEntranceSide(this.entranceSide, 1);
          this.renderStepRow2();
        },
        'iso-chip',
      );
      rotGateBtn.title = 'Rotate Park Entrance facing direction (R or Z)';

      const badge = element('span', 'iso-step2-badge');
      badge.dataset.role = 'step2-badge';
      actions.append(modeGroup, sizeGroup, gateBtn, rotGateBtn, badge);
    } else if (this.step === 3) {
      for (const [id, label] of [
        ['paths', 'Paths'],
        ['ride-select', 'Rides & Coasters'],
        ['scenery', 'Scenery'],
        ['zoo', 'Zoo'],
        ['land', 'Land'],
        ['water', 'Water'],
        ['clear', 'Clear'],
      ] as const) {
        actions.append(button(label, () => this.deps.gameUi.toggleWindow(id), 'iso-chip'));
      }
    } else if (this.step === 4) {
      actions.append(
        button('Objective & Info', () => this.setRulesTab('objective'), 'iso-chip'),
        button('Finances & Pricing', () => this.setRulesTab('finances'), 'iso-chip'),
        button('Rides & Scenery', () => this.setRulesTab('unlocks'), 'iso-chip'),
      );
      const tabBtns = actions.querySelectorAll('button');
      const tabOrder: RulesSubTab[] = ['objective', 'finances', 'unlocks'];
      tabBtns.forEach((b, i) =>
        b.setAttribute('aria-pressed', String(tabOrder[i] === this.rulesTab)),
      );
    } else if (this.step === 5) {
      actions.append(button('Import File…', () => this.fileInput.click(), 'iso-chip'));
    }

    this.stepRow2.replaceChildren(actions, instruction);
    if (this.step === 2) this.updateStep2Badge();
  }

  private updateStep2Badge(): void {
    const badge = this.stepRow2.querySelector<HTMLElement>('[data-role="step2-badge"]');
    if (!badge) return;
    const map = this.deps.sim.map;
    const ownedCount = countOwnedTiles(map);
    const hasGate = (map?.entranceX ?? -1) >= 0;
    const text = `Owned: ${ownedCount} tiles · Gate: ${hasGate ? 'Placed' : 'Missing'}`;
    if (badge.textContent !== text) badge.textContent = text;
  }

  private setRulesTab(tab: RulesSubTab): void {
    this.rulesTab = tab;
    this.renderStepRow2();
    this.renderFloatingPanel();
  }

  private renderFloatingPanel(): void {
    if (this.step === 1 && this.presetPopoverOpen) {
      this.floatingPanel.hidden = false;
      this.floatingPanel.className = 'iso-editor-panel iso-panel-presets';
      this.floatingPanel.replaceChildren(this.buildPresetPopover());
      return;
    }

    if (this.step === 4) {
      this.floatingPanel.hidden = false;
      this.floatingPanel.className = 'iso-editor-panel iso-panel-rules';
      const header = element('div', 'iso-panel-header');
      header.append(
        element('h2', 'iso-panel-title', 'Scenario Rules, Cash & Unlocks'),
        button('Continue to Save & Play →', () => this.goToStep(5), 'iso-btn iso-btn-primary'),
      );
      const content = buildRulesPanelContent(
        this.draft,
        this.rulesTab,
        (tab) => this.setRulesTab(tab),
        (redraw) => {
          if (redraw) this.renderFloatingPanel();
        },
        this.rideFilter,
      );
      this.floatingPanel.replaceChildren(header, content);
      return;
    }

    if (this.step === 5) {
      this.floatingPanel.hidden = false;
      this.floatingPanel.className = 'iso-editor-panel iso-panel-finish';
      this.floatingPanel.replaceChildren(this.buildStep5Panel());
      return;
    }

    this.floatingPanel.hidden = true;
    this.floatingPanel.replaceChildren();
  }

  private buildPresetPopover(): HTMLElement {
    const wrap = element('div', 'iso-preset-popover');
    const head = element('div', 'iso-panel-header');
    head.append(
      element('h2', 'iso-panel-title', 'New / Start From…'),
      button(
        'Close',
        () => {
          this.presetPopoverOpen = false;
          this.renderStepRow2();
          this.renderFloatingPanel();
        },
        'iso-btn',
      ),
    );

    const tabs = element('div', 'iso-subtabs');
    tabs.setAttribute('role', 'tablist');
    for (const [id, label] of [
      ['blank', 'Blank Flat'],
      ['generated', 'Generated Landscape'],
      ['remix', 'Remix Scenario'],
      ['import', 'Import File'],
    ] as const) {
      const t = button(
        label,
        () => {
          this.presetPopoverTab = id;
          this.renderFloatingPanel();
        },
        'iso-subtab',
      );
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(this.presetPopoverTab === id));
      tabs.append(t);
    }

    const body = element('div', 'iso-preset-body');

    if (this.presetPopoverTab === 'blank' || this.presetPopoverTab === 'generated') {
      const sizeRow = element('div', 'iso-option-row');
      sizeRow.append(element('span', 'iso-option-label', 'Map size'));
      const sizeBtns = element('div', 'iso-chip-row');
      for (const sz of MAP_SIZES) {
        const b = button(
          `${sz}×${sz}`,
          () => {
            this.presetSize = sz;
            this.renderFloatingPanel();
          },
          'iso-chip',
        );
        b.setAttribute('aria-pressed', String(this.presetSize === sz));
        sizeBtns.append(b);
      }
      sizeRow.append(sizeBtns);

      const surfRow = element('div', 'iso-option-row');
      surfRow.append(element('span', 'iso-option-label', 'Base surface'));
      const surfBtns = element('div', 'iso-chip-row');
      for (const s of BASE_SURFACES) {
        const b = button(
          s.label,
          () => {
            this.presetSurface = s.key;
            this.renderFloatingPanel();
          },
          'iso-chip',
        );
        b.setAttribute('aria-pressed', String(this.presetSurface === s.key));
        surfBtns.append(b);
      }
      surfRow.append(surfBtns);
      body.append(sizeRow, surfRow);

      if (this.presetPopoverTab === 'blank') {
        const applyBtn = button(
          `Create ${this.presetSize}×${this.presetSize} Flat Park`,
          () => {
            this.presetKind = 'flat';
            this.applyPresetWithUndo();
          },
          'iso-btn iso-btn-primary',
        );
        body.append(element('div', 'iso-preset-footer', ''), applyBtn);
      } else {
        const grid = element('div', 'iso-landscape-grid');
        for (const p of LANDSCAPE_PRESETS) {
          const card = button(
            '',
            () => {
              this.presetKind = p.kind;
              this.applyPresetWithUndo();
            },
            'iso-landscape-card',
          );
          card.setAttribute('aria-pressed', String(this.presetKind === p.kind));
          card.append(element('strong', undefined, p.label), element('span', undefined, p.blurb));
          grid.append(card);
        }
        const rerollRow = element('div', 'iso-preset-actions');
        const rerollBtn = button(
          '🎲 Reroll Landscape',
          () => {
            if (this.presetKind === 'flat') this.presetKind = 'hills';
            this.presetSeed = ((this.presetSeed * 1664525 + 1013904223) >>> 0) % 999_999 || 1;
            this.applyPresetWithUndo();
          },
          'iso-btn iso-btn-primary',
        );
        rerollRow.append(rerollBtn);
        body.append(grid, rerollRow);
      }
    } else if (this.presetPopoverTab === 'remix') {
      const search = element('input', 'iso-search-input') as HTMLInputElement;
      search.type = 'search';
      search.placeholder = `Search all ${SCENARIOS.length} built-in scenarios…`;
      search.value = this.remixFilter;
      search.setAttribute('aria-label', 'Filter built-in scenarios');
      const list = element('div', 'iso-remix-list');
      const renderList = () => {
        const q = this.remixFilter.trim().toLowerCase();
        const items = q ? SCENARIOS.filter((s) => s.name.toLowerCase().includes(q)) : SCENARIOS;
        list.replaceChildren(
          ...items.map((def) => {
            const row = element('div', 'iso-remix-row');
            const info = element('div', 'iso-remix-info');
            info.append(
              element('strong', undefined, def.name),
              element(
                'span',
                'iso-remix-meta',
                `${def.mapWidth}×${def.mapHeight} · ${objectiveText(def)}`,
              ),
            );
            const loadBtn = button(
              'Load into Editor',
              () => {
                this.presetPopoverOpen = false;
                this.openRemix(def);
              },
              'iso-btn iso-btn-primary',
            );
            row.append(info, loadBtn);
            return row;
          }),
        );
      };
      search.addEventListener('input', () => {
        this.remixFilter = search.value;
        renderList();
      });
      renderList();
      body.append(search, list);
    } else {
      const hint = element(
        'p',
        'iso-help-text',
        'Open a lossless .ocscenario file, a saved .ocsave park, or a legacy .json scenario file to edit it in the live isometric world.',
      );
      const openBtn = button(
        'Choose File (.ocscenario / .ocsave / .json)…',
        () => this.fileInput.click(),
        'iso-btn iso-btn-primary',
      );
      body.append(hint, openBtn);
    }

    wrap.append(head, tabs, body);
    return wrap;
  }

  private applyPresetWithUndo(): void {
    const preset: EditorTerrainPreset = {
      kind: this.presetKind,
      width: this.presetSize,
      height: this.presetSize,
      surface: this.presetSurface,
      seed: this.presetSeed,
    };
    this.startPreset(preset);
    this.presetPopoverOpen = false;
    this.renderStepRow2();
    this.renderFloatingPanel();
    const label =
      this.presetKind === 'flat'
        ? `Blank Flat (${this.presetSize}×${this.presetSize})`
        : `${LANDSCAPE_PRESETS.find((p) => p.kind === this.presetKind)?.label ?? this.presetKind} (seed #${this.presetSeed})`;
    this.showToast(`Generated ${label}`);
  }

  private evaluateReadiness(): ReadinessItem[] {
    const map = this.deps.sim.map;
    const latest = this.deps.sim.latest;
    const ownedCount = countOwnedTiles(map);
    const ownedOk = ownedCount >= 9;

    const gx = map?.entranceX ?? -1;
    const gy = map?.entranceY ?? -1;
    const gateInBounds = map !== null && gx >= 0 && gy >= 0 && gx < map.width && gy < map.height;
    const gateIdx = gateInBounds ? gy * map.width + gx : -1;
    const gateDry = gateInBounds && (map.waterLevel[gateIdx] ?? 0) <= (map.heights[gateIdx] ?? 0);
    const gateOwned = gateInBounds && ((map.ownership?.[gateIdx] ?? 0) & OWNED) !== 0;
    const hasSpawns = (latest?.park.spawnCount ?? 0) > 0;
    const entranceOk = gateInBounds && gateDry && gateOwned && hasSpawns;

    let defOk = false;
    let defDetail: string;
    if (!this.draft.name.trim()) {
      defDetail = 'Give your scenario a name in Step 4.';
    } else {
      try {
        const def = draftToScenarioDef(
          this.draft,
          map?.width ?? this.draft.map.width,
          map?.height ?? this.draft.map.height,
        );
        defOk = true;
        defDetail = `"${def.name}" · ${formatMoney(def.startingCash)} cash · ${objectiveText(def)}`;
      } catch (err) {
        defDetail = (err as Error).message;
      }
    }

    return [
      {
        ok: ownedOk,
        label: 'Owned Park Land',
        detail: ownedOk
          ? `${ownedCount.toLocaleString()} owned park tiles ready.`
          : `Only ${ownedCount} owned tiles — paint at least 9 tiles of Park Land.`,
        fixStep: 2,
        fixAction: () => {
          this.step2Tool = 'ownership';
          this.brushMode = 'owned';
          this.goToStep(2);
        },
      },
      {
        ok: entranceOk,
        label: 'Park Entrance & Approach',
        detail: entranceOk
          ? `Park Entrance placed at (${gx}, ${gy}) and connected to the map edge.`
          : !gateInBounds
            ? 'No Park Entrance placed yet.'
            : !gateDry
              ? 'Park Entrance tile is underwater.'
              : !gateOwned
                ? 'Park Entrance must sit on owned Park Land.'
                : 'Park Entrance approach needs a clear footpath to the map edge.',
        fixStep: 2,
        fixAction: () => {
          this.step2Tool = 'entrance';
          this.goToStep(2);
        },
      },
      {
        ok: defOk,
        label: 'Scenario Name & Objective',
        detail: defDetail,
        fixStep: 4,
        fixAction: () => {
          this.rulesTab = 'objective';
          this.goToStep(4);
        },
      },
    ];
  }

  private checklistSignature(): string {
    const map = this.deps.sim.map;
    const latest = this.deps.sim.latest;
    return [
      countOwnedTiles(map),
      map?.entranceX ?? -1,
      map?.entranceY ?? -1,
      latest?.park.spawnCount ?? 0,
      this.draft.name,
      this.draft.objective.kind,
      this.draft.finance.startingCash,
    ].join('|');
  }

  private buildStep5Panel(): HTMLElement {
    const wrap = element('div', 'iso-finish-wrap');
    const items = this.evaluateReadiness();
    const allReady = items.every((item) => item.ok);
    this.lastChecklistSig = this.checklistSignature();

    const header = element('div', 'iso-panel-header');
    header.append(element('h2', 'iso-panel-title', 'Readiness Checklist & Launch'));

    const list = element('ul', 'iso-checklist');
    for (const item of items) {
      const li = element('li', item.ok ? 'iso-check-item is-ok' : 'iso-check-item is-warn');
      const badge = element('span', 'iso-check-mark');
      badge.setAttribute('aria-hidden', 'true');
      badge.append(checkBadgeSvg(item.ok));
      const text = element('div', 'iso-check-text');
      text.append(
        element('strong', undefined, item.label),
        element('span', undefined, item.detail),
      );
      li.append(badge, text);
      if (!item.ok && item.fixAction) {
        li.append(button('Fix', item.fixAction, 'iso-btn iso-btn-fix'));
      }
      list.append(li);
    }

    const actions = element('div', 'iso-finish-actions');
    const playBtn = button(
      'Play Scenario Now!',
      () => this.playScenarioNow(),
      'iso-btn iso-btn-play',
    );
    playBtn.disabled = !allReady;

    const saveLocalBtn = button(
      'Save to My Scenarios',
      () => void this.saveToMyScenarios(),
      'iso-btn iso-btn-primary',
    );
    saveLocalBtn.disabled = !allReady;

    const exportBtn = button(
      'Export File (.ocscenario)',
      () => void this.exportScenarioFile(),
      'iso-btn',
    );
    exportBtn.disabled = !allReady;

    actions.append(playBtn, saveLocalBtn, exportBtn);
    wrap.append(header, list, actions);
    return wrap;
  }

  private captureThumbnail(): string | undefined {
    try {
      this.deps.drawFrameNow?.();
      const src = this.deps.canvas;
      if (src.width <= 0 || src.height <= 0) return undefined;
      const thumb = document.createElement('canvas');
      thumb.width = 320;
      thumb.height = 200;
      const ctx = thumb.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(src, 0, 0, thumb.width, thumb.height);
      return thumb.toDataURL('image/png');
    } catch {
      return undefined;
    }
  }

  private playScenarioNow(): void {
    const map = this.deps.sim.map;
    if (!map) return;
    let def: ScenarioDef;
    try {
      def = draftToScenarioDef(this.draft, map.width, map.height);
    } catch (err) {
      this.showToast((err as Error).message, true);
      return;
    }
    this.deps.sim.command({ type: 'finalizeEditorScenario', scenario: def });
    this.deactivate();
    this.deps.onPlayLiveScenario(def);
  }

  private async saveToMyScenarios(): Promise<void> {
    const map = this.deps.sim.map;
    if (!map) return;
    try {
      const def = draftToScenarioDef(this.draft, map.width, map.height);
      const worldBytes = await this.deps.sim.save();
      const thumbnailDataUrl = this.captureThumbnail();
      await this.deps.customScenarios.put({
        id: this.draft.id,
        name: def.name,
        description: def.description,
        savedAt: Date.now(),
        mapWidth: map.width,
        mapHeight: map.height,
        objectiveText: objectiveText(def),
        startingCash: def.startingCash,
        thumbnailDataUrl,
        draft: structuredClone(this.draft),
        worldBytes,
      });
      this.showToast(`Saved "${def.name}" to My Scenarios!`);
    } catch (err) {
      this.showToast(`Could not save scenario: ${(err as Error).message}`, true);
    }
  }

  private async exportScenarioFile(): Promise<void> {
    const map = this.deps.sim.map;
    if (!map) return;
    try {
      this.draft.map = { width: map.width, height: map.height };
      const worldBytes = await this.deps.sim.save();
      const thumbnailDataUrl = this.captureThumbnail();
      const bytes = encodeOcScenario(this.draft, worldBytes, thumbnailDataUrl);
      const slug =
        this.draft.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'custom-park';
      downloadBytes(bytes, `${slug}.ocscenario`);
      this.showToast(`Exported ${slug}.ocscenario`);
    } catch (err) {
      this.showToast(`Could not export scenario: ${(err as Error).message}`, true);
    }
  }

  private async importFile(file: File): Promise<void> {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = decodeScenarioImport(bytes, file.name);
      this.undoStack.clear();
      if (decoded.kind === 'legacy-json') {
        this.draft = decoded.draft;
        this.deps.sim.startGame({
          seed: decoded.def.seed,
          width: decoded.def.mapWidth,
          height: decoded.def.mapHeight,
          initialGuests: 0,
          scenario: decoded.def,
          editorMode: true,
        });
      } else {
        this.draft = decoded.draft;
        await this.deps.sim.load(decoded.worldBytes, true);
      }
      this.presetPopoverOpen = false;
      this.renderStepRow2();
      this.renderFloatingPanel();
      this.showToast(`Imported "${this.draft.name}" into Scenario Editor.`);
    } catch (err) {
      this.showToast(`Could not import file: ${(err as Error).message}`, true);
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.isActive || event.isComposing) return;
    const key = event.key.toLowerCase();
    const target = event.target;
    const editable =
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    // Ctrl+Z / Cmd+Z undoes and Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y redoes editor actions (never collides with plain Z rotate!).
    if (!editable && !event.altKey) {
      const undoShortcut = (event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'z';
      const redoShortcut =
        ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'z') ||
        (event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'y');
      if (undoShortcut || redoShortcut) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          if (redoShortcut) void this.triggerRedo();
          else void this.triggerUndo();
        }
        return;
      }
    }

    if (editable || event.ctrlKey || event.metaKey || event.altKey) return;

    // Step 2 Park Entrance rotation via R or plain Z.
    if (this.step === 2 && this.step2Tool === 'entrance' && (key === 'r' || key === 'z')) {
      event.preventDefault();
      event.stopPropagation();
      this.entranceSide = rotateEntranceSide(this.entranceSide, 1);
      this.renderStepRow2();
      this.showToast(`Park Entrance facing ${SIDE_LABELS[this.entranceSide]}`);
    }
  }

  private pickCanvasTile(clientX: number, clientY: number): [number, number] | null {
    const map = this.deps.sim.map;
    if (!map) return null;
    const rect = this.deps.canvas.getBoundingClientRect();
    return pickTile(clientX - rect.left, clientY - rect.top, map, this.deps.camera, {
      width: rect.width,
      height: rect.height,
    });
  }

  private paintOwnershipAt(cx: number, cy: number): void {
    const map = this.deps.sim.map;
    if (!map || !map.ownership) return;
    const half = Math.floor(this.brushSize / 2);
    const x0 = Math.max(MAP_BORDER, cx - half);
    const y0 = Math.max(MAP_BORDER, cy - half);
    const x1 = Math.min(map.width - MAP_BORDER - 1, cx + half);
    const y1 = Math.min(map.height - MAP_BORDER - 1, cy + half);
    if (x0 > x1 || y0 > y1) return;

    const targetFlags = OWNERSHIP_FLAGS[this.brushMode];
    let anyDiff = false;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const prev = map.ownership[ty * map.width + tx]!;
        if (prev !== targetFlags) {
          this.undoStack.recordOwnershipTile(tx, ty, map.width, prev);
          anyDiff = true;
        }
      }
    }
    if (!anyDiff) return;
    this.deps.sim.command({
      type: 'setLandOwnership',
      x: x0,
      y: y0,
      width: x1 - x0 + 1,
      height: y1 - y0 + 1,
      flags: targetFlags,
    });
  }

  private handleCanvasPointerDown(event: PointerEvent): void {
    if (!this.isActive) return;

    // Step 1 / Step 3: worker-level UndoManager records terrain/water/build edits automatically
    // and pushes live UndoState updates via `syncWorkerUndoState`.
    if ((this.step === 1 || this.step === 3) && event.button === 0) {
      return;
    }

    if (this.step !== 2 || event.button !== 0) return;

    const tile = this.pickCanvasTile(event.clientX, event.clientY);
    if (!tile) return;

    event.preventDefault();
    event.stopPropagation();

    const [tx, ty] = tile;
    if (this.step2Tool === 'ownership') {
      this.draggingOwnership = true;
      this.lastPaintedKey = `${tx}:${ty}`;
      this.undoStack.beginOwnershipStroke();
      this.paintOwnershipAt(tx, ty);
    } else if (this.step2Tool === 'entrance') {
      const map = this.deps.sim.map;
      if (!map) return;
      const check = validateEntranceTile(map, tx, ty, this.entranceSide);
      if (!check.ok) {
        this.showToast(check.reason ?? 'Cannot place Park Entrance here.', true);
        return;
      }
      const side = this.entranceSide;
      void this.undoStack.pushSnapshotCheckpoint('Place Park Entrance').then(() => {
        this.deps.sim.command({
          type: 'placeEditorEntrance',
          x: tx,
          y: ty,
          side,
        });
        this.draft.entrance = { side, length: 4 };
        this.showToast(
          `Park Entrance placed at (${tx}, ${ty}) facing ${SIDE_LABELS[side]} (dir ${entranceSideToDir(side)}).`,
        );
      });
    }
  }

  private handleCanvasPointerMove(event: PointerEvent): void {
    if (!this.isActive || this.step !== 2) return;
    const rect = this.deps.canvas.getBoundingClientRect();
    const tile = this.pickCanvasTile(event.clientX, event.clientY);
    this.hoverTile = tile;
    this.hoverClient = { x: event.clientX - rect.left, y: event.clientY - rect.top };

    if (this.draggingOwnership && tile) {
      event.preventDefault();
      event.stopPropagation();
      const key = `${tile[0]}:${tile[1]}`;
      if (key !== this.lastPaintedKey) {
        this.lastPaintedKey = key;
        this.paintOwnershipAt(tile[0], tile[1]);
      }
    }
  }

  private handleCanvasPointerUp(event: PointerEvent): void {
    if (!this.draggingOwnership) return;
    event.stopPropagation();
    this.draggingOwnership = false;
    this.lastPaintedKey = '';
    const modeLabel: Record<OwnershipBrushMode, string> = {
      owned: 'Paint Park Land',
      'sale-land': 'Paint Land for Sale',
      'sale-rights': 'Paint Rights for Sale',
      outside: 'Clear Park Land',
    };
    this.undoStack.commitOwnershipStroke(modeLabel[this.brushMode]);
  }

  private handleCanvasPointerLeave(): void {
    if (!this.isActive) return;
    this.hoverTile = null;
    this.hoverClient = null;
  }
}

function rotateCameraSvg(direction: -1 | 1): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute(
    'd',
    direction < 0
      ? 'M3.5 6.5 A5 5 0 1 1 5 12.2 M3.5 2.8 L3.5 6.8 L7.5 6.8'
      : 'M12.5 6.5 A5 5 0 1 0 11 12.2 M12.5 2.8 L12.5 6.8 L8.5 6.8',
  );
  svg.append(path);
  return svg;
}

function checkBadgeSvg(ok: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ok ? 'M2.5 7.5 L5.5 10.5 L11.5 3.5' : 'M7 3 L7 8 M7 11 L7 11.2');
  svg.append(path);
  return svg;
}

function countOwnedTiles(map: MapData | null): number {
  const ownership = map?.ownership;
  if (!ownership) return 0;
  let count = 0;
  for (let i = 0; i < ownership.length; i++) {
    if ((ownership[i]! & OWNED) !== 0) count++;
  }
  return count;
}
