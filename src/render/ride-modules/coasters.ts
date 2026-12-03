import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const COASTERS = [
  { ride: RideType.WoodenCoaster, family: 'wood', art: 'wood' },
  { ride: RideType.SteelLoopingCoaster, family: 'steel', art: 'steel' },
  { ride: RideType.JuniorRollerCoaster, family: 'junior', art: 'junior' },
  { ride: RideType.WildMouseCoaster, family: 'mouse', art: 'wood' },
] as const;

export const COASTER_ART: readonly TrackRideArt[] = COASTERS.map(({ ride, family, art }) => ({
  ride,
  family,
  track: `rides/coaster/${art}/track`,
  car: `rides/coaster/${family}/vehicles/car`,
  support: `rides/coaster/${family}/support`,
  carFrames: 'bank',
  seatedRiders: true,
}));
