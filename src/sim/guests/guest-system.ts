import { liftExitPath, liftLandingLevel } from '../rides/special-courses';
import type { System } from '../core/system';
import type { World } from '../core/world';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { PATH_QUEUE_TV, PathFlag } from '../map/tile-map';
import { cashAtTile } from '../core/visual-events';
import { earn, gateAdmissionCents } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { CAMPAIGNS, ZOO_CAMPAIGN_ID } from '../economy/marketing';
import { Prng } from '../core/prng';
import { GENERATION_ROLL_RANGE, campaignGenerationProbability } from '../economy/guest-generation';
import { gateFeeAfterVoucher, isEntryVoucher, VoucherKind } from '../economy/vouchers';
import {
  createJunctionMemory,
  DEFAULT_GUEST_OPTS,
  DIR_DX,
  DIR_DY,
  DIR_NONE,
  isReachable,
  nextDirection,
} from '../pathfinding';
import type { NavOptions } from '../pathfinding';
import {
  addRideIncome,
  getRideExcitement,
  isShopCategory,
  rideQueueCapacity,
} from '../rides/ride-operations';
import { stallServiceNode } from '../rides/stall-front';
import { RideState, recordRideRiders } from '../rides/ride-store';
import { rideMusicEffect } from '../rides/ride-music';
import {
  directionBetween,
  updateQueueLines,
  noteQueueJoin,
  queueEntryBlocked,
  queueLineCoord,
  queueLinePoint,
  queueSegmentHeading,
  QUEUE_SPACING,
  refreshQueueIndex,
} from '../rides/queue-lines';
import {
  acceptsItemPrice,
  ITEM_TOLERANCE_ROLLS,
  itemValueCents,
  maxItemPriceCents,
  maxRidePriceCents,
  priceIsAcceptable,
} from './willingness';
import { ticketPriceCents } from '../rides/queue-system';
import { RIDE_CATALOG, type RideCategory, RideType } from '../rides/ride-types';
import {
  GUEST_UPDATE_STRIDE,
  GuestState,
  GuestThought,
  HEADING_NONE,
  Souvenir,
  recordThought,
  spawnGuest,
} from './guest-store';
import { benchHasFreeSeat, nearestFreeBench, releaseSeat } from './benches';
import {
  beginSitting,
  BENCH_RETRY_TICKS,
  BENCH_SEEK_RADIUS,
  updateSitting,
  wantsRest,
} from './resting';
import { Container, ShopItem, shopItemDef } from '../rides/shop-items';
import { FIRST_AID_SEEK_NAUSEA, useFacility, wantsCashMachine } from './facilities';
import {
  DRINK_THIRST_LIMIT,
  FOOD_HUNGER_LIMIT,
  SOUVENIR_MIN_RIDES,
  SOUVENIR_ROLLS,
  chooseStallItem,
  completeSale,
  consumeHeldItem,
  ignoresPrice,
  itemPriceCents,
  passesSouvenirRoll,
  wantedItemIndex,
} from './shopping';
import { useBin } from './litter-store';
import { noteTileSights } from './path-sights';
import { carriesVoucherFor, guestPriceCents, guestRideFare, spendVoucher } from './vouchers';
import {
  applyGuestBudget,
  checkCantFindExit,
  checkCantFindRide,
  checkWanderedLost,
  isLost,
  LEAVING_COUNTDOWN,
  noteStranded,
  resetWandering,
  RIDE_GOAL_COUNTDOWN,
  tickLost,
} from './navigation';
import { hasParkEntrance, parkEntranceTile } from './park';
import { exceedsNauseaLimit, intensityCeilingOf, preferredIntensityOf } from './preferences';
import { recountRideLines, releaseBoardingPlace } from './ride-lines';
import { animalDistance, EscapedAnimals, startleGuest } from '../zoo/animal-safety';
import { WeatherKind } from '../weather/weather';
import { updateGuestSurroundings } from './surroundings';
import { startDrowning, updateDrowningGuest } from './drowning';
import {
  abortViewing,
  aimForViewing,
  approachViewing,
  clearViewingGoal,
  selectViewingDestination,
  updateViewing,
  viewingRoll,
} from '../zoo/guest-viewing';
import type { ViewingDestination } from '../zoo/guest-viewing';

const UPDATE_STRIDE = GUEST_UPDATE_STRIDE;
const GUEST_SPEED = 12;
const FLEE_SPEED = 20;
const TILE_CENTRE = TILE_UNITS >> 1;
/** Needs change once every 128 world ticks. */
const NEED_DECAY_TICKS = 128;
/** Idle happiness motives update once every four need updates. */
const IDLE_MOTIVE_TICKS = 512;
/** RCT2 checks guests without a ride destination after five 2,048-tick periods. */
const LEAVE_CHECK_TICKS = 10_240;
/** Need thoughts are raised once per 1,024 ticks. */
const THOUGHT_TICKS = 1024;
const ENERGY_MIN = 32;
const ENERGY_MAX = 128;
/** Energy, happiness and cash a guest needs to be sure of staying; below any of them it may leave. */
const STAY_ENERGY = 55;
const STAY_HAPPINESS = 45;
const STAY_CASH = 500;
/** Chance in 65,536 that an unsettled guest leaves at an idle check (about 5%). */
const LEAVE_CHANCE = 3277;
const TIRED_ENERGY = 70;
const TIRED_HAPPINESS_CEILING = 128;
/** Happiness a ride gives: a flat part plus 1 per this many hundredths of excitement. */
const RIDE_HAPPINESS = 8;
const HAPPY_BALLOON_RELEASE = 180;
const DELIGHTED_BALLOON_RELEASE = 220;
const RIDE_BALLOON_RELEASE_ROLLS = 8;
const EXCITEMENT_PER_HAPPINESS = 40;
const BENCH_APPROACH_PATIENCE = 2400;
const QUEUE_PATIENCE = 3200;
const QUEUE_BALK_TICKS = 4300;
/** A guest in a built queue waits this long plus 24 ticks per point of happiness before leaving. */
const QUEUE_PATIENCE_BASE = 2400;
const QUEUE_PATIENCE_PER_HAPPINESS = 24;
/** Waiting this long in a line earns the "queuing for ages" thought and costs happiness. */
const QUEUE_GRUMBLE_TICKS = 2400;
const RIDE_COOLDOWN = 640;
const HUNGER_THOUGHT = 10;
const THIRST_THOUGHT = 25;
const TOILET_THOUGHT = 160;
const HUNGER_SEEK = FOOD_HUNGER_LIMIT;
const THIRST_SEEK = DRINK_THIRST_LIMIT;
/** A wandering guest at a tile centre considers a souvenir stall at about one in this many steps. */
const SOUVENIR_URGE_ONE_IN = 64;
const TOILET_SEEK = 128;
/** How far (Chebyshev tiles) a guest notices a stall or toilets. */
const SIGHT_TILES = 10;
/** Longest line, in guests, a stall or facility tolerates before newcomers look elsewhere. */
const STALL_LINE_LIMIT = 8;
/** Score cost of each guest already in a ride's line, in the same units as excitement x 4. */
/** Score cost of walking to a thrill ride in the rain without an umbrella. */
const RAIN_PENALTY = 1200;
/** Largest deterministic per-guest, per-ride preference swing, in score units. */
const TASTE_RANGE = 400;
/** The swing changes every 2^TASTE_EPOCH_SHIFT ticks, so a guest does not always want the same ride. */
const TASTE_EPOCH_SHIFT = 11;

export interface GuestAdmission {
  /** Chance per tick, out of 65536, that a guest arrives on their own. */
  generationProbability: number;
  entranceFee: number;
  /** Extra guests drawn by the running marketing campaign, each carrying its voucher. */
  campaign?: {
    probability: number;
    voucher: { kind: VoucherKind; target: number };
    /** Ride the campaign draws its guests toward, or -1. */
    targetRide: number;
  };
}

const NO_VOUCHER = { kind: VoucherKind.None, target: -1 };

export type GuestAdmissionProvider = (world: World) => GuestAdmission;

/**
 * A guest holds the number of trips that must finish before theirs does; trips on one ride end in
 * the order they left, so theirs is done once the completed count has moved past it.
 */
function tripFinished(completed: number, tag: number): boolean {
  const passed = ((completed & 0xffff) - tag) & 0xffff;
  return passed >= 1 && passed < 0x8000;
}

/** Independent recruitment stream keyed by the park, tick, and offer. */
function campaignSeed(world: World, id: number): number {
  const seed = world.seed ^ Math.imul(world.tick, 0x9e3779b1) ^ Math.imul(id + 1, 0x85ebca6b);
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  return Math.imul(mixed ^ (mixed >>> 15), 0x846ca68b) >>> 0;
}

