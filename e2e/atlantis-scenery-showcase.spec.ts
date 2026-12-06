import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { serialize } from '../src/save/save';
import { flatWorld } from '../src/sim/integration/fixtures';
import { placePath } from '../src/sim/map/paths';
import { placeScenery, SCENERY_BY_ID, SCENERY_CATALOG } from '../src/sim/map/scenery';
import { LandMaterial, PathStyle, terrainAppearance } from '../src/sim/map/styles';
import { TICKS_PER_NIGHT_CYCLE } from '../src/render/night-lighting';
import { centerCameraOn } from './footpath-helpers';
import { importWorld, toolbarAction } from './support/park';
import { expect, test } from './support/test';

interface Placement {
  x: number;
  y: number;
  sprite: string;
  rotation?: number;
  raisedBy?: number;
}

const ATLANTIS_PLACEMENTS: readonly Placement[] = [
  // Hero temple, gates, colonnade, wall & dome roof
  { x: 21, y: 20, sprite: 'atlantis-large', rotation: 0 }, // 2501 Sunken Temple of Atlantis (3x3)
  { x: 21, y: 24, sprite: 'atlantis-arch', rotation: 0 }, // 2504 Atlantean Sea Gate (2x1)
  { x: 25, y: 21, sprite: 'atlantis-kraken-arch', rotation: 0 }, // 2507 Kraken Tentacle Arch (3x1)
  { x: 18, y: 22, sprite: 'atlantis-colonnade', rotation: 0 }, // 2506 Sunken Marble Colonnade (2x1)
  { x: 25, y: 23, sprite: 'atlantis-wall', rotation: 0 }, // 2502 Atlantean Sea-Marble Wall
  { x: 25, y: 24, sprite: 'atlantis-wall', rotation: 0 }, // 2502 Atlantean Sea-Marble Wall
  { x: 25, y: 23, sprite: 'atlantis-roof', rotation: 0, raisedBy: 2 }, // 2503 Atlantean Aqua Dome Roof
  { x: 27, y: 23, sprite: 'atlantis-roof', rotation: 0, raisedBy: 0 }, // 2503 standalone close-up
  // Sculptural centerpieces & props
  { x: 20, y: 27, sprite: 'atlantis-fountain', rotation: 0 }, // 2505 Poseidon Trident Fountain (2x2)
  { x: 24, y: 27, sprite: 'atlantis-throne', rotation: 0 }, // 2510 Coral Throne Pavilion (2x2)
  { x: 19, y: 25, sprite: 'atlantis-small', rotation: 0 }, // 2500 Orichalcum Crystal Spire
  { x: 23, y: 25, sprite: 'atlantis-small', rotation: 1 }, // 2500 rotated view
  { x: 20, y: 25, sprite: 'atlantis-lantern', rotation: 0 }, // 2508 Glowing Pearl Lantern
  { x: 23, y: 26, sprite: 'atlantis-lantern', rotation: 1 }, // 2508 Glowing Pearl Lantern
  { x: 26, y: 26, sprite: 'atlantis-lantern', rotation: 0 }, // 2508 Glowing Pearl Lantern
  { x: 19, y: 28, sprite: 'atlantis-obelisk', rotation: 0 }, // 2509 Trident Obelisk
  { x: 26, y: 28, sprite: 'atlantis-obelisk', rotation: 1 }, // 2509 Trident Obelisk
  { x: 22, y: 27, sprite: 'atlantis-ruins', rotation: 0 }, // 2511 Sunken Amphora & Ruins
  { x: 23, y: 29, sprite: 'atlantis-ruins', rotation: 2 }, // 2511 Sunken Amphora & Ruins
];

const OCEAN_COMPANIONS: readonly Placement[] = [
  { x: 30, y: 20, sprite: 'tideglass-reef-lighthouse', rotation: 0 },
  { x: 29, y: 23, sprite: 'tideglass-reef-large', rotation: 0 },
  { x: 28, y: 26, sprite: 'tideglass-reef-arch', rotation: 0 },
  { x: 31, y: 25, sprite: 'tideglass-reef-tail', rotation: 0 },
  { x: 29, y: 28, sprite: 'tideglass-reef-clam', rotation: 0 },
  { x: 28, y: 23, sprite: 'tideglass-reef-kelp', rotation: 0 },
  { x: 28, y: 28, sprite: 'tideglass-reef-small', rotation: 0 },
  { x: 30, y: 27, sprite: 'tideglass-reef-lantern', rotation: 0 },
  { x: 31, y: 28, sprite: 'tideglass-reef-anchor', rotation: 0 },
];

