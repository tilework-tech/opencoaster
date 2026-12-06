import type { Command } from '../sim/core/commands';
import { FeedbackDomain } from '../sim/core/feedback';
import { RideResult } from '../sim/rides/ride-results';
import type { CommandFeedback } from '../sim/core/feedback';
import type { GameInput, PreviewReply } from '../worker/protocol';
import type { SimClient } from '../worker/sim-client';
import { PlayerRequests, readInput, record } from './commands';
import {
  CHANNEL_LABEL,
  MULTIPLAYER_BUILD,
  MULTIPLAYER_PROTOCOL,
  gatherLocalSdp,
  localSignal,
  newConnection,
  readSignal,
} from './connection';
import { FrameReceiver, frameUpdate, MAX_FRAME } from './frames';
import { decode, encode } from './serialization';
import {
  CompositeSignaling,
  buildJoinLink,
  generateRoomCode,
  normalizeRoomCode,
} from './signaling';
import type { SignalEnvelope, SignalingOptions, SignalingStatus } from './signaling';
import { isOptimisticCommand } from './optimistic';
import { captureView, diffView, isParkReplaced, Replica } from './view';
import type { ParkStatus, ViewUpdate } from './view';

const PEER_SLOTS = [2, 3, 4] as const;
const FALLBACK_PULSE_MS = 100;
export const BASE_VIEW_MS = 55;
export const MAX_VIEW_MS = 250;
const HEARTBEAT_MS = 1_500;
const SLOW_MS = 8_000;
const DEAD_MS = 30_000;
const INVITE_MS = 300_000;
const AUTO_INVITE_MS = 45_000;
const JOIN_HELLO_INTERVAL_MS = 1_200;
const JOIN_TIMEOUT_MS = 20_000;
const HIGH_WATER = 192 * 1024;
const BACKPRESSURE_WATER = 48 * 1024;
const LOW_WATER = 16 * 1024;
const BURST = 96_000;
const BYTES_PER_MS = 320;
const SEND_QUEUE = 8;
const COMMAND_TIMEOUT_MS = 5_000;

export type ConnectionStatus =
  'Invited' | 'Connecting' | 'Syncing' | 'Connected' | 'Reconnecting' | 'Disconnected';

export interface Player {
  slot: number;
  status: ConnectionStatus;
  rttMs?: number;
}

interface Link {
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  status: ConnectionStatus;
  lastHeard: number;
  heartbeat: number;
  rttMs: number | null;
}

interface Batch {
  kind: 'view' | 'preview';
  frames: ArrayBuffer[];
  index: number;
}

interface HostPeer extends Link {
  slot: number;
  ticket: string;
  remoteClientId: string | null;
  cachedOfferSdp: string | null;
  requests: PlayerRequests;
  previous: ReturnType<typeof captureView> | null;
  revision: number;
  nextView: number;
  viewMs: number;
  encoding: boolean;
  baseline: boolean;
  parkReplaced: boolean;
  queue: Batch[];
  budget: number;
  refilled: number;
  ackedRequestId: number;
  lastSentAckedRequestId: number;
  pendingAcks: Array<{ id: number; afterRevision: number }>;
  urgentFlush: boolean;
}

type Bulk = ViewUpdate | { type: 'preview'; reply: PreviewReply };

interface GuestLink extends Link {
  replica: Replica;
  frames: FrameReceiver<Bulk>;
  slot: number;
  receivedBaseline: boolean;
  queuedFrames: number;
  receiveChain: Promise<void>;
  pending: Map<number, { command: Command; expires: number }>;
}

export interface RoomSignalingLike {
  status(): SignalingStatus;
  send(to: string, payload: SignalEnvelope['payload']): SignalEnvelope;
  close(): void;
}

export interface RoomOptions {
  sim: SimClient;
  game: () => ParkStatus | null;
  enter: (name: string, scenarioId?: string) => void;
  parkChanged?: (name: string, scenarioId?: string) => void;
  exit: () => void;
  statusChanged: () => void;
  setGuestPause: (paused: boolean) => void;
  notify: (text: string) => void;
  createSignaling?: (options: SignalingOptions) => RoomSignalingLike;
  createConnection?: () => RTCPeerConnection;
  gatherSdp?: (pc: RTCPeerConnection, type: 'offer' | 'answer') => Promise<string>;
}

function openChannel(link: Link): RTCDataChannel | null {
  const channel = link.channel;
  return channel?.readyState === 'open' && link.pc.connectionState !== 'disconnected'
    ? channel
    : null;
}

function frameLimit(link: Link): number {
  return Math.min(link.pc.sctp?.maxMessageSize || MAX_FRAME, MAX_FRAME);
}

function send(link: HostPeer | GuestLink, payload: unknown): boolean {
  const channel = openChannel(link);
  if (!channel || channel.bufferedAmount >= HIGH_WATER) return false;
  const message = encode(payload);
  const bytes = new TextEncoder().encode(message).byteLength;
  if (bytes > frameLimit(link) || ('budget' in link && bytes > link.budget)) return false;
  try {
    channel.send(message);
    if ('budget' in link) link.budget -= bytes;
    return true;
  } catch {
    return false;
  }
}

function close(link: Link): void {
  link.channel?.close();
  link.pc.close();
}

