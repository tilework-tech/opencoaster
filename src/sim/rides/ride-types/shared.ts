import type { VehicleKind } from '../../vehicles/vehicle-kind';
import { BreakdownReason } from '../breakdown-reasons';
import type { BreakdownWeight } from '../breakdown-reasons';
import { RideMode, modeDef } from '../ride-modes';
import type { RideModeDef } from '../ride-modes';
import type { ShopItem } from '../shop-items';
import { kmhToSpeedQ8 } from '../../vehicles/speed-units';
import type { RatingProfile } from '../../vehicles/vehicle-ratings';
import type { RideType } from './ids';

export type FacilityService = 'toilet' | 'first-aid' | 'cash-machine';

export type RideCategory =
  'transport' | 'gentle' | 'thrill' | 'coaster' | 'water' | 'shop' | 'stall' | 'facility';

/** What a track-based ride type may be built from. */
export interface TrackRules {
  /** Highest height level any part of the track may reach. */
  maxLevel: number;
  steepSlopes: boolean;
  diagonal?: boolean;
  inversions: boolean;
  launch: boolean;
  /** Whether trains of the ride can collide. */
  crashable: boolean;
  /** Cars not fixed to the track crash above the crest and drop speed limits. */
  unattachedCars: boolean;
  /** Exact piece IDs offered by the family in the current shared track vocabulary. */
  allowedPieces?: readonly number[];
  /** A powered ride holds this Q8 speed on the guideway. */
  driveSpeedQ8?: number;
  /** Floating channel ride with current and powered climbs. */
  waterCurrent?: boolean;
  /** A complete layout requires the named single-station facility or playable course. */
  course?: 'hire' | 'lift' | 'golf' | 'submarine';
  /** 90-degree climbs and drops, and the quarter loops that start or end on them. */
  verticalSlopes?: boolean;
  /** Climbs may use a cable lift. */
  cableLift?: boolean;
  /** The reverser section, where cars turn round on a turntable bogie. */
  reverser?: boolean;
  /** How cars hang from the track and move on it; standard seated cars when absent. */
  vehicle?: VehicleKind;
}

/** Static, data-driven ride definition. Values are original OpenCoaster tuning data. */
export interface RideTypeDef {
  id: RideType;
  name: string;
  category: RideCategory;
  /** Build cost in cents. */
  cost: number;
  /**
   * Tiles the ride covers, as offsets from its anchor tile at orientation 0. Turning the ride
   * rotates the offsets about the anchor (see `rideFootprintTiles`).
   */
  footprint: ReadonlyArray<readonly [dx: number, dy: number]>;
  /** World-space vertical occupancy above the ride floor; object definitions may override it. */
  clearanceWorld?: number;
  /** Track clearance from the ride type descriptor, expressed in world units. */
  trackClearanceWorld?: number;
  /** Track may be placed over open water for this ride type. */
  allowsWater?: boolean;
  /**
   * Most height levels the highest and lowest ground under the footprint may differ by; the ride
   * floor sits at the highest ground and supports fill the gap. Defaults to `DEFAULT_SUPPORT_LEVELS`.
   */
  supportLevels?: number;
  /** Whether a track editor supplies the layout and ride test measurements. */
  usesTrack: boolean;
  /** Guests served in one dispatch; for stalls this is service capacity. */
  capacity: number;
  loadTicks: number;
  runTicks: number;
  unloadTicks: number;
  /** Ratings use hundredths, e.g. 375 means 3.75. */
  baseExcitement: number;
  baseIntensity: number;
  baseNausea: number;
  /**
   * Ride value coefficients for excitement, intensity and nausea (see `rideValueUnits`). Stalls
   * and facilities have none: they sell items rather than rides.
   */
  valueWeights: readonly [excitement: number, intensity: number, nausea: number];
  /** Modes the player may select, the first being the default for a new ride. */
  modes: readonly RideModeDef[];
  /** Reliability lost at each check before the age multiplier, in 1/256 percent. */
  unreliability: number;
  /** Failures this type can suffer and their relative odds; empty when it never breaks down. */
  breakdowns: readonly BreakdownWeight[];
  /** Price a new ride or stall starts at, in cents. */
  defaultPriceCents: number;
  /** What a stall sells: the first item is priced by the ride price, the second by the secondary price. */
  items?: readonly ShopItem[];
  inspectionIntervalTicks: number;
  /** What a food or drink stall sells, which decides which guest needs it meets. */
  serves?: 'food' | 'drink';
  /** What a facility that sells no items does for the guests who use it. */
  service?: FacilityService;
  /** Present on ride types that set `usesTrack`. */
  trackRules?: TrackRules;
  /** Rating base values, multipliers and requirements for track rides. */
  ratingProfile?: RatingProfile;
  /** Authored starter-scenario discovery ordering; RCT2's order varies by scenario. */
  researchOrder?: number;
  researchCategory?: number;
  researchWorkUnits?: number;
  /** Fortnightly open-ride running cost in cents. */
  runningCostPerFortnightCents?: number;
  /** OpenRCT2 scenario guest-generation bonus contributed by this ride while open. */
  guestGenerationBonus?: number;
}

