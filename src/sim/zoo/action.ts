import type { World } from '../core/world';

export enum ZooResult {
  Ok,
  Disabled,
  NotImplemented,
  PaintRefused,
  NotFound,
  Invalid,
  NotOwned,
  Blocked,
  InsufficientFunds,
  HeightLimit,
  InvalidExhibit,
  InvalidKeeper,
  // Animal commands use codes 16–23 and 25–26.
  ResearchRequired = 24,
}

export interface ZooActionResult {
  code: number;
  subject?: number;
  detail?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export const mapCoordinate = (value: unknown) => integer(value, 0, 511);
export const exhibitId = (value: unknown) => integer(value, 1, 0xffff);

/** A workstream owns validation and application of its own actions. */
export function actionHandler<Action>(
  accepts: (value: unknown) => value is Action,
  apply: (world: World, action: Action) => ZooActionResult,
) {
  return {
    accepts,
    apply: (world: World, value: unknown) => (accepts(value) ? apply(world, value) : undefined),
  };
}
