import { describe, expect, it } from 'vitest';
import { serialize, deserialize } from '../../save/save';
import { flatOwnedSim } from './coaster-fixtures';
import { flatWorld } from '../integration/fixtures';
import { placePath } from '../map/paths';
import { applyMapCommand } from '../map/map-commands';
import type { World } from '../core/world';
import { applyRideCommand } from './ride-commands';
import type { RideCommand } from './ride-commands';
import { createRide, getRideRatings, setRideMode } from './ride-operations';
import { RideMode } from './ride-modes';
import { RideResult } from './ride-results';
import { RideType } from './ride-types';
import { hasMazeHedge, mazeRoute } from './maze';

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
