import type { World } from '../core/world';
import { canPaintLandAppearance, MAX_EDIT_SIZE } from '../map/land';
import { applyLand, LandAction, LandResult } from '../map/land-tool';
import { actionHandler, integer, isRecord, mapCoordinate, ZooResult } from './action';
import type { ZooActionResult } from './action';

export interface HabitatAction {
  type: 'paintBiome';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  material: number;
  edge?: number;
}

function accepts(value: unknown): value is HabitatAction {
  return (
    isRecord(value) &&
    value.type === 'paintBiome' &&
    mapCoordinate(value.x0) &&
    mapCoordinate(value.y0) &&
    mapCoordinate(value.x1) &&
    mapCoordinate(value.y1) &&
    Math.abs(value.x0 - value.x1) < MAX_EDIT_SIZE &&
    Math.abs(value.y0 - value.y1) < MAX_EDIT_SIZE &&
    integer(value.material, 0, 255) &&
    (value.edge === undefined || integer(value.edge, 0, 3)) &&
    canPaintLandAppearance(value.material, value.edge)
  );
}

function paintBiome(world: World, action: HabitatAction): ZooActionResult {
  const { x0, y0, x1, y1, material, edge } = action;
  const plan = applyLand(world, {
    action: LandAction.Paint,
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x0 - x1) + 1,
    height: Math.abs(y0 - y1) + 1,
    material,
    edge,
  });
  if (plan.result === LandResult.Ok || plan.result === LandResult.NoChange)
    return { code: ZooResult.Ok };
  return { code: ZooResult.PaintRefused, subject: plan.subject };
}

export const habitatActions = actionHandler(accepts, paintBiome);
