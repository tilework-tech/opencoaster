import { describe, expect, it } from 'vitest';
import type { MapData } from '../../render/renderer';
import { Z_PIXELS } from '../../render/projection';
import { defaultViewVisibility } from '../../render/view-visibility';
import { SCENERY_CATALOG, SceneryItem } from '../../sim/map/scenery';
import { packSceneryColours } from '../../sim/map/scenery-colours';
import { sampleElementHeightAt, sampleSceneryAt, SceneryProState } from './scenery-pro';

function flatMap(size = 16, height = 2): MapData {
  const n = size * size;
  return {
    width: size,
    height: size,
    heights: new Uint8Array(n).fill(height),
    surface: new Uint8Array(n),
    slope: new Uint8Array(n),
    waterLevel: new Uint8Array(n),
    ownership: new Uint8Array(n).fill(1),
    pathElements: new Int32Array(0),
    pathCount: 0,
    sceneryElements: new Int32Array(0),
    sceneryCount: 0,
  };
}

describe('SceneryProState (Shift-to-Stack & Ctrl-to-Copy-Height)', () => {
  it('locks hovered (tx, ty) on Shift and maps vertical mouse motion smoothly to elevation levels', () => {
    const pro = new SceneryProState();
    const map = flatMap(16, 2);

    // Start Shift over (6, 6) at clientY = 400 with zoom = 1
    const s0 = pro.updateShift({
      active: true,
      shiftKey: true,
      tile: [6, 6],
      edge: null,
      clientY: 400,
      zoom: 1,
      map,
      item: SceneryItem.GardenStatue,
      rotation: 0,
      pickerHeight: 0,
    });
    expect(s0?.tile).toEqual([6, 6]);
    expect(s0?.currentZ).toBe(2);

    // Move mouse UP 4 levels (4 * Z_PIXELS = 64 px) even though cursor tile changed to (4, 4)
    const s1 = pro.updateShift({
      active: true,
      shiftKey: true,
      tile: [4, 4],
      edge: null,
      clientY: 400 - 4 * Z_PIXELS,
      zoom: 1,
      map,
      item: SceneryItem.GardenStatue,
      rotation: 0,
      pickerHeight: 0,
    });
    expect(s1?.tile).toEqual([6, 6]); // tile stays locked!
    expect(s1?.currentZ).toBe(6); // height +4 above ground 2!

    // Move mouse DOWN below ground -> clamps cleanly to supportZ (2)
    const s2 = pro.updateShift({
      active: true,
      shiftKey: true,
      tile: [8, 8],
      edge: null,
      clientY: 400 + 200,
      zoom: 1,
      map,
      item: SceneryItem.GardenStatue,
      rotation: 0,
      pickerHeight: 0,
    });
    expect(s2?.currentZ).toBe(2);

    // Release Shift -> session ends cleanly
    const s3 = pro.updateShift({
      active: true,
      shiftKey: false,
      tile: [8, 8],
      edge: null,
      clientY: 400,
      zoom: 1,
      map,
      item: SceneryItem.GardenStatue,
      rotation: 0,
      pickerHeight: 0,
    });
    expect(s3).toBeNull();
  });

  it('locks elevation to hovered element on Ctrl and retains it across adjacent empty tiles until released', () => {
    const pro = new SceneryProState();
    const lock1 = pro.updateCtrl({
      active: true,
      ctrlKey: true,
      sample: () => ({ z: 6, sourceLabel: 'Roof', fromElement: true }),
    });
    expect(lock1).toEqual({ z: 6, sourceLabel: 'Roof', transient: true });

    // Moving onto an empty adjacent tile while still holding Ctrl retains Z=6
    const lock2 = pro.updateCtrl({
      active: true,
      ctrlKey: true,
      sample: () => ({ z: 2, sourceLabel: 'Ground', fromElement: false }),
    });
    expect(lock2?.z).toBe(6);

    // Releasing Ctrl clears transient lock
    expect(
      pro.updateCtrl({
        active: true,
        ctrlKey: false,
        sample: () => ({ z: 2, sourceLabel: 'Ground', fromElement: false }),
      }),
    ).toBeNull();

    // Pinned height lock from Tile Inspector persists until explicitly cleared
    pro.setPinnedHeightLock(7, 'Station Track');
    expect(pro.heightLock).toEqual({ z: 7, sourceLabel: 'Station Track', transient: false });
    pro.clearPinnedHeightLock();
    expect(pro.heightLock).toBeNull();
  });
});

