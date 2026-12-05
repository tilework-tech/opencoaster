import { RideType } from './ids';
import { PieceId } from '../../track/catalog';
import type { RatingProfile } from '../../vehicles/vehicle-ratings';
import { RCT2_COORDINATE_WORLD } from '../../map/occupancy-constants';
import { kmhToSpeedQ8 } from '../../vehicles/speed-units';
import { INSPECTION_INTERVAL_TICKS, COASTER_BREAKDOWNS, TRACK_MODES, addedRide } from './shared';
import { RideMode, modeDef } from '../ride-modes';
import type { RideTypeDef, TrackRules } from './shared';
import { VehicleKind } from '../../vehicles/vehicle-kind';

const JUNIOR_PIECES = [0, 1, 2, 3, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 34, 35];
const SLOPED_CURVE_PIECES = Array.from({ length: 24 }, (_, index) => 67 + index);
const WILD_MOUSE_PIECES = [
  ...JUNIOR_PIECES,
  4,
  5,
  10,
  11,
  12,
  13,
  20,
  21,
  22,
  23,
  24,
  25,
  26,
  27,
  28,
  29,
  30,
  31,
  38,
  39,
  40,
  41,
  42,
  43,
  44,
  45,
  46,
  47,
  48,
  49,
  50,
  51,
  52,
  53,
  54,
  55,
  56,
  57,
  58,
  59,
  60,
  61,
  62,
  63,
  64,
  65,
  ...SLOPED_CURVE_PIECES,
];

const COMPACT_CIRCUIT = [
  PieceId.Station,
  PieceId.Flat,
  PieceId.Up25,
  PieceId.Down25,
  PieceId.FlatToUp25,
  PieceId.Up25ToFlat,
  PieceId.FlatToDown25,
  PieceId.Down25ToFlat,
  PieceId.SmallLeft,
  PieceId.SmallRight,
];
const MEDIUM_TURNS = [PieceId.MediumLeft, PieceId.MediumRight];
const LARGE_TURNS = [PieceId.LargeLeft, PieceId.LargeRight];
const S_BENDS = [PieceId.SBendLeft, PieceId.SBendRight];
const STEEP = [
  PieceId.Up60,
  PieceId.Down60,
  PieceId.Up25ToUp60,
  PieceId.Up60ToUp25,
  PieceId.Down25ToDown60,
  PieceId.Down60ToDown25,
];
const SMALL_HELICES = [
  PieceId.SmallHelixLeftDown,
  PieceId.SmallHelixRightDown,
  PieceId.SmallHelixLeftUp,
  PieceId.SmallHelixRightUp,
];
const LARGE_HELICES = [
  PieceId.LargeHelixLeftDown,
  PieceId.LargeHelixRightDown,
  PieceId.LargeHelixLeftUp,
  PieceId.LargeHelixRightUp,
];
const BANKED = [
  PieceId.FlatToLeftBank,
  PieceId.LeftBankToFlat,
  PieceId.FlatToRightBank,
  PieceId.RightBankToFlat,
  PieceId.LeftBank,
  PieceId.RightBank,
  PieceId.SmallLeftBanked,
  PieceId.SmallRightBanked,
  PieceId.MediumLeftBanked,
  PieceId.MediumRightBanked,
  PieceId.LargeLeftBanked,
  PieceId.LargeRightBanked,
];
const BANKED_CIRCUIT = [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...LARGE_TURNS, ...BANKED];

const DIAGONAL_COASTERS = new Set([
  RideType.CopperCoil,
  RideType.IronVortex,
  RideType.SkylineFlyer,
  RideType.Cloudbreaker,
  RideType.HorizonGiant,
  RideType.NightTalon,
  RideType.TimberSwitchback,
  RideType.TimberTurnabout,
  RideType.MaglineLoop,
]);

