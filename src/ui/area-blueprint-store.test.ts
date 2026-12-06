import { describe, expect, it } from 'vitest';
import {
  AREA_BLUEPRINT_FORMAT,
  AREA_BLUEPRINT_VERSION,
  type AreaBlueprint,
} from '../sim/map/area-blueprint';
import { SceneryItem } from '../sim/map/scenery';
import {
  blueprintFileName,
  deleteSavedBlueprint,
  loadSavedBlueprints,
  renameSavedBlueprint,
  saveBlueprintToLibrary,
} from './area-blueprint-store';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const sampleBlueprint: AreaBlueprint = {
  format: AREA_BLUEPRINT_FORMAT,
  version: AREA_BLUEPRINT_VERSION,
  name: 'Garden Gazebo',
  width: 2,
  height: 2,
  paths: [],
  scenery: [{ dx: 0, dy: 0, dz: 0, item: SceneryItem.TieredFountain, rotation: 0 }],
};

describe('area-blueprint-store', () => {
  it('saves, reloads, renames, and deletes blueprints in storage', () => {
    const storage = createMemoryStorage();
    expect(loadSavedBlueprints(storage)).toEqual([]);

    const saved = saveBlueprintToLibrary(sampleBlueprint, 'Plaza Corner', storage);
    expect(saved.entry.blueprint.name).toBe('Plaza Corner');
    expect(loadSavedBlueprints(storage)).toHaveLength(1);

    const renamed = renameSavedBlueprint(saved.entry.id, 'Grand Corner', storage);
    expect(renamed[0]!.blueprint.name).toBe('Grand Corner');
    expect(loadSavedBlueprints(storage)[0]!.blueprint.name).toBe('Grand Corner');

    const remaining = deleteSavedBlueprint(saved.entry.id, storage);
    expect(remaining).toHaveLength(0);
    expect(loadSavedBlueprints(storage)).toHaveLength(0);
  });

  it('generates clean .ocblueprint filenames', () => {
    expect(blueprintFileName('Grand Entry Plaza!')).toBe('grand-entry-plaza.ocblueprint');
    expect(blueprintFileName('   ')).toBe('area-blueprint.ocblueprint');
  });
});
