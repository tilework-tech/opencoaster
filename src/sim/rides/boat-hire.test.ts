import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../../save/save';
import { DISTRICT_STYLES } from '../../../tools/sprites/models/district-attractions';
import { renderWorldMesh, TRANSPARENT } from '../../../tools/sprites/raster';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../core/constants';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { GuestState, spawnGuest } from '../guests/guest-store';
import { setWaterLevel } from '../map/land';
import { applyLand, LandAction, LandResult } from '../map/land-tool';
import { overlappingRideNames } from '../map/occupancy';
import { Surface } from '../map/tile-map';
import { pieceByName, PieceId } from '../track/catalog';
import { circuitStatus, getConstructionCursor } from '../track/construction';
import { previewCircuit } from '../track/track-commands';
import { PieceMode, TrackResult } from '../track/track-types';
import { VehicleState } from '../vehicles/vehicle-store';
import { stepVehicles, syncVehicleTracks, VehicleTrackRegistry } from '../vehicles/vehicle-system';
import { writeCarPoses } from '../../worker/car-poses';
import { extractMapData } from '../../worker/map-data';
import { rideHutPlacement } from '../../render/world-art';
import {
  getHireLakeNav,
  HireBoatPhase,
  hireBoatFreeRoamPhase,
  hireBoatSpeed,
  hireBoatVariant,
  hireDockAutoDir,
  hireWaterSnapLevel,
  isHireGuidedCircuit,
} from './boat-hire';
import { validateRidePlacement } from './ride-footprint';
import { RideResult } from './ride-results';
import { FeedbackDomain } from '../core/feedback';
import { feedbackMessage, previewStatus } from '../../ui/track-tool';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  GROUND,
  queueGuests,
  run,
  STATION_X,
  STATION_Y,
} from './coaster-fixtures';
import { RideState } from './ride-store';
import { RideType } from './ride-types';
import { HIRE_BOAT_MODES } from './ride-types/water';

const normal = PieceMode.Normal;

function wetLake(
  sim: Simulation,
  x0: number,
  y0: number,
  width: number,
  height: number,
  waterLevel = GROUND + 1,
  bedHeight = GROUND,
): void {
  const { map } = sim.world;
  for (let y = y0; y < y0 + height; y++) {
    for (let x = x0; x < x0 + width; x++) {
      const tile = map.index(x, y);
      map.heights[tile] = bedHeight;
      map.waterLevel[tile] = waterLevel;
      map.surface[tile] = Surface.Water;
    }
  }
  map.revision++;
}

function waitForTest(sim: Simulation, rideId: number): void {
  const { rides } = sim.world;
  const slot = rides.idToSlot[rideId];
  sim.enqueue({ type: 'setRideStatus', status: 'test', rideId });
  sim.step();
  expect(rides.cols.state[slot]).toBe(RideState.Testing);
  for (let i = 0; i < 6000 && rides.cols.state[slot] === RideState.Testing; i++) sim.step();
  expect(rides.cols.tested[slot]).toBe(1);
  expect(rides.cols.excitement[slot]).toBeGreaterThan(80);
}

