import type { PieceSlope } from '../app/tools/path/run';
import { GAME_SPEEDS } from './settings';

/** Default keyboard shortcuts of the park view. Pure: maps a key event to an action. */

export type ShortcutAction =
  | { type: 'closeTop' }
  | { type: 'closeAll' }
  | { type: 'cancel' }
  | { type: 'pause' }
  | { type: 'speed'; speed: number }
  | { type: 'speedStep'; direction: -1 | 1 }
  | { type: 'dismissMessage' }
  | { type: 'rotate'; direction: -1 | 1 }
  | { type: 'rotatePiece' }
  | { type: 'pathSlope'; slope: PieceSlope }
  | { type: 'designHeight'; direction: -1 | 1 }
  | { type: 'undergroundView' }
  | { type: 'cutAwayToggle' }
  | { type: 'cutAwayHeight'; direction: -1 | 1 }
  | { type: 'zoom'; direction: -1 | 1 }
  | { type: 'window'; id: string };

export interface KeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const WINDOW_KEYS: Readonly<Record<string, string>> = {
  F1: 'land',
  F2: 'water',
  F3: 'scenery',
  F4: 'paths',
  F5: 'ride-select',
  f: 'finance',
  n: 'research',
  i: 'ride-list',
  p: 'park',
  g: 'guests',
  h: 'staff',
  m: 'news',
  k: 'map',
};

export const PATH_SLOPE_KEYS = {
  down: '[',
  level: '\\',
  up: ']',
} as const satisfies Record<PieceSlope, string>;

const SPEED_KEYS: readonly string[] = GAME_SPEEDS.map(String);

export function shortcutFor(event: KeyLike): ShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (SPEED_KEYS.includes(event.key)) return { type: 'speed', speed: Number(event.key) };
  if (event.key === '+' || event.key === '=') return { type: 'speedStep', direction: 1 };
  if (event.key === '-') return { type: 'speedStep', direction: -1 };
  switch (event.key.toLowerCase()) {
    case 'backspace':
      return { type: event.shiftKey ? 'closeAll' : 'closeTop' };
    case 'escape':
      return { type: 'cancel' };
    case 'z':
      return { type: 'rotate', direction: 1 };
    case 'x':
      return { type: 'rotate', direction: -1 };
    case 'r':
      return { type: 'rotatePiece' };
    case 'u':
      return { type: 'undergroundView' };
    case 'c':
      return { type: 'cutAwayToggle' };
    case ',':
    case '{':
      return { type: 'cutAwayHeight', direction: -1 };
    case '.':
    case '}':
      return { type: 'cutAwayHeight', direction: 1 };
    case 'q':
      return { type: 'dismissMessage' };
    case PATH_SLOPE_KEYS.down:
      return { type: 'pathSlope', slope: 'down' };
    case PATH_SLOPE_KEYS.level:
      return { type: 'pathSlope', slope: 'level' };
    case PATH_SLOPE_KEYS.up:
      return { type: 'pathSlope', slope: 'up' };
    case 'pageup':
      return event.shiftKey
        ? { type: 'designHeight', direction: 1 }
        : { type: 'zoom', direction: -1 };
    case 'pagedown':
      return event.shiftKey
        ? { type: 'designHeight', direction: -1 }
        : { type: 'zoom', direction: 1 };
    case ' ':
    case 'pause':
      return { type: 'pause' };
  }
  const id = WINDOW_KEYS[event.key] ?? WINDOW_KEYS[event.key.toLowerCase()];
  return id ? { type: 'window', id } : null;
}
