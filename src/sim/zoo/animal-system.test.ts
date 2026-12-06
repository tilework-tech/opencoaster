import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { readCommand } from '../../multiplayer/commands';
import { AnimalInfo } from '../../worker/animal-snapshot';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { TILE_UNITS } from '../core/constants';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { RATING_REFRESH_TICKS, TICKS_PER_MONTH } from '../economy/calendar';
import { economySystem } from '../economy/economy-system';
import { worldParkRating } from '../economy/park-rating';
import { GuestState, GuestThought, HEADING_NONE } from '../guests/guest-store';
import { beginSitting } from '../guests/resting';
import { flatWorld, layPath, row } from '../integration/fixtures';
import { PathAddition, setPathAddition } from '../map/paths';
import { placeAnimal, spawnAnimal } from './animal-placement';
import { AnimalPoseState } from './animal-presentation';
import { AnimalFlag, AnimalSex } from './animal-store';
import { animalSystem } from './animal-system';
import { BarrierId, withBarrierCondition } from './barriers';
import { ZooResult } from './commands';
import type { ExhibitIndex } from './exhibits';
import { SPECIES_BY_ID } from './species';

const LION = 0;
const ZEBRA = 1;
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
            edge: { tile: 17, direction: 2, level: 4 },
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

function buy(sim: Simulation, sex: 0 | 1 = 0, speciesId = FOX) {
  expect(send(sim, { type: 'buyAnimal', speciesId, exhibitId: PEN, sex })).toBe(ZooResult.Ok);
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

  it('recaptures the same escapee at home after repair across a save', () => {
    const { sim } = park({ weak: true });
    const id = buy(sim);
    sim.world.tick = TICKS_PER_MONTH;
    stepAnimals(sim, 1);
    const bytes = serialize(sim.world);
    const loaded = new Simulation(deserialize(bytes));
    const { world } = loaded;
    world.exhibits = sim.world.exhibits;
    const rng = [...world.rng.state];
    const action = { type: 'captureAnimal', animalId: id };
    expect(send(loaded, action)).not.toBe(ZooResult.Ok);
    // Closing the exhibit allows recapture even if its barriers are weak for the species.
    world.exhibits = habitat({ weak: true }).exhibitIndex;
    expect(send(loaded, action)).toBe(ZooResult.Ok);
    expect(world.animals.cols.exhibit[world.animals.idToSlot[id]]).toBe(PEN);
    expect(send(loaded, action)).not.toBe(ZooResult.Ok);
    const news = world.economy.parkNews.filter(({ text }) => /recaptured/i.test(text));
    expect(news).toHaveLength(1);
    expect(news[0]).toMatchObject({ positive: true, text: expect.stringMatching(/tranquilized/i) });
    expect([...world.rng.state]).toEqual(rng);

    for (const version of [49, 50]) {
      const oldSave = withoutColumns(bytes, version, allWorldViews(sim.world), []);
      const old = new Simulation(deserialize(oldSave));
      old.world.exhibits = habitat().exhibitIndex;
      expect(send(old, action)).not.toBe(ZooResult.Ok);
      expect(send(old, { ...action, exhibitId: PEN })).toBe(ZooResult.Ok);
      expect(old.world.animals.cols.exhibit[old.world.animals.idToSlot[id]]).toBe(PEN);
    }
  });

  it('gives a newborn its own position inside the exhibit', () => {
    const { sim } = park();
    const mother = buy(sim);
    buy(sim, 1);
    const { animals } = sim.world;
    animals.cols.pregnancyTicks[animals.idToSlot[mother]] = 1;
    stepAnimals(sim, 1);
    const juvenile = [...animals.cols.flags.subarray(0, animals.count)].findIndex(
      (flags) => flags & AnimalFlag.Juvenile,
    );
    expect(juvenile).toBeGreaterThanOrEqual(0);
    const adult = animals.idToSlot[mother];
    expect(currentTile(sim, juvenile)).not.toBe(currentTile(sim, adult));
    expect(sim.world.exhibits.exhibitOf(currentTile(sim, juvenile))).toBe(PEN);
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
    // Wear the outside wooden barrier below the fox's escape power so it breaches on month boundary.
    const outsideWoodTile = world.map.index(3, 2);
    const woodEl = world.map.firstElement(outsideWoodTile);
    world.map.setBarrierData(
      outsideWoodTile,
      woodEl,
      withBarrierCondition(world.map.elData[woodEl]!, 60),
    );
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

function guestOnPath(sim: Simulation, x: number, y: number): number {
  const { guests, map } = sim.world;
  const slot = guests.spawn();
  const g = guests.cols;
  g.x[slot] = x * TILE_UNITS + TILE_UNITS / 2;
  g.y[slot] = y * TILE_UNITS + TILE_UNITS / 2;
  g.z[slot] = map.terrainHeightAt(g.x[slot], g.y[slot]);
  g.heading[slot] = HEADING_NONE;
  g.targetRide[slot] = -1;
  g.happiness[slot] = g.happinessTarget[slot] = 220;
  g.energy[slot] = g.hunger[slot] = g.thirst[slot] = 200;
  return guests.slotToId[slot];
}

describe('zoo predation and escapes', () => {
  it('lets a predator pursue and eat prey bought into the same exhibit, startling a viewer', () => {
    const { sim } = park({ food: false });
    const { world } = sim;
    const { animals, guests } = world;
    const prey = buy(sim, 0, ZEBRA);
    const hunter = buy(sim, 0, LION);
    const preySlot = animals.idToSlot[prey];
    const hunterSlot = animals.idToSlot[hunter];
    animals.cols.x[preySlot] += 2 * TILE_UNITS;
    animals.cols.hunger[hunterSlot] = 95;
    layPath(world, row(0, 1, 10));
    world.exhibits = { ...world.exhibits, viewingTiles: () => row(0, 1, 10).map(([x]) => x) };
    const watcherSlot = guests.idToSlot[guestOnPath(sim, 3, 0)];
    guests.cols.state[watcherSlot] = GuestState.Viewing;
    guests.cols.viewingExhibit[watcherSlot] = PEN;
    guests.cols.viewingGoal[watcherSlot] = 4;
    const rngBefore = world.rng.state.slice();

    stepAnimals(sim, 8);
    expect(animals.isAlive(prey)).toBe(true);
    expect(animals.cols.x[hunterSlot]).toBeGreaterThan(TILE_UNITS * 1.5);
    const loaded = new Simulation(deserialize(serialize(world)));
    loaded.world.exhibits = world.exhibits;
    for (let i = 0; i < 512 && animals.isAlive(prey); i++) {
      stepAnimals(sim, 1);
      stepAnimals(loaded, 1);
    }
    expect(hashWorld(loaded.world)).toBe(hashWorld(world));

    expect(animals.isAlive(prey)).toBe(false);
    expect(animals.isAlive(hunter)).toBe(true);
    expect(animals.cols.hunger[animals.idToSlot[hunter]]).toBeGreaterThan(200);
    expect(world.economy.parkNews).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/lion.*ate.*zebra/i),
        positive: false,
      }),
    );
    expect(guests.cols.state[watcherSlot]).toBe(GuestState.Wandering);
    expect(guests.cols.happinessTarget[watcherSlot]).toBeLessThan(220);
    expect(world.rng.state).toEqual(rngBefore);
  });

  it('does not deliver a second litter when a newborn reuses an eaten mother’s ID', () => {
    const { sim } = park({ food: false });
    const { world } = sim;
    const { animals } = world;
    for (let id = 0; id <= 16; id++) {
      if (id === 0 || id === 8) {
        const tile = id === 0 ? PEN_TILES[9] : PEN_TILES[0];
        const slot = spawnAnimal(world, SPECIES_BY_ID[ZEBRA]!, PEN, tile, AnimalSex.Female, 0);
        animals.cols.pregnancyTicks[slot] = 1;
      } else if (id === 16) {
        const slot = spawnAnimal(world, SPECIES_BY_ID[LION]!, PEN, PEN_TILES[0], AnimalSex.Male, 0);
        animals.cols.hunger[slot] = 95;
      } else {
        spawnAnimal(world, SPECIES_BY_ID[FOX]!, 0, 0, AnimalSex.Female, 0);
      }
    }

    stepAnimals(sim, 1);

    expect(world.economy.parkNews.filter(({ positive }) => positive)).toHaveLength(1);
    expect(animals.count).toBe(17);
  });

  it('makes guests flee a breached exhibit and applies a casualty penalty when the lion catches one', () => {
    const { sim } = park({ weak: true });
    const { world } = sim;
    const hunter = buy(sim, 0, LION);
    world.animals.cols.hunger[world.animals.idToSlot[hunter]] = 95;
    layPath(world, row(1, 1, 3));
    const guest = guestOnPath(sim, 1, 1);
    const guestSlot = world.guests.idToSlot[guest];
    // The witness is within sight of the dead end but outside the lion's initial panic radius.
    layPath(world, [[3, 2]]);
    const witness = guestOnPath(sim, 3, 2);
    const startX = world.guests.cols.x[guestSlot];
    world.tick = TICKS_PER_MONTH;

    sim.step();
    expect(world.guests.isAlive(guest)).toBe(true);
    expect(world.guests.cols.x[guestSlot]).toBeGreaterThan(startX);
    expect(world.guests.cols.thought0[guestSlot]).toBe(GuestThought.FrightenedByAnimal);
    const escapeRating = worldParkRating(world).casualties;
    const displayedEscapeRating = world.economy.parkRating;
    let witnessHappiness = 0;
    for (let i = 0; i < 640 && world.guests.isAlive(guest); i++) {
      witnessHappiness = world.guests.cols.happinessTarget[world.guests.idToSlot[witness]];
      sim.step();
    }

    expect(world.guests.isAlive(guest)).toBe(false);
    expect(world.guests.isAlive(witness)).toBe(true);
    expect(world.guests.cols.happinessTarget[world.guests.idToSlot[witness]]).toBeLessThan(
      witnessHappiness,
    );
    expect(world.animals.cols.hunger[world.animals.idToSlot[hunter]]).toBeGreaterThan(200);
    expect(world.economy.parkNews).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/escaped lion.*ate.*guest/i),
        positive: false,
      }),
    );
    expect(worldParkRating(world).casualties).toBeLessThan(escapeRating);
    while (world.tick <= TICKS_PER_MONTH + RATING_REFRESH_TICKS) sim.step();
    expect(world.economy.parkRating).toBeLessThan(displayedEscapeRating);
  });

  it('clears a caught guest’s bench claim and leaves riders on the same tile alone', () => {
    const { sim } = park({ weak: true });
    const { world } = sim;
    const lion = buy(sim, 0, LION);
    world.animals.cols.hunger[world.animals.idToSlot[lion]] = 95;
    layPath(world, [[0, 1]]);
    setPathAddition(world.map, 0, 1, PathAddition.Bench);
    const rider = guestOnPath(sim, 0, 1);
    world.guests.cols.state[world.guests.idToSlot[rider]] = GuestState.Riding;
    const sitter = guestOnPath(sim, 0, 1);
    expect(beginSitting(world, world.guests.idToSlot[sitter], WIDTH)).toBe(true);
    expect(world.seatOwners.size).toBe(1);
    world.tick = TICKS_PER_MONTH;

    stepAnimals(sim, 1);

    expect(world.guests.isAlive(sitter)).toBe(false);
    expect(world.guests.isAlive(rider)).toBe(true);
    expect(world.seatOwners.size).toBe(0);
  });

  it('spooks guests on a herbivore escape and allows recapture without casualties', () => {
    const { sim } = park({ weak: true });
    const { world } = sim;
    const zebra = buy(sim, 0, ZEBRA);
    layPath(world, row(1, 1, 3));
    const guest = guestOnPath(sim, 1, 1);
    const slot = world.guests.idToSlot[guest];
    const startX = world.guests.cols.x[slot];
    world.tick = TICKS_PER_MONTH;

    sim.step();
    expect(world.guests.cols.x[slot]).toBeGreaterThan(startX);
    expect(world.guests.cols.thought0[slot]).toBe(GuestThought.FrightenedByAnimal);
    for (let i = 0; i < 160; i++) sim.step();
    expect(world.guests.isAlive(guest)).toBe(true);
    expect(world.economy.parkNews.some(({ text }) => /ate.*guest/i.test(text))).toBe(false);
    world.exhibits = habitat().exhibitIndex;
    expect(send(sim, { type: 'captureAnimal', animalId: zebra, exhibitId: PEN })).toBe(
      ZooResult.Ok,
    );
  });

  it('keeps guest updates and the RNG identical in ordinary parks even with dormant zoo data', () => {
    const make = (withAnimal: boolean) => {
      const { sim } = park({ weak: true });
      if (withAnimal) {
        const lion = buy(sim, 0, LION);
        placeAnimal(sim.world, sim.world.animals.idToSlot[lion], 0, WIDTH);
      }
      delete sim.world.scenario.zoo;
      layPath(sim.world, row(1, 0, 4));
      guestOnPath(sim, 1, 1);
      sim.world.tick = TICKS_PER_MONTH;
      for (let i = 0; i < 128; i++) sim.step();
      return sim.world;
    };
    const ordinary = make(false);
    const dormant = make(true);
    expect(dormant.guests.arrays()).toEqual(ordinary.guests.arrays());
    expect(dormant.rng.state).toEqual(ordinary.rng.state);
    expect(dormant.economy.parkNews).toEqual(ordinary.economy.parkNews);
  });

  it('allows recapturing an escaped Lion back into a closed all-wood exhibit', () => {
    const world = flatWorld(WIDTH, 7, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    for (let x = 3; x <= 7; x++) {
      expect(send(sim, { type: 'placeBarrier', x, y: 3, edge: 3, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
      expect(send(sim, { type: 'placeBarrier', x, y: 7, edge: 1, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
    }
    for (let y = 3; y <= 7; y++) {
      expect(send(sim, { type: 'placeBarrier', x: 3, y, edge: 2, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
      expect(send(sim, { type: 'placeBarrier', x: 7, y, edge: 0, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
    }
    layPath(world, [[5, 8]]);
    expect(send(sim, { type: 'setGate', x: 5, y: 7, edge: 1, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const exhibitId = world.exhibits.exhibitOf(world.map.index(5, 5));
    expect(exhibitId).toBeGreaterThan(0);
    expect(send(sim, { type: 'buyAnimal', speciesId: LION, exhibitId })).toBe(ZooResult.Ok);
    const lionId = world.feedback.subject;
    world.tick = TICKS_PER_MONTH;
    sim.step();
    expect(world.animals.cols.exhibit[world.animals.idToSlot[lionId]]).toBe(0);
    expect(world.exhibits.isOpen?.(exhibitId)).toBe(true);
    // Repair the breached wood fence in 1 click -> still all-wood, now closed!
    expect(send(sim, { type: 'repairExhibitBarriers', exhibitId })).toBe(ZooResult.Ok);
    expect(world.exhibits.isOpen?.(exhibitId)).toBe(false);
    // Recapture into the closed all-wood exhibit succeeds!
    expect(send(sim, { type: 'captureAnimal', animalId: lionId })).toBe(ZooResult.Ok);
    expect(world.animals.cols.exhibit[world.animals.idToSlot[lionId]]).toBe(exhibitId);
  });

  it('hunts and eats a guest dropped into a Lion exhibit via setPersonPosition and emits predation event + news', () => {
    const { sim } = park({ food: true });
    const { world } = sim;
    const lionId = buy(sim, 0, LION);
    const lionSlot = world.animals.idToSlot[lionId];
    // Lion is completely full (hunger = 255) — still hunts guests dropped in its exhibit!
    world.animals.cols.hunger[lionSlot] = 255;
    layPath(world, [[0, 1]]);
    const guestId = guestOnPath(sim, 0, 1);
    // Drop guest inside the Lion's exhibit 3 tiles away from the Lion
    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 4, y: 1 });
    sim.applyPendingCommands();
    expect(world.exhibits.exhibitOf(world.map.index(4, 1))).toBe(PEN);

    let predationVisual = false;
    let predationAudio = false;
    for (let i = 0; i < 160 && world.guests.isAlive(guestId); i++) {
      sim.step();
      if (world.visualEvents.recent(world.tick).some((ev) => ev.kind === 'predation')) {
        predationVisual = true;
      }
      if (world.audioEvents.some((ev) => ev.type === 'predation')) {
        predationAudio = true;
      }
    }
    expect(world.guests.isAlive(guestId)).toBe(false);
    expect(predationVisual).toBe(true);
    expect(predationAudio).toBe(true);
    expect(world.animals.cols.state[world.animals.idToSlot[lionId]]).toBe(AnimalPoseState.Eating);
    expect(world.economy.parkNews).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/Emergency! Lion #\d+ ate Guest \d+!/),
        positive: false,
      }),
    );
  });

  it('escaped Lion reliably catches and eats nearby guests even when freshly fed', () => {
    const { sim } = park({ weak: true });
    const { world } = sim;
    const lionId = buy(sim, 0, LION);
    // Freshly fed Lion (hunger = 255) — must still aggressively hunt guests on escape!
    world.animals.cols.hunger[world.animals.idToSlot[lionId]] = 255;
    layPath(world, row(1, 0, 10));
    const guestId = guestOnPath(sim, 5, 1);
    world.tick = TICKS_PER_MONTH;

    let predationVisual = false;
    for (let i = 0; i < 320 && world.guests.isAlive(guestId); i++) {
      sim.step();
      if (world.visualEvents.recent(world.tick).some((ev) => ev.kind === 'predation')) {
        predationVisual = true;
      }
    }
    expect(world.guests.isAlive(guestId)).toBe(false);
    expect(predationVisual).toBe(true);
    expect(world.economy.parkNews).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/Emergency! An escaped Lion #\d+ ate Guest \d+!/),
        positive: false,
      }),
    );
  });

  it('keeps Red Fox safely contained in an intact all-wood exhibit across a month boundary', () => {
    const world = flatWorld(WIDTH, 7, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    for (let x = 3; x <= 6; x++) {
      expect(send(sim, { type: 'placeBarrier', x, y: 3, edge: 3, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
      expect(send(sim, { type: 'placeBarrier', x, y: 6, edge: 1, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
    }
    for (let y = 3; y <= 6; y++) {
      expect(send(sim, { type: 'placeBarrier', x: 3, y, edge: 2, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
      expect(send(sim, { type: 'placeBarrier', x: 6, y, edge: 0, barrierId: BarrierId.Wood })).toBe(
        ZooResult.Ok,
      );
    }
    layPath(world, [[4, 7]]);
    expect(send(sim, { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const exhibitId = world.exhibits.exhibitOf(world.map.index(4, 4));
    expect(send(sim, { type: 'buyAnimal', speciesId: FOX, exhibitId })).toBe(ZooResult.Ok);
    const foxId = world.feedback.subject;
    world.tick = TICKS_PER_MONTH;
    sim.step();
    expect(world.animals.cols.exhibit[world.animals.idToSlot[foxId]]).toBe(exhibitId);
    expect(world.exhibits.isOpen?.(exhibitId)).toBe(false);
  });

  it('re-adopts an animal still inside an exhibit as soon as a broken barrier is repaired and resumes movement', () => {
    const world = flatWorld(WIDTH, 7, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    for (let x = 3; x <= 6; x++) {
      expect(
        send(sim, { type: 'placeBarrier', x, y: 3, edge: 3, barrierId: BarrierId.Glass }),
      ).toBe(ZooResult.Ok);
      expect(
        send(sim, { type: 'placeBarrier', x, y: 6, edge: 1, barrierId: BarrierId.Glass }),
      ).toBe(ZooResult.Ok);
    }
    for (let y = 3; y <= 6; y++) {
      expect(
        send(sim, { type: 'placeBarrier', x: 3, y, edge: 2, barrierId: BarrierId.Glass }),
      ).toBe(ZooResult.Ok);
      expect(
        send(sim, { type: 'placeBarrier', x: 6, y, edge: 0, barrierId: BarrierId.Glass }),
      ).toBe(ZooResult.Ok);
    }
    layPath(world, [[4, 7]]);
    expect(send(sim, { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const exhibitId = world.exhibits.exhibitOf(world.map.index(4, 4));
    expect(send(sim, { type: 'buyAnimal', speciesId: ZEBRA, exhibitId })).toBe(ZooResult.Ok);
    const zebraId = world.feedback.subject;
    // Advance once so the live simulation is running while the zebra is enclosed
    sim.step();
    // Break a barrier while the zebra is still standing inside the enclosure
    const wallTile = world.map.index(3, 3);
    const wallEl = world.map.firstElement(wallTile);
    world.map.setBarrierData(wallTile, wallEl, withBarrierCondition(world.map.elData[wallEl]!, 0));
    sim.step();
    expect(world.exhibits.isOpen?.(exhibitId)).toBe(true);
    // Zebra is immediately flagged as escaped because the enclosure opened
    expect(world.animals.cols.exhibit[world.animals.idToSlot[zebraId]]).toBe(0);
    // Repair the barrier while the zebra is still inside
    expect(send(sim, { type: 'repairExhibitBarriers', exhibitId })).toBe(ZooResult.Ok);
    expect(world.exhibits.isOpen?.(exhibitId)).toBe(false);
    // Zebra is immediately re-adopted into exhibitId (no longer Escaped!)
    const slot = world.animals.idToSlot[zebraId];
    expect(world.animals.cols.exhibit[slot]).toBe(exhibitId);
    expect(world.animals.cols.escapeExhibit[slot]).toBe(0);
    // And resumes moving normally!
    const startX = world.animals.cols.x[slot];
    const startY = world.animals.cols.y[slot];
    for (let i = 0; i < 64; i++) sim.step();
    const moved =
      world.animals.cols.x[world.animals.idToSlot[zebraId]] !== startX ||
      world.animals.cols.y[world.animals.idToSlot[zebraId]] !== startY;
    expect(moved).toBe(true);
  });
});
