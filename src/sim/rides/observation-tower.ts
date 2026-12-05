import { LIFT_RISE_LEVELS } from '../track/pieces/water-transport';
import { RideMode } from './ride-modes';
import { RidePhase } from './ride-store';
import { RideType } from './ride-types/ids';

/** Height levels of towers generated before heights were chosen; these keep their appearance. */
export const DEFAULT_TOWER_HEIGHT = 11;
export const MIN_TOWER_HEIGHT = 8;
export const MAX_TOWER_HEIGHT = 64;
/** Cost of each tower section above or below the default height, in cents. */
export const TOWER_SECTION_COST = 1_800;
/** Share of a section's cost returned when it is removed, in percent. */
export const TOWER_SECTION_REFUND_PERCENT = 70;
/** Ticks the cabin takes per land level in either direction (about 1 level/s at 1x, 40 ticks/s). */
export const TOWER_TRAVEL_TICKS_PER_LEVEL = 39;
/** Ticks the cabin holds at the top so riders can look around. */
export const TOWER_VIEW_TICKS = 160;
/** Boarding and unloading dwell at the station. */
export const TOWER_LOAD_TICKS = 120;
export const TOWER_UNLOAD_TICKS = 120;
/** Values a tower saved before heights existed was created with. */
export const LEGACY_TOWER_LOAD_TICKS = 80;

/** Drop-tower height bounds and pricing (legacy drop towers were fixed at 14 levels). */
export const DEFAULT_DROP_TOWER_HEIGHT = 14;
export const MIN_DROP_TOWER_HEIGHT = 8;
export const MAX_DROP_TOWER_HEIGHT = 64;
export const LAUNCHED_FREEFALL_SECTION_COST = 2_500;
export const ROTO_DROP_SECTION_COST = 2_600;
export const LAUNCHED_FREEFALL_REST_LEVEL = 0.75;
export const ROTO_DROP_REST_LEVEL = 0.85;
const DROP_TOWER_TOP_CLEARANCE = 3.5;
const DROP_TOWER_RETURN_TICKS_PER_LEVEL = 24;

/** Terrace Lift vertical rise bounds and pricing (legacy lifts were fixed at LIFT_RISE_LEVELS). */
export const DEFAULT_LIFT_RISE_LEVELS = LIFT_RISE_LEVELS;
export const MIN_LIFT_RISE_LEVELS = 2;
export const MAX_LIFT_RISE_LEVELS = 32;
export const LIFT_SECTION_COST = 1_500;

/** Height of the cabin floor at the station, in levels above the tower base. */
export const TOWER_CABIN_REST_LEVEL = 0.5;
/** Gap between the top of the cabin's travel and the top of the tower, in levels. */
const CABIN_TOP_CLEARANCE = 4;
const MILLI = 1_000;

export const TOWER_CABIN_REST_MILLI = TOWER_CABIN_REST_LEVEL * MILLI;
export const LAUNCHED_FREEFALL_REST_MILLI = LAUNCHED_FREEFALL_REST_LEVEL * MILLI;
export const ROTO_DROP_REST_MILLI = ROTO_DROP_REST_LEVEL * MILLI;

export type ObservationTowerPart = 'base' | 'shaft' | 'top' | 'cabin';
export type ModularTowerPart = ObservationTowerPart;

export interface VariableHeightSpec {
  minHeight: number;
  maxHeight: number;
  defaultHeight: number;
  legacyHeight: number;
  sectionCost: number;
  refundPercent: number;
  label: string;
}

