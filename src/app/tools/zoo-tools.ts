import { MAX_EDIT_SIZE } from '../../sim/map/land';
import { BARRIER_CATALOG } from '../../sim/zoo/barriers';
import type { BarrierAction } from '../../sim/zoo/barrier-actions';
import type { HabitatAction } from '../../sim/zoo/habitat-actions';
import type { Tile } from './path/run';

export type ZooTool = 'zoo-barrier' | 'zoo-gate' | 'zoo-biome';

export function isZooTool(tool: string): tool is ZooTool {
  return tool === 'zoo-barrier' || tool === 'zoo-gate' || tool === 'zoo-biome';
}

export interface ZooToolSettings {
  barrierId: number | null;
  gate: 'closed' | 'open' | 'remove';
  material: number;
  removeBarrier: boolean;
}

export function barrierAction(
  tile: Tile,
  edge: number,
  settings: ZooToolSettings,
  alternate: boolean,
): Extract<BarrierAction, { type: 'placeBarrier' | 'removeBarrier' }> | null {
  if (settings.removeBarrier || alternate) return { type: 'removeBarrier', ...tile, edge };
  if (settings.barrierId === null) return null;
  return { type: 'placeBarrier', ...tile, edge, barrierId: settings.barrierId };
}

export function gateAction(
  tile: Tile,
  edge: number,
  gate: ZooToolSettings['gate'],
  barrierId?: number | null,
): Extract<BarrierAction, { type: 'setGate' }> {
  const usable =
    barrierId !== undefined &&
    barrierId !== null &&
    BARRIER_CATALOG[barrierId] &&
    !BARRIER_CATALOG[barrierId].guestOnly;
  return {
    type: 'setGate',
    ...tile,
    edge,
    gate: gate !== 'remove',
    open: gate === 'open',
    ...(usable ? { barrierId } : {}),
  };
}

export function biomeAction(start: Tile, end: Tile, material: number): HabitatAction {
  const withinBrush = (from: number, to: number) =>
    Math.min(from + MAX_EDIT_SIZE - 1, Math.max(from - MAX_EDIT_SIZE + 1, to));
  return {
    type: 'paintBiome',
    x0: start.x,
    y0: start.y,
    x1: withinBrush(start.x, end.x),
    y1: withinBrush(start.y, end.y),
    material,
  };
}
