import { cashAtTile } from '../core/visual-events';
import type { World } from '../core/world';
import { earn } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import {
  GUEST_UPDATE_STRIDE,
  GuestState,
  GuestThought,
  recordThought,
} from '../guests/guest-store';
import { parkEntranceTile } from '../guests/park';
import { ElementType } from '../map/tile-map';
import { SceneryItem } from '../map/scenery/definitions';
import { isReachable } from '../pathfinding';
import { AnimalPoseState } from './animal-presentation';
import { AnimalFlag, MAX_ANIMALS } from './animal-store';
import type { ExhibitIndex } from './exhibits';
import { VIEW_RANGE, viewingPath } from './viewing';

const SEEK_RANGE = 24;
const WATCH_TICKS = 128;
const APPROACH_TICKS = 2400;
const VISIT_COOLDOWN = 1200;
const EDUCATION_PER_SIGN = 24;
const HAPPY_ANIMALS = 128;
const SAW_PLAY = 0x8000;
const VIEW_TICKS_MASK = SAW_PLAY - 1;
const DEFAULT_POPULARITY = 100;

interface ExhibitRoster {
  tick: number;
  index: ExhibitIndex;
  pathVersion: number;
  exhibits: number[];
  head: Int16Array;
  next: Int16Array;
  scores: Map<number, { tick: number; score: number }>;
}

const rosters = new WeakMap<World, ExhibitRoster>();

/** Index living residents once per tick; guests reuse the same allocation-free lists. */
function exhibitRoster(world: World): ExhibitRoster {
  let roster = rosters.get(world);
  if (!roster) {
    roster = {
      tick: -1,
      index: world.exhibits,
      pathVersion: -1,
      exhibits: [],
      head: new Int16Array(0x1_0000).fill(-1),
      next: new Int16Array(MAX_ANIMALS),
      scores: new Map(),
    };
    rosters.set(world, roster);
  }
  if (
    roster.tick === world.tick &&
    roster.index === world.exhibits &&
    roster.pathVersion === world.map.pathVersion
  )
    return roster;

  if (roster.index !== world.exhibits || roster.pathVersion !== world.map.pathVersion)
    roster.scores.clear();
  for (const id of roster.exhibits) roster.head[id] = -1;
  roster.exhibits.length = 0;
  roster.tick = world.tick;
  roster.index = world.exhibits;
  roster.pathVersion = world.map.pathVersion;
  const { animals, map } = world;
  const a = animals.cols;
  for (let slot = 0; slot < animals.count; slot++) {
    const id = a.exhibit[slot];
    if (!id) continue;
    const x = a.x[slot] >> 8;
    const y = a.y[slot] >> 8;
    if (!map.inBounds(x, y) || world.exhibits.exhibitOf(map.index(x, y)) !== id) continue;
    const head = roster.head[id];
    if (head < 0) roster.exhibits.push(id);
    roster.next[slot] = head;
    roster.head[id] = slot;
  }
  return roster;
}

interface VisibleAnimals {
  count: number;
  happiness: number;
  popularity: number;
  juveniles: number;
  playing: boolean;
}

const visible: VisibleAnimals = {
  count: 0,
  happiness: 0,
  popularity: 0,
  juveniles: 0,
  playing: false,
};

function observe(
  world: World,
  roster: ExhibitRoster,
  exhibit: number,
  tile: number,
): VisibleAnimals {
  const x = tile % world.map.width;
  const y = Math.floor(tile / world.map.width);
  const a = world.animals.cols;
  visible.count = visible.happiness = visible.popularity = visible.juveniles = 0;
  visible.playing = false;
  for (let slot = roster.head[exhibit]; slot >= 0; slot = roster.next[slot]) {
    if (Math.abs((a.x[slot] >> 8) - x) > VIEW_RANGE || Math.abs((a.y[slot] >> 8) - y) > VIEW_RANGE)
      continue;
    visible.count++;
    if (a.state[slot] === AnimalPoseState.Playing) visible.playing = true;
    visible.happiness += a.happiness[slot];
    visible.popularity += world.zooSpecies[a.species[slot]]?.popularity ?? DEFAULT_POPULARITY;
    if (a.flags[slot] & AnimalFlag.Juvenile) visible.juveniles++;
  }
  return visible;
}

