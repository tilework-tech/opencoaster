import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from '../sim/core/commands';
import { Simulation } from '../sim/core/simulation';
import { PathAddition } from '../sim/map/paths';
import { SceneryItem, SceneryResult } from '../sim/map/scenery';
import { LandMaterial, PathStyle, TerrainEdgeStyle } from '../sim/map/styles';
import { OWNED, PathFlag, Surface } from '../sim/map/tile-map';
import { RideType } from '../sim/rides/ride-types';
import { FLOWER_BED } from '../sim/staff/grounds';
import { PieceMode } from '../sim/track/track-types';
import { BarrierId } from '../sim/zoo/barriers';
import { extractMapData } from '../worker/map-data';
import type { MapMessage } from '../worker/protocol';
import { SimClient } from '../worker/sim-client';
import {
  createSnapshot,
  decodeCursor,
  RIDE_INFO_STRIDE,
  RideFlag,
  RideInfo,
  SNAPSHOT_STRIDE,
  TRACK_LINK_STRIDE,
  writeSnapshot,
} from '../worker/snapshot';
import { SnapshotInterpolator } from './interpolator';
import { previewSceneryLocal, projectOptimistic, tileMapFromMessage } from './optimistic';
import { captureView, diffView, Replica } from './view';

function makePark(width = 24, height = 24) {
  const sim = new Simulation({ seed: 7, width, height });
  sim.world.map.fillFlat(4);
  sim.world.map.ownership.fill(OWNED);
  sim.world.map.waterLevel.fill(0);
  sim.world.economy.cash = 500_000;
  sim.world.research.unlocked.add(RideType.WoodenCoaster);
  sim.world.research.unlocked.add(RideType.MerryGoRound);
  sim.world.research.unlocked.add(RideType.BurgerStall);
  sim.world.scenario.zoo = { ...sim.world.scenario.zoo, enabled: true };
  const snap = createSnapshot({
    guests: 8,
    staff: 4,
    vehicles: 8,
    litter: 8,
    mapTiles: width * height,
  });
  let rev = 0;
  const capture = () => {
    writeSnapshot(sim.world, snap);
    snap.revision = ++rev;
    const mapMsg: MapMessage = {
      type: 'map',
      ...extractMapData(sim.world.map),
      entranceX: sim.world.park.entranceX,
      entranceY: sim.world.park.entranceY,
    };
    return captureView(mapMsg, snap, { name: 'Test Park', paused: false });
  };
  return { sim, capture };
}

function findPathRow(map: MapMessage, x: number, y: number): number {
  for (let i = 0; i < map.pathCount; i++) {
    const o = i * 6;
    if (map.pathElements[o] === x && map.pathElements[o + 1] === y) return i;
  }
  return -1;
}

