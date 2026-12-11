import type { PathRailing } from './styles';
import type { World } from '../core/world';
import { isFreeMoneyMode } from '../core/cheats';
import { LedgerCategory, post } from '../economy/ledger';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import { planSetTileHeight, setTileHeight, setWaterLevel } from './land';
import { applyLand, capBreachTile, LandAction, LandResult } from './land-tool';
import { applyArea } from './area-tools';
import type { LandEdit } from './land-tool';
import {
  PathResult,
  pathAlreadyPlaced,
  placePathOutcome,
  planPathPlacement,
  queueLinks,
  removePath,
  withDragLinks,
  pathAdditionOf,
  pathAdditionPriceCents,
  pathAdditionTarget,
  setPathAddition,
  writePathAddition,
  PathAddition as PathAdditionKind,
  type PathAddition,
  type PathPlacement,
} from './paths';
import {
  isTreeScenery,
  placeScenery,
  removeScenery,
  SCENERY_BY_ID,
  planSceneryPlacement,
  SceneryResult,
  type SceneryItem,
} from './scenery';
import {
  LAND_PRICE_CENTS,
  OWNED,
  PATH_COST_CENTS,
  PATH_REFUND_CENTS,
  RIGHTS_OWNED,
  RIGHTS_PRICE_CENTS,
  WATER_TILE_ACTION_COST_CENTS,
  SALE_LAND,
  SALE_RIGHTS,
} from './tile-map';
import { ElementType, PathFlag, PathStyle } from './tile-map';
import {
  exceedsHeightCap,
  heightCapDetail,
  landscapingForbidden,
  treesProtected,
} from '../scenario/restrictions';
import type { TileMap } from './tile-map';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { firstOccupancyBlocker, worldOccupancies } from './occupancy';
import type { OccupancyVolume } from './occupancy';
import { canBrushScenery, MAX_SCENERY_BRUSH_TILES } from './scenery-brush';
import type { SceneryBrush, SceneryBrushPreview } from './scenery-brush';
import { FLOWER_BED, FLOWER_BED_COST_CENTS, isGrassSite, setFlowerBed } from '../staff/grounds';
import { applyAreaBlueprint, type AreaBlueprint } from './area-blueprint';
import { sceneryResearchAvailable } from '../research/scenery-research';
import { applyTileElementEdit, type TileInspectorEditCommand } from './tile-inspector';
import { legacyAmenityAddition, legacyAmenityTarget } from '../zoo/legacy-amenities';

/** Map-owned player commands; the core `Command` union includes this type. */
export type MapCommand =
  | { type: 'setTileHeight'; x: number; y: number; height: number }
  | {
      type: 'raiseLand' | 'lowerLand';
      x: number;
      y: number;
      width: number;
      height: number;
      /** Corner index of a single-tile selection; superseded by `corners`. */
      corner?: number;
      /** Corner mask of a single-tile selection: one bit a corner, two adjacent bits an edge. */
      corners?: number;
      /** When true, moves only selected tiles straight up/down with sheer vertical cliff walls. */
      sheer?: boolean;
    }
  | { type: 'smoothLand'; x: number; y: number; width: number; height: number }
  | {
      type: 'flattenLand';
      x: number;
      y: number;
      width: number;
      height: number;
      /** Tile whose height the area is levelled to. */
      anchorX: number;
      anchorY: number;
      /** When true, flattens only selected tiles with sheer vertical cliff edges. */
      sheer?: boolean;
    }
  | { type: 'setWater'; x: number; y: number; width: number; height: number; level: number }
  /** One Water tool step: raises the lowest or lowers the highest water in the square. */
  | { type: 'raiseWater' | 'lowerWater'; x: number; y: number; width: number; height: number }
  /** Removes scenery and footpath additions from the owned tiles of the square. */
  | { type: 'clearScenery'; x: number; y: number; width: number; height: number }
  | {
      type: 'paintLand';
      x: number;
      y: number;
      width: number;
      height: number;
      surface?: number;
      edge?: number;
    }
  | {
      type: 'placePath';
      x: number;
      y: number;
      z?: number;
      slope?: number;
      queue?: boolean;
      style?: PathStyle;
      railing?: PathRailing;
    }
  /** Lays a run of footpath pieces in order, each judged against the pieces before it. */
  | { type: 'placePathRun'; placements: PathPlacement[] }
  | { type: 'removePath'; x: number; y: number; z?: number }
  | { type: 'setPathAddition'; x: number; y: number; addition: PathAddition }
  | {
      type: 'placeScenery';
      x: number;
      y: number;
      item: SceneryItem;
      rotation?: number;
      /** Absolute elevation in map height levels for stacked/elevated scenery. */
      z?: number;
      text?: string;
      primaryColor?: number;
      secondaryColor?: number;
    }
  | { type: 'sceneryBrush'; brush: SceneryBrush }
  | {
      type: 'stampBlueprint';
      x: number;
      y: number;
      verticalOffset: number;
      blueprint: AreaBlueprint;
    }
  | { type: 'removeScenery'; x: number; y: number; edge?: number; z?: number }
  | TileInspectorEditCommand
  | { type: 'buyLand'; x: number; y: number; width: number; height: number; rights: boolean };

