import { describe, expect, it } from 'vitest';
import { RideType } from '../sim/rides/ride-types';
import { PieceMode } from '../sim/track/track-types';
import { DESIGNS_KEY, loadDesigns, removeDesign, saveDesign, unusedDesignName } from './library';
import type { TrackDesign } from './format';

class MemoryStorage {
  private readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

const design = (name: string, rideType = RideType.WoodenCoaster): TrackDesign => ({
  name,
  rideType,
  pieces: [
    { piece: 'station', mode: PieceMode.Normal },
    { piece: 'flat', mode: PieceMode.Normal },
  ],
});

describe('saved design library', () => {
  it('starts empty and lists saved designs alphabetically across loads', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    expect(loadDesigns(storage)).toEqual([]);
    saveDesign(design('Hill Run'), storage);
    saveDesign(design('Creek Dash', RideType.JuniorRollerCoaster), storage);
    expect(loadDesigns(storage).map((d) => d.name)).toEqual(['Creek Dash', 'Hill Run']);
  });

  it('replaces a design saved again under the same name', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    saveDesign(design('Hill Run'), storage);
    saveDesign(design('Hill Run', RideType.WildMouseCoaster), storage);
    expect(loadDesigns(storage)).toEqual([design('Hill Run', RideType.WildMouseCoaster)]);
  });

  it('suggests a name that no saved design uses yet', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    expect(unusedDesignName('Hill Run', storage)).toBe('Hill Run');
    saveDesign(design('Hill Run'), storage);
    expect(unusedDesignName('Hill Run', storage)).toBe('Hill Run (2)');
    saveDesign(design('Hill Run (2)'), storage);
    expect(unusedDesignName('Hill Run', storage)).toBe('Hill Run (3)');
  });

  it('removes a design by name', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    saveDesign(design('Hill Run'), storage);
    saveDesign(design('Creek Dash'), storage);
    removeDesign('Hill Run', storage);
    expect(loadDesigns(storage).map((d) => d.name)).toEqual(['Creek Dash']);
  });

  it('skips stored entries that are no longer valid designs and survives corrupt storage', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    saveDesign(design('Hill Run'), storage);
    const stored = JSON.parse(storage.getItem(DESIGNS_KEY)!);
    storage.setItem(DESIGNS_KEY, JSON.stringify([...stored, { format: 'ocdesign', pieces: 3 }]));
    expect(loadDesigns(storage).map((d) => d.name)).toEqual(['Hill Run']);
    storage.setItem(DESIGNS_KEY, '{oops');
    expect(loadDesigns(storage)).toEqual([]);
  });
});