function batchCoaster(
  id: RideType,
  name: string,
  tuning: {
    cost: number;
    capacity: number;
    unreliability: number;
    researchOrder: number;
    researchWorkUnits: number;
    base: RatingProfile['base'];
    multiplierPercent: RatingProfile['multiplierPercent'];
    requirements: NonNullable<RatingProfile['requirements']>;
    rules: Pick<TrackRules, 'maxLevel'> & Partial<TrackRules>;
    modes?: RideTypeDef['modes'];
    allowsWater?: boolean;
    guestGenerationBonus: number;
    limitedAirTime?: boolean;
  },
): RideTypeDef {
  const { base, multiplierPercent, requirements, limitedAirTime } = tuning;
  return {
    id,
    name,
    category: 'coaster',
    cost: tuning.cost,
    footprint: [],
    usesTrack: true,
    trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
    capacity: tuning.capacity,
    loadTicks: 120,
    runTicks: 1,
    unloadTicks: 80,
    baseExcitement: base.excitement,
    baseIntensity: base.intensity,
    baseNausea: base.nausea,
    valueWeights: [51, 32, 10],
    modes: tuning.modes ?? TRACK_MODES,
    allowsWater: tuning.allowsWater,
    guestGenerationBonus: tuning.guestGenerationBonus,
    unreliability: tuning.unreliability,
    breakdowns: COASTER_BREAKDOWNS,
    defaultPriceCents: 0,
    inspectionIntervalTicks: INSPECTION_INTERVAL_TICKS,
    researchOrder: tuning.researchOrder,
    researchWorkUnits: tuning.researchWorkUnits,
    trackRules: {
      steepSlopes: false,
      inversions: false,
      launch: false,
      crashable: true,
      unattachedCars: false,
      diagonal: DIAGONAL_COASTERS.has(id),
      ...tuning.rules,
    },
    ratingProfile: { base, multiplierPercent, requirements, limitedAirTime },
  };
}

const VERTICAL = [
  PieceId.Up60ToUp90,
  PieceId.Up90,
  PieceId.Up90ToUp60,
  PieceId.Down60ToDown90,
  PieceId.Down90,
  PieceId.Down90ToDown60,
];
const LOOPS = [PieceId.VerticalLoopLeft, PieceId.VerticalLoopRight];
const CORKSCREWS = [PieceId.CorkscrewLeft, PieceId.CorkscrewRight];
const HALF_LOOPS = [PieceId.HalfLoopUp, PieceId.HalfLoopDown, PieceId.InvertedFlat];
const QUARTER_LOOPS = [PieceId.QuarterLoopUp, PieceId.QuarterLoopDown, PieceId.InvertedFlat];
const TWISTS = [
  PieceId.TwistLeftToInverted,
  PieceId.TwistRightToInverted,
  PieceId.TwistLeftFromInverted,
  PieceId.TwistRightFromInverted,
  PieceId.InvertedFlat,
];
const BARREL_ROLLS = [
  PieceId.BarrelRollLeftToInverted,
  PieceId.BarrelRollRightToInverted,
  PieceId.BarrelRollLeftFromInverted,
  PieceId.BarrelRollRightFromInverted,
  PieceId.InvertedFlat,
];
const HEARTLINE_ROLLS = [PieceId.HeartlineRollLeft, PieceId.HeartlineRollRight];
const STEEL_CIRCUIT = [...BANKED_CIRCUIT, ...STEEP, ...S_BENDS, PieceId.OnRidePhoto];
const FAST_CIRCUIT = [...STEEL_CIRCUIT, ...LARGE_HELICES, ...VERTICAL];
const SPIKE = [
  ...COMPACT_CIRCUIT.filter((piece) => piece !== PieceId.SmallLeft && piece !== PieceId.SmallRight),
  ...STEEP,
  ...VERTICAL,
];

const SHUTTLE = modeDef(RideMode.Shuttle, 'Shuttle');
const STEEP_RULES = { steepSlopes: true };
const VERTICAL_RULES = { ...STEEP_RULES, verticalSlopes: true };
const INVERTING_RULES = { ...STEEP_RULES, inversions: true };
const VERTICAL_INVERTING_RULES = { ...VERTICAL_RULES, inversions: true };
const HANGING_RULES = { vehicle: VehicleKind.Inverted };
const SWINGING_RULES = { vehicle: VehicleKind.Swinging };
const FLYING_RULES = { ...INVERTING_RULES, vehicle: VehicleKind.Flying };
const SPIKE_RULES = { ...VERTICAL_RULES, launch: true };

