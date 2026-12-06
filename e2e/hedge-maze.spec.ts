import { expect, test } from './support/test';
import type { World } from '../src/sim/core/world';
import { serialize } from '../src/save/save';
import { ElementType } from '../src/sim/map/tile-map';
import { SceneryItem } from '../src/sim/map/scenery';
import { applyRideCommand } from '../src/sim/rides/ride-commands';
import { validateRidePlacement } from '../src/sim/rides/ride-footprint';
import { createRide } from '../src/sim/rides/ride-operations';
import { RideResult } from '../src/sim/rides/ride-results';
import { RideType } from '../src/sim/rides/ride-types';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  centerMapOnTile,
  chooseRide,
  startStarterPark,
  toolbarAction,
  unlockRides,
} from './support/footprints';
import type { Tile } from './support/footprints';
import { tilePickPoint } from './support/shots';
import { openPage, savedWorld, starterWorld } from './support/park';

/** A 5 x 5 maze covering x 23-27, y 38-42: west of the Starter Park branch, north of its spur. */
const MAZE_ANCHOR: Tile = [25, 40];
const MAZE_ENTRANCE: Tile = [22, 40];
const MAZE_EXIT: Tile = [25, 43];

function mazeHedges(world: World): number {
  const map = world.map;
  let count = 0;
  for (let x = 23; x <= 27; x++)
    for (let y = 38; y <= 42; y++)
      for (let e = map.firstElement(map.index(x, y)); e >= 0; e = map.nextElement(e))
        if (map.elType[e] === ElementType.SmallScenery && map.elData[e] === SceneryItem.MazeHedge)
          count++;
  return count;
}

function parkWithMaze(): World {
  const world = starterWorld();
  world.economy.cash = 5_000_000;
  expect(validateRidePlacement(world, RideType.Maze, ...MAZE_ANCHOR, 0)).toBe(RideResult.Ok);
  const rideId = createRide(world, RideType.Maze, ...MAZE_ANCHOR);
  for (const [type, [x, y]] of [
    ['placeRideEntrance', MAZE_ENTRANCE],
    ['placeRideExit', MAZE_EXIT],
  ] as const)
    expect(applyRideCommand(world, { type, rideId, x, y })).toBe(RideResult.Ok);
  return world;
}

test('the Maze tool plants a hedge inside a Hedge Maze from its ride window', async ({
  browser,
}, testInfo) => {
  const page = await openPage(browser, false);
  await startStarterPark(page);
  const world = parkWithMaze();
  const before = mazeHedges(world);
  const savePath = testInfo.outputPath('maze.park');
  await mkdir(dirname(savePath), { recursive: true });
  await writeFile(savePath, serialize(world));
  await toolbarAction(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles(savePath);
  await expect(page.locator('.save-menu .save-message')).toHaveText('Imported save file.', {
    timeout: 30_000,
  });

  await toolbarAction(page, 'Rides');
  await page
    .locator('[data-panel="ride-list"] .list-row')
    .filter({ hasText: 'Hedge Maze' })
    .click();
  const rideWindow = page
    .locator('.ui-window')
    .filter({ has: page.getByRole('button', { name: 'Edit maze' }) });
  await rideWindow.getByRole('button', { name: 'Locate' }).click();
  await rideWindow.getByRole('button', { name: 'Edit maze' }).click();
  const mazePanel = page.locator('[data-panel="maze-construction"]');
  await expect(mazePanel).toBeVisible();
  await expect(page.locator('.tool-status')).toContainText('Maze Construction');
  await mazePanel.getByRole('button', { name: 'Fill Walls' }).click();
  await page.locator('[data-panel="ride-list"] button[data-action="close-ride-list"]').click();
  await rideWindow.locator('button[data-action^="close-ride-"]').click();

  // Locate centres the camera on the maze's anchor tile; tap just east of its centre.
  const game = await page.locator('#game').boundingBox();
  if (!game) throw new Error('Game viewport is missing');
  await page.mouse.click(game.x + game.width / 2 + 14, game.y + game.height / 2 - 7);
  await expect(page.locator('.tool-status')).toHaveText('Done.');
  await expect.poll(async () => mazeHedges(await savedWorld(page))).toBe(before + 1);
});

test('selects a 3 × 3 maze in the build tool and saves its smaller perimeter', async ({
  page,
}, testInfo) => {
  await startStarterPark(page);
  await unlockRides(page, testInfo, [RideType.Maze]);
  await centerMapOnTile(page, MAZE_ANCHOR);
  await chooseRide(page, 'Gentle rides', RideType.Maze);
  const footprint = page.getByRole('combobox', { name: 'Maze size' });
  await expect(footprint).toHaveValue('5');
  await footprint.selectOption('3');
  const point = await tilePickPoint(page, MAZE_ANCHOR);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.tool-status')).toContainText('entrance');
  await expect.poll(async () => mazeHedges(await savedWorld(page))).toBe(12);
});

test('places a freeform 1 × 1 maze, immediately arms Maze Builder, and drag-expands tiles', async ({
  page,
}, testInfo) => {
  await startStarterPark(page);
  await unlockRides(page, testInfo, [RideType.Maze]);
  await centerMapOnTile(page, MAZE_ANCHOR);
  await chooseRide(page, 'Gentle rides', RideType.Maze);
  const footprint = page.getByRole('combobox', { name: 'Maze size' });
  await expect(page.locator('.maze-starter-note')).toContainText('expand freely');
  await footprint.selectOption('1');
  const startPoint = await tilePickPoint(page, MAZE_ANCHOR);
  await page.mouse.click(startPoint.x, startPoint.y);

  // Maze Builder opens and arms immediately with 1 tile and freeform readout.
  const mazePanel = page.locator('[data-panel="maze-construction"]');
  await expect(mazePanel).toBeVisible();
  await expect(mazePanel.locator('.maze-stats-well')).toContainText('1 tile · Expand freely');

  // Drag across three adjacent clear tiles westwards to expand in one smooth stroke.
  const endPoint = await tilePickPoint(page, [MAZE_ANCHOR[0] - 3, MAZE_ANCHOR[1]]);
  await page.mouse.move(startPoint.x, startPoint.y);
  await page.mouse.down();
  await page.mouse.move(endPoint.x, endPoint.y, { steps: 12 });
  await page.mouse.up();

  await expect
    .poll(async () => {
      const world = await savedWorld(page);
      const rideId = world.rides.slotToId[0]!;
      return world.mazes.get(rideId)?.tiles.size ?? 0;
    })
    .toBeGreaterThanOrEqual(3);
});