const VARIABLE_HEIGHT_SPECS: Partial<Record<RideType, VariableHeightSpec>> = {
  [RideType.ObservationTower]: {
    minHeight: MIN_TOWER_HEIGHT,
    maxHeight: MAX_TOWER_HEIGHT,
    defaultHeight: DEFAULT_TOWER_HEIGHT,
    legacyHeight: DEFAULT_TOWER_HEIGHT,
    sectionCost: TOWER_SECTION_COST,
    refundPercent: TOWER_SECTION_REFUND_PERCENT,
    label: 'Tower height',
  },
  [RideType.LaunchedFreefall]: {
    minHeight: MIN_DROP_TOWER_HEIGHT,
    maxHeight: MAX_DROP_TOWER_HEIGHT,
    defaultHeight: DEFAULT_DROP_TOWER_HEIGHT,
    legacyHeight: DEFAULT_DROP_TOWER_HEIGHT,
    sectionCost: LAUNCHED_FREEFALL_SECTION_COST,
    refundPercent: TOWER_SECTION_REFUND_PERCENT,
    label: 'Tower height',
  },
  [RideType.RotoDrop]: {
    minHeight: MIN_DROP_TOWER_HEIGHT,
    maxHeight: MAX_DROP_TOWER_HEIGHT,
    defaultHeight: DEFAULT_DROP_TOWER_HEIGHT,
    legacyHeight: DEFAULT_DROP_TOWER_HEIGHT,
    sectionCost: ROTO_DROP_SECTION_COST,
    refundPercent: TOWER_SECTION_REFUND_PERCENT,
    label: 'Tower height',
  },
  [RideType.TerraceLift]: {
    minHeight: MIN_LIFT_RISE_LEVELS,
    maxHeight: MAX_LIFT_RISE_LEVELS,
    defaultHeight: DEFAULT_LIFT_RISE_LEVELS,
    legacyHeight: DEFAULT_LIFT_RISE_LEVELS,
    sectionCost: LIFT_SECTION_COST,
    refundPercent: TOWER_SECTION_REFUND_PERCENT,
    label: 'Lift rise',
  },
};

export function variableHeightSpec(type: RideType): VariableHeightSpec | undefined {
  return VARIABLE_HEIGHT_SPECS[type];
}

export function isVariableHeightRide(type: RideType): boolean {
  return VARIABLE_HEIGHT_SPECS[type] !== undefined;
}

/** True for vertical flat-ride towers rendered from modular base/shaft/top/cabin parts. */
export function isModularTowerRide(type: RideType): boolean {
  return (
    type === RideType.ObservationTower ||
    type === RideType.LaunchedFreefall ||
    type === RideType.RotoDrop
  );
}

export function isDropTowerRide(type: RideType): boolean {
  return type === RideType.LaunchedFreefall || type === RideType.RotoDrop;
}

export function defaultRideHeight(type: RideType): number {
  return VARIABLE_HEIGHT_SPECS[type]?.defaultHeight ?? DEFAULT_TOWER_HEIGHT;
}

export function isValidRideHeight(type: RideType, height: number): boolean {
  const spec = VARIABLE_HEIGHT_SPECS[type];
  if (!spec) return false;
  return Number.isInteger(height) && height >= spec.minHeight && height <= spec.maxHeight;
}

export function isValidObservationTowerHeight(height: number): boolean {
  return Number.isInteger(height) && height >= MIN_TOWER_HEIGHT && height <= MAX_TOWER_HEIGHT;
}

/** Cash price of a tower of the given height, given the type's price at the default height. */
export function observationTowerCost(baseCost: number, height: number): number {
  return baseCost + (height - DEFAULT_TOWER_HEIGHT) * TOWER_SECTION_COST;
}

/** Cash price of any variable-height ride at `height`, given its catalog price at default height. */
export function variableHeightRideCost(type: RideType, baseCost: number, height: number): number {
  const spec = VARIABLE_HEIGHT_SPECS[type];
  if (!spec) return baseCost;
  return baseCost + (height - spec.defaultHeight) * spec.sectionCost;
}

function topLevel(height: number): number {
  return height - CABIN_TOP_CLEARANCE;
}

function dropTowerRestLevel(type: RideType): number {
  return type === RideType.RotoDrop ? ROTO_DROP_REST_LEVEL : LAUNCHED_FREEFALL_REST_LEVEL;
}

function dropTowerTopLevel(height: number): number {
  return height - DROP_TOWER_TOP_CLEARANCE;
}

function dropTowerSpan(type: RideType, height: number): number {
  return Math.max(0.5, dropTowerTopLevel(height) - dropTowerRestLevel(type));
}

export function towerRestLevel(type: RideType): number {
  if (type === RideType.ObservationTower) return TOWER_CABIN_REST_LEVEL;
  return dropTowerRestLevel(type);
}

export function towerRestMilli(type: RideType): number {
  return Math.round(towerRestLevel(type) * MILLI);
}

/** Ticks of one-way travel between the station and the top. */
export function observationTowerTravelTicks(height: number): number {
  return Math.max(0, topLevel(height) - TOWER_CABIN_REST_LEVEL) * TOWER_TRAVEL_TICKS_PER_LEVEL;
}

