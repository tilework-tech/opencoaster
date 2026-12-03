import { catalogIdOwner } from '../core/catalog-ids';
import { SceneryCategory } from './scenery/definitions';
import type { SceneryDefinition, SceneryItem } from './scenery/definitions';
import { BASE_SCENERY } from './scenery/themes/base';
import { MAZE_SCENERY } from './scenery/themes/maze';
import { WORLD_SCENERY } from './scenery/themes/world';
import { RIDE_ONLY_SCENERY_IDS, WALL_SCENERY_IDS } from './scenery/walls';
import { ElementType, MAX_ELEMENT_BASE, OWNED, RIGHTS_OWNED } from './tile-map';
import type { TileMap } from './tile-map';
import { markPathsChanged } from '../pathfinding/graph';

export { SceneryCategory, SceneryItem } from './scenery/definitions';
export type { SceneryDefinition } from './scenery/definitions';

export interface SceneryGroup {
  category: SceneryCategory;
  label: string;
}

/** Menu groups in browse order. */
export const SCENERY_GROUPS: readonly SceneryGroup[] = [
  { category: SceneryCategory.Trees, label: 'Trees' },
  { category: SceneryCategory.Shrubs, label: 'Shrubs and ornaments' },
  { category: SceneryCategory.Gardens, label: 'Flowers and planting' },
  { category: SceneryCategory.Rocks, label: 'Rocks and nature' },
  { category: SceneryCategory.Features, label: 'Fountains and statues' },
  { category: SceneryCategory.Themed, label: 'Themed decorations' },
  { category: SceneryCategory.Fences, label: 'Fences and walls' },
];

const THEMES = [
  ['existing', BASE_SCENERY],
  ['W7', WORLD_SCENERY],
  ['W4', MAZE_SCENERY],
] as const;

export const SCENERY_CATALOG: readonly SceneryDefinition[] = THEMES.flatMap(([owner, items]) =>
  items.map((item) => {
    if (catalogIdOwner('scenery', item.id) !== owner)
      throw new Error(`Scenery ${item.sprite} has unallocated ID ${item.id} for ${owner}`);
    return item;
  }),
);

export const SCENERY_BY_ID: Readonly<Record<number, SceneryDefinition>> = Object.fromEntries(
  SCENERY_CATALOG.map((item) => [item.id, item]),
);

/** Whether the item is a tree, which a scenario may forbid removing. */
export function isTreeScenery(item: SceneryItem): boolean {
  return SCENERY_BY_ID[item]?.category === SceneryCategory.Trees;
}

export function isWallScenery(item: SceneryItem): boolean {
  return WALL_SCENERY_IDS.has(item);
}

/** Whether the item is part of a ride (maze hedges) rather than free-standing park scenery. */
export function isRideOnlyScenery(item: SceneryItem): boolean {
  return RIDE_ONLY_SCENERY_IDS.has(item);
}

/** Why a scenery item cannot be placed on a tile; `Ok` means it can. */
export const enum SceneryResult {
  Ok = 0,
  Invalid = 1,
  NotOwned = 2,
  Underwater = 3,
  Blocked = 4,
  InsufficientFunds = 5,
  /** The item would rise above the scenario's construction height cap. */
  HeightLimit = 6,
}

/** Checks a placement without changing the map: the same rules `placeScenery` applies. */
export function sceneryPlacementResult(
  map: TileMap,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
): SceneryResult {
  const definition = SCENERY_BY_ID[item];
  if (
    !definition ||
    definition.rideOnly ||
    !map.inBounds(x, y) ||
    !Number.isInteger(rotation) ||
    rotation < 0 ||
    rotation > 3
  )
    return SceneryResult.Invalid;
  const tile = map.index(x, y);
  if ((map.ownership[tile] & (OWNED | RIGHTS_OWNED)) === 0) return SceneryResult.NotOwned;
  if (map.waterLevel[tile] > map.heights[tile]) return SceneryResult.Underwater;
  const base = map.heights[tile] + (map.slope[tile] ? 1 : 0);
  const clear = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, definition.height));
  for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
    if (isWallScenery(item)) {
      if (map.elType[element] === ElementType.SmallScenery) {
        const otherItem = map.elData[element] as SceneryItem;
        if (isWallScenery(otherItem)) {
          if (map.elFlags[element] === rotation) return SceneryResult.Blocked;
          continue;
        }
      }
      if (map.elType[element] === ElementType.Path) continue;
    }
    if (map.elBase[element] < clear && base < map.elClear[element]) return SceneryResult.Blocked;
  }
  return SceneryResult.Ok;
}

export function placeScenery(
  map: TileMap,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
): boolean {
  if (sceneryPlacementResult(map, x, y, item, rotation) !== SceneryResult.Ok) return false;
  const tile = map.index(x, y);
  const base = map.heights[tile] + (map.slope[tile] ? 1 : 0);
  const clear = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, SCENERY_BY_ID[item]!.height));
  const element = map.addElement(tile, ElementType.SmallScenery, base, clear, rotation, item);
  if (element >= 0 && isWallScenery(item)) markPathsChanged(map);
  return element >= 0;
}

export function removeScenery(
  map: TileMap,
  x: number,
  y: number,
  edge?: number,
  keepTrees = false,
): SceneryItem | null {
  if (!map.inBounds(x, y)) return null;
  const tile = map.index(x, y);
  if ((map.ownership[tile] & (OWNED | RIGHTS_OWNED)) === 0) return null;
  for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
    if (map.elType[element] !== ElementType.SmallScenery) continue;
    const item = map.elData[element] as SceneryItem;
    if (keepTrees && isTreeScenery(item)) continue;
    if (isRideOnlyScenery(item)) continue;
    if (isWallScenery(item) && edge !== undefined && map.elFlags[element] !== edge) continue;
    if (!isWallScenery(item) && edge !== undefined) continue;
    map.removeElement(tile, element);
    if (isWallScenery(item)) markPathsChanged(map);
    return SCENERY_BY_ID[item] ? item : null;
  }
  return null;
}
