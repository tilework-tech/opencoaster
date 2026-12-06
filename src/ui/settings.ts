import { DEFAULT_MESSAGE_FILTER, MESSAGE_CATEGORIES } from './messages';
import type { MessageFilter } from './messages';

export const SETTINGS_KEY = 'opencoaster.settings.v1';

export const GAME_SPEEDS = [1, 2, 4, 8, 16] as const;
export type GameSpeed = (typeof GAME_SPEEDS)[number];

export type AudioVolume = 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'ambienceVolume';

export interface AudioSettings extends Record<AudioVolume, number> {
  musicOn: boolean;
  parkMusicOn: boolean;
  muted: boolean;
}

/** Player preferences kept across reloads. Not part of the save: they belong to the browser. */
export interface PlayerSettings extends AudioSettings {
  speed: GameSpeed;
  paused: boolean;
  messageFilter: MessageFilter;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  speed: 1,
  paused: false,
  masterVolume: 1,
  musicVolume: 0.7,
  sfxVolume: 1,
  ambienceVolume: 1,
  musicOn: true,
  parkMusicOn: false,
  muted: false,
  messageFilter: { ...DEFAULT_MESSAGE_FILTER },
};

function volume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;
}

function parseMessageFilter(value: unknown): MessageFilter {
  const record =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const filter = { ...DEFAULT_MESSAGE_FILTER };
  for (const category of MESSAGE_CATEGORIES) {
    if (typeof record[category] === 'boolean') filter[category] = record[category];
  }
  return filter;
}

/** Reads saved settings, keeping each field that is valid and defaulting the rest. */
export function parseSettings(raw: string | null): PlayerSettings {
  if (raw === null) return { ...DEFAULT_SETTINGS };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_SETTINGS };
  const record = value as Record<string, unknown>;
  // Older preferences shared one volume between effects and ambience.
  const legacyVolume = volume(record.soundVolume, DEFAULT_SETTINGS.sfxVolume);
  return {
    speed: (GAME_SPEEDS as readonly unknown[]).includes(record.speed)
      ? (record.speed as GameSpeed)
      : DEFAULT_SETTINGS.speed,
    paused: typeof record.paused === 'boolean' ? record.paused : DEFAULT_SETTINGS.paused,
    masterVolume: volume(record.masterVolume, DEFAULT_SETTINGS.masterVolume),
    musicVolume: volume(record.musicVolume, DEFAULT_SETTINGS.musicVolume),
    sfxVolume: volume(record.sfxVolume, legacyVolume),
    ambienceVolume: volume(record.ambienceVolume, legacyVolume),
    musicOn: typeof record.musicOn === 'boolean' ? record.musicOn : DEFAULT_SETTINGS.musicOn,
    parkMusicOn:
      typeof record.parkMusicOn === 'boolean' ? record.parkMusicOn : DEFAULT_SETTINGS.parkMusicOn,
    muted: typeof record.muted === 'boolean' ? record.muted : DEFAULT_SETTINGS.muted,
    messageFilter: parseMessageFilter(record.messageFilter),
  };
}

export function loadSettings(storage: Storage = localStorage): PlayerSettings {
  return parseSettings(storage.getItem(SETTINGS_KEY));
}

export function saveSettings(settings: PlayerSettings, storage: Storage = localStorage): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
