import { WEEKS_PER_MONTH } from '../economy/calendar';
import type { World } from '../core/world';
import { TILE_UNITS } from '../core/constants';

export const STAFF_WAGE_CENTS_PER_MONTH = [5_000, 8_000, 6_000, 5_500, 7_000] as const;
/** A park month is four weeks long, so a week of wages is a quarter of the monthly salary. */
export const STAFF_WAGE_CENTS_PER_WEEK = STAFF_WAGE_CENTS_PER_MONTH.map((monthly) =>
  Math.round(monthly / WEEKS_PER_MONTH),
);

export function calculateStaffWageBill(w: World): number {
  let total = 0;
  for (let i = 0; i < w.staff.count; i++)
    total += STAFF_WAGE_CENTS_PER_WEEK[w.staff.cols.kind[i]] ?? 0;
  return total;
}

export const enum StaffKind {
  Handyman = 0,
  Mechanic = 1,
  Security = 2,
  Entertainer = 3,
  Zookeeper = 4,
}

export const enum EntertainerCostume {
  Classic = 0,
  Panda = 1,
  Tiger = 2,
  Knight = 3,
  Astronaut = 4,
  Pirate = 5,
}

export const ENTERTAINER_COSTUME_NAMES = [
  'Classic',
  'Panda',
  'Tiger',
  'Knight',
  'Astronaut',
  'Pirate',
] as const;

export function isEntertainerCostume(value: unknown): value is EntertainerCostume {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= EntertainerCostume.Classic &&
    value <= EntertainerCostume.Pirate
  );
}

/** Staff activity reported to the roster, independent of their enabled orders. */
export const enum StaffTask {
  Patrolling,
  Sweeping,
  EmptyingBin,
  WateringGarden,
  MowingGrass,
  RepairingBarrier,
  InspectingRide,
  RepairingRide,
  WatchingForVandalism,
  Entertaining,
  HeadingToExhibit,
  FeedingAnimals,
  CleaningExhibit,
  CheckingAnimalHealth,
  TreatingAnimal,
  LeavingExhibit,
  Idle,
  HostingKeeperTalk,
  HostingMarineShow,
}

export const enum StaffOrder {
  SweepPaths = 0,
  EmptyBins = 1,
  WaterGardens = 2,
  InspectRides = 3,
  RepairRides = 4,
  WatchForVandalism = 5,
  EntertainGuests = 6,
  MowGrass = 7,
  FeedAnimals = 8,
  CleanExhibits = 9,
  CheckAnimalHealth = 10,
  RepairBarriers = 11,
}

export type StaffOrderId =
  | 'sweep-paths'
  | 'empty-bins'
  | 'water-gardens'
  | 'inspect-rides'
  | 'repair-rides'
  | 'watch-for-vandalism'
  | 'entertain-guests'
  | 'mow-grass'
  | 'feed-animals'
  | 'clean-exhibits'
  | 'check-animal-health'
  | 'repair-barriers';

const STAFF_ORDER_IDS: readonly StaffOrderId[] = [
  'sweep-paths',
  'empty-bins',
  'water-gardens',
  'inspect-rides',
  'repair-rides',
  'watch-for-vandalism',
  'entertain-guests',
  'mow-grass',
  'feed-animals',
  'clean-exhibits',
  'check-animal-health',
  'repair-barriers',
];

const STAFF_ORDERS_BY_KIND: readonly (readonly StaffOrder[])[] = [
  [StaffOrder.SweepPaths, StaffOrder.EmptyBins, StaffOrder.WaterGardens, StaffOrder.MowGrass],
  [StaffOrder.InspectRides, StaffOrder.RepairRides],
  [StaffOrder.WatchForVandalism],
  [StaffOrder.EntertainGuests],
  [StaffOrder.FeedAnimals, StaffOrder.CleanExhibits, StaffOrder.CheckAnimalHealth],
];

const ZOO_HANDYMAN_ORDERS = [
  ...STAFF_ORDERS_BY_KIND[StaffKind.Handyman],
  StaffOrder.RepairBarriers,
];

export function isStaffKind(value: unknown): value is StaffKind {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    STAFF_ORDERS_BY_KIND[value] !== undefined
  );
}

export function isStaffOrderId(value: unknown): value is StaffOrderId {
  return STAFF_ORDER_IDS.some((id) => id === value);
}

export function staffOrdersForKind(kind: number, zoo = false): readonly StaffOrder[] {
  if (kind === StaffKind.Handyman && zoo) return ZOO_HANDYMAN_ORDERS;
  return STAFF_ORDERS_BY_KIND[kind] ?? [];
}

