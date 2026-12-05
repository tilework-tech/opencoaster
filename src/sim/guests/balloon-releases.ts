import { TICK_RATE } from '../core/constants';

export const BALLOON_RELEASE_CAPACITY = 96;
/** Fixed-point x, y, z, release tick, unique id (0 = popped), and balloon ramp color (0–7). */
export const BALLOON_RELEASE_STRIDE = 6;
export const BALLOON_RELEASE_TICKS = 11 * TICK_RATE;
export const BALLOON_COLOR_COUNT = 8;

/** A bounded ring of visual events that can outlive the guest who released them. */
export class BalloonReleases {
  private readonly data = new Int32Array(BALLOON_RELEASE_CAPACITY * BALLOON_RELEASE_STRIDE);
  private next = 0;
  private size = 0;
  private nextId = 1;

  add(x: number, y: number, z: number, tick: number, color = 0): number {
    const id = this.nextId++;
    if (this.nextId <= 0) this.nextId = 1;
    const offset = this.next * BALLOON_RELEASE_STRIDE;
    this.data[offset] = x;
    this.data[offset + 1] = y;
    this.data[offset + 2] = z;
    this.data[offset + 3] = tick;
    this.data[offset + 4] = id;
    this.data[offset + 5] =
      ((color % BALLOON_COLOR_COUNT) + BALLOON_COLOR_COUNT) % BALLOON_COLOR_COUNT;
    this.next = (this.next + 1) % BALLOON_RELEASE_CAPACITY;
    this.size = Math.min(BALLOON_RELEASE_CAPACITY, this.size + 1);
    return id;
  }

  /** Marks an active released balloon as popped so subsequent snapshots omit it. */
  pop(id: number): boolean {
    if (id <= 0) return false;
    for (let i = 0; i < this.size; i++) {
      const slot = (this.next - i - 1 + BALLOON_RELEASE_CAPACITY) % BALLOON_RELEASE_CAPACITY;
      const offset = slot * BALLOON_RELEASE_STRIDE;
      if (this.data[offset + 4] === id) {
        this.data[offset + 4] = 0;
        return true;
      }
    }
    return false;
  }

  /** Copies live (unpopped, unexpired) events into the snapshot layer, newest first. */
  writeActive(tick: number, output: Int32Array): number {
    let count = 0;
    for (let i = 0; i < this.size; i++) {
      const slot = (this.next - i - 1 + BALLOON_RELEASE_CAPACITY) % BALLOON_RELEASE_CAPACITY;
      const offset = slot * BALLOON_RELEASE_STRIDE;
      if ((tick - this.data[offset + 3]!) >>> 0 >= BALLOON_RELEASE_TICKS) break;
      if (this.data[offset + 4] === 0) continue;
      const target = count * BALLOON_RELEASE_STRIDE;
      for (let column = 0; column < BALLOON_RELEASE_STRIDE; column++) {
        output[target + column] = this.data[offset + column]!;
      }
      count++;
    }
    return count;
  }
}
