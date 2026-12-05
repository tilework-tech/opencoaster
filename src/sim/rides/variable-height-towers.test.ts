import { describe, expect, it } from 'vitest';
import { TRACK_STEPS_PER_LEVEL, Z_STEP } from '../core/constants';
import { Simulation } from '../core/simulation';
import { GuestState } from '../guests/guest-store';
import { ElementType, OWNED, Surface } from '../map/tile-map';
import { worldOccupancies } from '../map/occupancy';
import { spawnStaff, StaffKind } from '../staff/staff-store';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { deserialize, serialize, SAVE_VERSION } from '../../save/save';
import { PieceId } from '../track/catalog';
import { PieceMode } from '../track/track-types';
import { LIFT_RISE_LEVELS } from '../track/pieces/water-transport';
import { flatOwnedSim, GROUND, queueGuests, run, STATION_X, STATION_Y } from './coaster-fixtures';
import { BreakdownReason, repairTicksFor } from './breakdown-reasons';
import {
  DEFAULT_DROP_TOWER_HEIGHT,
  DEFAULT_LIFT_RISE_LEVELS,
  LAUNCHED_FREEFALL_REST_LEVEL,
  LAUNCHED_FREEFALL_SECTION_COST,
  LIFT_SECTION_COST,
  MAX_DROP_TOWER_HEIGHT,
  MAX_LIFT_RISE_LEVELS,
  MIN_DROP_TOWER_HEIGHT,
  MIN_LIFT_RISE_LEVELS,
  ROTO_DROP_REST_LEVEL,
  ROTO_DROP_SECTION_COST,
  TOWER_SECTION_REFUND_PERCENT,
  towerCabinLevelAt,
  towerCabinMilli,
  towerHeightRatingDelta,
  towerParts,
  towerRunTicks,
  variableHeightRideCost,
} from './observation-tower';
import { RideMode } from './ride-modes';
import { breakRide, serviceRide } from './ride-maintenance';
import {
  connectRideQueue,
  createRide,
  getRideRatings,
  joinRideQueue,
  placeRideEntranceExit,
  setObservationTowerHeight,
  setRideMode,
  setRideOpen,
} from './ride-operations';
import { rideConstructionCost } from './ride-refund';
import { RideResult } from './ride-results';
import { rideSystem } from './ride-system';
import { RidePhase, RideState } from './ride-store';
import { RIDE_CATALOG, RideType } from './ride-types';
import { liftExitPath, liftLandingLevel, liftRiseLevels, liftRoute } from './special-courses';
import { CoasterScene } from '../../render/coaster-scene';
import type { MapData } from '../../render/renderer';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';

const TOWER_X = 20;
const TOWER_Y = 20;