function rideCategory(world: World, ride: number): RideCategory {
  return RIDE_CATALOG[world.rides.cols.typeId[ride] as RideType]?.category ?? 'facility';
}

function isThrillCategory(category: string): boolean {
  return !isShopCategory(category);
}

/** Slot of the guest's destination ride, or -1 when it has none or the ride is gone. */
function targetRideSlot(world: World, slot: number): number {
  const id = world.guests.cols.targetRide[slot];
  return id < 0 ? -1 : world.rides.idToSlot[id];
}

function tileDistance(world: World, a: number, b: number): number {
  const w = world.map.width;
  const dx = Math.abs((a % w) - (b % w));
  const dy = Math.abs(((a / w) | 0) - ((b / w) | 0));
  return dx > dy ? dx : dy;
}

/** True when the ride is entered through a built queue line rather than straight from a path. */
function hasQueueLine(world: World, ride: number): boolean {
  return world.queues.hasQueue[ride] === 1;
}

/**
 * Walk node a guest walks to for the ride: the ordinary path tile where the queue's open end joins
 * the main path, the footpath piece in front of a stall's window, or -1 when the ride has no way in.
 */
function approachTile(world: World, ride: number): number {
  if (isShopCategory(rideCategory(world, ride))) return stallServiceNode(world, ride);
  return world.queues.joinTile[ride];
}

/** Map tile of a walk node: the node itself on the lowest layer, or the tile under a raised one. */
function nodeTile(world: World, node: number): number {
  return node % (world.map.width * world.map.height);
}

const NOT_OFFERED = -1;
const TOO_INTENSE = -2;
const TOO_NAUSEOUS = -3;
const LINE_FULL = -4;
const TOO_EXPENSIVE = -5;

/** Stable pseudo-random swing so guests with equal needs do not all pick the same ride. */
function taste(world: World, slot: number, ride: number): number {
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x9e3779b1) ^
    Math.imul(world.rides.slotToId[ride] + 1, 0x85ebca6b) ^
    Math.imul((world.tick >> TASTE_EPOCH_SHIFT) + 1, 0xc2b2ae35);
  return (
    ((Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d) >>> 8) % (TASTE_RANGE + 1)) - (TASTE_RANGE >> 1)
  );
}

/** Positive when the guest wants the ride; a negative code says why it does not. */
function scoreRide(world: World, slot: number, ride: number): number {
  const r = world.rides.cols;
  const g = world.guests.cols;
  const price = guestRideFare(
    world,
    slot,
    world.rides.slotToId[ride],
    ticketPriceCents(world, ride),
  );
  if (r.state[ride] !== RideState.Open || r.entrancePlaced[ride] === 0 || price > g.cash[slot]) {
    return NOT_OFFERED;
  }
  const category = rideCategory(world, ride);
  if (!isThrillCategory(category)) return NOT_OFFERED;
  if (!priceIsAcceptable(price, maxRidePriceCents(world, ride))) return TOO_EXPENSIVE;
  if (g.lastRide[slot] === world.rides.slotToId[ride] && !allowsRepeatRide(world, slot, ride))
    return NOT_OFFERED;
  if (r.intensity[ride] > intensityCeilingOf(g.preferredIntensity[slot], g.happiness[slot]))
    return TOO_INTENSE;
  if (exceedsNauseaLimit(r.nausea[ride], g.nausea[slot], g.nauseaTolerance[slot])) {
    return TOO_NAUSEOUS;
  }
  const lines = world.rideLines;
  const line = lines.queued[ride] + lines.approaching[ride];
  if (line >= rideQueueCapacity(world, ride)) return LINE_FULL;
  const intensityGap = Math.abs(
    r.intensity[ride] - preferredIntensityOf(g.preferredIntensity[slot]),
  );
  const nauseaCost = r.nausea[ride] + g.nausea[slot] * 4;
  const rainPenalty =
    world.weather.kind >= WeatherKind.Rain &&
    world.umbrellas[world.guests.slotToId[slot]] === 0 &&
    (category === 'thrill' || category === 'coaster')
      ? RAIN_PENALTY
      : 0;
  const score =
    getRideExcitement(world, ride) * 4 -
    intensityGap * 2 -
    nauseaCost * 3 -
    price -
    (line * 100) / rideQueueCapacity(world, ride) -
    rainPenalty +
    taste(world, slot, ride);
  return score > 0 ? score : NOT_OFFERED;
}

/** The guest's 0-7 price tolerance at a stall, a stable hash so it does not draw from the shared PRNG. */
function toleranceRoll(world: World, slot: number, ride: number): number {
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x9e3779b1) ^
    Math.imul(world.rides.slotToId[ride] + 1, 0x27d4eb2f) ^
    Math.imul((world.tick >> TASTE_EPOCH_SHIFT) + 1, 0x165667b1);
  return (Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d) >>> 8) % ITEM_TOLERANCE_ROLLS;
}

/** The guest's 0-127 draw for the souvenir mood check, a stable hash like the price tolerance. */
function souvenirRoll(world: World, slot: number, ride: number): number {
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x85ebca6b) ^
    Math.imul(world.rides.slotToId[ride] + 1, 0xc2b2ae35) ^
    Math.imul((world.tick >> TASTE_EPOCH_SHIFT) + 1, 0x27d4eb2f);
  return (Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d) >>> 8) % SOUVENIR_ROLLS;
}

function releaseBalloon(world: World, slot: number): void {
  const g = world.guests.cols;
  g.souvenirs[slot] &= ~Souvenir.Balloon;
  world.balloonReleases.add(g.x[slot], g.y[slot], g.z[slot], world.tick, g.tint[slot] & 7);
  world.visualEvents.emit(world.tick, 'celebrate', g.x[slot], g.y[slot], g.z[slot]);
}

/** Celebratory wave of balloons released by happy balloon-carrying guests on scenario victory. */
export function releaseVictoryBalloons(world: World): number {
  const g = world.guests.cols;
  let released = 0;
  for (let slot = 0; slot < world.guests.count; slot++) {
    if (g.state[slot] === GuestState.Riding) continue;
    if (g.happiness[slot] >= HAPPY_BALLOON_RELEASE && g.souvenirs[slot] & Souvenir.Balloon) {
      releaseBalloon(world, slot);
      released++;
    }
  }
  if (released > 0) {
    const firstSlot = 0;
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'cheer',
      x: g.x[firstSlot],
      y: g.y[firstSlot],
      z: g.z[firstSlot],
      intensity: 100,
    });
  }
  return released;
}

/** One chance per completed ride, keyed by stable guest id and tick like souvenir tastes. */
function maybeReleaseRideBalloon(world: World, slot: number): void {
  const g = world.guests.cols;
  if (
    !(g.souvenirs[slot] & Souvenir.Balloon) ||
    g.happiness[slot] < HAPPY_BALLOON_RELEASE ||
    g.happinessTarget[slot] < DELIGHTED_BALLOON_RELEASE
  )
    return;
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x85ebca6b) ^ Math.imul(world.tick + 1, 0xc2b2ae35);
  const roll = Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d) >>> 8;
  if (roll % RIDE_BALLOON_RELEASE_ROLLS === 0) releaseBalloon(world, slot);
}

function allowsRepeatRide(world: World, slot: number, ride: number): boolean {
  const g = world.guests.cols;
  const r = world.rides.cols;
  if (
    r.excitement[ride] <= 0 ||
    r.intensity[ride] > 1000 ||
    g.happiness[slot] < 180 ||
    g.energy[slot] < 100 ||
    g.nausea[slot] > 160 ||
    g.hunger[slot] < 30 ||
    g.thirst[slot] < 20 ||
    g.toilet[slot] > 170
  )
    return false;
  const roll = world.rng.int(10_000);
  return roll < 4960 || (roll < 7500 && g.ridesTaken[slot] <= 7);
}

/** The walk node the guest stands on: its tile, on the layer whose path is nearest its height. */
function guestNode(world: World, slot: number, tile: number): number {
  return world.map.walkNode(tile, world.guests.cols.z[slot]);
}

const viewingDestination: ViewingDestination = { tile: 0, exhibit: 0, score: 0 };

