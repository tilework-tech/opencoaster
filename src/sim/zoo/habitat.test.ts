import { describe, expect, it } from 'vitest';
import { readCommand } from '../../multiplayer/commands';
import { deserialize, serialize } from '../../save/save';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { flatWorld } from '../integration/fixtures';
import { paintLand, setWaterLevel } from '../map/land';
import { placeScenery, removeScenery, SceneryItem } from '../map/scenery';
import { LandMaterial, TerrainEdgeStyle, terrainEdge, terrainMaterial } from '../map/styles';
import { ZooResult } from './action';
import {
  Biome,
  collectHabitatComposition,
  HABITAT_REBUILD_TICKS,
  HabitatCache,
  shelterExhibit,
  scoreHabitat,
  scoreHabitatValue,
} from './habitat';

function park() {
  const world = flatWorld(8, 84);
  world.scenario.zoo = { enabled: true };
  return new Simulation(world);
}

const brush = {
  type: 'zoo',
  action: { type: 'paintBiome', x0: 3, y0: 2, x1: 1, y1: 1, material: LandMaterial.WetlandMud },
} as const;

describe('biome painting', () => {
  it('reports how many tiles changed and explains why a brush had no effect', () => {
    const sim = park();
    const { map } = sim.world;
    sim.enqueue(brush);
    sim.applyPendingCommands();
    expect(sim.world.feedback.detail).toMatch(/6 tiles.*wetland mud/i);
    sim.enqueue(brush);
    sim.applyPendingCommands();
    expect(sim.world.feedback.detail).toMatch(/already/i);
    map.ownership[map.index(2, 2)] = 0;
    sim.enqueue({ ...brush, action: { ...brush.action, material: LandMaterial.DesertSand } });
    sim.applyPendingCommands();
    expect(sim.world.feedback.detail).toMatch(/not owned/i);
    expect(terrainMaterial(map.terrain[map.index(1, 1)]!).id).toBe(LandMaterial.WetlandMud);
  });

  it('explains scenario restrictions without repainting the terrain', () => {
    const sim = park();
    const { map } = sim.world;
    sim.world.scenario.restrictions = { forbidLandscaping: true };
    sim.enqueue(brush);
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.PaintRefused);
    expect(sim.world.feedback.detail).toMatch(/landscaping is not allowed/i);
    expect(terrainMaterial(map.terrain[map.index(1, 1)]!).id).toBe(LandMaterial.Grass);
  });

  it('applies a reversed rectangle through the command queue and keeps or sets cliff edges', () => {
    const sim = park();
    const { map } = sim.world;
    paintLand(map, 1, 1, 1, 1, undefined, TerrainEdgeStyle.Ice);
    sim.enqueue(brush);
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.Ok);
    for (let y = 1; y <= 2; y++)
      for (let x = 1; x <= 3; x++)
        expect(terrainMaterial(map.terrain[map.index(x, y)]!).id).toBe(LandMaterial.WetlandMud);
    expect(terrainEdge(map.terrain[map.index(1, 1)]!).key).toBe('ice');
    expect(terrainMaterial(map.terrain[map.index(4, 2)]!).id).toBe(LandMaterial.Grass);
    expect(paintLand(map, 1, 1, 1, 1, undefined, TerrainEdgeStyle.Timber)).toBe(true);
    expect(terrainMaterial(map.terrain[map.index(1, 1)]!).id).toBe(LandMaterial.WetlandMud);
    expect(terrainEdge(map.terrain[map.index(1, 1)]!).key).toBe('timber');
  });

  it('validates peer input and never partly paints an unowned or out-of-bounds rectangle', () => {
    const sim = park();
    const { map } = sim.world;
    map.ownership[map.index(2, 2)] = 0;
    expect(readCommand(brush)).toEqual(brush);
    for (const patch of [{ material: 255 }, { material: 2 }, { x0: 100 }, { edge: 4 }])
      expect(readCommand({ ...brush, action: { ...brush.action, ...patch } })).toBeNull();
    const before = hashWorld(sim.world);
    for (const command of [brush, { ...brush, action: { ...brush.action, x0: 8 } }]) {
      sim.enqueue(command);
      sim.applyPendingCommands();
      expect(sim.world.feedback.code).not.toBe(ZooResult.Ok);
      expect(hashWorld(sim.world)).toBe(before);
    }
  });
});

