import { describe, expect, it } from 'vitest';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { GuestThought } from '../guests/guest-store';
import { flatWorld, layPath } from '../integration/fixtures';
import {
  placeScenery,
  removeScenery,
  SCENERY_BY_ID,
  SceneryCategory,
  SceneryItem,
} from '../map/scenery';
import { ElementType } from '../map/tile-map';
import { ANIMAL_PRESENTATION_BY_ID, AnimalPoseState } from './animal-presentation';
import { spawnAnimal, updateAnimalHeight } from './animal-placement';
import { AnimalSex } from './animal-store';
import {
  AVIARY_PERCH_Z_LEVELS,
  exhibitAviaryCoverage,
  exhibitIsAviaryRoofed,
  tileHasAviaryCanopy,
  tileHasAviaryPerch,
} from './aviary';
import { BarrierId } from './barriers';
import type { ZooAction } from './commands';
import { SPECIES_BY_ID, speciesPairing } from './species';
import { projectZoo } from '../../worker/zoo-snapshot';

function send(sim: Simulation, action: ZooAction): number {
  sim.enqueue({ type: 'zoo', action });
  sim.applyPendingCommands();
  return sim.world.feedback.code;
}

function buildAviaryEnclosure(sim: Simulation, x0: number, y0: number, x1: number, y1: number) {
  const { world } = sim;
  for (let x = x0; x <= x1; x++) {
    send(sim, { type: 'placeBarrier', x, y: y0, edge: 3, barrierId: BarrierId.Glass });
    send(sim, { type: 'placeBarrier', x, y: y1, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = y0; y <= y1; y++) {
    send(sim, { type: 'placeBarrier', x: x0, y, edge: 2, barrierId: BarrierId.Glass });
    send(sim, { type: 'placeBarrier', x: x1, y, edge: 0, barrierId: BarrierId.Glass });
  }
  // Walk-Through Gate on south edge + Keeper Gate beside it
  send(sim, { type: 'removeBarrier', x: x0 + 2, y: y1, edge: 1 });
  send(sim, {
    type: 'placeBarrier',
    x: x0 + 2,
    y: y1,
    edge: 1,
    barrierId: BarrierId.WalkThroughGate,
  });
  layPath(world, [
    [x0 + 2, y1 + 1],
    [x0 + 3, y1 + 1],
    [x0 + 2, y1],
    [x0 + 2, y1 - 1],
    [x0 + 2, y1 - 2],
  ]);
  send(sim, { type: 'setGate', x: x0 + 3, y: y1, edge: 1, gate: true, open: false });
  sim.step();
  return world.exhibits.exhibitOf(world.map.index(x0 + 1, y0 + 1));
}

describe('Walk-Through Aviaries & 6 sculpted exotic birds (IDs 28–33)', () => {
  it('registers all 6 bird species at fixed IDs 28..33 without colliding with 20..27 and supports IDs >= 32 pairing', () => {
    const expected = [
      [28, 'scarlet-macaw', 'Scarlet Macaw', 'macaw-squawk', 'flier'],
      [29, 'toco-toucan', 'Toco Toucan', 'toucan-croak', 'flier'],
      [30, 'snowy-owl', 'Snowy Owl', 'owl-hoot', 'flier'],
      [31, 'bald-eagle', 'Bald Eagle', 'eagle-cry', 'flier'],
      [32, 'indian-peafowl', 'Indian Peafowl', 'peafowl-call', 'ground-bird'],
      [33, 'crowned-crane', 'Crowned Crane', 'crane-trumpet', 'ground-bird'],
    ] as const;

    for (const [id, key, name, callVoice, avian] of expected) {
      const def = SPECIES_BY_ID[id];
      expect(def, key).toBeDefined();
      expect(def!.id).toBe(id);
      expect(def!.key).toBe(key);
      expect(def!.name).toBe(name);
      expect(def!.callVoice).toBe(callVoice);
      expect(def!.avian).toBe(avian);
      expect(def!.walkThroughSafe).toBe(true);
      expect(ANIMAL_PRESENTATION_BY_ID[id]?.spriteKey).toBe(key);
    }

    // Species IDs 32 & 33 must never wrap onto Lion (0) / Zebra (1) via 32-bit shift!
    expect(speciesPairing(SPECIES_BY_ID[32]!, SPECIES_BY_ID[0]!)).toBe('incompatible');
    expect(speciesPairing(SPECIES_BY_ID[33]!, SPECIES_BY_ID[1]!)).toBe('incompatible');
    expect(speciesPairing(SPECIES_BY_ID[32]!, SPECIES_BY_ID[32]!)).toBe('safe');
    expect(speciesPairing(SPECIES_BY_ID[33]!, SPECIES_BY_ID[33]!)).toBe('safe');
    expect(speciesPairing(SPECIES_BY_ID[28]!, SPECIES_BY_ID[32]!)).toBe('safe');
    expect(speciesPairing(SPECIES_BY_ID[28]!, SPECIES_BY_ID[33]!)).toBe('safe');
    expect(speciesPairing(SPECIES_BY_ID[32]!, SPECIES_BY_ID[17]!)).toBe('safe');
  });

  it('registers AviaryMeshCanopy (9204) and AviaryPerchTree (9205) in Themed and auto-elevates canopy above footpaths', () => {
    const canopy = SCENERY_BY_ID[SceneryItem.AviaryMeshCanopy]!;
    const perch = SCENERY_BY_ID[SceneryItem.AviaryPerchTree]!;
    expect(canopy.category).toBe(SceneryCategory.Themed);
    expect(canopy.roof).toBe(true);
    expect(perch.category).toBe(SceneryCategory.Themed);
    expect(perch.habitat).toBe('enrichment');

    const world = flatWorld(16, 11, 4);
    layPath(world, [[6, 6]]);
    // Auto-elevates +3 cleanly over existing footpath
    expect(placeScenery(world.map, 6, 6, SceneryItem.AviaryMeshCanopy, 0)).toBe(true);
    // And paths & perch trees can also be placed underneath an already-placed elevated canopy
    expect(placeScenery(world.map, 9, 6, SceneryItem.AviaryMeshCanopy, 0)).toBe(true);
    layPath(world, [[9, 6]]);
    expect(placeScenery(world.map, 8, 6, SceneryItem.AviaryMeshCanopy, 0)).toBe(true);
    expect(placeScenery(world.map, 8, 6, SceneryItem.AviaryPerchTree, 0)).toBe(true);
    const tile = world.map.index(6, 6);
    expect(tileHasAviaryCanopy(world.map, tile)).toBe(true);
    let canopyBase = -1;
    for (let e = world.map.firstElement(tile); e >= 0; e = world.map.nextElement(e)) {
      if (
        world.map.elType[e] === ElementType.SmallScenery &&
        world.map.elData[e] === SceneryItem.AviaryMeshCanopy
      ) {
        canopyBase = world.map.elBase[e]!;
      }
    }
    expect(canopyBase).toBe(7); // ground 4 + 3 levels
    expect(placeScenery(world.map, 7, 6, SceneryItem.AviaryPerchTree, 0)).toBe(true);
    expect(tileHasAviaryPerch(world.map, world.map.index(7, 6))).toBe(true);
    expect(removeScenery(world.map, 6, 6)).toBe(SceneryItem.AviaryMeshCanopy);
    expect(tileHasAviaryCanopy(world.map, tile)).toBe(false);
  });

  it('contains flying birds under AviaryMeshCanopy, warns & lets unroofed fliers escape, and elevates soaring & perching birds', () => {
    const world = flatWorld(24, 55, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    const exhibitId = buildAviaryEnclosure(sim, 4, 4, 9, 9);
    expect(exhibitId).toBeGreaterThan(0);
    expect(exhibitIsAviaryRoofed(world, exhibitId)).toBe(false);

    // Spawn a Scarlet Macaw into the UNROOFED exhibit -> snapshot warns 'unroofed'
    const macawSlot = spawnAnimal(
      world,
      SPECIES_BY_ID[28]!,
      exhibitId,
      world.map.index(5, 5),
      AnimalSex.Male,
      0,
    );
    const unroofedView = projectZoo(world).exhibits.find((e) => e.id === exhibitId);
    expect(unroofedView?.barrierRisks?.some((r) => r.issue === 'unroofed')).toBe(true);

    // Flying motion elevates z smoothly above ground
    world.animals.cols.state[macawSlot] = AnimalPoseState.Walking;
    updateAnimalHeight(world, macawSlot);
    expect(world.animals.cols.z[macawSlot]).toBeGreaterThan(4 * Z_STEP + Z_STEP);

    // Perching atop AviaryPerchTree elevates bird to branch height
    expect(placeScenery(world.map, 5, 5, SceneryItem.AviaryPerchTree, 0)).toBe(true);
    world.animals.cols.state[macawSlot] = AnimalPoseState.Idle;
    updateAnimalHeight(world, macawSlot);
    expect(world.animals.cols.z[macawSlot]).toBe(
      4 * Z_STEP + Math.round(AVIARY_PERCH_Z_LEVELS * Z_STEP),
    );

    // Roof the exhibit with AviaryMeshCanopy -> clears unroofed risk and keeps flier contained across a full month!
    for (let y = 4; y <= 9; y++) {
      for (let x = 4; x <= 9; x++) {
        expect(placeScenery(world.map, x, y, SceneryItem.AviaryMeshCanopy, 0)).toBe(true);
      }
    }
    const coverage = exhibitAviaryCoverage(world.map, world.exhibits.tiles!(exhibitId));
    expect(coverage.roofed).toBe(true);
    expect(coverage.coveragePct).toBe(100);
    const roofedView = projectZoo(world).exhibits.find((e) => e.id === exhibitId);
    expect(roofedView?.aviaryRoofed).toBe(true);
    expect(roofedView?.barrierRisks ?? []).toHaveLength(0);

    // Advance across a month boundary -> Macaw remains alive & safely inside the roofed aviary!
    world.tick = TICKS_PER_MONTH;
    sim.step();
    expect(world.animals.count).toBe(1);
    expect(world.animals.cols.exhibit[macawSlot]).toBe(exhibitId);

    // Now test unroofed escape on a fresh unroofed exhibit
    const escapeWorld = flatWorld(20, 77, 4);
    escapeWorld.scenario.zoo = { enabled: true };
    const escapeSim = new Simulation(escapeWorld);
    const openTopId = buildAviaryEnclosure(escapeSim, 4, 4, 8, 8);
    const owlSlot = spawnAnimal(
      escapeWorld,
      SPECIES_BY_ID[30]!,
      openTopId,
      escapeWorld.map.index(5, 5),
      AnimalSex.Female,
      0,
    );
    escapeWorld.tick = TICKS_PER_MONTH;
    escapeSim.step();
    expect(escapeWorld.animals.count).toBe(1);
    expect(escapeWorld.animals.cols.exhibit[owlSlot]).toBe(0);
    expect(escapeWorld.economy.parkNews.some((n) => /Aviary Mesh Canopy/i.test(n.text))).toBe(true);
  });

  it('round-trips Walk-Through Aviary & all 6 bird species (28..33) with zero SAVE_VERSION bump', () => {
    const world = flatWorld(24, 99, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);
    const exhibitId = buildAviaryEnclosure(sim, 4, 4, 11, 11);
    for (let y = 4; y <= 11; y++) {
      for (let x = 4; x <= 11; x++) {
        placeScenery(world.map, x, y, SceneryItem.AviaryMeshCanopy, 0);
      }
    }
    placeScenery(world.map, 5, 5, SceneryItem.AviaryPerchTree, 0);

    for (let i = 0; i < 6; i++) {
      const id = 28 + i;
      spawnAnimal(
        world,
        SPECIES_BY_ID[id]!,
        exhibitId,
        world.map.index(5 + (i % 3), 6 + Math.floor(i / 3)),
        id === 32 ? AnimalSex.Female : AnimalSex.Male,
        0,
      );
    }
    // Also spawn a Male Indian Peafowl alongside the Female Peahen
    spawnAnimal(world, SPECIES_BY_ID[32]!, exhibitId, world.map.index(9, 6), AnimalSex.Male, 0);

    const bytes = serialize(world);
    const restored = deserialize(bytes);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(61);
    expect(restored.animals.count).toBe(7);
    const restoredSpecies = Array.from(
      { length: restored.animals.count },
      (_, s) => restored.animals.cols.species[s],
    );
    expect(restoredSpecies).toEqual([28, 29, 30, 31, 32, 33, 32]);
    expect(tileHasAviaryCanopy(restored.map, restored.map.index(6, 6))).toBe(true);
    expect(tileHasAviaryPerch(restored.map, restored.map.index(5, 5))).toBe(true);
    expect(GuestThought.AviaryBirdOverhead).toBe(34);
    expect(GuestThought.AdmiredPeafowlPlumage).toBe(35);
  });
});
