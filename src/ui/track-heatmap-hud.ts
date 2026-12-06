import { speedQ8ToKmh } from '../sim/vehicles/speed-units';
import {
  formatLateralG,
  formatSignedG,
  formatSpeed,
  heatmapCssGradient,
  type ActiveTrackHeatmapMode,
  type HoveredTrackSample,
  type SpeedUnit,
  type TrackHeatmap,
  type TrackHeatmapMode,
} from '../render/track-heatmap';
import { button, element } from './dom';

const Q8 = 256;

export interface TrackHeatmapHudActions {
  setMode(mode: TrackHeatmapMode): void;
  toggleSpeedUnit(): void;
  close(): void;
}

const MODE_LABELS: Record<ActiveTrackHeatmapMode, string> = {
  speed: 'Speed',
  verticalG: 'Vertical G',
  lateralG: 'Lateral G',
};

/**
 * Compact floating Track Heatmap legend bar (bottom-center above status bar) and live
 * hover tooltip showing exact segment speed, Vertical G, and Lateral G.
 */
export class TrackHeatmapHud {
  readonly legend: HTMLElement;
  readonly tooltip: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly barEl: HTMLElement;
  private readonly minLabel: HTMLElement;
  private readonly midLabel: HTMLElement;
  private readonly maxLabel: HTMLElement;
  private readonly unitBtn: HTMLButtonElement;
  private readonly modeButtons = new Map<ActiveTrackHeatmapMode, HTMLButtonElement>();
  private readonly tipSpeed: HTMLElement;
  private readonly tipVert: HTMLElement;
  private readonly tipLat: HTMLElement;
  private readonly tipWarn: HTMLElement;

  constructor(parent: HTMLElement, actions: TrackHeatmapHudActions) {
    this.legend = element('div', 'track-heatmap-legend');
    this.legend.setAttribute('role', 'region');
    this.legend.setAttribute('aria-label', 'Track heatmap legend');
    this.legend.hidden = true;

    const topRow = element('div', 'track-heatmap-legend-top');
    this.titleEl = element('span', 'track-heatmap-title');
    this.summaryEl = element('span', 'track-heatmap-summary');

    const modeGroup = element('div', 'track-heatmap-modes');
    modeGroup.setAttribute('role', 'group');
    modeGroup.setAttribute('aria-label', 'Heatmap overlay mode');
    for (const mode of ['speed', 'verticalG', 'lateralG'] as const) {
      const btn = button(
        mode === 'speed' ? 'Speed' : mode === 'verticalG' ? 'Vert G' : 'Lat G',
        () => actions.setMode(mode),
        'ui-button track-heatmap-mode-btn',
      );
      btn.dataset.heatmapMode = mode;
      btn.setAttribute('aria-pressed', 'false');
      this.modeButtons.set(mode, btn);
      modeGroup.append(btn);
    }

    this.unitBtn = button(
      'km/h',
      () => actions.toggleSpeedUnit(),
      'ui-button track-heatmap-unit-btn',
    );
    this.unitBtn.title = 'Switch speed units between km/h and mph';
    this.unitBtn.setAttribute('aria-label', 'Toggle speed unit');

    const closeBtn = button('×', () => actions.close(), 'ui-button track-heatmap-close-btn');
    closeBtn.title = 'Hide track heatmap';
    closeBtn.setAttribute('aria-label', 'Close track heatmap');

    topRow.append(this.titleEl, this.summaryEl, modeGroup, this.unitBtn, closeBtn);

    const scaleRow = element('div', 'track-heatmap-scale');
    this.minLabel = element('span', 'track-heatmap-bound');
    this.midLabel = element('span', 'track-heatmap-bound track-heatmap-bound-mid');
    this.maxLabel = element('span', 'track-heatmap-bound');
    this.barEl = element('div', 'track-heatmap-bar');
    const labelsRow = element('div', 'track-heatmap-bounds');
    labelsRow.append(this.minLabel, this.midLabel, this.maxLabel);
    scaleRow.append(this.barEl, labelsRow);

    this.legend.append(topRow, scaleRow);

    this.tooltip = element('div', 'track-heatmap-tooltip');
    this.tooltip.setAttribute('role', 'status');
    this.tooltip.hidden = true;
    this.tipSpeed = element('div', 'track-heatmap-tip-row');
    this.tipVert = element('div', 'track-heatmap-tip-row');
    this.tipLat = element('div', 'track-heatmap-tip-row');
    this.tipWarn = element('div', 'track-heatmap-tip-warn');
    this.tipWarn.hidden = true;
    this.tooltip.append(this.tipSpeed, this.tipVert, this.tipLat, this.tipWarn);

    parent.append(this.legend, this.tooltip);
  }

