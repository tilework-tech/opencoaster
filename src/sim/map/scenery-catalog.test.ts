import { describe, expect, it } from 'vitest';
import { ElementType, OWNED } from './tile-map';
import {
  isWallScenery,
  placeScenery,
  removeScenery,
  SCENERY_BY_ID,
  SCENERY_CATALOG,
  SCENERY_GROUPS,
  SceneryCategory,
  SceneryItem,
  sceneryPlacementResult,
  SceneryResult,
} from './scenery';
import { catalogIdOwner } from '../core/catalog-ids';
import { World } from '../core/world';
import { Biome } from '../zoo/biomes';
import { RAINFOREST_BIOME_SCENERY } from './scenery/themes/biome-rainforest';

/** Names by saved ID before the scenery expansion. */
const ORIGINAL = [
  'Oak tree',
  'Conifer',
  'Blossom tree',
  'Shrub',
  'Flower bed',
  'Hedge',
  'Wooden fence',
  'Stone fence',
  'Birch',
  'Autumn tree',
  'Topiary',
  'Palm tree',
  'Cactus',
];

/** Items the player places from the scenery menu; ride-only pieces belong to their ride's tools. */
const PLACEABLE = SCENERY_CATALOG.filter((item) => !item.rideOnly);
const baseDecorations = SCENERY_CATALOG.filter(
  (item) => item.id >= ORIGINAL.length && catalogIdOwner('scenery', item.id) === 'existing',
);

function ownedWorld(): World {
  const world = new World({ seed: 8, width: 12, height: 12 });
  world.map.ownership.fill(0);
  for (const [x, y] of [
    [5, 5],
    [6, 5],
  ] as const) {
    const tile = world.map.index(x, y);
    world.map.ownership[tile] = OWNED;
    world.map.waterLevel[tile] = 0;
  }
  return world;
}

describe('scenery catalog', () => {
  it('keeps the original items at their original IDs', () => {
    ORIGINAL.forEach((name, index) => expect(SCENERY_BY_ID[index]!.name).toBe(name));
    expect(SceneryItem.CactusTree).toBe(12);
  });

  it('assigns unique saved IDs and keeps Zoo viewing scenery before the Z2 range', () => {
    const ids = SCENERY_CATALOG.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id >= 9200)).toEqual([
      9200,
      9201,
      ...ids.filter((id) => id >= 10000),
    ]);
    expect(ids).toContain(10000);
  });

  it('adds at least twelve distinct decorations', () => {
    expect(baseDecorations.length).toBeGreaterThanOrEqual(12);
    const added = baseDecorations;
    expect(new Set(added.map((item) => item.name)).size).toBe(added.length);
    expect(new Set(added.map((item) => item.sprite)).size).toBe(added.length);
  });

  it('gives every item a unique name, sprite, price, height and description', () => {
    expect(new Set(SCENERY_CATALOG.map((item) => item.name)).size).toBe(SCENERY_CATALOG.length);
    expect(new Set(PLACEABLE.map((item) => item.sprite)).size).toBe(PLACEABLE.length);
    for (const item of PLACEABLE) {
      expect(item.priceCents).toBeGreaterThan(0);
      expect(item.removalPriceCents).toBeGreaterThanOrEqual(0);
      expect(item.removalPriceCents).toBeLessThanOrEqual(item.priceCents);
      expect(item.height).toBeGreaterThanOrEqual(1);
      expect(item.width).toBeGreaterThan(0);
      expect(item.blurb.length).toBeGreaterThan(10);
    }
  });

  it('spreads the additions over planting, rocks, fountains and statues, and themed decor', () => {
    const added = baseDecorations;
    const count = (category: SceneryCategory): number =>
      added.filter((item) => item.category === category).length;
    expect(count(SceneryCategory.Gardens)).toBeGreaterThanOrEqual(3);
    expect(count(SceneryCategory.Rocks)).toBeGreaterThanOrEqual(3);
    expect(count(SceneryCategory.Features)).toBeGreaterThanOrEqual(3);
    expect(count(SceneryCategory.Themed)).toBeGreaterThanOrEqual(3);
  });

  it('lists every item in exactly one browse group, and no group is empty', () => {
    for (const item of SCENERY_CATALOG)
      expect(SCENERY_GROUPS.filter((group) => group.category === item.category)).toHaveLength(1);
    for (const group of SCENERY_GROUPS)
      expect(SCENERY_CATALOG.some((item) => item.category === group.category)).toBe(true);
  });

  it('draws every new decoration from its own four-view model at native size', () => {
    for (const item of baseDecorations) {
      expect(item.native).toBe(true);
      expect(isWallScenery(item.id)).toBe(false);
    }
  });

  it('does not describe decorations as functional facilities', () => {
    for (const item of baseDecorations)
      expect(item.blurb).not.toMatch(
        /\b(guests? (use|rest|sit|buy|drink)|restores?|heals?|refill)/i,
      );
  });
});

