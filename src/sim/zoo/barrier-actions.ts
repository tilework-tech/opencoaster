import { barrierResearchId, zooResearchAvailable } from '../research/zoo-research';
import { Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { charge } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { firstOccupancyBlocker, worldOccupancies } from '../map/occupancy';
import type { OccupancyVolume } from '../map/occupancy';
import { EDGE_CORNERS, ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { exceedsHeightCap, heightCapDetail } from '../scenario/restrictions';
import { actionHandler, exhibitId, integer, isRecord, mapCoordinate, ZooResult } from './action';
import type { ZooActionResult } from './action';
import {
  BARRIER_CATALOG,
  BarrierId,
  barrierDefinition,
  barrierIsGate,
  newBarrierData,
  withGateState,
} from './barriers';
import type { BarrierDef } from './barriers';

interface BarrierEdge {
  x: number;
  y: number;
  edge: number;
}

export type BarrierAction =
  | ({ type: 'placeBarrier'; barrierId: number } & BarrierEdge)
  | ({ type: 'removeBarrier' } & BarrierEdge)
  | ({ type: 'setGate'; gate: boolean; open: boolean } & BarrierEdge)
  | { type: 'renameExhibit'; exhibitId: number; name: string };

function accepts(value: unknown): value is BarrierAction {
  if (!isRecord(value)) return false;
  if (value.type === 'renameExhibit') {
    return exhibitId(value.exhibitId) && typeof value.name === 'string' && value.name.length <= 64;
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
        (value.gate || !value.open)
      );
    default:
      return false;
  }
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

function existingBarrierAt(map: TileMap, tile: number, edge: number) {
  const element = findBarrier(map, tile, edge);
  if (element >= 0) return { tile, element, edge };
  const owner = map.neighbor(tile, edge);
  if (owner < 0) return null;
  const opposite = findBarrier(map, owner, edge ^ 2);
  return opposite < 0 ? null : { tile: owner, element: opposite, edge: edge ^ 2 };
}

function addsClosedGate(action: Extract<BarrierAction, { type: 'setGate' }>): boolean {
  return action.gate && !action.open;
}

function gateEditResult(map: TileMap, tile: number, data: number, gate: boolean): ZooResult {
  if (!map.canBuild(tile)) return ZooResult.NotOwned;
  return gate && barrierDefinition(data)?.guestOnly ? ZooResult.Invalid : ZooResult.Ok;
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
): ZooActionResult {
  const { map } = world;
  if (!zooResearchAvailable(world.research, barrierResearchId(def.id)))
    return { code: ZooResult.ResearchRequired };
  if (!map.canBuild(tile)) return { code: ZooResult.NotOwned };
  const { base, clear } = levels;
  if (exceedsHeightCap(world, tile, clear * Z_STEP))
    return { code: ZooResult.HeightLimit, detail: heightCapDetail(world) };
  if (cash < def.cost) return { code: ZooResult.InsufficientFunds };

  const volume: OccupancyVolume = {
    tileX: tile % map.width,
    tileY: Math.floor(tile / map.width),
    base: base * Z_STEP,
    clearance: clear * Z_STEP,
    kind: 'wall',
    name: def.name,
    edgeMask: 1 << edge,
  };
  const neighbor = map.neighbor(tile, edge);
  if (neighbor >= 0 && map.wallOnEdge(neighbor, edge ^ 2, base, clear))
    return { code: ZooResult.Blocked };
  const blocker = firstOccupancyBlocker([volume], occupancy());
  if (blocker) return { code: ZooResult.Blocked, detail: blocker.name };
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
  const levels = barrierLevels(map, tile, edge, def);
  const result = checkBarrierPlacement(world, tile, edge, def, levels);
  if (result.code !== ZooResult.Ok) return result;
  const { base, clear } = levels;
  const element = map.addElement(
    tile,
    ElementType.Wall,
    base,
    clear,
    edge | (map.slope[tile] << 2),
    newBarrierData(def.id, gate, open),
  );
  if (element < 0) return { code: ZooResult.Blocked };
  charge(world, LedgerCategory.Landscaping, def.cost);
  return { code: ZooResult.Ok };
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

  const { map } = world;
  const { x, y, edge } = action;
  if (!map.inBounds(x, y)) return { code: ZooResult.Invalid };
  const tile = map.index(x, y);
  if (action.type === 'placeBarrier')
    return placeBarrier(world, tile, edge, BARRIER_CATALOG[action.barrierId]);

  const existing = existingBarrierAt(map, tile, edge);
  if (!existing && action.type === 'setGate' && addsClosedGate(action))
    return placeBarrier(world, tile, edge, BARRIER_CATALOG[BarrierId.Wood], true, false);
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

  if (action.type === 'removeBarrier') map.removeElement(owner, element);
  else map.setBarrierData(owner, element, withGateState(data, action.gate, action.open));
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
  }
  const def = BARRIER_CATALOG[action.type === 'placeBarrier' ? action.barrierId : BarrierId.Wood];
  if (!def) return null;
  const levels = barrierLevels(map, tile, edge, def);
  const gate = action.type === 'setGate';
  return {
    x,
    y,
    edge,
    base: levels.base,
    item: -1 - newBarrierData(def.id, gate, gate && action.open),
    valid:
      (action.type === 'placeBarrier' || addsClosedGate(action)) &&
      checkBarrierPlacement(world, tile, edge, def, levels, cash, occupancy).code === ZooResult.Ok,
    cost: def.cost,
    addsElement: true,
  };
}