  updateLegend(
    rideName: string,
    mode: TrackHeatmapMode,
    heatmap: TrackHeatmap | null,
    unit: SpeedUnit,
  ): void {
    if (mode === 'off') {
      this.legend.hidden = true;
      this.hideTooltip();
      return;
    }
    this.legend.hidden = false;
    this.legend.dataset.mode = mode;
    this.titleEl.textContent = `${rideName} · ${MODE_LABELS[mode]}`;
    this.unitBtn.textContent = unit === 'kmh' ? 'km/h' : 'mph';
    for (const [key, btn] of this.modeButtons) {
      btn.setAttribute('aria-pressed', String(key === mode));
    }
    this.barEl.style.background = heatmapCssGradient(mode);

    if (!heatmap) {
      this.summaryEl.textContent = 'Close circuit or run test for telemetry';
      this.minLabel.textContent = '—';
      this.midLabel.textContent = '';
      this.maxLabel.textContent = '—';
      return;
    }

    const t = heatmap.telemetry;
    if (mode === 'speed') {
      const minKmh = speedQ8ToKmh(t.minSpeedQ8);
      const maxKmh = speedQ8ToKmh(t.maxSpeedQ8);
      this.summaryEl.textContent = `Peak ${formatSpeed(maxKmh, unit)}`;
      this.minLabel.textContent = formatSpeed(heatmap.scaleMin, unit);
      this.midLabel.textContent = formatSpeed((heatmap.scaleMin + heatmap.scaleMax) / 2, unit);
      this.maxLabel.textContent = formatSpeed(heatmap.scaleMax, unit);
      this.summaryEl.dataset.min = formatSpeed(minKmh, unit);
    } else if (mode === 'verticalG') {
      const minG = t.minVerticalGQ8 / Q8;
      const maxG = t.maxVerticalGQ8 / Q8;
      this.summaryEl.textContent = `${formatSignedG(minG)} to ${formatSignedG(maxG)}`;
      this.minLabel.textContent = '-1.0 G (Air)';
      this.midLabel.textContent = '+1.0 G';
      this.maxLabel.textContent = '+3.8 G+';
    } else {
      const maxLat = t.maxLateralGQ8 / Q8;
      this.summaryEl.textContent = `Peak ${formatLateralG(maxLat)}`;
      this.minLabel.textContent = '0.0 G';
      this.midLabel.textContent = '1.4 G';
      this.maxLabel.textContent = '2.8 G+ (Limit)';
    }
  }

  showTooltip(sample: HoveredTrackSample, unit: SpeedUnit, clientX: number, clientY: number): void {
    this.tooltip.hidden = false;
    this.tipSpeed.textContent = `Speed: ${formatSpeed(sample.speedKmh, unit)}`;
    this.tipVert.textContent = `Vertical G: ${formatSignedG(sample.verticalG)}`;
    this.tipLat.textContent = `Lateral G: ${formatLateralG(sample.lateralG)}`;
    this.tipVert.dataset.alert = sample.extremeVertical ? 'true' : 'false';
    this.tipLat.dataset.alert = sample.excessiveLateral ? 'true' : 'false';
    if (sample.excessiveLateral) {
      this.tipWarn.hidden = false;
      this.tipWarn.textContent = 'High lateral G (>2.8 G)';
    } else if (sample.extremeVertical) {
      this.tipWarn.hidden = false;
      this.tipWarn.textContent =
        sample.verticalG <= -1.5 ? 'Extreme negative G' : 'Extreme positive G';
    } else {
      this.tipWarn.hidden = true;
    }

    const pad = 14;
    const tipWidth = this.tooltip.offsetWidth || 168;
    const tipHeight = this.tooltip.offsetHeight || 72;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = clientX + pad;
    let top = clientY - tipHeight - 10;
    if (left + tipWidth > vw - 8) left = Math.max(8, clientX - tipWidth - pad);
    if (top < 54) top = Math.min(vh - tipHeight - 8, clientY + 18);
    this.tooltip.style.left = `${Math.round(left)}px`;
    this.tooltip.style.top = `${Math.round(top)}px`;
  }

  hideTooltip(): void {
    this.tooltip.hidden = true;
  }

  dispose(): void {
    this.legend.remove();
    this.tooltip.remove();
  }
}