/** Places one footpath piece, charging for it and reporting a refusal to the UI. */
function applyPathPlacement(w: World, c: PathPlacement): void {
  const m = w.map;
  const ignoreClearance = w.cheats.zeroClearance;
  const plan = planPathPlacement(m, c, ignoreClearance);
  const blocker =
    plan.result === PathResult.Ok && !ignoreClearance
      ? pathOccupancyBlocker(w, m, c, plan)
      : undefined;
  const cost = pathAlreadyPlaced(m, plan) ? 0 : PATH_COST_CENTS;
  const result = !canAfford(w, cost)
    ? PathResult.InsufficientFunds
    : plan.result !== PathResult.Ok
      ? plan.result
      : pathAboveCap(w, c, plan)
        ? PathResult.HeightLimit
        : blocker
          ? PathResult.Blocked
          : placePathOutcome(m, c, ignoreClearance);
  if (result === PathResult.Ok) {
    if (cost) charge(w, LedgerCategory.Landscaping, cost);
  } else
    reportFeedback(
      w.feedback,
      FeedbackDomain.Path,
      result,
      m.inBounds(c.x, c.y) ? m.index(c.x, c.y) : -1,
      result === PathResult.HeightLimit ? heightCapDetail(w) : blocker?.name,
    );
}

/** Whether the path surface, at the high end of a ramp, rises above the scenario's height cap. */
function pathAboveCap(
  w: World,
  placement: PathPlacement,
  plan: ReturnType<typeof planPathPlacement>,
): boolean {
  const top = (plan.z + (plan.dir >= 0 ? 1 : 0)) * Z_STEP;
  return exceedsHeightCap(w, w.map.index(placement.x, placement.y), top);
}

function pathOccupancyBlocker(
  w: World,
  map: TileMap,
  placement: PathPlacement,
  plan: ReturnType<typeof planPathPlacement>,
): OccupancyVolume | undefined {
  if (plan.result !== PathResult.Ok) return undefined;
  const candidate: OccupancyVolume = {
    tileX: placement.x,
    tileY: placement.y,
    base: plan.z * Z_STEP,
    clearance: plan.clear * Z_STEP,
    kind: placement.queue ? 'queue' : 'path',
    name: placement.queue ? 'Queue path' : 'Path',
    levelCrossing: !placement.queue && plan.dir < 0,
  };
  const occupants = worldOccupancies({ ...w, map } as World);
  return firstOccupancyBlocker(
    [candidate],
    occupants.filter(
      (item) =>
        !(
          plan.existing >= 0 &&
          item.tileX === placement.x &&
          item.tileY === placement.y &&
          (item.kind === 'path' || item.kind === 'queue') &&
          item.base === candidate.base
        ),
    ),
  );
}

function canAfford(w: World, cents: number): boolean {
  return isFreeMoneyMode(w) || w.economy.cash >= cents;
}

