import type { Command } from '../sim/core/commands';
import { FeedbackDomain } from '../sim/core/feedback';
import { RideResult } from '../sim/rides/ride-results';
import type { CommandFeedback } from '../sim/core/feedback';
import type { GameInput, PreviewReply } from '../worker/protocol';
import type { SimClient } from '../worker/sim-client';
import { PlayerRequests, readInput, record } from './commands';
import { CHANNEL_LABEL, localSignal, newConnection, readSignal } from './connection';
import { FrameReceiver, frameUpdate, MAX_FRAME } from './frames';
import { decode, encode } from './serialization';
import { captureView, diffView, Replica } from './view';
import type { ViewUpdate } from './view';

const PEER_SLOTS = [2, 3, 4] as const;
const PULSE_MS = 50;
const VIEW_MS = 200;
const HEARTBEAT_MS = 2_000;
const SLOW_MS = 8_000;
const DEAD_MS = 30_000;
const INVITE_MS = 300_000;
const HIGH_WATER = 64 * 1024;
const BURST = 24_000;
const BYTES_PER_MS = 115;
const SEND_QUEUE = 8;
const COMMAND_TIMEOUT_MS = 5_000;

type ConnectionStatus =
  'Invited' | 'Connecting' | 'Syncing' | 'Connected' | 'Reconnecting' | 'Disconnected';
export interface Player {
  slot: number;
  status: ConnectionStatus;
}

interface Link {
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  status: ConnectionStatus;
  lastHeard: number;
  heartbeat: number;
}

interface Batch {
  kind: 'view' | 'preview';
  frames: ArrayBuffer[];
  index: number;
}

interface HostPeer extends Link {
  slot: number;
  ticket: string;
  requests: PlayerRequests;
  previous: ReturnType<typeof captureView> | null;
  revision: number;
  nextView: number;
  encoding: boolean;
  baseline: boolean;
  queue: Batch[];
  budget: number;
  refilled: number;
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

interface RoomOptions {
  sim: SimClient;
  game: () => { name: string; paused: boolean } | null;
  enter: (name: string) => void;
  exit: () => void;
  statusChanged: () => void;
  setGuestPause: (paused: boolean) => void;
  notify: (text: string) => void;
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

  constructor(private readonly options: RoomOptions) {}

  get role() {
    return this.mode;
  }

  get canInvite(): boolean {
    return this.mode === 'host' && this.peers.size < PEER_SLOTS.length;
  }

  get players(): Player[] {
    if (this.mode === 'host') {
      return [
        { slot: 1, status: 'Connected' },
        ...[...this.peers.values()].map(({ slot, status }) => ({ slot, status })),
      ];
    }
    if (!this.guest) return [];
    return this.roster.map((player) =>
      player.slot === 1 ? { slot: 1, status: this.guest!.status } : player,
    );
  }

  get guestStatus(): ConnectionStatus | null {
    return this.guest?.status ?? null;
  }

  get mySlot(): number {
    return this.mode === 'host' ? 1 : (this.guest?.slot ?? 0);
  }

  host(): void {
    if (this.mode !== 'idle' || !this.options.game())
      throw new Error('Start or load a park before hosting.');
    this.mode = 'host';
    this.options.sim.setSharedPark(true);
    this.startTimer();
    this.options.statusChanged();
  }

  async invite(): Promise<string> {
    const slot = PEER_SLOTS.find((candidate) => !this.peers.has(candidate));
    if (!slot || !this.canInvite) throw new Error('The room is full.');
    const pc = newConnection();
    const peer: HostPeer = {
      pc,
      slot,
      ticket: crypto.randomUUID(),
      channel: null,
      status: 'Invited',
      lastHeard: performance.now(),
      heartbeat: -Infinity,
      requests: new PlayerRequests(),
      previous: null,
      revision: 0,
      nextView: 0,
      encoding: false,
      baseline: true,
      queue: [],
      budget: BURST,
      refilled: performance.now(),
    };
    this.peers.set(slot, peer);
    pc.onconnectionstatechange = () => this.changed(peer);
    pc.ondatachannel = ({ channel }) => channel.close();
    try {
      this.attach(peer, pc.createDataChannel(CHANNEL_LABEL), (data) => this.fromGuest(peer, data));
      this.options.statusChanged();
      return await localSignal(pc, 'offer', peer.ticket);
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
      if (peer.status === 'Invited') this.dropHostPeer(peer);
    }
  }