export class MultiplayerRoom {
  private peers = new Map<number, HostPeer>();
  private guest: GuestLink | null = null;
  private roster: Player[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private requestId = 0;
  private mode: 'idle' | 'host' | 'guest' = 'idle';
  private roomCodeValue: string | null = null;
  private remoteParkName: string | null = null;
  private signaling: RoomSignalingLike | null = null;
  private signalingState: SignalingStatus | null = null;
  private guestHelloTimer: ReturnType<typeof setInterval> | undefined;
  private guestJoinTimeout: ReturnType<typeof setTimeout> | undefined;
  private guestJoinSettle: {
    resolve: () => void;
    reject: (error: Error) => void;
    clientId: string;
    answered: boolean;
  } | null = null;
  private hostSendTimes: number[] = [];

  constructor(private readonly options: RoomOptions) {}

  get role() {
    return this.mode;
  }

  get roomCode(): string | null {
    return this.roomCodeValue;
  }

  get parkName(): string | null {
    if (this.mode === 'host') return this.options.game()?.name ?? null;
    if (this.mode === 'guest') return this.remoteParkName;
    return null;
  }

  get joinLink(): string | null {
    return this.roomCodeValue ? buildJoinLink(this.roomCodeValue) : null;
  }

  get signalingStatus(): SignalingStatus | null {
    return this.signalingState;
  }

  get canInvite(): boolean {
    return this.mode === 'host' && this.peers.size < PEER_SLOTS.length;
  }

  get players(): Player[] {
    if (this.mode === 'host') {
      return [
        { slot: 1, status: 'Connected' },
        ...[...this.peers.values()].map(({ slot, status, rttMs }) => ({
          slot,
          status,
          rttMs: rttMs ?? undefined,
        })),
      ];
    }
    if (!this.guest) return [];
    return this.roster.map((player) =>
      player.slot === 1
        ? { slot: 1, status: this.guest!.status, rttMs: this.guest!.rttMs ?? undefined }
        : player,
    );
  }

  get guestStatus(): ConnectionStatus | null {
    return this.guest?.status ?? null;
  }

  get pendingOptimisticCount(): number {
    return this.guest?.replica.pendingOptimisticCount ?? 0;
  }

  get mySlot(): number {
    return this.mode === 'host' ? 1 : (this.guest?.slot ?? 0);
  }

  get pingMs(): number | null {
    if (this.mode === 'guest') return this.guest?.rttMs ?? null;
    if (this.mode === 'host') {
      let sum = 0;
      let count = 0;
      for (const peer of this.peers.values()) {
        if (peer.status === 'Connected' && peer.rttMs !== null) {
          sum += peer.rttMs;
          count++;
        }
      }
      return count > 0 ? Math.round(sum / count) : null;
    }
    return null;
  }

  get syncHz(): number {
    if (this.mode === 'guest') return this.options.sim.remoteUpdateHz;
    if (this.mode === 'host') {
      const now = performance.now();
      while (this.hostSendTimes.length > 0 && now - this.hostSendTimes[0]! > 1_500) {
        this.hostSendTimes.shift();
      }
      if (this.hostSendTimes.length < 2) return 0;
      const span = this.hostSendTimes[this.hostSendTimes.length - 1]! - this.hostSendTimes[0]!;
      return span > 0 ? ((this.hostSendTimes.length - 1) * 1_000) / span : 0;
    }
    return 0;
  }

  host(): void {
    if (this.mode !== 'idle' || !this.options.game())
      throw new Error('Start or load a park before hosting.');
    this.mode = 'host';
    this.roomCodeValue = generateRoomCode();
    this.hostSendTimes.length = 0;
    this.options.sim.setSharedPark(true);
    this.options.sim.onSnapshot = () => this.onHostSnapshot();
    this.openSignaling(this.roomCodeValue, 'host', (envelope) => this.onHostSignal(envelope));
    this.startTimer();
    this.options.statusChanged();
  }

  /**
   * Drives host peer sync immediately on incoming Web Worker snapshots so background browser
   * tabs (where `setInterval` is throttled to 1 Hz) continue streaming at full 15-20 Hz.
   */
  onHostSnapshot(): void {
    if (this.mode !== 'host' || this.peers.size === 0) return;
    this.syncHostPeers(performance.now());
  }

  /**
   * Forces a clean full baseline sync (`base = 0`, full map + snapshot) to all connected peers
   * when the host loads a saved park or switches to another scenario without closing the room.
   */
  notifyParkChanged(): void {
    if (this.mode !== 'host') return;
    const now = performance.now();
    for (const peer of this.peers.values()) {
      peer.baseline = true;
      peer.parkReplaced = true;
      peer.pendingAcks.length = 0;
      peer.urgentFlush = true;
      peer.queue = peer.queue.filter((batch) => batch.index > 0);
    }
    this.options.statusChanged();
    this.syncHostPeers(now);
  }

  /** Manual SDP fallback: generates a one-time base64 invite code for offline/restricted networks. */
  async invite(): Promise<string> {
    const peer = this.allocateHostPeer(null);
    try {
      this.options.statusChanged();
      return await localSignal(peer.pc, 'offer', peer.ticket);
    } catch (error) {
      this.dropHostPeer(peer);
      throw error;
    }
  }

  async accept(code: string): Promise<void> {
    const answer = readSignal(code, 'answer');
    const peer = [...this.peers.values()].find((slot) => slot.ticket === answer.ticket);
    if (!peer || peer.status !== 'Invited')
      throw new Error('This answer needs its own pending invite.');
    this.setStatus(peer, 'Connecting');
    peer.lastHeard = performance.now();
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
    } catch (error) {
      this.dropHostPeer(peer);
      throw error;
    }
  }

