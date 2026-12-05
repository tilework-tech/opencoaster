import { expect, test } from './support/test';
import type { Page } from './support/test';
import { changedArea, takeShot } from './support/shots';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { project, Z_PIXELS } from '../src/render/projection';
import { RideState } from '../src/sim/rides/ride-store';
import { PieceMode } from '../src/sim/track/track-types';
import { PIECES_BY_ID } from '../src/sim/track/catalog';
import { samplePoint } from '../src/sim/track/clearance';
import { RideInfo } from '../src/worker/snapshot';
import type { Snapshot } from '../src/worker/snapshot';
import { World } from '../src/sim/core/world';
import { OWNED } from '../src/sim/map/tile-map';
import { RIDE_CATALOG, RideType } from '../src/sim/rides/ride-types';
import { serialize } from '../src/save/save';
import { centerCameraOn, startStarterPark, tileScreenPoint, toolbarTool } from './footpath-helpers';

async function openFlatDesignPark(page: Page, unlockTracked = false, size = 48): Promise<World> {
  const world = new World({ seed: 5, width: size, height: size });
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.research.unlocked.add(RideType.JuniorRollerCoaster);
  world.research.unlocked.add(RideType.WoodenCoaster);
  if (unlockTracked) {
    for (const ride of Object.values(RIDE_CATALOG)) {
      if (ride.usesTrack) world.research.unlocked.add(ride.id);
    }
  }
  world.economy.cash = 5_000_000;
  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'flat-park.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await centerCameraOn(page, world, { x: 20, y: 20 }, 1);
  return world;
}

test('a built-in design is placed from the Designs tab and can be saved back as a design', async ({
  page,
}) => {
  const world = await openFlatDesignPark(page);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  // Steel designs need a ride type this park has not researched.
  await expect(page.getByRole('button', { name: /^Build Cobalt Twin-Loop/ })).toBeHidden();
  const design = page.getByRole('button', { name: /^Build Acorn Figure-8/ });
  await design.scrollIntoViewIfNeeded();
  await expect(design.locator('canvas.design-thumbnail')).toBeVisible();
  await expect(design.locator('canvas.design-thumbnail')).toHaveAttribute(
    'data-preview-state',
    'drawn',
  );
  for (const stat of ['Excitement', 'Intensity', 'Nausea']) {
    await expect(design.getByText(stat, { exact: true })).toBeVisible();
  }
  await expect(design).toContainText(/\d+ × \d+ tiles/);
  await expect(design).toContainText(/≈\s*\$/);
  await expect(design).toHaveAttribute('aria-pressed', 'false');
  await design.focus();
  await design.press('Enter');
  await expect(design).toHaveAttribute('aria-pressed', 'true');
  const rotate = page.getByRole('button', { name: 'Rotate design', exact: true });
  await rotate.click();
  await expect(page.locator('.tool-status')).toContainText('Acorn Figure-8 turned');
  const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
  await page.mouse.click(x, y);

  await toolbarTool(page, 'Rides');
  const row = page.locator('[data-panel="ride-list"] .list-row').filter({ hasText: 'Junior' });
  await expect(row).toHaveCount(1);
  await row.click();
  const win = page.locator('[data-panel^="ride-"]').filter({ hasText: 'Junior' }).last();
  await expect(win.getByText(/Testing|Open/).first()).toBeVisible();

  const download = page.waitForEvent('download');
  await win.getByRole('button', { name: 'Save design' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ocdesign$/);

  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(1);
});

test('the designs picker lists compact coasters and water rides with measured ratings', async ({
  page,
}, testInfo) => {
  const world = await openFlatDesignPark(page, true);
  await toolbarTool(page, 'New ride');
  await page.getByRole('tab', { name: 'Designs' }).click();
  const picker = page.getByRole('group', { name: 'New attraction', exact: true });
  const cards = picker.getByRole('button', { name: /^Build / });
  await expect.poll(() => cards.count()).toBe(BUILTIN_DESIGNS.length);
  for (const [index, { name, description }] of BUILTIN_DESIGNS.entries()) {
    const ratings = BUILTIN_RATINGS[name]!;
    const card = cards.nth(index);
    await expect(card).toHaveAccessibleName(
      new RegExp(
        `^Build ${name},.* tiles, Test ratings, excitement ${(ratings.excitement / 100).toFixed(2)}`,
      ),
    );
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('canvas.design-thumbnail')).toBeVisible();
    await expect(card.locator('canvas.design-thumbnail')).toHaveAttribute(
      'data-preview',
      /^\d+:\d+x\d+$/,
    );
    await expect(card).toContainText(description);
    await expect(card).toHaveAccessibleDescription(description);
    await expect(card).toContainText('Test ratings');
    for (const stat of ['Excitement', 'Intensity', 'Nausea'])
      await expect(card).toContainText(stat);
  }
  // Move and resize the floating picker to show several complete cards in the review capture.
  for (const [handle, x, y] of [
    [picker.getByText('New attraction', { exact: true }), 170, 90],
    [picker.getByRole('button', { name: 'Resize New attraction window' }), 535, 710],
  ] as const) {
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
  }
  await cards.first().scrollIntoViewIfNeeded();
  await expect(cards.first()).toBeInViewport();
  const pickerPath = testInfo.outputPath('compact-designs-picker.png');
  await picker.screenshot({ path: pickerPath });
  await testInfo.attach('Compact designs picker', { path: pickerPath, contentType: 'image/png' });
  await picker.getByRole('button', { name: /^Build Timber Chute Flume,/ }).click();
  const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
  await page.mouse.click(x, y);
  await toolbarTool(page, 'Rides');
  await expect(
    page
      .getByRole('group', { name: 'Rides and attractions' })
      .getByRole('button', { name: /^Log Flume 1\b/ }),
  ).toBeVisible();
});

