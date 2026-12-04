import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { Simulation } from '../core/simulation';
import { wildlifePark } from '../integration/wildlife-award-fixture';
import { AnimalNews, reportAnimalNews } from '../zoo/animal-news';
import { AWARDS, AWARD_DURATION_MONTHS, evaluateMonthlyAward, liveAwards } from './awards';
import { RATING_REFRESH_TICKS, TICKS_PER_MONTH } from './calendar';
import { restoreLedger, saveLedger } from './ledger';

const AWARD_NAME = 'Best Wildlife Reserve';

function wonWildlifeAward(sim: ReturnType<typeof wildlifePark>): boolean {
  return sim.world.economy.activeAwards.some((award) => AWARDS[award.awardId]?.name === AWARD_NAME);
}

describe('wildlife reserve award', () => {
  it('announces the award at the month boundary and preserves its temporary boost on load', () => {
    const sim = wildlifePark();
    sim.world.tick = TICKS_PER_MONTH - 1;
    sim.step();
    expect(wonWildlifeAward(sim)).toBe(false);
    sim.step();
    expect(wonWildlifeAward(sim)).toBe(true);

    const saved = serialize(sim.world);
    const restored = deserialize(saved);
    const { economy } = restored;
    expect(economy.parkNews).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining(AWARD_NAME), positive: true }),
    );
    const expiry = (1 + AWARD_DURATION_MONTHS) * TICKS_PER_MONTH;
    expect(liveAwards(economy, expiry - 1)).toHaveLength(1);
    expect(liveAwards(economy, expiry)).toHaveLength(0);
    const control = deserialize(saved);
    control.economy.activeAwards = [];
    for (const world of [restored, control]) {
      world.tick = TICKS_PER_MONTH + RATING_REFRESH_TICKS;
      new Simulation(world).step();
    }
    const base = control.economy.guestGeneration.probability;
    expect(base).toBeGreaterThan(3);
    expect(restored.economy.guestGeneration.probability).toBe(base + Math.trunc(base / 4));
  });

  it.each(['unsuitable habitat', 'unhappy resident', 'empty exhibit', 'escaped resident'])(
    'withholds the award for an %s',
    (condition) => {
      const sim = wildlifePark(condition !== 'unsuitable habitat');
      const { world } = sim;
      if (condition === 'unhappy resident') world.animals.cols.happiness[0] = 100;
      if (condition === 'escaped resident') world.animals.cols.exhibit[0] = 0;
      if (condition === 'empty exhibit') {
        world.animals.despawnSlot(1);
        world.animals.despawnSlot(0);
      }

      world.tick = TICKS_PER_MONTH;
      evaluateMonthlyAward(world, world.tick);
      expect(wonWildlifeAward(sim)).toBe(false);
    },
  );

  it('keeps a recovered escape on record after other news displaces it and the park reloads', () => {
    const { world } = wildlifePark();
    world.tick = TICKS_PER_MONTH - 1;
    reportAnimalNews(world, 0, AnimalNews.Escape, 'An animal escaped');
    for (let id = 1; id <= 32; id++) reportAnimalNews(world, id, AnimalNews.Birth, 'New arrival');
    expect(world.economy.parkNews.some((item) => item.text.includes('escaped'))).toBe(false);

    const restored = deserialize(serialize(world));
    restored.tick = TICKS_PER_MONTH;
    const before = restored.rng.state.slice();
    evaluateMonthlyAward(restored, restored.tick);
    expect(restored.economy.parkNews.some((item) => item.text.includes(AWARD_NAME))).toBe(false);
    restored.tick = 2 * TICKS_PER_MONTH;
    evaluateMonthlyAward(restored, restored.tick);
    expect(restored.economy.parkNews.some((item) => item.text.includes(AWARD_NAME))).toBe(true);
    expect(restored.rng.state).toEqual(before);
  });

  it('recognizes an escape recorded in older save news even after that news rolls out', () => {
    const { world } = wildlifePark();
    world.tick = TICKS_PER_MONTH - 1;
    reportAnimalNews(world, 0, AnimalNews.Escape, 'An animal escaped');
    const legacy = saveLedger(world.economy);
    delete legacy.lastAnimalEscapeTick;
    restoreLedger(world.economy, legacy);

    for (let id = 1; id <= 32; id++) reportAnimalNews(world, id, AnimalNews.Birth, 'New arrival');
    world.tick = TICKS_PER_MONTH;
    evaluateMonthlyAward(world, world.tick);
    expect(world.economy.parkNews.some((item) => item.text.includes(AWARD_NAME))).toBe(false);
    world.tick = 2 * TICKS_PER_MONTH;
    evaluateMonthlyAward(world, world.tick);
    expect(world.economy.parkNews.some((item) => item.text.includes(AWARD_NAME))).toBe(true);
  });
});
