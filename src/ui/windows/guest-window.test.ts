import { describe, expect, it } from 'vitest';
import { World } from '../../sim/core/world';
import { VoucherKind } from '../../sim/economy/vouchers';
import { GuestState, recordRideHistory } from '../../sim/guests/guest-store';
import { CarriedItem, createSnapshot, writeSnapshot } from '../../worker/snapshot';
import {
  carriedItemsText,
  energyFraction,
  filterGuestSummary,
  guestDetailsText,
  guestSummaries,
  orderedHistory,
  thoughtAdvice,
  thoughtTone,
  voucherText,
} from './guest-window';

describe('guest vouchers', () => {
  it('names the ride or stall a carried voucher is for', () => {
    expect(voucherText(VoucherKind.FreeRide, 'Merry-Go-Round #3')).toBe(
      'Voucher: free ride on Merry-Go-Round #3',
    );
    expect(voucherText(VoucherKind.FreeFoodOrDrink, 'Burger Stall #7')).toBe(
      'Voucher: free food or drink at Burger Stall #7',
    );
  });

  it('says so when the guest carries no voucher', () => {
    expect(voucherText(VoucherKind.None, 'nothing')).toBe('Carrying no vouchers.');
  });
});

describe('carried items', () => {
  it('lists everything the guest carries', () => {
    expect(carriedItemsText(CarriedItem.Balloon | CarriedItem.Umbrella | CarriedItem.Map)).toBe(
      'Carrying: Balloon, Umbrella, Park Map',
    );
  });

  it('lists sunglasses and a cuddly toy', () => {
    expect(carriedItemsText(CarriedItem.Sunglasses | CarriedItem.CuddlyToy)).toBe(
      'Carrying: Sunglasses, Cuddly Toy',
    );
  });

  it('says so when the guest carries nothing', () => {
    expect(carriedItemsText(0)).toBe('Carrying no items.');
  });
});

describe('guest summary filters', () => {
  const guests = [
    { id: 4, thought: 2, tileX: 7, tileY: 3, rideIds: [11] },
    { id: 8, thought: 6, tileX: 7, tileY: 3, rideIds: [12, 11] },
    { id: 9, thought: 2, tileX: 1, tileY: 2, rideIds: [12] },
    { id: 10, thought: 13, tileX: 1, tileY: 2, rideIds: [] },
  ];

  it('filters guests by their latest thought', () => {
    expect(filterGuestSummary(guests, { kind: 'thought', value: 2 }).map((g) => g.id)).toEqual([
      4, 9,
    ]);
  });

  it('filters guests by the new RCT2 need thoughts', () => {
    expect(filterGuestSummary(guests, { kind: 'thought', value: 13 }).map((g) => g.id)).toEqual([
      10,
    ]);
  });

  it('filters guests by tile location', () => {
    expect(filterGuestSummary(guests, { kind: 'location', x: 7, y: 3 }).map((g) => g.id)).toEqual([
      4, 8,
    ]);
  });

  it('filters guests by any ride in their recent ride history', () => {
    expect(filterGuestSummary(guests, { kind: 'ride', value: 11 }).map((g) => g.id)).toEqual([
      4, 8,
    ]);
  });

  it('separates current riders, queued guests, and past visitors by their actual rides', () => {
    const world = new World({ seed: 4, width: 8, height: 8 });
    const firstRide = world.rides.slotToId[world.rides.spawn()];
    const secondRide = world.rides.slotToId[world.rides.spawn()];
    for (const [state, ride] of [
      [GuestState.Riding, firstRide],
      [GuestState.Queuing, firstRide],
      [GuestState.Waiting, firstRide],
      [GuestState.Riding, secondRide],
      [GuestState.Waiting, secondRide],
      [GuestState.Wandering, firstRide],
      [GuestState.Queuing, -1],
    ] as const) {
      const guest = world.guests.spawn();
      world.guests.cols.state[guest] = state;
      world.guests.cols.targetRide[guest] = ride;
      if (state === GuestState.Riding) recordRideHistory(world, guest, ride);
    }
    recordRideHistory(world, 5, firstRide);
    world.guests.cols.ridesTaken[5] = 1;
    const snapshot = createSnapshot({ guests: 8, staff: 0, vehicles: 0, litter: 0 });
    writeSnapshot(world, snapshot);
    const rows = guestSummaries(snapshot);
    const ids = (activity: 'recent' | 'riding' | 'queue', value?: number): number[] =>
      filterGuestSummary(rows, { kind: 'ride', value, activity }).map(({ id }) => id);

    expect(ids('riding', firstRide)).toEqual([0]);
    expect(ids('queue', firstRide)).toEqual([1, 2]);
    expect(ids('riding', secondRide)).toEqual([3]);
    expect(ids('queue')).toEqual([1, 2, 4]);
    expect(ids('recent', firstRide)).toEqual([0, 5]);
  });

  it.each([
    ['hunger', 75, 76],
    ['thirst', 75, 76],
    ['nausea', 128, 127],
    ['cash', 499, 500],
  ] as const)('matches guests with a %s concern at the threshold', (need, match, miss) => {
    const baseline = { hunger: 255, thirst: 255, nausea: 0, cash: 10_000 };
    const rows = [
      { ...guests[0]!, needs: { ...baseline, [need]: match } },
      { ...guests[1]!, needs: { ...baseline, [need]: miss } },
      guests[2]!,
    ];
    expect(filterGuestSummary(rows, { kind: 'need', value: need }).map(({ id }) => id)).toEqual([
      4,
    ]);
  });

  it('lists the first guest but skips missing guest ids', () => {
    expect(
      filterGuestSummary(
        [
          { id: -1, thought: 2, tileX: 7, tileY: 3, rideIds: [] },
          { id: 0, thought: 2, tileX: 7, tileY: 3, rideIds: [] },
          { id: 3, thought: 2, tileX: 7, tileY: 3, rideIds: [] },
        ],
        { kind: 'all' },
      ).map((g) => g.id),
    ).toEqual([0, 3]);
  });
});

