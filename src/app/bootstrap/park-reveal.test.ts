import { describe, expect, it } from 'vitest';
import {
  ParkRevealGate,
  REVEAL_SETTLED_FRAMES,
  REVEAL_TIMEOUT_MS,
  revealArtPending,
} from './park-reveal';

describe('park reveal gate', () => {
  it('holds a new park until a drawn frame finds no art loading', () => {
    const gate = new ParkRevealGate();
    expect(gate.frame(0, false)).toBe(false);
    gate.hold(0);
    expect(gate.held).toBe(true);
    // Pages trickle in: every frame that still waits for art keeps the park hidden.
    expect(gate.frame(16, true)).toBe(false);
    expect(gate.frame(32, true)).toBe(false);
    for (let i = 1; i < REVEAL_SETTLED_FRAMES; i++)
      expect(gate.frame(32 + i * 16, false)).toBe(false);
    expect(gate.frame(32 + REVEAL_SETTLED_FRAMES * 16, false)).toBe(true);
    expect(gate.held).toBe(false);
    expect(gate.frame(1000, false)).toBe(false);
  });

  it('reveals after the timeout even if art never settles', () => {
    const gate = new ParkRevealGate();
    gate.hold(100);
    expect(gate.frame(100 + REVEAL_TIMEOUT_MS - 1, true)).toBe(false);
    expect(gate.frame(100 + REVEAL_TIMEOUT_MS, true)).toBe(true);
  });

  it('restarts the wait when another park loads', () => {
    const gate = new ParkRevealGate();
    gate.hold(0);
    gate.frame(REVEAL_TIMEOUT_MS - 10, true);
    gate.hold(REVEAL_TIMEOUT_MS - 5);
    expect(gate.frame(REVEAL_TIMEOUT_MS + 10, true)).toBe(false);
  });

  it('keeps a park hidden until its first snapshot is drawn, even with every loaded page idle', () => {
    // A new park's terrain draws before the simulation's first snapshot arrives; that frame
    // requests no ride or stall pages, so idle loaders alone must not reveal it.
    const idle = { worldLoadsPending: false, uploadsPending: false };
    expect(revealArtPending({ snapshot: null, ...idle })).toBe(true);
    expect(revealArtPending({ snapshot: {}, ...idle })).toBe(false);
    expect(revealArtPending({ snapshot: {}, worldLoadsPending: true, uploadsPending: false })).toBe(
      true,
    );
    expect(revealArtPending({ snapshot: {}, worldLoadsPending: false, uploadsPending: true })).toBe(
      true,
    );
  });
});
