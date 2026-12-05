import { RideType } from '../sim/rides/ride-types';
import { circuit } from './builtin-circuit';
import type { TrackDesign } from './format';

type MegaCoasterDesign = TrackDesign & { readonly description: string };

/** Original large-scale tributes built from OpenCoaster's native track pieces. */
export const MEGA_COASTER_DESIGNS: readonly MegaCoasterDesign[] = [
  {
    // The elevated turnaround drops into an eight-level camelback before the mid-course brake.
    name: 'Granite Undertow',
    rideType: RideType.Cloudbreaker,
    description:
      'Inspired by Goliath at Magic Mountain, with a steep drop, an elevated turnaround and twin descending helices.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25ToUp60:lift up60:lift up60:lift up60:lift up60ToUp25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25:lift up25ToFlat:lift flat:block

      flatToDown25 down25 down25 down25 down25 down25ToDown60 down60 down60ToDown25 down25 down25
      down25 down25 down25 down25ToFlat onRidePhoto

      flatToUp25 up25 up25 up25 up25 up25 up25ToFlat flatToRightBank largeRightBanked largeRightBanked
      rightBankToFlat

      flatToDown25 down25 down25 down25 down25 down25ToFlat flatToUp25 up25 up25 up25 up25 up25 up25
      up25 up25ToFlat flatToDown25 down25 down25 down25ToFlat flatToUp25 up25 up25 up25ToFlat
      flat:block

      flatToDown25 down25 down25 down25 down25ToFlat flatToLeftBank largeLeftBanked leftBankToFlat

      flatToLeftBank largeHelixLeftDown leftBank leftBank largeHelixLeftDown leftBankToFlat

      flatToDown25 down25 down25 down25 down25 down25 down25 down25 down25ToFlat flatToRightBank
      largeRightBanked rightBankToFlat flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat
      flat flat flatToRightBank largeRightBanked rightBankToFlat flatToDown25 down25 down25 down25
      down25ToFlat flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat flatToUp25 up25
      up25ToFlat flatToDown25 down25 down25ToFlat flat flat flat flat flat flat flat flat flat flat
      flat flat:block flatToRightBank mediumRightBanked rightBankToFlat
    `),
  },
  {
    // The two halves of the batwing run on parallel tracks above the mid-course drop.
    name: 'Foundry Seven',
    rideType: RideType.SteelLoopingCoaster,
    description:
      'A tribute to Great Adventure’s Great American Scream Machine, with three loops, a batwing and two corkscrews.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToUp60:lift up60:lift up60:lift up60ToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25ToFlat:lift flat flat flat flat flat flat:block

      flatToDown25 mediumRightDown25 down25 down25 down25 down25 down25ToFlat flat flat

      verticalLoopLeft flat flat verticalLoopRight flat flat verticalLoopRight

      flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25ToFlat:lift flatToRightBank
      largeRightBanked largeRightBanked rightBankToFlat flat:block

      flatToDown25 down25 down25 down25ToFlat sBendRight flatToDown25 down25 down25 down25
      down25ToDown60 down60ToDown25 down25 down25 down25 down25 down25ToFlat flatToUp25 halfLoopUp
      twistLeftFromInverted sBendLeft flat:lift twistRightToInverted halfLoopDown down25ToFlat

      flatToRightBank largeRightBanked rightBankToFlat flat flat flat flat flat flat flat flat flat
      flatToRightBank largeRightBanked rightBankToFlat flatToDown25 down25ToFlat corkscrewLeft flat
      flat corkscrewRight onRidePhoto

      flatToDown25 down25ToFlat flatToRightBank largeRightBanked rightBankToFlat flat flat flat flat
      sBendRight sBendLeft flat flat flat flat flatToRightBank largeRightBanked rightBankToFlat flat
      flat flat flat flat flat flat flat flat flat flatToUp25:lift up25ToFlat:lift flatToDown25
      down25ToFlat flatToLeftBank largeLeftBanked leftBankToFlat flat flat flat flat flat flatToDown25
      down25ToFlat flat flat flat flatToRightBank largeRightBanked rightBankToFlat flat
      flatToRightBank largeRightBanked rightBankToFlat
    `),
  },
  {
    // The first return has five hills. The second lift climbs over the lower return leg.
    name: 'Hickory Hollow',
    rideType: RideType.TimberTurnabout,
    description:
      'Inspired by The Beast and Georgia’s Great American Scream Machine, with an out-and-back run, two lifts and a double helix.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25ToFlat:lift flat:block

      flatToDown25 down25 down25 down25 down25 down25 down25 down25 down25 down25 down25 down25 down25
      down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25
      down25ToFlat

      flatToRightBank largeRightBanked largeRightBanked rightBankToFlat

      flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat flatToUp25 up25 up25ToFlat
      flatToDown25 down25 down25ToFlat flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat
      flatToDown25 down25 down25ToFlat

      flat:block flatToUp25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25ToFlat:lift

      flatToLeftBank largeLeftBanked leftBankToFlat flatToDown25 down25 down25 down25 down25 down25
      down25 down25 down25 down25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat
      flatToUp25 up25ToFlat flatToDown25 down25ToFlat flatToUp25 up25 up25ToFlat flatToDown25 down25
      down25ToFlat flatToLeftBank largeLeftBanked leftBankToFlat

      flatToLeftBank smallHelixLeftDown leftBank leftBank smallHelixLeftDown leftBankToFlat

      flatToDown25 down25 down25ToFlat flat flat flat flat flat flatToLeftBank largeLeftBanked
      leftBankToFlat flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat flat flat flat flat
      flat flat flatToLeftBank largeLeftBanked leftBankToFlat flatToUp25 up25ToFlat flatToDown25
      down25ToFlat flat flat flat flat flat flatToDown25 down25 down25ToFlat flat flat flatToRightBank
      largeRightBanked rightBankToFlat flat flat flatToDown25 down25 down25ToFlat flat flat flat flat
      flat flat flat flatToRightBank mediumRightBanked rightBankToFlat
    `),
  },
  {
    // The first corkscrew is on the outside turn and the second feeds the under-lift crossing.
    name: 'Nightglass',
    rideType: RideType.NightTalon,
    description:
      'Inspired by Batman: The Ride, with a roll between two vertical loops and twin corkscrews on the return.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToUp60:lift up60:lift up60ToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25ToFlat:lift flatToLeftBank largeLeftBanked leftBankToFlat flat:block

      flatToDown25 down25ToDown60 down60ToDown25 down25 down25ToFlat verticalLoopRight
      twistLeftToInverted twistLeftFromInverted flatToDown25 down25ToFlat verticalLoopLeft

      flatToLeftBank largeHelixLeftDown largeLeftBanked leftBankToFlat

      flatToUp25 up25ToFlat flat flat flat flat flat:block flatToDown25 down25 down25ToFlat
      corkscrewRight

      flatToLeftBank largeLeftBanked leftBankToFlat flatToDown25 down25 down25ToFlat flat flat flat
      sBendRight sBendLeft flat flat flatToLeftBank largeLeftBanked leftBankToFlat corkscrewLeft
      onRidePhoto

      flatToUp25 up25ToFlat flat flatToRightBank largeRightBanked rightBankToFlat flatToDown25 down25
      down25 down25 down25ToFlat flat flat flat flat flat flat flat flat flatToRightBank
      largeRightBanked rightBankToFlat flatToUp25 up25ToFlat flat flat flat flat flat:block
      flatToDown25 down25 down25ToFlat flatToRightBank largeRightBanked rightBankToFlat flat flat flat
      flat flat flat flat flatToDown25 down25ToFlat flat flat flat flat flatToRightBank
      smallRightBanked rightBankToFlat
    `),
  },
  {
    // The cable ends on a constant grade so the train can coast up to the lift crest.
    name: 'Meridian Break',
    rideType: RideType.HorizonGiant,
    description:
      'Inspired by Millennium Force, with a cable haul, a long diving first drop and sweeping speed hills.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25ToUp60:lift up60:lift up60:lift
      up60:lift up60:lift up60ToUp25:lift up25:cable up25:cable up25:cable up25:cable up25:cable
      up25:cable up25:cable up25 up25 up25 up25 up25 up25 up25ToFlat:lift flat:block

      flatToDown25 down25 down25 down25 down25 down25ToDown60 down60 down60ToDown25 down25 down25
      down25 down25 down25 down25ToFlat flatToUp25 up25 up25 up25 up25 up25 up25 up25 up25ToFlat
      flatToRightBank largeRightBanked largeRightBanked rightBankToFlat

      flatToDown25 down25 down25 down25 down25 down25 down25 down25ToFlat flatToUp25 up25 up25 up25
      up25ToFlat flatToDown25 down25 down25 down25 down25ToFlat flat flat flat flat flat flat flat
      flat flat flat flatToUp25 up25 up25 up25ToFlat flatToDown25 down25 down25 down25ToFlat
      flatToLeftBank largeLeftBanked leftBankToFlat flat flat flat flat flat:block

      flatToDown25 down25 down25 down25 down25 down25 down25ToFlat flatToLeftBank largeLeftBanked
      leftBankToFlat flatToUp25 up25 up25 up25 up25ToFlat flatToDown25 down25 down25 down25
      down25ToFlat flat flat flat sBendLeft sBendRight flat flat flat flatToRightBank largeRightBanked
      rightBankToFlat flatToDown25 down25 down25 down25 down25 down25 down25ToFlat flatToRightBank
      largeRightBanked rightBankToFlat

      flatToUp25 up25 up25 up25ToFlat flatToDown25 down25 down25 down25ToFlat flat flat flat flat flat
      flat flat flat flat flat flat flat onRidePhoto flatToRightBank largeRightBanked rightBankToFlat
      flat flat flat flat flat flat flat flat flatToDown25 down25 down25 down25 down25 down25ToFlat
      flatToRightBank largeRightBanked rightBankToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat
      flat flat flat flat flat flat flat flat flat flat flat flatToLeftBank largeLeftBanked
      leftBankToFlat flat flat flat flat flat flatToLeftBank largeLeftBanked leftBankToFlat flatToUp25
      up25ToFlat flatToDown25 down25ToFlat flat flat flat flat flat flat flat flat flat flat flat
      flatToRightBank largeRightBanked rightBankToFlat flat flat flat flat flat flat flat flat
      flatToLeftBank largeLeftBanked leftBankToFlat flat flat flat flat flat flat flat flat flat flat
      flatToLeftBank largeLeftBanked leftBankToFlat flat flatToLeftBank largeLeftBanked leftBankToFlat
    `),
  },
  {
    // The perpendicular loops share a tile with vertical clearance between the rails.
    name: 'Blackwater Knot',
    rideType: RideType.IronVortex,
    description:
      'Inspired by Loch Ness Monster, with staggered perpendicular loops, two lifts and a sweeping helix.',
    pieces: circuit(`
      station station station station station flatToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25ToUp60:lift up60:lift up60ToUp25:lift up25:lift up25:lift up25:lift up25:lift
      up25:lift up25:lift up25ToFlat:lift flat:block

      flatToDown25 down25 down25ToDown60 down60ToDown25 down25 down25ToFlat flat flat flat
      verticalLoopRight

      flatToRightBank largeHelixRightDown largeRightBanked rightBankToFlat flatToDown25 down25 down25
      down25 down25 down25 down25 down25 down25ToFlat flat flatToUp25:lift up25:lift up25:lift
      up25:lift up25:lift up25:lift up25:lift up25ToFlat:lift

      flatToRightBank largeRightBanked rightBankToFlat mediumRight sBendLeft sBendLeft flat flat flat
      flat flat flat flat

      flat:block flatToDown25 down25ToDown60 down60ToDown25 down25 down25ToFlat flat flat
      verticalLoopRight

      flat flat flat flat flat flat flat flat flat flat flat flatToLeftBank largeLeftBanked
      leftBankToFlat flatToUp25 up25 up25 up25ToFlat flatToDown25 down25 down25 down25ToFlat
      flatToUp25 up25 up25ToFlat flatToDown25 down25 down25ToFlat flatToUp25 up25 up25ToFlat
      flatToDown25 down25 down25ToFlat flatToUp25 up25ToFlat flatToDown25 down25ToFlat onRidePhoto
      flat flat flat flatToLeftBank largeLeftBanked leftBankToFlat flatToDown25 down25 down25 down25
      down25ToFlat flat flat:block flatToLeftBank largeLeftBanked leftBankToFlat
    `),
  },
];
