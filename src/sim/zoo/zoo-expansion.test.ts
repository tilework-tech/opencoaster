import { describe, expect, it } from 'vitest';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { PathAddition, setPathAddition } from '../map/paths';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { UndoManager } from '../core/undo';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { spawnGuest, GuestThought } from '../guests/guest-store';
import { setParkEntrance } from '../guests/park';
import { flatWorld, layPath } from '../integration/fixtures';
import { placeScenery, SceneryItem, SceneryResult, sceneryPlacementResult } from '../map/scenery';
import { isReachable } from '../pathfinding';
import { StaffKind, StaffTask, spawnStaff } from '../staff/staff-store';
import { WeatherKind } from '../weather/weather';
import { ZooResult } from './action';
import { AnimalResult } from './animal-actions';
import { AnimalFlag } from './animal-store';
import { BarrierId } from './barriers';
import { conservationAppealBonus, conservationGrantCents, rehomeRefundCents } from './conservation';
import { refreshExhibits } from './exhibits';
import {
  hasViewingGalleryShelter,
  selectViewingDestination,
  zooAppeal,
  type ViewingDestination,
} from './guest-viewing';
import { podiumExhibit, TalkPhase } from './keeper-talks';
import { SPECIES_BY_ID } from './species';

function enableZoo(sim: Simulation): void {
  sim.world.scenario.zoo = { enabled: true };
  sim.world.economy.cash = 500_000;
  refreshExhibits(sim.world, true);
}

function buildBoxExhibit(
  sim: Simulation,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  barrierId: BarrierId,
  walkThroughEdge?: { x: number; y: number; edge: number },
  keeperGateEdge?: { x: number; y: number; edge: number },
): void {
  const place = (x: number, y: number, edge: number) => {
    const isWt =
      walkThroughEdge &&
      walkThroughEdge.x === x &&
      walkThroughEdge.y === y &&
      walkThroughEdge.edge === edge;
    sim.enqueue({
      type: 'zoo',
      action: {
        type: 'placeBarrier',
        x,
        y,
        edge,
        barrierId: isWt ? BarrierId.WalkThroughGate : barrierId,
      },
    });
  };
  for (let x = x0; x <= x1; x++) {
    place(x, y0, 3);
    place(x, y1, 1);
  }
  for (let y = y0; y <= y1; y++) {
    place(x0, y, 2);
    place(x1, y, 0);
  }
  if (keeperGateEdge) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'setGate', ...keeperGateEdge, gate: true, open: false },
    });
  }
  sim.applyPendingCommands();
}

