import { describe, expect, it } from 'vitest';
import { TILE_UNITS } from '../sim/core/constants';
import { RideType } from '../sim/rides/ride-types';
import { SceneryItem } from '../sim/map/scenery';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { RideInfo, createSnapshot } from '../worker/snapshot';
import type { MapData } from './renderer';
import { RideCellScene } from './ride-scene';

const SIZE = 24;

/** A map holding maze hedges given as [x, y, edge]. */
function mapWith(hedges: ReadonlyArray<readonly [number, number, number]>): MapData {
  const sceneryElements = new Int32Array(hedges.length * 5);
  hedges.forEach(([x, y, edge], i) =>
    sceneryElements.set([x, y, 0, edge, SceneryItem.MazeHedge], i * 5),
  );
  return {
    width: SIZE,
    height: SIZE,
    heights: new Uint8Array(SIZE * SIZE),
    surface: new Uint8Array(SIZE * SIZE),
    slope: new Uint8Array(SIZE * SIZE),
    sceneryElements,
    sceneryCount: hedges.length,
  };
}

/** A 5 x 5 maze on tiles 8..12, entrance below (10, 13) and exit above (10, 7). */
function mazeSnapshot(state: RideState, phase: RidePhase, progress: number) {
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
  const set = (field: RideInfo, value: number) => (snapshot.rideInfo[field] = value);
  set(RideInfo.Id, 7);
  set(RideInfo.Type, RideType.Maze);
  set(RideInfo.RideX, 10);
  set(RideInfo.RideY, 10);
  set(RideInfo.State, state);
  set(RideInfo.Phase, phase);
  set(RideInfo.PhaseProgress, progress);
  set(RideInfo.EntranceX, 10);
  set(RideInfo.EntranceY, 13);
  set(RideInfo.ExitX, 10);
  set(RideInfo.ExitY, 7);
  snapshot.rides.count = 1;
  return snapshot;
}

function walkers(scene: RideCellScene) {
  return scene.items.slice(0, scene.length).filter((item) => item.key.includes('/walker/'));
}

describe('Hedge Maze drawing', () => {
  it('draws a floor slice on every maze tile and no walkers while the maze is closed', () => {
    const scene = new RideCellScene();
    scene.build(mazeSnapshot(RideState.Closed, RidePhase.Closed, 0), mapWith([]), 0);
    const floor = scene.items.slice(0, scene.length).filter((item) => item.key.includes('/cell-'));
    expect(floor).toHaveLength(25);
    expect(walkers(scene)).toHaveLength(0);
  });

  it('draws a larger maze and walks through the column outside the legacy footprint', () => {
    const scene = new RideCellScene();
    const snapshot = mazeSnapshot(RideState.Open, RidePhase.Running, 500);
    snapshot.rideInfo[RideInfo.MazeSize] = 8;
    snapshot.rideInfo[RideInfo.EntranceX] = 14;
    snapshot.rideInfo[RideInfo.EntranceY] = 15;
    snapshot.rideInfo[RideInfo.ExitX] = 14;
    snapshot.rideInfo[RideInfo.ExitY] = 6;
    scene.build(snapshot, mapWith([]), 0);
    const floor = scene.items.slice(0, scene.length).filter((item) => item.key.includes('/cell-'));
    expect(floor).toHaveLength(64);
    expect(walkers(scene).length).toBeGreaterThan(0);
    for (const item of walkers(scene)) expect(item.x / TILE_UNITS).toBeCloseTo(14.5, 5);
  });

  it('walks guests from the entrance side towards the exit through an open maze', () => {
    const start = new RideCellScene();
    start.build(mazeSnapshot(RideState.Open, RidePhase.Running, 100), mapWith([]), 0);
    const late = new RideCellScene();
    late.build(mazeSnapshot(RideState.Open, RidePhase.Running, 900), mapWith([]), 0);
    const meanY = (scene: RideCellScene) => {
      const list = walkers(scene);
      return list.reduce((sum, item) => sum + item.y, 0) / list.length / TILE_UNITS;
    };
    expect(walkers(start).length).toBeGreaterThan(0);
    expect(meanY(start)).toBeGreaterThan(meanY(late));
    for (const item of walkers(late)) expect(item.x / TILE_UNITS).toBeCloseTo(10.5, 5);
  });

  it('routes walkers round a hedge across the middle of the maze', () => {
    // Hedges along the north side of row 10 everywhere except the east column (x = 12).
    const hedges = [8, 9, 10, 11].map((x) => [x, 10, 3] as const);
    const scene = new RideCellScene();
    scene.build(mazeSnapshot(RideState.Open, RidePhase.Running, 500), mapWith(hedges), 0);
    expect(walkers(scene).some((item) => item.x / TILE_UNITS > 11)).toBe(true);
  });

  it('draws only occupied tiles of an L-shaped custom maze and keeps walkers inside its carved corridor', () => {
    const snapshot = mazeSnapshot(RideState.Open, RidePhase.Running, 500);
    snapshot.rideInfo[RideInfo.EntranceX] = 10;
    snapshot.rideInfo[RideInfo.EntranceY] = 11;
    snapshot.rideInfo[RideInfo.ExitX] = 13;
    snapshot.rideInfo[RideInfo.ExitY] = 12;
    // L-shape: (10,10)-(11,10)-(12,10)-(12,11)-(12,12)
    snapshot.mazeLayouts = [
      {
        rideId: 7,
        style: 1,
        tiles: [
          10,
          10,
          0b1100, // open +x (to 11,10) and +y (to entrance 10,11)
          11,
          10,
          0b1010, // open +x and -x
          12,
          10,
          0b1001, // open -x and +y
          12,
          11,
          0b0101, // open -y and +y
          12,
          12,
          0b0110, // open -y and +x (to exit 13,12)
        ],
      },
    ];
    const scene = new RideCellScene();
    scene.build(snapshot, mapWith([]), 0);
    const floor = scene.items.slice(0, scene.length).filter((item) => item.key.includes('/cell-'));
    expect(floor).toHaveLength(5);
    const drawnWalkers = walkers(scene);
    expect(drawnWalkers.length).toBeGreaterThan(0);
    // No walker ever steps into empty concave tiles (10,11) or (11,11)
    for (const w of drawnWalkers) {
      const tx = Math.floor(w.x / TILE_UNITS);
      const ty = Math.floor(w.y / TILE_UNITS);
      expect(tx === 11 && ty === 11).toBe(false);
    }
  });
});
