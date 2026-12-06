import { describe, expect, it } from 'vitest';
import { computeTooltipPosition } from './tooltip-position';

describe('computeTooltipPosition', () => {
  it('places tooltips below-right of the pointer when there is room', () => {
    expect(computeTooltipPosition(400, 300, 160, 26, 1280, 800)).toEqual({ left: 414, top: 314 });
  });

  it('flips left of the pointer near the right viewport edge so text is never clipped', () => {
    const pos = computeTooltipPosition(940, 300, 180, 26, 960, 720);
    expect(pos.left + 180).toBeLessThanOrEqual(956);
    expect(pos.left).toBe(746);
  });

  it('flips above the pointer near the bottom viewport edge', () => {
    const pos = computeTooltipPosition(400, 705, 160, 26, 960, 720);
    expect(pos.top + 26).toBeLessThanOrEqual(716);
    expect(pos.top).toBe(669);
  });

  it('places ownership banners above the pointer when requested', () => {
    const pos = computeTooltipPosition(400, 300, 200, 28, 1280, 800, { above: true });
    expect(pos.top).toBe(262);
  });

  it('shifts secondary tips cleanly below visible primary tooltips without overlap', () => {
    const primary = { left: 414, right: 614, top: 314, bottom: 360 };
    const pos = computeTooltipPosition(400, 300, 160, 24, 1280, 800, {
      offsetY: 40,
      avoidBelow: [primary],
    });
    expect(pos.top).toBe(364);
  });
});
