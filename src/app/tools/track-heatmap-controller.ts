import type { ObjectPickTarget } from '../../input/object-picking';
import type { Camera, Renderer } from '../../render/renderer';
import {
  buildTrackHeatmap,
  pickTrackHeatmapSample,
  type SpeedUnit,
  type TrackHeatmap,
  type TrackHeatmapMode,
} from '../../render/track-heatmap';
import { FeedbackDomain } from '../../sim/core/feedback';
import { RideResult } from '../../sim/rides/ride-results';
import { RIDE_CATALOG, type RideType } from '../../sim/rides/ride-types';
import type { RideTrackTelemetry } from '../../sim/vehicles/track-telemetry';
import { TrackHeatmapHud } from '../../ui/track-heatmap-hud';
import type { SimClient } from '../../worker/sim-client';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, type Snapshot } from '../../worker/snapshot';

const SPEED_UNIT_STORAGE_KEY = 'opencoaster.speed-unit.v1';

export interface TrackHeatmapState {
  readonly rideId: number | null;
  readonly mode: TrackHeatmapMode;
  readonly speedUnit: SpeedUnit;
  readonly telemetry: RideTrackTelemetry | null;
}

export interface TrackHeatmapControllerDeps {
  parent: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  sim: SimClient;
  camera: Camera;
  viewport: { width: number; height: number };
}

function loadSpeedUnit(): SpeedUnit {
  try {
    return localStorage.getItem(SPEED_UNIT_STORAGE_KEY) === 'mph' ? 'mph' : 'kmh';
  } catch {
    return 'kmh';
  }
}

