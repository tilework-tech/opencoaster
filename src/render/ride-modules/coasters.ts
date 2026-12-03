import { RideType } from '../../sim/rides/ride-types/ids';
import type { TrackRideArt } from './types';

export const COASTERS = [
  { ride: RideType.WoodenCoaster, family: 'wood', art: 'wood' },
  { ride: RideType.SteelLoopingCoaster, family: 'steel', art: 'steel' },
  { ride: RideType.JuniorRollerCoaster, family: 'junior', art: 'junior' },
  { ride: RideType.WildMouseCoaster, family: 'mouse', art: 'wood' },
  { ride: RideType.CopperCoil, family: 'coil', art: 'steel' },
  { ride: RideType.QuarryRunner, family: 'quarry', art: 'wood' },
  { ride: RideType.SpiralSummit, family: 'summit', art: 'steel' },
  { ride: RideType.SaddleSprint, family: 'saddle', art: 'single-rail' },
  { ride: RideType.SkylineFlyer, family: 'skyline', art: 'steel' },
  { ride: RideType.TimberSwitchback, family: 'switchback', art: 'wood' },
  { ride: RideType.WhirlpoolTubs, family: 'whirlpool', art: 'junior' },
  { ride: RideType.BoardwalkDipper, family: 'boardwalk', art: 'wood' },
  { ride: RideType.AlpineSled, family: 'alpine', art: 'trough' },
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
