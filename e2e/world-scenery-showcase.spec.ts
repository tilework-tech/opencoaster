import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { serialize } from '../src/save/save';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placePath } from '../src/sim/map/paths';
import { placeScenery, SCENERY_CATALOG } from '../src/sim/map/scenery';
import { LandMaterial, PathStyle, terrainAppearance } from '../src/sim/map/styles';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, toolbarAction } from './support/park';
import { expect, test } from './support/test';

interface Plaza {
  label: string;
  theme: string;
  x: number;
  y: number;
  ground: LandMaterial;
  path: PathStyle;
  pieces: readonly (readonly [x: number, y: number, suffix: string, raisedBy?: number])[];
}

const plazas: readonly Plaza[] = [
  {
    label: 'Jungle',
    theme: 'fern-observatory',
    x: 15,
    y: 16,
    ground: LandMaterial.RainforestFloor,
    path: PathStyle.Forest,
    pieces: [
      [2, 1, 'temple'],
      [2, 5, 'arch'],
      [0, 3, 'large'],
      [0, 1, 'palms'],
      [1, 4, 'head'],
      [5, 2, 'idol'],
      [4, 4, 'jaguar'],
      [4, 6, 'torch'],
      [3, 6, 'fountain'],
      [0, 6, 'small'],
      [6, 4, 'wall'],
      [6, 4, 'roof', 3],
    ],
  },
  {
    label: 'Classical',
    theme: 'sundial-court',
    x: 31,
    y: 16,
    ground: LandMaterial.Sand,
    path: PathStyle.CrazyPaving,
    pieces: [
      [2, 1, 'portico'],
      [0, 0, 'large'],
      [0, 3, 'steps'],
      [2, 5, 'arch'],
      [4, 3, 'column'],
      [4, 5, 'statue'],
      [1, 5, 'fountain'],
      [1, 4, 'urn'],
      [3, 4, 'small'],
      [5, 6, 'wayfinder'],
      [5, 4, 'wall'],
      [5, 4, 'roof', 3],
    ],
  },
  {
    label: 'Botanical',
    theme: 'glasshouse-row',
    x: 46,
    y: 16,
    ground: LandMaterial.Meadow,
    path: PathStyle.Brick,
    pieces: [
      [2, 1, 'large'],
      [0, 3, 'gazebo'],
      [4, 2, 'pergola'],
      [2, 5, 'arch'],
      [3, 3, 'pyramid'],
      [4, 4, 'fountain'],
      [4, 6, 'lamp'],
      [0, 5, 'small'],
      [1, 5, 'hedge'],
      [6, 3, 'wall'],
      [6, 3, 'roof', 4],
    ],
  },
  {
    label: 'Aviation',
    theme: 'starling-aerodrome',
    x: 15,
    y: 32,
    ground: LandMaterial.Rock,
    path: PathStyle.Road,
    pieces: [
      [2, 1, 'biplane'],
      [5, 1, 'tower'],
      [0, 0, 'airship'],
      [3, 4, 'large'],
      [1, 3, 'deck'],
      [2, 5, 'propeller'],
      [0, 5, 'small'],
      [5, 5, 'tailfin'],
      [3, 6, 'beacon'],
      [1, 5, 'wall'],
      [6, 3, 'hangar-wall'],
      [6, 3, 'roof', 4],
    ],
  },
  {
    label: 'Winter',
    theme: 'winter-weir',
    x: 31,
    y: 32,
    ground: LandMaterial.TundraSnow,
    path: PathStyle.Ash,
    pieces: [
      [2, 1, 'palace'],
      [0, 2, 'cabin'],
      [2, 5, 'arch'],
      [5, 2, 'fir'],
      [4, 4, 'snowman'],
      [3, 3, 'fountain'],
      [1, 5, 'sleigh'],
      [0, 4, 'large'],
      [5, 6, 'lantern'],
      [3, 6, 'small'],
      [6, 4, 'wall'],
      [6, 4, 'roof', 4],
    ],
  },
  {
    label: 'Wonderland',
    theme: 'orchard-fair',
    x: 46,
    y: 32,
    ground: LandMaterial.Checker,
    path: PathStyle.Plum,
    pieces: [
      [2, 1, 'clock'],
      [4, 2, 'large'],
      [2, 5, 'arch'],
      [0, 2, 'king'],
      [1, 3, 'mushroom'],
      [4, 4, 'teacup'],
      [5, 5, 'small'],
      [1, 5, 'hedge'],
      [4, 5, 'trellis'],
      [0, 5, 'plinth'],
      [6, 3, 'wall'],
      [6, 3, 'roof', 3],
    ],
  },
  {
    label: 'Ocean',
    theme: 'tideglass-reef',
    x: 31,
    y: 48,
    ground: LandMaterial.Sand,
    path: PathStyle.Boardwalk,
    pieces: [
      [3, 1, 'lighthouse'],
      [0, 2, 'large'],
      [2, 4, 'arch'],
      [0, 4, 'tail'],
      [4, 3, 'clam'],
      [4, 5, 'anchor'],
      [5, 2, 'kelp'],
      [1, 5, 'small'],
      [2, 6, 'gate'],
      [5, 6, 'lantern'],
      [6, 4, 'wall'],
      [6, 4, 'roof', 3],
    ],
  },
];

