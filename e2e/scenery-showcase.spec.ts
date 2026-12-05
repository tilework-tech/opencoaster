import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { devices, expect, test } from './support/test';
import type { Page } from './support/test';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, startStarterPark, toolbarAction } from './support/park';
import { serialize } from '../src/save/save';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placePath } from '../src/sim/map/paths';
import { placeScenery, SCENERY_CATALOG } from '../src/sim/map/scenery';
import { LandMaterial, PathStyle, terrainAppearance } from '../src/sim/map/styles';

type Zone = {
  label: string;
  slug: string;
  x: number;
  y: number;
  ground: LandMaterial;
  path: PathStyle;
  pieces: readonly (readonly [number, number, string, number?])[];
};

const zones: readonly Zone[] = [
  {
    label: 'Egyptian',
    slug: 'dune-archive',
    x: 22,
    y: 33,
    ground: LandMaterial.DesertSand,
    path: PathStyle.CrazyPaving,
    pieces: [
      [1, 0, 'pyramid'],
      [3, 3, 'sphinx'],
      [0, 3, 'oasis'],
      [3, 5, 'anubis'],
      [5, 1, 'large'],
      [5, 5, 'scarab'],
      [1, 6, 'obelisk'],
      [6, 6, 'columns'],
      [3, 6, 'brazier'],
      [4, 6, 'wall'],
      [5, 6, 'wall'],
      [6, 4, 'bust'],
    ],
  },
  {
    label: 'Space',
    slug: 'moonseed-station',
    x: 30,
    y: 25,
    ground: LandMaterial.Basalt,
    path: PathStyle.Ocean,
    pieces: [
      [3, 0, 'rocket'],
      [4, 3, 'saucer'],
      [0, 1, 'large'],
      [0, 5, 'radar'],
      [3, 5, 'rover'],
      [1, 6, 'crystal'],
      [5, 6, 'arch'],
      [6, 4, 'small'],
      [1, 4, 'monolith'],
      [4, 6, 'crate'],
      [2, 6, 'crater'],
      [6, 2, 'airlock'],
    ],
  },
  {
    label: 'Spooky',
    slug: 'copper-garden',
    x: 38,
    y: 17,
    ground: LandMaterial.WetlandMud,
    path: PathStyle.Plum,
    pieces: [
      [2, 1, 'crypt'],
      [0, 4, 'dead-tree'],
      [3, 4, 'pumpkin'],
      [1, 5, 'graves'],
      [0, 2, 'web-arch'],
      [4, 5, 'cauldron'],
      [6, 4, 'small'],
      [6, 3, 'small'],
      [3, 6, 'fence'],
      [4, 6, 'gate'],
      [5, 6, 'fence'],
      [6, 6, 'gargoyle'],
      [5, 1, 'cage'],
      [6, 1, 'skulls'],
      [0, 0, 'large'],
    ],
  },
];

function showcasePark() {
  const world = flatWorld(64);
  const { map } = world;
  map.terrain.fill(terrainAppearance(LandMaterial.Meadow, 0));
  for (const { x, y, ground, path, slug, pieces } of zones) {
    const appearance = terrainAppearance(ground, 0);
    for (let dx = 0; dx < 8; dx++)
      for (let dy = 0; dy < 8; dy++) map.terrain[map.index(x + dx, y + dy)] = appearance;
    for (let offset = 0; offset < 8; offset++) {
      expect(placePath(map, { x: x + offset, y: y + 7, style: path })).toBe(true);
      if (offset !== 7) expect(placePath(map, { x: x + 7, y: y + offset, style: path })).toBe(true);
    }
    for (const [dx, dy, piece, rotation = 0] of pieces) {
      const item = SCENERY_CATALOG.find(({ sprite }) => sprite === `${slug}-${piece}`)!;
      expect(placeScenery(map, x + dx, y + dy, item.id, rotation), item.name).toBe(true);
    }
    // Extend each themed path one tile to join the next courtyard at its far corner.
    if (slug !== zones.at(-1)!.slug)
      expect(placePath(map, { x: x + 8, y, style: path })).toBe(true);
  }
  return world;
}