  async join(code: string): Promise<string> {
    if (this.mode === 'host' || (this.guest && this.guest.status !== 'Disconnected')) {
      throw new Error('Leave the current connection before joining again.');
    }
    const invite = readSignal(code, 'offer');
    const pc = newConnection();
    const guest: GuestLink = {
      pc,
      channel: null,
      status: 'Connecting',
      lastHeard: performance.now(),
      heartbeat: -Infinity,
      replica: new Replica(),
      frames: new FrameReceiver<Bulk>(),
      slot: 0,
      receivedBaseline: false,
      queuedFrames: 0,
      receiveChain: Promise.resolve(),
      pending: new Map(),
    };
    this.mode = 'guest';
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
    if (this.mode === 'host') this.options.sim.setSharedPark(false);
    const guest = this.guest;
    this.guest = null;
    this.mode = 'idle';
    this.roster = [];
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

  private startTimer(): void {
    this.timer ??= setInterval(() => this.pulse(), PULSE_MS);
  }

  private attach(
    link: HostPeer | GuestLink,
    channel: RTCDataChannel,
    receive: (data: unknown) => void,
  ) {
    link.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      if (!this.live(link)) return;
      link.lastHeard = performance.now();
      this.setStatus(link, 'Syncing');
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
    text = 'Disconnected. Ask the host for a fresh invite to rejoin.',
  ): void {
    if (!this.live(guest)) return;
    this.setStatus(guest, 'Disconnected');
    close(guest);
    for (const { command } of guest.pending.values()) this.rejectCommand(command);
    guest.pending.clear();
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
    peer.lastHeard = performance.now();
    if (message.type === 'leave') {
      this.dropHostPeer(peer);
      return;
    }
    if (message.type === 'resync') {
      peer.baseline = true;
      return;
    }
    if (message.type === 'ready') {
      this.setStatus(peer, 'Connected');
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
    const id = message.id;
    if (input.type === 'command') {
      this.options.sim.commandFromPeer(input.command, (feedback) => {
        if (this.live(peer)) send(peer, { type: 'result', id, feedback });
      });
    } else {
      this.options.sim.previewFromPeer(input, (reply) => {
        if (!this.live(peer) || send(peer, { type: 'preview', reply })) return;
        void frameUpdate({ type: 'preview', reply }, frameLimit(peer))
          .then((frames) => {
            if (this.live(peer) && peer.queue.length < SEND_QUEUE)
              peer.queue.push({ kind: 'preview', frames, index: 0 });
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
      }>(data);
      guest.lastHeard = performance.now();
      switch (message.type) {
        case 'state':
          guest.slot = message.slot;
          this.roster = message.players;
          if (guest.receivedBaseline) this.setStatus(guest, 'Connected');
          this.options.statusChanged();
          break;
        case 'leave':
          this.disconnectGuest(
            guest,
            'The host closed the room. Ask for a fresh invite to rejoin.',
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
    if (!guest.receivedBaseline) {
      guest.receivedBaseline = true;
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
          active.pending.set(id, {
            command: message.command,
            expires: performance.now() + COMMAND_TIMEOUT_MS,
          });
        }
      });
      this.options.enter(view.status.name);
      send(guest, { type: 'ready' });
      this.setStatus(guest, 'Connected');
    }
    this.options.sim.receiveRemoteView(view.snapshot, view.map, view.guestCount);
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
        this.rejectCommand(pending.command);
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
          })
        )
          guest.heartbeat = now;
      }
    }
    if (this.mode !== 'host') return;
    const game = this.options.game();
    const { map, latest } = this.options.sim;
    let shared: ReturnType<typeof captureView> | undefined;
    for (const peer of this.peers.values()) {
      const age = now - peer.lastHeard;
      if (age >= (peer.status === 'Invited' ? INVITE_MS : DEAD_MS)) {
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
        })
      )
        peer.heartbeat = now;
      this.drain(peer, channel, now);
      if (
        !game ||
        !map ||
        !latest ||
        peer.encoding ||
        peer.queue.some(({ kind }) => kind === 'view') ||
        now < peer.nextView
      )
        continue;
      if (
        !peer.baseline &&
        peer.previous?.map === map &&
        peer.previous.snapshot.revision === latest.revision &&
        peer.previous.status.paused === game.paused
      )
        continue;
      shared ??= captureView(map, latest, game);
      this.queueView(peer, shared, now);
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

  private queueView(peer: HostPeer, view: ReturnType<typeof captureView>, now: number): void {
    peer.encoding = true;
    peer.nextView = now + VIEW_MS;
    const previous = peer.baseline ? null : peer.previous;
    peer.baseline = false;
    const update = diffView(++peer.revision, previous, view);
    void frameUpdate(update, frameLimit(peer))
      .then((frames) => {
        if (!this.live(peer)) return;
        // Finish the current message, then deliver the park update ahead of queued previews.
        peer.queue.splice(peer.queue[0]?.index ? 1 : 0, 0, { kind: 'view', frames, index: 0 });
        peer.previous = view;
      })
      .catch((err: unknown) => {
        this.options.notify(err instanceof Error ? err.message : 'Could not send the park.');
        this.dropHostPeer(peer);
      })
      .finally(() => {
        peer.encoding = false;
      });
  }
}
