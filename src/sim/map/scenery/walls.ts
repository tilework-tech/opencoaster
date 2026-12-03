import { BASE_SCENERY } from './themes/base';
import { MAZE_SCENERY } from './themes/maze';
import { WORLD_SCENERY } from './themes/world';

const THEMES = [BASE_SCENERY, WORLD_SCENERY, MAZE_SCENERY];

/** Catalog IDs of scenery that stands on a tile edge. */
export const WALL_SCENERY_IDS: ReadonlySet<number> = new Set(
  THEMES.flatMap((items) => items.filter((item) => item.wall).map((item) => item.id)),
);

/** Catalog IDs of scenery that belongs to a ride and only that ride's tools may change. */
export const RIDE_ONLY_SCENERY_IDS: ReadonlySet<number> = new Set(
  THEMES.flatMap((items) => items.filter((item) => item.rideOnly).map((item) => item.id)),
);
