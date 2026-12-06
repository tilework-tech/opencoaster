import type { World } from '../core/world';
import { TILE_UNITS } from '../core/constants';
import { spawnPoints } from './park';

export const enum GuestState {
  Wandering = 0,
  Queuing = 1,
  Riding = 2,
  Leaving = 3,
  /** Using a stall or toilets at its entrance tile. */
  Shopping = 4,
  /** At the head of a ride queue, counted in the ride's `queueLength`. */
  Waiting = 5,
  /** Walking to, resting on, or rising from a bench seat; see `benches.ts`. */
  Sitting = 6,
  Viewing = 7,
  /** Dropped into or submerged by water; flailing at the surface until rescued or drowned. */
  Drowning = 8,
}

/** Ticks between a guest's updates: each guest is updated on every fourth tick. */
export const GUEST_UPDATE_STRIDE = 4;

/** `heading` value while a guest has not yet moved (or has just been placed). */
export const HEADING_NONE = 4;

export const enum GuestThought {
  None = 0,
  Hungry = 1,
  Thirsty = 2,
  NeedsToilet = 3,
  TooNauseous = 4,
  TooIntense = 5,
  RideEnjoyed = 6,
  QueueTooLong = 7,
  Leaving = 8,
  Lost = 9,
  Scenery = 10,
  VeryClean = 11,
  QueuingForAges = 12,
  Tired = 13,
  OutOfMoney = 14,
  BadValue = 15,
  BadLitter = 16,
  PathDisgusting = 17,
  Vandalism = 18,
  CantFindRide = 19,
  CantFindExit = 20,
  EnjoyedAnimals = 21,
  ConcernedForAnimals = 22,
  FrightenedByAnimal = 23,
  BoughtRidePhoto = 24,
  SawAnimalPlay = 25,
  EnjoyedQueueTv = 26,
  WalkThroughCloseEncounter = 27,
  EnjoyedKeeperTalk = 28,
  AquariumGlassView = 29,
  SawDolphinJump = 30,
  AquariumOrcaGlass = 31,
  AquariumBridgeView = 32,
  MurkyAquarium = 33,
  AviaryBirdOverhead = 34,
  AdmiredPeafowlPlumage = 35,
  SplashZoneSoaked = 36,
  MarineShowOrcaJump = 37,
  MarineShowDolphinLeap = 38,
  MarineShowLoved = 39,
}

export const GUEST_ZOO_SCHEMA = {
  /** Ground path tile plus one, or zero when no exhibit visit is in progress. */
  viewingGoal: Int32Array,
  viewingExhibit: Uint16Array,
  /** Remaining approach or watching time. Watching uses bit 15 to remember visible play. */
  viewingTicks: Uint16Array,
  viewingCooldown: Uint16Array,
  exhibitsSeen: Uint16Array,
  education: Uint8Array,
  lastExhibit: Uint16Array,
} as const;

export const GUEST_CONSUMPTION_SCHEMA = {
  /** ShopItem being consumed or waiting for its packaging to be discarded. */
  consumableItem: Uint8Array,
  /** Remaining consumption time. Zero with an item means only the packaging remains. */
  consumableTicks: Uint16Array,
} as const;

