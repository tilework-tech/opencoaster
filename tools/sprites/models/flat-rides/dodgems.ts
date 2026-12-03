import { box, orientedBox } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide, rider } from '../rides/common';
import { bumperCarPositions } from './bumper-cars';
import { CAR_COLOURS, M, bulbs, plinth, post } from './parts';

const HALF = 1.9;
const FLOOR = 0.1;
const ROOF = 0.86;

/** Dodgems, 4 x 4: bumper cars under a pole-fed canopy; the canopy lights chase while running. */
export function dodgems(frame: number): Mesh {
  const mesh: Mesh = [...plinth(3.9, 3.9, FLOOR, M.steel)];
  for (const x of [-HALF + 0.08, HALF - 0.08])
    for (const y of [-HALF + 0.08, 0, HALF - 0.08])
      mesh.push(...post(x, y, FLOOR, ROOF, 0.05, M.white));
  mesh.push(...box([-HALF, -HALF, ROOF], [HALF, HALF, ROOF + 0.06], M.blue));
  mesh.push(
    ...box([-HALF + 0.3, -HALF + 0.3, ROOF + 0.06], [HALF - 0.3, HALF - 0.3, ROOF + 0.2], M.yellow),
  );
  mesh.push(
    ...bulbs([-HALF, HALF + 0.02, ROOF + 0.03], [HALF, HALF + 0.02, ROOF + 0.03], 16, frame),
  );
  mesh.push(
    ...bulbs([HALF + 0.02, -HALF, ROOF + 0.03], [HALF + 0.02, HALF, ROOF + 0.03], 16, frame + 3),
  );
  bumperCarPositions(frame, 12, HALF - 0.1).forEach(({ at: [x, y], heading }, k) => {
    mesh.push(
      ...orientedBox(x, y, FLOOR, 0.32, 0.22, 0.12, heading, CAR_COLOURS[k % CAR_COLOURS.length]),
    );
    mesh.push(...orientedBox(x, y, FLOOR, 0.36, 0.26, 0.04, heading, M.gloom));
    const px = x - Math.cos(heading) * 0.12;
    const py = y - Math.sin(heading) * 0.12;
    mesh.push(...post(px, py, FLOOR + 0.12, ROOF, 0.012, M.steel));
    if (frame >= 0)
      mesh.push(...rider(x + Math.cos(heading) * 0.03, y + Math.sin(heading) * 0.03, FLOOR + 0.06));
  });
  return mesh;
}

export const model = animatedRide('Dodgems', dodgems);
