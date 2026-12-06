import { describe, expect, it } from 'vitest';
import { hashWorld } from '../core/hash';
import { buildCircuit, createCoaster, flatOwnedSim } from '../rides/coaster-fixtures';
import { RideType } from '../rides/ride-types';
import { speedQ8ToKmh } from './speed-units';
import {
  getRideTrackTelemetry,
  simulateRideTrackTelemetry,
  TRACK_TELEMETRY_SEGMENT_STRIDE,
} from './track-telemetry';

describe('track telemetry', () => {
  it('simulates per-segment speed and G-forces on a closed coaster circuit without mutating world hash', () => {
    const sim = flatOwnedSim(42);
    const rideId = createCoaster(sim, RideType.WoodenCoaster);
    buildCircuit(sim, rideId);
    const hashBefore = hashWorld(sim.world);

    const telemetry = simulateRideTrackTelemetry(sim.world, rideId);
    expect(telemetry).not.toBeNull();
    expect(telemetry!.source).toBe('simulated');
    expect(telemetry!.rideId).toBe(rideId);
    expect(telemetry!.pieces.length).toBeGreaterThanOrEqual(14);
    expect(telemetry!.segments.length).toBeGreaterThan(0);
    expect(telemetry!.segments.length % TRACK_TELEMETRY_SEGMENT_STRIDE).toBe(0);
    expect(telemetry!.pieceIds.length).toBe(
      telemetry!.segments.length / TRACK_TELEMETRY_SEGMENT_STRIDE,
    );
    expect(speedQ8ToKmh(telemetry!.maxSpeedQ8)).toBeGreaterThan(20);
    expect(telemetry!.maxVerticalGQ8).toBeGreaterThan(256);
    expect(telemetry!.maxLateralGQ8).toBeGreaterThan(0);

    // Must never alter deterministic simulation state or Save v59 hash.
    expect(hashWorld(sim.world)).toBe(hashBefore);
  });

  it('captures live test-run telemetry when a coaster finishes testing', () => {
    const sim = flatOwnedSim(7);
    const rideId = createCoaster(sim, RideType.WoodenCoaster);
    buildCircuit(sim, rideId);

    // Trigger live test run
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    for (let i = 0; i < 4000; i++) {
      sim.step();
      const slot = sim.world.rides.idToSlot[rideId];
      if (sim.world.rides.cols.tested[slot]) break;
    }

    const slot = sim.world.rides.idToSlot[rideId];
    expect(sim.world.rides.cols.tested[slot]).toBe(1);

    const telemetry = getRideTrackTelemetry(sim.world, rideId);
    expect(telemetry).not.toBeNull();
    expect(telemetry!.source).toBe('live-test');
    expect(telemetry!.maxSpeedQ8).toBeGreaterThan(0);
    expect(telemetry!.pieces.length).toBeGreaterThanOrEqual(14);
  });
});
