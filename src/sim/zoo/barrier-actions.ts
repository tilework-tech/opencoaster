import { barrierResearchId, zooResearchAvailable } from '../research/zoo-research';
import { Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { isFreeMoneyMode } from '../core/cheats';
import { charge } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { firstOccupancyBlocker, worldOccupancies } from '../map/occupancy';
import type { OccupancyVolume } from '../map/occupancy';
import { isRideOnlyScenery, isWallScenery } from '../map/scenery/catalog';
import { EDGE_CORNERS, ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { refreshRideQueueConnections } from '../rides/ride-commands';
import { exceedsHeightCap, heightCapDetail } from '../scenario/restrictions';
import { actionHandler, exhibitId, integer, isRecord, mapCoordinate, ZooResult } from './action';
import type { ZooActionResult } from './action';
import {
  BARRIER_CATALOG,
  BarrierId,
  barrierCondition,
  barrierDefinition,
  barrierIsGate,
  FULL_BARRIER_CONDITION,
  gateIsOpen,
  newBarrierData,
  withBarrierCondition,
  withGateState,
} from './barriers';
import type { BarrierDef } from './barriers';
import { readoptEnclosedAnimals } from './animal-system';
import { drainUncontainedTankWater } from './aquarium';
import { crossesCliff, refreshExhibits } from './exhibits';
import { SPECIES_BY_ID } from './species';

interface BarrierEdge {
  x: number;
  y: number;
  edge: number;
}

export type BarrierAction =
  | ({ type: 'placeBarrier'; barrierId: number } & BarrierEdge)
  | ({ type: 'removeBarrier' } & BarrierEdge)
  | ({ type: 'setGate'; gate: boolean; open: boolean; barrierId?: number } & BarrierEdge)
  | { type: 'renameExhibit'; exhibitId: number; name: string }
  | { type: 'repairExhibitBarriers'; exhibitId: number }
  | { type: 'deleteExhibit'; exhibitId: number };

function accepts(value: unknown): value is BarrierAction {
  if (!isRecord(value)) return false;
  if (value.type === 'renameExhibit') {
    return exhibitId(value.exhibitId) && typeof value.name === 'string' && value.name.length <= 64;
  }
  if (value.type === 'repairExhibitBarriers' || value.type === 'deleteExhibit') {
    return exhibitId(value.exhibitId);
  }
  if (!mapCoordinate(value.x) || !mapCoordinate(value.y) || !integer(value.edge, 0, 3)) {
    return false;
  }
  switch (value.type) {
    case 'placeBarrier':
      return integer(value.barrierId, 0, BARRIER_CATALOG.length - 1);
    case 'removeBarrier':
      return true;
    case 'setGate':
      return (
        typeof value.gate === 'boolean' &&
        typeof value.open === 'boolean' &&
        (value.gate || !value.open) &&
        (value.barrierId === undefined || integer(value.barrierId, 0, BARRIER_CATALOG.length - 1))
      );
    default:
      return false;
  }
}

interface ExistingBarrier {
  tile: number;
  element: number;
  edge: number;
}

export interface ExhibitPerimeterBarrier {
  readonly tile: number;
  readonly element: number;
  readonly edge: number;
  readonly data: number;
  readonly def: BarrierDef;
  readonly condition: number;
}

function findBarrier(map: TileMap, tile: number, edge: number): number {
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.Wall &&
      (map.elFlags[e] & 3) === edge &&
      barrierDefinition(map.elData[e])
    )
      return e;
  }
  return -1;
}

function existingBarrierAt(map: TileMap, tile: number, edge: number): ExistingBarrier | null {
  const element = findBarrier(map, tile, edge);
  if (element >= 0) return { tile, element, edge };
  const owner = map.neighbor(tile, edge);
  if (owner < 0) return null;
  const opposite = findBarrier(map, owner, edge ^ 2);
  return opposite < 0 ? null : { tile: owner, element: opposite, edge: edge ^ 2 };
}

function replaceableBarrierAt(
  map: TileMap,
  tile: number,
  edge: number,
  def: BarrierDef,
): { existing: ExistingBarrier; data: number; gate: boolean; open: boolean } | null {
  const existing = existingBarrierAt(map, tile, edge);
  if (!existing) return null;
  const data = map.elData[existing.element];
  const existingDef = barrierDefinition(data);
  if (!existingDef) return null;
  if (barrierCondition(data) > 0 && existingDef.id === def.id) return null;
  const gate = barrierIsGate(data) && !def.guestOnly && !def.walkThrough;
  return { existing, data, gate, open: gate && gateIsOpen(data) };
}

