import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { defaultRideHeight, towerParts, towerRestLevel } from '../../sim/rides/observation-tower';
import { rideFootprintTiles } from '../../sim/rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { RideInfo } from '../../worker/snapshot';
import { rotateFootprint } from '../projection';
import {
  observationTowerPartSpriteKey,
  towerBaseCellSpriteKey,
  towerPartSpriteKey,
} from '../world-art';
import type { RideCellRenderer } from './types';

export const renderObservationTower: RideCellRenderer = (
  snapshot,
  offset,
  map,
  rotation,
  append,
) => {
  const info = snapshot.rideInfo;
  const type = (info[offset + RideInfo.Type] as RideType) ?? RideType.ObservationTower;
  const rx = info[offset + RideInfo.RideX];
  const ry = info[offset + RideInfo.RideY];
  const dir = info[offset + RideInfo.Dir] ?? 0;
  if (rx < 0 || ry < 0 || rx >= map.width || ry >= map.height) return;
  const x = rx * TILE_UNITS + TILE_UNITS / 2;
  const y = ry * TILE_UNITS + TILE_UNITS / 2;
  const base = info[offset + RideInfo.BaseLevel];
  const [rotatedX, rotatedY] = rotateFootprint(0, 0, [[rx, ry]], map.width, map.height, rotation)
    .cells[0];
  const depth = 2 * (rotatedX + rotatedY + 1) - base;
  const height = info[offset + RideInfo.TowerHeight] || defaultRideHeight(type);
  const cabinMilli = info[offset + RideInfo.TowerCabinLevel];
  const cabinLevel = cabinMilli ? cabinMilli / 1_000 : towerRestLevel(type);

  if (type === RideType.ObservationTower) {
    for (const { part, level } of towerParts(type, height))
      append(observationTowerPartSpriteKey(part, rotation), x, y, (base + level) * Z_STEP, depth);
    append(
      observationTowerPartSpriteKey('cabin', rotation),
      x,
      y,
      (base + cabinLevel) * Z_STEP,
      depth,
    );
    return;
  }

  // Multi-tile (3x3) modular drop towers: per-tile base station slices + centered shaft, crown & carriage.
  const def = RIDE_CATALOG[type];
  const tiles = rideFootprintTiles(def, rx, ry, dir);
  const viewTiles = rotateFootprint(0, 0, tiles, map.width, map.height, rotation).cells;
  for (let cell = 0; cell < tiles.length; cell++) {
    const [tx, ty] = tiles[cell]!;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    const [vx, vy] = viewTiles[cell]!;
    append(
      towerBaseCellSpriteKey(type, cell, dir, rotation),
      tx * TILE_UNITS + TILE_UNITS / 2,
      ty * TILE_UNITS + TILE_UNITS / 2,
      base * Z_STEP,
      2 * (vx + vy + 1) - base,
    );
  }
  for (const { part, level } of towerParts(type, height)) {
    if (part === 'base') continue;
    append(towerPartSpriteKey(type, part, rotation, dir), x, y, (base + level) * Z_STEP, depth);
  }
  append(
    towerPartSpriteKey(type, 'cabin', rotation, dir),
    x,
    y,
    (base + cabinLevel) * Z_STEP,
    depth,
  );
};

export const renderModularTower = renderObservationTower;
