import { track } from '../browser-events';
import { capDevicePixelRatio } from '../input/camera-controls';
import {
  clampHeadLook,
  findRideLeadCars,
  pov3DToWorld,
  PovTrainTracker,
  samplePovSpline,
} from '../render/coaster-pov-camera';
import type { PovCameraFrame } from '../render/coaster-pov-camera';
import type { PovClearanceAuditSummary } from '../render/coaster-pov-clearance-audit';
import { CoasterPovCanvas2DFallback, CoasterPovWebGL2Renderer } from '../render/coaster-pov';
import type { PovHorizonBiome } from '../render/coaster-pov-horizon';
import type { PovLightingPreset } from '../render/coaster-pov';
import type { MapData } from '../render/renderer';
import { spritePages } from '../render/sprite-pages';
import type { Snapshot } from '../worker/snapshot';
import { button, element, setText } from './dom';
import { icon } from './icons';

export interface CoasterPovOpenOptions {
  lighting?: PovLightingPreset;
  hud?: boolean;
  carOverlay?: boolean;
  trainIndex?: number;
}

export interface CoasterPovState {
  active: boolean;
  rideId: number | null;
  rideName: string;
  lighting: PovLightingPreset;
  hudVisible: boolean;
  carOverlayVisible: boolean;
  trainIndex: number;
  trainCount: number;
  speedKmh: number;
  heightM: number;
  verticalG: number;
  pitchDeg: number;
  /** Alias of `pitchDeg` for deterministic trailer/capture drivers. */
  slopeDeg: number;
  rollDeg: number;
  yawDeg: number;
  lookPitchDeg: number;
  progress: number;
  /** Alias of `progress` for deterministic trailer/capture drivers. */
  trackProgress: number;
  fps: number;
  backend: 'webgl2' | 'canvas2d' | 'none';
  modelsLoaded: boolean;
  /** Landscape family of the backdrop outside the park, matched to the park's biome. */
  horizonBiome: PovHorizonBiome;
  splashActive: boolean;
  lensWetness: number;
}

export interface CoasterPovLookInput {
  yawDeg?: number;
  pitchDeg?: number;
  yawRad?: number;
  pitchRad?: number;
}

export interface CoasterPovApi {
  open(rideId: number, options?: CoasterPovOpenOptions): boolean;
  close(): void;
  setLook(yawRadOrOpts: number | CoasterPovLookInput, pitchRad?: number): void;
  setLighting(preset: PovLightingPreset): void;
  setHudVisible(visible: boolean): void;
  setCarOverlayVisible(visible: boolean): void;
  awaitModels(): Promise<void>;
  getState(): CoasterPovState;
  /**
   * Counts what the active backend would draw inside any coaster's clearance envelope for the
   * current park (`remaining` is 0 when clear). `unfiltered` audits the scene with clearance off.
   */
  auditClearance(options?: { unfiltered?: boolean }): Promise<PovClearanceAuditSummary | null>;
}

declare global {
  interface Window {
    __coasterPov?: CoasterPovApi;
  }
}

const KEY_TURN_RATE = 1.9; // rad/s for arrow/Q/E head-look
const DRAG_SENSITIVITY = 0.0055; // rad per CSS px
const RECENTER_DECAY = 8.5; // smooth exponential recenter rate
const TELEMETRY_INTERVAL_MS = 60;

/**
 * Fullscreen / theater-mode First-Person 3D Coaster Cam overlay ("Ride POV").
 * Creates its WebGL2 context lazily on open and destroys all GPU resources on close.
 */
export class CoasterPovOverlay {
  private readonly root: HTMLElement;
  private readonly canvasHost: HTMLElement;
  private readonly hudLayer: HTMLElement;
  private readonly dayBtn: HTMLButtonElement;
  private readonly goldenBtn: HTMLButtonElement;
  private readonly carBtn: HTMLButtonElement;
  private readonly hudBtn: HTMLButtonElement;
  private readonly trainGroup: HTMLElement;
  private readonly trainLabel: HTMLElement;
  private readonly fallbackBanner: HTMLElement;

  private readonly rideNameEl: HTMLElement;
  private readonly speedValEl: HTMLElement;
  private readonly heightValEl: HTMLElement;
  private readonly gValEl: HTMLElement;

  private canvas: HTMLCanvasElement | null = null;
  private webglRenderer: CoasterPovWebGL2Renderer | null = null;
  private fallbackRenderer: CoasterPovCanvas2DFallback | null = null;
  private backend: 'webgl2' | 'canvas2d' | 'none' = 'none';

