import { describe, expect, it } from 'vitest';
import { Z_STEP } from '../core/constants';
import { hashWorld } from '../core/hash';
import { World } from '../core/world';
import { deserialize, serialize } from '../../save/save';
import { extractMapData } from '../../worker/map-data';
import { planArea } from './area-tools';
import { LandResult } from './land-tool';
import { applyMapCommand, previewScenery } from './map-commands';
import { placePath } from './paths';
import { placeScenery, removeScenery, SCENERY_BY_ID, SceneryItem, SceneryResult } from './scenery';
import { OWNED, TileMap } from './tile-map';

const bridge = 1001 as SceneryItem;
const trellis = 1002 as SceneryItem;
const roof = 1003 as SceneryItem;

function ownedWorld(): World {
  const world = new World({ seed: 8, width: 12, height: 12 });
  world.map.fillFlat(4);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 100_000;
  return world;
}

describe('large scenery', () => {
  it('validates the full rotated footprint and charges once when the command succeeds', () => {
    const world = ownedWorld();
    const { map } = world;
    const placement = { type: 'placeScenery', x: 5, y: 5, item: bridge, rotation: 1 } as const;
    const cash = world.economy.cash;
    map.ownership[map.index(5, 6)] = 0;
    expect(previewScenery(world, placement)).toBe(SceneryResult.NotOwned);
    applyMapCommand(world, placement);
    expect(world.economy.cash).toBe(cash);
    expect(extractMapData(map).sceneryCount).toBe(0);

    map.ownership[map.index(5, 6)] = OWNED;
    expect(previewScenery(world, placement)).toBe(SceneryResult.Ok);
    applyMapCommand(world, placement);
    const chargedCash = world.economy.cash;
    expect(chargedCash).toBe(cash - SCENERY_BY_ID[bridge].priceCents);
    expect(placeScenery(map, 5, 6, SceneryItem.Shrub)).toBe(false);
    expect(extractMapData(map).sceneryCount).toBe(1);

    applyMapCommand(world, placement);
    expect(world.economy.cash).toBe(chargedCash);
    applyMapCommand(world, { type: 'removeScenery', x: 5, y: 6 });
    expect(extractMapData(map).sceneryCount).toBe(0);
    expect(placeScenery(map, 5, 5, SceneryItem.Shrub)).toBe(true);
    expect(placeScenery(map, 5, 6, SceneryItem.Shrub)).toBe(true);
  });

  it('refuses a multi-tile placement when only one element slot remains', () => {
    const map = new TileMap(12, 12, 1);
    map.fillFlat(4);
    map.ownership.fill(OWNED);

    expect(placeScenery(map, 5, 5, bridge)).toBe(false);
    expect(placeScenery(map, 5, 5, SceneryItem.Shrub)).toBe(true);
  });

  it('clears an object once when the brush touches several of its tiles or only its far tile', () => {
    const world = ownedWorld();
    expect(placeScenery(world.map, 5, 5, bridge)).toBe(true);
    const clear = { tool: 'clear', x: 5, y: 5, width: 2, height: 1 } as const;
    const plan = planArea(world, clear);
    expect(plan.result).toBe(LandResult.Ok);
    expect(plan.removed).toBe(1);
    expect(planArea(world, { ...clear, x: 6, width: 1 }).costCents).toBe(plan.costCents);
    const cash = world.economy.cash;
    applyMapCommand(world, { type: 'clearScenery', x: 6, y: 5, width: 1, height: 1 });
    expect(extractMapData(world.map).sceneryCount).toBe(0);
    expect(world.economy.cash).toBe(cash - SCENERY_BY_ID[bridge].removalPriceCents);
  });
});

