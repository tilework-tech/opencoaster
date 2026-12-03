import { box, cylinder } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { bumperCarPositions } from './bumper-cars';
import { CAR_COLOURS, M, plinth, post } from './parts';

const HALF = 1.9;
const FLOOR = 0.08;

/** Flying Saucers, 4 x 4: twelve hovering saucers drift and bump over an open-air pad. */
export function flyingSaucers(frame: number): Mesh {
  const mesh: Mesh = [...plinth(3.9, 3.9, FLOOR, M.asphalt)];
  for (let i = 0; i <= 8; i++) {
    const s = -HALF + (i / 8) * 2 * HALF;
    for (const [x, y] of [
      [s, -HALF],
      [s, HALF],
      [-HALF, s],
      [HALF, s],
    ] as const)
      mesh.push(...post(x, y, FLOOR, FLOOR + 0.18, 0.025, M.steel));
  }
  mesh.push(
    ...box([-HALF, -HALF - 0.02, FLOOR + 0.14], [HALF, -HALF + 0.02, FLOOR + 0.18], M.yellow),
  );
  mesh.push(
    ...box([-HALF, HALF - 0.02, FLOOR + 0.14], [HALF, HALF + 0.02, FLOOR + 0.18], M.yellow),
  );
  mesh.push(
    ...box([-HALF - 0.02, -HALF, FLOOR + 0.14], [-HALF + 0.02, HALF, FLOOR + 0.18], M.yellow),
  );
  mesh.push(
    ...box([HALF - 0.02, -HALF, FLOOR + 0.14], [HALF + 0.02, HALF, FLOOR + 0.18], M.yellow),
  );
  bumperCarPositions(frame, 12, HALF).forEach(({ at: [x, y] }, k) => {
    const hover = frame < 0 ? FLOOR : FLOOR + 0.04 + 0.02 * ((k + Math.max(frame, 0)) % 2);
    mesh.push(
      ...cylinder(x, y, hover, hover + 0.06, 0.2, 0.22, 10, CAR_COLOURS[k % CAR_COLOURS.length], {
        capBottom: true,
      }),
    );
    mesh.push(...cylinder(x, y, hover + 0.06, hover + 0.09, 0.22, 0.1, 10, M.white));
    if (frame >= 0) mesh.push(...rider(x, y, hover + 0.06));
  });
  return mesh;
}

export const model = animatedRide('Flying Saucers', flyingSaucers);