  private readonly tracker = new PovTrainTracker();
  private activeRideId: number | null = null;
  private activeRideName = '';
  private lighting: PovLightingPreset = 'day';
  private hudVisible = true;
  private carOverlayVisible = true;
  private trainIndex = 0;
  private trainCount = 1;

  private yaw = 0;
  private pitch = 0;
  private recentering = false;
  private dragging = false;
  private dragPointerId = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private readonly heldKeys = new Set<string>();

  private lastFrame: PovCameraFrame | null = null;
  private lastTimeMs = 0;
  private openStartMs = 0;
  private lastTelemetryMs = -Infinity;
  private fps = 60;

  private readonly getSnapshot: () => Snapshot | null;
  private readonly getMap: () => MapData | null;
  private readonly onPlayUi?: (cue: 'open' | 'close' | 'click') => void;
  private readonly onPlaySplash?: (intensity: number) => void;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundResize: () => void;

  constructor(
    parent: HTMLElement,
    options: {
      snapshot: () => Snapshot | null;
      map: () => MapData | null;
      playUi?: (cue: 'open' | 'close' | 'click') => void;
      playSplash?: (intensity: number) => void;
    },
  ) {
    this.getSnapshot = options.snapshot;
    this.getMap = options.map;
    this.onPlayUi = options.playUi;
    this.onPlaySplash = options.playSplash;

    this.root = element('div', 'coaster-pov-overlay');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Coaster Cam Ride POV');
    this.root.hidden = true;

    this.canvasHost = element('div', 'coaster-pov-canvas-host');
    this.hudLayer = element('div', 'coaster-pov-hud');

    // Top control bar
    const topBar = element('div', 'coaster-pov-topbar');

    // Lighting preset toggle (Day / Golden Hour)
    const lightingGroup = element('div', 'coaster-pov-pill-group');
    lightingGroup.setAttribute('role', 'group');
    lightingGroup.setAttribute('aria-label', 'Lighting preset');
    this.dayBtn = button('Day', () => this.setLighting('day'), 'coaster-pov-btn');
    this.dayBtn.prepend(icon('sun', 16));
    this.dayBtn.title = 'Bright sunlit day sky (G)';
    this.goldenBtn = button(
      'Golden Hour',
      () => this.setLighting('golden-hour'),
      'coaster-pov-btn',
    );
    this.goldenBtn.title = 'Warm sunset sky & glowing pathway lamps (G)';
    lightingGroup.append(this.dayBtn, this.goldenBtn);

    // Train switcher (visible when multiple trains exist)
    this.trainGroup = element('div', 'coaster-pov-pill-group');
    this.trainGroup.setAttribute('role', 'group');
    this.trainGroup.setAttribute('aria-label', 'Switch train');
    const prevTrainBtn = button('<', () => this.stepTrain(-1), 'coaster-pov-btn compact');
    prevTrainBtn.title = 'Previous train ([)';
    prevTrainBtn.setAttribute('aria-label', 'Previous train');
    this.trainLabel = element('span', 'coaster-pov-train-label', 'Train 1 / 1');
    const nextTrainBtn = button('>', () => this.stepTrain(1), 'coaster-pov-btn compact');
    nextTrainBtn.title = 'Next train (])';
    nextTrainBtn.setAttribute('aria-label', 'Next train');
    this.trainGroup.append(prevTrainBtn, this.trainLabel, nextTrainBtn);
    this.trainGroup.hidden = true;

    // View & Car toggles
    const viewGroup = element('div', 'coaster-pov-pill-group');
    this.carBtn = button(
      'Car Nose',
      () => this.setCarOverlayVisible(!this.carOverlayVisible),
      'coaster-pov-btn',
    );
    this.carBtn.title = 'Toggle front car nose & lap bar (V)';
    const recenterBtn = button('Recenter', () => this.recenterLook(), 'coaster-pov-btn');
    recenterBtn.title = 'Recenter head-look forward (C or double-click)';
    this.hudBtn = button('Hide HUD', () => this.setHudVisible(false), 'coaster-pov-btn');
    this.hudBtn.title = 'Toggle clean cinematic HUD-free view (H)';
    viewGroup.append(this.carBtn, recenterBtn, this.hudBtn);

    // Exit button
    const closeBtn = button('Exit POV', () => this.close(), 'coaster-pov-btn coaster-pov-close');
    closeBtn.prepend(icon('close', 16));
    closeBtn.title = 'Return to isometric park view (Esc)';

    topBar.append(lightingGroup, this.trainGroup, viewGroup, closeBtn);

    // Fallback notice (only shown if WebGL2 is unavailable)
    this.fallbackBanner = element(
      'div',
      'coaster-pov-fallback-banner',
      'WebGL2 unavailable — showing lightweight 3D preview',
    );
    this.fallbackBanner.hidden = true;

    // Bottom bar: Live Telemetry Chip + Controls hint
    const bottomBar = element('div', 'coaster-pov-bottombar');
    const telemetry = element('div', 'coaster-pov-telemetry');
    this.rideNameEl = element('div', 'coaster-pov-ride-name', 'Coaster');

    const metrics = element('div', 'coaster-pov-metrics');
    const makeMetric = (label: string) => {
      const box = element('div', 'coaster-pov-metric');
      const val = element('span', 'coaster-pov-metric-val', '0');
      const lbl = element('span', 'coaster-pov-metric-lbl', label);
      box.append(val, lbl);
      metrics.append(box);
      return val;
    };
    this.speedValEl = makeMetric('km/h');
    this.heightValEl = makeMetric('Height');
    this.gValEl = makeMetric('Vert G');
    telemetry.append(this.rideNameEl, metrics);

    const hint = element(
      'div',
      'coaster-pov-hint',
      'Drag or Arrows / Q·E: Look · C / Dbl-click: Recenter · G: Lighting · H: Hide HUD · V: Car · Esc: Exit',
    );
    bottomBar.append(telemetry, hint);

    this.hudLayer.append(topBar, this.fallbackBanner, bottomBar);
    this.root.append(this.canvasHost, this.hudLayer);
    parent.append(this.root);

    this.boundKeyDown = (e) => this.onKeyDown(e);
    this.boundKeyUp = (e) => this.onKeyUp(e);
    this.boundResize = () => this.resizeCanvas();

    window.__coasterPov = {
      open: (rideId, opts) => this.open(rideId, opts),
      close: () => this.close(),
      setLook: (yawRadOrOpts, pitchRad) => this.setLook(yawRadOrOpts, pitchRad),
      setLighting: (preset) => this.setLighting(preset),
      setHudVisible: (visible) => this.setHudVisible(visible),
      setCarOverlayVisible: (visible) => this.setCarOverlayVisible(visible),
      awaitModels: () => this.awaitModels(),
      getState: () => this.getState(),
      auditClearance: (options) => this.auditClearance(options?.unfiltered === true),
    };
  }

