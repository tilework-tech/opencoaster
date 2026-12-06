import { describe, expect, it } from 'vitest';
import { SCENERY_BY_ID, SceneryItem } from '../sim/map/scenery';
import { MAX_ELEMENT_BASE } from '../sim/map/tile-map';
import {
  activeViewFilterSummaries,
  clampCutAwayHeight,
  cutAwayLimit,
  defaultCutAwayHeightForMap,
  defaultViewVisibility,
  hasActiveViewFilter,
  isBaseAboveCutAway,
  isLevelAboveCutAway,
  isScenerySeeThrough,
  isVegetationScenery,
  viewVisibilitySignature,
} from './view-visibility';

describe('view-visibility', () => {
  it('defaults to all filters off and produces a stable signature', () => {
    const v = defaultViewVisibility();
    expect(cutAwayLimit(v)).toBeNull();
    expect(hasActiveViewFilter(v, false)).toBe(false);
    expect(activeViewFilterSummaries(v, false)).toEqual([]);
    expect(viewVisibilitySignature(v)).toBe('0');
  });

  it('clamps cut-away height within 0..MAX_ELEMENT_BASE and slices strictly above H', () => {
    expect(clampCutAwayHeight(-5)).toBe(0);
    expect(clampCutAwayHeight(999)).toBe(MAX_ELEMENT_BASE);
    expect(clampCutAwayHeight(4.6)).toBe(5);

    const v = { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 4 };
    const limit = cutAwayLimit(v);
    expect(limit).toBe(4);
    expect(isBaseAboveCutAway(4, limit)).toBe(false);
    expect(isBaseAboveCutAway(5, limit)).toBe(true);
    // Guests/litter sit ~0.094 levels above their floor; keep level 4 visible, slice 4.5+
    expect(isLevelAboveCutAway(4.1, limit)).toBe(false);
    expect(isLevelAboveCutAway(4.5, limit)).toBe(true);
    expect(viewVisibilitySignature(v)).not.toBe('0');
  });

  it('classifies trees/shrubs/gardens separately from walls/buildings/scenery', () => {
    const oak = SCENERY_BY_ID[SceneryItem.OakTree]!;
    const fence = SCENERY_BY_ID[SceneryItem.WoodenFence]!;
    expect(isVegetationScenery(oak)).toBe(true);
    expect(isVegetationScenery(fence)).toBe(false);

    const treesOnly = { ...defaultViewVisibility(), seeThroughTrees: true };
    expect(isScenerySeeThrough(oak, treesOnly)).toBe(true);
    expect(isScenerySeeThrough(fence, treesOnly)).toBe(false);

    const sceneryOnly = { ...defaultViewVisibility(), seeThroughScenery: true };
    expect(isScenerySeeThrough(oak, sceneryOnly)).toBe(false);
    expect(isScenerySeeThrough(fence, sceneryOnly)).toBe(true);
  });

  it('summarizes active filters including underground view', () => {
    const v = {
      ...defaultViewVisibility(),
      cutAwayEnabled: true,
      cutAwayHeight: 6,
      seeThroughRides: true,
      hideGuestsAndStaff: true,
    };
    expect(hasActiveViewFilter(v, false)).toBe(true);
    expect(activeViewFilterSummaries(v, true)).toEqual([
      'Cut-Away H=6',
      'See-Through Rides',
      'Hide Guests & Staff',
      'Underground View',
    ]);
  });

  it('computes a sensible default cut-away height from map ground level', () => {
    const heights = new Uint8Array(16).fill(3);
    heights[1 * 4 + 2] = 7;
    expect(defaultCutAwayHeightForMap({ width: 4, height: 4, heights })).toBe(4);
    expect(defaultCutAwayHeightForMap({ width: 4, height: 4, heights }, [2, 1])).toBe(8);
  });
});