describe('sampleSceneryAt (Scenery Eyedropper) & sampleElementHeightAt', () => {
  it('samples item, rotation, and primary/secondary colours from small, large, wall, and roof pieces', () => {
    const large = SCENERY_CATALOG.find((s) => s.footprint && s.footprint[0] === 2 && !s.rideOnly)!;
    const map = flatMap(16, 2);
    map.sceneryElements = new Int32Array([
      // index 0: large scenery anchored at (5, 5), rot=0 (covers (5,5) and (6,5)), Z=4
      5,
      5,
      4,
      0,
      large.id,
      // index 1: small scenery at (8, 8), rot=3, Z=5
      8,
      8,
      5,
      3,
      SceneryItem.GardenStatue,
    ]);
    map.sceneryCount = 2;
    map.sceneryColours = new Uint8Array([packSceneryColours(2, 5), packSceneryColours(1, 4)]);

    // Sampling non-anchor footprint cell (6, 5) finds the large scenery and its colours!
    const sampledLarge = sampleSceneryAt(map, [6, 5], null);
    expect(sampledLarge).toEqual({
      item: large.id,
      rotation: 0,
      primaryColor: 2,
      secondaryColor: 5,
      base: 4,
      name: large.name,
    });

    // Sampling small scenery copies rotation=3 and primary=1, secondary=4
    const sampledStatue = sampleSceneryAt(map, [8, 8], null);
    expect(sampledStatue).toEqual({
      item: SceneryItem.GardenStatue,
      rotation: 3,
      primaryColor: 1,
      secondaryColor: 4,
      base: 5,
      name: 'Garden statue',
    });

    // sampleElementHeightAt reads the elevated statue height on (8, 8)
    const sampledHeight = sampleElementHeightAt(
      map,
      null,
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      { width: 800, height: 600 },
      0,
      0,
      [8, 8],
      null,
    );
    expect(sampledHeight).toEqual({ z: 5, sourceLabel: 'Small Scenery', fromElement: true });
  });

  it('ignores hidden elements above Cut-Away height when sampling with Eyedropper or Ctrl-to-Copy-Height', () => {
    const map = flatMap(16, 2);
    const roofItem = SCENERY_CATALOG.find((s) => s.roof && !s.rideOnly)!.id;
    // Stack a ground-level StoneFence (Z=2) underneath an elevated roof (Z=7) on (6, 6)
    map.sceneryElements = new Int32Array([
      6,
      6,
      2,
      1,
      SceneryItem.StoneFence,
      6,
      6,
      7,
      0,
      roofItem,
    ]);
    map.sceneryCount = 2;
    map.sceneryColours = new Uint8Array([packSceneryColours(1, 2), packSceneryColours(3, 4)]);

    const cutAway = { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 4 };

    // Without Cut-Away, sampling (6, 6) picks the upper roof at Z=7
    expect(sampleSceneryAt(map, [6, 6], null)?.item).toBe(roofItem);
    // With Cut-Away at H=4, Eyedropper ignores the sliced-away Z=7 roof and samples the visible Z=2 fence!
    const sampledBelow = sampleSceneryAt(map, [6, 6], null, cutAway);
    expect(sampledBelow?.item).toBe(SceneryItem.StoneFence);
    expect(sampledBelow?.base).toBe(2);

    // Ctrl-to-Copy-Height also ignores the hidden Z=7 roof and locks to visible Z=2!
    const heightBelow = sampleElementHeightAt(
      map,
      null,
      { x: 0, y: 0, zoom: 1, rotation: 0, viewVisibility: cutAway },
      { width: 800, height: 600 },
      0,
      0,
      [6, 6],
      null,
    );
    expect(heightBelow).toEqual({ z: 2, sourceLabel: 'Wall / Fence', fromElement: true });
  });
});