/** Length of the Running phase: up, hold at the top, and back down. */
export function observationTowerRunTicks(height: number): number {
  return Math.round(observationTowerTravelTicks(height) * 2 + TOWER_VIEW_TICKS);
}

interface FreefallTimings {
  span: number;
  rest: number;
  top: number;
  downward: boolean;
  t1: number;
  t2: number;
  t3: number;
  t4: number;
  t5: number;
  total: number;
}

function launchedFreefallTimings(height: number, mode?: RideMode): FreefallTimings {
  const rest = LAUNCHED_FREEFALL_REST_LEVEL;
  const top = dropTowerTopLevel(height);
  const span = Math.max(0.5, top - rest);
  if (mode === RideMode.DownwardLaunch) {
    const tClimb = Math.max(60, Math.round(span * 18));
    const tHold = 60;
    const tBlast = Math.max(16, Math.round(9.5 * Math.sqrt(span)));
    const tBounce = Math.max(54, Math.round(44 + 4 * span));
    return {
      span,
      rest,
      top,
      downward: true,
      t1: tClimb,
      t2: tHold,
      t3: tBlast,
      t4: tBounce,
      t5: 0,
      total: tClimb + tHold + tBlast + tBounce,
    };
  }
  const tCharge = 36;
  const tLaunch = Math.max(24, Math.round(14 * Math.sqrt(span)));
  const tCrest = 18;
  const tDrop = Math.max(22, Math.round(13 * Math.sqrt(span)));
  const tBounce = Math.max(60, Math.round(50 + 5.5 * span));
  return {
    span,
    rest,
    top,
    downward: false,
    t1: tCharge,
    t2: tLaunch,
    t3: tCrest,
    t4: tDrop,
    t5: tBounce,
    total: tCharge + tLaunch + tCrest + tDrop + tBounce,
  };
}

interface RotoDropTimings {
  span: number;
  rest: number;
  top: number;
  tClimb: number;
  tHold: number;
  tDrop: number;
  tBrake: number;
  tRest: number;
  total: number;
}

function rotoDropTimings(height: number): RotoDropTimings {
  const rest = ROTO_DROP_REST_LEVEL;
  const top = dropTowerTopLevel(height);
  const span = Math.max(0.5, top - rest);
  const tClimb = Math.max(90, Math.round(span * 24));
  const tHold = 80;
  const tDrop = Math.max(18, Math.round(10.5 * Math.sqrt(span)));
  const tBrake = Math.max(44, Math.round(32 + 3.2 * span));
  const tRest = 16;
  return {
    span,
    rest,
    top,
    tClimb,
    tHold,
    tDrop,
    tBrake,
    tRest,
    total: tClimb + tHold + tDrop + tBrake + tRest,
  };
}

/** Length of the Running phase for any modular tower ride at `height` and operating `mode`. */
export function towerRunTicks(type: RideType, height: number, mode?: RideMode): number {
  if (type === RideType.ObservationTower) return observationTowerRunTicks(height);
  if (type === RideType.LaunchedFreefall) return launchedFreefallTimings(height, mode).total;
  if (type === RideType.RotoDrop) return rotoDropTimings(height).total;
  return observationTowerRunTicks(height);
}

/** Cabin level (levels above the base) `elapsed` ticks into the Running phase. */
export function observationTowerCabinLevelAt(height: number, elapsed: number): number {
  const travel = observationTowerTravelTicks(height);
  const top = topLevel(height);
  const span = top - TOWER_CABIN_REST_LEVEL;
  if (travel === 0 || elapsed <= 0) return TOWER_CABIN_REST_LEVEL;
  if (elapsed <= travel) return TOWER_CABIN_REST_LEVEL + span * (elapsed / travel);
  if (elapsed <= travel + TOWER_VIEW_TICKS) return top;
  return Math.max(
    TOWER_CABIN_REST_LEVEL,
    top - span * ((elapsed - travel - TOWER_VIEW_TICKS) / travel),
  );
}

