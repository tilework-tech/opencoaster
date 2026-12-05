import { describe, expect, it } from 'vitest';
import { hashWorld } from './hash';
import { serialize } from '../../save/save';
import { Simulation } from './simulation';
import { VisualEvents, VISUAL_EVENT_CAPACITY, VISUAL_EVENT_TICKS } from './visual-events';
import { prepareFlat } from '../integration/fixtures';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { PATH_COST_CENTS, PATH_REFUND_CENTS } from '../map/tile-map';

describe('park visual events', () => {
  it('keeps bounded histories, merges concurrent cash at one spot and expires old cues', () => {
    const events = new VisualEvents();
    events.emit(0, 'cash', 128, 128, 0, 250);
    events.emit(0, 'cash', 128, 128, 0, 250);
    events.emit(0, 'splash', 256, 256, 0);
    expect(events.recent(0)).toMatchObject([{ kind: 'cash', value: 500 }, { kind: 'splash' }]);
    for (let n = 0; n < VISUAL_EVENT_CAPACITY * 3; n++)
      events.emit(1, 'cash', n * 256, 128, 0, 100);
    const recent = events.recent(1);
    expect(recent.filter(({ kind }) => kind === 'cash')).toHaveLength(VISUAL_EVENT_CAPACITY);
    expect(recent.find(({ kind }) => kind === 'splash')).toBeDefined();
    expect(recent.at(-1)?.x).toBe((VISUAL_EVENT_CAPACITY * 3 - 1) * 256);
    expect(events.recent(1 + VISUAL_EVENT_TICKS)).toEqual([]);
  });

  it('publishes signed construction feedback while leaving RNG, hashes and continuation intact', () => {
    const options = { seed: 17, width: 16, height: 16 };
    const both = [new Simulation(options), new Simulation(options)] as const;
    for (const sim of both) {
      prepareFlat(sim.world);
      sim.enqueue({ type: 'placePath', x: 4, y: 4 });
      sim.applyPendingCommands();
      sim.enqueue({ type: 'removePath', x: 4, y: 4 });
      sim.applyPendingCommands();
    }
    const [observed, control] = both;
    const snapshot = createSnapshot({
      guests: 8,
      staff: 0,
      vehicles: 0,
      litter: 0,
      rides: 0,
      tracks: 0,
    });
    writeSnapshot(observed.world, snapshot);
    expect(snapshot.visualEvents).toMatchObject([
      { kind: 'cash', value: -PATH_COST_CENTS, x: 1152, y: 1152 },
      { kind: 'cash', value: PATH_REFUND_CENTS, x: 1152, y: 1152 },
    ]);
    expect(hashWorld(observed.world)).toBe(hashWorld(control.world));
    for (let tick = 0; tick < 80; tick++) {
      for (const sim of both) sim.step();
      observed.world.visualEvents.recent(observed.world.tick);
    }
    observed.world.visualEvents.emit(observed.world.tick, 'splash', 512, 512, 256);
    expect(hashWorld(observed.world)).toBe(hashWorld(control.world));
    expect(Buffer.compare(serialize(observed.world), serialize(control.world))).toBe(0);
    expect(observed.world.rng.nextU32()).toBe(control.world.rng.nextU32());
  });
});
