import { describe, expect, it } from 'vitest';
import { RIDE_CATALOG, RideType } from '../../../../src/sim/rides/ride-types';
import { placeOnFootprint, rideCellMesh } from '../../ride-cells';
import { bumperCarPositions } from './bumper-cars';
import { model as cinema3d } from './cinema-3d';
import { model as circus } from './circus';
import { model as crookedHouse } from './crooked-house';
import { model as dodgems } from './dodgems';
import { model as flyingSaucers } from './flying-saucers';
import { hedgeMazeWalkerSprites, model as hedgeMaze } from './hedge-maze';
import { model as launchedFreefall } from './launched-freefall';
import { model as magicCarpet } from './magic-carpet';
import { model as motionSimulator } from './motion-simulator';
import { model as rotoDrop } from './roto-drop';
import { model as spaceRings } from './space-rings';
import { model as swingingInverterShip } from './swinging-inverter-ship';

const MODULAR_RIDES = [
  { type: RideType.Circus, model: circus, frames: 9, minTris: 400 },
  { type: RideType.CrookedHouse, model: crookedHouse, frames: 9, minTris: 400 },
  { type: RideType.Dodgems, model: dodgems, frames: 9, minTris: 400 },
  { type: RideType.Maze, model: hedgeMaze, frames: 1, minTris: 400 },
  { type: RideType.RotoDrop, model: rotoDrop, frames: 9, minTris: 400 },
  { type: RideType.LaunchedFreefall, model: launchedFreefall, frames: 9, minTris: 400 },
  { type: RideType.SpaceRings, model: spaceRings, frames: 9, minTris: 400 },
  { type: RideType.MotionSimulator, model: motionSimulator, frames: 9, minTris: 300 },
  { type: RideType.Cinema3D, model: cinema3d, frames: 9, minTris: 400 },
  { type: RideType.FlyingSaucers, model: flyingSaucers, frames: 9, minTris: 400 },
  { type: RideType.MagicCarpet, model: magicCarpet, frames: 9, minTris: 400 },
  { type: RideType.SwingingInverterShip, model: swingingInverterShip, frames: 9, minTris: 400 },
] as const;

describe('modular flat-ride models', () => {
  it('sculpts every modular flat ride with finite geometry and preserved frame counts', () => {
    for (const { model, frames, minTris } of MODULAR_RIDES) {
      expect(model.frames, model.key).toBe(frames);
      for (let f = 0; f < model.frames; f++) {
        const mesh = model.build(f);
        expect(mesh.length, `${model.key} frame ${f} triangle count`).toBeGreaterThanOrEqual(
          minTris,
        );
        for (const tri of mesh) {
          for (const [x, y, z] of tri.v) {
            expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          }
        }
      }
    }
  }, 15_000);

  it('keeps bumper-car arena trajectories inside the perimeter rails across all frames', () => {
    const half = 1.78;
    for (let frame = -1; frame < 8; frame++) {
      const positions = bumperCarPositions(frame, 12, half);
      expect(positions).toHaveLength(12);
      for (const { at, heading } of positions) {
        expect(Math.abs(at[0])).toBeLessThan(half);
        expect(Math.abs(at[1])).toBeLessThan(half);
        expect(Number.isFinite(heading)).toBe(true);
      }
    }
  }, 15_000);

  it('preserves Hedge Maze walker sprites across all four headings and views', () => {
    const walkers = hedgeMazeWalkerSprites();
    expect(walkers).toHaveLength(16);
    for (const sprite of walkers) expect(sprite.frames).toHaveLength(4);
  });

  it('clips every modular flat ride into non-empty footprint cells across all four views', () => {
    for (const { type, model } of MODULAR_RIDES) {
      const footprint = RIDE_CATALOG[type].footprint;
      const placed = placeOnFootprint(model.build(0), footprint);
      for (let view = 0; view < 4; view++) {
        let nonEmpty = 0;
        for (let cell = 0; cell < footprint.length; cell++) {
          if (rideCellMesh(placed, footprint, cell, view).length > 0) nonEmpty++;
        }
        expect(nonEmpty, `${model.key} view ${view}`).toBeGreaterThan(0);
      }
    }
  }, 15_000);
});
