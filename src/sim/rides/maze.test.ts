import { describe, expect, it } from 'vitest';
import { serialize, deserialize } from '../../save/save';
import { hashWorld } from '../core/hash';
import { flatOwnedSim } from './coaster-fixtures';
import { flatWorld } from '../integration/fixtures';
import { placePath } from '../map/paths';
import { applyMapCommand } from '../map/map-commands';
import { ElementType } from '../map/tile-map';
import { SceneryItem } from '../map/scenery';
import type { World } from '../core/world';
import { applyRideCommand } from './ride-commands';
import type { RideCommand } from './ride-commands';
import { createRide, getRideRatings, setRideMode } from './ride-operations';
import { RideMode } from './ride-modes';
import { RideResult } from './ride-results';
import { RideType } from './ride-types';
import { hasMazeHedge, mazeOccupiedTiles, mazeRoute } from './maze';
import { MAZE_TILE_COST_CENTS, MazeWallStyle } from './maze-store';
import { readCommand } from '../../multiplayer/commands';

/** A 5 x 5 maze covering tiles 8..12 on both axes, entrance below it and exit above it. */
function mazeWithAccess(): { world: World; rideId: number; apply: (c: RideCommand) => RideResult } {
  const world = flatWorld(24);
  world.economy.cash = 10_000_000;
  const rideId = createRide(world, RideType.Maze, 10, 10);
  const apply = (command: RideCommand) => applyRideCommand(world, command);
  expect(apply({ type: 'placeRideEntrance', rideId, x: 10, y: 13 })).toBe(RideResult.Ok);
  expect(apply({ type: 'placeRideExit', rideId, x: 10, y: 7 })).toBe(RideResult.Ok);
  expect(placePath(world.map, { x: 10, y: 14, queue: true })).toBe(true);
  expect(placePath(world.map, { x: 10, y: 15 })).toBe(true);
  return { world, rideId, apply };
}

function runTicks(world: World, rideId: number): number {
  return world.rides.cols.runTicks[world.rides.idToSlot[rideId]];
}

/** Hedge edges of the whole maze, counting each shared edge once. */
function hedgeCount(world: World): number {
  let count = 0;
  for (let x = 7; x <= 13; x++)
    for (let y = 7; y <= 13; y++) {
      if (hasMazeHedge(world.map, x, y, 0)) count++;
      if (hasMazeHedge(world.map, x, y, 1)) count++;
    }
  return count;
}

