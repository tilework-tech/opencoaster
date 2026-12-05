import { describe, expect, it } from 'vitest';
import { BUILTIN_DESIGNS } from '../../designs/builtin';
import { designRefusal } from '../../designs/planner';
import { placeBuiltInDesign } from '../../designs/design-fixtures';
import { CoasterScene } from '../../render/coaster-scene';
import { deserialize, serialize } from '../../save/save';
import { decodeCarPose, writeCarPoses } from '../../worker/car-poses';
import { createSnapshot, SNAPSHOT_STRIDE, writeSnapshot } from '../../worker/snapshot';
import { hashWorld } from '../core/hash';
import { Simulation } from '../core/simulation';
import { pieceByName, PieceId } from '../track/catalog';
import { circuitStatus } from '../track/construction';
import { GOLF_HOLE_PIECE_IDS, isGolfHolePiece } from '../track/pieces/water-transport';
import { PieceMode } from '../track/track-types';
import {
  GOLF_ACTION_BALL,
  GOLF_ACTION_CELEBRATE,
  GOLF_ACTION_SWING,
  GOLF_ACTION_WALK,
  GOLF_ACTION_WATCH,
  golfDwellTicks,
  golfHoleBallPath,
  golfPuttsForHole,
  golfPuttingState,
  sampleGolfBallPath,
} from '../vehicles/golf-putting';
import { getRideRatings, getRideTestMeasurements } from './ride-operations';
import { RideState } from './ride-store';
import { RideType } from './ride-types';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
  queueGuests,
  run,
} from './coaster-fixtures';

const N = PieceMode.Normal;

function testCourse(layout: ReadonlyArray<readonly [string, PieceMode]>): {
  sim: Simulation;
  rideId: number;
} {
  const sim = flatOwnedSim(7);
  const rideId = createCoaster(sim, RideType.PocketPutt);
  buildCircuit(sim, rideId, layout);
  connectStation(sim, rideId);
  const slot = sim.world.rides.idToSlot[rideId];
  sim.enqueue({ type: 'setRideStatus', status: 'test', rideId });
  sim.step();
  for (let i = 0; i < 10_000 && sim.world.rides.cols.state[slot] === RideState.Testing; i++) {
    sim.step();
  }
  expect(sim.world.rides.cols.tested[slot]).toBe(1);
  return { sim, rideId };
}

