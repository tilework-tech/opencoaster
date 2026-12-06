import { SAVE_MAGIC, summarizeSave } from '../save/header';
import { TICKS_PER_YEAR } from '../sim/economy/calendar';
import { LedgerCategory, PriceMode } from '../sim/economy/ledger';
import { WORLD_THEMES } from '../sim/map/scenery/themes/world';
import { sceneryThemeResearchId } from '../sim/research/scenery-research';
import { parseScenarioFile } from '../sim/scenario/scenario-file';
import { ObjectiveKind } from '../sim/scenario/scenario';
import type { ScenarioDef } from '../sim/scenario/scenario';
import { Climate } from '../sim/weather/weather';
import { createDraft, readDraft, scenarioDocument, scenarioFromDraft } from './scenario-draft';
import type { ScenarioDraft } from './scenario-draft';

export const OCSCENARIO_FORMAT = 'opencoaster-scenario' as const;
export const OCSCENARIO_VERSION = 1 as const;

export interface OcScenarioEnvelope {
  format: typeof OCSCENARIO_FORMAT;
  version: typeof OCSCENARIO_VERSION;
  savedAt: number;
  scenario: ScenarioDraft;
  worldSnapshotBase64: string;
  thumbnailDataUrl?: string;
}

export type DecodedScenarioImport =
  | {
      kind: 'ocscenario';
      draft: ScenarioDraft;
      worldBytes: Uint8Array;
      thumbnailDataUrl?: string;
    }
  | {
      kind: 'ocsave';
      draft: ScenarioDraft;
      worldBytes: Uint8Array;
    }
  | {
      kind: 'legacy-json';
      draft: ScenarioDraft;
      def: ScenarioDef;
    };

const THEME_IDS = WORLD_THEMES.map(sceneryThemeResearchId);

const CLIMATE_KEY: Readonly<Record<Climate, string>> = {
  [Climate.Warm]: 'warm',
  [Climate.Cold]: 'cold',
  [Climate.CoolAndWet]: 'coolAndWet',
  [Climate.HotAndDry]: 'hotAndDry',
};

const PRICE_MODE_KEY: Readonly<Record<PriceMode, string>> = {
  [PriceMode.Free]: 'free',
  [PriceMode.Admission]: 'admission',
  [PriceMode.PerRide]: 'perRide',
};

const LEDGER_CATEGORY_KEYS: ReadonlyArray<[LedgerCategory, string]> = [
  [LedgerCategory.RideConstruction, 'rideConstruction'],
  [LedgerCategory.RideRunning, 'rideRunning'],
  [LedgerCategory.Land, 'land'],
  [LedgerCategory.Landscaping, 'landscaping'],
  [LedgerCategory.Admission, 'admission'],
  [LedgerCategory.RideTickets, 'rideTickets'],
  [LedgerCategory.ShopSales, 'shopSales'],
  [LedgerCategory.ShopStock, 'shopStock'],
  [LedgerCategory.FoodDrinkSales, 'foodDrinkSales'],
  [LedgerCategory.FoodDrinkStock, 'foodDrinkStock'],
  [LedgerCategory.Wages, 'wages'],
  [LedgerCategory.Marketing, 'marketing'],
  [LedgerCategory.Research, 'research'],
  [LedgerCategory.Interest, 'interest'],
  [LedgerCategory.Donations, 'donations'],
];

const OBJECTIVE_KIND_KEY: Readonly<Record<ObjectiveKind, string>> = {
  [ObjectiveKind.Guests]: 'guests',
  [ObjectiveKind.ParkValue]: 'parkValue',
  [ObjectiveKind.GuestsAndRating]: 'guestsAndRating',
  [ObjectiveKind.RepayLoanAndParkValue]: 'repayLoanAndParkValue',
  [ObjectiveKind.MonthlyIncome]: 'monthlyIncome',
  [ObjectiveKind.QualifyingRides]: 'qualifyingRides',
  [ObjectiveKind.BuildRides]: 'buildRides',
  [ObjectiveKind.QualifyingCoasters]: 'qualifyingCoasters',
  [ObjectiveKind.CompleteCoasters]: 'completeCoasters',
  [ObjectiveKind.BestRide]: 'bestRide',
  [ObjectiveKind.HaveFun]: 'haveFun',
};

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Converts an editor draft's rules/finances/objective into a validated ScenarioDef for the live world. */
export function draftToScenarioDef(
  draft: ScenarioDraft,
  mapWidth = draft.map.width,
  mapHeight = draft.map.height,
): ScenarioDef {
  const doc = scenarioDocument({
    ...draft,
    map: { width: mapWidth, height: mapHeight },
  });
  // Live isometric worlds carry their own terrain, ownership, and entrance; strip procedural recipe fields.
  const metadataOnly: Record<string, unknown> = { ...doc };
  delete metadataOnly.terrain;
  delete metadataOnly.entrance;
  delete metadataOnly.land;
  delete metadataOnly.trees;
  delete metadataOnly.prebuilt;
  delete metadataOnly.prebuiltPaths;
  delete metadataOnly.prebuiltTracks;
  delete metadataOnly.prebuiltScenery;
  return parseScenarioFile(metadataOnly);
}

