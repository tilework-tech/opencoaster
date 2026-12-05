import { beam, box, polygon, rotateX, rotateY } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, plinth } from './parts';

const PIVOT_Z = 0.62;
/** Pod pitch and roll, in radians, through one programme. */
const POSES: ReadonlyArray<readonly [pitch: number, roll: number]> = [
  [0.12, 0],
  [0.2, 0.1],
  [0.05, 0.18],
  [-0.14, 0.08],
  [-0.2, -0.1],
  [-0.05, -0.18],
  [0.16, -0.12],
  [0.08, 0.14],
];

function pod(): Mesh {
  return [
    ...box([-0.6, -0.5, PIVOT_Z], [0.6, 0.5, PIVOT_Z + 0.62], M.white),
    ...box([-0.62, -0.52, PIVOT_Z + 0.62], [0.62, 0.52, PIVOT_Z + 0.68], M.blue),
    ...box([-0.43, -0.37, PIVOT_Z + 0.68], [0.43, 0.37, PIVOT_Z + 0.748], M.steel),
    ...box([-0.62, -0.53, PIVOT_Z + 0.05], [0.62, 0.53, PIVOT_Z + 0.134], M.blue),
    ...box([-0.41, 0.511, PIVOT_Z + 0.335], [0.41, 0.545, PIVOT_Z + 0.551], M.glass),
    ...polygon(
      [
        [-0.39, 0.546, PIVOT_Z + 0.359],
        [0.11, 0.546, PIVOT_Z + 0.537],
        [0.23, 0.546, PIVOT_Z + 0.537],
        [-0.2, 0.546, PIVOT_Z + 0.359],
      ],
      M.blue,
    ),
    ...[-0.43, 0.43].flatMap((x) =>
      box([x - 0.079, 0.5, PIVOT_Z + 0.16], [x + 0.079, 0.558, PIVOT_Z + 0.23], M.lit),
    ),
    ...box([-0.62, -0.3, PIVOT_Z + 0.2], [-0.6, 0.3, PIVOT_Z + 0.45], M.glass),
    ...box([-0.4, 0.5, PIVOT_Z + 0.08], [0.4, 0.52, PIVOT_Z + 0.32], M.red),
  ];
}

/** Motion Simulator, 2 x 2: a closed pod pitches and rolls on hydraulic rams through its film. */
export function motionSimulator(frame: number): Mesh {
  const mesh: Mesh = [...plinth(1.9, 1.9, 0.1, M.paving)];
  mesh.push(...box([-0.3, -0.3, 0.1], [0.3, 0.3, 0.3], M.steel));
  const [pitch, roll] = frame < 0 ? [0, 0] : POSES[frame];
  const body = rotateY(rotateX(pod(), roll, 0, PIVOT_Z), pitch, 0, PIVOT_Z);
  mesh.push(...body);
  for (const [x, y] of [
    [-0.45, -0.35],
    [0.45, -0.35],
    [-0.45, 0.35],
    [0.45, 0.35],
  ] as const) {
    const lift = frame < 0 ? 0 : x * Math.sin(pitch) - y * Math.sin(roll);
    mesh.push(...beam([x * 0.6, y * 0.6, 0.3], [x, y, PIVOT_Z + lift], 0.066, M.white));
    mesh.push(
      ...beam(
        [x * 0.6, y * 0.6, 0.3],
        [x * 0.81, y * 0.81, (PIVOT_Z + lift + 0.3) / 2],
        0.105,
        M.orange,
      ),
    );
  }
  mesh.push(...box([0.7, -0.25, 0.1], [0.95, 0.25, 0.4], M.timber));
  return mesh;
}

export const model = animatedRide('Motion Simulator', motionSimulator);
