import { record } from './commands';

/** Unambiguous 31-character alphabet (omits 0/O and 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const SIGNAL_TTL_MS = 30_000;
const MAX_SIGNAL_BYTES = 65_536;
const MAX_DEDUP_IDS = 256;
const MQTT_KEEPALIVE_SEC = 45;
const MQTT_PING_MS = 25_000;

export interface RelayEndpoint {
  readonly name: string;
  readonly url: string;
  readonly protocol: string;
}

/**
 * Redundant public MQTT-over-WSS relays used for zero-config ephemeral signaling
 * when `VITE_SIGNALING_URL` is not configured.
 */
export const DEFAULT_MQTT_RELAYS: readonly RelayEndpoint[] = [
  { name: 'emqx', url: 'wss://broker.emqx.io:8084/mqtt', protocol: 'mqtt' },
  { name: 'hivemq', url: 'wss://broker.hivemq.com:8884/mqtt', protocol: 'mqttv3.1' },
  { name: 'mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt', protocol: 'mqtt' },
];

export type SignalErrorReason = 'room-full' | 'build-mismatch' | 'unavailable';

export type SignalPayload =
  | { kind: 'hello'; protocol: number; build: string }
  | { kind: 'offer'; protocol: number; build: string; ticket: string; sdp: string }
  | { kind: 'answer'; protocol: number; build: string; ticket: string; sdp: string }
  | { kind: 'error'; reason: SignalErrorReason; message: string };

export interface SignalEnvelope {
  v: 1;
  id: string;
  room: string;
  from: string;
  to: string;
  ts: number;
  payload: SignalPayload;
}

export interface SignalingStatus {
  onlineRelays: number;
  totalRelays: number;
  localReady: boolean;
}

export interface SignalingTransport {
  readonly name: string;
  readonly isRemote: boolean;
  readonly connected: boolean;
  send(envelope: SignalEnvelope): void;
  close(): void;
}

export function generateRoomCode(
  randomBytes: (bytes: Uint8Array) => void = (bytes) => crypto.getRandomValues(bytes),
): string {
  const alphabetLen = ROOM_CODE_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLen) * alphabetLen;
  const buf = new Uint8Array(16);
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) {
    randomBytes(buf);
    for (let i = 0; i < buf.length && code.length < ROOM_CODE_LENGTH; i++) {
      const value = buf[i]!;
      if (value < maxUnbiased) {
        code += ROOM_CODE_ALPHABET[value % alphabetLen]!;
      }
    }
  }
  return code;
}

/**
 * Extracts and validates a 6-character room code from raw user input or a `?join=CODE` link.
 */
export function normalizeRoomCode(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) return null;
  if (candidate.includes('join=')) {
    try {
      const parsed = candidate.startsWith('?')
        ? new URL(`https://local.invalid/${candidate}`)
        : new URL(candidate);
      const param = parsed.searchParams.get('join');
      if (param) candidate = param;
    } catch {
      const match = /[?&]join=([^&#]+)/i.exec(candidate);
      if (match?.[1]) candidate = decodeURIComponent(match[1]);
    }
  }
  const clean = candidate.toUpperCase().replace(/[\s-]+/g, '');
  if (clean.length !== ROOM_CODE_LENGTH) return null;
  for (let i = 0; i < clean.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(clean[i]!)) return null;
  }
  return clean;
}

export function readJoinCodeFromUrl(search: string): string | null {
  try {
    const param = new URLSearchParams(search).get('join');
    return param ? normalizeRoomCode(param) : null;
  } catch {
    return null;
  }
}

export function buildJoinLink(roomCode: string, currentHref?: string): string {
  const normalized = normalizeRoomCode(roomCode) ?? roomCode.trim().toUpperCase();
  const base =
    currentHref ??
    (typeof window !== 'undefined' ? window.location.href : 'https://opencoaster.noriagentic.com/');
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', normalized);
  return url.toString();
}