/** Damped pneumatic bounce settling from `startFrac` to 0 over normalized `u` in [0, 1]. */
function pneumaticBounceFraction(
  u: number,
  startFrac: number,
  peak1: number,
  peak2: number,
): number {
  if (u <= 0) return startFrac;
  if (u >= 1) return 0;
  if (u < 0.36) {
    const t = u / 0.36;
    const base = startFrac * (1 - t) + 0.04 * t;
    return base + Math.sin(t * Math.PI) * (peak1 - base);
  }
  if (u < 0.72) {
    const t = (u - 0.36) / 0.36;
    const base = 0.04 * (1 - t) + 0.015 * t;
    return base + Math.sin(t * Math.PI) * (peak2 - base);
  }
  const t = (u - 0.72) / 0.28;
  return 0.015 * (1 - t);
}

/** Cabin level (levels above the base) `elapsed` ticks into the Running phase for any modular tower. */
export function towerCabinLevelAt(
  type: RideType,
  height: number,
  elapsed: number,
  mode?: RideMode,
): number {
  if (type === RideType.ObservationTower) return observationTowerCabinLevelAt(height, elapsed);
  if (type === RideType.LaunchedFreefall) {
    const p = launchedFreefallTimings(height, mode);
    if (elapsed <= 0) return p.rest;
    if (p.downward) {
      let t = elapsed;
      if (t <= p.t1) return p.rest + p.span * (t / p.t1);
      t -= p.t1;
      if (t <= p.t2) return p.top;
      t -= p.t2;
      if (t <= p.t3) {
        const u = t / p.t3;
        return p.top - p.span * 0.94 * u * u;
      }
      t -= p.t3;
      const u = Math.min(1, t / p.t4);
      return p.rest + p.span * pneumaticBounceFraction(u, 0.06, 0.24, 0.08);
    }
    let t = elapsed;
    if (t <= p.t1) return p.rest;
    t -= p.t1;
    if (t <= p.t2) {
      const u = t / p.t2;
      return p.rest + p.span * (1 - (1 - u) * (1 - u));
    }
    t -= p.t2;
    if (t <= p.t3) return p.top;
    t -= p.t3;
    if (t <= p.t4) {
      const u = t / p.t4;
      return p.top - p.span * 0.92 * u * u;
    }
    t -= p.t4;
    const u = Math.min(1, t / p.t5);
    return p.rest + p.span * pneumaticBounceFraction(u, 0.08, 0.28, 0.1);
  }
  if (type === RideType.RotoDrop) {
    const p = rotoDropTimings(height);
    if (elapsed <= 0) return p.rest;
    let t = elapsed;
    if (t <= p.tClimb) return p.rest + p.span * (t / p.tClimb);
    t -= p.tClimb;
    if (t <= p.tHold) return p.top;
    t -= p.tHold;
    if (t <= p.tDrop) {
      const u = t / p.tDrop;
      return p.top - p.span * 0.72 * u * u;
    }
    t -= p.tDrop;
    if (t <= p.tBrake) {
      const u = t / p.tBrake;
      const oneMinus = 1 - u;
      return p.rest + p.span * 0.28 * oneMinus * oneMinus * oneMinus;
    }
    return p.rest;
  }
  return observationTowerCabinLevelAt(height, elapsed);
}

/** Ticks the cabin needs to descend from `milli` thousandths of a level to the station. */
export function observationTowerReturnTicks(milli: number): number {
  return Math.max(
    0,
    Math.ceil(((milli - TOWER_CABIN_REST_MILLI) / MILLI) * TOWER_TRAVEL_TICKS_PER_LEVEL),
  );
}

/** Ticks a stranded tower carriage needs to descend from `milli` to the station after repair. */
export function towerReturnTicks(type: RideType, milli: number): number {
  if (type === RideType.ObservationTower) return observationTowerReturnTicks(milli);
  const rest = towerRestMilli(type);
  return Math.max(0, Math.ceil(((milli - rest) / MILLI) * DROP_TOWER_RETURN_TICKS_PER_LEVEL));
}

/**
 * Cabin height in thousandths of a level for a tower's current ride columns. Running derives it
 * from elapsed ticks; Broken keeps the stranded height in `phaseTicks`; the return trip after a
 * repair is an Unloading phase whose `phaseTicks` exceeds `unloadTicks` by the descent still to go.
 */
