import { MAP_BORDER, OWNED, SALE_LAND, SALE_RIGHTS } from '../sim/map/tile-map';
import { WORLD_THEMES } from '../sim/map/scenery/themes/world';
import {
  SCENERY_RESEARCH_CATEGORY,
  sceneryThemeResearchId,
} from '../sim/research/scenery-research';
import { RideType } from '../sim/rides/ride-types';
import { parseScenarioFile } from '../sim/scenario/scenario-file';
import { landOwnership } from '../sim/scenario/scenario-map';
import type {
  LandParcel,
  ParcelKind,
  ScenarioCategory,
  ScenarioDef,
  ScenarioEntrance,
  ScenarioLand,
  ScenarioTerrain,
} from '../sim/scenario/scenario';
import type { ScenarioRestrictions } from '../sim/scenario/restrictions';

export type TileArea = [number, number, number, number];
export type Brush =
  { mode: 'raise' | 'lower'; level: number; run: number } | { mode: 'land'; kind: ParcelKind };

export interface ScenarioDraft {
  id: string;
  name: string;
  description?: string;
  category: ScenarioCategory;
  climate: string;
  seed: number;
  map: { width: number; height: number };
  entrance: ScenarioEntrance;
  land: ScenarioLand;
  terrain: ScenarioTerrain;
  finance: {
    startingCash: number;
    startingLoan: number;
    maxLoan: number;
    annualInterestBps: number;
  };
  pricing: { mode: string; admissionPrice?: number };
  guests?: { averageCashCents?: number };
  difficultRating?: boolean;
  research: {
    availableItemIds: number[];
    inventions: Array<{ itemId: number; category: number; workUnits: number }>;
  };
  objective: {
    kind: string;
    target?: number;
    byYear?: number;
    byTick?: number;
    rating?: number;
    minimumRating?: number;
    minimumExcitement?: number;
    minimumLength?: number;
    categories?: string[];
  };
  restrictions: ScenarioRestrictions;
}

export const MIN_EDITOR_MAP_SIZE = 8;
export const MAX_EDITOR_MAP_SIZE = 256;
const THEME_IDS = WORLD_THEMES.map(sceneryThemeResearchId);
const PARCEL_KINDS: Readonly<Record<number, ParcelKind>> = {
  [OWNED]: 'owned',
  [SALE_LAND]: 'land',
  [SALE_RIGHTS]: 'rights',
};

export function createDraft(id: string): ScenarioDraft {
  return {
    id,
    name: 'Untitled park',
    seed: 1,
    category: 'other',
    climate: 'warm',
    map: { width: 32, height: 32 },
    entrance: { side: 'south', length: 6 },
    land: { ownedMarginPercent: 25, saleMarginPercent: 0 },
    terrain: {
      seaLevel: 2,
      baseLevel: 7,
      relief: 0,
      cell: 8,
      surface: 'grass',
      buildLevel: 7,
      buildLength: 8,
      buildWidth: 7,
      apronOffset: 0,
      lakes: [],
      hills: [],
    },
    finance: {
      startingCash: 2_000_000,
      startingLoan: 0,
      maxLoan: 5_000_000,
      annualInterestBps: 1000,
    },
    pricing: { mode: 'perRide', admissionPrice: 0 },
    research: {
      availableItemIds: [
        RideType.MerryGoRound,
        RideType.FerrisWheel,
        RideType.SteelLoopingCoaster,
        RideType.FoodStall,
        RideType.DrinkStall,
        RideType.Toilets,
        ...THEME_IDS,
      ],
      inventions: [],
    },
    objective: { kind: 'haveFun' },
    restrictions: {},
  };
}

