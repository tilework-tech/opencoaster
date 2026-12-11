import { TILE_UNITS } from '../core/constants';
import { cashAtTile } from '../core/visual-events';
import type { World } from '../core/world';
import { earn } from '../economy/api';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { LedgerCategory } from '../economy/ledger';
import { GuestState, GuestThought, recordThought } from '../guests/guest-store';
import { SceneryItem } from '../map/scenery/definitions';
import { ElementType, PATH_DONATION_BOX, PathFlag } from '../map/tile-map';
import { isReachable } from '../pathfinding';
import { StaffKind } from '../staff/staff-store';
import { integer, isRecord } from './action';

export type TalkIntervalMonths = 0 | 2 | 3;

export const enum TalkPhase {
  Idle = 0,
  Gathering = 1,
  Active = 2,
}

export const TALK_GATHERING_TICKS = 96;
export const TALK_ACTIVE_TICKS = 224;
export const TALK_CROWD_RADIUS = 3;
export const TALK_GUEST_SEEK_RADIUS = 16;

export interface KeeperTalkPodiumState {
  tile: number;
  intervalMonths: TalkIntervalMonths;
  phase: TalkPhase;
  phaseTicks: number;
  keeperId: number;
  nextTalkTick: number;
  talksCompleted: number;
  totalAttendance: number;
  totalDonations: number;
  currentAttendance: number;
}

export type KeeperTalkSaveEntry = readonly [
  tile: number,
  intervalMonths: number,
  phase: number,
  phaseTicks: number,
  keeperId: number,
  nextTalkTick: number,
  talksCompleted: number,
  totalAttendance: number,
  totalDonations: number,
  currentAttendance: number,
];

export class KeeperTalkState {
  readonly podiums = new Map<number, KeeperTalkPodiumState>();
  private lastMapRevision = -1;

  needsScan(mapRevision: number): boolean {
    if (this.lastMapRevision === mapRevision) return false;
    this.lastMapRevision = mapRevision;
    return true;
  }

  resetScan(): void {
    this.lastMapRevision = -1;
  }
}

export function isTalkInterval(value: unknown): value is TalkIntervalMonths {
  return value === 0 || value === 2 || value === 3;
}

export function hasPodiumAtTile(world: World, tile: number): boolean {
  const { map } = world;
  if (tile < 0 || tile >= map.heights.length) return false;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elData[e] === SceneryItem.KeeperTalkPodium
    )
      return true;
  }
  return false;
}

/** Nearest closed exhibit to a Keeper Talk Podium, preferring shared edge over corner and lowest ID. */
export function podiumExhibit(world: World, tile: number): number {
  const { map, exhibits } = world;
  if (tile < 0 || tile >= map.heights.length) return 0;
  const own = exhibits.exhibitOf(tile);
  if (own > 0) return own;
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  let best = 0;
  let distance = 3;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (!map.inBounds(x + dx, y + dy)) continue;
      const id = exhibits.exhibitOf(map.index(x + dx, y + dy));
      const gap = Math.abs(dx) + Math.abs(dy);
      if (id > 0 && (gap < distance || (gap === distance && id < best))) {
        best = id;
        distance = gap;
      }
    }
  }
  return best;
}

/** Dry tile inside `exhibitId` closest to the podium so animals gather for the feeding show. */
export function podiumFeedingTile(world: World, podiumTile: number, exhibitId: number): number {
  const { map, exhibits } = world;
  const px = podiumTile % map.width;
  const py = Math.floor(podiumTile / map.width);
  let best = -1;
  let bestDist = Infinity;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const nx = px + dx;
      const ny = py + dy;
      if (!map.inBounds(nx, ny)) continue;
      const tile = map.index(nx, ny);
      if (exhibits.exhibitOf(tile) !== exhibitId) continue;
      if (map.waterLevel[tile]! > map.heights[tile]!) continue;
      const d = Math.abs(dx) + Math.abs(dy);
      if (d < bestDist || (d === bestDist && tile < best)) {
        bestDist = d;
        best = tile;
      }
    }
  }
  return best;
}