function showcasePark() {
  const world = flatWorld(72, 912);
  const { map } = world;
  for (const { x, y, label, ground, path, theme, pieces } of plazas) {
    const catalog = SCENERY_CATALOG.filter((item) => item.theme === theme);
    expect(pieces.map(([, , suffix]) => `${theme}-${suffix}`).sort()).toEqual(
      catalog.map(({ sprite }) => sprite).sort(),
    );
    for (let dx = 0; dx < 8; dx++) {
      for (let dy = 0; dy < 8; dy++)
        map.terrain[map.index(x + dx, y + dy)] = terrainAppearance(ground, 0);
      expect(placePath(map, { x: x + dx, y: y + 7, style: path })).toBe(true);
      if (dx < 7) expect(placePath(map, { x: x + 7, y: y + dx, style: path })).toBe(true);
    }
    if (label === 'Ocean') {
      for (let dx = -2; dx < 10; dx++) {
        for (let dy = -3; dy < 0; dy++) {
          const tile = map.index(x + dx, y + dy);
          map.heights[tile] = 3;
          map.waterLevel[tile] = 4;
          map.terrain[tile] = terrainAppearance(ground, 0);
        }
      }
    }
    if (label === 'Jungle') map.slope[map.index(x + 2, y + 1)] = 3;
    for (const [dx, dy, suffix, raisedBy] of pieces) {
      const { id, name } = catalog.find(({ sprite }) => sprite === `${theme}-${suffix}`)!;
      const z =
        raisedBy === undefined ? undefined : map.heights[map.index(x + dx, y + dy)] + raisedBy;
      expect(placeScenery(map, x + dx, y + dy, id, 0, z), name).toBe(true);
    }
  }
  return world;
}

test.use({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2 });

for (const renderer of ['WebGL2', 'Canvas2D'] as const) {
  test(`@art-review displays seven world scenery plazas and picker tabs in ${renderer}`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript((activeRenderer) => {
      localStorage.setItem('opencoaster-option-gridlines', 'false');
      localStorage.setItem('opencoaster-option-reduce-resolution-when-slow', 'false');
      if (activeRenderer === 'Canvas2D') {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
          return getContext.call(this, type as '2d', ...(args as []));
        } as typeof HTMLCanvasElement.prototype.getContext;
      }
    }, renderer);

    const world = showcasePark();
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

    const capture = async (
      name: string,
      clip?: { x: number; y: number; width: number; height: number },
    ) => {
      const file = `${renderer.toLowerCase()}-${name}.png`;
      const path = process.env.PROOF_DIR
        ? `${process.env.PROOF_DIR}/${file}`
        : testInfo.outputPath(file);
      await mkdir(dirname(path), { recursive: true });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      await page.screenshot({ path, clip });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    };

    for (const { x, y, label } of plazas) {
      await centerCameraOn(page, world, { x: x + 3, y: y + 3 }, 2);
      await capture(`${label.toLowerCase()}-plaza`);
    }

    await page.reload({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click({ timeout: 30_000 });
    await expect(page.locator('.hud')).toContainText(renderer);
    await page.getByRole('button', { name: 'Scenery', exact: true }).click({ timeout: 30_000 });
    const themes = page.getByRole('group', { name: 'Scenery theme' });
    const items = page.getByRole('group', { name: 'Scenery item' });
    const picker = page.getByRole('group', { name: 'Scenery', exact: true });
    for (const { label, pieces } of plazas) {
      const tab = themes.getByRole('button', { name: label, exact: true });
      await expect(tab).toBeInViewport({ ratio: 1 });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-pressed', 'true');
      await expect(items.getByRole('button')).toHaveCount(pieces.length);
      await expect
        .poll(() =>
          items.locator('canvas').evaluateAll(
            (canvases) =>
              canvases.filter((canvas) => {
                if (!(canvas instanceof HTMLCanvasElement)) return false;
                const ctx = canvas.getContext('2d')!;
                return ctx
                  .getImageData(0, 0, canvas.width, canvas.height)
                  .data.some((value, index) => index % 4 === 3 && value > 0);
              }).length,
          ),
        )
        .toBe(pieces.length);
      const bounds = await picker.boundingBox();
      expect(bounds).not.toBeNull();
      await capture(`${label.toLowerCase()}-picker`, bounds!);
    }
  });
}
