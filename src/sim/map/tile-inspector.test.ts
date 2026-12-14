import { describe, expect, it } from 'vitest';
import { readCommand } from '../../multiplayer/commands';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { extractMapData } from '../../worker/map-data';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { Simulation } from '../core/simulation';
import { UndoManager } from '../core/undo';
import { BarrierId } from '../zoo/barriers';
import { placePath } from './paths';
import {
  placeScenery,
  SCENERY_BY_ID,
  SCENERY_CATALOG,
  SceneryItem,
  sceneryPlacementResult,
  SceneryResult,
} from './scenery';
import {
  packSceneryColours,
  sceneryColourRgb,
  unpackSceneryPrimary,
  unpackScenerySecondary,
} from './scenery-colours';
import { inspectTileElements } from './tile-inspector';
import { ElementType, OWNED } from './tile-map';

function makeSim(): { sim: Simulation; undo: UndoManager } {
  const sim = new Simulation({ seed: 19, width: 20, height: 20, maxGuests: 20 });
  sim.world.map.fillFlat(2);
  sim.world.map.ownership.fill(OWNED);
  sim.world.economy.cash = 1_000_000;
  sim.world.scenario.zoo = { enabled: true };
  for (const item of SCENERY_CATALOG) {
    if (item.theme) sim.world.research.unlocked.add(item.id);
  }
  const undo = new UndoManager();
  sim.setCommandHook(undo);
  return { sim, undo };
}

describe('Pro-Builder Scenery Stacking, Colours & Save v59', () => {
  it('supports elevated z placement for small scenery, large scenery, walls, roofs, and arches', () => {
    const { sim } = makeSim();
    const map = sim.world.map;
    const roof = SCENERY_CATALOG.find((s) => s.roof)!;
    const wall = SCENERY_CATALOG.find((s) => s.edgeWall && !s.rideOnly)!;
    const large = SCENERY_CATALOG.find((s) => s.footprint && !s.rideOnly)!;

    // Ground path at (6, 6) Z=2
    expect(placePath(map, { x: 6, y: 6 })).toBe(true);
    // Pass-through arch at Z=2 right over the path
    expect(sceneryPlacementResult(map, 6, 6, SceneryItem.RoseArch, 0, 2)).toBe(SceneryResult.Ok);
    expect(placeScenery(map, 6, 6, SceneryItem.RoseArch, 0, 2)).toBe(true);
    // Elevated wall at Z=5 and roof at Z=7 above the path+arch
    expect(placeScenery(map, 6, 6, wall.id, 1, 5, undefined, false, 2, 5)).toBe(true);
    expect(placeScenery(map, 6, 6, roof.id, 0, 7, undefined, false, 3, 1)).toBe(true);
    // Elevated small scenery (GardenStatue) stacked on top of the roof at Z=8!
    expect(sceneryPlacementResult(map, 6, 6, SceneryItem.GardenStatue, 2, 8)).toBe(
      SceneryResult.Ok,
    );
    expect(placeScenery(map, 6, 6, SceneryItem.GardenStatue, 2, 8, undefined, false, 4, 6)).toBe(
      true,
    );
    // Elevated large scenery at (10, 10) Z=6
    expect(placeScenery(map, 10, 10, large.id, 1, 6, undefined, false, 1, 7)).toBe(true);

    // Save v59 round-trip preserves elevated z and primary/secondary colours with zero schema bump
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
    const bytes = serialize(sim.world);
    const loaded = deserialize(bytes);
    const mapData = extractMapData(loaded.map);
    expect(mapData.sceneryColours).toBeDefined();

    const statueIdx = (() => {
      for (let i = 0; i < mapData.sceneryCount; i++) {
        const o = i * 5;
        if (
          mapData.sceneryElements[o] === 6 &&
          mapData.sceneryElements[o + 1] === 6 &&
          mapData.sceneryElements[o + 4] === SceneryItem.GardenStatue
        )
          return i;
      }
      return -1;
    })();
    expect(statueIdx).toBeGreaterThanOrEqual(0);
    expect(mapData.sceneryElements[statueIdx * 5 + 2]).toBe(8);
    expect(mapData.sceneryElements[statueIdx * 5 + 3] & 3).toBe(2);
    const packed = mapData.sceneryColours![statueIdx]!;
    expect(unpackSceneryPrimary(packed)).toBe(4);
    expect(unpackScenerySecondary(packed)).toBe(6);
    expect(sceneryColourRgb(4, 6)).toBeGreaterThan(0);
    expect(packSceneryColours(4, 6)).toBe(packed);
  });
});

