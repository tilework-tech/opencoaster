import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { MAX_TRACK_RIDES } from '../track/track-store';
import type { VehicleTrack } from '../vehicles/vehicle-track';
import { RideState } from './ride-store';

const STATION_SYNC_EXCITEMENT = 40;

function stationsAreAdjacent(a: VehicleTrack, b: VehicleTrack): boolean {
  if (a.stationSegment < 0 || b.stationSegment < 0) return false;
  const aStart = a.stationSegment * 3;
  const aEnd = a.stationEndSegment * 3;
  const bStart = b.stationSegment * 3;
  const bEnd = b.stationEndSegment * 3;
  const ap = a.points;
  const bp = b.points;
  if (ap[aStart + 2] !== bp[bStart + 2]) return false;
  const along = ap[aStart] === ap[aEnd] ? 1 : 0;
  const across = 1 - along;
  if (
    bp[bStart + across] !== bp[bEnd + across] ||
    Math.abs(ap[aStart + across] - bp[bStart + across]) !== TILE_UNITS
  ) {
    return false;
  }
  // Platforms may face either way. Their length intervals must overlap across the shared edge.
  return (
    Math.max(
      Math.min(ap[aStart + along], ap[aEnd + along]),
      Math.min(bp[bStart + along], bp[bEnd + along]),
    ) <
    Math.min(
      Math.max(ap[aStart + along], ap[aEnd + along]),
      Math.max(bp[bStart + along], bp[bEnd + along]),
    )
  );
}

function participates(world: World, slot: number, dispatching: boolean): boolean {
  const ride = world.rides.cols;
  return (
    ride.syncAdjacentStations[slot] !== 0 &&
    ride.tested[slot] !== 0 &&
    (!dispatching || (ride.state[slot] === RideState.Open && ride.calledMechanic[slot] === 0))
  );
}

function firstNeighbor(world: World, slot: number, dispatching: boolean): number {
  const rides = world.rides;
  const tracks = world.vehicleTracks;
  const track = tracks?.get(rides.slotToId[slot]);
  if (!track || !tracks) return -1;
  let bestSlot = -1;
  let bestId = Infinity;
  for (let other = 0; other < rides.count; other++) {
    if (other === slot || !participates(world, other, dispatching)) continue;
    const id = rides.slotToId[other];
    if (id >= bestId) continue;
    const candidate = tracks.get(id);
    if (candidate && stationsAreAdjacent(track, candidate)) {
      bestSlot = other;
      bestId = id;
    }
  }
  return bestSlot;
}

/** Mutual choice by stable ride ID keeps departures in pairs even with three adjacent stations. */
export function synchronizedStationPartner(
  world: World,
  slot: number,
  dispatching: boolean,
): number {
  if (!participates(world, slot, dispatching)) return -1;
  const other = firstNeighbor(world, slot, dispatching);
  return other >= 0 && firstNeighbor(world, other, dispatching) === slot ? other : -1;
}

// Ratings are read repeatedly while guests choose rides. Resolve each pairing at most once per tick.
const ratingPartners = new WeakMap<World, { tick: number; partners: Int16Array }>();

export function invalidateStationSyncRatings(world: World): void {
  const cache = ratingPartners.get(world);
  if (cache) cache.tick = -1;
}

export function stationSyncExcitement(world: World, slot: number): number {
  if (world.rides.cols.syncAdjacentStations[slot] === 0) return 0;
  let cache = ratingPartners.get(world);
  if (!cache) {
    cache = { tick: -1, partners: new Int16Array(MAX_TRACK_RIDES) };
    ratingPartners.set(world, cache);
  }
  if (cache.tick !== world.tick) {
    cache.partners.fill(-2);
    cache.tick = world.tick;
  }
  const id = world.rides.slotToId[slot];
  const partners = cache.partners;
  if (partners[id] === -2) {
    const partner = synchronizedStationPartner(world, slot, false);
    partners[id] = partner;
    if (partner >= 0) partners[world.rides.slotToId[partner]] = slot;
  }
  return partners[id] >= 0 ? STATION_SYNC_EXCITEMENT : 0;
}
