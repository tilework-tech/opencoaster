import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const WATER_RIDES = [
  { ride: RideType.LogFlume, family: 'log-flume' },
  { ride: RideType.RiverRapids, family: 'river-rapids' },
] as const;

export const WATER_ART: readonly TrackRideArt[] = WATER_RIDES.map(({ ride, family }) => ({
  ride,
  family,
  track: `rides/water/${family}/track`,
  car: `rides/water/${family}/vehicles/car`,
  support:
    ride === RideType.LogFlume ? 'rides/coaster/wood/support' : 'rides/coaster/steel/support',
  carFrames: 'passengers',
  seatedRiders: false,
}));
