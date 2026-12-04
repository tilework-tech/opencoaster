import { isTreeScenery, SCENERY_BY_ID, SceneryCategory } from './scenery';
import type { SceneryItem, SceneryResult } from './scenery';

export const SCENERY_BRUSH_SIZES = [1, 2, 3] as const;
export type SceneryBrushSize = (typeof SCENERY_BRUSH_SIZES)[number];
export const MAX_SCENERY_BRUSH_TILES = 256;

export interface SceneryBrushTile {
  x: number;
  y: number;
}

export type SceneryBrushPaint = { item: SceneryItem; rotation: number } | { flowers: boolean };
export type SceneryBrush = SceneryBrushPaint & { tiles: readonly SceneryBrushTile[] };
export type SceneryBrushPreview = SceneryBrushTile & { result: SceneryResult };

export function canBrushScenery(item: SceneryItem): boolean {
  const definition = SCENERY_BY_ID[item];
  return !!(
    definition &&
    !definition.rideOnly &&
    !definition.edgeWall &&
    !definition.roof &&
    !definition.sign &&
    !definition.footprint &&
    (isTreeScenery(item) ||
      definition.category === SceneryCategory.Shrubs ||
      definition.category === SceneryCategory.Gardens ||
      definition.habitat === 'foliage')
  );
}

/** Odd squares center on the pointed tile. Even squares extend toward increasing map coordinates. */
export function sceneryBrushTiles(
  anchor: SceneryBrushTile,
  size: SceneryBrushSize,
  map: { width: number; height: number },
): SceneryBrushTile[] {
  const tiles: SceneryBrushTile[] = [];
  const offset = Math.floor((size - 1) / 2);
  const x = anchor.x - offset;
  const y = anchor.y - offset;
  for (let ty = Math.max(0, y); ty < Math.min(y + size, map.height); ty++)
    for (let tx = Math.max(0, x); tx < Math.min(x + size, map.width); tx++)
      tiles.push({ x: tx, y: ty });
  return tiles;
}
