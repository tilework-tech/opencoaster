import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Page } from './support/test';
import { test } from './support/test';
import { expect, forceCanvas2D, toolbarAction } from './support/park';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { flatLargeDesignPark, placeBuiltInDesign } from '../src/designs/design-fixtures';
import { project } from '../src/render/projection';
import { serialize } from '../src/save/save';
import { buildCircuit, createCoaster, queueGuests } from '../src/sim/rides/coaster-fixtures';
import { getRideRatings } from '../src/sim/rides/ride-operations';
import { RideState } from '../src/sim/rides/ride-store';
import { RideType } from '../src/sim/rides/ride-types';
import { PieceId } from '../src/sim/track/catalog';
import { getTrackPath } from '../src/sim/track/track-path';
import { PieceMode } from '../src/sim/track/track-types';
import { CAR_LENGTH_Q8 } from '../src/sim/vehicles/vehicle-system';
import type { SimClient } from '../src/worker/sim-client';

function showcasePark() {
  const sim = flatLargeDesignPark();
  const { world } = sim;
  const design = BUILTIN_DESIGNS.find((d) => d.name === 'Silverline')!;
  const runningRide = placeBuiltInDesign(sim, design);
  const rideSlot = world.rides.idToSlot[runningRide];
  for (let tick = 0; tick < 6000 && world.rides.cols.state[rideSlot] === RideState.Testing; tick++)
    sim.step();
  expect(getRideRatings(world, runningRide).excitement).toBeGreaterThan(500);

  const buildingRide = createCoaster(sim, RideType.SteelLoopingCoaster, 7, 8);
  buildCircuit(sim, buildingRide, [['station', PieceMode.Normal]], { x: 7, y: 8, z: 8, dir: 0 });
  sim.enqueue({
    type: 'placePath',
    x: world.rides.cols.entranceX[rideSlot],
    y: world.rides.cols.entranceY[rideSlot] - 1,
  });
  sim.enqueue({ type: 'setRideStatus', rideId: runningRide, status: 'open' });
  sim.step();
  expect(world.rides.cols.state[rideSlot]).toBe(RideState.Open);
  queueGuests(sim, runningRide, 20);

  const path = getTrackPath(world, runningRide)!;
  const track = world.vehicleTracks!.get(runningRide)!;
  const pieceAt = (index: number) =>
    world.track.pieces.cols.pieceType[world.track.pieces.idToSlot[path.piece[index]]];
  const start = path.s.findIndex((_, i) => pieceAt(i) === PieceId.DiagonalDown25);
  const end = path.s.findIndex((_, i) => pieceAt(i) === PieceId.DiagonalDown25ToFlat);
  const travelling = world.vehicles.cols.trackPos;
  const startPosition = track.cumulativeLengthsQ8[start] + CAR_LENGTH_Q8 / 2;
  for (let tick = 0; tick < 6000 && travelling[0] < startPosition - 80 * 256; tick++) sim.step();
  expect(travelling[0]).toBeGreaterThan(0);
  expect(travelling[0]).toBeLessThan(startPosition);

  const rotation = 1;
  const focus = new Float64Array(2);
  const mid = (start + end) >> 1;
  project(
    path.x[mid],
    path.y[mid],
    path.z[mid],
    world.map.width,
    world.map.height,
    rotation,
    focus,
  );
  return {
    bytes: Buffer.from(serialize(world)),
    camera: { x: focus[0] - 110, y: focus[1], zoom: 1.15, rotation },
    drop: { x0: path.x[start], x1: path.x[end] },
  };
}

