import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readCommand } from '../multiplayer/commands';
import { captureView, diffView, Replica } from '../multiplayer/view';
import { decode, encode } from '../multiplayer/serialization';
import { AnimalFlag } from '../sim/zoo/animal-store';
import { ZooResult } from '../sim/zoo/commands';
import { AnimalInfo } from '../worker/animal-snapshot';
import { FeedbackDomain } from '../sim/core/feedback';
import { hashWorld } from '../sim/core/hash';
import { Simulation } from '../sim/core/simulation';
import { completedMonthTotal, LedgerCategory, post, rollMonth } from '../sim/economy/ledger';
import { flatWorld } from '../sim/integration/fixtures';
import { applyScenario } from '../sim/scenario/scenario';
import { parseScenarioFile } from '../sim/scenario/scenario-file';
import { StaffKind } from '../sim/staff/staff-store';
import { TICK_MS } from '../sim/core/constants';
import type { FromWorker } from '../worker/protocol';
import { SimRunner } from '../worker/sim-runner';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';
import { deserialize, serialize, summarizeSave } from './save';
import type { ViewUpdate } from '../multiplayer/view';
import scenarioJson from '../sim/scenario/scenarios/puffin-point.json';

function parkWithAnimal() {
  const sim = new Simulation(flatWorld(8, 84));
  sim.world.scenario.zoo = { enabled: true };
  const animals = sim.world.animals;
  animals.spawn();
  const animalId = animals.slotToId[animals.spawn()]!;
  animals.despawnSlot(0);
  // Slot zero now holds stable id one.
  animals.cols.species[0] = 3;
  animals.cols.x[0] = 250;
  animals.cols.y[0] = 310;
  animals.cols.z[0] = 12;
  animals.cols.state[0] = 2;
  animals.cols.heading[0] = 1;
  animals.cols.flags[0] = AnimalFlag.Juvenile;
  animals.cols.hunger[0] = 214;
  animals.cols.happiness[0] = 220;
  animals.cols.exhibit[0] = 7;
  sim.world.exhibitMetadata.set(7, { name: 'Upper meadow', quarantined: true, anchorTile: 15 });
  sim.world.exhibitMetadata.nextId = 8;
  const staff = sim.world.staff.spawn();
  sim.world.staff.cols.kind[staff] = StaffKind.Handyman;
  sim.world.staff.cols.orderFlags[staff] = (1 << 12) | 2;
  return { sim, animalId };
}

