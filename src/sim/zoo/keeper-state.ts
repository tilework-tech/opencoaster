import type { World } from '../core/world';
import type { ExhibitIndex } from './exhibits';
import type { KeeperGate } from './keeper-access';
import { keeperAccessFor } from './map-keeper-access';

export const FEEDER_CAPACITY = 32;
export const MAX_EXHIBIT_WASTE = 255;
export const MAX_WASTE_PILES = 4;

export interface KeeperVisit extends KeeperGate {
  returning: boolean;
  /** Next tile center during an exhibit walk, or -1 when standing at a center. */
  stepTile: number;
}

interface WastePile {
  tile: number;
  units: number;
}

interface HealthCheck {
  tick: number;
  lowestHealth: number;
}

export class KeeperState {
  readonly assignments = new Map<number, number[]>();
  readonly visits = new Map<number, KeeperVisit>();
  readonly food = new Map<number, number>();
  readonly waste = new Map<number, WastePile[]>();
  readonly healthChecks = new Map<number, HealthCheck>();
}

export function feederStock(world: World, tile: number): number {
  return world.keepers.food.get(tile) ?? 0;
}

/** Z3 uses this when an animal eats. Return actual stock removed. */
export function consumeFeederFood(world: World, tile: number, units: number): number {
  if (!Number.isSafeInteger(units) || units <= 0) return 0;
  const exhibit = world.exhibits.exhibitOf(tile);
  if (!keeperAccessFor(world)?.feederTiles(exhibit).includes(tile)) return 0;
  const stock = feederStock(world, tile);
  const eaten = Math.min(stock, units);
  if (eaten === stock) world.keepers.food.delete(tile);
  else world.keepers.food.set(tile, stock - eaten);
  return eaten;
}

export function exhibitWaste(world: World, exhibitId: number): number {
  return world.keepers.waste.get(exhibitId)?.reduce((sum, pile) => sum + pile.units, 0) ?? 0;
}

/** Adds waste at the resident's tile, consolidating deposits once the exhibit has four piles. */
export function recordExhibitWaste(world: World, tile: number, units: number): void {
  if (
    !world.scenario.zoo?.enabled ||
    !Number.isSafeInteger(tile) ||
    tile < 0 ||
    tile >= world.map.width * world.map.height ||
    !Number.isSafeInteger(units) ||
    units <= 0
  )
    return;
  const id = world.exhibits.exhibitOf(tile);
  if (id > 0) addWastePile(world, id, tile, units);
}

function addWastePile(world: World, id: number, tile: number, units: number): void {
  const added = Math.min(units, MAX_EXHIBIT_WASTE - exhibitWaste(world, id));
  if (added === 0) return;
  let piles = world.keepers.waste.get(id);
  if (!piles) {
    piles = [];
    world.keepers.waste.set(id, piles);
  }
  const pile =
    piles.find((entry) => entry.tile === tile) ??
    (piles.length === MAX_WASTE_PILES ? piles[0] : undefined);
  if (pile) pile.units += added;
  else piles.push({ tile, units: added });
}

/** Piles follow their tile to a new exhibit. Open exhibits keep waste for when they reclose. */
export function reconcileExhibitWaste(world: World, index: ExhibitIndex): void {
  const { waste } = world.keepers;
  if (waste.size === 0) return;
  const moved: Array<WastePile & { exhibit: number }> = [];
  for (const [exhibit, piles] of waste) {
    const retained = piles.filter((pile) => {
      const destination = index.exhibitOf(pile.tile);
      if (destination === 0 || destination === exhibit) return true;
      moved.push({ ...pile, exhibit: destination });
      return false;
    });
    if (retained.length === 0) waste.delete(exhibit);
    else if (retained.length !== piles.length) waste.set(exhibit, retained);
  }
  moved.sort((a, b) => a.exhibit - b.exhibit || a.tile - b.tile);
  for (const { exhibit, tile, units } of moved) addWastePile(world, exhibit, tile, units);
}

export function cleanWastePile(world: World, exhibitId: number, tile: number): void {
  const piles = world.keepers.waste.get(exhibitId);
  const index = piles?.findIndex((pile) => pile.tile === tile) ?? -1;
  if (!piles || index < 0) return;
  piles.splice(index, 1);
  if (piles.length === 0) world.keepers.waste.delete(exhibitId);
}
