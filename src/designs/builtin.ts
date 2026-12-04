import { RideType } from '../sim/rides/ride-types';
import { PieceMode } from '../sim/track/track-types';
import type { TrackedRideRatings } from '../sim/vehicles/vehicle-ratings';
import type { DesignPiece, TrackDesign } from './format';

/**
 * Reads a circuit written as space-separated piece names; `:lift` marks a chain lift. Built-in
 * circuits never dip below their station, so they fit on any buildable ground.
 */
function circuit(text: string): DesignPiece[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const [piece, mode] = token.split(':');
      return { piece: piece!, mode: mode === 'lift' ? PieceMode.ChainLift : PieceMode.Normal };
    });
}

const mirror = (pieces: DesignPiece[]): DesignPiece[] =>
  pieces.map(({ piece, mode }) => ({
    piece: piece.replace(/Left|Right/g, (side) => (side === 'Left' ? 'Right' : 'Left')),
    mode,
  }));

const GARDEN_LOOP = circuit(`
  station flatToUp25:lift up25:lift up25ToFlat:lift smallRight flat smallRight
  flatToDown25 down25 down25ToFlat flat smallRight flat smallRight
`);

/** Original coaster blueprints offered in the New Ride window's Designs tab. */
export const BUILTIN_DESIGNS: readonly TrackDesign[] = [
  { name: 'Garden Loop', rideType: RideType.WoodenCoaster, pieces: GARDEN_LOOP },
  {
    name: 'River Bend Run',
    rideType: RideType.WoodenCoaster,
    pieces: circuit(`
      station flatToUp25:lift up25:lift up25ToFlat:lift flat smallRight mediumRight mediumLeft
      smallRight flatToDown25 down25 down25ToFlat mediumRight mediumRight smallLeft smallRight
    `),
  },
  {
    name: 'Switchback Hollow',
    rideType: RideType.WoodenCoaster,
    pieces: circuit(`
      station smallRight flatToUp25:lift up25:lift up25:lift up25ToFlat:lift mediumRight sBendLeft
      flatToDown25 down25 down25ToFlat smallRight mediumRight mediumLeft mediumRight
      flatToDown25 down25ToFlat
    `),
  },
  {
    name: 'Meadow Hopper',
    rideType: RideType.JuniorRollerCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25ToFlat:lift mediumRight flat flat mediumRight
      flatToDown25 down25 down25ToFlat flat flat mediumRight flat flat mediumRight
    `),
  },
  { name: 'Pocket Coil', rideType: RideType.JuniorRollerCoaster, pieces: mirror(GARDEN_LOOP) },
  {
    name: 'Mill Race Mouse',
    rideType: RideType.WildMouseCoaster,
    pieces: circuit(`
      station flatToUp25:lift up25:lift up25:lift up25ToFlat:lift smallRight flat flat smallRight
      flat flatToDown25 down25 down25ToFlat flat smallRight flatToDown25 down25ToFlat smallRight
    `),
  },
  {
    name: 'Corkscrew Cove',
    rideType: RideType.SteelLoopingCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25ToFlat:lift flat flat flat
      smallRight flat flat smallRight
      flatToDown25 down25 down25 down25ToFlat corkscrewRight smallRight flat flat smallRight
    `),
  },
  {
    name: 'Twin Loop Lagoon',
    rideType: RideType.SteelLoopingCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60ToUp25:lift up25:lift up25ToFlat:lift flat
      mediumRight flat flat mediumRight
      flatToDown25 down25ToDown60 down60ToDown25 down25 down25ToFlat
      verticalLoopRight verticalLoopLeft flat
      mediumRight flat flat mediumRight
    `),
  },
  {
    name: 'Sky Sprint',
    rideType: RideType.SteelLoopingCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25ToFlat:lift flat
      mediumRight flat flat mediumRight
      flatToDown25 down25ToDown60 down60 down60ToDown25 down25ToFlat flat flat flat
      mediumRight flat flat mediumRight
    `),
  },
  {
    name: 'Alder Run',
    rideType: RideType.WoodenCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25ToFlat:lift flat mediumRight
      flatToDown25 down25 down25 down25ToFlat flat smallRight flat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flat flat mediumRight flat flat flat flat flat smallRight
    `),
  },
  {
    name: 'Fernbrook Flyer',
    rideType: RideType.JuniorRollerCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25ToFlat:lift
      flatToDown25 down25 down25 down25ToFlat mediumLeft flat smallLeft
      sBendRight sBendLeft mediumLeft flat smallLeft
    `),
  },
  {
    name: 'Bramble Whisker',
    rideType: RideType.WildMouseCoaster,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60ToUp25:lift up25ToFlat:lift
      flat smallLeft flat flat flat flat smallLeft
      flatToDown25 down25ToDown60 down60ToDown25 down25ToFlat flat flat flat
      smallLeft flat flat flat flat smallLeft
    `),
  },
  {
    name: 'Moonstone Serpent',
    rideType: RideType.NightTalon,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25ToFlat:lift
      flat flat flat flat flat flat flat flatToLeftBank mediumLeftBanked leftBankToFlat
      flat flat flat flat flatToLeftBank mediumLeftBanked leftBankToFlat
      flatToDown25 down25ToDown60 down60 down60ToDown25 down25ToFlat verticalLoopRight verticalLoopLeft
      flat flat flat flat flat flat flat flatToLeftBank mediumLeftBanked leftBankToFlat
      flat flat flat flat flatToLeftBank mediumLeftBanked leftBankToFlat
    `),
  },
  {
    name: 'Suncrest Reach',
    rideType: RideType.SkylineFlyer,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60:lift up60ToUp25:lift up25ToFlat:lift
      flat flat flat flat flat flatToRightBank largeRightBanked rightBankToFlat
      flat flat flat flat flat flat flat flatToRightBank mediumRightBanked rightBankToFlat
      flatToDown25 down25ToDown60 down60 down60 down60ToDown25 down25ToFlat
      flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat flat
      flatToRightBank largeRightBanked rightBankToFlat
      flat flat flat flat flat flat flat flatToRightBank mediumRightBanked rightBankToFlat
    `),
  },
  {
    name: 'Ochre Cut',
    rideType: RideType.QuarryRunner,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25ToFlat:lift
      flat flat largeLeft flat flat flat mediumLeft flatToRightBank smallHelixRightDown rightBankToFlat
      flatToDown25 down25 down25ToFlat flat largeLeft flat flat flat mediumLeft
    `),
  },
  {
    name: 'Cinder Standard',
    rideType: RideType.Highstep,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25ToFlat:lift
      flat flat flat flat flat flat flat flat flat mediumRight
      flat flat flat flat flatToRightBank mediumRightBanked rightBankToFlat
      flatToDown25 down25ToDown60 down60 down60ToDown25 down25ToFlat corkscrewLeft
      flat flat flat flat flat flat mediumRight flat flat flat flat flatToRightBank mediumRightBanked rightBankToFlat
    `),
  },
  {
    name: 'Willow Current',
    rideType: RideType.CanopySwing,
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60ToUp25:lift up25ToFlat:lift
      flat flat flat flat flat flat flat flat flat largeLeft flat flat flat flat flat mediumLeft
      flatToDown25 down25ToDown60 down60ToDown25 down25ToFlat sBendRight sBendLeft flat
      largeLeft flat flat flat flat flat mediumLeft
    `),
  },
  {
    name: 'Rime Run',
    rideType: RideType.AlpineSled,
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25ToFlat:lift
      mediumRight flat flatToRightBank mediumRightBanked rightBankToFlat
      flatToDown25 down25 down25 down25ToFlat flat flat
      mediumRight flat flatToRightBank mediumRightBanked rightBankToFlat
    `),
  },
];

/** Completed test runs on flat ground with the default train and no scenery. */
export const BUILTIN_RATINGS: Readonly<Partial<Record<string, TrackedRideRatings>>> = {
  'Garden Loop': { excitement: 433, intensity: 340, nausea: 122 },
  'River Bend Run': { excitement: 215, intensity: 154, nausea: 62 },
  'Switchback Hollow': { excitement: 224, intensity: 173, nausea: 70 },
  'Meadow Hopper': { excitement: 420, intensity: 287, nausea: 115 },
  'Pocket Coil': { excitement: 429, intensity: 330, nausea: 120 },
  'Mill Race Mouse': { excitement: 483, intensity: 402, nausea: 172 },
  'Corkscrew Cove': { excitement: 309, intensity: 282, nausea: 103 },
  'Twin Loop Lagoon': { excitement: 653, intensity: 781, nausea: 285 },
  'Sky Sprint': { excitement: 601, intensity: 657, nausea: 233 },
  'Alder Run': { excitement: 462, intensity: 395, nausea: 150 },
  'Fernbrook Flyer': { excitement: 449, intensity: 380, nausea: 140 },
  'Bramble Whisker': { excitement: 514, intensity: 519, nausea: 209 },
  'Moonstone Serpent': { excitement: 756, intensity: 1130, nausea: 406 },
  'Suncrest Reach': { excitement: 710, intensity: 792, nausea: 244 },
  'Ochre Cut': { excitement: 506, intensity: 329, nausea: 135 },
  'Cinder Standard': { excitement: 610, intensity: 846, nausea: 312 },
  'Willow Current': { excitement: 548, intensity: 408, nausea: 188 },
  'Rime Run': { excitement: 529, intensity: 418, nausea: 165 },
};