function addsClosedGate(action: Extract<BarrierAction, { type: 'setGate' }>): boolean {
  return action.gate && !action.open;
}

function gateEditResult(map: TileMap, tile: number, data: number, gate: boolean): ZooResult {
  if (!map.canBuild(tile)) return ZooResult.NotOwned;
  const def = barrierDefinition(data);
  return gate && (def?.guestOnly || def?.walkThrough) ? ZooResult.Invalid : ZooResult.Ok;
}

function walkThroughPredatorAtEdge(world: World, tile: number, edge: number): string | null {
  const { map, exhibits, animals } = world;
  const neighbor = map.neighbor(tile, edge);
  const exhibitA = exhibits.exhibitOf(tile);
  const exhibitB = neighbor >= 0 ? exhibits.exhibitOf(neighbor) : 0;
  if (exhibitA === 0 && exhibitB === 0) return null;
  const { cols, count } = animals;
  for (let slot = 0; slot < count; slot++) {
    const id = cols.exhibit[slot]!;
    if (id === 0 || (id !== exhibitA && id !== exhibitB)) continue;
    const species = SPECIES_BY_ID[cols.species[slot]!];
    if (species && !species.walkThroughSafe) return species.name;
  }
  return null;
}

function barrierRank(def: BarrierDef): number {
  return def.strength * 16 + (def.climbProof ? 8 : 0) + def.height;
}

const STANDALONE_GATE_FALLBACK_ORDER: readonly BarrierId[] = [
  BarrierId.Concrete,
  BarrierId.Electric,
  BarrierId.Glass,
  BarrierId.ChainLink,
  BarrierId.Wood,
];

function resolveStandaloneGateBarrierId(
  world: World,
  tile: number,
  edge: number,
  preferredId?: number,
): number {
  const { map } = world;
  let bestDef: BarrierDef | undefined;
  const consider = (def: BarrierDef | undefined) => {
    if (!def || def.guestOnly || def.walkThrough) return;
    if (!bestDef || barrierRank(def) > barrierRank(bestDef)) bestDef = def;
  };
  if (preferredId !== undefined && preferredId !== BarrierId.Wood) {
    const preferred = BARRIER_CATALOG[preferredId];
    if (
      preferred &&
      !preferred.guestOnly &&
      !preferred.walkThrough &&
      zooResearchAvailable(world.research, barrierResearchId(preferred.id))
    )
      consider(preferred);
  }
  const considerEdge = (candidateTile: number, candidateEdge: number) => {
    if (candidateTile < 0) return;
    const found = existingBarrierAt(map, candidateTile, candidateEdge);
    if (!found) return;
    const def = barrierDefinition(map.elData[found.element]);
    if (
      !def ||
      def.guestOnly ||
      def.walkThrough ||
      !zooResearchAvailable(world.research, barrierResearchId(def.id))
    )
      return;
    consider(def);
  };
  // Always inspect adjacent walls on the same run & corners so a Keeper Gate never silently weakens an enclosure.
  const leftTile = map.neighbor(tile, (edge + 3) & 3);
  const rightTile = map.neighbor(tile, (edge + 1) & 3);
  const oppositeTile = map.neighbor(tile, edge);
  const checks: readonly (readonly [number, number])[] = [
    [leftTile, edge],
    [rightTile, edge],
    [tile, (edge + 1) & 3],
    [tile, (edge + 3) & 3],
    [oppositeTile, (edge + 1) & 3],
    [oppositeTile, (edge + 3) & 3],
    [tile, edge ^ 2],
  ];
  for (const [candidateTile, candidateEdge] of checks) {
    considerEdge(candidateTile, candidateEdge);
  }
  if (bestDef) return bestDef.id;
  // Never default an isolated standalone Keeper Gate (e.g. on a sheer-cliff pit) to weak Wood
  // when stronger containment barriers are unlocked.
  for (const fallbackId of STANDALONE_GATE_FALLBACK_ORDER) {
    if (zooResearchAvailable(world.research, barrierResearchId(fallbackId))) return fallbackId;
  }
  return BarrierId.Wood;
}