function chooseAttraction(
  world: World,
  slot: number,
  tile: number,
  includeExhibits = false,
): number {
  let selected = -1;
  let bestScore = 0;
  if (includeExhibits) {
    selectViewingDestination(world, slot, tile, guestNode(world, slot, tile), viewingDestination);
    bestScore = viewingDestination.score;
  }
  let tooIntense = false;
  let tooNauseous = false;
  let full = false;
  let tooExpensive = false;
  for (let ride = 0; ride < world.rides.count; ride++) {
    const score = scoreRide(world, slot, ride);
    if (score === TOO_EXPENSIVE) tooExpensive = true;
    else if (score === TOO_INTENSE) tooIntense = true;
    else if (score === TOO_NAUSEOUS) tooNauseous = true;
    else if (score === LINE_FULL) full = true;
    if (score <= bestScore) continue;
    const approach = approachTile(world, ride);
    if (approach < 0 || !isReachable(world, guestNode(world, slot, tile), approach)) continue;
    bestScore = score;
    selected = ride;
  }
  if (selected < 0) {
    if (includeExhibits && viewingDestination.score > 0)
      aimForViewing(world, slot, viewingDestination);
    else if (tooIntense) recordThought(world, slot, GuestThought.TooIntense);
    else if (tooNauseous) recordThought(world, slot, GuestThought.TooNauseous);
    else if (full) recordThought(world, slot, GuestThought.QueueTooLong);
    else if (tooExpensive) recordThought(world, slot, GuestThought.BadValue);
  }
  return selected;
}

/**
 * Nearest open, affordable, visible and reachable stall that is either of type `want` or, for
 * `'food'`, `'drink'` and `'souvenir'`, sells something of that kind the guest wants (for `item`,
 * that item only); -1 when there is none.
 */
function nearestStall(
  world: World,
  slot: number,
  tile: number,
  want: RideType | 'food' | 'drink' | 'souvenir',
  item?: ShopItem,
): number {
  const r = world.rides.cols;
  const cash = world.guests.cols.cash[slot];
  let selected = -1;
  let best = SIGHT_TILES + 1;
  let overpriced = false;
  for (let ride = 0; ride < world.rides.count; ride++) {
    const type = r.typeId[ride] as RideType;
    const def = RIDE_CATALOG[type];
    if (r.state[ride] !== RideState.Open || r.entrancePlaced[ride] === 0) continue;
    let index = 0;
    if (typeof want === 'number') {
      if (type !== want) continue;
      if (def.items) index = wantedItemIndex(world, slot, ride, undefined, item);
    } else {
      if (!def.items) continue;
      index = wantedItemIndex(world, slot, ride, want, item);
    }
    if (index < 0) continue;
    if (
      want === 'souvenir' &&
      !passesSouvenirRoll(world, slot, def.items![index], souvenirRoll(world, slot, ride))
    )
      continue;
    const fare = guestPriceCents(
      world,
      slot,
      world.rides.slotToId[ride],
      def.items ? itemPriceCents(world, ride, index) : r.price[ride],
      VoucherKind.FreeFoodOrDrink,
    );
    if (fare > cash) continue;
    const bought = def.items?.[index];
    if (
      !(bought !== undefined && ignoresPrice(world, slot, bought)) &&
      !priceIsAcceptable(
        fare,
        maxItemPriceCents(world, ride, world.guests.cols.happiness[slot], index),
      )
    ) {
      overpriced = true;
      continue;
    }
    if (world.rideLines.queued[ride] + world.rideLines.approaching[ride] >= STALL_LINE_LIMIT) {
      continue;
    }
    const service = stallServiceNode(world, ride);
    if (service < 0) continue;
    const distance = tileDistance(world, tile, nodeTile(world, service));
    if (distance >= best || !isReachable(world, guestNode(world, slot, tile), service)) continue;
    best = distance;
    selected = ride;
  }
  if (selected < 0 && overpriced) recordThought(world, slot, GuestThought.BadValue);
  return selected;
}

/** Whether a guest with a few rides behind them fancies a souvenir at this step; a stable hash, not the shared PRNG. */
function feelsLikeSouvenir(world: World, slot: number): boolean {
  if (world.guests.cols.ridesTaken[slot] < SOUVENIR_MIN_RIDES) return false;
  const mix =
    Math.imul(world.guests.slotToId[slot] + 1, 0x7feb352d) ^ Math.imul(world.tick + 1, 0x846ca68b);
  return (Math.imul(mix ^ (mix >>> 16), 0x45d9f3b) >>> 8) % SOUVENIR_URGE_ONE_IN === 0;
}

/** Picks what a wandering guest heads for next: a need first, then an attraction. */
function chooseDestination(world: World, slot: number, tile: number): number {
  const g = world.guests.cols;
  if (isLost(world, slot)) {
    return g.hasMap[slot] === 0
      ? nearestStall(world, slot, tile, RideType.InformationKiosk, ShopItem.Map)
      : -1;
  }
  if (g.toilet[slot] >= TOILET_SEEK) {
    const toilets = nearestStall(world, slot, tile, RideType.Toilets);
    if (toilets >= 0) return toilets;
  }
  if (g.nausea[slot] >= FIRST_AID_SEEK_NAUSEA) {
    const firstAid = nearestStall(world, slot, tile, RideType.FirstAid);
    if (firstAid >= 0) return firstAid;
  }
  if (wantsCashMachine(world, slot)) {
    const machine = nearestStall(world, slot, tile, RideType.CashMachine);
    if (machine >= 0) return machine;
  }
  if (
    world.weather.kind >= WeatherKind.Rain &&
    world.umbrellas[world.guests.slotToId[slot]] === 0
  ) {
    const kiosk = nearestStall(world, slot, tile, RideType.InformationKiosk, ShopItem.Umbrella);
    if (kiosk >= 0) return kiosk;
  }
  const hungry = g.hunger[slot] <= HUNGER_SEEK;
  const thirsty = g.thirst[slot] <= THIRST_SEEK;
  if ((hungry || thirsty) && g.consumableItem[slot] === ShopItem.None) {
    const foodFirst = hungry && (!thirsty || g.hunger[slot] <= g.thirst[slot]);
    const first = foodFirst ? 'food' : 'drink';
    const second = foodFirst ? 'drink' : 'food';
    const stall = nearestStall(world, slot, tile, first);
    if (stall >= 0) return stall;
    if (hungry && thirsty) {
      const other = nearestStall(world, slot, tile, second);
      if (other >= 0) return other;
    }
  }
  if (g.restCooldown[slot] === 0 && wantsRest(world, slot) && seekBench(world, slot, tile))
    return -1;
  if (g.activityTicks[slot] === 0) {
    if (feelsLikeSouvenir(world, slot)) {
      const stall = nearestStall(world, slot, tile, 'souvenir');
      if (stall >= 0) return stall;
    }
    return chooseAttraction(world, slot, tile, world.scenario.zoo?.enabled === true);
  }
  return -1;
}

/** Sets a tired or nauseous guest walking to the nearest reachable bench with a free seat. */
function seekBench(world: World, slot: number, tile: number): boolean {
  const g = world.guests.cols;
  const bench = nearestFreeBench(world, tile, BENCH_SEEK_RADIUS, guestNode(world, slot, tile));
  if (bench < 0) {
    g.restCooldown[slot] = BENCH_RETRY_TICKS;
    return false;
  }
  clearJunctionMemory(world, slot);
  resetWandering(world, slot);
  g.benchGoal[slot] = bench + 1;
  g.patience[slot] = BENCH_APPROACH_PATIENCE;
  return true;
}

function abandonBench(world: World, slot: number): void {
  const g = world.guests.cols;
  g.benchGoal[slot] = 0;
  g.restCooldown[slot] = BENCH_RETRY_TICKS;
}

/**
 * One step of a guest's walk to the bench it chose. The walk ends in a seat, or is dropped when the
 * guest no longer needs rest, the bench fills up or goes away, the way is lost or time runs out.
 */
function walkToBench(world: World, slot: number, tile: number, nav: NavOptions): void {
  const g = world.guests.cols;
  const goal = g.benchGoal[slot] - 1;
  g.patience[slot] = Math.max(0, g.patience[slot] - UPDATE_STRIDE);
  if (!wantsRest(world, slot) || g.patience[slot] === 0 || !benchHasFreeSeat(world, goal))
    return abandonBench(world, slot);
  if (tile === goal && guestNode(world, slot, tile) === tile) {
    if (!beginSitting(world, slot, tile)) abandonBench(world, slot);
    return;
  }
  if (!stepToward(world, slot, tile, goal, nav)) abandonBench(world, slot);
}

function setDestination(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  clearJunctionMemory(world, slot);
  g.targetRide[slot] = world.rides.slotToId[ride];
  g.targetX[slot] = world.rides.cols.entranceX[ride];
  g.targetY[slot] = world.rides.cols.entranceY[ride];
  g.lostCountdown[slot] = RIDE_GOAL_COUNTDOWN;
  resetWandering(world, slot);
  world.rideLines.approaching[ride]++;
}

function clearJunctionMemory(world: World, slot: number): void {
  const g = world.guests.cols;
  g.navGoal[slot] = 0;
  g.pathCursor[slot] = 0;
  g.pathHistory0[slot] = 0;
  g.pathHistory1[slot] = 0;
  g.pathHistory2[slot] = 0;
  g.pathHistory3[slot] = 0;
}

