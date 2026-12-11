import { WORLD_THEMES } from '../../sim/map/scenery/themes/world';
import { Biome } from '../../sim/zoo/biomes';
import { describe, expect, it } from 'vitest';
import {
  SCENERY_CATALOG,
  SCENERY_GROUPS,
  SceneryCategory,
  SceneryItem,
} from '../../sim/map/scenery';
import {
  HABITAT_BIOME_FILTERS,
  filterSceneryByBiome,
  sceneryBrowseThemes,
  sceneryInGroup,
  sceneryInHabitat,
  sceneryInHabitatPicker,
  sceneryInTheme,
  sceneryRotates,
  sceneryThumbnailKey,
  sceneryTooltip,
} from './scenery-picker';
import { World } from '../../sim/core/world';
import { prepareSandbox } from '../../sim/scenario/sandbox';
import { sceneryResearchAvailable } from '../../sim/research/scenery-research';

describe('scenery picker', () => {
  it('offers every placeable catalog item exactly once across the groups and themes', () => {
    const offered = [
      ...SCENERY_GROUPS.flatMap((group) => sceneryInGroup(group.category)),
      ...WORLD_THEMES.flatMap((theme) => sceneryInTheme(theme.id)),
    ].map((entry) => entry.index);
    // Donation Boxes and Info Signs are placed with the path-addition tools instead.
    const pathAdditions = [SceneryItem.DonationBox, SceneryItem.ExhibitInfoSign] as number[];
    expect(offered.sort((a, b) => a - b)).toEqual(
      SCENERY_CATALOG.filter((item) => !item.rideOnly && !pathAdditions.includes(item.id)).map(
        ({ id }) => id,
      ),
    );
  });

  it('keeps each non-habitat group and each habitat biome filter small enough to browse at a glance', () => {
    for (const group of SCENERY_GROUPS) {
      if (group.category === SceneryCategory.Habitat) continue;
      expect(sceneryInGroup(group.category).length, group.label).toBeLessThanOrEqual(12);
    }
    for (const filter of HABITAT_BIOME_FILTERS) {
      if (filter.biome === 0) continue;
      expect(sceneryInHabitat(filter.biome).length, filter.label).toBeLessThanOrEqual(16);
    }
  });

  it('exposes all 11 Grand monumental landmarks immediately in General browse groups', () => {
    const generalIds = new Set(
      SCENERY_GROUPS.flatMap((group) => sceneryInGroup(group.category)).map((entry) => entry.index),
    );
    for (let id = 2600; id <= 2610; id++) expect(generalIds.has(id as SceneryItem)).toBe(true);
  });

  it('offers biome filter pills for All, Rainforest, Arctic, Desert, Savanna, and Wetland', () => {
    expect(HABITAT_BIOME_FILTERS.map(({ label, biome }) => [label, biome])).toEqual([
      ['All', 0],
      ['Rainforest', Biome.Rainforest],
      ['Arctic', Biome.Tundra],
      ['Desert', Biome.Desert],
      ['Savanna', Biome.Savanna],
      ['Wetland', Biome.Wetland],
    ]);
    const allHabitat = sceneryInHabitat(0);
    expect(allHabitat).toEqual(sceneryInGroup(SceneryCategory.Habitat));
    expect(allHabitat.map(({ index }) => index)).toContain(SceneryItem.ExhibitFeeder);

    const rainforest = sceneryInHabitat(Biome.Rainforest);
    const rainforestIds = rainforest.map(({ index }) => index);
    expect(rainforestIds).toContain(SceneryItem.BroadleafFern);
    for (let id = SceneryItem.KapokCanopyTree; id <= SceneryItem.ThatchedRainforestHut; id++) {
      expect(rainforestIds).toContain(id);
    }
    expect(
      rainforest.every(({ definition }) => ((definition.biome ?? 0) & Biome.Rainforest) !== 0),
    ).toBe(true);

    const arctic = sceneryInHabitat(Biome.Tundra);
    expect(arctic.map(({ index }) => index)).toContain(SceneryItem.TundraWillow);
    expect(arctic.map(({ index }) => index)).not.toContain(SceneryItem.KapokCanopyTree);

    const pickerAll = sceneryInHabitatPicker(0).map(({ index }) => index);
    expect(pickerAll).toContain(SceneryItem.PlayBall);
    expect(pickerAll).toContain(SceneryItem.ExhibitFeeder);
    expect(pickerAll).toContain(SceneryItem.SandstoneOutcrop);
    expect(pickerAll).toContain(SceneryItem.ShadeCanopy);
    expect(pickerAll).toContain(SceneryItem.TimberDen);
    expect(pickerAll).toContain(SceneryItem.KapokCanopyTree);
    expect(pickerAll).toContain(SceneryItem.MossyWaterfallRock);
    expect(pickerAll).toContain(SceneryItem.ThatchedRainforestHut);

    const pickerRainforest = sceneryInHabitatPicker(Biome.Rainforest).map(({ index }) => index);
    expect(pickerRainforest).toContain(SceneryItem.KapokCanopyTree);
    expect(pickerRainforest).toContain(SceneryItem.ThatchedRainforestHut);
    expect(pickerRainforest).not.toContain(SceneryItem.PlayBall);
    expect(pickerRainforest).not.toContain(SceneryItem.DesertAgave);
    expect(filterSceneryByBiome(allHabitat, 0)).toHaveLength(allHabitat.length);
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
    ['atlantis', 'Atlantis', 2500, 12],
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
    expect(sceneryTooltip(SCENERY_CATALOG[SceneryItem.RoseArch]!)).toContain(
      'Pass-through over paths and tracks.',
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

  it('places the Atlantis theme pill directly beside Ocean and makes all 12 items available on Day 1', () => {
    const browse = sceneryBrowseThemes();
    const oceanIdx = browse.findIndex(({ id }) => id === 'tideglass-reef');
    const atlantisIdx = browse.findIndex(({ id }) => id === 'atlantis');
    expect(oceanIdx).toBeGreaterThanOrEqual(0);
    expect(atlantisIdx).toBe(oceanIdx + 1);
    expect(browse[atlantisIdx]!.label).toBe('Atlantis');

    const atlantisItems = sceneryInTheme('atlantis');
    expect(atlantisItems.map(({ index }) => index)).toEqual(
      Array.from({ length: 12 }, (_, i) => 2500 + i),
    );
    const sandbox = new World({ seed: 12, width: 16, height: 16 });
    prepareSandbox(sandbox);
    for (const { index } of atlantisItems) {
      expect(sceneryResearchAvailable(sandbox.research, index)).toBe(true);
    }
  });
});
