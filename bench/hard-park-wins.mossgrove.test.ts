import { expect, it } from 'vitest';
import { findScenario } from '../src/sim/scenario/catalog';
import { ScenarioStatus } from '../src/sim/scenario/scenario';
import { runScenario } from './strategy/run';
import { STRATEGIES } from './strategy/strategies';

it('wins Mossgrove Isle on its authored seed with normal research', () => {
  const def = findScenario('mossgrove-isle');
  if (!def) throw new Error('Missing Mossgrove Isle scenario');

  const result = runScenario(def, STRATEGIES[def.id], { seed: def.seed, realResearch: true });

  expect(result.status, `Final monthly ride income: ${result.metric} cents`).toBe(
    ScenarioStatus.Won,
  );
}, 300_000);