describe('placing the added scenery', () => {
  const added = baseDecorations.map(({ id }) => id);

  it.each(added)('places, blocks a second piece, and removes item %i', (item) => {
    const world = ownedWorld();
    const map = world.map;
    expect(sceneryPlacementResult(map, 5, 5, item)).toBe(SceneryResult.Ok);
    expect(placeScenery(map, 5, 5, item, 2)).toBe(true);
    const element = map.firstElement(map.index(5, 5));
    expect(map.elType[element]).toBe(ElementType.SmallScenery);
    expect(map.elData[element]).toBe(item);
    expect(map.elFlags[element]).toBe(2);
    expect(map.elClear[element] - map.elBase[element]).toBe(SCENERY_BY_ID[item]!.height);
    expect(sceneryPlacementResult(map, 5, 5, item)).toBe(SceneryResult.Blocked);
    expect(sceneryPlacementResult(map, 6, 5, item)).toBe(SceneryResult.Ok);
    expect(removeScenery(map, 5, 5)).toBe(item);
    expect(map.firstElement(map.index(5, 5))).toBe(-1);
  });

  it.each(added)('refuses item %i on unowned land and under water', (item) => {
    const world = ownedWorld();
    const map = world.map;
    expect(sceneryPlacementResult(map, 3, 3, item)).toBe(SceneryResult.NotOwned);
    const tile = map.index(6, 5);
    map.waterLevel[tile] = map.heights[tile] + 1;
    expect(sceneryPlacementResult(map, 6, 5, item)).toBe(SceneryResult.Underwater);
  });

  it('refuses to place a maze hedge as free-standing scenery', () => {
    const world = ownedWorld();
    expect(sceneryPlacementResult(world.map, 5, 5, SceneryItem.MazeHedge, 0)).toBe(
      SceneryResult.Invalid,
    );
  });

  it('refuses a rotation outside the four quarter turns', () => {
    const world = ownedWorld();
    expect(sceneryPlacementResult(world.map, 5, 5, SceneryItem.Boulder, 4)).toBe(
      SceneryResult.Invalid,
    );
  });
});

