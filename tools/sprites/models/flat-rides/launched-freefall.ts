import { beam, box, cylinder } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { CAR_COLOURS, M, TAU, plinth } from './parts';

const TOP = 5.3;
const HALF = 0.18;
/** Car floor height through a launch: fired up, over the top, falling back and settling. */
const CAR_Z = [0.95, 2.6, 4.3, 4.75, 3.9, 2.3, 0.95, 0.5] as const;
const REST_Z = 0.22;

function lattice(): Mesh {
  const mesh: Mesh = [];
  const corners = [
    [-HALF, -HALF],
    [HALF, -HALF],
    [HALF, HALF],
    [-HALF, HALF],
  ] as const;
  for (const [x, y] of corners) mesh.push(...beam([x, y, 0.15], [x, y, TOP], 0.05, M.steel));
  for (let z = 0.4; z < TOP; z += 0.45)
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = corners[i];
      const [x1, y1] = corners[(i + 1) % 4];
      mesh.push(
        ...beam([x0, y0, z], [x1, y1, z + 0.4], 0.044, M.white),
        ...beam([x0, y0, z + 0.4], [x1, y1, z], 0.033, M.steel),
        ...beam([x0, y0, z], [x1, y1, z], 0.042, M.yellow),
      );
    }
  mesh.push(
    ...box([-0.28, -0.28, TOP], [0.28, 0.28, TOP + 0.12], M.red),
    ...cylinder(0, 0, TOP + 0.12, TOP + 0.21, 0.195, 0.105, 8, M.yellow),
  );
  return mesh;
}

/** Launched Freefall, 3 x 3: eight riders ring a car that air pressure fires up the lattice tower. */
export function launchedFreefall(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.6, 2.6, 0.15, M.paving), ...lattice()];
  mesh.push(...cylinder(0, 0, 0.15, 0.25, 0.75, 0.75, 12, M.steel));
  for (const x of [-0.7, 0.7])
    for (const y of [-0.7, 0.7])
      mesh.push(...beam([x, y, 0.15], [x * 0.23, y * 0.23, 0.73], 0.095, M.blue));
  const z = frame < 0 ? REST_Z : CAR_Z[frame];
  mesh.push(...cylinder(0, 0, z, z + 0.08, 0.52, 0.52, 12, M.blue, { capBottom: true }));
  mesh.push(...cylinder(0, 0, z + 0.052, z + 0.085, 0.545, 0.523, 12, M.yellow));
  for (let seat = 0; seat < 8; seat++) {
    const a = (seat / 8) * TAU;
    const x = Math.cos(a) * 0.4;
    const y = Math.sin(a) * 0.4;
    mesh.push(
      ...beam(
        [x * 0.7, y * 0.7, z + 0.08],
        [x * 0.7, y * 0.7, z + 0.42],
        0.05,
        CAR_COLOURS[seat % 2],
      ),
    );
    if (frame >= 0) mesh.push(...rider(x, y, z + 0.08, seat % 2 === 0 ? M.blue : M.red));
  }
  return mesh;
}

export const model = animatedRide('Launched Freefall', launchedFreefall);