interface CoasterTuning {
  cost: number;
  capacity: number;
  /** Excitement, intensity and nausea in hundredths. */
  ratings: readonly [number, number, number];
  /** Excitement, intensity and nausea multipliers as percentages. */
  multipliers: readonly [number, number, number];
  guestBonus: number;
  maxLevel: number;
  pieces: readonly number[];
  rules?: Partial<TrackRules>;
  requirements?: RatingProfile['requirements'];
  modes?: RideTypeDef['modes'];
  allowsWater?: boolean;
}

/** Build costs, guest bonuses and rating profiles are tuned for OpenCoaster. */
function batchTwoCoaster(id: RideType, name: string, tuning: CoasterTuning): RideTypeDef {
  const [excitement, intensity, nausea] = tuning.ratings;
  const [excitementPercent, intensityPercent, nauseaPercent] = tuning.multipliers;
  const researchOrder = 42 + id - RideType.IronVortex;
  return batchCoaster(id, name, {
    cost: tuning.cost,
    capacity: tuning.capacity,
    unreliability: 16 + Math.floor(intensity / 40),
    researchOrder,
    researchWorkUnits: 280 + Math.floor(tuning.cost / 1_200),
    guestGenerationBonus: tuning.guestBonus,
    base: { excitement, intensity, nausea },
    multiplierPercent: {
      excitement: excitementPercent,
      intensity: intensityPercent,
      nausea: nauseaPercent,
    },
    requirements: tuning.requirements ?? { minLength: 1024, minDropCount: 1 },
    rules: { maxLevel: tuning.maxLevel, allowedPieces: tuning.pieces, ...tuning.rules },
    modes: tuning.modes,
    allowsWater: tuning.allowsWater,
  });
}

