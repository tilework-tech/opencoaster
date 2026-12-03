import { SceneryItem } from '../../../sim/map/scenery';
import type { RideCommand } from '../../../sim/rides/ride-commands';
import type { MapData } from '../../../render/renderer';

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

function hedgeStored(map: MapData, x: number, y: number, edge: number): boolean {
  const elements = map.sceneryElements;
  for (let i = 0; elements && i < (map.sceneryCount ?? 0); i++) {
    const o = i * 5;
    if (
      elements[o] === x &&
      elements[o + 1] === y &&
      (elements[o + 3] & 3) === edge &&
      elements[o + 4] === SceneryItem.MazeHedge
    )
      return true;
  }
  return false;
}

/** Whether the map shows a maze hedge on edge `edge` of tile (x, y), stored on either side. */
export function mapHasMazeHedge(map: MapData, x: number, y: number, edge: number): boolean {
  return (
    hedgeStored(map, x, y, edge) || hedgeStored(map, x + DX[edge], y + DY[edge], (edge + 2) & 3)
  );
}

/**
 * The Maze tool's command for a tap on edge `edge` of tile (x, y): remove the hedge there, or
 * plant one where the edge is clear. The simulation decides whether the edge may change.
 */
export function mazeWallCommand(
  map: MapData,
  rideId: number,
  x: number,
  y: number,
  edge: number,
): Extract<RideCommand, { type: 'setMazeWall' }> {
  return { type: 'setMazeWall', rideId, x, y, edge, on: !mapHasMazeHedge(map, x, y, edge) };
}
