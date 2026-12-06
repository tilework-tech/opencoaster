import { TICKS_PER_YEAR } from '../sim/economy/calendar';
import { WORLD_THEMES } from '../sim/map/scenery/themes/world';
import { sceneryThemeResearchId } from '../sim/research/scenery-research';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { MAX_CONSTRUCTION_HEIGHT, MIN_CONSTRUCTION_HEIGHT } from '../sim/scenario/restrictions';
import { element } from '../ui/dom';
import { check, choice, field, group, numberField } from './editor-fields';
import type { Choice } from './editor-fields';
import type { ScenarioDraft } from './scenario-draft';

type Change = (redraw?: boolean) => void;

const CLIMATES: readonly Choice[] = [
  ['warm', 'Warm'],
  ['cold', 'Cold'],
  ['coolAndWet', 'Cool and wet'],
  ['hotAndDry', 'Hot and dry'],
];

const OBJECTIVES: readonly Choice[] = [
  ['haveFun', 'Have fun'],
  ['guests', 'Attract guests'],
  ['guestsAndRating', 'Guests and park rating'],
  ['parkValue', 'Reach a park value'],
  ['repayLoanAndParkValue', 'Repay loan and reach a park value'],
  ['monthlyIncome', 'Monthly income'],
  ['buildRides', 'Build rides'],
  ['qualifyingRides', 'Open rides'],
  ['qualifyingCoasters', 'Build different qualifying coasters'],
  ['completeCoasters', 'Complete coasters'],
  ['bestRide', 'Build an exciting ride'],
];

const OBJECTIVE_ALIASES: Readonly<Record<string, string>> = {
  guestsByDate: 'guests',
  parkValueByDate: 'parkValue',
  monthlyRideIncome: 'monthlyIncome',
  monthlyFoodProfit: 'monthlyIncome',
};

const INCOME_CATEGORIES: readonly Choice[] = [
  ['rideConstruction', 'Ride construction'],
  ['rideRunning', 'Ride running'],
  ['land', 'Land'],
  ['landscaping', 'Landscaping'],
  ['admission', 'Park admission'],
  ['rideTickets', 'Ride tickets'],
  ['shopSales', 'Shop sales'],
  ['shopStock', 'Shop stock'],
  ['foodDrinkSales', 'Food and drink sales'],
  ['foodDrinkStock', 'Food and drink stock'],
  ['wages', 'Wages'],
  ['marketing', 'Marketing'],
  ['research', 'Research'],
  ['interest', 'Interest'],
];

const CASH_LIMIT = 10_000_000_000;
const cashField = (label: string, cents: number, update: (cents: number) => void) =>
  numberField(
    label,
    cents / 100,
    (dollars) => update(Math.round(dollars * 100)),
    0,
    CASH_LIMIT,
    0.01,
  );

export function parkSettings(draft: ScenarioDraft, change: Change): HTMLElement[] {
  const name = element('input');
  name.value = draft.name;
  name.maxLength = 100;
  name.addEventListener('input', () => {
    draft.name = name.value.trim();
  });
  name.addEventListener('change', () => {
    draft.name = name.value.trim();
    change();
  });
  const description = element('textarea');
  description.value = draft.description ?? '';
  description.rows = 3;
  description.maxLength = 1000;
  description.addEventListener('input', () => {
    draft.description = description.value.trim() || undefined;
  });
  description.addEventListener('change', () => {
    draft.description = description.value.trim() || undefined;
    change();
  });
  const finance = draft.finance;
  const pricing = draft.pricing;
  return [
    group(
      'Scenario',
      field('Scenario name', name),
      field('Description', description),
      choice('Climate', CLIMATES, draft.climate, (value) => {
        draft.climate = value;
        change();
      }),
    ),
    group(
      'Finances',
      cashField('Starting cash', finance.startingCash, (value) => {
        finance.startingCash = value;
        change();
      }),
      cashField('Starting loan', finance.startingLoan, (value) => {
        finance.startingLoan = value;
        change();
      }),
      cashField('Maximum loan', finance.maxLoan, (value) => {
        finance.maxLoan = value;
        change();
      }),
      numberField(
        'Annual interest (%)',
        finance.annualInterestBps / 100,
        (value) => {
          finance.annualInterestBps = Math.round(value * 100);
          change();
        },
        0,
        100,
        0.01,
      ),
      choice(
        'Park pricing',
        [
          ['free', 'Free'],
          ['perRide', 'Pay per ride'],
          ['admission', 'Pay at the gate'],
        ],
        pricing.mode,
        (value) => {
          pricing.mode = value;
          change(true);
        },
      ),
      ...(pricing.mode === 'admission'
        ? [
            cashField('Admission price', pricing.admissionPrice ?? 0, (value) => {
              pricing.admissionPrice = value;
              change();
            }),
          ]
        : []),
    ),
  ];
}

