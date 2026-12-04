import sharp from 'sharp';
import type { Page } from './support/test';
import { expect, test } from './support/test';
import { createScenarioWorld, tileScreenPoint, toolbarTool } from './footpath-helpers';
import { focus, openPage, screenshot, startOpenGrounds } from './queue-helpers';
import { project } from '../src/render/projection';
import type { Camera, MapData } from '../src/render/renderer';
import { SNAPSHOT_STRIDE, staffRowCostume, type Snapshot } from '../src/worker/snapshot';
import { EntertainerCostume, StaffKind } from '../src/sim/staff/staff-store';
import { PATH_QUEUE_TV, PathFlag } from '../src/sim/map/tile-map';

type EntertainmentProbe = {
  __camera: Camera;
  __sim: { latest: Snapshot; map: MapData };
};

async function captureAt(page: Page, x: number, y: number): Promise<Buffer> {
  const screenshot = await page.screenshot({
    clip: { x: Math.round(x) - 42, y: Math.round(y) - 60, width: 84, height: 82 },
  });
  return sharp(screenshot).ensureAlpha().raw().toBuffer();
}

function changedPixels(before: Buffer, after: Buffer): number {
  let changed = 0;
  for (let i = 0; i < before.length; i += 4) {
    if (
      Math.abs(before[i]! - after[i]!) +
        Math.abs(before[i + 1]! - after[i + 1]!) +
        Math.abs(before[i + 2]! - after[i + 2]!) >
      35
    )
      changed++;
  }
  return changed;
}

async function entertainerPosition(page: Page) {
  const { metadata, x, y, z, width, height, camera } = await page.evaluate(
    ({ kind, stride }) => {
      const app = window as unknown as EntertainmentProbe;
      const { staff } = app.__sim.latest;
      const { width, height } = app.__sim.map;
      for (let slot = 0; slot < staff.count; slot++) {
        const offset = slot * stride;
        const metadata = staff.data[offset + 3]!;
        if ((metadata & 255) === kind) {
          return {
            metadata,
            x: staff.data[offset]!,
            y: staff.data[offset + 1]!,
            z: staff.data[offset + 2]!,
            width,
            height,
            camera: app.__camera,
          };
        }
      }
      throw new Error('No entertainer in Staff snapshot');
    },
    { kind: StaffKind.Entertainer, stride: SNAPSHOT_STRIDE },
  );
  const projected = new Float64Array(2);
  project(x, y, z, width, height, camera.rotation, projected);
  return { metadata, camera, x: projected[0]!, y: projected[1]! };
}

for (const renderer of ['WebGL2', 'Canvas2D']) {
  test(`Queue-Line TVs and Staff controls in ${renderer}`, async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.setTimeout(300_000);
    const page = await openPage(browser, false, { canvas2d: renderer === 'Canvas2D', baseURL });
    await startOpenGrounds(page);
    await expect(page.locator('.hud')).toContainText(renderer);
    await page.getByRole('button', { name: 'Close Park', exact: true }).click();
    const world = createScenarioWorld('open-grounds');
    const tile = { x: 48, y: 70 };
    await focus(page, tile, 0.55, { zoom: 2 });
    await toolbarTool(page, 'Footpaths');
    await page.getByRole('button', { name: 'Queue line', exact: true }).click();
    const canvas = page.locator('#game');
    const box = (await canvas.boundingBox())!;
    const [x, y] = await tileScreenPoint(page, world, tile);
    const position = { x: x - box.x, y: y - box.y };
    await canvas.click({ position });
    await expect(page.locator('.tool-status')).toContainText('Laid');
    await toolbarTool(page, 'Pause');
    await page.getByRole('button', { name: 'Close Footpaths' }).click();
    await page.mouse.move(5, 5);
    const beforeTv = await captureAt(page, x, y);
    await toolbarTool(page, 'Scenery');
    await page.getByRole('tab', { name: 'Queue-Line TVs' }).click();
    await canvas.click({ position });
    await expect
      .poll(() =>
        page.evaluate(
          ({ x, y, mask, queue }) => {
            const { map } = (window as unknown as { __sim: { map: MapData } }).__sim;
            const paths = map.pathElements!;
            for (let i = 0; i < (map.pathCount ?? 0) * 6; i += 6) {
              if (paths[i] === x && paths[i + 1] === y)
                return Boolean(paths[i + 3]! & queue) && Boolean(paths[i + 4]! & mask);
            }
            return false;
          },
          { ...tile, mask: PATH_QUEUE_TV, queue: PathFlag.Queue },
        ),
      )
      .toBe(true);
    await page.getByRole('button', { name: 'Close Scenery' }).click();
    await page.mouse.move(5, 5);
    await expect
      .poll(async () => changedPixels(beforeTv, await captureAt(page, x, y)), { timeout: 30_000 })
      .toBeGreaterThan(15);
    await screenshot(page, testInfo, `queue-line-tv-${renderer.toLowerCase()}`);

    await toolbarTool(page, 'Resume');

    const staff = page.getByRole('group', { name: 'Staff', exact: true });
    await toolbarTool(page, 'Staff');
    for (const [tab, role] of [
      ['Handymen', 'Handyman'],
      ['Entertainers', 'Entertainer'],
    ]) {
      await staff.getByRole('tab', { name: tab, exact: true }).click();
      await staff.getByRole('button', { name: `Hire ${role}`, exact: true }).click();
    }
    const costume = staff.getByRole('combobox', { name: /Costume for Entertainer/ });
    await expect(costume).toBeVisible();
    await expect(staff.getByRole('button', { name: /^Open Handyman/ })).toHaveCount(0);
    const locate = staff.getByRole('button', { name: /^Locate Entertainer/ });
    await expect(staff.getByRole('list', { name: 'Staff members' })).toContainText(
      /Patrolling|Entertaining/,
    );
    await toolbarTool(page, 'Pause');
    await locate.click();
    const { camera, x: cameraX, y: cameraY } = await entertainerPosition(page);
    expect(camera.x).toBeCloseTo(cameraX);
    expect(camera.y).toBeCloseTo(cameraY);
    const centreX = box.x + box.width / 2;
    const centreY = box.y + box.height / 2;
    await page.mouse.move(5, 5);
    const beforeCostume = await captureAt(page, centreX, centreY);
    await costume.selectOption({ label: 'Tiger' });
    await expect
      .poll(async () => staffRowCostume((await entertainerPosition(page)).metadata), {
        timeout: 30_000,
      })
      .toBe(EntertainerCostume.Tiger);
    await page.mouse.move(5, 5);
    await expect
      .poll(async () => changedPixels(beforeCostume, await captureAt(page, centreX, centreY)), {
        timeout: 30_000,
      })
      .toBeGreaterThan(15);
    await staff.getByRole('tab', { name: 'All', exact: true }).click();
    await expect(staff.getByRole('button', { name: /^Open Handyman/ })).toBeVisible();
    await expect(staff.getByRole('button', { name: /^Open Entertainer/ })).toBeVisible();
    await expect(costume.locator('option:checked')).toHaveText('Tiger');
    await screenshot(page, testInfo, `staff-${renderer.toLowerCase()}`);
  });
}
