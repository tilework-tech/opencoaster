import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { LedgerCategory } from '../economy/ledger';
import { OWNED } from '../map/tile-map';
import { createRide, isRideTested } from '../rides/ride-operations';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import { RideMode } from '../rides/ride-modes';
import { pieceByName } from '../track/catalog';
import { getConstructionCursor, placeTrack, circuitStatus } from '../track/construction';
import { getTrackPath } from '../track/track-path';
import { PieceMode } from '../track/track-types';
import { writeCarPoses, decodeCarPose } from '../../worker/car-poses';
import type { SnapshotLayer } from '../../worker/snapshot';

/** Values per car row in the car pose layer: x, y, z and the pose word. */
const CAR_ROW = 4;
import { TRACK_STEPS_PER_LEVEL, TRACK_Z_STEP } from '../core/constants';
import {
  connectStation,
  createCoaster,
  queueGuests,
  flatOwnedSim,
  run,
  GROUND,
  STATION_X,
  STATION_Y,
} from '../rides/coaster-fixtures';
import {
  createVehicleTrack,
  createVehicleTrackFromPath,
  HOLD_TICKS,
  stepVehicles,
  VehicleKind,
  VehicleSegmentFlag,
  VehicleState,
  VehicleTrackRegistry,
} from './vehicle-system';
import { getTrainState, spawnTrain } from './vehicle-store';

function world() {
  return new World({ seed: 41, width: 16, height: 16, maxGuests: 32 });
}

/** A straight polyline of `segments` segments of `length` along +x, rising `rise` per segment. */
function line(segments: number, length: number, rise = 0): number[] {
  const points: number[] = [];
  for (let i = 0; i <= segments; i++) points.push(i * length, 0, i * rise);
  return points;
}

function steps(w: World, tracks: VehicleTrackRegistry, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    stepVehicles(w, tracks);
    w.tick++;
  }
}

describe('W2 lifts and brakes', () => {
  it('pulls a train up a cable lift faster than up a chain lift', () => {
    const climb = (flag: number) => {
      const w = world();
      const tracks = new VehicleTrackRegistry([
        createVehicleTrack({
          rideId: 0,
          points: Int32Array.from(line(40, 64, 32)),
          segmentFlags: new Uint16Array(40).fill(flag),
          crashable: false,
        }),
      ]);
      const slot = spawnTrain(w, { rideId: 0, state: VehicleState.Testing });
      steps(w, tracks, 40);
      return getTrainState(w, slot).trackPos;
    };
    expect(climb(VehicleSegmentFlag.CableLift)).toBeGreaterThan(
      2 * climb(VehicleSegmentFlag.ChainLift),
    );
  });

  it('holds a train on a holding brake, then releases it', () => {
    const w = world();
    const flags = new Uint16Array(20);
    flags[5] = VehicleSegmentFlag.HoldingBrake;
    const tracks = new VehicleTrackRegistry([
      createVehicleTrack({
        rideId: 0,
        points: Int32Array.from(line(20, 64)),
        segmentFlags: flags,
        crashable: false,
      }),
    ]);
    const slot = spawnTrain(w, { rideId: 0, state: VehicleState.Running, speed: 3072 });
    for (let tick = 0; tick < 200 && getTrainState(w, slot).trackPos < 5 * 64 * 256; tick++)
      steps(w, tracks, 1);
    steps(w, tracks, 20);
    const held = getTrainState(w, slot);
    expect(held.speed).toBe(0);
    expect(held.trackPos >> 8).toBe(6 * 64);
    steps(w, tracks, HOLD_TICKS - 40);
    expect(getTrainState(w, slot).trackPos).toBe(held.trackPos);
    steps(w, tracks, 300);
    expect(getTrainState(w, slot).trackPos >> 8).toBeGreaterThan(7 * 64);
  });

  it('slows a fast train through a reverser', () => {
    const w = world();
    const flags = new Uint16Array(20);
    for (let i = 4; i < 10; i++) flags[i] = VehicleSegmentFlag.Reverser;
    const tracks = new VehicleTrackRegistry([
      createVehicleTrack({
        rideId: 0,
        points: Int32Array.from(line(20, 64)),
        segmentFlags: flags,
        crashable: false,
      }),
    ]);
    const slot = spawnTrain(w, { rideId: 0, state: VehicleState.Running, speed: 3072 });
    steps(w, tracks, 40);
    expect(getTrainState(w, slot).speed).toBeLessThan(1536);
  });
});

