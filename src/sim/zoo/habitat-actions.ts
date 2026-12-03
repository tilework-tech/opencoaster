import { actionHandler, integer, isRecord, mapCoordinate, ZooResult } from './action';

export interface HabitatAction {
  type: 'paintBiome';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  material: number;
}

function accepts(value: unknown): value is HabitatAction {
  return (
    isRecord(value) &&
    value.type === 'paintBiome' &&
    [value.x0, value.y0, value.x1, value.y1].every(mapCoordinate) &&
    integer(value.material, 0, 255)
  );
}

export const habitatActions = actionHandler(accepts, () => ({ code: ZooResult.NotImplemented }));
