import { describe, expect, it } from 'vitest';
import { deserialize, SAVE_VERSION, serialize, summarizeSave } from '../../save/save';
import { Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { flatWorld, layPath } from '../integration/fixtures';
import { LandMaterial } from '../map/styles';
import { ANIMAL_PRESENTATIONS } from './animal-presentation';
import { spawnAnimal } from './animal-placement';
import { AnimalFlag, AnimalSex } from './animal-store';
import { BARRIER_CATALOG, BarrierId, FULL_BARRIER_CONDITION, barrierIssue } from './barriers';
import type { ZooAction } from './commands';
import { SPECIES_BY_ID, SPECIES_CATALOG, speciesPairing } from './species';

function send(sim: Simulation, action: ZooAction): number {
  sim.enqueue({ type: 'zoo', action });
  sim.applyPendingCommands();
  return sim.world.feedback.code;
}

describe('8 new iconic Zoo species pack (IDs 12–19)', () => {
  it('registers all 8 new species with append-only fixed IDs 12..19 and distinct call voices', () => {
    expect(SPECIES_CATALOG.length).toBeGreaterThanOrEqual(20);
    expect(ANIMAL_PRESENTATIONS.length).toBe(SPECIES_CATALOG.length);
    const expected = [
      [12, 'bengal-tiger', 'Bengal tiger', 'chuff'],
      [13, 'polar-bear', 'Polar bear', 'bear-growl'],
      [14, 'hippopotamus', 'Hippopotamus', 'wheeze-honk'],
      [15, 'black-rhinoceros', 'Black rhinoceros', 'snort'],
      [16, 'giant-panda', 'Giant panda', 'bleat'],
      [17, 'greater-flamingo', 'Greater flamingo', 'honk'],
      [18, 'western-gorilla', 'Western gorilla', 'hoot'],
      [19, 'nile-crocodile', 'Nile crocodile', 'bellow'],
    ] as const;

    for (const [id, key, name, callVoice] of expected) {
      const def = SPECIES_BY_ID[id];
      expect(def, key).toBeDefined();
      expect(def!.id).toBe(id);
      expect(def!.key).toBe(key);
      expect(def!.spriteKey).toBe(key);
      expect(def!.name).toBe(name);
      expect(def!.callVoice).toBe(callVoice);
    }
  });

  it('enforces realistic barrier tiers and mixed-species compatibility rules', () => {
    const wood = { ...BARRIER_CATALOG[BarrierId.Wood]!, condition: FULL_BARRIER_CONDITION };
    const glass = { ...BARRIER_CATALOG[BarrierId.Glass]!, condition: FULL_BARRIER_CONDITION };
    const concrete = { ...BARRIER_CATALOG[BarrierId.Concrete]!, condition: FULL_BARRIER_CONDITION };
    const electric = { ...BARRIER_CATALOG[BarrierId.Electric]!, condition: FULL_BARRIER_CONDITION };

    // Strong / dangerous species reject Wooden fence; Flamingo & Giant Panda accept Wooden fence
    for (const id of [12, 13, 14, 15, 18, 19]) {
      expect(barrierIssue(wood, SPECIES_BY_ID[id]!.barrier), `wood vs ${id}`).toBeDefined();
      expect(
        barrierIssue(concrete, SPECIES_BY_ID[id]!.barrier),
        `concrete vs ${id}`,
      ).toBeUndefined();
      expect(
        barrierIssue(electric, SPECIES_BY_ID[id]!.barrier),
        `electric vs ${id}`,
      ).toBeUndefined();
    }
    // Glass holds climb-proof Tiger, Gorilla, Crocodile, while massive Polar Bear/Hippo/Rhino need Concrete/Electric
    for (const id of [12, 18, 19]) {
      expect(barrierIssue(glass, SPECIES_BY_ID[id]!.barrier), `glass vs ${id}`).toBeUndefined();
    }
    for (const id of [13, 14, 15]) {
      expect(barrierIssue(glass, SPECIES_BY_ID[id]!.barrier), `glass vs ${id}`).toBe('weak');
    }
    // Lighter fencing holds Giant Panda and Greater Flamingo
    expect(barrierIssue(wood, SPECIES_BY_ID[16]!.barrier)).toBeUndefined();
    expect(barrierIssue(wood, SPECIES_BY_ID[17]!.barrier)).toBeUndefined();

    // Mixed-species pairings
    expect(speciesPairing(SPECIES_BY_ID[14]!, SPECIES_BY_ID[17]!)).toBe('safe'); // Hippo + Flamingo
    expect(speciesPairing(SPECIES_BY_ID[15]!, SPECIES_BY_ID[1]!)).toBe('safe'); // Black Rhino + Zebra
    expect(speciesPairing(SPECIES_BY_ID[15]!, SPECIES_BY_ID[3]!)).toBe('safe'); // Black Rhino + Giraffe
    expect(speciesPairing(SPECIES_BY_ID[15]!, SPECIES_BY_ID[10]!)).toBe('safe'); // Black Rhino + Ostrich
    // Predators hunt prey
    for (const hunterId of [12, 13, 19]) {
      expect(speciesPairing(SPECIES_BY_ID[hunterId]!, SPECIES_BY_ID[17]!)).toBe('predation');
      expect(speciesPairing(SPECIES_BY_ID[hunterId]!, SPECIES_BY_ID[1]!)).toBe('predation');
    }
  });

  it('supports swimming for Polar Bear, Hippopotamus, and Nile Crocodile and hunting for Tiger, Polar Bear, and Crocodile', () => {
    const world = flatWorld(20, 42, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);

    for (let x = 4; x <= 10; x++) {
      send(sim, { type: 'placeBarrier', x, y: 4, edge: 3, barrierId: BarrierId.Concrete });
      send(sim, { type: 'placeBarrier', x, y: 10, edge: 1, barrierId: BarrierId.Concrete });
    }
    for (let y = 4; y <= 10; y++) {
      send(sim, { type: 'placeBarrier', x: 4, y, edge: 2, barrierId: BarrierId.Concrete });
      send(sim, { type: 'placeBarrier', x: 10, y, edge: 0, barrierId: BarrierId.Concrete });
    }
    layPath(world, [[6, 11]]);
    send(sim, { type: 'setGate', x: 6, y: 10, edge: 1, gate: true, open: false });

    // Carve water pool inside exhibit
    const baseH = world.map.heights[world.map.index(5, 5)]!;
    for (let y = 5; y <= 8; y++) {
      for (let x = 6; x <= 8; x++) {
        const idx = world.map.index(x, y);
        world.map.heights[idx] = baseH - 1;
        world.map.waterLevel[idx] = baseH;
      }
    }

    const exhibitId = world.exhibits.exhibitOf(world.map.index(5, 5));
    expect(exhibitId).toBeGreaterThan(0);

    // Polar Bear, Hippo, and Nile Crocodile can occupy water tiles at water elevation
    for (const [id, tx, ty] of [
      [13, 6, 6],
      [14, 7, 6],
      [19, 8, 6],
    ] as const) {
      const def = SPECIES_BY_ID[id]!;
      expect(def.swims).toBe(true);
      const slot = spawnAnimal(world, def, exhibitId, world.map.index(tx, ty), AnimalSex.Male, 0);
      expect(world.animals.cols.z[slot]).toBe(baseH * Z_STEP);
    }

    // Predators hunt prey inside the same exhibit when hungry
    for (const hunterId of [12, 13, 19]) {
      const huntWorld = flatWorld(16, 100 + hunterId, 4);
      huntWorld.scenario.zoo = { enabled: true };
      const huntSim = new Simulation(huntWorld);
      for (let x = 4; x <= 8; x++) {
        send(huntSim, { type: 'placeBarrier', x, y: 4, edge: 3, barrierId: BarrierId.Concrete });
        send(huntSim, { type: 'placeBarrier', x, y: 8, edge: 1, barrierId: BarrierId.Concrete });
      }
      for (let y = 4; y <= 8; y++) {
        send(huntSim, { type: 'placeBarrier', x: 4, y, edge: 2, barrierId: BarrierId.Concrete });
        send(huntSim, { type: 'placeBarrier', x: 8, y, edge: 0, barrierId: BarrierId.Concrete });
      }
      layPath(huntWorld, [[6, 9]]);
      send(huntSim, { type: 'setGate', x: 6, y: 8, edge: 1, gate: true, open: false });
      const ex = huntWorld.exhibits.exhibitOf(huntWorld.map.index(6, 6));
      const hunterSlot = spawnAnimal(
        huntWorld,
        SPECIES_BY_ID[hunterId]!,
        ex,
        huntWorld.map.index(5, 6),
        AnimalSex.Male,
        0,
      );
      huntWorld.animals.cols.hunger[hunterSlot] = 60;
      spawnAnimal(
        huntWorld,
        SPECIES_BY_ID[17]!,
        ex,
        huntWorld.map.index(6, 6),
        AnimalSex.Female,
        0,
      );
      expect(huntWorld.animals.count).toBe(2);
      for (let t = 0; t < 160 && huntWorld.animals.count > 1; t++) huntSim.step();
      expect(huntWorld.animals.count, `predator ${hunterId} catches prey`).toBe(1);
    }
  });

  it('round-trips all 8 new species through save/load without bumping SAVE_VERSION', () => {
    const world = flatWorld(22, 77, 4);
    world.scenario.zoo = { enabled: true };
    const sim = new Simulation(world);

    send(sim, {
      type: 'paintBiome',
      x0: 4,
      y0: 4,
      x1: 14,
      y1: 14,
      material: LandMaterial.RainforestFloor,
    });
    for (let x = 4; x <= 14; x++) {
      send(sim, { type: 'placeBarrier', x, y: 4, edge: 3, barrierId: BarrierId.Concrete });
      send(sim, { type: 'placeBarrier', x, y: 14, edge: 1, barrierId: BarrierId.Concrete });
    }
    for (let y = 4; y <= 14; y++) {
      send(sim, { type: 'placeBarrier', x: 4, y, edge: 2, barrierId: BarrierId.Concrete });
      send(sim, { type: 'placeBarrier', x: 14, y, edge: 0, barrierId: BarrierId.Concrete });
    }
    layPath(world, [[8, 15]]);
    send(sim, { type: 'setGate', x: 8, y: 14, edge: 1, gate: true, open: false });
    const exhibitId = world.exhibits.exhibitOf(world.map.index(8, 8));

    const ids: number[] = [];
    for (let i = 0; i < 8; i++) {
      const speciesId = 12 + i;
      const slot = spawnAnimal(
        world,
        SPECIES_BY_ID[speciesId]!,
        exhibitId,
        world.map.index(5 + i, 8),
        i % 2 === 0 ? AnimalSex.Male : AnimalSex.Female,
        0,
      );
      if (i === 5) world.animals.cols.flags[slot] |= AnimalFlag.Juvenile;
      ids.push(world.animals.slotToId[slot]!);
    }
    // Also spawn female Western Gorilla alongside Silverback Male
    const gorillaFemaleSlot = spawnAnimal(
      world,
      SPECIES_BY_ID[18]!,
      exhibitId,
      world.map.index(10, 10),
      AnimalSex.Female,
      0,
    );
    const gorillaFemaleId = world.animals.slotToId[gorillaFemaleSlot]!;

    const bytes = serialize(world);
    expect(summarizeSave(bytes).version).toBe(SAVE_VERSION);
    const restored = deserialize(bytes);

    expect(restored.animals.count).toBe(9);
    for (let i = 0; i < 8; i++) {
      const slot = restored.animals.idToSlot[ids[i]!]!;
      expect(restored.animals.cols.species[slot]).toBe(12 + i);
      expect(restored.animals.cols.exhibit[slot]).toBe(exhibitId);
      expect(restored.animals.cols.sex[slot]).toBe(i % 2 === 0 ? AnimalSex.Male : AnimalSex.Female);
    }
    const gfSlot = restored.animals.idToSlot[gorillaFemaleId]!;
    expect(restored.animals.cols.species[gfSlot]).toBe(18);
    expect(restored.animals.cols.sex[gfSlot]).toBe(AnimalSex.Female);
  });
});
