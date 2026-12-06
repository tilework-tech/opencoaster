import { describe, expect, it } from 'vitest';
import { BUILTIN_DESIGNS } from '../../designs/builtin';
import { planDesign } from '../../designs/planner';
import { Z_STEP } from '../../sim/core/constants';
import type { OccupancyVolume } from '../../sim/map/occupancy';
import { Surface } from '../../sim/map/tile-map';
import type { MapData } from '../../render/renderer';
import { designTrackSiteProblem } from './design-site';

function flatMap(size = 48): { map: MapData; buildable: Uint8Array } {
  const count = size * size;
  return {
    map: {
      width: size,
      height: size,
      heights: new Uint8Array(count).fill(4),
      surface: new Uint8Array(count).fill(Surface.Grass),
      slope: new Uint8Array(count),
      waterLevel: new Uint8Array(count),
    },
    buildable: new Uint8Array(count).fill(1),
  };
}

describe('designTrackSiteProblem', () => {
  it('accepts a clear owned meadow and detects conflicts using the cached occupancy index', () => {
    const design = BUILTIN_DESIGNS[0]!;
    const { map, buildable } = flatMap(48);
    const plan = planDesign(design, -1, { x: 20, y: 20, level: 4, dir: 0 });
    const occupancies: OccupancyVolume[] = [];

    expect(designTrackSiteProblem(design.rideType, plan, map, buildable, occupancies)).toBeNull();

    // Place a tall blocking volume on the entrance tile and verify repeated hover checks work
    // cleanly across distinct occupancy arrays while reusing the WeakMap index for unchanged ones.
    const entrance = plan.commands.find((c) => c.type === 'placeRideEntrance');
    expect(entrance).toBeDefined();
    if (entrance && entrance.type === 'placeRideEntrance') {
      const blocked: OccupancyVolume[] = [
        {
          tileX: entrance.x,
          tileY: entrance.y,
          base: 0,
          clearance: 20 * Z_STEP,
          kind: 'flatRide',
          name: 'Blocker',
        },
      ];
      expect(designTrackSiteProblem(design.rideType, plan, map, buildable, blocked)).toContain(
        'entrance',
      );
      // Same array reference exercises the WeakMap cache hit path across shifted anchors.
      const shifted = planDesign(design, -1, { x: 26, y: 26, level: 4, dir: 0 });
      expect(designTrackSiteProblem(design.rideType, shifted, map, buildable, blocked)).toBeNull();
    }
  });
});
