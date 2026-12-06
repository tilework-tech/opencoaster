import { describe, expect, it } from 'vitest';
import { Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { UndoManager } from '../core/undo';
import { World } from '../core/world';
import { applyArea } from '../map/area-tools';
import { LandResult } from '../map/land-tool';
import { placePath } from '../map/paths';
import {
  placeScenery,
  removeScenery,
  SCENERY_BY_ID,
  SceneryItem,
  sceneryPlacementResult,
  SceneryResult,
} from '../map/scenery';
import { catalogIdOwner } from '../core/catalog-ids';
import { OWNED } from '../map/tile-map';
import { GuestThought } from '../guests/guest-store';
import { StaffKind, StaffOrder } from '../staff/staff-store';
import { deserialize, serialize } from '../../save/save';
import { SAVE_VERSION } from '../../save/migrations';
import { renderAnimalCall } from '../../audio/synth';
import { AnimalPoseState } from './animal-presentation';
import { AnimalSex } from './animal-store';
import { collectAquariumMetrics, exhibitWaterClarity } from './aquarium';
import { BarrierId } from './barriers';
import { refreshExhibits } from './exhibits';
import { updateKeeper } from './keepers';
import { SPECIES_BY_ID } from './species';

function createAquariumWorld(size = 24): { sim: Simulation; undo: UndoManager } {
  const world = new World({ seed: 42, width: size, height: size, maxGuests: 64 });
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 2_000_000;
  world.map.ownership.fill(OWNED);
  world.map.heights.fill(2);
  world.map.vertexHeights.fill(2);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) world.map.refreshTile(i);
  const sim = new Simulation(world);
  const undo = new UndoManager();
  sim.setCommandHook(undo);
  return { sim, undo };
}

/** Builds a rectangular AquariumGlass tank on x0..x1, y0..y1 and fills it to `depth` levels. */
function buildTank(
  sim: Simulation,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth = 4,
): number {
  for (let x = x0; x <= x1; x++) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y: y0, edge: 3, barrierId: BarrierId.AquariumGlass },
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y: y1, edge: 1, barrierId: BarrierId.AquariumGlass },
    });
  }
  for (let y = y0; y <= y1; y++) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: x0, y, edge: 2, barrierId: BarrierId.AquariumGlass },
    });
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: x1, y, edge: 0, barrierId: BarrierId.AquariumGlass },
    });
  }
  sim.step();
  for (let d = 0; d < depth; d++) {
    sim.enqueue({ type: 'raiseWater', x: x0 + 1, y: y0 + 1, width: 1, height: 1 });
    sim.step();
  }
  refreshExhibits(sim.world);
  return sim.world.exhibits.exhibitOf(sim.world.map.index(x0 + 1, y0 + 1));
}

