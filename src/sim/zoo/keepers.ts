import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { charge } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { isReachable } from '../pathfinding/navigate';
import type { PatrolMask } from '../pathfinding/navigate';
import { StaffOrder, StaffTask } from '../staff/staff-store';
import { animalTile } from './animal-placement';
import { AnimalFlag, animalHealthStatus } from './animal-store';
import {
  AQUARIUM_SERVICE_CLARITY_THRESHOLD,
  AQUARIUM_SERVICE_MAINTENANCE_THRESHOLD,
  aquariumServicePathTiles,
  collectAquariumMetrics,
} from './aquarium';
import { keeperGrid } from './keeper-grid';
import type { ExhibitGrid } from './keeper-grid';
import type { KeeperAccess, KeeperGate } from './keeper-access';
import { keeperAccessFor } from './map-keeper-access';
import { cleanWastePile, FEEDER_CAPACITY, feederStock } from './keeper-state';
import type { KeeperVisit } from './keeper-state';
import { keeperTalkTarget, notifyKeeperArrivedAtTalk } from './keeper-talks';
import { keeperMarineShowTarget, notifyKeeperArrivedAtShow } from './marine-shows';
import { SPECIES_BY_ID } from './species';

const FOOD_REFILL_LEVEL = FEEDER_CAPACITY / 2;
const FOOD_CENTS_PER_UNIT = 5;
const HEALTH_CHECK_TICKS = 1200;
const FULL_CONDITION = 255;
const REPAIR_RADIUS = 5;
const TREATED_HEALTH = 180;

const enum Work {
  Feed,
  Clean,
  CheckHealth,
  TreatAnimal,
}

const KEEPER_TASKS = [
  StaffTask.FeedingAnimals,
  StaffTask.CleaningExhibit,
  StaffTask.CheckingAnimalHealth,
  StaffTask.TreatingAnimal,
] as const;

const work = { tile: -1, kind: Work.Feed, urgency: 0, score: 0, patient: -1 };
function offerWork(grid: ExhibitGrid | null, tile: number, kind: Work, urgency: number): void {
  if (grid && grid.firstStep(tile) < 0) return;
  work.score += urgency;
  if (
    urgency > work.urgency ||
    (urgency === work.urgency && (tile < work.tile || (tile === work.tile && kind < work.kind)))
  ) {
    work.tile = tile;
    work.kind = kind;
    work.urgency = urgency;
  }
}

function findPatient(world: World, grid: ExhibitGrid | null, exhibit: number): void {
  const { cols, count, slotToId } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (
      cols.exhibit[slot] !== exhibit ||
      !animalHealthStatus(cols.flags[slot], cols.health[slot])
    ) {
      continue;
    }
    const severity = 256 - cols.health[slot];
    if (
      severity < work.urgency ||
      (severity === work.urgency && slotToId[slot] >= slotToId[work.patient])
    ) {
      continue;
    }
    const tile = animalTile(world, slot);
    if (tile < 0 || (grid && grid.firstStep(tile) < 0)) continue;
    work.patient = slot;
    work.tile = tile;
    work.kind = Work.TreatAnimal;
    work.urgency = work.score = severity;
  }
}

/** Evaluate only work that the keeper can actually reach within this exhibit. */
function findWork(
  world: World,
  access: KeeperAccess,
  grid: ExhibitGrid | null,
  exhibit: number,
  orders: number,
): void {
  work.tile = -1;
  work.urgency = 0;
  work.score = 0;
  work.patient = -1;
  const healthOrder = (orders & (1 << StaffOrder.CheckAnimalHealth)) !== 0;
  if (healthOrder) {
    findPatient(world, grid, exhibit);
    if (work.patient >= 0) return;
  }
  if ((orders & (1 << StaffOrder.FeedAnimals)) !== 0) {
    for (const tile of access.feederTiles(exhibit)) {
      const stock = feederStock(world, tile);
      if (stock <= FOOD_REFILL_LEVEL) offerWork(grid, tile, Work.Feed, FEEDER_CAPACITY - stock);
    }
  }
  if ((orders & (1 << StaffOrder.CleanExhibits)) !== 0) {
    const piles = world.keepers.waste.get(exhibit);
    if (piles) for (const pile of piles) offerWork(grid, pile.tile, Work.Clean, pile.units);
  }
  if (!healthOrder) return;
  const last = world.keepers.healthChecks.get(exhibit);
  if (last && world.tick - last.tick < HEALTH_CHECK_TICKS) return;
  const animals = world.animals;
  for (let slot = 0; slot < animals.count; slot++) {
    if (animals.cols.exhibit[slot] !== exhibit) continue;
    const tile = animalTile(world, slot);
    if (tile < 0 || (grid && grid.firstStep(tile) < 0)) continue;
    offerWork(grid, tile, Work.CheckHealth, 1);
    break;
  }
}

