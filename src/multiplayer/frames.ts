import { decode, encode } from './serialization';
import type { ViewUpdate } from './view';

export const MAX_FRAME = 16 * 1024;
const MAX_COMPRESSED = 4 * 1024 * 1024;
const MAX_FRAGMENTS = 4_096;
const MAX_VIEW = 24 * 1024 * 1024;
const START = 1;
const END = 2;

export async function frameUpdate(update: unknown, limit = MAX_FRAME): Promise<ArrayBuffer[]> {
  const max = Math.min(MAX_FRAME, Math.floor(limit));
  if (max < 2) throw new Error('The DataChannel message limit is too small.');
  const raw = new TextEncoder().encode(encode(update));
  if (raw.byteLength > MAX_VIEW) throw new Error('The park is too large to sync.');
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  if (compressed.byteLength > MAX_COMPRESSED) throw new Error('The park is too large to sync.');
  if (Math.ceil(compressed.byteLength / (max - 1)) > MAX_FRAGMENTS) {
    throw new Error('The park needs too many frames for this connection.');
  }
  const frames: ArrayBuffer[] = [];
  for (let offset = 0; offset < compressed.length; offset += max - 1) {
    const end = Math.min(offset + max - 1, compressed.length);
    const frame = new Uint8Array(1 + end - offset);
    frame[0] = (offset === 0 ? START : 0) | (end === compressed.length ? END : 0);
    frame.set(compressed.subarray(offset, end), 1);
    frames.push(frame.buffer);
  }
  return frames;
}

export class FrameReceiver<T = ViewUpdate> {
  private parts: Uint8Array<ArrayBuffer>[] = [];
  private size = 0;

  async receive(frame: ArrayBuffer): Promise<T | null> {
    const bytes = new Uint8Array(frame);
    const flags = bytes[0] ?? 0;
    if (bytes.length < 2 || bytes.length > MAX_FRAME || flags > (START | END)) {
      throw new Error('Invalid park frame.');
    }
    if (flags & START) {
      this.parts = [];
      this.size = 0;
    } else if (!this.size) throw new Error('Park frame is missing its start.');
    this.size += bytes.length - 1;
    if (this.size > MAX_COMPRESSED || this.parts.length >= MAX_FRAGMENTS)
      throw new Error('The park update exceeds the receive limit.');
    this.parts.push(bytes.subarray(1));
    if (!(flags & END)) return null;

    const stream = new Blob(this.parts).stream().pipeThrough(new DecompressionStream('gzip'));
    this.parts = [];
    this.size = 0;
    const reader = stream.getReader();
    const text = new TextDecoder('utf-8', { fatal: true });
    let length = 0;
    let json = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_VIEW) {
        await reader.cancel();
        throw new Error('The park update exceeds the receive limit.');
      }
      json += text.decode(value, { stream: true });
    }
    return decode<T>(json + text.decode());
  }
}