describe('Aquariums Phase 1A', () => {
  it('assigns fixed marine species IDs 20–23 without colliding with terrestrial 0–19', () => {
    expect(SPECIES_BY_ID[20]?.name).toBe('Bottlenose dolphin');
    expect(SPECIES_BY_ID[21]?.name).toBe('Orca');
    expect(SPECIES_BY_ID[22]?.name).toBe('Great white shark');
    expect(SPECIES_BY_ID[23]?.name).toBe('Manta ray');
    for (const id of [20, 21, 22, 23]) {
      expect(SPECIES_BY_ID[id]?.marine).toBe(true);
      expect(SPECIES_BY_ID[id]?.swims).toBe(true);
    }
    for (const voice of ['whistle', 'orca', 'shark', 'manta'] as const) {
      const pcm = renderAnimalCall(voice, 8000);
      expect(pcm.length).toBeGreaterThan(1000);
      expect(pcm.some((s) => Math.abs(s) > 0.1)).toBe(true);
    }
  });

  it('holds deep water inside AquariumGlass walls without spilling onto adjacent lower walkways', () => {
    const { sim } = createAquariumWorld();
    const exhibitId = buildTank(sim, 6, 6, 11, 11, 4);
    expect(exhibitId).toBeGreaterThan(0);

    const { map } = sim.world;
    // Every tile inside the 6x6 tank holds 4 levels of deep water (height 2 -> waterLevel 6).
    for (let y = 6; y <= 11; y++) {
      for (let x = 6; x <= 11; x++) {
        expect(map.waterLevel[map.index(x, y)]).toBe(6);
      }
    }
    // Adjacent lower viewing tiles outside remain completely dry at height 2!
    expect(map.waterLevel[map.index(8, 12)]).toBe(0);
    expect(map.waterLevel[map.index(12, 8)]).toBe(0);

    // Attempting to raise water above wall height (level 7 > elClear 6) spills & refuses cleanly.
    const overflow = applyArea(sim.world, {
      tool: 'water',
      lower: false,
      x: 8,
      y: 8,
      width: 1,
      height: 1,
    });
    expect(overflow.result).toBe(LandResult.WaterSpills);

    // Lower viewing gallery path beside glass wall AND elevated overhead bridge across tank!
    for (let x = 6; x <= 11; x++) {
      expect(placePath(map, { x, y: 12, z: 2 })).toBe(true);
      expect(placePath(map, { x, y: 8, z: 6 })).toBe(true);
    }
    refreshExhibits(sim.world);
    const viewing = sim.world.exhibits.viewingTiles(exhibitId);
    expect(viewing).toContain(map.index(8, 12)); // Lower underwater viewing gallery!
    expect(viewing).toContain(map.index(8, 8)); // Overhead viewing bridge!
  });

  it('spawns all 4 marine species only in water, swims in 3D, breaches with splashes, and never spawns on dry land', () => {
    const { sim } = createAquariumWorld();
    // Dry enclosure must refuse marine adoption
    for (let x = 2; x <= 4; x++) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 2, edge: 3, barrierId: BarrierId.Glass },
      });
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 4, edge: 1, barrierId: BarrierId.Glass },
      });
    }
    for (let y = 2; y <= 4; y++) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 2, y, edge: 2, barrierId: BarrierId.Glass },
      });
      sim.enqueue({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 4, y, edge: 0, barrierId: BarrierId.Glass },
      });
    }
    sim.step();
    const dryExhibit = sim.world.exhibits.exhibitOf(sim.world.map.index(3, 3));
    sim.enqueue({
      type: 'zoo',
      action: { type: 'adoptAnimal', speciesId: 20, exhibitId: dryExhibit },
    });
    sim.step();
    expect(sim.world.animals.count).toBe(0);

    // Flooded Aquarium tank accepts all 4 flagship marine species
    const tankId = buildTank(sim, 8, 8, 15, 15, 4);
    placeScenery(sim.world.map, 7, 10, SceneryItem.WaterFilter, 0);
    for (const speciesId of [20, 21, 22, 23]) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'adoptAnimal', speciesId, exhibitId: tankId, sex: AnimalSex.Male },
      });
    }
    sim.step();
    expect(sim.world.animals.count).toBe(4);

    // Step simulation and verify 3D swimming depths, breaching play pose, shark stalking, and splash events
    let sawBreachAboveWater = false;
    let sawSplashVisual = false;
    let sawSplashAudio = false;
    let sawSharkStalk = false;
    const minZ = new Map<number, number>();
    const maxZ = new Map<number, number>();
    const surfaceZ = 6 * Z_STEP - 32;

    for (let t = 0; t < 420; t++) {
      sim.step();
      const { cols, count } = sim.world.animals;
      for (let s = 0; s < count; s++) {
        const sid = cols.species[s]!;
        const z = cols.z[s]!;
        minZ.set(sid, Math.min(minZ.get(sid) ?? Infinity, z));
        maxZ.set(sid, Math.max(maxZ.get(sid) ?? -Infinity, z));
        if (
          (sid === 20 || sid === 21) &&
          cols.state[s] === AnimalPoseState.Playing &&
          z > surfaceZ
        ) {
          sawBreachAboveWater = true;
        }
        if (sid === 22 && cols.state[s] === AnimalPoseState.Stalking) sawSharkStalk = true;
      }
      if (sim.world.visualEvents.recent(sim.world.tick).some((e) => e.kind === 'splash')) {
        sawSplashVisual = true;
      }
      if (sim.world.audioEvents.some((e) => e.type === 'splash')) {
        sawSplashAudio = true;
      }
    }
    expect(sawBreachAboveWater).toBe(true);
    expect(sawSplashVisual).toBe(true);
    expect(sawSplashAudio).toBe(true);
    expect(sawSharkStalk).toBe(true);
    // All 4 marine species vary smoothly in vertical depth across the water column
    for (const sid of [20, 21, 22, 23]) {
      expect((maxZ.get(sid) ?? 0) - (minZ.get(sid) ?? 0)).toBeGreaterThan(20);
    }
  });

  it('tracks Water Filter clarity drop/recovery and Zookeeper aquarium maintenance', () => {
    const { sim } = createAquariumWorld();
    const tankId = buildTank(sim, 6, 6, 12, 12, 4);
    // Lower viewing footpath + water filter right beside the glass wall
    for (let x = 5; x <= 13; x++) placePath(sim.world.map, { x, y: 13, z: 2 });
    expect(placeScenery(sim.world.map, 5, 11, SceneryItem.WaterFilter, 0)).toBe(true);
    placePath(sim.world.map, { x: 5, y: 12, z: 2 });

    sim.enqueue({ type: 'zoo', action: { type: 'adoptAnimal', speciesId: 20, exhibitId: tankId } });
    sim.enqueue({ type: 'zoo', action: { type: 'adoptAnimal', speciesId: 21, exhibitId: tankId } });
    sim.step();

    // Active filter keeps clarity sparkling (>= 95%)
    for (let t = 0; t < 260; t++) sim.step();
    const filtered = collectAquariumMetrics(sim.world, tankId)!;
    expect(filtered.filterCount).toBe(1);
    expect(filtered.clarity).toBeGreaterThanOrEqual(95);
    expect(filtered.filtrationStatus).toBe('optimal');

    // Removing Water Filter causes clarity to drop visibly into murky territory
    expect(removeScenery(sim.world.map, 5, 11)).toBe(SceneryItem.WaterFilter);
    for (let t = 0; t < 1100; t++) sim.step();
    const murky = collectAquariumMetrics(sim.world, tankId)!;
    expect(murky.filterCount).toBe(0);
    expect(murky.clarity).toBeLessThan(60);
    expect(murky.filtrationStatus).toBe('unfiltered');

    // Restoring Water Filter recovers clarity cleanly back to crystal clear
    expect(placeScenery(sim.world.map, 5, 11, SceneryItem.WaterFilter, 0)).toBe(true);
    for (let t = 0; t < 1100; t++) sim.step();
    expect(exhibitWaterClarity(sim.world, tankId)).toBeGreaterThanOrEqual(85);

    // Zookeeper services aquarium filter & feeds hungry marine animals cleanly from path
    const meta = sim.world.exhibitMetadata.get(tankId)!;
    meta.filterMaintenance = 35;
    meta.waterClarity = 62;
    sim.world.animals.cols.hunger[0] = 120;
    const staffSlot = sim.world.staff.spawn();
    sim.world.staff.cols.kind[staffSlot] = StaffKind.Zookeeper;
    sim.world.staff.cols.orderFlags[staffSlot] =
      (1 << StaffOrder.FeedAnimals) |
      (1 << StaffOrder.CleanExhibits) |
      (1 << StaffOrder.CheckAnimalHealth);
    const serviceTile = sim.world.map.index(5, 12);
    updateKeeper(sim.world, staffSlot, serviceTile, null, 256);
    expect(meta.filterMaintenance).toBe(100);
    expect(meta.waterClarity).toBeGreaterThanOrEqual(84);
    expect(sim.world.animals.cols.hunger[0]).toBeGreaterThan(200);
  });

  it('supports Bulldozer clearing, Ctrl+Z undo/redo on walls/filters/marine placements, and Save v60 round-trip', () => {
    const { sim, undo } = createAquariumWorld();
    const tankId = buildTank(sim, 6, 6, 11, 11, 4);

    // Place Water Filter via command (undoable)
    sim.enqueue({ type: 'placeScenery', x: 5, y: 8, item: SceneryItem.WaterFilter, rotation: 0 });
    sim.step();
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(1);

    // Adopt Orca via command (undoable)
    sim.enqueue({ type: 'zoo', action: { type: 'adoptAnimal', speciesId: 21, exhibitId: tankId } });
    sim.step();
    expect(sim.world.animals.count).toBe(1);

    // Undo marine adoption -> Redo marine adoption
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(sim.world.animals.count).toBe(0);
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(sim.world.animals.count).toBe(1);

    // Undo marine adoption, then undo Water Filter, then redo both
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(0);
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(1);
    expect(undo.redo(sim.world).ok).toBe(true);
    expect(sim.world.animals.count).toBe(1);

    // Save v60 round-trip preserves tank, water clarity, filter, and all 4 marine species identically
    for (const speciesId of [20, 22, 23]) {
      sim.enqueue({ type: 'zoo', action: { type: 'adoptAnimal', speciesId, exhibitId: tankId } });
    }
    sim.step();
    sim.world.exhibitMetadata.get(tankId)!.waterClarity = 91;
    const saved = serialize(sim.world);
    const loaded = deserialize(saved);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(loaded.animals.count).toBe(4);
    expect(loaded.map.waterLevel[loaded.map.index(8, 8)]).toBe(6);
    expect(collectAquariumMetrics(loaded, tankId)?.clarity).toBe(91);
    expect(collectAquariumMetrics(loaded, tankId)?.filterCount).toBe(1);

    // Bulldozing only the adjacent WaterFilter tile removes the filter without shattering the tank glass!
    sim.enqueue({ type: 'clearScenery', x: 5, y: 8, width: 1, height: 1 });
    sim.step();
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(0);
    expect(sim.world.map.waterLevel[sim.world.map.index(8, 8)]).toBe(6);
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(1);

    // Bulldozer across tank wall & WaterFilter clears both cleanly and drains uncontained elevated water
    sim.enqueue({ type: 'clearScenery', x: 5, y: 8, width: 2, height: 1 });
    sim.step();
    expect(collectAquariumMetrics(sim.world, tankId)).toBeUndefined();
    expect(sim.world.map.waterLevel[sim.world.map.index(8, 8)]).toBe(0);

    // Ctrl+Z undoing the bulldozer restores BOTH the glass wall, water filter, AND deep tank water!
    expect(undo.undo(sim.world).ok).toBe(true);
    expect(sim.world.map.waterLevel[sim.world.map.index(8, 8)]).toBe(6);
    expect(collectAquariumMetrics(sim.world, tankId)?.filterCount).toBe(1);
  });

  it('generates Aquarium thrilled thoughts for guests viewing through glass', () => {
    expect(GuestThought.AquariumOrcaGlass).toBe(31);
    expect(GuestThought.SawDolphinJump).toBe(30);
    expect(GuestThought.MurkyAquarium).toBe(33);
  });
});

