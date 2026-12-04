import { describe, expect, it } from 'vitest';
import {
  pathElementSprite,
  queueRailSprites,
  terrainTileCliffSprite,
} from '../../render/world-art';
import { deserialize, serialize } from '../../save/save';
import { Simulation } from '../core/simulation';
import {
  LandMaterial,
  PathRailing,
  PathStyle,
  TerrainEdgeStyle,
  pathRailingAppearance,
} from './styles';
import { paintLand } from './land';
import { PathResult, placePathOutcome } from './paths';
import { OWNED, PathFlag, Surface, TileMap } from './tile-map';

function ownedMap(): TileMap {
  const map = new TileMap(8, 8);
  map.fillFlat(4);
  map.ownership.fill(OWNED);
  return map;
}

describe('construction styles', () => {
  it.each([
    [PathStyle.Road, 'road'],
    [PathStyle.Boardwalk, 'boardwalk'],
    [PathStyle.Brick, 'brick'],
  ])('builds and joins the %s footpath using its own texture', (style, key) => {
    const map = ownedMap();
    expect(placePathOutcome(map, { x: 3, y: 3, style })).toBe(PathResult.Ok);
    expect(placePathOutcome(map, { x: 4, y: 3 })).toBe(PathResult.Ok);
    const tile = map.index(3, 3);
    const path = map.pathElement(tile, -1);
    expect(map.pathEdges(tile)).toBe(1);
    expect(pathElementSprite(map.elFlags[path]!, map.pathStyle[path]!, 0)).toBe(
      `paths/${key}/connection-01`,
    );
  });

  it('keeps the blue queue surface and timber rails without losing queue behavior', () => {
    const map = ownedMap();
    const placement = {
      x: 3,
      y: 3,
      queue: true,
      style: PathStyle.QueueBlue,
      railing: PathRailing.Timber,
    } as const;
    expect(placePathOutcome(map, placement)).toBe(PathResult.Ok);
    const path = map.pathElement(map.index(3, 3), -1);
    const flags = map.elFlags[path]!;
    const appearance = map.pathStyle[path]!;
    expect(flags & PathFlag.Queue).toBe(PathFlag.Queue);
    expect(pathElementSprite(flags, appearance, 0)).toBe('paths/queue-blue/connection-00');
    expect(queueRailSprites(flags, 0, appearance)[0]?.sprite).toBe('paths/rail/timber/edge-0');
  });

  it('preserves a queue connection on either side when replacing only the appearance', () => {
    const map = ownedMap();
    for (const x of [2, 3, 4])
      expect(placePathOutcome(map, { x, y: 3, queue: true })).toBe(PathResult.Ok);
    const middle = map.index(3, 3);
    expect(map.pathEdges(middle)).toBe(0b0101);
    expect(
      placePathOutcome(map, {
        x: 3,
        y: 3,
        queue: true,
        style: PathStyle.QueueGreen,
        railing: PathRailing.Timber,
      }),
    ).toBe(PathResult.Ok);
    expect(map.pathEdges(middle)).toBe(0b0101);
  });

  it('paints frost on owned land while leaving terrain height and ownership alone', () => {
    const map = ownedMap();
    const tile = map.index(3, 3);
    map.ownership[map.index(4, 3)] = 0;
    expect(paintLand(map, 3, 3, 2, 1, LandMaterial.Frost)).toBe(false);
    expect(map.surface[tile]).toBe(Surface.Grass);
    expect(paintLand(map, 3, 3, 1, 1, LandMaterial.Frost)).toBe(true);
    expect(map.surface[tile]).toBe(LandMaterial.Frost);
    expect(map.heights[tile]).toBe(4);
    expect(map.ownership[tile]).toBe(OWNED);
  });

  it('retains painted cliff edges and path appearances after a save round trip', () => {
    const sim = new Simulation({ width: 32, height: 32, seed: 123, maxGuests: 1 });
    const { map } = sim.world;
    map.fillFlat(4);
    map.ownership.fill(OWNED);
    map.waterLevel.fill(0);
    sim.enqueue({
      type: 'paintLand',
      x: 10,
      y: 10,
      width: 1,
      height: 1,
      surface: LandMaterial.Frost,
      edge: TerrainEdgeStyle.Ice,
    });
    sim.enqueue({
      type: 'placePath',
      x: 10,
      y: 10,
      style: PathStyle.Ocean,
      railing: PathRailing.Copper,
    });
    sim.step();
    const restored = deserialize(serialize(sim.world)).map;
    const tile = restored.index(10, 10);
    const path = restored.pathElement(tile, -1);
    expect(terrainTileCliffSprite(restored.terrain[tile]!, 0)).toBe('terrain/edge/ice');
    expect(pathElementSprite(restored.elFlags[path]!, restored.pathStyle[path]!, 0)).toMatch(
      /^paths\/ocean\//,
    );
    expect(pathRailingAppearance(restored.pathStyle[path])).toBe(PathRailing.Copper);
    expect(restored.isWalkable(tile)).toBe(true);
  });
});
