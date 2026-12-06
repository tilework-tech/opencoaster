import {
  parseAreaBlueprint,
  serializeAreaBlueprint,
  type AreaBlueprint,
} from '../sim/map/area-blueprint';

export const AREA_BLUEPRINTS_STORAGE_KEY = 'opencoaster.area-blueprints.v1';

export interface SavedAreaBlueprint {
  readonly id: string;
  readonly savedAt: number;
  readonly blueprint: AreaBlueprint;
}

function generateId(): string {
  return `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function loadSavedBlueprints(storage: Storage = localStorage): SavedAreaBlueprint[] {
  try {
    const raw = storage.getItem(AREA_BLUEPRINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedAreaBlueprint[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue;
      const rec = entry as Record<string, unknown>;
      if (typeof rec.id !== 'string' || typeof rec.blueprint !== 'object' || !rec.blueprint)
        continue;
      try {
        const bp = parseAreaBlueprint(JSON.stringify(rec.blueprint));
        out.push({
          id: rec.id,
          savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : Date.now(),
          blueprint: bp,
        });
      } catch {
        // Skip corrupt entries without losing the rest of the library.
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function persistSavedBlueprints(
  entries: readonly SavedAreaBlueprint[],
  storage: Storage = localStorage,
): void {
  try {
    storage.setItem(AREA_BLUEPRINTS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota failures gracefully.
  }
}

export function saveBlueprintToLibrary(
  blueprint: AreaBlueprint,
  name: string,
  storage: Storage = localStorage,
): { entry: SavedAreaBlueprint; list: SavedAreaBlueprint[] } {
  const trimmed = name.trim().slice(0, 48) || blueprint.name || 'Area Blueprint';
  const normalized: AreaBlueprint = { ...blueprint, name: trimmed };
  const existing = loadSavedBlueprints(storage);
  const entry: SavedAreaBlueprint = {
    id: generateId(),
    savedAt: Date.now(),
    blueprint: normalized,
  };
  const list = [entry, ...existing];
  persistSavedBlueprints(list, storage);
  return { entry, list };
}

export function renameSavedBlueprint(
  id: string,
  newName: string,
  storage: Storage = localStorage,
): SavedAreaBlueprint[] {
  const trimmed = newName.trim().slice(0, 48);
  const existing = loadSavedBlueprints(storage);
  if (!trimmed) return existing;
  const list = existing.map((entry) =>
    entry.id === id ? { ...entry, blueprint: { ...entry.blueprint, name: trimmed } } : entry,
  );
  persistSavedBlueprints(list, storage);
  return list;
}

export function deleteSavedBlueprint(
  id: string,
  storage: Storage = localStorage,
): SavedAreaBlueprint[] {
  const list = loadSavedBlueprints(storage).filter((entry) => entry.id !== id);
  persistSavedBlueprints(list, storage);
  return list;
}

export function blueprintFileName(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'area-blueprint';
  return `${slug}.ocblueprint`;
}

export function downloadBlueprintFile(blueprint: AreaBlueprint): void {
  const json = serializeAreaBlueprint(blueprint);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = blueprintFileName(blueprint.name);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
