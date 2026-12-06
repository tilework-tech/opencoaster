import { describe, expect, it } from 'vitest';
import { readCommand } from '../../multiplayer/commands';
import { deserialize, serialize } from '../../save/save';
import type { Command } from '../core/commands';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { flatWorld, layPath } from '../integration/fixtures';
import { placeScenery, SceneryItem } from '../map/scenery';
import { ElementType, Surface } from '../map/tile-map';
import { createRide } from '../rides/ride-operations';
import { RideType } from '../rides/ride-types';
import {
  BARRIER_CATALOG,
  BarrierId,
  barrierCondition,
  barrierDefinition,
  barrierIsGate,
  FULL_BARRIER_CONDITION,
  gateIsOpen,
  withBarrierCondition,
} from './barriers';
import { barrierRepairCost, previewZooWall } from './barrier-actions';
import { ZooResult } from './commands';
import { ExhibitGrid } from './exhibit-grid';
import type { BarrierAction } from './barrier-actions';

function zooPark() {
  const world = flatWorld(12, 84);
  world.scenario.zoo = { enabled: true };
  return new Simulation(world);
}

function apply(sim: Simulation, command: Command) {
  sim.enqueue(command);
  sim.applyPendingCommands();
  return sim.world.feedback.code;
}

function zoo(sim: Simulation, action: BarrierAction) {
  return apply(sim, { type: 'zoo', action });
}

function barrier(sim: Simulation, x: number, y: number, edge: number, barrierId = BarrierId.Wood) {
  expect(zoo(sim, { type: 'placeBarrier', x, y, edge, barrierId })).toBe(ZooResult.Ok);
}

function enclose(sim: Simulation, x0 = 3, x1 = 4, material = BarrierId.Wood) {
  for (let x = x0; x <= x1; x++) {
    barrier(sim, x, 3, 3, material);
    barrier(sim, x, 4, 1, material);
  }
  for (const y of [3, 4]) {
    barrier(sim, x0, y, 2, material);
    barrier(sim, x1, y, 0, material);
  }
}

function exhibit(sim: Simulation, x = 3, y = 3) {
  const { map, exhibits } = sim.world;
  return exhibits.exhibitOf(map.index(x, y));
}

