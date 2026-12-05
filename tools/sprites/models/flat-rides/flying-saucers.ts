import { box, cylinder } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { bumperCarPositions } from './bumper-cars';
import { CAR_COLOURS, M, TAU, plinth, post } from './parts';

const HALF = 1.9;
const FLOOR = 0.08;

/** Flying Saucers, 4 x 4: twelve hovering saucers drift and bump over an open-air pad. */
export function flyingSaucers(frame: number): Mesh {
  const mesh: Mesh = [...plinth(3.9, 3.9, FLOOR, M.asphalt)];
  for (const radius of [0.68, 1.325]) {
    mesh.push(...cylinder(0, 0, FLOOR, FLOOR + 0.007, radius + 0.07, radius + 0.07, 24, M.blue));
    mesh.push(...cylinder(0, 0, FLOOR + 0.007, FLOOR + 0.013, radius, radius, 24, M.asphalt));
  }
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
    mesh.push(
      ...cylinder(x, y, hover + 0.045, hover + 0.078, 0.222, 0.217, 10, M.white),
      ...cylinder(
        x,
        y,
        hover + 0.078,
        hover + 0.126,
        0.214,
        0.132,
        10,
        CAR_COLOURS[k % CAR_COLOURS.length],
      ),
      ...cylinder(x, y, hover + 0.126, hover + 0.153, 0.12, 0.103, 10, M.glass),
    );
    for (let lamp = 0; lamp < 4; lamp++) {
      const a = (lamp / 4) * TAU + k * 0.7;
      mesh.push(
        ...post(
          x + Math.cos(a) * 0.174,
          y + Math.sin(a) * 0.174,
          hover + 0.094,
          hover + 0.114,
          0.029,
          M.lit,
        ),
      );
    }
    if (frame >= 0) mesh.push(...rider(x, y, hover + 0.06));
  });
  return mesh;
}

export const model = animatedRide('Flying Saucers', flyingSaucers);
