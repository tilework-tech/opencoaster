import { RideType } from '../sim/rides/ride-types';
import type { TrackedRideRatings } from '../sim/vehicles/vehicle-ratings';
import type { DesignPiece, TrackDesign } from './format';
import { circuit } from './builtin-circuit';
import { MEGA_COASTER_DESIGNS } from './mega-coasters';

const mirror = (pieces: DesignPiece[]): DesignPiece[] =>
  pieces.map(({ piece, mode }) => ({
    piece: piece.replace(/Left|Right/g, (side) => (side === 'Left' ? 'Right' : 'Left')),
    mode,
  }));

const GARDEN_LOOP = circuit(`
  station flatToUp25:lift up25:lift up25ToFlat:lift smallRight flat smallRight
  flatToDown25 down25 down25ToFlat flat smallRight flat smallRight
`);

/** The previous flagship pack follows the mega-coasters in the picker. */
export const FLAGSHIP_DESIGNS: readonly TrackDesign[] = [
  {
    // A steep dive into opposite-handed loops and a corkscrew, then a helix into the lower return.
    name: 'Faultline Foundry',
    rideType: RideType.IronVortex,
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25:lift up25ToFlat:lift flat:block flatToDown25 down25ToDown60 down60ToDown25
      down25ToFlat verticalLoopRight verticalLoopLeft flat corkscrewRight onRidePhoto
      flatToRightBank largeRightBanked rightBankToFlat flat mediumRight flatToLeftBank
      largeHelixLeftDown leftBankToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat
      flatToDown25 down25 down25 down25 down25ToFlat flat flat flat flat flat flat flat flat
      flat flat:block flatToRightBank largeRightBanked rightBankToFlat flat mediumRight
    `),
  },
  {
    // A long wooden out-and-back with two descending helices and a return over camelbacks.
    name: 'Timber Thunderhead',
    rideType: RideType.TimberTurnabout,
    pieces: circuit(`
      station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToFlat:lift flat:block flatToDown25 down25 down25 down25 down25 down25 down25 down25
      down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat flat smallRight flat
      mediumRight flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat flatToLeftBank
      smallHelixLeftDown leftBankToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat
      flatToLeftBank smallHelixLeftDown leftBankToFlat flatToUp25 up25ToFlat flatToDown25
      down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat flat flat
      flat smallRight flat mediumRight flat:block flatToDown25 down25 down25ToFlat
    `),
  },
  {
    // A 13-level first drop into a steep camelback, followed by a wide banked turnaround and two helices.
    name: 'Stratos Wake',
    rideType: RideType.HorizonGiant,
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60:lift
      up60:lift up60ToUp25:lift up25ToFlat:lift flat:block flatToDown25 down25ToDown60 down60
      down60 down60ToDown25 down25ToFlat flatToUp25 up25 up25ToUp60 up60ToUp25 up25ToFlat
      flatToDown25 down25ToDown60 down60ToDown25 down25 down25ToFlat onRidePhoto
      flatToRightBank largeRightBanked largeHelixRightDown largeRightBanked rightBankToFlat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToLeftBank largeHelixLeftDown
      leftBankToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat flat flat flat flat
      flat flat flat flat flat flat flat flat flat flat:block flatToRightBank largeRightBanked
      rightBank rightBank rightBank rightBank largeRightBanked rightBankToFlat
    `),
  },
  {
    // A suspended loop and corkscrew above a stepped return through two descending helices.
    name: 'Rook After Dark',
    rideType: RideType.NightTalon,
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25ToFlat:lift flat flat flat flat flat flat flat:block flat flatToDown25 down25ToDown60
      down60ToDown25 down25ToFlat verticalLoopLeft flatToLeftBank largeLeftBanked
      leftBankToFlat mediumLeft corkscrewRight flatToLeftBank largeHelixLeftDown leftBankToFlat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat onRidePhoto flat flat flatToLeftBank
      largeHelixLeftDown leftBankToFlat flatToLeftBank mediumLeftBanked leftBankToFlat
      flat:block largeLeft
    `),
  },
  {
    // A stand-up corkscrew and a low switchback that passes beneath the lift crest.
    name: 'Switchyard Spark',
    rideType: RideType.Highstep,
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25ToFlat:lift flat:block flat flat flatToDown25 down25ToDown60 down60ToDown25
      down25ToFlat corkscrewLeft flatToLeftBank largeLeftBanked leftBankToFlat flat mediumLeft
      flatToDown25 down25 down25 down25 down25ToFlat onRidePhoto flat flat flat flat flat flat
      flat flat flat flat flat flat flat flat flat flat flat flat flat flat flat flat
      flatToLeftBank largeLeftBanked leftBankToFlat flat flat flat flat flat flat mediumLeft
      flat flat flat flat flatToUp25:lift up25:lift up25:lift up25ToFlat:lift flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flatToLeftBank largeLeftBanked leftBankToFlat flat
      flat mediumLeft flat flat flat flat flatToDown25 down25 down25 down25ToFlat smallLeft
      flat smallLeft flat:block
    `),
  },
  {
    // An elevated barrel-roll sequence into a banked horseshoe, then a low corkscrew and a photo finish.
    name: 'Keelhaul Signal',
    rideType: RideType.StarboardGlide,
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25ToFlat:lift flat flat flat:block flatToDown25 down25ToDown60 down60ToDown25
      down25ToFlat barrelRollRightToInverted invertedFlat invertedFlat invertedFlat
      invertedFlat barrelRollRightFromInverted flatToRightBank largeRightBanked
      largeRightBanked rightBankToFlat corkscrewLeft flatToDown25 down25 down25 down25
      down25ToFlat onRidePhoto flatToUp25 up25ToFlat flatToDown25 down25ToFlat sBendRight
      sBendLeft flat:block flatToRightBank largeRightBanked largeRightBanked rightBankToFlat
    `),
  },
  {
    // A mouse tower with three high hairpins and a lower deck weaving underneath them.
    name: 'Needle Stack',
    rideType: RideType.WildMouseCoaster,
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25:lift up25ToFlat:lift flat smallRight flat smallRight flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat smallLeft flatToDown25 smallLeftDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flat flat smallRight flat:block smallRight flat flat
      flatToDown25 down25ToDown60 down60ToDown25 down25ToFlat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat smallRight smallRight flat flat flat flat flat flat
      flatToDown25 down25 down25 down25ToFlat mediumLeft mediumLeft flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat flat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat smallRight flat:block smallRight
    `),
  },
  {
    // A mine train with a pair of downhill helices, a rolling lower leg and a short second lift.
    name: 'Ore Vein Express',
    rideType: RideType.QuarryRunner,
    pieces: circuit(`
      station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25ToFlat:lift flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat
      flatToRightBank mediumRightBanked smallHelixRightDown rightBank smallHelixRightDown
      mediumRightBanked rightBankToFlat flatToDown25 down25 down25 down25ToFlat flatToDown25
      down25 down25 down25 down25ToFlat flatToUp25 up25ToFlat flat:block flatToDown25 down25
      down25 down25ToFlat flatToLeftBank smallHelixLeftDown leftBankToFlat flatToUp25:lift
      up25ToFlat:lift flatToDown25 down25ToFlat flat flat flatToRightBank largeRightBanked
      rightBankToFlat flat flat flatToUp25 up25ToFlat flatToDown25 down25ToFlat smallRight
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat:block
    `),
  },
];

