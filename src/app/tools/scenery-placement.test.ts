import { describe, expect, it } from 'vitest';
import type { MapData } from '../../render/renderer';
import { World } from '../../sim/core/world';
import { placePath } from '../../sim/map/paths';
import {
  placeScenery,
  planSceneryPlacement,
  SceneryItem,
  SceneryResult,
} from '../../sim/map/scenery';
import { OWNED, PathFlag } from '../../sim/map/tile-map';
import { BarrierId, newBarrierData } from '../../sim/zoo/barriers';
import { autoSnapRoofBase, autoStackWallBase, elevatedSceneryBase } from './scenery-placement';

function flatMap(size = 16, height = 2): MapData {
  const n = size * size;
  return {
    width: size,
    height: size,
    heights: new Uint8Array(n).fill(height),
    surface: new Uint8Array(n),
    slope: new Uint8Array(n),
    waterLevel: new Uint8Array(n),
    ownership: new Uint8Array(n).fill(OWNED),
    pathElements: new Int32Array(0),
    pathCount: 0,
    sceneryElements: new Int32Array(0),
    sceneryCount: 0,
  };
}

describe('wall auto-stacking & roof auto-snapping', () => {
  const CLASSICAL_WALL = 1102 as SceneryItem; // Dial court balustrade (h=2)
  const CLASSICAL_ROOF = 1103 as SceneryItem; // Rose copper canopy (h=1)
  const GLASSHOUSE_WALL = 1302 as SceneryItem; // Glazed mullion wall (h=3)

  it('auto-stacks walls on the same edge and on the neighbor shared opposite edge', () => {
    const map = flatMap(16, 2);
    // Bare tile: no existing wall
    expect(autoStackWallBase(map, 5, 5, 1)).toBeNull();

    // Place story 1 Classical wall (h=2) on (5,5) edge 1 (+y)
    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL]);
    map.sceneryCount = 1;

    // Hovering same edge (5,5,1) snaps to 2 + 2 = 4
    expect(autoStackWallBase(map, 5, 5, 1)).toBe(4);
    // Hovering from neighbor (5,6) shared opposite edge 3 (-y) also snaps to 4
    expect(autoStackWallBase(map, 5, 6, 3)).toBe(4);
    // Adjacent unrelated edge (5,5,0) remains null (ground)
    expect(autoStackWallBase(map, 5, 5, 0)).toBeNull();

    // Add story 2 wall (4..6) on (5,5) edge 1 -> story 3 snaps to 6
    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL, 5, 5, 4, 1, CLASSICAL_WALL]);
    map.sceneryCount = 2;
    expect(autoStackWallBase(map, 5, 5, 1)).toBe(6);
    expect(elevatedSceneryBase(map, 5, 5, CLASSICAL_WALL, 0, 1)).toBe(6);
  });

  it('respects zoo barrier heights when stacking scenery walls on a shared edge', () => {
    const map = flatMap(16, 2);
    // Concrete barrier (height=4) on (6,6) edge 0
    const rawBarrier = -1 - newBarrierData(BarrierId.Concrete, false, false);
    map.sceneryElements = new Int32Array([6, 6, 2, 0, rawBarrier]);
    map.sceneryCount = 1;

    expect(autoStackWallBase(map, 6, 6, 0)).toBe(6);
    expect(autoStackWallBase(map, 7, 6, 2)).toBe(6);
  });

  it('auto-snaps roofs flush onto framing walls on the tile and neighbor shared borders', () => {
    const map = flatMap(16, 2);
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBeNull();

    // Wall on neighbor (6,5) edge 2 (-x) frames tile (5,5)'s +x border at z = 2..4
    map.sceneryElements = new Int32Array([6, 5, 2, 2, CLASSICAL_WALL]);
    map.sceneryCount = 1;
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBe(4);
    expect(elevatedSceneryBase(map, 5, 5, CLASSICAL_ROOF, 0, 0)).toBe(4);

    // Add a taller 3-level wall on (5,5) edge 1 (z = 2..5) -> roof snaps to max top = 5
    map.sceneryElements = new Int32Array([6, 5, 2, 2, CLASSICAL_WALL, 5, 5, 2, 1, GLASSHOUSE_WALL]);
    map.sceneryCount = 2;
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBe(5);

    // 2-story Classical walls (z = 2..4 + 4..6) -> roof snaps flush to 6
    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL, 5, 5, 4, 1, CLASSICAL_WALL]);
    map.sceneryCount = 2;
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBe(6);
  });

  it('auto-snaps roofs cleanly above flat & sloped footpaths and preserves AviaryMeshCanopy clearance', () => {
    const map = flatMap(16, 2);
    // Flat footpath at z=2 -> clearance 4
    map.pathElements = new Int32Array([5, 5, 2, 0, 0, 0]);
    map.pathCount = 1;
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBe(4);

    // Sloped footpath at z=2 -> clearance 5
    map.pathElements = new Int32Array([5, 5, 2, PathFlag.Sloped, 0, 0]);
    expect(autoSnapRoofBase(map, 5, 5, CLASSICAL_ROOF)).toBe(5);

    // AviaryMeshCanopy preserves >= ground + 3 (5) over 2-level walls, and rises to 6 over 2-story walls
    map.pathCount = 0;
    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL]);
    map.sceneryCount = 1;
    expect(autoSnapRoofBase(map, 5, 5, SceneryItem.AviaryMeshCanopy)).toBe(5);

    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL, 5, 5, 4, 1, CLASSICAL_WALL]);
    map.sceneryCount = 2;
    expect(autoSnapRoofBase(map, 5, 5, SceneryItem.AviaryMeshCanopy)).toBe(6);
  });

  it('honours explicit height lock, picker height slider, and autoSnap=false overrides', () => {
    const map = flatMap(16, 2);
    map.sceneryElements = new Int32Array([5, 5, 2, 1, CLASSICAL_WALL]);
    map.sceneryCount = 1;

    // Explicit locked Z overrides auto-stack
    expect(elevatedSceneryBase(map, 5, 5, CLASSICAL_WALL, 0, 1, 7)).toBe(7);
    // Explicit picker height slider overrides auto-stack
    expect(elevatedSceneryBase(map, 5, 5, CLASSICAL_WALL, 3, 1, null)).toBe(5);
    // Disabling autoSnap keeps flat ground drag at undefined
    expect(
      elevatedSceneryBase(map, 5, 5, CLASSICAL_WALL, 0, 1, null, { autoSnap: false }),
    ).toBeUndefined();
  });

  it('allows multi-story Classical walls + flush Rose Copper Roof over footpaths with zero false Blocked', () => {
    const world = new World({ seed: 11, width: 16, height: 16 });
    const map = world.map;
    map.fillFlat(2);
    map.ownership.fill(OWNED);

    expect(placePath(map, { x: 6, y: 6 })).toBe(true);
    // Story 1 walls around (6,6) at z = 2 (clear = 4)
    expect(placeScenery(map, 6, 6, CLASSICAL_WALL, 1, 2)).toBe(true);
    expect(placeScenery(map, 6, 6, CLASSICAL_WALL, 3, 2)).toBe(true);
    // Story 2 walls stacked flush at z = 4 (clear = 6)
    expect(placeScenery(map, 6, 6, CLASSICAL_WALL, 1, 4)).toBe(true);
    expect(placeScenery(map, 6, 6, CLASSICAL_WALL, 3, 4)).toBe(true);
    // Rose copper roof seated flush at z = 6 (clear = 7)
    const plan = planSceneryPlacement(map, 6, 6, CLASSICAL_ROOF, 0, 6);
    expect(typeof plan).toBe('object');
    if (typeof plan === 'object') {
      expect(plan.base).toBe(6);
      expect(plan.clear).toBe(7);
      expect(plan.foundation).toBe(false);
    }
    expect(placeScenery(map, 6, 6, CLASSICAL_ROOF, 0, 6)).toBe(true);
    // Second roof at the exact same z=6 is still blocked
    expect(planSceneryPlacement(map, 6, 6, CLASSICAL_ROOF, 0, 6)).toBe(SceneryResult.Blocked);
  });
});
