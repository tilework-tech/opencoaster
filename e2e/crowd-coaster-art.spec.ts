import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from './support/test';
import type { Page } from './support/test';
import { serialize } from '../src/save/save';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../src/sim/core/constants';
import { GuestState, Souvenir, spawnGuest } from '../src/sim/guests/guest-store';
import { layPath, row } from '../src/sim/integration/fixtures';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  GROUND,
  queueGuests,
  run,
  STATION_X,
  STATION_Y,
} from '../src/sim/rides/coaster-fixtures';
import { RideType } from '../src/sim/rides/ride-types';
import { PieceMode } from '../src/sim/track/track-types';
import { ShopItem } from '../src/sim/rides/shop-items';
import { EntertainerCostume, spawnStaff, StaffKind } from '../src/sim/staff/staff-store';
import { WeatherKind } from '../src/sim/weather/weather';
import { CarBank, encodeCarPose, writeCarPoses } from '../src/worker/car-poses';
import { project } from '../src/render/projection';

interface Focus {
  x: number;
  y: number;
  z: number;
}

const centre = (tiles: number): number => (tiles + 0.5) * TILE_UNITS;

/** Static art poses on built track, independent of the wooden train's live verification. */
function vehicleDisplay(sim: ReturnType<typeof flatOwnedSim>) {
  const z = (GROUND + 2) * Z_STEP;
  const rows: number[] = [];
  const types = [
    RideType.QuarryRunner,
    RideType.NightTalon,
    RideType.LogFlume,
    RideType.SpiralCreekDinghies,
  ];
  const layout = [
    ['station', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
  ] as const;
  types.forEach((type, index) => {
    const x = 25;
    const y = 28 + index * 2;
    const id = createCoaster(sim, type, x, y);
    const start = { x, y, z: z / TRACK_Z_STEP, dir: 0 };
    buildCircuit(sim, id, layout, start);
    if (sim.world.track.count[id] !== layout.length)
      throw new Error(`The display track for ride type ${type} was not built`);
    const add = (along: number, passengers: number, trailing = false) =>
      rows.push(
        centre(x + along),
        centre(y),
        z,
        encodeCarPose({
          rideId: id,
          heading: 0,
          pitch: 0,
          bank: CarBank.Level,
          passengers,
          trailing,
        }),
      );
    add(2.4, index === 3 ? 2 : 4);
    if (index === 0) {
      add(2.12, 3, true);
      add(1.84, 3, true);
    }
  });
  return { focus: { x: centre(27), y: centre(31), z }, rows };
}

/** A running wooden train and a promenade with a mix of stocked guests and uniformed staff. */
function park() {
  const sim = flatOwnedSim(42);
  const world = sim.world;
  world.economy.cash = 2_500_000;
  const display = vehicleDisplay(sim);
  const id = createCoaster(sim);
  buildCircuit(sim, id);
  sim.enqueue({ type: 'setRideStatus', rideId: id, status: 'test' });
  run(sim, 8000);
  connectStation(sim, id);
  sim.enqueue({ type: 'setRideStatus', rideId: id, status: 'open' });
  sim.step();
  queueGuests(sim, id, 16);

  const cars = { count: 0, data: new Int32Array(48) };
  let train: Focus | undefined;
  for (let step = 0; step < 8000 && !train; step++) {
    sim.step();
    writeCarPoses(world, cars);
    for (let i = 0; i < cars.count * 4; i += 4) {
      if (((cars.data[i + 3] >>> 9) & 7) > 0 && cars.data[i + 2] >= (GROUND + 1.65) * Z_STEP) {
        train = { x: cars.data[i], y: cars.data[i + 1], z: cars.data[i + 2] };
        break;
      }
    }
  }
  if (!train) throw new Error('The showcase train did not reach the elevated section with riders');

  const promenadeY = STATION_Y - 6;
  const crowd = { x: centre(STATION_X + 2), y: centre(promenadeY), z: GROUND * Z_STEP };
  for (let lane = -1; lane <= 1; lane++)
    layPath(world, row(promenadeY + lane, STATION_X - 3, STATION_X + 7));
  world.weather.kind = WeatherKind.Rain;
  world.weather.temperature = 17;
  world.weather.ticksUntilChange = 100_000;
  for (let n = 0; n < 28; n++) {
    if (!spawnGuest(world)) throw new Error('Could not populate the promenade');
    const slot = world.guests.count - 1;
    const guest = world.guests.cols;
    const guestId = world.guests.slotToId[slot];
    guest.x[slot] = crowd.x + ((n % 7) - 3) * 155;
    guest.y[slot] = crowd.y + (Math.floor(n / 7) - 1.5) * 143;
    guest.z[slot] = crowd.z;
    guest.state[slot] = GuestState.Wandering;
    guest.tint[slot] = n % 8;
    guest.heading[slot] = n % 4;
    if (n % 3 === 0) guest.souvenirs[slot] |= Souvenir.Balloon;
    if (n % 5 === 0) guest.souvenirs[slot] |= Souvenir.Hat;
    if (n % 3 === 1) guest.souvenirs[slot] |= Souvenir.TShirt;
    if (n % 4 === 0) world.umbrellas[guestId] = 1;
    if (n % 4 === 2 || n % 4 === 3) {
      guest.consumableItem[slot] = n % 4 === 2 ? ShopItem.Burger : ShopItem.Drink;
      guest.consumableTicks[slot] = 200;
    }
  }
  const outfits = [
    StaffKind.Handyman,
    StaffKind.Mechanic,
    StaffKind.Security,
    StaffKind.Zookeeper,
    StaffKind.Entertainer,
    StaffKind.Entertainer,
  ];
  outfits.forEach((kind, i) => {
    if (!spawnStaff(world, kind)) throw new Error('Could not populate the staff roster');
    const slot = world.staff.count - 1;
    const staff = world.staff.cols;
    staff.x[slot] = crowd.x + (i - 2.5) * 159;
    staff.y[slot] = crowd.y + 335;
    staff.z[slot] = crowd.z;
    staff.targetX[slot] = Math.floor(staff.x[slot] / TILE_UNITS);
    staff.targetY[slot] = promenadeY + 3;
    if (i === 5) staff.costume[slot] = EntertainerCostume.Tiger;
  });
  return {
    save: Buffer.from(serialize(world)),
    crowd,
    train,
    display,
    tick: world.tick,
    size: world.map.width,
    carRows: Array.from(cars.data.subarray(0, cars.count * 4)),
  };
}

async function focus(
  page: Page,
  point: Focus,
  zoom: number,
  rotation: 0 | 1 | 2 | 3,
  size: number,
) {
  const out = new Float64Array(2);
  project(point.x, point.y, point.z, size, size, rotation, out);
  await page.evaluate(
    (camera) => {
      const w = window as unknown as { __camera: typeof camera };
      Object.assign(w.__camera, camera);
    },
    { x: out[0], y: out[1], zoom, rotation },
  );
}

for (const renderer of ['WebGL2', 'Canvas2D'] as const) {
  test(`captures the crowd and occupied coaster art in ${renderer} @art-context-review`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const scene = park();
    if (renderer === 'Canvas2D') {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type.startsWith('webgl') || type === 'experimental-webgl') return null;
          return original.call(this, type as '2d', ...(args as []));
        } as typeof HTMLCanvasElement.prototype.getContext;
      });
    }
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    const toolbar = page.locator('.game-toolbar');
    await expect(page.locator('.hud')).toContainText(renderer, { timeout: 30_000 });
    await toolbar.getByRole('button', { name: 'Pause', exact: true }).click();
    await toolbar.getByRole('button', { name: 'Game options', exact: true }).click();
    await page.getByRole('button', { name: 'Save, load and quit…' }).click();
    await page.getByRole('button', { name: 'Import save file' }).click();
    await page.locator('.save-menu input[type="file"]').setInputFiles({
      name: 'crowd-coaster-art.ocsave',
      mimeType: 'application/octet-stream',
      buffer: scene.save,
    });
    await expect(page.locator('.save-menu')).toBeHidden();
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __snapshot?: { tick: number } }).__snapshot?.tick,
          ),
        { timeout: 20_000 },
      )
      .toBe(scene.tick);
    const capture = async (name: string) => {
      const path = process.env.CROWD_COASTER_SHOT_DIR
        ? join(process.env.CROWD_COASTER_SHOT_DIR, `${renderer}-${name}.png`)
        : info.outputPath(`${renderer}-${name}.png`);
      await mkdir(dirname(path), { recursive: true });
      await page.screenshot({ path, clip: { x: 100, y: 128, width: 1080, height: 560 } });
      await info.attach(name, { path, contentType: 'image/png' });
    };
    const categoryLoaded = (category: string) =>
      page.evaluate(async (name) => {
        const { spritePages } = await import('/src/render/sprite-pages.ts');
        return spritePages.isLoaded(name);
      }, category);
    const assertNewArt = process.env.CROWD_COASTER_BASELINE !== '1';
    if (assertNewArt) {
      await page.evaluate(async () => {
        const { spritePages } = await import('/src/render/sprite-pages.ts');
        const original = spritePages.resolve.bind(spritePages);
        const keys = new Set<string>();
        (window as unknown as { __observedSprites: Set<string> }).__observedSprites = keys;
        spritePages.resolve = (key: string) => {
          const entry = original(key);
          if (entry?.frames[0] && spritePages.pageImage(entry.frames[0].page)) keys.add(key);
          return entry;
        };
      });
    }
    const sawSprites = (prefixes: string[]) =>
      page.evaluate((expected) => {
        const { __observedSprites: keys } = window as unknown as { __observedSprites: Set<string> };
        return expected.filter((prefix) => !Array.from(keys).some((key) => key.startsWith(prefix)));
      }, prefixes);
    await focus(page, { ...scene.crowd, z: scene.crowd.z + 30 }, 4.15, 0, scene.size);
    await expect.poll(() => categoryLoaded('people'), { timeout: 30_000 }).toBe(true);
    if (assertNewArt)
      await expect
        .poll(
          () =>
            sawSprites([
              'people/guest-shirt',
              'people/carried/balloon-0',
              'people/carried/balloon-3',
              'people/carried/drink',
              'people/carried/food',
              'people/carried/hat',
              'people/carried/umbrella',
              'people/staff/4/',
            ]),
          { timeout: 20_000 },
        )
        .toEqual([]);
    await capture('crowd');
    // The paused import has no derived vehicle-track cache until its first live tick.
    // Show exactly the car rows the simulation published before the save for matched captures.
    const showCars = (rows: number[]) =>
      page.evaluate((rows) => {
        const snapshot = (
          window as unknown as {
            __snapshot: { cars: { count: number; data: Int32Array } };
          }
        ).__snapshot;
        snapshot.cars.data.set(rows);
        snapshot.cars.count = rows.length / 4;
      }, rows);
    await showCars(scene.carRows);
    await focus(page, scene.train, 3.65, 2, scene.size);
    await expect.poll(() => categoryLoaded('coaster-wood'), { timeout: 30_000 }).toBe(true);
    await page.waitForTimeout(700);
    await capture('coaster');
    await showCars(scene.display.rows);
    await focus(page, scene.display.focus, 3.75, 1, scene.size);
    for (const category of [
      'coaster-quarry',
      'coaster-night-talon',
      'coaster-suspended',
      'water-log-flume',
      'track-spiral-creek-dinghies',
      'vehicles',
    ])
      await expect.poll(() => categoryLoaded(category), { timeout: 30_000 }).toBe(true);
    if (assertNewArt)
      await expect
        .poll(
          () =>
            sawSprites([
              'rides/coaster/quarry/vehicles/car/flat/level/heading-2/trailing',
              'people/rider-hanging/flat/level',
              'rides/water/log-flume/vehicles/car/flat/heading-2/passengers-4',
              'vehicles/spiral-creek-dinghies/car/flat/heading-2',
            ]),
          { timeout: 20_000 },
        )
        .toEqual([]);
    await capture('vehicles');
    await showCars(scene.carRows);
    await toolbar.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          (firstFrame) => {
            const snapshot = (
              window as unknown as {
                __sim?: { latest?: { tick: number; cars: { count: number; data: Int32Array } } };
              }
            ).__sim?.latest;
            return Boolean(
              snapshot &&
              snapshot.tick > firstFrame.tick &&
              snapshot.cars.data.length > 0 &&
              snapshot.cars.count > 0 &&
              snapshot.cars.data
                .subarray(0, snapshot.cars.count * 4)
                .some((value, i) => value !== firstFrame.carRows[i]),
            );
          },
          { tick: scene.tick, carRows: scene.carRows },
        ),
      )
      .toBe(true);
  });
}
