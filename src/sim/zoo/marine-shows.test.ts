import { describe, expect, it } from 'vitest';
import { resolveSceneryRotation } from '../../app/tools/scenery-placement';
import { deserialize, SAVE_VERSION, serialize, summarizeSave } from '../../save/save';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { UndoManager } from '../core/undo';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { GuestState, GuestThought } from '../guests/guest-store';
import { PathAddition, placePath, setPathAddition } from '../map/paths';
import { placeScenery, SCENERY_BY_ID, SceneryItem } from '../map/scenery';
import { OWNED } from '../map/tile-map';
import { hireStaff, StaffKind, StaffTask } from '../staff/staff-store';
import { spawnAnimal } from './animal-placement';
import { AnimalSex } from './animal-store';
import { edgeHasAquariumGlass } from './aquarium';
import { BarrierId } from './barriers';
import { SPECIES_BY_ID } from './species';
import { projectZoo } from '../../worker/zoo-snapshot';
import {
  BLEACHER_SEATS_PER_SECTION,
  BLEACHER_SPLASH_SEATS_PER_SECTION,
  exhibitBleacherTiles,
  ShowPhase,
  showPodiumExhibit,
  syncMarineShowPodiums,
} from './marine-shows';

function setupAquariumShowPark() {
  const sim = new Simulation({ seed: 62, width: 32, height: 32 });
  const { world } = sim;
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  world.map.fillFlat(4);
  world.map.waterLevel.fill(0);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 10_000_000;
  world.scenario.zoo = { enabled: true };

  // Build a 6x5 deep Aquarium Glass tank (x: 10..15, y: 10..14) with floor Z=2 and water level Z=6 (depth 4).
  for (let y = 10; y <= 14; y++) {
    for (let x = 10; x <= 15; x++) {
      const idx = world.map.index(x, y);
      world.map.heights[idx] = 2;
      world.map.waterLevel[idx] = 6;
      world.map.refreshTileSurface(idx);
    }
  }
  for (let x = 10; x <= 15; x++) {
    run({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y: 10, edge: 3, barrierId: BarrierId.AquariumGlass },
    });
    run({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y: 14, edge: 1, barrierId: BarrierId.AquariumGlass },
    });
  }
  for (let y = 10; y <= 14; y++) {
    run({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 10, y, edge: 2, barrierId: BarrierId.AquariumGlass },
    });
    run({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 15, y, edge: 0, barrierId: BarrierId.AquariumGlass },
    });
  }

  // Place WaterFilter beside west tank wall (9,12 — non-path tile), Donation Box on the south promenade (14,15),
  // and pass-through MarineShowPodium & AquariumBleachers right on the south promenade!
  for (let x = 8; x <= 17; x++) placePath(world.map, { x, y: 15 });
  for (let y = 13; y <= 15; y++) placePath(world.map, { x: 9, y });

  expect(placeScenery(world.map, 9, 12, SceneryItem.WaterFilter, 0)).toBe(true);
  expect(placeScenery(world.map, 11, 15, SceneryItem.MarineShowPodium, 3)).toBe(true);
  expect(placeScenery(world.map, 12, 15, SceneryItem.AquariumBleachers, 3)).toBe(true);
  expect(placeScenery(world.map, 13, 15, SceneryItem.AquariumBleachers, 3)).toBe(true);
  expect(setPathAddition(world.map, 14, 15, PathAddition.DonationBox)).toBe(true);

  sim.step();

  const tankTile = world.map.index(12, 12);
  const exhibitId = world.exhibits.exhibitOf(tankTile);
  expect(exhibitId).toBeGreaterThan(0);

  // Adopt 2 Bottlenose Dolphins (20) & 1 Orca (21)
  expect(
    spawnAnimal(world, SPECIES_BY_ID[20]!, exhibitId, tankTile, AnimalSex.Female, 0),
  ).toBeGreaterThanOrEqual(0);
  expect(
    spawnAnimal(world, SPECIES_BY_ID[20]!, exhibitId, tankTile, AnimalSex.Male, 0),
  ).toBeGreaterThanOrEqual(0);
  expect(
    spawnAnimal(world, SPECIES_BY_ID[21]!, exhibitId, tankTile, AnimalSex.Male, 0),
  ).toBeGreaterThanOrEqual(0);

  // Hire an Aquarist (Zookeeper) on the perimeter path & spawn guests nearby
  expect(hireStaff(world, StaffKind.Zookeeper)).toBe(true);
  const keeperSlot = world.staff.count - 1;
  const keeperId = world.staff.slotToId[keeperSlot]!;
  world.staff.cols.x[keeperSlot] = 10 * TILE_UNITS + 128;
  world.staff.cols.y[keeperSlot] = 15 * TILE_UNITS + 128;
  world.staff.cols.z[keeperSlot] = 4 * Z_STEP;

  const guestIds: number[] = [];
  for (const [gx, gy] of [
    [12, 15],
    [13, 15],
    [11, 15],
    [14, 15],
    [15, 15],
    [16, 15],
    [9, 14],
    [9, 13],
  ] as const) {
    const slot = world.guests.spawn();
    expect(slot).toBeGreaterThanOrEqual(0);
    world.guests.cols.x[slot] = gx * TILE_UNITS + 128;
    world.guests.cols.y[slot] = gy * TILE_UNITS + 128;
    world.guests.cols.z[slot] = 4 * Z_STEP;
    world.guests.cols.state[slot] = GuestState.Wandering;
    world.guests.cols.cash[slot] = 5000;
    world.guests.cols.happiness[slot] = 200;
    world.guests.cols.energy[slot] = 220;
    guestIds.push(world.guests.slotToId[slot]!);
  }

  sim.step();
  return { sim, world, run, exhibitId, keeperId, guestIds, podiumTile: world.map.index(11, 15) };
}

