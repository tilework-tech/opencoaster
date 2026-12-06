import { speedQ8ToKmh } from '../sim/vehicles/speed-units';
import {
  TRACK_TELEMETRY_SEGMENT_STRIDE,
  type RideTrackTelemetry,
} from '../sim/vehicles/track-telemetry';
import { project } from './projection';
import type { Camera, MapData } from './renderer';

export type TrackHeatmapMode = 'off' | 'speed' | 'verticalG' | 'lateralG';
export type ActiveTrackHeatmapMode = Exclude<TrackHeatmapMode, 'off'>;
export type SpeedUnit = 'kmh' | 'mph';

const Q8 = 256;
const KMH_TO_MPH = 0.621371;

export interface TrackHeatmapSegment {
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
  readonly x2: number;
  readonly y2: number;
  readonly z2: number;
  readonly pieceId: number;
  /** Packed 0xRRGGBB color. */
  readonly color: number;
}

export interface TrackHeatmap {
  readonly rideId: number;
  readonly mode: ActiveTrackHeatmapMode;
  readonly telemetry: RideTrackTelemetry;
  /** Packed 0xRRGGBB heatmap color per track pieceId for the active ride. */
  readonly pieceColors: ReadonlyMap<number, number>;
  /** Smooth sub-segment polyline colors for ribbon rendering. */
  readonly segments: readonly TrackHeatmapSegment[];
  /** Scale bounds used to map values to colors. */
  readonly scaleMin: number;
  readonly scaleMax: number;
}

export interface HoveredTrackSample {
  readonly pieceId: number;
  readonly speedKmh: number;
  readonly verticalG: number;
  readonly lateralG: number;
  readonly maxVerticalG?: number;
  readonly minVerticalG?: number;
  readonly excessiveLateral: boolean;
  readonly extremeVertical: boolean;
}

