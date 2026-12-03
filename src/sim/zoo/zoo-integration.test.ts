import { expect, it } from 'vitest';
import { hashWorld } from '../core/hash';
import { flatWorld } from '../integration/fixtures';
import { Simulation } from '../core/simulation';
import { TICKS_PER_WEEK } from '../economy/calendar';
import { SceneryItem } from '../map/scenery';
import { LandMaterial } from '../map/styles';
import { Funding } from '../research/research';
import { parseScenarioFile } from '../scenario/scenario-file';
import starter from '../scenario/scenarios/starter.json';
import { BarrierId } from './barriers';
import { applyZooCommand } from './commands';
import { renderedScenery, KEEPER_GATE_CLOSED, KEEPER_GATE_OPEN } from '../../render/barrier-art';
import { extractMapData } from '../../worker/map-data';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { zooView } from '../../ui/zoo-data';

function buildEnclosure(sim: Simulation) {
  for (let i = 3; i <= 6; i++) {
    for (const [x, y, edge] of [
      [i, 3, 3],
      [i, 6, 1],
      [3, i, 2],
      [6, i, 0],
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

it('publishes the live exhibit and its buildable walls before and after buying a resident', () => {
  const world = flatWorld(12);
  world.scenario.zoo = { enabled: true };
  const sim = new Simulation(world);
  const id = buildEnclosure(sim);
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
