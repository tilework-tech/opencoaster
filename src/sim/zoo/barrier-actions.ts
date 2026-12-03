import { actionHandler, exhibitId, integer, isRecord, mapCoordinate, ZooResult } from './action';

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
      return integer(value.barrierId, 0, 255);
    case 'removeBarrier':
      return true;
    case 'setGate':
      return typeof value.gate === 'boolean' && typeof value.open === 'boolean';
    default:
      return false;
  }
}

export const barrierActions = actionHandler(accepts, () => ({ code: ZooResult.NotImplemented }));
