import { TILE_UNITS, TICK_RATE } from './constants';
import type { World } from './world';

export const VISUAL_EVENT_CAPACITY = 48;
export const VISUAL_EVENT_TICKS = Math.ceil(1.1 * TICK_RATE);
export const PREDATION_EVENT_TICKS = Math.ceil(1.4 * TICK_RATE);

export interface VisualEvent {
  id: number;
  tick: number;
  kind: 'cash' | 'splash' | 'celebrate' | 'explosion' | 'predation';
  x: number;
  y: number;
  z: number;
  /** Signed cents for cash, species ID for predation. */
  value: number;
}

function eventTtl(kind: VisualEvent['kind']): number {
  return kind === 'predation' ? PREDATION_EVENT_TICKS : VISUAL_EVENT_TICKS;
}

class EventRing {
  readonly data = new Array<VisualEvent | undefined>(VISUAL_EVENT_CAPACITY);
  next = 0;

  push(event: VisualEvent): void {
    this.data[this.next] = event;
    this.next = (this.next + 1) % this.data.length;
  }
}

/** Short-lived presentation history. Cash traffic cannot displace a splash or celebration. */
export class VisualEvents {
  private readonly cash = new EventRing();
  private readonly bursts = new EventRing();
  private sequence = 0;
  private published = 0;
  private cache: VisualEvent[] = [];
  private expires = Infinity;

  emit(tick: number, kind: VisualEvent['kind'], x: number, y: number, z: number, value = 0): void {
    if (kind === 'cash' && value === 0) return;
    const ring = kind === 'cash' ? this.cash : this.bursts;
    const previous = ring.data[(ring.next + ring.data.length - 1) % ring.data.length];
    if (
      kind === 'cash' &&
      previous &&
      previous.id > this.published &&
      previous.tick === tick &&
      previous.x === x &&
      previous.y === y &&
      previous.z === z &&
      Math.sign(previous.value) === Math.sign(value)
    ) {
      previous.value += value;
      return;
    }
    ring.push({ id: ++this.sequence, tick, kind, x, y, z, value });
  }

  recent(tick: number): VisualEvent[] {
    if (this.sequence === this.published && tick < this.expires) return this.cache;
    const events: VisualEvent[] = [];
    let earliestExpiry = Infinity;
    for (const ring of [this.cash, this.bursts])
      for (const event of ring.data)
        if (event) {
          const expiry = event.tick + eventTtl(event.kind);
          if (tick < expiry) {
            events.push(event);
            if (expiry < earliestExpiry) earliestExpiry = expiry;
          }
        }
    events.sort((a, b) => a.id - b.id);
    this.cache = events;
    this.expires = earliestExpiry;
    this.published = this.sequence;
    return events;
  }
}

export function cashAtTile(world: World, x: number, y: number, cents: number): void {
  if (!cents || !world.map.inBounds(x, y)) return;
  const fx = x * TILE_UNITS + TILE_UNITS / 2;
  const fy = y * TILE_UNITS + TILE_UNITS / 2;
  world.visualEvents.emit(world.tick, 'cash', fx, fy, world.map.heightAt(fx, fy), cents);
}