function charge(w: World, category: LedgerCategory, cents: number): void {
  if (isFreeMoneyMode(w)) return;
  post(w.economy, category, -cents);
}

/** Tiles in the rectangle that the purchase would acquire. */
function buyable(m: TileMap, x: number, y: number, w: number, h: number, rights: boolean): number {
  const sale = rights ? SALE_RIGHTS : SALE_LAND;
  const have = rights ? OWNED | RIGHTS_OWNED : OWNED;
  let n = 0;
  for (let ty = Math.max(0, y); ty < Math.min(m.height, y + h); ty++) {
    for (let tx = Math.max(0, x); tx < Math.min(m.width, x + w); tx++) {
      const o = m.ownership[m.index(tx, ty)];
      if (o & sale && !(o & have)) n++;
    }
  }
  return n;
}

function applyBuy(m: TileMap, x: number, y: number, w: number, h: number, rights: boolean): void {
  const sale = rights ? SALE_RIGHTS : SALE_LAND;
  const have = rights ? OWNED | RIGHTS_OWNED : OWNED;
  for (let ty = Math.max(0, y); ty < Math.min(m.height, y + h); ty++) {
    for (let tx = Math.max(0, x); tx < Math.min(m.width, x + w); tx++) {
      const i = m.index(tx, ty);
      const o = m.ownership[i];
      if (o & sale && !(o & have)) m.ownership[i] = (o & ~sale) | (rights ? RIGHTS_OWNED : OWNED);
    }
  }
  m.revision++;
}

function removeLitterOnTerrainTiles(w: World, affected: Uint8Array): void {
  for (let slot = w.litter.count - 1; slot >= 0; slot--) {
    const x = (w.litter.cols.x[slot] / TILE_UNITS) | 0;
    const y = (w.litter.cols.y[slot] / TILE_UNITS) | 0;
    if (w.map.inBounds(x, y) && affected[w.map.index(x, y)]) w.litter.despawnSlot(slot);
  }
}

/** Commands that reshape land or water; a scenario may forbid all of them. */
const LANDSCAPING_COMMANDS: ReadonlySet<MapCommand['type']> = new Set([
  'setTileHeight',
  'raiseLand',
  'lowerLand',
  'smoothLand',
  'flattenLand',
  'setWater',
  'raiseWater',
  'lowerWater',
  'paintLand',
]);

