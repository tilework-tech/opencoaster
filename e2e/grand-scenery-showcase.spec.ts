import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import type { Page } from './support/test';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, toolbarAction } from './support/park';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { serialize } from '../src/save/save';
import { Simulation } from '../src/sim/core/simulation';
import { placePath } from '../src/sim/map/paths';
import { placeScenery, SCENERY_GROUPS, SceneryItem } from '../src/sim/map/scenery';
import { GRAND_SCENERY } from '../src/sim/map/scenery/themes/grand';
import { LandMaterial, PathStyle, terrainAppearance } from '../src/sim/map/styles';
import { OWNED } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';

interface LandmarkPlacement {
  id: number;
  x: number;
  y: number;
  rot: number;
}

const LANDMARKS: readonly LandmarkPlacement[] = [
  // Plaza A — Civic & Nature Grandeur (around x=22..32, y=22..30)
  { id: 2600, x: 22, y: 22, rot: 0 }, // Ancient Giant Sequoia (2×2)
  { id: 2601, x: 26, y: 22, rot: 0 }, // Grand Marble Tiered Fountain (3×3)
  { id: 2604, x: 31, y: 22, rot: 0 }, // Grand Civic Clock Tower (2×2)
  { id: 2608, x: 26, y: 27, rot: 0 }, // Grand Bandstand Gazebo (2×2)

  // Plaza B — Royal Arches & Botanicals (around x=22..34, y=32..39)
  { id: 2602, x: 22, y: 32, rot: 0 }, // Royal Castle Gatehouse (3×1)
  { id: 2603, x: 27, y: 32, rot: 0 }, // Triumphal Park Arch (3×1)
  { id: 2605, x: 32, y: 32, rot: 0 }, // Crystal Botanical Conservatory (3×2)
  { id: 2609, x: 22, y: 36, rot: 0 }, // Royal Parterre Garden (3×3)

  // Plaza C — Ancient Wonders & Highlands (around x=27..38, y=36..41)
  { id: 2606, x: 27, y: 36, rot: 0 }, // Volcanic Waterfall Peak (3×3)
  { id: 2607, x: 32, y: 36, rot: 0 }, // Colossal Five-Tier Pagoda (2×2)
  { id: 2610, x: 35, y: 36, rot: 0 }, // Colossal Fossil Ribcage Arch (3×2)
];

function buildGrandShowcasePark() {
  const sim = new Simulation({ seed: 77, width: 64, height: 64 });
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const { world } = sim;
  const { map } = world;
  map.fillFlat(4);
  map.waterLevel.fill(0);
  map.ownership.fill(OWNED);
  map.terrain.fill(terrainAppearance(LandMaterial.Meadow, 0));
  world.economy.cash = 10_000_000;
  world.research.unlocked.add(RideType.IronVortex);

  // Cobblestone boulevard & cross-paths connecting the three Grand Plazas
  for (let x = 20; x <= 39; x++) {
    placePath(map, { x, y: 26, style: PathStyle.Cobble });
    placePath(map, { x, y: 31, style: PathStyle.Cobble });
    placePath(map, { x, y: 35, style: PathStyle.Cobble });
  }
  for (let y = 21; y <= 40; y++) {
    placePath(map, { x: 25, y, style: PathStyle.Cobble });
    placePath(map, { x: 30, y, style: PathStyle.Cobble });
  }

  // Place all 11 Grand Monumental Landmarks
  for (const lm of LANDMARKS) {
    expect(placeScenery(map, lm.x, lm.y, lm.id as SceneryItem, lm.rot), `place ${lm.id}`).toBe(
      true,
    );
  }

  // Place regular 1×1 trees right beside the monuments so the colossal scale contrast is unmistakable!
  const scaleTrees: readonly (readonly [number, number, SceneryItem])[] = [
    [21, 22, SceneryItem.OakTree],
    [21, 23, SceneryItem.Conifer],
    [24, 22, SceneryItem.BlossomTree],
    [24, 23, SceneryItem.OakTree],
    [29, 22, SceneryItem.Conifer],
    [33, 22, SceneryItem.OakTree],
    [33, 23, SceneryItem.BlossomTree],
    [29, 27, SceneryItem.OakTree],
    [24, 27, SceneryItem.Conifer],
    [21, 32, SceneryItem.OakTree],
    [26, 32, SceneryItem.Conifer],
    [31, 32, SceneryItem.BlossomTree],
    [21, 36, SceneryItem.OakTree],
    [26, 36, SceneryItem.Conifer],
    [34, 36, SceneryItem.BlossomTree],
    [38, 36, SceneryItem.OakTree],
  ];
  for (const [tx, ty, item] of scaleTrees) {
    placeScenery(map, tx, ty, item, 0);
  }

  // Add a scenic looping coaster nearby for 3D Coaster Cam POV verification of the monuments
  const anvil = BUILTIN_DESIGNS.find((d) => d.name === 'Anvil Braid')!;
  run({ type: 'createRide', rideType: anvil.rideType, x: 10, y: 8, dir: 0 });
  const rideId = world.rides.slotToId[0]!;
  const plan = planDesign(anvil, rideId, { x: 10, y: 8, level: 4, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId, state: 'testing' });

  // Spawn lively guests strolling the cobblestone plazas beside the monuments
  for (let i = 0; i < 40; i++) {
    const gx = 21 + (i % 16);
    const gy = i % 3 === 0 ? 26 : i % 3 === 1 ? 31 : 35;
    world.guests.spawn(gx * 256 + 128, gy * 256 + 128, 4 * 64);
  }
  for (let t = 0; t < 20; t++) sim.step();

  return world;
}

