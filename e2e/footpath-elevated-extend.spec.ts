import { expect, test } from './support/test';
import type { Page } from '@playwright/test';
import { project } from '../src/render/projection';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import type { World } from '../src/sim/core/world';
import {
  centerCameraOn,
  createStarterWorld,
  hudCashCents,
  startStarterPark,
  tileScreenPoint,
  toolbarTool,
} from './footpath-helpers';

const END = { x: 31, y: 44 };
const START_LEVEL = 4;

async function elevatedTileScreenPoint(
  page: Page,
  world: World,
  tile: { x: number; y: number },
  level: number,
): Promise<[number, number]> {
  const game = await page.locator('#game').boundingBox();
  if (!game) throw new Error('Game viewport is missing');
  const camera = await page.evaluate(() => {
    const { x, y, zoom, rotation } = (
      window as unknown as {
        __camera: { x: number; y: number; zoom: number; rotation: 0 | 1 | 2 | 3 };
      }
    ).__camera;
    return { x, y, zoom, rotation };
  });
  const projected = new Float64Array(2);
  project(
    (tile.x + 0.5) * TILE_UNITS,
    (tile.y + 0.5) * TILE_UNITS,
    level * Z_STEP,
    world.map.width,
    world.map.height,
    camera.rotation,
    projected,
  );
  return [
    game.x + game.width / 2 + (projected[0]! - camera.x) * camera.zoom,
    game.y + game.height / 2 + (projected[1]! - camera.y) * camera.zoom,
  ];
}

test('clicks an elevated bridge directly in mid-air to branch (Piece) and extend (Lay line)', async ({
  page,
}) => {
  const world = createStarterWorld();
  await startStarterPark(page);
  await toolbarTool(page, 'Footpaths');

  // Build a 3-tile ramp up to level 7, then a 2-tile elevated bridge deck at (31,40) and (31,39).
  await page.getByRole('tab', { name: 'Piece by piece' }).click();
  await centerCameraOn(page, world, { x: 31, y: 40 }, 1);
  const [endX, endY] = await tileScreenPoint(page, world, END);
  await page.mouse.click(endX, endY);

  const ghost = page.locator('.path-ghost-tile');
  await page.keyboard.press(']');
  for (let i = 0; i < 3; i++) {
    await expect(ghost).toHaveAttribute('data-y', String(43 - i));
    await expect(ghost).toHaveAttribute('data-z', String(START_LEVEL + i));
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await expect(ghost).toHaveAttribute('data-y', String(42 - i));
    await expect(ghost).toHaveAttribute('data-z', String(START_LEVEL + i + 1));
  }
  const bridgeLevel = START_LEVEL + 3; // 7
  await page.keyboard.press('\\');
  for (let i = 0; i < 2; i++) {
    await expect(ghost).toHaveAttribute('data-y', String(40 - i));
    await expect(ghost).toHaveAttribute('data-z', String(bridgeLevel));
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await expect(ghost).toHaveAttribute('data-y', String(39 - i));
  }

  // Click empty ground away from the bridge (to the right of the Footpaths window) so the cursor resets to ground.
  const awayTile = { x: 35, y: 44 };
  const awayGround = world.map.heights[world.map.index(awayTile.x, awayTile.y)]!;
  const [awayX, awayY] = await tileScreenPoint(page, world, awayTile);
  await page.mouse.click(awayX, awayY);
  await expect(page.locator('.tool-status')).toContainText(
    `Cursor at ${awayTile.x}, ${awayTile.y}.`,
  );
  await expect(page.locator('.path-height-readout')).toHaveText(`Build height: ${awayGround}`);

  // 1) Click directly on the floating bridge end (31, 39) at level 7 in mid-air.
  const [tipX, tipY] = await elevatedTileScreenPoint(page, world, { x: 31, y: 39 }, bridgeLevel);
  await page.mouse.click(tipX, tipY);

  await expect(page.locator('.tool-status')).toContainText('Locked onto path end at 31, 39');
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toHaveAttribute('data-x', '31');
  await expect(ghost).toHaveAttribute('data-y', '38');
  await expect(ghost).toHaveAttribute('data-z', String(bridgeLevel));
  // Ground-footprint highlight and dashed plumb line should appear under the airborne ghost.
  await expect(page.locator('.path-ghost-ground')).toHaveCount(1);
  await expect(page.locator('.path-ghost-plumb')).toHaveCount(1);
  await expect(page.locator('.path-ghost-anchor')).toHaveCount(1);

  // 2) Click directly on the middle of the floating bridge (31, 40) at level 7 (2 connected edges),
  // rotate with R to swing around the elevated tile, and build a mid-air branch.
  const [midX, midY] = await elevatedTileScreenPoint(page, world, { x: 31, y: 40 }, bridgeLevel);
  await page.mouse.click(midX, midY);
  await expect(page.locator('.tool-status')).toContainText('Locked onto elevated path at 31, 40');
  await expect(ghost).toHaveAttribute('data-z', String(bridgeLevel));

  const firstBranchX = await ghost.getAttribute('data-x');
  await page.keyboard.press('r');
  await expect(ghost).toHaveAttribute('data-z', String(bridgeLevel));
  const rotatedBranchX = await ghost.getAttribute('data-x');
  // Rotating swings the preview to another side of (31, 40) at the same bridge level.
  expect(rotatedBranchX).not.toBe(firstBranchX);

  const cashBeforeBranch = await hudCashCents(page);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.locator('.tool-status')).toContainText('Built at');
  await expect.poll(() => hudCashCents(page)).toBe(cashBeforeBranch - 1_000);

  // 3) Switch to Lay line and drag straight out from the elevated bridge tip (31, 39) in mid-air.
  await page.getByRole('tab', { name: 'Lay line' }).click();
  await page.mouse.move(tipX, tipY);
  await expect(page.locator('.path-ghost-label')).toContainText(
    `Elevated bridge (level ${bridgeLevel})`,
  );

  const [dragEndX, dragEndY] = await elevatedTileScreenPoint(
    page,
    world,
    { x: 31, y: 36 },
    bridgeLevel,
  );
  const cashBeforeDrag = await hudCashCents(page);
  await page.mouse.move(tipX, tipY);
  await page.mouse.down();
  await page.mouse.move(dragEndX, dragEndY, { steps: 12 });
  await expect(page.locator(`.path-ghost-tile[data-z="${bridgeLevel}"]`)).toHaveCount(3);
  await expect(page.locator('.path-ghost-plumb')).toHaveCount(3);
  await page.mouse.up();

  await expect(page.locator('.tool-status')).toContainText('Laid 3 footpath tiles');
  await expect.poll(() => hudCashCents(page)).toBe(cashBeforeDrag - 3 * 1_000);
});
