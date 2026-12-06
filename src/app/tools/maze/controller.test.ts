import { describe, expect, it } from 'vitest';
import { SceneryItem } from '../../../sim/map/scenery';
import { MazeWallStyle } from '../../../sim/rides/maze-store';
import { createSnapshot } from '../../../worker/snapshot';
import type { MapData } from '../../../render/renderer';
import {
  mazeHoverGhosts,
  mazeToolClickCommand,
  mazeToolDragStepCommand,
  mazeWallCommand,
} from './controller';

function mapWith(
  hedges: ReadonlyArray<readonly [number, number, number]>,
  item: number = SceneryItem.MazeHedge,
): MapData {
  const sceneryElements = new Int32Array(hedges.length * 5);
  hedges.forEach(([x, y, edge], i) => sceneryElements.set([x, y, 0, edge, item], i * 5));
  return {
    width: 16,
    height: 16,
    heights: new Uint8Array(256),
    surface: new Uint8Array(256),
    slope: new Uint8Array(256),
    sceneryElements,
    sceneryCount: hedges.length,
  };
}

describe('maze tool', () => {
  it('adds a hedge on a clear edge', () => {
    expect(mazeWallCommand(mapWith([]), 3, 5, 6, 0)).toEqual({
      type: 'setMazeWall',
      rideId: 3,
      x: 5,
      y: 6,
      edge: 0,
      on: true,
    });
  });

  it('removes a hedge whether it was stored on this tile or on its neighbour', () => {
    expect(mazeWallCommand(mapWith([[5, 6, 0]]), 3, 5, 6, 0).on).toBe(false);
    expect(mazeWallCommand(mapWith([[6, 6, 2]]), 3, 5, 6, 0).on).toBe(false);
  });

  it('ignores ordinary park fences on the edge', () => {
    const fenced = mapWith([[5, 6, 0]], SceneryItem.WoodenFence);
    expect(mazeWallCommand(fenced, 3, 5, 6, 0).on).toBe(true);
  });

  it('emits build, fill, bulldoze, drag-carve, and styled hover ghost previews', () => {
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, mapTiles: 256 });
    snapshot.buildable.fill(1);
    snapshot.mazeLayouts = [
      {
        rideId: 3,
        style: MazeWallStyle.Brick,
        tiles: [5, 6, 0b1110, 6, 6, 0b1011],
      },
    ];
    const map = mapWith([[5, 6, 0]], SceneryItem.MazeBrick);

    // Build mode: clicking adjacent empty tile builds a new tile; clicking interior wall carves it
    expect(mazeToolClickCommand(snapshot, map, 3, 'build', 7, 6, 0)).toEqual({
      type: 'mazeBuildTile',
      rideId: 3,
      x: 7,
      y: 6,
    });
    expect(mazeToolClickCommand(snapshot, map, 3, 'build', 5, 6, 0)).toEqual({
      type: 'setMazeWall',
      rideId: 3,
      x: 5,
      y: 6,
      edge: 0,
      on: false,
    });
    // Fill mode: sets interior wall on, and expands adjacent empty tile with solid walls
    expect(mazeToolClickCommand(snapshot, map, 3, 'fill', 5, 6, 0)).toEqual({
      type: 'setMazeWall',
      rideId: 3,
      x: 5,
      y: 6,
      edge: 0,
      on: true,
    });
    expect(mazeToolClickCommand(snapshot, map, 3, 'fill', 7, 6, 0)).toEqual({
      type: 'mazeBuildTile',
      rideId: 3,
      x: 7,
      y: 6,
      solid: true,
    });
    expect(mazeToolDragStepCommand(snapshot, map, 3, 'fill', 6, 6, 7, 6)).toEqual({
      type: 'mazeBuildTile',
      rideId: 3,
      x: 7,
      y: 6,
      carveFromX: 6,
      carveFromY: 6,
      solid: true,
    });
    const fillExpandGhosts = mazeHoverGhosts(snapshot, map, 3, 'fill', 7, 6, 0, 0);
    expect(fillExpandGhosts).toHaveLength(5);
    expect(fillExpandGhosts.every((g) => g.tone === 'ok')).toBe(true);
    // Bulldoze mode: removes occupied tile
    expect(mazeToolClickCommand(snapshot, map, 3, 'bulldoze', 6, 6, 0)).toEqual({
      type: 'mazeRemoveTile',
      rideId: 3,
      x: 6,
      y: 6,
    });
    // Drag step in build mode auto-carves from previous tile
    expect(mazeToolDragStepCommand(snapshot, map, 3, 'build', 6, 6, 7, 6)).toEqual({
      type: 'mazeBuildTile',
      rideId: 3,
      x: 7,
      y: 6,
      carveFromX: 6,
      carveFromY: 6,
    });
    // Hover ghost in build mode on adjacent empty tile renders floor + exposed Brick walls
    const ghosts = mazeHoverGhosts(snapshot, map, 3, 'build', 7, 6, 0, 0);
    expect(ghosts.length).toBeGreaterThanOrEqual(4);
    expect(ghosts.some((g) => g.sprite.includes('maze-brick') && g.tone === 'ok')).toBe(true);
    // Hover ghost in bulldoze mode highlights occupied tile in refused (red) tone
    const bulldozeGhosts = mazeHoverGhosts(snapshot, map, 3, 'bulldoze', 6, 6, 0, 0);
    expect(bulldozeGhosts).toHaveLength(1);
    expect(bulldozeGhosts[0]?.tone).toBe('refused');
  });
});
