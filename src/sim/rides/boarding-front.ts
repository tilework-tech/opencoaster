import type { World } from '../core/world';
import { DIR_DX, DIR_DY } from '../pathfinding/directions';
import { queueLinkMask } from '../map/paths';
import { isBoardingGate, PATH_FRONT_KNOWN, PathFlag } from '../map/tile-map';
import { frontAwayFrom, rideBoardingTiles, setBoardingFront } from './ride-boarding';

/**
 * Gives a ride's placed entrance and exit the front edge that keeps the park connected. An
 * entrance fronts the edge its queue already leaves by; an exit fronts the edge facing away from
 * the ride when a path is there, otherwise the first edge with a footpath (never a queue, another
 * entrance or an exit). Where nothing is connected yet the edge faces away from the ride. `which`
 * limits the inference to the entrance or the exit; the other keeps its front.
 */
export function inferBoardingFronts(
  world: World,
  slot: number,
  which: { entrance: boolean; exit: boolean } = { entrance: true, exit: true },
): void {
  const ride = world.rides.cols;
  const map = world.map;
  const tiles = rideBoardingTiles(world, slot);
  if (
    which.entrance &&
    ride.entrancePlaced[slot] &&
    map.inBounds(ride.entranceX[slot], ride.entranceY[slot])
  ) {
    const tile = map.index(ride.entranceX[slot], ride.entranceY[slot]);
    const e = map.pathElement(tile, -1);
    const links = e >= 0 && map.elFlags[e] & PathFlag.Queue ? queueLinkMask(map, e) : 0;
    let front = -1;
    for (let d = 0; d < 4 && front < 0; d++) if (links & (1 << d)) front = d;
    if (front < 0) front = frontAwayFrom(tiles, ride.entranceX[slot], ride.entranceY[slot]);
    setBoardingFront(world, ride.entranceX[slot], ride.entranceY[slot], front);
  }
  if (which.exit && ride.exitPlaced[slot] && map.inBounds(ride.exitX[slot], ride.exitY[slot])) {
    const x = ride.exitX[slot];
    const y = ride.exitY[slot];
    const away = frontAwayFrom(tiles, x, y);
    const hasPath = (d: number): boolean => {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!map.inBounds(nx, ny) || tiles.some(([bx, by]) => bx === nx && by === ny)) return false;
      const e = map.pathElement(map.index(nx, ny), -1);
      return e >= 0 && !(map.elFlags[e] & PathFlag.Queue) && !isBoardingGate(map, e);
    };
    let front = away >= 0 && hasPath(away) ? away : -1;
    for (let d = 0; d < 4 && front < 0; d++) if (hasPath(d)) front = d;
    setBoardingFront(world, x, y, front < 0 ? away : front);
  }
}

/** Infers a front (see `inferBoardingFronts`) for whichever of the ride's entrance and exit has none. */
export function ensureBoardingFronts(world: World, slot: number): void {
  const ride = world.rides.cols;
  const map = world.map;
  const missing = (x: number, y: number): boolean => {
    if (!map.inBounds(x, y)) return false;
    const e = map.pathElement(map.index(x, y), -1);
    return e >= 0 && !(map.elData[e] & PATH_FRONT_KNOWN);
  };
  const entrance =
    ride.entrancePlaced[slot] !== 0 && missing(ride.entranceX[slot], ride.entranceY[slot]);
  const exit = ride.exitPlaced[slot] !== 0 && missing(ride.exitX[slot], ride.exitY[slot]);
  if (entrance || exit) inferBoardingFronts(world, slot, { entrance, exit });
}

/** Gives rides saved before entrances and exits had a front edge one, see `inferBoardingFronts`. */
export function migrateBoardingFronts(world: World): void {
  for (let slot = 0; slot < world.rides.count; slot++) inferBoardingFronts(world, slot);
}
