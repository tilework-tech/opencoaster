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

function placeBarrier(
  world: World,
  tile: number,
  edge: number,
  def: BarrierDef,
  gate = false,
  open = false,
): ZooActionResult {
  const { map } = world;
  if (!zooResearchAvailable(world.research, barrierResearchId(def.id)))
    return { code: ZooResult.ResearchRequired };
  if (!map.canBuild(tile)) return { code: ZooResult.NotOwned };
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  const h0 = map.cornerHeight(x, y, a);
  const h1 = map.cornerHeight(x, y, b);
  const base = Math.min(h0, h1);
  const clear = Math.max(h0, h1) + def.height;
  if (exceedsHeightCap(world, tile, clear * Z_STEP))
    return { code: ZooResult.HeightLimit, detail: heightCapDetail(world) };
  if (world.economy.cash < def.cost) return { code: ZooResult.InsufficientFunds };

  const volume: OccupancyVolume = {
    tileX: x,
    tileY: y,
    base: base * Z_STEP,
    clearance: clear * Z_STEP,
    kind: 'wall',
    name: def.name,
    edgeMask: 1 << edge,
  };
  const neighbor = map.neighbor(tile, edge);
  if (neighbor >= 0 && map.wallOnEdge(neighbor, edge ^ 2, base, clear))
    return { code: ZooResult.Blocked };
  const blocker = firstOccupancyBlocker([volume], worldOccupancies(world));
  if (blocker) return { code: ZooResult.Blocked, detail: blocker.name };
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

  let owner = tile;
  let element = findBarrier(map, owner, edge);
  if (element < 0) {
    owner = map.neighbor(tile, edge);
    if (owner >= 0) element = findBarrier(map, owner, edge ^ 2);
  }
  const addingGate = action.type === 'setGate' && action.gate && !action.open;
  if (element < 0 && addingGate)
    return placeBarrier(world, tile, edge, BARRIER_CATALOG[BarrierId.Wood], true, false);
  if (
    element < 0 ||
    (action.type === 'setGate' && !action.gate && !barrierIsGate(map.elData[element]))
  ) {
    const detail =
      action.type === 'removeBarrier'
        ? 'Select the tile edge with the existing barrier you want to remove.'
        : action.open
          ? 'Add a closed keeper gate first, then select its edge to open it.'
          : 'Select the tile edge with the existing keeper gate you want to remove.';
    return { code: ZooResult.NotFound, detail };
  }
  if (!map.canBuild(owner)) return { code: ZooResult.NotOwned };

  if (action.type === 'removeBarrier') {
    map.removeElement(owner, element);
  } else {
    const data = map.elData[element];
    if (action.gate && barrierDefinition(data)?.guestOnly) return { code: ZooResult.Invalid };
    map.setBarrierData(owner, element, withGateState(data, action.gate, action.open));
  }
  return { code: ZooResult.Ok };
});
