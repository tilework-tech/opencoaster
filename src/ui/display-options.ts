import { frozenHourForMode, TimeOfDayFreeze } from '../sim/core/cheats';

/** Switches in Game options > Display. They live in the browser's local storage, not in a save. */
export type DisplayOption =
  | 'height-labels'
  | 'gridlines'
  | 'construction-marker'
  | 'performance-overlay'
  | 'underground-view'
  | 'reduce-resolution-when-slow'
  | 'day-night-cycle'
  | 'lamp-lighting';

/** Quick atmosphere & time-of-day preset (client-side localStorage, zero save bump). */
export type LightingPreset = 'day' | 'golden-hour' | 'night' | 'auto';

export const LIGHTING_PRESET_KEY = 'opencoaster-option-lighting-preset';

const ON_BY_DEFAULT: ReadonlySet<DisplayOption> = new Set(['day-night-cycle', 'lamp-lighting']);

export function displayOptionKey(option: DisplayOption): string {
  return `opencoaster-option-${option}`;
}

export function displayOptionEnabled(
  option: DisplayOption,
  storage: Storage = localStorage,
): boolean {
  const stored = storage.getItem(displayOptionKey(option));
  return stored === null ? ON_BY_DEFAULT.has(option) : stored === 'true';
}

export function setDisplayOption(
  option: DisplayOption,
  enabled: boolean,
  storage: Storage = localStorage,
): void {
  storage.setItem(displayOptionKey(option), String(enabled));
}

export function getLightingPreset(storage: Storage = localStorage): LightingPreset {
  const stored = storage.getItem(LIGHTING_PRESET_KEY);
  if (stored === 'day' || stored === 'golden-hour' || stored === 'night' || stored === 'auto') {
    return stored;
  }
  return displayOptionEnabled('day-night-cycle', storage) ? 'auto' : 'day';
}

export function setLightingPreset(preset: LightingPreset, storage: Storage = localStorage): void {
  storage.setItem(LIGHTING_PRESET_KEY, preset);
  if (preset === 'auto') {
    setDisplayOption('day-night-cycle', true, storage);
  }
}

const PRESET_CYCLE: readonly LightingPreset[] = ['day', 'golden-hour', 'night', 'auto'];

export function nextLightingPreset(current: LightingPreset): LightingPreset {
  const idx = PRESET_CYCLE.indexOf(current);
  return PRESET_CYCLE[(idx + 1) % PRESET_CYCLE.length]!;
}

export function lightingPresetLabel(preset: LightingPreset): string {
  switch (preset) {
    case 'day':
      return 'Day';
    case 'golden-hour':
      return 'Golden Hour';
    case 'night':
      return 'Night';
    case 'auto':
      return 'Auto Cycle';
  }
}

export function lightingPresetFromCheat(mode: TimeOfDayFreeze): LightingPreset | null {
  switch (mode) {
    case TimeOfDayFreeze.Day:
      return 'day';
    case TimeOfDayFreeze.GoldenHour:
      return 'golden-hour';
    case TimeOfDayFreeze.Night:
      return 'night';
    default:
      return null;
  }
}

/** Resolves effective camera lighting from Creative/Cheats freeze + client-side preset. */
export function resolveCameraLighting(
  cheatFreeze: TimeOfDayFreeze = TimeOfDayFreeze.None,
  storage: Storage = localStorage,
): { dayNight: boolean; frozenHour: number | undefined; preset: LightingPreset } {
  const cheatPreset = lightingPresetFromCheat(cheatFreeze);
  if (cheatPreset) {
    return {
      dayNight: true,
      frozenHour: frozenHourForMode(cheatFreeze),
      preset: cheatPreset,
    };
  }
  const preset = getLightingPreset(storage);
  switch (preset) {
    case 'day':
      return { dayNight: false, frozenHour: 12, preset };
    case 'golden-hour':
      return { dayNight: true, frozenHour: 18.25, preset };
    case 'night':
      return { dayNight: true, frozenHour: 23, preset };
    case 'auto':
      return {
        dayNight: displayOptionEnabled('day-night-cycle', storage),
        frozenHour: undefined,
        preset,
      };
  }
}
