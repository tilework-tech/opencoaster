import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { readCommand } from '../../multiplayer/commands';
import { AnimalInfo } from '../../worker/animal-snapshot';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { TILE_UNITS } from '../core/constants';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { economySystem } from '../economy/economy-system';
import { flatWorld, layPath } from '../integration/fixtures';
import { AnimalFlag } from './animal-store';
import { animalSystem } from './animal-system';
import { BarrierId } from './barriers';
import { ZooResult } from './commands';
import type { ExhibitIndex } from './exhibits';
import { SPECIES_BY_ID } from './species';

const FOX = 8;
const PEN = 7;
const WIDTH = 16;
const PEN_TILES = Array.from({ length: 100 }, (_, i) => 17 + (i % 10) + WIDTH * Math.floor(i / 10));

function habitat({ weak = false, food = true } = {}) {
  const members = new Set(PEN_TILES);
  let breached = false;
  const exhibitIndex = {
    exhibitOf: (tile: number) => (members.has(tile) ? PEN : 0),
    tiles: (id: number) => (id === PEN ? PEN_TILES : []),
    composition: (id: number) =>
      id === PEN
        ? {
            area: members.size,
            terrain: { 0: 40, 14: 60 },
            foliage: { 2: 40 },
            water: 10,
            rocks: 10,
            shelterCapacity: 20,
            enrichment: 20,
            minElevation: 4,
            maxElevation: 4,
          }
        : undefined,
    keeperAccess: {
      gates: () => [{ exhibitId: PEN, insideTile: 18, pathTile: 2 }],
      setGatePassage() {},
      feederTiles: () => [],
      barriersAt: () => [],
      repairBarrier() {},
    },
    viewingTiles: () => [],
    edgeOpen: () => true,
    foodAvailable: (tile: number) => food && tile === 18,
    weakestBarrier: () =>
      weak
        ? {
            strength: 1,
            height: 1,
            climbProof: false,
            condition: 1,
            outsideTile: 16,
            breach() {
              breached = true;
              members.clear();
            },
          }
        : undefined,
  } satisfies ExhibitIndex & Record<string, unknown>;
  return { exhibitIndex, members, didBreach: () => breached };
}

function park(options?: Parameters<typeof habitat>[0]) {
  const world = flatWorld(WIDTH, 7, 4);
  world.scenario.zoo = { enabled: true };
  const fixture = habitat(options);
  world.exhibits = fixture.exhibitIndex;
  for (const tile of PEN_TILES.slice(90)) world.map.waterLevel[tile] = 6;
  return { sim: new Simulation(world), ...fixture };
}

function send(sim: Simulation, action: Record<string, unknown>) {
  const command = readCommand({ type: 'zoo', action });
  expect(command).not.toBeNull();
  sim.enqueue(command!);
  sim.applyPendingCommands();
  return sim.world.feedback.code;
}

function buy(sim: Simulation, sex: 0 | 1 = 0) {
  expect(send(sim, { type: 'buyAnimal', speciesId: FOX, exhibitId: PEN, sex })).toBe(ZooResult.Ok);
  return sim.world.feedback.subject;
}

function stepAnimals(sim: Simulation, count: number) {
  for (let i = 0; i < count; i++) {
    animalSystem.update(sim.world);
    sim.world.tick++;
  }
}

function currentTile(sim: Simulation, slot: number) {
  const { x, y } = sim.world.animals.cols;
  return Math.floor(y[slot] / TILE_UNITS) * WIDTH + Math.floor(x[slot] / TILE_UNITS);
}

