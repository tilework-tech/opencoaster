import { describe, expect, it } from 'vitest';
import { ElementType } from '../map/tile-map';
import { flatWorld, layPath } from '../integration/fixtures';
import { createViewingIndex } from './viewing';

describe('exhibit viewing tiles', () => {
  it('follows paths and transparent edges, including a wall stored on the exhibit side', () => {
    const world = flatWorld(12);
    const { map } = world;
    const first = map.index(4, 3);
    const second = map.index(5, 3);
    const inside = map.index(4, 4);
    const otherInside = map.index(5, 4);
    let wallVersion = 0;
    let transparent = false;
    const index = createViewingIndex(
      map,
      (tile) => (tile === inside || tile === otherInside ? 7 : 0),
      (element) => map.elData[element] === 1 && transparent,
      () => wallVersion,
    );
    map.addElement(inside, ElementType.Wall, 4, 7, 3, 1);
    map.addElement(second, ElementType.Wall, 4, 7, 1, 1);
    layPath(world, [[4, 3]]);
    expect(index.viewingTiles(7)).toEqual([]);

    transparent = true;
    wallVersion++;
    expect(index.viewingTiles(7)).toEqual([first]);
    layPath(world, [[5, 3]]);
    expect(index.viewingTiles(7)).toEqual([first, second]);

    map.removeElement(first, map.pathElement(first, -1));
    expect(index.viewingTiles(7)).toEqual([second]);
  });

  it('ignores queue paths and walls on a different level', () => {
    const world = flatWorld(12);
    const { map } = world;
    const first = map.index(4, 3);
    const second = map.index(5, 3);
    const index = createViewingIndex(
      map,
      (tile) => (tile === first + map.width || tile === second + map.width ? 2 : 0),
      () => true,
    );
    layPath(world, [[4, 3]], true);
    layPath(world, [[5, 3]]);
    map.addElement(first, ElementType.Wall, 4, 7, 1, 1);
    map.addElement(second, ElementType.Wall, 9, 12, 1, 1);
    expect(index.viewingTiles(2)).toEqual([]);
  });
});