function barrierLevels(map: TileMap, tile: number, edge: number, def: BarrierDef) {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  const h0 = map.cornerHeight(x, y, a);
  const h1 = map.cornerHeight(x, y, b);
  return { base: Math.min(h0, h1), clear: Math.max(h0, h1) + def.height };
}

function checkBarrierPlacement(
  world: World,
  tile: number,
  edge: number,
  def: BarrierDef,
  levels: { base: number; clear: number },
  cash = world.economy.cash,
  occupancy = () => worldOccupancies(world),
  replacing?: ExistingBarrier,
): ZooActionResult {
  const { map } = world;
  if (!zooResearchAvailable(world.research, barrierResearchId(def.id)))
    return { code: ZooResult.ResearchRequired };
  if (!map.canBuild(tile)) return { code: ZooResult.NotOwned };
  if (def.walkThrough) {
    const predator = walkThroughPredatorAtEdge(world, tile, edge);
    if (predator) {
      return {
        code: ZooResult.Invalid,
        detail: `Cannot place a Walk-Through Gate on an exhibit with ${predator}. Predators need solid barriers or elevated viewing bridges.`,
      };
    }
  }
  const { base, clear } = levels;
  if (exceedsHeightCap(world, tile, clear * Z_STEP))
    return { code: ZooResult.HeightLimit, detail: heightCapDetail(world) };
  if (!isFreeMoneyMode(world) && cash < def.cost) return { code: ZooResult.InsufficientFunds };

  if (!world.cheats.zeroClearance) {
    const volume: OccupancyVolume = {
      tileX: tile % map.width,
      tileY: Math.floor(tile / map.width),
      base: base * Z_STEP,
      clearance: clear * Z_STEP,
      kind: 'wall',
      zooPart: 'barrier',
      name: def.name,
      edgeMask: 1 << edge,
    };
    const neighbor = map.neighbor(tile, edge);
    if (neighbor >= 0 && map.wallOnEdge(neighbor, edge ^ 2, base, clear))
      return { code: ZooResult.Blocked };
    let volumes = occupancy();
    if (replacing) {
      const repX = replacing.tile % map.width;
      const repY = Math.floor(replacing.tile / map.width);
      const repBase = map.elBase[replacing.element] * Z_STEP;
      const repClear = map.elClear[replacing.element] * Z_STEP;
      const repMask = 1 << replacing.edge;
      let skipped = false;
      volumes = volumes.filter((v) => {
        if (
          !skipped &&
          v.kind === 'wall' &&
          v.tileX === repX &&
          v.tileY === repY &&
          v.edgeMask === repMask &&
          v.base === repBase &&
          v.clearance === repClear
        ) {
          skipped = true;
          return false;
        }
        return true;
      });
    }
    const blocker = firstOccupancyBlocker([volume], volumes);
    if (blocker) return { code: ZooResult.Blocked, detail: blocker.name };
  }
  return { code: ZooResult.Ok };
}

function placeBarrier(
  world: World,
  tile: number,
  edge: number,
  def: BarrierDef,
  gate = false,
  open = false,
): ZooActionResult {
  const { map } = world;
  const replacement = !gate ? replaceableBarrierAt(map, tile, edge, def) : null;
  const targetTile = replacement ? replacement.existing.tile : tile;
  const targetEdge = replacement ? replacement.existing.edge : edge;
  const targetGate = replacement ? replacement.gate : gate;
  const targetOpen = replacement ? replacement.open : open;
  const levels = barrierLevels(map, targetTile, targetEdge, def);
  const result = checkBarrierPlacement(
    world,
    targetTile,
    targetEdge,
    def,
    levels,
    world.economy.cash,
    () => worldOccupancies(world),
    replacement?.existing,
  );
  if (result.code !== ZooResult.Ok) return result;
  if (replacement) map.removeElement(replacement.existing.tile, replacement.existing.element);
  const { base, clear } = levels;
  const element = map.addElement(
    targetTile,
    ElementType.Wall,
    base,
    clear,
    targetEdge | (map.slope[targetTile] << 2),
    newBarrierData(def.id, targetGate, targetOpen),
  );
  if (element < 0) return { code: ZooResult.Blocked };
  charge(world, LedgerCategory.Landscaping, def.cost);
  return { code: ZooResult.Ok };
}

