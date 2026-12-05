import { catalogIdOwner } from '../core/catalog-ids';
import { RideType } from './ride-types/ids';
import { RIDE_CLEARANCE_WORLD } from '../map/occupancy-constants';
import { shopItemDef } from './shop-items';
import type { ShopItem } from './shop-items';
import { rectFootprint } from './ride-types/shared';
import type { RideCategory, RideTypeDef } from './ride-types/shared';
import { COASTER_RIDES } from './ride-types/coasters';
import { FLAT_RIDES, FLAT_RIDE_SIZES } from './ride-types/flat';
import { WATER_RIDES } from './ride-types/water';
import { TRANSPORT_RIDES } from './ride-types/transport';
import { TRACKED_GENTLE_RIDES } from './ride-types/tracked-gentle';
import { STALL_RIDES } from './ride-types/stalls';

export {
  DEFAULT_SUPPORT_LEVELS,
  INSPECTION_INTERVAL_MINUTES,
  INSPECTION_MINUTE_TICKS,
  rectFootprint,
} from './ride-types/shared';
export type { RideCategory, RideTypeDef, TrackRules } from './ride-types/shared';

export { RideType } from './ride-types/ids';

const WOOD_TRACK_COASTERS = new Set<RideType>([
  RideType.WoodenCoaster,
  RideType.WildMouseCoaster,
  RideType.QuarryRunner,
  RideType.TimberSwitchback,
  RideType.BoardwalkDipper,
  RideType.TimberTurnabout,
]);

/** True for coasters that run on timber/wooden track rather than tubular steel rails. */
export function isWoodTrackCoaster(type: RideType): boolean {
  return WOOD_TRACK_COASTERS.has(type);
}

const RIDE_GROUPS: readonly (readonly [
  owner: 'W3' | 'W4' | 'W5' | 'W6',
  definitions: Partial<Record<RideType, RideTypeDef>>,
])[] = [
  ['W3', COASTER_RIDES],
  ['W4', FLAT_RIDES],
  ['W5', WATER_RIDES],
  ['W5', TRANSPORT_RIDES],
  ['W5', TRACKED_GENTLE_RIDES],
  ['W6', STALL_RIDES],
];

const RESEARCH_CATEGORIES: Readonly<Record<RideCategory, number>> = {
  transport: 0,
  gentle: 1,
  coaster: 2,
  thrill: 3,
  water: 4,
  shop: 5,
  stall: 5,
  facility: 5,
};
function servesOf(items: readonly ShopItem[]): 'food' | 'drink' | undefined {
  const kind = shopItemDef(items[0]).kind;
  return kind === 'souvenir' ? undefined : kind;
}

function rideDefinitions(): RideTypeDef[] {
  const seen = new Set<RideType>();
  return RIDE_GROUPS.flatMap(([owner, definitions]) =>
    Object.values(definitions).map((def) => {
      const allocation = catalogIdOwner('ride', def.id);
      if (allocation !== 'existing' && allocation !== owner)
        throw new Error(`Ride ${def.name} has unallocated ID ${def.id} for ${owner}`);
      if (seen.has(def.id)) throw new Error(`Duplicate ride type ID ${def.id}`);
      seen.add(def.id);
      return def;
    }),
  );
}

export const RIDE_CATALOG: Readonly<Record<RideType, RideTypeDef>> = Object.fromEntries(
  rideDefinitions().map((def) => [
    def.id,
    {
      ...def,
      clearanceWorld: def.clearanceWorld ?? RIDE_CLEARANCE_WORLD,
      ...(FLAT_RIDE_SIZES[def.id]
        ? {
            footprint: rectFootprint(
              FLAT_RIDE_SIZES[def.id]!.width,
              FLAT_RIDE_SIZES[def.id]!.length,
            ),
            supportLevels: FLAT_RIDE_SIZES[def.id]!.supportLevels,
          }
        : {}),
      ...(def.items
        ? {
            defaultPriceCents: shopItemDef(def.items[0]).defaultPriceCents,
            serves: servesOf(def.items),
          }
        : {}),
      researchOrder: def.researchOrder ?? def.id,
      researchCategory: def.researchCategory ?? RESEARCH_CATEGORIES[def.category],
      researchWorkUnits:
        def.researchWorkUnits ??
        (def.id === RideType.SwingingShip
          ? 180
          : def.id === RideType.FerrisWheel
            ? 360
            : 180 + def.id * 45),
      runningCostPerFortnightCents:
        def.runningCostPerFortnightCents ??
        Math.floor(
          def.cost /
            (def.category === 'stall' || def.category === 'shop' || def.category === 'facility'
              ? 100
              : 50),
        ),
    },
  ]),
) as Record<RideType, RideTypeDef>;
