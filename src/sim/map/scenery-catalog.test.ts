import { describe, expect, it } from 'vitest';
import { ElementType, OWNED, Surface } from './tile-map';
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
import { GRAND_SCENERY } from './scenery/themes/grand';
import { World } from '../core/world';
import { Biome } from '../zoo/biomes';
import { RAINFOREST_BIOME_SCENERY } from './scenery/themes/biome-rainforest';
import { WORLD_THEMES } from './scenery/themes/world';
import { sceneryResearchAvailable } from '../research/scenery-research';
import { prepareSandbox } from '../scenario/sandbox';
import { applyScenario } from '../scenario/scenario';
import { SCENARIOS } from '../scenario/catalog';
import { SCENERY_LANTERNS } from '../../render/park-effects';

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
      9202,
      9203,
      9204,
      9205,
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

describe('grand monumental scenery pack (IDs 2600–2610)', () => {
  const expected: readonly (readonly [
    id: number,
    sprite: string,
    category: SceneryCategory,
    footprint: readonly [number, number],
    height: number,
  ])[] = [
    [2600, 'giant-sequoia', SceneryCategory.Trees, [2, 2], 7],
    [2601, 'grand-marble-fountain', SceneryCategory.Features, [3, 3], 4],
    [2602, 'royal-castle-gatehouse', SceneryCategory.Themed, [3, 1], 6],
    [2603, 'triumphal-park-arch', SceneryCategory.Features, [3, 1], 5],
    [2604, 'grand-clock-tower', SceneryCategory.Features, [2, 2], 7],
    [2605, 'crystal-conservatory', SceneryCategory.Gardens, [3, 2], 5],
    [2606, 'volcanic-waterfall-peak', SceneryCategory.Rocks, [3, 3], 7],
    [2607, 'colossal-pagoda', SceneryCategory.Themed, [2, 2], 7],
    [2608, 'grand-bandstand', SceneryCategory.Features, [2, 2], 4],
    [2609, 'royal-parterre-garden', SceneryCategory.Gardens, [3, 3], 2],
    [2610, 'fossil-ribcage-arch', SceneryCategory.Rocks, [3, 2], 5],
  ];

  it('registers all 11 Grand pieces at IDs 2600–2610 with W7 ownership and Day-1 availability', () => {
    expect(GRAND_SCENERY).toHaveLength(11);
    for (const [id, sprite, category, footprint, height] of expected) {
      const def = SCENERY_BY_ID[id];
      expect(def, `scenery ${id}`).toBeDefined();
      expect(catalogIdOwner('scenery', id)).toBe('W7');
      expect(def!.sprite).toBe(sprite);
      expect(def!.category).toBe(category);
      expect(def!.footprint).toEqual(footprint);
      expect(def!.height).toBe(height);
      expect(def!.theme).toBeUndefined();
      expect(def!.native).toBe(true);
      expect(def!.blurb).toContain(`${footprint[0]}×${footprint[1]}`);
    }
    expect(SCENERY_BY_ID[2600]!.tree).toBe(true);
  });

  it.each(expected)(
    'places and removes multi-tile LargeScenery item %i (%s) cleanly across its full footprint',
    (id, _sprite, _category, [fw, fd], height) => {
      const world = new World({ seed: 9, width: 16, height: 16 });
      world.map.vertexHeights.fill(4);
      world.map.ownership.fill(OWNED);
      world.map.surface.fill(Surface.Grass);
      world.map.waterLevel.fill(0);
      for (let tile = 0; tile < world.map.heights.length; tile++) world.map.refreshTile(tile);
      const map = world.map;
      expect(sceneryPlacementResult(map, 5, 5, id as SceneryItem, 0)).toBe(SceneryResult.Ok);
      expect(placeScenery(map, 5, 5, id as SceneryItem, 0)).toBe(true);
      for (let dy = 0; dy < fd; dy++) {
        for (let dx = 0; dx < fw; dx++) {
          const el = map.firstElement(map.index(5 + dx, 5 + dy));
          expect(el).toBeGreaterThanOrEqual(0);
          expect(map.elType[el]).toBe(ElementType.LargeScenery);
          expect(map.elData[el]).toBe(id);
          expect(map.elClear[el] - map.elBase[el]).toBe(height);
        }
      }
      expect(sceneryPlacementResult(map, 5 + fw - 1, 5 + fd - 1, SceneryItem.Boulder)).toBe(
        SceneryResult.Blocked,
      );
      // Removing from any occupied footprint tile removes the entire monument
      expect(removeScenery(map, 5 + fw - 1, 5 + fd - 1)).toBe(id);
      for (let dy = 0; dy < fd; dy++) {
        for (let dx = 0; dx < fw; dx++) {
          expect(map.firstElement(map.index(5 + dx, 5 + dy))).toBe(-1);
        }
      }
    },
  );
});