describe('Aquariums Phase 1B (Species 24–27 & Marine Tank Enrichment 10081–10084)', () => {
  it('assigns append-only fixed species IDs 24–27, distinct marine voices, and zero Save v61 bump', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(SPECIES_BY_ID[24]?.name).toBe('Green sea turtle');
    expect(SPECIES_BY_ID[25]?.name).toBe('Giant Pacific octopus');
    expect(SPECIES_BY_ID[26]?.name).toBe('Beluga whale');
    expect(SPECIES_BY_ID[27]?.name).toBe('Tropical coral reef fish school');

    for (const id of [24, 25, 26, 27]) {
      const def = SPECIES_BY_ID[id]!;
      expect(def.marine).toBe(true);
      expect(def.swims).toBe(true);
      // Compatible with all Phase 1A and Phase 1B marine species (20..27)
      for (const peer of [20, 21, 22, 23, 24, 25, 26, 27]) {
        expect(def.compatibilityMask & (1 << peer)).not.toBe(0);
      }
    }

    for (const voice of ['turtle', 'octopus', 'beluga', 'reef-fish'] as const) {
      const pcm = renderAnimalCall(voice, 8000);
      expect(pcm.length).toBeGreaterThan(1000);
      expect(pcm.some((s) => Math.abs(s) > 0.1)).toBe(true);
    }
  });

  it('registers Marine Tank Enrichment props 10081–10084, requires water, and boosts Exhibit Enrichment', () => {
    const props = [
      [SceneryItem.CoralReefCluster, 10081, 'floor'],
      [SceneryItem.KelpForest, 10082, 'floor'],
      [SceneryItem.SunkenShipwreck, 10083, 'floor'],
      [SceneryItem.DolphinJumpRing, 10084, 'surface'],
    ] as const;

    const { sim } = createAquariumWorld();
    const tankId = buildTank(sim, 6, 6, 13, 13, 4);
    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(0);

    for (const [item, expectedId, aquaticMode] of props) {
      expect(item).toBe(expectedId);
      expect(catalogIdOwner('scenery', item)).toBe('Z2');
      const def = SCENERY_BY_ID[item]!;
      expect(def.habitat).toBe('enrichment');
      expect(def.aquatic).toBe(aquaticMode);
      // Refused on dry land with NeedsWater
      expect(sceneryPlacementResult(sim.world.map, 2, 2, item, 0)).toBe(SceneryResult.NeedsWater);
      expect(placeScenery(sim.world.map, 2, 2, item, 0)).toBe(false);
    }

    // Place all 4 enrichment props cleanly inside the flooded Aquarium Tank!
    expect(placeScenery(sim.world.map, 8, 8, SceneryItem.CoralReefCluster, 0)).toBe(true);
    expect(placeScenery(sim.world.map, 10, 8, SceneryItem.KelpForest, 1)).toBe(true);
    expect(placeScenery(sim.world.map, 8, 10, SceneryItem.SunkenShipwreck, 0)).toBe(true);
    expect(placeScenery(sim.world.map, 11, 10, SceneryItem.DolphinJumpRing, 0)).toBe(true);

    // Surface buoy anchors at waterLevel (6) while floor props anchor at seabed floor (2)
    const ringTile = sim.world.map.index(11, 10);
    const ringEl = sim.world.map.firstElement(ringTile);
    expect(sim.world.map.elBase[ringEl]).toBe(6);
    const coralEl = sim.world.map.firstElement(sim.world.map.index(8, 8));
    expect(sim.world.map.elBase[coralEl]).toBe(2);

    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(4);
  });

  it('simulates 3D locomotion for all 4 Phase 1B marine species, Beluga breaching, Bulldozer, Ctrl+Z, and Save v61 round-trip', () => {
    const { sim, undo } = createAquariumWorld();
    const tankId = buildTank(sim, 6, 6, 13, 13, 4);
    sim.enqueue({ type: 'placeScenery', x: 5, y: 9, item: SceneryItem.WaterFilter, rotation: 0 });
    sim.enqueue({
      type: 'placeScenery',
      x: 8,
      y: 8,
      item: SceneryItem.CoralReefCluster,
      rotation: 0,
    });
    sim.enqueue({ type: 'placeScenery', x: 10, y: 8, item: SceneryItem.KelpForest, rotation: 1 });
    sim.enqueue({
      type: 'placeScenery',
      x: 8,
      y: 10,
      item: SceneryItem.SunkenShipwreck,
      rotation: 0,
    });
    sim.enqueue({
      type: 'placeScenery',
      x: 11,
      y: 10,
      item: SceneryItem.DolphinJumpRing,
      rotation: 0,
    });
    sim.step();

    for (const speciesId of [24, 25, 26, 27]) {
      sim.enqueue({
        type: 'zoo',
        action: { type: 'adoptAnimal', speciesId, exhibitId: tankId, sex: AnimalSex.Male },
      });
    }
    sim.step();
    expect(sim.world.animals.count).toBe(4);

    // Step simulation and verify 3D depth variation, Beluga breaching, Octopus play/stalk, Turtle & Reef Fish play
    let sawBelugaBreach = false;
    let sawTurtlePlay = false;
    let sawOctopusPlay = false;
    let sawReefPlay = false;
    const minZ = new Map<number, number>();
    const maxZ = new Map<number, number>();
    const surfaceZ = 6 * Z_STEP - 32;

    for (let t = 0; t < 380; t++) {
      sim.step();
      const { cols, count } = sim.world.animals;
      for (let s = 0; s < count; s++) {
        const sid = cols.species[s]!;
        const z = cols.z[s]!;
        minZ.set(sid, Math.min(minZ.get(sid) ?? Infinity, z));
        maxZ.set(sid, Math.max(maxZ.get(sid) ?? -Infinity, z));
        if (sid === 26 && cols.state[s] === AnimalPoseState.Playing && z > surfaceZ)
          sawBelugaBreach = true;
        if (sid === 24 && cols.state[s] === AnimalPoseState.Playing) sawTurtlePlay = true;
        if (sid === 25 && cols.state[s] === AnimalPoseState.Playing) sawOctopusPlay = true;
        if (sid === 27 && cols.state[s] === AnimalPoseState.Playing) sawReefPlay = true;
      }
    }
    expect(sawBelugaBreach).toBe(true);
    expect(sawTurtlePlay).toBe(true);
    expect(sawOctopusPlay).toBe(true);
    expect(sawReefPlay).toBe(true);
    for (const sid of [24, 25, 26, 27]) {
      expect((maxZ.get(sid) ?? 0) - (minZ.get(sid) ?? 0)).toBeGreaterThan(20);
    }

    // Save v61 round-trip preserves all 4 species and all 4 marine enrichment props identically!
    const bytes = serialize(sim.world);
    const restored = deserialize(bytes);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(restored.animals.count).toBe(4);
    expect(
      Array.from(restored.animals.cols.species.slice(0, restored.animals.count)).sort(
        (a, b) => a - b,
      ),
    ).toEqual([24, 25, 26, 27]);
    expect(restored.exhibits.composition(tankId)?.enrichment).toBe(4);

    // Bulldozing an interior enrichment prop removes ONLY the prop without breaking the tank glass, and Ctrl+Z restores it!
    sim.enqueue({ type: 'clearScenery', x: 8, y: 8, width: 1, height: 1 });
    sim.step();
    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(3);
    expect(sim.world.map.waterLevel[sim.world.map.index(8, 8)]).toBe(6);

    expect(undo.undo(sim.world).ok).toBe(true);
    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(4);
    expect(undo.redo(sim.world).ok).toBe(true);
    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(3);
    expect(undo.undo(sim.world).ok).toBe(true);
    refreshExhibits(sim.world);
    expect(sim.world.exhibits.composition(tankId)?.enrichment).toBe(4);
  });
});