/** Nearest walkable non-queue path tile at or adjacent to a podium where a Zookeeper can host. */
export function podiumWalkTile(world: World, podiumTile: number): number {
  const { map } = world;
  if (map.isWalkable(podiumTile) && !map.isQueue(podiumTile)) return podiumTile;
  for (let dir = 0; dir < 4; dir++) {
    const n = map.neighbor(podiumTile, dir);
    if (n >= 0 && map.isWalkable(n) && !map.isQueue(n)) return n;
  }
  return -1;
}

/** Returns the active or gathering talk podium linked to `exhibitId`, if any. */
export function activeTalkForExhibit(
  world: World,
  exhibitId: number,
): KeeperTalkPodiumState | undefined {
  if (exhibitId <= 0 || world.keeperTalks.podiums.size === 0) return undefined;
  let found: KeeperTalkPodiumState | undefined;
  for (const podium of world.keeperTalks.podiums.values()) {
    if (podium.phase === TalkPhase.Idle) continue;
    if (podiumExhibit(world, podium.tile) !== exhibitId) continue;
    if (!found || podium.tile < found.tile) found = podium;
  }
  return found;
}

function exhibitHasResidents(world: World, exhibitId: number): boolean {
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] === exhibitId) return true;
  }
  return false;
}

/** Ensures every placed KeeperTalkPodium scenery element has a state entry and removes deleted ones. */
export function syncKeeperTalkPodiums(world: World, force = false): void {
  if (!force && !world.keeperTalks.needsScan(world.map.revision)) return;
  const { map } = world;
  const present = new Set<number>();
  for (let tile = 0; tile < map.heights.length; tile++) {
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (
        map.elType[e] === ElementType.SmallScenery &&
        map.elData[e] === SceneryItem.KeeperTalkPodium
      ) {
        present.add(tile);
        if (!world.keeperTalks.podiums.has(tile)) {
          world.keeperTalks.podiums.set(tile, {
            tile,
            intervalMonths: 2,
            phase: TalkPhase.Idle,
            phaseTicks: 0,
            keeperId: -1,
            nextTalkTick: world.tick + 2 * TICKS_PER_MONTH,
            talksCompleted: 0,
            totalAttendance: 0,
            totalDonations: 0,
            currentAttendance: 0,
          });
        }
        break;
      }
    }
  }
  for (const tile of [...world.keeperTalks.podiums.keys()]) {
    if (!present.has(tile)) world.keeperTalks.podiums.delete(tile);
  }
}

function assignKeeperForTalk(world: World, podium: KeeperTalkPodiumState): number {
  const walkTile = podiumWalkTile(world, podium.tile);
  if (walkTile < 0) return -1;
  const { staff, map } = world;
  const px = walkTile % map.width;
  const py = Math.floor(walkTile / map.width);
  let bestId = -1;
  let bestDist = Infinity;
  for (let slot = 0; slot < staff.count; slot++) {
    if (staff.cols.kind[slot] !== StaffKind.Zookeeper) continue;
    const staffId = staff.slotToId[slot]!;
    let busyOnOtherTalk = false;
    for (const other of world.keeperTalks.podiums.values()) {
      if (other !== podium && other.phase !== TalkPhase.Idle && other.keeperId === staffId) {
        busyOnOtherTalk = true;
        break;
      }
    }
    if (!busyOnOtherTalk) {
      for (const show of world.marineShows.podiums.values()) {
        if (show.phase !== 0 && show.keeperId === staffId) {
          busyOnOtherTalk = true;
          break;
        }
      }
    }
    if (busyOnOtherTalk) continue;
    const sx = Math.floor(staff.cols.x[slot]! / TILE_UNITS);
    const sy = Math.floor(staff.cols.y[slot]! / TILE_UNITS);
    const staffTile = map.inBounds(sx, sy) ? map.index(sx, sy) : -1;
    const reachable =
      staffTile >= 0 &&
      (staffTile === walkTile ||
        world.keepers.visits.has(staffId) ||
        isReachable(world, staffTile, walkTile));
    if (!reachable) continue;
    const dist = Math.abs(sx - px) + Math.abs(sy - py);
    if (dist < bestDist || (dist === bestDist && staffId < bestId)) {
      bestDist = dist;
      bestId = staffId;
    }
  }
  return bestId;
}

