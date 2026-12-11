import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { hashWorld } from '../sim/core/hash';
import { OWNED } from '../sim/map/tile-map';
import {
  SCENERY_BY_ID,
  SCENERY_CATALOG,
  sceneryFootprint,
  isWallScenery,
} from '../sim/map/scenery';
import { PathAddition } from '../sim/map/paths';
import { legacyAmenityAddition } from '../sim/zoo/legacy-amenities';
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
      // Donation boxes and info signs become path additions (path-amenities.test.ts).
      if (isWallScenery(item) || legacyAmenityAddition(item) !== PathAddition.None) return;
      const sim = decoratedSim();
      if (definition.aquatic) {
        for (const [dx, dy] of sceneryFootprint(definition, 1)) {
          const tile = sim.world.map.index(7 + dx, 7 + dy);
          sim.world.map.waterLevel[tile] = sim.world.map.heights[tile] + 2;
        }
      }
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

  it('round-trips new landmarks on slopes at their stored clearance and facing', () => {
    const sim = decoratedSim();
    const { map } = sim.world;
    const placements = [1005, 1105, 1304, 1604, 1904, 2208, 2304].map((item, i) => {
      const x = 5 + i * 6;
      const y = 9;
      const rotation = (i + 1) % 4;
      map.slope[map.index(x, y)] = 3;
      return { type: 'placeScenery' as const, x, y, item, rotation };
    });

    placements.forEach((command) => sim.enqueue(command));
    sim.step();
    const buffer = serialize(sim.world);
    const restored = deserialize(buffer).map;
    for (const { item, x, y, rotation } of placements) {
      const definition = SCENERY_BY_ID[item]!;
      for (const [ordinal, [dx, dy]] of sceneryFootprint(definition, rotation).entries()) {
        const tile = restored.index(x + dx, y + dy);
        const element = restored.firstElement(tile);
        expect(element, definition.name).toBeGreaterThanOrEqual(0);
        expect(restored.elData[element]).toBe(item);
        expect(restored.elFlags[element]).toBe(ordinal * 4 + rotation);
        expect(restored.elBase[element]).toBe(5);
        expect(restored.elClear[element]).toBe(5 + definition.height);
      }
    }
  });

  it('restores every placed decoration, with its facing, from a save', () => {
    const items = SCENERY_CATALOG.filter(
      ({ id, rideOnly }) => !rideOnly && legacyAmenityAddition(id) === PathAddition.None,
    );
    const sim = decoratedSim(64, Math.ceil(items.length / 12) * 5 + 3);
    const placements = items.map(({ id: item }, index) => ({
      type: 'placeScenery' as const,
      x: 3 + (index % 12) * 5,
      y: 3 + Math.floor(index / 12) * 5,
      item,
      rotation: item % 4,
    }));
    for (const placement of placements) {
      const definition = SCENERY_BY_ID[placement.item]!;
      if (definition.aquatic) {
        for (const [dx, dy] of sceneryFootprint(definition, placement.rotation)) {
          const tile = sim.world.map.index(placement.x + dx, placement.y + dy);
          sim.world.map.waterLevel[tile] = sim.world.map.heights[tile] + 2;
        }
      }
      sim.enqueue(placement);
    }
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