function clearDestination(world: World, slot: number): void {
  world.guests.cols.targetRide[slot] = -1;
  clearJunctionMemory(world, slot);
}

/** Keeps one stable guest at a blocked queue join; later arrivals turn back onto the path. */
function turnAwayFromBlockedQueue(
  world: World,
  slot: number,
  rideId: number,
  joinTile: number,
): void {
  const g = world.guests.cols;
  const guestId = world.guests.slotToId[slot];
  let earlierGuestWaiting = false;
  for (let other = 0; other < world.guests.count; other++) {
    if (
      other === slot ||
      g.state[other] !== GuestState.Wandering ||
      g.targetRide[other] !== rideId ||
      world.guests.slotToId[other]! >= guestId
    )
      continue;
    const otherTile = world.map.index(g.x[other]! >> 8, g.y[other]! >> 8);
    if (otherTile !== joinTile) continue;
    earlierGuestWaiting = true;
    break;
  }
  if (!earlierGuestWaiting) return;
  clearDestination(world, slot);
  g.activityTicks[slot] = Math.max(g.activityTicks[slot]!, 120);
  const heading = g.heading[slot]!;
  const open = world.queues.openTile[world.rides.idToSlot[rideId]!];
  const directionToQueue = directionBetween(world, joinTile, open);
  g.heading[slot] = heading <= 3 ? (heading + 2) & 3 : (directionToQueue + 2) & 3;
  moveAlongHeading(world, slot);
}

/** Prevents an approaching guest from stepping onto an occupied queue join tile. */
function joinTileHasEarlierGuest(world: World, slot: number, tile: number): boolean {
  const g = world.guests.cols;
  const guestId = world.guests.slotToId[slot];
  for (let other = 0; other < world.guests.count; other++) {
    if (
      other === slot ||
      g.state[other] === GuestState.Sitting ||
      world.guests.slotToId[other]! >= guestId
    )
      continue;
    if (world.map.index(g.x[other]! >> 8, g.y[other]! >> 8) === tile) return true;
  }
  return false;
}

/** Steps along the heading; true when the step ends on the next tile centre. */
function moveAlongHeading(world: World, slot: number, speed = GUEST_SPEED): boolean {
  const g = world.guests.cols;
  const heading = g.heading[slot];
  if (heading > 3) {
    if (!atTileCentre(world, slot)) snapToTileCentre(world, slot);
    return false;
  }
  const horizontal = heading === 0 || heading === 2;
  const position = horizontal ? g.x[slot] : g.y[slot];
  const centre = (((position - TILE_CENTRE) >> 8) << 8) + TILE_CENTRE;
  const forward = (horizontal ? DIR_DX[heading] : DIR_DY[heading]) > 0;
  const destination = forward
    ? centre + TILE_UNITS
    : position === centre
      ? centre - TILE_UNITS
      : centre;
  const remaining = destination - position;
  const reach = Math.max(-speed, Math.min(speed, remaining));
  if (horizontal) g.x[slot] += reach;
  else g.y[slot] += reach;
  g.z[slot] = world.map.heightNear(g.x[slot], g.y[slot], g.z[slot]);
  return reach === remaining;
}

/** Walks along the heading; reaching a tile centre lets the guest take in what lies on that tile. */
function walkOn(world: World, slot: number): void {
  const g = world.guests.cols;
  if (moveAlongHeading(world, slot))
    noteTileSights(world, slot, world.map.index(g.x[slot] >> 8, g.y[slot] >> 8));
}

/** A guest with no heading that is not on a tile centre (e.g. from an old save) re-centres. */
function snapToTileCentre(world: World, slot: number): void {
  const g = world.guests.cols;
  placeOnTile(world, slot, g.x[slot] >> 8, g.y[slot] >> 8);
}

function atTileCentre(world: World, slot: number): boolean {
  const g = world.guests.cols;
  return (
    (g.x[slot] & (TILE_UNITS - 1)) === TILE_CENTRE && (g.y[slot] & (TILE_UNITS - 1)) === TILE_CENTRE
  );
}

function placeOnTile(world: World, slot: number, tx: number, ty: number): void {
  const g = world.guests.cols;
  g.x[slot] = tx * TILE_UNITS + TILE_CENTRE;
  g.y[slot] = ty * TILE_UNITS + TILE_CENTRE;
  g.z[slot] = world.map.heightAt(g.x[slot], g.y[slot]);
  g.heading[slot] = HEADING_NONE;
}

/** Leaves the ride through its exit; falls back to the entrance when the exit is off the paths. */
function stepOffRide(world: World, slot: number, ride: number): void {
  const r = world.rides.cols;
  const map = world.map;
  const x = r.exitX[ride];
  const y = r.exitY[ride];
  const rideId = world.rides.slotToId[ride];
  const liftLevel = liftLandingLevel(world, rideId, true);
  const exit =
    liftLevel !== undefined
      ? liftExitPath(world, rideId, ride)
      : r.exitPlaced[ride] === 1
        ? map.pathElement(map.index(x, y), -1)
        : -1;
  if (exit < 0) {
    placeOnTile(world, slot, r.entranceX[ride], r.entranceY[ride]);
    return;
  }
  placeOnTile(world, slot, x, y);
  if (liftLevel !== undefined) {
    const g = world.guests.cols;
    g.z[slot] = map.pathHeightAt(exit, g.x[slot], g.y[slot]);
  }
}

function finishRide(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  if (ride >= 0) {
    const r = world.rides.cols;
    g.lastRide[slot] = world.rides.slotToId[ride];
    g.ridesTaken[slot] = Math.min(0xffff, g.ridesTaken[slot] + 1);
    g.nausea[slot] = Math.min(255, g.nausea[slot] + (r.nausea[ride] >> 4));
    const musicHappiness =
      r.state[ride] === RideState.Open && r.musicStyle[ride] !== 0
        ? rideMusicEffect(r.musicStyle[ride], rideCategory(world, ride)).happiness
        : 0;
    g.happinessTarget[slot] = Math.min(
      255,
      g.happinessTarget[slot] +
        RIDE_HAPPINESS +
        Math.floor(r.excitement[ride] / EXCITEMENT_PER_HAPPINESS) +
        musicHappiness,
    );
    g.energy[slot] = Math.min(ENERGY_MAX, g.energy[slot] + 32);
    stepOffRide(world, slot, ride);
    if (r.state[ride] === RideState.Open) maybeReleaseRideBalloon(world, slot);
  } else if (hasParkEntrance(world)) {
    placeOnTile(world, slot, world.park.entranceX, world.park.entranceY);
  } else {
    beginLeaving(world, slot);
    return;
  }
  recordThought(world, slot, GuestThought.RideEnjoyed);
  clearDestination(world, slot);
  g.activityTicks[slot] = RIDE_COOLDOWN;
  g.state[slot] = GuestState.Wandering;
}

function finishShopping(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  clearDestination(world, slot);
  g.activityTicks[slot] = 0;
  g.state[slot] = GuestState.Wandering;
  if (ride < 0) return;
  const r = world.rides.cols;
  if (RIDE_CATALOG[r.typeId[ride] as RideType].items) {
    const index = chooseStallItem(world, slot, ride);
    if (index < 0) return;
    const voucherUsed = spendVoucher(
      world,
      slot,
      world.rides.slotToId[ride],
      VoucherKind.FreeFoodOrDrink,
    );
    completeSale(
      world,
      slot,
      ride,
      index,
      voucherUsed ? 0 : itemPriceCents(world, ride, index),
      voucherUsed,
    );
    return;
  }
  const voucherUsed = spendVoucher(
    world,
    slot,
    world.rides.slotToId[ride],
    VoucherKind.FreeFoodOrDrink,
  );
  const price = Math.min(voucherUsed ? 0 : r.price[ride], g.cash[slot]);
  g.cash[slot] -= price;
  useFacility(world, slot, ride);
  if (price > 0) {
    earn(world, LedgerCategory.ShopSales, price);
    world.visualEvents.emit(world.tick, 'cash', g.x[slot], g.y[slot], g.z[slot], price);
    addRideIncome(world, ride, price);
  }
  r.guestsServed[ride]++;
  recordRideRiders(world, ride, 1);
}

/** Starts using a stall or facility at its entrance tile. */
function beginShopping(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  g.state[slot] = GuestState.Shopping;
  g.activityTicks[slot] = 0;
  world.rideLines.serving[ride]++;
}

function serviceCapacity(world: World, ride: number): number {
  return RIDE_CATALOG[world.rides.cols.typeId[ride] as RideType].capacity;
}

