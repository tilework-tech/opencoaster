import { describe, expect, it } from 'vitest';
import { exhibitsServedFrom, frontageDonationBox, frontageHasInfoSign } from './path-amenities';
import { readCommand } from '../../multiplayer/commands';
import { deserialize, SAVE_VERSION, serialize, summarizeSave } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { Simulation } from '../core/simulation';
import { UndoManager } from '../core/undo';
import { flatWorld, layPath, row } from '../integration/fixtures';
import { applyAreaBlueprint, captureAreaBlueprint } from '../map/area-blueprint';
import {
  DONATION_BOX_PRICE_CENTS,
  INFO_SIGN_PRICE_CENTS,
  PathAddition,
  pathAdditionOf,
  placePath,
  setPathAddition,
} from '../map/paths';
import { placeScenery, SceneryItem } from '../map/scenery';
import { ElementType, PATH_DONATION_BOX, PATH_INFO_SIGN, PathFlag } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { BarrierId } from './barriers';
import { refreshExhibits } from './exhibits';

/** A 3×3 glass exhibit at (6..8, 6..8) with a footpath along its north side at y = 5. */
function zooPark() {
  const world = flatWorld(16, 7);
  const sim = new Simulation(world);
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 500_000;
  refreshExhibits(world, true);
  for (let x = 6; x <= 8; x++) {
    for (const [y, edge] of [
      [6, 3],
      [8, 1],
    ] as const)
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Glass },
      });
  }
  for (let y = 6; y <= 8; y++) {
    for (const [x, edge] of [
      [6, 2],
      [8, 0],
    ] as const)
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Glass },
      });
  }
  sim.applyPendingCommands();
  layPath(world, row(5, 3, 11));
  refreshExhibits(world, true);
  const exhibit = world.exhibits.exhibitOf(world.map.index(7, 7));
  expect(exhibit).toBeGreaterThan(0);
  expect(world.exhibits.viewingTiles(exhibit)).toContain(world.map.index(6, 5));
  return { world, sim, exhibit };
}

function pathAt(map: TileMap, x: number, y: number): number {
  return map.pathElement(map.index(x, y), -1);
}

function additionAt(map: TileMap, x: number, y: number): PathAddition {
  const e = pathAt(map, x, y);
  return e < 0 ? PathAddition.None : pathAdditionOf(map.elFlags[e]!, map.elData[e]!);
}