  get active(): boolean {
    return this.activeRideId !== null;
  }

  /** World fixed-point rider position for syncing positional park audio while in Coaster Cam. */
  audioFocusPosition(): { x: number; y: number; z: number } | null {
    if (!this.active || !this.lastFrame) return null;
    const [wx, wy, wz] = pov3DToWorld(this.lastFrame.eye);
    return { x: wx, y: wy, z: wz };
  }

  open(rideId: number, options: CoasterPovOpenOptions = {}): boolean {
    const snapshot = this.getSnapshot();
    const map = this.getMap();
    if (!snapshot || !map) return false;

    const alreadyOpen = this.activeRideId !== null;
    this.activeRideId = rideId;
    this.trainIndex = options.trainIndex ?? 0;
    if (options.lighting) this.lighting = options.lighting;
    if (options.hud !== undefined) this.hudVisible = options.hud;
    if (options.carOverlay !== undefined) this.carOverlayVisible = options.carOverlay;

    this.yaw = 0;
    this.pitch = 0;
    this.recentering = false;
    this.heldKeys.clear();
    this.tracker.reset();
    this.webglRenderer?.resetSplash();
    this.lastFrame = null;
    this.openStartMs = performance.now();
    this.lastTimeMs = this.openStartMs;
    this.lastTelemetryMs = -Infinity;

    // Ensure eager and world sprite categories are requested so trees/rides appear immediately
    spritePages.start();

    if (!alreadyOpen) {
      this.mountCanvas();
      window.addEventListener('keydown', this.boundKeyDown, true);
      window.addEventListener('keyup', this.boundKeyUp, true);
      window.addEventListener('resize', this.boundResize);
      this.root.hidden = false;
      this.onPlayUi?.('open');
    }

    this.syncControlsUi();
    this.resizeCanvas();
    // Render one immediate frame if snapshot is already available
    this.draw(performance.now());
    if (!alreadyOpen && this.active) track('opencoaster_coaster_cam_opened');
    return true;
  }

