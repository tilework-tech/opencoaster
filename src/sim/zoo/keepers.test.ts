import { describe, expect, it } from 'vitest';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import type { World } from '../core/world';
import { flatWorld, layPath, row } from '../integration/fixtures';
import { deserialize, serialize } from '../../save/save';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { TICKS_PER_WEEK } from '../economy/calendar';
import { LedgerCategory } from '../economy/ledger';
import { StaffKind, StaffOrder, staffOrderEnabled } from '../staff/staff-store';
import { ZooResult } from './action';
import { consumeFeederFood, exhibitWaste, feederStock, recordExhibitWaste } from './keeper-state';
import type { KeeperAccess, KeeperGate } from './keeper-access';
import { barrierCondition, BarrierId, gateIsOpen, withBarrierCondition } from './barriers';
import { ElementType } from '../map/tile-map';
import { SceneryItem } from '../map/scenery';
import { createRide } from '../rides/ride-operations';
import { RideType } from '../rides/ride-types';
import { AnimalFlag, AnimalSex } from './animal-store';
import { spawnAnimal } from './animal-placement';
import { SPECIES_CATALOG } from './species';

function installAccess(world: World) {
  const tile = (x: number, y: number) => world.map.index(x, y);
  const first = { exhibitId: 1, pathTile: tile(5, 5), insideTile: tile(5, 4) };
  const second = { exhibitId: 2, pathTile: tile(2, 5), insideTile: tile(2, 4) };
  const disconnected = { exhibitId: 3, pathTile: tile(8, 8), insideTile: tile(8, 7) };
  const gates = [second, first, disconnected];
  const open = new Set<KeeperGate>();
  const passages: number[] = [];
  const repair = { id: 7, condition: 100 };
  const feeders = [tile(5, 2), tile(2, 2), tile(8, 6)];
  const access: KeeperAccess = {
    gates: () => gates,
    setGatePassage(gate, opening) {
      if (opening) {
        open.add(gate);
        passages.push(gate.exhibitId);
      } else open.delete(gate);
    },
    feederTiles: (id) => [feeders[id - 1]],
    barriersAt: (pathTile) => (pathTile === tile(6, 5) ? [repair] : []),
    repairBarrier: () => {
      repair.condition = 255;
    },
  };
  world.exhibits = {
    exhibitOf(index) {
      const x = index % world.map.width;
      const y = Math.floor(index / world.map.width);
      if (y >= 2 && y <= 4) {
        if (x === 5 || x === 6) return 1;
        if (x === 2 || x === 3) return 2;
      }
      return x === 8 && y >= 6 && y <= 7 ? 3 : 0;
    },
    composition: () => undefined,
    viewingTiles: () => [],
    keeperAccess: access,
  };
  return { open, passages, repair, feeders, gates, tile };
}

function fixture() {
  const world = flatWorld(12, 90);
  world.scenario.zoo = { enabled: true };
  layPath(world, [...row(5, 1, 7), ...row(8, 8, 9)]);
  const access = installAccess(world);
  return { sim: new Simulation(world), world, ...access };
}

function hire(sim: Simulation, kind: StaffKind, x = 1, y = 5): number {
  sim.enqueue({ type: 'hireStaff', kind });
  sim.applyPendingCommands();
  expect(sim.world.staff.count).toBeGreaterThan(0);
  const staffId = sim.world.staff.slotToId[sim.world.staff.count - 1];
  sim.enqueue({ type: 'setPersonPosition', person: 'staff', personId: staffId, x, y });
  sim.applyPendingCommands();
  return staffId;
}

function order(
  sim: Simulation,
  staffId: number,
  order: 'feed-animals' | 'clean-exhibits' | 'check-animal-health' | 'repair-barriers',
  enabled: boolean,
) {
  sim.enqueue({ type: 'setStaffOrder', staffId, order, enabled });
  sim.applyPendingCommands();
}

function assign(sim: Simulation, staffId: number, exhibitId: number, assigned = true) {
  sim.enqueue({ type: 'zoo', action: { type: 'assignKeeper', staffId, exhibitId, assigned } });
  sim.applyPendingCommands();
}

function step(sim: Simulation, ticks: number) {
  for (let i = 0; i < ticks; i++) sim.step();
}