  cancelInvite(): void {
    for (const peer of this.peers.values()) {
      if (peer.status === 'Invited' && peer.remoteClientId === null) this.dropHostPeer(peer);
    }
  }

  /**
   * Automatic room-code join: exchanges WebRTC offer/answer over BroadcastChannel + public WSS
   * relays (or `VITE_SIGNALING_URL`) with zero copy-paste.
   */
  async joinRoom(rawCode: string): Promise<void> {
    if (this.mode === 'host' || (this.guest && this.guest.status !== 'Disconnected')) {
      throw new Error('Leave the current connection before joining again.');
    }
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      throw new Error('Enter a valid 6-character room code (e.g. XK7P2M).');
    }
    const pc = this.makeConnection();
    const guest = this.createGuestLink(pc);
    const clientId = crypto.randomUUID();
    this.mode = 'guest';
    this.roomCodeValue = code;
    this.roster = [{ slot: 1, status: 'Connecting' }];
    this.guest = guest;
    this.requestId = 0;
    pc.onconnectionstatechange = () => this.changed(guest);
    pc.ondatachannel = ({ channel }) => {
      if (channel.label !== CHANNEL_LABEL || guest.channel) channel.close();
      else this.attach(guest, channel, (data) => this.fromHost(guest, data));
    };
    this.startTimer();
    this.options.statusChanged();