export const COASTER_RIDES = {
  [RideType.WoodenCoaster]: {
    id: RideType.WoodenCoaster,
    name: 'Wooden Coaster',
    category: 'coaster',
    cost: 300_000,
    footprint: [],
    usesTrack: true,
    trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
    capacity: 12,
    loadTicks: 120,
    runTicks: 1,
    unloadTicks: 80,
    baseExcitement: 120,
    baseIntensity: 60,
    baseNausea: 30,
    valueWeights: [51, 32, 10],
    modes: TRACK_MODES,
    unreliability: 19,
    breakdowns: COASTER_BREAKDOWNS,
    defaultPriceCents: 0,
    inspectionIntervalTicks: INSPECTION_INTERVAL_TICKS,
    trackRules: {
      maxLevel: 40,
      diagonal: true,
      steepSlopes: false,
      inversions: false,
      launch: false,
      crashable: true,
      unattachedCars: true,
      reverser: true,
    },
    ratingProfile: {
      base: { excitement: 120, intensity: 60, nausea: 30 },
      multiplierPercent: { excitement: 100, intensity: 100, nausea: 100 },
      requirements: {
        minLength: 1024,
        minDropHeight: 128,
        minMaxSpeedQ8: kmhToSpeedQ8(30),
        minDropCount: 1,
      },
    },
  },
  [RideType.SteelLoopingCoaster]: {
    id: RideType.SteelLoopingCoaster,
    name: 'Steel Looping Coaster',
    category: 'coaster',
    cost: 450_000,
    footprint: [],
    usesTrack: true,
    trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
    capacity: 16,
    loadTicks: 120,
    runTicks: 1,
    unloadTicks: 80,
    baseExcitement: 160,
    baseIntensity: 90,
    baseNausea: 45,
    valueWeights: [51, 32, 10],
    modes: [...TRACK_MODES, modeDef(RideMode.Shuttle, 'Shuttle')],
    unreliability: 15,
    breakdowns: COASTER_BREAKDOWNS,
    defaultPriceCents: 0,
    inspectionIntervalTicks: INSPECTION_INTERVAL_TICKS,
    trackRules: {
      maxLevel: 80,
      diagonal: true,
      steepSlopes: true,
      inversions: true,
      launch: true,
      crashable: true,
      unattachedCars: false,
      verticalSlopes: true,
    },
    ratingProfile: {
      base: { excitement: 160, intensity: 90, nausea: 45 },
      multiplierPercent: { excitement: 110, intensity: 105, nausea: 100 },
      requirements: {
        minLength: 1536,
        minDropHeight: 192,
        minMaxSpeedQ8: kmhToSpeedQ8(40),
        minDropCount: 1,
      },
    },
  },
  [RideType.JuniorRollerCoaster]: addedRide(
    RideType.JuniorRollerCoaster,
    'Junior Roller Coaster',
    'coaster',
    132_000,
    8,
    [120, 60, 30],
    TRACK_MODES,
    26_000,
    2,
    21,
    13,
    {
      breakdowns: COASTER_BREAKDOWNS,
      usesTrack: true,
      maxLevel: 65,
      allowedPieces: JUNIOR_PIECES,
      trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
    },
  ),
  [RideType.WildMouseCoaster]: addedRide(
    RideType.WildMouseCoaster,
    'Wild Mouse Coaster',
    'coaster',
    190_000,
    16,
    [150, 80, 60],
    TRACK_MODES,
    38_000,
    2,
    22,
    14,
    {
      breakdowns: COASTER_BREAKDOWNS,
      usesTrack: true,
      maxLevel: 68,
      steep: true,
      allowedPieces: WILD_MOUSE_PIECES,
      trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
    },
  ),
  [RideType.CopperCoil]: batchCoaster(RideType.CopperCoil, 'Copper Coil', {
    cost: 410_000,
    guestGenerationBonus: 85,
    capacity: 16,
    unreliability: 17,
    researchOrder: 33,
    researchWorkUnits: 560,
    base: { excitement: 170, intensity: 100, nausea: 58 },
    multiplierPercent: { excitement: 112, intensity: 104, nausea: 104 },
    requirements: { minLength: 1536, minMaxSpeedQ8: kmhToSpeedQ8(34), minInversions: 1 },
    rules: {
      maxLevel: 72,
      steepSlopes: true,
      inversions: true,
      allowedPieces: [
        ...BANKED_CIRCUIT,
        ...STEEP,
        ...S_BENDS,
        PieceId.CorkscrewLeft,
        PieceId.CorkscrewRight,
      ],
    },
  }),
  [RideType.QuarryRunner]: batchCoaster(RideType.QuarryRunner, 'Quarry Runner', {
    cost: 245_000,
    guestGenerationBonus: 65,
    capacity: 12,
    unreliability: 16,
    researchOrder: 34,
    researchWorkUnits: 390,
    base: { excitement: 148, intensity: 65, nausea: 36 },
    multiplierPercent: { excitement: 107, intensity: 93, nausea: 94 },
    requirements: { minLength: 1024, minDropHeight: 64, minDropCount: 1 },
    rules: { maxLevel: 52, allowedPieces: [...BANKED_CIRCUIT, ...S_BENDS, ...SMALL_HELICES] },
  }),
  [RideType.SpiralSummit]: batchCoaster(RideType.SpiralSummit, 'Spiral Summit', {
    cost: 345_000,
    guestGenerationBonus: 80,
    capacity: 12,
    unreliability: 18,
    researchOrder: 35,
    researchWorkUnits: 495,
    base: { excitement: 162, intensity: 92, nausea: 64 },
    multiplierPercent: { excitement: 109, intensity: 101, nausea: 116 },
    requirements: { minLength: 1536, minDropCount: 1 },
    rules: { maxLevel: 68, allowedPieces: [...BANKED_CIRCUIT, ...SMALL_HELICES, ...LARGE_HELICES] },
  }),
  [RideType.SaddleSprint]: batchCoaster(RideType.SaddleSprint, 'Saddle Sprint', {
    cost: 207_000,
    guestGenerationBonus: 60,
    capacity: 6,
    unreliability: 15,
    researchOrder: 36,
    researchWorkUnits: 430,
    base: { excitement: 141, intensity: 70, nausea: 35 },
    multiplierPercent: { excitement: 103, intensity: 99, nausea: 96 },
    requirements: { minLength: 896, minDropCount: 1 },
    rules: { maxLevel: 38, allowedPieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...S_BENDS] },
  }),
  [RideType.SkylineFlyer]: batchCoaster(RideType.SkylineFlyer, 'Skyline Flyer', {
    cost: 540_000,
    guestGenerationBonus: 100,
    capacity: 20,
    unreliability: 15,
    researchOrder: 37,
    researchWorkUnits: 705,
    base: { excitement: 195, intensity: 110, nausea: 42 },
    multiplierPercent: { excitement: 120, intensity: 114, nausea: 96 },
    requirements: { minLength: 3072, minDropHeight: 256, minMaxSpeedQ8: kmhToSpeedQ8(48) },
    rules: {
      maxLevel: 96,
      steepSlopes: true,
      allowedPieces: [...BANKED_CIRCUIT, ...STEEP, ...LARGE_HELICES],
    },
  }),
  [RideType.TimberSwitchback]: batchCoaster(RideType.TimberSwitchback, 'Timber Switchback', {
    cost: 179_000,
    guestGenerationBonus: 55,
    capacity: 4,
    unreliability: 21,
    researchOrder: 38,
    researchWorkUnits: 355,
    base: { excitement: 155, intensity: 85, nausea: 47 },
    multiplierPercent: { excitement: 109, intensity: 108, nausea: 104 },
    requirements: { minLength: 768, minDropHeight: 64, minDropCount: 1 },
    rules: { maxLevel: 35, steepSlopes: true, allowedPieces: [...COMPACT_CIRCUIT, ...STEEP] },
  }),
  [RideType.WhirlpoolTubs]: batchCoaster(RideType.WhirlpoolTubs, 'Whirlpool Tubs', {
    cost: 166_000,
    guestGenerationBonus: 55,
    capacity: 8,
    unreliability: 20,
    researchOrder: 39,
    researchWorkUnits: 350,
    base: { excitement: 122, intensity: 54, nausea: 61 },
    multiplierPercent: { excitement: 102, intensity: 91, nausea: 112 },
    requirements: { minLength: 768, minDropCount: 1 },
    rules: {
      maxLevel: 31,
      vehicle: VehicleKind.Tub,
      allowedPieces: [...COMPACT_CIRCUIT, ...S_BENDS],
    },
  }),
  [RideType.BoardwalkDipper]: batchCoaster(RideType.BoardwalkDipper, 'Boardwalk Dipper', {
    cost: 212_000,
    guestGenerationBonus: 60,
    capacity: 8,
    unreliability: 22,
    researchOrder: 40,
    researchWorkUnits: 400,
    base: { excitement: 133, intensity: 72, nausea: 32 },
    multiplierPercent: { excitement: 101, intensity: 98, nausea: 94 },
    requirements: { minLength: 1024, minDropHeight: 64, minDropCount: 1 },
    rules: {
      maxLevel: 33,
      unattachedCars: true,
      allowedPieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...LARGE_TURNS],
    },
    limitedAirTime: true,
  }),
  [RideType.AlpineSled]: batchCoaster(RideType.AlpineSled, 'Alpine Sled', {
    cost: 265_000,
    guestGenerationBonus: 65,
    capacity: 8,
    unreliability: 19,
    researchOrder: 41,
    researchWorkUnits: 470,
    base: { excitement: 151, intensity: 79, nausea: 48 },
    multiplierPercent: { excitement: 107, intensity: 107, nausea: 102 },
    requirements: { minLength: 1280, minDropHeight: 64, minDropCount: 1 },
    rules: {
      maxLevel: 47,
      vehicle: VehicleKind.Bobsled,
      allowedPieces: [...BANKED_CIRCUIT, ...S_BENDS],
    },
  }),
  [RideType.IronVortex]: batchTwoCoaster(RideType.IronVortex, 'Iron Vortex', {
    cost: 565_000,
    capacity: 20,
    ratings: [197, 112, 54],
    multipliers: [114, 108, 104],
    guestBonus: 110,
    maxLevel: 92,
    pieces: [...FAST_CIRCUIT, ...LOOPS, ...CORKSCREWS, ...HALF_LOOPS, ...QUARTER_LOOPS, ...TWISTS],
    rules: VERTICAL_INVERTING_RULES,
    requirements: { minLength: 2048, minInversions: 1 },
  }),
  [RideType.Cloudbreaker]: batchTwoCoaster(RideType.Cloudbreaker, 'Cloudbreaker', {
    cost: 610_000,
    capacity: 24,
    ratings: [208, 111, 45],
    multipliers: [120, 109, 96],
    guestBonus: 115,
    maxLevel: 106,
    pieces: [...FAST_CIRCUIT, ...SLOPED_CURVE_PIECES],
    rules: VERTICAL_RULES,
    requirements: { minLength: 3072, minDropHeight: 320, minMaxSpeedQ8: kmhToSpeedQ8(55) },
  }),
  [RideType.HorizonGiant]: batchTwoCoaster(RideType.HorizonGiant, 'Horizon Giant', {
    cost: 735_000,
    capacity: 24,
    ratings: [225, 122, 49],
    multipliers: [123, 111, 99],
    guestBonus: 120,
    maxLevel: 120,
    pieces: FAST_CIRCUIT,
    rules: { ...VERTICAL_RULES, cableLift: true },
    requirements: { minLength: 4096, minDropHeight: 448, minMaxSpeedQ8: kmhToSpeedQ8(65) },
  }),
  [RideType.CliffPlunge]: batchTwoCoaster(RideType.CliffPlunge, 'Cliff Plunge', {
    cost: 560_000,
    capacity: 18,
    ratings: [200, 145, 62],
    multipliers: [116, 119, 105],
    guestBonus: 96,
    maxLevel: 94,
    pieces: [...STEEL_CIRCUIT, ...VERTICAL, ...HALF_LOOPS, ...TWISTS],
    rules: VERTICAL_INVERTING_RULES,
    requirements: { minLength: 1536, minDropHeight: 256 },
  }),
  [RideType.Highstep]: batchTwoCoaster(RideType.Highstep, 'Highstep', {
    cost: 420_000,
    capacity: 16,
    ratings: [169, 118, 67],
    multipliers: [105, 113, 107],
    guestBonus: 86,
    maxLevel: 69,
    pieces: [...STEEL_CIRCUIT, ...LOOPS, ...CORKSCREWS],
    rules: INVERTING_RULES,
    requirements: { minLength: 1536, minDropCount: 1 },
  }),
  [RideType.NightTalon]: batchTwoCoaster(RideType.NightTalon, 'Night Talon', {
    cost: 605_000,
    capacity: 20,
    ratings: [202, 132, 71],
    multipliers: [113, 118, 112],
    guestBonus: 102,
    maxLevel: 89,
    pieces: [...FAST_CIRCUIT, ...LOOPS, ...HALF_LOOPS, ...QUARTER_LOOPS, ...TWISTS, ...CORKSCREWS],
    rules: { ...VERTICAL_INVERTING_RULES, ...HANGING_RULES },
    requirements: { minLength: 1792, minInversions: 1 },
  }),
  [RideType.CanopySwing]: batchTwoCoaster(RideType.CanopySwing, 'Canopy Swing', {
    cost: 390_000,
    capacity: 16,
    ratings: [172, 90, 56],
    multipliers: [110, 102, 107],
    guestBonus: 84,
    maxLevel: 70,
    pieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...LARGE_TURNS, ...STEEP, ...S_BENDS],
    rules: { ...STEEP_RULES, ...SWINGING_RULES },
  }),
  [RideType.LanternGliders]: batchTwoCoaster(RideType.LanternGliders, 'Lantern Gliders', {
    cost: 215_000,
    capacity: 8,
    ratings: [139, 60, 40],
    multipliers: [99, 94, 96],
    guestBonus: 49,
    maxLevel: 42,
    pieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...S_BENDS],
    rules: SWINGING_RULES,
  }),
  [RideType.Crosswind]: batchTwoCoaster(RideType.Crosswind, 'Crosswind', {
    cost: 365_000,
    capacity: 12,
    ratings: [169, 122, 67],
    multipliers: [108, 114, 108],
    guestBonus: 77,
    maxLevel: 65,
    pieces: [...STEEL_CIRCUIT, ...VERTICAL, ...LOOPS, ...HALF_LOOPS, ...CORKSCREWS],
    rules: { ...VERTICAL_INVERTING_RULES, ...HANGING_RULES, launch: true },
    modes: [...TRACK_MODES, SHUTTLE],
  }),
  [RideType.KiteSwitchback]: batchTwoCoaster(RideType.KiteSwitchback, 'Kite Switchback', {
    cost: 224_000,
    capacity: 8,
    ratings: [151, 87, 66],
    multipliers: [104, 111, 113],
    guestBonus: 54,
    maxLevel: 42,
    pieces: [...COMPACT_CIRCUIT, ...STEEP],
    rules: { ...STEEP_RULES, ...HANGING_RULES },
  }),
  [RideType.RailPulse]: batchTwoCoaster(RideType.RailPulse, 'Rail Pulse', {
    cost: 475_000,
    capacity: 12,
    ratings: [189, 131, 62],
    multipliers: [112, 115, 107],
    guestBonus: 74,
    maxLevel: 88,
    pieces: SPIKE,
    rules: { ...SPIKE_RULES, ...HANGING_RULES },
    modes: [SHUTTLE],
    requirements: { minLength: 1024, minMaxSpeedQ8: kmhToSpeedQ8(40) },
  }),
  [RideType.SunrayFlight]: batchTwoCoaster(RideType.SunrayFlight, 'Sunray Flight', {
    cost: 588_000,
    capacity: 16,
    ratings: [212, 122, 67],
    multipliers: [117, 111, 108],
    guestBonus: 100,
    maxLevel: 78,
    pieces: [...STEEL_CIRCUIT, ...HALF_LOOPS, ...TWISTS, ...LARGE_HELICES],
    rules: FLYING_RULES,
    requirements: { minLength: 1536, minInversions: 1 },
  }),
  [RideType.StarboardGlide]: batchTwoCoaster(RideType.StarboardGlide, 'Starboard Glide', {
    cost: 492_000,
    capacity: 16,
    ratings: [182, 115, 71],
    multipliers: [110, 110, 112],
    guestBonus: 91,
    maxLevel: 73,
    pieces: [...STEEL_CIRCUIT, ...HALF_LOOPS, ...BARREL_ROLLS, ...CORKSCREWS],
    rules: FLYING_RULES,
    requirements: { minLength: 1280, minInversions: 1 },
  }),
  [RideType.AxisShift]: batchTwoCoaster(RideType.AxisShift, 'Axis Shift', {
    cost: 677_000,
    capacity: 20,
    ratings: [211, 153, 92],
    multipliers: [119, 125, 122],
    guestBonus: 106,
    maxLevel: 88,
    pieces: [...FAST_CIRCUIT, ...HALF_LOOPS, ...QUARTER_LOOPS, ...HEARTLINE_ROLLS, ...BARREL_ROLLS],
    rules: VERTICAL_INVERTING_RULES,
    requirements: { minLength: 1792, minInversions: 1 },
  }),
  [RideType.RibbonRoll]: batchTwoCoaster(RideType.RibbonRoll, 'Ribbon Roll', {
    cost: 314_000,
    capacity: 8,
    ratings: [170, 102, 70],
    multipliers: [108, 110, 116],
    guestBonus: 69,
    maxLevel: 50,
    pieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...HEARTLINE_ROLLS],
    rules: { inversions: true },
    requirements: { minLength: 1024, minInversions: 1 },
  }),
  [RideType.PinwheelDash]: batchTwoCoaster(RideType.PinwheelDash, 'Pinwheel Dash', {
    cost: 248_000,
    capacity: 8,
    ratings: [155, 88, 84],
    multipliers: [104, 107, 123],
    guestBonus: 61,
    maxLevel: 45,
    pieces: [...COMPACT_CIRCUIT, ...STEEP, ...S_BENDS],
    rules: { ...STEEP_RULES, vehicle: VehicleKind.Spinning },
  }),
  [RideType.TimberTurnabout]: batchTwoCoaster(RideType.TimberTurnabout, 'Timber Turnabout', {
    cost: 296_000,
    capacity: 12,
    ratings: [161, 90, 58],
    multipliers: [105, 105, 106],
    guestBonus: 68,
    maxLevel: 44,
    pieces: [...BANKED_CIRCUIT, ...SMALL_HELICES, PieceId.Reverser],
    rules: { reverser: true },
  }),
  [RideType.EstuaryRun]: batchTwoCoaster(RideType.EstuaryRun, 'Estuary Run', {
    cost: 364_000,
    capacity: 12,
    ratings: [177, 79, 44],
    multipliers: [109, 96, 94],
    guestBonus: 65,
    maxLevel: 54,
    allowsWater: true,
    pieces: [...BANKED_CIRCUIT, ...STEEP, ...S_BENDS, PieceId.WaterSplashDrop, PieceId.OnRidePhoto],
    rules: STEEP_RULES,
  }),
  [RideType.PocketSled]: batchTwoCoaster(RideType.PocketSled, 'Pocket Sled', {
    cost: 198_000,
    capacity: 8,
    ratings: [135, 66, 34],
    multipliers: [97, 97, 96],
    guestBonus: 51,
    maxLevel: 37,
    pieces: [...COMPACT_CIRCUIT, ...MEDIUM_TURNS, ...STEEP],
    rules: STEEP_RULES,
  }),
  [RideType.MaglineLoop]: batchTwoCoaster(RideType.MaglineLoop, 'Magline Loop', {
    cost: 434_000,
    capacity: 16,
    ratings: [188, 124, 63],
    multipliers: [109, 116, 108],
    guestBonus: 68,
    maxLevel: 70,
    pieces: [...STEEL_CIRCUIT, ...VERTICAL, ...LOOPS, ...HALF_LOOPS, ...CORKSCREWS],
    rules: { ...VERTICAL_INVERTING_RULES, launch: true },
    modes: [...TRACK_MODES, SHUTTLE],
    requirements: { minLength: 1280, minInversions: 1 },
  }),
  [RideType.PressureSpike]: batchTwoCoaster(RideType.PressureSpike, 'Pressure Spike', {
    cost: 510_000,
    capacity: 12,
    ratings: [206, 141, 64],
    multipliers: [116, 122, 109],
    guestBonus: 72,
    maxLevel: 102,
    pieces: [...FAST_CIRCUIT, ...SLOPED_CURVE_PIECES],
    rules: SPIKE_RULES,
    requirements: { minLength: 1536, minDropHeight: 320, minMaxSpeedQ8: kmhToSpeedQ8(55) },
  }),
  [RideType.EchoDrop]: batchTwoCoaster(RideType.EchoDrop, 'Echo Drop', {
    cost: 388_000,
    capacity: 12,
    ratings: [186, 136, 65],
    multipliers: [110, 120, 111],
    guestBonus: 66,
    maxLevel: 92,
    pieces: SPIKE,
    rules: SPIKE_RULES,
    modes: [SHUTTLE],
    requirements: { minLength: 1024, minMaxSpeedQ8: kmhToSpeedQ8(40) },
  }),
} satisfies Partial<Record<RideType, RideTypeDef>>;