/** Applies one map command to the world; invalid or unaffordable commands are ignored. */
export function applyMapCommand(w: World, c: MapCommand): void {
  const m = w.map;
  if (landscapingForbidden(w) && LANDSCAPING_COMMANDS.has(c.type)) {
    const water = c.type === 'setWater' || c.type === 'raiseWater' || c.type === 'lowerWater';
    const domain = water ? FeedbackDomain.Water : FeedbackDomain.Land;
    reportFeedback(w.feedback, domain, LandResult.LandscapingForbidden);
    return;
  }
  switch (c.type) {
    case 'setTileHeight': {
      const x = c.x | 0;
      const y = c.y | 0;
      const height = c.height | 0;
      const plan = planSetTileHeight(m, x, y, height);
      if (!plan.succeeds || !canAfford(w, plan.costCents)) break;
      const raised = raisedTerrainBlocker(w, x, y, height);
      if (raised) {
        reportFeedback(
          w.feedback,
          FeedbackDomain.Land,
          LandResult.ObjectInTheWay,
          raised.tileY * m.width + raised.tileX,
        );
        break;
      }
      if (setTileHeight(m, x, y, height)) {
        charge(w, LedgerCategory.Landscaping, plan.costCents);
        removeLitterOnTerrainTiles(w, plan.affectedTiles);
      }
      break;
    }
    case 'raiseLand':
    case 'lowerLand':
    case 'smoothLand':
    case 'flattenLand': {
      const edit: LandEdit = {
        action:
          c.type === 'raiseLand'
            ? LandAction.Raise
            : c.type === 'lowerLand'
              ? LandAction.Lower
              : c.type === 'smoothLand'
                ? LandAction.Smooth
                : LandAction.Flatten,
        x: c.x | 0,
        y: c.y | 0,
        width: c.width | 0,
        height: c.height | 0,
      };
      if (c.type === 'raiseLand' || c.type === 'lowerLand') {
        if (c.corners !== undefined) edit.corners = c.corners | 0;
        else if (c.corner !== undefined) edit.corners = 1 << (c.corner & 3);
        if (c.sheer) edit.sheer = true;
      } else if (c.type === 'flattenLand') {
        edit.anchorX = c.anchorX | 0;
        edit.anchorY = c.anchorY | 0;
        if (c.sheer) edit.sheer = true;
      }
      const plan = applyLand(w, edit);
      if (plan.result === LandResult.Ok) {
        charge(w, LedgerCategory.Landscaping, plan.costCents);
        const affected = new Uint8Array(m.width * m.height);
        for (const tile of plan.tiles) affected[tile] = 1;
        removeLitterOnTerrainTiles(w, affected);
      } else {
        reportFeedback(w.feedback, FeedbackDomain.Land, plan.result, plan.subject);
      }
      break;
    }
    case 'setWater': {
      const x = c.x | 0;
      const y = c.y | 0;
      const width = c.width | 0;
      const height = c.height | 0;
      const level = c.level | 0;
      let changed = 0;
      if (
        width > 0 &&
        height > 0 &&
        m.inBounds(x, y) &&
        m.inBounds(x + width - 1, y + height - 1)
      ) {
        const boundedLevel = Math.max(0, Math.min(31, level));
        for (let ty = y; ty < y + height; ty++)
          for (let tx = x; tx < x + width; tx++)
            if (m.waterLevel[m.index(tx, ty)] !== boundedLevel) changed++;
      }
      const cost = changed * WATER_TILE_ACTION_COST_CENTS;
      const rect: number[] = [];
      if (changed > 0)
        for (let ty = y; ty < y + height; ty++)
          for (let tx = x; tx < x + width; tx++) rect.push(m.index(tx, ty));
      const surface = Math.max(0, Math.min(31, level));
      const breach = capBreachTile(w, rect, (t) => Math.max(m.heights[t], surface));
      if (breach >= 0) {
        reportFeedback(w.feedback, FeedbackDomain.Water, LandResult.HeightLimit, breach);
        break;
      }
      if (canAfford(w, cost)) {
        if (setWaterLevel(m, x, y, width, height, level)) {
          charge(w, LedgerCategory.Landscaping, cost);
        }
      }
      break;
    }
    case 'raiseWater':
    case 'lowerWater':
    case 'clearScenery': {
      const square = { x: c.x | 0, y: c.y | 0, width: c.width | 0, height: c.height | 0 };
      const water = c.type !== 'clearScenery';
      const plan = applyArea(
        w,
        water
          ? { tool: 'water', lower: c.type === 'lowerWater', ...square }
          : { tool: 'clear', ...square },
      );
      if (plan.result === LandResult.Ok) {
        charge(w, LedgerCategory.Landscaping, plan.costCents);
        if (water) {
          const flooded = new Uint8Array(m.width * m.height);
          for (const tile of plan.tiles) flooded[tile] = 1;
          removeLitterOnTerrainTiles(w, flooded);
        }
      } else
        reportFeedback(
          w.feedback,
          water ? FeedbackDomain.Water : FeedbackDomain.Clear,
          plan.result,
          plan.subject,
        );
      break;
    }
    case 'paintLand': {
      const plan = applyLand(w, { ...c, action: LandAction.Paint, material: c.surface });
      if (plan.result !== LandResult.Ok)
        reportFeedback(w.feedback, FeedbackDomain.Land, plan.result, plan.subject);
      break;
    }
    case 'placePath':
      applyPathPlacement(w, c);
      break;
    case 'placePathRun':
      for (const placement of withDragLinks(c.placements)) applyPathPlacement(w, placement);
      break;
    case 'removePath':
      if (removePath(m, c) && !isFreeMoneyMode(w))
        post(w.economy, LedgerCategory.Landscaping, PATH_REFUND_CENTS);
      break;
    case 'setPathAddition': {
      const target = pathAdditionTarget(m, c.x, c.y, c.addition);
      if (target < 0) break;
      const changed = pathAdditionOf(m.elFlags[target]!, m.elData[target]!) !== c.addition;
      const price = changed ? pathAdditionPriceCents(c.addition) : 0;
      if (!canAfford(w, price)) break;
      if (setPathAddition(m, c.x, c.y, c.addition) && price > 0)
        charge(w, LedgerCategory.Landscaping, price);
      break;
    }
    case 'placeScenery': {
      const amenity = legacyAmenityAddition(c.item);
      if (amenity !== PathAdditionKind.None) {
        // Scripts and older clients still place the standalone items; they become path additions.
        if (!m.inBounds(c.x, c.y) || !m.canBuild(m.index(c.x, c.y))) break;
        const tile = m.index(c.x, c.y);
        const target = legacyAmenityTarget(w, tile, c.z ?? m.heights[tile]!, amenity, true);
        const price = pathAdditionPriceCents(amenity);
        if (!target || !canAfford(w, price)) break;
        writePathAddition(m, target[1], amenity);
        charge(w, LedgerCategory.Landscaping, price);
        break;
      }
      const item = SCENERY_BY_ID[c.item];
      if (
        item &&
        previewScenery(w, { ...c, rotation: c.rotation ?? 0 }) === SceneryResult.Ok &&
        placeScenery(
          m,
          c.x,
          c.y,
          c.item,
          c.rotation,
          c.z,
          c.text,
          w.editorMode,
          c.primaryColor ?? 0,
          c.secondaryColor ?? 0,
          w.cheats.zeroClearance,
        )
      ) {
        charge(w, LedgerCategory.Landscaping, item.priceCents);
      }
      break;
    }
    case 'sceneryBrush':
      for (const { x, y, result } of previewSceneryBrush(w, c.brush)) {
        if (result !== SceneryResult.Ok) continue;
        if ('flowers' in c.brush) {
          setFlowerBed(w, x, y, c.brush.flowers);
        } else {
          const { item, rotation } = c.brush;
          if (
            placeScenery(
              m,
              x,
              y,
              item,
              rotation,
              undefined,
              undefined,
              w.editorMode,
              0,
              0,
              w.cheats.zeroClearance,
            )
          )
            charge(w, LedgerCategory.Landscaping, SCENERY_BY_ID[item].priceCents);
        }
      }
      break;
    case 'stampBlueprint':
      applyAreaBlueprint(w, c.x, c.y, c.verticalOffset, c.blueprint);
      break;
    case 'removeScenery': {
      const keepTrees = treesProtected(w);
      const item = removeScenery(m, c.x, c.y, c.edge, keepTrees, c.z);
      if (item !== null)
        charge(w, LedgerCategory.Landscaping, SCENERY_BY_ID[item].removalPriceCents);
      else if (keepTrees && c.edge === undefined && hasTree(m, c.x, c.y))
        reportFeedback(
          w.feedback,
          FeedbackDomain.Clear,
          LandResult.TreesProtected,
          m.index(c.x, c.y),
        );
      break;
    }
    case 'editTileElement':
      applyTileElementEdit(w, c);
      break;
    case 'buyLand': {
      const x = c.x | 0;
      const y = c.y | 0;
      const cost =
        buyable(m, x, y, c.width | 0, c.height | 0, c.rights) *
        (c.rights ? RIGHTS_PRICE_CENTS : LAND_PRICE_CENTS);
      if (cost > 0 && canAfford(w, cost)) {
        applyBuy(m, x, y, c.width | 0, c.height | 0, c.rights);
        charge(w, LedgerCategory.Land, cost);
      }
      break;
    }
  }
}

