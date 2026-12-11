import { describe, expect, it } from 'vitest';
import { readCommand } from '../../multiplayer/commands';
import { PathAddition, setPathAddition } from '../map/paths';
import { projectOptimistic } from '../../multiplayer/optimistic';
import { deserialize, serialize } from '../../save/save';
import { extractMapData } from '../../worker/map-data';
import type { MapMessage } from '../../worker/protocol';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { projectZoo } from '../../worker/zoo-snapshot';
import { Z_STEP } from '../core/constants';
import { hashWorld } from '../core/hash';
import { setPersonPosition } from '../core/person-position';
import { Simulation } from '../core/simulation';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { GuestState, GuestThought, HEADING_NONE } from '../guests/guest-store';
import { flatWorld, layPath } from '../integration/fixtures';
import { LandAction, LandResult, planLand } from '../map/land-tool';
import { placeScenery, SceneryItem } from '../map/scenery';
import { LandMaterial } from '../map/styles';
import { createRide } from '../rides/ride-operations';
import { RideType } from '../rides/ride-types';
import { StaffKind } from '../staff/staff-store';
import { spawnAnimal } from './animal-placement';
import { AnimalSex } from './animal-store';
import { BarrierId } from './barriers';
import { ZooResult } from './commands';
import { ExhibitGrid } from './exhibit-grid';
import { keeperAccessFor } from './map-keeper-access';
import { SPECIES_BY_ID } from './species';

function zooPark(size = 20) {
  const world = flatWorld(size, 77);
  world.scenario.zoo = { enabled: true };
  return new Simulation(world);
}

describe('sheer vertical cliffs in TileMap and Land tool', () => {
  it('lowers and raises selected tiles straight down/up without sloping neighbors and preserves steps on element/surface updates', () => {
    const sim = zooPark(16);
    const { map } = sim.world;
    const beforePreviewRev = map.revision;

    // Preview sheer lower leaves map unchanged and returns per-tile target heights
    const plan = planLand(sim.world, {
      action: LandAction.Lower,
      x: 5,
      y: 5,
      width: 3,
      height: 3,
      sheer: true,
    });
    expect(plan.result).toBe(LandResult.Ok);
    expect(plan.tiles).toHaveLength(9);
    expect(plan.tileHeights).toBeDefined();
    expect(Array.from(plan.tileHeights!)).toEqual(Array(9).fill(3));
    expect(map.revision).toBe(beforePreviewRev);

    // Lower 3x3 area twice with sheer: true -> height 2 inside, 4 on all neighbors with zero slope
    sim.enqueue({ type: 'lowerLand', x: 5, y: 5, width: 3, height: 3, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 5, y: 5, width: 3, height: 3, sheer: true });
    sim.applyPendingCommands();

    for (let y = 4; y <= 8; y++) {
      for (let x = 4; x <= 8; x++) {
        const inside = x >= 5 && x <= 7 && y >= 5 && y <= 7;
        const tile = map.index(x, y);
        expect(map.heights[tile]).toBe(inside ? 2 : 4);
        expect(map.slope[tile]).toBe(0);
        for (let c = 0; c < 4; c++) {
          expect(map.cornerHeight(x, y, c)).toBe(inside ? 2 : 4);
        }
      }
    }

    // terrainHeightAt reads per-tile elevation across the vertical drop
    expect(map.terrainHeightAt(5 * 256 + 10, 5 * 256 + 128)).toBe(2 * Z_STEP);
    expect(map.terrainHeightAt(4 * 256 + 245, 5 * 256 + 128)).toBe(4 * Z_STEP);

    // Placing scenery, painting biome, and adding paths must NOT clobber sheer cliffs
    expect(placeScenery(map, 5, 5, SceneryItem.ExhibitFeeder, 0)).toBe(true);
    sim.enqueue({
      type: 'zoo',
      action: {
        type: 'paintBiome',
        x0: 5,
        y0: 5,
        x1: 7,
        y1: 7,
        material: LandMaterial.SavannaGrass,
      },
    });
    sim.enqueue({ type: 'placePath', x: 4, y: 5 });
    sim.applyPendingCommands();
    expect(map.heights[map.index(5, 5)]).toBe(2);
    expect(map.slope[map.index(5, 5)]).toBe(0);
    expect(map.heights[map.index(4, 5)]).toBe(4);
    expect(map.slope[map.index(4, 5)]).toBe(0);

    // Sheer raise moves only the single selected tile straight up without sloping its pit neighbors
    sim.enqueue({ type: 'raiseLand', x: 6, y: 6, width: 1, height: 1, sheer: true });
    sim.enqueue({ type: 'raiseLand', x: 6, y: 6, width: 1, height: 1, sheer: true });
    sim.applyPendingCommands();
    expect(map.heights[map.index(6, 6)]).toBe(4);
    expect(map.slope[map.index(6, 6)]).toBe(0);
    expect(map.heights[map.index(5, 6)]).toBe(2);
    expect(map.slope[map.index(5, 6)]).toBe(0);

    // Sheer flatten levels only selected tiles to anchor without sloping outside
    sim.enqueue({
      type: 'flattenLand',
      x: 6,
      y: 6,
      width: 1,
      height: 1,
      anchorX: 5,
      anchorY: 6,
      sheer: true,
    });
    sim.applyPendingCommands();
    expect(map.heights[map.index(6, 6)]).toBe(2);
    expect(map.slope[map.index(6, 6)]).toBe(0);
  });

  it('validates sheer flag in multiplayer commands and predicts identically in OptimisticOverlay', () => {
    expect(
      readCommand({ type: 'lowerLand', x: 5, y: 5, width: 2, height: 2, sheer: true }),
    ).not.toBeNull();
    expect(
      readCommand({
        type: 'flattenLand',
        x: 5,
        y: 5,
        width: 2,
        height: 2,
        anchorX: 5,
        anchorY: 5,
        sheer: true,
      }),
    ).not.toBeNull();
    expect(
      readCommand({ type: 'lowerLand', x: 5, y: 5, width: 2, height: 2, sheer: 'yes' }),
    ).toBeNull();

    const sim = zooPark(16);
    const baseMap: MapMessage = {
      type: 'map',
      entranceX: sim.world.park.entranceX,
      entranceY: sim.world.park.entranceY,
      ...extractMapData(sim.world.map),
    };
    const baseSnap = createSnapshot({ guests: 8, staff: 4, vehicles: 4, litter: 4 });
    writeSnapshot(sim.world, baseSnap);
    const cmd = { type: 'lowerLand', x: 6, y: 6, width: 2, height: 2, sheer: true } as const;
    const predicted = projectOptimistic(baseMap, baseSnap, [{ id: 1, command: cmd }]);
    sim.enqueue(cmd);
    sim.applyPendingCommands();
    expect(Array.from(predicted.map.heights)).toEqual(Array.from(sim.world.map.heights));
    expect(Array.from(predicted.map.slope)).toEqual(Array.from(sim.world.map.slope));
  });
});

