import { VehicleKind } from '../../vehicles/vehicle-kind';
import { RideType } from './ids';
import { RideMode, modeDef } from '../ride-modes';
import { RCT2_COORDINATE_WORLD } from '../../map/occupancy-constants';
import { PieceId } from '../../track/catalog';
import { GRADED_GUIDEWAY, LEVEL_GUIDEWAY, districtTrackRide } from './district-track';
import { CUT_OUT_AND_BRAKES, addedRide } from './shared';
import type { RideTypeDef } from './shared';

export const HIRE_BOAT_MODES = [
  modeDef(RideMode.HireRowboat, 'Rowboat'),
  modeDef(RideMode.HirePedalBoat, 'Pedal boat'),
  modeDef(RideMode.HireCanoe, 'Canoe'),
  modeDef(RideMode.HireKayak, 'Kayak'),
  modeDef(RideMode.HireSailboat, 'Sailboat'),
  modeDef(RideMode.HireElectricLaunch, 'Electric launch'),
] as const;

export const WATER_RIDES = {
  [RideType.LogFlume]: addedRide(
    RideType.LogFlume,
    'Log Flume',
    'water',
    132_000,
    20,
    [620, 420, 320],
    [
      modeDef(RideMode.ContinuousCircuit, 'Continuous circuit'),
      modeDef(RideMode.BoatHire, 'Boat hire'),
    ],
    30_000,
    4,
    16,
    15,
    {
      breakdowns: CUT_OUT_AND_BRAKES,
      usesTrack: true,
      trackRules: { waterCurrent: true },
      trackClearanceWorld: 24 * RCT2_COORDINATE_WORLD,
      allowedPieces: [0, 1, 2, 3, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 66],
      maxLevel: 24,
    },
  ),
  [RideType.RiverRapids]: addedRide(
    RideType.RiverRapids,
    'River Rapids',
    'water',
    155_000,
    36,
    [680, 500, 480],
    [modeDef(RideMode.ContinuousCircuit, 'Continuous circuit')],
    24_000,
    4,
    17,
    16,
    {
      breakdowns: CUT_OUT_AND_BRAKES,
      usesTrack: true,
      trackRules: { waterCurrent: true, vehicle: VehicleKind.Raft },
      trackClearanceWorld: 32 * RCT2_COORDINATE_WORLD,
      allowedPieces: [0, 1, 2, 3, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 66],
      maxLevel: 16,
    },
  ),
  [RideType.HarborBoatHire]: districtTrackRide(
    RideType.HarborBoatHire,
    'Harbor Boat Hire',
    'water',
    68_000,
    2,
    [335, 70, 25],
    {
      allowedPieces: [PieceId.harborDock, PieceId.Flat, PieceId.SmallLeft, PieceId.SmallRight],
      driveSpeedQ8: 760,
      course: 'hire',
    },
    34,
    { modes: HIRE_BOAT_MODES },
  ),
  [RideType.SpiralCreekDinghies]: districtTrackRide(
    RideType.SpiralCreekDinghies,
    'Spiral Creek Dinghies',
    'water',
    121_000,
    2,
    [455, 250, 150],
    {
      allowedPieces: [...GRADED_GUIDEWAY, PieceId.WaterSplashDrop],
      waterCurrent: true,
      vehicle: VehicleKind.Dinghy,
    },
    50,
  ),
  [RideType.MeadowRafts]: districtTrackRide(
    RideType.MeadowRafts,
    'Meadow Rafts',
    'water',
    86_000,
    4,
    [320, 105, 60],
    { allowedPieces: GRADED_GUIDEWAY, waterCurrent: true, vehicle: VehicleKind.Raft },
    45,
  ),
  [RideType.BreakwaterSplashBoats]: districtTrackRide(
    RideType.BreakwaterSplashBoats,
    'Breakwater Splash Boats',
    'water',
    188_000,
    12,
    [560, 330, 210],
    { allowedPieces: [...GRADED_GUIDEWAY, PieceId.WaterSplashDrop], waterCurrent: true },
    75,
  ),
  [RideType.GlassfinSubmarines]: districtTrackRide(
    RideType.GlassfinSubmarines,
    'Glassfin Submarines',
    'water',
    176_000,
    8,
    [390, 100, 45],
    { allowedPieces: LEVEL_GUIDEWAY, driveSpeedQ8: 710, course: 'submarine' },
    55,
  ),
} satisfies Partial<Record<RideType, RideTypeDef>>;
