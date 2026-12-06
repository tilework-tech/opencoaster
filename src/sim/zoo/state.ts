import type { World } from '../core/world';

/** Controls the optional save and hash section. */
export function hasZooState(world: World): boolean {
  return (
    world.scenario.zoo?.enabled === true ||
    world.animals.count > 0 ||
    world.exhibitMetadata.size > 0 ||
    world.exhibitMetadata.nextId > 1 ||
    world.keeperTalks.podiums.size > 0 ||
    world.marineShows.podiums.size > 0 ||
    world.conservation.releasedCount > 0 ||
    world.conservation.grantsEarnedCents > 0
  );
}
