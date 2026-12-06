import { describe, expect, it } from 'vitest';
import { buildCircuit, createCoaster, flatOwnedSim } from '../sim/rides/coaster-fixtures';
import { RideType } from '../sim/rides/ride-types';
import { simulateRideTrackTelemetry } from '../sim/vehicles/track-telemetry';
import {
  buildTrackHeatmap,
  formatLateralG,
  formatSignedG,
  formatSpeed,
  lateralGHeatmapColor,
  rgbHex,
  speedHeatmapColor,
  verticalGHeatmapColor,
} from './track-heatmap';

describe('track heatmap color mapping', () => {
  it('maps low to high speeds from cool blue through green/amber to hot red', () => {
    expect(rgbHex(speedHeatmapColor(0, 0, 100))).toBe('#2563eb');
    expect(rgbHex(speedHeatmapColor(55, 0, 100))).toBe('#22c55e');
    expect(rgbHex(speedHeatmapColor(100, 0, 100))).toBe('#ef4444');
  });

  it('distinguishes negative airtime vertical G, neutral 1G, and intense positive G', () => {
    expect(rgbHex(verticalGHeatmapColor(-1.0))).toBe('#7c3aed');
    expect(rgbHex(verticalGHeatmapColor(0.2))).toBe('#06b6d4');
    expect(rgbHex(verticalGHeatmapColor(1.0))).toBe('#22c55e');
    expect(rgbHex(verticalGHeatmapColor(3.8))).toBe('#ef4444');
  });

  it('highlights high lateral G at the 2.8G warning threshold', () => {
    expect(rgbHex(lateralGHeatmapColor(0))).toBe('#2563eb');
    expect(rgbHex(lateralGHeatmapColor(0.7))).toBe('#22c55e');
    expect(rgbHex(lateralGHeatmapColor(2.8))).toBe('#ef4444');
  });

  it('builds distinct pieceColors and smooth segments for a coaster circuit across modes', () => {
    const sim = flatOwnedSim(9);
    const rideId = createCoaster(sim, RideType.WoodenCoaster);
    buildCircuit(sim, rideId);
    const telemetry = simulateRideTrackTelemetry(sim.world, rideId)!;
    const speedHm = buildTrackHeatmap(telemetry, 'speed');
    const vertHm = buildTrackHeatmap(telemetry, 'verticalG');
    const latHm = buildTrackHeatmap(telemetry, 'lateralG');

    expect(speedHm.pieceColors.size).toBeGreaterThanOrEqual(14);
    expect(speedHm.segments.length).toBeGreaterThan(14);
    expect(new Set(speedHm.pieceColors.values()).size).toBeGreaterThan(2);
    expect(new Set(vertHm.pieceColors.values()).size).toBeGreaterThan(1);
    expect(new Set(latHm.pieceColors.values()).size).toBeGreaterThan(1);
  });

  it('formats speeds and G values cleanly', () => {
    expect(formatSpeed(80, 'kmh')).toBe('80.0 km/h');
    expect(formatSpeed(80, 'mph')).toBe('49.7 mph');
    expect(formatSignedG(3.25)).toBe('+3.25 G');
    expect(formatSignedG(-0.45)).toBe('-0.45 G');
    expect(formatLateralG(1.82)).toBe('1.82 G');
  });
});