/** Original coaster blueprints offered in the New Ride window's Designs tab. */
export const BUILTIN_DESIGNS: readonly (TrackDesign & { readonly description?: string })[] = [
  ...MEGA_COASTER_DESIGNS,
  ...FLAGSHIP_DESIGNS,
  {
    name: 'Silverline',
    rideType: RideType.SteelLoopingCoaster,
    description: 'An angled first drop and four sweeping turns wrap around an open infield.',
    pieces: circuit(`
      station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25ToFlat:lift eighthRight
      diagonalFlatToDown25 diagonalDown25 diagonalDown25 diagonalDown25 diagonalDown25
      diagonalDown25ToFlat diagonalEighthRight flat flat
      eighthRight diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat
      diagonalEighthRight flat flat flat flat flat flat flat flat flat flat flat flat flat
      eighthRight diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat
      diagonalEighthRight flat flat
      eighthRight diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat
      diagonalEighthRight
    `),
  },
  {
    name: 'Timber Meridian',
    rideType: RideType.WoodenCoaster,
    description:
      'A timber coaster with a diagonal chain lift, a banked crest and a corner-to-corner drop.',
    pieces: circuit(`
      station station station flat:lift flatToRightBank eighthRightBanked diagonalRightBankToFlat
      diagonalFlatToUp25:lift diagonalUp25:lift diagonalUp25:lift diagonalUp25:lift
      diagonalUp25ToFlat:lift diagonalFlatToRightBank diagonalEighthRightBanked rightBankToFlat
      flat flat flat eighthRight diagonalFlatToDown25 diagonalDown25 diagonalDown25 diagonalDown25
      diagonalDown25ToFlat diagonalFlat diagonalFlat diagonalEighthRight
      flat flat flat flat flat eighthRight
      diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat
      diagonalEighthRight flat flat flat flat eighthRight
      diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat diagonalFlat:lift diagonalFlat
      diagonalEighthRight
    `),
  },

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
  {
    name: 'Cloverleaf 5-Hole',
    rideType: RideType.PocketPutt,
    description:
      'A compact 5-hole mini golf circuit featuring every hole style: straight green, windmill arch, banked dogleg, water bridge, and turf hill.',
    pieces: circuit(`
      station puttingGreen golfHoleD golfHoleB smallRight golfHoleE golfHoleC smallRight smallRight
    `),
  },
  {
    name: 'Meadowview 9-Hole',
    rideType: RideType.PocketPutt,
    description:
      'A full 9-hole championship mini golf course weaving through mounds, windmills, double doglegs, and water hazards.',
    pieces: circuit(`
      station puttingGreen golfHoleC golfHoleD golfHoleB golfHoleE golfHoleB
      golfHoleD golfHoleC golfHoleE smallRight flat flat smallRight
    `),
  },
  {
    name: 'Clubhouse Oval',
    description: 'Compact 8-kart racing oval with a 4-tile 2-lane starting grid and quick corners.',
    rideType: RideType.GoKarts,
    pieces: circuit(`
      station station station station flat smallRight flat smallRight
      flat flat flat flat flat smallRight flat smallRight
    `),
  },
  {
    name: 'Overpass Figure-8',
    description:
      'Classic multi-level figure-8 circuit with an elevated bridge crossing the main straight.',
    rideType: RideType.GoKarts,
    pieces: circuit(`
      station station station station flat flat flat flatToUp25 up25 up25ToFlat
      smallRight flat smallRight flat flat smallRight flat flat flat flat
      smallLeft flatToDown25 down25 down25ToFlat flat flat flat smallLeft smallLeft flat
    `),
  },
  {
    name: 'Switchback Grand Prix',
    description:
      'Technical 10-kart grand prix circuit with an elevated crest, hairpins, and passing straight.',
    rideType: RideType.GoKarts,
    pieces: circuit(`
      station station station station station flat flatToUp25 up25 up25ToFlat
      smallRight flat smallRight flat flatToDown25 down25 down25ToFlat flat
      smallLeft smallLeft flat flat smallRight smallRight
      flat flat flat flat flat flat flat flat smallRight
      flat flat flat flat flat flat flat smallRight flat flat
    `),
  },
];