/** Hash a choice independently of the shared park random stream and entity slot order. */
export function viewingRoll(world: World, guest: number, exhibit: number, salt: number): number {
  const mix =
    world.seed ^
    Math.imul(world.guests.slotToId[guest] + 1, 0x9e3779b1) ^
    Math.imul(exhibit + 1, 0x85ebca6b) ^
    Math.imul(salt + 1, 0xc2b2ae35);
  return Math.imul(mix ^ (mix >>> 16), 0x7feb352d) >>> 0;
}

/** Cache the guest-independent score for each sightline used this tick. */
function baseViewingScore(
  world: World,
  roster: ExhibitRoster,
  exhibit: number,
  tile: number,
): number {
  const key = exhibit * world.map.width * world.map.height + tile;
  let entry = roster.scores.get(key);
  if (entry?.tick === world.tick) return entry.score;
  if (!entry) {
    entry = { tick: -1, score: 0 };
    roster.scores.set(key, entry);
  }
  entry.tick = world.tick;
  entry.score = 0;
  if (viewingPath(world.map, tile) < 0 || world.map.edgeMask(tile) === 0) return 0;
  const animals = observe(world, roster, exhibit, tile);
  if (animals.count > 0) {
    entry.score =
      300 +
      Math.trunc((animals.popularity * 5 + animals.happiness * 2) / animals.count) +
      Math.min(animals.count, 8) * 90 +
      Math.min(animals.juveniles, 4) * 175;
  }
  return entry.score;
}

export interface ViewingDestination {
  tile: number;
  exhibit: number;
  score: number;
}

export function selectViewingDestination(
  world: World,
  slot: number,
  fromTile: number,
  fromNode: number,
  best: ViewingDestination,
): void {
  best.score = 0;
  const g = world.guests.cols;
  if (!world.scenario.zoo?.enabled || world.animals.count === 0 || g.viewingCooldown[slot] > 0)
    return;
  const roster = exhibitRoster(world);
  const width = world.map.width;
  const fromX = fromTile % width;
  const fromY = Math.floor(fromTile / width);
  for (const exhibit of roster.exhibits) {
    const novelty = exhibit === g.lastExhibit[slot] ? -300 : 350;
    for (const tile of world.exhibits.viewingTiles(exhibit)) {
      const distance = Math.max(
        Math.abs((tile % width) - fromX),
        Math.abs(Math.floor(tile / width) - fromY),
      );
      if (distance > SEEK_RANGE) continue;
      const base = baseViewingScore(world, roster, exhibit, tile);
      if (base === 0) continue;
      const score = base + novelty - distance * 25;
      if (
        score <= 0 ||
        score < best.score ||
        (score === best.score &&
          (exhibit > best.exhibit || (exhibit === best.exhibit && tile >= best.tile))) ||
        !isReachable(world, fromNode, tile)
      )
        continue;
      best.tile = tile;
      best.exhibit = exhibit;
      best.score = score;
    }
  }
}

export function aimForViewing(world: World, slot: number, destination: ViewingDestination): void {
  const g = world.guests.cols;
  g.viewingGoal[slot] = destination.tile + 1;
  g.viewingExhibit[slot] = destination.exhibit;
  g.viewingTicks[slot] = APPROACH_TICKS;
  g.wanderSteps[slot] = 0;
}

export function clearViewingGoal(world: World, slot: number): void {
  const g = world.guests.cols;
  g.viewingGoal[slot] = 0;
  g.viewingExhibit[slot] = 0;
  g.viewingTicks[slot] = 0;
  if (g.state[slot] === GuestState.Viewing) g.state[slot] = GuestState.Wandering;
}