export function validateEnvelope(
  raw: unknown,
  expectedRoom: string,
  now = Date.now(),
): SignalEnvelope | null {
  if (!record(raw)) return null;
  if (raw.v !== 1) return null;
  if (
    typeof raw.id !== 'string' ||
    raw.id.length < 4 ||
    raw.id.length > 64 ||
    raw.room !== expectedRoom ||
    typeof raw.from !== 'string' ||
    raw.from.length < 1 ||
    raw.from.length > 64 ||
    typeof raw.to !== 'string' ||
    raw.to.length < 1 ||
    raw.to.length > 64 ||
    typeof raw.ts !== 'number' ||
    !Number.isFinite(raw.ts)
  ) {
    return null;
  }
  if (Math.abs(now - raw.ts) > SIGNAL_TTL_MS) return null;
  const payload = raw.payload;
  if (!record(payload) || typeof payload.kind !== 'string') return null;

  switch (payload.kind) {
    case 'hello':
      if (typeof payload.protocol !== 'number' || typeof payload.build !== 'string') return null;
      return {
        v: 1,
        id: raw.id,
        room: raw.room,
        from: raw.from,
        to: raw.to,
        ts: raw.ts,
        payload: { kind: 'hello', protocol: payload.protocol, build: payload.build },
      };
    case 'offer':
    case 'answer':
      if (
        typeof payload.protocol !== 'number' ||
        typeof payload.build !== 'string' ||
        typeof payload.ticket !== 'string' ||
        !/^[\da-f-]{36}$/i.test(payload.ticket) ||
        typeof payload.sdp !== 'string' ||
        payload.sdp.length === 0 ||
        payload.sdp.length > MAX_SIGNAL_BYTES
      ) {
        return null;
      }
      return {
        v: 1,
        id: raw.id,
        room: raw.room,
        from: raw.from,
        to: raw.to,
        ts: raw.ts,
        payload: {
          kind: payload.kind,
          protocol: payload.protocol,
          build: payload.build,
          ticket: payload.ticket,
          sdp: payload.sdp,
        },
      };
    case 'error':
      if (
        (payload.reason !== 'room-full' &&
          payload.reason !== 'build-mismatch' &&
          payload.reason !== 'unavailable') ||
        typeof payload.message !== 'string' ||
        payload.message.length > 256
      ) {
        return null;
      }
      return {
        v: 1,
        id: raw.id,
        room: raw.room,
        from: raw.from,
        to: raw.to,
        ts: raw.ts,
        payload: { kind: 'error', reason: payload.reason, message: payload.message },
      };
    default:
      return null;
  }
}

