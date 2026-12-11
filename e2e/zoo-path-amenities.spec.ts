import { expect, test } from './support/test';
import type { Page } from './support/test';
import { importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { AMENITY_SCENE, zooAmenityScene } from './support/zoo-amenity-scene';
import { serialize } from '../src/save/save';
import { PATH_DONATION_BOX, PATH_INFO_SIGN } from '../src/sim/map/tile-map';
import type { MapData } from '../src/render/renderer';

type Probe = { __sim: { map: MapData }; __camera: { rotation: number } };

async function pathData(page: Page, x: number, y: number): Promise<number> {
  return page.evaluate(
    ([tx, ty]) => {
      const map = (window as unknown as Probe).__sim.map;
      const paths = map.pathElements ?? [];
      for (let i = 0; i < (map.pathCount ?? 0); i++)
        if (paths[i * 6] === tx && paths[i * 6 + 1] === ty) return paths[i * 6 + 4]!;
      return 0;
    },
    [x, y],
  );
}

for (const backend of ['WebGL2', 'Canvas2D']) {
  test(`places Donation Boxes and Info Signs on viewing paths in ${backend}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(backend === 'Canvas2D' ? 300_000 : 150_000);
    if (backend === 'Canvas2D') {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
          return getContext.call(this, type as '2d', ...(args as []));
        } as typeof getContext;
      });
    }
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    const world = zooAmenityScene();
    await importWorld(page, serialize(world));
    await centerCameraOn(page, world, AMENITY_SCENE.centre, 2.5);

    await toolbarAction(page, 'Zoo tools');
    const tools = page.getByRole('group', { name: 'Zoo tools' });
    await tools.getByRole('button', { name: 'Donations and viewing' }).click();
    const viewing = page.getByRole('group', { name: 'Donations & viewing', exact: true });
    await expect(viewing.getByRole('tab', { name: 'Donation Boxes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(viewing.getByRole('tab', { name: 'Viewing features' })).toBeVisible();

    const tip = page.locator('.build-hover-tip');
    await page.mouse.move(...(await tileScreenPoint(page, world, AMENITY_SCENE.far)));
    await expect(tip).toHaveText('Not next to an exhibit viewing area');
    await page.mouse.move(...(await tileScreenPoint(page, world, AMENITY_SCENE.box)));
    await expect(tip).toHaveText('Collects donations for Exhibit 1');
    await page.screenshot({ path: testInfo.outputPath(`hover-box-${backend}.png`) });
    await page.mouse.click(...(await tileScreenPoint(page, world, AMENITY_SCENE.box)));
    await expect
      .poll(() => pathData(page, AMENITY_SCENE.box.x, AMENITY_SCENE.box.y))
      .toBe(PATH_DONATION_BOX);

    await viewing.getByRole('tab', { name: 'Info Signs' }).click();
    await page.mouse.move(...(await tileScreenPoint(page, world, AMENITY_SCENE.sign)));
    await expect(tip).toHaveText('Informs visitors of Exhibit 1');
    await page.mouse.click(...(await tileScreenPoint(page, world, AMENITY_SCENE.sign)));
    await expect
      .poll(() => pathData(page, AMENITY_SCENE.sign.x, AMENITY_SCENE.sign.y))
      .toBe(PATH_INFO_SIGN);
    await viewing.getByRole('button', { name: 'Close Donations & viewing' }).click();

    await toolbarAction(page, 'Scenery');
    const scenery = page.getByRole('group', { name: 'Scenery', exact: true });
    await expect(scenery.getByRole('tab', { name: 'Donation Boxes' })).toBeVisible();
    await expect(scenery.getByRole('tab', { name: 'Info Signs' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`scenery-tabs-${backend}.png`) });
  });
}
