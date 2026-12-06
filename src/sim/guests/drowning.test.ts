import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { OWNED, Surface } from '../map/tile-map';
import { StaffKind } from '../staff/staff-store';
import { addSpawnAtCorner } from '../integration/fixtures';
import { GuestState } from './guest-store';
import { DROWNING_COUNTDOWN_TICKS } from './drowning';

function makeWaterPark(seed = 42) {
  const sim = new Simulation({ seed, width: 16, height: 16, maxGuests: 20 });
  const { map } = sim.world;
  map.ownership.fill(OWNED);
  map.heights.fill(2);
  map.waterLevel.fill(0);
  addSpawnAtCorner(sim.world);
  // Create a 4x4 lake at (6..9, 6..9) with water level 4 above bed height 2
  for (let y = 6; y <= 9; y++) {
    for (let x = 6; x <= 9; x++) {
      const tile = map.index(x, y);
      map.waterLevel[tile] = 4;
      map.surface[tile] = Surface.Water;
    }
  }
  sim.enqueue({ type: 'spawnGuests', count: 2 });
  sim.enqueue({ type: 'hireStaff', kind: StaffKind.Handyman });
  sim.applyPendingCommands();
  return sim;
}

describe('guest drowning mechanics', () => {
  it('allows dropping a guest into water to start drowning while still rejecting staff', () => {
    const sim = makeWaterPark(1);
    const guestId = sim.world.guests.slotToId[0];
    const staffId = sim.world.staff.slotToId[0];
    const staffBeforeX = sim.world.staff.cols.x[0];
    const staffBeforeY = sim.world.staff.cols.y[0];

    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 7, y: 7 });
    sim.enqueue({ type: 'setPersonPosition', person: 'staff', personId: staffId, x: 7, y: 7 });
    sim.applyPendingCommands();

    const g = sim.world.guests.cols;
    expect(g.state[0]).toBe(GuestState.Drowning);
    expect(g.x[0]).toBe(7 * TILE_UNITS + TILE_UNITS / 2);
    expect(g.y[0]).toBe(7 * TILE_UNITS + TILE_UNITS / 2);
    expect(g.z[0]).toBe(4 * Z_STEP);
    expect(g.activityTicks[0]).toBe(DROWNING_COUNTDOWN_TICKS);

    // Staff must stay on dry land/path
    expect(sim.world.staff.cols.x[0]).toBe(staffBeforeX);
    expect(sim.world.staff.cols.y[0]).toBe(staffBeforeY);

    // Initial splash visual + drown audio emitted
    expect(sim.world.visualEvents.recent(sim.world.tick).some((e) => e.kind === 'splash')).toBe(
      true,
    );
    expect(sim.world.audioEvents.some((e) => e.type === 'drown')).toBe(true);

    // Save/load roundtrip preserves GuestState.Drowning cleanly
    const restored = deserialize(serialize(sim.world));
    expect(restored.guests.cols.state[0]).toBe(GuestState.Drowning);
    expect(restored.guests.cols.activityTicks[0]).toBe(DROWNING_COUNTDOWN_TICKS);
    expect(hashWorld(restored)).toBe(hashWorld(sim.world));
  });

  it('emits periodic splashes, cannot walk away, and drowns with news + rating penalty after countdown', () => {
    const sim = makeWaterPark(2);
    sim.world.economy.parkRating = 700;
    const guestId = sim.world.guests.slotToId[0];
    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 7, y: 7 });
    sim.applyPendingCommands();

    const splashIds = new Set<number>();
    const startX = sim.world.guests.cols.x[0];
    const startY = sim.world.guests.cols.y[0];

    // Step partway through countdown: guest stays trapped in water and emits periodic splashes
    for (let i = 0; i < 80; i++) {
      sim.step();
      for (const ev of sim.world.visualEvents.recent(sim.world.tick)) {
        if (ev.kind === 'splash') splashIds.add(ev.id);
      }
      const slot = sim.world.guests.idToSlot[guestId];
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(sim.world.guests.cols.state[slot]).toBe(GuestState.Drowning);
      expect(sim.world.guests.cols.x[slot]).toBe(startX);
      expect(sim.world.guests.cols.y[slot]).toBe(startY);
    }
    expect(splashIds.size).toBeGreaterThanOrEqual(4);

    // Finish countdown -> guest despawns, casualty recorded, park rating drops, news posted
    const ratingBefore = sim.world.economy.parkRating;
    for (let i = 0; i < 120; i++) {
      sim.step();
      if (!sim.world.guests.isAlive(guestId)) break;
    }
    expect(sim.world.guests.isAlive(guestId)).toBe(false);
    expect(sim.world.economy.inputs.drowningCasualties).toBe(1);
    expect(sim.world.economy.inputs.drowningCasualtyPenalty).toBe(25);
    expect(sim.world.economy.parkRating).toBeLessThanOrEqual(ratingBefore);
    expect(
      sim.world.economy.parkNews.some((item) => item.text === `Guest ${guestId} has drowned!`),
    ).toBe(true);
  });

  it('rescues a drowning guest when picked up and placed back onto dry land before countdown ends', () => {
    const sim = makeWaterPark(3);
    const guestId = sim.world.guests.slotToId[0];
    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 7, y: 7 });
    sim.applyPendingCommands();

    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.world.guests.isAlive(guestId)).toBe(true);
    const slotMid = sim.world.guests.idToSlot[guestId];
    expect(sim.world.guests.cols.state[slotMid]).toBe(GuestState.Drowning);

    // Rescue back to dry tile (3, 3)
    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 3, y: 3 });
    sim.applyPendingCommands();

    const slotAfter = sim.world.guests.idToSlot[guestId];
    expect(sim.world.guests.cols.state[slotAfter]).toBe(GuestState.Wandering);
    expect(sim.world.guests.cols.activityTicks[slotAfter]).toBe(0);

    // Even after 200 more ticks, guest stays alive with zero drowning casualties
    for (let i = 0; i < 200; i++) sim.step();
    expect(sim.world.guests.isAlive(guestId)).toBe(true);
    expect(sim.world.economy.inputs.drowningCasualties).toBe(0);
  });

  it('transitions a wandering ground guest to Drowning if water is raised underneath them', () => {
    const sim = makeWaterPark(4);
    const guestId = sim.world.guests.slotToId[0];
    sim.enqueue({ type: 'setPersonPosition', person: 'guest', personId: guestId, x: 3, y: 3 });
    sim.applyPendingCommands();
    expect(sim.world.guests.cols.state[sim.world.guests.idToSlot[guestId]]).toBe(
      GuestState.Wandering,
    );

    // Flood tile (3, 3) above the guest's feet
    const tile = sim.world.map.index(3, 3);
    sim.world.map.waterLevel[tile] = 4;
    sim.world.map.surface[tile] = Surface.Water;

    for (let i = 0; i < 8; i++) sim.step();
    const slot = sim.world.guests.idToSlot[guestId];
    expect(sim.world.guests.cols.state[slot]).toBe(GuestState.Drowning);
    expect(sim.world.guests.cols.z[slot]).toBe(4 * Z_STEP);
  });
});
