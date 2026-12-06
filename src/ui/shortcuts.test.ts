import { describe, expect, it } from 'vitest';
import { shortcutFor } from './shortcuts';

const key = (
  k: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {},
) =>
  shortcutFor({ key: k, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...extra });

describe('default shortcuts', () => {
  it('closes the topmost window on Backspace and every window on Shift+Backspace', () => {
    expect(key('Backspace')).toEqual({ type: 'closeTop' });
    expect(key('Backspace', { shiftKey: true })).toEqual({ type: 'closeAll' });
  });

  it('cancels construction on Escape and leaves Enter for focused controls', () => {
    expect(key('Escape')).toEqual({ type: 'cancel' });
    expect(key('Enter')).toBeNull();
    expect(key('Enter', { shiftKey: true })).toBeNull();
  });

  it('rotates the camera on Z and X, and the piece being placed on R', () => {
    expect(key('z')).toEqual({ type: 'rotate', direction: 1 });
    expect(key('x')).toEqual({ type: 'rotate', direction: -1 });
    expect(key('r')).toEqual({ type: 'rotatePiece' });
  });

  it('reserves WASD and Arrow keys for continuous panning', () => {
    for (const k of ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']) {
      expect(key(k)).toBeNull();
      expect(key(k.toUpperCase(), { shiftKey: true })).toBeNull();
    }
  });

  it('assigns path slopes and design height separate keys from view controls', () => {
    expect(key('[')).toEqual({ type: 'pathSlope', slope: 'down' });
    expect(key('\\')).toEqual({ type: 'pathSlope', slope: 'level' });
    expect(key(']')).toEqual({ type: 'pathSlope', slope: 'up' });
    expect(key('u')).toEqual({ type: 'undergroundView' });
    expect(key('PageUp', { shiftKey: true })).toEqual({ type: 'designHeight', direction: 1 });
    expect(key('PageDown', { shiftKey: true })).toEqual({ type: 'designHeight', direction: -1 });
  });

  it('sets game speed with 1, 2 and 4, and steps faster or slower with + and -', () => {
    expect(key('1')).toEqual({ type: 'speed', speed: 1 });
    expect(key('2')).toEqual({ type: 'speed', speed: 2 });
    expect(key('4')).toEqual({ type: 'speed', speed: 4 });
    expect(key('+')).toEqual({ type: 'speedStep', direction: 1 });
    expect(key('=')).toEqual({ type: 'speedStep', direction: 1 });
    expect(key('-')).toEqual({ type: 'speedStep', direction: -1 });
  });

  it('pauses on Space', () => {
    expect(key(' ')).toEqual({ type: 'pause' });
  });

  it('zooms one step with Page Up (out) and Page Down (in)', () => {
    expect(key('PageUp')).toEqual({ type: 'zoom', direction: -1 });
    expect(key('PageDown')).toEqual({ type: 'zoom', direction: 1 });
  });

  it('opens construction windows from F1-F5', () => {
    expect(['F1', 'F2', 'F3', 'F4', 'F5'].map((k) => key(k))).toEqual([
      { type: 'window', id: 'land' },
      { type: 'window', id: 'water' },
      { type: 'window', id: 'scenery' },
      { type: 'window', id: 'paths' },
      { type: 'window', id: 'ride-select' },
    ]);
  });

  it('opens management windows from letter keys, case-insensitively', () => {
    expect(['f', 'N', 'i', 'p', 'g', 'h', 'm', 'K'].map((k) => key(k))).toEqual([
      { type: 'window', id: 'finance' },
      { type: 'window', id: 'research' },
      { type: 'window', id: 'ride-list' },
      { type: 'window', id: 'park' },
      { type: 'window', id: 'guests' },
      { type: 'window', id: 'staff' },
      { type: 'window', id: 'news' },
      { type: 'window', id: 'map' },
    ]);
  });

  it('leaves Tab and Shift+Tab available for browser focus navigation', () => {
    expect(key('Tab')).toBeNull();
    expect(key('Tab', { shiftKey: true })).toBeNull();
  });

  it('toggles pause on Space and Pause', () => {
    expect(key(' ')).toEqual({ type: 'pause' });
    expect(key('Pause')).toEqual({ type: 'pause' });
  });

  it('dismisses the current message on Q', () => {
    expect(key('q')).toEqual({ type: 'dismissMessage' });
    expect(key('Q')).toEqual({ type: 'dismissMessage' });
    expect(key('Q', { shiftKey: true })).toEqual({ type: 'dismissMessage' });
  });

  it('maps Cut-Away toggle and height stepper keys', () => {
    expect(key('c')).toEqual({ type: 'cutAwayToggle' });
    expect(key('C')).toEqual({ type: 'cutAwayToggle' });
    expect(key(',')).toEqual({ type: 'cutAwayHeight', direction: -1 });
    expect(key('.')).toEqual({ type: 'cutAwayHeight', direction: 1 });
    expect(key('{', { shiftKey: true })).toEqual({ type: 'cutAwayHeight', direction: -1 });
    expect(key('}', { shiftKey: true })).toEqual({ type: 'cutAwayHeight', direction: 1 });
  });

  it('ignores browser shortcuts with modifiers', () => {
    expect(key('r', { ctrlKey: true })).toBeNull();
    expect(key('p', { metaKey: true })).toBeNull();
  });
});