/**
 * Fit the full projected rail centerline, including elevation. The padding leaves room
 * for stations, supports and toolbar chrome at the edge of the capture.
 */
async function frameDesign(page: Page, world: World, plan: ReturnType<typeof planDesign>) {
  const viewport = page.viewportSize()!;
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const projected = new Float64Array(2);
  for (const command of plan.commands) {
    if (command.type !== 'placeTrack') continue;
    const piece = PIECES_BY_ID[command.pieceType]!;
    for (let i = piece.sampleStart; i < piece.sampleStart + piece.sampleCount; i++) {
      const [x, y, z] = samplePoint(i, command.x, command.y, command.z, command.dir);
      project(x, y, z, world.map.width, world.map.height, 0, projected);
      bounds.left = Math.min(bounds.left, projected[0]!);
      bounds.right = Math.max(bounds.right, projected[0]!);
      bounds.top = Math.min(bounds.top, projected[1]!);
      bounds.bottom = Math.max(bounds.bottom, projected[1]!);
    }
  }
  await page.evaluate(
    async (view) => {
      const { __camera } = window as unknown as { __camera: typeof view };
      Object.assign(__camera, view);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    },
    {
      x: (bounds.left + bounds.right) / 2,
      y: (bounds.top + bounds.bottom) / 2,
      zoom: Math.min(
        1.25,
        (viewport.width - 200) / (bounds.right - bounds.left),
        (viewport.height - 260) / (bounds.bottom - bounds.top),
      ),
    },
  );
}

const framedShowcase = BUILTIN_DESIGNS.filter(({ name }) =>
  [
    'Briar Cyclone',
    'Flashpoint Shuttle',
    'Shadowbraid',
    'Ratchet Tower',
    'Timber Chute Flume',
  ].includes(name),
);
for (const design of framedShowcase) {
  const { name } = design;
  test(`places and frames the full ${name} layout`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    const world = await openFlatDesignPark(page, true, 48);
    const anchor = { x: 0, y: 0, level: 4, dir: 0 };
    const { tiles } = planDesign(design, 0, anchor);
    anchor.x =
      world.map.width / 2 -
      Math.floor((Math.min(...tiles.map(([x]) => x)) + Math.max(...tiles.map(([x]) => x))) / 2);
    anchor.y =
      world.map.height / 2 -
      Math.floor((Math.min(...tiles.map(([, y]) => y)) + Math.max(...tiles.map(([, y]) => y))) / 2);
    await centerCameraOn(page, world, anchor, 0.85);
    await toolbarTool(page, 'New ride');
    await page.getByRole('tab', { name: 'Designs' }).click();
    const picker = page.getByRole('group', { name: 'New attraction', exact: true });
    await picker.getByRole('button', { name: new RegExp(`^Build ${name},`) }).click();
    const [x, y] = await tileScreenPoint(page, world, anchor);
    await page.mouse.click(x, y);
    const blockCount = design.pieces.filter(({ mode }) => mode === PieceMode.BlockBrake).length;
    await expect
      .poll(
        () =>
          page.evaluate(
            ([pieces, state, trains]) => {
              const snapshot = (window as unknown as { __sim: { latest: Snapshot | null } }).__sim
                .latest;
              return [
                snapshot?.rideInfo[pieces],
                snapshot?.rideInfo[state],
                snapshot?.rideInfo[trains],
              ];
            },
            [RideInfo.TrackPieces, RideInfo.State, RideInfo.MaxTrains] as const,
          ),
        { timeout: 15_000, message: `Place and start the test run for ${name}` },
      )
      .toEqual([
        design.pieces.length,
        RideState.Testing,
        blockCount >= 2 ? blockCount : expect.any(Number),
      ]);

    const closePicker = picker.getByRole('button', { name: 'Close New attraction' });
    if (await closePicker.isVisible()) await closePicker.click();
    const closeConstruction = page.getByRole('button', { name: 'Close Ride construction' });
    if (await closeConstruction.isVisible()) await closeConstruction.click();
    await page.mouse.move(10, 100);
    await frameDesign(page, world, planDesign(design, 0, anchor));
    const trainPosition = () =>
      page.evaluate(() => {
        const { __sim } = window as unknown as { __sim: { latest: Snapshot | null } };
        const layer = __sim.latest?.vehicles;
        return layer?.count ? layer.data.slice(0, 3).join(',') : null;
      });
    const startingPosition = await trainPosition();
    expect(startingPosition).toBeTruthy();
    await expect
      .poll(async () => {
        const current = await trainPosition();
        return current !== null && current !== startingPosition;
      })
      .toBe(true);
    await page.waitForLoadState('networkidle');
    const path = testInfo.outputPath(`${name.toLowerCase().replaceAll(' ', '-')}.png`);
    await page.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  });
}

