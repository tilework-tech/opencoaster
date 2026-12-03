import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { DEFAULT_TOWER_HEIGHT, observationTowerParts } from '../../sim/rides/observation-tower';
import { RideInfo } from '../../worker/snapshot';
import { rotateFootprint } from '../projection';
import { observationTowerPartSpriteKey } from '../world-art';
import type { RideCellRenderer } from './types';

export const renderObservationTower: RideCellRenderer = (
  snapshot,
  offset,
  map,
  rotation,
  append,
) => {
  const info = snapshot.rideInfo;
  const rx = info[offset + RideInfo.RideX];
  const ry = info[offset + RideInfo.RideY];
  if (rx < 0 || ry < 0 || rx >= map.width || ry >= map.height) return;
  const x = rx * TILE_UNITS + TILE_UNITS / 2;
  const y = ry * TILE_UNITS + TILE_UNITS / 2;
  const base = info[offset + RideInfo.BaseLevel];
  const [rotatedX, rotatedY] = rotateFootprint(0, 0, [[rx, ry]], map.width, map.height, rotation)
    .cells[0];
  const depth = 2 * (rotatedX + rotatedY + 1) - base;
  const height = info[offset + RideInfo.TowerHeight] || DEFAULT_TOWER_HEIGHT;
  for (const { part, level } of observationTowerParts(height))
    append(observationTowerPartSpriteKey(part, rotation), x, y, (base + level) * Z_STEP, depth);
  const cabinLevel = info[offset + RideInfo.TowerCabinLevel]! / 1_000;
  append(
    observationTowerPartSpriteKey('cabin', rotation),
    x,
    y,
    (base + cabinLevel) * Z_STEP,
    depth,
  );
};