// --- Minimal zero-dependency MQTT v3.1.1 wire codec (QoS 0 ephemeral pub/sub) ---

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeMqttString(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function encodeRemainingLength(length: number): Uint8Array {
  const bytes: number[] = [];
  let value = length;
  do {
    let digit = value & 0x7f;
    value >>>= 7;
    if (value > 0) digit |= 0x80;
    bytes.push(digit);
  } while (value > 0);
  return new Uint8Array(bytes);
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function encodeMqttConnect(clientId: string): Uint8Array {
  const vh = concatBytes(
    encodeMqttString('MQTT'),
    new Uint8Array([4, 0x02, (MQTT_KEEPALIVE_SEC >> 8) & 0xff, MQTT_KEEPALIVE_SEC & 0xff]),
  );
  const pl = encodeMqttString(clientId);
  return concatBytes(new Uint8Array([0x10]), encodeRemainingLength(vh.length + pl.length), vh, pl);
}

export function encodeMqttSubscribe(packetId: number, topic: string): Uint8Array {
  const vh = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const pl = concatBytes(encodeMqttString(topic), new Uint8Array([0]));
  return concatBytes(new Uint8Array([0x82]), encodeRemainingLength(vh.length + pl.length), vh, pl);
}

export function encodeMqttPublish(topic: string, payload: string): Uint8Array {
  const vh = encodeMqttString(topic);
  const pl = textEncoder.encode(payload);
  return concatBytes(new Uint8Array([0x30]), encodeRemainingLength(vh.length + pl.length), vh, pl);
}

export function encodeMqttPingreq(): Uint8Array {
  return new Uint8Array([0xc0, 0x00]);
}

export interface DecodedMqttPacket {
  type: number;
  topic?: string;
  payload?: string;
}

export function decodeMqttPackets(buffer: Uint8Array): DecodedMqttPacket[] {
  const packets: DecodedMqttPacket[] = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const header = buffer[offset]!;
    const type = header >>> 4;
    let multiplier = 1;
    let remaining = 0;
    let pos = offset + 1;
    let validLen = false;
    for (let i = 0; i < 4 && pos < buffer.length; i++) {
      const encoded = buffer[pos++]!;
      remaining += (encoded & 0x7f) * multiplier;
      multiplier *= 128;
      if ((encoded & 0x80) === 0) {
        validLen = true;
        break;
      }
    }
    if (!validLen || pos + remaining > buffer.length) break;
    const end = pos + remaining;
    if (type === 3 && pos + 2 <= end) {
      const topicLen = (buffer[pos]! << 8) | buffer[pos + 1]!;
      const topicStart = pos + 2;
      const topicEnd = topicStart + topicLen;
      if (topicEnd <= end) {
        const qos = (header >>> 1) & 3;
        const payloadStart = topicEnd + (qos > 0 ? 2 : 0);
        if (payloadStart <= end) {
          packets.push({
            type,
            topic: textDecoder.decode(buffer.subarray(topicStart, topicEnd)),
            payload: textDecoder.decode(buffer.subarray(payloadStart, end)),
          });
        }
      }
    } else {
      packets.push({ type });
    }
    offset = end;
  }
  return packets;
}

// --- Built-in Signaling Transports ---

class BroadcastSignalingTransport implements SignalingTransport {
  readonly name = 'broadcast';
  readonly isRemote = false;
  private channel: BroadcastChannel | null = null;

  constructor(room: string, onRaw: (raw: unknown) => void, onChange: () => void) {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.channel = new BroadcastChannel(`opencoaster-signal-v1-${room}`);
      this.channel.onmessage = (event) => onRaw(event.data);
      onChange();
    } catch {
      this.channel = null;
    }
  }

  get connected(): boolean {
    return this.channel !== null;
  }

  send(envelope: SignalEnvelope): void {
    try {
      this.channel?.postMessage(envelope);
    } catch {
      // Ignore closed channel errors.
    }
  }

  close(): void {
    this.channel?.close();
    this.channel = null;
  }
}

class MqttWssSignalingTransport implements SignalingTransport {
  readonly name: string;
  readonly isRemote = true;
  private ws: WebSocket | null = null;
  private subscribed = false;
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private backoffMs = 1_500;
  private readonly topic: string;
  private readonly pending: SignalEnvelope[] = [];

  constructor(
    private readonly endpoint: RelayEndpoint,
    room: string,
    private readonly onRaw: (raw: unknown) => void,
    private readonly onChange: () => void,
  ) {
    this.name = endpoint.name;
    this.topic = `opencoaster/signal/v1/${room}`;
    if (typeof WebSocket !== 'undefined') this.open();
  }

  get connected(): boolean {
    return this.subscribed && this.ws?.readyState === WebSocket.OPEN;
  }

  send(envelope: SignalEnvelope): void {
    if (this.closed) return;
    if (this.connected) {
      this.publish(envelope);
      return;
    }
    if (this.pending.length >= 8) this.pending.shift();
    this.pending.push(envelope);
  }