describe('exhibit habitat', () => {
  it('gives shelter to the largest share, breaking ties in anchor order and ignoring outside land', () => {
    expect(shelterExhibit([7, 2, 2])).toBe(2);
    expect(shelterExhibit([7, 2, 2, 7])).toBe(7);
    expect(shelterExhibit([0, 7])).toBe(7);
    expect(shelterExhibit([0, 0])).toBe(0);
  });

  it('counts land beneath water, biome foliage and each multi-tile shelter once', () => {
    const { map } = park().world;
    const tiles = [9, 10, 11, 17, 18, 19, 25, 26, 27];
    paintLand(map, 1, 1, 3, 1, LandMaterial.SavannaGrass);
    expect(setWaterLevel(map, 3, 3, 1, 1, map.heights[27]! + 1)).toBe(true);
    expect(placeScenery(map, 1, 1, SceneryItem.ShadeCanopy)).toBe(true);
    expect(placeScenery(map, 3, 1, SceneryItem.SavannaAcacia)).toBe(true);
    expect(placeScenery(map, 1, 2, SceneryItem.SandstoneOutcrop)).toBe(true);
    expect(placeScenery(map, 4, 1, SceneryItem.SavannaAcacia)).toBe(true);
    const composition = collectHabitatComposition(map, tiles);
    expect(composition).toMatchObject({
      area: 9,
      terrain: { [LandMaterial.Grass]: 6, [LandMaterial.SavannaGrass]: 3 },
      water: 1,
      foliage: { [Biome.Savanna]: 1 },
      rocks: 1,
      shelterCapacity: 4,
      enrichment: 0,
    });
    expect(collectHabitatComposition(map, tiles.toReversed())).toEqual(composition);
    expect(collectHabitatComposition(map, [10]).shelterCapacity).toBe(4);
  });

  it('shows current vs target, penalizes both sides of a band, and scales space with residents', () => {
    const { map } = park().world;
    paintLand(map, 1, 1, 2, 1, LandMaterial.SavannaGrass);
    const composition = collectHabitatComposition(map, [9, 10, 11, 12]);
    const requirements = {
      terrain: { [LandMaterial.SavannaGrass]: [600, 800] },
      water: [0, 0],
      foliage: { [Biome.Savanna]: [100, 200] },
      shelterPerAnimal: 2,
      tilesPerAnimal: 3,
    } as const;
    const result = scoreHabitat(composition, requirements, 2);
    expect(result.factors).toContainEqual({
      kind: 'terrain',
      id: LandMaterial.SavannaGrass,
      current: 500,
      target: [600, 800],
      score: 900,
    });
    expect(result.factors).toContainEqual({
      kind: 'area',
      current: 4,
      target: [6, null],
      score: 666,
    });
    expect(result.score).toBe(693);
    expect(scoreHabitatValue(composition, requirements, 2)).toBe(693);
    expect(scoreHabitatValue(composition, requirements, 2, 10)).toBeLessThan(693);
    expect(
      scoreHabitat(
        composition,
        { terrain: { [LandMaterial.SavannaGrass]: [0, 400] }, tilesPerAnimal: 1 },
        1,
      ).score,
    ).toBe(950);
    expect(scoreHabitat(collectHabitatComposition(map, []), requirements, 1).score).toBe(0);
  });

  it('shows the shared shelter target while retaining a species-specific space target', () => {
    const composition = collectHabitatComposition(park().world.map, [9, 10, 11, 12]);
    const preview = scoreHabitat(composition, { tilesPerAnimal: 3, shelterPerAnimal: 1 }, 2, 3);
    expect(preview.factors).toContainEqual(
      expect.objectContaining({ kind: 'shelter', target: [2, null] }),
    );
    expect(preview.factors).toContainEqual(
      expect.objectContaining({ kind: 'area', target: [3, null] }),
    );
  });

  it('counts enrichment inside the exhibit and caps the suitability benefit per resident', () => {
    const { map } = park().world;
    const tiles = [9, 10, 11, 12];
    const requirements = { tilesPerAnimal: 2, shelterPerAnimal: 1 };
    const score = (residents: number) =>
      scoreHabitatValue(collectHabitatComposition(map, tiles), requirements, residents);
    const baseline = [score(1), score(2)];
    expect(placeScenery(map, 1, 1, SceneryItem.PlayBall)).toBe(true);
    expect(placeScenery(map, 1, 2, SceneryItem.ClimbingFrame)).toBe(true);
    expect(collectHabitatComposition(map, tiles).enrichment).toBe(1);
    const fullBenefit = score(1) - baseline[0];
    expect(fullBenefit).toBeGreaterThan(0);
    expect(score(2) - baseline[1]).toBeLessThan(fullBenefit);
    expect(placeScenery(map, 2, 1, SceneryItem.ScratchingPost)).toBe(true);
    expect(placeScenery(map, 3, 1, SceneryItem.WallowingTrough)).toBe(true);
    expect(score(1) - baseline[0]).toBe(fullBenefit);
    expect(score(2) - baseline[1]).toBe(fullBenefit);
  });

  it('limits recomputation and picks up scenery edits and a new exhibit region', () => {
    const { map } = park().world;
    const cache = new HabitatCache();
    const tiles = [9, 10];
    expect(cache.composition(map, 1, tiles, 0).foliage).toEqual({});
    expect(placeScenery(map, 1, 1, SceneryItem.SavannaAcacia)).toBe(true);
    expect(cache.composition(map, 1, tiles, 1).foliage).toEqual({});
    expect(cache.composition(map, 1, tiles, HABITAT_REBUILD_TICKS).foliage).toEqual({
      [Biome.Savanna]: 1,
    });
    expect(removeScenery(map, 1, 1)).toBe(SceneryItem.SavannaAcacia);
    expect(cache.composition(map, 1, [10], 2 * HABITAT_REBUILD_TICKS).area).toBe(1);
  });

  it('replays commands deterministically across a save/load with extended material and scenery IDs', () => {
    const first = park();
    const second = park();
    const paint = { ...brush, action: { ...brush.action, edge: TerrainEdgeStyle.Masonry } };
    for (const sim of [first, second]) {
      sim.enqueue(paint);
      sim.enqueue({ type: 'placeScenery', x: 1, y: 1, item: SceneryItem.ShadeCanopy });
      sim.step();
    }
    const before = first.world;
    const loaded = new Simulation(deserialize(serialize(second.world)));
    expect(terrainMaterial(loaded.world.map.terrain[9]!).id).toBe(LandMaterial.WetlandMud);
    expect(terrainEdge(loaded.world.map.terrain[9]!).key).toBe('masonry');
    expect(collectHabitatComposition(loaded.world.map, [9, 10]).shelterCapacity).toBe(4);
    expect(hashWorld(loaded.world)).toBe(hashWorld(before));
    first.enqueue(brush);
    loaded.enqueue(brush);
    for (let i = 0; i < 48; i++) {
      first.step();
      loaded.step();
    }
    expect(hashWorld(loaded.world)).toBe(hashWorld(first.world));
  });
});