describe('optimistic guest placement overlay', () => {
  it('allows a remote player to preview a canopy over a zoo fence', () => {
    const { sim, capture } = makePark();
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 5, y: 5, edge: 2, barrierId: BarrierId.ChainLink },
    });
    sim.applyPendingCommands();
    expect(sim.world.map.wallAcrossEdge(sim.world.map.index(5, 5), 2, 4)).toBe(true);
    const { map, snapshot } = capture();
    expect(
      previewSceneryLocal(map, snapshot, {
        x: 4,
        y: 5,
        rotation: 0,
        item: SceneryItem.ShadeCanopy,
      }),
    ).toBe(SceneryResult.Ok);
  });

  it('round-trips a populated MapMessage through tileMapFromMessage without loss', () => {
    const { sim, capture } = makePark(20, 20);
    sim.enqueue({ type: 'placePath', x: 6, y: 6 });
    sim.enqueue({ type: 'placePath', x: 7, y: 6, queue: true, style: PathStyle.QueueBlue });
    sim.enqueue({ type: 'setPathAddition', x: 6, y: 6, addition: PathAddition.Lamp });
    sim.enqueue({ type: 'placeScenery', x: 8, y: 6, item: SceneryItem.OakTree });
    sim.enqueue({
      type: 'placeScenery',
      x: 9,
      y: 6,
      item: 1104 as SceneryItem,
      text: 'Main Plaza',
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 10, y: 6, edge: 0, barrierId: BarrierId.Glass },
    });
    sim.enqueue({ type: 'raiseLand', x: 12, y: 12, width: 1, height: 1 });
    sim.enqueue({
      type: 'paintLand',
      x: 5,
      y: 5,
      width: 2,
      height: 2,
      surface: LandMaterial.Sand,
      edge: TerrainEdgeStyle.Ice,
    });
    sim.applyPendingCommands();

    const base = capture().map;
    const rebuilt = tileMapFromMessage(base);
    const extracted = extractMapData(rebuilt);

    expect(extracted.heights).toEqual(base.heights);
    expect(extracted.slope).toEqual(base.slope);
    expect(extracted.surface).toEqual(base.surface);
    expect(extracted.terrain).toEqual(base.terrain);
    expect(extracted.waterLevel).toEqual(base.waterLevel);
    expect(extracted.ownership).toEqual(base.ownership);
    expect(extracted.pathCount).toBe(base.pathCount);
    expect(extracted.pathElements).toEqual(base.pathElements);
    expect(extracted.sceneryCount).toBe(base.sceneryCount);
    expect(extracted.sceneryElements).toEqual(base.sceneryElements);
    expect(extracted.scenerySignText).toEqual(base.scenerySignText);
  });

  it('predicts paths with auto-computed connecting edges and reconciles identically with host', () => {
    const { sim, capture } = makePark(16, 16);
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    // Guest places two adjacent paths at 0 ms before host processes anything.
    const c1: Command = { type: 'placePath', x: 6, y: 6 };
    const c2: Command = { type: 'placePath', x: 7, y: 6 };
    const p1 = replica.addOptimistic(1, c1);
    expect(p1?.audioCue).toBe('build');
    expect(p1?.map?.pathCount).toBe(1);
    const p2 = replica.addOptimistic(2, c2);
    expect(p2?.audioCue).toBe('build');
    expect(p2?.map?.pathCount).toBe(2);

    // Adjacent path edges are connected immediately (tile (6,6) connects +x bit 0; (7,6) connects -x bit 2).
    const r1 = findPathRow(p2!.map!, 6, 6);
    const r2 = findPathRow(p2!.map!, 7, 6);
    expect(p2!.map!.pathElements[r1 * 6 + 3]! & PathFlag.Edges).toBe(1 << 0);
    expect(p2!.map!.pathElements[r2 * 6 + 3]! & PathFlag.Edges).toBe(1 << 2);

    // Authoritative host baseline inside Replica remains completely untouched!
    expect(replica.authoritativeMap?.pathCount).toBe(0);

    // Host runs both commands and sends ViewUpdate acknowledging up to request 2.
    sim.enqueue(c1);
    sim.enqueue(c2);
    sim.applyPendingCommands();
    const hostView = capture();
    const reconciled = replica.apply(diffView(2, initial, hostView, 2));

    expect(replica.pendingOptimisticCount).toBe(0);
    expect(reconciled?.map?.pathCount).toBe(2);
    expect(reconciled?.map?.pathElements).toEqual(hostView.map.pathElements);
    expect(p2!.map!.pathElements).toEqual(hostView.map.pathElements);

    // Optimistic path removal also matches host.
    const rm: Command = { type: 'removePath', x: 7, y: 6 };
    const afterRemove = replica.addOptimistic(3, rm);
    expect(afterRemove?.audioCue).toBe('demolish');
    expect(afterRemove?.map?.pathCount).toBe(1);
    const remRow = findPathRow(afterRemove!.map!, 6, 6);
    expect(afterRemove!.map!.pathElements[remRow * 6 + 3]! & PathFlag.Edges).toBe(0);
  });

  it('predicts path additions (lamp, bench, bin, shelter, queue TV) and removal', () => {
    const { sim, capture } = makePark(16, 16);
    sim.enqueue({ type: 'placePath', x: 6, y: 6 });
    sim.applyPendingCommands();
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    const addLamp = replica.addOptimistic(1, {
      type: 'setPathAddition',
      x: 6,
      y: 6,
      addition: PathAddition.Lamp,
    });
    expect(addLamp?.audioCue).toBe('place');
    expect(addLamp!.map!.pathElements[3]! & PathFlag.Lamp).not.toBe(0);

    const addBench = replica.addOptimistic(2, {
      type: 'setPathAddition',
      x: 6,
      y: 6,
      addition: PathAddition.Bench,
    });
    expect(addBench!.map!.pathElements[3]! & PathFlag.Bench).not.toBe(0);
    expect(addBench!.map!.pathElements[3]! & PathFlag.Lamp).toBe(0);

    const clearAdd = replica.addOptimistic(3, {
      type: 'setPathAddition',
      x: 6,
      y: 6,
      addition: PathAddition.None,
    });
    expect(clearAdd?.audioCue).toBe('demolish');
    expect(clearAdd!.map!.pathElements[3]! & PathFlag.Bench).toBe(0);
  });

  it('predicts scenery, trees, flowers, walls, and zoo barriers immediately and matches host', () => {
    const { sim, capture } = makePark(16, 16);
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    const treeCmd: Command = { type: 'placeScenery', x: 5, y: 5, item: SceneryItem.OakTree };
    const fenceCmd: Command = {
      type: 'placeScenery',
      x: 6,
      y: 5,
      item: SceneryItem.WoodenFence,
      rotation: 1,
    };
    const barrierCmd: Command = {
      type: 'zoo',
      action: { type: 'placeBarrier', x: 8, y: 5, edge: 0, barrierId: BarrierId.Wood },
    };
    const flowerCmd: Command = {
      type: 'sceneryBrush',
      brush: { tiles: [{ x: 7, y: 5 }], flowers: true },
    };

    const p1 = replica.addOptimistic(1, treeCmd);
    expect(p1?.audioCue).toBe('place');
    expect(p1?.map?.sceneryCount).toBe(1);

    const p2 = replica.addOptimistic(2, fenceCmd);
    expect(p2?.map?.sceneryCount).toBe(2);

    const p3 = replica.addOptimistic(3, barrierCmd);
    expect(p3?.audioCue).toBe('place');
    expect(p3?.map?.sceneryCount).toBe(3);

    const p4 = replica.addOptimistic(4, flowerCmd);
    expect(p4?.audioCue).toBe('place');
    expect(p4?.snapshot.grounds[5 * 16 + 7]).toBe(FLOWER_BED);

    // Apply on host and compare!
    for (const c of [treeCmd, fenceCmd, barrierCmd, flowerCmd]) sim.enqueue(c);
    sim.applyPendingCommands();
    const hostView = capture();
    expect(p3!.map!.sceneryElements).toEqual(hostView.map.sceneryElements);

    const reconciled = replica.apply(diffView(2, initial, hostView, 4));
    expect(replica.pendingOptimisticCount).toBe(0);
    expect(reconciled?.map?.sceneryElements).toEqual(hostView.map.sceneryElements);
    expect(reconciled?.snapshot.grounds[5 * 16 + 7]).toBe(FLOWER_BED);

    // Optimistic barrier removal & tree removal.
    const rmBarrier = replica.addOptimistic(5, {
      type: 'zoo',
      action: { type: 'removeBarrier', x: 8, y: 5, edge: 0 },
    });
    expect(rmBarrier?.audioCue).toBe('demolish');
    expect(rmBarrier?.map?.sceneryCount).toBe(2);

    const rmTree = replica.addOptimistic(6, { type: 'removeScenery', x: 5, y: 5 });
    expect(rmTree?.audioCue).toBe('demolish');
    expect(rmTree?.map?.sceneryCount).toBe(1);
  });

  it('predicts terrain sculpting (raiseLand, lowerLand, paintLand) matching host exactly', () => {
    const { sim, capture } = makePark(16, 16);
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    const raiseCmd: Command = { type: 'raiseLand', x: 8, y: 8, width: 2, height: 2 };
    const paintCmd: Command = {
      type: 'paintLand',
      x: 8,
      y: 8,
      width: 2,
      height: 2,
      surface: LandMaterial.Sand,
    };

    const p1 = replica.addOptimistic(1, raiseCmd);
    expect(p1?.audioCue).toBe('build');
    expect(p1!.map!.heights[8 * 16 + 8]).toBe(5);

    const p2 = replica.addOptimistic(2, paintCmd);
    expect(p2!.map!.surface[8 * 16 + 8]).toBe(Surface.Sand);

    sim.enqueue(raiseCmd);
    sim.enqueue(paintCmd);
    sim.applyPendingCommands();
    const hostView = capture();
    expect(p2!.map!.heights).toEqual(hostView.map.heights);
    expect(p2!.map!.slope).toEqual(hostView.map.slope);
    expect(p2!.map!.surface).toEqual(hostView.map.surface);

    const lowerCmd: Command = { type: 'lowerLand', x: 8, y: 8, width: 2, height: 2 };
    replica.apply(diffView(2, initial, hostView, 2));
    const p3 = replica.addOptimistic(3, lowerCmd);
    expect(p3!.map!.heights[8 * 16 + 8]).toBe(4);
  });

  it('predicts flat rides, stalls, ride entrances/exits, and track pieces with cursor advancement', () => {
    const { sim, capture } = makePark(24, 24);
    // Start with one existing coaster ride so we can test optimistic track placement on a real rideId.
    sim.enqueue({ type: 'createRide', rideType: RideType.WoodenCoaster, x: 10, y: 10, dir: 0 });
    sim.applyPendingCommands();
    const initial = capture();
    expect(initial.snapshot.rides.count).toBe(1);
    const coasterId = initial.snapshot.rideInfo[RideInfo.Id]!;
    const replica = new Replica();
    replica.apply(diffView(1, null, initial));

    // 1. Optimistic flat ride (Merry-Go-Round) & stall (Burger Stall) creation
    const flatCmd: Command = {
      type: 'createRide',
      rideType: RideType.MerryGoRound,
      x: 5,
      y: 5,
      dir: 0,
    };
    const stallCmd: Command = {
      type: 'createRide',
      rideType: RideType.BurgerStall,
      x: 15,
      y: 5,
      dir: 0,
    };
    const pFlat = replica.addOptimistic(1, flatCmd);
    expect(pFlat?.audioCue).toBe('build');
    expect(pFlat?.snapshot.rides.count).toBe(2);
    expect(pFlat?.snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.Type]).toBe(RideType.MerryGoRound);
    // Temporary ride ID is negative (never collides with host rideIds).
    expect(pFlat?.snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.Id]).toBeLessThan(-1);

    const pStall = replica.addOptimistic(2, stallCmd);
    expect(pStall?.snapshot.rides.count).toBe(3);
    expect(pStall?.snapshot.rideInfo[2 * RIDE_INFO_STRIDE + RideInfo.Type]).toBe(
      RideType.BurgerStall,
    );

    // 2. Optimistic track pieces on existing coaster advance the construction cursor immediately!
    const t1: Command = {
      type: 'placeTrack',
      rideId: coasterId,
      pieceType: 1, // Station
      x: 10,
      y: 10,
      z: 8,
      dir: 0,
      mode: PieceMode.Normal,
    };
    const t2: Command = {
      type: 'placeTrack',
      rideId: coasterId,
      pieceType: 0, // Straight flat
      x: 11,
      y: 10,
      z: 8,
      dir: 0,
      mode: PieceMode.Normal,
    };
    const pt1 = replica.addOptimistic(3, t1);
    expect(pt1?.audioCue).toBe('build');
    expect(pt1?.snapshot.tracks.count).toBe(1);
    expect(pt1?.snapshot.rideInfo[RideInfo.TrackPieces]).toBe(1);
    expect(pt1?.snapshot.rideInfo[RideInfo.CursorX]).toBe(11);
    expect(decodeCursor(pt1!.snapshot.rideInfo[RideInfo.Cursor]!).hasTrack).toBe(true);

    const pt2 = replica.addOptimistic(4, t2);
    expect(pt2?.snapshot.tracks.count).toBe(2);
    expect(pt2?.snapshot.rideInfo[RideInfo.TrackPieces]).toBe(2);
    expect(pt2?.snapshot.rideInfo[RideInfo.CursorX]).toBe(12);
    expect(pt2?.snapshot.trackLinks[TRACK_LINK_STRIDE + 1]).toBe(pt2?.snapshot.trackLinks[0]);

    // Authoritative host baseline is untouched!
    expect(replica.authoritativeSnapshot?.rides.count).toBe(1);
    expect(replica.authoritativeSnapshot?.tracks.count).toBe(0);

    // Host confirms all 4 commands -> zero duplicates, exact authoritative rideIds!
    for (const c of [flatCmd, stallCmd, t1, t2]) sim.enqueue(c);
    sim.applyPendingCommands();
    const hostView = capture();
    const reconciled = replica.apply(diffView(2, initial, hostView, 4));

    expect(replica.pendingOptimisticCount).toBe(0);
    expect(reconciled?.snapshot.rides.count).toBe(3);
    expect(reconciled?.snapshot.tracks.count).toBe(2);
    for (let i = 0; i < 3; i++) {
      expect(
        reconciled!.snapshot.rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Id],
      ).toBeGreaterThanOrEqual(0);
    }

    // 3. Optimistic ride entrance & exit on the now-authoritative Merry-Go-Round
    const flatRow = Array.from({ length: 3 }, (_, i) => i).find(
      (i) =>
        reconciled!.snapshot.rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Type] ===
        RideType.MerryGoRound,
    )!;
    const flatId = reconciled!.snapshot.rideInfo[flatRow * RIDE_INFO_STRIDE + RideInfo.Id]!;
    const pEnt = replica.addOptimistic(5, {
      type: 'placeRideEntrance',
      rideId: flatId,
      x: 4,
      y: 5,
    });
    expect(pEnt?.audioCue).toBe('place');
    expect(
      pEnt!.snapshot.rideInfo[flatRow * RIDE_INFO_STRIDE + RideInfo.Flags]! &
        RideFlag.EntrancePlaced,
    ).not.toBe(0);
    expect(pEnt?.map?.pathCount).toBe(1);

    const pExit = replica.addOptimistic(6, {
      type: 'placeRideExit',
      rideId: flatId,
      x: 8,
      y: 5,
    });
    expect(pExit?.audioCue).toBe('place');
    expect(
      pExit!.snapshot.rideInfo[flatRow * RIDE_INFO_STRIDE + RideInfo.Flags]! & RideFlag.ExitPlaced,
    ).not.toBe(0);
    expect(pExit?.map?.pathCount).toBe(2);

    // 4. Optimistic removeTrack removes authoritative track piece immediately.
    const pieceId = hostView.snapshot.trackLinks[TRACK_LINK_STRIDE]!;
    const pRmTrack = replica.addOptimistic(7, {
      type: 'removeTrack',
      rideId: coasterId,
      pieceId,
    });
    expect(pRmTrack?.audioCue).toBe('demolish');
    expect(pRmTrack?.snapshot.tracks.count).toBe(1);
  });

  it('rolls back cleanly on explicit refusal or silent host refusal without corrupting baseline', () => {
    const { capture } = makePark(16, 16);
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    // Case 1: Explicit rollback via removeOptimistic (e.g., host refused due to insufficient funds).
    const added = replica.addOptimistic(1, { type: 'placePath', x: 7, y: 7 });
    expect(added?.map?.pathCount).toBe(1);
    const rolledBack = replica.removeOptimistic(1);
    expect(rolledBack?.map?.pathCount).toBe(0);
    expect(rolledBack?.map).toBe(replica.authoritativeMap);
    expect(replica.pendingOptimisticCount).toBe(0);

    // Case 2: Silent refusal (host map unchanged, ViewUpdate has no mapDelta, only ackedRequestId).
    const addedTree = replica.addOptimistic(2, {
      type: 'placeScenery',
      x: 8,
      y: 8,
      item: SceneryItem.OakTree,
    });
    expect(addedTree?.map?.sceneryCount).toBe(1);

    const nextHostView = capture();
    // Same map reference -> diffView emits NO mapDelta, only ackedRequestId = 2!
    const update = diffView(2, initial, { ...nextHostView, map: initial.map }, 2);
    expect(update.mapDelta).toBeUndefined();
    const afterAck = replica.apply(update);
    expect(replica.pendingOptimisticCount).toBe(0);
    // Replica MUST return the authoritative map to restore the renderer!
    expect(afterAck?.map).toBe(replica.authoritativeMap);
    expect(afterAck?.map?.sceneryCount).toBe(0);
  });

  it('handles a rapid drag burst of 15 consecutive path + tree commands with partial and full acks', () => {
    const { sim, capture } = makePark(24, 24);
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));

    const commands: Command[] = [];
    for (let i = 0; i < 15; i++) {
      const cmd: Command =
        i < 10
          ? { type: 'placePath', x: 4 + i, y: 10 }
          : { type: 'placeScenery', x: 4 + (i - 10), y: 12, item: SceneryItem.OakTree };
      commands.push(cmd);
      const projected = replica.addOptimistic(i + 1, cmd);
      expect(projected?.audioCue).toBe(i < 10 ? 'build' : 'place');
    }

    // All 10 paths and 5 trees are immediately visible at 0 ms before any host ViewUpdate!
    const fullProjected = projectOptimistic(
      replica.authoritativeMap!,
      replica.authoritativeSnapshot!,
      commands.map((command, idx) => ({ id: idx + 1, command })),
    );
    expect(fullProjected.map.pathCount).toBe(10);
    expect(fullProjected.map.sceneryCount).toBe(5);
    expect(replica.pendingOptimisticCount).toBe(15);

    // Host applies first 6 commands and sends partial ViewUpdate with ackedRequestId = 6.
    for (let i = 0; i < 6; i++) sim.enqueue(commands[i]!);
    sim.applyPendingCommands();
    const midView = capture();
    const midReconciled = replica.apply(diffView(2, initial, midView, 6));

    // Remaining 9 optimistic commands stay seamlessly projected on top of host's 6 authoritative paths -> still 10 paths + 5 trees, 0 duplicates!
    expect(replica.pendingOptimisticCount).toBe(9);
    expect(midReconciled?.map?.pathCount).toBe(10);
    expect(midReconciled?.map?.sceneryCount).toBe(5);

    // Host applies remaining 9 commands and sends final ViewUpdate with ackedRequestId = 15.
    for (let i = 6; i < 15; i++) sim.enqueue(commands[i]!);
    sim.applyPendingCommands();
    const finalView = capture();
    const finalReconciled = replica.apply(diffView(3, midView, finalView, 15));

    expect(replica.pendingOptimisticCount).toBe(0);
    expect(finalReconciled?.map?.pathCount).toBe(10);
    expect(finalReconciled?.map?.sceneryCount).toBe(5);
    expect(finalReconciled?.map?.pathElements).toEqual(finalView.map.pathElements);
    expect(finalReconciled?.map?.sceneryElements).toEqual(finalView.map.sceneryElements);
  });

  it('preserves entity interpolation in SnapshotInterpolator.applyOverlay during optimistic ride edits', () => {
    const interp = new SnapshotInterpolator();
    const s1 = createSnapshot({ guests: 2, staff: 0, vehicles: 0, litter: 0 });
    s1.tick = 10;
    s1.revision = 1;
    s1.guests.count = 1;
    s1.guestIds[0] = 7;
    s1.guests.data.set([100, 200, 0, 0]);
    interp.push(s1, 1_000);

    const s2 = createSnapshot({ guests: 2, staff: 0, vehicles: 0, litter: 0 });
    s2.tick = 14;
    s2.revision = 2;
    s2.guests.count = 1;
    s2.guestIds[0] = 7;
    s2.guests.data.set([200, 300, 0, 0]);
    interp.push(s2, 1_100);

    // Overlay adds an optimistic flat ride without disrupting guest interpolation timing!
    const overlayRides = { count: 1, data: new Int32Array(SNAPSHOT_STRIDE) };
    overlayRides.data.set([1280, 1280, 256, -10_001]);
    const overlayRideInfo = new Int32Array(RIDE_INFO_STRIDE);
    overlayRideInfo[RideInfo.Id] = -10_001;
    overlayRideInfo[RideInfo.Type] = RideType.MerryGoRound;

    const overlaid = interp.applyOverlay({
      ...s2,
      rides: overlayRides,
      rideInfo: overlayRideInfo,
    });
    expect(overlaid?.rides.count).toBe(1);
    expect(overlaid?.rideInfo[RideInfo.Id]).toBe(-10_001);

    const sampled = interp.sample(1_150)!;
    expect(sampled.guests.data[0]).toBe(150);
    expect(sampled.guests.data[1]).toBe(250);
    expect(sampled.tick).toBe(12);
    expect(sampled.rides.count).toBe(1);
  });

  describe('SimClient optimistic audio deduplication', () => {
    class FakeWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      postMessage(): void {}
    }

    beforeEach(() => vi.stubGlobal('Worker', FakeWorker));
    afterEach(() => vi.unstubAllGlobals());

    it('emits local build SFX immediately and suppresses the duplicate host echo without dropping other cues', () => {
      const client = new SimClient();
      const mapCallbacks: boolean[] = [];
      client.onMap = (_m, isNew) => mapCallbacks.push(isNew);
      client.enterRemote(() => undefined);

      const { capture } = makePark(8, 8);
      const base = capture();
      client.receiveRemoteView(base.snapshot, base.map, 0);
      expect(mapCallbacks).toEqual([true]);

      // Guest places a path optimistically -> immediate 'build' SFX emitted with id = 1, onMap(map, false)!
      client.applyOptimisticView(base.snapshot, base.map, 'build');
      expect(mapCallbacks).toEqual([true, false]);
      const localEvents = client.latest!.audioEvents;
      expect(localEvents).toHaveLength(1);
      expect(localEvents[0]!.type).toBe('build');
      const localId = localEvents[0]!.id;

      // Host ViewUpdate arrives echoing that 'build' (host id=1) plus an unrelated coaster 'scream' (host id=2).
      const next = capture();
      next.snapshot.audioEvents = [
        { id: 1, type: 'build' },
        { id: 2, type: 'scream', x: 512, y: 512, z: 128 },
      ];
      client.receiveRemoteView(next.snapshot, null, 0);

      // The echoed 'build' is suppressed (no second 'build' event!), while 'scream' IS delivered with id > localId!
      const afterHost = client.latest!.audioEvents;
      expect(afterHost.filter((e) => e.type === 'build')).toHaveLength(1);
      expect(afterHost.filter((e) => e.type === 'scream')).toHaveLength(1);
      expect(afterHost.find((e) => e.type === 'scream')!.id).toBeGreaterThan(localId);
    });
  });
});
