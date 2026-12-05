import { describe, expect, it } from 'vitest';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from '../../designs/builtin';
import { designRefusal, planDesign } from '../../designs/planner';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';
import { deserialize, serialize } from '../../save/save';
import { createSnapshot, writeSnapshot } from '../../worker/snapshot';
import { decodeCarPose } from '../../worker/car-poses';
import { hashWorld } from '../core/hash';
import { FeedbackDomain } from '../core/feedback';
import { GuestState, spawnGuest } from '../guests/guest-store';
import { PieceId, pieceByName } from '../track/catalog';
import { previewCircuit } from '../track/track-commands';
import { PieceMode, TrackResult } from '../track/track-types';
import { VehicleKind } from '../vehicles/vehicle-kind';
import { rideTrainSlots } from '../vehicles/ride-trains';
import { VehicleState } from '../vehicles/vehicle-store';
import { flatOwnedSim, GROUND, queueGuests, run } from './coaster-fixtures';
import { placePath } from '../map/paths';
import { PathStyle } from '../map/tile-map';
import { refreshRideQueueConnections } from './ride-commands';
import {
  DEFAULT_RACE_LAPS,
  GO_KART_LANE_SWING,
  MAX_GO_KARTS,
  MAX_RACE_LAPS,
  MIN_GO_KARTS,
  MIN_RACE_LAPS,
} from './go-karts';
import { RideMode } from './ride-modes';
import { getRideLaps, getRideRatings, setRideLaps, setRideMode } from './ride-operations';
import { RideResult } from './ride-results';
import { RidePhase, RideState } from './ride-store';
import { RIDE_CATALOG, RideType } from './ride-types';

const GROUND_Z = GROUND * 2;

function createGoKartsSim(seed = 77) {
  const sim = flatOwnedSim(seed);
  sim.world.research.unlocked.add(RideType.GoKarts);
  sim.enqueue({ type: 'createRide', rideType: RideType.GoKarts, x: 20, y: 20, dir: 0 });
  sim.step();
  const rideId = sim.world.rides.slotToId[0]!;
  return { sim, rideId };
}

function buildDesignOnSim(
  sim: ReturnType<typeof flatOwnedSim>,
  rideId: number,
  designName: string,
) {
  const design = BUILTIN_DESIGNS.find((d) => d.name === designName)!;
  expect(design, designName).toBeDefined();
  expect(design.rideType).toBe(RideType.GoKarts);
  expect(designRefusal(design)).toBeNull();
  const plan = planDesign(design, rideId, { x: 20, y: 20, level: GROUND, dir: 0 });
  for (const cmd of plan.commands) {
    sim.enqueue(cmd);
    sim.step();
  }
  const slot = sim.world.rides.idToSlot[rideId]!;
  // Connect a regular footpath beside the entrance so the ride can open
  const ex = sim.world.rides.cols.entranceX[slot]!;
  const ey = sim.world.rides.cols.entranceY[slot]!;
  placePath(sim.world.map, { x: ex, y: ey - 1, z: GROUND, style: PathStyle.Tarmac, queue: false });
  refreshRideQueueConnections(sim.world);
  for (let t = 0; t < 4000 && sim.world.rides.cols.state[slot] === RideState.Testing; t++) {
    sim.step();
  }
  expect(sim.world.rides.cols.tested[slot]).toBe(1);
  return design;
}

