import { describe, expect, it } from 'vitest';
import { hashWorld } from '../core/hash';
import { World } from '../core/world';
import { RIDE_CATALOG, RideType, type RideTypeDef } from './ride-types';
import { RideMode } from './ride-modes';
import { ShopItem } from './shop-items';
import { createRide, getRideRatings } from './ride-operations';
import { RideState } from './ride-store';
import { parkInputsSystem } from '../economy/park-inputs';
import type { RideCategory } from './ride-types';

const CONTRACTS: ReadonlyArray<{
  name: string;
  category: RideCategory;
  capacity: number;
  cost: number;
  ratings: readonly [number, number, number];
  modes: readonly string[];
  runningCost: number;
  researchCategory: number;
  researchOrder: number;
  reliability: number;
}> = [
  {
    name: 'Haunted House',
    category: 'thrill',
    capacity: 16,
    cost: 420_000,
    ratings: [520, 390, 300],
    modes: ['Haunted house'],
    runningCost: 8_400,
    researchCategory: 3,
    researchOrder: 11,
    reliability: 8,
  },
  {
    name: 'Spiral Slide',
    category: 'gentle',
    capacity: 5,
    cost: 33_000,
    ratings: [150, 140, 90],
    modes: ['Single ride per admission', 'Unlimited rides per admission'],
    runningCost: 660,
    researchCategory: 1,
    researchOrder: 12,
    reliability: 8,
  },
  {
    name: 'Top Spin',
    category: 'thrill',
    capacity: 40,
    cost: 560_000,
    ratings: [650, 820, 620],
    modes: ['Swing'],
    runningCost: 11_200,
    researchCategory: 3,
    researchOrder: 13,
    reliability: 19,
  },
  {
    name: 'Enterprise',
    category: 'thrill',
    capacity: 24,
    cost: 480_000,
    ratings: [700, 650, 500],
    modes: ['Rotation'],
    runningCost: 9_600,
    researchCategory: 3,
    researchOrder: 14,
    reliability: 22,
  },
  {
    name: 'Go-Karts',
    category: 'thrill',
    capacity: 8,
    cost: 92_000,
    ratings: [420, 260, 140],
    modes: ['Race', 'Continuous circuit'],
    runningCost: 15_200,
    researchCategory: 3,
    researchOrder: 15,
    reliability: 16,
  },
  {
    name: 'Log Flume',
    category: 'water',
    capacity: 20,
    cost: 132_000,
    ratings: [620, 420, 320],
    modes: ['Continuous circuit', 'Boat hire'],
    runningCost: 30_000,
    researchCategory: 4,
    researchOrder: 16,
    reliability: 15,
  },
  {
    name: 'River Rapids',
    category: 'water',
    capacity: 36,
    cost: 155_000,
    ratings: [680, 500, 480],
    modes: ['Continuous circuit'],
    runningCost: 24_000,
    researchCategory: 4,
    researchOrder: 17,
    reliability: 16,
  },
  {
    name: 'Miniature Railway',
    category: 'transport',
    capacity: 16,
    cost: 450_000,
    ratings: [450, 180, 80],
    modes: ['Continuous circuit'],
    runningCost: 24_000,
    researchCategory: 0,
    researchOrder: 18,
    reliability: 11,
  },
  {
    name: 'Monorail',
    category: 'transport',
    capacity: 24,
    cost: 800_000,
    ratings: [520, 220, 100],
    modes: ['Continuous circuit', 'Shuttle'],
    runningCost: 40_000,
    researchCategory: 0,
    researchOrder: 19,
    reliability: 14,
  },
  {
    name: 'Chairlift',
    category: 'transport',
    capacity: 40,
    cost: 500_000,
    ratings: [500, 120, 50],
    modes: ['Station to station'],
    runningCost: 25_000,
    researchCategory: 0,
    researchOrder: 20,
    reliability: 14,
  },
  {
    name: 'Junior Roller Coaster',
    category: 'coaster',
    capacity: 8,
    cost: 132_000,
    ratings: [120, 60, 30],
    modes: ['Continuous circuit', 'Continuous circuit block sectioned'],
    runningCost: 26_000,
    researchCategory: 2,
    researchOrder: 21,
    reliability: 13,
  },
  {
    name: 'Wild Mouse Coaster',
    category: 'coaster',
    capacity: 16,
    cost: 190_000,
    ratings: [150, 80, 60],
    modes: ['Continuous circuit', 'Continuous circuit block sectioned'],
    runningCost: 38_000,
    researchCategory: 2,
    researchOrder: 22,
    reliability: 14,
  },
  {
    name: 'Observation Tower',
    category: 'gentle',
    capacity: 24,
    cost: 250_000,
    ratings: [420, 140, 80],
    modes: ['Rotation'],
    runningCost: 9_000,
    researchCategory: 1,
    researchOrder: 23,
    reliability: 15,
  },
  {
    name: 'Burger Stall',
    category: 'stall',
    capacity: 1,
    cost: 25_000,
    ratings: [0, 0, 0],
    modes: ['Shop'],
    runningCost: 2_500,
    researchCategory: 5,
    researchOrder: 24,
    reliability: 0,
  },
  {
    name: '3D Cinema',
    category: 'thrill',
    capacity: 20,
    cost: 360_000,
    ratings: [350, 240, 140],
    modes: ['Film: Reef Explorers', 'Film: Thunder Valley', 'Film: Starship Rescue'],
    runningCost: 7_200,
    researchCategory: 3,
    researchOrder: 33,
    reliability: 10,
  },
  {
    name: 'Circus',
    category: 'gentle',
    capacity: 30,
    cost: 320_000,
    ratings: [210, 30, 5],
    modes: ['Circus show'],
    runningCost: 6_400,
    researchCategory: 1,
    researchOrder: 34,
    reliability: 8,
  },
  {
    name: 'Crooked House',
    category: 'gentle',
    capacity: 5,
    cost: 170_000,
    ratings: [215, 62, 34],
    modes: ['Crooked house'],
    runningCost: 3_400,
    researchCategory: 1,
    researchOrder: 35,
    reliability: 0,
  },
  {
    name: 'Flying Saucers',
    category: 'gentle',
    capacity: 12,
    cost: 360_000,
    ratings: [380, 85, 39],
    modes: ['Bumper cars'],
    runningCost: 7_200,
    researchCategory: 1,
    researchOrder: 36,
    reliability: 14,
  },
  {
    name: 'Dodgems',
    category: 'gentle',
    capacity: 12,
    cost: 290_000,
    ratings: [270, 80, 35],
    modes: ['Bumper cars'],
    runningCost: 5_800,
    researchCategory: 1,
    researchOrder: 37,
    reliability: 14,
  },
  {
    name: 'Launched Freefall',
    category: 'thrill',
    capacity: 8,
    cost: 520_000,
    ratings: [450, 720, 450],
    modes: ['Upward launch', 'Downward launch'],
    runningCost: 10_400,
    researchCategory: 3,
    researchOrder: 38,
    reliability: 20,
  },
  {
    name: 'Roto-Drop',
    category: 'thrill',
    capacity: 16,
    cost: 570_000,
    ratings: [420, 640, 640],
    modes: ['Freefall drop'],
    runningCost: 11_400,
    researchCategory: 3,
    researchOrder: 39,
    reliability: 18,
  },
  {
    name: 'Magic Carpet',
    category: 'thrill',
    capacity: 12,
    cost: 260_000,
    ratings: [280, 380, 500],
    modes: ['Swing'],
    runningCost: 5_200,
    researchCategory: 3,
    researchOrder: 40,
    reliability: 12,
  },
  {
    name: 'Motion Simulator',
    category: 'thrill',
    capacity: 8,
    cost: 290_000,
    ratings: [290, 350, 300],
    modes: ['Film: Sky Patrol', 'Film: Canyon Racer'],
    runningCost: 5_800,
    researchCategory: 3,
    researchOrder: 41,
    reliability: 14,
  },
  {
    name: 'Space Rings',
    category: 'gentle',
    capacity: 4,
    cost: 190_000,
    ratings: [150, 210, 650],
    modes: ['Space rings'],
    runningCost: 3_800,
    researchCategory: 1,
    researchOrder: 42,
    reliability: 10,
  },
  {
    name: 'Swinging Inverter Ship',
    category: 'thrill',
    capacity: 12,
    cost: 280_000,
    ratings: [330, 720, 620],
    modes: ['Swing'],
    runningCost: 5_600,
    researchCategory: 3,
    researchOrder: 43,
    reliability: 12,
  },
];

