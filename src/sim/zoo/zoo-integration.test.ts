import { deserialize, serialize } from '../../save/save';
import { expect, it } from 'vitest';
import { hashWorld } from '../core/hash';
import { flatWorld, layPath } from '../integration/fixtures';
import { Simulation } from '../core/simulation';
import { TICKS_PER_WEEK } from '../economy/calendar';
import { SceneryItem } from '../map/scenery';
import { LandMaterial } from '../map/styles';
import { Funding } from '../research/research';
import { parseScenarioFile } from '../scenario/scenario-file';
import starter from '../scenario/scenarios/starter.json';
import { AnimalPoseState } from './animal-presentation';
import { animalTile, spawnAnimal } from './animal-placement';
import { AnimalSex } from './animal-store';
import { SPECIES_CATALOG } from './species';
import { BarrierId, withBarrierCondition } from './barriers';
import { applyZooCommand } from './commands';
import { renderedScenery, KEEPER_GATE_CLOSED, KEEPER_GATE_OPEN } from '../../render/barrier-art';
import { extractMapData } from '../../worker/map-data';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { zooView } from '../../ui/zoo-data';

function buildEnclosure(sim: Simulation, end = 6) {
  for (let i = 3; i <= end; i++) {
    for (const [x, y, edge] of [
      [i, 3, 3],
      [i, end, 1],
      [3, i, 2],
      [end, i, 0],
    ]) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', barrierId: BarrierId.ChainLink, x, y, edge },
      });
    }
  }
  sim.applyPendingCommands();
  return sim.world.exhibits.exhibitOf(sim.world.map.index(4, 4));
}

it('refuses arrivals until a closed exhibit has a keeper gate facing a path', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const id = buildEnclosure(new Simulation(world));
  const cash = world.economy.cash;
  const purchase = () => applyZooCommand(world, { type: 'buyAnimal', exhibitId: id, speciesId: 1 });
  purchase();
  expect(world.animals.count).toBe(0);
  expect(world.economy.cash).toBe(cash);

  applyZooCommand(world, { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: false });
  purchase();
  expect(world.animals.count).toBe(0);
  expect(world.economy.cash).toBe(cash);

  layPath(world, [[4, 7]]);
  purchase();
  expect(world.animals.count).toBe(1);
  expect(world.economy.cash).toBeLessThan(cash);
});

it('names conflicting residents while accepting species that can share an exhibit', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const exhibitId = buildEnclosure(new Simulation(world), 8);
  layPath(world, [[4, 9]]);
  applyZooCommand(world, { type: 'setGate', x: 4, y: 8, edge: 1, gate: true, open: false });
  const buy = (speciesId: number) =>
    applyZooCommand(world, { type: 'buyAnimal', exhibitId, speciesId });
  buy(1);
  const cash = world.economy.cash;
  buy(4);
  expect(world.animals.count).toBe(1);
  expect(world.economy.cash).toBe(cash);
  expect(world.feedback.detail).toMatch(/American bison.*Plains zebra/i);
  buy(3);
  expect(world.animals.count).toBe(2);
});

it('reports how to correct a barrier or gate operation on an empty edge', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const at = { x: 4, y: 4, edge: 1 };
  applyZooCommand(world, { type: 'removeBarrier', ...at });
  expect(world.feedback.detail).toMatch(/select.*existing barrier/i);
  applyZooCommand(world, { type: 'setGate', ...at, gate: true, open: true });
  expect(world.feedback.detail).toMatch(/add.*keeper gate/i);
});

it('publishes the live exhibit and its buildable walls before and after buying a resident', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const sim = new Simulation(world);
  const id = buildEnclosure(sim);
  layPath(world, [[4, 7]]);
  expect(id).toBeGreaterThan(0);
  applyZooCommand(world, { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: false });

  const snapshot = createSnapshot({
    guests: 64,
    staff: 8,
    animals: 8,
    rides: 8,
    vehicles: 8,
    litter: 8,
  });
  const before = hashWorld(world);
  writeSnapshot(world, snapshot);
  expect(hashWorld(world)).toBe(before);
  const first = zooView(snapshot);
  expect(first?.exhibitOf[world.map.index(4, 4)]).toBe(id);
  expect(first?.exhibits.find((exhibit) => exhibit.id === id)).toMatchObject({
    area: 16,
    waste: 0,
    donations: 0,
  });
  expect(first?.exhibits.find((exhibit) => exhibit.id === id)?.suitability).toBeUndefined();
  const walls = () => {
    const { sceneryElements, sceneryCount } = extractMapData(world.map);
    return Array.from(
      { length: sceneryCount },
      (_, index) => renderedScenery(sceneryElements[index * 5 + 4])?.sprite,
    );
  };
  expect(walls()).toEqual(expect.arrayContaining([KEEPER_GATE_CLOSED, 'barrier-chain-link']));
  expect(walls()).toHaveLength(16);

  applyZooCommand(world, { type: 'buyAnimal', exhibitId: id, speciesId: 1 });
  expect(world.animals.count).toBe(1);
  writeSnapshot(world, snapshot);
  const suitability = () =>
    zooView(snapshot)?.exhibits.find((exhibit) => exhibit.id === id)?.suitability;
  const initial = suitability();
  expect(initial).toEqual(expect.any(Number));
  const wallTile = world.map.index(4, 6);
  const wall = world.map.firstElement(wallTile);
  const material = world.map.elData[wall];
  world.map.setBarrierData(wallTile, wall, withBarrierCondition(material, 100));
  const wornHash = hashWorld(world);
  writeSnapshot(world, snapshot);
  expect(hashWorld(world)).toBe(wornHash);
  expect(zooView(snapshot)?.exhibits[0]).toMatchObject({
    barrierRisks: [
      { speciesId: 1, issue: 'worn', edge: { tile: wallTile, direction: 1, level: 4 } },
    ],
  });
  world.map.setBarrierData(wallTile, wall, material);
  writeSnapshot(world, snapshot);
  expect(zooView(snapshot)?.exhibits[0]?.barrierRisks).toBeUndefined();
  sim.enqueue({
    type: 'zoo',
    action: { type: 'paintBiome', x0: 3, y0: 3, x1: 5, y1: 6, material: LandMaterial.SavannaGrass },
  });
  sim.applyPendingCommands();
  writeSnapshot(world, snapshot);
  expect(suitability()).toBeGreaterThan(initial!);

  sim.enqueue({
    type: 'zoo',
    action: { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: true },
  });
  sim.applyPendingCommands();
  writeSnapshot(world, snapshot);
  expect(walls()).toContain(KEEPER_GATE_OPEN);
  expect(zooView(snapshot)?.exhibitOf[world.map.index(4, 4)]).toBe(0);
  expect(zooView(snapshot)?.exhibits.find((exhibit) => exhibit.id === id)).toMatchObject({
    open: true,
    suitability: undefined,
  });
  expect(first?.exhibits.find((exhibit) => exhibit.id === id)?.suitability).toBeUndefined();
});

