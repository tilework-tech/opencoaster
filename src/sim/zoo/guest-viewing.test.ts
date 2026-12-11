import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { hashWorld } from '../core/hash';
import { setPersonPosition } from '../core/person-position';
import type { World } from '../core/world';
import { economySystem } from '../economy/economy-system';
import { completedMonthTotal, LedgerCategory, rollMonth } from '../economy/ledger';
import { parkInputsSystem } from '../economy/park-inputs';
import { GuestState, GuestThought, HEADING_NONE, recordThought } from '../guests/guest-store';
import { createGuestSystem } from '../guests/guest-system';
import { flatWorld, layPath, row } from '../integration/fixtures';
import { PathAddition, setPathAddition } from '../map/paths';
import { AnimalPoseState } from './animal-presentation';
import { AnimalFlag } from './animal-store';

function installExhibits(world: World) {
  const { map } = world;
  world.exhibits = {
    exhibitOf: (tile) => {
      const x = tile % map.width;
      const y = Math.floor(tile / map.width);
      if (y === 4 && x >= 6 && x <= 7) return 1;
      if (y === 4 && x >= 10 && x <= 11) return 2;
      return 0;
    },
    composition: () => undefined,
    viewingTiles: (id) => (id === 1 ? [map.index(6, 3)] : id === 2 ? [map.index(10, 3)] : []),
  };
}

function makePark(seed = 194, { sign = false, box = false, happiness = 255, enabled = true } = {}) {
  const world = flatWorld(16, seed);
  world.tick = 4;
  world.scenario.zoo = { enabled };
  installExhibits(world);
  layPath(world, [...row(3, 2, 6), [4, 2], [4, 4], [10, 3]]);
  for (const [exhibit, x] of [
    [1, 6],
    [2, 10],
  ]) {
    const slot = world.animals.spawn();
    world.animals.cols.x[slot] = x * 256 + 128;
    world.animals.cols.y[slot] = 4 * 256 + 128;
    world.animals.cols.exhibit[slot] = exhibit;
    world.animals.cols.happiness[slot] = exhibit === 1 ? happiness : 255;
  }
  // The box stands on the viewing path itself and the sign on the path joined beside it.
  if (sign) expect(setPathAddition(world.map, 5, 3, PathAddition.InfoSign)).toBe(true);
  if (box) expect(setPathAddition(world.map, 6, 3, PathAddition.DonationBox)).toBe(true);
  const slot = world.guests.spawn();
  const g = world.guests.cols;
  expect(setPersonPosition(world, 'guest', world.guests.slotToId[slot], 4, 3)).toBe(true);
  g.heading[slot] = HEADING_NONE;
  g.happiness[slot] = g.happinessTarget[slot] = 220;
  g.energy[slot] = 110;
  g.hunger[slot] = g.thirst[slot] = 230;
  g.cash[slot] = 10_000;
  return world;
}

const guests = createGuestSystem();
function tick(world: World) {
  guests.update(world);
  world.tick += 4;
}

function until(world: World, condition: () => boolean) {
  while (world.tick < 1800 && !condition()) tick(world);
  expect(condition()).toBe(true);
}

function visit(world: World) {
  until(world, () => world.guests.cols.state[0] === GuestState.Viewing);
  until(world, () => world.guests.cols.state[0] === GuestState.Wandering);
}

