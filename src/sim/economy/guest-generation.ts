import type { World } from '../core/world';
import {
  DEFAULT_ATTRACTION_BONUS,
  DEFAULT_SHOP_BONUS,
  RIDE_BONUS_VALUE,
} from '../rides/ride-bonus-value';
import { getRideValueCents, isServingGuests, isShopCategory } from '../rides/ride-operations';
import { RIDE_CATALOG, type RideType } from '../rides/ride-types';
import { gateAdmissionCents, ridePricingEnabled } from './api';
import { AWARDS } from './awards';
import { CAMPAIGNS, ZOO_CAMPAIGN_ID } from './marketing';
import { VoucherKind } from './vouchers';
import type { ActiveAward, ActiveCampaign, GuestGeneration } from './ledger';

/** Guest generation rolls against this many outcomes every tick. */
export const GENERATION_ROLL_RANGE = 65_536;
const BASE_PROBABILITY = 50;
const RATING_FLOOR = 200;
const RATING_SPAN = 650;
/** Beyond this many guests in the park, arrivals are cut again. */
const HARD_GUEST_LIMIT = 52_000;
const MAX_SUGGESTED_GUESTS = 65_535;
/** Entry-fee thresholds under which a free or half-price entry campaign draws few extra guests. */
const FREE_ENTRY_FEE_FLOOR_CENTS = 400;
const HALF_PRICE_ENTRY_FEE_FLOOR_CENTS = 600;
const FREE_RIDE_PRICE_FLOOR_CENTS = 30;

export interface GenerationFactors {
  parkRating: number;
  /** Guests in the park. */
  guests: number;
  suggestedGuestMax: number;
  entranceFeeCents: number;
  rideValueForMoney: number;
  awards: readonly ActiveAward[];
  tick: number;
}

/**
 * Chance, out of `GENERATION_ROLL_RANGE`, that a guest arrives on a given tick: 50 plus the rating
 * above 200 (at most 650), quartered while the park is over its suggested maximum, quartered
 * again for an entrance fee above the total value of open rides (and again above twice it), then
 * raised or lowered by a quarter for each current award.
 */
export function guestGenerationProbability(f: GenerationFactors): number {
  let probability =
    BASE_PROBABILITY + Math.min(RATING_SPAN, Math.max(0, f.parkRating - RATING_FLOOR));
  if (f.guests > f.suggestedGuestMax) probability = Math.trunc(probability / 4);
  if (f.guests > HARD_GUEST_LIMIT) probability = Math.trunc(probability / 4);
  if (f.entranceFeeCents > f.rideValueForMoney) {
    probability = Math.trunc(probability / 4);
    if (Math.trunc(f.entranceFeeCents / 2) > f.rideValueForMoney) {
      probability = Math.trunc(probability / 4);
    }
  }
  for (const active of f.awards) {
    if (active.expiresTick <= f.tick) continue;
    const award = AWARDS[active.awardId];
    if (!award) continue;
    const quarter = Math.trunc(probability / 4);
    probability += award.positive ? quarter : -quarter;
  }
  return probability;
}

/** Sum of the ride-type bonus of every open, working ride, stall and facility. */
export function suggestedGuestMaximum(world: World): number {
  let total = 0;
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (!isServingGuests(world, slot)) continue;
    const type = world.rides.cols.typeId[slot] as RideType;
    const definition = RIDE_CATALOG[type];
    total +=
      definition?.guestGenerationBonus ??
      RIDE_BONUS_VALUE[type] ??
      (definition && isShopCategory(definition.category)
        ? DEFAULT_SHOP_BONUS
        : DEFAULT_ATTRACTION_BONUS);
  }
  if (world.scenario.zoo?.enabled) total += world.economy.inputs.zooAppeal ?? 0;
  return Math.min(MAX_SUGGESTED_GUESTS, total);
}

/**
 * Twice the summed value of open rides beyond what they charge, in cents. An entrance fee above
 * this makes the park look overpriced to arriving guests.
 */
export function totalRideValueForMoney(world: World): number {
  const perRide = ridePricingEnabled(world);
  let total = 0;
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (!isServingGuests(world, slot)) continue;
    const definition = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
    if (!definition || isShopCategory(definition.category)) continue;
    let value = getRideValueCents(world, world.rides.slotToId[slot]);
    if (perRide) value -= world.rides.cols.price[slot];
    if (value > 0) total += value * 2;
  }
  if (world.scenario.zoo?.enabled) total += (world.economy.inputs.zooAppeal ?? 0) * 10;
  return total;
}

/** Recomputes the cached generation figures; run on the rating refresh cadence. */
export function refreshGuestGeneration(world: World): void {
  const l = world.economy;
  const suggested = suggestedGuestMaximum(world);
  const rideValueForMoney = totalRideValueForMoney(world);
  const generation: GuestGeneration = {
    probability: guestGenerationProbability({
      parkRating: l.parkRating,
      guests: world.guests.count,
      suggestedGuestMax: suggested,
      entranceFeeCents: gateAdmissionCents(world),
      rideValueForMoney,
      awards: l.activeAwards,
      tick: world.tick,
    }),
    suggestedGuestMax: suggested,
    rideValueForMoney,
  };
  l.guestGeneration = generation;
}

/** Effective additional arrival chance for an active offer. */
export function campaignGenerationProbability(world: World, active: ActiveCampaign): number {
  const campaign = CAMPAIGNS[active.id];
  const probability = campaign.guestsPerTick;
  if (active.id === ZOO_CAMPAIGN_ID) {
    const appeal = world.economy.inputs.zooAppeal ?? 0;
    return Math.min(probability, appeal * 5);
  }
  if (campaign.target !== 'none') {
    if (!world.rides.isAlive(active.targetId)) return 0;
    const slot = world.rides.idToSlot[active.targetId];
    if (!isServingGuests(world, slot)) return 0;
    if (
      campaign.voucher === VoucherKind.FreeRide ||
      campaign.voucher === VoucherKind.HalfPriceRide
    ) {
      const price = ridePricingEnabled(world) ? world.rides.cols.price[slot] : 0;
      return price < FREE_RIDE_PRICE_FLOOR_CENTS ? Math.trunc(probability / 8) : probability;
    }
  }
  const fee = gateAdmissionCents(world);
  if (
    (campaign.voucher === VoucherKind.FreeEntry && fee < FREE_ENTRY_FEE_FLOOR_CENTS) ||
    (campaign.voucher === VoucherKind.HalfPriceEntry && fee < HALF_PRICE_ENTRY_FEE_FLOOR_CENTS)
  )
    return Math.trunc(probability / 8);
  return probability;
}