it('blocks zoo construction and purchases until their inventions complete', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const sim = new Simulation(world);
  const id = buildEnclosure(sim);
  layPath(world, [[4, 7]]);
  applyZooCommand(world, { type: 'setGate', x: 4, y: 6, edge: 1, gate: true, open: false });
  world.research.inventions = parseScenarioFile({
    ...starter,
    research: {},
    zoo: {
      enabled: true,
      research: [
        { kind: 'species', key: 'zebra', workUnits: 1 },
        { kind: 'barrier', key: 'glass', workUnits: 1 },
        { kind: 'habitat', key: 'exhibit-feeder', workUnits: 1 },
      ],
    },
  }).inventions;
  world.research.funding = Funding.Normal;
  world.research.enabledCategoryMask = 1 << 7;
  const build = () => {
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId: id } });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: BarrierId.Glass, x: 9, y: 4, edge: 0 },
    });
    sim.enqueue({ type: 'placeScenery', x: 4, y: 4, item: SceneryItem.ExhibitFeeder, rotation: 0 });
    sim.applyPendingCommands();
  };
  build();
  expect(world.animals.count).toBe(0);
  expect(world.map.firstElement(world.map.index(9, 4))).toBe(-1);
  expect(world.map.firstElement(world.map.index(4, 4))).toBe(-1);

  world.tick = TICKS_PER_WEEK;
  sim.step();
  build();
  expect(world.animals.count).toBe(1);
  expect(world.map.firstElement(world.map.index(9, 4))).toBeGreaterThanOrEqual(0);
  expect(world.map.firstElement(world.map.index(4, 4))).toBeGreaterThanOrEqual(0);
});

it('plays with reachable enrichment, improves welfare, and continues through a save', () => {
  const setup = (withToy: boolean) => {
    const world = flatWorld(12);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    const exhibit = buildEnclosure(sim);
    // Both parks have a toy across the exhibit boundary.
    sim.enqueue({ type: 'placeScenery', x: 2, y: 4, item: SceneryItem.PlayBall });
    if (withToy) sim.enqueue({ type: 'placeScenery', x: 5, y: 4, item: SceneryItem.PlayBall });
    sim.applyPendingCommands();
    spawnAnimal(world, SPECIES_CATALOG[1], exhibit, world.map.index(4, 4), AnimalSex.Female, 0);
    world.animals.cols.enrichment[0] = 30;
    return sim;
  };
  const enriched = setup(true);
  const control = setup(false);
  const { world } = enriched;
  const played = () => world.animals.cols.state[0] === AnimalPoseState.Playing;
  while (!played() && world.tick < 512) {
    enriched.step();
    control.step();
    expect(control.world.animals.cols.state[0]).not.toBe(AnimalPoseState.Playing);
  }
  expect(played()).toBe(true);
  expect(animalTile(world, 0)).toBe(world.map.index(5, 4));
  expect(world.animals.cols.enrichment[0]).toBeGreaterThan(200);

  const resumed = new Simulation(deserialize(serialize(world)));
  for (let i = 0; i < 32; i++) {
    resumed.step();
    enriched.step();
    control.step();
  }
  expect(hashWorld(resumed.world)).toBe(hashWorld(world));
  for (let i = 0; i < 320; i++) {
    enriched.step();
    control.step();
  }
  expect(world.animals.cols.happiness[0]).toBeGreaterThan(control.world.animals.cols.happiness[0]);

  while (!played() && world.tick < 1600) enriched.step();
  expect(played()).toBe(true);
  const opened = new Simulation(deserialize(serialize(world)));
  opened.enqueue({ type: 'zoo', action: { type: 'removeBarrier', x: 3, y: 4, edge: 2 } });
  enriched.enqueue({ type: 'removeScenery', x: 5, y: 4 });
  for (let i = 0; i < 8; i++) {
    enriched.step();
    opened.step();
  }
  expect(played()).toBe(false);
  expect(opened.world.animals.cols.state[0]).not.toBe(AnimalPoseState.Playing);
});
