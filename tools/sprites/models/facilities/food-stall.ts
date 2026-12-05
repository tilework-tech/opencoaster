import { cylinder } from '../../mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, oval, stripedCanopy } from './common';

export const foodStall: FacilityModel = {
  key: 'facilities/food-stall',
  frames: 4,
  build: (frame) => [
    ...counterBooth(m.timber, m.red, frame),
    ...stripedCanopy(m.red, m.white),
    ...cylinder(0, 0, 0.44, 0.54, 0.35, 0.36, 18, m.steel),
    ...cylinder(0, 0, 0.54, 0.65, 0.36, 0.3, 18, m.steel),
    ...cylinder(0, 0, 0.65, 0.76, 0.3, 0.16, 18, m.steel),
    ...oval([0, 0, 0.79], 0.076, 0.055, m.yellow),
  ],
};