describe('W2 vehicle attachments', () => {
  /** Straight, then a long constant-radius turn, then straight again. */
  function turnTrack(vehicle: VehicleKind) {
    const segments = 120;
    const lateral = new Int16Array(segments);
    for (let i = 2; i < 20; i++) lateral[i] = 3;
    return createVehicleTrack({
      rideId: 0,
      points: Int32Array.from(line(segments, 32)),
      segmentFlags: new Uint16Array(segments),
      lateralCurvatureQ8: lateral,
      crashable: false,
      vehicle,
    });
  }

  function rideThrough(vehicle: VehicleKind, ticks: number) {
    const w = world();
    const tracks = new VehicleTrackRegistry([turnTrack(vehicle)]);
    const slot = spawnTrain(w, { rideId: 0, state: VehicleState.Testing, speed: 2048 });
    steps(w, tracks, ticks);
    return getTrainState(w, slot);
  }

  it('swings suspended cars out on a turn and lets them settle afterwards', () => {
    const inTurn = rideThrough(VehicleKind.Swinging, 20);
    expect(Math.abs(inTurn.swing)).toBeGreaterThan(0);
    const after = rideThrough(VehicleKind.Swinging, 200);
    expect(Math.abs(after.swing)).toBeLessThan(Math.abs(inTurn.swing));
  });

  it('spares swinging riders some of the lateral force', () => {
    expect(rideThrough(VehicleKind.Swinging, 200).maxLateralGQ8).toBeLessThan(
      rideThrough(VehicleKind.Standard, 200).maxLateralGQ8,
    );
  });

  it('spins a spinning car up on a turn and lets it slow on the straight', () => {
    const inTurn = rideThrough(VehicleKind.Spinning, 20);
    expect(Math.abs(inTurn.spinRate)).toBeGreaterThan(0);
    const after = rideThrough(VehicleKind.Spinning, 200);
    expect(Math.abs(after.spinRate)).toBeLessThan(Math.abs(inTurn.spinRate));
  });

  it('never swings or spins a standard car', () => {
    const state = rideThrough(VehicleKind.Standard, 40);
    expect([state.swing, state.spinRate]).toEqual([0, 0]);
  });
});

describe('free-moving coaster and water cars', () => {
  function runTurn(type: RideType, ticks: number, bankSinQ8 = 0, curvature = 3, speed = 2048) {
    const w = world();
    const numSegments = 50;
    const lateral = new Int16Array(numSegments);
    lateral.fill(curvature, 2, 8);
    const banks = new Int16Array(numSegments);
    banks.fill(bankSinQ8, 2, 8);
    const bankCosines = new Int16Array(numSegments).fill(256);
    if (bankSinQ8 !== 0) bankCosines.fill(200, 2, 8);
    const tracks = new VehicleTrackRegistry([
      createVehicleTrack({
        rideId: 0,
        points: Int32Array.from(line(numSegments, 16)),
        segmentFlags: new Uint16Array(numSegments),
        lateralCurvatureQ8: lateral,
        bankSinQ8: banks,
        bankCosQ8: bankCosines,
        vehicle: RIDE_CATALOG[type].trackRules?.vehicle,
      }),
    ]);
    w.vehicleTracks = tracks;
    const slot = spawnTrain(w, {
      rideId: 0,
      state: VehicleState.Testing,
      speed,
      mass: 3600,
      carCount: 2,
    });
    steps(w, tracks, ticks);
    const poses: SnapshotLayer = { data: new Int32Array(2 * CAR_ROW), count: 0 };
    writeCarPoses(w, poses);
    const headings = [decodeCarPose(poses.data[3]).heading, decodeCarPose(poses.data[7]).heading];
    return { train: getTrainState(w, slot), poses, headings };
  }

  it('slides a sled outwards and derails an overspeed sled on a flat turn before the banked one', () => {
    const modest = runTurn(RideType.AlpineSled, 14, 0, 1);
    expect(modest.poses.data[1]).toBeLessThan(0);
    expect(modest.poses.data[1]).toBeGreaterThanOrEqual(-28);
    const flat = runTurn(RideType.AlpineSled, 12, 0, 1, 3200);
    const banked = runTurn(RideType.AlpineSled, 12, 160, 1, 3200);
    expect(flat.train.state).toBe(VehicleState.Crashed);
    expect(banked.train.state).toBe(VehicleState.Testing);
  });

  it('gives two tubs separate headings and rates a spinning run higher than the same forces on rigid cars', () => {
    const tub = runTurn(RideType.WhirlpoolTubs, 18);
    expect(tub.headings[0]).not.toBe(tub.headings[1]);
    const spinning = runTurn(RideType.WhirlpoolTubs, 170).train;
    const rigid = runTurn(RideType.BoardwalkDipper, 170).train;
    expect(rigid.state).toBe(VehicleState.TestComplete);
    expect(spinning.state).toBe(VehicleState.TestComplete);
    expect(spinning.excitement).toBeGreaterThan(rigid.excitement);
    expect(spinning.intensity).toBeGreaterThan(rigid.intensity);
  });

  it('lets rafts keep rotating while dinghies straighten out after a turn', () => {
    const raft = runTurn(RideType.MeadowRafts, 42).train;
    const dinghy = runTurn(RideType.SpiralCreekDinghies, 42).train;
    expect(raft.spin).not.toBe(dinghy.spin);
    expect(Math.abs(raft.spinRate)).toBeGreaterThan(Math.abs(dinghy.spinRate));
  });
});

