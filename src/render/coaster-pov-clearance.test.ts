import { describe, expect, it } from 'vitest';
import type { PovTrackSpline } from './coaster-pov-camera';
import { PovClearanceField } from './coaster-pov-clearance';
import {
  auditPovClearance,
  auditPovDynamicProps,
  summarizePovClearanceAudit,
} from './coaster-pov-clearance-audit';
import {
  loadBramblewoodPark,
  loadScenarioPark,
  loadStressPark,
  loadTrailerPark,
  POV_CLEARANCE_SCENARIOS,
  POV_CLEARANCE_TRAILER_PARKS,
  type PovClearancePark,
} from './coaster-pov-clearance-fixtures';
import { povClearanceCanyonBorePark } from './coaster-pov-clearance-parks';
import { povWorldModels } from './coaster-pov-models';

/** A straight, level steel track along +X at height `y`. */
function straightSpline(rideId: number, y: number, z = 5): PovTrackSpline {
  const count = 41;
  const pos = new Float32Array(count * 3);
  const forward = new Float32Array(count * 3);
  const up = new Float32Array(count * 3);
  const right = new Float32Array(count * 3);
  const s = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([i * 0.25, y, z], i * 3);
    forward.set([1, 0, 0], i * 3);
    up.set([0, 1, 0], i * 3);
    right.set([0, 0, -1], i * 3);
    s[i] = i * 0.25;
  }
  return {
    rideId,
    style: 'steel',
    railRiseTiles: 0,
    closed: false,
    count,
    totalLength: (count - 1) * 0.25,
    pos,
    forward,
    up,
    right,
    s,
  } as unknown as PovTrackSpline;
}

describe('PovClearanceField', () => {
  const field = PovClearanceField.fromSplines([straightSpline(1, 2)]);

  it('hits geometry in the train path and misses geometry clear of it', () => {
    expect(field.triangleHit(4, 2.1, 4.9, 4.2, 2.1, 5.1, 4.1, 2.3, 5)).toBeGreaterThanOrEqual(0);
    // A large triangle whose vertices are all outside but whose face crosses the path
    expect(field.triangleHit(3, 0, 3, 3, 4, 3, 3, 2, 8)).toBeGreaterThanOrEqual(0);
    expect(field.triangleHit(4, 2.6, 5, 4.2, 2.6, 5.1, 4.1, 2.8, 5)).toBe(-1);
    expect(field.triangleHit(4, 2, 5.4, 4.2, 2, 5.5, 4.1, 2.2, 5.4)).toBe(-1);
  });

  it('blocks a column that passes through another track, but not one that stops below it', () => {
    expect(field.columnClear(4, 5, 0.05, 0, 4)).toBe(false);
    expect(field.columnClear(4, 5, 0.05, 0, 1.8)).toBe(true);
    expect(field.columnClear(4, 6, 0.05, 0, 4)).toBe(true);
  });

  it('ignores only the given arc window of the given ride', () => {
    const ignore = { rideId: 1, arcLo: 3.5, arcHi: 4.5, loopLength: 0 };
    expect(field.columnClear(4, 5, 0.05, 0, 2, ignore)).toBe(true);
    expect(field.columnClear(6, 5, 0.05, 0, 2, ignore)).toBe(false);
    expect(field.columnClear(4, 5, 0.05, 0, 2, { ...ignore, rideId: 2 })).toBe(false);
  });
});

const PARKS: ReadonlyArray<readonly [string, () => PovClearancePark]> = [
  ...POV_CLEARANCE_TRAILER_PARKS.map(
    (name) => [`trailer ${name}`, () => loadTrailerPark(name)] as const,
  ),
  ...POV_CLEARANCE_SCENARIOS.map((id) => [`scenario ${id}`, () => loadScenarioPark(id)] as const),
  ['bramblewood-hollow forest', loadBramblewoodPark],
  ['canyon bore through a raised block', povClearanceCanyonBorePark],
  ['bramblewood with scenery packed around both coasters', loadStressPark],
];

/** Parks whose unfiltered Coaster Cam scene intersects, so the audit is known to catch it. */
const KNOWN_CONFLICTS = new Set([
  'trailer medieval',
  'trailer tropical',
  'trailer tundra',
  'trailer zoo',
  'bramblewood-hollow forest',
  'canyon bore through a raised block',
  'bramblewood with scenery packed around both coasters',
]);

describe('Coaster Cam clearance on trailer and scenario parks', () => {
  for (const [name, load] of PARKS) {
    it(`${name}: nothing intersects any track, train or rider path`, () => {
      const park = load();
      const after = summarizePovClearanceAudit(
        auditPovClearance(park.snapshot, park.map, povWorldModels, true),
      );
      expect(after.rides).toBeGreaterThan(0);
      expect(after, JSON.stringify(after)).toMatchObject({ remaining: 0 });
      expect(
        auditPovDynamicProps(park.snapshot, park.map, povWorldModels, [0, 1.3, 2.9, 4.6], true),
      ).toBe(0);

      const before = summarizePovClearanceAudit(
        auditPovClearance(park.snapshot, park.map, povWorldModels, false),
      );
      if (KNOWN_CONFLICTS.has(name)) expect(before.remaining).toBeGreaterThan(0);
    }, 120_000);
  }
});
