import { catalogIdOwner } from '../core/catalog-ids';
import { RIDE_CATALOG } from '../rides/ride-types';
import { BATCH_ONE_COASTERS } from '../rides/ride-types/coasters';
import { parseScenarioFile } from './scenario-file';
import { SANDBOX_ID } from './scenario';
import type { ScenarioDef } from './scenario';

/** The starter scenario heads the list (and its tab), so New game offers it first; the rest follow in file-name order. */
export const STARTER_ID = 'starter';

/**
 * Every `scenarios/*.json` file is a scenario. Adding a file adds a playable scenario; the title
 * screen groups them into tabs by each file's `category`.
 */
const files = import.meta.glob<unknown>('./scenarios/*.json', { eager: true, import: 'default' });

const legacyRides = Object.values(RIDE_CATALOG).filter(
  (ride) => catalogIdOwner('ride', ride.id) === 'existing',
);
const scenarioAdditions = [
  ...Object.values(RIDE_CATALOG).filter((ride) => catalogIdOwner('ride', ride.id) === 'W5'),
  ...BATCH_ONE_COASTERS.map((id) => RIDE_CATALOG[id]),
];

/** Preserves authored availability and carries category bans forward to new ride types. */
function addCatalogRides(scenario: ScenarioDef): void {
  const forbidden = new Set(scenario.restrictions?.forbiddenRideTypeIds ?? []);
  const allowedCategories = new Set(
    legacyRides.filter((ride) => !forbidden.has(ride.id)).map((ride) => ride.category),
  );
  const assigned = new Set([
    ...scenario.availableItemIds,
    ...scenario.inventions.map(({ itemId }) => itemId),
    ...forbidden,
  ]);
  for (const ride of scenarioAdditions) {
    if (assigned.has(ride.id)) continue;
    if (!allowedCategories.has(ride.category)) {
      forbidden.add(ride.id);
    } else if (scenario.id === 'open-grounds') {
      scenario.availableItemIds.push(ride.id);
    } else {
      scenario.inventions.push({
        itemId: ride.id,
        category: ride.researchCategory!,
        workUnits: ride.researchWorkUnits!,
      });
    }
  }
  if (forbidden.size > 0) {
    scenario.restrictions = { ...scenario.restrictions, forbiddenRideTypeIds: [...forbidden] };
  }
}

/** Parsed, validated scenarios in file-name order. Throws on a malformed file or duplicate id. */
export const SCENARIOS: readonly ScenarioDef[] = buildCatalog(files);

export function findScenario(id: string): ScenarioDef | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

/** Name shown for a saved game's scenario id, including the non-scenario ids above. */
export function scenarioDisplayName(id: string): string {
  if (id === SANDBOX_ID) return 'Sandbox';
  return findScenario(id)?.name ?? 'Imported game';
}

export function buildCatalog(modules: Record<string, unknown>): ScenarioDef[] {
  const seen = new Set<string>();
  const defs = Object.keys(modules)
    .sort()
    .map((path) => {
      const def = parseScenarioFile(modules[path]);
      addCatalogRides(def);
      if (seen.has(def.id)) throw new Error(`Duplicate scenario id ${def.id} in ${path}`);
      seen.add(def.id);
      return def;
    });
  return [...defs.filter((d) => d.id === STARTER_ID), ...defs.filter((d) => d.id !== STARTER_ID)];
}
