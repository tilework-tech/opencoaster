import { beam, box, rotateX, rotateZ, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { M, TAU, plinth } from './parts';

const RING_R = 0.36;
const HUB_Z = 0.82;
const CENTRES = [
  [-0.62, -0.62],
  [0.62, -0.62],
  [-0.62, 0.62],
  [0.62, 0.62],
] as const;

/** A single ring tube in the x-z plane around the origin, with its rider strapped in the middle. */
function ring(withRider: boolean, colour: (typeof M)[keyof typeof M]): Mesh {
  const mesh: Mesh = [];
  const segments = 12;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    mesh.push(
      ...beam(
        [Math.cos(a0) * RING_R, 0, Math.sin(a0) * RING_R],
        [Math.cos(a1) * RING_R, 0, Math.sin(a1) * RING_R],
        0.075,
        i % 4 === 0 ? M.yellow : colour,
      ),
    );
  }
  mesh.push(...beam([-RING_R, 0, 0], [RING_R, 0, 0], 0.047, M.steel));
  mesh.push(...box([-0.071, -0.074, -0.19], [0.071, 0.074, 0.025], M.blue));
  for (const x of [-0.093, 0.093])
    mesh.push(...beam([x, -0.039, -0.17], [x, 0.049, 0.063], 0.036, M.yellow));
  if (withRider) mesh.push(...rider(0, 0, -0.12));
  return mesh;
}

/** Space Rings, 3 x 3: four riders tumble inside free-spinning rings under a steel frame. */
export function spaceRings(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.9, 2.9, 0.08, M.paving)];
  for (const [x, y] of [
    [-1.2, -1.2],
    [1.2, -1.2],
    [-1.2, 1.2],
    [1.2, 1.2],
  ] as const) {
    mesh.push(...beam([x, y, 0.08], [x, y, HUB_Z + 0.55], 0.094, M.steel));
    mesh.push(...beam([x * 0.67, y, 0.084], [x, y, 0.72], 0.055, M.blue));
  }
  for (const x of [-1.2, 1.2])
    mesh.push(...beam([x, -1.2, HUB_Z + 0.55], [x, 1.2, HUB_Z + 0.55], 0.07, M.blue));
  for (const y of [-0.62, 0.62])
    mesh.push(...beam([-1.2, y, HUB_Z + 0.55], [1.2, y, HUB_Z + 0.55], 0.07, M.blue));
  const colours = [M.red, M.yellow, M.green, M.orange];
  CENTRES.forEach(([x, y], k) => {
    const spin = frame < 0 ? 0 : ((frame + k * 2) / 8) * TAU;
    const tumble = frame < 0 ? 0 : ((frame * 3 + k) / 8) * TAU;
    const body = rotateZ(rotateX(ring(frame >= 0, colours[k]), tumble, 0, 0), spin);
    mesh.push(...translateMesh(body, x, y, HUB_Z));
    mesh.push(...beam([x, y, HUB_Z + RING_R + 0.03], [x, y, HUB_Z + 0.55], 0.03, M.steel));
  });
  return mesh;
}

export const model = animatedRide('Space Rings', spaceRings);