describe('Harbor Boat Hire — free-roaming lake & guided water track', () => {
  it('sends multiple boats on distinct smooth free-roaming lake routes and returns them cleanly', () => {
    const sim = flatOwnedSim(17);
    const id = createCoaster(sim, RideType.HarborBoatHire);
    // Wide 10x9 connected lake + a disconnected pond separated by dry land.
    wetLake(sim, STATION_X + 1, STATION_Y - 4, 10, 9, GROUND + 1, GROUND);
    wetLake(sim, STATION_X + 13, STATION_Y - 4, 4, 4, GROUND + 1, GROUND);
    buildCircuit(sim, id, [['harborDock', normal]], {
      x: STATION_X,
      y: STATION_Y,
      z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
      dir: 0,
    });

    const nav = getHireLakeNav(sim.world, id);
    expect(nav).not.toBeNull();
    expect(nav!.maxBoats).toBeGreaterThanOrEqual(4);
    expect(circuitStatus(sim.world, id)).toMatchObject({ closed: false, complete: true });

    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 16);

    let maxSimultaneousOnLake = 0;
    const visitedY = new Set<number>();
    const visitedX = new Set<number>();
    const observedHeadings = new Set<number>();
    const poseLayer = { count: 0, data: new Int32Array(64) };

    for (let t = 0; t < 4400; t++) {
      sim.step();
      const v = sim.world.vehicles;
      let onLake = 0;
      for (let s = 0; s < v.count; s++) {
        if (v.cols.rideId[s] !== id) continue;
        const phase = hireBoatFreeRoamPhase(v.cols, s);
        if (phase === HireBoatPhase.Roaming || phase === HireBoatPhase.Homing) {
          onLake++;
          const tx = v.cols.x[s] >> 8;
          const ty = v.cols.y[s] >> 8;
          // Must strictly stay inside connected lake (never dry land or disconnected pond).
          expect(tx).toBeGreaterThanOrEqual(STATION_X + 1);
          expect(tx).toBeLessThanOrEqual(STATION_X + 10);
          expect(ty).toBeGreaterThanOrEqual(STATION_Y - 4);
          expect(ty).toBeLessThanOrEqual(STATION_Y + 4);
          expect(v.cols.z[s]).toBe((GROUND + 1) * Z_STEP);
          visitedX.add(tx);
          visitedY.add(ty);
        }
      }
      if (onLake > maxSimultaneousOnLake) maxSimultaneousOnLake = onLake;
      if (onLake >= 2) {
        writeCarPoses(sim.world, poseLayer);
        for (let i = 0; i < poseLayer.count; i++) {
          observedHeadings.add(poseLayer.data[i * 4 + 3] & 7);
        }
      }
    }

    expect(maxSimultaneousOnLake).toBeGreaterThanOrEqual(4);
    // Boats must spread across multiple Y rows (true 2D meandering, not a single line!).
    expect(visitedY.size).toBeGreaterThanOrEqual(4);
    expect(visitedX.size).toBeGreaterThanOrEqual(5);
    expect(observedHeadings.size).toBeGreaterThanOrEqual(4);
    expect(sim.world.rides.cols.guestsServed[sim.world.rides.idToSlot[id]]).toBe(16);
    // Once queue empties and boats return, no duplicate empty boats remain parked or roaming.
    expect(sim.world.vehicles.count).toBeLessThanOrEqual(1);
  });

  it('builds, auto-completes, tests, and operates a closed guided water-channel circuit', () => {
    const sim = flatOwnedSim(23);
    const id = createCoaster(sim, RideType.HarborBoatHire);
    // Lagoon covering x=20..28, y=18..25 at level GROUND+1 (north bank y=17 is dry shore).
    wetLake(sim, STATION_X - 2, STATION_Y, 10, 8, GROUND + 1, GROUND);

    const start = {
      x: STATION_X,
      y: STATION_Y,
      z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
      dir: 0,
    };

    // Place dry-land water channel check: dry tile next to a shore dock must be rejected!
    const drySim = flatOwnedSim(24);
    const dryId = createCoaster(drySim, RideType.HarborBoatHire);
    wetLake(drySim, STATION_X + 1, STATION_Y, 1, 1, GROUND + 1, GROUND);
    buildCircuit(
      drySim,
      dryId,
      [
        ['harborDock', normal],
        ['flat', normal],
        ['flat', normal],
      ],
      {
        x: STATION_X,
        y: STATION_Y,
        z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
        dir: 0,
      },
    );
    expect(drySim.world.track.lastResult).toBe(TrackResult.NeedsWater);

    // Build an extended 2-tile dock + most of a guided canal loop, then auto-complete the circuit.
    buildCircuit(
      sim,
      id,
      [
        ['harborDock', normal],
        ['harborDock', normal],
        ['flat', normal],
        ['smallRight', normal],
        ['flat', normal],
        ['smallRight', normal],
        ['flat', normal],
        ['flat', normal],
        ['flat', normal],
        ['smallRight', normal],
      ],
      start,
    );
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
    const plan = previewCircuit(sim.world, id);
    expect(plan).not.toBeNull();
    sim.enqueue({ type: 'completeCircuit', rideId: id, pieces: plan!.pieces });
    sim.step();
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
    expect(isHireGuidedCircuit(sim.world, id)).toBe(true);
    expect(circuitStatus(sim.world, id)).toMatchObject({
      closed: true,
      complete: true,
      stations: 2,
    });

    // Connect entrance/exit on the north shore (y = STATION_Y - 1).
    sim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y - 2 });
    sim.enqueue({ type: 'placePath', x: STATION_X + 1, y: STATION_Y - 2 });
    sim.enqueue({ type: 'placeRideEntrance', rideId: id, x: STATION_X, y: STATION_Y - 1 });
    sim.enqueue({ type: 'placeRideExit', rideId: id, x: STATION_X + 1, y: STATION_Y - 1 });
    sim.step();

    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 10);

    let maxBoatsOnCircuit = 0;
    for (let i = 0; i < 4500; i++) {
      sim.step();
      let running = 0;
      for (let s = 0; s < sim.world.vehicles.count; s++) {
        if (
          sim.world.vehicles.cols.rideId[s] === id &&
          sim.world.vehicles.cols.state[s] === VehicleState.Running
        )
          running++;
      }
      if (running > maxBoatsOnCircuit) maxBoatsOnCircuit = running;
    }

    expect(maxBoatsOnCircuit).toBeGreaterThanOrEqual(2);
    expect(sim.world.rides.cols.guestsServed[sim.world.rides.idToSlot[id]]).toBe(10);

    // Draining water under a guided water-channel piece closes and invalidates the ride.
    sim.enqueue({
      type: 'setWater',
      x: STATION_X + 2,
      y: STATION_Y,
      width: 1,
      height: 1,
      level: 0,
    });
    sim.step();
    expect(sim.world.rides.cols.state[sim.world.rides.idToSlot[id]]).toBe(RideState.Closed);
    expect(circuitStatus(sim.world, id).complete).toBe(false);
  });

  it('supports hybrid open-ended water channels exiting into a free-roaming lake', () => {
    const sim = flatOwnedSim(31);
    const id = createCoaster(sim, RideType.HarborBoatHire);
    // Canal from x=21..23, y=20 opening into a wide lake at x=24..31, y=16..24.
    wetLake(sim, STATION_X + 1, STATION_Y, 3, 1, GROUND + 1, GROUND);
    wetLake(sim, STATION_X + 4, STATION_Y - 4, 8, 9, GROUND + 1, GROUND);

    buildCircuit(
      sim,
      id,
      [
        ['harborDock', normal],
        ['flat', normal],
        ['flat', normal],
      ],
      {
        x: STATION_X,
        y: STATION_Y,
        z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
        dir: 0,
      },
    );
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
    const cursor = getConstructionCursor(sim.world, id);
    expect(cursor.x).toBe(STATION_X + 3);
    expect(circuitStatus(sim.world, id)).toMatchObject({ closed: false, complete: true });

    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 6);

    let enteredOpenLake = false;
    let returnedViaChannel = false;
    for (let i = 0; i < 3200; i++) {
      sim.step();
      const v = sim.world.vehicles;
      for (let s = 0; s < v.count; s++) {
        if (v.cols.rideId[s] !== id) continue;
        const phase = hireBoatFreeRoamPhase(v.cols, s);
        if (phase === HireBoatPhase.Roaming && v.cols.x[s] >= (STATION_X + 4) * TILE_UNITS) {
          enteredOpenLake = true;
        }
        if (phase === HireBoatPhase.ReturningTrack) {
          returnedViaChannel = true;
        }
      }
    }

    expect(enteredOpenLake).toBe(true);
    expect(returnedViaChannel).toBe(true);
    expect(sim.world.rides.cols.guestsServed[sim.world.rides.idToSlot[id]]).toBe(6);
  });

  it('supports all 6 boat variants cleanly in both free-roaming lake and guided-track modes', () => {
    expect(HIRE_BOAT_MODES).toHaveLength(6);
    const seenSpeeds = new Set<number>();

    for (let idx = 0; idx < HIRE_BOAT_MODES.length; idx++) {
      const mode = HIRE_BOAT_MODES[idx].mode;
      expect(hireBoatVariant(mode)).toBe(idx);
      seenSpeeds.add(hireBoatSpeed(mode));

      // Free-roaming lake mode
      const freeSim = flatOwnedSim(100 + idx);
      const freeId = createCoaster(freeSim, RideType.HarborBoatHire);
      wetLake(freeSim, STATION_X + 1, STATION_Y - 2, 6, 5, GROUND + 1, GROUND);
      buildCircuit(freeSim, freeId, [['harborDock', normal]], {
        x: STATION_X,
        y: STATION_Y,
        z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
        dir: 0,
      });
      connectStation(freeSim, freeId);
      freeSim.enqueue({ type: 'setRideMode', rideId: freeId, mode });
      freeSim.step();
      waitForTest(freeSim, freeId);
      freeSim.enqueue({ type: 'setRideStatus', status: 'open', rideId: freeId });
      freeSim.step();
      queueGuests(freeSim, freeId, 2);
      run(freeSim, 1800);
      expect(freeSim.world.rides.cols.guestsServed[freeSim.world.rides.idToSlot[freeId]]).toBe(2);

      // Guided water-track circuit mode
      const guidedSim = flatOwnedSim(200 + idx);
      const guidedId = createCoaster(guidedSim, RideType.HarborBoatHire);
      wetLake(guidedSim, STATION_X - 2, STATION_Y, 10, 7, GROUND + 1, GROUND);
      buildCircuit(
        guidedSim,
        guidedId,
        [
          ['harborDock', normal],
          ['harborDock', normal],
          ['flat', normal],
          ['smallRight', normal],
          ['flat', normal],
          ['smallRight', normal],
          ['flat', normal],
          ['flat', normal],
          ['flat', normal],
          ['smallRight', normal],
          ['flat', normal],
          ['smallRight', normal],
        ],
        { x: STATION_X, y: STATION_Y, z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL, dir: 0 },
      );
      guidedSim.enqueue({ type: 'placePath', x: STATION_X, y: STATION_Y - 2 });
      guidedSim.enqueue({ type: 'placePath', x: STATION_X + 1, y: STATION_Y - 2 });
      guidedSim.enqueue({
        type: 'placeRideEntrance',
        rideId: guidedId,
        x: STATION_X,
        y: STATION_Y - 1,
      });
      guidedSim.enqueue({
        type: 'placeRideExit',
        rideId: guidedId,
        x: STATION_X + 1,
        y: STATION_Y - 1,
      });
      guidedSim.enqueue({ type: 'setRideMode', rideId: guidedId, mode });
      guidedSim.step();
      waitForTest(guidedSim, guidedId);
      guidedSim.enqueue({ type: 'setRideStatus', status: 'open', rideId: guidedId });
      guidedSim.step();
      expect(guidedSim.world.rides.cols.state[guidedSim.world.rides.idToSlot[guidedId]]).toBe(
        RideState.Open,
      );
      queueGuests(guidedSim, guidedId, 2);
      run(guidedSim, 3000);
      expect(
        guidedSim.world.rides.cols.guestsServed[guidedSim.world.rides.idToSlot[guidedId]],
      ).toBe(2);
    }

    expect(seenSpeeds.size).toBe(6);
  });

  it('never draws from world.rng on hot paths and preserves bit-exact save/reload determinism', () => {
    const makeSim = () => {
      const sim = flatOwnedSim(55);
      const id = createCoaster(sim, RideType.HarborBoatHire);
      wetLake(sim, STATION_X + 1, STATION_Y - 3, 8, 7, GROUND + 1, GROUND);
      buildCircuit(sim, id, [['harborDock', normal]], {
        x: STATION_X,
        y: STATION_Y,
        z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
        dir: 0,
      });
      connectStation(sim, id);
      waitForTest(sim, id);
      sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
      sim.step();
      queueGuests(sim, id, 10);
      return { sim, id };
    };

    const a = makeSim();
    const b = makeSim();
    run(a.sim, 360);
    run(b.sim, 360);
    expect(hashWorld(a.sim.world)).toBe(hashWorld(b.sim.world));

    // Verify vehicle stepping itself draws ZERO from world.rng while multiple boats roam the lake.
    const tracks = (a.sim.world.vehicleTracks ??= new VehicleTrackRegistry());
    syncVehicleTracks(a.sim.world, tracks);
    const rngBefore = Array.from(a.sim.world.rng.state);
    for (let i = 0; i < 300; i++) stepVehicles(a.sim.world, tracks);
    expect(Array.from(a.sim.world.rng.state)).toEqual(rngBefore);

    // Mid-lake save/reload produces bit-identical hashWorld after continuing.
    const reloaded = new Simulation(deserialize(serialize(b.sim.world)));
    run(b.sim, 240);
    run(reloaded, 240);
    expect(hashWorld(reloaded.world)).toBe(hashWorld(b.sim.world));
  });

  it('rescues legacy dock-only saves with a mid-water boat back to the dock cleanly', () => {
    const sim = flatOwnedSim(88);
    const id = createCoaster(sim, RideType.HarborBoatHire);
    wetLake(sim, STATION_X + 1, STATION_Y - 2, 6, 5, GROUND + 1, GROUND);
    buildCircuit(sim, id, [['harborDock', normal]], {
      x: STATION_X,
      y: STATION_Y,
      z: (GROUND + 1) * TRACK_STEPS_PER_LEVEL,
      dir: 0,
    });
    connectStation(sim, id);
    waitForTest(sim, id);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    queueGuests(sim, id, 2);
    run(sim, 160);

    // Synthesize legacy v55 mid-water state: zero carMotion2..5/spin while boat sits out on lake.
    const cols = sim.world.vehicles.cols;
    expect(sim.world.vehicles.count).toBeGreaterThanOrEqual(1);
    cols.state[0] = VehicleState.Running;
    cols.x[0] = (STATION_X + 4) * TILE_UNITS + 128;
    cols.y[0] = (STATION_Y + 1) * TILE_UNITS + 128;
    cols.z[0] = (GROUND + 1) * Z_STEP;
    cols.carMotion2[0] = 0;
    cols.carMotion3[0] = 0;
    cols.carMotion4[0] = 0;
    cols.carMotion5[0] = 0;
    cols.spin[0] = 0;
    cols.spinRate[0] = 0;

    const reloaded = new Simulation(deserialize(serialize(sim.world)));
    run(reloaded, 1200);
    expect(reloaded.world.rides.cols.guestsServed[reloaded.world.rides.idToSlot[id]]).toBe(2);
    expect(reloaded.world.rides.cols.state[reloaded.world.rides.idToSlot[id]]).toBe(RideState.Open);
  });

  it('generates opaque buoy-lined water channel guideway sprites for all Harbor Boat Hire pieces', () => {
    const style = DISTRICT_STYLES.find((s) => s.style === 'harbor-boat-hire');
    expect(style).toBeDefined();
    const ids = (style!.pieces ?? []).map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        PieceId.harborDock,
        PieceId.Flat,
        PieceId.SmallLeft,
        PieceId.SmallRight,
      ]),
    );
    for (const name of ['harborDock', 'flat', 'smallLeft', 'smallRight'] as const) {
      const piece = pieceByName(name)!;
      const mesh = style!.track(piece);
      expect(mesh.length, name).toBeGreaterThan(60);
      const sprite = renderWorldMesh(mesh);
      let opaque = 0;
      for (let i = 0; i < sprite.pixels.length; i++) if (sprite.pixels[i] !== TRANSPARENT) opaque++;
      expect(opaque, name).toBeGreaterThan(100);
    }
  });

  it('auto-snaps dock/channel height to water surface and enforces clear dry-land guardrails and open refusals', () => {
    const sim = flatOwnedSim(99);
    const id = createCoaster(sim, RideType.HarborBoatHire);
    // Lake at x=21..25, y=18..22 with water surface at GROUND+2 over seabed GROUND.
    wetLake(sim, STATION_X + 1, STATION_Y - 2, 5, 5, GROUND + 2, GROUND);
    const { map } = sim.world;
    const buildable = new Uint8Array(map.width * map.height).fill(1);

    // 1. Water height snapping: over water snaps to waterLevel (not seabed); shore adjacent to lake snaps too.
    expect(hireWaterSnapLevel(map, STATION_X + 2, STATION_Y, 0)).toBe(GROUND + 2);
    expect(hireWaterSnapLevel(map, STATION_X, STATION_Y, 0)).toBe(GROUND + 2);
    expect(hireWaterSnapLevel(map, STATION_X, STATION_Y, 2)).toBe(GROUND + 2);
    // Far dry grass falls back to ground height.
    expect(hireWaterSnapLevel(map, 5, 5, 0)).toBe(GROUND);

    // 2. Preview & command guardrails: dock on dry grass or facing away from lake is refused with DockNeedsWater.
    const dock = pieceByName('harborDock')!;
    const flat = pieceByName('flat')!;
    expect(
      previewStatus(
        map,
        buildable,
        dock,
        { x: 5, y: 5, dir: 0 },
        1_000_000,
        GROUND,
        [],
        RideType.HarborBoatHire,
      ),
    ).toBe(TrackResult.DockNeedsWater);
    expect(
      previewStatus(
        map,
        buildable,
        dock,
        { x: STATION_X, y: STATION_Y, dir: 2 },
        1_000_000,
        GROUND + 2,
        [],
        RideType.HarborBoatHire,
      ),
    ).toBe(TrackResult.DockNeedsWater);
    expect(
      previewStatus(
        map,
        buildable,
        dock,
        { x: STATION_X, y: STATION_Y, dir: 0 },
        1_000_000,
        GROUND + 2,
        [],
        RideType.HarborBoatHire,
      ),
    ).toBe(TrackResult.Ok);
    expect(
      previewStatus(
        map,
        buildable,
        flat,
        { x: 5, y: 5, dir: 0 },
        1_000_000,
        GROUND,
        [],
        RideType.HarborBoatHire,
      ),
    ).toBe(TrackResult.NeedsWater);
    expect(feedbackMessage(FeedbackDomain.Track, TrackResult.DockNeedsWater).text).toMatch(
      /water edge facing open water/i,
    );
    expect(feedbackMessage(FeedbackDomain.Track, TrackResult.NeedsWater).text).toMatch(
      /placed on water/i,
    );

    // 3. Valid shore dock placement succeeds; draining water later yields clear DockNeedsWater open/test refusal.
    buildCircuit(sim, id, [['harborDock', normal]], {
      x: STATION_X,
      y: STATION_Y,
      z: (GROUND + 2) * TRACK_STEPS_PER_LEVEL,
      dir: 0,
    });
    expect(sim.world.track.lastResult).toBe(TrackResult.Ok);
    connectStation(sim, id);
    sim.enqueue({
      type: 'setWater',
      x: STATION_X + 1,
      y: STATION_Y - 2,
      width: 5,
      height: 5,
      level: 0,
    });
    sim.step();

    sim.enqueue({ type: 'setRideStatus', status: 'test', rideId: id });
    sim.step();
    expect(sim.world.feedback.code).toBe(RideResult.DockNeedsWater);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId: id });
    sim.step();
    expect(sim.world.feedback.code).toBe(RideResult.DockNeedsWater);
    expect(feedbackMessage(FeedbackDomain.Ride, RideResult.DockNeedsWater).text).toMatch(
      /open water/i,
    );
  });

  it('works end-to-end on a real player-dug lake (sloped banks + water 1 level below dry land)', () => {
    const sim = flatOwnedSim(123);
    const { world } = sim;
    const { map } = world;
    map.fillFlat(4);
    world.economy.cash = 5_000_000;
    world.research.unlocked.add(RideType.HarborBoatHire);
    world.research.unlocked.add(RideType.Twist);

    // Dig a real basin using applyLand twice (ground=4 -> bed=2 with 2 rings of sloped banks).
    for (let pass = 0; pass < 2; pass++) {
      const plan = applyLand(world, {
        action: LandAction.Lower,
        x: 20,
        y: 18,
        width: 7,
        height: 7,
      });
      expect(plan.result).toBe(LandResult.Ok);
    }
    // Fill water to level 3 (1 level below the surrounding dry park at level 4!).
    expect(setWaterLevel(map, 19, 17, 9, 9, 3)).toBe(true);

    // Confirm real sloped lake geometry: center bed=2 with water=3, inner wet sloped bank=2..3,
    // outer dry sloped bank=3..4, surrounding flat dry ground=4.
    const lakeTile = map.index(22, 21);
    expect(map.heights[lakeTile]).toBe(2);
    expect(map.waterLevel[lakeTile]).toBe(3);
    expect(map.surface[lakeTile]).toBe(Surface.Water);
    const drySlopedBank = map.index(18, 21);
    expect(map.heights[drySlopedBank]).toBe(3);
    expect(map.slope[drySlopedBank]).not.toBe(0);
    expect(map.waterLevel[drySlopedBank]).toBe(0);

    // 1. Creating Harbor Boat Hire directly on the lake succeeds; non-water flat ride still fails.
    expect(validateRidePlacement(world, RideType.HarborBoatHire, 22, 21, 0)).toBe(RideResult.Ok);
    expect(validateRidePlacement(world, RideType.Twist, 22, 21, 0)).toBe(RideResult.Underwater);

    // 2. Smart snap & auto-facing work both on dry shoreline (water 1 level below bank) and on water.
    expect(hireWaterSnapLevel(map, 18, 21, 2)).toBe(4);
    expect(hireDockAutoDir(map, 18, 21, 2)).toBe(0); // auto-turns from dry -x toward open lake +x!
    expect(hireWaterSnapLevel(map, 19, 21, 2)).toBe(3);
    expect(hireDockAutoDir(map, 19, 21, 2)).toBe(0); // wet bank auto-turns away from shore into lake!

    // 3. Create Harbor Boat Hire directly on the lake tile!
    sim.enqueue({ type: 'createRide', rideType: RideType.HarborBoatHire, x: 20, y: 18, dir: 0 });
    sim.step();
    expect(world.feedback.code).toBe(RideResult.Ok);
    const rideId = world.rides.slotToId[world.rides.count - 1]!;

    // 4. Place dock on the lake corner (20, 18) with preferred dir 3 (facing wet bank -> still valid)
    //    or on (19, 21) with preferred dir 2 (dry) auto-turning to +x (0).
    const dockX = 20;
    const dockY = 18;
    const dockDir = 0; // faces +x across open lake (21..26, 18..24)
    const dockLevel = hireWaterSnapLevel(map, dockX, dockY, dockDir);
    expect(dockLevel).toBe(3);
    buildCircuit(sim, rideId, [['harborDock', normal]], {
      x: dockX,
      y: dockY,
      z: dockLevel * TRACK_STEPS_PER_LEVEL,
      dir: dockDir,
    });
    expect(world.track.lastResult).toBe(TrackResult.Ok);
    expect(circuitStatus(world, rideId)).toMatchObject({ closed: false, complete: true });

    // 5. Place Entrance on adjacent WET sloped north bank (20, 17) AND Exit on adjacent WET sloped west bank (19, 18)!
    //    Entrance doorway faces -y (north) up the dry sloped bank (20, 16) to flat park ground (20, 15).
    //    Exit doorway faces -x (west) up the dry sloped bank (18, 18) to flat park ground (17, 18).
    const entX = 20;
    const entY = 17;
    const extX = 19;
    const extY = 18;
    expect(map.surface[map.index(entX, entY)]).toBe(Surface.Water);
    expect(map.surface[map.index(extX, extY)]).toBe(Surface.Water);

    sim.enqueue({ type: 'placeRideEntrance', rideId, x: entX, y: entY });
    sim.step();
    expect(world.feedback.code).toBe(RideResult.Ok);

    sim.enqueue({ type: 'placeRideExit', rideId, x: extX, y: extY });
    sim.step();
    expect(world.feedback.code).toBe(RideResult.Ok);

    // Entrance & Exit sit at pier level 3 (water surface), NOT sunk at lakebed height 2!
    const entPath = map.pathElement(map.index(entX, entY), -1);
    const extPath = map.pathElement(map.index(extX, extY), -1);
    expect(entPath).toBeGreaterThanOrEqual(0);
    expect(extPath).toBeGreaterThanOrEqual(0);
    expect(map.elBase[entPath]).toBe(3);
    expect(map.elBase[extPath]).toBe(3);
    expect(overlappingRideNames(world)).toEqual([]);

    // Renderer hut helper puts both huts at pier level 3 (not seabed 2) and faces them away from the dock!
    const mapData = extractMapData(map);
    const entHut = rideHutPlacement(
      mapData,
      RideType.HarborBoatHire,
      dockX,
      dockY,
      0,
      entX,
      entY,
      'entrance',
    );
    const extHut = rideHutPlacement(
      mapData,
      RideType.HarborBoatHire,
      dockX,
      dockY,
      0,
      extX,
      extY,
      'exit',
    );
    expect(entHut.level).toBe(3);
    expect(extHut.level).toBe(3);
    expect(entHut.facing).toBe(3); // -y, away from dock at (20, 18)
    expect(extHut.facing).toBe(2); // -x, away from dock at (20, 18)

    // 6. Connect queue up the dry sloped bank (20, 16) onto flat park ground (20, 15) and exit footpath
    //    up the dry sloped bank (18, 18) -> (17, 18), joined by a main park path!
    sim.enqueue({
      type: 'placePathRun',
      placements: [
        { x: 17, y: 18 },
        { x: 17, y: 17 },
        { x: 17, y: 16 },
        { x: 17, y: 15 },
        { x: 18, y: 15 },
        { x: 19, y: 15 },
        { x: 20, y: 15 },
      ],
    });
    sim.enqueue({ type: 'placePath', x: 18, y: 18 }); // ramp from pier exit (z=3) up to main path (z=4)
    sim.enqueue({
      type: 'placePathRun',
      placements: [
        { x: 20, y: 16, queue: true }, // ramp queue from pier entrance (z=3) up to main path (z=4)
      ],
    });
    sim.step();

    const slot = world.rides.idToSlot[rideId]!;
    expect(world.rides.cols.queueConnected[slot]).toBe(1);

    // Also verify pier entrance/exit tiles are excluded from navigable lake so boats never clip huts.
    const nav = getHireLakeNav(world, rideId);
    expect(nav).not.toBeNull();
    expect(Array.from(nav!.lakeTiles)).not.toContain(map.index(entX, entY));
    expect(Array.from(nav!.lakeTiles)).not.toContain(map.index(extX, extY));

    // 7. Test -> Open -> real guests walk from main path onto the pier, board boats, roam lake, and return!
    waitForTest(sim, rideId);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId });
    sim.step();
    expect(world.rides.cols.state[slot]).toBe(RideState.Open);

    // Spawn 6 real walking guests right on the main path (20, 15) at ground level 4.
    const g = world.guests.cols;
    for (let i = 0; i < 6; i++) {
      expect(spawnGuest(world)).toBe(true);
      const gs = world.guests.count - 1;
      g.x[gs] = 20 * TILE_UNITS + 128;
      g.y[gs] = 15 * TILE_UNITS + 128;
      g.z[gs] = map.heightAt(g.x[gs], g.y[gs]);
      g.state[gs] = GuestState.Wandering;
      g.cash[gs] = 10_000;
    }

    let sawBoatRoaming = false;
    let sawGuestOnPier = false;
    for (let t = 0; t < 4500; t++) {
      sim.step();
      for (let gs = 0; gs < world.guests.count; gs++) {
        const gx = g.x[gs] >> 8;
        const gy = g.y[gs] >> 8;
        if ((gx === entX && gy === entY) || (gx === extX && gy === extY)) {
          sawGuestOnPier = true;
          expect(g.z[gs]).toBe(3 * Z_STEP); // standing ON the pier, never sunk at lakebed!
        }
      }
      for (let s = 0; s < world.vehicles.count; s++) {
        if (world.vehicles.cols.rideId[s] !== rideId) continue;
        if (hireBoatFreeRoamPhase(world.vehicles.cols, s) === HireBoatPhase.Roaming) {
          sawBoatRoaming = true;
          const bx = world.vehicles.cols.x[s] >> 8;
          const by = world.vehicles.cols.y[s] >> 8;
          expect(bx === entX && by === entY).toBe(false);
          expect(bx === extX && by === extY).toBe(false);
        }
      }
      if (world.rides.cols.guestsServed[slot] >= 2 && sawBoatRoaming && sawGuestOnPier) break;
    }

    expect(sawGuestOnPier).toBe(true);
    expect(sawBoatRoaming).toBe(true);
    expect(world.rides.cols.guestsServed[slot]).toBeGreaterThanOrEqual(2);
  });

  it('works end-to-end on a 1-deep lake filled with raiseWater and dry sloped bank boarding', () => {
    const sim = flatOwnedSim(124);
    const { world } = sim;
    const { map } = world;
    map.fillFlat(4);
    world.economy.cash = 5_000_000;
    world.research.unlocked.add(RideType.HarborBoatHire);

    // Lower a 5x5 basin by 1 level and fill with the real Water tool command (`raiseWater`).
    const plan = applyLand(world, {
      action: LandAction.Lower,
      x: 20,
      y: 19,
      width: 5,
      height: 5,
    });
    expect(plan.result).toBe(LandResult.Ok);
    sim.enqueue({ type: 'raiseWater', x: 22, y: 21, width: 1, height: 1 });
    sim.step();

    // Lake surface is level 4 across center (heights=3) and sloped wet banks (heights=3, slope!=0).
    expect(map.waterLevel[map.index(22, 21)]).toBe(4);
    expect(map.surface[map.index(19, 21)]).toBe(Surface.Water);
    expect(map.slope[map.index(19, 21)]).not.toBe(0);

    // Create Harbor Boat Hire directly on the lake center tile (21, 21) and place dock on the edge (19, 21).
    sim.enqueue({ type: 'createRide', rideType: RideType.HarborBoatHire, x: 21, y: 21, dir: 0 });
    sim.step();
    expect(world.feedback.code).toBe(RideResult.Ok);
    const rideId = world.rides.slotToId[world.rides.count - 1]!;

    const dir = hireDockAutoDir(map, 19, 21, 2); // preferred -x faces dry land -> auto-turns into lake +x (0)
    const level = hireWaterSnapLevel(map, 19, 21, dir);
    expect(dir).toBe(0);
    expect(level).toBe(4);
    buildCircuit(sim, rideId, [['harborDock', normal]], {
      x: 19,
      y: 21,
      z: level * TRACK_STEPS_PER_LEVEL,
      dir,
    });
    expect(world.track.lastResult).toBe(TrackResult.Ok);

    // Place Entrance on flat dry ground (18, 21) behind the dock AND Exit on wet sloped bank (19, 22).
    sim.enqueue({ type: 'placeRideEntrance', rideId, x: 18, y: 21 });
    sim.enqueue({ type: 'placeRideExit', rideId, x: 19, y: 22 });
    sim.enqueue({
      type: 'placePathRun',
      placements: [
        { x: 17, y: 21 },
        { x: 17, y: 22 },
        { x: 18, y: 22 },
      ],
    });
    sim.step();

    const slot = world.rides.idToSlot[rideId]!;
    expect(world.rides.cols.entrancePlaced[slot]).toBe(1);
    expect(world.rides.cols.exitPlaced[slot]).toBe(1);
    expect(world.rides.cols.queueConnected[slot]).toBe(1);
    expect(map.elBase[map.pathElement(map.index(19, 22), -1)]).toBe(4);

    waitForTest(sim, rideId);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId });
    sim.step();
    expect(world.rides.cols.state[slot]).toBe(RideState.Open);
  });
});