/** Guest columns. Needs and preferences use 0..255; money is integer cents. */
export const GUEST_SCHEMA = {
  x: Int32Array,
  y: Int32Array,
  z: Int32Array,
  targetX: Int16Array,
  targetY: Int16Array,
  targetRide: Int32Array,
  state: Uint8Array,
  /** Last walking direction (0..3, see pathfinding/directions) or HEADING_NONE. */
  heading: Uint8Array,
  tint: Uint8Array,
  happiness: Uint8Array,
  hunger: Uint8Array,
  thirst: Uint8Array,
  toilet: Uint8Array,
  nausea: Uint8Array,
  nauseaTolerance: Uint8Array,
  preferredIntensity: Uint8Array,
  energy: Uint8Array,
  cash: Int32Array,
  patience: Uint16Array,
  activityTicks: Uint16Array,
  thoughtCursor: Uint8Array,
  thought0: Uint8Array,
  thought1: Uint8Array,
  thought2: Uint8Array,
  thought3: Uint8Array,
  /** Tile centres walked since the guest last had somewhere to be, counted for the lost thought. */
  wanderSteps: Uint16Array,
  /** Tile (plus one; 0 = none) the guest's junction memory belongs to. */
  navGoal: Int32Array,
  /** Slot of the junction memory the next new junction is written to. */
  pathCursor: Uint16Array,
  /** Footpath visits to tiles cut off from the gate. */
  navSteps: Uint16Array,
  /** Ticks left of being lost: the guest wanders and looks for an information kiosk. */
  lostTicks: Uint16Array,
  /** 1 once the guest owns a park map. */
  hasMap: Uint8Array,
  /** Total ticks spent in the park. */
  visitTicks: Uint32Array,
  ridesTaken: Uint16Array,
  lastRide: Int32Array,
  /** Cursor for the next write in the guest's recent ride history. */
  rideHistoryCursor: Uint8Array,
  rideHistory0: Int32Array,
  rideHistory1: Int32Array,
  rideHistory2: Int32Array,
  rideHistory3: Int32Array,
  /** Ticks since this guest last saw litter or vomit. */
  litterMemory: Uint16Array,
  /** Ticks remaining before this guest stops being angry. */
  angriness: Uint16Array,
  /** `VoucherKind` of the voucher the guest carries; zero when it carries none. */
  voucherKind: Uint8Array,
  /** Ride or stall the carried voucher names, or -1. */
  voucherTarget: Int32Array,
  /** Position in the ride's queue order: the ride's serial when the guest joined its line. */
  queueSeq: Uint32Array,
  happinessTarget: Uint8Array,
  /**
   * What the guest has seen on recent path tiles, one byte each: litter on the last three tiles
   * (two bits each, with a two-bit recall timer on top), the same for vomit, and vandalised tiles
   * among the last six (one bit each, with a two-bit complaint cooldown on top).
   */
  sightMemory: Uint32Array,
  /** Bench seat code (`seatCode` in benches.ts) while the guest holds a seat; 0 otherwise. */
  seat: Uint8Array,
  /** Tile (plus one; 0 = none) of the bench the guest is walking to for a rest. */
  benchGoal: Int32Array,
  /** Ticks before the guest looks for a bench again after resting or finding none. */
  restCooldown: Uint16Array,
  /** `Souvenir` bits for the balloon, hat and T-shirt the guest carries. */
  souvenirs: Uint8Array,
  /** Empty `Container` carried by a guest loaded from an older park. */
  container: Uint8Array,
  /**
   * Tiles left before the guest gives up: 200 while it heads for a ride, 254 once it is leaving
   * the park (and 90 again each time that runs out).
   */
  lostCountdown: Uint8Array,
  /** The last four junctions passed on the way to `navGoal`, each with the exits not yet tried. */
  pathHistory0: Int32Array,
  pathHistory1: Int32Array,
  pathHistory2: Int32Array,
  pathHistory3: Int32Array,
  ...GUEST_ZOO_SCHEMA,
  ...GUEST_CONSUMPTION_SCHEMA,
} as const;

/** Guest columns added for stall items in save version 37. */
export const GUEST_ITEM_COLUMNS = ['souvenirs', 'container'] as const;

export const enum Souvenir {
  Balloon = 1,
  Hat = 2,
  TShirt = 4,
  Sunglasses = 8,
  CuddlyToy = 16,
  OnRidePhoto = 32,
  DeluxeRidePhoto = 64,
}

/** Guest columns added in save version 32. */
export const GUEST_SIGHT_COLUMNS = ['sightMemory'] as const;

/** Guest columns added in save version 35. */
export const GUEST_REST_COLUMNS = ['seat', 'benchGoal', 'restCooldown'] as const;

