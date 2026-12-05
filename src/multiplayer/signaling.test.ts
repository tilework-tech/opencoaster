import { describe, expect, it } from 'vitest';
import {
  CompositeSignaling,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SIGNAL_TTL_MS,
  buildJoinLink,
  decodeMqttPackets,
  encodeMqttConnect,
  encodeMqttPublish,
  encodeMqttSubscribe,
  generateRoomCode,
  normalizeRoomCode,
  readJoinCodeFromUrl,
  validateEnvelope,
} from './signaling';
import type { SignalEnvelope, SignalingTransport } from './signaling';

describe('room codes and join links', () => {
  it('generates 6-char unambiguous room codes without 0/O/1/I/L', () => {
    for (let i = 0; i < 64; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(code).not.toMatch(/[0O1IL]/);
      for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
    }
  });

  it('normalizes raw codes, dashed codes, and full ?join= links', () => {
    expect(normalizeRoomCode('xk7p2m')).toBe('XK7P2M');
    expect(normalizeRoomCode(' xk7-p2m ')).toBe('XK7P2M');
    expect(normalizeRoomCode('https://opencoaster.noriagentic.com/?join=xk7p2m')).toBe('XK7P2M');
    expect(normalizeRoomCode('?join=XK7P2M&foo=1')).toBe('XK7P2M');
    expect(normalizeRoomCode('0O1ILX')).toBeNull();
    expect(normalizeRoomCode('SHORT')).toBeNull();
    expect(normalizeRoomCode('TOOLONG7')).toBeNull();
  });

  it('builds and parses ?join= links preserving subpaths', () => {
    const link = buildJoinLink('xk7p2m', 'https://opencoaster.noriagentic.com/play/?old=1#hash');
    expect(link).toBe('https://opencoaster.noriagentic.com/play/?join=XK7P2M');
    expect(readJoinCodeFromUrl(new URL(link).search)).toBe('XK7P2M');
    expect(readJoinCodeFromUrl('?join=invalid')).toBeNull();
  });
});

describe('signaling envelope validation and MQTT codec', () => {
  it('enforces room scoping and short TTL on incoming envelopes', () => {
    const now = 1_700_000_000_000;
    const valid: SignalEnvelope = {
      v: 1,
      id: 'msg-1234',
      room: 'XK7P2M',
      from: 'guest-1',
      to: 'host',
      ts: now - 5_000,
      payload: { kind: 'hello', protocol: 1, build: 'dev' },
    };
    expect(validateEnvelope(valid, 'XK7P2M', now)).toEqual(valid);
    expect(validateEnvelope(valid, 'AAAAAA', now)).toBeNull();
    expect(validateEnvelope({ ...valid, ts: now - SIGNAL_TTL_MS - 1 }, 'XK7P2M', now)).toBeNull();
    expect(validateEnvelope({ ...valid, ts: now + SIGNAL_TTL_MS + 1 }, 'XK7P2M', now)).toBeNull();
  });

  it('encodes and decodes MQTT packets including multi-KB SDP payloads and coalesced frames', () => {
    const connect = encodeMqttConnect('oc_test123');
    expect(connect[0]).toBe(0x10);
    const sub = encodeMqttSubscribe(1, 'opencoaster/signal/v1/XK7P2M');
    expect(sub[0]).toBe(0x82);

    const bigSdp = JSON.stringify({ sdp: 'v=0\r\n' + 'x'.repeat(2_400) });
    const pub1 = encodeMqttPublish('opencoaster/signal/v1/XK7P2M', '{"a":1}');
    const pub2 = encodeMqttPublish('opencoaster/signal/v1/XK7P2M', bigSdp);
    const combined = new Uint8Array(pub1.length + pub2.length);
    combined.set(pub1, 0);
    combined.set(pub2, pub1.length);

    const decoded = decodeMqttPackets(combined);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toEqual({
      type: 3,
      topic: 'opencoaster/signal/v1/XK7P2M',
      payload: '{"a":1}',
    });
    expect(decoded[1]?.payload).toBe(bigSdp);
  });

  it('deduplicates messages across redundant transports and filters by recipient', () => {
    const listeners: Array<(raw: unknown) => void> = [];
    const makeBusTransport = (
      name: string,
      isRemote: boolean,
      onRaw: (raw: unknown) => void,
    ): SignalingTransport => {
      listeners.push(onRaw);
      return {
        name,
        isRemote,
        connected: true,
        send(envelope) {
          for (const listener of listeners) listener(envelope);
        },
        close() {},
      };
    };

    const hostReceived: SignalEnvelope[] = [];
    const guestReceived: SignalEnvelope[] = [];

    const host = new CompositeSignaling({
      room: 'XK7P2M',
      localId: 'host',
      onEnvelope: (env) => hostReceived.push(env),
      createTransports: (_room, onRaw) => [
        makeBusTransport('broadcast', false, onRaw),
        makeBusTransport('relay-1', true, onRaw),
        makeBusTransport('relay-2', true, onRaw),
      ],
    });
    const guest = new CompositeSignaling({
      room: 'XK7P2M',
      localId: 'guest-a',
      onEnvelope: (env) => guestReceived.push(env),
      createTransports: (_room, onRaw) => [
        makeBusTransport('broadcast', false, onRaw),
        makeBusTransport('relay-1', true, onRaw),
        makeBusTransport('relay-2', true, onRaw),
      ],
    });

    expect(host.status()).toEqual({ onlineRelays: 2, totalRelays: 2, localReady: true });

    guest.send('host', { kind: 'hello', protocol: 1, build: 'dev' });
    // Even though 3 transports each delivered the envelope, host receives it exactly ONCE!
    expect(hostReceived).toHaveLength(1);
    expect(hostReceived[0]?.from).toBe('guest-a');
    expect(guestReceived).toHaveLength(0);

    host.send('guest-a', {
      kind: 'error',
      reason: 'room-full',
      message: 'Room full',
    });
    expect(guestReceived).toHaveLength(1);
    expect(guestReceived[0]?.payload).toEqual({
      kind: 'error',
      reason: 'room-full',
      message: 'Room full',
    });

    host.close();
    guest.close();
  });
});