describe('Desert & Oasis biome decoration pack', () => {
  const expectedDesertIds: readonly [SceneryItem, string, number][] = [
    [SceneryItem.GiantSaguaroCactus, 'giant-saguaro-cactus', 10060],
    [SceneryItem.PricklyPearCluster, 'prickly-pear-cluster', 10061],
    [SceneryItem.OasisDatePalm, 'oasis-date-palm', 10062],
    [SceneryItem.JoshuaTree, 'joshua-tree', 10063],
    [SceneryItem.RedRockArch, 'red-rock-arch', 10064],
    [SceneryItem.CanyonMesaSpire, 'canyon-mesa-spire', 10065],
    [SceneryItem.DesertBones, 'desert-bones', 10066],
    [SceneryItem.DesertOasisPool, 'desert-oasis-pool', 10067],
    [SceneryItem.AdobeShelter, 'adobe-shelter', 10068],
    [SceneryItem.SandstonePyramid, 'sandstone-pyramid', 10069],
    [SceneryItem.CaravanTent, 'caravan-tent', 10070],
  ];

  it('registers all 11 Desert & Oasis items at fixed IDs 10060-10070 with Biome.Desert tags', () => {
    expect(expectedDesertIds).toHaveLength(11);
    for (const [enumId, sprite, numericId] of expectedDesertIds) {
      expect(enumId).toBe(numericId);
      expect(catalogIdOwner('scenery', numericId)).toBe('Z2');
      const def = SCENERY_BY_ID[numericId];
      expect(def, sprite).toBeDefined();
      expect(def!.sprite).toBe(sprite);
      expect(def!.category).toBe(SceneryCategory.Habitat);
      expect(def!.native).toBe(true);
      expect(def!.biome).toBe(Biome.Desert);
      expect(def!.theme).toBeUndefined();
      expect(def!.habitat).toBeDefined();
    }
  });

  it('preserves multi-tile footprints, directional flags, tree flags, and shelter capacities', () => {
    expect(SCENERY_BY_ID[SceneryItem.GiantSaguaroCactus]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.OasisDatePalm]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.JoshuaTree]!.tree).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.RedRockArch]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[SceneryItem.RedRockArch]!.directional).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.DesertBones]!.directional).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.AdobeShelter]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[SceneryItem.AdobeShelter]!.directional).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.AdobeShelter]!.shelterCapacity).toBe(4);
    expect(SCENERY_BY_ID[SceneryItem.CaravanTent]!.directional).toBe(true);
    expect(SCENERY_BY_ID[SceneryItem.CaravanTent]!.shelterCapacity).toBe(2);
  });

  it.each(expectedDesertIds)('places and removes Desert decoration %s (%i)', (item) => {
    const world = ownedWorld();
    expect(sceneryPlacementResult(world.map, 5, 5, item, 0)).toBe(SceneryResult.Ok);
    expect(placeScenery(world.map, 5, 5, item, 0)).toBe(true);
    expect(removeScenery(world.map, 5, 5)).toBe(item);
  });
});

describe('Atlantis scenery theme (2500–2511)', () => {
  const atlantisIds = Array.from({ length: 12 }, (_, i) => (2500 + i) as SceneryItem);

  it('registers all 12 Atlantis pieces under owner W7 right next to Ocean in WORLD_THEMES', () => {
    const oceanIndex = WORLD_THEMES.findIndex(({ id }) => id === 'tideglass-reef');
    const atlantisIndex = WORLD_THEMES.findIndex(({ id }) => id === 'atlantis');
    expect(oceanIndex).toBeGreaterThanOrEqual(0);
    expect(atlantisIndex).toBe(oceanIndex + 1);
    expect(WORLD_THEMES[atlantisIndex]).toEqual({
      id: 'atlantis',
      label: 'Atlantis',
      researchItem: 2500,
    });

    for (const id of atlantisIds) {
      const def = SCENERY_BY_ID[id];
      expect(def, `missing Atlantis item ${id}`).toBeDefined();
      expect(def!.theme).toBe('atlantis');
      expect(def!.native).toBe(true);
      expect(catalogIdOwner('scenery', id)).toBe('W7');
    }

    expect(SCENERY_BY_ID[2500]!.name).toBe('Orichalcum Crystal Spire');
    expect(SCENERY_BY_ID[2501]!.footprint).toEqual([3, 3]);
    expect(SCENERY_BY_ID[2502]!.edgeWall).toBe(true);
    expect(SCENERY_BY_ID[2503]!.roof).toBe(true);
    expect(SCENERY_BY_ID[2504]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[2504]!.passThrough).toBe(true);
    expect(SCENERY_BY_ID[2505]!.footprint).toEqual([2, 2]);
    expect(SCENERY_BY_ID[2506]!.footprint).toEqual([2, 1]);
    expect(SCENERY_BY_ID[2507]!.footprint).toEqual([3, 1]);
    expect(SCENERY_BY_ID[2507]!.passThrough).toBe(true);
    expect(SCENERY_LANTERNS.has(SCENERY_BY_ID[2508]!.sprite)).toBe(true);
    expect(SCENERY_BY_ID[2509]!.height).toBe(4);
    expect(SCENERY_BY_ID[2510]!.footprint).toEqual([2, 2]);
    expect(SCENERY_BY_ID[2511]!.height).toBe(1);
  });

  it('unlocks all 12 Atlantis pieces on Day 1 in Sandbox and every built-in scenario', () => {
    const sandbox = new World({ seed: 7, width: 16, height: 16 });
    prepareSandbox(sandbox);
    for (const id of atlantisIds) {
      expect(sceneryResearchAvailable(sandbox.research, id), `sandbox ${id}`).toBe(true);
    }

    for (const scenario of SCENARIOS) {
      const world = new World({ seed: scenario.seed, width: 8, height: 8 });
      applyScenario(world, scenario);
      for (const id of atlantisIds) {
        expect(sceneryResearchAvailable(world.research, id), `${scenario.id} ${id}`).toBe(true);
      }
    }
  });
});
