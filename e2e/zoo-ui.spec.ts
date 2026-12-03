import { expect, test } from './support/test';
import { importWorld, savedWorld, startStarterPark, toolbarAction } from './support/park';
import { createStarterWorld, tileScreenPoint } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { FeedbackDomain } from '../src/sim/core/feedback';
import { LandMaterial, terrainMaterial } from '../src/sim/map/styles';
import { ElementType, OWNED } from '../src/sim/map/tile-map';
import { BarrierId, barrierDefinition, barrierIsGate, gateIsOpen } from '../src/sim/zoo/barriers';
import type { MapData } from '../src/render/renderer';
import type { ZooSnapshot, ZooSpecies, ZooView } from '../src/ui/zoo-data';
import type { SimClient } from '../src/worker/sim-client';
import type { Snapshot } from '../src/worker/snapshot';
import type { ZooCommand } from '../src/sim/zoo/commands';

const exhibit = { id: 7, name: 'Willow enclosure', area: 12, waste: 3, food: 8, donations: 450 };
const species = {
  id: 3,
  name: 'Test grazer',
  price: 2400,
  diet: 'herbivore',
  habitat: { tilesPerAnimal: 6, water: [100, 200] },
  groupSize: [1, 4],
  barrier: { height: 2, strength: 40, climbProof: false },
  maturityAgeDays: 120,
} satisfies ZooSpecies;

