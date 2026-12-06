import { catalogIdOwner } from '../../core/catalog-ids';
import type { SceneryDefinition } from './definitions';
import { BASE_SCENERY } from './themes/base';
import { GRAND_SCENERY } from './themes/grand';
import { HABITAT_SCENERY } from './themes/habitat';
import { MAZE_SCENERY } from './themes/maze';
import { WORLD_SCENERY } from './themes/world';
import { ZOO_VIEWING_SCENERY } from './themes/zoo-viewing';

const THEMES = [
  ['existing', BASE_SCENERY],
  ['W7', WORLD_SCENERY],
  ['W7', GRAND_SCENERY],
  ['W4', MAZE_SCENERY],
  ['Z6', ZOO_VIEWING_SCENERY],
  ['Z2', HABITAT_SCENERY],
] as const;

export const SCENERY_CATALOG: readonly SceneryDefinition[] = THEMES.flatMap(([owner, items]) =>
  items.map((item) => {
    if (catalogIdOwner('scenery', item.id) !== owner)
      throw new Error(`Scenery ${item.sprite} has unallocated ID ${item.id} for ${owner}`);
    return item;
  }),
);

export const SCENERY_BY_ID: Readonly<Record<number, SceneryDefinition>> = Object.fromEntries(
  SCENERY_CATALOG.map((item) => [item.id, item]),
);

export function isWallScenery(item: number): boolean {
  return SCENERY_BY_ID[item]?.edgeWall === true;
}

/** Whether paths, queues, and tracks can pass cleanly underneath this scenery arch/gate. */
export function isPassThroughScenery(item: number): boolean {
  return SCENERY_BY_ID[item]?.passThrough === true;
}

/** Whether the item is part of a ride (maze hedges) rather than free-standing park scenery. */
export function isRideOnlyScenery(item: number): boolean {
  return SCENERY_BY_ID[item]?.rideOnly === true;
}