/** Reaches the entrance tile of the guest's destination: join its queue or start using it. */
function arriveAtDestination(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  clearJunctionMemory(world, slot);
  resetWandering(world, slot);
  const r = world.rides.cols;
  const category = rideCategory(world, ride);
  const rideId = world.rides.slotToId[ride];
  const items = RIDE_CATALOG[r.typeId[ride] as RideType].items;
  const stallIndex = !items || isThrillCategory(category) ? -1 : chooseStallItem(world, slot, ride);
  const item = stallIndex >= 0 ? items![stallIndex] : undefined;
  const price = isThrillCategory(category)
    ? guestRideFare(world, slot, rideId, ticketPriceCents(world, ride))
    : guestPriceCents(
        world,
        slot,
        rideId,
        item === undefined ? r.price[ride] : itemPriceCents(world, ride, stallIndex),
        VoucherKind.FreeFoodOrDrink,
      );
  const lines = world.rideLines;
  if (r.state[ride] !== RideState.Open || price > g.cash[slot] || (items && item === undefined)) {
    clearDestination(world, slot);
    return;
  }
  if (isThrillCategory(category)) {
    if (!priceIsAcceptable(price, maxRidePriceCents(world, ride))) {
      recordThought(world, slot, GuestThought.BadValue);
      clearDestination(world, slot);
      return;
    }
  } else if (price > 0) {
    if (item === undefined || !ignoresPrice(world, slot, item)) {
      const roll = toleranceRoll(world, slot, ride);
      if (
        !acceptsItemPrice(
          price,
          itemValueCents(world, ride, Math.max(0, stallIndex)),
          g.happiness[slot],
          roll,
        )
      ) {
        recordThought(world, slot, GuestThought.BadValue);
        clearDestination(world, slot);
        return;
      }
    }
  }
  if (
    item !== undefined &&
    shopItemDef(item).kind === 'souvenir' &&
    !carriesVoucherFor(world, slot, rideId, VoucherKind.FreeFoodOrDrink) &&
    !passesSouvenirRoll(world, slot, item, souvenirRoll(world, slot, ride))
  ) {
    clearDestination(world, slot);
    return;
  }
  if (isThrillCategory(category)) {
    if (lines.queued[ride] + lines.approaching[ride] > rideQueueCapacity(world, ride)) {
      recordThought(world, slot, GuestThought.QueueTooLong);
      clearDestination(world, slot);
      return;
    }
    g.state[slot] = GuestState.Waiting;
    g.patience[slot] = 0;
    g.queueSeq[slot] = ++r.queueSerial[ride];
    r.queueLength[ride]++;
  } else if (lines.serving[ride] < serviceCapacity(world, ride)) {
    beginShopping(world, slot, ride);
  } else if (lines.queued[ride] + lines.approaching[ride] > STALL_LINE_LIMIT) {
    recordThought(world, slot, GuestThought.QueueTooLong);
    clearDestination(world, slot);
  } else {
    g.state[slot] = GuestState.Waiting;
    g.patience[slot] = QUEUE_PATIENCE;
  }
}

/**
 * Drops out of a line; the guest only complains when it ran out of patience. A guest standing on
 * a queue tile turns around and walks out to the open end.
 */
function leaveQueue(world: World, slot: number, gaveUp: boolean): void {
  const g = world.guests.cols;
  releaseBoardingPlace(world, slot);
  if (gaveUp) {
    recordThought(world, slot, GuestThought.QueueTooLong);
    g.activityTicks[slot] = RIDE_COOLDOWN;
  }
  clearDestination(world, slot);
  const tile = world.map.index(g.x[slot] >> 8, g.y[slot] >> 8);
  g.state[slot] = world.map.isQueue(tile) ? GuestState.Queuing : GuestState.Wandering;
}

/** Ticks a guest in a line waits before giving up: happier guests are more patient. */
function queuePatienceLimit(world: World, slot: number): number {
  return QUEUE_PATIENCE_BASE + world.guests.cols.happiness[slot] * QUEUE_PATIENCE_PER_HAPPINESS;
}

/** A TV on this queue tile or across a clear edge at the same path level. */
function canWatchQueueTv(world: World, slot: number, tile: number): boolean {
  const { map } = world;
  const g = world.guests.cols;
  const path = map.pathElement(tile, -1);
  if (path < 0 || !(map.elFlags[path] & PathFlag.Queue)) return false;
  if (map.pathHeightAt(path, g.x[slot], g.y[slot]) !== g.z[slot]) return false;
  if (map.elData[path] & PATH_QUEUE_TV) return true;
  for (let dir = 0; dir < 4; dir++) {
    const other = map.adjoiningPath(tile, path, dir);
    if (
      other >= 0 &&
      map.elData[other] & PATH_QUEUE_TV &&
      !map.wallAcrossEdge(tile, dir, map.pathEdgeHeight(path, dir))
    )
      return true;
  }
  return false;
}

/** Counts a waiting guest's patience; returns true once it has run out. */
function tickQueuePatience(world: World, slot: number, guestTick: number, tile: number): boolean {
  const g = world.guests.cols;
  const watching = tile >= 0 && canWatchQueueTv(world, slot, tile);
  g.patience[slot] = Math.min(
    0xffff,
    g.patience[slot] + (watching ? UPDATE_STRIDE / 2 : UPDATE_STRIDE),
  );
  if (watching && guestTick > 0 && guestTick % 512 === 0)
    recordThought(world, slot, GuestThought.EnjoyedQueueTv);
  if (g.patience[slot] < QUEUE_GRUMBLE_TICKS) return false;
  if (!watching) recordThought(world, slot, GuestThought.QueuingForAges);
  const decayInterval = watching ? 1024 : 512;
  if (guestTick > 0 && guestTick % decayInterval === 0 && g.happiness[slot] > 0)
    g.happiness[slot]--;
  return g.patience[slot] >= queuePatienceLimit(world, slot);
}

/**
 * Walks a guest standing on a queue tile one step toward the line's open end and out onto the
 * ordinary path. Returns false when no step exists. The guest keeps its state.
 */
function stepOutOfQueue(world: World, slot: number, tile: number, speed = GUEST_SPEED): boolean {
  const g = world.guests.cols;
  const q = world.queues;
  const map = world.map;
  const ride = q.owner[tile];
  const edges = map.pathEdges(tile);
  let dir = -1;
  if (ride >= 0 && q.openTile[ride] === tile) {
    dir = directionBetween(world, tile, q.joinTile[ride]);
  } else {
    for (let d = 0; d < 4 && dir < 0; d++) {
      if (!(edges & (1 << d))) continue;
      const next = map.neighbor(tile, d);
      if (next < 0) continue;
      if (
        ride >= 0 ? q.owner[next] === ride && q.dist[next] === q.dist[tile] + 1 : !map.isQueue(next)
      )
        dir = d;
    }
    for (let d = 0; d < 4 && dir < 0; d++) {
      if (!(edges & (1 << d))) continue;
      const next = map.neighbor(tile, d);
      if (next >= 0 && !map.isQueue(next)) dir = d;
    }
  }
  if (dir < 0) return false;
  g.heading[slot] = dir;
  moveAlongHeading(world, slot, speed);
  return true;
}

/** Steps a guest who is leaving a line outward; it is a walker again once clear of the queue. */
function walkOutOfLine(world: World, slot: number, tile: number): void {
  if (!stepOutOfQueue(world, slot, tile)) world.guests.cols.state[slot] = GuestState.Wandering;
}

/** Joins the line at its open end, behind everyone already in it. */
function joinQueueLine(world: World, slot: number, ride: number): void {
  const g = world.guests.cols;
  const r = world.rides.cols;
  const q = world.queues;
  const rideId = world.rides.slotToId[ride];
  const price = guestRideFare(world, slot, rideId, ticketPriceCents(world, ride));
  const lines = world.rideLines;
  if (r.state[ride] !== RideState.Open || price > g.cash[slot]) {
    clearDestination(world, slot);
    return;
  }
  if (!priceIsAcceptable(price, maxRidePriceCents(world, ride))) {
    recordThought(world, slot, GuestThought.BadValue);
    clearDestination(world, slot);
    return;
  }
  if (lines.queued[ride] + lines.approaching[ride] > rideQueueCapacity(world, ride)) {
    recordThought(world, slot, GuestThought.QueueTooLong);
    clearDestination(world, slot);
    return;
  }
  const open = q.openTile[ride];
  if (open < 0) return;
  if (queueEntryBlocked(world, ride)) {
    turnAwayFromBlockedQueue(world, slot, rideId, q.joinTile[ride]);
    return;
  }
  g.state[slot] = GuestState.Queuing;
  clearJunctionMemory(world, slot);
  g.patience[slot] = 0;
  g.queueSeq[slot] = ++r.queueSerial[ride];
  g.heading[slot] = directionBetween(world, q.joinTile[ride], open);
  lines.approaching[ride]--;
  lines.queued[ride]++;
  g.x[slot] = (q.joinTile[ride] % world.map.width) * TILE_UNITS + TILE_CENTRE;
  g.y[slot] = Math.floor(q.joinTile[ride] / world.map.width) * TILE_UNITS + TILE_CENTRE;
  noteQueueJoin(world, ride, slot, (q.dist[open] + 1) * TILE_UNITS);
  stepAlongQueueLine(world, slot, ride, 0);
}

