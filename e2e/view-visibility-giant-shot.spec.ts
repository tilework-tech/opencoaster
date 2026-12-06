import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { SAVE_VERSION, serialize } from '../src/save/save';
import { TRACK_STEPS_PER_LEVEL } from '../src/sim/core/constants';
import { setPersonPosition } from '../src/sim/core/person-position';
import { Simulation } from '../src/sim/core/simulation';
import { spawnGuest } from '../src/sim/guests/guest-store';
import { placePath } from '../src/sim/map/paths';
import {
  placeScenery,
  SCENERY_CATALOG,
  SceneryCategory,
  SceneryItem,
} from '../src/sim/map/scenery';
import { ElementType, PathFlag, Surface } from '../src/sim/map/tile-map';
import { barrierResearchId, speciesResearchId } from '../src/sim/research/zoo-research';
import { buildCircuit, createCoaster, SMALL_CIRCUIT } from '../src/sim/rides/coaster-fixtures';
import { RideType } from '../src/sim/rides/ride-types';
import { BarrierId } from '../src/sim/zoo/barriers';
import { applyZooCommand } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';
import {
  centreOnTile,
  forceCanvas2D,
  hudCash,
  importWorld,
  savedWorld,
  startStarterPark,
  starterWorld,
  toolbarAction,
} from './support/park';
import { changedArea, screenPointOfTileCoord, takeShot, writeFile } from './support/shots';
import { expect, test } from './support/test';
import type { Page } from './support/test';

test.use({ serviceWorkers: 'block' });

const CAPTURE_PROOF = process.env.CAPTURE_PROOF === '1';
const PROOF_DIR = '.local/proof-shots';

/**
 * Builds a deterministic Save v59 showcase park on top of Starter Park containing:
 * - A 4x4 multi-story building (ground walls at level 4, upper walls + roofs at level 6)
 *   spanning an interior footpath at level 4
 * - An elevated footpath bridge at level 6 with supports
 * - A dense grove of oak/blossom trees alongside the prebuilt coaster
 * - A closed Zoo exhibit with keeper gate and sculpted Lion & Zebra animals
 * - Active walking guests & staff
 */
