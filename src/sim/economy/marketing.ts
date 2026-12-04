import { LedgerCategory, NO_TARGET, post } from './ledger';
import type { ActiveCampaign, Ledger, LedgerSave } from './ledger';
import type { World } from '../core/world';
import { TICKS_PER_WEEK } from './calendar';
import { VoucherKind } from './vouchers';

/** What a campaign points guests at: the whole park, one ride, or one food or drink item. */
export type CampaignTarget = 'none' | 'ride' | 'item';

export interface CampaignDef {
  name: string;
  target: CampaignTarget;
  weeklyCostCents: number;
  /** Chance per tick, out of 65536, that the running campaign draws an extra guest. */
  guestsPerTick: number;
  /** What each guest the campaign attracts carries. */
  voucher: VoucherKind;
}

/**
 * The six RCT2 campaign families, in manual order; the index is the campaign id. Weekly prices
 * follow the RCT2 price table (docs/mechanics/research-marketing.md; DECISIONS.md). Each campaign draws extra guests at its own
 * per-tick chance, in the original game's proportions (free entry 400, free rides 300, park
 * advertising 250, half-price entry, free food and ride advertising 200).
 */
export const CAMPAIGNS: readonly CampaignDef[] = [
  {
    name: 'Free park-entry vouchers',
    target: 'none',
    weeklyCostCents: 5_000,
    guestsPerTick: 400,
    voucher: VoucherKind.FreeEntry,
  },
  {
    name: 'Park advertising',
    target: 'none',
    weeklyCostCents: 35_000,
    guestsPerTick: 250,
    voucher: VoucherKind.None,
  },
  {
    name: 'Free ride vouchers',
    target: 'ride',
    weeklyCostCents: 5_000,
    guestsPerTick: 300,
    voucher: VoucherKind.FreeRide,
  },
  {
    name: 'Half-price park-entry vouchers',
    target: 'none',
    weeklyCostCents: 5_000,
    guestsPerTick: 200,
    voucher: VoucherKind.HalfPriceEntry,
  },
  {
    name: 'Free food or drink vouchers',
    target: 'item',
    weeklyCostCents: 5_000,
    guestsPerTick: 200,
    voucher: VoucherKind.FreeFoodOrDrink,
  },
  {
    name: 'Selected-ride advertising',
    target: 'ride',
    weeklyCostCents: 20_000,
    guestsPerTick: 200,
    voucher: VoucherKind.None,
  },
  {
    name: 'Half-price ride vouchers',
    target: 'ride',
    weeklyCostCents: 5_000,
    guestsPerTick: 200,
    voucher: VoucherKind.HalfPriceRide,
  },
  {
    name: 'Zoo Wildlife Ad Campaign',
    target: 'none',
    weeklyCostCents: 20_000,
    guestsPerTick: 250,
    voucher: VoucherKind.None,
  },
];

export const ZOO_CAMPAIGN_ID = 7;

export const MIN_CAMPAIGN_WEEKS = 1;
export const MAX_CAMPAIGN_WEEKS = 6;

/** Starts a new offer for its full duration, measured from the launch tick. */
export function startCampaign(
  ledger: Ledger,
  id: number,
  weeks: number,
  targetId = NO_TARGET,
  tick = 0,
): boolean {
  const def = Number.isInteger(id) ? CAMPAIGNS[id] : undefined;
  if (!def || !validDuration(weeks) || ledger.activeCampaigns.some((active) => active.id === id)) {
    return false;
  }
  if (def.target !== 'none' && (!Number.isSafeInteger(targetId) || targetId < 0)) return false;
  ledger.activeCampaigns.push({
    id,
    weeksLeft: weeks,
    targetId: def.target === 'none' ? NO_TARGET : targetId,
    nextChargeTick: tick + TICKS_PER_WEEK,
  });
  return true;
}

function validDuration(weeks: number): boolean {
  return Number.isInteger(weeks) && weeks >= MIN_CAMPAIGN_WEEKS && weeks <= MAX_CAMPAIGN_WEEKS;
}

/** Bills each campaign on its own weekly anniversary and removes expired campaigns. */
export function chargeCampaigns(ledger: Ledger, tick: number): void {
  const campaigns = ledger.activeCampaigns;
  for (let index = campaigns.length - 1; index >= 0; index--) {
    const active = campaigns[index];
    if (tick < active.nextChargeTick) continue;
    post(ledger, LedgerCategory.Marketing, -CAMPAIGNS[active.id].weeklyCostCents);
    active.weeksLeft--;
    if (active.weeksLeft === 0) campaigns.splice(index, 1);
    else active.nextChargeTick += TICKS_PER_WEEK;
  }
}

export function cancelCampaignsForRide(ledger: Ledger, rideId: number): void {
  const campaigns = ledger.activeCampaigns;
  for (let index = campaigns.length - 1; index >= 0; index--) {
    if (campaigns[index].targetId === rideId) campaigns.splice(index, 1);
  }
}

/** Older offers were billed at park calendar boundaries. Keep that first due date on import. */
export function restoreCampaigns(world: World, saved: LedgerSave): void {
  const { economy: ledger, tick } = world;
  const { campaignId, campaignWeeksLeft, campaignTarget } = saved;
  const legacy: ActiveCampaign[] =
    campaignId !== undefined && campaignWeeksLeft !== undefined
      ? [
          {
            id: campaignId,
            weeksLeft: campaignWeeksLeft,
            targetId: campaignTarget ?? NO_TARGET,
            nextChargeTick: Math.max(1, Math.ceil(tick / TICKS_PER_WEEK)) * TICKS_PER_WEEK,
          },
        ]
      : [];
  const stored = Array.isArray(saved.activeCampaigns) ? saved.activeCampaigns : legacy;
  ledger.activeCampaigns.length = 0;
  for (const active of stored) {
    const def = active && Number.isInteger(active.id) ? CAMPAIGNS[active.id] : undefined;
    if (
      !def ||
      !validDuration(active.weeksLeft) ||
      !Number.isSafeInteger(active.nextChargeTick) ||
      active.nextChargeTick < tick ||
      (def.target !== 'none' &&
        (!Number.isSafeInteger(active.targetId) || !world.rides.isAlive(active.targetId))) ||
      ledger.activeCampaigns.some(({ id }) => id === active.id)
    )
      continue;
    ledger.activeCampaigns.push({
      id: active.id,
      weeksLeft: active.weeksLeft,
      targetId: def.target === 'none' ? NO_TARGET : active.targetId,
      nextChargeTick: active.nextChargeTick,
    });
  }
}