/** Builds an editable ScenarioDraft pre-populated from any built-in ScenarioDef for remixing. */
export function draftFromBuiltInScenario(def: ScenarioDef, idSuffix = 'remix'): ScenarioDraft {
  const base = createDraft(`custom-${def.id}-${idSuffix}-${Date.now().toString(36)}`);
  const assigned = new Set([
    ...def.availableItemIds,
    ...def.inventions.map(({ itemId }) => itemId),
  ]);
  const categories = LEDGER_CATEGORY_KEYS.filter(
    ([cat]) => (def.objective.categoryMask & (1 << cat)) !== 0,
  ).map(([, key]) => key);

  const objective: ScenarioDraft['objective'] =
    def.objective.kind === ObjectiveKind.HaveFun
      ? { kind: 'haveFun' }
      : {
          kind: OBJECTIVE_KIND_KEY[def.objective.kind] ?? 'haveFun',
          target: def.objective.target,
          byYear: Math.max(1, Math.ceil((def.objective.byTick + 1) / TICKS_PER_YEAR)),
          ...(def.objective.kind === ObjectiveKind.GuestsAndRating
            ? { rating: def.objective.rating }
            : {}),
          ...(def.objective.minimumRating !== undefined
            ? { minimumRating: def.objective.minimumRating }
            : {}),
          ...(def.objective.minimumExcitement !== undefined
            ? { minimumExcitement: def.objective.minimumExcitement }
            : {}),
          ...(def.objective.minimumLength !== undefined
            ? { minimumLength: def.objective.minimumLength }
            : {}),
          ...(def.objective.kind === ObjectiveKind.MonthlyIncome
            ? { categories: categories.length > 0 ? categories : ['rideTickets'] }
            : {}),
        };

  return {
    ...base,
    name: `${def.name} (Remix)`,
    description: def.description,
    category: def.category ?? 'other',
    climate: def.climate !== undefined ? (CLIMATE_KEY[def.climate] ?? 'warm') : 'warm',
    seed: def.seed,
    map: { width: def.mapWidth, height: def.mapHeight },
    finance: {
      startingCash: def.startingCash,
      startingLoan: def.startingLoan,
      maxLoan: def.maxLoan,
      annualInterestBps: def.annualInterestBps,
    },
    pricing: {
      mode: PRICE_MODE_KEY[def.priceMode] ?? 'perRide',
      admissionPrice: def.admissionPrice,
    },
    guests: { averageCashCents: def.averageGuestCashCents },
    difficultRating: def.difficultRating,
    research: {
      availableItemIds: [...def.availableItemIds, ...THEME_IDS.filter((id) => !assigned.has(id))],
      inventions: def.inventions.map((inv) => ({ ...inv })),
    },
    objective,
    restrictions: structuredClone(def.restrictions ?? {}),
  };
}

/** Encodes a self-contained lossless `.ocscenario` file containing settings + binary v59 world snapshot. */
export function encodeOcScenario(
  draft: ScenarioDraft,
  worldBytes: Uint8Array,
  thumbnailDataUrl?: string,
): Uint8Array {
  // Validate save header and scenario metadata before exporting.
  summarizeSave(worldBytes);
  draftToScenarioDef(draft);
  const envelope: OcScenarioEnvelope = {
    format: OCSCENARIO_FORMAT,
    version: OCSCENARIO_VERSION,
    savedAt: Date.now(),
    scenario: scenarioDocument(draft),
    worldSnapshotBase64: bytesToBase64(worldBytes),
    ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
  };
  return new TextEncoder().encode(JSON.stringify(envelope, null, 2));
}

function hasSaveMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) === SAVE_MAGIC;
}

/** Decodes `.ocscenario`, `.ocsave`, or legacy `.json` scenario files seamlessly. */
export function decodeScenarioImport(bytes: Uint8Array, fileName = ''): DecodedScenarioImport {
  if (hasSaveMagic(bytes)) {
    const summary = summarizeSave(bytes);
    const baseName = fileName
      .replace(/\.(ocsave|ocscenario|json)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    const draft = createDraft(`custom-save-${Date.now().toString(36)}`);
    draft.name = baseName ? baseName.slice(0, 80) : 'Imported Park';
    draft.finance.startingCash = Math.max(0, summary.cash);
    draft.finance.startingLoan = Math.max(0, summary.loan);
    draft.finance.maxLoan = Math.max(draft.finance.maxLoan, summary.loan);
    return { kind: 'ocsave', draft, worldBytes: bytes };
  }

  const text = new TextDecoder().decode(bytes);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('File is not a valid .ocscenario, .ocsave, or scenario .json file.');
  }

  if (
    typeof raw === 'object' &&
    raw !== null &&
    !Array.isArray(raw) &&
    (raw as Record<string, unknown>).format === OCSCENARIO_FORMAT
  ) {
    const env = raw as Partial<OcScenarioEnvelope>;
    if (env.version !== OCSCENARIO_VERSION) {
      throw new Error(`Unsupported .ocscenario version: ${String(env.version)}.`);
    }
    if (typeof env.worldSnapshotBase64 !== 'string' || env.worldSnapshotBase64.length === 0) {
      throw new Error('This .ocscenario file is missing its world snapshot.');
    }
    if (!env.scenario || typeof env.scenario !== 'object') {
      throw new Error('This .ocscenario file is missing scenario metadata.');
    }
    const worldBytes = base64ToBytes(env.worldSnapshotBase64);
    summarizeSave(worldBytes);
    const draft: ScenarioDraft = {
      ...createDraft(`custom-${Date.now().toString(36)}`),
      ...env.scenario,
      id:
        typeof env.scenario.id === 'string' && env.scenario.id.startsWith('custom-')
          ? env.scenario.id
          : `custom-${env.scenario.id || Date.now().toString(36)}`,
    };
    draftToScenarioDef(draft);
    return {
      kind: 'ocscenario',
      draft,
      worldBytes,
      thumbnailDataUrl: typeof env.thumbnailDataUrl === 'string' ? env.thumbnailDataUrl : undefined,
    };
  }

  // Legacy `.json` scenario recipe file.
  const draft = readDraft(text);
  const def = scenarioFromDraft(draft);
  return { kind: 'legacy-json', draft, def };
}
