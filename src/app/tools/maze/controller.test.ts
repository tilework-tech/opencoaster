import { describe, expect, it } from 'vitest';
import { SceneryItem } from '../../../sim/map/scenery';
import type { MapData } from '../../../render/renderer';
import { mazeWallCommand } from './controller';

function mapWith(hedges: ReadonlyArray<readonly [number, number, number]>): MapData {
  const sceneryElements = new Int32Array(hedges.length * 5);
  hedges.forEach(([x, y, edge], i) =>
    sceneryElements.set([x, y, 0, edge, SceneryItem.MazeHedge], i * 5),
  );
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
    const fenced = mapWith([[5, 6, 0]]);
    fenced.sceneryElements![4] = SceneryItem.WoodenFence;
    expect(mazeWallCommand(fenced, 3, 5, 6, 0).on).toBe(true);
  });
});
