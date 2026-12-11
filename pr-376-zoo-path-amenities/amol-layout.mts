/**
 * Sim proof for Amol's layout: [exhibit][viewing path][box beyond the path].
 * OC_DIR=<checkout> MODE=standalone|path npx tsx amol-layout.ts
 *   standalone: the box is standalone scenery on the far side of the viewing path (old placement).
 *   path:       the box is a path addition on the viewing path itself.
 * Prints donations credited to the exhibit after a fixed run with the same guests and seed.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const OC = process.env.OC_DIR!;
const imp = (rel: string) => import(pathToFileURL(path.join(OC, rel)).href);
const { Simulation } = await imp('src/sim/core/simulation.ts');
const { flatWorld, layPath, row } = await imp('src/sim/integration/fixtures.ts');
const { refreshExhibits } = await imp('src/sim/zoo/exhibits.ts');
const { BarrierId } = await imp('src/sim/zoo/barriers.ts');
const { spawnAnimal } = await imp('src/sim/zoo/animal-placement.ts');
const { AnimalSex } = await imp('src/sim/zoo/animal-store.ts');
const { SPECIES_BY_ID } = await imp('src/sim/zoo/species.ts');
const { setPersonPosition } = await imp('src/sim/core/person-position.ts');
const { placeScenery, SceneryItem } = await imp('src/sim/map/scenery.ts');
const { LedgerCategory } = await imp('src/sim/economy/ledger.ts');
const { serialize, deserialize } = await imp('src/save/save.ts');
const fs = await import('node:fs');

const mode = process.env.MODE ?? 'path';
const world = flatWorld(16, 7);
const sim = new Simulation(world);
world.scenario.zoo = { enabled: true };
world.economy.cash = 500_000;
refreshExhibits(world, true);
const wall = (x: number, y: number, edge: number) =>
  sim.enqueue({ type: 'zoo', action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Glass } });
for (let x = 6; x <= 8; x++) { wall(x, 6, 3); wall(x, 8, 1); }
for (let y = 6; y <= 8; y++) { wall(6, y, 2); wall(8, y, 0); }
sim.applyPendingCommands();
layPath(world, row(5, 3, 11));
refreshExhibits(world, true);
const exhibit = world.exhibits.exhibitOf(world.map.index(7, 7));
for (let i = 0; i < 3; i++)
  spawnAnimal(world, SPECIES_BY_ID[1], exhibit, world.map.index(7, 7), i % 2 ? AnimalSex.Male : AnimalSex.Female, 0);
for (let s = 0; s < world.animals.count; s++) world.animals.cols.happiness[s] = 240;

if (mode === 'standalone') {
  // Box on (7,4): beyond the viewing path (7,5) from the exhibit (7,6) -- Amol's placement.
  if (!placeScenery(world.map, 7, 4, SceneryItem.DonationBox, 0)) throw new Error('place');
} else {
  const { PathAddition, setPathAddition } = await imp('src/sim/map/paths.ts');
  if (!setPathAddition(world.map, 7, 5, PathAddition.DonationBox)) throw new Error('place');
}
if (process.env.SAVE_TO) fs.writeFileSync(process.env.SAVE_TO, serialize(world));
let target = world;
if (process.env.LOAD_FROM) {
  target = deserialize(new Uint8Array(fs.readFileSync(process.env.LOAD_FROM)));
}
const run = new Simulation(target);
const tw = run.world;
for (let i = 0; i < 12; i++) {
  const slot = tw.guests.spawn();
  const g = tw.guests.cols;
  setPersonPosition(tw, 'guest', tw.guests.slotToId[slot], 3 + (i % 9), 5);
  g.happiness[slot] = g.happinessTarget[slot] = 230;
  g.energy[slot] = 200;
  g.hunger[slot] = g.thirst[slot] = 240;
  g.cash[slot] = 5_000;
}
const ex = tw.exhibits.exhibitOf(tw.map.index(7, 7));
for (let t = 0; t < 4000; t++) run.step();
console.log(JSON.stringify({
  mode, loadedFromSave: Boolean(process.env.LOAD_FROM),
  exhibitDonationTotalCents: tw.exhibitMetadata.get(ex)?.donationTotal ?? 0,
  ledgerDonationsCents: tw.economy.monthlyTotals[LedgerCategory.Donations],
  exhibitsSeen: Array.from(tw.guests.cols.exhibitsSeen.subarray(0, tw.guests.count)).reduce((a: number, b: number) => a + b, 0),
}));
