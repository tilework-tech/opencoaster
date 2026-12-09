import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { planDesign } from '../../src/designs/planner';
import { Simulation } from '../../src/sim/core/simulation';
import { setParkEntrance } from '../../src/sim/guests/park';
import { flatWorld, layPath, openRide, row } from '../../src/sim/integration/fixtures';
import { createRide, setRideOpen } from '../../src/sim/rides/ride-operations';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery/catalog';
import { SceneryItem } from '../../src/sim/map/scenery/definitions';
import { PathStyle } from '../../src/sim/map/styles';
import { ElementType, PathFlag } from '../../src/sim/map/tile-map';
import { RideType } from '../../src/sim/rides/ride-types';
import { WeatherKind } from '../../src/sim/weather/weather';

/**
 * Deterministic sunlit park holding the detailed sprite models for BEFORE/AFTER review: the park
 * entrance, a Wooden Coaster station with its entrance/exit huts, the Ferris Wheel, Merry-Go-Round
 * and Roto-Drop, a Food Stall on the promenade, and the Crownwatch Keep and Copper Spur Saloon
 * landmarks.
 */
export function buildHifiModelsShowcasePark(tick = 180) {
  const world = flatWorld(68, 4242);
  const sim = new Simulation(world);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  world.economy.cash = 20_000_000;

  const unlockedRides: RideType[] = [
    RideType.WoodenCoaster,
    RideType.SteelLoopingCoaster,
    RideType.FerrisWheel,
    RideType.MerryGoRound,
    RideType.RotoDrop,
    RideType.FoodStall,
  ];
  for (const id of unlockedRides) {
    world.research.unlocked.add(id);
  }

  const baseH = world.map.heights[world.map.index(34, 34)]!;

  // 1. Central sunlit promenade along y = 32 with park entrance at (34, 48).
  const promenade: Array<[number, number]> = [
    ...row(32, 14, 50),
    ...row(44, 28, 40),
    [34, 33],
    [34, 34],
    [34, 42],
    [34, 43],
    [34, 45],
    [34, 46],
    [34, 47],
    [34, 48],
  ];
  layPath(world, promenade);
  setParkEntrance(world, 34, 48);

  for (const [px, py] of promenade) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      world.map.pathStyle[el] = PathStyle.CrazyPaving;
      if (py === 32 && px >= 15 && px <= 49 && px % 5 === 0) {
        world.map.elFlags[el] |= PathFlag.Lamp;
      } else if (py === 32 && px >= 15 && px <= 49 && px % 5 === 2) {
        world.map.elFlags[el] |= PathFlag.Bench;
      }
    }
  }

  // 2. Coaster Stations Zone (North):
  // (a) Wooden Coaster (Briar Cyclone) — Ride-Default coaster station canopy & entrance/exit huts (style 0)
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 16, y: 12, dir: 0 });
  const woodenId = world.rides.slotToId[world.rides.count - 1]!;
  const briarPlan = planDesign(briar, woodenId, { x: 16, y: 12, level: baseH, dir: 0 });
  for (const cmd of briarPlan.commands) run(cmd);
  run({ type: 'setRideStatus', rideId: woodenId, status: 'test' });

  // Helper to place an open flat ride with entrance/exit paths and optional station hut theme style.
  const placeShowcaseFlatRide = (spec: {
    type: RideType;
    corner: [number, number];
    entrance: [number, number];
    queue: Array<[number, number]>;
    joins: [number, number];
    exit: [number, number];
    exitPath: Array<[number, number]>;
    stationStyle?: number;
    towerHeight?: number;
  }) => {
    layPath(world, [spec.entrance, ...spec.queue], true);
    layPath(world, [spec.exit, ...spec.exitPath]);
    const slot = openRide(world, spec.type, spec.corner, spec.entrance, spec.exit, [
      ...spec.queue,
      spec.joins,
    ]);
    const rideId = world.rides.slotToId[slot]!;
    if (spec.stationStyle !== undefined) {
      run({ type: 'setStationStyle', rideId, style: spec.stationStyle });
    }
    if (spec.towerHeight !== undefined) {
      run({ type: 'setObservationTowerHeight', rideId, height: spec.towerHeight });
    }
    return rideId;
  };

  // 3. Rides north of the promenade.
  placeShowcaseFlatRide({
    type: RideType.FerrisWheel,
    corner: [18, 30],
    entrance: [17, 29],
    queue: [
      [17, 30],
      [17, 31],
    ],
    joins: [17, 32],
    exit: [19, 29],
    exitPath: [
      [19, 30],
      [19, 31],
    ],
  });
  placeShowcaseFlatRide({
    type: RideType.MerryGoRound,
    corner: [31, 30],
    entrance: [29, 31],
    queue: [],
    joins: [29, 32],
    exit: [31, 31],
    exitPath: [],
  });
  placeShowcaseFlatRide({
    type: RideType.RotoDrop,
    corner: [44, 38],
    entrance: [42, 35],
    queue: [
      [42, 34],
      [42, 33],
    ],
    joins: [42, 32],
    exit: [44, 35],
    exitPath: [
      [44, 34],
      [44, 33],
    ],
  });

  // 4. Food stall on the promenade and the two landmarks south of it.
  const stall = createRide(world, RideType.FoodStall, 25, 33, 0);
  setRideOpen(world, stall, true);
  const landmark = (sprite: string): SceneryItem => {
    const def = SCENERY_CATALOG.find((item) => item.sprite === sprite);
    if (!def) throw new Error(`Missing scenery ${sprite}`);
    return def.id;
  };
  run({ type: 'placeScenery', x: 19, y: 36, item: landmark('juniper-ridge-keep'), rotation: 0 });
  run({ type: 'placeScenery', x: 28, y: 37, item: landmark('cinderworks-saloon'), rotation: 0 });

  // 5. Crisp surrounding botanical park framing (trees & flower beds well clear of rides)
  const placeScenery = (x: number, y: number, item: SceneryItem) => {
    run({ type: 'placeScenery', x, y, item, rotation: 0 });
  };
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    [14, 28, SceneryItem.OakTree],
    [14, 35, SceneryItem.Conifer],
    [15, 38, SceneryItem.BlossomTree],
    [24, 37, SceneryItem.FlowerBed],
    [33, 36, SceneryItem.AutumnTree],
    [39, 39, SceneryItem.BirchTree],
    [46, 36, SceneryItem.OakTree],
    [47, 34, SceneryItem.Conifer],
    [42, 29, SceneryItem.BlossomTree],
    [43, 27, SceneryItem.OakTree],
    [26, 28, SceneryItem.FlowerBed],
    [27, 28, SceneryItem.Shrub],
    [33, 29, SceneryItem.FlowerBed],
    [34, 28, SceneryItem.BirchTree],
  ];
  for (const [sx, sy, item] of scenerySpots) placeScenery(sx, sy, item);

  // Advance simulation slightly so coaster trains & flat rides sit in lively visible poses.
  for (let i = 0; i < 45; i++) sim.step();

  world.tick = tick;
  world.weather.kind = WeatherKind.Sunny;
  world.weather.ticksUntilChange = 30_000;

  return world;
}
