import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { UndoManager } from './undo';
import { hashWorld } from './hash';
import { frozenHourForMode, TimeOfDayFreeze } from './cheats';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { readCommand } from '../../multiplayer/commands';
import { FixedStepScheduler } from '../../worker/scheduler';
import { SimRunner } from '../../worker/sim-runner';
import type { FromWorker } from '../../worker/protocol';
import { atmosphereAt } from '../../render/night-lighting';
import { SceneryItem, SceneryResult } from '../map/scenery';
import { previewScenery } from '../map/map-commands';
import { ElementType } from '../map/tile-map';
import { BreakdownReason } from '../rides/breakdown-reasons';
import { triggerRideBreakdown } from '../rides/ride-maintenance';
import { RideState } from '../rides/ride-store';
import { RIDE_CATALOG } from '../rides/ride-types';
import { buildCircuit, createCoaster, flatOwnedSim, run } from '../rides/coaster-fixtures';
import { WeatherKind } from '../weather/weather';
import { SPECIES_CATALOG } from '../zoo/species';
import { speciesResearchId } from '../research/zoo-research';
import { dropLitter, LitterKind } from '../guests/litter-store';
import { prepareScenarioPark } from '../scenario/scenario-layout';
import { SCENARIOS } from '../scenario/catalog';

