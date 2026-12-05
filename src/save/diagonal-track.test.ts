import { describe, expect, it } from 'vitest';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { flatLargeDesignPark, placeBuiltInDesign } from '../designs/design-fixtures';
import { buildCircuit, createCoaster, flatOwnedSim } from '../sim/rides/coaster-fixtures';
import { getTrackPath } from '../sim/track/track-path';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';
import { deserialize, serialize } from './save';

describe('saved track headings', () => {
  it('restores octants, geometry and bank in a diagonal circuit', () => {
    const sim = flatLargeDesignPark();
    const design = BUILTIN_DESIGNS.find((d) => d.name === 'Sawmill Figure-8')!;
    const rideId = placeBuiltInDesign(sim, design, 3);
    const { world } = sim;
    expect(world.track.closed[rideId]).toBe(1);
    expect(world.track.pieces.cols.dir.some((dir) => dir >= 4)).toBe(true);
    const loaded = deserialize(serialize(world));
    expect(loaded.track.pieces.cols).toEqual(world.track.pieces.cols);
    expect(loaded.track.closed[rideId]).toBe(1);
    expect(getTrackPath(loaded, rideId)).toEqual(getTrackPath(world, rideId));
  });

  it('loads a v54 cardinal circuit with the same directions, links and path', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim);
    buildCircuit(sim, rideId);
    const { world } = sim;
    const source = withoutColumns(serialize(world), 54, allWorldViews(world), []);
    const loaded = deserialize(source);
    expect(loaded.track.closed[rideId]).toBe(1);
    expect(loaded.track.pieces.cols.dir).toEqual(world.track.pieces.cols.dir);
    expect(getTrackPath(loaded, rideId)).toEqual(getTrackPath(world, rideId));
  });
});
