import { RideType } from './ride-types';

/**
 * How much each open ride type adds to the park's suggested guest maximum (RCT2's ride-type
 * "bonus value"). Stalls and facilities count too, at much smaller values. Types missing here and
 * from the catalog's `guestGenerationBonus` use `DEFAULT_ATTRACTION_BONUS` or `DEFAULT_SHOP_BONUS`.
 */
export const RIDE_BONUS_VALUE: Readonly<Partial<Record<RideType, number>>> = {
  [RideType.MerryGoRound]: 45,
  [RideType.SwingingShip]: 35,
  [RideType.FerrisWheel]: 45,
  [RideType.Twist]: 40,
  [RideType.FoodStall]: 15,
  [RideType.DrinkStall]: 15,
  [RideType.InformationKiosk]: 15,
  [RideType.Toilets]: 5,
  [RideType.WoodenCoaster]: 105,
  [RideType.SteelLoopingCoaster]: 95,
  [RideType.HauntedHouse]: 22,
  [RideType.SpiralSlide]: 40,
  [RideType.TopSpin]: 55,
  [RideType.Enterprise]: 45,
  [RideType.GoKarts]: 55,
  [RideType.LogFlume]: 65,
  [RideType.RiverRapids]: 70,
  [RideType.MiniatureRailway]: 50,
  [RideType.Monorail]: 60,
  [RideType.Chairlift]: 55,
  [RideType.JuniorRollerCoaster]: 60,
  [RideType.WildMouseCoaster]: 55,
  [RideType.ObservationTower]: 45,
  [RideType.BurgerStall]: 15,
  [RideType.ChipsStall]: 15,
  [RideType.IceCreamStall]: 15,
  [RideType.CandyflossStall]: 15,
  [RideType.BalloonStall]: 15,
  [RideType.PizzaStall]: 15,
  [RideType.PopcornStall]: 15,
  [RideType.HatStall]: 15,
  [RideType.SouvenirStall]: 15,
};

/** Suggested-maximum bonus of an attraction type with no recorded RCT2 value. */
export const DEFAULT_ATTRACTION_BONUS = 40;
/** Suggested-maximum bonus of a stall or facility type with no recorded RCT2 value. */
export const DEFAULT_SHOP_BONUS = 8;