function hasTree(m: TileMap, x: number, y: number): boolean {
  if (!m.inBounds(x, y)) return false;
  for (let e = m.firstElement(m.index(x, y)); e >= 0; e = m.nextElement(e))
    if (m.elType[e] === ElementType.SmallScenery && isTreeScenery(m.elData[e] as SceneryItem))
      return true;
  return false;
}

function raisedTerrainBlocker(
  world: World,
  x: number,
  y: number,
  height: number,
): OccupancyVolume | undefined {
  const map = world.map;
  if (!map.inBounds(x, y)) return undefined;
  const simulated = map.clone();
  if (!setTileHeight(simulated, x, y, height)) return undefined;
  const existing = worldOccupancies(world);
  for (let tile = 0; tile < map.width * map.height; tile++) {
    const oldTop = map.heights[tile] + (map.slope[tile] ? 1 : 0);
    const nextTop = simulated.heights[tile] + (simulated.slope[tile] ? 1 : 0);
    if (nextTop <= oldTop) continue;
    const candidate: OccupancyVolume = {
      tileX: tile % map.width,
      tileY: (tile / map.width) | 0,
      base: oldTop * Z_STEP,
      clearance: nextTop * Z_STEP,
      kind: 'terrain',
      name: 'Raised terrain',
    };
    const blocker = firstOccupancyBlocker([candidate], existing);
    if (blocker) return blocker;
  }
  return undefined;
}

