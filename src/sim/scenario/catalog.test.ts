import {
  SCENERY_RESEARCH_CATEGORY,
  sceneryResearchAvailable,
  sceneryResearchName,
  sceneryThemeResearchId,
} from '../research/scenery-research';
import { WORLD_SCENERY, WORLD_THEMES } from '../map/scenery/themes/world';
import { prepareSandbox } from './sandbox';
import { catalogIdOwner } from '../core/catalog-ids';
import { describe, expect, it } from 'vitest';
import { LedgerCategory } from '../economy/ledger';
import { World } from '../core/world';
import { IMPORTED_ID, SANDBOX_ID, ObjectiveKind } from './scenario';
import { applyScenario } from './scenario';
import { SCENARIOS, buildCatalog, findScenario, scenarioDisplayName } from './catalog';
import { Funding } from '../research/research';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import { SPECIES_CATALOG } from '../zoo/species';
import {
  ZOO_RESEARCH_CATEGORY,
  speciesResearchId,
  zooResearchAvailable,
} from '../research/zoo-research';

const minimal = (id: string) => ({
  id,
  name: id,
  seed: 1,
  map: { width: 16, height: 16 },
  finance: { startingCash: 0, startingLoan: 0, maxLoan: 0, annualInterestBps: 0 },
  pricing: { mode: 'free' },
  objective: { kind: 'guests', target: 1, byYear: 1 },
});

