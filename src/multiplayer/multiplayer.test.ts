import { LandAction } from '../sim/map/land-tool';
import { LandMaterial, PathRailing, PathStyle, TerrainEdgeStyle } from '../sim/map/styles';
import { OWNED } from '../sim/map/tile-map';
import { SceneryItem } from '../sim/map/scenery';
import { Simulation } from '../sim/core/simulation';
import { describe, expect, it, vi } from 'vitest';
import { createBenchScenario } from '../../bench/scenario';
import { FeedbackDomain } from '../sim/core/feedback';
import { PlayerRequests, readCommand, readInput } from './commands';
import { MULTIPLAYER_BUILD, MULTIPLAYER_PROTOCOL } from './connection';
import { BASE_VIEW_MS, MultiplayerRoom } from './room';
import type { RoomSignalingLike } from './room';
import type { SignalEnvelope, SignalingOptions } from './signaling';
import type { SimClient } from '../worker/sim-client';
import { captureView, diffView, Replica } from './view';
import { FrameReceiver, frameUpdate } from './frames';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { extractMapData } from '../worker/map-data';
import type { MapMessage } from '../worker/protocol';
import { prepareSandbox } from '../sim/scenario/sandbox';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { findScenario } from '../sim/scenario/catalog';
import { ScenarioStatus } from '../sim/scenario/scenario';
import { BarrierId } from '../sim/zoo/barriers';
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

