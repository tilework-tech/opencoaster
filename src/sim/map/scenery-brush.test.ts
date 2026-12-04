import { expect, it } from 'vitest';
import { flatOwnedSim } from '../rides/coaster-fixtures';
import { FLOWER_BED, FLOWER_BED_COST_CENTS } from '../staff/grounds';
import { previewSceneryBrush } from './map-commands';
import { SCENERY_BY_ID, SceneryItem, SceneryResult } from './scenery';
import { ElementType } from './tile-map';

it('paints unique eligible tiles in order and charges only for successful placements', () => {
  const sim = flatOwnedSim();
  const { world } = sim;
  const { map } = world;
  const item = SceneryItem.OakTree;
  const price = SCENERY_BY_ID[item].priceCents;
  const brush = {
    item,
    rotation: 0,
    tiles: [
      { x: 4, y: 4 },
      { x: 5, y: 4 },
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      { x: 7, y: 4 },
      { x: 8, y: 4 },
    ],
  };
  map.ownership[map.index(5, 4)] = 0;
  map.waterLevel[map.index(6, 4)] = 4;
  world.economy.cash = price;
  const rngBefore = world.rng.state.slice();
  const preview = previewSceneryBrush(world, brush);

  expect(preview.map(({ x, result }) => [x, result])).toEqual([
    [4, SceneryResult.Ok],
    [5, SceneryResult.NotOwned],
    [6, SceneryResult.Underwater],
    [7, SceneryResult.InsufficientFunds],
    [8, SceneryResult.InsufficientFunds],
  ]);
  expect(world.economy.cash).toBe(price);

  sim.enqueue({ type: 'sceneryBrush', brush });
  sim.applyPendingCommands();
  expect(world.economy.cash).toBe(0);
  expect(world.rng.state).toEqual(rngBefore);
  expect(map.elType[map.firstElement(map.index(4, 4))]).toBe(ElementType.SmallScenery);
  expect(map.firstElement(map.index(7, 4))).toBe(-1);
});

it('plants and removes flower beds across a stroke without charging twice for an existing bed', () => {
  const sim = flatOwnedSim();
  const { world } = sim;
  const { map } = world;
  const tiles = [
    { x: 4, y: 4 },
    { x: 5, y: 4 },
    { x: 6, y: 4 },
  ];
  const bed = (x: number) => world.grounds[map.index(x, 4)] & FLOWER_BED;
  sim.enqueue({ type: 'placePath', x: 6, y: 4 });
  sim.enqueue({ type: 'setFlowerBed', x: 4, y: 4, enabled: true });
  sim.applyPendingCommands();
  const cash = world.economy.cash;
  const brush = { tiles, flowers: true };
  sim.enqueue({ type: 'sceneryBrush', brush });
  sim.applyPendingCommands();
  expect(world.economy.cash).toBe(cash - FLOWER_BED_COST_CENTS);
  expect([bed(4), bed(5), bed(6)]).toEqual([FLOWER_BED, FLOWER_BED, 0]);

  sim.enqueue({ type: 'sceneryBrush', brush: { ...brush, flowers: false } });
  sim.applyPendingCommands();
  expect([bed(4), bed(5), bed(6)]).toEqual([0, 0, 0]);
});