function ownedWorld(): World {
  const w = new World({ seed: 3, width: 48, height: 48 });
  w.map.heights.fill(2);
  w.map.ownership.fill(OWNED);
  return w;
}

function lay(w: World, rideId: number, names: readonly string[], z = 40): void {
  for (const name of names) {
    const cursor = getConstructionCursor(w, rideId);
    placeTrack(w, {
      rideId,
      pieceType: pieceByName(name)!.id,
      x: cursor.hasTrack ? cursor.x : 24,
      y: cursor.hasTrack ? cursor.y : 24,
      z: cursor.hasTrack ? cursor.z : z,
      dir: cursor.hasTrack ? cursor.dir : 0,
      mode: PieceMode.Normal,
    });
  }
}

describe('W2 track elements on the vehicle path', () => {
  it('counts an Immelmann as one inversion and hangs riders on the inverted run', () => {
    const w = ownedWorld();
    const ride = createRide(w, RideType.SteelLoopingCoaster, 2, 2);
    lay(
      w,
      ride,
      [
        'flat',
        'flat',
        'flatToUp25',
        'halfLoopUp',
        'invertedFlat',
        'invertedFlat',
        'twistLeftFromInverted',
        'flat',
      ],
      10,
    );
    const tracks = new VehicleTrackRegistry([
      createVehicleTrackFromPath(w, getTrackPath(w, ride)!),
    ]);
    const slot = spawnTrain(w, { rideId: ride, state: VehicleState.Testing, speed: 5000 });
    steps(w, tracks, 400);
    const state = getTrainState(w, slot);
    expect(state.state).toBe(VehicleState.TestComplete);
    expect(state.inversionCount).toBe(1);
    expect(state.minVerticalGQ8).toBeLessThan(0);
  });

  it('turns cars around after a reverser', () => {
    const w = ownedWorld();
    const ride = createRide(w, RideType.WoodenCoaster, 2, 2);
    lay(w, ride, ['flat', 'flat', 'reverser', 'flat', 'flat', 'flat']);
    const tracks = new VehicleTrackRegistry([
      createVehicleTrackFromPath(w, getTrackPath(w, ride)!),
    ]);
    w.vehicleTracks = tracks;
    const track = tracks.get(ride)!;
    const before = spawnTrain(w, { rideId: ride, state: VehicleState.Waiting, carCount: 1 });
    w.vehicles.cols.trackPos[before] = 256 * 256;
    const after = spawnTrain(w, { rideId: ride, state: VehicleState.Waiting, carCount: 1 });
    w.vehicles.cols.trackPos[after] = track.totalLengthQ8 - 64 * 256;
    const out: SnapshotLayer = { data: new Int32Array(64), count: 0 };
    writeCarPoses(w, out);
    const heading = (car: number) => decodeCarPose(out.data[car * CAR_ROW + 3]).heading;
    expect((heading(1) - heading(0) + 8) % 8).toBe(4);
  });
});