function hasWallSceneryOnEdge(map: TileMap, tile: number, edge: number): boolean {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  const high = Math.max(map.cornerHeight(x, y, a), map.cornerHeight(x, y, b));
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if ((map.elFlags[e] & 3) !== edge || map.elClear[e] <= high) continue;
    const data = map.elData[e];
    if (
      map.elType[e] === ElementType.SmallScenery &&
      map.elBase[e] <= high &&
      isWallScenery(data) &&
      !isRideOnlyScenery(data)
    )
      return true;
  }
  return false;
}

function findContainmentCatalogBarrier(map: TileMap, tile: number, edge: number): number {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  const low = Math.min(map.cornerHeight(x, y, a), map.cornerHeight(x, y, b));
  const high = Math.max(map.cornerHeight(x, y, a), map.cornerHeight(x, y, b));
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (map.elType[e] !== ElementType.Wall || (map.elFlags[e] & 3) !== edge) continue;
    if (map.elBase[e] > low || map.elClear[e] <= high) continue;
    const def = barrierDefinition(map.elData[e]);
    if (def && !def.guestOnly) return e;
  }
  return -1;
}

const MAX_OPEN_PERIMETER_SCAN = 2048;

/** Collects all unique containment catalog barriers on an exhibit's perimeter, including broken/open ones. */
export function collectExhibitPerimeterBarriers(
  world: World,
  id: number,
): ExhibitPerimeterBarrier[] {
  const { map, exhibits } = world;
  const found = new Map<number, ExhibitPerimeterBarrier>();
  const record = (ownerTile: number, element: number, ownerEdge: number) => {
    if (found.has(element)) return;
    const data = map.elData[element];
    const def = barrierDefinition(data);
    if (!def || def.guestOnly) return;
    found.set(element, {
      tile: ownerTile,
      element,
      edge: ownerEdge,
      data,
      def,
      condition: barrierCondition(data),
    });
  };

  const tiles = exhibits.tiles?.(id);
  if (tiles && tiles.length > 0) {
    for (const tile of tiles) {
      for (let edge = 0; edge < 4; edge++) {
        const outside = map.neighbor(tile, edge);
        if (
          outside >= 0 &&
          (exhibits.exhibitOf(outside) === id || crossesCliff(map, tile, outside, edge))
        )
          continue;
        const insideEl = findContainmentCatalogBarrier(map, tile, edge);
        if (insideEl >= 0) record(tile, insideEl, edge);
        if (outside >= 0) {
          const outsideEl = findContainmentCatalogBarrier(map, outside, edge ^ 2);
          if (outsideEl >= 0) record(outside, outsideEl, edge ^ 2);
        }
      }
    }
    return [...found.values()];
  }

  // Open exhibit: flood from its anchor tile treating all containment catalog barriers (even broken/open) as walls.
  const anchor = world.exhibitMetadata.get(id)?.anchorTile;
  if (anchor === undefined || anchor < 0 || anchor >= map.heights.length) return [];
  if (exhibits.exhibitOf(anchor) !== 0) return [];
  const visited = new Set<number>([anchor]);
  const queue = [anchor];
  let spilled = false;
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i]!;
    for (let edge = 0; edge < 4; edge++) {
      const neighbor = map.neighbor(tile, edge);
      const insideEl = findContainmentCatalogBarrier(map, tile, edge);
      const outsideEl = neighbor >= 0 ? findContainmentCatalogBarrier(map, neighbor, edge ^ 2) : -1;
      if (insideEl >= 0 || outsideEl >= 0) {
        if (insideEl >= 0) record(tile, insideEl, edge);
        if (outsideEl >= 0) record(neighbor, outsideEl, edge ^ 2);
        continue;
      }
      if (neighbor < 0) {
        spilled = true;
        continue;
      }
      if (
        crossesCliff(map, tile, neighbor, edge) ||
        hasWallSceneryOnEdge(map, tile, edge) ||
        hasWallSceneryOnEdge(map, neighbor, edge ^ 2)
      )
        continue;
      if (exhibits.exhibitOf(neighbor) !== 0 || map.isWalkable(neighbor)) continue;
      if (visited.has(neighbor)) continue;
      if (visited.size >= MAX_OPEN_PERIMETER_SCAN) {
        spilled = true;
        continue;
      }
      visited.add(neighbor);
      queue.push(neighbor);
    }
  }
  if (!spilled) return [...found.values()];
  // If a wall segment was physically removed (not just broken), never touch walls owned by other closed exhibits.
  return [...found.values()].filter(({ tile, edge }) => {
    if (exhibits.exhibitOf(tile) !== 0) return false;
    const other = map.neighbor(tile, edge);
    return other < 0 || exhibits.exhibitOf(other) === 0;
  });
}

