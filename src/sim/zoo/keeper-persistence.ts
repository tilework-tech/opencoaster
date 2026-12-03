import type { World } from '../core/world';
import { integer, isRecord } from './action';
import { FEEDER_CAPACITY, MAX_EXHIBIT_WASTE, MAX_WASTE_PILES } from './keeper-state';
import type { KeeperState, KeeperVisit } from './keeper-state';
import { StaffKind } from '../staff/staff-store';

function ordered<T>(map: ReadonlyMap<number, T>): [number, T][] {
  return Array.from(map).sort(([a], [b]) => a - b);
}

/** Canonical order shared by the save header and continuation hash. */
export function saveKeepers(state: KeeperState) {
  const { assignments, visits, food, waste, healthChecks } = state;
  if (!assignments.size && !visits.size && !food.size && !waste.size && !healthChecks.size)
    return undefined;
  return {
    assignments: ordered(assignments),
    visits: ordered(visits).map(
      ([id, visit]) =>
        [
          id,
          [
            visit.exhibitId,
            visit.pathTile,
            visit.insideTile,
            visit.returning ? 1 : 0,
            visit.stepTile,
          ],
        ] as const,
    ),
    food: ordered(food),
    waste: ordered(waste).map(
      ([id, piles]) => [id, piles.map(({ tile, units }) => [tile, units])] as const,
    ),
    healthChecks: ordered(healthChecks).map(
      ([id, { tick, lowestHealth }]) => [id, [tick, lowestHealth]] as const,
    ),
  };
}

export type KeeperSave = NonNullable<ReturnType<typeof saveKeepers>>;

function invalid(): never {
  throw new Error('Save has invalid keeper maintenance state');
}

function readEntries<T>(
  input: unknown,
  target: Map<number, T>,
  keyIsValid: (key: unknown) => key is number,
  read: (entry: unknown) => T,
): void {
  if (!Array.isArray(input)) invalid();
  for (const entry of input) {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      !keyIsValid(entry[0]) ||
      target.has(entry[0])
    )
      invalid();
    target.set(entry[0], read(entry[1]));
  }
}

export function restoreKeepers(world: World, input: unknown): void {
  if (!isRecord(input)) invalid();
  const maxTile = world.map.width * world.map.height - 1;
  const tile = (value: unknown): value is number => integer(value, 0, maxTile);
  const exhibit = (value: unknown): value is number => integer(value, 1, 0xffff);
  const keeper = (value: unknown): value is number =>
    integer(value, 0, world.staff.capacity - 1) &&
    world.staff.cols.kind[world.staff.idToSlot[value]] === StaffKind.Zookeeper;
  const state = world.keepers;
  readEntries(input.assignments, state.assignments, keeper, (value) => {
    if (!Array.isArray(value) || value.length === 0 || value.length > 0xffff) invalid();
    let previous = 0;
    for (const id of value) {
      if (!exhibit(id) || id <= previous) invalid();
      previous = id;
    }
    return value as number[];
  });
  readEntries(input.visits, state.visits, keeper, (value): KeeperVisit => {
    if (!Array.isArray(value) || value.length !== 5) invalid();
    const [exhibitId, pathTile, insideTile, returning, stepTile] = value;
    if (
      !exhibit(exhibitId) ||
      !tile(pathTile) ||
      !tile(insideTile) ||
      !integer(returning, 0, 1) ||
      !integer(stepTile, -1, maxTile)
    )
      invalid();
    return { exhibitId, pathTile, insideTile, returning: returning === 1, stepTile };
  });
  readEntries(input.food, state.food, tile, (value) => {
    if (!integer(value, 1, FEEDER_CAPACITY)) invalid();
    return value;
  });
  readEntries(input.waste, state.waste, exhibit, (value) => {
    if (!Array.isArray(value) || value.length === 0 || value.length > MAX_WASTE_PILES) invalid();
    let total = 0;
    const piles: { tile: number; units: number }[] = [];
    for (const pile of value) {
      if (
        !Array.isArray(pile) ||
        pile.length !== 2 ||
        !tile(pile[0]) ||
        !integer(pile[1], 1, MAX_EXHIBIT_WASTE - total) ||
        piles.some((previous) => previous.tile === pile[0])
      )
        invalid();
      piles.push({ tile: pile[0], units: pile[1] });
      total += pile[1];
    }
    return piles;
  });
  readEntries(input.healthChecks, state.healthChecks, exhibit, (value) => {
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      !integer(value[0], 0, world.tick) ||
      !integer(value[1], 0, 255)
    )
      invalid();
    return { tick: value[0], lowestHealth: value[1] };
  });
}
