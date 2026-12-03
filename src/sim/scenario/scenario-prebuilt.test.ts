import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { RideType } from '../rides/ride-types';
import { RideState } from '../rides/ride-store';
import { RideResult } from '../rides/ride-results';
import { stallFrontProblem } from '../rides/stall-front';
import { parseScenarioFile } from './scenario-file';
import meadowbrook from './scenarios/meadowbrook.json';
import { prepareScenario } from './scenario-layout';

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