function finishWork(world: World, exhibit: number): void {
  switch (work.kind) {
    case Work.Feed: {
      const units = FEEDER_CAPACITY - feederStock(world, work.tile);
      charge(world, LedgerCategory.AnimalFood, units * FOOD_CENTS_PER_UNIT);
      world.keepers.food.set(work.tile, FEEDER_CAPACITY);
      break;
    }
    case Work.Clean:
      cleanWastePile(world, exhibit, work.tile);
      break;
    case Work.CheckHealth:
    case Work.TreatAnimal: {
      const animals = world.animals;
      let lowestHealth = 255;
      for (let slot = 0; slot < animals.count; slot++) {
        if (animals.cols.exhibit[slot] === exhibit)
          lowestHealth = Math.min(lowestHealth, animals.cols.health[slot]);
      }
      world.keepers.healthChecks.set(exhibit, { tick: world.tick, lowestHealth });
      if (work.patient >= 0) {
        const { cols } = animals;
        cols.health[work.patient] = Math.max(TREATED_HEALTH, cols.health[work.patient]);
        cols.flags[work.patient] &= ~AnimalFlag.Sick;
      }
      break;
    }
  }
}

function insideTile(world: World, slot: number): number {
  const { x, y } = world.staff.cols;
  return world.map.index(Math.floor(x[slot] / TILE_UNITS), Math.floor(y[slot] / TILE_UNITS));
}

function walkToCenter(world: World, slot: number, tile: number, step: number): boolean {
  const { map } = world;
  const staff = world.staff.cols;
  staff.targetX[slot] = tile % map.width;
  staff.targetY[slot] = Math.floor(tile / map.width);
  const x = (tile % map.width) * TILE_UNITS + TILE_UNITS / 2;
  const y = Math.floor(tile / map.width) * TILE_UNITS + TILE_UNITS / 2;
  const dx = x - staff.x[slot];
  const dy = y - staff.y[slot];
  staff.x[slot] += Math.sign(dx) * Math.min(step, Math.abs(dx));
  staff.y[slot] += Math.sign(dy) * Math.min(step, Math.abs(dy));
  staff.z[slot] = map.heightAt(staff.x[slot], staff.y[slot]);
  return staff.x[slot] === x && staff.y[slot] === y;
}

/** No command, system or save can observe an open keeper gate between updates. */
function crossGate(
  world: World,
  slot: number,
  access: KeeperAccess,
  gate: KeeperGate,
  enter: boolean,
) {
  try {
    access.setGatePassage(gate, true);
    walkToCenter(world, slot, enter ? gate.insideTile : gate.pathTile, 2 * TILE_UNITS);
  } finally {
    access.setGatePassage(gate, false);
  }
}

function eligibleGate(world: World, gate: KeeperGate): boolean {
  const { map } = world;
  if (
    !map.isWalkable(gate.pathTile) ||
    map.isQueue(gate.pathTile) ||
    world.exhibits.exhibitOf(gate.insideTile) !== gate.exhibitId
  )
    return false;
  for (let d = 0; d < 4; d++) if (map.neighbor(gate.pathTile, d) === gate.insideTile) return true;
  return false;
}

function compareGates(a: KeeperGate, b: KeeperGate): number {
  return a.exhibitId - b.exhibitId || a.pathTile - b.pathTile || a.insideTile - b.insideTile;
}

function workOutranksGate(
  candidate: KeeperGate,
  best: KeeperGate | undefined,
  score: number,
  treating: boolean,
): boolean {
  if (work.score === 0) return false;
  const hasPatient = work.patient >= 0;
  if (hasPatient !== treating) return hasPatient;
  return (
    work.score > score ||
    (work.score === score && best !== undefined && compareGates(candidate, best) < 0)
  );
}

function patrolContains(patrol: PatrolMask | null, tile: number): boolean {
  if (!patrol) return true;
  return patrol instanceof Uint8Array ? patrol[tile] !== 0 : patrol.contains(tile);
}

