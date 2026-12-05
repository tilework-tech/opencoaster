import { beam, box, cylinder, rotateZ } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { CAR_COLOURS, M, TAU, plinth } from './parts';

const TOP = 5.5;
/** Ring floor height: a slow turning climb, a pause at the top, the drop and the brakes. */
const RING_Z = [0.7, 1.7, 2.8, 3.9, 4.8, 4.8, 2.1, 0.55] as const;
const REST_Z = 0.3;
const SEATS = 16;

/** Roto-Drop, 3 x 3: a ring of sixteen seats turns as it climbs the tower, then drops onto brakes. */
export function rotoDrop(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.6, 2.6, 0.15, M.paving)];
  mesh.push(...cylinder(0, 0, 0.15, TOP, 0.22, 0.18, 12, M.white));
  for (const side of [-1, 1]) {
    mesh.push(
      ...beam([side * 0.22, 0, 0.15], [side * 0.18, 0, TOP], 0.062, M.steel),
      ...beam([0, side * 0.22, 0.15], [0, side * 0.18, TOP], 0.052, M.blue),
      ...box([side * 0.37 - 0.068, 0.14, 0.15], [side * 0.37 + 0.068, 0.57, 0.26], M.steel),
    );
  }
  for (let z = 0.6; z < TOP - 0.2; z += 0.9)
    mesh.push(...cylinder(0, 0, z, z + 0.06, 0.24, 0.24, 12, M.red));
  mesh.push(...cylinder(0, 0, TOP, TOP + 0.25, 0.34, 0.1, 12, M.red));
  mesh.push(...box([-0.05, -0.05, TOP + 0.25], [0.05, 0.05, TOP + 0.4], M.yellow));
  const z = frame < 0 ? REST_Z : RING_Z[frame];
  const ring: Mesh = [...cylinder(0, 0, z, z + 0.1, 0.62, 0.62, 16, M.purple, { capBottom: true })];
  ring.push(...cylinder(0, 0, z + 0.029, z + 0.064, 0.638, 0.638, 16, M.yellow));
  for (let seat = 0; seat < SEATS; seat++) {
    const a = (seat / SEATS) * TAU;
    const x = Math.cos(a) * 0.52;
    const y = Math.sin(a) * 0.52;
    ring.push(
      ...beam(
        [x * 0.9, y * 0.9, z + 0.1],
        [x * 0.9, y * 0.9, z + 0.4],
        0.06,
        CAR_COLOURS[seat % 3],
      ),
    );
    if (frame >= 0) ring.push(...rider(x, y, z + 0.1, seat % 2 === 0 ? M.blue : M.red));
  }
  mesh.push(...rotateZ(ring, frame < 0 ? 0 : (frame / 8) * (TAU / 3)));
  return mesh;
}

export const model = animatedRide('Roto-Drop', rotoDrop);
