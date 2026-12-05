import { WORLD_THEMES } from '../../sim/map/scenery/themes/world';
import { describe, expect, it } from 'vitest';
import { SCENERY_CATALOG, SCENERY_GROUPS, SceneryItem } from '../../sim/map/scenery';
import {
  sceneryInGroup,
  sceneryInTheme,
  sceneryRotates,
  sceneryThumbnailKey,
  sceneryTooltip,
} from './scenery-picker';

describe('scenery picker', () => {
  it('offers every placeable catalog item exactly once across the groups and themes', () => {
    const offered = [
      ...SCENERY_GROUPS.flatMap((group) => sceneryInGroup(group.category)),
      ...WORLD_THEMES.flatMap((theme) => sceneryInTheme(theme.id)),
    ].map((entry) => entry.index);
    expect(offered.sort((a, b) => a - b)).toEqual(
      SCENERY_CATALOG.filter((item) => !item.rideOnly).map(({ id }) => id),
    );
  });

  it('keeps each group small enough to browse at a glance', () => {
    for (const group of SCENERY_GROUPS)
      expect(sceneryInGroup(group.category).length, group.label).toBeLessThanOrEqual(8);
  });

  it.each([
    ['dune-archive', 'Egyptian', 2100],
    ['moonseed-station', 'Space', 2400],
    ['copper-garden', 'Spooky', 1800],
  ])('expands %s without moving its saved IDs', (id, label, firstItem) => {
    expect(WORLD_THEMES.find((theme) => theme.id === id)).toEqual({
      id,
      label,
      researchItem: firstItem,
    });
    const items = sceneryInTheme(id).map(({ definition }) => definition);
    expect(items.slice(0, 4).map(({ id }) => id)).toEqual([
      firstItem,
      firstItem + 1,
      firstItem + 2,
      firstItem + 3,
    ]);
    expect(items.length).toBeGreaterThanOrEqual(12);
    expect(items.length).toBeLessThanOrEqual(16);
    expect(items.filter(({ footprint }) => footprint).length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ['saltwind-harbor', 'Pirate', 1400, 14],
    ['juniper-ridge', 'Medieval', 2000, 14],
    ['amber-quarry', 'Prehistoric', 1200, 14],
    ['cinderworks', 'Wild West', 1500, 14],
    ['moss-lanterns', 'Pagoda', 1700, 12],
  ])('offers the complete %s set under its existing picker tab', (id, label, first, count) => {
    expect(WORLD_THEMES.find((theme) => theme.id === id)).toEqual({
      id,
      label,
      researchItem: first,
    });
    const items = sceneryInTheme(id).map(({ definition }) => definition);
    expect(items.map(({ id }) => id)).toEqual(Array.from({ length: count }, (_, i) => first + i));
    expect(items.filter(({ footprint }) => footprint).length).toBeGreaterThanOrEqual(3);
    expect(items.some(({ edgeWall }) => edgeWall)).toBe(true);
    expect(items.some(({ roof }) => roof)).toBe(true);
  });

  it.each([
    ['fern-observatory', 'Jungle', 1000, 12],
    ['sundial-court', 'Classical', 1100, 12],
    ['glasshouse-row', 'Botanical', 1300, 11],
    ['starling-aerodrome', 'Aviation', 1600, 12],
    ['winter-weir', 'Winter', 1900, 12],
    ['orchard-fair', 'Wonderland', 2200, 12],
    ['tideglass-reef', 'Ocean', 2300, 12],
  ])('offers the complete %s expansion under the released theme', (id, label, first, count) => {
    expect(WORLD_THEMES.find((theme) => theme.id === id)).toEqual({
      id,
      label,
      researchItem: first,
    });
    const items = sceneryInTheme(id).map(({ definition }) => definition);
    expect(items.map((item) => item.id)).toEqual(
      Array.from({ length: count }, (_, i) => first + i),
    );
    expect(items.filter(({ footprint }) => footprint).length).toBeGreaterThanOrEqual(2);
    expect(items.some(({ edgeWall }) => edgeWall)).toBe(true);
    expect(items.some(({ roof }) => roof)).toBe(true);
  });

  it('shows name, price and description in the tooltip', () => {
    expect(sceneryTooltip(SCENERY_CATALOG[SceneryItem.Boulder]!)).toBe(
      'Boulder, $1.00. One large weathered boulder.',
    );
  });

  it('pictures every item with an atlas key it is drawn from', () => {
    for (const definition of SCENERY_CATALOG) {
      const key = sceneryThumbnailKey(definition, 0);
      expect(key).toMatch(/^(trees|scenery)\//);
      if (definition.native) expect(key).toBe(`scenery/${definition.sprite}/view-0`);
    }
  });

  it('enables Rotate only for walls and directional pieces', () => {
    expect(sceneryRotates(SceneryItem.WoodenFence)).toBe(true);
    expect(sceneryRotates(SceneryItem.GardenStatue)).toBe(true);
    expect(sceneryRotates(SceneryItem.Boulder)).toBe(false);
    expect(sceneryRotates(SceneryItem.OakTree)).toBe(false);
  });
});
