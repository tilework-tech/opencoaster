import { TILE_UNITS, TRACK_Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { PIECES_BY_ID } from '../track/catalog';
import { MAX_TRACK_RIDES } from '../track/track-store';
import type { VehicleTrack } from '../vehicles/vehicle-track';
import { RideState } from './ride-store';
import { RIDE_CATALOG } from './ride-types';
import type { RideType } from './ride-types';

const STATION_SYNC_EXCITEMENT = 40;

/**
 * Maximum ticks a loaded train holds in station waiting for synced partner(s) before departing
 * via timeout fallback so an empty or stalled partner never permanently deadlocks the ride.
 * 1,200 ticks = 30 in-game seconds at 40 Hz.
 */
export const SYNC_MAX_WAIT_TICKS = 1_200;

export interface RideSyncStatus {
  /** Active synced partner ride IDs (open or testing, both opted in). */
  syncedWith: number[];
  /** All adjacent coaster ride IDs within 1 tile laterally (even if not opted in or closed). */
  adjacentIds: number[];
  /** True while a train in this ride's station is holding for its synced partner(s). */
  holding: boolean;
}

interface StationBounds {
  z: number;
  along: 0 | 1;
  acrossCoord: number;
  minAlong: number;
  maxAlong: number;
}

function boundsFromVehicleTrack(track: VehicleTrack): StationBounds | null {
  if (track.stationSegment < 0) return null;
  const start = track.stationSegment * 3;
  const end = track.stationEndSegment * 3;
  const p = track.points;
  const along: 0 | 1 = p[start] === p[end] ? 1 : 0;
  const across = 1 - along;
  return {
    z: p[start + 2]!,
    along,
    acrossCoord: p[start + across]!,
    minAlong: Math.min(p[start + along]!, p[end + along]!),
    maxAlong: Math.max(p[start + along]!, p[end + along]!),
  };
}

function boundsFromTrackPieces(world: World, rideId: number): StationBounds | null {
  if (rideId < 0 || rideId >= MAX_TRACK_RIDES) return null;
  const pieces = world.track.pieces;
  const cols = pieces.cols;
  let found = false;
  let z = 0;
  let along: 0 | 1 = 0;
  let acrossCoord = 0;
  let minAlong = Infinity;
  let maxAlong = -Infinity;
  for (let s = 0; s < pieces.count; s++) {
    if (cols.rideId[s] !== rideId) continue;
    const def = PIECES_BY_ID[cols.pieceType[s]];
    if (!def || def.shape !== 'station') continue;
    const dir = cols.dir[s] & 3;
    const pieceAlong: 0 | 1 = dir === 0 || dir === 2 ? 0 : 1;
    const pz = cols.z[s] * TRACK_Z_STEP;
    const px = cols.x[s] * TILE_UNITS + TILE_UNITS / 2;
    const py = cols.y[s] * TILE_UNITS + TILE_UNITS / 2;
    if (!found) {
      found = true;
      z = pz;
      along = pieceAlong;
      acrossCoord = along === 0 ? py : px;
    } else if (pz !== z || pieceAlong !== along) {
      continue;
    }
    const coord = along === 0 ? px : py;
    minAlong = Math.min(minAlong, coord - TILE_UNITS / 2);
    maxAlong = Math.max(maxAlong, coord + TILE_UNITS / 2);
  }
  if (!found || minAlong >= maxAlong) return null;
  return { z, along, acrossCoord, minAlong, maxAlong };
}

function stationBounds(world: World, rideId: number): StationBounds | null {
  const track = world.vehicleTracks?.get(rideId);
  if (track) return boundsFromVehicleTrack(track);
  return boundsFromTrackPieces(world, rideId);
}

function boundsAreAdjacent(a: StationBounds, b: StationBounds): boolean {
  if (a.z !== b.z || a.along !== b.along) return false;
  if (Math.abs(a.acrossCoord - b.acrossCoord) !== TILE_UNITS) return false;
  // Platforms may face either way (same-direction racing or opposite-direction dueling).
  // Their length intervals must overlap across the shared edge.
  return Math.max(a.minAlong, b.minAlong) < Math.min(a.maxAlong, b.maxAlong);
}

function stationsAreAdjacent(a: VehicleTrack, b: VehicleTrack): boolean {
  const ba = boundsFromVehicleTrack(a);
  const bb = boundsFromVehicleTrack(b);
  return ba !== null && bb !== null && boundsAreAdjacent(ba, bb);
}

function isCoasterSlot(world: World, slot: number): boolean {
  const def = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
  return def?.category === 'coaster' && def.usesTrack === true;
}

function participates(world: World, slot: number, dispatching: boolean): boolean {
  const ride = world.rides.cols;
  return (
    ride.syncAdjacentStations[slot] !== 0 &&
    ride.tested[slot] !== 0 &&
    (!dispatching || (ride.state[slot] === RideState.Open && ride.calledMechanic[slot] === 0))
  );
}

/** All other coaster slots whose station sits 1 tile laterally adjacent on the same level. */
export function adjacentStationSlots(world: World, slot: number): number[] {
  const rides = world.rides;
  if (slot < 0 || slot >= rides.count || !isCoasterSlot(world, slot)) return [];
  const bounds = stationBounds(world, rides.slotToId[slot]!);
  if (!bounds) return [];
  const out: number[] = [];
  for (let other = 0; other < rides.count; other++) {
    if (other === slot || !isCoasterSlot(world, other)) continue;
    const otherBounds = stationBounds(world, rides.slotToId[other]!);
    if (otherBounds && boundsAreAdjacent(bounds, otherBounds)) out.push(other);
  }
  return out;
}

/**
 * Connected component of 2+ adjacent opted-in coasters (sorted by stable ride ID).
 * Supports pairs as well as 3+ side-by-side racing/dueling coasters.
 */
export function synchronizedStationGroup(
  world: World,
  slot: number,
  dispatching: boolean,
): number[] {
  if (!participates(world, slot, dispatching)) return [];
  const rides = world.rides;
  const tracks = world.vehicleTracks;
  if (!tracks) return [];
  const rootTrack = tracks.get(rides.slotToId[slot]!);
  if (!rootTrack) return [];

  const visited = new Set<number>([slot]);
  const queue: number[] = [slot];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curTrack = tracks.get(rides.slotToId[cur]!);
    if (!curTrack) continue;
    for (let other = 0; other < rides.count; other++) {
      if (visited.has(other) || !participates(world, other, dispatching)) continue;
      const candidate = tracks.get(rides.slotToId[other]!);
      if (candidate && stationsAreAdjacent(curTrack, candidate)) {
        visited.add(other);
        queue.push(other);
      }
    }
  }
  if (visited.size < 2) return [];
  return Array.from(visited).sort((a, b) => rides.slotToId[a]! - rides.slotToId[b]!);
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

/** Mutual choice by stable ride ID (kept for callers expecting a single primary partner). */
export function synchronizedStationPartner(
  world: World,
  slot: number,
  dispatching: boolean,
): number {
  if (!participates(world, slot, dispatching)) return -1;
  const other = firstNeighbor(world, slot, dispatching);
  return other >= 0 && firstNeighbor(world, other, dispatching) === slot ? other : -1;
}

/** Live station-sync status for UI display in the Ride Inspector (detects open/testing partners). */
export function describeRideSync(world: World, slot: number): RideSyncStatus | null {
  const rides = world.rides;
  if (slot < 0 || slot >= rides.count || !isCoasterSlot(world, slot)) return null;
  const rideId = rides.slotToId[slot]!;
  const adjacent = adjacentStationSlots(world, slot);
  const enabled = rides.cols.syncAdjacentStations[slot] !== 0;
  if (!enabled && adjacent.length === 0) return null;

  const adjacentIds = adjacent.map((s) => rides.slotToId[s]!).sort((a, b) => a - b);

  const syncedWith: number[] = [];
  if (enabled) {
    // Walk connected adjacent opted-in coasters that are Open or Testing (or tested).
    const visited = new Set<number>([slot]);
    const queue: number[] = [slot];
    const isPartnerActive = (s: number): boolean => {
      const st = rides.cols.state[s];
      return (
        rides.cols.syncAdjacentStations[s] !== 0 &&
        (st === RideState.Open || st === RideState.Testing)
      );
    };
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const other of adjacentStationSlots(world, cur)) {
        if (visited.has(other) || !isPartnerActive(other)) continue;
        visited.add(other);
        queue.push(other);
        syncedWith.push(rides.slotToId[other]!);
      }
    }
    syncedWith.sort((a, b) => a - b);
  }

  return {
    syncedWith,
    adjacentIds,
    holding: world.syncHoldingRides.has(rideId),
  };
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
    const group = synchronizedStationGroup(world, slot, false);
    if (group.length >= 2) {
      for (const member of group) partners[world.rides.slotToId[member]] = 1;
    } else {
      partners[id] = -1;
    }
  }
  return partners[id] >= 0 ? STATION_SYNC_EXCITEMENT : 0;
}