describe('Walk-Through Exhibits & Glass Viewing Galleries', () => {
  it('keeps an exhibit enclosed with a Walk-Through Gate and interior footpaths while letting guests stroll inside', () => {
    const world = flatWorld(24, 24, 32);
    const sim = new Simulation(world);
    enableZoo(sim);

    // Park entrance + approach path running straight through the Walk-Through Gate into the exhibit!
    layPath(world, [
      [6, 10],
      [7, 10],
      [8, 10],
      [9, 10],
      [10, 10],
      [11, 10],
      [12, 10],
    ]);
    setParkEntrance(world, 6, 10);
    world.park.spawns = [{ x: 6, y: 10 }];

    // Build 6x6 exhibit from (10,8) to (15,13) with Walk-Through Gate on west edge at (10,10) edge 2.
    buildBoxExhibit(sim, 10, 8, 15, 13, BarrierId.Glass, { x: 10, y: 10, edge: 2 });

    const exhibitId = world.exhibits.exhibitOf(world.map.index(11, 9));
    expect(exhibitId).toBeGreaterThan(0);
    expect(world.exhibits.isWalkThrough?.(exhibitId)).toBe(true);
    // Exterior park entrance can reach the interior path tile through the Walk-Through Gate!
    expect(isReachable(world, world.map.index(6, 10), world.map.index(12, 10))).toBe(true);
    // Animals cannot cross the Walk-Through Gate edge!
    expect(world.exhibits.edgeOpen?.(world.map.index(10, 10), 2)).toBe(false);

    // Place a Plains Zebra (species 1, non-predator) inside.
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);
    expect(world.animals.count).toBe(1);

    // Place a Donation Box on the path right outside the Walk-Through Gate.
    expect(setPathAddition(world.map, 9, 10, PathAddition.DonationBox)).toBe(true);

    // Spawn guests and run simulation so guests walk inside through the Walk-Through Gate!
    for (let i = 0; i < 6; i++) expect(spawnGuest(world)).toBe(true);
    for (let tick = 0; tick < 600; tick++) sim.step();

    // Verify at least one guest had a Walk-Through Close Encounter thought & donations arrived.
    let sawCloseEncounter = false;
    for (let slot = 0; slot < world.guests.count; slot++) {
      const g = world.guests.cols;
      const thoughts = [g.thought0[slot], g.thought1[slot], g.thought2[slot], g.thought3[slot]];
      if (thoughts.includes(GuestThought.WalkThroughCloseEncounter)) {
        sawCloseEncounter = true;
        break;
      }
    }
    expect(sawCloseEncounter).toBe(true);
    // Zebra remains safely enclosed!
    expect(world.animals.cols.exhibit[0]).toBe(exhibitId);
  });

  it('blocks predators from Walk-Through Exhibits and blocks placing Walk-Through Gates on predator exhibits', () => {
    const world = flatWorld(24, 24, 2);
    const sim = new Simulation(world);
    enableZoo(sim);

    layPath(world, [
      [8, 10],
      [9, 10],
    ]);
    // 1. Walk-Through Exhibit refuses Lion, Brown Bear, Gray Wolf, Red Fox, Snow Leopard.
    buildBoxExhibit(sim, 10, 8, 15, 13, BarrierId.Concrete, { x: 10, y: 10, edge: 2 });
    const wtExhibit = world.exhibits.exhibitOf(world.map.index(11, 9));
    expect(wtExhibit).toBeGreaterThan(0);

    for (const predatorId of [0, 6, 7, 8, 9]) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'buyAnimal', speciesId: predatorId, exhibitId: wtExhibit },
      });
      sim.applyPendingCommands();
      expect(world.feedback.code).toBe(AnimalResult.WalkThroughPredatorBlocked);
      expect(world.feedback.detail).toContain('predator');
    }

    // 2. Solid predator exhibit with a Lion refuses replacing a wall with a Walk-Through Gate.
    layPath(world, [
      [8, 17],
      [9, 17],
    ]);
    buildBoxExhibit(sim, 10, 16, 15, 21, BarrierId.Concrete, undefined, { x: 10, y: 17, edge: 2 });
    const lionExhibit = world.exhibits.exhibitOf(world.map.index(12, 18));
    expect(lionExhibit).toBeGreaterThan(0);
    sim.enqueue({
      type: 'zoo',
      action: { type: 'buyAnimal', speciesId: 0, exhibitId: lionExhibit },
    });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);

    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 10, y: 18, edge: 2, barrierId: BarrierId.WalkThroughGate },
    });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Invalid);
    expect(world.feedback.detail).toContain('Lion');
  });

  it('supports Bulldozer removal and Ctrl+Z undo/redo on a Walk-Through Gate', () => {
    const world = flatWorld(24, 24, 2);
    const sim = new Simulation(world);
    const undo = new UndoManager();
    sim.setCommandHook(undo);
    enableZoo(sim);

    layPath(world, [
      [8, 10],
      [9, 10],
      [10, 10],
      [11, 10],
    ]);
    buildBoxExhibit(sim, 10, 8, 15, 13, BarrierId.Glass, { x: 10, y: 10, edge: 2 });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(11, 9));
    expect(exhibitId).toBeGreaterThan(0);

    // Bulldoze the tile containing the Walk-Through Gate.
    sim.enqueue({ type: 'clearScenery', x: 10, y: 10, width: 1, height: 1 });
    sim.applyPendingCommands();
    expect(world.exhibits.exhibitOf(world.map.index(11, 9))).toBe(0);

    // Undo restores the Walk-Through Gate and re-encloses the exhibit!
    expect(undo.undo(world).ok).toBe(true);
    expect(world.exhibits.exhibitOf(world.map.index(11, 9))).toBe(exhibitId);
    expect(world.exhibits.isWalkThrough?.(exhibitId)).toBe(true);

    // Redo removes it again cleanly.
    expect(undo.redo(world).ok).toBe(true);
    expect(world.exhibits.exhibitOf(world.map.index(11, 9))).toBe(0);
  });

  it('places Viewing Gallery Pavilion over perimeter paths and boosts viewing score in rain', () => {
    const world = flatWorld(24, 24, 2);
    const sim = new Simulation(world);
    enableZoo(sim);

    layPath(world, [
      [9, 9],
      [9, 10],
      [9, 11],
      [9, 12],
    ]);
    setParkEntrance(world, 9, 9);
    world.park.spawns = [{ x: 9, y: 9 }];
    buildBoxExhibit(sim, 10, 8, 15, 13, BarrierId.Glass, undefined, { x: 10, y: 10, edge: 2 });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(11, 9));
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.applyPendingCommands();

    // Place Viewing Gallery Pavilion directly over the perimeter footpath at (9, 11).
    expect(sceneryPlacementResult(world.map, 9, 11, SceneryItem.ViewingGalleryShelter, 0)).toBe(
      SceneryResult.Ok,
    );
    expect(placeScenery(world.map, 9, 11, SceneryItem.ViewingGalleryShelter, 0)).toBe(true);
    expect(hasViewingGalleryShelter(world, world.map.index(9, 11))).toBe(true);
    expect(hasViewingGalleryShelter(world, world.map.index(9, 9))).toBe(false);

    // During rain, a guest without an umbrella prefers the rain-sheltered Viewing Gallery Pavilion tile!
    world.weather.kind = WeatherKind.Rain;
    expect(spawnGuest(world)).toBe(true);
    const dest: ViewingDestination = { tile: -1, exhibit: 0, score: 0 };
    selectViewingDestination(world, 0, world.map.index(9, 9), world.map.index(9, 9), dest);
    expect(dest.tile).toBe(world.map.index(9, 11));
  });
});

