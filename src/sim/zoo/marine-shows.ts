import { TILE_UNITS, Z_STEP } from '../core/constants';
import { cashAtTile } from '../core/visual-events';
import type { World } from '../core/world';
import { earn } from '../economy/api';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { LedgerCategory } from '../economy/ledger';
import { GuestState, GuestThought, recordThought } from '../guests/guest-store';
import { isSceneryAnchor, SceneryItem } from '../map/scenery';
import { ElementType, PATH_DONATION_BOX, PathFlag } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { isReachable } from '../pathfinding';
import { StaffKind } from '../staff/staff-store';
import { integer } from './action';
import { collectAquariumMetrics } from './aquarium';
import { TalkPhase } from './keeper-talks';
import { SPECIES_BY_ID } from './species';

export type ShowIntervalMonths = 0 | 2 | 3;

export const enum ShowPhase {
  Idle = 0,
  Gathering = 1,
  Active = 2,
}

export const SHOW_GATHERING_TICKS = 84;
export const SHOW_ACTIVE_TICKS = 256;
export const SHOW_ACT_TICKS = 64;
export const SHOW_CROWD_RADIUS = 5;
export const SHOW_GUEST_SEEK_RADIUS = 20;
export const BLEACHER_SEATS_PER_SECTION = 12;
export const BLEACHER_SPLASH_SEATS_PER_SECTION = 4;

/** Marine star species IDs: Bottlenose Dolphin (20), Orca (21), Beluga Whale (26, Phase 1B). */
export const STAR_MARINE_SPECIES_IDS = new Set<number>([20, 21, 26]);

export interface MarineShowPodiumState {
  tile: number;
  intervalMonths: ShowIntervalMonths;
  phase: ShowPhase;
  phaseTicks: number;
  keeperId: number;
  nextShowTick: number;
  showsCompleted: number;
  totalAttendance: number;
  totalSplashZoneGuests: number;
  totalDonations: number;
  currentAttendance: number;
  currentSplashZoneGuests: number;
  choreographyStep: number;
}

export type MarineShowSaveEntry = readonly [
  tile: number,
  intervalMonths: number,
  phase: number,
  phaseTicks: number,
  keeperId: number,
  nextShowTick: number,
  showsCompleted: number,
  totalAttendance: number,
  totalSplashZoneGuests: number,
  totalDonations: number,
  currentAttendance: number,
  currentSplashZoneGuests: number,
  choreographyStep: number,
];

export class MarineShowState {
  readonly podiums = new Map<number, MarineShowPodiumState>();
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

export function isShowInterval(value: unknown): value is ShowIntervalMonths {
  return value === 0 || value === 2 || value === 3;
}

export function hasMarineShowPodiumAtTile(world: World, tile: number): boolean {
  const { map } = world;
  if (tile < 0 || tile >= map.heights.length) return false;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      isSceneryAnchor(map.elType[e]!, map.elFlags[e]!) &&
      map.elData[e] === SceneryItem.MarineShowPodium
    )
      return true;
  }
  return false;
}

export function tileHasAquariumBleachers(map: TileMap, tile: number): boolean {
  if (tile < 0 || tile >= map.heights.length) return false;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      isSceneryAnchor(map.elType[e]!, map.elFlags[e]!) &&
      map.elData[e] === SceneryItem.AquariumBleachers
    )
      return true;
  }
  return false;
}

/** Nearest closed exhibit to a Marine Show Podium (or Bleacher), preferring water-filled aquariums. */
export function showPodiumExhibit(world: World, tile: number): number {
  const { map, exhibits } = world;
  if (tile < 0 || tile >= map.heights.length) return 0;
  const own = exhibits.exhibitOf(tile);
  if (own > 0) return own;
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  let best = 0;
  let bestIsAquarium = false;
  let bestDistance = 4;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (!map.inBounds(x + dx, y + dy)) continue;
      const candidateTile = map.index(x + dx, y + dy);
      const id = exhibits.exhibitOf(candidateTile);
      if (id <= 0) continue;
      const gap = Math.abs(dx) + Math.abs(dy);
      const isAq =
        map.waterLevel[candidateTile]! > map.heights[candidateTile]! ||
        collectAquariumMetrics(world, id) !== undefined;
      if (
        best === 0 ||
        (isAq && !bestIsAquarium) ||
        (isAq === bestIsAquarium && (gap < bestDistance || (gap === bestDistance && id < best)))
      ) {
        best = id;
        bestIsAquarium = isAq;
        bestDistance = gap;
      }
    }
  }
  return best;
}

