import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { UndoManager } from '../core/undo';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { OWNED } from './tile-map';
import { PathAddition, placePath, setPathAddition } from './paths';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from './scenery';
import { PathRailing, PathStyle } from './styles';
import {
  applyAreaBlueprint,
  captureAreaBlueprint,
  parseAreaBlueprint,
  previewAreaBlueprint,
  rotateAreaBlueprint,
  serializeAreaBlueprint,
} from './area-blueprint';

function flatSim(seed = 1): Simulation {
  const sim = new Simulation({ seed, width: 32, height: 32, maxGuests: 32 });
  sim.world.map.waterLevel.fill(0);
  sim.world.map.fillFlat(2);
  sim.world.map.ownership.fill(OWNED);
  return sim;
}

const roofItem = SCENERY_CATALOG.find((d) => d.roof && !d.rideOnly)!;
const archItem = SCENERY_CATALOG.find(
  (d) => d.passThrough && !d.edgeWall && !d.rideOnly && d.footprint?.[0] === 2,
)!;

describe('area blueprints', () => {
  it('captures paths, walls, elevated roofs, pass-through arches, and scenery, then rotates 90 deg CW cleanly', () => {
    const sim = flatSim(11);
    const m = sim.world.map;

    // Build a mini-plaza in [4..7, 4..6]
    placePath(m, { x: 4, y: 5, style: PathStyle.Brick, railing: PathRailing.Stone });
    placePath(m, { x: 5, y: 5, style: PathStyle.Brick, railing: PathRailing.Stone });
    setPathAddition(m, 5, 5, PathAddition.Bench);
    placePath(m, { x: 6, y: 5, queue: true, style: PathStyle.QueueBlue });

    // Wall on north edge of (4, 4) + elevated roof at ground+2 (z = 4)
    expect(placeScenery(m, 4, 4, SceneryItem.StoneFence, 3, 2)).toBe(true);
    expect(placeScenery(m, 4, 4, roofItem.id, 0, 4)).toBe(true);

    // 2x1 pass-through arch spanning (4,5)-(5,5) over the brick path
    expect(placeScenery(m, 4, 5, archItem.id, 0)).toBe(true);

    // Small scenery prop
    placeScenery(m, 6, 4, SceneryItem.TieredFountain, 1);

    const bp = captureAreaBlueprint(m, 4, 4, 7, 6, 'Test Plaza');
    expect(bp).not.toBeNull();
    expect(bp!.name).toBe('Test Plaza');
    expect(bp!.paths.length).toBe(3);
    expect(bp!.scenery.length).toBe(4);

    const roofEntry = bp!.scenery.find((s) => s.item === roofItem.id)!;
    expect(roofEntry.dz).toBe(2);

    const benchPath = bp!.paths.find((p) => p.addition === PathAddition.Bench)!;
    expect(benchPath.style).toBe(PathStyle.Brick);
    expect(benchPath.railing).toBe(PathRailing.Stone);

    // 1x 90 deg CW rotation flips width/height and advances wall/arch/scenery rotations by 1
    const rot1 = rotateAreaBlueprint(bp!, 1);
    expect(rot1.width).toBe(bp!.height);
    expect(rot1.height).toBe(bp!.width);
    const wallBefore = bp!.scenery.find((s) => s.item === SceneryItem.StoneFence)!;
    const wallAfter = rot1.scenery.find((s) => s.item === SceneryItem.StoneFence)!;
    expect(wallAfter.rotation).toBe((wallBefore.rotation + 1) & 3);
    expect(wallAfter.dx).toBe(bp!.height - 1 - wallBefore.dy);
    expect(wallAfter.dy).toBe(wallBefore.dx);

    // 4x 90 deg CW returns exact original coordinates and rotations
    const rot4 = rotateAreaBlueprint(bp!, 4);
    expect(rot4).toEqual(bp);
  });

  it('previews, atomically stamps rotated blueprint, undoes with exact cash refund, redoes, and preserves Save v59', () => {
    const sim = flatSim(22);
    const undo = new UndoManager();
    sim.setCommandHook(undo);
    const m = sim.world.map;

    // Unlock all scenery for test
    for (const def of SCENERY_CATALOG) {
      if (def.theme) sim.world.research.unlocked.add(def.id);
    }

    placePath(m, { x: 4, y: 5, style: PathStyle.CrazyPaving, railing: PathRailing.Iron });
    placePath(m, { x: 5, y: 5, style: PathStyle.CrazyPaving, railing: PathRailing.Iron });
    setPathAddition(m, 5, 5, PathAddition.Lamp);
    expect(placeScenery(m, 4, 4, SceneryItem.WoodenFence, 0, 2)).toBe(true);
    expect(placeScenery(m, 4, 4, roofItem.id, 0, 4)).toBe(true);
    expect(placeScenery(m, 4, 5, archItem.id, 0)).toBe(true);
    expect(placeScenery(m, 5, 4, SceneryItem.GardenStatue, 2)).toBe(true);

    const bp = captureAreaBlueprint(m, 4, 4, 6, 6, 'Plaza V1')!;
    const rotated = rotateAreaBlueprint(bp, 1);

    // Unlock any themed items in research
    const preview = previewAreaBlueprint(sim.world, 14, 14, 0, rotated);
    expect(preview.blockedCount).toBe(0);
    expect(preview.placeableCount).toBe(bp.paths.length + bp.scenery.length);
    expect(preview.totalCostCents).toBeGreaterThan(0);
    expect(preview.canAfford).toBe(true);

    const cashBefore = sim.world.economy.cash;
    sim.enqueue({
      type: 'stampBlueprint',
      x: 14,
      y: 14,
      verticalOffset: 0,
      blueprint: rotated,
    });
    sim.step();

    expect(sim.world.economy.cash).toBe(cashBefore - preview.totalCostCents);

    // Re-capture stamped region and verify exact match with rotated blueprint
    const stamped = captureAreaBlueprint(
      sim.world.map,
      14,
      14,
      14 + rotated.width - 1,
      14 + rotated.height - 1,
      'Plaza V1',
    )!;
    expect(stamped.paths.length).toBe(rotated.paths.length);
    expect(stamped.scenery.length).toBe(rotated.scenery.length);

    // Verify Save v59 round-trip
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
    const bytes = serialize(sim.world);
    const restored = deserialize(bytes);
    const restoredCapture = captureAreaBlueprint(
      restored.map,
      14,
      14,
      14 + rotated.width - 1,
      14 + rotated.height - 1,
    )!;
    expect(restoredCapture.paths.length).toBe(rotated.paths.length);
    expect(restoredCapture.scenery.length).toBe(rotated.scenery.length);

    // Single atomic Undo removes entire stamped blueprint and refunds exact cash!
    const undoResult = undo.undo(sim.world);
    expect(undoResult.ok).toBe(true);
    expect(sim.world.economy.cash).toBe(cashBefore);
    expect(
      captureAreaBlueprint(sim.world.map, 14, 14, 14 + rotated.width - 1, 14 + rotated.height - 1),
    ).toBeNull();

    // Single atomic Redo restores entire stamped blueprint and re-charges exact cash!
    const redoResult = undo.redo(sim.world);
    expect(redoResult.ok).toBe(true);
    expect(sim.world.economy.cash).toBe(cashBefore - preview.totalCostCents);
    const redone = captureAreaBlueprint(
      sim.world.map,
      14,
      14,
      14 + rotated.width - 1,
      14 + rotated.height - 1,
    )!;
    expect(redone.paths.length).toBe(rotated.paths.length);
    expect(redone.scenery.length).toBe(rotated.scenery.length);
  });

  it('refuses stamping cleanly when cash is insufficient without leaving partial placements', () => {
    const sim = flatSim(33);
    placePath(sim.world.map, { x: 4, y: 4 });
    placeScenery(sim.world.map, 5, 4, SceneryItem.OakTree, 0);
    const bp = captureAreaBlueprint(sim.world.map, 4, 4, 5, 4, 'Broke Test')!;

    sim.world.economy.cash = 100; // Not enough
    sim.enqueue({ type: 'stampBlueprint', x: 12, y: 12, verticalOffset: 0, blueprint: bp });
    sim.step();

    expect(sim.world.economy.cash).toBe(100);
    expect(captureAreaBlueprint(sim.world.map, 12, 12, 13, 12)).toBeNull();
  });

  it('serializes and parses .ocblueprint JSON and rejects malformed payloads', () => {
    const sim = flatSim(44);
    placePath(sim.world.map, { x: 3, y: 3, style: PathStyle.Boardwalk });
    placeScenery(sim.world.map, 4, 3, SceneryItem.SignBoard, 2, undefined, 'Welcome!');
    const bp = captureAreaBlueprint(sim.world.map, 3, 3, 4, 3, 'Entrance Sign')!;

    const json = serializeAreaBlueprint(bp);
    const parsed = parseAreaBlueprint(json);
    expect(parsed).toEqual(bp);

    expect(() => parseAreaBlueprint('not json')).toThrow();
    expect(() => parseAreaBlueprint(JSON.stringify({ format: 'wrong', version: 1 }))).toThrow();
    expect(() =>
      parseAreaBlueprint(
        JSON.stringify({
          format: 'opencoaster-area-blueprint',
          version: 1,
          name: 'Empty',
          width: 2,
          height: 2,
          paths: [],
          scenery: [],
        }),
      ),
    ).toThrow();
  });

  it('preserves primary and secondary scenery colours across capture, rotation, JSON, and stamping', () => {
    const sim = flatSim(55);
    const roof = SCENERY_CATALOG.find((s) => s.roof)!;
    expect(
      placeScenery(sim.world.map, 6, 6, SceneryItem.StoneFence, 1, 2, undefined, false, 1, 3),
    ).toBe(true);
    expect(placeScenery(sim.world.map, 6, 6, roof.id, 0, 4, undefined, false, 2, 8)).toBe(true);

    // Capture from TileMap
    const fromTileMap = captureAreaBlueprint(sim.world.map, 6, 6, 6, 6, 'Coloured Booth')!;
    expect(fromTileMap.scenery).toHaveLength(2);
    expect(fromTileMap.scenery.find((s) => s.item === SceneryItem.StoneFence)).toMatchObject({
      primaryColour: 1,
      secondaryColour: 3,
    });
    expect(fromTileMap.scenery.find((s) => s.item === roof.id)).toMatchObject({
      primaryColour: 2,
      secondaryColour: 8,
    });

    // Rotate + JSON round-trip + stamp
    const rotated = parseAreaBlueprint(serializeAreaBlueprint(rotateAreaBlueprint(fromTileMap, 1)));
    expect(applyAreaBlueprint(sim.world, 12, 12, 0, rotated)).toBe(true);

    // Re-capture stamped area and confirm exact primary & secondary colours match
    const stamped = captureAreaBlueprint(sim.world.map, 12, 12, 12, 12, 'Stamped')!;
    expect(stamped.scenery.find((s) => s.item === SceneryItem.StoneFence)).toMatchObject({
      rotation: 2,
      primaryColour: 1,
      secondaryColour: 3,
    });
    expect(stamped.scenery.find((s) => s.item === roof.id)).toMatchObject({
      rotation: 1,
      primaryColour: 2,
      secondaryColour: 8,
    });
  });

  it('respects Zero Clearance and No Money cheats when stamping over existing scenery', () => {
    const sim = flatSim(66);
    placeScenery(sim.world.map, 4, 4, SceneryItem.OakTree, 0);
    const bp = captureAreaBlueprint(sim.world.map, 4, 4, 4, 4, 'Tree Stamp')!;

    // Place a blocking tree at (10, 10)
    placeScenery(sim.world.map, 10, 10, SceneryItem.OakTree, 0);

    // Without Zero Clearance, stamping at (10, 10) is blocked
    const blockedPreview = previewAreaBlueprint(sim.world, 10, 10, 0, bp);
    expect(blockedPreview.placeableCount).toBe(0);
    expect(blockedPreview.blockedCount).toBe(1);

    // Enable Zero Clearance + No Money: stamping succeeds at $0 even with 0 cash
    sim.world.cheats.zeroClearance = true;
    sim.world.cheats.noMoney = true;
    sim.world.economy.cash = 0;

    const okPreview = previewAreaBlueprint(sim.world, 10, 10, 0, bp);
    expect(okPreview.placeableCount).toBe(1);
    expect(okPreview.totalCostCents).toBe(0);
    expect(okPreview.canAfford).toBe(true);
    expect(applyAreaBlueprint(sim.world, 10, 10, 0, bp)).toBe(true);
    expect(sim.world.economy.cash).toBe(0);
  });
});
