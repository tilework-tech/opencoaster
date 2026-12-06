import { describe, expect, it } from 'vitest';
import { placePath, removePath } from '../map/paths';
import {
  boardingFront,
  PATH_ENTRANCE_MARK,
  PATH_EXIT_MARK,
  PATH_FRONT_KNOWN,
  Surface,
} from '../map/tile-map';
import { DIR_E, DIR_N, DIR_S, DIR_W } from '../pathfinding';
import { createRideAtCorner, flatWorld } from '../integration/fixtures';
import { createRide } from './ride-operations';
import { applyRideCommand } from './ride-commands';
import type { RideCommand } from './ride-commands';
import { RideType } from './ride-types';
import { RideResult } from './ride-results';
import { RIDE_CATALOG } from './ride-types';
import { rideSystem } from './ride-system';
import { RidePhase, RideState } from './ride-store';
import { LedgerCategory } from '../economy/ledger';
import { GuestState } from '../guests/guest-store';
import { trackSystem } from '../track/track-system';
import { refreshRideQueueConnections } from './ride-commands';
import { refreshQueueIndex } from './queue-lines';
import { charge } from '../economy/api';
import { applyTrackCommand } from '../track/track-commands';
import { PIECES, PieceId } from '../track/catalog';
import { PieceMode, TrackResult } from '../track/track-types';
import { TILE_UNITS } from '../core/constants';

