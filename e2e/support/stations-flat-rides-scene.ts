import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { planDesign } from '../../src/designs/planner';
import { Simulation } from '../../src/sim/core/simulation';
import { setParkEntrance } from '../../src/sim/guests/park';
import { flatWorld, layPath, openRide, row } from '../../src/sim/integration/fixtures';
import { SceneryItem } from '../../src/sim/map/scenery/definitions';
import { PathStyle } from '../../src/sim/map/styles';
import { ElementType, PathFlag } from '../../src/sim/map/tile-map';
import { RideType } from '../../src/sim/rides/ride-types';
import { WeatherKind } from '../../src/sim/weather/weather';

/**
 * Deterministic sunlit showcase park featuring:
 * - Wooden Coaster (Briar Cyclone) with Ride-Default Coaster station house & entrance/exit huts
 * - Steel Looping Coaster (Cobalt Twin-Loop) with Copper Canopy (style 1) entrance/exit huts
 * - All 8 upgraded flagship flat rides (Ferris Wheel, Swinging Ship, Twist, Haunted House,
 *   Spiral Slide, Dodgems, Observation Tower, Launched Freefall) across Ride-Default, Copper Canopy,
 *   Glass Pavilion (style 2), and Timber Depot (style 3) station huts
 */
export function buildStationsAndFlatRidesShowcasePark(tick = 180) {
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
    RideType.SwingingShip,
    RideType.FerrisWheel,
    RideType.Twist,
    RideType.HauntedHouse,
    RideType.SpiralSlide,
    RideType.ObservationTower,
    RideType.Dodgems,
    RideType.LaunchedFreefall,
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

  // (b) Steel Looping Coaster (Cobalt Twin-Loop) — Copper Canopy themed huts (style 1)
  const cobalt = BUILTIN_DESIGNS.find((d) => d.name === 'Cobalt Twin-Loop')!;
  run({ type: 'createRide', rideType: cobalt.rideType, x: 38, y: 12, dir: 0 });
  const steelId = world.rides.slotToId[world.rides.count - 1]!;
  const cobaltPlan = planDesign(cobalt, steelId, { x: 38, y: 12, level: baseH, dir: 0 });
  for (const cmd of cobaltPlan.commands) run(cmd);
  run({ type: 'setStationStyle', rideId: steelId, style: 1 });
  run({ type: 'setRideStatus', rideId: steelId, status: 'test' });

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

  // 3. Flagship Flat Rides — North of Promenade (y = 26..31):
  // (1) Ferris Wheel (1x4) — Gentle Ride-Default huts (style 0)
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
    stationStyle: 0,
  });

  // (2) Swinging Ship (1x5) — Thrill Ride-Default huts (style 0)
  placeShowcaseFlatRide({
    type: RideType.SwingingShip,
    corner: [23, 30],
    entrance: [22, 29],
    queue: [
      [22, 30],
      [22, 31],
    ],
    joins: [22, 32],
    exit: [24, 29],
    exitPath: [
      [24, 30],
      [24, 31],
    ],
    stationStyle: 0,
  });

  // (3) Twist (3x3) — Copper Canopy huts (style 1)
  placeShowcaseFlatRide({
    type: RideType.Twist,
    corner: [31, 30],
    entrance: [29, 31],
    queue: [],
    joins: [29, 32],
    exit: [31, 31],
    exitPath: [],
    stationStyle: 1,
  });

  // (4) Haunted House (3x3) — Glass Pavilion huts (style 2)
  placeShowcaseFlatRide({
    type: RideType.HauntedHouse,
    corner: [38, 30],
    entrance: [36, 31],
    queue: [],
    joins: [36, 32],
    exit: [38, 31],
    exitPath: [],
    stationStyle: 2,
  });

  // 4. Flagship Flat Rides — South of Promenade (y = 33..40):
  // (5) Spiral Slide (2x2) — Timber Depot huts (style 3)
  placeShowcaseFlatRide({
    type: RideType.SpiralSlide,
    corner: [19, 36],
    entrance: [18, 34],
    queue: [[18, 33]],
    joins: [18, 32],
    exit: [19, 34],
    exitPath: [[19, 33]],
    stationStyle: 3,
  });

  // (6) Dodgems (4x4) — Gentle Ride-Default huts (style 0)
  placeShowcaseFlatRide({
    type: RideType.Dodgems,
    corner: [27, 38],
    entrance: [25, 34],
    queue: [[25, 33]],
    joins: [25, 32],
    exit: [26, 34],
    exitPath: [[26, 33]],
    stationStyle: 0,
  });

  // (7) Observation Tower (1x1) — Glass Pavilion huts (style 2)
  placeShowcaseFlatRide({
    type: RideType.ObservationTower,
    corner: [36, 37],
    entrance: [35, 37],
    queue: [
      [35, 36],
      [35, 35],
      [35, 34],
      [35, 33],
    ],
    joins: [35, 32],
    exit: [37, 37],
    exitPath: [
      [37, 36],
      [37, 35],
      [37, 34],
      [37, 33],
    ],
    stationStyle: 2,
    towerHeight: 6,
  });

  // (8) Launched Freefall (3x3) — Timber Depot huts (style 3)
  placeShowcaseFlatRide({
    type: RideType.LaunchedFreefall,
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
    stationStyle: 3,
  });

  // 5. Crisp surrounding botanical park framing (trees & flower beds well clear of rides)
  const placeScenery = (x: number, y: number, item: SceneryItem) => {
    run({ type: 'placeScenery', x, y, item, rotation: 0 });
  };
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    [14, 28, SceneryItem.OakTree],
    [14, 35, SceneryItem.Conifer],
    [15, 38, SceneryItem.BlossomTree],
    [20, 38, SceneryItem.FlowerBed],
    [21, 38, SceneryItem.FlowerBed],
    [29, 36, SceneryItem.OakTree],
    [30, 38, SceneryItem.AutumnTree],
    [31, 35, SceneryItem.FlowerBed],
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
