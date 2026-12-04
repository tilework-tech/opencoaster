import { LandAction } from '../sim/map/land-tool';
import { LandMaterial, PathRailing, PathStyle, TerrainEdgeStyle } from '../sim/map/styles';
import { OWNED } from '../sim/map/tile-map';
import { SceneryItem } from '../sim/map/scenery';
import { Simulation } from '../sim/core/simulation';
import { describe, expect, it } from 'vitest';
import { createBenchScenario } from '../../bench/scenario';
import { FeedbackDomain } from '../sim/core/feedback';
import { PlayerRequests, readCommand, readInput } from './commands';
import { captureView, diffView, Replica } from './view';
import { FrameReceiver, frameUpdate } from './frames';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { extractMapData } from '../worker/map-data';
import type { MapMessage } from '../worker/protocol';
import { prepareSandbox } from '../sim/scenario/sandbox';
import { MAX_LITTER, MAX_STAFF, MAX_VEHICLES } from '../sim/core/constants';
import { SimRunner } from '../worker/sim-runner';
import type { FromWorker } from '../worker/protocol';
import { RideType } from '../sim/rides/ride-types';
import { World } from '../sim/core/world';
import { deserialize, serialize } from '../save/save';

it('validates bounded scenery brush commands and previews from a guest', () => {
  const tiles = [
    { x: 4, y: 7 },
    { x: 5, y: 7 },
  ];
  const foliage = { tiles, item: SceneryItem.OakTree, rotation: 0 };
  const flowers = { tiles, flowers: true };
  for (const brush of [foliage, flowers]) {
    const command = { type: 'command', command: { type: 'sceneryBrush', brush } };
    const preview = { type: 'previewSceneryBrush', id: 1, brush };
    expect(readInput(command)).toEqual(command);
    expect(readInput(preview)).toEqual(preview);
  }
  for (const brush of [
    { ...foliage, tiles: Array.from({ length: 257 }, () => tiles[0]) },
    { ...foliage, tiles: [{ x: 5.5, y: 7 }] },
    { ...foliage, item: SceneryItem.WoodenFence },
    { ...foliage, flowers: true },
  ]) {
    expect(readInput({ type: 'command', command: { type: 'sceneryBrush', brush } })).toBeNull();
    expect(readInput({ type: 'previewSceneryBrush', id: 1, brush })).toBeNull();
  }
});

