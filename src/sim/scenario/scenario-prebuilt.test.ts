import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { ElementType } from '../map/tile-map';
import { RideType } from '../rides/ride-types';
import { RideState } from '../rides/ride-store';
import { RideResult } from '../rides/ride-results';
import { stallFrontProblem } from '../rides/stall-front';
import { findScenario } from './catalog';
import { parseScenarioFile } from './scenario-file';
import meadowbrook from './scenarios/meadowbrook.json';
import { prepareScenario, prepareScenarioPark } from './scenario-layout';

function parkWith(prebuilt: { type: string; row: number; lateral: number }[]) {
  const def = parseScenarioFile({ ...meadowbrook, id: 'prebuilt-check', prebuilt });
  const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
  prepareScenario(world, def);
  return world;
}

describe('standing rides from scenario files', () => {
  it('opens v1 stalls and facilities facing a connected path', () => {
    const world = parkWith([
      { type: 'coffeeStall', row: 3, lateral: 2 },
      { type: 'firstAid', row: 5, lateral: -2 },
      { type: 'cashMachine', row: 7, lateral: 2 },
      { type: 'hotDogStall', row: 9, lateral: -2 },
      { type: 'lemonadeStall', row: 11, lateral: 2 },
    ]);
    const cols = world.rides.cols;
    const types = [];
    for (let slot = 0; slot < world.rides.count; slot++) {
      types.push(cols.typeId[slot]);
      expect(cols.state[slot]).toBe(RideState.Open);
      expect(stallFrontProblem(world, world.rides.slotToId[slot]!)).toBe(RideResult.Ok);
    }
    expect(types.sort((a, b) => a - b)).toEqual(
      [
        RideType.CoffeeStall,
        RideType.FirstAid,
        RideType.CashMachine,
        RideType.HotDogStall,
        RideType.LemonadeStall,
      ].sort((a, b) => a - b),
    );
  });
});

describe('showcase scenarios and day-one water rides', () => {
  it('unlocks Log Flume and Harbor Boat Hire on day one in Starter Park without duplicate inventions', () => {
    const starter = findScenario('starter')!;
    expect(starter.availableItemIds).toContain(RideType.LogFlume);
    expect(starter.availableItemIds).toContain(RideType.HarborBoatHire);
    const invIds = new Set(starter.inventions.map((i) => i.itemId));
    expect(invIds.has(RideType.LogFlume)).toBe(false);
    expect(invIds.has(RideType.HarborBoatHire)).toBe(false);
  });

  it.each([
    ['emerald-lakefront', [RideType.WoodenCoaster, RideType.LogFlume, RideType.HarborBoatHire]],
    ['sunspire-dunes', [RideType.QuarryRunner]],
    ['everbloom-manor', [RideType.MeadowRafts]],
  ] as const)(
    '%s opens all prebuilt rides, tests tracked circuits, and plants rich scenery',
    (id, expectedTrackedTypes) => {
      const def = findScenario(id)!;
      expect(def, id).toBeDefined();
      const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
      prepareScenarioPark(world, def);
      expect(world.tick).toBe(0);
      expect(world.economy.cash).toBe(def.startingCash);

      const cols = world.rides.cols;
      const types: number[] = [];
      for (let slot = 0; slot < world.rides.count; slot++) {
        const typeId = cols.typeId[slot]!;
        types.push(typeId);
        expect(cols.state[slot], `${id} ride ${typeId}`).toBe(RideState.Open);
        if (expectedTrackedTypes.includes(typeId as never)) {
          expect(cols.tested[slot], `${id} tested ${typeId}`).toBe(1);
          expect(cols.queueConnected[slot], `${id} queueConnected ${typeId}`).toBe(1);
          expect(cols.excitement[slot], `${id} excitement ${typeId}`).toBeGreaterThan(0);
        }
      }
      for (const expected of expectedTrackedTypes) {
        expect(types, `${id} includes ${expected}`).toContain(expected);
      }

      let sceneryCount = 0;
      for (let i = 0; i < world.map.width * world.map.height; i++) {
        for (let e = world.map.firstElement(i); e >= 0; e = world.map.nextElement(e)) {
          if (
            world.map.elType[e] === ElementType.SmallScenery ||
            world.map.elType[e] === ElementType.LargeScenery
          ) {
            sceneryCount++;
          }
        }
      }
      expect(sceneryCount, `${id} scenery count`).toBeGreaterThan(800);
    },
  );
});
