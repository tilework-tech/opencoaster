import { describe, expect, it } from 'vitest';
import { Z_STEP } from '../sim/core/constants';
import {
  SCENERY_BY_ID,
  SCENERY_CATALOG,
  sceneryFollowsTerrain,
  SceneryItem,
} from '../sim/map/scenery';
import type { Rotation } from './projection';
import { sceneryFoundation } from './scenery-foundation';
import { sceneryDrawZ } from './world-art';

const rotations = [0, 1, 2, 3] as const;
const shapes = [1, 6, 7, 5, 10];

function terrain(mask: number) {
  const index = 2 * 6 + 2;
  const slope = new Uint8Array(36);
  slope[index] = mask;
  return {
    width: 6,
    height: 6,
    heights: new Uint8Array(36).fill(4),
    slope,
    waterLevel: new Uint8Array(36),
  };
}

describe('scenery on slopes', () => {
  it.each(shapes)('mounts structured scenery at its stored level on mask %i', (mask) => {
    const statue = SCENERY_BY_ID[SceneryItem.GardenStatue];
    for (const view of rotations) {
      expect(sceneryDrawZ(statue, 4, mask, 5, view)).toBe(5 * Z_STEP);
      const faces = sceneryFoundation(terrain(mask), 2, 2, 5, view, { item: statue.id, facing: 0 });
      expect(faces.filter((face) => face.kind === 'cap')).toHaveLength(1);
      for (const face of faces)
        for (const point of face.points) {
          expect(point.height).toBeLessThanOrEqual(5);
          expect(point.height).toBeGreaterThanOrEqual(4);
        }
    }
  });

  it('keeps plants and rocks on the ground without masonry in every view', () => {
    for (const view of rotations) {
      for (const item of [
        SceneryItem.OakTree,
        SceneryItem.Shrub,
        SceneryItem.Boulder,
        SceneryItem.FlowerBed,
      ]) {
        expect(sceneryFoundation(terrain(6), 2, 2, 5, view, { item, facing: 0 })).toEqual([]);
        expect(sceneryDrawZ(SCENERY_BY_ID[item], 4, 6, 5, view)).toBeLessThan(5 * Z_STEP);
      }
    }
  });

  it.each(rotations)('supports the full landmark footprint in view %i', (view: Rotation) => {
    const map = terrain(0);
    map.heights[2 * 6 + 2] = 5;
    const faces = sceneryFoundation(map, 2, 2, 5, view, { item: 2104 as SceneryItem, facing: 1 });
    expect(faces.filter((face) => face.kind === 'cap')).toHaveLength(8);
    const sides = faces.filter((face) => face.kind === 'side');
    expect(sides.some((face) => face.points.some((point) => point.height === 4))).toBe(true);
    // No internal vertical faces between the occupied tiles.
    expect(
      sides.every(({ points }) =>
        points[0].x === points[1].x ? [0, 3].includes(points[0].x) : [2, 5].includes(points[0].y),
      ),
    ).toBe(true);
  });

  it.each(rotations)('joins mortar and wall faces to the ramp in view %i', (view: Rotation) => {
    const map = terrain(9); // West edge high, east edge low.
    const faces = sceneryFoundation(map, 2, 2, 5, view, {
      item: SceneryItem.StoneFence,
      facing: 1,
    });
    for (const offset of [0.13, 0.31, 0.58, 0.86]) {
      const x = 2 + offset;
      const intervals = faces
        .flatMap(({ kind, points: [a, b, c, d] }) => {
          if (kind !== 'side' || a.y !== b.y || a.y < 2.83) return [];
          const t = (x - a.x) / (b.x - a.x);
          if (!(t > 0 && t < 1)) return [];
          return [[d.height + (c.height - d.height) * t, a.height + (b.height - a.height) * t]];
        })
        .sort(([first], [second]) => first - second);
      let connected = 5 - offset;
      for (const [low, high] of intervals) {
        expect(low).toBeCloseTo(connected);
        connected = high;
      }
      expect(connected).toBeCloseTo(5);
    }
  });

  it('leaves flat land and water bare below a structure', () => {
    const map = terrain(0);
    const shape = { item: SceneryItem.GardenStatue, facing: 0 };
    expect(sceneryFoundation(map, 2, 2, 4, 0, shape)).toEqual([]);
    map.waterLevel[14] = 6;
    expect(sceneryFoundation(map, 2, 2, 7, 0, shape)).toEqual([]);
  });

  it('never emits solid brick foundations beneath modular roofs', () => {
    const roof = SCENERY_CATALOG.find((entry) => entry.roof === true)!;
    expect(roof).toBeDefined();
    for (const view of rotations) {
      // Roof floating above empty ground or above a coaster track emits zero foundation faces.
      expect(sceneryFoundation(terrain(0), 2, 2, 8, view, { item: roof.id, facing: 0 })).toEqual(
        [],
      );
      expect(sceneryFoundation(terrain(6), 2, 2, 5, view, { item: roof.id, facing: 1 })).toEqual(
        [],
      );
    }
  });

  it('omits foundations below elevated walls while keeping slope shims for ground-level walls', () => {
    const wall = SCENERY_CATALOG.find(
      (entry) => entry.edgeWall === true && !sceneryFollowsTerrain(entry),
    )!;
    expect(wall).toBeDefined();
    for (const view of rotations) {
      // Elevated upper-story wall (base > support level) over empty air/track has no brick block.
      expect(sceneryFoundation(terrain(0), 2, 2, 7, view, { item: wall.id, facing: 0 })).toEqual(
        [],
      );
      expect(sceneryFoundation(terrain(9), 2, 2, 7, view, { item: wall.id, facing: 1 })).toEqual(
        [],
      );
      // Ground-level wall on sloped terrain (base === support level = 5) keeps its slope shim.
      const groundWall = sceneryFoundation(terrain(9), 2, 2, 5, view, {
        item: wall.id,
        facing: 1,
      });
      expect(groundWall.length).toBeGreaterThan(0);
    }
  });
});
