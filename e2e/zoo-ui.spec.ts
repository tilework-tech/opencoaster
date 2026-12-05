import { expect, test } from './support/test';
import { changedArea, takeShot, writeFile } from './support/shots';
import {
  importWorld,
  savedWorld,
  startScenario,
  startStarterPark,
  toolbarAction,
} from './support/park';
import {
  centerCameraOn,
  createStarterWorld,
  findBuildableRun,
  tileScreenPoint,
} from './footpath-helpers';
import { serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { GuestState } from '../src/sim/guests/guest-store';
import { FeedbackDomain } from '../src/sim/core/feedback';
import { LandMaterial, terrainMaterial } from '../src/sim/map/styles';
import { ElementType, OWNED } from '../src/sim/map/tile-map';
import { BarrierId, barrierDefinition, barrierIsGate, gateIsOpen } from '../src/sim/zoo/barriers';
import type { MapData } from '../src/render/renderer';
import type { ZooSpecies, ZooView } from '../src/ui/zoo-data';
import type { SimClient } from '../src/worker/sim-client';
import { guestRowState, SNAPSHOT_STRIDE, type Snapshot } from '../src/worker/snapshot';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { setParkEntrance } from '../src/sim/guests/park';
import { staffPatrolTileEnabled } from '../src/sim/staff/staff-store';
import { SceneryItem } from '../src/sim/map/scenery';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';
import type { ZooCommand } from '../src/sim/zoo/commands';

for (const park of ['Sandbox', 'Starter Park']) {
  test(`builds a barrier and hires a zookeeper in a new ${park}`, async ({ page }) => {
    if (park === 'Sandbox') {
      await page.goto('/');
      await page.getByRole('button', { name: 'Sandbox' }).click();
    } else {
      await startStarterPark(page);
    }
    const toolbar = page.getByRole('navigation', { name: 'Park controls' });
    await expect(toolbar.getByRole('button', { name: 'Zoo tools' })).toBeVisible();
    await toolbarAction(page, 'Pause');

    const world = await savedWorld(page);
    const near = { x: world.park.entranceX, y: world.park.entranceY - 5 };
    const [tile, neighbor] = findBuildableRun(world, 2, near);
    await centerCameraOn(page, world, tile, 1.3);
    await toolbarAction(page, 'Zoo tools');
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
    await tools
      .getByRole('combobox', { name: 'Barrier type' })
      .selectOption(String(BarrierId.ChainLink));
    const [x, y] = await tileScreenPoint(page, world, tile);
    const [nx, ny] = await tileScreenPoint(page, world, neighbor);
    await page.mouse.click(x + (nx - x) * 0.39, y + (ny - y) * 0.39);
    await expect(page.getByText('Zoo action completed.')).toBeVisible();
    if (park === 'Sandbox') {
      await tools.getByRole('button', { name: 'Buy animal' }).click();
      const species = page.getByRole('listbox', { name: 'Species' });
      await expect(species.getByRole('option')).toHaveCount(SPECIES_CATALOG.length);
      await expect(species.getByRole('option', { name: 'Adélie penguin' })).toBeAttached();
      await page.getByRole('button', { name: 'Close Buy animal' }).click();
    }
    await toolbarAction(page, 'Resume');
    await toolbarAction(page, 'Staff');
    const staff = page.getByRole('group', { name: 'Staff', exact: true });
    await staff.getByRole('tab', { name: 'Zookeepers' }).click();
    await staff.getByRole('button', { name: 'Hire Zookeeper' }).click();
    await expect(staff.getByRole('button', { name: /^Open Zookeeper \d+ details$/ })).toBeVisible();
  });
}

test('inspects a closed exhibit from the Acacia Reserve map and buys a zebra', async ({ page }) => {
  await startScenario(page, 'Acacia Reserve');
  await toolbarAction(page, 'Pause');
  const world = await savedWorld(page);
  if (!world.map.isWalkable(world.map.index(24, 14))) {
    layPath(world, [[24, 14]]);
    await importWorld(page, serialize(world));
  }
  const interior = { x: 28, y: 14 };
  await centerCameraOn(page, world, interior, 1);
  await toolbarAction(page, 'Zoo tools');
  const tools = page.getByRole('group', { name: 'Zoo tools' });
  await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
  await tools
    .getByRole('combobox', { name: 'Barrier type' })
    .selectOption(String(BarrierId.ChainLink));
  const clickEdge = async (x: number, y: number, dx: number, dy: number) => {
    const [cx, cy] = await tileScreenPoint(page, world, { x, y });
    const [nx, ny] = await tileScreenPoint(page, world, { x: x + dx, y: y + dy });
    await page.mouse.click(cx + (nx - cx) * 0.39, cy + (ny - cy) * 0.39);
  };
  for (let i = 0; i < 6; i++) {
    await clickEdge(25 + i, 12, 0, -1);
    await clickEdge(25 + i, 17, 0, 1);
    await clickEdge(25, 12 + i, -1, 0);
    await clickEdge(30, 12 + i, 1, 0);
  }
  const exhibit = page.getByRole('group', { name: 'Exhibit 1', exact: true });
  await expect(exhibit.getByText('36 tiles')).toBeVisible();
  await exhibit.getByRole('button', { name: 'Close Exhibit 1' }).click();
  await page.mouse.click(...(await tileScreenPoint(page, world, interior)));
  await expect(exhibit.getByText('36 tiles')).toBeVisible();

  await tools.getByRole('button', { name: 'Gate', exact: true }).click();
  const gate = tools.getByRole('combobox', { name: 'Gate action' });
  await gate.selectOption({ label: 'Open gate' });
  await clickEdge(25, 14, -1, 0);
  await expect(exhibit.getByText('Open enclosure')).toBeVisible();
  await gate.selectOption({ label: 'Add or close gate' });
  await clickEdge(25, 14, -1, 0);
  await expect(tools.getByRole('button', { name: 'Inspect exhibit' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(exhibit.getByText('36 tiles')).toBeVisible();
  await exhibit.getByRole('button', { name: 'Close Exhibit 1' }).click();
  await page.mouse.click(...(await tileScreenPoint(page, world, interior)));
  await exhibit.getByRole('button', { name: 'Buy animal' }).click();
  const shop = page.getByRole('group', { name: 'Buy animal' });
  const species = shop.getByRole('listbox', { name: 'Species' });
  await expect(species.getByRole('option')).toHaveCount(6);
  await expect(shop.getByRole('combobox', { name: 'Exhibit' })).toHaveValue('1');
  await species.selectOption({ label: 'Plains zebra' });
  await shop.getByRole('button', { name: 'Buy', exact: true }).click();
  await shop.getByRole('button', { name: 'Close Buy animal' }).click();
  await expect(exhibit.getByRole('button', { name: /Plains zebra/ })).toBeVisible();
});

const exhibit = { id: 7, name: 'Willow enclosure', area: 12, waste: 3, food: 8, donations: 450 };
const species = {
  id: 3,
  name: 'Test grazer',
  price: 2400,
  popularity: 42,
  compatibilityMask: 1 << 3,
  predation: 'prey',
  diet: 'herbivore',
  habitat: { tilesPerAnimal: 6, water: [100, 200] },
  groupSize: [1, 4],
  barrier: { height: 2, strength: 40, climbProof: false },
  maturityAgeDays: 120,
} satisfies ZooSpecies;

test('zoo controls send build and animal commands and remain visible after import', async ({
  page,
}) => {
  await startStarterPark(page);
  const zoo = page.getByRole('button', { name: 'Zoo tools', exact: true });
  await expect(zoo).toBeVisible();
  const world = createStarterWorld();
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
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));
  await expect(zoo).toBeVisible();

  // Use a controlled exhibit and animal roster for the window actions in this UI test.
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
      let latest: Snapshot | null = sim.latest && { ...sim.latest, zoo: fixture };
      Object.defineProperty(sim, 'latest', {
        get: () => latest,
        set(snapshot: Snapshot | null) {
          latest = snapshot?.scenario.zooEnabled ? { ...snapshot, zoo: fixture } : snapshot;
        },
      });
    },
    { exhibit, species, tileId, mapSize: world.map.width * world.map.height },
  );

  await zoo.click();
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
  const follow = animal.getByRole('button', { name: 'Follow', exact: true });
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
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
  await expect(zoo).toBeVisible();
});