describe('zoo guest visits', () => {
  it('walks through a junction to a reachable exhibit and watches without drawing from the PRNG', () => {
    const world = makePark();
    const broken = world.map.index(3, 3);
    world.map.removeElement(broken, world.map.pathElement(broken, -1));
    layPath(world, [
      [2, 2],
      [3, 2],
      [2, 4],
      [3, 4],
    ]);
    expect(setPersonPosition(world, 'guest', 0, 2, 3)).toBe(true);
    const before = [...world.rng.state];
    visit(world);
    const g = world.guests.cols;
    expect(g.x[0] >> 8).toBe(6);
    expect(g.y[0] >> 8).toBe(3);
    expect(g.happinessTarget[0]).toBeGreaterThan(220);
    expect([g.thought0[0], g.thought1[0], g.thought2[0], g.thought3[0]]).toContain(
      GuestThought.EnjoyedAnimals,
    );
    expect([...world.rng.state]).toEqual(before);
  });

  it('chooses between reachable exhibits based on distance, popularity, welfare, juveniles and novelty', () => {
    const select = (change: (world: World) => void) => {
      const world = makePark();
      layPath(world, row(3, 7, 9));
      change(world);
      until(world, () => world.guests.cols.state[0] === GuestState.Viewing);
      return world.guests.cols.x[0] >> 8;
    };

    expect(select(() => undefined)).toBe(6);
    expect(
      select((world) => {
        world.animals.cols.species[1] = 1;
        world.zooSpecies = { 1: { popularity: 150 } };
      }),
    ).toBe(10);
    expect(
      select((world) => {
        world.animals.cols.happiness[0] = 100;
      }),
    ).toBe(10);
    expect(
      select((world) => {
        world.animals.cols.flags[1] = AnimalFlag.Juvenile;
      }),
    ).toBe(10);
    expect(
      select((world) => {
        world.guests.cols.lastExhibit[0] = 1;
      }),
    ).toBe(10);
    expect(
      select((world) => {
        const secondAnimal = world.animals.spawn();
        for (const col of Object.values(world.animals.cols)) col[secondAnimal] = col[1];
        world.animals.cols.x[secondAnimal] += 256;
        const thirdAnimal = world.animals.spawn();
        for (const col of Object.values(world.animals.cols)) col[thirdAnimal] = col[1];
      }),
    ).toBe(10);
  });

  it('reacts negatively to poor animal welfare and cancels viewing when a guest is moved', () => {
    const unhappy = makePark(5, { happiness: 20 });
    visit(unhappy);
    expect(unhappy.guests.cols.happinessTarget[0]).toBeLessThan(220);
    const g = unhappy.guests.cols;
    expect([g.thought0[0], g.thought1[0], g.thought2[0], g.thought3[0]]).toContain(
      GuestThought.ConcernedForAnimals,
    );

    const moved = makePark(5, { sign: true, box: true });
    until(moved, () => moved.guests.cols.state[0] === GuestState.Viewing);
    expect(setPersonPosition(moved, 'guest', 0, 2, 10)).toBe(true);
    while (moved.tick < 350) tick(moved);
    expect(moved.guests.cols.education[0]).toBe(0);
    expect(moved.economy.monthlyTotals[LedgerCategory.Donations]).toBe(0);
  });

  it('uses an exhibit sign to educate and boost donations, with equal guest debits and park receipts', () => {
    let educatedDonations = 0;
    let ordinaryDonations = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const educated = makePark(seed, { sign: true, box: true });
      const unsigned = makePark(seed, { box: true });
      const rng = [...educated.rng.state];
      visit(educated);
      expect([...educated.rng.state]).toEqual(rng);
      visit(unsigned);
      expect(educated.guests.cols.education[0]).toBeGreaterThan(0);
      expect(unsigned.guests.cols.education[0]).toBe(0);
      const donation = educated.economy.monthlyTotals[LedgerCategory.Donations];
      expect(10_000 - educated.guests.cols.cash[0]).toBe(donation);
      expect(educated.exhibitMetadata.get(1)?.donationTotal ?? 0).toBe(donation);
      const receipts = educated.visualEvents.recent(educated.tick);
      if (donation > 0)
        expect(receipts).toEqual([expect.objectContaining({ kind: 'cash', value: donation })]);
      else expect(receipts).toEqual([]);
      educatedDonations += donation;
      ordinaryDonations += unsigned.economy.monthlyTotals[LedgerCategory.Donations];
    }
    expect(educatedDonations).toBeGreaterThan(ordinaryDonations);
    const noBox = makePark(1, { sign: true });
    visit(noBox);
    expect(noBox.guests.cols.cash[0]).toBe(10_000);
  });

  it('remembers visible play through a save and increases successful donations without drawing RNG', () => {
    const watch = (box: boolean, cash: number, play: 'visible' | 'distant' | 'none') => {
      const world = makePark(71, { sign: true, box });
      if (play === 'distant') {
        const inner = world.exhibits.exhibitOf;
        world.exhibits.exhibitOf = (tile) => (tile === world.map.index(12, 4) ? 1 : inner(tile));
      }
      const g = world.guests.cols;
      g.cash[0] = cash;
      recordThought(world, 0, GuestThought.BoughtRidePhoto);
      const rng = [...world.rng.state];
      until(world, () => g.state[0] === GuestState.Viewing);
      if (play === 'visible') world.animals.cols.state[0] = AnimalPoseState.Playing;
      if (play === 'distant') {
        const distant = world.animals.spawn();
        world.animals.cols.x[distant] = 12 * 256 + 128;
        world.animals.cols.y[distant] = 4 * 256 + 128;
        world.animals.cols.exhibit[distant] = 1;
        world.animals.cols.state[distant] = AnimalPoseState.Playing;
      }
      tick(world);
      world.animals.cols.state[0] = AnimalPoseState.Idle;
      const loaded = deserialize(serialize(world));
      installExhibits(loaded);
      loaded.exhibits.exhibitOf = world.exhibits.exhibitOf;
      for (const candidate of [world, loaded]) {
        until(candidate, () => candidate.guests.cols.state[0] === GuestState.Wandering);
        expect([...candidate.rng.state]).toEqual(rng);
      }
      expect(hashWorld(loaded)).toBe(hashWorld(world));
      const donated = loaded.economy.monthlyTotals[LedgerCategory.Donations];
      const guest = loaded.guests.cols;
      expect(cash - guest.cash[0]).toBe(donated);
      const thoughts = [guest.thought0[0], guest.thought1[0], guest.thought2[0], guest.thought3[0]];
      expect(thoughts).toContain(GuestThought.BoughtRidePhoto);
      expect(thoughts.includes(GuestThought.SawAnimalPlay)).toBe(play === 'visible');
      return donated;
    };
    const ordinary = watch(true, 10_000, 'none');
    expect(ordinary).toBeGreaterThan(0);
    expect(watch(true, 10_000, 'visible')).toBeGreaterThan(ordinary);
    expect(watch(true, 10_000, 'distant')).toBe(ordinary);
    expect(watch(false, 10_000, 'visible')).toBe(0);
    expect(watch(true, 20, 'visible')).toBe(20);
  });

  it('drops a visit when its viewing path is removed', () => {
    const world = makePark(71, { sign: true, box: true });
    until(world, () => world.guests.cols.state[0] === GuestState.Viewing);
    const tile = world.map.index(6, 3);
    world.map.removeElement(tile, world.map.pathElement(tile, -1));
    tick(world);
    expect(world.guests.cols.state[0]).toBe(GuestState.Wandering);
    expect(world.guests.cols.education[0]).toBe(0);
    expect(world.economy.monthlyTotals[LedgerCategory.Donations]).toBe(0);
  });

  it('boosts donations for a visible juvenile until it matures without drawing RNG', () => {
    const watch = (stage: 'juvenile' | 'matured' | 'adult') => {
      const world = makePark(71, { sign: true, box: true });
      if (stage !== 'adult') world.animals.cols.flags[0] = AnimalFlag.Juvenile;
      const rng = [...world.rng.state];
      until(world, () => world.guests.cols.state[0] === GuestState.Viewing);
      if (stage === 'matured') world.animals.cols.flags[0] = 0;
      until(world, () => world.guests.cols.state[0] === GuestState.Wandering);
      const donated = world.economy.monthlyTotals[LedgerCategory.Donations];
      expect(10_000 - world.guests.cols.cash[0]).toBe(donated);
      expect([...world.rng.state]).toEqual(rng);
      return donated;
    };
    const ordinary = watch('adult');
    expect(ordinary).toBeGreaterThan(0);
    expect(watch('juvenile')).toBe(ordinary + Math.floor(ordinary / 4));
    expect(watch('matured')).toBe(ordinary);
  });

  it('uses only enabled exhibits to improve zoo park rating and arrival capacity', () => {
    const zoo = makePark();
    const ordinary = makePark(194, { enabled: false });
    const connected = makePark();
    layPath(connected, row(3, 7, 9));
    for (const world of [zoo, ordinary, connected]) {
      world.tick = 512;
      parkInputsSystem.update(world);
      economySystem.update(world);
    }
    expect(zoo.economy.parkRating).toBeGreaterThan(ordinary.economy.parkRating);
    expect(connected.economy.parkRating).toBeGreaterThan(zoo.economy.parkRating);
    expect(zoo.economy.guestGeneration.suggestedGuestMax).toBeGreaterThan(
      ordinary.economy.guestGeneration.suggestedGuestMax,
    );
    expect(zoo.economy.guestGeneration.probability).toBeGreaterThan(
      ordinary.economy.guestGeneration.probability,
    );
    tick(ordinary);
    expect(ordinary.guests.cols.state[0]).not.toBe(GuestState.Viewing);
  });

  it('defaults v44 zoo guests to no visit progress and lets them start viewing', () => {
    const world = makePark(5, { sign: true });
    const loaded = deserialize(withoutColumns(serialize(world), 44, allWorldViews(world), []));
    installExhibits(loaded);
    visit(loaded);
    expect(loaded.guests.cols.education[0]).toBeGreaterThan(0);
  });

  it('continues a seeded visit across save/load and retains category-keyed donation history', () => {
    const options = { sign: true, box: true };
    const first = makePark(71, options);
    const second = makePark(71, options);
    for (const world of [first, second]) {
      until(world, () => world.guests.cols.state[0] === GuestState.Viewing);
      tick(world);
    }
    expect(hashWorld(first)).toBe(hashWorld(second));
    const loaded = deserialize(serialize(first));
    installExhibits(loaded);
    expect(hashWorld(loaded)).toBe(hashWorld(first));
    for (const world of [first, second, loaded]) {
      until(world, () => world.guests.cols.state[0] === GuestState.Wandering);
      rollMonth(world.economy);
    }
    expect(hashWorld(loaded)).toBe(hashWorld(first));
    expect(hashWorld(second)).toBe(hashWorld(first));
    expect(10_000 - loaded.guests.cols.cash[0]).toBeGreaterThan(0);
    const restored = deserialize(serialize(loaded));
    expect(completedMonthTotal(restored.economy, LedgerCategory.Donations)).toBe(
      10_000 - loaded.guests.cols.cash[0],
    );
    expect(hashWorld(restored)).toBe(hashWorld(loaded));
  });

  describe('Donation Box path additions', () => {
    /** Donations from one seeded visit to exhibit 1 with a box on path `(x, 3)` and no sign. */
    const donate = (x: number | null, seed = 71) => {
      const world = makePark(seed);
      if (x !== null) expect(setPathAddition(world.map, x, 3, PathAddition.DonationBox)).toBe(true);
      visit(world);
      expect(world.guests.cols.lastExhibit[0]).toBe(1);
      const total = world.economy.monthlyTotals[LedgerCategory.Donations];
      expect(10_000 - world.guests.cols.cash[0]).toBe(total);
      expect(world.exhibitMetadata.get(1)?.donationTotal ?? 0).toBe(total);
      expect(world.exhibitMetadata.get(2)?.donationTotal ?? 0).toBe(0);
      return { total, world };
    };

    it("earns from a box on the viewing path beside the exhibit (Amol's layout)", () => {
      // [exhibit (6,4)] [path with box (6,3)]
      const { total, world } = donate(6);
      expect(total).toBeGreaterThan(0);
      expect(world.visualEvents.recent(world.tick)).toEqual([
        expect.objectContaining({ kind: 'cash', value: total }),
      ]);
    });

    it('earns the same from a box on the path joined to the viewing tile', () => {
      expect(donate(5).total).toBe(donate(6).total);
    });

    it('earns nothing from a box two tiles along or at another exhibit', () => {
      expect(donate(4).total).toBe(0);
      expect(donate(10).total).toBe(0);
      expect(donate(null).total).toBe(0);
    });
  });
});