describe('zoo animal commands and simulation', () => {
  it('purchases into the exhibit, publishes usable details and credits a sale', () => {
    const { sim, members } = park();
    const start = sim.world.economy.cash;
    const animalId = buy(sim);
    const snapshot = createSnapshot({
      animals: 2,
      guests: 0,
      staff: 0,
      vehicles: 0,
      litter: 0,
      rides: 0,
    });
    writeSnapshot(sim.world, snapshot);
    expect(snapshot.animals.count).toBe(1);
    expect(snapshot.animalIds[0]).toBe(animalId);
    expect(snapshot.animals.data[3] >>> 16).toBe(FOX);
    expect(snapshot.animalInfo[AnimalInfo.Exhibit]).toBe(PEN);
    expect(snapshot.animalInfo[AnimalInfo.Health]).toBeGreaterThan(0);
    expect(members.has(currentTile(sim, 0))).toBe(true);
    const afterBuy = sim.world.economy.cash;
    expect(afterBuy).toBeLessThan(start);
    expect(send(sim, { type: 'sellAnimal', animalId })).toBe(ZooResult.Ok);
    expect(sim.world.economy.cash).toBeGreaterThan(afterBuy);
    expect(sim.world.economy.cash).toBeLessThan(start);
    expect(sim.world.animals.isAlive(animalId)).toBe(false);
  });

  it('validates adoption, safe release, money and enclosure without partial writes', () => {
    const { sim } = park();
    const { world } = sim;
    const invalid = { type: 'buyAnimal', speciesId: 255, exhibitId: PEN };
    const before = hashWorld(world);
    expect(send(sim, invalid)).not.toBe(ZooResult.Ok);
    expect(send(sim, { ...invalid, speciesId: FOX, exhibitId: 88 })).not.toBe(ZooResult.Ok);
    expect(hashWorld(world)).toBe(before);
    world.economy.cash = 0;
    expect(send(sim, { ...invalid, speciesId: FOX })).not.toBe(ZooResult.Ok);
    expect(world.animals.count).toBe(0);
    expect(world.economy.cash).toBe(0);
    world.economy.cash = 1_000_000;
    expect(send(sim, { type: 'adoptAnimal', speciesId: FOX, exhibitId: PEN })).toBe(ZooResult.Ok);
    const id = world.feedback.subject;
    const cash = world.economy.cash;
    expect(world.animals.cols.flags[0] & AnimalFlag.Adopted).toBeTruthy();
    expect(send(sim, { type: 'releaseAnimal', animalId: id })).toBe(ZooResult.Ok);
    expect(world.animals.count).toBe(0);
    expect(world.economy.cash).toBe(cash);
  });

  it('moves inside the enclosure, seeks water and food, and adjusts happiness gradually', () => {
    const { sim, members } = park();
    buy(sim);
    sim.step();
    const { cols } = sim.world.animals;
    cols.thirst[0] = 65;
    cols.hunger[0] = 75;
    cols.happiness[0] = 50;
    const start = currentTile(sim, 0);
    const visited = new Set<number>();
    for (let i = 0; i < 160; i++) {
      const old = cols.happiness[0];
      stepAnimals(sim, 8);
      expect(Math.abs(cols.happiness[0] - old)).toBeLessThanOrEqual(8);
      visited.add(currentTile(sim, 0));
    }
    expect([...visited].every((tile) => members.has(tile))).toBe(true);
    expect([...visited].some((tile) => tile !== start)).toBe(true);
    expect(cols.thirst[0]).toBeGreaterThan(65);
    expect(cols.hunger[0]).toBeGreaterThan(75);
    expect(cols.happiness[0]).toBeGreaterThan(50);
  });

  it('records sickness and death after severe neglect and publishes park news', () => {
    const { sim } = park({ food: false });
    const id = buy(sim);
    const { cols } = sim.world.animals;
    cols.health[0] = 50;
    cols.hunger[0] = 0;
    cols.happiness[0] = 0;
    stepAnimals(sim, 513);
    expect(cols.flags[0] & AnimalFlag.Sick).toBeTruthy();
    expect(sim.world.economy.parkNews.some((item) => /sick/i.test(item.text))).toBe(true);
    stepAnimals(sim, 4096);
    expect(sim.world.animals.isAlive(id)).toBe(false);
    expect(sim.world.economy.parkNews.some((item) => /died/i.test(item.text))).toBe(true);
  });

  it('delays birth until gestation, admits juveniles and preserves the continuation across saves', () => {
    const { sim } = park();
    const mother = buy(sim, 0);
    buy(sim, 1);
    sim.world.tick = TICKS_PER_MONTH;
    stepAnimals(sim, 1);
    expect(
      sim.world.animals.cols.pregnancyTicks[sim.world.animals.idToSlot[mother]],
    ).toBeGreaterThan(0);
    expect(sim.world.animals.count).toBe(2);

    const loaded = new Simulation(deserialize(serialize(sim.world)));
    loaded.world.exhibits = habitat().exhibitIndex;
    expect(hashWorld(loaded.world)).toBe(hashWorld(sim.world));
    stepAnimals(sim, 2 * TICKS_PER_MONTH);
    stepAnimals(loaded, 2 * TICKS_PER_MONTH);
    expect(hashWorld(loaded.world)).toBe(hashWorld(sim.world));
    expect(sim.world.animals.count).toBeGreaterThan(2);
    expect(
      Array.from(sim.world.animals.cols.flags.subarray(0, sim.world.animals.count)).some(
        (flags) => flags & AnimalFlag.Juvenile,
      ),
    ).toBe(true);
  });

  it('breaches a weak barrier at the month boundary and captures only into a valid habitat', () => {
    const { sim, didBreach } = park({ weak: true });
    const id = buy(sim);
    sim.world.tick = TICKS_PER_MONTH - 1;
    stepAnimals(sim, 1);
    expect(didBreach()).toBe(false);
    expect(send(sim, { type: 'captureAnimal', animalId: id, exhibitId: PEN })).not.toBe(
      ZooResult.Ok,
    );
    stepAnimals(sim, 1);
    expect(didBreach()).toBe(true);
    expect(sim.world.animals.cols.exhibit[0]).toBe(0);
    expect(
      sim.world.economy.parkNews.some((item) => /escaped.*barrier.*capture/i.test(item.text)),
    ).toBe(true);
    expect(send(sim, { type: 'captureAnimal', animalId: id, exhibitId: PEN })).not.toBe(
      ZooResult.Ok,
    );
    sim.world.exhibits = habitat().exhibitIndex;
    expect(send(sim, { type: 'captureAnimal', animalId: id, exhibitId: PEN })).toBe(ZooResult.Ok);
    expect(sim.world.animals.cols.exhibit[0]).toBe(PEN);
  });

  it('reaches an available feeder when the more urgent water need cannot be met', () => {
    const { sim } = park();
    const world = sim.world;
    world.map.waterLevel.fill(0);
    world.exhibits = { ...world.exhibits, foodAvailable: (tile) => tile === PEN_TILES[69] };
    buy(sim);
    world.animals.cols.thirst[0] = 40;
    world.animals.cols.hunger[0] = 100;
    stepAnimals(sim, 800);
    expect(world.animals.cols.hunger[0]).toBeGreaterThan(200);
  });

  it('rechecks the surviving adults before conception at the month boundary', () => {
    const { sim } = park();
    const mother = buy(sim, 0);
    const sire = buy(sim, 1);
    const { animals } = sim.world;
    animals.cols.ageDays[animals.idToSlot[sire]] = SPECIES_BY_ID[FOX]!.lifespanDays - 1;
    sim.world.tick = TICKS_PER_MONTH;
    stepAnimals(sim, 1);
    expect(animals.isAlive(sire)).toBe(false);
    expect(animals.cols.pregnancyTicks[animals.idToSlot[mother]]).toBe(0);
  });

  it('recovers park rating after the latest escape ages out', () => {
    const { sim } = park({ weak: true });
    buy(sim);
    const { world } = sim;
    world.guests.spawn();
    world.economy.inputs.happyGuests = 1;
    world.tick = TICKS_PER_MONTH;
    animalSystem.update(world);
    economySystem.update(world);
    const withEscape = world.economy.parkRating;
    world.tick = 2 * TICKS_PER_MONTH;
    economySystem.update(world);
    expect(world.economy.parkRating).toBeGreaterThan(withEscape);
  });

  it('breaches a built exhibit after loading and captures the same animal in a reinforced exhibit', () => {
    const world = flatWorld(WIDTH, 7, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    const wall = (x: number, y: number, edge: number, barrierId = BarrierId.Concrete) =>
      expect(send(sim, { type: 'placeBarrier', x, y, edge, barrierId })).toBe(ZooResult.Ok);
    for (const start of [3, 9]) {
      for (let x = start; x < start + 3; x++) {
        // Put the vulnerable edge on the outside tile.
        if (x === 3) wall(x, 2, 1, BarrierId.Wood);
        else wall(x, 3, 3);
        wall(x, 5, 1);
      }
      for (let y = 3; y <= 5; y++) {
        wall(start, y, 2);
        wall(start + 2, y, 0);
      }
    }
    layPath(world, [
      [4, 6],
      [10, 6],
    ]);
    for (const x of [4, 10]) {
      expect(send(sim, { type: 'setGate', x, y: 5, edge: 1, gate: true, open: false })).toBe(
        ZooResult.Ok,
      );
    }
    const weakTile = world.map.index(3, 3);
    const weak = world.exhibits.exhibitOf(weakTile);
    const strong = world.exhibits.exhibitOf(world.map.index(9, 3));
    expect(weak).toBeGreaterThan(0);
    expect(strong).toBeGreaterThan(0);
    expect(send(sim, { type: 'buyAnimal', speciesId: FOX, exhibitId: weak })).toBe(ZooResult.Ok);
    const id = world.feedback.subject;
    expect(send(sim, { type: 'buyAnimal', speciesId: FOX, exhibitId: strong })).toBe(ZooResult.Ok);
    const resident = world.feedback.subject;
    world.tick = TICKS_PER_MONTH;
    const restored = new Simulation(deserialize(serialize(world)));
    for (const run of [sim, restored]) {
      run.step();
      const { exhibits, map, animals } = run.world;
      expect(exhibits.isOpen?.(weak)).toBe(true);
      expect(map.wallAcrossEdge(weakTile, 3, 4)).toBe(false);
      expect(animals.cols.exhibit[animals.idToSlot[id]]).toBe(0);
      expect(animals.cols.exhibit[animals.idToSlot[resident]]).toBe(strong);
      expect(send(run, { type: 'adoptOutAnimal', animalId: resident })).toBe(ZooResult.Ok);
      expect(send(run, { type: 'captureAnimal', animalId: id, exhibitId: strong })).toBe(
        ZooResult.Ok,
      );
      expect(animals.cols.exhibit[animals.idToSlot[id]]).toBe(strong);
    }
    expect(hashWorld(restored.world)).toBe(hashWorld(world));
  });

  it('produces the same result for a seed and command sequence without drawing from the park RNG', () => {
    const run = () => {
      const { sim } = park();
      const rngBefore = sim.world.rng.state.slice();
      buy(sim);
      buy(sim, 1);
      stepAnimals(sim, 5000);
      expect(sim.world.rng.state).toEqual(rngBefore);
      return hashWorld(sim.world);
    };
    expect(run()).toBe(run());
  });
});
