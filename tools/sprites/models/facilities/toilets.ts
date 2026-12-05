import { box } from '../../mesh';
import type { FacilityModel } from './common';
import { facilityMaterials as m, gabledRoof } from './common';

export const toilets: FacilityModel = {
  key: 'facilities/toilets',
  frames: 4,
  build(frame) {
    return [
      ...box([-0.42, -0.38, 0], [0.42, 0.42, 0.043], m.stone),
      ...box([-0.365, -0.335, 0.043], [0.365, 0.335, 0.48], m.white),
      ...box([-0.374, -0.345, 0.047], [0.374, 0.346, 0.126], m.blue),
      ...box([-0.384, -0.36, 0.438], [0.384, 0.36, 0.485], m.blue),
      ...gabledRoof(0.84, 0.76, 0.485, 0.8, m.brick, m.timber),
      ...box([0.18, -0.18, 0.59], [0.276, -0.072, 0.77], m.brick),
      ...box([0.16, -0.2, 0.77], [0.295, -0.056, 0.812], m.stone),
      ...[-0.172, 0.172].flatMap((x, i) => [
        ...box([x - 0.133, 0.33, 0.035], [x + 0.133, 0.365, 0.37], m.stone),
        ...box([x - 0.104, 0.365, 0.045], [x + 0.104, 0.376, 0.33], i ? m.green : m.blue),
        ...box([x - 0.055, 0.376, 0.213], [x + 0.055, 0.389, 0.291], m.glass),
        ...box([x + 0.054, 0.377, 0.146], [x + 0.081, 0.396, 0.173], m.yellow),
      ]),
      ...box([-0.156, 0.383, 0.5], [0.156, 0.4, 0.606], m.blue),
      ...box([-0.1, 0.4, 0.524], [-0.049, 0.417, 0.583], m.white),
      ...box([0.049, 0.4, 0.524], [0.1, 0.417, 0.583], m.white),
      ...box([-0.024, 0.4, 0.519], [0.024, 0.422, 0.586], frame % 2 === 0 ? m.lamp : m.white),
    ];
  },
};