describe('elevated walls and roofs', () => {
  it('lets a ground path pass beneath a wall but blocks the same edge at the wall height', () => {
    const world = ownedWorld();
    const { map } = world;
    const tile = map.index(5, 5);
    for (const z of [4, 8]) {
      expect(placePath(map, { x: 5, y: 5, z })).toBe(true);
      expect(placePath(map, { x: 6, y: 5, z })).toBe(true);
    }
    expect(map.edgeMask(map.walkNode(tile, 4 * Z_STEP)) & 1).toBe(1);
    expect(map.edgeMask(map.walkNode(tile, 8 * Z_STEP)) & 1).toBe(1);

    const highWall = {
      type: 'placeScenery',
      x: 5,
      y: 5,
      item: trellis,
      rotation: 0,
      z: 8,
    } as const;
    expect(previewScenery(world, highWall)).toBe(SceneryResult.Ok);
    applyMapCommand(world, highWall);

    expect(map.edgeMask(map.walkNode(tile, 4 * Z_STEP)) & 1).toBe(1);
    expect(map.edgeMask(map.walkNode(tile, 8 * Z_STEP)) & 1).toBe(0);
    expect(placeScenery(map, 5, 5, SceneryItem.Hedge)).toBe(true);
    expect(removeScenery(map, 5, 5, 0, false, 8)).toBe(trellis);
    expect(map.edgeMask(map.walkNode(tile, 4 * Z_STEP)) & 1).toBe(0);
    expect(map.edgeMask(map.walkNode(tile, 8 * Z_STEP)) & 1).toBe(1);
  });

  it('rejects a duplicate wall on the same physical edge at an overlapping level', () => {
    const world = ownedWorld();
    const { map } = world;
    expect(placeScenery(map, 5, 5, trellis, 0, 4)).toBe(true);

    const opposite = { x: 6, y: 5, item: trellis, rotation: 2 };
    expect(previewScenery(world, { ...opposite, z: 5 })).toBe(SceneryResult.Blocked);
    expect(previewScenery(world, { ...opposite, z: 6 })).toBe(SceneryResult.Ok);

    expect(placePath(map, { x: 5, y: 5 })).toBe(true);
    expect(placePath(map, { x: 6, y: 5 })).toBe(true);
    expect(map.edgeMask(map.index(6, 5)) & 4).toBe(0);
    expect(removeScenery(map, 5, 5, 0)).toBe(trellis);
    expect(previewScenery(world, { ...opposite, z: 4 })).toBe(SceneryResult.Ok);
    expect(map.edgeMask(map.index(6, 5)) & 4).toBe(4);
  });

  it('judges a hedge at the command boundary as an edge object sharing its path tile', () => {
    const world = ownedWorld();
    expect(placePath(world.map, { x: 5, y: 5 })).toBe(true);
    const placement = {
      type: 'placeScenery',
      x: 5,
      y: 5,
      item: SceneryItem.Hedge,
      rotation: 0,
    } as const;
    expect(previewScenery(world, placement)).toBe(SceneryResult.Ok);
    applyMapCommand(world, placement);
    expect(removeScenery(world.map, 5, 5, 0)).toBe(SceneryItem.Hedge);
  });

  it('retains elevated walls and roofs when terrain is lowered beneath them', () => {
    const world = ownedWorld();
    const { map } = world;
    expect(placeScenery(map, 5, 5, SceneryItem.Shrub)).toBe(true);
    expect(placeScenery(map, 5, 5, roof, 0, 8)).toBe(true);
    expect(placeScenery(map, 6, 5, trellis, 0, 8)).toBe(true);

    applyMapCommand(world, { type: 'lowerLand', x: 5, y: 5, width: 2, height: 1 });

    expect(map.heights[map.index(5, 5)]).toBe(3);
    expect(extractMapData(map).sceneryCount).toBe(2);
    expect(removeScenery(map, 5, 5, undefined, false, 8)).toBe(roof);
    expect(removeScenery(map, 6, 5, 0, false, 8)).toBe(trellis);
  });

  it('refuses to lower terrain when a roof would then exceed the scenario height cap', () => {
    const world = ownedWorld();
    const { map } = world;
    world.scenario.restrictions.maxConstructionHeight = 5;
    const placement = { type: 'placeScenery', x: 5, y: 5, item: roof, rotation: 0, z: 8 } as const;
    expect(previewScenery(world, placement)).toBe(SceneryResult.Ok);
    applyMapCommand(world, placement);

    applyMapCommand(world, { type: 'lowerLand', x: 5, y: 5, width: 1, height: 1 });

    expect(map.heights[map.index(5, 5)]).toBe(4);
    expect(extractMapData(map).sceneryCount).toBe(1);
  });

  it('places a roof at the specified height while leaving the path below usable', () => {
    const world = ownedWorld();
    const placement = { type: 'placeScenery', x: 5, y: 5, item: roof, rotation: 0, z: 7 } as const;
    expect(placePath(world.map, { x: 5, y: 5 })).toBe(true);
    expect(previewScenery(world, { ...placement, z: 3 })).not.toBe(SceneryResult.Ok);
    expect(previewScenery(world, placement)).toBe(SceneryResult.Ok);
    applyMapCommand(world, placement);
    expect(extractMapData(world.map).sceneryElements[2]).toBe(7);
    expect(world.map.pathElement(world.map.index(5, 5), 4)).toBeGreaterThanOrEqual(0);
  });
});

