import { parseDesign, serializeDesign } from './format';
import type { TrackDesign } from './format';

/** Browser storage key for the player's saved designs. */
export const DESIGNS_KEY = 'opencoaster.designs.v1';

let revision = 0;

/** Increases whenever this page saves or removes a design, so open lists know to redraw. */
export function designsRevision(): number {
  return revision;
}

/** The player's saved designs in name order; invalid entries and corrupt storage are skipped. */
export function loadDesigns(storage: Storage = localStorage): TrackDesign[] {
  let stored: unknown;
  try {
    stored = JSON.parse(storage.getItem(DESIGNS_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  const designs: TrackDesign[] = [];
  for (const entry of stored) {
    try {
      designs.push(parseDesign(entry));
    } catch {
      // An entry written by a newer build, or edited by hand, is left out rather than failing the list.
    }
  }
  return designs.sort((a, b) => a.name.localeCompare(b.name));
}

function store(designs: readonly TrackDesign[], storage: Storage): void {
  revision++;
  storage.setItem(
    DESIGNS_KEY,
    JSON.stringify(designs.map((design) => JSON.parse(serializeDesign(design)))),
  );
}

/** Saves a design, replacing any saved design with the same name. */
export function saveDesign(design: TrackDesign, storage: Storage = localStorage): void {
  store([...loadDesigns(storage).filter((d) => d.name !== design.name), design], storage);
}

export function removeDesign(name: string, storage: Storage = localStorage): void {
  store(
    loadDesigns(storage).filter((d) => d.name !== name),
    storage,
  );
}

/** `name`, or `name (2)`, `name (3)` … whichever no saved design uses yet. */
export function unusedDesignName(name: string, storage: Storage = localStorage): string {
  const taken = new Set(loadDesigns(storage).map((d) => d.name));
  let candidate = name;
  for (let n = 2; taken.has(candidate); n++) candidate = `${name} (${n})`;
  return candidate;
}