/**
 * One minute of the original game's inspection clock: 2048 of its ticks, which run at the same 40
 * a second as ours, so the count carries over unconverted (about 51 real seconds).
 */
export const INSPECTION_MINUTE_TICKS = 2048;
/** Inspection intervals the player can pick, in minutes; 0 means never. */
export const INSPECTION_INTERVAL_MINUTES = [10, 20, 30, 45, 60, 120] as const;
/** New rides ask for a mechanic every 30 minutes. */
export const INSPECTION_INTERVAL_TICKS = 30 * INSPECTION_MINUTE_TICKS;

/** Ground-height spread, in levels, a flat ride can be built across when its type sets none. */
export const DEFAULT_SUPPORT_LEVELS = 3;

/**
 * Footprint of a ride `width` tiles across (x) and `length` tiles deep (y) at orientation 0,
 * centred on the anchor tile (the extra tile of an even size lies on the positive side).
 */
export function rectFootprint(width: number, length: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  const x0 = -Math.floor((width - 1) / 2);
  const y0 = -Math.floor((length - 1) / 2);
  for (let dx = 0; dx < width; dx++)
    for (let dy = 0; dy < length; dy++) cells.push([x0 + dx, y0 + dy]);
  return cells;
}

const weights = (reason: BreakdownReason, weight: number): BreakdownWeight => ({ reason, weight });

const SAFETY_CUT_OUT = weights(BreakdownReason.SafetyCutOut, 25);
const RESTRAINTS_STUCK_CLOSED = weights(BreakdownReason.RestraintsStuckClosed, 12);
const RESTRAINTS_STUCK_OPEN = weights(BreakdownReason.RestraintsStuckOpen, 10);
const DOORS_STUCK_CLOSED = weights(BreakdownReason.DoorsStuckClosed, 13);
const DOORS_STUCK_OPEN = weights(BreakdownReason.DoorsStuckOpen, 10);
const VEHICLE_MALFUNCTION = weights(BreakdownReason.VehicleMalfunction, 6);
const CONTROL_FAILURE = weights(BreakdownReason.ControlFailure, 3);
const BRAKES_FAILURE = weights(BreakdownReason.BrakesFailure, 3);