describe('Variable-height Launched Freefall & Roto-Drop', () => {
  it.each([
    [RideType.LaunchedFreefall, LAUNCHED_FREEFALL_SECTION_COST],
    [RideType.RotoDrop, ROTO_DROP_SECTION_COST],
  ] as const)(
    'creates ride %i at chosen heights with section pricing, clearance, and scaled ratings',
    (type, sectionCost) => {
      const sim = flatOwnedSim();
      sim.world.research.unlocked.add(type);
      const baseCost = RIDE_CATALOG[type].cost;
      const before = sim.world.economy.cash;

      sim.enqueue({
        type: 'createRide',
        rideType: type,
        x: TOWER_X,
        y: TOWER_Y,
        towerHeight: 24,
      });
      sim.step();

      const slot = 0;
      const rideId = sim.world.rides.slotToId[slot]!;
      const expectedCost = baseCost + (24 - DEFAULT_DROP_TOWER_HEIGHT) * sectionCost;
      expect(sim.world.rides.cols.towerHeight[slot]).toBe(24);
      expect(sim.world.economy.cash).toBe(before - expectedCost);
      expect(rideConstructionCost(sim.world, rideId)).toBe(expectedCost);
      expect(variableHeightRideCost(type, baseCost, 24)).toBe(expectedCost);

      const occ = worldOccupancies(sim.world).find(
        (volume) => volume.name === `${RIDE_CATALOG[type].name} 1`,
      );
      expect(occ?.clearance).toBe(occ!.base + 24 * Z_STEP);

      const tallRatings = getRideRatings(sim.world, rideId);
      const defaultRatings = {
        excitement: RIDE_CATALOG[type].baseExcitement,
        intensity: RIDE_CATALOG[type].baseIntensity,
        nausea: RIDE_CATALOG[type].baseNausea,
      };
      expect(tallRatings.excitement).toBeGreaterThan(defaultRatings.excitement);
      expect(tallRatings.intensity).toBeGreaterThan(defaultRatings.intensity);
      expect(tallRatings.nausea).toBeGreaterThan(defaultRatings.nausea);
    },
  );

  it.each([RideType.LaunchedFreefall, RideType.RotoDrop])(
    'preserves exact baseline ratings at legacy default height 14 and scales monotonically across 8..64 for %i',
    (type) => {
      const delta14 = towerHeightRatingDelta(type, DEFAULT_DROP_TOWER_HEIGHT);
      expect(delta14).toEqual({ excitement: 0, intensity: 0, nausea: 0 });

      const sim = flatOwnedSim();
      const id = createRide(sim.world, type, TOWER_X, TOWER_Y, 0, MIN_DROP_TOWER_HEIGHT);
      let prev = getRideRatings(sim.world, id);
      let prevRun = sim.world.rides.cols.runTicks[0]!;
      for (const h of [14, 24, 40, MAX_DROP_TOWER_HEIGHT]) {
        expect(setObservationTowerHeight(sim.world, id, h)).toBe(RideResult.Ok);
        const curr = getRideRatings(sim.world, id);
        const currRun = sim.world.rides.cols.runTicks[0]!;
        expect(curr.excitement).toBeGreaterThan(prev.excitement);
        expect(curr.intensity).toBeGreaterThan(prev.intensity);
        expect(curr.nausea).toBeGreaterThan(prev.nausea);
        expect(currRun).toBeGreaterThan(prevRun);
        prev = curr;
        prevRun = currRun;
      }
    },
  );

  it('refuses invalid heights and overhead obstructions on placement and post-build edit', () => {
    for (const type of [RideType.LaunchedFreefall, RideType.RotoDrop]) {
      for (const bad of [MIN_DROP_TOWER_HEIGHT - 1, MAX_DROP_TOWER_HEIGHT + 1, 14.5]) {
        const sim = flatOwnedSim();
        sim.world.research.unlocked.add(type);
        sim.enqueue({
          type: 'createRide',
          rideType: type,
          x: TOWER_X,
          y: TOWER_Y,
          towerHeight: bad,
        });
        sim.step();
        expect(sim.world.rides.count).toBe(0);
      }

      const sim = flatOwnedSim();
      sim.world.research.unlocked.add(type);
      sim.world.map.addElement(
        sim.world.map.index(TOWER_X, TOWER_Y),
        ElementType.Wall,
        24,
        26,
        0,
        0,
      );
      sim.enqueue({ type: 'createRide', rideType: type, x: TOWER_X, y: TOWER_Y, towerHeight: 30 });
      sim.step();
      expect(sim.world.rides.count).toBe(0);

      sim.enqueue({ type: 'createRide', rideType: type, x: TOWER_X, y: TOWER_Y, towerHeight: 14 });
      sim.step();
      expect(sim.world.rides.count).toBe(1);
      const id = sim.world.rides.slotToId[0]!;
      expect(setObservationTowerHeight(sim.world, id, 28)).toBe(RideResult.Blocked);
      expect(sim.world.rides.cols.towerHeight[0]).toBe(14);
    }
  });

  it('edits height post-build with per-section charges and 70% refunds and locks while open', () => {
    const sim = flatOwnedSim();
    const id = createRide(sim.world, RideType.RotoDrop, TOWER_X, TOWER_Y, 0, 14);
    const start = sim.world.economy.cash;

    expect(setObservationTowerHeight(sim.world, id, 20)).toBe(RideResult.Ok);
    expect(sim.world.economy.cash).toBe(start - 6 * ROTO_DROP_SECTION_COST);

    expect(setObservationTowerHeight(sim.world, id, 16)).toBe(RideResult.Ok);
    expect(sim.world.economy.cash).toBe(
      start -
        6 * ROTO_DROP_SECTION_COST +
        Math.floor((4 * ROTO_DROP_SECTION_COST * TOWER_SECTION_REFUND_PERCENT) / 100),
    );

    sim.world.rides.cols.state[0] = RideState.Open;
    expect(setObservationTowerHeight(sim.world, id, 18)).toBe(RideResult.Busy);
  });

  it('models Launched Freefall upward blast vs downward launch physics and Roto-Drop climb/hold/drop/brake', () => {
    const h = 30;
    const upTicks = towerRunTicks(RideType.LaunchedFreefall, h, RideMode.UpwardLaunch);
    const downTicks = towerRunTicks(RideType.LaunchedFreefall, h, RideMode.DownwardLaunch);
    expect(downTicks).toBeGreaterThan(upTicks);

    // Upward launch: starts at rest, blasts rapidly to top within first 40% of cycle, settles back to rest
    const upLevels = Array.from({ length: upTicks + 1 }, (_, t) =>
      towerCabinLevelAt(RideType.LaunchedFreefall, h, t, RideMode.UpwardLaunch),
    );
    expect(upLevels[0]).toBeCloseTo(LAUNCHED_FREEFALL_REST_LEVEL, 4);
    expect(Math.max(...upLevels)).toBeCloseTo(h - 3.5, 4);
    expect(upLevels.at(-1)!).toBeCloseTo(LAUNCHED_FREEFALL_REST_LEVEL, 2);

    // Downward launch: climbs steadily, pauses at top, drops quickly, settles back
    const downLevels = Array.from({ length: downTicks + 1 }, (_, t) =>
      towerCabinLevelAt(RideType.LaunchedFreefall, h, t, RideMode.DownwardLaunch),
    );
    expect(Math.max(...downLevels)).toBeCloseTo(h - 3.5, 4);
    expect(downLevels.at(-1)!).toBeCloseTo(LAUNCHED_FREEFALL_REST_LEVEL, 2);

    // Roto-Drop: slow climb (>50% of ticks), pause at top, rapid gravity drop, smooth magnetic brake
    const rotoTicks = towerRunTicks(RideType.RotoDrop, h, RideMode.FreefallDrop);
    const rotoLevels = Array.from({ length: rotoTicks + 1 }, (_, t) =>
      towerCabinLevelAt(RideType.RotoDrop, h, t, RideMode.FreefallDrop),
    );
    const peak = Math.max(...rotoLevels);
    expect(peak).toBeCloseTo(h - 3.5, 4);
    expect(rotoLevels[0]).toBeCloseTo(ROTO_DROP_REST_LEVEL, 4);
    expect(rotoLevels.at(-1)!).toBeCloseTo(ROTO_DROP_REST_LEVEL, 4);
    expect(rotoLevels.filter((v) => Math.abs(v - peak) < 1e-6).length).toBeGreaterThanOrEqual(75);
    // Max drop speed exceeds max climb speed dramatically
    let maxClimbStep = 0;
    let maxDropStep = 0;
    for (let i = 1; i < rotoLevels.length; i++) {
      const d = rotoLevels[i]! - rotoLevels[i - 1]!;
      if (d > maxClimbStep) maxClimbStep = d;
      if (-d > maxDropStep) maxDropStep = -d;
    }
    expect(maxDropStep).toBeGreaterThan(maxClimbStep * 5);

    // Switching Launched Freefall mode updates runTicks and ratings
    const sim = flatOwnedSim();
    const id = createRide(sim.world, RideType.LaunchedFreefall, TOWER_X, TOWER_Y, 0, h);
    expect(sim.world.rides.cols.runTicks[0]).toBe(upTicks);
    const upIntensity = getRideRatings(sim.world, id).intensity;
    expect(setRideMode(sim.world, id, RideMode.DownwardLaunch)).toBe(true);
    expect(sim.world.rides.cols.runTicks[0]).toBe(downTicks);
    expect(getRideRatings(sim.world, id).intensity).toBeGreaterThan(upIntensity);
  });

  it('strands drop tower carriages on breakdown and lowers them smoothly after repair', () => {
    const sim = flatOwnedSim();
    const w = sim.world;
    const id = createRide(w, RideType.RotoDrop, TOWER_X, TOWER_Y, 0, 28);
    expect(
      placeRideEntranceExit(w, id, { x: TOWER_X, y: TOWER_Y + 2 }, { x: TOWER_X + 2, y: TOWER_Y }),
    ).toBe(true);
    const line = [
      { x: TOWER_X, y: TOWER_Y + 2 },
      { x: TOWER_X, y: TOWER_Y + 3 },
      { x: TOWER_X + 1, y: TOWER_Y + 3 },
      { x: TOWER_X + 2, y: TOWER_Y + 3 },
    ];
    for (const tile of [...line, { x: TOWER_X + 2, y: TOWER_Y }])
      w.map.surface[w.map.index(tile.x, tile.y)] = Surface.Path;
    expect(connectRideQueue(w, id, line)).toBe(true);
    expect(setRideOpen(w, id, true)).toBe(true);
    for (let i = 0; i < 2; i++) {
      const g = w.guests.spawn();
      w.guests.cols.targetRide[g] = id;
      w.guests.cols.state[g] = GuestState.Waiting;
    }
    expect(joinRideQueue(w, id, 2)).toBe(true);

    while (w.rides.cols.phase[0] !== RidePhase.Running) sim.step();
    for (let i = 0; i < 200; i++) sim.step();
    breakRide(w, 0, BreakdownReason.SafetyCutOut);
    expect(w.rides.cols.phase[0]).toBe(RidePhase.Broken);
    const strandedMilli = w.rides.cols.phaseTicks[0]!;
    expect(strandedMilli).toBeGreaterThan(4_000);
    expect(
      towerCabinMilli(
        RideType.RotoDrop,
        28,
        w.rides.cols.phase[0]!,
        w.rides.cols.phaseTicks[0]!,
        w.rides.cols.runTicks[0]!,
        w.rides.cols.unloadTicks[0]!,
      ),
    ).toBe(strandedMilli);

    expect(spawnStaff(w, StaffKind.Mechanic)).toBe(true);
    const mech = w.staff.slotToId[w.staff.count - 1]!;
    for (let i = 0; i < repairTicksFor(BreakdownReason.SafetyCutOut); i++) {
      w.tick++;
      serviceRide(w, id, mech);
    }
    expect(w.rides.cols.phase[0]).toBe(RidePhase.Unloading);
    expect(w.rides.cols.phaseTicks[0]).toBeGreaterThan(w.rides.cols.unloadTicks[0]!);
    for (let i = 0; i < 2000 && w.rides.cols.boarded[0] > 0; i++) rideSystem.update(w);
    expect(w.rides.cols.boarded[0]).toBe(0);
    expect(w.rides.cols.guestsServed[0]).toBe(2);
  });

  it('produces modular base, shaft, and top parts matching height', () => {
    const parts = towerParts(RideType.LaunchedFreefall, 20);
    expect(parts[0]).toEqual({ part: 'base', level: 0 });
    expect(parts.at(-1)).toEqual({ part: 'top', level: 18 });
    expect(parts.filter((p) => p.part === 'shaft')).toHaveLength(17);
  });
});