function buildDenseShowcaseWorld() {
  const world = starterWorld();
  world.scenario = { ...world.scenario, zoo: { enabled: true } };
  const sim = new Simulation(world);
  const map = world.map;
  const roofDef = SCENERY_CATALOG.find((s) => s.roof && !s.rideOnly)!;
  const wallDef =
    SCENERY_CATALOG.find((s) => s.edgeWall && !s.rideOnly && /wall|panel|facade/i.test(s.name)) ??
    SCENERY_CATALOG.find(
      (s) => s.edgeWall && !s.rideOnly && s.category === SceneryCategory.Themed,
    )!;

  // Flat build zone in Starter Park clearing (ground level 4)
  const bx = 28;
  const by = 24;

  // Clear random starter scenery across our showcase zone (coaster + building + zoo)
  for (let y = by - 5; y <= by + 9; y++) {
    for (let x = bx - 10; x <= bx + 11; x++) {
      if (!map.inBounds(x, y)) continue;
      const idx = map.index(x, y);
      let cursor = map.firstElement(idx);
      while (cursor >= 0) {
        const next = map.nextElement(cursor);
        const type = map.elType[cursor];
        if (type === ElementType.SmallScenery || type === ElementType.LargeScenery) {
          map.removeElement(idx, cursor);
        }
        cursor = next;
      }
      if (map.surface[idx] === Surface.Grass) {
        map.heights[idx] = 4;
        map.slope[idx] = 0;
      }
    }
  }

  // Wooden Coaster circuit with elevated lift hill & running train right beside the building
  const rideId = createCoaster(sim, RideType.WoodenCoaster, bx - 8, by);
  buildCircuit(sim, rideId, SMALL_CIRCUIT, {
    x: bx - 7,
    y: by + 1,
    z: 4 * TRACK_STEPS_PER_LEVEL,
    dir: 0,
  });
  sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  for (let t = 0; t < 18; t++) sim.step();

  // Interior ground-level footpath running through the 4x4 building (level 4)
  for (let x = bx - 1; x <= bx + 4; x++) {
    placePath(map, { x, y: by + 1, z: 4, flags: PathFlag.Edges, surface: 0 });
  }
  // Elevated footpath bridge right beside the building (level 6, with supports)
  for (let x = bx; x <= bx + 3; x++) {
    placePath(map, { x, y: by + 4, z: 6, flags: PathFlag.Edges, surface: 0 });
  }

  // Multi-story building perimeter walls (ground floor z=4, second story z=6)
  for (let x = bx; x < bx + 4; x++) {
    placeScenery(map, x, by, wallDef.id, 3, 4);
    placeScenery(map, x, by, wallDef.id, 3, 6);
    placeScenery(map, x, by + 3, wallDef.id, 1, 4);
    placeScenery(map, x, by + 3, wallDef.id, 1, 6);
  }
  for (let y = by; y < by + 4; y++) {
    placeScenery(map, bx, y, wallDef.id, 2, 4);
    placeScenery(map, bx, y, wallDef.id, 2, 6);
    placeScenery(map, bx + 3, y, wallDef.id, 0, 4);
    placeScenery(map, bx + 3, y, wallDef.id, 0, 6);
  }
  // Full 4x4 elevated roof at z=7 capping the two-story building cleanly
  for (let y = by; y < by + 4; y++) {
    for (let x = bx; x < bx + 4; x++) {
      placeScenery(map, x, y, roofDef.id, 0, 7);
    }
  }

  // Dense grove of trees framing the building, bridge & coaster
  const treeSpots: Array<[number, number, SceneryItem]> = [
    [bx - 2, by, SceneryItem.OakTree],
    [bx - 2, by + 2, SceneryItem.BlossomTree],
    [bx - 2, by + 4, SceneryItem.OakTree],
    [bx + 4, by + 4, SceneryItem.BirchTree],
    [bx + 4, by, SceneryItem.BlossomTree],
    [bx + 1, by - 2, SceneryItem.OakTree],
    [bx + 3, by - 2, SceneryItem.AutumnTree],
    [bx + 5, by + 5, SceneryItem.OakTree],
  ];
  for (const [tx, ty, item] of treeSpots) {
    placeScenery(map, tx, ty, item, 0);
  }

  // Closed 5x5 Zoo exhibit next to the building with keeper gate & sculpted Plains Zebras
  const zx = bx + 5;
  const zy = by;
  const zebra =
    SPECIES_CATALOG.find((s) => s.name.toLowerCase().includes('zebra')) ?? SPECIES_CATALOG[1]!;
  world.research.unlocked.add(barrierResearchId(BarrierId.Wood));
  world.research.unlocked.add(speciesResearchId(zebra.id));
  const prevEditor = world.editorMode;
  world.editorMode = true;
  for (let x = zx; x < zx + 5; x++) {
    applyZooCommand(world, {
      type: 'placeBarrier',
      barrierId: BarrierId.Wood,
      x,
      y: zy,
      edge: 3,
    });
    applyZooCommand(world, {
      type: 'placeBarrier',
      barrierId: BarrierId.Wood,
      x,
      y: zy + 4,
      edge: 1,
    });
  }
  for (let y = zy; y < zy + 5; y++) {
    applyZooCommand(world, {
      type: 'placeBarrier',
      barrierId: BarrierId.Wood,
      x: zx,
      y,
      edge: 2,
    });
    applyZooCommand(world, {
      type: 'placeBarrier',
      barrierId: BarrierId.Wood,
      x: zx + 4,
      y,
      edge: 0,
    });
  }
  applyZooCommand(world, {
    type: 'setGate',
    x: zx,
    y: zy + 1,
    edge: 2,
    gate: true,
    open: false,
    barrierId: BarrierId.Wood,
  });
  refreshExhibits(world);
  const exhibitId = world.exhibits.exhibitOf(map.index(zx + 1, zy + 1));
  if (exhibitId > 0) {
    applyZooCommand(world, { type: 'buyAnimal', speciesId: zebra.id, exhibitId });
    applyZooCommand(world, { type: 'buyAnimal', speciesId: zebra.id, exhibitId });
  }
  world.editorMode = prevEditor;
  expect(world.animals.count, 'showcase park includes Zoo animals').toBeGreaterThanOrEqual(2);

  // Place visible guests on footpaths around the building so Hide Guests & Staff is unmistakable
  const guestSpots: Array<[number, number]> = [
    [bx - 1, by + 1],
    [bx + 4, by + 1],
    [bx, by + 1],
    [bx + 3, by + 1],
    [bx - 1, by + 1],
    [bx + 4, by + 1],
  ];
  for (const [gx, gy] of guestSpots) {
    if (spawnGuest(world)) {
      const guestId = world.guests.slotToId[world.guests.count - 1];
      if (guestId !== undefined) setPersonPosition(world, 'guest', guestId, gx, gy);
    }
  }

  return {
    world,
    interiorTile: [bx + 2, by + 2] as const,
    focusTile: [bx, by + 2] as const,
  };
}