const linePoint = { x: 0, y: 0 };

/**
 * Walks a guest down its line toward `goal` (a line coordinate), one step at most. Returns true
 * once the guest stands at `goal`.
 */
function stepAlongQueueLine(world: World, slot: number, ride: number, goal: number): boolean {
  const g = world.guests.cols;
  const map = world.map;
  const s = queueLineCoord(world, ride, g.x[slot], g.y[slot]);
  if (s <= goal) return s === goal;
  const to = Math.max(goal, s - GUEST_SPEED);
  g.heading[slot] = queueLinePoint(
    world,
    ride,
    map.index(g.x[slot] >> 8, g.y[slot] >> 8),
    to,
    linePoint,
  );
  g.x[slot] = linePoint.x;
  g.y[slot] = linePoint.y;
  g.z[slot] = map.heightAt(linePoint.x, linePoint.y);
  return to === goal;
}

/** Walks a guest one step toward one spacing behind the guest ahead; true once it stands there. */
function followQueueLine(world: World, slot: number, ride: number): boolean {
  const q = world.queues;
  if (q.lineGuest[slot] !== world.guests.slotToId[slot]) return false;
  const ahead = q.lineAhead[slot];
  return stepAlongQueueLine(world, slot, ride, ahead < 0 ? 0 : ahead + QUEUE_SPACING);
}

/**
 * One update of a guest in a line: walk down the chain until one spacing behind the guest ahead,
 * and join the loading group once at the front.
 */
function updateQueuing(world: World, slot: number, guestTick: number): void {
  const g = world.guests.cols;
  const q = world.queues;
  const map = world.map;
  const inbound = g.targetRide[slot] >= 0;
  const ride = inbound ? targetRideSlot(world, slot) : -1;
  const tile = map.index(g.x[slot] >> 8, g.y[slot] >> 8);
  const onLine =
    ride >= 0 && (q.owner[tile] === ride || (tile === q.joinTile[ride] && q.hasQueue[ride] === 1));
  const activeLine = onLine && world.rides.cols.state[ride] === RideState.Open;
  const gaveUp = ride >= 0 && tickQueuePatience(world, slot, guestTick, activeLine ? tile : -1);
  if (!activeLine || gaveUp) {
    if (gaveUp) leaveQueue(world, slot, true);
    else clearDestination(world, slot);
    if (!map.isQueue(tile)) {
      g.state[slot] = GuestState.Wandering;
      return;
    }
    if (!atTileCentre(world, slot)) {
      g.heading[slot] = queueSegmentHeading(world, g.x[slot], g.y[slot]);
      moveAlongHeading(world, slot);
      return;
    }
    walkOutOfLine(world, slot, tile);
    return;
  }
  if (!followQueueLine(world, slot, ride)) return;
  const platform = Math.max(1, world.rides.cols.capacity[ride]);
  if (q.lineRank[slot] < platform) {
    g.state[slot] = GuestState.Waiting;
    world.rides.cols.queueLength[ride]++;
  }
}

function ageNeeds(world: World, slot: number): void {
  const g = world.guests.cols;
  g.hunger[slot] = Math.max(0, g.hunger[slot] - 2);
  if (world.weather.temperature >= 21) g.thirst[slot] = Math.max(0, g.thirst[slot] - 1);
  g.toilet[slot] = Math.min(255, g.toilet[slot] + 1);
  g.nausea[slot] = Math.max(0, g.nausea[slot] - 2);
}

/** Picks one of the needs a guest currently feels and records it, as the original game does. */
function thinkAboutNeeds(world: World, slot: number): void {
  const g = world.guests.cols;
  const felt: GuestThought[] = [];
  if (g.energy[slot] <= TIRED_ENERGY && g.happiness[slot] < TIRED_HAPPINESS_CEILING)
    felt.push(GuestThought.Tired);
  if (g.hunger[slot] <= HUNGER_THOUGHT) felt.push(GuestThought.Hungry);
  if (g.thirst[slot] <= THIRST_THOUGHT) felt.push(GuestThought.Thirsty);
  if (g.toilet[slot] >= TOILET_THOUGHT) felt.push(GuestThought.NeedsToilet);
  if (g.cash[slot] < STAY_CASH && g.happiness[slot] >= 105 && g.energy[slot] >= TIRED_ENERGY)
    felt.push(GuestThought.OutOfMoney);
  if (felt.length > 0) recordThought(world, slot, felt[world.rng.int(felt.length)]);
}

/** The junction memory of the guest being stepped, loaded from and saved back to its columns. */
const memory = createJunctionMemory();

// Navigation occasionally breaks ties. Viewing routes use a per-step hash to avoid changing the
// random stream used by arrivals, weather, ride behavior and the rest of the simulation.
let viewingDirectionSeed = 0;
const viewingNavigation = { int: (count: number) => viewingDirectionSeed % count };

/** Walks one step toward `target` (or wanders when negative). Returns false if no step exists. */
function stepToward(
  world: World,
  slot: number,
  tile: number,
  target: number,
  nav: NavOptions,
  rng: Pick<World['rng'], 'int'> = world.rng,
): boolean {
  const g = world.guests.cols;
  nav.fromDir = g.heading[slot] > 3 ? DIR_NONE : g.heading[slot];
  applyGuestBudget(world, slot, nav);
  nav.memory = target >= 0 ? memory : null;
  if (target >= 0) {
    memory.goal = g.navGoal[slot];
    memory.cursor = g.pathCursor[slot];
    memory.slots[0] = g.pathHistory0[slot];
    memory.slots[1] = g.pathHistory1[slot];
    memory.slots[2] = g.pathHistory2[slot];
    memory.slots[3] = g.pathHistory3[slot];
  }
  const dir = nextDirection(world, guestNode(world, slot, tile), target, rng, nav);
  if (target >= 0) {
    g.navGoal[slot] = memory.goal;
    g.pathCursor[slot] = memory.cursor;
    g.pathHistory0[slot] = memory.slots[0];
    g.pathHistory1[slot] = memory.slots[1];
    g.pathHistory2[slot] = memory.slots[2];
    g.pathHistory3[slot] = memory.slots[3];
  }
  if (dir === DIR_NONE) return false;
  g.heading[slot] = dir;
  walkOn(world, slot);
  return true;
}

function walkToViewing(world: World, slot: number, tile: number, nav: NavOptions): boolean {
  const g = world.guests.cols;
  const target = approachViewing(world, slot, guestNode(world, slot, tile));
  if (target < 0) return false;
  if (g.state[slot] === GuestState.Viewing) return true;
  viewingDirectionSeed = viewingRoll(world, slot, g.viewingExhibit[slot], world.tick);
  if (stepToward(world, slot, tile, target, nav, viewingNavigation)) return true;
  abortViewing(world, slot);
  return false;
}

/**
 * Checks run each time a guest reaches a tile centre: feeling lost after a long aimless walk,
 * giving up on a ride it cannot find, and failing to find the way out.
 */
function checkWayfinding(world: World, slot: number): void {
  checkWanderedLost(world, slot);
  if (checkCantFindRide(world, slot)) clearDestination(world, slot);
  checkCantFindExit(world, slot);
}

/**
 * Idle check for a wandering guest. One who has gone five periods without a visit and has no
 * attraction to choose is bored and leaves; otherwise a guest short of energy, happiness or cash leaves
 * on about one check in twenty.
 */
function decideToLeave(world: World, slot: number): boolean {
  const g = world.guests.cols;
  if (g.state[slot] !== GuestState.Wandering || g.viewingGoal[slot] > 0) return false;
  if (
    g.ridesTaken[slot] === 0 &&
    g.exhibitsSeen[slot] === 0 &&
    g.visitTicks[slot] >= LEAVE_CHECK_TICKS
  ) {
    const tile = world.map.index(g.x[slot] >> 8, g.y[slot] >> 8);
    const firstRide =
      g.targetRide[slot] >= 0
        ? g.targetRide[slot]
        : chooseAttraction(world, slot, tile, world.scenario.zoo?.enabled === true);
    if (g.viewingGoal[slot] > 0) return false;
    if (firstRide < 0) {
      g.happinessTarget[slot] = Math.max(0, g.happinessTarget[slot] - 128);
      startLeaving(world, slot);
      return true;
    }
    if (g.targetRide[slot] < 0) setDestination(world, slot, firstRide);
    return false;
  }
  const settled =
    g.energy[slot] >= STAY_ENERGY &&
    g.happiness[slot] >= STAY_HAPPINESS &&
    g.cash[slot] >= STAY_CASH;
  if (settled || world.rng.int(65_536) >= LEAVE_CHANCE) return false;
  startLeaving(world, slot);
  return true;
}

