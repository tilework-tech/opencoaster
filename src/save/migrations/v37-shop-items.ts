import type { World } from '../../sim/core/world';
import { GUEST_ITEM_COLUMNS } from '../../sim/guests/guest-store';
import { RIDE_COLUMNS_ADDED_IN_V37 } from '../../sim/rides/ride-store';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import type { SaveMigration } from './types';

/** Before save version 37 a kiosk's one price was for umbrellas; maps now have their own. */
function migrateShopItems(world: World): void {
  const rides = world.rides.cols;
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (rides.typeId[slot] !== RideType.InformationKiosk) continue;
    rides.price2[slot] = rides.price[slot];
    rides.price[slot] = RIDE_CATALOG[RideType.InformationKiosk].defaultPriceCents;
  }
}

export const shopItemMigration: SaveMigration = {
  version: 37,
  appendedColumns: { guests: GUEST_ITEM_COLUMNS.length, rides: RIDE_COLUMNS_ADDED_IN_V37 },
  after: 'stores',
  apply: migrateShopItems,
};