describe('shuttle mode', () => {
  /** A launched shuttle: drop from a rear spike into the station, launch, climb a front spike. */
  const SHUTTLE: ReadonlyArray<readonly [string, PieceMode]> = [
    ...Array.from({ length: 12 }, () => ['down60', PieceMode.Normal] as const),
    ['down60ToDown25', PieceMode.Normal],
    ['down25ToFlat', PieceMode.Normal],
    ['station', PieceMode.Normal],
    ['flat', PieceMode.Launch],
    ['flat', PieceMode.Launch],
    ['flatToUp25', PieceMode.Normal],
    ['up25ToUp60', PieceMode.Normal],
    ['up60ToUp90', PieceMode.Normal],
    ...Array.from({ length: 12 }, () => ['up90', PieceMode.Normal] as const),
  ];

  function shuttleSim(layout = SHUTTLE) {
    const sim = flatOwnedSim(5);
    const rideId = createCoaster(sim, RideType.SteelLoopingCoaster);
    sim.enqueue({ type: 'setRideMode', rideId, mode: RideMode.Shuttle });
    sim.step();
    const station = layout.findIndex(([name]) => name === 'station');
    const startX =
      STATION_X - layout.slice(0, station).reduce((x, [name]) => x + pieceByName(name)!.dx, 0);
    const startZ =
      GROUND * TRACK_STEPS_PER_LEVEL -
      layout.slice(0, station).reduce((z, [name]) => z + pieceByName(name)!.dz, 0);
    for (const [name, mode] of layout) {
      const cursor = getConstructionCursor(sim.world, rideId);
      sim.enqueue({
        type: 'placeTrack',
        rideId,
        pieceType: pieceByName(name)!.id,
        x: cursor.hasTrack ? cursor.x : startX,
        y: cursor.hasTrack ? cursor.y : STATION_Y,
        z: cursor.hasTrack ? cursor.z : startZ,
        dir: cursor.hasTrack ? cursor.dir : 0,
        mode,
      });
      sim.step();
    }
    return { sim, rideId };
  }

  it('treats an open track with a station as complete in shuttle mode', () => {
    const { sim, rideId } = shuttleSim();
    expect(circuitStatus(sim.world, rideId).pieces).toBe(SHUTTLE.length);
    expect(circuitStatus(sim.world, rideId).complete).toBe(true);
  });

  it('does not sell an exit photo when the shuttle turns back before reaching the camera', () => {
    const layout = [
      ...SHUTTLE,
      ...Array.from({ length: 13 }, () => ['up90', PieceMode.Normal] as const),
      ['up90ToUp60', PieceMode.Normal],
      ['up60ToUp25', PieceMode.Normal],
      ['up25ToFlat', PieceMode.Normal],
      ['onRidePhoto', PieceMode.Normal],
    ] as const;
    const { sim, rideId } = shuttleSim(layout);
    connectStation(sim, rideId);
    expect(circuitStatus(sim.world, rideId).pieces).toBe(layout.length);
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 6000);
    expect(isRideTested(sim.world, rideId)).toBe(true);
    queueGuests(sim, rideId, 16);
    sim.world.guests.cols.cash.fill(1000);
    sim.world.guests.cols.happiness.fill(200);
    sim.world.guests.cols.happinessTarget.fill(200);
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    const { rides, vehicles, economy } = sim.world;
    const slot = rides.idToSlot[rideId];
    let highest = 0;
    for (let tick = 0; tick < 6000 && rides.cols.cyclesCompleted[slot] === 0; tick++) {
      sim.step();
      if (vehicles.cols.passengers[0] > 0) highest = Math.max(highest, vehicles.cols.z[0]);
    }
    expect(highest).toBeGreaterThan(GROUND * TRACK_STEPS_PER_LEVEL * TRACK_Z_STEP);
    expect(highest).toBeLessThan(getConstructionCursor(sim.world, rideId).z * TRACK_Z_STEP);
    expect(rides.cols.guestsServed[slot]).toBeGreaterThan(0);
    expect(economy.monthlyTotals[LedgerCategory.ShopSales]).toBe(0);
  });

  it('runs a test that launches out, rolls back through the station and returns', () => {
    const { sim, rideId } = shuttleSim();
    sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
    run(sim, 6000);
    expect(isRideTested(sim.world, rideId)).toBe(true);
    const slot = sim.world.rides.idToSlot[rideId];
    expect(sim.world.rides.cols.excitement[slot]).toBeGreaterThan(0);
  });
});