/** A scenery placement to judge: the tile, the item and the piece's rotation (0-3). */
export interface ScenerySpot {
  x: number;
  y: number;
  item: SceneryItem;
  rotation: number;
  z?: number;
  text?: string;
  primaryColor?: number;
  secondaryColor?: number;
}

/**
 * Judges a `placeScenery` command without changing the map: the placement rules first, then whether
 * the world's cash covers the item. Matches what the command does when it is applied.
 */
export function previewScenery(
  w: World,
  spot: ScenerySpot,
  cash = w.economy.cash,
  occupancy = () => worldOccupancies(w),
): SceneryResult {
  const item = SCENERY_BY_ID[spot.item];
  if (!item) return SceneryResult.Invalid;
  if (!w.editorMode && !sceneryResearchAvailable(w.research, spot.item))
    return SceneryResult.ResearchRequired;
  const plan = planSceneryPlacement(
    w.map,
    spot.x,
    spot.y,
    spot.item,
    spot.rotation,
    spot.z,
    w.editorMode,
    w.cheats.zeroClearance,
  );
  if (typeof plan === 'number') return plan;
  const top = plan.clear * Z_STEP;
  if (!isTreeScenery(spot.item) && plan.tiles.some((tile) => exceedsHeightCap(w, tile, top)))
    return SceneryResult.HeightLimit;
  if (!w.cheats.zeroClearance) {
    const candidates: OccupancyVolume[] = plan.tiles.map((tile) => ({
      tileX: tile % w.map.width,
      tileY: Math.floor(tile / w.map.width),
      base: (plan.foundation ? w.map.heights[tile] : plan.base) * Z_STEP,
      clearance: top,
      kind: item.edgeWall ? 'wall' : 'scenery',
      name: item.name,
      edgeMask: item.edgeWall ? 1 << spot.rotation : undefined,
      ...(item.passThrough && !item.edgeWall
        ? {
            passThrough: true as const,
            ...(plan.foundation && w.map.heights[tile] < plan.base
              ? { passThroughBase: plan.base * Z_STEP }
              : {}),
          }
        : {}),
    }));
    if (firstOccupancyBlocker(candidates, occupancy())) return SceneryResult.Blocked;
  }
  return isFreeMoneyMode(w) || cash >= item.priceCents
    ? SceneryResult.Ok
    : SceneryResult.InsufficientFunds;
}

