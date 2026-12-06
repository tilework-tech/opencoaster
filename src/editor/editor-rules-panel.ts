import { WORLD_THEMES } from '../sim/map/scenery/themes/world';
import { sceneryThemeResearchId } from '../sim/research/scenery-research';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { button, element } from '../ui/dom';
import { choice, field, group, numberField } from './editor-fields';
import type { Choice } from './editor-fields';
import { objectiveSettings, parkSettings, scenerySettings } from './scenario-settings';
import type { ScenarioDraft } from './scenario-draft';

export type RulesSubTab = 'objective' | 'finances' | 'unlocks';

const ALL_RIDES = Object.values(RIDE_CATALOG).sort((a, b) => a.name.localeCompare(b.name));
const ALL_THEME_IDS = WORLD_THEMES.map(sceneryThemeResearchId);

const CLASSIC_STARTER_IDS = new Set<number>([
  RideType.MerryGoRound,
  RideType.FerrisWheel,
  RideType.SpiralSlide,
  RideType.ObservationTower,
  RideType.WoodenCoaster,
  RideType.SteelLoopingCoaster,
  RideType.JuniorRollerCoaster,
  RideType.LogFlume,
  RideType.SwingingShip,
  RideType.FoodStall,
  RideType.DrinkStall,
  RideType.IceCreamStall,
  RideType.InformationKiosk,
  RideType.Toilets,
  RideType.FirstAid,
  RideType.CashMachine,
]);

const ZOO_FOCUS_IDS = new Set<number>([
  RideType.MerryGoRound,
  RideType.FerrisWheel,
  RideType.ObservationTower,
  RideType.MiniatureRailway,
  RideType.Monorail,
  RideType.OrchardMotorTrail,
  RideType.HarborBoatHire,
  RideType.LogFlume,
  RideType.JuniorRollerCoaster,
  RideType.FoodStall,
  RideType.DrinkStall,
  RideType.IceCreamStall,
  RideType.SouvenirStall,
  RideType.InformationKiosk,
  RideType.Toilets,
  RideType.FirstAid,
  RideType.CashMachine,
]);

export type UnlockPresetId = 'all' | 'classic' | 'coasters' | 'zoo';

export function applyUnlockPreset(draft: ScenarioDraft, preset: UnlockPresetId): void {
  const available: number[] = [];
  const inventions: Array<{ itemId: number; category: number; workUnits: number }> = [];
  draft.restrictions.forbiddenRideTypeIds = undefined;

  for (const ride of ALL_RIDES) {
    const startAvailable =
      preset === 'all'
        ? true
        : preset === 'classic'
          ? CLASSIC_STARTER_IDS.has(ride.id)
          : preset === 'coasters'
            ? ride.category === 'coaster' ||
              ride.category === 'thrill' ||
              ride.category === 'shop' ||
              ride.category === 'stall' ||
              ride.category === 'facility'
            : ZOO_FOCUS_IDS.has(ride.id);

    if (startAvailable) {
      available.push(ride.id);
    } else if (ride.researchCategory !== undefined && ride.researchWorkUnits !== undefined) {
      inventions.push({
        itemId: ride.id,
        category: ride.researchCategory,
        workUnits: ride.researchWorkUnits,
      });
    } else {
      available.push(ride.id);
    }
  }

  for (const themeId of ALL_THEME_IDS) {
    available.push(themeId);
  }

  draft.research.availableItemIds = available;
  draft.research.inventions = inventions;
}

/** Builds the 3-tab Step 4 floating panel (Objective & Info / Finances & Pricing / Rides & Scenery Unlocks). */
export function buildRulesPanelContent(
  draft: ScenarioDraft,
  activeTab: RulesSubTab,
  setTab: (tab: RulesSubTab) => void,
  onChange: (redraw?: boolean) => void,
  rideFilter: { query: string },
): HTMLElement {
  const container = element('div', 'iso-rules-body');

  const tabs = element('div', 'iso-subtabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Scenario rule sections');
  for (const [id, label] of [
    ['objective', 'Objective & Info'],
    ['finances', 'Finances & Pricing'],
    ['unlocks', 'Rides & Scenery'],
  ] as const) {
    const tabBtn = button(label, () => setTab(id), 'iso-subtab');
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-selected', String(activeTab === id));
    tabs.append(tabBtn);
  }

  const body = element('div', 'iso-rules-scroll');

  if (activeTab === 'objective') {
    const [scenarioGroup] = parkSettings(draft, onChange);
    const [objectiveGroup, restrictionsGroup] = objectiveSettings(draft, onChange);
    body.append(scenarioGroup!, objectiveGroup!, restrictionsGroup!);
  } else if (activeTab === 'finances') {
    const [, financeGroup] = parkSettings(draft, onChange);
    const guestGroup = group(
      'Starting Guest Cash',
      numberField(
        'Average guest cash ($)',
        (draft.guests?.averageCashCents ?? 5_000) / 100,
        (dollars) => {
          draft.guests = { averageCashCents: Math.max(0, Math.round(dollars * 100)) };
          onChange();
        },
        0,
        10_000,
        1,
      ),
    );
    body.append(financeGroup!, guestGroup);
  } else {
    const presetRow = element('div', 'iso-preset-pills');
    presetRow.setAttribute('role', 'group');
    presetRow.setAttribute('aria-label', 'Unlock presets');
    for (const [id, label] of [
      ['all', 'All Unlocked'],
      ['classic', 'Classic Starter'],
      ['coasters', 'Coaster Challenge'],
      ['zoo', 'Zoo Focus'],
    ] as const) {
      presetRow.append(
        button(
          label,
          () => {
            applyUnlockPreset(draft, id);
            onChange(true);
          },
          'iso-chip',
        ),
      );
    }

    const searchInput = element('input', 'iso-search-input') as HTMLInputElement;
    searchInput.type = 'search';
    searchInput.placeholder = 'Filter rides & stalls…';
    searchInput.value = rideFilter.query;
    searchInput.setAttribute('aria-label', 'Filter rides');
    searchInput.addEventListener('input', () => {
      rideFilter.query = searchInput.value;
      renderRideRows();
    });

    const rideListWrap = element('div', 'iso-ride-unlock-list');
    const options: readonly Choice[] = [
      ['available', 'Day 1'],
      ['research', 'Research'],
      ['excluded', 'Omitted'],
      ['forbidden', 'Forbidden'],
    ];

    const renderRideRows = (): void => {
      const q = rideFilter.query.trim().toLowerCase();
      const filtered = q ? ALL_RIDES.filter((r) => r.name.toLowerCase().includes(q)) : ALL_RIDES;
      const research = draft.research;
      const rules = draft.restrictions;
      rideListWrap.replaceChildren(
        ...filtered.map((ride) => {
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
                category: ride.researchCategory ?? 0,
                workUnits: ride.researchWorkUnits ?? 200,
              });
            }
            onChange();
          });
        }),
      );
    };
    renderRideRows();

    const ridesGroup = group(
      'Rides & Facilities',
      presetRow,
      field('Search', searchInput),
      rideListWrap,
    );
    const themesGroup = scenerySettings(draft, onChange);
    body.append(ridesGroup, themesGroup);
  }

  container.append(tabs, body);
  return container;
}
