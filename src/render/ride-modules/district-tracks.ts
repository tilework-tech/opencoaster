import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const DISTRICT_RIDES = [
  { ride: RideType.HarborBoatHire, family: 'harbor-boat-hire', style: 'dock', paint: 'blue' },
  {
    ride: RideType.SpiralCreekDinghies,
    family: 'spiral-creek-dinghies',
    style: 'channel',
    paint: 'red',
  },
  { ride: RideType.MeadowRafts, family: 'meadow-rafts', style: 'channel', paint: 'green' },
  {
    ride: RideType.BreakwaterSplashBoats,
    family: 'breakwater-splash-boats',
    style: 'channel',
    paint: 'yellow',
  },
  {
    ride: RideType.GlassfinSubmarines,
    family: 'glassfin-submarines',
    style: 'submarine',
    paint: 'yellow',
  },
  { ride: RideType.TerraceLift, family: 'terrace-lift', style: 'lift', paint: 'red' },
  { ride: RideType.SkylinePedalRail, family: 'skyline-pedal-rail', style: 'cycle', paint: 'green' },
  { ride: RideType.HangingTramway, family: 'hanging-tramway', style: 'hanging', paint: 'purple' },
  { ride: RideType.OrchardMotorTrail, family: 'orchard-motor-trail', style: 'car', paint: 'green' },
  {
    ride: RideType.LanternGhostTrain,
    family: 'lantern-ghost-train',
    style: 'ghost',
    paint: 'purple',
  },
  { ride: RideType.PocketPutt, family: 'pocket-putt', style: 'golf', paint: 'white' },
  {
    ride: RideType.BumblebeeHelicopters,
    family: 'bumblebee-helicopters',
    style: 'helicopter',
    paint: 'yellow',
  },
  { ride: RideType.QuarryTrucks, family: 'quarry-trucks', style: 'truck', paint: 'red' },
] as const;

export const DISTRICT_ART: readonly TrackRideArt[] = DISTRICT_RIDES.map(
  ({ ride, family, style }) => ({
    ride,
    family,
    track: `track/${family}`,
    car: `vehicles/${family}/car`,
    support:
      style === 'submarine' || style === 'dock'
        ? undefined
        : style === 'channel' ||
            style === 'car' ||
            style === 'ghost' ||
            style === 'golf' ||
            style === 'truck'
          ? 'rides/coaster/wood/support'
          : 'rides/coaster/steel/support',
    carFrames: 'heading',
    seatedRiders: family === 'spiral-creek-dinghies',
    variants: style === 'dock' ? 6 : style === 'golf' ? 4 : undefined,
    submerged: style === 'submarine',
    riderOnFoot: style === 'golf',
  }),
);