describe('zoo amenity path additions', () => {
  it('stores a Donation Box and an Info Sign in the path payload on ordinary footpaths only', () => {
    const world = flatWorld(12, 3);
    world.economy.cash = 100_000;
    layPath(world, row(2, 2, 5));
    layPath(world, [[2, 4]], true);
    const { map } = world;
    expect(setPathAddition(map, 3, 2, PathAddition.DonationBox)).toBe(true);
    expect(map.elData[pathAt(map, 3, 2)]! & PATH_DONATION_BOX).toBe(PATH_DONATION_BOX);
    expect(additionAt(map, 3, 2)).toBe(PathAddition.DonationBox);
    expect(setPathAddition(map, 4, 2, PathAddition.InfoSign)).toBe(true);
    expect(map.elData[pathAt(map, 4, 2)]! & PATH_INFO_SIGN).toBe(PATH_INFO_SIGN);
    // One addition per path: a bench replaces the box and clears its payload bit.
    expect(setPathAddition(map, 3, 2, PathAddition.Bench)).toBe(true);
    expect(additionAt(map, 3, 2)).toBe(PathAddition.Bench);
    expect(map.elData[pathAt(map, 3, 2)]! & PATH_DONATION_BOX).toBe(0);
    // Queues refuse zoo amenities but still take a Queue-Line TV.
    expect(setPathAddition(map, 2, 4, PathAddition.DonationBox)).toBe(false);
    expect(setPathAddition(map, 2, 4, PathAddition.InfoSign)).toBe(false);
    expect(setPathAddition(map, 2, 4, PathAddition.QueueTv)).toBe(true);
    // Turning a footpath carrying a box into a queue drops the box.
    expect(setPathAddition(map, 5, 2, PathAddition.DonationBox)).toBe(true);
    sim(world).enqueue({ type: 'placePath', x: 5, y: 2, queue: true });
    expect(map.elFlags[pathAt(map, 5, 2)]! & PathFlag.Queue).toBe(PathFlag.Queue);
    expect(additionAt(map, 5, 2)).toBe(PathAddition.None);
  });

  it('charges the former scenery price through the command, refunds it on undo, and restores it on redo', () => {
    const world = flatWorld(12, 3);
    world.economy.cash = 100_000;
    layPath(world, row(2, 2, 5));
    const s = new Simulation(world);
    const undo = new UndoManager();
    s.setCommandHook(undo);
    const cash = world.economy.cash;
    const both = cash - DONATION_BOX_PRICE_CENTS - INFO_SIGN_PRICE_CENTS;
    const run = (x: number, addition: PathAddition) => {
      s.enqueue({ type: 'setPathAddition', x, y: 2, addition });
      s.applyPendingCommands();
    };
    run(3, PathAddition.DonationBox);
    run(4, PathAddition.InfoSign);
    expect(world.economy.cash).toBe(both);
    expect(undo.undo(world).ok).toBe(true);
    expect(additionAt(world.map, 4, 2)).toBe(PathAddition.None);
    expect(world.economy.cash).toBe(cash - DONATION_BOX_PRICE_CENTS);
    expect(undo.redo(world).ok).toBe(true);
    expect(additionAt(world.map, 4, 2)).toBe(PathAddition.InfoSign);
    expect(world.economy.cash).toBe(both);
    // Re-placing the same addition is free.
    run(3, PathAddition.DonationBox);
    expect(world.economy.cash).toBe(both);
    // A park that cannot afford the box keeps its path unchanged.
    world.economy.cash = 100;
    s.enqueue({ type: 'setPathAddition', x: 5, y: 2, addition: PathAddition.DonationBox });
    s.applyPendingCommands();
    expect(additionAt(world.map, 5, 2)).toBe(PathAddition.None);
  });

  it('accepts the new additions in multiplayer commands and rejects unknown ones', () => {
    for (const addition of [PathAddition.DonationBox, PathAddition.InfoSign])
      expect(readCommand({ type: 'setPathAddition', x: 1, y: 2, addition })).not.toBeNull();
    expect(readCommand({ type: 'setPathAddition', x: 1, y: 2, addition: 8 })).toBeNull();
  });

  it('copies the additions through area blueprints and charges their price on stamping', () => {
    const world = flatWorld(16, 3);
    world.economy.cash = 100_000;
    layPath(world, row(2, 2, 4));
    expect(setPathAddition(world.map, 2, 2, PathAddition.DonationBox)).toBe(true);
    expect(setPathAddition(world.map, 3, 2, PathAddition.InfoSign)).toBe(true);
    const blueprint = captureAreaBlueprint(world.map, 2, 2, 4, 2)!;
    expect(blueprint.paths.map((p) => p.addition)).toEqual([
      PathAddition.DonationBox,
      PathAddition.InfoSign,
      PathAddition.None,
    ]);
    const cash = world.economy.cash;
    expect(applyAreaBlueprint(world, 2, 8, 0, blueprint)).toBe(true);
    expect(additionAt(world.map, 2, 8)).toBe(PathAddition.DonationBox);
    expect(additionAt(world.map, 3, 8)).toBe(PathAddition.InfoSign);
    expect(cash - world.economy.cash).toBeGreaterThanOrEqual(
      DONATION_BOX_PRICE_CENTS + INFO_SIGN_PRICE_CENTS,
    );
  });

  it('serves a guest on the viewing tile or on a path joined to it, never one two tiles along', () => {
    const { world, exhibit } = zooPark();
    const { map } = world;
    const viewing = map.index(6, 5);
    const path = pathAt(map, 6, 5);
    const same = (n: number) => [0, exhibit].includes(world.exhibits.exhibitOf(n));
    // Amol's layout: [exhibit][path with box].
    expect(setPathAddition(map, 6, 5, PathAddition.DonationBox)).toBe(true);
    expect(frontageDonationBox(map, viewing, path, same, false)).toBe(viewing);
    expect(setPathAddition(map, 6, 5, PathAddition.None)).toBe(true);
    // A box on the joined path beside the viewing tile, outside the exhibit frontage.
    expect(setPathAddition(map, 5, 5, PathAddition.DonationBox)).toBe(true);
    expect(frontageDonationBox(map, viewing, path, same, false)).toBe(map.index(5, 5));
    expect(frontageDonationBox(map, map.index(8, 5), pathAt(map, 8, 5), same, false)).toBe(-1);
    expect(frontageHasInfoSign(map, viewing, path, same)).toBe(false);
    expect(setPathAddition(map, 4, 5, PathAddition.InfoSign)).toBe(true);
    expect(frontageHasInfoSign(map, viewing, path, same)).toBe(false);
    expect(setPathAddition(map, 7, 5, PathAddition.InfoSign)).toBe(true);
    expect(frontageHasInfoSign(map, viewing, path, same)).toBe(true);
  });

  it('names the exhibits a box would serve for the placement preview', () => {
    const { world, exhibit } = zooPark();
    const { map } = world;
    const exhibits = [
      { id: exhibit, name: 'Lions', viewingTiles: world.exhibits.viewingTiles(exhibit) },
    ];
    const served = (x: number) => {
      const e = pathAt(map, x, 5);
      return exhibitsServedFrom(
        map.width,
        map.height,
        map.index(x, 5),
        (dir) => (map.elFlags[e]! & (1 << dir)) !== 0,
        exhibits,
        true,
      ).map((ex) => ex.name);
    };
    expect(served(7)).toEqual(['Lions']);
    expect(served(5)).toEqual(['Lions']);
    expect(served(3)).toEqual([]);
  });
});

