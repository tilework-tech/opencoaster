import { expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { TICKS_PER_WEEK } from '../economy/calendar';
import { prepareFlat } from '../integration/fixtures';
import { previewScenery } from '../map/map-commands';
import { SceneryResult } from '../map/scenery';
import type { SceneryItem } from '../map/scenery';
import { Funding } from './research';

it('blocks an entire scenery theme until its funded invention completes', () => {
  const sim = new Simulation({ seed: 1, width: 16, height: 16 });
  prepareFlat(sim.world);
  const item = 1000 as SceneryItem;
  const spot = { x: 5, y: 5, item, rotation: 0 };
  sim.world.research.inventions = [{ itemId: 0x10000 + 1000, category: 6, workUnits: 1 }];
  sim.world.research.enabledCategoryMask = 1 << 6;
  sim.world.research.funding = Funding.Normal;
  const tile = sim.world.map.index(5, 5);
  const secondPiece = { ...spot, x: 7, item: 1002 as SceneryItem };
  const otherTheme = { ...spot, x: 9, item: 1100 as SceneryItem };

  sim.enqueue({ type: 'placeScenery', ...spot });
  sim.step();
  expect(sim.world.map.firstElement(tile)).toBe(-1);
  expect(previewScenery(sim.world, spot)).toBe(SceneryResult.ResearchRequired);
  expect(previewScenery(sim.world, secondPiece)).toBe(SceneryResult.ResearchRequired);
  expect(previewScenery(sim.world, otherTheme)).toBe(SceneryResult.Ok);

  sim.world.tick = TICKS_PER_WEEK;
  sim.step();
  expect(previewScenery(sim.world, spot)).toBe(SceneryResult.Ok);
  expect(previewScenery(sim.world, secondPiece)).toBe(SceneryResult.Ok);
  sim.enqueue({ type: 'placeScenery', ...spot });
  sim.step();
  expect(sim.world.map.firstElement(tile)).toBeGreaterThanOrEqual(0);
});
