import { SceneryItem } from '../map/scenery/definitions';

/** Selectable classic wall styles for an editable Hedge Maze. */
export const enum MazeWallStyle {
  Hedges = 0,
  Brick = 1,
  Ice = 2,
  Wood = 3,
}

export interface MazeWallStyleDef {
  readonly id: MazeWallStyle;
  readonly name: string;
  readonly shortLabel: string;
  readonly item: SceneryItem;
  readonly sprite: string;
  readonly swatch: string;
}

export const MAZE_WALL_STYLES: readonly MazeWallStyleDef[] = [
  {
    id: MazeWallStyle.Hedges,
    name: 'Green Hedges',
    shortLabel: 'Hedges',
    item: SceneryItem.MazeHedge,
    sprite: 'maze-hedge',
    swatch: '#3a7a34',
  },
  {
    id: MazeWallStyle.Brick,
    name: 'Brick Walls',
    shortLabel: 'Brick',
    item: SceneryItem.MazeBrick,
    sprite: 'maze-brick',
    swatch: '#a64836',
  },
  {
    id: MazeWallStyle.Ice,
    name: 'Ice Blocks',
    shortLabel: 'Ice',
    item: SceneryItem.MazeIce,
    sprite: 'maze-ice',
    swatch: '#78cbe2',
  },
  {
    id: MazeWallStyle.Wood,
    name: 'Wooden Fences',
    shortLabel: 'Wood',
    item: SceneryItem.MazeWood,
    sprite: 'maze-wood',
    swatch: '#8b5e34',
  },
];

export const DEFAULT_MAZE_WALL_STYLE = MazeWallStyle.Hedges;

/** Cost in cents to add one custom tile to a maze. */
export const MAZE_TILE_COST_CENTS = 3_000;

/** Soft upper bound on tiles in a single custom maze (practically bounded only by owned land and TileMap.elementCapacity). */
export const MAX_MAZE_TILES = 16_384;

export function isValidMazeWallStyle(value: unknown): value is MazeWallStyle {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3;
}

export function mazeStyleDef(style: number): MazeWallStyleDef {
  return MAZE_WALL_STYLES[style] ?? MAZE_WALL_STYLES[0]!;
}

export function mazeSceneryItemForStyle(style: number): SceneryItem {
  return mazeStyleDef(style).item;
}

export function isMazeWallScenery(item: number): boolean {
  return (
    item === SceneryItem.MazeHedge ||
    item === SceneryItem.MazeBrick ||
    item === SceneryItem.MazeIce ||
    item === SceneryItem.MazeWood
  );
}

/**
 * Per-ride editable maze state stored in `World.mazes`, keyed by stable `rideId`.
 * Each occupied tile is keyed by `tileIndex = y * mapWidth + x`, with a 4-bit edge wall mask:
 * bit 0 = +x (east), bit 1 = +y (south), bit 2 = -x (west), bit 3 = -y (north).
 * A set bit means a wall stands on that edge; a clear bit means an open passage.
 */
export interface MazeLayout {
  style: MazeWallStyle;
  tiles: Map<number, number>;
}

/** Saved representation of a single maze inside the save header. */
export interface MazeSaveEntry {
  rideId: number;
  style: number;
  /** Flat pairs `[tileIndex, wallMask, ...]` sorted by ascending `tileIndex`. */
  tiles: number[];
}

export function serializeMazes(mazes: ReadonlyMap<number, MazeLayout>): MazeSaveEntry[] {
  const entries: MazeSaveEntry[] = [];
  for (const [rideId, layout] of Array.from(mazes.entries()).sort(([a], [b]) => a - b)) {
    const flat: number[] = [];
    for (const [tile, mask] of Array.from(layout.tiles.entries()).sort(([a], [b]) => a - b)) {
      flat.push(tile, mask & 0xf);
    }
    entries.push({ rideId, style: layout.style, tiles: flat });
  }
  return entries;
}

export function restoreMazes(
  entries: readonly MazeSaveEntry[],
  target: Map<number, MazeLayout>,
): void {
  target.clear();
  for (const entry of entries) {
    const tiles = new Map<number, number>();
    for (let i = 0; i + 1 < entry.tiles.length; i += 2) {
      tiles.set(entry.tiles[i]!, entry.tiles[i + 1]! & 0xf);
    }
    target.set(entry.rideId, {
      style: isValidMazeWallStyle(entry.style) ? entry.style : DEFAULT_MAZE_WALL_STYLE,
      tiles,
    });
  }
}
