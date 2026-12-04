import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK } from './calendar';
import { NO_TARGET, createLedger } from './ledger';
import { CAMPAIGNS, chargeCampaigns, startCampaign } from './marketing';

describe('campaign setup and expenses', () => {
  it.each([1, 6])('accepts %i weeks', (weeks) => {
    expect(startCampaign(createLedger(), 0, weeks)).toBe(true);
  });

  it.each([0, 7, 1.5])('refuses invalid durations (%i weeks)', (weeks) => {
    expect(startCampaign(createLedger(), 0, weeks)).toBe(false);
  });

  it('rejects IDs outside the catalog', () => {
    const ledger = createLedger();
    expect(startCampaign(ledger, CAMPAIGNS.length, 1)).toBe(false);
    expect(startCampaign(ledger, -1, 1)).toBe(false);
  });

  it('requires a nonnegative target for ride and food offers', () => {
    const ledger = createLedger();
    expect(startCampaign(ledger, 2, 2)).toBe(false);
    expect(startCampaign(ledger, 2, 2, -5)).toBe(false);
    expect(startCampaign(ledger, 2, 2, 7)).toBe(true);
    expect(startCampaign(ledger, 4, 2)).toBe(false);
    expect(startCampaign(ledger, 4, 2, 3)).toBe(true);
  });

  it('ignores a target for park-wide promotion', () => {
    const ledger = createLedger();
    expect(startCampaign(ledger, 0, 2, 9)).toBe(true);
    expect(ledger.activeCampaigns[0]?.targetId).toBe(NO_TARGET);
  });

  it.each([
    [0, 5_000],
    [1, 35_000],
    [2, 5_000],
    [3, 5_000],
    [4, 5_000],
    [5, 20_000],
    [6, 5_000],
    [7, 20_000],
  ])('bills campaign %i at %i cents a week', (id, cents) => {
    const ledger = createLedger();
    expect(startCampaign(ledger, id, 2, 9)).toBe(true);
    const startingCash = ledger.cash;
    for (let week = 1; week <= 3; week++) chargeCampaigns(ledger, week * TICKS_PER_WEEK);
    expect(ledger.cash).toBe(startingCash - 2 * cents);
    expect(ledger.activeCampaigns).toHaveLength(0);
  });
});
