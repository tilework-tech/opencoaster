import { expect, it } from 'vitest';
import { RIDE_CATALOG, RideType } from '../../../../src/sim/rides/ride-types';
import { flatRideCellSprites } from '../../generate';
import { model } from './circus';

it('keeps the entrance slice animated in every circus view', () => {
  const entranceSlices = flatRideCellSprites(RIDE_CATALOG[RideType.Circus], model).filter(
    ({ key }) => key.endsWith('/cell-5'),
  );
  expect(entranceSlices).toHaveLength(4);
  for (const { key, frames } of entranceSlices) expect(frames, key).toHaveLength(model.frames);
});