  close(): void {
    if (this.activeRideId === null) return;
    this.activeRideId = null;
    this.lastFrame = null;
    this.dragging = false;
    this.heldKeys.clear();
    this.tracker.reset();

    window.removeEventListener('keydown', this.boundKeyDown, true);
    window.removeEventListener('keyup', this.boundKeyUp, true);
    window.removeEventListener('resize', this.boundResize);

    this.unmountCanvas();
    this.root.hidden = true;
    this.onPlayUi?.('close');
  }

  setLook(yawRadOrOpts: number | CoasterPovLookInput, pitchRad = 0): void {
    let yaw: number;
    let pitch: number;
    if (typeof yawRadOrOpts === 'object' && yawRadOrOpts !== null) {
      yaw =
        yawRadOrOpts.yawRad !== undefined
          ? yawRadOrOpts.yawRad
          : yawRadOrOpts.yawDeg !== undefined
            ? (yawRadOrOpts.yawDeg * Math.PI) / 180
            : this.yaw;
      pitch =
        yawRadOrOpts.pitchRad !== undefined
          ? yawRadOrOpts.pitchRad
          : yawRadOrOpts.pitchDeg !== undefined
            ? (yawRadOrOpts.pitchDeg * Math.PI) / 180
            : this.pitch;
    } else {
      yaw = yawRadOrOpts;
      pitch = pitchRad;
    }
    const clamped = clampHeadLook(yaw, pitch);
    this.yaw = clamped.yaw;
    this.pitch = clamped.pitch;
    this.recentering = false;
    if (this.active) this.draw(performance.now());
  }

  recenterLook(): void {
    this.recentering = true;
  }

  setLighting(preset: PovLightingPreset): void {
    this.lighting = preset === 'golden-hour' ? 'golden-hour' : 'day';
    this.syncControlsUi();
    if (this.active) this.draw(performance.now());
  }

  setHudVisible(visible: boolean): void {
    this.hudVisible = Boolean(visible);
    this.syncControlsUi();
  }

  setCarOverlayVisible(visible: boolean): void {
    this.carOverlayVisible = Boolean(visible);
    this.syncControlsUi();
    if (this.active) this.draw(performance.now());
  }

  stepTrain(delta: number): void {
    const count = Math.max(1, this.trainCount);
    this.trainIndex = (((this.trainIndex + delta) % count) + count) % count;
    this.tracker.reset();
    this.syncControlsUi();
  }

  private async auditClearance(unfiltered: boolean): Promise<PovClearanceAuditSummary | null> {
    if (this.backend === 'none') return null;
    if (this.backend === 'webgl2') await this.awaitModels();
    const { auditPovClearance, summarizePovClearanceAudit } =
      await import('../render/coaster-pov-clearance-audit');
    // Read the snapshot only now and audit synchronously: snapshots are recycled to the worker
    // between frames, so one held across an await can be detached.
    const snapshot = this.getSnapshot();
    const map = this.getMap();
    if (!snapshot || !map) return null;
    const models = this.webglRenderer?.worldModelProvider ?? null;
    return summarizePovClearanceAudit(auditPovClearance(snapshot, map, models, !unfiltered));
  }

  async awaitModels(): Promise<void> {
    if (this.webglRenderer) {
      await this.webglRenderer.awaitModels();
      if (this.active) this.draw(performance.now());
    }
  }

  getState(): CoasterPovState {
    const f = this.lastFrame;
    const pitchDeg = f ? Math.round(f.pitchDeg * 10) / 10 : 0;
    const progress = f ? Math.round(f.progress * 10000) / 10000 : 0;
    return {
      active: this.active,
      rideId: this.activeRideId,
      rideName: this.activeRideName,
      lighting: this.lighting,
      hudVisible: this.hudVisible,
      carOverlayVisible: this.carOverlayVisible,
      trainIndex: this.trainIndex,
      trainCount: this.trainCount,
      speedKmh: f ? Math.round(f.speedKmh * 10) / 10 : 0,
      heightM: f ? Math.round(f.heightM * 10) / 10 : 0,
      verticalG: f ? Math.round(f.verticalG * 100) / 100 : 1,
      pitchDeg,
      slopeDeg: pitchDeg,
      rollDeg: f ? Math.round(f.rollDeg * 10) / 10 : 0,
      yawDeg: Math.round(((this.yaw * 180) / Math.PI) * 10) / 10,
      lookPitchDeg: Math.round(((this.pitch * 180) / Math.PI) * 10) / 10,
      progress,
      trackProgress: progress,
      fps: Math.round(this.fps),
      backend: this.backend,
      modelsLoaded: this.webglRenderer?.modelsLoaded ?? false,
      horizonBiome:
        this.webglRenderer?.horizonBiomeName ??
        this.fallbackRenderer?.horizonBiomeName ??
        'temperate',
      splashActive: this.webglRenderer?.splashActive ?? false,
      lensWetness: Math.round((this.webglRenderer?.lensWetness ?? 0) * 1000) / 1000,
    };
  }