async function useCanvas2D(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
      return getContext.call(this, type as '2d', ...(args as []));
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

for (const renderer of ['WebGL2', 'Canvas2D'] as const) {
  test(`@art-review renders all 11 Grand monumental landmarks cleanly in ${renderer}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('opencoaster-option-gridlines', 'false');
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
    });
    if (renderer === 'Canvas2D') await useCanvas2D(page);

    const world = buildGrandShowcasePark();
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer);
    await importWorld(page, serialize(world));
    await page.waitForTimeout(250);
    await toolbarAction(page, 'Pause');

    await expect
      .poll(() => page.evaluate(() => window.__map.sceneryCount))
      .toBeGreaterThanOrEqual(25);
    await page.evaluate(async () => {
      const { spritePages } = await import('/src/render/sprite-pages.ts');
      const start = performance.now();
      while (!spritePages.isLoaded('world')) {
        if (performance.now() - start > 25_000) throw new Error('World sprite atlas did not load');
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    });

    const capture = async (name: string): Promise<void> => {
      const file = `${renderer.toLowerCase()}-${name}.png`;
      const path = process.env.PROOF_DIR
        ? `${process.env.PROOF_DIR}/${file}`
        : testInfo.outputPath(file);
      await mkdir(dirname(path), { recursive: true });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await page.screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    };

    // 1. Full showcase park overview showing all 11 monuments next to 1×1 trees & guests
    await centerCameraOn(page, world, { x: 29, y: 31 }, 1.15);
    await capture('showcase-overview');

    // 2. High-zoom (>= 2.2x) close-ups covering every single one of the 11 monuments!
    await centerCameraOn(page, world, { x: 24, y: 23 }, 2.35);
    await capture('closeup-sequoia-fountain');

    await centerCameraOn(page, world, { x: 29, y: 24 }, 2.35);
    await capture('closeup-clock-bandstand');

    await centerCameraOn(page, world, { x: 26, y: 32 }, 2.35);
    await capture('closeup-gatehouse-arch');

    await centerCameraOn(page, world, { x: 33, y: 33 }, 2.35);
    await capture('closeup-conservatory');

    await centerCameraOn(page, world, { x: 25, y: 37 }, 2.35);
    await capture('closeup-parterre-waterfall');

    await centerCameraOn(page, world, { x: 34, y: 37 }, 2.35);
    await capture('closeup-pagoda-fossil');

    // 3. Verify 3D Coaster Cam POV in WebGL2 sees the loaded 3D models cleanly
    if (renderer === 'WebGL2') {
      await toolbarAction(page, 'Rides');
      const ridesWin = page.locator('[data-panel="ride-list"]');
      await expect(ridesWin).toBeVisible();
      await ridesWin
        .getByRole('button', { name: /Iron Vortex/i })
        .first()
        .click();
      const rideWin = page.locator('[data-panel="ride-0"]');
      await expect(rideWin).toBeVisible();
      await rideWin.getByRole('button', { name: 'Ride POV' }).click();
      await expect(page.locator('.coaster-pov-overlay')).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => window.__coasterPov?.getState().active ?? false))
        .toBe(true);
      await page.evaluate(() => window.__coasterPov!.awaitModels());
      await page.waitForTimeout(300);
      await capture('coaster-pov-3d');
      await page.getByRole('button', { name: 'Exit POV' }).click();
      await expect(page.locator('.coaster-pov-overlay')).toBeHidden();
    }

    // 4. Verify Day-1 availability in General Scenery categories on a fresh Sandbox!
    await page.reload();
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer);
    await toolbarAction(page, 'Scenery');

    const groupBar = page.getByRole('group', { name: 'Scenery category' });
    const items = page.getByRole('group', { name: 'Scenery item' });
    const categoriesToCheck = [
      'Trees',
      'Fountains and statues',
      'Themed decorations',
      'Flowers and planting',
      'Rocks and nature',
    ];
    for (const label of categoriesToCheck) {
      await groupBar.getByRole('button', { name: label, exact: true }).click();
      const group = SCENERY_GROUPS.find((g) => g.label === label)!;
      const grandInGroup = GRAND_SCENERY.filter((g) => g.category === group.category);
      for (const piece of grandInGroup) {
        const card = items.getByRole('button', { name: new RegExp(`^${piece.name},`) });
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeVisible();
        await expect
          .poll(
            () =>
              card.locator('canvas').evaluate((canvas) => {
                const ctx = canvas.getContext('2d')!;
                return ctx
                  .getImageData(0, 0, canvas.width, canvas.height)
                  .data.some((v, idx) => idx % 4 === 3 && v > 0);
              }),
            { timeout: 15_000 },
          )
          .toBe(true);
      }
      if (label === 'Fountains and statues') await capture('picker-day1-features');
    }
  });
}