/** Finds all Aquarium Bleachers tiles attached around an exhibit (within 2 tiles of any exhibit tile). */
export function exhibitBleacherTiles(world: World, exhibitId: number): number[] {
  const tiles = world.exhibits.tiles?.(exhibitId);
  if (!tiles || tiles.length === 0) return [];
  const { map } = world;
  const width = map.width;
  const height = map.height;
  const found = new Set<number>();
  for (const tile of tiles) {
    const x = tile % width;
    const y = (tile / width) | 0;
    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const candidate = ny * width + nx;
        if (found.has(candidate)) continue;
        if (tileHasAquariumBleachers(map, candidate)) found.add(candidate);
      }
    }
  }
  return [...found].sort((a, b) => a - b);
}

/** Nearest walkable non-queue path tile at or adjacent to a Marine Show Podium where an Aquarist can host. */
export function showPodiumWalkTile(world: World, podiumTile: number): number {
  const { map } = world;
  if (map.isWalkable(podiumTile) && !map.isQueue(podiumTile)) return podiumTile;
  for (let dir = 0; dir < 4; dir++) {
    const n = map.neighbor(podiumTile, dir);
    if (n >= 0 && map.isWalkable(n) && !map.isQueue(n)) return n;
  }
  return -1;
}

/** Walkable path tiles serving all bleachers of an exhibit (bleacher tile itself if path, else adjacent path). */
export function exhibitBleacherWalkTiles(world: World, exhibitId: number): number[] {
  const { map } = world;
  const bleachers = exhibitBleacherTiles(world, exhibitId);
  const walkTiles = new Set<number>();
  for (const bTile of bleachers) {
    if (map.isWalkable(bTile) && !map.isQueue(bTile)) {
      walkTiles.add(bTile);
    } else {
      for (let dir = 0; dir < 4; dir++) {
        const n = map.neighbor(bTile, dir);
        if (n >= 0 && map.isWalkable(n) && !map.isQueue(n)) walkTiles.add(n);
      }
    }
  }
  return [...walkTiles].sort((a, b) => a - b);
}

/** Water tiles inside `exhibitId` closest to the show podium & bleachers where marine stars stage jumps. */
export function showStageWaterTiles(world: World, podiumTile: number, exhibitId: number): number[] {
  const { map, exhibits } = world;
  const tiles = exhibits.tiles?.(exhibitId);
  if (!tiles || tiles.length === 0) return [];
  const bleachers = exhibitBleacherTiles(world, exhibitId);
  const anchors = bleachers.length > 0 ? [podiumTile, ...bleachers] : [podiumTile];
  let cx = 0;
  let cy = 0;
  for (const a of anchors) {
    cx += a % map.width;
    cy += Math.floor(a / map.width);
  }
  cx /= anchors.length;
  cy /= anchors.length;

  const water: Array<{ tile: number; dist: number }> = [];
  for (const tile of tiles) {
    if (map.waterLevel[tile]! <= map.heights[tile]!) continue;
    const tx = tile % map.width;
    const ty = Math.floor(tile / map.width);
    const dist = Math.hypot(tx - cx, ty - cy);
    water.push({ tile, dist });
  }
  water.sort((a, b) => a.dist - b.dist || a.tile - b.tile);
  return water.slice(0, 6).map((w) => w.tile);
}

/** Center world coordinates (tile coords + top water level) of the linked Aquarium Tank for show banners. */
export function showTankBannerAnchor(
  world: World,
  podiumTile: number,
  exhibitId: number,
): { x: number; y: number; level: number } {
  const { map, exhibits } = world;
  const tiles = exhibitId > 0 ? exhibits.tiles?.(exhibitId) : undefined;
  if (!tiles || tiles.length === 0) {
    return {
      x: podiumTile % map.width,
      y: Math.floor(podiumTile / map.width),
      level: (map.heights[podiumTile] ?? 0) + 2,
    };
  }
  let sx = 0;
  let sy = 0;
  let maxZ = 0;
  let count = 0;
  for (const tile of tiles) {
    const wl = map.waterLevel[tile]!;
    const h = map.heights[tile]!;
    if (wl > h) {
      sx += tile % map.width;
      sy += Math.floor(tile / map.width);
      if (wl > maxZ) maxZ = wl;
      count++;
    }
  }
  if (count === 0) {
    return {
      x: podiumTile % map.width,
      y: Math.floor(podiumTile / map.width),
      level: (map.heights[podiumTile] ?? 0) + 2,
    };
  }
  return {
    x: sx / count,
    y: sy / count,
    level: maxZ + 2,
  };
}

