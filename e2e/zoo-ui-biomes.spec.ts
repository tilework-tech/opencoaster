import { expect, test } from './support/test';
import { savedWorld, startScenario, toolbarAction } from './support/park';
import { changedArea, takeShot, type Shot } from './support/shots';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import type { SimClient } from '../src/worker/sim-client';
import type { HabitatAction } from '../src/sim/zoo/habitat-actions';
import type { World } from '../src/sim/core/world';
import type { SpritePages } from '../src/render/sprite-pages';
import { LandMaterial, TERRAIN_MATERIALS, terrainMaterial } from '../src/sim/map/styles';
import { OWNED } from '../src/sim/map/tile-map';
import { BarrierId } from '../src/sim/zoo/barriers';

const biomes = [
  LandMaterial.SavannaGrass,
  LandMaterial.RainforestFloor,
  LandMaterial.TundraSnow,
  LandMaterial.DesertSand,
  LandMaterial.WetlandMud,
].map((id) => TERRAIN_MATERIALS.find((material) => material.id === id)!);
test.use({ serviceWorkers: 'block' });

/** A flat, unobstructed 3×3 exhibit beside enough clear ground for the drag and control tile. */
function brushPlot(world: World) {
  const { map, park } = world;
  const offsets = Array.from({ length: 21 }, (_, i) => [i % 7, Math.floor(i / 7)] as const);
  for (let y = Math.max(1, park.entranceY - 17); y < map.height - 3; y++) {
    for (let x = 1; x < map.width - 7; x++) {
      const height = map.heights[map.index(x, y)];
      if (
        offsets.every(([dx, dy]) => {
          const i = map.index(x + dx, y + dy);
          return (
            (map.ownership[i] & OWNED) !== 0 &&
            map.heights[i] === height &&
            map.slope[i] === 0 &&
            map.waterLevel[i] <= height &&
            map.firstElement(i) < 0
          );
        })
      )
        return { x, y };
    }
  }
  throw new Error('No flat clearing for a biome brush test');
}

