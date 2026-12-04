import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { DIR_DX, DIR_DY } from '../map/tile-map';
import { resolveGraph } from '../pathfinding/graph';
import { isReachable } from '../pathfinding/navigate';
import type { PatrolMask } from '../pathfinding/navigate';
import { markMechanicHeading, rideServiceX, rideServiceY } from '../rides/ride-maintenance';
import { RideResult } from '../rides/ride-results';
import { RideState } from '../rides/ride-store';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import { staffPatrolTileEnabled, StaffKind, StaffOrder } from './staff-store';

export function mechanicServiceTile(
  world: World,
  from: number,
  rideX: number,
  rideY: number,
  patrol: PatrolMask | null,
  fromNode?: number,
): number {
  const map = world.map;
  const checkRoute = map.isWalkable(from);
  for (let dir = 0; dir < 4; dir++) {
    const x = rideX + DIR_DX[dir];
    const y = rideY + DIR_DY[dir];
    if (!map.inBounds(x, y)) continue;
    const tile = map.index(x, y);
    if (!map.isWalkable(tile)) continue;
    if (fromNode !== undefined && !checkRoute && resolveGraph(map).edgeMask(tile) === 0) continue;
    if (patrol && !(patrol instanceof Uint8Array ? patrol[tile] : patrol.contains(tile))) continue;
    const start = fromNode ?? from;
    if (!checkRoute || start === tile || isReachable(world, start, tile, patrol)) return tile;
  }
  return -1;
}

export function calledRideForMechanic(world: World, staffId: number): number {
  const rides = world.rides;
  const ride = rides.cols.calledMechanic.indexOf(staffId + 1);
  return ride < rides.count ? ride : -1;
}

export function mechanicCanService(world: World, staff: number, ride: number): boolean {
  const order =
    world.rides.cols.state[ride] === RideState.Broken
      ? StaffOrder.RepairRides
      : StaffOrder.InspectRides;
  return (world.staff.cols.orderFlags[staff] & (1 << order)) !== 0;
}

function hasCurrentJob(world: World, staffSlot: number, requested: number): boolean {
  const rides = world.rides;
  const ride = rides.cols;
  const staff = world.staff.cols;
  for (let slot = 0; slot < rides.count; slot++) {
    if (slot === requested) continue;
    const heading = ride.mechanicHeadingTick[slot];
    if (heading === 0 || world.tick + 1 - heading > 32) continue;
    if (ride.state[slot] !== RideState.Broken && ride.serviceTicks[slot] === 0) continue;
    const distance =
      Math.abs(staff.targetX[staffSlot] - rideServiceX(world, slot)) +
      Math.abs(staff.targetY[staffSlot] - rideServiceY(world, slot));
    if (distance === 1 && mechanicCanService(world, staffSlot, slot)) return true;
  }
  return false;
}

/** Reserve the closest eligible mechanic with a route to the ride's service point. */
export function callRideMechanic(world: World, rideId: number): RideResult {
  const rides = world.rides;
  const slot = rides.idToSlot[rideId] ?? -1;
  if (slot < 0) return RideResult.NoSuchRide;
  const ride = rides.cols;
  if (ride.calledMechanic[slot] !== 0) return RideResult.Ok;
  if (ride.state[slot] === RideState.Testing) return RideResult.Busy;
  if (RIDE_CATALOG[ride.typeId[slot] as RideType].breakdowns.length === 0)
    return RideResult.Blocked;

  const map = world.map;
  const staff = world.staff.cols;
  const rideX = rideServiceX(world, slot);
  const rideY = rideServiceY(world, slot);
  let bestId = -1;
  let bestDistance = Infinity;
  for (let candidate = 0; candidate < world.staff.count; candidate++) {
    if (staff.kind[candidate] !== StaffKind.Mechanic || !mechanicCanService(world, candidate, slot))
      continue;
    const id = world.staff.slotToId[candidate];
    const x = Math.floor(staff.x[candidate] / TILE_UNITS);
    const y = Math.floor(staff.y[candidate] / TILE_UNITS);
    const distance = Math.abs(x - rideX) + Math.abs(y - rideY);
    if (distance > bestDistance || (distance === bestDistance && id >= bestId)) continue;
    if (calledRideForMechanic(world, id) >= 0 || hasCurrentJob(world, candidate, slot)) continue;
    const from = map.index(x, y);
    const patrol =
      staff.patrolArea[candidate] > 0
        ? {
            contains: (tile: number) =>
              staffPatrolTileEnabled(world, id, tile % map.width, Math.floor(tile / map.width)),
          }
        : null;
    if (patrol && !patrol.contains(from)) continue;
    if (
      mechanicServiceTile(
        world,
        from,
        rideX,
        rideY,
        patrol,
        map.walkNode(from, staff.z[candidate]),
      ) < 0
    )
      continue;
    bestId = id;
    bestDistance = distance;
  }
  if (bestId < 0) return RideResult.NoMechanicAvailable;
  ride.calledMechanic[slot] = bestId + 1;
  markMechanicHeading(world, slot);
  return RideResult.Ok;
}
