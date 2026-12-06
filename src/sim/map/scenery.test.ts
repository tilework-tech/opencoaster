import { describe, expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { OWNED, ElementType, PathFlag } from './tile-map';
import {
  placeScenery,
  removeScenery,
  SCENERY_CATALOG,
  SceneryItem,
  sceneryPlacementResult,
  SceneryResult,
} from './scenery';
import { applyMapCommand, previewPathRun, previewScenery } from './map-commands';
import { PathResult, placePath, placePathOutcome } from './paths';
import { World } from '../core/world';
import { GuestState, spawnGuest } from '../guests/guest-store';
import { guestSystem } from '../guests/guest-system';
import { setParkEntrance } from '../guests/park';
import { isReachable } from '../pathfinding';

describe('place scenery', () => {
  it('places a catalog item as a map element on owned dry land', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    const tile = map.index(5, 5);
    map.ownership[tile] = OWNED;
    map.waterLevel[tile] = 0;
    const before = map.elementCount;
    expect(placeScenery(map, 5, 5, SceneryItem.OakTree)).toBe(true);
    expect(map.elementCount).toBe(before + 1);
    const element = map.firstElement(tile);
    expect(map.elType[element]).toBe(ElementType.SmallScenery);
    expect(map.elData[element]).toBe(SceneryItem.OakTree);
  });

  it('rejects scenery placement on unowned tiles and under water', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    expect(placeScenery(map, 5, 5, SceneryItem.Shrub)).toBe(false);
    const tile = map.index(6, 5);
    map.ownership[tile] = OWNED;
    map.waterLevel[tile] = map.heights[tile] + 1;
    expect(placeScenery(map, 6, 5, SceneryItem.Shrub)).toBe(false);
  });

  it('stores a two-level clearance for stone fencing', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    const tile = map.index(5, 5);
    map.ownership[tile] = OWNED;

    expect(placeScenery(map, 5, 5, SceneryItem.StoneFence)).toBe(true);
    const element = map.firstElement(tile);
    expect(map.elClear[element] - map.elBase[element]).toBe(2);
  });
});

describe('scenery placement result', () => {
  it('reports why a tile refuses scenery without changing the map', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    const owned = map.index(5, 5);
    map.ownership[owned] = OWNED;
    const before = map.elementCount;

    expect(sceneryPlacementResult(map, 5, 5, SceneryItem.Shrub)).toBe(SceneryResult.Ok);
    expect(sceneryPlacementResult(map, 6, 6, SceneryItem.Shrub)).toBe(SceneryResult.NotOwned);
    expect(sceneryPlacementResult(map, 99, 0, SceneryItem.Shrub)).toBe(SceneryResult.Invalid);
    expect(sceneryPlacementResult(map, 5, 5, SceneryItem.Shrub, 4)).toBe(SceneryResult.Invalid);
    map.waterLevel[owned] = map.heights[owned] + 1;
    expect(sceneryPlacementResult(map, 5, 5, SceneryItem.Shrub)).toBe(SceneryResult.Underwater);
    map.waterLevel[owned] = 0;
    expect(placeScenery(map, 5, 5, SceneryItem.Shrub)).toBe(true);
    expect(sceneryPlacementResult(map, 5, 5, SceneryItem.Shrub)).toBe(SceneryResult.Blocked);
    expect(map.elementCount).toBe(before + 1);
  });

  it('stores the rotation the piece was placed with', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    const tile = map.index(4, 4);
    map.ownership[tile] = OWNED;
    expect(placeScenery(map, 4, 4, SceneryItem.WoodenFence, 3)).toBe(true);
    expect(map.elFlags[map.firstElement(tile)]).toBe(3);
  });

  it('stores four walls on separate edges of one tile and rejects a duplicate edge', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(0);
    map.ownership[map.index(4, 4)] = OWNED;

    expect(
      [0, 1, 2, 3].map((edge) => placeScenery(map, 4, 4, SceneryItem.WoodenFence, edge)),
    ).toEqual([true, true, true, true]);
    expect(placeScenery(map, 4, 4, SceneryItem.StoneFence, 2)).toBe(false);
    const flags: number[] = [];
    for (
      let element = map.firstElement(map.index(4, 4));
      element >= 0;
      element = map.nextElement(element)
    )
      if (map.elType[element] === ElementType.SmallScenery) flags.push(map.elFlags[element]!);
    expect(flags.sort()).toEqual([0, 1, 2, 3]);
  });

  it('removes the selected wall edge when several walls share a tile', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.ownership.fill(OWNED);
    const tile = map.index(4, 4);
    while (map.firstElement(tile) >= 0) map.removeElement(tile, map.firstElement(tile));
    for (const edge of [0, 1, 2, 3])
      expect(placeScenery(map, 4, 4, SceneryItem.WoodenFence, edge)).toBe(true);

    expect(removeScenery(map, 4, 4, 2)).toBe(SceneryItem.WoodenFence);
    const flags: number[] = [];
    for (
      let element = map.firstElement(map.index(4, 4));
      element >= 0;
      element = map.nextElement(element)
    )
      if (map.elType[element] === ElementType.SmallScenery) flags.push(map.elFlags[element]!);
    expect(flags.sort()).toEqual([0, 1, 3]);
  });

  it('blocks path movement only across the wall edge', () => {
    const world = new World({ seed: 8, width: 12, height: 12 });
    const map = world.map;
    map.fillFlat(0);
    map.ownership.fill(0);
    const tile = map.index(4, 4);
    map.ownership[tile] = OWNED;
    const east = tile + 1;
    map.ownership[east] = OWNED;
    map.addElement(tile, ElementType.Path, 0, 1, PathFlag.Edges & 1, 0);
    map.addElement(east, ElementType.Path, 0, 1, PathFlag.Edges & 4, 0);
    expect(map.edgeMask(tile) & 1).toBe(1);
    expect(placeScenery(map, 4, 4, SceneryItem.Hedge, 0)).toBe(true);

    expect(map.edgeMask(tile) & 1).toBe(0);
    expect(map.edgeMask(east) & 4).toBe(0);
  });
});

