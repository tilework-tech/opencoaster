import { describe, expect, it } from 'vitest';
import { World } from '../sim/core/world';
import { OWNED, SALE_LAND } from '../sim/map/tile-map';
import { WORLD_THEMES } from '../sim/map/scenery/themes/world';
import { barrierResearchId, zooResearchAvailable } from '../sim/research/zoo-research';
import { BarrierId } from '../sim/zoo/barriers';
import { sceneryThemeResearchId } from '../sim/research/scenery-research';
import { RideType } from '../sim/rides/ride-types';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { ObjectiveKind } from '../sim/scenario/scenario';
import {
  createDraft,
  paintDraft,
  readDraft,
  scenarioDocument,
  scenarioFromDraft,
} from './scenario-draft';

describe('custom scenarios', () => {
  it('plays the exported terrain, land rights, entrance, finances and objective', () => {
    let draft = createDraft('custom-meadow');
    draft.name = 'Painted Meadow';
    draft.map = { width: 36, height: 32 };
    draft.entrance = { side: 'west', length: 5 };
    draft.finance.startingCash = 321_000;
    draft.finance.startingLoan = 75_000;
    draft.objective = { kind: 'guestsAndRating', target: 300, rating: 650, byYear: 2 };
    draft.restrictions = { forbidLandscaping: true };
    draft = paintDraft(draft, { mode: 'raise', level: 12, run: 1 }, [21, 8, 24, 10]);
    draft = paintDraft(draft, { mode: 'land', kind: 'land' }, [25, 12, 25, 14]);

    const def = scenarioFromDraft(readDraft(JSON.stringify(draft)));
    const world = new World({
      seed: def.seed,
      width: def.mapWidth,
      height: def.mapHeight,
      maxGuests: 5,
    });
    prepareScenarioPark(world, def);
    expect(world.map.width).toBe(36);
    expect(world.map.heights[world.map.index(22, 9)]).toBe(12);
    expect(world.map.ownership[world.map.index(25, 13)]).toBe(SALE_LAND);
    expect(
      world.map.ownership[world.map.index(world.park.entranceX, world.park.entranceY)] & OWNED,
    ).toBeTruthy();
    expect(world.park.entranceX).toBeLessThan(12);
    expect(world.economy).toMatchObject({ cash: 321_000, loan: 75_000 });
    expect(world.scenario.objective).toMatchObject({
      kind: ObjectiveKind.GuestsAndRating,
      target: 300,
      rating: 650,
    });
    expect(world.scenario.restrictions.forbidLandscaping).toBe(true);
  });

  it('starts selected attractions and scenery unlocked and locks the remaining themes behind research', () => {
    const draft = createDraft('custom-research');
    const [selectedTheme, lockedTheme] = WORLD_THEMES.slice(0, 2).map(sceneryThemeResearchId);
    draft.research.availableItemIds = [RideType.MerryGoRound, selectedTheme!];
    const def = scenarioFromDraft(draft);
    const world = new World({
      seed: def.seed,
      width: def.mapWidth,
      height: def.mapHeight,
      maxGuests: 5,
    });
    prepareScenarioPark(world, def);
    expect(world.research.unlocked.has(RideType.MerryGoRound)).toBe(true);
    expect(world.research.unlocked.has(RideType.FerrisWheel)).toBe(false);
    expect(world.research.unlocked.has(selectedTheme!)).toBe(true);
    expect(world.research.unlocked.has(lockedTheme!)).toBe(false);
    expect(world.research.inventions.some(({ itemId }) => itemId === lockedTheme)).toBe(true);
  });

  it('imports Zoo research without an opt-in and preserves its lock through editing and export', () => {
    const original = createDraft('custom-meadow');
    let draft = readDraft(
      JSON.stringify({
        ...original,
        zoo: { research: [{ kind: 'barrier', key: 'glass', workUnits: 40 }] },
      }),
    );
    draft = paintDraft(draft, { mode: 'raise', level: 9, run: 1 }, [20, 10, 22, 11]);
    const def = scenarioFromDraft(readDraft(JSON.stringify(scenarioDocument(draft))));
    const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
    prepareScenarioPark(world, def);
    expect(zooResearchAvailable(world.research, barrierResearchId(BarrierId.Glass))).toBe(false);
    expect(zooResearchAvailable(world.research, barrierResearchId(BarrierId.ChainLink))).toBe(true);
  });

  it('rejects imported terrain recipes with too many procedural features to preview', () => {
    const draft = createDraft('custom-large-recipe');
    draft.terrain.hills = Array.from({ length: 65 }, () => ({
      x: 10,
      y: 10,
      radius: 4,
      height: 2,
    }));
    expect(() => readDraft(JSON.stringify(draft))).toThrow(/64.*hills and lakes/);
  });

  it('rejects invalid loans, disconnected ownership, and imported files with an unbuildable entrance', () => {
    const draft = createDraft('custom-invalid');
    draft.finance.startingLoan = draft.finance.maxLoan + 1;
    expect(() => scenarioFromDraft(draft)).toThrow(/startingLoan/);
    draft.finance.startingLoan = 0;
    expect(() => paintDraft(draft, { mode: 'land', kind: 'owned' }, [2, 2, 2, 2])).toThrow(
      /connected/,
    );
    draft.entrance.length = 16;
    expect(() => readDraft(JSON.stringify(draft))).toThrow(/entrance/i);
  });
});
