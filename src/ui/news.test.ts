import { describe, expect, it } from 'vitest';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE, createSnapshot } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { RideState } from '../sim/rides/ride-store';
import { RideType } from '../sim/rides/ride-types';
import { ScenarioStatus } from '../sim/scenario/scenario';
import { NewsTracker } from './news';

function snap(
  tick: number,
  rides: Array<{ id: number; state: RideState; x?: number; y?: number }>,
  guests = 0,
): Snapshot {
  const s = createSnapshot({ guests: 8, staff: 0, vehicles: 0, litter: 0 });
  s.tick = tick;
  s.guests.count = guests;
  s.rides.count = rides.length;
  rides.forEach((ride, i) => {
    const o = i * RIDE_INFO_STRIDE;
    s.rideInfo[o + RideInfo.Id] = ride.id;
    s.rideInfo[o + RideInfo.Type] = RideType.MerryGoRound;
    s.rideInfo[o + RideInfo.State] = ride.state;
    s.rideInfo[o + RideInfo.RideX] = ride.x ?? 3;
    s.rideInfo[o + RideInfo.RideY] = ride.y ?? 4;
  });
  return s;
}

describe('news tracker', () => {
  it('reports nothing for the first snapshot it sees', () => {
    const news = new NewsTracker();
    expect(news.observe(snap(1, [{ id: 1, state: RideState.Open }]))).toEqual([]);
  });

  it('reports a breakdown with a target the player can click to find the ride', () => {
    const news = new NewsTracker();
    news.observe(snap(1, [{ id: 7, state: RideState.Open, x: 9, y: 2 }]));
    const [item] = news.observe(snap(2, [{ id: 7, state: RideState.Broken, x: 9, y: 2 }]));
    expect(item.text).toBe('Merry-Go-Round 8 has broken down');
    expect(item.target).toEqual({ rideId: 7, x: 9, y: 2 });
  });

  it('reports a newly built ride and a repaired ride', () => {
    const news = new NewsTracker();
    news.observe(snap(1, []));
    expect(news.observe(snap(2, [{ id: 2, state: RideState.Closed }]))[0].text).toBe(
      'Merry-Go-Round 3 has been built',
    );
    news.observe(snap(3, [{ id: 2, state: RideState.Broken }]));
    expect(news.observe(snap(4, [{ id: 2, state: RideState.Open }]))[0].text).toBe(
      'Merry-Go-Round 3 is back in service',
    );
  });

  it('announces a newly unlocked ride by name', () => {
    const news = new NewsTracker();
    const before = snap(1, []);
    news.observe(before);
    const after = snap(2, []);
    after.research.unlockedRides[RideType.WoodenCoaster] = 1;

    expect(news.observe(after).map((item) => item.text)).toEqual([
      'New ride/attraction now available: Wooden Coaster',
    ]);
  });

  it('reports guest count milestones once', () => {
    const news = new NewsTracker();
    news.observe(snap(1, [], 50));
    expect(news.observe(snap(2, [], 120)).map((n) => n.text)).toEqual([
      'Your park now has 100 guests',
    ]);
    expect(news.observe(snap(3, [], 130))).toEqual([]);
  });

  it('warns once while enough guests cannot find their way, and again after it clears', () => {
    const news = new NewsTracker();
    const lost = (tick: number, count: number) => {
      const s = snap(tick, []);
      s.economy.lostGuests = count;
      return news.observe(s).map((n) => n.text);
    };
    lost(1, 0);
    expect(lost(2, 5)).toEqual([
      "Guests can't find their way around. Connect the entrance to the rides with footpath.",
    ]);
    expect(lost(3, 9)).toEqual([]);
    expect(lost(4, 0)).toEqual([]);
    expect(lost(5, 6)).toHaveLength(1);
  });

  it('reports the scenario outcome', () => {
    const news = new NewsTracker();
    const before = snap(1, []);
    news.observe(before);
    const after = snap(2, []);
    after.scenario.status = ScenarioStatus.Won;
    expect(news.observe(after)[0].text).toBe('Objective achieved');
  });

  it('starts over when time runs backwards, as after loading a save', () => {
    const news = new NewsTracker();
    news.observe(snap(500, [{ id: 1, state: RideState.Open }]));
    expect(news.observe(snap(10, [{ id: 1, state: RideState.Broken }]))).toEqual([]);
  });

  it('keeps the most recent messages first and caps history', () => {
    const news = new NewsTracker(3);
    news.observe(snap(1, []));
    for (let i = 1; i <= 5; i++) news.observe(snap(1 + i, [{ id: i, state: RideState.Closed }]));
    expect(news.history).toHaveLength(3);
    expect(news.history[0].text).toContain(' 6 ');
  });

  it('categorizes drowning and coaster crash parkNews items distinctly without colliding on the same tick', () => {
    const news = new NewsTracker();
    news.observe(snap(1, [{ id: 1, state: RideState.Open }]));
    const next = snap(2, [{ id: 1, state: RideState.Broken }]);
    next.parkNews = [
      { tick: 2, awardId: 10_005, text: 'Guest 5 has drowned!', positive: false },
      {
        tick: 2,
        awardId: 20_001,
        text: '4 guests have died in an accident on Steel Looping Coaster 2!',
        positive: false,
      },
    ];
    const items = news.observe(next);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ category: 'guest', text: 'Guest 5 has drowned!' });
    expect(items[1]).toMatchObject({
      category: 'ride',
      text: '4 guests have died in an accident on Steel Looping Coaster 2!',
      target: { rideId: 1, x: 3, y: 4 },
    });
  });

  it('attaches live animal coordinates to animal parkNews items so clicking jumps to the animal', () => {
    const news = new NewsTracker();
    const base = createSnapshot({ guests: 0, staff: 0, animals: 2, vehicles: 0, litter: 0 });
    base.tick = 1;
    news.observe(base);
    const next = createSnapshot({ guests: 0, staff: 0, animals: 2, vehicles: 0, litter: 0 });
    next.tick = 2;
    next.animals.count = 1;
    next.animalIds[0] = 3;
    next.animals.data[0 * SNAPSHOT_STRIDE] = 14 * 256 + 128;
    next.animals.data[0 * SNAPSHOT_STRIDE + 1] = 22 * 256 + 128;
    // Negative awardId = -(1 + animalId * 8 + kind) -> -(1 + 3 * 8 + 1) = -26 (Escape)
    next.parkNews = [
      { tick: 2, awardId: -26, text: 'African Lion 3 has escaped!', positive: false },
    ];
    const items = news.observe(next);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      category: 'park',
      text: 'African Lion 3 has escaped!',
      target: { animalId: 3, x: 14, y: 22 },
    });
  });
});