function usableViewingTile(world: World, exhibit: number, tile: number): boolean {
  return (
    world.scenario.zoo?.enabled === true &&
    viewingPath(world.map, tile) >= 0 &&
    world.exhibits.viewingTiles(exhibit).includes(tile)
  );
}

/** Revalidate a pending destination before routing or starting the stationary visit. */
export function approachViewing(world: World, slot: number, fromNode: number): number {
  const g = world.guests.cols;
  const tile = g.viewingGoal[slot] - 1;
  const exhibit = g.viewingExhibit[slot];
  if (
    g.viewingTicks[slot] <= GUEST_UPDATE_STRIDE ||
    !usableViewingTile(world, exhibit, tile) ||
    !isReachable(world, fromNode, tile)
  ) {
    abortViewing(world, slot);
    return -1;
  }
  if (tile === fromNode) {
    const animals = observe(world, exhibitRoster(world), exhibit, tile);
    if (animals.count === 0) {
      abortViewing(world, slot);
      return -1;
    }
    g.state[slot] = GuestState.Viewing;
    g.viewingTicks[slot] = WATCH_TICKS | (animals.playing ? SAW_PLAY : 0);
    for (let dir = 0; dir < 4; dir++) {
      const inside = world.map.neighbor(tile, dir);
      if (inside >= 0 && world.exhibits.exhibitOf(inside) === exhibit) {
        g.heading[slot] = dir;
        break;
      }
    }
  }
  return tile;
}

export function abortViewing(world: World, slot: number): void {
  clearViewingGoal(world, slot);
  world.guests.cols.viewingCooldown[slot] = WATCH_TICKS;
}

/** Nearest exhibit to a box, preferring a shared edge to a shared corner. */
function boxExhibit(world: World, tile: number): number {
  const { map, exhibits } = world;
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  let best = 0;
  let distance = 3;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!map.inBounds(x + dx, y + dy)) continue;
      const id = exhibits.exhibitOf(map.index(x + dx, y + dy));
      const gap = Math.abs(dx) + Math.abs(dy);
      if (id && (gap < distance || (gap === distance && id < best))) {
        best = id;
        distance = gap;
      }
    }
  }
  return best;
}

const INFO_SIGN = 1;
// The upper bits carry the first matching donation-box tile plus one.

function amenitiesAt(world: World, tile: number, exhibit: number): number {
  const { map } = world;
  const path = viewingPath(map, tile);
  let amenities = 0;
  for (let dir = 0; dir < 4; dir++) {
    const neighbor = map.neighbor(tile, dir);
    if (neighbor < 0 || world.exhibits.exhibitOf(neighbor) !== 0) continue;
    const level = map.pathEdgeHeight(path, dir);
    for (let e = map.firstElement(neighbor); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] !== ElementType.SmallScenery || map.elBase[e] !== level) continue;
      if (map.elData[e] === SceneryItem.ExhibitInfoSign) amenities |= INFO_SIGN;
      if (
        !(amenities >> 1) &&
        map.elData[e] === SceneryItem.DonationBox &&
        boxExhibit(world, neighbor) === exhibit
      )
        amenities |= (neighbor + 1) << 1;
    }
  }
  return amenities;
}