for (const renderer of ['WebGL2', 'Canvas2D']) {
  for (const park of ['Sandbox', 'Acacia Reserve', 'Sandbox without the atlas']) {
    test(`${renderer} paints distinct biome materials in ${park}`, async ({ page }) => {
      test.setTimeout(150_000);
      if (renderer === 'Canvas2D') {
        await page.setViewportSize({ width: 1280, height: 600 });
        await page.addInitScript(() => {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
            if (type === 'webgl2') return null;
            return getContext.call(this, type as '2d', ...(args as []));
          } as typeof getContext;
        });
      }
      const fallback = park.endsWith('without the atlas');
      let requestedAtlas = false;
      if (fallback)
        await page.route('**/sprites/**/manifest.json', (route) => {
          requestedAtlas = true;
          return route.abort();
        });
      if (park === 'Acacia Reserve') await startScenario(page, park);
      else {
        await page.goto('/');
        await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
      }
      await expect(page.locator('.hud')).toContainText(renderer);
      if (fallback) await expect.poll(() => requestedAtlas).toBe(true);
      else
        await expect
          .poll(
            () =>
              page.evaluate(
                async (keys) => {
                  const modulePath = '/src/render/sprite-pages.ts';
                  const { spritePages } = (await import(/* @vite-ignore */ modulePath)) as {
                    spritePages: SpritePages;
                  };
                  return keys.every((key) => spritePages.resolve(`terrain/${key}/surface`));
                },
                biomes.map(({ key }) => key),
              ),
            { timeout: 20_000 },
          )
          .toBe(true);
      await toolbarAction(page, 'Pause');
      const world = await savedWorld(page);
      const { x, y } = brushPlot(world);
      const inside = { x: x + 1, y: y + 1 };
      const outside = { x: x + 4, y: y + 1 };
      const end = { x: x + 5, y: y + 1 };
      const untouched = { x: x + 6, y: y + 1 };
      await centerCameraOn(page, world, { x: x + 3, y: y + 1 }, 1.6);
      await toolbarAction(page, 'Zoo tools');
      const zoo = page.getByRole('group', { name: 'Zoo tools' });
      await zoo.getByRole('button', { name: 'Barrier', exact: true }).click();
      const [ix, iy] = await tileScreenPoint(page, world, inside);
      await page.evaluate(
        ({ x, y, barrierId }) => {
          const sim = (window as unknown as { __sim: SimClient }).__sim;
          const place = (x: number, y: number, edge: number) =>
            sim.command({ type: 'zoo', action: { type: 'placeBarrier', x, y, edge, barrierId } });
          for (let i = 0; i < 3; i++) {
            place(x, y + i, 2);
            place(x + 2, y + i, 0);
            place(x + i, y, 3);
            place(x + i, y + 2, 1);
          }
        },
        { x, y, barrierId: BarrierId.ChainLink },
      );
      // Worker commands build the fixture. Open the result through the Zoo toolbar.
      await zoo.getByRole('button', { name: 'Exhibit 1', exact: true }).click();
      const exhibit = page.getByRole('group', { name: 'Exhibit 1', exact: true });
      await expect(exhibit).toBeVisible();
      await exhibit.getByRole('button', { name: 'Close Exhibit 1' }).click();

      const brush = zoo.getByRole('button', { name: 'Biome brush' });
      await brush.click();
      await expect(brush).toHaveAttribute('aria-pressed', 'true');
      const material = zoo.getByRole('combobox', { name: 'Biome material' });
      await page.evaluate(() => {
        const app = window as unknown as { __sim: SimClient; paints: HabitatAction[] };
        app.paints = [];
        const command = app.__sim.command.bind(app.__sim);
        app.__sim.command = (edit) => {
          if (edit.type === 'zoo' && edit.action.type === 'paintBiome')
            app.paints.push(edit.action);
          return command(edit);
        };
      });
      const indices = [inside, outside, end, untouched].map(({ x, y }) => world.map.index(x, y));
      const materials = async () =>
        (
          await page.evaluate((indices) => {
            const sim = (window as unknown as { __sim: SimClient }).__sim;
            return indices.map((index) => sim.map?.terrain?.[index] ?? -1);
          }, indices)
        ).map((appearance) => terrainMaterial(appearance).id);
      const status = page.locator('.tool-status');
      const [ox, oy] = await tileScreenPoint(page, world, outside);
      const [ex, ey] = await tileScreenPoint(page, world, end);
      const [initialInside, initialOutside, , initialUntouched] = await materials();
      await material.selectOption(String(initialInside));
      await page.mouse.move(ix, iy);
      const footprint = page.locator('.land-overlay:not([hidden]) .land-sel');
      await expect(footprint).toHaveCount(1);
      await expect(page.locator('.biome-brush-tip')).toContainText('Exhibit 1');
      const previousFeedback = await page.evaluate(
        () => (window as unknown as { __sim: SimClient }).__sim.latest!.feedback.seq,
      );
      await page.mouse.click(ix, iy);
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { __sim: SimClient }).__sim.latest!.feedback.seq,
          ),
        )
        .toBeGreaterThan(previousFeedback);
      expect((await materials())[0]).toBe(initialInside);
      await expect(status).toContainText(/already/i);

      const boxAt = (x: number, y: number) => ({
        x: Math.round(x) - 6,
        y: Math.round(y) - 3,
        width: 12,
        height: 6,
      });
      const outsideBox = boxAt(ox, oy);
      const insideBox = boxAt(ix, iy);
      const clip = {
        x: Math.min(insideBox.x, outsideBox.x),
        y: Math.min(insideBox.y, outsideBox.y),
        width: Math.abs(insideBox.x - outsideBox.x) + outsideBox.width,
        height: Math.abs(insideBox.y - outsideBox.y) + outsideBox.height,
      };
      await brush.hover();
      await expect(footprint).toHaveCount(0);
      // A missing atlas can keep the loading screen over the canvas even after the HUD is usable.
      await expect(page.locator('.park-veil')).toBeHidden({ timeout: 40_000 });
      let before = await takeShot(page, clip);
      const shots: Shot[] = [];
      const order = [
        ...biomes.filter(({ id }) => id !== initialOutside && id !== initialInside),
        ...biomes.filter(({ id }) => id === initialOutside || id === initialInside),
      ];
      for (const [i, { id, label }] of order.entries()) {
        await test.step(label, async () => {
          await material.selectOption(String(id));
          await page.mouse.click(ix, iy);
          await page.mouse.move(ox, oy);
          await page.mouse.down();
          await page.mouse.move(ex, ey, { steps: 4 });
          if (i === 0) await expect(footprint).toHaveCount(2);
          await page.mouse.up();
          await expect.poll(materials).toEqual([id, id, id, initialUntouched]);
          const commands = await page.evaluate(
            () => (window as unknown as { paints: HabitatAction[] }).paints,
          );
          expect(commands.slice(1 + 2 * i)).toMatchObject([
            {
              type: 'paintBiome',
              x0: inside.x,
              y0: inside.y,
              x1: inside.x,
              y1: inside.y,
              material: id,
            },
            {
              type: 'paintBiome',
              x0: outside.x,
              y0: outside.y,
              x1: end.x,
              y1: end.y,
              material: id,
            },
          ]);
          await expect(status).toContainText(`Painted 2 tiles with ${label}`);
          await brush.hover();
          await expect(footprint).toHaveCount(0);
          let after = before;
          await expect
            .poll(
              async () => {
                after = await takeShot(page, clip);
                return Math.min(
                  changedArea(before, after, insideBox),
                  changedArea(before, after, outsideBox),
                );
              },
              { timeout: 15_000 },
            )
            .toBeGreaterThan(36);
          for (const other of shots)
            expect(changedArea(other, after, outsideBox)).toBeGreaterThan(36);
          shots.push(after);
          before = after;
        });
      }
      if (park === 'Sandbox') {
        const { map } = world;
        const toTile = (i: number) => ({ x: i % map.width, y: Math.floor(i / map.width) });
        const unowned = map.ownership.findIndex(
          (flags, i) =>
            (flags & OWNED) === 0 &&
            i % map.width > 1 &&
            (map.ownership[i - 1] & OWNED) !== 0 &&
            map.heights[i] === map.heights[i - 1] &&
            map.slope[i] === 0 &&
            map.slope[i - 1] === 0 &&
            map.firstElement(i) < 0 &&
            map.firstElement(i - 1) < 0,
        );
        expect(unowned).toBeGreaterThanOrEqual(0);
        const tile = toTile(unowned);
        await centerCameraOn(page, world, tile, 1.6);
        const [ux, uy] = await tileScreenPoint(page, world, tile);
        const [bx, by] = await tileScreenPoint(page, world, toTile(unowned - 1));
        const ownedAppearance = () =>
          page.evaluate((index) => {
            const sim = (window as unknown as { __sim: SimClient }).__sim;
            return sim.map?.terrain?.[index];
          }, unowned - 1);
        const ownedBefore = await ownedAppearance();
        await page.mouse.move(bx, by);
        await page.mouse.down();
        await page.mouse.move(ux, uy, { steps: 4 });
        await expect(page.locator('.land-overlay:not([hidden]) .land-sel.land-bad')).toHaveCount(2);
        await expect(page.locator('.biome-brush-tip')).toContainText(/not owned/i);
        await page.mouse.up();
        await expect(status).toContainText(/not owned/i);
        expect(await ownedAppearance()).toBe(ownedBefore);
      }
    });
  }
}
