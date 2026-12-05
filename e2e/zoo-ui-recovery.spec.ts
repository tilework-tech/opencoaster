import { expect, test } from './support/test';
import { importWorld, savedWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { TICKS_PER_MONTH } from '../src/sim/economy/calendar';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { AnimalFlag, AnimalSex } from '../src/sim/zoo/animal-store';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { animalSystem } from '../src/sim/zoo/animal-system';
import { BarrierId, withBarrierCondition } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { ZooResult } from '../src/sim/zoo/commands';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';

const gate = { x: 13, y: 16, edge: 1 };
const center = { x: 13, y: 14 };
const zebra = SPECIES_CATALOG[1];

function enclosure() {
  const world = flatWorld(32, 71);
  const sim = new Simulation(world);
  layPath(world, [...row(17, 10, 17), [13, 18], [13, 19], [13, 20]]);
  expect(setParkEntrance(world, 13, 20)).toBe(true);
  const action = (value: ZooAction) => {
    sim.enqueue({ type: 'zoo', action: value });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);
  };
  const wall = (x: number, y: number, edge: number) =>
    action({ type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Glass });
  for (let x = 10; x <= 16; x++) {
    wall(x, 10, 3);
    wall(x, 16, 1);
  }
  for (let y = 10; y <= 16; y++) {
    wall(10, y, 2);
    wall(16, y, 0);
  }
  action({ type: 'setGate', ...gate, gate: true, open: false });
  const tile = world.map.index(center.x, center.y);
  const exhibit = world.exhibits.exhibitOf(tile);
  expect(exhibit).toBeGreaterThan(0);
  return { world, tile, exhibit };
}

test('shows a simulation-born baby and an unwell animal in Zoo windows', async ({
  page,
}, testInfo) => {
  const { world, exhibit, tile } = enclosure();
  const mother = spawnAnimal(world, zebra, exhibit, tile, AnimalSex.Female, 0);
  const father = spawnAnimal(world, zebra, exhibit, tile + 2, AnimalSex.Male, 0);
  world.animals.cols.pregnancyTicks[mother] = 1;
  world.animals.cols.stateTimer[mother] = world.animals.slotToId[father] + 1;
  animalSystem.update(world);
  const child = world.animals.count - 1;
  expect(world.animals.cols.flags[child] & AnimalFlag.Juvenile).toBeTruthy();
  world.animals.cols.flags[mother] |= AnimalFlag.Sick;

  await startStarterPark(page);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));
  await centerCameraOn(page, world, center, 2.5);
  await toolbarAction(page, 'Zoo tools');
  const tools = page.getByRole('group', { name: 'Zoo tools' });
  await tools.getByRole('button', { name: `Exhibit ${exhibit}`, exact: true }).click();
  const panel = page.getByRole('group', { name: `Exhibit ${exhibit}`, exact: true });
  await expect(panel.getByText('Area', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText(/^\d+ tiles$/)).toBeVisible();
  await expect(panel.getByText('Sick', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: /Plains zebra .*Baby/ }).click();
  const animal = page.getByRole('group', { name: 'Animal', exact: true });
  await expect(animal.getByText('Baby', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('zoo-baby-and-health.png') });
});

test('replaces a breached barrier and recaptures the same animal from its window', async ({
  page,
}, testInfo) => {
  const { world, exhibit, tile } = enclosure();
  const resident = spawnAnimal(world, zebra, exhibit, tile, AnimalSex.Female, 0);
  const animalId = world.animals.slotToId[resident];
  const gateTile = world.map.index(gate.x, gate.y);
  const wall = world.map.firstElement(gateTile);
  world.map.setBarrierData(gateTile, wall, withBarrierCondition(world.map.elData[wall], 40));
  world.tick = TICKS_PER_MONTH;
  animalSystem.update(world);
  expect(world.animals.cols.exhibit[resident]).toBe(0);
  expect(world.exhibits.isOpen?.(exhibit)).toBe(true);

  await startStarterPark(page);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));
  await centerCameraOn(page, world, { x: gate.x, y: gate.y }, 1);
  await toolbarAction(page, 'Zoo tools');
  const tools = page.getByRole('group', { name: 'Zoo tools' });
  await tools.getByRole('button', { name: `Plains zebra ${animalId + 1}`, exact: true }).click();
  const animal = page.getByRole('group', { name: 'Animal', exact: true });
  const recapture = animal.getByRole('button', { name: 'Recapture', exact: true });
  await expect(recapture).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('zoo-escape-before-repair.png') });

  await animal.getByRole('button', { name: 'Close Animal' }).click();
  await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
  const [x, y] = await tileScreenPoint(page, world, gate);
  const [nx, ny] = await tileScreenPoint(page, world, { x: gate.x, y: gate.y + 1 });
  const edgePoint = [x + (nx - x) * 0.39, y + (ny - y) * 0.39] as const;
  const remove = tools.getByRole('checkbox', { name: 'Remove barriers' });
  await remove.check();
  await page.mouse.click(...edgePoint);
  await remove.uncheck();
  await tools.getByRole('combobox', { name: 'Barrier type' }).selectOption(String(BarrierId.Glass));
  await page.mouse.click(...edgePoint);
  await tools.getByRole('button', { name: 'Gate', exact: true }).click();
  await page.mouse.click(...edgePoint);
  await tools.getByRole('button', { name: `Plains zebra ${animalId + 1}`, exact: true }).click();
  await expect(recapture).toBeEnabled();
  await recapture.click();
  await expect(recapture).toBeHidden();
  await page.getByRole('button', { name: 'Recent messages' }).click();
  const news = page.getByRole('group', { name: 'Recent messages', exact: true });
  await expect(news.getByText(/tranquilized and recaptured/i)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('zoo-escape-recaptured.png') });
  const restored = await savedWorld(page);
  expect(restored.animals.cols.exhibit[restored.animals.idToSlot[animalId]]).toBe(exhibit);
});
