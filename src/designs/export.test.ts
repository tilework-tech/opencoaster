import { describe, expect, it } from 'vitest';
import { createCoaster, flatOwnedSim, GROUND } from '../sim/rides/coaster-fixtures';
import { RideType } from '../sim/rides/ride-types';
import { PieceMode } from '../sim/track/track-types';
import { pieceByName } from '../sim/track/catalog';
import { pieceExit } from '../sim/track/construction';
import { TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import type { Simulation } from '../sim/core/simulation';
import { BUILTIN_DESIGNS } from './builtin';
import { exportDesign } from './export';
import { planDesign } from './planner';

function snapshotOf(sim: Simulation) {
  const snapshot = createSnapshot({ guests: 16, staff: 0, vehicles: 0, litter: 0 });
  writeSnapshot(sim.world, snapshot);
  return snapshot;
}

describe('saving a built coaster as a design', () => {
  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    'captures %s piece for piece, modes included, starting at its station',
    (_name, design) => {
      const sim = flatOwnedSim();
      const rideId = createCoaster(sim, design.rideType, 24, 24);
      const anchor = { x: 24, y: 24, level: GROUND, dir: 3 };
      for (const command of planDesign(design, rideId, anchor).commands) {
        sim.enqueue(command);
        sim.step();
      }
      expect(exportDesign(snapshotOf(sim), rideId, 'My Copy')).toEqual({
        ...design,
        name: 'My Copy',
      });
    },
  );

  it('keeps a completed test run’s ratings with the exported route', () => {
    const design = BUILTIN_DESIGNS[0]!;
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, design.rideType, 24, 24);
    const anchor = { x: 24, y: 24, level: GROUND, dir: 0 };
    for (const command of planDesign(design, rideId, anchor).commands) {
      sim.enqueue(command);
      sim.step();
    }
    const ride = sim.world.rides.cols;
    for (let tick = 0; tick < 2_500 && !ride.tested[rideId]; tick++) sim.step();
    expect(ride.tested[rideId]).toBe(1);
    expect(exportDesign(snapshotOf(sim), rideId, 'Tested copy')).toMatchObject({
      ratings: {
        excitement: ride.excitement[rideId],
        intensity: ride.intensity[rideId],
        nausea: ride.nausea[rideId],
      },
    });
  });

  it('starts the saved circuit at the station even when building began elsewhere', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, RideType.WoodenCoaster, 24, 24);
    const layout: [string, PieceMode][] = [
      ['flat', PieceMode.Normal],
      ['smallRight', PieceMode.Normal],
      ['smallRight', PieceMode.Normal],
      ['station', PieceMode.Normal],
      ['smallRight', PieceMode.Normal],
      ['smallRight', PieceMode.Normal],
    ];
    let at: { x: number; y: number; z: number; dir: number } = {
      x: 24,
      y: 24,
      z: GROUND * TRACK_STEPS_PER_LEVEL,
      dir: 0,
    };
    for (const [name, mode] of layout) {
      const piece = pieceByName(name)!;
      sim.enqueue({ type: 'placeTrack', rideId, pieceType: piece.id, ...at, mode });
      sim.step();
      at = pieceExit(piece.id, at.x, at.y, at.z, at.dir);
    }
    expect(sim.world.track.closed[rideId]).toBe(1);
    const saved = exportDesign(snapshotOf(sim), rideId, 'Oval');
    expect(saved.pieces.map((p) => p.piece)).toEqual([
      'station',
      'smallRight',
      'smallRight',
      'flat',
      'smallRight',
      'smallRight',
    ]);
  });

  it('refuses a ride whose track is not a finished circuit', () => {
    const sim = flatOwnedSim();
    const rideId = createCoaster(sim, RideType.WoodenCoaster, 24, 24);
    sim.enqueue({
      type: 'placeTrack',
      rideId,
      pieceType: pieceByName('station')!.id,
      x: 24,
      y: 24,
      z: GROUND * TRACK_STEPS_PER_LEVEL,
      dir: 0,
      mode: PieceMode.Normal,
    });
    sim.step();
    expect(() => exportDesign(snapshotOf(sim), rideId, 'Stub')).toThrow(/complete circuit/i);
  });
});