export function defaultStaffOrderFlags(kind: number, zoo = false): number {
  return staffOrdersForKind(kind, zoo).reduce((flags, order) => flags | (1 << order), 0);
}

/** Tile steps without other work before a handyman will mow. */
export const MOW_TILE_DELAY = 12;

export const STAFF_SCHEMA = {
  x: Int32Array,
  y: Int32Array,
  z: Int32Array,
  targetX: Int16Array,
  targetY: Int16Array,
  kind: Uint8Array,
  state: Uint8Array,
  patrolArea: Uint16Array,
  orderFlags: Uint16Array,
  sweeps: Uint16Array,
  vandalsStopped: Uint16Array,
  lawnsMown: Uint16Array,
  gardensWatered: Uint16Array,
  binsEmptied: Uint16Array,
  ridesInspected: Uint16Array,
  ridesFixed: Uint16Array,
  guestsEntertained: Uint16Array,
  hiredTick: Int32Array,
  /** Tile steps taken since the last non-mowing task; mowing waits for `MOW_TILE_DELAY`. */
  mowTimeout: Uint8Array,
  /** Non-zero while a security guard is slowed by a crowd. */
  walkSlow: Uint8Array,
  /** Selected costume for entertainers. Zero preserves the classic uniform. */
  costume: Uint8Array,
} as const;

/** Columns added in save version 32, after the stopped-vandal counter. */
export const STAFF_STAT_COLUMNS = [
  'lawnsMown',
  'gardensWatered',
  'binsEmptied',
  'ridesInspected',
  'ridesFixed',
  'guestsEntertained',
  'hiredTick',
  'mowTimeout',
  'walkSlow',
] as const;

export function spawnStaff(w: World, kind: number): boolean {
  if (!isStaffKind(kind) || (kind === StaffKind.Zookeeper && !w.scenario.zoo?.enabled))
    return false;
  const s = w.staff;
  const slot = s.spawn();
  if (slot < 0) return false;
  const tx = w.rng.int(w.map.width);
  const ty = w.rng.int(w.map.height);
  s.cols.x[slot] = tx * TILE_UNITS + (TILE_UNITS >> 1);
  s.cols.y[slot] = ty * TILE_UNITS + (TILE_UNITS >> 1);
  s.cols.z[slot] = w.map.heightAt(s.cols.x[slot], s.cols.y[slot]);
  s.cols.targetX[slot] = tx;
  s.cols.targetY[slot] = ty;
  s.cols.kind[slot] = kind;
  s.cols.state[slot] = 0;
  s.cols.orderFlags[slot] = defaultStaffOrderFlags(kind, w.scenario.zoo?.enabled);
  s.cols.sweeps[slot] = 0;
  s.cols.vandalsStopped[slot] = 0;
  s.cols.lawnsMown[slot] = 0;
  s.cols.gardensWatered[slot] = 0;
  s.cols.binsEmptied[slot] = 0;
  s.cols.ridesInspected[slot] = 0;
  s.cols.ridesFixed[slot] = 0;
  s.cols.guestsEntertained[slot] = 0;
  s.cols.hiredTick[slot] = w.tick;
  s.cols.mowTimeout[slot] = 0;
  s.cols.walkSlow[slot] = 0;
  w.economy.inputs.wageBillPerWeek += STAFF_WAGE_CENTS_PER_WEEK[kind] ?? 0;
  return true;
}

export function setStaffOrder(
  w: World,
  staffId: number,
  orderId: StaffOrderId,
  enabled: boolean,
): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  if (slot < 0) return false;
  const order = STAFF_ORDER_IDS.indexOf(orderId);
  if (
    order < 0 ||
    !staffOrdersForKind(w.staff.cols.kind[slot], w.scenario.zoo?.enabled).includes(order)
  )
    return false;
  const bit = 1 << order;
  if (enabled) w.staff.cols.orderFlags[slot] |= bit;
  else w.staff.cols.orderFlags[slot] &= ~bit;
  return true;
}

export function setStaffCostume(w: World, staffId: number, costume: number): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  if (
    slot < 0 ||
    w.staff.cols.kind[slot] !== StaffKind.Entertainer ||
    !isEntertainerCostume(costume)
  )
    return false;
  w.staff.cols.costume[slot] = costume;
  return true;
}

export function staffOrderEnabled(w: World, staffId: number, order: StaffOrder): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  return slot >= 0 && (w.staff.cols.orderFlags[slot] & (1 << order)) !== 0;
}

export function hireStaff(w: World, kind: number): boolean {
  return spawnStaff(w, kind);
}