function builtEnclosure(size = 2) {
  const world = flatWorld(12, 90);
  world.scenario.zoo = { enabled: true };
  const minX = 5;
  const minY = 3;
  const maxX = minX + size - 1;
  const maxY = minY + size - 1;
  const pathY = maxY + 1;
  layPath(world, row(pathY, 1, 8));
  const sim = new Simulation(world);
  for (let x = minX; x <= maxX; x++) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: BarrierId.Wood, x, y: minY, edge: 3 },
    });
    if (x !== minX)
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', barrierId: BarrierId.Wood, x, y: maxY, edge: 1 },
      });
  }
  for (let y = minY; y <= maxY; y++) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: BarrierId.Wood, x: minX, y, edge: 2 },
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: BarrierId.Wood, x: maxX, y, edge: 0 },
    });
  }
  sim.enqueue({
    type: 'zoo',
    action: { type: 'setGate', x: minX, y: maxY, edge: 1, gate: true, open: false },
  });
  sim.applyPendingCommands();
  expect(world.feedback.code).toBe(ZooResult.Ok);
  const { map } = world;
  const gateTile = map.index(minX, maxY);
  const wasteTile = map.index(minX + 1, minY);
  const exhibit = world.exhibits.exhibitOf(wasteTile);
  expect(exhibit).toBeGreaterThan(0);
  let gate = map.firstElement(gateTile);
  while (gate >= 0 && (map.elType[gate] !== ElementType.Wall || (map.elFlags[gate] & 3) !== 1))
    gate = map.nextElement(gate);
  expect(gate).toBeGreaterThanOrEqual(0);
  return { sim, world, gate, gateTile, wasteTile, exhibit, pathY };
}