describe('worker-driven host sync and room-code signaling state machine', () => {
  class FakeDataChannel {
    readyState: RTCDataChannelState = 'open';
    binaryType: BinaryType = 'arraybuffer';
    bufferedAmount = 0;
    bufferedAmountLowThreshold = 0;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onbufferedamountlow: (() => void) | null = null;
    sent: unknown[] = [];
    constructor(public readonly label: string) {}
    send(data: unknown): void {
      this.sent.push(data);
    }
    close(): void {
      this.readyState = 'closed';
    }
  }

  class FakePeerConnection {
    connectionState: RTCPeerConnectionState = 'connected';
    sctp = { maxMessageSize: 16 * 1024 };
    onconnectionstatechange: (() => void) | null = null;
    ondatachannel: ((event: { channel: FakeDataChannel }) => void) | null = null;
    remoteDesc: RTCSessionDescriptionInit | null = null;
    channel: FakeDataChannel | null = null;
    createDataChannel(label: string): FakeDataChannel {
      this.channel = new FakeDataChannel(label);
      return this.channel;
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDesc = desc;
    }
    close(): void {
      this.connectionState = 'closed';
    }
  }

  it('drives 15-20 Hz host peer sync directly from worker snapshots and handles multi-guest room-code signaling', async () => {
    const bus = new Map<string, (env: SignalEnvelope) => void>();
    const sentSignals: SignalEnvelope[] = [];
    const createSignaling = (opts: SignalingOptions): RoomSignalingLike => {
      bus.set(`${opts.room}:${opts.localId}`, opts.onEnvelope);
      return {
        status: () => ({ onlineRelays: 3, totalRelays: 3, localReady: true }),
        send(to, payload) {
          const env: SignalEnvelope = {
            v: 1,
            id: crypto.randomUUID(),
            room: opts.room,
            from: opts.localId,
            to,
            ts: Date.now(),
            payload,
          };
          sentSignals.push(env);
          bus.get(`${opts.room}:${to}`)?.(env);
          return env;
        },
        close() {
          bus.delete(`${opts.room}:${opts.localId}`);
        },
      };
    };

    const sim = new Simulation({ seed: 1, width: 16, height: 16 });
    sim.world.map.fillFlat(4);
    const snap = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, mapTiles: 256 });
    writeSnapshot(sim.world, snap);
    snap.revision = 1;
    const mapMsg: MapMessage = {
      type: 'map',
      ...extractMapData(sim.world.map),
      entranceX: 0,
      entranceY: 0,
    };

    const fakeSim = {
      map: mapMsg,
      latest: snap,
      isRemote: false,
      remoteUpdateHz: 0,
      onSnapshot: null as ((s: typeof snap) => void) | null,
      setSharedPark: vi.fn(),
      enterRemote: vi.fn(),
      leaveRemote: vi.fn(),
      receiveRemoteView: vi.fn(),
      applyOptimisticView: vi.fn(),
      receiveRemoteFeedback: vi.fn(),
      receiveRemotePreview: vi.fn(),
      commandFromPeer: vi.fn(),
      previewFromPeer: vi.fn(),
    } as unknown as SimClient;

    const pcs: FakePeerConnection[] = [];
    const room = new MultiplayerRoom({
      sim: fakeSim,
      game: () => ({ name: 'Test Park', paused: false }),
      enter: () => undefined,
      exit: () => undefined,
      statusChanged: () => undefined,
      setGuestPause: () => undefined,
      notify: () => undefined,
      createSignaling,
      createConnection: () => {
        const pc = new FakePeerConnection();
        pcs.push(pc);
        return pc as unknown as RTCPeerConnection;
      },
      gatherSdp: async (_pc, type) =>
        `v=0\r\na=candidate:1 1 udp 1 127.0.0.1 9999 typ host\r\n(${type})`,
    });

    const nowSpy = vi.spyOn(performance, 'now');
    let now = 1_000;
    nowSpy.mockImplementation(() => now);

    room.host();
    const code = room.roomCode!;
    expect(code).toHaveLength(6);
    expect(fakeSim.onSnapshot).not.toBeNull();

    // Build mismatch gets an immediate error reply without consuming a player slot.
    const mismatchReplies: SignalEnvelope[] = [];
    bus.set(`${code}:bad-guest`, (env) => mismatchReplies.push(env));
    bus.get(`${code}:host`)?.({
      v: 1,
      id: 'hello-bad',
      room: code,
      from: 'bad-guest',
      to: 'host',
      ts: Date.now(),
      payload: { kind: 'hello', protocol: MULTIPLAYER_PROTOCOL, build: 'wrong-build' },
    });
    expect(mismatchReplies[0]?.payload).toMatchObject({ kind: 'error', reason: 'build-mismatch' });
    expect(room.players).toHaveLength(1);

    // Three guests can join the SAME room code; a 4th gets room-full.
    for (let g = 1; g <= 3; g++) {
      const guestId = `guest-${g}`;
      let offer: SignalEnvelope | undefined;
      bus.set(`${code}:${guestId}`, (env) => {
        offer = env;
      });
      bus.get(`${code}:host`)?.({
        v: 1,
        id: `hello-${g}`,
        room: code,
        from: guestId,
        to: 'host',
        ts: Date.now(),
        payload: { kind: 'hello', protocol: MULTIPLAYER_PROTOCOL, build: MULTIPLAYER_BUILD },
      });
      await new Promise((r) => setTimeout(r, 0));
      expect(offer?.payload.kind).toBe('offer');
      if (offer?.payload.kind === 'offer') {
        bus.get(`${code}:host`)?.({
          v: 1,
          id: `answer-${g}`,
          room: code,
          from: guestId,
          to: 'host',
          ts: Date.now(),
          payload: {
            kind: 'answer',
            protocol: MULTIPLAYER_PROTOCOL,
            build: MULTIPLAYER_BUILD,
            ticket: offer.payload.ticket,
            sdp: 'v=0\r\na=candidate:1 1 udp 1 127.0.0.1 8888 typ host\r\n',
          },
        });
      }
    }
    expect(room.players).toHaveLength(4);
    expect(room.canInvite).toBe(false);

    const overflowReplies: SignalEnvelope[] = [];
    bus.set(`${code}:guest-4`, (env) => overflowReplies.push(env));
    bus.get(`${code}:host`)?.({
      v: 1,
      id: 'hello-4',
      room: code,
      from: 'guest-4',
      to: 'host',
      ts: Date.now(),
      payload: { kind: 'hello', protocol: MULTIPLAYER_PROTOCOL, build: MULTIPLAYER_BUILD },
    });
    expect(overflowReplies[0]?.payload).toMatchObject({ kind: 'error', reason: 'room-full' });

    // Simulate worker snapshots arriving every 20ms (without relying on setInterval!)
    // and confirm peer 0 receives binary frames at ~18 Hz (BASE_VIEW_MS = 55ms).
    const peerChannel = pcs[0]!.channel!;
    peerChannel.onopen?.();
    await new Promise((r) => setTimeout(r, 20));
    const initialBinaryCount = peerChannel.sent.filter((m) => m instanceof ArrayBuffer).length;
    expect(initialBinaryCount).toBeGreaterThan(0);

    let binaryBatches = 0;
    for (let step = 1; step <= 10; step++) {
      now += BASE_VIEW_MS + 2;
      snap.revision++;
      snap.tick += 2;
      const beforeCount = peerChannel.sent.filter((m) => m instanceof ArrayBuffer).length;
      fakeSim.onSnapshot?.(snap);
      await new Promise((r) => setTimeout(r, 15));
      const afterCount = peerChannel.sent.filter((m) => m instanceof ArrayBuffer).length;
      if (afterCount > beforeCount) binaryBatches++;
    }
    expect(binaryBatches).toBeGreaterThanOrEqual(8);

    room.leave();
    nowSpy.mockRestore();
  });

  it('flushes host map deltas immediately on guest build commands with exact ackedRequestId and rolls back refusals', async () => {
    // Paired DataChannels with controllable delivery queues to simulate real network latency.
    class LinkedChannel {
      readyState: RTCDataChannelState = 'open';
      binaryType: BinaryType = 'arraybuffer';
      bufferedAmount = 0;
      bufferedAmountLowThreshold = 0;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onbufferedamountlow: (() => void) | null = null;
      peer: LinkedChannel | null = null;
      outbox: unknown[] = [];
      constructor(public readonly label: string) {}
      send(data: unknown): void {
        this.outbox.push(data);
      }
      deliverAll(): number {
        const batch = this.outbox.splice(0);
        for (const msg of batch) {
          this.peer?.onmessage?.({ data: msg });
        }
        return batch.length;
      }
      close(): void {
        this.readyState = 'closed';
      }
    }

    class LinkedPC {
      connectionState: RTCPeerConnectionState = 'connected';
      sctp = { maxMessageSize: 16 * 1024 };
      onconnectionstatechange: (() => void) | null = null;
      ondatachannel: ((event: { channel: LinkedChannel }) => void) | null = null;
      channel: LinkedChannel | null = null;
      createDataChannel(label: string): LinkedChannel {
        this.channel = new LinkedChannel(label);
        return this.channel;
      }
      async setRemoteDescription(): Promise<void> {}
      close(): void {
        this.connectionState = 'closed';
      }
    }

    const hostSim = new Simulation({ seed: 11, width: 16, height: 16 });
    hostSim.world.map.fillFlat(4);
    hostSim.world.map.ownership.fill(OWNED);
    hostSim.world.map.waterLevel.fill(0);
    hostSim.world.economy.cash = 10_000;
    const hostSnap = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, mapTiles: 256 });
    let hostRev = 0;
    const publishHost = () => {
      writeSnapshot(hostSim.world, hostSnap);
      hostSnap.revision = ++hostRev;
      hostSimClient.map = {
        type: 'map',
        ...extractMapData(hostSim.world.map),
        entranceX: 0,
        entranceY: 0,
      };
      hostSimClient.latest = hostSnap;
      hostSimClient.onSnapshot?.(hostSnap);
    };

    const hostSimClient = {
      map: null as MapMessage | null,
      latest: null as typeof hostSnap | null,
      isRemote: false,
      remoteUpdateHz: 0,
      onSnapshot: null as ((s: typeof hostSnap) => void) | null,
      setSharedPark: vi.fn(),
      enterRemote: vi.fn(),
      leaveRemote: vi.fn(),
      receiveRemoteView: vi.fn(),
      applyOptimisticView: vi.fn(),
      receiveRemoteFeedback: vi.fn(),
      receiveRemotePreview: vi.fn(),
      commandFromPeer: (
        command: Parameters<Simulation['enqueue']>[0],
        reply: (fb: unknown) => void,
      ) => {
        hostSim.enqueue(command, reply);
        hostSim.applyPendingCommands();
        publishHost();
      },
      previewFromPeer: vi.fn(),
    } as unknown as SimClient;

    let guestInputHandler:
      ((msg: { type: 'command'; command: Parameters<Simulation['enqueue']>[0] }) => void) | null =
      null;
    const guestAppliedMaps: MapMessage[] = [];
    const guestOptimisticAudio: string[] = [];
    const guestFeedbacks: Array<{ code: number; command: string }> = [];
    const guestSimClient = {
      map: null as MapMessage | null,
      latest: null as typeof hostSnap | null,
      isRemote: false,
      remoteUpdateHz: 0,
      onSnapshot: null,
      setSharedPark: vi.fn(),
      enterRemote: (handler: typeof guestInputHandler) => {
        guestInputHandler = handler;
        (guestSimClient as unknown as { isRemote: boolean }).isRemote = true;
      },
      leaveRemote: vi.fn(),
      receiveRemoteView: (s: typeof hostSnap, m: MapMessage | null) => {
        guestSimClient.latest = s;
        if (m) {
          guestSimClient.map = m;
          guestAppliedMaps.push(m);
        }
      },
      applyOptimisticView: (s: typeof hostSnap | null, m: MapMessage | null, cue?: string) => {
        if (s) guestSimClient.latest = s;
        if (m) {
          guestSimClient.map = m;
          guestAppliedMaps.push(m);
        }
        if (cue) guestOptimisticAudio.push(cue);
      },
      receiveRemoteFeedback: (fb: { code: number }, cmd: string) => {
        guestFeedbacks.push({ code: fb.code, command: cmd });
      },
      receiveRemotePreview: vi.fn(),
      commandFromPeer: vi.fn(),
      previewFromPeer: vi.fn(),
    } as unknown as SimClient;

    const bus = new Map<string, (env: SignalEnvelope) => void>();
    const createSignaling = (opts: SignalingOptions): RoomSignalingLike => {
      bus.set(`${opts.room}:${opts.localId}`, opts.onEnvelope);
      return {
        status: () => ({ onlineRelays: 1, totalRelays: 1, localReady: true }),
        send(to, payload) {
          const env: SignalEnvelope = {
            v: 1,
            id: crypto.randomUUID(),
            room: opts.room,
            from: opts.localId,
            to,
            ts: Date.now(),
            payload,
          };
          bus.get(`${opts.room}:${to}`)?.(env);
          return env;
        },
        close() {
          bus.delete(`${opts.room}:${opts.localId}`);
        },
      };
    };

    let hostPc!: LinkedPC;
    let guestPc!: LinkedPC;
    const hostRoom = new MultiplayerRoom({
      sim: hostSimClient,
      game: () => ({ name: 'Live Park', paused: false }),
      enter: () => undefined,
      exit: () => undefined,
      statusChanged: () => undefined,
      setGuestPause: () => undefined,
      notify: () => undefined,
      createSignaling,
      createConnection: () => {
        hostPc = new LinkedPC();
        return hostPc as unknown as RTCPeerConnection;
      },
      gatherSdp: async (_pc, type) =>
        `v=0\r\na=candidate:1 1 udp 1 127.0.0.1 9999 typ host\r\n(${type})`,
    });
    const guestRoom = new MultiplayerRoom({
      sim: guestSimClient,
      game: () => null,
      enter: () => undefined,
      exit: () => undefined,
      statusChanged: () => undefined,
      setGuestPause: () => undefined,
      notify: () => undefined,
      createSignaling,
      createConnection: () => {
        guestPc = new LinkedPC();
        return guestPc as unknown as RTCPeerConnection;
      },
      gatherSdp: async (_pc, type) =>
        `v=0\r\na=candidate:1 1 udp 1 127.0.0.1 8888 typ host\r\n(${type})`,
    });

    const nowSpy = vi.spyOn(performance, 'now');
    let now = 2_000;
    nowSpy.mockImplementation(() => now);

    publishHost();
    hostRoom.host();
    const joinPromise = guestRoom.joinRoom(hostRoom.roomCode!);
    await new Promise((r) => setTimeout(r, 10));
    await joinPromise;

    // Wire paired DataChannels and open baseline sync.
    const hostCh = hostPc.channel!;
    const guestCh = new LinkedChannel(hostCh.label);
    hostCh.peer = guestCh;
    guestCh.peer = hostCh;
    guestPc.ondatachannel?.({ channel: guestCh });
    hostCh.onopen?.();
    guestCh.onopen?.();
    await new Promise((r) => setTimeout(r, 20));
    hostCh.deliverAll();
    await new Promise((r) => setTimeout(r, 20));
    guestCh.deliverAll(); // 'ready' reaches host -> peer becomes Connected!
    expect(guestInputHandler).not.toBeNull();
    expect(guestSimClient.map?.pathCount).toBe(0);

    // 1. Guest places a path while packets are held in transit (simulating 300 ms latency!).
    //    Path MUST appear on Guest at 0 ms BEFORE host receives anything!
    guestInputHandler!({ type: 'command', command: { type: 'placePath', x: 6, y: 6 } });
    expect(guestSimClient.map?.pathCount).toBe(1);
    expect(guestOptimisticAudio).toEqual(['build']);
    expect(guestRoom.pendingOptimisticCount).toBe(1);
    expect(hostSim.world.map.isWalkable(hostSim.world.map.index(6, 6))).toBe(false);

    // 2. Advance clock by ONLY 5 ms (well below BASE_VIEW_MS = 55 ms!) and deliver guest command to host.
    //    Host MUST flush the map delta IMMEDIATELY without waiting for BASE_VIEW_MS!
    now += 5;
    guestCh.deliverAll();
    await new Promise((r) => setTimeout(r, 25));
    expect(hostSim.world.map.isWalkable(hostSim.world.map.index(6, 6))).toBe(true);
    const flushedFrames = hostCh.outbox.filter((m) => m instanceof ArrayBuffer);
    expect(flushedFrames.length).toBeGreaterThan(0);

    // Deliver host reply + flushed ViewUpdate back to guest -> reconciles to 0 pending optimistic with 1 path!
    hostCh.deliverAll();
    await new Promise((r) => setTimeout(r, 25));
    expect(guestRoom.pendingOptimisticCount).toBe(0);
    expect(guestSimClient.map?.pathCount).toBe(1);

    // 3. Out-of-cash refusal rollback test: host quietly drains cash to 0, guest places a path (0 ms optimistic!),
    //    host refuses -> guest immediately rolls back to 1 path and receives refusal feedback!
    hostSim.world.economy.cash = 0;
    guestInputHandler!({ type: 'command', command: { type: 'placePath', x: 7, y: 6 } });
    expect(guestSimClient.map?.pathCount).toBe(2);
    expect(guestRoom.pendingOptimisticCount).toBe(1);

    now += 5;
    guestCh.deliverAll();
    await new Promise((r) => setTimeout(r, 25));
    hostCh.deliverAll();
    await new Promise((r) => setTimeout(r, 25));

    expect(guestRoom.pendingOptimisticCount).toBe(0);
    expect(guestSimClient.map?.pathCount).toBe(1);
    expect(guestFeedbacks.some((f) => f.command === 'placePath' && f.code !== 0)).toBe(true);

    hostRoom.leave();
    guestRoom.leave();
    nowSpy.mockRestore();
  });

  it('syncs scenario metadata, objective, restrictions, research, zoo state, and win transition to guest Replica', () => {
    const emerald = findScenario('emerald-lakefront')!;
    expect(emerald).toBeDefined();
    const sim = new Simulation({
      seed: emerald.seed,
      width: emerald.mapWidth,
      height: emerald.mapHeight,
    });
    prepareScenarioPark(sim.world, emerald);
    // Add explicit scenario restrictions and a Zoo barrier to confirm full fidelity across Replica.
    sim.world.scenario.restrictions = {
      ...sim.world.scenario.restrictions,
      forbidTreeRemoval: true,
      forbidLandscaping: true,
      maxConstructionHeight: 14,
      forbidMarketing: true,
      forbiddenRideTypeIds: [RideType.MerryGoRound],
    };
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 38, y: 38, edge: 0, barrierId: BarrierId.Glass },
    });
    sim.applyPendingCommands();

    const snap = createSnapshot({
      guests: 32,
      staff: 16,
      vehicles: 32,
      litter: 32,
      mapTiles: emerald.mapWidth * emerald.mapHeight,
    });
    let rev = 0;
    const capture = () => {
      writeSnapshot(sim.world, snap);
      snap.revision = ++rev;
      const map: MapMessage = {
        type: 'map',
        ...extractMapData(sim.world.map),
        entranceX: sim.world.park.entranceX,
        entranceY: sim.world.park.entranceY,
      };
      return captureView(map, snap, {
        name: emerald.name,
        scenarioId: emerald.id,
        paused: false,
        parkEpoch: 1,
      });
    };

    const replica = new Replica();
    const first = capture();
    const applied1 = replica.apply(diffView(1, null, first));
    expect(applied1).not.toBeNull();
    expect(applied1?.status).toMatchObject({
      name: 'Emerald Lakefront',
      scenarioId: 'emerald-lakefront',
      paused: false,
    });
    expect(applied1?.snapshot.scenario.objective).toEqual(emerald.objective);
    expect(applied1?.snapshot.scenario.status).toBe(ScenarioStatus.Active);
    expect(applied1?.snapshot.scenario.restrictions).toMatchObject({
      forbidTreeRemoval: true,
      forbidLandscaping: true,
      maxConstructionHeight: 14,
      forbidMarketing: true,
      forbiddenRideTypeIds: [RideType.MerryGoRound],
    });
    expect(applied1?.snapshot.scenario.zooEnabled).toBe(true);
    expect(applied1?.snapshot.zoo).toBeDefined();
    expect(applied1?.snapshot.research.inventionCount).toBe(sim.world.research.inventions.length);
    expect(applied1?.snapshot.research.inventionCount).toBeGreaterThanOrEqual(
      emerald.inventions.length,
    );
    for (const id of emerald.availableItemIds) {
      if (id < applied1!.snapshot.research.unlockedRides.length) {
        expect(applied1!.snapshot.research.unlockedRides[id]).toBe(1);
      }
    }
    expect(applied1?.snapshot.park.rides).toBeGreaterThan(0);

    // Mutate scenario status in-place on the SAME pooled Snapshot object (simulating worker pool recycling)
    // and verify captureView isolation ensures diffView still detects and syncs the Won transition!
    sim.world.scenario.status = ScenarioStatus.Won;
    const second = capture();
    const update2 = diffView(2, first, second);
    expect(update2.snapshot.scenario?.status).toBe(ScenarioStatus.Won);
    const applied2 = replica.apply(update2);
    expect(applied2?.snapshot.scenario.status).toBe(ScenarioStatus.Won);
  });

  it('forces a clean base=0 full baseline sync when host switches to a differently sized park and clears stale optimistic entries', async () => {
    class LinkedChannel {
      readyState: RTCDataChannelState = 'open';
      binaryType: BinaryType = 'arraybuffer';
      bufferedAmount = 0;
      bufferedAmountLowThreshold = 0;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onbufferedamountlow: (() => void) | null = null;
      peer: LinkedChannel | null = null;
      outbox: unknown[] = [];
      constructor(public readonly label: string) {}
      send(data: unknown): void {
        this.outbox.push(data);
      }
      deliverAll(): number {
        const batch = this.outbox.splice(0);
        for (const msg of batch) this.peer?.onmessage?.({ data: msg });
        return batch.length;
      }
      close(): void {
        this.readyState = 'closed';
      }
    }

    class LinkedPC {
      connectionState: RTCPeerConnectionState = 'connected';
      sctp = { maxMessageSize: 16 * 1024 };
      onconnectionstatechange: (() => void) | null = null;
      ondatachannel: ((event: { channel: LinkedChannel }) => void) | null = null;
      channel: LinkedChannel | null = null;
      createDataChannel(label: string): LinkedChannel {
        this.channel = new LinkedChannel(label);
        return this.channel;
      }
      async setRemoteDescription(): Promise<void> {}
      close(): void {
        this.connectionState = 'closed';
      }
    }

    const makeWorld = (width: number, height: number, seed: number) => {
      const sim = new Simulation({ seed, width, height });
      sim.world.map.fillFlat(4);
      sim.world.map.ownership.fill(OWNED);
      sim.world.map.waterLevel.fill(0);
      sim.world.economy.cash = 250_000;
      const snap = createSnapshot({
        guests: 0,
        staff: 0,
        vehicles: 0,
        litter: 0,
        mapTiles: width * height,
      });
      return { sim, snap };
    };

    let active = makeWorld(16, 16, 10);
    let currentGame = { name: 'Small Park', scenarioId: 'small', paused: false, parkEpoch: 1 };
    let hostRev = 0;
    let visualEpoch = 1;

    const publishHost = () => {
      writeSnapshot(active.sim.world, active.snap);
      active.snap.revision = ++hostRev;
      active.snap.visualEpoch = visualEpoch;
      hostSimClient.map = {
        type: 'map',
        ...extractMapData(active.sim.world.map),
        entranceX: 0,
        entranceY: 0,
      };
      hostSimClient.latest = active.snap;
      hostSimClient.onSnapshot?.(active.snap);
    };

    const hostSimClient = {
      map: null as MapMessage | null,
      latest: null as typeof active.snap | null,
      isRemote: false,
      remoteUpdateHz: 0,
      onSnapshot: null as ((s: typeof active.snap) => void) | null,
      setSharedPark: vi.fn(),
      enterRemote: vi.fn(),
      leaveRemote: vi.fn(),
      receiveRemoteView: vi.fn(),
      applyOptimisticView: vi.fn(),
      receiveRemoteFeedback: vi.fn(),
      receiveRemotePreview: vi.fn(),
      commandFromPeer: vi.fn(),
      previewFromPeer: vi.fn(),
    } as unknown as SimClient;

    let guestInputHandler:
      ((msg: { type: 'command'; command: Parameters<Simulation['enqueue']>[0] }) => void) | null =
      null;
    const guestReplacedFlags: boolean[] = [];
    const guestParkChanges: Array<{ name: string; scenarioId?: string }> = [];
    const guestSimClient = {
      map: null as MapMessage | null,
      latest: null as typeof active.snap | null,
      isRemote: false,
      remoteUpdateHz: 0,
      onSnapshot: null,
      setSharedPark: vi.fn(),
      enterRemote: (handler: typeof guestInputHandler) => {
        guestInputHandler = handler;
        (guestSimClient as unknown as { isRemote: boolean }).isRemote = true;
      },
      leaveRemote: vi.fn(),
      receiveRemoteView: (s: typeof active.snap, m: MapMessage | null, _g: number, r?: boolean) => {
        guestSimClient.latest = s;
        if (m) guestSimClient.map = m;
        guestReplacedFlags.push(Boolean(r));
      },
      applyOptimisticView: (s: typeof active.snap | null, m: MapMessage | null) => {
        if (s) guestSimClient.latest = s;
        if (m) guestSimClient.map = m;
      },
      receiveRemoteFeedback: vi.fn(),
      receiveRemotePreview: vi.fn(),
      commandFromPeer: vi.fn(),
      previewFromPeer: vi.fn(),
    } as unknown as SimClient;

    const bus = new Map<string, (env: SignalEnvelope) => void>();
    const createSignaling = (opts: SignalingOptions): RoomSignalingLike => {
      bus.set(`${opts.room}:${opts.localId}`, opts.onEnvelope);
      return {
        status: () => ({ onlineRelays: 1, totalRelays: 1, localReady: true }),
        send(to, payload) {
          const env: SignalEnvelope = {
            v: 1,
            id: crypto.randomUUID(),
            room: opts.room,
            from: opts.localId,
            to,
            ts: Date.now(),
            payload,
          };
          bus.get(`${opts.room}:${to}`)?.(env);
          return env;
        },
        close() {
          bus.delete(`${opts.room}:${opts.localId}`);
        },
      };
    };

    let hostPc!: LinkedPC;
    let guestPc!: LinkedPC;
    const hostRoom = new MultiplayerRoom({
      sim: hostSimClient,
      game: () => currentGame,
      enter: () => undefined,
      exit: () => undefined,
      statusChanged: () => undefined,
      setGuestPause: () => undefined,
      notify: () => undefined,
      createSignaling,
      createConnection: () => {
        hostPc = new LinkedPC();
        return hostPc as unknown as RTCPeerConnection;
      },
      gatherSdp: async (_pc, type) =>
        `v=0\r\na=candidate:1 1 udp 1 127.0.0.1 9999 typ host\r\n(${type})`,
    });
    const guestRoom = new MultiplayerRoom({
      sim: guestSimClient,
      game: () => null,
      enter: () => undefined,
      parkChanged: (name, scenarioId) => guestParkChanges.push({ name, scenarioId }),
      exit: () => undefined,
      statusChanged: () => undefined,
      setGuestPause: () => undefined,
      notify: () => undefined,
      createSignaling,
      createConnection: () => {
        guestPc = new LinkedPC();
        return guestPc as unknown as RTCPeerConnection;
      },
      gatherSdp: async (_pc, type) =>
        `v=0\r\na=candidate:1 1 udp 1 127.0.0.1 8888 typ host\r\n(${type})`,
    });

    const nowSpy = vi.spyOn(performance, 'now');
    let now = 5_000;
    nowSpy.mockImplementation(() => now);

    publishHost();
    hostRoom.host();
    const joinPromise = guestRoom.joinRoom(hostRoom.roomCode!);
    await new Promise((r) => setTimeout(r, 10));
    await joinPromise;

    const hostCh = hostPc.channel!;
    const guestCh = new LinkedChannel(hostCh.label);
    hostCh.peer = guestCh;
    guestCh.peer = hostCh;
    guestPc.ondatachannel?.({ channel: guestCh });
    hostCh.onopen?.();
    guestCh.onopen?.();
    await new Promise((r) => setTimeout(r, 20));
    hostCh.deliverAll();
    await new Promise((r) => setTimeout(r, 20));
    guestCh.deliverAll();

    expect(guestSimClient.map?.width).toBe(16);
    expect(guestSimClient.map?.height).toBe(16);
    expect(guestRoom.parkName).toBe('Small Park');

    // Guest queues an unconfirmed optimistic path on the old 16x16 map before host switches parks.
    guestInputHandler!({ type: 'command', command: { type: 'placePath', x: 8, y: 8 } });
    expect(guestRoom.pendingOptimisticCount).toBe(1);

    // Host switches to a DIFFERENTLY SIZED park (24x20 Emerald Lakefront-style scenario) WITHOUT leaving room!
    now += 10;
    active = makeWorld(24, 20, 99);
    active.sim.world.economy.cash = 4_500_000;
    visualEpoch++;
    currentGame = {
      name: 'Emerald Lakefront',
      scenarioId: 'emerald-lakefront',
      paused: false,
      parkEpoch: 2,
    };
    hostSimClient.latest = null;
    hostRoom.notifyParkChanged();
    publishHost();
    await new Promise((r) => setTimeout(r, 25));

    // Deliver the full baseline update to Guest -> must cleanly swap maps with ZERO delta mismatch errors!
    hostCh.deliverAll();
    await new Promise((r) => setTimeout(r, 25));

    expect(guestRoom.guestStatus).toBe('Connected');
    expect(guestRoom.pendingOptimisticCount).toBe(0);
    expect(guestSimClient.map?.width).toBe(24);
    expect(guestSimClient.map?.height).toBe(20);
    expect(guestSimClient.latest?.park.cash).toBe(4_500_000);
    expect(guestRoom.parkName).toBe('Emerald Lakefront');
    expect(guestParkChanges).toEqual([
      { name: 'Emerald Lakefront', scenarioId: 'emerald-lakefront' },
    ]);
    expect(guestReplacedFlags.at(-1)).toBe(true);

    hostRoom.leave();
    guestRoom.leave();
    nowSpy.mockRestore();
  });
});