  draw(nowMs: number): void {
    if (this.activeRideId === null) return;
    const snapshot = this.getSnapshot();
    const map = this.getMap();
    if (!snapshot || !map) return;

    const dtMs = Math.max(1, Math.min(100, nowMs - this.lastTimeMs));
    this.lastTimeMs = nowMs;
    const dtSec = dtMs / 1000;
    this.fps = this.fps * 0.92 + (1000 / dtMs) * 0.08;

    this.updateHeadLook(dtSec);

    const splines = this.webglRenderer
      ? this.webglRenderer.getSplines(snapshot, map)
      : this.fallbackRenderer
        ? this.fallbackRenderer.getSplines(snapshot)
        : null;
    const spline = splines?.get(this.activeRideId) ?? null;
    if (!spline) {
      // Ride was demolished while riding
      this.close();
      return;
    }

    this.activeRideName = spline.rideName;
    const tracked = this.tracker.sample(snapshot, spline, this.trainIndex, nowMs);
    this.trainIndex = tracked.trainIndex;
    this.trainCount = Math.max(1, tracked.trainCount);

    const leads = findRideLeadCars(snapshot, spline.rideId);
    const activeLeadRow = leads[this.trainIndex]?.carRowIndex ?? -1;

    const frame = samplePovSpline(spline, tracked.arcLength, {
      yawRad: this.yaw,
      pitchRad: this.pitch,
      speedKmh: tracked.speedKmh,
      backwards: tracked.backwards,
    });
    this.lastFrame = frame;

    const renderParams = {
      snapshot,
      map,
      pages: spritePages,
      frame,
      activeSpline: spline,
      activeLeadCarRowIndex: activeLeadRow,
      lighting: this.lighting,
      showCarOverlay: this.carOverlayVisible,
      timeSec: (nowMs - this.openStartMs) / 1000,
      onSplash: this.onPlaySplash,
    };

    if (this.webglRenderer) {
      this.webglRenderer.render(renderParams);
    } else if (this.fallbackRenderer) {
      this.fallbackRenderer.render(renderParams);
    }

    if (nowMs - this.lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
      this.lastTelemetryMs = nowMs;
      this.updateTelemetryDom(frame);
    }
  }

  dispose(): void {
    this.close();
    if (window.__coasterPov) delete window.__coasterPov;
    this.root.remove();
  }

  private mountCanvas(): void {
    this.unmountCanvas();
    const canvas = document.createElement('canvas');
    canvas.className = 'coaster-pov-canvas';
    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('dblclick', () => this.recenterLook());
    this.canvasHost.replaceChildren(canvas);
    this.canvas = canvas;

    try {
      this.webglRenderer = new CoasterPovWebGL2Renderer(canvas, () => {
        if (this.active) this.draw(performance.now());
      });
      this.fallbackRenderer = null;
      this.backend = 'webgl2';
      this.fallbackBanner.hidden = true;
    } catch {
      this.webglRenderer = null;
      this.fallbackRenderer = new CoasterPovCanvas2DFallback(canvas);
      this.backend = 'canvas2d';
      this.fallbackBanner.hidden = false;
    }
    this.resizeCanvas();
  }

  private unmountCanvas(): void {
    this.webglRenderer?.dispose();
    this.webglRenderer = null;
    this.fallbackRenderer?.dispose();
    this.fallbackRenderer = null;
    this.backend = 'none';
    this.canvas?.remove();
    this.canvas = null;
  }