function leadCarOnDrop(page: Page, drop: { x0: number; x1: number }) {
  return page.evaluate(async ({ x0, x1 }) => {
    const { decodeCarPose } = await import('/src/worker/car-poses.ts');
    const { __sim: sim } = window as unknown as { __sim: SimClient };
    const cars = sim.latest?.cars;
    if (!cars?.count) return 0;
    const pose = decodeCarPose(cars.data[3]);
    const x = cars.data[0];
    return pose.rideId === 0 && pose.heading === 1 && pose.pitch < 0 && x > x0 && x < x1 ? x : 0;
  }, drop);
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`builds diagonal track beside a live diagonal descent in ${backend}`, async ({
    page,
    request,
  }, info) => {
    test.setTimeout(150_000);
    const manifest = await request.get('/sprites/manifest.json');
    expect(manifest.ok()).toBe(true);
    expect(manifest.headers()['content-type']).toContain('application/json');

    const fixture = showcasePark();
    if (backend === 'Canvas2D') await forceCanvas2D(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await toolbarAction(page, 'Game options');
    await page.getByRole('button', { name: 'Save, load and quit…' }).click();
    await page.getByRole('button', { name: 'Import save file' }).click();
    await page.locator('.save-menu input[type=file]').setInputFiles({
      name: 'diagonal-coaster.ocsave',
      mimeType: 'application/octet-stream',
      buffer: fixture.bytes,
    });
    await expect(page.locator('.save-menu')).toBeHidden();
    await toolbarAction(page, 'Rides');
    await page
      .getByRole('group', { name: 'Rides and attractions' })
      .getByRole('button', { name: 'Steel Looping Coaster 2', exact: true })
      .click();
    await page.getByRole('button', { name: 'Edit track', exact: true }).click();

    const builder = page.getByRole('group', { name: 'Ride construction' });
    await expect(builder.getByRole('button', { name: '45° left' })).toBeVisible();
    await builder.getByRole('button', { name: '45° right' }).click();
    await builder.getByRole('button', { name: 'Build piece' }).click();
    await expect(builder.getByRole('status')).toContainText('Track piece placed.');
    await expect(builder.locator('.coaster-info')).toContainText('Track 2 pieces');
    await expect(builder.getByRole('button', { name: 'Left small' })).toBeHidden();
    await builder.getByRole('button', { name: 'Straight', exact: true }).click();
    await builder.getByRole('button', { name: 'Down', exact: true }).click();
    await expect(builder.getByRole('button', { name: 'Build piece' })).toBeEnabled();

    await page.getByRole('button', { name: 'Close Rides and attractions', exact: true }).click();
    await page.getByRole('button', { name: 'Close Steel Looping Coaster 2', exact: true }).click();
    const resize = await builder
      .getByRole('button', { name: 'Resize Ride construction window' })
      .boundingBox();
    if (!resize) throw new Error('The construction window resize control is hidden');
    await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
    await page.mouse.down();
    await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2 + 265, {
      steps: 4,
    });
    await page.mouse.up();

    await page.evaluate((camera) => {
      Object.assign((window as unknown as { __camera: typeof camera }).__camera, camera);
    }, fixture.camera);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const { spritePages } = await import('/src/render/sprite-pages.ts');
          const sprite = spritePages.resolve(
            'rides/coaster/steel/track/diagonalDown25/view-1/cell-0',
          );
          return Boolean(sprite && spritePages.pageImage(sprite.frames[0].page));
        }),
      )
      .toBe(true);

    await toolbarAction(page, 'Resume');
    await expect
      .poll(() => leadCarOnDrop(page, fixture.drop), { intervals: [100] })
      .toBeGreaterThan(0);
    const firstX = await leadCarOnDrop(page, fixture.drop);
    await expect
      .poll(() => leadCarOnDrop(page, fixture.drop), { intervals: [100] })
      .toBeGreaterThan(firstX);
    await page.evaluate(() => (window as unknown as { __sim: SimClient }).__sim.setPaused(true));
    await expect.poll(() => leadCarOnDrop(page, fixture.drop)).toBeGreaterThan(0);

    const file = `${backend.toLowerCase()}-diagonal-coaster.png`;
    const path = process.env.DIAGONAL_SHOT_DIR
      ? join(process.env.DIAGONAL_SHOT_DIR, file)
      : info.outputPath(file);
    await mkdir(dirname(path), { recursive: true });
    await page.screenshot({ path });
    await info.attach(file, { path, contentType: 'image/png' });

    await builder.getByRole('button', { name: 'Build piece' }).click();
    await expect(builder.getByRole('status')).toContainText('Track piece placed.');
    await expect(builder.locator('.coaster-info')).toContainText('Track 3 pieces');
  });
}