describe('multiplayer command boundary', () => {
  it('only accepts bounded game commands and processes a request id once per player', () => {
    const command = { type: 'placePath', x: 10, y: 11 };
    expect(readCommand(command)).toEqual(command);
    expect(readCommand({ ...command, x: Infinity })).toBeNull();
    expect(readCommand({ type: 'spawnGuests', count: 10 })).toBeNull();
    expect(readCommand({ type: 'placePathRun', placements: Array(257).fill(command) })).toBeNull();
    const first = new PlayerRequests();
    const second = new PlayerRequests();
    expect(first.accept(1, 'command', 0)).toBe(true);
    expect(first.accept(1, 'command', 300)).toBe(false);
    expect(second.accept(1, 'command', 300)).toBe(true);
    for (let id = 2; id <= 20; id++) expect(first.accept(id, 'command', 300)).toBe(true);
    expect(first.accept(21, 'command', 300)).toBe(false);
    expect(first.accept(22, 'command', 1_400)).toBe(true);
  });

  it('routes themed construction and previews from a peer to the host', () => {
    const tile = { x: 5, y: 5 };
    const path = {
      type: 'placePath',
      ...tile,
      queue: true,
      style: PathStyle.QueueBlue,
      railing: PathRailing.Timber,
    };
    const roof = { ...tile, item: 1003, rotation: 1, z: 7 };
    const paint = { ...tile, width: 1, height: 1, edge: TerrainEdgeStyle.Ice };
    const station = { type: 'setStationStyle', rideId: 1, style: 2 };
    const music = { type: 'setRideMusic', rideId: 1, style: 14 };
    for (const command of [
      music,
      path,
      { type: 'placeScenery', ...roof },
      { type: 'paintLand', ...paint },
      station,
    ])
      expect(readCommand(command)).toEqual(command);

    const previews = [
      { type: 'previewPaths', id: 1, placements: [path] },
      { type: 'previewScenery', id: 2, spot: roof },
      { type: 'previewLand', id: 3, edit: { ...paint, action: LandAction.Paint } },
    ];
    for (const preview of previews) expect(readInput(preview)).toEqual(preview);
    expect(readCommand({ ...path, railing: 99 })).toBeNull();
    expect(readCommand({ ...station, style: 99 })).toBeNull();
    expect(readCommand({ ...music, style: 15 })).toBeNull();
    expect(readCommand({ ...music, style: -1 })).toBeNull();
    expect(readCommand({ ...music, style: '3' })).toBeNull();
    expect(readCommand({ type: 'placeScenery', ...roof, text: 1 })).toBeNull();
    expect(readInput({ ...previews[1], spot: { ...roof, z: -1 } })).toBeNull();
  });

  it('charges competing paused builds once and returns feedback to the refused request', () => {
    const out: FromWorker[] = [];
    const runner = new SimRunner({ post: (message) => out.push(message) }, () => 0);
    const world = new World({ width: 32, height: 32, seed: 4 });
    world.map.fillFlat(3);
    prepareSandbox(world);
    runner.handle({ type: 'load', bytes: serialize(world) });
    runner.handle({ type: 'setPaused', paused: true });
    const command = { type: 'createRide', rideType: RideType.MerryGoRound, x: 13, y: 13 } as const;
    runner.handle({ type: 'command', command, requestId: 1 });
    runner.handle({ type: 'command', command, requestId: 2 });
    const results = out.filter((m) => m.type === 'commandResult');
    expect(results).toEqual([
      {
        type: 'commandResult',
        requestId: 1,
        feedback: expect.objectContaining({ domain: FeedbackDomain.Ride, code: 0 }),
      },
      {
        type: 'commandResult',
        requestId: 2,
        feedback: expect.objectContaining({ domain: FeedbackDomain.Ride }),
      },
    ]);
    expect(results[1]?.feedback?.code).not.toBe(0);
    runner.handle({ type: 'save' });
    const saved = out.find((m) => m.type === 'saved')!;
    const restored = deserialize(saved.bytes);
    expect(restored.economy.cash).toBe(880_000);
    expect(restored.rides.count).toBe(1);
    const path = { type: 'placePathRun', placements: [{ x: 16, y: 16 }] } as const;
    runner.handle({
      type: 'command',
      command: { ...path, placements: [...path.placements] },
      requestId: 3,
    });
    runner.handle({
      type: 'command',
      command: { ...path, placements: [...path.placements] },
      requestId: 4,
    });
    runner.handle({ type: 'save' });
    const savedAfterPaths = out.at(-1);
    if (savedAfterPaths?.type !== 'saved') throw new Error('No save received.');
    const withPaths = deserialize(savedAfterPaths.bytes);
    expect(withPaths.map.isWalkable(withPaths.map.index(16, 16))).toBe(true);
    expect(withPaths.economy.cash).toBe(879_000);
  });
});

