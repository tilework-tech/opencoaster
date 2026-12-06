import type { MapData } from '../../render/renderer';
import { SCENERY_BY_ID, sceneryFootprint, sceneryTileSupportLevel } from '../../sim/map/scenery';
import type { SceneryItem } from '../../sim/map/scenery';
import { MAX_ELEMENT_BASE } from '../../sim/map/tile-map';

/** Support ground level across an item's full footprint on `map`. */
export function scenerySupportBase(
  map: MapData,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
): number {
  const definition = SCENERY_BY_ID[item];
  if (!definition) return map.heights[y * map.width + x] ?? 0;
  let base = 0;
  for (const [dx, dy] of sceneryFootprint(definition, rotation)) {
    const column = x + dx;
    const row = y + dy;
    if (column < 0 || row < 0 || column >= map.width || row >= map.height) continue;
    const tile = row * map.width + column;
    base = Math.max(
      base,
      sceneryTileSupportLevel(definition, map.heights[tile] ?? 0, map.slope[tile] ?? 0, rotation),
    );
  }
  return base;
}

/** Converts a relative height offset above the scenery support to an absolute base level. */
export function elevatedSceneryBase(
  map: MapData | null,
  x: number,
  y: number,
  item: SceneryItem,
  levels: number,
  facing = 0,
  lockedAbsoluteZ?: number | null,
): number | undefined {
  const definition = SCENERY_BY_ID[item];
  if (!map || !definition || definition.rideOnly) return;
  const support = scenerySupportBase(map, x, y, item, facing);
  if (lockedAbsoluteZ !== undefined && lockedAbsoluteZ !== null) {
    const clamped = Math.max(support, Math.min(MAX_ELEMENT_BASE, Math.round(lockedAbsoluteZ)));
    return clamped;
  }
  if (levels <= 0) return;
  return Math.min(MAX_ELEMENT_BASE, support + Math.floor(levels));
}

/** Base of the whole footprint for the preview. The worker validates that each cell is buildable. */
export function sceneryFootprintBase(
  map: MapData,
  x: number,
  y: number,
  item: SceneryItem,
  rotation: number,
): number | undefined {
  const definition = SCENERY_BY_ID[item];
  if (!definition?.footprint) return;
  return scenerySupportBase(map, x, y, item, rotation);
}