describe('scenery signs', () => {
  it('keeps a capped label unchanged when a save is reloaded', () => {
    const world = ownedWorld();
    const label = 'A'.repeat(47);
    applyMapCommand(world, {
      type: 'placeScenery',
      x: 5,
      y: 5,
      item: SceneryItem.SignBoard,
      text: `${label} B`,
    });
    const before = extractMapData(world.map).scenerySignText?.[0];
    const restored = deserialize(serialize(world));
    expect(extractMapData(restored.map).scenerySignText?.[0]).toBe(before);
    expect(before).toBe(label);
  });

  it('round-trips sign text and drops it when another object reuses the slot', () => {
    const world = ownedWorld();
    applyMapCommand(world, {
      type: 'placeScenery',
      x: 5,
      y: 5,
      item: SceneryItem.SignBoard,
      text: '  Café →  ',
    });
    const restored = deserialize(serialize(world));
    expect(extractMapData(restored.map).scenerySignText?.[0]).toBe('Café →');
    expect(hashWorld(restored)).toBe(hashWorld(world));
    applyMapCommand(restored, { type: 'removeScenery', x: 5, y: 5 });
    expect(placeScenery(restored.map, 5, 5, SceneryItem.Shrub)).toBe(true);
    expect(extractMapData(restored.map).scenerySignText?.[0]).toBeUndefined();
  });
});

describe('scenery terrain support', () => {
  it.each([1, 6, 7, 5, 10])(
    'keeps a statue level on slope mask %i through save and load',
    (mask) => {
      const world = ownedWorld();
      const { map } = world;
      const corners = [
        [5, 5],
        [6, 5],
        [6, 6],
        [5, 6],
      ];
      corners.forEach(([x, y], corner) => {
        map.vertexHeights[map.vertexIndex(x, y)] = 4 + ((mask >> corner) & 1);
      });
      map.refreshTile(map.index(5, 5));
      expect(placeScenery(world.map, 5, 5, SceneryItem.GardenStatue)).toBe(true);
      const restored = deserialize(serialize(world));
      expect(extractMapData(restored.map).sceneryElements[2]).toBe(5);
    },
  );

  it('sets the base from the two wall edge corners', () => {
    const { map } = ownedWorld();
    map.vertexHeights[map.vertexIndex(5, 5)] = 5;
    map.refreshTile(map.index(5, 5));
    expect(placeScenery(map, 5, 5, SceneryItem.StoneFence, 0)).toBe(true);
    expect(placeScenery(map, 5, 5, SceneryItem.StoneFence, 2)).toBe(true);
    expect(map.wallOnEdge(map.index(5, 5), 0, 4, 5)).toBe(true);
    expect(map.wallOnEdge(map.index(5, 5), 2, 4, 5)).toBe(false);
  });

  it('refuses a landmark spanning a tall cliff and elevated land pieces over water', () => {
    const world = ownedWorld();
    const { map } = world;
    const placement = { x: 5, y: 5, item: bridge, rotation: 1 };
    map.heights[map.index(5, 6)] = 8;
    expect(previewScenery(world, placement)).toBe(SceneryResult.TooSteep);
    map.waterLevel[map.index(5, 5)] = 6;
    expect(previewScenery(world, { ...placement, item: trellis, z: 9 })).toBe(
      SceneryResult.Underwater,
    );
    expect(previewScenery(world, { ...placement, item: roof, z: 9 })).toBe(
      SceneryResult.Underwater,
    );
  });
});

it('treats the low end of a landmark plinth as occupied in both placement orders', () => {
  const world = ownedWorld();
  const { map } = world;
  const lowTile = map.index(7, 5);
  const placement = { x: 5, y: 5, item: 2104 as SceneryItem, rotation: 0 };
  for (let y = 5; y <= 8; y++)
    for (let x = 5; x <= 6; x++) map.vertexHeights[map.vertexIndex(x, y)] = 5;
  for (let tile = 0; tile < map.width * map.height; tile++) map.refreshTile(tile);

  map.waterLevel[lowTile] = 6;
  expect(previewScenery(world, placement)).toBe(SceneryResult.Underwater);
  map.waterLevel[lowTile] = 0;
  expect(placePath(map, { x: 7, y: 5 })).toBe(true);
  expect(previewScenery(world, placement)).toBe(SceneryResult.Blocked);
  map.removeElement(lowTile, map.pathElement(lowTile, -1));
  expect(previewScenery(world, placement)).toBe(SceneryResult.Ok);
  expect(placeScenery(map, 5, 5, placement.item)).toBe(true);
  expect(extractMapData(map).sceneryElements[2]).toBe(5);
  applyMapCommand(world, { type: 'placePath', x: 7, y: 5 });
  expect(map.pathElement(lowTile, -1)).toBe(-1);
});
