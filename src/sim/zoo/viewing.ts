import { ElementType, isBoardingGate, PathFlag } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { isWatertightBarrierData } from './barriers';

export const VIEW_RANGE = 5;
const NO_TILES: readonly number[] = Object.freeze([]);

/**
 * Z1 supplies exhibit membership, the barrier catalog lookup and its wall revision.
 * A new topology can either replace this index or call invalidate().
 */
export function createViewingIndex(
  map: TileMap,
  exhibitOf: (tile: number) => number,
  canSeeThrough: (wall: number) => boolean,
  wallVersion = () => map.pathVersion,
  canViewOverCliff?: (
    outsideTile: number,
    insideTile: number,
    dir: number,
    level: number,
  ) => boolean,
  overheadClearanceLevels = 2,
) {
  const byExhibit = new Map<number, number[]>();
  let lastPathVersion = -1;
  let lastWallVersion = -1;

  function transparentWall(tile: number, dir: number, level: number): boolean {
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] !== ElementType.Wall || (map.elFlags[e] & 3) !== dir) continue;
      if (!canSeeThrough(e)) continue;
      // Underwater aquarium viewing galleries may sit up to 1 level below the tank floor slab.
      const minLevel = isWatertightBarrierData(map.elData[e]!)
        ? map.elBase[e]! - 1
        : map.elBase[e]!;
      if (minLevel <= level && map.elClear[e]! > level) return true;
    }
    return false;
  }

  function addTile(id: number, tile: number): void {
    const tiles = byExhibit.get(id);
    if (!tiles) byExhibit.set(id, [tile]);
    else if (tiles[tiles.length - 1] !== tile) tiles.push(tile);
  }

  function rebuild() {
    byExhibit.clear();
    for (let tile = 0; tile < map.width * map.height; tile++) {
      const path = viewingPath(map, tile);
      if (path < 0) continue;
      const ownExhibit = exhibitOf(tile);
      if (ownExhibit !== 0) {
        // Elevated viewing skybridges and ground-level Walk-Through Exhibit paths both allow viewing.
        const groundTop = map.heights[tile]! + (map.slope[tile]! !== 0 ? 1 : 0);
        if (
          map.elBase[path]! >= groundTop + overheadClearanceLevels ||
          map.elBase[path]! <= groundTop
        )
          addTile(ownExhibit, tile);
        continue;
      }
      for (let dir = 0; dir < 4; dir++) {
        const inside = map.neighbor(tile, dir);
        if (inside < 0) continue;
        const id = exhibitOf(inside);
        if (id === 0) continue;
        const level = map.pathEdgeHeight(path, dir);
        if (level < 0) continue;
        if (
          !transparentWall(tile, dir, level) &&
          !transparentWall(inside, dir ^ 2, level) &&
          !canViewOverCliff?.(tile, inside, dir, level)
        )
          continue;
        addTile(id, tile);
      }
    }
  }

  return {
    viewingTiles(id: number): readonly number[] {
      const wall = wallVersion();
      if (lastPathVersion !== map.pathVersion || lastWallVersion !== wall) {
        rebuild();
        lastPathVersion = map.pathVersion;
        lastWallVersion = wall;
      }
      return byExhibit.get(id) ?? NO_TILES;
    },
    invalidate(): void {
      lastPathVersion = -1;
    },
  };
}

/** Viewing tiles refer to ordinary paths on the lowest walk layer. */
export function viewingPath(map: TileMap, tile: number): number {
  const path = map.pathElement(tile, -1);
  return path >= 0 && (map.elFlags[path] & PathFlag.Queue) === 0 && !isBoardingGate(map, path)
    ? path
    : -1;
}
