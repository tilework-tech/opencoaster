import { expect, it } from 'vitest';
import { deserialize, serialize } from '../save/save';
import { allWorldViews, withoutColumns } from '../save/legacy-save-fixtures';
import { DepthComposite } from '../render/depth-composite';
import { Simulation } from '../sim/core/simulation';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { RideType } from '../sim/rides/ride-types';
import { createSnapshot, RideInfo, writeSnapshot } from '../worker/snapshot';

it('applies independent track and vehicle colours and keeps both after a save round trip', () => {
  const simulation = new Simulation({ seed: 1, width: 16, height: 16 });
  const slot = simulation.world.rides.spawn();
  const rideId = simulation.world.rides.slotToId[slot]!;
  simulation.world.rides.cols.typeId[slot] = RideType.SteelLoopingCoaster;
  const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });

  simulation.enqueue({ type: 'setRideColours', rideId, track: 1, vehicle: 2 });
  simulation.step();
  const loaded = deserialize(serialize(simulation.world));
  writeSnapshot(loaded, snapshot);

  expect(snapshot.rideInfo[RideInfo.TrackColour]).toBe(1);
  expect(snapshot.rideInfo[RideInfo.VehicleColour]).toBe(2);
});

it('keeps the last valid scheme after a rejected choice and defaults older saved rides', () => {
  const simulation = new Simulation({ seed: 1, width: 16, height: 16 });
  const slot = simulation.world.rides.spawn();
  const rideId = simulation.world.rides.slotToId[slot]!;
  simulation.world.rides.cols.typeId[slot] = RideType.SteelLoopingCoaster;
  simulation.world.rides.cols.rideX[slot] = 4;
  const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });

  simulation.enqueue({ type: 'setRideColours', rideId, vehicle: 3 });
  simulation.enqueue({ type: 'setRideColours', rideId, track: 2 });
  simulation.enqueue({ type: 'setRideColours', rideId, track: 100, vehicle: 1 });
  simulation.step();
  writeSnapshot(simulation.world, snapshot);
  expect(snapshot.rideInfo[RideInfo.TrackColour]).toBe(2);
  expect(snapshot.rideInfo[RideInfo.VehicleColour]).toBe(3);

  const legacy = withoutColumns(
    serialize(simulation.world),
    41,
    allWorldViews(simulation.world),
    [],
  );
  writeSnapshot(deserialize(legacy), snapshot);
  expect(snapshot.rideInfo[RideInfo.TrackColour]).toBe(0);
  expect(snapshot.rideInfo[RideInfo.VehicleColour]).toBe(0);
  expect(snapshot.rideInfo[RideInfo.RideX]).toBe(4);
});

it('applies a body colour to a flat ride and refuses a track scheme on that ride', () => {
  const simulation = new Simulation({ seed: 1, width: 16, height: 16 });
  const slot = simulation.world.rides.spawn();
  const rideId = simulation.world.rides.slotToId[slot]!;
  simulation.world.rides.cols.typeId[slot] = RideType.MerryGoRound;
  const snapshot = createSnapshot({ rides: 1, guests: 0, staff: 0, vehicles: 0, litter: 0 });

  simulation.enqueue({ type: 'setRideColours', rideId, vehicle: 4 });
  simulation.enqueue({ type: 'setRideColours', rideId, track: 2 });
  simulation.step();
  writeSnapshot(simulation.world, snapshot);
  expect(snapshot.rideInfo[RideInfo.TrackColour]).toBe(0);
  expect(snapshot.rideInfo[RideInfo.VehicleColour]).toBe(4);
});

it('repaints shaded sprite pixels and leaves their occlusion intact in Canvas2D', () => {
  const target = new DepthComposite();
  const pixels = new Uint8ClampedArray(4);
  const frame = {
    width: 1,
    height: 1,
    colour: new Uint32Array([0xffc0c0c0]),
    heights: new Float32Array([0]),
  };
  const placement = {
    id: 1,
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    anchorHeight: 2,
    heightScale: 1,
  };
  target.begin(1, 1, pixels, false);
  target.sprite(frame, placement, 1, rideColourRgb(1));
  expect(pixels[0]).toBeGreaterThan(pixels[1]);
  expect(pixels[0]).toBeGreaterThan(pixels[2]);
  expect(pixels[3]).toBe(255);

  const painted = pixels.slice();
  target.sprite(frame, { ...placement, anchorHeight: 1 });
  expect(pixels).toEqual(painted);
  target.sprite(frame, { ...placement, anchorHeight: 3 });
  expect([...pixels]).toEqual([192, 192, 192, 255]);
});
