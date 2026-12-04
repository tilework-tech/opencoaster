import { TICK_RATE } from '../core/constants';

export const BALLOON_RELEASE_CAPACITY = 64;
/** Fixed-point x, y, z and the release tick. */
export const BALLOON_RELEASE_STRIDE = 4;
export const BALLOON_RELEASE_TICKS = 4 * TICK_RATE;

/** A bounded ring of visual events that can outlive the guest who released them. */
export class BalloonReleases {
  private readonly data = new Int32Array(BALLOON_RELEASE_CAPACITY * BALLOON_RELEASE_STRIDE);
  private next = 0;
  private size = 0;

  add(x: number, y: number, z: number, tick: number): void {
    const offset = this.next * BALLOON_RELEASE_STRIDE;
    this.data[offset] = x;
    this.data[offset + 1] = y;
    this.data[offset + 2] = z;
    this.data[offset + 3] = tick;
    this.next = (this.next + 1) % BALLOON_RELEASE_CAPACITY;
    this.size = Math.min(BALLOON_RELEASE_CAPACITY, this.size + 1);
  }

  /** Copies live events into the snapshot layer, newest first. */
  writeActive(tick: number, output: Int32Array): number {
    let count = 0;
    for (; count < this.size; count++) {
      const slot = (this.next - count - 1 + BALLOON_RELEASE_CAPACITY) % BALLOON_RELEASE_CAPACITY;
      const offset = slot * BALLOON_RELEASE_STRIDE;
      if ((tick - this.data[offset + 3]!) >>> 0 >= BALLOON_RELEASE_TICKS) break;
      const target = count * BALLOON_RELEASE_STRIDE;
      for (let column = 0; column < BALLOON_RELEASE_STRIDE; column++) {
        output[target + column] = this.data[offset + column]!;
      }
    }
    return count;
  }
}