describe('zoo barrier commands', () => {
  it('charges only successful construction and addresses a shared edge from both sides', () => {
    const sim = zooPark();
    const { map, economy } = sim.world;
    const before = economy.cash;
    barrier(sim, 3, 3, 0);
    const spent = economy.cash;
    const wall = map.firstElement(map.index(3, 3));
    expect(map.elType[wall]).toBe(ElementType.Wall);
    expect(spent).toBeLessThan(before);
    expect(
      zoo(sim, { type: 'placeBarrier', x: 4, y: 3, edge: 2, barrierId: BarrierId.Wood }),
    ).not.toBe(ZooResult.Ok);
    expect(economy.cash).toBe(spent);
    expect(
      zoo(sim, { type: 'placeBarrier', x: 4, y: 3, edge: 2, barrierId: BarrierId.ChainLink }),
    ).toBe(ZooResult.Ok);
    expect(economy.cash).toBe(spent - BARRIER_CATALOG[BarrierId.ChainLink]!.cost);
    expect(barrierDefinition(map.elData[map.firstElement(map.index(3, 3))])?.id).toBe(
      BarrierId.ChainLink,
    );
    expect(zoo(sim, { type: 'removeBarrier', x: 4, y: 3, edge: 2 })).toBe(ZooResult.Ok);
    expect(map.wallAcrossEdge(map.index(3, 3), 0, 4)).toBe(false);
  });

  it('replaces a broken barrier in-place (preserving gate state) and re-closes the exhibit', () => {
    const sim = zooPark();
    const { map, economy } = sim.world;
    enclose(sim, 3, 4, BarrierId.Wood);
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);
    expect(zoo(sim, { type: 'setGate', x: 3, y: 4, edge: 1, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const gateTile = map.index(3, 4);
    let gateEl = -1;
    for (let e = map.firstElement(gateTile); e >= 0; e = map.nextElement(e)) {
      if ((map.elFlags[e] & 3) === 1 && barrierIsGate(map.elData[e])) gateEl = e;
    }
    expect(gateEl).toBeGreaterThanOrEqual(0);
    // Break the gate barrier to condition 0 -> exhibit opens
    map.setBarrierData(gateTile, gateEl, withBarrierCondition(map.elData[gateEl], 0));
    sim.step();
    expect(exhibit(sim)).toBe(0);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(true);

    // Hover preview over the broken barrier reports valid replacement
    const preview = previewZooWall(
      sim.world,
      { type: 'placeBarrier', x: 3, y: 4, edge: 1, barrierId: BarrierId.Wood },
      economy.cash,
      () => [],
    );
    expect(preview?.valid).toBe(true);
    expect(preview?.addsElement).toBe(false);

    // Placing the same or stronger material over the broken edge replaces it in-place, preserves gate, re-closes exhibit
    const cashBefore = economy.cash;
    expect(
      zoo(sim, { type: 'placeBarrier', x: 3, y: 4, edge: 1, barrierId: BarrierId.Glass }),
    ).toBe(ZooResult.Ok);
    expect(economy.cash).toBe(cashBefore - BARRIER_CATALOG[BarrierId.Glass]!.cost);
    expect(exhibit(sim)).toBe(id);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(false);
    let replaced = -1;
    for (let e = map.firstElement(gateTile); e >= 0; e = map.nextElement(e)) {
      if ((map.elFlags[e] & 3) === 1 && barrierDefinition(map.elData[e])) replaced = e;
    }
    expect(replaced).toBeGreaterThanOrEqual(0);
    expect(barrierDefinition(map.elData[replaced])?.id).toBe(BarrierId.Glass);
    expect(barrierCondition(map.elData[replaced])).toBe(FULL_BARRIER_CONDITION);
    expect(barrierIsGate(map.elData[replaced])).toBe(true);
    expect(gateIsOpen(map.elData[replaced])).toBe(false);
  });

  it('uses selected or adjacent barrier material for standalone keeper gates instead of always Wood', () => {
    const sim = zooPark();
    const { map } = sim.world;
    // Explicit barrierId on empty edge
    expect(
      zoo(sim, {
        type: 'setGate',
        x: 3,
        y: 3,
        edge: 0,
        gate: true,
        open: false,
        barrierId: BarrierId.Glass,
      }),
    ).toBe(ZooResult.Ok);
    const explicitEl = map.firstElement(map.index(3, 3));
    expect(barrierDefinition(map.elData[explicitEl])?.id).toBe(BarrierId.Glass);
    expect(barrierIsGate(map.elData[explicitEl])).toBe(true);

    // Adjacent barrier material when barrierId is omitted
    barrier(sim, 6, 3, 1, BarrierId.Concrete);
    expect(zoo(sim, { type: 'setGate', x: 7, y: 3, edge: 1, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const adjacentEl = map.firstElement(map.index(7, 3));
    expect(barrierDefinition(map.elData[adjacentEl])?.id).toBe(BarrierId.Concrete);
    expect(barrierIsGate(map.elData[adjacentEl])).toBe(true);

    // Adjacent stronger barrier material wins even if a weaker barrierId (Wood) is selected in Zoo Tools
    barrier(sim, 6, 5, 1, BarrierId.Concrete);
    expect(
      zoo(sim, {
        type: 'setGate',
        x: 7,
        y: 5,
        edge: 1,
        gate: true,
        open: false,
        barrierId: BarrierId.Wood,
      }),
    ).toBe(ZooResult.Ok);
    const strongAdjacentEl = map.firstElement(map.index(7, 5));
    expect(barrierDefinition(map.elData[strongAdjacentEl])?.id).toBe(BarrierId.Concrete);
    expect(barrierIsGate(map.elData[strongAdjacentEl])).toBe(true);

    // Falls back to strongest unlocked containment barrier (Concrete, never weak Wood) when isolated
    expect(zoo(sim, { type: 'setGate', x: 9, y: 9, edge: 0, gate: true, open: false })).toBe(
      ZooResult.Ok,
    );
    const fallbackEl = map.firstElement(map.index(9, 9));
    expect(barrierDefinition(map.elData[fallbackEl])?.id).toBe(BarrierId.Concrete);

    // Even when Wood is passed as preferredId on an isolated edge, standalone gate defaults to Concrete
    expect(
      zoo(sim, {
        type: 'setGate',
        x: 9,
        y: 8,
        edge: 0,
        gate: true,
        open: false,
        barrierId: BarrierId.Wood,
      }),
    ).toBe(ZooResult.Ok);
    const woodPreferredEl = map.firstElement(map.index(9, 8));
    expect(barrierDefinition(map.elData[woodPreferredEl])?.id).toBe(BarrierId.Concrete);
  });

  it('repairs all broken and worn exhibit barriers in one click and re-closes an open exhibit', () => {
    const sim = zooPark();
    const { map, economy } = sim.world;
    enclose(sim, 3, 4, BarrierId.Glass);
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);

    // Break one barrier completely (condition = 0 -> exhibit opens) and wear another to 120
    const brokenTile = map.index(3, 3);
    const brokenEl = map.firstElement(brokenTile);
    const wornTile = map.index(4, 4);
    const wornEl = map.firstElement(wornTile);
    map.setBarrierData(brokenTile, brokenEl, withBarrierCondition(map.elData[brokenEl], 0));
    map.setBarrierData(wornTile, wornEl, withBarrierCondition(map.elData[wornEl], 120));
    sim.step();
    expect(exhibit(sim)).toBe(0);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(true);

    const glass = BARRIER_CATALOG[BarrierId.Glass]!;
    const expectedCost = barrierRepairCost(glass, 0) + barrierRepairCost(glass, 120);
    const cashBefore = economy.cash;
    expect(zoo(sim, { type: 'repairExhibitBarriers', exhibitId: id })).toBe(ZooResult.Ok);
    expect(economy.cash).toBe(cashBefore - expectedCost);
    expect(barrierCondition(map.elData[brokenEl])).toBe(FULL_BARRIER_CONDITION);
    expect(barrierCondition(map.elData[wornEl])).toBe(FULL_BARRIER_CONDITION);
    expect(exhibit(sim)).toBe(id);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(false);
  });

  it('deletes an open empty exhibit cleanly and clears keeper assignments while refusing closed exhibits', () => {
    const sim = zooPark();
    enclose(sim, 3, 4, BarrierId.Wood);
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);
    sim.world.keepers.assignments.set(0, [id]);
    // Refuses while closed
    expect(zoo(sim, { type: 'deleteExhibit', exhibitId: id })).toBe(ZooResult.Invalid);
    expect(sim.world.exhibitMetadata.has(id)).toBe(true);
    // Open the enclosure by removing a barrier
    expect(zoo(sim, { type: 'removeBarrier', x: 3, y: 3, edge: 3 })).toBe(ZooResult.Ok);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(true);
    // Delete succeeds, removes metadata and stale keeper assignment
    expect(zoo(sim, { type: 'deleteExhibit', exhibitId: id })).toBe(ZooResult.Ok);
    expect(sim.world.exhibitMetadata.has(id)).toBe(false);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(false);
    expect(sim.world.keepers.assignments.has(0)).toBe(false);
  });

  it('opens a keeper gate for walking and closes the same crossing on demand', () => {
    const sim = zooPark();
    const { map } = sim.world;
    layPath(sim.world, [
      [3, 3],
      [4, 3],
    ]);
    const left = map.index(3, 3);
    const gate = { type: 'setGate', x: 3, y: 3, edge: 0, gate: true } as const;
    expect(map.edgeMask(left) & 1).toBe(1);
    expect(zoo(sim, { ...gate, open: false })).toBe(ZooResult.Ok);
    expect(map.edgeMask(left) & 1).toBe(0);
    expect(zoo(sim, { ...gate, open: true })).toBe(ZooResult.Ok);
    expect(map.edgeMask(left) & 1).toBe(1);
    expect(zoo(sim, { ...gate, open: false })).toBe(ZooResult.Ok);
    expect(map.edgeMask(left) & 1).toBe(0);
  });

  it('validates peer payloads and refuses unowned or unaffordable placements', () => {
    const value = {
      type: 'zoo',
      action: { type: 'placeBarrier', x: 3, y: 3, edge: 0, barrierId: BarrierId.ChainLink },
    };
    expect(readCommand(value)).toEqual(value);
    for (const change of [{ barrierId: 255 }, { x: 2.5 }, { edge: 4 }, { x: 512 }]) {
      expect(readCommand({ ...value, action: { ...value.action, ...change } })).toBeNull();
    }
    expect(
      readCommand({
        type: 'zoo',
        action: { type: 'setGate', x: 3, y: 3, edge: 0, gate: false, open: true },
      }),
    ).toBeNull();
    const sim = zooPark();
    const { map, economy } = sim.world;
    map.ownership[map.index(3, 3)] = 0;
    expect(apply(sim, readCommand(value)!)).not.toBe(ZooResult.Ok);
    map.ownership[map.index(3, 3)] = 1;
    economy.cash = 0;
    expect(apply(sim, readCommand(value)!)).not.toBe(ZooResult.Ok);
    expect(map.elementCount).toBe(0);
  });
});

describe('exhibit regions', () => {
  it('shares one enclosure across tiles and survives a gate breach and reclosure under the same name', () => {
    const sim = zooPark();
    enclose(sim);
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);
    expect(exhibit(sim, 4, 4)).toBe(id);
    expect(exhibit(sim, 5, 4)).toBe(0);
    expect(zoo(sim, { type: 'renameExhibit', exhibitId: id, name: 'Lower meadow' })).toBe(
      ZooResult.Ok,
    );
    const gate = { type: 'setGate', x: 2, y: 3, edge: 0, gate: true } as const;
    expect(zoo(sim, { ...gate, open: true })).toBe(ZooResult.Ok);
    expect(exhibit(sim)).toBe(0);
    expect(sim.world.exhibits.isOpen?.(id)).toBe(true);
    const restored = new Simulation(deserialize(serialize(sim.world)));
    expect(exhibit(restored)).toBe(0);
    expect(restored.world.exhibits.isOpen?.(id)).toBe(true);
    expect(zoo(restored, { ...gate, open: false })).toBe(ZooResult.Ok);
    expect(exhibit(restored)).toBe(id);
    expect(zoo(sim, { ...gate, open: false })).toBe(ZooResult.Ok);
    expect(exhibit(sim)).toBe(id);
    expect(sim.world.exhibitMetadata.get(id)?.name).toBe('Lower meadow');
  });

  it('keeps the ID of the largest overlapping part through a split and merge', () => {
    const sim = zooPark();
    enclose(sim, 3, 7);
    const id = exhibit(sim);
    barrier(sim, 4, 3, 0);
    barrier(sim, 4, 4, 0);
    const left = exhibit(sim);
    expect(left).toBeGreaterThan(id);
    expect(exhibit(sim, 5, 3)).toBe(id);
    expect(zoo(sim, { type: 'removeBarrier', x: 4, y: 3, edge: 0 })).toBe(ZooResult.Ok);
    expect(exhibit(sim)).toBe(id);
    expect(exhibit(new Simulation(deserialize(serialize(sim.world))))).toBe(id);
  });

  it('excludes interior paths and ride footprints while retaining legacy edge scenery', () => {
    const sim = zooPark();
    const { map } = sim.world;
    expect(placeScenery(map, 3, 3, SceneryItem.Hedge, 3)).toBe(true);
    for (const [x, y, edge] of [
      [4, 3, 3],
      [3, 4, 1],
      [4, 4, 1],
      [3, 3, 2],
      [3, 4, 2],
      [4, 3, 0],
      [4, 4, 0],
    ]) {
      barrier(sim, x, y, edge);
    }
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);
    expect(map.elType[map.firstElement(map.index(3, 3))]).toBe(ElementType.SmallScenery);
    apply(sim, { type: 'placePath', x: 4, y: 4 });
    expect(exhibit(sim)).toBe(0);
    apply(sim, { type: 'removePath', x: 4, y: 4 });
    expect(exhibit(sim)).toBe(id);
    expect(createRide(sim.world, RideType.BurgerStall, 4, 4)).toBeGreaterThanOrEqual(0);
    sim.step();
    expect(exhibit(sim)).toBe(0);
  });

  it('routes animals around a fence on a raised edge inside an exhibit', () => {
    const sim = zooPark();
    const { map } = sim.world;
    map.vertexHeights[map.vertexIndex(4, 3)] = 5;
    map.vertexHeights[map.vertexIndex(4, 4)] = 5;
    for (let tile = 0; tile < map.heights.length; tile++) map.refreshTile(tile);
    enclose(sim);
    barrier(sim, 3, 3, 0);
    const left = map.index(3, 3);
    const right = map.index(4, 3);
    const id = exhibit(sim);
    expect(id).toBeGreaterThan(0);
    expect(exhibit(sim, 4, 3)).toBe(id);
    const grid = new ExhibitGrid(map);
    grid.configure(sim.world.exhibits, id, false);
    expect(grid.nextStep(left, right)).toBe(map.index(3, 4));
    expect(zoo(sim, { type: 'removeBarrier', x: 3, y: 3, edge: 0 })).toBe(ZooResult.Ok);
    expect(grid.nextStep(left, right)).toBe(right);
  });

  it('uses cliffs as boundaries and invalidates on flattening the approach', () => {
    const sim = zooPark();
    const { map } = sim.world;
    for (let y = 0; y <= map.height; y++) {
      map.vertexHeights[map.vertexIndex(5, y)] = 5;
      for (let x = 6; x <= map.width; x++) map.vertexHeights[map.vertexIndex(x, y)] = 6;
    }
    for (let tile = 0; tile < map.heights.length; tile++) map.refreshTile(tile);
    for (const [x, y, edge] of [
      [3, 3, 3],
      [4, 3, 3],
      [3, 4, 1],
      [4, 4, 1],
      [3, 3, 2],
      [3, 4, 2],
    ]) {
      barrier(sim, x, y, edge);
    }
    expect(exhibit(sim)).toBeGreaterThan(0);
    map.fillFlat(4);
    sim.step();
    expect(exhibit(sim)).toBe(0);
  });

  it('exposes current composition and only exterior paths beside transparent walls', () => {
    const sim = zooPark();
    const { map } = sim.world;
    enclose(sim, 3, 4, BarrierId.Glass);
    const id = exhibit(sim);
    const path = map.index(2, 3);
    expect(sim.world.exhibits.viewingTiles(id)).toEqual([]);
    apply(sim, { type: 'placePath', x: 2, y: 3 });
    expect(sim.world.exhibits.viewingTiles(id)).toEqual([path]);
    const inside = map.index(3, 4);
    map.terrain[inside] = Surface.Sand;
    map.waterLevel[inside] = 5;
    map.refreshTile(inside);
    expect(sim.world.exhibits.composition(id)).toMatchObject({
      area: 4,
      terrain: { [Surface.Sand]: 1 },
      water: 1,
    });
    zoo(sim, { type: 'removeBarrier', x: 2, y: 3, edge: 0 });
    barrier(sim, 3, 3, 2, BarrierId.Concrete);
    expect(exhibit(sim)).toBe(id);
    expect(sim.world.exhibits.viewingTiles(id)).toEqual([]);
  });

  it('wears barriers to a breach on month boundaries and continues deterministically across a save', () => {
    function prepare() {
      const sim = zooPark();
      enclose(sim);
      const id = exhibit(sim);
      expect(id).toBeGreaterThan(0);
      expect(zoo(sim, { type: 'renameExhibit', exhibitId: id, name: 'Meadow' })).toBe(ZooResult.Ok);
      sim.world.tick = TICKS_PER_MONTH;
      sim.step();
      expect(exhibit(sim)).toBe(id);
      return sim;
    }
    const original = prepare();
    const id = exhibit(original);
    const duplicate = prepare();
    const restored = new Simulation(deserialize(serialize(original.world)));
    expect(exhibit(restored)).toBe(id);
    expect(restored.world.exhibitMetadata.get(id)?.name).toBe('Meadow');
    expect(hashWorld(restored.world)).toBe(hashWorld(original.world));
    for (let month = 2; month <= 40; month++) {
      for (const sim of [original, duplicate, restored]) {
        sim.world.tick = month * TICKS_PER_MONTH;
        sim.step();
      }
    }
    expect(exhibit(original)).toBe(0);
    expect(original.world.exhibits.isOpen?.(id)).toBe(true);
    expect(hashWorld(duplicate.world)).toBe(hashWorld(original.world));
    expect(hashWorld(restored.world)).toBe(hashWorld(original.world));
    const reopened = new Simulation(deserialize(serialize(original.world)));
    expect(reopened.world.exhibits.isOpen?.(id)).toBe(true);
    expect(hashWorld(reopened.world)).toBe(hashWorld(original.world));
  });
});