describe('scenario catalog', () => {
  it('ships the starter scenario as a playable definition', () => {
    const starter = findScenario('starter');
    expect(starter).toBeDefined();
    expect(SCENARIOS.map((s) => s.id)).toContain('starter');
    expect(starter?.objective.kind).toBe(ObjectiveKind.GuestsAndRating);
    expect(starter?.objective.target).toBe(360);
    expect(starter?.objective.rating).toBe(540);
    expect(starter?.entrance).toEqual({ side: 'south', length: 4 });
  });

  it('names saved games by scenario, sandbox, or imported file', () => {
    expect(scenarioDisplayName('starter')).toBe('Starter Park');
    expect(scenarioDisplayName(SANDBOX_ID)).toBe('Sandbox');
    expect(scenarioDisplayName(IMPORTED_ID)).toBe('Imported game');
    expect(scenarioDisplayName('removed-scenario')).toBe('Imported game');
  });

  it('orders scenarios by file name so the title screen list is stable', () => {
    const catalog = buildCatalog({
      './scenarios/b.json': minimal('b'),
      './scenarios/a.json': minimal('a'),
    });
    expect(catalog.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('lists the starter scenario first whatever the file names sort to', () => {
    const catalog = buildCatalog({
      './scenarios/a.json': minimal('a'),
      './scenarios/starter.json': minimal('starter'),
      './scenarios/z.json': minimal('z'),
    });
    expect(catalog.map((s) => s.id)).toEqual(['starter', 'a', 'z']);
    expect(SCENARIOS[0].id).toBe('starter');
  });

  it('rejects two files that declare the same scenario id', () => {
    expect(() =>
      buildCatalog({ './scenarios/a.json': minimal('dup'), './scenarios/b.json': minimal('dup') }),
    ).toThrow(/Duplicate scenario id dup/);
  });

  it('fails the whole catalog when one scenario file is malformed', () => {
    expect(() => buildCatalog({ './scenarios/bad.json': { id: 'bad' } })).toThrow(/Scenario bad/);
  });

  describe('shipped scenarios', () => {
    const added = SCENARIOS.filter((s) => s.id !== 'starter');

    it('offers at least eight more parks, each with its own generated map', () => {
      expect(added.length).toBeGreaterThanOrEqual(8);
      for (const s of added) {
        expect(s.terrain, s.id).toBeDefined();
        expect(s.entrance, s.id).toBeDefined();
      }
      const recipes = new Set(
        added.map((s) => JSON.stringify([s.terrain, s.land, s.seed, s.mapWidth])),
      );
      expect(recipes.size).toBe(added.length);
    });

    it('fills the beginner, challenging, expert and other tabs', () => {
      for (const tab of ['beginner', 'challenging', 'expert', 'other'] as const) {
        expect(SCENARIOS.filter((s) => s.category === tab).length, tab).toBeGreaterThanOrEqual(1);
      }
    });

    it('starts each park with a varied roster and queues the other species for Zoo research', () => {
      for (const scenario of SCENARIOS) {
        const world = new World({ seed: scenario.seed, width: 8, height: 8, maxGuests: 10 });
        applyScenario(world, scenario);
        const unlocked = SPECIES_CATALOG.filter(({ id }) =>
          zooResearchAvailable(world.research, speciesResearchId(id)),
        );
        expect(unlocked, scenario.name).toHaveLength(6);
        expect(new Set(unlocked.map(({ diet }) => diet)).size, scenario.name).toBeGreaterThan(1);
        for (const species of SPECIES_CATALOG.filter((species) => !unlocked.includes(species))) {
          expect(world.research.inventions, scenario.name).toContainEqual(
            expect.objectContaining({
              itemId: speciesResearchId(species.id),
              category: ZOO_RESEARCH_CATEGORY,
            }),
          );
        }
        expect(world.research.enabledCategoryMask & (1 << ZOO_RESEARCH_CATEGORY)).toBeTruthy();
      }
    });

    it('offers species research without starting paid research in Open Grounds', () => {
      const scenario = findScenario('open-grounds')!;
      const world = new World({ seed: scenario.seed, width: 8, height: 8, maxGuests: 10 });
      applyScenario(world, scenario);
      expect(world.research.funding).toBe(Funding.None);
      expect(world.research.inventions).toEqual(
        expect.arrayContaining([expect.objectContaining({ category: ZOO_RESEARCH_CATEGORY })]),
      );
    });

    it('covers every objective family the genre uses', () => {
      const kinds = new Set(SCENARIOS.map((s) => s.objective.kind));
      for (const kind of [
        ObjectiveKind.Guests,
        ObjectiveKind.ParkValue,
        ObjectiveKind.HaveFun,
        ObjectiveKind.CompleteCoasters,
        ObjectiveKind.RepayLoanAndParkValue,
        ObjectiveKind.GuestsAndRating,
      ]) {
        expect(kinds.has(kind), ObjectiveKind[kind]).toBe(true);
      }
      const income = SCENARIOS.filter((s) => s.objective.kind === ObjectiveKind.MonthlyIncome);
      const masks = income.map((s) => s.objective.categoryMask);
      expect(masks).toContain(1 << LedgerCategory.RideTickets);
      expect(masks).toContain(
        (1 << LedgerCategory.FoodDrinkSales) | (1 << LedgerCategory.FoodDrinkStock),
      );
    });

    it('gives every park original names and finances the player can start from', () => {
      const names = new Set(SCENARIOS.map((s) => s.name));
      expect(names.size).toBe(SCENARIOS.length);
      for (const s of added) {
        expect(s.startingLoan, s.id).toBeLessThanOrEqual(s.maxLoan);
        expect(s.startingCash, s.id).toBeGreaterThan(0);
        expect(s.availableItemIds.length, s.id).toBeGreaterThan(0);
      }
    });
  });
});

describe('ride unlocks per scenario', () => {
  it('lets every scenario build every ride type it allows, from its starting rides or by research', () => {
    for (const def of SCENARIOS) {
      const reachable = new Set([
        ...def.availableItemIds,
        ...def.inventions.map((invention) => invention.itemId),
        ...(def.restrictions?.forbiddenRideTypeIds ?? []),
      ]);
      const missing = Object.keys(RIDE_CATALOG).filter((id) => !reachable.has(Number(id)));
      expect(missing, def.id).toEqual([]);
    }
  });

  it('starts every scenario with at least nine buildable types, including needs, gentle rides where allowed and an exciting ride', () => {
    for (const def of SCENARIOS) {
      const world = new World({ seed: def.seed, width: 8, height: 8 });
      applyScenario(world, def);
      const unlocked = world.research.unlocked;
      const starting = [...unlocked].map((id) => RIDE_CATALOG[id as RideType]);
      expect(new Set(def.availableItemIds).size, `${def.id}: unique starting IDs`).toBe(
        def.availableItemIds.length,
      );
      expect(unlocked.size, def.id).toBeGreaterThanOrEqual(9);
      const forbidden = new Set(def.restrictions?.forbiddenRideTypeIds ?? []);
      const gentleAllowed = Object.entries(RIDE_CATALOG).some(
        ([id, ride]) => ride.category === 'gentle' && !forbidden.has(Number(id)),
      );
      expect(
        starting.filter((ride) => ride?.category === 'gentle').length,
        def.id,
      ).toBeGreaterThanOrEqual(gentleAllowed ? 3 : 0);
      expect(
        starting.some((ride) => ride?.category === 'coaster' || ride?.category === 'thrill'),
        def.id,
      ).toBe(true);
      for (const type of [
        RideType.FoodStall,
        RideType.DrinkStall,
        RideType.Toilets,
        RideType.CashMachine,
      ]) {
        expect(unlocked.has(type), `${def.id}: ${RIDE_CATALOG[type].name}`).toBe(true);
      }
    }
  });

  it('unlocks Cash Machine from day one in Starter Park and all money-enabled scenarios without duplicating it in inventions', () => {
    const starter = findScenario('starter')!;
    expect(starter.availableItemIds).toContain(RideType.CashMachine);
    expect(starter.inventions.some((inv) => inv.itemId === RideType.CashMachine)).toBe(false);

    for (const def of SCENARIOS) {
      expect(
        def.availableItemIds.filter((id) => id === RideType.CashMachine),
        `${def.id}: unique Cash Machine`,
      ).toHaveLength(1);
      expect(
        def.inventions.some((inv) => inv.itemId === RideType.CashMachine),
        `${def.id}: Cash Machine not in research`,
      ).toBe(false);
    }
  });

  it('keeps Cash Machine locked when forbidden, when facilities are banned, or when a scenario uses no money', () => {
    const moneyBase = {
      ...minimal('money'),
      finance: { startingCash: 100_000, startingLoan: 0, maxLoan: 500_000, annualInterestBps: 0 },
      pricing: { mode: 'perRide' },
    };
    const [noMoney, zeroGuestCash, cashMachineBanned, facilitiesBanned, moneyEnabled] =
      buildCatalog({
        './scenarios/a-no-money.json': { ...minimal('no-money') },
        './scenarios/b-zero-guest-cash.json': {
          ...moneyBase,
          id: 'zero-guest-cash',
          guests: { averageCashCents: 0 },
        },
        './scenarios/c-banned-cash-machine.json': {
          ...moneyBase,
          id: 'banned-cash-machine',
          restrictions: { forbiddenRideTypeIds: [RideType.CashMachine] },
        },
        './scenarios/d-banned-facilities.json': {
          ...moneyBase,
          id: 'banned-facilities',
          restrictions: { forbiddenRideTypeIds: [RideType.Toilets] },
        },
        './scenarios/e-money-enabled.json': {
          ...moneyBase,
          id: 'money-enabled',
          research: {
            availableItemIds: [RideType.Toilets],
            inventions: [{ itemId: RideType.CashMachine, category: 5, workUnits: 1710 }],
          },
        },
      });

    expect(noMoney.availableItemIds).not.toContain(RideType.CashMachine);
    expect(zeroGuestCash.availableItemIds).not.toContain(RideType.CashMachine);
    expect(cashMachineBanned.availableItemIds).not.toContain(RideType.CashMachine);
    expect(cashMachineBanned.restrictions?.forbiddenRideTypeIds).toContain(RideType.CashMachine);
    expect(facilitiesBanned.availableItemIds).not.toContain(RideType.CashMachine);
    expect(moneyEnabled.availableItemIds).toContain(RideType.CashMachine);
    expect(moneyEnabled.inventions.some((inv) => inv.itemId === RideType.CashMachine)).toBe(false);
  });
});

it('starts Starter Park with the flagship themes and keeps Aviation in research', () => {
  const starter = findScenario('starter')!;
  const planned = starter.inventions.filter((item) => item.category === SCENERY_RESEARCH_CATEGORY);
  expect(planned.map(({ itemId }) => sceneryResearchName(itemId))).toEqual(['Aviation']);
  const world = new World({
    seed: starter.seed,
    width: starter.mapWidth,
    height: starter.mapHeight,
  });
  applyScenario(world, starter);
  const flagships = WORLD_THEMES.filter(({ id }) =>
    ['dune-archive', 'moonseed-station', 'copper-garden'].includes(id),
  );
  expect(flagships).toHaveLength(3);
  for (const theme of flagships) {
    expect(sceneryResearchAvailable(world.research, theme.researchItem), theme.label).toBe(true);
  }
});

it.each([
  ['amber-quarry', 'ember-canyon'],
  ['saltwind-harbor', 'puffin-point'],
  ['cinderworks', 'cinderworks-yard'],
  ['moss-lanterns', 'quillwater-basin'],
  ['juniper-ridge', 'frostfall-summit'],
])('unlocks every %s piece with the existing theme research item', (themeId, scenarioId) => {
  const theme = WORLD_THEMES.find(({ id }) => id === themeId)!;
  const starter = findScenario('starter')!;
  const scenario = findScenario(scenarioId)!;
  const starterWorld = new World({ seed: starter.seed, width: 8, height: 8 });
  const researchWorld = new World({ seed: scenario.seed, width: 8, height: 8 });
  applyScenario(starterWorld, starter);
  applyScenario(researchWorld, scenario);
  const pieces = WORLD_SCENERY.filter(({ theme }) => theme === themeId);
  for (const piece of pieces) {
    expect(sceneryResearchAvailable(starterWorld.research, piece.id), piece.name).toBe(true);
    expect(sceneryResearchAvailable(researchWorld.research, piece.id), piece.name).toBe(false);
  }
  researchWorld.research.unlocked.add(sceneryThemeResearchId(theme));
  for (const piece of pieces)
    expect(sceneryResearchAvailable(researchWorld.research, piece.id), piece.name).toBe(true);
});

it('gives each built-in scenario at least eight day-one themes and Sandbox all sixteen', () => {
  for (const scenario of SCENARIOS) {
    const locked = new Set(scenario.inventions.map(({ itemId }) => itemId));
    expect(
      WORLD_THEMES.filter(({ researchItem }) => !locked.has(0x10000 + researchItem)).length,
      scenario.id,
    ).toBeGreaterThanOrEqual(8);
    expect(locked.has(0x10000 + 2500), `${scenario.id}: Atlantis Day-1`).toBe(false);
  }
  const sandbox = new World({ seed: 9, width: 24, height: 24 });
  prepareSandbox(sandbox);
  expect(
    WORLD_THEMES.filter(({ researchItem }) =>
      sceneryResearchAvailable(sandbox.research, researchItem),
    ),
  ).toHaveLength(16);
});

describe('v1 scenario roster', () => {
  const playable = SCENARIOS.filter((s) => s.objective.kind !== ObjectiveKind.HaveFun);
  const tab = (category: string) => playable.filter((s) => s.category === category);

  it('ships at least 21 scenarios with objectives, spread across the difficulty tabs', () => {
    expect(playable.length).toBeGreaterThanOrEqual(21);
    expect(tab('beginner').length).toBeGreaterThanOrEqual(5);
    expect(tab('challenging').length).toBeGreaterThanOrEqual(5);
    expect(tab('expert').length).toBeGreaterThanOrEqual(5);
  });

  it('gives at least ten parks a scenery theme to research and a v1 ride or stall from day one', () => {
    const v1Rides = new Set(
      Object.values(RIDE_CATALOG)
        .filter((ride) => catalogIdOwner('ride', ride.id) !== 'existing')
        .map((ride) => ride.id),
    );
    const v1Start = playable.filter((s) => s.availableItemIds.some((id) => v1Rides.has(id)));
    const themed = playable.filter((s) =>
      s.inventions.some((item) => item.category === SCENERY_RESEARCH_CATEGORY),
    );
    expect(v1Start.length).toBeGreaterThanOrEqual(10);
    expect(themed.length).toBeGreaterThanOrEqual(10);
  });
});