for (const backend of ['WebGL2', 'Canvas2D']) {
  test(`Acorn Figure-8 previews its distant track through rotation and height changes (${backend})`, async ({
    page,
  }, testInfo) => {
    if (backend === 'Canvas2D') {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type.startsWith('webgl')) return null;
          return Reflect.apply(getContext, this, [type, ...args]);
        } as typeof HTMLCanvasElement.prototype.getContext;
      });
    }
    const world = await openFlatDesignPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarTool(page, 'Pause');

    const railBox = async (x: number, y: number, rise: number) => {
      const [px, py] = await tileScreenPoint(page, world, { x, y });
      return {
        x: Math.round(px - 15),
        y: Math.round(py - rise * Z_PIXELS - 13),
        width: 30,
        height: 16,
      };
    };
    const original = await railBox(25, 20, 3);
    const rotated = await railBox(20, 25, 3);
    const raised = await railBox(20, 25, 4);
    const left = Math.min(original.x, rotated.x, raised.x);
    const top = Math.min(original.y, rotated.y, raised.y);
    const clip = {
      x: left,
      y: top,
      width: Math.max(original.x, rotated.x, raised.x) + original.width - left,
      height: Math.max(original.y, rotated.y, raised.y) + original.height - top,
    };
    const baseline = await takeShot(page, clip);

    await toolbarTool(page, 'New ride');
    await page.getByRole('tab', { name: 'Designs' }).click();
    await page.getByRole('button', { name: /^Build Acorn Figure-8/ }).click();
    const [x, y] = await tileScreenPoint(page, world, { x: 20, y: 20 });
    await page.mouse.move(x, y);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), original), {
        timeout: 15_000,
      })
      .toBeGreaterThan(20);

    const picker = page.getByRole('group', { name: 'New attraction', exact: true });
    await picker.getByText('New attraction', { exact: true }).hover();
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), original), {
        timeout: 5000,
      })
      .toBeGreaterThan(20);

    await page.keyboard.press('r');
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), rotated), {
        timeout: 15_000,
      })
      .toBeGreaterThan(20);
    const turned = await takeShot(page, clip);
    expect(changedArea(baseline, turned, original)).toBeLessThan(10);

    const readCamera = () =>
      page.evaluate(() => {
        const { zoom, rotation } = (
          window as unknown as {
            __camera: { zoom: number; rotation: number };
          }
        ).__camera;
        return { zoom, rotation };
      });
    const { zoom, rotation } = await readCamera();
    await page.keyboard.press('PageDown');
    await expect.poll(async () => (await readCamera()).zoom).toBeGreaterThan(zoom);
    await expect(page.getByText('Station 1 level above ground')).toBeHidden();
    await page.keyboard.press('PageUp');
    await expect.poll(async () => (await readCamera()).zoom).toBe(zoom);

    await page.keyboard.press('Shift+PageUp');
    expect(await readCamera()).toEqual({ zoom, rotation });
    await expect(page.getByText('Station 1 level above ground')).toBeVisible();
    expect(await railBox(25, 20, 3)).toEqual(original);
    const elevatedTrack = { ...raised, height: rotated.y + rotated.height - raised.y };
    await expect
      .poll(async () => changedArea(turned, await takeShot(page, clip), elevatedTrack), {
        timeout: 15_000,
      })
      .toBeGreaterThan(30);
    const proof = await takeShot(page, clip);
    expect(changedArea(baseline, proof, elevatedTrack)).toBeGreaterThan(30);
    await testInfo.attach(`raised-ghost-${backend}`, { body: proof.png, contentType: 'image/png' });

    await page.mouse.move(20, 20);
    await expect
      .poll(async () => changedArea(baseline, await takeShot(page, clip), elevatedTrack), {
        timeout: 15_000,
      })
      .toBeLessThan(25);
  });
}