async function waitFrames(page: Page, count = 4): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const tick = () => {
          if (--left <= 0) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function activeRendererName(page: Page): Promise<string> {
  await toolbarAction(page, 'Game options');
  await page.getByRole('tab', { name: 'Display' }).click();
  const value = await page
    .locator('.stat-row', { hasText: 'Active renderer' })
    .locator('.stat-value')
    .innerText();
  await page.getByRole('button', { name: 'Close Options' }).click();
  return value.trim();
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`Cut-Away, See-Through toggles, Giant Park Screenshot & Save v59 parity (${backend})`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    if (backend === 'Canvas2D') await forceCanvas2D(page);
    await startStarterPark(page);
    expect(await activeRendererName(page)).toBe(backend);

    const { world, interiorTile, focusTile } = buildDenseShowcaseWorld();
    await importWorld(page, serialize(world));
    // Pause so guests/trains hold steady for crisp pixel diffs & matched before/after shots
    await page.keyboard.press(' ');
    await centreOnTile(page, focusTile[0], focusTile[1], 64);
    await waitFrames(page, 3);

    const game = (await page.locator('#game').boundingBox())!;
    const sceneBox = {
      x: Math.round(game.x + 80),
      y: Math.round(game.y + 80),
      width: Math.round(game.width - 160),
      height: Math.round(game.height - 160),
    };

    // --- 1. Cut-Away View: BEFORE vs AFTER slicing roof + under-roof placement + Ctrl+Z ---
    const beforeNormal = await takeShot(page);
    if (CAPTURE_PROOF) {
      const fullBefore = await page.screenshot();
      await writeFile(`${PROOF_DIR}/${backend.toLowerCase()}-01-before-normal.png`, fullBefore);
    }

    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();

    // Activate Cut-Away View and set height to H = 4 (slices off z=6 roof & elevated bridge)
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    await expect(viewWin.getByRole('button', { name: 'Cut-Away View (C)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Test + / - steppers & keyboard , / .
    await viewWin.getByRole('button', { name: 'Raise cut-away height' }).click();
    await expect(viewWin.locator('.view-cutaway-readout')).toHaveText('H = 5');
    await viewWin.getByRole('button', { name: 'Lower cut-away height' }).click();
    await expect(viewWin.locator('.view-cutaway-readout')).toHaveText('H = 4');
    await page.keyboard.press('.');
    await expect(viewWin.locator('.view-cutaway-readout')).toHaveText('H = 5');
    await page.keyboard.press(',');
    await expect(viewWin.locator('.view-cutaway-readout')).toHaveText('H = 4');

    // Verify HUD active-filter badge sits cleanly above the status bar & toolbar badge count = 1
    const filterHud = page.locator('.view-filter-hud');
    await expect(filterHud).toBeVisible();
    await expect(filterHud).toContainText('Cut-Away H=4');
    const filterBox = (await filterHud.boundingBox())!;
    const statusLeftBox = (await page.locator('.status-left').boundingBox())!;
    expect(filterBox.y + filterBox.height).toBeLessThanOrEqual(statusLeftBox.y + 1);
    await expect(page.locator('.game-toolbar button[data-action="view"]')).toHaveAttribute(
      'data-badge-count',
      '1',
    );

    // Move View Options aside for a clean scene diff & proof shot
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    await waitFrames(page, 2);

    const afterCutAway = await takeShot(page);
    const cutAwayDiff = changedArea(beforeNormal, afterCutAway, sceneBox);
    expect(
      cutAwayDiff,
      `${backend} Cut-Away H=4 visibly slices roof & upper story`,
    ).toBeGreaterThan(500);
    if (CAPTURE_PROOF) {
      const fullCut = await page.screenshot();
      await writeFile(`${PROOF_DIR}/${backend.toLowerCase()}-02-after-cutaway.png`, fullCut);
    }

    // Place a flower bed INSIDE the exposed building interior while Cut-Away is active, then Ctrl+Z undo!
    const cashBeforePlace = await hudCash(page);
    await toolbarAction(page, 'Scenery');
    const sceneryWin = page.getByRole('group', { name: 'Scenery', exact: true });
    await expect(sceneryWin).toBeVisible();
    // Select Flower bed (SceneryItem.FlowerBed = 4, clearance 1) which fits cleanly under the roof
    await sceneryWin.getByRole('button', { name: 'Flowers and planting' }).click();
    await sceneryWin.locator('button[data-scenery-item="4"]').click();
    const interiorPt = await screenPointOfTileCoord(
      page,
      [interiorTile[0] + 0.5, interiorTile[1] + 0.5],
      4,
    );
    await page.mouse.move(interiorPt.x, interiorPt.y);
    await waitFrames(page, 3);
    await page.mouse.click(interiorPt.x, interiorPt.y);
    await expect.poll(() => hudCash(page), { timeout: 10_000 }).toBeLessThan(cashBeforePlace);

    // Undo with Ctrl+Z and confirm cash restores cleanly
    await page.keyboard.press('Control+z');
    await expect.poll(() => hudCash(page), { timeout: 10_000 }).toBe(cashBeforePlace);
    await sceneryWin.getByRole('button', { name: 'Close Scenery' }).click();

    // Toggle Cut-Away off via 'C' shortcut and verify scene restores cleanly
    await page.keyboard.press('c');
    await expect(filterHud).toBeHidden();
    await waitFrames(page, 2);
    const afterCutOff = await takeShot(page);
    expect(
      changedArea(beforeNormal, afterCutOff, sceneBox),
      `${backend} turning Cut-Away off restores original view`,
    ).toBeLessThan(cutAwayDiff * 0.4);

    // --- 2. See-Through & Hide Visibility Toggles (each visibly changes canvas) ---
    await toolbarAction(page, 'View options');
    await expect(viewWin).toBeVisible();

    const toggles = [
      'See-Through Rides',
      'See-Through Scenery & Buildings',
      'See-Through Trees / Vegetation',
      'See-Through Paths & Supports',
      'Hide Guests & Staff',
    ] as const;

    // Measure strictly outside the View Options window and bottom-left filter HUD so every diff
    // proves the rendered park canvas itself changed.
    const viewWinBox = (await viewWin.boundingBox())!;
    const winOnRight = viewWinBox.x + viewWinBox.width / 2 > game.x + game.width / 2;
    const canvasOnlyBox = winOnRight
      ? {
          x: Math.round(game.x + 24),
          y: Math.round(game.y + 80),
          width: Math.max(200, Math.round(viewWinBox.x - game.x - 40)),
          height: Math.round(game.height - 200),
        }
      : {
          x: Math.round(viewWinBox.x + viewWinBox.width + 16),
          y: Math.round(game.y + 80),
          width: Math.max(
            200,
            Math.round(game.x + game.width - (viewWinBox.x + viewWinBox.width + 32)),
          ),
          height: Math.round(game.height - 200),
        };
    await waitFrames(page, 2);
    const baseWithViewOpen = await takeShot(page);

    for (const label of toggles) {
      const box = viewWin.getByRole('checkbox', { name: label });
      await box.check();
      await waitFrames(page, 2);
      const shotOn = await takeShot(page);
      const diff = changedArea(baseWithViewOpen, shotOn, canvasOnlyBox);
      expect(diff, `${backend} toggle "${label}" visibly changes rendered output`).toBeGreaterThan(
        10,
      );
      await box.uncheck();
      await waitFrames(page, 2);
    }

    // Proof shot: See-Through Rides + See-Through Trees active with View Options panel & HUD badge visible!
    await viewWin.getByRole('checkbox', { name: 'See-Through Rides' }).check();
    await viewWin.getByRole('checkbox', { name: 'See-Through Trees / Vegetation' }).check();
    await expect(filterHud).toBeVisible();
    await expect(filterHud).toContainText('See-Through Rides');
    await expect(page.locator('.game-toolbar button[data-action="view"]')).toHaveAttribute(
      'data-badge-count',
      '2',
    );
    await waitFrames(page, 2);
    if (CAPTURE_PROOF) {
      const fullSeeThrough = await page.screenshot();
      await writeFile(
        `${PROOF_DIR}/${backend.toLowerCase()}-03-seethrough-panel.png`,
        fullSeeThrough,
      );
    }

    // Test Underground / Inside View quick preset + Reset All View Toggles
    await viewWin.getByRole('button', { name: 'Underground / Inside View' }).click();
    await expect(viewWin.getByRole('button', { name: 'Cut-Away View (C)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(viewWin.getByRole('checkbox', { name: 'Underground view (U)' })).toBeChecked();

    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await expect(viewWin.getByRole('button', { name: 'Cut-Away View (C)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(viewWin.getByRole('checkbox', { name: 'See-Through Rides' })).not.toBeChecked();
    await expect(
      viewWin.getByRole('checkbox', { name: 'See-Through Trees / Vegetation' }),
    ).not.toBeChecked();
    await expect(viewWin.getByRole('checkbox', { name: 'Underground view (U)' })).not.toBeChecked();
    await expect(filterHud).toBeHidden();

    // --- 3. Giant Park Screenshot (View Menu button + Ctrl+Shift+S + testable helper) ---
    const menuDownloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await viewWin.getByRole('button', { name: /Giant Park Screenshot/i }).click();
    const menuDownload = await menuDownloadPromise;
    expect(menuDownload.suggestedFilename()).toMatch(/^opencoaster-.*-giant\.png$/);
    const menuPngPath = await menuDownload.path();
    expect(menuPngPath).toBeTruthy();
    const menuPngBytes = await readFile(menuPngPath!);
    // Valid PNG signature: 89 50 4E 47 0D 0A 1A 0A
    expect(menuPngBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
      true,
    );
    expect(menuPngBytes.byteLength).toBeGreaterThan(50_000);
    const menuMeta = await sharp(menuPngBytes).metadata();
    expect(menuMeta.width ?? 0).toBeGreaterThanOrEqual(2000);
    expect(menuMeta.height ?? 0).toBeGreaterThanOrEqual(1000);
    const menuStats = await sharp(menuPngBytes).stats();
    expect(
      menuStats.channels[0]!.stdev + menuStats.channels[1]!.stdev + menuStats.channels[2]!.stdev,
    ).toBeGreaterThan(30);
    if (CAPTURE_PROOF) {
      const preview = await sharp(menuPngBytes).resize({ width: 1600 }).png().toBuffer();
      await writeFile(
        `${PROOF_DIR}/${backend.toLowerCase()}-04-giant-screenshot-${menuMeta.width}x${menuMeta.height}.png`,
        preview,
      );
    }

    // Trigger via real Ctrl+Shift+S shortcut too
    await viewWin.getByRole('button', { name: 'Close View options' }).click();
    const keyDownloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await page.keyboard.press('Control+Shift+S');
    const keyDownload = await keyDownloadPromise;
    expect(keyDownload.suggestedFilename()).toMatch(/^opencoaster-.*-giant\.png$/);

    // Verify testable helper returns full-park dimensions, tile count & non-blank PNG dataUrl
    const giantMeta = await page.evaluate(async () => {
      const fn = (
        window as unknown as {
          __captureGiantScreenshot?: (opts?: {
            download?: boolean;
            desiredZoom?: number;
            includeDataUrl?: boolean;
          }) => Promise<{
            width: number;
            height: number;
            byteLength: number;
            filename: string;
            tileCount: number;
            zoom: number;
            backend: string;
            dataUrl?: string;
          } | null>;
        }
      ).__captureGiantScreenshot;
      return fn ? fn({ download: false, desiredZoom: 0.5, includeDataUrl: true }) : null;
    });
    expect(giantMeta).not.toBeNull();
    expect(giantMeta!.backend).toBe(backend);
    expect(giantMeta!.width).toBeGreaterThanOrEqual(1000);
    expect(giantMeta!.height).toBeGreaterThanOrEqual(600);
    expect(giantMeta!.tileCount).toBeGreaterThanOrEqual(4);
    expect(giantMeta!.byteLength).toBeGreaterThan(30_000);
    expect(giantMeta!.dataUrl?.startsWith('data:image/png;base64,')).toBe(true);

    // --- 4. 4-Window 960x720 HUD/Window Harmony + Save v59 Round-Trip ---
    await page.setViewportSize({ width: 960, height: 720 });
    await toolbarAction(page, 'View options');
    await viewWin.getByRole('checkbox', { name: 'See-Through Rides' }).check();
    await toolbarAction(page, 'Park');
    await toolbarAction(page, 'Rides');
    await toolbarAction(page, 'Zoo tools');
    const toolbarBounds = (await page.locator('.game-toolbar').boundingBox())!;
    for (const title of ['View options', 'Park', 'Rides and attractions', 'Zoo tools']) {
      const group = page.getByRole('group', { name: title, exact: true });
      await expect(group).toBeVisible();
      const box = (await group.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(toolbarBounds.y + toolbarBounds.height - 1);
    }

    // Save v59 untouched & clean save/load round-trip
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
    const exported = await savedWorld(page);
    expect(exported.map.width).toBe(64);
    expect(exported.map.height).toBe(64);
    await importWorld(page, serialize(exported));

    expect(consoleErrors, `${backend} had 0 console errors`).toEqual([]);
    expect(pageErrors, `${backend} had 0 page errors`).toEqual([]);
  });
}