describe('park replication', () => {
  it('replicates terrain edge-only changes and adds and removes custom sign labels', () => {
    const sim = new Simulation({ seed: 4, width: 16, height: 16 });
    const { map } = sim.world;
    map.fillFlat(4);
    map.ownership.fill(OWNED);
    map.waterLevel.fill(0);
    const location = { x: 8, y: 8 };
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, mapTiles: 256 });
    const capture = () => {
      writeSnapshot(sim.world, snapshot);
      return captureView(
        { type: 'map', ...extractMapData(map), entranceX: 0, entranceY: 0 },
        snapshot,
        { name: 'Sandbox', paused: false },
      );
    };
    const replica = new Replica();
    const initial = capture();
    replica.apply(diffView(1, null, initial));
    sim.enqueue({
      type: 'paintLand',
      ...location,
      width: 1,
      height: 1,
      edge: TerrainEdgeStyle.Ice,
    });
    sim.enqueue({
      type: 'placeScenery',
      ...location,
      item: 1104 as SceneryItem,
      text: 'Orchard Trail',
    });
    sim.applyPendingCommands();
    const changed = capture();
    const received = replica.apply(diffView(2, initial, changed));
    const tile = map.index(location.x, location.y);
    expect(received?.map?.terrain[tile]).toBe((TerrainEdgeStyle.Ice << 4) | LandMaterial.Grass);
    expect(received?.map?.scenerySignText?.[0]).toBe('Orchard Trail');

    sim.enqueue({ type: 'removeScenery', ...location });
    sim.applyPendingCommands();
    const cleared = replica.apply(diffView(3, changed, capture()))?.map;
    expect(cleared?.sceneryCount).toBe(0);
    expect(cleared?.scenerySignText).toBeUndefined();
  });

  it('bounds frames, converges after a skipped delta, and measures three peers with 5,000 guests', async () => {
    const sim = createBenchScenario({ guests: 5_000, staff: 100, litter: 1_000, benches: 50 });
    for (let tick = 0; tick < 150; tick++) sim.step();
    const snapshot = createSnapshot({
      guests: 5_000,
      staff: MAX_STAFF,
      litter: MAX_LITTER,
      vehicles: MAX_VEHICLES,
      mapTiles: 128 * 128,
    });
    const mapData = (): MapMessage => ({
      type: 'map',
      ...extractMapData(sim.world.map),
      entranceX: sim.world.park.entranceX,
      entranceY: sim.world.park.entranceY,
    });
    let map = mapData();
    let before = null;
    let baselineBytes = 0;
    let steadyBytes = 0;
    let peakUpdateBytes = 0;
    const receiver = new FrameReceiver();
    const replica = new Replica();
    for (let revision = 1; revision <= 26; revision++) {
      if (revision === 5 || revision === 6) {
        const x = revision === 5 ? 65 : 66;
        const tile = sim.world.map.index(x, 65);
        expect(sim.world.map.isWalkable(tile)).toBe(false);
        sim.enqueue({ type: 'placePath', x, y: 65 });
        sim.applyPendingCommands();
        expect(sim.world.map.isWalkable(tile)).toBe(true);
        map = mapData();
      }
      for (let tick = 0; tick < 8; tick++) sim.step();
      writeSnapshot(sim.world, snapshot);
      const view = captureView(map, snapshot, { name: 'Sandbox', paused: false });
      const update = diffView(revision, before, view);
      const frames = await frameUpdate(update, 2_048);
      const bytes = frames.reduce((total, frame) => total + frame.byteLength, 0);
      expect(frames.every((frame) => frame.byteLength <= 2_048)).toBe(true);
      if (revision === 1) baselineBytes = bytes;
      else {
        steadyBytes += bytes;
        peakUpdateBytes = Math.max(peakUpdateBytes, bytes);
      }
      if (revision === 1) expect(frames.length).toBeGreaterThan(1);
      if (revision !== 4) {
        for (const frame of frames) {
          const decoded = await receiver.receive(frame);
          if (decoded) {
            const applied = replica.apply(decoded);
            if (revision === 5) {
              expect(applied).toBeNull();
              expect(replica.apply(diffView(revision, null, view))?.map?.pathElements).toEqual(
                map.pathElements,
              );
            } else {
              if (revision === 6) expect(applied?.map?.pathElements).toEqual(map.pathElements);
              expect(applied?.snapshot.park.cash).toBe(snapshot.park.cash);
              expect(applied?.guestCount).toBe(5_000);
              expect(applied?.snapshot.guests.count).toBeLessThan(5_000);
            }
          }
        }
      }
      before = view;
    }
    const bitsPerSecond = (steadyBytes * 8) / 5;
    console.info(
      `Multiplayer payload: baseline=${baselineBytes} B, steady=${bitsPerSecond} bit/s per peer, peak update=${peakUpdateBytes} B, three peers=${bitsPerSecond * 3} bit/s`,
    );
    expect(baselineBytes).toBeLessThan(250_000);
    expect(bitsPerSecond).toBeLessThan(1_000_000);
  });
});