describe('hedge maze', () => {
  it('starts as a 5 x 5 field fenced by hedges on every outer edge', () => {
    const world = flatWorld(24);
    createRide(world, RideType.Maze, 10, 10);
    for (let i = 8; i <= 12; i++) {
      expect(hasMazeHedge(world.map, 8, i, 2), `west ${i}`).toBe(true);
      expect(hasMazeHedge(world.map, 12, i, 0), `east ${i}`).toBe(true);
      expect(hasMazeHedge(world.map, i, 8, 3), `north ${i}`).toBe(true);
      expect(hasMazeHedge(world.map, i, 12, 1), `south ${i}`).toBe(true);
    }
    expect(hasMazeHedge(world.map, 10, 10, 0)).toBe(false);
    expect(hedgeCount(world)).toBe(20);
  });

  it.each([3, 8])(
    'builds and restores a maze of size %i with a valid perimeter and route',
    (mazeSize) => {
      const sim = flatOwnedSim();
      sim.world.research.unlocked.add(RideType.Maze);
      const x = 20;
      const y = 20;
      const min = x - Math.floor((mazeSize - 1) / 2);
      const max = min + mazeSize - 1;
      const create = { type: 'createRide', rideType: RideType.Maze, x, y, mazeSize } as const;
      sim.enqueue(create);
      sim.step();

      expect(sim.world.feedback.code).toBe(RideResult.Ok);
      const world = deserialize(serialize(sim.world));
      const rideId = world.rides.slotToId[0];
      const apply = (command: RideCommand) => applyRideCommand(world, command);
      for (let edge = min; edge <= max; edge++) {
        expect(hasMazeHedge(world.map, edge, min, 3)).toBe(true);
        expect(hasMazeHedge(world.map, max, edge, 0)).toBe(true);
      }
      expect(apply({ type: 'placeRideEntrance', rideId, x, y: max + 1 })).toBe(RideResult.Ok);
      expect(apply({ type: 'placeRideExit', rideId, x, y: min - 1 })).toBe(RideResult.Ok);
      expect(placePath(world.map, { x, y: max + 2, queue: true })).toBe(true);
      expect(placePath(world.map, { x, y: max + 3 })).toBe(true);

      const before = getRideRatings(world, rideId).excitement;
      for (let tx = min; tx <= max; tx++)
        expect(apply({ type: 'setMazeWall', rideId, x: tx, y, edge: 3, on: true })).toBe(
          RideResult.Ok,
        );
      expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.MazeNoRoute);
      expect(apply({ type: 'setMazeWall', rideId, x: min, y, edge: 3, on: false })).toBe(
        RideResult.Ok,
      );
      expect(getRideRatings(world, rideId).excitement).toBeGreaterThan(before);
      expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.Ok);
    },
  );

  it('refuses to build an enlarged maze over an occupied outer tile', () => {
    const sim = flatOwnedSim();
    sim.world.research.unlocked.add(RideType.Maze);
    expect(placePath(sim.world.map, { x: 24, y: 20 })).toBe(true);
    const create = {
      type: 'createRide',
      rideType: RideType.Maze,
      x: 20,
      y: 20,
      mazeSize: 8,
    } as const;
    sim.enqueue(create);
    sim.step();
    expect(sim.world.feedback.code).toBe(RideResult.Blocked);
    expect(sim.world.rides.count).toBe(0);
  });

  it('opens the outer hedge where the entrance and the exit meet the maze', () => {
    const { world } = mazeWithAccess();
    expect(hasMazeHedge(world.map, 10, 12, 1)).toBe(false);
    expect(hasMazeHedge(world.map, 10, 8, 3)).toBe(false);
    expect(hedgeCount(world)).toBe(18);
  });

  it('closes the old gap when the entrance moves', () => {
    const { world, rideId, apply } = mazeWithAccess();
    expect(apply({ type: 'placeRideEntrance', rideId, x: 7, y: 10 })).toBe(RideResult.Ok);
    expect(hasMazeHedge(world.map, 10, 12, 1)).toBe(true);
    expect(hasMazeHedge(world.map, 8, 10, 2)).toBe(false);
  });

  it('lengthens the walk and raises excitement as hedges force a longer route', () => {
    const { world, rideId, apply } = mazeWithAccess();
    const before = runTicks(world, rideId);
    const excitementBefore = getRideRatings(world, rideId).excitement;
    // A wall across row 10 from the west edge, leaving only the east column open.
    for (let x = 8; x <= 11; x++)
      expect(apply({ type: 'setMazeWall', rideId, x, y: 10, edge: 3, on: true })).toBe(
        RideResult.Ok,
      );
    expect(runTicks(world, rideId)).toBeGreaterThan(before);
    expect(getRideRatings(world, rideId).excitement).toBeGreaterThan(excitementBefore);
  });

  it('removes an interior hedge from either side of the edge', () => {
    const { world, rideId, apply } = mazeWithAccess();
    apply({ type: 'setMazeWall', rideId, x: 9, y: 9, edge: 0, on: true });
    expect(hasMazeHedge(world.map, 10, 9, 2)).toBe(true);
    expect(apply({ type: 'setMazeWall', rideId, x: 10, y: 9, edge: 2, on: false })).toBe(
      RideResult.Ok,
    );
    expect(hasMazeHedge(world.map, 9, 9, 0)).toBe(false);
  });

  it('only lets the maze tool change interior edges of a closed maze', () => {
    const { rideId, apply } = mazeWithAccess();
    expect(apply({ type: 'setMazeWall', rideId, x: 12, y: 10, edge: 0, on: false })).toBe(
      RideResult.MazeOuterEdge,
    );
    expect(apply({ type: 'setMazeWall', rideId, x: 3, y: 3, edge: 0, on: true })).toBe(
      RideResult.MazeOuterEdge,
    );
    expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.Ok);
    expect(apply({ type: 'setMazeWall', rideId, x: 9, y: 9, edge: 0, on: true })).toBe(
      RideResult.MazeOpen,
    );
  });

  it('keeps its layout ratings when its mode is set again', () => {
    const { world, rideId, apply } = mazeWithAccess();
    for (let x = 8; x <= 11; x++)
      apply({ type: 'setMazeWall', rideId, x, y: 10, edge: 3, on: true });
    const ratings = getRideRatings(world, rideId);
    const ticks = runTicks(world, rideId);
    expect(setRideMode(world, rideId, RideMode.Maze)).toBe(true);
    expect(getRideRatings(world, rideId)).toEqual(ratings);
    expect(runTicks(world, rideId)).toBe(ticks);
  });

  it('leaves a neighbouring maze fully hedged when it is demolished', () => {
    const world = flatWorld(24);
    const west = createRide(world, RideType.Maze, 6, 10);
    createRide(world, RideType.Maze, 11, 10);
    applyRideCommand(world, { type: 'demolishRide', rideId: west });
    for (let y = 8; y <= 12; y++) expect(hasMazeHedge(world.map, 9, y, 2), `row ${y}`).toBe(true);
  });

  it('refuses to open while hedges cut the entrance off from the exit', () => {
    const { rideId, apply } = mazeWithAccess();
    for (let x = 8; x <= 12; x++)
      apply({ type: 'setMazeWall', rideId, x, y: 10, edge: 3, on: true });
    expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.MazeNoRoute);
  });

  it('does not let scenery removal take hedges out of a maze', () => {
    const { world } = mazeWithAccess();
    applyMapCommand(world, { type: 'removeScenery', x: 8, y: 10, edge: 2 });
    expect(hasMazeHedge(world.map, 8, 10, 2)).toBe(true);
  });

  it('clears its hedges when demolished', () => {
    const { world, rideId, apply } = mazeWithAccess();
    apply({ type: 'setMazeWall', rideId, x: 9, y: 9, edge: 0, on: true });
    expect(apply({ type: 'demolishRide', rideId })).toBe(RideResult.Ok);
    expect(hedgeCount(world)).toBe(0);
  });
});