function makeWorld(seed: number): World {
  return new World({ seed, width: 32, height: 32 });
}

function definition(name: string): RideTypeDef | undefined {
  return Object.values(RIDE_CATALOG).find((ride) => ride.name === name);
}

describe('expanded ride catalog', () => {
  it('uses OpenRCT2 guest-generation bonuses and base upkeep for the starter park rides', () => {
    const starter = [
      [RideType.MerryGoRound, 45],
      [RideType.FerrisWheel, 45],
      [RideType.SwingingShip, 35],
      [RideType.Twist, 40],
      [RideType.FoodStall, 15],
      [RideType.DrinkStall, 15],
      [RideType.Toilets, 5],
    ] as const;

    for (const [type, bonus] of starter) {
      const ride = RIDE_CATALOG[type];
      expect(ride.guestGenerationBonus).toBe(bonus);
      expect(ride.runningCostPerFortnightCents).toBe(310);
      if (type === RideType.FoodStall) expect(ride.items).toEqual([ShopItem.Burger]);
      if (type === RideType.DrinkStall) expect(ride.items).toEqual([ShopItem.Drink]);
    }
  });

  it('adds the requested base-game ride families across the build categories', () => {
    const names = Object.values(RIDE_CATALOG).map((ride) => ride.name);
    for (const { name } of CONTRACTS) expect(names).toContain(name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(Object.values(RIDE_CATALOG).map((ride) => ride.category))).toEqual(
      new Set(['transport', 'gentle', 'thrill', 'coaster', 'water', 'stall', 'facility']),
    );
  });

  it.each(CONTRACTS)(
    '$name uses its authored category, capacity, cost, ratings, operating modes and research group',
    (expected) => {
      const def = definition(expected.name);
      expect(def, expected.name).toBeDefined();
      if (!def) return;
      expect(def.category).toBe(expected.category);
      expect(def.capacity).toBe(expected.capacity);
      expect(def.cost).toBe(expected.cost);
      expect([def.baseExcitement, def.baseIntensity, def.baseNausea]).toEqual(expected.ratings);
      expect(def.modes.map(({ name }) => name)).toEqual(expected.modes);
      expect(Number.isInteger(def.unreliability), def.name).toBe(true);
      expect(def.unreliability).toBe(expected.reliability);
      expect(def.runningCostPerFortnightCents).toBe(expected.runningCost);
      expect(def.researchCategory).toBe(expected.researchCategory);
      expect(def.researchOrder).toBe(expected.researchOrder);
      expect(Number.isInteger(def.researchWorkUnits), def.name).toBe(true);
    },
  );

  it('computes the catalog rating output consistently from the selected mode for each type', () => {
    const world = makeWorld(764);
    for (const expected of CONTRACTS) {
      const def = definition(expected.name);
      expect(def, expected.name).toBeDefined();
      if (!def) continue;
      const rideId = createRide(world, def.id, 8, 8);
      const ratings = getRideRatings(world, rideId);
      expect([ratings.excitement, ratings.intensity, ratings.nausea], expected.name).toEqual(
        expected.ratings,
      );
    }
  });

  it('produces stable initial ratings and world hashes for every added ride type', () => {
    const first = makeWorld(764);
    const replay = makeWorld(764);

    for (const expected of CONTRACTS) {
      const def = definition(expected.name);
      expect(def, expected.name).toBeDefined();
      if (!def) continue;
      const rideA = createRide(first, def.id, 8, 8);
      const rideB = createRide(replay, def.id, 8, 8);
      expect(getRideRatings(first, rideA), expected.name).toEqual(getRideRatings(replay, rideB));
    }

    expect(hashWorld(first)).toBe(hashWorld(replay));
  });

  it('provides ride-specific operating modes instead of treating new rides as generic rotation rides', () => {
    const checks: readonly [string, RideMode][] = [
      ['Haunted House', RideMode.HauntedHouse],
      ['Spiral Slide', RideMode.SpiralSlideSingle],
      ['Go-Karts', RideMode.Race],
      ['Log Flume', RideMode.BoatHire],
    ];
    for (const [name, mode] of checks) {
      const def = definition(name);
      expect(def, name).toBeDefined();
      if (def)
        expect(
          def.modes.map(({ mode: rideMode }) => rideMode),
          name,
        ).toContain(mode);
    }
  });

  it('charges each added ride its authored fortnightly running cost while open', () => {
    for (const expected of CONTRACTS) {
      const def = definition(expected.name);
      expect(def, expected.name).toBeDefined();
      if (!def) continue;
      const world = makeWorld(9);
      const rideId = createRide(world, def.id, 8, 8);
      world.rides.cols.state[world.rides.idToSlot[rideId]] = RideState.Open;
      parkInputsSystem.update(world);
      expect(world.economy.inputs.rideUpkeepPerFortnight, expected.name).toBe(expected.runningCost);
    }
  });
});
