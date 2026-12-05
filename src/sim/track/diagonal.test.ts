import { describe, expect, it } from 'vitest';
import { PIECES_BY_ID, PieceId } from './catalog';
import { samplePoint } from './clearance';
import { BUILTIN_DESIGNS } from '../../designs/builtin';
import { flatLargeDesignPark, placeBuiltInDesign } from '../../designs/design-fixtures';
import { planDesign } from '../../designs/planner';
import { decodeCarPose, writeCarPoses } from '../../worker/car-poses';
import { createCoaster, flatOwnedSim } from '../rides/coaster-fixtures';
import { RideType } from '../rides/ride-types';
import { CAR_LENGTH_Q8 } from '../vehicles/vehicle-system';
import { previewCircuit } from './track-commands';
import { getTrackPath } from './track-path';
import { PieceMode, TrackResult } from './track-types';
import { pieceExit, placeTrack } from './construction';
import { trackPointHeading } from './track-headings';

describe('diagonal track connectors', () => {
  it.each([0, 1, 2, 3])('joins positions and headings in rotation %i', (dir) => {
    let point = { x: 20, y: 20, z: 8, dir };
    const pieces = [
      PieceId.Flat,
      PieceId.EighthRight,
      PieceId.DiagonalFlatToDown25,
      PieceId.DiagonalDown25,
      PieceId.DiagonalDown25ToFlat,
      PieceId.DiagonalEighthRight,
      PieceId.Flat,
    ];
    for (let i = 0; i < pieces.length - 1; i++) {
      const current = PIECES_BY_ID[pieces[i]];
      const following = PIECES_BY_ID[pieces[i + 1]];
      const end = samplePoint(
        current.sampleStart + current.sampleCount - 1,
        point.x,
        point.y,
        point.z,
        point.dir,
      );
      point = pieceExit(current.id, point.x, point.y, point.z, point.dir);
      expect(samplePoint(following.sampleStart, point.x, point.y, point.z, point.dir)).toEqual(end);
      expect(Boolean(point.dir & 4)).toBe(following.diagonalEntry);
    }
    expect(trackPointHeading(point.dir)).toBe(((dir + 1) & 3) * 2);
  });
});

describe('diagonal construction', () => {
  const request = { x: 20, y: 20, z: 8, dir: 4, mode: PieceMode.Normal } as const;

  it('rejects a cardinal piece on a diagonal connector and checks crossing clearance', () => {
    const sim = flatOwnedSim();
    const first = createCoaster(sim, RideType.SteelLoopingCoaster);
    expect(placeTrack(sim.world, { ...request, rideId: first, pieceType: PieceId.Flat })).toBe(
      TrackResult.NotConnected,
    );
    expect(
      placeTrack(sim.world, { ...request, rideId: first, pieceType: PieceId.DiagonalFlat }),
    ).toBe(TrackResult.Ok);
    const second = createCoaster(sim, RideType.SteelLoopingCoaster);
    const cross = { ...request, rideId: second, pieceType: PieceId.DiagonalFlat, dir: 5 } as const;
    expect(placeTrack(sim.world, cross)).toBe(TrackResult.Blocked);
    expect(placeTrack(sim.world, { ...cross, z: 16 })).toBe(TrackResult.Ok);
  });

  it('blocks diagonal tracks that cross at a shared map vertex', () => {
    const sim = flatOwnedSim();
    const first = createCoaster(sim, RideType.SteelLoopingCoaster);
    const second = createCoaster(sim, RideType.SteelLoopingCoaster);
    const pieceType = PieceId.DiagonalFlat;
    expect(placeTrack(sim.world, { ...request, rideId: first, pieceType })).toBe(TrackResult.Ok);
    expect(placeTrack(sim.world, { ...request, x: 19, rideId: second, pieceType, dir: 7 })).toBe(
      TrackResult.Blocked,
    );
  });

  it('rejects diagonal geometry on rides with a cardinal track vocabulary', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, RideType.JuniorRollerCoaster);
    sim.enqueue({ ...request, type: 'placeTrack', rideId, pieceType: PieceId.DiagonalFlat });
    sim.step();
    expect(sim.world.feedback.code).toBe(TrackResult.PieceNotAllowed);
  });

  it('finds a diagonal-to-cardinal connector to finish the circuit', () => {
    const sim = flatLargeDesignPark();
    const design = BUILTIN_DESIGNS.find((d) => d.name === 'Cobalt Twin-Loop')!;
    const rideId = createCoaster(sim, design.rideType);
    const commands = planDesign(design, rideId, { x: 20, y: 20, level: 2, dir: 0 }).commands;
    const track = commands.filter((command) => command.type === 'placeTrack');
    for (const command of track.slice(0, -1)) {
      sim.enqueue(command);
      sim.step();
      expect(sim.world.feedback.code).toBe(TrackResult.Ok);
    }
    const last = track.at(-1)!;
    const plan = previewCircuit(sim.world, rideId);
    expect(plan?.pieces).toEqual([
      { x: last.x, y: last.y, z: last.z, dir: last.dir, pieceType: last.pieceType },
    ]);
  });

  it('publishes the live car facing along a diagonal drop with downhill pitch', () => {
    const sim = flatLargeDesignPark();
    const design = BUILTIN_DESIGNS.find((d) => d.name === 'Cobalt Twin-Loop')!;
    const rideId = placeBuiltInDesign(sim, design);
    const path = getTrackPath(sim.world, rideId)!;
    const world = sim.world;
    const cars = { count: 0, data: new Int32Array(64) };
    const dropStart = path.x.findIndex((_, i) => {
      const slot = world.track.pieces.idToSlot[path.piece[i]];
      return world.track.pieces.cols.pieceType[slot] === PieceId.DiagonalDown25;
    });

    const track = world.vehicleTracks!.get(rideId)!;
    const from = track.cumulativeLengthsQ8[dropStart];
    const to = track.cumulativeLengthsQ8[dropStart + 8];
    let ticks = 0;
    while (world.vehicles.cols.trackPos[0] < from + CAR_LENGTH_Q8 && ticks++ < 5000) sim.step();
    expect(world.vehicles.cols.trackPos[0]).toBeLessThan(to);
    expect(world.vehicles.cols.speed[0]).toBeGreaterThan(0);
    writeCarPoses(world, cars);
    expect(cars.count).toBeGreaterThan(0);
    expect(decodeCarPose(cars.data[3])).toMatchObject({ rideId, heading: 1, pitch: -1 });
  });
});
