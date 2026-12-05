import { describe, expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { RideType } from '../../sim/rides/ride-types';
import { PieceId } from '../../sim/track/catalog';
import { CarBank, encodeCarPose } from '../../worker/car-poses';
import { createSnapshot, RideInfo, RIDE_INFO_STRIDE } from '../../worker/snapshot';
import { packTrackMetadata } from '../../worker/track-metadata';
import { exhibitViewportTarget, rideViewportTargets } from './viewport-window';

describe('ride camera targets', () => {
  it('starts at the station and uses the leading car of each train belonging to the ride', () => {
    const snapshot = createSnapshot({
      guests: 0,
      staff: 0,
      rides: 2,
      vehicles: 3,
      litter: 0,
      tracks: 2,
    });
    snapshot.rides.count = 2;
    snapshot.rideInfo[RideInfo.Id] = 3;
    snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.Id] = 8;
    snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.Type] = RideType.WoodenCoaster;
    snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.Capacity] = 8;
    snapshot.tracks.count = 2;
    snapshot.tracks.data.set([
      0,
      0,
      0,
      packTrackMetadata(PieceId.Station, 0, 0, 3),
      2 * TILE_UNITS,
      3 * TILE_UNITS,
      Z_STEP,
      packTrackMetadata(PieceId.Station, 0, 0, 8),
    ]);
    const car = (rideId: number) =>
      encodeCarPose({ rideId, heading: 0, pitch: 0, bank: CarBank.Level });
    snapshot.cars.count = 5;
    snapshot.cars.data.set([
      5,
      7,
      11,
      car(8),
      3,
      4,
      11,
      car(8),
      0,
      0,
      0,
      car(3),
      23,
      29,
      31,
      car(8),
      19,
      27,
      29,
      car(8),
    ]);

    expect(rideViewportTargets(snapshot, 8)).toMatchObject([
      { label: 'Station', position: { x: 2 * TILE_UNITS, y: 3 * TILE_UNITS, z: Z_STEP } },
      { label: 'Train 1', position: { x: 5, y: 7, z: 11 } },
      { label: 'Train 2', position: { x: 23, y: 29, z: 31 } },
    ]);
    snapshot.cars.data[12] = 27;
    expect(rideViewportTargets(snapshot, 8)[2]?.position.x).toBe(27);
    snapshot.cars.count = 0;
    expect(rideViewportTargets(snapshot, 8).map(({ label }) => label)).toEqual(['Station']);
  });
});

describe('exhibit camera target', () => {
  it('frames all exhibit tiles and ignores neighbours and removed exhibits', () => {
    const map = {
      width: 6,
      height: 3,
      heights: new Uint8Array(18).fill(2),
      slope: new Uint8Array(18),
      surface: new Uint8Array(18),
    };
    const membership = new Uint16Array([2, 0, 0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 0, 0, 0, 4, 4, 4]);
    expect(exhibitViewportTarget(membership, map, 4)).toMatchObject({
      position: { x: 3.5 * TILE_UNITS, y: 2 * TILE_UNITS, z: 2 * Z_STEP },
      zoom: 5 / 7,
    });
    expect(exhibitViewportTarget(membership, map, 9)).toBeNull();
  });
});
