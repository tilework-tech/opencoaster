import type { MapData } from '../../render/renderer';
import { SCENERY_BY_ID, sceneryFootprint, sceneryTileSupportLevel } from '../../sim/map/scenery';
import type { SceneryItem } from '../../sim/map/scenery';

/** Converts the picker height above the scenery support to an absolute base level. */
export function elevatedSceneryBase(
  map: MapData | null,
  x: number,
  y: number,
  item: SceneryItem,
  levels: number,
  facing = 0,
): number | undefined {
  const definition = SCENERY_BY_ID[item];
  if (!map || levels === 0 || (!definition?.edgeWall && !definition?.roof)) return;
  const tile = y * map.width + x;
  return sceneryTileSupportLevel(definition, map.heights[tile], map.slope[tile], facing) + levels;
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
  let base = 0;
  for (const [dx, dy] of sceneryFootprint(definition, rotation)) {
    const column = x + dx;
    const row = y + dy;
    if (column < 0 || row < 0 || column >= map.width || row >= map.height) continue;
    const tile = row * map.width + column;
    base = Math.max(
      base,
      sceneryTileSupportLevel(definition, map.heights[tile], map.slope[tile], rotation),
    );
  }
  return base;
}
