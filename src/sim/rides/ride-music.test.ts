import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { RideType } from './ride-types';
import { createSnapshot, RideInfo, writeSnapshot } from '../../worker/snapshot';
import { deserialize, serialize } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { createRide, getRideRatings } from './ride-operations';
import {
  RIDE_MUSIC_STYLE_COUNT,
  RIDE_MUSIC_STYLES,
  isRideMusicStyle,
  rideMusic,
} from './ride-music';

function simWithRide(type: RideType): { sim: Simulation; rideId: number } {
  const sim = new Simulation({ seed: 1, width: 16, height: 16 });
  const slot = sim.world.rides.spawn();
  sim.world.rides.cols.typeId[slot] = type;
  return { sim, rideId: sim.world.rides.slotToId[slot]! };
}

function publishedMusic(sim: Simulation): number {
  const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });
  writeSnapshot(sim.world, snapshot);
  return snapshot.rideInfo[RideInfo.MusicStyle]!;
}

describe('ride music styles', () => {
  it('numbers Automatic, the two original loops and twelve further styles with unique names', () => {
    expect(RIDE_MUSIC_STYLE_COUNT).toBe(15);
    expect(RIDE_MUSIC_STYLES.map((style) => style.id)).toEqual(
      Array.from({ length: 15 }, (_, i) => i),
    );
    expect(rideMusic(0)?.name).toBe('Automatic');
    expect(rideMusic(1)?.name).toBe('Carousel Organ');
    expect(rideMusic(2)?.name).toBe('Upbeat');
    expect(new Set(RIDE_MUSIC_STYLES.map((style) => style.name)).size).toBe(15);
    expect(new Set(RIDE_MUSIC_STYLES.map((style) => style.key)).size).toBe(15);
    expect(isRideMusicStyle(14)).toBe(true);
    expect(isRideMusicStyle(15)).toBe(false);
    expect(isRideMusicStyle(-1)).toBe(false);
    expect(isRideMusicStyle(1.5)).toBe(false);
    expect(isRideMusicStyle('3')).toBe(false);
  });

  it('publishes a chosen style for the ride and refuses styles that do not exist', () => {
    const { sim, rideId } = simWithRide(RideType.MerryGoRound);
    expect(publishedMusic(sim)).toBe(0);

    sim.enqueue({ type: 'setRideMusic', rideId, style: 7 });
    sim.step();
    expect(publishedMusic(sim)).toBe(7);

    sim.enqueue({ type: 'setRideMusic', rideId, style: RIDE_MUSIC_STYLE_COUNT });
    sim.step();
    expect(publishedMusic(sim)).toBe(7);

    sim.enqueue({ type: 'setRideMusic', rideId, style: 0 });
    sim.step();
    expect(publishedMusic(sim)).toBe(0);
  });

  it('publishes a style-dependent excitement rating and restores the physical rating on Automatic', () => {
    const sim = new Simulation({ seed: 3, width: 24, height: 24 });
    const rideId = createRide(sim.world, RideType.MerryGoRound, 8, 8);
    const baseline = getRideRatings(sim.world, rideId);
    const choose = (style: number) => {
      sim.enqueue({ type: 'setRideMusic', rideId, style });
      sim.step();
      const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });
      writeSnapshot(sim.world, snapshot);
      const ratings = getRideRatings(sim.world, rideId);
      expect(snapshot.rideInfo[RideInfo.Excitement]).toBe(ratings.excitement);
      expect(ratings.intensity).toBe(baseline.intensity);
      expect(ratings.nausea).toBe(baseline.nausea);
      return ratings.excitement;
    };

    const organ = choose(1);
    const rock = choose(11);
    expect(organ).toBeGreaterThan(rock);
    expect(organ).toBeGreaterThan(baseline.excitement);
    expect(choose(1)).toBe(organ);
    expect(choose(0)).toBe(baseline.excitement);
  });

  it('leaves stalls and facilities without music', () => {
    const { sim, rideId } = simWithRide(RideType.FoodStall);
    sim.enqueue({ type: 'setRideMusic', rideId, style: 3 });
    sim.step();
    expect(publishedMusic(sim)).toBe(0);
  });

  it('keeps the chosen style across a save and loads older saves as Automatic', () => {
    const sim = new Simulation({ seed: 3, width: 24, height: 24 });
    const rideId = createRide(sim.world, RideType.MerryGoRound, 8, 8);
    expect(rideId).toBeGreaterThanOrEqual(0);
    sim.enqueue({ type: 'setRideMusic', rideId, style: 12 });
    sim.step();
    const slot = sim.world.rides.idToSlot[rideId]!;
    expect(sim.world.rides.cols.musicStyle[slot]).toBe(12);

    const restored = deserialize(serialize(sim.world));
    expect(restored.rides.cols.musicStyle[restored.rides.idToSlot[rideId]!]).toBe(12);

    const v40 = withoutColumns(serialize(sim.world), 40, allWorldViews(sim.world), []);
    const migrated = deserialize(v40);
    const migratedSlot = migrated.rides.idToSlot[rideId]!;
    expect(migrated.rides.cols.musicStyle[migratedSlot]).toBe(0);
    expect(migrated.rides.cols.typeId[migratedSlot]).toBe(RideType.MerryGoRound);
    expect(migrated.rides.cols.rideX[migratedSlot]).toBe(8);
  });
});
