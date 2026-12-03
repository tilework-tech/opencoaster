import { record } from './commands';

const PROTOCOL = 1;
const BUILD: string = import.meta.env.VITE_MULTIPLAYER_BUILD;
export const CHANNEL_LABEL = 'opencoaster-park-v1';
const GATHER_MS = 5_000;
const MAX_CODE = 65_536;

interface Signal {
  type: 'offer' | 'answer';
  sdp: string;
  ticket: string;
}

export function newConnection(): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });
}

export function signalCode(signal: Signal): string {
  return btoa(JSON.stringify({ protocol: PROTOCOL, build: BUILD, ...signal }));
}

export function readSignal(code: string, expected: Signal['type']): Signal {
  let value: unknown;
  const clean = code.replace(/\s/g, '');
  if (clean.length > MAX_CODE) throw new Error('That code is too long.');
  try {
    value = JSON.parse(atob(clean));
  } catch {
    throw new Error('Paste the complete code.');
  }
  if (
    !record(value) ||
    value.type !== expected ||
    typeof value.sdp !== 'string' ||
    typeof value.ticket !== 'string' ||
    !/^[\da-f-]{36}$/i.test(value.ticket)
  ) {
    throw new Error(`That is not an OpenCoaster ${expected} code.`);
  }
  if (value.protocol !== PROTOCOL || value.build !== BUILD) {
    throw new Error(
      'The two games use different builds. Reload both pages and generate a new invite.',
    );
  }
  return { type: expected, sdp: value.sdp, ticket: value.ticket };
}

export async function localSignal(
  pc: RTCPeerConnection,
  type: Signal['type'],
  ticket: string,
): Promise<string> {
  await pc.setLocalDescription(type === 'offer' ? await pc.createOffer() : await pc.createAnswer());
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      pc.removeEventListener('icegatheringstatechange', check);
      pc.removeEventListener('signalingstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') finish();
    };
    const timeout = setTimeout(finish, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', check);
    pc.addEventListener('signalingstatechange', check);
    check();
  });
  const sdp = pc.localDescription?.sdp;
  if (!sdp?.includes('a=candidate:') || pc.signalingState === 'closed') {
    throw new Error('No network route was found. Generate a fresh code and try again.');
  }
  const code = signalCode({ type, ticket, sdp });
  if (code.length > MAX_CODE) throw new Error('The connection code exceeds the size limit.');
  return code;
}
