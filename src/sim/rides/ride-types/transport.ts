import { RideType } from './ids';
import { RideMode, modeDef } from '../ride-modes';
import { PieceId, TRANSPORT_PIECES } from '../../track/catalog';
import { LIFT_RISE_WORLD } from '../../track/pieces/water-transport';
import { GRADED_GUIDEWAY, districtTrackRide } from './district-track';
import { Z_STEP } from '../../core/constants';
import { RCT2_COORDINATE_WORLD } from '../../map/occupancy-constants';
import {
  CUT_OUT_ONLY,
  CUT_OUT_AND_VEHICLE,
  DOORED_TRANSPORT_BREAKDOWNS,
  COASTER_MODES,
  addedRide,
} from './shared';
import type { RideTypeDef } from './shared';

export const TRANSPORT_RIDES = {
  [RideType.MiniatureRailway]: addedRide(
    RideType.MiniatureRailway,
    'Miniature Railway',
    'transport',
    450_000,
    16,
    [450, 180, 80],
    COASTER_MODES,
    24_000,
    0,
    18,
    11,
    {
      breakdowns: CUT_OUT_AND_VEHICLE,
      usesTrack: true,
      trackClearanceWorld: 32 * RCT2_COORDINATE_WORLD,
      maxLevel: 30,
      allowedPieces: TRANSPORT_PIECES.map(({ id }) => id),
    },
  ),
  [RideType.Monorail]: addedRide(
    RideType.Monorail,
    'Monorail',
    'transport',
    800_000,
    24,
    [520, 220, 100],
    [
      modeDef(RideMode.ContinuousCircuit, 'Continuous circuit'),
      modeDef(RideMode.Shuttle, 'Shuttle'),
    ],
    40_000,
    0,
    19,
    14,
    {
      breakdowns: DOORED_TRANSPORT_BREAKDOWNS,
      usesTrack: true,
      trackClearanceWorld: 32 * RCT2_COORDINATE_WORLD,
      maxLevel: 50,
      allowedPieces: TRANSPORT_PIECES.map(({ id }) => id),
    },
  ),
  [RideType.Chairlift]: addedRide(
    RideType.Chairlift,
    'Chairlift',
    'transport',
    500_000,
    40,
    [500, 120, 50],
    [modeDef(RideMode.StationToStation, 'Station to station')],
    25_000,
    0,
    20,
    14,
    {
      breakdowns: CUT_OUT_ONLY,
      usesTrack: true,
      trackClearanceWorld: 32 * RCT2_COORDINATE_WORLD,
      maxLevel: 40,
      allowedPieces: TRANSPORT_PIECES.map(({ id }) => id),
    },
  ),
  [RideType.TerraceLift]: districtTrackRide(
    RideType.TerraceLift,
    'Terrace Lift',
    'transport',
    115_000,
    4,
    [270, 70, 30],
    { allowedPieces: [PieceId.liftPlatform], driveSpeedQ8: 580, course: 'lift' },
    64,
    {
      modes: [modeDef(RideMode.StationToStation, 'Vertical shuttle')],
      clearance: LIFT_RISE_WORLD + Z_STEP,
    },
  ),
  [RideType.SkylinePedalRail]: districtTrackRide(
    RideType.SkylinePedalRail,
    'Skyline Pedal Rail',
    'transport',
    135_000,
    2,
    [335, 115, 50],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 690 },
    45,
  ),
  [RideType.HangingTramway]: districtTrackRide(
    RideType.HangingTramway,
    'Hanging Tramway',
    'transport',
    235_000,
    8,
    [400, 115, 55],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 980 },
    60,
    { breakdowns: DOORED_TRANSPORT_BREAKDOWNS },
  ),
} satisfies Partial<Record<RideType, RideTypeDef>>;
