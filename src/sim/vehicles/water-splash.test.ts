import { describe, expect, it } from 'vitest';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  WATER_CIRCUIT,
} from '../rides/coaster-fixtures';
import { RideType } from '../rides/ride-types';
import { PieceMode } from '../track/track-types';
import { waterSplashSegments } from './water-splash';

const path = (...heights: number[]) => Int32Array.from(heights.flatMap((z, i) => [i * 32, 0, z]));

describe('water ride splashdowns', () => {
  it('holds the splash until the first level segment after a channel descent', () => {
    expect(waterSplashSegments(path(96, 80, 64, 48, 48, 48), false, true)).toEqual([3]);
  });

  it('recognizes a marked splash drop on a hybrid coaster and ignores ordinary dry descents', () => {
    const points = path(96, 80, 64, 48, 48);
    expect(waterSplashSegments(points, false, false, new Set([0]))).toEqual([3]);
    expect(waterSplashSegments(points, false, false)).toEqual([]);
  });

  it('ignores minor bumps and level or uphill water track', () => {
    expect(waterSplashSegments(path(32, 64, 64, 62, 62, 64), false, true)).toEqual([]);
  });

  it('handles a trough across a loop seam and rejects an open end without a downstream segment', () => {
    expect(waterSplashSegments(path(32, 32, 80, 64, 48, 32), true, true)).toEqual([0]);
    expect(waterSplashSegments(path(80, 64, 48, 32), false, true)).toEqual([]);
  });
});

it.each([
  RideType.LogFlume,
  RideType.RiverRapids,
  RideType.BreakwaterSplashBoats,
  RideType.EstuaryRun,
])('emits exactly one trough splash on a tested %s circuit', (type) => {
  const sim = flatOwnedSim(42);
  const rideId = createCoaster(sim, type);
  const circuit =
    type === RideType.EstuaryRun
      ? WATER_CIRCUIT.map(
          ([name, mode]) =>
            [name, mode === PieceMode.WaterLift ? PieceMode.ChainLift : mode] as const,
        )
      : WATER_CIRCUIT;
  buildCircuit(sim, rideId, circuit);
  connectStation(sim, rideId);
  sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  const splashes = new Map<number, [number, number, number]>();
  for (let tick = 0; tick < 2400; tick++) {
    sim.step();
    for (const { id, kind, x, y, z } of sim.world.visualEvents.recent(sim.world.tick))
      if (kind === 'splash') splashes.set(id, [x, y, z]);
  }
  expect([...splashes.values()]).toHaveLength(1);
  const track = sim.world.vehicleTracks?.get(rideId);
  const bottom = track!.splashSegments[0]! * 3;
  expect([...splashes.values()][0]).toEqual(Array.from(track!.points.slice(bottom, bottom + 3)));
});