function chooseGate(
  world: World,
  access: KeeperAccess,
  from: number,
  staffId: number,
  orders: number,
  patrol: PatrolMask | null,
): KeeperGate | undefined {
  const assignments = world.keepers.assignments.get(staffId);
  const grid = keeperGrid(world);
  let best: KeeperGate | undefined;
  let score = 0;
  let treating = false;
  for (const gate of access.gates()) {
    if (
      (assignments && !assignments.includes(gate.exhibitId)) ||
      !eligibleGate(world, gate) ||
      !patrolContains(patrol, gate.pathTile) ||
      (from !== gate.pathTile && !isReachable(world, from, gate.pathTile, patrol))
    )
      continue;
    let occupied = false;
    for (const visit of world.keepers.visits.values()) {
      if (visit.exhibitId === gate.exhibitId) {
        occupied = true;
        break;
      }
    }
    if (occupied) continue;
    findWork(world, access, null, gate.exhibitId, orders);
    if (!workOutranksGate(gate, best, score, treating)) continue;
    grid.search(gate.exhibitId, gate.insideTile);
    findWork(world, access, grid, gate.exhibitId, orders);
    if (workOutranksGate(gate, best, score, treating)) {
      best = gate;
      score = work.score;
      treating = work.patient >= 0;
    }
  }
  return best;
}

function updateVisit(
  world: World,
  slot: number,
  staffId: number,
  access: KeeperAccess,
  visit: KeeperVisit,
  patrol: PatrolMask | null,
  orders: number,
  step: number,
): void {
  const from = insideTile(world, slot);
  const exhibit = world.exhibits.exhibitOf(from);
  if (exhibit === 0) {
    world.staffTasks[staffId] = StaffTask.Patrolling;
    world.keepers.visits.delete(staffId);
    return;
  }
  const grid = keeperGrid(world);
  if (visit.stepTile >= 0) {
    if (grid.canContinue(exhibit, from, visit.stepTile)) {
      if (walkToCenter(world, slot, visit.stepTile, step)) visit.stepTile = -1;
      return;
    }
    visit.stepTile = -1;
  }
  grid.search(exhibit, from);
  const assignments = world.keepers.assignments.get(staffId);
  if (
    exhibit !== visit.exhibitId ||
    (assignments && !assignments.includes(exhibit)) ||
    !patrolContains(patrol, visit.pathTile)
  )
    visit.returning = true;
  if (!visit.returning) {
    findWork(world, access, grid, exhibit, orders);
    if (work.tile >= 0) {
      world.staffTasks[staffId] = KEEPER_TASKS[work.kind];
      if (work.tile === from || (work.patient >= 0 && grid.canContinue(exhibit, from, work.tile))) {
        finishWork(world, exhibit);
      } else visit.stepTile = grid.firstStep(work.tile);
      return;
    }
    visit.returning = true;
  }

  world.staffTasks[staffId] = StaffTask.LeavingExhibit;
  let exit: KeeperGate | undefined;
  for (const gate of access.gates()) {
    if (
      gate.exhibitId !== exhibit ||
      !eligibleGate(world, gate) ||
      grid.firstStep(gate.insideTile) < 0
    )
      continue;
    if (compareGates(gate, visit) === 0) {
      exit = gate;
      break;
    }
    if (!exit || compareGates(gate, exit) < 0) exit = gate;
  }
  if (!exit) return;
  if (from === exit.insideTile) {
    crossGate(world, slot, access, exit, false);
    world.keepers.visits.delete(staffId);
  } else visit.stepTile = grid.firstStep(exit.insideTile);
}

const AQUARIUM_FEED_THRESHOLD = 195;

interface AquariumJob {
  exhibitId: number;
  pathTile: number;
  urgency: number;
  task: StaffTask;
}