for (const backend of ['WebGL2', 'Canvas2D']) {
  test(`a live enclosure supports residents, keepers, guest donations and reload on ${backend}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(backend === 'Canvas2D' ? 420_000 : 150_000);
    if (backend === 'Canvas2D') {
      await page.setViewportSize({ width: 1280, height: 640 });
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
          return getContext.call(this, type as '2d', ...(args as []));
        } as typeof getContext;
      });
    }

    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    const world = flatWorld(24, 27, 128);
    layPath(world, row(12, 0, 9));
    setParkEntrance(world, 1, 12);
    await importWorld(page, serialize(world));
    await centerCameraOn(page, world, { x: 11, y: 10 }, 1.3);

    const zoo = page.getByRole('button', { name: 'Zoo tools', exact: true });
    await zoo.click();
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Buy animal' }).click();
    const shop = page.getByRole('group', { name: 'Buy animal' });
    await expect(shop.getByRole('status')).toContainText(/close.*barriers/i);
    await expect(shop.getByRole('button', { name: 'Buy', exact: true })).toBeDisabled();
    await shop.getByRole('button', { name: 'Close Buy animal' }).click();
    await tools.getByRole('button', { name: 'Barrier', exact: true }).click();
    const barrierPicker = tools.getByRole('combobox', { name: 'Barrier type' });
    await expect(
      barrierPicker.getByRole('option', { name: /Chain-link fence.*Strength 160/ }),
    ).toBeAttached();
    await barrierPicker.selectOption(String(BarrierId.ChainLink));
    const edgePoint = async (
      x: number,
      y: number,
      dx: number,
      dy: number,
    ): Promise<[number, number]> => {
      const [cx, cy] = await tileScreenPoint(page, world, { x, y });
      const [nx, ny] = await tileScreenPoint(page, world, { x: x + dx, y: y + dy });
      return [cx + (nx - cx) * 0.39, cy + (ny - cy) * 0.39];
    };
    const dragEdge = async (
      x: number,
      y: number,
      endX: number,
      endY: number,
      dx: number,
      dy: number,
    ) => {
      const start = await edgePoint(x, y, dx, dy);
      const end = await edgePoint(endX, endY, dx, dy);
      await page.mouse.move(...start);
      await page.mouse.down();
      await page.mouse.move(...end, { steps: 4 });
      await page.mouse.up();
    };
    await dragEdge(9, 7, 13, 7, 0, -1);
    await dragEdge(9, 11, 13, 11, 0, 1);
    await dragEdge(9, 7, 9, 11, -1, 0);
    await dragEdge(13, 7, 13, 11, 1, 0);
    await expect(tools.getByRole('button', { name: 'Exhibit 1', exact: true })).toBeVisible();
    await tools.getByRole('button', { name: 'Buy animal' }).click();
    await shop.getByRole('listbox', { name: 'Species' }).selectOption({ label: 'Plains zebra' });
    await expect(shop.getByText('Savanna', { exact: true })).toBeVisible();
    await expect(shop.getByText('10 tiles per animal', { exact: true })).toBeVisible();
    await expect(shop.getByText('62 / 100', { exact: true })).toBeVisible();
    await expect(shop.getByText('Recommended barrier strength', { exact: true })).toBeVisible();
    await expect(shop.getByText('Giraffe, Common ostrich', { exact: true })).toBeVisible();
    await shop.getByRole('button', { name: 'Buy', exact: true }).click();
    await expect(shop.getByRole('status')).toContainText(/closed keeper gate.*path/i);
    await expect(tools.getByRole('button', { name: /Plains zebra/ })).toHaveCount(0);
    await shop.getByRole('button', { name: 'Close Buy animal' }).click();
    await tools.getByRole('button', { name: 'Gate', exact: true }).click();
    await page.mouse.click(...(await edgePoint(9, 11, 0, 1)));
    await tools.getByRole('button', { name: 'Biome brush' }).click();
    await tools
      .getByRole('combobox', { name: 'Biome material' })
      .selectOption({ label: 'Savanna grass' });
    const start = await tileScreenPoint(page, world, { x: 9, y: 7 });
    const end = await tileScreenPoint(page, world, { x: 12, y: 11 });
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end, { steps: 4 });
    await page.mouse.up();
    const overlay = tools.getByRole('button', { name: 'Habitat overlay' });
    await tools.getByRole('button', { name: 'Exhibit 1', exact: true }).click();
    const enclosure = page.getByRole('group', { name: 'Exhibit 1', exact: true });
    await expect(enclosure.getByText('25 tiles')).toBeVisible();
    await enclosure.getByRole('button', { name: 'Buy animal' }).click();
    await shop.getByRole('listbox', { name: 'Species' }).selectOption({ label: 'Plains zebra' });
    await shop.getByRole('button', { name: 'Buy', exact: true }).click();
    await shop.getByRole('button', { name: 'Close Buy animal' }).click();
    await expect(enclosure.getByRole('button', { name: /Plains zebra/ })).toBeVisible();
    await enclosure.getByRole('button', { name: 'Buy animal' }).click();
    await shop.getByRole('listbox', { name: 'Species' }).selectOption({ label: 'Lion' });
    await expect(shop.getByRole('status')).toContainText(/Lion can hunt Plains zebra/i);
    await shop.getByRole('button', { name: 'Close Buy animal' }).click();
    await expect(enclosure.getByText('80% / 55–95%')).toBeVisible();
    const [tileX, tileY] = await tileScreenPoint(page, world, { x: 11, y: 9 });
    const tilePatch = { x: Math.floor(tileX) - 6, y: Math.floor(tileY) - 3, width: 12, height: 6 };
    const withoutOverlay = await takeShot(page, tilePatch);
    await overlay.click();
    await expect
      .poll(async () => changedArea(withoutOverlay, await takeShot(page, tilePatch), tilePatch))
      .toBeGreaterThan(5);

    await tools.getByRole('button', { name: 'Habitat features' }).click();
    const habitat = page.getByRole('group', { name: 'Habitat features', exact: true });
    for (const item of ['Climbing frame', 'Scratching post', 'Wallowing trough']) {
      await expect(habitat.getByRole('button', { name: new RegExp(item) })).toBeVisible();
    }
    await habitat.getByRole('button', { name: /Play ball/ }).click();
    await page.mouse.click(...(await tileScreenPoint(page, world, { x: 10, y: 9 })));
    await habitat.getByRole('button', { name: 'Close Habitat features' }).click();
    const enrichmentRow = enclosure.getByText('Enrichment items', { exact: true }).locator('..');
    await expect(enrichmentRow).toContainText('1');

    await enclosure.getByRole('button', { name: /Plains zebra/ }).click();
    const animal = page.getByRole('group', { name: 'Animal', exact: true });
    await toolbarAction(page, 'Resume');
    await expect(animal.getByText('Playing', { exact: true })).toBeVisible({ timeout: 45_000 });
    await animal.getByRole('button', { name: 'Close Animal' }).click();

    await toolbarAction(page, 'Staff');
    const staff = page.getByRole('group', { name: 'Staff', exact: true });
    await staff.getByRole('tab', { name: 'Zookeepers' }).click();
    await staff.getByRole('button', { name: 'Hire Zookeeper' }).click();
    await staff.getByRole('button', { name: /Open Zookeeper .* details/ }).click();
    await staff.getByRole('button', { name: 'Close Staff' }).click();
    const keeper = page.getByRole('group', { name: 'Worker', exact: true });
    await keeper.getByRole('tab', { name: 'Orders' }).click();
    const assignment = keeper.getByRole('checkbox', { name: 'Exhibit 1' });
    await assignment.click();
    await expect(assignment).toBeChecked();
    await expect(enclosure.getByRole('button', { name: 'Unassign keeper' })).toBeVisible();
    await keeper.getByRole('button', { name: 'Edit this worker patrol area' }).click();
    await keeper.getByRole('button', { name: 'Close Worker' }).click();
    const game = page.locator('#game');
    const bounds = (await game.boundingBox())!;
    const [patrolX, patrolY] = await tileScreenPoint(page, world, { x: 9, y: 12 });
    await game.click({ position: { x: patrolX - bounds.x, y: patrolY - bounds.y } });
    await expect(page.locator('.tool-status')).toHaveText('Patrol tile added to 9, 12.');
    await page.evaluate(
      ({ feeder, box }) => {
        const sim = (window as unknown as { __sim: SimClient }).__sim;
        sim.command({ type: 'placeScenery', x: 10, y: 10, item: feeder, rotation: 0 });
        sim.command({ type: 'placeScenery', x: 10, y: 12, item: box, rotation: 0 });
        sim.command({ type: 'setWater', x: 12, y: 8, width: 1, height: 1, level: 5 });
        sim.command({ type: 'spawnGuests', count: 100 });
        sim.setSpeed(4);
      },
      { feeder: SceneryItem.ExhibitFeeder, box: SceneryItem.DonationBox },
    );
    await expect
      .poll(
        async () => {
          const words = await page.evaluate((stride) => {
            const snapshot = (window as unknown as { __sim: SimClient }).__sim.latest;
            if (!snapshot) return [];
            return Array.from(
              { length: snapshot.guests.count },
              (_, row) => snapshot.guests.data[row * stride + 3]!,
            );
          }, SNAPSHOT_STRIDE);
          return words.some((word) => guestRowState(word) === GuestState.Viewing);
        },
        { timeout: 25_000 },
      )
      .toBe(true);
    const donations = () =>
      page.evaluate(
        () =>
          (window as unknown as { __sim: SimClient }).__sim.latest?.zoo?.exhibits.find(
            ({ id }) => id === 1,
          )?.donations ?? 0,
      );
    await expect.poll(donations, { timeout: 25_000 }).toBeGreaterThan(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __sim: SimClient }).__sim.latest?.zoo?.exhibits[0]?.food ?? 0,
        ),
      )
      .toBeGreaterThan(0);

    await writeFile(testInfo.outputPath('live-zoo.png'), (await takeShot(page)).png);

    await toolbarAction(page, 'Pause');
    const saved = await savedWorld(page);
    expect(saved.animals.count).toBe(1);
    const savedDonations = saved.exhibitMetadata.get(1)?.donationTotal;
    expect(savedDonations).toBeGreaterThan(0);
    await importWorld(page, serialize(saved));
    await expect.poll(donations).toBe(savedDonations);
    const loaded = await savedWorld(page);
    expect(loaded.animals.count).toBe(1);
    expect(loaded.keepers.assignments.get(0)).toEqual([1]);
    expect(staffPatrolTileEnabled(loaded, 0, 9, 12)).toBe(true);
    expect(loaded.exhibits.composition(1)?.enrichment).toBe(1);
    const gateTile = loaded.map.index(9, 11);
    const gateStates = [];
    for (let el = loaded.map.firstElement(gateTile); el >= 0; el = loaded.map.nextElement(el)) {
      if (loaded.map.elType[el] !== ElementType.Wall || (loaded.map.elFlags[el] & 3) !== 1)
        continue;
      const data = loaded.map.elData[el]!;
      gateStates.push({ gate: barrierIsGate(data), open: gateIsOpen(data) });
    }
    expect(gateStates).toEqual([{ gate: true, open: false }]);
  });
}