/** Begins a Keeper Talk immediately on `podium`. Returns false if no occupied exhibit is linked. */
export function beginKeeperTalk(world: World, podium: KeeperTalkPodiumState): boolean {
  const exhibitId = podiumExhibit(world, podium.tile);
  if (exhibitId <= 0 || !exhibitHasResidents(world, exhibitId)) return false;
  podium.phase = TalkPhase.Gathering;
  podium.phaseTicks = TALK_GATHERING_TICKS;
  podium.keeperId = assignKeeperForTalk(world, podium);
  podium.currentAttendance = countWatchingGuests(world, podium.tile);
  emitTalkVisual(world, podium.tile);
  return true;
}

/** Returns the podium walk tile a Zookeeper should route to for an active/gathering talk, or -1. */
export function keeperTalkTarget(
  world: World,
  staffId: number,
): { podium: KeeperTalkPodiumState; walkTile: number } | null {
  if (world.keeperTalks.podiums.size === 0) return null;
  for (const podium of world.keeperTalks.podiums.values()) {
    if (podium.phase === TalkPhase.Idle) continue;
    if (podium.keeperId === staffId) {
      const walkTile = podiumWalkTile(world, podium.tile);
      if (walkTile >= 0) return { podium, walkTile };
    }
  }
  return null;
}

/** Called when an assigned Zookeeper arrives at the podium tile during Gathering. */
export function notifyKeeperArrivedAtTalk(world: World, podium: KeeperTalkPodiumState): void {
  if (podium.phase === TalkPhase.Gathering) {
    startActiveTalkPhase(world, podium);
  }
}

function startActiveTalkPhase(world: World, podium: KeeperTalkPodiumState): void {
  podium.phase = TalkPhase.Active;
  podium.phaseTicks = TALK_ACTIVE_TICKS;
  emitTalkVisual(world, podium.tile);
  emitTalkCheer(world, podium.tile);
}

function emitTalkVisual(world: World, tile: number): void {
  const { map } = world;
  const x = (tile % map.width) * TILE_UNITS + TILE_UNITS / 2;
  const y = Math.floor(tile / map.width) * TILE_UNITS + TILE_UNITS / 2;
  world.visualEvents.emit(world.tick, 'celebrate', x, y, map.heightAt(x, y));
}

function emitTalkCheer(world: World, tile: number): void {
  const { map } = world;
  const x = (tile % map.width) * TILE_UNITS + TILE_UNITS / 2;
  const y = Math.floor(tile / map.width) * TILE_UNITS + TILE_UNITS / 2;
  world.audioEvents.push({
    id: ++world.audioEventSequence,
    type: 'cheer',
    x,
    y,
    z: map.heightAt(x, y),
    intensity: 0.9,
  });
}

function nearbyDonationBoxTile(world: World, podiumTile: number): number {
  const { map } = world;
  const px = podiumTile % map.width;
  const py = Math.floor(podiumTile / map.width);
  let best = -1;
  let bestDist = Infinity;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const nx = px + dx;
      const ny = py + dy;
      if (!map.inBounds(nx, ny)) continue;
      const tile = map.index(nx, ny);
      for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
        if (
          map.elType[e] === ElementType.Path &&
          (map.elFlags[e] & PathFlag.Queue) === 0 &&
          (map.elData[e] & PATH_DONATION_BOX) !== 0
        ) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d < bestDist || (d === bestDist && tile < best)) {
            bestDist = d;
            best = tile;
          }
          break;
        }
      }
    }
  }
  return best;
}