/** Which failures a ride class can suffer, each with its shared weight. */
export const CUT_OUT_ONLY: readonly BreakdownWeight[] = [SAFETY_CUT_OUT];
export const CUT_OUT_AND_CONTROL: readonly BreakdownWeight[] = [SAFETY_CUT_OUT, CONTROL_FAILURE];
export const CUT_OUT_AND_VEHICLE: readonly BreakdownWeight[] = [
  SAFETY_CUT_OUT,
  VEHICLE_MALFUNCTION,
];
export const CUT_OUT_AND_BRAKES: readonly BreakdownWeight[] = [SAFETY_CUT_OUT, BRAKES_FAILURE];
export const VEHICLE_ONLY: readonly BreakdownWeight[] = [VEHICLE_MALFUNCTION];
export const DOORED_TRANSPORT_BREAKDOWNS: readonly BreakdownWeight[] = [
  SAFETY_CUT_OUT,
  DOORS_STUCK_CLOSED,
  DOORS_STUCK_OPEN,
  VEHICLE_MALFUNCTION,
];
export const COASTER_BREAKDOWNS: readonly BreakdownWeight[] = [
  SAFETY_CUT_OUT,
  RESTRAINTS_STUCK_CLOSED,
  RESTRAINTS_STUCK_OPEN,
  VEHICLE_MALFUNCTION,
  BRAKES_FAILURE,
];

export const NO_VALUE: RideTypeDef['valueWeights'] = [0, 0, 0];
export const COASTER_MODES = [modeDef(RideMode.ContinuousCircuit, 'Continuous circuit')];
export const TRACK_MODES = [
  ...COASTER_MODES,
  modeDef(RideMode.ContinuousCircuitBlockSectioned, 'Continuous circuit block sectioned'),
];

export function addedRide(
  id: RideType,
  name: string,
  category: RideCategory,
  cost: number,
  capacity: number,
  ratings: readonly [number, number, number],
  modes: readonly RideModeDef[],
  runningCostPerFortnightCents: number,
  researchCategory: number,
  researchOrder: number,
  unreliability: number,
  opts: {
    usesTrack?: boolean;
    allowedPieces?: readonly number[];
    maxLevel?: number;
    steep?: boolean;
    inversions?: boolean;
    trackClearanceWorld?: number;
    breakdowns?: readonly BreakdownWeight[];
    trackRules?: Partial<TrackRules>;
    ratingRequirements?: RatingProfile['requirements'];
    guestGenerationBonus?: number;
  } = {},
): RideTypeDef {
  const usesTrack = opts.usesTrack ?? false;
  return {
    id,
    name,
    category,
    cost,
    footprint: usesTrack ? [] : [[0, 0]],
    allowsWater: category === 'water',
    usesTrack,
    trackClearanceWorld: opts.trackClearanceWorld,
    capacity,
    loadTicks: usesTrack ? 120 : 80,
    runTicks: usesTrack ? 1 : 400,
    unloadTicks: usesTrack ? 80 : 80,
    baseExcitement: ratings[0],
    baseIntensity: ratings[1],
    baseNausea: ratings[2],
    valueWeights: category === 'stall' ? NO_VALUE : [51, 32, 10],
    modes,
    unreliability,
    breakdowns: category === 'stall' ? [] : (opts.breakdowns ?? CUT_OUT_ONLY),
    defaultPriceCents: category === 'stall' ? 120 : 0,
    inspectionIntervalTicks: INSPECTION_INTERVAL_TICKS,
    runningCostPerFortnightCents,
    guestGenerationBonus: opts.guestGenerationBonus,
    researchCategory,
    researchOrder,
    researchWorkUnits: 180 + researchOrder * 45,
    ...(usesTrack
      ? {
          trackRules: {
            maxLevel: opts.maxLevel ?? 40,
            steepSlopes: opts.steep ?? false,
            inversions: opts.inversions ?? false,
            launch: false,
            crashable: true,
            unattachedCars: false,
            allowedPieces: opts.allowedPieces,
            ...opts.trackRules,
          },
          ratingProfile: {
            base: { excitement: ratings[0], intensity: ratings[1], nausea: ratings[2] },
            multiplierPercent: { excitement: 100, intensity: 100, nausea: 100 },
            requirements: opts.ratingRequirements ?? {
              minLength: 768,
              minDropHeight: 64,
              minMaxSpeedQ8: kmhToSpeedQ8(20),
              minDropCount: 1,
            },
          },
        }
      : {}),
  };
}
