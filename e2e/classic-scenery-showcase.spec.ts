import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test } from './support/test';
import type { Page } from './support/test';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, toolbarAction } from './support/park';
import { serialize } from '../src/save/save';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placePath } from '../src/sim/map/paths';
import { placeScenery, SCENERY_CATALOG } from '../src/sim/map/scenery';
import { LandMaterial, PathStyle, terrainAppearance } from '../src/sim/map/styles';

interface Plaza {
  label: string;
  theme: string;
  slug: string;
  landmark: string;
  x: number;
  y: number;
  ground: LandMaterial;
  path: PathStyle;
  pieces: readonly (readonly [x: number, y: number, suffix: string, raisedBy?: number])[];
}

const plazas: readonly Plaza[] = [
  {
    label: 'Pirate',
    theme: 'saltwind-harbor',
    slug: 'pirate',
    landmark: 'Wreck of the Saltwind',
    x: 23,
    y: 35,
    ground: LandMaterial.Sand,
    path: PathStyle.Boardwalk,
    pieces: [
      [4, 1, 'wreck'],
      [2, 0, 'lighthouse'],
      [1, 4, 'skull-arch'],
      [3, 5, 'large'],
      [4, 3, 'cannon'],
      [3, 4, 'chests'],
      [1, 5, 'anchor'],
      [6, 3, 'bollard'],
      [5, 5, 'barrels'],
      [2, 6, 'flag'],
      [5, 6, 'lantern'],
      [6, 6, 'small'],
      [6, 4, 'wall'],
      [6, 4, 'roof', 2],
      [6, 5, 'wall'],
      [6, 5, 'roof', 2],
    ],
  },
  {
    label: 'Medieval',
    theme: 'juniper-ridge',
    slug: 'medieval',
    landmark: 'Crownwatch Keep',
    x: 40,
    y: 39,
    ground: LandMaterial.Grass,
    path: PathStyle.CrazyPaving,
    pieces: [
      [3, 1, 'keep'],
      [0, 0, 'large'],
      [1, 4, 'drawbridge'],
      [5, 3, 'tudor'],
      [3, 4, 'pavilion'],
      [2, 2, 'banner'],
      [2, 5, 'knight'],
      [4, 5, 'fountain'],
      [5, 5, 'stocks'],
      [3, 6, 'brazier'],
      [0, 4, 'small'],
      [0, 5, 'wall'],
      [6, 5, 'battlement'],
      [6, 5, 'roof', 3],
      [6, 6, 'battlement'],
      [6, 6, 'roof', 3],
    ],
  },
  {
    label: 'Prehistoric',
    theme: 'amber-quarry',
    slug: 'prehistoric',
    landmark: 'Quarry Tyrant Skeleton',
    x: 39,
    y: 20,
    ground: LandMaterial.RoseSand,
    path: PathStyle.Ash,
    pieces: [
      [1, 1, 'rex'],
      [3, 3, 'sauropod'],
      [4, 0, 'volcano'],
      [0, 4, 'rib-arch'],
      [1, 6, 'large'],
      [6, 3, 'nest'],
      [6, 2, 'cycads'],
      [2, 4, 'basalt'],
      [3, 6, 'monolith'],
      [0, 6, 'small'],
      [6, 4, 'hut-wall'],
      [6, 4, 'thatch', 2],
      [6, 5, 'hut-wall'],
      [6, 5, 'thatch', 2],
      [5, 6, 'wall'],
      [5, 6, 'roof', 2],
    ],
  },
  {
    label: 'Wild West',
    theme: 'cinderworks',
    slug: 'wild-west',
    landmark: 'Copper Spur Saloon',
    x: 20,
    y: 17,
    ground: LandMaterial.DesertSand,
    path: PathStyle.Dirt,
    pieces: [
      [3, 1, 'saloon'],
      [0, 1, 'mine'],
      [0, 5, 'mesa'],
      [1, 4, 'wagon'],
      [4, 4, 'water-tower'],
      [5, 5, 'hitch'],
      [0, 3, 'saguaro'],
      [3, 4, 'sign'],
      [3, 5, 'trough'],
      [3, 6, 'small'],
      [5, 5, 'porch', 2],
      [6, 5, 'porch'],
      [6, 5, 'roof', 2],
      [6, 6, 'porch'],
      [6, 6, 'roof', 2],
      [5, 5, 'wall', 4],
      [0, 1, 'wall', 5],
    ],
  },
  {
    label: 'Pagoda',
    theme: 'moss-lanterns',
    slug: 'pagoda',
    landmark: 'Crimson Eaves Pagoda',
    x: 19,
    y: 53,
    ground: LandMaterial.Meadow,
    path: PathStyle.Terracotta,
    pieces: [
      [3, 1, 'pagoda'],
      [0, 1, 'large'],
      [1, 4, 'torii'],
      [4, 4, 'garden'],
      [2, 6, 'bridge'],
      [2, 2, 'bamboo'],
      [3, 4, 'lion'],
      [0, 5, 'lion'],
      [1, 5, 'koi'],
      [4, 6, 'gong'],
      [5, 6, 'small'],
      [6, 4, 'wall'],
      [6, 4, 'roof', 2],
      [6, 5, 'wall'],
      [6, 5, 'roof', 2],
    ],
  },
];