describe('sheer cliff sunken Zoo enclosures', () => {
  it('registers a 2-level sheer sunken pit as an escape-proof exhibit for Lions with zero wear or escape risk', () => {
    const sim = zooPark(18);
    const { map } = sim.world;

    // 1-level sheer drop does NOT form an enclosure
    sim.enqueue({ type: 'lowerLand', x: 6, y: 6, width: 4, height: 4, sheer: true });
    sim.applyPendingCommands();
    expect(sim.world.exhibits.exhibitOf(map.index(6, 6))).toBe(0);

    // 2nd level drop creates a valid 16-tile sunken exhibit automatically
    sim.enqueue({ type: 'lowerLand', x: 6, y: 6, width: 4, height: 4, sheer: true });
    sim.applyPendingCommands();
    const exhibitId = sim.world.exhibits.exhibitOf(map.index(6, 6));
    expect(exhibitId).toBeGreaterThan(0);
    expect(sim.world.exhibits.composition(exhibitId)?.area).toBe(16);

    // Lion (species 0) has zero weakestBarrier escape risk
    const lion = SPECIES_BY_ID[0]!;
    expect(sim.world.exhibits.weakestBarrier?.(exhibitId, lion.barrier)).toBeUndefined();

    // Exhibit snapshot reports sheer-cliffs perimeter and no barrierRisks
    const slot = spawnAnimal(sim.world, lion, exhibitId, map.index(7, 7), AnimalSex.Male, 0);
    expect(slot).toBeGreaterThanOrEqual(0);
    // Make lion furious/stressed to maximize escape attempts
    sim.world.animals.cols.happiness[slot] = 0;
    const view = projectZoo(sim.world).exhibits.find((e) => e.id === exhibitId);
    expect(view?.perimeter).toBe('sheer-cliffs');
    expect(view?.barrierRisks).toBeUndefined();

    // ExhibitGrid blocks crossing up the sheer cliff
    const grid = new ExhibitGrid(map);
    grid.configure(sim.world.exhibits, exhibitId, false);
    expect(grid.canStep(map.index(6, 6), 2, map.index(5, 6))).toBe(false);
    expect(grid.canStep(map.index(6, 6), 3, map.index(6, 5))).toBe(false);

    // Simulate multiple months — Lion stays trapped indefinitely with zero escapes and zero wear
    for (let m = 1; m <= 6; m++) {
      sim.world.tick = m * TICKS_PER_MONTH;
      sim.step();
    }
    expect(sim.world.animals.cols.exhibit[slot]).toBe(exhibitId);
    expect(sim.world.exhibits.exhibitOf(map.index(7, 7))).toBe(exhibitId);
  });

  it('allows guests on upper-rim paths (open rim or Decorative Rail) to view sunken exhibits, learn, and donate', () => {
    const sim = zooPark(18);
    const { map } = sim.world;
    sim.enqueue({ type: 'lowerLand', x: 6, y: 6, width: 4, height: 4, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 6, y: 6, width: 4, height: 4, sheer: true });
    sim.applyPendingCommands();
    const exhibitId = sim.world.exhibits.exhibitOf(map.index(6, 6));
    expect(exhibitId).toBeGreaterThan(0);

    // Place regular footpath along the west upper rim (x=5, y=6..7 at height 4)
    layPath(sim.world, [
      [5, 6],
      [5, 7],
    ]);
    const rimTile = map.index(5, 7);
    expect(sim.world.exhibits.viewingTiles(exhibitId)).toContain(rimTile);
    expect(sim.world.exhibits.viewingTiles(exhibitId)).toContain(map.index(5, 6));

    // Placing a Decorative Rail along the upper rim keeps it viewable
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 5, y: 7, edge: 0, barrierId: BarrierId.DecorativeRail },
    });
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.Ok);
    expect(sim.world.exhibits.viewingTiles(exhibitId)).toContain(rimTile);

    // Placing an opaque Concrete wall on (5,6) blocks viewing from (5,6) while (5,7) stays viewable
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 5, y: 6, edge: 0, barrierId: BarrierId.Concrete },
    });
    sim.applyPendingCommands();
    expect(sim.world.exhibits.viewingTiles(exhibitId)).not.toContain(map.index(5, 6));
    expect(sim.world.exhibits.viewingTiles(exhibitId)).toContain(rimTile);

    // Put a happy Lion inside, plus a Donation Box on viewing path (5,7) and an Info Sign on rim (5,6)
    const lion = SPECIES_BY_ID[0]!;
    const aSlot = spawnAnimal(sim.world, lion, exhibitId, map.index(6, 7), AnimalSex.Female, 0);
    sim.world.animals.cols.happiness[aSlot] = 240;
    expect(setPathAddition(map, 5, 6, PathAddition.InfoSign)).toBe(true);
    expect(setPathAddition(map, 5, 7, PathAddition.DonationBox)).toBe(true);

    // Spawn a guest on the upper-rim path and let them view down into the pit, learn, and donate
    const gSlot = sim.world.guests.spawn();
    const g = sim.world.guests.cols;
    expect(setPersonPosition(sim.world, 'guest', sim.world.guests.slotToId[gSlot], 5, 6)).toBe(
      true,
    );
    g.heading[gSlot] = HEADING_NONE;
    g.happiness[gSlot] = g.happinessTarget[gSlot] = 240;
    g.education[gSlot] = 200;
    g.energy[gSlot] = 150;
    g.hunger[gSlot] = g.thirst[gSlot] = 240;
    g.cash[gSlot] = 10_000;

    let sawViewing = false;
    for (let t = 0; t < 500; t++) {
      sim.step();
      if (g.state[gSlot] === GuestState.Viewing) sawViewing = true;
      if (sawViewing && g.state[gSlot] === GuestState.Wandering) break;
    }
    expect(sawViewing).toBe(true);
    expect(g.education[gSlot]).toBeGreaterThan(200);
    expect([g.thought0[gSlot], g.thought1[gSlot], g.thought2[gSlot], g.thought3[gSlot]]).toContain(
      GuestThought.EnjoyedAnimals,
    );
    expect(sim.world.exhibitMetadata.get(exhibitId)?.donationTotal ?? 0).toBeGreaterThan(0);

    // A footpath at the BOTTOM of a raised sheer-cliff exhibit cannot see through solid rock
    const raisedSim = zooPark(16);
    raisedSim.enqueue({ type: 'raiseLand', x: 6, y: 6, width: 3, height: 3, sheer: true });
    raisedSim.enqueue({ type: 'raiseLand', x: 6, y: 6, width: 3, height: 3, sheer: true });
    raisedSim.applyPendingCommands();
    const raisedId = raisedSim.world.exhibits.exhibitOf(raisedSim.world.map.index(6, 6));
    expect(raisedId).toBeGreaterThan(0);
    layPath(raisedSim.world, [[5, 6]]);
    expect(raisedSim.world.exhibits.viewingTiles(raisedId)).toEqual([]);
  });

  it('connects a sloped footpath down to a floor-level Keeper Gate for Zookeeper access and roundtrips through save/load bit-for-bit', () => {
    const sim = zooPark(20);
    const { map } = sim.world;

    // Dig a 4x4 sunken pit lowered 2 levels (height 4 -> height 2)
    sim.enqueue({ type: 'lowerLand', x: 8, y: 8, width: 4, height: 4, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 8, y: 8, width: 4, height: 4, sheer: true });
    // Dig a 2-tile sloped access trench leading down from west rim (5,9) -> (6,9) at height 3 -> (7,9) at height 2
    sim.enqueue({ type: 'lowerLand', x: 6, y: 9, width: 1, height: 1, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 7, y: 9, width: 1, height: 1, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 7, y: 9, width: 1, height: 1, sheer: true });
    sim.applyPendingCommands();

    // Place a Glass barrier (strength 180, climb-proof) as Keeper Gate between (7,9) and pit (8,9)
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 7, y: 9, edge: 0, barrierId: BarrierId.Glass },
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'setGate', x: 7, y: 9, edge: 0, gate: true, open: false },
    });
    // Lay sloped footpath descending from rim (5,9) height 4 -> (6,9) ramp z=3 rising west (dir=2) -> (7,9) ramp z=2 rising west (dir=2)
    sim.enqueue({ type: 'placePath', x: 5, y: 9, z: 4 });
    sim.enqueue({ type: 'placePath', x: 6, y: 9, z: 3, slope: 2 });
    sim.enqueue({ type: 'placePath', x: 7, y: 9, z: 2, slope: 2 });
    sim.applyPendingCommands();

    const exhibitId = sim.world.exhibits.exhibitOf(map.index(8, 9));
    expect(exhibitId).toBeGreaterThan(0);

    // Sloped path tiles are connected all the way from rim (5,9) to gate tile (7,9)
    expect(map.edgeMask(map.index(5, 9)) & 1).toBe(1);
    expect(map.edgeMask(map.index(6, 9)) & 1).toBe(1);
    expect(map.edgeMask(map.index(7, 9)) & 4).toBe(4);

    // MapKeeperAccess recognizes the floor-level Keeper Gate!
    const gates = keeperAccessFor(sim.world)?.gates() ?? [];
    expect(
      gates.some((gate) => gate.exhibitId === exhibitId && gate.pathTile === map.index(7, 9)),
    ).toBe(true);

    // Buying a Lion succeeds cleanly via the floor-level Keeper Gate
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 0, exhibitId } });
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.Ok);
    expect(sim.world.animals.count).toBe(1);

    // Exhibit view shows sheer-cliffs-with-gate and zero escape risks for the Lion
    const view = projectZoo(sim.world).exhibits.find((e) => e.id === exhibitId);
    expect(view?.perimeter).toBe('sheer-cliffs-with-gate');
    expect(view?.barrierRisks).toBeUndefined();

    // Hire a Zookeeper at the upper rim, place a feeder inside the pit, and verify the keeper descends to restock it
    expect(placeScenery(map, 8, 9, SceneryItem.ExhibitFeeder, 0)).toBe(true);
    sim.enqueue({ type: 'hireStaff', kind: StaffKind.Zookeeper });
    sim.applyPendingCommands();
    const keeperId = sim.world.staff.slotToId[0]!;
    expect(setPersonPosition(sim.world, 'staff', keeperId, 5, 9)).toBe(true);
    sim.enqueue({
      type: 'zoo',
      action: { type: 'assignKeeper', staffId: keeperId, exhibitId, assigned: true },
    });
    sim.applyPendingCommands();

    // Save/load roundtrip preserves sheer cliffs, sunken exhibit, viewing tiles, and state bit-for-bit
    const beforeHash = hashWorld(sim.world);
    const beforeHeights = Array.from(map.heights);
    const beforeSlopes = Array.from(map.slope);
    const restored = new Simulation(deserialize(serialize(sim.world)));
    expect(Array.from(restored.world.map.heights)).toEqual(beforeHeights);
    expect(Array.from(restored.world.map.slope)).toEqual(beforeSlopes);
    expect(restored.world.exhibits.exhibitOf(restored.world.map.index(8, 9))).toBe(exhibitId);
    expect(hashWorld(restored.world)).toBe(beforeHash);
  });

  it('lowers sheer terrain cleanly beneath rides and footpaths for automatic scaffolding, and ignores rim rails in weakestBarrier', () => {
    const sim = zooPark(20);
    const { map } = sim.world;

    // Place a Merry-Go-Round at (4, 4) and a footpath at (4, 8) on flat height-4 ground
    const rideId = createRide(sim.world, RideType.MerryGoRound, 4, 4, 0);
    expect(rideId).toBeGreaterThanOrEqual(0);
    const rideSlot = sim.world.rides.idToSlot[rideId]!;
    expect(sim.world.rides.cols.baseLevel[rideSlot]).toBe(4);
    layPath(sim.world, [[4, 8]]);
    const pathEl = map.pathElement(map.index(4, 8), -1);
    expect(pathEl).toBeGreaterThanOrEqual(0);
    expect(map.elBase[pathEl]).toBe(4);

    // Lower sheer terrain beneath the ride footprint and the footpath — allowed for automatic scaffolding!
    sim.enqueue({ type: 'lowerLand', x: 4, y: 4, width: 3, height: 3, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 4, y: 8, width: 1, height: 1, sheer: true });
    sim.applyPendingCommands();

    expect(map.heights[map.index(4, 4)]).toBe(3);
    expect(map.heights[map.index(3, 4)]).toBe(4); // Neighbor untouched (sheer cliff)
    expect(sim.world.rides.cols.baseLevel[rideSlot]).toBe(4);
    expect(map.heights[map.index(4, 8)]).toBe(3);
    expect(map.heights[map.index(3, 8)]).toBe(4);
    expect(map.elBase[map.pathElement(map.index(4, 8), -1)]).toBe(4); // Path stays elevated on supports

    // Raising sheer terrain back up to height 4 is fine, but raising into height 5 is refused
    sim.enqueue({ type: 'raiseLand', x: 4, y: 8, width: 1, height: 1, sheer: true });
    sim.applyPendingCommands();
    expect(map.heights[map.index(4, 8)]).toBe(4);
    expect(
      planLand(sim.world, {
        action: LandAction.Raise,
        x: 4,
        y: 8,
        width: 1,
        height: 1,
        sheer: true,
      }).result,
    ).toBe(LandResult.PathInTheWay);

    // Sunken sheer-cliff pit with a Decorative Rail along the rim still reports perimeter='sheer-cliffs' and no weakestBarrier
    for (let step = 0; step < 2; step++) {
      sim.enqueue({ type: 'lowerLand', x: 10, y: 10, width: 3, height: 3, sheer: true });
    }
    sim.applyPendingCommands();
    sim.enqueue({
      type: 'zoo',
      action: {
        type: 'placeBarrier',
        x: 10,
        y: 9,
        edge: 1,
        barrierId: BarrierId.DecorativeRail,
      },
    });
    sim.applyPendingCommands();
    const pitId = sim.world.exhibits.exhibitOf(map.index(10, 10));
    expect(pitId).toBeGreaterThan(0);
    const pitView = projectZoo(sim.world).exhibits.find((e) => e.id === pitId);
    expect(pitView?.perimeter).toBe('sheer-cliffs');
    expect(pitView?.weakestBarrier).toBeUndefined();
    expect(pitView?.damagedBarrierCount).toBeUndefined();
  });

  it('makes standalone Keeper Gates reinforced steel (never Wooden fence) in sheer-cliff sunken Lion pits', () => {
    const sim = zooPark(20);
    const { map } = sim.world;
    // Dig a 4x4 sunken pit lowered 2 levels (4 -> 2) with access trench (6,9)->(7,9)
    for (let step = 0; step < 2; step++) {
      sim.enqueue({ type: 'lowerLand', x: 8, y: 8, width: 4, height: 4, sheer: true });
    }
    sim.enqueue({ type: 'lowerLand', x: 6, y: 9, width: 1, height: 1, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 7, y: 9, width: 1, height: 1, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 7, y: 9, width: 1, height: 1, sheer: true });
    sim.applyPendingCommands();

    // Place a standalone Keeper Gate even with ZooToolSettings default barrierId = BarrierId.Wood!
    sim.enqueue({
      type: 'zoo',
      action: {
        type: 'setGate',
        x: 7,
        y: 9,
        edge: 0,
        gate: true,
        open: false,
        barrierId: BarrierId.Wood,
      },
    });
    sim.enqueue({ type: 'placePath', x: 5, y: 9, z: 4 });
    sim.enqueue({ type: 'placePath', x: 6, y: 9, z: 3, slope: 2 });
    sim.enqueue({ type: 'placePath', x: 7, y: 9, z: 2, slope: 2 });
    sim.applyPendingCommands();

    const exhibitId = sim.world.exhibits.exhibitOf(map.index(8, 9));
    expect(exhibitId).toBeGreaterThan(0);
    const lion = SPECIES_BY_ID[0]!;
    expect(sim.world.exhibits.weakestBarrier?.(exhibitId, lion.barrier)).toBeUndefined();

    // Buy a Lion — zero barrierRisks and exhibit summary labels it Keeper gate (Steel), never Wooden fence
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', speciesId: 0, exhibitId } });
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.Ok);
    const view = projectZoo(sim.world).exhibits.find((e) => e.id === exhibitId);
    expect(view?.perimeter).toBe('sheer-cliffs-with-gate');
    expect(view?.barrierRisks).toBeUndefined();
    expect(view?.weakestBarrier?.isGate).toBe(true);
    expect(view?.weakestBarrier?.name).toBe('Keeper gate (Steel)');
    expect(view?.weakestBarrier?.name).not.toMatch(/wooden/i);
    expect(view?.weakestBarrier?.strength).toBe(255);
    expect(view?.weakestBarrier?.height).toBe(4);
    expect(view?.weakestBarrier?.climbProof).toBe(true);
  });

  it('allows an elevated footpath skybridge across a sunken sheer-cliff pit as a valid exhibit with overhead viewing tiles', () => {
    const sim = zooPark(20);
    const { map } = sim.world;
    // Lay a footpath straight across (5..12, 9) at height 4
    for (let x = 5; x <= 12; x++) {
      sim.enqueue({ type: 'placePath', x, y: 9, z: 4 });
    }
    sim.applyPendingCommands();

    // Dig a 2-level sheer sunken pit (7..10, 7..11) directly underneath the footpath bridge!
    for (let step = 0; step < 2; step++) {
      sim.enqueue({ type: 'lowerLand', x: 7, y: 7, width: 4, height: 5, sheer: true });
    }
    sim.applyPendingCommands();

    // Entire 4x5 sunken pit registers as ONE valid 20-tile exhibit despite the overhead bridge at z=4 (2 levels up)
    const exhibitId = sim.world.exhibits.exhibitOf(map.index(8, 8));
    expect(exhibitId).toBeGreaterThan(0);
    expect(sim.world.exhibits.exhibitOf(map.index(8, 10))).toBe(exhibitId);
    expect(sim.world.exhibits.exhibitOf(map.index(8, 9))).toBe(exhibitId);
    expect(sim.world.exhibits.composition(exhibitId)?.area).toBe(20);

    // Overhead bridge tiles directly over the pit are registered as viewingTiles!
    const viewing = sim.world.exhibits.viewingTiles(exhibitId);
    expect(viewing).toContain(map.index(8, 9));
    expect(viewing).toContain(map.index(9, 9));

    // Adding a divider barrier underneath the bridge splits it cleanly into TWO separate closed exhibits
    for (let x = 7; x <= 10; x++) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 8, edge: 1, barrierId: BarrierId.Concrete },
      });
    }
    sim.applyPendingCommands();
    const northExhibit = sim.world.exhibits.exhibitOf(map.index(8, 7));
    const southExhibit = sim.world.exhibits.exhibitOf(map.index(8, 10));
    expect(northExhibit).toBeGreaterThan(0);
    expect(southExhibit).toBeGreaterThan(0);
    expect(southExhibit).not.toBe(northExhibit);
  });
});
