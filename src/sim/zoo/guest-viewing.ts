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
import { WeatherKind } from '../weather/weather';
import { AnimalPoseState } from './animal-presentation';
import { AnimalFlag, MAX_ANIMALS } from './animal-store';
import {
  AQUARIUM_CLEAR_THRESHOLD,
  AQUARIUM_MURKY_THRESHOLD,
  collectAquariumMetrics,
  edgeHasAquariumGlass,
} from './aquarium';
import { exhibitIsAviaryRoofed } from './aviary';
import { conservationAppealBonus } from './conservation';
import type { ExhibitIndex } from './exhibits';
import { activeTalkForExhibit, podiumWalkTile, TALK_GUEST_SEEK_RADIUS } from './keeper-talks';
import {
  activeShowForExhibit,
  exhibitBleacherWalkTiles,
  SHOW_GUEST_SEEK_RADIUS,
  showPodiumWalkTile,
} from './marine-shows';
import { SPECIES_BY_ID } from './species';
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
  hasMarine: boolean;
  hasOrca: boolean;
  hasDolphin: boolean;
  flyingBirds: number;
  peafowl: number;
  aviaryBirds: number;
}

const visible: VisibleAnimals = {
  count: 0,
  happiness: 0,
  popularity: 0,
  juveniles: 0,
  playing: false,
  hasMarine: false,
  hasOrca: false,
  hasDolphin: false,
  flyingBirds: 0,
  peafowl: 0,
  aviaryBirds: 0,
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
  visible.flyingBirds = visible.peafowl = visible.aviaryBirds = 0;
  visible.playing = false;
  visible.hasMarine = false;
  visible.hasOrca = false;
  visible.hasDolphin = false;
  for (let slot = roster.head[exhibit]; slot >= 0; slot = roster.next[slot]) {
    if (Math.abs((a.x[slot] >> 8) - x) > VIEW_RANGE || Math.abs((a.y[slot] >> 8) - y) > VIEW_RANGE)
      continue;
    visible.count++;
    if (a.state[slot] === AnimalPoseState.Playing) visible.playing = true;
    visible.happiness += a.happiness[slot];
    const sid = a.species[slot]!;
    visible.popularity += world.zooSpecies[sid]?.popularity ?? DEFAULT_POPULARITY;
    const def = SPECIES_BY_ID[sid];
    if (def?.marine) {
      visible.hasMarine = true;
      if (sid === 20 || sid === 26) visible.hasDolphin = true;
      if (sid === 21) visible.hasOrca = true;
    }
    if (def?.avian) {
      visible.aviaryBirds++;
      if (def.avian === 'flier') visible.flyingBirds++;
      if (def.spriteKey === 'indian-peafowl') visible.peafowl++;
    }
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

/** True when `tile` is an interior ground-level footpath inside a Walk-Through Exhibit. */
export function isWalkThroughViewingTile(world: World, exhibit: number, tile: number): boolean {
  if (exhibit <= 0 || world.exhibits.exhibitOf(tile) !== exhibit) return false;
  const path = viewingPath(world.map, tile);
  if (path < 0) return false;
  const groundTop = world.map.heights[tile]! + (world.map.slope[tile]! !== 0 ? 1 : 0);
  return world.map.elBase[path]! <= groundTop;
}

/** True when a Viewing Gallery Pavilion shelters `tile` directly or from an adjacent same-level tile. */
export function hasViewingGalleryShelter(world: World, tile: number): boolean {
  const { map } = world;
  const path = viewingPath(map, tile);
  if (path < 0) return false;
  const level = map.elBase[path]!;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elData[e] === SceneryItem.ViewingGalleryShelter &&
      map.elBase[e]! <= level &&
      map.elClear[e]! > level
    )
      return true;
  }
  for (let dir = 0; dir < 4; dir++) {
    const neighbor = map.neighbor(tile, dir);
    if (neighbor < 0 || map.isWalkable(neighbor)) continue;
    const edgeLevel = map.pathEdgeHeight(path, dir);
    if (edgeLevel < 0) continue;
    for (let e = map.firstElement(neighbor); e >= 0; e = map.nextElement(e)) {
      if (
        map.elType[e] === ElementType.SmallScenery &&
        map.elData[e] === SceneryItem.ViewingGalleryShelter &&
        map.elBase[e]! <= edgeLevel &&
        map.elClear[e]! > edgeLevel
      )
        return true;
    }
  }
  return false;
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
    const walkThroughBonus = isWalkThroughViewingTile(world, exhibit, tile) ? 280 : 0;
    const pavilionBonus = hasViewingGalleryShelter(world, tile) ? 180 : 0;
    const marineEnrichmentBonus = animals.hasMarine
      ? Math.min(world.exhibits.composition(exhibit)?.enrichment ?? 0, 4) * 45
      : 0;
    entry.score =
      300 +
      walkThroughBonus +
      pavilionBonus +
      marineEnrichmentBonus +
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
  if (!world.scenario.zoo?.enabled || world.animals.count === 0) return;
  const onCooldown = g.viewingCooldown[slot]! > 0;
  const hasAnyTalk = world.keeperTalks.podiums.size > 0;
  const hasAnyShow = world.marineShows.podiums.size > 0;
  if (onCooldown && !hasAnyTalk && !hasAnyShow) return;
  const roster = exhibitRoster(world);
  const width = world.map.width;
  const fromX = fromTile % width;
  const fromY = Math.floor(fromTile / width);
  const raining =
    world.weather.kind >= WeatherKind.Rain && world.umbrellas[world.guests.slotToId[slot]!] === 0;
  const considerTile = (
    exhibit: number,
    tile: number,
    eventBonus: number,
    novelty: number,
    maxRadius = SEEK_RANGE,
  ) => {
    const distance = Math.max(
      Math.abs((tile % width) - fromX),
      Math.abs(Math.floor(tile / width) - fromY),
    );
    if (distance > maxRadius) return;
    const base = baseViewingScore(world, roster, exhibit, tile);
    const effectiveBase =
      base > 0 ? base : eventBonus > 0 && viewingPath(world.map, tile) >= 0 ? 380 : 0;
    if (effectiveBase === 0) return;
    const sheltered = hasViewingGalleryShelter(world, tile);
    const weatherMod = raining ? (sheltered ? 240 : -100) : 0;
    const score = effectiveBase + novelty + eventBonus + weatherMod - distance * 25;
    if (
      score <= 0 ||
      score < best.score ||
      (score === best.score &&
        (exhibit > best.exhibit || (exhibit === best.exhibit && tile >= best.tile))) ||
      !isReachable(world, fromNode, tile)
    )
      return;
    best.tile = tile;
    best.exhibit = exhibit;
    best.score = score;
  };
  for (const exhibit of roster.exhibits) {
    const talk = activeTalkForExhibit(world, exhibit);
    const show = activeShowForExhibit(world, exhibit);
    if (onCooldown && !talk && !show) continue;
    const novelty = exhibit === g.lastExhibit[slot] ? -300 : 350;
    const talkX = talk ? talk.tile % width : -1;
    const talkY = talk ? Math.floor(talk.tile / width) : -1;
    const showX = show ? show.tile % width : -1;
    const showY = show ? Math.floor(show.tile / width) : -1;
    for (const tile of world.exhibits.viewingTiles(exhibit)) {
      const nearTalk =
        talk !== undefined &&
        Math.abs((tile % width) - talkX) <= 2 &&
        Math.abs(Math.floor(tile / width) - talkY) <= 2;
      const nearShow =
        show !== undefined &&
        Math.abs((tile % width) - showX) <= 3 &&
        Math.abs(Math.floor(tile / width) - showY) <= 3;
      if (onCooldown && !nearTalk && !nearShow) continue;
      const bonus = nearShow ? 1050 : nearTalk ? 900 : 0;
      const radius = nearShow
        ? SHOW_GUEST_SEEK_RADIUS
        : nearTalk
          ? TALK_GUEST_SEEK_RADIUS
          : SEEK_RANGE;
      considerTile(exhibit, tile, bonus, novelty, radius);
    }
    if (talk) {
      const walkTile = podiumWalkTile(world, talk.tile);
      if (walkTile >= 0) considerTile(exhibit, walkTile, 950, novelty, TALK_GUEST_SEEK_RADIUS);
    }
    if (show) {
      const walkTile = showPodiumWalkTile(world, show.tile);
      if (walkTile >= 0) considerTile(exhibit, walkTile, 1080, novelty, SHOW_GUEST_SEEK_RADIUS);
      // Pack guests onto the Aquarium Bleachers / Splash Zone seats!
      for (const bleacherWalk of exhibitBleacherWalkTiles(world, exhibit)) {
        // Spread guests cleanly across multiple bleacher sections using a deterministic guest salt.
        const spread = (viewingRoll(world, slot, exhibit, bleacherWalk) & 63) - 32;
        considerTile(exhibit, bleacherWalk, 1180 + spread, novelty, SHOW_GUEST_SEEK_RADIUS);
      }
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
  if (world.scenario.zoo?.enabled !== true || viewingPath(world.map, tile) < 0) return false;
  if (world.exhibits.viewingTiles(exhibit).includes(tile)) return true;
  const talk = activeTalkForExhibit(world, exhibit);
  if (talk !== undefined && podiumWalkTile(world, talk.tile) === tile) return true;
  const show = activeShowForExhibit(world, exhibit);
  if (
    show !== undefined &&
    (showPodiumWalkTile(world, show.tile) === tile ||
      exhibitBleacherWalkTiles(world, exhibit).includes(tile))
  )
    return true;
  return false;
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

function amenitiesAt(world: World, tile: number, exhibit: number, walkThrough: boolean): number {
  const { map } = world;
  const path = viewingPath(map, tile);
  let amenities = 0;
  for (let dir = 0; dir < 4; dir++) {
    const neighbor = map.neighbor(tile, dir);
    if (neighbor < 0 || (!walkThrough && world.exhibits.exhibitOf(neighbor) !== 0)) continue;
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
  // Walk-through guests can also drop donations in a Donation Box placed right outside the gate or within 2 tiles.
  if (walkThrough && !(amenities >> 1)) {
    const tx = tile % map.width;
    const ty = Math.floor(tile / map.width);
    for (let dy = -2; dy <= 2 && !(amenities >> 1); dy++) {
      for (let dx = -2; dx <= 2 && !(amenities >> 1); dx++) {
        if (!map.inBounds(tx + dx, ty + dy)) continue;
        const candidate = map.index(tx + dx, ty + dy);
        for (let e = map.firstElement(candidate); e >= 0; e = map.nextElement(e)) {
          if (
            map.elType[e] === ElementType.SmallScenery &&
            map.elData[e] === SceneryItem.DonationBox &&
            boxExhibit(world, candidate) === exhibit
          ) {
            amenities |= (candidate + 1) << 1;
            break;
          }
        }
      }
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
  const aquarium = animals.hasMarine ? collectAquariumMetrics(world, exhibit) : undefined;
  const murky = aquarium !== undefined && aquarium.clarity < AQUARIUM_MURKY_THRESHOLD;
  const crystalClear = aquarium !== undefined && aquarium.clarity >= AQUARIUM_CLEAR_THRESHOLD;
  const isOverheadBridge = world.exhibits.exhibitOf(tile) === exhibit;
  let throughAquariumGlass = false;
  if (aquarium && !isOverheadBridge) {
    for (let dir = 0; dir < 4; dir++) {
      const inside = world.map.neighbor(tile, dir);
      if (
        inside >= 0 &&
        world.exhibits.exhibitOf(inside) === exhibit &&
        edgeHasAquariumGlass(world.map, tile, dir)
      ) {
        throughAquariumGlass = true;
        break;
      }
    }
  }
  const repeat = exhibit === g.lastExhibit[slot];
  const walkThrough = isWalkThroughViewingTile(world, exhibit, tile);
  const aviaryRoofed = animals.aviaryBirds > 0 && exhibitIsAviaryRoofed(world, exhibit);
  const aviaryWalkThrough = walkThrough && aviaryRoofed;
  const pavilion = hasViewingGalleryShelter(world, tile);
  const aquariumBonus = crystalClear ? (throughAquariumGlass || isOverheadBridge ? 6 : 3) : 0;
  const change = murky
    ? -10
    : happy
      ? (walkThrough ? (repeat ? 8 : 18) : repeat ? 4 : 12) +
        (pavilion ? 4 : 0) +
        (aviaryWalkThrough ? 6 : 0) +
        aquariumBonus
      : -12;
  g.happinessTarget[slot] = Math.min(255, Math.max(0, g.happinessTarget[slot] + change));
  if (murky) {
    recordThought(world, slot, GuestThought.MurkyAquarium);
  } else if (aquarium && happy) {
    if (throughAquariumGlass) {
      recordThought(
        world,
        slot,
        animals.hasOrca ? GuestThought.AquariumOrcaGlass : GuestThought.AquariumGlassView,
      );
    } else if (isOverheadBridge) {
      recordThought(world, slot, GuestThought.AquariumBridgeView);
    } else {
      recordThought(world, slot, GuestThought.EnjoyedAnimals);
    }
  } else if (!happy) {
    recordThought(world, slot, GuestThought.ConcernedForAnimals);
  } else if (aviaryWalkThrough && animals.flyingBirds > 0) {
    recordThought(
      world,
      slot,
      animals.peafowl > 0 && (viewingRoll(world, slot, exhibit, 0x51a7) & 1) === 1
        ? GuestThought.AdmiredPeafowlPlumage
        : GuestThought.AviaryBirdOverhead,
    );
  } else if (animals.peafowl > 0 && (walkThrough || sawPlay)) {
    recordThought(world, slot, GuestThought.AdmiredPeafowlPlumage);
  } else {
    recordThought(
      world,
      slot,
      walkThrough ? GuestThought.WalkThroughCloseEncounter : GuestThought.EnjoyedAnimals,
    );
  }
  if (sawPlay) {
    recordThought(
      world,
      slot,
      aquarium && animals.hasDolphin ? GuestThought.SawDolphinJump : GuestThought.SawAnimalPlay,
    );
  }

  const amenities = amenitiesAt(world, tile, exhibit, walkThrough);
  if (amenities & INFO_SIGN)
    g.education[slot] = Math.min(255, g.education[slot] + EDUCATION_PER_SIGN);
  const box = (amenities >> 1) - 1;
  if (box >= 0) {
    const probability =
      Math.trunc((happiness + g.happiness[slot]) / 5) +
      g.education[slot] +
      (walkThrough ? 60 : 0) +
      (aviaryWalkThrough ? 35 : 0) +
      (pavilion ? 25 : 0) +
      (crystalClear ? 24 : murky ? -30 : 0);
    const roll = viewingRoll(world, slot, exhibit, world.tick) & 255;
    const baseAmount = 25 + happiness + g.education[slot] * 4 + (crystalClear ? 45 : 0);
    const playBonus = sawPlay ? Math.floor(baseAmount / 2) : 0;
    const babyBonus = animals.juveniles > 0 ? Math.floor(baseAmount / 4) : 0;
    const walkThroughBonus = walkThrough ? Math.floor(baseAmount / 2) : 0;
    const aviaryBonus = aviaryWalkThrough ? Math.floor(baseAmount * 0.35) : 0;
    const pavilionBonus = pavilion ? Math.floor(baseAmount * 0.15) : 0;
    const galleryBonus =
      crystalClear && (throughAquariumGlass || isOverheadBridge) ? Math.floor(baseAmount / 3) : 0;
    const amount = Math.min(
      g.cash[slot],
      baseAmount +
        playBonus +
        babyBonus +
        walkThroughBonus +
        aviaryBonus +
        pavilionBonus +
        galleryBonus,
    );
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

/** Rating points from viewable species, animal welfare, viewing access, guest education, and conservation releases. */
export function zooAppeal(world: World): number {
  if (!world.scenario.zoo?.enabled) return 0;
  const conservationBonus = conservationAppealBonus(world.conservation);
  if (world.animals.count === 0) return conservationBonus;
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
  if (residents === 0) return conservationBonus;
  let education = 0;
  for (let slot = 0; slot < world.guests.count; slot++)
    education += world.guests.cols.education[slot];
  return Math.min(
    300,
    species.size * 22 +
      exhibits * 8 +
      access * 4 +
      Math.trunc(wellBeing / residents / 3) +
      Math.trunc(education / Math.max(1, world.guests.count) / 4) +
      conservationBonus,
  );
}
