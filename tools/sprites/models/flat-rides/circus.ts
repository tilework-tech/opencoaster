import { beam, box, cylinder, polygon, rotateZ } from '../../mesh';
import type { Mesh } from '../../mesh';
import { stripedCone } from '../flat-rides';
import { animatedRide } from '../rides/common';
import { M, TAU, bulbs, plinth, post, stripedWall } from './parts';

const WALL_TOP = 0.62;
const ROOF_TOP = 1.5;
const POLE_TOP = 1.8;

/** Circus, 3 x 3: a striped big top; the pennant streams round and the eave lights chase in a show. */
export function circus(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.9, 2.9, 0.08, M.paving)];
  mesh.push(...stripedWall(1.32, 0.08, WALL_TOP, 16, M.red, M.white));
  mesh.push(
    ...stripedCone(0, 0, WALL_TOP, 0.87, 1.4, 0.84, 16, M.red, M.white),
    ...stripedCone(0, 0, 0.87, 1.27, 0.84, 0.36, 16, M.red, M.white),
    ...stripedCone(0, 0, 1.27, ROOF_TOP, 0.36, 0.08, 16, M.red, M.white),
    ...cylinder(0, 0, WALL_TOP - 0.044, WALL_TOP + 0.023, 1.39, 1.415, 16, M.yellow, {
      capTop: false,
    }),
    ...cylinder(0, 0, 1.452, 1.517, 0.153, 0.078, 10, M.yellow),
  );
  mesh.push(...post(0, 0, ROOF_TOP, POLE_TOP, 0.03, M.steel));
  mesh.push(
    ...rotateZ(
      polygon(
        [
          [0.018, 0, POLE_TOP],
          [0.31, 0.022, POLE_TOP - 0.062],
          [0.018, 0, POLE_TOP - 0.18],
        ],
        M.blue,
      ),
      (Math.max(frame, 0) / 8) * TAU,
    ),
  );
  for (let side = 0; side < 4; side++) {
    const a = (side / 4) * TAU + TAU / 8;
    const x = Math.cos(a) * 1.36;
    const y = Math.sin(a) * 1.36;
    mesh.push(...bulbs([x, y, WALL_TOP + 0.03], [x, y, WALL_TOP + 0.03], 1, frame + side * 2));
  }
  mesh.push(...box([-0.36, 1.18, 0.08], [0.36, 1.44, 0.5], M.red));
  mesh.push(
    ...polygon(
      [
        [-0.43, 1.46, 0.49],
        [0.43, 1.46, 0.49],
        [0, 1.34, 0.92],
      ],
      M.blue,
    ),
  );
  for (const side of [-1, 1]) {
    mesh.push(...beam([side * 0.43, 1.46, 0.49], [0, 1.34, 0.92], 0.041, M.yellow));
    mesh.push(...beam([side * 0.32, 1.434, 0.1], [side * 0.32, 1.434, 0.485], 0.052, M.yellow));
  }
  mesh.push(...box([-0.16, 1.43, 0.08], [0.16, 1.45, 0.4], M.gloom));
  mesh.push(
    ...beam([-0.305, 1.395, 0.913], [0.305, 1.395, 0.913], 0.05, M.blue),
    ...bulbs([-0.28, 1.395, 0.963], [0.28, 1.395, 0.963], 8, frame),
  );
  mesh.push(...cylinder(0, 0, 0.08, 0.1, 0.4, 0.4, 8, M.timber));
  return mesh;
}

export const model = animatedRide('Circus', circus);