function plazaPark() {
  const world = flatWorld(80);
  const { map } = world;
  map.terrain.fill(terrainAppearance(LandMaterial.Meadow, 0));
  for (const { x, y, ground, path, theme, pieces } of plazas) {
    for (let dx = 0; dx < 8; dx++) {
      for (let dy = 0; dy < 8; dy++)
        map.terrain[map.index(x + dx, y + dy)] = terrainAppearance(ground, 0);
      expect(placePath(map, { x: x + dx, y: y + 7, style: path })).toBe(true);
      if (dx < 7) expect(placePath(map, { x: x + 7, y: y + dx, style: path })).toBe(true);
    }
    for (const [dx, dy, suffix, raisedBy] of pieces) {
      const item = SCENERY_CATALOG.find(({ sprite }) => sprite === `${theme}-${suffix}`)!;
      const level = map.heights[map.index(x + dx, y + dy)];
      const z = raisedBy === undefined ? undefined : level + raisedBy;
      expect(placeScenery(map, x + dx, y + dy, item.id, 0, z), item.name).toBe(true);
    }
    if (theme === 'saltwind-harbor') {
      for (let dx = 0; dx < 8; dx++)
        for (let dy = -3; dy < 0; dy++) {
          const tile = map.index(x + dx, y + dy);
          map.heights[tile] = 3;
          map.waterLevel[tile] = 4;
          map.terrain[tile] = terrainAppearance(ground, 0);
        }
    }
  }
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
  test(`@art-review browses and displays the five classic scenery plazas in ${renderer}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('opencoaster-option-gridlines', 'false');
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
    });
    if (renderer === 'Canvas2D') await useCanvas2D(page);
    const world = plazaPark();
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer);
    await importWorld(page, serialize(world));
    await toolbarAction(page, 'Pause');
    await expect
      .poll(() => page.evaluate(() => window.__map.sceneryCount))
      .toBe(plazas.reduce((total, plaza) => total + plaza.pieces.length, 0));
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

    for (const plaza of plazas) {
      await centerCameraOn(page, world, { x: plaza.x + 2, y: plaza.y + 2 }, 2);
      await capture(`${plaza.slug}-at-2x`);
    }
    // Exercise the unlocked catalog in a newly started Sandbox, before any save import.
    await page.reload();
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer);
    await toolbarAction(page, 'Scenery');
    const themes = page.getByRole('group', { name: 'Scenery theme' });
    await expect(themes.getByRole('button')).toHaveCount(16);
    const items = page.getByRole('group', { name: 'Scenery item' });
    for (const plaza of plazas) {
      const tab = themes.getByRole('button', { name: plaza.label, exact: true });
      await expect(tab).toBeInViewport({ ratio: 1 });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-pressed', 'true');
      await expect(items.getByRole('button')).toHaveCount(
        SCENERY_CATALOG.filter(({ theme }) => theme === plaza.theme).length,
      );
      const landmark = items.getByRole('button', { name: new RegExp(`^${plaza.landmark},`) });
      await landmark.click();
      await expect(landmark).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(() =>
          landmark.locator('canvas').evaluate((canvas) => {
            const ctx = canvas.getContext('2d')!;
            return ctx
              .getImageData(0, 0, canvas.width, canvas.height)
              .data.some((value, index) => index % 4 === 3 && value > 0);
          }),
        )
        .toBe(true);
    }
    await capture('picker-tabs');
  });
}