export function objectiveSettings(draft: ScenarioDraft, change: Change): HTMLElement[] {
  const rules = draft.restrictions;
  const objective = draft.objective;
  const kind = OBJECTIVE_ALIASES[objective.kind] ?? objective.kind;
  const selectors = choice('Objective', OBJECTIVES, kind, (value) => {
    draft.objective =
      value === 'haveFun'
        ? { kind: value }
        : {
            kind: value,
            target:
              value === 'guests' || value === 'guestsAndRating'
                ? 300
                : value === 'bestRide'
                  ? 600
                  : 1,
            rating: value === 'guestsAndRating' ? 600 : undefined,
            byYear: 2,
            ...(value === 'monthlyIncome' ? { categories: ['rideTickets'] } : {}),
          };
    change(true);
  });
  return [
    group('Winning condition', selectors, ...objectiveFields(objective, kind, change)),
    group(
      'Restrictions',
      check('Protect trees', rules.forbidTreeRemoval ?? false, (value) => {
        rules.forbidTreeRemoval = value;
        change();
      }),
      check('Forbid landscaping', rules.forbidLandscaping ?? false, (value) => {
        rules.forbidLandscaping = value;
        change();
      }),
      check('Forbid marketing', rules.forbidMarketing ?? false, (value) => {
        rules.forbidMarketing = value;
        change();
      }),
      check('Use difficult park rating', draft.difficultRating ?? false, (value) => {
        draft.difficultRating = value;
        change();
      }),
      check('Limit construction height', rules.maxConstructionHeight !== undefined, (value) => {
        rules.maxConstructionHeight = value ? 12 : undefined;
        change(true);
      }),
      ...(rules.maxConstructionHeight === undefined
        ? []
        : [
            numberField(
              'Maximum height above ground',
              rules.maxConstructionHeight,
              (value) => {
                rules.maxConstructionHeight = value;
                change();
              },
              MIN_CONSTRUCTION_HEIGHT,
              MAX_CONSTRUCTION_HEIGHT,
            ),
          ]),
    ),
  ];
}

