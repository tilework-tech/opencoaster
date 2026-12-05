import { describe, expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RideInfo, RIDE_INFO_STRIDE, createSnapshot } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { project } from './projection';
import type { Rotation } from './projection';
import { isSlicedRide, RideCellScene } from './ride-scene';
import { rideCellSpriteKey } from './world-art';
import {
  isModularTowerRide,
  observationTowerParts,
  towerParts,
} from '../sim/rides/observation-tower';
import type { MapData } from './renderer';

const SIZE = 30;

function map(): MapData {
  return {
    width: SIZE,
    height: SIZE,
    heights: new Uint8Array(SIZE * SIZE),
    surface: new Uint8Array(SIZE * SIZE),
    slope: new Uint8Array(SIZE * SIZE),
    waterLevel: new Uint8Array(SIZE * SIZE),
  };
}

function snapshotWith(
  rides: Array<{
    type: RideType;
    x: number;
    y: number;
    dir: number;
    base: number;
    towerHeight?: number;
    phase?: number;
    phaseProgress?: number;
    towerCabinMilli?: number;
  }>,
): Snapshot {
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
  rides.forEach((ride, index) => {
    const o = index * RIDE_INFO_STRIDE;
    snapshot.rideInfo[o + RideInfo.Id] = 100 + index;
    snapshot.rideInfo[o + RideInfo.Type] = ride.type;
    snapshot.rideInfo[o + RideInfo.RideX] = ride.x;
    snapshot.rideInfo[o + RideInfo.RideY] = ride.y;
    snapshot.rideInfo[o + RideInfo.Dir] = ride.dir;
    snapshot.rideInfo[o + RideInfo.BaseLevel] = ride.base;
    if (ride.towerHeight !== undefined)
      snapshot.rideInfo[o + RideInfo.TowerHeight] = ride.towerHeight;
    if (ride.towerCabinMilli !== undefined)
      snapshot.rideInfo[o + RideInfo.TowerCabinLevel] = ride.towerCabinMilli;
    if (ride.phase !== undefined) snapshot.rideInfo[o + RideInfo.Phase] = ride.phase;
    if (ride.phaseProgress !== undefined)
      snapshot.rideInfo[o + RideInfo.PhaseProgress] = ride.phaseProgress;
  });
  snapshot.rides.count = rides.length;
  return snapshot;
}

