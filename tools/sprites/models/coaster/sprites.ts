import {
  CHAIN_FRAMES as RENDER_CHAIN_FRAMES,
  TRACK_ARTS,
  artPieces,
  carSpriteKey,
  suspendedRiderKey,
} from '../../../../src/render/coaster-art';
import { rotateOffset } from '../../../../src/render/projection';
import { renderWorldMesh as renderMesh, SPRITE_PIXEL_SCALE, TRANSPARENT } from '../../raster';
import { clipMesh, rotateMesh, translateMesh } from '../../mesh';
import { isVerticalPiece } from '../../../../src/sim/track/piece-rules';
import type { Mesh } from '../../mesh';
import type { SpriteDef } from '../../output';
import { CAR_BANK_NAMES, CAR_HEADINGS, CAR_PITCH_NAMES, suspendedRiderMesh } from './cars';
import { TRACK_LOOKS } from './families';
import { COASTER_MODELS } from './family-models';
import { CHAIN_FRAMES, trackPieceMesh, variantsOf } from './track';

if (CHAIN_FRAMES !== RENDER_CHAIN_FRAMES)
  throw new Error('Chain animation length differs between the renderer and the sprite tool');

const ONE_TILE = { width: 1, height: 1 };
const EMPTY_CELL = {
  width: 2 * SPRITE_PIXEL_SCALE,
  height: 2 * SPRITE_PIXEL_SCALE,
  anchor: { x: SPRITE_PIXEL_SCALE, y: SPRITE_PIXEL_SCALE },
  pixels: new Uint8Array(4 * SPRITE_PIXEL_SCALE * SPRITE_PIXEL_SCALE).fill(TRANSPARENT),
  pixelScale: SPRITE_PIXEL_SCALE,
};
/** Tiles a vertical column's cross-section reaches past the edge it stands on. */
const VERTICAL_OVERHANG = 0.25;
/** Diagonal rails and ties straddle both sides of the corner at a join. */
const DIAGONAL_OVERHANG = 0.27;

/** Streams track cells, support pieces and cars of every coaster family without buffering all in RAM. */
export function* iterCoasterSprites(): IterableIterator<SpriteDef> {
  for (const art of TRACK_ARTS) {
    for (const piece of artPieces(art)) {
      for (const variant of variantsOf(piece)) {
        const phases = variant === '+chain' ? CHAIN_FRAMES : 1;
        const locals = Array.from({ length: phases }, (_, phase) =>
          trackPieceMesh(piece, art, variant, phase),
        );
        // Vertical track stands on a tile edge, so its cells keep the half of the column that
        // overhangs the tile.
        const margin = isVerticalPiece(piece)
          ? VERTICAL_OVERHANG + (TRACK_LOOKS[art].railRise ?? 0)
          : piece.diagonalEntry || piece.eighthTurn
            ? DIAGONAL_OVERHANG + (TRACK_LOOKS[art].railRise ?? 0)
            : 0;
        for (let index = 0; index < piece.footprint.length; index++) {
          const cell = piece.footprint[index]!;
          for (let view = 0; view < 4; view++) {
            const [centreX, centreY] = rotateOffset(cell.i, cell.j, view as 0 | 1 | 2 | 3);
            const centre = [centreX, centreY, 0] as const;
            const shift = (mesh: Mesh): Mesh => translateMesh(mesh, -centre[0], -centre[1], 0);
            const turned = locals.map((local) => rotateMesh(local, view));
            const cells = turned.map((mesh) =>
              shift(
                clipMesh(
                  mesh,
                  centre[0] - 0.5 - margin,
                  centre[0] + 0.5 + margin,
                  centre[1] - 0.5 - margin,
                  centre[1] + 0.5 + margin,
                ),
              ),
            );
            // Raised rails can leave a footprint cell of the original car path empty.
            if (!TRACK_LOOKS[art].railRise && cells.every((mesh) => mesh.length === 0)) break;
            yield {
              key: `rides/coaster/${art}/track/${piece.name}${variant}/view-${view}/cell-${index}`,
              frames: cells.map((mesh, phase) =>
                mesh.length ? renderMesh(mesh, { continuedBy: shift(turned[phase]) }) : EMPTY_CELL,
              ),
              footprint: ONE_TILE,
            };
          }
        }
      }
    }
  }
  for (const { family, car, supportSegment, supportBase } of COASTER_MODELS) {
    for (let view = 0; view < 4; view++) {
      yield {
        key: `rides/coaster/${family}/support-column/view-${view}`,
        frames: [renderMesh(rotateMesh(supportSegment(1), view))],
        footprint: ONE_TILE,
      };
      for (let quarters = 1; quarters <= 3; quarters++)
        yield {
          key: `rides/coaster/${family}/support-cap${quarters}/view-${view}`,
          frames: [renderMesh(rotateMesh(supportSegment(quarters / 4), view))],
          footprint: ONE_TILE,
        };
      yield {
        key: `rides/coaster/${family}/support-base/view-${view}`,
        frames: [renderMesh(rotateMesh(supportBase(), view))],
        footprint: ONE_TILE,
      };
    }
    for (let pitchIndex = 0; pitchIndex < CAR_PITCH_NAMES.length; pitchIndex++)
      for (let bank = 0; bank < CAR_BANK_NAMES.length; bank++)
        for (let heading = 0; heading < CAR_HEADINGS; heading++)
          for (const trailing of family === 'quarry' ? [false, true] : [false]) {
            const pitch = pitchIndex - 3;
            yield {
              key: carSpriteKey(family, heading, pitch, bank, 0, 0, trailing),
              frames: [renderMesh(car(heading, pitch, bank, trailing))],
              footprint: ONE_TILE,
            };
          }
  }
}

/** Track cells, support pieces and cars of every coaster family. */
export function coasterSprites(): SpriteDef[] {
  return [...iterCoasterSprites()];
}

/** Riders use small shared banks of frames, independent of the family and passenger count. */
export function suspendedRiderSprites(): SpriteDef[] {
  return CAR_PITCH_NAMES.flatMap((_, pitchIndex) =>
    CAR_BANK_NAMES.flatMap((_, bank) =>
      (bank === 0 ? [false] : [false, true]).map((swinging) => {
        const pitch = pitchIndex - 3;
        return {
          key: suspendedRiderKey(0, pitch, bank, swinging).split('#')[0],
          frames: Array.from({ length: CAR_HEADINGS }, (_, heading) =>
            renderMesh(suspendedRiderMesh(heading, pitch, bank, swinging)),
          ),
          footprint: ONE_TILE,
        };
      }),
    ),
  );
}
