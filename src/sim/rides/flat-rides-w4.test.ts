import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { RIDE_CATALOG, RideType } from './ride-types';
import type { RideTypeDef } from './ride-types';
import { createRide, getRideRatings, setRideMode } from './ride-operations';
import { rideFootprintTiles } from './ride-footprint';
import { validateRidePlacement } from './ride-footprint';
import { RideResult } from './ride-results';
import { OWNED } from '../map/tile-map';

function definition(name: string): RideTypeDef {
  const def = Object.values(RIDE_CATALOG).find((ride) => ride.name === name);
  if (!def) throw new Error(`Missing ride ${name}`);
  return def;
}

describe('flat rides from the base game', () => {
  it.each([
    ['3D Cinema', 3, 3],
    ['Circus', 3, 3],
    ['Crooked House', 3, 3],
    ['Flying Saucers', 4, 4],
    ['Dodgems', 4, 4],
    ['Launched Freefall', 3, 3],
    ['Roto-Drop', 3, 3],
    ['Magic Carpet', 1, 4],
    ['Motion Simulator', 2, 2],
    ['Space Rings', 3, 3],
    ['Swinging Inverter Ship', 1, 4],
  ])('%s covers a %i x %i footprint', (name, width, length) => {
    const tiles = rideFootprintTiles(definition(name), 10, 10, 0);
    const xs = new Set(tiles.map(([x]) => x));
    const ys = new Set(tiles.map(([, y]) => y));
    expect(tiles).toHaveLength(width * length);
    expect(xs.size).toBe(width);
    expect(ys.size).toBe(length);
  });

  it('can be placed on flat owned land', () => {
    for (const name of ['Flying Saucers', 'Launched Freefall', 'Swinging Inverter Ship']) {
      const world = new World({ seed: 3, width: 32, height: 32 });
      world.map.fillFlat(4);
      world.map.ownership.fill(OWNED);
      expect(validateRidePlacement(world, definition(name).id, 12, 12, 0), name).toBe(
        RideResult.Ok,
      );
    }
  });

  it('rates each 3D Cinema film differently', () => {
    const world = new World({ seed: 5, width: 32, height: 32 });
    const rideId = createRide(world, RideType.Cinema3D, 8, 8);
    const seen = new Set<number>();
    for (const { mode } of RIDE_CATALOG[RideType.Cinema3D].modes) {
      expect(setRideMode(world, rideId, mode)).toBe(true);
      seen.add(getRideRatings(world, rideId).excitement);
    }
    expect(seen.size).toBe(3);
  });

  it('makes the downward launch more intense than the upward launch', () => {
    const world = new World({ seed: 5, width: 32, height: 32 });
    const rideId = createRide(world, RideType.LaunchedFreefall, 8, 8);
    const [up, down] = RIDE_CATALOG[RideType.LaunchedFreefall].modes;
    setRideMode(world, rideId, up.mode);
    const upward = getRideRatings(world, rideId).intensity;
    setRideMode(world, rideId, down.mode);
    expect(getRideRatings(world, rideId).intensity).toBeGreaterThan(upward);
  });

  it('runs the circus show longer than a spin on the Space Rings', () => {
    const world = new World({ seed: 5, width: 32, height: 32 });
    const circus = createRide(world, RideType.Circus, 6, 6);
    const rings = createRide(world, RideType.SpaceRings, 16, 16);
    const runTicks = (rideId: number) => world.rides.cols.runTicks[world.rides.idToSlot[rideId]];
    expect(runTicks(circus)).toBeGreaterThan(runTicks(rings));
  });
});
