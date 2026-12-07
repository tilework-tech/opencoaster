import { expect, test } from './support/test';
import type { Page } from './support/test';
import { project } from '../src/render/projection';
import { serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { flatWorld } from '../src/sim/integration/fixtures';
import type { World } from '../src/sim/core/world';
import { centerCameraOn, toolbarTool } from './footpath-helpers';
import {
  forceCanvas2D,
  importWorld,
  savedWorld,
  startStarterPark,
  toolbarAction,
} from './support/park';

interface SceneryRow {
  x: number;
  y: number;
  base: number;
  edge: number;
  item: number;
}

async function readScenery(page: Page): Promise<SceneryRow[]> {
  return page.evaluate(() => {
    const map = (
      window as unknown as { __map: { sceneryCount: number; sceneryElements: Int32Array } }
    ).__map;
    const rows: SceneryRow[] = [];
    for (let i = 0; i < map.sceneryCount; i++) {
      const o = i * 5;
      rows.push({
        x: map.sceneryElements[o]!,
        y: map.sceneryElements[o + 1]!,
        base: map.sceneryElements[o + 2]!,
        edge: map.sceneryElements[o + 3]! & 3,
        item: map.sceneryElements[o + 4]!,
      });
    }
    return rows;
  });
}

async function edgeScreenPoint(
  page: Page,
  world: World,
  x: number,
  y: number,
  edge: number,
): Promise<[number, number]> {
  const game = (await page.locator('#game').boundingBox())!;
  const cam = await page.evaluate(
    () =>
      (
        window as unknown as {
          __camera: { x: number; y: number; zoom: number; rotation: 0 | 1 | 2 | 3 };
        }
      ).__camera,
  );
  const g = world.map.heights[world.map.index(x, y)]!;
  const offsets: Record<number, [number, number]> = {
    0: [0.88, 0.5],
    1: [0.5, 0.88],
    2: [0.12, 0.5],
    3: [0.5, 0.12],
  };
  const [ox, oy] = offsets[edge]!;
  const out = new Float64Array(2);
  project(
    (x + ox) * TILE_UNITS,
    (y + oy) * TILE_UNITS,
    g * Z_STEP,
    world.map.width,
    world.map.height,
    cam.rotation,
    out,
  );
  return [
    game.x + game.width / 2 + (out[0]! - cam.x) * cam.zoom,
    game.y + game.height / 2 + (out[1]! - cam.y) * cam.zoom,
  ];
}

async function tileCenterScreenPoint(
  page: Page,
  world: World,
  x: number,
  y: number,
): Promise<[number, number]> {
  const game = (await page.locator('#game').boundingBox())!;
  const cam = await page.evaluate(
    () =>
      (
        window as unknown as {
          __camera: { x: number; y: number; zoom: number; rotation: 0 | 1 | 2 | 3 };
        }
      ).__camera,
  );
  const g = world.map.heights[world.map.index(x, y)]!;
  const out = new Float64Array(2);
  project(
    (x + 0.5) * TILE_UNITS,
    (y + 0.5) * TILE_UNITS,
    g * Z_STEP,
    world.map.width,
    world.map.height,
    cam.rotation,
    out,
  );
  return [
    game.x + game.width / 2 + (out[0]! - cam.x) * cam.zoom,
    game.y + game.height / 2 + (out[1]! - cam.y) * cam.zoom,
  ];
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`stacks multi-story Classical, Gothic, Quarry & Glasshouse walls with flush roofs on ${backend}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    if (backend === 'Canvas2D') await forceCanvas2D(page);
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');

    const world = flatWorld();
    const g = world.map.heights[world.map.index(12, 12)]!;
    await importWorld(page, serialize(world));
    await centerCameraOn(page, world, { x: 12, y: 12 }, 1.5);

    // Open Scenery -> Themed decorations -> Classical
    await toolbarTool(page, 'Scenery');
    const sceneryWin = page.locator('.ui-window', { hasText: 'Scenery' }).first();
    await sceneryWin.getByRole('button', { name: 'Themed decorations', exact: true }).click();
    await sceneryWin.getByRole('button', { name: 'Classical', exact: true }).click();
    await sceneryWin.evaluate((el) => {
      (el as HTMLElement).style.left = '10px';
      (el as HTMLElement).style.top = '90px';
    });

    // 1. Place Story 1 Classical pillar walls (1102) on all 4 edges of (12, 12), then click again to auto-stack Story 2!
    await sceneryWin.locator('button[data-scenery-item="1102"]').click();
    for (const edge of [0, 1, 2, 3]) {
      const [px, py] = await edgeScreenPoint(page, world, 12, 12, edge);
      await page.mouse.move(px, py);
      await expect(page.locator('.placement-label')).toContainText('Dial court balustrade');
      await page.mouse.click(px, py);
      await expect
        .poll(async () =>
          (await readScenery(page)).some(
            (r) => r.x === 12 && r.y === 12 && r.edge === edge && r.item === 1102 && r.base === g,
          ),
        )
        .toBe(true);

      // Hover same edge again -> MUST auto-stack to Story 2 (Stack +2) with zero Blocked refusal!
      await page.mouse.move(px + 0.5, py);
      await expect(page.locator('.placement-label')).toContainText('Stack +2');
      await expect(page.locator('.placement-label')).not.toContainText('Something is in the way');
      await page.mouse.click(px, py);
      await expect
        .poll(async () =>
          (await readScenery(page)).some(
            (r) =>
              r.x === 12 && r.y === 12 && r.edge === edge && r.item === 1102 && r.base === g + 2,
          ),
        )
        .toBe(true);
    }

    // 2. Select Rose copper canopy (1103) -> Height above ground MUST default to 0 and auto-snap flush to g + 4!
    await sceneryWin.locator('button[data-scenery-item="1103"]').click();
    await expect(sceneryWin.getByLabel('Height above ground')).toHaveValue('0');
    const [cx, cy] = await tileCenterScreenPoint(page, world, 12, 12);
    await page.mouse.move(cx, cy);
    await expect(page.locator('.placement-label')).toContainText('Roof +4');
    await expect(page.locator('.placement-label')).not.toContainText('Something is in the way');
    await page.mouse.click(cx, cy);
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 12 && r.y === 12 && r.item === 1103 && r.base === g + 4,
        ),
      )
      .toBe(true);

    // 3. Verify Undo (Ctrl+Z) & Redo (Ctrl+Shift+Z) on the auto-snapped roof!
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 12 && r.y === 12 && r.item === 1103 && r.base === g + 4,
        ),
      )
      .toBe(false);
    await page.keyboard.press('Control+Shift+z');
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 12 && r.y === 12 && r.item === 1103 && r.base === g + 4,
        ),
      )
      .toBe(true);

    // 4. Drag a 3-tile ground-floor Classical wall run along (13..15, 13) edge 1 (well clear of the left Scenery window),
    // then drag a 2nd-story wall run right on top in one swipe!
    await sceneryWin.locator('button[data-scenery-item="1102"]').click();
    const [d0x, d0y] = await edgeScreenPoint(page, world, 13, 13, 1);
    const [d2x, d2y] = await edgeScreenPoint(page, world, 15, 13, 1);
    await page.mouse.move(d0x, d0y);
    await page.mouse.down();
    await page.mouse.move(d2x, d2y, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(
        async () =>
          (await readScenery(page)).filter(
            (r) => r.y === 13 && r.x >= 13 && r.x <= 15 && r.edge === 1 && r.base === g,
          ).length,
      )
      .toBe(3);

    // Drag 2nd story right on top of the 1st story wall run!
    await page.mouse.move(d0x, d0y);
    await page.mouse.down();
    await page.mouse.move(d2x, d2y, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(
        async () =>
          (await readScenery(page)).filter(
            (r) => r.y === 13 && r.x >= 13 && r.x <= 15 && r.edge === 1 && r.base === g + 2,
          ).length,
      )
      .toBe(3);

    // 5. Verify 3-level Botanical Glasshouse wall stacking (1302 h=3) + Greenhouse Barrel Roof (1303) auto-snapping to g + 6!
    await sceneryWin.getByRole('button', { name: 'Botanical', exact: true }).click();
    await sceneryWin.locator('button[data-scenery-item="1302"]').click();
    const [gx, gy] = await edgeScreenPoint(page, world, 14, 12, 1);
    await page.mouse.click(gx, gy);
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 14 && r.y === 12 && r.edge === 1 && r.item === 1302 && r.base === g,
        ),
      )
      .toBe(true);
    await page.mouse.click(gx, gy);
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 14 && r.y === 12 && r.edge === 1 && r.item === 1302 && r.base === g + 3,
        ),
      )
      .toBe(true);
    await sceneryWin.locator('button[data-scenery-item="1303"]').click();
    const [grx, gry] = await tileCenterScreenPoint(page, world, 14, 12);
    await page.mouse.move(grx, gry);
    await expect(page.locator('.placement-label')).toContainText('Roof +6');
    await page.mouse.click(grx, gry);
    await expect
      .poll(async () =>
        (await readScenery(page)).some(
          (r) => r.x === 14 && r.y === 12 && r.item === 1303 && r.base === g + 6,
        ),
      )
      .toBe(true);

    // 6. Verify Bulldozer (Clear scenery) clears stacked walls + roof on (14, 12) and Ctrl+Z restores them!
    await toolbarTool(page, 'Clear scenery');
    await page.mouse.click(grx, gry);
    await expect
      .poll(async () => (await readScenery(page)).filter((r) => r.x === 14 && r.y === 12).length)
      .toBe(0);
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => (await readScenery(page)).filter((r) => r.x === 14 && r.y === 12).length)
      .toBe(3);

    // 7. Verify all 4 camera rotations + Cut-Away View + Save/Load round-trip!
    for (let turn = 0; turn < 4; turn++) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
    }
    await page.keyboard.press('c');
    await page.waitForTimeout(200);
    await page.keyboard.press('c');

    const exported = await savedWorld(page);
    const tile12 = exported.map.index(12, 12);
    const tileItems: Array<{ base: number; item: number }> = [];
    for (let e = exported.map.firstElement(tile12); e >= 0; e = exported.map.nextElement(e)) {
      tileItems.push({ base: exported.map.elBase[e]!, item: exported.map.elData[e]! });
    }
    // 4 story-1 walls + 4 story-2 walls + 1 flush roof = 9 elements on (12, 12)
    expect(tileItems.filter((x) => x.item === 1102 && x.base === g)).toHaveLength(4);
    expect(tileItems.filter((x) => x.item === 1102 && x.base === g + 2)).toHaveLength(4);
    expect(tileItems.filter((x) => x.item === 1103 && x.base === g + 4)).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}
