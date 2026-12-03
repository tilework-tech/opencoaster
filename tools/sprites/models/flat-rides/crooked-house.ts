import { box, mapMesh, quad } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, plinth } from './parts';

const LEAN = 0.16;
const HEIGHT = 1.25;

/** Leans the house: higher points shift towards +x and twist slightly. */
function lean(mesh: Mesh): Mesh {
  return mapMesh(mesh, ([x, y, z]) => {
    const t = Math.max(0, z - 0.1) / HEIGHT;
    return [x + LEAN * t + 0.06 * y * t, y - 0.05 * x * t, z];
  });
}

/** Crooked House, 3 x 3: a leaning cottage; window lights wander from room to room as guests walk through. */
export function crookedHouse(frame: number): Mesh {
  const mesh: Mesh = [...plinth(2.9, 2.9, 0.1, M.paving)];
  const house: Mesh = [...box([-1.0, -0.95, 0.1], [0.95, 1.0, HEIGHT], M.pink)];
  house.push(
    ...quad(
      [
        [-1.08, -1.05, HEIGHT],
        [1.03, -1.05, HEIGHT],
        [1.03, 0.0, HEIGHT + 0.5],
        [-1.08, 0.0, HEIGHT + 0.5],
      ],
      M.purple,
    ),
    ...quad(
      [
        [-1.08, 0.0, HEIGHT + 0.5],
        [1.03, 0.0, HEIGHT + 0.5],
        [1.03, 1.1, HEIGHT],
        [-1.08, 1.1, HEIGHT],
      ],
      M.purple,
    ),
  );
  house.push(...box([0.45, 0.25, HEIGHT], [0.65, 0.45, HEIGHT + 0.62], M.brick));
  const windows: ReadonlyArray<readonly [x: number, z: number]> = [
    [-0.7, 0.35],
    [-0.25, 0.35],
    [0.6, 0.35],
    [-0.7, 0.85],
    [-0.25, 0.85],
    [0.2, 0.85],
    [0.6, 0.85],
    [0.2, 0.35],
  ];
  windows.forEach(([x, z], i) => {
    const on = frame >= 0 && (i + frame) % 8 < 2;
    if (x === 0.2 && z === 0.35) {
      house.push(...box([x - 0.12, 1.0, 0.1], [x + 0.12, 1.02, 0.62], M.wood));
      return;
    }
    house.push(...box([x - 0.12, 1.0, z - 0.14], [x + 0.12, 1.02, z + 0.14], on ? M.lit : M.glass));
    house.push(
      ...box([0.95, x - 0.12, z - 0.14], [0.97, x + 0.12, z + 0.14], on ? M.lit : M.glass),
    );
    house.push(
      ...box([x - 0.12, -0.97, z - 0.14], [x + 0.12, -0.95, z + 0.14], on ? M.lit : M.glass),
    );
    house.push(
      ...box([-1.02, x - 0.12, z - 0.14], [-1.0, x + 0.12, z + 0.14], on ? M.lit : M.glass),
    );
  });
  mesh.push(...lean(house));
  return mesh;
}

export const model = animatedRide('Crooked House', crookedHouse);