/** Fair fractional repair cost in cents for a single worn or broken barrier segment. */
export function barrierRepairCost(def: BarrierDef, condition: number): number {
  if (condition >= FULL_BARRIER_CONDITION) return 0;
  const missing = FULL_BARRIER_CONDITION - Math.max(0, condition);
  return Math.max(100, Math.round((def.cost * 0.5 * missing) / FULL_BARRIER_CONDITION));
}

function repairExhibitBarriers(world: World, id: number): ZooActionResult {
  const metadata = world.exhibitMetadata.get(id);
  if (!metadata || metadata.anchorTile === undefined) {
    return {
      code: ZooResult.NotFound,
      detail: 'Open a current exhibit to repair its barriers.',
    };
  }
  const damaged = collectExhibitPerimeterBarriers(world, id).filter(
    ({ condition }) => condition < FULL_BARRIER_CONDITION,
  );
  if (damaged.length === 0) {
    return {
      code: ZooResult.NotFound,
      detail: 'All perimeter barriers on this exhibit are already at full condition.',
    };
  }
  let totalCost = 0;
  for (const segment of damaged) {
    if (!world.map.canBuild(segment.tile)) return { code: ZooResult.NotOwned };
    totalCost += barrierRepairCost(segment.def, segment.condition);
  }
  if (!isFreeMoneyMode(world) && world.economy.cash < totalCost) {
    return {
      code: ZooResult.InsufficientFunds,
      detail: 'Insufficient park funds to repair all damaged barriers.',
    };
  }
  for (const segment of damaged) {
    world.map.setBarrierData(
      segment.tile,
      segment.element,
      withBarrierCondition(segment.data, FULL_BARRIER_CONDITION),
    );
  }
  charge(world, LedgerCategory.Landscaping, totalCost);
  refreshExhibits(world);
  readoptEnclosedAnimals(world);
  refreshRideQueueConnections(world);
  return { code: ZooResult.Ok, subject: id };
}

function deleteExhibit(world: World, id: number): ZooActionResult {
  const metadata = world.exhibitMetadata.get(id);
  if (!metadata || metadata.anchorTile === undefined) {
    return {
      code: ZooResult.NotFound,
      detail: 'Exhibit not found.',
    };
  }
  if (world.exhibits.isOpen?.(id) !== true) {
    return {
      code: ZooResult.Invalid,
      detail: 'Remove at least one barrier to open the exhibit before deleting it.',
    };
  }
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] === id || cols.escapeExhibit[slot] === id) {
      return {
        code: ZooResult.Invalid,
        detail: 'Recapture or rehome all animals linked to this exhibit before deleting it.',
      };
    }
  }
  world.exhibitMetadata.delete(id);
  for (const [staffId, exhibits] of world.keepers.assignments) {
    const next = exhibits.filter((entry) => entry !== id);
    if (next.length === 0) world.keepers.assignments.delete(staffId);
    else if (next.length !== exhibits.length) world.keepers.assignments.set(staffId, next);
  }
  for (const [staffId, visit] of world.keepers.visits) {
    if (visit.exhibitId === id) world.keepers.visits.delete(staffId);
  }
  world.keepers.waste.delete(id);
  world.keepers.healthChecks.delete(id);
  refreshExhibits(world);
  return { code: ZooResult.Ok, subject: id };
}