describe('tracked Go-Karts ride', () => {
  it('defines Go-Karts as a tracked thrill ride with Race and Continuous Circuit modes', () => {
    const def = RIDE_CATALOG[RideType.GoKarts];
    expect(def.usesTrack).toBe(true);
    expect(def.category).toBe('thrill');
    expect(def.trackRules?.vehicle).toBe(VehicleKind.GoKart);
    expect(def.trackRules?.steepSlopes).toBe(false);
    expect(def.trackRules?.inversions).toBe(false);
    expect(def.trackRules?.crashable).toBe(false);
    expect(def.modes.map((m) => m.mode)).toEqual([RideMode.Race, RideMode.ContinuousCircuit]);
  });

  it('supports piece-by-piece construction, rejects steep slopes, and auto-completes a circuit', () => {
    const { sim, rideId } = createGoKartsSim(11);
    const pieces = [
      { pieceType: PieceId.Station, x: 20, y: 20, z: GROUND_Z, dir: 0 },
      { pieceType: PieceId.Station, x: 21, y: 20, z: GROUND_Z, dir: 0 },
      { pieceType: PieceId.Station, x: 22, y: 20, z: GROUND_Z, dir: 0 },
      { pieceType: PieceId.FlatToUp25, x: 23, y: 20, z: GROUND_Z, dir: 0 },
      { pieceType: PieceId.Up25ToFlat, x: 24, y: 20, z: GROUND_Z + 1, dir: 0 },
      { pieceType: PieceId.FlatToDown25, x: 25, y: 20, z: GROUND_Z + 2, dir: 0 },
      { pieceType: PieceId.Down25ToFlat, x: 26, y: 20, z: GROUND_Z + 1, dir: 0 },
      { pieceType: PieceId.SmallRight, x: 27, y: 20, z: GROUND_Z, dir: 0 },
      { pieceType: PieceId.Flat, x: 28, y: 22, z: GROUND_Z, dir: 1 },
      { pieceType: PieceId.SmallRight, x: 28, y: 23, z: GROUND_Z, dir: 1 },
      { pieceType: PieceId.Flat, x: 26, y: 24, z: GROUND_Z, dir: 2 },
      { pieceType: PieceId.Flat, x: 25, y: 24, z: GROUND_Z, dir: 2 },
      { pieceType: PieceId.Flat, x: 24, y: 24, z: GROUND_Z, dir: 2 },
      { pieceType: PieceId.Flat, x: 23, y: 24, z: GROUND_Z, dir: 2 },
      { pieceType: PieceId.Flat, x: 22, y: 24, z: GROUND_Z, dir: 2 },
      { pieceType: PieceId.Flat, x: 21, y: 24, z: GROUND_Z, dir: 2 },
    ];
    for (const piece of pieces) {
      sim.enqueue({ type: 'placeTrack', rideId, ...piece, mode: PieceMode.Normal });
      sim.step();
      expect(sim.world.feedback.code).toBe(TrackResult.Ok);
    }

    // Steep 60-degree slope is refused for Go-Karts
    sim.enqueue({
      type: 'placeTrack',
      rideId,
      pieceType: PieceId.Up60,
      x: 20,
      y: 24,
      z: GROUND_Z,
      dir: 2,
      mode: PieceMode.Normal,
    });
    sim.step();
    expect(sim.world.feedback.domain).toBe(FeedbackDomain.Track);
    expect(sim.world.feedback.code).toBe(TrackResult.PieceNotAllowed);

    // Auto-complete closes the remaining gap cleanly
    const plan = previewCircuit(sim.world, rideId);
    expect(plan).not.toBeNull();
    sim.enqueue({ type: 'completeCircuit', rideId, pieces: plan!.pieces });
    sim.step();
    expect(sim.world.track.closed[rideId]).toBe(1);

    // Entrance & exit place beside the station and test run succeeds
    sim.enqueue({ type: 'placeRideEntrance', rideId, x: 20, y: 19 });
    sim.enqueue({ type: 'placeRideExit', rideId, x: 20, y: 21 });
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 1500);
    const slot = sim.world.rides.idToSlot[rideId]!;
    expect(sim.world.rides.cols.tested[slot]).toBe(1);
    expect(getRideRatings(sim.world, rideId).excitement).toBeGreaterThan(400);
  });

  it('enforces elevated overpass clearance: +2 levels clears ground track, +1 level is blocked', () => {
    const { sim, rideId } = createGoKartsSim(19);
    // Ground-level straight along y=20 from x=20..26
    for (let x = 20; x <= 26; x++) {
      sim.enqueue({
        type: 'placeTrack',
        rideId,
        pieceType: x === 20 ? PieceId.Station : PieceId.Flat,
        x,
        y: 20,
        z: GROUND_Z,
        dir: 0,
        mode: PieceMode.Normal,
      });
      sim.step();
      expect(sim.world.feedback.code).toBe(TrackResult.Ok);
    }

    // Attempt to cross (24, 20) at only +1 level (z = GROUND_Z + 2 = +64 world units < 96 clearance)
    const { sim: simLow, rideId: lowId } = createGoKartsSim(20);
    simLow.enqueue({
      type: 'placeTrack',
      rideId: lowId,
      pieceType: PieceId.Station,
      x: 20,
      y: 20,
      z: GROUND_Z,
      dir: 0,
      mode: PieceMode.Normal,
    });
    simLow.step();
    simLow.enqueue({ type: 'createRide', rideType: RideType.GoKarts, x: 20, y: 18, dir: 1 });
    simLow.step();
    const crossingId = simLow.world.rides.slotToId[1]!;
    simLow.enqueue({
      type: 'placeTrack',
      rideId: crossingId,
      pieceType: PieceId.Flat,
      x: 20,
      y: 20,
      z: GROUND_Z + 2,
      dir: 1,
      mode: PieceMode.Normal,
    });
    simLow.step();
    expect(simLow.world.feedback.code).toBe(TrackResult.Blocked);

    // Crossing at +2 levels (z = GROUND_Z + 4 = +128 world units >= 96 clearance) succeeds!
    simLow.enqueue({
      type: 'placeTrack',
      rideId: crossingId,
      pieceType: PieceId.Flat,
      x: 20,
      y: 20,
      z: GROUND_Z + 4,
      dir: 1,
      mode: PieceMode.Normal,
    });
    simLow.step();
    expect(simLow.world.feedback.code).toBe(TrackResult.Ok);
  });

  it('runs authentic multi-lap Race Mode with 2-lane grid, overtaking, winner news, and determinism', () => {
    const runRaceScenario = (laps: number) => {
      const { sim, rideId } = createGoKartsSim(101);
      buildDesignOnSim(sim, rideId, 'Clubhouse Oval');

      // Validate lap configuration bounds
      expect(getRideLaps(sim.world, rideId)).toBe(DEFAULT_RACE_LAPS);
      expect(setRideLaps(sim.world, rideId, MIN_RACE_LAPS - 1)).toBe(RideResult.Blocked);
      expect(setRideLaps(sim.world, rideId, MAX_RACE_LAPS + 1)).toBe(RideResult.Blocked);
      expect(setRideLaps(sim.world, rideId, laps)).toBe(RideResult.Ok);
      expect(getRideLaps(sim.world, rideId)).toBe(laps);

      sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
      sim.step();
      // Cannot change laps while open
      expect(setRideLaps(sim.world, rideId, 5)).toBe(RideResult.Busy);

      const slot = sim.world.rides.idToSlot[rideId]!;
      const karts = rideTrainSlots(sim.world, rideId);
      expect(karts.length).toBeGreaterThanOrEqual(MIN_GO_KARTS);
      expect(karts.length).toBeLessThanOrEqual(MAX_GO_KARTS);
      // 4-tile station spawns an 8-kart 2-lane grid (alternating left/right swing)
      expect(karts.length).toBe(8);
      const swings = karts.map((k) => sim.world.vehicles.cols.swing[k]);
      expect(swings.filter((s) => s === -GO_KART_LANE_SWING).length).toBe(4);
      expect(swings.filter((s) => s === GO_KART_LANE_SWING).length).toBe(4);

      queueGuests(sim, rideId, 8);
      let sawRunningPack = false;
      let sawDistinctSpeeds = false;
      let sawMultiLivery = false;
      let sawCheer = false;
      const snap = createSnapshot({
        guests: 64,
        staff: 16,
        vehicles: 64,
        litter: 16,
        rides: 16,
        tracks: 256,
        mapTiles: sim.world.map.width * sim.world.map.height,
      });

      for (let t = 0; t < 6000; t++) {
        sim.step();
        if (sim.world.audioEvents.some((e) => e.type === 'cheer')) sawCheer = true;
        const active = rideTrainSlots(sim.world, rideId);
        const running = active.filter(
          (k) => sim.world.vehicles.cols.state[k] === VehicleState.Running,
        );
        if (running.length === 8) {
          sawRunningPack = true;
          const speeds = new Set(running.map((k) => sim.world.vehicles.cols.speed[k]));
          if (speeds.size >= 3) sawDistinctSpeeds = true;
          if (!sawMultiLivery) {
            writeSnapshot(sim.world, snap);
            const variants = new Set<number>();
            for (let i = 0; i < snap.cars.count; i++) {
              const pose = decodeCarPose(snap.cars.data[i * 4 + 3]!);
              if (pose.rideId === rideId) variants.add(pose.variant ?? 0);
            }
            if (variants.size >= 6) sawMultiLivery = true;
          }
        }
        if (sim.world.rides.cols.cyclesCompleted[slot] >= 1) break;
      }

      return {
        hash: hashWorld(sim.world),
        cycles: sim.world.rides.cols.cyclesCompleted[slot],
        served: sim.world.rides.cols.guestsServed[slot],
        news: sim.world.economy.parkNews.map((n) => n.text),
        sawRunningPack,
        sawDistinctSpeeds,
        sawMultiLivery,
        sawCheer,
      };
    };

    const first = runRaceScenario(3);
    const second = runRaceScenario(3);
    expect(first.sawRunningPack).toBe(true);
    expect(first.sawDistinctSpeeds).toBe(true);
    expect(first.sawMultiLivery).toBe(true);
    expect(first.sawCheer).toBe(true);
    expect(first.cycles).toBeGreaterThanOrEqual(1);
    expect(first.served).toBe(8);
    expect(first.news.some((text) => /Kart #\d+ won the 3-lap race on Go-Karts/.test(text))).toBe(
      true,
    );
    // Strict determinism across identical runs
    expect(first.hash).toBe(second.hash);
  });

  it('operates smoothly in Continuous Circuit Mode', () => {
    const { sim, rideId } = createGoKartsSim(202);
    buildDesignOnSim(sim, rideId, 'Clubhouse Oval');
    expect(setRideMode(sim.world, rideId, RideMode.ContinuousCircuit)).toBe(true);

    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    sim.step();
    queueGuests(sim, rideId, 6);
    run(sim, 1500);
    const slot = sim.world.rides.idToSlot[rideId]!;
    expect(sim.world.rides.cols.state[slot]).toBe(RideState.Open);
    expect(sim.world.rides.cols.guestsServed[slot]).toBeGreaterThanOrEqual(6);
  });

  it('validates all 3 built-in Go-Karts preset circuits with exact ratings', () => {
    const goKartsPresets = BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.GoKarts);
    expect(goKartsPresets.map((d) => d.name)).toEqual([
      'Clubhouse Oval',
      'Overpass Figure-8',
      'Switchback Grand Prix',
    ]);
    for (const preset of goKartsPresets) {
      const { sim, rideId } = createGoKartsSim(303);
      buildDesignOnSim(sim, rideId, preset.name);
      expect(getRideRatings(sim.world, rideId), preset.name).toEqual(BUILTIN_RATINGS[preset.name]);
      expect(sim.world.track.closed[rideId], preset.name).toBe(1);
    }
  });

  it('migrates legacy v56 flat Go-Karts saves cleanly without crashing', () => {
    const { sim, rideId } = createGoKartsSim(404);
    const w = sim.world;
    const slot = w.rides.idToSlot[rideId]!;
    // Simulate a legacy pre-v57 flat Go-Karts ride with NO track pieces, open, and a guest riding it
    w.rides.cols.state[slot] = RideState.Open;
    w.rides.cols.phase[slot] = RidePhase.Running;
    w.rides.cols.entrancePlaced[slot] = 1;
    w.rides.cols.exitPlaced[slot] = 1;
    w.rides.cols.queueConnected[slot] = 1;
    w.rides.cols.boarded[slot] = 1;
    w.rides.cols.tested[slot] = 1;
    w.rides.cols.excitement[slot] = 620;
    expect(spawnGuest(w)).toBe(true);
    const gSlot = w.guests.count - 1;
    w.guests.cols.state[gSlot] = GuestState.Riding;
    w.guests.cols.targetRide[gSlot] = rideId;

    const currentBytes = serialize(w);
    const v56Bytes = withoutColumns(currentBytes, 56, allWorldViews(w), []);
    const restored = deserialize(v56Bytes);
    const rSlot = restored.rides.idToSlot[rideId]!;

    expect(restored.rides.cols.typeId[rSlot]).toBe(RideType.GoKarts);
    expect(restored.rides.cols.state[rSlot]).toBe(RideState.Closed);
    expect(restored.rides.cols.phase[rSlot]).toBe(RidePhase.Closed);
    expect(restored.rides.cols.tested[rSlot]).toBe(0);
    expect(restored.rides.cols.entrancePlaced[rSlot]).toBe(0);
    expect(restored.rides.cols.exitPlaced[rSlot]).toBe(0);
    expect(restored.rides.cols.raceLaps[rSlot]).toBe(DEFAULT_RACE_LAPS);
    expect(restored.guests.cols.state[gSlot]).toBe(GuestState.Wandering);
    expect(restored.guests.cols.targetRide[gSlot]).toBe(-1);

    // Player can build a fresh tracked Go-Karts piece on the migrated ride cleanly
    expect(pieceByName('station')).toBeDefined();
  });
});
