import { RideType } from './ride-types/ids';
import { rectFootprint } from './ride-types/shared';
import type { RideTypeDef } from './ride-types/shared';

export const MIN_MAZE_SIZE = 3;
export const MAX_MAZE_SIZE = 16;
export const DEFAULT_MAZE_SIZE = 5;

/** Accepts 1 (single-tile starter for freeform building) as well as 3..16 starter squares. */
export function isValidMazeSize(size: unknown): size is number {
  return (
    typeof size === 'number' &&
    Number.isInteger(size) &&
    (size === 1 || (size >= MIN_MAZE_SIZE && size <= MAX_MAZE_SIZE))
  );
}

const singleTileFootprint: RideTypeDef['footprint'] = [[0, 0]];

const mazeFootprints = Array.from({ length: MAX_MAZE_SIZE - MIN_MAZE_SIZE + 1 }, (_, index) => {
  const size = index + MIN_MAZE_SIZE;
  return rectFootprint(size, size);
});

/** Unrotated footprint offsets. Zero is the default size in older parks and snapshots. */
export function rideFootprintOffsets(def: RideTypeDef, mazeSize = 0): RideTypeDef['footprint'] {
  if (def.id !== RideType.Maze) return def.footprint;
  if (mazeSize === 1) return singleTileFootprint;
  return isValidMazeSize(mazeSize) ? mazeFootprints[mazeSize - MIN_MAZE_SIZE]! : def.footprint;
}
