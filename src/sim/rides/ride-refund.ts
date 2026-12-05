import type { World } from '../core/world';
import { PIECES_BY_ID } from '../track/catalog';
import { RIDE_CATALOG, RideType } from './ride-types';
import {
  defaultRideHeight,
  isVariableHeightRide,
  variableHeightRideCost,
} from './observation-tower';
import { MAZE_TILE_COST_CENTS } from './maze-store';
import { DEFAULT_MAZE_SIZE, isValidMazeSize } from './maze-size';

export function rideConstructionCost(world: World, rideId: number): number {
  if (!world.rides.isAlive(rideId)) return 0;
  const rideSlot = world.rides.idToSlot[rideId];
  const rideType = world.rides.cols.typeId[rideSlot] as RideType;
  let cost = isVariableHeightRide(rideType)
    ? variableHeightRideCost(
        rideType,
        RIDE_CATALOG[rideType].cost,
        world.rides.cols.towerHeight[rideSlot] || defaultRideHeight(rideType),
      )
    : (RIDE_CATALOG[rideType]?.cost ?? 0);
  if (rideType === RideType.Maze) {
    const layout = world.mazes.get(rideId);
    if (layout) {
      const rawSize = world.rides.cols.mazeSize[rideSlot]!;
      const initialSide = isValidMazeSize(rawSize) ? rawSize : DEFAULT_MAZE_SIZE;
      const initialTiles = initialSide * initialSide;
      const delta = layout.tiles.size - initialTiles;
      cost = Math.max(MAZE_TILE_COST_CENTS, cost + delta * MAZE_TILE_COST_CENTS);
    }
  }
  const tracks = world.track.pieces;
  for (let slot = 0; slot < tracks.count; slot++) {
    if (tracks.cols.rideId[slot] === rideId)
      cost += PIECES_BY_ID[tracks.cols.pieceType[slot]]?.cost ?? 0;
  }
  return cost;
}

export function demolitionRefund(world: World, rideId: number): number {
  if (!world.rides.isAlive(rideId)) return 0;
  const slot = world.rides.idToSlot[rideId];
  const cost = rideConstructionCost(world, rideId);
  return world.rides.cols.guestsServed[slot] === 0 ? cost : Math.floor((cost * 70) / 100);
}
