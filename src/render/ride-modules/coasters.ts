import { Z_STEP } from '../../sim/core/constants';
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
  { ride: RideType.IronVortex, family: 'iron-vortex', art: 'steel' },
  { ride: RideType.Cloudbreaker, family: 'cloudbreaker', art: 'steel' },
  { ride: RideType.HorizonGiant, family: 'horizon-giant', art: 'steel' },
  { ride: RideType.CliffPlunge, family: 'cliff-plunge', art: 'steel' },
  { ride: RideType.Highstep, family: 'highstep', art: 'steel' },
  { ride: RideType.NightTalon, family: 'night-talon', art: 'suspended' },
  { ride: RideType.CanopySwing, family: 'canopy-swing', art: 'suspended' },
  { ride: RideType.LanternGliders, family: 'lantern-gliders', art: 'suspended' },
  { ride: RideType.Crosswind, family: 'crosswind', art: 'suspended' },
  { ride: RideType.KiteSwitchback, family: 'kite-switchback', art: 'suspended' },
  { ride: RideType.RailPulse, family: 'rail-pulse', art: 'suspended' },
  { ride: RideType.SunrayFlight, family: 'sunray-flight', art: 'suspended', seatedRiders: false },
  { ride: RideType.StarboardGlide, family: 'starboard-glide', art: 'steel', seatedRiders: false },
  { ride: RideType.AxisShift, family: 'axis-shift', art: 'steel' },
  { ride: RideType.RibbonRoll, family: 'ribbon-roll', art: 'single-rail', seatedRiders: false },
  { ride: RideType.PinwheelDash, family: 'pinwheel-dash', art: 'junior' },
  { ride: RideType.TimberTurnabout, family: 'timber-turnabout', art: 'wood' },
  { ride: RideType.EstuaryRun, family: 'estuary-run', art: 'steel' },
  { ride: RideType.PocketSled, family: 'pocket-sled', art: 'junior' },
  { ride: RideType.MaglineLoop, family: 'magline-loop', art: 'steel' },
  { ride: RideType.PressureSpike, family: 'pressure-spike', art: 'steel' },
  { ride: RideType.EchoDrop, family: 'echo-drop', art: 'steel' },
] as const;

export const COASTER_ART: readonly TrackRideArt[] = COASTERS.map((entry) => {
  const { ride, family, art } = entry;
  return {
    ride,
    family,
    track: `rides/coaster/${art}/track`,
    car: `rides/coaster/${family}/vehicles/car`,
    support: `rides/coaster/${family}/support`,
    carFrames: 'bank',
    seatedRiders: !('seatedRiders' in entry) || entry.seatedRiders,
    railRise: art === 'suspended' ? Z_STEP : undefined,
  };
});
