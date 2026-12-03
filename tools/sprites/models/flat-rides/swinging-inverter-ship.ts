import { beam, box, rotateX } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { M, plinth } from './parts';

const AXLE_Z = 1.85;
const ARM = 1.05;

function shipAndArm(withRiders: boolean): Mesh {
  const hullZ = AXLE_Z - ARM;
  const mesh: Mesh = [
    ...beam([0, 0, AXLE_Z], [0, 0, hullZ + 0.1], 0.12, M.steel),
    ...beam([0, 0, AXLE_Z], [0, 0, AXLE_Z + 0.55], 0.14, M.steel),
    ...box([-0.14, -0.14, AXLE_Z + 0.55], [0.14, 0.14, AXLE_Z + 0.75], M.gloom),
    ...box([-0.32, -0.66, hullZ - 0.18], [0.32, 0.66, hullZ + 0.04], M.wood),
    ...box([-0.34, -0.68, hullZ + 0.04], [0.34, 0.68, hullZ + 0.1], M.yellow),
    ...box([-0.3, -0.7, hullZ - 0.12], [0.3, -0.62, hullZ + 0.3], M.red),
    ...box([-0.3, 0.62, hullZ - 0.12], [0.3, 0.7, hullZ + 0.3], M.red),
  ];
  if (withRiders)
    for (let row = 0; row < 6; row++)
      for (const x of [-0.16, 0.16])
        mesh.push(...rider(x, -0.5 + row * 0.2, hullZ + 0.04, row % 2 ? M.red : M.blue));
  return mesh;
}

/** Ship angle, in radians from hanging, through a ride: swings build up to full loops. */
const SWING = [0.5, -0.9, 1.5, -2.2, Math.PI, 2.2, -1.5, 0.9] as const;

/** Swinging Inverter Ship, 1 x 4: a counterweighted ship swings higher until it loops the axle. */
export function swingingInverterShip(frame: number): Mesh {
  const mesh: Mesh = [...plinth(0.9, 3.8, 0.08, M.paving)];
  for (const x of [-0.42, 0.42]) {
    mesh.push(...beam([x, -1.1, 0.08], [x, 0, AXLE_Z], 0.09, M.white));
    mesh.push(...beam([x, 1.1, 0.08], [x, 0, AXLE_Z], 0.09, M.white));
  }
  mesh.push(...beam([-0.45, 0, AXLE_Z], [0.45, 0, AXLE_Z], 0.12, M.steel));
  mesh.push(...rotateX(shipAndArm(frame >= 0), frame < 0 ? 0 : SWING[frame], 0, AXLE_Z));
  return mesh;
}

export const model = animatedRide('Swinging Inverter Ship', swingingInverterShip);