function watchingGuestSlots(world: World, podiumTile: number): number[] {
  const { guests, map } = world;
  const g = guests.cols;
  const px = podiumTile % map.width;
  const py = Math.floor(podiumTile / map.width);
  const result: number[] = [];
  for (let slot = 0; slot < guests.count; slot++) {
    const state = g.state[slot]!;
    if (state === GuestState.Riding || state === GuestState.Drowning) continue;
    const gx = g.x[slot]! >> 8;
    const gy = g.y[slot]! >> 8;
    if (Math.abs(gx - px) <= TALK_CROWD_RADIUS && Math.abs(gy - py) <= TALK_CROWD_RADIUS) {
      result.push(slot);
    }
  }
  return result;
}

function countWatchingGuests(world: World, podiumTile: number): number {
  return watchingGuestSlots(world, podiumTile).length;
}

function finishKeeperTalk(world: World, podium: KeeperTalkPodiumState, exhibitId: number): void {
  const audience = watchingGuestSlots(world, podium.tile);
  const g = world.guests.cols;
  const boxTile = nearbyDonationBoxTile(world, podium.tile);
  const donationTile = boxTile >= 0 ? boxTile : podium.tile;
  let showDonations = 0;
  for (const slot of audience) {
    g.happinessTarget[slot] = Math.min(255, g.happinessTarget[slot]! + 18);
    g.happiness[slot] = Math.min(255, g.happiness[slot]! + 8);
    g.education[slot] = Math.min(255, g.education[slot]! + 32);
    recordThought(world, slot, GuestThought.EnjoyedKeeperTalk);
    const gift = Math.min(g.cash[slot]!, 150 + Math.floor(g.education[slot]! * 2));
    if (gift > 0) {
      g.cash[slot] = g.cash[slot]! - gift;
      showDonations += gift;
    }
  }
  if (showDonations > 0) {
    earn(world, LedgerCategory.Donations, showDonations);
    cashAtTile(
      world,
      donationTile % world.map.width,
      Math.floor(donationTile / world.map.width),
      showDonations,
    );
    const metadata = world.exhibitMetadata.get(exhibitId);
    if (metadata) metadata.donationTotal = (metadata.donationTotal ?? 0) + showDonations;
    else if (exhibitId > 0) world.exhibitMetadata.set(exhibitId, { donationTotal: showDonations });
    podium.totalDonations += showDonations;
    world.audioEvents.push({ id: ++world.audioEventSequence, type: 'register' });
  }
  podium.talksCompleted++;
  podium.totalAttendance += audience.length;
  podium.currentAttendance = 0;
  podium.phase = TalkPhase.Idle;
  podium.phaseTicks = 0;
  podium.keeperId = -1;
  podium.nextTalkTick =
    podium.intervalMonths > 0 ? world.tick + podium.intervalMonths * TICKS_PER_MONTH : 0;
  emitTalkVisual(world, podium.tile);
  emitTalkCheer(world, podium.tile);
}

