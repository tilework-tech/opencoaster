import { beam, box, loft, polygon, rotateX } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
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
    ...box([-0.24, -0.63, hullZ - 0.12], [0.24, 0.63, hullZ + 0.026], M.timber),
    ...box([-0.34, -0.68, hullZ + 0.04], [0.34, 0.68, hullZ + 0.1], M.yellow),
    ...box([-0.3, -0.7, hullZ - 0.12], [0.3, -0.62, hullZ + 0.3], M.red),
    ...box([-0.3, 0.62, hullZ - 0.12], [0.3, 0.7, hullZ + 0.3], M.red),
  ];
  const section = (t: number): Vec3[] => {
    const w = 0.32 - 0.138 * Math.abs(t) ** 4;
    const z = hullZ + 0.08 + 0.22 * Math.abs(t) ** 3;
    const y = t * 0.78;
    return [
      [-w, y, z],
      [-w * 0.64, y, hullZ - 0.14],
      [w * 0.64, y, hullZ - 0.14],
      [w, y, z],
    ];
  };
  for (let i = 0; i < 10; i++) {
    const a = section(i / 5 - 1);
    const b = section((i + 1) / 5 - 1);
    mesh.push(...loft(a, b, i % 2 ? M.wood : M.brick));
    for (const edge of [0, 3]) mesh.push(...beam(a[edge], b[edge], 0.057, M.yellow));
  }
  mesh.push(
    ...beam([0, 0, hullZ + 0.06], [0, 0, hullZ + 0.76], 0.065, M.wood),
    ...beam([0, -0.65, hullZ + 0.26], [0, 0, hullZ + 0.69], 0.028, M.white),
    ...beam([0, 0.65, hullZ + 0.26], [0, 0, hullZ + 0.69], 0.028, M.white),
    ...polygon(
      [
        [0, 0, hullZ + 0.75],
        [0, 0.37, hullZ + 0.67],
        [0, 0, hullZ + 0.57],
      ],
      M.red,
    ),
  );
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
    for (const side of [-1, 1]) {
      mesh.push(
        ...beam([x, side * 1.17, 0.08], [x, side * 0.72, 1.21], 0.113, M.blue),
        ...beam([x, side * 0.72, 1.21], [x, 0, AXLE_Z], 0.11, M.blue),
        ...beam([x, side * 0.66, 0.08], [x, side * 0.72, 1.21], 0.048, M.white),
        ...beam([x, side * 0.72, 1.21], [x, 0, 1.21], 0.047, M.yellow),
      );
    }
  }
  mesh.push(...beam([-0.45, 0, AXLE_Z], [0.45, 0, AXLE_Z], 0.12, M.steel));
  mesh.push(...rotateX(shipAndArm(frame >= 0), frame < 0 ? 0 : SWING[frame], 0, AXLE_Z));
  return mesh;
}

export const model = animatedRide('Swinging Inverter Ship', swingingInverterShip);
