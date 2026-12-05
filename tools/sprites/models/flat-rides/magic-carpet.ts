import { beam, box, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { M, TAU, plinth } from './parts';

const AXLE_Z = 1.45;
const ARM = 1.05;
const PIVOTS = [-0.55, 0.55] as const;
const CAR_DROP = 0.18;

/** The carpet car, level, centred on its pivot line. */
function carpet(withRiders: boolean): Mesh {
  const mesh: Mesh = [
    ...box([-0.36, -0.78, -CAR_DROP], [0.36, 0.78, -CAR_DROP + 0.05], M.purple),
    ...box([-0.38, -0.8, -CAR_DROP - 0.03], [0.38, 0.8, -CAR_DROP], M.yellow),
    ...box([-0.04, -0.78, -CAR_DROP + 0.05], [0.04, 0.78, -CAR_DROP + 0.2], M.steel),
  ];
  for (const side of [-1, 1]) {
    mesh.push(
      ...beam(
        [side * 0.36, -0.78, -CAR_DROP + 0.043],
        [side * 0.36, 0.78, -CAR_DROP + 0.043],
        0.048,
        M.red,
      ),
      ...beam(
        [-0.36, side * 0.78, -CAR_DROP + 0.042],
        [0, side * 0.85, -CAR_DROP + 0.145],
        0.057,
        M.yellow,
      ),
      ...beam(
        [0, side * 0.85, -CAR_DROP + 0.145],
        [0.36, side * 0.78, -CAR_DROP + 0.042],
        0.057,
        M.yellow,
      ),
    );
    for (let i = 0; i < 8; i++) {
      const y = (i - 3.5) * 0.19;
      mesh.push(
        ...box(
          [side * 0.375 - 0.024, y - 0.034, -CAR_DROP - 0.037],
          [side * 0.375 + 0.024, y + 0.034, -CAR_DROP + 0.011],
          M.orange,
        ),
      );
    }
  }
  if (withRiders)
    for (let i = 0; i < 6; i++)
      for (const x of [-0.2, 0.2])
        mesh.push(...rider(x, -0.65 + i * 0.26, -CAR_DROP + 0.05, i % 2 === 0 ? M.red : M.blue));
  return mesh;
}

/** Magic Carpet, 1 x 4: parallel arms carry a level carpet in full circles over the axle. */
export function magicCarpet(frame: number): Mesh {
  const mesh: Mesh = [...plinth(0.9, 3.8, 0.08, M.paving)];
  for (const x of [-0.42, 0.42]) {
    mesh.push(...beam([x, -1.5, 0.08], [x, 0, AXLE_Z], 0.08, M.purple));
    mesh.push(...beam([x, -0.94, 0.58], [x, 0.94, 0.58], 0.067, M.yellow));
    mesh.push(...beam([x, 1.5, 0.08], [x, 0, AXLE_Z], 0.08, M.steel));
  }
  mesh.push(...beam([-0.45, 0, AXLE_Z], [0.45, 0, AXLE_Z], 0.1, M.red));
  const a = frame < 0 ? 0 : (frame / 8) * TAU;
  const dy = Math.sin(a) * ARM;
  const dz = -Math.cos(a) * ARM;
  for (const py of PIVOTS)
    for (const x of [-0.3, 0.3])
      mesh.push(...beam([x, py, AXLE_Z], [x, py + dy, AXLE_Z + dz], 0.05, M.white));
  mesh.push(...translateMesh(carpet(frame >= 0), 0, dy, AXLE_Z + dz));
  return mesh;
}

export const model = animatedRide('Magic Carpet', magicCarpet);
