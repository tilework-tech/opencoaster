/** Numeric catalog indices are append-only. Keys identify entries in scenario JSON. */
export interface BarrierDef {
  readonly id: number;
  readonly key: string;
  readonly name: string;
  readonly strength: number;
  readonly height: number;
  readonly climbProof: boolean;
  readonly seeThrough: boolean;
  readonly guestOnly: boolean;
  /** Airlock double-gate that admits footpaths & guests into non-predator exhibits while containing animals. */
  readonly walkThrough?: boolean;
  /** True when the barrier can retain a deep water column up to its clearance height. */
  readonly watertight?: boolean;
  readonly cost: number;
  readonly appeal: number;
  readonly decayPerMonth: number;
}

export enum BarrierId {
  Wood = 0,
  ChainLink = 1,
  Glass = 2,
  Concrete = 3,
  Electric = 4,
  DecorativeRail = 5,
  WalkThroughGate = 6,
  AquariumGlass = 7,
}

export const BARRIER_CATALOG: readonly BarrierDef[] = [
  {
    id: BarrierId.Wood,
    key: 'wood',
    name: 'Wooden fence',
    height: 2,
    strength: 96,
    climbProof: false,
    seeThrough: true,
    guestOnly: false,
    cost: 900,
    appeal: 12,
    decayPerMonth: 8,
  },
  {
    id: BarrierId.ChainLink,
    key: 'chain-link',
    name: 'Chain-link fence',
    height: 3,
    strength: 160,
    climbProof: false,
    seeThrough: true,
    guestOnly: false,
    cost: 1500,
    appeal: 8,
    decayPerMonth: 4,
  },
  {
    id: BarrierId.Glass,
    key: 'glass',
    name: 'Glass barrier',
    height: 3,
    strength: 180,
    climbProof: true,
    seeThrough: true,
    guestOnly: false,
    cost: 2600,
    appeal: 24,
    decayPerMonth: 3,
  },
  {
    id: BarrierId.Concrete,
    key: 'concrete',
    name: 'Concrete wall',
    height: 4,
    strength: 245,
    climbProof: true,
    seeThrough: false,
    guestOnly: false,
    cost: 2100,
    appeal: 4,
    decayPerMonth: 2,
  },
  {
    id: BarrierId.Electric,
    key: 'electric',
    name: 'Electric fence',
    height: 4,
    strength: 255,
    climbProof: true,
    seeThrough: true,
    guestOnly: false,
    cost: 3800,
    appeal: 2,
    decayPerMonth: 6,
  },
  {
    id: BarrierId.DecorativeRail,
    key: 'decorative-rail',
    name: 'Decorative rail',
    height: 1,
    strength: 0,
    climbProof: false,
    seeThrough: true,
    guestOnly: true,
    cost: 600,
    appeal: 16,
    decayPerMonth: 0,
  },
  {
    id: BarrierId.WalkThroughGate,
    key: 'walk-through-gate',
    name: 'Walk-Through Gate',
    height: 3,
    strength: 185,
    climbProof: false,
    seeThrough: true,
    guestOnly: false,
    walkThrough: true,
    cost: 3200,
    appeal: 28,
    decayPerMonth: 3,
  },
  {
    id: BarrierId.AquariumGlass,
    key: 'aquarium-glass',
    name: 'Aquarium glass wall',
    height: 4,
    strength: 255,
    climbProof: true,
    seeThrough: true,
    guestOnly: false,
    watertight: true,
    cost: 4200,
    appeal: 34,
    decayPerMonth: 2,
  },
];

export const FULL_BARRIER_CONDITION = 255;

/** Closed, intact Keeper Gates are heavy reinforced steel frames capable of holding all species. */
export const KEEPER_GATE_STATS = {
  name: 'Keeper gate (Steel)',
  strength: 255,
  height: 4,
  climbProof: true,
} as const;

export interface BarrierContainmentStats {
  readonly name: string;
  readonly strength: number;
  readonly height: number;
  readonly climbProof: boolean;
}

