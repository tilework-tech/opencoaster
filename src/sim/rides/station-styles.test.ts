import { expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { RideType } from './ride-types';
import { createSnapshot, RideInfo, writeSnapshot } from '../../worker/snapshot';
import { rideHutSpriteKey } from '../../render/world-art';

it('reflects an applied station style in the ride sprite and rejects unsupported styles', () => {
  const sim = new Simulation({ seed: 1, width: 16, height: 16 });
  const slot = sim.world.rides.spawn();
  const rideId = sim.world.rides.slotToId[slot];
  sim.world.rides.cols.typeId[slot] = RideType.MerryGoRound;
  const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });
  const style = () => {
    writeSnapshot(sim.world, snapshot);
    return snapshot.rideInfo[RideInfo.StationStyle];
  };
  const sprite = () => rideHutSpriteKey(RideType.MerryGoRound, 'entrance', 0, 0, style());
  const original = sprite();

  sim.enqueue({ type: 'setStationStyle', rideId, style: 1 });
  sim.step();
  expect(sprite()).not.toBe(original);
  const themed = sprite();
  sim.enqueue({ type: 'setStationStyle', rideId, style: 100 });
  sim.step();
  expect(sprite()).toBe(themed);
});
