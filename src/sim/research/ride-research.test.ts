import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { Simulation } from '../core/simulation';
import { RIDE_CATALOG } from '../rides/ride-types';
import { parseScenarioFile } from '../scenario/scenario-file';
import { applyScenario } from '../scenario/scenario';
import { FUNDING_WORK_PER_WEEK, Funding } from './research';
import { researchSystem } from './research-system';
import { TICKS_PER_WEEK } from '../economy/calendar';

const starter = parseScenarioFile(
  JSON.parse(readFileSync(new URL('../scenario/scenarios/starter.json', import.meta.url), 'utf8')),
);

describe('ride research catalog', () => {
  it('includes every undiscovered ride in the starter scenario in authored discovery order', () => {
    const expected: ReadonlyArray<readonly [itemId: number, category: number, workUnits: number]> =
      [
        [9, 2, 585],
        [10, 2, 630],
        [11, 3, 675],
        [13, 3, 765],
        [14, 3, 810],
        [15, 3, 855],
        [16, 4, 900],
        [17, 4, 945],
        [18, 0, 990],
        [19, 0, 1035],
        [20, 0, 1080],
        [22, 2, 1170],
        [23, 1, 1215],
        [24, 5, 1260],
        [29, 5, 1485],
        [30, 5, 1530],
        [31, 5, 1575],
        [32, 5, 1620],
        [300, 5, 1665],
        [301, 5, 1710],
        [302, 5, 1755],
        [316, 5, 1800],
        [319, 5, 1845],
        [305, 5, 1890],
        [325, 5, 1935],
        [303, 5, 1980],
        [317, 5, 2025],
        [324, 5, 2070],
        [318, 5, 2115],
        [308, 5, 2160],
        [323, 5, 2205],
        [306, 5, 2250],
        [307, 5, 2295],
        [304, 5, 2340],
        [320, 5, 2385],
        [309, 5, 2430],
        [310, 5, 2475],
        [311, 5, 2520],
        [312, 5, 2565],
        [313, 5, 2610],
        [314, 5, 2655],
        [315, 5, 2700],
        [321, 5, 2745],
        [322, 5, 2790],
        [200, 3, 1665],
        [201, 1, 1710],
        [202, 1, 1755],
        [203, 1, 1800],
        [204, 1, 1845],
        [205, 3, 1890],
        [206, 3, 1935],
        [207, 3, 1980],
        [208, 3, 2025],
        [209, 1, 2070],
        [210, 3, 2115],
        [211, 1, 2160],
      ];
    expect(
      starter.inventions.map(({ itemId, category, workUnits }) => [itemId, category, workUnits]),
    ).toEqual(expected);
  });

  it('assigns each invention the ride category and work units authored in the catalog', () => {
    for (const invention of starter.inventions) {
      const def = RIDE_CATALOG[invention.itemId as keyof typeof RIDE_CATALOG];
      expect(def, `ride item ${invention.itemId}`).toBeDefined();
      if (!def) continue;
      expect(invention.category).toBe(def.researchCategory);
      expect(invention.workUnits).toBe(def.researchWorkUnits);
    }
  });

  it('loads scenario discoveries as the ride item ids used by the build catalog', () => {
    const world = new World({ seed: 1, width: 16, height: 16 });
    applyScenario(world, starter);
    for (const itemId of [1, 2, 3, 4, 5, 6, 7, 8, 21]) {
      expect(world.research.unlocked.has(itemId), `ride item ${itemId}`).toBe(true);
    }
    for (const invention of starter.inventions) {
      expect(world.research.unlocked.has(invention.itemId)).toBe(false);
    }
  });

  it('starts normal research and unlocks the first scenario invention in simulation', () => {
    const simulation = new Simulation({ seed: 1, width: 16, height: 16 });
    applyScenario(simulation.world, starter);
    const firstInvention = starter.inventions[0];
    const weeks = Math.ceil(firstInvention.workUnits / FUNDING_WORK_PER_WEEK[Funding.Normal]);
    for (let i = 0; i <= weeks * TICKS_PER_WEEK; i++) {
      simulation.step();
    }
    expect(simulation.world.research.unlocked.has(firstInvention.itemId)).toBe(true);
  });

  it('unlocks inventions from every research category authored for the scenario', () => {
    const world = new World({ seed: 1, width: 16, height: 16 });
    applyScenario(world, starter);
    const categories = new Set(starter.inventions.map(({ category }) => category));
    const totalWork = starter.inventions.reduce((sum, { workUnits }) => sum + workUnits, 0);
    const weeks = Math.ceil(totalWork / FUNDING_WORK_PER_WEEK[Funding.Normal]);
    for (let week = 1; week <= weeks; week++) {
      world.tick = week * TICKS_PER_WEEK;
      researchSystem.update(world);
    }

    const unlockedCategories = new Set(
      starter.inventions
        .filter(({ itemId }) => world.research.unlocked.has(itemId))
        .map(({ category }) => category),
    );
    expect(unlockedCategories).toEqual(categories);
  });
});
