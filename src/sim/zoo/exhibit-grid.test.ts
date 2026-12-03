import { describe, expect, it } from 'vitest';
import { flatWorld } from '../integration/fixtures';
import { ExhibitGrid } from './exhibit-grid';
import { EMPTY_EXHIBIT_INDEX } from './exhibits';

describe('exhibit pathfinding', () => {
  it('finds a detour round a blocked edge and does not leave the exhibit', () => {
    const { map } = flatWorld(8);
    const tiles = new Set([9, 10, 11, 17, 18, 19]);
    const index = {
      ...EMPTY_EXHIBIT_INDEX,
      exhibitOf: (tile: number) => (tiles.has(tile) ? 1 : 0),
      edgeOpen: (tile: number, direction: number) => !(tile === 9 && direction === 0),
    };
    const grid = new ExhibitGrid(map);
    grid.configure(index, 1, false);
    expect(grid.nextStep(9, 11)).toBe(17);
    expect(grid.nextStep(9, 12)).toBe(-1);
  });

  it('requires swimming to traverse submerged land and stops at the visit budget', () => {
    const { map } = flatWorld(8);
    map.waterLevel[10] = 8;
    const tiles = new Set([9, 10, 11]);
    const index = {
      ...EMPTY_EXHIBIT_INDEX,
      exhibitOf: (tile: number) => (tiles.has(tile) ? 1 : 0),
    };
    const grid = new ExhibitGrid(map, 2);
    grid.configure(index, 1, false);
    expect(grid.nextStep(9, 10)).toBe(-1);
    grid.configure(index, 1, true);
    expect(grid.nextStep(9, 10)).toBe(10);
    expect(grid.nextStep(9, 11)).toBe(-1);
  });
});
