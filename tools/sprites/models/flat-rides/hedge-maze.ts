import { mazeWalkerSpriteKey } from '../../../../src/render/world-art';
import { box, rotateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import type { SpriteDef } from '../../output';
import { renderMesh } from '../../raster';
import { personMesh } from '../people';
import type { RideModel } from '../rides';
import { M } from './parts';

const SIZE = 5;

/**
 * Hedge Maze floor, 5 x 5: a gravel walk on every tile. The hedges are wall scenery the maze tool
 * places, so the ride's own art is only the ground they stand on.
 */
export function hedgeMazeFloor(): Mesh {
  const mesh: Mesh = [];
  const half = SIZE / 2;
  for (let x = 0; x < SIZE; x++)
    for (let y = 0; y < SIZE; y++) {
      const x0 = x - half;
      const y0 = y - half;
      mesh.push(
        ...box([x0, y0, 0], [x0 + 1, y0 + 1, 0.02], (x + y) % 2 === 0 ? M.paving : M.timber),
      );
    }
  return mesh;
}

export const model: RideModel = {
  key: 'rides/hedge-maze',
  frames: 1,
  build: () => hedgeMazeFloor(),
};

/** Walking guests drawn along the maze route: four headings, four views, a four-step walk cycle. */
export function hedgeMazeWalkerSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (let heading = 0; heading < 4; heading++)
    for (let view = 0; view < 4; view++)
      out.push({
        key: mazeWalkerSpriteKey((heading + view) & 3, view),
        frames: Array.from({ length: 4 }, (_, step) =>
          renderMesh(rotateMesh(personMesh(heading, (heading + view) & 3, step), view)),
        ),
        footprint: { width: 1, height: 1 },
      });
  return out;
}
