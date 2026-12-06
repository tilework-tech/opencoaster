import { describe, expect, it } from 'vitest';
import { Z_STEP } from '../core/constants';
import { World } from '../core/world';
import { OWNED } from './tile-map';
import { createRide } from '../rides/ride-operations';
import { RideType } from '../rides/ride-types';
import { RideResult } from '../rides/ride-results';
import { validateRidePlacement } from '../rides/ride-footprint';
import { occupancyConflict, worldOccupancies } from './occupancy';
import type { OccupancyKind, OccupancyVolume } from './occupancy';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from './scenery';

const KINDS: OccupancyKind[] = [
  'track',
  'station',
  'flatRide',
  'facility',
  'rideEntrance',
  'rideExit',
  'path',
  'queue',
  'scenery',
  'wall',
  'parkEntrance',
  'terrain',
];

function volume(kind: OccupancyKind, base = 0, clearance = 64): OccupancyVolume {
  return { tileX: 5, tileY: 5, base, clearance, kind, name: kind };
}

describe('shared occupancy intervals', () => {
  it.each(KINDS.flatMap((a, i) => KINDS.slice(i).map((b) => [a, b] as const)))(
    'rejects overlapping %s and %s volumes',
    (a, b) => {
      const pathKinds = ['path', 'queue'];
      const allowedPathBoarding =
        (pathKinds.includes(a) &&
          ['rideEntrance', 'rideExit', 'parkEntrance', 'wall'].includes(b)) ||
        (pathKinds.includes(b) && ['rideEntrance', 'rideExit', 'parkEntrance', 'wall'].includes(a));
      const sharedGateAndBoardingTile =
        (a === 'parkEntrance' && ['rideEntrance', 'rideExit'].includes(b)) ||
        (b === 'parkEntrance' && ['rideEntrance', 'rideExit'].includes(a));
      expect(occupancyConflict(volume(a), volume(b))).toBe(
        !(allowedPathBoarding || sharedGateAndBoardingTile),
      );
    },
  );

  it.each(KINDS.flatMap((a, i) => KINDS.slice(i).map((b) => [a, b] as const)))(
    'allows %s and %s when their height intervals only touch',
    (a, b) => {
      expect(occupancyConflict(volume(a, 64, 128), volume(b, 0, 64))).toBe(false);
    },
  );

  it('does not block occupancy on a different tile or a disjoint wall edge', () => {
    expect(occupancyConflict(volume('track'), { ...volume('flatRide'), tileX: 6 })).toBe(false);
    expect(
      occupancyConflict({ ...volume('wall'), edgeMask: 1 }, { ...volume('wall'), edgeMask: 2 }),
    ).toBe(false);
  });
});

describe('multi-tile ride occupancy', () => {
  it.each([0, 1, 2, 3])(
    'blocks a second ride on an off-anchor footprint tile at rotation %i',
    (dir) => {
      const world = new World({ seed: 17, width: 32, height: 32 });
      world.map.fillFlat(2);
      world.map.ownership.fill(OWNED);
      createRide(world, RideType.SwingingShip, 12, 12, dir);
      const rideTiles = worldOccupancies(world).filter((item) => item.name === 'Swinging Ship 1');
      expect(rideTiles).toHaveLength(5);
      const offAnchor = rideTiles.find((item) => item.tileX !== 12 || item.tileY !== 12)!;
      expect(
        validateRidePlacement(world, RideType.MerryGoRound, offAnchor.tileX, offAnchor.tileY, 0),
      ).toBe(RideResult.Blocked);
    },
  );
});