describe('Creative / Cheats system', () => {
  it('supports cash, loan, noMoney, and unlockAll cheats cleanly', () => {
    const sim = new Simulation({ seed: 42, width: 32, height: 32 });
    prepareScenarioPark(sim.world, SCENARIOS[0]!);
    const startCash = sim.world.economy.cash;
    sim.world.economy.loan = 500_000;

    sim.enqueue({ type: 'cheat', action: { type: 'addCash', cents: 1_000_000 } });
    sim.step();
    expect(sim.world.economy.cash).toBe(startCash + 1_000_000);

    sim.enqueue({ type: 'cheat', action: { type: 'setCash', cents: 2_500_000 } });
    sim.step();
    expect(sim.world.economy.cash).toBe(2_500_000);

    sim.enqueue({ type: 'cheat', action: { type: 'clearLoan' } });
    sim.step();
    expect(sim.world.economy.loan).toBe(0);

    sim.enqueue({ type: 'cheat', action: { type: 'unlockAll' } });
    sim.step();
    for (const def of Object.values(RIDE_CATALOG)) {
      expect(sim.world.research.unlocked.has(def.id)).toBe(true);
    }
    for (const species of SPECIES_CATALOG) {
      expect(sim.world.research.unlocked.has(speciesResearchId(species.id))).toBe(true);
    }

    // No Money mode allows $0 building even with $0 cash
    const flat = flatOwnedSim();
    flat.world.economy.cash = 0;
    flat.enqueue({ type: 'cheat', action: { type: 'setNoMoney', enabled: true } });
    flat.enqueue({ type: 'placePath', x: 16, y: 16 });
    flat.step();
    expect(flat.world.economy.cash).toBe(0);
    expect(flat.world.map.pathElement(flat.world.map.index(16, 16), -1)).toBeGreaterThanOrEqual(0);
  });

  it('enables Zero Clearance for overlapping scenery/walls/roofs over paths & tracks, undoes cleanly, and resumes checks when disabled', () => {
    const sim = flatOwnedSim();
    const undo = new UndoManager();
    sim.setCommandHook(undo);

    // Place a footpath and a coaster station
    sim.enqueue({ type: 'placePath', x: 16, y: 16 });
    const rideId = createCoaster(sim);
    buildCircuit(sim, rideId);
    sim.step();

    const pathTile = sim.world.map.index(16, 16);
    expect(sim.world.map.pathElement(pathTile, -1)).toBeGreaterThanOrEqual(0);

    // With Zero Clearance OFF, placing a non-pass-through tree directly on the footpath is blocked
    expect(
      previewScenery(sim.world, { x: 16, y: 16, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Blocked);

    // Also blocked directly on the coaster station tile (20, 20)
    expect(
      previewScenery(sim.world, { x: 20, y: 20, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Blocked);

    // Turn Zero Clearance ON
    sim.enqueue({ type: 'cheat', action: { type: 'setZeroClearance', enabled: true } });
    sim.step();
    expect(sim.world.cheats.zeroClearance).toBe(true);

    // Now overlapping scenery on footpath AND coaster track succeeds!
    expect(
      previewScenery(sim.world, { x: 16, y: 16, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Ok);
    expect(
      previewScenery(sim.world, { x: 20, y: 20, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Ok);

    sim.enqueue({ type: 'placeScenery', x: 16, y: 16, item: SceneryItem.OakTree, rotation: 0 });
    sim.enqueue({ type: 'placeScenery', x: 20, y: 20, item: SceneryItem.OakTree, rotation: 0 });
    sim.step();

    const hasTreeAt = (x: number, y: number): boolean => {
      const tile = sim.world.map.index(x, y);
      for (let e = sim.world.map.firstElement(tile); e >= 0; e = sim.world.map.nextElement(e)) {
        if (
          sim.world.map.elType[e] === ElementType.SmallScenery &&
          sim.world.map.elData[e] === SceneryItem.OakTree
        )
          return true;
      }
      return false;
    };

    expect(hasTreeAt(16, 16)).toBe(true);
    expect(hasTreeAt(20, 20)).toBe(true);
    // Underlying footpath is still intact!
    expect(sim.world.map.pathElement(pathTile, -1)).toBeGreaterThanOrEqual(0);

    // Ctrl+Z undoes overlapping scenery cleanly without harming footpath or track
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(hasTreeAt(20, 20)).toBe(false);
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(hasTreeAt(16, 16)).toBe(false);
    expect(sim.world.map.pathElement(pathTile, -1)).toBeGreaterThanOrEqual(0);

    // Disable Zero Clearance -> normal clearance checks resume immediately
    sim.enqueue({ type: 'cheat', action: { type: 'setZeroClearance', enabled: false } });
    sim.step();
    expect(
      previewScenery(sim.world, { x: 16, y: 16, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Blocked);
    expect(
      previewScenery(sim.world, { x: 20, y: 20, item: SceneryItem.OakTree, rotation: 0 }),
    ).toBe(SceneryResult.Blocked);
  });

  it('fixes/renews rides, clears litter, boosts guests, and freezes weather & time of day', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim);
    buildCircuit(sim, rideId);
    const slot = sim.world.rides.idToSlot[rideId]!;
    sim.world.rides.cols.state[slot] = RideState.Open;
    sim.world.rides.cols.queueConnected[slot] = 1;
    sim.world.rides.cols.ageMonths[slot] = 36;
    sim.world.rides.cols.createdTick[slot] = 0;
    sim.world.tick = 600_000;
    triggerRideBreakdown(sim.world, rideId, BreakdownReason.ControlFailure);
    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Broken);

    sim.enqueue({ type: 'placePath', x: 16, y: 16 });
    sim.step();
    expect(dropLitter(sim.world, 16, 16, LitterKind.Vomit)).toBe(true);
    expect(sim.world.litter.count).toBe(1);

    sim.enqueue({ type: 'spawnGuests', count: 5 });
    sim.step();
    for (let s = 0; s < sim.world.guests.count; s++) {
      sim.world.guests.cols.happiness[s] = 40;
      sim.world.guests.cols.energy[s] = 30;
      sim.world.guests.cols.cash[s] = 500;
    }

    sim.enqueue({ type: 'cheat', action: { type: 'fixAllRides' } });
    sim.enqueue({ type: 'cheat', action: { type: 'renewAllRides' } });
    sim.enqueue({ type: 'cheat', action: { type: 'clearAllLitter' } });
    sim.enqueue({ type: 'cheat', action: { type: 'happyGuests' } });
    sim.enqueue({ type: 'cheat', action: { type: 'fullEnergyGuests' } });
    sim.enqueue({ type: 'cheat', action: { type: 'giveGuestsCash', cents: 10_000 } });
    sim.step();

    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Open);
    expect(sim.world.rides.cols.ageMonths[slot]).toBe(0);
    expect(sim.world.rides.cols.reliability[slot]).toBe(100);
    expect(sim.world.litter.count).toBe(0);
    for (let s = 0; s < sim.world.guests.count; s++) {
      expect(sim.world.guests.cols.happiness[s]).toBe(255);
      expect(sim.world.guests.cols.energy[s]).toBe(255);
      expect(sim.world.guests.cols.cash[s]).toBe(10_500);
    }

    // Weather freeze locks weather across 4,000+ ticks
    sim.enqueue({ type: 'cheat', action: { type: 'setWeather', kind: WeatherKind.Rain } });
    sim.enqueue({ type: 'cheat', action: { type: 'setFreezeWeather', enabled: true } });
    sim.step();
    sim.world.weather.ticksUntilChange = 1;
    run(sim, 200);
    expect(sim.world.weather.kind).toBe(WeatherKind.Rain);

    // Time of Day freeze yields distinct Day / Golden Hour / Night atmospheres independent of tick
    const dayAt = atmosphereAt(
      0,
      WeatherKind.Sunny,
      true,
      false,
      frozenHourForMode(TimeOfDayFreeze.Day),
    );
    const goldenAt = atmosphereAt(
      0,
      WeatherKind.Sunny,
      true,
      false,
      frozenHourForMode(TimeOfDayFreeze.GoldenHour),
    );
    const nightAt = atmosphereAt(
      0,
      WeatherKind.Sunny,
      true,
      false,
      frozenHourForMode(TimeOfDayFreeze.Night),
    );
    expect(dayAt.light).toBe(0);
    expect(goldenAt.light).toBeGreaterThan(0.2);
    expect(nightAt.light).toBe(1);
    expect(nightAt).toEqual(
      atmosphereAt(12345, WeatherKind.Sunny, false, true, frozenHourForMode(TimeOfDayFreeze.Night)),
    );
  });

  it('preserves Save v59 and round-trips optional cheat toggles cleanly', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
    const sim = flatOwnedSim();
    const cleanBytes = serialize(sim.world);
    const cleanRestored = deserialize(cleanBytes);
    expect(hashWorld(cleanRestored)).toBe(hashWorld(sim.world));
    expect(cleanRestored.cheats.zeroClearance).toBe(false);

    sim.enqueue({ type: 'cheat', action: { type: 'setZeroClearance', enabled: true } });
    sim.enqueue({ type: 'cheat', action: { type: 'setFreezeWeather', enabled: true } });
    sim.enqueue({
      type: 'cheat',
      action: { type: 'setTimeOfDayFreeze', mode: TimeOfDayFreeze.GoldenHour },
    });
    sim.step();

    const cheatBytes = serialize(sim.world);
    const restored = deserialize(cheatBytes);
    expect(restored.cheats).toEqual({
      zeroClearance: true,
      noMoney: false,
      freezeWeather: true,
      timeOfDayFreeze: TimeOfDayFreeze.GoldenHour,
    });
    expect(hashWorld(restored)).toBe(hashWorld(sim.world));
  });

  it('guards cheats in multiplayer sessions and scales scheduler cleanly at 8x/16x Hyper-Speed', () => {
    expect(
      readCommand({ type: 'cheat', action: { type: 'addCash', cents: 1_000_000 } }),
    ).toBeNull();

    const posted: FromWorker[] = [];
    let now = 0;
    const runner = new SimRunner({ post: (m) => posted.push(m) }, () => now);
    runner.handle({ type: 'init', seed: 1, width: 24, height: 24, initialGuests: 0 });
    runner.handle({ type: 'setSharedPark', enabled: true });
    runner.handle({
      type: 'command',
      command: { type: 'cheat', action: { type: 'setCash', cents: 999_999 } },
    });
    now = 50;
    runner.pump();
    const snap = posted.findLast((m) => m.type === 'snapshot');
    expect(snap?.type === 'snapshot' && snap.snapshot.park.cash).not.toBe(999_999);

    const sched = new FixedStepScheduler(8);
    sched.speed = 16;
    sched.advance(0);
    expect(sched.advance(50)).toBe(32); // 50ms * 16 / 25ms = 32 ticks cleanly without dropping!
    sched.speed = 8;
    expect(sched.advance(100)).toBe(16); // 50ms * 8 / 25ms = 16 ticks cleanly!
  });
});
