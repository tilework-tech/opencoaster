import { RideMode } from '../sim/rides/ride-modes';
import { RideType } from '../sim/rides/ride-types';
import type { TrackedRideRatings } from '../sim/vehicles/vehicle-ratings';
import type { TrackDesign } from './format';
import { circuit } from './builtin-circuit';

export type BuiltInDesign = TrackDesign & { readonly description: string };

/**
 * Curated library of dense, park-usable coaster and water ride blueprints offered in the
 * New attraction window's Designs tab. Every layout fits inside Starter Park's buildable area.
 */
export const BUILTIN_DESIGNS: readonly BuiltInDesign[] = [
  {
    name: 'Briar Cyclone',
    rideType: RideType.WoodenCoaster,
    description:
      'A tightly woven wooden twister with diving spiral drops, a second climb, a descending helix and a photo finish.',
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25ToFlat:lift flat:block flatToDown25 mediumRightDown25
      smallRightDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat smallLeft smallLeft flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToFlat:lift flatToDown25 smallRightDown25 smallRightDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flatToLeftBank smallHelixLeftDown leftBankToFlat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat onRidePhoto flat flat flat smallRight
      flat flat flat flat flat flat flat smallRight flat:block
    `),
  },
  {
    name: 'Sawmill Figure-8',
    rideType: RideType.WoodenCoaster,
    description:
      'A compact out-and-back woodie with a diagonal first drop, rolling camelbacks and an inner descending helix.',
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25ToFlat:lift eighthRight diagonalFlatToDown25 diagonalDown25
      diagonalDown25 diagonalDown25ToFlat diagonalEighthRight smallRight flatToDown25
      down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToRightBank smallHelixRightDown rightBankToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat onRidePhoto smallRight flat flat flat flat flat
      flat flat flat smallRight flat:block
    `),
  },
  {
    name: 'Cobalt Twin-Loop',
    rideType: RideType.SteelLoopingCoaster,
    description:
      'An angled first drop and banked diving turn feed twin interlocking vertical loops and bunny hops.',
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25:lift
      up25ToFlat:lift eighthRight diagonalFlatToDown25 diagonalDown25 diagonalDown25
      diagonalDown25ToFlat diagonalEighthRight flatToDown25 down25FlatToRightBank
      smallRightRightBankedDown25 down25RightBankToFlat down25ToFlat verticalLoopRight
      verticalLoopLeft onRidePhoto flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flat flat flat flat flatToRightBank
      smallRightBanked rightBankToFlat flat flat flat flat flat flat flat flat flatToRightBank
      smallRightBanked rightBankToFlat flat:block
    `),
  },
  {
    name: 'Flashpoint Shuttle',
    rideType: RideType.SteelLoopingCoaster,
    rideMode: RideMode.Shuttle,
    description:
      'A razor-slim launched shuttle loop that rockets forwards and backwards through a vertical loop and steep spikes.',
    pieces: circuit(`
      down25 down25 down25 down25ToDown60 down60 down60 down60ToDown25 down25ToFlat station
      station station flat:launch onRidePhoto flatToUp25 up25 up25 up25 up25ToFlat
      verticalLoopRight flatToUp25 up25ToUp60 up60 up60
    `),
  },
  {
    name: 'Shadowbraid',
    rideType: RideType.NightTalon,
    description:
      'A tightly braided inverted coaster packing two loops, a zero-G roll and twin corkscrews into a compact footprint.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25:lift up25ToFlat:lift flat flatToLeftBank mediumLeftBanked
      mediumLeftBanked leftBankToFlat flat:block flatToDown25 down25ToDown60 down60ToDown25 down25 down25
      down25ToFlat verticalLoopRight twistLeftToInverted twistLeftFromInverted
      verticalLoopLeft flatToRightBank mediumRightBanked mediumRightBanked rightBankToFlat
      flatToDown25 down25 down25ToFlat corkscrewRight corkscrewLeft onRidePhoto
      flatToRightBank smallRightBanked smallRightBanked rightBankToFlat flatToDown25 down25
      down25ToFlat flat flat flat flat flat flat flat flat flatToLeftBank smallLeftBanked
      leftBankToFlat flat flat flatToLeftBank smallLeftBanked leftBankToFlat flat:block
    `),
  },
  {
    name: 'Talon Knot',
    rideType: RideType.NightTalon,
    description:
      'A knotted inverted twister pairing back-to-back vertical loops with a sweeping banked turnaround and double corkscrew.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25:lift up25ToFlat:lift flat flatToRightBank mediumRightBanked
      mediumRightBanked rightBankToFlat flat:block flatToDown25 down25 down25 down25 down25 down25 down25
      down25ToFlat verticalLoopRight verticalLoopLeft flatToLeftBank largeLeftBanked
      largeLeftBanked leftBankToFlat corkscrewRight corkscrewLeft onRidePhoto flatToLeftBank
      smallLeftBanked smallLeftBanked leftBankToFlat flatToDown25 down25 down25 down25
      down25ToFlat flat flat flat flat flat flat flat flatToRightBank smallRightBanked
      rightBankToFlat flat flat flat flat flatToRightBank smallRightBanked rightBankToFlat
      flat:block
    `),
  },
  {
    name: 'Ratchet Tower',
    rideType: RideType.WildMouseCoaster,
    description:
      'A dense stacked switchback tower with sharp upper hairpins, a steep plunge and rapid-fire bunny hops.',
    pieces: circuit(`
      station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25:lift
      up25ToFlat:lift smallRight smallRight flat flat flat smallLeft smallLeft flatToDown25
      down25 down25ToFlat smallRight smallRight flatToDown25 down25ToDown60 down60ToDown25
      down25ToFlat smallRight flat flatToDown25 smallRightDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat smallRight smallRight flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat
      smallRight flat flat flat flat smallRight
    `),
  },
  {
    name: 'Canyon Bore',
    rideType: RideType.QuarryRunner,
    description:
      'A winding two-lift canyon mine train with twin descending helices and snappy unbanked switchbacks.',
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25ToFlat:lift smallRight smallRight flatToDown25 down25
      down25 down25 down25 down25 down25ToFlat smallLeft smallLeft flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flatToRightBank smallHelixRightDown rightBankToFlat
      flatToUp25:lift up25:lift up25:lift up25ToFlat:lift mediumRight mediumRight flatToDown25
      down25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flatToLeftBank smallHelixLeftDown leftBankToFlat
      flat flat smallRight flat flat flat flat flat flat flat flat smallRight
    `),
  },
  {
    name: 'Acorn Figure-8',
    rideType: RideType.JuniorRollerCoaster,
    description:
      'A charming family figure-8 with gentle dips and smooth turns — an ideal early-park crowd pleaser.',
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25ToFlat:lift
      smallRight smallRight flatToDown25 down25 down25ToFlat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat smallLeft smallLeft flatToDown25 down25 down25 down25ToFlat
      smallRight smallRight flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat smallRight
      flat flat flat flat flat flat smallRight
    `),
  },
  {
    name: 'Copper Twist',
    rideType: RideType.CopperCoil,
    description:
      'A classic compact corkscrew coaster with a steep first plunge, opposite-handed corkscrews and banked turnarounds.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25ToFlat:lift flat flat flatToRightBank mediumRightBanked mediumRightBanked
      rightBankToFlat flat:block flatToDown25 down25ToDown60 down60 down60ToDown25 down25ToFlat
      corkscrewRight flatToLeftBank smallLeftBanked smallLeftBanked leftBankToFlat
      corkscrewLeft flatToDown25 down25ToFlat flatToRightBank smallRightBanked
      smallRightBanked rightBankToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat
      flat flat flat flatToRightBank smallRightBanked rightBankToFlat flat flat flat flat flat
      flat flatToRightBank smallRightBanked rightBankToFlat flat:block
    `),
  },
  {
    name: 'Anvil Braid',
    rideType: RideType.IronVortex,
    description:
      'A dense multi-looper weaving twin vertical loops, a high-speed corkscrew and an on-ride photo into a tight parcel.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25ToFlat:lift flat flat flat flatToRightBank mediumRightBanked
      mediumRightBanked rightBankToFlat flat:block flatToDown25 down25 down25 down25 down25 down25
      down25ToFlat verticalLoopRight verticalLoopLeft flatToLeftBank largeLeftBanked
      largeLeftBanked leftBankToFlat corkscrewRight onRidePhoto flatToLeftBank smallLeftBanked
      smallLeftBanked leftBankToFlat flatToDown25 down25 down25 down25 down25ToFlat flat flat
      flat flat flatToRightBank mediumRightBanked rightBankToFlat flat flat
      flatToRightBank mediumRightBanked rightBankToFlat flat:block
    `),
  },
  {
    name: 'Apex Crest',
    rideType: RideType.HorizonGiant,
    description:
      'A park-sized hypercoaster delivering a towering 60-degree plunge, soaring camelbacks and a sweeping helix.',
    pieces: circuit(`
      station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60:lift
      up60:lift up60ToUp25:lift up25ToFlat:lift flat flat flat flat flat flatToRightBank
      smallRightBanked smallRightBanked rightBankToFlat flat:block flatToDown25 down25ToDown60 down60
      down60 down60ToDown25 down25 down25ToFlat flatToUp25 up25 up25 up25ToFlat flatToDown25
      down25 down25 down25ToFlat flatToLeftBank smallLeftBanked smallLeftBanked leftBankToFlat
      flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat onRidePhoto flat flat flat
      flat flat flat flatToRightBank smallRightBanked smallRightBanked rightBankToFlat
      flatToLeftBank largeHelixLeftDown leftBankToFlat flatToDown25 down25ToFlat flatToUp25
      up25 up25ToFlat flatToDown25 down25 down25ToFlat flatToRightBank smallRightBanked
      rightBankToFlat flat flat flat flat flatToRightBank smallRightBanked rightBankToFlat
      flat:block
    `),
  },
  {
    name: 'Pendulum Glade',
    rideType: RideType.CanopySwing,
    description:
      'A swooping suspended coaster built for wide lateral swings through a steep drop, S-bend and tight switchbacks.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25ToFlat:lift flat flat flat flat mediumLeft mediumLeft flat:block flatToDown25
      down25ToDown60 down60ToDown25 down25 down25 down25ToFlat sBendRight smallRight
      smallRight flatToDown25 down25 down25ToFlat flatToUp25 up25ToFlat flatToDown25
      down25ToFlat smallLeft smallLeft flatToUp25 up25ToFlat flatToDown25 down25ToFlat flat
      flat flat flat smallLeft flat flat flat flat flat flat flat flat flat smallLeft
      flat:block
    `),
  },
  {
    name: 'Piston Standup',
    rideType: RideType.Highstep,
    description:
      'A punchy stand-up looper combining a vertical loop, sweeping banked horseshoe and corkscrew photo run.',
    pieces: circuit(`
      station station station flatToUp25:lift up25ToUp60:lift up60:lift up60ToUp25:lift
      up25:lift up25:lift up25ToFlat:lift flat flatToRightBank mediumRightBanked mediumRightBanked
      rightBankToFlat flat:block flatToDown25 down25 down25 down25 down25 down25 down25 down25ToFlat
      verticalLoopRight flatToLeftBank largeLeftBanked largeLeftBanked leftBankToFlat
      corkscrewLeft onRidePhoto flatToLeftBank smallLeftBanked smallLeftBanked leftBankToFlat
      flatToDown25 down25 down25 down25 down25ToFlat flat flat flat flatToRightBank
      mediumRightBanked rightBankToFlat flat flatToRightBank mediumRightBanked rightBankToFlat
      flat:block
    `),
  },
  {
    name: 'Glacier Chute',
    rideType: RideType.AlpineSled,
    description:
      'A two-lift winding bobsled trough with smooth banked slalom turns and lively drops.',
    pieces: circuit(`
      station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToFlat:lift flatToDown25 down25 down25ToFlat flatToRightBank mediumRightBanked
      mediumRightBanked rightBankToFlat flatToDown25 down25 down25 down25ToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flatToLeftBank mediumLeftBanked mediumLeftBanked
      leftBankToFlat flatToUp25:lift up25:lift up25:lift up25:lift up25ToFlat:lift
      flatToDown25 down25 down25ToFlat flatToRightBank mediumRightBanked mediumRightBanked
      rightBankToFlat flatToDown25 down25 down25 down25ToFlat flatToUp25 up25ToFlat
      flatToDown25 down25ToFlat flat flat flat flat flatToRightBank mediumRightBanked
      rightBankToFlat flat flat flat flat flat flat flat flat flatToRightBank
      mediumRightBanked rightBankToFlat
    `),
  },
  {
    name: 'Timber Chute Flume',
    rideType: RideType.LogFlume,
    description:
      'A compact double-drop log flume with two water lifts, a winding elevated trough and twin splashdowns.',
    pieces: circuit(`
      station station station flatToUp25:waterLift up25:waterLift up25ToFlat:waterLift
      smallRight flat smallRight waterSplashDrop down25ToFlat smallLeft smallLeft
      flatToUp25:waterLift up25:waterLift up25ToFlat:waterLift smallRight smallRight
      waterSplashDrop down25 down25 down25ToFlat flat flat flat smallRight flat flat flat flat
      flat flat flat smallRight
    `),
  },
  {
    name: 'Whitewater Basin',
    rideType: RideType.RiverRapids,
    description:
      'A compact whitewater rapids course with winding canyon bends and dual splashing chutes.',
    pieces: circuit(`
      station station station flatToUp25:waterLift up25:waterLift up25:waterLift
      up25ToFlat:waterLift mediumRight smallRight waterSplashDrop down25ToFlat smallLeft
      smallLeft flat smallRight smallRight waterSplashDrop down25 down25ToFlat flat flat flat
      flat mediumRight flat flat flat flat flat mediumRight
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
  'Briar Cyclone': { excitement: 567, intensity: 668, nausea: 260 },
  'Sawmill Figure-8': { excitement: 527, intensity: 576, nausea: 226 },
  'Cobalt Twin-Loop': { excitement: 691, intensity: 914, nausea: 331 },
  'Flashpoint Shuttle': { excitement: 667, intensity: 926, nausea: 308 },
  Shadowbraid: { excitement: 907, intensity: 850, nausea: 515 },
  'Talon Knot': { excitement: 830, intensity: 920, nausea: 443 },
  'Ratchet Tower': { excitement: 589, intensity: 695, nausea: 298 },
  'Canyon Bore': { excitement: 608, intensity: 605, nausea: 239 },
  'Acorn Figure-8': { excitement: 487, intensity: 432, nausea: 172 },
  'Copper Twist': { excitement: 711, intensity: 865, nausea: 344 },
  'Anvil Braid': { excitement: 798, intensity: 941, nausea: 362 },
  'Apex Crest': { excitement: 802, intensity: 830, nausea: 278 },
  'Pendulum Glade': { excitement: 636, intensity: 637, nausea: 279 },
  'Piston Standup': { excitement: 677, intensity: 959, nausea: 368 },
  'Glacier Chute': { excitement: 613, intensity: 516, nausea: 236 },
  'Timber Chute Flume': { excitement: 969, intensity: 775, nausea: 445 },
  'Whitewater Basin': { excitement: 1068, intensity: 860, nausea: 621 },
  'Cloverleaf 5-Hole': { excitement: 677, intensity: 252, nausea: 73 },
  'Meadowview 9-Hole': { excitement: 748, intensity: 264, nausea: 73 },
  'Clubhouse Oval': { excitement: 709, intensity: 474, nausea: 207 },
  'Overpass Figure-8': { excitement: 724, intensity: 506, nausea: 223 },
  'Switchback Grand Prix': { excitement: 726, intensity: 507, nausea: 225 },
};