export const barrierActions = actionHandler(accepts, (world: World, action): ZooActionResult => {
  if (action.type === 'renameExhibit') {
    const metadata = world.exhibitMetadata.get(action.exhibitId);
    if (!metadata || metadata.anchorTile === undefined) {
      return {
        code: ZooResult.NotFound,
        detail: 'Open a current exhibit from Zoo tools to rename it.',
      };
    }
    const name = action.name.replace(/\p{Cc}/gu, ' ').trim();
    if (name) metadata.name = name;
    else delete metadata.name;
    return { code: ZooResult.Ok, subject: action.exhibitId };
  }
  if (action.type === 'repairExhibitBarriers') {
    return repairExhibitBarriers(world, action.exhibitId);
  }
  if (action.type === 'deleteExhibit') {
    return deleteExhibit(world, action.exhibitId);
  }

  const { map } = world;
  const { x, y, edge } = action;
  if (!map.inBounds(x, y)) return { code: ZooResult.Invalid };
  const tile = map.index(x, y);
  if (action.type === 'placeBarrier')
    return placeBarrier(world, tile, edge, BARRIER_CATALOG[action.barrierId]);

  const existing = existingBarrierAt(map, tile, edge);
  if (!existing && action.type === 'setGate' && addsClosedGate(action)) {
    const gateBarrierId = resolveStandaloneGateBarrierId(world, tile, edge, action.barrierId);
    return placeBarrier(world, tile, edge, BARRIER_CATALOG[gateBarrierId], true, false);
  }
  if (
    !existing ||
    (action.type === 'setGate' && !action.gate && !barrierIsGate(map.elData[existing.element]))
  ) {
    const detail =
      action.type === 'removeBarrier'
        ? 'Select the tile edge with the existing barrier you want to remove.'
        : action.open
          ? 'Add a closed keeper gate first, then select its edge to open it.'
          : 'Select the tile edge with the existing keeper gate you want to remove.';
    return { code: ZooResult.NotFound, detail };
  }
  const { tile: owner, element } = existing;
  const data = map.elData[element];
  const result = gateEditResult(map, owner, data, action.type === 'setGate' && action.gate);
  if (result !== ZooResult.Ok) return { code: result };

  if (action.type === 'removeBarrier') {
    const wasWatertight = barrierDefinition(data)?.watertight === true;
    const ownerEdge = map.elFlags[element]! & 3;
    map.removeElement(owner, element);
    if (wasWatertight) {
      const seeds = [owner];
      const opp = map.neighbor(owner, ownerEdge);
      if (opp >= 0) seeds.push(opp);
      drainUncontainedTankWater(world, seeds);
    }
  } else map.setBarrierData(owner, element, withGateState(data, action.gate, action.open));
  return { code: ZooResult.Ok };
});

/** Describes the resulting wall and checks the same rules as the Zoo construction command. */
export function previewZooWall(
  world: World,
  action: Extract<BarrierAction, { type: 'placeBarrier' | 'setGate' }>,
  cash: number,
  occupancy: () => OccupancyVolume[],
) {
  const { map } = world;
  const { x, y, edge } = action;
  if (!world.scenario.zoo?.enabled || !map.inBounds(x, y)) return null;
  const tile = map.index(x, y);
  if (action.type === 'setGate') {
    const existing = existingBarrierAt(map, tile, edge);
    if (existing) {
      const data = map.elData[existing.element];
      return {
        x: existing.tile % map.width,
        y: Math.floor(existing.tile / map.width),
        edge: existing.edge,
        base: map.elBase[existing.element],
        item: -1 - withGateState(data, action.gate, action.open),
        valid:
          (action.gate || barrierIsGate(data)) &&
          gateEditResult(map, existing.tile, data, action.gate) === ZooResult.Ok,
        cost: 0,
        addsElement: false,
      };
    }
    if (!action.gate) return null;
    const gateBarrierId = resolveStandaloneGateBarrierId(world, tile, edge, action.barrierId);
    const def = BARRIER_CATALOG[gateBarrierId];
    if (!def) return null;
    const levels = barrierLevels(map, tile, edge, def);
    return {
      x,
      y,
      edge,
      base: levels.base,
      item: -1 - newBarrierData(def.id, true, action.open),
      valid:
        addsClosedGate(action) &&
        checkBarrierPlacement(world, tile, edge, def, levels, cash, occupancy).code ===
          ZooResult.Ok,
      cost: def.cost,
      addsElement: true,
    };
  }
  const def = BARRIER_CATALOG[action.barrierId];
  if (!def) return null;
  const replacement = replaceableBarrierAt(map, tile, edge, def);
  const targetTile = replacement ? replacement.existing.tile : tile;
  const targetEdge = replacement ? replacement.existing.edge : edge;
  const levels = barrierLevels(map, targetTile, targetEdge, def);
  return {
    x: targetTile % map.width,
    y: Math.floor(targetTile / map.width),
    edge: targetEdge,
    base: levels.base,
    item: -1 - newBarrierData(def.id, replacement?.gate ?? false, replacement?.open ?? false),
    valid:
      checkBarrierPlacement(
        world,
        targetTile,
        targetEdge,
        def,
        levels,
        cash,
        occupancy,
        replacement?.existing,
      ).code === ZooResult.Ok,
    cost: def.cost,
    addsElement: !replacement,
  };
}
