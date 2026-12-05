import { ensureMazeLayout, isMaze, refreshMaze, syncMazePerimeter } from '../../sim/rides/maze';
import type { SaveMigration } from './types';

export const EDITABLE_MAZE_SAVE_VERSION = 56;

/**
 * Migrates legacy fixed NxN rectangular Hedge Mazes into the per-tile editable `world.mazes`
 * layout format, preserving every existing perimeter and interior hedge wall and ratings.
 */
export const editableMazeMigration: SaveMigration = {
  version: EDITABLE_MAZE_SAVE_VERSION,
  after: 'stores',
  apply: (world) => {
    for (let slot = 0; slot < world.rides.count; slot++) {
      if (!isMaze(world, slot)) continue;
      ensureMazeLayout(world, slot);
      syncMazePerimeter(world, slot);
      refreshMaze(world, slot);
    }
  },
};