function saveSpeedUnit(unit: SpeedUnit): void {
  try {
    localStorage.setItem(SPEED_UNIT_STORAGE_KEY, unit);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

function findRideRow(snapshot: Snapshot | null, rideId: number): number {
  if (!snapshot) return -1;
  for (let i = 0; i < snapshot.rides.count; i++) {
    if (snapshot.rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Id] === rideId) return i;
  }
  return -1;
}

function rideNameFromSnapshot(snapshot: Snapshot | null, rideId: number): string {
  const row = findRideRow(snapshot, rideId);
  if (row < 0 || !snapshot) return `Ride ${rideId + 1}`;
  const type = snapshot.rideInfo[row * RIDE_INFO_STRIDE + RideInfo.Type] as RideType;
  return `${RIDE_CATALOG[type]?.name ?? 'Ride'} ${rideId + 1}`;
}

/**
 * Coordinates the Coaster Track Speed & G-Force Heatmap across the Ride Inspector, Track
 * Construction panel, Renderer (WebGL2 & Canvas2D), legend bar, and hover segment tooltip.
 */
export class TrackHeatmapController {
  private readonly hud: TrackHeatmapHud;
  private rideId: number | null = null;
  private mode: TrackHeatmapMode = 'off';
  private speedUnit: SpeedUnit = loadSpeedUnit();
  private telemetry: RideTrackTelemetry | null = null;
  private heatmap: TrackHeatmap | null = null;
  private requestSeq = 0;
  private lastRideSignature = '';
  private lastFeedbackSeq = -1;
  private readonly listeners = new Set<(state: TrackHeatmapState) => void>();
  private lastHover: { clientX: number; clientY: number; pickedPieceId?: number } | null = null;

  constructor(private readonly deps: TrackHeatmapControllerDeps) {
    this.hud = new TrackHeatmapHud(deps.parent, {
      setMode: (mode) => {
        if (this.rideId !== null) this.setMode(this.rideId, mode);
      },
      toggleSpeedUnit: () => this.toggleSpeedUnit(),
      close: () => this.clear(),
    });
  }

  state(): TrackHeatmapState {
    return {
      rideId: this.rideId,
      mode: this.mode,
      speedUnit: this.speedUnit,
      telemetry: this.telemetry,
    };
  }

  subscribe(listener: (state: TrackHeatmapState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setMode(rideId: number, mode: TrackHeatmapMode): void {
    if (mode === 'off') {
      if (this.rideId === rideId || this.rideId === null) this.clear();
      return;
    }
    const rideChanged = this.rideId !== rideId;
    this.rideId = rideId;
    this.mode = mode;
    if (rideChanged) {
      this.telemetry = null;
      this.heatmap = null;
      this.lastRideSignature = '';
      this.deps.renderer.setTrackHeatmap?.(null);
    } else if (this.telemetry) {
      this.applyHeatmap();
    }
    this.refreshLegend();
    this.emit();
    if (rideChanged || !this.telemetry) {
      this.fetchTelemetry(rideId);
    }
  }

  toggleSpeedUnit(): void {
    this.speedUnit = this.speedUnit === 'kmh' ? 'mph' : 'kmh';
    saveSpeedUnit(this.speedUnit);
    this.refreshLegend();
    this.refreshHover();
    this.emit();
  }

  clear(onlyRideId?: number): void {
    if (onlyRideId !== undefined && this.rideId !== onlyRideId) return;
    if (this.mode === 'off' && this.rideId === null) return;
    this.rideId = null;
    this.mode = 'off';
    this.telemetry = null;
    this.heatmap = null;
    this.lastRideSignature = '';
    this.lastHover = null;
    this.requestSeq++;
    this.deps.renderer.setTrackHeatmap?.(null);
    this.hud.updateLegend('', 'off', null, this.speedUnit);
    this.emit();
  }

  /** Called every frame to watch for ride demolition, track edits, or completed test runs. */
  update(snapshot: Snapshot | null): void {
    if (this.mode === 'off' || this.rideId === null) return;
    const row = findRideRow(snapshot, this.rideId);
    if (!snapshot || row < 0) {
      this.clear();
      return;
    }
    const o = row * RIDE_INFO_STRIDE;
    const pieces = snapshot.rideInfo[o + RideInfo.TrackPieces];
    const flags = snapshot.rideInfo[o + RideInfo.Flags];
    const state = snapshot.rideInfo[o + RideInfo.State];
    const rideMode = snapshot.rideInfo[o + RideInfo.Mode];
    const cars = snapshot.rideInfo[o + RideInfo.CarsSet];
    const signature = `${this.rideId}:${pieces}:${flags & (RideFlag.Tested | RideFlag.CircuitComplete)}:${state}:${rideMode}:${cars}`;

    const testJustPassed =
      snapshot.feedback.seq !== this.lastFeedbackSeq &&
      snapshot.feedback.domain === FeedbackDomain.Ride &&
      snapshot.feedback.code === RideResult.TestPassed &&
      snapshot.feedback.subject === this.rideId;
    if (snapshot.feedback.seq !== this.lastFeedbackSeq) {
      this.lastFeedbackSeq = snapshot.feedback.seq;
    }

    if (signature !== this.lastRideSignature || testJustPassed) {
      this.lastRideSignature = signature;
      this.fetchTelemetry(this.rideId);
    }
  }

  hover(clientX: number, clientY: number, pickedTarget: ObjectPickTarget | null): void {
    if (!this.heatmap || this.mode === 'off') {
      this.lastHover = null;
      this.hud.hideTooltip();
      return;
    }
    const pickedPieceId =
      pickedTarget?.kind === 'ride' &&
      pickedTarget.rideId === this.heatmap.rideId &&
      pickedTarget.pieceId !== undefined
        ? pickedTarget.pieceId
        : undefined;
    this.lastHover = { clientX, clientY, pickedPieceId };
    this.refreshHover();
  }

  clearHover(): void {
    this.lastHover = null;
    this.hud.hideTooltip();
  }

  dispose(): void {
    this.clear();
    this.hud.dispose();
  }

  private fetchTelemetry(rideId: number): void {
    const seq = ++this.requestSeq;
    void this.deps.sim.requestTrackTelemetry(rideId).then((telemetry) => {
      if (seq !== this.requestSeq || this.rideId !== rideId || this.mode === 'off') return;
      this.telemetry = telemetry;
      this.applyHeatmap();
      this.refreshLegend();
      this.refreshHover();
      this.emit();
    });
  }

  private applyHeatmap(): void {
    if (this.mode === 'off' || !this.telemetry) {
      this.heatmap = null;
      this.deps.renderer.setTrackHeatmap?.(null);
      return;
    }
    this.heatmap = buildTrackHeatmap(this.telemetry, this.mode);
    this.deps.renderer.setTrackHeatmap?.(this.heatmap);
  }

  private refreshLegend(): void {
    if (this.rideId === null || this.mode === 'off') {
      this.hud.updateLegend('', 'off', null, this.speedUnit);
      return;
    }
    const rideName = rideNameFromSnapshot(this.deps.sim.latest, this.rideId);
    this.hud.updateLegend(rideName, this.mode, this.heatmap, this.speedUnit);
  }

  private refreshHover(): void {
    const hover = this.lastHover;
    const map = this.deps.sim.map;
    if (!hover || !this.heatmap || !map || this.mode === 'off') {
      this.hud.hideTooltip();
      return;
    }
    const rect = this.deps.canvas.getBoundingClientRect();
    const sample = pickTrackHeatmapSample(
      this.heatmap,
      map,
      this.deps.camera,
      this.deps.viewport,
      hover.clientX - rect.left,
      hover.clientY - rect.top,
      hover.pickedPieceId,
    );
    if (sample) this.hud.showTooltip(sample, this.speedUnit, hover.clientX, hover.clientY);
    else this.hud.hideTooltip();
  }

  private emit(): void {
    const current = this.state();
    for (const listener of this.listeners) listener(current);
  }
}