describe('guest thoughts', () => {
  it('shows tired and low-cash thoughts in an individual guest detail view', () => {
    const text = guestDetailsText({
      happiness: 82,
      hunger: 12,
      thirst: 25,
      toilet: 160,
      nausea: 0,
      energy: 65,
      cash: 800,
      thoughts: [13, 14],
    });

    expect(text).toContain("I'm tired");
    expect(text).toContain("I'm running out of money");
  });
});

describe('guest history ordering', () => {
  it('returns nonempty ring entries newest first across cursor wraparound', () => {
    expect(orderedHistory(1, [5, 6, 7, 8])).toEqual([5, 8, 7, 6]);
  });

  it('returns no entries from an empty ring', () => {
    expect(orderedHistory(0, [0, 0, 0, 0])).toEqual([]);
  });

  it('distinguishes visitors to the first ride from guests who have not boarded', () => {
    const world = new World({ seed: 1, width: 8, height: 8 });
    world.guests.spawn();
    const rider = world.guests.spawn();
    const firstRide = world.rides.spawn();
    world.guests.cols.state[rider] = GuestState.Riding;
    recordRideHistory(world, rider, world.rides.slotToId[firstRide]);
    const snapshot = createSnapshot({ guests: 4, staff: 0, vehicles: 0, litter: 0 });

    writeSnapshot(world, snapshot);

    const guests = guestSummaries(snapshot);
    expect(guests.map(({ id }) => id)).toEqual([0, 1]);
    expect(filterGuestSummary(guests, { kind: 'ride', value: 0 }).map(({ id }) => id)).toEqual([1]);
  });
});

describe('energy bar', () => {
  it('spans the 32..128 energy range, empty at the minimum and full at the maximum', () => {
    expect(energyFraction(32)).toBe(0);
    expect(energyFraction(80)).toBe(0.5);
    expect(energyFraction(128)).toBe(1);
    expect(energyFraction(255)).toBe(1);
    expect(energyFraction(0)).toBe(0);
  });
});

describe('guest thought tones and actionable cues', () => {
  it('distinguishes complaints from positive thoughts and offers remedies', () => {
    expect(thoughtTone(1)).toBe('negative');
    expect(thoughtTone(16)).toBe('negative');
    expect(thoughtTone(6)).toBe('positive');
    expect(thoughtTone(11)).toBe('positive');
    expect(thoughtTone(0)).toBe('neutral');
    expect(thoughtAdvice(1)?.windowId).toBe('ride-select');
    expect(thoughtAdvice(16)?.windowId).toBe('staff');
    expect(thoughtAdvice(6)).toBeNull();
  });
});
