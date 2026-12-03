import { RideType } from './ids';
import { RideMode, modeDef } from '../ride-modes';
import { RCT2_COORDINATE_WORLD } from '../../map/occupancy-constants';
import { CUT_OUT_AND_BRAKES, addedRide } from './shared';
import type { RideTypeDef } from './shared';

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
      trackClearanceWorld: 32 * RCT2_COORDINATE_WORLD,
      allowedPieces: [0, 1, 2, 3, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 66],
      maxLevel: 16,
    },
  ),
} satisfies Partial<Record<RideType, RideTypeDef>>;
