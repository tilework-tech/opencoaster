import type { World } from '../core/world';
import { canPaintLandAppearance, MAX_EDIT_SIZE } from '../map/land';
import { applyLand, LandAction, LandResult, type LandEdit } from '../map/land-tool';
import { terrainAppearance, terrainMaterial } from '../map/styles';
import { RESTRICTION_REFUSALS } from '../scenario/restrictions';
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

export function biomeLandEdit({ x0, y0, x1, y1, material, edge }: HabitatAction): LandEdit {
  return {
    action: LandAction.Paint,
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x0 - x1) + 1,
    height: Math.abs(y0 - y1) + 1,
    material,
    edge,
  };
}

export function biomeMaterialLabel(material: number): string {
  return terrainMaterial(terrainAppearance(material, 0)).label;
}

export function biomePaintRefusal(result: Exclude<LandResult, LandResult.Ok>): string {
  switch (result) {
    case LandResult.NoChange:
      return 'This area already uses that biome material.';
    case LandResult.NotOwned:
      return 'Part of this brush area is on land not owned by the park.';
    case LandResult.OutOfBounds:
      return 'Part of this brush area is outside the park map.';
    case LandResult.LandscapingForbidden:
      return RESTRICTION_REFUSALS.landscaping;
    default:
      return 'The biome brush could not paint that area.';
  }
}

function paintBiome(world: World, action: HabitatAction): ZooActionResult {
  const plan = applyLand(world, biomeLandEdit(action));
  if (plan.result === LandResult.Ok) {
    const count = plan.tiles.length;
    return {
      code: ZooResult.Ok,
      detail: `Painted ${count} ${count === 1 ? 'tile' : 'tiles'} with ${biomeMaterialLabel(action.material)}.`,
    };
  }
  return {
    code: plan.result === LandResult.NoChange ? ZooResult.Ok : ZooResult.PaintRefused,
    subject: plan.subject,
    detail: biomePaintRefusal(plan.result),
  };
}

export const habitatActions = actionHandler(accepts, paintBiome);