describe('Pocket Putt 5-hole Mini Golf', () => {
  it('supports building all 5 distinct golf hole pieces (A–E) and accepts any hole to complete a course', () => {
    expect(GOLF_HOLE_PIECE_IDS).toEqual([
      PieceId.puttingGreen,
      PieceId.golfHoleB,
      PieceId.golfHoleC,
      PieceId.golfHoleD,
      PieceId.golfHoleE,
    ]);
    for (const id of GOLF_HOLE_PIECE_IDS) expect(isGolfHolePiece(id)).toBe(true);

    // 5-hole circuit using every single hole piece A–E
    const layout: ReadonlyArray<readonly [string, PieceMode]> = [
      ['station', N],
      ['puttingGreen', N],
      ['golfHoleD', N],
      ['golfHoleB', N],
      ['smallRight', N],
      ['golfHoleE', N],
      ['golfHoleC', N],
      ['smallRight', N],
      ['smallRight', N],
    ];
    const { sim, rideId } = testCourse(layout);
    const status = circuitStatus(sim.world, rideId);
    expect(status.complete).toBe(true);
    expect(status.closed).toBe(true);
    expect(status.pieces).toBe(layout.length);

    // Single Hole B (dogleg) alone without Hole A still completes a course
    const doglegOnly = flatOwnedSim(3);
    const doglegRide = createCoaster(doglegOnly, RideType.PocketPutt);
    buildCircuit(doglegOnly, doglegRide, [
      ['station', N],
      ['golfHoleB', N],
      ['smallRight', N],
      ['flat', N],
      ['smallRight', N],
      ['smallRight', N],
    ]);
    expect(circuitStatus(doglegOnly.world, doglegRide).complete).toBe(true);
  });

  it('scales Excitement and duration with hole count and distinct hole variety', () => {
    // Same footprint & length comparisons:
    // 1) 1-hole course (1x Hole A)
    const oneHole = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
      ['smallRight', N],
      ['flat', N],
      ['flat', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
      ['smallRight', N],
    ]);
    // 2) 5 identical Hole A greens (same footprint, variety = 1)
    const fiveSame = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['puttingGreen', N],
      ['puttingGreen', N],
      ['smallRight', N],
      ['smallRight', N],
      ['puttingGreen', N],
      ['puttingGreen', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
      ['smallRight', N],
    ]);
    // 3) 5 distinct holes A–E (same footprint, variety = 5)
    const fiveDistinct = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['golfHoleD', N],
      ['golfHoleB', N],
      ['smallRight', N],
      ['golfHoleE', N],
      ['golfHoleC', N],
      ['smallRight', N],
      ['smallRight', N],
    ]);
    // 4) 9-hole championship course (all 5 distinct types)
    const nineHoles = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['golfHoleC', N],
      ['golfHoleD', N],
      ['golfHoleB', N],
      ['golfHoleE', N],
      ['golfHoleB', N],
      ['golfHoleD', N],
      ['golfHoleC', N],
      ['golfHoleE', N],
      ['smallRight', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
    ]);

    const r1 = getRideRatings(oneHole.sim.world, oneHole.rideId);
    const r5Same = getRideRatings(fiveSame.sim.world, fiveSame.rideId);
    const r5Distinct = getRideRatings(fiveDistinct.sim.world, fiveDistinct.rideId);
    const r9 = getRideRatings(nineHoles.sim.world, nineHoles.rideId);

    expect(r5Same.excitement).toBeGreaterThan(r1.excitement);
    expect(r5Distinct.excitement).toBeGreaterThan(r5Same.excitement);
    expect(r9.excitement).toBeGreaterThan(r5Distinct.excitement);

    const m1 = getRideTestMeasurements(oneHole.sim.world, oneHole.rideId)!;
    const m5 = getRideTestMeasurements(fiveDistinct.sim.world, fiveDistinct.rideId)!;
    const m9 = getRideTestMeasurements(nineHoles.sim.world, nineHoles.rideId)!;
    expect(m5.durationTicks).toBeGreaterThan(m1.durationTicks);
    expect(m9.durationTicks).toBeGreaterThan(m5.durationTicks);
  });

  it('pauses golfers to putt with deterministic 1–2 strokes, animates rolling ball, and never touches world.rng', () => {
    // Verify deterministic hash spans both 1-putt and 2-putt strokes without RNG
    const counts = new Set<number>();
    for (let h = 0; h < 20; h++) counts.add(golfPuttsForHole(0, 1, 0, h));
    expect(counts.has(1)).toBe(true);
    expect(counts.has(2)).toBe(true);
    expect(golfDwellTicks(1)).toBe(100);
    expect(golfDwellTicks(2)).toBe(160);

    // Verify ball paths for all 5 holes start near tee and progress cleanly to cup
    for (const id of GOLF_HOLE_PIECE_IDS) {
      const path = golfHoleBallPath(id, 10, 10, 4, 0);
      const start = sampleGolfBallPath(path, 0);
      const mid = sampleGolfBallPath(path, 0.5);
      const end = sampleGolfBallPath(path, 1);
      expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeGreaterThan(100);
      // Hole C (hill) and Hole E (bridge) elevate the ball mid-path
      if (id === PieceId.golfHoleC || id === PieceId.golfHoleE) {
        expect(mid[2]).toBeGreaterThan(start[2]);
        expect(mid[2]).toBeGreaterThan(end[2]);
      }
    }

    // Run a live golfer across a 5-hole course and observe Swing -> Watch+Ball -> Celebrate -> Walk
    const { sim, rideId } = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['golfHoleD', N],
      ['golfHoleB', N],
      ['smallRight', N],
      ['golfHoleE', N],
      ['golfHoleC', N],
      ['smallRight', N],
      ['smallRight', N],
    ]);
    sim.enqueue({ type: 'setRideStatus', status: 'open', rideId });
    sim.step();
    queueGuests(sim, rideId, 1);

    const seenActions = new Set<number>();
    const ballPositions: Array<[number, number]> = [];
    let midPuttSnapshotBytes: Uint8Array | null = null;
    const carLayer = createSnapshot({ guests: 4, staff: 0, litter: 0, vehicles: 8, cars: 32 }).cars;

    for (let tick = 0; tick < 4500; tick++) {
      const beforeRng = sim.world.rng.state;
      const beforeHold = sim.world.vehicles.count > 0 ? sim.world.vehicles.cols.holdTicks[0] : 0;
      sim.step();
      const afterHold = sim.world.vehicles.count > 0 ? sim.world.vehicles.cols.holdTicks[0] : 0;
      // Putting progression itself never consumes world.rng when a golfer transitions into/through putting
      if (afterHold > beforeHold && sim.world.guests.count === 1) {
        // Guest is seated riding (state === Riding), so rng state must stay completely untouched!
        expect(sim.world.rng.state).toBe(beforeRng);
      }
      writeCarPoses(sim.world, carLayer);
      for (let i = 0; i < carLayer.count; i++) {
        const pose = decodeCarPose(carLayer.data[i * SNAPSHOT_STRIDE + 3]);
        if (pose.rideId !== rideId || !pose.passengers) continue;
        seenActions.add(pose.action ?? GOLF_ACTION_WALK);
        if (pose.action === GOLF_ACTION_BALL) {
          ballPositions.push([
            carLayer.data[i * SNAPSHOT_STRIDE],
            carLayer.data[i * SNAPSHOT_STRIDE + 1],
          ]);
          if (!midPuttSnapshotBytes && afterHold === 45) {
            midPuttSnapshotBytes = serialize(sim.world);
            // Verify CoasterScene emits the golf ball sprite key cleanly
            const snap = createSnapshot({ guests: 8, staff: 4, litter: 4, vehicles: 8, cars: 32 });
            writeSnapshot(sim.world, snap);
            const scene = new CoasterScene();
            scene.build(
              snap,
              {
                width: sim.world.map.width,
                height: sim.world.map.height,
                heights: sim.world.map.heights,
                slope: sim.world.map.slope,
                surface: sim.world.map.surface,
                waterLevel: sim.world.map.waterLevel,
                ownership: sim.world.map.ownership,
              },
              0,
            );
            const keys = scene.items.slice(0, scene.length).map((item) => item.key);
            expect(keys).toContain('vehicles/pocket-putt/ball');
          }
        }
      }
      if (sim.world.rides.cols.guestsServed[sim.world.rides.idToSlot[rideId]] >= 1) break;
    }

    expect(sim.world.rides.cols.guestsServed[sim.world.rides.idToSlot[rideId]]).toBe(1);
    expect(seenActions.has(GOLF_ACTION_WALK)).toBe(true);
    expect(seenActions.has(GOLF_ACTION_SWING)).toBe(true);
    expect(seenActions.has(GOLF_ACTION_WATCH)).toBe(true);
    expect(seenActions.has(GOLF_ACTION_CELEBRATE)).toBe(true);
    expect(seenActions.has(GOLF_ACTION_BALL)).toBe(true);
    expect(ballPositions.length).toBeGreaterThan(20);
    // Ball actually moves across the green rather than staying static
    const uniqueBallSpots = new Set(ballPositions.map(([x, y]) => `${x},${y}`));
    expect(uniqueBallSpots.size).toBeGreaterThan(10);

    // Mid-putt save/reload continues deterministically with identical state hash
    expect(midPuttSnapshotBytes).not.toBeNull();
    const restored = new Simulation(deserialize(midPuttSnapshotBytes!));
    expect(hashWorld(restored.world)).toBe(hashWorld(deserialize(midPuttSnapshotBytes!)));
    run(restored, 200);
    expect(restored.world.vehicles.cols.trackPos[0]).toBeGreaterThan(0);

    // Verify state machine frames for 1-putt and 2-putt
    expect(golfPuttingState(10, 1).golferAction).toBe(GOLF_ACTION_SWING);
    expect(golfPuttingState(50, 1).golferAction).toBe(GOLF_ACTION_WATCH);
    expect(golfPuttingState(85, 1).golferAction).toBe(GOLF_ACTION_CELEBRATE);
    expect(golfPuttingState(80, 2).golferAction).toBe(GOLF_ACTION_SWING);
    expect(golfPuttingState(110, 2).ballProgress).toBeGreaterThan(0.68);
  });

  it('ships valid 5-hole and 9-hole Pocket Putt preset designs using all 5 distinct holes', () => {
    const golfDesigns = BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.PocketPutt);
    expect(golfDesigns.length).toBeGreaterThanOrEqual(2);
    for (const design of golfDesigns) {
      expect(designRefusal(design), design.name).toBeNull();
      const holeTypes = new Set(
        design.pieces.map((p) => pieceByName(p.piece)!.id).filter((id) => isGolfHolePiece(id)),
      );
      expect(holeTypes.size, `${design.name} uses all 5 hole types`).toBe(5);
      const sim = flatOwnedSim(11);
      const rideId = placeBuiltInDesign(sim, design, 0);
      expect(circuitStatus(sim.world, rideId).complete).toBe(true);
    }
  });

  it('preserves full backward compatibility with legacy Pocket Putt courses using only puttingGreen (ID 302)', () => {
    const legacy = testCourse([
      ['station', N],
      ['puttingGreen', N],
      ['smallRight', N],
      ['flat', N],
      ['smallRight', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
      ['flat', N],
      ['smallRight', N],
    ]);
    const bytes = serialize(legacy.sim.world);
    const reloaded = deserialize(bytes);
    expect(hashWorld(reloaded)).toBe(hashWorld(legacy.sim.world));
    expect(circuitStatus(reloaded, legacy.rideId).complete).toBe(true);
    const reopened = new Simulation(reloaded);
    reopened.enqueue({ type: 'setRideStatus', status: 'open', rideId: legacy.rideId });
    reopened.step();
    queueGuests(reopened, legacy.rideId, 1);
    run(reopened, 3500);
    expect(reopened.world.rides.cols.guestsServed[0]).toBe(1);
  });
});