/** Finds the highest-priority aquarium tank needing filter servicing, marine feeding, or health check. */
function chooseAquariumService(
  world: World,
  from: number,
  staffId: number,
  orders: number,
  patrol: PatrolMask | null,
): AquariumJob | null {
  const assignments = world.keepers.assignments.get(staffId);
  const canFeed = (orders & (1 << StaffOrder.FeedAnimals)) !== 0;
  const canClean = (orders & (1 << StaffOrder.CleanExhibits)) !== 0;
  const canCheck = (orders & (1 << StaffOrder.CheckAnimalHealth)) !== 0;
  if (!canFeed && !canClean && !canCheck) return null;

  let best: AquariumJob | null = null;
  for (const [exhibitId, metadata] of world.exhibitMetadata) {
    if (assignments && !assignments.includes(exhibitId)) continue;
    const metrics = collectAquariumMetrics(world, exhibitId);
    if (!metrics || metrics.waterTiles === 0) continue;

    let urgency = 0;
    let task = StaffTask.CleaningExhibit;
    // Filter servicing & water clarity maintenance
    if (
      canClean &&
      metrics.filterCount > 0 &&
      (metrics.filterMaintenance < AQUARIUM_SERVICE_MAINTENANCE_THRESHOLD ||
        metrics.clarity < AQUARIUM_SERVICE_CLARITY_THRESHOLD)
    ) {
      urgency += (100 - metrics.filterMaintenance) * 2 + Math.max(0, 100 - metrics.clarity) * 2;
      task = StaffTask.CleaningExhibit;
    }

    // Marine animal feeding & health / treatment
    let needsFood = 0;
    let hasSick = false;
    let hasMarine = false;
    const { cols, count } = world.animals;
    for (let slot = 0; slot < count; slot++) {
      if (cols.exhibit[slot] !== exhibitId) continue;
      if (!SPECIES_BY_ID[cols.species[slot]]?.marine) continue;
      hasMarine = true;
      if (canFeed && cols.hunger[slot]! < AQUARIUM_FEED_THRESHOLD) {
        needsFood += AQUARIUM_FEED_THRESHOLD - cols.hunger[slot]!;
      }
      if (canCheck && animalHealthStatus(cols.flags[slot]!, cols.health[slot]!)) {
        hasSick = true;
      }
    }
    if (hasSick) {
      urgency += 240;
      task = StaffTask.TreatingAnimal;
    } else if (needsFood > 0) {
      urgency += needsFood;
      if (urgency === needsFood) task = StaffTask.FeedingAnimals;
    } else if (canCheck && hasMarine) {
      const last = world.keepers.healthChecks.get(exhibitId);
      if (!last || world.tick - last.tick >= HEALTH_CHECK_TICKS) {
        urgency += 8;
        if (urgency === 8) task = StaffTask.CheckingAnimalHealth;
      }
    }

    if (urgency === 0) continue;
    const serviceTiles = aquariumServicePathTiles(world, exhibitId);
    let chosenTile = -1;
    let bestDist = Infinity;
    const fx = from % world.map.width;
    const fy = (from / world.map.width) | 0;
    for (const tile of serviceTiles) {
      if (!patrolContains(patrol, tile)) continue;
      const dist =
        Math.abs((tile % world.map.width) - fx) + Math.abs(((tile / world.map.width) | 0) - fy);
      if (dist >= bestDist) continue;
      if (from !== tile && !isReachable(world, from, tile, patrol)) continue;
      bestDist = dist;
      chosenTile = tile;
    }
    if (chosenTile < 0) continue;
    if (
      !best ||
      urgency > best.urgency ||
      (urgency === best.urgency && exhibitId < best.exhibitId)
    ) {
      best = { exhibitId, pathTile: chosenTile, urgency, task };
    }
    void metadata;
  }
  return best;
}

function finishAquariumService(world: World, exhibitId: number): void {
  const metadata = world.exhibitMetadata.get(exhibitId);
  const metrics = collectAquariumMetrics(world, exhibitId);
  if (metadata && metrics && metrics.filterCount > 0) {
    metadata.filterMaintenance = 100;
    metadata.waterClarity = Math.min(
      100,
      Math.max(metadata.waterClarity ?? 100, (metadata.waterClarity ?? 100) + 22),
    );
  }
  const { cols, count } = world.animals;
  let fedUnits = 0;
  let lowestHealth = 255;
  let hasMarine = false;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== exhibitId) continue;
    if (!SPECIES_BY_ID[cols.species[slot]]?.marine) continue;
    hasMarine = true;
    if (cols.hunger[slot]! < 245) {
      fedUnits += 4;
      cols.hunger[slot] = 248;
    }
    if (animalHealthStatus(cols.flags[slot]!, cols.health[slot]!)) {
      cols.health[slot] = Math.max(TREATED_HEALTH, cols.health[slot]!);
      cols.flags[slot] &= ~AnimalFlag.Sick;
    }
    lowestHealth = Math.min(lowestHealth, cols.health[slot]!);
  }
  if (fedUnits > 0) charge(world, LedgerCategory.AnimalFood, fedUnits * FOOD_CENTS_PER_UNIT);
  if (hasMarine) world.keepers.healthChecks.set(exhibitId, { tick: world.tick, lowestHealth });
}

/**
 * Advance exhibit work, or return a path approach tile for the ordinary staff navigator.
 * A negative return means this update needs no path movement.
 */