describe('zookeeper maintenance', () => {
  it('hires keepers in a new park and allows individual high-bit orders to be disabled', () => {
    const sim = new Simulation(flatWorld());
    const id = hire(sim, StaffKind.Zookeeper);
    expect(staffOrderEnabled(sim.world, id, StaffOrder.FeedAnimals)).toBe(true);
    order(sim, id, 'feed-animals', false);
    expect(staffOrderEnabled(sim.world, id, StaffOrder.FeedAnimals)).toBe(false);
    expect(staffOrderEnabled(sim.world, id, StaffOrder.CleanExhibits)).toBe(true);
  });

  it('cleans a built enclosure and keeps its real gate closed between updates', () => {
    const { sim, world, gate, gateTile, wasteTile, exhibit } = builtEnclosure();
    const { map } = world;
    recordExhibitWaste(world, wasteTile, 8);
    const keeper = hire(sim, StaffKind.Zookeeper, 5);
    assign(sim, keeper, exhibit);
    const ride = createRide(world, RideType.MerryGoRound, 5, 3);
    expect(ride).toBeGreaterThanOrEqual(0);
    step(sim, 32);
    expect(world.exhibits.exhibitOf(wasteTile)).toBe(0);
    sim.enqueue({ type: 'demolishRide', rideId: ride });
    sim.applyPendingCommands();
    expect(world.exhibits.exhibitOf(wasteTile)).toBe(exhibit);
    let visited = false;
    for (let index = 0; index < 1000; index++) {
      sim.step();
      const slot = world.staff.idToSlot[keeper];
      const workerTile = map.index(world.staff.cols.x[slot] >> 8, world.staff.cols.y[slot] >> 8);
      visited = world.exhibits.exhibitOf(workerTile) === exhibit;
      if (gateIsOpen(map.elData[gate])) throw new Error('Keeper gate stayed open after the update');
      if (visited) break;
    }
    expect(visited).toBe(true);
    const resumed = new Simulation(deserialize(serialize(world)));
    for (const candidate of [sim, resumed]) {
      for (let tick = 0; tick < 640; tick++) {
        candidate.step();
        if (gateIsOpen(candidate.world.map.elData[gate]))
          throw new Error('Keeper gate stayed open after the update');
      }
    }
    expect(hashWorld(resumed.world)).toBe(hashWorld(world));
    expect(exhibitWaste(world, exhibit)).toBe(0);
    expect(world.exhibits.exhibitOf(wasteTile)).toBe(exhibit);
    expect(gateIsOpen(map.elData[gate])).toBe(false);

    map.setBarrierData(gateTile, gate, withBarrierCondition(map.elData[gate], 170));
    hire(sim, StaffKind.Handyman, 5);
    step(sim, 128);
    expect(barrierCondition(map.elData[gate])).toBe(255);
  });

  it('charges for refilling a placed feeder and lets an animal eat from that stock', () => {
    const { world, sim, exhibit, pathY } = builtEnclosure(3);
    const feeder = world.map.index(6, 4);
    sim.enqueue({ type: 'placeScenery', x: 6, y: 4, item: SceneryItem.ExhibitFeeder, rotation: 0 });
    sim.applyPendingCommands();
    const { map } = world;
    let element = map.firstElement(feeder);
    while (element >= 0 && map.elData[element] !== SceneryItem.ExhibitFeeder)
      element = map.nextElement(element);
    expect(element).toBeGreaterThanOrEqual(0);
    const animal = spawnAnimal(world, SPECIES_CATALOG[0], exhibit, feeder, AnimalSex.Female, 0);
    world.animals.cols.hunger[animal] = 25;
    step(sim, 32);
    expect(world.animals.cols.hunger[animal]).toBeLessThan(50);
    const keeper = hire(sim, StaffKind.Zookeeper, 5, pathY);
    assign(sim, keeper, exhibit);
    order(sim, keeper, 'clean-exhibits', false);
    for (let ticks = 0; exhibitWaste(world, exhibit) === 0 && ticks < 960; ticks++) sim.step();
    expect(exhibitWaste(world, exhibit)).toBe(1);
    expect(world.animals.cols.hunger[animal]).toBeGreaterThan(172);
    expect(feederStock(world, feeder)).toBe(31);
    expect(world.economy.monthlyTotals[LedgerCategory.AnimalFood]).toBe(-160);
  });

  it('books keeper wages separately at the weekly boundary', () => {
    const { sim, world } = fixture();
    hire(sim, StaffKind.Handyman);
    hire(sim, StaffKind.Zookeeper);
    world.tick = TICKS_PER_WEEK;
    sim.step();
    expect(world.economy.monthlyTotals[LedgerCategory.Wages]).toBe(-1250);
    expect(world.economy.monthlyTotals[LedgerCategory.KeeperWages]).toBe(-1750);
  });

  it('uses the path gate to service only explicitly assigned exhibits and books each refill', () => {
    const { sim, world, feeders, passages, open } = fixture();
    const id = hire(sim, StaffKind.Zookeeper);
    assign(sim, id, 1);
    expect(world.feedback.code).toBe(ZooResult.Ok);
    const cash = world.economy.cash;
    while (passages.length === 0 && world.tick < 320) sim.step();
    const staff = world.staff.cols;
    const inside = () =>
      world.exhibits.exhibitOf(world.map.index(staff.x[0] >> 8, staff.y[0] >> 8));
    expect(inside()).toBe(1);
    expect(feederStock(world, feeders[0])).toBe(0);
    step(sim, 48);
    expect(inside()).toBe(1);
    expect(feederStock(world, feeders[0])).toBe(0);
    step(sim, 600);
    expect(feeders.map((tile) => feederStock(world, tile))).toEqual([32, 0, 0]);
    expect(world.economy.monthlyTotals[LedgerCategory.AnimalFood]).toBe(-cash + world.economy.cash);
    expect(world.economy.monthlyTotals[LedgerCategory.AnimalFood]).toBeLessThan(0);
    expect(passages).toEqual([1, 1]);
    expect(open.size).toBe(0);
    expect(consumeFeederFood(world, feeders[0], 4)).toBe(4);
    expect(feederStock(deserialize(serialize(world)), feeders[0])).toBe(28);
  });

  it('returns to a painted gate approach from outside and only feeds and cleans inside its patrol', () => {
    const { sim, world, feeders, passages } = fixture();
    const staffId = hire(sim, StaffKind.Zookeeper, 1);
    recordExhibitWaste(world, feeders[0], 8);
    recordExhibitWaste(world, feeders[1], 16);
    sim.enqueue({ type: 'setStaffPatrolTile', staffId, x: 5, y: 5, enabled: true });
    sim.step();
    expect(world.staff.cols.x[world.staff.idToSlot[staffId]] >> 8).toBe(1);
    step(sim, 1000);
    expect(passages).toEqual([1, 1]);
    expect(feeders.map((tile) => feederStock(world, tile))).toEqual([32, 0, 0]);
    expect(exhibitWaste(world, 1)).toBe(0);
    expect(exhibitWaste(world, 2)).toBe(16);
  });

  it('leaves a queue and can reach a gate from the ordinary path network', () => {
    const { sim, world, feeders } = fixture();
    layPath(world, [[1, 4]], true);
    const id = hire(sim, StaffKind.Zookeeper, 1, 4);
    assign(sim, id, 1);
    step(sim, 980);
    expect(feederStock(world, feeders[0])).toBe(32);
  });

  it('ranks reachable exhibits by enabled work and cleans waste off-path', () => {
    const { sim, world, feeders, tile, passages } = fixture();
    const id = hire(sim, StaffKind.Zookeeper);
    order(sim, id, 'feed-animals', false);
    recordExhibitWaste(world, tile(5, 2), 15);
    recordExhibitWaste(world, tile(2, 2), 4);
    recordExhibitWaste(world, tile(8, 6), 200);
    while (exhibitWaste(world, 2) > 0 && world.tick < 1800) sim.step();
    expect(passages[0]).toBe(1);
    expect(passages).not.toContain(3);
    expect(exhibitWaste(world, 1)).toBe(0);
    expect(exhibitWaste(world, 2)).toBe(0);
    expect(exhibitWaste(world, 3)).toBe(200);
    expect(feederStock(world, feeders[0])).toBe(0);
  });

  it('caps visible waste without adding guest litter and removes decals when cleaned', () => {
    const { sim, world, tile } = fixture();
    for (const x of [5, 6]) for (const y of [2, 3, 4]) recordExhibitWaste(world, tile(x, y), 2);
    expect(exhibitWaste(world, 1)).toBe(12);
    const snapshot = createSnapshot({
      guests: 0,
      staff: 4,
      vehicles: 0,
      litter: 12,
      mapTiles: 144,
    });
    writeSnapshot(world, snapshot);
    expect(snapshot.litter.count).toBe(4);
    expect(world.litter.count).toBe(0);
    const id = hire(sim, StaffKind.Zookeeper);
    assign(sim, id, 1);
    step(sim, 1200);
    writeSnapshot(world, snapshot);
    expect(snapshot.litter.count).toBe(0);
  });

  it('records the health a keeper observes inside the exhibit', () => {
    const { sim, world, tile } = fixture();
    const slot = spawnAnimal(world, SPECIES_CATALOG[0], 1, tile(5, 3), AnimalSex.Female, 0);
    world.animals.cols.health[slot] = 73;
    const id = hire(sim, StaffKind.Zookeeper);
    assign(sim, id, 1);
    order(sim, id, 'feed-animals', false);
    let beforeCheck = -1;
    for (let ticks = 0; !world.keepers.healthChecks.has(1) && ticks < 1000; ticks++) {
      beforeCheck = world.animals.cols.health[slot];
      sim.step();
    }
    expect(world.keepers.healthChecks.get(1)?.lowestHealth).toBe(beforeCheck);
  });

  it('treats the sickest reachable resident before a refill or routine recheck', () => {
    const { sim, world, tile, feeders } = fixture();
    const species = SPECIES_CATALOG[0];
    const sick = spawnAnimal(world, species, 1, tile(5, 4), AnimalSex.Female, AnimalFlag.Sick);
    const injured = spawnAnimal(world, species, 1, tile(6, 4), AnimalSex.Male, 0);
    const cols = world.animals.cols;
    cols.health[sick] = 65;
    cols.health[injured] = 100;
    world.keepers.healthChecks.set(1, { tick: world.tick, lowestHealth: 100 });
    const id = hire(sim, StaffKind.Zookeeper);
    assign(sim, id, 1);
    order(sim, id, 'check-animal-health', false);
    step(sim, 40);
    expect(cols.flags[sick] & AnimalFlag.Sick).toBeTruthy();
    expect(cols.health[injured]).toBeLessThan(120);
    // Leave refill work waiting so the order of treatment remains observable.
    world.keepers.food.set(feeders[0], 0);
    order(sim, id, 'check-animal-health', true);
    const deadline = world.tick + 900;
    while (cols.flags[sick] & AnimalFlag.Sick && world.tick < deadline) sim.step();
    expect(cols.flags[sick] & AnimalFlag.Sick).toBe(0);
    expect(cols.health[sick]).toBeGreaterThan(175);
    expect(feederStock(world, feeders[0])).toBe(0);
    while (cols.health[injured] < 120 && world.tick < deadline) sim.step();
    expect(cols.health[injured]).toBeGreaterThan(175);
  });

  it.each(['fire', 'relocate', 'disable orders'] as const)(
    'keeps the gate closed when a visit is interrupted by %s',
    (reason) => {
      const { sim, world, open, passages, feeders } = fixture();
      const id = hire(sim, StaffKind.Zookeeper, 5);
      assign(sim, id, 1);
      while (passages.length === 0 && world.tick < 80) sim.step();
      expect(passages).toEqual([1]);
      expect(open.size).toBe(0);
      if (reason === 'fire') sim.enqueue({ type: 'fireStaff', staffId: id });
      else if (reason === 'relocate')
        sim.enqueue({ type: 'setPersonPosition', person: 'staff', personId: id, x: 8, y: 8 });
      else order(sim, id, 'feed-animals', false);
      step(sim, 320);
      expect(open.size).toBe(0);
      expect(feederStock(world, feeders[0])).toBe(0);
      if (reason === 'disable orders') expect(passages).toEqual([1, 1]);
      else expect(passages).toEqual([1]);
    },
  );

  it('repairs damaged barriers from the path when ordered', () => {
    const { sim, repair } = fixture();
    const id = hire(sim, StaffKind.Handyman);
    order(sim, id, 'repair-barriers', false);
    step(sim, 120);
    expect(repair.condition).toBe(100);
    order(sim, id, 'repair-barriers', true);
    step(sim, 320);
    expect(repair.condition).toBe(255);
  });

  it('rejects unknown exhibits and assignments to other roles and persists quarantine', () => {
    const { sim, world } = fixture();
    const handyman = hire(sim, StaffKind.Handyman);
    const keeper = hire(sim, StaffKind.Zookeeper);
    assign(sim, handyman, 1);
    expect(world.feedback.code).toBe(ZooResult.InvalidKeeper);
    assign(sim, keeper, 12);
    expect(world.feedback.code).toBe(ZooResult.InvalidExhibit);
    sim.enqueue({
      type: 'zoo',
      action: { type: 'setExhibitQuarantine', exhibitId: 1, quarantined: true },
    });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);
    expect(deserialize(serialize(world)).exhibitMetadata.get(1)?.quarantined).toBe(true);
  });

  it('continues an in-progress route and preserves assignments, stock, waste, and high-bit orders after loading', () => {
    const { sim, world, tile, passages, feeders } = fixture();
    const id = hire(sim, StaffKind.Zookeeper, 5);
    assign(sim, id, 1);
    order(sim, id, 'check-animal-health', false);
    recordExhibitWaste(world, tile(2, 2), 11);
    while (passages.length === 0 && world.tick < 80) sim.step();
    expect(passages).toEqual([1]);
    step(sim, 32);
    const loaded = deserialize(serialize(world));
    const resumed = new Simulation(loaded);
    const equal = fixture();
    const otherId = hire(equal.sim, StaffKind.Zookeeper, 5);
    assign(equal.sim, otherId, 1);
    order(equal.sim, otherId, 'check-animal-health', false);
    recordExhibitWaste(equal.world, equal.tile(2, 2), 11);
    step(equal.sim, world.tick);
    installAccess(loaded);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    for (const candidate of [sim, resumed, equal.sim]) step(candidate, 480);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(hashWorld(equal.world)).toBe(hashWorld(world));
    expect(feederStock(loaded, feeders[0])).toBe(32);
    expect(feederStock(loaded, feeders[1])).toBe(0);
    expect(exhibitWaste(loaded, 2)).toBe(11);
    expect(staffOrderEnabled(loaded, id, StaffOrder.CheckAnimalHealth)).toBe(false);
  });
});
