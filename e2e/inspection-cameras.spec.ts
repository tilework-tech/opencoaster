import { expect, test } from './support/test';
import type { Locator, Page } from './support/test';
import type { Camera, MapData } from '../src/render/renderer';
import type { SimClient } from '../src/worker/sim-client';
import { project } from '../src/render/projection';
import { openInspectionPark, openInspectors } from './support/inspection-park';
import { toolbarAction } from './support/park';

interface ParkDebug {
  __camera: Camera;
  __map: MapData;
  __sim: SimClient;
}

function frame(canvas: Locator): Promise<string> {
  return canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
}

async function expectFrame(canvas: Locator): Promise<void> {
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((node) => {
        const canvas = node as HTMLCanvasElement;
        if (canvas.width > 256 || canvas.height > 128) return 0;
        const pixels = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set<number>();
        for (let i = 0; i < pixels.length; i += 16)
          colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
        return colors.size;
      }),
    )
    .toBeGreaterThan(12);
}

async function expectLocate(
  page: Page,
  win: Locator,
  kind: 'guest' | 'animal' | 'car',
  id: number,
) {
  const { pos, camera, width, height } = await page.evaluate(
    ({ kind, id }) => {
      const { __sim, __map, __camera } = window as unknown as ParkDebug;
      const snapshot = __sim.latest!;
      const slot = kind === 'car' ? 0 : snapshot[`${kind}Ids`].indexOf(id);
      const layer = kind === 'car' ? snapshot.cars : snapshot[`${kind}s`];
      return {
        pos: [...layer.data.slice(slot * 4, slot * 4 + 3)],
        camera: { ...__camera },
        width: __map.width,
        height: __map.height,
      };
    },
    { kind, id },
  );
  const projected = new Float64Array(2);
  project(pos[0], pos[1], pos[2], width, height, camera.rotation, projected);
  await win.getByRole('button', { name: 'Locate', exact: true }).click();
  await expect
    .poll(async () => {
      const { x, y, rotation, zoom } = await page.evaluate(
        () => (window as unknown as ParkDebug).__camera,
      );
      expect(rotation).toBe(camera.rotation);
      expect(zoom).toBe(camera.zoom);
      return Math.hypot(projected[0] - x, projected[1] - y);
    })
    .toBeLessThan(1);
}

test.use({ serviceWorkers: 'block' });
for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`inspection cameras render and track on ${backend}`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize(
      backend === 'WebGL2' ? { width: 1280, height: 800 } : { width: 960, height: 720 },
    );
    if (backend === 'Canvas2D') {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
          return getContext.call(this, type as '2d', ...(args as []));
        } as typeof getContext;
      });
    }
    const park = await openInspectionPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    const { ride, guest, exhibit, animal } = await openInspectors(page, park);
    const views = {
      ride: ride.getByRole('img', { name: /Ride \d+ live view/ }).locator('canvas'),
      guest: guest.getByRole('img', { name: /Guest \d+ live view/ }).locator('canvas'),
      animal: animal.getByRole('img', { name: 'Live animal view' }).locator('canvas'),
      exhibit: exhibit.getByRole('img', { name: 'Live exhibit view' }).locator('canvas'),
    };
    for (const canvas of Object.values(views)) await expectFrame(canvas);

    const station = await frame(views.ride);
    const target = ride.getByRole('combobox', { name: 'Camera target' });
    await expect(target).toHaveValue('Station');
    await target.selectOption('Train 1');
    await expect.poll(() => frame(views.ride)).not.toBe(station);
    await expectLocate(page, ride, 'car', park.rideId);
    const train = await frame(views.ride);
    const rotation = await page.evaluate(() => (window as unknown as ParkDebug).__camera.rotation);
    await ride.getByRole('button', { name: 'Rotate mini-view right' }).click();
    await expect.poll(() => frame(views.ride)).not.toBe(train);
    expect(await page.evaluate(() => (window as unknown as ParkDebug).__camera.rotation)).toBe(
      rotation,
    );

    const rotated = await frame(views.ride);
    await ride.getByRole('button', { name: 'Zoom mini-view in' }).click();
    await expect.poll(() => frame(views.ride)).not.toBe(rotated);
    await ride.getByRole('button', { name: 'Zoom mini-view out' }).click();

    await expectLocate(page, guest, 'guest', park.guestId);
    await expectLocate(page, animal, 'animal', park.animalId);
    await testInfo.attach('inspection cameras', {
      body: await page.screenshot({ path: testInfo.outputPath(`cameras-${backend}.png`) }),
      contentType: 'image/png',
    });

    const moveGuest = (x: number) =>
      page.evaluate(
        ({ id, x }) =>
          (window as unknown as ParkDebug).__sim.command({
            type: 'setPersonPosition',
            person: 'guest',
            personId: id,
            x,
            y: 30,
          }),
        { id: park.guestId, x },
      );
    const beforeMove = await frame(views.guest);
    const follow = guest.getByRole('button', { name: 'Follow', exact: true });
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await moveGuest(23);
    await expect(guest.getByText(/tile 23, 30/)).toBeVisible();
    await expect.poll(() => frame(views.guest)).not.toBe(beforeMove);
    await expectLocate(page, guest, 'guest', park.guestId);
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await moveGuest(6);
    await expect(guest.getByText(/tile 6, 30/)).toBeVisible();
    await expectLocate(page, guest, 'guest', park.guestId);
    const held = await frame(views.guest);
    await follow.click();
    await expect.poll(() => frame(views.guest)).not.toBe(held);

    // An opaque window can cover the surface while the entity position keeps updating.
    await toolbarAction(page, 'Park');
    const cover = page.getByRole('group', { name: 'Park', exact: true });
    const placement = await guest.boundingBox();
    await cover.evaluate((node, { x, y }) => {
      (node as HTMLElement).style.setProperty('--x', `${x - 10}px`);
      (node as HTMLElement).style.setProperty('--y', `${y - 8}px`);
      (node as HTMLElement).style.setProperty('--w', '360px');
      (node as HTMLElement).style.setProperty('--h', '224px');
    }, placement!);
    await expect
      .poll(() => cover.getByRole('button', { name: 'Close Park' }).isVisible())
      .toBe(true);
    const coveredFrame = await frame(views.guest);
    await moveGuest(24);
    await expect(guest.getByText(/tile 24, 30/)).toBeVisible();
    await expect
      .poll(async () => {
        const rect = await views.guest.boundingBox();
        return cover.evaluate(
          (node, rect) =>
            node.contains(
              document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
            ),
          rect!,
        );
      })
      .toBe(true);
    const exhibitFrame = await frame(views.exhibit);
    await exhibit.getByRole('button', { name: 'Rotate mini-view right' }).click();
    await expect.poll(() => frame(views.exhibit)).not.toBe(exhibitFrame);
    expect(await frame(views.guest)).toBe(coveredFrame);
    await cover.getByRole('button', { name: 'Close Park' }).click();
    await expect.poll(() => frame(views.guest)).not.toBe(coveredFrame);

    const stillAnimal = await frame(views.animal);
    const stillTrain = await frame(views.ride);
    await toolbarAction(page, 'Resume');
    await expect.poll(() => frame(views.animal)).not.toBe(stillAnimal);
    await expect.poll(() => frame(views.ride)).not.toBe(stillTrain);
    await toolbarAction(page, 'Pause');
    await expectLocate(page, animal, 'animal', park.animalId);
    await animal.getByRole('button', { name: 'Close Animal' }).click();
    await expect(views.animal).toHaveCount(0);
  });
}