export function updateViewing(world: World, slot: number, node: number): void {
  const g = world.guests.cols;
  const tile = g.viewingGoal[slot] - 1;
  const exhibit = g.viewingExhibit[slot];
  if (node !== tile || !usableViewingTile(world, exhibit, tile)) {
    abortViewing(world, slot);
    return;
  }
  const progress = g.viewingTicks[slot];
  const remaining = Math.max(0, (progress & VIEW_TICKS_MASK) - GUEST_UPDATE_STRIDE);
  const alreadySawPlay = (progress & SAW_PLAY) !== 0;
  if (remaining > 0 && alreadySawPlay) {
    g.viewingTicks[slot] = remaining | SAW_PLAY;
    return;
  }
  const animals = observe(world, exhibitRoster(world), exhibit, tile);
  const sawPlay = alreadySawPlay || animals.playing;
  if (remaining > 0) {
    g.viewingTicks[slot] = remaining | (sawPlay ? SAW_PLAY : 0);
    return;
  }
  if (animals.count === 0) {
    abortViewing(world, slot);
    return;
  }

  const happiness = Math.trunc(animals.happiness / animals.count);
  const happy = happiness >= HAPPY_ANIMALS;
  const repeat = exhibit === g.lastExhibit[slot];
  const change = happy ? (repeat ? 4 : 12) : -12;
  g.happinessTarget[slot] = Math.min(255, Math.max(0, g.happinessTarget[slot] + change));
  recordThought(
    world,
    slot,
    happy ? GuestThought.EnjoyedAnimals : GuestThought.ConcernedForAnimals,
  );
  if (sawPlay) recordThought(world, slot, GuestThought.SawAnimalPlay);

  const amenities = amenitiesAt(world, tile, exhibit);
  if (amenities & INFO_SIGN)
    g.education[slot] = Math.min(255, g.education[slot] + EDUCATION_PER_SIGN);
  const box = (amenities >> 1) - 1;
  if (box >= 0) {
    const probability = Math.trunc((happiness + g.happiness[slot]) / 5) + g.education[slot];
    const roll = viewingRoll(world, slot, exhibit, world.tick) & 255;
    const baseAmount = 25 + happiness + g.education[slot] * 4;
    const playBonus = sawPlay ? Math.floor(baseAmount / 2) : 0;
    const babyBonus = animals.juveniles > 0 ? Math.floor(baseAmount / 4) : 0;
    const amount = Math.min(g.cash[slot], baseAmount + playBonus + babyBonus);
    if (amount > 0 && roll < probability) {
      g.cash[slot] -= amount;
      earn(world, LedgerCategory.Donations, amount);
      cashAtTile(world, box % world.map.width, Math.floor(box / world.map.width), amount);
      const metadata = world.exhibitMetadata.get(exhibit);
      if (metadata) metadata.donationTotal = (metadata.donationTotal ?? 0) + amount;
      else world.exhibitMetadata.set(exhibit, { donationTotal: amount });
    }
  }
  g.exhibitsSeen[slot] = Math.min(0xffff, g.exhibitsSeen[slot] + 1);
  g.lastExhibit[slot] = exhibit;
  g.viewingCooldown[slot] = VISIT_COOLDOWN;
  clearViewingGoal(world, slot);
}

/** Rating points from viewable species, animal welfare, viewing access and guest education. */
export function zooAppeal(world: World): number {
  if (!world.scenario.zoo?.enabled || world.animals.count === 0) return 0;
  const roster = exhibitRoster(world);
  const species = new Set<number>();
  let wellBeing = 0;
  let residents = 0;
  let exhibits = 0;
  let access = 0;
  const gate = parkEntranceTile(world);
  for (const id of roster.exhibits) {
    const tiles = world.exhibits.viewingTiles(id);
    let spots = 0;
    for (const tile of tiles) {
      if (
        baseViewingScore(world, roster, id, tile) > 0 &&
        (gate < 0 || isReachable(world, gate, tile))
      )
        spots++;
    }
    if (spots === 0) continue;
    exhibits++;
    access += Math.min(3, spots);
    for (let slot = roster.head[id]; slot >= 0; slot = roster.next[slot]) {
      species.add(world.animals.cols.species[slot]);
      wellBeing += world.animals.cols.happiness[slot];
      residents++;
    }
  }
  if (residents === 0) return 0;
  let education = 0;
  for (let slot = 0; slot < world.guests.count; slot++)
    education += world.guests.cols.education[slot];
  return Math.min(
    300,
    species.size * 22 +
      exhibits * 8 +
      access * 4 +
      Math.trunc(wellBeing / residents / 3) +
      Math.trunc(education / Math.max(1, world.guests.count) / 4),
  );
}
