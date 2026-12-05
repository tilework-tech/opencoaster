import { Canvas2DRenderer } from '../../src/render/canvas2d-renderer';
import { TICKS_PER_NIGHT_CYCLE } from '../../src/render/night-lighting';
import { project } from '../../src/render/projection';
import { spritePages } from '../../src/render/sprite-pages';
import { WebGL2Renderer } from '../../src/render/webgl2-renderer';
import { TILE_UNITS, Z_STEP } from '../../src/sim/core/constants';
import { spawnGuest } from '../../src/sim/guests/guest-store';
import { completeSale } from '../../src/sim/guests/shopping';
import { setTileHeight, setWaterLevel } from '../../src/sim/map/land';
import { PathAddition, placePath, setPathAddition } from '../../src/sim/map/paths';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from '../../src/sim/map/scenery';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  WATER_CIRCUIT,
} from '../../src/sim/rides/coaster-fixtures';
import { createRide, setRideOpen } from '../../src/sim/rides/ride-operations';
import { RideType } from '../../src/sim/rides/ride-types';
import { WeatherKind } from '../../src/sim/weather/weather';
import { extractMapData } from '../../src/worker/map-data';
import { createSnapshot, writeSnapshot } from '../../src/worker/snapshot';

/** Build one live simulation frame for pixel comparisons across both backends. */
export async function renderEffectScene(canvas: HTMLCanvasElement, backend: string) {
  const sim = flatOwnedSim(42);
  const world = sim.world;
  const rideId = createCoaster(sim, RideType.LogFlume);
  buildCircuit(sim, rideId, WATER_CIRCUIT);
  connectStation(sim, rideId);
  sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  let splash;
  for (let tick = 0; tick < 2400 && !splash; tick++) {
    sim.step();
    splash = world.visualEvents.recent(world.tick).find((event) => event.kind === 'splash');
  }
  if (!splash) throw new Error('The log flume did not cross its splashdown.');
  const tx = Math.floor(splash.x / TILE_UNITS);
  const ty = Math.floor(splash.y / TILE_UNITS);
  const { map } = world;
  // A higher pool pours toward the viewer, next to the flume's return channel.
  for (let y = ty + 1; y <= ty + 2; y++)
    for (let x = tx - 4; x <= tx - 3; x++) setTileHeight(map, x, y, 3);
  setWaterLevel(map, tx - 4, ty + 1, 4, 3, 4);
  setWaterLevel(map, tx - 4, ty + 1, 2, 2, 6);
  for (let y = ty - 2; y <= ty + 5; y++) {
    placePath(map, { x: tx + 2, y });
    if (y % 2 === 0) setPathAddition(map, tx + 2, y, PathAddition.Lamp);
  }
  for (let x = tx - 4; x <= tx + 2; x++) {
    placePath(map, { x, y: ty + 5 });
    if (x % 2 === 0) setPathAddition(map, x, ty + 5, PathAddition.Lamp);
  }
  const decorate = (x: number, y: number, sprite: string) => {
    const item = SCENERY_CATALOG.find((entry) => entry.sprite === sprite);
    if (!item || !placeScenery(map, x, y, item.id))
      throw new Error(`Scenery placement failed for ${sprite}.`);
  };
  decorate(tx + 1, ty + 1, 'fern-observatory-torch');
  decorate(tx + 1, ty + 3, 'dune-archive-brazier');
  decorate(tx - 1, ty + 4, 'tiered-fountain');
  decorate(tx - 2, ty + 4, 'saltwind-harbor-lantern');
  for (const [dx, dy] of [
    [-4, 4],
    [-3, 4],
    [0, 4],
    [3, 1],
    [3, 3],
    [3, 4],
  ] as const)
    placeScenery(map, tx + dx, ty + dy, SceneryItem.FlowerBed);

  const shopId = createRide(world, RideType.FoodStall, tx + 3, ty + 2, 2);
  const shop = world.rides.idToSlot[shopId]!;
  setRideOpen(world, shopId, true);
  if (!spawnGuest(world)) throw new Error('The stall customer did not spawn.');
  const customer = world.guests.count - 1;
  world.guests.cols.cash[customer] = 2000;
  world.guests.cols.x[customer] = (tx + 2.5) * TILE_UNITS;
  world.guests.cols.y[customer] = (ty + 2.5) * TILE_UNITS;
  world.guests.cols.z[customer] = 2 * Z_STEP;
  completeSale(world, customer, shop, 0, 500, false);
  world.weather.kind = WeatherKind.Sunny;

  const renderMap = extractMapData(map);
  const day = createSnapshot({
    guests: world.guests.capacity,
    staff: 0,
    rides: world.rides.capacity,
    vehicles: world.vehicles.capacity,
    tracks: world.track.pieces.count,
    litter: world.litter.capacity,
  });
  writeSnapshot(world, day);
  if (!day.visualEvents.some((event) => event.kind === 'cash' && event.value === 500))
    throw new Error('The stall sale did not publish a $5 receipt.');

  const centre = new Float64Array(2);
  project(
    (tx + 0.2) * TILE_UNITS,
    (ty + 2.2) * TILE_UNITS,
    2 * Z_STEP,
    map.width,
    map.height,
    0,
    centre,
  );
  const camera = { x: centre[0]! + 17, y: centre[1]! - 16, zoom: 1.57, rotation: 0 as const };
  const renderer = backend === 'webgl2' ? new WebGL2Renderer() : new Canvas2DRenderer();
  renderer.attach(canvas);
  renderer.resize(canvas.clientWidth, canvas.clientHeight, 1);
  renderer.setMap(renderMap);
  // Warm both eager art and the lazy track/vehicle families before introducing the short cues.
  const warmup = { ...day, visualEvents: [] };
  for (let i = 0; i < 100; i++) {
    renderer.draw(warmup, camera);
    if (spritePages.isLoaded('world') && spritePages.isLoaded('water-log-flume')) {
      const required = [
        'scenery/fern-observatory-torch/view-0',
        'scenery/dune-archive-brazier/view-0',
      ];
      if (required.every((key) => spritePages.resolve(key)) && i >= 10) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!(spritePages.isLoaded('world') && spritePages.isLoaded('water-log-flume')))
    throw new Error('World or log flume sprites failed to load.');
  if (day.cars.count === 0) throw new Error('No log flume boat was present at the splashdown.');
  const dusk = {
    ...day,
    revision: day.revision + 2,
    tick: Math.round((11.8 / 24) * TICKS_PER_NIGHT_CYCLE),
  };
  return {
    backend: renderer.backend,
    showDay() {
      renderer.draw({ ...day, revision: day.revision + 1 }, camera);
    },
    showDusk(offset = 0) {
      renderer.draw(
        { ...dusk, tick: dusk.tick + offset },
        { ...camera, dayNight: true, lampLights: true },
      );
    },
  };
}