export function recordRideHistory(w: World, slot: number, rideId: number): void {
  const guests = w.guests.cols;
  const cursor = guests.rideHistoryCursor[slot] & 3;
  if (cursor === 0) guests.rideHistory0[slot] = rideId;
  else if (cursor === 1) guests.rideHistory1[slot] = rideId;
  else if (cursor === 2) guests.rideHistory2[slot] = rideId;
  else guests.rideHistory3[slot] = rideId;
  guests.rideHistoryCursor[slot] = (cursor + 1) & 3;
}

const thoughtScratch = new Uint8Array(5);

/** Records a thought as the newest; a thought already in the list moves to the front instead of repeating. */
export function recordThought(w: World, slot: number, thought: GuestThought): void {
  if (thought === GuestThought.None) return;
  const g = w.guests.cols;
  const cursor = g.thoughtCursor[slot] & 3;
  let length = 0;
  for (let i = 0; i < 4; i++) {
    const position = (cursor + i) & 3;
    const value =
      position === 0
        ? g.thought0[slot]
        : position === 1
          ? g.thought1[slot]
          : position === 2
            ? g.thought2[slot]
            : g.thought3[slot];
    if (value !== GuestThought.None && value !== thought) thoughtScratch[length++] = value;
  }
  thoughtScratch[length++] = thought;
  const first = length > 4 ? length - 4 : 0;
  const kept = length - first;
  g.thought0[slot] = kept > 0 ? thoughtScratch[first] : GuestThought.None;
  g.thought1[slot] = kept > 1 ? thoughtScratch[first + 1] : GuestThought.None;
  g.thought2[slot] = kept > 2 ? thoughtScratch[first + 2] : GuestThought.None;
  g.thought3[slot] = kept > 3 ? thoughtScratch[first + 3] : GuestThought.None;
  g.thoughtCursor[slot] = kept & 3;
}

export function spawnGuest(w: World, rng: Pick<World['rng'], 'int'> = w.rng): boolean {
  const spawns = spawnPoints(w);
  if (spawns.length === 0) return false;
  const g = w.guests;
  const slot = g.spawn();
  if (slot < 0) return false;
  w.umbrellas[g.slotToId[slot]] = 0;
  const spawn = spawns.length === 1 ? spawns[0]! : spawns[rng.int(spawns.length)]!;
  const tx = spawn.x;
  const ty = spawn.y;
  g.cols.x[slot] = tx * TILE_UNITS + (TILE_UNITS >> 1);
  g.cols.y[slot] = ty * TILE_UNITS + (TILE_UNITS >> 1);
  g.cols.z[slot] = w.map.heightAt(g.cols.x[slot], g.cols.y[slot]);
  g.cols.targetX[slot] = tx;
  g.cols.targetY[slot] = ty;
  g.cols.targetRide[slot] = -1;
  g.cols.state[slot] = GuestState.Wandering;
  g.cols.heading[slot] = HEADING_NONE;
  g.cols.tint[slot] = rng.int(8);
  g.cols.happiness[slot] = 96 + rng.int(96);
  g.cols.happinessTarget[slot] = g.cols.happiness[slot];
  g.cols.energy[slot] = 65 + rng.int(64);
  g.cols.hunger[slot] = 128 + rng.int(128);
  g.cols.thirst[slot] = 128 + rng.int(128);
  const toleranceRoll = rng.int(8);
  g.cols.nauseaTolerance[slot] =
    toleranceRoll === 0 ? 0 : toleranceRoll < 3 ? 1 : toleranceRoll < 6 ? 2 : 3;
  g.cols.preferredIntensity[slot] = 48 + rng.int(176);
  const cashVariation = rng.int(4) * 1_000 - 1_000;
  g.cols.cash[slot] = Math.max(0, w.scenario.averageGuestCashCents + cashVariation);
  g.cols.patience[slot] = 600;
  g.cols.visitTicks[slot] = 0;
  g.cols.ridesTaken[slot] = 0;
  g.cols.lastRide[slot] = -1;
  g.cols.voucherKind[slot] = 0;
  g.cols.voucherTarget[slot] = -1;
  return true;
}
