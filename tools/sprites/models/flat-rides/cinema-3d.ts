import { beam, box, cylinder, polygon } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, TAU, bulbs, plinth } from './parts';

const DOME_RINGS: ReadonlyArray<readonly [z: number, radius: number]> = [
  [0.12, 1.3],
  [0.55, 1.26],
  [0.9, 1.1],
  [1.18, 0.82],
  [1.36, 0.45],
  [1.42, 0],
];

/** 3D Cinema, 3 x 3: a panelled dome behind a lit marquee; the bulbs chase while a film runs. */
export function cinema3d(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.9, 2.9, 0.12, M.paving)];
  for (let i = 0; i + 1 < DOME_RINGS.length; i++) {
    const [z0, r0] = DOME_RINGS[i];
    const [z1, r1] = DOME_RINGS[i + 1];
    mesh.push(
      ...cylinder(0, 0, z0, z1, r0, r1, 10, i % 2 === 0 ? M.white : M.steel, { phase: i * 0.31 }),
    );
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const rib = ([z, r]: readonly [number, number]): Vec3 => [
      Math.cos(a) * (r + 0.013),
      Math.sin(a) * (r + 0.013),
      z,
    ];
    for (let ring = 0; ring + 1 < DOME_RINGS.length; ring++)
      mesh.push(
        ...beam(
          rib(DOME_RINGS[ring]),
          rib(DOME_RINGS[ring + 1]),
          0.037,
          ring % 2 ? M.yellow : M.blue,
        ),
      );
  }
  mesh.push(...box([-0.55, 0.9, 0.12], [0.55, 1.42, 0.62], M.purple));
  mesh.push(...box([-0.62, 1.05, 0.62], [0.62, 1.44, 0.86], M.gloom));
  mesh.push(...box([-0.18, 1.41, 0.12], [0.18, 1.43, 0.48], M.glass));
  mesh.push(...bulbs([-0.56, 1.45, 0.82], [0.56, 1.45, 0.82], 8, frame));
  mesh.push(...bulbs([-0.56, 1.45, 0.66], [0.56, 1.45, 0.66], 8, frame + 4));
  mesh.push(...box([-0.57, 1.446, 0.687], [0.57, 1.47, 0.797], M.blue));
  for (const x of [-0.41, 0.41]) {
    mesh.push(
      ...box([x - 0.095, 1.418, 0.198], [x + 0.095, 1.441, 0.48], M.yellow),
      ...box([x - 0.067, 1.44, 0.231], [x + 0.067, 1.455, 0.446], x < 0 ? M.red : M.blue),
      ...beam([x - 0.13, 1.443, 0.64], [x - 0.13, 1.443, 1.04], 0.059, M.white),
    );
  }
  for (const x of [-0.21, 0, 0.21])
    mesh.push(
      ...polygon(
        [
          [x - 0.07, 1.472, 0.736],
          [x, 1.472, 0.786],
          [x + 0.07, 1.472, 0.736],
          [x, 1.472, 0.704],
        ],
        M.yellow,
      ),
    );
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const at = [Math.cos(a) * 1.38, Math.sin(a) * 1.38, 0.2] as const;
    const step = (i + 2 * Math.max(frame, 0)) % 16;
    const lit = frame >= 0 && (step < 4 || (step >= 8 && step < 11));
    mesh.push(...bulbs(at, at, 1, lit ? 0 : -1));
  }
  return mesh;
}

export const model = animatedRide('3D Cinema', cinema3d);
