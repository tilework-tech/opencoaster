import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { hashWorld } from '../sim/core/hash';
import { OWNED } from '../sim/map/tile-map';
import { SCENERY_CATALOG, isWallScenery } from '../sim/map/scenery';
import { deserialize, serialize } from './save';

function decoratedSim(width = 64, height = 64): Simulation {
  const sim = new Simulation({ seed: 9, width, height, maxGuests: 10 });
  sim.world.map.ownership.fill(OWNED);
  sim.world.map.waterLevel.fill(0);
  sim.world.map.fillFlat(4);
  return sim;
}

describe('scenery through commands and saves', () => {
  it('charges each item its catalog price on placement and removal price on removal', () => {
    SCENERY_CATALOG.forEach((definition) => {
      const item = definition.id;
      if (isWallScenery(item)) return;
      const sim = decoratedSim();
      const cash = sim.world.economy.cash;
      sim.enqueue({ type: 'placeScenery', x: 7, y: 7, item, rotation: 1 });
      sim.step();
      expect(cash - sim.world.economy.cash, definition.name).toBe(definition.priceCents);
      const afterPlacing = sim.world.economy.cash;
      sim.enqueue({ type: 'removeScenery', x: 7, y: 7 });
      sim.step();
      expect(afterPlacing - sim.world.economy.cash, definition.name).toBe(
        definition.removalPriceCents,
      );
    });
  });

  it('restores every placed decoration, with its facing, from a save', () => {
    const items = SCENERY_CATALOG.filter(({ rideOnly }) => !rideOnly);
    const sim = decoratedSim(64, Math.ceil(items.length / 12) * 5 + 3);
    const placements = items.map(({ id: item }, index) => ({
      type: 'placeScenery' as const,
      x: 3 + (index % 12) * 5,
      y: 3 + Math.floor(index / 12) * 5,
      item,
      rotation: item % 4,
    }));
    for (const placement of placements) sim.enqueue(placement);
    sim.step();
    for (const { x, y, item } of placements) {
      const map = sim.world.map;
      const element = map.firstElement(map.index(x, y));
      expect(map.elData[element], `scenery ID ${item} at ${x},${y}`).toBe(item);
    }
    const restored = deserialize(serialize(sim.world));
    expect(hashWorld(restored)).toBe(hashWorld(sim.world));
    const placed = (map: typeof sim.world.map): string[] => {
      const rows: string[] = [];
      for (let tile = 0; tile < map.width * map.height; tile++)
        for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e))
          rows.push(
            `${tile}:${map.elData[e]}:${map.elFlags[e]}:${map.elBase[e]}:${map.elClear[e]}`,
          );
      return rows;
    };
    const before = placed(sim.world.map);
    expect(placed(restored.map)).toEqual(before);
  });
});
