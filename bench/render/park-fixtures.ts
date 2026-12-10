/**
 * Writes the parks the isometric frame-time benchmark loads. Usage:
 *   tsx bench/render/park-fixtures.ts <outDir> [trailerParkDir]
 * - `<scenario>-played.ocsave`: a shipped scenario played by its balance strategy for a year, so it
 *   holds the rides, paths, scenery and guests a real player builds (default: the densest map,
 *   emerald-lakefront).
 * - Each `<trailerParkDir>/*.ocsave` (the launch-trailer parks) advanced a few seconds of game time
 *   so its coaster trains are out on the track.
 * The simulation is deterministic, so the same inputs give byte-identical saves.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { deserialize, serialize } from '../../src/save/save';
import { Simulation } from '../../src/sim/core/simulation';
import { parseScenarioFile } from '../../src/sim/scenario/scenario-file';
import { runScenario } from '../strategy/run';
import { STRATEGIES } from '../strategy/strategies';
import { TICKS_PER_MONTH } from '../../src/sim/economy/calendar';

const [outDir, trailerDir] = process.argv.slice(2);
if (!outDir) throw new Error('usage: park-fixtures.ts <outDir> [trailerParkDir]');
mkdirSync(outDir, { recursive: true });

const scenarios = (process.env.BENCH_SCENARIOS ?? 'emerald-lakefront').split(',');
for (const id of scenarios) {
  const file = new URL(`../../src/sim/scenario/scenarios/${id}.json`, import.meta.url);
  const def = parseScenarioFile(JSON.parse(readFileSync(file, 'utf8')));
  let saved: Uint8Array | null = null;
  const months = Number(process.env.BENCH_MONTHS ?? 12);
  const result = runScenario(def, STRATEGIES[id]!, {
    seed: def.seed,
    horizonTicks: months * TICKS_PER_MONTH,
    onMonth: (month, world) => {
      if (month === months) saved = serialize(world);
    },
  });
  if (!saved) throw new Error(`${id} ended early (${result.status}) at tick ${result.tick}`);
  writeFileSync(join(outDir, `${id}-played.ocsave`), saved);
  console.log(`${id}: ${result.guests} guests, tick ${result.tick}`);
}

if (trailerDir) {
  for (const file of readdirSync(trailerDir).filter((f) => f.endsWith('.ocsave'))) {
    if (file === 'empty.ocsave') continue;
    const sim = new Simulation(deserialize(readFileSync(join(trailerDir, file))));
    for (let i = 0; i < 400; i++) sim.step();
    writeFileSync(join(outDir, `trailer-${basename(file)}`), serialize(sim.world));
    console.log(`trailer ${file}: tick ${sim.world.tick}`);
  }
}