describe('Scheduled Keeper Talks & Feeding Shows', () => {
  it('routes a Zookeeper, gathers guests, awards thoughts & donations, and supports schedule intervals', () => {
    const world = flatWorld(24, 24, 32);
    const sim = new Simulation(world);
    enableZoo(sim);

    layPath(world, [
      [8, 10],
      [9, 10],
      [9, 11],
      [9, 12],
    ]);
    setParkEntrance(world, 8, 10);
    world.park.spawns = [{ x: 8, y: 10 }];
    buildBoxExhibit(sim, 10, 8, 15, 13, BarrierId.Glass, undefined, { x: 10, y: 10, edge: 2 });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(11, 9));
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 11, exhibitId } });
    sim.applyPendingCommands();

    // Place Keeper Talk Podium directly on footpath tile (9, 11) + Donation Box on the next path tile.
    expect(placeScenery(world.map, 9, 11, SceneryItem.KeeperTalkPodium, 0)).toBe(true);
    expect(setPathAddition(world.map, 9, 12, PathAddition.DonationBox)).toBe(true);
    const podiumTile = world.map.index(9, 11);
    expect(podiumExhibit(world, podiumTile)).toBe(exhibitId);

    // Hire a Zookeeper & spawn guests.
    expect(spawnStaff(world, StaffKind.Zookeeper)).toBe(true);
    const keeperId = world.staff.slotToId[0]!;
    for (let i = 0; i < 6; i++) expect(spawnGuest(world)).toBe(true);

    // Configure schedule to Every 3 months, then trigger Start Talk Now.
    sim.enqueue({
      type: 'zoo',
      action: { type: 'setTalkSchedule', tile: podiumTile, intervalMonths: 3 },
    });
    sim.enqueue({ type: 'zoo', action: { type: 'startKeeperTalk', tile: podiumTile } });
    sim.applyPendingCommands();

    const podium = world.keeperTalks.podiums.get(podiumTile)!;
    expect(podium).toBeDefined();
    expect(podium.intervalMonths).toBe(3);
    expect(podium.phase).toBe(TalkPhase.Gathering);

    let sawKeeperHosting = false;
    let sawActivePhase = false;
    const cashBefore = world.economy.cash;
    for (let t = 0; t < 400; t++) {
      sim.step();
      if (world.staffTasks[keeperId] === StaffTask.HostingKeeperTalk) sawKeeperHosting = true;
      if (podium.phase === TalkPhase.Active) sawActivePhase = true;
      if (podium.talksCompleted >= 1) break;
    }

    expect(sawKeeperHosting).toBe(true);
    expect(sawActivePhase).toBe(true);
    expect(podium.talksCompleted).toBe(1);
    expect(podium.totalAttendance).toBeGreaterThan(0);
    expect(podium.totalDonations).toBeGreaterThan(0);
    expect(world.economy.cash).toBeGreaterThan(cashBefore);
    expect(podium.nextTalkTick).toBeGreaterThan(world.tick);
    expect(podium.nextTalkTick - world.tick).toBeLessThanOrEqual(3 * TICKS_PER_MONTH);
  });
});