/** Marine animals performing in `exhibitId` (supports Dolphins, Orcas, Belugas, plus any marine species). */
export function exhibitMarinePerformers(world: World, exhibitId: number): number[] {
  if (exhibitId <= 0) return [];
  const { cols, count } = world.animals;
  const stars: number[] = [];
  const others: number[] = [];
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== exhibitId) continue;
    const sid = cols.species[slot]!;
    if (!SPECIES_BY_ID[sid]?.marine) continue;
    if (STAR_MARINE_SPECIES_IDS.has(sid)) stars.push(slot);
    else others.push(slot);
  }
  return [...stars, ...others];
}

/** Returns the active or gathering Marine Show podium linked to `exhibitId`, if any. */
export function activeShowForExhibit(
  world: World,
  exhibitId: number,
): MarineShowPodiumState | undefined {
  if (exhibitId <= 0 || world.marineShows.podiums.size === 0) return undefined;
  let found: MarineShowPodiumState | undefined;
  for (const podium of world.marineShows.podiums.values()) {
    if (podium.phase === ShowPhase.Idle) continue;
    if (showPodiumExhibit(world, podium.tile) !== exhibitId) continue;
    if (!found || podium.tile < found.tile) found = podium;
  }
  return found;
}

/** Returns all Marine Show podiums linked to `exhibitId`, sorted by tile. */
export function exhibitShowPodiums(world: World, exhibitId: number): MarineShowPodiumState[] {
  if (exhibitId <= 0 || world.marineShows.podiums.size === 0) return [];
  const list: MarineShowPodiumState[] = [];
  for (const podium of world.marineShows.podiums.values()) {
    if (showPodiumExhibit(world, podium.tile) === exhibitId) list.push(podium);
  }
  list.sort((a, b) => a.tile - b.tile);
  return list;
}

/** Ensures every placed MarineShowPodium scenery element has a state entry and removes deleted ones. */
export function syncMarineShowPodiums(world: World, force = false): void {
  if (!force && !world.marineShows.needsScan(world.map.revision)) return;
  const { map } = world;
  const present = new Set<number>();
  for (let tile = 0; tile < map.heights.length; tile++) {
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (
        isSceneryAnchor(map.elType[e]!, map.elFlags[e]!) &&
        map.elData[e] === SceneryItem.MarineShowPodium
      ) {
        present.add(tile);
        if (!world.marineShows.podiums.has(tile)) {
          world.marineShows.podiums.set(tile, {
            tile,
            intervalMonths: 2,
            phase: ShowPhase.Idle,
            phaseTicks: 0,
            keeperId: -1,
            nextShowTick: world.tick + 2 * TICKS_PER_MONTH,
            showsCompleted: 0,
            totalAttendance: 0,
            totalSplashZoneGuests: 0,
            totalDonations: 0,
            currentAttendance: 0,
            currentSplashZoneGuests: 0,
            choreographyStep: 0,
          });
        }
        break;
      }
    }
  }
  for (const tile of [...world.marineShows.podiums.keys()]) {
    if (!present.has(tile)) world.marineShows.podiums.delete(tile);
  }
}

export function isKeeperBusyWithShow(world: World, staffId: number): boolean {
  for (const podium of world.marineShows.podiums.values()) {
    if (podium.phase !== ShowPhase.Idle && podium.keeperId === staffId) return true;
  }
  return false;
}

