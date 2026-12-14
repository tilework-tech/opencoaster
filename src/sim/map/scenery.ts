import { barrierDefinition } from '../zoo/barriers';
import { SceneryCategory, SceneryItem } from './scenery/definitions';
import type { SceneryDefinition } from './scenery/definitions';
import { SCENERY_BY_ID, isRideOnlyScenery } from './scenery/catalog';
import { packSceneryColours } from './scenery-colours';
import {
  ElementType,
  isWallElement,
  MAX_ELEMENT_BASE,
  PATH_BOARDING_MARKS,
  Surface,
} from './tile-map';
import type { TileMap } from './tile-map';

export {
  SCENERY_BY_ID,
  SCENERY_CATALOG,
  isPassThroughScenery,
  isRideOnlyScenery,
  isWallScenery,
} from './scenery/catalog';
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
  { category: SceneryCategory.Habitat, label: 'Habitat' },
  { category: SceneryCategory.Enrichment, label: 'Enrichment' },
];

/** Whether the item is a tree, which a scenario may forbid removing. */
export function isTreeScenery(item: SceneryItem): boolean {
  const definition = SCENERY_BY_ID[item];
  return definition?.category === SceneryCategory.Trees || definition?.tree === true;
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
  ResearchRequired = 7,
  TooSteep = 8,
  /** Aquatic marine prop requires flooded tank water. */
  NeedsWater = 9,
}

const ROTATION_MASK = 3;
const SCENERY_CELL_SHIFT = 2;
export const SCENERY_SIGN_LENGTH = 48;

/** A large scenery object's anchor uses ordinal zero. Its other cells are occupancy only. */
export function isSceneryAnchor(type: number, flags: number): boolean {
  return (
    type === ElementType.SmallScenery ||
    (type === ElementType.LargeScenery && flags >>> SCENERY_CELL_SHIFT === 0)
  );
}

function isSceneryElement(type: number): boolean {
  return type === ElementType.SmallScenery || type === ElementType.LargeScenery;
}

/** Map offsets of an object's tiles in persisted cell-ordinal order, starting at its anchor. */
export function sceneryFootprint(
  definition: SceneryDefinition,
  rotation: number,
): ReadonlyArray<readonly [number, number]> {
  const [width, depth] = definition.footprint ?? [1, 1];
  const cells: Array<readonly [number, number]> = [];
  for (let y = 0; y < depth; y++) {
    for (let x = 0; x < width; x++) {
      switch (rotation & ROTATION_MASK) {
        case 0:
          cells.push([x, y]);
          break;
        case 1:
          cells.push([-y, x]);
          break;
        case 2:
          cells.push([-x, -y]);
          break;
        case 3:
          cells.push([y, -x]);
          break;
      }
    }
  }
  return cells;
}

/** Tile-space offset from the anchor tile centre to the footprint's centre. */
export function sceneryFootprintCenter(
  definition: SceneryDefinition,
  rotation: number,
): readonly [number, number] {
  if (!definition.footprint) return [0, 0];
  const cells = sceneryFootprint(definition, rotation);
  let sx = 0;
  let sy = 0;
  for (const [dx, dy] of cells) {
    sx += dx;
    sy += dy;
  }
  return [sx / cells.length, sy / cells.length];
}

/** Living scenery follows the ground. Zoo barriers and maze walls have their own placement rules. */
export function sceneryFollowsTerrain(definition: SceneryDefinition): boolean {
  if (definition.aquatic === 'floor') return true;
  if (definition.tree || definition.habitat === 'foliage' || definition.habitat === 'rock')
    return true;
  switch (definition.category) {
    case SceneryCategory.Trees:
    case SceneryCategory.Shrubs:
    case SceneryCategory.Rocks:
      return true;
    case SceneryCategory.Gardens:
      return (
        !definition.footprint &&
        definition.id !== SceneryItem.FlowerUrn &&
        definition.id !== SceneryItem.PlanterBox &&
        definition.id !== SceneryItem.RoseArch
      );
    default:
      return definition.id < 0 || (definition.rideOnly === true && !definition.native);
  }
}

/** Walls sit level on the higher end of their own edge. Other objects use the tile peak. */
export function sceneryTileSupportLevel(
  definition: SceneryDefinition,
  height: number,
  slope: number,
  facing: number,
): number {
  if (definition.edgeWall && !sceneryFollowsTerrain(definition)) {
    const first = (facing + 1) & 3;
    const second = (facing + 2) & 3;
    slope &= (1 << first) | (1 << second);
  }
  return height + Number(slope !== 0);
}