/** Preview and placement reserve funds and element slots in the same stroke order. */
export function previewSceneryBrush(w: World, brush: SceneryBrush): SceneryBrushPreview[] {
  const { map } = w;
  if (brush.tiles.length > MAX_SCENERY_BRUSH_TILES) return [];
  if ('item' in brush && !canBrushScenery(brush.item)) return [];
  let cash = w.economy.cash;
  let free = map.elementCapacity - map.elementCount;
  const seen = new Set<number>();
  const previews: SceneryBrushPreview[] = [];
  let volumes: Map<number, OccupancyVolume[]> | undefined;
  function occupancy(tile: number): OccupancyVolume[] {
    if (!volumes) {
      volumes = new Map();
      const targets = new Set(brush.tiles.map(({ x, y }) => map.index(x, y)));
      for (const volume of worldOccupancies(w)) {
        const index = map.index(volume.tileX, volume.tileY);
        if (!targets.has(index)) continue;
        const stack = volumes.get(index);
        if (stack) stack.push(volume);
        else volumes.set(index, [volume]);
      }
    }
    return volumes.get(tile) ?? [];
  }
  for (const { x, y } of brush.tiles) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !map.inBounds(x, y)) continue;
    const tile = map.index(x, y);
    if (seen.has(tile)) continue;
    seen.add(tile);
    let result: SceneryResult;
    if ('flowers' in brush) {
      const cost =
        brush.flowers && (w.grounds[tile] & FLOWER_BED) === 0 ? FLOWER_BED_COST_CENTS : 0;
      if (!w.editorMode && !map.canBuild(tile)) result = SceneryResult.NotOwned;
      else if (!isGrassSite(w, tile)) result = SceneryResult.Blocked;
      else if (!isFreeMoneyMode(w) && cost > 0 && cash < cost)
        result = SceneryResult.InsufficientFunds;
      else {
        result = SceneryResult.Ok;
        if (!isFreeMoneyMode(w)) cash -= cost;
      }
    } else {
      result =
        free > 0
          ? previewScenery(w, { x, y, item: brush.item, rotation: brush.rotation }, cash, () =>
              occupancy(tile),
            )
          : SceneryResult.Blocked;
      if (result === SceneryResult.Ok) {
        if (!isFreeMoneyMode(w)) cash -= SCENERY_BY_ID[brush.item].priceCents;
        free--;
      }
    }
    previews.push({ x, y, result });
  }
  return previews;
}

/** What one footpath piece in a previewed run would be, once the run is laid. */
export interface PathPiecePreview {
  result: PathResult;
  /** Base level of the piece; meaningful when `result` is Ok. */
  z: number;
  /** Direction the piece rises toward, or -1 for flat. */
  dir: number;
  queue: boolean;
  style: number;
  /** Edges (bit `1 << dir`) the piece joins to its neighbours once the whole run is laid. */
  edges: number;
  /** `QueueLink` bits for a queue piece: what its line connects to once the run is laid. */
  link: number;
}

/**
 * Previews `placePathRun` without changing the map: each piece is judged in order on a copy of the
 * map, with the cash the run would leave, and its final edges are read after the whole run.
 */
export function previewPathRun(w: World, placements: readonly PathPlacement[]): PathPiecePreview[] {
  const m = w.map.clone();
  let cash = w.economy.cash;
  const ignoreClearance = w.cheats.zeroClearance;
  const freeMoney = isFreeMoneyMode(w);
  const plans = withDragLinks(placements).map((p) => {
    const plan = planPathPlacement(m, p, ignoreClearance);
    if (plan.result !== PathResult.Ok) return plan;
    if (pathAboveCap(w, p, plan)) return { ...plan, result: PathResult.HeightLimit };
    if (!ignoreClearance && pathOccupancyBlocker(w, m, p, plan))
      return { ...plan, result: PathResult.Blocked };
    const cost = pathAlreadyPlaced(m, plan) ? 0 : PATH_COST_CENTS;
    if (!freeMoney && cash < cost) return { ...plan, result: PathResult.InsufficientFunds };
    placePathOutcome(m, p, ignoreClearance);
    if (!freeMoney) cash -= cost;
    return plan;
  });
  return plans.map((plan) => {
    if (plan.result !== PathResult.Ok) {
      return {
        result: plan.result,
        z: 0,
        dir: -1,
        queue: false,
        style: PathStyle.Tarmac,
        edges: 0,
        link: 0,
      };
    }
    const element = m.pathElement(plan.i, plan.z);
    return {
      result: PathResult.Ok,
      z: plan.z,
      dir: plan.dir,
      queue: (plan.flags & PathFlag.Queue) !== 0,
      style: plan.style,
      edges: element < 0 ? 0 : m.pathEdgesOf(element),
      link: queueLinks(m, plan.i),
    };
  });
}
