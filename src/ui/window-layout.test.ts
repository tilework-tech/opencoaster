import { describe, expect, it } from 'vitest';
import {
  MOBILE_MAX_WIDTH,
  cascadePosition,
  clampFullyInView,
  clampPosition,
  effectiveGameSpeed,
  isMobileWidth,
  overlaps,
  positionAwayFromPoint,
} from './window-layout';

const area = { width: 1280, height: 800, top: 40, bottom: 68 };

describe('window layout', () => {
  it('treats viewports narrower than 700px as mobile', () => {
    expect(MOBILE_MAX_WIDTH).toBe(699);
    expect(isMobileWidth(699)).toBe(true);
    expect(isMobileWidth(700)).toBe(false);
  });

  it('cascades new windows diagonally and wraps before leaving the viewport', () => {
    const first = cascadePosition(0, area);
    const second = cascadePosition(1, area);
    expect(second.x).toBeLessThan(first.x);
    expect(second.y).toBeGreaterThan(first.y);
    const far = cascadePosition(500, area);
    expect(far.x).toBeLessThan(1280);
    expect(far.y).toBeLessThan(800);
  });

  it('keeps a wide window fully on screen at its first position', () => {
    expect(cascadePosition(0, area, 460).x + 460).toBeLessThanOrEqual(1280);
    expect(cascadePosition(0, area).x + 380).toBeLessThanOrEqual(1280);
  });

  it('keeps a dragged window title bar reachable', () => {
    const size = { width: 300, height: 200 };
    expect(clampPosition(-900, -50, size, area)).toEqual({ x: -260, y: 40 });
    const far = clampPosition(5000, 5000, size, area);
    expect(far.x).toBe(1240);
    expect(far.y + size.height).toBeLessThanOrEqual(800 - 68);
  });

  it('places new windows away from the current pointer when there is room', () => {
    const position = positionAwayFromPoint(
      { x: 640, y: 400 },
      { width: 340, height: 260 },
      { x: 640, y: 400 },
      area,
    );

    expect(position.x + 340).toBeLessThanOrEqual(640);
  });

  it('keeps new windows above the desktop status bar', () => {
    const size = { width: 340, height: 260 };
    const position = positionAwayFromPoint({ x: 640, y: 400 }, size, { x: 640, y: 20 }, area);

    expect(position.y + size.height).toBeLessThanOrEqual(800 - 68);
  });

  it('clamps the fallback position when no corner clears the pointer', () => {
    const position = positionAwayFromPoint(
      { x: 640, y: 700 },
      { width: 900, height: 700 },
      { x: 640, y: 400 },
      area,
    );

    expect(position.y).toBe(40);
  });

  it('chooses another clear corner when a window already occupies the preferred one', () => {
    const size = { width: 340, height: 260 };
    const point = { x: 1180, y: 20 };
    const first = positionAwayFromPoint({ x: 788, y: 162 }, size, point, area);
    const second = positionAwayFromPoint({ x: 760, y: 190 }, size, point, area, [
      { ...first, ...size },
    ]);

    const overlaps =
      second.x < first.x + size.width &&
      second.x + size.width > first.x &&
      second.y < first.y + size.height &&
      second.y + size.height > first.y;
    expect(overlaps).toBe(false);
  });

  it('finds a free slot between occupied corners before overlapping anything', () => {
    const size = { width: 340, height: 260 };
    const occupied = [
      { x: 16, y: 50, ...size },
      { x: 924, y: 50, ...size },
      { x: 16, y: 462, ...size },
      { x: 924, y: 462, ...size },
    ];
    const at = positionAwayFromPoint({ x: 500, y: 100 }, size, { x: 640, y: 20 }, area, occupied);

    const overlaps = occupied.some(
      (rect) =>
        at.x < rect.x + rect.width &&
        at.x + size.width > rect.x &&
        at.y < rect.y + rect.height &&
        at.y + size.height > rect.y,
    );
    expect(overlaps).toBe(false);
  });

  it('fits a shorter window between open windows when every full-height slot covers a title', () => {
    const compactArea = { width: 960, height: 720, top: 172, bottom: 68 };
    const size = { width: 310, height: 465 };
    const occupied = [
      { x: 16, y: 482, width: 340, height: 166 },
      { x: 604, y: 482, width: 340, height: 166 },
      { x: 584, y: 182, width: 360, height: 136 },
    ];
    const titles = occupied.map((bounds) => ({ ...bounds, height: 34 }));
    const at = positionAwayFromPoint(
      { x: 514, y: 182 },
      size,
      { x: 350, y: 66 },
      compactArea,
      occupied,
      titles,
    );

    const window = { ...size, ...at };
    expect(window.height).toBeGreaterThanOrEqual(160);
    expect(occupied.some((bounds) => overlaps(bounds, window))).toBe(false);
  });

  it('fits a wide window when the only clear slot is exactly the minimum height', () => {
    const compactArea = { width: 960, height: 720, top: 172, bottom: 68 };
    const size = { width: 600, height: 340 };
    const occupied = [
      { x: 16, y: 342, width: 430, height: 134 },
      { x: 604, y: 476, width: 340, height: 172 },
    ];
    const titles = occupied.map((bounds) => ({ ...bounds, height: 34 }));
    const at = positionAwayFromPoint(
      { x: 256, y: 278 },
      size,
      { x: 680, y: 80 },
      compactArea,
      occupied,
      titles,
    );

    const window = { ...size, ...at };
    expect(window.height).toBe(160);
    expect(occupied.some((bounds) => overlaps(bounds, window))).toBe(false);
  });

  it('keeps existing titles clear when a tall window only fits in a shorter slot', () => {
    const area = { width: 960, height: 720, top: 172, bottom: 68 };
    const size = { width: 340, height: 520 };
    const occupied = [
      { x: 8, y: 182, width: 475, height: 195 },
      { x: 8, y: 430, width: 475, height: 208 },
      { x: 483, y: 245, width: 469, height: 393 },
    ];
    const titles = occupied.map((bounds) => ({ ...bounds, height: 30 }));
    const at = positionAwayFromPoint(
      { x: 8, y: 182 },
      size,
      { x: 400, y: 80 },
      area,
      occupied,
      titles,
    );

    expect(at.height).toBeGreaterThanOrEqual(160);
    expect(titles.some((title) => overlaps(title, { ...size, ...at }))).toBe(false);
  });

  it('uses a shallow pane’s natural height when a taller window would cover another title', () => {
    const area = { width: 960, height: 720, top: 188, bottom: 68 };
    const size = { width: 600, height: 340 };
    const occupied = [
      { x: 16, y: 342, width: 430, height: 134 },
      { x: 604, y: 476, width: 340, height: 172 },
    ];
    const titles = occupied.map((bounds) => ({ ...bounds, height: 34 }));
    const at = positionAwayFromPoint(
      { x: 256, y: 294 },
      size,
      { x: 280, y: 42 },
      area,
      occupied,
      titles,
      136,
    );
    expect(at).toEqual({ x: 8, y: 188, height: 136 });
  });

  it('keeps a remembered window fully inside a narrower viewport after resize', () => {
    const narrow = { width: 960, height: 720, top: 90, bottom: 68 };
    const at = clampFullyInView(924, 556, { width: 340, height: 160 }, narrow);
    expect(at.x + 340).toBeLessThanOrEqual(narrow.width - 8);
    expect(at.x).toBeGreaterThanOrEqual(8);
    expect(at.y + 160).toBeLessThanOrEqual(narrow.height - narrow.bottom);
  });

  it('limits four-times speed to two-times while construction is active', () => {
    expect(effectiveGameSpeed(4, true)).toBe(2);
    expect(effectiveGameSpeed(4, false)).toBe(4);
  });
});