/** A continuous plinth can bridge a two-level step across a large scenery footprint. */
const MAX_SCENERY_FOUNDATION_LEVELS = 2;

export interface SceneryPlacementPlan {
  tiles: number[];
  base: number;
  foundation: boolean;
  clear: number;
}

/** Plans a placement without allocating elements or changing the map. */
export function planSceneryPlacement(
  map: TileMap,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
  z?: number,
  allowUnowned = false,
  ignoreClearance = false,
): SceneryPlacementPlan | SceneryResult {
  const definition = SCENERY_BY_ID[item];
  if (
    !definition ||
    definition.rideOnly ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(rotation) ||
    rotation < 0 ||
    rotation > ROTATION_MASK ||
    (z !== undefined && !Number.isInteger(z))
  )
    return SceneryResult.Invalid;

  const tiles: number[] = [];
  let ground = 0;
  let low = Infinity;
  let waterSurface = 0;
  for (const [dx, dy] of sceneryFootprint(definition, rotation)) {
    const tileX = x + dx;
    const tileY = y + dy;
    if (!map.inBounds(tileX, tileY)) return SceneryResult.Invalid;
    const tile = map.index(tileX, tileY);
    if (!allowUnowned && !map.canBuild(tile)) return SceneryResult.NotOwned;
    tiles.push(tile);
    const height = map.heights[tile];
    const isWet = map.waterLevel[tile] > height || map.surface[tile] === Surface.Water;
    if (definition.aquatic) {
      if (map.waterLevel[tile] <= height) return SceneryResult.NeedsWater;
      waterSurface = Math.max(waterSurface, map.waterLevel[tile]);
    } else if (isWet) {
      return SceneryResult.Underwater;
    }
    low = Math.min(low, height);
    ground = Math.max(
      ground,
      sceneryTileSupportLevel(definition, height, map.slope[tile], rotation),
    );
  }

  if (tiles.length > 1 && ground - low > MAX_SCENERY_FOUNDATION_LEVELS)
    return SceneryResult.TooSteep;
  const defaultBase =
    definition.id === SceneryItem.AviaryMeshCanopy
      ? Math.min(MAX_ELEMENT_BASE, ground + 3)
      : definition.aquatic === 'surface' && waterSurface > ground
        ? waterSurface
        : ground;
  const base = z ?? defaultBase;
  const foundation =
    !definition.edgeWall &&
    !definition.roof &&
    !definition.aquatic &&
    !sceneryFollowsTerrain(definition) &&
    base === ground;
  const clear = base + Math.max(1, definition.height);
  if (base < ground || base > MAX_ELEMENT_BASE) return SceneryResult.Invalid;
  if (map.elementCount + tiles.length > map.elementCapacity) return SceneryResult.Blocked;

  if (!ignoreClearance) {
    for (const tile of tiles) {
      const occupiedBase = foundation ? map.heights[tile] : base;
      for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
        if (map.elBase[element] >= clear || occupiedBase >= map.elClear[element]) continue;
        if (
          item === SceneryItem.ShadeCanopy &&
          map.elType[element] === ElementType.Wall &&
          barrierDefinition(map.elData[element])
        )
          continue;
        if (definition.edgeWall) {
          if (
            isWallElement(map.elType[element], map.elData[element]) &&
            (map.elFlags[element] & ROTATION_MASK) !== rotation
          )
            continue;
          if (map.elType[element] === ElementType.Path && map.elBase[element] === base) continue;
        }
        if (
          definition.passThrough &&
          map.elType[element] === ElementType.Path &&
          (map.elData[element] & PATH_BOARDING_MARKS) === 0 &&
          map.elBase[element] >= base &&
          map.elBase[element] < clear - 1
        )
          continue;
        return SceneryResult.Blocked;
      }
      if (definition.edgeWall) {
        const neighbor = map.neighbor(tile, rotation);
        if (neighbor >= 0 && map.wallOnEdge(neighbor, (rotation + 2) & ROTATION_MASK, base, clear))
          return SceneryResult.Blocked;
      }
    }
  }
  return { tiles, base, foundation, clear };
}