interface ColorStop {
  readonly at: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const SPEED_STOPS: readonly ColorStop[] = [
  { at: 0.0, r: 0x25, g: 0x63, b: 0xeb },
  { at: 0.28, r: 0x06, g: 0xb6, b: 0xd4 },
  { at: 0.55, r: 0x22, g: 0xc5, b: 0x5e },
  { at: 0.78, r: 0xf5, g: 0x9e, b: 0x0b },
  { at: 1.0, r: 0xef, g: 0x44, b: 0x44 },
];

const VERTICAL_G_STOPS: readonly ColorStop[] = [
  { at: -1.0, r: 0x7c, g: 0x3a, b: 0xed },
  { at: 0.2, r: 0x06, g: 0xb6, b: 0xd4 },
  { at: 1.0, r: 0x22, g: 0xc5, b: 0x5e },
  { at: 2.2, r: 0xf5, g: 0x9e, b: 0x0b },
  { at: 3.8, r: 0xef, g: 0x44, b: 0x44 },
];

const LATERAL_G_STOPS: readonly ColorStop[] = [
  { at: 0.0, r: 0x25, g: 0x63, b: 0xeb },
  { at: 0.7, r: 0x22, g: 0xc5, b: 0x5e },
  { at: 1.6, r: 0xf5, g: 0x9e, b: 0x0b },
  { at: 2.4, r: 0xf9, g: 0x73, b: 0x16 },
  { at: 2.8, r: 0xef, g: 0x44, b: 0x44 },
];

function sampleStops(value: number, stops: readonly ColorStop[]): number {
  if (value <= stops[0]!.at) {
    const s = stops[0]!;
    return (s.r << 16) | (s.g << 8) | s.b;
  }
  const last = stops[stops.length - 1]!;
  if (value >= last.at) {
    return (last.r << 16) | (last.g << 8) | last.b;
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (value >= a.at && value <= b.at) {
      const t = (value - a.at) / Math.max(1e-6, b.at - a.at);
      const r = Math.round(a.r + (b.r - a.r) * t);
      const g = Math.round(a.g + (b.g - a.g) * t);
      const bl = Math.round(a.b + (b.b - a.b) * t);
      return (r << 16) | (g << 8) | bl;
    }
  }
  return (last.r << 16) | (last.g << 8) | last.b;
}

export function rgbHex(rgb: number): string {
  return `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;
}

export function speedHeatmapColor(
  speedKmh: number,
  scaleMinKmh: number,
  scaleMaxKmh: number,
): number {
  const span = Math.max(15, scaleMaxKmh - scaleMinKmh);
  const t = Math.max(0, Math.min(1, (speedKmh - scaleMinKmh) / span));
  return sampleStops(t, SPEED_STOPS);
}

export function verticalGHeatmapColor(verticalG: number): number {
  return sampleStops(verticalG, VERTICAL_G_STOPS);
}

export function lateralGHeatmapColor(lateralG: number): number {
  return sampleStops(Math.abs(lateralG), LATERAL_G_STOPS);
}

export function formatSpeed(speedKmh: number, unit: SpeedUnit): string {
  if (unit === 'mph') return `${(speedKmh * KMH_TO_MPH).toFixed(1)} mph`;
  return `${speedKmh.toFixed(1)} km/h`;
}

export function formatSignedG(g: number): string {
  const sign = g > 0.005 ? '+' : '';
  return `${sign}${g.toFixed(2)} G`;
}

export function formatLateralG(g: number): string {
  return `${Math.abs(g).toFixed(2)} G`;
}

export function heatmapCssGradient(mode: ActiveTrackHeatmapMode): string {
  switch (mode) {
    case 'speed':
      return 'linear-gradient(90deg, #2563eb 0%, #06b6d4 28%, #22c55e 55%, #f59e0b 78%, #ef4444 100%)';
    case 'verticalG':
      return 'linear-gradient(90deg, #7c3aed 0%, #06b6d4 25%, #22c55e 42%, #f59e0b 72%, #ef4444 100%)';
    case 'lateralG':
      return 'linear-gradient(90deg, #2563eb 0%, #22c55e 25%, #f59e0b 57%, #f97316 86%, #ef4444 100%)';
  }
}

export function buildTrackHeatmap(
  telemetry: RideTrackTelemetry,
  mode: ActiveTrackHeatmapMode,
): TrackHeatmap {
  const maxKmh = speedQ8ToKmh(telemetry.maxSpeedQ8);
  const scaleMin = mode === 'speed' ? 0 : mode === 'verticalG' ? -1.0 : 0;
  const scaleMax =
    mode === 'speed' ? Math.max(30, Math.ceil(maxKmh / 5) * 5) : mode === 'verticalG' ? 3.8 : 2.8;

  const colorFor = (speedQ8: number, verticalGQ8: number, lateralGQ8: number): number => {
    switch (mode) {
      case 'speed':
        return speedHeatmapColor(speedQ8ToKmh(speedQ8), scaleMin, scaleMax);
      case 'verticalG':
        return verticalGHeatmapColor(verticalGQ8 / Q8);
      case 'lateralG':
        return lateralGHeatmapColor(lateralGQ8 / Q8);
    }
  };

  const pieceColors = new Map<number, number>();
  for (const piece of telemetry.pieces) {
    pieceColors.set(
      piece.pieceId,
      colorFor(piece.avgSpeedQ8, piece.verticalGQ8, piece.maxLateralGQ8),
    );
  }

  const segCount = telemetry.pieceIds.length;
  const raw = telemetry.segments;
  const segments: TrackHeatmapSegment[] = new Array(segCount);
  for (let i = 0; i < segCount; i++) {
    const o = i * TRACK_TELEMETRY_SEGMENT_STRIDE;
    segments[i] = {
      x1: raw[o]!,
      y1: raw[o + 1]!,
      z1: raw[o + 2]!,
      x2: raw[o + 3]!,
      y2: raw[o + 4]!,
      z2: raw[o + 5]!,
      pieceId: telemetry.pieceIds[i]!,
      color: colorFor(raw[o + 6]!, raw[o + 7]!, raw[o + 8]!),
    };
  }

  return {
    rideId: telemetry.rideId,
    mode,
    telemetry,
    pieceColors,
    segments,
    scaleMin,
    scaleMax,
  };
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    const ex = px - x1;
    const ey = py - y1;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

const pA = new Float64Array(2);
const pB = new Float64Array(2);

/**
 * Finds the exact track segment under viewport-local pointer `(localX, localY)` for hover readout.
 * Uses projected sub-segment proximity first, falling back to the picked track `pieceId`.
 */
export function pickTrackHeatmapSample(
  heatmap: TrackHeatmap,
  map: MapData,
  camera: Camera,
  viewport: { width: number; height: number },
  localX: number,
  localY: number,
  pickedPieceId?: number,
): HoveredTrackSample | null {
  const { telemetry } = heatmap;
  const raw = telemetry.segments;
  const count = telemetry.pieceIds.length;
  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  const maxDistSq = 20 * 20;
  let bestIdx = -1;
  let bestDistSq = maxDistSq;

  for (let i = 0; i < count; i++) {
    const o = i * TRACK_TELEMETRY_SEGMENT_STRIDE;
    project(raw[o]!, raw[o + 1]!, raw[o + 2]!, map.width, map.height, camera.rotation, pA);
    project(raw[o + 3]!, raw[o + 4]!, raw[o + 5]!, map.width, map.height, camera.rotation, pB);
    const sx1 = cx + (pA[0]! - camera.x) * camera.zoom;
    const sy1 = cy + (pA[1]! - camera.y) * camera.zoom;
    const sx2 = cx + (pB[0]! - camera.x) * camera.zoom;
    const sy2 = cy + (pB[1]! - camera.y) * camera.zoom;
    const distSq = pointToSegmentDistSq(localX, localY, sx1, sy1, sx2, sy2);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) {
    const o = bestIdx * TRACK_TELEMETRY_SEGMENT_STRIDE;
    const speedKmh = speedQ8ToKmh(raw[o + 6]!);
    const verticalG = raw[o + 7]! / Q8;
    const lateralG = raw[o + 8]! / Q8;
    const pieceId = telemetry.pieceIds[bestIdx]!;
    const piece = telemetry.pieces.find((p) => p.pieceId === pieceId);
    return {
      pieceId,
      speedKmh,
      verticalG,
      lateralG,
      maxVerticalG: piece ? piece.maxVerticalGQ8 / Q8 : undefined,
      minVerticalG: piece ? piece.minVerticalGQ8 / Q8 : undefined,
      excessiveLateral: lateralG >= 2.8,
      extremeVertical: verticalG >= 4.5 || verticalG <= -1.5,
    };
  }

  if (pickedPieceId !== undefined && pickedPieceId >= 0) {
    const piece = telemetry.pieces.find((p) => p.pieceId === pickedPieceId);
    if (piece) {
      const verticalG = piece.verticalGQ8 / Q8;
      const lateralG = piece.maxLateralGQ8 / Q8;
      return {
        pieceId: piece.pieceId,
        speedKmh: speedQ8ToKmh(piece.avgSpeedQ8),
        verticalG,
        lateralG,
        maxVerticalG: piece.maxVerticalGQ8 / Q8,
        minVerticalG: piece.minVerticalGQ8 / Q8,
        excessiveLateral: lateralG >= 2.8,
        extremeVertical: verticalG >= 4.5 || verticalG <= -1.5,
      };
    }
  }

  return null;
}