/** Effective containment stats of a wall element: closed keeper gates use reinforced steel stats. */
export function barrierContainmentStats(data: number, def: BarrierDef): BarrierContainmentStats {
  if (barrierIsGate(data)) {
    return {
      name: KEEPER_GATE_STATS.name,
      strength: Math.max(def.strength, KEEPER_GATE_STATS.strength),
      height: Math.max(def.height, KEEPER_GATE_STATS.height),
      climbProof: true,
    };
  }
  return {
    name: def.name,
    strength: def.strength,
    height: def.height,
    climbProof: def.climbProof,
  };
}

type BarrierRequirements = Pick<BarrierDef, 'strength' | 'height' | 'climbProof'>;
export type BarrierIssue = 'short' | 'climbable' | 'weak' | 'worn' | 'unroofed';

/** Compares a barrier's current condition and material to a species' needs. */
export function barrierIssue(
  barrier: BarrierRequirements & { condition: number },
  required: BarrierRequirements,
): BarrierIssue | undefined {
  if (barrier.height < required.height) return 'short';
  if (required.climbProof && !barrier.climbProof) return 'climbable';
  if (barrier.strength < required.strength) return 'weak';
  if (
    Math.floor((barrier.strength * barrier.condition) / FULL_BARRIER_CONDITION) < required.strength
  )
    return 'worn';
  return undefined;
}

const CONDITION_SHIFT = 8;
const CONDITION_MASK = 0xff << CONDITION_SHIFT;
const GATE = 1 << 16;
const OPEN = 1 << 17;
// Distinguishes catalog barriers from pre-existing generic Wall elements.
const CATALOG_BARRIER = 1 << 18;

export function barrierDefinition(data: number): BarrierDef | undefined {
  return data & CATALOG_BARRIER ? BARRIER_CATALOG[data & 0xff] : undefined;
}

export function barrierCondition(data: number): number {
  return (data & CONDITION_MASK) >>> CONDITION_SHIFT;
}

export function barrierIsGate(data: number): boolean {
  return (data & GATE) !== 0;
}

export function gateIsOpen(data: number): boolean {
  return (data & (GATE | OPEN)) === (GATE | OPEN);
}

export function withGateState(data: number, gate: boolean, open: boolean): number {
  return (data & ~(GATE | OPEN)) | (gate ? GATE | (open ? OPEN : 0) : 0);
}

/** Change condition in the existing wall payload, preserving its material and gate state. */
export function withBarrierCondition(data: number, condition: number): number {
  const bounded = Math.min(FULL_BARRIER_CONDITION, Math.max(0, condition));
  return (data & ~CONDITION_MASK) | (bounded << CONDITION_SHIFT);
}

export function newBarrierData(id: number, gate: boolean, open: boolean): number {
  return withGateState(
    withBarrierCondition(CATALOG_BARRIER | id, FULL_BARRIER_CONDITION),
    gate,
    open,
  );
}

/** True when the wall element is an intact Walk-Through airlock gate. */
export function isWalkThroughGateData(data: number): boolean {
  return (
    barrierDefinition(data)?.walkThrough === true && barrierCondition(data) > 0 && !gateIsOpen(data)
  );
}

/** Generic walls keep their original blocking behavior. Animals cannot cross intact Walk-Through Gates. */
export function wallBlocksCrossing(data: number): boolean {
  return (data & CATALOG_BARRIER) === 0 || (barrierCondition(data) > 0 && !gateIsOpen(data));
}

/** Footpaths, guests, and staff pass cleanly through intact Walk-Through airlock gates. */
export function wallBlocksPedestrian(data: number): boolean {
  return !isWalkThroughGateData(data) && wallBlocksCrossing(data);
}

/** True when a wall element payload is an intact, closed watertight aquarium glass barrier. */
export function isWatertightBarrierData(data: number): boolean {
  const def = barrierDefinition(data);
  return def?.watertight === true && wallBlocksCrossing(data);
}
