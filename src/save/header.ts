import type { LedgerSave } from '../sim/economy/ledger';
import type { ParkState } from '../sim/guests/park';
import type { ResearchSave } from '../sim/research/research';
import type { ScenarioState } from '../sim/scenario/scenario';
import type { KeeperSave } from '../sim/zoo/keeper-persistence';
import type { KeeperTalkSaveEntry } from '../sim/zoo/keeper-talks';
import type { MarineShowSaveEntry } from '../sim/zoo/marine-shows';
import type { ConservationSave } from '../sim/zoo/conservation';
import type { ExhibitMetadata } from '../sim/zoo/exhibits';
import type { MazeSaveEntry } from '../sim/rides/maze-store';
import type { SavedCheats } from '../sim/core/cheats';

export const SAVE_MAGIC = 0x56534f43; // "COSV" little-endian

interface StoreHeader {
  capacity: number;
  count: number;
  freeTop: number;
}

export interface SaveHeader {
  version: number;
  seed: number;
  width: number;
  height: number;
  tick: number;
  rng: number[];
  stores: Record<string, StoreHeader>;
  economy: LedgerSave;
  weather: { kind: number; temperature: number; ticksUntilChange: number; climate?: number };
  research: ResearchSave;
  scenario: ScenarioState;
  park?: ParkState;
  patrolAreas?: number[];
  umbrellas?: number[];
  grounds?: number[];
  staffNames?: Record<string, string>;
  /** Player text associated with placed scenery element pool slots. */
  scenerySignText?: Array<[number, string]>;
  zoo?: {
    animals: StoreHeader & { byteLength: number };
    exhibitMetadata: [number, ExhibitMetadata][];
    nextExhibitId: number;
    keepers?: KeeperSave;
    talks?: KeeperTalkSaveEntry[];
    marineShows?: MarineShowSaveEntry[];
    conservation?: ConservationSave;
  };
  /** Per-ride editable Hedge Maze layouts (introduced in save version 56). */
  mazes?: MazeSaveEntry[];
  /** Optional Creative / Cheats toggles; omitted when all are default (backwards-compatible in v59). */
  cheats?: SavedCheats;
  track: { pieces: StoreHeader; lastResult: number; lastPiece: number };
}

export interface SaveSummary {
  version: number;
  tick: number;
  cash: number;
  loan: number;
}

/** Reads the header only, for save listings. Throws for bytes that are not an OpenCoaster save. */
export function summarizeSave(bytes: Uint8Array): SaveSummary {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 8 || dv.getUint32(0, true) !== SAVE_MAGIC) {
    throw new Error('Not an OpenCoaster save');
  }
  const headerLen = dv.getUint32(4, true);
  const header = JSON.parse(
    new TextDecoder().decode(bytes.subarray(8, 8 + headerLen)),
  ) as SaveHeader;
  return {
    version: header.version,
    tick: header.tick,
    cash: header.economy.cash,
    loan: header.economy.loan,
  };
}