  private resizeCanvas(): void {
    if (!this.canvas) return;
    const dpr = capDevicePixelRatio(window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(window.innerWidth * dpr));
    const height = Math.max(1, Math.round(window.innerHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private updateHeadLook(dtSec: number): void {
    let dYaw = 0;
    let dPitch = 0;
    if (this.heldKeys.has('arrowleft') || this.heldKeys.has('q')) dYaw -= 1;
    if (this.heldKeys.has('arrowright') || this.heldKeys.has('e')) dYaw += 1;
    if (this.heldKeys.has('arrowup')) dPitch += 1;
    if (this.heldKeys.has('arrowdown')) dPitch -= 1;

    if (dYaw !== 0 || dPitch !== 0) {
      this.recentering = false;
      const clamped = clampHeadLook(
        this.yaw + dYaw * KEY_TURN_RATE * dtSec,
        this.pitch + dPitch * KEY_TURN_RATE * 0.8 * dtSec,
      );
      this.yaw = clamped.yaw;
      this.pitch = clamped.pitch;
    } else if (this.recentering) {
      const factor = Math.exp(-RECENTER_DECAY * dtSec);
      this.yaw *= factor;
      this.pitch *= factor;
      if (Math.abs(this.yaw) < 0.003 && Math.abs(this.pitch) < 0.003) {
        this.yaw = 0;
        this.pitch = 0;
        this.recentering = false;
      }
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.dragging = true;
    this.dragPointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.recentering = false;
    this.canvas?.setPointerCapture(event.pointerId);
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.dragging || event.pointerId !== this.dragPointerId) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    const clamped = clampHeadLook(
      this.yaw + dx * DRAG_SENSITIVITY,
      this.pitch - dy * DRAG_SENSITIVITY,
    );
    this.yaw = clamped.yaw;
    this.pitch = clamped.pitch;
  }

  private onPointerUp(event: PointerEvent): void {
    if (event.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = -1;
    if (this.canvas?.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (key === 'h') {
      event.preventDefault();
      event.stopPropagation();
      this.setHudVisible(!this.hudVisible);
      return;
    }
    if (key === 'c') {
      event.preventDefault();
      event.stopPropagation();
      this.recenterLook();
      return;
    }
    if (key === 'g') {
      event.preventDefault();
      event.stopPropagation();
      this.setLighting(this.lighting === 'day' ? 'golden-hour' : 'day');
      return;
    }
    if (key === 'v') {
      event.preventDefault();
      event.stopPropagation();
      this.setCarOverlayVisible(!this.carOverlayVisible);
      return;
    }
    if (key === '[') {
      event.preventDefault();
      event.stopPropagation();
      this.stepTrain(-1);
      return;
    }
    if (key === ']') {
      event.preventDefault();
      event.stopPropagation();
      this.stepTrain(1);
      return;
    }
    if (
      key === 'arrowleft' ||
      key === 'arrowright' ||
      key === 'arrowup' ||
      key === 'arrowdown' ||
      key === 'q' ||
      key === 'e'
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.heldKeys.add(key);
    }
  }

  private onKeyUp(event: KeyboardEvent): void {
    if (!this.active) return;
    this.heldKeys.delete(event.key.toLowerCase());
  }

  private syncControlsUi(): void {
    this.hudLayer.hidden = !this.hudVisible;
    this.dayBtn.classList.toggle('is-active', this.lighting === 'day');
    this.goldenBtn.classList.toggle('is-active', this.lighting === 'golden-hour');
    this.carBtn.classList.toggle('is-active', this.carOverlayVisible);
    this.trainGroup.hidden = this.trainCount <= 1;
    setText(this.trainLabel, `Train ${this.trainIndex + 1} / ${this.trainCount}`);
  }

  private updateTelemetryDom(frame: PovCameraFrame): void {
    if (!this.hudVisible) return;
    setText(this.rideNameEl, this.activeRideName);
    setText(this.speedValEl, `${Math.round(frame.speedKmh)}`);
    setText(this.heightValEl, `${frame.heightM.toFixed(1)} m`);
    const gSign = frame.verticalG >= 0 ? '+' : '';
    setText(this.gValEl, `${gSign}${frame.verticalG.toFixed(1)} G`);
    this.gValEl.dataset.gZone =
      frame.verticalG < 0.15 ? 'airtime' : frame.verticalG > 3.2 ? 'high' : 'normal';
    this.trainGroup.hidden = this.trainCount <= 1;
    if (this.trainCount > 1) {
      setText(this.trainLabel, `Train ${this.trainIndex + 1} / ${this.trainCount}`);
    }
  }
}