describe('save v63 zoo amenity migration', () => {
  /** A v62 save of a zoo park with standalone amenity scenery, written the way v62 did. */
  function legacyPark(place: (map: TileMap) => void) {
    const { world, exhibit } = zooPark();
    place(world.map);
    const bytes = withoutColumns(serialize(world), 62, allWorldViews(world), []);
    expect(summarizeSave(bytes).version).toBe(62);
    return { world, exhibit, loaded: deserialize(bytes) };
  }

  function sceneryCount(map: TileMap, item: SceneryItem): number {
    let count = 0;
    for (let tile = 0; tile < map.width * map.height; tile++)
      for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e))
        if (map.elType[e] === ElementType.SmallScenery && map.elData[e] === item) count++;
    return count;
  }

  it("moves a box on the far side of the viewing path onto the viewing path (Amol's layout)", () => {
    // [exhibit (6,6)] [viewing path (6,5)] [box (6,4)]: the old rule silently paid nothing.
    const { loaded } = legacyPark((map) => {
      expect(placeScenery(map, 6, 4, SceneryItem.DonationBox, 0)).toBe(true);
      expect(placeScenery(map, 7, 4, SceneryItem.ExhibitInfoSign, 0)).toBe(true);
    });
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(63);
    expect(sceneryCount(loaded.map, SceneryItem.DonationBox)).toBe(0);
    expect(sceneryCount(loaded.map, SceneryItem.ExhibitInfoSign)).toBe(0);
    expect(additionAt(loaded.map, 6, 5)).toBe(PathAddition.DonationBox);
    expect(additionAt(loaded.map, 7, 5)).toBe(PathAddition.InfoSign);
    // The converted park saves and loads again unchanged.
    const again = deserialize(serialize(loaded));
    expect(additionAt(again.map, 6, 5)).toBe(PathAddition.DonationBox);
  });

  it('prefers a viewing path to a plain one and skips paths that already carry an addition', () => {
    const plain = (map: TileMap) => expect(placePath(map, { x: 7, y: 4 })).toBe(true);
    // Box at (6,4): plain path (7,4) comes first in direction order, viewing path (6,5) second.
    const viewing = legacyPark((map) => {
      plain(map);
      expect(placeScenery(map, 6, 4, SceneryItem.DonationBox, 0)).toBe(true);
    }).loaded;
    expect(additionAt(viewing.map, 6, 5)).toBe(PathAddition.DonationBox);
    expect(additionAt(viewing.map, 7, 4)).toBe(PathAddition.None);
    const occupied = legacyPark((map) => {
      plain(map);
      expect(setPathAddition(map, 6, 5, PathAddition.Bench)).toBe(true);
      expect(placeScenery(map, 6, 4, SceneryItem.DonationBox, 0)).toBe(true);
    }).loaded;
    expect(additionAt(occupied.map, 6, 5)).toBe(PathAddition.Bench);
    expect(additionAt(occupied.map, 7, 4)).toBe(PathAddition.DonationBox);
  });

  it('drops and refunds a box with no free neighbouring footpath, leaving other scenery alone and leaves other scenery alone', () => {
    const { world, loaded } = legacyPark((map) => {
      expect(placeScenery(map, 13, 13, SceneryItem.DonationBox, 0)).toBe(true);
      expect(placeScenery(map, 12, 13, SceneryItem.ViewingGalleryShelter, 0)).toBe(true);
    });
    expect(sceneryCount(loaded.map, SceneryItem.DonationBox)).toBe(0);
    expect(sceneryCount(loaded.map, SceneryItem.ViewingGalleryShelter)).toBe(1);
    expect(loaded.economy.cash - world.economy.cash).toBe(DONATION_BOX_PRICE_CENTS);
  });

  it('converts the standalone items that scripts still place through the scenery command', () => {
    const { world, sim: s } = zooPark();
    const cash = world.economy.cash;
    s.enqueue({ type: 'placeScenery', x: 6, y: 4, item: SceneryItem.DonationBox, rotation: 0 });
    s.applyPendingCommands();
    expect(sceneryCount(world.map, SceneryItem.DonationBox)).toBe(0);
    expect(additionAt(world.map, 6, 5)).toBe(PathAddition.DonationBox);
    expect(cash - world.economy.cash).toBe(DONATION_BOX_PRICE_CENTS);
  });
});

function sim(world: ReturnType<typeof flatWorld>) {
  const s = new Simulation(world);
  return {
    enqueue(command: Parameters<Simulation['enqueue']>[0]) {
      s.enqueue(command);
      s.applyPendingCommands();
    },
  };
}