/** Missing themed scenery must enter the research queue or it starts unlocked by default. */
export function scenarioDocument(draft: ScenarioDraft): ScenarioDraft {
  const { availableItemIds, inventions } = draft.research;
  const assigned = new Set([...availableItemIds, ...inventions.map(({ itemId }) => itemId)]);
  const lockedThemes = THEME_IDS.filter((id) => !assigned.has(id));
  return {
    ...draft,
    research: {
      availableItemIds,
      inventions: [
        ...inventions,
        ...lockedThemes.map((itemId) => ({
          itemId,
          category: SCENERY_RESEARCH_CATEGORY,
          workUnits: 360,
        })),
      ],
    },
  };
}

export function scenarioFromDraft(draft: ScenarioDraft): ScenarioDef {
  const def = parseScenarioFile(scenarioDocument(draft));
  if (def.entrance!.length > def.terrain!.buildLength) {
    throw new Error('The entrance path must fit inside the build apron.');
  }
  return def;
}

/** Validates imports before replacing the current draft and preserves optional scenario recipes. */
export function readDraft(text: string): ScenarioDraft {
  const raw: unknown = JSON.parse(text);
  const def = parseScenarioFile(raw);
  if (!def.terrain || !def.entrance) {
    throw new Error('This scenario file needs a terrain recipe and a park entrance.');
  }
  // Preview generation visits each procedural feature at every terrain vertex.
  if (def.terrain.hills.length + def.terrain.lakes.length > 64) {
    throw new Error('The editor supports up to 64 combined hills and lakes.');
  }
  const document = raw as ScenarioDraft;
  const assigned = new Set([
    ...def.availableItemIds,
    ...def.inventions.map(({ itemId }) => itemId),
  ]);
  const draft: ScenarioDraft = {
    ...document,
    id: def.id.startsWith('custom-') ? def.id : `custom-${def.id}`,
    category: def.category ?? 'other',
    climate: document.climate ?? 'warm',
    land: def.land ?? { ownedMarginPercent: 25, saleMarginPercent: 0 },
    terrain: def.terrain,
    restrictions: def.restrictions ?? {},
    research: {
      // Older scenario files implicitly unlock themes absent from both research lists.
      availableItemIds: [...def.availableItemIds, ...THEME_IDS.filter((id) => !assigned.has(id))],
      // Keep named Zoo research in the scenario document until the next parse.
      inventions: document.research?.inventions ?? [],
    },
  };
  scenarioFromDraft(draft);
  return draft;
}

/** Applies a whole drag as a single recipe rectangle, so it can be validated and undone together. */
export function paintDraft(draft: ScenarioDraft, brush: Brush, rect: TileArea): ScenarioDraft {
  const next =
    brush.mode === 'land'
      ? {
          ...draft,
          land: {
            ...draft.land,
            parcels: [...(draft.land.parcels ?? marginParcels(draft)), { kind: brush.kind, rect }],
          },
        }
      : {
          ...draft,
          terrain: {
            ...draft.terrain,
            shapes: [...(draft.terrain.shapes ?? []), { ...brush, rect }],
          },
        };
  scenarioFromDraft(next);
  return next;
}

/** Encodes the default ownership as rectangles before the first explicit ownership stroke. */
function marginParcels(draft: ScenarioDraft): LandParcel[] {
  const { width, height } = draft.map;
  const flags = landOwnership(width, height, draft.land);
  const parcels: LandParcel[] = [];
  let previous = new Map<string, TileArea>();
  for (let y = MAP_BORDER; y < height - MAP_BORDER; y++) {
    const runs = new Map<string, TileArea>();
    for (let x = MAP_BORDER; x < width - MAP_BORDER;) {
      const start = x;
      const flag = flags[y * width + x];
      do {
        x++;
      } while (x < width - MAP_BORDER && flags[y * width + x] === flag);
      const kind = PARCEL_KINDS[flag];
      if (!kind) continue;
      const key = `${start},${x - 1},${flag}`;
      let rect = previous.get(key);
      if (rect) {
        rect[3] = y;
      } else {
        rect = [start, y, x - 1, y];
        parcels.push({ kind, rect });
      }
      runs.set(key, rect);
    }
    previous = runs;
  }
  return parcels;
}