describe('rainforest biome decoration pack', () => {
  it('registers all 11 Rainforest items under Z2 fixed IDs 10020–10030 with habitat and biome tags', () => {
    expect(RAINFOREST_BIOME_SCENERY).toHaveLength(11);
    expect(RAINFOREST_BIOME_SCENERY.map(({ id }) => id)).toEqual([
      10020, 10021, 10022, 10023, 10024, 10025, 10026, 10027, 10028, 10029, 10030,
    ]);
    for (const item of RAINFOREST_BIOME_SCENERY) {
      expect(catalogIdOwner('scenery', item.id)).toBe('Z2');
      expect(SCENERY_BY_ID[item.id]).toBe(item);
      expect(item.category).toBe(SceneryCategory.Habitat);
      expect(item.native).toBe(true);
      expect(item.biome).toBe(Biome.Rainforest);
    }
    expect(SCENERY_BY_ID[SceneryItem.KapokCanopyTree]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.BananaPalmGrove]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.BambooClump]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.MonsteraOrchids]!.habitat).toBe('foliage');
    expect(SCENERY_BY_ID[SceneryItem.BirdOfParadise]!.habitat).toBe('foliage');
    expect(SCENERY_BY_ID[SceneryItem.MossyWaterfallRock]!.habitat).toBe('rock');
    expect(SCENERY_BY_ID[SceneryItem.OvergrownTempleRuin]!.habitat).toBe('rock');
    expect(SCENERY_BY_ID[SceneryItem.ThatchedRainforestHut]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[SceneryItem.ThatchedRainforestHut]!.habitat).toBe('shelter');
    expect(SCENERY_BY_ID[SceneryItem.ThatchedRainforestHut]!.shelterCapacity).toBe(4);
  });

  it('places and removes single-tile and 2x1 Rainforest biome pieces cleanly', () => {
    const world = ownedWorld();
    const map = world.map;
    expect(placeScenery(map, 5, 5, SceneryItem.KapokCanopyTree, 0)).toBe(true);
    expect(removeScenery(map, 5, 5)).toBe(SceneryItem.KapokCanopyTree);
    expect(placeScenery(map, 5, 5, SceneryItem.ThatchedRainforestHut, 0)).toBe(true);
    expect(sceneryPlacementResult(map, 6, 5, SceneryItem.TikiTorchStand, 0)).toBe(
      SceneryResult.Blocked,
    );
    expect(removeScenery(map, 5, 5)).toBe(SceneryItem.ThatchedRainforestHut);
  });
});

describe('Arctic & Tundra biome decoration pack (10040–10050)', () => {
  const ARCTIC_IDS = [
    SceneryItem.SnowyPineTree,
    SceneryItem.FrostyBirchTree,
    SceneryItem.GlacierIceSpire,
    SceneryItem.IcebergCluster,
    SceneryItem.SnowCappedBoulders,
    SceneryItem.ArcticIgloo,
    SceneryItem.IceCaveDen,
    SceneryItem.JollySnowman,
    SceneryItem.InukshukCairn,
    SceneryItem.ArcticWoodenSled,
    SceneryItem.FrozenLanternPost,
  ] as const;

  it('registers all 11 Arctic items at fixed Z2 IDs 10040–10050 with Biome.Tundra and Day-1 habitat availability', () => {
    expect(ARCTIC_IDS).toEqual([
      10040, 10041, 10042, 10043, 10044, 10045, 10046, 10047, 10048, 10049, 10050,
    ]);
    for (const id of ARCTIC_IDS) {
      const def = SCENERY_BY_ID[id];
      expect(def, `missing scenery ID ${id}`).toBeDefined();
      expect(catalogIdOwner('scenery', id)).toBe('Z2');
      expect(def!.category).toBe(SceneryCategory.Habitat);
      expect(def!.native).toBe(true);
      expect(def!.biome).toBe(Biome.Tundra);
      expect(def!.theme).toBeUndefined();
      expect(def!.rideOnly).toBeUndefined();
    }
    expect(SCENERY_BY_ID[SceneryItem.SnowyPineTree]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.FrostyBirchTree]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.ArcticIgloo]!.shelterCapacity).toBe(3);
    expect(SCENERY_BY_ID[SceneryItem.IceCaveDen]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[SceneryItem.IceCaveDen]!.shelterCapacity).toBe(4);
  });

  it.each(ARCTIC_IDS)('places and removes Arctic item %i cleanly on owned land', (id) => {
    const world = ownedWorld();
    const map = world.map;
    expect(sceneryPlacementResult(map, 5, 5, id, 0)).toBe(SceneryResult.Ok);
    expect(placeScenery(map, 5, 5, id, 0)).toBe(true);
    expect(removeScenery(map, 5, 5)).toBe(id);
    expect(map.firstElement(map.index(5, 5))).toBe(-1);
  });
});