function objectiveFields(
  objective: ScenarioDraft['objective'],
  kind: string,
  change: Change,
): HTMLElement[] {
  if (kind === 'haveFun') return [];
  const updateTarget = (value: number) => {
    objective.target = value;
    change();
  };
  const money = ['parkValue', 'repayLoanAndParkValue', 'monthlyIncome'].includes(kind);
  const targetLabel =
    kind === 'guests' || kind === 'guestsAndRating'
      ? 'Target guests'
      : kind === 'bestRide'
        ? 'Target excitement (hundredths)'
        : 'Target rides';
  const fields: HTMLElement[] = [
    money
      ? cashField(
          kind === 'monthlyIncome' ? 'Target monthly income' : 'Target park value',
          objective.target ?? 0,
          updateTarget,
        )
      : numberField(targetLabel, objective.target, updateTarget, 0),
    numberField(
      'Deadline year',
      objective.byYear ?? Math.ceil(((objective.byTick ?? 1) + 1) / TICKS_PER_YEAR),
      (value) => {
        objective.byYear = value;
        delete objective.byTick;
        change();
      },
      1,
      1000,
    ),
  ];
  if (kind === 'guestsAndRating') {
    fields.push(
      numberField(
        'Target park rating',
        objective.rating ?? 0,
        (value) => {
          objective.rating = value;
          change();
        },
        0,
        999,
      ),
    );
  }
  if (kind === 'guests') {
    fields.push(
      numberField(
        'Minimum park rating',
        objective.minimumRating ?? 0,
        (value) => {
          objective.minimumRating = value;
          change();
        },
        0,
        999,
      ),
    );
  }
  if (kind === 'qualifyingCoasters' || kind === 'completeCoasters') {
    fields.push(
      numberField(
        'Minimum ride excitement (hundredths)',
        objective.minimumExcitement ?? 0,
        (value) => {
          objective.minimumExcitement = value;
          change();
        },
        0,
        10_000,
      ),
    );
  }
  if (kind === 'qualifyingCoasters') {
    fields.push(
      numberField(
        'Minimum track length (world units)',
        objective.minimumLength ?? 0,
        (value) => {
          objective.minimumLength = value;
          change();
        },
        0,
      ),
    );
  }
  if (kind === 'monthlyIncome') {
    const categories =
      objective.categories ??
      (objective.kind === 'monthlyFoodProfit'
        ? ['foodDrinkSales', 'foodDrinkStock']
        : ['rideTickets']);
    fields.push(
      group(
        'Count towards monthly income',
        ...INCOME_CATEGORIES.map(([key, label]) =>
          check(label, categories.includes(key), (value) => {
            objective.kind = kind;
            const selected = new Set(objective.categories ?? categories);
            if (value) selected.add(key);
            else selected.delete(key);
            objective.categories = [...selected];
            change();
          }),
        ),
      ),
    );
  }
  return fields;
}

export function rideSettings(draft: ScenarioDraft, change: Change): HTMLElement {
  const rules = draft.restrictions;
  const rides = Object.values(RIDE_CATALOG).sort((a, b) => a.name.localeCompare(b.name));
  const research = draft.research;
  const options: readonly Choice[] = [
    ['available', 'Available at start'],
    ['research', 'Research later'],
    ['excluded', 'Unavailable'],
    ['forbidden', 'Forbidden by park rules'],
  ];
  return group(
    'Rides and facilities',
    ...rides.map((ride) => {
      const available = research.availableItemIds.includes(ride.id);
      const invented = research.inventions.some((inv) => inv.itemId === ride.id);
      const forbidden = rules.forbiddenRideTypeIds?.includes(ride.id);
      const state = available
        ? 'available'
        : invented
          ? 'research'
          : forbidden
            ? 'forbidden'
            : 'excluded';
      return choice(ride.name, options, state, (value) => {
        research.availableItemIds = research.availableItemIds.filter((id) => id !== ride.id);
        rules.forbiddenRideTypeIds = rules.forbiddenRideTypeIds?.filter((id) => id !== ride.id);
        if (value === 'available') research.availableItemIds.push(ride.id);
        if (value === 'forbidden') (rules.forbiddenRideTypeIds ??= []).push(ride.id);
        if (value !== 'research') {
          research.inventions = research.inventions.filter(({ itemId }) => itemId !== ride.id);
        } else if (!research.inventions.some(({ itemId }) => itemId === ride.id)) {
          research.inventions.push({
            itemId: ride.id,
            category: ride.researchCategory!,
            workUnits: ride.researchWorkUnits!,
          });
        }
        change();
      });
    }),
  );
}

export function scenerySettings(draft: ScenarioDraft, change: Change): HTMLElement {
  const research = draft.research;
  return group(
    'Scenery themes',
    element(
      'p',
      'editor-help',
      'Unchecked themes unlock through research. Basic scenery is always available.',
    ),
    ...WORLD_THEMES.map((theme) => {
      const id = sceneryThemeResearchId(theme);
      return check(theme.label, research.availableItemIds.includes(id), (value) => {
        if (value) {
          research.availableItemIds.push(id);
          research.inventions = research.inventions.filter(({ itemId }) => itemId !== id);
        } else {
          research.availableItemIds = research.availableItemIds.filter((itemId) => itemId !== id);
        }
        change();
      });
    }),
  );
}