describe('RideCellScene', () => {
  it('retains ride identity and a unique slice for every tile of every flat ride', () => {
    const scene = new RideCellScene();
    const m = map();
    const flatRides = Object.values(RIDE_CATALOG).filter(
      (definition) => isSlicedRide(definition.id) && !isModularTowerRide(definition.id),
    );

    expect(flatRides.length).toBeGreaterThan(0);
    for (const definition of flatRides) {
      const rideId = 100;
      scene.build(snapshotWith([{ type: definition.id, x: 12, y: 14, dir: 0, base: 3 }]), m, 0);

      expect(scene.length, definition.name).toBe(definition.footprint.length);
      const activeItems = scene.items.slice(0, scene.length);
      expect(
        activeItems.map((item) => item.rideId),
        definition.name,
      ).toEqual(Array.from({ length: definition.footprint.length }, () => rideId));
      expect(new Set(activeItems.map((item) => item.key)).size, definition.name).toBe(
        definition.footprint.length,
      );
      scene.reset();
    }
  });

  it('draws one slice per footprint tile at the centre of the tile it covers', () => {
    const scene = new RideCellScene();
    const m = map();
    for (let dir = 0; dir < 4; dir++)
      for (let rotation = 0 as Rotation; rotation < 4; rotation = (rotation + 1) as Rotation) {
        scene.build(
          snapshotWith([{ type: RideType.SwingingShip, x: 12, y: 14, dir, base: 3 }]),
          m,
          rotation,
        );
        const def = RIDE_CATALOG[RideType.SwingingShip];
        const tiles = rideFootprintTiles(def, 12, 14, dir);
        expect(scene.length).toBe(def.footprint.length);
        for (let i = 0; i < scene.length; i++) {
          const item = scene.items[i];
          const index = def.footprint.findIndex(
            (_, cell) => item.key === rideCellSpriteKey(def.id, cell, dir, rotation),
          );
          expect(index).toBeGreaterThanOrEqual(0);
          expect(item.x).toBe(tiles[index][0] * TILE_UNITS + TILE_UNITS / 2);
          expect(item.y).toBe(tiles[index][1] * TILE_UNITS + TILE_UNITS / 2);
          expect(item.z).toBe(3 * Z_STEP);
        }
      }
  });

  it('sorts slices by tile depth so tiles nearer the camera draw later, in every rotation', () => {
    const scene = new RideCellScene();
    const m = map();
    for (let rotation = 0 as Rotation; rotation < 4; rotation = (rotation + 1) as Rotation) {
      scene.build(
        snapshotWith([{ type: RideType.MerryGoRound, x: 10, y: 10, dir: 1, base: 0 }]),
        m,
        rotation,
      );
      const out = new Float64Array(2);
      for (let a = 0; a < scene.length; a++)
        for (let b = 0; b < scene.length; b++) {
          const first = scene.items[a];
          const second = scene.items[b];
          project(first.x, first.y, 0, SIZE, SIZE, rotation, out);
          const sumA = out[1];
          project(second.x, second.y, 0, SIZE, SIZE, rotation, out);
          if (sumA < out[1]) expect(first.depth).toBeLessThan(second.depth);
        }
    }
  });

  it('ignores stalls, track rides and rides placed off the map', () => {
    const scene = new RideCellScene();
    scene.build(
      snapshotWith([
        { type: RideType.FoodStall, x: 5, y: 5, dir: 0, base: 0 },
        { type: RideType.SteelLoopingCoaster, x: 8, y: 8, dir: 0, base: 0 },
        { type: RideType.MerryGoRound, x: -3, y: 4, dir: 0, base: 0 },
      ]),
      map(),
      0,
    );
    expect(scene.length).toBe(0);
  });

  it('stacks one base, a shaft per level, a top and the cabin at the height the ride reports', () => {
    const scene = new RideCellScene();
    const m = map();
    for (let rotation = 0 as Rotation; rotation < 4; rotation = (rotation + 1) as Rotation) {
      for (const towerHeight of [8, 16, 40]) {
        scene.build(
          snapshotWith([
            {
              type: RideType.ObservationTower,
              x: 12,
              y: 14,
              dir: 0,
              base: 3,
              towerHeight,
              phase: 2,
              towerCabinMilli: 7_250,
            },
          ]),
          m,
          rotation,
        );
        const items = scene.items.slice(0, scene.length);
        expect(items).toHaveLength(observationTowerParts(towerHeight).length + 1);
        expect(items.filter(({ key }) => key.includes('/shaft/'))).toHaveLength(towerHeight - 4);
        expect(new Set(items.map(({ key }) => key)).size).toBe(4);
        expect(items.every((item) => item.x === 12 * TILE_UNITS + TILE_UNITS / 2)).toBe(true);
        expect(items.every((item) => item.y === 14 * TILE_UNITS + TILE_UNITS / 2)).toBe(true);
        expect(items.every((item) => item.depth === items[0].depth)).toBe(true);
        for (const [index, { level }] of observationTowerParts(towerHeight).entries())
          expect(items[index].z).toBe((3 + level) * Z_STEP);
        const cabin = items.at(-1)!;
        expect(cabin.key).toContain('/cabin/');
        expect(cabin.z).toBeCloseTo((3 + 7.25) * Z_STEP);
        scene.reset();
      }
    }
  });

  it.each([RideType.LaunchedFreefall, RideType.RotoDrop])(
    'renders modular 3x3 base cells, repeatable shafts, crown top, and animated cabin for %i',
    (type) => {
      const scene = new RideCellScene();
      const m = map();
      for (const towerHeight of [8, 14, 28]) {
        scene.build(
          snapshotWith([
            {
              type,
              x: 12,
              y: 14,
              dir: 1,
              base: 3,
              towerHeight,
              phase: 2,
              towerCabinMilli: 6_500,
            },
          ]),
          m,
          2,
        );
        const items = scene.items.slice(0, scene.length);
        const baseCells = items.filter(({ key }) => key.includes('/parts/base/'));
        const shafts = items.filter(({ key }) => key.includes('/parts/shaft/'));
        const tops = items.filter(({ key }) => key.includes('/parts/top/'));
        const cabins = items.filter(({ key }) => key.includes('/parts/cabin/'));
        expect(baseCells).toHaveLength(9);
        expect(shafts).toHaveLength(
          towerParts(type, towerHeight).filter((p) => p.part === 'shaft').length,
        );
        expect(tops).toHaveLength(1);
        expect(tops[0]!.z).toBe((3 + towerHeight - 2) * Z_STEP);
        expect(cabins).toHaveLength(1);
        expect(cabins[0]!.z).toBeCloseTo((3 + 6.5) * Z_STEP);
        scene.reset();
      }
    },
  );
});
