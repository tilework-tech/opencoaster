import type { Direction } from './track-types';

/** True for corner-to-corner headings, stored above the four original directions. */
export function isDiagonal(dir: number): boolean {
  return (dir & 4) !== 0;
}

/** Convert the track's save-compatible direction to an eighth turn clockwise from +x. */
export function trackPointHeading(dir: number): number {
  return ((dir & 3) << 1) | (dir >>> 2);
}

/** Rotate a track direction by eighth turns, preserving the cardinal direction codes. */
export function turnHeading(dir: number, eighthTurns: number): Direction {
  const octant = (trackPointHeading(dir) + eighthTurns) & 7;
  return ((octant >>> 1) | ((octant & 1) << 2)) as Direction;
}

export function acceptsHeading(piece: { diagonalEntry: boolean }, dir: number): boolean {
  return Number.isInteger(dir) && dir >= 0 && dir < 8 && piece.diagonalEntry === isDiagonal(dir);
}