function startLeaving(world: World, slot: number): void {
  beginLeaving(world, slot);
  recordThought(world, slot, GuestThought.Leaving);
}

/** Heads for the exit; a guest that was not already leaving starts its search for the gate afresh. */
function beginLeaving(world: World, slot: number): void {
  const g = world.guests.cols;
  if (g.state[slot] !== GuestState.Leaving) g.lostCountdown[slot] = LEAVING_COUNTDOWN;
  g.state[slot] = GuestState.Leaving;
  clearDestination(world, slot);
  if (g.viewingGoal[slot] > 0) clearViewingGoal(world, slot);
}

function fleeAnimal(world: World, slot: number, animal: number): void {
  const { map, guests, animals } = world;
  const g = guests.cols;
  const a = animals.cols;
  const tile = map.index(g.x[slot] >> 8, g.y[slot] >> 8);
  startleGuest(world, slot);
  if (g.viewingGoal[slot] > 0) abortViewing(world, slot);
  if (g.state[slot] === GuestState.Sitting) {
    releaseSeat(world, slot);
    snapToTileCentre(world, slot);
  }
  g.benchGoal[slot] = 0;
  g.activityTicks[slot] = RIDE_COOLDOWN;
  if (g.state[slot] !== GuestState.Leaving) {
    if (g.state[slot] === GuestState.Waiting || g.state[slot] === GuestState.Queuing) {
      leaveQueue(world, slot, false);
    } else {
      clearDestination(world, slot);
      g.state[slot] = GuestState.Wandering;
    }
  }

  const x = g.x[slot];
  const y = g.y[slot];
  const ax = a.x[animal];
  const ay = a.y[animal];
  if (!atTileCentre(world, slot)) {
    const heading = g.heading[slot];
    if (heading < 4 && (x - ax) * DIR_DX[heading] + (y - ay) * DIR_DY[heading] < 0) {
      g.heading[slot] = (heading + 2) & 3;
    }
    moveAlongHeading(world, slot, FLEE_SPEED);
    return;
  }

  const node = guestNode(world, slot, tile);
  if (node === tile && map.isQueue(tile) && stepOutOfQueue(world, slot, tile, FLEE_SPEED)) return;
  const mask = map.edgeMask(node);
  let best = animalDistance(x, y, ax, ay);
  let heading = HEADING_NONE;
  for (let dir = 0; dir < 4; dir++) {
    if (!(mask & (1 << dir))) continue;
    const distance = animalDistance(
      x + DIR_DX[dir] * TILE_UNITS,
      y + DIR_DY[dir] * TILE_UNITS,
      ax,
      ay,
    );
    if (distance > best) {
      heading = dir;
      best = distance;
    }
  }
  g.heading[slot] = heading;
  if (heading < 4) moveAlongHeading(world, slot, FLEE_SPEED);
}

/** Returns true when the guest has left the park and should be despawned. */
function updateGuest(
  world: World,
  slot: number,
  nav: NavOptions,
  escapedAnimals: EscapedAnimals,
): boolean {
  const g = world.guests.cols;
  if (g.state[slot] === GuestState.Drowning) {
    return updateDrowningGuest(world, slot);
  }
  if (
    g.state[slot] !== GuestState.Riding &&
    g.state[slot] !== GuestState.Queuing &&
    g.state[slot] !== GuestState.Waiting
  ) {
    const tx = g.x[slot] >> 8;
    const ty = g.y[slot] >> 8;
    if (world.map.inBounds(tx, ty)) {
      const tile = world.map.index(tx, ty);
      const waterLevel = world.map.waterLevel[tile]!;
      if (waterLevel > world.map.heights[tile]! && g.z[slot] < waterLevel * Z_STEP) {
        startDrowning(world, slot, waterLevel * Z_STEP);
        return false;
      }
    }
  }
  updateGuestSurroundings(world, slot);
  tickLost(world, slot, UPDATE_STRIDE);
  g.visitTicks[slot] = Math.min(0x7fffffff, g.visitTicks[slot] + UPDATE_STRIDE);
  if (escapedAnimals.count > 0) {
    const threat = escapedAnimals.nearby(world, slot);
    if (threat >= 0) {
      fleeAnimal(world, slot, threat);
      return false;
    }
  }
  const guestTick = world.tick + world.guests.slotToId[slot];
  if (guestTick > 0 && guestTick % NEED_DECAY_TICKS === 0) {
    ageNeeds(world, slot);
  }
  const state = g.state[slot];
  if (
    g.consumableItem[slot] !== ShopItem.None &&
    (state === GuestState.Wandering ||
      state === GuestState.Sitting ||
      state === GuestState.Viewing ||
      state === GuestState.Leaving)
  )
    consumeHeldItem(world, slot, UPDATE_STRIDE);
  if (guestTick > 0 && guestTick % IDLE_MOTIVE_TICKS === 0) {
    g.energy[slot] = Math.max(ENERGY_MIN, g.energy[slot] - 1);
    g.happinessTarget[slot] = Math.max(
      0,
      g.happinessTarget[slot] +
        (g.happinessTarget[slot] < 127 ? 1 : g.happinessTarget[slot] > 127 ? -1 : 0) -
        (g.energy[slot] <= 50 ? 2 : 0) -
        (g.hunger[slot] < 10 ? 1 : 0) -
        (g.thirst[slot] < 10 ? 1 : 0) -
        (g.toilet[slot] >= 195 ? 1 : 0),
    );
    g.happiness[slot] += Math.max(-4, Math.min(4, g.happinessTarget[slot] - g.happiness[slot]));
    if (decideToLeave(world, slot)) return false;
  }
  if (guestTick > 0 && guestTick % THOUGHT_TICKS === 0) thinkAboutNeeds(world, slot);
  if (
    world.weather.kind >= WeatherKind.Rain &&
    world.umbrellas[world.guests.slotToId[slot]] === 0 &&
    state === GuestState.Wandering
  ) {
    const guestX = g.x[slot] >> 8;
    const guestY = g.y[slot] >> 8;
    for (let ride = 0; ride < world.rides.count; ride++) {
      if (
        world.rides.cols.state[ride] !== RideState.Open ||
        world.rides.cols.entrancePlaced[ride] === 0 ||
        Math.abs(world.rides.cols.entranceX[ride] - guestX) > 1 ||
        Math.abs(world.rides.cols.entranceY[ride] - guestY) > 1 ||
        guestNode(world, slot, world.map.index(guestX, guestY)) !== stallServiceNode(world, ride)
      )
        continue;
      const index = wantedItemIndex(world, slot, ride, undefined, ShopItem.Umbrella);
      if (index < 0) continue;
      const price = itemPriceCents(world, ride, index);
      if (price <= g.cash[slot]) {
        completeSale(world, slot, ride, index, price, false);
        break;
      }
    }
  }
  if (state === GuestState.Riding) {
    const ride = targetRideSlot(world, slot);
    if (ride < 0 || tripFinished(world.rides.cols.cyclesCompleted[ride], g.activityTicks[slot])) {
      finishRide(world, slot, ride);
    }
    return false;
  }

  if (state === GuestState.Shopping) {
    const ride = targetRideSlot(world, slot);
    g.activityTicks[slot] += UPDATE_STRIDE;
    const duration =
      ride < 0 ? 0 : RIDE_CATALOG[world.rides.cols.typeId[ride] as RideType].runTicks;
    if (g.activityTicks[slot] >= duration) finishShopping(world, slot, ride);
    return false;
  }

  if (state === GuestState.Sitting) {
    updateSitting(world, slot, guestTick);
    return false;
  }

  if (state === GuestState.Waiting) {
    const ride = targetRideSlot(world, slot);
    if (ride < 0 || world.rides.cols.state[ride] !== RideState.Open) {
      leaveQueue(world, slot, false);
    } else if (hasQueueLine(world, ride)) {
      const tile = world.map.index(g.x[slot] >> 8, g.y[slot] >> 8);
      if (tickQueuePatience(world, slot, guestTick, tile)) leaveQueue(world, slot, true);
      else followQueueLine(world, slot, ride);
    } else if (isThrillCategory(rideCategory(world, ride))) {
      g.patience[slot] = Math.min(0xffff, g.patience[slot] + UPDATE_STRIDE);
      if (
        g.happiness[slot] <= 65 &&
        g.patience[slot] >= QUEUE_BALK_TICKS &&
        guestTick % NEED_DECAY_TICKS === 0 &&
        world.rng.int(10_000) < 330
      ) {
        leaveQueue(world, slot, true);
      }
    } else {
      g.patience[slot] = Math.max(0, g.patience[slot] - UPDATE_STRIDE);
      if (g.patience[slot] === 0) {
        leaveQueue(world, slot, true);
      } else if (world.rideLines.serving[ride] < serviceCapacity(world, ride)) {
        beginShopping(world, slot, ride);
      }
    }
    return false;
  }

  if (state === GuestState.Queuing) {
    updateQueuing(world, slot, guestTick);
    return false;
  }

  const map = world.map;
  const tile = map.index(g.x[slot] >> 8, g.y[slot] >> 8);
  if (state === GuestState.Viewing) {
    updateViewing(world, slot, guestNode(world, slot, tile));
    return false;
  }

  if (state === GuestState.Leaving) {
    if (!atTileCentre(world, slot)) {
      walkOn(world, slot);
      return false;
    }
    checkWayfinding(world, slot);
    const gate = parkEntranceTile(world);
    if (gate < 0) return true;
    if (tile === gate) {
      if (g.happiness[slot] >= HAPPY_BALLOON_RELEASE && g.souvenirs[slot] & Souvenir.Balloon)
        releaseBalloon(world, slot);
      return true;
    }
    if (
      map.isQueue(tile) &&
      guestNode(world, slot, tile) === tile &&
      stepOutOfQueue(world, slot, tile)
    )
      return false;
    if (!stepToward(world, slot, tile, gate, nav)) stepToward(world, slot, tile, -1, nav);
    return false;
  }

  if (g.activityTicks[slot] > 0)
    g.activityTicks[slot] = Math.max(0, g.activityTicks[slot] - UPDATE_STRIDE);
  if (g.restCooldown[slot] > 0)
    g.restCooldown[slot] = Math.max(0, g.restCooldown[slot] - UPDATE_STRIDE);

  if (world.scenario.zoo?.enabled) {
    if (g.viewingCooldown[slot] > 0)
      g.viewingCooldown[slot] = Math.max(0, g.viewingCooldown[slot] - UPDATE_STRIDE);
    if (g.viewingGoal[slot] > 0)
      g.viewingTicks[slot] = Math.max(0, g.viewingTicks[slot] - UPDATE_STRIDE);
  }

  if (!atTileCentre(world, slot)) {
    walkOn(world, slot);
    return false;
  }

  if (g.viewingGoal[slot] > 0 && walkToViewing(world, slot, tile, nav)) return false;

  if (g.container[slot] !== Container.None && useBin(world, g.x[slot] >> 8, g.y[slot] >> 8))
    g.container[slot] = Container.None;

  if (
    g.restCooldown[slot] === 0 &&
    wantsRest(world, slot) &&
    guestNode(world, slot, tile) === tile &&
    beginSitting(world, slot, tile)
  ) {
    return false;
  }
  if (g.benchGoal[slot] > 0) {
    walkToBench(world, slot, tile, nav);
    return false;
  }
  checkWayfinding(world, slot);
  let ride = targetRideSlot(world, slot);
  if (g.targetRide[slot] >= 0 && (ride < 0 || world.rides.cols.state[ride] !== RideState.Open)) {
    clearDestination(world, slot);
    ride = -1;
  }
  if (ride < 0) {
    ride = chooseDestination(world, slot, tile);
    if (ride >= 0) setDestination(world, slot, ride);
    else if (g.viewingGoal[slot] > 0 && walkToViewing(world, slot, tile, nav)) return false;
    else if (g.benchGoal[slot] > 0) {
      walkToBench(world, slot, tile, nav);
      return false;
    }
  }

  if (ride >= 0) {
    const approach = approachTile(world, ride);
    const here = isShopCategory(rideCategory(world, ride)) ? guestNode(world, slot, tile) : tile;
    if (here === approach) {
      if (hasQueueLine(world, ride)) joinQueueLine(world, slot, ride);
      else arriveAtDestination(world, slot, ride);
      return false;
    }
    if (
      hasQueueLine(world, ride) &&
      approach === world.queues.joinTile[ride] &&
      queueEntryBlocked(world, ride) &&
      joinTileHasEarlierGuest(world, slot, approach)
    )
      return false;
    if (approach >= 0 && stepToward(world, slot, tile, approach, nav)) return false;
    clearDestination(world, slot);
  }
  if (
    map.isQueue(tile) &&
    guestNode(world, slot, tile) === tile &&
    stepOutOfQueue(world, slot, tile)
  )
    return false;
  if (noteStranded(world, slot, tile)) return true;
  stepToward(world, slot, tile, -1, nav);
  return false;
}