describe('zoo foundations', () => {
  it('continues a genuine v43 park with the original hash and historical ledger', () => {
    const source = gunzipSync(
      readFileSync(new URL('./fixtures/non-zoo-v43.ocsave.gz', import.meta.url)),
    );
    expect(summarizeSave(source).version).toBe(43);
    const world = deserialize(source);
    delete world.scenario.zoo;
    const sim = new Simulation(world);
    expect(hashWorld(world)).toBe(835224022);
    expect(completedMonthTotal(world.economy, LedgerCategory.Admission, 1)).toBe(500);
    expect(completedMonthTotal(world.economy, LedgerCategory.Land, 0)).toBe(-100);
    const migrated = serialize(world);
    expect(summarizeSave(migrated).version).toBeGreaterThan(43);
    const reloaded = deserialize(migrated);
    delete reloaded.scenario.zoo;
    const resumed = new Simulation(reloaded);
    for (let i = 0; i < 128; i++) {
      sim.step();
      resumed.step();
    }
    expect(hashWorld(sim.world)).toBe(4077075603);
    expect(hashWorld(resumed.world)).toBe(4077075603);
  });

  it.each([43, 44, 45, 46])('allows hiring a zookeeper after importing a v%i park', (version) => {
    const world = flatWorld(8, 84);
    if (version === 45) world.scenario.zoo = { enabled: false };
    else delete world.scenario.zoo;
    const bytes = withoutColumns(serialize(world), version, allWorldViews(world), []);
    const sim = new Simulation(deserialize(bytes));
    sim.enqueue({ type: 'hireStaff', kind: StaffKind.Zookeeper });
    sim.applyPendingCommands();
    expect(sim.world.staff.cols.kind[0]).toBe(StaffKind.Zookeeper);
  });

  it('persists zoo data, staff order bits and multiple months of totals', () => {
    const { sim, animalId } = parkWithAnimal();
    post(sim.world.economy, LedgerCategory.Admission, 1400);
    rollMonth(sim.world.economy);
    post(sim.world.economy, LedgerCategory.Interest, -500);
    rollMonth(sim.world.economy);
    post(sim.world.economy, LedgerCategory.ShopSales, 45);

    const loaded = deserialize(serialize(sim.world));
    expect(loaded.animals.isAlive(animalId)).toBe(true);
    expect(loaded.animals.cols.hunger[loaded.animals.idToSlot[animalId]]).toBe(214);
    expect(loaded.exhibitMetadata.get(7)).toEqual({
      name: 'Upper meadow',
      quarantined: true,
      anchorTile: 15,
    });
    expect(loaded.exhibitMetadata.nextId).toBe(8);
    expect(loaded.exhibits.exhibitOf(0)).toBe(0);
    expect(loaded.staff.cols.orderFlags[0]).toBe(4098);
    expect(completedMonthTotal(loaded.economy, LedgerCategory.Admission, 1)).toBe(1400);
    expect(completedMonthTotal(loaded.economy, LedgerCategory.Interest, 0)).toBe(-500);
    expect(loaded.economy.monthlyTotals[LedgerCategory.ShopSales]).toBe(45);
    expect(hashWorld(loaded)).toBe(hashWorld(sim.world));
    const before = hashWorld(loaded);
    loaded.animals.cols.hunger[0]--;
    expect(hashWorld(loaded)).not.toBe(before);
  });

  it.each([44, 45])(
    'loads v%i animals and metadata and initializes keeper maintenance',
    (version) => {
      const { sim, animalId } = parkWithAnimal();
      const world = sim.world;
      const legacy = withoutColumns(serialize(world), version, allWorldViews(world), []);
      const loaded = deserialize(legacy);
      expect(loaded.animals.isAlive(animalId)).toBe(true);
      expect(loaded.exhibitMetadata.get(7)?.name).toBe('Upper meadow');
      expect(loaded.keepers.assignments.size).toBe(0);
      expect(loaded.keepers.food.size).toBe(0);
      expect(hashWorld(loaded)).toBe(hashWorld(world));
    },
  );

  it('enables Zoo commands for scenarios with or without a legacy opt-in', () => {
    const apply = (zoo?: unknown) => {
      const world = flatWorld(8, 84);
      applyScenario(
        world,
        parseScenarioFile({ ...scenarioJson, ...(zoo === undefined ? {} : { zoo }) }),
      );
      return world;
    };
    for (const legacyFlag of [undefined, { enabled: false }, { enabled: true }]) {
      const sim = new Simulation(apply(legacyFlag));
      sim.enqueue({ type: 'hireStaff', kind: StaffKind.Zookeeper });
      sim.applyPendingCommands();
      expect(sim.world.staff.cols.kind[0]).toBe(StaffKind.Zookeeper);
    }
    expect(() => apply({ enabled: 'yes' })).toThrow(/zoo.enabled/);
  });

  it('accepts a plain peer command and reports an unknown exhibit through feedback', () => {
    const value = { type: 'zoo', action: { type: 'renameExhibit', exhibitId: 7, name: 'Meadow' } };
    expect(readCommand({ ...value, action: { ...value.action, exhibitId: -1 } })).toBeNull();
    expect(readCommand({ ...value, action: { type: 'unknown' } })).toBeNull();
    expect(readCommand(value)).toEqual(value);
    const command = readCommand(value)!;
    const sim = new Simulation(flatWorld(8, 84));
    const before = hashWorld(sim.world);
    sim.enqueue(command);
    sim.applyPendingCommands();
    expect(sim.world.feedback.domain).toBe(FeedbackDomain.Zoo);
    expect(sim.world.feedback.code).toBe(ZooResult.NotFound);
    expect(hashWorld(sim.world)).toBe(before);
  });

  it('transfers live animal rows through the worker and replicates them after recycling', () => {
    const { sim, animalId } = parkWithAnimal();
    const messages: FromWorker[] = [];
    let now = 0;
    const runner = new SimRunner(
      {
        post(msg, transfer) {
          messages.push(structuredClone(msg, { transfer }));
          if (msg.type === 'snapshot') {
            expect(msg.snapshot.animals.data.byteLength).toBe(0);
            expect(msg.snapshot.animalIds.byteLength).toBe(0);
            expect(msg.snapshot.animalInfo.byteLength).toBe(0);
          }
        },
      },
      () => now,
    );
    runner.handle({ type: 'init', seed: 1, width: 8, height: 8, initialGuests: 0 });
    runner.handle({ type: 'load', bytes: serialize(sim.world) });
    runner.pump();
    now += TICK_MS * 2;
    runner.pump();
    const map = messages
      .slice()
      .reverse()
      .find((message) => message.type === 'map')!;
    const snapshot = messages
      .slice()
      .reverse()
      .find((message) => message.type === 'snapshot')!.snapshot;
    const view = captureView(map, snapshot, { name: 'Test park', paused: false });
    expect(snapshot.animals.count).toBe(1);
    expect(snapshot.animalIds[0]).toBe(animalId);
    snapshot.animals.data.fill(0);
    snapshot.animalInfo.fill(0);
    snapshot.animalIds.fill(0);
    runner.handle({ type: 'recycle', snapshot });

    const update = decode<ViewUpdate>(encode(diffView(1, null, view)));
    const peer = new Replica().apply(update)!.snapshot;
    expect([...peer.animals.data]).toEqual([250, 310, 12, (3 << 16) | (2 << 8) | (1 << 2) | 1]);
    expect([...peer.animalIds]).toEqual([animalId]);
    expect(peer.scenario.zooEnabled).toBe(true);
    expect(peer.animalInfo[AnimalInfo.Exhibit]).toBe(7);
    expect(peer.animalInfo[AnimalInfo.Happiness]).toBe(220);
    expect(peer.animalInfo[AnimalInfo.Hunger]).toBe(214);
    expect(peer.staffOrders[0]).toBe(4098);
  });
});
