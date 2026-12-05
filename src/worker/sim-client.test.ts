import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimClient } from './sim-client';
import type { MapMessage } from './protocol';
import { createSnapshot } from './snapshot';

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(): void {}
  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

const map = { type: 'map', width: 4, height: 4 } as MapMessage;

describe('SimClient.onMap', () => {
  beforeEach(() => vi.stubGlobal('Worker', FakeWorker));
  afterEach(() => vi.unstubAllGlobals());

  it('flags only the map of a started game as new, not later terrain edits', () => {
    const client = new SimClient();
    const seen: boolean[] = [];
    client.onMap = (_map, newGame) => seen.push(newGame);

    client.startGame({ seed: 1, width: 4, height: 4, initialGuests: 0 });
    FakeWorker.last.emit(map);
    FakeWorker.last.emit({ type: 'ready' });
    FakeWorker.last.emit(map);

    expect(seen).toEqual([true, false]);
  });

  it('flags the map of a loaded game as new', () => {
    const client = new SimClient();
    const seen: boolean[] = [];
    client.onMap = (_map, newGame) => seen.push(newGame);

    void client.load(new Uint8Array(1));
    FakeWorker.last.emit(map);
    FakeWorker.last.emit({ type: 'loaded' });
    FakeWorker.last.emit(map);

    expect(seen).toEqual([true, false]);
  });

  it('invokes onSnapshot immediately when the worker posts a snapshot', () => {
    const client = new SimClient();
    const revisions: number[] = [];
    client.onSnapshot = (snap) => revisions.push(snap.revision);

    const s1 = createSnapshot({ guests: 1, staff: 0, vehicles: 0, litter: 0 });
    s1.revision = 7;
    FakeWorker.last.emit({ type: 'snapshot', snapshot: s1 });

    expect(revisions).toEqual([7]);
    expect(client.latest).toBe(s1);
  });

  it('interpolates remote snapshots smoothly in-place via advanceRemote', () => {
    const client = new SimClient();
    client.enterRemote(() => undefined);

    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1_000);
    const s1 = createSnapshot({ guests: 2, staff: 0, vehicles: 0, litter: 0 });
    s1.tick = 10;
    s1.revision = 1;
    s1.guests.count = 1;
    s1.guestIds[0] = 42;
    s1.guests.data.set([100, 200, 0, 0]);
    client.receiveRemoteView(s1, map, 1);

    nowSpy.mockReturnValue(1_100);
    const s2 = createSnapshot({ guests: 2, staff: 0, vehicles: 0, litter: 0 });
    s2.tick = 14;
    s2.revision = 2;
    s2.guests.count = 1;
    s2.guestIds[0] = 42;
    s2.guests.data.set([200, 300, 0, 0]);
    client.receiveRemoteView(s2, null, 1);

    const ref = client.latest;
    client.advanceRemote(1_150);
    expect(client.latest).toBe(ref);
    expect(client.latest?.guests.data[0]).toBe(150);
    expect(client.latest?.guests.data[1]).toBe(250);
    expect(client.latest?.tick).toBe(12);
    nowSpy.mockRestore();
  });
});