describe('Aquariums Phase 2 — Bleachers, Marine Show Podium & Splash Shows', () => {
  it('registers fixed SceneryItem IDs 10085 (Aquarium Bleachers) & 10086 (Marine Show Podium) cleanly', () => {
    expect(SceneryItem.AquariumBleachers).toBe(10085);
    expect(SceneryItem.MarineShowPodium).toBe(10086);
    const bleachers = SCENERY_BY_ID[10085];
    const podium = SCENERY_BY_ID[10086];
    expect(bleachers).toBeDefined();
    expect(podium).toBeDefined();
    expect(bleachers?.passThrough).toBe(true);
    expect(bleachers?.directional).toBe(true);
    expect(bleachers?.native).toBe(true);
    expect(podium?.passThrough).toBe(true);
    expect(podium?.directional).toBe(true);
    expect(podium?.native).toBe(true);
    // Phase 1B aquatic enrichment IDs 10081-10084 remain distinct from 10085-10086
    for (const aquaticId of [10081, 10082, 10083, 10084]) {
      expect(SCENERY_BY_ID[aquaticId]?.id).toBe(aquaticId);
      expect(SCENERY_BY_ID[aquaticId]?.aquatic).toBeDefined();
    }
  });

  it('auto-orients Bleachers & Show Podium toward adjacent water-filled Aquarium tank + respects manual Z/R rotate', () => {
    const { world } = setupAquariumShowPark();
    const mapLike = {
      width: world.map.width,
      height: world.map.height,
      heights: world.map.heights,
      waterLevel: world.map.waterLevel,
      slope: world.map.slope,
    } as Parameters<typeof resolveSceneryRotation>[0];

    // South of tank (y=15, tank at y=14 -> dir 3 = -y)
    expect(resolveSceneryRotation(mapLike, 12, 15, SceneryItem.AquariumBleachers, 0)).toBe(3);
    expect(resolveSceneryRotation(mapLike, 12, 15, SceneryItem.MarineShowPodium, 0)).toBe(3);
    // Manual Z/R rotation offset (+1 CW from 3 -> 0)
    expect(resolveSceneryRotation(mapLike, 12, 15, SceneryItem.AquariumBleachers, 1)).toBe(0);
    // West of tank (x=9, tank at x=10 -> dir 0 = +x)
    expect(resolveSceneryRotation(mapLike, 9, 12, SceneryItem.AquariumBleachers, 0)).toBe(0);
    // North of tank (y=9, tank at y=10 -> dir 1 = +y)
    expect(resolveSceneryRotation(mapLike, 12, 9, SceneryItem.MarineShowPodium, 0)).toBe(1);
    // East of tank (x=16, tank at x=15 -> dir 2 = -x)
    expect(resolveSceneryRotation(mapLike, 16, 12, SceneryItem.AquariumBleachers, 0)).toBe(2);
  });

  it('runs a full Dolphin & Orca Splash Show with synchronized breaches, wave plumes, SFX, Aquarist hosting, Splash Zone thoughts & donations', () => {
    const { sim, world, run, exhibitId, keeperId, podiumTile } = setupAquariumShowPark();
    syncMarineShowPodiums(world, true);
    expect(showPodiumExhibit(world, podiumTile)).toBe(exhibitId);
    expect(exhibitBleacherTiles(world, exhibitId)).toHaveLength(2);

    const snapBefore = projectZoo(world);
    const showView = snapBefore.marineShows?.find((s) => s.tile === podiumTile);
    expect(showView).toBeDefined();
    expect(showView?.bleacherCount).toBe(2);
    expect(showView?.bleacherSeats).toBe(2 * BLEACHER_SEATS_PER_SECTION);
    expect(showView?.splashZoneSeats).toBe(2 * BLEACHER_SPLASH_SEATS_PER_SECTION);
    expect(showView?.performers.map((p) => p.speciesId).sort()).toEqual([20, 21]);

    // Trigger "Start Splash Show Now"
    run({ type: 'zoo', action: { type: 'startMarineShow', tile: podiumTile } });
    const podium = world.marineShows.podiums.get(podiumTile)!;
    expect(podium.phase).toBe(ShowPhase.Gathering);
    expect(podium.keeperId).toBe(keeperId);

    let sawActive = false;
    let sawHostingTask = false;
    let sawHighBreach = false;
    let sawGiantWavePlume = false;
    const seenAudio = new Set<string>();
    const surfaceZ = 6 * Z_STEP - 32;

    for (let i = 0; i < 380; i++) {
      sim.step();
      if (podium.phase === ShowPhase.Active) sawActive = true;
      if (world.staffTasks[keeperId] === StaffTask.HostingMarineShow) sawHostingTask = true;
      for (let slot = 0; slot < world.animals.count; slot++) {
        if (world.animals.cols.z[slot]! > surfaceZ + Z_STEP * 1.4) sawHighBreach = true;
      }
      for (const ev of world.visualEvents.recent(world.tick)) {
        if (ev.kind === 'splash' && ev.value >= 3) sawGiantWavePlume = true;
      }
      for (const a of world.audioEvents) seenAudio.add(a.type);
      if (podium.showsCompleted >= 1) break;
    }

    expect(sawActive).toBe(true);
    expect(sawHostingTask).toBe(true);
    expect(sawHighBreach).toBe(true);
    expect(sawGiantWavePlume).toBe(true);
    expect(seenAudio.has('whistle')).toBe(true);
    expect(seenAudio.has('marineChorus')).toBe(true);
    expect(seenAudio.has('splash')).toBe(true);
    expect(seenAudio.has('applause')).toBe(true);
    expect(seenAudio.has('cheer')).toBe(true);

    expect(podium.showsCompleted).toBe(1);
    expect(podium.totalAttendance).toBeGreaterThan(0);
    expect(podium.totalSplashZoneGuests).toBeGreaterThan(0);
    expect(podium.totalDonations).toBeGreaterThan(0);
    expect(world.exhibitMetadata.get(exhibitId)?.donationTotal ?? 0).toBeGreaterThanOrEqual(
      podium.totalDonations,
    );

    // Verify guests received thrilled Splash Zone & Orca jump thoughts!
    let sawSplashThought = false;
    let sawOrcaThought = false;
    const g = world.guests.cols;
    for (let slot = 0; slot < world.guests.count; slot++) {
      const thoughts = [g.thought0[slot], g.thought1[slot], g.thought2[slot], g.thought3[slot]];
      if (thoughts.includes(GuestThought.SplashZoneSoaked)) sawSplashThought = true;
      if (thoughts.includes(GuestThought.MarineShowOrcaJump)) sawOrcaThought = true;
    }
    expect(sawSplashThought).toBe(true);
    expect(sawOrcaThought).toBe(true);
  });

  it('auto-triggers scheduled Splash Shows according to intervalMonths', () => {
    const { sim, world, run, podiumTile } = setupAquariumShowPark();
    run({
      type: 'zoo',
      action: { type: 'setMarineShowSchedule', tile: podiumTile, intervalMonths: 3 },
    });
    const podium = world.marineShows.podiums.get(podiumTile)!;
    expect(podium.intervalMonths).toBe(3);
    expect(podium.nextShowTick).toBe(world.tick + 3 * TICKS_PER_MONTH);

    // Does not fire early at nextShowTick - 1, and triggers right at nextShowTick!
    world.tick = podium.nextShowTick - 1;
    sim.step();
    expect(podium.phase).toBe(ShowPhase.Idle);
    sim.step();
    expect(podium.phase).toBe(ShowPhase.Gathering);
  });

  it('supports Ctrl+Z undo/redo and Bulldozer cleanup without shattering adjacent Aquarium Glass walls', () => {
    const { sim, world } = setupAquariumShowPark();
    const undo = new UndoManager();

    const applyUndoable = (cmd: Parameters<Simulation['enqueue']>[0]) => {
      const capture = undo.beforeCommand(world, cmd);
      sim.enqueue(cmd);
      sim.applyPendingCommands();
      undo.afterCommand(world, cmd, capture);
    };

    // Place a new bleacher on path tile (15,15), then Undo & Redo
    applyUndoable({
      type: 'placeScenery',
      x: 15,
      y: 15,
      item: SceneryItem.AquariumBleachers,
      rotation: 3,
    });
    expect(
      exhibitBleacherTiles(world, world.exhibits.exhibitOf(world.map.index(12, 12))),
    ).toHaveLength(3);

    expect(undo.undo(world).ok).toBe(true);
    expect(
      exhibitBleacherTiles(world, world.exhibits.exhibitOf(world.map.index(12, 12))),
    ).toHaveLength(2);

    expect(undo.redo(world).ok).toBe(true);
    expect(
      exhibitBleacherTiles(world, world.exhibits.exhibitOf(world.map.index(12, 12))),
    ).toHaveLength(3);

    // Bulldozer on the Bleachers & Show Podium removes them cleanly WITHOUT shattering adjacent Aquarium Glass!
    const tile11 = world.map.index(11, 15);
    const tile12 = world.map.index(12, 15);
    sim.enqueue({ type: 'clearScenery', x: 11, y: 15, width: 2, height: 1 });
    sim.applyPendingCommands();
    syncMarineShowPodiums(world, true);

    expect(world.marineShows.podiums.has(tile11)).toBe(false);
    expect(
      exhibitBleacherTiles(world, world.exhibits.exhibitOf(world.map.index(12, 12))),
    ).not.toContain(tile12);
    // Tank glass wall along y=14 south edge & deep water remain 100% intact!
    expect(edgeHasAquariumGlass(world.map, world.map.index(11, 14), 1)).toBe(true);
    expect(edgeHasAquariumGlass(world.map, world.map.index(12, 14), 1)).toBe(true);
    expect(world.map.waterLevel[world.map.index(12, 14)]).toBe(6);
  });

  it('persists Marine Splash Shows cleanly in Save v62 and loads older v61 saves backwards-compatibly', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(62);
    const { sim, world, run, podiumTile } = setupAquariumShowPark();
    run({
      type: 'zoo',
      action: { type: 'setMarineShowSchedule', tile: podiumTile, intervalMonths: 3 },
    });
    run({ type: 'zoo', action: { type: 'startMarineShow', tile: podiumTile } });
    for (let i = 0; i < 380; i++) {
      sim.step();
      if ((world.marineShows.podiums.get(podiumTile)?.showsCompleted ?? 0) >= 1) break;
    }

    const beforeHash = hashWorld(world);
    const beforePodium = { ...world.marineShows.podiums.get(podiumTile)! };
    expect(beforePodium.showsCompleted).toBe(1);
    expect(beforePodium.totalSplashZoneGuests).toBeGreaterThan(0);

    const bytes = serialize(world);
    expect(summarizeSave(bytes).version).toBe(SAVE_VERSION);

    const restored = deserialize(bytes);
    expect(hashWorld(restored)).toBe(beforeHash);
    const restoredPodium = restored.marineShows.podiums.get(podiumTile);
    expect(restoredPodium).toEqual(beforePodium);

    // Simulate a v61 save (no `zoo.marineShows` key, version 61) and confirm clean backwards-compatible load!
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLen = dv.getUint32(4, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLen)));
    header.version = 61;
    delete header.zoo.marineShows;
    const v61HeaderBytes = new TextEncoder().encode(JSON.stringify(header));
    const v61Bytes = new Uint8Array(8 + v61HeaderBytes.length + (bytes.byteLength - 8 - headerLen));
    const v61Dv = new DataView(v61Bytes.buffer);
    v61Dv.setUint32(0, dv.getUint32(0, true), true);
    v61Dv.setUint32(4, v61HeaderBytes.length, true);
    v61Bytes.set(v61HeaderBytes, 8);
    v61Bytes.set(bytes.subarray(8 + headerLen), 8 + v61HeaderBytes.length);

    const loadedV61 = deserialize(v61Bytes);
    expect(loadedV61.animals.count).toBe(world.animals.count);
    // On first sync after load, existing podium scenery is discovered fresh without error
    syncMarineShowPodiums(loadedV61, true);
    expect(loadedV61.marineShows.podiums.has(podiumTile)).toBe(true);
  });
});