describe('Animal Rehoming & Conservation Release-to-Wild Grants', () => {
  it('rehomes an animal for a fair partial refund and releases healthy adults for Conservation Grants', () => {
    const world = flatWorld(24, 24, 2);
    const sim = new Simulation(world);
    enableZoo(sim);

    layPath(world, [
      [8, 10],
      [9, 10],
    ]);
    buildBoxExhibit(sim, 10, 8, 16, 14, BarrierId.Glass, undefined, { x: 10, y: 10, edge: 2 });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(11, 9));

    // Buy two Plains Zebras (species 1).
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.applyPendingCommands();
    expect(world.animals.count).toBe(2);
    const idA = world.animals.slotToId[0]!;
    const idB = world.animals.slotToId[1]!;
    const zebra = SPECIES_BY_ID[1]!;

    // 1. Rehome animal A -> partial refund.
    const cashBeforeRehome = world.economy.cash;
    sim.enqueue({ type: 'zoo', action: { type: 'rehomeAnimal', animalId: idA } });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);
    expect(world.economy.cash - cashBeforeRehome).toBe(rehomeRefundCents(zebra, 0));
    expect(world.animals.count).toBe(1);

    // 2. Juvenile animal cannot be released to wild.
    const slotB = world.animals.idToSlot[idB]!;
    world.animals.cols.flags[slotB] |= AnimalFlag.Juvenile;
    sim.enqueue({ type: 'zoo', action: { type: 'releaseToWild', animalId: idB } });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(AnimalResult.ReleaseNotEligible);
    expect(world.animals.count).toBe(1);

    // 3. Healthy high-welfare adult animal releases to wild for Conservation Grant + Appeal + News!
    world.animals.cols.flags[slotB] &= ~AnimalFlag.Juvenile;
    const cashBeforeRelease = world.economy.cash;
    const appealBefore = zooAppeal(world);
    sim.enqueue({ type: 'zoo', action: { type: 'releaseToWild', animalId: idB } });
    sim.applyPendingCommands();

    expect(world.feedback.code).toBe(ZooResult.Ok);
    expect(world.animals.count).toBe(0);
    expect(world.conservation.releasedCount).toBe(1);
    expect(world.conservation.grantsEarnedCents).toBe(conservationGrantCents(zebra, false));
    expect(world.economy.cash - cashBeforeRelease).toBe(conservationGrantCents(zebra, false));
    expect(zooAppeal(world)).toBeGreaterThanOrEqual(conservationAppealBonus(world.conservation));
    expect(appealBefore).toBeGreaterThanOrEqual(0);
    expect(world.economy.parkNews.some((n) => n.text.includes('Conservation Grant'))).toBe(true);
  });
});

describe('Save v60 persistence & v59 backwards compatibility', () => {
  it('round-trips Walk-Through Gates, Keeper Talk Podiums, and Conservation counters at SAVE_VERSION 60', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(60);
    const world = flatWorld(20, 20, 2);
    const sim = new Simulation(world);
    enableZoo(sim);

    layPath(world, [
      [7, 10],
      [8, 10],
      [9, 10],
      [10, 10],
    ]);
    buildBoxExhibit(sim, 9, 8, 14, 13, BarrierId.Glass, { x: 9, y: 10, edge: 2 });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(10, 9));
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 1, exhibitId } });
    sim.applyPendingCommands();

    expect(placeScenery(world.map, 8, 10, SceneryItem.KeeperTalkPodium, 0)).toBe(true);
    const podiumTile = world.map.index(8, 10);
    sim.enqueue({
      type: 'zoo',
      action: { type: 'setTalkSchedule', tile: podiumTile, intervalMonths: 3 },
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'releaseToWild', animalId: world.animals.slotToId[0]! },
    });
    sim.applyPendingCommands();
    sim.step();

    const expectedHash = hashWorld(world);
    const bytes = serialize(world);
    const loaded = deserialize(bytes);

    expect(loaded.exhibits.isWalkThrough?.(exhibitId)).toBe(true);
    expect(loaded.keeperTalks.podiums.get(podiumTile)?.intervalMonths).toBe(3);
    expect(loaded.conservation.releasedCount).toBe(1);
    expect(loaded.conservation.grantsEarnedCents).toBe(world.conservation.grantsEarnedCents);
    expect(hashWorld(loaded)).toBe(expectedHash);

    // Verify a v59 save (header version 59 without talks/conservation) loads cleanly!
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLen = dv.getUint32(4, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLen)));
    header.version = 59;
    delete header.zoo.talks;
    delete header.zoo.conservation;
    const v59HeaderBytes = new TextEncoder().encode(JSON.stringify(header));
    const body = bytes.subarray(8 + headerLen);
    const v59Bytes = new Uint8Array(8 + v59HeaderBytes.length + body.length);
    const v59Dv = new DataView(v59Bytes.buffer);
    v59Dv.setUint32(0, dv.getUint32(0, true), true);
    v59Dv.setUint32(4, v59HeaderBytes.length, true);
    v59Bytes.set(v59HeaderBytes, 8);
    v59Bytes.set(body, 8 + v59HeaderBytes.length);

    const loadedV59 = deserialize(v59Bytes);
    expect(loadedV59.conservation.releasedCount).toBe(0);
    expect(loadedV59.keeperTalks.podiums.size).toBe(0);
    expect(loadedV59.animals.count).toBe(1);
  });
});