describe('pass-through arches and gates with paths and guests', () => {
  function parkWorld(): World {
    const world = new World({ seed: 23, width: 16, height: 16 });
    world.map.fillFlat(2);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 500_000;
    return world;
  }

  const passThroughArches = SCENERY_CATALOG.filter((item) => item.passThrough);

  it.each(passThroughArches.map((item) => [item.name, item.id] as const))(
    '%s can be placed over an existing path and queue, and paths can be built under it',
    (_name, itemId) => {
      // Order 1: path & queue first, then arch over them
      const world1 = parkWorld();
      expect(placePathOutcome(world1.map, { x: 6, y: 6 })).toBe(PathResult.Ok);
      expect(placePathOutcome(world1.map, { x: 7, y: 6, queue: true })).toBe(PathResult.Ok);
      expect(previewScenery(world1, { x: 6, y: 6, item: itemId, rotation: 0 })).toBe(
        SceneryResult.Ok,
      );
      applyMapCommand(world1, { type: 'placeScenery', x: 6, y: 6, item: itemId, rotation: 0 });
      expect(world1.map.pathElement(world1.map.index(6, 6), 2)).toBeGreaterThanOrEqual(0);
      expect(world1.map.pathElement(world1.map.index(7, 6), 2)).toBeGreaterThanOrEqual(0);
      // Stacking a second scenery piece on the same tile is still blocked
      expect(previewScenery(world1, { x: 6, y: 6, item: SceneryItem.RoseArch, rotation: 0 })).toBe(
        SceneryResult.Blocked,
      );

      // Order 2: arch first, then path & queue through it
      const world2 = parkWorld();
      expect(placeScenery(world2.map, 6, 6, itemId, 0)).toBe(true);
      const previews = previewPathRun(world2, [
        { x: 6, y: 6 },
        { x: 7, y: 6, queue: true },
      ]);
      expect(previews.map((p) => p.result)).toEqual([PathResult.Ok, PathResult.Ok]);
      expect(placePathOutcome(world2.map, { x: 6, y: 6 })).toBe(PathResult.Ok);
      expect(placePathOutcome(world2.map, { x: 7, y: 6, queue: true })).toBe(PathResult.Ok);
    },
  );

  it('keeps non-pass-through solid scenery blocking paths in both placement orders', () => {
    const world = parkWorld();
    expect(placePath(world.map, { x: 5, y: 5 })).toBe(true);
    expect(previewScenery(world, { x: 5, y: 5, item: SceneryItem.OakTree, rotation: 0 })).toBe(
      SceneryResult.Blocked,
    );
    expect(previewScenery(world, { x: 5, y: 5, item: SceneryItem.GardenStatue, rotation: 0 })).toBe(
      SceneryResult.Blocked,
    );

    expect(placeScenery(world.map, 8, 5, SceneryItem.GardenStatue, 0)).toBe(true);
    expect(previewPathRun(world, [{ x: 8, y: 5 }])[0]?.result).toBe(PathResult.Blocked);
    expect(placePathOutcome(world.map, { x: 8, y: 5 })).toBe(PathResult.Blocked);
  });

  it('lets guests walk right underneath a pass-through gate on a footpath', () => {
    const world = parkWorld();
    for (let x = 4; x <= 10; x++) expect(placePath(world.map, { x, y: 6 })).toBe(true);
    // Place both a 1x1 RoseArch and a 2x1 Serpentlintel Arch over the footpath
    expect(placeScenery(world.map, 6, 6, SceneryItem.RoseArch, 0)).toBe(true);
    expect(placeScenery(world.map, 8, 6, 1009 as SceneryItem, 1)).toBe(true);

    const startTile = world.map.index(4, 6);
    const endTile = world.map.index(10, 6);
    expect(isReachable(world, startTile, endTile)).toBe(true);

    setParkEntrance(world, 10, 6);
    expect(spawnGuest(world)).toBe(true);
    const g = world.guests.cols;
    g.x[0] = 4 * TILE_UNITS + TILE_UNITS / 2;
    g.y[0] = 6 * TILE_UNITS + TILE_UNITS / 2;
    g.z[0] = 2 * Z_STEP;
    g.state[0] = GuestState.Leaving;

    let passedRoseArch = false;
    let passedSerpentArch = false;
    let reachedFarSide = false;
    for (let tick = 0; tick < 4000 && world.guests.count > 0; tick++) {
      guestSystem.update(world);
      world.tick++;
      if (world.guests.count === 0) {
        reachedFarSide = true;
        break;
      }
      const gx = g.x[0]! >> 8;
      if (gx === 6) passedRoseArch = true;
      if (gx === 8) passedSerpentArch = true;
      if (gx >= 9) {
        reachedFarSide = true;
        break;
      }
    }
    expect(passedRoseArch).toBe(true);
    expect(passedSerpentArch).toBe(true);
    expect(reachedFarSide).toBe(true);
  });
});
