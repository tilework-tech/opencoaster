import { box, cylinder, material } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { ramp } from '../../palette';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, stripedCanopy, tubing } from './common';

const WARM_CUP_LID = material(ramp('animal-ivory'), { finish: 'paint', levelBias: -0.65 });
const VINTAGE_BLUE = material(ramp('blue'), { finish: 'paint', levelBias: -0.55 });

export function cupSculpture(body: Material, trim: Material, frame: number, hot = false): Mesh {
  const cupBody = body === m.blue ? VINTAGE_BLUE : body;
  const mesh: Mesh = [
    ...cylinder(0, 0, 0.44, 0.82, 0.2, 0.29, 16, cupBody),
    ...cylinder(0, 0, 0.54, 0.66, 0.229, 0.258, 16, trim),
    ...cylinder(0, 0, 0.8, 0.847, 0.302, 0.305, 16, WARM_CUP_LID),
    ...cylinder(0, 0, 0.847, 0.875, 0.29, 0.239, 16, hot ? trim : WARM_CUP_LID),
  ];
  if (hot) {
    mesh.push(
      ...tubing(
        [
          [0.22, 0, 0.76],
          [0.36, 0, 0.76],
          [0.41, 0, 0.7],
          [0.37, 0, 0.61],
          [0.24, 0, 0.59],
        ],
        0.055,
        cupBody,
      ),
    );
    for (const x of [-0.105, 0.048]) {
      const drift = Math.sin((frame * Math.PI) / 2 + x * 10) * 0.025;
      mesh.push(
        ...tubing(
          [
            [x, 0, 0.91],
            [x - 0.025, 0, 0.97],
            [x + 0.034 + drift, 0, 1.034],
            [x + drift, 0, 1.09],
          ],
          0.036,
          WARM_CUP_LID,
        ),
      );
    }
  } else {
    mesh.push(
      ...tubing(
        [
          [0.06, 0.03, 0.87],
          [0.04, 0.03, 1.055],
          [0.14, 0.03, 1.12],
        ],
        0.053,
        m.red,
      ),
      ...tubing(
        [
          [0.047, 0.03, 0.997],
          [0.042, 0.03, 1.035],
        ],
        0.056,
        WARM_CUP_LID,
      ),
    );
  }
  for (const x of [-0.16, 0.02])
    mesh.push(...cylinder(x, 0.24, 0.22, 0.3, 0.036, 0.043, 8, cupBody));
  return mesh;
}

export const drinkStall: FacilityModel = {
  key: 'facilities/drink-stall',
  frames: 4,
  build: (frame) => [
    ...counterBooth(m.blue, m.white, frame),
    ...stripedCanopy(m.blue, m.white),
    ...cupSculpture(m.blue, m.yellow, frame),
    ...box([-0.06, 0.266, 0.685], [0.06, 0.28, 0.76], WARM_CUP_LID),
  ],
};