test('zoo controls follow the park flag and send build and animal commands', async ({ page }) => {
  await startStarterPark(page);
  const zoo = page.getByRole('group', { name: 'Zoo', exact: true });
  await expect(zoo).toBeHidden();
  const world = createStarterWorld();
  world.scenario.zoo = { enabled: true };
  const slot = world.animals.spawn();
  const animalId = world.animals.slotToId[slot]!;
  world.animals.cols.species[slot] = species.id;
  world.animals.cols.exhibit[slot] = exhibit.id;
  world.animals.cols.health[slot] = 255;
  world.animals.cols.happiness[slot] = 204;
  const tile = { x: 28, y: 42 };
  const tileId = world.map.index(tile.x, tile.y);
  const end = { x: tile.x + 1, y: tile.y + 1 };
  const paintedTiles = [tileId, tileId + 1, tileId + world.map.width, tileId + world.map.width + 1];
  for (const tileIndex of paintedTiles) world.map.ownership[tileIndex] |= OWNED;
  world.animals.cols.x[slot] = (tile.x + 0.5) * TILE_UNITS;
  world.animals.cols.y[slot] = (tile.y + 0.5) * TILE_UNITS;
  world.animals.cols.z[slot] = world.map.heights[tileId]! * Z_STEP;
  const escaped = world.animals.spawn();
  const escapedId = world.animals.slotToId[escaped]!;
  world.animals.cols.species[escaped] = species.id;
  world.animals.cols.x[escaped] = world.animals.cols.x[slot]! + TILE_UNITS;
  world.animals.cols.y[escaped] = world.animals.cols.y[slot]!;
  world.animals.cols.z[escaped] = world.animals.cols.z[slot]!;
  await importWorld(page, serialize(world));
  await expect(zoo).toBeVisible();
  await toolbarAction(page, 'Pause');

  // Z0 publishes real animal rows. Supply the exhibit projection at the worker boundary
  // until the owning workstreams can publish it. Commands still go to the real worker.
  await page.evaluate(
    ({ exhibit, species, tileId, mapSize }) => {
      const exhibitOf = new Uint16Array(mapSize);
      exhibitOf[tileId] = exhibit.id;
      const fixture = {
        exhibits: [
          {
            ...exhibit,
            composition: {
              area: exhibit.area,
              water: 3,
              terrain: {},
              foliage: {},
              rocks: 0,
              shelterCapacity: 0,
              enrichment: 0,
              minElevation: 0,
              maxElevation: 0,
            },
            suitability: 800,
            keeperIds: [],
          },
        ],
        species: [species],
        keepers: [{ id: 4, name: 'Keeper 5' }],
        exhibitOf,
        pregnancyTicks: { 0: 120 },
      } satisfies ZooView;
      const debug = window as unknown as { __sim: SimClient; zooCommands: ZooCommand[] };
      debug.zooCommands = [];
      const sim = debug.__sim;
      const dispatch = sim.command.bind(sim);
      sim.command = (command) => {
        if (command.type === 'zoo') debug.zooCommands.push(command);
        dispatch(command);
      };
      let latest: ZooSnapshot | null = sim.latest && { ...sim.latest, zoo: fixture };
      Object.defineProperty(sim, 'latest', {
        get: () => latest,
        set(snapshot: Snapshot | null) {
          latest = snapshot?.scenario.zooEnabled ? { ...snapshot, zoo: fixture } : snapshot;
        },
      });
    },
    { exhibit, species, tileId, mapSize: world.map.width * world.map.height },
  );

  await zoo.getByRole('button', { name: 'Zoo tools' }).click();
  const tools = page.getByRole('group', { name: 'Zoo tools' });
  const [x, y] = await tileScreenPoint(page, world, tile);
  await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
  await tools
    .getByRole('combobox', { name: 'Barrier type' })
    .selectOption({ value: String(BarrierId.Glass) });
  await page.mouse.click(x, y);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __sim: SimClient }).__sim.latest?.feedback.domain,
      ),
    )
    .toBe(FeedbackDomain.Zoo);
  await tools.getByRole('button', { name: 'Gate', exact: true }).click();
  await page.mouse.click(x, y);
  await tools.getByRole('button', { name: 'Biome brush' }).click();
  await tools
    .getByRole('combobox', { name: 'Biome material' })
    .selectOption({ label: 'Savanna grass' });
  const [endX, endY] = await tileScreenPoint(page, world, end);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const appearance = await page.evaluate((indices) => {
        const map = (window as unknown as { __map: MapData }).__map;
        return indices.map((index) => map.terrain?.[index] ?? -1);
      }, paintedTiles);
      return appearance.map((value) => terrainMaterial(value).id);
    })
    .toEqual(paintedTiles.map(() => LandMaterial.SavannaGrass));
  await tools.getByRole('button', { name: 'Habitat overlay' }).click();
  await expect(tools.getByRole('button', { name: 'Habitat overlay' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await tools.getByRole('button', { name: exhibit.name }).click();
  const exhibitWindow = page.getByRole('group', { name: exhibit.name });
  await expect(exhibitWindow.getByText('$4.50')).toBeVisible();
  await expect(exhibitWindow.getByText('25% / 10–20%')).toBeVisible();
  await exhibitWindow.getByRole('button', { name: 'Assign keeper' }).click();
  await exhibitWindow.getByRole('button', { name: 'Buy animal' }).click();
  const shop = page.getByRole('group', { name: 'Buy animal' });
  await expect(shop.getByText('$24.00')).toBeVisible();
  await shop.getByRole('button', { name: 'Buy', exact: true }).click();
  await shop.getByRole('button', { name: 'Close Buy animal' }).click();
  await exhibitWindow.getByRole('button', { name: /Test grazer/ }).click();
  const animal = page.getByRole('group', { name: 'Animal' });
  await expect(animal.getByText('80%', { exact: true })).toBeVisible();
  await expect(animal.getByText('Pregnant', { exact: true })).toBeVisible();
  await animal.getByRole('button', { name: 'Follow', exact: true }).click();
  const live = animal.getByRole('img', { name: 'Live animal view' });
  await expect(live).toBeVisible();
  await expect(live.locator('canvas')).toBeVisible();
  await animal.getByRole('button', { name: 'Sell animal' }).click();
  await animal.getByRole('button', { name: 'Close Animal' }).click();
  await exhibitWindow.getByRole('button', { name: `Close ${exhibit.name}` }).click();
  await tools
    .getByRole('button', { name: `${species.name} ${escapedId + 1}`, exact: true })
    .click();
  await animal.getByRole('button', { name: 'Capture animal' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { zooCommands: ZooCommand[] }).zooCommands.map(
          ({ action }) => action,
        ),
      ),
    )
    .toEqual([
      expect.objectContaining({ type: 'placeBarrier', barrierId: BarrierId.Glass, ...tile }),
      expect.objectContaining({ type: 'setGate', gate: true, open: false, ...tile }),
      expect.objectContaining({
        type: 'paintBiome',
        x0: tile.x,
        y0: tile.y,
        x1: end.x,
        y1: end.y,
      }),
      { type: 'assignKeeper', staffId: 4, exhibitId: exhibit.id, assigned: true },
      { type: 'buyAnimal', speciesId: species.id, exhibitId: exhibit.id },
      { type: 'adoptOutAnimal', animalId },
      { type: 'captureAnimal', animalId: escapedId, exhibitId: exhibit.id },
    ]);
  const saved = await savedWorld(page);
  const barriers = [];
  for (let el = saved.map.firstElement(tileId); el >= 0; el = saved.map.nextElement(el)) {
    if (saved.map.elType[el] !== ElementType.Wall) continue;
    const bits = saved.map.elData[el]!;
    barriers.push({
      id: barrierDefinition(bits)?.id,
      gate: barrierIsGate(bits),
      open: gateIsOpen(bits),
    });
  }
  expect(barriers).toContainEqual({ id: BarrierId.Glass, gate: true, open: false });

  await importWorld(page, serialize(createStarterWorld()));
  await expect(zoo).toBeHidden();
});
