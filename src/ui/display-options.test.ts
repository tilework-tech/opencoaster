import { describe, expect, it } from 'vitest';
import { TimeOfDayFreeze } from '../sim/core/cheats';
import {
  displayOptionEnabled,
  displayOptionKey,
  getLightingPreset,
  nextLightingPreset,
  resolveCameraLighting,
  setDisplayOption,
  setLightingPreset,
} from './display-options';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('display options', () => {
  it('are off until switched on', () => {
    const storage = memoryStorage();
    expect(displayOptionEnabled('height-labels', storage)).toBe(false);
    expect(displayOptionEnabled('construction-marker', storage)).toBe(false);
    expect(displayOptionEnabled('reduce-resolution-when-slow', storage)).toBe(false);
  });

  it('persist across reads and can be switched off again', () => {
    const storage = memoryStorage();
    setDisplayOption('height-labels', true, storage);
    expect(displayOptionEnabled('height-labels', storage)).toBe(true);
    expect(displayOptionEnabled('gridlines', storage)).toBe(false);
    setDisplayOption('height-labels', false, storage);
    expect(displayOptionEnabled('height-labels', storage)).toBe(false);
    setDisplayOption('reduce-resolution-when-slow', true, storage);
    expect(displayOptionEnabled('reduce-resolution-when-slow', storage)).toBe(true);
  });

  it('keeps the storage keys the Display window has always used', () => {
    expect(displayOptionKey('gridlines')).toBe('opencoaster-option-gridlines');
    expect(displayOptionKey('reduce-resolution-when-slow')).toBe(
      'opencoaster-option-reduce-resolution-when-slow',
    );
  });
});

describe('lighting display options', () => {
  it('are on until switched off', () => {
    const storage = memoryStorage();
    expect(displayOptionEnabled('day-night-cycle', storage)).toBe(true);
    expect(displayOptionEnabled('lamp-lighting', storage)).toBe(true);
    setDisplayOption('day-night-cycle', false, storage);
    expect(displayOptionEnabled('day-night-cycle', storage)).toBe(false);
    expect(displayOptionEnabled('lamp-lighting', storage)).toBe(true);
  });

  it('resolves Day / Golden Hour / Night / Auto lighting presets cleanly without save changes', () => {
    const storage = memoryStorage();
    expect(getLightingPreset(storage)).toBe('auto');
    expect(resolveCameraLighting(TimeOfDayFreeze.None, storage)).toEqual({
      dayNight: true,
      frozenHour: undefined,
      preset: 'auto',
    });

    setLightingPreset('golden-hour', storage);
    expect(getLightingPreset(storage)).toBe('golden-hour');
    expect(resolveCameraLighting(TimeOfDayFreeze.None, storage)).toEqual({
      dayNight: true,
      frozenHour: 18.25,
      preset: 'golden-hour',
    });

    setLightingPreset('night', storage);
    expect(resolveCameraLighting(TimeOfDayFreeze.None, storage)).toEqual({
      dayNight: true,
      frozenHour: 23,
      preset: 'night',
    });

    setLightingPreset('day', storage);
    expect(resolveCameraLighting(TimeOfDayFreeze.None, storage)).toEqual({
      dayNight: false,
      frozenHour: 12,
      preset: 'day',
    });

    // Creative/Cheats freeze overrides client preset when active
    expect(resolveCameraLighting(TimeOfDayFreeze.Night, storage)).toEqual({
      dayNight: true,
      frozenHour: 23,
      preset: 'night',
    });

    expect(nextLightingPreset('day')).toBe('golden-hour');
    expect(nextLightingPreset('golden-hour')).toBe('night');
    expect(nextLightingPreset('night')).toBe('auto');
    expect(nextLightingPreset('auto')).toBe('day');
  });
});
