import { box, cylinder, orientedBox } from '../../mesh';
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
  mesh.push(...stripedCone(0, 0, WALL_TOP, ROOF_TOP, 1.4, 0.08, 16, M.red, M.yellow));
  mesh.push(...post(0, 0, ROOF_TOP, POLE_TOP, 0.03, M.steel));
  if (frame < 0)
    mesh.push(...box([0.02, -0.01, POLE_TOP - 0.24], [0.06, 0.01, POLE_TOP - 0.02], M.blue));
  else {
    const heading = (frame / 8) * TAU;
    mesh.push(
      ...orientedBox(
        Math.cos(heading) * 0.13,
        Math.sin(heading) * 0.13,
        POLE_TOP - 0.12,
        0.26,
        0.02,
        0.1,
        heading,
        M.blue,
      ),
    );
  }
  for (let side = 0; side < 4; side++) {
    const a = (side / 4) * TAU + TAU / 8;
    const x = Math.cos(a) * 1.36;
    const y = Math.sin(a) * 1.36;
    mesh.push(...bulbs([x, y, WALL_TOP + 0.03], [x, y, WALL_TOP + 0.03], 1, frame + side * 2));
  }
  mesh.push(...box([-0.3, 1.2, 0.08], [0.3, 1.44, 0.5], M.yellow));
  mesh.push(...box([-0.16, 1.43, 0.08], [0.16, 1.45, 0.4], M.gloom));
  mesh.push(...bulbs([-0.28, 1.46, 0.46], [0.28, 1.46, 0.46], 8, frame));
  mesh.push(...cylinder(0, 0, 0.08, 0.1, 0.4, 0.4, 8, M.timber));
  return mesh;
}

export const model = animatedRide('Circus', circus);
