import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const TRANSPORT_RIDES = [
  { ride: RideType.Chairlift, family: 'chairlift', seatedRiders: false },
  { ride: RideType.MiniatureRailway, family: 'miniature-railway', seatedRiders: true },
  { ride: RideType.Monorail, family: 'monorail', seatedRiders: true },
] as const;

export const TRANSPORT_ART: readonly TrackRideArt[] = TRANSPORT_RIDES.map(
  ({ ride, family, seatedRiders }) => ({
    ride,
    family,
    track: `track/${family}`,
    car: `vehicles/${family}/car`,
    carFrames: 'heading',
    seatedRiders,
  }),
);