export function fireStaff(w: World, staffId: number): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  if (slot < 0) return false;
  for (let ride = 0; ride < w.rides.count; ride++) {
    if (w.rides.cols.calledMechanic[ride] === staffId + 1) w.rides.cols.calledMechanic[ride] = 0;
  }
  w.keepers.visits.delete(staffId);
  w.keepers.assignments.delete(staffId);
  clearStaffPatrol(w, slot);
  w.staffTasks[staffId] = StaffTask.Patrolling;
  w.economy.inputs.wageBillPerWeek -= STAFF_WAGE_CENTS_PER_WEEK[w.staff.cols.kind[slot]] ?? 0;
  w.staff.despawnSlot(slot);
  w.staffNames.delete(staffId);
  return true;
}

export const MAX_STAFF_NAME_LENGTH = 24;

/** Names are trimmed and whitespace-collapsed; an empty name removes the player's name. */
export function renameStaff(w: World, staffId: number, name: string): boolean {
  if (w.staff.idToSlot[staffId] === undefined || w.staff.idToSlot[staffId] < 0) return false;
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, MAX_STAFF_NAME_LENGTH);
  if (cleaned.length === 0) w.staffNames.delete(staffId);
  else w.staffNames.set(staffId, cleaned);
  return true;
}

export function setStaffPatrolTile(
  w: World,
  staffId: number,
  x: number,
  y: number,
  enabled: boolean,
): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  if (slot < 0 || !w.map.inBounds(x, y)) return false;
  let area = w.staff.cols.patrolArea[slot];
  const bx = Math.floor(x / 4);
  const by = Math.floor(y / 4);
  const blocksWide = Math.ceil(w.map.width / 4);
  const block = by * blocksWide + bx;
  const offsetInArea = block >>> 5;
  const bit = 1 << (block & 31);
  if (area === 0 && enabled) {
    const used = new Uint8Array(w.staff.capacity + 1);
    for (let i = 0; i < w.staff.count; i++) used[w.staff.cols.patrolArea[i]] = 1;
    for (let candidate = 1; candidate <= w.staff.capacity; candidate++) {
      if (!used[candidate]) {
        area = candidate;
        break;
      }
    }
    if (area === 0) return false;
    w.staff.cols.patrolArea[slot] = area;
  }
  if (area === 0) return true;
  const offset = (area - 1) * w.patrolWordsPerArea + offsetInArea;
  if (enabled) w.patrolAreas[offset] |= bit;
  else {
    w.patrolAreas[offset] &= ~bit;
    if (!staffHasPatrol(w, area)) {
      w.patrolAreas.fill(0, (area - 1) * w.patrolWordsPerArea, area * w.patrolWordsPerArea);
      w.staff.cols.patrolArea[slot] = 0;
    }
  }
  w.patrolRevision++;
  return true;
}

export function staffPatrolTileEnabled(w: World, staffId: number, x: number, y: number): boolean {
  const slot = w.staff.idToSlot[staffId] ?? -1;
  if (slot < 0 || !w.map.inBounds(x, y)) return false;
  const area = w.staff.cols.patrolArea[slot];
  if (area === 0) return false;
  const blocksWide = Math.ceil(w.map.width / 4);
  const block = Math.floor(y / 4) * blocksWide + Math.floor(x / 4);
  const offset = (area - 1) * w.patrolWordsPerArea + (block >>> 5);
  return (w.patrolAreas[offset]! & (1 << (block & 31))) !== 0;
}

function staffHasPatrol(w: World, area: number): boolean {
  const start = (area - 1) * w.patrolWordsPerArea;
  for (let i = start; i < start + w.patrolWordsPerArea; i++)
    if (w.patrolAreas[i] !== 0) return true;
  return false;
}

function clearStaffPatrol(w: World, slot: number): void {
  const area = w.staff.cols.patrolArea[slot]!;
  if (area === 0) return;
  w.patrolAreas.fill(0, (area - 1) * w.patrolWordsPerArea, area * w.patrolWordsPerArea);
  w.staff.cols.patrolArea[slot] = 0;
}

export function setStaffKindPatrolTile(
  w: World,
  kind: number,
  x: number,
  y: number,
  enabled: boolean,
): boolean {
  if (!isStaffKind(kind) || !w.map.inBounds(x, y)) return false;
  for (let slot = 0; slot < w.staff.count; slot++) {
    if (w.staff.cols.kind[slot] === kind)
      setStaffPatrolTile(w, w.staff.slotToId[slot], x, y, enabled);
  }
  return true;
}