  close(): void {
    this.closed = true;
    this.subscribed = false;
    this.pending.length = 0;
    clearInterval(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.pingTimer = undefined;
    this.reconnectTimer = undefined;
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
  }

  private open(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.endpoint.url, this.endpoint.protocol);
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.subscribed = false;

    ws.onopen = () => {
      if (this.closed || this.ws !== ws) return;
      const clientId = `oc_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      try {
        ws.send(encodeMqttConnect(clientId));
      } catch {
        ws.close();
      }
    };

    ws.onmessage = (event) => {
      if (this.closed || this.ws !== ws) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      const packets = decodeMqttPackets(new Uint8Array(event.data));
      for (const packet of packets) {
        if (packet.type === 2) {
          // CONNACK -> subscribe to room topic
          try {
            ws.send(encodeMqttSubscribe(1, this.topic));
          } catch {
            ws.close();
          }
        } else if (packet.type === 9) {
          // SUBACK -> ready for bidirectional signaling
          this.subscribed = true;
          this.backoffMs = 1_500;
          clearInterval(this.pingTimer);
          this.pingTimer = setInterval(() => {
            if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(encodeMqttPingreq());
              } catch {
                // Ignore ping failure; onclose will reconnect.
              }
            }
          }, MQTT_PING_MS);
          const now = Date.now();
          for (const queued of this.pending.splice(0)) {
            if (Math.abs(now - queued.ts) <= SIGNAL_TTL_MS) this.publish(queued);
          }
          this.onChange();
        } else if (packet.type === 3 && packet.topic === this.topic && packet.payload) {
          if (packet.payload.length > MAX_SIGNAL_BYTES) continue;
          try {
            this.onRaw(JSON.parse(packet.payload));
          } catch {
            // Ignore malformed JSON from unrelated clients.
          }
        }
      }
    };

    ws.onerror = () => {
      // onclose handles cleanup and reconnect.
    };

    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      const wasConnected = this.subscribed;
      this.subscribed = false;
      clearInterval(this.pingTimer);
      this.pingTimer = undefined;
      if (wasConnected) this.onChange();
      if (!this.closed) this.scheduleReconnect();
    };
  }

  private publish(envelope: SignalEnvelope): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const json = JSON.stringify(envelope);
    if (json.length > MAX_SIGNAL_BYTES) return;
    try {
      ws.send(encodeMqttPublish(this.topic, json));
    } catch {
      // Ignore transient send failure.
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(10_000, Math.round(this.backoffMs * 1.8));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.open();
    }, delay);
  }
}

class CustomWsSignalingTransport implements SignalingTransport {
  readonly name = 'custom';
  readonly isRemote = true;
  private ws: WebSocket | null = null;
  private ready = false;
  private closed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private backoffMs = 1_500;
  private readonly pending: SignalEnvelope[] = [];

  constructor(
    private readonly url: string,
    private readonly room: string,
    private readonly onRaw: (raw: unknown) => void,
    private readonly onChange: () => void,
  ) {
    if (typeof WebSocket !== 'undefined') this.open();
  }

  get connected(): boolean {
    return this.ready && this.ws?.readyState === WebSocket.OPEN;
  }

  send(envelope: SignalEnvelope): void {
    if (this.closed) return;
    if (this.connected) {
      this.transmit(envelope);
      return;
    }
    if (this.pending.length >= 8) this.pending.shift();
    this.pending.push(envelope);
  }

  close(): void {
    this.closed = true;
    this.ready = false;
    this.pending.length = 0;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
  }

  private open(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.closed || this.ws !== ws) return;
      this.ready = true;
      this.backoffMs = 1_500;
      try {
        ws.send(JSON.stringify({ type: 'join', room: this.room }));
      } catch {
        ws.close();
        return;
      }
      const now = Date.now();
      for (const queued of this.pending.splice(0)) {
        if (Math.abs(now - queued.ts) <= SIGNAL_TTL_MS) this.transmit(queued);
      }
      this.onChange();
    };
    ws.onmessage = (event) => {
      if (this.closed || this.ws !== ws || typeof event.data !== 'string') return;
      if (event.data.length > MAX_SIGNAL_BYTES) return;
      try {
        const parsed = JSON.parse(event.data) as unknown;
        if (record(parsed) && parsed.type === 'signal' && 'envelope' in parsed) {
          this.onRaw(parsed.envelope);
        } else {
          this.onRaw(parsed);
        }
      } catch {
        // Ignore non-JSON frames.
      }
    };
    ws.onerror = () => {
      // Handled in onclose.
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      const wasReady = this.ready;
      this.ready = false;
      if (wasReady) this.onChange();
      if (!this.closed) this.scheduleReconnect();
    };
  }

  private transmit(envelope: SignalEnvelope): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const text = JSON.stringify({ type: 'signal', room: this.room, envelope });
    if (text.length > MAX_SIGNAL_BYTES) return;
    try {
      ws.send(text);
    } catch {
      // Ignore transient send failure.
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(10_000, Math.round(this.backoffMs * 1.8));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.open();
    }, delay);
  }
}

export interface SignalingOptions {
  room: string;
  localId: string;
  onEnvelope: (envelope: SignalEnvelope) => void;
  onStatusChange?: (status: SignalingStatus) => void;
  signalingUrl?: string;
  relays?: readonly RelayEndpoint[];
  createTransports?: (
    room: string,
    onRaw: (raw: unknown) => void,
    onChange: () => void,
  ) => SignalingTransport[];
}

export function configuredSignalingUrl(): string | undefined {
  const raw = (import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim();
  return raw || undefined;
}

/**
 * Multi-transport signaling channel combining same-origin BroadcastChannel (instant local-tab
 * pairing) with either `VITE_SIGNALING_URL` or redundant public MQTT-over-WSS relays.
 */
export class CompositeSignaling {
  private readonly transports: SignalingTransport[];
  private readonly seenIds = new Set<string>();
  private readonly seenQueue: string[] = [];
  private closed = false;

  constructor(private readonly options: SignalingOptions) {
    const onRaw = (raw: unknown) => this.handleRaw(raw);
    const onChange = () => {
      if (!this.closed) this.options.onStatusChange?.(this.status());
    };

    if (options.createTransports) {
      this.transports = options.createTransports(options.room, onRaw, onChange);
    } else {
      const list: SignalingTransport[] = [
        new BroadcastSignalingTransport(options.room, onRaw, onChange),
      ];
      const override = options.signalingUrl ?? configuredSignalingUrl();
      if (override) {
        if (override.includes('/mqtt')) {
          list.push(
            new MqttWssSignalingTransport(
              { name: 'custom-mqtt', url: override, protocol: 'mqtt' },
              options.room,
              onRaw,
              onChange,
            ),
          );
        } else {
          list.push(new CustomWsSignalingTransport(override, options.room, onRaw, onChange));
        }
      } else {
        const relays = options.relays ?? DEFAULT_MQTT_RELAYS;
        for (const relay of relays) {
          list.push(new MqttWssSignalingTransport(relay, options.room, onRaw, onChange));
        }
      }
      this.transports = list;
    }
  }

  status(): SignalingStatus {
    let onlineRelays = 0;
    let totalRelays = 0;
    let localReady = false;
    for (const transport of this.transports) {
      if (transport.isRemote) {
        totalRelays++;
        if (transport.connected) onlineRelays++;
      } else if (transport.connected) {
        localReady = true;
      }
    }
    return { onlineRelays, totalRelays, localReady };
  }

  send(to: string, payload: SignalPayload): SignalEnvelope {
    const envelope: SignalEnvelope = {
      v: 1,
      id: crypto.randomUUID(),
      room: this.options.room,
      from: this.options.localId,
      to,
      ts: Date.now(),
      payload,
    };
    this.remember(envelope.id);
    for (const transport of this.transports) {
      transport.send(envelope);
    }
    return envelope;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const transport of this.transports) transport.close();
    this.seenIds.clear();
    this.seenQueue.length = 0;
  }

  private handleRaw(raw: unknown): void {
    if (this.closed) return;
    const envelope = validateEnvelope(raw, this.options.room);
    if (!envelope) return;
    if (envelope.from === this.options.localId) return;
    if (envelope.to !== this.options.localId) return;
    if (this.seenIds.has(envelope.id)) return;
    this.remember(envelope.id);
    this.options.onEnvelope(envelope);
  }

  private remember(id: string): void {
    if (this.seenIds.has(id)) return;
    this.seenIds.add(id);
    this.seenQueue.push(id);
    if (this.seenQueue.length > MAX_DEDUP_IDS) {
      const oldest = this.seenQueue.shift();
      if (oldest) this.seenIds.delete(oldest);
    }
  }
}