/** Completed test runs on flat ground with the default train and no scenery. */
export const BUILTIN_RATINGS: Readonly<Partial<Record<string, TrackedRideRatings>>> = {
  'Granite Undertow': { excitement: 844, intensity: 919, nausea: 335 },
  'Foundry Seven': { excitement: 965, intensity: 937, nausea: 611 },
  'Hickory Hollow': { excitement: 658, intensity: 817, nausea: 428 },
  Nightglass: { excitement: 961, intensity: 872, nausea: 557 },
  'Meridian Break': { excitement: 913, intensity: 985, nausea: 410 },
  'Blackwater Knot': { excitement: 824, intensity: 986, nausea: 413 },
  Silverline: { excitement: 563, intensity: 493, nausea: 190 },
  'Timber Meridian': { excitement: 469, intensity: 412, nausea: 167 },
  'Faultline Foundry': { excitement: 825, intensity: 974, nausea: 382 },
  'Timber Thunderhead': { excitement: 654, intensity: 742, nausea: 324 },
  'Stratos Wake': { excitement: 859, intensity: 972, nausea: 326 },
  'Rook After Dark': { excitement: 770, intensity: 988, nausea: 383 },
  'Switchyard Spark': { excitement: 650, intensity: 760, nausea: 319 },
  'Keelhaul Signal': { excitement: 743, intensity: 823, nausea: 369 },
  'Needle Stack': { excitement: 601, intensity: 611, nausea: 292 },
  'Ore Vein Express': { excitement: 601, intensity: 502, nausea: 217 },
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
  'Cloverleaf 5-Hole': { excitement: 677, intensity: 252, nausea: 73 },
  'Meadowview 9-Hole': { excitement: 748, intensity: 264, nausea: 73 },
  'Clubhouse Oval': { excitement: 709, intensity: 474, nausea: 207 },
  'Overpass Figure-8': { excitement: 724, intensity: 506, nausea: 223 },
  'Switchback Grand Prix': { excitement: 726, intensity: 507, nausea: 225 },
};