/** Advances scheduled and active Keeper Talks once per simulation tick (called after exhibit refresh). */
export function updateKeeperTalks(world: World): void {
  if (!world.scenario.zoo?.enabled) return;
  syncKeeperTalkPodiums(world);
  if (world.keeperTalks.podiums.size === 0) return;

  for (const podium of world.keeperTalks.podiums.values()) {
    // Clear fired keeper assignment.
    if (podium.keeperId >= 0 && (world.staff.idToSlot[podium.keeperId] ?? -1) < 0) {
      podium.keeperId = -1;
    }
    const exhibitId = podiumExhibit(world, podium.tile);
    if (podium.phase === TalkPhase.Idle) {
      if (
        podium.intervalMonths > 0 &&
        podium.nextTalkTick > 0 &&
        world.tick >= podium.nextTalkTick
      ) {
        if (!beginKeeperTalk(world, podium)) {
          // Retry next month if the linked exhibit is currently empty/open.
          podium.nextTalkTick = world.tick + TICKS_PER_MONTH;
        }
      }
      continue;
    }

    if (exhibitId <= 0 || !exhibitHasResidents(world, exhibitId)) {
      podium.phase = TalkPhase.Idle;
      podium.phaseTicks = 0;
      podium.keeperId = -1;
      podium.currentAttendance = 0;
      continue;
    }

    if (podium.phase === TalkPhase.Gathering) {
      if (podium.keeperId < 0) podium.keeperId = assignKeeperForTalk(world, podium);
      if ((world.tick & 15) === 0) {
        podium.currentAttendance = countWatchingGuests(world, podium.tile);
      }
      if (podium.phaseTicks > 0) podium.phaseTicks--;
      if (podium.phaseTicks === 0) {
        startActiveTalkPhase(world, podium);
      }
      continue;
    }

    // Active phase: periodic feeding & talk pulses, then finale rewards.
    if ((world.tick & 15) === 0) {
      podium.currentAttendance = countWatchingGuests(world, podium.tile);
    }
    if (podium.phaseTicks === 112 || podium.phaseTicks === 168 || podium.phaseTicks === 56) {
      emitTalkVisual(world, podium.tile);
      const feedTile = podiumFeedingTile(world, podium.tile, exhibitId);
      if (feedTile >= 0) emitTalkVisual(world, feedTile);
      if (podium.phaseTicks === 112) {
        // Mid-show feeding cheer!
        emitTalkCheer(world, podium.tile);
        for (const slot of watchingGuestSlots(world, podium.tile)) {
          recordThought(world, slot, GuestThought.EnjoyedKeeperTalk);
        }
      }
    }
    if (podium.phaseTicks > 0) podium.phaseTicks--;
    if (podium.phaseTicks === 0) {
      finishKeeperTalk(world, podium, exhibitId);
    }
  }
}

export function saveKeeperTalks(state: KeeperTalkState): KeeperTalkSaveEntry[] | undefined {
  if (state.podiums.size === 0) return undefined;
  return Array.from(state.podiums.values())
    .sort((a, b) => a.tile - b.tile)
    .map(
      (p) =>
        [
          p.tile,
          p.intervalMonths,
          p.phase,
          p.phaseTicks,
          p.keeperId,
          p.nextTalkTick,
          p.talksCompleted,
          p.totalAttendance,
          p.totalDonations,
          p.currentAttendance,
        ] as const,
    );
}

export function restoreKeeperTalks(world: World, input: unknown): void {
  if (!Array.isArray(input)) throw new Error('Save has invalid keeper talks state');
  const maxTile = world.map.width * world.map.height - 1;
  world.keeperTalks.podiums.clear();
  for (const raw of input) {
    if (!Array.isArray(raw) || raw.length !== 10) {
      throw new Error('Save has invalid keeper talk entry');
    }
    const [
      tile,
      intervalMonths,
      phase,
      phaseTicks,
      keeperId,
      nextTalkTick,
      talksCompleted,
      totalAttendance,
      totalDonations,
      currentAttendance,
    ] = raw;
    if (
      !integer(tile, 0, maxTile) ||
      !isTalkInterval(intervalMonths) ||
      !integer(phase, TalkPhase.Idle, TalkPhase.Active) ||
      !integer(phaseTicks, 0, 10_000) ||
      !integer(keeperId, -1, world.staff.capacity - 1) ||
      !integer(nextTalkTick, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(talksCompleted, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(totalAttendance, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(totalDonations, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(currentAttendance, 0, world.guests.capacity) ||
      world.keeperTalks.podiums.has(tile)
    ) {
      throw new Error('Save has invalid keeper talk fields');
    }
    world.keeperTalks.podiums.set(tile, {
      tile,
      intervalMonths,
      phase: phase as TalkPhase,
      phaseTicks,
      keeperId,
      nextTalkTick,
      talksCompleted,
      totalAttendance,
      totalDonations,
      currentAttendance,
    });
  }
  world.keeperTalks.resetScan();
  // Ensure any valid map podiums are tracked even if map revision matches initial value.
  void isRecord;
}