describe('maze route', () => {
  const open = () => false;

  it('walks the straight line across an empty grid', () => {
    expect(mazeRoute(3, 3, open, 0, 2)?.cells).toEqual([0, 1, 2]);
  });

  it('detours round a wall and returns null when the goal is sealed off', () => {
    // Block the edge between cells 0 and 1 (direction 0 from cell 0, direction 2 from cell 1).
    const wall = (cell: number, dir: number) =>
      (cell === 0 && dir === 0) || (cell === 1 && dir === 2);
    expect(mazeRoute(2, 2, wall, 0, 1)?.cells).toEqual([0, 2, 3, 1]);
    const sealed = (cell: number, dir: number) =>
      (cell === 0 && (dir === 0 || dir === 1)) ||
      (cell === 1 && dir === 2) ||
      (cell === 2 && dir === 3);
    expect(mazeRoute(2, 2, sealed, 0, 3)).toBeNull();
  });

  it('counts the dead ends a walker could wander into', () => {
    // A 3 x 1 corridor walked from the middle to the east end has a dead end in the west.
    expect(mazeRoute(3, 1, open, 1, 2)?.deadEnds).toBe(1);
  });
});

describe('interactive per-tile editable hedge maze', () => {
  it('builds an L-shaped maze tile by tile from a 1x1 start and auto-carves drag passages', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 1);
    const apply = (c: RideCommand) => applyRideCommand(world, c);
    const slot = world.rides.idToSlot[rideId]!;

    expect(mazeOccupiedTiles(world, slot)).toEqual([[10, 10]]);
    // Non-adjacent tile refused
    expect(apply({ type: 'mazeBuildTile', rideId, x: 12, y: 10 })).toBe(
      RideResult.NotAdjacentToStation,
    );

    // Drag-carve an L-shape: (10,10) -> (11,10) -> (12,10) -> (12,11) -> (12,12)
    const cashBefore = world.economy.cash;
    const path: Array<[number, number, number, number]> = [
      [11, 10, 10, 10],
      [12, 10, 11, 10],
      [12, 11, 12, 10],
      [12, 12, 12, 11],
    ];
    for (const [x, y, fx, fy] of path) {
      expect(apply({ type: 'mazeBuildTile', rideId, x, y, carveFromX: fx, carveFromY: fy })).toBe(
        RideResult.Ok,
      );
    }
    expect(world.economy.cash).toBe(cashBefore - 4 * MAZE_TILE_COST_CENTS);
    expect(mazeOccupiedTiles(world, slot)).toHaveLength(5);

    // Concave empty corner (10,11) is NOT occupied, so entrance can sit right inside the L nook!
    expect(apply({ type: 'placeRideEntrance', rideId, x: 10, y: 11 })).toBe(RideResult.Ok);
    expect(apply({ type: 'placeRideExit', rideId, x: 13, y: 12 })).toBe(RideResult.Ok);
    // Queue extends south from entrance (10,11) -> (10,12) -> footpath (10,13)
    expect(placePath(world.map, { x: 10, y: 12, queue: true })).toBe(true);
    expect(placePath(world.map, { x: 10, y: 13 })).toBe(true);
    expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.Ok);

    // Interior edges along the carved L-corridor are open; outer edges are walled.
    expect(hasMazeHedge(world.map, 10, 10, 0)).toBe(false);
    expect(hasMazeHedge(world.map, 11, 10, 0)).toBe(false);
    expect(hasMazeHedge(world.map, 12, 10, 1)).toBe(false);
    expect(hasMazeHedge(world.map, 12, 11, 1)).toBe(false);
    expect(hasMazeHedge(world.map, 11, 10, 1)).toBe(true); // outer wall facing empty (11,11)
  });

  it('fills walls and drag-carves back through existing maze tiles', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 3);
    const apply = (c: RideCommand) => applyRideCommand(world, c);

    // Fill a wall between (10,10) and (11,10)
    expect(apply({ type: 'setMazeWall', rideId, x: 10, y: 10, edge: 0, on: true })).toBe(
      RideResult.Ok,
    );
    expect(hasMazeHedge(world.map, 10, 10, 0)).toBe(true);

    // Drag-carve from (10,10) into existing tile (11,10) opens that wall cleanly without charging
    const cash = world.economy.cash;
    expect(
      apply({ type: 'mazeBuildTile', rideId, x: 11, y: 10, carveFromX: 10, carveFromY: 10 }),
    ).toBe(RideResult.Ok);
    expect(world.economy.cash).toBe(cash);
    expect(hasMazeHedge(world.map, 10, 10, 0)).toBe(false);
  });

  it('bulldozes tiles, refunds cost, moves anchor, and detaches orphaned entrance/exit', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 1);
    const apply = (c: RideCommand) => applyRideCommand(world, c);
    const slot = world.rides.idToSlot[rideId]!;

    expect(apply({ type: 'mazeBuildTile', rideId, x: 11, y: 10 })).toBe(RideResult.Ok);
    expect(apply({ type: 'placeRideEntrance', rideId, x: 9, y: 10 })).toBe(RideResult.Ok);
    expect(apply({ type: 'placeRideExit', rideId, x: 12, y: 10 })).toBe(RideResult.Ok);
    expect(world.rides.cols.entrancePlaced[slot]).toBe(1);

    // Bulldoze the anchor tile (10,10): refunds cost, relocates anchor to (11,10), detaches entrance at (9,10)
    const cashBefore = world.economy.cash;
    expect(apply({ type: 'mazeRemoveTile', rideId, x: 10, y: 10 })).toBe(RideResult.Ok);
    expect(world.economy.cash).toBe(cashBefore + MAZE_TILE_COST_CENTS);
    expect(world.rides.cols.rideX[slot]).toBe(11);
    expect(world.rides.cols.rideY[slot]).toBe(10);
    expect(world.rides.cols.entrancePlaced[slot]).toBe(0);
    expect(world.rides.cols.exitPlaced[slot]).toBe(1);

    // Refuses to bulldoze the last remaining tile
    expect(apply({ type: 'mazeRemoveTile', rideId, x: 11, y: 10 })).toBe(RideResult.Blocked);
  });

  it('switches across all four classic wall styles and updates map scenery items cleanly', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 3);
    const apply = (c: RideCommand) => applyRideCommand(world, c);

    const wallItemOn = (x: number, y: number, edge: number): number => {
      const tile = world.map.index(x, y);
      for (let e = world.map.firstElement(tile); e >= 0; e = world.map.nextElement(e)) {
        if (world.map.elType[e] === ElementType.SmallScenery && world.map.elFlags[e] === edge)
          return world.map.elData[e]!;
      }
      return -1;
    };

    expect(wallItemOn(9, 9, 3)).toBe(SceneryItem.MazeHedge);
    for (const [style, expected] of [
      [MazeWallStyle.Brick, SceneryItem.MazeBrick],
      [MazeWallStyle.Ice, SceneryItem.MazeIce],
      [MazeWallStyle.Wood, SceneryItem.MazeWood],
      [MazeWallStyle.Hedges, SceneryItem.MazeHedge],
    ] as const) {
      expect(apply({ type: 'setMazeStyle', rideId, style })).toBe(RideResult.Ok);
      expect(wallItemOn(9, 9, 3)).toBe(expected);
      expect(world.mazes.get(rideId)?.style).toBe(style);
    }
    expect(apply({ type: 'setMazeStyle', rideId, style: 99 })).toBe(RideResult.Blocked);
  });

  it('auto-carves a solvable winding labyrinth on an irregular shape without perturbing world.rng', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 3);
    const apply = (c: RideCommand) => applyRideCommand(world, c);
    // Extend into an L-wing
    for (const [x, y] of [
      [12, 9],
      [12, 10],
      [12, 11],
      [13, 10],
      [13, 11],
    ] as const) {
      expect(apply({ type: 'mazeBuildTile', rideId, x, y })).toBe(RideResult.Ok);
    }
    expect(apply({ type: 'placeRideEntrance', rideId, x: 9, y: 8 })).toBe(RideResult.Ok);
    expect(apply({ type: 'placeRideExit', rideId, x: 14, y: 11 })).toBe(RideResult.Ok);
    expect(placePath(world.map, { x: 9, y: 7, queue: true })).toBe(true);
    expect(placePath(world.map, { x: 9, y: 6 })).toBe(true);

    const rngBefore = Array.from(world.rng.state);
    expect(apply({ type: 'autoCarveMaze', rideId, seed: 42 })).toBe(RideResult.Ok);
    expect(Array.from(world.rng.state)).toEqual(rngBefore);
    // Solvable: opening succeeds!
    expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.Ok);
  });

  it('persists custom irregular mazes and wall styles across v56 save/load and migrates legacy v55 saves', () => {
    const world = flatWorld(24);
    world.economy.cash = 10_000_000;
    const rideId = createRide(world, RideType.Maze, 10, 10, 0, undefined, 3);
    applyRideCommand(world, { type: 'mazeBuildTile', rideId, x: 12, y: 10 });
    applyRideCommand(world, { type: 'setMazeStyle', rideId, style: MazeWallStyle.Ice });
    applyRideCommand(world, { type: 'autoCarveMaze', rideId, seed: 7 });

    const beforeHash = hashWorld(world);
    const restored = deserialize(serialize(world));
    expect(hashWorld(restored)).toBe(beforeHash);
    expect(restored.mazes.get(rideId)?.style).toBe(MazeWallStyle.Ice);
    expect(restored.mazes.get(rideId)?.tiles.size).toBe(10);

    // Simulate a legacy pre-v56 rectangular save (version 55, no `mazes` header field)
    const legacyWorld = flatWorld(24);
    legacyWorld.economy.cash = 10_000_000;
    const legacyId = createRide(legacyWorld, RideType.Maze, 10, 10, 0, undefined, 4);
    applyRideCommand(legacyWorld, {
      type: 'setMazeWall',
      rideId: legacyId,
      x: 10,
      y: 10,
      edge: 0,
      on: true,
    });
    const raw = serialize(legacyWorld);
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const headerLen = dv.getUint32(4, true);
    const header = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + headerLen))) as Record<
      string,
      unknown
    >;
    header.version = 55;
    delete header.mazes;
    const newHeaderBytes = new TextEncoder().encode(JSON.stringify(header));
    const body = raw.subarray(8 + headerLen);
    const patched = new Uint8Array(8 + newHeaderBytes.length + body.length);
    const pdv = new DataView(patched.buffer);
    pdv.setUint32(0, dv.getUint32(0, true), true);
    pdv.setUint32(4, newHeaderBytes.length, true);
    patched.set(newHeaderBytes, 8);
    patched.set(body, 8 + newHeaderBytes.length);

    const migrated = deserialize(patched);
    const migratedLayout = migrated.mazes.get(legacyId);
    expect(migratedLayout).toBeDefined();
    expect(migratedLayout?.tiles.size).toBe(16);
    expect(hasMazeHedge(migrated.map, 10, 10, 0)).toBe(true);
    // And the migrated legacy maze is now fully editable!
    expect(
      applyRideCommand(migrated, { type: 'mazeBuildTile', rideId: legacyId, x: 13, y: 10 }),
    ).toBe(RideResult.Ok);
    expect(migrated.mazes.get(legacyId)?.tiles.size).toBe(17);
  });

  it('validates all new maze commands through the multiplayer command parser', () => {
    expect(
      readCommand({
        type: 'mazeBuildTile',
        rideId: 0,
        x: 10,
        y: 10,
        carveFromX: 9,
        carveFromY: 10,
      }),
    ).not.toBeNull();
    expect(readCommand({ type: 'mazeRemoveTile', rideId: 0, x: 10, y: 10 })).not.toBeNull();
    expect(
      readCommand({ type: 'setMazeStyle', rideId: 0, style: MazeWallStyle.Brick }),
    ).not.toBeNull();
    expect(readCommand({ type: 'setMazeStyle', rideId: 0, style: 9 })).toBeNull();
    expect(readCommand({ type: 'autoCarveMaze', rideId: 0, seed: 123 })).not.toBeNull();
  });
});