export function observationTowerCabinMilli(
  height: number,
  phase: number,
  phaseTicks: number,
  runTicks: number,
  unloadTicks: number,
): number {
  if (phase === RidePhase.Running)
    return Math.round(observationTowerCabinLevelAt(height, runTicks - phaseTicks) * MILLI);
  if (phase === RidePhase.Broken) return phaseTicks;
  if (phase === RidePhase.Unloading && phaseTicks > unloadTicks)
    return Math.min(
      Math.round(topLevel(height) * MILLI),
      TOWER_CABIN_REST_MILLI +
        Math.round(((phaseTicks - unloadTicks) / TOWER_TRAVEL_TICKS_PER_LEVEL) * MILLI),
    );
  return TOWER_CABIN_REST_MILLI;
}

/** Generalized cabin height in thousandths of a level for any modular tower ride. */
export function towerCabinMilli(
  type: RideType,
  height: number,
  phase: number,
  phaseTicks: number,
  runTicks: number,
  unloadTicks: number,
  mode?: RideMode,
): number {
  if (type === RideType.ObservationTower)
    return observationTowerCabinMilli(height, phase, phaseTicks, runTicks, unloadTicks);
  const effectiveHeight = height || defaultRideHeight(type);
  const restMilli = towerRestMilli(type);
  if (phase === RidePhase.Running)
    return Math.round(
      towerCabinLevelAt(type, effectiveHeight, runTicks - phaseTicks, mode) * MILLI,
    );
  if (phase === RidePhase.Broken) return phaseTicks || restMilli;
  if (phase === RidePhase.Unloading && phaseTicks > unloadTicks)
    return Math.min(
      Math.round(dropTowerTopLevel(effectiveHeight) * MILLI),
      restMilli +
        Math.round(((phaseTicks - unloadTicks) / DROP_TOWER_RETURN_TICKS_PER_LEVEL) * MILLI),
    );
  return restMilli;
}

/**
 * Height-scaled rating deltas (in hundredths) relative to the default 14-level drop tower.
 * Uses a diminishing-returns sqrt(drop) physics curve so taller drop towers earn meaningfully
 * higher Excitement, Intensity, and Nausea while default height 14 keeps exact baseline ratings.
 */
export function towerHeightRatingDelta(
  type: RideType,
  height: number,
): { excitement: number; intensity: number; nausea: number } {
  if (!isDropTowerRide(type)) return { excitement: 0, intensity: 0, nausea: 0 };
  const h = height || DEFAULT_DROP_TOWER_HEIGHT;
  const factor = Math.sqrt(Math.max(1, h - 4)) - Math.sqrt(DEFAULT_DROP_TOWER_HEIGHT - 4);
  if (type === RideType.LaunchedFreefall) {
    return {
      excitement: Math.round(factor * 45),
      intensity: Math.round(factor * 55),
      nausea: Math.round(factor * 28),
    };
  }
  return {
    excitement: Math.round(factor * 52),
    intensity: Math.round(factor * 48),
    nausea: Math.round(factor * 30),
  };
}

/**
 * The reusable pieces of a tower of this height, bottom to top: a base, one shaft per level between
 * it and the top, and the top. The cabin is drawn separately at its own level.
 */
export function observationTowerParts(
  height: number,
): Array<{ part: Exclude<ObservationTowerPart, 'cabin'>; level: number }> {
  const parts: Array<{ part: Exclude<ObservationTowerPart, 'cabin'>; level: number }> = [
    { part: 'base', level: 0 },
  ];
  for (let level = 1; level < height - 3; level++) parts.push({ part: 'shaft', level });
  parts.push({ part: 'top', level: height - 3 });
  return parts;
}

/** Generalized modular structural pieces (bottom to top) for any modular tower ride. */
export function towerParts(
  type: RideType,
  height: number,
): Array<{ part: Exclude<ModularTowerPart, 'cabin'>; level: number }> {
  if (type === RideType.ObservationTower) return observationTowerParts(height);
  const top = Math.max(2, height - 2);
  const parts: Array<{ part: Exclude<ModularTowerPart, 'cabin'>; level: number }> = [
    { part: 'base', level: 0 },
  ];
  for (let level = 1; level < top; level++) parts.push({ part: 'shaft', level });
  parts.push({ part: 'top', level: top });
  return parts;
}

/** Peak physical drop span in levels for drop-tower rating and telemetry callers. */
export function dropTowerHeightSpan(type: RideType, height: number): number {
  return dropTowerSpan(type, height);
}