export function updateKeeper(
  world: World,
  slot: number,
  from: number,
  patrol: PatrolMask | null,
  step: number,
): number {
  const staffId = world.staff.slotToId[slot];
  const access = keeperAccessFor(world);
  if (!access) {
    world.staffTasks[staffId] = StaffTask.Patrolling;
    return -1;
  }
  const orders = world.staff.cols.orderFlags[slot];
  const talk = keeperTalkTarget(world, staffId);
  const marineShow = talk ? null : keeperMarineShowTarget(world, staffId);
  const visit = world.keepers.visits.get(staffId);
  if (visit) {
    if (talk || marineShow) visit.returning = true;
    updateVisit(world, slot, staffId, access, visit, patrol, orders, step);
    return -1;
  }
  if (talk) {
    world.staffTasks[staffId] = StaffTask.HostingKeeperTalk;
    const fx = from % world.map.width;
    const fy = Math.floor(from / world.map.width);
    const tx = talk.walkTile % world.map.width;
    const ty = Math.floor(talk.walkTile / world.map.width);
    if (Math.abs(fx - tx) + Math.abs(fy - ty) <= 1) {
      notifyKeeperArrivedAtTalk(world, talk.podium);
      walkToCenter(world, slot, talk.walkTile, step);
      return -1;
    }
    if (isReachable(world, from, talk.walkTile, patrol)) return talk.walkTile;
    if (isReachable(world, from, talk.walkTile)) return talk.walkTile;
  }
  if (marineShow) {
    world.staffTasks[staffId] = StaffTask.HostingMarineShow;
    const fx = from % world.map.width;
    const fy = Math.floor(from / world.map.width);
    const tx = marineShow.walkTile % world.map.width;
    const ty = Math.floor(marineShow.walkTile / world.map.width);
    if (Math.abs(fx - tx) + Math.abs(fy - ty) <= 1) {
      notifyKeeperArrivedAtShow(world, marineShow.podium);
      walkToCenter(world, slot, marineShow.walkTile, step);
      return -1;
    }
    if (isReachable(world, from, marineShow.walkTile, patrol)) return marineShow.walkTile;
    if (isReachable(world, from, marineShow.walkTile)) return marineShow.walkTile;
  }
  const gate = chooseGate(world, access, from, staffId, orders, patrol);
  if (gate) {
    world.staffTasks[staffId] = StaffTask.HeadingToExhibit;
    if (gate.pathTile !== from) return gate.pathTile;
    crossGate(world, slot, access, gate, true);
    world.keepers.visits.set(staffId, {
      exhibitId: gate.exhibitId,
      pathTile: gate.pathTile,
      insideTile: gate.insideTile,
      returning: false,
      stepTile: -1,
    });
    return -1;
  }
  const aquariumJob = chooseAquariumService(world, from, staffId, orders, patrol);
  if (aquariumJob) {
    if (aquariumJob.pathTile !== from) {
      world.staffTasks[staffId] = StaffTask.HeadingToExhibit;
      return aquariumJob.pathTile;
    }
    world.staffTasks[staffId] = aquariumJob.task;
    finishAquariumService(world, aquariumJob.exhibitId);
    return -1;
  }
  world.staffTasks[staffId] = StaffTask.Patrolling;
  return -1;
}

/** Repair from a walkable, reachable tile alongside the damaged edge. */
export function barrierRepairTarget(world: World, from: number, patrol: PatrolMask | null): number {
  const access = keeperAccessFor(world);
  if (!access) return -1;
  const { map } = world;
  const x = from % map.width;
  const y = Math.floor(from / map.width);
  let target = -1;
  let barrierId = -1;
  let distance = REPAIR_RADIUS + 1;
  for (let dy = -REPAIR_RADIUS; dy <= REPAIR_RADIUS; dy++) {
    for (let dx = -REPAIR_RADIUS; dx <= REPAIR_RADIUS; dx++) {
      const d = Math.abs(dx) + Math.abs(dy);
      if (d > distance || d > REPAIR_RADIUS || !map.inBounds(x + dx, y + dy)) continue;
      const tile = map.index(x + dx, y + dy);
      if (!map.isWalkable(tile) || !patrolContains(patrol, tile)) continue;
      for (const barrier of access.barriersAt(tile)) {
        if (barrier.condition >= FULL_CONDITION) continue;
        if (d === distance && (tile > target || (tile === target && barrier.id >= barrierId)))
          continue;
        if (from !== tile && !isReachable(world, from, tile, patrol)) break;
        distance = d;
        target = tile;
        barrierId = barrier.id;
      }
    }
  }
  if (target === from) {
    access.repairBarrier(barrierId);
    return -2;
  }
  return target;
}
