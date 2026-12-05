import { GOLF_HOLE_PIECE_IDS } from '../../track/pieces/water-transport';
import { GRADED_GUIDEWAY, LEVEL_GUIDEWAY, districtTrackRide } from './district-track';
import { RideType } from './ids';
import type { RideTypeDef } from './shared';

export const TRACKED_GENTLE_RIDES = {
  [RideType.OrchardMotorTrail]: districtTrackRide(
    RideType.OrchardMotorTrail,
    'Orchard Motor Trail',
    'gentle',
    91_000,
    4,
    [310, 75, 35],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 670 },
    35,
  ),
  [RideType.LanternGhostTrain]: districtTrackRide(
    RideType.LanternGhostTrain,
    'Lantern Ghost Train',
    'gentle',
    144_000,
    6,
    [430, 140, 80],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 720 },
    45,
  ),
  [RideType.PocketPutt]: districtTrackRide(
    RideType.PocketPutt,
    'Pocket Putt',
    'gentle',
    36_000,
    1,
    [180, 45, 20],
    {
      allowedPieces: [...LEVEL_GUIDEWAY, ...GOLF_HOLE_PIECE_IDS],
      driveSpeedQ8: 620,
      course: 'golf',
    },
    30,
  ),
  [RideType.BumblebeeHelicopters]: districtTrackRide(
    RideType.BumblebeeHelicopters,
    'Bumblebee Helicopters',
    'gentle',
    125_000,
    4,
    [350, 95, 55],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 790 },
    35,
  ),
  [RideType.QuarryTrucks]: districtTrackRide(
    RideType.QuarryTrucks,
    'Quarry Trucks',
    'gentle',
    112_000,
    4,
    [385, 145, 100],
    { allowedPieces: GRADED_GUIDEWAY, driveSpeedQ8: 850 },
    38,
  ),
} satisfies Partial<Record<RideType, RideTypeDef>>;