function atlantisShowcasePark(night = false) {
  const world = flatWorld(56, 777);
  const { map } = world;

  // Coastal sand plaza bordered by a turquoise water lagoon
  for (let x = 14; x <= 38; x++) {
    for (let y = 14; y <= 34; y++) {
      const tile = map.index(x, y);
      map.terrain[tile] = terrainAppearance(LandMaterial.Sand, 0);
      if (y <= 18 || x <= 16) {
        map.heights[tile] = 3;
        map.waterLevel[tile] = 4;
      }
    }
  }

  // Boardwalk paths weaving through Atlantis and into Ocean
  for (let x = 18; x <= 32; x++) {
    placePath(map, { x, y: 30, style: PathStyle.Boardwalk });
  }
  for (let y = 25; y <= 29; y++) {
    placePath(map, { x: 18, y, style: PathStyle.Boardwalk });
  }

  const allAtlantisSprites = SCENERY_CATALOG.filter((item) => item.theme === 'atlantis').map(
    ({ sprite }) => sprite,
  );
  const placedAtlantisSprites = new Set(ATLANTIS_PLACEMENTS.map(({ sprite }) => sprite));
  for (const sprite of allAtlantisSprites) {
    expect(placedAtlantisSprites.has(sprite), `missing ${sprite} in proof park`).toBe(true);
  }

  for (const placement of [...ATLANTIS_PLACEMENTS, ...OCEAN_COMPANIONS]) {
    const def = SCENERY_CATALOG.find(({ sprite }) => sprite === placement.sprite);
    expect(def, `missing catalog item for ${placement.sprite}`).toBeDefined();
    const tile = map.index(placement.x, placement.y);
    const z =
      placement.raisedBy === undefined ? undefined : map.heights[tile]! + placement.raisedBy;
    expect(
      placeScenery(map, placement.x, placement.y, def!.id, placement.rotation ?? 0, z),
      `${placement.sprite} at (${placement.x}, ${placement.y})`,
    ).toBe(true);
    expect(SCENERY_BY_ID[def!.id]).toBeDefined();
  }

  if (night) {
    // 23:30 in-game night so Glowing Pearl Lantern glows warmly!
    world.tick = Math.round((15.5 / 24) * TICKS_PER_NIGHT_CYCLE);
  }

  return world;
}

test.use({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2 });

for (const renderer of ['WebGL2', 'Canvas2D'] as const) {
  test(`@art-review renders Atlantis scenery theme alongside Ocean in ${renderer}`, async ({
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

    const dayWorld = atlantisShowcasePark(false);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(renderer);
    await importWorld(page, serialize(dayWorld));
    await toolbarAction(page, 'Pause');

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

    // 1. Close-up (>= 2.2x zoom): Temple, Sea Gate, Kraken Arch, Colonnade, Wall & Dome Roof
    await centerCameraOn(page, dayWorld, { x: 23, y: 22 }, 2.4);
    await capture('atlantis-temple-and-gates');

    // 2. Close-up (>= 2.2x zoom): Poseidon Fountain, Coral Throne, Crystal Spire, Pearl Lantern, Obelisk, Amphora Ruins
    await centerCameraOn(page, dayWorld, { x: 22, y: 27 }, 2.5);
    await capture('atlantis-fountain-throne-props');

    // 3. Atlantis + Ocean (tideglass-reef) side-by-side blend (>= 2.2x zoom)
    await centerCameraOn(page, dayWorld, { x: 26, y: 25 }, 2.25);
    await capture('atlantis-ocean-blend');

    // 4. Night glow proof for Glowing Pearl Lantern (WebGL2)
    if (renderer === 'WebGL2') {
      const nightWorld = atlantisShowcasePark(true);
      await importWorld(page, serialize(nightWorld));
      await centerCameraOn(page, nightWorld, { x: 23, y: 26 }, 2.4);
      await capture('atlantis-night-glow');
    }

    // 5. Scenery Picker proof: Atlantis pill visible & clickable right next to Ocean, all 12 thumbnails crisp!
    await page.reload({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click({ timeout: 30_000 });
    await expect(page.locator('.hud')).toContainText(renderer);
    await page.getByRole('button', { name: 'Scenery', exact: true }).click({ timeout: 30_000 });
    const themes = page.getByRole('group', { name: 'Scenery theme' });
    const items = page.getByRole('group', { name: 'Scenery item' });
    const picker = page.getByRole('group', { name: 'Scenery', exact: true });

    const themeLabels = await themes.getByRole('button').allInnerTexts();
    const oceanIdx = themeLabels.indexOf('Ocean');
    const atlantisIdx = themeLabels.indexOf('Atlantis');
    expect(oceanIdx).toBeGreaterThanOrEqual(0);
    expect(atlantisIdx).toBe(oceanIdx + 1);

    const atlantisTab = themes.getByRole('button', { name: 'Atlantis', exact: true });
    await expect(atlantisTab).toBeVisible();
    await expect(atlantisTab).not.toHaveAttribute('data-locked', '');
    await atlantisTab.click();
    await expect(atlantisTab).toHaveAttribute('aria-pressed', 'true');
    await expect(items.getByRole('button')).toHaveCount(12);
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
      .toBe(12);
    const bounds = await picker.boundingBox();
    expect(bounds).not.toBeNull();
    await capture('atlantis-picker', bounds!);
  });
}