describe('pass-through gate and arch scenery occupancy', () => {
  const arch = (
    base = 2 * Z_STEP,
    heightLevels = 5,
    passThroughBase?: number,
  ): OccupancyVolume => ({
    tileX: 5,
    tileY: 5,
    base,
    clearance: base + heightLevels * Z_STEP,
    kind: 'scenery',
    name: 'Test arch',
    passThrough: true,
    ...(passThroughBase !== undefined ? { passThroughBase } : {}),
  });

  it.each(['path', 'queue', 'track'] as const)(
    'allows %s beneath a pass-through arch in either argument order',
    (kind) => {
      const gate = arch(2 * Z_STEP, 5);
      const under = volume(kind, 2 * Z_STEP, 5 * Z_STEP);
      expect(occupancyConflict(gate, under)).toBe(false);
      expect(occupancyConflict(under, gate)).toBe(false);

      const elevatedUnder = volume(kind, 5 * Z_STEP, 8 * Z_STEP);
      expect(occupancyConflict(gate, elevatedUnder)).toBe(false);
    },
  );

  it('still blocks tracks/paths slicing through the arch roof or below its floor/plinth', () => {
    const gate = arch(2 * Z_STEP, 4); // [2*Z, 6*Z), roof band is [5*Z, 6*Z)
    expect(occupancyConflict(gate, volume('track', 5 * Z_STEP, 8 * Z_STEP))).toBe(true);
    expect(occupancyConflict(gate, volume('path', 5 * Z_STEP, 7 * Z_STEP))).toBe(true);
    expect(occupancyConflict(gate, volume('track', 1 * Z_STEP, 4 * Z_STEP))).toBe(true);
    // Cleanly above the arch clears with no vertical overlap
    expect(occupancyConflict(gate, volume('track', 6 * Z_STEP, 9 * Z_STEP))).toBe(false);

    // Sloped plinth below arch opening blocks paths at the lower ground level
    const slopedGate = arch(1 * Z_STEP, 5, 2 * Z_STEP);
    expect(occupancyConflict(slopedGate, volume('path', 1 * Z_STEP, 3 * Z_STEP))).toBe(true);
    expect(occupancyConflict(slopedGate, volume('path', 2 * Z_STEP, 4 * Z_STEP))).toBe(false);
  });

  it.each([
    'scenery',
    'flatRide',
    'facility',
    'station',
    'rideEntrance',
    'rideExit',
    'parkEntrance',
    'wall',
    'terrain',
  ] as const)('still blocks %s overlapping a pass-through arch', (kind) => {
    const gate = arch(2 * Z_STEP, 5);
    const other = kind === 'scenery' ? arch(2 * Z_STEP, 5) : volume(kind, 2 * Z_STEP, 4 * Z_STEP);
    expect(occupancyConflict(gate, other)).toBe(true);
    expect(occupancyConflict(other, gate)).toBe(true);
  });

  it('keeps non-pass-through scenery solid against paths, queues, and tracks', () => {
    const solid = volume('scenery', 2 * Z_STEP, 5 * Z_STEP);
    expect(occupancyConflict(solid, volume('path', 2 * Z_STEP, 4 * Z_STEP))).toBe(true);
    expect(occupancyConflict(solid, volume('queue', 2 * Z_STEP, 4 * Z_STEP))).toBe(true);
    expect(occupancyConflict(solid, volume('track', 2 * Z_STEP, 5 * Z_STEP))).toBe(true);
  });

  it('propagates passThrough in worldOccupancies for every pass-through catalog arch', () => {
    const passThroughItems = SCENERY_CATALOG.filter((item) => item.passThrough);
    expect(passThroughItems.length).toBeGreaterThanOrEqual(19);
    expect(passThroughItems.some((item) => item.id === SceneryItem.RoseArch)).toBe(true);

    const world = new World({ seed: 19, width: 16, height: 16 });
    world.map.fillFlat(2);
    world.map.ownership.fill(OWNED);
    expect(placeScenery(world.map, 6, 6, SceneryItem.RoseArch, 0)).toBe(true);
    const roseVol = worldOccupancies(world).find(
      (v) => v.tileX === 6 && v.tileY === 6 && v.kind === 'scenery',
    );
    expect(roseVol?.passThrough).toBe(true);
  });
});