describe('Tile Inspector enumeration, safe edits, Undo/Redo & Zoo re-validation', () => {
  it('lists stacked elements and nudges, rotates, and deletes a single element without disturbing path underneath', () => {
    const { sim, undo } = makeSim();
    const map = sim.world.map;
    const roof = SCENERY_CATALOG.find((s) => s.roof)!;

    // Build path + elevated roof + elevated statue on tile (8, 8)
    sim.enqueue({ type: 'placePath', x: 8, y: 8 });
    sim.enqueue({
      type: 'placeScenery',
      x: 8,
      y: 8,
      item: roof.id,
      rotation: 0,
      z: 6,
      primaryColor: 1,
      secondaryColor: 3,
    });
    sim.enqueue({
      type: 'placeScenery',
      x: 8,
      y: 8,
      item: SceneryItem.GardenStatue,
      rotation: 0,
      z: 8,
      primaryColor: 2,
      secondaryColor: 0,
    });
    sim.applyPendingCommands();

    const snap = createSnapshot({
      guests: 10,
      staff: 10,
      animals: 10,
      vehicles: 10,
      litter: 10,
      rides: 10,
      mapTiles: 20 * 20,
      patrolWordsPerArea: 4,
      patrolAreas: 40,
    });
    writeSnapshot(sim.world, snap);

    let stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    expect(stack.map((e) => e.category)).toEqual(['surface', 'path', 'roof', 'small-scenery']);
    const statueRow = stack.find((e) => e.category === 'small-scenery')!;
    expect(statueRow.base).toBe(8);
    expect(statueRow.canNudgeUp).toBe(true);
    expect(statueRow.canRotate).toBe(true);
    expect(statueRow.canDelete).toBe(true);

    // 1. Nudge statue UP from Z=8 -> Z=9
    sim.enqueue({ type: 'editTileElement', action: 'nudgeUp', target: statueRow.target! });
    sim.applyPendingCommands();
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    const nudgedUp = stack.find((e) => e.category === 'small-scenery')!;
    expect(nudgedUp.base).toBe(9);

    // 2. Rotate statue from 0 -> 1
    sim.enqueue({ type: 'editTileElement', action: 'rotate', target: nudgedUp.target! });
    sim.applyPendingCommands();
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    const rotated = stack.find((e) => e.category === 'small-scenery')!;
    expect(rotated.target?.facing).toBe(1);

    // 3. Nudge statue DOWN from Z=9 -> Z=8
    sim.enqueue({ type: 'editTileElement', action: 'nudgeDown', target: rotated.target! });
    sim.applyPendingCommands();
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    const nudgedDown = stack.find((e) => e.category === 'small-scenery')!;
    expect(nudgedDown.base).toBe(8);

    // 4. Delete ONLY the statue — footpath AND roof underneath remain completely intact!
    sim.enqueue({ type: 'editTileElement', action: 'delete', target: nudgedDown.target! });
    sim.applyPendingCommands();
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    expect(stack.map((e) => e.category)).toEqual(['surface', 'path', 'roof']);
    expect(map.pathElement(map.index(8, 8), 2)).toBeGreaterThanOrEqual(0);

    // 5. Undo Delete -> Undo NudgeDown -> Undo Rotate -> Undo NudgeUp
    expect(undo.undo(sim.world).ok).toBe(true); // restores statue at Z=8, rot=1
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    expect(stack.find((e) => e.category === 'small-scenery')?.base).toBe(8);

    expect(undo.undo(sim.world).ok).toBe(true); // restores Z=9, rot=1
    expect(undo.undo(sim.world).ok).toBe(true); // restores Z=9, rot=0
    expect(undo.undo(sim.world).ok).toBe(true); // restores Z=8, rot=0
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    const restored = stack.find((e) => e.category === 'small-scenery')!;
    expect(restored.base).toBe(8);
    expect(restored.target?.facing).toBe(0);

    // 6. Redo all 4 edits cleanly
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(undo.redo(sim.world).ok).toBe(true);
    stack = inspectTileElements(extractMapData(map), snap, 8, 8);
    expect(stack.map((e) => e.category)).toEqual(['surface', 'path', 'roof']);
  });

  it.each(['scenery', 'barrier'] as const)(
    'rotates the %s on a tile shared by a shade canopy and zoo fence',
    (kind) => {
      const { sim } = makeSim();
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 5, y: 5, edge: 0, barrierId: BarrierId.ChainLink },
      });
      sim.enqueue({ type: 'placeScenery', x: 5, y: 5, rotation: 0, item: SceneryItem.ShadeCanopy });
      sim.applyPendingCommands();
      const stack = () => inspectTileElements(extractMapData(sim.world.map), null, 5, 5);
      const target = stack().find((row) => row.target?.kind === kind)?.target;
      expect(target?.facing).toBe(0);
      sim.enqueue({ type: 'editTileElement', action: 'rotate', target: target! });
      sim.applyPendingCommands();
      expect(stack().find((row) => row.target?.kind === kind)?.target?.facing).toBe(1);
    },
  );

  it('re-validates Zoo exhibits immediately when a barrier is deleted or undone via Tile Inspector', () => {
    const { sim, undo } = makeSim();
    const map = sim.world.map;
    // Build a 2x2 closed Zoo enclosure at (4..5, 4..5)
    const edges: Array<[number, number, number]> = [
      [4, 4, 3],
      [5, 4, 3],
      [5, 4, 0],
      [5, 5, 0],
      [5, 5, 1],
      [4, 5, 1],
      [4, 5, 2],
      [4, 4, 2],
    ];
    for (const [x, y, edge] of edges) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Wood },
      });
    }
    sim.applyPendingCommands();
    expect(sim.world.exhibits.exhibitOf(map.index(4, 4))).toBeGreaterThan(0);

    // Inspect (4, 4), locate the North barrier (edge 3), and delete it via Tile Inspector
    const stack = inspectTileElements(extractMapData(map), null, 4, 4);
    const barrierRow = stack.find((e) => e.category === 'barrier' && e.target?.facing === 3)!;
    expect(barrierRow).toBeDefined();

    sim.enqueue({ type: 'editTileElement', action: 'delete', target: barrierRow.target! });
    sim.applyPendingCommands();

    // Exhibit must immediately re-validate as open / breached!
    expect(sim.world.exhibits.exhibitOf(map.index(4, 4))).toBe(0);

    // Undo restores the barrier and immediately closes the exhibit again!
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(sim.world.exhibits.exhibitOf(map.index(4, 4))).toBeGreaterThan(0);

    // Confirm barrier element exists again on (4, 4)
    let hasWall = false;
    for (let e = map.firstElement(map.index(4, 4)); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] === ElementType.Wall && (map.elFlags[e] & 3) === 3) hasWall = true;
    }
    expect(hasWall).toBe(true);
  });

  it('guards editTileElement and scenery colours strictly in multiplayer readCommand', () => {
    expect(
      readCommand({
        type: 'editTileElement',
        action: 'nudgeUp',
        target: { kind: 'scenery', x: 5, y: 5, base: 4, item: SceneryItem.GardenStatue, facing: 1 },
      }),
    ).not.toBeNull();
    expect(
      readCommand({
        type: 'editTileElement',
        action: 'delete',
        target: { kind: 'barrier', x: 5, y: 5, base: 2, facing: 3 },
      }),
    ).not.toBeNull();
    // Invalid action / kind / out-of-range height rejected
    expect(
      readCommand({
        type: 'editTileElement',
        action: 'teleport',
        target: { kind: 'scenery', x: 5, y: 5, base: 2 },
      }),
    ).toBeNull();
    expect(
      readCommand({
        type: 'editTileElement',
        action: 'delete',
        target: { kind: 'track', x: 5, y: 5, base: 2 },
      }),
    ).toBeNull();
    expect(
      readCommand({
        type: 'placeScenery',
        x: 5,
        y: 5,
        item: SCENERY_BY_ID[SceneryItem.GardenStatue]!.id,
        z: 6,
        primaryColor: 2,
        secondaryColor: 5,
      }),
    ).not.toBeNull();
    expect(
      readCommand({
        type: 'placeScenery',
        x: 5,
        y: 5,
        item: SceneryItem.GardenStatue,
        primaryColor: 99,
      }),
    ).toBeNull();
  });

  it('respects Zero Clearance, drains uncontained aquarium water on glass delete, and bumps pathVersion on path nudge', () => {
    const { sim } = makeSim();
    const map = sim.world.map;

    // 1. Zero Clearance allows nudging a statue down into a footpath's clearance (path Z=2..4)
    expect(placePath(map, { x: 6, y: 6, z: 2 })).toBe(true);
    sim.enqueue({ type: 'placeScenery', x: 6, y: 6, item: SceneryItem.GardenStatue, z: 4 });
    sim.applyPendingCommands();

    // Without Zero Clearance, nudging statue from Z=4 down to Z=3 collides with the path at Z=2..4
    sim.enqueue({
      type: 'editTileElement',
      action: 'nudgeDown',
      target: { kind: 'scenery', x: 6, y: 6, base: 4, item: SceneryItem.GardenStatue, facing: 0 },
    });
    sim.applyPendingCommands();
    expect(
      inspectTileElements(extractMapData(map), null, 6, 6).find(
        (e) => e.target?.item === SceneryItem.GardenStatue,
      )?.base,
    ).toBe(4);

    // With Zero Clearance enabled, Tile Inspector nudges cleanly into Z=3
    sim.world.cheats.zeroClearance = true;
    sim.enqueue({
      type: 'editTileElement',
      action: 'nudgeDown',
      target: { kind: 'scenery', x: 6, y: 6, base: 4, item: SceneryItem.GardenStatue, facing: 0 },
    });
    sim.applyPendingCommands();
    expect(
      inspectTileElements(extractMapData(map), null, 6, 6).find(
        (e) => e.target?.item === SceneryItem.GardenStatue,
      )?.base,
    ).toBe(3);
    sim.world.cheats.zeroClearance = false;

    // 2. Deleting an AquariumGlass wall via Tile Inspector drains uncontained deep tank water
    for (let x = 10; x <= 11; x++) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 10, edge: 3, barrierId: BarrierId.AquariumGlass },
      });
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 11, edge: 1, barrierId: BarrierId.AquariumGlass },
      });
    }
    for (let y = 10; y <= 11; y++) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 10, y, edge: 2, barrierId: BarrierId.AquariumGlass },
      });
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 11, y, edge: 0, barrierId: BarrierId.AquariumGlass },
      });
    }
    sim.applyPendingCommands();
    sim.enqueue({ type: 'raiseWater', x: 10, y: 10, width: 1, height: 1 });
    sim.enqueue({ type: 'raiseWater', x: 10, y: 10, width: 1, height: 1 });
    sim.applyPendingCommands();
    expect(map.waterLevel[map.index(10, 10)]).toBe(4);

    const glassWall = inspectTileElements(extractMapData(map), null, 10, 10).find(
      (e) => e.category === 'barrier' && e.target?.facing === 3,
    )!;
    expect(glassWall).toBeDefined();
    sim.enqueue({ type: 'editTileElement', action: 'delete', target: glassWall.target! });
    sim.applyPendingCommands();
    expect(map.waterLevel[map.index(10, 10)]).toBe(0);

    // 3. Nudging a path increments pathVersion so queue/stall connections refresh cleanly
    sim.enqueue({ type: 'placePath', x: 4, y: 12, z: 2 });
    sim.applyPendingCommands();
    const beforePathVersion = map.pathVersion;
    sim.enqueue({
      type: 'editTileElement',
      action: 'nudgeUp',
      target: { kind: 'path', x: 4, y: 12, base: 2 },
    });
    sim.applyPendingCommands();
    expect(map.pathVersion).toBeGreaterThan(beforePathVersion);
  });
});