async function forceCanvas2D(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return original.call(this, type as '2d', ...(args as []));
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

const pickerThemes = (page: Page) => page.getByRole('group', { name: 'Scenery theme' });

async function openSandbox(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await expect(page.locator('.hud')).toContainText('tick', { timeout: 20_000 });
}

test('Starter Park exposes all theme names and explains a locked theme', async ({ page }) => {
  await startStarterPark(page);
  await toolbarAction(page, 'Scenery');
  const themes = pickerThemes(page);
  await expect(themes.getByRole('button')).toHaveCount(16);
  const aviation = themes.getByRole('button', { name: 'Aviation', exact: true });
  await expect(aviation).toHaveAccessibleDescription('Research required');
  await aviation.click();
  await expect(aviation).toHaveAttribute('aria-pressed', 'true');
  const brush = page.getByRole('combobox', { name: 'Scenery brush size' });
  await expect(brush).toBeDisabled();
  await expect(brush).toHaveAttribute('title', /Research Aviation/);
  await themes.getByRole('button', { name: 'Egyptian', exact: true }).click();
  await expect(brush).toBeDisabled();
  await expect(brush).toHaveAttribute('title', /plant that supports the brush/);
  await aviation.click();
  await expect(page.getByRole('status').filter({ hasText: 'Research Aviation' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Scenery item' }).getByRole('button')).toHaveCount(
    0,
  );
  await themes.getByRole('button', { name: 'General', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Scenery category' })).toBeVisible();
});

test.describe('on a phone', () => {
  const { defaultBrowserType: _browser, ...pixel8 } = devices['Pixel 8'];
  void _browser;
  test.use(pixel8);

  test('shows all sixteen theme pills and can pick a flagship landmark by touch', async ({
    page,
  }) => {
    await openSandbox(page);
    await toolbarAction(page, 'Scenery');
    const themes = pickerThemes(page);
    await expect(themes.getByRole('button')).toHaveCount(16);
    const bounds = await themes.boundingBox();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(pixel8.viewport.width);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(pixel8.viewport.height);
    await themes.getByRole('button', { name: 'Spooky', exact: true }).tap();
    const crypt = page.getByRole('button', { name: /^Blackthorn Crypt,/ });
    await crypt.tap();
    await expect(crypt).toHaveAttribute('aria-pressed', 'true');
  });
});

for (const renderer of ['WebGL2', 'Canvas2D']) {
  test(`@art-review the three scenery courtyards in ${renderer}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('opencoaster-option-gridlines', 'false');
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
    });
    if (renderer === 'Canvas2D') await forceCanvas2D(page);
    await openSandbox(page);
    await expect(page.locator('.hud')).toContainText(renderer);
    await toolbarAction(page, 'Scenery');
    const themes = pickerThemes(page);
    await expect(themes.getByRole('button')).toHaveCount(16);
    await expect(themes.locator('[data-locked]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Close Scenery', exact: true }).click();

    const world = showcasePark();
    await importWorld(page, serialize(world));
    await toolbarAction(page, 'Pause');
    await expect
      .poll(() => page.evaluate(() => window.__map.sceneryCount))
      .toBe(zones.reduce((total, zone) => total + zone.pieces.length, 0));
    await page.evaluate(async () => {
      const { spritePages } = await import('/src/render/sprite-pages.ts');
      const start = performance.now();
      while (!spritePages.isLoaded('world')) {
        if (performance.now() - start > 25_000) throw new Error('World sprite atlas did not load');
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    });

    const capture = async (name: string): Promise<void> => {
      const filename = `${renderer.toLowerCase()}-${name}.png`;
      const path = process.env.PROOF_DIR
        ? `${process.env.PROOF_DIR}/${filename}`
        : testInfo.outputPath(filename);
      await mkdir(dirname(path), { recursive: true });
      // Give each renderer two draws to pick up the new viewport and its visible sprites.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await page.screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    };

    await centerCameraOn(page, world, { x: 33, y: 28 }, 1);
    await capture('showcase-at-1x');
    for (const zone of zones) {
      await centerCameraOn(page, world, { x: zone.x + 3, y: zone.y + 2 }, 2);
      await capture(`${zone.label.toLowerCase()}-at-2x`);
    }
    await toolbarAction(page, 'Scenery');
    await themes.getByRole('button', { name: 'Egyptian', exact: true }).click();
    const pyramid = page.getByRole('button', { name: /^Pyramid of the Dawn,/ });
    await pyramid.click();
    await expect(pyramid).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() =>
        pyramid.locator('canvas').evaluate((canvas) => {
          const ctx = canvas.getContext('2d')!;
          return ctx
            .getImageData(0, 0, canvas.width, canvas.height)
            .data.some((value, i) => i % 4 === 3 && value > 0);
        }),
      )
      .toBe(true);
    await expect(themes.getByRole('button', { name: 'General', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(themes.getByRole('button', { name: 'Wonderland', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await centerCameraOn(page, world, { x: 29, y: 35 }, 1);
    await capture('picker');
  });
}