describe('Variable-height Terrace Lift', () => {
  it('connects custom cliff elevations (2..32 levels), scales elevator cab travel, and unloads riders at the upper path', () => {
    const sim = flatOwnedSim();
    const w = sim.world;
    w.research.unlocked.add(RideType.TerraceLift);
    const rise = 14;
    const upper = GROUND + rise;

    // Raise upper terrace plateau north of the lift
    for (let y = 0; y <= STATION_Y - 1; y++) {
      for (let x = 0; x < w.map.width; x++) {
        w.map.heights[w.map.index(x, y)] = upper;
      }
    }

    const beforeCash = w.economy.cash;
    sim.enqueue({
      type: 'createRide',
      rideType: RideType.TerraceLift,
      x: STATION_X,
      y: STATION_Y,
      towerHeight: rise,
    });
    sim.step();
    const id = w.rides.slotToId[0]!;
    expect(liftRiseLevels(w, id)).toBe(rise);
    expect(w.economy.cash).toBe(
      beforeCash -
        (RIDE_CATALOG[RideType.TerraceLift].cost +
          (rise - DEFAULT_LIFT_RISE_LEVELS) * LIFT_SECTION_COST),
    );

    sim.enqueue({
      type: 'placeTrack',
      rideId: id,
      pieceType: PieceId.liftPlatform,
      x: STATION_X,
      y: STATION_Y,
      z: GROUND * TRACK_STEPS_PER_LEVEL,
      dir: 0,
      mode: PieceMode.Normal,
    });
    sim.step();

    expect(liftLandingLevel(w, id, false)).toBe(GROUND);
    expect(liftLandingLevel(w, id, true)).toBe(upper);
    const route = liftRoute(w, id);
    expect(route[8]).toBe(upper * Z_STEP);

    // Connect lower entrance at GROUND and upper exit on the level-18 cliff
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y + 2, z: GROUND });
    sim.enqueue({ type: 'placeRideEntrance', rideId: id, x: STATION_X, y: STATION_Y + 1 });
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y - 2, z: upper });
    sim.enqueue({ type: 'placeRideExit', rideId: id, x: STATION_X, y: STATION_Y - 1 });
    sim.step();
    expect(liftExitPath(w, id, 0)).toBeGreaterThanOrEqual(0);

    sim.enqueue({ type: 'setRideStatus', status: 'test', rideId: id });
    for (let i = 0; i < 4000 && w.rides.cols.tested[0] === 0; i++) sim.step();
    expect(w.rides.cols.tested[0]).toBe(1);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    expect(w.rides.cols.state[0]).toBe(RideState.Open);

    queueGuests(sim, id, 1);
    let maxCabZ = 0;
    for (let i = 0; i < 4000 && w.rides.cols.guestsServed[0] === 0; i++) {
      sim.step();
      if (w.vehicles.count > 0) maxCabZ = Math.max(maxCabZ, w.vehicles.cols.z[0]!);
    }
    run(sim, 4);
    expect(w.rides.cols.guestsServed[0]).toBe(1);
    expect(maxCabZ).toBeGreaterThanOrEqual((upper - 1) * Z_STEP);
    expect(w.guests.cols.state[0]).not.toBe(GuestState.Riding);
    expect(w.guests.cols.z[0]).toBe(upper * Z_STEP);

    // Verify CoasterScene renders modular liftPlatform + 14 liftShaft sections + 1 liftTop crown
    const snap = createSnapshot({ guests: 10, staff: 5, vehicles: 10, litter: 5 });
    writeSnapshot(w, snap);
    const scene = new CoasterScene();
    const mapData = {
      width: w.map.width,
      height: w.map.height,
      heights: w.map.heights,
      surface: w.map.surface,
      slope: w.map.slope,
      waterLevel: w.map.waterLevel,
    } as unknown as MapData;
    scene.build(snap, mapData, 0);
    const items = scene.items.slice(0, scene.length);
    const shafts = items.filter((item) => item.key.includes('track/terrace-lift/liftShaft/'));
    const tops = items.filter((item) => item.key.includes('track/terrace-lift/liftTop/'));
    expect(shafts).toHaveLength(rise);
    expect(tops).toHaveLength(1);
    expect(tops[0]!.z).toBe(upper * Z_STEP);
  });

  it('edits Terrace Lift height post-build with cost/refund, detaches mismatched exit, and enforces clearance', () => {
    const sim = flatOwnedSim();
    const w = sim.world;
    w.research.unlocked.add(RideType.TerraceLift);
    const id = createRide(w, RideType.TerraceLift, STATION_X, STATION_Y, 0, 6);
    sim.enqueue({
      type: 'placeTrack',
      rideId: id,
      pieceType: PieceId.liftPlatform,
      x: STATION_X,
      y: STATION_Y,
      z: GROUND * TRACK_STEPS_PER_LEVEL,
      dir: 0,
      mode: PieceMode.Normal,
    });
    sim.step();

    // Place upper exit at GROUND + 6
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y + 2, z: GROUND + 6 });
    sim.enqueue({ type: 'placeRideExit', rideId: id, x: STATION_X, y: STATION_Y + 1 });
    sim.step();
    expect(w.rides.cols.exitPlaced[0]).toBe(1);

    const beforeCash = w.economy.cash;
    expect(setObservationTowerHeight(w, id, 12)).toBe(RideResult.Ok);
    expect(w.rides.cols.towerHeight[0]).toBe(12);
    expect(w.economy.cash).toBe(beforeCash - 6 * LIFT_SECTION_COST);
    // Old exit at GROUND+6 is no longer valid at GROUND+12, so it was cleanly detached
    expect(w.rides.cols.exitPlaced[0]).toBe(0);
    expect(liftLandingLevel(w, id, true)).toBe(GROUND + 12);

    // Shortening refunds 70% per section
    expect(setObservationTowerHeight(w, id, 8)).toBe(RideResult.Ok);
    expect(w.economy.cash).toBe(
      beforeCash -
        6 * LIFT_SECTION_COST +
        Math.floor((4 * LIFT_SECTION_COST * TOWER_SECTION_REFUND_PERCENT) / 100),
    );

    // Range limits and overhead clearance
    expect(setObservationTowerHeight(w, id, MIN_LIFT_RISE_LEVELS - 1)).toBe(RideResult.Blocked);
    expect(setObservationTowerHeight(w, id, MAX_LIFT_RISE_LEVELS + 1)).toBe(RideResult.Blocked);
    w.map.addElement(
      w.map.index(STATION_X, STATION_Y),
      ElementType.Wall,
      GROUND + 14,
      GROUND + 16,
      0,
      0,
    );
    expect(setObservationTowerHeight(w, id, 20)).toBe(RideResult.Blocked);
    expect(w.rides.cols.towerHeight[0]).toBe(8);
  });
});