describe('ride commands', () => {
  it('opens a flat ride when its queue is connected after entrance and exit placement', () => {
    const world = flatWorld(16, 17);
    const rideId = createRideAtCorner(world, RideType.MerryGoRound, [4, 4]);
    const apply = (command: RideCommand) => applyRideCommand(world, command);

    expect(apply({ type: 'placeRideEntrance', rideId, x: 4, y: 5 })).toBe(RideResult.Ok);
    expect(apply({ type: 'placeRideExit', rideId, x: 5, y: 4 })).toBe(RideResult.Ok);
    expect(placePath(world.map, { x: 4, y: 6, queue: true })).toBe(true);
    expect(placePath(world.map, { x: 3, y: 6, queue: true })).toBe(true);
    expect(placePath(world.map, { x: 2, y: 6 })).toBe(true);
    expect(apply({ type: 'setRideStatus', rideId, status: 'open' })).toBe(RideResult.Ok);
  });

  it.each([
    [5, 4],
    [4, 5],
    [3, 4],
    [4, 0],
  ])('places Ferris Wheel access on each side at (%i, %i)', (x, y) => {
    const world = flatWorld(16, 17);
    const rideId = createRideAtCorner(world, RideType.FerrisWheel, [4, 4]);
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x, y })).toBe(
      RideResult.Ok,
    );
    const exit = [
      [5, 4],
      [4, 5],
      [3, 4],
      [4, 0],
    ].find(([exitX, exitY]) => exitX !== x || exitY !== y)!;
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: exit[0], y: exit[1] })).toBe(
      RideResult.Ok,
    );
  });

  it('dry-runs a flat ride without serving guests and returns it to closed', () => {
    const world = flatWorld(16, 17);
    const rideId = createRideAtCorner(world, RideType.FerrisWheel, [4, 4]);
    const slot = world.rides.idToSlot[rideId];
    expect(applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'test' })).toBe(
      RideResult.Ok,
    );
    expect(world.rides.cols.state[slot]).toBe(RideState.Testing);

    for (let tick = 0; tick < 2_000 && world.rides.cols.state[slot] === RideState.Testing; tick++)
      rideSystem.update(world);

    expect(world.rides.cols.state[slot]).toBe(RideState.Closed);
    expect(world.rides.cols.tested[slot]).toBe(1);
    expect(world.rides.cols.guestsServed[slot]).toBe(0);
    expect(world.rides.cols.boarded[slot]).toBe(0);
    expect(world.rides.cols.phase[slot]).toBe(RidePhase.Closed);
  });

  it.each([RideType.Toilets, RideType.FoodStall])(
    'opens a shop or toilet directly from the path its front faces (%s)',
    (type) => {
      const world = flatWorld(16, 17);
      const rideId = createRide(world, type, 4, 4, 1);
      expect(placePath(world.map, { x: 4, y: 5 })).toBe(true);
      refreshRideQueueConnections(world);
      expect(world.rides.cols.entrancePlaced[world.rides.idToSlot[rideId]]).toBe(1);

      expect(applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' })).toBe(
        RideResult.Ok,
      );
      expect(world.map.surface[world.map.index(4, 5)]).toBe(Surface.Path);
    },
  );

  it('demolishes an unused ride and refunds its full construction cost once', () => {
    const world = flatWorld(16, 17);
    const definition = RIDE_CATALOG[RideType.MerryGoRound];
    const rideId = createRideAtCorner(world, RideType.MerryGoRound, [4, 4]);
    charge(world, LedgerCategory.RideConstruction, definition.cost);
    const cashAfterConstruction = world.economy.cash;
    const demolition: RideCommand = { type: 'demolishRide', rideId };

    expect(applyRideCommand(world, demolition)).toBe(RideResult.Ok);
    expect(world.economy.cash).toBe(1_000_000);
    expect(world.economy.cash - cashAfterConstruction).toBe(definition.cost);
    expect(world.economy.monthlyTotals[LedgerCategory.RideConstruction]).toBe(0);
    expect(world.rides.isAlive(rideId)).toBe(false);
    trackSystem.update(world);
    expect(applyRideCommand(world, demolition)).toBe(RideResult.NoSuchRide);
    expect(world.economy.cash).toBe(1_000_000);
  });

  it('refunds less after a ride has served guests and clears their destination', () => {
    const world = flatWorld(16, 17);
    const definition = RIDE_CATALOG[RideType.MerryGoRound];
    const rideId = createRideAtCorner(world, RideType.MerryGoRound, [4, 4]);
    const rideSlot = world.rides.idToSlot[rideId];
    world.rides.cols.guestsServed[rideSlot] = 1;
    charge(world, LedgerCategory.RideConstruction, definition.cost);
    const cashAfterConstruction = world.economy.cash;
    const guest = world.guests.spawn();
    world.guests.cols.targetRide[guest] = rideId;
    world.guests.cols.state[guest] = GuestState.Queuing;

    expect(applyRideCommand(world, { type: 'demolishRide', rideId })).toBe(RideResult.Ok);
    expect(world.economy.cash).toBeLessThan(1_000_000);
    expect(world.economy.cash).toBeGreaterThan(cashAfterConstruction);
    expect(world.guests.cols.targetRide[guest]).toBe(-1);
    expect(world.guests.cols.state[guest]).not.toBe(GuestState.Queuing);
  });

  it('moves a rider to the exit when their ride is demolished', () => {
    const world = flatWorld(16, 17);
    const rideId = createRideAtCorner(world, RideType.MerryGoRound, [4, 4]);
    const rideSlot = world.rides.idToSlot[rideId];
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 4, y: 5 })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 5, y: 4 })).toBe(
      RideResult.Ok,
    );
    const guest = world.guests.spawn();
    world.guests.cols.targetRide[guest] = rideId;
    world.guests.cols.state[guest] = GuestState.Riding;
    world.guests.cols.x[guest] = world.rides.cols.rideX[rideSlot] * TILE_UNITS + TILE_UNITS / 2;
    world.guests.cols.y[guest] = world.rides.cols.rideY[rideSlot] * TILE_UNITS + TILE_UNITS / 2;

    expect(applyRideCommand(world, { type: 'demolishRide', rideId })).toBe(RideResult.Ok);

    expect(world.guests.cols.targetRide[guest]).toBe(-1);
    expect(world.guests.cols.state[guest]).toBe(GuestState.Wandering);
    expect(world.guests.cols.x[guest]).toBe(5 * TILE_UNITS + TILE_UNITS / 2);
    expect(world.guests.cols.y[guest]).toBe(4 * TILE_UNITS + TILE_UNITS / 2);
  });

  it('uses the entrance when the ride exit is no longer walkable', () => {
    const world = flatWorld(16, 17);
    const rideId = createRideAtCorner(world, RideType.MerryGoRound, [4, 4]);
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 4, y: 5 })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 5, y: 4 })).toBe(
      RideResult.Ok,
    );
    expect(removePath(world.map, { x: 5, y: 4 })).toBe(true);
    const guest = world.guests.spawn();
    world.guests.cols.targetRide[guest] = rideId;
    world.guests.cols.state[guest] = GuestState.Riding;

    expect(applyRideCommand(world, { type: 'demolishRide', rideId })).toBe(RideResult.Ok);

    expect(world.guests.cols.x[guest]).toBe(4 * TILE_UNITS + TILE_UNITS / 2);
    expect(world.guests.cols.y[guest]).toBe(5 * TILE_UNITS + TILE_UNITS / 2);
  });

  it('clears removed direct access but leaves a shop or facility open, as built', () => {
    const world = flatWorld(16, 17);
    const rideId = createRide(world, RideType.Toilets, 4, 4, 1);
    const slot = world.rides.idToSlot[rideId];
    expect(placePath(world.map, { x: 4, y: 5 })).toBe(true);
    refreshRideQueueConnections(world);
    expect(world.rides.cols.entrancePlaced[slot]).toBe(1);
    expect(applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' })).toBe(
      RideResult.Ok,
    );

    expect(removePath(world.map, { x: 4, y: 5 })).toBe(true);
    refreshRideQueueConnections(world);

    expect(world.rides.cols.entrancePlaced[slot]).toBe(0);
    expect(world.rides.cols.state[slot]).toBe(RideState.Open);
  });

  it('demolishes a coaster, refunds its track and ride cost, and removes its track', () => {
    const world = flatWorld(16, 17);
    const definition = RIDE_CATALOG[RideType.SteelLoopingCoaster];
    const rideId = createRide(world, RideType.SteelLoopingCoaster, 4, 4);
    charge(world, LedgerCategory.RideConstruction, definition.cost);
    expect(
      applyTrackCommand(world, {
        type: 'placeTrack',
        rideId,
        pieceType: PieceId.Station,
        x: 4,
        y: 4,
        z: 10,
        dir: 0,
        mode: PieceMode.Normal,
      }),
    ).toBe(TrackResult.Ok);
    const cashAfterConstruction = world.economy.cash;

    expect(applyRideCommand(world, { type: 'demolishRide', rideId })).toBe(RideResult.Ok);
    expect(world.economy.cash).toBe(
      cashAfterConstruction + definition.cost + PIECES[PieceId.Station].cost,
    );
    trackSystem.update(world);
    expect(world.track.pieces.count).toBe(0);
  });

  it('moves an already-placed flat ride entrance and exit, clearing stale marks and fronts on the old tiles', () => {
    const world = flatWorld(16, 17);
    // Merry-Go-Round at anchor (6, 6) covers (5..7, 5..7); adjacent tiles on south y=8, east x=8, north y=4, west x=4.
    const rideId = createRide(world, RideType.MerryGoRound, 6, 6);
    const slot = world.rides.idToSlot[rideId]!;

    // Surrounding footpaths on east side to verify exit edge reconnection after move.
    expect(placePath(world.map, { x: 8, y: 5 })).toBe(true);
    expect(placePath(world.map, { x: 8, y: 7 })).toBe(true);
    expect(placePath(world.map, { x: 9, y: 6 })).toBe(true);
    // Queue + path on north side so moved entrance connects immediately.
    expect(placePath(world.map, { x: 6, y: 3, queue: true })).toBe(true);
    expect(placePath(world.map, { x: 6, y: 2 })).toBe(true);

    // Initial placement: entrance at (6, 8) (south), exit at (8, 6) (east).
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 6, y: 8 })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 8, y: 6 })).toBe(
      RideResult.Ok,
    );

    const oldEntTile = world.map.index(6, 8);
    const oldExitTile = world.map.index(8, 6);
    const oldEntEl = world.map.pathElement(oldEntTile, -1);
    const oldExitEl = world.map.pathElement(oldExitTile, -1);
    expect(world.map.elData[oldEntEl]! & PATH_ENTRANCE_MARK).not.toBe(0);
    expect(boardingFront(world.map, oldEntEl)).toBe(DIR_S);
    expect(world.map.elData[oldExitEl]! & PATH_EXIT_MARK).not.toBe(0);
    expect(boardingFront(world.map, oldExitEl)).toBe(DIR_E);
    // While exit is at (8, 6), side neighbors (8, 5) and (8, 7) must not link to it.
    expect(world.map.pathEdges(oldExitTile)).toBe(1 << DIR_E);

    // Move entrance to north side (6, 4).
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 6, y: 4 })).toBe(
      RideResult.Ok,
    );
    expect(world.rides.cols.entranceX[slot]).toBe(6);
    expect(world.rides.cols.entranceY[slot]).toBe(4);
    // Old entrance tile must have mark & front cleared.
    expect(world.map.elData[oldEntEl]! & PATH_ENTRANCE_MARK).toBe(0);
    expect(world.map.elData[oldEntEl]! & PATH_FRONT_KNOWN).toBe(0);
    // New entrance faces north (away from ride) and connects to the north queue.
    const newEntEl = world.map.pathElement(world.map.index(6, 4), -1);
    expect(world.map.elData[newEntEl]! & PATH_ENTRANCE_MARK).not.toBe(0);
    expect(boardingFront(world.map, newEntEl)).toBe(DIR_N);
    expect(world.rides.cols.queueConnected[slot]).toBe(1);
    // Existing exit front must still face east.
    expect(boardingFront(world.map, oldExitEl)).toBe(DIR_E);

    // Move exit to west side (4, 6).
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 4, y: 6 })).toBe(
      RideResult.Ok,
    );
    expect(world.rides.cols.exitX[slot]).toBe(4);
    expect(world.rides.cols.exitY[slot]).toBe(6);
    // Old exit tile (8, 6) must have mark & front cleared and reconnect as a normal path to (8, 5), (8, 7), (9, 6).
    expect(world.map.elData[oldExitEl]! & PATH_EXIT_MARK).toBe(0);
    expect(world.map.elData[oldExitEl]! & PATH_FRONT_KNOWN).toBe(0);
    expect(world.map.pathEdges(oldExitTile)).toBe((1 << DIR_N) | (1 << DIR_S) | (1 << DIR_E));
    // New exit tile (4, 6) has exit mark and faces west (away from ride).
    const newExitEl = world.map.pathElement(world.map.index(4, 6), -1);
    expect(world.map.elData[newExitEl]! & PATH_EXIT_MARK).not.toBe(0);
    expect(boardingFront(world.map, newExitEl)).toBe(DIR_W);

    // Because old entrance tile (6, 8) was cleanly released, we can even place the exit there later.
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 6, y: 8 })).toBe(
      RideResult.Ok,
    );
    expect(world.map.elData[newExitEl]! & PATH_EXIT_MARK).toBe(0);
    expect(world.map.elData[newExitEl]! & PATH_FRONT_KNOWN).toBe(0);
  });

  it('clears old exit marks when relocating an exit before any entrance is placed', () => {
    const world = flatWorld(16, 17);
    const rideId = createRide(world, RideType.MerryGoRound, 6, 6);
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 8, y: 6 })).toBe(
      RideResult.Ok,
    );
    refreshQueueIndex(world);
    const oldEl = world.map.pathElement(world.map.index(8, 6), -1);
    expect(world.map.elData[oldEl]! & PATH_EXIT_MARK).not.toBe(0);

    expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 4, y: 6 })).toBe(
      RideResult.Ok,
    );
    expect(world.map.elData[oldEl]! & PATH_EXIT_MARK).toBe(0);
    expect(world.map.elData[oldEl]! & PATH_FRONT_KNOWN).toBe(0);
    const newEl = world.map.pathElement(world.map.index(4, 6), -1);
    expect(world.map.elData[newEl]! & PATH_EXIT_MARK).not.toBe(0);
    expect(boardingFront(world.map, newEl)).toBe(DIR_W);
  });

  it('moves entrance and exit on tracked rides (coaster, water ride, transport ride) and mazes, and refuses while open', () => {
    for (const rideType of [RideType.WoodenCoaster, RideType.LogFlume, RideType.MiniatureRailway]) {
      const world = flatWorld(20, 20);
      const rideId = createRide(world, rideType, 8, 8);
      expect(
        applyTrackCommand(world, {
          type: 'placeTrack',
          rideId,
          pieceType: PieceId.Station,
          x: 8,
          y: 8,
          z: 10,
          dir: 0,
          mode: PieceMode.Normal,
        }),
      ).toBe(TrackResult.Ok);
      expect(
        applyTrackCommand(world, {
          type: 'placeTrack',
          rideId,
          pieceType: PieceId.Station,
          x: 9,
          y: 8,
          z: 10,
          dir: 0,
          mode: PieceMode.Normal,
        }),
      ).toBe(TrackResult.Ok);
      // Station at (8, 8) dir 0 covers (8, 8) and (9, 8). Adjacent south: (8, 9), (9, 9); north: (8, 7), (9, 7).
      expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 8, y: 9 })).toBe(
        RideResult.Ok,
      );
      expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 9, y: 9 })).toBe(
        RideResult.Ok,
      );
      expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: 8, y: 7 })).toBe(
        RideResult.Ok,
      );
      expect(applyRideCommand(world, { type: 'placeRideExit', rideId, x: 9, y: 7 })).toBe(
        RideResult.Ok,
      );
      const oldEntEl = world.map.pathElement(world.map.index(8, 9), -1);
      const oldExitEl = world.map.pathElement(world.map.index(9, 9), -1);
      const newEntEl = world.map.pathElement(world.map.index(8, 7), -1);
      const newExitEl = world.map.pathElement(world.map.index(9, 7), -1);
      expect(world.map.elData[oldEntEl]! & PATH_ENTRANCE_MARK).toBe(0);
      expect(world.map.elData[oldExitEl]! & PATH_EXIT_MARK).toBe(0);
      expect(world.map.elData[newEntEl]! & PATH_ENTRANCE_MARK).not.toBe(0);
      expect(boardingFront(world.map, newEntEl)).toBe(DIR_N);
      expect(world.map.elData[newExitEl]! & PATH_EXIT_MARK).not.toBe(0);
      expect(boardingFront(world.map, newExitEl)).toBe(DIR_N);
    }

    // Maze relocation + open refusal
    const world = flatWorld(20, 20);
    const mazeId = createRide(world, RideType.Maze, 8, 8);
    expect(
      applyRideCommand(world, { type: 'placeRideEntrance', rideId: mazeId, x: 8, y: 11 }),
    ).toBe(RideResult.Ok);
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId: mazeId, x: 11, y: 8 })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId: mazeId, x: 8, y: 5 })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideExit', rideId: mazeId, x: 5, y: 8 })).toBe(
      RideResult.Ok,
    );
    expect(placePath(world.map, { x: 8, y: 4 })).toBe(true);
    expect(applyRideCommand(world, { type: 'setRideStatus', rideId: mazeId, status: 'open' })).toBe(
      RideResult.Ok,
    );
    expect(applyRideCommand(world, { type: 'placeRideEntrance', rideId: mazeId, x: 9, y: 5 })).toBe(
      RideResult.Busy,
    );
  });
});