    return new Promise<void>((resolve, reject) => {
      this.guestJoinSettle = { resolve, reject, clientId, answered: false };
      const sendHello = () => {
        if (!this.signaling || this.guest !== guest || this.guestJoinSettle?.answered) return;
        this.signaling.send('host', {
          kind: 'hello',
          protocol: MULTIPLAYER_PROTOCOL,
          build: MULTIPLAYER_BUILD,
        });
      };

      this.openSignaling(
        code,
        clientId,
        (envelope) => void this.onGuestSignal(guest, envelope),
        () => {
          // Whenever a new relay comes online, immediately nudge the host.
          sendHello();
        },
      );

      sendHello();
      this.guestHelloTimer = setInterval(sendHello, JOIN_HELLO_INTERVAL_MS);
      this.guestJoinTimeout = setTimeout(() => {
        if (!this.guestJoinSettle || this.guest !== guest) return;
        const err = new Error(
          `Room ${code} did not respond. Check the code or make sure the host is still open.`,
        );
        this.clearGuestJoinTimers();
        this.closeSignaling();
        const settle = this.guestJoinSettle;
        this.guestJoinSettle = null;
        this.disconnectGuest(guest, err.message);
        settle.reject(err);
      }, JOIN_TIMEOUT_MS);
    });
  }

  /** Manual SDP fallback: accepts a base64 offer code and returns a base64 answer code. */
  async join(code: string): Promise<string> {
    if (this.mode === 'host' || (this.guest && this.guest.status !== 'Disconnected')) {
      throw new Error('Leave the current connection before joining again.');
    }
    const invite = readSignal(code, 'offer');
    const pc = this.makeConnection();
    const guest = this.createGuestLink(pc);
    this.mode = 'guest';
    this.roomCodeValue = null;
    this.roster = [{ slot: 1, status: 'Connecting' }];
    this.guest = guest;
    this.requestId = 0;
    pc.onconnectionstatechange = () => this.changed(guest);
    pc.ondatachannel = ({ channel }) => {
      if (channel.label !== CHANNEL_LABEL || guest.channel) channel.close();
      else this.attach(guest, channel, (data) => this.fromHost(guest, data));
    };
    this.startTimer();
    this.options.statusChanged();
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: invite.sdp });
      return await localSignal(pc, 'answer', invite.ticket);
    } catch (error) {
      this.disconnectGuest(guest, 'Could not connect. Ask the host for a fresh invite.');
      throw error;
    }
  }

  leave(): void {
    if (this.mode === 'idle') return;
    if (this.mode === 'host') {
      this.options.sim.setSharedPark(false);
      this.options.sim.onSnapshot = null;
    }
    this.clearGuestJoinTimers();
    if (this.guestJoinSettle) {
      this.guestJoinSettle.reject(new Error('Connection cancelled.'));
      this.guestJoinSettle = null;
    }
    this.closeSignaling();
    const guest = this.guest;
    this.guest = null;
    this.mode = 'idle';
    this.roomCodeValue = null;
    this.remoteParkName = null;
    this.roster = [];
    this.hostSendTimes.length = 0;
    clearInterval(this.timer);
    this.timer = undefined;
    if (guest) {
      const announced = send(guest, { type: 'leave' });
      if (announced) setTimeout(() => close(guest), 100);
      else close(guest);
      if (this.options.sim.isRemote) {
        this.options.sim.leaveRemote();
        this.options.exit();
      }
    }
    for (const peer of [...this.peers.values()]) {
      const announced = send(peer, { type: 'leave' });
      if (announced) setTimeout(() => close(peer), 100);
      else close(peer);
    }
    this.peers.clear();
    this.options.statusChanged();
  }

  private makeConnection(): RTCPeerConnection {
    return this.options.createConnection ? this.options.createConnection() : newConnection();
  }

  private gatherSdp(pc: RTCPeerConnection, type: 'offer' | 'answer'): Promise<string> {
    return this.options.gatherSdp ? this.options.gatherSdp(pc, type) : gatherLocalSdp(pc, type);
  }

  private createGuestLink(pc: RTCPeerConnection): GuestLink {
    return {
      pc,
      channel: null,
      status: 'Connecting',
      lastHeard: performance.now(),
      heartbeat: -Infinity,
      rttMs: null,
      replica: new Replica(),
      frames: new FrameReceiver<Bulk>(),
      slot: 0,
      receivedBaseline: false,
      queuedFrames: 0,
      receiveChain: Promise.resolve(),
      pending: new Map(),
    };
  }

  private allocateHostPeer(remoteClientId: string | null): HostPeer {
    const slot = PEER_SLOTS.find((candidate) => !this.peers.has(candidate));
    if (!slot || !this.canInvite) throw new Error('The room is full.');
    const pc = this.makeConnection();
    const now = performance.now();
    const peer: HostPeer = {
      pc,
      slot,
      ticket: crypto.randomUUID(),
      remoteClientId,
      cachedOfferSdp: null,
      channel: null,
      status: 'Invited',
      lastHeard: now,
      heartbeat: -Infinity,
      rttMs: null,
      requests: new PlayerRequests(),
      previous: null,
      revision: 0,
      nextView: 0,
      viewMs: BASE_VIEW_MS,
      encoding: false,
      baseline: true,
      parkReplaced: false,
      queue: [],
      budget: BURST,
      refilled: now,
      ackedRequestId: 0,
      lastSentAckedRequestId: 0,
      pendingAcks: [],
      urgentFlush: false,
    };
    this.peers.set(slot, peer);
    pc.onconnectionstatechange = () => this.changed(peer);
    pc.ondatachannel = ({ channel }) => channel.close();
    this.attach(peer, pc.createDataChannel(CHANNEL_LABEL), (data) => this.fromGuest(peer, data));
    return peer;
  }

  private openSignaling(
    room: string,
    localId: string,
    onEnvelope: (envelope: SignalEnvelope) => void,
    onConnected?: () => void,
  ): void {
    this.closeSignaling();
    const opts: SignalingOptions = {
      room,
      localId,
      onEnvelope,
      onStatusChange: (status) => {
        this.signalingState = status;
        if (status.onlineRelays > 0 || status.localReady) onConnected?.();
        this.options.statusChanged();
      },
    };
    this.signaling = this.options.createSignaling
      ? this.options.createSignaling(opts)
      : new CompositeSignaling(opts);
    this.signalingState = this.signaling.status();
  }

  private closeSignaling(): void {
    this.signaling?.close();
    this.signaling = null;
    this.signalingState = null;
  }

  private clearGuestJoinTimers(): void {
    clearInterval(this.guestHelloTimer);
    clearTimeout(this.guestJoinTimeout);
    this.guestHelloTimer = undefined;
    this.guestJoinTimeout = undefined;
  }

  private onHostSignal(envelope: SignalEnvelope): void {
    if (this.mode !== 'host' || !this.signaling) return;
    const { payload, from } = envelope;
    if (payload.kind === 'hello') {
      if (payload.protocol !== MULTIPLAYER_PROTOCOL || payload.build !== MULTIPLAYER_BUILD) {
        this.signaling.send(from, {
          kind: 'error',
          reason: 'build-mismatch',
          message: 'The two games use different builds. Reload both pages and try again.',
        });
        return;
      }
      const existing = [...this.peers.values()].find((p) => p.remoteClientId === from);
      if (existing) {
        existing.lastHeard = performance.now();
        if (existing.status === 'Invited' && existing.cachedOfferSdp) {
          this.signaling.send(from, {
            kind: 'offer',
            protocol: MULTIPLAYER_PROTOCOL,
            build: MULTIPLAYER_BUILD,
            ticket: existing.ticket,
            sdp: existing.cachedOfferSdp,
          });
        }
        return;
      }
      if (!this.canInvite) {
        this.signaling.send(from, {
          kind: 'error',
          reason: 'room-full',
          message: 'This room is full (up to 4 players).',
        });
        return;
      }
      let peer: HostPeer;
      try {
        peer = this.allocateHostPeer(from);
      } catch {
        return;
      }
      this.options.statusChanged();
      void this.gatherSdp(peer.pc, 'offer')
        .then((sdp) => {
          if (!this.live(peer) || !this.signaling) return;
          peer.cachedOfferSdp = sdp;
          this.signaling.send(from, {
            kind: 'offer',
            protocol: MULTIPLAYER_PROTOCOL,
            build: MULTIPLAYER_BUILD,
            ticket: peer.ticket,
            sdp,
          });
        })
        .catch(() => {
          this.dropHostPeer(peer);
        });
      return;
    }

    if (payload.kind === 'answer') {
      if (payload.protocol !== MULTIPLAYER_PROTOCOL || payload.build !== MULTIPLAYER_BUILD) return;
      const peer = [...this.peers.values()].find(
        (slot) => slot.ticket === payload.ticket && slot.remoteClientId === from,
      );
      if (!peer || peer.status !== 'Invited') return;
      this.setStatus(peer, 'Connecting');
      peer.lastHeard = performance.now();
      void peer.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp }).catch(() => {
        this.dropHostPeer(peer);
      });
    }
  }

  private async onGuestSignal(guest: GuestLink, envelope: SignalEnvelope): Promise<void> {
    if (this.guest !== guest || !this.live(guest)) return;
    const { payload } = envelope;
    if (payload.kind === 'error') {
      this.clearGuestJoinTimers();
      this.closeSignaling();
      const settle = this.guestJoinSettle;
      this.guestJoinSettle = null;
      this.disconnectGuest(guest, payload.message);
      settle?.reject(new Error(payload.message));
      return;
    }
    if (payload.kind !== 'offer') return;
    if (this.guestJoinSettle?.answered) return;
    if (payload.protocol !== MULTIPLAYER_PROTOCOL || payload.build !== MULTIPLAYER_BUILD) {
      const msg = 'The two games use different builds. Reload both pages and try again.';
      this.clearGuestJoinTimers();
      this.closeSignaling();
      const settle = this.guestJoinSettle;
      this.guestJoinSettle = null;
      this.disconnectGuest(guest, msg);
      settle?.reject(new Error(msg));
      return;
    }
    if (this.guestJoinSettle) this.guestJoinSettle.answered = true;
    clearInterval(this.guestHelloTimer);
    this.guestHelloTimer = undefined;
    guest.lastHeard = performance.now();
    try {
      await guest.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
      const sdp = await this.gatherSdp(guest.pc, 'answer');
      if (this.guest !== guest || !this.live(guest)) return;
      this.signaling?.send('host', {
        kind: 'answer',
        protocol: MULTIPLAYER_PROTOCOL,
        build: MULTIPLAYER_BUILD,
        ticket: payload.ticket,
        sdp,
      });
      this.clearGuestJoinTimers();
      const settle = this.guestJoinSettle;
      this.guestJoinSettle = null;
      settle?.resolve();
    } catch (error) {
      const err =
        error instanceof Error
          ? error
          : new Error('Could not complete the WebRTC handshake with the host.');
      this.clearGuestJoinTimers();
      this.closeSignaling();
      const settle = this.guestJoinSettle;
      this.guestJoinSettle = null;
      this.disconnectGuest(guest, err.message);
      settle?.reject(err);
    }
  }

  private startTimer(): void {
    this.timer ??= setInterval(() => this.pulse(), FALLBACK_PULSE_MS);
  }

  private attach(
    link: HostPeer | GuestLink,
    channel: RTCDataChannel,
    receive: (data: unknown) => void,
  ) {
    link.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW_WATER;
    channel.onopen = () => {
      if (!this.live(link)) return;
      link.lastHeard = performance.now();
      this.setStatus(link, 'Syncing');
      if ('ticket' in link) {
        // Trigger immediate initial baseline send instead of waiting for setInterval.
        this.syncHostPeers(performance.now());
      }
    };
    channel.onbufferedamountlow = () => {
      if ('ticket' in link && this.live(link)) {
        const ch = openChannel(link);
        if (ch) this.drain(link, ch, performance.now());
      }
    };
    channel.onclose = () => {
      if ('ticket' in link) this.dropHostPeer(link);
      else this.disconnectGuest(link);
    };
    channel.onmessage = ({ data }) => {
      if (this.live(link)) receive(data);
    };
  }

  private changed(link: HostPeer | GuestLink): void {
    if (!this.live(link)) return;
    const state = link.pc.connectionState;
    if (state === 'failed' || state === 'closed') {
      if ('ticket' in link) this.dropHostPeer(link);
      else this.disconnectGuest(link);
    } else if (state === 'disconnected') this.setStatus(link, 'Reconnecting');
  }

  private setStatus(link: Link, status: ConnectionStatus): void {
    if (link.status === status) return;
    link.status = status;
    this.options.statusChanged();
  }

  private live(link: HostPeer | GuestLink): boolean {
    return 'ticket' in link
      ? this.peers.get(link.slot) === link
      : this.guest === link && link.status !== 'Disconnected';
  }

  private dropHostPeer(peer: HostPeer): void {
    if (!this.live(peer)) return;
    this.peers.delete(peer.slot);
    close(peer);
    this.options.statusChanged();
  }

  private disconnectGuest(
    guest: GuestLink,
    text = 'Disconnected. Re-enter the room code or ask the host for a fresh invite.',
  ): void {
    if (!this.live(guest)) return;
    this.clearGuestJoinTimers();
    this.closeSignaling();
    this.setStatus(guest, 'Disconnected');
    close(guest);
    for (const { command } of guest.pending.values()) this.rejectCommand(command);
    guest.pending.clear();
    guest.replica.clearOptimistic();
    this.options.notify(text);
  }

  private fromGuest(peer: HostPeer, data: unknown): void {
    if (typeof data !== 'string' || data.length > frameLimit(peer)) return;
    let message: unknown;
    try {
      if (new TextEncoder().encode(data).byteLength > frameLimit(peer)) return;
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (!record(message)) return;
    const now = performance.now();
    peer.lastHeard = now;
    if (message.type === 'leave') {
      this.dropHostPeer(peer);
      return;
    }
    if (message.type === 'resync') {
      peer.baseline = true;
      this.syncHostPeers(now);
      return;
    }
    if (message.type === 'pong' && typeof message.t === 'number') {
      const rtt = Math.max(0, Math.round(now - message.t));
      if (rtt < 10_000) {
        peer.rttMs = peer.rttMs === null ? rtt : Math.round(peer.rttMs * 0.7 + rtt * 0.3);
        this.options.statusChanged();
      }
      return;
    }
    if (message.type === 'ping' || message.type === 'ready') {
      if (message.type === 'ready') this.setStatus(peer, 'Connected');
      if (typeof message.t === 'number') {
        send(peer, { type: 'pong', t: message.t });
      }
      return;
    }
    if (message.type !== 'input' || peer.status !== 'Connected') return;
    const kind = record(message.input) && message.input.type === 'command' ? 'command' : 'preview';
    if (!peer.requests.accept(message.id, kind, peer.lastHeard)) {
      if (kind === 'command') send(peer, { type: 'rejected', id: message.id });
      return;
    }
    const input = readInput(message.input);
    if (!input) {
      if (kind === 'command') send(peer, { type: 'rejected', id: message.id });
      return;
    }
    const id = message.id as number;
    if (input.type === 'command') {
      const command = input.command;
      const mutatesWorld = isOptimisticCommand(command);
      this.options.sim.commandFromPeer(command, (feedback) => {
        if (!this.live(peer)) return;
        send(peer, { type: 'result', id, feedback });
        const afterRevision = this.options.sim.latest?.revision ?? 0;
        peer.pendingAcks.push({ id, afterRevision });
        peer.urgentFlush = true;
        if ((!feedback || feedback.code === 0) && mutatesWorld) {
          for (const other of this.peers.values()) {
            if (other !== peer && other.status === 'Connected') other.urgentFlush = true;
          }
        }
      });
    } else {
      this.options.sim.previewFromPeer(input, (reply) => {
        if (!this.live(peer) || send(peer, { type: 'preview', reply })) return;
        void frameUpdate({ type: 'preview', reply }, frameLimit(peer))
          .then((frames) => {
            if (!this.live(peer) || peer.queue.length >= SEND_QUEUE) return;
            peer.queue.push({ kind: 'preview', frames, index: 0 });
            const ch = openChannel(peer);
            if (ch) this.drain(peer, ch, performance.now());
          })
          .catch(() => undefined);
      });
    }
  }

  private fromHost(guest: GuestLink, data: unknown): void {
    if (data instanceof ArrayBuffer) {
      if (guest.queuedFrames >= 64 || data.byteLength > MAX_FRAME) {
        this.disconnectGuest(guest, 'The park sync exceeded its receive limit.');
        return;
      }
      guest.queuedFrames++;
      guest.receiveChain = guest.receiveChain
        .then(async () => {
          if (!this.live(guest)) return;
          const message = await guest.frames.receive(data);
          if (!message || !this.live(guest)) return;
          if ('type' in message) this.options.sim.receiveRemotePreview(message.reply);
          else this.applyView(guest, message);
        })
        .catch(() =>
          this.disconnectGuest(guest, 'The park could not sync. Ask for a fresh invite.'),
        )
        .finally(() => guest.queuedFrames--);
      return;
    }
    if (typeof data !== 'string' || data.length > MAX_FRAME) return;
    try {
      const message = decode<{
        type: string;
        id: number;
        slot: number;
        players: Player[];
        reply: PreviewReply;
        feedback?: CommandFeedback;
        t?: number;
      }>(data);
      const now = performance.now();
      guest.lastHeard = now;
      switch (message.type) {
        case 'state':
          guest.slot = message.slot;
          this.roster = message.players;
          if (typeof message.t === 'number') {
            send(guest, { type: 'pong', t: message.t });
          }
          if (guest.receivedBaseline) this.setStatus(guest, 'Connected');
          this.options.statusChanged();
          break;
        case 'pong':
          if (typeof message.t === 'number') {
            const rtt = Math.max(0, Math.round(now - message.t));
            if (rtt < 10_000) {
              guest.rttMs = guest.rttMs === null ? rtt : Math.round(guest.rttMs * 0.7 + rtt * 0.3);
              this.options.statusChanged();
            }
          }
          break;
        case 'leave':
          this.disconnectGuest(
            guest,
            'The host closed the room. Ask for a fresh room code to rejoin.',
          );
          break;
        case 'preview':
          this.options.sim.receiveRemotePreview(message.reply);
          break;
        case 'result':
        case 'rejected': {
          const pending = guest.pending.get(message.id);
          if (!pending) break;
          guest.pending.delete(message.id);
          const refused =
            message.type === 'rejected' ||
            (message.feedback !== undefined &&
              message.feedback !== null &&
              message.feedback.code !== 0);
          if (refused) {
            const rolledBack = guest.replica.removeOptimistic(message.id);
            if (rolledBack) {
              this.options.sim.applyOptimisticView(rolledBack.snapshot, rolledBack.map);
            }
          }
          if (message.feedback) {
            this.options.sim.receiveRemoteFeedback(message.feedback, pending.command.type);
          } else if (message.type === 'rejected') this.rejectCommand(pending.command);
          break;
        }
      }
    } catch {
      this.disconnectGuest(guest, 'The host sent an invalid message. Ask for a fresh invite.');
    }
  }

  private applyView(guest: GuestLink, update: ViewUpdate): void {
    const view = guest.replica.apply(update);
    if (!view) {
      send(guest, { type: 'resync' });
      return;
    }
    this.remoteParkName = view.status.name;
    let replaced = false;
    if (!guest.receivedBaseline) {
      guest.receivedBaseline = true;
      // Close guest signaling transports once the direct WebRTC DataChannel has synced.
      this.closeSignaling();
      this.options.sim.enterRemote((message: GameInput) => {
        const active = this.guest;
        const id = ++this.requestId;
        if (
          !active ||
          active.status !== 'Connected' ||
          active.pending.size >= 32 ||
          !send(active, { type: 'input', id, input: message })
        ) {
          if (message.type === 'command') {
            // Let the calling tool finish recording its pending state before refusal arrives.
            queueMicrotask(() => this.rejectCommand(message.command));
          }
        } else if (message.type === 'command') {
          const expires = performance.now() + COMMAND_TIMEOUT_MS;
          active.pending.set(id, {
            command: message.command,
            expires,
          });
          const projected = active.replica.addOptimistic(id, message.command, expires);
          if (projected) {
            this.options.sim.applyOptimisticView(
              projected.snapshot,
              projected.map,
              projected.audioCue ?? undefined,
            );
          }
        }
      });
      this.options.enter(view.status.name, view.status.scenarioId);
      send(guest, { type: 'ready', t: Math.round(performance.now()) });
      this.setStatus(guest, 'Connected');
    } else if (view.parkReplaced) {
      replaced = true;
      guest.pending.clear();
      this.options.parkChanged?.(view.status.name, view.status.scenarioId);
      this.options.notify(`Host switched park to ${view.status.name}.`);
      this.options.statusChanged();
    }
    this.options.sim.receiveRemoteView(view.snapshot, view.map, view.guestCount, replaced);
    this.options.setGuestPause(view.status.paused);
  }

  private rejectCommand(command: Command): void {
    if (
      command.type === 'createRide' ||
      command.type === 'placeRideEntrance' ||
      command.type === 'placeRideExit'
    ) {
      this.options.sim.receiveRemoteFeedback(
        {
          seq: 0,
          domain: FeedbackDomain.Ride,
          code: RideResult.Busy,
          subject: command.type === 'createRide' ? -1 : command.rideId,
        },
        command.type,
      );
    }
    this.options.notify('The action was not confirmed by the host.');
  }

  private pulse(): void {
    const now = performance.now();
    const guest = this.guest;
    if (guest && this.live(guest)) {
      for (const [id, pending] of guest.pending) {
        if (now < pending.expires) continue;
        guest.pending.delete(id);
        const rolledBack = guest.replica.removeOptimistic(id);
        if (rolledBack) {
          this.options.sim.applyOptimisticView(rolledBack.snapshot, rolledBack.map);
        }
        this.rejectCommand(pending.command);
      }
      const pruned = guest.replica.pruneExpiredOptimistic(now);
      if (pruned) {
        this.options.sim.applyOptimisticView(pruned.snapshot, pruned.map);
      }
      const waitingForAnswer = guest.channel?.readyState !== 'open' && !guest.receivedBaseline;
      if (now - guest.lastHeard >= (waitingForAnswer ? INVITE_MS : DEAD_MS))
        this.disconnectGuest(guest);
      else if (openChannel(guest)) {
        if (now - guest.lastHeard >= SLOW_MS) this.setStatus(guest, 'Reconnecting');
        if (
          now - guest.heartbeat >= HEARTBEAT_MS &&
          send(guest, {
            type: guest.receivedBaseline ? 'ready' : 'ping',
            t: Math.round(now),
          })
        )
          guest.heartbeat = now;
      }
    }
    if (this.mode !== 'host') return;
    this.syncHostPeers(now);
  }

  private syncHostPeers(now: number): void {
    const game = this.options.game();
    const { map, latest } = this.options.sim;
    let shared: ReturnType<typeof captureView> | undefined;
    for (const peer of this.peers.values()) {
      const age = now - peer.lastHeard;
      const inviteLimit = peer.remoteClientId ? AUTO_INVITE_MS : INVITE_MS;
      if (age >= (peer.status === 'Invited' ? inviteLimit : DEAD_MS)) {
        this.dropHostPeer(peer);
        continue;
      }
      const channel = openChannel(peer);
      if (!channel) continue;
      if (age >= SLOW_MS) this.setStatus(peer, 'Reconnecting');
      if (
        now - peer.heartbeat >= HEARTBEAT_MS &&
        send(peer, {
          type: 'state',
          slot: peer.slot,
          players: this.players,
          t: Math.round(now),
        })
      )
        peer.heartbeat = now;
      this.drain(peer, channel, now);
      if (latest && peer.pendingAcks.length > 0) {
        let promoted = false;
        while (
          peer.pendingAcks.length > 0 &&
          latest.revision > peer.pendingAcks[0]!.afterRevision
        ) {
          const ack = peer.pendingAcks.shift()!;
          if (ack.id > peer.ackedRequestId) {
            peer.ackedRequestId = ack.id;
            promoted = true;
          }
        }
        if (promoted) peer.urgentFlush = true;
      }
      if (game && map && latest && peer.previous) {
        const switched =
          peer.previous.map.width !== map.width ||
          peer.previous.map.height !== map.height ||
          (peer.previous.snapshot.visualEpoch ?? 0) !== (latest.visualEpoch ?? 0) ||
          peer.previous.status.name !== game.name ||
          (peer.previous.status.scenarioId ?? '') !== (game.scenarioId ?? '') ||
          (peer.previous.status.parkEpoch ?? 0) !== (game.parkEpoch ?? 0);
        if (switched) {
          peer.baseline = true;
          peer.parkReplaced = true;
          peer.pendingAcks.length = 0;
          peer.urgentFlush = true;
          peer.queue = peer.queue.filter((batch) => batch.index > 0);
        }
      }
      const canUrgentFlush =
        peer.urgentFlush &&
        channel.bufferedAmount < BACKPRESSURE_WATER &&
        peer.queue.length < SEND_QUEUE;
      if (
        !game ||
        !map ||
        !latest ||
        peer.encoding ||
        peer.queue.some(({ kind }) => kind === 'view') ||
        (now < peer.nextView && !canUrgentFlush)
      )
        continue;
      if (
        !peer.baseline &&
        peer.ackedRequestId <= peer.lastSentAckedRequestId &&
        peer.previous?.map === map &&
        peer.previous.snapshot.revision === latest.revision &&
        peer.previous.status.paused === game.paused &&
        peer.previous.status.name === game.name &&
        (peer.previous.status.scenarioId ?? '') === (game.scenarioId ?? '') &&
        (peer.previous.status.parkEpoch ?? 0) === (game.parkEpoch ?? 0)
      )
        continue;
      shared ??= captureView(map, latest, game);
      if (peer.previous && isParkReplaced(peer.previous, shared)) {
        peer.baseline = true;
        peer.parkReplaced = true;
      }
      this.queueView(peer, channel, shared, now);
    }
  }

  private drain(peer: HostPeer, channel: RTCDataChannel, now: number): void {
    peer.budget = Math.min(BURST, peer.budget + (now - peer.refilled) * BYTES_PER_MS);
    peer.refilled = now;
    while (peer.queue.length && channel.bufferedAmount < HIGH_WATER) {
      const batch = peer.queue[0]!;
      const frame = batch.frames[batch.index]!;
      if (frame.byteLength > peer.budget) return;
      try {
        channel.send(frame);
      } catch {
        return;
      }
      peer.budget -= frame.byteLength;
      if (++batch.index === batch.frames.length) peer.queue.shift();
    }
  }

  private queueView(
    peer: HostPeer,
    channel: RTCDataChannel,
    view: ReturnType<typeof captureView>,
    now: number,
  ): void {
    peer.encoding = true;
    // Adaptive backpressure: step down only when the DataChannel buffer builds up on slow links.
    if (channel.bufferedAmount >= BACKPRESSURE_WATER || peer.queue.length > 0) {
      peer.viewMs = Math.min(MAX_VIEW_MS, Math.round(peer.viewMs * 1.35));
    } else if (channel.bufferedAmount < LOW_WATER && peer.viewMs > BASE_VIEW_MS) {
      peer.viewMs = Math.max(BASE_VIEW_MS, Math.round(peer.viewMs * 0.85));
    }
    peer.nextView = now + peer.viewMs;
    const previous = peer.baseline ? null : peer.previous;
    const parkReplaced = peer.parkReplaced;
    peer.baseline = false;
    peer.parkReplaced = false;
    const ackedRequestId = parkReplaced ? 0 : peer.ackedRequestId;
    peer.lastSentAckedRequestId = peer.ackedRequestId;
    peer.urgentFlush = false;
    const update = diffView(++peer.revision, previous, view, ackedRequestId, parkReplaced);
    this.hostSendTimes.push(now);
    while (this.hostSendTimes.length > 48 && now - this.hostSendTimes[0]! > 1_500) {
      this.hostSendTimes.shift();
    }
    void frameUpdate(update, frameLimit(peer))
      .then((frames) => {
        if (!this.live(peer)) return;
        // Finish the current message, then deliver the park update ahead of queued previews.
        peer.queue.splice(peer.queue[0]?.index ? 1 : 0, 0, { kind: 'view', frames, index: 0 });
        peer.previous = view;
        // Drain immediately without waiting for setInterval (crucial in backgrounded host tabs).
        const ch = openChannel(peer);
        if (ch) this.drain(peer, ch, performance.now());
      })
      .catch((err: unknown) => {
        this.options.notify(err instanceof Error ? err.message : 'Could not send the park.');
        this.dropHostPeer(peer);
      })
      .finally(() => {
        peer.encoding = false;
        if (this.live(peer) && peer.urgentFlush) {
          this.syncHostPeers(performance.now());
        }
      });
  }
}