describe('Legacy save migration for variable-height drop towers and Terrace Lift', () => {
  it('round-trips custom heights in the current save version', () => {
    const sim = flatOwnedSim();
    const w = sim.world;
    w.map.ownership.fill(OWNED);
    const lf = createRide(w, RideType.LaunchedFreefall, 10, 10, 0, 32);
    const rd = createRide(w, RideType.RotoDrop, 16, 10, 0, 22);
    const lift = createRide(w, RideType.TerraceLift, 22, 10, 0, 18);

    const loaded = deserialize(serialize(w));
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(58);
    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[lf]!]).toBe(32);
    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[rd]!]).toBe(22);
    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[lift]!]).toBe(18);
  });

  it('migrates pre-v58 drop towers to height 14 and Terrace Lift to LIFT_RISE_LEVELS and makes them editable', () => {
    const sim = flatOwnedSim();
    const w = sim.world;
    const lf = createRide(w, RideType.LaunchedFreefall, 10, 10, 0, 14);
    const rd = createRide(w, RideType.RotoDrop, 16, 10, 0, 14);
    const lift = createRide(w, RideType.TerraceLift, 22, 10, 0, LIFT_RISE_LEVELS);
    // Simulate pre-v58 save where drop towers and terrace lift had towerHeight = 0
    w.rides.cols.towerHeight[0] = 0;
    w.rides.cols.towerHeight[1] = 0;
    w.rides.cols.towerHeight[2] = 0;

    const v57Bytes = withoutColumns(serialize(w), 57, allWorldViews(w), []);
    const loaded = deserialize(v57Bytes);
    const loadedSim = new Simulation(loaded);

    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[lf]!]).toBe(
      DEFAULT_DROP_TOWER_HEIGHT,
    );
    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[rd]!]).toBe(
      DEFAULT_DROP_TOWER_HEIGHT,
    );
    expect(loaded.rides.cols.towerHeight[loaded.rides.idToSlot[lift]!]).toBe(LIFT_RISE_LEVELS);

    // All three legacy rides are now height-editable!
    expect(setObservationTowerHeight(loadedSim.world, lf, 26)).toBe(RideResult.Ok);
    expect(setObservationTowerHeight(loadedSim.world, rd, 10)).toBe(RideResult.Ok);
    expect(setObservationTowerHeight(loadedSim.world, lift, 14)).toBe(RideResult.Ok);
  });
});
