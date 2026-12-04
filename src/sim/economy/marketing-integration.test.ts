import { describe, expect, it } from 'vitest';
import { flatWorld, guestAt, layPath, row } from '../integration/fixtures';
import { setParkEntrance } from '../guests/park';
import { createGuestSystem } from '../guests/guest-system';
import { GuestState } from '../guests/guest-store';
import { createRide } from '../rides/ride-operations';
import { seatQueuedGuests } from '../rides/queue-system';
import { RideType } from '../rides/ride-types';
import { RideState } from '../rides/ride-store';
import { applyEconomyCommand, EconomyResult } from './actions';
import { TICKS_PER_WEEK } from './calendar';
import { economySystem } from './economy-system';
import { parkInputsSystem } from './park-inputs';
import { LedgerCategory, PriceMode } from './ledger';
import { VoucherKind } from './vouchers';

describe('park marketing', () => {
  it('charges overlapping campaigns on their own anniversaries and stops charging after expiry', () => {
    const world = flatWorld();
    const start = (campaignId: number, weeks: number) =>
      applyEconomyCommand(world, { type: 'startCampaign', campaignId, weeks });
    const total = () => world.economy.monthlyTotals[LedgerCategory.Marketing];

    world.tick = TICKS_PER_WEEK;
    expect(start(1, 2)).toBe(EconomyResult.Ok);
    economySystem.update(world);
    expect(total()).toBe(0);
    world.tick += 17;
    expect(start(0, 1)).toBe(EconomyResult.Ok);
    expect(start(0, 6)).not.toBe(EconomyResult.Ok);

    world.tick = 2 * TICKS_PER_WEEK;
    economySystem.update(world);
    expect(total()).toBe(-35_000);
    world.tick += 17;
    economySystem.update(world);
    expect(total()).toBe(-40_000);
    world.tick = 3 * TICKS_PER_WEEK;
    economySystem.update(world);
    expect(total()).toBe(-75_000);
    world.tick += 17;
    economySystem.update(world);
    expect(total()).toBe(-75_000);
  });

  it('recruits additional guests without advancing the park RNG for the roll or guest profile', () => {
    const makePark = () => {
      const world = flatWorld();
      layPath(world, row(5, 2, 9));
      expect(setParkEntrance(world, 2, 5)).toBe(true);
      return world;
    };
    const quiet = makePark();
    const promoted = makePark();
    expect(applyEconomyCommand(promoted, { type: 'startCampaign', campaignId: 1, weeks: 2 })).toBe(
      EconomyResult.Ok,
    );
    const guests = createGuestSystem();
    for (let tick = 0; tick < TICKS_PER_WEEK && promoted.guests.count === 0; tick++) {
      quiet.tick = promoted.tick = tick;
      guests.update(quiet);
      guests.update(promoted);
    }
    expect(promoted.guests.count).toBe(1);
    expect(quiet.guests.count).toBe(0);
    expect(promoted.rng.state).toEqual(quiet.rng.state);
  });

  it('recruits for wildlife when the park has viewable exhibits and aims guests at them', () => {
    const world = flatWorld();
    layPath(world, row(5, 2, 9));
    expect(setParkEntrance(world, 2, 5)).toBe(true);
    world.scenario.zoo = { enabled: true };
    const habitat = world.map.index(6, 6);
    const viewingTile = world.map.index(6, 5);
    world.exhibits = {
      exhibitOf: (tile) => (tile === habitat ? 1 : 0),
      composition: () => undefined,
      viewingTiles: (id) => (id === 1 ? [viewingTile] : []),
    };
    const animal = world.animals.spawn();
    world.animals.cols.exhibit[animal] = 1;
    world.animals.cols.x[animal] = 6 * 256 + 128;
    world.animals.cols.y[animal] = 6 * 256 + 128;
    world.animals.cols.happiness[animal] = 220;
    parkInputsSystem.update(world);
    expect(applyEconomyCommand(world, { type: 'startCampaign', campaignId: 7, weeks: 1 })).toBe(
      EconomyResult.Ok,
    );
    const guests = createGuestSystem();
    for (let tick = 0; tick < TICKS_PER_WEEK && world.guests.count === 0; tick++) {
      world.tick = tick;
      guests.update(world);
    }
    expect(world.guests.count).toBe(1);
    expect(world.guests.cols.voucherKind[0]).toBe(VoucherKind.None);
    expect(world.guests.cols.viewingGoal[0]).toBe(viewingTile + 1);
  });

  it('sells one half-price ticket to a promoted guest and charges full fare on a repeat ride', () => {
    const world = flatWorld();
    layPath(world, row(5, 2, 9));
    expect(setParkEntrance(world, 2, 5)).toBe(true);
    const id = createRide(world, RideType.MerryGoRound, 12, 12);
    const ride = world.rides.idToSlot[id];
    world.rides.cols.state[ride] = RideState.Open;
    world.rides.cols.price[ride] = 301;
    world.economy.priceMode = PriceMode.PerRide;
    expect(
      applyEconomyCommand(world, {
        type: 'startCampaign',
        campaignId: 6,
        weeks: 1,
        targetId: id,
      }),
    ).toBe(EconomyResult.Ok);

    const guests = createGuestSystem();
    for (let tick = 0; tick < TICKS_PER_WEEK && world.guests.count === 0; tick++) {
      world.tick = tick;
      guests.update(world);
    }
    expect(world.guests.count).toBe(1);
    const guest = world.guests.cols;
    const cash = guest.cash[0];
    for (let trip = 0; trip < 2; trip++) {
      guest.state[0] = GuestState.Waiting;
      guest.targetRide[0] = id;
      expect(seatQueuedGuests(world, ride, 1, trip)).toBe(1);
      expect(guest.cash[0]).toBe(cash - 150 - trip * 301);
    }
    expect(world.economy.monthlyTotals[LedgerCategory.RideTickets]).toBe(451);
  });

  it('does not carry a paid ride voucher to a different ride', () => {
    const world = flatWorld();
    const rideId = createRide(world, RideType.MerryGoRound, 10, 10);
    const otherId = createRide(world, RideType.MerryGoRound, 18, 18);
    const guestSlot = guestAt(world, 2, 5);
    const g = world.guests.cols;
    const other = world.rides.idToSlot[otherId];
    world.rides.cols.price[other] = 300;
    world.economy.priceMode = PriceMode.PerRide;
    g.voucherKind[guestSlot] = 5;
    g.voucherTarget[guestSlot] = rideId;
    g.cash[guestSlot] = 300;
    g.state[guestSlot] = GuestState.Waiting;
    g.targetRide[guestSlot] = otherId;
    expect(seatQueuedGuests(world, other, 1, 1)).toBe(1);
    expect(g.cash[guestSlot]).toBe(0);
    expect(g.voucherTarget[guestSlot]).toBe(rideId);
  });
});