function assignKeeperForShow(world: World, podium: MarineShowPodiumState): number {
  const walkTile = showPodiumWalkTile(world, podium.tile);
  if (walkTile < 0) return -1;
  const { staff, map } = world;
  const px = walkTile % map.width;
  const py = Math.floor(walkTile / map.width);
  let bestId = -1;
  let bestDist = Infinity;
  for (let slot = 0; slot < staff.count; slot++) {
    if (staff.cols.kind[slot] !== StaffKind.Zookeeper) continue;
    const staffId = staff.slotToId[slot]!;
    let busy = false;
    for (const other of world.marineShows.podiums.values()) {
      if (other !== podium && other.phase !== ShowPhase.Idle && other.keeperId === staffId) {
        busy = true;
        break;
      }
    }
    if (!busy) {
      for (const talk of world.keeperTalks.podiums.values()) {
        if (talk.phase !== TalkPhase.Idle && talk.keeperId === staffId) {
          busy = true;
          break;
        }
      }
    }
    if (busy) continue;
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

/** Returns the show podium walk tile a Zookeeper / Aquarist should route to, or null. */
export function keeperMarineShowTarget(
  world: World,
  staffId: number,
): { podium: MarineShowPodiumState; walkTile: number } | null {
  if (world.marineShows.podiums.size === 0) return null;
  for (const podium of world.marineShows.podiums.values()) {
    if (podium.phase === ShowPhase.Idle) continue;
    if (podium.keeperId === staffId) {
      const walkTile = showPodiumWalkTile(world, podium.tile);
      if (walkTile >= 0) return { podium, walkTile };
    }
  }
  return null;
}

/** Called when an assigned Zookeeper / Aquarist arrives at the Marine Show Podium during Gathering. */
export function notifyKeeperArrivedAtShow(world: World, podium: MarineShowPodiumState): void {
  if (podium.phase === ShowPhase.Gathering) {
    startActiveShowPhase(world, podium);
  }
}

function emitShowVisual(world: World, tile: number): void {
  const { map } = world;
  const x = (tile % map.width) * TILE_UNITS + TILE_UNITS / 2;
  const y = Math.floor(tile / map.width) * TILE_UNITS + TILE_UNITS / 2;
  world.visualEvents.emit(world.tick, 'celebrate', x, y, map.heightAt(x, y));
}

function emitShowAudio(
  world: World,
  tile: number,
  type: 'whistle' | 'marineChorus' | 'applause' | 'cheer' | 'splash',
  intensity = 95,
): void {
  const { map } = world;
  const x = (tile % map.width) * TILE_UNITS + TILE_UNITS / 2;
  const y = Math.floor(tile / map.width) * TILE_UNITS + TILE_UNITS / 2;
  const wl = map.waterLevel[tile]!;
  const z = wl > map.heights[tile]! ? wl * Z_STEP : map.heightAt(x, y);
  world.audioEvents.push({
    id: ++world.audioEventSequence,
    type,
    x,
    y,
    z,
    intensity,
  });
}

/** Emits dramatic splash wave plumes across the tank water edge & toward Splash Zone bleachers. */
function emitSplashZoneWavePlumes(world: World, podiumTile: number, exhibitId: number): void {
  const { map } = world;
  const stageTiles = showStageWaterTiles(world, podiumTile, exhibitId);
  const bleachers = exhibitBleacherTiles(world, exhibitId);
  const plumeWaterTiles = stageTiles.slice(0, 3);
  for (const wt of plumeWaterTiles) {
    const wx = (wt % map.width) * TILE_UNITS + TILE_UNITS / 2;
    const wy = Math.floor(wt / map.width) * TILE_UNITS + TILE_UNITS / 2;
    const wz = Math.max(map.waterLevel[wt]! * Z_STEP - 24, map.heightAt(wx, wy));
    // Value 3 triggers the extra-tall multi-plume Splash Show wave in ParkEffects!
    world.visualEvents.emit(world.tick, 'splash', wx, wy, wz, 3);
  }
  // Spill sparkling splash mist right onto the front-row Splash Zone bleachers!
  for (const bt of bleachers.slice(0, 3)) {
    const bx = (bt % map.width) * TILE_UNITS + TILE_UNITS / 2;
    const by = Math.floor(bt / map.width) * TILE_UNITS + TILE_UNITS / 2;
    const bz = map.heightAt(bx, by) + 16;
    world.visualEvents.emit(world.tick, 'splash', bx, by, bz, 2);
  }
  const soundTile = plumeWaterTiles[0] ?? podiumTile;
  emitShowAudio(world, soundTile, 'splash', 100);
}

/** Begins a Marine Splash Show immediately on `podium`. Returns false if no occupied Aquarium is linked. */
export function beginMarineShow(world: World, podium: MarineShowPodiumState): boolean {
  const exhibitId = showPodiumExhibit(world, podium.tile);
  if (exhibitId <= 0) return false;
  const metrics = collectAquariumMetrics(world, exhibitId);
  if (!metrics || metrics.waterTiles === 0) return false;
  const performers = exhibitMarinePerformers(world, exhibitId);
  if (performers.length === 0) return false;

  podium.phase = ShowPhase.Gathering;
  podium.phaseTicks = SHOW_GATHERING_TICKS;
  podium.choreographyStep = 0;
  podium.keeperId = assignKeeperForShow(world, podium);
  const crowd = inspectShowAudience(world, podium.tile, exhibitId);
  podium.currentAttendance = crowd.audience.length;
  podium.currentSplashZoneGuests = crowd.splashZone.length;
  emitShowVisual(world, podium.tile);
  emitShowAudio(world, podium.tile, 'whistle', 92);
  return true;
}

function startActiveShowPhase(world: World, podium: MarineShowPodiumState): void {
  const exhibitId = showPodiumExhibit(world, podium.tile);
  podium.phase = ShowPhase.Active;
  podium.phaseTicks = SHOW_ACTIVE_TICKS;
  podium.choreographyStep = 1;
  emitShowVisual(world, podium.tile);
  emitShowAudio(world, podium.tile, 'whistle', 98);
  emitShowAudio(world, podium.tile, 'marineChorus', 95);
  if (exhibitId > 0) emitSplashZoneWavePlumes(world, podium.tile, exhibitId);
}

interface ShowAudience {
  audience: number[];
  splashZone: number[];
}

/** Finds all watching guests around the show podium & bleachers, plus which ones are in the Splash Zone! */
export function inspectShowAudience(
  world: World,
  podiumTile: number,
  exhibitId: number,
): ShowAudience {
  const { guests, map } = world;
  const g = guests.cols;
  const width = map.width;
  const px = podiumTile % width;
  const py = Math.floor(podiumTile / width);
  const bleachers = exhibitBleacherTiles(world, exhibitId);
  const bleacherSet = new Set<number>(bleachers);
  const splashAdjacentSet = new Set<number>();
  for (const bt of bleachers) {
    splashAdjacentSet.add(bt);
    for (let dir = 0; dir < 4; dir++) {
      const n = map.neighbor(bt, dir);
      if (n >= 0 && world.exhibits.exhibitOf(n) !== exhibitId) splashAdjacentSet.add(n);
    }
  }
  const audience: number[] = [];
  const splashZone: number[] = [];
  for (let slot = 0; slot < guests.count; slot++) {
    const state = g.state[slot]!;
    if (state === GuestState.Riding || state === GuestState.Drowning) continue;
    const gx = g.x[slot]! >> 8;
    const gy = g.y[slot]! >> 8;
    if (!map.inBounds(gx, gy)) continue;
    const gTile = map.index(gx, gy);

    const onBleacher = bleacherSet.has(gTile);
    const inSplashZone = onBleacher || splashAdjacentSet.has(gTile);
    let nearShow =
      inSplashZone ||
      (Math.abs(gx - px) <= SHOW_CROWD_RADIUS && Math.abs(gy - py) <= SHOW_CROWD_RADIUS);
    if (!nearShow && bleachers.length > 0) {
      for (const bt of bleachers) {
        const bx = bt % width;
        const by = Math.floor(bt / width);
        if (Math.abs(gx - bx) <= 2 && Math.abs(gy - by) <= 2) {
          nearShow = true;
          break;
        }
      }
    }
    if (!nearShow) continue;
    audience.push(slot);
    if (inSplashZone) splashZone.push(slot);
  }
  return { audience, splashZone };
}

function nearbyShowDonationBoxTile(world: World, podiumTile: number, exhibitId: number): number {
  const { map } = world;
  const width = map.width;
  const px = podiumTile % width;
  const py = Math.floor(podiumTile / width);
  let best = -1;
  let bestDist = Infinity;
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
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
  void exhibitId;
  return best;
}

function finishMarineShow(world: World, podium: MarineShowPodiumState, exhibitId: number): void {
  const { audience, splashZone } = inspectShowAudience(world, podium.tile, exhibitId);
  const splashSet = new Set<number>(splashZone);
  const performers = exhibitMarinePerformers(world, exhibitId);
  let hasOrca = false;
  let hasDolphin = false;
  for (const slot of performers) {
    const sid = world.animals.cols.species[slot]!;
    if (sid === 21) hasOrca = true;
    if (sid === 20) hasDolphin = true;
  }

  const g = world.guests.cols;
  const bleachersCount = exhibitBleacherTiles(world, exhibitId).length;
  const boxTile = nearbyShowDonationBoxTile(world, podium.tile, exhibitId);
  const donationTile = boxTile >= 0 ? boxTile : podium.tile;
  let showDonations = 0;

  for (const slot of audience) {
    const inSplash = splashSet.has(slot);
    g.happinessTarget[slot] = Math.min(255, g.happinessTarget[slot]! + (inSplash ? 28 : 22));
    g.happiness[slot] = Math.min(255, g.happiness[slot]! + (inSplash ? 16 : 12));
    g.education[slot] = Math.min(255, g.education[slot]! + 36);
    if (hasOrca) {
      recordThought(world, slot, GuestThought.MarineShowOrcaJump);
    } else if (hasDolphin) {
      recordThought(world, slot, GuestThought.MarineShowDolphinLeap);
    } else {
      recordThought(world, slot, GuestThought.MarineShowLoved);
    }
    if (inSplash) {
      recordThought(world, slot, GuestThought.SplashZoneSoaked);
    }
    const baseGift =
      220 +
      Math.floor(g.education[slot]! * 2) +
      (inSplash ? 150 : 0) +
      Math.min(bleachersCount, 4) * 35;
    const gift = Math.min(g.cash[slot]!, baseGift);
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

  podium.showsCompleted++;
  podium.totalAttendance += audience.length;
  podium.totalSplashZoneGuests += splashZone.length;
  podium.currentAttendance = 0;
  podium.currentSplashZoneGuests = 0;
  podium.phase = ShowPhase.Idle;
  podium.phaseTicks = 0;
  podium.keeperId = -1;
  podium.choreographyStep = 0;
  podium.nextShowTick =
    podium.intervalMonths > 0 ? world.tick + podium.intervalMonths * TICKS_PER_MONTH : 0;

  emitShowVisual(world, podium.tile);
  emitShowAudio(world, podium.tile, 'applause', 100);
  emitShowAudio(world, podium.tile, 'cheer', 96);
}

/** Advances scheduled and active Marine Splash Shows once per simulation tick (called after exhibit refresh). */
export function updateMarineShows(world: World): void {
  if (!world.scenario.zoo?.enabled) return;
  syncMarineShowPodiums(world);
  if (world.marineShows.podiums.size === 0) return;

  for (const podium of world.marineShows.podiums.values()) {
    // Clear fired keeper assignment.
    if (podium.keeperId >= 0 && (world.staff.idToSlot[podium.keeperId] ?? -1) < 0) {
      podium.keeperId = -1;
    }
    const exhibitId = showPodiumExhibit(world, podium.tile);

    if (podium.phase === ShowPhase.Idle) {
      if (
        podium.intervalMonths > 0 &&
        podium.nextShowTick > 0 &&
        world.tick >= podium.nextShowTick
      ) {
        if (!beginMarineShow(world, podium)) {
          podium.nextShowTick = world.tick + TICKS_PER_MONTH;
        }
      }
      continue;
    }

    const metrics = exhibitId > 0 ? collectAquariumMetrics(world, exhibitId) : undefined;
    const performers = exhibitId > 0 ? exhibitMarinePerformers(world, exhibitId) : [];
    if (exhibitId <= 0 || !metrics || metrics.waterTiles === 0 || performers.length === 0) {
      podium.phase = ShowPhase.Idle;
      podium.phaseTicks = 0;
      podium.keeperId = -1;
      podium.currentAttendance = 0;
      podium.currentSplashZoneGuests = 0;
      podium.choreographyStep = 0;
      continue;
    }

    if (podium.phase === ShowPhase.Gathering) {
      if (podium.keeperId < 0) podium.keeperId = assignKeeperForShow(world, podium);
      if ((world.tick & 15) === 0) {
        const crowd = inspectShowAudience(world, podium.tile, exhibitId);
        podium.currentAttendance = crowd.audience.length;
        podium.currentSplashZoneGuests = crowd.splashZone.length;
      }
      if (podium.phaseTicks > 0) podium.phaseTicks--;
      if (podium.phaseTicks === 0) {
        startActiveShowPhase(world, podium);
      }
      continue;
    }

    // Active phase: 4 synchronized acrobatic acts with whistles, marine chorus, wave plumes & Splash Zone thrills!
    const elapsed = SHOW_ACTIVE_TICKS - podium.phaseTicks;
    const actIndex = Math.min(3, Math.floor(elapsed / SHOW_ACT_TICKS));
    const actTick = elapsed % SHOW_ACT_TICKS;
    podium.choreographyStep = actIndex + 1;

    if ((world.tick & 15) === 0) {
      const crowd = inspectShowAudience(world, podium.tile, exhibitId);
      podium.currentAttendance = crowd.audience.length;
      podium.currentSplashZoneGuests = crowd.splashZone.length;
    }

    // Cue synchronized leap at the start of each act!
    if (actTick === 0 && elapsed > 0) {
      emitShowVisual(world, podium.tile);
      emitShowAudio(world, podium.tile, 'whistle', 92);
      emitShowAudio(world, podium.tile, 'marineChorus', 94);
    }

    // Dramatic splashdown & tail-slap wave soaking the Splash Zone!
    if (actTick === 36 || actTick === 52) {
      emitSplashZoneWavePlumes(world, podium.tile, exhibitId);
      if (actTick === 36) {
        emitShowAudio(world, podium.tile, 'applause', 88);
        const { audience, splashZone } = inspectShowAudience(world, podium.tile, exhibitId);
        const g = world.guests.cols;
        for (const slot of splashZone) {
          recordThought(world, slot, GuestThought.SplashZoneSoaked);
          g.happiness[slot] = Math.min(255, g.happiness[slot]! + 4);
        }
        if (actIndex === 1 || actIndex === 3) {
          let hasOrca = false;
          for (const slot of performers) {
            if (world.animals.cols.species[slot] === 21) {
              hasOrca = true;
              break;
            }
          }
          for (const slot of audience) {
            recordThought(
              world,
              slot,
              hasOrca ? GuestThought.MarineShowOrcaJump : GuestThought.MarineShowDolphinLeap,
            );
          }
        }
      }
    }

    if (podium.phaseTicks > 0) podium.phaseTicks--;
    if (podium.phaseTicks === 0) {
      finishMarineShow(world, podium, exhibitId);
    }
  }
}

export function saveMarineShows(state: MarineShowState): MarineShowSaveEntry[] | undefined {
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
          p.nextShowTick,
          p.showsCompleted,
          p.totalAttendance,
          p.totalSplashZoneGuests,
          p.totalDonations,
          p.currentAttendance,
          p.currentSplashZoneGuests,
          p.choreographyStep,
        ] as const,
    );
}

export function restoreMarineShows(world: World, input: unknown): void {
  if (!Array.isArray(input)) throw new Error('Save has invalid marine shows state');
  const maxTile = world.map.width * world.map.height - 1;
  world.marineShows.podiums.clear();
  for (const raw of input) {
    if (!Array.isArray(raw) || raw.length !== 13) {
      throw new Error('Save has invalid marine show entry');
    }
    const [
      tile,
      intervalMonths,
      phase,
      phaseTicks,
      keeperId,
      nextShowTick,
      showsCompleted,
      totalAttendance,
      totalSplashZoneGuests,
      totalDonations,
      currentAttendance,
      currentSplashZoneGuests,
      choreographyStep,
    ] = raw;
    if (
      !integer(tile, 0, maxTile) ||
      !isShowInterval(intervalMonths) ||
      !integer(phase, ShowPhase.Idle, ShowPhase.Active) ||
      !integer(phaseTicks, 0, 10_000) ||
      !integer(keeperId, -1, world.staff.capacity - 1) ||
      !integer(nextShowTick, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(showsCompleted, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(totalAttendance, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(totalSplashZoneGuests, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(totalDonations, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(currentAttendance, 0, world.guests.capacity) ||
      !integer(currentSplashZoneGuests, 0, world.guests.capacity) ||
      !integer(choreographyStep, 0, 16) ||
      world.marineShows.podiums.has(tile)
    ) {
      throw new Error('Save has invalid marine show fields');
    }
    world.marineShows.podiums.set(tile, {
      tile,
      intervalMonths,
      phase: phase as ShowPhase,
      phaseTicks,
      keeperId,
      nextShowTick,
      showsCompleted,
      totalAttendance,
      totalSplashZoneGuests,
      totalDonations,
      currentAttendance,
      currentSplashZoneGuests,
      choreographyStep,
    });
  }
  world.marineShows.resetScan();
}
