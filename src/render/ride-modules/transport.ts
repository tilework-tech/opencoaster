import { GO_KART_LIVERIES } from '../../sim/rides/go-karts';
import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const TRANSPORT_RIDES = [
  {
    ride: RideType.Chairlift,
    family: 'chairlift',
    seatedRiders: false,
    support: 'rides/coaster/steel/support',
  },
  {
    ride: RideType.MiniatureRailway,
    family: 'miniature-railway',
    seatedRiders: true,
    support: 'rides/coaster/wood/support',
  },
  {
    ride: RideType.Monorail,
    family: 'monorail',
    seatedRiders: true,
    support: 'rides/coaster/steel/support',
  },
  {
    ride: RideType.GoKarts,
    family: 'go-karts',
    seatedRiders: false,
    support: 'track/go-karts/support',
    variants: GO_KART_LIVERIES,
  },
] as const;

export const TRANSPORT_ART: readonly TrackRideArt[] = TRANSPORT_RIDES.map((entry) => ({
  ride: entry.ride,
  family: entry.family,
  track: `track/${entry.family}`,
  car: `vehicles/${entry.family}/car`,
  support: 'support' in entry ? entry.support : undefined,
  variants: 'variants' in entry ? entry.variants : undefined,
  carFrames: 'heading',
  seatedRiders: entry.seatedRiders,
}));