export function sceneryPlacementResult(
  map: TileMap,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
  z?: number,
): SceneryResult {
  const plan = planSceneryPlacement(map, x, y, item, rotation, z);
  return typeof plan === 'number' ? plan : SceneryResult.Ok;
}

export function cleanScenerySignText(text: string): string {
  return Array.from(text.replace(/\p{Cc}/gu, ' ').trim())
    .slice(0, SCENERY_SIGN_LENGTH)
    .join('')
    .trimEnd();
}

export function placeScenery(
  map: TileMap,
  x: number,
  y: number,
  item: SceneryItem,
  rotation = 0,
  z?: number,
  text?: string,
  allowUnowned = false,
  primaryColor = 0,
  secondaryColor = 0,
  ignoreClearance = false,
): boolean {
  const plan = planSceneryPlacement(map, x, y, item, rotation, z, allowUnowned, ignoreClearance);
  if (typeof plan === 'number') return false;
  const type = plan.tiles.length > 1 ? ElementType.LargeScenery : ElementType.SmallScenery;
  const colourByte = packSceneryColours(primaryColor, secondaryColor);
  for (const [ordinal, tile] of plan.tiles.entries()) {
    const flags = rotation | (ordinal << SCENERY_CELL_SHIFT);
    const element = map.addElement(tile, type, plan.base, plan.clear, flags, item);
    if (colourByte !== 0) map.pathStyle[element] = colourByte;
    if (ordinal === 0 && SCENERY_BY_ID[item].sign && typeof text === 'string') {
      const label = cleanScenerySignText(text);
      if (label) map.scenerySignText.set(element, label);
    }
  }
  return true;
}

/** Coordinates and occupied elements of the scenery object under the given tile-stack entry. */
export function sceneryObjectCells(
  map: TileMap,
  tile: number,
  element: number,
): ReadonlyArray<readonly [tile: number, element: number]> {
  const type = map.elType[element];
  if (!isSceneryElement(type)) return [];
  if (type === ElementType.SmallScenery) return [[tile, element]];

  const item = map.elData[element];
  const definition = SCENERY_BY_ID[item];
  const flags = map.elFlags[element];
  const rotation = flags & ROTATION_MASK;
  const cells = definition ? sceneryFootprint(definition, rotation) : [];
  const pointed = cells[flags >>> SCENERY_CELL_SHIFT];
  if (!pointed) return [];

  const anchorX = (tile % map.width) - pointed[0];
  const anchorY = Math.floor(tile / map.width) - pointed[1];
  const base = map.elBase[element];
  const result: Array<readonly [number, number]> = [];
  for (const [ordinal, [dx, dy]] of cells.entries()) {
    const x = anchorX + dx;
    const y = anchorY + dy;
    if (!map.inBounds(x, y)) return [];
    const target = map.index(x, y);
    const cellFlags = rotation | (ordinal << SCENERY_CELL_SHIFT);
    let member = map.firstElement(target);
    for (; member >= 0; member = map.nextElement(member)) {
      if (
        map.elType[member] === type &&
        map.elData[member] === item &&
        map.elBase[member] === base &&
        map.elFlags[member] === cellFlags
      )
        break;
    }
    if (member < 0) return [];
    result.push([target, member]);
  }
  return result;
}

export function removeScenery(
  map: TileMap,
  x: number,
  y: number,
  edge?: number,
  keepTrees = false,
  z?: number,
): SceneryItem | null {
  if (!map.inBounds(x, y) || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  const tile = map.index(x, y);
  if (!map.canBuild(tile)) return null;
  for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
    const type = map.elType[element];
    if (!isSceneryElement(type) || (z !== undefined && map.elBase[element] !== z)) continue;
    const item = map.elData[element] as SceneryItem;
    if (keepTrees && isTreeScenery(item)) continue;
    if (isRideOnlyScenery(item)) continue;
    if (
      edge !== undefined &&
      (!isWallElement(type, item) || (map.elFlags[element] & ROTATION_MASK) !== edge)
    )
      continue;
    const cells = sceneryObjectCells(map, tile, element);
    if (cells.length === 0 || cells.some(([memberTile]) => !map.canBuild(memberTile))) continue;
    for (const [memberTile, member] of cells) map.removeElement(memberTile, member);
    return SCENERY_BY_ID[item] ? item : null;
  }
  return null;
}