/** Admits one guest through the gate, charging the entrance fee less any voucher. */
function spawnArrival(
  world: World,
  entranceFee: number,
  voucher: { kind: VoucherKind; target: number },
  targetRide = -1,
  rng?: Prng,
  wildlife = false,
): void {
  if (world.guests.count >= world.guests.capacity) return;
  if (!spawnGuest(world, rng)) return;
  const slot = world.guests.count - 1;
  const guest = world.guests.cols;
  const fee = Math.min(gateFeeAfterVoucher(voucher.kind, entranceFee), guest.cash[slot]);
  if (fee > 0) {
    guest.cash[slot] -= fee;
    earn(world, LedgerCategory.Admission, fee);
    cashAtTile(world, world.park.entranceX, world.park.entranceY, fee);
  }
  if (voucher.kind !== VoucherKind.None && !isEntryVoucher(voucher.kind) && voucher.target >= 0) {
    guest.voucherKind[slot] = voucher.kind;
    guest.voucherTarget[slot] = voucher.target;
  }
  if (targetRide >= 0 && world.rides.isAlive(targetRide)) {
    const targetSlot = world.rides.idToSlot[targetRide];
    if (world.rides.cols.state[targetSlot] === RideState.Open)
      setDestination(world, slot, targetSlot);
  } else if (wildlife) {
    const tile = world.map.index(guest.x[slot] >> 8, guest.y[slot] >> 8);
    selectViewingDestination(world, slot, tile, guestNode(world, slot, tile), viewingDestination);
    if (viewingDestination.score > 0) aimForViewing(world, slot, viewingDestination);
  }
}

export function createGuestSystem(admissionProvider?: GuestAdmissionProvider): System {
  const nav: NavOptions = { ...DEFAULT_GUEST_OPTS };
  const escapedAnimals = new EscapedAnimals();
  const campaignRng = new Prng(0);
  const voucher = { kind: VoucherKind.None, target: -1 };
  return {
    name: 'guests',
    update(world) {
      refreshQueueIndex(world);
      recountRideLines(world);
      updateQueueLines(world);
      if (hasParkEntrance(world)) {
        const admission = admissionProvider?.(world);
        const fee = admission?.entranceFee ?? gateAdmissionCents(world);
        const probability =
          admission?.generationProbability ?? world.economy.guestGeneration.probability;
        if (world.rng.int(GENERATION_ROLL_RANGE) < probability) {
          spawnArrival(world, fee, NO_VOUCHER);
        }
        if (admission) {
          const campaign = admission.campaign;
          if (campaign) {
            const seed = campaignSeed(world, 0);
            if (seed >>> 16 < campaign.probability) {
              campaignRng.seed(seed);
              spawnArrival(world, fee, campaign.voucher, campaign.targetRide, campaignRng);
            }
          }
        } else {
          const campaigns = world.economy.activeCampaigns;
          for (let i = 0; i < campaigns.length && world.guests.count < world.guests.capacity; i++) {
            const active = campaigns[i];
            if (active.weeksLeft === 1 && world.tick >= active.nextChargeTick) continue;
            const odds = campaignGenerationProbability(world, active);
            const seed = campaignSeed(world, active.id);
            if (seed >>> 16 >= odds) continue;
            campaignRng.seed(seed);
            voucher.kind = CAMPAIGNS[active.id].voucher;
            voucher.target = active.targetId;
            spawnArrival(
              world,
              fee,
              voucher,
              active.targetId,
              campaignRng,
              active.id === ZOO_CAMPAIGN_ID,
            );
          }
        }
      }
      escapedAnimals.refresh(world);
      for (let slot = 0; slot < world.guests.count;) {
        if ((world.tick + world.guests.slotToId[slot]) % UPDATE_STRIDE === 0) {
          if (updateGuest(world, slot, nav, escapedAnimals)) {
            world.guests.despawnSlot(slot);
            continue;
          }
        }
        slot++;
      }
    },
  };
}

export const guestSystem = createGuestSystem();
